/** Collects the triangles of one mesh, site after site, so that a draw range can pick the sites in sight. */
import { BufferGeometry, Float32BufferAttribute, Sphere, Vector3 } from 'three/webgpu';

export type V3 = readonly [number, number, number];
/** Triangles of one site inside the index of a mesh. */
export interface Range { readonly start: number; readonly count: number; readonly sphere: Sphere | null }

export class MeshBuilder {
  readonly ranges: Range[] = [];
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly index: number[] = [];
  private readonly extra: { readonly name: string; readonly size: number; readonly data: number[] }[];
  private first = 0;
  private firstVertex = 0;

  /** extra: name and size of every attribute besides position and normal. */
  constructor(extra: readonly (readonly [string, number])[]) { this.extra = extra.map(([name, size]) => ({ name, size, data: [] })); }

  get triangles(): number { return this.index.length / 3; }

  vertex(p: V3, n: V3, ...values: readonly (readonly number[])[]): number {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.extra.forEach((e, i) => { for (let k = 0; k < e.size; k++) e.data.push(values[i][k]); });
    return this.position.length / 3 - 1;
  }
  triangle(a: number, b: number, c: number): void { this.index.push(a, b, c); }

  /** Flat convex face that looks towards out. */
  face(points: readonly V3[], out: V3, ...values: readonly (readonly number[])[]): void {
    // Sum over all edges: cut faces often begin with points on one straight line.
    let nx = 0, ny = 0, nz = 0;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length], ax = a[0] - points[0][0], ay = a[1] - points[0][1], az = a[2] - points[0][2], bx = b[0] - points[0][0], by = b[1] - points[0][1], bz = b[2] - points[0][2];
      nx += ay * bz - az * by; ny += az * bx - ax * bz; nz += ax * by - ay * bx;
    });
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 1e-9)) return;
    const turn = nx * out[0] + ny * out[1] + nz * out[2] < 0, s = (turn ? -1 : 1) / l;
    nx *= s; ny *= s; nz *= s;
    const v = points.map((p) => this.vertex(p, [nx, ny, nz], ...values));
    for (let i = 2; i < v.length; i++) if (turn) this.triangle(v[0], v[i], v[i - 1]); else this.triangle(v[0], v[i - 1], v[i]);
  }

  /** Ends a site. pad: metres that the shader may move a vertex. */
  close(pad = 0): void {
    const from = this.firstVertex * 3, n = this.position.length - from;
    let sphere: Sphere | null = null;
    if (n > 0) {
      const low = new Vector3(Infinity, Infinity, Infinity), high = low.clone().negate(), p = new Vector3();
      for (let i = from; i < this.position.length; i += 3) { p.fromArray(this.position, i); low.min(p); high.max(p); }
      sphere = new Sphere(low.clone().add(high).multiplyScalar(0.5), low.distanceTo(high) / 2 + pad);
    }
    this.ranges.push({ start: this.first, count: this.index.length - this.first, sphere });
    this.first = this.index.length;
    this.firstVertex = this.position.length / 3;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    for (const e of this.extra) g.setAttribute(e.name, new Float32BufferAttribute(e.data, e.size));
    g.setIndex(this.index);
    g.boundingSphere = new Sphere();
    return g;
  }
}
