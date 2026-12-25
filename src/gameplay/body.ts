import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { Services } from '../contracts/loop.ts';
import type { MoveProfile } from '../contracts/physics.ts';
import { CHARACTER_PROFILES } from '../physics/profiles.ts';

/** How hard the legs slow a character that runs above its own speed, m/s per tick. Same number as the foot profile in src/physics. */
const LEG_BRAKE = 35 / 60;
/** Longest wait for the floor of a building that is being loaded. */
const FLOOR_WAIT_S = 20;

/** Everything missions do to the player's body: seats, stumbles, bursts of speed, mounts and freezes. */
export class Body {
  private readonly s: Services;
  /** Seconds left of each effect. */
  stumbleS = 0; boostS = 0; boostSpeed = 0;
  /** Most the legs give right now, m/s; missions lower it for heavy or careful loads. */ limit = Infinity;
  /** Steady push such as wind or a slope, m/s^2. */ wind = { x: 0, z: 0 };
  /** The player stands still and the keys belong to a mission. */ frozen = false;
  /** Steady running speed from coffee, m/s; 0 = the own legs. */ cruise = 0;
  /** Seconds of a strong shove left after a meal. */ strongS = 0; /** The next fall does nothing. */ guard = false;
  /** Waits on a floor whose building is still loading; without it the player falls through and wakes up under the hospital. */ private waiting: { at: { x: number; y: number; z: number }; yaw: number; leftS: number } | null = null;
  constructor(s: Services) { this.s = s; }

  me(): Readonly<EntityState> { const p = this.s.entities.get(this.s.entities.playerId); if (!p) throw new Error('there is no player'); return p; }
  /** The animal or chair under the player. Unlike a vehicle it moves as a character. */
  get mount(): { id: EntityId; profile: MoveProfile } | null { const v = this.me().vehicle, c = v === null ? null : this.s.physics.character(v); return c ? { id: c.id, profile: c.profile } : null; }
  /** In something with an engine. */ get driving(): boolean { const v = this.me().vehicle; return v !== null && this.s.physics.vehicle(v) !== null; }
  get onFoot(): boolean { return this.me().vehicle === null; }
  speed(): number { const v = this.me().velocity; return Math.hypot(v.x, v.z); }
  /** The body that walks, gallops or rolls: the player's own or the mount's. */
  character() { return this.s.physics.character(this.me().vehicle ?? this.s.entities.playerId); }

  spawnVehicle(archetype: ArchetypeKey, x: number, z: number, yaw: number, tags: string[] = ['own'], y?: number): EntityId {
    const g = this.s.world.ground(x, z, y);
    if (!g) throw new Error(`no ground for ${archetype} at ${x}, ${z}`);
    const p = { x, y: g.y + 0.25, z }, id = this.s.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype, position: p, yaw, tags: new Set(tags) });
    this.s.physics.createVehicle(id, archetype, p, yaw);
    return id;
  }
  removeVehicle(id: EntityId): void {
    if (!this.s.entities.get(id)) return;
    if (this.me().vehicle === id) { const p = this.me().position; this.leave(p.x, p.z, this.me().yaw); }
    this.s.physics.remove(id); this.s.entities.despawn(id);
  }
  sit(vehicle: EntityId): void {
    if (this.me().vehicle === vehicle) return;
    if (this.me().vehicle !== null) { const p = this.me().position; this.leave(p.x, p.z, this.me().yaw); }
    const id = this.s.entities.playerId;
    this.s.physics.remove(id);
    this.s.entities.setAuthority(id, 'script');
    this.s.entities.mutate(id, 'script', (e) => { e.vehicle = vehicle; });
    this.s.input.setContext(this.s.physics.character(vehicle) ? 'ride' : 'vehicle');
    this.s.events.emit('vehicle.entered', { vehicle, actor: id });
  }
  /** Gets into anything with a seat, also out of the traffic of the simulation. Call it in 'resolve'. */
  board(id: EntityId): void {
    const { s } = this, v = s.entities.get(id); if (!v || this.me().vehicle !== null) return;
    if (v.authority === 'sim') { s.sim.takeover(id); s.entities.setAuthority(id, 'physics'); s.physics.createVehicle(id, v.archetype, { ...v.position }, v.yaw); }
    if (s.physics.vehicle(id) || s.physics.character(id)) this.sit(id);
  }
  private leave(x: number, z: number, yaw: number): void {
    const id = this.s.entities.playerId, vehicle = this.me().vehicle;
    if (vehicle === null) return;
    const p = { x, y: (this.s.world.ground(x, z, this.me().position.y + 0.6) ?? this.s.world.ground(x, z))!.y + 0.02, z };
    this.s.physics.vehicle(vehicle)?.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
    this.s.physics.character(vehicle)?.setInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false });
    this.s.entities.mutate(id, 'script', (e) => { e.vehicle = null; e.position = p; e.yaw = yaw; e.velocity = { x: 0, y: 0, z: 0 }; });
    this.s.entities.setAuthority(id, 'physics');
    this.s.physics.createCharacter(id, p, yaw);
    this.s.input.setContext('foot');
    this.s.events.emit('vehicle.exited', { vehicle, actor: id });
  }
  /** Puts the player on foot at a place: hospital, retry, office. */
  place(x: number, z: number, yaw: number, fromY?: number): void {
    this.unfreeze();
    const g = this.s.world.ground(x, z, fromY);
    if (!g) throw new Error(`no ground at ${x}, ${z}`);
    if (this.me().vehicle !== null) this.leave(x, z, yaw);
    this.character()!.teleport({ x, y: g.y + 0.02, z }, yaw);
    // Rules that run before the next physics step must not see the old place.
    const me = this.me(); if (me.authority === 'physics') this.s.entities.mutate(me.id, 'physics', (e) => { e.position = { x, y: g.y + 0.02, z }; e.yaw = yaw; e.velocity = { x: 0, y: 0, z: 0 }; });
    this.stumbleS = 0; this.boostS = 0; this.wind = { x: 0, z: 0 }; this.limit = Infinity;
    this.waiting = g.placeId === null ? null : { at: { x, y: g.y + 0.02, z }, yaw, leftS: FLOOR_WAIT_S };
  }
  /** Keeps the player where a place was promised until its floor carries. */
  private settle(dt: number): void {
    const w = this.waiting; if (!w) return;
    const hit = this.s.physics.raycast({ x: w.at.x, y: w.at.y + 0.5, z: w.at.z }, { x: 0, y: -1, z: 0 }, 0.8, this.s.entities.playerId);
    if (hit || (w.leftS -= dt) <= 0 || this.me().vehicle !== null || this.me().authority !== 'physics') { this.waiting = null; return; }
    this.character()!.teleport(w.at, w.yaw);
  }

  /** Puts the player on an animal or chair that a mission has placed. From here on physics moves it. */
  ride(id: EntityId): void {
    const e = this.s.entities.get(id);
    if (!e) throw new Error('the mount is gone');
    if (!this.s.physics.character(id)) { this.s.physics.remove(id); this.s.entities.setAuthority(id, 'physics'); this.s.physics.createCharacter(id, { ...e.position }, e.yaw); }
    this.sit(id);
  }
  /** On foot again when the seat is about to go, or is already gone. */
  vacate(id: EntityId): void { if (this.me().vehicle !== id) return; if (this.mount) this.dismount(); else { const p = this.me().position; this.leave(p.x, p.z, this.me().yaw); } }
  /** Gets off beside the mount and leaves it standing. */
  dismount(): EntityId | null {
    const m = this.mount;
    if (!m) return null;
    const me = this.me(), x = me.position.x - Math.cos(me.yaw) * 1.1, z = me.position.z + Math.sin(me.yaw) * 1.1, wall = this.s.world.buildingAt(x, z) !== null;
    this.leave(wall ? me.position.x : x, wall ? me.position.z : z, me.yaw);
    return m.id;
  }
  freeze(): void {
    if (this.frozen || this.me().vehicle !== null) return;
    this.frozen = true;
    this.s.entities.mutate(this.s.entities.playerId, 'physics', (e) => { e.velocity = { x: 0, y: 0, z: 0 }; });
    this.s.entities.setAuthority(this.s.entities.playerId, 'script');
  }
  unfreeze(): void {
    if (!this.frozen) return;
    this.frozen = false;
    if (this.me().vehicle === null) this.s.entities.setAuthority(this.s.entities.playerId, 'physics');
  }
  stumble(seconds: number): void { this.stumbleS = Math.max(this.stumbleS, seconds); this.boostS = 0; }
  boost(seconds: number, speed: number): void { if (this.stumbleS > 0) return; this.boostS = Math.max(this.boostS, seconds); this.boostSpeed = speed; }

  /** Phase 'control', before the player module reads the keys. */
  control(dt: number): void {
    this.settle(dt);
    const me = this.me(), c = this.character();
    this.stumbleS = Math.max(0, this.stumbleS - dt); this.boostS = Math.max(0, this.boostS - dt);
    this.strongS = Math.max(0, this.strongS - dt);
    if (!c || (me.vehicle === null && me.authority !== 'physics')) return;
    if (me.downedS > 0) { c.setInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false }); return; }
    const v = c.velocity, speed = Math.hypot(v.x, v.z), { massKg } = CHARACTER_PROFILES[c.profile];
    const kick = (x: number, z: number): void => { this.s.physics.impulse(c.id, { x: x * massKg, y: 0, z: z * massKg }); };
    if (this.stumbleS > 0) { if (speed > 1.4) { const k = (1.4 - speed) / speed; kick(v.x * k, v.z * k); } }
    else if (speed > this.limit + 0.05 && c.grounded) { const k = (this.limit - 0.45 - speed) / speed; kick(v.x * k, v.z * k); }
    else if (this.boostS > 0 && speed > 3 && c.grounded && this.s.input.value('moveForward') > 0.5) { const want = this.boostSpeed + LEG_BRAKE, k = Math.min(1.4, want - speed) / speed; if (k > 0) kick(v.x * k, v.z * k); }
    if (this.cruise > 0 && this.boostS === 0 && this.stumbleS === 0 && me.vehicle === null && c.profile === 'foot' && c.grounded && speed > 3 && this.s.input.value('sprint') > 0.5) { const want = this.cruise + LEG_BRAKE, k = Math.min(1.4, want - speed) / speed; if (k > 0) kick(v.x * k, v.z * k); }
    if (this.wind.x !== 0 || this.wind.z !== 0) kick(this.wind.x * dt, this.wind.z * dt);
  }
}
