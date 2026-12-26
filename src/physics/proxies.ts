import RAPIER from '@dimforge/rapier3d-compat';
import { EntityKind, kindOf } from '../contracts/entity.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { ColliderSpec } from '../contracts/physics.ts';
import { ARCHETYPES } from '../contracts/archetypes.ts';
import { DamageBook, bookOf, bumpImpulse, spinOut } from './vehicle_damage.ts';
import type { Size } from './vehicle_damage.ts';
import { Group, groups, queryGroups, specDesc, specHalfHeight } from './static.ts';
import { add, conjugate, dot, eulerQuat, length, rotate, rotationBetween, scale, sub, v3 } from './vec.ts';

/** A physics vehicle this close turns a kinematic vehicle proxy into one with real mass, metres. */
const NEAR = 14;
/** After a crash the proxy moves freely for this long, unless the vehicle is handed to physics. */
const FREE_S = 0.6;
/** A released proxy rejoins its spline at a bounded speed, so authority changes never launch it. */
const REJOIN_S = 0.38, REJOIN_MAX = 16, REJOIN_ANGULAR = 6;
/** A proxy can be handed back only when its target is close and the target volume is clear. */
const REJOIN_DISTANCE = 0.35, REJOIN_SPEED = 2.2;
/** Larger jumps are teleports, metres per tick. */
const JUMP = 2.5;
const VEHICLE_PROXY_HITS = Group.World | Group.Bounds | Group.Vehicle | Group.Prop | Group.VehicleProxy;
const PROXY_QUERY = queryGroups(Group.Vehicle | Group.VehicleProxy | Group.Prop);

interface ProxyContact { at: Vec3; push: Vec3; impulse: number }
interface ProxyPair { tick: number; blow: number }

/** Collision body of an agent that the simulation moves. The entity position is on the ground. */
export class Proxy {
  readonly id: EntityId;
  readonly pedestrian: boolean;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly world: RAPIER.World;
  private readonly lift: number;
  private readonly mass: number;
  private readonly size: Size;
  private readonly book: DamageBook;
  private readonly nearby: RAPIER.Ball | null;
  private free = 0;
  private reclaiming = false;
  private clock = 0;
  private readonly contacts = new Map<number, ProxyPair>();

  constructor(world: RAPIER.World, s: Readonly<EntityState>, c: ColliderSpec) {
    this.world = world; this.id = s.id;
    const kind = kindOf(s.id);
    this.pedestrian = kind !== EntityKind.Vehicle;
    this.lift = specHalfHeight(c);
    const q = eulerQuat(s.yaw, s.pitch, s.roll), at = this.centre(s, q);
    const mass = Object.hasOwn(ARCHETYPES, s.archetype) ? ARCHETYPES[s.archetype as keyof typeof ARCHETYPES].massKg : null;
    if (mass === null) throw new Error(`proxy ${s.id} has the unknown archetype '${s.archetype}'`);
    this.mass = mass;
    const [length, width, height] = ARCHETYPES[s.archetype as keyof typeof ARCHETYPES].size;
    this.size = { length, width, height };
    this.book = bookOf(world);
    this.nearby = this.pedestrian ? null : new RAPIER.Ball(NEAR);
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z).setRotation(q).setCanSleep(true).setUserData({ id: this.id, size: this.size }).setCcdEnabled(true));
    this.collider = world.createCollider(specDesc(c).setMass(mass).setFriction(0.3).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.08).setCollisionGroups(this.pedestrian ? groups(Group.PedProxy, Group.Prop) : groups(Group.VehicleProxy, VEHICLE_PROXY_HITS)), this.body);
  }
  private centre(s: Readonly<EntityState>, q: { x: number; y: number; z: number; w: number }): Vec3 { return add(s.position, rotate(q, v3(0, this.lift, 0))); }

  /** True while a crash is throwing it about. */
  get loose(): boolean { return this.free > 0; }
  /** Lets the body react to a crash instead of following the simulation. */
  release(): void {
    if (!this.body.isDynamic()) return;
    this.free = FREE_S; this.reclaiming = true;
    this.body.setGravityScale(1, true); this.body.setLinearDamping(1.6); this.body.setAngularDamping(3.2);
  }

  private nearbyProxy(at: Vec3, q: { x: number; y: number; z: number; w: number }): boolean {
    if (!this.nearby) return false;
    let found = false;
    this.world.intersectionsWithShape(at, q, this.nearby, () => { found = true; return false; }, undefined, queryGroups(Group.VehicleProxy), undefined, this.body);
    return found;
  }

  private clearTarget(at: Vec3, q: { x: number; y: number; z: number; w: number }): boolean {
    let blocked = false;
    this.world.intersectionsWithShape(at, q, this.collider.shape, () => { blocked = true; return false; }, undefined, PROXY_QUERY, undefined, this.body);
    return !blocked;
  }

  private contactWith(other: RAPIER.Collider): ProxyContact | null {
    let result: ProxyContact | null = null;
    this.world.contactPair(this.collider, other, (m, flipped) => {
      const n = m.numContacts(); let count = 0, impulse = 0, x = 0, y = 0, z = 0;
      for (let i = 0; i < n; i++) {
        if (m.contactDist(i) > 0.05) continue;
        const p = flipped ? m.localContactPoint2(i) : m.localContactPoint1(i); if (!p) continue;
        impulse += Math.max(0, m.contactImpulse(i)); x += p.x; y += p.y; z += p.z; count++;
      }
      if (count === 0) return;
      const normal = m.normal(), side = flipped ? 1 : -1, nl = Math.hypot(normal.x, normal.y, normal.z) || 1;
      result = { at: add(this.collider.translation(), rotate(this.collider.rotation(), v3(x / count, y / count, z / count))), push: v3(normal.x * side / nl, normal.y * side / nl, normal.z * side / nl), impulse };
    });
    return result;
  }

  /** Proxy pairs have no Vehicle instance to run the damage callback, so book their collision here. */
  private resolveProxyContacts(): void {
    if (this.pedestrian || !this.body.isDynamic()) return;
    const tick = ++this.clock;
    for (const [handle, pair] of this.contacts) if (this.clock - pair.tick > 45) this.contacts.delete(handle);
    this.world.contactPairsWith(this.collider, (other) => {
      if (((other.collisionGroups() >>> 16) & Group.VehicleProxy) === 0) return;
      const theirs = other.parent(), data = theirs?.userData;
      if (!theirs || !theirs.isDynamic() || !data || typeof data !== 'object' || !('id' in data) || typeof data.id !== 'number') return;
      const otherId = data.id;
      const c = this.contactWith(other); if (!c) return;
      const theirsMass = Math.max(1, theirs.mass()), relative = sub(this.body.linvel(), theirs.linvel()), closing = Math.max(0, -dot(relative, c.push));
      const effective = Math.max(closing, c.impulse * (1 / this.mass + 1 / theirsMass));
      if (effective < 0.35) return;
      const prior = this.contacts.get(theirs.handle); if (prior && tick - prior.tick < 60 && effective < prior.blow * 1.5) { prior.tick = tick; return; }
      const stamp = this.book.proxyTick(); if (!this.book.claimProxy(this.body.handle, theirs.handle, stamp)) { this.contacts.set(theirs.handle, { tick, blow: effective }); return; }
      this.contacts.set(theirs.handle, { tick, blow: effective });
      const aBlow = effective * (2 * theirsMass) / (this.mass + theirsMass), bBlow = effective * (2 * this.mass) / (this.mass + theirsMass), a = this.book.of(this.id), b = this.book.of(otherId as EntityId);
      const localA = rotate(conjugate(this.body.rotation()), sub(c.at, this.body.translation())), localB = rotate(conjugate(theirs.rotation()), sub(c.at, theirs.translation()));
      a.take(stamp, aBlow, localA, c.push, this.size); b.take(stamp, bBlow, localB, scale(c.push, -1), this.sizeOf(theirs));
      const side = v3(-c.push.z, 0, c.push.x), slip = dot(relative, side), { hook } = bumpImpulse(effective, slip, c.impulse, 0.08, this.mass, theirsMass);
      if (Math.abs(hook) > 0) { const j = scale(side, hook); this.body.applyImpulseAtPoint(j, c.at, true); theirs.applyImpulseAtPoint(scale(j, -1), c.at, true); }
      this.turn(c, aBlow, this.size, this.body); this.turn({ at: localB, push: scale(c.push, -1), impulse: c.impulse }, bBlow, this.sizeOf(theirs), theirs);
    });
  }

  private sizeOf(body: RAPIER.RigidBody): Size {
    const data = body.userData;
    if (data && typeof data === 'object' && 'size' in data && data.size && typeof data.size === 'object') return data.size as Size;
    return this.size;
  }

  private turn(c: ProxyContact, blow: number, size: Size, body: RAPIER.RigidBody): void {
    const out = spinOut(c.at, c.push, blow, length(body.linvel()), size); if (!out) return;
    const ang = body.angvel(); body.setAngvel(v3(ang.x, ang.y + out.turn, ang.z), true);
  }

  private recover(at: Vec3, q: { x: number; y: number; z: number; w: number }, dt: number, near: boolean): boolean {
    const move = sub(at, this.body.translation()), distance = length(move), desired = scale(move, 1 / Math.max(REJOIN_S, dt));
    const speed = length(desired), velocity = speed > REJOIN_MAX ? scale(desired, REJOIN_MAX / speed) : desired;
    this.body.setGravityScale(1, true); this.body.setLinearDamping(1.6); this.body.setAngularDamping(3.2); this.body.setLinvel(velocity, true);
    const turn = scale(rotationBetween(this.body.rotation(), q), 1 / REJOIN_S), angular = length(turn);
    this.body.setAngvel(angular > REJOIN_ANGULAR ? scale(turn, REJOIN_ANGULAR / angular) : turn, true);
    if (distance > REJOIN_DISTANCE || length(this.body.linvel()) > REJOIN_SPEED || angular > REJOIN_ANGULAR * 0.5) return false;
    if (near) { this.reclaiming = false; this.body.setGravityScale(0, true); this.body.setLinearDamping(0.8); this.body.setAngularDamping(1.5); return false; }
    if (!this.clearTarget(at, q)) return false;
    this.body.setTranslation(at, true); this.body.setRotation(q, true); this.body.setLinvel(v3(0, 0, 0), true); this.body.setAngvel(v3(0, 0, 0), true);
    this.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); this.body.setGravityScale(0, true); this.body.setLinearDamping(0); this.body.setAngularDamping(0); this.reclaiming = false; return true;
  }

  follow(s: Readonly<EntityState>, dt: number, vehicles: readonly Vec3[]): void {
    const q = eulerQuat(s.yaw, s.pitch, s.roll), at = this.centre(s, q), { body } = this;
    if (!this.pedestrian) {
      this.resolveProxyContacts();
      const near = vehicles.some((v) => Math.abs(v.x - at.x) < NEAR && Math.abs(v.z - at.z) < NEAR && Math.abs(v.y - at.y) < NEAR) || this.nearbyProxy(at, q);
      if (!body.isDynamic() && near) { body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); body.setGravityScale(0, true); body.setLinearDamping(0.8); body.setAngularDamping(1.5); }
      if (body.isDynamic() && this.free <= 0 && !near) this.reclaiming = true;
      if (this.free > 0) { this.free = Math.max(0, this.free - dt); return; }
      if (body.isDynamic() && this.reclaiming && this.recover(at, q, dt, near)) return;
    }
    const move = sub(at, body.translation());
    if (length(move) > JUMP && !body.isDynamic()) { body.setTranslation(at, true); body.setRotation(q, true); return; }
    if (body.isDynamic()) {
      const desired = scale(move, 1 / dt), speed = length(desired), velocity = speed > REJOIN_MAX ? scale(desired, REJOIN_MAX / speed) : desired;
      body.setGravityScale(0, true); body.setLinearDamping(0.8); body.setAngularDamping(1.5); body.setLinvel(velocity, true); body.setAngvel(scale(rotationBetween(body.rotation(), q), Math.min(1 / dt, REJOIN_ANGULAR)), true);
    }
    else { body.setNextKinematicTranslation(at); body.setNextKinematicRotation(q); }
  }
  dispose(): void { this.world.removeRigidBody(this.body); }
}
