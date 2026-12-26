/**
 * GameModule ku_campus_props_b10 against the real map, the ground that the city generator really draws, the walking lines and lanes of nav.bin,
 * the models and collision meshes of the landmarks, every other module of the game and mock models.
 *
 * The deployed files are not part of this repository. They are read from public/, or from the folder that KU_PROPS_B10_DATA names: world.json,
 * nav.bin, manifest.json and the eight models lie in it side by side, and the files of the landmarks below assets/ as on the server. Checks
 * whose files are not there are skipped.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Sphere, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { STUNT_JUMPS, LANDING_M, RAMP_LENGTH_M, RAMP_WIDTH_M, RUN_UP_M } from '../../src/gameplay/anam_stunt_jumps/catalog.ts';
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
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { ALLEY_SITES, EXTENTS as ALLEY_EXTENTS } from '../../src/places/anam_alley_craft/sites.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { HALF_D_M as PATIO_D, HALF_W_M as PATIO_W, PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { CROSSWALK_SITES, lengthOf, STRIP_WIDTH_M } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { HOUSES as BEOPHU_HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as mainGate } from '../../src/places/campus/generated/main_gate.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { HALF_M as ART_HALF, SCULPTURE_SITES } from '../../src/places/campus_art_sculptures/sites.ts';
import { CARPET_SITES, PATCH_RADIUS_M } from '../../src/places/campus_autumn_carpet/sites.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES, HALF_D_M as BOARD_D, HALF_W_M as BOARD_W } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES, HALF_D_M as STAGE_D, HALF_W_M as STAGE_W } from '../../src/places/campus_busking/sites.ts';
import { HALF_D_M as CAT_D, HALF_W_M as CAT_W, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES, PLINTH_HALF_M } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES as FAIR_SITES, HALF_D_M as FAIR_D, HALF_W_M as FAIR_W } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { HALF_D_M as PANEL_D, HALF_W_M as PANEL_W, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { HALF_D_M as ARCH_D, HALF_W_M as ARCH_W, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { BASE_R_M as PILLAR_R, PILLAR_SITES } from '../../src/places/campus_poster_pillars/sites.ts';
import { FOOTPRINTS as SPORT_FOOTPRINTS, PROP_SITES as SPORT_SITES } from '../../src/places/campus_sports_craft/sites.ts';
import { EXTENTS as TERRACE_EXTENTS, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { HALF_D_M as VIEW_D, HALF_W_M as VIEW_W, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { HALF_D_M as PAVILION_D, HALF_W_M as PAVILION_W, PAVILION_SITES } from '../../src/places/ku_campus_pavilions/sites.ts';
import {
  BOLLARD_SITES, CampusPropsB10System, CART_SITES, createKuCampusPropsB10, createModule, CULL_DISTANCE_M, MAILBOX_SITES, MAX_CONTACT_GAP_M, MAX_RELIEF_M, MAX_SLOPE, MIN_CART_DOOR_CLEARANCE_M, MIN_CART_QUEUE_M,
  MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_FOOD_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_MISSION_CLEARANCE_M, MIN_MODULE_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M,
  MIN_SIMILAR_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, NEWSPAPER_SITES, PAVEMENT_LIFT_M, pointOf, PROP_KINDS,
  PROP_SITES, PROPS, seat, SINK_M,
} from '../../src/places/ku_campus_props_b10/index.ts';
import type { KuCampusPropsB10Module, PropKind, PropSite, PropZone } from '../../src/places/ku_campus_props_b10/index.ts';
import { PROP_SITES as B5_SITES, PROPS as B5_PROPS } from '../../src/places/ku_campus_props_b5/sites.ts';
import { PROP_SITES as B6_SITES, PROPS as B6_PROPS } from '../../src/places/ku_campus_props_b6/sites.ts';
import { PROP_SITES as B7_SITES, PROPS as B7_PROPS } from '../../src/places/ku_campus_props_b7/sites.ts';
import { PROP_SITES as B8_SITES, PROPS as B8_PROPS } from '../../src/places/ku_campus_props_b8/sites.ts';
import { BASE_RADIUS_M as POLE_R, FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { HALF_D_M as STONE_D, HALF_W_M as STONE_W, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { PROP_SITES as HERO_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { DetailWarmup, isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import { shopFiles } from '../city/helpers.ts';

type P2 = readonly [number, number];
type Ring = readonly (readonly number[])[];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
/** Where the deployed files are: beside this repository, or in public/. */
const FOLDER = process.env.KU_PROPS_B10_DATA ? pathToFileURL(process.env.KU_PROPS_B10_DATA.replace(/\/*$/, '/')) : null;
const DATA = FOLDER ?? new URL('public/data/', ROOT), PROP_FILES = FOLDER ?? new URL('public/assets/props/', ROOT), ASSET_FILES = new URL(FOLDER ? 'assets/' : 'public/assets/', FOLDER ?? ROOT);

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
interface RealMap { readonly file: WorldFile; readonly world: WorldQuery; readonly ix: CityIndex; readonly cities: readonly CityIndex[]; readonly stairs: readonly Way[]; readonly drive: readonly Way[]; readonly crossings: readonly Way[]; readonly lanes: readonly Way[]; readonly walks: readonly Way[]; readonly wet: WorldFile['areas'] }

async function readMap(): Promise<RealMap | null> {
  if (!['world.json', 'nav.bin'].every((f) => existsSync(new URL(f, DATA)))) return null;
  const raw = readFileSync(new URL('nav.bin', DATA)), file = JSON.parse(readFileSync(new URL('world.json', DATA), 'utf8')) as WorldFile;
  const world = createWorld(file, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer), { nav } = world;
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
    file, world, ix: cities[0]!, cities, walks, lanes, stairs: waysOf(file.roads.filter((r) => r.kind === 'steps')),
    drive: waysOf(file.roads.filter((r) => r.drive && !r.tunnel)), crossings: waysOf(file.roads.filter((r) => r.kind === 'crossing')), wet: file.areas.filter((a) => /water|river|fountain/.test(a.kind)),
  };
}
const map = await readMap();
const onMap = (name: string, f: (m: RealMap) => void | Promise<void>): void => { test(name, { skip: map ? false : 'world.json and nav.bin are not there' }, () => f(map!)); };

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
const segmentDistance = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
};
const middleOf = (r: Ring): P2 => [r.reduce((q, p) => q + p[0]!, 0) / r.length, r.reduce((q, p) => q + p[1]!, 0) / r.length];
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number => (inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity));
const closeTo = (s: PropSite, ring: Ring, m = 12): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!);
  return s.x > Math.min(...xs) - m && s.x < Math.max(...xs) + m && s.z > Math.min(...zs) - m && s.z < Math.max(...zs) + m;
};
const at = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): P2 => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
/** Grid over the whole footprint, at most this far apart, edges included. */
function plan(s: PropSite, gap = 0.1): P2[] {
  const { width: w, depth: d } = PROPS[s.kind], nu = Math.ceil(w / gap), nv = Math.ceil(d / gap), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(at(s, w * (i / nu - 0.5), d * (k / nv - 0.5)));
  return out;
}
/** Distance from a point to the footprint; 0 inside. */
function toBody(s: PropSite, x: number, z: number): number {
  const { width: w, depth: d } = PROPS[s.kind], sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - w / 2), Math.max(0, Math.abs(dx * sin + dz * cos) - d / 2));
}
/** Least distance from the footprint to a line, sampled every 0.1 m. */
function toLine(s: PropSite, a: P2, b: P2): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
  let least = Infinity;
  for (let i = 0; i <= n; i++) least = Math.min(least, toBody(s, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n));
  return least;
}
const nearWays = (s: PropSite, list: readonly Way[], reach: number): Way[] => list.filter((q) => segmentDistance(s.x, s.z, q.a, q.b) - q.half < reach);
const edgeOf = (list: readonly Way[], x: number, z: number): number => list.reduce((d, q) => Math.min(d, segmentDistance(x, z, q.a, q.b) - q.half), Infinity);
/** Ground in front of the side that people use, over its whole width. */
function ahead(s: PropSite, deep: number, f: (x: number, z: number, far: number) => void): void {
  const { width: w, depth: d } = PROPS[s.kind];
  for (let i = -10; i <= 10; i++) for (let b = 0.05; b <= deep + 1e-9; b += 0.05) { const [x, z] = at(s, (w * i) / 20, d / 2 + b); f(x, z, b); }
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

async function readModel(url: URL): Promise<Group> {
  // The loader looks for the global object under its browser name.
  (globalThis as { self?: unknown }).self ??= globalThis;
  const b = unpacked(url), loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Pictures are not needed here and cannot be unpacked without a browser.
  loader.setKTX2Loader({ load: (_url: string, done: (t: Texture) => void) => { done(new Texture()); } } as unknown as Parameters<GLTFLoader['setKTX2Loader']>[0]);
  const { scene } = await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
  scene.updateMatrixWorld(true);
  return scene;
}

/** Buildings and grounds of the landmark modules, as their builds describe them. */
interface Landmark { id: string; lane: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
async function landmarks(): Promise<Landmark[]> {
  const found = new Map<string, Landmark>(), places = new URL('src/places/', ROOT);
  const dig = (o: unknown, lane: string, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Landmark>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') found.set(String(q.id), { ...(q as Landmark), lane }); else for (const v of Object.values(o)) dig(v, lane, depth + 1);
  };
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('origin')) dig({ ...(await import(new URL(f, dir).href) as object) }, d, 0);
  }
  assert.ok(found.size >= 20, found.size + ' landmarks');
  return [...found.values()];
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
  sign.name = 'front'; sign.castShadow = true; sign.position.set(0, 0.5, depth / 2 - 0.01);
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
async function started(h: Harness): Promise<KuCampusPropsB10Module> {
  const mod = createKuCampusPropsB10(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ASSETS = PROP_KINDS.map((k) => PROPS[k].asset);
const all = (state: string): Record<string, string> => Object.fromEntries(PROP_KINDS.map((k) => [k, state]));

// ---- everything that stands around

/** A point that belongs to something else: its own radius, and the gap that a footprint keeps from it. */
interface Thing { readonly what: string; readonly x: number; readonly z: number; readonly radius: number; readonly gap: number }
type Disc = readonly [x: number, z: number, reach: number];
/** Nothing asks for more than the 5 m around a stop of the buses. */
const FAR = 5.5;
/** Points in squares of four metres. Only what lies near one of the watched discs is kept. */
class Field {
  readonly #squares = new Map<number, Map<string, Thing>>();
  /** Squares that a watched disc touches. */
  readonly #watched = new Set<number>();
  /** How many points each source has brought near a watched disc. */
  readonly met = new Map<string, number>();
  constructor(watched: readonly Disc[]) {
    for (const [x, z, r] of watched) for (let i = Math.floor((x - r) / 4); i <= Math.floor((x + r) / 4); i++) for (let k = Math.floor((z - r) / 4); k <= Math.floor((z + r) / 4); k++) this.#watched.add(Field.#key(i, k));
  }
  static #key(i: number, k: number): number { return (i + 4096) * 8192 + k + 4096; }
  watches(x0: number, x1: number, z0: number, z1: number): boolean {
    const i0 = Math.floor(x0 / 4), i1 = Math.floor(x1 / 4), k0 = Math.floor(z0 / 4), k1 = Math.floor(z1 / 4);
    // Something as large as a whole street is always looked at.
    if (!((i1 - i0 + 1) * (k1 - k0 + 1) <= this.#watched.size)) return true;
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) if (this.#watched.has(Field.#key(i, k))) return true;
    return false;
  }
  add(source: string, id: string, x: number, z: number, radius: number, gap: number): void {
    if (!this.watches(x, x, z, z)) return;
    this.met.set(source, (this.met.get(source) ?? 0) + 1);
    const key = Field.#key(Math.floor(x / 4), Math.floor(z / 4)), what = source + (id ? ' ' + id : '');
    let square = this.#squares.get(key);
    if (!square) this.#squares.set(key, (square = new Map()));
    // Points within the same five centimetres count once.
    square.set(what + Math.round(x * 20) + ',' + Math.round(z * 20), { what, x, z, radius, gap });
  }
  box(source: string, id: string, q: { x: number; z: number; yaw: number }, x0: number, x1: number, z0: number, z1: number, gap: number): void {
    const r = Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1));
    if (!this.watches(q.x - r, q.x + r, q.z - r, q.z + r)) return;
    const nu = Math.max(1, Math.ceil((x1 - x0) / 0.12)), nv = Math.max(1, Math.ceil((z1 - z0) / 0.12));
    for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) this.add(source, id, ...at(q, x0 + ((x1 - x0) * i) / nu, z0 + ((z1 - z0) * k) / nv), 0, gap);
  }
  /** Samples a triangle every 0.15 m and keeps the points for which the height above the ground says so. */
  triangle(source: string, id: string, a: Vector3, b: Vector3, c: Vector3, gap: number, keep: (over: number) => boolean, ground: (x: number, z: number) => number): void {
    if (!this.watches(Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z))) return;
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.15));
    for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
      const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n;
      if (this.watches(x, x, z, z) && keep((a.y * u + b.y * v + c.y * w) / n - ground(x, z))) this.add(source, id, x, z, 0, gap);
    }
  }
  #around(s: PropSite, reach: number, f: (q: Thing, d: number) => void): void {
    for (let i = Math.floor((s.x - reach) / 4); i <= Math.floor((s.x + reach) / 4); i++) for (let k = Math.floor((s.z - reach) / 4); k <= Math.floor((s.z + reach) / 4); k++)
      for (const q of this.#squares.get(Field.#key(i, k))?.values() ?? []) f(q, toBody(s, q.x, q.z) - q.radius);
  }
  /** What comes closer to this footprint than it may, with the distance in metres. */
  against(s: PropSite): string[] {
    const { width, depth } = PROPS[s.kind], least = new Map<string, number>();
    this.#around(s, Math.hypot(width, depth) / 2 + FAR, (q, d) => {
      if (d < (s.kind === 'coffee_cart' && q.what.startsWith('door ') ? MIN_CART_DOOR_CLEARANCE_M : q.gap)) least.set(q.what, Math.min(d, least.get(q.what) ?? Infinity));
    });
    return [...least].map(([what, d]) => what + ' at ' + d.toFixed(2) + ' m');
  }
  /** Things on the straight way from the front of a prop to a point before it, 0.6 m wide. */
  between(s: PropSite, x: number, z: number, which: RegExp): string[] {
    const [fx, fz] = at(s, 0, PROPS[s.kind].depth / 2 + 0.05), out = new Set<string>();
    this.#around(s, Math.hypot(x - s.x, z - s.z) + 1, (q) => { if (which.test(q.what) && segmentDistance(q.x, q.z, [fx, fz], [x, z]) - q.radius < 0.3) out.add(q.what); });
    return [...out];
  }
}

/** Trees, shrubs, beds, lamps, poles, signals, benches, bins and stops of the generated city, and the surveyed things of the streets. */
function addCity(f: Field, m: RealMap, chunks: Iterable<string>): void {
  const gap = MIN_PROP_CLEARANCE_M, list = [...chunks];
  for (const ix of m.cities) {
    for (const keepOff of [[], [...CHAMSARI_STANDS, ...HERO_STANDS].map((q) => [q.x, q.z] as const)]) {
      const layout = planLayout(ix, keepOff);
      for (const t of layout.trees) f.add('city tree', t.name, t.x, t.z, 0.35, gap);
      for (const p of layout.props) f.add('city prop', p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.2 : 0.45, gap);
    }
    for (const key of list) {
      for (const p of furnitureOf(ix, key)) f.box('city furniture', p.kind, p, -EXTENT[p.kind][0], EXTENT[p.kind][0], -EXTENT[p.kind][1], EXTENT[p.kind][1], gap);
      for (const t of treesOf(ix, key)) f.add('city tree', '', t.x, t.z, 0.35, gap);
      for (const q of signalsOf(ix, key)) f.add('city signal', '', q.x, q.z, 0.3, gap);
      for (const q of shrubsOf(ix, key)) f.add('city shrub', '', q[0], q[2], 0.4, gap);
      for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.25) for (let w = BED_GAP; w <= BED_GAP + BED_DEPTH + 1e-9; w += BED_DEPTH / 4) f.add('city bed', '', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0, gap);
    }
    for (const p of campusLamps(ix)) f.add('city lamp', '', p.x, p.z, 0.2, gap);
    for (const r of ix.data.roads) for (const p of polesOf(ix, r)) f.add('city pole', '', p.x, p.z, 0.2, gap);
  }
  for (const p of m.world.points) if (p.kind === 'crossing') f.add('city crossing', '', p.position.x, p.position.z, 0, MIN_CROSSING_CLEARANCE_M); else f.add('city point', p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2 : 0.35, gap);
  for (const s of surveyed) { for (const q of s.items) if (!/^(road|streetBanner)/.test(q.kind)) f.add('city survey', q.kind, q.x, q.z, 0.4, gap); for (const q of s.shops) if (q.floor === 0) f.add('door', q.id, q.position[0], q.position[1], q.width / 2, MIN_DOOR_CLEARANCE_M); }
}

/** Neighbours whose placements are looked at by name. A module that comes later is met by addDrawn(). */
const NEIGHBOURS = [
  'ku_plaza_props_b4', 'ku_campus_props_b5', 'ku_campus_props_b6', 'ku_campus_props_b7', 'ku_campus_props_b8', 'ku_campus_pavilions', 'ku_hero_props', 'anam_v4_props_b2', 'ku_signature_props', 'ku_ceremonial_flags', 'ku_college_monoliths', 'campus_poster_pillars', 'campus_photo_frames', 'campus_boards', 'anam_smart_crosswalks', 'campus_autumn_carpet',
  'campus_art_sculptures', 'campus_monuments', 'campus_history_walk', 'campus_viewpoints', 'campus_clocks', 'campus_club_fair', 'campus_cat_shelters', 'campus_busking', 'campus_bike_stations', 'anam_parked_fleet', 'anam_food_stalls', 'anam_cafe_patios', 'anam_bus_shelters',
  'anam_alley_craft', 'anam_subway_craft', 'anam_street_murals', 'campus_sports_craft', 'campus_terraces', 'campus_gates', 'anam_front_district', 'chamsari_life', 'tripo_heroes', 'hospital_district', 'beophu_district', 'weather_life',
] as const;
type Neighbour = (typeof NEIGHBOURS)[number];
/** Models from files draw nothing here. A module that comes later and lists PROP_SITES with the sizes in PROPS is therefore found by itself. */
interface Later { readonly module: string; readonly id: string; readonly x: number; readonly z: number; readonly yaw: number; readonly width: number; readonly depth: number }
const LATER: Later[] = [];
for (const [, name] of text('src/app/modules.ts').matchAll(/from '\.\.\/places\/(\w+)\/module\.ts'/g)) {
  const url = new URL('src/places/' + name + '/sites.ts', ROOT);
  if (name === MODULE_NAME || (NEIGHBOURS as readonly string[]).includes(name!) || !existsSync(url)) continue;
  const { PROP_SITES: list, PROPS: specs } = await import(url.href) as { PROP_SITES?: readonly { id: string; kind: string; x: number; z: number; yaw: number }[]; PROPS?: Readonly<Record<string, { width?: number; depth?: number }>> };
  for (const q of list ?? []) { const { width, depth } = specs?.[q.kind] ?? {}; if (width && depth) LATER.push({ module: name!, id: q.id, x: q.x, z: q.z, yaw: q.yaw, width, depth }); }
}
/** Placements that the neighbouring modules publish, with the ground that people need before them. */
function addNeighbours(f: Field): ReadonlyMap<Neighbour, number> {
  const seen = new Map<Neighbour, number>(), wide = MIN_MODULE_CLEARANCE_M, near = MIN_PROP_CLEARANCE_M;
  const box = (module: Neighbour, id: string, q: { x: number; z: number; yaw: number }, x0: number, x1: number, z0: number, z1: number, gap = wide): void => { seen.set(module, (seen.get(module) ?? 0) + 1); f.box('neighbour', module + ' ' + id, q, x0, x1, z0, z1, gap); };
  const half = (module: Neighbour, id: string, q: { x: number; z: number; yaw: number }, w: number, d: number, gap = wide): void => { box(module, id, q, -w, w, -d, d, gap); };
  const models = (module: Neighbour, list: readonly { id: string; x: number; z: number; yaw: number; width: number; depth: number; ahead: number }[]): void => {
    for (const q of list) { half(module, q.id, q, q.width / 2, q.depth / 2); f.box('neighbour', module + ' front of ' + q.id, q, -q.width / 2, q.width / 2, q.depth / 2, q.depth / 2 + q.ahead, near); }
  };
  models('ku_plaza_props_b4', PLAZA_SITES.map((q) => ({ ...q, ...PLAZA_PROPS[q.kind], ahead: 1.8 })));
  models('ku_campus_props_b5', B5_SITES.map((q) => ({ ...q, ...B5_PROPS[q.kind], ahead: 1.8 })));
  models('ku_campus_props_b6', B6_SITES.map((q) => ({ ...q, ...B6_PROPS[q.kind], ahead: 1.8 })));
  models('ku_campus_props_b7', B7_SITES.map((q) => ({ ...q, ...B7_PROPS[q.kind], ahead: 1.8 })));
  models('ku_campus_props_b8', B8_SITES.map((q) => ({ ...q, ...B8_PROPS[q.kind], ahead: 1.8 })));
  for (const q of PAVILION_SITES) half('ku_campus_pavilions', q.id, q, PAVILION_W, PAVILION_D);
  for (const q of LATER) f.box('neighbour', q.module + ' ' + q.id, q, -q.width / 2, q.width / 2, -q.depth / 2, q.depth / 2, wide);
  models('ku_hero_props', HERO_SITES.map((q) => ({ ...q, ...HERO_PROPS[q.kind], ahead: 1.8 })));
  models('anam_v4_props_b2', V4_SITES.map((q) => ({ ...q, ...V4_PROPS[q.kind], ahead: 1.8 })));
  for (const q of KU_SITES) {
    const { width, depth, front, openM } = KU_PROPS[q.kind], w = width / 2, d = depth / 2, open = Math.min(5, openM);
    half('ku_signature_props', q.id, q, w, d);
    // Guests queue before the hatch of a truck, and people read a kiosk.
    if (front === '-x') f.box('neighbour', 'ku_signature_props front of ' + q.id, q, -w - open, -w, -d, d, near); else f.box('neighbour', 'ku_signature_props front of ' + q.id, q, -w, w, d, d + open, near);
  }
  for (const q of FLAG_SITES) half('ku_ceremonial_flags', q.id, q, Math.max(...POLES.map((p) => Math.abs(p.u))) + POLE_R, POLE_R);
  for (const q of MONOLITH_SITES) half('ku_college_monoliths', q.id, q, STONE_W, STONE_D);
  for (const q of PILLAR_SITES) half('campus_poster_pillars', q.id, q, PILLAR_R, PILLAR_R);
  // Somebody takes a picture from before the frame.
  for (const q of PHOTO_FRAME_SITES) { half('campus_photo_frames', q.id, q, ARCH_W, ARCH_D); f.box('neighbour', 'campus_photo_frames view of ' + q.id, q, -ARCH_W, ARCH_W, ARCH_D, ARCH_D + 4, near); }
  for (const q of BOARD_SITES) half('campus_boards', q.id, q, BOARD_W, BOARD_D);
  for (const q of CROSSWALK_SITES) for (const [i, [x, z]] of q.strips.entries()) half('anam_smart_crosswalks', q.id + i, { x, z, yaw: q.yaw }, lengthOf(q.cells) / 2, STRIP_WIDTH_M / 2);
  // Leaves lie flat, but nothing stands on them.
  for (const q of CARPET_SITES) for (const [x, z] of q.patches) { seen.set('campus_autumn_carpet', (seen.get('campus_autumn_carpet') ?? 0) + 1); f.add('neighbour', 'campus_autumn_carpet ' + q.id, x, z, PATCH_RADIUS_M, 0.1); }
  for (const q of SCULPTURE_SITES) half('campus_art_sculptures', q.id, q, ART_HALF, ART_HALF);
  for (const q of allCampusMonumentSites()) half('campus_monuments', q.id, q, q.halfW, q.halfD);
  for (const q of HISTORY_SITES) { half('campus_history_walk', q.id, q, PANEL_W, PANEL_D); f.box('neighbour', 'campus_history_walk readers of ' + q.id, q, -PANEL_W, PANEL_W, PANEL_D, PANEL_D + 2.8, near); }
  for (const q of VIEW_SITES) half('campus_viewpoints', q.id, q, VIEW_W, VIEW_D);
  for (const q of CLOCK_SITES) half('campus_clocks', q.id, q, PLINTH_HALF_M, PLINTH_HALF_M);
  for (const q of FAIR_SITES) half('campus_club_fair', q.id, q, FAIR_W, FAIR_D);
  for (const q of CAT_SITES) half('campus_cat_shelters', q.id, q, CAT_W, CAT_D);
  for (const q of BUSKING_SITES) { half('campus_busking', q.id, q, STAGE_W, STAGE_D); f.box('neighbour', 'campus_busking audience of ' + q.id, q, -STAGE_W, STAGE_W, STAGE_D, STAGE_D + 3, near); }
  for (const q of BIKE_STATIONS) half('campus_bike_stations', q.id, q, STATION_W, STATION_D);
  for (const q of FLEET_SITES) half('anam_parked_fleet', q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2);
  for (const q of STALL_SITES) half('anam_food_stalls', q.id, q, q.halfW, q.halfD);
  for (const q of PATIO_SITES) half('anam_cafe_patios', q.id, q, PATIO_W, PATIO_D);
  for (const q of SHELTER_SITES) half('anam_bus_shelters', q.id, q, 1.9, 0.95);
  for (const q of ALLEY_SITES) half('anam_alley_craft', q.id, q, ALLEY_EXTENTS[q.kind].halfW, ALLEY_EXTENTS[q.kind].halfD, near);
  for (const e of EXIT_SITES) { half('anam_subway_craft', e.id, { x: e.stairs.x, z: e.stairs.z, yaw: 0 }, 0.1, 0.1, 4); for (const q of [e.pole, ...e.bollards]) f.add('neighbour', 'anam_subway_craft ' + e.id, q.x, q.z, 0, wide); }
  // Nothing hides a painted wall.
  for (const q of MURAL_SITES) box('anam_street_murals', q.id, q, -q.width / 2, q.width / 2, 0, 2);
  for (const q of SPORT_SITES) { const { u0, u1, v0, v1 } = SPORT_FOOTPRINTS[q.kind]; box('campus_sports_craft', q.id, q, u0, u1, v0, v1); }
  for (const q of TERRACE_SITES) half('campus_terraces', q.kind + ' ' + q.id, q, TERRACE_EXTENTS[q.kind].halfW, TERRACE_EXTENTS[q.kind].halfD);
  // The box around the long wall beside 안암로 also holds the ground before and behind it.
  for (const g of GATE_SITES) if (g.id !== 'anam_wall') { const [x0, x1, z0, z1] = g.footprint as [number, number, number, number]; box('campus_gates', g.id, { x: g.origin[0]!, z: g.origin[2]!, yaw: g.yaw }, x0, x1, z0, z1, near); }
  for (const q of FRONT_STANDS) { const { min, max, mount } = FRONT_KINDS[q.model]; if (mount === 'ground' || q.lift + min[1] < 3) box('anam_front_district', q.id, { ...q, yaw: q.turn }, min[0], max[0], min[2], max[2], near); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); half('chamsari_life', q.model + ' ' + q.id, { ...q, yaw: q.turn }, w, d, near); }
  // The statue of the tiger stands on two steps of granite.
  for (const q of HERO_STANDS) if (q.fixedY === null) half('tripo_heroes', q.id, { ...q, yaw: q.turn }, q.base === 'plinth' ? 3.2 : 1.2, q.base === 'plinth' ? 3.2 : 0.8);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; half('hospital_district', q.kind, q, foot[0]!, foot[1]!, near); }
  for (const q of beophu.STANDS) { const [a, b, c, d] = beophu.boxOf(q); box('beophu_district', q.id, { x: q.x, z: q.z, yaw: q.turn }, a, b, c, d, near); }
  for (const q of UMBRELLA_STAND_SITES) half('weather_life', q.id, { x: q.x, z: q.z, yaw: 0 }, 0.4, 0.4);
  return seen;
}

/** Places that answer E, courses, delivery points, animals, and every point of the missions, events and activities. */
function addSpots(f: Field): void {
  const put = (source: string, list: readonly { readonly id: string; readonly at: readonly number[] }[], gap = MIN_SPOT_CLEARANCE_M): void => { assert.ok(list.length > 0, source); for (const q of list) f.add('spot ' + source, q.id, q.at[0]!, q.at.at(-1)!, 0, gap); };
  const flat = (list: readonly { readonly id: string; readonly x: number; readonly z: number }[]): { id: string; at: P2 }[] => list.map((q) => ({ id: q.id, at: [q.x, q.z] }));
  put('interaction', allInteractionPoints()); put('job', [...JOB_SPOTS, ...PRESS_SITES]); put('sport', SPORT_SPOTS.map((q) => ({ id: q.title, at: q.at }))); put('badge', TIGER_BADGES); put('trap', SPEED_TRAPS.map((q) => ({ id: q.id, at: q.pole })));
  put('quiz', QUIZ_SPOTS); put('shuttle', SHUTTLE_STOPS); put('photo', ANAM_12_LANDMARKS); put('delivery', [...PICKUP_HUBS, ...DROP_SPOTS]); put('run', COURSES.flatMap((c) => [{ id: c.id + ' start', at: c.start }, ...c.checkpoints.map((q) => ({ id: c.id + ' ' + q.name, at: q.at }))]));
  put('lost', flat(LOST_ITEMS)); put('taxi', TAXI_STOPS.flatMap((q) => [{ id: q.id, at: q.at }, { id: q.id + ' sign', at: q.sign }]));
  put('view', flat(VIEW_SITES)); put('board', flat(BOARD_SITES)); put('stall', flat(STALL_SITES)); put('tent', flat(FAIR_SITES)); put('clock', flat(CLOCK_SITES)); put('stage', flat(BUSKING_SITES)); put('panel', flat(HISTORY_SITES)); put('cats', flat(CAT_SITES)); put('bikes', flat(BIKE_STATIONS)); put('frame', flat(PHOTO_FRAME_SITES));
  put('animal', allHabitatSpots()); put('tiger', TIGER_SITES); put('cheer', [{ id: '', at: CHEER_SPOT }, { id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }]);
  for (const d of DOG_SPECS) put('dog', [d.home, ...d.patrol].map((q) => ({ id: d.id, at: q })), 1.2);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((n) => { const u = new URL(n, dir); return statSync(u).isDirectory() ? walk(new URL(n + '/', dir)) : n.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let points = 0;
  const dig = (o: unknown, file: string, id: string): void => {
    if (!o || typeof o !== 'object') return;
    // Things to use have fixed places in these files; the rest are marks of missions that people pass.
    const q = o as { x?: unknown; z?: unknown }, gap = /^(map|ku_activities|activities|world_events)\.json/.test(file) && !/litter|rides|speedTraps/.test(id) ? MIN_SPOT_CLEARANCE_M : MIN_MISSION_CLEARANCE_M;
    if (num(q.x) && num(q.z)) { points++; f.add('content', file + id, q.x, q.z, 0, gap); }
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) { points++; f.add('content', file + id, o[0] as number, o[o.length - 1] as number, 0, gap); }
    for (const [k, v] of Object.entries(o)) dig(v, file, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!, '');
  assert.ok(points > 2000, points + ' points of public/content');
}

function addBuses(f: Field, world: WorldQuery): void {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  // The courses of anam_drift_zones: a point of the roadway with its width.
  for (const q of DRIFT_ZONES) for (const [x, z, width] of q.points) f.add('drift course', q.id, x, z, width / 2, MIN_ROAD_CLEARANCE_M);
  // Cars take a run-up before the ramps of anam_stunt_jumps and land behind them.
  for (const q of STUNT_JUMPS) { const h = (q.headingDeg * Math.PI) / 180, reach = RAMP_LENGTH_M / 2; for (let v = -reach - RUN_UP_M; v <= reach + LANDING_M; v += 0.5) f.add('stunt jump', q.id, q.x + Math.sin(h) * v, q.z - Math.cos(h) * v, RAMP_WIDTH_M / 2, 1); }
  // Half of a bus, and 0.75 m of air.
  for (const r of routes) { for (const p of r.points) f.add('bus line', r.spec.id, p.x, p.z, 1.25, 0.75); for (const q of r.stops) f.add('bus stop', q.name, q.x, q.z, 0, 5); }
}

/** Modules that need the files of their models, a page or a build by Vite. Their places are in addNeighbours(), FLOORS, MODELS and addCollision(). */
const NOT_HERE: ReadonlySet<string> = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);
/** Starts every other place, game and actor module that src/app/modules.ts names and keeps what it draws between the ground and 3.1 m. */
async function addDrawn(f: Field, world: WorldQuery): Promise<{ readonly names: readonly string[]; readonly drew: ReadonlySet<string>; readonly silent: ReadonlySet<string> }> {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith('/' + MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), ball = new Sphere(), drew = new Set<string>(), silent = new Set<string>(), ground = (x: number, z: number): number => world.terrainHeight(x, z);
  for (const path of names) {
    const h = harness('missing'), name = path.split('/')[1]!;
    // Culling must not hide anything from this test, and lamps that come on after dark count as well.
    h.camera.position.set(Number.NaN, 20, Number.NaN);
    h.environment.night = 1;
    let mod: GameModule;
    try {
      const { createModule: create } = await import(new URL('src/' + path + '/module.ts', ROOT).href) as { createModule: ModuleFactory };
      mod = create({ ...h.services, hud: emptyHud(), entities: { playerId: 1, get: () => null } } as unknown as Services);
      await mod.init();
    } catch (e) {
      assert.ok(NOT_HERE.has(path), path + ' does not start: ' + String(e));
      silent.add(path);
      continue;
    }
    h.scene.updateMatrixWorld(true);
    // Garlands and signs hang above. Paint lies flat, but nothing may cover the crossings and lines of road_craft either.
    const keep = (over: number): boolean => over <= 3.1 && (over >= 0.06 || (name === 'road_craft' && over > -1));
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!points || points.count === 0) return;
      drew.add(path);
      if (!g.boundingSphere) g.computeBoundingSphere();
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        const { center: c, radius: r } = ball.copy(g.boundingSphere!).applyMatrix4(m);
        if (Number.isFinite(r) && !f.watches(c.x - r, c.x + r, c.z - r, c.z + r)) continue;
        for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          f.triangle('module', name + (o.name ? ' ' + o.name : ''), ...corners, MIN_PROP_CLEARANCE_M, keep, ground);
        }
      }
    });
    mod.dispose?.();
  }
  return { names, drew, silent };
}

/** Collision meshes of the landmarks, where the assets are there. Returns how many files were read. */
async function addCollision(f: Field, world: WorldQuery): Promise<number> {
  const dir = ASSET_FILES;
  if (!existsSync(dir)) return 0;
  const find = (d: URL): URL[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(new URL(e.name + '/', d)) : /collision\.bin$/.test(e.name) ? [new URL(e.name, d)] : []));
  const frames = new Map((await landmarks()).map((l) => [l.id, l])), corners = [new Vector3(), new Vector3(), new Vector3()] as const, ground = (x: number, z: number): number => world.terrainHeight(x, z);
  let files = 0;
  for (const u of find(dir)) {
    // <id>/collision.bin, <id>.collision.bin or <id>_collision.bin
    const [folder, name] = u.pathname.split('/').slice(-2) as [string, string], id = name === 'collision.bin' ? folder : name.replace(/[._]collision\.bin$/, '');
    const hero = HERO_STANDS.find((q) => q.id === id), house = BEOPHU_HOUSES.find((q) => q.id === 'beophu_' + id), l = frames.get(id) ?? (id === 'media_hall' ? [...frames.values()].find((q) => q.origin[0] === -268 && q.origin[2] === 170) : undefined);
    const frame = l ? { x: l.origin[0]!, y: l.origin[1]!, z: l.origin[2]!, yaw: l.yaw } : house ? { x: house.origin[0]!, y: house.origin[1]!, z: house.origin[2]!, yaw: 0 } : hero ? { x: hero.x, y: world.ground(hero.x, hero.z)!.y + hero.lift, z: hero.z, yaw: hero.turn } : null;
    assert.ok(frame, 'nobody knows where ' + u.pathname + ' stands');
    const file = readFileSync(u), b = file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file) : file, raw = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, [nv, nf] = new Uint32Array(raw, 0, 2) as unknown as [number, number];
    assert.equal(raw.byteLength, 8 + nv * 12 + nf * 12, u.pathname);
    const at_ = new Float32Array(raw, 8, nv * 3), index = new Uint32Array(raw, 8 + nv * 12, nf * 3), turn = new Matrix4().makeRotationY(frame.yaw).setPosition(frame.x, frame.y, frame.z);
    for (let i = 0; i < index.length; i += 3) {
      corners.forEach((v, j) => v.fromArray(at_, index[i + j]! * 3).applyMatrix4(turn));
      // Rooms below the lawn and roofs above it are in nobody's way.
      f.triangle('collision', id, ...corners, MIN_PROP_CLEARANCE_M, (over) => over > 0.06 && over < 3.1, ground);
    }
    files++;
  }
  return files;
}

/** The near models of the landmarks, where they are there: trees, planters, lamps and walls that the collision meshes may leave out. */
async function addLandmarks(f: Field, world: WorldQuery): Promise<number> {
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), ground = (x: number, z: number): number => world.terrainHeight(x, z);
  let files = 0;
  for (const l of await landmarks()) {
    const id = l.id.replaceAll('-', '_'), rel = ['landmarks/' + l.lane + '/' + id + '/lod0.glb', ...(l.lane === id || l.lane === 'science_plaza' ? ['landmarks/' + l.lane + '/lod0.glb'] : []), 'campus/' + id + '/lod0.glb'].find((p) => existsSync(new URL(p, ASSET_FILES)));
    if (!rel) continue;
    const model = await readModel(new URL(rel, ASSET_FILES)), frame = new Matrix4().makeRotationY(l.yaw).setPosition(l.origin[0]!, l.origin[1]!, l.origin[2]!);
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        m.premultiply(frame);
        for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          f.triangle('landmark', l.lane + '.' + id, ...corners, MIN_PROP_CLEARANCE_M, (over) => over > 0.06 && over < 3.1, ground);
        }
      }
    });
    files++;
  }
  return files;
}

interface Around { readonly field: Field; readonly collisionFiles: number; readonly landmarkFiles: number; readonly doors: number; readonly neighbours: ReadonlyMap<Neighbour, number>; readonly started: Awaited<ReturnType<typeof addDrawn>> }
async function fieldAround(m: RealMap, watched: readonly Disc[]): Promise<Around> {
  const field = new Field(watched), chunks = new Set<string>();
  for (const [x, z, r] of watched) for (let a = -r - 14; a <= r + 14; a += 14) for (let b = -r - 14; b <= r + 14; b += 14) chunks.add(chunkOf(x + a, z + b));
  addCity(field, m, chunks); addSpots(field); addBuses(field, m.world);
  const neighbours = addNeighbours(field), started_ = await addDrawn(field, m.world);
  let doors = 0;
  for (const l of await landmarks()) for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; field.add('door', l.id + '.' + a.id, ...at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!), 0, MIN_DOOR_CLEARANCE_M); }
  return { field, neighbours, started: started_, doors, collisionFiles: await addCollision(field, m.world), landmarkFiles: await addLandmarks(field, m.world) };
}

/** Outdoor floors of the landmarks: they lie on another height than the terrain, and people walk on them. */
interface Floor { readonly id: string; readonly y: number; readonly ring: Ring }
const FLOORS: readonly Floor[] = (await landmarks()).flatMap((l) => (l.floors ?? []).map((q) => ({ id: l.id + '.' + q.id, y: q.y + l.origin[1]!, ring: q.ring.map(([x, z]) => at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x!, z!)) })));
/** The models of the campus bring paving, trees and walls of their own, which world.ground() knows nothing about. Their box covers all of it. */
const MODELS: readonly Ring[] = [centralPlaza, mainGate, mainHall].map((l) => {
  const [x0, x1, z0, z1] = l.footprint as unknown as [number, number, number, number], frame = { x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw };
  return [at(frame, x0, z0), at(frame, x1, z0), at(frame, x1, z1), at(frame, x0, z1)];
});

const TAKEN: ReadonlySet<string> = new Set(['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground']);
/** Everything on the map that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(m: RealMap, s: PropSite): string[] {
  const out: string[] = [], body = plan(s), { file, world } = m;
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null))) out.push('inside a building');
  // The cities also know the buildings of the shop survey, where that is there.
  const rings: Ring[] = [...m.cities.flatMap((c) => c.footprints.in(s.x - 8, s.z - 8, s.x + 8, s.z + 8).map((f) => f.ring)), ...file.buildings.filter((b) => closeTo(s, b.ring)).map((b) => b.ring)];
  if (rings.some((r) => body.some(([x, z]) => ringDistance(x, z, r) < (s.kind === 'coffee_cart' ? MIN_CART_DOOR_CLEARANCE_M : MIN_WALL_CLEARANCE_M)))) out.push('at a wall');
  const drive = [...nearWays(s, m.drive, 9), ...nearWays(s, m.lanes, 9)];
  if (body.some(([x, z]) => edgeOf(drive, x, z) < MIN_ROAD_CLEARANCE_M || m.cities.some((c) => c.roadEdge(x, z) < MIN_ROAD_CLEARANCE_M))) out.push('on the carriageway');
  if (nearWays(s, m.walks, 9).some((q) => toLine(s, q.a, q.b) < MIN_WALK_LINE_CLEARANCE_M)) out.push('on a walking line');
  const crossings = nearWays(s, m.crossings, 9), stairs = nearWays(s, m.stairs, 9);
  if (body.some(([x, z]) => edgeOf(crossings, x, z) < MIN_CROSSING_CLEARANCE_M)) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (m.wet.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (body.some(([x, z]) => edgeOf(stairs, x, z) < MIN_STAIR_CLEARANCE_M || m.cities.some((c) => onSteps(c, x, z, MIN_STAIR_CLEARANCE_M)) || ['stairs', 'water', 'indoor', 'ice'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('on stairs');
  if (body.some(([x, z]) => m.cities.some((c) => beforeDoor(c, x, z, 0.3)))) out.push('before a door');
  // The map calls the paved plaza of the science campus 'bleachers'; its real steps are in FLOORS and in the collision mesh.
  if (file.areas.some((a) => TAKEN.has(a.kind) && a.name !== '자연계 중앙광장' && closeTo(s, a.ring) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch, a building site or in a parking bay');
  // Passages below the lawn are in nobody's way.
  if (FLOORS.some((q) => q.y > world.terrainHeight(s.x, s.z) - 1.5 && closeTo(s, q.ring, 5) && body.some(([x, z]) => inRing(x, z, q.ring)))) out.push('on a floor of a landmark');
  if (MODELS.some((r) => body.some(([x, z]) => ringDistance(x, z, r) < MIN_PROP_CLEARANCE_M))) out.push('in a model of the campus');
  return out;
}

/** How a footprint lies on the drawn ground: levels, relief, and the gaps below its base or its feet. */
interface Lie { readonly relief: number; readonly tilt: number; readonly float: number; readonly buried: number; readonly step: number; readonly lift: number; readonly materials: ReadonlySet<string> }
/** Half the width of the strips below the legs and the wheels of a cart. */
const FOOT_HALF_M = 0.1;
function lieOf(m: RealMap, ix: CityIndex, s: PropSite, world: Pick<WorldQuery, 'ground'> = m.world): Lie | null {
  const matrix = seat(world, s);
  if (!matrix) return null;
  const { contact } = PROPS[s.kind], up = new Vector3().setFromMatrixColumn(matrix, 1), materials = new Set<string>(), sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  let low = Infinity, high = -Infinity, less = Infinity, most = -Infinity, float = -Infinity, buried = -Infinity;
  for (const [x, z] of plan(s, 0.05)) {
    const g = drawnAt(m, ix, x, z), y = world.ground(x, z)?.y;
    if (!g || y === undefined) return null;
    materials.add(g.material);
    [low, high, less, most] = [Math.min(low, g.y), Math.max(high, g.y), Math.min(less, g.y - y), Math.max(most, g.y - y)];
    // Between the legs and the wheels of a cart nothing reaches the ground.
    if (contact && Math.abs(Math.abs((x - s.x) * cos - (z - s.z) * sin) - contact.halfTrack) > FOOT_HALF_M) continue;
    // Height of the base above the drawn ground: the plane y = 0 of the model at this point.
    const gap = matrix.elements[13]! - (up.x * (x - s.x) + up.z * (z - s.z)) / up.y - g.y;
    [float, buried] = [Math.max(float, gap), Math.max(buried, -gap)];
  }
  return { relief: high - low, tilt: Math.hypot(up.x, up.z) / up.y, float, buried, step: most - less, lift: (most + less) / 2, materials };
}
/** What is wrong with the ground below a prop. Empty where it stands well. */
function footing(m: RealMap, ix: CityIndex, s: PropSite, world: Pick<WorldQuery, 'ground'> = m.world): string[] {
  const l = lieOf(m, ix, s, world), out: string[] = [];
  if (!l) return ['nothing is drawn there'];
  if (l.step > 0.012) out.push('across an edge of ' + l.step.toFixed(3) + ' m');
  if (Math.abs(l.lift - s.lift) > 0.006) out.push('lifted ' + s.lift + ' m on ground at ' + l.lift.toFixed(3));
  if (l.float > MAX_CONTACT_GAP_M || l.buried > MAX_CONTACT_GAP_M) out.push('floats ' + l.float.toFixed(3) + ' m, is buried ' + l.buried.toFixed(3));
  if (PROPS[s.kind].contact ? l.tilt > MAX_SLOPE : l.tilt > 0 || l.relief > MAX_RELIEF_M || l.float > 0.001) out.push('on a slope of ' + l.tilt.toFixed(3) + ' with a relief of ' + l.relief.toFixed(3));
  for (const q of l.materials) if (!PAVED.has(q) && !(q === 'grass' && s.kind !== 'mailbox')) out.push('on ' + q);
  return out;
}
/** The point of a walking line that is nearest to a prop, and how far away it is. Lines along the middle of a carriageway do not count. */
function nearestWalk(m: RealMap, s: Pick<PropSite, 'x' | 'z'>): { x: number; z: number; d: number } {
  let best = { x: 0, z: 0, d: Infinity };
  for (const { a, b } of m.walks) {
    const dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((s.x - a[0]) * dx + (s.z - a[1]) * dz) / q)) : 0, x = a[0] + t * dx, z = a[1] + t * dz, d = Math.hypot(s.x - x, s.z - z);
    if (d < best.d && edgeOf(m.drive, x, z) > 0.3) best = { x, z, d };
  }
  return best;
}
/** What stands on the 1.8 m of ground before the front that people use. */
function blocked(m: RealMap, s: PropSite): string[] {
  const out = new Set<string>(), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 10)).map((h) => h.ring), drive = [...nearWays(s, m.drive, 10), ...nearWays(s, m.lanes, 10)], y0 = m.world.ground(s.x, s.z)!.y;
  ahead(s, s.kind === 'coffee_cart' ? MIN_CART_QUEUE_M : MIN_PASSAGE_M, (x, z) => {
    if (m.world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null)) out.add('a wall');
    if (m.cities.some((c) => onSteps(c, x, z, 0)) || rings.some((r) => inRing(x, z, r))) out.add('an opening, water or stairs');
    if (Math.abs((m.world.ground(x, z)?.y ?? Infinity) - y0) > 0.3) out.add('a step');
    if (edgeOf(drive, x, z) <= 0) out.add('the carriageway');
  });
  return [...out];
}

const LAYOUT = map ? planLayout(map.ix) : null;
/** Parts into which a prop cuts the free ground that was one before. */
function cuts(m: RealMap, s: PropSite): number {
  const STEP = 0.25, REACH = 11, half = MIN_PASSAGE_M / 2, layout = LAYOUT!;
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
  return Math.max(...[...seen.values()].map((q) => [...q.values()].filter((cells) => cells * STEP * STEP > 2).length));
}
const SOLID = /^(collision|landmark|module (?!campus_autumn_carpet|road_craft)|city (tree|furniture|bed|lamp|pole|shrub))/;
/** Things of the same use that other modules place. Two of them side by side would look like a mistake. */
const SIMILAR: Readonly<Record<PropKind, readonly { readonly x: number; readonly z: number }[]>> = {
  tiger_bollard: PLAZA_SITES.filter((q) => q.kind === 'tiger_bollard'),
  mailbox: KU_SITES.filter((q) => q.kind === 'postbox'),
  newspaper_stand: HERO_SITES.filter((q) => q.kind === 'newspaper_stand'),
  coffee_cart: [...V4_SITES.filter((q) => q.kind === 'coffee_kiosk'), ...PATIO_SITES],
};
/** Food stalls and trucks have queues of their own. */
const FOOD = [...KU_SITES.filter((q) => q.kind === 'food_truck'), ...STALL_SITES, ...HERO_STANDS.filter((q) => q.model === 'korean_pojangmacha')];
const toFood = (s: PropSite): number => Math.min(...FOOD.map((q) => Math.hypot(q.x - s.x, q.z - s.z)));
const toSimilar = (s: PropSite): number => Math.min(...SIMILAR[s.kind].map((q) => Math.hypot(q.x - s.x, q.z - s.z)));

// ---- the catalogue

const LISTS = [BOLLARD_SITES, MAILBOX_SITES, NEWSPAPER_SITES, CART_SITES] as const;

test('01. the catalogue holds five bollards, mailboxes, newspaper stands and coffee carts with finite numbers and names of their own', () => {
  assert.deepEqual([...LISTS.map((l) => l.length), PROP_SITES.length], [5, 5, 5, 5, 20]);
  assert.deepEqual([new Set(PROP_SITES.map((s) => s.id)).size, new Set(PROP_SITES.map((s) => s.label)).size], [20, 20]);
  LISTS.forEach((l, i) => { for (const s of l) assert.equal(s.kind, PROP_KINDS[i]); });
  for (const s of PROP_SITES) {
    assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI, s.id);
    assert.ok(s.id.startsWith(s.kind + '_') && /[가-힣]/.test(s.label) && (s.lift === 0 || s.lift === PAVEMENT_LIFT_M), s.id);
  }
});

test('02. assets and sizes are the ones of the models, and no other module places them', () => {
  assert.deepEqual(ASSETS, ['props.ku_campus_stone_tiger_bollard', 'props.ku_anam_korean_mailbox', 'props.ku_campus_newspaper_stand', 'props.ku_anam_campus_coffee_cart']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[0.45, 1.05, 0.45], [0.52, 1.45, 0.44], [0.82, 1.35, 0.52], [1.6, 2.15, 0.95]]);
  assert.deepEqual(PROP_KINDS.filter((k) => PROPS[k].contact), ['coffee_cart'], 'only the cart stands on feet');
  for (const d of readdirSync(new URL('src/places/', ROOT))) {
    const rel = 'src/places/' + d + '/sites.ts';
    if (d !== MODULE_NAME && existsSync(new URL(rel, ROOT))) for (const id of ASSETS) assert.ok(!text(rel).includes("'" + id + "'"), rel + ' places ' + id + ' as well');
  }
});

// ---- the files of the deployed game, where they are there

const FILES = PROP_KINDS.flatMap((kind) => ['.glb', '.lod1.glb'].map((end) => ({ kind, name: PROPS[kind].asset.replace('props.', '') + end })));
const noFiles = FILES.every((f) => existsSync(new URL(f.name, PROP_FILES))) ? false : 'the deployed models are not there';
/** The files on the server are packed with gzip. */
function unpacked(url: URL): Buffer { const raw = readFileSync(url); return raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw; }
/** Corners of all triangles in the frame of the model. */
function pointsOf(o: Object3D): Vector3[] {
  const out: Vector3[] = [];
  o.traverse((q) => { if (q instanceof Mesh) { const p = (q.geometry as BufferGeometry).getAttribute('position'); for (let i = 0; i < p.count; i++) out.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(q.matrixWorld)); } });
  return out;
}

test('03. all eight deployed files are the ones of the manifest, with pictures in KTX2 and corners packed by meshopt', { skip: noFiles || (existsSync(new URL('manifest.json', PROP_FILES)) ? false : 'manifest.json is not there') }, () => {
  interface Entry { id: string; url: string; bytes: number; sha256: string; lods: { url: string; maxDistance: number }[] }
  const entries = JSON.parse(readFileSync(new URL('manifest.json', PROP_FILES), 'utf8')) as Entry[];
  for (const kind of PROP_KINDS) {
    const { asset } = PROPS[kind], e = entries.find((q) => q.id === asset), stem = 'assets/' + asset.replace('.', '/');
    assert.ok(e, asset + ' is not in the manifest');
    // The light model is the one that AssetPort.load() brings without a level, the full one is listed behind it.
    assert.deepEqual([e.url, e.lods.map((q) => q.url)], [stem + '.lod1.glb', [stem + '.glb']]);
    const light = unpacked(new URL(asset.replace('props.', '') + '.lod1.glb', PROP_FILES));
    assert.deepEqual([light.byteLength, createHash('sha256').update(light).digest('hex')], [e.bytes, e.sha256], asset);
  }
  for (const { name } of FILES) {
    const b = unpacked(new URL(name, PROP_FILES)), size = b.readUInt32LE(12), body = 20 + size + 8;
    assert.deepEqual([b.toString('latin1', 0, 4), b.readUInt32LE(4), b.readUInt32LE(8)], ['glTF', 2, b.byteLength], name);
    const json = JSON.parse(b.toString('utf8', 20, 20 + size)) as { extensionsRequired: string[]; images: { mimeType: string; bufferView: number }[]; bufferViews: { byteOffset?: number }[] };
    assert.deepEqual([...json.extensionsRequired].sort(), ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'KHR_texture_basisu'], name);
    assert.equal(json.images.length, 3, name);
    for (const i of json.images) {
      const from = body + (json.bufferViews[i.bufferView]!.byteOffset ?? 0);
      assert.equal(i.mimeType, 'image/ktx2', name);
      assert.equal(b.toString('hex', from, from + 12), 'ab4b5458203230bb0d0a1a0a', name + ' has a picture without the header of KTX2');
      const [width, height] = [b.readUInt32LE(from + 20), b.readUInt32LE(from + 24)];
      // WebGPU takes compressed pictures only in whole blocks of four by four.
      assert.ok(width > 0 && height > 0 && width <= 4096 && height <= 4096 && width % 4 === 0 && height % 4 === 0, name + ' has a picture of ' + width + ' x ' + height);
    }
  }
});

test('04. by Box3 all eight files have the size of the catalogue, stand on y = 0, are centred and hold one mesh, and their fronts look towards +z', { skip: noFiles }, async () => {
  assert.equal(FILES.length, 8);
  for (const { kind, name } of FILES) {
    const model = await readModel(new URL(name, PROP_FILES)), { min, max } = new Box3().setFromObject(model, true), { width, height, depth, contact } = PROPS[kind];
    let meshes = 0;
    model.traverse((o) => { if (o instanceof Mesh) meshes++; });
    assert.equal(meshes, 1, name);
    assert.ok(Math.abs(min.y) < 0.001 && Math.abs(max.x + min.x) < 0.002 && Math.abs(max.z + min.z) < 0.002, name + ' is not centred on the ground');
    for (const [got, want] of [[max.x - min.x, width], [max.y, height], [max.z - min.z, depth]] as const) assert.ok(Math.abs(got - want) < 0.001, name + ' measures ' + got.toFixed(4) + ', the catalogue says ' + want);
    const points = pointsOf(model), band = (low: number, high: number, reach = Infinity): Vector3[] => points.filter((p) => p.y > low && p.y < high && Math.abs(p.x) < reach), far = (list: readonly Vector3[], sign: number): number => Math.max(...list.map((p) => sign * p.z));
    const feet = points.filter((p) => p.y < 0.006);
    if (contact) {
      for (const side of [-1, 1]) for (const end of [-1, 1]) {
        const foot = feet.filter((p) => p.x * side > 0 && p.z * end > 0);
        assert.ok(foot.length > 0 && foot.every((p) => Math.abs(Math.abs(p.x) - contact.halfTrack) <= FOOT_HALF_M && Math.abs(Math.abs(p.z) - contact.front) < 0.12), name + ' has a foot elsewhere');
      }
    } else for (const [axis, size] of [['x', width], ['z', depth]] as const) assert.ok(Math.max(...feet.map((p) => p[axis])) - Math.min(...feet.map((p) => p[axis])) > size * 0.7, name + ' stands on a small base');
    if (kind === 'tiger_bollard') { const crest = band(0.6, 0.8, 0.08); assert.ok(far(crest, 1) > 0.205 && crest.filter((p) => p.z > 0.19).length > 20 * Math.max(1, crest.filter((p) => p.z < -0.19).length), name + ' has no crest in front'); }
    // Slot, timetable and lock stand out in front, the back is a plain sheet.
    if (kind === 'mailbox') { const box = band(0.5, 1.2); assert.ok(far(box, 1) > far(box, -1) + 0.015, name + ' has no slot in front'); }
    // The board with the name stands behind, the trays reach out ahead of it.
    if (kind === 'newspaper_stand') { assert.ok(band(1.2, 1.35).every((p) => p.z < 0), name + ' has its board in front'); assert.ok(far(band(0.45, 0.9), 1) > 0.15, name + ' has no trays in front'); }
    if (kind === 'coffee_cart') { const sign = band(0.6, 0.85, 0.35); assert.ok(far(sign, 1) > far(sign, -1) + 0.01, name + ' has no sign in front'); }
  }
});

test('05. points follow the turn of three.js and fronts look along +z', () => {
  const p = new Vector3();
  for (const s of PROP_SITES) {
    const turn = new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z);
    p.set(0.7, 0, -1.3).applyMatrix4(turn);
    for (const [x, z] of [pointOf(s, 0.7, -1.3), at(s, 0.7, -1.3)]) assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, s.id);
    const [fx, fz] = at({ x: 0, z: 0, yaw: s.yaw }, 0, 1);
    assert.ok(Math.hypot(fx - Math.sin(s.yaw), fz - Math.cos(s.yaw)) < 1e-9, s.id);
  }
});

// ---- the spots on the map

onMap('06. every prop stands near the place it is named after', ({ file }) => {
  const house = (...names: string[]): Ring[] => file.buildings.filter((b) => names.includes(b.name ?? '')).map((b) => b.ring), area = (name: string): Ring => file.areas.find((a) => a.name === name)!.ring;
  const road = (name: string): Ring[] => file.roads.filter((r) => r.name === name && r.drive).flatMap((r) => r.pts.slice(1).map((p, i) => [r.pts[i]!, p, r.pts[i]!]));
  const exits = (station: string): Ring[] => EXIT_SITES.filter((e) => e.station === station).map((e) => { const p = [e.stairs.x, e.stairs.z]; return [p, p, p]; }), at_ = (x: number, z: number): Ring[] => [[[x, z], [x, z], [x, z]]];
  const near: Readonly<Record<string, readonly [Ring[], number]>> = {
    tiger_bollard_01: [house('고려대학교 정문'), 35], tiger_bollard_02: [[MODELS[0]!], 20], tiger_bollard_03: [house('본관'), 40], tiger_bollard_04: [house('4.18기념관', 'SK미래관'), 20], tiger_bollard_05: [house('과학도서관'), 60],
    mailbox_01: [road('안암로'), 15], mailbox_02: [exits('anam'), 60], mailbox_03: [at_(-408, 590), 30], mailbox_04: [house('고려대학교 안암병원'), 45], mailbox_05: [road('북악산로'), 8],
    newspaper_stand_01: [house('중앙도서관'), 12], newspaper_stand_02: [house('한투스퀘어'), 5], newspaper_stand_03: [house('SK미래관'), 30], newspaper_stand_04: [house('과학도서관'), 75], newspaper_stand_05: [house('고려대학교 의학도서관'), 50],
    coffee_cart_01: [house('고려대학교 정문'), 45], coffee_cart_02: [house('SK미래관', '한투스퀘어'), 20], coffee_cart_03: [at_(-408, 615), 25], coffee_cart_04: [[area('Hana Square 광장')], 10], coffee_cart_05: [[area('녹지운동장')], 5],
  };
  assert.deepEqual(Object.keys(near).sort(), PROP_SITES.map((s) => s.id).sort());
  const zones: Readonly<Record<PropKind, readonly PropZone[]>> = {
    tiger_bollard: ['main_gate', 'central_plaza', 'main_hall', 'minju_plaza', 'science'], mailbox: ['main_gate', 'anam_station', 'chamsari', 'hospital', 'beophu'],
    newspaper_stand: ['central_library', 'student_union', 'sk_future', 'science', 'medical_college'], coffee_cart: ['main_gate', 'minju_plaza', 'chamsari', 'science_plaza', 'nokji'],
  };
  for (const k of PROP_KINDS) assert.deepEqual(PROP_SITES.filter((s) => s.kind === k).map((s) => s.zone), zones[k]);
  for (const s of PROP_SITES) {
    const [rings, reach] = near[s.id]!;
    assert.ok(rings.length > 0, 'the map lost the place of ' + s.id);
    const d = Math.min(...rings.map((r) => ringDistance(s.x, s.z, r)));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('07. no footprint touches a building, a carriageway, a walking line, a crossing, an opening, water, stairs, a doorway, a sports ground, a floor of a landmark or a model of the campus', (m) => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && MIN_PASSAGE_M >= 1.8 && MIN_WALK_LINE_CLEARANCE_M >= 1.2 && MIN_ROAD_CLEARANCE_M >= 0.6 && MIN_CROSSING_CLEARANCE_M >= 3 && MIN_HOLE_CLEARANCE_M >= 1.5 && MIN_WATER_CLEARANCE_M >= 1.5 && MIN_STAIR_CLEARANCE_M >= 1.5);
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.stairs.length > 50 && m.walks.length > 1000 && m.lanes.length > 1000 && FLOORS.length > 100);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
});

onMap('08. mutants: these checks notice a bad spot of every kind, for every kind of prop', (m) => {
  const put = (x: number, z: number, kind: PropKind): string[] => problems(m, { ...PROP_SITES[0]!, kind, x, z, yaw: 0 }), hall = m.file.buildings.find((b) => b.id === '183068872')!.ring;
  const bad: readonly (readonly [what: string, x: number, z: number])[] = [
    ['inside a building', ...middleOf(hall)], ['at a wall', hall[0]![0]!, hall[0]![1]!], ['at an opening', ...(m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]! as unknown as P2)], ['at water', ...(m.wet[0]!.ring[0]! as unknown as P2)],
    ['on a crossing', ...m.crossings[0]!.a], ['on the carriageway', ...m.drive[0]!.a], ['on a walking line', ...m.walks[0]!.a], ['on stairs', ...m.stairs[0]!.a],
    ['on a pitch, a building site or in a parking bay', ...middleOf(m.file.areas.find((a) => a.kind === 'construction')!.ring)], ['in a model of the campus', ...middleOf(MODELS[0]!)], ['on a floor of a landmark', ...middleOf(FLOORS.find((q) => { const [x, z] = middleOf(q.ring); return inRing(x, z, q.ring) && q.y > m.world.terrainHeight(x, z) - 1; })!.ring)],
  ];
  assert.equal(bad.length, 11);
  for (const kind of PROP_KINDS) for (const [what, x, z] of bad) assert.ok(put(x, z, kind).includes(what), kind + ' ' + what + ' finds ' + put(x, z, kind).join(', '));
  // Every prop moved onto the walking line before it.
  for (const s of PROP_SITES) { const w = nearestWalk(m, s); assert.ok(problems(m, { ...s, x: w.x, z: w.z }).includes('on a walking line'), s.id); }
});

/** Spots of other things onto which the mutants are moved, by the source that has to notice them. */
const LAMP = map ? [...campusLamps(map.ix)].sort((a, b) => Math.hypot(a.x + 80, a.z) - Math.hypot(b.x + 80, b.z))[0]! : { x: 0, z: 0 };
const TREE = map ? treesOf(map.ix, chunkOf(-120, -100))[0] ?? treesOf(map.ix, chunkOf(-650, 450))[0]! : { x: 0, z: 0 };
const LINE = map ? buildTransitRoutes(map.world)[0]!.points[40]! : { x: 0, z: 0 };
const spot = (q: { readonly x: number; readonly z: number }): P2 => [q.x, q.z];
const beside = (q: { readonly x: number; readonly z: number; readonly yaw: number }, v: number): P2 => at(q, 0, v);
const MUTANTS: readonly (readonly [source: RegExp, x: number, z: number])[] = [
  [/^neighbour ku_plaza_props_b4 /, ...spot(PLAZA_SITES[0]!)], [/^neighbour ku_plaza_props_b4 picnic_table/, ...spot(PLAZA_SITES.find((q) => q.kind === 'picnic_table')!)], [/^neighbour ku_campus_props_b5 vending_machine/, ...spot(B5_SITES[0]!)], [/^neighbour ku_campus_props_b6 /, ...spot(B6_SITES[0]!)], [/^neighbour ku_campus_props_b7 /, ...spot(B7_SITES[0]!)], [/^neighbour ku_campus_props_b8 /, ...spot(B8_SITES[0]!)], [/^neighbour ku_campus_pavilions /, ...spot(PAVILION_SITES[0]!)], [/^module ku_campus_pavilions/, ...spot(PAVILION_SITES[2]!)], [/^stunt jump main_gate/, ...spot(STUNT_JUMPS[0]!)], [/^module anam_stunt_jumps/, ...spot(STUNT_JUMPS[1]!)], [/^neighbour ku_campus_props_b5 notice_kiosk/, ...spot(B5_SITES.find((q) => q.kind === 'notice_kiosk')!)], [/^neighbour ku_hero_props campus_bench/, ...spot(HERO_SITES.find((q) => q.kind === 'campus_bench')!)], [/^neighbour ku_hero_props shuttle_bus/, ...spot(HERO_SITES[0]!)],
  [/^neighbour anam_v4_props_b2 coffee_kiosk/, ...spot(V4_SITES[1]!)], [/^neighbour anam_v4_props_b2 payphone_booth/, ...spot(V4_SITES[18]!)], [/^neighbour ku_signature_props food_truck/, ...spot(KU_SITES.find((q) => q.kind === 'food_truck')!)], [/^neighbour ku_signature_props guide_kiosk/, ...spot(KU_SITES.find((q) => q.kind === 'guide_kiosk')!)],
  [/^neighbour ku_ceremonial_flags /, ...spot(FLAG_SITES[2]!)], [/^neighbour ku_college_monoliths /, ...spot(MONOLITH_SITES[3]!)], [/^neighbour campus_poster_pillars /, ...spot(PILLAR_SITES[1]!)], [/^neighbour campus_photo_frames /, ...spot(PHOTO_FRAME_SITES[2]!)], [/^neighbour campus_photo_frames view of/, ...beside(PHOTO_FRAME_SITES[3]!, 3)],
  [/^neighbour campus_boards /, ...spot(BOARD_SITES[0]!)], [/^neighbour anam_smart_crosswalks /, ...CROSSWALK_SITES[0]!.strips[0]], [/^neighbour campus_autumn_carpet /, ...(CARPET_SITES[2]!.patches[0] as P2)], [/^neighbour anam_parked_fleet /, ...spot(FLEET_SITES[4]!)], [/^neighbour campus_busking /, ...spot(BUSKING_SITES[0]!)],
  [/^neighbour campus_art_sculptures /, ...spot(SCULPTURE_SITES[0]!)], [/^module campus_art_sculptures/, ...spot(SCULPTURE_SITES[3]!)], [/^neighbour campus_cat_shelters /, ...spot(CAT_SITES[0]!)], [/^neighbour campus_history_walk /, ...spot(HISTORY_SITES[5]!)], [/^neighbour campus_club_fair /, ...spot(FAIR_SITES[0]!)], [/^neighbour campus_bike_stations /, ...spot(BIKE_STATIONS[0]!)], [/^neighbour anam_food_stalls /, ...spot(STALL_SITES[0]!)], [/^neighbour anam_street_murals /, ...beside(MURAL_SITES[0]!, 1)],
  [/^module campus_boards/, ...spot(BOARD_SITES[0]!)], [/^module ku_college_monoliths/, ...spot(MONOLITH_SITES[3]!)], [/^module campus_poster_pillars/, ...spot(PILLAR_SITES[1]!)], [/^module ku_ceremonial_flags/, ...spot(FLAG_SITES[2]!)], [/^module campus_photo_frames/, ...spot(PHOTO_FRAME_SITES[2]!)], [/^module anam_cafe_patios/, ...spot(PATIO_SITES[0]!)],
  [/^module anam_bus_shelters/, ...spot(SHELTER_SITES[0]!)], [/^module campus_clocks/, ...spot(CLOCK_SITES[0]!)], [/^module campus_viewpoints/, ...spot(VIEW_SITES[0]!)],
  [/^spot delivery /, ...DROP_SPOTS[6]!.at], [/^spot run plaza_loop start/, ...COURSES[0]!.start], [/^spot shuttle /, ...SHUTTLE_STOPS[0]!.at], [/^spot quiz /, ...QUIZ_SPOTS[0]!.at], [/^spot taxi /, ...TAXI_STOPS[0]!.sign], [/^spot lost /, ...spot(LOST_ITEMS[1]!)], [/^spot interaction /, ...(allInteractionPoints()[0]!.at as unknown as P2)],
  [/^bus line ku_shuttle/, ...spot(LINE)], [/^city lamp/, ...spot(LAMP)], [/^city (?:tree|prop)/, ...spot(TREE)],
];
/** A door 4 m away is far enough for everything but a coffee cart. */
const DOOR = map ? (await landmarks()).filter((l) => l.id === 'samsung_centennial').flatMap((l) => (l.anchors ?? []).filter((a) => a.kind === 'door').map((a) => at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!)))[0]! : [0, 0] as const;
const watched: readonly Disc[] = [...PROP_SITES.map((s) => [s.x, s.z, 14] as const), ...MUTANTS.map(([, x, z]) => [x, z, 3] as const), [-27, 63.5, 6], [...DOOR, 6], [-672, 518, 5]];
const around = map ? await fieldAround(map, watched) : null;

onMap('09. trees, lamps, poles, beds, stops, every module of the game, every placement of the neighbours, every place that answers E, the missions and the bus lines stay clear', () => {
  assert.ok(MIN_PROP_CLEARANCE_M >= 0.8 && MIN_MODULE_CLEARANCE_M >= 2 && MIN_SPOT_CLEARANCE_M >= 3.5 && MIN_MISSION_CLEARANCE_M >= 1.8 && MIN_DOOR_CLEARANCE_M >= 3.5 && around!.doors >= 30);
  for (const source of ['city tree', 'city prop', 'city furniture', 'city lamp', 'neighbour', 'module', 'content', 'spot run', 'spot shuttle', 'spot delivery', 'spot taxi', 'spot lost', 'bus line']) assert.ok((around!.field.met.get(source) ?? 0) > 0, 'no ' + source + ' near any prop: the check would be empty');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => !/^(collision|landmark)/.test(q)), [], s.id);
});

onMap('10. every module that src/app/modules.ts names was started and looked at, or is known by its placements, and none is left out', () => {
  const { names, drew, silent } = around!.started, listed = new Set([...names.map((n) => n.split('/')[1]!), MODULE_NAME]);
  assert.ok(names.length >= 85 && drew.size >= 45, names.length + ' modules, ' + drew.size + ' drew something');
  for (const n of silent) assert.ok(NOT_HERE.has(n), n);
  assert.deepEqual(NEIGHBOURS.filter((n) => !((around!.neighbours.get(n) ?? 0) > 0)), [], 'neighbours without placements');
  for (const n of NEIGHBOURS) assert.ok(listed.has(n), n + ' is no module of the game');
  // These build their shapes in code, so they must have drawn something here.
  for (const n of ['ku_ceremonial_flags', 'ku_college_monoliths', 'campus_poster_pillars', 'campus_photo_frames', 'campus_boards', 'anam_smart_crosswalks', 'campus_autumn_carpet', 'campus_art_sculptures']) assert.ok(drew.has('places/' + n), n + ' drew nothing');
});

onMap('11. mutants: a prop that is moved onto a neighbour is noticed, whatever kind it has and whichever neighbour it is', () => {
  assert.ok(MUTANTS.length >= 40);
  for (const [source, x, z] of MUTANTS) for (const kind of PROP_KINDS) {
    const found = around!.field.against({ ...PROP_SITES[0]!, kind, x, z });
    assert.ok(found.some((q) => source.test(q)), kind + ' on ' + source + ' finds only ' + found.slice(0, 6).join(', '));
  }
  const byDoor = (kind: PropKind, gap: number): boolean => around!.field.against({ ...PROP_SITES[0]!, kind, x: DOOR[0], z: DOOR[1] - PROPS[kind].depth / 2 - gap, yaw: 0 }).some((q) => /^door samsung_centennial/.test(q));
  for (const kind of PROP_KINDS) assert.deepEqual([byDoor(kind, 3), byDoor(kind, 4)], [true, kind === 'coffee_cart'], kind + ' before a door');
});

test('12. no model and no collision mesh of a landmark reaches a footprint, not even where the terrain looks empty', { skip: map && around!.collisionFiles > 0 ? false : 'the files of the landmarks are not there' }, () => {
  assert.ok(around!.collisionFiles >= 41 && around!.landmarkFiles >= 36, around!.collisionFiles + ' and ' + around!.landmarkFiles + ' files');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => /^(collision|landmark)/.test(q)), [], s.id);
  // The green roof of 자연계 중앙광장 rises from flat terrain that is free on every map.
  for (const kind of PROP_KINDS) assert.ok(around!.field.against({ ...PROP_SITES[0]!, kind, x: -672, z: 518 }).some((q) => q.startsWith('collision science_plaza')), kind);
});

/** Placements of the modules that place props, looked at a second time without the field: boxes and the gap to each of them. */
test('13. nothing comes within 2 m of the modules that place props, and the next thing of the same use is at least 25 m away', () => {
  type Box = readonly [q: { x: number; z: number; yaw: number }, halfW: number, halfD: number];
  const half = <T extends { x: number; z: number; yaw: number; kind: string }>(list: readonly T[], specs: Readonly<Record<string, { width: number; depth: number }>>): Box[] => list.map((q) => [q, specs[q.kind]!.width / 2, specs[q.kind]!.depth / 2]);
  const boxes: Box[] = [
    ...half(PLAZA_SITES, PLAZA_PROPS), ...half(B5_SITES, B5_PROPS), ...half(B6_SITES, B6_PROPS), ...half(B7_SITES, B7_PROPS), ...half(B8_SITES, B8_PROPS), ...half(HERO_SITES, HERO_PROPS), ...half(V4_SITES, V4_PROPS), ...half(KU_SITES, KU_PROPS),
    ...PAVILION_SITES.map((q): Box => [q, PAVILION_W, PAVILION_D]), ...STUNT_JUMPS.map((q): Box => [{ ...q, yaw: (-q.headingDeg * Math.PI) / 180 }, RAMP_WIDTH_M / 2, RAMP_LENGTH_M / 2]), ...FLAG_SITES.map((q): Box => [q, Math.max(...POLES.map((p) => Math.abs(p.u))) + POLE_R, POLE_R]),
    ...BOARD_SITES.map((q): Box => [q, BOARD_W, BOARD_D]), ...PILLAR_SITES.map((q): Box => [q, PILLAR_R, PILLAR_R]), ...MONOLITH_SITES.map((q): Box => [q, STONE_W, STONE_D]), ...PHOTO_FRAME_SITES.map((q): Box => [q, ARCH_W, ARCH_D]), ...SCULPTURE_SITES.map((q): Box => [q, ART_HALF, ART_HALF]),
  ];
  assert.ok(boxes.length > 180, boxes.length + ' boxes');
  const gap = (s: PropSite, [q, w, d]: Box): number => { let least = Infinity; for (let i = -10; i <= 10; i++) for (let k = -10; k <= 10; k++) least = Math.min(least, toBody(s, ...at(q, (w * i) / 10, (d * k) / 10))); return least; };
  for (const s of PROP_SITES) for (const b of boxes) assert.ok(gap(s, b) >= MIN_MODULE_CLEARANCE_M, s.id + ' at ' + b[0].x + ', ' + b[0].z);
  assert.ok(MIN_SIMILAR_CLEARANCE_M >= 25 && PROP_KINDS.every((k) => SIMILAR[k].length > 0));
  for (const s of PROP_SITES) assert.ok(toSimilar(s) >= MIN_SIMILAR_CLEARANCE_M, s.id + ' is ' + toSimilar(s).toFixed(1) + ' m from a thing of the same use');
  for (const s of CART_SITES) assert.ok(toFood(s) >= MIN_FOOD_CLEARANCE_M && MIN_FOOD_CLEARANCE_M >= 10, s.id + ' is ' + toFood(s).toFixed(1) + ' m from a food stall');
});

onMap('14. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
  for (const s of PROP_SITES) assert.ok(cuts(m, s) <= 1, s.id + ' cuts a passage into ' + cuts(m, s));
});

onMap('15. every prop stands at the edge of a walk and looks onto it, 1.8 m of open ground lie before its front, and nothing stands between the two', (m) => {
  for (const s of PROP_SITES) {
    const w = nearestWalk(m, s), ahead_ = ((w.x - s.x) * Math.sin(s.yaw) + (w.z - s.z) * Math.cos(s.yaw)) / w.d, gap = w.d - PROPS[s.kind].depth / 2;
    assert.ok(ahead_ > 0.99, s.id + ' looks ' + ((Math.acos(Math.min(1, ahead_)) * 180) / Math.PI).toFixed(0) + ' degrees past its walk');
    assert.ok(gap >= MIN_WALK_LINE_CLEARANCE_M && gap <= 4.5, s.id + ' is ' + gap.toFixed(2) + ' m from its walk');
    assert.deepEqual(blocked(m, s), [], s.id);
    // A wall between a prop and its walk would keep the people away from it.
    assert.deepEqual(around!.field.between(s, w.x, w.z, SOLID), [], s.id + ' is cut off from its walk');
  }
  // The long wall beside 안암로 stands between this lawn and the pavement that it looks at.
  const behind: PropSite = { ...NEWSPAPER_SITES[0]!, x: -27, z: 63.5, yaw: 0.884 }, w = nearestWalk(m, behind);
  if (around!.collisionFiles > 0) assert.ok(around!.field.between(behind, w.x, w.z, SOLID).some((q) => q.startsWith('collision anam_wall')), 'the wall goes unnoticed');
});

onMap('16. a coffee cart keeps 4.5 m from every wall and every door, and 3 m before its counter are open', (m) => {
  assert.ok(MIN_CART_DOOR_CLEARANCE_M >= 4.5 && MIN_CART_QUEUE_M >= 3);
  const toHouse = (x: number, z: number): number => Math.min(...m.cities.flatMap((c) => c.footprints.in(x - 9, z - 9, x + 9, z + 9).map((f) => ringDistance(x, z, f.ring))));
  for (const s of CART_SITES) {
    for (const [x, z] of plan(s)) assert.ok(toHouse(x, z) >= MIN_CART_DOOR_CLEARANCE_M, s.id + ' is ' + toHouse(x, z).toFixed(1) + ' m from a house');
    // Nobody waits in line on a carriageway, in a tree or against a lamp.
    assert.deepEqual(blocked(m, s), [], s.id);
    assert.deepEqual(around!.field.between(s, ...at(s, 0, PROPS.coffee_cart.depth / 2 + MIN_CART_QUEUE_M), SOLID), [], s.id);
  }
});

onMap('17. every footprint lies on one level at the height that the city really draws, with and without the raised pavement of 참살이길', (m) => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of PROP_SITES) for (const ix of m.cities) assert.deepEqual(footing(m, ix, s), [], s.id);
});

onMap('18. bollards, mailboxes and newspaper stands stand plumb, the carts lean at most two degrees, and no base floats or sinks by more than 3 cm', (m) => {
  assert.ok(MAX_CONTACT_GAP_M <= 0.03 && MAX_SLOPE <= 0.035 && MAX_RELIEF_M + SINK_M <= MAX_CONTACT_GAP_M);
  const x = new Vector3(), y = new Vector3(), z = new Vector3();
  for (const s of PROP_SITES) {
    const l = lieOf(m, m.ix, s)!, body = seat(m.world, s)!;
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && body.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(l.float <= MAX_CONTACT_GAP_M && l.buried <= MAX_CONTACT_GAP_M, s.id + ' floats ' + l.float.toFixed(3) + ' m and is buried ' + l.buried.toFixed(3));
    if (PROPS[s.kind].contact) assert.ok(l.tilt <= MAX_SLOPE, s.id + ' leans ' + l.tilt.toFixed(3)); else assert.ok(l.tilt === 0 && l.float <= 0.001, s.id + ' shows light under its base');
  }
});

test('19. the lowest points of the deployed models, set down at their spots, lie within 3 cm of the drawn ground', { skip: noFiles || (map ? false : 'world.json and nav.bin are not there') }, async () => {
  const models = new Map<string, Vector3[]>(), p = new Vector3();
  for (const { kind, name } of FILES) models.set(name, pointsOf(await readModel(new URL(name, PROP_FILES))).filter((q) => q.y < 0.01 && PROPS[kind].asset.length > 0));
  for (const { kind, name } of FILES) for (const s of PROP_SITES) if (s.kind === kind) {
    const matrix = seat(map!.world, s)!, low = models.get(name)!;
    assert.ok(low.length >= 4, name);
    for (const q of low) { p.copy(q).applyMatrix4(matrix); const ground = drawnAt(map!, map!.ix, p.x, p.z)!.y; assert.ok(Math.abs(p.y - q.y - ground) <= MAX_CONTACT_GAP_M, s.id + ' is ' + (p.y - ground).toFixed(3) + ' m off the ground'); }
  }
});

onMap('20. mutants: a prop on a slope, across a kerb, on a hump, at a wrong height or on a lawn is noticed', (m) => {
  const bad = (s: PropSite, world?: Pick<WorldQuery, 'ground'>): string[] => footing(m, m.ix, s, world);
  // The slope beside 정문, the way up to 본관, the kerb of 안암로 and the hill of 애기능동산.
  for (const kind of PROP_KINDS) for (const [x, z] of [[30, 5], [-150, -75], [-10, 52], [-640, 470]] as const) assert.ok(bad({ ...PROP_SITES[0]!, kind, x, z, yaw: 0, lift: 0 }).length > 0, kind + ' at ' + x + ', ' + z);
  for (const s of PROP_SITES) {
    assert.ok(bad({ ...s, lift: s.lift === 0 ? PAVEMENT_LIFT_M : 0 }).some((q) => q.startsWith('lifted')), s.id + ' at the wrong height');
    const over = (f: (u: number, v: number) => number): Pick<WorldQuery, 'ground'> => ({ ground: (x, z) => { const g = m.world.ground(x, z), dx = x - s.x, dz = z - s.z; return g && { ...g, y: g.y + f(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw), dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) }; } });
    // The seat believes a ground that is not the drawn one: raised, tilted by one in ten, or twisted.
    for (const f of [() => 0.05, () => -0.05, (u: number) => 0.1 * u, (u: number, v: number) => 0.1 * Math.sign(u) * Math.sign(v)]) assert.ok(bad(s, over(f)).length > 0, s.id);
  }
});

onMap('21. props keep 6 m between each other, and two of the same kind are never seen side by side', () => {
  assert.ok(MIN_OWN_CLEARANCE_M >= 6);
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) {
    for (const [x, z] of plan(b, 0.3)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
    if (a.kind === b.kind) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 30, a.id + ' and ' + b.id);
  }
});

// ---- the module

test('22. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuCampusPropsB10Module;
  assert.equal(mod.name, 'ku_campus_props_b10');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.quaternion.toArray(), roots[0]!.scale.toArray(), roots[0]!.matrixAutoUpdate], [[0, 0, 0], [0, 0, 0, 1], [1, 1, 1], false]);
  // The parent names this group in src/render/detail_warmup.ts. Once it does, name and place must fit.
  if (text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) assert.ok(isDeferredDetailRoot(roots[0]!));
  assert.equal(roots[0]!.children.length, 0, 'nothing stands in for a model on its way');
  assert.deepEqual(mod.system!.stats().load, all('loading'));
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20);
  mod.dispose();
});

test('23. without the files nothing is asked for, drawn or thrown', async () => {
  const h = harness('missing'), mod = await started(h);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  assert.deepEqual(h.loads, []);
  assert.deepEqual(mod.system!.stats(), { placed: 0, visible: 0, load: all('absent'), pointLightCount: 0, colliderCount: 0, disposed: false });
  let meshes = 0;
  h.scene.traverse((o) => { if (o instanceof Mesh) meshes++; });
  assert.equal(meshes, 0, 'no stand-in shapes');
  mod.dispose();
  assert.deepEqual(h.releases, []);
  // Tests of other modules start the game without an asset port.
  const bare = new CampusPropsB10System({ scene: new Scene(), world: anyWorld });
  await bare.load(); bare.updateCulling(); bare.dispose();
});

test('24. a file that fails or holds no mesh leaves its spots empty, the other models stand, and no rejection escapes', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const kind of PROP_KINDS) for (const bad of ['broken', 'empty', 'missing'] as const) {
    const h = harness({ [kind]: bad }), mod = await started(h), others = PROP_SITES.filter((s) => s.kind !== kind);
    assert.deepEqual(mod.system!.stats().load, { ...all('ready'), [kind]: 'absent' });
    assert.deepEqual([...mod.system!.placements().keys()].sort(), others.map((s) => s.id).sort());
    mod.dispose();
    assert.deepEqual([...h.releases].sort(), ASSETS.filter((id) => bad === 'empty' || id !== PROPS[kind].asset).sort(), kind + ' ' + bad);
  }
  const none = harness('broken'), mod = await started(none);
  assert.equal(mod.system!.stats().placed, 0);
  mod.dispose();
  await new Promise((r) => { setTimeout(r, 10); });
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('25. each file is loaded once and cloned for its spots, which share geometry and material', async () => {
  const h = harness(), mod = await started(h);
  await mod.system!.load();
  assert.deepEqual([...h.loads].sort(), [...ASSETS].sort());
  const placed = mod.system!.placements(), hull = (id: string): Mesh => placed.get(id)!.getObjectByName('hull') as Mesh;
  assert.deepEqual([...placed.keys()].sort(), PROP_SITES.map((s) => s.id).sort());
  for (const list of LISTS) {
    const { scene } = h.models[list[0]!.kind], source = scene.getObjectByName('hull') as Mesh;
    assert.equal(new Set(list.map((s) => hull(s.id))).size, list.length);
    for (const s of list) { assert.equal(hull(s.id).geometry, source.geometry); assert.equal(hull(s.id).material, source.material); assert.notEqual(hull(s.id), source); }
    assert.equal(scene.parent, null, 'the loaded model itself stays out of the scene');
  }
  mod.dispose();
});

test('26. the detail warmup of the game gets all twenty ready with one rehearsal for each of the four models', async () => {
  const h = harness();
  // The real files are one mesh each, so the mark on the front of the mock goes.
  for (const k of PROP_KINDS) h.models[k].scene.getObjectByName('front')!.removeFromParent();
  h.camera.position.set(Number.NaN, 20, 20);
  const mod = await started(h), root = h.scene.children.find((c) => c.name === MODULE_NAME)!;
  // Until the parent has added the name, the group borrows one that the warmup knows.
  if (!isDeferredDetailRoot(root)) root.name = 'ku_signature_props';
  let rehearsals = 0;
  const warmup = new DetailWarmup((meshes) => { rehearsals += meshes.length; return { ready: () => true, end() {} }; }), meshes: Object3D[] = [];
  root.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
  for (let i = 0; i < 400; i++) { warmup.before(h.scene, { hidden: false, spentMs: 1, budgetMs: 3.5, busy: false }); warmup.after(); }
  assert.deepEqual([meshes.length, rehearsals, warmup.pending], [20, 4, 0]);
  assert.ok(meshes.every((o) => warmup.isActivated(o)));
  mod.dispose();
});

test('27. models stand at their spots at full size with the front ahead, and nothing moves any more', async () => {
  const h = harness(), mod = await started(h), p = new Vector3();
  h.scene.updateMatrixWorld(true);
  for (const s of PROP_SITES) {
    const o = mod.system!.placements().get(s.id)!, spec = PROPS[s.kind], want = seat(anyWorld, s)!, box = new Box3(), back = o.matrixWorld.clone().invert();
    assert.ok(o.matrixWorld.elements.every((v, i) => Math.abs(v - want.elements[i]!) < 1e-9), s.id);
    o.traverse((q) => {
      assert.equal(q.matrixAutoUpdate, false, s.id);
      if (!(q instanceof Mesh)) return;
      const points = (q.geometry as BufferGeometry).getAttribute('position');
      for (let i = 0; i < points.count; i++) box.expandByPoint(p.fromBufferAttribute(points, i).applyMatrix4(q.matrixWorld).applyMatrix4(back));
    });
    const size = box.getSize(new Vector3());
    assert.ok(Math.abs(box.min.y) < 1e-6 && Math.abs(size.x - spec.width) < 1e-6 && Math.abs(size.y - spec.height) < 1e-6 && Math.abs(size.z - spec.depth) < 1e-6, s.id + ' has another size');
    p.setFromMatrixPosition(o.getObjectByName('front')!.matrixWorld);
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    assert.ok(((p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw)) / d > 0.99, s.id + ' turns its front away');
  }
  mod.dispose();
});

test('28. no shadow is cast, shadows are received, no lamp is left, and physics, keys and HUD are never touched', async () => {
  const h = harness(), used: string[] = [], spy = (name: string): unknown => new Proxy({}, { get: (_t, key) => { used.push(name + '.' + String(key)); return undefined; } });
  const mod = createKuCampusPropsB10({ ...h.services, input: spy('input'), hud: spy('hud'), events: spy('events'), save: spy('save') } as unknown as Services);
  await mod.init();
  await mod.system!.load();
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
  });
  assert.equal(meshes, 20 * 2);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose();
  assert.deepEqual([h.physicsCalls, used], [[], []]);
});

test('29. a prop is drawn within 130 m on the ground plane, at any height, also right after its file came in and after reset()', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  h.camera.position.set(-60, 900, 80);
  const mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  const within = (): string[] => PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 130).map((q) => q.id).sort();
  assert.ok(shown().length >= 3 && shown().length < 20);
  assert.deepEqual(shown(), within(), 'before the first frame');
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    if (on) mod.frame!.stream!(FRAME); else mod.reset!(1);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), within());
  }
  h.camera.position.set(-60, 900, 80);
  mod.frame!.stream!(FRAME);
  const before = shown();
  assert.ok(before.length >= 3);
  for (const bad of [Number.NaN, Infinity]) for (const axis of ['x', 'z'] as const) { h.camera.position.set(-60, 900, 80); h.camera.position[axis] = bad; mod.frame!.stream!(FRAME); assert.deepEqual(shown(), before, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('30. a frame allocates nothing', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  const body = /updateCulling\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_campus_props_b10/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|[=(,:?]\s*[{[]|for \(const/, 'the optimiser hides small objects from the measurement below, so none may be written down either');
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) stream!(FRAME); return process.memoryUsage().heapUsed - from; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(run(200_000), run(200_000), run(200_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
  mod.dispose();
});

test('31. dispose() releases the files, frees every shared resource once and may be repeated', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().placed === 0);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.updateCulling();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20, 'the module can start again');
  mod.dispose();
});

test('32. a file that arrives after dispose() is freed, released once and never shown, also when the module has started again', async () => {
  const h = harness('ok', true), mod = createKuCampusPropsB10(h.services);
  await mod.init();
  const old = mod.system!, pending = old.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.deepEqual([old.stats().placed, h.scene.children.length], [0, 0]);
  const late = harness('ok', true), again = createKuCampusPropsB10(late.services);
  await again.init();
  const first = again.system!, waiting = first.load();
  again.dispose();
  await again.init();
  late.settle();
  await waiting;
  await again.system!.load();
  assert.deepEqual([first.stats().placed, again.system!.stats().placed, late.scene.children.length], [0, 20, 1]);
  again.dispose();
});

test('33. missing ground and broken numbers leave a spot out, and a slope never lets a base or a foot float', async () => {
  const flat = (y: number | null): WorldQuery => ({ ...slope, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    for (const s of PROP_SITES) assert.equal(seat(flat(y), s), null);
    const mod = await started(harness('ok', false, flat(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const [s] of LISTS) for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(slope, { ...s!, ...bad }), null);
  const p = new Vector3();
  assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...MAILBOX_SITES[0]!, lift: 0.13 })!).y - (12.13 - SINK_M)) < 1e-9);
  for (const s of CART_SITES) assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...s, lift: 0 })!).y - 12) < 1e-9, s.id);
  for (const s of PROP_SITES) {
    const m = seat(slope, s)!, { width: w, depth: d, contact: c } = PROPS[s.kind];
    for (const [u, v] of c ? [[c.halfTrack, c.front], [-c.halfTrack, c.front], [c.halfTrack, c.back], [-c.halfTrack, c.back]] as const : [[w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2], [0, 0]] as const) {
      p.set(u, 0, v).applyMatrix4(m);
      const gap = p.y - slope.ground(p.x, p.z)!.y - s.lift;
      assert.ok(c ? Math.abs(gap) < 1e-3 : gap <= 0, s.id + ' has a point ' + gap.toFixed(4) + ' m off the slope');
    }
  }
});

test('34. the wiring adds one import and one entry right behind kuCampusPropsB6, the group to both lists of the detail warmup and to the names that its test expects, and nothing else', () => {
  const rel = 'patches/w30_ku_campus_props_b10_wiring.patch', line = "import { createModule as kuCampusPropsB10 } from '../places/ku_campus_props_b10/module.ts';", group = "  ['ku_campus_props_b10', always],", patch = text(rel);
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map((q) => [q[1], q[2]]), [['src/app/modules.ts', 'src/app/modules.ts'], ['src/render/detail_warmup.ts', 'src/render/detail_warmup.ts'], ['tests/render/detail_warmup.test.ts', 'tests/render/detail_warmup.test.ts']]);
  const lines = patch.split('\n'), plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [7, 5]);
  assert.deepEqual([plus[0], plus[2]], [line, group]);
  assert.equal(plus[1], minus[0]!.replace(' kuCampusPropsB6, ui,', ' kuCampusPropsB6, kuCampusPropsB10, ui,'));
  assert.notEqual(plus[1], minus[0]);
  assert.equal(plus[3], minus[1] + " 'ku_campus_props_b10',");
  assert.deepEqual(plus.slice(4), [minus[2]!.replace("'ku_campus_props_b6', ", "'ku_campus_props_b6', 'ku_campus_props_b10', "), minus[3]!.replace("'];", "', 'ku_campus_props_b10'];"), minus[4]!.replace('NEWEST.length, 43', 'NEWEST.length, 44')]);
  const wired = (modules: string, warmup: string, names: string): void => {
    assert.equal(modules.split(line).length, 2);
    assert.match(modules, / kuCampusPropsB6, (?:\w+, )*kuCampusPropsB10, (?:\w+, )*ui,/);
    assert.equal(modules.split('kuCampusPropsB10').length, 3);
    assert.equal(warmup.split(group).length, 2);
    assert.equal(names.split("'ku_campus_props_b10'").length, 3);
    assert.ok(/REVEALED_TOGETHER[^=]*= new Set\(\[([^\]]*)\]/.exec(warmup)![1]!.includes("'ku_campus_props_b10'"), 'shown whole');
  };
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts'), names = text('tests/render/detail_warmup.test.ts');
  if (modules.includes('kuCampusPropsB10')) { wired(modules, warmup, names); return; }
  // Not wired yet: the patch must fit the files of this checkout. It is tried on copies, so nothing here changes.
  const dir = mkdtempSync(join(tmpdir(), 'ku_campus_props_b10-'));
  try {
    for (const [name, body] of [['src/app/modules.ts', modules], ['src/render/detail_warmup.ts', warmup], ['tests/render/detail_warmup.test.ts', names]] as const) { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), body); }
    writeFileSync(join(dir, 'wiring.patch'), patch);
    execFileSync('git', ['apply', 'wiring.patch'], { cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    wired(readFileSync(join(dir, 'src/app/modules.ts'), 'utf8'), readFileSync(join(dir, 'src/render/detail_warmup.ts'), 'utf8'), readFileSync(join(dir, 'tests/render/detail_warmup.test.ts'), 'utf8'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
