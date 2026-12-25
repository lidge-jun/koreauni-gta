/** What has to be true of a place on the pavement. The search and the tests ask the same questions. */
import { readdirSync, readFileSync } from 'node:fs';
import { segDist } from '../../../src/city/core/data.ts';
import { onSteps } from '../../../src/city/ground/markings.ts';
import { onCampus } from '../../../src/city/props/ground.ts';
import { NavEdgeFlag } from '../../../src/contracts/nav.ts';
import { seat } from '../../../src/places/chamsari_life/ground.ts';
import { KINDS, sizeOf } from '../../../src/places/chamsari_life/sites.ts';
import type { Stand } from '../../../src/places/chamsari_life/sites.ts';
import { MODELS as HERO_MODELS } from '../../../src/places/tripo_heroes/generated/models.ts';
import { STANDS as HEROES } from '../../../src/places/tripo_heroes/sites.ts';
import type { Nav } from '../../../src/world/nav.ts';
import { between, gapTo, spots } from './survey.ts';
import type { Box, Survey } from './survey.ts';

export const boxOf = (q: Stand): Box => { const [hx, hz, tall] = sizeOf(q.model); return { x: q.x, z: q.z, turn: q.turn, hx, hz, tall }; };
const carts: readonly Box[] = HEROES.map((q) => { const m = HERO_MODELS[q.model]; return { x: q.x, z: q.z, turn: q.turn, hx: m.max[0], hz: m.max[2], tall: m.max[1] }; });
/** Every pair of numbers in the missions, which are places on the map. */
export function missionPoints(): [number, number][] {
  const root = new URL('../../../public/content/', import.meta.url), out: [number, number][] = [], walk = (o: unknown): void => { if (Array.isArray(o)) { if (o.length === 2 && o.every((v) => typeof v === 'number')) out.push(o as [number, number]); else o.forEach(walk); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
  for (const dir of ['', 'side/', 'story/']) for (const n of readdirSync(new URL(dir, root))) if (n.endsWith('.json')) walk(JSON.parse(readFileSync(new URL(dir + n, root), 'utf8'))); return out;
}
/** Metres kept free: to the kerb, to the middle of a way, to a neighbour of this lane, to a food cart, to a place of a mission. */
export const ROOM = { kerb: 0.3, way: 0.95, neighbour: 0.35, cart: 2.2, mission: 0.9, crossing: 2.6, stop: 2.6, exit: 4, landmark: 2.5, off: 0.025, lift: 0.02, slope: 0.12, base: 0.45 } as const;

export function createRules(s: Survey, nav: Nav) {
  const { ix } = s, missions = missionPoints(), crossings: [number, number, number, number][] = [];
  for (let i = 0; i < nav.edgeCount; i++) if (nav.edgesU[i * 8 + 5]! & NavEdgeFlag.Crossing) { const a = nav.edgesU[i * 8]! * 8, b = nav.edgesU[i * 8 + 1]! * 8; crossings.push([nav.nodesF[a]!, nav.nodesF[a + 2]!, nav.nodesF[b]!, nav.nodesF[b + 2]!]); }
  const height = (x: number, z: number): number => ix.height(x, z);
  /** Lowest and highest drawn pavement above the terrain under a thing. */
  const lifts = (q: Stand): [number, number] => { let lo = 9, hi = -9; for (const [x, z] of spots(boxOf(q), 0.4)) { const d = s.drawn(x, z) - ix.height(x, z); lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
  /** First rule a place breaks, cheap ones first, or null. */
  const broken = (q: Stand, others: readonly Stand[]): string | null => {
    const b = boxOf(q), pts = spots(b, 0.3), g = seat(height, q);
    for (const [x, z] of pts) { if (ix.buildingAt(x, z)) return 'stands in a house'; if (ix.roadEdge(x, z) < ROOM.kerb) return 'reaches the roadway'; if (onSteps(ix, x, z, 0.4) || ix.open(x, z)) return 'stands on steps or over an opening'; }
    if (onCampus(ix, q.x, q.z)) return 'stands on the campus';
    if (g.off > ROOM.off) return 'a foot is ' + g.off.toFixed(3) + ' m off the ground'; if (Math.hypot(g.riseX, g.riseZ) > ROOM.slope) return 'stands on a steep slope'; if (g.base > ROOM.base) return 'needs a base of ' + g.base.toFixed(2) + ' m';
    for (const o of others) if (o.id !== q.id && Math.hypot(o.x - q.x, o.z - q.z) < 6 && between(b, boxOf(o)) < ROOM.neighbour) return 'touches ' + o.id;
    for (const c of carts) if (Math.hypot(c.x - q.x, c.z - q.z) < 9 && between(b, c) < ROOM.cart) return 'crowds a food cart';
    for (const [x, z] of missions) if (gapTo(b, x, z) < ROOM.mission) return 'covers a place of a mission';
    for (const [ax, az, bx, bz] of crossings) if (segDist(q.x, q.z, ax, az, bx, bz) < 6) for (const [x, z] of pts) if (segDist(x, z, ax, az, bx, bz) < ROOM.crossing) return 'blocks a crossing';
    for (const p of ix.data.points) { const d = p.kind === 'bus_stop' ? ROOM.stop : p.kind === 'subway_entrance' ? ROOM.exit : p.kind === 'crossing' ? ROOM.crossing : 0; if (d && gapTo(b, p.position.x, p.position.z) < d) return 'blocks a ' + p.kind; }
    for (const f of s.housesNear(q.x, q.z, 6)) if (f.info.owner === 'place') for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) for (const [x, z] of pts) if (segDist(x, z, f.ring[j]![0], f.ring[j]![1], f.ring[i]![0], f.ring[i]![1]) < ROOM.landmark) return 'crowds a landmark';
    const d = s.door(b); if (d) return 'stands before the door of ' + d;
    const way = s.wayGap(b); if (way < ROOM.way) return 'leaves ' + way.toFixed(2) + ' m to the middle of a way';
    const [lo, hi] = lifts(q); if (hi - lo > (KINDS[q.model].footing === 'level' ? 0.09 : ROOM.lift)) return 'stands half on a kerb'; if (Math.abs(hi - q.lift) > 0.021) return 'floats or sinks by ' + (q.lift - hi).toFixed(3) + ' m';
    const h = s.hit(b, 0.04); if (h) return 'runs into ' + h; return null;
  };
  /** The slow one: 1.8 m of free way where there was that much before. */
  const narrows = (q: Stand, others: readonly Stand[]): boolean => !s.passage(boxOf(q), others.filter((o) => o.id !== q.id).map(boxOf), carts);
  return { broken, narrows, lifts, height };
}
export type Rules = ReturnType<typeof createRules>;
