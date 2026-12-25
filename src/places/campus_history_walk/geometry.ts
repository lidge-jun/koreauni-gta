/**
 * The six panels as three geometries, one for each draw call:
 *   body    granite plinth, bronze frame, steel supports and the hood of the lamp (vertex colours)
 *   sheets  panel, header, year plate and LED bar (atlas)
 *   ground  shade below the plinth, and the pool of light in front of it after dark
 *
 * aPart of sheets and ground starts with the number of the panel a corner belongs to, EVERYONE stands for all of them. The material folds
 * up the corners of the other panels, so each instance shows its own. What follows is, for sheets, how strongly the print shines after dark
 * and, for ground, shade and pool of light. aSurface of the body holds roughness, metalness and how much grain the stone has.
 *
 * Metres, feet at y = 0, the reader on the side of +z. The lowest course follows the slope of the ground, see groundShift().
 */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, PlaneGeometry } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_D_M, HALF_W_M, SITE_COUNT } from './sites.ts';
import { HEADER_PART, LED_PART, PANEL_PX, panelPart, partUv, platePart } from './textures.ts';
import type { Part } from './textures.ts';

/** Number of the panel for parts that all of them have. */
export const EVERYONE = -1;
/** The plinth reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.18;
/** Top of the lowest course. Up to here everything follows the ground, and from HUG_M on everything is level. */
export const COURSE_M = 0.1;
export const HUG_M = 0.24;
/** The panel leans back by this angle, so that it reads well from above like a lectern. */
export const TILT_RAD = (20 * Math.PI) / 180;
export const PANEL_HEIGHT_M = 1.95;
/** The pool of light reaches this far beyond the plinth. */
export const POOL_REACH_M = 1.3;

/** Middle of the leaning board. */
export const BOARD = { y: 1.17, z: -0.03, w: 1.86, h: 1.4, thick: 0.05 } as const;
const PRINT_W = 1.76;
const PRINT_H = (PRINT_W * PANEL_PX[1]) / PANEL_PX[0];
const HEADER_H = (PRINT_W * HEADER_PART[3]) / HEADER_PART[2];
/** Middle of the LED bar in the frame of the board: under the hood, before the header. */
export const LED = { u: 0, v: BOARD.h / 2 - 0.011, out: 0.125, half: 0.84 } as const;

export type Corners = readonly [backLeft: number, backRight: number, frontLeft: number, frontRight: number];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * How far a corner of the geometry moves up or down, metres. corners: height of the ground below the four corners of the footprint, seen
 * from the height of the panel. The vertex shader in system.ts does the same.
 */
export function groundShift(corners: Corners, x: number, y: number, z: number): number {
  const s = x / HALF_W_M / 2 + 0.5;
  const t = z / HALF_D_M / 2 + 0.5;
  const weight = 1 - Math.min(1, Math.max(0, (y - COURSE_M) / (HUG_M - COURSE_M)));
  return mix(mix(corners[0], corners[1], s), mix(corners[2], corners[3], s), t) * weight;
}

/** A point of the leaning board, u to the right, v up along the board and out towards the reader, in the frame of the panel. */
export function onBoard(u: number, v: number, out: number): [x: number, y: number, z: number] {
  const [s, c] = [Math.sin(TILT_RAD), Math.cos(TILT_RAD)];
  return [u, BOARD.y + v * c + out * s, BOARD.z - v * s + out * c];
}
const lean = <G extends BufferGeometry>(g: G): G => g.rotateX(-TILT_RAD).translate(0, BOARD.y, BOARD.z) as G;

// ---- body

interface Finish { readonly hex: number; readonly rough: number; readonly metal: number; readonly grain: number }
const GRANITE: Finish = { hex: 0xb9b4ab, rough: 0.82, metal: 0, grain: 1 };
const DARK_GRANITE: Finish = { hex: 0x5a5753, rough: 0.5, metal: 0, grain: 0.8 };
const BRONZE: Finish = { hex: 0x8c6a3a, rough: 0.42, metal: 0.65, grain: 0 };
const STEEL: Finish = { hex: 0x2b2c2f, rough: 0.5, metal: 0.5, grain: 0 };

function finished(source: BufferGeometry, f: Finish): BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  if (g !== source) source.dispose();
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const c = new Color(f.hex);
  const colors = new Float32Array(n * 3);
  const looks = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c.toArray(colors, i * 3);
    looks.set([f.rough, f.metal, f.grain], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.setAttribute('aSurface', new Float32BufferAttribute(looks, 3));
  return g;
}
/** A block with a small chamfer, from its lowest to its highest point. */
const block = (f: Finish, w: number, low: number, high: number, d: number, bevel: number): BufferGeometry =>
  finished(new RoundedBoxGeometry(w, high - low, d, 1, bevel).translate(0, (low + high) / 2, 0), f);

export function buildBody(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const bar = (f: Finish, w: number, h: number, d: number, u: number, v: number, out: number): void => {
    parts.push(finished(lean(new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * 0.18).translate(u, v, out)), f));
  };
  // Three courses of granite. The lowest one runs into the ground.
  parts.push(block(GRANITE, 2 * HALF_W_M, -SKIRT_M, COURSE_M, 2 * HALF_D_M, 0.014));
  parts.push(block(GRANITE, 2.02, 0.05, 0.32, 0.94, 0.02));
  parts.push(block(DARK_GRANITE, 1.86, 0.31, 0.37, 0.76, 0.012));
  // Backing of dark steel in a frame of bronze.
  const { w, h, thick } = BOARD;
  bar(STEEL, w - 0.02, h - 0.02, thick * 0.7, 0, 0, -thick * 0.5);
  for (const side of [-1, 1]) {
    bar(BRONZE, 0.05, h, 0.075, side * (w / 2 - 0.022), 0, -0.006);
    bar(BRONZE, w - 0.05, 0.045, 0.075, 0, side * (h / 2 - 0.02), -0.006);
  }
  // Hood that carries the LED bar over the edge of the header.
  bar(BRONZE, w, 0.03, 0.2, 0, h / 2 + 0.013, 0.06);
  // Two steel supports behind the board, each with a strut and a bronze shoe.
  for (const side of [-1, 1]) {
    const x = side * 0.66;
    bar(STEEL, 0.075, 1.25, 0.05, x, -0.2, -0.075);
    const strut = new BoxGeometry(0.055, 0.8, 0.045).rotateX(0.25).translate(x, 0.78, -0.205);
    parts.push(finished(strut, STEEL));
    parts.push(finished(new RoundedBoxGeometry(0.17, 0.05, 0.62, 1, 0.01).translate(x, 0.385, -0.02), BRONZE));
    for (const z of [-0.27, 0.23]) parts.push(finished(new CylinderGeometry(0.016, 0.018, 0.016, 8).translate(x + side * 0.055, 0.417, z), STEEL));
  }
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('campus_history_walk: the parts of the body do not fit together');
  for (const p of parts) p.dispose();
  g.name = 'campus_history_walk.body';
  return g;
}

// ---- sheets

/** How strongly each print shines after dark: the text evenly, the bar brightest. */
export const GLOW = { panel: 0.62, header: 0.85, plate: 0.5, led: 4 } as const;

export function buildSheets(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const sheet = (kind: number, part: Part, glow: number, place: (g: PlaneGeometry) => BufferGeometry, w: number, h: number): void => {
    const g = new PlaneGeometry(w, h);
    const { u0, u1, v0, v1 } = partUv(part);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, mix(u0, u1, uv.getX(i)), mix(v0, v1, uv.getY(i)));
    g.setAttribute('aPart', new Float32BufferAttribute(Array.from({ length: uv.count }, () => [kind, glow]).flat(), 2));
    parts.push(place(g));
  };
  const printY = -BOARD.h / 2 + 0.045 + PRINT_H / 2;
  const headerY = BOARD.h / 2 - 0.045 - HEADER_H / 2;
  for (let i = 0; i < SITE_COUNT; i++) {
    sheet(i, panelPart(i), GLOW.panel, (g) => lean(g.translate(0, printY, 0.004)), PRINT_W, PRINT_H);
    // Year plate on the face of the second course.
    sheet(i, platePart(i), GLOW.plate, (g) => g.translate(0, 0.225, 0.474), 0.34, 0.11);
  }
  sheet(EVERYONE, HEADER_PART, GLOW.header, (g) => lean(g.translate(0, headerY, 0.004)), PRINT_W, HEADER_H);
  // The bar below the hood, seen from the front and from below.
  sheet(EVERYONE, LED_PART, GLOW.led, (g) => lean(g.rotateX(0.9).translate(LED.u, LED.v, LED.out)), 2 * LED.half, 0.022);
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('campus_history_walk: the sheets do not fit together');
  for (const p of parts) p.dispose();
  g.name = 'campus_history_walk.sheets';
  return g;
}

// ---- ground

/** One soft sheet for each panel. ground: height of the ground at a point of a panel's frame, seen from the height of that panel. */
export function buildGround(ground: (index: number, u: number, v: number) => number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const [w, d] = [HALF_W_M + POOL_REACH_M, HALF_D_M + POOL_REACH_M];
  for (let i = 0; i < SITE_COUNT; i++) {
    const g = new PlaneGeometry(2 * w, 2 * d, 16, 12).rotateX(-Math.PI / 2);
    g.deleteAttribute('uv');
    const at = g.getAttribute('position');
    const part = new Float32Array(at.count * 3);
    for (let k = 0; k < at.count; k++) {
      const [x, z] = [at.getX(k), at.getZ(k)];
      at.setY(k, ground(i, x, z) + 0.012);
      const off = Math.hypot(Math.max(0, Math.abs(x) - HALF_W_M), Math.max(0, Math.abs(z) - HALF_D_M));
      const edge = Math.max(0, 1 - Math.max((Math.abs(x) - HALF_W_M) / POOL_REACH_M, (Math.abs(z) - HALF_D_M) / POOL_REACH_M, 0));
      // The board keeps the light of its bar in front.
      const front = Math.min(1, Math.max(0, (z + 0.2) / 0.7));
      part.set([i, 0.42 * Math.exp(-off * 5.5) * Math.min(1, edge * 4), 0.6 * front * edge * edge * Math.exp(-off * 0.8)], k * 3);
    }
    g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('campus_history_walk: the ground sheets do not fit together');
  for (const p of parts) p.dispose();
  g.name = 'campus_history_walk.ground';
  return g;
}
