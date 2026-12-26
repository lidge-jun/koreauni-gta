/**
 * Geometry of a pillar, one geometry for each draw call:
 *   body    granite steps, bronze shaft with its rings and battens, eaves with the light ring, conical roof and golden finial (vertex colours)
 *   wrap    four posters around the shaft, the lettering of the crown above them and the pattern of the lower band (atlas)
 *   ground  shade around the base, and the warm light on the ground after dark
 *
 * Metres, y = 0 on the ground below the axis, the first poster towards +z. The lowest step follows the slope of the ground, see groundShift().
 */
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, LatheGeometry, SphereGeometry, Vector2 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATLAS_H, ATLAS_W, CROWN_PART, FRIEZE_PART, partOf } from './posters.ts';
import type { Part } from './posters.ts';
import { BASE_R_M, MODULE_NAME, PILLAR_COUNT } from './sites.ts';

export const HEIGHT_M = 2.65;
/** Radius of the shaft. */
export const SHAFT_R_M = 0.46;
/** The base reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.15;
/** Top of the lower step. Up to here everything follows the ground, and from HUG_M, the top of the upper step, everything is level. */
export const COURSE_M = 0.1;
export const HUG_M = 0.2;
/** The sheet with shade and light lies this far above the ground. */
export const SHEET_M = 0.01;
/** The shade and the light on the ground reach this far beyond the base. */
export const POOL_REACH_M = 1.3;

/** The posters: radius, angle that each of the four covers, lower and upper edge. Their proportions are those of the atlas. */
const POSTER_ARC = (87 / 180) * Math.PI;
const POSTER_R = SHAFT_R_M + 0.004;
const POSTER_LOW = 0.73;
export const POSTER = { r: POSTER_R, arc: POSTER_ARC, low: POSTER_LOW, high: POSTER_LOW + (POSTER_R * POSTER_ARC * partOf(0)[3]) / partOf(0)[2] } as const;
const BAND_R = SHAFT_R_M + 0.006;
const heightOf = (p: Part): number => (BAND_R * Math.PI * 2 * p[3]) / p[2];
export const FRIEZE = { r: BAND_R, low: 0.465, high: 0.465 + heightOf(FRIEZE_PART) } as const;
export const CROWN = { r: BAND_R, low: 1.785, high: 1.785 + heightOf(CROWN_PART) } as const;
/** Lower side of the eaves, where the light ring sits, and their outer edge. */
export const EAVES = { y: 2.0, r: 0.572 } as const;

const TAU = Math.PI * 2;
const SIDES = 48;
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * How far a point of the geometry moves up or down, metres. slope: rise of the ground along x and z of the pillar's frame. The vertex shader
 * in system.ts does the same.
 */
export function groundShift(slope: readonly [number, number], x: number, y: number, z: number): number {
  return (slope[0] * x + slope[1] * z) * (1 - clamp01((y - COURSE_M) / (HUG_M - COURSE_M)));
}

// ---- body

/** glow: how strongly the thing shines by itself after dark. */
interface Finish { readonly hex: number; readonly rough: number; readonly metal: number; readonly grain: number; readonly glow?: number }
const GRANITE: Finish = { hex: 0xb4afa6, rough: 0.84, metal: 0, grain: 1 };
const PALE_GRANITE: Finish = { hex: 0xc9c4ba, rough: 0.78, metal: 0, grain: 0.8 };
const BRONZE: Finish = { hex: 0x3a322d, rough: 0.46, metal: 0.45, grain: 0.12 };
const CHARCOAL: Finish = { hex: 0x2d2c2f, rough: 0.5, metal: 0.4, grain: 0.1 };
const BRASS: Finish = { hex: 0xb98d45, rough: 0.34, metal: 0.6, grain: 0 };
const GOLD: Finish = { hex: 0xd9a93f, rough: 0.28, metal: 0.6, grain: 0 };
const CRIMSON: Finish = { hex: 0x8b0029, rough: 0.42, metal: 0.12, grain: 0 };
const LAMP: Finish = { hex: 0xfff1d6, rough: 0.4, metal: 0, grain: 0, glow: 2.4 };

/** Light of the ring that reaches a point below the eaves: strong at the top, and soft down to the steps. */
export const spillAt = (y: number): number => (y > EAVES.y + 0.03 ? 0 : 0.92 * Math.exp((y - EAVES.y) * 1.25));

/** Daylight that reaches a corner: less near the ground and below the eaves. */
function shade(r: number, y: number, ny: number): number {
  let k = 1;
  if (ny < 0.5) k *= 0.72 + 0.28 * clamp01((y + 0.02) / 0.16);
  if (y < EAVES.y + 0.04 && y > 1.6 && r < EAVES.r - 0.01) k *= 1 - 0.4 * clamp01((y - 1.75) / 0.25);
  return ny < -0.5 ? k * 0.7 : k;
}

function finished(source: BufferGeometry, f: Finish, tint = 1): BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  if (g !== source) source.dispose();
  g.deleteAttribute('uv');
  const at = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const c = new Color(f.hex);
  const color = new Float32Array(at.count * 3);
  const look = new Float32Array(at.count * 3);
  const light = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) {
    const [x, y, z, ny] = [at.getX(i), at.getY(i), at.getZ(i), n.getY(i)];
    const k = tint * shade(Math.hypot(x, z), y, ny);
    color.set([c.r * k, c.g * k, c.b * k], i * 3);
    look.set([f.rough, f.metal, f.grain], i * 3);
    light.set([f.glow ?? 0, f.glow ? 0 : spillAt(y)], i * 2);
  }
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  g.setAttribute('aSurface', new Float32BufferAttribute(look, 3));
  g.setAttribute('aLight', new Float32BufferAttribute(light, 2));
  return g;
}

/** A turned part with crisp edges: every step of the outline, from the bottom to the top, is a surface of its own. */
function turned(f: Finish, outline: readonly (readonly [r: number, y: number])[], tint = 1, sides = SIDES): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  for (let i = 0; i + 1 < outline.length; i++) {
    const [[r0, y0], [r1, y1]] = [outline[i]!, outline[i + 1]!];
    const long = Math.hypot(r1 - r0, y1 - y0);
    if (long === 0) continue;
    const [out, up] = [(y1 - y0) / long, (r0 - r1) / long];
    const put = (r: number, y: number, k: number): void => {
      const a = (k / sides) * TAU;
      position.push(r * Math.sin(a), y, r * Math.cos(a));
      normal.push(out * Math.sin(a), up, out * Math.cos(a));
    };
    for (let k = 0; k < sides; k++) {
      if (r1 > 0) { put(r0, y0, k); put(r1, y1, k + 1); put(r1, y1, k); }
      if (r0 > 0) { put(r0, y0, k); put(r0, y0, k + 1); put(r1, y1, k + 1); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  return finished(g, f, tint);
}

/** A ring with a rounded front, of the given height, around the shaft. */
const ring = (f: Finish, r: number, low: number, high: number): BufferGeometry => {
  const soft = Math.min(0.006, (high - low) / 3);
  return turned(f, [[SHAFT_R_M - 0.002, low], [r - soft, low], [r, low + soft], [r, high - soft], [r - soft, high], [SHAFT_R_M - 0.002, high]]);
};

/** The curve of the roof, from the eaves to the neck of the finial. */
const ROOF: readonly (readonly [number, number])[] = Array.from({ length: 9 }, (_, i) => {
  const t = i / 8;
  // Nearly a cone, a little hollow like a sheet of metal that was drawn up.
  return [EAVES.r - 0.012 - (EAVES.r - 0.067) * t, 2.062 + 0.33 * (0.78 * t + 0.22 * t * t)] as const;
});

function joined(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error(MODULE_NAME + ': the parts of ' + name + ' do not fit together');
  for (const p of parts) p.dispose();
  g.name = MODULE_NAME + '.' + name;
  return g;
}

export function buildBody(): BufferGeometry {
  const R = BASE_R_M;
  const parts: BufferGeometry[] = [
    // Two round steps of granite.
    turned(GRANITE, [[R, -SKIRT_M], [R, COURSE_M - 0.012], [R - 0.012, COURSE_M], [0.52, COURSE_M]]),
    turned(PALE_GRANITE, [[0.535, COURSE_M - 0.02], [0.535, HUG_M - 0.01], [0.525, HUG_M], [0.44, HUG_M]]),
    // Cast foot of the shaft: a rounded moulding, a hollow, and a plain drum.
    turned(BRONZE, [[0.505, HUG_M], [0.512, 0.215], [0.512, 0.235], [0.5, 0.252], [0.482, 0.262], [0.472, 0.285], [0.47, 0.31], [0.47, 0.43]]),
    ring(BRASS, 0.482, 0.43, FRIEZE.low),
    ring(BRASS, 0.482, FRIEZE.high, FRIEZE.high + 0.022),
    // The shaft shows as a dark frame around the posters.
    turned(CHARCOAL, [[SHAFT_R_M, 0.42], [SHAFT_R_M, 1.99]]),
    ring(BRASS, 0.48, CROWN.low - 0.022, CROWN.low),
    ring(BRASS, 0.48, CROWN.high, CROWN.high + 0.018),
    // Eaves: a cove that carries the lamp ring, a brass lip, and the roof above.
    turned(BRONZE, [[SHAFT_R_M, CROWN.high + 0.018], [0.474, 1.985], [0.497, EAVES.y], [EAVES.r - 0.012, EAVES.y + 0.022]]),
    turned(LAMP, [[0.5, EAVES.y + 0.006], [0.504, EAVES.y - 0.01], [0.528, EAVES.y - 0.004], [0.533, EAVES.y + 0.014]]),
    turned(BRASS, [[EAVES.r - 0.016, EAVES.y + 0.02], [EAVES.r, EAVES.y + 0.026], [EAVES.r + 0.003, EAVES.y + 0.04], [EAVES.r, EAVES.y + 0.056], [EAVES.r - 0.014, EAVES.y + 0.063]]),
    finished(new LatheGeometry(ROOF.map(([r, y]) => new Vector2(r, y)), SIDES), BRONZE, 1.15),
    // A line of crimson around the roof, and the foot of the finial.
    turned(CRIMSON, [[0.402, 2.144], [0.399, 2.156], [0.366, 2.176], [0.361, 2.166]]),
    turned(BRASS, [[0.075, 2.375], [0.078, 2.392], [0.066, 2.404], [0.04, 2.41], [0.028, 2.43], [0.03, 2.442]], 1, 24),
    finished(new SphereGeometry(0.058, 24, 16).translate(0, 2.492, 0), GOLD),
    turned(GOLD, [[0.024, 2.54], [0.03, 2.552], [0.018, 2.566], [0.012, 2.585], [0.016, 2.597], [0.008, 2.61], [0, HEIGHT_M]], 1, 16),
  ];
  // Battens between the posters, with a brass stud at each end.
  for (let k = 0; k < 4; k++) {
    const turn = Math.PI / 4 + (k * Math.PI) / 2;
    parts.push(finished(new BoxGeometry(0.02, POSTER.high - POSTER.low + 0.05, 0.02).translate(0, (POSTER.high + POSTER.low) / 2, SHAFT_R_M).rotateY(turn), BRONZE, 1.2));
    for (const y of [POSTER.low - 0.012, POSTER.high + 0.012]) parts.push(finished(new SphereGeometry(0.014, 10, 8).translate(0, y, SHAFT_R_M + 0.008).rotateY(turn), BRASS));
  }
  // Standing seams on the roof.
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU;
    const [[r0, y0], [r1, y1]] = [ROOF[0]!, ROOF[8]!];
    const lean = Math.atan2(y1 - y0, r0 - r1);
    const seam = new BoxGeometry(0.012, 0.016, Math.hypot(r0 - r1, y1 - y0) - 0.03, 1, 1, 8);
    const at = seam.getAttribute('position');
    // Each piece follows the hollow of the roof.
    for (let i = 0; i < at.count; i++) { const t = clamp01(0.5 - at.getZ(i) / Math.hypot(r0 - r1, y1 - y0)); at.setY(i, at.getY(i) - 0.33 * 0.22 * (t - t * t)); }
    parts.push(finished(seam.rotateX(lean).translate(0, (y0 + y1) / 2, (r0 + r1) / 2).rotateY(a), CHARCOAL));
  }
  return joined(parts, 'body');
}

// ---- wrap

/** In aPanel, for whatever shows the same part of the atlas on every pillar. */
export const FIXED_PANEL = 4;

/** Part of a cylinder that shows a part of the atlas. from, arc: angles from +z towards +x. inset: pixels left out along the edges, so that nothing bleeds in. */
function sheet(panel: number, r: number, low: number, high: number, from: number, arc: number, sides: number, part: Part, insetX: number, insetY: number): BufferGeometry {
  const [x, y, w, h] = part;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const corner = (k: number, top: boolean): void => {
    const t = k / sides;
    const a = from + arc * t;
    position.push(r * Math.sin(a), top ? high : low, r * Math.cos(a));
    normal.push(Math.sin(a), 0, Math.cos(a));
    uv.push((x + insetX + (w - 2 * insetX) * t) / ATLAS_W, 1 - (top ? y + insetY : y + h - insetY) / ATLAS_H);
  };
  for (let k = 0; k < sides; k++) for (const [i, top] of [[k, false], [k + 1, false], [k + 1, true], [k, false], [k + 1, true], [k, true]] as const) corner(i, top);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('aPanel', new Float32BufferAttribute(new Float32Array(position.length / 3).fill(panel), 1));
  return g;
}

/** Four posters with the coordinates of the first one, which every pillar moves to its own set, then crown and lower band. */
export function buildWrap(): BufferGeometry {
  const parts = Array.from({ length: 4 }, (_, k) => sheet(k, POSTER.r, POSTER.low, POSTER.high, (k * Math.PI) / 2 - POSTER.arc / 2, POSTER.arc, 14, partOf(0), 1.5, 1.5));
  // The first words of the crown stand above the first poster.
  parts.push(sheet(FIXED_PANEL, CROWN.r, CROWN.low, CROWN.high, -Math.PI / 2, TAU, SIDES, CROWN_PART, 0, 1));
  parts.push(sheet(FIXED_PANEL, FRIEZE.r, FRIEZE.low, FRIEZE.high, 0, TAU, SIDES, FRIEZE_PART, 0, 1));
  return joined(parts, 'wrap');
}

// ---- ground

const POOL_RINGS = [0.5, BASE_R_M, 0.66, 0.78, 0.95, 1.16, 1.4, 1.64, BASE_R_M + POOL_REACH_M];
const POOL_SIDES = 40;

/**
 * One soft round sheet for each site, because the ground is a little different everywhere. aPart holds the number of the site, the shade by day
 * and the light after dark. ground: height of the ground at a point of a pillar's frame, seen from the height of that pillar.
 */
export function buildGround(ground: (index: number, u: number, v: number) => number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < PILLAR_COUNT; i++) {
    const first = position.length / 3;
    for (const r of POOL_RINGS) for (let k = 0; k < POOL_SIDES; k++) {
      const a = (k / POOL_SIDES) * TAU;
      const [x, z] = [r * Math.sin(a), r * Math.cos(a)];
      const off = Math.max(0, r - BASE_R_M);
      const edge = clamp01((1 - off / POOL_REACH_M) * 2.2);
      position.push(x, ground(i, x, z) + SHEET_M, z);
      normal.push(0, 1, 0);
      part.push(i, 0.5 * Math.exp(-off * 6.5) * edge, Math.exp(-((off / 0.62) ** 2)) * edge);
    }
    for (let j = 0; j + 1 < POOL_RINGS.length; j++) for (let k = 0; k < POOL_SIDES; k++) {
      const [a, b] = [first + j * POOL_SIDES + k, first + j * POOL_SIDES + ((k + 1) % POOL_SIDES)];
      index.push(a, a + POOL_SIDES, b, b, a + POOL_SIDES, b + POOL_SIDES);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
  g.setIndex(index);
  g.name = MODULE_NAME + '.ground';
  return g;
}
