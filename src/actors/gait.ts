import { createPose, forwardKinematics, reach, sample, setWorld } from './pose.ts';
import type { Clip, PoseData, Rig } from './pose.ts';

/** Where the weight-bearing foot is while a move plays. Everything is measured at the ball of the foot, metres ahead of the hips' ground point. */
export interface Footing { /** 0 left, 1 right, per frame */ readonly side: Uint8Array; /** of the bearing foot */ readonly z: Float32Array }
const HEIGHT = 0.016;

function trace(rig: Rig, c: Clip, p: PoseData): { y: Float32Array[]; z: Float32Array[] } {
  const j = ['ball_l', 'ball_r', 'foot_l', 'foot_r'].map((n) => rig.index.get(n)!), y = j.map(() => new Float32Array(c.frames)), z = j.map(() => new Float32Array(c.frames));
  for (let f = 0; f < c.frames; f++) { sample(p, c, c.loop ? f / c.frames : f / (c.frames - 1)); forwardKinematics(rig, p); j.forEach((b, i) => { y[i]![f] = p.wt[b * 3 + 1]!; z[i]![f] = p.wt[b * 3 + 2]!; }); } return { y, z };
}
/**
 * Cuts a walking or running loop into frames of equal ground distance, so that a phase that grows with the distance covered keeps the
 * planted foot where it is. The loop is turned so that the left leg carries the body upright at phase 0.25; all gaits then blend in step.
 */
export function evenGait(rig: Rig, c: Clip): { clip: Clip; stride: number } {
  const p = createPose(rig), { y, z } = trace(rig, c, p), n = c.frames, low = y.map((v) => Math.min(...v)), step = new Float32Array(n), planted = new Uint8Array(n), seen: number[] = [];
  for (let f = 0; f < n; f++) {
    // The joint that is deepest compared with its own lowest point rolls over the ground.
    const g = (f + 1) % n; let best = -1, deep = HEIGHT; for (let i = 0; i < 4; i++) { const h = Math.max(y[i]![f]! - low[i]!, y[i]![g]! - low[i]!), back = z[i]![f]! - z[i]![g]!; if (h < deep && back > 0) { deep = h; best = i; } } if (best >= 0) { step[f] = z[best]![f]! - z[best]![g]!; planted[f] = 1; seen.push(step[f]!); }
  }
  // A static/invalid take has no distance parameter. Reject it before NaNs reach sample().
  if (!seen.length) throw new Error('No ground travel in ' + c.name);
  seen.sort((a, b) => a - b); const mean = seen[Math.floor(seen.length / 2)]!; for (let f = 0; f < n; f++) if (!planted[f]) step[f] = mean; const stride = step.reduce((a, b) => a + b, 0), sum = new Float64Array(n + 1); for (let f = 0; f < n; f++) sum[f + 1] = sum[f]! + step[f]!;
  // Upright on the left leg: its ball is planted and level with the hips.
  let middle = 0, least = Infinity; for (let f = 0; f < n; f++) if (y[0]![f]! < low[0]! + HEIGHT && Math.abs(z[0]![f]! - 0.03) < least) { least = Math.abs(z[0]![f]! - 0.03); middle = f; }
  if (!Number.isFinite(stride) || stride <= 0) throw new Error('Invalid stride in ' + c.name);
  const from = sum[middle]! / stride - 0.25, frames = Math.max(24, n), bones = rig.names.length, r = new Float32Array(frames * bones * 4), hip = new Float32Array(frames * 3);
  for (let f = 0; f < frames; f++) { let d = from + f / frames; d = (d - Math.floor(d)) * stride; let k = 0; while (k < n - 1 && sum[k + 1]! <= d) k++; sample(p, c, (k + (d - sum[k]!) / Math.max(1e-6, step[k]!)) / n); r.set(p.r, f * bones * 4); hip.set(p.hip, f * 3); }
  const clip = { ...c, frames, r, hip }; pin(rig, clip, stride); return { clip, stride };
}
/** While the ball of a foot is down it follows the ground exactly; the leg bends a little to allow it. */
function pin(rig: Rig, c: Clip, stride: number): void {
  const p = createPose(rig), { y, z } = trace(rig, c, p), n = c.frames, bones = rig.names.length, step = stride / n, turn = new Float32Array(4);
  for (const [i, s] of [[0, 'l'], [1, 'r']] as const) {
    const low = Math.min(...y[i]!), on = Array.from({ length: n }, (_, f) => y[i]![f]! < low + 0.015), start = on.findIndex((v, f) => v && !on[(f + n - 1) % n]); if (start < 0) continue; let count = 0; while (count < n && on[(start + count) % n]) count++;
    let sum = 0;
    for (let j = 0; j < count; j++) sum += z[i]![(start + j) % n]! + j * step;
    const off = Array.from({ length: count }, (_, k) => sum / count - k * step - z[i]![(start + k) % n]!);
    // The two fades must never edit the same airborne frame twice.
    const fade = Math.min(5, 1 + Math.floor((n - count) / 2)), [thigh, calf, foot] = ['thigh_', 'calf_', 'foot_'].map((b) => rig.index.get(b + s)!) as [number, number, number];
    for (let k = -fade; k < count + fade; k++) { const d = k < 0 ? off[0]! * (1 + k / fade) : k >= count ? off[count - 1]! * (1 - (k - count + 1) / fade) : off[k]!; if (Math.abs(d) < 1e-4) continue; const f = (start + k + n * 2) % n; p.r.set(c.r.subarray(f * bones * 4, (f + 1) * bones * 4)); p.hip.set(c.hip.subarray(f * 3, f * 3 + 3)); forwardKinematics(rig, p); turn.set(p.wr.subarray(foot * 4, foot * 4 + 4)); reach(rig, p, thigh, calf, foot, p.wt[foot * 3]!, p.wt[foot * 3 + 1]!, p.wt[foot * 3 + 2]! + d, i ? -0.1 : 0.1, 0.1, 1); setWorld(rig, p, foot, turn); c.r.set(p.r, f * bones * 4); }
  }
}
export function footing(rig: Rig, c: Clip): Footing { const { y, z } = trace(rig, c, createPose(rig)), low = [0, 1].map((i) => Math.min(...y[i]!)), side = new Uint8Array(c.frames), at = new Float32Array(c.frames); for (let f = 0; f < c.frames; f++) { const s = y[0]![f]! - low[0]! <= y[1]![f]! - low[1]! ? 0 : 1; side[f] = s; at[f] = z[s]![f]!; } return { side, z: at }; }
/** Rest places of both feet in a standing move. */
export function standing(rig: Rig, c: Clip): readonly [number, number] { const { z } = trace(rig, c, createPose(rig)), mean = (a: Float32Array): number => a.reduce((s, v) => s + v, 0) / a.length; return [mean(z[0]!), mean(z[1]!)]; }

/** Ball positions at the shared support phases. Measure the final retargeted takes,
 * since the left/right offsets of a fitted run can differ by several centimetres. */
export function supportLine(rig: Rig, clip: Clip): Float32Array {
  const p = createPose(rig), z = new Float32Array(2);
  for (let i = 0; i < 2; i++) {
    sample(p, clip, 0.25 + i * 0.5);
    forwardKinematics(rig, p);
    z[i] = p.wt[rig.index.get(i ? 'ball_r' : 'ball_l')! * 3 + 2]!;
  }
  return z;
}
