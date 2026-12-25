/** Lays a prop on the ground: the plane that fits the terrain below its whole plan, as a paver would level its bed. No GPU objects here. */
import { Matrix4, Vector3 } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';

export type P2 = readonly [x: number, z: number];
export interface Plan { readonly x: number; readonly z: number; /** the front looks towards (sin yaw, cos yaw) */ readonly yaw: number }

/** A point of a prop on the map: u to its right, v towards its front, metres. */
export const pointOf = (p: Plan, u: number, v: number): P2 => {
  const sin = Math.sin(p.yaw);
  const cos = Math.cos(p.yaw);
  return [p.x + u * cos + v * sin, p.z - u * sin + v * cos];
};

export interface Bed {
  /** Height of the plane below the middle of the prop, metres above sea level. */
  readonly y: number;
  /** Rise per metre to the right and towards the front. */
  readonly slopeU: number;
  readonly slopeV: number;
  /** Largest distance between plane and ground at the sampled points, metres. */
  readonly error: number;
}

/** Samples on each side of the plan. */
const SAMPLES = 6;

/** Null where a part of the plan has no ground, for example over an opening of the terrain, or where a number is not finite. */
export function fitBed(world: WorldQuery, p: Plan, halfW: number, halfD: number): Bed | null {
  if (![p.x, p.z, p.yaw, halfW, halfD].every(Number.isFinite) || halfW <= 0 || halfD <= 0) return null;
  const at: { u: number; v: number; h: number }[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    for (let k = 0; k <= SAMPLES; k++) {
      const u = halfW * ((2 * i) / SAMPLES - 1);
      const v = halfD * ((2 * k) / SAMPLES - 1);
      const h = world.ground(...pointOf(p, u, v))?.y;
      if (h === undefined || !Number.isFinite(h)) return null;
      at.push({ u, v, h });
    }
  }
  // The samples lie symmetrically about the middle, so the three unknowns separate.
  const y = at.reduce((n, q) => n + q.h, 0) / at.length;
  const slopeU = at.reduce((n, q) => n + q.u * (q.h - y), 0) / at.reduce((n, q) => n + q.u * q.u, 0);
  const slopeV = at.reduce((n, q) => n + q.v * (q.h - y), 0) / at.reduce((n, q) => n + q.v * q.v, 0);
  const error = at.reduce((n, q) => Math.max(n, Math.abs(q.h - y - q.u * slopeU - q.v * slopeV)), 0);
  return { y, slopeU, slopeV, error };
}

/** Places a shape whose ground is y = 0 on that plane. Floors follow the slope, posts and masts stay upright. */
export function matrixOn(p: Plan, bed: Bed): Matrix4 {
  const sin = Math.sin(p.yaw);
  const cos = Math.cos(p.yaw);
  return new Matrix4().makeBasis(new Vector3(cos, bed.slopeU, -sin), new Vector3(0, 1, 0), new Vector3(sin, bed.slopeV, cos)).setPosition(p.x, bed.y, p.z);
}
