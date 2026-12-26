/**
 * A small skeleton for typed arrays: sampling, blending, limb solving and forward kinematics without allocations.
 * Quaternions are x, y, z, w. Bones are stored depth first, so every subtree is one continuous range.
 */
export interface Rig {
  readonly names: readonly string[]; readonly parent: Int16Array;
  /** one past the last bone of the subtree */ readonly end: Int16Array;
  /** local rest pose */ readonly restR: Float32Array; readonly restT: Float32Array;
  /** rest pose in model space */ readonly bindR: Float32Array; readonly bindT: Float32Array;
  readonly index: ReadonlyMap<string, number>;
}
export interface Clip { readonly name: string; readonly frames: number; /** seconds */ readonly length: number; readonly loop: boolean; /** frames * bones * 4 */ readonly r: Float32Array; /** frames * 3, local offset of the pelvis */ readonly hip: Float32Array }

export interface PoseData { /** local */ readonly r: Float32Array; /** local offset of the pelvis */ readonly hip: Float32Array; /** model space */ readonly wr: Float32Array; readonly wt: Float32Array }
export const createPose = (rig: Rig): PoseData => ({ r: new Float32Array(rig.names.length * 4), hip: new Float32Array(3), wr: new Float32Array(rig.names.length * 4), wt: new Float32Array(rig.names.length * 3) });

type A = Float32Array | number[];
const EPS = 1e-8;
const finite = (v: number, fallback = 0): number => Number.isFinite(v) ? v : fallback;
export function qmul(o: A, i: number, a: A, j: number, b: A, k: number): void {
  const ax = a[j]!, ay = a[j + 1]!, az = a[j + 2]!, aw = a[j + 3]!, bx = b[k]!, by = b[k + 1]!, bz = b[k + 2]!, bw = b[k + 3]!;
  o[i] = aw * bx + ax * bw + ay * bz - az * by; o[i + 1] = aw * by - ax * bz + ay * bw + az * bx; o[i + 2] = aw * bz + ax * by - ay * bx + az * bw; o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** conj(a) * b */
export function qdiv(o: A, i: number, a: A, j: number, b: A, k: number): void {
  const ax = -a[j]!, ay = -a[j + 1]!, az = -a[j + 2]!, aw = a[j + 3]!, bx = b[k]!, by = b[k + 1]!, bz = b[k + 2]!, bw = b[k + 3]!;
  o[i] = aw * bx + ax * bw + ay * bz - az * by; o[i + 1] = aw * by - ax * bz + ay * bw + az * bx; o[i + 2] = aw * bz + ax * by - ay * bx + az * bw; o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** o = rotate(q, v) + add */
export function qrot(o: A, i: number, q: A, j: number, x: number, y: number, z: number, ax = 0, ay = 0, az = 0): void {
  const qx = q[j]!, qy = q[j + 1]!, qz = q[j + 2]!, qw = q[j + 3]!, tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[i] = x + qw * tx + qy * tz - qz * ty + ax; o[i + 1] = y + qw * ty + qz * tx - qx * tz + ay; o[i + 2] = z + qw * tz + qx * ty - qy * tx + az;
}
function nlerp(o: Float32Array, i: number, a: Float32Array, j: number, b: Float32Array, k: number, t: number): void {
  const s = a[j]! * b[k]! + a[j + 1]! * b[k + 1]! + a[j + 2]! * b[k + 2]! + a[j + 3]! * b[k + 3]! < 0 ? -t : t, u = 1 - t;
  const x = a[j]! * u + b[k]! * s, y = a[j + 1]! * u + b[k + 1]! * s, z = a[j + 2]! * u + b[k + 2]! * s, w = a[j + 3]! * u + b[k + 3]! * s, l = 1 / Math.sqrt(x * x + y * y + z * z + w * w || 1);
  o[i] = x * l; o[i + 1] = y * l; o[i + 2] = z * l; o[i + 3] = w * l;
}
/** Frame position of a clip: phase 0..1 for loops, clamped 0..1 otherwise. */
export function framesAt(c: Clip, phase: number, out: { a: number; b: number; t: number }): void {
  if (c.frames <= 1) { out.a = out.b = 0; out.t = 0; return; }
  const at = finite(phase);
  if (c.loop) { const f = (at - Math.floor(at)) * c.frames, a = Math.min(c.frames - 1, Math.floor(f)); out.a = a; out.b = (a + 1) % c.frames; out.t = f - a; }
  else { const f = Math.min(1, Math.max(0, at)) * (c.frames - 1), a = Math.min(c.frames - 2, Math.floor(f)); out.a = Math.max(0, a); out.b = Math.min(c.frames - 1, a + 1); out.t = f - a; }
}
const at = { a: 0, b: 0, t: 0 };
/** Blends a clip into the pose. weight 1 replaces it. mask: weight per bone, or null for all. */
export function sample(p: PoseData, c: Clip, phase: number, weight = 1, mask: Float32Array | null = null): void {
  framesAt(c, phase, at); const n = p.r.length / 4, tmp = TMP;
  for (let b = 0; b < n; b++) {
    const w = mask ? weight * mask[b]! : weight; if (w <= 0) continue;
    nlerp(tmp, 0, c.r, (at.a * n + b) * 4, c.r, (at.b * n + b) * 4, at.t);
    if (w >= 1) { p.r[b * 4] = tmp[0]!; p.r[b * 4 + 1] = tmp[1]!; p.r[b * 4 + 2] = tmp[2]!; p.r[b * 4 + 3] = tmp[3]!; } else nlerp(p.r, b * 4, p.r, b * 4, tmp, 0, w);
  }
  const w = mask ? weight * mask[HIP]! : weight;
  if (w > 0) for (let i = 0; i < 3; i++) { const v = c.hip[at.a * 3 + i]! * (1 - at.t) + c.hip[at.b * 3 + i]! * at.t; p.hip[i] = p.hip[i]! + (v - p.hip[i]!) * Math.min(1, w); }
}
const TMP = new Float32Array(8);
/** The pelvis is always the second bone: Root, then pelvis. */
export const HIP = 1;

export function forwardKinematics(rig: Rig, p: PoseData, from = 0, to = rig.names.length): void {
  const { r, wr, wt } = p, { parent, restT } = rig;
  for (let b = from; b < to; b++) {
    const q = parent[b]!, x = b === HIP ? p.hip[0]! : restT[b * 3]!, y = b === HIP ? p.hip[1]! : restT[b * 3 + 1]!, z = b === HIP ? p.hip[2]! : restT[b * 3 + 2]!;
    if (q < 0) { wr[b * 4] = r[b * 4]!; wr[b * 4 + 1] = r[b * 4 + 1]!; wr[b * 4 + 2] = r[b * 4 + 2]!; wr[b * 4 + 3] = r[b * 4 + 3]!; wt[b * 3] = finite(x); wt[b * 3 + 1] = finite(y); wt[b * 3 + 2] = finite(z); continue; }
    qmul(wr, b * 4, wr, q * 4, r, b * 4); qrot(wt, b * 3, wr, q * 4, x, y, z, wt[q * 3]!, wt[q * 3 + 1]!, wt[q * 3 + 2]!);
  }
}
/** Turns a bone about a model-space axis and carries its subtree along. The axis has unit length. */
export function turnBone(rig: Rig, p: PoseData, b: number, x: number, y: number, z: number, angle: number): void {
  if (!Number.isFinite(angle) || Math.abs(angle) < EPS) return;
  const l2 = x * x + y * y + z * z; if (!(l2 > EPS) || !Number.isFinite(l2)) return;
  const inv = Math.abs(l2 - 1) < 1e-4 ? 1 : 1 / Math.sqrt(l2), s = Math.sin(angle / 2) * inv; T4[0] = x * s; T4[1] = y * s; T4[2] = z * s; T4[3] = Math.cos(angle / 2); applyWorld(rig, p, b, T4);
}
const T4 = new Float32Array(4), Q1 = new Float32Array(4), Q2 = new Float32Array(4);
function applyWorld(rig: Rig, p: PoseData, b: number, q: Float32Array): void {
  qmul(Q1, 0, q, 0, p.wr, b * 4); const k = rig.parent[b]!;
  if (k < 0) { p.r[b * 4] = Q1[0]!; p.r[b * 4 + 1] = Q1[1]!; p.r[b * 4 + 2] = Q1[2]!; p.r[b * 4 + 3] = Q1[3]!; } else qdiv(p.r, b * 4, p.wr, k * 4, Q1, 0);
  forwardKinematics(rig, p, b, rig.end[b]!);
}
/** Gives a bone a model-space rotation. */
export function setWorld(rig: Rig, p: PoseData, b: number, q: A, weight = 1): void {
  Q1[0] = q[0]!; Q1[1] = q[1]!; Q1[2] = q[2]!; Q1[3] = q[3]!; if (weight < 1) nlerp(Q1, 0, p.wr, b * 4, Q1, 0, weight);
  const k = rig.parent[b]!; if (k < 0) p.r.set(Q1, b * 4); else qdiv(p.r, b * 4, p.wr, k * 4, Q1, 0);
  forwardKinematics(rig, p, b, rig.end[b]!);
}
function arc(o: Float32Array, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const la = Math.hypot(finite(ax), finite(ay), finite(az)), lb = Math.hypot(finite(bx), finite(by), finite(bz));
  if (!(la > EPS) || !(lb > EPS) || !Number.isFinite(la + lb)) { o[0] = 0; o[1] = 0; o[2] = 0; o[3] = 1; return; }
  const axn = ax / la, ayn = ay / la, azn = az / la, bxn = bx / lb, byn = by / lb, bzn = bz / lb, d = Math.min(1, Math.max(-1, axn * bxn + ayn * byn + azn * bzn)); let x = ayn * bzn - azn * byn, y = azn * bxn - axn * bzn, z = axn * byn - ayn * bxn, w = 1 + d;
  if (w < 1e-5) {
    if (Math.abs(axn) <= Math.abs(ayn) && Math.abs(axn) <= Math.abs(azn)) { x = 0; y = -azn; z = ayn; } else if (Math.abs(ayn) <= Math.abs(azn)) { x = -azn; y = 0; z = axn; } else { x = -ayn; y = axn; z = 0; }
    w = 0;
  }
  const l = Math.hypot(x, y, z, w); if (!(l > EPS) || !Number.isFinite(l)) { o[0] = 0; o[1] = 0; o[2] = 0; o[3] = 1; return; }
  const s = 1 / l; o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = w * s;
}
/**
 * Bends a limb so that its end reaches a model-space point. The middle joint stays on the side of (hx, hy, hz).
 * weight blends the target with where the end is now.
 */
export function reach(rig: Rig, p: PoseData, upper: number, middle: number, tip: number, x: number, y: number, z: number, hx: number, hy: number, hz: number, weight = 1): void {
  if (weight <= 0 || upper < 0 || middle < 0 || tip < 0 || upper >= rig.names.length || middle >= rig.names.length || tip >= rig.names.length) return;
  const w = p.wt, ax = w[upper * 3]!, ay = w[upper * 3 + 1]!, az = w[upper * 3 + 2]!, mx = w[middle * 3]!, my = w[middle * 3 + 1]!, mz = w[middle * 3 + 2]!, ex = w[tip * 3]!, ey = w[tip * 3 + 1]!, ez = w[tip * 3 + 2]!;
  const amount = Math.min(1, Math.max(0, finite(weight))), tx = ex + (finite(x, ex) - ex) * amount, ty = ey + (finite(y, ey) - ey) * amount, tz = ez + (finite(z, ez) - ez) * amount, l1 = Math.hypot(mx - ax, my - ay, mz - az), l2 = Math.hypot(ex - mx, ey - my, ez - mz), total = l1 + l2;
  if (!(l1 > EPS) || !(l2 > EPS) || !(total > EPS) || !Number.isFinite(total)) return;
  let dx = tx - ax, dy = ty - ay, dz = tz - az, far = Math.hypot(dx, dy, dz);
  if (!(far > EPS) || !Number.isFinite(far)) { dx = ex - ax; dy = ey - ay; dz = ez - az; far = Math.hypot(dx, dy, dz); }
  if (!(far > EPS) || !Number.isFinite(far)) { dx = 0; dy = 0; dz = 1; far = 1; }
  dx /= far; dy /= far; dz /= far;
  const low = Math.min(total * 0.9995, Math.abs(l1 - l2) + 1e-4), d = Math.min(total * 0.9995, Math.max(low, far));
  const k = finite(hx) * dx + finite(hy) * dy + finite(hz) * dz; let ox = finite(hx) - dx * k, oy = finite(hy) - dy * k, oz = finite(hz) - dz * k, ol = Math.hypot(ox, oy, oz);
  if (!(ol > EPS) || !Number.isFinite(ol)) { if (Math.abs(dx) <= Math.abs(dy) && Math.abs(dx) <= Math.abs(dz)) { ox = 0; oy = -dz; oz = dy; } else if (Math.abs(dy) <= Math.abs(dz)) { ox = -dz; oy = 0; oz = dx; } else { ox = -dy; oy = dx; oz = 0; } ol = Math.hypot(ox, oy, oz); }
  if (!(ol > EPS)) return; ox /= ol; oy /= ol; oz /= ol;
  const c = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), s = Math.sqrt(Math.max(0, 1 - c * c));
  arc(Q2, mx - ax, my - ay, mz - az, dx * c + ox * s, dy * c + oy * s, dz * c + oz * s); applyWorld(rig, p, upper, Q2);
  const nx = w[middle * 3]!, ny = w[middle * 3 + 1]!, nz = w[middle * 3 + 2]!;
  arc(Q2, w[tip * 3]! - nx, w[tip * 3 + 1]! - ny, w[tip * 3 + 2]! - nz, ax + dx * d - nx, ay + dy * d - ny, az + dz * d - nz); applyWorld(rig, p, middle, Q2);
}
/** Skinning matrices as three rows of four per bone: model space of the pose times the inverse rest pose. */
export function writePalette(rig: Rig, p: PoseData, out: Float32Array, o: number): void {
  const n = rig.names.length, q = Q1, t = Q2;
  for (let b = 0; b < n; b++, o += 12) {
    // q = world * conj(rest)
    const ax = p.wr[b * 4]!, ay = p.wr[b * 4 + 1]!, az = p.wr[b * 4 + 2]!, aw = p.wr[b * 4 + 3]!, bx = -rig.bindR[b * 4]!, by = -rig.bindR[b * 4 + 1]!, bz = -rig.bindR[b * 4 + 2]!, bw = rig.bindR[b * 4 + 3]!;
    const x = q[0] = aw * bx + ax * bw + ay * bz - az * by, y = q[1] = aw * by - ax * bz + ay * bw + az * bx, z = q[2] = aw * bz + ax * by - ay * bx + az * bw, w = q[3] = aw * bw - ax * bx - ay * by - az * bz;
    qrot(t, 0, q, 0, -rig.bindT[b * 3]!, -rig.bindT[b * 3 + 1]!, -rig.bindT[b * 3 + 2]!, p.wt[b * 3]!, p.wt[b * 3 + 1]!, p.wt[b * 3 + 2]!);
    out[o] = 1 - 2 * (y * y + z * z); out[o + 1] = 2 * (x * y - w * z); out[o + 2] = 2 * (x * z + w * y); out[o + 3] = t[0]!;
    out[o + 4] = 2 * (x * y + w * z); out[o + 5] = 1 - 2 * (x * x + z * z); out[o + 6] = 2 * (y * z - w * x); out[o + 7] = t[1]!;
    out[o + 8] = 2 * (x * z - w * y); out[o + 9] = 2 * (y * z + w * x); out[o + 10] = 1 - 2 * (x * x + y * y); out[o + 11] = t[2]!;
  }
}
