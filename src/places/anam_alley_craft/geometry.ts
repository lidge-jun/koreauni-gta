/**
 * Shapes of 'anam_alley_craft': A-frame, bollard, hydrant and power cabinet. The ground is y = 0 and +z is the side where people walk.
 * Beside position and normal each corner carries
 *   aMap    u and v in the atlas, metalness, and which rule applies (see INK)
 *   aPaint  colour and roughness
 */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { ATLAS_SIZE, CELLS, posterCell } from './atlas.ts';
import type { Rect } from './atlas.ts';
import { EXTENTS } from './sites.ts';

/** plain: as painted. tint: multiplied by the tint of the instance. poster: moves to the poster of the instance. band: reflective tape. */
export const INK = { plain: 0, tint: 1, poster: 2, band: 3 } as const;
/** How far solid things go on below the ground, so that a slope never shows a gap, metres. */
export const SKIRT_M = 0.24;
/** The feet of an A-frame only sink in a little. */
export const FOOT_M = 0.02;

type V3 = readonly [number, number, number];
interface Paint { readonly colour: number; readonly rough: number; readonly metal: number; readonly ink?: number; readonly cell?: Rect }

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
type Turn = (p: V3) => V3;
const SAME: Turn = (p) => p;

class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly map: number[] = [];
  private readonly paint: number[] = [];
  private readonly index: number[] = [];
  private readonly colour = new Color();
  /** Moves everything that is drawn while it is set. It must keep lengths. */
  turn: Turn = SAME;

  private vertex(p: V3, n: V3, u: number, v: number, paint: Paint, light: number): number {
    const q = this.turn(p);
    const o = this.turn([0, 0, 0]);
    const m = this.turn(n);
    const r = paint.cell ?? CELLS.white;
    // A rim of every cell stays unused, so that its neighbour does not shine through.
    const pad = paint.cell ? 2 : 16;
    this.position.push(q[0], q[1], q[2]);
    this.normal.push(m[0] - o[0], m[1] - o[1], m[2] - o[2]);
    this.map.push((r.x + pad + (r.w - 2 * pad) * u) / ATLAS_SIZE, (r.y + pad + (r.h - 2 * pad) * v) / ATLAS_SIZE, paint.metal, paint.ink ?? INK.plain);
    this.colour.setHex(paint.colour);
    this.paint.push(this.colour.r * light, this.colour.g * light, this.colour.b * light, paint.rough);
    return this.position.length / 3 - 1;
  }

  /** Corners run counter-clockwise from the lower left, seen from the front. low: brightness of the first two. */
  quad(a: V3, b: V3, c: V3, d: V3, p: Paint, low = 1): this {
    const n = unit(cross(sub(b, a), sub(d, a)));
    const i = this.vertex(a, n, 0, 1, p, low);
    this.vertex(b, n, 1, 1, p, low);
    this.vertex(c, n, 1, 0, p, 1);
    this.vertex(d, n, 0, 0, p, 1);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  /** Upright box. leave names sides nobody sees: l, r, d (down), t (top), b (back), f (front). low darkens its lower edge. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, p: Paint, leave = '', low = 0.85): this {
    if (!leave.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], p, low);
    if (!leave.includes('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], p, low);
    if (!leave.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], p, low);
    if (!leave.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], p, low);
    if (!leave.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], p);
    if (!leave.includes('d')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], p, low);
    return this;
  }

  /** Turned body about the y axis. The profile runs from bottom to top as [radius, height]. Each step has its own hard edge. */
  lathe(profile: readonly (readonly [number, number])[], p: Paint, sides: number): this {
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, y0] = profile[k]!;
      const [r1, y1] = profile[k + 1]!;
      const slope = unit([y1 - y0, r0 - r1, 0]);
      const ring = (r: number, y: number, v: number): number[] => Array.from({ length: sides + 1 }, (_, i) => {
        const a = (-i / sides) * Math.PI * 2;
        return this.vertex([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a) * slope[0], slope[1], Math.sin(a) * slope[0]], i / sides, v, p, 1);
      });
      const a = ring(r0, y0, 1);
      const b = ring(r1, y1, 0);
      for (let i = 0; i < sides; i++) {
        if (r0 > 1e-6) this.index.push(a[i]!, a[i + 1]!, b[i + 1]!);
        if (r1 > 1e-6) this.index.push(a[i]!, b[i + 1]!, b[i]!);
      }
    }
    return this;
  }

  finish(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = 'anam_alley_craft.' + name;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('aMap', new BufferAttribute(new Float32Array(this.map), 4));
    g.setAttribute('aPaint', new BufferAttribute(new Float32Array(this.paint), 4));
    g.setIndex(this.index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const STEEL: Paint = { colour: 0xc3c8cb, rough: 0.3, metal: 0.8 };
const DARK: Paint = { colour: 0x2a2d30, rough: 0.6, metal: 0.2 };
const CONCRETE: Paint = { colour: 0xa7a59f, rough: 0.92, metal: 0 };
const BOARD: Paint = { colour: 0x8a7a66, rough: 0.8, metal: 0 };
const FRAME: Paint = { colour: 0xffffff, rough: 0.62, metal: 0, ink: INK.tint };
const POSTER: Paint = { colour: 0xffffff, rough: 0.55, metal: 0, ink: INK.poster, cell: posterCell(0) };
const GRANITE: Paint = { colour: 0xffffff, rough: 0.78, metal: 0, ink: INK.tint, cell: CELLS.granite };
const BAND: Paint = { colour: 0xffc62e, rough: 0.35, metal: 0.05, ink: INK.band };
const RED: Paint = { colour: 0xb80f1e, rough: 0.34, metal: 0.1 };
const RED_DARK: Paint = { colour: 0x8e0c18, rough: 0.42, metal: 0.1 };
const BRASS: Paint = { colour: 0xc9983c, rough: 0.28, metal: 0.85 };
const CASE: Paint = { colour: 0xffffff, rough: 0.5, metal: 0.15, ink: INK.tint };
const CASE_DARK: Paint = { ...CASE, colour: 0xb4b4b4 };
const sheet = (cell: Rect, rough = 0.5): Paint => ({ colour: 0xffffff, rough, metal: 0, cell });

/** Two framed leaves that lean on each other. Both show the poster of the instance. */
export function buildAFrame(): BufferGeometry {
  const s = new Shape();
  const { halfW: w, halfD, height } = EXTENTS.a_frame;
  const post = 0.036;
  const thick = 0.026;
  const foot = halfD - 0.012;
  const lean = Math.asin((foot - thick) / height);
  const [sin, cos] = [Math.sin(lean), Math.cos(lean)];
  const tall = (height - 0.012) / cos;
  for (const side of [1, -1]) {
    // Drawn upright with the foot at the origin, then leaned back and turned to its side.
    s.turn = ([x, y, z]) => {
      const zz = z * cos - y * sin + foot - thick * cos;
      return [x * side, y * cos + z * sin, zz * side];
    };
    for (const e of [-1, 1]) s.box(e < 0 ? -w : w - post, e < 0 ? -w + post : w, -FOOT_M, tall, 0, thick, FRAME);
    s.box(-w + post, w - post, tall - 0.04, tall, 0, thick, FRAME, 'lr');
    s.box(-w + post, w - post, 0.13, 0.17, 0, thick, FRAME, 'lr');
    s.box(-w + post, w - post, 0.17, tall - 0.04, 0.004, 0.012, BOARD, 'lrtd');
    s.quad([-w + post, 0.17, 0.0145], [w - post, 0.17, 0.0145], [w - post, tall - 0.04, 0.0145], [-w + post, tall - 0.04, 0.0145], POSTER);
  }
  s.turn = SAME;
  // Hinges on top and a stay on both sides.
  for (const e of [-1, 1]) {
    s.box(e * 0.2 - 0.035, e * 0.2 + 0.035, height - 0.03, height, -0.03, 0.03, STEEL, 'd');
    s.box(e * (w - 0.018) - 0.004, e * (w - 0.018) + 0.004, 0.34, 0.356, -0.15, 0.15, STEEL);
  }
  return s.finish('a_frame');
}

/** Granite post with a stainless foot, collar and cap and two reflective bands. */
export function buildBollard(): BufferGeometry {
  const s = new Shape();
  const { halfW: r, height: h } = EXTENTS.bollard;
  s.lathe([[r, -SKIRT_M], [r, 0.03], [r - 0.012, 0.045]], STEEL, 16);
  s.lathe([[r - 0.012, 0.045], [r - 0.018, 0.55]], GRANITE, 16);
  s.lathe([[r - 0.012, 0.55], [r - 0.012, 0.61]], BAND, 16);
  s.lathe([[r - 0.009, 0.61], [r - 0.009, 0.635]], STEEL, 16);
  s.lathe([[r - 0.012, 0.635], [r - 0.012, 0.695]], BAND, 16);
  s.lathe([[r - 0.018, 0.695], [r - 0.019, h - 0.075]], GRANITE, 16);
  s.lathe([[r - 0.012, h - 0.075], [r - 0.012, h - 0.05], [r - 0.03, h - 0.018], [r - 0.06, h - 0.004], [0, h]], STEEL, 16);
  return s.finish('bollard');
}

/** Pillar hydrant: flanged foot, barrel, domed bonnet, two hose outlets at the sides and the large one towards the street. */
export function buildHydrant(): BufferGeometry {
  const s = new Shape();
  const { halfW, halfD, height: h } = EXTENTS.hydrant;
  s.lathe([[0.16, -SKIRT_M], [0.16, 0.035], [0.15, 0.045], [0, 0.045]], CONCRETE, 16);
  s.lathe([[0.135, 0.045], [0.135, 0.085], [0.1, 0.1], [0.092, 0.14]], RED_DARK, 16);
  s.lathe([[0.092, 0.14], [0.088, 0.52], [0.1, 0.545], [0.112, 0.56], [0.112, 0.7], [0.128, 0.715]], RED, 16);
  s.lathe([[0.128, 0.715], [0.128, 0.75], [0.112, 0.762]], RED_DARK, 16);
  s.lathe([[0.112, 0.762], [0.1, 0.81], [0.066, 0.85], [0.03, 0.866]], RED, 16);
  s.lathe([[0.03, 0.866], [0.03, h - 0.004], [0.024, h], [0, h]], BRASS, 6);
  // Bolts of the foot.
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    s.turn = ([x, y, z]) => [x + Math.cos(a) * 0.118, y, z + Math.sin(a) * 0.118];
    s.lathe([[0.011, 0.085], [0.011, 0.1], [0, 0.101]], STEEL, 6);
  }
  // Outlets: a red neck, a brass collar and a brass cap with its square nut. The lathe is laid on its side.
  const outlet = (turn: Turn, reach: number, r: number, y: number): void => {
    s.turn = ([x, along, z]) => {
      const q = turn([x, along, z]);
      return [q[0], q[1] + y, q[2]];
    };
    s.lathe([[r * 0.82, 0.07], [r * 0.82, reach - 0.062]], RED, 12);
    s.lathe([[r, reach - 0.062], [r, reach - 0.026], [r * 0.86, reach - 0.018], [r * 0.4, reach - 0.018]], BRASS, 12);
    s.lathe([[r * 0.4, reach - 0.018], [r * 0.4, reach], [0, reach]], BRASS, 6);
  };
  outlet(([x, a, z]) => [a, -x, z], halfW, 0.045, 0.63);
  outlet(([x, a, z]) => [-a, x, z], halfW, 0.045, 0.63);
  outlet(([x, a, z]) => [x, z, -a], halfD, 0.066, 0.62);
  s.turn = SAME;
  // Plate towards the pavement.
  s.box(-0.075, 0.075, 0.3, 0.45, 0.07, 0.098, RED_DARK, 'b');
  s.quad([-0.069, 0.306, 0.0995], [0.069, 0.306, 0.0995], [0.069, 0.444, 0.0995], [-0.069, 0.444, 0.0995], sheet(CELLS.hydrant));
  return s.finish('hydrant');
}

/** Pad-mounted cabinet of the power company: concrete base, two doors, louvres, a sloping lid and the plates on both long sides. */
export function buildCabinet(): BufferGeometry {
  const s = new Shape();
  const { halfW, halfD, height: h } = EXTENTS.cabinet;
  const [w, d] = [halfW - 0.05, halfD - 0.055];
  const base = 0.12;
  s.box(-halfW, halfW, -SKIRT_M, base, -halfD, halfD, CONCRETE, 'd');
  s.box(-w + 0.02, w - 0.02, base, base + 0.05, -d + 0.02, d - 0.02, DARK, 'dt');
  const [y0, y1] = [base + 0.05, h - 0.09];
  s.box(-w, w, y0, y1, -d, d, CASE, 't');
  // Lid with a drip edge, higher in the middle.
  const e = 0.03;
  s.box(-w - e, w + e, y1, y1 + 0.035, -d - e, d + e, CASE_DARK, 't');
  s.quad([-w - e, y1 + 0.035, d + e], [w + e, y1 + 0.035, d + e], [w + e, h, 0], [-w - e, h, 0], CASE);
  s.quad([w + e, y1 + 0.035, -d - e], [-w - e, y1 + 0.035, -d - e], [-w - e, h, 0], [w + e, h, 0], CASE);
  for (const k of [1, -1]) {
    s.quad([k * (w + e), y1 + 0.035, k * (d + e)], [k * (w + e), y1 + 0.035, 0], [k * (w + e), h, 0], [k * (w + e), h, 0.0001 * k], CASE_DARK);
    s.quad([k * (w + e), y1 + 0.035, 0], [k * (w + e), y1 + 0.035, -k * (d + e)], [k * (w + e), h, -0.0001 * k], [k * (w + e), h, 0], CASE_DARK);
  }
  for (const side of [1, -1]) {
    s.turn = ([x, y, z]) => [x * side, y, z * side];
    const f = d + 0.012;
    // Doors stand a little proud, so that their seam shows.
    for (const k of [-1, 1]) {
      const [x0, x1] = k < 0 ? [-w + 0.03, -0.006] : [0.006, w - 0.03];
      s.box(x0, x1, y0 + 0.03, y1 - 0.03, d, f, CASE, 'b');
      s.quad([x0 + 0.07, y0 + 0.08, f + 0.002], [x1 - 0.07, y0 + 0.08, f + 0.002], [x1 - 0.07, y0 + 0.3, f + 0.002], [x0 + 0.07, y0 + 0.3, f + 0.002], { ...CASE, cell: CELLS.louvre });
      for (const y of [y0 + 0.14, y1 - 0.2]) s.box(k * (w - 0.032) - 0.012, k * (w - 0.032) + 0.012, y, y + 0.08, f, f + 0.012, STEEL, 'b');
    }
    s.box(0.03, 0.055, y0 + 0.5, y0 + 0.66, f, f + 0.03, STEEL, 'b');
    const top = y1 - 0.09;
    s.quad([-0.36, top - 0.32, f + 0.003], [-0.12, top - 0.32, f + 0.003], [-0.12, top, f + 0.003], [-0.36, top, f + 0.003], sheet(CELLS.warning));
    s.quad([0.12, top - 0.14, f + 0.003], [0.4, top - 0.14, f + 0.003], [0.4, top, f + 0.003], [0.12, top, f + 0.003], sheet(CELLS.plate));
  }
  s.turn = SAME;
  return s.finish('cabinet');
}
