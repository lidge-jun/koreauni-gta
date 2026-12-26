/**
 * Geometry of a name stone, one geometry for each draw call:
 *   body     two granite steps, the tapered stone with its crimson and brass bands, frame of the plate, planters, uplight (vertex colours)
 *   plaques  the polished plate (atlas)
 *   ground   shade around the base, and the warm light on the ground after dark
 *
 * Metres, feet at y = 0, the reader on the side of +z. The lowest step follows the slope of the ground, see groundShift().
 */
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, PlaneGeometry, Vector3 } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATLAS_H, ATLAS_W, PLATE_PART } from './plaque.ts';
import { HALF_D_M, HALF_W_M, MODULE_NAME, MONOLITH_COUNT } from './sites.ts';

export const MONOLITH_H_M = 1.48;
/** The base reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.15;
/** Top of the lower step. Up to here everything follows the ground, and from HUG_M, the top of the upper step, everything is level. */
export const COURSE_M = 0.1;
export const HUG_M = 0.2;
/** The sheet with shade and light lies this far above the ground. */
export const SHEET_M = 0.008;
/** The shade and the light on the ground reach this far beyond the sides, the front and the back of the base. */
export const POOL_REACH = { side: 0.8, front: 1.3, back: 0.5 } as const;

/** The tapered stone: half width and half depth at its foot and at its shoulder. */
export const STONE = { foot: 0.26, shoulder: 1.41, w0: 0.505, w1: 0.47, d0: 0.135, d1: 0.103 } as const;
/** The plate on the front of the stone, which leans back with it. */
export const PLATE = { y: 0.845, w: 0.9, h: (0.9 * PLATE_PART[3]) / PLATE_PART[2], out: 0.0125 } as const;
/** The strip light on the upper step: half its length, its height and its distance from the middle. */
export const UPLIGHT = { half: 0.36, y: 0.226, z: 0.212 } as const;

export type Corners = readonly [backLeft: number, backRight: number, frontLeft: number, frontRight: number];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * How far a point of the geometry moves up or down, metres. corners: height of the ground below the four corners of the base, seen from the
 * height of the stone. The vertex shader in system.ts does the same.
 */
export function groundShift(corners: Corners, x: number, y: number, z: number): number {
  const s = x / HALF_W_M / 2 + 0.5;
  const t = z / HALF_D_M / 2 + 0.5;
  return mix(mix(corners[0], corners[1], s), mix(corners[2], corners[3], s), t) * (1 - clamp01((y - COURSE_M) / (HUG_M - COURSE_M)));
}

/** Half width and half depth of the stone at a height. */
export function sectionAt(y: number): readonly [halfW: number, halfD: number] {
  const t = (y - STONE.foot) / (STONE.shoulder - STONE.foot);
  return [mix(STONE.w0, STONE.w1, t), mix(STONE.d0, STONE.d1, t)];
}
/** How far the front of the stone leans back, radians. */
export const LEAN = Math.atan((STONE.d0 - STONE.d1) / (STONE.shoulder - STONE.foot));

// ---- body

/** glow: how strongly the thing shines by itself after dark. */
interface Finish { readonly hex: number; readonly rough: number; readonly metal: number; readonly grain: number; readonly glow?: number }
const GRANITE: Finish = { hex: 0xaba69d, rough: 0.86, metal: 0, grain: 1 };
const PALE_GRANITE: Finish = { hex: 0xc3beb4, rough: 0.8, metal: 0, grain: 0.9 };
const STELE: Finish = { hex: 0xcfcac0, rough: 0.72, metal: 0, grain: 0.85 };
const CRIMSON: Finish = { hex: 0x8b0029, rough: 0.4, metal: 0.1, grain: 0 };
const BRASS: Finish = { hex: 0xb98d45, rough: 0.34, metal: 0.7, grain: 0 };
const POLISHED: Finish = { hex: 0x1c1a1d, rough: 0.24, metal: 0, grain: 0.3 };
const LAMP: Finish = { hex: 0xfff0d2, rough: 0.35, metal: 0, grain: 0, glow: 2.4 };
const SOIL: Finish = { hex: 0x3a2a1e, rough: 1, metal: 0, grain: 0.6 };
const SHRUB: Finish = { hex: 0x1f3a1c, rough: 0.95, metal: 0, grain: 0.5 };

/** Steady numbers from 0 to 1 that look random. */
const scatter = (i: number): number => { const n = Math.sin(i * 127.1 + 11.7) * 43758.5453; return n - Math.floor(n); };

/** Daylight that reaches a corner: less near the ground, on the steps beside the stone and on faces that look down. */
function shade(y: number, ny: number): number {
  const k = ny < 0.5 ? 0.7 + 0.3 * clamp01((y + 0.02) / 0.18) : 1;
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
  const look = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) {
    const k = tint * shade(at.getY(i), n.getY(i));
    color.set([c.r * k, c.g * k, c.b * k], i * 3);
    look.set([f.rough, f.metal, f.grain, f.glow ?? 0], i * 4);
  }
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  g.setAttribute('aSurface', new Float32BufferAttribute(look, 4));
  return g;
}

/** A block between two heights with a small chamfer. */
const block = (f: Finish, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, bevel: number, tint = 1): BufferGeometry =>
  finished(new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 1, bevel).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), f, tint);

/** A piece of the tapered stone that stands out from it by some millimetres. */
function course(f: Finish, y0: number, y1: number, out: number, bevel: number): BufferGeometry {
  const g = new RoundedBoxGeometry(2, y1 - y0, 2, 1, bevel).translate(0, (y0 + y1) / 2, 0).toNonIndexed();
  const at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i);
    const [w, d] = sectionAt(y);
    // The corners of the unit box carry the chamfer, which keeps its size on every side.
    const pull = (v: number, half: number): number => Math.sign(v) * (half + out - (1 - Math.abs(v)));
    at.setXYZ(i, pull(at.getX(i), w), y, pull(at.getZ(i), d));
  }
  g.computeVertexNormals();
  return finished(g, f);
}

/** Lays a thing that was made around the origin, front towards +z, on the leaning front of the stone. */
const onFront = (g: BufferGeometry, y: number, out: number): BufferGeometry => g.rotateX(-LEAN).translate(0, y, sectionAt(y)[1] + out);

/** The cap: a slab with a low hipped roof. */
function cap(): BufferGeometry {
  const g = new BoxGeometry(2, MONOLITH_H_M - 1.4, 2, 1, 2, 1).translate(0, (MONOLITH_H_M + 1.4) / 2, 0).toNonIndexed();
  const at = g.getAttribute('position');
  const [w, d] = sectionAt(STONE.shoulder);
  for (let i = 0; i < at.count; i++) {
    const top = at.getY(i) > MONOLITH_H_M - 1e-4;
    at.setX(i, Math.sign(at.getX(i)) * (top ? w - 0.055 : w + 0.022));
    at.setZ(i, Math.sign(at.getZ(i)) * (top ? 0.03 : d + 0.022));
  }
  g.computeVertexNormals();
  return finished(g, PALE_GRANITE, 1.04);
}

/** A granite trough with clipped box and small crimson and ivory blossoms. */
function planter(side: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const [x0, x1, y0, y1] = [side > 0 ? 0.555 : -0.752, side > 0 ? 0.752 : -0.555, HUG_M, 0.335];
  const mid = (x0 + x1) / 2;
  out.push(block(GRANITE, x0, x1, y0, y1, -0.185, 0.185, 0.01, 1.04));
  out.push(block(PALE_GRANITE, x0 - 0.008, x1 + 0.008, y1 - 0.03, y1, -0.193, 0.193, 0.007));
  out.push(finished(new BoxGeometry(x1 - x0 - 0.045, 0.006, 0.325).translate(mid, y1 + 0.001, 0), SOIL));
  for (const [n, z] of [-0.088, 0.088].entries()) {
    const middle = new Vector3(mid, y1 + 0.052, z);
    out.push(finished(new IcosahedronGeometry(0.078, 1).translate(middle.x, middle.y, middle.z), SHRUB));
    // Leaves in an even spiral over the ball, each turned a little out of it.
    const leaves = 96;
    for (let i = 0; i < leaves; i++) {
      const h = 1 - (1.5 * (i + 0.5)) / leaves;
      const a = i * 2.39996 + n;
      const dir = new Vector3(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h));
      const seed = i + n * 97 + (side > 0 ? 400 : 0);
      const [w, l] = [0.012 + 0.005 * scatter(seed), 0.021 + 0.008 * scatter(seed + 500)];
      const leaf = new BufferGeometry();
      leaf.setAttribute('position', new Float32BufferAttribute([0, -l, 0, w, 0, 0.005, 0, l, 0, 0, -l, 0, 0, l, 0, -w, 0, 0.005], 3));
      leaf.computeVertexNormals();
      leaf.rotateZ(scatter(seed + 900) * 6.28).rotateX((scatter(seed + 1300) - 0.5) * 0.8);
      leaf.lookAt(dir);
      leaf.translate(middle.x + dir.x * 0.084, middle.y + dir.y * 0.084, middle.z + dir.z * 0.084);
      out.push(finished(leaf, { hex: [0x5c8a3c, 0x3f6e2f, 0x4c7b35][i % 3]!, rough: 0.7, metal: 0, grain: 0 }, 0.82 + 0.25 * h));
    }
    const blossoms = 7;
    for (let i = 0; i < blossoms; i++) {
      const h = 0.95 - (0.75 * (i + 0.2)) / blossoms;
      const a = i * 2.39996 + n * 1.3 + side;
      const dir = new Vector3(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h));
      const petals: number[] = [];
      for (let k = 0; k < 5; k++) {
        const [p, q] = [(k / 5) * Math.PI * 2, ((k + 1) / 5) * Math.PI * 2];
        petals.push(0, 0, 0, Math.cos(p) * 0.017, Math.sin(p) * 0.017, 0.006, Math.cos(q) * 0.017, Math.sin(q) * 0.017, 0.006);
      }
      const flower = new BufferGeometry();
      flower.setAttribute('position', new Float32BufferAttribute(petals, 3));
      flower.computeVertexNormals();
      flower.lookAt(dir);
      flower.translate(middle.x + dir.x * 0.095, middle.y + dir.y * 0.095, middle.z + dir.z * 0.095);
      out.push(finished(flower, { hex: i % 3 === 2 ? 0xf6ecd9 : 0xb3123a, rough: 0.75, metal: 0, grain: 0 }));
    }
  }
  return out;
}

function joined(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error(MODULE_NAME + ': the parts of ' + name + ' do not fit together');
  g.name = MODULE_NAME + '.' + name;
  return g;
}

export function buildBody(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // Two steps of granite and the shoe that holds the stone.
  parts.push(block(GRANITE, -HALF_W_M, HALF_W_M, -SKIRT_M, COURSE_M, -HALF_D_M, HALF_D_M, 0.012));
  parts.push(block(PALE_GRANITE, -0.775, 0.775, 0.04, HUG_M, -0.24, 0.24, 0.012));
  parts.push(block(GRANITE, -0.535, 0.535, HUG_M - 0.01, STONE.foot + 0.01, -0.165, 0.165, 0.014, 1.08));
  parts.push(course(STELE, STONE.foot, STONE.shoulder, 0, 0.012));
  // Crimson between two lines of brass, all the way around.
  parts.push(course(CRIMSON, 1.272, 1.336, 0.005, 0.003));
  parts.push(course(BRASS, 1.258, 1.273, 0.008, 0.003));
  parts.push(course(BRASS, 1.335, 1.35, 0.008, 0.003));
  parts.push(cap());
  // The plate lies in a frame of brass.
  parts.push(finished(onFront(new RoundedBoxGeometry(PLATE.w + 0.036, PLATE.h + 0.036, 0.014, 1, 0.003), PLATE.y, 0.002), BRASS));
  parts.push(finished(onFront(new RoundedBoxGeometry(PLATE.w + 0.012, PLATE.h + 0.012, 0.014, 1, 0.002), PLATE.y, 0.0045), POLISHED));
  // The strip light on the upper step shines up the front.
  const { half, y, z } = UPLIGHT;
  parts.push(block(BRASS, -half - 0.02, half + 0.02, HUG_M, y - 0.004, z - 0.016, z + 0.02, 0.003, 0.75));
  parts.push(finished(new BoxGeometry(2 * half, 0.005, 0.016).translate(0, y - 0.003, z - 0.003), LAMP));
  for (const side of [-1, 1]) parts.push(...planter(side));
  return joined(parts, 'body');
}

// ---- plaques

/** The plate, with the texture coordinates of the first row of the atlas. */
export function buildPlaques(): BufferGeometry {
  const [px, py, pw, ph] = PLATE_PART;
  const g = onFront(new PlaneGeometry(PLATE.w, PLATE.h), PLATE.y, PLATE.out);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (px + uv.getX(i) * pw) / ATLAS_W, 1 - (py + (1 - uv.getY(i)) * ph) / ATLAS_H);
  g.name = MODULE_NAME + '.plaques';
  return g;
}

// ---- ground

/**
 * One soft sheet for each site, because the ground is a little different everywhere. aPart holds the number of the site, the shade by day and the
 * light after dark. ground: height of the ground at a point of a stone's frame, seen from the height of that stone.
 */
export function buildGround(ground: (index: number, u: number, v: number) => number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const w = HALF_W_M + POOL_REACH.side;
  const [back, front] = [-HALF_D_M - POOL_REACH.back, HALF_D_M + POOL_REACH.front];
  for (let i = 0; i < MONOLITH_COUNT; i++) {
    const g = new PlaneGeometry(2 * w, front - back, 18, 14).rotateX(-Math.PI / 2).translate(0, 0, (front + back) / 2);
    g.deleteAttribute('uv');
    const at = g.getAttribute('position');
    const part = new Float32Array(at.count * 3);
    for (let k = 0; k < at.count; k++) {
      const [x, z] = [at.getX(k), at.getZ(k)];
      at.setY(k, ground(i, x, z) + SHEET_M);
      const edge = Math.min(1, Math.max(0, Math.min((w - Math.abs(x)) / 0.3, (z - back) / 0.25, (front - z) / 0.4)));
      const off = Math.hypot(Math.max(0, Math.abs(x) - HALF_W_M), Math.max(0, Math.abs(z) - HALF_D_M));
      const dark = 0.5 * Math.exp(-off * 5.5) * edge;
      // The light falls before the stone and fades to the sides and towards the reader.
      const light = Math.exp(-((x / 0.95) ** 4)) * Math.exp(-((Math.max(0, z - HALF_D_M) / 0.75) ** 2)) * (z < 0 ? 0.25 : 1) * edge;
      part.set([i, dark, light], k * 3);
    }
    g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  return joined(parts, 'ground');
}
