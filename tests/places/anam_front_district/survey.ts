/** What the finished streets really look like around a thing, at any height, and how wide the way past stays. Used by the tests and by assets-src/landmarks/anam_front_district/place.ts. */
import { readFileSync } from 'node:fs';
import { buildChunk } from '../../../src/city/chunk.ts';
import { inside, segDist } from '../../../src/city/core/data.ts';
import type { CityIndex } from '../../../src/city/core/data.ts';
import { chunkOrigin } from '../../../src/city/ground/mesh.ts';
import { groundY } from '../../../src/city/props/ground.ts';
import { chunkOf } from '../../../src/contracts/world.ts';
import { readCollision, toGame } from '../../../src/places/anam_interiors/site.ts';
import { SITES as INTERIORS } from '../../../src/places/anam_interiors/sites.ts';
import { site as mainGate } from '../../../src/places/campus/generated/main_gate.ts';
import { SITES as GATES } from '../../../src/places/campus_gates/sites.ts';
import type { Nav } from '../../../src/world/nav.ts';
import { loadFonts } from '../../city/helpers.ts';
import { corner, createSurvey, gapTo, local } from '../chamsari_life/survey.ts';
import type { Box } from '../chamsari_life/survey.ts';

export { between, corner, gapTo, local, spots } from '../chamsari_life/survey.ts';
export type { Box } from '../chamsari_life/survey.ts';
/** Squares of the ground picture, metres, and how many of them make one sheet. */
const S = 0.1, TILE = 128, CELL = 2;
/** Square metres that may be cut off behind a thing, such as the wedge between a table and its wall. */
const SLIVER = 0.6;
const key2 = (i: number, k: number): number => (i + 4096) * 8192 + k + 4096;

/** Walls, rails and steps that other lanes have built beside the streets: entrances of 안암역, shops, walls and gates of the campus. Nine numbers for each triangle. */
export function structures(): number[] {
  const out: number[] = []; for (const [file, q] of [...INTERIORS.map((s) => ['landmarks/anam_interiors/' + s.id, s] as const), ...GATES.map((s) => ['landmarks/campus_gates/' + s.id, s] as const), ['campus/main_gate', mainGate] as const]) {
    const b = readFileSync(new URL('../../../public/assets/' + file + '/collision.bin', import.meta.url)), { vertices: v, indices } = readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), site = q as { origin: readonly number[]; yaw: number }; for (const i of indices) { const [x, z] = toGame(site, v[i * 3]!, v[i * 3 + 2]!); out.push(x, v[i * 3 + 1]! + site.origin[1]!, z); } }
  return out;
}
/** fixed: things of other lanes, which are there before and after. */
export function createDistrictSurvey(ix: CityIndex, nav: Nav, fixed: readonly Box[]) {
  const base = createSurvey(ix, nav), fonts = loadFonts(), built = new Set<string>(), tris: number[] = [], grid = new Map<number, number[]>(), posts: { x: number; z: number; r: number; tall: number }[] = [];
  const file = (at: number, into: Map<number, number[]>): void => { const xs = [tris[at]!, tris[at + 3]!, tris[at + 6]!], zs = [tris[at + 2]!, tris[at + 5]!, tris[at + 8]!]; for (let a = Math.floor(Math.min(...xs) / CELL); a <= Math.floor(Math.max(...xs) / CELL); a++) for (let b = Math.floor(Math.min(...zs) / CELL); b <= Math.floor(Math.max(...zs) / CELL); b++) { const k = key2(a, b), l = into.get(k); if (l) l.push(at); else into.set(k, [at]); } }, solid = new Map<number, number[]>();
  for (const v of structures()) tris.push(v); for (let at = 0; at < tris.length; at += 9) { file(at, grid); file(at, solid); }
  const build = (key: string): void => {
    if (built.has(key)) return; built.add(key); const [cx, cz] = key.split('_').map(Number) as [number, number], [ox, oy, oz] = chunkOrigin(ix, cx, cz);
    for (const layer of ['base', 'detail'] as const) {
      const c = buildChunk(ix, cx, cz, 0, fonts, layer);
      for (const p of c.geo.parts) for (let i = 0; i < p.index.length; i += 3) {
        const at = tris.length; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let k = 0; k < 3; k++) { const v = p.index[i + k]! * 3, x = p.position[v]! + ox, y = p.position[v + 1]! + oy, z = p.position[v + 2]! + oz; tris.push(x, y, z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(z0 / CELL); b <= Math.floor(z1 / CELL); b++) { const k = key2(a, b), l = grid.get(k); if (l) l.push(at); else grid.set(k, [at]); }
      }
      for (const [name, list] of Object.entries(c.placements)) for (const q of list) if (name !== 'leaves' && name !== 'acRoof') posts.push({ x: q[0], z: q[2], r: name === 'acWall' || name === 'shrub' ? 0.55 : name === 'lampPost' ? 0.2 : 0.3, tall: name === 'shrub' ? 1.2 : name.startsWith('tree') || name === 'pine' ? 99 : 8 });
    }
  };
  const around = (x: number, z: number, r: number): void => { for (const dx of [-r, r]) for (const dz of [-r, r]) build(chunkOf(x + dx, z + dz)); };
  const near = (x: number, z: number, r: number, from = grid): Set<number> => { const out = new Set<number>(); for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let b = Math.floor((z - r) / CELL); b <= Math.floor((z + r) / CELL); b++) for (const t of from.get(key2(a, b)) ?? []) out.add(t); return out; };
  /** First piece of the street that reaches into a box between two absolute heights, or null. built: only what other lanes have built. */
  const blocked = (q: Box, y0: number, y1: number, pad = 0, built = false): string | null => {
    const r = Math.hypot(q.hx, q.hz) + pad; if (!built) around(q.x, q.z, r + 0.5); const hx = q.hx + pad, hz = q.hz + pad;
    for (const t of near(q.x, q.z, r, built ? solid : grid)) {
      if (Math.min(tris[t + 1]!, tris[t + 4]!, tris[t + 7]!) > y1 || Math.max(tris[t + 1]!, tris[t + 4]!, tris[t + 7]!) < y0) continue;
      let poly: [number, number, number][] = [0, 3, 6].map((k) => { const [u, w] = local(q, tris[t + k]!, tris[t + k + 2]!); return [u, tris[t + k + 1]!, w]; });
      for (const [axis, side, lim] of [[0, 1, hx], [0, -1, hx], [2, 1, hz], [2, -1, hz], [1, 1, y1], [1, -1, -y0]] as const) {
        const out: [number, number, number][] = []; for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!, da = lim - side * a[axis], db = lim - side * b[axis]; if (da >= 0) out.push(a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const k = da / (da - db); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]); } }
        poly = out; if (!poly.length) break;
      }
      if (poly.length) return 'something at ' + poly[0]!.map((v) => v.toFixed(2)).join(', ');
    }
    if (built) return null; const g = groundY(ix, q.x, q.z); for (const p of posts) if (g + p.tall > y0 && gapTo(q, p.x, p.z) < (p.tall > 90 && y0 > g + 2.2 ? 0.9 : p.r) + pad) return 'a post at ' + p.x.toFixed(1) + ', ' + p.z.toFixed(1);
    return null;
  };

  const tiles = new Map<number, Uint8Array>();
  /** Squares nobody can stand on: houses, kerbed roadways, things of the street and of other lanes. */
  const tileAt = (ti: number, tk: number): Uint8Array => {
    const id = key2(ti, tk); let out = tiles.get(id); if (out) return out; tiles.set(id, (out = new Uint8Array(TILE * TILE))); const W = TILE * S, x0 = ti * W, z0 = tk * W, mx = x0 + W / 2, mz = z0 + W / 2, half = W / 2; around(mx, mz, half + 0.5);
    for (const t of near(mx, mz, half)) {
      const ax = tris[t]!, ay = tris[t + 1]!, az = tris[t + 2]!, bx = tris[t + 3]!, by = tris[t + 4]!, bz = tris[t + 5]!, cx = tris[t + 6]!, cy = tris[t + 7]!, cz = tris[t + 8]!, g = groundY(ix, ax, az); if (Math.min(ay, by, cy) > g + 3.5 || Math.max(ay, by, cy) < g - 1.5) continue;
      const m = Math.max(1, Math.ceil(Math.max(Math.hypot(bx - ax, bz - az), Math.hypot(cx - ax, cz - az), Math.hypot(cx - bx, cz - bz)) / 0.08));
      for (let i = 0; i <= m; i++) for (let k = 0; k <= m - i; k++) { const u = i / m, v = k / m, x = ax + (bx - ax) * u + (cx - ax) * v, z = az + (bz - az) * u + (cz - az) * v, gx = Math.floor((x - x0) / S), gz = Math.floor((z - z0) / S); if (gx < 0 || gz < 0 || gx >= TILE || gz >= TILE || out[gz * TILE + gx]) continue; const h = ay + (by - ay) * u + (cy - ay) * v - groundY(ix, x, z); if (h > 0.2 && h < 1.9) out[gz * TILE + gx] = 1; }
    }
    const houses = base.housesNear(mx, mz, half), own = posts.filter((p) => Math.abs(p.x - mx) < half + 1 && Math.abs(p.z - mz) < half + 1), others = fixed.filter((o) => Math.hypot(o.x - mx, o.z - mz) < W + 3);
    for (let k = 0; k < TILE; k++) for (let i = 0; i < TILE; i++) { if (out[k * TILE + i]) continue; const x = x0 + (i + 0.5) * S, z = z0 + (k + 0.5) * S;
      if (houses.some((f) => x > f.minX && x < f.maxX && z > f.minZ && z < f.maxZ && inside(x, z, f.ring)) || own.some((p) => Math.hypot(p.x - x, p.z - z) < p.r) || others.some((o) => gapTo(o, x, z) < 0.01)) out[k * TILE + i] = 1;
      else if (ix.roadEdge(x, z) < 0) for (const s of ix.drive.in(x - 0.1, z - 0.1, x + 0.1, z + 0.1)) if (s.walk && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.half) { out[k * TILE + i] = 1; break; } }
    return out;
  };
  /**
   * True when everybody who could walk through here with width metres of room still can, after all boxes have been put down: places that hung
   * together hang together afterwards, and yards that could be reached from outside still can.
   */
  const passage = (q: Box, others: readonly Box[], width = 1.8, reach = 9): boolean => {
    const n = Math.round(reach * 2 / S), i0 = Math.round((q.x - reach) / S), k0 = Math.round((q.z - reach) / S), shut = new Uint8Array(n * n); let ti = NaN, tk = NaN, tile: Uint8Array | null = null;
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const a = i0 + i, b = k0 + k, p = Math.floor(a / TILE), r = Math.floor(b / TILE); if (p !== ti || r !== tk || !tile) { ti = p; tk = r; tile = tileAt(p, r); } shut[k * n + i] = tile[(b - r * TILE) * TILE + a - p * TILE]!; }
    const closed = shut.slice(); for (const o of [q, ...others]) { const R = Math.hypot(o.hx, o.hz) + S; for (let k = Math.max(0, Math.floor((o.z - R) / S) - k0); k <= Math.min(n - 1, Math.ceil((o.z + R) / S) - k0); k++) for (let i = Math.max(0, Math.floor((o.x - R) / S) - i0); i <= Math.min(n - 1, Math.ceil((o.x + R) / S) - i0); i++) if (gapTo(o, (i0 + i + 0.5) * S, (k0 + k + 0.5) * S) < 0.01) closed[k * n + i] = 1; }
    const before = labels(narrowed(shut, n, width / 2 / S), n), after = labels(narrowed(closed, n, width / 2 / S), n), seen = new Map<number, number>(), open = new Set<number>(), out = new Set<number>(), lost = new Map<number, number>();
    // The rim is where people come from and go to.
    for (let e = 0; e < 4; e++) for (let i = 0; i < n; i++) { const c = e === 0 ? i : e === 1 ? (n - 1) * n + i : e === 2 ? i * n : i * n + n - 1, a = before[c]!, b = after[c]!; if (a) open.add(a); if (b) out.add(b); if (!a || !b) continue; const s = seen.get(a); if (s === undefined) seen.set(a, b); else if (s !== b) return false; }
    for (let c = 0; c < n * n; c++) if (open.has(before[c]!) && after[c]! && !out.has(after[c]!)) { const k = (lost.get(after[c]!) ?? 0) + S * S; if (k > SLIVER) return false; lost.set(after[c]!, k); }
    return true;
  };
  return { ...base, ix, blocked, passage, corner, get posts() { return posts; } };
}
export type DistrictSurvey = ReturnType<typeof createDistrictSurvey>;

/** Squares farther than r from everything closed. */
function narrowed(shut: Uint8Array, n: number, r: number): Uint8Array {
  const out = new Uint8Array(n * n).fill(1), R = Math.floor(r), span: number[] = []; for (let d = -R; d <= R; d++) span.push(Math.floor(Math.sqrt(r * r - d * d)));
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { if (!shut[k * n + i]) continue; if (i > 0 && k > 0 && i < n - 1 && k < n - 1 && shut[k * n + i - 1] && shut[k * n + i + 1] && shut[(k - 1) * n + i] && shut[(k + 1) * n + i]) { out[k * n + i] = 0; continue; }
    for (let d = -R; d <= R; d++) { const y = k + d; if (y < 0 || y >= n) continue; const w = span[d + R]!; out.fill(0, y * n + Math.max(0, i - w), y * n + Math.min(n - 1, i + w) + 1); } }
  return out;
}
/** Numbers of the connected areas, 0 for closed squares. */
function labels(open: Uint8Array, n: number): Int32Array {
  const out = new Int32Array(n * n), stack: number[] = []; let next = 0;
  for (let c = 0; c < n * n; c++) { if (!open[c] || out[c]) continue; out[c] = ++next; stack.push(c); while (stack.length) { const q = stack.pop()!, x = q % n; for (const d of [x > 0 ? q - 1 : -1, x < n - 1 ? q + 1 : -1, q - n, q + n]) if (d >= 0 && d < n * n && open[d] && !out[d]) { out[d] = next; stack.push(d); } } }
  return out;
}
