/**
 * GameModule ku_campus_props_b8 against the real map, the ground that the city generator really draws, the walking lines and lanes of nav.bin, the
 * modules around it and mock models. The checks of the map need public/data/world.json and nav.bin, those of the models the files under
 * public/assets. Both are skipped where the files are not there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { PerformanceObserver } from 'node:perf_hooks';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, doorways, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { TREES } from '../../src/city/props/trees.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { STOPS as SHUTTLE_STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { BOARDS } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { ALLEY_SITES, EXTENTS as ALLEY_EXTENTS } from '../../src/places/anam_alley_craft/sites.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { HALF_D_M as PATIO_D, HALF_W_M as PATIO_W, PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { CROSSWALK_SITES } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { BANNER_SITES } from '../../src/places/anam_street_banners/sites.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { HALF_M as SCULPTURE_HALF, SCULPTURE_SITES } from '../../src/places/campus_art_sculptures/sites.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES, HALF_D_M as BOARD_D, HALF_W_M as BOARD_W } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES, HALF_D_M as STAGE_D, HALF_W_M as STAGE_W } from '../../src/places/campus_busking/sites.ts';
import { HALF_D_M as CAT_D, HALF_W_M as CAT_W, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES as FAIR_SITES, HALF_D_M as FAIR_D, HALF_W_M as FAIR_W } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { HALF_D_M as PANEL_D, HALF_W_M as PANEL_W, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { CAMERA_V_M, HALF_D_M as FRAME_D, HALF_W_M as FRAME_W, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { BASE_R_M as PILLAR_R, PILLAR_SITES } from '../../src/places/campus_poster_pillars/sites.ts';
import { FOOTPRINTS as SPORT_FOOTPRINTS, PROP_SITES as SPORT_SITES } from '../../src/places/campus_sports_craft/index.ts';
import { TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { HALF_D_M as VIEW_D, HALF_W_M as VIEW_W, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import {
  BELL_SITES, CampusPropsSystem, CHESS_SITES, createKuCampusPropsB8, createModule, CULL_DISTANCE_M, FOUNTAIN_SITES, MAX_GAP_M, MAX_RELIEF_M, MAX_SLOPE, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M,
  MIN_HOLE_CLEARANCE_M, MIN_MODULE_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SHOP_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALL_CLEARANCE_M,
  MIN_WATER_CLEARANCE_M, MODULE_NAME, pointOf, PROP_KINDS, PROP_SITES, PROPS, seat, TOTEM_SITES,
} from '../../src/places/ku_campus_props_b8/index.ts';
import type { KuCampusPropsB8Module, PropKind, PropSite, PropZone } from '../../src/places/ku_campus_props_b8/index.ts';
import { BASE_RADIUS_M as FLAG_R, FLAG_SITES, POLE_SPACING_M } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { HALF_D_M as STONE_D, HALF_W_M as STONE_W, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { PROP_SITES as HERO_PROP_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { shopFiles } from '../city/helpers.ts';

type P2 = readonly [number, number];
type Ring = readonly (readonly number[])[];
type Stand = Pick<PropSite, 'x' | 'z' | 'yaw'>;
type Body = Pick<PropSite, 'kind' | 'x' | 'z' | 'yaw'>;
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');

// ---- the map, where its files are there

/** 참살이길 has raised pavements of 4.4 m according to the shop survey. The public mirror comes without it, so this one record stands in for it there. */
const surveyed = shopFiles();
const STREET: ShopFile = {
  area: 'chamsari-street', note: '', items: [], buildings: [], shops: [],
  streets: [{ road: '183895344', walk: 4.4, paving: 'stonePaving', pavingColour: '#ffffff', gutter: 0.5, lines: null, survey: null, flag: 'assumed' }],
};
/** Without the survey both cities are looked at: the generated one with the raised pavement of 참살이길 and the one without it. */
const CITIES: readonly (readonly ShopFile[])[] = surveyed.length > 0 ? [surveyed, [STREET]] : [[STREET], []];
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
interface RealMap {
  readonly file: WorldFile; readonly world: WorldQuery; readonly ix: CityIndex; readonly cities: readonly CityIndex[];
  readonly stairs: readonly Way[]; readonly drive: readonly Way[]; readonly crossings: readonly Way[]; readonly lanes: readonly Way[]; readonly walks: readonly Way[]; readonly paths: readonly Way[]; readonly wet: WorldFile['areas'];
}

async function readMap(): Promise<RealMap | null> {
  if (!['world.json', 'nav.bin'].every((f) => existsSync(new URL('public/data/' + f, ROOT)))) return null;
  const { file, world } = await import('../world/load.ts'), { nav } = world;
  const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
  const node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!], walks: Way[] = [], lanes: Way[] = [];
  // nav.bin holds the middle of each carriageway with half its width; traffic uses all of it at most.
  for (let e = 0; e < nav.edgeCount; e++) {
    const flags = nav.edgesU[e * 8 + 5]!, q: Way = { a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: nav.edgesF[e * 8 + 3]! };
    if (flags & NavEdgeFlag.Walk) walks.push(q);
    if (flags & NavEdgeFlag.Drive) lanes.push(q);
  }
  const cities = CITIES.map((shops) => new CityIndex(withSurveyed(cityData(world, shops))));
  return {
    file, world, ix: cities[0]!, cities, walks, lanes, stairs: waysOf(file.roads.filter((r) => r.kind === 'steps')), paths: waysOf(file.roads.filter((r) => ['footway', 'path', 'pedestrian', 'sidewalk', 'cycleway'].includes(r.kind) && !r.tunnel)),
    drive: waysOf(file.roads.filter((r) => r.drive && !r.tunnel)), crossings: waysOf(file.roads.filter((r) => r.kind === 'crossing')), wet: file.areas.filter((a) => /water|river|fountain/.test(a.kind)),
  };
}
const map = await readMap();
const onMap = (name: string, f: (m: RealMap) => void | Promise<void>): void => { test(name, { skip: map ? false : 'public/data is not there' }, () => f(map!)); };

/** Ground of the runtime checks: the real one, or a gentle slope. */
const slope = { ground: (x: number, z: number) => ({ y: 10 + 0.01 * x - 0.008 * z, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }), terrainHeight: (x: number, z: number) => 10 + 0.01 * x - 0.008 * z } as unknown as WorldQuery;
const anyWorld = map?.world ?? slope;

// ---- geometry, written out here so that the module does not check itself

const inRing = (x: number, z: number, ring: Ring): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
    if (az! > z !== bz! > z && x < ((bx! - ax!) * (z - az!)) / (bz! - az!) + ax!) inside = !inside;
  }
  return inside;
};
/** The point of a segment that is closest to another point. */
const foot = (x: number, z: number, a: readonly number[], b: readonly number[]): P2 => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return [a[0]! + t * dx, a[1]! + t * dz];
};
const segmentDistance = (x: number, z: number, a: readonly number[], b: readonly number[]): number => { const [u, v] = foot(x, z, a, b); return Math.hypot(x - u, z - v); };
const middleOf = (r: Ring): P2 => [r.reduce((q, p) => q + p[0]!, 0) / r.length, r.reduce((q, p) => q + p[1]!, 0) / r.length];
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number => (inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity));
const closeTo = (s: Stand, ring: Ring, m = 12): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!);
  return s.x > Math.min(...xs) - m && s.x < Math.max(...xs) + m && s.z > Math.min(...zs) - m && s.z < Math.max(...zs) + m;
};
const at = (s: Stand, u: number, v: number): P2 => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
/** Grid over the whole footprint, at most this far apart, edges included. */
function plan(s: Body, gap = 0.1): P2[] {
  const { width: w, depth: d } = PROPS[s.kind], nu = Math.ceil(w / gap), nv = Math.ceil(d / gap), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(at(s, w * (i / nu - 0.5), d * (k / nv - 0.5)));
  return out;
}
/** Distance from a point to the footprint; 0 inside. */
function toBody(s: Body, x: number, z: number): number {
  const { width: w, depth: d } = PROPS[s.kind], sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - w / 2), Math.max(0, Math.abs(dx * sin + dz * cos) - d / 2));
}
/** Least distance from the footprint to a line, sampled every 0.1 m. */
function toLine(s: Body, a: P2, b: P2): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
  let least = Infinity;
  for (let i = 0; i <= n; i++) least = Math.min(least, toBody(s, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n));
  return least;
}
const nearWays = (s: Stand, list: readonly Way[], reach: number): Way[] => list.filter((q) => segmentDistance(s.x, s.z, q.a, q.b) - q.half < reach);
const edgeOf = (list: readonly Way[], x: number, z: number): number => list.reduce((d, q) => Math.min(d, segmentDistance(x, z, q.a, q.b) - q.half), Infinity);

/** The sides that people use: which way they lie from the middle, how far the ground before them is kept open, and that ground's name. */
const SIDES: Readonly<Record<PropKind, readonly (readonly [u: number, v: number, deep: number, name: string])[]>> = {
  drinking_fountain: [[0, 1, MIN_PASSAGE_M, 'the high basin'], [1, 0, 1.2, 'the low basin']],
  emergency_bell: [[0, 1, MIN_PASSAGE_M, 'the button']],
  bus_totem: [[0, 1, MIN_PASSAGE_M, 'the screen']],
  chess_table: [[1, 0, 1.2, 'the right stool'], [-1, 0, 1.2, 'the left stool'], [0, 1, 1.2, 'the board']],
};
/** Ground before a used side, over its whole width. */
function ahead(s: Body, [du, dv, deep]: readonly [number, number, number, string], f: (x: number, z: number, far: number) => void): void {
  const { width: w, depth: d } = PROPS[s.kind], [half, wide] = du ? [w / 2, d] : [d / 2, w];
  for (let i = -5; i <= 5; i++) for (let b = 0.1; b <= deep + 1e-9; b += 0.1) { const a = (wide * i) / 10, [x, z] = at(s, du ? du * (half + b) : a, du ? a : dv * (half + b)); f(x, z, b); }
}

// ---- the ground as it is drawn: the mesh of the city generator, and the pavers that hospital_district lays on it

type Corner = readonly [number, number, number];
interface Facet { readonly t: readonly [Corner, Corner, Corner]; readonly material: string }
const drawnCities = new Map<CityIndex, Map<string, Map<string, Facet[]>>>();
function facetsAt(ix: CityIndex, x: number, z: number): readonly Facet[] {
  let drawnChunks = drawnCities.get(ix);
  if (!drawnChunks) drawnCities.set(ix, (drawnChunks = new Map()));
  const [cx, cz] = [Math.floor(x / 128), Math.floor(z / 128)], key = cx + '_' + cz;
  let squares = drawnChunks.get(key);
  if (!squares) {
    drawnChunks.set(key, (squares = new Map()));
    const b = new Builder(chunkOrigin(ix, cx, cz), true);
    buildGround(ix, cx, cz, b, { ...NEAR, edging: true }, { vertices: [], indices: [] });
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
/** Topmost drawn surface at a point: absolute height and material. */
function drawnAt({ world }: RealMap, ix: CityIndex, x: number, z: number): { y: number; material: string } | null {
  let best: { y: number; material: string } | null = null;
  for (const { t: [a, b, c], material } of facetsAt(ix, x, z)) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, w = 1 - u - v;
    if (Math.min(u, v, w) < -1e-6) continue;
    const y = a[1] * u + b[1] * v + c[1] * w;
    if (!best || y > best.y) best = { y, material };
  }
  for (const g of GROUND) if (g.slot === 'paver' && inRing(x, z, g.ring)) { const y = world.terrainHeight(x, z) + g.lift; if (!best || y > best.y) best = { y, material: 'paver' }; }
  return best;
}
const PAVED: ReadonlySet<string> = new Set(['sidewalk', 'stonePaving', 'brickPaving', 'granite', 'asphalt', 'paver']);

// ---- the landmarks and the files of the deployed game, where they are there

/** Buildings and grounds of the landmark modules, as their builds describe them. */
interface Landmark { id: string; lane: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
async function landmarks(): Promise<Landmark[]> {
  const found = new Map<string, Landmark>(), places = new URL('src/places/', ROOT);
  const dig = (o: unknown, lane: string, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Landmark>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') found.set(lane + '/' + String(q.id), { ...(q as Landmark), lane }); else for (const v of Object.values(o)) dig(v, lane, depth + 1);
  };
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('origin')) dig({ ...(await import(new URL(f, dir).href) as object) }, d, 0);
  }
  assert.ok(found.size >= 20, found.size + ' landmarks');
  return [...found.values()];
}
const asset = (rel: string): URL => new URL('public/assets/' + rel, ROOT);
/** The near model of a landmark, or null where its file is not there. */
const modelOf = (l: Landmark): string | null => {
  const id = l.id.replaceAll('-', '_');
  return ['landmarks/' + l.lane + '/' + id + '/lod0.glb', ...(l.lane === id || l.lane === 'science_plaza' ? ['landmarks/' + l.lane + '/lod0.glb'] : []), 'campus/' + id + '/lod0.glb'].find((p) => existsSync(asset(p))) ?? null;
};
async function readModel(rel: string): Promise<Object3D> {
  // The loader looks for the global object under its browser name.
  (globalThis as { self?: unknown }).self ??= globalThis;
  const raw = readFileSync(asset(rel)), b = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw, loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Pictures are not needed here and cannot be unpacked without a browser.
  loader.setKTX2Loader({ load: (_url: string, done: (t: Texture) => void) => { done(new Texture()); } } as unknown as Parameters<GLTFLoader['setKTX2Loader']>[0]);
  const { scene } = await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
  scene.updateMatrixWorld(true);
  return scene;
}
const noFiles = existsSync(asset('props/manifest.json')) ? false : 'public/assets/props is not there';

// ---- everything that stands around the spots, as points on the ground

/** A round thing at a point. A prop keeps its footprint so far away from the edge of it. */
interface Thing { readonly group: 'tree' | 'city' | 'door' | 'landmark' | 'module' | 'spot' | 'mission' | 'floor'; readonly what: string; readonly x: number; readonly z: number; readonly r: number; readonly clear: number }
interface Window { readonly x: number; readonly z: number; readonly reach: number }
const TALLEST_M = 2.9;

/** Points of every surface below a scene that lies in a window, at most 0.2 m apart: height above the terrain, and the name of the mesh. */
function eachSurface(world: WorldQuery, scene: Object3D, windows: readonly Window[], f: (x: number, z: number, over: number, name: string) => void): void {
  const boxes = windows.map((q) => {
    let [low, high] = [Infinity, -Infinity];
    for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) { const y = world.terrainHeight(q.x + (q.reach * i) / 4, q.z + (q.reach * k) / 4); [low, high] = [Math.min(low, y), Math.max(high, y)]; }
    return { x0: q.x - q.reach, x1: q.x + q.reach, z0: q.z - q.reach, z1: q.z + q.reach, y0: low - 1.5, y1: high + TALLEST_M + 1.5 };
  });
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()], m = new Matrix4(), whole = new Box3(), stack: number[][] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = o.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
    if (!points) return;
    g.computeBoundingBox();
    for (let i = 0; i < many; i++) {
      if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
      whole.copy(g.boundingBox!).applyMatrix4(m);
      const close = boxes.filter((q) => whole.min.x < q.x1 && whole.max.x > q.x0 && whole.min.z < q.z1 && whole.max.z > q.z0 && whole.min.y < q.y1 && whole.max.y > q.y0);
      if (close.length === 0) continue;
      for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
        [a, b, c].forEach((v, j) => v.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
        stack.push([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z]);
        // Halves the longest side until the piece is small, and forgets what lies outside of every window.
        while (stack.length > 0) {
          const [ax, ay, az, bx, by, bz, cx, cy, cz] = stack.pop() as [number, number, number, number, number, number, number, number, number];
          const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy), z0 = Math.min(az, bz, cz), z1 = Math.max(az, bz, cz);
          if (!close.some((q) => x0 < q.x1 && x1 > q.x0 && z0 < q.z1 && z1 > q.z0 && y0 < q.y1 && y1 > q.y0)) continue;
          const ab = Math.hypot(ax - bx, ay - by, az - bz), bc = Math.hypot(bx - cx, by - cy, bz - cz), ca = Math.hypot(cx - ax, cy - ay, cz - az), longest = Math.max(ab, bc, ca);
          if (longest <= 0.2) { const x = (ax + bx + cx) / 3, z = (az + bz + cz) / 3; f(x, z, (ay + by + cy) / 3 - world.terrainHeight(x, z), o.name); continue; }
          if (longest === ab) { const x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2; stack.push([ax, ay, az, x, y, z, cx, cy, cz], [x, y, z, bx, by, bz, cx, cy, cz]); }
          else if (longest === bc) { const x = (bx + cx) / 2, y = (by + cy) / 2, z = (bz + cz) / 2; stack.push([ax, ay, az, bx, by, bz, x, y, z], [ax, ay, az, x, y, z, cx, cy, cz]); }
          else { const x = (ax + cx) / 2, y = (ay + cy) / 2, z = (az + cz) / 2; stack.push([ax, ay, az, bx, by, bz, x, y, z], [x, y, z, bx, by, bz, cx, cy, cz]); }
        }
      }
    }
  });
}

/** A camera without a place, so that no module hides anything, and ports that have nothing to give. */
function quietServices(world: WorldQuery): Services {
  const camera = new PerspectiveCamera(), idle = new Proxy({}, { get: () => () => () => undefined });
  camera.position.set(NaN, 20, NaN);
  return {
    world, scene: new Scene(), camera, environment: { night: 1, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 }, physics: new Proxy({}, { get: () => () => 1 }),
    assets: { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} },
    save: { read: () => ({ status: 'empty' }), write() {}, clear() {} }, events: idle, input: idle, places: idle, entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5,
  } as unknown as Services;
}
/** Modules that need the files of their models, a page or a build by Vite. Their models, boxes and points are looked at one by one below. */
const NOT_HERE: ReadonlySet<string> = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

interface Around { readonly near: (x: number, z: number, reach: number) => readonly Thing[]; readonly count: Readonly<Record<string, number>>; readonly drew: ReadonlySet<string>; readonly models: ReadonlySet<string> }
/** Collects what stands in the windows: the furniture of the city, doors, models of landmarks, other modules, places that answer E and marks of missions. */
async function surroundings(m: RealMap, windows: readonly Window[]): Promise<Around> {
  const { world } = m, cells = new Map<string, Thing[]>(), known = new Set<string>(), count: Record<string, number> = {}, drew = new Set<string>(), models = new Set<string>();
  const put = (group: Thing['group'], what: string, x: number, z: number, r: number, clear: number): void => {
    if (!windows.some((q) => Math.abs(q.x - x) < q.reach && Math.abs(q.z - z) < q.reach)) return;
    const id = what + ',' + Math.round(x * 10) + ',' + Math.round(z * 10) + ',' + r + ',' + clear;
    if (known.has(id)) return;
    known.add(id); count[group] = (count[group] ?? 0) + 1;
    const key = Math.floor(x / 4) + ',' + Math.floor(z / 4), list = cells.get(key), t: Thing = { group, what, x, z, r, clear };
    if (list) list.push(t); else cells.set(key, [t]);
  };
  const box = (group: Thing['group'], what: string, q: Stand, halfW: number, halfD: number, clear: number): void => {
    const nu = Math.max(1, Math.ceil(halfW / 0.1)), nv = Math.max(1, Math.ceil(halfD / 0.1));
    if (windows.some((o) => Math.abs(o.x - q.x) < o.reach + halfW + halfD && Math.abs(o.z - q.z) < o.reach + halfW + halfD)) for (let i = -nu; i <= nu; i++) for (let k = -nv; k <= nv; k++) put(group, what, ...at(q, (halfW * i) / nu, (halfD * k) / nv), 0, clear);
  };

  // What the city generator puts up, with the shop survey and without it.
  const keys = new Set(windows.flatMap((q) => { const out: string[] = []; for (let x = q.x - q.reach; x <= q.x + q.reach + 64; x += 64) for (let z = q.z - q.reach; z <= q.z + q.reach + 64; z += 64) out.push(chunkOf(x, z)); return out; }));
  for (const ix of m.cities) {
    for (const keepOff of [[], [...CHAMSARI_STANDS, ...HERO_STANDS].map((q) => [q.x, q.z] as const)]) {
      const layout = planLayout(ix, keepOff);
      for (const t of layout.trees) put('tree', t.name, t.x, t.z, 0.35, MIN_PROP_CLEARANCE_M);
      for (const p of layout.props) put('city', p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.2 : 0.45, MIN_PROP_CLEARANCE_M);
    }
    for (const key of keys) {
      for (const t of treesOf(ix, key)) {
        put('tree', 'tree', t.x, t.z, 0.35, MIN_PROP_CLEARANCE_M);
        // No crown grows into the tall posts.
        const kind = TREES[t.name as keyof typeof TREES];
        if (kind.base * t.scale < 2.6) put('tree', 'crown of a ' + t.name, t.x, t.z, kind.reach * t.scale, 0);
      }
      for (const p of furnitureOf(ix, key)) box('city', p.kind, p, EXTENT[p.kind][0], EXTENT[p.kind][1], MIN_PROP_CLEARANCE_M);
      for (const q of signalsOf(ix, key)) put('city', 'signal', q.x, q.z, 0.3, MIN_PROP_CLEARANCE_M);
      for (const q of shrubsOf(ix, key)) put('city', 'shrub', q[0], q[2], 0.4, MIN_PROP_CLEARANCE_M);
      for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.25) for (const v of [BED_GAP, BED_GAP + BED_DEPTH]) put('city', 'bed', b.f.x + b.f.rx * u + b.f.nx * v, b.f.z + b.f.rz * u + b.f.nz * v, 0, MIN_PROP_CLEARANCE_M);
    }
    for (const p of campusLamps(ix)) put('city', 'campus lamp', p.x, p.z, 0.2, MIN_PROP_CLEARANCE_M);
    for (const r of ix.data.roads) for (const p of polesOf(ix, r)) put('city', 'pole', p.x, p.z, 0.2, MIN_PROP_CLEARANCE_M);
    for (const q of windows) for (const f of ix.footprints.in(q.x - q.reach, q.z - q.reach, q.x + q.reach, q.z + q.reach)) for (const d of doorways(ix, f)) for (let u = d.u0; u <= d.u1 + 1e-9; u += Math.max(0.1, (d.u1 - d.u0) / 8)) put('door', 'door of ' + (f.info.name ?? f.info.id), d.f.x + d.f.rx * u, d.f.z + d.f.rz * u, 0, MIN_DOOR_CLEARANCE_M);
  }
  for (const p of world.points) put(p.kind === 'crossing' ? 'mission' : 'city', p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 1.2 : 0.35, p.kind === 'crossing' ? MIN_CROSSING_CLEARANCE_M : MIN_PROP_CLEARANCE_M);
  for (const f of surveyed) {
    for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) put('city', q.kind, q.x, q.z, 0.4, MIN_PROP_CLEARANCE_M);
    for (const q of f.shops) if (q.floor === 0) put('door', 'shop ' + q.id, q.position[0], q.position[1], q.width / 2, MIN_SHOP_CLEARANCE_M);
  }

  // Landmarks: their doors, their outdoor floors, and every surface of the deployed models.
  for (const l of await landmarks()) {
    const frame = { x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw };
    for (const a of l.anchors ?? []) if (a.kind === 'door') put('door', l.id + '.' + a.id, ...at(frame, a.position[0]!, a.position[2]!), 0, MIN_DOOR_CLEARANCE_M);
    const rel = modelOf(l);
    if (!rel || !windows.some((q) => Math.hypot(q.x - frame.x, q.z - frame.z) < 220 + q.reach)) continue;
    const o = await readModel(rel);
    o.position.set(l.origin[0]!, l.origin[1]!, l.origin[2]!); o.rotation.y = l.yaw;
    models.add(l.id);
    // Slabs level with the ground must not lie below a prop: its height is worked out from the terrain.
    eachSurface(world, o, windows, (x, z, over) => { if (over > -0.3 && over < TALLEST_M) put(over < 0.05 ? 'floor' : 'landmark', (over < 0.05 ? 'floor of ' : 'model of ') + l.id, x, z, 0, over < 0.05 ? 0.1 : MIN_PROP_CLEARANCE_M); });
  }

  // Everything that the other modules draw without files.
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((q) => q[1]!).filter((n) => !n.endsWith('/' + MODULE_NAME));
  for (const name of names) {
    const s = quietServices(world);
    let mod: ReturnType<ModuleFactory>;
    try { mod = ((await import(new URL('src/' + name + '/module.ts', ROOT).href)) as { createModule: ModuleFactory }).createModule(s); await mod.init(); }
    catch (e) { assert.ok(NOT_HERE.has(name), name + ' does not start: ' + String(e)); continue; }
    const label = name.split('/')[1]!;
    // Paint of road_craft lies on the carriageway, which has a rule of its own. Garlands hang above.
    eachSurface(world, s.scene, windows, (x, z, over, part) => { drew.add(label); if (over > -0.3 && over < TALLEST_M) put(over < 0.05 ? 'floor' : 'module', label + (part && !part.startsWith(label) ? ' ' + part : ''), x, z, 0, over < 0.05 ? 0.1 : label === 'road_craft' ? MIN_ROAD_CLEARANCE_M : MIN_MODULE_CLEARANCE_M); });
    mod.dispose?.();
  }

  // Boxes of what other modules place, also where the models themselves are not there.
  const M = MIN_MODULE_CLEARANCE_M, module = (what: string, q: Stand, halfW: number, halfD: number): void => box('module', what, q, halfW, halfD, M);
  for (const [name, list, specs] of [['ku_signature_props', KU_SITES, KU_PROPS], ['ku_hero_props', HERO_PROP_SITES, HERO_PROPS], ['anam_v4_props_b2', V4_SITES, V4_PROPS], ['ku_plaza_props_b4', PLAZA_SITES, PLAZA_PROPS]] as const)
    for (const q of list) { const e = (specs as Readonly<Record<string, { width: number; depth: number }>>)[q.kind]!; module(name + ' ' + q.id, q, e.width / 2, e.depth / 2); }
  for (const q of SCULPTURE_SITES) module('sculpture ' + q.id, q, SCULPTURE_HALF, SCULPTURE_HALF);
  for (const q of PILLAR_SITES) module('poster pillar ' + q.id, q, PILLAR_R, PILLAR_R);
  for (const q of MONOLITH_SITES) module('monolith ' + q.id, q, STONE_W, STONE_D);
  for (const q of FLAG_SITES) module('flags ' + q.id, q, POLE_SPACING_M + FLAG_R, FLAG_R);
  for (const q of PHOTO_FRAME_SITES) { module('photo frame ' + q.id, q, FRAME_W, FRAME_D); for (let v = 0; v <= CAMERA_V_M; v += 0.1) put('spot', 'view of photo frame ' + q.id, ...at(q, 0, v), 0, 1.5); }
  for (const q of CROSSWALK_SITES) for (const [x, z] of q.strips) module('strip ' + q.id, { x, z, yaw: q.yaw }, 1.8, 0.1);
  for (const q of TAXI_STOPS) module('taxi sign ' + q.id, { x: q.sign[0], z: q.sign[1], yaw: q.yaw }, 0.3, 0.3);
  for (const q of SPORT_SITES) { const f = SPORT_FOOTPRINTS[q.kind], [x, z] = at(q, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2); module('sports ' + q.id, { x, z, yaw: q.yaw }, (f.u1 - f.u0) / 2, (f.v1 - f.v0) / 2); }
  for (const q of BANNER_SITES) module('banner ' + q.id, { ...q, yaw: q.turn }, 0.1, 0.1);
  for (const q of allCampusMonumentSites()) module('monument ' + q.id, q, q.halfW, q.halfD);
  for (const q of FLEET_SITES) module('parked ' + q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2);
  for (const q of STALL_SITES) module('stall ' + q.id, q, q.halfW, q.halfD);
  for (const q of FAIR_SITES) module('tent ' + q.id, q, FAIR_W, FAIR_D);
  for (const q of BUSKING_SITES) module('stage ' + q.id, q, STAGE_W, STAGE_D);
  for (const q of CAT_SITES) module('cat shelter ' + q.id, q, CAT_W, CAT_D);
  for (const q of HISTORY_SITES) module('history panel ' + q.id, q, PANEL_W, PANEL_D);
  for (const q of BIKE_STATIONS) module('bike station ' + q.id, q, STATION_W, STATION_D);
  for (const q of BOARD_SITES) module('board ' + q.id, q, BOARD_W, BOARD_D);
  for (const q of VIEW_SITES) module('viewpoint ' + q.id, q, VIEW_W, VIEW_D);
  for (const q of PATIO_SITES) module('patio ' + q.id, q, PATIO_W, PATIO_D);
  for (const q of SHELTER_SITES) module('bus shelter ' + q.id, q, 1.9, 0.95);
  for (const q of ALLEY_SITES) module('alley ' + q.id, q, ALLEY_EXTENTS[q.kind].halfW, ALLEY_EXTENTS[q.kind].halfD);
  for (const e of EXIT_SITES) { put('door', 'stairs of ' + e.id, e.stairs.x, e.stairs.z, 0, 4); for (const q of [e.pole, ...e.bollards]) put('module', 'subway ' + e.id, q.x, q.z, 0, M); }
  for (const q of FRONT_STANDS) { const { min, max, mount } = FRONT_KINDS[q.model]; if (mount === 'ground' || q.lift + min[1] < 2.6) module('front district ' + q.id, { ...q, yaw: q.turn }, Math.max(-min[0], max[0]), Math.max(-min[2], max[2])); }
  for (const q of CHAMSARI_STANDS) { const [hw, hd] = sizeOf(q.model); module('chamsari ' + q.id, { ...q, yaw: q.turn }, hw, hd); }
  for (const q of HERO_STANDS) module('hero stand ' + q.id, { ...q, yaw: q.turn }, 1.2, 0.8);
  for (const q of HOSPITAL_PROPS) { const { foot: f } = HOSPITAL_KINDS[q.kind]!; module('hospital ' + q.kind, q, f[0]!, f[1]!); }
  for (const q of beophu.STANDS) { const [x0, x1, z0, z1] = beophu.boxOf(q); module('beophu ' + q.id, { x: q.x, z: q.z, yaw: q.turn }, Math.max(-x0, x1), Math.max(-z0, z1)); }
  for (const q of UMBRELLA_STAND_SITES) module('umbrellas ' + q.id, { x: q.x, z: q.z, yaw: 0 }, 0.1, 0.1);

  // Places that answer E, and where people and animals stand or walk.
  const spot = (what: string, p: P2, clear = MIN_SPOT_CLEARANCE_M): void => put('spot', what, p[0], p[1], 0, clear);
  for (const q of [...allInteractionPoints(), ...JOB_SPOTS, ...PRESS_SITES, ...TIGER_BADGES, ...allHabitatSpots(), ...PICKUP_HUBS, ...DROP_SPOTS, ...TIGER_SITES, ...ANAM_12_LANDMARKS] as readonly { id: string; at: P2 }[]) spot(q.id, q.at);
  for (const q of SPORT_SPOTS) spot(q.title, q.at);
  for (const q of QUIZ_SPOTS) spot('quiz ' + q.id, q.at);
  for (const q of SHUTTLE_STOPS) spot('shuttle ' + q.id, q.at);
  for (const q of TAXI_STOPS) spot('taxi ' + q.id, q.at);
  for (const q of SPEED_TRAPS) spot(q.id, q.pole);
  for (const [what, list] of [['view', VIEW_SITES], ['board', BOARD_SITES], ['stall', STALL_SITES], ['tent', FAIR_SITES], ['clock', CLOCK_SITES], ['stage', BUSKING_SITES], ['panel', HISTORY_SITES], ['cats', CAT_SITES], ['lost', LOST_ITEMS], ['frame', PHOTO_FRAME_SITES], ['sports', SPORT_SITES], ['terrace', TERRACE_SITES], ['bikes', BIKE_STATIONS], ['patio', PATIO_SITES]] as const)
    for (const q of list) spot(what + ' ' + q.id, [q.x, q.z]);
  for (const q of DRIFT_ZONES) for (const p of [q.points[0]!, q.points.at(-1)!]) spot('drift ' + q.id, [p[0]!, p[1]!]);
  for (const c of COURSES) for (const p of [c.start, ...c.checkpoints.map((q) => q.at)]) spot('run ' + c.id, p);
  for (const [x, z, yaw] of BOARDS) spot('map board', [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1]);
  spot('cheer', CHEER_SPOT); spot('beojji', [BEOJJI_HOME.x, BEOJJI_HOME.z]);
  for (const d of DOG_SPECS) for (const q of [d.home, ...d.patrol]) put('mission', 'dog ' + d.id, q[0], q[1], 0, 1.2);
  const files = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? files(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let marks = 0;
  // Things to use have fixed places in these files; the rest are marks of missions that people pass.
  const mark = (id: string, x: number, z: number): void => { marks++; if (/^(map|ku_activities|activities)\.json/.test(id) && !/litter|rides|speedTraps/.test(id)) spot(id, [x, z]); else put('mission', id, x, z, 0, MIN_PASSAGE_M); };
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) mark(id, q.x, q.z);
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) mark(id, o[0] as number, o[o.length - 1] as number);
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of files(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  count.marks = marks;

  const near = (x: number, z: number, reach: number): Thing[] => {
    const out: Thing[] = [];
    for (let i = Math.floor((x - reach) / 4); i <= Math.floor((x + reach) / 4); i++) for (let k = Math.floor((z - reach) / 4); k <= Math.floor((z + reach) / 4); k++) for (const t of cells.get(i + ',' + k) ?? []) out.push(t);
    return out;
  };
  return { near, count, drew, models };
}

// ---- what is wrong with a spot

const TAKEN: ReadonlySet<string> = new Set(['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground']);
/** Everything on the map that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(m: RealMap, s: Body): string[] {
  const out: string[] = [], body = plan(s), { file, world } = m;
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null))) out.push('inside a building');
  // The cities also know the buildings of the shop survey, where that is there.
  const rings: Ring[] = [...m.cities.flatMap((c) => c.footprints.in(s.x - 6, s.z - 6, s.x + 6, s.z + 6).map((f) => f.ring)), ...file.buildings.filter((b) => closeTo(s, b.ring)).map((b) => b.ring)];
  if (rings.some((r) => body.some(([x, z]) => ringDistance(x, z, r) < MIN_WALL_CLEARANCE_M))) out.push('at a wall');
  const drive = [...nearWays(s, m.drive, 8), ...nearWays(s, m.lanes, 8)];
  if (body.some(([x, z]) => edgeOf(drive, x, z) < MIN_ROAD_CLEARANCE_M || m.cities.some((c) => c.roadEdge(x, z) < MIN_ROAD_CLEARANCE_M))) out.push('on the carriageway');
  if ([...nearWays(s, m.walks, 8), ...nearWays(s, m.paths, 8)].some((q) => toLine(s, q.a, q.b) < MIN_PASSAGE_M / 2)) out.push('on a walking line');
  const crossings = nearWays(s, m.crossings, 8), stairs = nearWays(s, m.stairs, 8);
  if (body.some(([x, z]) => edgeOf(crossings, x, z) < MIN_CROSSING_CLEARANCE_M)) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (m.wet.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (body.some(([x, z]) => edgeOf(stairs, x, z) < MIN_STAIR_CLEARANCE_M || m.cities.some((c) => onSteps(c, x, z, MIN_STAIR_CLEARANCE_M)) || ['stairs', 'water', 'indoor', 'ice'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('on stairs');
  if (file.areas.some((a) => TAKEN.has(a.kind) && closeTo(s, a.ring) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch, a building site or in a parking bay');
  return out;
}
/** Things that a footprint comes too close to, each with the room it leaves. */
const tooClose = (around: Around, s: Body): string[] => [...new Set(around.near(s.x, s.z, 9).filter((t) => toBody(s, t.x, t.z) - t.r < t.clear).map((t) => t.what))];
/** What is wrong with the ground before the used sides. */
function blocked(m: RealMap, around: Around, s: Body): string[] {
  const out = new Set<string>(), things = around.near(s.x, s.z, 5).filter((t) => ['tree', 'city', 'landmark', 'module'].includes(t.group) && !t.what.startsWith('crown')), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 8)).map((h) => h.ring), y0 = m.world.ground(s.x, s.z)?.y ?? NaN;
  for (const side of SIDES[s.kind]) ahead(s, side, (x, z) => {
    if (m.cities.some((c) => c.buildingAt(x, z) !== null) || m.world.buildingAt(x, z) !== null) out.add(side[3] + ' looks at a wall');
    if (onSteps(m.ix, x, z, 0) || rings.some((r) => inRing(x, z, r))) out.add(side[3] + ' looks into an opening, water or stairs');
    if (edgeOf(nearWays(s, m.drive, 6), x, z) < 0) out.add(side[3] + ' is used from the carriageway');
    for (const t of things) if (Math.hypot(t.x - x, t.z - z) <= t.r + 0.1) out.add(side[3] + ' looks at ' + t.what);
    if (!(Math.abs((m.world.ground(x, z)?.y ?? NaN) - y0) < 0.35)) out.add(side[3] + ' looks at a step');
  });
  return [...out];
}
/** How the city draws the ground below a footprint. */
function footing(m: RealMap, s: Body): { readonly kinds: readonly string[]; readonly low: number; readonly high: number; readonly relief: number } | null {
  let [low, high, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  const kinds = new Set<string>();
  for (const ix of m.cities) for (const [x, z] of plan(s)) {
    const d = drawnAt(m, ix, x, z), y = m.world.ground(x, z)?.y;
    if (!d || y === undefined) return null;
    [low, high, bottom, top] = [Math.min(low, d.y - y), Math.max(high, d.y - y), Math.min(bottom, d.y), Math.max(top, d.y)];
    kinds.add(d.material);
  }
  return { kinds: [...kinds], low, high, relief: top - bottom };
}
/** The point on the walking lines that is closest to a spot. */
function nearestWalk(m: RealMap, s: Stand): { readonly p: P2; readonly d: number } {
  let best = { p: [NaN, NaN] as P2, d: Infinity };
  for (const q of m.walks) { const p = foot(s.x, s.z, q.a, q.b), d = Math.hypot(p[0] - s.x, p[1] - s.z); if (d < best.d) best = { p, d }; }
  return best;
}

// ---- a scene without a browser, and models without files

/** Size as measured, on y = 0, with a mark on the used side, nested like a file of the asset lane, with a lamp that must go. */
function mockModel(kind: PropKind): { scene: Group; shared: { dispose: number }[] } {
  const { width, height, depth } = PROPS[kind], scene = new Group(), inner = new Group(), map_ = new Texture();
  const paint = new MeshStandardMaterial({ map: map_ }), glass = new MeshStandardMaterial(), body = new BoxGeometry(width, height, depth), mark = new BoxGeometry(0.02, 0.2, 0.02);
  inner.position.y = 0.1;
  inner.add(new PointLight(0xffffff, 3));
  const hull = new Mesh(body, paint), sign = new Mesh(mark, glass);
  hull.name = 'hull'; hull.castShadow = true; hull.position.y = height / 2 - 0.1;
  sign.name = 'front'; sign.castShadow = true; sign.position.set(0, height * 0.6, depth / 2 - 0.01);
  inner.add(hull, sign); scene.add(inner);
  const shared = [map_, paint, glass, body, mark].map((r) => { const c = { dispose: 0 }; (r as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => { c.dispose++; }); return c; });
  return { scene, shared };
}
type Outcome = 'ok' | 'missing' | 'broken' | 'empty';
interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly loads: string[]; readonly releases: string[]; readonly physicsCalls: string[]; readonly models: Record<PropKind, ReturnType<typeof mockModel>>; settle(): void }
function harness(outcome: Outcome | Partial<Record<PropKind, Outcome>> = 'ok', held = false, ground: WorldQuery = anyWorld): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), loads: string[] = [], releases: string[] = [], physicsCalls: string[] = [];
  camera.position.set(0, 20, 20);
  const models = Object.fromEntries(PROP_KINDS.map((k) => [k, mockModel(k)])) as Record<PropKind, ReturnType<typeof mockModel>>;
  const kindOf = (id: string): PropKind | undefined => PROP_KINDS.find((k) => PROPS[k].asset === id);
  const of = (id: string): Outcome => { const k = kindOf(id); return typeof outcome === 'string' ? outcome : k ? outcome[k] ?? 'ok' : 'missing'; };
  let settle = (): void => {};
  const gate = held ? new Promise<void>((r) => { settle = r; }) : Promise.resolve();
  const assets = {
    has: (id: string) => kindOf(id) !== undefined && of(id) !== 'missing', all: () => [], entry: () => { throw new Error('no entry'); }, release: (id: string) => { releases.push(id); },
    async load(id: string) { loads.push(id); await gate; if (of(id) === 'broken') throw new Error(id + ' returned 404'); return { scene: of(id) === 'empty' ? new Group() : models[kindOf(id)!].scene }; },
  };
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const services = { world: ground, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, places: quiet, entities: quiet, hud: {}, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, loads, releases, physicsCalls, models, settle: () => { settle(); } };
}
async function started(h: Harness): Promise<KuCampusPropsB8Module> {
  const mod = createKuCampusPropsB8(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ASSETS = PROP_KINDS.map((k) => PROPS[k].asset);
const all = (state: string): Record<string, string> => Object.fromEntries(PROP_KINDS.map((k) => [k, state]));

// ---- the catalogue and the files

test('01. the catalogue holds five spots of each kind with finite numbers and names of their own', () => {
  assert.deepEqual([FOUNTAIN_SITES, BELL_SITES, TOTEM_SITES, CHESS_SITES, PROP_SITES].map((l) => l.length), [5, 5, 5, 5, 20]);
  assert.equal(new Set(PROP_SITES.map((s) => s.id)).size, 20);
  assert.equal(new Set(PROP_SITES.map((s) => s.label)).size, 20);
  for (const s of PROP_SITES) assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite), s.id);
  assert.deepEqual(ASSETS, ['props.ku_campus_drinking_fountain', 'props.ku_campus_emergency_bell_post', 'props.ku_anam_bus_route_totem', 'props.ku_outdoor_chess_granite_table']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth, PROPS[k].footing]), [[0.632, 1.05, 0.72, 'upright'], [0.673, 2.35, 0.482, 'upright'], [0.852, 2.4, 0.415, 'upright'], [1.75, 0.78, 1.032, 'plane']]);
  const p = new Vector3();
  for (const s of PROP_SITES) { p.set(0.7, 0, -1.3).applyMatrix4(new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z)); for (const [x, z] of [pointOf(s, 0.7, -1.3), at(s, 0.7, -1.3)]) assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, s.id); }
});

test('02. the deployed models have the sizes of the catalogue at both levels of detail, stand on y = 0 and are centred', { skip: noFiles }, async () => {
  const manifest = JSON.parse(readFileSync(asset('props/manifest.json'), 'utf8')) as { id: string; url: string; lods?: { url: string }[] }[];
  for (const k of PROP_KINDS) {
    const entry = manifest.find((e) => e.id === PROPS[k].asset);
    assert.ok(entry, PROPS[k].asset + ' is not in the manifest');
    const urls = [entry.url, ...(entry.lods ?? []).map((l) => l.url)];
    assert.equal(urls.length, 2, k);
    for (const url of urls) {
      const { min, max } = new Box3().setFromObject(await readModel(url.replace(/^assets\//, '')), true), { width, height, depth } = PROPS[k];
      assert.ok(Math.abs(min.y) < 0.001 && Math.abs(max.x + min.x) < 0.002 && Math.abs(max.z + min.z) < 0.002, url + ' is not centred on the ground');
      for (const [got, want] of [[max.x - min.x, width], [max.y, height], [max.z - min.z, depth]] as const) assert.ok(Math.abs(got - want) < 0.001, url + ' measures ' + got.toFixed(4) + ', the catalogue says ' + want);
    }
  }
});

test('03. the shapes of the deployed models show which side is used: basins at +z and +x, button and camera, screen, stools at both ends', { skip: noFiles }, async () => {
  const points = async (k: PropKind): Promise<Vector3[]> => {
    const manifest = JSON.parse(readFileSync(asset('props/manifest.json'), 'utf8')) as { id: string; url: string }[], out: Vector3[] = [];
    (await readModel(manifest.find((e) => e.id === PROPS[k].asset)!.url.replace(/^assets\//, ''))).traverse((o) => { if (o instanceof Mesh) { const p = (o.geometry as BufferGeometry).getAttribute('position'); for (let i = 0; i < p.count; i++) out.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)); } });
    return out;
  };
  const range = (list: readonly Vector3[], axis: 'x' | 'z', y0: number, y1: number): P2 => { const v = list.filter((p) => p.y >= y0 && p.y <= y1).map((p) => p[axis]); return [v.reduce((a, b) => Math.min(a, b), Infinity), v.reduce((a, b) => Math.max(a, b), -Infinity)]; };
  const fountain = await points('drinking_fountain'), stem = { x: range(fountain, 'x', 0, 0.3), z: range(fountain, 'z', 0, 0.3) };
  assert.ok(range(fountain, 'z', 0.86, 0.94)[1] > stem.z[1] + 0.25 && range(fountain, 'z', 0.86, 0.94)[0] > stem.z[0] - 0.05, 'the high basin reaches out to +z only');
  assert.ok(range(fountain, 'x', 0.6, 0.72)[1] > stem.x[1] + 0.2 && range(fountain, 'x', 0.6, 0.72)[0] > stem.x[0] - 0.05, 'the low basin reaches out to +x only');
  const arm = range(await points('emergency_bell'), 'x', 1.85, 2.05);
  assert.ok(arm[1] > 0.3 && arm[0] > -0.3, 'the camera arm reaches out to +x');
  const chess = range(await points('chess_table'), 'x', 0, 0.4), across = range(await points('chess_table'), 'z', 0, 0.4);
  assert.ok(chess[0] < -0.85 && chess[1] > 0.85 && across[0] > -0.35 && across[1] < 0.35, 'the stools stand at both ends of x');
});

// ---- the spots on the map

const around = map ? await surroundings(map, PROP_SITES.map((s) => ({ x: s.x, z: s.z, reach: 14 }))) : null;

onMap('04. every prop stands near the place it is named after', ({ file, world }) => {
  const house = (id: string): Ring => file.buildings.find((b) => b.id === id)!.ring, area = (id: string): Ring => file.areas.find((a) => a.id === id)!.ring;
  const road = (name: string): Ring[] => file.roads.filter((r) => r.name === name).flatMap((r) => r.pts.slice(1).map((b, i) => [r.pts[i]!, b]));
  const stops = (...names: string[]): Ring[] => world.points.filter((p) => p.kind === 'bus_stop' && names.includes(p.name ?? '')).map((p) => [[p.position.x, p.position.z]]);
  const anchors: Readonly<Record<PropZone, readonly [Ring[], number]>> = {
    central_plaza: [[file.holes.find((h) => h.id === 'central_plaza')!.ring], 30], minju_plaza: [[house('435326230')], 45], nokji_field: [[area('26628717')], 1], aegineung: [[area('786081238')], 8], hana_square: [[area('352453975')], 8],
    inchon_hill: [[house('392749251'), area('802862247')], 25], beophu: [[[[-98.5, -399]]], 15], gaeunsa_gil: [road('개운사길'), 14], science_walk: [road('원숭이길'), 8], hwajeong: [[house('172672467'), area('26628717')], 40],
    main_gate: [[house('944932586')], 30], anam_station: [EXIT_SITES.filter((e) => e.station === 'anam').map((e) => [[e.stairs.x, e.stairs.z]]), 12], korea_univ_station: [stops('고려대역', '고려대역.고대앞삼거리'), 8], anam_hospital: [stops('고대병원', '고려대이공대.고대병원'), 6],
    shuttle_stop: [SHUTTLE_STOPS.map((q) => [[q.at[0], q.at[1]]]), 6], sasaek_garden: [[area('786084141')], 1], business_plaza: [[area('785748494')], 1],
  };
  for (const s of PROP_SITES) {
    const [rings, reach] = anchors[s.zone];
    assert.ok(rings.length > 0, 'the map lost ' + s.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(s.x, s.z, r) : segmentDistance(s.x, s.z, r[0]!, r[r.length - 1]!))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('05. no footprint touches a building, a carriageway, a walking line, a crossing, an opening, water, stairs, a pitch or a building site', (m) => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && MIN_PASSAGE_M >= 1.8 && MIN_ROAD_CLEARANCE_M >= 0.5 && MIN_DOOR_CLEARANCE_M >= 3 && MIN_SHOP_CLEARANCE_M >= 1.5);
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.stairs.length > 50 && m.walks.length > 1000 && m.lanes.length > 1000);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
});

onMap('06. the checks notice a bad spot', (m) => {
  const put = (p: readonly number[]): string[] => problems(m, { kind: 'chess_table', x: p[0]!, z: p[1]!, yaw: 0 });
  assert.ok(put(middleOf(m.file.buildings.find((b) => b.id === '183068872')!.ring)).includes('inside a building'));
  assert.ok(put(m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]!).includes('at an opening'));
  assert.ok(put(m.wet[0]!.ring[0]!).includes('at water'));
  assert.ok(put(m.crossings[0]!.a).includes('on a crossing'));
  assert.ok(put(m.drive[0]!.a).includes('on the carriageway'));
  assert.ok(put(m.walks[0]!.a).includes('on a walking line'));
  assert.ok(put(m.stairs[0]!.a).includes('on stairs'));
  assert.ok(put(middleOf(m.file.areas.find((a) => a.kind === 'construction')!.ring)).includes('on a pitch, a building site or in a parking bay'));
  // Every spot is measured against something, and the measure finds it once a prop is put on top of it.
  for (const s of PROP_SITES) { const t = around!.near(s.x, s.z, 14).find((q) => q.group !== 'floor'); assert.ok(t, s.id); assert.ok(tooClose(around!, { ...s, x: t.x, z: t.z }).includes(t.what), s.id); }
});

onMap('07. trees, city furniture, doors, landmark models, every other module, places that answer E and marks of missions keep their distance', (m) => {
  const { count, drew, models } = around!, groups = ['tree', 'city', 'door', 'landmark', 'module', 'spot', 'mission'] as const;
  assert.ok(MIN_PROP_CLEARANCE_M >= 0.8 && MIN_MODULE_CLEARANCE_M >= 2 && MIN_SPOT_CLEARANCE_M >= 2.5);
  assert.ok(count.marks! > 2000 && count.tree! > 20 && count.city! > 50 && count.module! > 100, JSON.stringify(count));
  assert.ok(drew.size >= 5, drew.size + ' modules draw near the spots');
  if (existsSync(asset('landmarks'))) assert.ok(models.size >= 20, models.size + ' landmark models');
  for (const s of PROP_SITES) {
    assert.deepEqual(tooClose(around!, s), [], s.id);
    // SPACING=1 prints what is closest to every prop.
    if (process.env.SPACING) {
      const best = groups.map((g) => around!.near(s.x, s.z, 14).filter((t) => t.group === g && !t.what.startsWith('crown')).reduce((b, t) => { const d = toBody(s, t.x, t.z) - t.r; return d < b.d ? { d, what: t.what } : b; }, { d: Infinity, what: '-' }));
      const body = plan(s), wall = Math.min(...m.file.buildings.filter((b) => closeTo(s, b.ring, 40)).flatMap((b) => body.map(([x, z]) => ringDistance(x, z, b.ring)))), road = Math.min(...body.map(([x, z]) => edgeOf(m.drive, x, z))), walk = Math.min(...nearWays(s, m.walks, 12).map((q) => toLine(s, q.a, q.b)));
      console.log('SPACING ' + JSON.stringify({ id: s.id, wall: +wall.toFixed(2), road: +road.toFixed(2), walk: +walk.toFixed(2), ...Object.fromEntries(groups.map((g, i) => [g, Number.isFinite(best[i]!.d) ? best[i]!.d.toFixed(2) + ' ' + best[i]!.what : '>14'])), ground: footing(m, s) }));
    }
  }
});

onMap('08. the other modules were really asked: only those that need their files stay out, and the newest neighbours are measured by name', async () => {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((q) => q[1]!);
  for (const n of ['places/ku_signature_props', 'places/anam_v4_props_b2', 'places/ku_plaza_props_b4', 'places/ku_hero_props', 'places/campus_art_sculptures', 'places/campus_poster_pillars', 'places/ku_college_monoliths', 'places/ku_ceremonial_flags', 'places/campus_photo_frames', 'places/campus_history_walk',
    'places/campus_viewpoints', 'gameplay/anam_taxi_dispatch', 'gameplay/campus_lost_and_found', 'places/campus_boards', 'places/campus_busking', 'places/campus_cat_shelters', 'places/campus_club_fair', 'places/campus_bike_stations', 'places/anam_bus_shelters', 'places/anam_cafe_patios', 'places/anam_food_stalls']) assert.ok(names.includes(n) && !NOT_HERE.has(n), n);
  // A window around one site of each finds it, so none of the lists has gone empty.
  const sites: readonly (readonly [string, { x: number; z: number }])[] = [['ku_signature_props', KU_SITES[0]!], ['anam_v4_props_b2', V4_SITES[0]!], ['ku_plaza_props_b4', PLAZA_SITES[0]!], ['ku_hero_props', HERO_PROP_SITES[0]!], ['sculpture', SCULPTURE_SITES[0]!], ['poster pillar', PILLAR_SITES[0]!], ['monolith', MONOLITH_SITES[0]!], ['flags', FLAG_SITES[0]!],
    ['photo frame', PHOTO_FRAME_SITES[0]!], ['history panel', HISTORY_SITES[0]!], ['viewpoint', VIEW_SITES[0]!], ['taxi sign', { x: TAXI_STOPS[0]!.sign[0], z: TAXI_STOPS[0]!.sign[1] }], ['lost', LOST_ITEMS[0]!], ['board', BOARD_SITES[0]!], ['stage', BUSKING_SITES[0]!], ['cat shelter', CAT_SITES[0]!], ['tent', FAIR_SITES[0]!], ['bike station', BIKE_STATIONS[0]!],
    ['bus shelter', SHELTER_SITES[0]!], ['patio', PATIO_SITES[0]!], ['stall', STALL_SITES[0]!]];
  const probe = await surroundings(map!, sites.map(([, q]) => ({ x: q.x, z: q.z, reach: 3 })));
  for (const [name, q] of sites) assert.ok(probe.near(q.x, q.z, 1).some((t) => t.what.startsWith(name + ' ')), name + ' is not measured');
  for (const name of ['campus_art_sculptures', 'campus_poster_pillars', 'ku_college_monoliths', 'ku_ceremonial_flags', 'campus_photo_frames', 'campus_history_walk', 'campus_boards', 'campus_busking', 'campus_cat_shelters', 'campus_club_fair', 'campus_bike_stations', 'anam_bus_shelters', 'anam_cafe_patios', 'anam_food_stalls']) assert.ok(probe.drew.has(name), name + ' drew nothing');
});

onMap('09. the ground before every used side is open: no wall, step, stairs, carriageway, tree or furniture', (m) => {
  for (const s of PROP_SITES) assert.deepEqual(blocked(m, around!, s), [], s.id);
});

onMap('10. fountains, bells, totems and tables look towards the nearest walking line, and nobody has to search for a bell or a totem', (m) => {
  for (const s of PROP_SITES) {
    const { p, d } = nearestWalk(m, s), cos = ((p[0] - s.x) * Math.sin(s.yaw) + (p[1] - s.z) * Math.cos(s.yaw)) / d;
    assert.ok(cos >= Math.cos(0.55), s.id + ' looks ' + ((Math.acos(cos) * 180) / Math.PI).toFixed(0) + ' degrees past the way');
    assert.ok(d <= (s.kind === 'emergency_bell' || s.kind === 'bus_totem' ? 5 : 6), s.id + ' is ' + d.toFixed(1) + ' m from the way');
  }
});

onMap('11. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
  const STEP = 0.25, REACH = 11, half = MIN_PASSAGE_M / 2, layout = planLayout(m.ix);
  for (const s of PROP_SITES) {
    const n = Math.round((2 * REACH) / STEP) + 1, x0 = s.x - REACH, z0 = s.z - REACH, before = new Uint8Array(n * n), after = new Uint8Array(n * n);
    const rings: Ring[] = [...m.ix.footprints.in(x0 - 1, z0 - 1, s.x + REACH + 1, s.z + REACH + 1).map((f) => f.ring), ...[...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, REACH + 1)).map((h) => h.ring)];
    const drive = nearWays(s, m.drive, REACH + 2), round = [...layout.trees.map((t) => [t.x, t.z, 0.35]), ...layout.props.map((p) => [p.x, p.z, 0.3])].filter(([x, z]) => Math.abs(x! - s.x) < REACH + 2 && Math.abs(z! - s.z) < REACH + 2);
    // The whole width of the passage stays off the carriageway.
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
      const x = x0 + i * STEP, z = z0 + k * STEP;
      before[i * n + k] = Number(rings.every((r) => ringDistance(x, z, r) >= half) && edgeOf(drive, x, z) >= half && round.every(([a, b, r]) => Math.hypot(a! - x, b! - z) >= half + r!));
      after[i * n + k] = Number(before[i * n + k] === 1 && toBody(s, x, z) >= half);
    }
    const parts = (free: Uint8Array): Int32Array => {
      const out = new Int32Array(n * n), stack: number[] = [];
      let id = 0;
      for (let c = 0; c < free.length; c++) {
        if (!free[c] || out[c]) continue;
        id++; stack.push(c); out[c] = id;
        while (stack.length) { const q = stack.pop()!, i = Math.floor(q / n), k = q % n; for (const [a, b] of [[i - 1, k], [i + 1, k], [i, k - 1], [i, k + 1]] as const) if (a >= 0 && b >= 0 && a < n && b < n && free[a * n + b] && !out[a * n + b]) { out[a * n + b] = id; stack.push(a * n + b); } }
      }
      return out;
    };
    const was = parts(before), now = parts(after), seen = new Map<number, Map<number, number>>();
    for (let c = 0; c < now.length; c++) if (now[c]) { const q = seen.get(was[c]!) ?? new Map<number, number>(); q.set(now[c]!, (q.get(now[c]!) ?? 0) + 1); seen.set(was[c]!, q); }
    assert.ok(seen.size > 0, s.id);
    // A strip of less than 2 m2 between a prop and a kerb leads nowhere and is no way.
    for (const q of seen.values()) assert.ok([...q.values()].filter((cells) => cells * STEP * STEP > 2).length <= 1, s.id + ' cuts a passage into ' + JSON.stringify([...q.values()]));
  }
});

onMap('12. every footprint lies on one kind of ground at the height that the city really draws, with and without the shop survey', (m) => {
  for (const s of PROP_SITES) {
    const f = footing(m, s);
    assert.ok(f, s.id + ' stands where nothing is drawn');
    assert.equal(f.kinds.length, 1, s.id + ' stands across an edge of ' + f.kinds.join(' and '));
    assert.ok(PAVED.has(f.kinds[0]!) || (f.kinds[0] === 'grass' && s.kind !== 'bus_totem'), s.id + ' stands on ' + f.kinds[0]);
    assert.ok(f.high - f.low <= 0.01 && Math.abs((f.low + f.high) / 2 - s.lift) <= 0.006, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + f.low.toFixed(3) + ' to ' + f.high.toFixed(3));
  }
});

onMap('13. the ground below a footprint differs by 12 cm at most, every base lies on it within 2 cm, and nothing is sheared', (m) => {
  const p = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
  assert.ok(MAX_RELIEF_M <= 0.12 && MAX_GAP_M <= 0.02 && MAX_SLOPE <= 0.05);
  for (const s of PROP_SITES) {
    const body = seat(m.world, s)!, { width: w, depth: d, footing: stance } = PROPS[s.kind];
    assert.ok(footing(m, s)!.relief <= MAX_RELIEF_M, s.id);
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && body.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(stance === 'plane' ? Math.hypot(y.x, y.z) / y.y <= MAX_SLOPE : Math.abs(y.y - 1) < 1e-12, s.id + ' leans by ' + ((Math.acos(y.y) * 180) / Math.PI).toFixed(2) + ' degrees');
    let most = 0;
    for (let i = 0; i <= 20; i++) for (let k = 0; k <= 20; k++) { p.set(w * (i / 20 - 0.5), 0, d * (k / 20 - 0.5)).applyMatrix4(body); for (const ix of m.cities) most = Math.max(most, Math.abs(p.y - drawnAt(m, ix, p.x, p.z)!.y)); }
    assert.ok(most <= MAX_GAP_M, s.id + ' is ' + most.toFixed(3) + ' m off its ground');
    if (process.env.SPACING) console.log('GAP ' + s.id + ' ' + (most * 1000).toFixed(1) + ' mm');
  }
});

onMap('14. buses pass every prop, nothing stands where they halt, and props keep 4 m between each other', ({ world }) => {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  for (const r of routes) for (const s of PROP_SITES) {
    for (const p of r.points) assert.ok(toBody(s, p.x, p.z) >= 1.25 + 0.5, s.id + ' stands in the way of ' + r.spec.label);
    for (const q of r.stops) assert.ok(toBody(s, q.x, q.z) >= 2.5, s.id + ' stands at the stop ' + q.name);
  }
  assert.ok(MIN_OWN_CLEARANCE_M >= 4);
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) for (const [x, z] of plan(b)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
});

onMap('15. the gates and the outdoor floors of the landmarks stay clear', async ({ world }) => {
  // The box around the long wall beside 안암로 also holds the ground before and behind it. Test 07 looks at the wall itself.
  const gates = GATE_SITES.filter((g) => g.id !== 'anam_wall');
  assert.equal(gates.length, GATE_SITES.length - 1);
  for (const g of gates) {
    const [x0, x1, z0, z1] = g.footprint as [number, number, number, number], frame = { x: g.origin[0]!, z: g.origin[2]!, yaw: g.yaw }, ring = [at(frame, x0, z0), at(frame, x1, z0), at(frame, x1, z1), at(frame, x0, z1)];
    for (const s of PROP_SITES) for (const [x, z] of plan(s, 0.2)) assert.ok(ringDistance(x, z, ring) >= MIN_PROP_CLEARANCE_M, s.id + ' stands in ' + g.id);
  }
  // Passages below the street are in nobody's way.
  for (const l of await landmarks()) for (const f of l.floors ?? []) {
    const frame = { x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, ring = f.ring.map(([x, z]) => at(frame, x!, z!)), y = f.y + l.origin[1]!;
    for (const s of PROP_SITES) if (closeTo(s, ring, 5) && y > world.terrainHeight(s.x, s.z) - 1.5) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
  }
});

// ---- the module

test('16. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuCampusPropsB8Module;
  assert.equal(mod.name, 'ku_campus_props_b8');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual(roots[0]!.position.toArray(), [0, 0, 0]);
  assert.equal(roots[0]!.children.length, 0);
  assert.deepEqual(mod.system!.stats().load, all('loading'));
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20);
  mod.dispose();
});

test('17. each file is loaded once and cloned for its spots, which share geometry and material', async () => {
  const h = harness(), mod = await started(h);
  await mod.system!.load();
  assert.deepEqual([...h.loads].sort(), [...ASSETS].sort());
  const placed = mod.system!.placements(), hull = (id: string): Mesh => placed.get(id)!.getObjectByName('hull') as Mesh;
  assert.deepEqual([...placed.keys()].sort(), PROP_SITES.map((s) => s.id).sort());
  assert.deepEqual(mod.system!.stats().load, all('ready'));
  for (const kind of PROP_KINDS) {
    const list = PROP_SITES.filter((s) => s.kind === kind);
    assert.equal(new Set(list.map((s) => hull(s.id))).size, list.length);
    assert.equal(new Set(list.map((s) => hull(s.id).geometry)).size, 1);
    assert.equal(new Set(list.map((s) => hull(s.id).material)).size, 1);
    assert.equal(h.models[kind].scene.parent, null, 'the loaded model itself stays out of the scene');
  }
  mod.dispose();
});

test('18. models stand at their spots at full size with the front ahead, and nothing moves any more', async () => {
  const h = harness(), mod = await started(h), p = new Vector3();
  h.scene.updateMatrixWorld(true);
  for (const s of PROP_SITES) {
    const o = mod.system!.placements().get(s.id)!, want = seat(anyWorld, s)!, back = o.matrixWorld.clone().invert(), size = new Box3();
    assert.ok(o.matrixWorld.elements.every((v, i) => Math.abs(v - want.elements[i]!) < 1e-9), s.id);
    o.traverse((q) => {
      assert.equal(q.matrixAutoUpdate, false, s.id);
      if (!(q instanceof Mesh)) return;
      const points = (q.geometry as BufferGeometry).getAttribute('position');
      for (let i = 0; i < points.count; i++) size.expandByPoint(p.fromBufferAttribute(points, i).applyMatrix4(q.matrixWorld).applyMatrix4(back));
    });
    const { width, height, depth } = PROPS[s.kind], got = size.getSize(new Vector3());
    assert.ok(Math.abs(size.min.y) < 1e-6 && Math.abs(got.x - width) < 1e-6 && Math.abs(got.y - height) < 1e-6 && Math.abs(got.z - depth) < 1e-6, s.id + ' has another size');
    o.getObjectByName('front')!.getWorldPosition(p);
    assert.ok((p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw) > depth / 2 - 0.1, s.id + ' looks elsewhere');
  }
  mod.dispose();
});

test('19. without the files nothing is asked for and nothing is drawn', async () => {
  const h = harness('missing'), mod = await started(h);
  assert.deepEqual(h.loads, []);
  const { load, placed } = mod.system!.stats();
  assert.deepEqual([load, placed], [all('absent'), 0]);
  mod.frame!.stream!(FRAME);
  mod.dispose();
  assert.deepEqual(h.releases, []);
  assert.equal(h.scene.children.length, 0);
  // Tests of other modules start the game without an asset port.
  const bare = new CampusPropsSystem({ scene: new Scene(), world: anyWorld });
  await bare.load(); bare.update();
  assert.equal(bare.stats().placed, 0);
  bare.dispose();
});

test('20. a file that fails or holds no mesh leaves its spots empty, the other models stand, and no rejection escapes', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const bad of ['broken', 'empty'] as const) {
    const h = harness({ chess_table: bad }), mod = await started(h), { load, placed } = mod.system!.stats();
    assert.deepEqual([load, placed], [{ ...all('ready'), chess_table: 'absent' }, 15]);
    assert.ok(CHESS_SITES.every((s) => !mod.system!.placements().has(s.id)));
    mod.dispose();
    // The asset port drops a failed request itself. An empty file is given back once.
    assert.deepEqual([...h.releases].sort(), ASSETS.filter((id) => bad === 'empty' || id !== PROPS.chess_table.asset).sort());
  }
  await new Promise((r) => { setTimeout(r, 10); });
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('21. no shadow is cast, shadows are received, no lamp is left, and physics, keys and HUD are never touched', async () => {
  const h = harness(), touched: string[] = [];
  const spy = (port: string): unknown => new Proxy({}, { get: (_t, name) => { touched.push(port + '.' + String(name)); return () => undefined; }, set: (_t, name) => { touched.push(port + '.' + String(name)); return true; } });
  Object.assign(h.services, { hud: spy('hud'), input: spy('input'), events: spy('events'), save: spy('save') });
  const mod = await started(h);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
  });
  assert.equal(meshes, 2 * 20);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose();
  assert.deepEqual([...h.physicsCalls, ...touched], []);
});

test('22. everything is visible after loading and while the camera has no place, so the detail warmup meets all four kinds', async () => {
  const h = harness();
  h.camera.position.set(5000, 20, 5000);
  const mod = await started(h), sys = mod.system!;
  assert.equal(sys.stats().visible, 20, 'before the first frame');
  mod.frame!.stream!(FRAME);
  assert.equal(sys.stats().visible, 0, 'out of reach');
  for (const bad of [Number.NaN, Infinity]) {
    h.camera.position.set(5000, 20, 5000); mod.frame!.stream!(FRAME);
    h.camera.position.x = bad; mod.frame!.stream!(FRAME);
    assert.equal(sys.stats().visible, 20, String(bad));
  }
  mod.dispose();
  // The parent names this group in src/render/detail_warmup.ts. Once it does, name and place must fit.
  if (text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) { const q = new Group(); q.name = MODULE_NAME; assert.ok(isDeferredDetailRoot(q)); }
});

test('23. a prop is drawn within 130 m on the ground plane, at any height', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness(), mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 130).map((q) => q.id).sort());
  }
  mod.dispose();
});

test('24. a frame allocates nothing', async () => {
  const body = /\n  update\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_campus_props_b8/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|[\[{]\s*\.\.\.|= [\[{]|for \(const/);
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  for (let i = 0; i < 50_000; i++) stream!(FRAME);
  // Twenty small objects in each of these frames would fill the young generation many times over.
  let runs = 0;
  const collected = new PerformanceObserver((list) => { runs += list.getEntries().length; });
  collected.observe({ entryTypes: ['gc'] });
  for (let i = 0; i < 300_000; i++) stream!(FRAME);
  await new Promise((r) => { setTimeout(r, 20); });
  collected.disconnect();
  assert.ok(runs <= 3, runs + ' garbage collections');
  mod.dispose();
});

test('25. dispose() releases the files, frees every shared resource once and may be repeated', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().placed === 0);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.update();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20, 'the module can start again');
  mod.dispose();
});

test('26. a file that arrives after dispose() is freed, released once and never shown, also when the module has started again', async () => {
  const h = harness('ok', true), mod = createKuCampusPropsB8(h.services);
  await mod.init();
  const sys = mod.system!, pending = sys.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.deepEqual([sys.stats().placed, h.scene.children.length], [0, 0]);
  // A request that fails after dispose() changes nothing in the next life.
  const late = harness('broken', true), gone = createKuCampusPropsB8(late.services);
  await gone.init();
  const old = gone.system!, waiting = old.load();
  gone.dispose();
  await gone.init();
  late.settle();
  await waiting;
  await gone.system!.load();
  assert.deepEqual([old.stats().placed, gone.system!.stats().load, late.scene.children.length], [0, all('absent'), 1]);
  gone.dispose();
});

test('27. missing ground and broken numbers leave a spot out, posts stay plumb on a slope and tables lean with it', async () => {
  const s = PROP_SITES[0]!, ground = (y: number | null): WorldQuery => ({ ...anyWorld, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    assert.equal(seat(ground(y), s), null);
    const mod = await started(harness('ok', false, ground(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(anyWorld, { ...s, ...bad }), null);
  for (const q of [s, CHESS_SITES[0]!]) assert.deepEqual(new Vector3().setFromMatrixPosition(seat(ground(12), { ...q, lift: 0.13 })!).toArray(), [q.x, 12.13, q.z]);
  const up = new Vector3(), normal = new Vector3(-0.01, 1, 0.008).normalize();
  for (const q of PROP_SITES) { seat(slope, q)!.extractBasis(new Vector3(), up, new Vector3()); assert.ok(up.distanceTo(PROPS[q.kind].footing === 'plane' ? normal : new Vector3(0, 1, 0)) < 1e-9, q.id); }
});

test('28. the wiring adds one import, one entry right behind kuPlazaPropsB4 and one name for the warmup, and nothing else', () => {
  const rel = 'patches/w28_ku_campus_props_b8_wiring.patch', line = "import { createModule as kuCampusPropsB8 } from '../places/ku_campus_props_b8/module.ts';", patch = text(rel), lines = patch.split('\n');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((q) => q[1]), ['src/app/modules.ts', 'src/render/detail_warmup.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [3, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace(' kuPlazaPropsB4, kuHeroProps,', ' kuPlazaPropsB4, kuCampusPropsB8, kuHeroProps,'));
  assert.notEqual(plus[1], minus[0]);
  assert.equal(plus[2], "  ['ku_campus_props_b8', always],");
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts');
  if (modules.includes('kuCampusPropsB8')) {
    assert.ok(modules.includes(line));
    assert.match(modules, / kuPlazaPropsB4, (?:\w+, )*kuCampusPropsB8, (?:\w+, )*kuHeroProps,/);
    assert.equal(warmup.split("'ku_campus_props_b8'").length, 2, 'once, beside ku_plaza_props_b4');
    const root = new Group();
    root.name = MODULE_NAME;
    assert.ok(isDeferredDetailRoot(root));
  } else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});

test('29. the module is made of its four files, and its commit holds no map data and no assets', () => {
  assert.deepEqual(readdirSync(new URL('src/places/ku_campus_props_b8/', ROOT)).sort(), ['index.ts', 'module.ts', 'sites.ts', 'system.ts']);
  const files = execFileSync('git', ['log', '-n', '1', '--pretty=format:', '--name-only', '--', 'src/places/ku_campus_props_b8'], { cwd: ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
  assert.deepEqual(files.filter((f) => f.startsWith('public/data/') || f.startsWith('public/assets/')), []);
});
