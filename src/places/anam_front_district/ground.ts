import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { KINDS, toGame } from './sites.ts';
import type { Stand } from './sites.ts';

/** Concrete base under upright things: how far it stands out and how far it reaches into the ground, metres. */
export const BASE = { rim: 0.04, deep: 0.08 } as const;
/** y: the origin of the model. rise: slope along its own x and z. base: depth of the concrete below it, 0 for none. off: largest distance between the ground and a foot. */
export interface Seat { y: number; riseX: number; riseZ: number; base: number; off: number }
/** Reads the ground under the whole foot when the game starts, so a changed map needs no new numbers here. */
export function seat(height: (x: number, z: number) => number, q: Stand): Seat {
  const kind = KINDS[q.model]; if (kind.mount !== 'ground') return { y: height(q.x, q.z) + q.lift, riseX: 0, riseZ: 0, base: 0, off: 0 };
  const [hx, hz] = kind.foot, N = 2, h: number[] = []; let mean = 0, su = 0, sw = 0, uu = 0, ww = 0;
  for (let i = -N; i <= N; i++) for (let k = -N; k <= N; k++) { const u = hx * i / N, w = hz * k / N, y = height(...toGame(q, u, w)); h.push(y); mean += y; su += u * y; sw += w * y; uu += u * u; ww += w * w; }
  mean /= h.length;
  if (kind.footing === 'level') { const top = Math.max(...h), low = Math.min(...h); return { y: top + q.lift, riseX: 0, riseZ: 0, base: top - low + q.lift + BASE.deep, off: 0 }; }
  const riseX = su / uu, riseZ = sw / ww; let off = 0, n = 0; for (let i = -N; i <= N; i++) for (let k = -N; k <= N; k++) off = Math.max(off, Math.abs(h[n++]! - mean - riseX * hx * i / N - riseZ * hz * k / N));
  return { y: mean + q.lift, riseX, riseZ, base: 0, off };
}
const RIGHT = new Vector3(), UP = new Vector3(), FRONT = new Vector3(), ONE = new Vector3(1, 1, 1);
/** Turned towards its side and laid on the slope. */
export function frameOf(q: Stand, s: Seat): Matrix4 {
  const c = Math.cos(q.turn), n = Math.sin(q.turn); RIGHT.set(c, s.riseX, -n).normalize(); FRONT.set(n, s.riseZ, c); UP.crossVectors(FRONT, RIGHT).normalize(); FRONT.crossVectors(RIGHT, UP);
  return new Matrix4().compose(new Vector3(q.x, s.y, q.z), new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(RIGHT, UP, FRONT)), ONE);
}
