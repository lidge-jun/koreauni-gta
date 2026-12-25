/** Finds out whether the vehicle of the player skids, how hard, and where its rear tyres touch the road. Reads only. */
import type { EntityId, EntityState, Pose } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { WheelState } from '../../contracts/physics.ts';
import { rideOf } from '../../ui/ride.ts';
import { isIndoorPosition } from '../anam_atmosphere/config.ts';
import { BRAKE_AHEAD_MPS, BRAKE_DECEL, BRAKE_PEDAL, CONTACT_M, DRIFT_AHEAD_MPS, DRIFT_SIDE_MPS, clamp01, finite, rearAxle } from './config.ts';
import type { RearAxle } from './config.ts';

export type SkidKind = 'none' | 'drift' | 'brake';
export interface Motion {
  /** isDriftingRide() of src/ui/ride.ts */ readonly drifting: boolean;
  /** m/s forwards */ readonly ahead: number;
  /** m/s to the right */ readonly side: number;
  /** 0..1 skidding tyres */ readonly slide: number;
  /** 0..1 foot or hand brake */ readonly brake: number;
  /** m/s^2, positive when slowing down */ readonly decel: number;
}
/** The rule itself. Anything that is not a number counts as no skid. */
export function classify(m: Motion): { kind: SkidKind; power: number } {
  const ahead = finite(m.ahead, 0), side = Math.abs(finite(m.side, 0)), decel = finite(m.decel, 0);
  if (m.drifting || (side >= DRIFT_SIDE_MPS && ahead >= DRIFT_AHEAD_MPS)) {
    const pace = clamp01(Math.hypot(ahead, side) / 9);
    return { kind: 'drift', power: clamp01(Math.max(0.35, finite(m.slide, 0), (side - 1) / 5.5) * (0.55 + 0.45 * pace)) };
  }
  if (finite(m.brake, 0) >= BRAKE_PEDAL && decel >= BRAKE_DECEL && ahead >= BRAKE_AHEAD_MPS) return { kind: 'brake', power: clamp01(0.42 + (decel - BRAKE_DECEL) * 0.12) };
  return { kind: 'none', power: 0 };
}

/** One rear tyre on the road. */
export interface Contact { on: boolean; x: number; y: number; z: number; nx: number; ny: number; nz: number }
const contact = (): Contact => ({ on: false, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 });

export interface RoadPoint { y: number; nx: number; ny: number; nz: number }

export class SkidSense {
  /** The player sits in something with an engine and tyres. */ driving = false;
  vehicle: EntityId | null = null;
  kind: SkidKind = 'none';
  /** 0..1 */ power = 0;
  /** m/s in plan */ speed = 0;
  vx = 0;
  vz = 0;
  /** 0..1 share of the speed that goes sideways */ slant = 0;
  axle: RearAxle | null = null;
  /** Rear left and rear right. A two-wheeler uses the first one only. */ readonly rear: readonly [Contact, Contact] = [contact(), contact()];
  private readonly s: Services;
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  private readonly road: RoadPoint = { y: 0, nx: 0, ny: 1, nz: 0 };

  constructor(s: Services) { this.s = s; }

  get skidding(): boolean { return this.kind !== 'none'; }

  /** Asphalt under a tyre at height nearY, or null on anything else: pavement, grass, a floor, a roof, or air. The result is reused. */
  readonly asphalt = (x: number, z: number, nearY: number): RoadPoint | null => {
    if (!Number.isFinite(x + z + nearY)) return null;
    const g = this.s.world.ground(x, z, nearY), out = this.road;
    if (!g || g.surface !== 'asphalt' || !Number.isFinite(g.y) || Math.abs(g.y - nearY) > CONTACT_M) return null;
    out.y = g.y; out.nx = finite(g.normal?.x, 0); out.ny = finite(g.normal?.y, 0); out.nz = finite(g.normal?.z, 0);
    if (!(out.ny > 0.1)) { out.nx = out.nz = 0; out.ny = 1; }
    return out;
  };

  private calm(): void {
    this.kind = 'none';
    this.power = 0;
    this.rear[0].on = this.rear[1].on = false;
  }

  /** Where the vehicle is drawn in this frame. False when a number is broken. */
  private place(v: Readonly<EntityState>, alpha: number): boolean {
    const p = this.pose, drawn = this.s.entities.renderPose?.(v.id, clamp01(finite(alpha, 1)), p) === true && Number.isFinite(p.position.x + p.position.y + p.position.z + p.yaw);
    if (!drawn) { p.position.x = v.position.x; p.position.y = v.position.y; p.position.z = v.position.z; p.yaw = v.yaw; p.pitch = v.pitch; p.roll = v.roll; }
    p.pitch = finite(p.pitch, 0); p.roll = finite(p.roll, 0);
    return Number.isFinite(p.position.x + p.position.y + p.position.z + p.yaw);
  }

  private touch(out: Contact, wheel: Readonly<WheelState> | undefined, axle: RearAxle, side: number): void {
    out.on = false;
    // Physics knows about wheels in the air and about floors that the map has not.
    if (wheel && (!wheel.contact || wheel.surface !== 'asphalt')) return;
    const { position: p, yaw, pitch, roll } = this.pose, sin = Math.sin(yaw), cos = Math.cos(yaw), right = side * axle.halfWidth;
    const x = p.x + cos * right + sin * axle.back, z = p.z - sin * right + cos * axle.back, r = this.asphalt(x, z, p.y - Math.sin(pitch) * axle.back + Math.sin(roll) * right);
    if (!r) return;
    out.on = true;
    out.x = x; out.y = r.y; out.z = z;
    out.nx = r.nx; out.ny = r.ny; out.nz = r.nz;
  }

  update(alpha: number): void {
    const { s } = this, me = s.entities.get(s.entities.playerId), v = me && me.vehicle !== null && me.vehicle !== undefined ? s.entities.get(me.vehicle) : null;
    const car = v ? s.physics.vehicle(v.id) : null, axle = v && car ? rearAxle(v.archetype) : null;
    this.calm();
    this.driving = axle !== null;
    this.vehicle = v && axle ? v.id : null;
    this.axle = axle;
    this.speed = this.vx = this.vz = this.slant = 0;
    if (!me || !v || !car || !axle) return;
    const screen = s.hud?.screen ?? 'playing', { feel } = car;
    if (screen !== 'playing' && screen !== 'result') return;
    if (feel?.state === 'air' || feel?.state === 'down' || finite(feel?.airS, 0) > 0.05) return;
    this.vx = finite(v.velocity?.x, NaN); this.vz = finite(v.velocity?.z, NaN);
    this.speed = Math.hypot(this.vx, this.vz);
    if (!(this.speed < 150)) { this.speed = this.vx = this.vz = 0; return; }
    if (!this.place(v, alpha)) return;
    const { position: p, yaw } = this.pose, sin = Math.sin(yaw), cos = Math.cos(yaw), side = this.vx * cos - this.vz * sin;
    const { kind, power } = classify({
      drifting: rideOf(s, me).drifting === true, ahead: -this.vx * sin - this.vz * cos, side, slide: feel?.slide ?? 0,
      brake: Math.max(finite(s.input?.value('brake'), 0), finite(s.input?.value('handbrake'), 0)), decel: -finite(feel?.accelAhead, 0),
    });
    if (kind === 'none' || isIndoorPosition(s.world, s.places, p.x, p.y, p.z)) return;
    this.touch(this.rear[0], car.wheels?.[axle.wheels[0]], axle, -1);
    if (axle.halfWidth > 0) this.touch(this.rear[1], car.wheels?.[axle.wheels[1]], axle, 1);
    if (!this.rear[0].on && !this.rear[1].on) return;
    this.kind = kind;
    this.power = power;
    this.slant = this.speed > 0.1 ? clamp01(Math.abs(side) / this.speed) : 0;
  }
}
