import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { Services } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';
import { yawOf } from '../contracts/math.ts';
import { Track } from './track.ts';

export interface Actor {
  readonly id: EntityId; owner: string;
  /** What the actor does when nothing disturbs it. Returns the wanted velocity on the ground, m/s. */ brain: (a: Actor, s: Readonly<EntityState>, dt: number) => { x: number; z: number };
  /** Where the actor looks while standing; null keeps the direction of travel. */ face: number | null;
  /** Keeps looking at face while moving. */ gaze: boolean;
  /** Added to the ground height, metres. */ lift: number;
  /** Knock-back velocity, m/s. */ push: { x: number; z: number };
  staggerS: number; fleeS: number; from: { x: number; z: number };
  /** Speed while fleeing from a megaphone; 0 = never flees. */ courage: number;
  borrowed: boolean;
  /** Seconds an agent of the simulation still follows its brain before it is given back. */ leadS: number;
}
export type Brain = Actor['brain'];
export const stand: Brain = () => ({ x: 0, z: 0 });
export const walkTo = (x: number, z: number, speed: () => number, stop = 0.4): Brain => (_a, s) => {
  const dx = x - s.position.x, dz = z - s.position.z, d = Math.hypot(dx, dz);
  return d < stop ? { x: 0, z: 0 } : { x: (dx / d) * speed(), z: (dz / d) * speed() };
};
/** Follows a track with a side offset; done() runs once at the end. */
export const follow = (track: Track, speed: () => number, side = 0, done: () => void = () => {}, start = 0): Brain => {
  let s = start, ended = false;
  return (_a, e, dt) => {
    const v = speed(), to = track.at(s + 1.2, side), gap = Math.hypot(to.x - e.position.x, to.z - e.position.z);
    if (gap < 3) s = Math.min(track.length, s + v * dt);
    if (s >= track.length - 0.3) { if (!ended) { ended = true; done(); } return { x: 0, z: 0 }; }
    return gap < 0.05 ? { x: 0, z: 0 } : { x: ((to.x - e.position.x) / gap) * v, z: ((to.z - e.position.z) / gap) * v };
  };
};
/** Follows a track to its end, turns round and comes back. */
export const toAndFro = (track: Track, speed: () => number, side = 0, start = 0): Brain => {
  let s = start, way: 1 | -1 = 1;
  return (_a, e, dt) => {
    const v = speed(), to = track.at(s + 1.2 * way, side), gap = Math.hypot(to.x - e.position.x, to.z - e.position.z);
    if (gap < 3) s = Math.max(0, Math.min(track.length, s + v * dt * way));
    if (way > 0 ? s >= track.length - 0.3 : s <= 0.3) way = way > 0 ? -1 : 1;
    return gap < 0.05 ? { x: 0, z: 0 } : { x: ((to.x - e.position.x) / gap) * v, z: ((to.z - e.position.z) / gap) * v };
  };
};
/** Walks back and forth between two points. */
export const pace = (a: { x: number; z: number }, b: { x: number; z: number }, speed: number, phase: number): Brain => {
  let toB = phase < 0.5;
  return (_x, s) => {
    const t = toB ? b : a, dx = t.x - s.position.x, dz = t.z - s.position.z, d = Math.hypot(dx, dz);
    if (d < 0.35) toB = !toB;
    return d < 0.05 ? { x: 0, z: 0 } : { x: (dx / d) * speed, z: (dz / d) * speed };
  };
};

const PEDS: readonly ArchetypeKey[] = ['studentA', 'studentB', 'studentC', 'studentD'];
/** People, animals and rivals that missions place and move themselves. */
export class Cast {
  private readonly s: Services;
  private readonly actors = new Map<EntityId, Actor>();
  constructor(s: Services) { this.s = s; }

  student(i: number): ArchetypeKey { return PEDS[Math.abs(i) % PEDS.length]; }
  add(owner: string, archetype: ArchetypeKey, x: number, z: number, o: { yaw?: number; brain?: Brain; solid?: boolean; courage?: number; tags?: string[]; y?: number; lift?: number } = {}): Actor {
    const { kind, size } = ARCHETYPES[archetype], g = this.s.world.ground(x, z, o.y);
    if (!g) throw new Error(`${owner}: ${archetype} would stand outside the map at ${x}, ${z}`);
    const id = this.s.entities.spawn(kind, { authority: 'script', archetype, position: { x, y: g.y + (o.lift ?? 0), z }, yaw: o.yaw ?? 0, tags: new Set(['mission', ...(o.tags ?? [])]) });
    if (kind === EntityKind.Vehicle) { if (o.solid) this.s.physics.addProxy(id, { shape: 'box', half: { x: size[1] / 2, y: size[2] / 2, z: size[0] / 2 } }); } else if (o.solid ?? kind === EntityKind.Ped) this.s.physics.addProxy(id, { shape: 'capsule', halfHeight: Math.max(0.05, size[2] / 2 - 0.26), radius: 0.26 });
    const a: Actor = { id, owner, brain: o.brain ?? stand, face: o.yaw ?? null, gaze: false, lift: o.lift ?? 0, push: { x: 0, z: 0 }, staggerS: 0, fleeS: 0, from: { x: 0, z: 0 }, courage: o.courage ?? (kind === EntityKind.Ped ? 4.6 : 0), borrowed: false, leadS: 0 };
    this.actors.set(id, a);
    return a;
  }
  get(id: EntityId): Actor | null { return this.actors.get(id) ?? null; }
  state(a: Actor): Readonly<EntityState> { const s = this.s.entities.get(a.id); if (!s) throw new Error(`${a.owner}: actor ${a.id} is gone`); return s; }
  alive(a: Actor): boolean { return this.s.entities.get(a.id) !== null; }
  /** Set by the game: gets the player off before something with a seat disappears. */ vacate: (id: EntityId) => void = () => {};
  drop(a: Actor): void { this.vacate(a.id); this.actors.delete(a.id); if (this.s.entities.get(a.id)) { this.s.physics.remove(a.id); this.s.entities.despawn(a.id); } }
  clear(owner: string): void { for (const a of [...this.actors.values()]) if (a.owner === owner) this.drop(a); }
  clearAll(): void { for (const a of [...this.actors.values()]) if (a.borrowed) this.giveBack(a); else this.drop(a); }
  /** Keeps an actor when its activity ends, such as a tamed tiger. */
  adopt(a: Actor, owner: string): void { a.owner = owner; }
  /** Moves an actor at once, out of sight of the player or as a leap. */
  jump(a: Actor, x: number, z: number, fromY?: number): void { const g = this.s.world.ground(x, z, fromY); if (g) this.s.entities.mutate(a.id, 'script', (e) => { e.position = { x, y: g.y + a.lift, z }; }); }
  /** Borrows people around a place who then follow a brain for a while. Call it in 'resolve'. */
  gather(x: number, z: number, radius: number, most: number, seconds: number, brain: (slot: number) => Brain): number {
    const found: EntityId[] = []; this.s.entities.query(x, z, radius, [EntityKind.Ped], found); let n = 0;
    for (const id of found) {
      if (n >= most) break; const e = this.s.entities.get(id); if (!e || e.authority !== 'sim' || e.downedS > 0 || this.actors.has(id)) continue;
      this.s.sim.takeover(id); this.s.entities.setAuthority(id, 'script');
      this.actors.set(id, { id, owner: 'sim', brain: brain(n), face: null, gaze: false, lift: 0, push: { x: 0, z: 0 }, staggerS: 0, fleeS: 0, from: { x: 0, z: 0 }, courage: 0, borrowed: true, leadS: seconds }); n++;
    }
    return n;
  }
  count(owner: string): number { let n = 0; for (const a of this.actors.values()) if (a.owner === owner) n++; return n; }

  /**
   * Pushes a person away. Agents of the simulation are borrowed for the time of the fall and given back.
   * Call it in 'resolve', as the simulation contract asks for hand-overs.
   */
  hit(id: EntityId, dir: { x: number; z: number }, speed: number, downS: number, by: EntityId | null): boolean {
    const s = this.s.entities.get(id);
    if (!s || s.downedS > 0) return false;
    let a = this.actors.get(id);
    if (!a) {
      if (s.authority !== 'sim') return false;
      this.s.sim.takeover(id); this.s.entities.setAuthority(id, 'script');
      a = { id, owner: 'sim', brain: stand, face: null, gaze: false, lift: 0, push: { x: 0, z: 0 }, staggerS: 0, fleeS: 0, from: { x: 0, z: 0 }, courage: 0, borrowed: true, leadS: 0 };
      this.actors.set(id, a);
    }
    const l = Math.hypot(dir.x, dir.z) || 1;
    a.push = { x: (dir.x / l) * speed, z: (dir.z / l) * speed }; a.staggerS = 0.45;
    if (downS > 0) { this.s.entities.mutate(id, 'script', (e) => { e.downedS = downS; }); this.s.events.emit('entity.downed', { id, by }); }
    return true;
  }
  /** Everyone in range runs away from a loud noise. */
  scare(x: number, z: number, radius: number): number {
    let n = 0;
    for (const a of this.actors.values()) {
      const s = this.s.entities.get(a.id);
      if (!s || a.courage <= 0 || s.downedS > 0 || Math.hypot(s.position.x - x, s.position.z - z) > radius) continue;
      a.fleeS = 2.6; a.from = { x, z }; n++;
    }
    return n;
  }
  private giveBack(a: Actor): void { this.actors.delete(a.id); if (this.s.entities.get(a.id)) { this.s.entities.setAuthority(a.id, 'sim'); this.s.sim.release(a.id); } }

  tick(dt: number): void {
    const { entities, world, physics } = this.s;
    for (const a of [...this.actors.values()]) {
      const s = entities.get(a.id);
      if (!s) { this.actors.delete(a.id); continue; }
      if (s.authority !== 'script') continue;
      let v = { x: 0, z: 0 };
      if (s.downedS > 0) entities.mutate(a.id, 'script', (e) => { e.downedS = Math.max(0, e.downedS - dt); });
      else if (a.staggerS > 0) a.staggerS -= dt;
      else if (a.leadS > 0) { a.leadS -= dt; v = a.brain(a, s, dt); }
      else if (a.borrowed) { this.giveBack(a); continue; }
      else if (a.fleeS > 0) {
        a.fleeS -= dt;
        const dx = s.position.x - a.from.x, dz = s.position.z - a.from.z, d = Math.hypot(dx, dz) || 1;
        v = { x: (dx / d) * a.courage, z: (dz / d) * a.courage };
      } else v = a.brain(a, s, dt);
      const fade = Math.exp(-5 * dt);
      a.push.x *= fade; a.push.z *= fade;
      let vx = v.x + a.push.x, vz = v.z + a.push.z;
      const speed = Math.hypot(vx, vz);
      let x = s.position.x, z = s.position.z;
      if (speed > 0.02) {
        // Knocked or frightened people stop at walls; people on their own way were given a clear path.
        if (a.staggerS > 0 || a.fleeS > 0 || s.downedS > 0) {
          const chest: Vec3 = { x, y: s.position.y + 0.9, z };
          if (physics.sphereCast(chest, { x: vx, y: 0, z: vz }, 0.25, 0.35, a.id) < 0.34) { vx = 0; vz = 0; }
        }
        x += vx * dt; z += vz * dt;
      }
      const g = world.ground(x, z, s.position.y - a.lift + 0.4);
      if (!g) { vx = 0; vz = 0; x = s.position.x; z = s.position.z; }
      const y = (g ? g.y : s.position.y - a.lift) + a.lift, walking = Math.hypot(v.x, v.z) > 0.1;
      const yaw = a.face !== null && (a.gaze || !walking) ? a.face : walking ? yawOf(v.x, v.z) : s.yaw, turn = Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw));
      // A long machine that spins like a person would hit its neighbours like a bat.
      const spin = s.kind === EntityKind.Vehicle ? 1.3 : 9;
      entities.mutate(a.id, 'script', (e) => {
        e.velocity.x = vx; e.velocity.z = vz; e.velocity.y = (y - e.position.y) / dt;
        e.position.x = x; e.position.y = y; e.position.z = z; e.yaw += Math.max(-spin * dt, Math.min(spin * dt, turn));
      });
    }
  }
}
