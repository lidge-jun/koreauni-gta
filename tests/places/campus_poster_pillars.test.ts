/**
 * GameModule 'campus_poster_pillars': places on the real map, the seat on the slope, the posters, the look in its budget, light after dark,
 * culling and clean-up. Needs public/data/world.json and public/data/nav.bin. The collision meshes of the landmarks are looked at where
 * public/assets is there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, Texture } from 'three/webgpu';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround as buildCityGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, doorways, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { CROSSWALK_SITES, lengthOf, STRIP_WIDTH_M } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { HOUSES as BEOPHU_HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as mainGate } from '../../src/places/campus/generated/main_gate.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES, HALF_D_M as BOARD_D, HALF_W_M as BOARD_W } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES, HALF_D_M as STAGE_D, HALF_W_M as STAGE_W } from '../../src/places/campus_busking/sites.ts';
import { HALF_D_M as CAT_D, HALF_W_M as CAT_W, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES, PLINTH_HALF_M } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES, HALF_D_M as FAIR_D, HALF_W_M as FAIR_W } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { HALF_D_M as PANEL_D, HALF_W_M as PANEL_W, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { HALF_D_M as ARCH_D, HALF_W_M as ARCH_W, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import {
  BASE_R_M, CULL_DISTANCE_M, LIGHTS_FULL_AT, LIGHTS_ON_AT, MAX_DRAW_CALLS, MAX_FOOT_GAP_M, MAX_RELIEF_M, MIN_BOARD_CLEARANCE_M, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_HOLE_CLEARANCE_M,
  MIN_MISSION_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M,
  MIN_WATER_CLEARANCE_M, MODULE_NAME, PILLAR_COUNT, PILLAR_SITES, lightStrength, pointOf,
} from '../../src/places/campus_poster_pillars/sites.ts';
import type { PosterPillarSite } from '../../src/places/campus_poster_pillars/sites.ts';
import {
  ATLAS_H, ATLAS_W, COURSE_M, CROWN, CROWN_PART, CROWN_WORDS, EAVES, FRIEZE, FRIEZE_PART, HEIGHT_M, HUG_M, POOL_REACH_M, POSTER, POSTERS, POSTER_COLS, POSTER_H, POSTER_ROWS, POSTER_W, PosterPillarsSystem, SHAFT_R_M, SKIRT_M,
  createCampusPosterPillars, createModule, createPosterAtlas, fontsArrived, groundShift, partOf, spillAt,
} from '../../src/places/campus_poster_pillars/index.ts';
import type { CampusPosterPillarsModule, Canvas2D } from '../../src/places/campus_poster_pillars/index.ts';
import { HALF_D_M as VIEW_D, HALF_W_M as VIEW_W, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { PROP_SITES as SPORTS_PROPS } from '../../src/places/campus_sports_craft/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { CARPET_SITES } from '../../src/places/campus_autumn_carpet/sites.ts';
import { BASE_RADIUS_M as POLE_R, FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { PROP_SITES as HERO_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
interface Spot { readonly x: number; readonly z: number }
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

// ---- geometry of the map, written out here so that the module does not check itself

const inRing = (x: number, z: number, ring: Ring): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
    if (az! > z !== bz! > z && x < ((bx! - ax!) * (z - az!)) / (bz! - az!) + ax!) inside = !inside;
  }
  return inside;
};
const segmentDistance = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
};
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number => (inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity));
const closeTo = (s: Spot, ring: Ring, m: number): boolean => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x!); x1 = Math.max(x1, x!); z0 = Math.min(z0, z!); z1 = Math.max(z1, z!); }
  return s.x > x0 - m && s.x < x1 + m && s.z > z0 - m && s.z < z1 + m;
};
/** From the edge of the round base. Zero or less where it touches. */
const toRings = (s: Spot, rings: Iterable<Ring>, reach = 20): number => { let d = Infinity; for (const r of rings) if (closeTo(s, r, reach)) d = Math.min(d, ringDistance(s.x, s.z, r) - BASE_R_M); return d; };
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const toWays = (s: Spot, ways: readonly Way[]): number => { let d = Infinity; for (const w of ways) d = Math.min(d, segmentDistance(s.x, s.z, w.a, w.b) - w.half - BASE_R_M); return d; };
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps')), CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing')), WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind)).map((a) => a.ring);
const navWays = (flag: number, wide: boolean): Way[] => {
  const { nav } = world, out: Way[] = [], node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & flag) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: wide ? nav.edgesF[e * 8 + 3]! : 0 });
  return out;
};
/** Lines of nav.bin on which people walk, and carriageways by the map and by nav.bin. */
const WALKS = navWays(NavEdgeFlag.Walk, false), DRIVE = [...waysOf(file.roads.filter((r) => r.drive && !r.tunnel)), ...navWays(NavEdgeFlag.Drive, true)];

/** Points of the round base: the middle and rings of 32 points, the last one along its edge. */
const plan = (s: Spot, reach = BASE_R_M, rings = 4): P2[] => [[s.x, s.z], ...Array.from({ length: rings * 32 }, (_, i): P2 => { const r = (reach * (Math.floor(i / 32) + 1)) / rings, a = (i % 32) * (Math.PI / 16); return [s.x + r * Math.sin(a), s.z + r * Math.cos(a)]; })];

type Corner = readonly [number, number, number];
interface Facet { readonly t: readonly [Corner, Corner, Corner]; readonly material: string }
const CHUNKS = new Map<string, Map<string, Facet[]>>();
/** The mesh that the city generator really lays there, square by square. */
function facetsAt(x: number, z: number): readonly Facet[] {
  const [cx, cz] = [Math.floor(x / 128), Math.floor(z / 128)], key = cx + '_' + cz;
  let squares = CHUNKS.get(key);
  if (!squares) {
    CHUNKS.set(key, (squares = new Map()));
    const b = new Builder(chunkOrigin(ix, cx, cz), true);
    buildCityGround(ix, cx, cz, b, { ...NEAR, edging: true }, { vertices: [], indices: [] });
    buildMarkings(ix, key, b);
    const g = b.finish(false), [ox, oy, oz] = g.origin;
    for (const p of g.parts) for (let i = 0; i < p.index.length; i += 3) {
      const corner = (k: number): Corner => { const j = p.index[i + k]! * 3; return [p.position[j]! + ox, p.position[j + 1]! + oy, p.position[j + 2]! + oz]; };
      const t = [corner(0), corner(1), corner(2)] as const, xs = t.map((q) => q[0]), zs = t.map((q) => q[2]);
      for (let u = Math.floor(Math.min(...xs)); u <= Math.floor(Math.max(...xs)); u++) for (let v = Math.floor(Math.min(...zs)); v <= Math.floor(Math.max(...zs)); v++) {
        const list = squares.get(u + ',' + v);
        if (list) list.push({ t, material: p.material }); else squares.set(u + ',' + v, [{ t, material: p.material }]);
      }
    }
  }
  return squares.get(Math.floor(x) + ',' + Math.floor(z)) ?? [];
}
/** Topmost drawn ground at a point. */
function drawnAt(x: number, z: number): { y: number; material: string } | null {
  let best: { y: number; material: string } | null = null;
  for (const { t: [a, b, c], material } of facetsAt(x, z)) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, w = 1 - u - v;
    if (Math.min(u, v, w) < -1e-6) continue;
    const y = a[1] * u + b[1] * v + c[1] * w;
    if (!best || y > best.y) best = { y, material };
  }
  return best;
}
const relief = (s: Spot): number => { const y = plan(s).map(([x, z]) => drawnAt(x, z)?.y ?? Number.NaN); return Math.max(...y) - Math.min(...y); };

/** Distance to the nearest entrance of a building of the city. Zero on the ground before it that has to stay free. */
function doorDistance(s: Spot): number {
  let least = Infinity;
  for (const f of ix.footprints.in(s.x - 16, s.z - 16, s.x + 16, s.z + 16)) for (const d of doorways(ix, f)) {
    const dx = s.x - d.f.x, dz = s.z - d.f.z, u = dx * d.f.rx + dz * d.f.rz, w = dx * d.f.nx + dz * d.f.nz, aside = Math.max(0, d.u0 - u, u - d.u1);
    least = Math.min(least, w > -1 && Math.hypot(aside, Math.max(0, w - d.out)) <= BASE_R_M ? 0 : Math.hypot(aside, w) - BASE_R_M);
  }
  return least;
}

const BAD_GROUND: ReadonlySet<string> = new Set(['water', 'indoor', 'stairs', 'ice', 'asphalt']);
const TAKEN = file.areas.filter((a) => ['pitch', 'track', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground'].includes(a.kind)).map((a) => a.ring);
const HOLES = file.holes.map((h) => h.ring), WALLS = file.buildings.map((b) => b.ring);
/** Everything on the map that a pillar at this spot would be in the way of. Empty for a good spot. */
function problems(s: Spot): string[] {
  const out: string[] = [], body = plan(s);
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || ix.buildingAt(x, z) !== null) || toRings(s, WALLS) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (doorDistance(s) < MIN_DOOR_CLEARANCE_M) out.push('before a door');
  if (toWays(s, DRIVE) < MIN_ROAD_CLEARANCE_M || ix.roadEdge(s.x, s.z) - BASE_R_M < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (toWays(s, CROSSINGS) < MIN_CROSSING_CLEARANCE_M) out.push('at a crossing');
  if (toWays(s, STEPS) < MIN_STAIR_CLEARANCE_M || onSteps(ix, s.x, s.z, BASE_R_M + MIN_STAIR_CLEARANCE_M) || plan(s, BASE_R_M + MIN_STAIR_CLEARANCE_M).some(([x, z]) => world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (body.some(([x, z]) => ix.open(x, z)) || toRings(s, HOLES) < MIN_HOLE_CLEARANCE_M) out.push('at an opening');
  if (toRings(s, WET) < MIN_WATER_CLEARANCE_M) out.push('at water');
  if (toWays(s, WALKS) < MIN_WALK_LINE_CLEARANCE_M) out.push('on a walking line');
  if (toRings(s, TAKEN) <= 0) out.push('on a pitch, a building site or in a parking bay');
  if (body.some(([x, z]) => BAD_GROUND.has(world.ground(x, z)?.surface ?? 'water'))) out.push('on bad ground');
  if (!(relief(s) <= MAX_RELIEF_M)) out.push('on a slope');
  return out;
}

// ---- everything that stands around

/** A point that belongs to something else, and the gap that a base keeps from it. */
interface Thing { readonly what: string; readonly x: number; readonly z: number; readonly gap: number }
interface Near { readonly what: string; readonly d: number }
/** Points in squares of four metres. Only what lies near one of the watched discs is kept. */
class Field {
  readonly #squares = new Map<string, Map<string, Thing>>();
  readonly #watched: readonly (readonly [x: number, z: number, reach: number])[];
  /** How many points each source has brought near a watched disc. */
  readonly met = new Map<string, number>();
  constructor(watched: readonly (readonly [number, number, number])[]) { this.#watched = watched; }
  watches(x0: number, x1: number, z0: number, z1: number): boolean { return this.#watched.some(([x, z, r]) => x0 < x + r && x1 > x - r && z0 < z + r && z1 > z - r); }
  add(what: string, x: number, z: number, gap: number): void {
    if (!this.watches(x, x, z, z)) return;
    const source = what.split(' ')[0]!, key = Math.floor(x / 4) + ',' + Math.floor(z / 4);
    this.met.set(source, (this.met.get(source) ?? 0) + 1);
    let square = this.#squares.get(key);
    if (!square) this.#squares.set(key, (square = new Map()));
    // Points within the same five centimetres count once.
    square.set(what + Math.round(x * 20) + ',' + Math.round(z * 20), { what, x, z, gap });
  }
  box(what: string, q: { readonly x: number; readonly z: number; readonly yaw: number }, halfW: number, halfD: number, gap: number): void {
    const nu = Math.max(1, Math.ceil(halfW / 0.08)), nv = Math.max(1, Math.ceil(halfD / 0.08));
    for (let i = -nu; i <= nu; i++) for (let k = -nv; k <= nv; k++) this.add(what, ...pointOf(q, (halfW * i) / nu, (halfD * k) / nv), gap);
  }
  /** Samples a triangle and keeps the points for which the height above the terrain says so. */
  triangle(what: string, [a, b, c]: readonly [Vector3, Vector3, Vector3], gap: number, keep: (over: number) => boolean): void {
    if (!this.watches(Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z))) return;
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.15));
    for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
      const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n;
      if (this.watches(x, x, z, z) && keep((a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z))) this.add(what, x, z, gap);
    }
  }
  #around(s: Spot, reach: number, f: (q: Thing, d: number) => void): void {
    for (let i = Math.floor((s.x - reach) / 4); i <= Math.floor((s.x + reach) / 4); i++) for (let k = Math.floor((s.z - reach) / 4); k <= Math.floor((s.z + reach) / 4); k++)
      for (const q of this.#squares.get(i + ',' + k)?.values() ?? []) f(q, Math.hypot(q.x - s.x, q.z - s.z) - BASE_R_M);
  }
  /** What comes closer to this base than it may. */
  against(s: Spot): string[] {
    const least = new Map<string, number>();
    this.#around(s, MIN_BOARD_CLEARANCE_M + BASE_R_M, (q, d) => { if (d < q.gap) least.set(q.what, Math.min(d, least.get(q.what) ?? Infinity)); });
    return [...least].map(([what, d]) => what + ' at ' + d.toFixed(2) + ' m');
  }
  nearest(s: Spot, which: RegExp, reach = 16): Near {
    let best: Near = { what: 'nothing', d: Infinity };
    this.#around(s, reach, (q, d) => { if (d < best.d && which.test(q.what)) best = { what: q.what, d }; });
    return best;
  }
}

/** Trees, shrubs, beds, lamps, poles, benches, bins and stops of the generated city. */
function addCity(f: Field, discs: readonly (readonly [number, number, number])[]): void {
  const gap = MIN_PROP_CLEARANCE_M, keys = new Set<string>();
  for (const [x, z, r] of discs) for (let a = -r - 14; a <= r + 14; a += 14) for (let b = -r - 14; b <= r + 14; b += 14) keys.add(chunkOf(x + a, z + b));
  for (const key of keys) {
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) f.add('city tree', t.x, t.z, gap);
    for (const p of props) f.add('city ' + p.kind, p.x, p.z, gap);
    for (const p of furnitureOf(ix, key)) f.box('city ' + p.kind, p, EXTENT[p.kind][0], EXTENT[p.kind][1], gap);
    for (const q of shrubsOf(ix, key)) f.add('city shrub', q[0], q[2], gap);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.2) for (const w of [BED_GAP, BED_GAP + BED_DEPTH / 2, BED_GAP + BED_DEPTH]) f.add('city bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, gap);
  }
  for (const p of campusLamps(ix)) f.add('city lamp', p.x, p.z, gap);
  for (const p of world.points) if (p.kind !== 'crossing') f.add('city ' + p.kind, p.position.x, p.position.z, gap);
}

/** Placements that the neighbouring modules publish. Models from files are only known this way. */
function addNeighbours(f: Field): void {
  const near = MIN_NEIGHBOUR_CLEARANCE_M, each = <T extends { readonly id: string; readonly x: number; readonly z: number; readonly yaw: number }>(module: string, list: readonly T[], half: (q: T) => readonly [number, number], gap = near): void => {
    assert.ok(list.length > 0, module);
    for (const q of list) f.box(module + ' ' + q.id, q, ...half(q), gap);
  };
  each('campus_boards', BOARD_SITES, () => [BOARD_W, BOARD_D], MIN_BOARD_CLEARANCE_M);
  each('campus_photo_frames', PHOTO_FRAME_SITES, () => [ARCH_W, ARCH_D]);
  each('campus_monuments', allCampusMonumentSites(), (q) => [q.halfW, q.halfD]);
  each('campus_history_walk', HISTORY_SITES, () => [PANEL_W, PANEL_D]);
  each('campus_viewpoints', VIEW_SITES, () => [VIEW_W, VIEW_D]);
  each('campus_clocks', CLOCK_SITES, () => [PLINTH_HALF_M, PLINTH_HALF_M]);
  each('campus_club_fair', BOOTH_SITES, () => [FAIR_W, FAIR_D]);
  each('campus_cat_shelters', CAT_SITES, () => [CAT_W, CAT_D]);
  each('campus_busking', BUSKING_SITES, () => [STAGE_W, STAGE_D]);
  each('campus_bike_stations', BIKE_STATIONS, () => [STATION_W, STATION_D]);
  each('ku_signature_props', KU_SITES, (q) => [KU_PROPS[q.kind].width / 2, KU_PROPS[q.kind].depth / 2]);
  each('anam_v4_props_b2', V4_SITES, (q) => [V4_PROPS[q.kind].width / 2, V4_PROPS[q.kind].depth / 2]);
  each('ku_hero_props', HERO_SITES, (q) => [HERO_PROPS[q.kind].width / 2, HERO_PROPS[q.kind].depth / 2]);
  each('ku_plaza_props_b4', PLAZA_SITES, (q) => [PLAZA_PROPS[q.kind].width / 2, PLAZA_PROPS[q.kind].depth / 2]);
  each('ku_ceremonial_flags', FLAG_SITES, () => [Math.max(...POLES.map((p) => Math.abs(p.u))) + POLE_R, POLE_R]);
  each('anam_parked_fleet', FLEET_SITES, (q) => [VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2]);
  each('anam_food_stalls', STALL_SITES, (q) => [q.halfW, q.halfD]);
  each('anam_smart_crosswalks', CROSSWALK_SITES.flatMap((q) => q.strips.map(([x, z], i) => ({ id: q.id + i, x, z, yaw: q.yaw, cells: q.cells }))), (q) => [lengthOf(q.cells) / 2, STRIP_WIDTH_M]);
  // Leaves lie flat, but no pillar stands on them.
  for (const q of CARPET_SITES) for (const [x, z] of q.patches) f.add('campus_autumn_carpet ' + q.id, x, z, 0.5);
  for (const q of SPORTS_PROPS) f.add('campus_sports_craft ' + q.id, q.x, q.z, near);
  for (const q of STANDS) f.add('tripo_heroes ' + q.id, q.x, q.z, q.fixedY === null && q.base === 'plinth' ? near + 3.2 : near);
  for (const q of UMBRELLA_STAND_SITES) f.add('weather_life ' + q.id, q.x, q.z, near);
}

/** Every spot that answers E, or at which somebody waits, runs, plays or is met. */
interface Named { readonly id: string; readonly at: P2 }
const named = (list: readonly { readonly id?: string; readonly title?: string; readonly at: readonly number[] }[]): Named[] => list.map((q) => ({ id: q.id ?? q.title ?? '', at: [q.at[0]!, q.at.at(-1)!] }));
const placed = (group: string, list: readonly { readonly id: string; readonly x: number; readonly z: number }[]): Named[] => list.map((q) => ({ id: group + '.' + q.id, at: [q.x, q.z] }));
const SPOTS: readonly Named[] = [
  ...named(allInteractionPoints()), ...named([...JOB_SPOTS, ...PRESS_SITES]), ...named(SPORT_SPOTS), ...named(TIGER_BADGES), ...named(STOPS), ...named(QUIZ_SPOTS), ...named(TIGER_SITES), ...named([...PICKUP_HUBS, ...DROP_SPOTS]), ...named(ANAM_12_LANDMARKS),
  ...COURSES.map((q) => ({ id: q.id, at: q.start })), ...COURSES.flatMap((q) => q.checkpoints.map((p) => ({ id: p.name, at: p.at }))), ...named(allHabitatSpots()),
  ...placed('stall', STALL_SITES), ...placed('board', BOARD_SITES), ...placed('booth', BOOTH_SITES), ...placed('panel', HISTORY_SITES), ...placed('stage', BUSKING_SITES), ...placed('view', VIEW_SITES), ...placed('cats', CAT_SITES), ...placed('bikes', BIKE_STATIONS), ...placed('clock', CLOCK_SITES), ...placed('lost', LOST_ITEMS),
  ...TAXI_STOPS.flatMap((q) => [{ id: 'taxi.' + q.id, at: q.at }, { id: 'taxi sign.' + q.id, at: q.sign }]),
  { id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }, { id: 'cheer spot', at: CHEER_SPOT },
];
/** Points of the missions, events and activities in public/content. */
function contentPoints(): Named[] {
  const out: Named[] = [], num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((n) => { const u = new URL(n, dir); return statSync(u).isDirectory() ? walk(new URL(n + '/', dir)) : n.endsWith('.json') ? [u] : []; });
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) out.push({ id, at: [q.x, q.z] });
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) out.push({ id, at: [o[0] as number, o[o.length - 1] as number] });
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  return out;
}
function addSpots(f: Field): void {
  for (const q of SPOTS) f.add('spot ' + q.id, ...q.at, MIN_SPOT_CLEARANCE_M);
  for (const d of DOG_SPECS) for (const p of [d.home, ...d.patrol]) f.add('dog ' + d.id, p[0]!, p[1]!, MIN_PROP_CLEARANCE_M);
  for (const q of contentPoints()) f.add('content ' + q.id, ...q.at, MIN_MISSION_CLEARANCE_M);
  // Half of a bus, and 1.5 m of air.
  for (const r of buildTransitRoutes(world)) for (const p of r.points) f.add('bus ' + r.spec.id, p.x, p.z, 1.25 + MIN_ROAD_CLEARANCE_M);
}

/** Buildings and grounds of the landmark modules, as their builds describe them. */
interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ceilingY: number; ring: number[][] }[] }
const LANDMARKS = new Map<string, Landmark>();
{
  const places = new URL('src/places/', ROOT), dig = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Landmark>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') LANDMARKS.set(String(q.id), q as Landmark); else for (const v of Object.values(o)) dig(v, depth + 1);
  };
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (existsSync(dir)) for (const n of readdirSync(dir)) if (n.endsWith('.ts') && readFileSync(new URL(n, dir), 'utf8').includes('origin')) dig({ ...(await import(new URL(n, dir).href) as object) }, 0);
  }
}
const frameOf = (l: Landmark): { x: number; z: number; yaw: number } => ({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw });
/** Outdoor floors of the landmarks. They lie on another height than the terrain, and people walk on them. Rooms below the ground are in nobody's way. */
const FLOORS = [...LANDMARKS.values()].flatMap((l) => (l.floors ?? []).map((q) => ({ id: l.id + '.' + q.id, top: l.origin[1]! + q.ceilingY, ring: q.ring.map(([x, z]) => pointOf(frameOf(l), x!, z!)) as Ring })));
/** The models of the campus bring paving, trees and walls of their own, which world.ground() knows nothing about. Their footprint covers all of it. */
const MODELS = [centralPlaza, mainGate, mainHall];
function inModels(s: Spot): string[] {
  const out = MODELS.filter((l) => {
    const [x0, x1, z0, z1] = l.footprint as unknown as [number, number, number, number], dx = s.x - l.origin[0]!, dz = s.z - l.origin[2]!, sin = Math.sin(l.yaw), cos = Math.cos(l.yaw), u = dx * cos - dz * sin, v = dx * sin + dz * cos;
    return Math.hypot(Math.max(0, x0 - u, u - x1), Math.max(0, z0 - v, v - z1)) - BASE_R_M < MIN_PROP_CLEARANCE_M;
  }).map((l) => l.id as string);
  for (const q of FLOORS) if (q.top > world.terrainHeight(s.x, s.z) - 1 && toRings(s, [q.ring]) <= 0) out.push(q.id);
  return out;
}
function addDoors(f: Field): number {
  let doors = 0;
  for (const l of LANDMARKS.values()) for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; f.add('door ' + l.id + '.' + a.id, ...pointOf(frameOf(l), a.position[0]!, a.position[2]!), MIN_DOOR_CLEARANCE_M); }
  return doors;
}

/** Collision meshes of the landmarks: <id>/collision.bin, <id>.collision.bin or <id>_collision.bin. Returns how many files were read. */
function addCollision(f: Field, dir: URL): number {
  if (!existsSync(dir)) return 0;
  const find = (d: URL): URL[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(new URL(e.name + '/', d)) : /collision\.bin$/.test(e.name) ? [new URL(e.name, d)] : []));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  let files = 0;
  for (const u of find(dir)) {
    const [folder, name] = u.pathname.split('/').slice(-2) as [string, string], id = name === 'collision.bin' ? folder : name.replace(/[._]collision\.bin$/, '');
    const hero = STANDS.find((q) => q.id === id), house = BEOPHU_HOUSES.find((q) => q.id === 'beophu_' + id), l = LANDMARKS.get(id) ?? (id === 'media_hall' ? [...LANDMARKS.values()].find((q) => q.origin[0] === -268 && q.origin[2] === 170) : undefined);
    const at = l ? { ...frameOf(l), y: l.origin[1]! } : house ? { x: house.origin[0]!, y: house.origin[1]!, z: house.origin[2]!, yaw: 0 } : hero ? { x: hero.x, y: world.ground(hero.x, hero.z)!.y + hero.lift, z: hero.z, yaw: hero.turn } : null;
    assert.ok(at, 'nobody knows where ' + u.pathname + ' stands');
    const b = readFileSync(u), bytes = b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b, raw = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, [nv, nf] = new Uint32Array(raw, 0, 2) as unknown as [number, number];
    assert.equal(raw.byteLength, 8 + nv * 12 + nf * 12, u.pathname);
    const point = new Float32Array(raw, 8, nv * 3), index = new Uint32Array(raw, 8 + nv * 12, nf * 3), turn = new Matrix4().makeRotationY(at.yaw).setPosition(at.x, at.y, at.z);
    for (let i = 0; i < index.length; i += 3) {
      corners.forEach((v, j) => v.fromArray(point, index[i + j]! * 3).applyMatrix4(turn));
      // Rooms below the lawn and roofs above it are in nobody's way.
      f.triangle('collision ' + id, corners, MIN_PROP_CLEARANCE_M, (over) => over > 0.06 && over < 3.1);
    }
    files++;
  }
  return files;
}

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly touched: Set<string> }
/** touched: the ports that a module has asked for anything. */
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), touched = new Set<string>();
  camera.position.set(-70, 20, 20);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const quiet = new Proxy({}, { get: () => () => () => undefined });
  const rest: Record<string, unknown> = {
    physics: new Proxy({}, { get: () => () => 1 }), events: quiet, input: quiet, places: quiet, save: { read: () => ({ status: 'empty' }), write() {}, clear() {} },
    assets: { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} },
    entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5,
  };
  const services = new Proxy({ world, scene, camera, environment, ...rest }, { get(o, k: string) { if (k in rest) touched.add(k); return (o as Record<string, unknown>)[k]; } }) as unknown as Services;
  return { services, scene, camera, environment, touched };
}

/** Modules that need the files of their models, a page or a build by Vite. Their places are in addNeighbours(), addDoors(), inModels() and addCollision(). */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);
/** Starts every other module of the game and keeps what it draws between the ground and the finial of a pillar. Returns the modules that drew something. */
async function addDrawn(f: Field): Promise<Set<string>> {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), drew = new Set<string>();
  for (const name of names) {
    const v = view();
    // Culling must not hide anything from this test.
    v.camera.position.set(Number.NaN, 20, Number.NaN);
    v.environment.night = 1;
    let mod: GameModule;
    try {
      const { createModule: create } = await import(new URL('src/' + name + '/module.ts', ROOT).href) as { createModule: ModuleFactory };
      mod = create(v.services);
      await mod.init();
    } catch (e) {
      assert.ok(NOT_HERE.has(name), name + ' does not start: ' + String(e));
      continue;
    }
    v.scene.updateMatrixWorld(true);
    v.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!at) return;
      drew.add(name);
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((c, j) => c.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          // Garlands and halos of lamps hang above, paint and puddles lie on the ground.
          f.triangle('drawn ' + name.split('/')[1]! + ' ' + o.name, corners, MIN_NEIGHBOUR_CLEARANCE_M, (over) => over >= 0.05 && over <= 3.1);
        }
      }
    });
    mod.dispose();
  }
  return drew;
}

// ---- places

const watched = PILLAR_SITES.map((s) => [s.x, s.z, 16] as const);
/** Ground onto which the mutants of test 7 are moved, by what has to notice them. */
const MUTANTS: readonly (readonly [what: RegExp, x: number, z: number])[] = [
  [/^campus_boards /, BOARD_SITES[0]!.x + 11, BOARD_SITES[0]!.z], [/^campus_photo_frames /, PHOTO_FRAME_SITES[2]!.x, PHOTO_FRAME_SITES[2]!.z], [/^campus_monuments /, allCampusMonumentSites()[0]!.x, allCampusMonumentSites()[0]!.z],
  [/^campus_history_walk /, HISTORY_SITES[3]!.x, HISTORY_SITES[3]!.z], [/^campus_viewpoints /, VIEW_SITES[3]!.x, VIEW_SITES[3]!.z], [/^campus_clocks /, CLOCK_SITES[2]!.x, CLOCK_SITES[2]!.z], [/^campus_club_fair /, BOOTH_SITES[1]!.x, BOOTH_SITES[1]!.z],
  [/^campus_cat_shelters /, CAT_SITES[3]!.x, CAT_SITES[3]!.z], [/^campus_busking /, BUSKING_SITES[0]!.x, BUSKING_SITES[0]!.z], [/^campus_bike_stations /, BIKE_STATIONS[3]!.x, BIKE_STATIONS[3]!.z], [/^ku_signature_props /, KU_SITES[3]!.x, KU_SITES[3]!.z],
  [/^anam_v4_props_b2 /, V4_SITES[4]!.x, V4_SITES[4]!.z], [/^ku_hero_props /, HERO_SITES[4]!.x, HERO_SITES[4]!.z], [/^anam_smart_crosswalks /, ...CROSSWALK_SITES[0]!.strips[0]], [/^spot /, ...SPOTS[0]!.at], [/^spot lost/, LOST_ITEMS[1]!.x + 3, LOST_ITEMS[1]!.z], [/^spot taxi/, ...TAXI_STOPS[0]!.sign], [/^drawn campus_clocks/, CLOCK_SITES[2]!.x, CLOCK_SITES[2]!.z],
  [/^ku_plaza_props_b4 /, PLAZA_SITES[0]!.x, PLAZA_SITES[0]!.z], [/^ku_ceremonial_flags /, FLAG_SITES[2]!.x, FLAG_SITES[2]!.z], [/^campus_autumn_carpet /, ...CARPET_SITES[2]!.patches[0]!],
  [/^drawn campus_boards/, BOARD_SITES[0]!.x, BOARD_SITES[0]!.z], [/^drawn campus_photo_frames/, PHOTO_FRAME_SITES[2]!.x, PHOTO_FRAME_SITES[2]!.z],
];
const discs = [...watched, ...MUTANTS.map(([, x, z]) => [x, z, 4] as const)];
const field = new Field(discs);
addCity(field, discs);
addNeighbours(field);
addSpots(field);
const doors = addDoors(field), drew = await addDrawn(field), collisionFiles = addCollision(field, new URL('public/assets/', ROOT));

async function shown(v = view()): Promise<{ v: View; mod: CampusPosterPillarsModule }> {
  const mod = createCampusPosterPillars(v.services);
  await mod.init();
  return { v, mod };
}

test('1. campus_poster_pillars is a module of its own, init() may run twice, and its group stands at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'campus_poster_pillars');
  await Promise.all([mod.init(), mod.init()]);
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.scale.toArray()], [[0, 0, 0], [1, 1, 1]]);
  mod.dispose();
});

test('2. eight pillars stand in the parts of the campus they are named after, beside a path and apart from each other', () => {
  assert.equal(PILLAR_COUNT, 8);
  assert.deepEqual(PILLAR_SITES.map((s) => s.index), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([new Set(PILLAR_SITES.map((s) => s.id)).size, new Set(PILLAR_SITES.map((s) => s.label)).size], [8, 8]);
  const house = (name: string): Ring[] => file.buildings.filter((b) => b.name === name).map((b) => b.ring), area = (name: string): Ring[] => file.areas.filter((a) => a.name === name).map((a) => a.ring), hole = (id: string): Ring[] => file.holes.filter((h) => h.id === id).map((h) => h.ring);
  const near: Readonly<Record<PosterPillarSite['id'], readonly (readonly [rings: Ring[], reach: number])[]>> = {
    central_plaza: [[house('고려대학교 정문'), 25], [hole('central_plaza'), 25]], minju_plaza: [[file.areas.filter((a) => a.id === '448204961').map((a) => a.ring), 10]],
    student_union: [[file.buildings.filter((b) => b.id === '435326231').map((b) => b.ring), 6]], centennial_hall: [[house('백주년기념삼성관'), 20]], business_plaza: [[area('경영대학 광장'), 6]],
    liberal_arts: [[house('고려대학교 정경관'), 10]], hana_square: [[area('Hana Square 광장'), 0]], aegineung: [[area('애기능동산'), 5], [area('자연계 중앙광장'), 10]],
  };
  for (const s of PILLAR_SITES) {
    assert.ok([s.x, s.z, s.yaw].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI && /[가-힣]/.test(s.label), s.id);
    for (const [rings, reach] of near[s.id]) { assert.ok(rings.length > 0, 'the map lost the place of ' + s.id); const d = toRings(s, rings, 200); assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m away'); }
    // People pass within a few metres, and the first poster looks their way.
    let best = { d: Infinity, x: 0, z: 0 };
    for (const { a, b } of WALKS) { const dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((s.x - a[0]) * dx + (s.z - a[1]) * dz) / q)) : 0, x = a[0] + t * dx, z = a[1] + t * dz, d = Math.hypot(x - s.x, z - s.z); if (d < best.d) best = { d, x, z }; }
    assert.ok(best.d < 9, s.id + ' stands ' + best.d.toFixed(1) + ' m beside the path');
    assert.ok(((best.x - s.x) * Math.sin(s.yaw) + (best.z - s.z) * Math.cos(s.yaw)) / best.d > 0.95, s.id + ' looks away from the path');
    for (const o of PILLAR_SITES) if (o !== s) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) > 40, s.id + ' and ' + o.id);
  }
});

test('3. walls, doors, carriageways, crossings, stairs, openings, water, walking lines and pitches stay free, on level ground', () => {
  assert.deepEqual([MIN_WALL_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_BOARD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M], [1.8, 3.5, 1.5, 1.5, 1.5, 12, 3.5]);
  assert.ok(HOLES.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000 && DRIVE.length > 1000);
  for (const s of PILLAR_SITES) assert.deepEqual(problems(s), [], s.id);
});

test('4. mutation: the checks of the map notice a bad spot of every kind', () => {
  const at = (x: number, z: number): string[] => problems({ x, z }), middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(at(-166, -140).includes('at a wall'));
  assert.ok(at(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(at(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(at(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(at(-60, -45).includes('at an opening'));
  assert.ok(at(-57, 80).includes('at water'));
  assert.ok(at(...middle(WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!)).includes('on a walking line'));
  assert.ok(at(...middle({ a: TAKEN[0]![0] as unknown as P2, b: TAKEN[0]![2] as unknown as P2, half: 0 })).length > 0);
  const slopes = PILLAR_SITES.flatMap((s) => [-20, -10, 10, 20].flatMap((a) => [-20, -10, 10, 20].map((b) => ({ x: s.x + a, z: s.z + b })))).filter((s) => relief(s) > MAX_RELIEF_M);
  assert.ok(slopes.length > 0 && slopes.every((s) => problems(s).includes('on a slope')));
  const door = ix.footprints.in(-400, -400, 100, 300).flatMap((f) => doorways(ix, f))[0]!, u = (door.u0 + door.u1) / 2;
  assert.ok(at(door.f.x + door.f.rx * u + door.f.nx * 3, door.f.z + door.f.rz * u + door.f.nz * 3).includes('before a door'));
  // Every pillar pushed to the nearest wall, road and walking line of its own.
  for (const s of PILLAR_SITES) { const w = WALKS.reduce((p, q) => (segmentDistance(s.x, s.z, q.a, q.b) < segmentDistance(s.x, s.z, p.a, p.b) ? q : p)), dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], t = Math.max(0, Math.min(1, ((s.x - w.a[0]) * dx + (s.z - w.a[1]) * dz) / (dx * dx + dz * dz))); assert.ok(at(w.a[0] + t * dx, w.a[1] + t * dz).includes('on a walking line'), s.id); }
});

test('5. every pillar stays off the ground that the models of 중앙광장, 정문 and 본관 cover, and off the outdoor floors of all landmarks', () => {
  assert.ok(LANDMARKS.size >= 20 && FLOORS.length > 100 && doors >= 30, LANDMARKS.size + ' landmarks, ' + FLOORS.length + ' floors, ' + doors + ' doors');
  for (const s of PILLAR_SITES) assert.deepEqual(inModels(s), [], s.id);
  // Mutation: this lawn is empty on the map, but the model of the plaza lays a raised terrace with trees over it.
  assert.ok(inModels({ x: -48.5, z: 6 }).includes('central_plaza'));
  for (const l of MODELS) assert.ok(inModels({ x: l.origin[0]!, z: l.origin[2]! }).includes(l.id), l.id);
});

test('6. trees, lamps, benches, beds, every other module, every spot that answers E, missions and bus lines keep their distance', () => {
  for (const name of ['campus_monuments', 'campus_clocks', 'campus_boards', 'campus_viewpoints', 'campus_club_fair', 'campus_history_walk', 'campus_busking', 'campus_cat_shelters', 'campus_bike_stations', 'campus_photo_frames', 'anam_smart_crosswalks', 'anam_cafe_patios', 'campus_festival', 'campus_terraces', 'landmark_craft', 'water_craft']) assert.ok(drew.has('places/' + name), name + ' was asked');
  assert.ok(drew.size >= 45 && SPOTS.length > 150 && SPOTS.every((q) => q.at.every(Number.isFinite)), drew.size + ' modules, ' + SPOTS.length + ' spots');
  assert.ok(contentPoints().length > 2000);
  for (const source of ['city', 'drawn', 'content', 'spot']) assert.ok(PILLAR_SITES.some((s) => field.nearest(s, new RegExp('^' + source)).d < 16), 'no ' + source + ' near any pillar: the check would be empty');
  for (const s of PILLAR_SITES) assert.deepEqual(field.against(s), [], s.id);
  // From the whole lists, without the grid.
  for (const s of PILLAR_SITES) {
    for (const q of BOARD_SITES) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) - BASE_R_M - Math.hypot(BOARD_W, BOARD_D) >= MIN_BOARD_CLEARANCE_M, s.id + ' and board ' + q.id);
    for (const q of SPOTS) assert.ok(Math.hypot(q.at[0] - s.x, q.at[1] - s.z) - BASE_R_M >= MIN_SPOT_CLEARANCE_M, s.id + ' and ' + q.id);
  }
});

test('7. mutation: a pillar that is moved onto a neighbour is noticed, whichever neighbour it is', () => {
  for (const [what, x, z] of MUTANTS) { const found = field.against({ x, z }); assert.ok(found.some((q) => what.test(q)), what + ' finds only ' + found.slice(0, 5).join(', ')); }
});

test('8. no collision mesh of a landmark reaches a pillar', { skip: collisionFiles > 0 ? false : 'the collision meshes of public/assets are not there' }, () => {
  assert.ok(collisionFiles >= 41, collisionFiles + ' files');
  for (const s of PILLAR_SITES) assert.deepEqual(field.against(s).filter((q) => q.startsWith('collision')), [], s.id);
});

// ---- seat

test('9. the base sits on the drawn ground: its whole edge within 2 cm, and 15 cm of granite below', async () => {
  assert.deepEqual([BASE_R_M, SKIRT_M], [0.58, 0.15]);
  const { mod } = await shown(), at = mod.system!.meshes[1]!.geometry.getAttribute('position');
  for (const { site, y, slope, matrix } of mod.system!.placements) {
    assert.deepEqual([matrix.elements[4], matrix.elements[5], matrix.elements[6]], [0, 1, 0], site.id + ' leans');
    let worst = 0;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, [u, v] = [BASE_R_M * Math.sin(a), BASE_R_M * Math.cos(a)], [x, z] = pointOf(site, u, v);
      worst = Math.max(worst, Math.abs(y + groundShift(slope, u, 0, v) - drawnAt(x, z)!.y));
    }
    assert.ok(worst <= MAX_FOOT_GAP_M, site.id + ': edge ' + worst.toFixed(4));
    let bottom = 0;
    for (let i = 0; i < at.count; i++) if (at.getY(i) < -SKIRT_M + 1e-4) {
      const [u, v] = [at.getX(i), at.getZ(i)], over = y + at.getY(i) + groundShift(slope, u, at.getY(i), v) - drawnAt(...pointOf(site, u, v))!.y;
      bottom++;
      assert.ok(over < -0.1, site.id + ': air below the base, ' + over.toFixed(3));
    }
    assert.ok(bottom >= 48);
    // The sheet with shade and light neither sinks into the drawn ground nor floats above it.
    const sheet = mod.system!.meshes[0]!.geometry, p = sheet.getAttribute('position'), part = sheet.getAttribute('aPart');
    for (let i = 0; i < p.count; i++) if (part.getX(i) === site.index) { const over = y + p.getY(i) - drawnAt(...pointOf(site, p.getX(i), p.getZ(i)))!.y; assert.ok(over > 0.002 && over < 0.03, site.id + ': sheet ' + over.toFixed(4)); }
  }
  // Mutation: a level base without groundShift() would miss the ground by more than 2 cm at some site.
  assert.ok(mod.system!.placements.some(({ slope }) => Math.hypot(...slope) * BASE_R_M > MAX_FOOT_GAP_M));
  assert.deepEqual([groundShift([1, 0], 1, COURSE_M, 0), groundShift([0, 1], 0, HUG_M, 1)], [1, 0], 'the upper step is level');
  mod.dispose();
});

test('10. on a steady slope the lower step follows the ground exactly, whatever the turn, and without ground the module still starts', async () => {
  const v = view(), rise = (x: number, z: number): number => 40 + 0.05 * x - 0.03 * z;
  const world_ = { ground: (x: number, z: number) => ({ y: rise(x, z), surface: 'stone' }), terrainHeight: rise };
  const system = new PosterPillarsSystem({ scene: v.scene, camera: v.camera, world: world_ } as never);
  for (const { site, y, slope } of system.placements) for (let i = 0; i < 24; i++) { const [u, w] = [BASE_R_M * Math.sin(i), BASE_R_M * Math.cos(i)], [x, z] = pointOf(site, u, w); assert.ok(Math.abs(y + groundShift(slope, u, 0, w) - rise(x, z)) < 1e-6, site.id); }
  system.dispose();
  const none = new PosterPillarsSystem({ scene: v.scene, camera: v.camera, world: { ground: () => null, terrainHeight: () => Number.NaN } } as never);
  assert.ok(none.placements.every((p) => p.y === 0 && p.matrix.elements.every(Number.isFinite)));
  none.dispose();
});

// ---- look

test('11. budget: three draw calls, no light, no shadow casting, no collider, and no port besides scene, world, camera, environment and the fonts', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 3 && meshes.length === 3);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh && o.receiveShadow, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
  });
  assert.equal(drawables, 3);
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount, stats.colliderCount], [3, 0, 0]);
  assert.ok(stats.trianglesPerPillar < 10_000, stats.trianglesPerPillar + ' triangles');
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  assert.deepEqual([mod.tick, mod.frame!.ui, mod.reset], [undefined, undefined, undefined], 'no E and no HUD');
  mod.dispose();
  assert.deepEqual([...v.touched].filter((k) => k !== 'assets'), [], 'neither physics nor input, HUD, events or save');
});

test('12. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrices of the instances take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
    let slots = 0;
    for (const a of Object.values(m.geometry.attributes)) { slots++; assert.ok(a.array.length > 0 && Array.from(a.array).every(Number.isFinite), m.name); }
    assert.ok(slots + 4 <= 16, m.name + ' needs ' + (slots + 4) + ' vertex attributes');
  }
  mod.dispose();
});

test('13. a round pillar 0.92 m thick and 2.65 m high, whole and closed, and nothing of it reaches beyond the base', async () => {
  const { mod } = await shown(), [, body, wrap] = mod.system!.meshes, at = body!.geometry.getAttribute('position'), n = body!.geometry.getAttribute('normal');
  assert.deepEqual([2 * SHAFT_R_M, HEIGHT_M], [0.92, 2.65]);
  let top = 0, wide = 0;
  for (let i = 0; i < at.count; i++) {
    const r = Math.hypot(at.getX(i), at.getZ(i)), y = at.getY(i);
    assert.ok(r <= BASE_R_M + 1e-6 && y >= -SKIRT_M - 1e-6, r + ', ' + y);
    assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-3, 'normal ' + i);
    top = Math.max(top, y);
    if (y > EAVES.y && y < 2.1) wide = Math.max(wide, r);
  }
  assert.ok(Math.abs(top - HEIGHT_M) < 1e-6 && wide > 0.56, 'eaves ' + wide);
  // Faces look outwards: the winding agrees with the normals.
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()], m = new Vector3();
  for (const g of [body!.geometry, wrap!.geometry]) { const p = g.getAttribute('position'), q = g.getAttribute('normal'); for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); m.fromBufferAttribute(q, i); b.cross(c); if (b.length() > 1e-8) assert.ok(b.dot(m) > 0, g.name + ' ' + i); } }
  mod.dispose();
});

test('14. the colours of the university: crimson #8B0029, brass #B98D45 and ivory', () => {
  const craft = text('src/places/campus_poster_pillars/craft.ts'), posters = text('src/places/campus_poster_pillars/posters.ts');
  assert.ok(craft.includes('CRIMSON: Finish = { hex: 0x8b0029') && craft.includes('BRASS: Finish = { hex: 0xb98d45'));
  assert.ok(posters.includes("CRIMSON = '#8b0029'") && posters.includes("IVORY = '#f6f1e7'"));
});

// ---- posters

interface Painted { readonly texts: string[]; readonly fonts: Set<string>; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it. */
function recordCanvas(): Painted {
  const texts: string[] = [], sizes: string[] = [], fonts = new Set<string>();
  const g = new Proxy({ fillText: (t: string) => { texts.push(t); }, createLinearGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: (_o, k, value) => { if (k === 'font') fonts.add(String(value)); return true; } });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, sizes, fonts, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}
/** What one poster writes, letters and spaces in a row. */
function wordsOf(n: number): string {
  const out: string[] = [], g = new Proxy({ fillText: (t: string) => { out.push(t); }, createLinearGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: () => true });
  POSTERS[n]!.paint(g as unknown as Canvas2D);
  return out.join(' ');
}

test('15. one canvas of 2048 x 1024 holds twelve posters that do not overlap, each with its title, a date and a place, and no phone number', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, [ATLAS_W + 'x' + ATLAS_H]);
    assert.deepEqual([ATLAS_W, ATLAS_H], [2048, 1024]);
    for (const w of CROWN_WORDS) assert.ok(canvas.texts.includes(w), w);
    for (const f of ['black', 'square', 'round', 'serif', 'pen', 'gothic']) assert.ok([...canvas.fonts].some((q) => q.includes('anam-sign-' + f)), f);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.ok(POSTERS.length === 12 && POSTERS.length === POSTER_COLS * POSTER_ROWS && new Set(POSTERS.map((p) => p.title)).size === 12);
  const parts = [...POSTERS.map((_, n) => partOf(n)), CROWN_PART, FRIEZE_PART];
  parts.forEach(([x, y, w, h], i) => {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_W && y + h <= ATLAS_H, 'part ' + i);
    for (const [a, b, c, d] of parts.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'part ' + i + ' overlaps');
  });
  POSTERS.forEach(({ title }, n) => {
    const words = wordsOf(n);
    for (const w of title.split(' ')) assert.ok(words.includes(w), title + ': ' + w + ' is missing in ' + words);
    assert.match(words, /\d{1,2}\. \d{2}|\d{2}:\d{2}/, title + ' has no date');
    assert.doesNotMatch(words, /\d{2,4}-\d{3,4}|010|https?:|www|@/, title);
  });
  for (const w of ['극예술연구회', '관현악단', '시네마 클럽', '석탑대동제', '입실렌티', '고연전', '필승', '사진동아리', '재즈 나이트', '졸업전시', '문학회 시화전', '심포지엄']) assert.ok(POSTERS.some((_, n) => wordsOf(n).includes(w)), w);
  assert.equal(createPosterAtlas().painted, false, 'without a canvas a plain colour stands in');
});

test('16. every pillar shows four different posters, no two pillars the same four, and the whole set is seen', async () => {
  const { mod } = await shown(), { geometry } = mod.system!.meshes[2]!, own = geometry.getAttribute('aPosters');
  for (const s of PILLAR_SITES) {
    assert.ok(new Set(s.posters).size === 4 && s.posters.every((n) => Number.isInteger(n) && n >= 0 && n < POSTERS.length), s.id);
    for (const o of PILLAR_SITES) if (o !== s) assert.notDeepEqual([...o.posters].sort(), [...s.posters].sort(), s.id + ' and ' + o.id);
  }
  assert.equal(new Set(PILLAR_SITES.flatMap((s) => s.posters)).size, POSTERS.length);
  assert.equal(new Set(PILLAR_SITES.map((s) => s.posters[0])).size, PILLAR_COUNT, 'another one looks towards the path everywhere');
  assert.equal(own.itemSize, 4);
  mod.dispose();
});

test('17. the wrap: four sheets in the proportions of a poster, read from left to right, and two bands that close around the pillar', async () => {
  const { mod } = await shown(), g = mod.system!.meshes[2]!.geometry, at = g.getAttribute('position'), uv = g.getAttribute('uv'), panel = g.getAttribute('aPanel'), [px, py, pw, ph] = partOf(0);
  assert.ok(Math.abs((POSTER.r * POSTER.arc) / (POSTER.high - POSTER.low) - POSTER_W / POSTER_H) < 1e-6);
  assert.ok(CROWN.low > POSTER.high && FRIEZE.high < POSTER.low && CROWN.high < EAVES.y);
  const angles = new Map<number, number[]>();
  for (let i = 0; i < at.count; i++) {
    const k = panel.getX(i), a = Math.atan2(at.getX(i), at.getZ(i)), r = Math.hypot(at.getX(i), at.getZ(i));
    assert.ok(r > SHAFT_R_M && r < SHAFT_R_M + 0.01, 'on the shaft');
    if (k === 4) { assert.ok(uv.getY(i) < 64 / ATLAS_H + 1e-6); continue; }
    assert.ok(uv.getX(i) * ATLAS_W > px + 1 && uv.getX(i) * ATLAS_W < px + pw - 1 && (1 - uv.getY(i)) * ATLAS_H > py + 1 && (1 - uv.getY(i)) * ATLAS_H < py + ph - 1, 'nothing bleeds in');
    const from = Math.atan2(Math.sin(a - (k * Math.PI) / 2), Math.cos(a - (k * Math.PI) / 2));
    assert.ok(Math.abs(from) <= Math.PI / 4, 'sheet ' + k + ' stands in its quarter');
    // Seen from outside, +x lies to the right of +z: the picture runs that way.
    assert.ok(Math.abs((uv.getX(i) * ATLAS_W - px - pw / 2) / (pw - 3) - from / POSTER.arc) < 1e-3);
    angles.set(k, [...(angles.get(k) ?? []), a]);
  }
  assert.deepEqual([...angles.keys()].sort(), [0, 1, 2, 3]);
  mod.dispose();
});

test('18. from night 0.35 on the ring lights the posters from above without a light source, at full strength from 0.65, and damaged values stay dark', async () => {
  const { v, mod } = await shown(), lights = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().lights; };
  assert.deepEqual([LIGHTS_ON_AT, LIGHTS_FULL_AT], [0.35, 0.65]);
  for (const dark of [0, 0.2, 0.35, -1, Number.NaN]) assert.equal(lights(dark), 0, String(dark));
  assert.ok(lights(0.351) > 0.2);
  let last = 0;
  for (let n = 0.36; n <= 1; n += 0.02) { assert.ok(lights(n) >= last); last = lights(n); }
  assert.ok(lights(0.6) < 1);
  assert.deepEqual([lights(LIGHTS_FULL_AT), lights(1), lights(9)], [1, 1, 1]);
  assert.equal(lights(0), 0, 'dark again in the morning');
  assert.equal(lightStrength(1), 1);
  for (const m of mod.system!.meshes) assert.ok((m.material as unknown as { emissiveNode: unknown }).emissiveNode, m.name);
  // Bright below the eaves, fading downwards, and nothing on the roof.
  assert.ok(spillAt(1.9) > 0.8 && spillAt(1.2) < spillAt(1.6) && spillAt(0.1) < 0.15 && spillAt(2.3) === 0);
  const light = mod.system!.meshes[1]!.geometry.getAttribute('aLight'), at = mod.system!.meshes[1]!.geometry.getAttribute('position');
  let glowing = 0;
  for (let i = 0; i < light.count; i++) if (light.getX(i) > 0) { glowing++; assert.ok(Math.abs(at.getY(i) - EAVES.y) < 0.03 && Math.hypot(at.getX(i), at.getZ(i)) < EAVES.r, 'only the ring shines by itself'); }
  assert.ok(glowing > 100);
  // The pool on the ground is brightest at the base and has faded out at its edge.
  const part = mod.system!.meshes[0]!.geometry.getAttribute('aPart'), p = mod.system!.meshes[0]!.geometry.getAttribute('position');
  for (let i = 0; i < part.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)); if (r > BASE_R_M + POOL_REACH_M - 1e-3) assert.ok(part.getY(i) < 1e-6 && part.getZ(i) < 1e-6); if (r <= BASE_R_M + 1e-6) assert.ok(part.getZ(i) > 0.99); }
  mod.dispose();
});

// ---- at run time

test('19. pillars beyond 120 m on the ground plane are left out, and the others keep their place, slope and posters', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const { v, mod } = await shown(), system = mod.system!, m = new Matrix4(), at = new Vector3();
  for (const s of PILLAR_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const want = PILLAR_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 120);
    assert.equal(want.includes(s), on);
    assert.deepEqual(system.visiblePillars.map((p) => p.site.id), want.map((q) => q.id));
    for (const mesh of system.meshes) {
      assert.deepEqual([mesh.count, mesh.visible], [want.length, want.length > 0]);
      want.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        at.setFromMatrixPosition(m);
        const { slope, y } = system.placements[q.index]!, { aSite, aSlope, aPosters } = mesh.geometry.attributes as Record<string, InterleavedBufferAttribute>;
        assert.ok(Math.hypot(at.x - q.x, at.z - q.z) < 1e-3, q.id);
        assert.equal(aSite!.getX(i), q.index);
        assert.ok(Math.abs(aSlope!.getX(i) - slope[0]) < 1e-6 && Math.abs(aSlope!.getY(i) - slope[1]) < 1e-6);
        assert.deepEqual([0, 1, 2, 3].map((k) => aPosters!.getComponent(i, k)), [...q.posters]);
        assert.ok(mesh.boundingBox!.containsPoint(at.set(q.x, y + HEIGHT_M, q.z)) && mesh.boundingSphere!.containsPoint(at), q.id + ' is in the box');
      });
    }
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleTriangles === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visiblePillars, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('20. a frame allocates nothing, also while pillars come and go and night falls', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!, near = PILLAR_SITES[0]!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) { v.camera.position.x = i % 1000 ? near.x : 4000; v.environment.night = i % 1000 ? 1 : 0; } stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('21. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) { const q = m.material as MeshStandardMaterial; for (const t of [m, m.geometry, q, q.map]) if (t) things.add(t); }
  assert.equal(things.size, 3 * 3 + 1);
  const freed = new Map<object, number>();
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed.set(t, (freed.get(t) ?? 0) + 1); });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.ok(freed.size === things.size && [...freed.values()].every((n) => n === 1));
  assert.equal(v.scene.children.length, 0);
  assert.ok(mod.system === null);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); system.updateCulling(); system.updateNight();
  assert.ok(system.isDisposed && system.stats().visiblePillars === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  // Shut down while the fonts are on their way: nothing may appear afterwards.
  mod.dispose();
  const late = mod.init();
  mod.dispose();
  await late;
  assert.ok(mod.system === null && v.scene.children.length === 0, 'nothing comes late');
});

const FAMILIES = ['black', 'square', 'round', 'serif', 'pen', 'gothic'].map((f) => 'anam-sign-' + f);
/** A page with a list of fonts, for as long as the callback runs. */
async function withFonts(f: (fonts: EventTarget & { add(face: unknown): void; check(): boolean }, faces: { status: string; family: string }[], canvas: Painted) => Promise<void>): Promise<void> {
  const canvas = recordCanvas(), faces: { status: string; family: string }[] = [], had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fonts = Object.assign(new EventTarget(), { [Symbol.iterator]: () => faces[Symbol.iterator](), add: (face: unknown) => { faces.push(face as { status: string; family: string }); }, check: () => false });
  Object.defineProperty(globalThis, 'document', { value: { fonts }, configurable: true, writable: true });
  try { await f(fonts, faces, canvas); }
  finally { if (had) Object.defineProperty(globalThis, 'document', had); else delete (globalThis as { document?: unknown }).document; canvas.restore(); }
}

test('22. the posters are drawn once more when all fonts of the game have arrived, and nothing listens after dispose()', async () => {
  await withFonts(async (fonts, faces, canvas) => {
    let listening = 0;
    const [on, off] = [fonts.addEventListener.bind(fonts), fonts.removeEventListener.bind(fonts)];
    fonts.addEventListener = (...a: Parameters<typeof on>) => { listening++; on(...a); };
    fonts.removeEventListener = (...a: Parameters<typeof off>) => { listening--; off(...a); };
    const { mod } = await shown(), once = canvas.texts.length, texture = (mod.system!.meshes[2]!.material as MeshStandardMaterial).map!, version = texture.version;
    assert.equal(listening, 1);
    for (const family of FAMILIES.slice(1)) faces.push({ status: 'loaded', family });
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once, 'one is still missing');
    faces.push({ status: 'loaded', family: '"' + FAMILIES[0]! + '"' });
    fonts.dispatchEvent(new Event('loadingdone'));
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.deepEqual([canvas.texts.length, texture.version, listening], [once * 2, version + 1, 0]);
    mod.dispose();
    faces.length = 0;
    const later = await shown(), drawnThen = canvas.texts.length;
    assert.equal(listening, 1);
    later.mod.dispose();
    assert.equal(listening, 0);
    for (const family of FAMILIES) faces.push({ status: 'loaded', family });
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, drawnThen);
  });
});

test('23. init() asks loadSignFonts() for the fonts first, so that the first picture already has them and nobody has to listen', async () => {
  await withFonts(async (_fonts, faces, canvas) => {
    const page = globalThis as { FontFace?: unknown }, had = page.FontFace, asked: string[] = [];
    page.FontFace = class { readonly family: string; status = 'unloaded'; constructor(family: string) { this.family = family; } async load(): Promise<unknown> { this.status = 'loaded'; return this; } };
    try {
      const v = view(), assets = { has: (id: string) => id.startsWith('city.font.'), load: async (id: string) => { asked.push(id); return new ArrayBuffer(8); } };
      const services = { scene: v.scene, camera: v.camera, environment: v.environment, world, assets } as unknown as Services, mod = createCampusPosterPillars(services);
      await mod.init();
      assert.deepEqual(asked.sort(), FAMILIES.map((f) => f.replace('anam-sign-', 'city.font.')).sort());
      assert.ok(faces.length === 6 && fontsArrived());
      assert.equal(canvas.texts.filter((t) => t === CROWN_WORDS[0]).length, 1, 'painted once');
      mod.dispose();
    } finally { if (had === undefined) delete page.FontFace; else page.FontFace = had; }
  });
});

// ---- wiring

test('24. the wiring adds the module right after campusBoards and warms its meshes together, and nothing else', () => {
  const patch = text('patches/w26_campus_poster_pillars_wiring.patch'), lines = patch.split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts', '+++ b/src/render/detail_warmup.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [4, 2]);
  const line = "import { createModule as campusPosterPillars } from '../places/campus_poster_pillars/module.ts';";
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('campusBoards, anamFoodStalls,', 'campusBoards, campusPosterPillars, anamFoodStalls,'));
  assert.equal(plus[2], "  ['campus_poster_pillars', always],");
  assert.equal(plus[3], minus[1]!.replace("'campus_boards',", "'campus_boards', 'campus_poster_pillars',"));
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts');
  if (modules.includes('campusPosterPillars')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /campusBoards, campusPosterPillars,/);
    assert.ok(isDeferredDetailRoot(Object.assign(new Scene(), { name: MODULE_NAME })));
  } else if (modules.includes(minus[0]!) && warmup.includes(minus[1]!)) {
    // On files of their own, so that the check needs no repository.
    const dir = mkdtempSync(join(tmpdir(), 'poster-pillars-'));
    try {
      for (const [rel, body] of [['src/app/modules.ts', modules], ['src/render/detail_warmup.ts', warmup]] as const) { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), body); }
      writeFileSync(join(dir, 'wiring.patch'), patch);
      execFileSync('git', ['apply', 'wiring.patch'], { cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
      assert.ok(readFileSync(join(dir, 'src/app/modules.ts'), 'utf8').includes('campusBoards, campusPosterPillars, anamFoodStalls,'));
      assert.equal(readFileSync(join(dir, 'src/render/detail_warmup.ts'), 'utf8').split("'campus_poster_pillars'").length - 1, 2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  } else assert.fail('the patch no longer fits');
});
