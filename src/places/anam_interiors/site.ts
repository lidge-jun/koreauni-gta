import type { LandmarkSite } from '../hana_sci/site.ts';
import { toSite } from '../hana_sci/site.ts';

export { anchorsOf, floorsOf, pickLevel, readCollision, toGame, toSite } from '../hana_sci/site.ts';
export type { Level } from '../hana_sci/site.ts';

/** Written by build.py. x runs along the main front from right to left as seen from the street, z leads into the building, y is the absolute height. */
export interface AnamSite extends LandmarkSite {
  /** Parts of the site from which its rooms can be seen: minX, maxX, minZ, maxZ in the site frame. */
  rooms: readonly (readonly number[])[];
}

const outside = (x: number, z: number, [x0, x1, z0, z1]: readonly number[]): number => Math.hypot(Math.max(x0! - x, 0, x - x1!), Math.max(z0! - z, 0, z - z1!));
/** Distances on the ground from a game position to the outline of the site and to the nearest place that shows its rooms. */
export function distances(s: AnamSite, gx: number, gz: number): { outline: number; rooms: number } {
  const [x, z] = toSite(s, gx, gz); let rooms = Infinity;
  for (const r of s.rooms) rooms = Math.min(rooms, outside(x, z, r));
  return { outline: outside(x, z, s.footprint), rooms };
}
/** Metres at which the rooms are fetched and dropped. */
export const ROOMS_IN = 45, ROOMS_OUT = 70;
