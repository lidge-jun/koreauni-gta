import { forward, yawOf } from '../contracts/math.ts';
import type { CharacterInput, MoveProfile } from '../contracts/physics.ts';
import { CHARACTER_GRAVITY, WORLD_GRAVITY } from '../contracts/physics.ts';
import type { Surface } from '../contracts/world.ts';
import type { FeelState } from './feel.ts';
import { feelShock } from './feel.ts';
import { CHARACTER_PROFILES } from './profiles.ts';
import { approach, clamp, wrapAngle } from './vec.ts';

const DEG = Math.PI / 180;

/** The part of a character that a ride reads and changes every tick. Velocities are relative to the ground it stands on. */
export interface RideBody {
  vx: number; vz: number; vy: number; yaw: number;
  readonly grounded: boolean; readonly surface: Surface;
  /** Slope of the ground, metres up per metre east and south. */ readonly gradX: number; readonly gradZ: number;
  /** Last wall touched: normal pointing away from it, and seconds since. */ readonly wallX: number; readonly wallZ: number; readonly wallAge: number;
  /** A jump press that has not been used yet. */ jumpAsked: boolean;
  /** Still allowed to jump from the ground. */ readonly canJump: boolean;
  /** Set to leave the ground with the current vy. */ leap: boolean;
  /** Stamina allows a sprint. */ readonly sprint: boolean;
  /** Set to throw the rider; the value is the blow in m/s. */ thrown: number;
  readonly feel: FeelState;
}
export interface Ride { move(b: RideBody, i: Readonly<CharacterInput>, dt: number): void; /** A wall or vehicle took this much speed away. */ blow(b: RideBody, speed: number): void; reset(): void }

const jumpSpeed = (h: number): number => Math.sqrt(2 * CHARACTER_GRAVITY * h);
/** Changes the velocity along f by at most along and across it by at most side, both per tick. */
const steerVelocity = (b: RideBody, fx: number, fz: number, target: number, along: number, side: number): number => {
  const va = b.vx * fx + b.vz * fz, sx = b.vx - fx * va, sz = b.vz - fz * va, s = Math.hypot(sx, sz), keep = s > 1e-6 ? Math.max(0, s - side) / s : 0;
  const na = approach(va, target, along);
  b.vx = fx * na + sx * keep; b.vz = fz * na + sz * keep;
  return s * keep;
};

class Tiger implements Ride {
  private skid = false;
  private kicks = 0;
  private phase = 0;
  reset(): void { this.skid = false; this.kicks = 0; this.phase = 0; }
  blow(b: RideBody, speed: number): void { if (speed > 4) feelShock(b.feel, speed); }
  move(b: RideBody, i: Readonly<CharacterInput>, dt: number): void {
    const p = CHARACTER_PROFILES.tiger, moving = Math.min(1, Math.hypot(i.moveX, i.moveZ)), speed = Math.hypot(b.vx, b.vz), f = b.feel;
    const want = moving > 0.05 ? yawOf(i.moveX, i.moveZ) : b.yaw, off = wrapAngle(want - b.yaw), before = b.yaw;
    if (b.grounded) {
      this.kicks = 0;
      if (!this.skid && ((moving <= 0.05 && speed > 11) || (moving > 0.05 && Math.abs(off) > 115 * DEG && speed > 6))) this.skid = true;
      if (speed < 3 || (moving > 0.05 && Math.abs(off) < 50 * DEG)) this.skid = false;
      const rate = p.turnSlow + (p.turnFast - p.turnSlow) * clamp((speed - 4) / (p.sprint - 4), 0, 1);
      if (moving > 0.05) b.yaw = wrapAngle(b.yaw + clamp(off, -rate * dt, rate * dt));
      if (this.skid) {
        const s = Math.max(0, speed - p.brake * dt) / Math.max(speed, 1e-6); b.vx *= s; b.vz *= s; f.slide = 1;
      } else {
        const h = forward(b.yaw), top = (b.sprint ? p.sprint : p.walk) * moving * clamp(Math.cos(off) + 0.25, 0.2, 1);
        const left = steerVelocity(b, h.x, h.z, top, (top > speed ? p.accel : p.brake) * dt, 38 * dt);
        f.slide = clamp(left / 6, 0, 1);
      }
      if (b.jumpAsked && b.canJump) {
        const h = forward(b.yaw), push = speed > 5 ? 1 : 0;
        b.vx += h.x * push; b.vz += h.z * push; b.vy = jumpSpeed(p.jumpHeight); b.leap = true; b.jumpAsked = false; this.skid = false;
      }
    } else {
      f.slide = 0;
      if (b.jumpAsked && b.canJump) { b.vy = jumpSpeed(p.jumpHeight); b.leap = true; b.jumpAsked = false; }
      else if (b.jumpAsked && b.wallAge < 0.2 && this.kicks < 2) {
        // Off the wall: keep the speed along it, leave it at 9 m/s and rise two metres.
        const into = b.vx * b.wallX + b.vz * b.wallZ;
        b.vx += (9 - into) * b.wallX; b.vz += (9 - into) * b.wallZ; b.vy = jumpSpeed(2.1);
        b.yaw = yawOf(b.vx, b.vz); b.leap = true; b.jumpAsked = false; this.kicks++;
        feelShock(f, 5);
      } else if (moving > 0.05) {
        b.yaw = wrapAngle(b.yaw + clamp(off, -100 * DEG * dt, 100 * DEG * dt));
        const limit = Math.max(speed, 9); b.vx += i.moveX * 9 * dt; b.vz += i.moveZ * 9 * dt;
        const now = Math.hypot(b.vx, b.vz); if (now > limit) { b.vx *= limit / now; b.vz *= limit / now; }
      }
    }
    const now = Math.hypot(b.vx, b.vz), stride = 1.5 + 0.18 * now;
    f.strideHz = b.grounded && !this.skid && now > 0.4 ? now / stride : 0;
    this.phase = (this.phase + f.strideHz * dt) % 1; f.stride = this.phase;
    const lean = clamp(Math.atan((now * (wrapAngle(b.yaw - before) / dt)) / 60), -20 * DEG, 20 * DEG);
    f.lean += (lean - f.lean) * (1 - Math.exp(-dt / 0.1));
    f.state = !b.grounded ? 'air' : this.skid ? 'slide' : 'ground';
  }
}

/** Rolling resistance of small casters, m/s^2. */
const CASTERS: Readonly<Record<Surface, number>> = { asphalt: 0.3, sidewalk: 0.38, stone: 0.5, grass: 2.6, dirt: 1.6, stairs: 1.2, water: 4, indoor: 0.22, ice: 0.12 };
class Chair implements Ride {
  private phase = 0;
  private down = 0;
  private tip = 0;
  reset(): void { this.phase = 0; this.down = 0; this.tip = 0; }
  blow(b: RideBody, speed: number): void { feelShock(b.feel, speed); if (speed > 5 && this.down === 0) this.over(b, speed); }
  private over(b: RideBody, speed: number): void { this.down = 1.6; this.tip = 1; b.thrown = speed; }
  move(b: RideBody, i: Readonly<CharacterInput>, dt: number): void {
    const p = CHARACTER_PROFILES.chair, moving = Math.min(1, Math.hypot(i.moveX, i.moveZ)), f = b.feel;
    let speed = Math.hypot(b.vx, b.vz);
    if (this.down > 0) {
      this.down = Math.max(0, this.down - dt);
      const s = b.grounded ? Math.max(0, speed - 7 * dt) / Math.max(speed, 1e-6) : 1; b.vx *= s; b.vz *= s;
      if (this.down === 0) this.tip = 0;
      Object.assign(f, { state: 'down', lean: f.lean + (Math.sign(f.lean || 1) * 85 * DEG - f.lean) * (1 - Math.exp(-dt / 0.1)), slide: clamp(speed / 5, 0, 1), strideHz: 0, tip: this.tip });
      return;
    }
    f.strideHz = 0;
    const want = moving > 0.05 ? yawOf(i.moveX, i.moveZ) : speed > 1 ? yawOf(b.vx, b.vz) : b.yaw, off = wrapAngle(want - b.yaw);
    const rate = (p.turnSlow + (p.turnFast - p.turnSlow) * clamp(speed / 12, 0, 1)) * (moving > 0.05 ? 1 : 0.5) * (b.grounded ? 1 : 0.6);
    let load = 0;
    if (b.grounded) {
      // Downhill is the engine.
      const steep = 1 + b.gradX * b.gradX + b.gradZ * b.gradZ;
      b.vx -= (b.gradX * CHARACTER_GRAVITY * dt) / steep; b.vz -= (b.gradZ * CHARACTER_GRAVITY * dt) / steep;
      const against = moving > 0.05 && speed > 1 && Math.cos(wrapAngle(want - yawOf(b.vx, b.vz))) < -0.4;
      const tuck = b.sprint && !against, heels = i.crouch ? 6 : against ? 4.5 : 0;
      if (!against) b.yaw = wrapAngle(b.yaw + clamp(off, -rate * dt, rate * dt));
      const h = forward(b.yaw), ahead = b.vx * h.x + b.vz * h.z;
      if (moving > 0.05 && !against && !i.crouch && ahead < 5.2 && Math.abs(off) < 70 * DEG) {
        this.phase = (this.phase + dt / 0.55) % 1; f.strideHz = 1 / 0.55;
        const kick = this.phase < 0.45 ? 10 * Math.sin((this.phase / 0.45) * Math.PI) : 0, room = clamp((5.4 - ahead) / 1.2, 0, 1);
        b.vx += h.x * kick * room * dt; b.vz += h.z * kick * room * dt;
      } else this.phase = 0;
      speed = Math.hypot(b.vx, b.vz);
      const slow = (CASTERS[b.surface] * (tuck ? 0.6 : 1) + (tuck ? 0.002 : 0.0042) * speed * speed + heels) * dt, keep = speed > 1e-6 ? Math.max(0, speed - slow) / speed : 0;
      b.vx *= keep; b.vz *= keep; speed *= keep;
      // The path bends towards where the seat points, as far as the casters hold. The rest is a drift.
      if (speed > 0.3 && !against) {
        const drift = wrapAngle(b.yaw - yawOf(b.vx, b.vz)), hold = b.surface === 'ice' ? 1.6 : tuck ? 7.5 : 8.6;
        const bend = clamp(drift * 7, -hold / Math.max(speed, 1), hold / Math.max(speed, 1)) * dt, c = Math.cos(bend), s = Math.sin(bend);
        const nx = b.vx * c + b.vz * s, nz = -b.vx * s + b.vz * c, scrub = 1 - Math.min(0.5, Math.abs(Math.sin(drift)) * 0.35 * dt);
        b.vx = nx * scrub; b.vz = nz * scrub;
        load = ((bend / dt) * speed) / 8.6;
        f.slide = clamp((Math.abs(drift) - 8 * DEG) / (40 * DEG), 0, 1) * clamp(speed / 3, 0, 1);
      } else f.slide = heels > 0 ? 0.6 : 0;
      const over = Math.abs(load) * clamp((speed - 5) / 3, 0, 1) * (tuck ? 0.85 : 1);
      this.tip = clamp(this.tip + (over > 0.8 ? (over - 0.8) * 4.6 : -1.8) * dt, 0, 1);
      if (this.tip >= 1) { f.lean = -Math.sign(load) * 25 * DEG; this.over(b, speed); return; }
      speed = Math.hypot(b.vx, b.vz); if (speed > p.sprint) { b.vx *= p.sprint / speed; b.vz *= p.sprint / speed; }
      if (b.jumpAsked && b.canJump) { b.vy = jumpSpeed(p.jumpHeight); b.leap = true; b.jumpAsked = false; }
    } else { b.yaw = wrapAngle(b.yaw + clamp(off, -rate * dt, rate * dt)); f.slide = 0; }
    f.stride = this.phase; f.tip = this.tip;
    // The rider leans into the turn; the seat starts to lift off the other way as it is about to go.
    const lean = clamp(load, -1, 1) * 18 * DEG * (1 - this.tip) - Math.sign(load) * this.tip * 22 * DEG;
    f.lean += (lean - f.lean) * (1 - Math.exp(-dt / 0.09));
    f.state = !b.grounded ? 'air' : f.slide > 0.5 ? 'slide' : 'ground';
  }
}

class Skates implements Ride {
  private phase = 0;
  private stopping = false;
  private side = 1;
  reset(): void { this.phase = 0; this.stopping = false; }
  blow(b: RideBody, speed: number): void { if (speed > 3) feelShock(b.feel, speed); }
  move(b: RideBody, i: Readonly<CharacterInput>, dt: number): void {
    const p = CHARACTER_PROFILES.skate, moving = Math.min(1, Math.hypot(i.moveX, i.moveZ)), f = b.feel;
    let speed = Math.hypot(b.vx, b.vz); f.strideHz = 0;
    if (b.surface !== 'ice') {
      // Blades on solid ground: a careful waddle.
      const top = 2.2 * moving; if (moving > 0.05) b.yaw = wrapAngle(b.yaw + clamp(wrapAngle(yawOf(i.moveX, i.moveZ) - b.yaw), -5 * dt, 5 * dt));
      const dx = i.moveX * 2.2 - b.vx, dz = i.moveZ * 2.2 - b.vz, l = Math.hypot(dx, dz), s = b.grounded && l > 1e-6 ? Math.min(1, ((speed > top ? 12 : 10) * dt) / l) : 0;
      b.vx += dx * s; b.vz += dz * s; f.slide = speed > 3 ? 1 : 0; f.lean = 0; f.state = b.grounded ? 'ground' : 'air'; this.stopping = false;
      return;
    }
    const heading = speed > 0.3 ? yawOf(b.vx, b.vz) : b.yaw, want = moving > 0.05 ? yawOf(i.moveX, i.moveZ) : heading, off = wrapAngle(want - heading);
    let lean = 0;
    if (b.grounded) {
      const ask = i.crouch || (moving > 0.05 && Math.abs(off) > 120 * DEG);
      if (!this.stopping && ask && speed > 2) { this.stopping = true; this.side = off < 0 ? -1 : 1; }
      if (this.stopping && (speed < 0.6 || !ask)) this.stopping = false;
      if (this.stopping) {
        // Both blades across the direction of travel.
        const s = Math.max(0, speed - 14 * dt) / speed, across = wrapAngle(heading + this.side * 90 * DEG - b.yaw);
        b.vx *= s; b.vz *= s; b.yaw = wrapAngle(b.yaw + clamp(across, -11 * dt, 11 * dt)); f.slide = clamp(speed / 5, 0.2, 1); lean = this.side * 24 * DEG;
      } else {
        const top = b.sprint ? p.sprint : p.walk;
        if (speed > 0.3 && moving > 0.05) {
          // Carving bends the path and costs almost no speed.
          const turn = Math.min(p.turnSlow + (p.turnFast - p.turnSlow) * clamp(speed / top, 0, 1), 10.8 / speed), bend = clamp(off * 6, -turn, turn), a = bend * dt, c = Math.cos(a), s = Math.sin(a);
          const nx = b.vx * c + b.vz * s; b.vz = -b.vx * s + b.vz * c; b.vx = nx;
          lean = clamp(Math.atan((bend * speed) / WORLD_GRAVITY), -38 * DEG, 38 * DEG); f.slide = clamp((Math.abs(bend) * speed) / 10.8 - 0.6, 0, 0.4);
        } else f.slide = 0;
        if (moving > 0.05 && Math.abs(off) < 100 * DEG && speed < top) {
          const hz = 1.9 + 0.7 * (speed / p.sprint); f.strideHz = hz; this.phase = (this.phase + dt * hz) % 1;
          // One hard push per stroke, left and right in turn: the speed comes in surges.
          const pulse = 2 * Math.sin(this.phase * Math.PI) ** 2, push = (6.2 * (1 - (speed / (top + 1.2)) ** 2) + 0.8) * pulse * moving, fx = speed > 0.3 ? b.vx / speed : i.moveX / moving, fz = speed > 0.3 ? b.vz / speed : i.moveZ / moving;
          b.vx += fx * push * dt; b.vz += fz * push * dt;
        }
        speed = Math.hypot(b.vx, b.vz);
        const keep = speed > 1e-6 ? Math.max(0, speed - (0.22 + 0.004 * speed * speed) * dt) / speed : 0; b.vx *= keep; b.vz *= keep;
        b.yaw = wrapAngle(b.yaw + clamp(wrapAngle((speed > 0.3 ? yawOf(b.vx, b.vz) : want) - b.yaw), -8 * dt, 8 * dt));
      }
      if (b.jumpAsked && b.canJump) { b.vy = jumpSpeed(p.jumpHeight); b.leap = true; b.jumpAsked = false; }
    } else f.slide = 0;
    f.stride = this.phase;
    f.lean += (lean - f.lean) * (1 - Math.exp(-dt / 0.08));
    f.state = !b.grounded ? 'air' : this.stopping ? 'slide' : 'ground';
  }
}
export const createRide = (p: MoveProfile): Ride | null => (p === 'tiger' ? new Tiger() : p === 'chair' ? new Chair() : p === 'skate' ? new Skates() : null);
