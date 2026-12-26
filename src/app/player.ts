import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { GameModule, Services } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { CameraRig } from './camera.ts';

const REACH = 1.8;
/** Faster than this nobody steps out: they jump, tumble and pay for it, m/s. */
export const BAIL_FROM = 6;
/** Damage of a jump from a moving vehicle: bruises at 25 km/h, a hospital matter only for the already hurt at 100. */
export const bailDamage = (speed: number): number => Math.min(34, Math.max(2, (speed - 4) * 1.35));
export interface PlayerControl { spawn(p: Vec3, yaw: number): EntityId; enter(vehicle: EntityId): boolean; exit(): boolean; nearestVehicle(maxGap: number): EntityId | null }

export function createPlayer(s: Services, rig: CameraRig): { control: PlayerControl; module: GameModule } {
  const near: EntityId[] = [];
  const gap = (id: EntityId, p: Vec3): number => {
    const v = s.entities.get(id)!, a = ARCHETYPES[v.archetype as ArchetypeKey] as (typeof ARCHETYPES)[ArchetypeKey] | undefined;
    if (!a || !(s.physics.vehicle(id) ?? s.physics.character(id) ?? (v.authority === "sim" ? v : null))) return Infinity;
    const [l, w] = a.size;
    const dx = p.x - v.position.x, dz = p.z - v.position.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
    return Math.hypot(Math.max(0, Math.abs(dx * sin + dz * cos) - l / 2), Math.max(0, Math.abs(dx * cos - dz * sin) - w / 2));
  };
  /** Seconds the player will lie after a jump. They count from the next tick, because the rules ignore whoever is down already and the jump has to hurt. */
  let lie = 0;
  /** Vehicles that roll on without anyone inside. */
  const loose = new Set<EntityId>();
  /** Nobody sits in it any more, however long it rolls on: src/actors draws no driver then. */
  const empty = (ride: EntityId, on: boolean): void => { if (s.entities.get(ride)) s.entities.mutate(ride, 'script', (e) => { if (on) e.tags.add('empty'); else e.tags.delete('empty'); }); };
  /** On their own body again, moving through the air with this velocity and unable to act until the tumble is over. */
  const tumble = (ride: EntityId, p: Vec3, yaw: number, velocity: Readonly<Vec3>, seconds: number): void => {
    const id = s.entities.playerId, m = ARCHETYPES.player.massKg;
    s.entities.mutate(id, 'script', (e) => { e.vehicle = null; e.position = p; e.yaw = yaw; e.velocity = { ...velocity }; e.downedS = Math.max(e.downedS, seconds); });
    s.entities.setAuthority(id, 'physics');
    s.physics.createCharacter(id, p, yaw);
    s.physics.impulse(id, { x: velocity.x * m, y: velocity.y * m, z: velocity.z * m });
    s.input.setContext('foot'); empty(ride, true);
    s.events.emit('vehicle.exited', { vehicle: ride, actor: id });
  };
  /** Out of the door at speed. The vehicle rolls on by itself. False when both sides are walled in. */
  const bail = (v: Readonly<EntityState>, speed: number): boolean => {
    const w = ARCHETYPES[v.archetype as ArchetypeKey].size[1], out = w / 2 + 0.55;
    for (const side of [1, -1]) {
      const d = { x: -Math.cos(v.yaw) * side, y: 0, z: Math.sin(v.yaw) * side }, need = out + 0.35;
      if (s.physics.sphereCast({ x: v.position.x, y: v.position.y + 0.9, z: v.position.z }, d, 0.28, need, v.id) < need - 0.02) continue;
      const x = v.position.x + d.x * out, z = v.position.z + d.z * out, g = s.world.ground(x, z, v.position.y + 1);
      if (!g || g.y - v.position.y > 1) continue;
      s.physics.vehicle(v.id)?.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: false });
      s.physics.character(v.id)?.setInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false });
      loose.add(v.id);
      tumble(v.id, { x, y: Math.max(g.y, v.position.y) + 0.35, z }, Math.atan2(-v.velocity.x, -v.velocity.z), { x: v.velocity.x * 0.82 + d.x * 3, y: 2.4, z: v.velocity.z * 0.82 + d.z * 3 }, 0);
      lie = Math.min(2, 1 + speed * 0.035);
      rig.shake(Math.min(0.34, 0.12 + speed * 0.009));
      s.events.emit('entity.damaged', { target: s.entities.playerId, source: null, amount: bailDamage(speed), cause: 'fall' });
      return true;
    }
    return false;
  };
  /** Brings empty vehicles to rest: they coast, then the handbrake holds them. */
  const settle = (): void => {
    for (const id of loose) {
      const v = s.entities.get(id), c = s.physics.vehicle(id);
      if (!v || !c || s.entities.get(s.entities.playerId)?.vehicle === id) { loose.delete(id); continue; }
      const slow = Math.abs(c.speed) < 3; c.setInput({ throttle: 0, brake: slow ? 0 : 0.12, steer: 0, handbrake: slow });
      if (Math.abs(c.speed) < 0.2) loose.delete(id);
    }
  };
  /** Puts the player back on their own feet after a ride threw them. */
  const eject = (velocity: Readonly<Vec3>, impact: number): void => {
    const me = s.entities.get(s.entities.playerId)!, ride = me.vehicle!, v = s.entities.get(ride)!, p = { x: v.position.x, y: v.position.y + 0.6, z: v.position.z };
    tumble(ride, p, v.yaw, velocity, 1.4);
    rig.shake(Math.min(0.25, impact * 0.02));
    s.events.emit('entity.damaged', { target: me.id, source: null, amount: Math.min(45, impact * 2.5), cause: 'fall' });
  };
  /** The vehicle was taken away with the player in it. They stand where they last were. */
  const strand = (me: Readonly<EntityState>): void => {
    const ride = me.vehicle!, p = { ...me.position };
    s.entities.mutate(me.id, 'script', (e) => { e.vehicle = null; e.velocity = { x: 0, y: 0, z: 0 }; });
    s.entities.setAuthority(me.id, 'physics');
    s.physics.createCharacter(me.id, p, me.yaw);
    s.input.setContext('foot');
    s.events.emit('vehicle.exited', { vehicle: ride, actor: me.id });
  };
  const control: PlayerControl = {
    spawn(p, yaw) {
      const id = s.entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player', position: p, yaw });
      s.physics.createCharacter(id, p, yaw);
      rig.yaw = yaw; rig.snap();
      return id;
    },
    nearestVehicle(maxGap) {
      const me = s.entities.get(s.entities.playerId);
      if (!me) return null;
      s.entities.query(me.position.x, me.position.z, maxGap + 7, [EntityKind.Vehicle, EntityKind.Animal, EntityKind.Prop], near);
      let best: EntityId | null = null, d = maxGap;
      for (const id of near) { const g = gap(id, me.position); if (g <= d && Math.abs(s.entities.get(id)!.position.y - me.position.y) < 2.5) { d = g; best = id; } }
      return best;
    },
    enter(vehicle) {
      const me = s.entities.get(s.entities.playerId), v = s.entities.get(vehicle);
      if (!me || !v || me.vehicle !== null) return false;
      if (v.authority === 'sim') { s.sim.takeover(vehicle); s.entities.setAuthority(vehicle, 'physics'); s.physics.createVehicle(vehicle, v.archetype, v.position, v.yaw); }
      if (!s.physics.vehicle(vehicle) && !s.physics.character(vehicle)) return false;
      s.physics.remove(me.id);
      s.entities.setAuthority(me.id, 'script');
      s.entities.mutate(me.id, 'script', (e) => { e.vehicle = vehicle; });
      s.input.setContext(s.physics.character(vehicle) ? 'ride' : 'vehicle');
      empty(vehicle, false);
      s.events.emit('vehicle.entered', { vehicle, actor: me.id });
      return true;
    },
    exit() {
      const me = s.entities.get(s.entities.playerId);
      if (!me || me.vehicle === null) return false;
      const v = s.entities.get(me.vehicle);
      if (!v) { strand(me); return true; }
      const [l, w] = ARCHETYPES[v.archetype as ArchetypeKey].size, c = s.physics.vehicle(v.id);
      const speed = Math.hypot(v.velocity.x, v.velocity.z);
      if (speed > BAIL_FROM) return bail(v, speed);
      const left = { x: -Math.cos(v.yaw), z: Math.sin(v.yaw) }, back = { x: Math.sin(v.yaw), z: Math.cos(v.yaw) };
      const at = [[left, w / 2 + 0.6], [left, -w / 2 - 0.6], [back, l / 2 + 0.7], [back, -l / 2 - 0.7]] as const;
      for (const [d, m] of at) {
        const from = { x: v.position.x, y: v.position.y + 0.9, z: v.position.z }, dir = { x: d.x * Math.sign(m), y: 0, z: d.z * Math.sign(m) }, need = Math.abs(m) + 0.3;
        if (s.physics.sphereCast(from, dir, 0.28, need, v.id) < need - 0.02) continue;
        const x = v.position.x + d.x * m, z = v.position.z + d.z * m, g = s.world.ground(x, z, v.position.y + 1);
        if (!g || Math.abs(g.y - v.position.y) > 2) continue;
        c?.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
        s.physics.character(v.id)?.setInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false });
        const p = { x, y: g.y + 0.02, z };
        s.entities.mutate(me.id, 'script', (e) => { e.vehicle = null; e.position = p; e.yaw = v.yaw; e.velocity = { x: 0, y: 0, z: 0 }; });
        s.entities.setAuthority(me.id, 'physics');
        s.physics.createCharacter(me.id, p, v.yaw);
        // Stepping out of something that still rolls takes a few quick steps along with it.
        if (speed > 1.5) s.physics.impulse(me.id, { x: v.velocity.x * 0.7 * ARCHETYPES.player.massKg, y: 0, z: v.velocity.z * 0.7 * ARCHETYPES.player.massKg });
        s.input.setContext('foot'); empty(v.id, true);
        s.events.emit('vehicle.exited', { vehicle: v.id, actor: me.id });
        return true;
      }
      return false;
    },
  };
  return {
    control,
    module: {
      name: 'player', init: async () => {}, dispose() { loose.clear(); }, reset() { loose.clear(); lie = 0; },
      tick: {
        // E gets into the nearest vehicle only when the prompt on screen offers a ride or nothing at all: otherwise the key belongs to what it offers.
        control() {
          settle();
          const me = s.entities.get(s.entities.playerId);
          if (me && lie > 0) { const down = lie; lie = 0; s.entities.mutate(me.id, 'script', (e) => { e.downedS = Math.max(e.downedS, down); }); return; }
          if (!me || me.downedS > 0) return;
          const i = s.input;
          if (i.pressed('interact')) { if (me.vehicle !== null) { if (control.exit()) return; } else { const p = s.hud.prompt, v = p === null || (p.key === 'E' && p.text.endsWith('타기')) ? control.nearestVehicle(REACH) : null; if (v !== null && control.enter(v)) return; } }
          const mount = me.vehicle !== null ? s.physics.character(me.vehicle) : null;
          if (me.vehicle !== null && !mount) {
            const steer = i.value('steerRight') - i.value('steerLeft');
            s.physics.vehicle(me.vehicle)?.setInput({ throttle: i.value('throttle'), brake: i.value('brake'), steer, handbrake: i.value('handbrake') > 0.5, hop: i.pressed('jump') });
            return;
          }
          const f = i.value('moveForward') - i.value('moveBack'), r = i.value('moveRight') - i.value('moveLeft'), n = Math.max(1, Math.hypot(f, r));
          const sin = Math.sin(rig.yaw), cos = Math.cos(rig.yaw);
          (mount ?? s.physics.character(me.id))?.setInput({ moveX: (-sin * f + cos * r) / n, moveZ: (-cos * f - sin * r) / n, sprint: i.value('sprint') > 0.5, jump: i.pressed('jump'), crouch: i.value('crouch') > 0.5 });
        },
        resolve() {
          const me = s.entities.get(s.entities.playerId);
          if (!me || me.vehicle === null) return;
          const v = s.entities.get(me.vehicle);
          if (!v) { strand(me); return; }
          const thrown = (s.physics.vehicle(me.vehicle) ?? s.physics.character(me.vehicle))?.thrown;
          if (thrown) { eject(thrown.velocity, thrown.impact); return; }
          s.entities.mutate(me.id, 'script', (e) => { e.position = { ...v.position }; e.yaw = v.yaw; e.velocity = { ...v.velocity }; });
        },
      },
    },
  };
}
