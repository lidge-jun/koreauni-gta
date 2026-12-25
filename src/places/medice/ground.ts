/** Parts that depend on the real terrain: footings under a building and aprons in front of its doors. Built when the place loads. */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import type { FloorSpec, Surface, WorldQuery } from '../../contracts/world.ts';

export type P2 = readonly [number, number];
export interface ApronSpec { a: P2; b: P2; /** sill height above the building's zero */ y: number; /** longest run, metres */ max: number; surface: Surface }
export interface Frame { ox: number; oz: number; /** height of the building's zero, absolute */ y: number; cos: number; sin: number }
export const makeFrame = (origin: P2, yaw: number, y: number): Frame => ({ ox: origin[0], oz: origin[1], y, cos: Math.cos(yaw), sin: Math.sin(yaw) });
export const toWorld = (f: Frame, x: number, z: number): [number, number] => [f.ox + x * f.cos + z * f.sin, f.oz - x * f.sin + z * f.cos];
export const toLocal = (f: Frame, x: number, z: number): [number, number] => { const dx = x - f.ox, dz = z - f.oz; return [dx * f.cos - dz * f.sin, dx * f.sin + dz * f.cos]; };
const centroid = (r: readonly P2[]): [number, number] => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
type Heights = Pick<WorldQuery, 'terrainHeight'>;

/** Highest ground inside and around an outline, so that no terrain comes up through the lowest floor; or the median, for sites without floors on the ground. */
export function highestGround(world: Heights, origin: P2, yaw: number, ring: readonly P2[], middle = false): number {
  const all: number[] = [], f = makeFrame(origin, yaw, 0), xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); 
  const inside = (x: number, z: number): boolean => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i], [bx, bz] = ring[j]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; } return c; };
  for (let x = Math.min(...xs); x <= Math.max(...xs) + 1.9; x += 2) for (let z = Math.min(...zs); z <= Math.max(...zs) + 1.9; z += 2) if (inside(x, z)) all.push(world.terrainHeight(...toWorld(f, x, z)));
  for (const [x, z] of ring) all.push(world.terrainHeight(...toWorld(f, x, z)));
  const y = middle ? all.sort((a, b) => a - b)[all.length >> 1] : Math.max(...all);
  if (!Number.isFinite(y)) throw new Error('an outline without ground');
  return y;
}

/** Collects quads in the attribute layout of the kit. */
export class Strip {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly uvs: number[] = []; readonly col: number[] = []; readonly idx: number[] = [];
  quad(p: readonly (readonly [number, number, number])[], uv: readonly P2[], tint: number, wear: readonly number[]): void {
    const [a, b, c, d] = p, u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); if (l < 1e-6) return;
    const k = this.pos.length / 3, t = [16, 8, 0].map((s) => Math.sqrt((((tint >> s) & 255) / 255) ** 2.2));
    p.forEach((q, i) => { this.pos.push(...q); this.nor.push(n[0] / l, n[1] / l, n[2] / l); this.uvs.push(...uv[i]); this.col.push(t[0], t[1], t[2], wear[i]); }); this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  get empty(): boolean { return this.idx.length === 0; }
  geometry(): BufferGeometry {
    const g = new BufferGeometry(), f = (a: number[], n: number): BufferAttribute => new BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', f(this.pos, 3)); g.setAttribute('normal', f(this.nor, 3)); g.setAttribute('uv', f(this.uvs, 2)); g.setAttribute('uv1', f(new Array((this.pos.length / 3) * 2).fill(0), 2)); g.setAttribute('color', f(this.col, 4)); g.setIndex(this.idx); return g;
  }
  mesh(): { vertices: Float32Array; indices: Uint32Array } { return { vertices: new Float32Array(this.pos), indices: new Uint32Array(this.idx) }; }
}

/** Wall from the building's zero down into the ground along the outline. ring runs in either direction. */
export function footing(world: Heights, f: Frame, ring: readonly P2[], tint = 0x85817a, out = 0.12): Strip {
  const s = new Strip(), area = ring.reduce((t, p, i) => { const q = ring[(i + 1) % ring.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0), r = area < 0 ? [...ring].reverse() : ring; let run = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue;
    // With the outline in this order the building lies on the right of a to b in the x, z plane, so outside is (dz, -dx).
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, nx = dz * out, nz = -dx * out, n = Math.max(1, Math.ceil(L / 2));
    const low = (t: number): number => world.terrainHeight(...toWorld(f, a[0] + dx * t + nx, a[1] + dz * t + nz)) - f.y;
    for (let k = 0; k < n; k++) {
      const t0 = (L * k) / n - (k === 0 ? out : 0), t1 = (L * (k + 1)) / n + (k === n - 1 ? out : 0), y0 = low(t0), y1 = low(t1); if (y0 > 0 && y1 > 0) continue;
      const p = (t: number, y: number): [number, number, number] => [a[0] + dx * t + nx, y, a[1] + dz * t + nz], b0 = Math.min(0, y0) - 0.5, b1 = Math.min(0, y1) - 0.5;
      s.quad([p(t1, b1), p(t0, b0), p(t0, 0.02), p(t1, 0.02)], [[run + t1, b1], [run + t0, b0], [run + t0, 0], [run + t1, 0]], tint, [1, 1, 0.5, 0.5]);
      s.quad([p(t0, 0.02), [a[0] + dx * t0, 0.02, a[1] + dz * t0], [a[0] + dx * t1, 0.02, a[1] + dz * t1], p(t1, 0.02)], [[t0, 0], [t0, out], [t1, out], [t1, 0]], tint, [0.6, 0.6, 0.6, 0.6]);
    }
    run += L;
  }
  return s;
}

export interface Apron { strip: Strip; floors: FloorSpec[]; surface: Surface; /** share, 0.1 is ten percent */ slope: number }
/** Ramp from a door sill to the terrain. It gets as long as it needs to stay under ten percent, up to its limit. */
export function apron(world: Heights, f: Frame, a: ApronSpec, ring: readonly P2[], id: string, tint = 0x8b8983): Apron {
  const [cx, cz] = centroid(ring), W = Math.hypot(a.b[0] - a.a[0], a.b[1] - a.a[1]), dx = (a.b[0] - a.a[0]) / W, dz = (a.b[1] - a.a[1]) / W; let nx = dz, nz = -dx;
  if (((a.a[0] + a.b[0]) / 2 - cx) * nx + ((a.a[1] + a.b[1]) / 2 - cz) * nz < 0) { nx = -nx; nz = -nz; }
  const ground = (u: number, l: number): number => world.terrainHeight(...toWorld(f, a.a[0] + dx * u + nx * l, a.a[1] + dz * u + nz * l)) - f.y, fall = (l: number): number => Math.max(...[0, W / 2, W].map((u) => Math.abs(a.y - ground(u, l))));
  let L = 0.8; while (L < a.max && fall(L) / L > 0.1) L += 0.4; L = Math.min(L, a.max);
  const s = new Strip(), nu = Math.max(1, Math.ceil(W / 2)), nl = Math.max(1, Math.ceil(L)), y = (u: number, l: number): number => { const t = l / L, e = ground(u, L) + 0.015; return Math.max(a.y + (e - a.y) * t, l > 0 ? ground(u, l) + 0.015 : -Infinity); };
  const p = (u: number, l: number, v?: number): [number, number, number] => [a.a[0] + dx * u + nx * l, v ?? y(u, l), a.a[1] + dz * u + nz * l], flip = dx * nz - dz * nx > 0;
  const put = (q: [number, number, number][], t: P2[], wear: number[]): void => { if (flip) s.quad([q[3], q[2], q[1], q[0]], [t[3], t[2], t[1], t[0]], tint, [wear[3], wear[2], wear[1], wear[0]]); else s.quad(q, t, tint, wear); };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nl; j++) { const u0 = (W * i) / nu, u1 = (W * (i + 1)) / nu, l0 = (L * j) / nl, l1 = (L * (j + 1)) / nl; put([p(u0, l0), p(u1, l0), p(u1, l1), p(u0, l1)], [[u0, l0], [u1, l0], [u1, l1], [u0, l1]], [0.5, 0.5, 0.7, 0.7]); }
  for (const u of [0, W]) for (let j = 0; j < nl; j++) {
    const l0 = (L * j) / nl, l1 = (L * (j + 1)) / nl, q = [p(u, l0, Math.min(ground(u, l0), a.y) - 0.4), p(u, l1, ground(u, l1) - 0.4), p(u, l1), p(u, l0)], t: P2[] = [[l0, 0], [l1, 0], [l1, 0.4], [l0, 0.4]];
    if (u === 0) put([q[1], q[0], q[3], q[2]], [t[1], t[0], t[3], t[2]], [1, 1, 0.6, 0.6]); else put(q, t, [1, 1, 0.6, 0.6]);
  }
  const drop = fall(L), floors: FloorSpec[] = [];
  if (drop > 0.2) for (let j = 0; j < nl; j++) { const l0 = (L * j) / nl, l1 = (L * (j + 1)) / nl; floors.push({ id: `${id}${j}`, y: f.y + Math.max(y(W / 2, l0), y(W / 2, l1)), surface: a.surface, ring: [[0, l0], [W, l0], [W, l1], [0, l1]].map(([u, l]) => toWorld(f, a.a[0] + dx * u + nx * l, a.a[1] + dz * u + nz * l)), ceilingY: f.y + a.y + 3 }); }
  return { strip: s, floors, surface: a.surface, slope: drop / L };
}
