/** Where trees, shrubs and drifts of leaves stand. Every chunk's list is worked out once and is the same whoever asks, so the ground can be littered under the trees of the next chunk too. */
import { seeded } from '../core/geo.ts';
import type { Rand } from '../core/geo.ts';
import { DRIVE, inside, SIDEWALK } from '../core/data.ts';
import type { CityIndex } from '../core/data.ts';
import { chunkOf } from '../../contracts/world.ts';
import type { RoadInfo } from '../../contracts/world.ts';
import { noise } from '../ground/noise.ts';
import { onSteps } from '../ground/markings.ts';
import { noTree } from '../../places/hospital_district/keepout.ts';
import { along, groundY, inPlaza, onCampus, pathDistance, slope, tilted, wallDistance } from './ground.ts';
import { beforeDoor, signalsAround } from './furniture.ts';
import type { TreeName } from './trees.ts';
import type { Placement } from './street.ts';

export interface Tree { name: TreeName; x: number; z: number; yaw: number; scale: number; seed: number; /** surveyed trees of the shopping street stand in a stone frame */ pit: boolean }
/** Streets with a row of trees and lamps on both sides. */
export const lined = (r: RoadInfo): boolean => ['trunk', 'primary', 'secondary', 'tertiary'].includes(r.kind) && !r.tunnel && !r.bridge;
/** Spacing of trees and lamps along such a street, metres. Every fourth place on each side is a lamp. */
export const ROW = 8;
export const isLampPlace = (k: number, side: number): boolean => k % 4 === (side > 0 ? 0 : 2);
/** A place in the row beside the kerb that is not taken by a junction, a house or a crossing. */
export const rowFree = (ix: CityIndex, x: number, z: number): boolean => ix.roadEdge(x, z) >= 0.5 && wallDistance(ix, x, z, 0.9) >= 0.9 && !ix.data.points.some((p) => p.kind !== 'tree' && Math.hypot(p.position.x - x, p.position.z - z) < 4);
/** True beside a crossing of this road, where people step onto it: x, z is on the middle line. */
export const atCrossing = (ix: CityIndex, x: number, z: number, dx: number, dz: number, half: number): boolean => ix.data.points.some((p) => { if (p.kind !== 'crossing') return false; const a = p.position.x - x, b = p.position.z - z; return Math.abs(a * dx + b * dz) < 2.9 && Math.abs(b * dx - a * dz) < half + 1.2; });
/** The first tree list of a street decides for its whole length, as when the city plants it. */
const rowTree = (r: RoadInfo): TreeName => (r.kind === 'primary' || r.kind === 'trunk' ? 'treeB' : seeded('row ' + (r.name ?? r.id)).pick(['treeB', 'treeC', 'treeB', 'treeA'] as const));

const WOODED = ['wood', 'forest', 'park', 'garden', 'grass', 'scrub'];
/** Pines keep to groves; the rest is mixed. */
function woodTree(x: number, z: number, r: Rand): TreeName { const grove = noise(x * 0.021 + 7, z * 0.021), u = r(); if (grove > 0.6) return u < 0.72 ? 'pine' : 'treeC'; return u < 0.24 ? 'treeA' : u < 0.52 ? 'treeB' : u < 0.94 ? 'treeC' : 'pine'; }

const LISTS = new WeakMap<CityIndex, Map<string, readonly Tree[]>>();
export function treesOf(ix: CityIndex, key: string): readonly Tree[] {
  let all = LISTS.get(ix); if (!all) LISTS.set(ix, all = new Map()); const old = all.get(key); if (old) return old;
  const out: Tree[] = [], here = (x: number, z: number): boolean => chunkOf(x, z) === key, [cx, cz] = key.split('_').map(Number), x0 = cx * 128, z0 = cz * 128, r = seeded('trees ' + key), signals = signalsAround(ix, cx, cz);
  const add = (name: TreeName, x: number, z: number, scale: number, seed: number, pit = false): void => { if (!ix.open(x, z) && !onSteps(ix, x, z, 0.4) && !signals.some((s) => Math.hypot(s.x - x, s.z - z) < 1.3) && !beforeDoor(ix, x, z, 0.3)) out.push({ name, x, z, yaw: r() * 6.28, scale, seed, pit }); }, room = (x: number, z: number, m: number): boolean => !out.some((t) => Math.abs(t.x - x) < m && Math.abs(t.z - z) < m && Math.hypot(t.x - x, t.z - z) < m);
  for (const road of ix.data.roads) {
    if (!lined(road) || !road.points.some((p) => p.x > x0 - 200 && p.x < x0 + 328 && p.z > z0 - 200 && p.z < z0 + 328)) continue; const name = rowTree(road), q = seeded('row trees ' + road.id + key);
    along(road.points, 0, ROW, (x, z, dx, dz, k) => { for (const e of [1, -1]) { const off = road.width / 2 + 0.75, px = x - dz * e * off, pz = z + dx * e * off; if (isLampPlace(k, e) || !here(px, pz) || !rowFree(ix, px, pz) || atCrossing(ix, x, z, dx, dz, road.width / 2)) continue; add(name, px, pz, (name === 'treeC' ? 0.78 : 0.9) * q.range(0.9, 1.14), q()); } });
  }
  for (const p of ix.data.points) if (p.kind === 'tree' && here(p.position.x, p.position.z)) add(woodTree(p.position.x, p.position.z, r), p.position.x, p.position.z, r.range(0.9, 1.2), r());
  for (const f of ix.data.shopFiles) for (const q of f.items) if (q.kind === 'tree' && here(q.x, q.z)) { const s = seeded('item tree ' + q.x + ' ' + q.z); add(q.height && q.height < 5.5 ? 'treeA' : 'treeBare', q.x, q.z, (q.height ?? 7) / (q.height && q.height < 5.5 ? 6.2 : 7), s(), true); }
  // Woods and parks: a jittered grid kept clear of roads, paths and houses.
  const areas = ix.areas.filter((a) => WOODED.includes(a.kind) && a.maxX > x0 && a.minX < x0 + 128 && a.maxZ > z0 && a.minZ < z0 + 128);
  if (areas.length) for (let i = 0; i < 18; i++) for (let k = 0; k < 18; k++) {
    const x = x0 + (i + r()) * 7.1, z = z0 + (k + r()) * 7.1, u = r(), a = areas.find((q) => inside(x, z, q.ring)); if (!here(x, z) || !a || u > (a.kind === 'wood' || a.kind === 'forest' ? 0.85 : a.kind === 'park' ? 0.32 : 0.14)) continue;
    if (ix.roadEdge(x, z) < 1.5 || pathDistance(ix, x, z) < 0.9 || wallDistance(ix, x, z, 3) < 3 || !room(x, z, 3.2)) continue; add(woodTree(x, z, r), x, z, r.range(0.8, 1.35), r());
  }
  // Campus paths run between trees even where the map only knows the path.
  for (const road of ix.data.roads) {
    if (road.kind === 'steps' || road.kind === 'crossing' || road.tunnel || road.bridge || lined(road) || !road.points.some((p) => p.x > x0 - 60 && p.x < x0 + 188 && p.z > z0 - 60 && p.z < z0 + 188)) continue; const q = seeded('path trees ' + road.id), name = q.pick(['treeA', 'treeB', 'treeC', 'treeC'] as const), drive = DRIVE.has(road.kind);
    along(road.points, 4 + q() * 5, 10.5, (x, z, dx, dz, k) => { const e = k % 2 ? 1 : -1, off = road.width / 2 + (drive ? 2.1 : 1.7), px = x - dz * e * off, pz = z + dx * e * off, keep = q() < 0.62, scale = q.range(0.8, 1.1), seed = q(); if (!keep || !here(px, pz) || !onCampus(ix, px, pz)) return; const [gx, gz] = slope(ix, px, pz); if (Math.hypot(gx, gz) > 0.4 || ix.roadEdge(px, pz) < 1.4 || pathDistance(ix, px, pz) < 0.8 || wallDistance(ix, px, pz, 6.5) < 6.5 || !room(px, pz, 5) || blockedArea(ix, px, pz)) return; add(name, px, pz, scale, seed); });
  }
  const free = out.filter((t) => !noTree(t.x, t.z)); all.set(key, free); return free;
}
const BARE = new Set(['fountain', 'water', 'pitch', 'sand', 'parking', 'parking_space', 'fuel', 'track', 'bleachers', 'fitness_station']);
/** Water, sports grounds and car parks. */
export const blockedArea = (ix: CityIndex, x: number, z: number): boolean => ix.areas.some((a) => BARE.has(a.kind) && x > a.minX - 1 && x < a.maxX + 1 && z > a.minZ - 1 && z < a.maxZ + 1 && inside(x, z, a.ring));
/** Trees of a chunk and its neighbours. */
export const treesAround = (ix: CityIndex, cx: number, cz: number): Tree[] => { const out: Tree[] = []; for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) out.push(...treesOf(ix, (cx + i) + '_' + (cz + k))); return out; };

/** Fast answer to "which trees are near": squares of eight metres. */
export class Grove {
  private readonly squares = new Map<number, Tree[]>();
  constructor(trees: readonly Tree[]) { for (const t of trees) { const k = Grove.key(t.x, t.z), l = this.squares.get(k); if (l) l.push(t); else this.squares.set(k, [t]); } }
  private static key(x: number, z: number): number { return Math.floor(x / 8) * 65536 + Math.floor(z / 8); }
  near(x: number, z: number, f: (t: Tree, d: number) => void): void { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const t of this.squares.get(Grove.key(x + i * 8, z + k * 8)) ?? []) { const d = Math.hypot(t.x - x, t.z - z); if (d < 8) f(t, d); } }
  /** 0..1, how thickly leaves lie and their colour on the scale of fallenSeed. Pines drop none that show. */
  litter(x: number, z: number): { cover: number; hue: number } { let v = 0, h = 0; this.near(x, z, (t, d) => { if (t.name === 'pine') return; const w = Math.max(0, 1 - d / (5.2 * t.scale)) * 0.9; v += w; h += w * fallenSeed(t); }); return { cover: Math.min(1, v), hue: v ? h / v : 0.3 }; }
}
/** Where on the scale from ginkgo gold to maple red the leaves of a tree lie, see leafColour. */
const fallenSeed = (t: Tree): number => (t.name === 'treeB' ? 0.02 + t.seed * 0.17 : t.name === 'treeA' ? 0.68 + t.seed * 0.14 : 0.2 + t.seed * 0.42);
/** Leaves gathered under trees, along kerbs and at the edges of paths. */
export function driftsOf(ix: CityIndex, key: string): Placement[] {
  const out: Placement[] = [], [cx, cz] = key.split('_').map(Number), grove = new Grove(treesAround(ix, cx, cz)), r = seeded('drifts ' + key), here = (x: number, z: number): boolean => chunkOf(x, z) === key;
  const put = (x: number, z: number, yaw: number, scale: number, seed: number): void => { if (ix.open(x, z) || ix.buildingAt(x, z) || onSteps(ix, x, z, 0.3)) return; const [gx, gz] = slope(ix, x, z); out.push([x, groundY(ix, x, z), z, tilted(yaw, gx, gz), scale, seed]); };
  for (const t of treesOf(ix, key)) if (t.name !== 'pine') for (let i = 0; i < 4; i++) { const a = r() * 6.28, d = 0.5 + Math.sqrt(r()) * 2.9 * t.scale, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (ix.roadEdge(x, z) > 0.45) put(x, z, r() * 6.28, r.range(0.7, 1.25), fallenSeed(t)); }
  for (const road of ix.data.roads) {
    if (road.kind === 'steps' || road.kind === 'crossing' || road.tunnel || road.bridge || !road.points.some((p) => p.x > cx * 128 - 200 && p.x < cx * 128 + 328 && p.z > cz * 128 - 200 && p.z < cz * 128 + 328)) continue;
    const drive = DRIVE.has(road.kind), kerb = drive && (SIDEWALK[road.kind] ?? 0) > 0, q = seeded('drift ' + road.id);
    along(road.points, q() * 2, 2.3, (x, z, dx, dz) => { for (const e of [1, -1]) {
      // The wind sweeps them against the kerb on the roadway, and to the rim of paths.
      const u = q(), v = q(), scale = q.range(0.75, 1.3), off = road.width / 2 + (kerb ? (v < 0.6 ? -0.36 : 0.55) : drive ? 0.3 : v < 0.5 ? -0.3 : 0.35), px = x - dz * e * off, pz = z + dx * e * off; if (!here(px, pz)) continue;
      let best = 99, tree: Tree | null = null; grove.near(px, pz, (t, d) => { if (t.name !== 'pine' && d < best) { best = d; tree = t; } }); if (!tree || u > 0.95 - best * 0.07 || noise(px * 0.23, pz * 0.23) < 0.36 || drive && ix.roadEdge(px, pz) < -0.7) continue; put(px, pz, Math.atan2(-dz, dx) + (v - 0.5) * 0.3, scale, fallenSeed(tree));
    } });
  }
  return out;
}
/** Low bushes along wooded paths and at the feet of trees. */
export function shrubsOf(ix: CityIndex, key: string): Placement[] {
  const out: Placement[] = [], [cx, cz] = key.split('_').map(Number), r = seeded('shrubs ' + key), areas = ix.areas.filter((a) => WOODED.includes(a.kind) && a.maxX > cx * 128 && a.minX < cx * 128 + 128 && a.maxZ > cz * 128 && a.minZ < cz * 128 + 128); if (!areas.length) return out;
  const grove = new Grove(treesAround(ix, cx, cz)); for (let i = 0; i < 26; i++) for (let k = 0; k < 26; k++) {
    const x = cx * 128 + (i + r()) * 4.92, z = cz * 128 + (k + r()) * 4.92, u = r(), seed = r(), n = 2 + Math.floor(r() * 4), turn = r() * 6.28; if (u > 0.5 || noise(x * 0.07 + 31, z * 0.07) < 0.56 || chunkOf(x, z) !== key || !areas.some((a) => inside(x, z, a.ring)) || blockedArea(ix, x, z)) continue;
    const wood = areas.some((a) => (a.kind === 'wood' || a.kind === 'forest' || a.kind === 'scrub') && inside(x, z, a.ring)), under = (a: number, c: number): boolean => { let near = false; grove.near(a, c, (_, q) => { near ||= q < 2.6; }); return near; };
    for (let m = 0; m < n; m++) { const px = x + Math.cos(turn) * (m - n / 2) * 0.72, pz = z + Math.sin(turn) * (m - n / 2) * 0.72, d = pathDistance(ix, px, pz); if (ix.open(px, pz) || d > 3.2 && !wood && !under(px, pz) || inPlaza(px, pz) || d < 0.75 || ix.roadEdge(px, pz) < 1 || wallDistance(ix, px, pz, 5) < 5 || onSteps(ix, px, pz, 0.7) || beforeDoor(ix, px, pz, 0.4)) continue; out.push([px, ix.height(px, pz) - 0.05, pz, (seed * 9 + m) % 6.28, 0.75 + ((seed * 7 + m * 0.37) % 1) * 0.5, (seed + m * 0.04) % 1]); }
  }
  return out;
}
