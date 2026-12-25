/** Decides how each building looks, from the map, the survey records and a seed. No geometry here. */
import type { Footprint } from '../core/data.ts';
import type { CityIndex } from '../core/data.ts';
import type { P2 } from '../core/data.ts';
import { hashString, parseHex, rgb, seeded, wallFrame } from '../core/geo.ts';
import type { Frame, Rand, Rgb } from '../core/geo.ts';
import type { BuildingRecord, ShopRecord, WallMaterial } from '../shops/record.ts';
import { autoShops } from '../shops/auto.ts';
import { campusPlan } from './campus.ts';
import type { CampusPlan } from './campus.ts';
import { KNOWN_CAMPUS } from './known_campus.ts';

/** Streets whose houses have shops at street level. */ const BUSY: Readonly<Record<string, true>> = { primary: true, secondary: true, tertiary: true, living_street: true };
export type Style = 'campus' | 'tower' | 'commercial' | 'villa' | 'house' | 'shed';
export interface UpperPlan { kind: 'punched' | 'ribbon' | 'curtain' | 'blank'; pitch: number; width: number; height: number; sill: number; frame: Rgb; recess: number; glass: Rgb }
export interface WallPlan {
  f: Frame & { length: number }; /** metres to the kerb of the street it faces, or Infinity */ street: number; /** free space in front */ clear: number;
  /** lowest ground along the wall */ low: number; shops: ShopRecord[]; upper: UpperPlan;
}
export interface BuildingPlan {
  fp: Footprint; style: Style; seed: number; rand: Rand; levels: number; /** floor height of the entrance level */ streetY: number;
  /** underside of the first upper floor */ firstY: number; floorH: number; roofY: number; parapet: number;
  material: string; tint: Rgb; /** other cladding of the entrance level */ base: { material: string; tint: Rgb } | null; /** tiled eaves around the top */ eaves: Rgb | null; /** open parking under the house */ pilotis: boolean; balconies: 'none' | 'rail' | 'solid'; rail: boolean; trim: Rgb; bands: boolean; walls: WallPlan[]; roof: Rgb; record: BuildingRecord | null; /** architecture of a university building, see campus.ts */ campus: CampusPlan | null;
}
/** Port material behind each surveyed wall finish. */
export const wallMaterial = (m: WallMaterial): string => m;

const BRICK = [0xffffff, 0xf6e6dc, 0xe6cfc0, 0xffeede, 0xdcbcae, 0xcfa898, 0xc8b8a8], STONE = [0xffffff, 0xf3eee6, 0xe2ddd4, 0xd6d8da, 0xf6ead8], SLAB = [0xe0dbd0, 0xd3ccc0, 0xe6dccb, 0xc4c2be, 0xd8c8b4, 0xdcc6ba, 0xb3b1ad], PAINT = [0xf4f0e8, 0xeee8da, 0xe6e6e2, 0xf0dfc8, 0xdfd5ca, 0xead9d0, 0xd6dcdc, 0xf2eee6];
const FRAMES = [0x2b2e30, 0xd8d8d4, 0x5a4a3c, 0x8d9397, 0xece9e2];
/** Glazed roof tiles of the eaves. */ const TILES = [0x5a4038, 0x7a3f30, 0x3e4a58, 0x4a4d4c, 0x8a5a44, 0x2f5a4c];

export const shopsOf = (ix: CityIndex, id: string): ShopRecord[] => ix.data.shopFiles.flatMap((f) => f.shops.filter((s) => s.building === id));
export const recordOf = (ix: CityIndex, id: string): BuildingRecord | null => { for (const f of ix.data.shopFiles) { const b = f.buildings.find((q) => q.id === id); if (b) return b; } return null; };

export function planBuilding(ix: CityIndex, fp: Footprint): BuildingPlan {
  const { info, ring } = fp, rand = seeded(info.id), record = recordOf(ix, info.id), seed = hashString(info.id) / 4294967296;
  const walls: WallPlan[] = [];
  const addRing = (r: P2[]): void => r.forEach((a, i) => {
    const b = r[(i + 1) % r.length], f = wallFrame(a, b, 0); if (f.length < 0.05) return;
    let low = Infinity; for (let k = 0; k <= Math.ceil(f.length / 2); k++) { const t = k / Math.ceil(f.length / 2); low = Math.min(low, ix.height(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)); }
    let clear = Infinity, street = Infinity;
    for (const t of f.length > 3 ? [0.2, 0.5, 0.8] : [0.5]) {
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, c = ix.clearance(x, z, f.nx, f.nz, 14, fp); clear = Math.min(clear, c);
      for (let d = 0.5; d < Math.min(c, 12); d += 0.75) if (ix.roadEdge(x + f.nx * d, z + f.nz * d) < 0) { street = Math.min(street, d); break; }
    }
    walls.push({ f, street, clear, low, shops: [], upper: null as unknown as UpperPlan });
  });
  addRing(ring); fp.holes.forEach(addRing);
  const campus = KNOWN_CAMPUS[info.id]?.idiom !== 'house' && (/university|college|school|kindergarten|library/.test(info.kind) || ix.areas.some((a) => a.kind === 'university' && ring[0][0] > a.minX && ring[0][0] < a.maxX && within(ring[0], a.ring)));
  const own = campusPlan(ix, fp, walls, campus, record !== null || shopsOf(ix, info.id).length > 0);
  const front = own ? own.front : walls.reduce<WallPlan | null>((m, w) => (w.street < 12 && w.f.length > 2.2 && (!m || w.street - Math.min(w.f.length, 12) * 0.25 < m.street - Math.min(m.f.length, 12) * 0.25) ? w : m), null);
  const surveyed = shopsOf(ix, info.id), pois = info.poiIds.length > 0;
  const newer = KNOWN_CAMPUS[info.id], levels = Math.max(1, (newer?.height ? newer.levels : undefined) ?? record?.levels ?? info.levels), busy = front !== null && !campus && info.area > 18 && ((ix.streetKind(front.f.x + front.f.rx * front.f.length / 2 + front.f.nx * (front.street + 0.8), front.f.z + front.f.rz * front.f.length / 2 + front.f.nz * (front.street + 0.8)) ?? '') in BUSY || ix.onSidewalk(front.f.x + front.f.rx * front.f.length / 2 + front.f.nx * Math.max(0.3, front.street - 1), front.f.z + front.f.rz * front.f.length / 2 + front.f.nz * Math.max(0.3, front.street - 1)));
  // A surveyor stood in front of these and wrote down no shop, so none is made up. Places the map knows stay.
  const seen = record !== null && record.survey !== null && !surveyed.length, quiet = seen && !pois;
  const style: Style = own || campus && !pois ? 'campus' : levels >= 9 || (info.kind === 'apartments' && levels > 5) ? 'tower' : surveyed.length || (pois && front) ? 'commercial' : info.area < 45 && levels <= 1 && !busy ? 'shed' : levels <= 2 && !busy ? 'house' : front && !quiet && (busy ? rand.chance(0.85) : front.street < 6 && rand.chance(0.3)) ? 'commercial' : 'villa';
  // Shops go on street walls; their floor follows the street, not the lowest corner.
  const shops = surveyed.length ? [...surveyed] : style === 'commercial' && front ? autoShops(ix, info, front.f, rand, !seen && !campus) : [];
  // A house on a corner has shops on both streets.
  if (!surveyed.length && !seen && !campus && style === 'commercial') for (const [i, w] of walls.entries()) if (w !== front && w.street < 7.5 && w.f.length > 4.2 && w.clear > 2 && (ix.streetKind(w.f.x + w.f.rx * w.f.length / 2 + w.f.nx * (w.street + 0.8), w.f.z + w.f.rz * w.f.length / 2 + w.f.nz * (w.street + 0.8)) ?? '') in BUSY) shops.push(...autoShops(ix, { ...info, id: `${info.id}+${i}` as typeof info.id, poiIds: [] }, w.f, seeded(`corner ${info.id} ${i}`)).map((s) => ({ ...s, building: info.id })));
  for (const s of shops) {
    let best: WallPlan | null = null, score = Infinity;
    for (const w of walls) { const u = (s.position[0] - w.f.x) * w.f.rx + (s.position[1] - w.f.z) * w.f.rz, d = Math.abs((s.position[0] - w.f.x) * w.f.nx + (s.position[1] - w.f.z) * w.f.nz) + Math.max(0, -u, u - w.f.length) * 2 + (w.f.length < s.width * 0.6 ? 20 : 0); if (d < score) { score = d; best = w; } }
    if (!best || score > 8) throw new Error(`shop ${s.id} is ${score.toFixed(1)} m away from building ${info.id}`);
    best.shops.push(s);
  }
  const g = front ?? walls.reduce((m, w) => (w.f.length > m.f.length ? w : m)), along = own ? own.door : g.f.length / 2, mid = [g.f.x + g.f.rx * along + g.f.nx * 0.6, g.f.z + g.f.rz * along + g.f.nz * 0.6];
  const streetY = ix.height(mid[0], mid[1]) + (ix.onSidewalk(mid[0], mid[1]) ? 0.13 : 0);
  const roofY = newer?.height ? streetY + newer.height : record?.height ? streetY + record.height : record?.levels ? streetY + 4.1 + (record.levels - 1) * 3.25 : Math.max(info.roofY, streetY + 2.6);
  const usable = roofY - streetY, fit = own?.known?.floor ? storeysIn(usable, own.known.floor, own.known.first ?? own.known.floor * 1.1) : null, n = fit ? fit.n : Math.max(1, Math.min(levels, Math.floor(usable / 2.55))), firstH = fit ? fit.first : n === 1 ? usable : Math.min(style === 'commercial' ? 4.1 : style === 'campus' ? 4.2 : 3.3, usable / n * (style === 'commercial' ? 1.22 : own ? 1.16 : 1.05)), floorH = n > 1 ? (usable - firstH) / (n - 1) : usable;
  let material: string, tint: Rgb;
  if (record?.wall) { material = wallMaterial(record.wall.material); tint = rgb(parseHex(record.wall.colour)); }
  else if (own) ({ material, tint } = own.skin);
  else if (style === 'campus') { material = rand.chance(0.7) ? 'granite' : 'redBrick'; tint = rgb(rand.pick(STONE)); }
  else if (style === 'tower') { material = 'plaster'; tint = rgb(rand.pick([0xf2efe8, 0xe6e4de, 0xe9dfd0, 0xdfe3e6])); }
  else if (style === 'commercial') { material = rand.pick(['slab', 'slab', 'tile', 'granite', 'redBrick', 'redBrick', 'plaster', 'metalPanel']); tint = rgb(rand.pick(material === 'redBrick' ? BRICK : material === 'plaster' ? PAINT : material === 'slab' || material === 'tile' ? SLAB : STONE)); }
  else { material = rand.pick(['redBrick', 'redBrick', 'redBrick', 'plaster', 'plaster', 'slab', 'granite']); tint = rgb(rand.pick(material === 'redBrick' ? BRICK : material === 'plaster' ? PAINT : material === 'slab' || material === 'tile' ? SLAB : STONE)); }
  const frame = rgb(record?.upper ? parseHex(record.upper.frame) : rand.pick(FRAMES)), kind = record?.upper?.style ?? (style === 'commercial' ? rand.pick(['ribbon', 'ribbon', 'punched', 'curtain'] as const) : 'punched');
  const glass = rgb(rand.pick([0xffffff, 0xd8ece8, 0xcfe0ec])), base: UpperPlan = { kind, pitch: rand.range(2.5, 3.3), width: rand.range(1.3, 1.9), height: Math.min(floorH - 1.15, style === 'house' || style === 'villa' ? 1.25 : 1.6), sill: 0.95, frame, recess: rand.range(0.1, 0.18), glass };
  if (style === 'campus') { base.width = 1.5; base.height = Math.min(floorH - 1.3, 2.1); base.pitch = 2.6; base.recess = 0.26; }
  if (style === 'tower') { base.width = 2.3; base.pitch = 3.4; base.height = 1.5; }
  for (const w of walls) {
    const main = w === front || w.shops.length > 0;
    w.upper = main && record?.upper?.columns ? { ...base, pitch: (w.f.length - 0.6) / record.upper.columns, width: Math.min((w.f.length - 0.6) / record.upper.columns - 0.7, 2.6) } : { ...base };
    if (w.clear < 0.7) w.upper.kind = 'blank';
    // Side and back walls of shop buildings are plainer than their fronts.
    else if (!main && (kind === 'ribbon' || kind === 'curtain')) w.upper = w.street < 14 ? w.upper : { ...base, kind: 'punched', width: 1.3, height: 1.2, pitch: 3 };
  }
  // Traits of ordinary houses. A second generator keeps everything decided above as it was.
  const q = seeded(`look ${info.id}`), plain = !record, small = info.area < 420, brick = material === 'redBrick', pilotis = plain && style === 'villa' && n >= 3 && front !== null && front.f.length > 6 && front.street < 9 && q.chance(0.45), topped = plain && (style === 'villa' || style === 'house') && brick && small && !pilotis && q.chance(0.55);
  const traits = { pilotis, eaves: topped ? rgb(q.pick(TILES)) : null, base: plain && !pilotis && n >= 3 && style !== 'campus' && q.chance(0.5) ? { material: q.pick(['granite', 'graniteDark', 'slab']), tint: rgb(q.pick(SLAB)) } : null, balconies: plain && (style === 'villa' || style === 'house') ? q.pick(['none', 'none', 'rail', 'solid'] as const) : ('none' as const), rail: plain && !topped && style !== 'campus' && style !== 'shed' && q.chance(0.45) };
  return { ...traits, fp, style, seed, rand, levels: n, streetY, firstY: streetY + firstH, floorH, roofY, parapet: own?.known && own.roof !== 'flat' && !own.known.battlements ? 0.12 : style === 'shed' ? 0.12 : style === 'house' ? 0.5 : 0.95, material, tint, trim: rgb(rand.pick([0xd9d5cc, 0xc2bdb3, 0xe8e4da])), bands: material === 'redBrick' && rand.chance(0.75), walls, roof: ((painted) => (own?.known ? rgb(own.known.roof === 'flat' && own.known.slate !== undefined ? own.known.slate : 0xa9a8a1) : painted))(rgb(rand.pick([0x6fae84, 0x6fae84, 0x86b795, 0xb9b6ae, 0x9a9791]))), record, campus: own };
}
/** Floors between the entrance and the roof when the height of a floor is known. On a slope that is not the number of floors in the register. */
export function storeysIn(usable: number, floor: number, first: number): { n: number; first: number } {
  const n = Math.max(1, Math.round((usable - first) / floor) + 1), k = usable / (first + (n - 1) * floor); return { n, first: n === 1 ? usable : first * k };
}
const within = (p: P2, r: readonly P2[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
