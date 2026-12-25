/** Painted lines, crossings, stop lines, manholes and stairs. Everything follows the terrain triangles exactly. */
import type { Builder, Rgb } from '../core/geo.ts';
import { parseHex, rgb, seeded } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import { DRIVE } from '../core/data.ts';
import { chunkOf } from '../../contracts/world.ts';
import type { RoadInfo, Vec3 } from './types.ts';
import { drape } from './mesh.ts';
import { furnitureSolids } from '../props/furniture.ts';
import { along } from '../props/ground.ts';

const WHITE = rgb(0xe9e8e2), YELLOW = rgb(0xe0a21c), PAINT = 'asphaltMarked', LIFT = 0.012;
type P = [number, number];

export function buildMarkings(ix: CityIndex, key: string, b: Builder): void {
  const { data } = ix, { roads, points } = data, here = (x: number, z: number): boolean => chunkOf(x, z) === key;
  const crossings = points.filter((p) => p.kind === 'crossing').map((p) => p.position);
  const strip = (ax: number, az: number, bx: number, bz: number, width: number, tint: Rgb, grime = 0.35): void => {
    const l = Math.hypot(bx - ax, bz - az); if (l < 0.05) return; const nx = -(bz - az) / l * width / 2, nz = (bx - ax) / l * width / 2;
    drape(ix, b, PAINT, [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]], LIFT, tint, undefined, { grime });
  };
  roads.forEach((r, ri) => {
    if (r.tunnel || (r.kind === 'trunk' && r.bridge) || !DRIVE.has(r.kind) || r.kind === 'service' || r.kind === 'track') return;
    const chain = ix.drive.in(r.points[0].x - 1, r.points[0].z - 1, r.points[0].x + 1, r.points[0].z + 1).find((s) => s.road === ri)?.chain ?? -1;
    const major = r.width >= 9, half = r.width / 2, walk = walkway(r), seed = seeded(`paint ${r.id}`);
    const lanes = Math.max(major ? 2 : 1, r.lanes || Math.round((r.width - 1) / 3.2));
    const lines: { off: number; tint: Rgb; width: number; dash: number; gap: number }[] = [];
    const street = data.shopFiles.flatMap((f) => f.streets).find((q) => q.road === r.id);
    if (street) { if (street.lines) for (const e of [1, -1]) lines.push({ off: e * (half - street.gutter - 0.2), tint: rgb(parseHex(street.lines.colour)), width: street.lines.width, dash: street.lines.dash, gap: street.lines.gap }); }
    else if (major) {
      if (!r.oneway) lines.push({ off: -0.16, tint: YELLOW, width: 0.13, dash: 0, gap: 0 }, { off: 0.16, tint: YELLOW, width: 0.13, dash: 0, gap: 0 });
      const perSide = r.oneway ? lanes : Math.max(1, Math.floor(lanes / 2)), span = r.oneway ? r.width - 0.8 : half - 0.4, from = r.oneway ? -half + 0.4 : 0;
      for (let k = 1; k < perSide; k++) { const o = from + span * k / perSide; lines.push({ off: o, tint: WHITE, width: 0.13, dash: 3, gap: 5 }); if (!r.oneway) lines.push({ off: -o, tint: WHITE, width: 0.13, dash: 3, gap: 5 }); }
      lines.push({ off: half - 0.35, tint: walk ? YELLOW : WHITE, width: 0.13, dash: 0, gap: 0 }, { off: -half + 0.35, tint: walk ? YELLOW : WHITE, width: 0.13, dash: 0, gap: 0 });
    } else if (r.width >= 4 && (r.name || seed.chance(0.5))) lines.push({ off: half - 0.18, tint: WHITE, width: 0.12, dash: 0, gap: 0 }, { off: -half + 0.18, tint: WHITE, width: 0.12, dash: 0, gap: 0 });
    let along = 0;
    for (let i = 1; i < r.points.length; i++) {
      const p = r.points[i - 1], q = r.points[i], l = Math.hypot(q.x - p.x, q.z - p.z); if (l < 0.05) continue;
      const dx = (q.x - p.x) / l, dz = (q.z - p.z) / l;
      for (const n of lines) {
        const period = n.dash + n.gap, step = period || 2; let s = period ? -(along % period) : 0;
        for (; s < l; s += step) {
          const s0 = Math.max(0, s), s1 = Math.min(l, s + (period ? n.dash : step)); if (s1 <= s0) continue;
          const mx = p.x + dx * (s0 + s1) / 2 - dz * n.off, mz = p.z + dz * (s0 + s1) / 2 + dx * n.off;
          if (!here(mx, mz) || ix.roadEdge(mx, mz, chain) < (major ? 1.2 : 0.3) || crossings.some((c) => Math.hypot(c.x - mx, c.z - mz) < Math.max(3.2, half * 0.35) + (Math.abs(n.off) > 1 ? Math.abs(n.off) * 0.6 : 0) && Math.abs((mx - c.x) * dx + (mz - c.z) * dz) < 3.4)) continue;
          // Worn paint: alley lines lose pieces.
          if (!major && seed.chance(0.07)) continue;
          strip(p.x + dx * s0 - dz * n.off, p.z + dz * s0 + dx * n.off, p.x + dx * s1 - dz * n.off, p.z + dz * s1 + dx * n.off, n.width, n.tint, major ? 0.3 : 0.5);
        }
      }
      if (!major && !street && r.oneway && l > 14) for (let s = 7; s < l; s += 32) {
        const x = p.x + dx * s, z = p.z + dz * s; if (here(x, z) && ix.roadEdge(x, z, chain) > 2) arrow(ix, b, x, z, dx, dz);
      }
      along += l;
    }
  });
  for (const c of crossings) if (here(c.x, c.z)) crossing(ix, b, c);
  repairs(ix, b, here);
  const seed = seeded(`manhole ${key}`);
  roads.forEach((r) => {
    if (!DRIVE.has(r.kind) || r.tunnel || r.bridge) return;
    for (let i = 1; i < r.points.length; i++) {
      const p = r.points[i - 1], q = r.points[i], l = Math.hypot(q.x - p.x, q.z - p.z);
      for (let s = 6 + (Math.abs(p.x * 7 + p.z * 13) % 9); s < l; s += 17 + (Math.abs(q.x * 3) % 8)) {
        const o = (seed() - 0.5) * r.width * 0.55, x = p.x + (q.x - p.x) * s / l - (q.z - p.z) / l * o, z = p.z + (q.z - p.z) * s / l + (q.x - p.x) / l * o;
        if (here(x, z)) manhole(ix, b, x, z, seed.chance(0.3) ? 0.24 : 0.33);
      }
    }
  });
}
const walkway = (r: RoadInfo): boolean => ['trunk', 'primary', 'secondary', 'tertiary'].includes(r.kind);

/** Dug-up and refilled stretches, sealed cracks and storm drains. Everything lies along the road, as the crews leave it. */
function repairs(ix: CityIndex, b: Builder, here: (x: number, z: number) => boolean): void {
  const TAR = rgb(0x6a6866);
  for (const r of ix.data.roads) {
    if (!DRIVE.has(r.kind) || r.tunnel || r.bridge || r.width < 3.4) continue; const q = seeded('repairs ' + r.id), half = r.width / 2, busy = walkway(r), kerb = busy || ix.data.shopFiles.some((f) => f.streets.some((s) => s.road === r.id && s.gutter > 0));
    along(r.points, 6 + q() * 12, 19, (x, z, dx, dz) => {
      const u = q(), long = q.range(1.6, 6.5), wide = q.range(0.7, Math.min(2.4, half * 0.8)), off = q.range(-1, 1) * Math.max(0, half - wide / 2 - 0.7), tone = q.range(0.6, 0.86), P = (s: number, o: number): P => [x + dx * s - dz * o, z + dz * s + dx * o]; if (!here(x, z) || u > (busy ? 0.4 : 0.55)) return;
      // A trench for a pipe runs across; a patch runs along.
      const [s1, o0, o1] = u < 0.09 ? [0.42, -half + 0.1, half - 0.1] : [long / 2, off - wide / 2, off + wide / 2], corners = [P(-s1, o0), P(s1, o0), P(s1, o1), P(-s1, o1)]; if (corners.some(([a, c]) => ix.roadEdge(a, c) > -0.05)) return;
      const c = Math.round(tone * 255), tint = rgb(c << 16 | c << 8 | c); drape(ix, b, 'asphalt', corners, 0.004, tint, undefined, { grime: 0.25 });
      if (b.coarse) return; for (const [a, e, c0, c1] of [[-s1 - 0.04, s1 + 0.04, o0 - 0.04, o0 + 0.03], [-s1 - 0.04, s1 + 0.04, o1 - 0.03, o1 + 0.04], [-s1 - 0.04, -s1 + 0.03, o0, o1], [s1 - 0.03, s1 + 0.04, o0, o1]]) drape(ix, b, 'asphalt', [P(a, c0), P(e, c0), P(e, c1), P(a, c1)], 0.007, TAR, undefined, { grime: 0.1 });
    });
    if (kerb && !b.coarse) for (const e of [1, -1]) along(r.points, 4 + q() * 9, 15, (x, z, dx, dz) => {
      const o = e * (half - 0.15), P = (s: number, w: number): P => [x + dx * s - dz * (o + w), z + dz * s + dx * (o + w)], [cx, cz] = P(0, 0); if (!here(cx, cz) || ix.roadEdge(...P(0, -e * 0.3)) > -0.35 || ix.data.points.some((p) => p.kind === 'crossing' && Math.hypot(p.position.x - cx, p.position.z - cz) < half + 3)) return;
      b.fine(() => { const rect = (s0: number, s1: number, w0: number, w1: number): P[] => [P(s0, w0), P(s1, w0), P(s1, w1), P(s0, w1)]; drape(ix, b, 'metalPainted', rect(-0.5, 0.5, -0.13, 0.13), 0.008, rgb(0x6d6f6e), undefined, { grime: 0.7 }); drape(ix, b, 'metalPainted', rect(-0.45, 0.45, -0.095, 0.095), 0.011, rgb(0x0c0d0d), undefined, { grime: 0 }); for (let i = 0; i < 11; i++) drape(ix, b, 'metalPainted', rect(-0.43 + i * 0.08, -0.395 + i * 0.08, -0.095, 0.095), 0.015, rgb(0x767876), undefined, { grime: 0.6 }); });
    });
  }
}
function arrow(ix: CityIndex, b: Builder, x: number, z: number, dx: number, dz: number): void {
  const at = (s: number, o: number): P => [x + dx * s - dz * o, z + dz * s + dx * o], o = { grime: 0.5 };
  drape(ix, b, PAINT, [at(-1.6, -0.08), at(0.5, -0.08), at(0.5, 0.08), at(-1.6, 0.08)], LIFT, WHITE, undefined, o);
  drape(ix, b, PAINT, [at(0.5, -0.32), at(1.6, 0), at(0.5, 0.32)], LIFT, WHITE, undefined, o);
}
function crossing(ix: CityIndex, b: Builder, c: Vec3): void {
  let best: { d: number; dx: number; dz: number; half: number; cx: number; cz: number; walk: number } | null = null;
  for (const s of ix.drive.in(c.x - 2, c.z - 2, c.x + 2, c.z + 2)) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, q = dx * dx + dz * dz; if (q < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((c.x - s.ax) * dx + (c.z - s.az) * dz) / q)), cx = s.ax + dx * t, cz = s.az + dz * t, d = Math.hypot(c.x - cx, c.z - cz), l = Math.sqrt(q);
    if (d < s.half + 1 && (!best || d - s.half < best.d - best.half)) best = { d, dx: dx / l, dz: dz / l, half: s.half, cx, cz, walk: s.walk };
  }
  if (!best || best.half < 1.9) return;
  const { dx, dz, half, cx, cz } = best, deep = half > 5 ? 2.0 : 1.4;
  const quad = (s0: number, s1: number, o0: number, o1: number): void => drape(ix, b, PAINT, [[cx + dx * s0 - dz * o0, cz + dz * s0 + dx * o0], [cx + dx * s1 - dz * o0, cz + dz * s1 + dx * o0], [cx + dx * s1 - dz * o1, cz + dz * s1 + dx * o1], [cx + dx * s0 - dz * o1, cz + dz * s0 + dx * o1]], LIFT, WHITE, undefined, { grime: 0.45 });
  const n = Math.floor((half * 2 - 0.5) / 0.9), start = -(n * 0.9 - 0.45) / 2;
  for (let k = 0; k < n; k++) quad(-deep, deep, start + k * 0.9, start + k * 0.9 + 0.45);
  if (half > 4) { quad(-deep - 2.4, -deep - 2, 0.35, half - 0.4); quad(deep + 2, deep + 2.4, -half + 0.4, -0.35); }
}
function manhole(ix: CityIndex, b: Builder, x: number, z: number, r: number): void {
  const ring = (q: number): P[] => Array.from({ length: 18 }, (_, k) => [x + Math.cos(k / 18 * Math.PI * 2) * q, z + Math.sin(k / 18 * Math.PI * 2) * q]);
  drape(ix, b, 'concrete', ring(r + 0.12), 0.006, rgb(0x6f6c67), undefined, { grime: 0.8 });
  drape(ix, b, 'metalPainted', ring(r), 0.012, rgb(0x3d3a37), undefined, { grime: 0.6 });
  // Raised cast pattern.
  for (let k = -3; k <= 3; k++) { const o = k * r / 3.8, h = Math.sqrt(Math.max(0, (r * 0.86) ** 2 - o * o)); drape(ix, b, 'metalPainted', [[x + o - 0.012, z - h], [x + o + 0.012, z - h], [x + o + 0.012, z + h], [x + o - 0.012, z + h]], 0.017, rgb(0x5a5551)); drape(ix, b, 'metalPainted', [[x - h, z + o - 0.012], [x + h, z + o - 0.012], [x + h, z + o + 0.012], [x - h, z + o + 0.012]], 0.0172, rgb(0x5a5551)); }
}

/** Highest step onto a flight that is left as it is, metres. The player climbs 0.35. */
const FIRST_STEP = 0.33;
/** Steepest rise of the steps that were raised, per metre. */
const CLIMB = 0.6;
/** Flights of steps. Each tread sits on the highest terrain under it, so the slope never pokes through. Where the ground falls away to one side, that leaves the first or last tread high above the path; more steps then lead down to it. */
/** One straight flight, from its lower end p uphill along (dx, dz). */
interface Flight { key: string; p: { x: number; z: number }; dx: number; dz: number; l: number; w: number; n: number; depth: number; top: number[] }
const flightsOf = new WeakMap<CityIndex, Flight[]>();
function flights(ix: CityIndex): Flight[] {
  let out = flightsOf.get(ix); if (out) return out; flightsOf.set(ix, out = []);
  for (const r of ix.data.roads) {
    if (r.kind !== 'steps' || r.tunnel || r.points.some((p) => ix.open(p.x, p.z))) continue;
    const w = Math.max(1.4, r.width) / 2;
    for (let i = 1; i < r.points.length; i++) {
      let p = r.points[i - 1], q = r.points[i]; const key = chunkOf((p.x + q.x) / 2, (p.z + q.z) / 2);
      if (ix.height(p.x, p.z) > ix.height(q.x, q.z)) [p, q] = [q, p];
      const l = Math.hypot(q.x - p.x, q.z - p.z); if (l < 0.2) continue;
      const dx = (q.x - p.x) / l, dz = (q.z - p.z) / l, rise = ix.height(q.x, q.z) - ix.height(p.x, p.z), n = Math.max(1, Math.min(Math.floor(l / 0.24), Math.round(rise / 0.15))), depth = l / n;
      const top: number[] = []; let last = -Infinity;
      for (let k = 0; k < n; k++) { let y = last; for (const s of [0.02, 0.5, 0.98]) for (const o of [-w, 0, w]) y = Math.max(y, ix.height(p.x + dx * (k + s) * depth - dz * o, p.z + dz * (k + s) * depth + dx * o)); top.push(y + 0.012); last = y; }
      out.push({ key, p, dx, dz, l, w, n, depth, top });
    }
  }
  // A flight that runs into another one, at its foot or across it, rises early enough to meet that tread. From the top down and more than once, so that a whole chain follows.
  for (let pass = 0; pass < 4; pass++) for (const f of [...out].sort((a, b) => b.top[b.n - 1] - a.top[a.n - 1])) {
    const others = out.filter((g) => g !== f && Math.hypot(g.p.x - f.p.x, g.p.z - f.p.z) < g.l + f.l + 4); let need = -Infinity;
    for (let k = f.n - 1; k >= 0; k--) {
      const s = (k + 1) * f.depth + 0.03, ahead = tread(others, f.p.x + f.dx * s, f.p.z + f.dz * s); need -= CLIMB * f.depth;
      if (ahead - f.top[k] < 2) need = Math.max(need, ahead - 0.02); f.top[k] = Math.max(f.top[k], need);
    }
  }
  return out;
}
/** Highest tread at a place, or -Infinity. */
function tread(near: readonly Flight[], x: number, z: number): number {
  let y = -Infinity; for (const f of near) { const s = (x - f.p.x) * f.dx + (z - f.p.z) * f.dz, o = (z - f.p.z) * f.dx - (x - f.p.x) * f.dz; if (s >= 0 && s <= f.l && Math.abs(o) <= f.w) y = Math.max(y, f.top[Math.min(f.n - 1, Math.floor(s / f.depth))]); } return y;
}
/** True on a flight of steps or right beside it. */
export const onSteps = (ix: CityIndex, x: number, z: number, margin: number): boolean => flights(ix).some((f) => { const s = (x - f.p.x) * f.dx + (z - f.p.z) * f.dz, o = (z - f.p.z) * f.dx - (x - f.p.x) * f.dz; return s > -margin - 0.6 && s < f.l + margin + 0.6 && Math.abs(o) < f.w + margin; });
/** Where feet would stand at a place: the terrain or the tread of another flight. */
const standing = (ix: CityIndex, near: readonly Flight[], x: number, z: number): number => Math.max(ix.height(x, z), tread(near, x, z));

export function buildStairs(ix: CityIndex, key: string, b: Builder, solid?: { vertices: number[]; indices: number[] }): void {
  if (solid) furnitureSolids(ix, key, solid);
  for (const flight of flights(ix)) {
    if (flight.key !== key) continue; const { p, dx, dz, l, w, n, depth, top } = flight, near = flights(ix).filter((f) => f !== flight && Math.hypot(f.p.x - p.x, f.p.z - p.z) < f.l + l + 12);
    {
      const P = (s: number, o: number, y: number): [number, number, number] => [p.x + dx * s - dz * o, y, p.z + dz * s + dx * o];
      const led = [-1, 1].map((end) => {
        // s runs outwards from the end of the flight. Only the middle half has to be low: that is where people walk.
        const start = end < 0 ? 0 : l, A = (s: number, o: number, y: number): [number, number, number] => P(start + end * s, -end * o, y), G = (s: number, o: number): number => ix.height(...xz(A(s, o, 0))), first = end < 0 ? top[0] : top[n - 1], run = 0.3, rise = 0.16, treads: number[] = []; let y = first;
        const drop = (s: number): number => y - Math.min(...[-0.3, 0, 0.3].map((o) => { const c = A(s, o * w, 0); return standing(ix, near, c[0], c[2]); }));
        const tip = A(0, 0, 0), joint = near.some((f) => [0, f.l].some((s) => Math.hypot(f.p.x + f.dx * s - tip[0], f.p.z + f.dz * s - tip[2]) < 0.3)) && !ix.data.roads.some((q) => q.kind !== 'steps' && q.points.some((c) => Math.hypot(c.x - tip[0], c.z - tip[2]) < 0.6));
        // Where only flights meet, nobody comes from the ground.
        while (!joint && drop(treads.length * run + 0.05) > FIRST_STEP && treads.length < 18) treads.push(y -= rise);
        treads.forEach((t, k) => {
          // Looking down the steps, +o is on the left; the outer edge is at s1.
          const s0 = k * run, s1 = s0 + run, foot = k + 1 < treads.length ? t - rise : Math.min(G(s1, -w), G(s1, w), G(s1, 0)) - 0.1;
          b.quad('stairs', A(s1, -w, t), A(s1, w, t), A(s0, w, t), A(s0, -w, t), { uv: [-w, s0, w, s1], grime: 0.5 }); if (foot < t) b.quad('stairs', A(s1, -w, foot), A(s1, w, foot), A(s1, w, t), A(s1, -w, t), { grime: 0.75, streak: [1, 0] });
          for (const o of [-w, w]) { const low = Math.min(G(s0, o), G(s1, o)) - 0.2, u = o < 0 ? s1 : s0, v = o < 0 ? s0 : s1; if (low < t) b.quad('concrete', A(v, o, low), A(u, o, low), A(u, o, t), A(v, o, t), { grime: 0.6 }); }
        });
        if (!solid || !treads.length) return joint || treads.length > 0;
        // For feet the steps are one ramp with a low edge at its foot.
        const s1 = (treads.length + 1) * run, low = treads[treads.length - 1] - rise, face = (...c: [number, number, number][]): void => { const m = solid.vertices.length / 3; for (const q of c) solid.vertices.push(...q); solid.indices.push(m, m + 1, m + 2, m, m + 2, m + 3); }, under = Math.min(low, G(s1, -w), G(s1, w)) - 0.1;
        face(A(s1, w, low), A(s1, -w, low), A(0, -w, first), A(0, w, first)); face(A(s1, w, under), A(s1, -w, under), A(s1, -w, low), A(s1, w, low));
        return true;
      });
      // Looking uphill, +o is on the right.
      for (let k = 0; k < n; k++) {
        const s0 = k * depth, s1 = s0 + depth, y = top[k], below = k ? top[k - 1] : Math.min(ix.height(...xz(P(0, -w, 0))), ix.height(...xz(P(0, w, 0)))) - 0.1;
        b.quad('stairs', P(s0, -w, y), P(s0, w, y), P(s1, w, y), P(s1, -w, y), { uv: [-w, s0, w, s1], grime: 0.45 });
        b.quad('stairs', P(s0, -w, below), P(s0, w, below), P(s0, w, y), P(s0, -w, y), { grime: 0.75, streak: [1, 0] });
        for (const o of [-w, w]) { const low = Math.min(ix.height(...xz(P(s0, o, 0))), ix.height(...xz(P(s1, o, 0)))) - 0.2, u = o < 0 ? s1 : s0, v = o < 0 ? s0 : s1; b.quad('concrete', P(u, o, low), P(v, o, low), P(v, o, y), P(u, o, y), { grime: 0.6 }); }
        if (solid) { const m = solid.vertices.length / 3, from = k ? top[k - 1] : led[0] ? y : Math.max(below + 0.1, y - FIRST_STEP); solid.vertices.push(...P(s0, -w, from), ...P(s0, w, from), ...P(s1, w, y), ...P(s1, -w, y)); solid.indices.push(m, m + 1, m + 2, m, m + 2, m + 3); }
      }
      if (n >= 4) for (const o of [-w + 0.06, w - 0.06]) {
        const rail = (h: number): [number, number, number][] => [P(depth * 0.5, o, top[0] + h), P(l - depth * 0.5, o, top[n - 1] + h)];
        b.tube('metalPainted', rail(0.9), 0.024, 8, { tint: rgb(0x9aa0a3) }, true); b.tube('metalPainted', rail(0.5), 0.014, 6, { tint: rgb(0x9aa0a3) });
        for (let k = 0; k <= n; k += Math.max(2, Math.round(1.4 / depth))) { const c = Math.min(n - 1, k), s = (c + 0.5) * depth; b.tube('metalPainted', [P(s, o, top[c]), P(s, o, top[0] + 0.9 + (top[n - 1] - top[0]) * ((s - depth * 0.5) / Math.max(0.1, l - depth)))], 0.018, 6, { tint: rgb(0x9aa0a3) }); }
      }
    }
  }
}
const xz = (p: readonly [number, number, number]): [number, number] => [p[0], p[2]];
