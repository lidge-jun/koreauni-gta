/** Puts the sites on the map: how high each sign hangs and how each board stands. Heights come from the WorldQuery when the game starts. */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import { BLADE, BLADE_HALF, BLADE_REACH, BOARD } from './config.ts';
import type { BladeSite, BoardSite } from './sites.ts';

export type P2 = readonly [number, number];
/** A point of the frame of a site: u to its right, w to its front. */
export const toWorld = (q: { readonly x: number; readonly z: number; readonly yaw: number }, u: number, w: number): P2 => {
  const s = Math.sin(q.yaw), c = Math.cos(q.yaw);
  return [q.x + u * c + w * s, q.z - u * s + w * c];
};
/** Footprint of a hanging sign from the wall to its tip. */
export const bladeFootprint = (q: BladeSite): P2[] => [0.05, 0.3, 0.55, 0.8, 1].flatMap((k) => [-BLADE_HALF, 0, BLADE_HALF].map((u) => toWorld(q, u, BLADE_REACH * k)));
/** Corners, middles of the sides and the middle of a board. */
export const boardFootprint = (q: BoardSite): P2[] => [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => toWorld(q, a * BOARD.halfWidth, b * BOARD.halfDepth)));

const groundY = (world: WorldQuery, x: number, z: number): number => world.ground(x, z)?.y ?? world.terrainHeight(x, z);
/** Underside of the box, absolute. Measured from the highest ground below the sign, because streets slope. */
export const bladeBottom = (world: WorldQuery, q: BladeSite): number => Math.max(...bladeFootprint(q).map(([x, z]) => groundY(world, x, z))) + q.up;
export const bladeTop = (world: WorldQuery, q: BladeSite): number => bladeBottom(world, q) + BLADE.height;

const UP = new Vector3(0, 1, 0);
export const bladeMatrix = (world: WorldQuery, q: BladeSite): Matrix4 => new Matrix4().makeRotationY(q.yaw).setPosition(q.x, bladeBottom(world, q), q.z);
/** A board lies on the slope with all four feet. */
export function boardMatrix(world: WorldQuery, q: BoardSite): Matrix4 {
  const n = world.ground(q.x, q.z)?.normal ?? { x: 0, y: 1, z: 0 };
  const turn = new Quaternion().setFromUnitVectors(UP, new Vector3(n.x, n.y, n.z).normalize()).multiply(new Quaternion().setFromAxisAngle(UP, q.yaw));
  return new Matrix4().makeRotationFromQuaternion(turn).setPosition(q.x, groundY(world, q.x, q.z) + q.lift, q.z);
}
