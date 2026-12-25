/** Our own drawings of twigs, grass and fallen leaves on one sheet, plus the small shapes that carry them. */
import { Builder, rgb, seeded } from '../core/geo.ts';
import type { Block } from '../core/merge.ts';
import type { GeoData, V3 } from '../core/geo.ts';

/** Places on the sheet, four across and four down. crown and crownThin are whole trees for the far distance. */
export const CELL = { spray: 0, ginkgo: 1, thin: 2, fallen: 3, grass: 4, tallGrass: 5, fallenGinkgo: 6, bark: 7, crown: 8, crownThin: 9, clump: 10, pine: 11, maple: 12, shrub: 13, fallenMaple: 14 } as const;
export const SHEET_WIDTH = 2048, SHEET_HEIGHT = 2048;
const C = 512;
/** Texture coordinates of a cell: left, bottom, right, top. The stem end is at the bottom. */
export const cellUv = (cell: number): readonly [number, number, number, number] => { const x = cell % 4, y = Math.floor(cell / 4), i = 3 / C; return [(x + i) / 4, (y + 1 - i) / 4, (x + 1 - i) / 4, (y + i) / 4]; };

/** Greys and pale tones only: the colour of each tree comes from its vertices. */
export function paintFoliage(g: OffscreenCanvasRenderingContext2D): Uint8Array {
  const r = seeded('foliage'), tone = (a: number, b: number): string => { const v = Math.round(r.range(a, b) * 255); return `rgb(${v},${v},${Math.round(v * 0.93)})`; };
  /** One leaf of length L, stem at x, y. */
  type Leaf = 'oval' | 'fan' | 'maple';
  const blade = (x: number, y: number, a: number, L: number, kind: Leaf, fill = tone(0.62, 1), vein = 'rgba(70,66,50,.42)'): void => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = fill; g.beginPath();
    if (kind === 'fan') { g.moveTo(0, 0); g.lineTo(L * 0.3, -L * 0.05); g.quadraticCurveTo(L * 0.62, -L * 0.6, L * 0.95, -L * 0.42); g.quadraticCurveTo(L * 1.06, -L * 0.18, L * 0.86, -L * 0.02); g.quadraticCurveTo(L * 1.06, L * 0.2, L * 0.93, L * 0.44); g.quadraticCurveTo(L * 0.6, L * 0.6, L * 0.3, L * 0.05); }
    else if (kind === 'maple') { g.moveTo(0, 0); g.lineTo(L * 0.2, 0); for (const [t, q] of [[-1.9, 0.42], [-1.0, 0.62], [0, 0.82], [1.0, 0.62], [1.9, 0.42]]) { const px = L * 0.3, w = 0.34; g.lineTo(px + Math.cos(t - w) * L * 0.2, Math.sin(t - w) * L * 0.2); g.lineTo(px + Math.cos(t) * L * q, Math.sin(t) * L * q); g.lineTo(px + Math.cos(t + w) * L * 0.2, Math.sin(t + w) * L * 0.2); } g.lineTo(L * 0.2, 0); }
    else { g.moveTo(0, 0); g.bezierCurveTo(L * 0.2, -L * 0.34, L * 0.62, -L * 0.3, L, 0); g.bezierCurveTo(L * 0.62, L * 0.3, L * 0.2, L * 0.34, 0, 0); }
    g.fill(); g.strokeStyle = vein; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(L * 0.86, 0); g.stroke(); g.restore();
  };
  const cell = (n: number, f: () => void): void => { g.save(); g.beginPath(); g.rect((n % 4) * C, Math.floor(n / 4) * C, C, C); g.clip(); g.translate((n % 4) * C, Math.floor(n / 4) * C); f(); g.restore(); };
  const spray = (twigs: number, leaves: number, kind: Leaf): void => {
    g.lineCap = 'round'; g.strokeStyle = 'rgb(92,84,72)'; const spine = (t: number): [number, number] => [256 + Math.sin(t * 2.4) * 26, 506 - t * 400];
    g.lineWidth = 7; g.beginPath(); for (let i = 0; i <= 12; i++) g.lineTo(...spine(i / 12)); g.stroke(); const ends: [number, number, number][] = [];
    for (let i = 0; i < twigs; i++) { const t = 0.12 + 0.88 * i / (twigs - 1), [x, y] = spine(t), side = i % 2 ? 1 : -1, a = -Math.PI / 2 + side * r.range(0.5, 1.25) * (1.1 - t * 0.55), L = r.range(120, 215) * (1.05 - t * 0.35); g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); const ex = x + Math.cos(a) * L, ey = y + Math.sin(a) * L; g.quadraticCurveTo(x + Math.cos(a) * L * 0.5, y + Math.sin(a) * L * 0.5 - 14, ex, ey); g.stroke(); for (let k = 0; k < leaves; k++) { const q = 0.15 + 0.85 * k / (leaves - 1); ends.push([x + (ex - x) * q, y + (ey - y) * q - Math.sin(q * 3.1) * 7, a + (k % 2 ? 1 : -1) * r.range(0.35, 1.05)]); } }
    for (const [x, y, a] of ends) blade(Math.max(56, Math.min(456, x)), Math.max(56, Math.min(470, y)), a, r.range(24, 38), kind);
  };
  /** A leafy mass: small bunches on thin twigs with sky between them. Bunches are laid from the shaded inside to the lit outside. */
  const mass = (kind: Leaf, bunches: number, each: number, low: number, high: number, phase: number): void => {
    const edge = (a: number): number => 0.8 + 0.12 * Math.sin(a * 3 + phase) + 0.08 * Math.sin(a * 7 + phase * 2.3), spots = Array.from({ length: bunches }, (_, i): [number, number, number] => { const a = i * 2.39996 + r.range(-0.3, 0.3), q = Math.sqrt((i + 0.6) / bunches) * 196 * edge(a); return [256 + Math.cos(a) * q, 256 + Math.sin(a) * q, a]; });
    g.lineCap = 'round'; g.strokeStyle = 'rgb(84,76,64)'; for (const [x, y] of spots) { g.lineWidth = 2; g.beginPath(); g.moveTo(256 + (x - 256) * 0.2, 330 + (y - 330) * 0.2); g.quadraticCurveTo(256 + (x - 256) * 0.55, 290 + (y - 290) * 0.7, x, y); g.stroke(); }
    spots.sort(() => r() - 0.5).forEach(([x, y, a], i) => { const front = i / bunches, R = r.range(30, 48); for (let k = 0; k < each; k++) { const t = r() * 6.283, q = Math.sqrt(r()) * R, L = r.range(low, high), v = Math.min(1, (0.5 + 0.34 * front + 0.16 * (1 - y / 512)) * r.range(0.8, 1.16)), c = Math.round(255 * v), px = x + Math.cos(t) * q, py = y + Math.sin(t) * q; blade(Math.max(L, Math.min(512 - L, px)), Math.max(L, Math.min(512 - L, py)), a + r.range(-1.5, 1.5), L, kind, 'rgb(' + c + ',' + c + ',' + Math.round(c * 0.92) + ')', 'rgba(60,54,40,.3)'); } });
  };
  /** Leaves lying about, dense in the middle and single at the rim. */
  const litter = (kind: Leaf, count: number, low: number, high: number): void => { for (let i = 0; i < count; i++) { const a = r() * 6.28, q = r() ** 0.72 * 214; blade(256 + Math.cos(a) * q, 256 + Math.sin(a) * q, r() * 6.28, r.range(low, high), kind, tone(0.5, 1)); } };
  cell(CELL.spray, () => spray(24, 14, 'oval')); cell(CELL.thin, () => spray(15, 9, 'oval'));
  cell(CELL.ginkgo, () => mass('fan', 30, 12, 24, 36, 0.7)); cell(CELL.clump, () => mass('oval', 32, 15, 24, 36, 2.1)); cell(CELL.maple, () => mass('maple', 28, 10, 32, 48, 4.4)); cell(CELL.shrub, () => mass('oval', 60, 20, 14, 22, 5.6));
  cell(CELL.fallen, () => litter('oval', 58, 30, 46)); cell(CELL.fallenGinkgo, () => litter('fan', 62, 28, 42)); cell(CELL.fallenMaple, () => litter('maple', 48, 40, 60));
  // Pine: tufts of paired needles at the ends of short shoots.
  cell(CELL.pine, () => {
    const shoots: [number, number, number][] = []; g.lineCap = 'round'; g.strokeStyle = 'rgb(112,92,74)'; for (let i = 0; i < 46; i++) { const a = r() * 6.283, q = Math.sqrt(r()) * 184, x = 256 + Math.cos(a) * q, y = 262 + Math.sin(a) * q * 0.86; shoots.push([x, y, Math.atan2(y - 330, x - 256)]); g.lineWidth = 3; g.beginPath(); g.moveTo(256 + (x - 256) * 0.45, 300 + (y - 300) * 0.45); g.lineTo(x, y); g.stroke(); }
    shoots.forEach(([x, y, a], i) => { const front = i / shoots.length; for (let k = 0; k < 74; k++) { const t = a + r.range(-1.55, 1.55), L = r.range(34, 58) * (1 - Math.abs(t - a) * 0.18), v = Math.round(255 * Math.min(1, (0.44 + 0.5 * front) * r.range(0.72, 1.18))); g.strokeStyle = 'rgb(' + v + ',' + v + ',' + Math.round(v * 0.95) + ')'; g.lineWidth = 2.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(t) * L, y + Math.sin(t) * L - 5); g.stroke(); } });
  });
  for (const [n, count, low, high, bend] of [[CELL.grass, 120, 120, 430, 80], [CELL.tallGrass, 34, 240, 495, 150]] as const) cell(n, () => { for (let i = 0; i < count; i++) { const x = r.range(40, 472), h = r.range(low, high) * (1.05 - ((x - 256) / 236) ** 2 * 0.8), e = x + r.range(-bend, bend), w = r.range(6, 11), k = g.createLinearGradient(0, 512, 0, 512 - h); k.addColorStop(0, tone(0.34, 0.5)); k.addColorStop(1, tone(0.72, 1)); g.fillStyle = k; g.beginPath(); g.moveTo(x - w / 2, 512); g.quadraticCurveTo(x - w / 2, 512 - h * 0.6, Math.max(8, Math.min(504, e)), 512 - h); g.quadraticCurveTo(x + w / 2, 512 - h * 0.6, x + w / 2, 512); g.fill(); } });
  cell(CELL.bark, () => { g.fillStyle = 'rgb(168,160,150)'; g.fillRect(0, 0, C, C); for (let i = 0; i < 260; i++) { const x = r() * C, y = r() * C; g.fillStyle = r.chance(0.5) ? 'rgba(90,82,74,.35)' : 'rgba(225,218,208,.3)'; g.fillRect(x, y, r.range(3, 9), r.range(20, 90)); } });
  // Whole crowns: hundreds of leaf clumps in rounded groups, darker inside and below, with sky showing through the rim.
  for (const [n, clumps, gap] of [[CELL.crown, 1500, 0.04], [CELL.crownThin, 620, 0.25]] as const) cell(n, () => {
    g.strokeStyle = 'rgb(104,98,90)'; g.lineCap = 'round'; g.lineWidth = 15; g.beginPath(); g.moveTo(256, 512); g.lineTo(256, 330); g.stroke(); for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.27; g.lineWidth = 6; g.beginPath(); g.moveTo(256, 352); g.quadraticCurveTo(256 + Math.cos(a) * 80, 330 + Math.sin(a) * 90, 256 + Math.cos(a) * 170, 300 + Math.sin(a) * 190); g.stroke(); }
    const groups = Array.from({ length: 24 }, (_, i): [number, number, number] => { const a = i * 2.4, q = Math.sqrt((i + 0.5) / 24); return [256 + Math.cos(a) * q * 168, 200 + Math.sin(a) * q * 138, r.range(52, 78)]; }).sort((a, b) => b[1] - a[1]);
    groups.forEach(([gx, gy, R]) => { for (let i = 0; i < clumps / 24; i++) { if (r.chance(gap)) continue; const a = r() * 6.283, q = Math.sqrt(r()), x = gx + Math.cos(a) * q * R, y = gy + Math.sin(a) * q * R * 0.86, light = Math.max(0.3, Math.min(1, 0.68 - Math.sin(a) * q * 0.24 - (gy - 200) / 620)); for (let k = 0; k < 4; k++) { const v = Math.round(255 * light * r.range(0.78, 1.14)), c = Math.min(255, v); g.fillStyle = 'rgb(' + c + ',' + c + ',' + Math.round(c * 0.93) + ')'; g.beginPath(); g.ellipse(x + r.range(-9, 9), y + r.range(-9, 9), r.range(4, 8), r.range(3, 5), r() * 3.1, 0, 6.3); g.fill(); } } });
  });
  // Empty texels take a leaf tone, so edges do not turn dark when the picture is reduced.
  const px = new Uint8Array(g.getImageData(0, 0, SHEET_WIDTH, SHEET_HEIGHT).data.buffer); for (let i = 0; i < px.length; i += 4) if (px[i + 3] < 12) { px[i] = px[i + 1] = 200; px[i + 2] = 186; } return px;
}

/** One twig card. The leaf materials show both sides. It is shaded with the given normal, or one per corner from the left foot around, so that a crown reads as one volume. */
export function card(b: Builder, foot: V3, up: V3, side: V3, size: number, cell: number, tint: V3, normal: V3 | readonly V3[]): void {
  const h = size / 2, P = (u: number, v: number): V3 => [foot[0] + side[0] * u + up[0] * v, foot[1] + side[1] * u + up[1] * v, foot[2] + side[2] * u + up[2] * v], uv = cellUv(cell), o = { tint, grime: 0 }, n = (typeof normal[0] === 'number' ? [normal, normal, normal, normal] : normal) as readonly V3[];
  b.quad('foliage', P(-h, 0), P(h, 0), P(h, size), P(-h, size), { ...o, uv, normals: n });
}
export type CoverKind = 'grass' | 'fallen';
/** Shape of one piece of ground cover; thousands are drawn as instances. */
export function buildCover(kind: CoverKind): GeoData {
  const b = new Builder([0, 0, 0], false), up: V3 = [0, 1, 0]; b.groundY = 0;
  // Streak 1 marks blades, which take the tone of the lawn below them.
  if (kind === 'grass') for (const [a, cell, tint, W, H, off] of [[0.3, CELL.grass, 0x6d8743, 0.17, 0.095, 0], [1.35, CELL.grass, 0x778b48, 0.15, 0.08, 0.05], [2.4, CELL.grass, 0x728946, 0.17, 0.088, -0.05], [3.3, CELL.tallGrass, 0x818f4c, 0.09, 0.13, 0.03]] as const) {
    const s: V3 = [Math.cos(a), 0, Math.sin(a)], uv = cellUv(cell), P = (u: number, v: number): V3 => [s[0] * u - s[2] * off - s[2] * v * 0.25, v - 0.012, s[2] * u + s[0] * off + s[0] * v * 0.25], o = { tint: rgb(tint), grime: 0.1, streak: [1, 1] as const, normals: [up, up, up, up] };
    b.quad('cover', P(-W, 0), P(W, 0), P(W, H), P(-W, H), { ...o, uv });
  } else {
    b.quad('cover', [-0.36, 0.016, 0.36], [0.36, 0.016, 0.36], [0.36, 0.016, -0.36], [-0.36, 0.016, -0.36], { tint: rgb(0xa8782c), uv: cellUv(CELL.fallen), grime: 0.1 });
    // Single leaves that curl up from the ground.
    const r = seeded('curled'), [u0, v0, u1, v1] = cellUv(CELL.fallen); for (let i = 0; i < 7; i++) { const a = r() * 6.28, q = r.range(0.1, 0.4), t = r() * 6.28, c = Math.cos(t) * 0.06, s = Math.sin(t) * 0.06, x = Math.cos(a) * q, z = Math.sin(a) * q, k = r.range(0.25, 0.6), rise = r.range(0.025, 0.06), uv = [u0 + (u1 - u0) * k, v0 + (v1 - v0) * k, u0 + (u1 - u0) * (k + 0.16), v0 + (v1 - v0) * (k + 0.16)] as const; b.quad('cover', [x - c + s, 0.018, z - s - c], [x + c + s, 0.018, z + s - c], [x + c - s, 0.018 + rise, z + s + c], [x - c - s, 0.018 + rise, z - s + c], { tint: rgb(r.pick([0xb8842e, 0x9a5c28, 0xc49a36])), uv, grime: 0.1, normals: [up, up, up, up] }); }
  }
  return b.finish();
}
/** Position and packed turn and size of cover pieces, sorted into square tiles. */
export interface Cover { kind: CoverKind; places: Float32Array; tiles: Block[] }
export const COVER_TILE = 16;
/** Place of the reach of cover in the list of distance steps. */
export const COVER_STEP = 4;
/** Whole part: size in sixteenths. Fraction: turn. */
export const packTurn = (turn: number, size: number): number => Math.max(1, Math.round(size * 16)) + Math.min(0.998, Math.max(0, turn));
export function sortCover(kind: CoverKind, list: readonly (readonly [number, number, number, number])[], origin: V3): Cover {
  const tiles = new Map<string, (readonly [number, number, number, number])[]>(); for (const p of list) { const k = `${Math.floor(p[0] / COVER_TILE)} ${Math.floor(p[2] / COVER_TILE)}`, l = tiles.get(k); if (l) l.push(p); else tiles.set(k, [p]); }
  const places = new Float32Array(list.length * 4), out: Cover['tiles'] = []; let n = 0;
  for (const [k, l] of tiles) { const [x, z] = k.split(' ').map((q) => Number(q) * COVER_TILE); out.push({ tier: COVER_STEP, box: [x - origin[0], Math.min(...l.map((p) => p[1])) - origin[1], z - origin[2], x + COVER_TILE - origin[0], Math.max(...l.map((p) => p[1])) - origin[1] + 0.2, z + COVER_TILE - origin[2]], start: n, count: l.length }); for (const p of l) { places.set([p[0] - origin[0], p[1] - origin[1], p[2] - origin[2], p[3]], n * 4); n++; } }
  return { kind, places, tiles: out };
}
