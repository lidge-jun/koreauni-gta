/** Turns one shop record into geometry: glazing, doors, room, awning, signs and the things in front. */
import { at, parseHex, rgb, seeded, shiftFrame } from '../core/geo.ts';
import type { Frame, Rgb, V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import { KERB_HEIGHT } from '../core/data.ts';
import { CLEAR, FLUSH, glow, handbill, lamp, pane, roomOf, SIGN } from '../buildings/parts.ts';
import type { Out } from '../buildings/parts.ts';
import type { BuildingPlan } from '../buildings/plan.ts';
import { wallMaterial } from '../buildings/plan.ts';
import type { ShopRecord, SignSpec, TextLine } from './record.ts';
import { furnish } from './interior.ts';
import { putOutside } from './outside.ts';

export type PlacedShop = ShopRecord & { u0: number };
const hex = (s: string): Rgb => rgb(parseHex(s));

/** Puts shops on the wall in their recorded order. When the map outline is shorter than the surveyed fronts they shrink together. */
export function fitShops(shops: readonly ShopRecord[], f: Frame, length: number): PlacedShop[] {
  const mid = (s: ShopRecord): number => (s.position[0] - f.x) * f.rx + (s.position[1] - f.z) * f.rz;
  const out: PlacedShop[] = [];
  const ground = shops.filter((s) => s.floor === 0).sort((a, b) => mid(a) - mid(b)), sum = ground.reduce((n, s) => n + s.width, 0), k = Math.min(1, (length - 0.12) / sum);
  let edge = 0.06;
  ground.forEach((s, i) => {
    const w = s.width * k, rest = ground.slice(i + 1).reduce((n, q) => n + q.width * k, 0), u0 = Math.max(edge, Math.min(mid(s) - w / 2, length - 0.06 - rest - w)); edge = u0 + w;
    out.push({ ...s, u0, width: w, front: s.front && { ...s.front, bays: s.front.bays.map((b) => ({ ...b, width: b.width * k })) }, signs: s.signs.map((q) => scaleSign(q, k)), awning: s.awning && { ...s.awning, u: s.awning.u * k, width: s.awning.width * k } });
  });
  for (const s of shops) if (s.floor !== 0) { const w = Math.min(s.width, length - 0.1), q = w / s.width; out.push({ ...s, width: w, u0: Math.max(0.05, Math.min(length - w - 0.05, mid(s) - w / 2)), signs: s.signs.map((g) => scaleSign(g, q)) }); }
  return out;
}
const scaleSign = (s: SignSpec, k: number): SignSpec => ({ ...s, u: s.u * k, size: s.type === 'projecting' || s.type === 'vertical' ? s.size : [s.size[0] * k, s.size[1]] });

/** Height of the shop floor: the pavement at the middle of the front plus its step. */
export function shopFloor(ix: CityIndex, s: PlacedShop, f: Frame): number {
  let y = -Infinity; for (const k of [0.15, 0.5, 0.85]) { const [x, , z] = at(f, s.u0 + s.width * k, 0, 0.35); y = Math.max(y, ix.height(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0)); }
  return y + (s.front?.step ?? 0) + 0.01;
}

/** Free depth behind the stretch u0 to u1 of a wall, up to the next wall of the same house, metres. */
export function depthBehind(rings: readonly (readonly (readonly [number, number])[])[], f: Frame, u0: number, u1: number): number {
  let depth = Infinity; const lo = u0 + 0.05, hi = Math.max(lo + 0.01, u1 - 0.05);
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], ua = (ax - f.x) * f.rx + (az - f.z) * f.rz, ub = (bx - f.x) * f.rx + (bz - f.z) * f.rz, da = -((ax - f.x) * f.nx + (az - f.z) * f.nz), db = -((bx - f.x) * f.nx + (bz - f.z) * f.nz);
    if (Math.max(ua, ub) < lo || Math.min(ua, ub) > hi || Math.max(da, db) < 0.3) continue; const span = ub - ua, at01 = (u: number): number => (Math.abs(span) < 1e-6 ? 0 : Math.min(1, Math.max(0, (u - ua) / span))), d0 = da + (db - da) * at01(lo), d1 = da + (db - da) * at01(hi);
    const d = Math.abs(span) < 1e-6 ? Math.min(da, db) : Math.min(d0, d1); if (d > 0.3) depth = Math.min(depth, d);
  }
  return depth;
}

export function buildFront(ix: CityIndex, o: Out, s: PlacedShop, f: Frame, top: number, p: BuildingPlan, key: string): void {
  const { b } = o, F = s.front!, y0 = shopFloor(ix, s, f), g = shiftFrame(f, s.u0, y0, 0), H = top - y0, W = s.width, R = F.recess, r = seeded(`front ${s.id} ${key}`);
  const sm = wallMaterial(F.surround.material), st = { tint: hex(F.surround.colour) }, ft = { tint: hex(F.frame), grime: 0.35 }, M = 'metalPainted', P = (u: number, v: number, w: number): V3 => at(g, u, v, w);
  b.groundY = y0 - F.step;
  if (!o.near) {
    let u = 0; for (const q of F.bays) { if (q.kind === 'wall') b.plain(() => b.face(sm, g, u, 0, u + q.width, H, FLUSH, st)); else if (q.kind === 'shutter') b.plain(() => b.face(M, g, u, 0, u + q.width, H, FLUSH, { tint: rgb(0xb9bcb8) })); else b.plain(() => pane(o, g, u, 0, u + q.width, H, FLUSH, rgb(0xf2ece0), roomOf(g, { u0: u, u1: u + q.width, v0: 0, v1: H }))); u += q.width; }
    awning(o, g, s, false); return;
  }
  b.plain(() => {
  // Step and threshold.
  if (F.step > 0.06) b.box('granite', g, -0.02, W + 0.02, -F.step - 0.35, -0.005, -R - 0.05, 0.34, { tint: rgb(0xd9d4ca), grime: 0.75 }, 'kb'); else b.box('granite', g, 0, W, -0.4, -0.002, -R - 0.05, 0.02, { tint: rgb(0xc9c4ba), grime: 0.8 }, 'kb');
  // Jambs and soffit of the opening.
  b.quad(sm, P(0, 0, 0), P(0, 0, -R), P(0, H, -R), P(0, H, 0), st); b.quad(sm, P(W, 0, -R), P(W, 0, 0), P(W, H, 0), P(W, H, -R), st); b.quad(sm, P(0, H, -R), P(W, H, -R), P(W, H, 0), P(0, H, 0), st);
  let u = 0, roomFrom = -1, roomTo = -1; const rings = [p.fp.ring, ...p.fp.holes], room = (a: number, c: number): number => depthBehind(rings, f, s.u0 + a, s.u0 + c) - R - 0.25;
  const head = F.transom > 0 ? H - F.transom : H - 0.05;
  const pane = (a: number, c: number, v0: number, v1: number, w: number): void => b.face(CLEAR, g, a, v0, c, v1, w, { tint: rgb(0xffffff), grime: 0.3 });
  const bar = (a: number, c: number, v0: number, v1: number, w: number, d = 0.07, skip = 'k'): void => b.box(M, g, a, c, v0, v1, w - d / 2, w + d / 2, ft, skip);
  for (const q of F.bays) {
    const a = u, c = u + q.width, w = -R; u = c;
    if (q.kind === 'wall') { b.box(sm, g, a, c, 0, H, -R - 0.04, 0.03, st, 'ktb'); if (o.rich && q.width > 0.5 && r.chance(0.8)) b.fine(() => flyers(o, g, a + 0.05, c - 0.05, 0.034, r)); continue; }
    if (q.kind === 'shutter') { shutter(o, g, a, c, H, w + 0.02, r); continue; }
    if (q.kind === 'garage') { garage(o, g, a, c, H, r, Math.max(0.6, Math.min(7.5, room(a, c)))); continue; }
    if (q.kind === 'stairs') { stairwell(o, g, a, c, H, q.dir, hex(F.surround.colour), room(a, c)); continue; }
    if (roomFrom < 0) roomFrom = a; roomTo = c;
    if (F.transom > 0) { bar(a, c, head - 0.03, head + 0.03, w); bar(a, c, H - 0.05, H, w); const n = Math.max(1, Math.round(q.width / 1.2)); for (let i = 0; i < n; i++) { pane(a + i * q.width / n, a + (i + 1) * q.width / n, head + 0.03, H - 0.05, w); if (i) bar(a + i * q.width / n - 0.02, a + i * q.width / n + 0.02, head, H, w, 0.05); } } else bar(a, c, head, H, w);
    if (q.kind === 'window') {
      if (q.sill > 0.2) { b.box(sm, g, a, c, 0, q.sill - 0.03, w - 0.05, w + 0.06, st, 'kb'); b.box('granite', g, a, c, q.sill - 0.03, q.sill, w - 0.08, w + 0.1, { tint: rgb(0xdad5ca), grime: 0.6 }, 'kb'); }
      else bar(a, c, 0, q.sill, w);
      const n = q.panes ?? Math.max(1, Math.round(q.width / 1.1)), pw = q.width / n; bar(a, c, q.sill, q.sill + 0.05, w);
      for (let i = 0; i <= n; i++) { const x = a + i * pw, e = q.folding ? 0.045 : 0.026; bar(Math.max(a, x - e), Math.min(c, x + e), q.sill, head, w, 0.07, 'ktb'); }
      for (let i = 0; i < n; i++) { pane(a + i * pw + 0.02, a + (i + 1) * pw - 0.02, q.sill + 0.05, head, w + (q.folding && i % 2 ? 0.02 : 0)); if (o.rich && r.chance(0.45)) b.fine(() => sticker(o, g, a + i * pw + pw * r.range(0.12, 0.45), q.sill + r.range(0.25, 0.9), w + 0.012, r, s)); }
    } else door(o, g, a, c, head, w - (q.recess ?? 0), q.style, ft, r, q.recess ? { material: sm, tint: st.tint, from: w } : null);
  }
  if (roomFrom >= 0 && s.interior) { const depth = Math.min(s.interior.depth, room(roomFrom, roomTo)); furnish(o, shiftFrame(g, 0, 0, -R - 0.06), roomFrom, roomTo, H, depth < s.interior.depth ? { ...s, interior: { ...s.interior, depth: Math.max(0.5, depth), kind: depth < 2.8 ? 'dark' : s.interior.kind } } : s, r); }
  });
  awning(o, g, s, true); putOutside(ix, o, f, s, y0 - F.step, r); void p;
}

function door(o: Out, g: Frame, a: number, c: number, H: number, w: number, style: string, ft: { tint: Rgb; grime: number }, r: ReturnType<typeof seeded>, side: { material: string; tint: Rgb; from: number } | null): void {
  const { b } = o, M = 'metalPainted', P = (u: number, v: number, x: number): V3 => at(g, u, v, x);
  if (side) { const t = { tint: side.tint }; b.quad(side.material, P(a, 0, side.from), P(a, 0, w), P(a, H, w), P(a, H, side.from), t); b.quad(side.material, P(c, 0, w), P(c, 0, side.from), P(c, H, side.from), P(c, H, w), t); b.quad(side.material, P(a, H, w), P(c, H, w), P(c, H, side.from), P(a, H, side.from), t); b.quad('granite', P(a, 0.003, side.from), P(c, 0.003, side.from), P(c, 0.003, w), P(a, 0.003, w), { tint: rgb(0xb8b2a6), grime: 0.8 }); }
  for (const [x, z] of [[a, a + 0.05], [c - 0.05, c]]) b.box(M, g, x, z, 0, H, w - 0.05, w + 0.05, ft, 'ktb'); b.box(M, g, a, c, H - 0.05, H, w - 0.05, w + 0.05, ft, 'kt');
  const dh = Math.min(H - 0.05, 2.25); if (H - 0.05 - dh > 0.12) { b.box(M, g, a, c, dh, dh + 0.05, w - 0.05, w + 0.05, ft, 'k'); b.face(CLEAR, g, a + 0.05, dh + 0.05, c - 0.05, H - 0.05, w); }
  const leaves = style === 'double' || style === 'sliding' && c - a > 1.5 ? 2 : 1, lw = (c - a - 0.1) / leaves;
  for (let i = 0; i < leaves; i++) {
    const x = a + 0.05 + i * lw, z = x + lw, q = w + (style === 'sliding' && i ? -0.03 : 0), S = 0.055;
    if (style === 'steel') { b.box(M, g, x, z, 0.01, dh, q - 0.03, q + 0.03, { tint: rgb(0x7f8a86), grime: 0.5 }, 'kb'); b.box(M, g, x + 0.12, z - 0.12, 0.2, 0.95, q + 0.03, q + 0.036, { tint: rgb(0x747f7b), grime: 0.5 }, 'k'); }
    else {
      b.box(M, g, x, x + S, 0.012, dh, q - 0.02, q + 0.025, ft, 'kb'); b.box(M, g, z - S, z, 0.012, dh, q - 0.02, q + 0.025, ft, 'kb'); b.box(M, g, x + S, z - S, 0.012, 0.13, q - 0.02, q + 0.025, ft, 'kb'); b.box(M, g, x + S, z - S, dh - 0.07, dh, q - 0.02, q + 0.025, ft, 'kt');
      b.face(CLEAR, g, x + S, 0.13, z - S, dh - 0.07, q); b.face(SIGN, g, x + S + 0.05, 1.15, z - S - 0.05, 1.23, q + 0.004, { ...glow(o, rgb(0xdfe6e4), 0.02), uv: o.sheet.white });
    }
    const hx = leaves === 2 ? (i ? x + 0.1 : z - 0.1) : r.chance(0.5) ? z - 0.11 : x + 0.11, steel = { tint: rgb(0xd5d8d8), grime: 0.15 };
    b.fine(() => { b.tube(M, [at(g, hx, 0.85, q + 0.075), at(g, hx, 1.45, q + 0.075)], 0.014, 8, steel, true); for (const v of [0.9, 1.4]) b.tube(M, [at(g, hx, v, q + 0.02), at(g, hx, v, q + 0.075)], 0.008, 6, steel); });
  }
}
function shutter(o: Out, g: Frame, a: number, c: number, H: number, w: number, r: ReturnType<typeof seeded>): void {
  const { b } = o, t = { tint: rgb(r.pick([0xc4c6c2, 0xb2b7b8, 0xd3cfc2, 0x8fa39c])), grime: 0.55 }, M = 'metalPainted';
  for (let v = 0.06; v < H - 0.25; v += 0.085) { const e = Math.min(v + 0.085, H - 0.25), k = v + (e - v) * 0.7; b.quad(M, at(g, a + 0.05, v, w), at(g, c - 0.05, v, w), at(g, c - 0.05, k, w + 0.018), at(g, a + 0.05, k, w + 0.018), { ...t, streak: [0.3, 0.1] }); b.quad(M, at(g, a + 0.05, k, w + 0.018), at(g, c - 0.05, k, w + 0.018), at(g, c - 0.05, e, w), at(g, a + 0.05, e, w), t); }
  b.box(M, g, a, c, H - 0.25, H, w - 0.05, w + 0.09, t, 'k'); b.box(M, g, a, a + 0.05, 0, H, w - 0.02, w + 0.05, t, 'k'); b.box(M, g, c - 0.05, c, 0, H, w - 0.02, w + 0.05, t, 'k'); b.box(M, g, a + 0.05, c - 0.05, 0.005, 0.07, w - 0.01, w + 0.03, { tint: rgb(0x6d6f6c) }, 'k');
  if (o.rich) b.fine(() => flyers(o, g, a + 0.2, c - 0.2, w + 0.022, r));
}
function flyers(o: Out, g: Frame, a: number, c: number, w: number, r: ReturnType<typeof seeded>): void {
  const n = Math.min(6, 1 + Math.floor((c - a) * r.range(1, 2.4)));
  for (let i = 0; i < n; i++) {
    const W = r.pick([0.21, 0.21, 0.3, 0.42]), H = W * 1.41, u = r.range(a, Math.max(a + 0.01, c - W)), v = r.range(0.9, 1.75); if (u + W > c) continue;
    const uv = handbill(o, r), t = r.range(-0.03, 0.03), z = w + i * 0.0015;
    o.b.quad(SIGN, at(g, u, v + t, z), at(g, u + W, v - t, z), at(g, u + W, v + H - t, z + 0.004), at(g, u, v + H + t, z), { uv, glow: 0, grime: 0.35 });
  }
}
function sticker(o: Out, g: Frame, u: number, v: number, w: number, r: ReturnType<typeof seeded>, s: ShopRecord): void {
  const own = r.chance(0.4), W = r.pick([0.32, 0.42]), H = W * 1.41; o.b.face(SIGN, g, u, v, u + W, v + H, w, { uv: own ? o.sheet.add({ kind: 'poster', style: r.pick(['flyer', 'menu', 'notice']), title: s.name.slice(0, 8) || '안내', colour: s.interior?.accent ?? '#b3261e', seed: 3 }, 0.42, 0.6, 1.25) : handbill(o, r), glow: 0.05, grime: 0.1 });
}
export function garage(o: Out, g: Frame, a: number, c: number, H: number, r: ReturnType<typeof seeded>, D = 7.5): void {
  const { b } = o, P = (u: number, v: number, w: number): V3 => at(g, u, v, w), t = { tint: rgb(0xb9b4a9), grime: 0.6 }, e = b.exposed, i = b.inside, deep = Math.min(3.5, D * 0.5); b.exposed = 0.1; b.inside = true;
  b.lamps.push(lamp(P((a + c) / 2, H - 0.3, -deep), 0xf1f4ff, 4, 7, 'interior'));
  b.quad('concrete', P(a, 0, 0), P(a, 0, -D), P(a, H, -D), P(a, H, 0), t); b.quad('concrete', P(c, 0, -D), P(c, 0, 0), P(c, H, 0), P(c, H, -D), t); b.quad('concrete', P(a, H, -D), P(c, H, -D), P(c, H, 0), P(a, H, 0), t); b.quad('concrete', P(a, 0.01, 0), P(c, 0.01, 0), P(c, 0.01, -D), P(a, 0.01, -D), { ...t, tint: rgb(0x8d8981) }); b.face('concrete', g, a, 0, c, H, -D, t);
  for (const [x, z] of [[a + 0.02, a + 0.021], [c - 0.021, c - 0.02]]) void x, z;
  b.box(SIGN, g, (a + c) / 2 - 0.6, (a + c) / 2 + 0.6, H - 0.07, H - 0.02, -deep - 0.1, -deep + 0.05, glow(o, rgb(0xf4f6ff), 0.8), 't'); b.quad('metalPainted', P(a + 0.004, 0.5, 0), P(a + 0.004, 0.5, -D), P(a + 0.004, 0.62, -D), P(a + 0.004, 0.62, 0), { tint: rgb(0xe0b51c) }); b.quad('metalPainted', P(c - 0.004, 0.5, -D), P(c - 0.004, 0.5, 0), P(c - 0.004, 0.62, 0), P(c - 0.004, 0.62, -D), { tint: rgb(0xe0b51c) });
  if (D > 2) for (let k = 0; k < 7; k++) b.box('plaster', g, a + 0.3 + r() * (c - a - 1), a + 0.75 + r() * (c - a - 1) * 0.2 + 0.4, 0.02, r.range(0.3, 1), -D + 0.1 + k * 0.1, -D + 0.5 + k * 0.1, { tint: rgb(r.pick([0xd8d8d2, 0x9d7b52, 0x5a5f62, 0xb99a6b])) }, 'kb');
  b.exposed = e; b.inside = i;
}
function stairwell(o: Out, g: Frame, a: number, c: number, H: number, dir: 'up' | 'down', wall: Rgb, free: number): void {
  const { b } = o, full = dir === 'up' ? 4.4 : 5.2, D = Math.max(0.8, Math.min(full, free)), short = D / full, P = (u: number, v: number, w: number): V3 => at(g, u, v, w), i = b.inside, e = b.exposed; b.inside = true; b.exposed = 0.1; const t = { tint: wall, grime: 0.5 }, s = dir === 'up' ? 1 : -1, n = 13, T = 0.27 * short, land = (dir === 'up' ? 0.6 : 1.3) * short;
  const lo = dir === 'up' ? 0 : -n * 0.18 - 0.1, hi = dir === 'up' ? n * 0.18 + 2.3 : H;
  b.lamps.push(lamp(P((a + c) / 2, H - 0.25, -0.5), 0xfff0d8, 5, 5, 'interior'), lamp(P((a + c) / 2, s > 0 ? H + 1.2 : H - 1, -D * 0.7), 0xfff0d8, 4, 5, 'interior'));
  b.quad('concrete', P(a, lo, 0), P(a, lo, -D), P(a, hi, -D), P(a, hi, 0), t); b.quad('concrete', P(c, lo, -D), P(c, lo, 0), P(c, hi, 0), P(c, hi, -D), t); b.face('concrete', g, a, lo, c, hi, -D, t);
  b.quad('concrete', P(a, H, -short), P(c, H, -short), P(c, H, 0), P(a, H, 0), t); if (s > 0) b.quad('concrete', P(a, hi, -D), P(c, hi, -D), P(c, H, -short), P(a, H, -short), t); else b.quad('concrete', P(a, H, -D), P(c, H, -D), P(c, H, -short), P(a, H, -short), t);
  b.quad('stairs', P(a, 0.004, 0), P(c, 0.004, 0), P(c, 0.004, -land), P(a, 0.004, -land), { grime: 0.6 });
  for (let k = 0; k < n; k++) { const w0 = -land - k * T, w1 = w0 - T, y = s * (k + 1) * 0.18, x = s * k * 0.18; if (s > 0) b.quad('stairs', P(a, x, w0), P(c, x, w0), P(c, y, w0), P(a, y, w0), { grime: 0.7 }); b.quad('stairs', P(a, y, w0), P(c, y, w0), P(c, y, w1), P(a, y, w1), { grime: 0.55 }); b.fine(() => b.box('metalPainted', g, a + 0.02, c - 0.02, y, y + 0.006, w0 - 0.045, w0 - 0.005, { tint: rgb(0xb8a15a) }, 'kblr')); }
  b.tube('metalPainted', [P(a + 0.07, 0.9, -land), P(a + 0.07, 0.9 + s * n * 0.18, -land - n * T)], 0.02, 7, { tint: rgb(0xb9bcbc) });
  b.box(SIGN, g, (a + c) / 2 - 0.1, (a + c) / 2 + 0.1, H - 0.05, H - 0.01, -0.62, -0.38, glow(o, rgb(0xfff1da), 0.95), 't'); b.inside = i; b.exposed = e;
}

function awning(o: Out, g: Frame, s: PlacedShop, near: boolean): void {
  const A = s.awning; if (!A) return; const { b } = o, P = (u: number, v: number, w: number): V3 => at(g, u, v, w), c0 = hex(A.colour), c1 = A.stripe ? hex(A.stripe) : c0, a = A.u - 0.05, z = A.u + A.width + 0.05, y1 = A.y - A.drop, val = 0.2, D = A.depth;
  const n = near ? Math.max(4, Math.round((z - a) / 0.22)) : 1, step = (z - a) / n;
  for (let i = 0; i < n; i++) {
    const u0 = a + i * step, u1 = u0 + step, tint = i % 2 ? c1 : c0, sag = (u: number): number => (near ? Math.abs(Math.sin((u - a) / 1.1 * Math.PI)) * 0.022 : 0), t = { tint, grime: 0.55, streak: [0.5, 0.05] as const };
    b.quad('plaster', P(u0, y1 - sag(u0), D), P(u1, y1 - sag(u1), D), P(u1, A.y, 0.02), P(u0, A.y, 0.02), t); b.quad('plaster', P(u1, y1 - sag(u1) - 0.004, D), P(u0, y1 - sag(u0) - 0.004, D), P(u0, A.y - 0.004, 0.02), P(u1, A.y - 0.004, 0.02), { ...t, grime: 0.3 });
    const e = 0; b.quad('plaster', P(u0, y1 - val - e, D + 0.012), P(u1, y1 - val + e, D + 0.012), P(u1, y1 - sag(u1), D), P(u0, y1 - sag(u0), D), t); if (near) b.quad('plaster', P(u1, y1 - val + e, D + 0.006), P(u0, y1 - val - e, D + 0.006), P(u0, y1 - sag(u0), D - 0.006), P(u1, y1 - sag(u1), D - 0.006), t);
  }
  if (!near) return;
  b.fine(() => { for (const u of [a + 0.06, z - 0.06]) { b.tube('metalPainted', [P(u, A.y - 0.75, 0.03), P(u, y1 - 0.02, D - 0.05)], 0.013, 6, { tint: rgb(0xc9cbc9) }); b.tube('metalPainted', [P(u, A.y - 0.02, 0.03), P(u, y1 - 0.02, D - 0.03)], 0.013, 6, { tint: rgb(0xc9cbc9) }); }
  b.tube('metalPainted', [P(a, y1 - 0.012, D - 0.01), P(z, y1 - 0.012, D - 0.01)], 0.016, 6, { tint: rgb(0xc9cbc9) }); });
  const t = s.signs.find((q) => q.type !== 'window')?.text[0]; if (t && o.rich) b.fine(() => { const w = Math.min(1.6, A.width * 0.5), uv = o.sheet.add({ kind: 'plate', text: t.text, colour: A.colour, ink: '#f3efe6' }, w, 0.15, 1.2); b.quad(SIGN, P((a + z - w) / 2, y1 - val + 0.02, D + 0.028), P((a + z + w) / 2, y1 - val + 0.02, D + 0.028), P((a + z + w) / 2, y1 - 0.03, D + 0.024), P((a + z - w) / 2, y1 - 0.03, D + 0.024), { uv, glow: 0, grime: 0.4 }); });
}

export function buildSigns(ix: CityIndex, o: Out, shops: readonly PlacedShop[], f: Frame): void {
  for (const s of shops) { const base = shopFloor(ix, s, f) - (s.front?.step ?? 0), g = shiftFrame(f, s.u0, base, 0); s.signs.forEach((q, i) => sign(o, g, s, q, i)); }
}
const GLOW: Readonly<Record<SignSpec['lit'], number>> = { face: 0.8, letters: 0.12, spot: 0.18, bulbs: 0.35, none: 0 };
/** Signs on upper floors stand clear of the window bars behind them, metres. */ const PROUD = 0.075;
function sign(o: Out, g: Frame, s: PlacedShop, q: SignSpec, i: number): void {
  const { b } = o, [W, H] = q.size, M = 'metalPainted', E = { tint: hex(q.edge ?? (q.lit === 'face' ? '#8f9294' : q.bg)), grime: 0.45 }, uv = o.sheet.add({ kind: 'sign', sign: q, raised: q.type === 'channel' && o.near, seed: Number(`${s.width.toFixed(1).replace('.', '')}${i}`) }, W, H, Math.min(1.15, Math.sqrt(2.6 / (W * H))) * (q.type === 'channel' && o.near ? 0.45 : 1)), face = { uv, glow: GLOW[q.lit], tint: rgb(0xffffff), grime: 0.15 }, P = (u: number, v: number, w: number): V3 => at(g, u, v, w);
  // The same picture again at reading distance, sharper and a hair in front.
  const sharp = (put: (face: object) => void): void => { if (o.near) b.fine(() => put({ ...face, uv: o.sheet.add({ kind: 'sign', sign: q, raised: q.type === 'channel', seed: Number(`${s.width.toFixed(1).replace('.', '')}${i}`) }, W, H, Math.min(0.75, Math.sqrt(0.5 / (W * H)))) })); };
  const { u, y } = q, d = Math.max(!o.near ? FLUSH + 0.03 : q.type !== 'window' && y > 2.4 ? PROUD : 0.02, q.depth), bright = q.lit === 'face' && o.near, mean = hex(q.bg);
  if (q.type === 'projecting') {
    const w0 = 0.28, w1 = w0 + W, a = u - d / 2, c = u + d / 2;
    b.quad(SIGN, P(a, y, w0), P(a, y, w1), P(a, y + H, w1), P(a, y + H, w0), face); b.quad(SIGN, P(c, y, w1), P(c, y, w0), P(c, y + H, w0), P(c, y + H, w1), face); b.box(M, g, a, c, y, y + H, w0, w1, E, 'lr');
    if (o.near) b.fine(() => { for (const v of [y + 0.12, y + H - 0.12]) b.box(M, g, u - 0.02, u + 0.02, v - 0.02, v + 0.02, 0, w0, { tint: rgb(0x55585a), grime: 0.6 }, 'fk'); for (const [m, n] of [[a, a + 0.018], [c - 0.018, c]]) for (const [v0, v1] of [[y, y + 0.03], [y + H - 0.03, y + H]]) b.box(M, g, m - 0.004, n + 0.004, v0, v1, w0, w1 + 0.004, E); });
    sharp((q2) => { b.quad(SIGN, P(a - 0.004, y, w0), P(a - 0.004, y, w1), P(a - 0.004, y + H, w1), P(a - 0.004, y + H, w0), q2); b.quad(SIGN, P(c + 0.004, y, w1), P(c + 0.004, y, w0), P(c + 0.004, y + H, w0), P(c + 0.004, y + H, w1), q2); });
    if (bright) b.lamps.push(lampOf(P(u, y + H / 2, w1 + 0.1), mean, 5)); return;
  }
  if (q.type === 'window') { const R = o.near ? (s.front?.recess ?? 0.1) - 0.012 : -FLUSH - 0.02; b.quad(SIGN, P(u, y, -R), P(u + W, y, -R), P(u + W, y + H, -R), P(u, y + H, -R), { ...face, glow: q.lit === 'none' ? 0.02 : 0.7 }); sharp((q2) => b.quad(SIGN, P(u, y, -R + 0.004), P(u + W, y, -R + 0.004), P(u + W, y + H, -R + 0.004), P(u, y + H, -R + 0.004), { ...q2, glow: q.lit === 'none' ? 0.02 : 0.7 })); return; }
  if (q.type === 'banner' || q.type === 'poster' || q.type === 'menu') {
    const n = q.type === 'banner' && o.near ? 10 : 1; for (let k = 0; k < n; k++) { const a = k / n, c = (k + 1) / n, z = (t: number): number => d + (n > 1 ? Math.sin(t * 9 + W) * 0.02 : 0); b.quad(SIGN, P(u + W * a, y, z(a)), P(u + W * c, y, z(c)), P(u + W * c, y + H, z(c) * 0.8), P(u + W * a, y + H, z(a) * 0.8), { ...face, uv: [uv[0] + (uv[2] - uv[0]) * a, uv[1], uv[0] + (uv[2] - uv[0]) * c, uv[3]] }); }
    if (n === 1) sharp((q2) => b.quad(SIGN, P(u, y, d + 0.004), P(u + W, y, d + 0.004), P(u + W, y + H, d * 0.8 + 0.004), P(u, y + H, d * 0.8 + 0.004), q2)); return;
  }
  // Box signs and panels with raised letters.
  b.box(M, g, u, u + W, y, y + H, 0, d, E, 'fk'); b.quad(SIGN, P(u, y, d), P(u + W, y, d), P(u + W, y + H, d), P(u, y + H, d), face);
  if (!o.near) return;
  b.fine(() => { const e = 0.022, z = d + 0.012; for (const [a, c, v0, v1] of [[u, u + W, y, y + e], [u, u + W, y + H - e, y + H], [u, u + e, y + e, y + H - e], [u + W - e, u + W, y + e, y + H - e]]) b.box(M, g, a, c, v0, v1, d - 0.005, z, E, 'k'); });
  if (q.type !== 'channel') sharp((q2) => b.quad(SIGN, P(u, y, d + 0.004), P(u + W, y, d + 0.004), P(u + W, y + H, d + 0.004), P(u, y + H, d + 0.004), q2));
  if (q.type === 'channel') for (const t of q.text) letters(o, shiftFrame(g, u, y, d), t, W, H, q.lit === 'letters' ? 0.95 : q.lit === 'face' ? 0.7 : 0);
  if (q.lit === 'spot') b.fine(() => { for (let k = 0, n = Math.max(1, Math.round(W / 1.3)); k < n; k++) spot(o, g, u + W * (k + 0.5) / n, y + H, d); });
  if (q.lit === 'bulbs') b.fine(() => { const step = 0.14, bulb = (x: number, v: number): void => b.box(SIGN, g, x - 0.024, x + 0.024, v - 0.024, v + 0.024, d, d + 0.045, glow(o, rgb(0xffe3b0), 1), 'k'); for (let x = u + 0.06; x < u + W; x += step) { bulb(x, y + 0.05); bulb(x, y + H - 0.05); } for (let v = y + 0.05 + step; v < y + H - 0.1; v += step) { bulb(u + 0.05, v); bulb(u + W - 0.05, v); } });
  if (q.lit !== 'none') for (let k = 0, n = Math.max(1, Math.round(W / 2.4)); k < n; k++) b.lamps.push(lampOf(P(u + W * (k + 0.5) / n, y + (q.lit === 'spot' ? H * 0.5 : H * 0.3), d + 0.45), q.lit === 'face' ? mean : rgb(0xffe2b8), q.lit === 'face' ? 7 : 4));
}
const lampOf = (p: V3, c: Rgb, i: number): ReturnType<typeof lamp> => ({ ...lamp(p, 0xffffff, i, 6, 'sign'), colour: [c[0] * 0.8 + 0.2, c[1] * 0.8 + 0.18, c[2] * 0.8 + 0.15] });

/** Letters already warned about. One unknown letter must not stop a whole chunk from loading; tests/city checks that every surveyed sign can be written. */
const reported = new Set<string>();
/** Raised letters: flat front, extruded sides. */
export function letters(o: Out, g: Frame, t: TextLine, W: number, H: number, /** 0 for painted letters */ strength: number, depth = 0.07): void {
  const { b } = o, lit = strength > 0, font = o.fonts.get(t.font); if (!font) throw new Error(`sign font ${t.font} is not loaded`);
  const known = (c: string): boolean => [...o.fonts.values()].some((q) => q.has(c)), main = font;
  // An accented letter that no sign font has is written without its accent.
  const chars = [...t.text].map((c) => (known(c) ? c : c.normalize('NFD')[0])).filter((c) => { if (known(c)) return true; if (!reported.has(c)) { reported.add(c); console.warn(`city: no sign font has the letter "${c}" (sign "${t.text}"), so it is left out`); } return false; }), face = (c: string): typeof main => (main.has(c) ? main : [...o.fonts.values()].find((q) => q.has(c)) ?? main); let size = t.size * H * 1.28; const width = chars.reduce((n, c) => n + face(c).glyph(c).advance, 0), room = (t.align === 'left' ? 1 - t.x : 2 * Math.min(t.x, 1 - t.x)) * W * 0.97;
  if (!t.stacked && width * size > room) size = room / width;
  let x = t.stacked ? 0 : t.align === 'left' ? t.x * W : t.x * W - width * size / 2; const col = hex(t.colour), side = { tint: [col[0] * 0.45, col[1] * 0.45, col[2] * 0.45] as Rgb, grime: 0.2 }, w1 = 0.03 + depth, front = lit ? glow(o, col, strength) : { tint: col, grime: 0.15 }, mat = lit ? SIGN : 'metalPainted', n: V3 = [g.nx, 0, g.nz];
  chars.forEach((c, i) => {
    const q = face(c).glyph(c), mid = (q.minY + q.maxY) / 2, v = t.stacked ? H * (1 - t.y) + ((chars.length - 1) / 2 - i) * size * 0.95 - mid * size : H * (1 - t.y) - 0.35 * size, u = t.stacked ? t.x * W - q.advance * size / 2 : x; x += q.advance * size;
    b.plain(() => { const p = b.part(mat), chart = b.chart(size, size), first = p.count, U = (z: readonly [number, number]): V3 => at(g, u + z[0] * size, v + z[1] * size, w1), white = o.sheet.white;
    for (const z of q.points) b.vertex(p, U(z), n, lit ? white[0] : z[0] * size, lit ? white[1] : z[1] * size, front as object, chart, z[0] * size, (z[1] + 0.3) * size, 0, 0); for (const k of q.triangles) p.index.push(first + k); });
    // Outlines run clockwise around solid parts, so sides face away from the letter.
    const sides = (f: () => void): void => (size < 0.28 ? b.micro(f) : b.fine(f)); sides(() => { const chart = b.chart(size, size); for (const l of q.loops) for (let k = 0; k < l.length; k++) { const a = l[k], d = l[(k + 1) % l.length], pa = [u + a[0] * size, v + a[1] * size], pd = [u + d[0] * size, v + d[1] * size]; b.quad('metalPainted', at(g, pd[0], pd[1], 0), at(g, pa[0], pa[1], 0), at(g, pa[0], pa[1], w1), at(g, pd[0], pd[1], w1), { ...side, chart, cuv: [0, 0, 0, 0, 0, 0, 0, 0] }); } });
  });
}
function spot(o: Out, g: Frame, u: number, v: number, w: number): void {
  const { b } = o, t = { tint: rgb(0xdad9d3), grime: 0.4 }; b.tube('metalPainted', [at(g, u, v + 0.05, 0), at(g, u, v + 0.32, w + 0.25), at(g, u, v + 0.3, w + 0.55)], 0.011, 6, t); b.box('metalPainted', g, u - 0.1, u + 0.1, v + 0.24, v + 0.31, w + 0.5, w + 0.62, t); b.box(SIGN, g, u - 0.085, u + 0.085, v + 0.232, v + 0.24, w + 0.51, w + 0.61, glow(o, rgb(0xfff0d2), 1), 'kt');
}
