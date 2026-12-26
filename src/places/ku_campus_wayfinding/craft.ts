/**
 * Geometry of the fingerposts, one geometry for each draw call:
 *   post    two round granite steps, dark bronze pole, light ring, crimson cap with a brass finial (vertex colours)
 *   arrow   one plate with a point, lettered on both sides, with the collar that holds it on the pole (atlas and vertex colours)
 *   ground  shade around every base, and the warm light on the ground after dark
 *
 * Metres, y = 0 on the ground below the axis. An arrow points along +x and has y = 0 at its middle. The lower step follows the slope of the ground,
 * see groundShift().
 */
import { BufferGeometry, Color, Float32BufferAttribute, Uint32BufferAttribute } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATLAS_H, ATLAS_W, CELL_H, CELL_W, TIP_X } from './atlas.ts';
import { BASE_R_M, MODULE_NAME, WAYFINDING_SITES } from './sites.ts';

export const HEIGHT_M = 3.12;
/** The base reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.14;
/** Top of the lower step. Up to here everything follows the ground, and from HUG_M, the top of the upper step, everything is level. */
export const COURSE_M = 0.1;
export const HUG_M = 0.185;
export const POLE_R_M = 0.046;
/** The ends of a collar stay clear of the pole at every angle, so that the two never cut into each other. */
export const COLLAR_R_M = 0.0505;
/** Middle of the light ring below the cap, and its radius. */
export const RING = { y: 2.905, r: 0.086 } as const;
/** The sheet with shade and light lies this far above the ground, and reaches this far beyond the base. */
export const SHEET_M = 0.01;
export const POOL_REACH_M = 0.66;

/** The plate: from inside the collar to the shoulder, to the point, half its height and half its thickness. */
export const PLATE = { from: 0.035, shoulder: 0.985, tip: 1.1, halfH: 0.088, halfT: 0.013 } as const;

const TAU = Math.PI * 2;
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * How far a point of the post moves up or down, metres. slope: rise of the ground along x and z. The vertex shader in system.ts does the same.
 */
export function groundShift(slope: readonly [number, number], x: number, y: number, z: number): number {
  return (slope[0] * x + slope[1] * z) * (1 - clamp01((y - COURSE_M) / (HUG_M - COURSE_M)));
}

// ---- post

/** glow: how strongly the thing shines by itself after dark. */
interface Finish { readonly hex: number; readonly rough: number; readonly metal: number; readonly grain: number; readonly glow?: number }
const GRANITE: Finish = { hex: 0xb4afa6, rough: 0.84, metal: 0, grain: 1 };
const PALE_GRANITE: Finish = { hex: 0xc9c4ba, rough: 0.78, metal: 0, grain: 0.8 };
const BRONZE: Finish = { hex: 0x3a322d, rough: 0.46, metal: 0.45, grain: 0.12 };
const BRASS: Finish = { hex: 0xb98d45, rough: 0.34, metal: 0.6, grain: 0 };
const CRIMSON: Finish = { hex: 0x8b0029, rough: 0.42, metal: 0.12, grain: 0 };
const LAMP: Finish = { hex: 0xfff1d6, rough: 0.4, metal: 0, grain: 0, glow: 2 };

/** Light of the ring that reaches a point of the post below it: strong at the top, and gone at the middle of the pole. */
export const spillAt = (y: number): number => (y > RING.y ? 0 : 0.6 * Math.exp((y - RING.y) * 2.4));

type Outline = readonly (readonly [r: number, y: number])[];

/** A turned part. Every step of the outline, from the bottom to the top, is a surface of its own, or all of them make one soft curve. */
function lathe(outline: Outline, sides: number, soft: boolean): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const across = outline.slice(1).map(([r1, y1], i) => {
    const [r0, y0] = outline[i]!;
    const long = Math.hypot(r1 - r0, y1 - y0);
    return [(y1 - y0) / long, (r0 - r1) / long] as const;
  });
  const between = (i: number): readonly [number, number] => {
    const [a, b] = [across[Math.max(0, i - 1)]!, across[Math.min(across.length - 1, i)]!];
    const long = Math.hypot(a[0] + b[0], a[1] + b[1]);
    return [(a[0] + b[0]) / long, (a[1] + b[1]) / long];
  };
  for (let i = 0; i < across.length; i++) {
    const [low, high] = soft ? [between(i), between(i + 1)] : [across[i]!, across[i]!];
    const put = (top: boolean, k: number): void => {
      const [r, y] = outline[top ? i + 1 : i]!;
      const [out, up] = top ? high : low;
      const a = (k / sides) * TAU;
      position.push(r * Math.sin(a), y, r * Math.cos(a));
      normal.push(out * Math.sin(a), up, out * Math.cos(a));
    };
    for (let k = 0; k < sides; k++) {
      if (outline[i + 1]![0] > 0) { put(false, k); put(true, k + 1); put(true, k); }
      if (outline[i]![0] > 0) { put(false, k); put(false, k + 1); put(true, k + 1); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  return g;
}

function turned(f: Finish, sides: number, outline: Outline, soft = false): BufferGeometry {
  const g = lathe(outline, sides, soft);
  const at = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const c = new Color(f.hex);
  const color = new Float32Array(at.count * 3);
  const look = new Float32Array(at.count * 3);
  const light = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i);
    // Less daylight reaches the sides close to the ground, and what looks down.
    const k = (n.getY(i) < 0.5 ? 0.72 + 0.28 * clamp01((y + 0.02) / 0.16) : 1) * (n.getY(i) < -0.5 ? 0.7 : 1);
    color.set([c.r * k, c.g * k, c.b * k], i * 3);
    look.set([f.rough, f.metal, f.grain], i * 3);
    light.set([f.glow ?? 0, f.glow ? 0 : spillAt(y)], i * 2);
  }
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  g.setAttribute('aSurface', new Float32BufferAttribute(look, 3));
  g.setAttribute('aLight', new Float32BufferAttribute(light, 2));
  return g;
}

function joined(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error(MODULE_NAME + ': the parts of ' + name + ' do not fit together');
  for (const p of parts) p.dispose();
  g.name = MODULE_NAME + '.' + name;
  return g;
}

export function buildPost(): BufferGeometry {
  const R = BASE_R_M;
  return joined([
    turned(GRANITE, 20, [[R, -SKIRT_M], [R, COURSE_M - 0.014], [R - 0.014, COURSE_M], [0.2, COURSE_M]]),
    turned(PALE_GRANITE, 16, [[0.215, COURSE_M - 0.02], [0.215, HUG_M - 0.012], [0.203, HUG_M], [0.09, HUG_M]]),
    // Cast foot, then the pole up to the lamp.
    turned(BRONZE, 12, [[0.105, HUG_M], [0.1, 0.215], [0.05, 0.28]]),
    turned(BRONZE, 12, [[POLE_R_M + 0.004, 0.25], [POLE_R_M, RING.y]]),
    turned(BRASS, 12, [[0.052, 0.272], [0.066, 0.287], [0.048, 0.302]], true),
    turned(LAMP, 14, [[POLE_R_M, RING.y - 0.02], [RING.r, RING.y - 0.012], [RING.r, RING.y + 0.014]], true),
    // The cap sits on the ring like a hat.
    turned(CRIMSON, 14, [[RING.r - 0.01, 2.917], [0.118, 2.921], [0.12, 2.944]]),
    turned(CRIMSON, 14, [[0.12, 2.944], [0.098, 2.99], [0.03, 3.028]], true),
    turned(BRASS, 8, [[0.016, 3.022], [0.034, 3.062], [0, HEIGHT_M]], true),
  ], 'post');
}

// ---- arrow

/** Pixels left out along the upper and lower edge of a cell, so that the neighbours do not bleed in. */
const INSET = 1;

/** The uv coordinates are those of the first cell of the atlas. Every instance moves them to its own. */
export function buildArrow(): BufferGeometry {
  const { from, shoulder, tip, halfH, halfT } = PLATE;
  const brass = new Color(BRASS.hex);
  const bronze = new Color(BRONZE.hex);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const look: number[] = [];
  /** paint: the colour of what is not lettered. */
  const put = (p: readonly [number, number, number], n: readonly [number, number, number], px: readonly [number, number], paint: Color | null): void => {
    position.push(...p);
    normal.push(...n);
    uv.push(px[0] / ATLAS_W, 1 - px[1] / ATLAS_H);
    look.push(paint?.r ?? 0, paint?.g ?? 0, paint?.b ?? 0, paint ? 1 : 0);
  };
  const [top, bottom] = [INSET, CELL_H - INSET];
  // Front and back. On both of them the lettering runs from left to right as seen by the reader, and the chevron follows the point.
  for (const side of [1, -1] as const) {
    const z = side * halfT;
    const face = [0, 0, side] as const;
    const [atPole, atShoulder] = side > 0 ? [0, TIP_X] : [TIP_X, 0];
    const quad = [
      [[from, -halfH, z], [atPole, bottom]], [[shoulder, -halfH, z], [atShoulder, bottom]], [[shoulder, halfH, z], [atShoulder, top]], [[from, halfH, z], [atPole, top]],
    ] as const;
    const point = [
      [[shoulder, -halfH, z], [TIP_X, bottom]], [[tip, 0, z], [CELL_W - INSET, CELL_H / 2]], [[shoulder, halfH, z], [TIP_X, top]],
    ] as const;
    const order = side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) put(quad[i]![0], face, quad[i]![1], null);
    for (const i of side > 0 ? [0, 1, 2] : [0, 2, 1]) put(point[i]![0], face, point[i]![1], null);
  }
  // Brass edge around the plate. The end inside the collar stays open.
  const outline = [[from, -halfH], [shoulder, -halfH], [tip, 0], [shoulder, halfH], [from, halfH]] as const;
  for (let i = 0; i + 1 < outline.length; i++) {
    const [[x0, y0], [x1, y1]] = [outline[i]!, outline[i + 1]!];
    const long = Math.hypot(x1 - x0, y1 - y0);
    const n = [(y1 - y0) / long, (x0 - x1) / long, 0] as const;
    const corners = [[x0, y0, halfT], [x0, y0, -halfT], [x1, y1, -halfT], [x1, y1, halfT]] as const;
    for (const k of [0, 1, 2, 0, 2, 3]) put(corners[k]!, n, [0, 0], brass);
  }
  const collar = lathe([[COLLAR_R_M, -0.078], [0.064, 0], [COLLAR_R_M, 0.078]], 10, true);
  const [p, q] = [collar.getAttribute('position'), collar.getAttribute('normal')];
  for (let i = 0; i < p.count; i++) put([p.getX(i), p.getY(i), p.getZ(i)], [q.getX(i), q.getY(i), q.getZ(i)], [0, 0], bronze);
  collar.dispose();

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('aLook', new Float32BufferAttribute(look, 4));
  g.name = MODULE_NAME + '.arrow';
  return g;
}

// ---- ground

const POOL_RINGS = [BASE_R_M - 0.05, BASE_R_M + 0.08, BASE_R_M + 0.3, BASE_R_M + POOL_REACH_M];
const POOL_SIDES = 14;
/** How many numbers of the index belong to the sheet of one post. */
export const POOL_INDICES = (POOL_RINGS.length - 1) * POOL_SIDES * 6;

/**
 * One soft round sheet for each post, laid on the ground as it is there, in the coordinates of the map. aPart holds the shade by day and the light
 * after dark. The sheets lie one after the other in the index, so that the system can leave some out. ground: height of the ground on the map.
 */
export function buildGround(ground: (x: number, z: number) => number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  for (const at of WAYFINDING_SITES) {
    const first = position.length / 3;
    for (const r of POOL_RINGS) for (let k = 0; k < POOL_SIDES; k++) {
      const a = (k / POOL_SIDES) * TAU;
      const [x, z] = [at.x + r * Math.sin(a), at.z + r * Math.cos(a)];
      const off = Math.max(0, r - BASE_R_M);
      const edge = clamp01((1 - off / POOL_REACH_M) * 2);
      position.push(x, ground(x, z) + SHEET_M, z);
      normal.push(0, 1, 0);
      part.push(0.42 * Math.exp(-off * 6) * edge, Math.exp(-((off / 0.42) ** 2)) * edge);
    }
    for (let j = 0; j + 1 < POOL_RINGS.length; j++) for (let k = 0; k < POOL_SIDES; k++) {
      const [a, b] = [first + j * POOL_SIDES + k, first + j * POOL_SIDES + ((k + 1) % POOL_SIDES)];
      index.push(a, a + POOL_SIDES, b, b, a + POOL_SIDES, b + POOL_SIDES);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('aPart', new Float32BufferAttribute(part, 2));
  g.setIndex(new Uint32BufferAttribute(index, 1));
  g.name = MODULE_NAME + '.ground';
  return g;
}
