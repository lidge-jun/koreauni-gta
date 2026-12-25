/** Main entrance of a campus building: steps, portico or canopy, doors with a lit hall behind them, lanterns and the name on the wall. */
import { at, rgb, scaleRgb } from '../core/geo.ts';
import type { V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import type { CampusPlan, Idiom } from './campus.ts';
import type { BuildingPlan, WallPlan } from './plan.ts';
import { groundAt } from './extras.ts';
import { depthBehind } from '../shops/front.ts';
import { CLEAR, FLUSH, glow, lamp, SIGN } from './parts.ts';
import type { Hole, Out } from './parts.ts';
import { archHead, lantern, nameplate, plaqueWidth, plate, reverse, Solids } from './stonework.ts';

/** Highest riser people walk up without noticing, metres. */
export const RISER = 0.17;
const TREAD = 0.34, STEEP = 0.27;
/** The map ends at an invisible wall this far inside the last height sample (see src/physics/module.ts), and people need room to stand between it and the last step. Metres. */
const MAP_WALL = 2, LANDING = 1.3;
export interface Porch { /** centre along the wall */ u: number; width: number; depth: number; /** level of the platform */ floor: number; /** tops of the steps in front of the platform, from the wall outwards */ steps: readonly number[]; /** depth of a step */ tread: number; door: Hole; /** the wall is hidden up to here */ top: number }

/** Style of an entrance: that of the house, unless the record says something else. */
const porchOf = (c: CampusPlan): Idiom | 'plain' | 'none' => c.known?.porch ?? c.idiom;
/** Metres straight out from the wall, over the stretch from u0 to u1, until the map ends. */
function edgeAhead(ix: CityIndex, w: WallPlan, u0: number, u1: number): number {
  const t = ix.data.terrain, f = w.f, x0 = t.x0 + MAP_WALL, z0 = t.z0 + MAP_WALL, x1 = t.x0 + (t.nx - 1) * t.step - MAP_WALL, z1 = t.z0 + (t.nz - 1) * t.step - MAP_WALL, along = (p: number, n: number, low: number, high: number): number => (n > 1e-6 ? (high - p) / n : n < -1e-6 ? (low - p) / n : Infinity);
  return Math.min(...[u0, u1].map((u) => { const [x, , z] = at(f, u, 0, 0); return Math.min(along(x, f.nx, x0, x1), along(z, f.nz, z0, z1)); }));
}

/** Finds a platform that is level with the entrance floor and steps that end on the ground before the street begins. */
export function planPorch(ix: CityIndex, p: BuildingPlan, c: CampusPlan, w: WallPlan): Porch | null {
  // Round houses are made of short walls that hardly turn; there a porch may cover a little of the next ones.
  const f = w.f, L = f.length, round = L < 4.2 && p.fp.ring.length > 11, full = round ? L + 0.9 : Math.min(porchOf(c) === 'modern' ? 7.6 : porchOf(c) === 'gothic' ? 5.4 : 6.4, L - 1), small = Math.min(full, 4.4); if (full < 3.2 || porchOf(c) === 'none') return null;
  const free = Math.min(w.clear - 0.8, (Number.isFinite(w.street) ? w.street : 14) - 0.35, edgeAhead(ix, w, c.door - full / 2, c.door + full / 2) - LANDING), middleOf = (width: number): number => (round ? L / 2 : Math.max(width / 2 + 0.4, Math.min(L - width / 2 - 0.4, c.door)));
  let best: { width: number; u: number; depth: number; floor: number; steps: number[]; tread: number } | null = null;
  // First with the ground below every step, then with steps that run into a slope at one side, then with steps, and a platform too, that only meet the ground in the middle.
  // lane is the share of the width that has to stay above the ground. On a slope that also falls to one side, the last try keeps only as much of it clear as one person needs, and stays low so that the flight is short.
  for (const [width, buried, reach, level, tread, most, lane] of [[full, 0.01, 1, 1, TREAD, 14, 0.35], [small, 0.01, 1, 1, TREAD, 14, 0.35], [full, 0.6, 1, 1, TREAD, 14, 0.35], [small, 0.6, 1, 1, TREAD, 14, 0.35], [full, 0.6, 0.35, 1, TREAD, 14, 0.35], [small, 2, 0.35, 1, TREAD, 20, 0.35], [small, 2, 0, 1, TREAD, 26, 0.35], [small, 2, 0, 1, STEEP, 26, 0.35], [small, 2, 0, 0.55, STEEP, 30, 0.35], [small, 2, 0, 0.55, STEEP, 18, 0.1]] as const) {
    const u = middleOf(width), half = width / 2 + 0.35, ground = (out: number, share = 1): readonly [number, number] => { const g = [-1, -0.5, 0, 0.5, 1].map((d) => groundAt(ix, f, Math.max(0, Math.min(L, u + d * half * share)), out)); return [Math.min(...g), Math.max(...g)]; };
    for (const lift of lane < 0.2 ? [0.03, 0.12, 0.28, 0.42] : [0.42, 0.28, 0.12, 0.6, 0.8, 1.05, 1.3, 0.03]) for (const depth of lane < 0.2 ? [1.1, 0.6] : [2.6, 2.1, 1.6, 1.1, 0.6]) {
      if (best || depth > free) continue; let high = -Infinity; for (let d = 0.2; d <= depth + 0.01; d += 0.3) high = Math.max(high, ground(d, level)[1]); const floor = Math.max(high + lift, p.streetY + 0.05); if (floor > p.firstY - 2.45) continue;
      const steps: number[] = []; let v = floor, d = depth, done = false;
      for (let i = 0; i < most; i++) { const [lowest] = ground(d + 0.12, reach); if (v - lowest <= RISER + 0.005) { done = true; break; } v -= RISER; d += tread; if (d > free || Math.max(ground(d - tread)[1], ground(d)[1]) > v + buried || Math.max(ground(d - tread, lane)[1], ground(d, lane)[1]) > v + 0.1) break; steps.push(v); }
      if (done) best = { width, u, depth, floor, steps, tread };
    }
  }
  if (!best) { const u = middleOf(small), g = [-0.5, 0, 0.5].map((d) => groundAt(ix, f, Math.max(0, Math.min(L, u + d * small)), 0.4)); best = { width: small, u, depth: Math.max(0.35, Math.min(0.6, free)), floor: Math.max(Math.max(...g) + 0.05, p.streetY), steps: [], tread: TREAD }; }
  const head = Math.min(best.floor + (porchOf(c) === 'modern' ? 2.7 : 2.75), p.firstY - 0.22); if (head - best.floor < 1.95) return null;
  const doorWide = porchOf(c) === 'modern' ? Math.min(4.4, round ? L - 0.7 : Math.max(1.9, best.width - 2.4)) : 2.3, top = best.floor + (porchOf(c) === 'plain' ? 3.3 : porchOf(c) === 'gothic' ? 5.3 : porchOf(c) === 'brick' ? 3.95 : 3.55);
  return { ...best, door: { u0: best.u - doorWide / 2, u1: best.u + doorWide / 2, v0: best.floor, v1: head }, top };
}

export function buildPorch(ix: CityIndex, o: Out, p: BuildingPlan, c: CampusPlan, w: WallPlan, e: Porch): void {
  const { b } = o, f = w.f, solids = new Solids(), a = e.u - e.width / 2 - 0.35, z = e.u + e.width / 2 + 0.35, stone = { tint: rgb(0xe6e1d6), grime: 0.45 }; let low = Infinity; for (let d = 0; d <= e.depth + e.steps.length * e.tread + 0.4; d += 0.5) for (const u of [a, e.u, z]) low = Math.min(low, groundAt(ix, f, Math.max(0, Math.min(f.length, u)), d)); low -= 0.35;
  // Platform and steps, each one reaching down into the ground.
  b.box('graniteDark', f, a, z, low, e.floor - 0.06, 0, e.depth - 0.03, { tint: c.base.tint, grime: 0.6 }, 'kbt'); b.box('stairs', f, a, z, e.floor - 0.06, e.floor, -0.4, e.depth, stone, 'kb'); solids.box(f, a, z, low, e.floor, 0, e.depth);
  e.steps.forEach((v, i) => { const d = e.depth + i * e.tread; b.plain(() => b.box('stairs', f, a, z, Math.max(low, v - RISER - 0.02), v, d - 0.02, d + e.tread, stone, 'kb')); if (o.near) b.fine(() => b.box('graniteDark', f, a, z, v - 0.001, v + 0.004, d + e.tread - 0.07, d + e.tread - 0.03, { tint: rgb(0xb8b4ac) }, 'kblr')); solids.box(f, a, z, low, v, d - 0.02, d + e.tread); });
  const run = e.steps.length * e.tread; if (e.steps.length > 2) {
    for (const [x, y] of [[a - 0.3, a], [z, z + 0.3]]) { b.box('granite', f, x, y, low, e.floor + 0.28, 0, e.depth + run + 0.1, { tint: c.stone, grime: 0.5 }, 'kb'); solids.box(f, x, y, low, e.floor + 0.28, 0, e.depth + run + 0.1); }
    if (o.near) b.mid(() => { const rail = { tint: rgb(0xc9cdce), grime: 0.2 }, y0 = e.floor + 0.88, y1 = e.steps[e.steps.length - 1] + 0.88; for (const u of [a + 0.25, z - 0.25]) { b.tube('metalPainted', [at(f, u, y0 - 0.88, e.depth - 0.25), at(f, u, y0, e.depth - 0.25), at(f, u, y1, e.depth + run - 0.1), at(f, u, y1 - 0.88, e.depth + run - 0.1)], 0.022, 6, rail); } });
  }
  doors(o, p, c, w, e);
  ({ gothic, brick: portico, modern: canopy, plain, none: plain })[porchOf(c)](ix, o, p, c, w, e, solids); solids.addTo(o);
}

/** Double doors set back into the wall, and the hall behind the glass. */
function doors(o: Out, p: BuildingPlan, c: CampusPlan, w: WallPlan, e: Porch): void {
  const { b } = o, f = w.f, h = e.door, d = 0.38, wood = porchOf(c) !== 'modern', M = wood ? 'wood' : 'metalPainted', t = { tint: wood ? rgb(porchOf(c) === 'gothic' ? 0x70503c : 0x85634a) : c.metal, grime: 0.25 }, P = (u: number, v: number, x: number): V3 => at(f, u, v, x), jamb = { tint: c.stone, grime: 0.3 };
  if (!o.near) { b.plain(() => { b.face(M, f, h.u0, h.v0, h.u1, h.v1, FLUSH, t); b.face('glass', f, h.u0 + 0.25, h.v0 + 0.9, h.u1 - 0.25, h.v1 - 0.2, FLUSH + 0.02, { tint: rgb(0xffffff) }); }); return; }
  b.plain(() => {
    b.quad('granite', P(h.u0, h.v0, 0), P(h.u0, h.v0, -d), P(h.u0, h.v1, -d), P(h.u0, h.v1, 0), jamb); b.quad('granite', P(h.u1, h.v0, -d), P(h.u1, h.v0, 0), P(h.u1, h.v1, 0), P(h.u1, h.v1, -d), jamb); b.quad('granite', P(h.u0, h.v1, -d), P(h.u1, h.v1, -d), P(h.u1, h.v1, 0), P(h.u0, h.v1, 0), jamb);
    // Hall: floor, walls, a warm back wall and a strip of light. Closed, so nobody sees through the house.
    const far = -d - Math.max(0.6, Math.min(4, depthBehind([p.fp.ring, ...p.fp.holes], f, h.u0, h.u1) - d - 0.3)), tone = { tint: rgb(0xcfc4b2), grime: 0.2 }; b.quad('plaster', P(h.u0, h.v0, -d), P(h.u0, h.v0, far), P(h.u0, h.v1, far), P(h.u0, h.v1, -d), tone); b.quad('plaster', P(h.u1, h.v0, far), P(h.u1, h.v0, -d), P(h.u1, h.v1, -d), P(h.u1, h.v1, far), tone); b.quad('plaster', P(h.u0, h.v1, far), P(h.u1, h.v1, far), P(h.u1, h.v1, -d), P(h.u0, h.v1, -d), tone); b.quad('stairs', P(h.u0, h.v0 + 0.01, -d), P(h.u1, h.v0 + 0.01, -d), P(h.u1, h.v0 + 0.01, far), P(h.u0, h.v0 + 0.01, far), { tint: rgb(0xcac2b4), grime: 0.2 });
    b.face(SIGN, f, h.u0, h.v0, h.u1, h.v1, far, glow(o, rgb(0xd9c7a8), 0.16)); b.face('wood', f, h.u0 + 0.1, h.v0, h.u1 - 0.1, h.v0 + 1.05, far + 0.35, { tint: rgb(0xa87850) }); b.box(SIGN, f, e.u - 0.5, e.u + 0.5, h.v1 - 0.05, h.v1 - 0.01, far + 0.5, -d - 0.3, glow(o, rgb(0xfff0d2), 0.8), 't');
    // Leaves: a frame, a glass panel, a kick plate.
    const transom = h.v1 - h.v0 > 2.4 ? h.v0 + 2.12 : h.v1, n = Math.max(2, Math.round((h.u1 - h.u0) / 1.1)), one = (h.u1 - h.u0) / n, x = -d, bar = (u0: number, u1: number, v0: number, v1: number, more = 0): void => b.box(M, f, u0, u1, v0, v1, x - 0.03, x + 0.03 + more, t, 'k');
    b.face(CLEAR, f, h.u0, h.v0, h.u1, h.v1, x, { tint: rgb(0xffffff), grime: 0.15 }); for (let i = 0; i <= n; i++) bar(Math.max(h.u0, h.u0 + one * i - 0.06), Math.min(h.u1, h.u0 + one * i + 0.06), h.v0, h.v1, 0.01); bar(h.u0, h.u1, h.v1 - 0.08, h.v1, 0.02); if (transom < h.v1) bar(h.u0, h.u1, transom - (wood ? 0.06 : 0.12), transom + 0.05, 0.03); bar(h.u0, h.u1, h.v0, h.v0 + (wood ? 0.62 : 0.14));
    b.mid(() => { if (wood) for (let i = 0; i < n; i++) { bar(h.u0 + one * i + 0.14, h.u0 + one * (i + 1) - 0.14, h.v0 + 0.14, h.v0 + 0.52, 0.025); bar(h.u0 + one * (i + 0.5) - 0.025, h.u0 + one * (i + 0.5) + 0.025, h.v0 + 0.62, transom - 0.06); bar(h.u0 + one * i, h.u0 + one * (i + 1), h.v0 + 1.3, h.v0 + 1.35); } });
    b.fine(() => { for (let i = 0; i < n; i++) { const u = h.u0 + one * i + (i % 2 ? 0.13 : one - 0.13); b.tube('metalPainted', [P(u, h.v0 + 0.85, x + 0.03), P(u, h.v0 + 0.87, x + 0.09), P(u, h.v0 + 1.38, x + 0.09), P(u, h.v0 + 1.4, x + 0.03)], 0.014, 5, { tint: rgb(wood ? 0xc9a35a : 0xd6d9da) }); } if (!wood) b.box('metalPainted', f, e.u - 0.14, e.u + 0.14, transom + 0.05, transom + 0.13, x + 0.03, x + 0.12, { tint: rgb(0x1f2224) }); });
    if (c.tenants.length) b.fine(() => c.tenants.forEach((name, i) => b.face(SIGN, f, h.u1 + 0.5, h.v0 + 1.5 - i * 0.17, h.u1 + 1.4, h.v0 + 1.65 - i * 0.17, porchOf(c) === 'modern' ? 0.02 : 0.03, { uv: o.sheet.add({ kind: 'plate', text: name, colour: '#e9e6dc', ink: '#2c2a27' }, 0.9, 0.15, 1), tint: [1, 1, 1], glow: 0.05, grime: 0.1 })));
  });
  b.lamps.push(lamp(at(f, e.u, h.v1 - 0.1, 0.4), 0xffd9a8, 14, 7, 'spot'));
}

/** Stone porch with a pointed arch and a gable; the name stands on the beam between them. */
function gothic(ix: CityIndex, o: Out, p: BuildingPlan, c: CampusPlan, w: WallPlan, e: Porch, solids: Solids): void {
  const { b } = o, f = w.f, D = e.depth, W = e.width, F = e.floor, a = e.u - W / 2, z = e.u + W / 2, pier = 1.02, head = F + 3.1, beam = head + 0.86, skin = { tint: c.skin.tint }, stone = { tint: c.stone, grime: 0.35 }, m = c.skin.material, open = D > 1.5, peak = beam + W * 0.27; void ix; void p;
  for (const [x, y] of [[a, a + pier], [z - pier, z]]) { const back = open ? D - pier : 0; b.box(m, f, x, y, F, head, back, D, skin, open ? 'tb' : 'tbk'); if (o.near) { b.plain(() => { b.box('granite', f, x - 0.07, y + 0.07, F, F + 0.5, Math.max(0, back - 0.07), D + 0.07, stone, 'b'); b.box('granite', f, x - 0.06, y + 0.06, F + 1.5, F + 1.64, Math.max(0, back - 0.06), D + 0.06, stone); }); } solids.box(f, x, y, F, beam, back, D); if (open) b.box(m, f, x === a ? a : z - 0.4, x === a ? a + 0.4 : z, F, head, 0, 0.3, skin, 'kbt'); }
  const u0 = a + pier, u1 = z - pier, rise = 1.95; archHead(b, m, f, u0, u1, head, rise, D - 0.05, skin, o.near ? 6 : 3, o.near ? pier - 0.1 : 0);
  if (o.near) { archHead(b, m, reverse({ ...f, x: at(f, u0 + u1, 0, 0)[0], z: at(f, u0 + u1, 0, 0)[2] }), u0, u1, head, rise, -(D - pier + 0.05), skin, 6);
    if (open) for (const x of [a, z - 0.35]) b.box(m, f, x, x + 0.35, head - 0.45, head, 0.3, D - pier, skin, 'kft'); }
  b.box(m, f, a, z, head, beam, 0, D, skin, 'k'); b.plain(() => { b.box('granite', f, a - 0.1, z + 0.1, beam, beam + 0.16, 0, D + 0.1, stone, 'k'); b.box('granite', f, a - 0.05, z + 0.05, head - 0.02, head + 0.1, D - 0.2, D + 0.06, stone, 'k'); });
  // Gable with raised edges over a slate roof that runs back to the wall.
  const y = beam + 0.16; plate(b, m, f, [[a + 0.1, y], [z - 0.1, y], [e.u, peak]], D - 0.06, skin); for (const [q, s] of [[a + 0.1, 1], [z - 0.1, -1]] as const) { const up = (u: number, v: number, x: number): V3 => at(f, u, v, x), corners = [up(q, y, D - 0.1), up(q, y, 0), up(e.u, peak, 0), up(e.u, peak, D - 0.1)] as const; if (s > 0) b.quad('tile', corners[1], corners[0], corners[3], corners[2], { tint: c.slate }); else b.quad('tile', corners[0], corners[1], corners[2], corners[3], { tint: c.slate });
    if (o.near) b.plain(() => { const e0 = [q - s * 0.12, y] as const, e1 = [q + s * 0.14, y] as const, t1 = [e.u, peak - 0.16] as const, t0 = [e.u, peak + 0.16] as const, r = s > 0 ? [e0, e1, t1, t0] : [e1, e0, t0, t1]; plate(b, 'granite', f, r, D + 0.03, stone); b.quad('granite', ...(s > 0 ? [up(...e0, D - 0.25), up(...e0, D + 0.03), up(...t0, D + 0.03), up(...t0, D - 0.25)] : [up(...e0, D + 0.03), up(...e0, D - 0.25), up(...t0, D - 0.25), up(...t0, D + 0.03)]) as [V3, V3, V3, V3], stone); }); }
  if (o.near) b.mid(() => { for (const q of [a + 0.3, z - 0.3]) { const [x, , k] = at(f, q, 0, D - 0.32); b.lathe('granite', x, beam + 0.16, k, [[0.24, 0], [0.24, 0.5], [0.3, 0.52], [0.3, 0.6], [0, 1.35]], 4, stone); } const [x, , k] = at(f, e.u, 0, D - 0.1); b.lathe('granite', x, peak + 0.1, k, [[0.1, 0], [0.16, 0.2], [0.05, 0.3], [0.13, 0.45], [0, 0.75]], 6, stone); });
  if (c.name) nameplate(o, f, c.name, e.u, head + 0.16, plaqueWidth(c.name, 0.58, W - 0.5), 0.58, D, 'stone', 0.05);
  if (o.near) { for (const u of [a + pier / 2, z - pier / 2]) lantern(o, f, u, F + 1.95, D); b.lamps.push(lamp(at(f, e.u, head - 0.4, D * 0.6), 0xffd2a0, 16, 8, 'spot')); if (c.name) b.fine(() => nameplate(o, f, c.name!, z - pier / 2, F + 0.9, pier - 0.2, 0.42, D, 'bronze', 0.03)); }
}
/** A door in the wall with a frame of dressed stone, a thin slab over it and the name above. */
function plain(ix: CityIndex, o: Out, p: BuildingPlan, c: CampusPlan, w: WallPlan, e: Porch, solids: Solids): void {
  const { b } = o, f = w.f, h = e.door, stone = { tint: c.stone, grime: 0.35 }; void ix; void p; void solids;
  b.plain(() => { for (const x of [h.u0 - 0.4, h.u1]) b.box('granite', f, x, x + 0.4, e.floor, h.v1, 0, 0.16, stone, 'kb'); }); b.box('granite', f, h.u0 - 0.5, h.u1 + 0.5, h.v1, h.v1 + 0.22, 0, Math.min(1.1, Math.max(0.3, e.depth)), stone, 'k');
  if (c.name && h.v1 + 0.9 < e.top + 1.2) nameplate(o, f, c.name, e.u, h.v1 + 0.32, plaqueWidth(c.name, 0.42, e.width), 0.42, 0.04, 'stone', 0.05); if (o.near) { for (const u of [h.u0 - 0.75, h.u1 + 0.75]) lantern(o, f, u, e.floor + 1.95, 0); b.lamps.push(lamp(at(f, e.u, h.v1 - 0.2, 0.6), 0xffdfb4, 14, 7, 'spot')); }
}
/** Granite columns under a thick slab that carries the name. */
function portico(ix: CityIndex, o: Out, p: BuildingPlan, c: CampusPlan, w: WallPlan, e: Porch, solids: Solids): void {
  const { b } = o, f = w.f, D = e.depth, W = e.width, F = e.floor, a = e.u - W / 2, z = e.u + W / 2, H = F + 3.05, top = H + 0.82, stone = { tint: c.stone, grime: 0.35 }, open = D > 1.5; void ix; void p;
  for (const [x, y] of [[a + 0.15, a + 0.85], [z - 0.85, z - 0.15]]) { const back = open ? D - 0.85 : 0, front = D - 0.15; b.box('granite', f, x, y, F, H, back, front, stone, open ? 'tb' : 'tbk'); solids.box(f, x, y, F, top, back, front); if (o.near) b.plain(() => { b.box('graniteDark', f, x - 0.06, y + 0.06, F, F + 0.32, Math.max(0, back - 0.06), front + 0.06, { tint: rgb(0xe0dcd4) }, 'b'); for (const v of [F + 1.1, F + 1.9, F + 2.7]) b.mid(() => b.box('graniteDark', f, x - 0.004, y + 0.004, v, v + 0.03, Math.max(0, back - 0.004), front + 0.004, { tint: rgb(0x8f8a82) }, 'tb')); }); }
  b.box('granite', f, a, z, H, top, 0, D + 0.1, stone, 'k'); b.box(c.skin.material, f, a + 0.5, z - 0.5, top, top + 0.12, 0, D - 0.4, { tint: c.skin.tint }, 'kb');
  if (o.near) { b.plain(() => { b.box('metalPainted', f, a - 0.05, z + 0.05, top - 0.08, top + 0.04, 0, D + 0.17, { tint: c.metal }, 'kb'); b.box('metalPainted', f, a - 0.03, z + 0.03, H - 0.02, H + 0.05, 0, D + 0.13, { tint: c.metal }, 'kt'); }); for (const u of [e.u - W * 0.22, e.u, e.u + W * 0.22]) if (open) b.box(SIGN, f, u - 0.12, u + 0.12, H - 0.05, H - 0.02, D * 0.45, D * 0.45 + 0.24, glow(o, rgb(0xffe9c8), 0.9), 'kt'); b.lamps.push(lamp(at(f, e.u, H - 0.15, D * 0.6), 0xffdfb4, 18, 8, 'spot')); }
  if (c.name) nameplate(o, f, c.name, e.u, H + 0.1, plaqueWidth(c.name, 0.6, W - 0.5), 0.6, D + 0.1, 'stone', 0.04); if (o.near && c.name) b.fine(() => nameplate(o, f, c.name!, z - 0.5, F + 1.32, 0.58, 0.32, D - 0.15, 'bronze', 0.03));
}
/** Steel and glass canopy on round posts over a glazed front. */
function canopy(ix: CityIndex, o: Out, p: BuildingPlan, c: CampusPlan, w: WallPlan, e: Porch, solids: Solids): void {
  const { b } = o, f = w.f, D = Math.max(0.9, e.depth), W = e.width, F = e.floor, a = e.u - W / 2, z = e.u + W / 2, H = F + 3.0, steel = { tint: c.metal, grime: 0.2 };
  // Beside the doors the hall is glazed as well.
  if (e.door.u0 - a > 0.8) for (const [x, y] of [[a + 0.15, e.door.u0 - 0.2], [e.door.u1 + 0.2, z - 0.15]]) b.plain(() => { b.face('glass', f, x, F + 0.1, y, e.door.v1, 0.05, { tint: rgb(0xe8f4f6), grime: 0.1 }); if (o.near) { for (const v of [F + 0.1, F + 2.1, e.door.v1]) b.box('metalPainted', f, x, y, v - 0.035, v + 0.035, 0, 0.1, steel, 'k'); for (const u of [x, y]) b.box('metalPainted', f, u - 0.035, u + 0.035, F + 0.1, e.door.v1, 0, 0.1, steel, 'k'); } });
  b.box('metalPainted', f, a, z, H, H + 0.34, D - 0.06, D, steel, ''); for (const x of [a, z - 0.08]) b.box('metalPainted', f, x, x + 0.08, H, H + 0.34, 0, D - 0.06, steel, 'kf');
  if (o.near) { b.plain(() => { for (let i = 1; i < 6; i++) { const u = a + W * i / 6; b.box('metalPainted', f, u - 0.03, u + 0.03, H + 0.06, H + 0.24, 0, D - 0.06, steel, 'kf'); } b.quad(CLEAR, at(f, a, H + 0.27, D - 0.06), at(f, z, H + 0.27, D - 0.06), at(f, z, H + 0.27, 0), at(f, a, H + 0.27, 0), { tint: rgb(0xffffff), grime: 0.5 }); }); b.box('glass', f, a + 0.08, z - 0.08, H + 0.24, H + 0.26, 0, D - 0.06, { tint: rgb(0xb9d2d4), grime: 0.3 }, 'kflr'); }
  else b.box('metalPainted', f, a, z, H + 0.2, H + 0.26, 0, D, { tint: scaleRgb(c.metal, 0.9) }, 'kflr');
  if (e.depth > 1.5) for (const u of [a + 0.45, z - 0.45]) { const [x, , k] = at(f, u, 0, e.depth - 0.35); b.lathe('metalPainted', x, F, k, [[0.11, 0], [0.11, H - F]], o.near ? 12 : 5, { tint: rgb(0xd4d7d8), grime: 0.2 }); solids.box(f, u - 0.1, u + 0.1, F, H, e.depth - 0.45, e.depth - 0.25); }
  if (o.near) { b.mid(() => { for (const u of [a + 0.8, z - 0.8]) b.tube('metalPainted', [at(f, u, H + 0.3, D - 0.15), at(f, u, H + 0.3 + D * 0.6, 0.02)], 0.022, 6, steel); }); for (const u of [e.u - W * 0.25, e.u + W * 0.25]) b.box(SIGN, f, u - 0.35, u + 0.35, H + 0.02, H + 0.06, D * 0.5 - 0.05, D * 0.5 + 0.05, glow(o, rgb(0xf4f6ff), 0.9), 'kt'); b.lamps.push(lamp(at(f, e.u, H - 0.1, D * 0.6), 0xf2f0e8, 18, 8, 'spot')); }
  // The name in large letters above the glass, and once more on a stone beside the steps.
  if (c.name) {
    const h = 0.82, v = Math.min(H + 0.62, p.firstY + 0.25); nameplate(o, f, c.name, e.u, v, plaqueWidth(c.name, h, Math.max(W, 5)), h, 0.34, 'steel', 0.08);
    const u = z + 1.1, x = Math.min(D * 0.6, 1.4), g = groundAt(ix, f, Math.min(f.length, u), x + 0.1); if (u + 0.6 < f.length) { b.box('granite', f, u - 0.55, u + 0.55, g - 0.3, g + 1.75, x, x + 0.26, { tint: c.stone }, 'b'); solids.box(f, u - 0.55, u + 0.55, g - 0.3, g + 1.75, x, x + 0.26); nameplate(o, f, c.name, u, g + 1.02, 0.96, 0.44, x + 0.26, 'steel', 0.02); }
  }
}
