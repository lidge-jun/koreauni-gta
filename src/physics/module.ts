import RAPIER from '@dimforge/rapier3d-compat';
import type { EntityId } from '../contracts/entity.ts';
import { FIXED_DT } from '../contracts/loop.ts';
import type { GameModule, ModuleFactory, Services } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { CharacterController, ColliderSpec, PhysicsPort, RayHit, VehicleController } from '../contracts/physics.ts';
import { WORLD_GRAVITY } from '../contracts/physics.ts';
import type { Surface, SurfaceParams } from '../contracts/world.ts';
import { Character } from './character.ts';
import type { CharacterHost } from './character.ts';
import { profileOf } from './profiles.ts';
import { Proxy } from './proxies.ts';
import { buildingMesh, castSure, Group, groups, queryGroups, SOLID, specDesc, terrainParts, WORLD_GROUPS } from './static.ts';
import { addScaled, clamp, dot, isFiniteVec, length, normalize, quatEuler, scale, sub, v3, yawQuat } from './vec.ts';
import { Vehicle } from './vehicle.ts';
import type { VehicleHost } from './vehicle.ts';

const TERRAIN = 'terrain', CITY = 'city';
const FIND_ANY = queryGroups(Group.World | Group.Vehicle | Group.Character | Group.Prop | Group.VehicleProxy | Group.PedProxy);
/** People and loose objects never pull the camera in. */
const FIND_CAMERA = queryGroups(Group.World | Group.Vehicle | Group.VehicleProxy);
/** Seconds that a rammed car slides after physics has taken it from the simulation. */
const RAMMED_S = 0.9;
/** A body this far below every floor has left the world, metres. */
const LOST = 3;

interface ColliderInfo { entity: EntityId | null; surface: Surface; owner: string | null }
interface StaticRecord { number: number; owner: string; spec: ColliderSpec; p: Vec3; yaw: number; surface: Surface; collider: RAPIER.Collider }
interface Prop { id: EntityId; body: RAPIER.RigidBody; collider: RAPIER.Collider; surface: Surface }
export interface PhysicsStats {
  bodies: number; colliders: number; terrainHeightfields: number; terrainMeshes: number; buildings: number; statics: number;
  /** Bodies that fell out of the world and were put back. Always 0 when the map is sound. */ rescued: number;
}

export class Physics implements PhysicsPort, CharacterHost, VehicleHost {
  world: RAPIER.World;
  readonly stats: PhysicsStats = { bodies: 0, colliders: 0, terrainHeightfields: 0, terrainMeshes: 0, buildings: 0, statics: 0, rescued: 0 };
  private readonly s: Services;
  private readonly queue: RAPIER.EventQueue;
  private readonly info = new Map<number, ColliderInfo>();
  private readonly vehicles = new Map<EntityId, Vehicle>();
  private readonly characters = new Map<EntityId, Character>();
  private readonly props = new Map<EntityId, Prop>();
  private readonly proxies = new Map<EntityId, Proxy>();
  private statics = new Map<number, StaticRecord>();
  private nextStatic = 1;
  /** Colliders were added or removed since the last step, so queries would not see the change yet. */
  private stale = true;
  private readonly recent = new Map<string, { tick: number; impulse: number }>();
  tickCount = 0;

  constructor(s: Services) {
    this.s = s;
    this.queue = new RAPIER.EventQueue(true);
    this.world = this.build();
  }

  private build(): RAPIER.World {
    const world = this.world = new RAPIER.World({ x: 0, y: -WORLD_GRAVITY, z: 0 });
    world.timestep = FIXED_DT;
    // Rapier 0.21 looks at every collider after each step, for pieces that were torn off a soft body. The game has none, and with 4,000 colliders the
    // search takes many times longer than the step. Bodies and colliders that the game removes itself are taken off the list right away.
    world.mapNewSoftBodies = () => {}; world.colliders.unmapRemovedColliders = () => {};
    const { stats } = this, query = this.s.world, t = query.terrain;
    stats.terrainHeightfields = stats.terrainMeshes = stats.buildings = stats.statics = 0;
    this.info.clear();
    const fixed = (desc: RAPIER.ColliderDesc, surface: Surface, owner: string, member = WORLD_GROUPS): RAPIER.Collider => {
      const c = world.createCollider(desc.setCollisionGroups(member).setFriction(query.surfaceParams(surface).colliderFriction));
      this.info.set(c.handle, { entity: null, surface, owner });
      return c;
    };
    for (const part of terrainParts(query)) {
      fixed(part.desc, 'asphalt', TERRAIN);
      if (part.kind === 'heightfield') stats.terrainHeightfields++; else stats.terrainMeshes++;
    }
    for (const b of query.buildings) {
      if (b.owner !== 'city') continue;
      const { vertices, indices } = buildingMesh(b);
      fixed(RAPIER.ColliderDesc.trimesh(vertices, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES), 'stone', CITY);
      stats.buildings++;
    }
    // Invisible walls at the edge of the terrain.
    const x0 = t.x0, z0 = t.z0, x1 = x0 + (t.nx - 1) * t.step, z1 = z0 + (t.nz - 1) * t.step, w = (x1 - x0) / 2, d = (z1 - z0) / 2;
    const edge = groups(Group.Bounds, Group.Vehicle | Group.Prop);
    for (const [hx, hz, x, z] of [[2, d, x0, z0 + d], [2, d, x1, z0 + d], [w, 2, x0 + w, z0], [w, 2, x0 + w, z1]] as const)
      fixed(RAPIER.ColliderDesc.cuboid(hx, 500, hz).setTranslation(x, 0, z), 'stone', 'bounds', edge);
    for (const r of this.statics.values()) { r.collider = this.placeStatic(r.owner, r.spec, r.p, r.yaw, r.surface); stats.statics++; }
    this.stale = true;
    return world;
  }

  /** Puts everything that moves back to nothing. The world and the statics of places stay. */
  reset(): void {
    for (const c of this.characters.values()) c.dispose();
    this.characters.clear(); this.vehicles.clear(); this.props.clear(); this.proxies.clear(); this.recent.clear();
    this.tickCount = 0; this.stats.rescued = 0;
    this.queue.clear();
    this.world.free();
    this.build();
  }
  dispose(): void { this.queue.free(); this.world.free(); }

  /** Lets queries see colliders that were created since the last step. */
  refresh(): void {
    if (!this.stale) return;
    this.world.timestep = 0;
    this.world.step(this.queue);
    this.queue.clear();
    this.world.timestep = FIXED_DT;
    this.stale = false;
  }

  // ---- creation

  private requireNew(id: EntityId): void {
    if (this.s.entities.get(id) === null) throw new Error(`entity ${id} does not exist`);
    if (this.vehicles.has(id) || this.characters.has(id) || this.props.has(id)) throw new Error(`entity ${id} already has a physics body`);
  }
  private requirePose(p: Vec3, yaw: number): void { if (!isFiniteVec(p) || !Number.isFinite(yaw)) throw new Error('physics pose is not a number'); }

  createVehicle(id: EntityId, archetype: string, p: Vec3, yaw: number): VehicleController {
    this.requireNew(id); this.requirePose(p, yaw);
    const proxy = this.proxies.get(id), state = this.s.entities.get(id);
    // A vehicle taken over from the simulation keeps its speed, including what a crash just did to it.
    const vel = proxy?.body.isDynamic() ? proxy.body.linvel() : state?.velocity ?? v3(0, 0, 0), ang = proxy?.body.isDynamic() ? proxy.body.angvel() : v3(0, 0, 0);
    const rammed = proxy?.loose === true;
    if (proxy) this.dropProxy(proxy);
    const v = new Vehicle(this, id, archetype, p, yaw);
    v.body.setLinvel(vel, true); v.body.setAngvel(ang, true);
    // Rammed a moment ago: its tyres have let go, so it slides and spins on before it grips again.
    if (rammed) v.stun(RAMMED_S);
    for (const c of v.colliders) this.info.set(c.handle, { entity: id, surface: 'stone', owner: null });
    this.vehicles.set(id, v); this.stale = true;
    return v;
  }
  createCharacter(id: EntityId, p: Vec3, yaw: number): CharacterController {
    this.requireNew(id); this.requirePose(p, yaw);
    const proxy = this.proxies.get(id);
    if (proxy) this.dropProxy(proxy);
    const c = new Character(this, id, p, yaw);
    c.setProfile(profileOf(this.s.entities.get(id)!.archetype));
    this.characters.set(id, c); this.stale = true;
    return c;
  }
  vehicle(id: EntityId): Vehicle | null { return this.vehicles.get(id) ?? null; }
  character(id: EntityId): Character | null { return this.characters.get(id) ?? null; }

  addDynamic(id: EntityId, c: ColliderSpec, p: Vec3, massKg: number, s: Surface): void {
    this.requireNew(id); this.requirePose(p, 0);
    if (!(massKg > 0)) throw new Error('a dynamic body needs a positive mass');
    if (c.shape === 'trimesh') throw new Error('a dynamic body cannot be a trimesh');
    const state = this.s.entities.get(id);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(yawQuat(state?.yaw ?? 0)).setLinearDamping(0.1).setAngularDamping(0.4).setCcdEnabled(massKg < 5));
    const collider = this.world.createCollider(specDesc(c).setMass(massKg).setFriction(this.s.world.surfaceParams(s).colliderFriction).setRestitution(0.15)
      .setCollisionGroups(groups(Group.Prop, SOLID | Group.Vehicle | Group.Prop | Group.VehicleProxy | Group.PedProxy)), body);
    this.info.set(collider.handle, { entity: id, surface: s, owner: null });
    this.props.set(id, { id, body, collider, surface: s }); this.stale = true;
  }
  addProxy(id: EntityId, c: ColliderSpec): void {
    this.requireNew(id);
    if (this.proxies.has(id)) throw new Error(`entity ${id} already has a proxy`);
    const state = this.s.entities.get(id);
    if (!state) throw new Error(`entity ${id} does not exist`);
    const proxy = new Proxy(this.world, state, c);
    this.info.set(proxy.collider.handle, { entity: id, surface: 'stone', owner: null });
    this.proxies.set(id, proxy); this.stale = true;
  }
  private dropProxy(p: Proxy): void { this.info.delete(p.collider.handle); p.dispose(); this.proxies.delete(p.id); this.stale = true; }

  remove(id: EntityId): void {
    const v = this.vehicles.get(id), c = this.characters.get(id), d = this.props.get(id), p = this.proxies.get(id);
    if (v) { for (const x of v.colliders) this.info.delete(x.handle); v.dispose(); this.vehicles.delete(id); }
    if (c) { c.dispose(); this.characters.delete(id); }
    if (d) { this.info.delete(d.collider.handle); this.world.removeRigidBody(d.body); this.props.delete(id); }
    if (p) this.dropProxy(p);
    if (v || c || d) this.stale = true;
  }

  private placeStatic(owner: string, c: ColliderSpec, p: Vec3, yaw: number, s: Surface): RAPIER.Collider {
    const collider = this.world.createCollider(specDesc(c).setTranslation(p.x, p.y, p.z).setRotation(yawQuat(yaw)).setCollisionGroups(WORLD_GROUPS).setFriction(this.s.world.surfaceParams(s).colliderFriction));
    this.info.set(collider.handle, { entity: null, surface: s, owner });
    return collider;
  }
  addStatic(owner: string, c: ColliderSpec, p: Vec3, yaw: number, s: Surface): number {
    this.requirePose(p, yaw);
    if (owner === TERRAIN || owner === CITY || owner === 'bounds') throw new Error(`'${owner}' is reserved for the generic world`);
    const number = this.nextStatic++;
    this.statics.set(number, { number, owner, spec: c, p: { ...p }, yaw, surface: s, collider: this.placeStatic(owner, c, p, yaw, s) });
    this.stats.statics++; this.stale = true;
    return number;
  }
  removeOwner(owner: string): void {
    for (const r of [...this.statics.values()]) if (r.owner === owner) {
      this.info.delete(r.collider.handle); this.world.removeCollider(r.collider, true); this.statics.delete(r.number); this.stats.statics--; this.stale = true;
    }
  }

  // ---- queries

  private bodyOf(id: EntityId | undefined): RAPIER.RigidBody | undefined {
    if (id === undefined) return undefined;
    return this.vehicles.get(id)?.body ?? this.characters.get(id)?.body ?? this.props.get(id)?.body ?? this.proxies.get(id)?.body;
  }
  raycast(o: Vec3, d: Vec3, max: number, ignore?: EntityId): RayHit | null {
    const dir = this.direction(o, d);
    const hit = castSure(this.world, o, dir, max, true, FIND_ANY, this.bodyOf(ignore));
    if (!hit) return null;
    const point = addScaled(o, dir, hit.timeOfImpact), info = this.infoOf(hit.collider);
    return { point, normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z }, distance: hit.timeOfImpact, entity: info.entity, surface: this.surfaceOf(hit.collider, point) };
  }
  sphereCast(o: Vec3, d: Vec3, radius: number, max: number, ignore?: EntityId): number {
    if (!(radius > 0)) throw new Error('sphereCast needs a positive radius');
    const hit = this.world.castShape(o, { x: 0, y: 0, z: 0, w: 1 }, this.direction(o, d), new RAPIER.Ball(radius), 0, max, true, undefined, FIND_CAMERA, undefined, this.bodyOf(ignore));
    return hit ? Math.min(max, hit.time_of_impact) : max;
  }
  private direction(o: Vec3, d: Vec3): Vec3 {
    this.refresh();
    const l = length(d);
    if (!isFiniteVec(o) || !(l > 1e-9) || !Number.isFinite(l)) throw new Error('a cast needs a finite origin and a direction');
    return scale(d, 1 / l);
  }
  know(c: RAPIER.Collider, id: EntityId): void { this.info.set(c.handle, { entity: id, surface: 'stone', owner: null }); this.stale = true; }
  forget(c: RAPIER.Collider): void { this.info.delete(c.handle); this.stale = true; }
  private infoOf(c: RAPIER.Collider): ColliderInfo {
    const i = this.info.get(c.handle);
    if (!i) throw new Error(`collider ${c.handle} was never registered`);
    return i;
  }
  surfaceOf(c: RAPIER.Collider, p: Vec3): Surface {
    const i = this.infoOf(c);
    if (i.owner !== TERRAIN) return i.surface;
    return this.s.world.ground(p.x, p.z, p.y)?.surface ?? i.surface;
  }
  surfaceParams(s: Surface): SurfaceParams { return this.s.world.surfaceParams(s); }
  wetGrip(s: Surface): number { return s === 'ice' || s === 'indoor' || s === 'water' ? 1 : 1 - 0.22 * this.s.environment.wetness; }
  isPedestrian(c: RAPIER.Collider): boolean { const e = this.infoOf(c).entity; return e !== null && (this.proxies.get(e)?.pedestrian ?? this.characters.has(e)); }

  isProp(b: RAPIER.RigidBody): boolean { const c = b.numColliders() > 0 ? this.infoOf(b.collider(0)).entity : null; return c !== null && this.props.has(c); }

  impulse(id: EntityId, j: Vec3, at?: Vec3): void {
    if (!isFiniteVec(j)) throw new Error('impulse is not a number');
    const c = this.characters.get(id);
    if (c) { c.impulse(j); return; }
    const body = this.vehicles.get(id)?.body ?? this.props.get(id)?.body;
    if (!body) throw new Error(`entity ${id} has no body that can take an impulse`);
    if (at) body.applyImpulseAtPoint(j, at, true); else body.applyImpulse(j, true);
  }

  // ---- crashes

  barged(rider: EntityId, into: RAPIER.Collider, impulse: number, at: Vec3): void {
    const other = this.infoOf(into).entity, last = other === null ? undefined : this.recent.get(`${rider}:${other}`);
    if (other === null) return;
    if (!last || this.tickCount - last.tick >= 20) this.characters.get(rider)?.slowBy(0.08);
    this.report(rider, other, impulse, at);
  }
  /** A heavy landing makes loose things around it jump. */
  stomped(at: Vec3, speed: number): void {
    for (const p of this.props.values()) {
      const to = sub(p.body.translation(), at), d = length(to), mass = p.body.mass();
      if (d > 5 || mass > 120) continue;
      const away = normalize(v3(to.x, 0, to.z)), k = (1 - d / 5) * speed * 0.5 * mass;
      p.body.applyImpulse(v3(away.x * k * 0.5, k, away.z * k * 0.5), true);
    }
  }
  /** Light things in the way of a fast vehicle are batted up and away instead of being ploughed along. */
  private launchProps(dt: number): void {
    if (this.props.size === 0) return;
    for (const v of this.vehicles.values()) {
      const vel = v.body.linvel(), speed = Math.hypot(vel.x, vel.z);
      if (speed < 4) continue;
      const c = v.colliders[0], at = addScaled(c.translation(), vel, dt * 1.5), found: Prop[] = [];
      this.world.intersectionsWithShape(at, c.rotation(), c.shape, (x) => { const e = this.infoOf(x).entity, p = e === null ? undefined : this.props.get(e); if (p) found.push(p); return true; }, undefined, queryGroups(Group.Prop));
      found.sort((a, b) => a.id - b.id);
      for (const p of found) {
        const mass = p.body.mass(), was = p.body.linvel();
        if (mass > Math.min(60, v.spec.massKg * 0.2) || was.x * vel.x + was.z * vel.z > speed * speed) continue;
        const dir = v3(vel.x / speed, 0, vel.z / speed), to = sub(p.body.worldCom(), v.body.worldCom()), aside = dir.x * to.z - dir.z * to.x;
        const out = clamp(aside / (v.spec.width / 2 + 0.3), -1, 1) * 0.3 * speed, light = 1 - mass / 150, go = speed * 1.15 * light;
        p.body.setLinvel(v3(dir.x * go - dir.z * out, Math.max(was.y, 1.5 + speed * 0.32 * light), dir.z * go + dir.x * out), true);
        p.body.setAngvel(v3(dir.z * speed * 0.6, aside * 2, -dir.x * speed * 0.6), true);
        v.body.applyImpulse(scale(dir, -mass * go), true);
        this.report(v.id, p.id, mass * go, p.body.worldCom());
      }
    }
  }

  struck(by: RAPIER.Collider, character: EntityId, impulse: number, at: Vec3): void {
    const id = this.infoOf(by).entity;
    if (id === null) return;
    const v = this.vehicles.get(id);
    if (v) { const u = normalize(v.body.linvel()); v.body.applyImpulseAtPoint(scale(u, -impulse), at, true); }
    this.report(id, character, impulse, at);
  }
  /** One report per pair and crash; a clearly harder follow-up is reported again. */
  private report(vehicle: EntityId, other: EntityId | null, impulse: number, at: Vec3): void {
    const key = `${vehicle}:${other ?? 0}`, last = this.recent.get(key);
    if (last && this.tickCount - last.tick < 20 && impulse < last.impulse * 1.5) { last.tick = this.tickCount; return; }
    this.recent.set(key, { tick: this.tickCount, impulse });
    this.s.events.emit('vehicle.collided', { vehicle, other, impulse, at: { x: at.x, y: at.y, z: at.z } });
  }
  private hitPedestrians(): void {
    if (this.proxies.size === 0) return;
    for (const v of this.vehicles.values()) {
      const vel = v.body.linvel();
      if (length(vel) < 1) continue;
      const found: { proxy: Proxy; at: Vec3 }[] = [], c = v.colliders[0];
      this.world.intersectionsWithShape(c.translation(), c.rotation(), c.shape, (x) => {
        const e = this.infoOf(x).entity, proxy = e === null ? undefined : this.proxies.get(e);
        if (proxy) found.push({ proxy, at: x.translation() });
        return true;
      }, undefined, queryGroups(Group.PedProxy));
      found.sort((a, b) => a.proxy.id - b.proxy.id);
      for (const { proxy, at } of found) {
        const to = normalize(sub(at, v.body.worldCom())), closing = dot(sub(vel, proxy.body.linvel()), to);
        if (closing < 1) continue;
        const key = `${v.id}:${proxy.id}`, last = this.recent.get(key), mass = proxy.collider.mass(), impulse = closing * mass;
        if (!last || this.tickCount - last.tick >= 20) v.body.applyImpulseAtPoint(scale(normalize(vel), -impulse), at, true);
        this.report(v.id, proxy.id, impulse, at);
      }
    }
  }
  private readContacts(before: Map<EntityId, Vec3>): void {
    const hits: { a: RAPIER.Collider; b: RAPIER.Collider; force: number }[] = [];
    this.queue.drainContactForceEvents((e) => { hits.push({ a: this.world.getCollider(e.collider1()), b: this.world.getCollider(e.collider2()), force: e.totalForceMagnitude() }); });
    hits.sort((p, q) => p.a.handle - q.a.handle || p.b.handle - q.b.handle);
    const pairs = new Map<string, { vehicle: Vehicle; other: EntityId | null; force: number; at: Vec3 }>();
    for (const { a, b, force } of hits) {
      const ea = this.infoOf(a).entity, eb = this.infoOf(b).entity;
      let at: Vec3 | null = null;
      this.world.contactPair(a, b, (m) => { if (!at && m.numSolverContacts() > 0) { const p = m.solverContactPoint(0); if (p) at = { x: p.x, y: p.y, z: p.z }; } });
      for (const [self, other] of [[ea, eb], [eb, ea]] as const) {
        const vehicle = self === null ? undefined : this.vehicles.get(self);
        if (!vehicle) continue;
        const key = `${vehicle.id}:${other ?? 0}`, seen = pairs.get(key), where = at ?? vehicle.body.worldCom();
        if (!seen) pairs.set(key, { vehicle, other, force, at: where }); else { if (force > seen.force) seen.at = where; seen.force += force; }
      }
    }
    for (const { vehicle, other, force, at } of pairs.values()) {
      const was = before.get(vehicle.id), change = was ? length(sub(vehicle.body.linvel(), was)) : 0, impulse = force * FIXED_DT;
      if (was && change > 1) vehicle.crash(change, was);
      // Resting on the ground on its roof also presses hard; a crash changes the speed.
      if (change < 0.6 || impulse < vehicle.spec.massKg * 0.5) continue;
      this.report(vehicle.id, other, impulse, at);
      if (other !== null) this.proxies.get(other)?.release();
    }
  }

  // ---- the fixed step

  tick(dt: number): void {
    if (Math.abs(dt - FIXED_DT) > 1e-9) throw new Error(`physics needs a fixed step of ${FIXED_DT} s, got ${dt}`);
    this.tickCount++;
    const { entities } = this.s;
    for (const map of [this.vehicles, this.characters, this.props, this.proxies]) for (const id of [...map.keys()]) if (entities.get(id) === null) this.remove(id);
    this.refresh();

    const own = entities.get(entities.playerId)?.vehicle ?? null, places: Vec3[] = [];
    for (const v of this.vehicles.values()) {
      const s = entities.get(v.id);
      if (s && s.authority !== 'physics') { v.teleport(s.position, s.yaw); continue; }
      if (v.body.isCcdEnabled() !== (v.id === own)) v.body.enableCcd(v.id === own);
      if (v.balance) v.balance.ridden = v.id === own && v.thrown === null;
      if (v.id !== own) v.thrown = null;
      if (!v.body.isSleeping()) places.push(v.body.translation());
    }
    for (const p of this.proxies.values()) { const s = entities.get(p.id); if (s) p.follow(s, dt, places); }
    for (const c of this.characters.values()) this.moveCharacter(c, dt, own);
    this.hitPedestrians();
    this.launchProps(dt);
    const before = new Map<EntityId, Vec3>();
    for (const v of this.vehicles.values()) { before.set(v.id, v.body.linvel()); if (entities.get(v.id)?.authority === 'physics') v.tick(dt); }

    this.world.step(this.queue);
    this.stale = false;
    this.readContacts(before);
    this.rescue();
    this.writePoses();
    if (this.tickCount % 600 === 0) for (const [k, r] of this.recent) if (this.tickCount - r.tick > 60) this.recent.delete(k);
    this.stats.bodies = this.world.bodies.len(); this.stats.colliders = this.world.colliders.len();
  }

  private moveCharacter(c: Character, dt: number, own: EntityId | null): void {
    const s = this.s.entities.get(c.id);
    if (!s) return;
    // Seated or moved by a script: no collision, and the body waits at the entity's place.
    if (s.vehicle !== null || s.authority !== 'physics') { c.setActive(false); c.body.setTranslation(s.position, false); c.yaw = s.yaw; return; }
    c.setActive(true);
    c.downed = s.downedS > 0;
    if (own !== c.id) c.thrown = null;
    c.tick(dt);
  }

  private rescue(): void {
    const { world } = this.s;
    const lost = (p: Vec3): boolean => p.y < world.terrainHeight(p.x, p.z) - LOST && world.ground(p.x, p.z, p.y) === null;
    const home = (id: EntityId, p: Vec3): Vec3 => {
      this.stats.rescued++;
      const y = (world.ground(p.x, p.z)?.y ?? world.terrainHeight(p.x, p.z)) + 0.3;
      console.error(`physics: entity ${id} fell out of the world at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) and was put back`);
      return v3(p.x, y, p.z);
    };
    for (const v of this.vehicles.values()) { const p = v.body.translation(); if (lost(p)) v.teleport(home(v.id, p), quatEuler(v.body.rotation()).yaw); }
    for (const c of this.characters.values()) { const p = c.position(); if (c.active && lost(p)) c.teleport(home(c.id, p), c.yaw); }
    for (const d of this.props.values()) { const p = d.body.translation(); if (lost(p)) { d.body.setTranslation(home(d.id, p), true); d.body.setLinvel(v3(0, 0, 0), true); } }
  }

  private writePoses(): void {
    const { entities } = this.s;
    const write = (id: EntityId, p: Vec3, yaw: number, pitch: number, roll: number, vel: Vec3): void => {
      if (entities.get(id)?.authority !== 'physics') return;
      entities.mutate(id, 'physics', (s) => {
        s.position.x = p.x; s.position.y = p.y; s.position.z = p.z; s.yaw = yaw; s.pitch = pitch; s.roll = roll;
        s.velocity.x = vel.x; s.velocity.y = vel.y; s.velocity.z = vel.z;
      });
    };
    for (const v of this.vehicles.values()) { v.sync(); const e = quatEuler(v.body.rotation()); write(v.id, v.body.translation(), e.yaw, e.pitch, e.roll, v.body.linvel()); }
    for (const d of this.props.values()) { const e = quatEuler(d.body.rotation()); write(d.id, d.body.translation(), e.yaw, e.pitch, e.roll, d.body.linvel()); }
    for (const c of this.characters.values()) if (c.active) write(c.id, c.drawnPosition(), c.yaw, 0, 0, c.velocity);
  }

  /** Fingerprint of every moving body, for comparing two runs. */
  hash(): string {
    let h = 0x811c9dc5;
    const f = new Float64Array(1), b = new Uint8Array(f.buffer);
    const put = (x: number): void => { f[0] = x; for (const byte of b) h = Math.imul(h ^ byte, 0x01000193) >>> 0; };
    const bodies: [EntityId, RAPIER.RigidBody][] = [...[...this.vehicles.values(), ...this.characters.values(), ...this.props.values(), ...this.proxies.values()].map((x): [EntityId, RAPIER.RigidBody] => [x.id, x.body])].sort((x, y) => x[0] - y[0]);
    for (const [id, body] of bodies) { put(id); const p = body.translation(), q = body.rotation(), v = body.linvel(); for (const x of [p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z]) put(x); }
    return h.toString(16).padStart(8, '0');
  }
}

export const createModule: ModuleFactory = (s: Services): GameModule => {
  let physics: Physics | null = null;
  return {
    name: 'physics',
    async init() { await RAPIER.init(); physics = new Physics(s); s.physics = physics; },
    tick: { physics: ({ dt }) => { if (!physics) throw new Error('physics ticked before init'); physics.tick(dt); } },
    reset() { physics?.reset(); },
    dispose() { physics?.dispose(); physics = null; },
  };
};
