/** Builds one chunk, or the simplified whole city, as plain arrays. Runs in a worker and in node tests. */
import { Builder, seeded } from './core/geo.ts';
import { merge, stack } from './core/merge.ts';
import type { MergedGeo, MeshPart } from './core/merge.ts';
import { CityIndex, KERB_HEIGHT } from './core/data.ts';
import type { CityData, Footprint } from './core/data.ts';
import { buildGround, chunkOrigin, FAR, MIDDLE, NEAR } from './ground/mesh.ts';
import { buildMarkings, buildStairs } from './ground/markings.ts';
import { buildBuilding, buildFarBlock } from './buildings/shell.ts';
import { planBuilding } from './buildings/plan.ts';
import { buildStreet } from './props/street.ts';
import type { Placements } from './props/street.ts';
import { packTurn, sortCover } from './props/foliage.ts';
import type { Cover } from './props/foliage.ts';
import type { Out } from './buildings/parts.ts';
import { SheetFull, SheetPair, SignSheet } from './signs/sheet.ts';
import type { SheetItem } from './signs/sheet.ts';
import type { Fonts } from './signs/font.ts';
import { inside } from './core/data.ts';
import { PLACE_BUILDING_IDS } from '../contracts/place.ts';
import { noGrass } from '../places/hospital_district/keepout.ts';
import { chunkOf } from '../contracts/world.ts';
import type { BuildingId, BuildingInfo, ChunkKey } from '../contracts/world.ts';

/** The stretch that is finished first: extra clutter and the sharpest signs. */
export const FOCUS = { x0: -440, x1: -385, z0: 340, z1: 480 } as const;
export interface Solid { vertices: Float32Array; indices: Uint32Array }
export interface ChunkResult {
  key: ChunkKey; lod: 0 | 1; layer: Layer; geo: MergedGeo; placements: Placements; sheet: { items: readonly SheetItem[]; size: number; height: number; density: number }; walkway: Solid | null; /** grass and fallen leaves, detail layer only */ cover: readonly Cover[]; extra: readonly Solid[]; buildMs: number;
}
/** Simplified city in one piece. Every chunk is a block with its own name, so that chunks that are loaded properly or out of sight can be left out. */
export interface FarResult { parts: MeshPart[]; chunks: ChunkKey[]; triangles: number; buildMs: number }

/** Adds buildings that only the survey knows and drops mapped ones that a survey replaces, so the rest of the code sees one list. */
export function withSurveyed(d: CityData): CityData {
  const extra: BuildingInfo[] = [], ground = new CityIndex({ ...d, shopFiles: [], buildings: [] });
  for (const f of d.shopFiles) for (const b of f.buildings) if (b.ring) {
    const hs = b.ring.map(([x, z]) => ground.height(x, z)), low = Math.min(...hs), high = Math.max(...hs), h = b.height ?? (b.levels ?? 1) * 3.3 + 0.8; let cx = 0, cz = 0, area = 0; b.ring.forEach(([x, z], i) => { const [px, pz] = b.ring![(i + b.ring!.length - 1) % b.ring!.length]; cx += x / b.ring!.length; cz += z / b.ring!.length; area += px * z - x * pz; });
    extra.push({ id: b.id as BuildingId, name: null, kind: 'yes', source: 'osm', heightSource: b.height ? 'height' : 'levels', baseY: low, topGroundY: high, roofY: high + h, levels: b.levels ?? 1, area: Math.abs(area / 2), ring: b.ring, holes: [], chunk: chunkOf(cx, cz), owner: PLACE_BUILDING_IDS.includes(b.id) ? 'place' : 'city', poiIds: [] });
  }
  const byId = new Map(extra.map((b) => [b.id as string, b])), used = new Set(d.shopFiles.flatMap((f) => [...f.shops.map((s) => s.building), ...f.buildings.map((b) => b.id)])), gone = new Set(d.shopFiles.flatMap((f) => f.gone ?? []));
  // A surveyed outline replaces the mapped one but keeps its places and name. A mapped house that surveyed outlines mostly cover is the same house twice.
  const taller = new Map<string, BuildingInfo>(), boxes = extra.map((e) => ({ id: e.id as string, ring: e.ring, box: boxOf(e.ring) })), doubled = (b: BuildingInfo): boolean => {
    if (used.has(b.id)) return false; const q = boxOf(b.ring), over = boxes.filter(({ box: r }) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]); if (!over.length) return false;
    let all = 0, hit = 0; for (let i = 0.5; i < 12; i++) for (let k = 0.5; k < 12; k++) { const x = q[0] + (q[2] - q[0]) * i / 12, z = q[1] + (q[3] - q[1]) * k / 12; if (!inside(x, z, b.ring)) continue; all++; if (over.some((o) => inside(x, z, o.ring))) hit++; }
    // A house with a name on the map needs clearer proof. The survey then keeps the greater height of the two.
    if (hit <= all * (b.name ? 0.6 : 0.35)) return false; if (b.name) for (const o of over) { const e = byId.get(o.id); if (e && b.roofY > e.roofY + 2) taller.set(o.id, b); } return true;
  };
  const mapped = d.buildings.filter((b) => !gone.has(b.id) && !doubled(b)).map((b) => { const e = byId.get(b.id); byId.delete(b.id); return e ? { ...e, name: b.name, poiIds: b.poiIds } : b; });
  const raise = (e: BuildingInfo): BuildingInfo => { const t = taller.get(e.id); return t ? { ...e, levels: t.levels, roofY: t.roofY } : e; }, added = extra.filter((e) => byId.has(e.id)).map(raise); return { ...d, shopFiles: d.shopFiles.map((f) => ({ ...f, buildings: f.buildings.map((b) => { const t = taller.get(b.id); return t ? { ...b, levels: t.levels, height: undefined } : b; }) })), buildings: [...mapped.map(raise), ...added], added: new Set(added.map((e) => e.id as string)) };
}
const boxOf = (r: readonly (readonly [number, number])[]): readonly [number, number, number, number] => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
const own = (ix: CityIndex, key: ChunkKey): Footprint[] => { const out: Footprint[] = []; for (const f of ix.byId.values()) if (f.info.chunk === key && f.info.owner === 'city' && f.info.kind !== 'roof') out.push(f); return out; };
/** Surveyed shop buildings and the first finished stretch. */
const focused = (ix: CityIndex, f: Footprint): boolean => ix.data.shopFiles.some((q) => q.shops.some((s) => s.building === f.info.id)) || f.maxX > FOCUS.x0 && f.minX < FOCUS.x1 && f.maxZ > FOCUS.z0 && f.minZ < FOCUS.z1;

/** Layers of a nearby chunk. 'detail' holds only what is worth seeing from a few steps away and is drawn on top of 'base'. */
export type Layer = 'base' | 'detail';
export function buildChunk(ix: CityIndex, cx: number, cz: number, lod: 0 | 1, fonts: Fonts, layer: Layer = 'base'): ChunkResult {
  const t0 = performance.now(), key: ChunkKey = `${cx}_${cz}`, near = lod === 0, mine = own(ix, key), rich = near && mine.some((f) => focused(ix, f));
  if (layer === 'detail' && !near) throw new Error('only nearby chunks have a detail layer');
  const baseSize = near ? 2048 : 1024, fineSize = 4096; let baseDensity = near ? (rich ? 90 : 70) : 26, fineDensity = 420;
  for (let attempt = 0; ; attempt++) {
    const base = new SignSheet(baseSize, baseDensity), fine = new SignSheet(fineSize, fineDensity), b = new Builder(chunkOrigin(ix, cx, cz), near), props: Placements = {}, o: Out = { b, sheet: new SheetPair(b, base, fine), fonts, near, rich, props }, walk = { vertices: [] as number[], indices: [] as number[] }, grass: [number, number, number, number][] = [], fallen: [number, number, number, number][] = [], q = seeded(`cover ${key}`);
    // Tufts stand closer along the edges, where nobody mows.
    const lawn = (x: number, z: number, size: number, wild: number): void => { for (let n = 0; n < (wild ? 5 : 2); n++) { const px = x + q() * size, pz = z + q() * size; if (ix.open(px, pz) || noGrass(px, pz)) continue; grass.push([px, ix.height(px, pz), pz, packTurn(q(), q.range(0.65, 1.15) * (wild ? 1.25 : 1))]); } };
    b.coarse = !near; b.only = layer;
    try {
      b.plain(() => { buildGround(ix, cx, cz, b, near ? { ...NEAR, edging: true, ...(layer === 'detail' ? { lawn, dry: true } : {}) } : MIDDLE, near ? walk : undefined); buildMarkings(ix, key, b); }); buildStairs(ix, key, b, near ? walk : undefined);
      const extra: Solid[] = []; for (const f of mine) buildBuilding(ix, planBuilding(ix, f), { ...o, rich: rich && focused(ix, f), solids: near && layer === 'base' ? extra : undefined });
      buildStreet(ix, key, o);
      if (near && layer === 'base') for (const f of mine) if (ix.data.added?.has(f.info.id)) extra.push(prism(f));
      if (layer === 'detail') for (const [n, list] of Object.entries(props)) if (n.startsWith('tree')) for (const t of list) for (let i = 0; i < 16; i++) { const a = q() * 6.28, d = 0.4 + q() * 2.8, x = t[0] + Math.cos(a) * d, z = t[2] + Math.sin(a) * d; if (ix.roadEdge(x, z) < 0.4 || ix.open(x, z) || ix.buildingAt(x, z)) continue; fallen.push([x, ix.height(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0), z, packTurn(q(), q.range(0.6, 1.2))]); }
      const geo = merge(b.finish(layer === 'detail'), !near), sheet = layer === 'detail' ? fine : base, { size } = sheet, height = Math.min(size, Math.ceil(sheet.used / 4) * 4);
      // Only the used part of the picture is kept.
      for (const p of geo.parts) if (p.material === 'sign') for (let i = 1; i < p.uv.length; i += 2) p.uv[i] *= size / height;
      return { key, lod, layer, geo, placements: layer === 'base' ? props : {}, sheet: { items: sheet.items, size, height, density: sheet.density }, walkway: layer === 'base' && walk.indices.length ? { vertices: new Float32Array(walk.vertices), indices: new Uint32Array(walk.indices) } : null, cover: layer === 'detail' ? [sortCover('grass', grass, b.origin), sortCover('fallen', fallen, b.origin)].filter((c) => c.tiles.length) : [], extra, buildMs: performance.now() - t0 };
    } catch (e) {
      if (!(e instanceof SheetFull) || attempt > 14) throw new Error(`chunk ${key} at detail ${lod}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
      if (e.sheet === fine) fineDensity *= 0.82; else baseDensity *= 0.82;
    }
  }
}
function prism(f: Footprint): Solid {
  const v: number[] = [], i: number[] = [], n = f.ring.length; for (const y of [f.info.baseY - 1, f.info.roofY]) for (const [x, z] of f.ring) v.push(x, y, z);
  for (let k = 0; k < n; k++) { const q = (k + 1) % n; i.push(k, n + q, q, k, n + k, n + q); } for (let k = 2; k < n; k++) i.push(n, n + k, n + k - 1);
  return { vertices: new Float32Array(v), indices: new Uint32Array(i) };
}

export const chunkRange = (ix: CityIndex): { x0: number; x1: number; z0: number; z1: number } => { const t = ix.data.terrain; return { x0: Math.floor(t.x0 / 128), x1: Math.floor((t.x0 + (t.nx - 1) * t.step) / 128), z0: Math.floor(t.z0 / 128), z1: Math.floor((t.z0 + (t.nz - 1) * t.step) / 128) }; };
export function buildFar(ix: CityIndex): FarResult {
  const t0 = performance.now(), r = chunkRange(ix), byChunk = new Map<string, Footprint[]>(), chunks: ChunkKey[] = [], built: { id: ChunkKey; part: MeshPart }[] = [];
  for (const f of ix.byId.values()) if (f.info.owner === 'city' && f.info.kind !== 'roof') { const l = byChunk.get(f.info.chunk); if (l) l.push(f); else byChunk.set(f.info.chunk, [f]); }
  for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) { const id: ChunkKey = `${x}_${z}`, b = new Builder([0, 0, 0], false); chunks.push(id); buildGround(ix, x, z, b, FAR); for (const f of byChunk.get(id) ?? []) buildFarBlock(planBuilding(ix, f), b); for (const part of merge(b.finish(), true).parts) built.push({ id, part }); }
  const parts = [...new Set(built.map((q) => q.part.material))].map((m) => stack(m, built.filter((q) => q.part.material === m)));
  return { parts, chunks, triangles: parts.reduce((n, p) => n + p.index.length / 3, 0), buildMs: performance.now() - t0 };
}
