/** Lays a strip onto the paving: a plane through the drawn ground below it. */
import { Matrix4, Vector3 } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import { KERB_HEIGHT } from '../../city/core/data.ts';
import { lengthOf, NOMINAL_LENGTH_M, STRIP_WIDTH_M } from './sites.ts';
import type { CrosswalkSite, P2 } from './sites.ts';

type Ground = Pick<WorldQuery, 'terrainHeight' | 'points'>;
/** The paving may rise this far above the plane before the strip is lifted, metres. The lens lies 11 mm above the plane. */
const MOST_ABOVE_M = 0.004;
const ALONG = 12;

/** Paving above the terrain beside a road with kerbs, metres. It dips at crossings, by the rule of src/city/ground/mesh.ts. */
export function pavementLift(points: WorldQuery['points'], x: number, z: number): number {
  let k = 1;
  for (const p of points) if (p.kind === 'crossing') k = Math.min(k, 0.12 + 0.88 * Math.min(1, Math.max(0, (Math.hypot(x - p.position.x, z - p.position.z) - 9.5) / 1.5)));
  return KERB_HEIGHT * k;
}

export interface Strip { readonly site: number; readonly side: 0 | 1; readonly x: number; readonly y: number; readonly z: number; readonly length: number; readonly cells: number; readonly matrix: Matrix4 }

/** Null without solid ground or with a broken number. */
export function seatStrip(world: Ground, s: CrosswalkSite, site: number, side: 0 | 1): Strip | null {
  const [x, z] = s.strips[side] as P2, yaw = s.yaw + side * Math.PI, length = lengthOf(s.cells);
  if (!Number.isFinite(x + z + yaw + length)) return null;
  const bx = Math.sin(yaw), bz = Math.cos(yaw), near = world.points.filter((p) => p.kind === 'crossing' && Math.hypot(p.position.x - x, p.position.z - z) < 16);
  // Least squares over an even grid, on which the three sums do not mix.
  const spots: [u: number, v: number, y: number][] = [];
  for (let i = -ALONG; i <= ALONG; i++) for (const k of [-1, 0, 1]) {
    const u = (i / ALONG) * (length / 2), v = (k * STRIP_WIDTH_M) / 2, px = x + bz * u + bx * v, pz = z - bx * u + bz * v;
    spots.push([u, v, world.terrainHeight(px, pz) + pavementLift(near, px, pz)]);
  }
  let sum = 0, uy = 0, uu = 0, vy = 0, vv = 0;
  for (const [u, v, y] of spots) { sum += y; uy += u * y; uu += u * u; vy += v * y; vv += v * v; }
  const middle = sum / spots.length, along = uy / uu, back = vy / vv, above = spots.reduce((n, [u, v, y]) => Math.max(n, y - middle - along * u - back * v), 0), y = middle + Math.max(0, above - MOST_ABOVE_M);
  if (!Number.isFinite(y)) return null;
  const right = new Vector3(bz, along, -bx).normalize(), up = new Vector3(bx, back, bz).cross(right).normalize(), away = right.clone().cross(up);
  const matrix = new Matrix4().makeBasis(right.multiplyScalar(length / NOMINAL_LENGTH_M), up, away).setPosition(x, y, z);
  return { site, side, x, y, z, length, cells: s.cells, matrix };
}
/** Both ends of a crossing, or none. */
export const seatStrips = (world: Ground, sites: readonly CrosswalkSite[]): Strip[] => sites.flatMap((s, i) => {
  const a = seatStrip(world, s, i, 0), b = seatStrip(world, s, i, 1);
  return a && b ? [a, b] : [];
});
