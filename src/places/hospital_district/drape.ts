import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import type { GroundPiece } from './types.ts';

type P2 = readonly [number, number];
const area = (r: readonly P2[]): number => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]!; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
/** The part of a convex polygon inside another convex one. Both run the same way round. */
export function clip(subject: readonly P2[], by: readonly P2[]): P2[] {
  let out = [...subject]; const way = Math.sign(area(by)) || 1;
  for (let i = 0; i < by.length && out.length; i++) {
    const a = by[i]!, b = by[(i + 1) % by.length]!, side = (p: P2): number => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * way, last = out; out = [];
    for (let j = 0; j < last.length; j++) {
      const p = last[j]!, q = last[(j + 1) % last.length]!, sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p); if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
  }
  return out;
}
export interface Sheet { position: number[]; normal: number[]; uv: number[]; color: number[]; index: number[] }
/**
 * Lays convex pieces on the terrain. They are cut along the triangles of the height field, so they lie exactly on what the player walks on.
 * Where a place has put a floor over the terrain (the apron of the emergency room), height() answers with that floor.
 */
export function drape(world: Pick<WorldQuery, 'terrain' | 'terrainHeight'>, pieces: readonly GroundPiece[], origin: readonly number[], height?: (x: number, z: number) => number): Sheet {
  const out: Sheet = { position: [], normal: [], uv: [], color: [], index: [] }, { x0, z0, step } = world.terrain;
  for (const g of pieces) {
    let ring = g.ring.map((p) => [p[0]!, p[1]!] as const); const [a, b, , d] = ring as [P2, P2, P2, P2], uv = g.uv; if (area(ring) > 0) ring = [...ring].reverse();
    // Signs are parallelograms: a corner with two edges says where every other point lies on the picture.
    const e = [b[0] - a[0], b[1] - a[1]] as const, f = [d[0] - a[0], d[1] - a[1]] as const, det = e[0] * f[1] - e[1] * f[0], at = (x: number, z: number): [number, number] => {
      if (!uv) return [x, -z]; const dx = x - a[0], dz = z - a[1], u = (dx * f[1] - dz * f[0]) / det, v = (e[0] * dz - e[1] * dx) / det, [p, q, , r] = uv as [readonly number[], readonly number[], readonly number[], readonly number[]]; return [p[0]! + (q[0]! - p[0]!) * u + (r[0]! - p[0]!) * v, p[1]! + (q[1]! - p[1]!) * u + (r[1]! - p[1]!) * v];
    };
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), i0 = Math.floor((Math.min(...xs) - x0) / step), i1 = Math.floor((Math.max(...xs) - x0) / step), j0 = Math.floor((Math.min(...zs) - z0) / step), j1 = Math.floor((Math.max(...zs) - z0) / step);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const X = x0 + i * step, Z = z0 + j * step, A: P2 = [X, Z], B: P2 = [X + step, Z], C: P2 = [X, Z + step], D: P2 = [X + step, Z + step];
      for (const t of [[A, C, B], [D, B, C]] as const) {
        const c = clip(ring, t); if (c.length < 3 || Math.abs(area(c)) < 1e-6) continue;
        const h = (p: P2): number => world.terrainHeight(p[0], p[1]), [p, q, r] = t, u = [q[0] - p[0], h(q) - h(p), q[1] - p[1]] as const, v = [r[0] - p[0], h(r) - h(p), r[1] - p[1]] as const, n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const, l = Math.hypot(...n) * Math.sign(n[1]), k = out.position.length / 3;
        // Points on an edge can round into the next cell, where the plane is another one; so the height comes from this triangle.
        const plane = (x: number, z: number): number => h(p) - (n[0] * (x - p[0]) + n[2] * (z - p[1])) / n[1];
        for (const w of c) { const y = plane(w[0], w[1]), top = height ? Math.max(y, height(w[0], w[1])) : y; out.position.push(w[0] - origin[0]!, top + g.lift - origin[1]!, w[1] - origin[2]!); out.normal.push(n[0] / l, n[1] / l, n[2] / l); out.uv.push(...at(w[0], w[1])); out.color.push(1, 1, 1, 0.4); }
        const flip = area(c) > 0; for (let m = 1; m + 1 < c.length; m++) out.index.push(k, flip ? k + m + 1 : k + m, flip ? k + m : k + m + 1);
      }
    }
  }
  return out;
}
export function toGeometry(s: Sheet): BufferGeometry {
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(s.position), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(s.normal), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(s.uv), 2)); g.setAttribute('color', new BufferAttribute(new Uint8Array(s.color.map((v) => Math.round(v * 255))), 4, true)); g.setIndex(s.index); return g;
}
