/** Measures the finished lanes and says what is wrong with a place for a thing. The search in assets-src and the tests ask the same questions. */
import { readFileSync } from 'node:fs';
import { buildChunk } from '../../../src/city/chunk.ts';
import { inside, segDist } from '../../../src/city/core/data.ts';
import type { CityIndex } from '../../../src/city/core/data.ts';
import { chunkOrigin } from '../../../src/city/ground/mesh.ts';
import { onSteps } from '../../../src/city/ground/markings.ts';
import { groundY, onCampus } from '../../../src/city/props/ground.ts';
import { NavEdgeFlag } from '../../../src/contracts/nav.ts';
import { chunkOf } from '../../../src/contracts/world.ts';
import { Vector3 } from 'three/webgpu';
import { frameOf, seat } from '../../../src/places/beophu_district/ground.ts';
import { boxOf, hangs, modelOf, toGame } from '../../../src/places/beophu_district/sites.ts';
import type { Stand } from '../../../src/places/beophu_district/sites.ts';
import { sizeOf, STANDS as LIFE } from '../../../src/places/chamsari_life/sites.ts';
import { MODELS as HERO_MODELS } from '../../../src/places/tripo_heroes/generated/models.ts';
import { STANDS as HEROES } from '../../../src/places/tripo_heroes/sites.ts';
import { SITES as GATES } from '../../../src/places/campus_gates/sites.ts';
import { toGame as siteToGame } from '../../../src/places/campus/landmark.ts';
import { readNav } from '../../../src/world/nav.ts';
import { loadFonts } from '../../city/helpers.ts';
import { missionPoints } from '../chamsari_life/rules.ts';
import { createSurvey, gapTo, spots } from '../chamsari_life/survey.ts';
import type { Box } from '../chamsari_life/survey.ts';

/** Metres. kerb: to the roadway. way: to the middle of a way people take. steep: rise per metre a leaning thing may have. head: clear height below things that hang over people, and over cars. */
export const ROOM = { kerb: 0.12, way: 0.9, neighbour: 0.12, other: 0.6, mission: 0.9, crossing: 2.2, stop: 2.4, exit: 4, gate: 1.2, off: 0.045, slope: 0.2, feet: 0.06, base: 1.1, lift: 0.035, walk: 1.8, head: 2.05, cars: 4.3 } as const;
/** Upright box of a stand on the map. */
export function footprint(q: Stand, solidOnly = false): Box { const [x0, x1, z0, z1, tall] = boxOf(q), k = solidOnly ? modelOf(q).solid ?? [1, 1, 1] : [1, 1, 1], [x, z] = toGame(q, (x0 + x1) / 2, (z0 + z1) / 2); return { x, z, turn: q.turn, hx: (x1 - x0) / 2 * k[0]!, hz: (z1 - z0) / 2 * k[2]!, tall }; }
const apart = (a: Box, b: Box): number => Math.min(...spots(a, 0.2).map(([x, z]) => gapTo(b, x, z)), ...spots(b, 0.2).map(([x, z]) => gapTo(a, x, z)));
const S = 0.1;

export function createLanes(ix: CityIndex) {
  const b = readFileSync(new URL('../../../public/data/nav.bin', import.meta.url)), nav = readNav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), s = createSurvey(ix, nav), fonts = loadFonts(), missions = missionPoints(), crossings: number[][] = [], grid = new Map<number, number[]>(), flat = new Map<number, number[]>(), posts: { x: number; z: number; r: number }[] = [], built = new Set<string>(), CELL = 2, FINE = 0.5, key = (i: number, k: number): number => (i + 4096) * 8192 + k + 4096;
  let tris = new Float64Array(9 << 20), filled = 0; const ways = new Map<number, number[][]>();
  for (let i = 0; i < nav.edgeCount; i++) if (nav.edgesU[i * 8 + 5]! & NavEdgeFlag.Walk) { const p = nav.edgesU[i * 8]! * 8, q = nav.edgesU[i * 8 + 1]! * 8, e = [nav.nodesF[p]!, nav.nodesF[p + 2]!, nav.nodesF[q]!, nav.nodesF[q + 2]!]; for (let a = Math.floor((Math.min(e[0]!, e[2]!) - 6) / 16); a <= Math.floor((Math.max(e[0]!, e[2]!) + 6) / 16); a++) for (let c = Math.floor((Math.min(e[1]!, e[3]!) - 6) / 16); c <= Math.floor((Math.max(e[1]!, e[3]!) + 6) / 16); c++) { const l = ways.get(key(a, c)); if (l) l.push(e); else ways.set(key(a, c), [e]); } }
  /** Metres from a box to the middle of the nearest way people take. */
  const wayGap = (q: Box): number => { let least = 99; const list = ways.get(key(Math.floor(q.x / 16), Math.floor(q.z / 16))); if (!list) return least; const pts = spots(q, 0.4); for (const e of list) if (segDist(q.x, q.z, e[0]!, e[1]!, e[2]!, e[3]!) < 6) for (const [x, z] of pts) least = Math.min(least, segDist(x, z, e[0]!, e[1]!, e[2]!, e[3]!)); return least; };
  for (let i = 0; i < nav.edgeCount; i++) if (nav.edgesU[i * 8 + 5]! & NavEdgeFlag.Crossing) { const p = nav.edgesU[i * 8]! * 8, q = nav.edgesU[i * 8 + 1]! * 8; crossings.push([nav.nodesF[p]!, nav.nodesF[p + 2]!, nav.nodesF[q]!, nav.nodesF[q + 2]!]); }
  const others: Box[] = [...LIFE.map((q) => { const [hx, hz, tall] = sizeOf(q.model); return { x: q.x, z: q.z, turn: q.turn, hx, hz, tall }; }), ...HEROES.map((q) => { const m = HERO_MODELS[q.model]; return { x: q.x, z: q.z, turn: q.turn, hx: m.max[0], hz: m.max[2], tall: m.max[1] }; })];
  const gates = GATES.filter((g) => !g.rooms).map((g) => { const [x0, x1, z0, z1] = g.footprint as [number, number, number, number], [x, z] = siteToGame(g as never, (x0 + x1) / 2, (z0 + z1) / 2); return { x, z, turn: g.yaw, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, tall: 6 }; });
  const build = (k: string): void => {
    if (built.has(k)) return; built.add(k); const [cx, cz] = k.split('_').map(Number) as [number, number], [ox, oy, oz] = chunkOrigin(ix, cx, cz);
    for (const layer of ['base', 'detail'] as const) {
      const c = buildChunk(ix, cx, cz, 0, fonts, layer);
      for (const p of c.geo.parts) for (let i = 0; i < p.index.length; i += 3) {
        const at = filled; if (filled + 9 > tris.length) { const more = new Float64Array(tris.length * 2); more.set(tris); tris = more; } let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let e = 0; e < 3; e++) { const v = p.index[i + e]! * 3, x = p.position[v]! + ox, z = p.position[v + 2]! + oz; tris[filled++] = x; tris[filled++] = p.position[v + 1]! + oy; tris[filled++] = z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let e = Math.floor(z0 / CELL); e <= Math.floor(z1 / CELL); e++) { const l = grid.get(key(a, e)); if (l) l.push(at); else grid.set(key(a, e), [at]); }
        // Ground: flat, and within a step of the terrain.
        const n = (tris[at + 5]! - tris[at + 2]!) * (tris[at + 6]! - tris[at]!) - (tris[at + 3]! - tris[at]!) * (tris[at + 8]! - tris[at + 2]!), g = ix.height((tris[at]! + tris[at + 3]! + tris[at + 6]!) / 3, (tris[at + 2]! + tris[at + 5]! + tris[at + 8]!) / 3), y = (tris[at + 1]! + tris[at + 4]! + tris[at + 7]!) / 3; if (Math.abs(n) < 1e-4 || y < g - 0.1 || y > g + 0.25) continue;
        for (let a = Math.floor(x0 / FINE); a <= Math.floor(x1 / FINE); a++) for (let e = Math.floor(z0 / FINE); e <= Math.floor(z1 / FINE); e++) { const l = flat.get(key(a, e)); if (l) l.push(at); else flat.set(key(a, e), [at]); }
      }
      for (const [name, list] of Object.entries(c.placements)) for (const q of list) if (name !== 'leaves' && name !== 'acRoof') posts.push({ x: q[0], z: q[2], r: name === 'acWall' ? 0 : name === 'shrub' ? 0.55 : name === 'lampPost' ? 0.2 : 0.3 });
    }
  };
  /** Height of the drawn ground: the highest flat triangle within a step of the map's terrain. */
  const drawn = (x: number, z: number): number => {
    /* pavement of a neighbouring square may reach in here, so the answer must not depend on who asked before */ for (const dx of [-8, 8]) for (const dz of [-8, 8]) build(chunkOf(x + dx, z + dz)); const base = ix.height(x, z); let best = -Infinity;
    for (const t of flat.get(key(Math.floor(x / FINE), Math.floor(z / FINE))) ?? []) { const ax = tris[t]!, az = tris[t + 2]!, bx = tris[t + 3]!, bz = tris[t + 5]!, cx = tris[t + 6]!, cz = tris[t + 8]!, d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-7) continue; const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d; if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue; const y = u * tris[t + 1]! + v * tris[t + 4]! + (1 - u - v) * tris[t + 7]!; if (y > best && y > base - 0.05 && y < base + 0.2) best = y; }
    return best === -Infinity ? groundY(ix, x, z) : best;
  };
  const near = (x: number, z: number, r: number): Set<number> => { for (const dx of [-r, r]) for (const dz of [-r, r]) build(chunkOf(x + dx, z + dz)); const out = new Set<number>(); for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let c = Math.floor((z - r) / CELL); c <= Math.floor((z + r) / CELL); c++) for (const t of grid.get(key(a, c)) ?? []) out.add(t); return out; };
  /** What the city draws inside a box between two heights above sea level: number of triangles that reach in. z0: leaves out what lies closer to the back than this. */
  const clash = (q: Box, y0: number, y1: number, pad: number, back = 0): number => {
    const c = Math.cos(q.turn), n = Math.sin(q.turn), hx = q.hx + pad; let hits = 0;
    for (const t of near(q.x, q.z, Math.hypot(q.hx, q.hz) + pad)) {
      let poly: [number, number, number][] = [0, 3, 6].map((k) => { const dx = tris[t + k]! - q.x, dz = tris[t + k + 2]! - q.z; return [dx * c - dz * n, tris[t + k + 1]!, dx * n + dz * c]; });
      for (const [axis, side, lim] of [[0, 1, hx], [0, -1, hx], [2, 1, q.hz + pad], [2, -1, q.hz - back], [1, 1, y1], [1, -1, -y0]] as const) { const out: [number, number, number][] = []; for (let i = 0; i < poly.length; i++) { const a = poly[i]!, e = poly[(i + 1) % poly.length]!, da = lim - side * a[axis], de = lim - side * e[axis]; if (da >= 0) out.push(a); if ((da > 0 && de < 0) || (da < 0 && de > 0)) { const k = da / (da - de); out.push([a[0] + (e[0] - a[0]) * k, a[1] + (e[1] - a[1]) * k, a[2] + (e[2] - a[2]) * k]); } } poly = out; if (!poly.length) break; }
      if (poly.length) hits++;
    }
    return hits;
  };
  const height = (x: number, z: number): number => ix.height(x, z);
  /** Lowest and highest drawn pavement above the terrain under a thing. */
  const lifts = (q: Stand): [number, number] => { let lo = 9, hi = -9; for (const [x, z] of spots(footprint(q), 0.35)) { const d = drawn(x, z) - ix.height(x, z); lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
  /** Largest distance between the drawn ground and the corners, edges and middle of a thing that lies on the slope. */
  const feet = (q: Stand): number => { const m = frameOf(q, seat(height, q)), v = new Vector3(), k = q.stretch ?? 1, [x0, x1, z0, z1] = boxOf(q); let worst = 0; for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, (z0 + z1) / 2, z1]) { v.set(x / k, 0, z).applyMatrix4(m); worst = Math.max(worst, Math.abs(v.y - drawn(v.x, v.z))); } return worst; };
  /** Edges of houses, kerbs and other things nearby. ours: buildings that this lane draws itself. */
  const broken = (q: Stand, all: readonly Stand[], /* called once the cheap questions are answered */ settle?: (q: Stand) => void): string | null => {
    const m = modelOf(q), box = footprint(q), pts = spots(box, 0.25), up = hangs(q), front = m.on === 'wall', y = seat(height, q);
    if (up) {
      const base = y.y + m.min[1]!, top = y.y + m.max[1]!; let ground = -Infinity; for (const [x, z] of pts) if (!ix.buildingAt(x, z)) ground = Math.max(ground, ix.height(x, z));
      const above = base - ground, flat = m.max[2]! < 0.36; if (!flat && above < ROOM.head) return 'hangs ' + above.toFixed(2) + ' m above people'; for (const [x, z] of pts) if (ix.roadEdge(x, z) < 0.05 && above < ROOM.cars) return 'hangs over the roadway at ' + above.toFixed(2) + ' m';
      if (m.on === 'span') { const n = clash(box, base - 0.1, top + 0.05, 0.05); if (n > 12) return 'runs into ' + n + ' faces of the street'; } else { const n = clash(box, base, top, 0.02, 0.09); if (n) return 'covers ' + n + ' faces of the wall'; }
    } else {
      for (const [x, z] of pts) { if (!front && ix.buildingAt(x, z)) return 'stands in a house'; if (ix.roadEdge(x, z) < ROOM.kerb) return 'reaches the roadway'; if (onSteps(ix, x, z, 0.3) || ix.open(x, z)) return 'stands on steps or over an opening'; }
      if (y.off > ROOM.off) return 'a foot is ' + y.off.toFixed(3) + ' m off the ground'; if (Math.hypot(y.riseX, y.riseZ) > ROOM.slope) return 'stands on a slope of ' + Math.hypot(y.riseX, y.riseZ).toFixed(2); if (y.base > ROOM.base) return 'needs a base of ' + y.base.toFixed(2) + ' m';
      const d = s.door(box); if (d) return 'stands before the door of ' + d; const way = wayGap(box); if (way < ROOM.way) return 'leaves ' + way.toFixed(2) + ' m to the middle of a way';
      settle?.(q); const [lo, hi] = lifts(q); if (hi - lo > (m.footing === 'level' ? 0.16 : ROOM.lift * 2)) return 'stands half on a kerb'; if (Math.abs(hi - q.lift) > ROOM.lift) return 'floats or sinks by ' + (q.lift - hi).toFixed(3) + ' m'; if (m.footing === 'follow' && feet(q) > ROOM.feet) return 'a foot is ' + feet(q).toFixed(3) + ' m off the drawn ground';
      const n = clash(box, ix.height(box.x, box.z) + 0.16 + Math.hypot(y.riseX, y.riseZ) * Math.max(box.hx, box.hz), y.y + box.tall, 0.02, front ? 0.3 : 0); if (n) return 'runs into ' + n + ' faces of the street'; for (const p of posts) if (p.r > 0 && gapTo(box, p.x, p.z) < p.r + 0.05) return 'stands in a post';
      for (const [x, z] of missions) if (gapTo(box, x, z) < ROOM.mission) return 'covers a place of a mission'; for (const c of crossings) if (segDist(q.x, q.z, c[0]!, c[1]!, c[2]!, c[3]!) < 7) for (const [x, z] of pts) if (segDist(x, z, c[0]!, c[1]!, c[2]!, c[3]!) < ROOM.crossing) return 'blocks a crossing';
      for (const p of ix.data.points) { const e = p.kind === 'bus_stop' ? ROOM.stop : p.kind === 'subway_entrance' ? ROOM.exit : 0; if (e && gapTo(box, p.position.x, p.position.z) < e) return 'blocks a ' + p.kind; }
    }
    if (onCampus(ix, q.x, q.z)) return 'stands on the campus'; for (const g of gates) if (Math.hypot(g.x - q.x, g.z - q.z) < 40 && apart(box, g) < ROOM.gate) return 'crowds a gate of the campus'; for (const o of others) if (Math.hypot(o.x - q.x, o.z - q.z) < 8 && apart(box, o) < ROOM.other) return 'crowds a thing of another lane';
    const my = [y.y + Math.min(0, m.min[1]!), y.y + m.max[1]!] as const; for (const o of all) { if (o.id === q.id || Math.hypot(o.x - q.x, o.z - q.z) > 9) continue; const e = seat(height, o), k = modelOf(o); if (my[0] > e.y + k.max[1]! + 0.02 || my[1] < e.y + Math.min(0, k.min[1]!) - 0.02) continue; if (apart(box, footprint(o)) < (up || hangs(o) ? 0.03 : ROOM.neighbour)) return 'touches ' + o.id; }
    return null;
  };

  /** Raster of a zone, one square for 0.1 m: closed by houses, kerbed roadways and things of the street, before anything of ours stands there. */
  const raster = (x0: number, z0: number, x1: number, z1: number) => {
    const nx = Math.ceil((x1 - x0) / S), nz = Math.ceil((z1 - z0) / S), shut = new Uint8Array(nx * nz), put = (x: number, z: number): void => { const i = Math.floor((x - x0) / S), k = Math.floor((z - z0) / S); if (i >= 0 && k >= 0 && i < nx && k < nz) shut[k * nx + i] = 1; };
    for (let x = x0; x < x1 + 64; x += 64) for (let z = z0; z < z1 + 64; z += 64) near(Math.min(x, x1), Math.min(z, z1), 1);
    for (const f of ix.footprints.in(x0, z0, x1, z1)) { if (f.info.kind === 'roof') continue; for (let z = Math.max(z0, f.minZ); z < Math.min(z1, f.maxZ); z += S) for (let x = Math.max(x0, f.minX); x < Math.min(x1, f.maxX); x += S) if (inside(x, z, f.ring)) put(x, z); }
    for (let t = 0; t < filled; t += 9) { const ax = tris[t]!, ay = tris[t + 1]!, az = tris[t + 2]!, bx = tris[t + 3]!, by = tris[t + 4]!, bz = tris[t + 5]!, cx = tris[t + 6]!, cy = tris[t + 7]!, cz = tris[t + 8]!; if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(az, bz, cz) < z0 || Math.min(az, bz, cz) > z1) continue; const g = ix.height((ax + bx + cx) / 3, (az + bz + cz) / 3); if (Math.min(ay, by, cy) > g + 2.4 || Math.max(ay, by, cy) < g + 0.1) continue; const m = Math.max(1, Math.ceil(Math.max(Math.hypot(bx - ax, bz - az), Math.hypot(cx - ax, cz - az), Math.hypot(cx - bx, cz - bz)) / 0.08)); for (let i = 0; i <= m; i++) for (let k = 0; k <= m - i; k++) { const u = i / m, v = k / m, x = ax + (bx - ax) * u + (cx - ax) * v, z = az + (bz - az) * u + (cz - az) * v, h = ay + (by - ay) * u + (cy - ay) * v - ix.height(x, z); if (h > 0.22 && h < 1.9) put(x, z); } }
    for (const p of [...posts.filter((p) => p.r > 0), ...others.filter((o) => o.x > x0 && o.x < x1 && o.z > z0 && o.z < z1).flatMap((o) => spots(o, 0.08).map(([x, z]) => ({ x, z, r: 0.05 })))]) for (let x = p.x - p.r; x <= p.x + p.r; x += S / 2) for (let z = p.z - p.r; z <= p.z + p.r; z += S / 2) if (Math.hypot(x - p.x, z - p.z) <= p.r) put(x, z);
    const kerbed = ix.drive.in(x0, z0, x1, z1).filter((e) => e.walk); for (const e of kerbed) for (let z = Math.max(z0, Math.min(e.az, e.bz) - e.half); z < Math.min(z1, Math.max(e.az, e.bz) + e.half); z += S) for (let x = Math.max(x0, Math.min(e.ax, e.bx) - e.half); x < Math.min(x1, Math.max(e.ax, e.bx) + e.half); x += S) if (segDist(x, z, e.ax, e.az, e.bx, e.bz) < e.half) put(x, z);
    const cells = (o: Box): number[] => { const r = Math.hypot(o.hx, o.hz), out: number[] = []; for (let k = Math.max(0, Math.floor((o.z - r - z0) / S)); k <= Math.min(nz - 1, Math.floor((o.z + r - z0) / S)); k++) for (let i = Math.max(0, Math.floor((o.x - r - x0) / S)); i <= Math.min(nx - 1, Math.floor((o.x + r - x0) / S)); i++) if (gapTo(o, x0 + (i + 0.5) * S, z0 + (k + 0.5) * S) < 0.02) out.push(k * nx + i); return out; };
    /** Areas a disc of the wanted width can move in, inside a window of 9 m around a thing. */
    const areas = (grid: Uint8Array, i0: number, k0: number, n: number): Int32Array => {
      const R = Math.ceil(ROOM.walk / 2 / S), open = new Uint8Array(n * n).fill(1), span = Array.from({ length: R * 2 + 1 }, (_, d) => Math.floor(Math.sqrt((ROOM.walk / 2 / S) ** 2 - Math.min(R, Math.abs(d - R)) ** 2 + 1e-9) || 0)), at = (i: number, k: number): boolean => i < 0 || k < 0 || i >= nx || k >= nz || grid[k * nx + i] === 1;
      for (let k = -R; k < n + R; k++) for (let i = -R; i < n + R; i++) { if (!at(i0 + i, k0 + k)) continue; if (at(i0 + i - 1, k0 + k) && at(i0 + i + 1, k0 + k) && at(i0 + i, k0 + k - 1) && at(i0 + i, k0 + k + 1)) { if (i >= 0 && k >= 0 && i < n && k < n) open[k * n + i] = 0; continue; } for (let d = -R; d <= R; d++) { const y = k + d; if (y < 0 || y >= n) continue; const w = span[d + R]!; for (let x = Math.max(0, i - w); x <= Math.min(n - 1, i + w); x++) open[y * n + x] = 0; } }
      const out = new Int32Array(n * n), stack: number[] = []; let id = 0; for (let c = 0; c < n * n; c++) { if (!open[c] || out[c]) continue; out[c] = ++id; stack.push(c); while (stack.length) { const q = stack.pop()!, x = q % n; for (const d of [x > 0 ? q - 1 : -1, x < n - 1 ? q + 1 : -1, q - n, q + n]) if (d >= 0 && d < n * n && open[d] && !out[d]) { out[d] = id; stack.push(d); } } } return out;
    };
    const taken = new Map<string, number[]>(), now = shut.slice(), count = new Uint8Array(nx * nz);
    return {
      /** Puts a thing on the map or takes it off again. */
      add(q: Stand): void { if (hangs(q) || !modelOf(q).solid) return; const c = cells(footprint(q, true)); taken.set(q.id, c); for (const i of c) { count[i]!++; now[i] = 1; } },
      remove(q: Stand): void { for (const i of taken.get(q.id) ?? []) if (--count[i]! === 0) now[i] = shut[i]!; taken.delete(q.id); },
      /** True when everybody who could walk through here with 1.8 m of room before anything of ours stood there still can. */
      passable(q: Stand): boolean {
        const o = footprint(q, true), n = Math.round(18 / S), i0 = Math.floor((o.x - 9 - x0) / S), k0 = Math.floor((o.z - 9 - z0) / S), before = areas(shut, i0, k0, n), after = areas(now, i0, k0, n), rim: number[] = []; for (let i = 0; i < n; i++) rim.push(i, (n - 1) * n + i, i * n, i * n + n - 1);
        const seen = new Map<number, number>(), open = new Set<number>(), out = new Set<number>(); for (const c of rim) { const a = before[c]!, e = after[c]!; if (a) open.add(a); if (e) out.add(e); if (!a || !e) continue; const k = seen.get(a); if (k === undefined) seen.set(a, e); else if (k !== e) return false; }
        // An area that lay open to the rim and is cut off now, apart from slivers.
        const lost = new Map<number, number>(); for (let c = 0; c < n * n; c++) if (open.has(before[c]!) && after[c]! && !out.has(after[c]!)) { const k = (lost.get(after[c]!) ?? 0) + S * S; if (k > 0.6) return false; lost.set(after[c]!, k); } return true;
      },
    };
  };
  return { s, ix, nav, height, drawn, feet, posts, wayGap, clash, broken, lifts, raster, others, gates };
}
export type Lanes = ReturnType<typeof createLanes>;
