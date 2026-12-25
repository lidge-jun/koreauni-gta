import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { boxOf, hangs, modelOf, toGame } from './sites.ts';
import type { Stand } from './sites.ts';

/** Concrete under upright things: how far it stands out and how far it reaches into the ground, metres. */
export const BASE = { rim: 0.04, deep: 0.08 } as const;
/** Metres in front of a wall at which the height for things on that wall is read. The terrain at the wall itself may belong to the house. */
export const FOOT = 0.35;
/** How a thing meets the ground. y: its feet. rise: slope along its own x and z. base: depth of the concrete below its feet, 0 for none. off: largest distance between a foot and the ground. */
export interface Seat { y: number; riseX: number; riseZ: number; base: number; off: number }
/** Reads the ground of the running game under the whole footprint, so a changed map needs no new numbers here. */
export function seat(height: (x: number, z: number) => number, q: Stand): Seat {
  if (hangs(q)) return { y: height(...toGame(q, 0, modelOf(q).on === 'wall' ? FOOT : 0)) + q.lift + q.up!, riseX: 0, riseZ: 0, base: 0, off: 0 };
  const [x0, x1, z0, z1] = boxOf(q), N = 4, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2, h: number[] = []; let mean = 0, su = 0, sw = 0, uu = 0, ww = 0;
  for (let i = 0; i <= N; i++) for (let k = 0; k <= N; k++) { const u = hx * (2 * i / N - 1), w = hz * (2 * k / N - 1), y = height(...toGame(q, cx + u, cz + w)); h.push(y); mean += y; su += u * y; sw += w * y; uu += u * u; ww += w * w; }
  mean /= h.length;
  if (modelOf(q).footing === 'level') { const top = Math.max(...h), low = Math.min(...h); return { y: top + q.lift, riseX: 0, riseZ: 0, base: top - low + q.lift + BASE.deep, off: 0 }; }
  const riseX = su / uu, riseZ = sw / ww; let off = 0, n = 0; for (let i = 0; i <= N; i++) for (let k = 0; k <= N; k++) off = Math.max(off, Math.abs(h[n++]! - mean - riseX * hx * (2 * i / N - 1) - riseZ * hz * (2 * k / N - 1)));
  // The plane goes through the middle of the box, the model hangs on its origin.
  return { y: mean - riseX * cx - riseZ * cz + q.lift, riseX, riseZ, base: 0, off };
}
const RIGHT = new Vector3(), UP = new Vector3(), FRONT = new Vector3();
/** Turned towards the street and laid on the slope. */
export function frameOf(q: Stand, s: Seat): Matrix4 {
  const c = Math.cos(q.turn), n = Math.sin(q.turn); RIGHT.set(c, s.riseX, -n).normalize(); FRONT.set(n, s.riseZ, c); UP.crossVectors(FRONT, RIGHT).normalize(); FRONT.crossVectors(RIGHT, UP);
  return new Matrix4().compose(new Vector3(q.x, s.y, q.z), new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(RIGHT, UP, FRONT)), new Vector3(q.stretch ?? 1, 1, 1));
}
export interface Placed { readonly q: Stand; readonly seat: Seat; readonly matrix: Matrix4 }
export const settle = (height: (x: number, z: number) => number, q: Stand): Placed => { const s = seat(height, q); return { q, seat: s, matrix: frameOf(q, s) }; };
/** The upright box that people and cars run into, or null for things nobody can touch. */
export function solidOf(p: Pick<Placed, 'q' | 'seat'>): { half: { x: number; y: number; z: number }; at: { x: number; y: number; z: number } } | null {
  const k = modelOf(p.q).solid; if (!k) return null; const [x0, x1, z0, z1, tall] = boxOf(p.q), [x, z] = toGame(p.q, (x0 + x1) / 2, (z0 + z1) / 2), h = tall * k[1] / 2;
  return { half: { x: (x1 - x0) / 2 * k[0], y: h, z: (z1 - z0) / 2 * k[2] }, at: { x, y: p.seat.y + p.seat.riseX * (x0 + x1) / 2 + p.seat.riseZ * (z0 + z1) / 2 + h, z } };
}
