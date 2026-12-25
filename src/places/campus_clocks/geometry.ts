/**
 * Shapes and the dial picture of 'campus_clocks', all made by the program. The ground is y = 0 and one dial looks towards +z.
 *   body   granite plinth, cast-iron post, drum and crimson rims in one geometry; colour, roughness and metalness come from the corners
 *   dial   a disc that shows the whole picture
 *   hands  point to twelve and turn about the middle of the dial
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MODULE_NAME, PLINTH_HALF_M } from './sites.ts';

export const CRIMSON = 0x8b0029;
export const IVORY = 0xf4ecd8;
const GRANITE = 0xa7a39b;
const GRANITE_LIGHT = 0xb9b5ac;
const IRON = 0x23302c;
const BRONZE = 0x5a4326;
const GILT = 0xb08a45;

/** Height of the middle of the dials and of the whole clock, metres. */
export const DIAL_Y_M = 3.28;
export const CLOCK_HEIGHT_M = 4.42;
export const DIAL_RADIUS_M = 0.52;
/** Distance of each dial from the middle of the drum. */
export const DIAL_Z_M = 0.15;
/** The plinth reaches this far below its base, so that no gap shows on a slope. */
export const FOUNDATION_M = 0.35;
/** People walk below the drum. */
export const HEAD_ROOM_M = 2.6;

type V3 = readonly [number, number, number];
type Profile = readonly (readonly [radius: number, along: number])[];
interface Paint { readonly colour: number; readonly rough: number; readonly metal: number }

const STONE: Paint = { colour: GRANITE, rough: 0.86, metal: 0 };
const STONE_TOP: Paint = { colour: GRANITE_LIGHT, rough: 0.78, metal: 0 };
const CAST: Paint = { colour: IRON, rough: 0.46, metal: 0.55 };
const PATINA: Paint = { colour: BRONZE, rough: 0.4, metal: 0.7 };
const GOLD: Paint = { colour: GILT, rough: 0.32, metal: 0.8 };
const RED: Paint = { colour: CRIMSON, rough: 0.34, metal: 0.15 };

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

class Mould {
  readonly #position: number[] = [];
  readonly #normal: number[] = [];
  readonly #colour: number[] = [];
  readonly #surface: number[] = [];
  readonly #index: number[] = [];
  readonly #tint = new Color();

  #corner(p: V3, n: V3, paint: Paint): number {
    this.#position.push(p[0], p[1], p[2]);
    this.#normal.push(n[0], n[1], n[2]);
    this.#tint.setHex(paint.colour);
    this.#colour.push(this.#tint.r, this.#tint.g, this.#tint.b);
    this.#surface.push(paint.rough, paint.metal);
    return this.#position.length / 3 - 1;
  }

  /** Flat face, corners counter-clockwise seen from outside. */
  face(points: readonly V3[], paint: Paint): void {
    const n = unit(cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!)));
    const at = points.map((p) => this.#corner(p, n, paint));
    for (let i = 1; i + 1 < at.length; i++) this.#index.push(at[0]!, at[i]!, at[i + 1]!);
  }

  /** Square block about the axis whose upper edge is bevelled. Its underside lies in the ground or on a block and is left out. */
  block(half: number, y0: number, y1: number, bevel: number, side: Paint, top: Paint): void {
    const ring = (h: number, y: number): V3[] => [[-h, y, h], [h, y, h], [h, y, -h], [-h, y, -h]];
    const rings = [ring(half, y0), ring(half, y1 - bevel), ring(half - bevel, y1)];
    for (let k = 0; k < 2; k++) for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face([rings[k]![i]!, rings[k]![j]!, rings[k + 1]![j]!, rings[k + 1]![i]!], k === 0 ? side : top);
    }
    this.face(rings[2]!, top);
  }

  /** Turned body. The profile runs along the axis y, or along z for the drum. */
  turned(profile: Profile, paint: Paint, sides: number, axis: 'y' | 'z' = 'y', centre: V3 = [0, 0, 0]): void {
    const place = (a: number, r: number, h: number): V3 =>
      axis === 'y' ? [Math.sin(a) * r, h, Math.cos(a) * r] : [Math.cos(a) * r, Math.sin(a) * r, h];
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, h0] = profile[k]!;
      const [r1, h1] = profile[k + 1]!;
      const [out, along] = unit([h1 - h0, r0 - r1, 0]);
      const ring = (r: number, h: number): number[] => Array.from({ length: sides + 1 }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const p = place(a, r, h);
        return this.#corner([p[0] + centre[0], p[1] + centre[1], p[2] + centre[2]], place(a, out, along), paint);
      });
      const a = ring(r0, h0);
      const b = ring(r1, h1);
      for (let i = 0; i < sides; i++) {
        if (r0 > 1e-6) this.#index.push(a[i]!, a[i + 1]!, b[i + 1]!);
        if (r1 > 1e-6) this.#index.push(a[i]!, b[i + 1]!, b[i]!);
      }
    }
  }

  /** Round bar through all points, bent in the plane of x and y. */
  scroll(points: readonly (readonly [x: number, y: number])[], radius: number, paint: Paint, sides = 6): void {
    let last: number[] | null = null;
    points.forEach(([x, y], k) => {
      const [ax, ay] = points[Math.max(0, k - 1)]!;
      const [bx, by] = points[Math.min(points.length - 1, k + 1)]!;
      const [dx, dy] = unit([bx - ax, by - ay, 0]);
      const ring = Array.from({ length: sides + 1 }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const n: V3 = [-dy * Math.cos(a), dx * Math.cos(a), Math.sin(a)];
        return this.#corner([x + n[0] * radius, y + n[1] * radius, n[2] * radius], n, paint);
      });
      if (last) for (let i = 0; i < sides; i++) this.#index.push(last[i]!, last[i + 1]!, ring[i + 1]!, last[i]!, ring[i + 1]!, ring[i]!);
      last = ring;
    });
  }

  /** Flat convex plate that lies between z0 and z1. Seen from +z its corners run counter-clockwise. Its back is never seen. */
  plate(outline: readonly (readonly [x: number, y: number])[], z0: number, z1: number, paint: Paint): void {
    this.face(outline.map(([x, y]): V3 => [x, y, z1]), paint);
    outline.forEach(([x, y], i) => {
      const [u, v] = outline[(i + 1) % outline.length]!;
      this.face([[x, y, z0], [u, v, z0], [u, v, z1], [x, y, z1]], paint);
    });
  }

  finish(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = MODULE_NAME + '.' + name;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.#position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.#normal), 3));
    g.setAttribute('aColour', new BufferAttribute(new Float32Array(this.#colour), 3));
    g.setAttribute('aSurface', new BufferAttribute(new Float32Array(this.#surface), 2));
    g.setIndex(this.#index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Everything of a clock that stands still, except the dials. */
export function buildBody(): BufferGeometry {
  const m = new Mould();
  m.block(PLINTH_HALF_M, -FOUNDATION_M, 0.16, 0.025, STONE, STONE_TOP);
  m.block(0.39, 0.16, 0.36, 0.03, STONE, STONE_TOP);
  // Foot of the post: an octagonal pedestal with mouldings.
  m.turned([[0.27, 0.36], [0.27, 0.42], [0.235, 0.46], [0.215, 0.5]], CAST, 8);
  m.turned([[0.19, 0.5], [0.175, 0.56], [0.17, 0.98], [0.19, 1.04]], CAST, 8);
  m.turned([[0.19, 1.04], [0.225, 1.06], [0.225, 1.1], [0.15, 1.16]], PATINA, 24);
  m.turned([[0.118, 1.16], [0.128, 1.18], [0.128, 1.23], [0.118, 1.25]], RED, 24);
  // Post, slightly tapered, with a collar in the middle.
  m.turned([[0.15, 1.16], [0.1, 1.25], [0.082, 1.34], [0.074, 1.86]], CAST, 20);
  m.turned([[0.074, 1.86], [0.1, 1.88], [0.1, 1.93], [0.072, 1.95]], PATINA, 20);
  m.turned([[0.072, 1.95], [0.062, 2.4]], CAST, 20);
  m.turned([[0.062, 2.4], [0.105, 2.43], [0.105, 2.47], [0.07, 2.52], [0.09, 2.6], [0.16, 2.68], [0.17, 2.75]], PATINA, 20);
  for (const e of [-1, 1]) {
    const arm = [[0.06, 2.2], [0.17, 2.24], [0.25, 2.34], [0.27, 2.47], [0.29, 2.62], [0.35, 2.76], [0.42, 2.93]] as const;
    m.scroll(arm.map(([x, y]) => [x * e, y] as const), 0.02, CAST);
  }
  // Drum and the rims around both dials.
  const drum: V3 = [0, DIAL_Y_M, 0];
  m.turned([[0.565, -0.17], [0.565, 0.17]].map(([r, h]) => [r!, h!] as const), CAST, 48, 'z', drum);
  // Closed ring: outside, front edge, inner bevel down to the dial.
  const rim = [[0.565, 0.1], [0.605, 0.12], [0.61, 0.165], [0.585, 0.198], [0.545, 0.198], [0.515, 0.17], [0.512, 0.14]] as const;
  m.turned(rim, RED, 48, 'z', drum);
  m.turned([...rim].reverse().map(([r, h]) => [r, -h] as const), RED, 48, 'z', drum);
  // Crown.
  m.turned([[0.17, 3.8], [0.17, 3.87], [0.1, 3.92], [0.06, 3.99]], PATINA, 20);
  m.turned([[0.03, 3.98], [0.085, 4.03], [0.105, 4.1], [0.085, 4.17], [0.03, 4.215], [0.014, 4.27], [0, CLOCK_HEIGHT_M]], GOLD, 16);
  return m.finish('body');
}

/** Disc with the whole picture on it, seen from +z. Its middle is the origin. */
export function buildDial(): BufferGeometry {
  const g = new CircleGeometry(DIAL_RADIUS_M, 48);
  g.name = MODULE_NAME + '.dial';
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

const HAND: Paint = { colour: 0x15171b, rough: 0.42, metal: 0.35 };

/** Short hand with a spade tip. */
export function buildHourHand(): BufferGeometry {
  const m = new Mould();
  m.plate([[-0.016, -0.08], [0.016, -0.08], [0.012, 0.2], [-0.012, 0.2]], 0.008, 0.015, HAND);
  m.plate([[0, 0.175], [0.038, 0.225], [0.022, 0.262], [0, 0.31], [-0.022, 0.262], [-0.038, 0.225]], 0.008, 0.017, HAND);
  return m.finish('hour');
}

/** Long, narrow hand with a counterweight and the cap that covers the axle. */
export function buildMinuteHand(): BufferGeometry {
  const m = new Mould();
  m.plate([[-0.012, -0.12], [0.012, -0.12], [0.009, 0.4], [0, 0.445], [-0.009, 0.4]], 0.02, 0.026, HAND);
  m.plate([[0, -0.17], [0.024, -0.14], [0.02, -0.1], [-0.02, -0.1], [-0.024, -0.14]], 0.02, 0.028, HAND);
  m.turned([[0.03, 0.018], [0.03, 0.032], [0.018, 0.038], [0, 0.039]], GOLD, 16, 'z');
  return m.finish('minute');
}

// ---- the dial picture

export const DIAL_PX = 512;
export const NUMERALS = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'] as const;
export const DIAL_NAME = 'KOREA UNIVERSITY';
export const DIAL_YEAR = '1905';
type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const css = (hex: number): string => '#' + hex.toString(16).padStart(6, '0');
const SERIF = '"Times New Roman","Nimbus Roman","Liberation Serif","Noto Serif",serif';

export function paintDial(g: Canvas2D): void {
  const c = DIAL_PX / 2;
  const ink = '#1b1a1c';
  const red = css(CRIMSON);
  g.fillStyle = css(IVORY);
  g.fillRect(0, 0, DIAL_PX, DIAL_PX);
  const ring = (r: number, width: number, colour: string): void => {
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.stroke();
  };
  ring(249, 5, red);
  ring(236, 2, ink);
  ring(220, 2, ink);
  ring(146, 2, red);
  for (let i = 0; i < 60; i++) {
    const long = i % 5 === 0;
    g.save();
    g.translate(c, c);
    g.rotate((i / 60) * Math.PI * 2);
    g.fillStyle = long ? red : ink;
    g.fillRect(long ? -4 : -1.25, -236, long ? 8 : 2.5, 16);
    g.restore();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  NUMERALS.forEach((n, i) => {
    g.save();
    g.translate(c, c);
    g.rotate((i / 12) * Math.PI * 2);
    g.translate(0, -183);
    // The lower ones stand on their feet for people below.
    if (i > 3 && i < 9) g.rotate(Math.PI);
    g.scale(n.length > 3 ? 0.76 : 0.92, 1);
    g.fillStyle = i % 3 === 0 ? red : ink;
    g.font = 'bold 62px ' + SERIF;
    g.fillText(n, 0, 3);
    g.restore();
  });
  g.fillStyle = red;
  g.font = 'bold 19px ' + SERIF;
  g.fillText(DIAL_NAME, c, c - 62, 218);
  g.font = 'bold 26px ' + SERIF;
  g.fillText(DIAL_YEAR, c, c + 68);
}

function surface(): { canvas: OffscreenCanvas | HTMLCanvasElement; g: Canvas2D } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(DIAL_PX, DIAL_PX);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = DIAL_PX;
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}

/** One picture for all eight dials. Without a canvas, as in Node, it is a single ivory pixel. */
export function createDialTexture(): Texture {
  const s = surface();
  let t: Texture;
  if (s) {
    paintDial(s.g);
    t = new CanvasTexture(s.canvas as HTMLCanvasElement);
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 8;
  } else {
    t = new DataTexture(new Uint8Array([IVORY >> 16, (IVORY >> 8) & 255, IVORY & 255, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  }
  t.name = MODULE_NAME + '.dial';
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
