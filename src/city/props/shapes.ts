/** Shapes of street and campus furniture. They join the meshes of their chunk, so none of them costs a draw of its own. */
import { at, rgb, seeded, shiftFrame, standFrame, turnFrame } from '../core/geo.ts';
import type { Frame, Rand, Rgb, V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import { glow, SIGN } from '../buildings/parts.ts';
import type { Out } from '../buildings/parts.ts';
import { plate } from '../buildings/stonework.ts';
import type { SignSpec, TextLine } from '../shops/record.ts';
import { onCampus } from './ground.ts';
import type { Piece, Signal } from './furniture.ts';
import { placeSignal } from './signal_place.ts';

const M = 'metalPainted', CRIMSON = '#8a1538', GOLD = '#c79a3a', DARK = rgb(0x2b2f30), STEEL = rgb(0x9aa1a3);
/** Front is the outward axis of the frame, v = 0 the ground. */
const printed = (o: Out, g: Frame, u0: number, v0: number, u1: number, v1: number, w: number, sign: SignSpec): void => {
  const face = (out: number, scale: number): void => o.b.face(SIGN, g, u0, v0, u1, v1, w + out, { uv: o.sheet.add({ kind: 'sign', sign, seed: 3, raised: false }, u1 - u0, v1 - v0, scale), grime: 0.12 }); face(0, 1); o.b.fine(() => face(0.002, 1.1));
};
const spec = (width: number, height: number, bg: string, text: readonly TextLine[], more: Partial<SignSpec> = {}): SignSpec => ({ type: 'fascia', flag: 'assumed', u: 0, y: 0, size: [width, height], depth: 0.05, bg, lit: 'none', text, ...more });

export function drawPiece(ix: CityIndex, o: Out, p: Piece, y: number): void {
  const g = standFrame(p.x, y, p.z, p.yaw), r = seeded('piece ' + p.kind + p.seed); o.b.groundY = y;
  switch (p.kind) { case 'bench': bench(o, g, r); break; case 'stoneBench': stoneBench(o, g); break; case 'recycle': recycling(o, g); break; case 'rack': rack(o, g, r); break; case 'board': board(ix, o, g); break; case 'totem': totem(ix, o, g); break; }
}
function bench(o: Out, g: Frame, r: Rand): void {
  const { b } = o, wood = { tint: rgb(r.pick([0x9a6b42, 0x87603d, 0xa87a4e])), grime: 0.3 }, iron = { tint: DARK, grime: 0.4 };
  if (!o.near) { b.box('wood', g, -0.85, 0.85, 0.36, 0.44, -0.25, 0.22, wood, 'b'); return; }
  for (let i = 0; i < 4; i++) b.box('wood', g, -0.85, 0.85, 0.415, 0.45, -0.2 + i * 0.112, -0.105 + i * 0.112, wood);
  for (let i = 0; i < 3; i++) { const v = 0.54 + i * 0.115, w = -0.245 - i * 0.03; b.box('wood', g, -0.85, 0.85, v, v + 0.09, w - 0.03, w, wood); }
  for (const u of [-0.62, 0.62]) { b.box(M, g, u - 0.025, u + 0.025, 0, 0.415, 0.16, 0.21, iron, 'b'); b.box(M, g, u - 0.025, u + 0.025, 0, 0.415, -0.24, -0.19, iron, 'b'); b.box(M, g, u - 0.025, u + 0.025, 0.375, 0.415, -0.24, 0.23, iron); b.tube(M, [at(g, u, 0.4, -0.22), at(g, u, 0.62, -0.285), at(g, u, 0.88, -0.35)], 0.022, 5, iron); }
  b.fine(() => { for (const u of [-0.62, 0.62]) { b.tube(M, [at(g, u, 0.6, -0.27), at(g, u, 0.655, -0.05), at(g, u, 0.64, 0.17), at(g, u, 0.4, 0.2)], 0.018, 6, iron); b.box('concrete', g, u - 0.09, u + 0.09, -0.05, 0.02, -0.3, 0.28, { tint: rgb(0xb9b4a8), grime: 0.7 }, 'b'); } });
}
function stoneBench(o: Out, g: Frame): void { const { b } = o, t = { tint: rgb(0xd6d0c4), grime: 0.35 }; b.box('granite', g, -0.85, 0.85, 0.33, 0.44, -0.22, 0.22, t); for (const u of [-0.55, 0.55]) b.box('granite', g, u - 0.15, u + 0.15, -0.06, 0.33, -0.17, 0.17, { tint: rgb(0xbab4a8), grime: 0.6 }, 'tb'); }

const SORTS = [['일반쓰레기', '#4a4f52', 0x54595b], ['플라스틱', '#2d64a8', 0x2d64a8], ['캔·병', '#c8892a', 0xc8892a], ['종이', '#3d7f4b', 0x3d7f4b]] as const;
function recycling(o: Out, g: Frame): void {
  const { b } = o, body = { tint: rgb(0xc9ccca), grime: 0.45 }; if (!o.near) { b.box(M, g, -0.96, 0.96, 0, 1.08, -0.28, 0.28, body, 'b'); return; }
  b.box(M, g, -0.98, 0.98, 1.1, 1.14, -0.32, 0.36, { tint: DARK, grime: 0.3 }); for (const u of [-0.96, 0.96]) b.box(M, g, u - 0.02, u + 0.02, 0, 1.1, -0.28, 0.28, { tint: DARK, grime: 0.4 }, 'b');
  SORTS.forEach(([name, ink, hex], i) => {
    const u = -0.72 + i * 0.48; b.box(M, g, u - 0.21, u + 0.21, 0.05, 0.9, -0.26, 0.26, body, 'b'); b.box(M, g, u - 0.215, u + 0.215, 0.76, 0.93, -0.265, 0.268, { tint: rgb(hex), grime: 0.3 });
    b.fine(() => { b.disc(M, at(g, u, 0.845, 0.27), [g.nx, 0, g.nz], 0.062, 14, { tint: rgb(0x101112), grime: 0 }); b.face(SIGN, g, u - 0.17, 0.5, u + 0.17, 0.62, 0.262, { uv: o.sheet.add({ kind: 'plate', text: name, colour: '#f4f4f0', ink }, 0.34, 0.12, 1.4), grime: 0.2 }); });
  });
}
/** Parked bicycle, 1.7 m long along the frame's outward axis. */
export function bicycle(o: Out, g: Frame, paint: Rgb, r: Rand): void {
  const { b } = o, P = (u: number, v: number, w: number): V3 => at(g, u, v, w), c = { tint: paint, grime: 0.25 }, black = { tint: rgb(0x1b1c1d), grime: 0.4 }, chrome = { tint: rgb(0xc2c6c7), grime: 0.2 }, turn = r.range(-0.35, 0.35), R = 0.33;
  const wheel = (w: number, n: number, sides: number, radius: number, t: typeof black, size: number, steer = 0): void => b.tube(M, Array.from({ length: n + 1 }, (_, i): V3 => { const a = i / n * Math.PI * 2, q = Math.cos(a) * size; return P(Math.sin(steer) * q, R + Math.sin(a) * size, w + Math.cos(steer) * q); }), radius, sides, t);
  wheel(0.54, 14, 3, 0.02, black, R, turn); wheel(-0.52, 14, 3, 0.02, black, R);
  const seat = P(0, 0.8, -0.2), pedal = P(0, 0.29, -0.06), head = P(0, 0.76, 0.36), rear = P(0, R, -0.52), neck = P(0, 0.62, 0.4), front = P(0, R, 0.54); for (const [a, e, q] of [[seat, pedal, 0.016], [pedal, neck, 0.02], [seat, head, 0.017], [seat, rear, 0.01], [pedal, rear, 0.011], [P(0, 0.9, 0.33), front, 0.015]] as const) b.tube(M, [a, e], q, 4, c);
  const bar = (u: number): V3 => P(Math.cos(turn) * u, 0.96, 0.36 - Math.sin(turn) * u); b.tube(M, [bar(-0.29), P(0, 0.93, 0.35), bar(0.29)], 0.012, 4, black); b.box('plaster', g, -0.07, 0.07, 0.84, 0.9, -0.34, -0.08, black);
  if (r.chance(0.55)) { b.box(M, g, -0.16, 0.16, 0.62, 0.84, 0.46, 0.74, { tint: rgb(0x8d9292), grime: 0.4 }, 't'); b.fine(() => b.box(M, g, -0.145, 0.145, 0.66, 0.841, 0.475, 0.725, black, 'b')); }
  b.fine(() => { for (const [w, s] of [[0.54, turn], [-0.52, 0]] as const) { wheel(w, 18, 4, 0.008, chrome, R - 0.028, s); for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, q = Math.cos(a) * (R - 0.03); b.tube(M, [P(0, R, w), P(Math.sin(s) * q, R + Math.sin(a) * (R - 0.03), w + Math.cos(s) * q)], 0.0025, 3, chrome); } } b.disc(M, P(0.03, 0.29, -0.06), [g.rx, 0, g.rz], 0.09, 12, chrome); b.tube(M, [P(-0.1, 0.16, -0.06), P(0.1, 0.42, -0.06)], 0.009, 4, chrome); b.tube(M, [P(0.03, 0.32, -0.1), P(0.16, 0.012, -0.16)], 0.008, 4, chrome); for (const u of [-0.2, 0.2]) b.tube('plaster', [bar(u), bar(u * 1.45)], 0.017, 6, black); b.tube(M, Array.from({ length: 9 }, (_, i): V3 => { const a = 0.5 + i / 8 * 2.4; return P(0, R + Math.sin(a) * (R + 0.035), -0.52 + Math.cos(a) * (R + 0.035)); }), 0.018, 4, c); });
}
const BIKES = [0x2f5f8f, 0xa82e28, 0x23282b, 0xe6e4dc, 0x3f7a55, 0xd0a63a, 0x6a4a78];
function rack(o: Out, g: Frame, r: Rand): void {
  const { b } = o, t = { tint: STEEL, grime: 0.35 }; if (o.near) b.plain(() => b.box('concrete', g, -1.8, 1.8, -0.08, 0.018, -1, 1, { tint: rgb(0xc3beb3), grime: 0.7 }, 'b'));
  for (let i = 0; i < 6; i++) { const u = -1.55 + i * 0.62; b.tube(M, [at(g, u, 0, -0.32), at(g, u, 0.62, -0.32), at(g, u, 0.76, -0.2), at(g, u, 0.76, 0.2), at(g, u, 0.62, 0.32), at(g, u, 0, 0.32)], 0.024, o.near ? 6 : 3, t); }
  if (o.near) for (let i = 0; i < 5; i++) if (r.chance(0.72)) bicycle(o, turnFrame(shiftFrame(g, -1.24 + i * 0.62 + r.range(-0.08, 0.08), 0.018, r.range(-0.1, 0.1)), (r.chance(0.5) ? 0 : Math.PI) + r.range(-0.09, 0.09)), rgb(r.pick(BIKES)), r);
}
/** Names for signs: without the university in front, short enough to read. */
const short = (n: string): string => n.replace(/^고려대학교\s*/, '').replace(/\s*\(.*\)$/, '').slice(0, 11);
/** Named campus buildings by distance. */
function places(ix: CityIndex, x: number, z: number, reach: number): { name: string; x: number; z: number; d: number; id: string }[] {
  const out: { name: string; x: number; z: number; d: number; id: string }[] = [], seen = new Set<string>(); for (const f of ix.footprints.in(x - reach, z - reach, x + reach, z + reach)) { const cx = (f.minX + f.maxX) / 2, cz = (f.minZ + f.maxZ) / 2, d = Math.hypot(cx - x, cz - z); if (f.info.name && f.info.area > 250 && d < reach && onCampus(ix, cx, cz) && !/주차|창고|변전|공사/.test(f.info.name)) out.push({ name: short(f.info.name), x: cx, z: cz, d, id: f.info.id }); }
  return out.sort((a, b) => a.d - b.d).filter((p) => p.name.length > 1 && !seen.has(p.name) && seen.add(p.name));
}
/** Campus plan on a stone foot. The plan shows the real outlines around it, seen from above with the reader's direction up. */
function board(ix: CityIndex, o: Out, g: Frame): void {
  const { b } = o, stone = { tint: rgb(0xcfc8bb), grime: 0.45 }, steel = { tint: rgb(0x4a4f51), grime: 0.25 }, W = 1.9, H = 1.18, V = 0.8;
  b.box('granite', g, -1.08, 1.08, -0.25, 0.3, -0.24, 0.24, stone, 'b'); for (const u of [-0.99, 0.99]) b.box(M, g, u - 0.045, u + 0.045, 0.3, V + H + 0.1, -0.05, 0.05, steel, 'b'); b.box(M, g, -W / 2, W / 2, V, V + H, -0.035, 0.03, steel); if (!o.near) return;
  const near = places(ix, g.x, g.z, 210), list = near.slice(0, 7), text: TextLine[] = [{ text: '캠퍼스 종합안내도', x: 0.04, y: 0.075, size: 0.085, colour: '#ffffff', font: 'black', align: 'left' }, { text: 'CAMPUS MAP', x: 0.72, y: 0.08, size: 0.055, colour: '#f0d9a0', font: 'gothic', align: 'left' }, { text: '현위치 주변', x: 0.72, y: 0.24, size: 0.05, colour: CRIMSON, font: 'black', align: 'left' }, ...list.map((p, i): TextLine => ({ text: i + 1 + '  ' + p.name, x: 0.72, y: 0.34 + i * 0.083, size: 0.044, colour: '#2b2a28', font: 'gothic', align: 'left' }))];
  printed(o, g, -W / 2 + 0.03, V + 0.03, W / 2 - 0.03, V + H - 0.03, 0.032, spec(W, H, '#eef0e4', text, { bands: [{ from: 0, to: 0.15, colour: CRIMSON }, { from: 0.15, to: 0.165, colour: GOLD }] }));
  const mark = (w: number, u: number, v: number, half: number, tint: Rgb): void => b.face(M, g, u - half, v - half, u + half, v + half, w, { tint, grime: 0 });
  b.fine(() => {
    // Centre of the plan on the panel, and metres of panel for one metre of ground.
    const cu = -0.27, cv = V + 0.47, k = 0.0021, on = (x: number, z: number): readonly [number, number] => { const dx = x - g.x, dz = z - g.z; return [cu + (dx * g.rx + dz * g.rz) * k, cv - (dx * g.nx + dz * g.nz) * k]; }, inside = ([u, v]: readonly [number, number]): boolean => u > -W / 2 + 0.05 && u < 0.36 && v > V + 0.05 && v < V + H - 0.23;
    for (const f of ix.footprints.in(g.x - 330, g.z - 330, g.x + 330, g.z + 330)) { if (f.info.area < 150 || !onCampus(ix, ...f.ring[0])) continue; const x0 = f.minX, z0 = f.minZ, x1 = f.maxX, z1 = f.maxZ, q = f.ring.length === 4 ? f.ring : [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const, pts = q.map(([x, z]) => on(x, z)); if (!pts.every(inside)) continue; const n = list.findIndex((p) => p.id === f.info.id); plate(b, M, g, area(pts) > 0 ? pts : [...pts].reverse(), 0.0365, { tint: n >= 0 ? rgb(0xa8324a) : rgb(0xb9a98c), grime: 0 }); }
    mark(0.038, cu, cv, 0.021, rgb(0xffffff)); mark(0.0395, cu, cv, 0.014, rgb(0xd8261c));
  });
}
const area = (p: readonly (readonly [number, number])[]): number => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s; };
/** Slim direction post: the four nearest places and how far they are. */
function totem(ix: CityIndex, o: Out, g: Frame): void {
  const { b } = o; b.box('graniteDark', g, -0.32, 0.32, -0.25, 0.16, -0.14, 0.14, { tint: rgb(0xd0cbc2), grime: 0.5 }, 'b'); b.box(M, g, -0.26, 0.26, 0.16, 2.48, -0.055, 0.055, { tint: rgb(0x33383a), grime: 0.2 }, 'b'); if (!o.near) return;
  const list = places(ix, g.x, g.z, 320).filter((p) => p.d > 18).slice(0, 4), side = (p: { x: number; z: number }): string => { const u = (p.x - g.x) * g.rx + (p.z - g.z) * g.rz, w = -((p.x - g.x) * g.nx + (p.z - g.z) * g.nz); return Math.abs(u) > Math.abs(w) ? (u > 0 ? '오른쪽' : '왼쪽') : w > 0 ? '앞쪽' : '뒤쪽'; };
  const text: TextLine[] = [{ text: '고려대학교', x: 0.1, y: 0.055, size: 0.042, colour: '#ffffff', font: 'serif', align: 'left' }, ...list.flatMap((p, i): TextLine[] => [{ text: p.name, x: 0.1, y: 0.2 + i * 0.13, size: 0.034, colour: '#f4f1ea', font: 'gothic', align: 'left' }, { text: side(p) + ' ' + Math.max(10, Math.round(p.d / 10) * 10) + 'm', x: 0.1, y: 0.243 + i * 0.13, size: 0.024, colour: '#d9b45e', font: 'gothic', align: 'left' }])];
  printed(o, g, -0.25, 0.22, 0.25, 2.45, 0.058, spec(0.5, 2.23, '#33383a', text, { bands: [{ from: 0, to: 0.1, colour: CRIMSON }, { from: 0.1, to: 0.105, colour: GOLD }] }));
}
/** Festival and notice banners on the lanterns, in our own type. */
const BANNERS: readonly (readonly [bg: string, ink: string, lines: readonly [string, string]])[] = [[CRIMSON, '#ffffff', ['자유정의진리', '안암캠퍼스']], [GOLD, '#3a1018', ['가을대동제', '함께해요']], [CRIMSON, '#f0d08a', ['석탑축제', '안암의밤']], ['#f2ece0', CRIMSON, ['학술주간', '열린강연']]];
export function lampBanner(o: Out, g: Frame, seed: number): void {
  const { b } = o, r = seeded('lamp banner ' + seed), pick = Math.floor(seed * BANNERS.length) % BANNERS.length, W = 0.46, H = 1.36, V = 2.28;
  for (const e of [1, -1]) {
    const [bg, ink, lines] = BANNERS[(pick + (e < 0 ? 1 : 0)) % BANNERS.length], u0 = e > 0 ? 0.12 : -0.12 - W, sign = spec(W, H, bg, [{ text: lines[0], x: 0.5, y: 0.42, size: 0.098, colour: ink, font: 'serif', stacked: true }, { text: lines[1], x: 0.5, y: 0.87, size: 0.052, colour: ink, font: 'gothic' }], { bands: [{ from: 0, to: 0.05, colour: bg === CRIMSON ? GOLD : CRIMSON }, { from: 0.95, to: 1, colour: bg === CRIMSON ? GOLD : CRIMSON }] }), uv = o.sheet.add({ kind: 'sign', sign, seed: 1, raised: false }, W, H, 2.4);
    for (const v of [V, V + H]) b.tube(M, [at(g, 0.05 * e, v, 0), at(g, (0.14 + W) * e, v, 0)], 0.011, o.near ? 5 : 3, { tint: DARK, grime: 0.2 });
    // The cloth bellies a little; both sides are printed.
    const n = o.near ? 4 : 1, belly = r.range(-0.05, 0.05), z = (t: number): number => belly * Math.sin(t * Math.PI); for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n, v0 = V + H * t0, v1 = V + H * t1, q0 = uv[1] + (uv[3] - uv[1]) * t0, q1 = uv[1] + (uv[3] - uv[1]) * t1; b.quad(SIGN, at(g, u0, v0, z(t0) + 0.003), at(g, u0 + W, v0, z(t0) + 0.003), at(g, u0 + W, v1, z(t1) + 0.003), at(g, u0, v1, z(t1) + 0.003), { uv: [uv[0], q0, uv[2], q1], grime: 0.1 }); b.quad(SIGN, at(g, u0 + W, v0, z(t0) - 0.003), at(g, u0, v0, z(t0) - 0.003), at(g, u0, v1, z(t1) - 0.003), at(g, u0 + W, v1, z(t1) - 0.003), { uv: [uv[0], q0, uv[2], q1], grime: 0.1 }); }
  }
}
export function drawSignal(o: Out, s: Signal, y: number): void {
  placeSignal(o.props, s, y);
  const { b } = o, g: Frame = { x: s.x, y, z: s.z, nx: s.nx, nz: s.nz, rx: s.nz, rz: -s.nx }, pole = { tint: rgb(0x8b9294), grime: 0.35 }, black = { tint: rgb(0x1a1c1d), grime: 0.2 }, n = o.near ? 10 : 5, tall = s.mast ? 6.2 : 3.5; b.groundY = y;
  b.tube(M, [at(g, 0, -0.1, 0), at(g, 0, tall * 0.5, 0), at(g, 0, tall, 0)], s.mast ? [0.12, 0.1, 0.085] : [0.055, 0.055, 0.05], n, pole, true);
  // Red and green man, one above the other, facing the far pavement. All lenses are dark here: signals.ts lights the ones that shine.
  const stand = (v: number, colour: Rgb): void => { const q = { uv: o.sheet.white, tint: [colour[0] * 0.07, colour[1] * 0.07, colour[2] * 0.07] as Rgb, grime: 0.2 }, w = 0.262; for (const [u0, v0, u1, v1] of [[-0.022, 0.085, 0.022, 0.125], [-0.036, 0, 0.036, 0.078], [-0.034, -0.095, -0.006, 0], [0.006, -0.095, 0.034, 0]]) b.face(SIGN, g, u0, v + v0, u1, v + v1, w, q); };
  b.box(M, g, -0.17, 0.17, 2.35, 3.02, 0.08, 0.255, black); stand(2.86, rgb(0xff3b24)); stand(2.52, rgb(0x35e07c)); b.box(M, g, -0.03, 0.03, 2.62, 2.7, 0, 0.1, pole);
  if (o.near) {
    b.fine(() => { for (const v of [2.69, 3.02]) b.box(M, g, -0.17, 0.17, v, v + 0.015, 0.25, 0.4, black); b.box(M, g, -0.075, 0.075, 1.02, 1.3, 0.05, 0.14, { tint: rgb(0xe3b21e), grime: 0.35 }); b.disc(M, at(g, 0, 1.11, 0.142), [g.nx, 0, g.nz], 0.026, 12, { tint: rgb(0x2a2c2d) }); b.face(SIGN, g, -0.055, 1.17, 0.055, 1.27, 0.142, { uv: o.sheet.add({ kind: 'plate', text: '음향신호기', colour: '#1d5fa8', ink: '#ffffff' }, 0.11, 0.1, 2.2), grime: 0.2 }); });
    // Blue crossing sign for drivers on the shorter poles.
    if (!s.mast) { const f = facing(s, y), w = 0.075; plate(b, M, f, [[-0.3, 3.05], [0.3, 3.05], [0.3, 3.42], [0, 3.68], [-0.3, 3.42]], w, { tint: rgb(0x1c55a8), grime: 0.2 }); plate(b, M, f, [[-0.2, 3.1], [0.2, 3.1], [0, 3.5]], w + 0.004, { tint: rgb(0xf2f3f0), grime: 0.1 }); b.fine(() => { for (const [u0, v0, u1, v1] of [[-0.02, 3.35, 0.02, 3.39], [-0.03, 3.24, 0.03, 3.34], [-0.05, 3.14, -0.015, 3.24], [0.015, 3.14, 0.05, 3.24]]) b.face(M, f, u0, v0, u1, v1, w + 0.007, { tint: rgb(0x17191a), grime: 0 }); }); plate(b, M, { ...f, nx: -f.nx, nz: -f.nz, rx: -f.rx, rz: -f.rz }, [[-0.3, 3.05], [0.3, 3.05], [0.3, 3.42], [0, 3.68], [-0.3, 3.42]], -w + 0.004, { tint: rgb(0x9aa0a2), grime: 0.3 }); }
  }
  if (!s.mast) return;
  // Arm over the lanes with four lamps in a row, as everywhere in Seoul: red, amber, left arrow, green.
  const f = facing(s, y), reach = Math.min(s.half * 0.72, 6), out = Math.sign(f.rx * s.nx + f.rz * s.nz) || 1; b.tube(M, [at(f, 0, 5.75, 0), at(f, out * reach * 0.5, 5.95, 0), at(f, out * reach, 6.02, 0)], [0.075, 0.06, 0.045], n - 3, pole, true);
  const m = out * (reach - 0.8), head = (u: number): void => { b.box(M, f, u - 0.68, u + 0.68, 5.78, 6.16, 0.06, 0.24, black); [0xff3b24, 0xffb020, 0x35e07c, 0x35e07c].forEach((hex, i) => { const c = rgb(hex), q = { tint: [c[0] * 0.06, c[1] * 0.06, c[2] * 0.06] as Rgb, grime: 0.1 }; b.disc(SIGN, at(f, u - 0.495 + i * 0.33, 5.97, 0.243), [f.nx, 0, f.nz], 0.135, o.near ? 14 : 7, q, o.sheet.white); }); if (o.near) b.fine(() => { for (let i = 0; i < 4; i++) b.tube(M, Array.from({ length: 7 }, (_, k): V3 => { const a = k / 6 * Math.PI; return at(f, u - 0.495 + i * 0.33 + Math.cos(a) * 0.15, 5.97 + Math.sin(a) * 0.15, 0.3); }), 0.02, 4, black); }); };
  head(m); if (o.near) b.fine(() => b.box(M, f, m - 0.03, m + 0.03, 5.95, 6.05, -0.04, 0.08, pole));
}
/** Frame on the pole that looks at the cars coming towards the crossing. */
const facing = (s: Signal, y: number): Frame => ({ x: s.x, y, z: s.z, nx: -s.dx, nz: -s.dz, rx: -s.dz, rz: s.dx });

/** Steel post with yellow bands that keeps cars off the pavement. */
export function bollard(o: Out, x: number, y: number, z: number): void { const { b } = o; b.lathe(M, x, y, z, [[0.06, -0.05], [0.06, 0.72], [0.045, 0.78], [0, 0.8]], 9, { tint: rgb(0xb7bbbb), grime: 0.5 }); b.fine(() => { for (const v of [0.45, 0.6]) b.lathe(M, x, y + v, z, [[0.0618, 0], [0.0618, 0.07]], 9, { tint: rgb(0xe8b81c), grime: 0.3 }); }); }
export function litterBin(o: Out, g: Frame): void { const { b } = o; b.box(M, g, -0.42, 0.42, 0.08, 1, -0.2, 0.2, { tint: rgb(0x5d666a), grime: 0.6 }); if (!o.near) return; for (const [u, c] of [[-0.21, 0x3c6fa8], [0.21, 0x4b8a4f]]) b.box(M, g, u - 0.17, u + 0.17, 0.2, 0.68, 0.2, 0.206, { tint: rgb(c), grime: 0.4 }, 'k'); b.fine(() => { for (const u of [-0.21, 0.21]) b.box(M, g, u - 0.12, u + 0.12, 0.76, 0.86, 0.2, 0.204, { tint: rgb(0x151616) }, 'k'); }); }
/** Bus shelter: steel frame, glass back and side, seat, lit time table and the blue stop sign. */
export function busStop(o: Out, g: Frame, name: string): void {
  const { b } = o, near = o.near, t = { tint: rgb(0x3f474a), grime: 0.3 }, pane = near ? 'glassClear' : 'glass', glass = { tint: rgb(0xe8f2f2) };
  for (const [u, w] of [[-1.9, -0.7], [1.9, -0.7], [-1.9, 0.5], [1.9, 0.5]]) b.box(M, g, u - 0.045, u + 0.045, -0.05, 2.5, w - 0.045, w + 0.045, t, 'b'); b.box(M, g, -2.1, 2.1, 2.5, 2.62, -0.95, 0.95, t); b.box(SIGN, g, -1.7, 1.7, 2.47, 2.5, -0.1, 0.05, glow(o, rgb(0xf3f7ff), 0.9), 't');
  b.box(pane, g, -1.85, 1.85, 0.3, 2.3, -0.71, -0.7, glass, 'lrtb'); b.box(pane, g, -1.905, -1.895, 0.3, 2.3, -0.65, 0.45, glass, 'fktb'); for (const v of [0.28, 2.32]) b.box(M, g, -1.85, 1.85, v - 0.03, v + 0.03, -0.73, -0.68, t);
  b.box('wood', g, -1.4, 0.9, 0.42, 0.47, -0.55, -0.15, { tint: rgb(0xb98a5c) }); for (const u of [-1.2, 0.7]) b.box(M, g, u - 0.03, u + 0.03, 0, 0.42, -0.5, -0.2, t); b.box(M, g, 1.15, 1.8, 0.5, 2.1, -0.66, -0.56, t); b.box(SIGN, g, 1.19, 1.76, 0.56, 2.04, -0.56, -0.555, glow(o, rgb(0xdfeaf7), 0.6), 'k');
  b.tube(M, [at(g, -2.4, 0, 0.6), at(g, -2.4, 2.9, 0.6)], 0.035, near ? 8 : 4, t); b.box(M, g, -2.65, -2.15, 2.3, 2.85, 0.58, 0.62, { tint: rgb(0x2d64b0) });
  if (near) b.fine(() => { const uv = o.sheet.add({ kind: 'plate', text: name, colour: '#2d64b0', ink: '#ffffff' }, 1.9, 0.2, 1); b.face(SIGN, g, -0.95, 2.52, 0.95, 2.61, 0.952, { uv, grime: 0.1 }); });
}
/** Raised bed: border of dressed stone, soil, and the wall behind it. */
export function flowerBed(o: Out, f: Frame, u0: number, u1: number, low: number, top: number, gap: number, deep: number): void {
  const { b } = o, g: Frame = { ...f, y: 0 }, s = { tint: rgb(0xd2ccc0), grime: 0.5 }, w1 = gap + deep; b.groundY = low + 0.15; if (!o.near) { b.box('granite', g, u0, u1, low, top, gap, w1, s, 'bk'); return; }
  b.box('granite', g, u0, u1, low, top, w1 - 0.14, w1, s, 'b'); for (const [a, c] of [[u0, u0 + 0.14], [u1 - 0.14, u1]]) b.box('granite', g, a, c, low, top, gap, w1 - 0.14, s, 'bf'); b.box('dirt', g, u0 + 0.14, u1 - 0.14, top - 0.12, top - 0.06, gap, w1 - 0.14, { grime: 0.6 }, 'bfklr');
}
