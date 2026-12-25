/** Windows, grilles, air conditioners, pipes: real geometry with depth, shared by houses and shops. */
import { at, Builder, rgb, scaleRgb, shiftFrame, turnFrame } from '../core/geo.ts';
import type { Frame, Lamp, Rand, Rgb, V3 } from '../core/geo.ts';
import { cross, norm, sub } from '../core/geo.ts';
import type { SheetPort, UvRect } from '../signs/sheet.ts';
import type { Placements, ProtoName } from '../props/street.ts';
import { yawOf } from '../../contracts/math.ts';
import type { Fonts } from '../signs/font.ts';

/** Everything a generator writes to. near = full geometry; otherwise the flat version for 160 m and beyond. */
export interface Out { b: Builder; sheet: SheetPort; fonts: Fonts; near: boolean; /** extra clutter and finer parts */ rich: boolean; /** repeated objects of the chunk, drawn as instances */ props: Placements; /** takes the shapes people can bump into or stand on, for steps and columns; absent where nobody can walk */ solids?: { vertices: Float32Array; indices: Uint32Array }[] }
/** Adds a repeated object facing the frame's outward direction. */
export const place = (o: Out, n: ProtoName, p: V3, f: Frame, scale = 1): void => { (o.props[n] ??= []).push([p[0], p[1], p[2], yawOf(f.nx, f.nz), scale, 0]); };
/** Transparent shop and window glass. */ export const CLEAR = 'glassClear';
/** Window glass that shows a traced room. */ export const PANE = 'pane';
/** How far flat windows and shop fronts of the distant version stand in front of the uncut wall, metres. Less would flicker at 250 m. */ export const FLUSH = 0.08;
/** Shared atlas material; tint and glow come from the vertices. */ export const SIGN = 'sign';
export interface Hole { u0: number; u1: number; v0: number; v1: number }
export const lamp = (p: V3, hex: number, intensity: number, range: number, kind: Lamp['kind']): Lamp => ({ x: p[0], y: p[1], z: p[2], colour: rgb(hex), intensity, range, kind });

/** Rounded body through a row of cross-sections along the frame's outward axis. s: [w position, centre height, half width, half height, roundness 2..8]. */
export function loft(b: Builder, m: string, f: Frame, sections: readonly (readonly [number, number, number, number, number])[], sides: number, o: { tint?: Rgb; grime?: number; glow?: number } = {}): void {
  const p = b.part(m), rings = sections.map(([w, y, hw, hh, e]) => Array.from({ length: sides + 1 }, (_, i): V3 => { const a = i / sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = 2 / e; return at(f, Math.sign(c) * Math.abs(c) ** k * hw, y + Math.sign(s) * Math.abs(s) ** k * hh, w); }));
  let total = 0; for (let i = 1; i < sections.length; i++) total += Math.hypot(sections[i][0] - sections[i - 1][0], sections[i][1] - sections[i - 1][1]);
  const girth = Math.max(...sections.map((s) => (s[2] + s[3]) * 4)), chart = b.chart(total || 0.1, girth), ids: number[][] = []; let along = 0;
  rings.forEach((ring, i) => {
    if (i) along += Math.hypot(sections[i][0] - sections[i - 1][0], sections[i][1] - sections[i - 1][1]);
    ids.push(ring.map((v, k) => {
      const du = sub(ring[(k + 1) % sides], ring[(k - 1 + sides) % sides]), dw = sub(rings[Math.min(rings.length - 1, i + 1)][k], rings[Math.max(0, i - 1)][k]); let n = norm(cross(du, dw)); if (!Number.isFinite(n[0])) n = [0, 1, 0];
      const c = at(f, 0, sections[i][1], sections[i][0]), out = sub(v, c); if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
      return b.vertex(p, v, n, k / sides * girth, along, o, chart, along, k / sides * girth, 0, 0.4);
    }));
  });
  for (let i = 1; i < ids.length; i++) for (let k = 0; k < sides; k++) p.index.push(ids[i - 1][k], ids[i][k + 1], ids[i - 1][k + 1], ids[i - 1][k], ids[i][k], ids[i][k + 1]);
  for (const [i, dir] of [[0, -1], [ids.length - 1, 1]] as const) {
    const c = at(f, 0, sections[i][1], sections[i][0]), n: V3 = [f.nx * dir, 0, f.nz * dir], mid = b.vertex(p, c, n, 0, 0, o, chart, 0, 0, 0, 0.4), rim = rings[i].map((v) => b.vertex(p, v, n, 0, 0, o, chart, 0, 0, 0, 0.4));
    for (let k = 0; k < sides; k++) if (dir > 0) p.index.push(mid, rim[k], rim[k + 1]); else p.index.push(mid, rim[k + 1], rim[k]);
  }
}

const HANDBILLS = (['notice', 'flyer', 'price', 'flyer'] as const).flatMap((style, i) => ['임대 문의', '원룸 임대', '배달 됩니다', '직원 모집', '학생 할인', '과외 구함'].map((title, k) => ({ kind: 'poster' as const, style, title: k === 1 && i > 1 ? '포장 환영' : title, colour: ['#c2321f', '#1d5fa8', '#e0a81a', '#2c7a4b', '#7a2a86', '#e0562a'][(i + k) % 6], seed: i * 6 + k })));
/** One of a fixed set of printed bills. A small set can be stored sharp enough to read up close. */
export const handbill = (o: Out, r: Rand): UvRect => o.sheet.add(r.pick(HANDBILLS), 0.42, 0.6, 1.9);
/** Glowing surface without a picture. */
export const glow = (o: Out, colour: Rgb, strength: number): { uv: readonly [number, number, number, number]; tint: Rgb; glow: number; grime: number } => ({ uv: o.sheet.white, tint: colour, glow: strength, grime: 0 });

/** Wall face with openings left out. All pieces share corners, so light cannot leak between them. */
export function wallWithHoles(b: Builder, m: string, f: Frame, u0: number, u1: number, v0: number, v1: number, holes: readonly Hole[], chart: number, chartV0: number, tint: Rgb, streakTop = 0): void {
  const cut = (list: number[], a: number, z: number): number[] => [...new Set([a, z, ...list.filter((x) => x > a + 0.002 && x < z - 0.002)].map((x) => Math.round(x * 1000) / 1000))].sort((x, y) => x - y);
  const us = cut(holes.flatMap((h) => [h.u0, h.u1]), u0, u1), vs = cut(holes.flatMap((h) => [h.v0, h.v1]), v0, v1);
  for (let j = 1; j < vs.length; j++) {
    // A row without openings above or inside it is one strip. It reaches a little over its neighbours, so no crack can open.
    const low = vs[j - 1], high = vs[j], middle = (low + high) / 2; if (us.length > 2 && !holes.some((h) => middle > h.v0 && middle < h.v1 || Math.abs(h.v0 - high) < 0.01)) { const lap = j > 1 ? 0.004 : 0, top = streakTop > 0 && j === vs.length - 1; b.face(m, f, u0, low - lap, u1, high, 0, { tint, chart, cuv: [u0, low - lap - chartV0, u1, low - lap - chartV0, u1, high - chartV0, u0, high - chartV0], streak: top ? [0.1, streakTop] : [0, 0] }); continue; }
    for (let i = 1; i < us.length; i++) {
    const a = us[i - 1], c = us[i], d = vs[j - 1], e = vs[j], mu = (a + c) / 2, mv = (d + e) / 2;
    if (holes.some((h) => mu > h.u0 && mu < h.u1 && mv > h.v0 && mv < h.v1)) continue;
    // Water runs down from every sill and from the top edge.
    const under = holes.some((h) => mu > h.u0 && mu < h.u1 && Math.abs(h.v0 - e) < 0.01), top = streakTop > 0 && j === vs.length - 1;
    b.face(m, f, a, d, c, e, 0, { tint, chart, cuv: [a, d - chartV0, c, d - chartV0, c, e - chartV0, a, e - chartV0], streak: under ? [0.15, 0.85] : top ? [0.1, streakTop] : [0, 0] });
    }
  }
}

export interface WindowLook { recess: number; frame: Rgb; glass: Rgb; panes: number; wall: string; wallTint: Rgb; sill: boolean; lit: boolean; curtain: number; grille?: boolean; sliding?: boolean; card?: Rgb; /** too high above the street for the finest parts */ high?: boolean; /** room number, see rooms.ts; otherwise taken from the place */ room?: readonly [number, number] }
/** Window glass with a traced room behind it. The same window gets the same room at every distance. */
export function pane(o: Out, f: Frame, u0: number, v0: number, u1: number, v1: number, w: number, tint: Rgb, room: readonly [number, number, number, number], grime = 0.2): void {
  o.b.face(PANE, f, u0, v0, u1, v1, w, { tint, grime, uv: room });
}
/** Room number of an opening in the whole parts, place of the opening in the room's front in the fractions; see CityMaterials. */
export function roomOf(f: Frame, h: Hole, number?: readonly [number, number]): [number, number, number, number] {
  const c = at(f, (h.u0 + h.u1) / 2, h.v0, 0), k = number?.[0] ?? Math.abs(Math.round(c[0] * 13 + c[2] * 29 + c[1] * 7)) % 211, j = number?.[1] ?? Math.abs(Math.round(c[0] * 5 - c[2] * 11 + c[1] * 3)) % 61, side = Math.max(0.05, 0.5 - (h.u1 - h.u0) / 5.2), low = Math.max(0.04, Math.min(0.36, 0.36 - (h.v1 - h.v0 - 1.3) * 0.36));
  return [k + side, j + low, k + 1 - side, j + 0.9];
}
export function windowUnit(o: Out, f: Frame, h: Hole, k: WindowLook, r: Rand): void {
  const { b } = o, { u0, u1, v0, v1 } = h, d = k.recess, P = (u: number, v: number, w: number): V3 => at(f, u, v, w), wt = { tint: k.wallTint }, room = roomOf(f, h, k.room);
  if (!o.near) { pane(o, f, u0, v0, u1, v1, FLUSH, k.glass, room, 0.1); return; }
  const t = 0.05, w0 = -d, w1 = -d + 0.055, ft = { tint: k.frame, grime: 0.35 }, M = 'metalPainted', n = Math.max(1, k.panes), pw = (u1 - u0 - 2 * t) / n, L = u0 + t, R = u1 - t, B = v0 + t, T = v1 - t, at01 = (u: number): number => room[0] + (room[2] - room[0]) * (u - u0) / (u1 - u0), up01 = (v: number): number => room[1] + (room[3] - room[1]) * (v - v0) / (v1 - v0), stone = { tint: rgb(0xe2ddd2), grime: 0.6 }; void r;
  b.plain(() => {
    b.quad(k.wall, P(u0, v0, 0), P(u0, v0, -d), P(u0, v1, -d), P(u0, v1, 0), wt); b.quad(k.wall, P(u1, v0, -d), P(u1, v0, 0), P(u1, v1, 0), P(u1, v1, -d), wt);
    b.quad(k.wall, P(u0, v0, 0), P(u1, v0, 0), P(u1, v0, -d), P(u0, v0, -d), { ...wt, grime: 0.8 }); b.quad(k.wall, P(u0, v1, -d), P(u1, v1, -d), P(u1, v1, 0), P(u0, v1, 0), wt);
    // One frame-coloured board with the glass in front of it; the bars get their depth from the detail layer.
    b.face(M, f, u0, v0, u1, v1, w0, ft); for (let i = 0; i < n; i++) { const a = L + i * pw + (i ? 0.022 : 0), c = L + (i + 1) * pw - (i < n - 1 ? 0.022 : 0); pane(o, f, a, B, c, T, w0 + 0.014, k.glass, [at01(a), up01(B), at01(c), up01(T)]); }
    if (k.sill) b.mid(() => b.box('concrete', f, u0 - 0.06, u1 + 0.06, v0 - 0.06, v0, 0, 0.07, stone, 'kblr'));
  });
  // Within reach: depth of the bars, sash rails, sill ends, grille.
  if (!k.high || o.rich) b.fine(() => {
    b.box(M, f, u0, u1, v0, B, w0, w1, ft, 'kblr'); b.box(M, f, u0, u1, T, v1, w0, w1, ft, 'ktlr'); b.box(M, f, u0, L, B, T, w0, w1, ft, 'ktbl'); b.box(M, f, R, u1, B, T, w0, w1, ft, 'ktbr');
    for (let i = 1; i < n; i++) b.box(M, f, L + i * pw - 0.022, L + i * pw + 0.022, B, T, w0, w1 - 0.012, ft, 'ktb');
    if (k.sliding) for (let i = 0; i < n; i++) { const a = L + i * pw, w = w0 + (i % 2 ? 0.022 : 0.034); b.face(M, f, a, B, a + pw, B + 0.035, w, ft); b.face(M, f, a, T - 0.035, a + pw, T, w, ft); }
    if (k.sill) b.box('concrete', f, u0 - 0.06, u1 + 0.06, v0 - 0.06, v0, 0, 0.07, stone, 'kft');
    if (k.grille) { const g = { tint: rgb(0xb8bcbd), grime: 0.5 }; for (let u = u0 + 0.06; u < u1; u += 0.13) { b.face(M, f, u - 0.008, v0 - 0.02, u + 0.008, v1 + 0.02, 0.064, g); b.micro(() => b.box(M, f, u - 0.007, u + 0.007, v0 - 0.02, v1 + 0.02, 0.05, 0.064, g, 'fktb')); } for (const v of [v0 + 0.05, (v0 + v1) / 2, v1 - 0.05]) b.box(M, f, u0 - 0.03, u1 + 0.03, v - 0.01, v + 0.01, 0.062, 0.076, g, 'klr'); }
  });
}

/** Outdoor unit of an air conditioner. Built once per level and drawn as instances. v is the bottom, w the wall side. */
export function acUnit(o: Out, f: Frame, level: 0 | 1 | 2, tall: boolean, bracket: boolean): void {
  const { b } = o, M = 'metalPainted', W = tall ? 0.95 : 0.8, H = tall ? 1.35 : 0.56, D = 0.32, body = { tint: rgb(0xe4e1d8), grime: 0.5, streak: [0.5, 0.15] as const }, dark = { tint: rgb(0x2a2c2d), grime: 0.3 }, front = 0.12 + D, cu = W * (tall ? 0.5 : 0.62), R = tall ? 0.27 : 0.235, n: V3 = [f.nx, 0, f.nz], P = (u: number, v: number, w: number): V3 => at(f, u, v, w);
  b.box(M, f, 0, W, 0, H, 0.12, front, body, 'k');
  b.plain(() => {
    for (const k of tall ? [0.3, 0.72] : [0.5]) {
      const v = H * k; b.disc(M, P(cu, v, front + 0.004), n, R, level === 0 ? 20 : level === 1 ? 10 : 6, dark); if (level === 2) continue;
      for (let a = 0; a < 5; a++) { const s = a / 5 * Math.PI * 2, x = Math.cos(s), y = Math.sin(s); b.quad(M, P(cu + x * 0.03, v + y * 0.03, front + 0.007), P(cu + x * R * 0.85 + y * 0.05, v + y * R * 0.85 - x * 0.05, front + 0.007), P(cu + x * R * 0.85 - y * 0.05, v + y * R * 0.85 + x * 0.05, front + 0.012), P(cu - y * 0.03, v + x * 0.03, front + 0.009), { tint: rgb(0x6d7173) }); }
      if (level) continue;
      for (const q of [0.35, 0.68, 1]) b.tube(M, Array.from({ length: 17 }, (_, i): V3 => { const a = i / 16 * Math.PI * 2; return P(cu + Math.cos(a) * q * R, v + Math.sin(a) * q * R, front + 0.016); }), 0.005, 3, body);
      for (let a = 0; a < 6; a++) { const s = a / 6 * Math.PI, x = Math.cos(s) * R, y = Math.sin(s) * R; b.tube(M, [P(cu - x, v - y, front + 0.018), P(cu + x, v + y, front + 0.018)], 0.005, 3, body); }
    }
    if (!tall && level < 2) for (let i = 0; i < 9; i++) b.face(M, f, 0.03, 0.07 + i * 0.05, 0.16, 0.085 + i * 0.05, front + 0.003, dark);
    if (level === 2) return;
    if (bracket) for (const q of [0.08, W - 0.1]) { b.box(M, f, q, q + 0.035, -0.035, 0, 0, front, { tint: rgb(0x6f5a48), grime: 0.8 }); b.tube(M, [P(q + 0.017, -0.38, 0), P(q + 0.017, -0.03, front - 0.04)], 0.014, 4, { tint: rgb(0x6f5a48), grime: 0.8 }); }
    b.tube('plaster', bracket ? [P(W, 0.14, 0.26), P(W + 0.1, 0.12, 0.2), P(W + 0.13, 0.3, 0.05), P(W + 0.13, 0.75, 0.03)] : [P(W, 0.14, 0.26), P(W + 0.14, 0.1, 0.24), P(W + 0.2, -0.08, 0.1)], 0.024, level ? 4 : 6, { tint: rgb(0xd9d4c6), grime: 0.5 });
  });
}
/** Vertical pipe on a wall with clamps; bends out over ledges are left to the caller. */
export function pipe(o: Out, f: Frame, u: number, v0: number, v1: number, radius: number, colour: Rgb, w = 0.06): void {
  o.b.tube('metalPainted', [at(f, u, v0 + 0.12, w + radius + 0.1), at(f, u, v0 + 0.24, w + radius), at(f, u, v1, w + radius)], radius, o.near ? 6 : 4, { tint: colour, grime: 0.45 });
  if (o.near) o.b.micro(() => { for (let v = v0 + 0.8; v < Math.min(v1, v0 + 7.5); v += 1.5) o.b.box('metalPainted', f, u - radius - 0.012, u + radius + 0.012, v, v + 0.03, 0, w + radius * 2 + 0.008, { tint: rgb(0x8b8d8d), grime: 0.6 }, 'k'); });
}
export function gasMeter(o: Out, f: Frame, u: number, v: number): void {
  const { b } = o, y = { tint: rgb(0xd8b23a), grime: 0.5 }; b.box('metalPainted', f, u, u + 0.24, v, v + 0.3, 0.05, 0.22, { tint: rgb(0xb9bcb8), grime: 0.5 }); b.face(SIGN, f, u + 0.05, v + 0.17, u + 0.19, v + 0.25, 0.223, { uv: o.sheet.add({ kind: 'plate', text: '00482', colour: '#e8e6dc', ink: '#22201c' }, 0.14, 0.08, 1.5) });
  for (const q of [u + 0.05, u + 0.19]) b.tube('metalPainted', [at(f, q, v + 0.3, 0.13), at(f, q, v + 0.45, 0.13), at(f, q, v + 0.52, 0.06), at(f, q, v + 1.3, 0.05)], 0.014, 6, y);
}
export const meterRow = (o: Out, f: Frame, u: number, v: number, n: number): void => { for (let i = 0; i < n; i++) { const c = at(f, u + i * 0.2, v, 0), g: Frame = { ...f, x: c[0], y: c[1], z: c[2] }; o.b.box('metalPainted', g, 0, 0.16, 0, 0.24, 0, 0.12, { tint: rgb(0x9aa09c), grime: 0.5 }, 'k'); o.b.disc('glass', at(g, 0.08, 0.14, 0.123), [f.nx, 0, f.nz], 0.055, 12, { tint: rgb(0xffffff) }); } };
export { shiftFrame, turnFrame };
