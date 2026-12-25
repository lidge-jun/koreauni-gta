import { level, setHip } from './moves.ts';
import type { Bones } from './moves.ts';
import { reach, setWorld } from './pose.ts';
import type { PoseData, Rig } from './pose.ts';

/** Height of the walkable surface near a point, or null. */
export type GroundAt = (x: number, z: number, y: number) => number | null;
interface Foot { /** where it stands in the world */ x: number; y: number; z: number; yaw: number; /** 0..1 while it is in the air, 1 when it stands */ t: number; fx: number; fy: number; fz: number; fyaw: number }
const STEP_S = 0.22, FAR = 0.11, TURN = 0.55;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Keeps the feet of a standing body where they are in the world. They move one after the other, in small steps, once the body has
 * turned or drifted too far from them, and they stand on slopes and kerbs.
 */
export class Plant {
  private readonly feet: [Foot, Foot] = [0, 1].map(() => ({ x: 0, y: 0, z: 0, yaw: 0, t: 1, fx: 0, fy: 0, fz: 0, fyaw: 0 })) as [Foot, Foot];
  private held = 0; private drop = 0;
  private readonly rig: Rig; private readonly b: Bones; private readonly ground: GroundAt;
  constructor(rig: Rig, b: Bones, ground: GroundAt) { this.rig = rig; this.b = b; this.ground = ground; }
  /** True while a foot is in the air. */ get stepping(): boolean { return this.feet[0].t < 1 || this.feet[1].t < 1; }

  /** p: pose in model space. x, y, z, yaw: where the body stands (game yaw). still: 0 walking, 1 standing. */
  apply(p: PoseData, x: number, y: number, z: number, yaw: number, still: number, dt: number): void {
    const goal = still > 0.45 ? 1 : 0, was = this.held; this.held += Math.max(-dt * 9, Math.min(dt * 12, goal - this.held)); if (this.held <= 0) { this.drop = 0; return; }
    const { rig, b, feet } = this, s = Math.sin(yaw + Math.PI), c = Math.cos(yaw + Math.PI), sides = [b.l, b.r] as const, want = this.want;
    sides.forEach((q, i) => { const mx = p.wt[q.foot * 3]!, mz = p.wt[q.foot * 3 + 2]!; want[i * 2] = x + c * mx + s * mz; want[i * 2 + 1] = z - s * mx + c * mz; });
    if (was <= 0) feet.forEach((f, i) => { f.x = want[i * 2]!; f.z = want[i * 2 + 1]!; f.y = this.ground(f.x, f.z, y + 0.3) ?? y; f.yaw = yaw; f.t = 1; });
    // The foot that is farther off goes first; the other one waits until it has landed.
    let worst = -1, most = 1; feet.forEach((f, i) => { const off = Math.hypot(want[i * 2]! - f.x, want[i * 2 + 1]! - f.z) / FAR + Math.abs(wrap(yaw - f.yaw)) / TURN; if (off > most) { most = off; worst = i; } if (off > 9) { f.x = want[i * 2]!; f.z = want[i * 2 + 1]!; f.y = y; f.yaw = yaw; f.t = 1; } });
    if (worst >= 0 && !this.stepping) { const f = feet[worst]!; f.fx = f.x; f.fy = f.y; f.fz = f.z; f.fyaw = f.yaw; f.t = 0; }
    let low = 0; const lift = this.lift; feet.forEach((f, i) => { let up = 0; if (f.t < 1) { f.t = Math.min(1, f.t + dt / STEP_S); const e = f.t * f.t * (3 - 2 * f.t), gx = want[i * 2]!, gz = want[i * 2 + 1]!; f.x = f.fx + (gx - f.fx) * e; f.z = f.fz + (gz - f.fz) * e; f.y = f.fy + ((this.ground(gx, gz, y + 0.3) ?? y) - f.fy) * e; f.yaw = f.fyaw + wrap(yaw - f.fyaw) * e; up = Math.sin(f.t * Math.PI) * 0.055; } lift[i] = Math.max(-0.28, Math.min(0.30, f.y - y)) + up; low = Math.min(low, lift[i]! - up); });
    // The hips go down until the lower foot reaches the ground.
    this.drop += (low - this.drop) * Math.min(1, dt * 12); const w = this.held, h = b.hip * 3, ankle = this.ankle; sides.forEach((q, i) => { ankle[i] = p.wt[q.foot * 3 + 1]!; }); setHip(rig, p, p.wt[h]!, p.wt[h + 1]! + this.drop * w, p.wt[h + 2]!);
    sides.forEach((q, i) => { const f = feet[i]!, dx = f.x - x, dz = f.z - z, a = wrap(f.yaw - yaw), half = a / 2, o = this.q; reach(rig, p, q.thigh, q.calf, q.foot, c * dx - s * dz, ankle[i]! + lift[i]!, s * dx + c * dz, (i ? -0.14 : 0.14) + Math.sin(a), 0.08, 1, w); level(rig, p, q.foot, w); const r = q.foot * 4, sy = Math.sin(half), cy = Math.cos(half), qx = p.wr[r]!, qy = p.wr[r + 1]!, qz = p.wr[r + 2]!, qw = p.wr[r + 3]!; o[0] = cy * qx + sy * qz; o[1] = cy * qy + sy * qw; o[2] = cy * qz - sy * qx; o[3] = cy * qw - sy * qy; setWorld(rig, p, q.foot, o, w); });
  }
  private readonly want = new Float64Array(4); private readonly lift = [0, 0]; private readonly ankle = [0, 0]; private readonly q = new Float32Array(4);
  release(): void { this.held = 0; this.drop = 0; }
}
