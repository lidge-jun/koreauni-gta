/** Measures the finished streets around the shops: what the city really draws, where doors open, and how wide the way past stays. Used by the tests and by assets-src/landmarks/chamsari_life/place.ts. */
import { buildChunk } from '../../../src/city/chunk.ts';
import { groundAt } from '../../../src/city/buildings/extras.ts';
import { planBuilding } from '../../../src/city/buildings/plan.ts';
import type { BuildingPlan, WallPlan } from '../../../src/city/buildings/plan.ts';
import { inside, segDist } from '../../../src/city/core/data.ts';
import type { CityIndex, Footprint } from '../../../src/city/core/data.ts';
import { chunkOrigin } from '../../../src/city/ground/mesh.ts';
import { groundY } from '../../../src/city/props/ground.ts';
import { fitShops } from '../../../src/city/shops/front.ts';
import type { PlacedShop } from '../../../src/city/shops/front.ts';
import { chunkOf } from '../../../src/contracts/world.ts';
import { NavEdgeFlag } from '../../../src/contracts/nav.ts';
import type { Nav } from '../../../src/world/nav.ts';
import { loadFonts } from '../../city/helpers.ts';

export type P2 = readonly [number, number];
/** An upright box on the map: middle, half width, half depth, turn about y as in three.js, height above the ground. */
export interface Box { x: number; z: number; turn: number; hx: number; hz: number; tall: number }
export const corner = (q: Pick<Box, 'x' | 'z' | 'turn'>, u: number, w: number): [number, number] => { const s = Math.sin(q.turn), c = Math.cos(q.turn); return [q.x + u * c + w * s, q.z - u * s + w * c]; };
export const local = (q: Pick<Box, 'x' | 'z' | 'turn'>, x: number, z: number): [number, number] => { const s = Math.sin(q.turn), c = Math.cos(q.turn), dx = x - q.x, dz = z - q.z; return [dx * c - dz * s, dx * s + dz * c]; };
/** Metres from a point to a box on the ground, 0 inside. */
export const gapTo = (q: Box, x: number, z: number): number => { const [u, w] = local(q, x, z); return Math.hypot(Math.max(0, Math.abs(u) - q.hx), Math.max(0, Math.abs(w) - q.hz)); };
/** Points all over a box on the ground, the rim included. */
export const spots = (q: Box, step = 0.25): [number, number][] => { const nu = Math.max(2, Math.ceil(q.hx * 2 / step)), nw = Math.max(2, Math.ceil(q.hz * 2 / step)), out: [number, number][] = []; for (let i = 0; i <= nu; i++) for (let k = 0; k <= nw; k++) out.push(corner(q, q.hx * (2 * i / nu - 1), q.hz * (2 * k / nw - 1))); return out; };
/** Metres between two boxes, 0 when they touch. */
export const between = (a: Box, b: Box): number => Math.min(...spots(a).map(([x, z]) => gapTo(b, x, z)), ...spots(b).map(([x, z]) => gapTo(a, x, z)));

/** Free ground in front of an opening, on the frame of its wall. */
export interface Door { f: WallPlan['f']; u0: number; u1: number; out: number; of: string }
export interface Wall { fp: Footprint; plan: BuildingPlan; w: WallPlan; shops: PlacedShop[]; doors: Door[] }
/** Square metres of free ground that may be cut off behind a thing: the wedge between a table and its wall. */
const SLIVER = 0.6;
const CELL = 2, key2 = (i: number, k: number): number => (i + 4096) * 8192 + k + 4096;

export function createSurvey(ix: CityIndex, nav: Nav) {
  const fonts = loadFonts(), built = new Set<string>(), tris: number[] = [], grid = new Map<number, number[]>(), posts: { x: number; z: number; r: number }[] = [];
  /** Corners of every triangle of the finished street, nearest version with all small things. */
  const build = (key: string): void => {
    if (built.has(key)) return; built.add(key); const [cx, cz] = key.split('_').map(Number) as [number, number], [ox, oy, oz] = chunkOrigin(ix, cx, cz);
    for (const layer of ['base', 'detail'] as const) {
      const c = buildChunk(ix, cx, cz, 0, fonts, layer);
      for (const p of c.geo.parts) for (let i = 0; i < p.index.length; i += 3) {
        const at = tris.length; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let k = 0; k < 3; k++) { const v = p.index[i + k]! * 3, x = p.position[v]! + ox, y = p.position[v + 1]! + oy, z = p.position[v + 2]! + oz; tris.push(x, y, z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(z0 / CELL); b <= Math.floor(z1 / CELL); b++) { const k = key2(a, b), l = grid.get(k); if (l) l.push(at); else grid.set(k, [at]); }
      }
      for (const [name, list] of Object.entries(c.placements)) for (const q of list) if (name !== 'leaves' && name !== 'acRoof') posts.push({ x: q[0], z: q[2], r: name === 'acWall' || name === 'shrub' ? 0.55 : name === 'lampPost' ? 0.2 : 0.3 });
    }
  };
  const around = (x: number, z: number, r: number): void => { for (const dx of [-r, r]) for (const dz of [-r, r]) build(chunkOf(x + dx, z + dz)); };
  const near = (x: number, z: number, r: number): Set<number> => { const out = new Set<number>(); for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let b = Math.floor((z - r) / CELL); b <= Math.floor((z + r) / CELL); b++) for (const t of grid.get(key2(a, b)) ?? []) out.add(t); return out; };
  /** Height of the drawn ground: the highest flat triangle within a step of the map's terrain. */
  const drawn = (x: number, z: number): number => {
    around(x, z, 0.1); const base = ix.height(x, z); let best = -Infinity;
    for (const t of near(x, z, 0.01)) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.slice(t, t + 9) as [number, number, number, number, number, number, number, number, number], d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-7) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d; if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue; const y = u * ay + v * by + (1 - u - v) * cy; if (y > best && y > base - 0.05 && y < base + 0.2) best = y;
    }
    return best === -Infinity ? groundY(ix, x, z) : best;
  };
  /** Largest height above the ground at which something of the street reaches into the box, or null. pad: metres kept free around it. */
  const hit = (q: Box, pad: number): string | null => {
    const r = Math.hypot(q.hx, q.hz) + pad; around(q.x, q.z, r); const hx = q.hx + pad, hz = q.hz + pad;
    for (const t of near(q.x, q.z, r)) {
      let poly: [number, number, number][] = [0, 3, 6].map((k) => { const [u, w] = local(q, tris[t + k]!, tris[t + k + 2]!); return [u, tris[t + k + 1]!, w]; });
      for (const [axis, side, lim] of [[0, 1, hx], [0, -1, hx], [2, 1, hz], [2, -1, hz]] as const) {
        const out: [number, number, number][] = []; for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!, da = lim - side * a[axis], db = lim - side * b[axis]; if (da >= 0) out.push(a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const k = da / (da - db); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]); } }
        poly = out; if (!poly.length) break;
      }
      if (!poly.length) continue; let lo = Infinity, hi = -Infinity; for (const [u, y, w] of poly) { const [x, z] = corner(q, u, w), h = y - groundY(ix, x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (hi > 0.09 && lo < q.tall + 0.05) return lo.toFixed(2) + ' to ' + hi.toFixed(2) + ' m above the ground';
    }
    for (const p of posts) if (gapTo(q, p.x, p.z) < p.r + pad) return 'a post at ' + p.x.toFixed(1) + ', ' + p.z.toFixed(1);
    return null;
  };

  const walls = new Map<string, Wall[]>();
  /** Walls of a house with its shops and doors, worked out the way src/city/buildings/shell.ts draws them. */
  const wallsOf = (fp: Footprint): Wall[] => {
    let l = walls.get(fp.info.id); if (l) return l; const plan = planBuilding(ix, fp);
    l = plan.walls.map((w) => {
      const L = w.f.length, shops = fitShops(w.shops, w.f, L).filter((s) => s.floor === 0 && s.front), doors: Door[] = [], open = (u0: number, u1: number, out: number, of: string): void => { doors.push({ f: w.f, u0, u1, out, of }); };
      for (const s of shops) { let u = s.u0; for (const b of s.front!.bays) { if (b.kind === 'garage') open(u, u + b.width, 5, s.id); else if (b.kind !== 'window' && b.kind !== 'wall') open(u, u + b.width, b.kind === 'shutter' ? 0.6 : 1.8, s.id); u += b.width; } }
      if (!shops.length && plan.campus) open(0, L, 3, fp.info.id);
      else if (!shops.length) { const parked = plan.pilotis && w.street < 9 && L > 6; if (parked) open(0, L, 5, fp.info.id); else if (w.street < 12 && L > 2.4) { const u = Math.max(0.5, Math.min(L - 1.7, L * (0.25 + 0.5 * plan.seed))); if (plan.firstY - 0.2 - groundAt(ix, w.f, u + 0.6, 0.4) - 0.12 > 1.95) open(u, u + 1.2, 1.8, fp.info.id); } }
      return { fp, plan, w, shops, doors };
    });
    walls.set(fp.info.id, l); return l;
  };
  const housesNear = (x: number, z: number, r: number): Footprint[] => ix.footprints.in(x - r, z - r, x + r, z + r).filter((f) => f.info.kind !== 'roof');
  /** Name of the door whose free ground a box covers, or null. */
  const door = (q: Box): string | null => {
    const pts = spots(q, 0.15); for (const fp of housesNear(q.x, q.z, 7)) if (fp.info.owner === 'city') for (const l of wallsOf(fp)) for (const d of l.doors) for (const [x, z] of pts) { const u = (x - d.f.x) * d.f.rx + (z - d.f.z) * d.f.rz, w = (x - d.f.x) * d.f.nx + (z - d.f.z) * d.f.nz; if (u > d.u0 - 0.15 && u < d.u1 + 0.15 && w > -0.2 && w < d.out) return d.of; }
    return null;
  };
  /** Metres from a box to the middle of the nearest way people take. */
  const wayGap = (q: Box): number => {
    let least = 99; const pts = spots(q, 0.4); for (let i = 0; i < nav.edgeCount; i++) { if (!(nav.edgesU[i * 8 + 5]! & NavEdgeFlag.Walk)) continue; const a = nav.edgesU[i * 8]! * 8, b = nav.edgesU[i * 8 + 1]! * 8, ax = nav.nodesF[a]!, az = nav.nodesF[a + 2]!, bx = nav.nodesF[b]!, bz = nav.nodesF[b + 2]!; if (segDist(q.x, q.z, ax, az, bx, bz) > 6) continue; for (const [x, z] of pts) least = Math.min(least, segDist(x, z, ax, az, bx, bz)); } return least;
  };
  /**
   * True when everybody who could walk through here with WIDTH metres of room still can. The ground is drawn as squares of 0.1 m: houses, kerbed
   * roadways, things of the street and the boxes are closed. What is left is narrowed by half the width, and places that hung together before
   * have to hang together afterwards. That includes yards and dead ends: whoever could walk in from outside still can. fixed: closed before and after.
   */
  const passage = (q: Box, others: readonly Box[], fixed: readonly Box[] = [], width = 1.8, reach = 9): boolean => {
    const S = 0.1, n = Math.round(reach * 2 / S), x0 = q.x - reach, z0 = q.z - reach, shut = new Uint8Array(n * n), houses = housesNear(q.x, q.z, reach), all = [q, ...others.filter((o) => Math.hypot(o.x - q.x, o.z - q.z) < reach + 2)];
    around(q.x, q.z, reach); const things = new Uint8Array(n * n); let low = Infinity, high = -Infinity; for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) { const y = groundY(ix, q.x + i * reach / 4, q.z + k * reach / 4); low = Math.min(low, y - 0.3); high = Math.max(high, y + 0.3); }
    for (const t of near(q.x, q.z, reach)) { const ax = tris[t]!, ay = tris[t + 1]!, az = tris[t + 2]!, bx = tris[t + 3]!, by = tris[t + 4]!, bz = tris[t + 5]!, cx = tris[t + 6]!, cy = tris[t + 7]!, cz = tris[t + 8]!; if (Math.min(ay, by, cy) > high + 2 || Math.max(ay, by, cy) < low + 0.2) continue; const m = Math.max(1, Math.ceil(Math.max(Math.hypot(bx - ax, bz - az), Math.hypot(cx - ax, cz - az), Math.hypot(cx - bx, cz - bz)) / 0.08)); for (let i = 0; i <= m; i++) for (let k = 0; k <= m - i; k++) { const u = i / m, v = k / m, x = ax + (bx - ax) * u + (cx - ax) * v, z = az + (bz - az) * u + (cz - az) * v, gx = Math.floor((x - x0) / S), gz = Math.floor((z - z0) / S); if (gx < 0 || gz < 0 || gx >= n || gz >= n || things[gz * n + gx]) continue; const h = ay + (by - ay) * u + (cy - ay) * v - groundY(ix, x, z); if (h > 0.2 && h < 1.9) things[gz * n + gx] = 1; } }
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * S, z = z0 + (k + 0.5) * S; if (things[k * n + i] || houses.some((f) => x > f.minX && x < f.maxX && z > f.minZ && z < f.maxZ && inside(x, z, f.ring)) || posts.some((p) => Math.abs(p.x - x) < 0.3 && Math.abs(p.z - z) < 0.3 && Math.hypot(p.x - x, p.z - z) < p.r) || fixed.some((o) => gapTo(o, x, z) < 0.01)) shut[k * n + i] = 1; else if (ix.roadEdge(x, z) < 0) { for (const s of ix.drive.in(x - 0.1, z - 0.1, x + 0.1, z + 0.1)) if (s.walk && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.half) { shut[k * n + i] = 1; break; } } }
    const closed = shut.slice(); for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * S, z = z0 + (k + 0.5) * S; if (all.some((o) => gapTo(o, x, z) < 0.01)) closed[k * n + i] = 1; }
    const before = labels(narrowed(shut, n, width / 2 / S), n), after = labels(narrowed(closed, n, width / 2 / S), n), seen = new Map<number, number>(), open = new Set<number>(), out = new Set<number>(), lost = new Map<number, number>();
    // The rim is where people come from and go to.
    for (let e = 0; e < 4; e++) for (let i = 0; i < n; i++) { const c = e === 0 ? i : e === 1 ? (n - 1) * n + i : e === 2 ? i * n : i * n + n - 1, a = before[c]!, b = after[c]!; if (a) open.add(a); if (b) out.add(b); if (!a || !b) continue; const s = seen.get(a); if (s === undefined) seen.set(a, b); else if (s !== b) return false; }
    // What could be reached from the rim and no longer can, apart from slivers beside the thing itself.
    for (let c = 0; c < n * n; c++) if (open.has(before[c]!) && after[c]! && !out.has(after[c]!)) { const k = (lost.get(after[c]!) ?? 0) + S * S; if (k > SLIVER) return false; lost.set(after[c]!, k); }
    return true;
  };
  return { ix, build, drawn, hit, wallsOf, door, wayGap, passage, housesNear, posts, get triangles() { return tris.length / 9; } };
}
export type Survey = ReturnType<typeof createSurvey>;

/** Squares farther than r from everything closed. */
function narrowed(shut: Uint8Array, n: number, r: number): Uint8Array {
  const out = new Uint8Array(n * n).fill(1), R = Math.floor(r), span: number[] = []; for (let d = -R; d <= R; d++) span.push(Math.floor(Math.sqrt(r * r - d * d)));
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { if (!shut[k * n + i]) continue; // Only the rim of a closed area has to be spread.
    if (i > 0 && k > 0 && i < n - 1 && k < n - 1 && shut[k * n + i - 1] && shut[k * n + i + 1] && shut[(k - 1) * n + i] && shut[(k + 1) * n + i]) { out[k * n + i] = 0; continue; }
    for (let d = -R; d <= R; d++) { const y = k + d; if (y < 0 || y >= n) continue; const w = span[d + R]!; out.fill(0, y * n + Math.max(0, i - w), y * n + Math.min(n - 1, i + w) + 1); } }
  return out;
}
/** Numbers of the connected areas, 0 for closed squares. */
function labels(open: Uint8Array, n: number): Int32Array {
  const out = new Int32Array(n * n); let next = 0; const stack: number[] = [];
  for (let c = 0; c < n * n; c++) { if (!open[c] || out[c]) continue; out[c] = ++next; stack.push(c); while (stack.length) { const q = stack.pop()!, x = q % n; for (const d of [x > 0 ? q - 1 : -1, x < n - 1 ? q + 1 : -1, q - n, q + n]) if (d >= 0 && d < n * n && open[d] && !out[d]) { out[d] = next; stack.push(d); } } }
  return out;
}
