import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../contracts/math.ts';
import type { VehicleInput } from '../contracts/physics.ts';
import { WORLD_GRAVITY } from '../contracts/physics.ts';
import type { FeelState } from './feel.ts';
import type { TwoWheelSpec, VehicleSpec } from './profiles.ts';
import { addScaled, clamp, cross, dot, normalize, onPlane, v3 } from './vec.ts';

const DEG = Math.PI / 180;
/** A lean turns the bike harder than in real life, so that alleys can be ridden at speed. */
const LEAN_POWER = 1.5;
/** Falls faster than a car, so that a hop feels crisp. m/s^2 */
export const AIR_GRAVITY = 14;
const HOP_BUFFER_S = 0.12, HOP_COYOTE_S = 0.1;

/** Leaning, hopping, wheelies and falling of scooters and kick scooters. */
export class Balance {
  lean = 0;
  /** Seconds since the bike went down, 0 while it is up. */
  fallen = 0;
  ridden = false;
  private readonly spec: VehicleSpec;
  private readonly two: TwoWheelSpec;
  private readonly base: number;
  private leanRate = 0;
  private hopHeld = false;
  private hopBuffer = 0;
  private sinceGround = 0;
  /** While positive the springs are off, so that every hop is equally high. */
  hopping = 0;
  private launch = -1;
  private gas = 0;
  private side = 1;
  private time = 0;

  constructor(spec: VehicleSpec, two: TwoWheelSpec) { this.spec = spec; this.two = two; this.base = spec.wheels[1].at.z - spec.wheels[0].at.z; }

  reset(): void { this.lean = 0; this.leanRate = 0; this.fallen = 0; this.hopBuffer = 0; this.hopping = 0; this.launch = -1; this.gas = 0; this.sinceGround = 0; }

  /** Angle of the front wheel. The bike leans first and the turn follows from the lean. */
  steer(dt: number, input: VehicleInput, speed: number, parked: boolean): number {
    const { spec, two } = this, v = Math.abs(speed), power = LEAN_POWER * WORLD_GRAVITY;
    this.time += dt;
    let want = -input.steer * Math.min(spec.maxLean, Math.atan((v * v * Math.tan(spec.steerSlow)) / (this.base * power)));
    if (parked && !this.ridden) want = 7 * DEG;
    else if (v < 2.5 && v > 0.05) want += 1.6 * DEG * (1 - v / 2.5) * Math.sin(this.time * 5.6);
    const before = this.lean;
    this.lean += (want - this.lean) * (1 - Math.exp(-dt / two.leanS));
    this.leanRate += ((this.lean - before) / dt - this.leanRate) * 0.6;
    const direct = -input.steer * spec.steerSlow, fromLean = Math.atan((this.base * power * Math.tan(this.lean)) / Math.max(1, v * v));
    const k = clamp((v - 1) / 1.5, 0, 1), counter = clamp(this.leanRate * 0.016, -5 * DEG, 5 * DEG) * clamp((v - 3) / 3, 0, 1);
    return clamp(direct * (1 - k) + fromLean * k - counter, -spec.steerSlow, spec.steerSlow);
  }

  fall(sideways: number): void { if (this.fallen === 0) { this.fallen = 1e-6; this.side = sideways >= 0 ? 1 : -1; } }

  /** Runs after the tyre forces. ground: average normal under the wheels, or up in the air. below: pitch of the ground under both wheels. */
  tick(dt: number, body: RAPIER.RigidBody, input: VehicleInput, contacts: number, frontDown: boolean, speed: number, ahead: Vec3, up: Vec3, ground: Vec3, below: number, feel: FeelState): void {
    const flat = normalize(onPlane(ahead, ground)), side = cross(flat, ground), now = Math.atan2(-dot(up, side), dot(up, ground));
    this.hopping = Math.max(0, this.hopping - dt);
    this.sinceGround = contacts > 0 && this.hopping === 0 ? 0 : this.sinceGround + dt;
    if (this.fallen > 0) {
      this.fallen += dt;
      const ang = body.angvel();
      // Positive lean is to the left, a negative turn about the direction of travel.
      if (Math.abs(now) < 78 * DEG) body.setAngvel(addScaled(ang, flat, -this.side * 5 - dot(ang, flat)), true);
      const v = body.linvel(), h = Math.hypot(v.x, v.z), drop = Math.min(1, (5 * dt) / Math.max(h, 1e-6));
      body.setLinvel(v3(v.x * (1 - drop), v.y, v.z * (1 - drop)), true);
      this.lean = clamp(now, -1.4, 1.4); feel.lean = now; feel.wheelie = 0;
      if (this.fallen > 1.2 && h < 0.6 && (this.ridden || input.throttle > 0.1)) this.fallen = 0;
      return;
    }
    if (input.hop && !this.hopHeld) this.hopBuffer = HOP_BUFFER_S; else this.hopBuffer = Math.max(0, this.hopBuffer - dt);
    this.hopHeld = input.hop === true;
    if (this.hopBuffer > 0 && this.sinceGround < HOP_COYOTE_S && this.hopping === 0) {
      const v = body.linvel(); this.hopBuffer = 0; this.hopping = 0.12; this.sinceGround = HOP_COYOTE_S;
      body.setLinvel(v3(v.x, Math.max(0, v.y) + Math.sqrt(2 * AIR_GRAVITY * this.two.hopM), v.z), true);
    }

    let ang = addScaled(body.angvel(), flat, clamp((now - this.lean) * 25, -8, 8) - dot(body.angvel(), flat));
    const pitch = Math.asin(clamp(ahead.y, -1, 1)), nose = Math.asin(clamp(dot(ahead, ground), -1, 1)), airborne = contacts === 0 || this.hopping > 0;
    if (airborne) {
      // The rider sets both wheels down together.
      ang = addScaled(ang, side, clamp((below - pitch) * 7, -4, 4) - dot(ang, side));
      ang = addScaled(ang, ground, (-input.steer * this.two.airTurn - dot(ang, ground)) * Math.min(1, dt * 14));
      this.launch = -1;
    } else {
      if (input.throttle > 0.9 && this.gas < 0.5 && speed < 2 && speed > -0.3 && this.two.wheelieDeg > 0) this.launch = 0;
      if (this.launch >= 0) {
        this.launch += dt;
        if (this.launch > 0.55 || input.throttle < 0.6 || input.brake > 0) this.launch = -1;
        else ang = addScaled(ang, side, clamp((this.two.wheelieDeg * DEG - nose) * 9, -2, 3.2) - dot(ang, side));
      }
    }
    // Weight goes back when the nose dives, for example on stairs.
    if (!airborne && this.launch < 0 && Math.abs(pitch - below) > 10 * DEG) ang = addScaled(ang, side, (clamp((below - pitch) * 6, -4, 4) - dot(ang, side)) * Math.min(1, dt * 20));
    this.gas = input.throttle;
    body.setAngvel(ang, true);
    feel.lean = now; feel.wheelie = frontDown || airborne ? 0 : Math.max(0, nose);
  }
}
