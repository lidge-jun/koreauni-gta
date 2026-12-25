/** Places of utility poles and of the lanterns that stand for them on the campus. */
import { seeded } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import type { RoadInfo } from '../../contracts/world.ts';
import { onSteps } from '../ground/markings.ts';
import { onCampus } from './ground.ts';

export interface Pole { x: number; y: number; z: number; dx: number; dz: number; height: number; transformer: boolean; lit: boolean; /** surveyed streets carry a thick bundle of communication cables at sign height */ bundle?: boolean }
/** Places for posts along a whole street, so that neighbouring chunks agree on them. */
function postsOf(ix: CityIndex, r: RoadInfo): Pole[] {
  if (!['residential', 'living_street', 'service', 'unclassified'].includes(r.kind) || r.tunnel || r.bridge || r.width < 3.4) return [];
  if (ix.data.shopFiles.some((f) => f.streets.some((s) => s.road === r.id))) return [];
  const rand = seeded(`poles ${r.id}`), out: Pole[] = [], side = rand.chance(0.5) ? 1 : -1, gap = 27; let next = rand.range(6, 16), along = 0;
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1], b = r.points[i], l = Math.hypot(b.x - a.x, b.z - a.z); if (l < 0.05) continue; const dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
    while (next <= along + l) {
      const s = next - along; next += gap * rand.range(0.85, 1.15);
      for (const e of [side, -side]) { const x = a.x + dx * s - dz * e * (r.width / 2 + 0.28), z = a.z + dz * s + dx * e * (r.width / 2 + 0.28); if (ix.roadEdge(x, z) < 0.15 || ix.open(x, z) || ix.buildingAt(x, z)) continue; out.push({ x, y: ix.height(x, z), z, dx: dz * e, dz: -dx * e, height: rand.range(8.6, 10), transformer: rand.chance(0.3), lit: rand.chance(0.75) }); break; }
    }
    along += l;
  }
  return out;
}
/** Utility poles of a street. */
export function polesOf(ix: CityIndex, r: RoadInfo): Pole[] { return postsOf(ix, r).filter((p) => !onCampus(ix, p.x, p.z)); }
/** The university lights its roads with lanterns where a street outside would have its poles, at least 10 m apart where roads meet. */
export function campusLamps(ix: CityIndex): readonly Pole[] {
  let out = LANTERNS.get(ix); if (out) return out; out = [];
  for (const r of ix.data.roads) { for (const p of postsOf(ix, r)) if (onCampus(ix, p.x, p.z) && !onSteps(ix, p.x, p.z, 0.3) && !out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 10)) out.push(p); }
  LANTERNS.set(ix, out); return out;
}
const LANTERNS = new WeakMap<CityIndex, Pole[]>();
