import type { Vec3 } from '../contracts/math.ts';

export interface Quat { x: number; y: number; z: number; w: number }

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
/** a + b * s */
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const length = (a: Vec3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const normalize = (a: Vec3): Vec3 => { const l = length(a); return l > 1e-9 ? scale(a, 1 / l) : v3(0, 0, 0); };
/** The part of a that lies in the plane with unit normal n. */
export const onPlane = (a: Vec3, n: Vec3): Vec3 => addScaled(a, n, -dot(a, n));
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const approach = (x: number, target: number, step: number): number => (x < target ? Math.min(target, x + step) : Math.max(target, x - step));
export const wrapAngle = (a: number): number => { const t = a % (2 * Math.PI); return t > Math.PI ? t - 2 * Math.PI : t < -Math.PI ? t + 2 * Math.PI : t; };
export const isFiniteVec = (a: Vec3): boolean => Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);

export const rotate = (q: Quat, a: Vec3): Vec3 => {
  const tx = 2 * (q.y * a.z - q.z * a.y), ty = 2 * (q.z * a.x - q.x * a.z), tz = 2 * (q.x * a.y - q.y * a.x);
  return {
    x: a.x + q.w * tx + q.y * tz - q.z * ty,
    y: a.y + q.w * ty + q.z * tx - q.x * tz,
    z: a.z + q.w * tz + q.x * ty - q.y * tx,
  };
};
export const conjugate = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
export const multiply = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
export const yawQuat = (yaw: number): Quat => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
/** Rotation order YXZ, the same as Euler(pitch, yaw, roll, 'YXZ') in three. Positive pitch lifts the nose, positive roll lifts the right side. */
export const eulerQuat = (yaw: number, pitch: number, roll: number): Quat =>
  multiply(multiply(yawQuat(yaw), { x: Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) }), { x: 0, y: 0, z: Math.sin(roll / 2), w: Math.cos(roll / 2) });
export const quatEuler = (q: Quat): { yaw: number; pitch: number; roll: number } => {
  const f = rotate(q, { x: 0, y: 0, z: -1 }), r = rotate(q, { x: 1, y: 0, z: 0 }), u = rotate(q, { x: 0, y: 1, z: 0 });
  return { yaw: Math.atan2(-f.x, -f.z), pitch: Math.asin(clamp(f.y, -1, 1)), roll: Math.atan2(r.y, u.y) };
};
/** Rotation vector (axis times angle, shortest way) that turns a into b. */
export const rotationBetween = (a: Quat, b: Quat): Vec3 => {
  let d = multiply(b, conjugate(a));
  if (d.w < 0) d = { x: -d.x, y: -d.y, z: -d.z, w: -d.w };
  const s = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
  if (s < 1e-9) return v3(0, 0, 0);
  const angle = 2 * Math.atan2(s, d.w);
  return v3((d.x / s) * angle, (d.y / s) * angle, (d.z / s) * angle);
};
