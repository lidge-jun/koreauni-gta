import RAPIER from '@dimforge/rapier3d-compat';
import { EntityKind, kindOf } from '../contracts/entity.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { ColliderSpec } from '../contracts/physics.ts';
import { ARCHETYPES } from '../contracts/archetypes.ts';
import { Group, groups, specDesc, specHalfHeight } from './static.ts';
import { add, eulerQuat, length, rotate, rotationBetween, scale, sub, v3 } from './vec.ts';

/** A physics vehicle this close turns a kinematic vehicle proxy into one with real mass, metres. */
const NEAR = 14;
/** After a crash the proxy moves freely for this long, unless the vehicle is handed to physics. */
const FREE_S = 0.6;
/** Larger jumps are teleports, metres per tick. */
const JUMP = 2.5;

/** Collision body of an agent that the simulation moves. The entity position is on the ground. */
export class Proxy {
  readonly id: EntityId;
  readonly pedestrian: boolean;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly world: RAPIER.World;
  private readonly lift: number;
  private free = 0;

  constructor(world: RAPIER.World, s: Readonly<EntityState>, c: ColliderSpec) {
    this.world = world; this.id = s.id;
    const kind = kindOf(s.id);
    this.pedestrian = kind !== EntityKind.Vehicle;
    this.lift = specHalfHeight(c);
    const q = eulerQuat(s.yaw, s.pitch, s.roll), at = this.centre(s, q);
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z).setRotation(q).setCanSleep(true));
    const mass = Object.hasOwn(ARCHETYPES, s.archetype) ? ARCHETYPES[s.archetype as keyof typeof ARCHETYPES].massKg : null;
    if (mass === null) { world.removeRigidBody(this.body); throw new Error(`proxy ${s.id} has the unknown archetype '${s.archetype}'`); }
    const solid = Group.Vehicle | Group.Prop;
    this.collider = world.createCollider(specDesc(c).setMass(mass).setFriction(0.3).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setCollisionGroups(this.pedestrian ? groups(Group.PedProxy, Group.Prop) : groups(Group.VehicleProxy, solid)), this.body);
  }
  private centre(s: Readonly<EntityState>, q: { x: number; y: number; z: number; w: number }): Vec3 { return add(s.position, rotate(q, v3(0, this.lift, 0))); }

  /** True while a crash is throwing it about. */
  get loose(): boolean { return this.free > 0; }
  /** Lets the body react to a crash instead of following the simulation. */
  release(): void { if (this.body.isDynamic()) this.free = FREE_S; }

  follow(s: Readonly<EntityState>, dt: number, vehicles: readonly Vec3[]): void {
    const q = eulerQuat(s.yaw, s.pitch, s.roll), at = this.centre(s, q), { body } = this;
    if (!this.pedestrian) {
      if (this.free > 0) { this.free -= dt; return; }
      const near = vehicles.some((v) => Math.abs(v.x - at.x) < NEAR && Math.abs(v.z - at.z) < NEAR && Math.abs(v.y - at.y) < NEAR);
      if (near !== body.isDynamic()) {
        body.setBodyType(near ? RAPIER.RigidBodyType.Dynamic : RAPIER.RigidBodyType.KinematicPositionBased, true);
        body.setGravityScale(0, true); body.setLinearDamping(near ? 0.8 : 0); body.setAngularDamping(near ? 1.5 : 0);
      }
    }
    const move = sub(at, body.translation());
    if (length(move) > JUMP) { body.setTranslation(at, true); body.setRotation(q, true); if (body.isDynamic()) { body.setLinvel(s.velocity, true); body.setAngvel(v3(0, 0, 0), true); } return; }
    if (body.isDynamic()) { body.setLinvel(scale(move, 1 / dt), true); body.setAngvel(scale(rotationBetween(body.rotation(), q), 1 / dt), true); }
    else { body.setNextKinematicTranslation(at); body.setNextKinematicRotation(q); }
  }
  dispose(): void { this.world.removeRigidBody(this.body); }
}
