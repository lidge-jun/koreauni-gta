/**
 * GameModule ku_campus_props_b11 against the real map, the ground that the city generator really draws, the walking lines and lanes of nav.bin, the
 * collision meshes of the landmarks, every other module of the game, the deployed models and mock ones. The checks of the map need
 * public/data/world.json and nav.bin and are skipped where those files are not there; the ones of the models and of the collision meshes need
 * public/assets as well.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Sphere, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, doorways, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { CIRCUITS } from '../../src/gameplay/anam_street_circuits/catalog.ts';
import { LANDING_M, RAMP_LENGTH_M, RAMP_WIDTH_M, RUN_UP_M, STUNT_JUMPS } from '../../src/gameplay/anam_stunt_jumps/catalog.ts';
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
  BENCH_SITES, CampusPropsB11System, CAPSULE_SITES, createKuCampusPropsB11, createModule, CULL_DISTANCE_M, FULL_DISTANCE_M, LIGHT_DISTANCE_M, MAX_CONTACT_GAP_M, MAX_CORNER_DISTANCE_M, MAX_RELIEF_M, MAX_SLOPE,
  MIN_ART_CLEARANCE_M, MIN_BENCH_CLEARANCE_M, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_KERB_CLEARANCE_M, MIN_MISSION_CLEARANCE_M, MIN_MODULE_CLEARANCE_M, MIN_OWN_CLEARANCE_M,
  MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SHADE_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_STALL_CLEARANCE_M, MIN_STAND_DOOR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M,
  MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MIRROR_SITES, MODULE_NAME, PAVEMENT_LIFT_M, pointOf, PROP_KINDS, PROP_SITES, PROPS, seat, SINK_M, SUNDIAL_SITES,
} from '../../src/places/ku_campus_props_b11/index.ts';
import type { KuCampusPropsB11Module, PropKind, PropSite, PropZone } from '../../src/places/ku_campus_props_b11/index.ts';
import { PROP_SITES as B5_SITES, PROPS as B5_PROPS } from '../../src/places/ku_campus_props_b5/sites.ts';
import { PROP_SITES as B6_SITES, PROPS as B6_PROPS } from '../../src/places/ku_campus_props_b6/sites.ts';
import { PROP_SITES as B7_SITES, PROPS as B7_PROPS } from '../../src/places/ku_campus_props_b7/sites.ts';
import { PROP_SITES as B8_SITES, PROPS as B8_PROPS } from '../../src/places/ku_campus_props_b8/sites.ts';
import { BASE_R_M as SIGNPOST_R, WAYFINDING_SITES } from '../../src/places/ku_campus_wayfinding/sites.ts';
import { BASE_RADIUS_M as POLE_R, FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { HALF_D_M as STONE_D, HALF_W_M as STONE_W, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { PROP_SITES as HERO_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { placeSite } from '../../src/places/medice/layout.ts';
import type { SiteMeta } from '../../src/places/medice/layout.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { DetailWarmup, isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { shopFiles } from '../city/helpers.ts';

type P2 = readonly [number, number];
type Ring = readonly (readonly number[])[];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');

// ---- the map, where its files are there

/** 참살이길 has raised pavements of 4.4 m according to the shop survey. The public mirror comes without it, so this one record stands in for it there. */
const surveyed = shopFiles();
const STREET: ShopFile = {
  area: 'chamsari-street', note: '', items: [], buildings: [], shops: [],
  streets: [{ road: '183895344', walk: 4.4, paving: 'stonePaving', pavingColour: '#ffffff', gutter: 0.5, lines: null, survey: null, flag: 'assumed' }],
};
/** All cities are looked at: the surveyed one where its files are there, the generated one with the raised pavement of 참살이길 and the one without it. */
const CITIES: readonly (readonly ShopFile[])[] = [...(surveyed.length > 0 ? [surveyed] : []), [STREET], []];
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
interface RealMap { readonly file: WorldFile; readonly world: WorldQuery; readonly ix: CityIndex; readonly cities: readonly CityIndex[]; readonly stairs: readonly Way[]; readonly drive: readonly Way[]; readonly crossings: readonly Way[]; readonly lanes: readonly Way[]; readonly walks: readonly Way[]; readonly wet: WorldFile['areas'] }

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
    file, world, ix: cities[0]!, cities, walks, lanes, stairs: waysOf(file.roads.filter((r) => r.kind === 'steps')),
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
/** Grid over a rectangle in the frame of a prop, at most this far apart, edges included. */
function grid(s: PropSite, x0: number, x1: number, z0: number, z1: number, gap: number): P2[] {
  const nu = Math.ceil((x1 - x0) / gap), nv = Math.ceil((z1 - z0) / gap), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(at(s, x0 + ((x1 - x0) * i) / nu, z0 + ((z1 - z0) * k) / nv));
  return out;
}
/** The whole footprint, also where it hangs in the air. */
const plan = (s: PropSite, gap = 0.1): P2[] => { const { width: w, depth: d } = PROPS[s.kind]; return grid(s, -w / 2, w / 2, -d / 2, d / 2, gap); };
/** The part of it that stands on the ground, and a rim around that. */
const basePlan = (s: PropSite, gap: number, rim = 0): P2[] => { const { x0, x1, z0, z1 } = PROPS[s.kind].base; return grid(s, x0 - rim, x1 + rim, z0 - rim, z1 + rim, gap); };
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

/** Buildings and grounds of the landmark modules, as their builds describe them. */
interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
async function landmarks(): Promise<Landmark[]> {
  const found = new Map<string, Landmark>(), places = new URL('src/places/', ROOT);
  const dig = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Landmark>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') found.set(String(q.id), q as Landmark); else for (const v of Object.values(o)) dig(v, depth + 1);
  };
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('origin')) dig({ ...(await import(new URL(f, dir).href) as object) }, 0);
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
interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly loads: string[]; readonly fulls: string[]; readonly releases: string[]; readonly physicsCalls: string[]; readonly models: Record<PropKind, ReturnType<typeof mockModel>>; readonly fullModels: Record<PropKind, ReturnType<typeof mockModel>>; settle(): void }
/** full: what becomes of the LOD0 files; 'single' stands for a manifest that lists none. */
function harness(outcome: Outcome | Partial<Record<PropKind, Outcome>> = 'ok', held = false, ground: WorldQuery = anyWorld, full: Outcome | 'single' = 'ok'): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), loads: string[] = [], fulls: string[] = [], releases: string[] = [], physicsCalls: string[] = [];
  camera.position.set(0, 20, 20);
  const pair = (): Record<PropKind, ReturnType<typeof mockModel>> => Object.fromEntries(PROP_KINDS.map((k) => [k, mockModel(k)])) as Record<PropKind, ReturnType<typeof mockModel>>, models = pair(), fullModels = pair();
  const kindOf = (id: string): PropKind | undefined => PROP_KINDS.find((k) => PROPS[k].asset === id);
  const of = (id: string): Outcome => { const k = kindOf(id); return typeof outcome === 'string' ? outcome : k ? outcome[k] ?? 'ok' : 'missing'; };
  let settle = (): void => {};
  const gate = held ? new Promise<void>((r) => { settle = r; }) : Promise.resolve();
  const assets = {
    has: (id: string) => kindOf(id) !== undefined && of(id) !== 'missing', all: () => [], entry: (id: string) => { if (!kindOf(id)) throw new Error('no entry'); return { id, lods: full === 'single' ? undefined : [{ url: id, triangles: 1, maxDistance: 120 }] }; }, release: (id: string) => { releases.push(id); },
    async load(id: string, lod = 0) {
      const how = lod === 0 ? of(id) : full;
      (lod === 0 ? loads : fulls).push(id);
      await gate;
      if (how === 'broken') throw new Error(id + ' returned 404');
      return { scene: how === 'empty' ? new Group() : (lod === 0 ? models : fullModels)[kindOf(id)!].scene };
    },
  };
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const services = { world: ground, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, places: quiet, entities: quiet, hud: {}, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, loads, fulls, releases, physicsCalls, models, fullModels, settle: () => { settle(); } };
}
async function started(h: Harness): Promise<KuCampusPropsB11Module> {
  const mod = createKuCampusPropsB11(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ASSETS = PROP_KINDS.map((k) => PROPS[k].asset);
const all = (state: string): Record<string, string> => Object.fromEntries(PROP_KINDS.map((k) => [k, state]));

// ---- everything that stands around

/** Things that one kind of prop keeps farther away from than the others do. */
type Tag = 'bench' | 'tree' | 'art' | 'stall' | 'door';
const WIDER: Readonly<Record<Tag, readonly [kind: PropKind, gap: number]>> = {
  bench: ['granite_bench', MIN_BENCH_CLEARANCE_M], tree: ['sundial', MIN_SHADE_CLEARANCE_M], art: ['sundial', MIN_ART_CLEARANCE_M], stall: ['capsule_stand', MIN_STALL_CLEARANCE_M], door: ['capsule_stand', MIN_STAND_DOOR_CLEARANCE_M],
};
const tagOf = (what: string): Tag | null =>
  /^door/.test(what) ? 'door'
    : /campus_art_sculptures|campus_monuments|campus_clocks/.test(what) ? 'art'
      : /bench|picnic_table|study_table|chess_table|pergola|cafe_patio/i.test(what) ? 'bench'
        : /anam_food_stalls|food_truck|bus_stop|bus_shelters|bus stop|recycl|litterBin|trash_?bin|vending/i.test(what) ? 'stall'
          : /^city tree/.test(what) ? 'tree' : null;
/** A point that belongs to something else: its own radius, and the gap that a footprint keeps from it. */
interface Thing { readonly what: string; readonly x: number; readonly z: number; readonly radius: number; readonly gap: number; readonly tag: Tag | null }
type Disc = readonly [x: number, z: number, reach: number];
const FAR = Math.max(...Object.values(WIDER).map(([, gap]) => gap)) + 0.5;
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
    square.set(what + Math.round(x * 20) + ',' + Math.round(z * 20), { what, x, z, radius, gap, tag: tagOf(what) });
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
      const wider = q.tag && WIDER[q.tag][0] === s.kind ? WIDER[q.tag][1] : 0;
      if (d < Math.max(q.gap, wider)) least.set(q.what, Math.min(d, least.get(q.what) ?? Infinity));
    });
    return [...least].map(([what, d]) => what + ' at ' + d.toFixed(2) + ' m');
  }
  /** Things on the straight way from the front of a prop to a point before it, 0.6 m wide. */
  between(s: PropSite, x: number, z: number, which: RegExp): string[] {
    const [fx, fz] = at(s, 0, PROPS[s.kind].depth / 2 + 0.05), out = new Set<string>();
    this.#around(s, Math.hypot(x - s.x, z - s.z) + 1, (q) => { if (which.test(q.what) && segmentDistance(q.x, q.z, [fx, fz], [x, z]) - q.radius < 0.3) out.add(q.what); });
    return [...out];
  }
  /** Distance to the nearest thing that the pattern names. */
  nearest(s: PropSite, which: RegExp, reach = 14): number {
    let least = Infinity;
    this.#around(s, reach, (q, d) => { if (d < least && which.test(q.what)) least = d; });
    return least;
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
  'ku_plaza_props_b4', 'ku_campus_props_b5', 'ku_campus_props_b6', 'ku_campus_props_b7', 'ku_campus_props_b8', 'ku_campus_pavilions', 'ku_campus_wayfinding', 'ku_hero_props', 'anam_v4_props_b2', 'ku_signature_props', 'ku_ceremonial_flags', 'ku_college_monoliths', 'campus_poster_pillars', 'campus_photo_frames', 'campus_boards', 'anam_smart_crosswalks', 'campus_autumn_carpet',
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
  // People step into a pavilion from its front.
  models('ku_campus_pavilions', PAVILION_SITES.map((q) => ({ ...q, width: PAVILION_W * 2, depth: PAVILION_D * 2, ahead: 1.8 })));
  for (const q of WAYFINDING_SITES) half('ku_campus_wayfinding', q.id, { ...q, yaw: 0 }, SIGNPOST_R, SIGNPOST_R);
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
  // Half of a bus, and 0.75 m of air.
  // The circuits, and the run-up and the landing of every stunt jump with the ramp between them.
  for (const q of CIRCUITS) q.points.slice(1).forEach((b, i) => {
    const a = q.points[i]!, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 0; k <= n; k++) f.add('race course', q.id, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, (a[2] + ((b[2] - a[2]) * k) / n) / 2, MIN_ROAD_CLEARANCE_M);
  });
  for (const q of STUNT_JUMPS) { const reach = RAMP_LENGTH_M / 2; f.box('stunt jump', q.id, { x: q.x, z: q.z, yaw: Math.PI - (q.headingDeg * Math.PI) / 180 }, -RAMP_WIDTH_M / 2, RAMP_WIDTH_M / 2, -reach - RUN_UP_M, reach + LANDING_M, MIN_MODULE_CLEARANCE_M); }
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
  const dir = new URL('public/assets/', ROOT);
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

const asset = (rel: string): URL => new URL('public/assets/' + rel, ROOT);
function bytesOf(rel: string): Buffer { const raw = readFileSync(asset(rel)); return raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw; }
async function readModel(rel: string): Promise<Group> {
  // The loader looks for the global object under its browser name.
  (globalThis as { self?: unknown }).self ??= globalThis;
  const b = bytesOf(rel), loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // The pictures are looked at in test 03. They cannot be unpacked without a browser.
  loader.setKTX2Loader({ load: (_url: string, done: (t: Texture) => void) => { done(new Texture()); } } as unknown as Parameters<GLTFLoader['setKTX2Loader']>[0]);
  const { scene } = await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
  scene.updateMatrixWorld(true);
  return scene;
}
/** The hospital and the ice rink of medice describe themselves in files that lie beside their models. */
const mediceSites = (): SiteMeta[] => ['hospital', 'rink'].map((n) => asset('medice/' + n + '.site.json')).filter((u) => existsSync(u)).map((u) => JSON.parse(readFileSync(u, 'utf8')) as SiteMeta);
/** The models of the landmarks reach farther than their outlines on the map and their collision meshes. Returns how many were read. */
async function addModels(f: Field, world: WorldQuery): Promise<number> {
  if (!existsSync(asset('landmarks/'))) return 0;
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, ground = (x: number, z: number): number => world.terrainHeight(x, z), lanes = readdirSync(asset('landmarks/'));
  const all = (await landmarks()).map((l) => {
    const id = l.id.replace('-', '_'), rel = lanes.flatMap((lane) => ['landmarks/' + lane + '/' + id + '/lod0.glb', ...(lane === id ? ['landmarks/' + lane + '/lod0.glb'] : [])]).concat('campus/' + id + '/lod0.glb').find((p) => existsSync(asset(p)));
    return { id: l.id, rel, at: l.origin as [number, number, number], yaw: l.yaw };
  });
  for (const q of mediceSites()) {
    const { frame, anchors } = placeSite(world, q), rel = q.files.near + '.glb';
    if (existsSync(asset(rel))) all.push({ id: q.id, rel, at: [frame.ox, frame.y, frame.oz], yaw: q.yaw });
    for (const a of anchors) if (a.kind === 'door') f.add('door', q.id + '.' + a.id, a.position.x, a.position.z, 0, MIN_DOOR_CLEARANCE_M);
  }
  let files = 0;
  for (const { id, rel, at: [x, y, z], yaw } of all) {
    if (!rel || !f.watches(x - 160, x + 160, z - 160, z + 160)) continue;
    const o = await readModel(rel), frame = new Matrix4().makeRotationY(yaw).setPosition(x, y, z), m = new Matrix4();
    files++;
    o.traverse((q) => {
      if (!(q instanceof Mesh)) return;
      const g = q.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index;
      m.multiplyMatrices(frame, q.matrixWorld);
      for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
        corners.forEach((v, j) => v.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
        f.triangle('model', id, ...corners, MIN_PROP_CLEARANCE_M, (over) => over > 0.06 && over < 3.1, ground);
      }
    });
  }
  return files;
}

/** Entrances of the houses of a city: the middle of each, the way out, and how wide it is. */
function doorsNear(ix: CityIndex, discs: readonly Disc[]): { id: string; x: number; z: number; yaw: number; half: number }[] {
  const seen = new Set<object>(), out: { id: string; x: number; z: number; yaw: number; half: number }[] = [];
  for (const [x, z, r] of discs) for (const f of ix.footprints.in(x - r, z - r, x + r, z + r)) {
    if (seen.has(f)) continue;
    seen.add(f);
    for (const { f: wall, u0, u1 } of doorways(ix, f)) { const u = (u0 + u1) / 2; out.push({ id: f.info.name ?? f.info.id, x: wall.x + wall.rx * u, z: wall.z + wall.rz * u, yaw: Math.atan2(wall.nx, wall.nz), half: (u1 - u0) / 2 }); }
  }
  return out;
}

interface Around { readonly field: Field; readonly collisionFiles: number; readonly modelFiles: number; readonly doors: number; readonly neighbours: ReadonlyMap<Neighbour, number>; readonly started: Awaited<ReturnType<typeof addDrawn>> }
async function fieldAround(m: RealMap, watched: readonly Disc[]): Promise<Around> {
  const field = new Field(watched), chunks = new Set<string>();
  for (const [x, z, r] of watched) for (let a = -r - 14; a <= r + 14; a += 14) for (let b = -r - 14; b <= r + 14; b += 14) chunks.add(chunkOf(x + a, z + b));
  addCity(field, m, chunks); addSpots(field); addBuses(field, m.world);
  const neighbours = addNeighbours(field), started_ = await addDrawn(field, m.world);
  let doors = 0;
  for (const ix of m.cities) for (const q of doorsNear(ix, watched)) for (const u of [-1, -0.5, 0, 0.5, 1]) field.add('door of', q.id, ...at(q, u * q.half, 0), 0, MIN_DOOR_CLEARANCE_M);
  for (const l of await landmarks()) for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; field.add('door', l.id + '.' + a.id, ...at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!), 0, MIN_DOOR_CLEARANCE_M); }
  return { field, neighbours, started: started_, doors, collisionFiles: await addCollision(field, m.world), modelFiles: await addModels(field, m.world) };
}

/** Outdoor floors of the landmarks: they lie on another height than the terrain, and people walk on them. */
interface Floor { readonly id: string; readonly y: number; readonly ring: Ring }
const FLOORS: readonly Floor[] = (map ? mediceSites().flatMap((q) => placeSite(map.world, q).floors.map((l): Floor => ({ id: q.id + '.' + l.id, y: l.y, ring: l.ring as unknown as Ring }))) : []).concat((await landmarks()).flatMap((l) => (l.floors ?? []).map((q) => ({ id: l.id + '.' + q.id, y: q.y + l.origin[1]!, ring: q.ring.map(([x, z]) => at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x!, z!)) }))));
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
  if (rings.some((r) => body.some(([x, z]) => ringDistance(x, z, r) < MIN_WALL_CLEARANCE_M))) out.push('at a wall');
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
/** Half the width of a slab of the bench. The castors are narrower. */
const FOOT_HALF_M = 0.054;
function lieOf(m: RealMap, ix: CityIndex, s: PropSite, world: Pick<WorldQuery, 'ground'> = m.world): Lie | null {
  const matrix = seat(world, s);
  if (!matrix) return null;
  const { feet } = PROPS[s.kind], up = new Vector3().setFromMatrixColumn(matrix, 1), materials = new Set<string>(), sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  let low = Infinity, high = -Infinity, less = Infinity, most = -Infinity, float = -Infinity, buried = -Infinity;
  for (const [x, z] of basePlan(s, 0.05)) {
    const g = drawnAt(m, ix, x, z), y = world.ground(x, z)?.y;
    if (!g || y === undefined) return null;
    materials.add(g.material);
    [low, high, less, most] = [Math.min(low, g.y), Math.max(high, g.y), Math.min(less, g.y - y), Math.max(most, g.y - y)];
    // Between the slabs of a bench and the castors of a stand nothing reaches the ground.
    if (feet && Math.abs(Math.abs((x - s.x) * cos - (z - s.z) * sin) - feet.halfTrack) > FOOT_HALF_M + 0.03) continue;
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
  if (PROPS[s.kind].feet ? l.tilt > MAX_SLOPE : l.tilt > 0 || l.relief > MAX_RELIEF_M || l.float > 0.001) out.push('on a slope of ' + l.tilt.toFixed(3) + ' with a relief of ' + l.relief.toFixed(3));
  // Around the base the ground goes on at the same height, so nothing stands at the edge of a kerb.
  const rim = basePlan(s, 0.1, MIN_KERB_CLEARANCE_M).map(([x, z]) => (drawnAt(m, ix, x, z)?.y ?? Infinity) - (world.ground(x, z)?.y ?? 0));
  if (Math.max(...rim) - Math.min(...rim) > 0.02) out.push('at a kerb');
  for (const q of l.materials) if (!PAVED.has(q) && !(q === 'grass' && s.kind !== 'capsule_stand')) out.push('on ' + q);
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
/** The point of a roadway that is nearest to a mirror. */
function nearestRoad(m: RealMap, s: Pick<PropSite, 'x' | 'z'>): { x: number; z: number; d: number; edge: number } {
  let best = { x: 0, z: 0, d: Infinity, edge: Infinity };
  for (const { a, b, half } of m.drive) {
    const dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((s.x - a[0]) * dx + (s.z - a[1]) * dz) / q)) : 0, x = a[0] + t * dx, z = a[1] + t * dz, d = Math.hypot(s.x - x, s.z - z);
    if (d < best.d) best = { x, z, d, edge: d - half };
  }
  return best;
}
/** Farther away than this a footpath does not count. In alleys and around some lawns people share the road with the cars. */
const PATH_REACH_M = 10;
/** What a prop looks at, and how far its middle is from there: mirrors and places without a footpath at the road, everything else at the walk. */
function facing(m: RealMap, s: PropSite): { x: number; z: number; d: number; road: boolean } {
  const walk = nearestWalk(m, s);
  if (s.kind !== 'convex_mirror' && walk.d <= PATH_REACH_M) return { ...walk, road: false };
  const { x, z, edge } = nearestRoad(m, s);
  return { x, z, d: edge, road: true };
}
/** Places at which three or more roads for cars meet, or at which one turns by more than 25 degrees within 12 m. */
function cornersOf(file: WorldFile): readonly P2[] {
  const arms = new Map<string, { p: P2; to: P2[] }>(), out: P2[] = [], turn = (a: P2, b: P2, c: P2): number => { const u = Math.atan2(b[0] - a[0], b[1] - a[1]), v = Math.atan2(c[0] - b[0], c[1] - b[1]); return Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))); };
  for (const r of file.roads) if (r.drive && !r.tunnel) r.pts.forEach((p, i) => {
    const key = p[0]!.toFixed(1) + ',' + p[1]!.toFixed(1), q = arms.get(key) ?? { p: [p[0]!, p[1]!] as const, to: [] };
    for (const n of [r.pts[i - 1], r.pts[i + 1]]) if (n) q.to.push([n[0]!, n[1]!]);
    arms.set(key, q);
    // A bend of a hill road is drawn with many short pieces, so the direction is compared over some metres.
    const far = (step: number): P2 | null => { for (let k = i + step; k >= 0 && k < r.pts.length; k += step) if (Math.hypot(r.pts[k]![0]! - p[0]!, r.pts[k]![1]! - p[1]!) >= 6) return [r.pts[k]![0]!, r.pts[k]![1]!]; return null; };
    const before = far(-1), after = far(1);
    if (before && after && turn(before, [p[0]!, p[1]!], after) > (25 * Math.PI) / 180) out.push([p[0]!, p[1]!]);
  });
  for (const { p, to } of arms.values()) if (to.length >= 3) out.push(p);
  return out;
}
/** What stands on the 1.8 m of ground before the front that people use. */
function blocked(m: RealMap, s: PropSite): string[] {
  const out = new Set<string>(), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 10)).map((h) => h.ring), drive = [...nearWays(s, m.drive, 10), ...nearWays(s, m.lanes, 10)], y0 = m.world.ground(s.x, s.z)!.y;
  ahead(s, MIN_PASSAGE_M, (x, z) => {
    if (m.world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null)) out.add('a wall');
    if (m.cities.some((c) => onSteps(c, x, z, 0)) || rings.some((r) => inRing(x, z, r))) out.add('an opening, water or stairs');
    if (Math.abs((m.world.ground(x, z)?.y ?? Infinity) - y0) > 0.3) out.add('a step');
    if (edgeOf(drive, x, z) <= 0) out.add('the carriageway');
  });
  return [...out];
}
/** Hours of the day at which the sun of the game reaches the rings of a sundial past the buildings, out of the seven from ten to four. */
function sunnyHours(m: RealMap, s: PropSite): number {
  const { port } = createEnvironment(), { x: px, z: pz } = s, y = m.world.ground(px, pz)!.y + 1.05;
  let hours = 0;
  for (let h = 10; h <= 16; h++) {
    port.setClock(h * 60);
    const { x, y: rise, z } = port.sunDirection;
    let shade = rise <= 0;
    for (let t = 0.5; !shade && t < 160; t += 0.5) { const id = m.world.buildingAt(px + x * t, pz + z * t); if (id === null) continue; const b = m.file.buildings.find((q) => q.id === (typeof id === 'string' ? id : (id as { id: string }).id)); shade = (b?.roofY ?? Infinity) > y + rise * t; }
    if (!shade) hours++;
  }
  return hours;
}

// ---- the catalogue

const LISTS = [SUNDIAL_SITES, MIRROR_SITES, CAPSULE_SITES, BENCH_SITES] as const;

test('01. the catalogue holds five sundials, five mirrors, five capsule toy stands and five benches with finite numbers and names of their own', () => {
  assert.deepEqual([...LISTS.map((l) => l.length), PROP_SITES.length], [5, 5, 5, 5, 20]);
  assert.deepEqual([new Set(PROP_SITES.map((s) => s.id)).size, new Set(PROP_SITES.map((s) => s.label)).size], [20, 20]);
  LISTS.forEach((l, i) => { for (const s of l) assert.equal(s.kind, PROP_KINDS[i]); });
  for (const s of PROP_SITES) {
    assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI, s.id);
    assert.ok(s.id.startsWith(s.kind + '_') && /[가-힣]/.test(s.label) && (s.lift === 0 || s.lift === PAVEMENT_LIFT_M), s.id);
  }
});

test('02. assets and sizes are the ones of the models', () => {
  assert.deepEqual(ASSETS, ['props.ku_campus_bronze_sundial', 'props.ku_anam_street_convex_mirror', 'props.ku_anam_gacha_capsule_stand', 'props.ku_campus_granite_wood_bench']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[0.95, 1.35, 0.95], [0.72, 2.65, 0.45], [0.9, 1.45, 0.5], [1.9, 0.88, 0.72]]);
  assert.deepEqual(PROP_KINDS.filter((k) => PROPS[k].feet), ['capsule_stand', 'granite_bench'], 'sundials and mirrors stand on their whole base');
  for (const k of PROP_KINDS) {
    const { width, depth, base: b, feet } = PROPS[k];
    assert.ok(b.x0 >= -width / 2 && b.x1 <= width / 2 && b.z0 >= -depth / 2 && b.z1 <= depth / 2 && b.x0 < b.x1 && b.z0 < b.z1, k);
    if (feet) assert.ok(feet.halfTrack < b.x1 && feet.front <= b.z1 && feet.back >= b.z0 && feet.front > 0 && feet.back < 0, k);
  }
});

// ---- the files of the deployed game, where they are there

const FILES = PROP_KINDS.flatMap((kind) => ['.glb', '.lod1.glb'].map((end) => ({ kind, name: PROPS[kind].asset.replace('.', '/') + end })));
const noFiles = FILES.every((f) => existsSync(asset(f.name))) ? false : 'the models of public/assets/props are not there';
/** Corners of all triangles in the frame of the model. */
function pointsOf(o: Object3D): Vector3[] {
  const out: Vector3[] = [];
  o.traverse((q) => { if (q instanceof Mesh) { const p = (q.geometry as BufferGeometry).getAttribute('position'); for (let i = 0; i < p.count; i++) out.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(q.matrixWorld)); } });
  return out;
}

test('03. all eight deployed files are GLB with KTX2 pictures, have the size of the catalogue by Box3, stand on y = 0, are centred and hold one mesh', { skip: noFiles }, async () => {
  assert.equal(FILES.length, 8);
  const triangles = new Map<string, number>();
  for (const { kind, name } of FILES) {
    const b = bytesOf(name), jsonBytes = b.readUInt32LE(12), json = JSON.parse(b.toString('utf8', 20, 20 + jsonBytes)) as { images: { mimeType: string; bufferView: number }[]; bufferViews: { byteOffset?: number; byteLength: number }[]; extensionsRequired: string[] };
    assert.deepEqual([b.toString('latin1', 0, 4), b.readUInt32LE(4), b.readUInt32LE(8)], ['glTF', 2, b.length], name);
    assert.ok(['KHR_texture_basisu', 'EXT_meshopt_compression'].every((q) => json.extensionsRequired.includes(q)), name);
    // Colour, normal, and roughness with metalness.
    assert.equal(json.images.length, 3, name);
    for (const image of json.images) {
      const from = 28 + jsonBytes + (json.bufferViews[image.bufferView]!.byteOffset ?? 0), [width, height] = [b.readUInt32LE(from + 20), b.readUInt32LE(from + 24)], levels = b.readUInt32LE(from + 40);
      assert.equal(image.mimeType, 'image/ktx2', name);
      assert.deepEqual([...b.subarray(from, from + 12)], [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a], name);
      // Block compression needs sides of whole blocks, and a full chain of smaller pictures keeps the props calm in the distance.
      assert.ok(width === height && width % 4 === 0 && width >= 256 && width <= 2048 && levels >= Math.floor(Math.log2(width)), name + ' ' + width + ' x ' + height + ', ' + levels);
    }
    const model = await readModel(name), { min, max } = new Box3().setFromObject(model, true), { width, height, depth } = PROPS[kind];
    let meshes = 0;
    model.traverse((o) => { if (o instanceof Mesh) { meshes++; triangles.set(name, (o.geometry as BufferGeometry).index!.count / 3); } });
    assert.equal(meshes, 1, name);
    assert.ok(Math.abs(min.y) < 0.001 && Math.abs(max.x + min.x) < 0.002 && Math.abs(max.z + min.z) < 0.002, name + ' is not centred on the ground');
    for (const [got, want] of [[max.x - min.x, width], [max.y, height], [max.z - min.z, depth]] as const) assert.ok(Math.abs(got - want) < 0.001, name + ' measures ' + got.toFixed(4) + ', the catalogue says ' + want);
  }
  for (const k of PROP_KINDS) { const base = PROPS[k].asset.replace('.', '/'); assert.ok(triangles.get(base + '.lod1.glb')! < triangles.get(base + '.glb')! * 0.6, k + ' saves too little in its light model'); }
});

test('04. the deployed models look towards +z and touch the ground where the catalogue says', { skip: noFiles }, async () => {
  for (const { kind, name } of FILES) {
    const points = pointsOf(await readModel(name)), { height, base, feet } = PROPS[kind], within = (f: (p: Vector3) => boolean): Vector3[] => points.filter(f), low = within((p) => p.y < 0.02);
    const [x0, x1, z0, z1] = [Math.min(...low.map((p) => p.x)), Math.max(...low.map((p) => p.x)), Math.min(...low.map((p) => p.z)), Math.max(...low.map((p) => p.z))];
    for (const [got, want] of [[x0, base.x0], [x1, base.x1], [z0, base.z0], [z1, base.z1]] as const) assert.ok(Math.abs(got - want) < 0.006, name + ' touches the ground up to ' + got.toFixed(3) + ', the catalogue says ' + want);
    if (feet) for (const side of [-1, 1]) for (const end of [feet.front, feet.back]) assert.ok(low.some((p) => Math.abs(p.x - side * feet.halfTrack) < FOOT_HALF_M && Math.abs(p.z - end) < 0.02), name + ' lacks a foot');
    if (feet) assert.ok(low.every((p) => Math.abs(Math.abs(p.x) - feet.halfTrack) <= FOOT_HALF_M), name + ' stands on more than its feet');
    // The backrest is behind the seat.
    if (kind === 'granite_bench') assert.ok(within((p) => p.y > height - 0.1).every((p) => p.z < 0), name);
    // The hood reaches out over the glass, and the post is behind it.
    if (kind === 'convex_mirror') { const hood = within((p) => p.y > 2.45 && p.x > 0), post = within((p) => p.y > 0.3 && p.y < 1.8); assert.ok(Math.max(...hood.map((p) => p.z)) > 0.2 && Math.min(...hood.map((p) => p.z)) > -0.1 && post.every((p) => p.z < 0 && p.x < 0), name); assert.ok(within((p) => p.x > -0.08).every((p) => p.y > 2), name + ' hangs in the way'); }
    // Knobs, slots and capsules lie behind the glass of the front, while the back is flat.
    if (kind === 'capsule_stand') { const band = within((p) => p.y > 0.35 && p.y < 1.1 && Math.abs(p.x) < 0.4), inside = (sign: number): number => band.filter((p) => sign * p.z > 0.02 && sign * p.z < 0.22).length; assert.ok(inside(1) > 5 * Math.max(1, inside(-1)), name + ' has ' + inside(1) + ' points behind its front and ' + inside(-1) + ' behind its back'); }
    // The crest is a small shield in the middle of one side of the plinth. That it is on +z was seen on renderings; here the arrow must lie across.
    if (kind === 'sundial') { const tip = within((p) => p.y > 1.2 && Math.abs(p.x) > 0.32); assert.ok(tip.length > 3 && tip.every((p) => p.x > 0 && Math.abs(p.z) < 0.08), name); }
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
  const house = (...names: string[]): Ring[] => file.buildings.filter((b) => names.includes(b.name ?? '')).map((b) => b.ring), area = (name: string): Ring[] => file.areas.filter((a) => a.name === name).map((a) => a.ring);
  const road = (name: string): Ring[] => file.roads.filter((r) => r.name === name && r.drive).flatMap((r) => r.pts.slice(1).map((p, i) => [r.pts[i]!, p, r.pts[i]!])), dot = (x: number, z: number): Ring[] => [[[x, z], [x, z], [x, z]]];
  const gate = GATE_SITES.find((g) => g.id === 'science_north')!.origin, exit = EXIT_SITES.find((e) => e.id === 'anam_3')!.stairs;
  const near: Readonly<Record<string, readonly (readonly [Ring[], number])[]>> = {
    sundial_01: [[house('본관'), 15]], sundial_02: [[house('중앙도서관'), 15]], sundial_03: [[house('인촌기념관'), 25]], sundial_04: [[area('Hana Square 광장'), 5]], sundial_05: [[house('고려대학교 의과대학'), 30]],
    convex_mirror_01: [[road('고려대로22길'), 8], [road('고려대로24길'), 8]], convex_mirror_02: [[road('고려대로26길'), 8]], convex_mirror_03: [[road('북악산로'), 8]], convex_mirror_04: [[dot(gate[0]!, gate[2]!), 60], [house('생명과학관 서관'), 12]], convex_mirror_05: [[road('안암로20길'), 8], [road('제기로5가길'), 8]],
    capsule_stand_01: [[road('고려대로24길'), 8]], capsule_stand_02: [[dot(exit.x, exit.z), 30], [road('고려대로26길'), 8]], capsule_stand_03: [[road('북악산로29길'), 8]], capsule_stand_04: [[road('제기로5길'), 8], [house('고려대학교 정문'), 120]], capsule_stand_05: [[road('고려대로24길'), 8]],
    granite_bench_01: [[[MODELS[0]!], 30]], granite_bench_02: [[house('한투스퀘어', 'SK미래관'), 20]], granite_bench_03: [[area('사색의동산'), 25]], granite_bench_04: [[area('애기능동산'), 0]], granite_bench_05: [[house('고려대학교 의학도서관'), 25]],
  };
  assert.deepEqual(Object.keys(near).sort(), PROP_SITES.map((s) => s.id).sort());
  const zones: Readonly<Record<PropKind, readonly PropZone[]>> = {
    sundial: ['main_hall', 'central_library', 'inchon_hall', 'hana_square', 'nokji'], convex_mirror: ['chamsari', 'anam_alley', 'beophu', 'science_gate', 'godae_front'],
    capsule_stand: ['chamsari', 'anam_station', 'beophu', 'godae_front', 'chamsari'], granite_bench: ['central_plaza', 'minju_plaza', 'sasaek_garden', 'aegineung', 'medical_garden'],
  };
  for (const k of PROP_KINDS) assert.deepEqual(PROP_SITES.filter((s) => s.kind === k).map((s) => s.zone), zones[k]);
  for (const s of PROP_SITES) for (const [rings, reach] of near[s.id]!) {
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
  // Every prop moved to the middle of the way before it.
  for (const s of PROP_SITES) { const w = facing(m, s); assert.ok(problems(m, { ...s, x: w.x, z: w.z }).includes(w.road ? 'on the carriageway' : 'on a walking line'), s.id); }
});

/** Spots of other things onto which the mutants are moved, by the source that has to notice them. */
const LAMP = map ? [...campusLamps(map.ix)].sort((a, b) => Math.hypot(a.x + 80, a.z) - Math.hypot(b.x + 80, b.z))[0]! : { x: 0, z: 0 };
const TREE = map ? treesOf(map.ix, chunkOf(-120, -100))[0] ?? treesOf(map.ix, chunkOf(-650, 450))[0]! : { x: 0, z: 0 };
const LINE = map ? buildTransitRoutes(map.world)[0]!.points[40]! : { x: 0, z: 0 };
/** An entrance of the generated city on open ground, with the direction in which one leaves the house. */
const DOOR = map ? doorsNear(map.cities.at(-1)!, [[-420, 420, 60]])[0]! : { x: 0, z: 0, yaw: 0 };
const spot = (q: { readonly x: number; readonly z: number }): P2 => [q.x, q.z];
const beside = (q: { readonly x: number; readonly z: number; readonly yaw: number }, v: number): P2 => at(q, 0, v);
const MUTANTS: readonly (readonly [source: RegExp, x: number, z: number])[] = [
  [/^neighbour ku_plaza_props_b4 /, ...spot(PLAZA_SITES[0]!)], [/^neighbour ku_campus_props_b5 vending_machine/, ...spot(B5_SITES[0]!)], [/^neighbour ku_campus_props_b6 charging_bench/, ...spot(B6_SITES[0]!)], [/^neighbour ku_campus_props_b6 trash_bin/, ...spot(B6_SITES.find((q) => q.kind === 'trash_bin')!)],
  [/^neighbour ku_campus_props_b7 book_return/, ...spot(B7_SITES[0]!)], [/^neighbour ku_campus_props_b7 shade_canopy/, ...spot(B7_SITES.find((q) => q.kind === 'shade_canopy')!)], [/^neighbour ku_campus_props_b8 drinking_fountain/, ...spot(B8_SITES[0]!)], [/^neighbour ku_campus_props_b8 chess_table/, ...spot(B8_SITES.find((q) => q.kind === 'chess_table')!)],
  [/^neighbour ku_campus_pavilions /, ...spot(PAVILION_SITES[0]!)], [/^neighbour ku_campus_pavilions front of/, ...beside(PAVILION_SITES[5]!, PAVILION_D + 1)], [/^neighbour ku_campus_wayfinding /, ...spot(WAYFINDING_SITES[0]!)], [/^module ku_campus_pavilions/, ...spot(PAVILION_SITES[1]!)], [/^module ku_campus_wayfinding/, ...spot(WAYFINDING_SITES[4]!)],
  [/^stunt jump main_gate/, ...spot(STUNT_JUMPS[0]!)], [/^stunt jump green_field/, ...at({ x: STUNT_JUMPS[3]!.x, z: STUNT_JUMPS[3]!.z, yaw: Math.PI - (STUNT_JUMPS[3]!.headingDeg * Math.PI) / 180 }, 0, 25)], [/^race course /, CIRCUITS[0]!.points[3]![0], CIRCUITS[0]!.points[3]![1]],
  [/^neighbour ku_hero_props campus_bench/, ...spot(HERO_SITES.find((q) => q.kind === 'campus_bench')!)], [/^neighbour ku_hero_props shuttle_bus/, ...spot(HERO_SITES[0]!)],
  [/^neighbour anam_v4_props_b2 coffee_kiosk/, ...spot(V4_SITES[1]!)], [/^neighbour anam_v4_props_b2 payphone_booth/, ...spot(V4_SITES[18]!)], [/^neighbour ku_signature_props food_truck/, ...spot(KU_SITES.find((q) => q.kind === 'food_truck')!)], [/^neighbour ku_signature_props guide_kiosk/, ...spot(KU_SITES.find((q) => q.kind === 'guide_kiosk')!)],
  [/^neighbour ku_ceremonial_flags /, ...spot(FLAG_SITES[2]!)], [/^neighbour ku_college_monoliths /, ...spot(MONOLITH_SITES[3]!)], [/^neighbour campus_poster_pillars /, ...spot(PILLAR_SITES[1]!)], [/^neighbour campus_photo_frames /, ...spot(PHOTO_FRAME_SITES[2]!)], [/^neighbour campus_photo_frames view of/, ...beside(PHOTO_FRAME_SITES[3]!, 3)],
  [/^neighbour campus_boards /, ...spot(BOARD_SITES[0]!)], [/^neighbour anam_smart_crosswalks /, ...CROSSWALK_SITES[0]!.strips[0]], [/^neighbour campus_autumn_carpet /, ...(CARPET_SITES[2]!.patches[0] as P2)], [/^neighbour anam_parked_fleet /, ...spot(FLEET_SITES[4]!)], [/^neighbour campus_busking /, ...spot(BUSKING_SITES[0]!)],
  [/^neighbour campus_art_sculptures /, ...spot(SCULPTURE_SITES[0]!)], [/^module campus_art_sculptures/, ...spot(SCULPTURE_SITES[3]!)], [/^neighbour campus_cat_shelters /, ...spot(CAT_SITES[0]!)], [/^neighbour campus_history_walk /, ...spot(HISTORY_SITES[5]!)], [/^neighbour campus_club_fair /, ...spot(FAIR_SITES[0]!)], [/^neighbour campus_bike_stations /, ...spot(BIKE_STATIONS[0]!)], [/^neighbour anam_food_stalls /, ...spot(STALL_SITES[0]!)], [/^neighbour anam_street_murals /, ...beside(MURAL_SITES[0]!, 1)],
  [/^module campus_boards/, ...spot(BOARD_SITES[0]!)], [/^module ku_college_monoliths/, ...spot(MONOLITH_SITES[3]!)], [/^module campus_poster_pillars/, ...spot(PILLAR_SITES[1]!)], [/^module ku_ceremonial_flags/, ...spot(FLAG_SITES[2]!)], [/^module campus_photo_frames/, ...spot(PHOTO_FRAME_SITES[2]!)], [/^module anam_cafe_patios/, ...spot(PATIO_SITES[0]!)],
  [/^module anam_bus_shelters/, ...spot(SHELTER_SITES[0]!)], [/^module campus_clocks/, ...spot(CLOCK_SITES[0]!)], [/^module campus_viewpoints/, ...spot(VIEW_SITES[0]!)],
  [/^spot delivery /, ...DROP_SPOTS[6]!.at], [/^spot run plaza_loop start/, ...COURSES[0]!.start], [/^spot shuttle /, ...SHUTTLE_STOPS[0]!.at], [/^spot quiz /, ...QUIZ_SPOTS[0]!.at], [/^spot taxi /, ...TAXI_STOPS[0]!.sign], [/^spot lost /, ...spot(LOST_ITEMS[1]!)], [/^spot interaction /, ...(allInteractionPoints()[0]!.at as unknown as P2)],
  [/^bus line ku_shuttle/, ...spot(LINE)], [/^city lamp/, ...spot(LAMP)], [/^city (?:tree|prop)/, ...spot(TREE)], [/^door of /, ...spot(DOOR)],
];
/** Things farther away than the usual gap, but nearer than this kind of prop may come. */
const WIDE_MUTANTS: readonly (readonly [kind: PropKind, source: RegExp, x: number, z: number])[] = [
  ['granite_bench', /campus_bench/, ...beside(HERO_SITES.find((q) => q.kind === 'campus_bench')!, 5)], ['granite_bench', /picnic_table/, ...beside(PLAZA_SITES.find((q) => q.kind === 'picnic_table')!, 5)], ['granite_bench', /charging_bench/, ...beside(B6_SITES[0]!, 5)], ['granite_bench', /chess_table/, ...beside(B8_SITES.find((q) => q.kind === 'chess_table')!, 5)],
  ['sundial', /campus_art_sculptures/, ...beside(SCULPTURE_SITES[0]!, 7)], ['sundial', /campus_clocks/, ...beside(CLOCK_SITES[0]!, 7)], ['sundial', /^city tree/, TREE.x + 3.5, TREE.z],
  ['capsule_stand', /anam_food_stalls/, ...beside(STALL_SITES[0]!, STALL_SITES[0]!.halfD + 4)], ['capsule_stand', /trash_bin/, ...beside(B6_SITES.find((q) => q.kind === 'trash_bin')!, 4)], ['capsule_stand', /^door of /, ...beside(DOOR, 4.5)],
];
const watched: readonly Disc[] = [...PROP_SITES.map((s) => [s.x, s.z, 14] as const), ...MUTANTS.map(([, x, z]) => [x, z, 3] as const), [-27, 63.5, 6], ...WIDE_MUTANTS.map(([, , x, z]) => [x, z, 11] as const), [-672, 518, 5]];
const around = map ? await fieldAround(map, watched) : null;

onMap('09. trees, lamps, poles, beds, stops, doors, every module of the game, every placement of the neighbours, every place that answers E, the missions, the courses and the bus lines stay clear', () => {
  assert.ok(MIN_PROP_CLEARANCE_M >= 0.8 && MIN_MODULE_CLEARANCE_M >= 2 && MIN_SPOT_CLEARANCE_M >= 3.5 && MIN_MISSION_CLEARANCE_M >= 1.8 && MIN_DOOR_CLEARANCE_M >= 3.5 && MIN_STAND_DOOR_CLEARANCE_M >= 4.5 && MIN_ART_CLEARANCE_M >= 8 && MIN_STALL_CLEARANCE_M >= 5 && around!.doors >= 30);
  for (const source of ['city tree', 'city prop', 'city furniture', 'city lamp', 'door of', 'neighbour', 'module', 'content', 'spot run', 'spot shuttle', 'spot delivery', 'spot taxi', 'spot lost', 'bus line', 'race course', 'stunt jump']) assert.ok((around!.field.met.get(source) ?? 0) > 0, 'no ' + source + ' near any prop: the check would be empty');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => !/^(collision|model) /.test(q)), [], s.id);
});

onMap('10. every module that src/app/modules.ts names was started and looked at, or is known by its placements, and none is left out', () => {
  const { names, drew, silent } = around!.started, listed = new Set([...names.map((n) => n.split('/')[1]!), MODULE_NAME]);
  assert.ok(names.length >= 90 && drew.size >= 48, names.length + ' modules, ' + drew.size + ' drew something');
  for (const n of silent) assert.ok(NOT_HERE.has(n), n);
  assert.deepEqual(NEIGHBOURS.filter((n) => !((around!.neighbours.get(n) ?? 0) > 0)), [], 'neighbours without placements');
  for (const n of NEIGHBOURS) assert.ok(listed.has(n), n + ' is no module of the game');
  // Modules that build their things without files draw themselves here.
  for (const n of ['ku_campus_pavilions', 'ku_campus_wayfinding', 'ku_ceremonial_flags', 'ku_college_monoliths', 'campus_poster_pillars', 'campus_photo_frames', 'campus_boards', 'anam_smart_crosswalks', 'campus_autumn_carpet', 'campus_art_sculptures']) assert.ok(drew.has('places/' + n), n + ' drew nothing');
  assert.ok(drew.has('gameplay/anam_stunt_jumps'), 'the ramps are missing');
});

onMap('11. mutants: a prop that is moved onto a neighbour is noticed, whatever kind it has and whichever neighbour it is', () => {
  assert.ok(MUTANTS.length >= 50);
  for (const [source, x, z] of MUTANTS) for (const kind of PROP_KINDS) {
    const found = around!.field.against({ ...PROP_SITES[0]!, kind, x, z });
    assert.ok(found.some((q) => source.test(q)), kind + ' on ' + source + ' finds only ' + found.slice(0, 6).join(', '));
  }
  for (const [kind, source, x, z] of WIDE_MUTANTS) assert.ok(around!.field.against({ ...PROP_SITES[0]!, kind, x, z, yaw: 0 }).some((q) => source.test(q)), kind + ' beside ' + source);
});

test('12. no collision mesh of a landmark reaches a footprint, not even where the terrain looks empty', { skip: map && around!.collisionFiles > 0 ? false : 'the collision meshes of public/assets are not there' }, () => {
  assert.ok(around!.collisionFiles >= 41, around!.collisionFiles + ' files');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => q.startsWith('collision')), [], s.id);
  // The green roof of 자연계 중앙광장 rises from flat terrain that is free on every map.
  for (const kind of PROP_KINDS) assert.ok(around!.field.against({ ...PROP_SITES[0]!, kind, x: -672, z: 518 }).some((q) => q.startsWith('collision science_plaza')), kind);
});

test('12b. no model of a landmark reaches a footprint where its collision mesh and its outline on the map end', { skip: map && around!.modelFiles > 0 ? false : 'the models of public/assets are not there' }, () => {
  assert.ok(around!.modelFiles >= 10, around!.modelFiles + ' files');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => q.startsWith('model ')), [], s.id);
});

/** Placements of the modules that the brief names, looked at a second time without the field: boxes and the gap to each kind of prop. */
test('13. nothing comes within 2 m of the modules that place props, benches keep 6 m from every bench and table, and sundials 8 m from every sculpture', () => {
  type Box = readonly [q: { x: number; z: number; yaw: number }, halfW: number, halfD: number];
  const half = <T extends { x: number; z: number; yaw: number; kind: string }>(list: readonly T[], specs: Readonly<Record<string, { width: number; depth: number }>>): Box[] => list.map((q) => [q, specs[q.kind]!.width / 2, specs[q.kind]!.depth / 2]);
  const plaza = half(PLAZA_SITES, PLAZA_PROPS), b5 = half(B5_SITES, B5_PROPS), b6 = half(B6_SITES, B6_PROPS), b7 = half(B7_SITES, B7_PROPS), b8 = half(B8_SITES, B8_PROPS), hero = half(HERO_SITES, HERO_PROPS), v4 = half(V4_SITES, V4_PROPS), ku = half(KU_SITES, KU_PROPS), flags: Box[] = FLAG_SITES.map((q) => [q, Math.max(...POLES.map((p) => Math.abs(p.u))) + POLE_R, POLE_R]);
  const boards: Box[] = BOARD_SITES.map((q) => [q, BOARD_W, BOARD_D]), pillars: Box[] = PILLAR_SITES.map((q) => [q, PILLAR_R, PILLAR_R]), stones: Box[] = MONOLITH_SITES.map((q) => [q, STONE_W, STONE_D]), frames: Box[] = PHOTO_FRAME_SITES.map((q) => [q, ARCH_W, ARCH_D]), art: Box[] = SCULPTURE_SITES.map((q) => [q, ART_HALF, ART_HALF]);
  const pavilions: Box[] = PAVILION_SITES.map((q) => [q, PAVILION_W, PAVILION_D]), posts: Box[] = WAYFINDING_SITES.map((q) => [{ ...q, yaw: 0 }, SIGNPOST_R, SIGNPOST_R]), ramps: Box[] = STUNT_JUMPS.map((q) => [{ x: q.x, z: q.z, yaw: Math.PI - (q.headingDeg * Math.PI) / 180 }, RAMP_WIDTH_M / 2, RAMP_LENGTH_M / 2]);
  const gap = (s: PropSite, [q, w, d]: Box): number => { let least = Infinity; for (let i = -10; i <= 10; i++) for (let k = -10; k <= 10; k++) least = Math.min(least, toBody(s, ...at(q, (w * i) / 10, (d * k) / 10))); return least; };
  const every = [...plaza, ...b5, ...b6, ...b7, ...b8, ...hero, ...v4, ...ku, ...flags, ...boards, ...pillars, ...stones, ...frames, ...art, ...pavilions, ...posts, ...ramps];
  assert.ok(every.length > 200, every.length + ' boxes');
  for (const s of PROP_SITES) for (const b of every) assert.ok(gap(s, b) >= MIN_MODULE_CLEARANCE_M, s.id + ' at ' + b[0].x + ', ' + b[0].z);
  const seats = [...plaza.filter((_, i) => PLAZA_SITES[i]!.kind === 'picnic_table'), ...hero.filter((_, i) => HERO_SITES[i]!.kind === 'campus_bench'), ...b6.filter((_, i) => B6_SITES[i]!.kind === 'charging_bench'), ...b8.filter((_, i) => B8_SITES[i]!.kind === 'chess_table'), ...TERRACE_SITES.filter((q) => q.kind === 'study_table' || q.kind === 'pergola').map((q): Box => [q, TERRACE_EXTENTS[q.kind].halfW, TERRACE_EXTENTS[q.kind].halfD])];
  assert.ok(seats.length > 20 && MIN_BENCH_CLEARANCE_M >= 6);
  for (const s of BENCH_SITES) for (const b of seats) assert.ok(gap(s, b) >= MIN_BENCH_CLEARANCE_M, s.id);
  for (const s of SUNDIAL_SITES) for (const b of art) assert.ok(gap(s, b) >= MIN_ART_CLEARANCE_M, s.id);
});

onMap('14. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
  const STEP = 0.25, REACH = 11, half = MIN_PASSAGE_M / 2, layout = planLayout(m.ix);
  /** Parts into which a prop cuts the free ground that was one before. */
  const cuts = (s: PropSite): number => {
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
  };
  for (const s of PROP_SITES) assert.ok(cuts(s) <= 1, s.id + ' cuts a passage into ' + cuts(s));
});

const SOLID = /^(collision|model|module (?!campus_autumn_carpet|road_craft)|city (tree|furniture|bed|lamp|pole|shrub))/;
onMap('15. every prop looks at the nearest walk or road from its edge, 1.8 m of open ground lie before those that people use, and nothing stands between the two', (m) => {
  for (const s of PROP_SITES) {
    const w = facing(m, s), far = Math.hypot(w.x - s.x, w.z - s.z), ahead_ = ((w.x - s.x) * Math.sin(s.yaw) + (w.z - s.z) * Math.cos(s.yaw)) / far, gap = w.d - PROPS[s.kind].depth / 2;
    assert.ok(ahead_ > 0.99, s.id + ' looks ' + ((Math.acos(Math.min(1, ahead_)) * 180) / Math.PI).toFixed(0) + ' degrees past its way');
    assert.ok(gap >= (w.road ? MIN_ROAD_CLEARANCE_M : MIN_WALK_LINE_CLEARANCE_M) && gap <= (s.kind === 'sundial' ? 5 : 4.1), s.id + ' is ' + gap.toFixed(2) + ' m from its way');
    // Nobody stands before a mirror. It hangs above the edge of the road.
    if (s.kind !== 'convex_mirror') assert.deepEqual(blocked(m, s), [], s.id);
    // A wall between a prop and its way would keep the people away from it.
    assert.deepEqual(around!.field.between(s, w.x, w.z, SOLID), [], s.id + ' is cut off from its way');
  }
  // Where there is no footpath, people walk on the road that the prop looks at.
  const shared = PROP_SITES.filter((s) => s.kind !== 'convex_mirror' && facing(m, s).road);
  assert.ok(shared.length > 0);
  for (const s of shared) { const w = facing(m, s); assert.ok(m.walks.some((q) => segmentDistance(w.x, w.z, q.a, q.b) < 0.5), s.id + ' looks at a road on which nobody walks'); }
  // The long wall beside 안암로 stands between this lawn and the pavement that it looks at.
  const behind: PropSite = { ...BENCH_SITES[0]!, x: -27, z: 63.5, yaw: 0.884 }, w = facing(m, behind);
  if (around!.collisionFiles > 0) assert.ok(around!.field.between(behind, w.x, w.z, SOLID).some((q) => q.startsWith('collision anam_wall')), 'the wall goes unnoticed');
});

onMap('16. every mirror stands at a corner or a bend and shows it', (m) => {
  const corners = cornersOf(m.file);
  const shows = (s: PropSite): boolean => corners.some(([x, z]) => { const d = Math.hypot(x - s.x, z - s.z); return d <= MAX_CORNER_DISTANCE_M && ((x - s.x) * Math.sin(s.yaw) + (z - s.z) * Math.cos(s.yaw)) / d > 0.5 && m.world.buildingAt(s.x + (x - s.x) / 2, s.z + (z - s.z) / 2) === null; });
  assert.ok(corners.length > 200 && MAX_CORNER_DISTANCE_M <= 12);
  for (const s of MIRROR_SITES) assert.ok(shows(s), s.id + ' shows no corner');
  // Turned round it shows a wall, and the middle of 고려대로 has no corner.
  for (const s of MIRROR_SITES) assert.ok(!shows({ ...s, x: s.x - 40 * Math.sin(s.yaw), z: s.z - 40 * Math.cos(s.yaw), yaw: s.yaw + Math.PI }) || !shows({ ...s, x: -540, z: 218 }), s.id);
  assert.ok(!shows({ ...MIRROR_SITES[0]!, x: -400, z: 225, yaw: Math.PI }));
});

onMap('17. the sun of the game reaches the rings of every sundial for at least five of the seven hours from ten to four', (m) => {
  for (const s of SUNDIAL_SITES) {
    assert.ok(sunnyHours(m, s) >= 5, s.id + ' has ' + sunnyHours(m, s) + ' hours of sun');
    assert.ok(MIN_SHADE_CLEARANCE_M >= 4 && around!.field.nearest(s, /^city tree/) >= MIN_SHADE_CLEARANCE_M, s.id + ' stands under a tree');
  }
  // A sundial at the north wall of a hall has none.
  const hall = m.file.buildings.find((b) => b.name === '중앙도서관')!.ring, north = [...hall].sort((a, b) => a[1]! - b[1]!)[0]!;
  assert.ok(sunnyHours(m, { ...SUNDIAL_SITES[0]!, x: north[0]!, z: north[1]! - 2, yaw: 0 }) < 5);
});

onMap('18. every base lies on one level at the height that the city really draws, away from kerbs, with and without the survey and the raised pavement of 참살이길', (m) => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  assert.ok(m.cities.length >= 2 && MIN_KERB_CLEARANCE_M >= 0.2);
  for (const s of PROP_SITES) for (const ix of m.cities) assert.deepEqual(footing(m, ix, s), [], s.id);
});

onMap('19. sundials and mirrors stand plumb, benches and capsule toy stands lean at most two degrees, and no base floats or sinks by more than 3 cm', (m) => {
  assert.ok(MAX_CONTACT_GAP_M <= 0.03 && MAX_SLOPE <= 0.035 && MAX_RELIEF_M + SINK_M <= MAX_CONTACT_GAP_M);
  const x = new Vector3(), y = new Vector3(), z = new Vector3();
  for (const s of PROP_SITES) {
    const l = lieOf(m, m.ix, s)!, body = seat(m.world, s)!;
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && body.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(l.float <= MAX_CONTACT_GAP_M && l.buried <= MAX_CONTACT_GAP_M, s.id + ' floats ' + l.float.toFixed(3) + ' m and is buried ' + l.buried.toFixed(3));
    if (PROPS[s.kind].feet) assert.ok(l.tilt <= MAX_SLOPE, s.id + ' leans ' + l.tilt.toFixed(3)); else assert.ok(l.tilt === 0 && l.float <= 0.001, s.id + ' shows light under its base');
  }
});

test('20. the lowest points of the deployed models, set down at their spots, lie within 3 cm of the drawn ground', { skip: noFiles || (map ? false : 'public/data is not there') }, async () => {
  const p = new Vector3();
  let seen = 0;
  for (const { kind, name } of FILES) {
    const low = pointsOf(await readModel(name)).filter((q) => q.y < 0.01);
    assert.ok(low.length >= 4, name);
    for (const s of PROP_SITES) if (s.kind === kind) {
      const matrix = seat(map!.world, s)!;
      seen++;
      for (const q of low) { p.copy(q).applyMatrix4(matrix); const ground = drawnAt(map!, map!.ix, p.x, p.z)!.y; assert.ok(Math.abs(p.y - q.y - ground) <= MAX_CONTACT_GAP_M, s.id + ' is ' + (p.y - ground).toFixed(3) + ' m off the ground'); }
    }
  }
  assert.equal(seen, 40, 'both models at all twenty spots');
});

onMap('21. mutants: a prop on a slope, across or at the edge of a kerb, on a hump or at a wrong height is noticed', (m) => {
  const bad = (s: PropSite, world?: Pick<WorldQuery, 'ground'>): string[] => footing(m, m.ix, s, world);
  // The slope beside 정문, the way up to 본관, the kerb of 안암로 and the hill behind 인촌기념관.
  for (const kind of PROP_KINDS) for (const [x, z] of [[30, 5], [-150, -75], [-10, 52], [-330, -215]] as const) assert.ok(bad({ ...PROP_SITES[0]!, kind, x, z, yaw: 0, lift: 0 }).length > 0, kind + ' at ' + x + ', ' + z);
  // The mirror on the pavement of 북악산로, moved to the kerb before it.
  const kerb = MIRROR_SITES.find((s) => s.lift > 0)!, edge = [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4].map((v) => { const [x, z] = at(kerb, 0, v); return bad({ ...kerb, x, z }); });
  assert.ok(edge.some((q) => q.includes('at a kerb')), 'a kerb goes unnoticed');
  for (const s of PROP_SITES) {
    assert.ok(bad({ ...s, lift: s.lift === 0 ? PAVEMENT_LIFT_M : 0 }).some((q) => q.startsWith('lifted')), s.id + ' at the wrong height');
    const over = (f: (u: number, v: number) => number): Pick<WorldQuery, 'ground'> => ({ ground: (x, z) => { const g = m.world.ground(x, z), dx = x - s.x, dz = z - s.z; return g && { ...g, y: g.y + f(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw), dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) }; } });
    // The seat believes a ground that is not the drawn one: raised, tilted by one in ten, or bent.
    for (const f of [() => 0.05, () => -0.05, (u: number) => 0.1 * u + 0.05, (_u: number, v: number) => 0.2 * v + 0.05]) assert.ok(bad(s, over(f)).length > 0, s.id);
  }
});

onMap('22. props keep 6 m between each other, and two of the same kind are never seen side by side', () => {
  assert.ok(MIN_OWN_CLEARANCE_M >= 6);
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) {
    for (const [x, z] of plan(b, 0.3)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
    if (a.kind === b.kind) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 30, a.id + ' and ' + b.id);
  }
});

// ---- the module

/** Puts the camera at a height of 2 m, this far east of a point. */
const look = (h: Harness, q: { readonly x: number; readonly z: number }, east = 0): void => { h.camera.position.set(q.x + east, 2, q.z); };
/** Draws one picture as the renderer does: every mesh that can be seen is asked, and those that are held back make no draw call. Returns what was drawn. */
function draw(scene: Object3D, held: (o: Mesh) => boolean = () => false): Set<Mesh> {
  const renderer = { info: { render: { drawCalls: 0 } } }, out = new Set<Mesh>(), args = [renderer, null, null, null, null, null] as unknown as Parameters<Mesh['onBeforeRender']>;
  const visit = (o: Object3D): void => {
    if (!o.visible) return;
    if (o instanceof Mesh) { o.onBeforeRender(...args); if (!held(o)) { renderer.info.render.drawCalls++; out.add(o); } o.onAfterRender(...args); }
    for (const c of o.children) visit(c);
  };
  visit(scene);
  return out;
}
/** Which of its two models a spot shows. */
function shown(h: Harness, mod: KuCampusPropsB11Module, s: PropSite): { light: boolean; full: boolean } {
  const out = { light: false, full: false }, lightHull = (h.models[s.kind].scene.getObjectByName('hull') as Mesh).geometry, fullHull = (h.fullModels[s.kind].scene.getObjectByName('hull') as Mesh).geometry;
  const visit = (o: Object3D): void => { if (!o.visible) return; if (o instanceof Mesh) { if (o.geometry === lightHull) out.light = true; if (o.geometry === fullHull) out.full = true; } o.children.forEach(visit); };
  visit(mod.system!.placements().get(s.id)!);
  return out;
}
const LIGHT = { light: true, full: false }, FULL = { light: false, full: true }, BOTH = { light: true, full: true };

test('23. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuCampusPropsB11Module;
  assert.equal(mod.name, 'ku_campus_props_b11');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.quaternion.toArray(), roots[0]!.scale.toArray(), roots[0]!.matrixAutoUpdate], [[0, 0, 0], [0, 0, 0, 1], [1, 1, 1], false]);
  // The parent names this group in src/render/detail_warmup.ts. Once it does, name and place must fit.
  if (text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) assert.ok(isDeferredDetailRoot(roots[0]!));
  assert.equal(roots[0]!.children.length, 0, 'nothing stands in for a model on its way');
  assert.deepEqual([mod.system!.stats().light, mod.system!.stats().full], [all('loading'), all('idle')]);
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20);
  mod.dispose();
});

test('24. without the files nothing is asked for, drawn or thrown', async () => {
  const h = harness('missing'), mod = await started(h);
  look(h, PROP_SITES[0]!);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  await mod.system!.settled();
  assert.deepEqual([h.loads, h.fulls], [[], []]);
  assert.deepEqual(mod.system!.stats(), { placed: 0, visible: 0, detailed: 0, light: all('absent'), full: all('absent'), pointLightCount: 0, colliderCount: 0, disposed: false });
  let meshes = 0;
  h.scene.traverse((o) => { if (o instanceof Mesh) meshes++; });
  assert.equal(meshes, 0, 'no stand-in shapes');
  mod.dispose();
  assert.deepEqual(h.releases, []);
  // Tests of other modules start the game without an asset port.
  const bare = new CampusPropsB11System({ scene: new Scene(), world: anyWorld });
  await bare.load(); bare.update(); bare.dispose();
});

test('25. a light file that fails or holds no mesh leaves its spots empty, the other models stand, and no rejection escapes', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const kind of PROP_KINDS) for (const bad of ['broken', 'empty', 'missing'] as const) {
    const h = harness({ [kind]: bad }), mod = await started(h), others = PROP_SITES.filter((s) => s.kind !== kind);
    assert.deepEqual(mod.system!.stats().light, { ...all('ready'), [kind]: 'absent' });
    assert.deepEqual([...mod.system!.placements().keys()].sort(), others.map((s) => s.id).sort());
    for (const s of PROP_SITES) if (s.kind === kind) { look(h, s); mod.frame!.stream!(FRAME); }
    await mod.system!.settled();
    assert.ok(!h.fulls.includes(PROPS[kind].asset), kind + ' has no spots, so nobody needs its full model');
    const before = [...h.releases];
    assert.deepEqual(before, bad === 'empty' ? [PROPS[kind].asset] : []);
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

test('26. each file is loaded once, the full one only when the camera comes near, and clones share geometry and material', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  h.camera.position.set(4000, 2, 4000);
  mod.frame!.stream!(FRAME);
  await sys.load();
  assert.deepEqual([[...h.loads].sort(), h.fulls], [[...ASSETS].sort(), []]);
  for (const [i, list] of LISTS.entries()) {
    for (const s of list) { look(h, s, 20); for (let k = 0; k < 3; k++) mod.frame!.stream!(FRAME); await sys.settled(); }
    assert.deepEqual([...new Set(h.fulls)].sort(), [...new Set(h.fulls)].length === h.fulls.length ? [...h.fulls].sort() : [], 'a full model is loaded twice');
    assert.ok(h.fulls.includes(PROPS[PROP_KINDS[i]!].asset));
  }
  assert.deepEqual([[...h.loads].sort(), [...h.fulls].sort()], [[...ASSETS].sort(), [...ASSETS].sort()]);
  const placed = sys.placements();
  assert.deepEqual([...placed.keys()].sort(), PROP_SITES.map((s) => s.id).sort());
  for (const list of LISTS) for (const models of [h.models, h.fullModels]) {
    const { scene } = models[list[0]!.kind], source = scene.getObjectByName('hull') as Mesh, found = new Set<Mesh>();
    for (const s of list) placed.get(s.id)!.traverse((o) => { if (o instanceof Mesh && o.name === 'hull' && o.geometry === source.geometry) { assert.equal(o.material, source.material); assert.notEqual(o, source); found.add(o); } });
    assert.equal(found.size, 5);
    assert.equal(scene.parent, null, 'the loaded model itself stays out of the scene');
  }
  mod.dispose();
});

test('27. near the camera a prop changes to its full model, and the light one stays until the full one is really on the picture', async () => {
  assert.ok(FULL_DISTANCE_M < LIGHT_DISTANCE_M && LIGHT_DISTANCE_M < CULL_DISTANCE_M);
  for (const s of PROP_SITES) {
    const h = harness(), mod = await started(h), sys = mod.system!, frame = (): void => { mod.frame!.stream!(FRAME); };
    look(h, s, FULL_DISTANCE_M + 0.1); frame(); await sys.settled(); draw(h.scene); frame();
    assert.deepEqual([shown(h, mod, s), h.fulls.includes(PROPS[s.kind].asset)], [LIGHT, false], s.id + ' farther away');
    look(h, s, FULL_DISTANCE_M - 0.1); frame();
    assert.deepEqual(shown(h, mod, s), LIGHT, s.id + ' while the file is on its way');
    await sys.settled(); frame();
    assert.deepEqual(shown(h, mod, s), BOTH, s.id + ' before the first picture');
    // The renderer holds both meshes of the full model back, then lets one through, then the other.
    const full = [...h.fullModels[s.kind].scene.children[0]!.children].filter((o): o is Mesh => o instanceof Mesh).map((o) => o.geometry);
    assert.equal(full.length, 2);
    draw(h.scene, (o) => full.includes(o.geometry)); frame();
    assert.deepEqual(shown(h, mod, s), BOTH, s.id + ' while its shaders are compiled');
    for (let k = 0; k < 2; k++) { draw(h.scene, (o) => o.geometry === full[1]); frame(); }
    assert.deepEqual(shown(h, mod, s), BOTH, s.id + ' with a part missing');
    draw(h.scene); frame();
    assert.deepEqual(shown(h, mod, s), FULL, s.id);
    assert.ok(sys.stats().detailed >= 1);
    // Between the two distances nothing changes in either direction.
    look(h, s, LIGHT_DISTANCE_M - 0.1); frame();
    assert.deepEqual(shown(h, mod, s), FULL, s.id + ' on the way out');
    look(h, s, LIGHT_DISTANCE_M + 0.1); frame();
    assert.deepEqual(shown(h, mod, s), LIGHT, s.id + ' beyond');
    look(h, s, FULL_DISTANCE_M + 0.1); frame();
    assert.deepEqual(shown(h, mod, s), LIGHT, s.id + ' on the way back');
    look(h, s, 5); frame();
    assert.deepEqual(shown(h, mod, s), FULL, s.id + ' has been drawn before, so it changes at once');
    mod.dispose();
  }
});

test('28. if the full model is missing, broken, empty or not in the manifest, the light one stays at every distance and nothing is asked for twice', async () => {
  for (const [full, asks] of [['broken', 1], ['empty', 1], ['single', 0]] as const) {
    const h = harness('ok', false, anyWorld, full), mod = await started(h), s = BENCH_SITES[1]!;
    for (let i = 0; i < 5; i++) { look(h, s, 3); mod.frame!.stream!(FRAME); await mod.system!.settled(); draw(h.scene); }
    assert.equal(h.fulls.filter((id) => id === PROPS[s.kind].asset).length, asks, full);
    assert.deepEqual([mod.system!.stats().light, mod.system!.stats().full.granite_bench, shown(h, mod, s)], [all('ready'), 'absent', LIGHT], full);
    mod.dispose();
    assert.deepEqual([...h.releases].sort(), [...ASSETS].sort(), full);
  }
});

test('29. the detail warmup of the game gets each file ready with one rehearsal, and no prop is missing from any picture while it changes its model', async () => {
  const h = harness();
  // The real files are one mesh each, so the mark on the front of the mock goes.
  for (const k of PROP_KINDS) for (const m of [h.models, h.fullModels]) m[k].scene.getObjectByName('front')!.removeFromParent();
  h.camera.position.set(Number.NaN, 20, 20);
  const mod = await started(h), sys = mod.system!, root = h.scene.children.find((c) => c.name === MODULE_NAME)!;
  // Until the parent has added the name, the group borrows one that the warmup knows.
  if (!isDeferredDetailRoot(root)) root.name = 'ku_signature_props';
  let rehearsals = 0;
  const held = new Set<Object3D>();
  // Shaders take twelve frames, and the renderer leaves the mesh out meanwhile.
  const warmup = new DetailWarmup((meshes) => { rehearsals += meshes.length; for (const m of meshes) held.add(m); let left = 12; return { ready: () => --left <= 0, end() { for (const m of meshes) held.delete(m); } }; });
  const picture = (): Set<Mesh> => { mod.frame!.stream!(FRAME); warmup.before(h.scene, { hidden: false, spentMs: 1, budgetMs: 3.5, busy: false }); const out = draw(h.scene, (o) => held.has(o)); warmup.after(); return out; };
  for (let i = 0; i < 400; i++) picture();
  assert.deepEqual([rehearsals, warmup.pending], [4, 0]);
  for (const s of PROP_SITES) {
    const own = new Set<Object3D>();
    look(h, s, 60);
    picture();
    look(h, s, 6);
    for (let i = 0; i < 120; i++) {
      if (i === 5) await sys.settled();
      const drawn = picture();
      sys.placements().get(s.id)!.traverse((o) => { if (o instanceof Mesh) own.add(o); });
      assert.ok([...own].some((o) => drawn.has(o as Mesh)), s.id + ' is missing from picture ' + i);
    }
    assert.deepEqual(shown(h, mod, s), FULL, s.id);
  }
  assert.deepEqual([rehearsals, warmup.pending], [8, 0]);
  mod.dispose();
});

test('30. both models stand at their spots at full size with the front ahead, and nothing moves any more', async () => {
  const h = harness(), mod = await started(h), p = new Vector3();
  for (const [s] of LISTS) { look(h, s!); mod.frame!.stream!(FRAME); }
  await mod.system!.settled();
  h.scene.updateMatrixWorld(true);
  for (const s of PROP_SITES) {
    const o = mod.system!.placements().get(s.id)!, spec = PROPS[s.kind], want = seat(anyWorld, s)!, back = o.matrixWorld.clone().invert();
    assert.ok(o.matrixWorld.elements.every((v, i) => Math.abs(v - want.elements[i]!) < 1e-9), s.id);
    assert.equal(o.children.length, 2, s.id);
    for (const model of o.children) {
      const box = new Box3();
      model.traverse((q) => {
        assert.equal(q.matrixAutoUpdate, false, s.id);
        if (!(q instanceof Mesh)) return;
        const points = (q.geometry as BufferGeometry).getAttribute('position');
        for (let i = 0; i < points.count; i++) box.expandByPoint(p.fromBufferAttribute(points, i).applyMatrix4(q.matrixWorld).applyMatrix4(back));
      });
      const size = box.getSize(new Vector3());
      assert.ok(Math.abs(box.min.y) < 1e-6 && Math.abs(size.x - spec.width) < 1e-6 && Math.abs(size.y - spec.height) < 1e-6 && Math.abs(size.z - spec.depth) < 1e-6, s.id + ' has another size');
      p.setFromMatrixPosition(model.getObjectByName('front')!.matrixWorld);
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      assert.ok(((p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw)) / d > 0.99, s.id + ' turns its front away');
    }
  }
  mod.dispose();
});

test('31. no shadow is cast, shadows are received, no lamp is left, and physics, keys and HUD are never touched', async () => {
  const h = harness(), used: string[] = [], spy = (name: string): unknown => new Proxy({}, { get: (_t, key) => { used.push(name + '.' + String(key)); return undefined; } });
  const mod = createKuCampusPropsB11({ ...h.services, input: spy('input'), hud: spy('hud'), events: spy('events'), save: spy('save') } as unknown as Services);
  await mod.init();
  await mod.system!.load();
  for (const [s] of LISTS) { look(h, s!); mod.frame!.stream!(FRAME); }
  await mod.system!.settled();
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
  });
  assert.equal(meshes, 20 * 2 * 2);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose();
  assert.deepEqual([h.physicsCalls, used], [[], []]);
});

test('32. a prop is drawn within 130 m on the ground plane, at any height, also right after its file came in and after reset()', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness(), start = { x: -60, z: 80 };
  h.camera.position.set(start.x, 900, start.z);
  const mod = await started(h), sys = mod.system!, seen = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  const within = (): string[] => PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 130).map((q) => q.id).sort();
  assert.ok(seen().length >= 2 && seen().length < 20);
  assert.deepEqual(seen(), within(), 'before the first frame');
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    if (on) mod.frame!.stream!(FRAME); else mod.reset!(1);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(seen(), within());
  }
  h.camera.position.set(start.x, 900, start.z);
  mod.frame!.stream!(FRAME);
  const before = seen();
  for (const bad of [Number.NaN, Infinity]) for (const axis of ['x', 'z'] as const) { h.camera.position.set(start.x, 900, start.z); h.camera.position[axis] = bad; mod.frame!.stream!(FRAME); assert.deepEqual(seen(), before, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('33. a frame allocates nothing', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  const body = /\n  update\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_campus_props_b11/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|[=(,:?]\s*[{[]|for \(const/, 'the optimiser hides small objects from the measurement below, so none may be written down either');
  look(h, BENCH_SITES[0]!, 5);
  stream!(FRAME); await mod.system!.settled(); stream!(FRAME); draw(h.scene); stream!(FRAME);
  assert.ok(mod.system!.stats().detailed >= 1, 'measured with a full model in view');
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) stream!(FRAME); return process.memoryUsage().heapUsed - from; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(run(200_000), run(200_000), run(200_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
  mod.dispose();
});

test('34. dispose() releases each id once, frees every shared resource of both models once and may be repeated', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  for (const [s] of LISTS) { look(h, s!); mod.frame!.stream!(FRAME); }
  await sys.settled();
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  for (const k of PROP_KINDS) for (const m of [h.models, h.fullModels]) assert.deepEqual(m[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().placed === 0);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.update();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20, 'the module can start again');
  mod.dispose();
});

test('35. a file that arrives after dispose() is freed, released once and never shown, also when the module has started again', async () => {
  const h = harness('ok', true), mod = createKuCampusPropsB11(h.services);
  await mod.init();
  const old = mod.system!, pending = old.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.deepEqual([old.stats().placed, h.scene.children.length], [0, 0]);
  // The same for a full model that is still on its way.
  const n = harness(), near = await started(n), sys = near.system!, s = SUNDIAL_SITES[0]!;
  look(n, s); near.frame!.stream!(FRAME);
  assert.equal(sys.stats().full.sundial, 'loading');
  const waitingFull = sys.settled();
  near.dispose();
  await waitingFull;
  await new Promise((r) => { setTimeout(r, 5); });
  assert.deepEqual([n.fullModels.sundial.shared.map((c) => c.dispose), n.releases.length, n.scene.children.length], [[1, 1, 1, 1, 1], 4, 0]);
  const late = harness('ok', true), again = createKuCampusPropsB11(late.services);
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

test('36. missing ground and broken numbers leave a spot out, and a slope never lets a base or a foot float', async () => {
  const flat = (y: number | null): WorldQuery => ({ ...slope, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    for (const s of PROP_SITES) assert.equal(seat(flat(y), s), null);
    const mod = await started(harness('ok', false, flat(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const [s] of LISTS) for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(slope, { ...s!, ...bad }), null);
  const p = new Vector3();
  for (const s of [...SUNDIAL_SITES, ...MIRROR_SITES]) assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...s, lift: 0.13 })!).y - (12.13 - SINK_M)) < 1e-9, s.id);
  for (const s of [...CAPSULE_SITES, ...BENCH_SITES]) assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...s, lift: 0 })!).y - 12) < 1e-9, s.id);
  for (const s of PROP_SITES) {
    const m = seat(slope, s)!, { base: b, feet: c } = PROPS[s.kind];
    for (const [u, v] of c ? [[c.halfTrack, c.front], [-c.halfTrack, c.front], [c.halfTrack, c.back], [-c.halfTrack, c.back]] as const : [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1], [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]] as const) {
      p.set(u, 0, v).applyMatrix4(m);
      const gap = p.y - slope.ground(p.x, p.z)!.y - s.lift;
      assert.ok(c ? Math.abs(gap) < 1e-3 : gap <= 0 && gap > -MAX_CONTACT_GAP_M, s.id + ' has a point ' + gap.toFixed(4) + ' m off the slope');
    }
  }
});

test('37. the wiring adds one import and one entry right behind kuCampusPropsB6 and the group to both lists of the detail warmup, and nothing else', () => {
  const rel = 'patches/w30_ku_campus_props_b11_wiring.patch', line = "import { createModule as kuCampusPropsB11 } from '../places/ku_campus_props_b11/module.ts';", group = "  ['ku_campus_props_b11', always],", patch = text(rel);
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map((q) => [q[1], q[2]]), [['src/app/modules.ts', 'src/app/modules.ts'], ['src/render/detail_warmup.ts', 'src/render/detail_warmup.ts']]);
  const lines = patch.split('\n'), plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [4, 2]);
  assert.deepEqual([plus[0], plus[2]], [line, group]);
  assert.deepEqual([plus[1], plus[3]], [minus[0]!.replace(' kuCampusPropsB6, ui,', ' kuCampusPropsB6, kuCampusPropsB11, ui,'), minus[1]!.replace(/,$/, ", 'ku_campus_props_b11',")]);
  assert.notEqual(plus[1], minus[0]);
  const wired = (modules: string, warmup: string): void => {
    assert.equal(modules.split(line).length, 2);
    assert.match(modules, / kuCampusPropsB6, kuCampusPropsB11, (?:\w+, )*ui,/);
    assert.equal(modules.split('kuCampusPropsB11').length, 3);
    assert.equal(warmup.split(group).length, 2);
    const together = /REVEALED_TOGETHER: ReadonlySet<string> = new Set\(\[([\s\S]*?)\]\);/.exec(warmup)![1]!;
    assert.equal(together.split("'ku_campus_props_b11'").length, 2);
    assert.equal(warmup.split("'ku_campus_props_b11'").length, 3);
  };
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts');
  if (modules.includes('kuCampusPropsB11')) { wired(modules, warmup); return; }
  // Not wired yet: the patch must fit the files of this checkout. It is tried on copies, so nothing here changes.
  const dir = mkdtempSync(join(tmpdir(), 'ku_campus_props_b11-'));
  try {
    for (const [name, body] of [['src/app/modules.ts', modules], ['src/render/detail_warmup.ts', warmup]] as const) { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), body); }
    writeFileSync(join(dir, 'wiring.patch'), patch);
    execFileSync('git', ['apply', 'wiring.patch'], { cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    wired(readFileSync(join(dir, 'src/app/modules.ts'), 'utf8'), readFileSync(join(dir, 'src/render/detail_warmup.ts'), 'utf8'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
