import { CHUNK } from '../../contracts/world.ts';
import type { AreaInfo, BuildingInfo, PoiInfo, PointInfo, RoadInfo, TerrainGrid, TerrainHole, WorldQuery } from '../../contracts/world.ts';
import type { ShopFile } from '../shops/record.ts';

export type P2 = readonly [number, number];
export type Ring = readonly P2[];

/** Everything a chunk needs, in a form that can be posted to a worker. */
export interface CityData {
  terrain: TerrainGrid; buildings: readonly BuildingInfo[]; roads: readonly RoadInfo[]; pois: readonly PoiInfo[];
  areas: readonly AreaInfo[]; points: readonly PointInfo[]; holes: readonly TerrainHole[]; shopFiles: readonly ShopFile[]; /** surveyed buildings the map lacks; the city gives them their colliders */ added?: ReadonlySet<string>;
}
export const cityData = (w: WorldQuery, shopFiles: readonly ShopFile[]): CityData => ({
  terrain: { x0: w.terrain.x0, z0: w.terrain.z0, step: w.terrain.step, nx: w.terrain.nx, nz: w.terrain.nz, h: w.terrain.h },
  buildings: w.buildings, roads: w.roads, pois: w.pois, areas: w.areas, points: w.points, holes: w.holes, shopFiles,
});

export const DRIVE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'residential', 'living_street', 'service', 'unclassified', 'track']);
/** Sidewalk width beside roads that have raised kerbs, metres. */
export const SIDEWALK: Readonly<Record<string, number>> = { trunk: 3.5, primary: 3.5, secondary: 3.2, tertiary: 2.4, primary_link: 2.6, secondary_link: 2.6, tertiary_link: 2.2 };
export const KERB_HEIGHT = 0.13;
export const KERB_WIDTH = 0.16;
export const PAVINGS = ['sidewalk', 'stonePaving', 'brickPaving'] as const;

export const segDist = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
  const dx = bx - ax, dz = bz - az, q = dx * dx + dz * dz, t = q ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / q)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
};
export const inside = (x: number, z: number, r: Ring): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
export const signedArea = (r: Ring): number => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s / 2; };
export const cleanRing = (ring: Ring): P2[] => {
  const out: P2[] = [];
  for (const p of ring) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - p[0], l[1] - p[1]) > 0.02) out.push(p); }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.02) out.pop();
  return out;
};
/** First distance at which a ray from p along d meets the outline, or Infinity. */
export const rayRing = (px: number, pz: number, dx: number, dz: number, r: Ring): number => {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ex = r[i][0] - r[j][0], ez = r[i][1] - r[j][1], det = dx * ez - dz * ex; if (Math.abs(det) < 1e-9) continue;
    const qx = r[j][0] - px, qz = r[j][1] - pz, t = (qx * ez - qz * ex) / det, s = (qx * dz - qz * dx) / det;
    if (t > 1e-3 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return best;
};

export interface RoadSeg { ax: number; az: number; bx: number; bz: number; half: number; chain: number; road: number; walk: number; /** concrete gutter width */ gutter: number; /** index into LOOKS paving */ paving: number; minX: number; minZ: number; maxX: number; maxZ: number }
const BUCKET = 32;
class Buckets<T extends { minX: number; minZ: number; maxX: number; maxZ: number }> {
  private readonly m = new Map<number, T[]>();
  constructor(items: Iterable<T>) {
    for (const s of items) for (let i = Math.floor(s.minX / BUCKET); i <= Math.floor(s.maxX / BUCKET); i++) for (let j = Math.floor(s.minZ / BUCKET); j <= Math.floor(s.maxZ / BUCKET); j++) {
      const k = i * 65536 + j, l = this.m.get(k); if (l) l.push(s); else this.m.set(k, [s]);
    }
  }
  in(x0: number, z0: number, x1: number, z1: number): T[] {
    const out = new Set<T>();
    for (let i = Math.floor(x0 / BUCKET); i <= Math.floor(x1 / BUCKET); i++) for (let j = Math.floor(z0 / BUCKET); j <= Math.floor(z1 / BUCKET); j++)
      for (const s of this.m.get(i * 65536 + j) ?? []) if (s.minX <= x1 && s.maxX >= x0 && s.minZ <= z1 && s.maxZ >= z0) out.add(s);
    return [...out];
  }
}
export interface Footprint { info: BuildingInfo; ring: P2[]; holes: P2[][]; minX: number; minZ: number; maxX: number; maxZ: number }
const boxOf = (r: Ring): { minX: number; minZ: number; maxX: number; maxZ: number } => {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of r) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  return { minX, minZ, maxX, maxZ };
};

export class CityIndex {
  readonly data: CityData;
  readonly drive: Buckets<RoadSeg>; readonly foot: Buckets<RoadSeg>;
  readonly footprints: Buckets<Footprint>; readonly byId = new Map<string, Footprint>();
  readonly areas: readonly (AreaInfo & { minX: number; minZ: number; maxX: number; maxZ: number })[];
  constructor(data: CityData) {
    this.data = data;
    const chain = this.chains(), segs: RoadSeg[] = [], feet: RoadSeg[] = [];
    const streets = new Map(data.shopFiles.flatMap((f) => f.streets.map((q) => [q.road, q] as const)));
    data.roads.forEach((r, i) => {
      const street = streets.get(r.id), walk = street?.walk ?? SIDEWALK[r.kind] ?? 0;
      if (r.tunnel || (r.kind === 'trunk' && r.bridge) || r.kind === 'steps') return;
      const car = DRIVE.has(r.kind), half = r.width / 2;
      for (let k = 1; k < r.points.length; k++) {
        const a = r.points[k - 1], b = r.points[k];
        (car ? segs : feet).push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, half, chain: chain[i], road: i, walk: car ? walk : 0, gutter: car && walk ? street?.gutter ?? 0.45 : 0, paving: street ? PAVINGS.indexOf(street.paving) : 0, minX: Math.min(a.x, b.x) - half - 14, minZ: Math.min(a.z, b.z) - half - 14, maxX: Math.max(a.x, b.x) + half + 14, maxZ: Math.max(a.z, b.z) + half + 14 });
      }
    });
    this.drive = new Buckets(segs); this.foot = new Buckets(feet);
    const prints: Footprint[] = [];
    for (const info of data.buildings) {
      const ring = cleanRing(info.ring); if (ring.length < 3) throw new Error(`building ${info.id} has an outline with ${ring.length} corners`);
      if (signedArea(ring) < 0) ring.reverse();
      const holes = info.holes.map(cleanRing).filter((h) => h.length > 2).map((h) => (signedArea(h) > 0 ? h.reverse() : h));
      const f = { info, ring, holes, ...boxOf(ring) }; prints.push(f); this.byId.set(info.id, f);
    }
    this.footprints = new Buckets(prints);
    this.areas = data.areas.map((a) => ({ ...a, ...boxOf(a.ring) }));
  }

  /** Roads that continue straight into each other get one number, so only true junctions are rounded. */
  private chains(): number[] {
    const { roads } = this.data, parent = roads.map((_, i) => i), find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const ends = new Map<string, { road: number; dx: number; dz: number }[]>();
    roads.forEach((r, i) => {
      if (r.tunnel || r.points.length < 2) return; const p = r.points, n = p.length;
      for (const [a, b] of [[p[0], p[1]], [p[n - 1], p[n - 2]]]) {
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, k = `${Math.round(a.x * 50)}_${Math.round(a.z * 50)}`, e = { road: i, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
        const list = ends.get(k); if (list) list.push(e); else ends.set(k, [e]);
      }
    });
    for (const l of ends.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++)
      if (l[i].dx * l[j].dx + l[i].dz * l[j].dz < -0.8) parent[find(l[i].road)] = find(l[j].road);
    return roads.map((_, i) => find(i));
  }

  /** True inside an opening of the terrain. Whatever stands there belongs to a place module. */
  open(x: number, z: number): boolean { return this.data.holes.some((h) => inside(x, z, h.ring)); }
  height(x: number, z: number): number {
    const t = this.data.terrain, fx = Math.max(0, Math.min(t.nx - 1.000001, (x - t.x0) / t.step)), fz = Math.max(0, Math.min(t.nz - 1.000001, (z - t.z0) / t.step));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * t.nx + i, b = t.h[k + 1], c = t.h[k + t.nx];
    if (u + v <= 1) { const a = t.h[k]; return a + (b - a) * u + (c - a) * v; }
    const d = t.h[k + t.nx + 1]; return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  normal(x: number, z: number): readonly [number, number, number] {
    const s = this.data.terrain.step, gx = (this.height(x + s, z) - this.height(x - s, z)) / (2 * s), gz = (this.height(x, z + s) - this.height(x, z - s)) / (2 * s), l = Math.hypot(gx, 1, gz);
    return [-gx / l, 1 / l, -gz / l];
  }
  /** Distance from a point to the nearest kerb line of a drivable road; negative on the roadway. */
  roadEdge(x: number, z: number, exceptChain = -1): number {
    let d = 99; for (const s of this.drive.in(x - 1, z - 1, x + 1, z + 1)) if (s.chain !== exceptChain) d = Math.min(d, segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.half); return d;
  }
  /** Kind of the drivable road at a point, or null. */
  streetKind(x: number, z: number): string | null { let d = 1, k: string | null = null; for (const s of this.drive.in(x - 1, z - 1, x + 1, z + 1)) { const e = segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.half; if (e < d) { d = e; k = this.data.roads[s.road].kind; } } return k; }
  /** Raised sidewalk at this point, metres above the terrain. Matches the drawn mesh away from kerb ramps. */
  onSidewalk(x: number, z: number): boolean {
    if (this.roadEdge(x, z) < KERB_WIDTH) return false;
    for (const s of this.drive.in(x - 1, z - 1, x + 1, z + 1)) if (s.walk && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.half + s.walk) return true;
    return false;
  }
  buildingAt(x: number, z: number): Footprint | null { for (const f of this.footprints.in(x, z, x, z)) if (inside(x, z, f.ring)) return f; return null; }
  /** Free space in front of a wall point, up to max metres. */
  clearance(x: number, z: number, dx: number, dz: number, max: number, self?: Footprint): number {
    let best = max;
    for (const f of this.footprints.in(Math.min(x, x + dx * max), Math.min(z, z + dz * max), Math.max(x, x + dx * max), Math.max(z, z + dz * max))) if (f !== self) {
      if (inside(x + dx * 0.05, z + dz * 0.05, f.ring)) return 0; best = Math.min(best, rayRing(x, z, dx, dz, f.ring));
    }
    return best;
  }
}
export const chunkCells = (t: TerrainGrid, c: number, axis: 'x' | 'z'): [number, number] => {
  const o = axis === 'x' ? t.x0 : t.z0, n = (axis === 'x' ? t.nx : t.nz) - 1;
  const first = Math.ceil((c * CHUNK - o) / t.step - 0.5), last = Math.ceil(((c + 1) * CHUNK - o) / t.step - 0.5);
  return [Math.max(0, first), Math.min(n, last)];
};
