/**
 * GameModule 'ku_campus_wayfinding': directions and distances against the real map, places at the forks, the seat on the slope, the lettering, the
 * look in its budget, light after dark, culling and clean-up. Needs public/data/world.json and public/data/nav.bin. The collision meshes of the
 * landmarks are looked at where public/assets is there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { gunzipSync } from 'node:zlib';
import { Color, InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Uint32BufferAttribute, Vector2, Vector3 } from 'three/webgpu';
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
import { BASE_R_M as PILLAR_R, PILLAR_SITES } from '../../src/places/campus_poster_pillars/sites.ts';
import { HALF_D_M as VIEW_D, HALF_W_M as VIEW_W, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { PROP_SITES as SPORTS_PROPS } from '../../src/places/campus_sports_craft/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { CARPET_SITES } from '../../src/places/campus_autumn_carpet/sites.ts';
import { BASE_RADIUS_M as POLE_R, FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import {
  ARROW_COUNT, BASE_R_M, CULL_DISTANCE_M, FORK_DISTANCE_M, LIGHTS_FULL_AT, LIGHTS_ON_AT, MAX_DRAW_CALLS, MAX_RELIEF_M, MAX_TRIANGLES, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_HOLE_CLEARANCE_M,
  MIN_MISSION_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M,
  MIN_WATER_CLEARANCE_M, MODULE_NAME, SITE_COUNT, TARGETS, TIER_Y_M, WAYFINDING_ARROWS, WAYFINDING_SITES, bearingTo, distanceLabel, distanceTo, lightStrength, yawTo,
} from '../../src/places/ku_campus_wayfinding/sites.ts';
import type { TargetId, WayfindingSite } from '../../src/places/ku_campus_wayfinding/sites.ts';
import {
  ATLAS_H, ATLAS_W, BRASS, CELL_H, CELL_W, COLLAR_R_M, COURSE_M, CRIMSON, HEIGHT_M, HUG_M, IVORY, IVORY_GREEN, PLATE, POLE_R_M, POOL_INDICES, POOL_REACH_M, RING, SKIRT_M, TIP_X, WayfindingSystem,
  buildGround as buildSheets, cellOf, createKuCampusWayfinding, createModule, createWayfindingAtlas, fontsArrived, groundShift, spillAt,
} from '../../src/places/ku_campus_wayfinding/index.ts';
import type { KuCampusWayfindingModule } from '../../src/places/ku_campus_wayfinding/index.ts';
import { PROP_SITES as B5_SITES, PROPS as B5_PROPS } from '../../src/places/ku_campus_props_b5/sites.ts';
import { HALF_M as SCULPTURE_HALF, SCULPTURE_SITES } from '../../src/places/campus_art_sculptures/sites.ts';
import { HALF_D_M as STONE_D, HALF_W_M as STONE_W, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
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
/** A point of the frame of something that is turned by yaw. */
const pointOf = (s: Spot & { readonly yaw: number }, u: number, v: number): [x: number, z: number] => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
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
/** Everything on the map that a post at this spot would be in the way of. Empty for a good spot. */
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
    this.#around(s, MIN_SPOT_CLEARANCE_M + BASE_R_M, (q, d) => { if (d < q.gap) least.set(q.what, Math.min(d, least.get(q.what) ?? Infinity)); });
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
  each('campus_boards', BOARD_SITES, () => [BOARD_W, BOARD_D]);
  each('campus_poster_pillars', PILLAR_SITES, () => [PILLAR_R, PILLAR_R]);
  each('ku_college_monoliths', MONOLITH_SITES, () => [STONE_W, STONE_D]);
  each('campus_art_sculptures', SCULPTURE_SITES, () => [SCULPTURE_HALF, SCULPTURE_HALF]);
  each('ku_campus_props_b5', B5_SITES, (q) => [B5_PROPS[q.kind].width / 2, B5_PROPS[q.kind].depth / 2]);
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
  // Leaves lie flat, but no post stands on them.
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
      f.triangle('collision ' + id, corners, MIN_PROP_CLEARANCE_M, (over) => over > 0.06 && over < 3.3);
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
/** Starts every other module of the game and keeps what it draws between the ground and the finial of a post. Returns the modules that drew something. */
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
          f.triangle('drawn ' + name.split('/')[1]! + ' ' + o.name, corners, MIN_NEIGHBOUR_CLEARANCE_M, (over) => over >= 0.05 && over <= 3.3);
        }
      }
    });
    mod.dispose();
  }
  return drew;
}

// ---- places

const watched = WAYFINDING_SITES.map((s) => [s.x, s.z, 16] as const);
/** Ground onto which the mutants of test 15 are moved, by what has to notice them. */
const MUTANTS: readonly (readonly [what: RegExp, x: number, z: number])[] = [
  [/^campus_poster_pillars /, PILLAR_SITES[1]!.x + 3, PILLAR_SITES[1]!.z], [/^ku_college_monoliths /, MONOLITH_SITES[5]!.x, MONOLITH_SITES[5]!.z], [/^ku_ceremonial_flags /, FLAG_SITES[2]!.x, FLAG_SITES[2]!.z],
  [/^campus_art_sculptures /, SCULPTURE_SITES[2]!.x, SCULPTURE_SITES[2]!.z], [/^drawn campus_art_sculptures/, SCULPTURE_SITES[2]!.x, SCULPTURE_SITES[2]!.z], [/^ku_campus_props_b5 /, B5_SITES[0]!.x, B5_SITES[0]!.z],
  [/^campus_photo_frames /, PHOTO_FRAME_SITES[2]!.x, PHOTO_FRAME_SITES[2]!.z], [/^campus_boards /, BOARD_SITES[0]!.x, BOARD_SITES[0]!.z], [/^ku_plaza_props_b4 /, PLAZA_SITES[0]!.x, PLAZA_SITES[0]!.z], [/^ku_hero_props /, HERO_SITES[4]!.x, HERO_SITES[4]!.z],
  [/^campus_monuments /, allCampusMonumentSites()[0]!.x, allCampusMonumentSites()[0]!.z], [/^campus_history_walk /, HISTORY_SITES[3]!.x, HISTORY_SITES[3]!.z], [/^campus_viewpoints /, VIEW_SITES[3]!.x, VIEW_SITES[3]!.z], [/^campus_clocks /, CLOCK_SITES[2]!.x, CLOCK_SITES[2]!.z],
  [/^campus_club_fair /, BOOTH_SITES[1]!.x, BOOTH_SITES[1]!.z], [/^campus_cat_shelters /, CAT_SITES[3]!.x, CAT_SITES[3]!.z], [/^campus_busking /, BUSKING_SITES[0]!.x, BUSKING_SITES[0]!.z], [/^campus_bike_stations /, BIKE_STATIONS[3]!.x, BIKE_STATIONS[3]!.z],
  [/^ku_signature_props /, KU_SITES[3]!.x, KU_SITES[3]!.z], [/^campus_autumn_carpet /, ...CARPET_SITES[2]!.patches[0]!], [/^spot /, ...SPOTS[0]!.at], [/^spot taxi/, ...TAXI_STOPS[0]!.sign],
  [/^drawn campus_clocks/, CLOCK_SITES[2]!.x, CLOCK_SITES[2]!.z], [/^drawn campus_boards/, BOARD_SITES[0]!.x, BOARD_SITES[0]!.z], [/^drawn campus_poster_pillars/, PILLAR_SITES[1]!.x + 3, PILLAR_SITES[1]!.z], [/^drawn ku_college_monoliths/, MONOLITH_SITES[5]!.x, MONOLITH_SITES[5]!.z],
];
const discs = [...watched, ...MUTANTS.map(([, x, z]) => [x, z, 4] as const)];
const field = new Field(discs);
addCity(field, discs);
addNeighbours(field);
addSpots(field);
const doors = addDoors(field), drew = await addDrawn(field), collisionFiles = addCollision(field, new URL('public/assets/', ROOT));

async function shown(v = view()): Promise<{ v: View; mod: KuCampusWayfindingModule }> {
  const mod = createKuCampusWayfinding(v.services);
  await mod.init();
  return { v, mod };
}

/** Forks: nodes of nav.bin at which three or more footpaths meet. */
const FORKS: readonly P2[] = (() => {
  const { nav } = world, ways = new Map<number, Set<number>>();
  for (let e = 0; e < nav.edgeCount; e++) {
    if (!(nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk)) continue;
    const a = nav.edgesU[e * 8]!, b = nav.edgesU[e * 8 + 1]!;
    for (const [p, q] of [[a, b], [b, a]] as const) { const s = ways.get(p); if (s) s.add(q); else ways.set(p, new Set([q])); }
  }
  return [...ways].filter(([, s]) => s.size >= 3).map(([i]) => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!] as const);
})();

test('01. ku_campus_wayfinding is a module of its own, init() may run twice, and its group stands at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'ku_campus_wayfinding');
  await Promise.all([mod.init(), mod.init()]);
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.scale.toArray()], [[0, 0, 0], [1, 1, 1]]);
  mod.dispose();
});

test('02. twelve posts, eight on the main campus and four on the science campus, each in the zone it is named after', () => {
  assert.equal(SITE_COUNT, 12);
  assert.deepEqual(WAYFINDING_SITES.map((s) => s.index), Array.from({ length: 12 }, (_, i) => i));
  assert.deepEqual([new Set(WAYFINDING_SITES.map((s) => s.id)).size, new Set(WAYFINDING_SITES.map((s) => s.label)).size], [12, 12]);
  // The places between which a post stands, and how far from their middles it may be.
  const zones: Readonly<Record<WayfindingSite['id'], readonly (readonly [TargetId, number])[]>> = {
    main_gate: [['main_gate', 40], ['central_plaza', 100]], main_hall: [['main_hall', 90], ['inchon_hall', 100]], sk_minju: [['central_plaza', 110], ['sk_future_hall', 80], ['minju_plaza', 80]],
    samsung_business: [['samsung_hall', 40], ['business_plaza', 80]], library_law: [['central_library', 70], ['school_of_law', 70]], liberal_political: [['liberal_arts', 150], ['political_science', 80]],
    minju_418: [['minju_plaza', 80], ['memorial_418', 40]], union_chamsari: [['student_union', 60]], hana_square: [['hana_square', 40]], science_engineering: [['science_library', 110], ['engineering', 90]],
    aegineung_life: [['aegineung', 120], ['life_sciences', 120]], dome_hospital: [['tiger_dome', 220], ['anam_hospital', 450]],
  };
  for (const s of WAYFINDING_SITES) {
    assert.ok([s.x, s.z].every(Number.isFinite) && /[가-힣]/.test(s.label), s.id);
    for (const [t, most] of zones[s.id]) { const d = Math.hypot(TARGETS[t].x - s.x, TARGETS[t].z - s.z); assert.ok(d <= most, s.id + ' is ' + d.toFixed(0) + ' m from ' + t); }
    for (const o of WAYFINDING_SITES) if (o !== s) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) > 50, s.id + ' and ' + o.id);
  }
  assert.equal(WAYFINDING_SITES.filter((s) => s.x > -450).length, 8, 'main campus');
});

test('03. every post stands 1.6 to 6 m beside a real fork of the footpaths', () => {
  assert.ok(FORKS.length > 1000);
  assert.deepEqual([...FORK_DISTANCE_M], [1.6, 6]);
  for (const s of WAYFINDING_SITES) {
    assert.ok(FORKS.some(([x, z]) => Math.hypot(x - s.fork[0], z - s.fork[1]) < 0.02), s.id + ': no fork at ' + s.fork.join(', '));
    const d = Math.hypot(s.x - s.fork[0], s.z - s.fork[1]);
    assert.ok(d - BASE_R_M >= 1.6 && d <= 6, s.id + ' stands ' + d.toFixed(2) + ' m from its fork');
    for (const [x, z] of FORKS) assert.ok(Math.hypot(x - s.x, z - s.z) - BASE_R_M >= MIN_WALK_LINE_CLEARANCE_M, s.id + ' blocks a fork');
  }
});

// ---- directions and distances

/** Middle of an outline. */
function middleOf(ring: Ring): P2 {
  let a = 0, x = 0, z = 0;
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]!, c = p[0]! * q[1]! - q[0]! * p[1]!; a += c; x += (p[0]! + q[0]!) * c; z += (p[1]! + q[1]!) * c; });
  return [x / (3 * a), z / (3 * a)];
}

test('04. the destinations are the middles of the real buildings, squares and exits on the map', () => {
  const building = (id: string, name: string): P2 => { const b = file.buildings.find((q) => q.id === id); assert.ok(b && b.name === name, id + ' is ' + b?.name); return middleOf(b.ring); };
  const area = (id: string): P2 => { const a = file.areas.find((q) => q.id === id); assert.ok(a, id); return middleOf(a.ring); };
  const exits = world.points.filter((p) => p.kind === 'subway_entrance' && p.ref !== null && p.position.x < -300);
  assert.equal(exits.length, 4);
  const real: Partial<Record<TargetId, P2>> = {
    main_gate: building('944932586', '고려대학교 정문'), main_hall: building('183044140', '본관'), inchon_hall: building('392749251', '인촌기념관'), sk_future_hall: building('744727180', 'SK미래관'), samsung_hall: building('435326229', '백주년기념삼성관'),
    central_library: building('469055517', '중앙도서관'), school_of_law: building('337127949', 'CJ법학관'), liberal_arts: building('469055520', '문과대학서관'), political_science: building('172669887', '고려대학교 정경관'), memorial_418: building('435326230', '4.18기념관'),
    student_union: building('435326231', '한투스퀘어'), science_library: building('26628700', '과학도서관'), engineering: building('26628705', '공학관'), life_sciences: building('26628712', '생명과학관 동관'), tiger_dome: building('172672467', '화정체육관'),
    anam_hospital: building('26628714', '고려대학교 안암병원'), central_plaza: middleOf(file.holes.find((h) => h.id === 'central_plaza')!.ring), business_plaza: area('785748494'), minju_plaza: area('448204961'), hana_square: area('352453975'), aegineung: area('786081238'),
    anam_station: [exits.reduce((n, p) => n + p.position.x, 0) / 4, exits.reduce((n, p) => n + p.position.z, 0) / 4],
  };
  for (const [id, t] of Object.entries(TARGETS) as [TargetId, (typeof TARGETS)[TargetId]][]) {
    assert.ok(/[가-힣]/.test(t.name) && /^[\x20-\x7e·]+$/.test(t.english), id);
    if (id === 'chamsari') continue;
    const [x, z] = real[id]!;
    assert.ok(Math.hypot(t.x - x, t.z - z) < 0.1, id + ' is ' + Math.hypot(t.x - x, t.z - z).toFixed(2) + ' m beside the middle');
  }
  // 참살이길 is a street. The arrows point to its middle, on the carriageway itself.
  const street = waysOf(file.roads.filter((r) => r.name === '고려대로24길')), c = TARGETS.chamsari;
  assert.ok(Math.min(...street.map((w) => segmentDistance(c.x, c.z, w.a, w.b))) < 0.5);
  assert.deepEqual(Object.values(TARGETS).map((t) => t.name), [
    '정문', '중앙광장', '본관', '인촌기념관', 'SK미래관', '백주년기념삼성관', '경영광장', '중앙도서관', 'CJ법학관', '문과대학', '정경관', '민주광장', '4.18기념관', '학생회관', '안암역', '참살이길',
    '하나스퀘어', '과학도서관', '공학관', '애기능동산', '생명과학관', '화정체육관', '안암병원',
  ]);
});

test('05. three or four different destinations on each post, the farthest at the bottom, and every destination is signed somewhere', () => {
  for (const s of WAYFINDING_SITES) {
    assert.ok(s.arrows.length === 3 || s.arrows.length === 4, s.id);
    assert.equal(new Set(s.arrows).size, s.arrows.length, s.id);
    const d = s.arrows.map((t) => Math.hypot(TARGETS[t].x - s.x, TARGETS[t].z - s.z));
    for (let i = 1; i < d.length; i++) assert.ok(d[i]! < d[i - 1]!, s.id + ' is not sorted');
    assert.ok(Math.min(...d) > 15, s.id + ' stands at its destination');
  }
  assert.equal(ARROW_COUNT, WAYFINDING_SITES.reduce((n, s) => n + s.arrows.length, 0));
  assert.deepEqual([...new Set(WAYFINDING_ARROWS.map((a) => a.target))].sort(), Object.keys(TARGETS).sort());
});

test('06. bearings run clockwise from north, turn +x of an arrow to the destination, and distances are Euclidean', () => {
  const o = { x: 10, z: 20 };
  for (const [dx, dz, bearing] of [[0, -5, 0], [5, 0, 90], [0, 5, 180], [-5, 0, 270], [3, -3, 45], [-3, 3, 225]] as const) {
    const to = { x: o.x + dx, z: o.z + dz }, yaw = yawTo(o, to), d = Math.hypot(dx, dz);
    assert.ok(Math.abs(bearingTo(o, to) - bearing) < 1e-9, dx + ', ' + dz);
    assert.ok(Math.hypot(Math.cos(yaw) - dx / d, -Math.sin(yaw) - dz / d) < 1e-9, 'yaw ' + yaw);
    assert.ok(Math.abs(distanceTo(o, to) - d) < 1e-9);
  }
  for (const a of WAYFINDING_ARROWS) {
    const t = TARGETS[a.target], dx = t.x - a.site.x, dz = t.z - a.site.z;
    assert.ok(Math.abs(a.distance - Math.sqrt(dx * dx + dz * dz)) < 1e-9, a.site.id);
    const off = Math.abs(((a.bearing - (Math.atan2(dx, -dz) * 180) / Math.PI + 540) % 360) - 180);
    assert.ok(off < 1e-9 && a.bearing >= 0 && a.bearing < 360, a.site.id + ' ' + a.target);
  }
});

test('07. the signs name the real distance to the nearest ten metres', () => {
  assert.deepEqual([4, 14.9, 15, 118, 1016].map(distanceLabel), ['0m', '10m', '20m', '120m', '1020m']);
  for (const a of WAYFINDING_ARROWS) {
    const t = TARGETS[a.target], real = Math.hypot(t.x - a.site.x, t.z - a.site.z);
    assert.equal(a.label, Math.round(real / 10) * 10 + 'm', a.site.id + ' ' + a.target);
    assert.ok(Math.abs(Number.parseInt(a.label, 10) - real) <= 5);
  }
});

// ---- atlas

interface Painted { readonly texts: string[]; readonly cells: Map<string, { t: string; x: number; y: number; px: number; width: number }[]>; readonly tips: Map<string, number[][]>; readonly fonts: Set<string>; readonly colors: Set<string>; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it, and into which cell. */
function recordCanvas(): Painted {
  const texts: string[] = [], sizes: string[] = [], fonts = new Set<string>(), colors = new Set<string>(), cells: Painted['cells'] = new Map(), tips: Painted['tips'] = new Map();
  let at = '0,0', px = 0;
  const own: Record<string, unknown> = {
    translate: (x: number, y: number) => { at = x + ',' + y; }, restore: () => { at = '0,0'; }, beginPath: () => {},
    fillText: (t: string, x: number, y: number, width: number) => { texts.push(t); cells.set(at, [...(cells.get(at) ?? []), { t, x, y, px, width }]); },
    moveTo: (x: number, y: number) => { tips.set(at, [[x, y]]); }, lineTo: (x: number, y: number) => { tips.get(at)!.push([x, y]); },
  };
  const g = new Proxy(own, { get: (o, k: string) => o[k] ?? (() => {}), set: (_o, k, value) => { if (k === 'font') { fonts.add(String(value)); px = Number.parseFloat(String(value)); } if (k === 'fillStyle' || k === 'strokeStyle') colors.add(String(value)); return true; } });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, cells, tips, sizes, fonts, colors, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('08. what is really drawn: each arrow shows the name and distance of the very place its matrix points to, within a tenth of a degree', async () => {
  const canvas = recordCanvas();
  try {
    const v = view();
    v.camera.position.set(Number.NaN, 0, 0);
    const { mod } = await shown(v), mesh = mod.system!.meshes[2]!, cell = mesh.geometry.getAttribute('aCell'), m = new Matrix4(), at = new Vector3(), tip = new Vector3();
    assert.equal(mesh.count, ARROW_COUNT);
    const seen = new Set<string>();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      tip.set(1, 0, 0).transformDirection(m);
      const site = WAYFINDING_SITES.find((s) => Math.hypot(s.x - at.x, s.z - at.z) < 1e-3)!, key = Math.round(cell.getX(i) * ATLAS_W) + ',' + Math.round(-cell.getY(i) * ATLAS_H), words = canvas.cells.get(key)!.map((w) => w.t);
      const target = Object.values(TARGETS).find((t) => t.name === words[0])!, dx = target.x - site.x, dz = target.z - site.z, d = Math.hypot(dx, dz);
      assert.equal(words[1], target.english);
      assert.equal(words[2], Math.round(d / 10) * 10 + 'm', site.id + ' ' + target.name);
      const off = (Math.acos(Math.min(1, (tip.x * dx + tip.z * dz) / d)) * 180) / Math.PI;
      assert.ok(off < 0.1 && Math.abs(tip.y) < 1e-6, site.id + ' ' + target.name + ' is off by ' + off.toFixed(2) + ' degrees');
      seen.add(site.id + target.name);
    }
    assert.equal(seen.size, ARROW_COUNT);
    mod.dispose();
  } finally { canvas.restore(); }
});

test('09. one canvas of 2048 x 1024: a cell for every arrow, none overlaps, and names, distance and chevron keep out of each other', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, ['2048x1024']);
    assert.equal(canvas.texts.length, ARROW_COUNT * 3);
    const parts = WAYFINDING_ARROWS.map(cellOf);
    parts.forEach(([x, y, w, h], i) => {
      assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_W && y + h <= ATLAS_H, 'cell ' + i);
      for (const [a, b, c, d] of parts.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'cell ' + i + ' overlaps');
    });
    for (const a of WAYFINDING_ARROWS) {
      const [x, y] = cellOf(a), [name, english, far] = canvas.cells.get(x + ',' + y)!, chevron = canvas.tips.get(x + ',' + y)!;
      assert.deepEqual([name!.t, english!.t, far!.t], [a.name, a.english, a.label]);
      assert.ok(name!.x + name!.width <= far!.x - far!.width && far!.x < TIP_X, a.name);
      assert.ok(name!.y + name!.px / 2 <= english!.y - english!.px / 2 + 1 && english!.y + english!.px / 2 < CELL_H - 8, a.name + ': the lines touch');
      assert.ok(chevron.length === 3 && chevron.every(([u]) => u! > TIP_X && u! < CELL_W) && chevron[1]![0]! > chevron[0]![0]!, 'the chevron points to the right');
    }
    mod.dispose();
  } finally { canvas.restore(); }
  assert.equal(createWayfindingAtlas().painted, false, 'without a canvas plain crimson stands in');
});

test('10. the colours of the university: crimson #8B0029, ivory #F6F1E7 and brass #B98D45, in the paint and on the metal', async () => {
  assert.deepEqual([CRIMSON, IVORY, BRASS], ['#8B0029', '#F6F1E7', '#B98D45']);
  const canvas = recordCanvas();
  try { const { mod } = await shown(); assert.deepEqual([...canvas.colors].sort(), [CRIMSON, IVORY, BRASS].sort()); mod.dispose(); } finally { canvas.restore(); }
  const craft = text('src/places/ku_campus_wayfinding/craft.ts');
  assert.ok(craft.includes('CRIMSON: Finish = { hex: 0x8b0029') && craft.includes('BRASS: Finish = { hex: 0xb98d45'));
  // The shader tells ivory from the two others by its green channel.
  const green = (c: string): number => new Color(c).g;
  assert.ok(green(CRIMSON) < IVORY_GREEN[0] && green(BRASS) < IVORY_GREEN[0] && green(IVORY) > IVORY_GREEN[1]);
});

// ---- places on the map

test('11. walls, doors, carriageways, crossings, stairs, openings, water, walking lines and pitches stay free, on level ground', () => {
  assert.deepEqual([MIN_WALL_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_CROSSING_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MIN_SPOT_CLEARANCE_M], [1.6, 3.5, 1.5, 1.5, 3, 1.5, 2.5, 3.5]);
  assert.ok(HOLES.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000 && DRIVE.length > 1000);
  for (const s of WAYFINDING_SITES) assert.deepEqual(problems(s), [], s.id);
});

test('12. mutation: the checks of the map notice a bad spot of every kind', () => {
  const at = (x: number, z: number): string[] => problems({ x, z }), middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(at(-166, -140).includes('at a wall'));
  assert.ok(at(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(at(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(at(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(at(-60, -45).includes('at an opening'));
  assert.ok(at(-57, 80).includes('at water'));
  const slopes = WAYFINDING_SITES.flatMap((s) => [-20, -10, 10, 20].flatMap((a) => [-20, -10, 10, 20].map((b) => ({ x: s.x + a, z: s.z + b })))).filter((s) => relief(s) > MAX_RELIEF_M);
  assert.ok(slopes.length > 0 && slopes.every((s) => problems(s).includes('on a slope')));
  const door = ix.footprints.in(-400, -400, 100, 300).flatMap((f) => doorways(ix, f))[0]!, u = (door.u0 + door.u1) / 2;
  assert.ok(at(door.f.x + door.f.rx * u + door.f.nx * 3, door.f.z + door.f.rz * u + door.f.nz * 3).includes('before a door'));
  for (const s of WAYFINDING_SITES) assert.ok(at(...s.fork).includes('on a walking line'), s.id + ' pushed onto its fork');
});

test('13. every post stays off the ground that the models of 중앙광장, 정문 and 본관 cover, and off the outdoor floors of all landmarks', () => {
  assert.ok(LANDMARKS.size >= 20 && FLOORS.length > 100 && doors >= 30, LANDMARKS.size + ' landmarks, ' + FLOORS.length + ' floors, ' + doors + ' doors');
  for (const s of WAYFINDING_SITES) assert.deepEqual(inModels(s), [], s.id);
  for (const l of MODELS) assert.ok(inModels({ x: l.origin[0]!, z: l.origin[2]! }).includes(l.id), l.id);
});

test('14. trees, lamps, benches, beds, every other module, every spot that answers E, missions and bus lines keep their distance', () => {
  for (const name of ['ku_night_facade_uplights', 'campus_art_sculptures', 'campus_poster_pillars', 'ku_college_monoliths', 'ku_ceremonial_flags', 'campus_photo_frames', 'campus_boards', 'campus_monuments', 'campus_clocks', 'campus_viewpoints', 'campus_history_walk', 'campus_terraces', 'landmark_craft', 'water_craft']) assert.ok(drew.has('places/' + name), name + ' was asked');
  assert.ok(drew.size >= 45 && SPOTS.length > 150 && SPOTS.every((q) => q.at.every(Number.isFinite)), drew.size + ' modules, ' + SPOTS.length + ' spots');
  assert.ok(contentPoints().length > 2000);
  for (const source of ['city', 'drawn', 'content', 'spot']) assert.ok(WAYFINDING_SITES.some((s) => field.nearest(s, new RegExp('^' + source)).d < 16), 'no ' + source + ' near any post: the check would be empty');
  for (const s of WAYFINDING_SITES) assert.deepEqual(field.against(s), [], s.id);
  // The arrows reach out over the base, but not as far as anything may stand.
  assert.ok(PLATE.tip < BASE_R_M + Math.min(MIN_WALL_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M));
  // From the whole lists, without the grid.
  for (const s of WAYFINDING_SITES) {
    for (const q of SPOTS) assert.ok(Math.hypot(q.at[0] - s.x, q.at[1] - s.z) - BASE_R_M >= 3.5, s.id + ' and ' + q.id);
    for (const q of [...PILLAR_SITES, ...MONOLITH_SITES, ...FLAG_SITES, ...PHOTO_FRAME_SITES, ...BOARD_SITES, ...PLAZA_SITES, ...HERO_SITES, ...SCULPTURE_SITES, ...B5_SITES]) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) - BASE_R_M > 2.5, s.id + ' and ' + q.id);
  }
});

test('15. mutation: a post that is moved onto a neighbour is noticed, whichever neighbour it is', () => {
  for (const [what, x, z] of MUTANTS) { const found = field.against({ x, z }); assert.ok(found.some((q) => what.test(q)), what + ' finds only ' + found.slice(0, 5).join(', ')); }
});

test('16. no collision mesh of a landmark reaches a post', { skip: collisionFiles > 0 ? false : 'the collision meshes of public/assets are not there' }, () => {
  assert.ok(collisionFiles >= 41, collisionFiles + ' files');
  for (const s of WAYFINDING_SITES) assert.deepEqual(field.against(s).filter((q) => q.startsWith('collision')), [], s.id);
});

test('17. the base meets the drawn ground within 2 cm all around, reaches into it, and the sheet lies on top of it', async () => {
  const { mod } = await shown(), [ground, post] = mod.system!.meshes, at = post!.geometry.getAttribute('position'), sheet = ground!.geometry.getAttribute('position'), index = new Uint32BufferAttribute(buildSheets((x, z) => world.ground(x, z)!.y).index!.array, 1);
  for (const { site, y, slope } of mod.system!.placements) {
    for (let i = 0; i < 64; i++) {
      const [u, v] = [BASE_R_M * Math.sin((i * Math.PI) / 32), BASE_R_M * Math.cos((i * Math.PI) / 32)], gap = y + groundShift(slope, u, 0, v) - drawnAt(site.x + u, site.z + v)!.y;
      assert.ok(Math.abs(gap) <= 0.02, site.id + ' misses the ground by ' + gap.toFixed(3));
    }
    let bottom = 0;
    for (let i = 0; i < at.count; i++) if (at.getY(i) < 0) { bottom++; const [u, v] = [at.getX(i), at.getZ(i)], over = y + at.getY(i) + groundShift(slope, u, at.getY(i), v) - drawnAt(site.x + u, site.z + v)!.y; assert.ok(over < -0.1, site.id + ': air below the base, ' + over.toFixed(3)); }
    assert.ok(bottom >= 20);
    // Not only the corners of the sheet: a kerb or the edge of a path may cross its triangles.
    for (let k = site.index * POOL_INDICES; k < (site.index + 1) * POOL_INDICES; k += 3) for (const [p, q] of [[1, 0], [0, 1], [0, 0], [0.5, 0.5], [0.5, 0], [0, 0.5], [0.33, 0.33], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2]] as const) {
      const [a, b, c] = [0, 1, 2].map((j) => new Vector3().fromBufferAttribute(sheet, index.getX(k + j))) as [Vector3, Vector3, Vector3], on = a.multiplyScalar(p).addScaledVector(b, q).addScaledVector(c, 1 - p - q), over = on.y - drawnAt(on.x, on.z)!.y;
      assert.ok(over > 0.002 && over < 0.03, site.id + ': sheet ' + over.toFixed(4));
    }
  }
  // Mutation: somewhere the ground leans so much that the base would show it without groundShift().
  assert.ok(mod.system!.placements.some(({ slope }) => Math.hypot(...slope) * BASE_R_M > 0.015));
  assert.deepEqual([groundShift([1, 0], 1, COURSE_M, 0), groundShift([0, 1], 0, HUG_M, 1)], [1, 0], 'the upper step is level');
  mod.dispose();
});

test('18. on a steady slope the lower step follows the ground exactly, and without ground the module still starts', () => {
  const v = view(), rise = (x: number, z: number): number => 40 + 0.05 * x - 0.03 * z;
  const system = new WayfindingSystem({ scene: v.scene, camera: v.camera, world: { ground: (x: number, z: number) => ({ y: rise(x, z), surface: 'stone' }), terrainHeight: rise } } as never);
  for (const { site, y, slope } of system.placements) for (let i = 0; i < 24; i++) { const [u, w] = [BASE_R_M * Math.sin(i), BASE_R_M * Math.cos(i)]; assert.ok(Math.abs(y + groundShift(slope, u, 0, w) - rise(site.x + u, site.z + w)) < 1e-6, site.id); }
  system.dispose();
  const none = new WayfindingSystem({ scene: v.scene, camera: v.camera, world: { ground: () => null, terrainHeight: () => Number.NaN } } as never);
  assert.ok(none.placements.every((p) => p.y === 0 && p.matrix.elements.every(Number.isFinite)));
  none.dispose();
});

// ---- look

test('19. budget: three draw calls, below 10,000 triangles in all, no light, no shadow casting, no collider, and no port besides scene, world, camera, environment and the fonts', async () => {
  const v0 = view();
  v0.camera.position.set(Number.NaN, 0, 0);
  const { v, mod } = await shown(v0), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 3 && meshes.length === 3);
  let drawables = 0, triangles = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh && o.receiveShadow, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
    triangles += (o.count * (o.geometry.index?.count ?? o.geometry.getAttribute('position').count)) / 3;
  });
  assert.equal(drawables, 3);
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount, stats.colliderCount, stats.visiblePosts], [3, 0, 0, 12]);
  assert.ok(triangles <= 10_000 && MAX_TRIANGLES === 10_000, triangles + ' triangles');
  assert.deepEqual([stats.totalTriangles, stats.visibleTriangles], [triangles, triangles]);
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  assert.deepEqual([mod.tick, mod.frame!.ui, mod.reset], [undefined, undefined, undefined], 'no E and no HUD');
  mod.dispose();
  assert.deepEqual([...v.touched].filter((k) => k !== 'assets'), [], 'neither physics nor input, HUD, events or save');
});

test('20. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrices of the instances take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
    for (const a of Object.values(m.geometry.attributes)) assert.ok(a.array.length > 0 && Array.from(a.array).every(Number.isFinite), m.name);
    assert.ok(Object.keys(m.geometry.attributes).length + 4 <= 16, m.name);
  }
  mod.dispose();
});

test('21. post and arrow: outward faces, a granite base, 3.12 m high, and nothing but the arrows reaches beyond the base', async () => {
  const { mod } = await shown(), [, post, arrow] = mod.system!.meshes, at = post!.geometry.getAttribute('position');
  let top = 0;
  for (let i = 0; i < at.count; i++) { const y = at.getY(i); top = Math.max(top, y); assert.ok(Math.hypot(at.getX(i), at.getZ(i)) <= BASE_R_M + 1e-6 && y >= -SKIRT_M - 1e-6); }
  assert.ok(Math.abs(top - HEIGHT_M) < 1e-6);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()], m = new Vector3();
  for (const g of [post!.geometry, arrow!.geometry]) {
    const p = g.getAttribute('position'), q = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) assert.ok(Math.abs(Math.hypot(q.getX(i), q.getY(i), q.getZ(i)) - 1) < 1e-3, g.name + ' normal ' + i);
    for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); m.fromBufferAttribute(q, i).add(new Vector3().fromBufferAttribute(q, i + 1)).add(new Vector3().fromBufferAttribute(q, i + 2)); b.cross(c); assert.ok(b.length() > 1e-9 && b.dot(m) > 0, g.name + ' ' + i); }
  }
  // At every angle a collar stays outside of the pole, whose corners reach POLE_R_M.
  assert.ok(COLLAR_R_M * Math.cos(Math.PI / 10) > POLE_R_M);
  mod.dispose();
});

test('22. the arrows of a post hang one above the other at 2.05, 2.28, 2.51 and 2.74 m without touching, clear of heads and below the ring', async () => {
  assert.deepEqual([...TIER_Y_M], [2.05, 2.28, 2.51, 2.74]);
  const { mod } = await shown(), p = mod.system!.meshes[2]!.geometry.getAttribute('position');
  let low = 0, high = 0, reach = 0;
  for (let i = 0; i < p.count; i++) { low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); reach = Math.max(reach, Math.hypot(p.getX(i), p.getZ(i))); }
  assert.ok(Math.abs(reach - PLATE.tip) < 1e-3);
  for (const { site, y, arrows } of mod.system!.placements) {
    const at = arrows.map((a) => new Vector3().setFromMatrixPosition(a.matrix).y - y);
    at.forEach((h, i) => assert.ok(Math.abs(h - TIER_Y_M[i]!) < 1e-6 && Math.abs(arrows[i]!.arrow.y - TIER_Y_M[i]!) < 1e-9, site.id));
    for (let i = 1; i < at.length; i++) assert.ok(at[i]! + low - (at[i - 1]! + high) > 0.04, site.id + ': arrows touch');
    assert.ok(at[0]! + low > 1.9 && at.at(-1)! + high < RING.y - 0.02, site.id);
  }
  mod.dispose();
});

test('23. both sides of a plate read from left to right, the chevron follows the point, and no neighbouring cell bleeds in', async () => {
  const { mod } = await shown(), g = mod.system!.meshes[2]!.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv'), look = g.getAttribute('aLook');
  const sides = new Map<number, { x: number; y: number; u: number; v: number }[]>();
  for (let i = 0; i < p.count; i++) if (look.getW(i) === 0) { const s = n.getZ(i); assert.ok(Math.abs(s) === 1 && Math.abs(p.getZ(i) - s * PLATE.halfT) < 1e-6); sides.set(s, [...(sides.get(s) ?? []), { x: p.getX(i), y: p.getY(i), u: uv.getX(i) * ATLAS_W, v: (1 - uv.getY(i)) * ATLAS_H }]); }
  assert.deepEqual([...sides.keys()].sort(), [-1, 1]);
  for (const [s, corners] of sides) {
    assert.equal(corners.length, 9);
    for (const q of corners) { assert.ok(q.u >= 0 && q.u <= CELL_W - 1 + 1e-6 && q.v >= 1 - 1e-6 && q.v <= CELL_H - 1 + 1e-6); assert.ok((q.y > 0 ? q.v < 10 : q.y < 0 ? q.v > CELL_H - 10 : true), 'not upside down'); }
    // Seen from the front +x lies to the right, from behind to the left.
    const plate = corners.slice(0, 6), [first, last] = [plate.reduce((a, b) => (b.u < a.u ? b : a)), plate.reduce((a, b) => (b.u > a.u ? b : a))];
    assert.ok((last.x - first.x) * s > 0.9 && Math.abs(last.u - TIP_X) < 1e-3 && first.u < 1e-3, 'side ' + s + ' is mirrored');
    const tip = corners.slice(6), end = tip.reduce((a, b) => (b.x > a.x ? b : a));
    assert.ok(Math.abs(end.x - PLATE.tip) < 1e-6 && end.u === Math.max(...tip.map((q) => q.u)) && tip.every((q) => q === end || Math.abs(q.u - TIP_X) < 1e-3), 'the chevron points to the tip');
  }
  mod.dispose();
});

/** What these tests look at in a node of a shader. */
interface Shader { readonly op?: string; readonly aNode?: Shader; readonly bNode?: Shader; readonly components?: string; readonly node?: Shader; readonly isUniformNode?: boolean; readonly value?: unknown }
/** Everything that is multiplied in the outermost product. */
const factorsOf = (n: Shader): Shader[] => (n.op === '*' ? [...factorsOf(n.aNode!), ...factorsOf(n.bNode!)] : [n]);

test('24. from night 0.40 on ring, letters and ground glow without a light source, at full strength from 0.70, and nothing by day', async () => {
  const { v, mod } = await shown(), lights = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().lights; };
  assert.deepEqual([LIGHTS_ON_AT, LIGHTS_FULL_AT], [0.4, 0.7]);
  for (const dark of [0, 0.2, 0.399, -1, Number.NaN]) assert.equal(lights(dark), 0, String(dark));
  assert.ok(lights(0.4) > 0.2, 'on at 0.40 itself');
  let last = 0;
  for (let n = 0.4; n <= 1; n += 0.02) { assert.ok(lights(n) >= last); last = lights(n); }
  assert.ok(lights(0.6) < 1);
  assert.deepEqual([lights(0.7), lights(1), lights(9), lights(0), lightStrength(1)], [1, 1, 1, 0, 1]);
  const [ground, post] = mod.system!.meshes;
  // In every shader the strength of the lights multiplies the whole glow, so that nothing of it is left by day.
  for (const m of mod.system!.meshes) {
    const strengths = factorsOf((m.material as unknown as { emissiveNode: Shader }).emissiveNode).filter((n) => n.components === 'x' && n.node?.isUniformNode && n.node.value instanceof Vector2);
    assert.equal(strengths.length, 1, m.name + ' glows by day');
    v.environment.night = 1; mod.frame!.animate!(FRAME);
    assert.equal((strengths[0]!.node!.value as Vector2).x, 1, m.name);
    v.environment.night = 0; mod.frame!.animate!(FRAME);
    assert.equal((strengths[0]!.node!.value as Vector2).x, 0, m.name);
  }
  const light = post!.geometry.getAttribute('aLight'), at = post!.geometry.getAttribute('position');
  let glowing = 0;
  for (let i = 0; i < light.count; i++) if (light.getX(i) > 0) { glowing++; assert.ok(Math.abs(at.getY(i) - RING.y) < 0.03 && Math.hypot(at.getX(i), at.getZ(i)) <= RING.r + 1e-6, 'only the ring shines by itself'); }
  assert.ok(glowing > 50);
  assert.ok(spillAt(2.8) > 0.4 && spillAt(1) < 0.05 && spillAt(3) === 0);
  // The pool is brightest at the base and has faded out at its edge.
  const part = ground!.geometry.getAttribute('aPart'), p = ground!.geometry.getAttribute('position');
  for (let i = 0; i < part.count; i++) { const s = WAYFINDING_SITES[Math.floor((i * SITE_COUNT) / part.count)]!, r = Math.hypot(p.getX(i) - s.x, p.getZ(i) - s.z); if (r > BASE_R_M + POOL_REACH_M - 1e-3) assert.ok(part.getX(i) < 1e-6 && part.getY(i) < 1e-6); if (r < BASE_R_M) assert.ok(part.getX(i) > 0.3 && part.getY(i) > 0.99); }
  mod.dispose();
});

// ---- at run time

test('25. posts beyond 120 m on the ground plane are left out, and the others keep their place, slope, arrows, lettering and sheet', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const { v, mod } = await shown(), system = mod.system!, [ground, posts, arrows] = system.meshes, m = new Matrix4(), at = new Vector3(), sheet = ground!.geometry.getAttribute('position');
  for (const s of WAYFINDING_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const want = WAYFINDING_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 120), signs = want.flatMap((q) => WAYFINDING_ARROWS.filter((a) => a.site === q));
    assert.equal(want.includes(s), on);
    assert.deepEqual(system.visiblePosts.map((p) => p.site.id), want.map((q) => q.id));
    assert.deepEqual([ground!.count, posts!.count, arrows!.count], [want.length > 0 ? 1 : 0, want.length, signs.length]);
    assert.ok(system.meshes.every((q) => q.visible === want.length > 0));
    want.forEach((q, i) => {
      posts!.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      const { slope, y } = system.placements[q.index]!, lean = posts!.geometry.getAttribute('aSlope');
      assert.ok(Math.hypot(at.x - q.x, at.z - q.z) < 1e-3, q.id);
      assert.ok(Math.abs(lean.getX(i) - slope[0]) < 1e-6 && Math.abs(lean.getY(i) - slope[1]) < 1e-6);
      for (const mesh of system.meshes) assert.ok(mesh.boundingBox!.containsPoint(at.set(q.x + PLATE.tip, y + HEIGHT_M, q.z)) && mesh.boundingSphere!.containsPoint(at), q.id + ' is in the box');
      const index = ground!.geometry.index!;
      for (let k = i * POOL_INDICES; k < (i + 1) * POOL_INDICES; k++) assert.ok(Math.hypot(sheet.getX(index.getX(k)) - q.x, sheet.getZ(index.getX(k)) - q.z) < BASE_R_M + POOL_REACH_M + 1e-3, q.id + ' has the sheet of another post');
    });
    assert.deepEqual([ground!.geometry.drawRange.start, ground!.geometry.drawRange.count], [0, want.length * POOL_INDICES]);
    signs.forEach((a, i) => {
      arrows!.getMatrixAt(i, m);
      at.set(1, 0, 0).transformDirection(m);
      const cell = arrows!.geometry.getAttribute('aCell'), [x, y] = cellOf(a);
      assert.ok(Math.hypot(at.x - Math.cos(a.yaw), at.z + Math.sin(a.yaw)) < 1e-5, a.name);
      assert.ok(Math.abs(cell.getX(i) * ATLAS_W - x) < 1e-3 && Math.abs(-cell.getY(i) * ATLAS_H - y) < 1e-3, a.name);
    });
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleTriangles === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visiblePosts, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('26. a frame allocates nothing, also while posts come and go and night falls, and nothing is sent to the graphics card while all stays the same', async () => {
  // Otherwise V8 may leave out short-lived objects here that a browser does make.
  setFlagsFromString('--no-turbo-escape');
  const { v, mod } = await shown(), { stream, animate } = mod.frame!, near = WAYFINDING_SITES[0]!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) { v.camera.position.x = i % 1000 ? near.x : 4000; v.camera.position.z = near.z; v.environment.night = i % 1000 ? 1 : 0; } stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  const [ground, posts, arrows] = mod.system!.meshes, versions = (): number[] => [ground!.geometry.index!.version, posts!.instanceMatrix.version, arrows!.instanceMatrix.version, (arrows!.geometry.getAttribute('aCell') as InterleavedBufferAttribute).data.version];
  const before = versions();
  for (let i = 0; i < 10; i++) { v.camera.position.y = i; stream!(FRAME); }
  assert.deepEqual(versions(), before);
  v.camera.position.x = v.camera.position.x === near.x ? 4000 : near.x;
  stream!(FRAME);
  assert.ok(versions().every((n, i) => n > before[i]!), 'a change reaches the graphics card');
  mod.dispose();
});

test('27. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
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
  assert.ok(system.isDisposed && system.stats().visiblePosts === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  // Shut down while the fonts are on their way: nothing may appear afterwards.
  mod.dispose();
  const late = mod.init();
  mod.dispose();
  await late;
  assert.ok(mod.system === null && v.scene.children.length === 0, 'nothing comes late');
});

/** A page with a list of fonts, for as long as the callback runs. */
async function withFonts(f: (fonts: EventTarget & { add(face: unknown): void; check(): boolean }, faces: { status: string; family: string }[], canvas: Painted) => Promise<void>): Promise<void> {
  const canvas = recordCanvas(), faces: { status: string; family: string }[] = [], had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fonts = Object.assign(new EventTarget(), { [Symbol.iterator]: () => faces[Symbol.iterator](), add: (face: unknown) => { faces.push(face as { status: string; family: string }); }, check: () => false });
  Object.defineProperty(globalThis, 'document', { value: { fonts }, configurable: true, writable: true });
  try { await f(fonts, faces, canvas); }
  finally { if (had) Object.defineProperty(globalThis, 'document', had); else delete (globalThis as { document?: unknown }).document; canvas.restore(); }
}

test('28. the arrows are lettered once more when the font of the game has arrived, and nothing listens after dispose()', async () => {
  await withFonts(async (fonts, faces, canvas) => {
    let listening = 0;
    const [on, off] = [fonts.addEventListener.bind(fonts), fonts.removeEventListener.bind(fonts)];
    fonts.addEventListener = (...a: Parameters<typeof on>) => { listening++; on(...a); };
    fonts.removeEventListener = (...a: Parameters<typeof off>) => { listening--; off(...a); };
    const { mod } = await shown(), once = canvas.texts.length, map = (mod.system!.meshes[2]!.material as MeshStandardMaterial).map!, version = map.version;
    assert.equal(listening, 1);
    assert.ok([...canvas.fonts].every((q) => q.includes('anam-sign-gothic')));
    faces.push({ status: 'loaded', family: 'anam-sign-black' }, { status: 'loading', family: 'anam-sign-gothic' });
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once, 'the right one is still missing');
    faces.push({ status: 'loaded', family: '"anam-sign-gothic"' });
    fonts.dispatchEvent(new Event('loadingdone'));
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.deepEqual([canvas.texts.length, map.version, listening], [once * 2, version + 1, 0]);
    mod.dispose();
    faces.length = 0;
    const later = await shown(), drawnThen = canvas.texts.length;
    assert.equal(listening, 1);
    later.mod.dispose();
    assert.equal(listening, 0);
    faces.push({ status: 'loaded', family: 'anam-sign-gothic' });
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, drawnThen);
  });
});

test('29. init() asks loadSignFonts() for the fonts first, so that the first picture already has them and nobody has to listen', async () => {
  await withFonts(async (_fonts, faces, canvas) => {
    const page = globalThis as { FontFace?: unknown }, had = page.FontFace, asked: string[] = [];
    page.FontFace = class { readonly family: string; status = 'unloaded'; constructor(family: string) { this.family = family; } async load(): Promise<unknown> { this.status = 'loaded'; return this; } };
    try {
      const v = view(), assets = { has: (id: string) => id.startsWith('city.font.'), load: async (id: string) => { asked.push(id); return new ArrayBuffer(8); } };
      const mod = createKuCampusWayfinding({ scene: v.scene, camera: v.camera, environment: v.environment, world, assets } as unknown as Services);
      await mod.init();
      assert.ok(asked.includes('city.font.gothic') && faces.length === asked.length && fontsArrived());
      assert.equal(canvas.texts.length, ARROW_COUNT * 3, 'painted once');
      mod.dispose();
    } finally { if (had === undefined) delete page.FontFace; else page.FontFace = had; }
  });
});

// ---- wiring

test('30. the wiring adds the module right after kuCollegeMonoliths and warms its meshes together, and nothing else', () => {
  const patch = text('patches/w28_ku_campus_wayfinding_wiring.patch'), lines = patch.split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts', '+++ b/src/render/detail_warmup.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [4, 2]);
  const line = "import { createModule as kuCampusWayfinding } from '../places/ku_campus_wayfinding/module.ts';";
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('kuCollegeMonoliths, ', 'kuCollegeMonoliths, kuCampusWayfinding, '));
  assert.equal(plus[2], "  ['ku_campus_wayfinding', always],");
  assert.equal(plus[3], minus[1]!.replace("'ku_college_monoliths',", "'ku_college_monoliths', 'ku_campus_wayfinding',"));
  assert.ok(plus[1] !== minus[0] && plus[3] !== minus[1]);
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts');
  if (modules.includes('kuCampusWayfinding')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /kuCollegeMonoliths, kuCampusWayfinding,/);
    assert.ok(isDeferredDetailRoot(Object.assign(new Scene(), { name: MODULE_NAME })));
    assert.equal(warmup.split("'ku_campus_wayfinding'").length, 3, 'once in DEFERRED and once in REVEALED_TOGETHER');
  } else if (modules.includes(minus[0]!) && warmup.includes(minus[1]!)) {
    // On files of their own, so that the check needs no repository.
    const dir = mkdtempSync(join(tmpdir(), 'wayfinding-'));
    try {
      for (const [rel, body] of [['src/app/modules.ts', modules], ['src/render/detail_warmup.ts', warmup]] as const) { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), body); }
      writeFileSync(join(dir, 'wiring.patch'), patch);
      execFileSync('git', ['apply', 'wiring.patch'], { cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
      assert.ok(readFileSync(join(dir, 'src/app/modules.ts'), 'utf8').includes('kuCollegeMonoliths, kuCampusWayfinding, kuCeremonialFlags,'));
      assert.equal(readFileSync(join(dir, 'src/render/detail_warmup.ts'), 'utf8').split("'ku_campus_wayfinding'").length - 1, 2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  } else assert.fail('the patch no longer fits');
});
