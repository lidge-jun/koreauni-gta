/**
 * Decides what stands on which roof. Pure and deterministic, runs in the worker and in node tests.
 *
 * Roof heights, wall frames and styles come from planBuilding() of the city, so every item stands on the roof that is really
 * drawn. The city already puts a small stair head, a tank and air conditioners on ordinary houses (roofKit in
 * src/city/buildings/shell.ts). The new stair house and the steel tank enclose the old ones completely, everything else keeps
 * clear of them.
 */
import { CityIndex, inside, segDist } from '../../city/core/data.ts';
import type { Footprint, P2 } from '../../city/core/data.ts';
import { at, Builder, hashString, seeded } from '../../city/core/geo.ts';
import type { Frame, Rand } from '../../city/core/geo.ts';
import type { Out } from '../../city/buildings/parts.ts';
import { planBuilding } from '../../city/buildings/plan.ts';
import type { BuildingPlan } from '../../city/buildings/plan.ts';
import { campusTop } from '../../city/buildings/rooftop.ts';
import { PLACE_BUILDING_IDS } from '../../contracts/place.ts';
import type { KeepOut } from './keepout.ts';

export type RoofKind = 'penthouse' | 'hvac' | 'cooling_tower' | 'water_tank' | 'roof_edge' | 'beacon';
export interface RoofItem {
  readonly kind: RoofKind;
  readonly building: string;
  /** Foot of the item; y is the height of the roof slab. */ readonly x: number; readonly y: number; readonly z: number;
  /** Radians about +y. Local +z looks out of the longest wall, or out of its own wall for a roof edge. */ readonly yaw: number;
  readonly sx: number; readonly sy: number; readonly sz: number;
  /** sRGB colour that multiplies the colours of the shape. */ readonly tint: number;
}
export interface RoofInfo {
  readonly id: string; readonly name: string | null; readonly style: BuildingPlan['style'];
  readonly roofY: number; /** metres from the entrance to the roof slab */ readonly height: number; readonly area: number;
  /** university or school building: it only gets machines and lights where its own roof leaves room */ readonly campus: boolean;
}
export interface SkylineLayout { readonly items: readonly RoofItem[]; readonly roofs: readonly RoofInfo[] }

/** metres */ export const MIN_HEIGHT = 10;
/** square metres */ export const MIN_AREA = 120;
/** On a slope the roof also has to lie this far above the highest ground beside the house, metres. */ export const MIN_RISE = 5;
/** From this height on a roof carries red obstacle lights, metres. */ export const BEACON_HEIGHT = 24;
/** Every machine, house and lamp keeps this far from the outline, metres. */ export const EDGE_CLEARANCE = 2;
/** Gap between a new item and whatever else is on the roof, metres. */ export const ITEM_GAP = 0.35;

/** Half width, half depth and height of the shapes at scale 1, metres. */
export const SIZES: Readonly<Record<Exclude<RoofKind, 'roof_edge'>, { readonly hw: number; readonly hd: number; readonly h: number }>> = {
  penthouse: { hw: 1.78, hd: 1.93, h: 4.35 },
  hvac: { hw: 2.4, hd: 1.15, h: 2.35 },
  cooling_tower: { hw: 1.3, hd: 1.3, h: 3.3 },
  water_tank: { hw: 1.2, hd: 1.2, h: 2.75 },
  beacon: { hw: 0.24, hd: 0.24, h: 2.55 },
};
/** The roof edge reaches from EDGE_IN to EDGE_OUT behind the wall line, metres. */
export const EDGE_IN = 0.27, EDGE_OUT = 0.07;
const EDGE_PIECE = 6;
/** The blocks whose shop roofs landmark_craft furnishes, with a metre to spare: x from, x to, z from, z to. */
const SHOP_STREETS = [[-481, -339, 229, 571], [-481, -319, 569, 741], [-121, 251, -281, 141], [-341, -19, -541, -329]] as const;

const PLACE_IDS: ReadonlySet<string> = new Set(PLACE_BUILDING_IDS);
/** Tiled roofs that the city draws as plain boxes. */ const SKIP_KINDS: ReadonlySet<string> = new Set(['roof', 'temple', 'shrine', 'church', 'greenhouse', 'construction']);
const PAINTS = [0xffffff, 0xf2ede2, 0xe6e4de, 0xefe3d2, 0xd9dcdc, 0xe9ddd4] as const;
const STEELS = [0xffffff, 0xf1f4f6, 0xe6e9ea, 0xf4efe6] as const;

/** Rectangle in roof coordinates: u along the longest wall, w towards it. */
interface Box { readonly u0: number; readonly u1: number; readonly w0: number; readonly w1: number }
const boxAt = (u: number, w: number, hu: number, hw: number): Box => ({ u0: u - hu, u1: u + hu, w0: w - hw, w1: w + hw });
const overlap = (a: Box, b: Box, gap: number): boolean => a.u0 < b.u1 + gap && a.u1 > b.u0 - gap && a.w0 < b.w1 + gap && a.w1 > b.w0 - gap;
const beside = (b: Box, u: number, w: number): number => Math.hypot(Math.max(b.u0 - u, 0, u - b.u1), Math.max(b.w0 - w, 0, w - b.w1));
/** Distance between a rectangle and a line piece, 0 where they touch. */
function boxToLine(b: Box, p: P2, q: P2): number {
  // Clip the line to the rectangle.
  let t0 = 0, t1 = 1; const du = q[0] - p[0], dw = q[1] - p[1];
  let hit = true;
  for (const [d, from, lo, hi] of [[du, p[0], b.u0, b.u1], [dw, p[1], b.w0, b.w1]] as const) {
    if (Math.abs(d) < 1e-12) { if (from < lo || from > hi) hit = false; continue; }
    const a = (lo - from) / d, c = (hi - from) / d;
    t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  }
  if (hit && t0 <= t1) return 0;
  let best = Math.min(beside(b, p[0], p[1]), beside(b, q[0], q[1]));
  for (const u of [b.u0, b.u1]) for (const w of [b.w0, b.w1]) best = Math.min(best, segDist(u, w, p[0], p[1], q[0], q[1]));
  return best;
}

class Roof {
  readonly p: BuildingPlan;
  /** Origin in the middle of the outline, as in roofKit. */ readonly f: Frame;
  readonly span: number;
  /** The city furnishes only roofs whose middle lies inside the outline. */ readonly furnished: boolean;
  readonly taken: Box[] = [];
  /** Triangles of machines and rooms that the city has put on a university roof, each with the rectangle around it. */ readonly clutter: { readonly t: readonly [P2, P2, P2]; readonly around: Box }[] = [];
  readonly rings: P2[][];
  readonly box: Box;
  private readonly ix: CityIndex;

  constructor(ix: CityIndex, p: BuildingPlan) {
    this.ix = ix; this.p = p;
    const { ring, holes, info } = p.fp; let x = 0, z = 0; for (const q of ring) { x += q[0] / ring.length; z += q[1] / ring.length; }
    const long = p.walls.reduce((m, w) => (w.f.length > m.f.length ? w : m)).f;
    this.f = { x, y: p.roofY, z, rx: long.rx, rz: long.rz, nx: long.nx, nz: long.nz }; this.span = Math.sqrt(info.area); this.furnished = inside(x, z, ring);
    this.rings = [ring, ...holes].map((r) => r.map((q) => this.local(q[0], q[1])));
    const us = this.rings[0].map((q) => q[0]), ws = this.rings[0].map((q) => q[1]); this.box = { u0: Math.min(...us), u1: Math.max(...us), w0: Math.min(...ws), w1: Math.max(...ws) };
  }
  get yaw(): number { return Math.atan2(this.f.nx, this.f.nz); }
  local(x: number, z: number): P2 { const dx = x - this.f.x, dz = z - this.f.z; return [dx * this.f.rx + dz * this.f.rz, dx * this.f.nx + dz * this.f.nz]; }
  world(u: number, w: number): P2 { const q = at(this.f, u, 0, w); return [q[0], q[2]]; }
  solid(u: number, w: number): boolean { return inside(u, w, this.rings[0]) && !this.rings.slice(1).some((h) => inside(u, w, h)); }
  /** Smallest distance of a rectangle to the outline and to courtyards; 0 unless it lies on the roof. */
  clearance(b: Box): number {
    if (!this.solid((b.u0 + b.u1) / 2, (b.w0 + b.w1) / 2)) return 0;
    let best = Infinity; for (const r of this.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { best = Math.min(best, boxToLine(b, r[j], r[i])); if (best === 0) return 0; }
    return best;
  }
  /** True where a second outline of the map covers this roof. */
  buried(x: number, z: number): boolean {
    const me = this.p.fp.info;
    return this.ix.footprints.in(x, z, x, z).some((o) => o !== this.p.fp && o.info.kind !== 'roof' && (o.info.owner === 'place' || o.info.roofY > this.p.roofY - 0.05 && (o.info.roofY > this.p.roofY + 0.05 || o.info.id < me.id)) && inside(x, z, o.ring));
  }
  free(b: Box, ignore?: Box): boolean {
    if (this.taken.some((t) => t !== ignore && overlap(b, t, ITEM_GAP))) return false;
    if (this.clearance(b) < EDGE_CLEARANCE) return false;
    if (this.clutter.some(({ t: [a, c, d], around }) => overlap(b, around, ITEM_GAP) && (boxToLine(b, a, c) < ITEM_GAP || boxToLine(b, c, d) < ITEM_GAP || boxToLine(b, d, a) < ITEM_GAP || inside((b.u0 + b.u1) / 2, (b.w0 + b.w1) / 2, [a, c, d])))) return false;
    for (const u of [b.u0, (b.u0 + b.u1) / 2, b.u1]) for (const w of [b.w0, (b.w0 + b.w1) / 2, b.w1]) { const [x, z] = this.world(u, w); if (this.buried(x, z)) return false; }
    return true;
  }
  /** The free spot closest to a wish. */
  seek(hu: number, hw: number, wish: P2): P2 | null {
    const m = EDGE_CLEARANCE, b = this.box, nu = Math.floor((b.u1 - b.u0 - 2 * (hu + m)) / 0.8), nw = Math.floor((b.w1 - b.w0 - 2 * (hw + m)) / 0.8); if (nu < 0 || nw < 0) return null;
    const spots: (readonly [d: number, u: number, w: number])[] = [], mu = (b.u0 + b.u1) / 2, mw = (b.w0 + b.w1) / 2;
    for (let i = 0; i <= nu; i++) for (let k = 0; k <= nw; k++) { const u = mu + (i - nu / 2) * 0.8, w = mw + (k - nw / 2) * 0.8; spots.push([Math.hypot(u - wish[0], w - wish[1]), u, w]); }
    spots.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
    for (const [, u, w] of spots) if (this.free(boxAt(u, w, hu, hw))) return [u, w];
    return null;
  }
}

/** Parts of an ordinary roof that new items may touch or enclose. */
interface Kit { readonly head: Box | null; readonly tank: Box | null; /** of landmark_craft */ readonly frame: Box | null }
/** Everything roofKit of the city, and the shop roofs of landmark_craft, may put on an ordinary roof. */
function cityKit(r: Roof): Kit {
  const { p, span } = r, info = p.fp.info; let head: Box | null = null, tank: Box | null = null, frame: Box | null = null;
  // landmark_craft, on shop streets: a frame with a duct in the middle and a tank on the way from the first corner to the middle.
  if (SHOP_STREETS.some(([x0, x1, z0, z1]) => r.f.x > x0 && r.f.x < x1 && r.f.z > z0 && r.f.z < z1)) {
    r.taken.push(frame = boxAt(0, 0, 1.5, 1.5));
    for (const c of [info.ring[0], info.ring[info.ring.length - 1]]) { const q = r.local(c[0], c[1]); r.taken.push(boxAt(q[0] * 0.58, q[1] * 0.58, 0.95, 0.95)); }
  }
  if (!r.furnished) return { head, tank, frame };
  const s = Math.min(3, span * 0.32);
  if (p.levels >= 3 && span > 6) r.taken.push(head = boxAt(-span * 0.16, 0, s / 2 + 0.1, s * 0.55 + 0.1));
  if (p.levels >= 2) { const R = Math.min(0.95, span * 0.11) * 1.025; r.taken.push(tank = boxAt(span * 0.2, -span * 0.12, R, R)); }
  const n = 2 + Math.floor(seeded('roof ac ' + info.id)() * 4); r.taken.push({ u0: -span * 0.25 - 0.05, u1: -span * 0.25 + (n - 1) * 1.05 + 1.2, w0: span * 0.2 - 0.05, w1: span * 0.2 + 0.5 });
  r.taken.push(boxAt(span * 0.28, span * 0.15, 0.55, 0.08));
  return { head, tank, frame };
}

/** What campusTop of the city builds on a flat university roof, as triangles seen from above. */
function campusKit(r: Roof, keep: KeepOut): void {
  const b = new Builder([0, 0, 0], false), props: Out['props'] = {}, floor = r.p.roofY + 0.05;
  campusTop(r.p, { b, props, near: true, rich: false, fonts: new Map(), sheet: null as unknown as Out['sheet'] });
  for (const { position: v, index } of b.finish().parts) for (let i = 0; i < index.length; i += 3) {
    const k = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]; if (Math.max(...k.map((q) => v[q + 1])) < floor) continue;
    const [a, c, d] = k.map((q) => r.local(v[q], v[q + 2])); r.clutter.push({ t: [a, c, d], around: { u0: Math.min(a[0], c[0], d[0]), u1: Math.max(a[0], c[0], d[0]), w0: Math.min(a[1], c[1], d[1]), w1: Math.max(a[1], c[1], d[1]) } });
  }
  for (const list of Object.values(props)) for (const [x, , z] of list) { const [u, w] = r.local(x, z); r.taken.push({ u0: u - 0.1, u1: u + 1.2, w0: w - 0.1, w1: w + 0.6 }); }
  const { minX, maxX, minZ, maxZ } = r.p.fp;
  for (const [x, z, R] of keep.spots) if (x > minX && x < maxX && z > minZ && z < maxZ) { const [u, w] = r.local(x, z); r.taken.push(boxAt(u, w, R, R)); }
}

export function planSkyline(ix: CityIndex, keep: KeepOut): SkylineLayout {
  const items: RoofItem[] = [], roofs: RoofInfo[] = [], dressed = new Set(keep.dressed);
  for (const fp of ix.byId.values()) {
    const { info } = fp; if (!candidate(fp)) continue;
    const p = planBuilding(ix, fp), height = p.roofY - p.streetY; if (height < MIN_HEIGHT || p.roofY - info.topGroundY < MIN_RISE) continue;
    // Halls with slates, battlements or a vault keep their own outline against the sky.
    if (p.campus && (p.campus.annex || p.campus.idiom === 'gothic' || p.campus.roof !== 'flat' || p.campus.known?.open)) continue;
    // Small houses on university ground, and shops that campus_arch_detail has already covered with solar panels.
    const campus = p.campus !== null; if (!campus && (dressed.has(info.id) || p.style === 'campus' || p.style === 'house' || p.style === 'shed')) continue;
    const r = new Roof(ix, p), q = seeded('skyline ' + info.id), before = items.length;
    const put = (kind: Exclude<RoofKind, 'roof_edge'>, u: number, w: number, tint: number, turned = false, scale: readonly [number, number, number] = [1, 1, 1]): void => {
      const [x, z] = r.world(u, w), { hw, hd } = SIZES[kind], a = hw * scale[0], c = hd * scale[2]; r.taken.push(boxAt(u, w, turned ? c : a, turned ? a : c));
      items.push({ kind, building: info.id, x, y: p.roofY, z, yaw: r.yaw + (turned ? Math.PI / 2 : 0), sx: scale[0], sy: scale[1], sz: scale[2], tint });
    };
    if (campus) campusKit(r, keep); else { const kit = cityKit(r); stairs(r, kit, q, put); tank(r, kit.tank, q, put); }
    if (height >= BEACON_HEIGHT) for (const [u, w] of corners(r, height >= 40 || info.area >= 1500 ? 4 : 2)) put('beacon', u, w, 0xffffff);
    machines(r, campus, q, put);
    if (!campus && !p.rail && !p.eaves) edges(r, items);
    if (items.length > before) roofs.push({ id: info.id, name: info.name, style: p.style, roofY: p.roofY, height, area: info.area, campus });
  }
  return { items, roofs };
}
const candidate = ({ info }: Footprint): boolean => info.owner === 'city' && !PLACE_IDS.has(info.id) && !SKIP_KINDS.has(info.kind) && info.area >= MIN_AREA && info.roofY - info.baseY >= MIN_HEIGHT - 1;

type Put = (kind: Exclude<RoofKind, 'roof_edge'>, u: number, w: number, tint: number, turned?: boolean, scale?: readonly [number, number, number]) => void;
/** Concrete stair house with the lift machine room on top. */
function stairs(r: Roof, { head, frame }: Kit, q: Rand, put: Put): void {
  const { hw, hd } = SIZES.penthouse, large = r.p.style === 'tower' || r.p.fp.info.area >= 350, tint = q.pick(PAINTS);
  for (const k of large ? [[1.45, 1.2, 1.35], [1.2, 1.1, 1.15], [1, 1, 1]] as const : [[1, q.range(0.96, 1.08), 1]] as const) {
    const spot: P2 | null = head ? [(head.u0 + head.u1) / 2, 0] : r.seek(hw * k[0], hd * k[2], [-r.span * 0.16, 0]); if (!spot) continue;
    if (head) {
      // The frame of landmark_craft in the middle of shop roofs already touches the old stair head, so it does not count here.
      const b = boxAt(spot[0], spot[1], hw * k[0], hd * k[2]), rest = r.taken.filter((t) => t !== head && t !== frame);
      if (rest.some((t) => overlap(b, t, 0.05)) || r.clearance(b) < EDGE_CLEARANCE || buriedAt(r, b)) continue;
    }
    put('penthouse', spot[0], spot[1], tint, false, k); return;
  }
}
const buriedAt = (r: Roof, b: Box): boolean => [[b.u0, b.w0], [b.u1, b.w0], [b.u1, b.w1], [b.u0, b.w1], [(b.u0 + b.u1) / 2, (b.w0 + b.w1) / 2]].some(([u, w]) => r.buried(...r.world(u, w)));
/** Stainless steel tank, around the painted one of the city where that one stands. */
function tank(r: Roof, old: Box | null, q: Rand, put: Put): void {
  const { hw, hd } = SIZES.water_tank, tint = q.pick(STEELS);
  if (!old) { const s = r.seek(hw, hd, [r.span * 0.2, -r.span * 0.12]); if (s) put('water_tank', s[0], s[1], tint); return; }
  const u = (old.u0 + old.u1) / 2, w = (old.w0 + old.w1) / 2, b = boxAt(u, w, hw, hd);
  if (r.free(b, old)) put('water_tank', u, w, tint);
}
/** Air handling units and cooling towers, on shops, towers, large houses and large university buildings. */
function machines(r: Roof, campus: boolean, q: Rand, put: Put): void {
  const { area } = r.p.fp.info, busy = campus || r.p.style === 'commercial' || r.p.style === 'tower'; if (!busy && area < 260) return;
  for (let n = area >= 1500 ? 2 : 1; n > 0; n--) {
    const side = q.chance(0.5) ? 1 : -1, wish: P2 = [side * r.span * 0.3, (n === 2 ? 1 : -1) * r.span * 0.25], tint = q.pick(STEELS);
    if (busy && area >= 350) { const { hw, hd } = SIZES.cooling_tower, s = r.seek(hw, hd, [-wish[0], wish[1]]); if (s) put('cooling_tower', s[0], s[1], tint); }
    const { hw, hd } = SIZES.hvac, flat = r.seek(hw, hd, wish), up = flat ? null : r.seek(hd, hw, wish);
    if (flat) put('hvac', flat[0], flat[1], tint); else if (up) put('hvac', up[0], up[1], tint, true);
  }
}
/** Spots for obstacle lights: as far into the corners as the clearance allows, spread over the roof. */
function corners(r: Roof, most: number): P2[] {
  const ring = r.rings[0], n = ring.length, { hw, hd } = SIZES.beacon, spots: P2[] = [], turn = Math.sign(ring.reduce((s, p, i) => { const q = ring[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0));
  for (let i = 0; i < n; i++) {
    const c = ring[i], a = ring[(i + n - 1) % n], b = ring[(i + 1) % n], la = Math.hypot(a[0] - c[0], a[1] - c[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]), pa = [(a[0] - c[0]) / la, (a[1] - c[1]) / la], pb = [(b[0] - c[0]) / lb, (b[1] - c[1]) / lb];
    if ((pb[0] * pa[1] - pb[1] * pa[0]) * turn < 0.3) continue; // straight, or a corner that points inwards
    const d = Math.hypot(pa[0] + pb[0], pa[1] + pb[1]), dir = [(pa[0] + pb[0]) / d, (pa[1] + pb[1]) / d];
    for (let far = 2.4; far < 7.5; far += 0.2) { const u = c[0] + dir[0] * far, w = c[1] + dir[1] * far; if (r.free(boxAt(u, w, hw, hd))) { spots.push([u, w]); break; } }
  }
  if (!spots.length) { const s = r.seek(hw, hd, [r.box.u1, r.box.w1]); return s ? [s] : []; }
  const chosen = [spots.reduce((m, s) => (s[0] + s[1] > m[0] + m[1] ? s : m))], gap = (s: P2): number => Math.min(...chosen.map((c) => Math.hypot(c[0] - s[0], c[1] - s[1])));
  while (chosen.length < most) { const next = spots.reduce((m, s) => (gap(s) > gap(m) ? s : m)); if (gap(next) < 5) break; chosen.push(next); }
  return chosen;
}
/** Waterproof upstand behind the parapet with a guard rail above it, on roofs that the city leaves without a rail. */
function edges(r: Roof, items: RoofItem[]): void {
  const { p } = r;
  for (const w of p.walls) {
    const L = w.f.length - 2 * EDGE_IN; if (L < 2 || w.clear < 0.3) continue;
    const n = Math.ceil(L / EDGE_PIECE), piece = L / n, yaw = Math.atan2(w.f.nx, w.f.nz), mid = (EDGE_IN + EDGE_OUT) / 2;
    for (let i = 0; i < n; i++) {
      const u = EDGE_IN + piece * (i + 0.5), ends = [-0.5, 0, 0.5].flatMap((k) => [EDGE_IN, EDGE_OUT].map((d) => at(w.f, u + piece * k, 0, -d)));
      if (ends.some(([x, , z]) => !inside(x, z, p.fp.ring) || p.fp.holes.some((h) => inside(x, z, h)) || r.buried(x, z))) continue;
      const c = at(w.f, u, 0, -mid); items.push({ kind: 'roof_edge', building: p.fp.info.id, x: c[0], y: p.roofY, z: c[2], yaw, sx: piece, sy: 1, sz: 1, tint: hashString(p.fp.info.id) % 3 ? 0xffffff : 0xe4e2da });
    }
  }
}
