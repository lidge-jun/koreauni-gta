/**
 * Geometry of a lamp, one geometry for each draw call:
 *   body  granite bezel, aluminium housing with its reflector, and three glare bars (vertex colours)
 *   lens  the slightly domed glass over the lamps
 *   wash  the sheet that carries the light on the wall, and the sheet with the light on the ground
 *
 * body and lens are in metres in the frame of a lamp: u, up, v, with the ground at y = 0. wash is a unit sheet that craft.ts stretches: x from -1 to 1
 * across the beam, y from 0 at the ground to 1 at the top of the beam, z from 0 at the wall to 1 where the light on the ground ends.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from 'three/webgpu';
import { HALF_D_M, HALF_W_M, MODULE_NAME } from './sites.ts';

/** The granite reaches this far into the ground, so that no gap shows where the ground is uneven. */
export const SKIRT_M = 0.16;
/** Top of the granite, the highest part. The ground is not cut open for the lamps, so all that can be seen has to lie between 0 and here. */
export const RIM_M = 0.024;
/** Lowest visible part. The ground below a bezel comes up to 6 mm at most, see UplightSite.y. */
export const FLOOR_M = 0.008;
/** Edge of the glass, how far it is domed, and its half length and half depth, metres. */
export const LENS = { y: 0.01, dome: 0.005, halfW: 0.252, halfD: 0.048, columns: 3, rows: 2 } as const;
/** Number of glare bars across the glass. */
export const BARS = 3;

type V3 = readonly [x: number, y: number, z: number];
/** glow: how much of the light of the lamp the part throws back after dark. */
interface Finish { readonly hex: number; readonly rough: number; readonly metal: number; readonly grain: number; readonly glow: number }
const GRANITE: Finish = { hex: 0xb4afa5, rough: 0.82, metal: 0, grain: 1, glow: 0 };
const JOINT: Finish = { hex: 0x2b2a29, rough: 0.95, metal: 0, grain: 0, glow: 0 };
const ALUMINIUM: Finish = { hex: 0x9b9da0, rough: 0.42, metal: 0.75, grain: 0, glow: 0.12 };
const REFLECTOR: Finish = { hex: 0xc9cbcd, rough: 0.28, metal: 0.8, grain: 0, glow: 0.85 };
const BAR: Finish = { hex: 0x3a3b3d, rough: 0.55, metal: 0.6, grain: 0, glow: 0.25 };

/** Collects flat faces with their colour. */
class Faces {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly surface: number[] = [];

  /** Four corners, counter-clockwise for somebody who looks at the face. */
  quad(a: V3, b: V3, c: V3, d: V3, f: Finish, shade = 1): void {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
    const long = Math.hypot(...n);
    const paint = new Color(f.hex).multiplyScalar(shade);
    for (const p of [a, b, c, a, c, d]) {
      this.position.push(...p);
      this.normal.push(n[0] / long, n[1] / long, n[2] / long);
      this.color.push(paint.r, paint.g, paint.b);
      this.surface.push(f.rough, f.metal, f.grain, f.glow);
    }
  }

  /** The four faces between two rectangles around the middle. */
  band([w0, d0, y0]: V3, [w1, d1, y1]: V3, f: Finish, shade = 1): void {
    const corners = (w: number, d: number, y: number): V3[] => [[-w, y, d], [w, y, d], [w, y, -d], [-w, y, -d]];
    const low = corners(w0, d0, y0);
    const high = corners(w1, d1, y1);
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      this.quad(low[i]!, low[k]!, high[k]!, high[i]!, f, shade);
    }
  }

  build(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    g.setAttribute('aSurface', new Float32BufferAttribute(this.surface, 4));
    g.name = MODULE_NAME + '.' + name;
    return g;
  }
}

export function buildBody(): BufferGeometry {
  const f = new Faces();
  // Granite: skirt in the ground, chamfer, flat top, and the dark joint around the housing. Each entry is half length, half depth and height.
  f.band([HALF_W_M, HALF_D_M, -SKIRT_M], [HALF_W_M, HALF_D_M, 0.016], GRANITE, 0.9);
  f.band([HALF_W_M, HALF_D_M, 0.016], [HALF_W_M - 0.008, HALF_D_M - 0.008, RIM_M], GRANITE, 1.05);
  f.band([HALF_W_M - 0.008, HALF_D_M - 0.008, RIM_M], [0.284, 0.08, RIM_M], GRANITE);
  f.band([0.284, 0.08, RIM_M], [0.279, 0.075, 0.012], JOINT);
  // Aluminium: rim of the housing, and the reflector below the glass.
  f.band([0.279, 0.075, 0.012], [0.273, 0.069, 0.021], ALUMINIUM);
  f.band([0.273, 0.069, 0.021], [0.259, 0.055, 0.021], ALUMINIUM, 1.08);
  f.band([0.259, 0.055, 0.021], [LENS.halfW - 0.001, LENS.halfD - 0.001, FLOOR_M], REFLECTOR);
  // Bars across the glass keep the lamps out of the eyes of people who walk by.
  const [low, high, deep, half] = [LENS.y, 0.02, 0.0545, 0.004];
  for (let i = 0; i < BARS; i++) {
    const x = ((i + 1) / (BARS + 1) - 0.5) * 2 * LENS.halfW;
    f.quad([x - half, high, deep], [x + half, high, deep], [x + half, high, -deep], [x - half, high, -deep], BAR);
    f.quad([x - half, low, -deep], [x - half, low, deep], [x - half, high, deep], [x - half, high, -deep], BAR, 0.8);
    f.quad([x + half, low, deep], [x + half, low, -deep], [x + half, high, -deep], [x + half, high, deep], BAR, 0.8);
  }
  return f.build('body');
}

/** The glass. uv runs from 0 to 1 along the lamp and across it. */
export function buildLens(): BufferGeometry {
  const { columns, rows, halfW, halfD, dome, y } = LENS;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let k = 0; k <= rows; k++) for (let i = 0; i <= columns; i++) {
    const s = (i / columns) * 2 - 1;
    const t = (k / rows) * 2 - 1;
    const top = (1 - s ** 4) * (1 - t * t);
    position.push(s * halfW, y + dome * top, -t * halfD);
    const n = [(4 * s ** 3 * (1 - t * t) * dome) / halfW, 1, (-2 * t * (1 - s ** 4) * dome) / halfD] as const;
    const long = Math.hypot(...n);
    normal.push(n[0] / long, n[1] / long, n[2] / long);
    uv.push(i / columns, k / rows);
  }
  for (let k = 0; k < rows; k++) for (let i = 0; i < columns; i++) {
    const a = k * (columns + 1) + i;
    index.push(a, a + 1, a + columns + 2, a, a + columns + 2, a + columns + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.name = MODULE_NAME + '.lens';
  return g;
}

/** aPart: position across the beam from -1 to 1, position along the sheet from 0 to 1, and 0 on the wall or 1 on the ground. */
export function buildWash(): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const part: number[] = [];
  for (const ground of [0, 1]) for (const [x, t] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) {
    position.push(x, ground ? 0 : t, ground ? t : 0);
    normal.push(0, ground, 1 - ground);
    part.push(x, t, ground);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
  // The ground runs away from the wall, so its corners go round the other way.
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 7, 6, 4, 6, 5]);
  g.name = MODULE_NAME + '.wash';
  return g;
}

export const trianglesOf = (g: BufferGeometry): number => (g.index?.count ?? g.getAttribute('position').count) / 3;
