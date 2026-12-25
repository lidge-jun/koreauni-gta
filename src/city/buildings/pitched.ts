/** Pitched roofs over any outline: gables on plain rectangles, hipped or cut-off roofs on everything else. */
import { ShapeUtils, Vector2 } from 'three/webgpu';
import { inside, segDist, signedArea } from '../core/data.ts';
import type { P2, Ring } from '../core/data.ts';
import { wallFrame } from '../core/geo.ts';
import type { Builder, QuadOpts, Rgb, V3 } from '../core/geo.ts';

/** The outline without jogs smaller than the tolerance, or null when less than a triangle stays. */
export function simplify(ring: Ring, tolerance: number): P2[] | null {
  let far = 0; for (let i = 1; i < ring.length; i++) if (Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]) > Math.hypot(ring[far][0] - ring[0][0], ring[far][1] - ring[0][1])) far = i;
  const cut = (l: P2[]): P2[] => { let worst = 0, at = -1; const a = l[0], b = l[l.length - 1]; for (let i = 1; i < l.length - 1; i++) { const d = segDist(l[i][0], l[i][1], a[0], a[1], b[0], b[1]); if (d > worst) { worst = d; at = i; } } return worst <= tolerance ? [a, b] : [...cut(l.slice(0, at + 1)).slice(0, -1), ...cut(l.slice(at))]; };
  let out = [...cut([...ring.slice(0, far + 1)]).slice(0, -1), ...cut([...ring.slice(far), ring[0]]).slice(0, -1)];
  // The two points the cut started from may lie in the middle of a straight side.
  out = out.filter((p, i) => { const a = out[(i + out.length - 1) % out.length], b = out[(i + 1) % out.length]; return segDist(p[0], p[1], a[0], a[1], b[0], b[1]) > Math.min(0.15, tolerance); }); return out.length > 2 ? out : null;
}
/** The outline moved inwards by d, or null when it would fold over. Corners keep their order. */
export function inset(ring: Ring, d: number): P2[] | null {
  const n = ring.length, normals = ring.map((a, i) => { const f = wallFrame(a, ring[(i + 1) % n], 0); return [-f.nx, -f.nz] as const; }), out: P2[] = [];
  for (let i = 0; i < n; i++) { const p = normals[(i + n - 1) % n], q = normals[i], k = 1 + p[0] * q[0] + p[1] * q[1]; if (k < 0.12) return null; out.push([ring[i][0] + (p[0] + q[0]) / k * d, ring[i][1] + (p[1] + q[1]) / k * d]); }
  for (let i = 0; i < n; i++) {
    const a = out[i], b = out[(i + 1) % n], p = ring[i], q = ring[(i + 1) % n]; if ((b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]) < 0) return null;
    for (const t of [0, 0.5]) { const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; if (!inside(x, z, ring)) return null; for (let k = 0; k < n; k++) if (segDist(x, z, ring[k][0], ring[k][1], ring[(k + 1) % n][0], ring[(k + 1) % n][1]) < d - 0.02) return null; }
  }
  return out;
}
export type RoofShape =
  /** ridge along the wall from corner i to i + 1; the outline has four corners */ | { kind: 'gable'; ring: P2[]; along: 0 | 1; rise: number }
  | { kind: 'hip'; eaves: P2[]; top: P2[]; rise: number }
  /** barrel vault over a plain rectangle, or a shallow dome over a round hall; hoops are outlines from the edge to the crown */ | { kind: 'vault'; ring: P2[]; along: 0 | 1; rise: number } | { kind: 'dome'; hoops: { ring: P2[]; up: number }[]; rise: number };
/** Every corner of a roof, to see what it covers. */
export const cornersOf = (s: RoofShape): readonly P2[] => (s.kind === 'hip' ? [...s.eaves, ...s.top] : s.kind === 'dome' ? s.hoops.flatMap((h) => h.ring) : s.ring);
/** The outline without its hollows, corners in the same order as before. */
export function hull(ring: Ring): P2[] {
  const turn = (a: P2, b: P2, c: P2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), half = (l: readonly P2[]): P2[] => { const out: P2[] = []; for (const p of l) { while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop(); out.push(p); } return out.slice(0, -1); }, sorted = [...ring].sort((a, b) => a[0] - b[0] || a[1] - b[1]), out = [...half(sorted), ...half([...sorted].reverse())]; return signedArea(out) * signedArea(ring) < 0 ? out.reverse() : out;
}
/** Arched steel roof of a hall. Over a hollow in the outline, such as a recessed entrance, it stands free. */
export function archedRoof(ring: Ring, rise: number): RoofShape | null {
  const four = simplify(ring, 0.4), back = four?.length === 4 ? inset(four, 0.2) : null; if (four && back) return { kind: 'vault', ring: back, along: Math.hypot(four[1][0] - four[0][0], four[1][1] - four[0][1]) >= Math.hypot(four[2][0] - four[1][0], four[2][1] - four[1][1]) ? 0 : 1, rise };
  const edge = hull(ring), x = edge.map((p) => p[0]), z = edge.map((p) => p[1]), c: P2 = [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...z) + Math.max(...z)) / 2]; const shrunk = (k: number): P2[] => edge.map((p): P2 => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]); 
  // The outline shrinks towards the middle while it climbs along a quarter of a flat ellipse.
  return { kind: 'dome', rise, hoops: Array.from({ length: 9 }, (_, i) => { const a = i / 8 * 1.45, k = Math.cos(a); return { ring: shrunk(k), up: rise * Math.sin(a) }; }) };
}
/** Null when the outline is too narrow or too jagged for a pitched roof. The roof starts behind the parapet. */
export function roofShape(ring: Ring, holes: readonly Ring[], slope: number, most: number, exact = false): RoofShape | null {
  if (holes.length) return null;
  const four = simplify(ring, exact ? 1.3 : 0.2);
  if (four?.length === 4) {
    const side = four.map((a, i) => Math.hypot(four[(i + 1) % 4][0] - a[0], four[(i + 1) % 4][1] - a[1])), square = four.every((a, i) => { const b = four[(i + 1) % 4], c = four[(i + 2) % 4]; return Math.abs((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) < side[i] * side[(i + 1) % 4] * 0.06; }), along = side[0] >= side[1] ? 0 : 1, span = side[1 - along];
    const back = inset(four, 0.25); if (square && back && span < (exact ? 40 : 27) && span > (exact ? 3.5 : 5)) return { kind: 'gable', ring: back, along, rise: Math.min(most, span / 2 * slope) };
  }
  for (const [tolerance, back] of exact ? [[0.6, 0.65], [0.3, 0.35], [0.05, 0.1]] : [[1.2, 1.7], [0.5, 1], [0.05, 0.6]]) {
    const plain = simplify(ring, tolerance), eaves = plain && inset(plain, back); if (!eaves || !eaves.every(([x, z], i) => { const b = eaves[(i + 1) % eaves.length]; return [0, 0.25, 0.5, 0.75].every((t) => inside(x + (b[0] - x) * t, z + (b[1] - z) * t, ring)); })) continue;
    let low = 0, high = 14, top: P2[] | null = null; for (let k = 0; k < 9; k++) { const d = (low + high) / 2, t = inset(eaves, d); if (t) { low = d; top = t; } else high = d; } if (!top || low < 1.4) continue;
    const reach = Math.min(low, most / slope); return { kind: 'hip', eaves, top: reach < low ? inset(eaves, reach) ?? top : top, rise: Math.min(most, low * slope) };
  }
  return null;
}
const up = (p: P2, y: number): V3 => [p[0], y, p[1]];
/** Draws the slopes from height y. Seen from outside, an outline with positive area runs from right to left along a wall. */
export function drawRoof(b: Builder, s: RoofShape, y: number, slate: Rgb, flat: Rgb, cover = 'tile'): void {
  const t: QuadOpts = { tint: slate, grime: 0.35, streak: [0.25, 0.05] };
  if (s.kind === 'vault') {
    const r = s.along ? [...s.ring.slice(1), s.ring[0]] : s.ring, [a, c, d, e] = r, n = 12, P = (p: P2, q: P2, i: number): V3 => { const k = i / n, h = Math.sin(Math.PI * k) ** 0.8 * s.rise; return [p[0] + (q[0] - p[0]) * k, y + h, p[1] + (q[1] - p[1]) * k]; };
    for (let i = 0; i < n; i++) { b.quad('metalPainted', P(c, d, i), P(a, e, i), P(a, e, i + 1), P(c, d, i + 1), t); b.quad('metalPainted', [P(a, e, i)[0], y - 0.6, P(a, e, i)[2]], [P(a, e, i + 1)[0], y - 0.6, P(a, e, i + 1)[2]], P(a, e, i + 1), P(a, e, i), t); b.quad('metalPainted', [P(c, d, i + 1)[0], y - 0.6, P(c, d, i + 1)[2]], [P(c, d, i)[0], y - 0.6, P(c, d, i)[2]], P(c, d, i), P(c, d, i + 1), t); }
    return;
  }
  if (s.kind === 'dome') {
    for (let k = 0; k + 1 < s.hoops.length; k++) { const p = s.hoops[k], q = s.hoops[k + 1]; p.ring.forEach((_, i) => { const j = (i + 1) % p.ring.length; b.quad('metalPainted', up(p.ring[j], y + p.up), up(p.ring[i], y + p.up), up(q.ring[i], y + q.up), up(q.ring[j], y + q.up), t); }); }
    const crown = s.hoops[s.hoops.length - 1]; cap(b, crown.ring, y + crown.up, 'metalPainted', { tint: slate, grime: 0.35 }); return;
  }
  if (s.kind === 'gable') {
    const r = s.along ? [...s.ring.slice(1), s.ring[0]] : s.ring, [a, c, d, e] = r, mid = (p: P2, q: P2): P2 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], m0 = mid(a, e), m1 = mid(c, d), top = y + s.rise; b.quad(cover, up(c, y), up(a, y), up(m0, top), up(m1, top), t); b.quad(cover, up(e, y), up(d, y), up(m1, top), up(m0, top), t); return;
  }
  const n = s.eaves.length; for (let i = 0; i < n; i++) { const j = (i + 1) % n; b.quad(cover, up(s.eaves[j], y), up(s.eaves[i], y), up(s.top[i], y + s.rise), up(s.top[j], y + s.rise), t); }
  if (Math.abs(signedArea(s.top)) >= 0.5) cap(b, s.top, y + s.rise, 'roof', { tint: flat, grime: 0.5 });
}
/** Level piece on top of a cut-off roof. */
function cap(b: Builder, ring: readonly P2[], y: number, material: string, o: QuadOpts): void {
  const pts = ring.map((p) => new Vector2(p[0], p[1])), triangles = ShapeUtils.triangulateShape(pts, []).flatMap(([p, q, r]) => ((pts[q].y - pts[p].y) * (pts[r].x - pts[p].x) - (pts[q].x - pts[p].x) * (pts[r].y - pts[p].y) > 0 ? [p, q, r] : [p, r, q])); b.polygon(material, ring.map((p) => up(p, y)), triangles, [0, 1, 0], o);
}
