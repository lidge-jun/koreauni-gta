import { GROUND, SITES } from './generated/district.ts';

type P2 = readonly [number, number];
const inside = (x: number, z: number, r: readonly (readonly number[])[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[i] as unknown as P2, [bx, bz] = r[j] as unknown as P2; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; } return c; };
/** Plain numbers only: the worker that builds the city reads this file, and it has no page and no three. */
const paved = GROUND.filter((g) => g.slot === 'paver').map((g) => g.ring);
const hall = SITES.find((s) => s.id === 'atrium')!, shops = SITES.find((s) => s.id === 'pharmacies')!, stairs = SITES.find((s) => s.id === 'walks')!, stairRings = stairs.floors.map((f) => f.ring.map(([x, z]) => [x! + stairs.origin[0]!, z! + stairs.origin[2]!]));
const local = (s: typeof hall, x: number, z: number): P2 => { const dx = x - s.origin[0]!, dz = z - s.origin[2]!, c = Math.cos(s.yaw), n = Math.sin(s.yaw); return [dx * c - dz * n, dx * n + dz * c]; };
const near = (x: number, z: number): boolean => x > -690 && x < -500 && z > -20 && z < 250;
/** No tufts of grass on paving, stairs and in the hall. */
export function noGrass(x: number, z: number): boolean { if (!near(x, z)) return false; const [u, v] = local(hall, x, z); return (u > -17 && u < 19 && v > -20 && v < 5.2) || paved.some((r) => inside(x, z, r)) || stairRings.some((r) => inside(x, z, r)); }
/** No trees in the hall, on the stairs and before the window of the pharmacy, where a crown would reach into the room. */
export function noTree(x: number, z: number): boolean { if (!near(x, z)) return false; const [u, v] = local(hall, x, z), [p, q] = local(shops, x, z); return (u > -20 && u < 21 && v > -22 && v < 8.5) || (p > 5 && p < 21 && q > -2 && q < 5) || stairRings.some((r) => inside(x, z, r)); }
