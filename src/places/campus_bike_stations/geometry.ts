/**
 * Shapes of 'campus_bike_stations', metres:
 *   buildRail    the steel rail with four docking posts and the cradles that hold the front wheels. Frame of the station.
 *   buildKiosk   the slim information pillar. Its origin is the middle of its own foot.
 *   buildPanels  title, name and instructions on both faces of the pillar. Same frame as the pillar.
 * +z points at the person who comes to take a bike. Everything ends SKIRT_M below the ground, so that no gap shows on a slope.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from 'three/webgpu';
import { GUIDE_PART, namePart, partUv, TITLE_PART } from './atlas.ts';
import type { Part } from './atlas.ts';
import { DOCK_U_M, GREEN } from './sites.ts';

type V = readonly [number, number, number];
/** Colour and surface: how rough, how metallic, and how much light it gives off at night. */
interface Coat { readonly hex: string; readonly rough: number; readonly metal: number; readonly glow: number }
const coat = (hex: string, rough: number, metal: number, glow = 0): Coat => ({ hex, rough, metal, glow });

const CHARCOAL = coat('#2b2f33', 0.5, 0.55);
const DARK = coat('#17191b', 0.62, 0.3);
const WHITE = coat('#eef1ee', 0.38, 0.05);
const LEAF = coat(GREEN, 0.4, 0.05);
const STEEL = coat('#aeb4b8', 0.32, 0.85);
const LAMP = coat('#7dff4d', 0.3, 0, 1);

export const SKIRT_M = 0.08;
export const KIOSK_HEIGHT_M = 2.14;

/** Collects triangles without shared corners. */
class Mould {
  readonly #p: number[] = [];
  readonly #n: number[] = [];
  readonly #c: number[] = [];
  readonly #f: number[] = [];
  readonly #tone = new Color();

  /** Corners run counter-clockwise as seen from the front. Without normals the face is flat. */
  tri(a: V, b: V, c: V, k: Coat, normals?: readonly [V, V, V]): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const l = Math.hypot(...n);
    if (l < 1e-10) return;
    const flat: V = [n[0] / l, n[1] / l, n[2] / l];
    this.#tone.set(k.hex);
    [a, b, c].forEach((q, i) => {
      this.#p.push(...q);
      this.#n.push(...(normals?.[i] ?? flat));
      this.#c.push(this.#tone.r, this.#tone.g, this.#tone.b);
      this.#f.push(k.rough, k.metal, k.glow);
    });
  }

  quad(a: V, b: V, c: V, d: V, k: Coat, n?: readonly [V, V, V, V]): void {
    this.tri(a, b, c, k, n && [n[0], n[1], n[2]]);
    this.tri(a, c, d, k, n && [n[0], n[2], n[3]]);
  }

  /** A column over an outline with cut corners. The upper edge is bevelled, the underside stays open unless closed is set. */
  block(x: number, z: number, w: number, d: number, y0: number, y1: number, k: Coat, corner = 0.01, bevel = 0.008, closed = false): void {
    const ring = (y: number, q: number): V[] => {
      const [hw, hd, c] = [w / 2 - q, d / 2 - q, Math.max(0.0005, corner)];
      return ([[-hw + c, hd], [hw - c, hd], [hw, hd - c], [hw, -hd + c], [hw - c, -hd], [-hw + c, -hd], [-hw, -hd + c], [-hw, hd - c]] as const).map(([u, v]): V => [x + u, y, z + v]);
    };
    const [low, high, lid] = [ring(y0, 0), ring(y1 - bevel, 0), ring(y1, bevel)];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      this.quad(low[i]!, low[j]!, high[j]!, high[i]!, k);
      this.quad(high[i]!, high[j]!, lid[j]!, lid[i]!, k);
    }
    for (let i = 1; i < 7; i++) {
      this.tri(lid[0]!, lid[i]!, lid[i + 1]!, k);
      if (closed) this.tri(low[0]!, low[i + 1]!, low[i]!, k);
    }
  }

  /** A bent tube through the points, with round joints and flat ends. */
  tube(path: readonly V[], r: number, k: Coat, sides = 10): void {
    const dir = (a: V, b: V): V => { const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l]; };
    const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
    const along = path.map((q, i): V => {
      const a = i > 0 ? dir(path[i - 1]!, q) : dir(q, path[1]!);
      const b = i < path.length - 1 ? dir(q, path[i + 1]!) : a;
      return unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
    });
    // Every path here lies in one plane, so one fixed side vector serves the whole tube.
    let side: V = [1, 0, 0];
    if (Math.abs(along[0]![0]) > 0.9) side = [0, 0, 1];
    const rings = path.map((q, i) => {
      const e = unit(cross(along[i]!, side));
      const f = cross(along[i]!, e);
      return Array.from({ length: sides }, (_, j) => {
        const t = (j / sides) * Math.PI * 2;
        const [c, s] = [Math.cos(t), Math.sin(t)];
        const n: V = [e[0] * c + f[0] * s, e[1] * c + f[1] * s, e[2] * c + f[2] * s];
        return { n, p: [q[0] + n[0] * r, q[1] + n[1] * r, q[2] + n[2] * r] as V };
      });
    });
    for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < sides; j++) {
      const [a, b, c, d] = [rings[i]![j]!, rings[i]![(j + 1) % sides]!, rings[i + 1]![(j + 1) % sides]!, rings[i + 1]![j]!];
      this.quad(a.p, b.p, c.p, d.p, k, [a.n, b.n, c.n, d.n]);
    }
    const [first, last] = [rings[0]!, rings[rings.length - 1]!];
    for (let j = 1; j + 1 < sides; j++) {
      this.tri(first[0]!.p, first[j + 1]!.p, first[j]!.p, k);
      this.tri(last[0]!.p, last[j]!.p, last[j + 1]!.p, k);
    }
  }

  build(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = 'campus_bike_stations.' + name;
    g.setAttribute('position', new Float32BufferAttribute(this.#p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.#n, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.#c, 3));
    g.setAttribute('aFinish', new Float32BufferAttribute(this.#f, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Middle line of the rail and of the posts on it. */
const RAIL_V = -0.8;
/** Half the gap between the hoops. The tyre is 7 cm wide, its fork begins behind them. */
const HOOP_U = 0.066;

export function buildRail(): BufferGeometry {
  const m = new Mould();
  const [from, to] = [DOCK_U_M[0]! - 0.3, DOCK_U_M[DOCK_U_M.length - 1]! + 0.3];
  const middle = (from + to) / 2;
  m.block(middle, RAIL_V, to - from, 0.17, -SKIRT_M, 0.05, CHARCOAL, 0.012, 0.01);
  m.block(middle, RAIL_V + 0.068, to - from - 0.06, 0.02, 0.045, 0.056, LEAF, 0.002, 0.002);
  // Anchor plates between the posts, each with two bolts.
  for (let i = 0; i <= DOCK_U_M.length; i++) {
    const u = i === 0 ? from + 0.09 : i === DOCK_U_M.length ? to - 0.09 : (DOCK_U_M[i - 1]! + DOCK_U_M[i]!) / 2;
    m.block(u, RAIL_V - 0.01, 0.13, 0.11, 0.045, 0.06, STEEL, 0.012, 0.003);
    for (const s of [-1, 1]) m.tube([[u + s * 0.04, 0.055, RAIL_V - 0.01], [u + s * 0.04, 0.074, RAIL_V - 0.01]], 0.011, DARK, 6);
  }
  // The bar that ties the posts together.
  m.tube([[DOCK_U_M[0]!, 0.46, RAIL_V - 0.02], [DOCK_U_M[DOCK_U_M.length - 1]!, 0.46, RAIL_V - 0.02]], 0.021, LEAF);
  for (const u of DOCK_U_M) {
    m.block(u, RAIL_V, 0.15, 0.13, 0.045, 0.2, CHARCOAL, 0.025, 0.01);
    m.block(u, RAIL_V, 0.13, 0.11, 0.19, 0.7, WHITE, 0.028, 0.006);
    m.block(u, RAIL_V, 0.146, 0.126, 0.69, 0.775, LEAF, 0.034, 0.024, true);
    // Lock slot, card reader and the lamp that shows a dock in service.
    const face = RAIL_V + 0.055;
    m.block(u, face + 0.004, 0.074, 0.018, 0.25, 0.4, DARK, 0.004, 0.004, true);
    m.block(u, face + 0.003, 0.082, 0.014, 0.53, 0.645, CHARCOAL, 0.004, 0.004, true);
    m.block(u, face + 0.009, 0.05, 0.01, 0.6, 0.614, LAMP, 0.002, 0.002, true);
    // Two hoops hold the front wheel, two low guides lead it in.
    for (const s of [-1, 1]) {
      const x = u + s * HOOP_U;
      m.tube([[x, 0.03, RAIL_V + 0.07], [x, 0.3, RAIL_V + 0.085], [x, 0.375, RAIL_V + 0.115], [x, 0.4, RAIL_V + 0.16], [x, 0.375, RAIL_V + 0.205], [x, 0.3, RAIL_V + 0.232], [x, -SKIRT_M, RAIL_V + 0.255]], 0.012, STEEL);
      m.block(x, RAIL_V + 0.34, 0.014, 0.52, -SKIRT_M, 0.034, CHARCOAL, 0.003, 0.004);
    }
  }
  return m.build('rail');
}

export const BODY_W_M = 0.46;
const BODY_D = 0.12;

export function buildKiosk(): BufferGeometry {
  const m = new Mould();
  m.block(0, 0, 0.5, 0.3, -SKIRT_M, 0.02, CHARCOAL, 0.02, 0.008);
  for (const x of [-0.21, 0.21]) for (const z of [-0.11, 0.11]) m.tube([[x, 0.015, z], [x, 0.036, z]], 0.012, STEEL, 6);
  m.block(0, 0, BODY_W_M, BODY_D, 0.015, 2.05, CHARCOAL, 0.02, 0.006);
  m.block(0, 0, BODY_W_M + 0.02, BODY_D + 0.02, 2.045, KIOSK_HEIGHT_M, LEAF, 0.028, 0.02, true);
  for (const s of [-1, 1]) {
    // White apron with a green foot, and the reader for phones and cards above it.
    m.block(0, s * BODY_D / 2, BODY_W_M - 0.06, 0.012, 0.18, 0.82, WHITE, 0.003, 0.003, true);
    m.block(0, s * BODY_D / 2, BODY_W_M - 0.06, 0.014, 0.1, 0.175, LEAF, 0.003, 0.003, true);
    m.block(0, s * (BODY_D / 2 + 0.004), 0.17, 0.022, 0.86, 0.965, DARK, 0.006, 0.006, true);
    m.block(0, s * (BODY_D / 2 + 0.014), 0.1, 0.006, 0.905, 0.919, LAMP, 0.001, 0.001, true);
    // A thin line of light down both edges.
    m.block(s * BODY_W_M / 2, 0, 0.006, 0.022, 0.1, 2.0, LAMP, 0.001, 0.001, true);
  }
  return m.build('kiosk');
}

/** Width of the sheets, and how far they stand in front of the pillar. */
const SHEET_W = 0.42;
const SHEET_Z = BODY_D / 2 + 0.005;

/** aSign is 1 on the name, which every station takes from its own part of the atlas, and 0 elsewhere. */
export function buildPanels(): BufferGeometry {
  const p: number[] = [];
  const n: number[] = [];
  const t: number[] = [];
  const own: number[] = [];
  let top = 2.025;
  for (const [part, sign] of [[TITLE_PART, 0], [namePart(0), 1], [GUIDE_PART, 0]] as const satisfies readonly (readonly [Part, number])[]) {
    const h = (SHEET_W * part[3]) / part[2];
    const { u0, u1, v0, v1 } = partUv(part);
    for (const s of [1, -1]) {
      const [l, r, z] = [(-SHEET_W / 2) * s, (SHEET_W / 2) * s, SHEET_Z * s];
      for (const [x, y, u, v] of [[l, top - h, u0, v0], [r, top - h, u1, v0], [r, top, u1, v1], [l, top - h, u0, v0], [r, top, u1, v1], [l, top, u0, v1]] as const) {
        p.push(x, y, z);
        n.push(0, 0, s);
        t.push(u, v);
        own.push(sign);
      }
    }
    top -= h + 0.012;
  }
  const g = new BufferGeometry();
  g.name = 'campus_bike_stations.panels';
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new Float32BufferAttribute(t, 2));
  g.setAttribute('aSign', new Float32BufferAttribute(own, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
