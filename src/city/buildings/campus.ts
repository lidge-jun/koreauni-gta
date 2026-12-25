/** Which university buildings get an architecture of their own, and which one: taken from the name on the map, the place and the number of floors. No geometry here. */
import { segDist } from '../core/data.ts';
import type { CityIndex, Footprint } from '../core/data.ts';
import { at, rgb, seeded } from '../core/geo.ts';
import type { Rgb } from '../core/geo.ts';
import { SURFACE_NAMES, SURFACE_ROWS } from '../core/surface.ts';
import { onSteps } from '../ground/markings.ts';
import { campusLamps } from '../props/street.ts';
import { KNOWN_CAMPUS } from './known_campus.ts';
import type { WallPlan } from './plan.ts';

/** gothic: ashlar, buttresses and slate. brick: red brick on a granite base. modern: glass, fins and stone or terracotta. */
export type Idiom = 'gothic' | 'brick' | 'modern';
/** What goes on behind the windows; decides the rooms and how many are lit at night. */
export type Use = 'lecture' | 'lab' | 'library' | 'dorm' | 'office';
export interface Clad { material: string; tint: Rgb }
export type Roof = 'pitched' | 'flat' | 'arched';
/** How glass and stone share a wall: glass from floor to floor, stone bands, a stone grid, or single windows. blank walls have none. */
export type Glazing = 'curtain' | 'bands' | 'grid' | 'punched' | 'blank';
type Coat = readonly [material: string, colour: number];
/** What research says about one building, see known_campus.ts. What is given here wins over what the idiom would pick. */
export interface KnownCampus {
  /** floors above the ground; missing where nobody could count them */ readonly levels?: number; /** metres, for houses the shop survey also describes: this record is newer and wins */ readonly height?: number; /** house: an ordinary house on university ground */ readonly idiom?: Idiom | 'house'; readonly use?: Use; /** name on the wall, when the map has none or an old one */ readonly plaque?: string;
  /** the map draws the same house again under this id, and that one gets built */ readonly twin?: string;
  /** metres from floor to floor */ readonly floor?: number; /** height of the entrance level, metres */ readonly first?: number; /** compass degrees the main entrance faces, 0 is north and 90 east */ readonly front?: number; /** x and z of the main entrance: that is where the door is, whatever the ground looks like */ readonly at?: readonly number[];
  readonly skin?: Coat; /** entrance level */ readonly base?: Coat; readonly panel?: Coat; readonly stone?: number; readonly metal?: number; readonly slate?: number; readonly bay?: number;
  readonly glazing?: Glazing; /** width, height and sill of single windows, metres */ readonly window?: readonly number[]; /** first and last floor that tall windows run through, 0 is the entrance level */ readonly tall?: readonly number[]; /** floors with pointed windows, 0 is the entrance level and -1 the top one */ readonly arches?: readonly number[]; /** closed stair towers in glass walls */ readonly cores?: boolean;
  readonly roof?: Roof; /** height of an arched roof, metres */ readonly rise?: number; /** rise over run of a pitched roof */ readonly slope?: number; /** machine rooms on a flat roof */ readonly plant?: boolean; readonly roofing?: 'tile' | 'metal';
  /** clock tower over the entrance */ readonly tower?: boolean; /** its width, metres */ readonly towerSize?: number; /** block of masonry around the entrance: width, height above the parapet, how far it stands out and how far it reaches back, metres */ readonly keep?: readonly number[];
  /** glass strip above the entrance up to the roof, metres wide */ readonly spine?: number; /** pillars with glass between them at the entrance level */ readonly arcade?: boolean; /** upper floors that are all glass */ readonly crown?: number; /** openings without glass, as in a car park */ readonly open?: boolean; /** windows of the walls beside the front, and of those behind it, where they differ */ readonly sides?: Glazing; readonly back?: Glazing;
  /** width and depth of the piers between the windows, metres */ readonly piers?: readonly number[]; /** colour of painted posts in place of stone piers */ readonly posts?: number; /** band of glass that stands out from the front: first floor, number of floors, metres */ readonly belt?: readonly number[]; /** upright metal louvres in two colours in front of the upper floors */ readonly louvres?: readonly number[]; /** how far the roof stands out, metres */ readonly eaves?: number; /** plain: steps and a door in the wall */ readonly porch?: Idiom | 'plain' | 'none';
  /** gable over the entrance */ readonly gable?: boolean; readonly battlements?: boolean; readonly buttresses?: boolean; /** louvres over the windows on the sunny side */ readonly shades?: boolean; /** granite piers over the full height of the front */ readonly giant?: boolean;
}
export interface CampusPlan {
  idiom: Idiom; use: Use; /** on the plaque; null when the map has no name */ name: string | null; /** places inside that may be named on the directory board */ tenants: string[];
  /** wall with the main entrance */ front: WallPlan; /** middle of the entrance along that wall */ door: number;
  skin: Clad; /** entrance level */ base: Clad; /** closed end walls of modern houses */ panel: Clad; /** dressed stone: sills, belts, copings */ stone: Rgb; /** window frames, fins, canopies */ metal: Rgb; slate: Rgb;
  /** target width of one bay, metres */ bay: number; roof: Roof; glazing: Glazing; tower: boolean; /** share of rooms with the light on after dark */ night: number;
  /** the same walls as a taller house on the same ground, which is the one that gets drawn */ annex: boolean;
  /** set for researched buildings: every wall follows the record and nothing is left to chance */ known: KnownCampus | null;
}

/** Order matters: 신공학관 is modern, 공학관 is brick. Names are compared without spaces. */
const IDIOMS: readonly (readonly [Idiom, RegExp])[] = [
  ['gothic', /문과대|인촌기념관|사범대학|일반대학원|동원글로벌|경영본관|본관부속|인권센터|대강당|4\.18|아세아문제|운초우선|중앙도서관|민족문화관|^본관/],
  ['modern', /국제관|의과대학|의학관|신공학관|창의관|하나과학관|하나스퀘어|융합|산학관|R&D|정보관|식품과학|지구환경|인공장기|법학관구관|해송법학|CJ법학|경영관|삼성관|미래관|정경관|송현|인문사회관|화정체육관|글로벌하우스|인터내셔널|International|라이시움|파이빌|조형/],
  ['brick', /우당|생명과학|교우회관|법학관신관|이학관|과학관|공학관|생활관|안암학사|간호|어린이집|도서관|실험관|전산처|변전소|패컬티|교육관|연수관|학군단|수정관|애국관|음악관/],
];
const DIM = 0.78;
/** The record as a plan. The entrance level and the closed walls follow the skin when nothing else is given. */
const coats = (k: KnownCampus): Partial<CampusPlan> => {
  // The record gives the colour people see; a scan already has a colour of its own, so the tint only makes up the difference.
  // Photographs of pale stone are exposed brighter than the stone is, hence the last factor.
  const clad = (c: Coat | undefined): Clad | undefined => { if (!c) return undefined; const own = SURFACE_ROWS[SURFACE_NAMES.indexOf(c[0] as (typeof SURFACE_NAMES)[number])].colour, want = rgb(c[1]); return { material: c[0], tint: [Math.min(1, want[0] / own[0] * DIM), Math.min(1, want[1] / own[1] * DIM), Math.min(1, want[2] / own[2] * DIM)] }; }, tone = (c: number | undefined): Rgb | undefined => (c === undefined ? undefined : rgb(c)), skin = clad(k.skin);
  return Object.fromEntries(Object.entries({ skin, base: clad(k.base) ?? skin, panel: clad(k.panel) ?? skin, stone: tone(k.stone), metal: tone(k.metal), slate: tone(k.slate), roof: k.roof, glazing: k.glazing, tower: k.tower }).filter(([, v]) => v !== undefined));
};
const USES: readonly (readonly [Use, RegExp])[] = [['library', /도서관|전산처/], ['dorm', /학사|하우스|기숙|생활관|연수관/], ['lab', /과학|공학|실험|R&D|의과|의학|융합|장기|환경|이학|간호|창의/], ['office', /부속|센터|회관|대학원|연구원|학군단|변전소|산학/]];
const NIGHT: Readonly<Record<Use, readonly [number, number]>> = { library: [0.72, 0.9], lab: [0.5, 0.72], dorm: [0.45, 0.65], lecture: [0.22, 0.42], office: [0.12, 0.32] };
/** Buildings for students' shops: these keep shop fronts. */
const SHOPPING = /타이거플라자|한투스퀘어|은행|스타벅스/;
/** Sheds and kiosks stay as they are, slender houses of three floors do not. */
const worthIt = (area: number, levels: number): boolean => levels >= 2 && area >= (levels > 2 ? 75 : 150);

export const idiomOf = (name: string | null, x: number, levels: number, chance: number): Idiom => {
  const n = (name ?? '').replace(/\s/g, ''), hit = n ? IDIOMS.find(([, r]) => r.test(n)) : undefined; if (hit) return hit[0];
  if (levels >= 7) return 'modern';
  // The hillside around the main hall is granite, the science campus west of it brick and glass.
  return x > -420 && x < 160 ? (chance < 0.6 ? 'gothic' : 'brick') : chance < 0.62 ? 'brick' : 'modern';
};
export const useOf = (name: string | null, kind: string): Use => { const n = (name ?? '').replace(/\s/g, ''); return USES.find(([, r]) => r.test(n))?.[0] ?? (kind === 'dormitory' || kind === 'residential' ? 'dorm' : 'lecture'); };
/** The name as it stands on the wall: without the university, with a space before the wing. */
export const plaqueOf = (name: string | null): string | null => {
  if (!name || /^창고$/.test(name)) return null;
  return name.replace(/^고려대학교\s*(?=\S)/, '').replace(/([가-힣]{2,}(?:관|대학))(신관|구관|본관|서관|동관|별관)$/, '$1 $2').replace(/\s*유리건물$/, '').trim() || null;
};

/** Metres from a point to the nearest road or path in front of it, up to 40. Paths count as a little further away than roads. */
export function wayInFront(ix: CityIndex, x: number, z: number, nx: number, nz: number): number {
  let best = 40; const R = 40;
  for (const [list, more] of [[ix.drive, 0], [ix.foot, 2]] as const) for (const s of list.in(x - R, z - R, x + R, z + R)) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, q = dx * dx + dz * dz, t = q ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / q)) : 0;
    if ((s.ax + dx * t - x) * nx + (s.az + dz * t - z) * nz < 0.4) continue; best = Math.min(best, Math.max(0, segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.half) + more);
  }
  return best;
}
/** The wall people walk up to: near a road or path, long, level, and with room for steps in front. */
export function frontOf(ix: CityIndex, walls: readonly WallPlan[], faces?: number): WallPlan {
  // The record names the side; roads and slopes only decide between the walls of that side.
  if (faces !== undefined) { const a = faces * Math.PI / 180, side = walls.filter((w) => w.f.nx * Math.sin(a) - w.f.nz * Math.cos(a) > 0.72 && w.f.length > 4 && w.clear > 1.5); if (side.length) return frontOf(ix, side); }
  const lowest = Math.min(...walls.map((w) => w.low)), enough = Math.min(5, Math.max(...walls.map((w) => w.f.length)) * 0.75); let best = walls[0], least = Infinity;
  for (const w of walls) {
    const { f } = w, L = f.length; if (L < enough) continue;
    const g = [-4, 0, 4].map((d) => { const u = Math.max(0, Math.min(L, L / 2 + d)); return ix.height(f.x + f.rx * u + f.nx * 1.5, f.z + f.rz * u + f.nz * 1.5); }), x = f.x + f.rx * L / 2, z = f.z + f.rz * L / 2;
    const score = wayInFront(ix, x, z, f.nx, f.nz) - Math.min(L, 45) * 0.4 + (Math.max(...g) - Math.min(...g)) * 6 + (w.clear < 5 ? (5 - w.clear) * 8 : 0) + Math.max(0, 11 - L) * 3 + Math.max(0, g[1] - lowest - 2) * 2.5 + (w.street < 3 ? (3 - w.street) * 5 : 0) + Math.max(0, g[1] - ix.height(x + f.nx * 5, z + f.nz * 5) - 1.9) * 25;
    if (score < least) { least = score; best = w; }
  }
  return best;
}

const wallAt = (walls: readonly WallPlan[], [x, z]: readonly number[]): WallPlan => { const d = ({ f }: WallPlan): number => segDist(x, z, f.x, f.z, f.x + f.rx * f.length, f.z + f.rz * f.length); return walls.reduce((p, q) => (d(q) < d(p) ? q : p)); };
/** Bays of a wall. The front gets an odd number, so that one stands in the middle. */
export function baysOf(bay: number, w: WallPlan, front: boolean): number { const L = w.f.length; if (L < 2.2 || w.clear < 0.7) return 0; const n = Math.max(1, Math.round((L - 0.6) / bay)); return front && n % 2 === 0 ? Math.max(1, (L - 0.6) / (n + 1) > bay * 0.82 ? n + 1 : n - 1) : n; }
/** The bay nearest to the middle that has level ground, no lamp post and no public steps in front of it. */
function doorOf(ix: CityIndex, w: WallPlan, bay: number): number {
  const { f } = w, L = f.length, n = baysOf(bay, w, true), step = L / Math.max(1, n), middle = (n - 1) / 2, lamps = campusLamps(ix); let best = L / 2, least = Infinity;
  for (let k = -Math.min(6, middle - 1); k <= Math.min(6, middle - 1); k++) {
    const u = step * (middle + k + 0.5); let high = -Infinity, low = Infinity, bad = 0; for (const d of [-3.2, -1.6, 0, 1.6, 3.2]) for (const out of [0.6, 2.4, 4.2]) { const [x, , z] = at(f, Math.max(0, Math.min(L, u + d)), 0, out), y = ix.height(x, z); if (out < 1) { high = Math.max(high, y); low = Math.min(low, y); } if (onSteps(ix, x, z, 0.6)) bad += 1; if (ix.roadEdge(x, z) < 0.3) bad += 0.3; }
    for (const p of lamps) { const du = (p.x - f.x) * f.rx + (p.z - f.z) * f.rz - u, out = (p.x - f.x) * f.nx + (p.z - f.z) * f.nz; if (Math.abs(du) < 3.4 && out > -0.5 && out < 7) bad += 4; }
    const y = (out: number): number => { const [x, , z] = at(f, u, 0, out); return ix.height(x, z); }, cost = Math.abs(k) * 0.5 + (high - low) * 2.5 + bad + Math.max(0, y(0.6) - y(4.2) - 1.6) * 6; if (cost < least - 1e-6) { least = cost; best = u; }
  }
  return best;
}

/** The map draws a few halls twice: a named outline of one floor, and the house itself without a name. Returns the other one. */
function twinOf(ix: CityIndex, fp: Footprint): Footprint | null {
  const record = KNOWN_CAMPUS[fp.info.id]; if (record?.twin) return ix.byId.get(record.twin) ?? null; for (const [id, k] of Object.entries(KNOWN_CAMPUS)) if (k.twin === fp.info.id) return ix.byId.get(id) ?? null; if (record) return null;
  const low = fp.info.levels === 1 && fp.info.name !== null; if (!low && fp.info.name) return null; const mid = (r: Footprint['ring']): readonly [number, number] => { const x = r.map((q) => q[0]), z = r.map((q) => q[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...z) + Math.max(...z)) / 2]; }, m = mid(fp.ring);
  for (const g of ix.byId.values()) { if (g === fp || g.info.owner !== fp.info.owner || Math.abs(Math.log(g.info.area / fp.info.area)) > 0.25 || (low ? g.info.name !== null || g.info.levels < 2 : !g.info.name || g.info.levels !== 1)) continue; const o = mid(g.ring); if (Math.hypot(o[0] - m[0], o[1] - m[1]) < Math.sqrt(fp.info.area) * 0.3) return g; }
  return null;
}

const pickOf = (list: readonly number[], q: ReturnType<typeof seeded>): Rgb => rgb(q.pick(list));
/** Null for houses, shops, sheds and surveyed buildings, which stay as they were. institution: the map calls it a school or it stands on university ground. */
export function campusPlan(ix: CityIndex, fp: Footprint, walls: readonly WallPlan[], institution: boolean, surveyed: boolean): CampusPlan | null {
  const { info } = fp, known = KNOWN_CAMPUS[info.id] ?? null; if (surveyed || known?.idiom === 'house' || !known && (!institution || info.area < 75)) return null; const twin = twinOf(ix, fp), annex = twin !== null && (known ? known.twin !== undefined : info.levels === 1), named = twin && !annex ? twin.info : info; if (!known && !annex && !worthIt(info.area, info.levels) || info.kind === 'roof' || SHOPPING.test(info.name ?? '')) return null;
  if (!walls.some((w) => w.f.length >= 2.4 && w.clear > 1.5)) return null;
  const levels = annex ? twin!.info.levels : info.levels, q = seeded(`campus ${annex || !twin ? info.id : twin.info.id}`), chance = q(), idiom = known?.idiom ?? idiomOf(named.name, fp.ring[0][0], levels, chance), use = known?.use ?? useOf(named.name, named.kind), name = known?.plaque ?? plaqueOf(named.name), [from, to] = NIGHT[use], plain = (s: string): string => s.replace(/\s|고려대학교/g, '');
  const tenants = named.poiIds.map((id) => ix.data.pois.find((p) => p.id === id)).filter((p) => p !== undefined && p.signAllowed && !plain(named.name ?? '').includes(plain(p.name)) && !plain(p.name).includes(plain(named.name ?? '-'))).map((p) => p!.name.replace(/\d{2,4}-\d{3,4}(-\d{4})?/g, '').trim()).filter((n) => n.length > 1 && n.length < 19).slice(0, 4);
  const look = {
    gothic: (): Pick<CampusPlan, 'skin' | 'base' | 'panel' | 'metal'> => { const skin = { material: 'granite', tint: pickOf([0xfffaf0, 0xf4eee2, 0xece8e0, 0xf7f0e0], q) }; return { skin, base: { material: 'granite', tint: pickOf([0xd9d2c4, 0xd2cdc3], q) }, panel: skin, metal: pickOf([0x3b352e, 0x2f3230, 0x4a4036], q) }; },
    brick: (): Pick<CampusPlan, 'skin' | 'base' | 'panel' | 'metal'> => { const skin = { material: 'redBrick', tint: pickOf([0xcbc6c4, 0xd8d0cc, 0xbdb6b4, 0xd2c4bc], q) }; return { skin, base: { material: 'granite', tint: pickOf([0xf0eadf, 0xe4dfd6], q) }, panel: skin, metal: pickOf([0x3a3f42, 0xd9d8d2, 0x54483c], q) }; },
    modern: (): Pick<CampusPlan, 'skin' | 'base' | 'panel' | 'metal'> => { const stone = { material: q.pick(['granite', 'slab']), tint: pickOf([0xf2eee6, 0xe2dfd8, 0xe9e2d4], q) }, panel = q.chance(0.6) ? { material: 'tile', tint: pickOf([0xa8705a, 0x95604e, 0xb08468], q) } : { material: 'tile', tint: pickOf([0xe8e4da, 0xc9c6bf, 0xd9cdb8], q) }; return { skin: stone, base: { material: 'graniteDark', tint: pickOf([0xd8d6d2, 0xc4c4c4], q) }, panel, metal: pickOf([0xa9b0b3, 0x596166, 0xd5d8d8], q) }; },
  }[idiom]();
  const front = known?.at ? wallAt(walls, known.at) : frontOf(ix, walls, known?.front), bay = known?.bay ?? (idiom === 'gothic' ? q.range(3.3, 3.8) : idiom === 'brick' ? q.range(3.5, 4.2) : q.range(2.5, 2.9));
  return {
    idiom, use, name, tenants, front, door: known?.at ? Math.max(0, Math.min(front.f.length, (known.at[0] - front.f.x) * front.f.rx + (known.at[1] - front.f.z) * front.f.rz)) : doorOf(ix, front, bay), ...look, stone: pickOf(idiom === 'gothic' ? [0xfffdf6, 0xf8f3e8] : [0xf3eee4, 0xe8e3d8], q), slate: pickOf([0x4a5158, 0x444a4c, 0x565450, 0x3f4a4a], q),
    bay, annex, roof: idiom === 'gothic' || (idiom === 'brick' && levels <= 4 && q.chance(0.35)) ? 'pitched' : 'flat',
    glazing: q.pick(['curtain', 'bands', 'grid']), tower: !known && /문과대학서관|일반대학원|대강당/.test((named.name ?? '').replace(/\s/g, '')), night: q.range(from, to), known, ...(known ? coats(known) : {}),
  };
}
