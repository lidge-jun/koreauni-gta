/** What the generators of trees and street furniture need to know about a place. */
import { inside, KERB_HEIGHT, segDist } from '../core/data.ts';
import type { CityIndex } from '../core/data.ts';

/** University grounds, where the power and telephone lines run below ground. */
export const onCampus = (ix: CityIndex, x: number, z: number): boolean => ix.areas.some((a) => a.kind === 'university' && x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ && inside(x, z, a.ring));
/** Height of the walkable ground, metres. */
export const groundY = (ix: CityIndex, x: number, z: number): number => ix.height(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0);
/** Metres to the nearest wall, 0 inside a house, never more than reach. of: only count houses it accepts. */
export function wallDistance(ix: CityIndex, x: number, z: number, reach: number, of: (id: string) => boolean = () => true): number {
  let d = reach; for (const f of ix.footprints.in(x - reach, z - reach, x + reach, z + reach)) { if (!of(f.info.id)) continue; if (inside(x, z, f.ring)) return 0; for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) d = Math.min(d, segDist(x, z, f.ring[j][0], f.ring[j][1], f.ring[i][0], f.ring[i][1])); } return d;
}
/** Metres to the edge of the nearest footpath, negative on it. */
export function pathDistance(ix: CityIndex, x: number, z: number): number { let d = 9; for (const s of ix.foot.in(x - 1, z - 1, x + 1, z + 1)) d = Math.min(d, segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.half); return d; }
/** Rise of the ground along x and z, per metre. */
export const slope = (ix: CityIndex, x: number, z: number): readonly [number, number] => [ix.height(x + 0.5, z) - ix.height(x - 0.5, z), ix.height(x, z + 0.5) - ix.height(x, z - 0.5)];
/** Turn of an object that lies on sloping ground, both in one number. Below 8 it is a plain turn; the shader in materials.ts takes it apart again. */
export function tilted(yaw: number, gx: number, gz: number): number {
  const q = (g: number): number => Math.max(0, Math.min(63, Math.round(g * 40) + 32)), t = yaw % (Math.PI * 2); return (q(gx) * 64 + q(gz)) * 8 + (t < 0 ? t + Math.PI * 2 : t);
}
/** One crossing point of a road list: walks a line of points at a fixed distance, giving place and direction. */
export function along(points: readonly { x: number; z: number }[], first: number, step: number, f: (x: number, z: number, dx: number, dz: number, k: number) => void): void {
  let next = first, run = 0, k = 0;
  for (let i = 1; i < points.length; i++) { const a = points[i - 1], b = points[i], l = Math.hypot(b.x - a.x, b.z - a.z); if (l < 0.05) continue; const dx = (b.x - a.x) / l, dz = (b.z - a.z) / l; for (; next <= run + l; next += step) f(a.x + dx * (next - run), a.z + dz * (next - run), dx, dz, k++); run += l; }
}
/** The central plaza inside the main gate stays clear: its landmark brings its own furnishings. */
export const inPlaza = (x: number, z: number): boolean => x > -120 && x < -10 && z > -110 && z < 10;
