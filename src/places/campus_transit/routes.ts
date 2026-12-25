/**
 * The three bus lines of campus_transit, laid over the drivable roads of world.json.
 *
 * Each line is a list of road nodes. The shortest drivable way between them is looked up in the road graph, which respects
 * one-way streets, moved to the kerb-side lane, rounded, and closed into a loop. Nothing is drawn by hand, so a rebuilt
 * world.json moves the lines with it.
 */
import type { RoadInfo, WorldQuery } from '../../contracts/world.ts';

export type TransitLineId = 'ku_shuttle' | 'seoul_273' | 'seoul_144';
export type P2 = readonly [number, number];

export interface StopSpec {
  readonly id: string;
  readonly name: string;
  /** Bus stop of world.json, or a kerb point beside the lane. */ readonly at: P2;
}
export interface LineSpec {
  readonly id: TransitLineId;
  readonly label: string;
  /** Text of the LED destination boards. */ readonly led: string;
  /** Road nodes in driving order. A pair is a U-turn from the first node to the second. */
  readonly via: readonly (P2 | readonly [P2, P2])[];
  readonly stops: readonly StopSpec[];
  /** m/s */ readonly cruise: number;
  /** Index of the stop the bus starts from, and how far before it, metres. */ readonly start: readonly [stop: number, before: number];
}

export interface RoutePoint {
  readonly x: number; readonly y: number; readonly z: number;
  /** Radians about +y, 0 = north. */ readonly yaw: number;
  /** Radians, positive uphill. */ readonly pitch: number;
  /** m/s allowed by the bend, including the braking distance to it. */ readonly limit: number;
}
export interface ResolvedStop {
  readonly id: string; readonly name: string;
  /** Metres along the line where the front axle halts. */ readonly s: number;
  readonly x: number; readonly z: number;
}
export interface TransitRoute {
  readonly spec: LineSpec;
  /** Metres once around. */ readonly length: number;
  /** Metres between points. */ readonly step: number;
  readonly points: readonly RoutePoint[];
  readonly stops: readonly ResolvedStop[];
  /** Names of the streets in driving order. */ readonly streets: readonly string[];
}

/** Target distance between route points, metres. */
export const ROUTE_STEP = 1;
/** Half the width of a bus and the gap it keeps to the kerb, metres. */
const HALF_BUS = 1.25;
const KERB_GAP = 0.55;
/** Standard deviation of the rounding along the line, metres. */
const ROUNDING = 4;
/** Sharper turns than this are driven as a U-turn arc. */
const U_TURN = (115 * Math.PI) / 180;
/** From this angle on two streets meet at a corner. Below it one street bends. */
const CORNER = (50 * Math.PI) / 180;
/** m/s^2 */
export const SIDE_ACCEL = 1.5;
export const SERVICE_BRAKE = 1.4;

export const LINES: readonly LineSpec[] = [
  {
    id: 'ku_shuttle',
    label: '고려대 순환 셔틀버스',
    led: '고려대 셔틀 · 안암역↔중앙광장',
    via: [[-421.49, 213.74], [-590.55, 220.71], [-563.39, -47.07], [-576.16, -526.41], [196.84, -464.48], [197.05, -265.05], [139.83, -119.94], [-115.31, 199.48]],
    stops: [
      { id: 'anam_station', name: '안암역(정경대학후문)', at: [-366.11, 204.85] },
      { id: 'medical_college', name: '의과대학', at: [-588.36, -68.14] },
      { id: 'north_gate', name: '북문', at: [-92.68, -341.5] },
      { id: 'central_plaza', name: '중앙광장(정문 앞)', at: [84.4, -69.21] },
    ],
    cruise: 7.5,
    start: [3, 90],
  },
  {
    id: 'seoul_273',
    label: '서울 지선 273번 버스',
    led: '273 고려대앞 · 혜화',
    via: [[-421.49, 213.74], [-115.31, 199.48], [139.83, -119.94], [208.16, -156.77], [197.05, -265.05], [139.83, -119.94], [-115.31, 199.48], [-421.49, 213.74], [-787.42, 219.04], [[-1072.76, 219.65], [-1071.02, 228.09]], [-787.42, 219.04]],
    stops: [
      { id: 'anam_station_east', name: '안암역', at: [-379.74, 223.67] },
      { id: 'ku_lyceum', name: '고려대앞(라이시움)', at: [169.5, -203.62] },
      { id: 'anam_station_west', name: '안암역', at: [-366.11, 204.85] },
      { id: 'ku_hospital', name: '고대병원', at: [-664.31, 204.91] },
    ],
    cruise: 9,
    start: [1, 60],
  },
  {
    id: 'seoul_144',
    label: '서울 간선 144번 버스',
    led: '144 안암오거리 · 종로',
    via: [[156.33, -701.23], [196.84, -464.48], [197.05, -265.05], [139.83, -119.94], [-115.31, 199.48], [-377.25, 576.09], [-407.74, 615.22], [-445.54, 650.41], [-497.97, 692.33], [-445.54, 650.41], [-407.43, 618.08], [-377.25, 576.09], [-115.31, 199.48], [139.83, -119.94], [208.16, -156.77], [197.05, -265.05], [196.84, -464.48]],
    stops: [
      { id: 'jongam', name: '종암교통정보센터', at: [148.56, -679.67] },
      { id: 'ku_front', name: '고려대앞', at: [52.61, 11.81] },
      { id: 'anam_ogeori', name: '안암오거리', at: [-354, 523] },
      { id: 'ku_station', name: '고대앞', at: [84.4, -69.21] },
    ],
    cruise: 9.5,
    start: [3, 200],
  },
];

interface Edge { readonly to: string; readonly length: number; readonly cost: number; readonly road: RoadInfo }
interface Leg { readonly a: P2; readonly b: P2; readonly road: RoadInfo }

const keyOf = (x: number, z: number): string => x.toFixed(2) + '_' + z.toFixed(2);
const mod = (v: number, n: number): number => ((v % n) + n) % n;
const DRIVABLE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'residential', 'living_street', 'service', 'unclassified']);

/** Directed graph of the drivable roads. Roads that share an exact point are joined there. */
export class RoadGraph {
  readonly #edges = new Map<string, Edge[]>();
  readonly #at = new Map<string, P2>();

  constructor(roads: readonly RoadInfo[]) {
    for (const road of roads) {
      if (!DRIVABLE.has(road.kind) || road.tunnel) continue;
      // Buses stay on the main streets where they can.
      const weight = road.width >= 7 ? 1 : 1.6;
      for (let i = 0; i + 1 < road.points.length; i++) {
        const a = road.points[i]!, b = road.points[i + 1]!, length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 1e-3) continue;
        const ka = this.#node(a.x, a.z), kb = this.#node(b.x, b.z);
        this.#edges.get(ka)!.push({ to: kb, length, cost: length * weight, road });
        if (!road.oneway) this.#edges.get(kb)!.push({ to: ka, length, cost: length * weight, road });
      }
    }
  }

  #node(x: number, z: number): string {
    const k = keyOf(x, z);
    if (!this.#at.has(k)) { this.#at.set(k, [x, z]); this.#edges.set(k, []); }
    return k;
  }

  nearest(p: P2, within: number): string {
    let best = '', d = within;
    for (const [k, q] of this.#at) { const e = Math.hypot(q[0] - p[0], q[1] - p[1]); if (e <= d) { d = e; best = k; } }
    if (!best) throw new Error('campus_transit: no road node within ' + within + ' m of ' + p.join(', '));
    return best;
  }

  /** Shortest drivable way between two nodes. */
  path(from: string, to: string): Leg[] {
    const cost = new Map<string, number>([[from, 0]]), via = new Map<string, { from: string; edge: Edge }>();
    const heap: [number, string][] = [[0, from]];
    while (heap.length) {
      const [d, k] = popMin(heap);
      if (k === to) break;
      if (d > cost.get(k)!) continue;
      for (const e of this.#edges.get(k)!) {
        const next = d + e.cost;
        if (next < (cost.get(e.to) ?? Infinity)) { cost.set(e.to, next); via.set(e.to, { from: k, edge: e }); push(heap, [next, e.to]); }
      }
    }
    const legs: Leg[] = [];
    for (let k = to; k !== from;) {
      const v = via.get(k);
      if (!v) throw new Error('campus_transit: no drivable way from ' + from + ' to ' + to);
      legs.push({ a: this.#at.get(v.from)!, b: this.#at.get(k)!, road: v.edge.road });
      k = v.from;
    }
    return legs.reverse();
  }
}

function push(heap: [number, string][], item: [number, string]): void {
  let i = heap.push(item) - 1;
  while (i > 0) { const p = (i - 1) >> 1; if (heap[p]![0] <= item[0]) break; heap[i] = heap[p]!; i = p; }
  heap[i] = item;
}
function popMin(heap: [number, string][]): [number, string] {
  const top = heap[0]!, last = heap.pop()!;
  for (let i = 0; heap.length;) {
    let c = i * 2 + 1;
    if (c >= heap.length) { heap[i] = last; break; }
    if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++;
    if (heap[c]![0] >= last[0]) { heap[i] = last; break; }
    heap[i] = heap[c]!; i = c;
  }
  return top;
}

/** Metres to the right of the centreline: the kerb-side lane, or the middle of a road too narrow for two buses. */
export function laneOffset(road: Pick<RoadInfo, 'width' | 'oneway'>): number {
  const kerbSide = road.width / 2 - HALF_BUS - KERB_GAP;
  if (road.oneway) return Math.max(0, kerbSide);
  return road.width < 6 ? 0 : kerbSide;
}

/** Corners of the kerb-side lane line. Closed: the last corner is followed by the first. */
function laneLine(legs: readonly Leg[]): P2[] {
  const seg = legs.map((l) => {
    const dx = l.b[0] - l.a[0], dz = l.b[1] - l.a[1], d = Math.hypot(dx, dz);
    return { dx: dx / d, dz: dz / d, off: laneOffset(l.road) };
  });
  const out: P2[] = [], corners: { at: P2; index: number; p: { dx: number; dz: number }; q: { dx: number; dz: number } }[] = [];
  legs.forEach((leg, i) => {
    const before = (i || legs.length) - 1, p = seg[before]!, q = seg[i]!, [ex, ez] = legs[before]!.b, [sx, sz] = leg.a;
    const turn = Math.abs(Math.atan2(p.dx * q.dz - p.dz * q.dx, p.dx * q.dx + p.dz * q.dz));
    if (turn > U_TURN) {
      const a: P2 = [ex - p.dz * p.off, ez + p.dx * p.off], b: P2 = [sx - q.dz * q.off, sz + q.dx * q.off];
      const reach = (Math.hypot(a[0] - b[0], a[1] - b[1]) / 2) * (4 / 3);
      const c: P2 = [a[0] + p.dx * reach, a[1] + p.dz * reach], d: P2 = [b[0] - q.dx * reach, b[1] - q.dz * reach];
      for (let k = 0; k <= 16; k++) {
        const t = k / 16, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const;
        out.push([a[0] * w[0] + c[0] * w[1] + d[0] * w[2] + b[0] * w[3], a[1] * w[0] + c[1] * w[1] + d[1] * w[2] + b[1] * w[3]]);
      }
      return;
    }
    if (turn > CORNER) {
      // Where the two lanes cross.
      const ax = ex - p.dz * p.off, az = ez + p.dx * p.off, bx = sx - q.dz * q.off, bz = sz + q.dx * q.off;
      const t = ((bx - ax) * q.dz - (bz - az) * q.dx) / (p.dx * q.dz - p.dz * q.dx), at: P2 = [ax + p.dx * t, az + p.dz * t];
      corners.push({ at, index: out.length, p, q });
      out.push(at);
      return;
    }
    const nx = -(p.dz + q.dz), nz = p.dx + q.dx, n = Math.hypot(nx, nz), k = (p.off + q.off) / 2 / Math.cos(turn / 2);
    out.push([sx + (nx / n) * k, sz + (nz / n) * k]);
  });
  // The lane reaches a corner before or after the centreline does. Points in between would make the bus turn back.
  const drop = new Set<number>(), n = out.length;
  for (const c of corners) {
    for (let k = 1; k <= 12; k++) {
      const a = mod(c.index - k, n), b = mod(c.index + k, n), pa = out[a]!, pb = out[b]!;
      if (Math.hypot(pa[0] - c.at[0], pa[1] - c.at[1]) < 14 && (c.at[0] - pa[0]) * c.p.dx + (c.at[1] - pa[1]) * c.p.dz < 1) drop.add(a);
      if (Math.hypot(pb[0] - c.at[0], pb[1] - c.at[1]) < 14 && (pb[0] - c.at[0]) * c.q.dx + (pb[1] - c.at[1]) * c.q.dz < 1) drop.add(b);
    }
  }
  return out.filter((_, i) => !drop.has(i));
}

/** Evenly spaced points along a closed line. */
function resample(line: readonly P2[], step: number): P2[] {
  const at = [0];
  for (let i = 0; i < line.length; i++) { const a = line[i]!, b = line[(i + 1) % line.length]!; at.push(at[i]! + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const total = at[line.length]!, n = Math.max(8, Math.round(total / step)), out: P2[] = [];
  for (let k = 0, i = 0; k < n; k++) {
    const s = (total * k) / n;
    while (at[i + 1]! < s) i++;
    const a = line[i]!, b = line[(i + 1) % line.length]!, t = (s - at[i]!) / (at[i + 1]! - at[i]! || 1);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** How far a bus stays away from an opening in the ground, measured from its middle, metres. */
const HOLE_GAP = HALF_BUS + 0.55;
const distanceToRing = (x: number, z: number, ring: readonly P2[]): number => {
  let inside = false, d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j]!, [bx, bz] = ring[i]!, dx = bx - ax, dz = bz - az;
    if (az > z !== bz > z && x < (dx * (z - az)) / dz + ax) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return inside ? 0 : d;
};
/** Moves the line to the left where the stairs of a subway exit reach into the kerb-side lane. */
function aroundHoles(line: readonly P2[], holes: WorldQuery['holes'], step: number): P2[] {
  const n = line.length;
  const left = line.map((_, i): P2 => { const a = line[mod(i - 1, n)]!, b = line[(i + 1) % n]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / d, -(b[0] - a[0]) / d]; });
  const need = line.map(([x, z], i) => {
    let move = 0;
    while (move < 6 && holes.some((h) => distanceToRing(x + left[i]![0] * move, z + left[i]![1] * move, h.ring) < HOLE_GAP)) move += 0.25;
    return move;
  });
  // Wide enough that the rounding afterwards does not pull the line back.
  const reach = Math.ceil(14 / step);
  return line.map(([x, z], i) => {
    let move = 0;
    for (let k = -reach; k <= reach; k++) move = Math.max(move, need[mod(i + k, n)]!);
    return [x + left[i]![0] * move, z + left[i]![1] * move];
  });
}

function rounded(line: readonly P2[], sigma: number, step: number): P2[] {
  const reach = Math.ceil((sigma * 3) / step), w = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((((i - reach) * step) / sigma) ** 2) / 2));
  const sum = w.reduce((a, b) => a + b, 0);
  return line.map((_, i) => {
    let x = 0, z = 0;
    for (let k = -reach; k <= reach; k++) { const p = line[mod(i + k, line.length)]!, g = w[k + reach]! / sum; x += p[0] * g; z += p[1] * g; }
    return [x, z];
  });
}

/** Outdoor ground height. */
export function groundY(world: Pick<WorldQuery, 'ground' | 'terrainHeight'>, x: number, z: number): number {
  return world.ground(x, z)?.y ?? world.terrainHeight(x, z);
}

export function buildRoute(world: WorldQuery, graph: RoadGraph, spec: LineSpec): TransitRoute {
  const turns = spec.via.map((v) => (typeof v[0] === 'number' ? [v as P2, v as P2] : (v as readonly [P2, P2])));
  const legs = turns.flatMap((t, i) => graph.path(graph.nearest(t[1], 3), graph.nearest(turns[(i + 1) % turns.length]![0], 3)));
  const line = resample(rounded(aroundHoles(resample(laneLine(legs), ROUTE_STEP), world.holes, ROUTE_STEP), ROUNDING, ROUTE_STEP), ROUTE_STEP);
  const n = line.length, next = (i: number, k: number): P2 => line[mod(i + k, n)]!;
  let length = 0;
  for (let i = 0; i < n; i++) length += Math.hypot(next(i, 1)[0] - line[i]![0], next(i, 1)[1] - line[i]![1]);
  const step = length / n;

  const yaw = line.map((_, i) => Math.atan2(-(next(i, 1)[0] - next(i, -1)[0]), -(next(i, 1)[1] - next(i, -1)[1])));
  const y = line.map(([x, z]) => groundY(world, x, z));
  const limit = line.map((_, i) => {
    const d = yaw[mod(i + 2, n)]! - yaw[mod(i - 2, n)]!, bend = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / (4 * step);
    return Math.min(spec.cruise, Math.sqrt(SIDE_ACCEL / Math.max(bend, 1e-6)));
  });
  // Twice around, so braking for a bend just after the start reaches back over the seam.
  for (let i = n * 2 - 1; i >= 0; i--) limit[i % n] = Math.min(limit[i % n]!, Math.sqrt(limit[(i + 1) % n]! ** 2 + 2 * SERVICE_BRAKE * step));

  const points = line.map(([x, z], i): RoutePoint => ({ x, y: y[i]!, z, yaw: yaw[i]!, pitch: Math.atan2(y[mod(i + 2, n)]! - y[mod(i - 2, n)]!, 4 * step), limit: limit[i]! }));
  const stops = spec.stops.map((stop): ResolvedStop => {
    let best = 0, d = Infinity;
    points.forEach((p, i) => { const e = Math.hypot(p.x - stop.at[0], p.z - stop.at[1]); if (e < d) { d = e; best = i; } });
    return { id: stop.id, name: stop.name, s: best * step, x: points[best]!.x, z: points[best]!.z };
  });
  return { spec, length, step, points, stops, streets: legs.map((l) => l.road.name ?? l.road.kind).filter((s, i, all) => s !== all[i - 1]) };
}

export function buildTransitRoutes(world: WorldQuery): TransitRoute[] {
  const graph = new RoadGraph(world.roads);
  return LINES.map((spec) => buildRoute(world, graph, spec));
}

export interface RouteSample { x: number; z: number; limit: number }
/** Position on the line at a distance, wrapped around the loop. */
export function sampleRoute(route: TransitRoute, s: number, out: RouteSample): RouteSample {
  const f = mod(s, route.length) / route.step, i = Math.floor(f) % route.points.length, t = f - Math.floor(f);
  const a = route.points[i]!, b = route.points[(i + 1) % route.points.length]!;
  out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t; out.limit = a.limit + (b.limit - a.limit) * t;
  return out;
}
/** Metres ahead from one distance to another around the loop, 0 up to the length. */
export const aheadOn = (route: Pick<TransitRoute, 'length'>, from: number, to: number): number => mod(to - from, route.length);
