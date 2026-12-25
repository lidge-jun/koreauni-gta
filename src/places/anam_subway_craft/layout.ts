/** Puts the sites on the map. Heights come from the terrain when the game starts. */
import { Matrix4, Vector3 } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import { BOLLARD, POLE, TILE } from './config.ts';
import type { ExitSite, PoleSpot, TileKind } from './sites.ts';

export type P2 = readonly [number, number];
type Ground = Pick<WorldQuery, 'terrainHeight'>;
interface Frame { readonly x: number; readonly z: number; readonly yaw: number }

/** A point of a frame on the map: u to the right, v ahead. */
export const toWorld = (f: Frame, u: number, v: number): P2 => {
  const s = Math.sin(f.yaw), c = Math.cos(f.yaw);
  return [f.x + u * c + v * s, f.z - u * s + v * c];
};

/** The middle of one tile. yaw points along its ridges. */
export interface TileSpot { readonly x: number; readonly z: number; readonly yaw: number; readonly dots: boolean; readonly lift: number }
const ridges = (kind: TileKind): number => (kind === 'cross' ? Math.PI / 2 : 0);
export const tilesOf = (site: ExitSite): TileSpot[] => site.pads.flatMap((p) => Array.from({ length: p.cols * p.rows }, (_, i) => {
  const [x, z] = toWorld(site.stairs, p.u + ((i % p.cols) + 0.5) * TILE, p.v + (Math.floor(i / p.cols) + 0.5) * TILE);
  return { x, z, yaw: site.stairs.yaw + ridges(p.kind), dots: p.kind === 'dot', lift: p.lift };
}));

/** A tile lies on the slope: its plane runs through the ground at the middles of its four edges. The origin is in the middle of its underside. */
export function tileMatrix(world: Ground, t: TileSpot): Matrix4 {
  const h = TILE / 2, at = (u: number, v: number): Vector3 => { const [x, z] = toWorld(t, u, v); return new Vector3(x, world.terrainHeight(x, z), z); };
  const right = at(h, 0), left = at(-h, 0), front = at(0, h), back = at(0, -h), y = (right.y + left.y + front.y + back.y) / 4;
  const ahead = front.sub(back).normalize(), up = ahead.clone().cross(right.sub(left)).normalize(), side = up.clone().cross(ahead);
  return new Matrix4().makeBasis(side, up, ahead).setPosition(t.x, y + t.lift, t.z);
}

/** Upright post. It stands on the highest ground below its foot. The part of the shape below the origin fills the slope. */
function postMatrix(world: Ground, x: number, z: number, yaw: number, half: number, lift: number): Matrix4 {
  let y = world.terrainHeight(x, z);
  for (const u of [-half, half]) for (const v of [-half, half]) y = Math.max(y, world.terrainHeight(...toWorld({ x, z, yaw }, u, v)));
  return new Matrix4().makeRotationY(yaw).setPosition(x, y + lift, z);
}
export const poleMatrix = (world: Ground, p: PoleSpot): Matrix4 => postMatrix(world, p.x, p.z, p.yaw, POLE.baseHalf, p.lift);
export const bollardMatrix = (world: Ground, b: { readonly x: number; readonly z: number; readonly lift: number }): Matrix4 =>
  postMatrix(world, b.x, b.z, 0, BOLLARD.baseRadius, b.lift);

/**
 * Where the arrow of one side of a sign points, in steps of 45 degrees clockwise. 0 is up, which means straight on, away from the reader. 2 is right.
 * side: 1 for the front, -1 for the back.
 */
export function arrowOf(site: ExitSite, side: 1 | -1): number {
  const { pole, stairs } = site, s = Math.sin(pole.yaw), c = Math.cos(pole.yaw), dx = stairs.x - pole.x, dz = stairs.z - pole.z;
  const right = side * (dx * c - dz * s), on = -side * (dx * s + dz * c);
  return (Math.round(Math.atan2(right, on) / (Math.PI / 4)) + 8) % 8;
}
