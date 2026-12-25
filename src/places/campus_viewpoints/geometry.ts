/**
 * Shapes and lettering of 'campus_viewpoints', metres:
 *   buildStone      a sloped granite marker, and the granite collar around the medallion. +z points at the visitor.
 *   buildPlates     the sign on the slope, and the enamel arrow on the collar that points into the view. Same frame.
 *   buildMedallion  the brass compass in the ground. Its origin is its own middle, and -z is north.
 *   createSignAtlas one picture of 1024 x 512 with five signs, the four letters of the compass and two plain fields.
 */
import { BufferGeometry, CanvasTexture, Color, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MEDALLION_V_M, STONE_V_M, VIEW_COUNT } from './sites.ts';

type V = readonly [number, number, number];
type Uv = readonly [number, number];

/** How far stone and collar reach below the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.35;
/** Highest point of the marker. */
export const STONE_HEIGHT_M = 1.06;
export const COLLAR_R_M = 0.7;
/** Outer radius of the brass. */
export const MEDALLION_R_M = 0.57;
/** Top of the collar above the origin. */
export const COLLAR_TOP_M = 0.022;

const GRANITE = 0xb9b4aa;
const GRANITE_LIGHT = 0xcdc8be;
const GRANITE_DARK = 0x8d8880;
const CRIMSON = 0x8b0029;
const BRONZE = 0x3b2a1c;
const BRASS = 0xd9ab55;
const BRASS_LIGHT = 0xf0ca7c;
const BRASS_DARK = 0x9a6f2c;
const PATINA = 0x54401f;

// ---- atlas layout

export const ATLAS_W = 1024;
export const ATLAS_H = 512;
export const CELL_W = 512;
export const CELL_H = 168;
/** Part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const signCell = (i: number): Part => [(i % 2) * CELL_W, Math.floor(i / 2) * CELL_H, CELL_W, CELL_H];
const SPARE = signCell(VIEW_COUNT);
export const LETTERS = ['북', '동', '남', '서'] as const;
export const letterPart = (i: number): Part => [SPARE[0] + i * 96, SPARE[1] + 36, 96, 96];
export const WHITE_PART: Part = [SPARE[0] + 384, SPARE[1], 64, CELL_H];
export const CRIMSON_PART: Part = [SPARE[0] + 448, SPARE[1], 64, CELL_H];

/** Corners of a part as texture coordinates, u to the right and v up. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_W, u1: (x + w - inset) / ATLAS_W, v0: 1 - (y + h - inset) / ATLAS_H, v1: 1 - (y + inset) / ATLAS_H };
}
const middleUv = ([x, y, w, h]: Part): Uv => [(x + w / 2) / ATLAS_W, 1 - (y + h / 2) / ATLAS_H];
/** From the first sign to sign i, in texture coordinates. */
export const signShift = (i: number): Uv => [((i % 2) * CELL_W) / ATLAS_W, (-Math.floor(i / 2) * CELL_H) / ATLAS_H];

// ---- shapes

/** Repeatable noise in -1..1 for a point of a lattice. */
function lattice(i: number, k: number, seed: number): number {
  let h = Math.imul(i + 71, 374761393) ^ Math.imul(k + 13, 668265263) ^ Math.imul(seed + 5, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
}

/** Broken stone: broad hollows with fine chips on them, -1..1. */
function broken(u: number, v: number, seed: number): number {
  const [i, k] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [u - i, v - k];
  const mix = (p: number, q: number, t: number): number => p + (q - p) * t * t * (3 - 2 * t);
  const broad = mix(mix(lattice(i, k, seed), lattice(i + 1, k, seed), a), mix(lattice(i, k + 1, seed), lattice(i + 1, k + 1, seed), a), b);
  return broad * 0.72 + lattice(Math.round(u * 8), Math.round(v * 8), seed + 3) * 0.28;
}

/** Collects triangles without shared corners, each with a flat normal, a colour and a texture coordinate. */
class Mould {
  readonly #p: number[] = [];
  readonly #n: number[] = [];
  readonly #c: number[] = [];
  readonly #uv: number[] = [];
  readonly #extra: number[] = [];
  readonly #tone = new Color();
  /** Written into the attribute 'aSign' of everything that follows. */
  sign = 0;
  /** Texture coordinate of everything that has none of its own. */
  plain: Uv = [0, 0];

  /** Corners run counter-clockwise as seen from the front. */
  tri(a: V, b: V, c: V, hex: number, uv: readonly [Uv, Uv, Uv] = [this.plain, this.plain, this.plain], shade = 1): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const l = Math.hypot(...n);
    if (l < 1e-9) return;
    this.#tone.setHex(hex).multiplyScalar(shade);
    [a, b, c].forEach((q, i) => {
      this.#p.push(...q);
      this.#n.push(n[0] / l, n[1] / l, n[2] / l);
      this.#c.push(this.#tone.r, this.#tone.g, this.#tone.b);
      this.#uv.push(...uv[i]!);
      this.#extra.push(this.sign);
    });
  }

  quad(a: V, b: V, c: V, d: V, hex: number, uv?: readonly [Uv, Uv, Uv, Uv], shade = 1): void {
    this.tri(a, b, c, hex, uv && [uv[0], uv[1], uv[2]], shade);
    this.tri(a, c, d, hex, uv && [uv[0], uv[2], uv[3]], shade);
  }

  /** A face split by hand: its border is dressed flat, the field inside is broken stone that stands out by up to depth. */
  rough(a: V, b: V, c: V, d: V, nu: number, nv: number, depth: number, hex: number, seed: number): void {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]] as const;
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]] as const;
    const l = Math.hypot(...n);
    const at = (i: number, k: number): V => {
      const u = i / nu;
      const v = k / nv;
      const out = i <= 0 || k <= 0 || i >= nu || k >= nv ? 0 : (depth * (0.55 + 0.45 * broken(i / 3.3, k / 3.3, seed))) / l;
      const on = (j: 0 | 1 | 2): number => (a[j] * (1 - u) + b[j] * u) * (1 - v) + (d[j] * (1 - u) + c[j] * u) * v + n[j] * out;
      return [on(0), on(1), on(2)];
    };
    for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) {
      this.quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1), hex, undefined, 0.96 + 0.03 * lattice(i, k, seed + 9));
    }
  }

  /** A block with a dressed bevel along its upper edges. */
  block(w: number, d: number, y0: number, y1: number, z: number, bevel: number, hex: number, top = hex): void {
    const ring = (x: number, y: number, q: number): V[] => [[-x, y, z + q], [x, y, z + q], [x, y, z - q], [-x, y, z - q]];
    const [low, high, lid] = [ring(w, y0, d), ring(w, y1 - bevel, d), ring(w - bevel, y1, d - bevel)];
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      this.quad(low[i]!, low[k]!, high[k]!, high[i]!, hex);
      this.quad(high[i]!, high[k]!, lid[k]!, lid[i]!, top);
    }
    this.quad(lid[0]!, lid[1]!, lid[2]!, lid[3]!, top);
  }

  /** A band between two circles around (0, z), inner circle first. */
  band(r0: number, y0: number, r1: number, y1: number, z: number, hex: number, steps = 64): void {
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(i / steps) * Math.PI * 2, ((i + 1) / steps) * Math.PI * 2];
      const on = (r: number, y: number, t: number): V => [Math.sin(t) * r, y, z + Math.cos(t) * r];
      this.quad(on(r0, y0, a), on(r1, y1, a), on(r1, y1, b), on(r0, y0, b), hex);
    }
  }

  build(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = name;
    g.setAttribute('position', new Float32BufferAttribute(this.#p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.#n, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.#c, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.#uv, 2));
    g.setAttribute('aSign', new Float32BufferAttribute(this.#extra, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** The slope of the marker, from its lower edge near the visitor to its upper edge at the back. */
const HALF_TOP = 0.6;
const LOW: Uv = [0.62, STONE_V_M + 0.25];
const HIGH: Uv = [1.03, STONE_V_M - 0.21];
const SLOPE_L = Math.hypot(HIGH[0] - LOW[0], HIGH[1] - LOW[1]);
/** A point on the slope: u to the right, t metres up from the lower edge, lift metres above the stone. */
function onSlope(u: number, t: number, lift = 0): V {
  const [dy, dz] = [(HIGH[0] - LOW[0]) / SLOPE_L, (HIGH[1] - LOW[1]) / SLOPE_L];
  return [u, LOW[0] + dy * t - dz * lift, LOW[1] + dz * t + dy * lift];
}
const SIGN_W = 1.02;
const SIGN_H = (SIGN_W * CELL_H) / CELL_W;
const SIGN_T = (SLOPE_L - SIGN_H) / 2 + 0.01;

export function buildStone(): BufferGeometry {
  const m = new Mould();
  const z = STONE_V_M;
  // Plinth.
  m.block(0.7, 0.36, -SKIRT_M, 0.13, z, 0.025, GRANITE_DARK, GRANITE);
  // Body: broken faces between dressed borders, wider at the foot.
  const y = 0.13;
  const [w, front, back] = [0.63, z + 0.28, z - 0.25];
  const foot = { fl: [-w, y, front] as V, fr: [w, y, front] as V, br: [w, y, back] as V, bl: [-w, y, back] as V };
  const head = { fl: [-HALF_TOP, LOW[0], LOW[1]] as V, fr: [HALF_TOP, LOW[0], LOW[1]] as V, br: [HALF_TOP, HIGH[0], HIGH[1]] as V, bl: [-HALF_TOP, HIGH[0], HIGH[1]] as V };
  m.rough(foot.fl, foot.fr, head.fr, head.fl, 30, 12, 0.034, GRANITE, 1);
  m.rough(foot.fr, foot.br, head.br, head.fr, 13, 16, 0.034, GRANITE, 2);
  m.rough(foot.br, foot.bl, head.bl, head.br, 30, 20, 0.036, GRANITE, 3);
  m.rough(foot.bl, foot.fl, head.fl, head.bl, 13, 16, 0.034, GRANITE, 4);
  // Polished slab on the slope, 3 cm thick, a little wider than the body.
  const lid = 0.03;
  const [s, t0, t1] = [HALF_TOP + 0.03, -0.03, SLOPE_L + 0.03];
  const under = [onSlope(-s, t0), onSlope(s, t0), onSlope(s, t1), onSlope(-s, t1)] as const;
  const over = [onSlope(-s, t0, lid), onSlope(s, t0, lid), onSlope(s, t1, lid), onSlope(-s, t1, lid)] as const;
  for (let i = 0; i < 4; i++) m.quad(under[i]!, under[(i + 1) % 4]!, over[(i + 1) % 4]!, over[i]!, GRANITE_LIGHT);
  m.quad(under[3], under[2], under[1], under[0], GRANITE_DARK);
  m.quad(...over, GRANITE_LIGHT);
  // Bronze frame of the sign and a crimson inlay below it.
  const bar = (u0: number, u1: number, a: number, b: number, h: number, hex: number): void => {
    const low = [onSlope(u0, a, lid), onSlope(u1, a, lid), onSlope(u1, b, lid), onSlope(u0, b, lid)] as const;
    const top = [onSlope(u0, a, lid + h), onSlope(u1, a, lid + h), onSlope(u1, b, lid + h), onSlope(u0, b, lid + h)] as const;
    for (let i = 0; i < 4; i++) m.quad(low[i]!, low[(i + 1) % 4]!, top[(i + 1) % 4]!, top[i]!, hex);
    m.quad(...top, hex);
  };
  const [half, e] = [SIGN_W / 2, 0.014];
  bar(-half - e, half + e, SIGN_T - e, SIGN_T, 0.014, BRONZE);
  bar(-half - e, half + e, SIGN_T + SIGN_H, SIGN_T + SIGN_H + e, 0.014, BRONZE);
  bar(-half - e, -half, SIGN_T, SIGN_T + SIGN_H, 0.014, BRONZE);
  bar(half, half + e, SIGN_T, SIGN_T + SIGN_H, 0.014, BRONZE);
  bar(-half - e, half + e, SIGN_T - e - 0.05, SIGN_T - e - 0.03, 0.003, CRIMSON);
  // Collar of the medallion.
  const c = MEDALLION_V_M;
  m.band(MEDALLION_R_M, COLLAR_TOP_M, COLLAR_R_M - 0.012, COLLAR_TOP_M, c, GRANITE_LIGHT);
  m.band(COLLAR_R_M - 0.012, COLLAR_TOP_M, COLLAR_R_M, COLLAR_TOP_M - 0.012, c, GRANITE_LIGHT);
  m.band(COLLAR_R_M, COLLAR_TOP_M - 0.012, COLLAR_R_M, -SKIRT_M, c, GRANITE_DARK);
  return m.build('campus_viewpoints.stone');
}

export function buildPlates(): BufferGeometry {
  const m = new Mould();
  m.sign = 1;
  const { u0, u1, v0, v1 } = partUv(signCell(0));
  const half = SIGN_W / 2;
  const lift = 0.038;
  m.quad(onSlope(-half, SIGN_T, lift), onSlope(half, SIGN_T, lift), onSlope(half, SIGN_T + SIGN_H, lift), onSlope(-half, SIGN_T + SIGN_H, lift), 0xffffff, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  // The arrow lies on the collar on the side of the view.
  m.sign = 0;
  m.plain = middleUv(CRIMSON_PART);
  const y = COLLAR_TOP_M + 0.004;
  const [tip, tail] = [MEDALLION_V_M - COLLAR_R_M + 0.02, MEDALLION_V_M - MEDALLION_R_M - 0.012];
  m.tri([0, y, tip], [-0.085, y, tail], [0.085, y, tail], 0xffffff);
  return m.build('campus_viewpoints.plates');
}

export function buildMedallion(): BufferGeometry {
  const m = new Mould();
  m.plain = middleUv(WHITE_PART);
  const at = (r: number, t: number, y: number): V => [Math.sin(t) * r, y, -Math.cos(t) * r];
  const [bed, rim] = [0.01, 0.026];
  // Dark bed, bright rim and an inner ring.
  m.band(0, bed, 0.525, bed, 0, PATINA, 48);
  m.band(0.525, bed, 0.531, rim, 0, BRASS_DARK);
  m.band(0.531, rim, 0.562, rim, 0, BRASS);
  m.band(0.562, rim, MEDALLION_R_M, COLLAR_TOP_M - 0.004, 0, BRASS_LIGHT);
  m.band(0.335, bed, 0.34, 0.017, 0, BRASS_DARK);
  m.band(0.34, 0.017, 0.352, 0.017, 0, BRASS);
  m.band(0.352, 0.017, 0.357, bed, 0, BRASS_DARK);
  // A mark every five degrees, longer every fifteen. The letters stand between them and the ring.
  for (let i = 0; i < 72; i++) {
    const t = (i * Math.PI) / 36;
    const long = i % 3 === 0;
    const [r0, w] = [long ? 0.487 : 0.503, long ? 0.0045 : 0.0025];
    const side = (r: number, k: number): V => { const [x, , z] = at(r, t, 0); return [x + Math.cos(t) * w * k, 0.016, z + Math.sin(t) * w * k]; };
    m.quad(side(r0, -1), side(r0, 1), side(0.519, 1), side(0.519, -1), BRASS);
  }
  // Rose of sixteen points, each with a bright and a dark side.
  for (const [count, turn, length, waist, height] of [[8, Math.PI / 8, 0.2, 0.075, 0.021], [4, Math.PI / 4, 0.262, 0.082, 0.027], [4, 0, 0.325, 0.09, 0.034]] as const) {
    for (let i = 0; i < count; i++) {
      const t = turn + (i * Math.PI * 2) / count;
      const spread = Math.PI / (count === 8 ? 16 : 4);
      const [tip, mid] = [at(length, t, bed + 0.002), [0, height, 0] as V];
      m.tri(mid, tip, at(waist, t - spread, bed + 0.002), BRASS_LIGHT);
      m.tri(mid, at(waist, t + spread, bed + 0.002), tip, BRASS_DARK);
    }
  }
  m.band(0, 0.044, 0.018, 0.041, 0, BRASS_LIGHT, 24);
  m.band(0.018, 0.041, 0.034, 0.03, 0, BRASS, 24);
  m.band(0.034, 0.03, 0.038, 0.016, 0, BRASS_DARK, 24);
  // The four letters lie in the dark bed, painted in brass. Their heads point outwards.
  LETTERS.forEach((_, i) => {
    const t = (i * Math.PI) / 2;
    const { u0, u1, v0, v1 } = partUv(letterPart(i));
    const s = 0.056;
    const [c, q] = [Math.cos(t), Math.sin(t)];
    const [x, , z] = at(0.42, t, 0);
    const on = (u: number, v: number): V => [x + u * c + v * q, 0.0115, z + u * q - v * c];
    m.quad(on(-s, -s), on(s, -s), on(s, s), on(-s, s), 0xffffff, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  });
  return m.build('campus_viewpoints.medallion');
}

// ---- lettering

export interface SignText {
  readonly name: string;
  /** Direction of the view. */
  readonly direction: string;
  readonly height: string;
}
type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = { readonly canvas: OffscreenCanvas | HTMLCanvasElement; readonly g: Canvas2D };

/** Fonts of the user interface first, then what common systems have. */
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

function surface(): Surface | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(ATLAS_W, ATLAS_H);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_W;
    canvas.height = ATLAS_H;
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}

function paint(g: Canvas2D, signs: readonly SignText[]): void {
  const fill = (color: string, [x, y, w, h]: Part): void => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  const write = (text: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign, width: number): void => {
    g.font = font;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(text, x, y, width);
  };
  fill('#2a1f17', [0, 0, ATLAS_W, ATLAS_H]);
  signs.forEach((s, i) => {
    const [x, y, w, h] = signCell(i);
    fill('#8b0029', [x + 22, y + 26, 7, h - 52]);
    write(s.name, x + 48, y + 58, '800 40px ' + SERIF, '#f6f1e7', 'left', w - 72);
    fill('#7d6a4c', [x + 48, y + 93, w - 72, 2]);
    write(s.direction, x + 48, y + 124, '600 25px ' + SANS, '#ecd6a4', 'left', 270);
    write(s.height, x + w - 24, y + 124, '600 25px ' + SANS, '#ecd6a4', 'right', 180);
  });
  fill('#ffffff', [SPARE[0], SPARE[1], 448, CELL_H]);
  fill('#a3102f', CRIMSON_PART);
  LETTERS.forEach((letter, i) => {
    const [x, y, w, h] = letterPart(i);
    fill('#54401f', [x, y, w, h]);
    write(letter, x + w / 2, y + h / 2 + 4, '800 80px ' + SERIF, '#f6d48c', 'center', w);
  });
}

export interface SignAtlas {
  readonly map: Texture;
  /** True when the picture is really drawn, false for the plain stand-in. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}

export function createSignAtlas(signs: readonly SignText[]): SignAtlas {
  const art = surface();
  const map = art
    ? new CanvasTexture(art.canvas as HTMLCanvasElement)
    : new DataTexture(new Uint8Array([200, 190, 170, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  map.name = 'campus_viewpoints.atlas';
  map.colorSpace = SRGBColorSpace;
  if (art) {
    paint(art.g, signs);
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 8;
  }
  map.needsUpdate = true;
  return {
    map,
    painted: art !== null,
    repaint() {
      if (!art) return;
      paint(art.g, signs);
      map.needsUpdate = true;
    },
  };
}
