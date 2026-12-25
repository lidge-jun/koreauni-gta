/** Trees and shrubs of a Seoul autumn. A crown is a set of leafy puffs at the ends of the limbs; every distance step draws the same puffs with fewer cards. */
import { rgb, seeded } from '../core/geo.ts';
import type { Builder, Rand, Rgb, V3 } from '../core/geo.ts';
import type { Out } from '../buildings/parts.ts';
import { card, CELL, cellUv } from './foliage.ts';

export type TreeName = 'treeA' | 'treeB' | 'treeC' | 'treeBare' | 'pine';
interface Species {
  /** metres */ height: number; /** where the crown begins */ base: number; /** widest reach of the crown */ reach: number;
  /** reach at a part of the crown's height, 0..1 */ shape(t: number): number;
  puffs: number; /** radius of a puff, metres, and how flat it is */ puff: number; flat: number;
  /** cards on one puff, by distance step */ cards: readonly [number, number, number]; /** metres */ card: number;
  cell: number; twig: number; far: number; bark: number; /** thickness of the trunk at breast height, metres */ girth: number; /** how far the trunk wanders */ bend: number;
  /** neighbours in this list blend, so no two trees match exactly */ colours: readonly number[];
}
export const TREES: Readonly<Record<TreeName, Species>> = {
  /** Japanese maple: low, wide, in layers. */
  treeA: { height: 6.2, base: 1.75, reach: 2.75, shape: (t) => Math.sqrt(Math.max(0, 1 - t ** 1.9)) * (0.82 + 0.18 * Math.min(1, t * 5)), puffs: 24, puff: 1.0, flat: 0.62, cards: [22, 10, 3], card: 0.92, cell: CELL.maple, twig: CELL.maple, far: CELL.maple, bark: 0x5a4e46, girth: 0.12, bend: 0.3, colours: [0x8a2a1e, 0xa83a22, 0xbd5528, 0x96301f, 0x742620, 0xc06a30] },
  /** Ginkgo: straight stem, narrow crown with a loose point. */
  treeB: { height: 9.8, base: 2.5, reach: 2.25, shape: (t) => Math.min(1, 0.6 + t * 2.2) * (1 - t) ** 0.62 * 1.18, puffs: 26, puff: 0.98, flat: 0.95, cards: [22, 10, 3], card: 0.95, cell: CELL.ginkgo, twig: CELL.ginkgo, far: CELL.ginkgo, bark: 0x7a6e62, girth: 0.15, bend: 0.12, colours: [0xd9a72a, 0xe2bb42, 0xcf982a, 0xc9b045, 0xdcae34, 0xb0a440] },
  /** Zelkova: limbs rise like a vase and end in a broad dome. */
  treeC: { height: 9, base: 2.7, reach: 3.7, shape: (t) => (t < 0.55 ? 0.5 + 0.92 * t : Math.sqrt(Math.max(0, 1 - ((t - 0.55) / 0.46) ** 2))), puffs: 28, puff: 1.32, flat: 0.78, cards: [26, 11, 3], card: 1.08, cell: CELL.clump, twig: CELL.spray, far: CELL.clump, bark: 0x655a50, girth: 0.17, bend: 0.2, colours: [0x5c7a2c, 0x7d8a30, 0xa38a30, 0xb9752a, 0xa9522a, 0x6f8130] },
  /** Young trees of the shopping street, half bare already. */
  treeBare: { height: 7, base: 2.4, reach: 1.95, shape: (t) => Math.sqrt(Math.max(0, 1 - (t * 2 - 0.95) ** 2 * 0.88)), puffs: 19, puff: 0.86, flat: 0.85, cards: [14, 8, 3], card: 0.92, cell: CELL.spray, twig: CELL.thin, far: CELL.clump, bark: 0x6b6055, girth: 0.09, bend: 0.25, colours: [0x768f38, 0x9a973a, 0xb48934, 0x66812f] },
  /** Korean red pine: a leaning, reddish stem with flat clouds of needles near the top. */
  pine: { height: 9.6, base: 5.1, reach: 2.7, shape: (t) => 0.45 + 0.75 * Math.sin(Math.min(1, t * 1.15) * 2.7), puffs: 11, puff: 1.28, flat: 0.34, cards: [26, 11, 3], card: 0.92, cell: CELL.pine, twig: CELL.pine, far: CELL.pine, bark: 0x8a5a40, girth: 0.16, bend: 0.75, colours: [0x2f4a2a, 0x3a5530, 0x28422a, 0x44592f] },
};
export const isTree = (n: string): n is TreeName => n in TREES;

const unit = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
interface Puff { c: V3; r: number; tone: Rgb }

/** A twig card at a point, its face turned roughly towards face. shade gives the normal at each corner. */
function leafCard(b: Builder, r: Rand, c: V3, face: V3, size: number, cell: number, tint: V3, shade: (p: V3) => V3): void {
  // The stem end hangs lower than the tip, with some roll.
  const lift: V3 = [r.range(-0.55, 0.55), 1, r.range(-0.55, 0.55)], d = lift[0] * face[0] + lift[1] * face[1] + lift[2] * face[2];
  let up: V3 = [lift[0] - face[0] * d, lift[1] - face[1] * d, lift[2] - face[2] * d]; if (Math.hypot(...up) < 0.15) up = [face[2], 0, -face[0]]; up = unit(up);
  const side: V3 = unit([up[1] * face[2] - up[2] * face[1], up[2] * face[0] - up[0] * face[2], up[0] * face[1] - up[1] * face[0]]);
  const h = size / 2, P = (u: number, v: number): V3 => [c[0] + side[0] * u + up[0] * v, c[1] + side[1] * u + up[1] * v, c[2] + side[2] * u + up[2] * v]; card(b, P(0, -h), up, side, size, cell, tint, [shade(P(-h, -h)), shade(P(h, -h)), shade(P(h, h)), shade(P(-h, h))]);
}
/** Bark from the leaf sheet, so that a tree beyond the nearest ones is a single draw. The streak value marks it as bark. */
function limb(b: Builder, lod: number, path: readonly V3[], radii: readonly number[], sides: number, tint: Rgb): void {
  if (lod === 0) { b.tube('bark', path, radii, sides, { tint, grime: 0.25 }); return; }
  const [u0, v0, u1, v1] = cellUv(CELL.bark), p = b.part('foliage'), from = p.count; b.tube('foliage', path, radii, sides, { tint, grime: 0, uv: [u0, v0, u1, v1] });
  const girth = 2 * Math.PI * Math.max(...radii); let len = 0; for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]);
  for (let i = from; i < p.count; i++) { p.uv.a[i * 2] = u0 + (u1 - u0) * (0.1 + 0.8 * Math.min(1, p.uv.a[i * 2] / girth)); p.uv.a[i * 2 + 1] = v1 + (v0 - v1) * (0.1 + 0.8 * Math.min(1, p.uv.a[i * 2 + 1] / len)); p.wear.a[i * 4 + 1] = 1; }
}

export function buildTree(o: Out, name: TreeName, lod: number): void {
  const { b } = o, k = TREES[name], r = seeded('tree ' + name), H = k.height, crownH = H - k.base, tone = rgb(k.bark);
  if (lod === 3) { const S = H * 0.98; for (const a of [0.4, 0.4 + Math.PI / 2]) card(b, [0, -0.1, 0], [0, 1, 0], [Math.cos(a), 0, Math.sin(a)], S, name === 'treeBare' ? CELL.crownThin : CELL.crown, [0.92, 0.92, 0.9], [0.2, 0.9, 0.2]); return; }
  // The same puffs at every step: they are laid out before anything depends on the distance.
  const wander = r() * 6.28, lean = (y: number): V3 => { const t = y / H; return [Math.cos(wander) * k.bend * Math.sin(t * 3.4) * (0.4 + t), y, Math.sin(wander) * k.bend * Math.sin(t * 2.6 + 0.4) * t]; };
  const puffs: Puff[] = []; for (let i = 0; i < k.puffs; i++) {
    const t = (i + 0.5) / k.puffs, y = k.base + k.puff * k.flat * 0.7 + (crownH - k.puff * k.flat * 1.5) * t, a = i * 2.39996 + r.range(-0.35, 0.35), full = k.shape(t) * k.reach, q = Math.max(0, full - k.puff * 0.7) * (i % 4 === 3 ? r.range(0.15, 0.5) : r.range(0.82, 1.08)), axis = lean(y), v = r.range(0.84, 1);
    puffs.push({ c: [axis[0] + Math.cos(a) * q, y + r.range(-0.2, 0.2), axis[2] + Math.sin(a) * q], r: k.puff * r.range(0.8, 1.16), tone: [v, v * r.range(0.84, 1), v * r.range(0.85, 1)] });
  }
  // Trunk with a flared foot, then one limb to every puff.
  const top = name === 'pine' ? H * 0.88 : k.base + crownH * 0.62, n = [9, 5, 3][lod], path: V3[] = [], radii: number[] = [], at = (y: number): number => k.girth * (1 - 0.78 * Math.max(0, y) / H) * (1 + 0.55 * Math.exp(-Math.max(0, y) / 0.16));
  for (const y of lod === 0 ? [-0.15, 0.06, 0.2] : [-0.15]) { path.push(lean(y)); radii.push(at(y)); } for (let i = 1; i <= n; i++) { const y = 0.45 + (top - 0.45) * i / n; path.push(lean(y)); radii.push(at(y)); }
  limb(b, lod, path, radii, [10, 6, 4][lod], tone);
  if (lod < 2) puffs.forEach((p, i) => {
    if (lod === 1 && i % 3) return; const out = Math.hypot(p.c[0], p.c[2]), y0 = Math.max(k.base * 0.62, Math.min(top * 0.97, p.c[1] - out * (name === 'treeB' ? 0.55 : name === 'pine' ? 0.12 : 0.85) - 0.25)), from = lean(y0), R = Math.min(at(y0) * 0.62, 0.018 + 0.022 * out + k.girth * 0.12), half = mix3(from, p.c, 0.5), knee: V3 = [half[0], from[1] + (p.c[1] - from[1]) * (name === 'pine' ? 0.75 : 0.42), half[2]];
    limb(b, lod, lod === 0 ? [from, mix3(from, knee, 0.55), knee, mix3(knee, p.c, 0.6), p.c] : [from, knee, p.c], lod === 0 ? [R, R * 0.85, R * 0.65, R * 0.45, R * 0.2] : [R, R * 0.65, R * 0.25], lod === 0 ? 6 : 3, tone);
    if (lod === 0) for (let q = 0; q < 3; q++) { const a = r() * 6.28, e: V3 = [p.c[0] + Math.cos(a) * p.r * 0.8, p.c[1] + r.range(-0.2, 0.55) * p.r * k.flat, p.c[2] + Math.sin(a) * p.r * 0.8]; limb(b, 0, [mix3(knee, p.c, 0.35 + q * 0.2), mix3(p.c, e, 0.45), e], [R * 0.42, R * 0.28, 0.005], 4, tone); }
  });
  const mid: V3 = [0, k.base + crownH * 0.42, 0], leaves = seeded('leaves ' + name + lod);
  for (const p of puffs) for (let i = 0, m = k.cards[lod]; i < m; i++) {
    // Cards spread over the upper and outer side of the puff; every third one is a loose twig that breaks the outline.
    const h = 1 - 1.62 * (i + leaves()) / m, a = i * 2.39996 + leaves() * 1.4, q = Math.sqrt(Math.max(0, 1 - h * h)), dir: V3 = [Math.cos(a) * q, h, Math.sin(a) * q], loose = lod < 2 && i % 3 === 2, d = p.r * (lod === 2 ? 0.35 : loose ? leaves.range(0.75, 1.02) : leaves.range(0.45, 0.85));
    const c: V3 = [p.c[0] + dir[0] * d, p.c[1] + dir[1] * d * k.flat, p.c[2] + dir[2] * d], size = k.card * [1, 1.38, 2.3][lod] * leaves.range(0.82, 1.2), yaw = leaves() * 6.28;
    const face = unit(loose ? [Math.cos(yaw), leaves.range(-0.4, 0.4), Math.sin(yaw)] : [dir[0] + leaves.range(-0.55, 0.55), dir[1] * (name === 'pine' ? 1.6 : 0.8) + leaves.range(-0.4, 0.4), dir[2] + leaves.range(-0.55, 0.55)]);
    // The outside of the crown is bright, its inside and the underside of each puff are not. Normals lean up, because leaves pass light on.
    const rel: V3 = [c[0] / k.reach, (c[1] - mid[1]) / (crownH * 0.55), c[2] / k.reach], open = Math.min(1, Math.hypot(...rel)), light = (0.5 + 0.5 * open) * (0.78 + 0.22 * Math.max(-1, Math.min(1, dir[1] + 0.35))) * leaves.range(0.86, 1.1), round = unit(rel), bulge = (v: V3): V3 => { const e = unit([v[0] - p.c[0], (v[1] - p.c[1]) / k.flat, v[2] - p.c[2]]); return unit([round[0] * 0.5 + e[0] * 0.75, round[1] * 0.3 + e[1] * 0.6 + 0.42, round[2] * 0.5 + e[2] * 0.75]); };
    leafCard(b, leaves, c, face, size, lod === 0 && loose ? k.twig : lod === 2 ? k.far : k.cell, [Math.min(1, light * p.tone[0]), Math.min(1, light * p.tone[1]), Math.min(1, light * p.tone[2])], bulge);
  }
}
/** Clipped azalea or boxwood, about a metre wide. */
export function buildShrub(o: Out, lod: number): void {
  const { b } = o, r = seeded('shrub'), n = lod === 0 ? 64 : 20, S = lod === 0 ? 0.36 : 0.62;
  for (let i = 0; i < n; i++) { const h = 1 - (i + 0.5) / n * 1.05, a = i * 2.39996, q = Math.sqrt(Math.max(0, 1 - h * h)), d: V3 = [Math.cos(a) * q, h, Math.sin(a) * q], c: V3 = [d[0] * 0.4, 0.14 + d[1] * 0.42, d[2] * 0.4], v = (0.55 + 0.45 * h) * r.range(0.85, 1.1); leafCard(b, r, c, unit([d[0] + r.range(-0.9, 0.9), d[1] + r.range(-0.6, 0.7), d[2] + r.range(-0.9, 0.9)]), S * r.range(0.85, 1.15), CELL.shrub, [v, v * r.range(0.92, 1), v * 0.94], (p) => unit([p[0], p[1] * 0.8 + 0.3, p[2]])); }
}
/** Fallen leaves gathered by the wind: a thin patch with single leaves standing up from it. */
export function buildDrift(o: Out): void {
  const { b } = o, r = seeded('drift'), up: V3 = [0, 1, 0], N = [up, up, up, up];
  const flat = (x: number, z: number, w: number, a: number, cell: number, y: number, v: number): void => { const c = Math.cos(a) * w / 2, s = Math.sin(a) * w / 2, P = (i: number, j: number): V3 => [x + c * i + s * j, y, z + s * i - c * j]; b.quad('foliage', P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), { uv: cellUv(cell), tint: [v, v * 0.97, v * 0.92], grime: 0, normals: N }); };
  flat(-0.34, 0.02, 0.82, 0.5, CELL.fallenMaple, 0.014, 0.8); flat(0.3, -0.04, 0.86, 2.1, CELL.fallenGinkgo, 0.018, 0.92); flat(0.02, 0.1, 0.7, 3.9, CELL.fallen, 0.022, 1);
  for (let i = 0; i < 16; i++) {
    const [u0, v0, u1, v1] = cellUv(r.pick([CELL.fallenMaple, CELL.fallenGinkgo, CELL.fallen])), fu = r.range(0.2, 0.62), fv = r.range(0.2, 0.62), uv = [u0 + (u1 - u0) * fu, v0 + (v1 - v0) * fv, u0 + (u1 - u0) * (fu + 0.17), v0 + (v1 - v0) * (fv + 0.17)] as const;
    const a = r() * 6.28, q = Math.sqrt(r()), x = Math.cos(a) * q * 0.75, z = Math.sin(a) * q * 0.42, w = 0.07, t = r() * 6.28, c = Math.cos(t) * w, s = Math.sin(t) * w, rise = r.range(0.02, 0.07), y = 0.016, v = r.range(0.75, 1), n: V3 = unit([-s * 3, 1, c * 3]);
    b.quad('foliage', [x - c + s, y, z - s - c], [x + c + s, y, z + s - c], [x + c - s, y + rise, z + s + c], [x - c - s, y + rise, z - s + c], { uv, tint: [v, v * 0.95, v * 0.9], grime: 0, normals: [n, n, n, n] });
  }
}
/** Colour of one tree from its seed. The cards themselves are neutral. */
export const blend = (list: readonly number[], seed: number): Rgb => { const x = seed * list.length, i = Math.floor(x) % list.length, a = rgb(list[i]), c = rgb(list[(i + 1) % list.length]), t = x - Math.floor(x); return [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t]; };
