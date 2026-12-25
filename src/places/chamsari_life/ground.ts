import { KINDS, sizeOf, toGame } from './sites.ts';
import type { Stand } from './sites.ts';

/** Concrete base under upright things: how far it stands out and how far it reaches into the ground, metres. */
export const BASE = { rim: 0.05, deep: 0.08 } as const;
/** How a thing meets the ground. y: its feet in the middle. rise: slope along its own x and z, 0 for upright things. base: depth of the concrete below its feet, 0 for none. off: largest distance between a foot and the ground. */
export interface Seat { y: number; riseX: number; riseZ: number; base: number; off: number }
/** Reads the terrain under the whole footprint, so a changed map needs no new numbers here. */
export function seat(height: (x: number, z: number) => number, q: Stand): Seat {
  const [hx, hz] = sizeOf(q.model), N = 2, h: number[] = []; let mean = 0, su = 0, sw = 0, uu = 0, ww = 0;
  for (let i = -N; i <= N; i++) for (let k = -N; k <= N; k++) { const u = hx * i / N, w = hz * k / N, y = height(...toGame(q, u, w)); h.push(y); mean += y; su += u * y; sw += w * y; uu += u * u; ww += w * w; }
  mean /= h.length;
  if (KINDS[q.model].footing === 'level') { const top = Math.max(...h), low = Math.min(...h);
    // The lift is that of the highest ground, such as the foot of a wall. In front of it the pavement may lie as low as the terrain.
    return { y: top + q.lift, riseX: 0, riseZ: 0, base: top - low + q.lift + BASE.deep, off: 0 }; }
  const riseX = su / uu, riseZ = sw / ww; let off = 0, n = 0; for (let i = -N; i <= N; i++) for (let k = -N; k <= N; k++) off = Math.max(off, Math.abs(h[n++]! - mean - riseX * hx * i / N - riseZ * hz * k / N));
  return { y: mean + q.lift, riseX, riseZ, base: 0, off };
}
