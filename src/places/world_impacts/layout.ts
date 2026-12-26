/**
 * Where everything stands that a vehicle can run into. Trees, lamps, poles, bollards and bins are read from the same lists and rules that src/city/props
 * draws them with, see tests/places/world_impacts/layout.test.ts. Hydrants, road signs, cones and shop clutter are placed here. No three.js: the worker loads this.
 */
import { inside, segDist } from '../../city/core/data.ts';
import type { CityIndex } from '../../city/core/data.ts';
import { seeded } from '../../city/core/geo.ts';
import { onSteps } from '../../city/ground/markings.ts';
import { signalsOf } from '../../city/props/furniture.ts';
import { along, groundY, inPlaza, onCampus, wallDistance } from '../../city/props/ground.ts';
import { campusLamps, polesOf } from '../../city/props/lanterns.ts';
import { isLampPlace, lined, ROW, rowFree, treesOf } from '../../city/props/plants.ts';
import { yawOf } from '../../contracts/math.ts';
import { chunkOf } from '../../contracts/world.ts';
import type { Layout, PropKind, PropSpot, TreeSpot } from './kinds.ts';

/** Things of other modules that own props keep away from. */
export type KeepOff = readonly (readonly [x: number, z: number])[];

/** Streets with hydrants and the step between two, metres. */
const HYDRANT_STREETS: Readonly<Record<string, number>> = { '안암로': 90, '고려대로': 90, '고려대로24길': 75, '종암로': 110 };
/** Places that have a hydrant whatever the street list says: 고대앞, 참살이길 and 안암오거리. */
export const HYDRANT_PLACES: readonly (readonly [x: number, z: number])[] = [[12, 22], [-409, 420], [-392, 640]];

/** Direction from a point towards the nearest street, as surveyed items use it. */
function towardsStreet(ix: CityIndex, x: number, z: number): number {
  let best = 99, yaw = yawOf(0, 1);
  for (const s of ix.drive.in(x - 12, z - 12, x + 12, z + 12)) {
    const ex = s.bx - s.ax, ez = s.bz - s.az, q = ex * ex + ez * ez; if (q < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / q)), vx = s.ax + ex * t - x, vz = s.az + ez * t - z, d = Math.hypot(vx, vz);
    if (d < best && d > 0.05) { best = d; yaw = yawOf(vx, vz); }
  }
  return yaw;
}
interface Kerb { d: number; x: number; z: number; dx: number; dz: number; half: number; walk: number }
/** Nearest road wide enough for a crossing or a bus stop. */
function kerbOf(ix: CityIndex, x: number, z: number): Kerb | null {
  let best: Kerb | null = null;
  for (const s of ix.drive.in(x - 12, z - 12, x + 12, z + 12)) {
    if (s.half < 3.4) continue; const ex = s.bx - s.ax, ez = s.bz - s.az, q = ex * ex + ez * ez; if (q < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / q)), cx = s.ax + ex * t, cz = s.az + ez * t, d = Math.hypot(x - cx, z - cz) - s.half;
    if (!best || d < best.d) best = { d, x: cx, z: cz, dx: ex / Math.sqrt(q), dz: ez / Math.sqrt(q), half: s.half, walk: s.walk };
  }
  return best && best.walk ? best : null;
}
function clearOfWalls(ix: CityIndex, x: number, z: number, m: number): boolean {
  for (const f of ix.footprints.in(x - m, z - m, x + m, z + m)) { if (inside(x, z, f.ring)) return false; for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) if (segDist(x, z, f.ring[j][0], f.ring[j][1], f.ring[i][0], f.ring[i][1]) < m) return false; }
  return true;
}

/** What the city draws in one chunk, by the rules of src/city/props/street.ts. */
export function cityThings(ix: CityIndex, key: string): Layout {
  const trees: TreeSpot[] = treesOf(ix, key).map((t) => ({ name: t.name, x: t.x, y: groundY(ix, t.x, t.z), z: t.z, yaw: t.yaw, scale: t.scale, seed: t.seed })), props: PropSpot[] = [];
  const here = (x: number, z: number): boolean => chunkOf(x, z) === key, put = (kind: PropKind, x: number, z: number, yaw: number, scale = 1): void => { props.push({ kind, x, y: groundY(ix, x, z), z, yaw, scale, seed: 0 }); };
  for (const r of ix.data.roads) {
    for (const p of polesOf(ix, r)) if (here(p.x, p.z)) put('pole', p.x, p.z, 0);
    if (!lined(r)) continue;
    along(r.points, 0, ROW, (x0, z0, dx, dz, k) => { for (const e of [1, -1]) {
      const off = r.width / 2 + 0.75, x = x0 - dz * e * off, z = z0 + dx * e * off; if (!isLampPlace(k, e) || !here(x, z) || !rowFree(ix, x, z) || onSteps(ix, x, z, 0.4)) continue;
      put('lampPost', x, z, yawOf(dz * e, -dx * e));
    } });
  }
  for (const p of campusLamps(ix)) if (here(p.x, p.z)) props.push({ kind: 'campusLamp', x: p.x, y: p.y, z: p.z, yaw: yawOf(p.dx, p.dz), scale: 1, seed: 0 });
  for (const p of ix.data.points) {
    const { x, z } = p.position; if (!here(x, z)) continue;
    if (p.kind === 'street_lamp' && !onSteps(ix, x, z, 0.4)) put('lampPost', x, z, 0);
    if (p.kind !== 'bus_stop' && p.kind !== 'crossing') continue; const k = kerbOf(ix, x, z); if (!k) continue;
    if (p.kind === 'bus_stop') {
      const e = -(x - k.x) * k.dz + (z - k.z) * k.dx >= 0 ? 1 : -1, nx = -k.dz * e, nz = k.dx * e, off = k.half + 1.7, px = k.x + nx * off, pz = k.z + nz * off, qx = px + k.dx * 2.8, qz = pz + k.dz * 2.8;
      if (clearOfWalls(ix, px, pz, 1) && clearOfWalls(ix, qx, qz, 0.4) && ix.roadEdge(qx, qz) > 0.25 && !onSteps(ix, qx, qz, 0.4)) put('litterBin', qx, qz, yawOf(-nx, -nz));
    } else for (const e of [1, -1]) for (const s of [-1.3, 0, 1.3]) { const px = k.x - k.dz * e * (k.half + 0.45) + k.dx * s, pz = k.z + k.dx * e * (k.half + 0.45) + k.dz * s; if (ix.roadEdge(px, pz) > 0.3 && !onSteps(ix, px, pz, 0.4)) put('bollard', px, pz, 0); }
  }
  for (const f of ix.data.shopFiles) for (const q of f.items) { if (!here(q.x, q.z)) continue; if (q.kind === 'lampPost') put('lampPost', q.x, q.z, towardsStreet(ix, q.x, q.z), 0.8); if (q.kind === 'pole') put('pole', q.x, q.z, 0); }
  for (const q of signalsOf(ix, key)) put('mast', q.x, q.z, yawOf(q.nx, q.nz), q.mast ? 1 : 0.5);
  return { trees, props };
}

/** Squares of four metres: "is anything within r of here". */
class Taken {
  private readonly m = new Map<number, [number, number, number][]>();
  add(x: number, z: number, r: number): void { const k = Math.floor(x / 4) * 65536 + Math.floor(z / 4), l = this.m.get(k); if (l) l.push([x, z, r]); else this.m.set(k, [[x, z, r]]); }
  free(x: number, z: number, r: number): boolean { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const [a, b, q] of this.m.get((Math.floor(x / 4) + i) * 65536 + Math.floor(z / 4) + k) ?? []) if (Math.hypot(a - x, b - z) < r + q) return false; return true; }
}

/** Hydrants, road signs, cones and what shops put out, for the whole map. */
export function ownThings(ix: CityIndex, city: Layout, keepOff: KeepOff): PropSpot[] {
  const out: PropSpot[] = [], taken = new Taken(), { roads, points, pois } = ix.data;
  for (const t of city.trees) taken.add(t.x, t.z, 0.45); for (const p of city.props) taken.add(p.x, p.z, 0.35); for (const [x, z] of keepOff) taken.add(x, z, 1.3);
  const crossings = points.filter((p) => p.kind === 'crossing' || p.kind === 'bus_stop' || p.kind === 'subway_entrance').map((p) => p.position);
  const free = (x: number, z: number, r: number, edge: number, wall: number): boolean => ix.roadEdge(x, z) >= edge && !ix.open(x, z) && !inPlaza(x, z) && taken.free(x, z, r) && wallDistance(ix, x, z, wall) >= wall && !onSteps(ix, x, z, 0.6);
  const put = (kind: PropKind, x: number, z: number, yaw: number, seed: number, r: number): void => { taken.add(x, z, r); out.push({ kind, x, y: groundY(ix, x, z), z, yaw, scale: 1, seed }); };
  const nearCrossing = (x: number, z: number, d: number): boolean => crossings.some((p) => Math.abs(p.x - x) < d && Math.abs(p.z - z) < d);

  // Hydrants first: they are few and have fixed places.
  const hydrant = (x: number, z: number, yaw: number): boolean => { if (!free(x, z, 0.5, 0.2, 0.45) || out.some((p) => p.kind === 'hydrant' && Math.hypot(p.x - x, p.z - z) < 30)) return false; put('hydrant', x, z, yaw, 0, 0.5); return true; };
  for (const [x, z] of HYDRANT_PLACES) search: for (let d = 0; d < 30; d++) for (let i = 0, n = Math.max(1, d * 6); i < n; i++) { const a = i / n * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, e = ix.roadEdge(px, pz); if (e > 0.25 && e < 0.8 && hydrant(px, pz, towardsStreet(ix, px, pz))) break search; }
  for (const r of roads) { const step = r.name ? HYDRANT_STREETS[r.name] : undefined; if (!step || r.tunnel || r.bridge || !ix.drive.in(r.points[0].x, r.points[0].z, r.points[0].x, r.points[0].z).length || r.kind === 'sidewalk' || r.kind === 'footway') continue; const off = r.width / 2 + 0.5;
    along(r.points, 14, step, (x, z, dx, dz, k) => { const e = k % 2 ? 1 : -1; for (let s = 0; s < 8; s++) { const px = x + dx * s * 1.5 - dz * e * off, pz = z + dz * s * 1.5 + dx * e * off; if (!nearCrossing(px, pz, 4) && hydrant(px, pz, yawOf(dz * e, -dx * e))) return; } }); }

  for (const r of roads) {
    if (r.tunnel || r.bridge) continue; const big = lined(r), alley = ['residential', 'living_street', 'unclassified'].includes(r.kind); if (!big && !alley) continue; const q = seeded('impact ' + r.id);
    // A sign looks at the cars that come towards it. Traffic keeps right.
    along(r.points, 10 + q() * 20, big ? 58 : 96, (x, z, dx, dz, k) => { const e = k % 2 ? 1 : -1, off = r.width / 2 + (big ? 0.6 : 0.4), px = x - dz * e * off, pz = z + dx * e * off, seed = q(); if (nearCrossing(px, pz, 5) || !free(px, pz, 0.35, 0.25, 0.5)) return; put('roadSign', px, pz, yawOf(-dx * e, -dz * e), seed, 0.35); });
    along(r.points, 30 + q() * 50, big ? 130 : 110, (x, z, dx, dz) => { const e = q.chance(0.5) ? 1 : -1, off = r.width / 2 + 0.35, n = 2 + Math.floor(q() * 3); for (let i = 0; i < n; i++) { const s = i * 1.3, px = x + dx * s - dz * e * off, pz = z + dz * s + dx * e * off, seed = q(); if (!nearCrossing(px, pz, 4) && free(px, pz, 0.25, 0.1, 0.3)) put('cone', px, pz, seed * 6.28, seed, 0.22); } });
  }
  // Clutter of shops stands between their wall and the street, only where the map knows a shop.
  const shops = pois.filter((p) => p.signAllowed).map((p) => p.position), shopNear = (x: number, z: number): boolean => shops.some((p) => Math.abs(p.x - x) < 11 && Math.abs(p.z - z) < 11);
  for (const r of roads) {
    if (r.tunnel || r.bridge || !['residential', 'living_street', 'unclassified', 'tertiary', 'secondary', 'primary'].includes(r.kind)) continue; const q = seeded('clutter ' + r.id);
    along(r.points, 3 + q() * 5, 6.5, (x, z, dx, dz) => { for (const e of [1, -1]) {
      const pick = q(), seed = q(), keep = q() < 0.62; if (!keep || !shopNear(x, z)) continue; const nx = -dz * e, nz = dx * e; let off = -1;
      for (let w = r.width / 2 + 0.4; w < r.width / 2 + 7; w += 0.3) { const d = wallDistance(ix, x + nx * w, z + nz * w, 1.4); if (d <= 0.05) break; if (d < 1.15 && d > 0.5) { off = w; break; } } if (off < 0) continue;
      const px = x + nx * off, pz = z + nz * off, face = yawOf(-nx, -nz); if (onCampus(ix, px, pz) || nearCrossing(px, pz, 2.5)) continue;
      // Reuse a share of the single-board pitches: same reserved disc, same random stream and no change to any neighbour.
      if (pick < 0.42) {
        if (!free(px, pz, 0.45, 0.3, 0.42)) continue;
        const kind = pick < 0.10 && ix.roadEdge(px, pz) >= 0.4 ? 'deliveryBox' : pick < 0.20 ? 'planterPot' : 'aBoard';
        put(kind, px, pz, face + (seed - 0.5) * 0.5, seed, 0.42);
      }
      else if (pick < 0.68) { if (free(px, pz, 0.5, 0.35, 0.45)) { put('table', px, pz, face, seed, 0.45); for (const s of [-1, 1]) { const cx = px + dx * s * 0.78, cz = pz + dz * s * 0.78; if (free(cx, cz, 0.28, 0.3, 0.3)) put('chair', cx, cz, yawOf(-dx * s, -dz * s) + (seed - 0.5) * 0.4, (seed * 7 + (s + 1) / 2) % 1, 0.28); } } }
      else if (pick < 0.88) { if (free(px, pz, 0.4, 0.3, 0.35)) put('trashBin', px, pz, face, seed, 0.38); }
      else if (free(px, pz, 0.3, 0.3, 0.35)) put('chair', px, pz, face, seed, 0.3);
    } });
  }
  return out;
}

export const chunkKeys = (ix: CityIndex): string[] => { const t = ix.data.terrain, keys: string[] = []; for (let x = Math.floor(t.x0 / 128); x <= Math.floor((t.x0 + (t.nx - 1) * t.step) / 128); x++) for (let z = Math.floor(t.z0 / 128); z <= Math.floor((t.z0 + (t.nz - 1) * t.step) / 128); z++) keys.push(x + '_' + z); return keys; };
/** Everything on the map. Takes some seconds, so the game asks a worker for it. */
export function planLayout(ix: CityIndex, keepOff: KeepOff = []): Layout {
  const city: Layout = { trees: [], props: [] }; for (const k of chunkKeys(ix)) { const c = cityThings(ix, k); city.trees.push(...c.trees); city.props.push(...c.props); }
  return { trees: city.trees, props: [...city.props, ...ownThings(ix, city, keepOff)] };
}
