/**
 * Builds the shapes of 'campus_terraces'. The front looks towards +z and the ground is y = 0. Beside position and normal each corner carries
 *   aMap    u and v in the atlas, metalness, and which colour applies (see INK)
 *   aPaint  colour and roughness
 */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { ATLAS_H, ATLAS_W, CELLS } from './atlas.ts';
import type { Rect } from './atlas.ts';

export type V3 = readonly [number, number, number];
/** plain: as painted. a and b: multiplied by the first or second tint of the instance. glow: lit at night. */
export const INK = { plain: 0, a: 1, b: 2, glow: 3 } as const;
export interface Paint {
  readonly colour: number;
  readonly rough: number;
  readonly metal: number;
  readonly ink?: number;
  readonly cell?: Rect;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Turn about y and shift that applies to everything drawn inside Shape.at(). */
interface Frame { readonly x: number; readonly y: number; readonly z: number; readonly sin: number; readonly cos: number }
const HOME: Frame = { x: 0, y: 0, z: 0, sin: 0, cos: 1 };

export class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly map: number[] = [];
  private readonly paint: number[] = [];
  private readonly index: number[] = [];
  private readonly colour = new Color();
  private frame: Frame = HOME;

  /** Draws with the origin moved to (x, y, z) and turned by yaw. */
  at(x: number, y: number, z: number, yaw: number, draw: (s: this) => void): this {
    const before = this.frame;
    this.frame = { x, y, z, sin: Math.sin(yaw), cos: Math.cos(yaw) };
    draw(this);
    this.frame = before;
    return this;
  }

  private vertex(p: V3, n: V3, u: number, v: number, paint: Paint, light: number): number {
    const f = this.frame;
    const r = paint.cell ?? CELLS.white;
    // A rim of every cell stays unused, so that its neighbour does not shine through.
    const pad = paint.cell ? 3 : 16;
    this.position.push(f.x + p[0] * f.cos + p[2] * f.sin, f.y + p[1], f.z - p[0] * f.sin + p[2] * f.cos);
    this.normal.push(n[0] * f.cos + n[2] * f.sin, n[1], -n[0] * f.sin + n[2] * f.cos);
    this.map.push((r.x + pad + (r.w - 2 * pad) * u) / ATLAS_W, (r.y + pad + (r.h - 2 * pad) * v) / ATLAS_H, paint.metal, paint.ink ?? INK.plain);
    this.colour.setHex(paint.colour);
    this.paint.push(this.colour.r * light, this.colour.g * light, this.colour.b * light, paint.rough);
    return this.position.length / 3 - 1;
  }

  /** Corners run counter-clockwise from the lower left, seen from the front. low: brightness of the first two corners. */
  quad(a: V3, b: V3, c: V3, d: V3, p: Paint, low = 1, high = 1): this {
    const n = unit(cross(sub(b, a), sub(d, a)));
    const i = this.vertex(a, n, 0, 1, p, low);
    this.vertex(b, n, 1, 1, p, low);
    this.vertex(c, n, 1, 0, p, high);
    this.vertex(d, n, 0, 0, p, high);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  /** Upright box. leave names sides nobody sees: l, r, d (down), t (top), b (back), f (front). low darkens its lower edge. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, p: Paint, leave = '', low = 0.82): this {
    if (!leave.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], p, low);
    if (!leave.includes('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], p, low);
    if (!leave.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], p, low);
    if (!leave.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], p, low);
    if (!leave.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], p);
    if (!leave.includes('d')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], p, low * 0.8, low * 0.8);
    return this;
  }

  /** Round bar through all points, bent without a joint. Its ends stay open unless caps is set. */
  rod(points: readonly V3[], radius: number, p: Paint, sides = 6, caps = false): this {
    let side: V3 | null = null;
    let last: number[] | null = null;
    points.forEach((q, k) => {
      const dir = unit(sub(points[Math.min(points.length - 1, k + 1)]!, points[Math.max(0, k - 1)]!));
      const lead: V3 = side ?? (Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
      const w = unit(cross(dir, lead));
      const u = unit(cross(w, dir));
      side = u;
      const ring: number[] = [];
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const n: V3 = [u[0] * Math.cos(a) + w[0] * Math.sin(a), u[1] * Math.cos(a) + w[1] * Math.sin(a), u[2] * Math.cos(a) + w[2] * Math.sin(a)];
        ring.push(this.vertex([q[0] + n[0] * radius, q[1] + n[1] * radius, q[2] + n[2] * radius], n, 0.5, 0.5, p, 1));
      }
      if (last) this.band(last, ring);
      last = ring;
      if (caps && (k === 0 || k === points.length - 1)) {
        const e = k === 0 ? -1 : 1;
        const n: V3 = [dir[0] * e, dir[1] * e, dir[2] * e];
        const rim = ring.slice(0, sides).map((_, i) => {
          const a = (i / sides) * Math.PI * 2 * e;
          return this.vertex(
            [0, 1, 2].map((c) => q[c]! + (u[c]! * Math.cos(a) + w[c]! * Math.sin(a)) * radius) as unknown as V3, n, 0.5, 0.5, p, 1);
        });
        for (let i = 1; i + 1 < rim.length; i++) this.index.push(rim[0]!, rim[i]!, rim[i + 1]!);
      }
    });
    return this;
  }

  /** Joins two rings of equal length, the second further along the bar. */
  private band(a: readonly number[], b: readonly number[]): void {
    for (let i = 0; i + 1 < a.length; i++) this.index.push(a[i]!, a[i + 1]!, b[i + 1]!, a[i]!, b[i + 1]!, b[i]!);
  }

  /** Turned body about an upright axis. The profile runs from bottom to top as [radius, height]. */
  lathe(x: number, y: number, z: number, profile: readonly (readonly [number, number])[], p: Paint, sides = 12): this {
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, y0] = profile[k]!;
      const [r1, y1] = profile[k + 1]!;
      const slope = unit([y1 - y0, r0 - r1, 0]);
      const ring = (r: number, h: number): number[] => Array.from({ length: sides + 1 }, (_, i) => {
        const a = (-i / sides) * Math.PI * 2;
        return this.vertex([x + Math.cos(a) * r, y + h, z + Math.sin(a) * r], [Math.cos(a) * slope[0], slope[1], Math.sin(a) * slope[0]], 0.5, 0.5, p, 1);
      });
      const a = ring(r0, y0);
      const b = ring(r1, y1);
      for (let i = 0; i < sides; i++) {
        if (r0 > 1e-6) this.index.push(a[i]!, a[i + 1]!, b[i + 1]!);
        if (r1 > 1e-6) this.index.push(a[i]!, b[i + 1]!, b[i]!);
      }
    }
    return this;
  }

  /** Closed ring in the plane of y and z: a tyre or a rim about the axle along x. */
  hoop(cy: number, cz: number, radius: number, thick: number, p: Paint, around = 20, sides = 5): this {
    const rings: number[][] = [];
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      rings.push(Array.from({ length: sides + 1 }, (_, k) => {
        const b = (k / sides) * Math.PI * 2;
        const n: V3 = [Math.sin(b), Math.cos(b) * c, Math.cos(b) * s];
        return this.vertex([n[0] * thick, cy + c * radius + n[1] * thick, cz + s * radius + n[2] * thick], n, 0.5, 0.5, p, 1);
      }));
    }
    for (let i = 0; i < around; i++) this.band(rings[i + 1]!, rings[i]!);
    return this;
  }

  /** Flat disc that faces along +x or -x. */
  disc(x: number, cy: number, cz: number, radius: number, e: 1 | -1, p: Paint, sides = 12): this {
    const rim = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2 * e;
      return this.vertex([x, cy + Math.cos(a) * radius, cz + Math.sin(a) * radius], [e, 0, 0], 0.5, 0.5, p, 1);
    });
    for (let i = 1; i + 1 < sides; i++) this.index.push(rim[0]!, rim[i]!, rim[i + 1]!);
    return this;
  }

  finish(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = 'campus_terraces.' + name;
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
