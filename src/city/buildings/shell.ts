import { ShapeUtils, Vector2 } from 'three/webgpu';
import { at, rgb, seeded, shiftFrame, standFrame } from '../core/geo.ts';
import type { V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import type { BuildingPlan, UpperPlan, WallPlan } from './plan.ts';
import { FLUSH, gasMeter, glow, lamp, meterRow, pane, pipe, place, roomOf, SIGN, wallWithHoles, windowUnit } from './parts.ts';
import type { Hole, Out } from './parts.ts';
import { balcony, belongings, cellarWindows, clearOfGround, dish, eaves, footing, groundAt, kitchenDuct, roofBoard, roofRail } from './extras.ts';
import type { Span } from './extras.ts';
import { campusWall } from './facades.ts';
import { campusTop, roofOf } from './rooftop.ts';
import { drawRoof } from './pitched.ts';
import { buildFront, buildSigns, depthBehind, fitShops, garage, shopFloor } from '../shops/front.ts';

const roofTriangles = (ring: readonly (readonly [number, number])[], holes: readonly (readonly (readonly [number, number])[])[], y: number): { points: V3[]; triangles: number[] } => {
  const outer = ring.map(([x, z]) => new Vector2(x, z)), inner = holes.map((h) => h.map(([x, z]) => new Vector2(x, z))), points = [outer, ...inner].flat().map((p): V3 => [p.x, y, p.y]), triangles: number[] = [];
  for (const [a, b, c] of ShapeUtils.triangulateShape(outer, inner)) { const p = points[a], q = points[b], r = points[c], up = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]); triangles.push(...(up > 0 ? [a, b, c] : [a, c, b])); }
  return { points, triangles };
};
/** Window openings of one floor of one wall. */
function openings(u: UpperPlan, length: number, floorV: number, floorH: number): Hole[] {
  if (u.kind === 'blank' || length < 1.5) return [];
  if (u.kind === 'curtain') return [{ u0: 0.22, u1: length - 0.22, v0: floorV + 0.14, v1: floorV + floorH - 0.12 }];
  if (u.kind === 'ribbon') return [{ u0: Math.min(0.55, length * 0.12), u1: length - Math.min(0.55, length * 0.12), v0: floorV + 0.85, v1: floorV + Math.min(floorH - 0.45, 2.45) }];
  const n = Math.max(1, Math.floor((length - 0.5) / u.pitch)), step = length / n, w = Math.min(u.width, step - 0.6); if (w < 0.45) return [];
  return Array.from({ length: n }, (_, i) => ({ u0: step * (i + 0.5) - w / 2, u1: step * (i + 0.5) + w / 2, v0: floorV + u.sill, v1: floorV + Math.min(u.sill + u.height, floorH - 0.25) }));
}

export function buildBuilding(ix: CityIndex, p: BuildingPlan, o: Out): void {
  if (p.campus?.annex) return;
  const { b } = o, r = p.rand, top = p.roofY + p.parapet;
  const extra = seeded(`extras ${p.fp.info.id}`), main = p.walls.reduce((m, w) => (w.street < m.street ? w : m)), shops = p.walls.some((w) => w.shops.some((s) => s.interior && ['restaurant', 'bar', 'fastfood'].includes(s.interior.kind)));
  p.walls.forEach((w, i) => { if (p.campus) campusWall(ix, p, w, i, o, (h) => entrance(o, p, w, h)); else wall(ix, p, w, i, o); });
  if (shops) { const w = p.walls.filter((q) => q !== main && q.f.length > 3 && q.clear > 0.9 && !q.shops.length).sort((a, c) => c.f.length - a.f.length)[0]; if (w) kitchenDuct(o, p, w, w.f.length * extra.range(0.2, 0.8)); }
  if (p.style === 'commercial' && p.levels >= 3 && main.f.length > 6 && extra.chance(0.3)) roofBoard(o, main, top, extra);
  // Roof slab, parapet inside, coping.
  const { points, triangles } = roofTriangles(p.fp.ring, p.fp.holes, p.roofY); b.groundY = p.roofY; b.polygon('roof', points, triangles, [0, 1, 0], { tint: p.roof, grime: 0.5 });
  for (const w of p.walls) {
    b.box('concrete', w.f, 0, w.f.length, p.roofY, top, -0.17, 0, { tint: rgb(0xd2cdc2) }, 'fbrl' + (o.near ? 't' : ''));
    if (o.near) b.box('concrete', w.f, -0.03, w.f.length + 0.03, top, top + 0.05, -0.21, 0.04, { tint: p.trim, grime: 0.7 }, 'lr');
    if (p.eaves) eaves(o, w, p.roofY - 0.05, p.eaves); if (p.rail) roofRail(o, w, top + 0.05); if (p.style !== 'campus' && w.clear > 1.5 && w.f.length > 4 && extra.chance(0.3)) dish(o, w.f, extra.range(1, w.f.length - 1), p.roofY - extra.range(0.2, 1.4));
  }
  if (p.campus) campusTop(p, o); else roofKit(p, o); b.groundY = -Infinity; void r;
}

function wall(ix: CityIndex, p: BuildingPlan, w: WallPlan, index: number, o: Out): void {
  const { b } = o, f = w.f, L = f.length, r = p.rand, low = Math.min(w.low, p.streetY) - 0.4, top = p.roofY + p.parapet, chart = o.near ? b.chart(L, top - low) : b.chart(L, 1);
  b.groundY = w.low; b.exposed = 1;
  const put = (v0: number, v1: number, holes: readonly Hole[], streak = 0, clad: { material: string; tint: BuildingPlan['tint'] } = p): void => wallWithHoles(b, clad.material, f, 0, L, v0, v1, holes, chart, low, clad.tint, streak), entry = p.base ?? p, doors: Span[] = [];
  const shops = fitShops(w.shops, f, L), ground = shops.filter((s) => s.floor === 0 && s.front), taken = signAreas(ix, shops, f), cool = seeded(`ac ${p.fp.info.id} ${index}`);
  // Entrance level.
  const holes: Hole[] = [];
  for (const s of ground) { const y = shopFloor(ix, s, f); doors.push([s.u0, s.u0 + s.width]); holes.push({ u0: s.u0, u1: s.u0 + s.width, v0: y, v1: Math.min(p.firstY - 0.12, y + s.front!.height) }); }
  // Parking under the house: open bays between pillars, the way in at one end.
  const parked = p.pilotis && !ground.length && w.street < 9 && L > 6, bays: Hole[] = []; if (parked) { const n = Math.max(1, Math.round((L - 2.6) / 5)), W = (L - 2.6) / n, y = groundAt(ix, f, L / 2, 0.3) + 0.04; for (let i = 0; i < n; i++) bays.push({ u0: 2.3 + i * W + 0.2, u1: 2.3 + (i + 1) * W - 0.2, v0: y, v1: p.firstY - 0.35 }); }
  const doorAt = parked ? 0.6 : !ground.length && w.street < 12 && L > 2.4 ? Math.max(0.5, Math.min(L - 1.7, L * (0.25 + 0.5 * p.seed))) : -1;
  if (!ground.length) {
    const windows = p.style === 'shed' ? [] : openings({ ...w.upper, kind: w.upper.kind === 'blank' ? 'blank' : 'punched', height: Math.min(w.upper.height, 1.2), sill: 1.15 }, L, p.streetY, p.firstY - p.streetY);
    const gh = (parked ? [] : windows).filter((h) => doorAt < 0 || h.u1 < doorAt - 0.25 || h.u0 > doorAt + 1.45);
    // The door stands on the ground in front of it, wherever the slope puts that.
    const sill = doorAt < 0 ? 0 : groundAt(ix, f, doorAt + 0.6, 0.4) + 0.12, open = doorAt >= 0 && p.firstY - 0.2 - sill > 1.95; if (open) { holes.push({ u0: doorAt, u1: doorAt + 1.2, v0: sill, v1: Math.min(p.firstY - 0.2, sill + 2.25) }); doors.push([doorAt - 0.1, doorAt + 1.3]); }
    const low2 = w.clear > 0.6 && !parked ? cellarWindows(ix, p, w, (a, c) => !open || c < doorAt - 0.2 || a > doorAt + 1.4) : []; const list = [...clearOfGround(ix, f, gh.filter((h) => h.v1 - h.v0 > 0.4)), ...low2]; holes.push(...list);
    for (const h of list) windowUnit(o, f, h, look(p, w, h, r), r);
    if (open) entrance(o, p, w, holes[0]);
    for (const h of bays) { holes.push(h); doors.push([h.u0 - 0.02, h.u1 + 0.02]); if (o.near) garage(o, shiftFrame(f, 0, h.v0, 0), h.u0, h.u1, h.v1 - h.v0, cool, Math.max(1, Math.min(6.5, depthBehind([p.fp.ring, ...p.fp.holes], f, h.u0, h.u1) - 0.25))); else b.plain(() => b.face('concrete', f, h.u0, h.v0, h.u1, h.v1, FLUSH, { tint: rgb(0x3b3a38), grime: 0.6 })); }
  }
  // Seen from far, the wall is one piece and everything in it is drawn a hand's width in front.
  put(low, p.firstY, o.near ? holes : [], 0, entry); if (p.base) b.plain(() => b.box('concrete', f, -0.02, L + 0.02, p.firstY - 0.07, p.firstY + 0.07, 0, o.near ? 0.06 : FLUSH + 0.02, { tint: p.trim, grime: 0.6 }, 'k'));
  for (const s of ground) buildFront(ix, o, s, f, Math.min(p.firstY - 0.12, shopFloor(ix, s, f) + s.front!.height), p, seedOf(p, index));
  if (p.style !== 'shed') footing(ix, o, p, w, doors); if (!ground.length && (p.style === 'villa' || p.style === 'house')) belongings(ix, o, w, doors, seeded(`things ${p.fp.info.id} ${index}`));
  // Upper floors.
  if (!o.near) put(p.firstY, top, [], 0.3);
  for (let k = 0; k < p.levels - 1; k++) {
    const v = p.firstY + k * p.floorH, hs = openings(w.upper, L, v, p.floorH); if (o.near) put(v, v + p.floorH, hs);
    for (const h of hs) { if (w.upper.kind === 'curtain') curtainWall(o, p, w, h); else windowUnit(o, f, h, look(p, w, h, r), r); }
    if (p.bands) { if (o.near) b.box('concrete', f, -0.02, L + 0.02, v - 0.09, v + 0.09, 0, 0.045, { tint: p.trim, grime: 0.55 }, 'k'); else b.plain(() => b.face('concrete', f, 0, v - 0.09, L, v + 0.09, FLUSH - 0.01, { tint: p.trim, grime: 0.55 })); }
    if (p.balconies !== 'none' && w.clear > 2.2 && w.street < 12 && L > 5 && w.upper.kind === 'punched') { const h = hs[Math.floor(p.seed * hs.length)]; if (h) balcony(o, w, h, v + 0.05, p.balconies === 'solid', p.trim, cool); }
    if (w.upper.kind === 'punched' && w.clear > 1.2) for (const h of hs) {
      if (p.style !== 'campus' && p.style !== 'tower' && cool.chance(w.street < 12 ? 0.22 : 0.4) && h.v0 - v > 0.6) { const u = freeUnitSpot([h.u0 + 0.1, h.u1 - 0.95], h.v0 - 0.72, taken); if (u !== null) place(o, 'acWall', at(f, u, h.v0 - 0.72, 0), f); }
    }
  }
  if (o.near) put(p.roofY, top, [], 0.9);
  if (!o.near) { buildSigns(ix, o, shops, f); return; }
  if (p.style === 'campus') { b.box('granite', f, -0.05, L + 0.05, top - 0.4, top - 0.15, 0, 0.12, { tint: rgb(0xf4f0e6) }, 'k'); }
  // Services: rainwater pipe, gas riser, meters, bundled cables.
  if (w.clear > 0.35 && L > 2.5 && p.style !== 'campus') {
    pipe(o, f, r.chance(0.5) ? 0.12 : L - 0.12, p.walls[index].low, top - 0.25, 0.05, rgb(r.pick([0xb9bdbb, 0x8f8a80, 0xd5d0c2])));
    if (!ground.length && w.street > 3 && r.chance(0.6)) { const u = [L * r.range(0.3, 0.7), 0.35, L - 0.35].find((q) => p.levels > 1 && !doors.some(([a, c]) => q > a - 0.2 && q < c + 0.2)); if (u !== undefined) { b.tube('metalPainted', [at(f, u, p.streetY + 0.5, 0.05), at(f, u, p.roofY - 0.5, 0.05)], 0.018, 6, { tint: rgb(0xd9ae3c), grime: 0.5 }); if (w.street > 12) b.fine(() => gasMeter(o, f, u - 0.05, p.streetY + 1.3)); } }
    if (w.street < 12 && r.chance(0.75)) { const v = p.firstY + r.range(0.1, 0.5), pts: V3[] = []; for (let i = 0; i <= 8; i++) pts.push(at(f, L * i / 8, v + Math.sin(i * 2.1 + p.seed * 9) * 0.05, 0.07)); const cable = (q: number, s: number, n: number): void => b.tube('metalPainted', pts.map((c): V3 => [c[0], c[1] + q, c[2]]), s, n, { tint: rgb(0x1f2021), grime: 0.4 }); b.mid(() => cable(0, 0.02, 3)); b.fine(() => { cable(0.045, 0.012, 4); cable(-0.04, 0.01, 4); }); }
    if (w.street < 12 && !ground.length && L > 4) b.fine(() => meterRow(o, f, Math.min(L - 1.2, 0.4), p.streetY + 1.55, Math.min(4, p.levels)));
  }
  buildSigns(ix, o, shops, f);
}
type Box = readonly [u0: number, u1: number, v0: number, v1: number];
/** Wall areas behind signs and awnings of the shops on this wall. */
export function signAreas(ix: CityIndex, shops: ReturnType<typeof fitShops>, f: WallPlan['f']): Box[] {
  return shops.flatMap((s) => {
    const y = shopFloor(ix, s, f), base = y - (s.front?.step ?? 0), out: Box[] = [];
    for (const q of s.signs) { if (q.type === 'window') continue; const u = s.u0 + q.u, v = base + q.y; out.push(q.type === 'projecting' ? [u - q.depth / 2, u + q.depth / 2, v, v + q.size[1]] : [u, u + q.size[0], v, v + q.size[1]]); }
    if (s.awning) out.push([s.u0 + s.awning.u, s.u0 + s.awning.u + s.awning.width, y + s.awning.y - s.awning.drop - 0.2, y + s.awning.y]);
    return out;
  });
}
/** First start position where a wall unit with its bracket and hose covers no sign; null when there is none. */
export function freeUnitSpot(starts: readonly number[], v: number, taken: readonly Box[]): number | null {
  return starts.find((u) => !taken.some(([a, c, lo, hi]) => u < c + 0.05 && u + 0.95 > a - 0.05 && v - 0.4 < hi && v + 0.75 > lo)) ?? null;
}
const seedOf = (p: BuildingPlan, i: number): string => `${p.fp.info.id} ${i}`;
function look(p: BuildingPlan, w: WallPlan, h: Hole, r: BuildingPlan['rand']): Parameters<typeof windowUnit>[3] {
  const wide = h.u1 - h.u0, ribbon = w.upper.kind === 'ribbon';
  return { recess: w.upper.recess, frame: w.upper.frame, glass: w.upper.glass, panes: ribbon ? Math.max(2, Math.round(wide / 1.15)) : wide > 0.95 ? 2 : 1, wall: (h.v0 < p.firstY - 0.1 && p.base ? p.base : p).material, wallTint: (h.v0 < p.firstY - 0.1 && p.base ? p.base : p).tint, sill: p.style !== 'commercial' || !ribbon, lit: r.chance(p.style === 'commercial' ? 0.55 : 0.4), curtain: r.chance(0.55) ? r.range(0.35, 0.95) : 0, grille: h.v0 < p.firstY && p.style !== 'campus', sliding: !ribbon, high: h.v0 - p.streetY > 7 };
}
function curtainWall(o: Out, p: BuildingPlan, w: WallPlan, h: Hole): void {
  const { b } = o, n = Math.max(2, Math.round((h.u1 - h.u0) / 1.2)), step = (h.u1 - h.u0) / n, band = h.v0 + 0.75, d = -0.05, F = { tint: w.upper.frame, grime: 0.35 };
  if (!o.near) { b.plain(() => { const q = roomOf(w.f, h), m = q[1] + (q[3] - q[1]) * 0.25; pane(o, w.f, h.u0, h.v0, h.u1, band, FLUSH, rgb(0x5f7075), [q[0], q[1], q[2], m], 0.25); pane(o, w.f, h.u0, band, h.u1, h.v1, FLUSH, w.upper.glass, [q[0], m, q[2], q[3]]); }); return; }
  b.face('glass', w.f, h.u0, h.v0, h.u1, band, d, { tint: rgb(0xffffff), grime: 0.25 });
  windowUnit(o, w.f, { ...h, v0: band }, { recess: 0.05, frame: w.upper.frame, glass: w.upper.glass, panes: n, wall: 'metalPainted', wallTint: w.upper.frame, sill: false, lit: p.rand.chance(0.5), curtain: p.rand.chance(0.3) ? 0.4 : 0, high: band - p.streetY > 7 }, p.rand);
  b.plain(() => { for (let i = 0; i <= n; i++) b.box('metalPainted', w.f, h.u0 + i * step - 0.03, h.u0 + i * step + 0.03, h.v0, h.v1, d, 0.045, F, 'ktb'); for (const v of [h.v0, band, h.v1]) b.box('metalPainted', w.f, h.u0, h.u1, v - 0.03, v + 0.03, d, 0.03, F, 'klr'); });
}
function entrance(o: Out, p: BuildingPlan, w: WallPlan, h: Hole): void {
  const { b } = o, f = w.f, d = 0.3, P = (u: number, v: number, x: number): V3 => at(f, u, v, x), skin = p.base ?? p, t = { tint: skin.tint };
  if (!o.near) { b.plain(() => b.face('metalPainted', f, h.u0, h.v0, h.u1, h.v1, FLUSH, { tint: rgb(0x4b5052) })); return; }
  b.quad(skin.material, P(h.u0, h.v0, 0), P(h.u0, h.v0, -d), P(h.u0, h.v1, -d), P(h.u0, h.v1, 0), t); b.quad(skin.material, P(h.u1, h.v0, -d), P(h.u1, h.v0, 0), P(h.u1, h.v1, 0), P(h.u1, h.v1, -d), t); b.quad(skin.material, P(h.u0, h.v1, -d), P(h.u1, h.v1, -d), P(h.u1, h.v1, 0), P(h.u0, h.v1, 0), t);
  b.box('stairs', f, h.u0 - 0.1, h.u1 + 0.1, h.v0 - 0.45, h.v0 + 0.02, -d, 0.32, { tint: rgb(0xe8e4da) }, 'kb');
  const steel = p.seed > 0.5, tint = rgb(steel ? 0x5c6a66 : 0x2e3234), g = { tint, grime: 0.4 };
  if (steel) { b.face('metalPainted', f, h.u0, h.v0, h.u1, h.v1, -d, g); for (const q of [0.3, 1.25]) b.box('metalPainted', f, h.u0 + 0.12, h.u1 - 0.12, h.v0 + q, h.v0 + q + 0.75, -d, -d + 0.02, g, 'k'); }
  else { b.face('glassClear', f, h.u0, h.v0, h.u1, h.v1, -d + 0.02); b.face('plaster', f, h.u0, h.v0, h.u1, h.v1, -d - 1.6, { tint: rgb(0x6d655a) }); const e = -d - 1.6, z = -d + 0.02, hall = { tint: rgb(0x857b6d), grime: 0.4 }; // closed hall, so the door never shows the street behind the house
    b.quad('plaster', P(h.u0, h.v0, z), P(h.u0, h.v0, e), P(h.u0, h.v1, e), P(h.u0, h.v1, z), hall); b.quad('plaster', P(h.u1, h.v0, e), P(h.u1, h.v0, z), P(h.u1, h.v1, z), P(h.u1, h.v1, e), hall); b.quad('plaster', P(h.u0, h.v1, e), P(h.u1, h.v1, e), P(h.u1, h.v1, z), P(h.u0, h.v1, z), hall); b.quad('stairs', P(h.u0, h.v0 + 0.01, z), P(h.u1, h.v0 + 0.01, z), P(h.u1, h.v0 + 0.01, e), P(h.u0, h.v0 + 0.01, e), { grime: 0.6 });
    for (const [a, c] of [[h.u0, h.u0 + 0.07], [h.u1 - 0.07, h.u1]]) b.box('metalPainted', f, a, c, h.v0, h.v1, -d, -d + 0.05, g, 'k'); b.box('metalPainted', f, h.u0, h.u1, h.v1 - 0.08, h.v1, -d, -d + 0.05, g, 'k'); b.box('metalPainted', f, h.u0, h.u1, h.v0, h.v0 + 0.18, -d, -d + 0.05, g, 'k'); }
  b.fine(() => b.box('metalPainted', f, h.u1 - 0.2, h.u1 - 0.16, h.v0 + 0.85, h.v0 + 1.25, -d + 0.05, -d + 0.09, { tint: rgb(0xcfd2d2) }));
  b.box('concrete', f, h.u0 - 0.2, h.u1 + 0.2, h.v1 + 0.08, h.v1 + 0.2, 0, 0.75, { tint: p.trim, grime: 0.7 }, 'k');
  b.box(SIGN, f, (h.u0 + h.u1) / 2 - 0.1, (h.u0 + h.u1) / 2 + 0.1, h.v1 + 0.02, h.v1 + 0.08, 0.2, 0.4, glow(o, rgb(0xffdfae), 0.9), 'kt');
  b.lamps.push(lamp(at(f, (h.u0 + h.u1) / 2, h.v1 - 0.05, 0.3), 0xffd9a8, 9, 5, 'spot'));
}
function roofKit(p: BuildingPlan, o: Out): void {
  const { b } = o, r = p.rand; if (p.style === 'shed') return;
  const ring = p.fp.ring; let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x / ring.length; cz += z / ring.length; }
  const long = p.walls.reduce((m, w) => (w.f.length > m.f.length ? w : m)), f = { ...long.f, x: cx, y: p.roofY, z: cz }, span = Math.sqrt(p.fp.info.area);
  if (!inRing(cx, cz, ring)) return;
  const s = Math.min(3, span * 0.32);
  if (p.levels >= 3 && span > 6) {
    b.box(p.material, f, -s / 2 - span * 0.16, s / 2 - span * 0.16, 0, 2.45, -s * 0.55, s * 0.55, { tint: p.tint, grime: 0.3 }, 'b'); b.box('concrete', f, -s / 2 - span * 0.16 - 0.1, s / 2 - span * 0.16 + 0.1, 2.45, 2.57, -s * 0.55 - 0.1, s * 0.55 + 0.1, { tint: p.trim });
    if (o.near) b.box('metalPainted', f, -span * 0.16 - 0.42, -span * 0.16 + 0.42, 0.1, 2.05, s * 0.55, s * 0.55 + 0.04, { tint: rgb(0x5f7a74), grime: 0.5 }, 'k');
  }
  if (p.levels >= 2 && p.style !== 'campus' && r.chance(0.7)) {
    const [x, , z] = at(f, span * 0.2, 0, -span * 0.12), R = Math.min(0.95, span * 0.11), tank = rgb(r.pick([0xe0b83a, 0x3f7fae, 0xd8d6cc])); b.lathe('metalPainted', x, p.roofY + 0.35, z, [[R, 0], [R, 1.5], [R * 0.6, 1.72], [0.22, 1.8], [0, 1.8]], o.near ? 12 : 6, { tint: tank, grime: 0.45 }); b.mid(() => { for (const v of [0.1, 0.6, 1.1]) b.lathe('metalPainted', x, p.roofY + 0.35 + v, z, [[R, -0.05], [R * 1.025, 0], [R, 0.05]], 12, { tint: tank, grime: 0.5 }); });
    if (o.near) for (const [q, e] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box('concrete', standFrame(x + q * R * 0.6, p.roofY, z + e * R * 0.6, 0), -0.1, 0.1, 0, 0.36, -0.1, 0.1, { tint: rgb(0xb9b4aa) });
  }
  const cool = seeded(`roof ac ${p.fp.info.id}`), n = p.style === 'house' ? 1 : 2 + Math.floor(cool() * 4); for (let i = 0; i < n; i++) place(o, p.style === 'commercial' && cool.chance(0.4) ? 'acTall' : 'acRoof', at(f, -span * 0.25 + i * 1.05, 0.12, span * 0.2), f);
  if (!o.near) return;
  if (r.chance(0.6)) b.mid(() => { const c = at(f, span * 0.28, 0, span * 0.15); b.tube('metalPainted', [c, [c[0], c[1] + 2.6, c[2]]], 0.02, 5, { tint: rgb(0x9fa3a3) }); for (let i = 0; i < 6; i++) { const q = 0.5 - i * 0.055; b.tube('metalPainted', [at(f, span * 0.28 - q, 1.7 + i * 0.14, span * 0.15), at(f, span * 0.28 + q, 1.7 + i * 0.14, span * 0.15)], 0.006, 3, { tint: rgb(0xb5b8b8) }); } });
}
const inRing = (x: number, z: number, r: readonly (readonly [number, number])[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

/** One low block per building for the always-present city. */
export function buildFarBlock(p: BuildingPlan, b: Out['b']): void { if (p.campus?.annex) return;
  const top = p.roofY + p.parapet, m = 'facadeFar', tint = p.material === 'redBrick' ? [p.tint[0] * 0.55, p.tint[1] * 0.3, p.tint[2] * 0.24] as const : [p.tint[0] * 0.75, p.tint[1] * 0.73, p.tint[2] * 0.68] as const;
  for (const w of p.walls) {
    if (w.clear < 0.4) continue; const from = b.part(m).count, low = w.low - 0.5; b.face(m, w.f, 0, low, w.f.length, top, 0, { tint, uv: [0, low - p.streetY, w.f.length, top - p.streetY], grime: 0.2 });
    b.setFacade(m, from, [w.f.length, top - low, p.floorH, p.seed]);
  }
  const { points, triangles } = roofTriangles(p.fp.ring, p.fp.holes, top - 0.3); b.polygon('roof', points, triangles, [0, 1, 0], { tint: p.roof, grime: 0.4 });
  const shape = p.campus && roofOf(p); if (shape) drawRoof(b, shape, top - 0.6, p.campus!.slate, p.roof);
}
