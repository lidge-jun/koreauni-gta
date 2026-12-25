/**
 * Water stands level, but the ground under these outlines falls by up to 6.6 m, and no module may dig into the terrain. So each outline is
 * cut along contour lines of the terrain into level pools. Every pool stands just above its highest ground; at a contour line the
 * water of the upper pool falls into the lower one. That keeps the depth between SHALLOW_M and one step plus SHALLOW_M everywhere.
 */
import { ShapeUtils, Vector2 } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import { SHALLOW_M } from './sites.ts';
import type { P2 } from './sites.ts';

export type Ground = Pick<WorldQuery, 'terrain' | 'terrainHeight'>;
export interface Piece { readonly k: number; /** convex, positive area in x and z */ readonly poly: readonly P2[] }
/** Border between pool k - 1 and pool k. The lower pool lies on the right of the line: (dz, -dx). */
export interface Step { readonly k: number; readonly line: readonly P2[]; readonly closed: boolean }
export interface Terraces {
  /** Outline with positive area in x and z, so that (-dz, dx) points inside. */ readonly ring: readonly P2[];
  /** Ground heights between which the pools lie, one more than pools. */ readonly bounds: readonly number[];
  /** Height of the water of every pool. */ readonly levels: readonly number[];
  readonly pieces: readonly Piece[];
  readonly steps: readonly Step[];
}

export const area = (r: readonly P2[]): number => r.reduce((n, p, i) => { const q = r[(i + 1) % r.length]; return n + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
export function inside(x: number, z: number, r: readonly P2[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[i], [bx, bz] = r[j]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; }
  return c;
}
/** Metres from a point to a line. */
export function lineDistance(x: number, z: number, line: readonly P2[], closed: boolean): number {
  let d = Infinity;
  for (let i = closed ? 0 : 1; i < line.length; i++) {
    const a = line[(i || line.length) - 1], b = line[i], ux = b[0] - a[0], uz = b[1] - a[1], l = ux * ux + uz * uz, t = l > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[1]) * uz) / l)) : 0;
    d = Math.min(d, Math.hypot(x - a[0] - ux * t, z - a[1] - uz * t));
  }
  return d;
}

/** Number of the pool over ground of height h. */
export const poolOf = (t: Pick<Terraces, 'bounds' | 'levels'>, h: number): number => {
  const n = t.levels.length, low = t.bounds[0], high = t.bounds[n];
  return high > low ? Math.max(0, Math.min(n - 1, Math.floor(((h - low) / (high - low)) * n))) : 0;
};

/** Outline with positive area, without repeated points, and with a point at least every maxEdge metres. */
export function prepareRing(source: readonly P2[], maxEdge: number, road?: Pick<WorldQuery, 'nearestRoad'>): P2[] {
  const clean = source.filter((p, i) => { const q = source[(i || source.length) - 1]; return Number.isFinite(p[0] + p[1]) && Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.01; });
  if (clean.length < 3) return [];
  if (area(clean) < 0) clean.reverse();
  const out: P2[] = [];
  clean.forEach((a, i) => {
    const b = clean[(i + 1) % clean.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxEdge));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  // The ground draws paths over water, so a rim that reaches into a path has to give way.
  return !road ? out : out.map((p): P2 => {
    const hit = road.nearestRoad(p[0], p[1], { maxDistance: 5 }), need = hit ? hit.width / 2 + 0.12 : 0;
    if (!hit || !(hit.distance > 0.2) || hit.distance >= need) return p;
    return [hit.point.x + ((p[0] - hit.point.x) / hit.distance) * need, hit.point.z + ((p[1] - hit.point.z) / hit.distance) * need];
  });
}

/** Part of a convex polygon where f >= 0. cut receives the two points on the line f = 0. */
function clip(poly: readonly P2[], f: (p: P2) => number, cut?: P2[]): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], a = f(p), b = f(q);
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) { const s = a / (a - b), m: P2 = [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]; out.push(m); cut?.push(m); }
  }
  return out;
}

/** Joins directed segments that meet end to start. */
function chain(segments: readonly (readonly [P2, P2])[], k: number): Step[] {
  const key = (p: P2): string => Math.round(p[0] * 200) + '_' + Math.round(p[1] * 200), from = new Map<string, number[]>(), arrivals = new Map<string, number>(), used = new Set<number>(), out: Step[] = [];
  segments.forEach(([a, b], i) => { const s = key(a), e = key(b); from.set(s, [...(from.get(s) ?? []), i]); arrivals.set(e, (arrivals.get(e) ?? 0) + 1); });
  const follow = (first: number): void => {
    const line: P2[] = [segments[first][0]], start = key(line[0]);
    let i: number | undefined = first, closed = false;
    while (i !== undefined) {
      used.add(i);
      const end: P2 = segments[i][1];
      if (key(end) === start) { closed = true; break; }
      line.push(end);
      i = from.get(key(end))?.find((n) => !used.has(n));
    }
    // Points a finger apart come from the seams between terrain triangles.
    const thin = line.filter((p, n) => n === 0 || n === line.length - 1 || Math.hypot(p[0] - line[n - 1][0], p[1] - line[n - 1][1]) > 0.05);
    if (thin.length > 1) out.push({ k, line: thin, closed: closed && thin.length > 2 });
  };
  segments.forEach(([a], i) => { if (!used.has(i) && !arrivals.get(key(a))) follow(i); });
  segments.forEach((_, i) => { if (!used.has(i)) follow(i); });
  return out;
}

export function buildTerraces(ring: readonly P2[], world: Ground, maxStep: number): Terraces | null {
  if (ring.length < 3) return null;
  const { x0, z0, step } = world.terrain, height = (p: P2): number => world.terrainHeight(p[0], p[1]);
  // 1. The outline in convex pieces, each on one triangle of the terrain, where the ground is a plane.
  const flat: P2[][] = [], contour = ring.map((p) => new Vector2(p[0], p[1]));
  for (const face of ShapeUtils.triangulateShape(contour, [])) {
    const tri = face.map((i) => ring[i]), xs = tri.map((p) => p[0]), zs = tri.map((p) => p[1]);
    if (area(tri) < 0) tri.reverse();
    for (let j = Math.floor((Math.min(...zs) - z0) / step); j <= Math.floor((Math.max(...zs) - z0) / step); j++) for (let i = Math.floor((Math.min(...xs) - x0) / step); i <= Math.floor((Math.max(...xs) - x0) / step); i++) {
      const cx = x0 + i * step, cz = z0 + j * step;
      const cell = clip(clip(clip(clip(tri, (p) => p[0] - cx), (p) => cx + step - p[0]), (p) => p[1] - cz), (p) => cz + step - p[1]);
      if (cell.length < 3) continue;
      for (const s of [1, -1]) { const half = clip(cell, (p) => s * (step - (p[0] - cx) - (p[1] - cz))); if (half.length > 2 && Math.abs(area(half)) > 1e-5) flat.push(half); }
    }
  }
  const heights = flat.flatMap((poly) => poly.map(height));
  if (!heights.length || !heights.every(Number.isFinite)) return null;
  // 2. Bounds of the pools.
  let low = Infinity, high = -Infinity;
  for (const h of heights) { low = Math.min(low, h); high = Math.max(high, h); }
  const n = Math.max(1, Math.ceil((high - low) / maxStep - 1e-6)), bounds = Array.from({ length: n + 1 }, (_, i) => low + ((high - low) * i) / n), levels = bounds.slice(1).map((h) => h + SHALLOW_M);
  // 3. Cuts along the bounds.
  const pieces: Piece[] = [], segments: [P2, P2][][] = Array.from({ length: n }, () => []);
  for (const poly of flat) {
    const hs = poly.map(height), bottom = Math.min(...hs), top = Math.max(...hs);
    for (let k = 0; k < n; k++) {
      if (top < bounds[k] || bottom > bounds[k + 1]) continue;
      const cut: P2[] = [], upper = k > 0 ? clip(poly, (p) => height(p) - bounds[k], cut) : [...poly], own = k < n - 1 ? clip(upper, (p) => bounds[k + 1] - height(p)) : upper;
      if (own.length > 2 && area(own) > 1e-6) pieces.push({ k, poly: own });
      if (cut.length !== 2 || Math.hypot(cut[1][0] - cut[0][0], cut[1][1] - cut[0][1]) < 1e-4) continue;
      // The lower side has to lie on the right.
      const [a, b] = cut, far = poly.reduce((m, p) => (height(p) < height(m) ? p : m)), right = (far[0] - a[0]) * (b[1] - a[1]) - (far[1] - a[1]) * (b[0] - a[0]);
      segments[k].push(right > 0 ? [a, b] : [b, a]);
    }
  }
  return { ring, bounds, levels, pieces, steps: segments.flatMap((list, k) => chain(list, k)) };
}
