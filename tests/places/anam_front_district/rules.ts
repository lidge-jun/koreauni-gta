/** What has to be true of a place in the street. The search and the tests ask the same questions. */
import { segDist } from '../../../src/city/core/data.ts';
import { onSteps } from '../../../src/city/ground/markings.ts';
import { onCampus } from '../../../src/city/props/ground.ts';
import { NavEdgeFlag } from '../../../src/contracts/nav.ts';
import { seat } from '../../../src/places/anam_front_district/ground.ts';
import { ROOMS } from '../../../src/places/anam_front_district/rooms.ts';
import { KINDS } from '../../../src/places/anam_front_district/sites.ts';
import type { Stand } from '../../../src/places/anam_front_district/sites.ts';
import { sizeOf as lifeSize, STANDS as LIFE } from '../../../src/places/chamsari_life/sites.ts';
import { MODELS as HERO_MODELS } from '../../../src/places/tripo_heroes/generated/models.ts';
import { STANDS as HEROES } from '../../../src/places/tripo_heroes/sites.ts';
import type { Nav } from '../../../src/world/nav.ts';
import { missionPoints } from '../chamsari_life/rules.ts';
import { between, corner, gapTo, spots } from './survey.ts';
import type { Box, DistrictSurvey } from './survey.ts';

/** What touches the ground. */
export const boxOf = (q: Stand): Box => { const k = KINDS[q.model]; return { x: q.x, z: q.z, turn: q.turn, hx: k.foot[0], hz: k.foot[1], tall: k.max[1] }; };
/** Everything a thing takes up, seen from above. Models of walls and poles do not have their middle on the origin. */
export const wholeOf = (q: Stand): Box => { const { min, max } = KINDS[q.model], [x, z] = corner(q, (min[0] + max[0]) / 2, (min[2] + max[2]) / 2); return { x, z, turn: q.turn, hx: (max[0] - min[0]) / 2, hz: (max[2] - min[2]) / 2, tall: max[1] }; };
/** Things that other lanes have put into the street. */
export const FIXED: readonly (Box & { id: string })[] = [
  ...LIFE.map((q) => { const [hx, hz, tall] = lifeSize(q.model); return { id: q.id, x: q.x, z: q.z, turn: q.turn, hx, hz, tall }; }),
  ...HEROES.filter((q) => q.fixedY === null).map((q) => { const m = HERO_MODELS[q.model]; return { id: q.id, x: q.x, z: q.z, turn: q.turn, hx: Math.max(-m.min[0], m.max[0]), hz: Math.max(-m.min[2], m.max[2]), tall: m.max[1] }; }),
];
/** Metres kept free: to things of other lanes, the kerb, the middle of a way, a neighbour of this lane, a place of a mission, a crossing, a bus stop, a subway exit, a landmark. head: height below which nothing hangs over people. */
export const ROOM = { others: 2.2, kerb: 0.3, way: 0.95, neighbour: 0.35, mission: 0.9, crossing: 2.6, stop: 2.6, exit: 4, landmark: 2.5, wideWay: 0.55, off: 0.03, lift: 0.021, slope: 0.12, base: 0.5, head: 2.05 } as const;
/** Things that are made to stand right beside a crossing, and rails that hang together. */
const AT_CROSSING = 1.2, /** things that belong on the pavement of a main road and are as deep as half of it */ WIDE: ReadonlySet<string> = new Set(['bus_shelter', 'bike_station']), JOINED: ReadonlySet<string> = new Set(['guard_fence', 'bollard']);

export function createRules(s: DistrictSurvey, nav: Nav) {
  const { ix } = s, missions = missionPoints(), crossings: [number, number, number, number][] = [];
  for (let i = 0; i < nav.edgeCount; i++) if (nav.edgesU[i * 8 + 5]! & NavEdgeFlag.Crossing) { const a = nav.edgesU[i * 8]! * 8, b = nav.edgesU[i * 8 + 1]! * 8; crossings.push([nav.nodesF[a]!, nav.nodesF[a + 2]!, nav.nodesF[b]!, nav.nodesF[b + 2]!]); }
  const height = (x: number, z: number): number => ix.height(x, z), ours = new Set<string>(ROOMS.map((r) => r.buildingId));
  /** Lowest and highest drawn pavement above the terrain under a thing. */
  const lifts = (q: Stand): [number, number] => { let lo = 9, hi = -9; for (const [x, z] of spots(boxOf(q), 0.4)) { const d = s.drawn(x, z) - ix.height(x, z); lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
  const crowds = (b: Box): string | null => { for (const o of FIXED) if (Math.hypot(o.x - b.x, o.z - b.z) < 9 && between(b, o) < ROOM.others) return 'is too close to ' + o.id; return null; };
  /** Rules for things that hang on a wall or a pole. */
  const hangs = (q: Stand, others: readonly Stand[]): string | null => {
    const k = KINDS[q.model], b = wholeOf(q), y = ix.height(q.x, q.z) + q.lift, low = y + k.min[1], c = crowds(b); if (c) return c;
    // The straps of a pole lie around it, wherever it stands. What reaches out from it stays off the roadway.
    for (const [x, z] of spots(k.mount === 'pole' ? { ...b, x: q.x + Math.cos(q.turn) * k.max[0] / 2, z: q.z - Math.sin(q.turn) * k.max[0] / 2, hx: k.max[0] / 2, hz: 0.1 } : b, 0.25)) { if (low - Math.max(s.drawn(x, z), ix.height(x, z)) < ROOM.head) return 'hangs too low over people'; if (low < ix.height(x, z) + 4.6 && ix.roadEdge(x, z) < (k.mount === 'pole' ? 0 : 0.2)) return 'hangs over the roadway'; }
    for (const o of others) if (o.id !== q.id && KINDS[o.model].mount !== 'ground' && Math.hypot(o.x - q.x, o.z - q.z) < 4) { const e = ix.height(o.x, o.z) + o.lift, m = KINDS[o.model]; if (e + m.min[1] < y + k.max[1] + 0.1 && e + m.max[1] > low - 0.1 && between(b, wholeOf(o)) < 0.25) return 'touches ' + o.id; }
    if (k.mount === 'wall') {
      // The fixings touch the wall, everything in front of it is free.
      const out = k.max[2], [x, z] = corner(q, 0, (0.09 + out) / 2), hit = s.blocked({ x, z, turn: q.turn, hx: k.max[0], hz: (out - 0.09) / 2, tall: 0 }, low, y + k.max[1], 0.03); if (hit) return 'runs into ' + hit; const [wx, wz] = corner(q, 0, -0.12); if (!ix.buildingAt(wx, wz)) return 'has no wall behind it'; const [fx, fz] = corner(q, 0, 0.12); return ix.buildingAt(fx, fz) ? 'is inside a house' : null;
    }
    for (const [x, z] of spots(b, 0.2)) if (ix.buildingAt(x, z)) return 'reaches into a house';
    for (const e of [1, -1]) { const from = 0.24, to = e > 0 ? k.max[0] : -k.min[0]; if (to - from < 0.15) continue; const [x, z] = corner(q, e * (from + to) / 2, (k.min[2] + k.max[2]) / 2), hit = s.blocked({ x, z, turn: q.turn, hx: (to - from) / 2, hz: (k.max[2] - k.min[2]) / 2, tall: 0 }, low, y + k.max[1], 0.02); if (hit) return 'runs into ' + hit; }
    return null;
  };
  /** First rule a place breaks, cheap ones first, or null. */
  const broken = (q: Stand, others: readonly Stand[]): string | null => {
    const k = KINDS[q.model]; if (q.model !== 'exit_sign' && onCampus(ix, q.x, q.z)) return 'stands on the campus'; if (k.mount !== 'ground') return hangs(q, others);
    const b = boxOf(q), pts = spots(b, 0.3), g = seat(height, q), beside = q.model === 'crossing_shade' || q.model === 'bollard';
    for (const [x, z] of pts) { if (ix.buildingAt(x, z)) return 'stands in a house'; if (ix.roadEdge(x, z) < ROOM.kerb - 0.001) return 'reaches the roadway'; if (onSteps(ix, x, z, 0.4) || ix.open(x, z)) return 'stands on steps or over an opening'; }
    if (g.off > ROOM.off) return 'a foot is ' + g.off.toFixed(3) + ' m off the ground'; if (Math.hypot(g.riseX, g.riseZ) > ROOM.slope) return 'stands on a steep slope'; if (g.base > ROOM.base) return 'needs a base of ' + g.base.toFixed(2) + ' m';
    const c = crowds(b); if (c) return c; const wall = s.blocked(b, g.y + 0.06, g.y + Math.min(k.max[1], 2.2), 0.12, true); if (wall) return 'runs into a landmark, ' + wall;
    for (const o of others) if (o.id !== q.id && KINDS[o.model].mount === 'ground' && Math.hypot(o.x - q.x, o.z - q.z) < 7 && !(JOINED.has(q.model) && o.model === q.model) && between(b, boxOf(o)) < ROOM.neighbour) return 'touches ' + o.id;
    for (const [x, z] of missions) if (gapTo(b, x, z) < ROOM.mission) return 'covers a place of a mission';
    const free = beside ? AT_CROSSING : ROOM.crossing; for (const [ax, az, bx, bz] of crossings) if (segDist(q.x, q.z, ax, az, bx, bz) < 7) for (const [x, z] of pts) if (segDist(x, z, ax, az, bx, bz) < free) return 'blocks a crossing';
    for (const p of ix.data.points) { const d = p.kind === 'bus_stop' ? ROOM.stop : p.kind === 'subway_entrance' ? ROOM.exit : p.kind === 'crossing' ? free : 0; if (d && gapTo(b, p.position.x, p.position.z) < d) return 'blocks a ' + p.kind; }
    for (const f of s.housesNear(q.x, q.z, 6)) if (f.info.owner === 'place' || ours.has(f.info.id)) for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) for (const [x, z] of pts) if (segDist(x, z, f.ring[j]![0], f.ring[j]![1], f.ring[i]![0], f.ring[i]![1]) < ROOM.landmark) return 'crowds a landmark';
    const d = s.door(b); if (d) return 'stands before the door of ' + d; const way = s.wayGap(b); if (way < (WIDE.has(q.model) ? ROOM.wideWay : ROOM.way)) return 'leaves ' + way.toFixed(2) + ' m to the middle of a way';
    const [lo, hi] = lifts(q); if (hi - lo > (k.footing === 'level' ? 0.09 : ROOM.lift)) return 'stands half on a kerb'; if (Math.abs(hi - q.lift) > 0.022) return 'floats or sinks by ' + (q.lift - hi).toFixed(3) + ' m';
    const y = g.y, w = wholeOf(q), foot = s.hit({ ...b, tall: Math.min(b.tall, 2.1) }, 0.03); if (foot) return 'runs into ' + foot; const over = s.blocked(w, y + (k.foot[0] < k.max[0] - 0.3 ? 2.1 : 0.35), y + k.max[1], 0.02); return over ? 'runs into ' + over : null;
  };
  /** The slow one: 1.8 m of free way where there was that much before. */
  const narrows = (q: Stand, others: readonly Stand[]): boolean => KINDS[q.model].mount === 'ground' && !s.passage(boxOf(q), others.filter((o) => o.id !== q.id && KINDS[o.model].mount === 'ground' && Math.hypot(o.x - q.x, o.z - q.z) < 14).map(boxOf));
  return { broken, narrows, lifts, height, crossings };
}
export type Rules = ReturnType<typeof createRules>;
