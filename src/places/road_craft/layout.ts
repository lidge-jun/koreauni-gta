/**
 * Reads crossings, stop lines, words, signal posts and street signs off the road graph of world.json. No three.js.
 *
 * A crossing of the map is painted by the city already, thin and worn. This module paints over exactly the same bars. Only crossings without
 * lights of the city get posts here: the city's own lights follow the simulated traffic, and two green men with different clocks on one
 * crossing would contradict each other. So a site takes the main crossing of its street and a second one with room for posts: a crossing
 * of the map over a side street, or else a new one on an arm of the junction that has none.
 */
import type { RoadInfo, WorldQuery } from '../../contracts/world.ts';
import { BUS_STREETS, inNarrowEntrance, KEEP_OFF, PAINT_LIFT, PASSAGE, ROAD_CLEARANCE, SITES } from './config.ts';
import type { P2, PlateName, SiteSpec } from './config.ts';
import { cityLights, Survey } from './survey.ts';
import type { OnRoad } from './survey.ts';

export type PaintKind = 'bar' | 'stop' | 'bus' | 'slow' | 'diamond';
/** A flat rectangle on the road. (fx, fz) is the way the driver looks who reads it. */
export interface Mark { readonly kind: PaintKind; readonly x: number; readonly z: number; readonly fx: number; readonly fz: number; readonly length: number; readonly width: number; readonly road: RoadInfo }
export interface Crossing {
  readonly site: SiteSpec; readonly source: 'map' | 'junction'; readonly at: OnRoad; readonly half: number;
  /** Half the depth of the bars, metres. */ readonly deep: number;
  readonly marks: readonly Mark[]; readonly posts: readonly SignalPost[]; readonly phase: 0 | 1;
}
/** (nx, nz): horizontal unit vector towards the roadway, where the lamps look. */
export interface SignalPost { readonly x: number; readonly y: number; readonly z: number; readonly nx: number; readonly nz: number }
/** The plate starts at the post and runs along (dx, dz). */
export interface SignPost { readonly site: SiteSpec; readonly plate: PlateName; readonly x: number; readonly y: number; readonly z: number; readonly dx: number; readonly dz: number }
export interface Word { readonly near: string; readonly mark: Mark }
export interface Layout { readonly crossings: readonly Crossing[]; readonly words: readonly Word[]; readonly signs: readonly SignPost[] }

/** Farthest part of a signal post from its middle, and of the post of a sign, metres. */
export const SIGNAL_RADIUS = 0.3, SIGN_RADIUS = 0.1;
/** The plate begins and ends here, metres from the post. */
export const PLATE_FROM = 0.05, PLATE_TO = 1.27;
const STOP_GAP = 2, STOP_WIDTH = 0.4;
/** Junction to the nearest and farthest place for a new crossing. */
const SETBACK = [5, 34] as const;
/** From a new crossing to any other. */
const APART = 22;
/** Farthest side street that still belongs to a junction. */
const SIDE = 34;

export function lanesOf(road: Pick<RoadInfo, 'width' | 'lanes' | 'oneway'>): { perSide: number; width: number; from: number } {
  const major = road.width >= 9, lanes = Math.max(major ? 2 : 1, road.lanes || Math.round((road.width - 1) / 3.2)), half = road.width / 2;
  const perSide = road.oneway ? lanes : Math.max(1, Math.floor(lanes / 2));
  return { perSide, width: (road.oneway ? road.width - 0.8 : half - 0.4) / perSide, from: road.oneway ? -half + 0.4 : 0 };
}
const point = (p: Pick<OnRoad, 'x' | 'z' | 'dx' | 'dz'>, along: number, right: number): P2 => [p.x + p.dx * along - p.dz * right, p.z + p.dz * along + p.dx * right];
const mark = (kind: PaintKind, p: OnRoad, along: number, right: number, length: number, width: number, way: 1 | -1 = 1): Mark => { const [x, z] = point(p, along, right); return { kind, x, z, fx: p.dx * way, fz: p.dz * way, length, width, road: p.road }; };
/** Corners, middles of the edges and the middle. */
export function samples(m: Pick<Mark, 'x' | 'z' | 'fx' | 'fz' | 'length' | 'width'>): P2[] {
  return [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b): P2 => [m.x + (m.fx * a * m.length) / 2 - (m.fz * b * m.width) / 2, m.z + (m.fz * a * m.length) / 2 + (m.fx * b * m.width) / 2]));
}

/** Half the depth of the bars, as the city chooses it. */
const depth = (road: RoadInfo): number => (road.width > 10 ? 2 : 1.4);
/** Middles of the bars across the road and their width. */
function bars(road: RoadInfo, source: Crossing['source']): { at: number[]; width: number } {
  const half = road.width / 2;
  if (source === 'map') { const n = Math.floor((road.width - 0.5) / 0.9), first = -(n * 0.9 - 0.45) / 2 + 0.225; return { at: Array.from({ length: n }, (_, k) => first + k * 0.9), width: 0.47 }; }
  // Bars lie on the lane lines and on the middle line, so none of these shows between two bars.
  const lane = road.width >= 9 ? lanesOf(road).width / 2 : half - 0.4, pitch = lane / Math.round(lane / 0.9), n = Math.floor((half - 0.3) / pitch);
  return { at: Array.from({ length: n * 2 + 1 }, (_, k) => (k - n) * pitch), width: 0.47 };
}

class Planner {
  readonly survey: Survey; readonly world: WorldQuery;
  readonly #crossings: Crossing[] = []; readonly #words: Word[] = []; readonly #signs: SignPost[] = [];
  readonly #known: readonly OnRoad[];
  /** Things of the map that a post keeps away from, and how far. */ readonly #taken: readonly { readonly x: number; readonly z: number; readonly r: number }[];
  constructor(world: WorldQuery) {
    this.world = world; const q = (this.survey = new Survey(world)); this.#known = q.mapCrossings(0, 0, Infinity);
    this.#taken = world.points.flatMap((p) => {
      const { x, z } = p.position;
      if (p.kind === 'subway_entrance') return [{ x, z, r: 4.5 }];
      if (p.kind === 'street_lamp' || p.kind === 'tree') return [{ x, z, r: 1.2 }];
      if (p.kind !== 'bus_stop') return [];
      // The shelter stands 1.7 m behind the kerb, wherever the map puts the stop.
      const road = q.roadAt(x, z, (s) => s.half >= 3.4); if (!road) return [];
      const e = -(x - road.x) * road.dz + (z - road.z) * road.dx >= 0 ? 1 : -1, [sx, sz] = point(road, 0, e * (road.road.width / 2 + 1.7));
      return [{ x: sx, z: sz, r: 4.6 }];
    }).concat(this.#known.filter((k) => cityLights(k.road)).flatMap((k) => [1, -1].map((e) => { const [x, z] = point(k, e * 3.1, e * (k.road.width / 2 + 0.62)); return { x, z, r: 1.3 }; })), KEEP_OFF.map(([x, z, r]) => ({ x, z, r })));
  }

  /** Paint lies on its own road, away from other streets, buildings and openings. */
  #lies(m: Mark, otherStreets: number): boolean {
    const { survey: q, world } = this, other = (s: { road: RoadInfo; dx: number; dz: number }): boolean => s.road === m.road || (s.road.name === m.road.name && Math.abs(s.dx * m.fx + s.dz * m.fz) > 0.8);
    return samples(m).every(([x, z]) => q.edge(x, z, (s) => s.road !== m.road) < -0.04 && q.edge(x, z, other) > otherStreets && q.hole(x, z) > 0.4 && world.ground(x, z)?.surface === 'asphalt' && !world.buildingAt(x, z));
  }

  crossing(site: SiteSpec, at: OnRoad, source: Crossing['source']): Crossing {
    const { road } = at, half = road.width / 2, deep = depth(road), { at: middles, width } = bars(road, source), marks: Mark[] = [];
    // Two centimetres more than the bars of the city, so that their worn edges do not look out.
    for (const right of middles) marks.push(mark('bar', at, 0, right, deep * 2 + 0.04, width));
    if (half >= 3.4) for (const way of road.oneway ? ([1] as const) : ([1, -1] as const)) {
      // Traffic keeps right and halts before the bars.
      const from = road.oneway ? -half + 0.4 : 0.35, to = half - 0.4;
      marks.push(mark('stop', at, -way * (deep + STOP_GAP + STOP_WIDTH / 2), (way * (from + to)) / 2, STOP_WIDTH + 0.02, to - from, way));
    }
    const kept = marks.filter((m) => this.#lies(m, source === 'map' ? -Infinity : 0.3));
    return { site, source, at, half, deep, marks: kept, posts: [], phase: 0 };
  }

  /** A post of radius r with its foot here is in nobody's way. */
  stands(x: number, z: number, r: number): boolean {
    const { survey: q, world } = this;
    if (inNarrowEntrance(x, z, r + 0.5) || q.edge(x, z) < Math.max(ROAD_CLEARANCE, PASSAGE) + r || q.pavedEdge(x, z) < ROAD_CLEARANCE + r || q.wall(x, z) < PASSAGE + r || q.hole(x, z) < PASSAGE + r) return false;
    if (this.#taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r)) return false;
    const foot = world.ground(x, z);
    return foot !== null && foot.surface !== 'water' && foot.surface !== 'stairs' && foot.normal.y >= 0.97;
  }
  #posts(c: Pick<Crossing, 'at' | 'half' | 'deep'>): SignalPost[] | null {
    const out: SignalPost[] = [];
    for (const e of [1, -1] as const) {
      const found = this.#beside(c, e); if (!found) return null;
      const [x, z] = found; out.push({ x, y: this.world.ground(x, z)!.y, z, nx: c.at.dz * e, nz: -c.at.dx * e });
    }
    return out;
  }
  /** Beside the bars, never on the way of those who cross. */
  #beside(c: Pick<Crossing, 'at' | 'half' | 'deep'>, e: 1 | -1): P2 | null {
    for (let back = 0; back <= 1.2; back += 0.1) for (let along = c.deep + 0.45; along <= c.deep + 2; along += 0.3) for (const way of [e, -e]) {
      const [x, z] = point(c.at, way * along, e * (c.half + PASSAGE + SIGNAL_RADIUS + 0.02 + back));
      if (this.stands(x, z, SIGNAL_RADIUS)) return [x, z];
    }
    return null;
  }

  #far(at: OnRoad, apart: number): boolean { return [...this.#known, ...this.#crossings.map((c) => c.at)].every((k) => Math.hypot(k.x - at.x, k.z - at.z) >= apart); }

  site(site: SiteSpec, index: number): void {
    const { survey: q } = this, j = q.junction(site.road, site.at[0], site.at[1], 45);
    if (!j) throw new Error('road_craft: no junction of ' + site.road + ' near ' + site.at.join(', '));
    const phase = (index % 2) as 0 | 1, own: Crossing[] = [];
    // The crossing that the map has at this junction.
    const known = q.mapCrossings(j.x, j.z, 45).filter((k) => k.road.name === site.road && !this.#crossings.some((c) => Math.hypot(c.at.x - k.x, c.at.z - k.z) < 6)).sort((a, b) => Math.hypot(a.x - j.x, a.z - j.z) - Math.hypot(b.x - j.x, b.z - j.z))[0];
    if (known) {
      const c = this.crossing(site, known, 'map'), posts = cityLights(known.road) ? null : this.#posts(c);
      own.push({ ...c, phase, posts: posts ?? [] });
    }
    // One of the map over a side street, where the city has no lights. Drives into the campus and into yards have none in Seoul either.
    const taken = (k: OnRoad): boolean => [...this.#crossings, ...own].some((c) => Math.hypot(c.at.x - k.x, c.at.z - k.z) < 6);
    if (!own.some((c) => c.posts.length)) for (const k of q.mapCrossings(j.x, j.z, SIDE).filter((k) => !cityLights(k.road) && k.road.kind !== 'service' && !taken(k)).sort((a, b) => Math.hypot(a.x - j.x, a.z - j.z) - Math.hypot(b.x - j.x, b.z - j.z))) {
      const c = this.crossing(site, k, 'map'), posts = c.marks.filter((m) => m.kind === 'bar').length > 2 ? this.#posts(c) : null;
      if (posts) { own.push({ ...c, phase, posts }); break; }
    }
    // A new one on an arm that has none, as close to the junction as it fits.
    const options: { at: OnRoad; d: number }[] = [];
    for (const arm of j.arms) if (arm.road.name === site.road && !arm.road.bridge) for (let d = 1; d <= SETBACK[1]; d += 0.5) {
      const at = q.along(arm.road, arm.s + arm.way * d);
      if (!at || this.#known.some((k) => Math.hypot(k.x - at.x, k.z - at.z) < 1)) break;
      if (d >= SETBACK[0]) options.push({ at, d });
    }
    options.sort((a, b) => a.d - b.d);
    for (const { at } of options) {
      if (own.some((c) => c.posts.length) || !this.#far(at, APART)) continue;
      // The posts are the harder and the cheaper question.
      const posts = this.#posts({ at, half: at.road.width / 2, deep: depth(at.road) }); if (!posts) continue;
      const c = this.crossing(site, at, 'junction'), whole = bars(at.road, 'junction').at.length + (at.road.oneway ? 1 : 2);
      if (c.marks.length < whole) continue;
      own.push({ ...c, posts, phase }); break;
    }
    this.#crossings.push(...own);
    if (site.plate) this.#sign(site, site.plate, j);
  }

  /** On the corner of the junction, plate along the street that it names. */
  #sign(site: SiteSpec, plate: PlateName, j: { x: number; z: number; arms: readonly { road: RoadInfo; s: number; way: 1 | -1 }[] }): void {
    const places: { d: number; x: number; z: number; dx: number; dz: number }[] = [];
    for (const arm of j.arms) if (arm.road.name === site.road) for (let d = 3; d <= 42; d += 1) {
      const p = this.survey.along(arm.road, arm.s + arm.way * d); if (!p) break;
      for (const e of [1, -1]) for (let back = 0; back <= 1.5; back += 0.25) { const [x, z] = point(p, 0, e * (arm.road.width / 2 + PASSAGE + SIGN_RADIUS + 0.02 + back)); for (const way of [1, -1]) places.push({ d: d + back, x, z, dx: p.dx * way, dz: p.dz * way }); }
    }
    places.sort((a, b) => a.d - b.d);
    const posts = this.#crossings.flatMap((c) => c.posts);
    for (const { x, z, dx, dz } of places) {
      if (!this.stands(x, z, SIGN_RADIUS) || posts.some((p) => Math.hypot(p.x - x, p.z - z) < 2.4) || this.#signs.some((p) => Math.hypot(p.x - x, p.z - z) < 12)) continue;
      // Not where people step onto a crossing.
      if (this.#known.some((k) => Math.hypot(k.x - x, k.z - z) < k.road.width / 2 + 4.5 && Math.abs((x - k.x) * k.dx + (z - k.z) * k.dz) < 3.8)) continue;
      if (![0.5, PLATE_TO].every((u) => { const px = x + dx * u, pz = z + dz * u; return this.survey.edge(px, pz) >= ROAD_CLEARANCE + 0.05 && this.survey.pavedEdge(px, pz) >= ROAD_CLEARANCE && this.survey.wall(px, pz) >= 0.6 && !inNarrowEntrance(px, pz, 0.5); })) continue;
      this.#signs.push({ site, plate, x, y: this.world.ground(x, z)!.y, z, dx, dz }); return;
    }
  }

  /** Paint in the kerb lane, read by drivers who go way along the road. */
  #inLane(kind: PaintKind, road: RoadInfo, s: number, way: 1 | -1, near: string): boolean {
    const p = this.survey.along(road, s); if (!p || road.bridge || road.tunnel) return false;
    const { width, perSide, from } = lanesOf(road), lane = road.width < 9 && !road.oneway ? road.width / 4 : from + width * (perSide - 0.5);
    const size = kind === 'diamond' ? [4.2, 1.3] : kind === 'bus' ? [3.4, 2.1] : [3.2, 2.1], m = mark(kind, p, 0, way * lane, size[0]!, Math.min(size[1]!, road.width >= 9 ? width - 0.6 : road.width / 2 - 0.9), way);
    // The same word once per direction is enough for 45 m.
    if (m.width < 1.1 || this.#words.some(({ mark: w }) => Math.hypot(w.x - m.x, w.z - m.z) < (w.kind === kind && w.fx * m.fx + w.fz * m.fz > 0.5 ? 45 : 7)) || !this.#lies(m, 0.3)) return false;
    // A crossing with its stop lines takes 4.4 m to either side.
    if (![...this.#known, ...this.#crossings.map((c) => c.at)].every((k) => Math.hypot(k.x - m.x, k.z - m.z) > k.road.width / 2 + 3 || Math.abs((m.x - k.x) * k.dx + (m.z - k.z) * k.dz) > 5 + m.length / 2)) return false;
    this.#words.push({ near, mark: m }); return true;
  }
  /** Announces a crossing on the kerb lane of everybody who drives towards it. */
  approaches(c: Crossing): void {
    if (c.half < 3.4) return;
    for (const way of c.at.road.oneway ? ([1] as const) : ([1, -1] as const)) for (const [kind, first] of c.site.slow ? ([['slow', 20], ['diamond', 32]] as const) : ([['diamond', 26]] as const))
      for (let d = first; d <= first + 14; d += 2) if (this.#inLane(kind, c.at.road, c.at.s - way * d, way, c.site.id)) break;
  }
  buses(): void {
    for (const p of this.world.points) {
      if (p.kind !== 'bus_stop') continue;
      const road = this.survey.roadAt(p.position.x, p.position.z, (s) => s.half >= 3.4 && s.road.name !== null && BUS_STREETS.has(s.road.name)); if (!road || road.outside > 8) continue;
      const e = -(p.position.x - road.x) * road.dz + (p.position.z - road.z) * road.dx >= 0 ? 1 : -1, way = road.road.oneway ? 1 : e;
      // One-way: the stop has to be on the kerb side.
      if (road.road.oneway && e < 0) continue;
      for (const d of [0, 3, -3, 6, -6, 9, 12]) if (this.#inLane('bus', road.road, road.s - way * d, way as 1 | -1, p.name ?? '')) break;
    }
  }
  plan(): Layout {
    SITES.forEach((s, i) => { this.site(s, i); });
    // Words come last: bus stops first, because their place is fixed.
    this.buses(); for (const c of this.#crossings) this.approaches(c);
    return { crossings: this.#crossings, words: this.#words, signs: this.#signs };
  }
}
export const buildLayout = (world: WorldQuery): Layout => new Planner(world).plan();

/** A piece of paint that is flat because it is small enough: columns of its matrix, and its part of the picture. */
export interface Tile { readonly x: number; readonly y: number; readonly z: number; readonly fx: number; readonly fz: number; readonly length: number; readonly width: number; /** slope of the ground along x and z */ readonly gx: number; readonly gz: number; /** part of the picture: left, lower edge, width, height, all 0..1 */ readonly part: readonly [number, number, number, number]; readonly mark: Mark }
/** Largest gap between a tile and the ground below its rim, and the size at which splitting ends, metres. */
const FLAT = 0.006, SMALLEST = 0.22;

/** Lays a mark on the ground along its normals. Where the ground bends under it, it is cut until every tile fits. */
export function drape(world: Pick<WorldQuery, 'ground'>, m: Mark): Tile[] {
  const out: Tile[] = [];
  const lay = (x: number, z: number, length: number, width: number, part: Tile['part']): void => {
    const g = world.ground(x, z); if (!g) return;
    const gx = -g.normal.x / g.normal.y, gz = -g.normal.z / g.normal.y;
    const off = Math.max(...samples({ x, z, fx: m.fx, fz: m.fz, length, width }).map(([a, b]) => { const h = world.ground(a, b); return h ? Math.abs(g.y + gx * (a - x) + gz * (b - z) - h.y) : Infinity; }));
    if (off <= FLAT || Math.max(length, width) <= SMALLEST) { out.push({ x, y: g.y + PAINT_LIFT, z, fx: m.fx, fz: m.fz, length, width, gx, gz, part, mark: m }); return; }
    const [u, v, w, h] = part;
    if (length >= width) for (const e of [-1, 1]) lay(x + (m.fx * e * length) / 4, z + (m.fz * e * length) / 4, length / 2, width, [u, e < 0 ? v : v + h / 2, w, h / 2]);
    else for (const e of [-1, 1]) lay(x - (m.fz * e * width) / 4, z + (m.fx * e * width) / 4, length, width / 2, [e < 0 ? u : u + w / 2, v, w / 2, h]);
  };
  lay(m.x, m.z, m.length, m.width, [0, 0, 1, 1]);
  return out;
}
