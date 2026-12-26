import RAPIER from '@dimforge/rapier3d-compat';
import type { EntityId } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { VehicleController, VehicleInput } from '../contracts/physics.ts';
import { WORLD_GRAVITY } from '../contracts/physics.ts';
import type { Surface, SurfaceParams } from '../contracts/world.ts';
import { calmFeel, feelAccel, feelFade, feelShock } from './feel.ts';
import type { FeelState, Thrown } from './feel.ts';
import { vehicleSpec } from './profiles.ts';
import type { VehicleSpec } from './profiles.ts';
import { AIR_GRAVITY, Balance } from './scooter.ts';
import { castSure, Group, groups, queryGroups } from './static.ts';
import { add, addScaled, approach, clamp, conjugate, cross, dot, eulerQuat, isFiniteVec, length, normalize, onPlane, rotate, scale, sub, v3, yawQuat } from './vec.ts';
import type { Quat } from './vec.ts';
import { bookOf, bumpImpulse, spinOut } from './vehicle_damage.ts';
import type { DamageBook, Size, VehicleDamage, Wreckable } from './vehicle_damage.ts';

const FIND_ROAD = queryGroups(Group.World | Group.Vehicle | Group.VehicleProxy);
/** Slip angle of peak grip, radians. */
const PEAK_SLIP = 0.12;
/** Rear grip while the handbrake is on, and the time it takes to come back. */
const HANDBRAKE_GRIP = 0.45, HANDBRAKE_GRIP_TWO_WHEELS = 0.8, GRIP_RETURN_S = 0.35;
/** Leaving a drift with the throttle down pulls harder for a moment. */
const EXIT_S = 0.7, EXIT_PULL = 0.4;
/** Slip angle from which a slide is a drift, rear grip while the throttle feeds it, and how quickly the tail comes round when the handbrake is pulled in a bend: rad/s^2 for a moment. */
const DRIFT_FROM = 0.2, DRIFT_GRIP = 0.62, FLICK = 4.5, FLICK_S = 0.2;
/** Angle that full steering holds in a drift, radians, and how firmly, 1/s^2. */
const DRIFT_ANGLE = 0.62, DRIFT_HOLD = 9;
/** Turns a car that leaves a drift back into its direction of travel, 1/s^2 and 1/s. */
const SNAP = 14, SNAP_DAMP = 5;
/** Rear grip after a push that took the tail away. */
const LOOSE_GRIP = 0.3;
/** How fast a stored surge fades while the rider coasts, as a share of spending it. */
const SURGE_WAITS = 0.05;
/** Smallest angle of a slide that fills the charge, radians. */
const SLIDE_LEAST = 0.05;
/** Passengers stop smiling above this, m/s^2. */
const COMFORTABLE = 1.9;
const LOOSE: Partial<Record<Surface, number>> = { grass: 0.7, dirt: 0.5, stairs: 1, water: 3 };
/** Share of the top speed at which each gear ends, and seconds without drive while changing up and down. */
interface Gearbox { readonly tops: readonly number[]; readonly up: number; readonly down: number }
const CAR_BOX: Gearbox = { tops: [0.17, 0.3, 0.45, 0.62, 0.81, 1.05], up: 0.17, down: 0.1 };
const GEARBOXES: Partial<Record<string, Gearbox>> = {
  sedan: CAR_BOX, taxi: { ...CAR_BOX, up: 0.19 }, hatchback: { tops: [0.19, 0.33, 0.48, 0.65, 0.83, 1.05], up: 0.13, down: 0.08 }, suv: { tops: [0.16, 0.29, 0.44, 0.61, 0.8, 1.05], up: 0.21, down: 0.12 },
  van: { tops: [0.15, 0.28, 0.43, 0.6, 0.8, 1.05], up: 0.25, down: 0.14 }, ambulance: { tops: [0.16, 0.29, 0.44, 0.61, 0.8, 1.05], up: 0.22, down: 0.12 },
  bus: { tops: [0.13, 0.25, 0.4, 0.58, 0.79, 1.05], up: 0.36, down: 0.2 }, shuttle: { tops: [0.14, 0.26, 0.41, 0.59, 0.79, 1.05], up: 0.32, down: 0.18 },
};
/** Share of a blow that bends the metal. The ice resurfacer spends its days nudging the boards of the rink and must still finish its round; frames of buses are stiffer than those of cars. */
const STURDY: Partial<Record<string, number>> = { resurfacer: 0.3, bus: 0.8, shuttle: 0.85, ambulance: 0.9 };
/** Restitution of the bodies as the solver knows it. */
const SOLVER_BOUNCE = 0.08;

export interface VehicleHost {
  readonly world: RAPIER.World;
  surfaceOf(c: RAPIER.Collider, p: Vec3): Surface;
  surfaceParams(s: Surface): SurfaceParams;
  /** Makes colliders created since the last step visible to rays. */ refresh(): void;
  readonly tickCount: number;
  /** Grip left on a wet road, 0..1. */ wetGrip(s: Surface): number;
  /** Names whatever a ray meets first, or null. */ raycast(o: Vec3, d: Vec3, max: number, ignore?: EntityId): { readonly entity: EntityId | null } | null;
  isProp(b: RAPIER.RigidBody): boolean;
}
interface Wheel {
  // spin grows while rolling forwards: rotation.x = spin on a model that faces +z, -spin on one that faces -z. steer is positive to the left.
  // suspension is how far the wheel centre sits above (+) or below (-) its place at rest.
  contact: boolean; surface: Surface; spin: number; steer: number; suspension: number; slip: number;
  /** Suspension length from hard point to wheel centre, metres. */ length: number;
  /** Difference between the ground under the ray and the ground the tyre feels, metres. */ envelope: number;
  height: number; seen: boolean;
}
interface Touch { at: Vec3; n: Vec3; load: number; compression: number; spring: number; damper: number }

/** The hardest contact of a crash: where, which way it pushes this vehicle, and on what. */
interface Contact { at: Vec3; push: Vec3; pressed: number; other: RAPIER.Collider }

export class Vehicle implements VehicleController, Wreckable {
  readonly id: EntityId;
  readonly spec: VehicleSpec;
  readonly body: RAPIER.RigidBody;
  readonly colliders: RAPIER.Collider[];
  readonly wheels: Wheel[];
  speed = 0;
  rpm = 0;
  /** Smoothed controls. */
  private steer = 0;
  private brakePedal = 0;
  private gear = 0;
  private shift = 0;
  private reversing = false;
  private lastThrottle = 0;
  /** Bangs from the exhaust so far: hard changes up, lifting off at high speed, and a dying engine. */
  pops = 0;
  private popped = 0;
  private rearGrip = 1;
  private overturned = 0;
  /** Seconds left of the current self-righting hop. */
  private righting = 0;
  private rest = 0;
  readonly feel: FeelState = calmFeel();
  thrown: Thrown | null = null;
  /** Two-wheelers only. */
  readonly balance: Balance | null;
  private before: Vec3 | null = null;
  private airS = 0;
  /** Seconds of poor grip after a hard blow, so that a rammed car slides and spins. */
  private stunned = 0;
  /** Seconds of extra pull after a drift, the reward for catching it with the throttle. */
  private exitS = 0;
  /** Seconds without grip at the back after a push that turned it round. */
  private looseS = 0;
  /** Seconds left of the swing that the handbrake starts. */
  private flickS = 0;
  private handWas = true;
  drift = 0;
  /** What crashes did to it. Kept by the book of the world, so it is still there after the simulation had the vehicle for a while. */
  readonly damage: VehicleDamage;
  readonly book: DamageBook;
  private readonly size: Size;
  private struckAt = -1;
  /** Holding a slide that stores a surge. */
  private sliding = false;
  /** A vehicle nobody has touched yet is parked. */
  private input: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: true };
  private readonly host: VehicleHost;

  constructor(host: VehicleHost, id: EntityId, archetype: string, p: Vec3, yaw: number) {
    this.host = host; this.id = id; this.book = bookOf(host).at(host.tickCount); this.damage = this.book.of(id); this.book.keep(this.damage);
    const s = this.spec = vehicleSpec(archetype), m = s.massKg, h = s.height - s.clearance;
    this.size = { length: s.length, width: s.width, height: s.height };
    // The body origin is on the ground below the middle of the vehicle.
    this.body = host.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setAngularDamping(0.15).setGravityScale(0)
      .setAdditionalMassProperties(m, v3(0, s.comHeight, 0), v3((m / 12) * (h * h + s.length ** 2), (m / 12) * (s.width ** 2 + s.length ** 2), (m / 12) * (s.width ** 2 + h * h) * 1.2), { x: 0, y: 0, z: 0, w: 1 }));
    this.balance = s.two ? new Balance(s, s.two) : null;
    const collide = groups(Group.Vehicle, Group.World | Group.Bounds | Group.Vehicle | Group.Prop | Group.VehicleProxy);
    const box = (half: Vec3, y: number, z: number): RAPIER.Collider => {
      const round = Math.min(0.12, half.x * 0.4, half.y * 0.4);
      return host.world.createCollider(RAPIER.ColliderDesc.roundCuboid(half.x - round, half.y - round, half.z - round, round).setTranslation(0, y, z)
        .setDensity(0).setFriction(0.25).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(SOLVER_BOUNCE)
        .setCollisionGroups(collide).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(m * WORLD_GRAVITY * 1.5), this.body);
    };
    const tall = s.height > 1.9 || s.twoWheeler, waist = tall ? s.height : s.clearance + h * 0.55, low = s.colliderClearance, long = s.two ? s.wheels[1].at.z + s.wheelRadius : s.length / 2;
    this.colliders = [box(v3(s.width / 2, (waist - low) / 2, long), (waist + low) / 2, 0)];
    if (!tall) this.colliders.push(box(v3(s.width * 0.42, (s.height - waist) / 2 + 0.1, s.length * 0.27), (s.height + waist) / 2 - 0.1, s.length * 0.06));
    this.place(p, yaw);
    this.wheels = s.wheels.map(() => ({ contact: false, surface: 'asphalt' as Surface, spin: 0, steer: 0, suspension: 0, slip: 0, length: this.restLength, envelope: 0, height: 0, seen: false }));
  }

  /** Static spring deflection and hard point distance at rest, metres. */
  private get sag(): number { return WORLD_GRAVITY / (2 * Math.PI * this.spec.rideHz) ** 2; }
  private get restLength(): number { return 0.3; }

  setInput(i: Readonly<VehicleInput>): void {
    if (![i.throttle, i.brake, i.steer].every(Number.isFinite)) throw new Error('vehicle input is not a number');
    this.input = { throttle: clamp(i.throttle, 0, 1), brake: clamp(i.brake, 0, 1), steer: clamp(i.steer, -1, 1), handbrake: i.handbrake, hop: i.hop === true };
    if (i.throttle || i.brake || i.steer || i.hop) { this.rest = 0; if (this.body.isSleeping()) this.body.wakeUp(); }
  }
  teleport(p: Vec3, yaw: number): void {
    if (!isFiniteVec(p) || !Number.isFinite(yaw)) throw new Error('teleport target is not a number');
    this.place(p, yaw);
    this.body.setLinvel(v3(0, 0, 0), true); this.body.setAngvel(v3(0, 0, 0), true);
    this.host.world.propagateModifiedBodyPositionsToColliders();
    this.speed = 0; this.steer = 0; this.brakePedal = 0; this.gear = 0; this.rearGrip = 1; this.rest = 0; this.overturned = 0; this.righting = 0; this.before = null; this.airS = 0; this.stunned = 0; this.exitS = 0; this.looseS = 0; this.flickS = 0; this.drift = 0; this.sliding = false; this.thrown = null; this.balance?.reset(); Object.assign(this.feel, calmFeel());
    for (const w of this.wheels) { w.seen = false; w.envelope = 0; w.length = this.restLength; w.suspension = 0; }
  }
  /** Sets the vehicle on the ground around p, tilted to the slope, so that it does not drop or roll when it appears. */
  private place(p: Vec3, yaw: number): void {
    this.host.refresh();
    const { spec, body } = this, q = yawQuat(yaw), z = spec.wheels[spec.wheels.length - 1].at.z, x = Math.max(0.25, Math.abs(spec.wheels[0].at.x));
    const ground = (side: number, back: number): number | null => {
      const o = add(p, rotate(q, v3(side, 1.2, back)));
      const hit = castSure(this.host.world, o, v3(0, -1, 0), 2.4, false, FIND_ROAD, body);
      return hit ? o.y - hit.timeOfImpact : null;
    };
    const fl = ground(-x, -z), fr = ground(x, -z), bl = ground(-x, z), br = ground(x, z);
    if (fl === null || fr === null || bl === null || br === null) { body.setTranslation(v3(p.x, p.y + 0.02, p.z), true); body.setRotation(q, true); return; }
    const pitch = Math.atan2((fl + fr - bl - br) / 2, 2 * z), roll = Math.atan2((fr + br - fl - bl) / 2, 2 * x);
    body.setTranslation(v3(p.x, (fl + fr + bl + br) / 4 + 0.01, p.z), true); body.setRotation(eulerQuat(yaw, pitch, spec.twoWheeler ? 0 : roll), true);
  }
  /** Pitch of the ground under the two wheels of a two-wheeler, in the air too. */
  private slopeBelow(origin: Vec3, ahead: Vec3): number {
    const l = Math.hypot(ahead.x, ahead.z), z = this.spec.wheels[1].at.z;
    if (l < 0.2) return 0;
    const height = (d: number): number | null => { const o = v3(origin.x + (ahead.x / l) * d, origin.y + 0.7, origin.z + (ahead.z / l) * d), hit = castSure(this.host.world, o, v3(0, -1, 0), 5, false, FIND_ROAD, this.body); return hit ? -hit.timeOfImpact : null; };
    const front = height(z), rear = height(-z);
    return front === null || rear === null ? 0 : clamp(Math.atan2(front - rear, 2 * z), -0.7, 0.7);
  }
  /** Reads the speed back after the world has moved. */
  sync(): void { this.speed = dot(this.body.linvel(), rotate(this.body.rotation(), v3(0, 0, -1))); }
  dispose(): void { this.host.world.removeRigidBody(this.body); }
  get wheelsOnGround(): number { return this.wheels.reduce((n, w) => n + (w.contact ? 1 : 0), 0); }

  tick(dt: number): void {
    const { body, spec, input } = this;
    // Traffic cars are only made CCD-enabled while fast. The module may disable CCD on distant bodies, so keep the
    // collision guarantee at the point where speed is known without paying the CCD cost for parked cars.
    if (!body.isCcdEnabled() && Math.hypot(body.linvel().x, body.linvel().z) > 8) body.enableCcd(true);
    if (body.isSleeping()) {
      if (rotate(body.rotation(), v3(0, 1, 0)).y > 0.8) { this.speed = 0; this.rpm = approach(this.rpm, 0.12, dt); return; }
      body.wakeUp();
    }
    feelFade(this.feel, dt);
    this.stunned = Math.max(0, this.stunned - dt); this.looseS = Math.max(0, this.looseS - dt);
    // Gravity goes in together with the wheel forces. If the solver added it later, a standing vehicle would creep downhill.
    body.applyImpulse(v3(0, -(this.balance && this.airS > 0 ? AIR_GRAVITY : WORLD_GRAVITY) * spec.massKg * dt, 0), true);
    const q = body.rotation(), origin = body.translation(), com = body.worldCom(), vel = body.linvel(), ang = body.angvel();
    const up = rotate(q, v3(0, 1, 0)), ahead = rotate(q, v3(0, 0, -1)), right = rotate(q, v3(1, 0, 0));
    const pointVel = (p: Vec3): Vec3 => add(vel, cross(ang, sub(p, com)));
    const m = spec.massKg, forwardSpeed = dot(vel, ahead), pace = Math.abs(forwardSpeed);
    this.drift = Math.hypot(vel.x, vel.z) > 4 ? Math.atan2(dot(vel, right), Math.max(pace, 0.1)) : 0;

    this.steerWheels(dt, forwardSpeed, dot(vel, right), pace);
    const touches = this.suspension(dt, q, origin, up, pointVel);
    const load = touches.reduce((n, t) => n + (t?.load ?? 0), 0), grounded = this.wheelsOnGround;

    // Pedals. The brake drives backwards once the vehicle has stopped, and the throttle brakes while rolling backwards.
    const reversing = forwardSpeed < 0.5 && input.brake > 0 && input.throttle === 0 && this.brakePedal < 0.05 || forwardSpeed < -0.5 && input.brake > 0;
    const wantBrake = reversing ? 0 : forwardSpeed < -0.5 && input.throttle > 0 ? input.throttle : input.brake;
    this.brakePedal = forwardSpeed < 0.3 && forwardSpeed > -0.3 && input.throttle === 0 ? approach(this.brakePedal, 0, dt / 0.15) : approach(this.brakePedal, wantBrake, dt / 0.09);
    if (!this.balance) this.exitS = input.handbrake && forwardSpeed > 6 && Math.abs(Math.atan2(dot(vel, right), pace)) > 0.22 ? EXIT_S : input.handbrake ? 0 : Math.max(0, this.exitS - dt);
    const pull = input.handbrake ? 1 : 1 + EXIT_PULL * Math.min(1, this.exitS / 0.3);
    const drive = this.balance && this.balance.fallen > 0 ? 0 : this.engine(dt, forwardSpeed, reversing) * (reversing ? 1 : pull);
    this.sense(dt, vel, ahead, right, up, grounded);
    this.rubbing(vel);
    this.storeSlide(dt, forwardSpeed, dot(vel, right), grounded);
    // A drift lives on the throttle: with the pedal down and the wheel held into the bend the tail stays out. Easing off or steering against it lets the tyres bite again.
    const into = -input.steer * Math.sign(this.drift), fed = !this.balance && !spec.surge && forwardSpeed > 6 && Math.abs(this.drift) > DRIFT_FROM && input.throttle > 0.75 && into > 0.15 && Math.abs(this.drift) < 0.95 && this.stunned === 0, agile = clamp((1900 / m) ** 2, 0.05, 1), slack = 1 - (1 - DRIFT_GRIP) * agile;
    this.rearGrip = input.handbrake ? (spec.twoWheeler ? HANDBRAKE_GRIP_TWO_WHEELS : HANDBRAKE_GRIP) : this.rearGrip > slack && fed ? approach(this.rearGrip, slack, dt * 2) : Math.min(fed ? slack : 1, this.rearGrip + (dt * (1 - HANDBRAKE_GRIP)) / GRIP_RETURN_S);
    if (this.looseS > 0) this.rearGrip = Math.min(this.rearGrip, LOOSE_GRIP);
    // Pulled in a bend, the handbrake throws the tail out at once instead of waiting for the tyres to give up.
    if (!this.balance && !spec.surge && input.handbrake && !this.handWas && forwardSpeed > 8 && Math.abs(input.steer) > 0.3) this.flickS = FLICK_S;
    this.handWas = input.handbrake; this.flickS = input.handbrake ? Math.max(0, this.flickS - dt) : 0;
    if (this.flickS > 0 && grounded > 2) body.applyTorqueImpulse(scale(up, -input.steer * FLICK * agile * clamp(forwardSpeed / 16, 0.5, 1) * (m / 12) * (spec.length ** 2 + spec.width ** 2) * dt), true);

    if (grounded > 2 && !this.balance) {
      // Held into the bend the car keeps its angle. With the wheel let go and the throttle down it snaps straight, which is what makes a drift worth leaving.
      const freed = !input.handbrake && !spec.surge && this.stunned === 0 && this.looseS === 0 && forwardSpeed > 5 && into <= 0.15 && input.throttle > 0.5 && Math.abs(this.drift) > 0.06;
      const yaw = fed ? Math.sign(this.drift) * clamp((DRIFT_ANGLE * into - Math.abs(this.drift)) * DRIFT_HOLD, 0, 3.2) * agile : freed ? clamp(-this.drift * SNAP - dot(ang, up) * SNAP_DAMP, -7, 7) : 0;
      if (yaw !== 0) body.applyTorqueImpulse(scale(up, yaw * (m / 12) * (spec.length ** 2 + spec.width ** 2) * dt), true);
    }

    let nAvg = v3(0, 1, 0);
    if (load > 0 && !(this.balance && this.balance.fallen > 0)) {
      let grip = 0;
      nAvg = normalize(touches.reduce((n, t) => (t ? addScaled(n, t.n, t.load) : n), v3(0, 0, 0)));
      for (let k = 0; k < this.wheels.length; k++) {
        const t = touches[k], w = this.wheels[k], ws = spec.wheels[k];
        if (!t) { w.slip = 0; w.spin += (forwardSpeed / spec.wheelRadius) * dt; continue; }
        const front = ws.front, share = t.load / load, sp = this.host.surfaceParams(w.surface);
        const studs = w.surface === 'ice' ? spec.iceGrip : null, dryRatio = studs ?? sp.wheelFrictionSlip / this.host.surfaceParams('asphalt').wheelFrictionSlip;
        const overload = t.load / ((m * WORLD_GRAVITY) / this.wheels.length) - 1;
        const mu = (this.stunned > 0 ? 0.45 : 1) * spec.grip * 1.12 * dryRatio * this.host.wetGrip(w.surface) * clamp(1 - 0.06 * overload, 0.8, 1.1);
        const limit = mu * t.load;
        grip += limit;

        const heading = rotate(yawTurn(up, w.steer), ahead), f = normalize(onPlane(heading, t.n)), s = cross(f, t.n);
        const v = pointVel(t.at), vf = dot(v, f), vs = dot(v, s);
        // Engine and brakes.
        const axle = front ? spec.driveFront : 1 - spec.driveFront, perAxle = spec.twoWheeler ? 1 : 2;
        let fx = (drive * m * axle) / perAxle;
        const stop = this.brakePedal * spec.brake * m * share + (LOOSE[w.surface] ?? 0) * m * share;
        const locked = input.handbrake && !front && !this.sliding;
        const holding = locked ? Math.max(stop, limit * 0.6) : stop;
        if (holding > 0) fx -= Math.sign(vf) * Math.min(holding, (share * m * Math.abs(vf)) / dt);
        // Cornering force rises with the slip angle and falls a little beyond the peak.
        const lateral = limit * (front ? 1 : spec.rearBias * this.rearGrip);
        const angle = Math.atan2(Math.abs(vs), Math.abs(vf) + 0.6), peak = PEAK_SLIP * (studs !== null ? 1.3 : clamp(this.host.surfaceParams('asphalt').wheelSideStiffness / sp.wheelSideStiffness, 0.5, 3)), x = angle / peak;
        const curve = x < 1 ? x * (1.5 - 0.5 * x * x) : 1 - 0.14 * clamp((x - 1) / 3, 0, 1);
        const arm = cross(sub(t.at, com), s), inertia = m / 12 * (spec.length ** 2 + spec.width ** 2);
        const inverse = 1 / m + (arm.y * arm.y) / inertia;
        // In a held slide the whole body is guided below, not wheel by wheel.
        let fy = this.sliding ? 0 : -Math.sign(vs) * Math.min(lateral * curve, (Math.abs(vs) * share * 1.6) / (inverse * dt));
        const used = limit > 1e-6 && lateral > 1e-6 ? Math.hypot(fx / limit, fy / lateral) : 0;
        if (limit <= 1e-6 || lateral <= 1e-6) { fx = 0; fy = 0; }
        else if (used > 1) { fx /= used; fy /= used; }
        const rawSlip = Math.max(used - 1, (x - 1) / 3, locked && Math.abs(vf) > 1 ? 0.8 : 0);
        w.slip = Number.isFinite(rawSlip) ? clamp(rawSlip, 0, 1) : 0;
        if (!locked) w.spin += (vf / spec.wheelRadius) * dt;

        const height = dot(sub(com, t.at), up);
        body.applyImpulseAtPoint(scale(f, fx * dt), addScaled(t.at, up, height * 0.15), true);
        body.applyImpulseAtPoint(scale(s, fy * dt), addScaled(t.at, up, height * (1 - spec.rollInfluence)), true);
      }
      // Rolling and air resistance.
      const top = spec.maxSpeed * 1.03, atTop = spec.accel * 0.5 * (spec.maxSpeed / top), quad = Math.max(0, atTop - 0.12) / (top * top);
      const flat = onPlane(vel, nAvg), v = length(flat);
      if (v > 0.01) body.applyImpulse(scale(flat, (-m * Math.min(v, (0.12 + quad * v * v) * dt)) / v), true);
      this.hold(dt, m, nAvg, grip, grounded, drive);
      if (this.sliding) this.guideSlide(dt, m, ahead, nAvg);
      const s = spec.surge, left = this.feel.surge;
      // The surge pushes the body itself, because studded tyres could never put it on the ice.
      if (s && left > 0 && input.throttle > 0.1) body.applyImpulse(scale(normalize(onPlane(ahead, nAvg)), m * dt * s.accel * Math.min(1, left * 2) * clamp((spec.maxSpeed + s.speed * Math.min(1, left * 1.6) - forwardSpeed) / 0.5, 0, 1)), true);
      if (pace > 5 && this.stunned === 0 && this.looseS === 0) {
        // Take the edge off a spin so that a drift can be caught.
        const slide = Math.abs(Math.atan2(dot(vel, right), pace)), turn = dot(ang, up), damp = clamp((slide - 0.35) * 3, 0, 2.5) * dt;
        const inertia = (m / 12) * (spec.length ** 2 + spec.width ** 2);
        body.applyTorqueImpulse(scale(up, -turn * inertia * damp), true);
      }
    }
    if (this.balance) this.balance.tick(dt, body, input, grounded, this.wheels[0].contact, forwardSpeed, ahead, up, nAvg, this.slopeBelow(origin, ahead), this.feel);
    if (!this.balance || this.balance.fallen === 0) this.selfRight(dt, up, grounded, vel, ang);
    this.sleepWhenIdle(dt, vel, ang, grounded);
  }

  private steerWheels(dt: number, forwardSpeed: number, sideSpeed: number, pace: number): void {
    const { spec, input } = this;
    const fall = (v: number): number => 1 / (1 + (v / 7) ** 2), end = fall(spec.maxSpeed), k = clamp((fall(pace) - end) / (1 - end), 0, 1);
    if (this.balance) {
      this.steer = this.balance.steer(dt, input, forwardSpeed, input.handbrake && pace < 0.5 && input.throttle === 0);
      this.wheels.forEach((w, i) => { w.steer = spec.wheels[i].front ? this.steer : 0; });
      return;
    }
    const most = spec.steerFast + (spec.steerSlow - spec.steerFast) * k;
    let target = -input.steer * most + (pace > 1 ? this.damage.pull : 0);
    // Lean into a slide the way a driver would: point part of the way along the direction of travel.
    if (forwardSpeed > 5 && this.looseS === 0) {
      const slide = Math.atan2(sideSpeed, forwardSpeed), beyond = Math.sign(slide) * Math.max(0, Math.abs(slide) - 0.08);
      target = clamp(target - beyond * (input.handbrake ? 0.5 : 0.72), -spec.steerSlow, spec.steerSlow);
    }
    const rate = (Math.abs(target) > Math.abs(this.steer) && target * this.steer >= 0 ? 4.4 : 6.6) * (0.45 + 0.55 * k) * spec.steerSlow / 0.6;
    this.steer = approach(this.steer, target, rate * dt);
    this.wheels.forEach((w, i) => { w.steer = spec.wheels[i].front ? this.steer : 0; });
  }

  /** Casts the wheels, pushes the body up and returns the contact of every wheel. */
  private suspension(dt: number, q: Quat, origin: Vec3, up: Vec3, pointVel: (p: Vec3) => Vec3): (Touch | null)[] {
    const { spec, body, host } = this, r = spec.wheelRadius, rest = this.restLength, sag = this.sag, free = rest + sag, bump = Math.min(0.14, Math.max(0.1, spec.clearance * 0.75));
    const per = spec.massKg / spec.wheels.length, omega = 2 * Math.PI * spec.rideHz, k = per * omega * omega, c = 2 * spec.damping * per * omega;
    // The gravity of this tick is already in the velocity. The dampers must not carry the vehicle because of it.
    const fall = (this.balance && this.airS > 0 ? AIR_GRAVITY : WORLD_GRAVITY) * dt;
    const touches = spec.wheels.map((ws, i): Touch | null => {
      const w = this.wheels[i], hard = add(origin, rotate(q, v3(ws.at.x, ws.at.y + rest, ws.at.z)));
      const lift = 0.35, from = addScaled(hard, up, lift), reach = lift + free + r;
      const hit = castSure(host.world, from, scale(up, -1), reach + 0.1, false, FIND_ROAD, body);
      if (!hit || dot(hit.normal, up) < 0.35 || (this.balance && this.balance.hopping > 0)) { w.contact = false; w.seen = false; w.envelope = 0; w.length = approach(w.length, free, dt * 2); w.suspension = rest - w.length; return null; }
      const at = addScaled(from, up, -hit.timeOfImpact), n = hit.normal, v = pointVel(at);
      // A tyre rolls over a kerb instead of jumping onto it: spread sudden steps over the length of the contact patch.
      const expected = w.height - (n.x * v.x + n.z * v.z) * dt / Math.max(0.2, n.y), jump = at.y - expected;
      if (w.seen && Math.abs(jump) > 0.03) w.envelope = clamp(w.envelope - jump, -0.3, 0.3);
      w.envelope *= Math.exp(-(length(v) * dt) / 0.22 - dt / 0.12);
      w.height = at.y; w.seen = true;
      const len = hit.timeOfImpact - lift - r - w.envelope;
      w.surface = host.surfaceOf(hit.collider, at);
      if (len >= free) { w.contact = false; w.length = free; w.suspension = rest - free; return null; }
      w.contact = true;
      w.length = Math.max(len, rest - bump); w.suspension = rest - w.length;
      const compression = free - len, stop = Math.max(0, rest - bump * 0.7 - len);
      return { at, n, load: 0, compression, spring: k * compression + k * 9 * stop * (dot(v, n) + fall * n.y > 0 ? 0.2 : 1), damper: -c * (dot(v, n) + fall * n.y) };
    });
    if (!spec.twoWheeler) for (const [a, b] of [[0, 1], [2, 3]] as const) {
      const l = touches[a], rt = touches[b], roll = ((l?.compression ?? 0) - (rt?.compression ?? 0)) * k * 0.3;
      if (l) l.spring += roll;
      if (rt) rt.spring -= roll;
    }
    for (const t of touches) if (t) {
      t.load = clamp(t.spring + t.damper, 0, per * WORLD_GRAVITY * 5);
      body.applyImpulseAtPoint(scale(t.n, t.load * dt), t.at, true);
    }
    return touches;
  }

  /** -1 reverse, 0 none, otherwise 1 to 6. Electric motors and belts have a single gear. */
  get gearShown(): number { return this.reversing ? -1 : this.body.isSleeping() || (this.input.handbrake && Math.abs(this.speed) < 0.3) ? 0 : this.gear + 1; }
  get shifting(): number { return this.shift; }
  private pop(gapTicks: number): void { if (this.host.tickCount - this.popped >= gapTicks) { this.popped = this.host.tickCount; this.pops++; } }

  /** Engine acceleration in m/s^2, negative in reverse. */
  private engine(dt: number, v: number, reversing: boolean): number {
    const { spec, input, damage } = this, dead = damage.misfires(this.host.tickCount), health = damage.power * (dead ? 0.2 : 1), box = GEARBOXES[spec.archetype], lifted = this.lastThrottle > 0.7 && input.throttle < 0.2;
    this.reversing = reversing; this.lastThrottle = input.throttle;
    // A cylinder that drops out lights its fuel in the silencer, and the engine races without pulling.
    if (dead && input.throttle > 0.2) this.pop(9);
    if (reversing) {
      this.gear = 0; this.rpm = approach(this.rpm, 0.2 + 0.6 * clamp(-v / spec.reverseSpeed, 0, 1), dt * 3);
      return -input.brake * spec.accel * 0.7 * health * clamp((spec.reverseSpeed + v) / 0.8, 0, 1);
    }
    const share = Math.max(0, v) / spec.maxSpeed;
    if (box && this.shift === 0) {
      const top = box.tops[this.gear], below = this.gear > 0 ? box.tops[this.gear - 1] : 0;
      if (share > top * (0.72 + 0.24 * input.throttle) && this.gear < box.tops.length - 1) { if (input.throttle > 0.8 && this.rpm > 0.7) this.pop(12); this.gear++; this.shift = box.up; }
      else if (this.gear > 0 && share < below * (0.55 + 0.2 * input.throttle)) { this.gear--; this.shift = box.down; }
    }
    this.shift = Math.max(0, this.shift - dt);
    const wheelRpm = clamp(share / (box ? box.tops[this.gear] : 1.02), 0, 1), idle = 0.12 + 0.12 * input.throttle * (1 - wheelRpm);
    if (box && lifted && this.rpm > 0.72) this.pop(12);
    // Spinning wheels and a slipping clutch let the engine run up to the limiter.
    const flare = box && input.throttle > 0.5 ? input.throttle * Math.min(0.35, (input.handbrake ? 0.3 : 0) + Math.min(0.3, Math.abs(this.drift) * 0.35)) : 0, race = dead ? 0.22 * input.throttle : 0;
    this.rpm = approach(this.rpm, Math.min(1, Math.max(idle, wheelRpm * 0.95 + 0.03 * input.throttle + flare) + race), dt * (this.shift > 0 ? 8 : dead ? 7 : 4));
    if (v < -0.5) return 0;
    const envelope = Math.min(1, (0.5 * spec.maxSpeed) / Math.max(0.1, v)), torque = box ? 1 - 0.12 * (2 * wheelRpm - 1.15) ** 2 : 1;
    return input.throttle * spec.accel * health * envelope * torque * (this.shift > 0 ? 0.22 : 1) * clamp((spec.maxSpeed - v) / 0.4, 0, 1);
  }

  /** Keeps a standing vehicle exactly where it is, as far as the tyres can. */
  private hold(dt: number, m: number, n: Vec3, grip: number, grounded: number, drive: number): void {
    if (drive !== 0 || grounded < Math.min(3, this.wheels.length)) return;
    const ang = this.body.angvel(), next = onPlane(this.body.linvel(), n), v = length(next);
    if (v > 0.35 || v < 1e-6) return;
    this.body.applyImpulse(scale(next, -Math.min(m, (grip * dt) / v)), true);
    this.body.applyTorqueImpulse(scale(n, -dot(ang, n) * 0.2 * (m / 12) * (this.spec.length ** 2 + this.spec.width ** 2)), true);
  }

  /** Fills in what animation, camera and sound read. */
  private sense(dt: number, vel: Vec3, ahead: Vec3, right: Vec3, up: Vec3, grounded: number): void {
    const f = this.feel, was = this.before ?? vel, change = scale(sub(vel, was), 1 / dt);
    this.before = v3(vel.x, vel.y, vel.z);
    // Gravity of this tick is already in the velocity and has to come out again.
    feelAccel(f, dot(change, ahead), dot(change, right), dt);
    if (grounded > 0) {
      if (this.airS > 0.12) {
        const down = Math.max(0, -was.y); feelShock(f, down);
        // Coming down across the direction of travel is a crash for a two-wheeler.
        const pace = Math.hypot(vel.x, vel.z), across = Math.abs(dot(vel, right)) / Math.max(pace, 1e-6);
        if (this.balance && ((pace > 7 && across > 0.85) || down > 11)) this.crash(Math.max(down, pace * across), was);
      }
      this.airS = 0;
    } else this.airS += dt;
    f.airS = this.airS;
    f.slide = this.wheels.reduce((m, w) => Math.max(m, w.contact ? w.slip : 0), 0);
    if (!this.balance) f.lean = Math.asin(clamp(right.y, -1, 1));
    f.state = this.balance && this.balance.fallen > 0 || up.y < 0.4 ? 'down' : this.airS > 0.05 ? 'air' : f.wheelie > 0.07 ? 'wheelie' : f.slide > 0.35 ? 'slide' : 'ground';
    if (this.spec.passengers) {
      const push = Math.hypot(f.accelAhead, f.accelSide) + f.shock * 0.8;
      f.comfort = clamp(f.comfort + (push > COMFORTABLE ? -(push - COMFORTABLE) * 0.075 : 0.025) * dt, 0, 1);
    }
  }
  private storeSlide(dt: number, forwardSpeed: number, sideSpeed: number, grounded: number): void {
    const s = this.spec.surge, f = this.feel;
    if (!s) return;
    const { handbrake, steer, throttle } = this.input;
    // The surge waits for the throttle: rolling or braking through the rest of the bend costs little of it.
    f.surge = Math.max(0, f.surge - (dt / s.lastS) * (throttle > 0.1 ? 1 : SURGE_WAITS));
    const angle = Math.abs(Math.atan2(sideSpeed, Math.max(0.1, forwardSpeed)));
    if (!handbrake || grounded < 2 || forwardSpeed < s.from * 0.6) {
      if (this.sliding && !handbrake) {
        // The slide snaps straight and keeps its speed.
        const vel = this.body.linvel(), h = Math.hypot(vel.x, vel.z), a = rotate(this.body.rotation(), v3(0, 0, -1)), l = Math.hypot(a.x, a.z) || 1;
        if (f.charge > s.least) f.surge = Math.max(f.surge, f.charge);
        this.body.setLinvel(v3(vel.x * 0.2 + (a.x / l) * h * 0.8, vel.y, vel.z * 0.2 + (a.z / l) * h * 0.8), true);
      }
      this.sliding = false; f.charge = 0;
    } else if (this.sliding || (Math.abs(steer) > 0.3 && forwardSpeed > s.from)) {
      this.sliding = true;
      if (angle > SLIDE_LEAST) f.charge = Math.min(1, f.charge + (dt / s.chargeS) * (1 + s.eager * (0.5 - f.charge)));
    }
  }
  /** Bends the path towards the steering and holds the nose at an angle to it. */
  private guideSlide(dt: number, m: number, ahead: Vec3, n: Vec3): void {
    const s = this.spec.surge, flat = onPlane(this.body.linvel(), n), v = length(flat);
    if (!s || v < 0.5) return;
    const { steer, throttle } = this.input, dir = scale(flat, 1 / v), left = cross(n, dir);
    this.body.applyImpulse(scale(left, -steer * s.side * m * dt), true);
    // The engine only holds the speed that the slide costs.
    this.body.applyImpulse(scale(dir, (throttle > 0.1 ? 0 : -1.5) * m * dt), true);
    const nose = Math.atan2(dot(ahead, left), dot(ahead, dir)), ang = this.body.angvel(), want = clamp((-steer * s.side) / v + (-steer * s.angle - nose) * 6, -3.5, 3.5);
    this.body.setAngvel(addScaled(ang, n, (want - dot(ang, n)) * Math.min(1, dt * 14)), true);
    for (const w of this.wheels) if (w.contact) w.slip = Math.max(w.slip, clamp(Math.abs(nose) / s.angle, 0, 1) * 0.8);
  }
  /** Takes the grip away for a while. A car that physics takes over after a push against its tail also starts to turn. */
  stun(seconds: number): void {
    this.stunned = Math.max(this.stunned, seconds);
    const k = this.book.takeKick(this.id);
    if (k) this.swing(k.looseS, k.turn);
  }
  private swing(looseS: number, turn: number): void {
    this.looseS = Math.max(this.looseS, looseS);
    const a = this.body.angvel(), up = rotate(this.body.rotation(), v3(0, 1, 0));
    this.body.setAngvel(addScaled(a, up, turn), true);
  }
  /** A blow of so many m/s, from a crash or a bad landing. Above the limit a two-wheeler goes down and throws its rider. */
  crash(blow: number, before: Vec3): void {
    feelShock(this.feel, blow);
    if (blow > 3) this.stunned = Math.min(1, 0.3 + blow * 0.08);
    if (this.spec.passengers) this.feel.comfort = Math.max(0, this.feel.comfort - blow * 0.08);
    if (this.struckAt !== this.host.tickCount) { this.struckAt = this.host.tickCount; const c = this.hardest(before); if (c) this.collide(c, blow, before); }
    const b = this.balance;
    if (!b || !this.spec.two || blow < this.spec.two.throwAt || b.fallen > 0) return;
    const right = rotate(this.body.rotation(), v3(1, 0, 0));
    b.fall(dot(right, before) > 0 ? -1 : 1);
    if (b.ridden) this.thrown = { tick: this.host.tickCount, impact: blow, velocity: { x: before.x * 0.75, y: 2.5 + Math.min(3, blow * 0.25), z: before.z * 0.75 } };
    b.ridden = false;
  }

  private local(p: Vec3): Vec3 { return rotate(conjugate(this.body.rotation()), sub(p, this.body.translation())); }
  /** Finds what the body is pressed against hardest since the last step. */
  private hardest(before: Vec3 | null): Contact | null {
    const { world } = this.host, change = before ? sub(this.body.linvel(), before) : null; let best: Contact | null = null;
    for (const own of this.colliders) world.contactPairsWith(own, (other) => {
      world.contactPair(own, other, (m, flipped) => {
        // The solver has often let go of its points by the end of the step, the shapes still know where they met. Their middle is the middle of the blow.
        const n = m.numContacts(); let pressed = 0, w = 0; const at = v3(0, 0, 0);
        for (let i = 0; i < n; i++) { if (m.contactDist(i) > 0.05) continue; const p = flipped ? m.localContactPoint2(i) : m.localContactPoint1(i); if (!p) continue; pressed += Math.max(0, m.contactImpulse(i)) + 1e-3; w++; at.x += p.x; at.y += p.y; at.z += p.z; }
        if (w === 0 || (best && pressed <= best.pressed)) return;
        // The normal runs from the first shape to the second; the push on this vehicle goes the other way.
        const normal = m.normal(), side = change && length(change) > 0.2 ? (dot(normal, change) < 0 ? -1 : 1) : flipped ? 1 : -1;
        best = { at: add(own.translation(), rotate(own.rotation(), scale(at, 1 / w))), push: v3(normal.x * side, normal.y * side, normal.z * side), pressed, other };
      });
    });
    return best;
  }
  /** Bends the metal, and between two vehicles adds what a box in the solver does not know: bumpers that spring back and bodies that hook into each other. */
  private collide(c: Contact, blow: number, before: Vec3): void {
    const { host, body, spec, book, damage } = this, tick = host.tickCount, other = c.other.parent();
    // Wheels off a kerb or a landing press from below. That is what the springs are for.
    const at = this.local(c.at), push = rotate(conjugate(body.rotation()), c.push);
    if (push.y > 0.7) { damage.rub(tick, at, length(before)); return; }
    if (other && host.isProp(other)) return;
    book.at(tick);
    // The simulation still owns this one. A moment after a touch it snaps back to its lane at any speed, so from then on only this vehicle's own pace counts.
    const proxy = ((c.other.collisionGroups() >>> 16) & Group.VehicleProxy) !== 0, owner = proxy && other ? host.raycast(other.translation(), v3(0, -1, 0), 0.05, this.id)?.entity ?? null : null, snaps = owner !== null && book.touched(owner);
    if (snaps) blow = Math.min(blow, length(before) + 1);
    damage.take(tick, blow * (STURDY[spec.archetype] ?? 1), at, push, this.size);
    if (!other || !other.isDynamic()) return;
    const theirs = other.mass(), change = sub(body.linvel(), before), ratio = spec.massKg / Math.max(1, theirs);
    if (theirs < 15) return;
    // What the other one did before the step follows from the momentum that went over to it.
    const otherAfter = other.linvel(), otherBefore = addScaled(otherAfter, change, -ratio), arm = (b: RAPIER.RigidBody): Vec3 => cross(b.angvel(), sub(c.at, b.worldCom()));
    if (!snaps && book.claim(body.handle, other.handle)) {
      const n = normalize(v3(c.push.x, 0, c.push.z)), closing = -dot(sub(before, otherBefore), n), side = v3(-n.z, 0, n.x), slip = dot(sub(add(otherAfter, arm(other)), add(body.linvel(), arm(body))), side);
      const { back, hook } = bumpImpulse(closing, slip, c.pressed, SOLVER_BOUNCE, spec.massKg, theirs), j = v3(n.x * back + side.x * hook, 0, n.z * back + side.z * hook), low = v3(c.at.x, Math.min(c.at.y, body.worldCom().y), c.at.z), lower = v3(c.at.x, Math.min(c.at.y, other.worldCom().y), c.at.z);
      if (isFiniteVec(j)) { body.applyImpulseAtPoint(j, low, true); other.applyImpulseAtPoint(scale(j, -1), lower, true); }
    }
    if (!this.balance && !snaps) { const out = spinOut(at, push, blow, length(before), this.size); if (out && this.looseS < 0.2) this.swing(out.looseS, out.turn); }
    if (owner === null) return;
    // Nobody else writes down what happened to a car of the simulation.
    const middle = other.translation();
    const q = conjugate(other.rotation()), half = c.other.shape instanceof RAPIER.Cuboid ? c.other.shape.halfExtents : v3(this.size.width / 2, this.size.height / 2, this.size.length / 2), size: Size = { length: half.z * 2, width: half.x * 2, height: half.y * 2 };
    const there = rotate(q, sub(c.at, middle)), felt = blow * ratio, pushed = rotate(q, scale(c.push, -1)); there.y += half.y;
    book.of(owner).take(tick, felt, there, pushed, size);
    const out = spinOut(there, pushed, felt, length(otherBefore), size);
    if (out && !snaps) book.kick(owner, out.looseS, out.turn);
  }
  /** Metal that slides along a wall or another car throws sparks all the way. */
  private rubbing(vel: Vec3): void {
    if (length(vel) < 4) return;
    const c = this.hardest(null), other = c?.other.parent();
    if (!c || (other && this.host.isProp(other))) return;
    const speed = length(onPlane(sub(vel, other ? other.linvel() : v3(0, 0, 0)), c.push));
    if (speed > 3) this.damage.rub(this.host.tickCount, this.local(c.at), speed);
  }

  private selfRight(dt: number, up: Vec3, grounded: number, vel: Vec3, ang: Vec3): void {
    const { body, spec } = this, ahead = rotate(body.rotation(), v3(0, 0, -1));
    // Remaining turn about the long axis.
    const angle = Math.atan2(-dot(cross(ahead, v3(0, 1, 0)), up), up.y);
    if (this.righting > 0) {
      this.righting -= dt;
      if (Math.abs(angle) < 0.05) { this.righting = 0; body.setAngvel(v3(0, 0, 0), true); return; }
      body.setAngvel(scale(ahead, clamp(angle / Math.max(dt * 4, this.righting * 0.6), -9, 9)), true);
      return;
    }
    const tipped = up.y < 0.45 && grounded < 3 && length(vel) < 2.5 && length(ang) < 2.5;
    this.overturned = tipped ? this.overturned + dt : up.y > 0.8 ? 0 : Math.max(0, this.overturned - dt);
    if (this.overturned < 1) return;
    // The hop is just high enough for the widest side to pass under the body.
    const rise = Math.max(spec.width, spec.height) * 0.5 + 0.2, hop = Math.sqrt(2 * WORLD_GRAVITY * rise);
    body.setLinvel(v3(vel.x * 0.3, hop, vel.z * 0.3), true);
    this.righting = (2 * hop) / WORLD_GRAVITY;
    this.overturned = 0;
  }

  private sleepWhenIdle(dt: number, vel: Vec3, ang: Vec3, grounded: number): void {
    const i = this.input, still = length(vel) < 0.04 && length(ang) < 0.03 && grounded >= Math.min(3, this.wheels.length) && !i.throttle && !i.brake && !i.steer;
    this.rest = still ? this.rest + dt : 0;
    if (this.rest > 1) { this.body.setLinvel(v3(0, 0, 0), false); this.body.setAngvel(v3(0, 0, 0), false); this.body.sleep(); this.rest = 0; }
  }
}
const yawTurn = (axis: Vec3, angle: number): Quat => { const s = Math.sin(angle / 2); return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) }; };
