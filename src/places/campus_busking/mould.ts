/**
 * Builds the shapes of 'campus_busking' from boxes, rods, flat bodies over an outline, trays and folded cloth. Triangles have no shared
 * corners, so every one carries its own normal, colour and surface.
 */
import { Color, Matrix4, Vector3 } from 'three/webgpu';

export type V = readonly [number, number, number];
/** Colour, how rough, how metallic, and its share in the light of the lamp and of the LED. */
export interface Coat { readonly hex: string; readonly rough: number; readonly metal: number; readonly lamp: number; readonly led: number }
export const coat = (hex: string, rough: number, metal: number, lamp = 0, led = 0): Coat => ({ hex, rough, metal, lamp, led });
/** Half widths along the length of the thing. */
export type Outline = readonly (readonly [along: number, half: number])[];

/** Collects triangles without shared corners, each moved by the matrix that is set at that moment. */
export class Mould {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly colour: number[] = [];
  readonly finish: number[] = [];
  readonly #m = new Matrix4();
  readonly #v = new Vector3();
  readonly #c = new Color();

  at(x = 0, y = 0, z = 0, turn = 0, pitch = 0, roll = 0): this {
    this.#m.makeRotationY(turn).multiply(new Matrix4().makeRotationX(pitch)).multiply(new Matrix4().makeRotationZ(roll)).setPosition(x, y, z);
    return this;
  }
  /** Corners run counter-clockwise as seen from the front. */
  tri(a: V, b: V, c: V, k: Coat): void {
    const [p, q, r] = [a, b, c].map((o) => this.#v.set(...o).applyMatrix4(this.#m).toArray());
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n);
    if (l < 1e-10) return;
    this.#c.set(k.hex);
    for (const o of [p, q, r]) {
      this.position.push(...o);
      this.normal.push(n[0] / l, n[1] / l, n[2] / l);
      this.colour.push(this.#c.r, this.#c.g, this.#c.b);
      this.finish.push(k.rough, k.metal, k.lamp, k.led);
    }
  }
  quad(a: V, b: V, c: V, d: V, k: Coat): void {
    this.tri(a, b, c, k);
    this.tri(a, c, d, k);
  }
  /** A box around x and z that stands on y0. */
  box(x: number, z: number, w: number, d: number, y0: number, y1: number, k: Coat): void {
    const [l, r, b, f] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
    this.quad([l, y0, f], [r, y0, f], [r, y1, f], [l, y1, f], k);
    this.quad([r, y0, b], [l, y0, b], [l, y1, b], [r, y1, b], k);
    this.quad([r, y0, f], [r, y0, b], [r, y1, b], [r, y1, f], k);
    this.quad([l, y0, b], [l, y0, f], [l, y1, f], [l, y1, b], k);
    this.quad([l, y1, f], [r, y1, f], [r, y1, b], [l, y1, b], k);
    this.quad([l, y0, b], [r, y0, b], [r, y0, f], [l, y0, f], k);
  }
  /** A cone or cylinder from a to b with closed ends. */
  rod(a: V, b: V, ra: number, k: Coat, sides = 8, rb = ra): void {
    const axis = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const e = new Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0).cross(axis).normalize();
    const f = new Vector3().crossVectors(axis, e);
    const ring = (o: V, r: number): V[] => Array.from({ length: sides }, (_, i): V => {
      const [c, s] = [Math.cos((i / sides) * Math.PI * 2) * r, Math.sin((i / sides) * Math.PI * 2) * r];
      return [o[0] + e.x * c + f.x * s, o[1] + e.y * c + f.y * s, o[2] + e.z * c + f.z * s];
    });
    const [low, high] = [ring(a, ra), ring(b, rb)];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(low[i], low[j], high[j], high[i], k);
      this.tri(a, low[j], low[i], k);
      this.tri(b, high[i], high[j], k);
    }
  }
  path(points: readonly V[], r: number, k: Coat, sides = 6): void {
    for (let i = 1; i < points.length; i++) this.rod(points[i - 1], points[i], r, k, sides);
  }
  /** A flat body over an outline: along +y, half widths along x, from z0 to z1. */
  slab(o: Outline, z0: number, z1: number, face: Coat, side: Coat): void {
    for (let i = 1; i < o.length; i++) {
      const [[a, ha], [b, hb]] = [o[i - 1], o[i]];
      this.quad([-ha, a, z1], [ha, a, z1], [hb, b, z1], [-hb, b, z1], face);
      this.quad([ha, a, z0], [-ha, a, z0], [-hb, b, z0], [hb, b, z0], side);
      this.quad([ha, a, z1], [ha, a, z0], [hb, b, z0], [hb, b, z1], side);
      this.quad([-ha, a, z0], [-ha, a, z1], [-hb, b, z1], [-hb, b, z0], side);
    }
  }
  /** An open tray over an outline, its mouth towards +z. */
  tray(o: Outline, depth: number, wall: number, out: Coat, lining: Coat, rim: Coat): void {
    const length = o[o.length - 1][0];
    const inner = o.map(([a, h]): readonly [number, number] => [wall + (a * (length - 2 * wall)) / length, Math.max(0, h - (h > 0 ? wall : 0))]);
    for (let i = 1; i < o.length; i++) {
      const [[a, ha], [b, hb], [c, hc], [d, hd]] = [o[i - 1], o[i], inner[i - 1], inner[i]];
      this.quad([ha, a, 0], [-ha, a, 0], [-hb, b, 0], [hb, b, 0], out);
      this.quad([-hc, c, wall], [hc, c, wall], [hd, d, wall], [-hd, d, wall], lining);
      for (const s of [1, -1]) {
        const face = (p: V, q: V, r: V, t: V, k: Coat): void => { if (s > 0) this.quad(p, q, r, t, k); else this.quad(q, p, t, r, k); };
        face([s * ha, a, depth], [s * ha, a, 0], [s * hb, b, 0], [s * hb, b, depth], out);
        face([s * hc, c, wall], [s * hc, c, depth], [s * hd, d, depth], [s * hd, d, wall], lining);
        face([s * hc, c, depth], [s * ha, a, depth], [s * hb, b, depth], [s * hd, d, depth], rim);
      }
    }
  }
}

/** Folded cloth over a box of this size: rounded shoulders, and a hem that swings in and out. */
export function drape(m: Mould, x: number, z: number, w: number, d: number, h: number, k: Coat): void {
  const around = 48;
  const ring = (y: number, grow: number, wave: number): V[] => Array.from({ length: around }, (_, i): V => {
    const a = (i / around) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const r = (Math.abs(c) ** 6 + Math.abs(s) ** 6) ** (-1 / 6);
    const fold = grow + wave * Math.sin(i * (Math.PI * 2) * (9 / around));
    return [x + c * r * (w / 2 + fold), y, z - s * r * (d / 2 + fold)];
  });
  const rings = [ring(0.012, 0.03, 0.014), ring(h * 0.55, 0.018, 0.008), ring(h - 0.02, 0.006, 0.002), ring(h + 0.012, -0.03, 0)];
  for (let q = 1; q < rings.length; q++) for (let i = 0; i < around; i++) {
    const j = (i + 1) % around;
    m.quad(rings[q - 1][i], rings[q - 1][j], rings[q][j], rings[q][i], k);
  }
  const lid = rings[rings.length - 1];
  for (let i = 0; i < around; i++) m.tri([x, h + 0.018, z], lid[i], lid[(i + 1) % around], k);
}
