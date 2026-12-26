import { heroAction } from './hero_moves.ts';
import { level, setHip } from './moves.ts';
import type { Bones } from './moves.ts';
import { reach, setWorld, turnBone } from './pose.ts';
import type { PoseData, Rig } from './pose.ts';

/** Height of the walkable surface near a point, or null. */
export type GroundAt = (x: number, z: number, y: number) => number | null;

const STEP_S = 0.22, FAR = 0.11, TURN = 0.55, MAX_STEP = 0.33;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const ease = (u: number): number => u * u * (3 - 2 * u);
const length = (rig: Rig, bone: number): number => {
  const i = bone * 3;
  return Math.hypot(rig.restT[i]!, rig.restT[i + 1]!, rig.restT[i + 2]!);
};

class Foot {
  readonly leg: Bones['l']; readonly span: number; readonly sole = new Float32Array(4);
  // Standing anchor, destination and start of a corrective step, all in world space.
  x = 0; z = 0; yaw = 0; gx = 0; gz = 0; fx = 0; fz = 0; fyaw = 0; t = 1;
  // While travelling, the ball stays put through heel roll and releases on toe-off.
  pinned = false; bx = 0; bz = 0; dx = 0; dz = 0;
  // Cached surface samples. Filter in world height so stepping the root up a
  // riser cannot also move the shoe up by the same amount.
  age = Infinity; sx = 0; sz = 0; sy = 0; heading = 0;
  floor = 0; slope = 0; cross = 0; height = 0; pitch = 0; roll = 0;
  // Final model-space ankle target.
  mx = 0; my = 0; mz = 0; contact = 0;
  constructor(rig: Rig, leg: Bones['l']) {
    this.leg = leg;
    this.span = (length(rig, leg.calf) + length(rig, leg.foot)) * 0.997;
  }
  reset(): void { this.age = Infinity; this.t = 1; this.pinned = false; this.dx = this.dz = 0; }
}

/** Locks planted shoes in world space and fits the legs to the two supporting surfaces. */
export class Plant {
  private readonly feet: readonly Foot[];
  private held = 0; private drop = 0;
  private lastX = 0; private lastY = 0; private lastZ = 0;
  private readonly rig: Rig; private readonly b: Bones; private readonly ground: GroundAt;
  constructor(rig: Rig, b: Bones, ground: GroundAt) {
    this.rig = rig; this.b = b; this.ground = ground;
    this.feet = [new Foot(rig, b.l), new Foot(rig, b.r)];
  }
  get stepping(): boolean { return this.feet[0]!.t < 1 || this.feet[1]!.t < 1; }

  /** Reuse stationary samples. Changes too high to be a slope are discrete treads. */
  private surface(f: Foot, x: number, y: number, z: number, yaw: number, dt: number): void {
    const first = f.age === Infinity;
    f.age += dt;
    if (f.age >= 0.12 || Math.abs(x - f.sx) + Math.abs(z - f.sz) > 0.035 ||
        Math.abs(y - f.sy) > 0.06 || Math.abs(wrap(yaw - f.heading)) > 0.12) {
      f.age = 0; f.sx = x; f.sz = z; f.sy = y; f.heading = yaw;
      const s = -Math.sin(yaw), c = -Math.cos(yaw);
      const base = this.ground(x, z, y + MAX_STEP);
      if (base !== null && Math.abs(base - y) <= MAX_STEP) {
        const toe = this.ground(x + s * 0.15, z + c * 0.15, y + MAX_STEP);
        const side = this.ground(x + c * 0.10, z - s * 0.10, y + MAX_STEP);
        f.floor = base;
        f.slope = toe !== null && Math.abs(toe - base) < 0.08 ? -Math.atan((toe - base) / 0.15) : 0;
        f.cross = side !== null && Math.abs(side - base) < 0.05 ? Math.atan((side - base) / 0.10) : 0;
      } else {
        f.floor = y; f.slope = f.cross = 0;
      }
    }
    // Reach down only as the foot approaches contact. Filter this target (including
    // the free leg's root height) before converting it back to model space.
    const target = f.floor < y ? y + (f.floor - y) * f.contact : f.floor;
    const w = first ? 1 : 1 - Math.exp(-dt * 32);
    f.height = first ? target : f.height + clamp((target - f.height) * w, -dt * 1.95, dt * 1.95);
    f.pitch += (f.slope - f.pitch) * w;
    f.roll += (f.cross - f.roll) * w;
  }

  /** p is in model space. x,y,z,yaw are the game transform. still fades from 0 to 1 at rest. */
  apply(p: PoseData, x: number, y: number, z: number, yaw: number, still: number, dt: number): void {
    // The combat solver may put a kick above the waist or spin about one leg.
    if (heroAction.move !== 'none' || heroAction.guard > 0.02) { this.release(); return; }
    const { rig, feet } = this, s = -Math.sin(yaw), c = -Math.cos(yaw);
    // A respawn can leave the hero in the same animation state at a new elevation.
    if (Math.abs(y - this.lastY) > 0.6 || Math.abs(x - this.lastX) + Math.abs(z - this.lastZ) > 1.5) this.release();
    this.lastX = x; this.lastZ = z;
    const was = this.held, first = feet[0]!.age === Infinity;
    this.held += clamp((still > 0.45 ? 1 : 0) - was, -dt * 9, dt * 12);
    const release = Math.exp(-dt * 24);
    let worst = -1, most = 1;
    for (let i = 0; i < 2; i++) {
      const f = feet[i]!, foot = f.leg.foot * 3, ball = f.leg.ball * 3;
      const mx = p.wt[foot]!, mz = p.wt[foot + 2]!;
      f.gx = x + c * mx + s * mz; f.gz = z - s * mx + c * mz;
      const gap = p.wt[ball + 1]! - rig.bindT[ball + 1]!;
      f.contact = 1 - ease(clamp((Math.min(gap, p.wt[foot + 1]! - rig.bindT[foot + 1]!) - 0.01) / 0.10, 0, 1));
      const bx = x + c * p.wt[ball]! + s * p.wt[ball + 2]!, bz = z - s * p.wt[ball]! + c * p.wt[ball + 2]!;
      if (gap > 0.022 || this.held > 0) f.pinned = false;
      if (!f.pinned && gap < 0.009 && this.held === 0) { f.bx = bx; f.bz = bz; f.pinned = true; }
      if (f.pinned) {
        // Yield progressively on a tight pivot instead of snapping the anchor
        // all the way back to the animated foot at the reach limit.
        const ex = f.bx - bx, ez = f.bz - bz, d2 = ex * ex + ez * ez;
        const scale = d2 > 0.12 * 0.12 ? 0.12 / Math.sqrt(d2) : 1;
        f.dx = ex * scale; f.dz = ez * scale;
        f.bx = bx + f.dx; f.bz = bz + f.dz;
      } else { f.dx *= release; f.dz *= release; }
      const dx = f.gx - f.x, dz = f.gz - f.z;
      const off = was === 0 ? 0 : Math.sqrt(dx * dx + dz * dz) / FAR + Math.abs(wrap(yaw - f.yaw)) / TURN;
      if (was === 0 || off > 9) {
        f.x = f.gx; f.z = f.gz; f.yaw = yaw; f.t = 1;
      } else if (off > most) { most = off; worst = i; }
    }
    if (worst >= 0 && !this.stepping) {
      const f = feet[worst]!;
      f.fx = f.x; f.fz = f.z; f.fyaw = f.yaw; f.t = 0;
    }

    let lower = 0;
    for (let i = 0; i < 2; i++) {
      const f = feet[i]!, foot = f.leg.foot * 3, thigh = f.leg.thigh * 3;
      let up = 0;
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / STEP_S);
        const u = ease(f.t);
        f.x = f.fx + (f.gx - f.fx) * u; f.z = f.fz + (f.gz - f.fz) * u;
        f.yaw = f.fyaw + wrap(yaw - f.fyaw) * u;
        up = Math.sin(f.t * Math.PI) * 0.055 * this.held;
      }
      const wx = f.gx + (f.x - f.gx) * this.held + f.dx, wz = f.gz + (f.z - f.gz) * this.held + f.dz;
      // On toe-off the ankle can cross a riser while the planted ball has not moved.
      // Sample the actual pivot and subtract its height on the local incline.
      const ball = f.leg.ball * 3;
      const pivot = (1 - this.held) * (1 - ease(clamp((p.wt[ball + 1]! - rig.bindT[ball + 1]! - 0.02) / 0.08, 0, 1)));
      const px = (p.wt[ball]! - p.wt[foot]!) * pivot, pz = (p.wt[ball + 2]! - p.wt[foot + 2]!) * pivot;
      this.surface(f, wx + c * px + s * pz, y, wz - s * px + c * pz, yaw + wrap(f.yaw - yaw) * this.held, dt);
      f.mx = c * (wx - x) - s * (wz - z);
      f.mz = s * (wx - x) + c * (wz - z);
      const incline = (Math.sin(f.pitch) * pz - Math.sin(f.roll) * px) * f.contact;
      f.my = p.wt[foot + 1]! + up + incline + clamp(f.height - y, -0.36, 0.36);
      for (let j = 0; j < 4; j++) f.sole[j] = p.wr[f.leg.foot * 4 + j]!;
      // Allow a small bend even on the downhill leg. Never use the free
      // leg's reach limit to pull the pelvis down during the flight phase.
      const dx = f.mx - p.wt[thigh]!, dz = f.mz - p.wt[thigh + 2]!;
      const vertical = Math.sqrt(Math.max(0, f.span * f.span - dx * dx - dz * dz));
      lower = Math.min(lower, (f.my + vertical - p.wt[thigh + 1]!) * f.contact);
    }
    const prev = first ? 0 : this.drop + this.lastY - y;
    this.lastY = y;
    this.drop = clamp(prev + clamp(lower - prev, -dt * 1.8, dt * 1.35), -0.30, 0.18);
    const h = this.b.hip * 3;
    if (this.drop !== 0) setHip(rig, p, p.wt[h]!, p.wt[h + 1]! + this.drop, p.wt[h + 2]!);
    for (let i = 0; i < 2; i++) {
      const f = feet[i]!, q = f.leg, a = wrap(f.yaw - yaw) * this.held;
      // On flat, straight runs HeroMoves has already solved this leg.
      const foot = q.foot * 3;
      if (this.held === 0 && Math.abs(f.pitch) + Math.abs(f.roll) < 1e-5 &&
          Math.abs(f.mx - p.wt[foot]!) + Math.abs(f.my - p.wt[foot + 1]!) + Math.abs(f.mz - p.wt[foot + 2]!) < 1e-5) continue;
      reach(rig, p, q.thigh, q.calf, q.foot, f.mx, f.my, f.mz, (i ? -0.12 : 0.12) + Math.sin(a), 0.1, 1);
      setWorld(rig, p, q.foot, f.sole);
      if (this.held > 0) level(rig, p, q.foot, this.held);
      turnBone(rig, p, q.foot, 1, 0, 0, f.pitch * f.contact);
      turnBone(rig, p, q.foot, 0, 0, 1, f.roll * f.contact);
      turnBone(rig, p, q.foot, 0, 1, 0, a);
    }
  }
  release(): void { this.held = this.drop = 0; this.feet[0]!.reset(); this.feet[1]!.reset(); }
}
