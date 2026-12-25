/** Where benches, boards, bicycles, bins, flower beds and signals stand. Pure lists per chunk: the drawing, the colliders and the tests read the same places. */
import { at, seeded, standFrame } from '../core/geo.ts';
import type { Frame } from '../core/geo.ts';
import type { CityIndex, Footprint } from '../core/data.ts';
import { planBuilding } from '../buildings/plan.ts';
import type { BuildingPlan } from '../buildings/plan.ts';
import { planPorch } from '../buildings/porch.ts';
import { groundAt } from '../buildings/extras.ts';
import { chunkOf } from '../../contracts/world.ts';
import { yawOf } from '../../contracts/math.ts';
import { onSteps } from '../ground/markings.ts';
import { along, groundY, inPlaza, onCampus, pathDistance, slope, wallDistance } from './ground.ts';
import { blockedArea, treesAround } from './plants.ts';
import { campusLamps } from './lanterns.ts';

export type FurnitureKind = 'bench' | 'stoneBench' | 'recycle' | 'rack' | 'board' | 'totem';
export interface Piece { kind: FurnitureKind; x: number; z: number; /** faces this way */ yaw: number; seed: number }
/** Half width and half depth of a piece on the ground, and its height, metres. */
export const EXTENT: Readonly<Record<FurnitureKind, readonly [half: number, deep: number, tall: number]>> = { bench: [0.86, 0.3, 0.45], stoneBench: [0.85, 0.24, 0.44], recycle: [0.98, 0.32, 1.15], rack: [1.75, 0.95, 0.8], board: [1.05, 0.2, 2.05], totem: [0.34, 0.16, 2.5] };

/** Buildings other lanes model in detail, with the ground they need around them, metres. */
const LANDMARKS: Readonly<Record<string, number>> = { '183044140': 10, '744727180': 10, '435326229': 10, '6913139': 10, '469055517': 10, '26628700': 10, '468227413': 10, /* the same media hall by its surveyed outline */ 'vw17232-21529': 10, '172669887': 10, '803710534': 10, '804525738': 10, '944932586': 12 };
/** Sunken square of Hana Square and the forecourt of the main gate. */
const KEEP_OUT: readonly (readonly [number, number, number, number])[] = [[-752, 339, -687, 404], [-14, -14, 14, 14]];
const isLandmark = (id: string): boolean => id in LANDMARKS;

/** Ground in front of an entrance that has to stay free, on the frame of its wall. */
export interface Doorway { f: Frame; u0: number; u1: number; out: number }
const PLANS = new WeakMap<CityIndex, Map<string, BuildingPlan>>(), DOORS = new WeakMap<CityIndex, Map<string, readonly Doorway[]>>();
const kept = <T>(store: WeakMap<CityIndex, Map<string, T>>, ix: CityIndex, id: string, make: () => T): T => { let m = store.get(ix); if (!m) store.set(ix, m = new Map()); let v = m.get(id); if (v === undefined) m.set(id, v = make()); return v; };
const planOf = (ix: CityIndex, f: Footprint): BuildingPlan => kept(PLANS, ix, f.info.id, () => planBuilding(ix, f));
/** Metres in front of a door, or of the last step below it, that nothing may stand on. */
const DOOR_ROOM = 4;
export const doorways = (ix: CityIndex, fp: Footprint): readonly Doorway[] => kept(DOORS, ix, fp.info.id, () => {
  // Only schools of some size have a porch, see campusPlan. Planning every other house just to learn that is slow.
  const { info } = fp; if (info.owner !== 'city' || info.kind === 'roof' || info.area < 75 || !/university|college|school|kindergarten|library/.test(info.kind) && !onCampus(ix, ...fp.ring[0])) return []; const p = planOf(ix, fp), c = p.campus; if (!c || c.annex) return [];
  // The name stone beside the steps reaches 1.65 m past the platform.
  const e = planPorch(ix, p, c, c.front); return [e ? { f: c.front.f, u0: e.u - e.width / 2 - 1.7, u1: e.u + e.width / 2 + 1.7, out: e.depth + e.steps.length * e.tread + DOOR_ROOM } : { f: c.front.f, u0: c.door - 2, u1: c.door + 2, out: DOOR_ROOM + 0.6 }];
});
const inDoorway = (d: Doorway, x: number, z: number, r: number): boolean => { const u = (x - d.f.x) * d.f.rx + (z - d.f.z) * d.f.rz, w = (x - d.f.x) * d.f.nx + (z - d.f.z) * d.f.nz; return u > d.u0 - r && u < d.u1 + r && w > -1 && w < d.out + r; };

/** True on the ground in front of a campus entrance. */
export const beforeDoor = (ix: CityIndex, x: number, z: number, r: number): boolean => ix.footprints.in(x - 14, z - 14, x + 14, z + 14).some((f) => doorways(ix, f).some((d) => inDoorway(d, x, z, r)));
/** True where a piece of radius r stands in nobody's way. */
export function clear(ix: CityIndex, x: number, z: number, r: number): boolean {
  if (!onCampus(ix, x, z) || ix.open(x, z) || inPlaza(x, z) || KEEP_OUT.some(([a, b, c, d]) => x > a - r && x < c + r && z > b - r && z < d + r) || ix.roadEdge(x, z) < r + 0.35 || pathDistance(ix, x, z) < r * 0.4 + 0.12 || onSteps(ix, x, z, r + 0.6) || blockedArea(ix, x, z)) return false;
  if (wallDistance(ix, x, z, 4 + r) < 4 + r || wallDistance(ix, x, z, 12 + r, isLandmark) < 10 + r || ix.data.holes.some((h) => h.ring.some(([a, b]) => Math.hypot(a - x, b - z) < 6))) return false;
  return !beforeDoor(ix, x, z, r) && !campusLamps(ix).some((p) => Math.hypot(p.x - x, p.z - z) < r + 0.5);
}
/** Corners of a piece on the ground. */
export const cornersOf = (kind: FurnitureKind, x: number, z: number, yaw: number): readonly (readonly [number, number])[] => { const [half, deep] = EXTENT[kind], g = standFrame(x, 0, z, yaw); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const [px, , pz] = at(g, a * half, 0, b * deep); return [px, pz] as const; }); };
/** No corner reaches onto a way, also where paths bend or meet. Narrow paths are drawn 1.8 m wide. */
const offWays = (ix: CityIndex, kind: FurnitureKind, x: number, z: number, yaw: number): boolean => cornersOf(kind, x, z, yaw).every(([a, b]) => pathDistance(ix, a, b) > 0.16 && ix.roadEdge(a, b) > 0.3 && !onSteps(ix, a, b, 0.3));
const FEET = new Set(['footway', 'path', 'pedestrian', 'cycleway']);
/** Places of the campus boards; each looks for free ground nearby. */
const BOARDS: readonly (readonly [number, number])[] = [[22, -26], [-150, -84], [-40, -262], [58, -160], [-172, 58], [-128, -238], [-262, 60], [-300, 128], [-640, 470], [-676, 330], [-600, 250], [-588, 330], [-655, -60], [-690, -190], [-225, -108]];
/** Closest free place to a point, by rings of one metre. */
function nearest(ix: CityIndex, x: number, z: number, r: number, reach: number, flat: number): readonly [number, number] | null {
  for (let d = 0; d <= reach; d++) for (let i = 0, n = Math.max(1, d * 5); i < n; i++) { const a = i / n * 6.283, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (Math.hypot(...slope(ix, px, pz)) < flat && pathDistance(ix, px, pz) < 5 && clear(ix, px, pz, r)) return [px, pz]; } return null;
}
/** Turned towards the nearest path or road, so that people see the front. */
function facePath(ix: CityIndex, x: number, z: number): number { let best = 99, yaw = 0; for (const s of [...ix.foot.in(x - 1, z - 1, x + 1, z + 1), ...ix.drive.in(x - 1, z - 1, x + 1, z + 1)]) { const ex = s.bx - s.ax, ez = s.bz - s.az, q = ex * ex + ez * ez; if (q < 0.01) continue; const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / q)), vx = s.ax + ex * t - x, vz = s.az + ez * t - z, d = Math.hypot(vx, vz) - s.half; if (d < best) { best = d; yaw = yawOf(vx, vz); } } return yaw; }

const LISTS = new WeakMap<CityIndex, Map<string, readonly Piece[]>>();
export const furnitureOf = (ix: CityIndex, key: string): readonly Piece[] => kept(LISTS, ix, key, () => {
  const out: Piece[] = [], [cx, cz] = key.split('_').map(Number), x0 = cx * 128, z0 = cz * 128; if (!ix.areas.some((a) => a.kind === 'university' && a.maxX > x0 && a.minX < x0 + 128 && a.maxZ > z0 && a.minZ < z0 + 128)) return out;
  const here = (x: number, z: number): boolean => chunkOf(x, z) === key, trees = treesAround(ix, cx, cz), free = (x: number, z: number, r: number, apart: number): boolean => here(x, z) && !out.some((p) => Math.hypot(p.x - x, p.z - z) < apart) && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < r + 0.35) && clear(ix, x, z, r);
  const put = (kind: FurnitureKind, x: number, z: number, yaw: number, seed: number): boolean => { const ok = offWays(ix, kind, x, z, yaw); if (ok) out.push({ kind, x, z, yaw, seed }); return ok; };
  for (const [bx, bz] of BOARDS) { if (Math.abs(bx - x0 - 64) > 100 || Math.abs(bz - z0 - 64) > 100) continue; const p = nearest(ix, bx, bz, 1.1, 24, 0.12); if (p && free(p[0], p[1], 1.1, 4)) put('board', p[0], p[1], facePath(ix, p[0], p[1]), seeded('board ' + bx)()); }
  // Racks stand beside the larger buildings, a few metres off the wall.
  for (const f of ix.footprints.in(x0 - 12, z0 - 12, x0 + 140, z0 + 140)) {
    const q = seeded('rack ' + f.info.id); if (f.info.area < 420 || isLandmark(f.info.id) || !q.chance(0.72)) continue; let done = false; const n = f.ring.length, first = Math.floor(q() * n);
    for (let i = 0; i < n && !done; i++) { const a = f.ring[(first + i) % n], b = f.ring[(first + i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 7) continue; const nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l; for (const t of [0.22, 0.78, 0.5]) { const x = a[0] + (b[0] - a[0]) * t + nx * 6.1, z = a[1] + (b[1] - a[1]) * t + nz * 6.1; if (Math.hypot(...slope(ix, x, z)) > 0.09 || !free(x, z, 1.9, 6) || !put('rack', x, z, yawOf(nx, nz), q())) continue; done = true; break; } }
  }
  for (const r of ix.data.roads) {
    if (!FEET.has(r.kind) || r.tunnel || r.bridge || !r.points.some((p) => p.x > x0 - 90 && p.x < x0 + 218 && p.z > z0 - 90 && p.z < z0 + 218)) continue; const q = seeded('benches ' + r.id);
    along(r.points, 5 + q() * 6, 16.5, (x, z, dx, dz, k) => {
      const e = k % 2 ? 1 : -1, stone = q.chance(0.35), seed = q(), half = Math.max(0.9, r.width / 2), off = half + 0.62, px = x - dz * e * off, pz = z + dx * e * off, [gx, gz] = slope(ix, px, pz); if (Math.abs(gx * dx + gz * dz) > 0.075 || Math.hypot(gx, gz) > 0.2) return;
      const yaw = yawOf(dz * e, -dx * e); if (k % 5 === 4) { if (free(px, pz, 1, 6)) put('totem', px, pz, yaw, seed); return; }
      if (!free(px, pz, 0.95, 7) || !put(stone ? 'stoneBench' : 'bench', px, pz, yaw, seed)) return;
      const bx = px + dx * 2.6, bz = pz + dz * 2.6; if (k % 3 === 1 && Math.hypot(...slope(ix, bx, bz)) < 0.12 && free(bx, bz, 1, 2.4)) put('recycle', bx, bz, yaw, seed);
    });
  }
  return out;
});

/** A raised bed along a wall: a stretch of the wall's frame. */
export interface Bed { f: Frame; u0: number; u1: number; /** top of the stone border and lowest ground, metres above sea level */ top: number; low: number; seed: number }
export const BED_DEPTH = 1.15, BED_GAP = 0.12;
const BEDS = new WeakMap<CityIndex, Map<string, readonly Bed[]>>();
/** Beds only where C1 puts no door: on front walls well away from the porch, on other walls when no road is close enough for a side door. */
export const bedsOf = (ix: CityIndex, key: string): readonly Bed[] => kept(BEDS, ix, key, () => {
  const out: Bed[] = [];
  for (const fp of ix.byId.values()) {
    if (fp.info.chunk !== key || fp.info.owner !== 'city' || fp.info.kind === 'roof' || isLandmark(fp.info.id) || !onCampus(ix, ...fp.ring[0])) continue; const p = planOf(ix, fp), c = p.campus; if (!c || c.annex) continue; const doors = doorways(ix, fp);
    p.walls.forEach((w, i) => {
      const f = w.f, L = f.length, q = seeded('bed ' + fp.info.id + ' ' + i); if (L < 6 || w.clear < 4.5 || w.street < (w === c.front ? 3.4 : 12) || !q.chance(0.8)) return;
      for (let u = 0.9; u + 3 <= L - 0.6; u += 3.3) {
        const u1 = u + 3, ends = [u, (u + u1) / 2, u1].map((v) => groundAt(ix, f, v, BED_DEPTH / 2)), low = Math.min(...ends), high = Math.max(...ends), [mx, , mz] = at(f, u + 1.5, 0, BED_GAP + BED_DEPTH / 2);
        if (high - low > 0.42 || inPlaza(mx, mz) || wallDistance(ix, mx, mz, 11, isLandmark) < 10) continue;
        const spots = [u, u + 1.5, u1].flatMap((v) => [0.2, BED_GAP + BED_DEPTH].map((d) => at(f, v, 0, d))); if (spots.some(([x, , z]) => ix.roadEdge(x, z) < 1 || pathDistance(ix, x, z) < 0.5 || onSteps(ix, x, z, 1.2) || blockedArea(ix, x, z) || doors.some((d) => inDoorway(d, x, z, 0)) || ix.footprints.in(x - 4, z - 4, x + 4, z + 4).some((g) => g !== fp && doorways(ix, g).some((d) => inDoorway(d, x, z, 0))))) continue;
        out.push({ f, u0: u, u1, top: high + 0.3, low: low - 0.15, seed: q() });
      }
    });
  }
  return out;
});

/** Signals of a chunk and its neighbours. */
export const signalsAround = (ix: CityIndex, cx: number, cz: number): Signal[] => { const out: Signal[] = []; for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) out.push(...signalsOf(ix, (cx + i) + '_' + (cz + k))); return out; };
/** A signal pole beside a crossing. dx, dz: along the road, away from the crossing. */
export interface Signal { x: number; z: number; /** towards the roadway */ nx: number; nz: number; dx: number; dz: number; /** half the width of the road */ half: number; /** carries the arm with the lamps for cars */ mast: boolean }
const SIGNALS = new WeakMap<CityIndex, Map<string, readonly Signal[]>>();
export const signalsOf = (ix: CityIndex, key: string): readonly Signal[] => kept(SIGNALS, ix, key, () => {
  const out: Signal[] = [];
  for (const p of ix.data.points) {
    if (p.kind !== 'crossing') continue; const { x, z } = p.position; if (chunkOf(x, z) !== key) continue; let best: { d: number; x: number; z: number; dx: number; dz: number; half: number } | null = null;
    for (const s of ix.drive.in(x - 2, z - 2, x + 2, z + 2)) { if (s.half < 4.4 || !s.walk) continue; const ex = s.bx - s.ax, ez = s.bz - s.az, q = ex * ex + ez * ez; if (q < 0.01) continue; const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / q)), cx = s.ax + ex * t, cz = s.az + ez * t, d = Math.hypot(x - cx, z - cz) - s.half, l = Math.sqrt(q); if (d < 1 && (!best || d < best.d)) best = { d, x: cx, z: cz, dx: ex / l, dz: ez / l, half: s.half }; }
    if (!best) continue; const { dx, dz, half } = best;
    // Traffic keeps right: on each side the pole stands past the crossing in the direction of travel.
    for (const e of [1, -1]) { const nx = -dz * e, nz = dx * e, w = e, off = half + 0.62, px = best.x + nx * off + dx * w * 3.1, pz = best.z + nz * off + dz * w * 3.1; if (ix.roadEdge(px, pz) < 0.4 || wallDistance(ix, px, pz, 0.7) < 0.7 || onSteps(ix, px, pz, 0.5) || out.some((q) => Math.hypot(q.x - px, q.z - pz) < 3)) continue; out.push({ x: px, z: pz, nx: -nx, nz: -nz, dx: dx * w, dz: dz * w, half, mast: half > 5.6 }); }
  }
  return out;
});

/** Plain boxes that people bump into, for the collider of the chunk. Bicycles and signal poles stay open, like lamp posts and parked scooters. */
export function furnitureSolids(ix: CityIndex, key: string, into: { vertices: number[]; indices: number[] }): void {
  const box = (f: Frame, u0: number, u1: number, v0: number, v1: number, w0: number, w1: number): void => {
    const n = into.vertices.length / 3; for (const v of [v0, v1]) for (const [u, w] of [[u0, w1], [u1, w1], [u1, w0], [u0, w0]]) into.vertices.push(...at(f, u, v, w));
    for (let i = 0; i < 4; i++) { const k = (i + 1) % 4; into.indices.push(n + i, n + k, n + 4 + k, n + i, n + 4 + k, n + 4 + i); } into.indices.push(n + 4, n + 5, n + 6, n + 4, n + 6, n + 7);
  };
  for (const p of furnitureOf(ix, key)) if (p.kind !== 'rack') { const [half, deep, tall] = EXTENT[p.kind]; box(standFrame(p.x, groundY(ix, p.x, p.z), p.z, p.yaw), -half, half, -0.2, tall, -deep, deep); }
  for (const d of bedsOf(ix, key)) box({ ...d.f, y: 0 }, d.u0, d.u1, d.low, d.top, BED_GAP, BED_GAP + BED_DEPTH);
}
