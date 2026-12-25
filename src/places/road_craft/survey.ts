/** What stands where: roads, junctions, walls and openings of the map, prepared for quick questions. Pure numbers, no three.js. */
import type { PointInfo, RoadInfo, WorldQuery } from '../../contracts/world.ts';

/** The kinds with drive = true in world.json. */
const DRIVE: ReadonlySet<string> = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'residential', 'living_street', 'service', 'unclassified', 'track']);
/** Roads with a raised sidewalk on both sides. */
const KERBED: ReadonlySet<string> = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'primary_link', 'secondary_link', 'tertiary_link']);
const CELL = 16, REACH = 9;

export interface Segment { readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number; readonly dx: number; readonly dz: number; readonly length: number; readonly half: number; readonly road: RoadInfo; readonly index: number }
interface Wall { readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number }
/** A place on a road with its direction. s: metres from the first point of the road. */
export interface OnRoad { readonly road: RoadInfo; readonly s: number; readonly x: number; readonly z: number; readonly dx: number; readonly dz: number }
export interface Junction { readonly x: number; readonly z: number; readonly arms: readonly { readonly road: RoadInfo; readonly s: number; /** 1 along the points of the road, -1 against them */ readonly way: 1 | -1 }[] }

const toSegment = (x: number, z: number, s: Wall): number => {
  const dx = s.bx - s.ax, dz = s.bz - s.az, q = dx * dx + dz * dz, t = q ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / q)) : 0;
  return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z);
};
const inRing = (x: number, z: number, r: readonly (readonly [number, number])[]): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[j]!, [bx, bz] = r[i]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; }
  return c;
};

class Cells<T> {
  readonly #m = new Map<number, T[]>();
  add(item: T, ax: number, az: number, bx: number, bz: number, pad: number): void {
    for (let i = Math.floor((Math.min(ax, bx) - pad) / CELL); i <= Math.floor((Math.max(ax, bx) + pad) / CELL); i++) for (let k = Math.floor((Math.min(az, bz) - pad) / CELL); k <= Math.floor((Math.max(az, bz) + pad) / CELL); k++) {
      const key = i * 65536 + k, l = this.#m.get(key); if (l) l.push(item); else this.#m.set(key, [item]);
    }
  }
  /** Everything within REACH of the point, and more. */
  at(x: number, z: number): readonly T[] { return this.#m.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? []; }
}

export class Survey {
  readonly world: WorldQuery;
  readonly #roads = new Cells<Segment>(); readonly #walls = new Cells<Wall>();
  readonly #length = new Map<RoadInfo, readonly number[]>();
  readonly #crossings: readonly PointInfo[];
  readonly #holes: readonly { readonly walls: readonly Wall[]; readonly ring: readonly (readonly [number, number])[]; readonly minX: number; readonly minZ: number; readonly maxX: number; readonly maxZ: number }[];

  constructor(world: WorldQuery) {
    this.world = world;
    this.#crossings = world.points.filter((p) => p.kind === 'crossing');
    this.#holes = world.holes.map(({ ring }) => { const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); return { ring, walls: ring.map(([ax, az], i) => { const [bx, bz] = ring[(i + 1) % ring.length]!; return { ax, az, bx, bz }; }), minX: Math.min(...xs), minZ: Math.min(...zs), maxX: Math.max(...xs), maxZ: Math.max(...zs) }; });
    for (const road of world.roads) {
      if (!DRIVE.has(road.kind)) continue;
      const at = [0]; this.#length.set(road, at);
      road.points.forEach((b, i) => {
        if (!i) return;
        const a = road.points[i - 1]!, length = Math.hypot(b.x - a.x, b.z - a.z); at.push(at[i - 1]! + length);
        if (length > 0.05) this.#roads.add({ ax: a.x, az: a.z, bx: b.x, bz: b.z, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length, length, half: road.width / 2, road, index: i - 1 }, a.x, a.z, b.x, b.z, road.width / 2 + REACH);
      });
    }
    for (const b of world.buildings) b.ring.forEach(([ax, az], i) => { const [bx, bz] = b.ring[(i + 1) % b.ring.length]!; this.#walls.add({ ax, az, bx, bz }, ax, az, bx, bz, REACH); });
  }

  /** Metres from the point to the nearest carriageway, negative on it, at most 9. skip leaves roads out. */
  edge(x: number, z: number, skip?: (s: Segment) => boolean): number {
    let d = REACH;
    for (const s of this.#roads.at(x, z)) if (!skip?.(s)) d = Math.min(d, toSegment(x, z, s) - s.half);
    return d;
  }
  /** The same with the rounded corners that the city paves where two streets meet. */
  pavedEdge(x: number, z: number): number {
    const near = this.#roads.at(x, z).map((s) => ({ s, d: toSegment(x, z, s) - s.half })).filter((q) => q.d < 6).sort((a, b) => a.d - b.d);
    let d = near[0]?.d ?? REACH;
    for (const p of near.slice(0, 1)) for (const q of near) {
      if (Math.abs(p.s.dx * q.s.dx + p.s.dz * q.s.dz) > 0.8) continue;
      const r = Math.min(6, 1.2 + 0.5 * Math.min(p.s.half, q.s.half));
      d = Math.min(d, Math.max(r, p.d) - Math.hypot(Math.max(0, r - p.d), Math.max(0, r - q.d)));
    }
    return d;
  }
  /** Metres to the nearest wall, 0 inside a building, at most 9. */
  wall(x: number, z: number): number {
    if (this.world.buildingAt(x, z)) return 0;
    let d = REACH; for (const w of this.#walls.at(x, z)) d = Math.min(d, toSegment(x, z, w)); return d;
  }
  /** Metres to the nearest opening in the ground, 0 inside, at most 9. */
  hole(x: number, z: number): number {
    let d = REACH;
    for (const h of this.#holes) {
      if (x < h.minX - REACH || x > h.maxX + REACH || z < h.minZ - REACH || z > h.maxZ + REACH) continue;
      if (inRing(x, z, h.ring)) return 0;
      for (const w of h.walls) d = Math.min(d, toSegment(x, z, w));
    }
    return d;
  }

  /** The road that a point of the map belongs to: the one whose edge is nearest. */
  roadAt(x: number, z: number, accept: (s: Segment) => boolean = () => true): (OnRoad & { readonly outside: number }) | null {
    let best: Segment | null = null, d = REACH;
    for (const s of this.#roads.at(x, z)) { if (s.road.tunnel || !accept(s)) continue; const e = toSegment(x, z, s) - s.half; if (e < d) { d = e; best = s; } }
    if (!best) return null;
    const t = Math.max(0, Math.min(best.length, (x - best.ax) * best.dx + (z - best.az) * best.dz));
    return { road: best.road, s: this.#length.get(best.road)![best.index]! + t, x: best.ax + best.dx * t, z: best.az + best.dz * t, dx: best.dx, dz: best.dz, outside: d };
  }
  length(road: RoadInfo): number { return this.#length.get(road)?.at(-1) ?? 0; }
  /** Null beyond either end of the road. */
  along(road: RoadInfo, s: number): OnRoad | null {
    const at = this.#length.get(road); if (!at || s < 0 || s > at.at(-1)!) return null;
    let i = 1; while (i < at.length - 1 && at[i]! < s) i++;
    const a = road.points[i - 1]!, b = road.points[i]!, l = at[i]! - at[i - 1]!; if (l < 1e-6) return null;
    const dx = (b.x - a.x) / l, dz = (b.z - a.z) / l, t = s - at[i - 1]!;
    return { road, s, x: a.x + dx * t, z: a.z + dz * t, dx, dz };
  }

  /** Nearest place where three or more ways meet and one of them has the name. */
  junction(name: string, x: number, z: number, within: number): Junction | null {
    const nodes = new Map<string, { x: number; z: number; arms: Junction['arms'][number][] }>();
    for (const [road, at] of this.#length) {
      if (road.tunnel) continue;
      road.points.forEach((p, i) => {
        if (Math.hypot(p.x - x, p.z - z) > within) return;
        const k = p.x.toFixed(2) + '_' + p.z.toFixed(2), n = nodes.get(k) ?? { x: p.x, z: p.z, arms: [] }; nodes.set(k, n);
        if (i) n.arms.push({ road, s: at[i]!, way: -1 });
        if (i + 1 < road.points.length) n.arms.push({ road, s: at[i]!, way: 1 });
      });
    }
    let best: Junction | null = null, d = Infinity;
    for (const n of nodes.values()) { const e = Math.hypot(n.x - x, n.z - z); if (n.arms.length >= 3 && n.arms.some((a) => a.road.name === name) && e < d) { d = e; best = n; } }
    return best;
  }
  /** Crossings of the map with the road they lead over, by the rule with which the city paints them. */
  mapCrossings(x: number, z: number, within: number): (OnRoad & { readonly outside: number })[] {
    return this.#crossings.filter((p) => Math.hypot(p.position.x - x, p.position.z - z) <= within)
      .map((p) => this.roadAt(p.position.x, p.position.z, (s) => !(s.road.kind === 'trunk' && s.road.bridge))).filter((q) => q !== null).filter((q) => q.outside < 1 && q.road.width >= 3.8);
  }
}
export const kerbed = (road: Pick<RoadInfo, 'kind'>): boolean => KERBED.has(road.kind);
/** The city hangs its own lights for people on crossings over such roads. They follow the signals of the simulation. */
export const cityLights = (road: Pick<RoadInfo, 'kind' | 'width'>): boolean => kerbed(road) && road.width >= 8.8;
