/**
 * Chooses the rooms behind campus windows. The glass shader (render/materials/facade.ts, room) derives everything about a room from its number:
 * whether the light is on at night, its colour, shelves, desks, curtains. The same sums are done here, so a library gets rooms with books
 * and a dormitory rooms with curtains, and the share of lit windows is ours to set.
 */
import { hashString } from '../core/geo.ts';
import type { Use } from './campus.ts';

const f32 = Math.fround;
/** The hash of three.js (nodes/math/Hash.js); the seed is cut to a whole number as on the GPU. */
export function gpuHash(seed: number): number {
  const s = (Math.imul(Math.trunc(seed) >>> 0, 747796405) + 2891336453) >>> 0, w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return f32(f32(((w >>> 22) ^ w) >>> 0) * f32(1 / 2 ** 32));
}
export interface RoomLook { lit: boolean; warm: boolean; shelf: boolean; desk: boolean; screen: boolean; curtain: boolean; blind: boolean }
/** Too close to a whole number to be sure that a GPU cuts it the same way. */
const shaky = (v: number): boolean => { const q = v - Math.floor(v); return q < 0.004 || q > 0.996; };
/** What the shader shows for room number k, j; null where rounding could decide otherwise. */
export function lookOfRoom(k: number, j: number): RoomLook | null {
  const seed = f32(f32(k * f32(7.13)) + f32(j * f32(131.7))); if (shaky(seed)) return null;
  const id = gpuHash(seed); let sure = true; const pick = (c: number): number => { const v = f32(id * f32(c)); if (shaky(v)) sure = false; return gpuHash(v); };
  const drawn = pick(77.3) >= 0.45, desk = pick(5.3) >= 0.5, look = { lit: pick(13.7) <= 0.5, warm: pick(91.7) < 0.74, shelf: pick(43.9) >= 0.4, desk, screen: desk && pick(7.9) >= 0.6, curtain: drawn, blind: !drawn && pick(29.3) >= 0.55 };
  return sure ? look : null;
}
/** A dark room only shows its shelves and curtains, so there it matters less what stands in it. */
const FITS: Readonly<Record<Use, (r: RoomLook) => boolean>> = {
  library: (r) => r.shelf && r.warm && !r.curtain && !r.blind, lecture: (r) => !r.curtain && (!r.lit || r.desk && r.warm), lab: (r) => !r.curtain && !r.blind && (!r.lit || r.desk && (r.screen || !r.warm)),
  dorm: (r) => r.curtain && r.warm, office: (r) => !r.curtain && (!r.lit || r.warm && (r.blind || r.shelf)),
};
type Number2 = readonly [number, number];
let table: Map<string, Number2[]> | null = null;
function rooms(use: Use, lit: boolean): readonly Number2[] {
  if (!table) { table = new Map(); for (let k = 0; k < 211; k++) for (let j = 0; j < 61; j++) { const r = lookOfRoom(k, j); if (r) for (const u of Object.keys(FITS) as Use[]) if (FITS[u](r)) { const id = `${u} ${r.lit}`, l = table.get(id); if (l) l.push([k, j]); else table.set(id, [[k, j]]); } } }
  const l = table.get(`${use} ${lit}`); if (!l) throw new Error(`no room looks like a ${use} with the light ${lit ? 'on' : 'off'}`); return l;
}
/** Number of a room of this kind. The same key always gives the same room. */
export const roomFor = (use: Use, lit: boolean, key: string): Number2 => { const l = rooms(use, lit); return l[hashString(key) % l.length]; };
