import type { Kit } from './kit.ts';

export type Point = { x: number; y: number; z: number };
/** Lamp posts, cables and street trees end below this height, metres. */
const ABOVE_STREET = 13, LENS = 0.8, SAMPLES = 120, LANDING = 0.9;
/**
 * The written path, lifted wherever something is in the way: over the street furniture everywhere but in the landing at the end, and
 * over whatever a sphere the size of the lens would touch.
 */
export function flightPath(points: readonly (readonly [number, number, number])[], s: Kit['s'], landing = LANDING): Point[] {
  const raw = Array.from({ length: SAMPLES + 1 }, (_, i) => glide(points, i / SAMPLES, s)), blocked = (p: Point, q: Point): boolean => {
    const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z), b = s.world.buildingAt(q.x, q.z);
    return (b !== null && q.y < b.roofY + 2) || (d > 0.01 && s.physics.sphereCast(p, { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z }, LENS, d) < d - 0.01);
  };
  const lift = raw.map((q, i) => {
    let up = i / SAMPLES < landing ? Math.max(0, s.world.terrainHeight(q.x, q.z) + ABOVE_STREET - q.y) : 0;
    // A column that is free from above down to here can be flown through.
    while (up < 80 && blocked({ x: q.x, y: q.y + up + 6, z: q.z }, { x: q.x, y: q.y + up, z: q.z })) up += 1;
    return up;
  });
  // Neighbours share the highest lift, then it is smoothed, so the camera climbs early and calmly.
  const wide = lift.map((_, i) => Math.max(...lift.slice(Math.max(0, i - 6), i + 7)) * (i / SAMPLES < landing ? 1 : (SAMPLES - i) / (SAMPLES * (1 - landing))));
  const way = raw.map((q, i) => { const near = wide.slice(Math.max(0, i - 6), i + 7); return { x: q.x, y: Math.max(q.y + near.reduce((n, v) => n + v, 0) / near.length, s.world.terrainHeight(q.x, q.z) + 2.6), z: q.z }; });
  // Last check along the line itself: whatever still touches is lifted together with its neighbours.
  for (let round = 0; round < 60; round++) {
    const hit = way.findIndex((q, i) => i > 0 && blocked(way[i - 1], q));
    if (hit < 0) return way;
    for (let i = Math.max(0, hit - 4); i <= Math.min(SAMPLES, hit + 4); i++) way[i].y += 0.6 * (1 - Math.abs(i - hit) / 5);
  }
  throw new Error('the first flight cannot get past an obstacle');
}
/** Smooth curve through points given as x, metres above the ground, z. */
export function glide(points: readonly (readonly [number, number, number])[], u: number, s: Kit['s']): Point {
  const n = points.length - 1, f = Math.min(n - 1e-6, u * n), i = Math.floor(f), t = f - i, get = (k: number): readonly [number, number, number] => points[Math.max(0, Math.min(n, k))];
  const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)], mix = (k: 0 | 1 | 2): number => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
  // Ground heights are blended between the points, so the camera does not follow every kerb.
  const g = (k: number): number => s.world.terrainHeight(get(k)[0], get(k)[2]), smooth = t * t * (3 - 2 * t);
  return { x: mix(0), y: mix(1) + g(i) + (g(i + 1) - g(i)) * smooth, z: mix(2) };
}
