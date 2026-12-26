/**
 * GameModule ku_campus_props_b5 against the real map, the ground that the city generator really draws, the walking lines and lanes of nav.bin, the
 * modules around it and mock models. The checks of the map need public/data/world.json and nav.bin, those of the models the files under
 * public/assets. Both are skipped where the files are not there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { PerformanceObserver } from 'node:perf_hooks';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Box3, BoxGeometry, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Raycaster, Scene, Texture, Vector3 } from 'three/webgpu';
import type { Material, Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildChunk, withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { createModule as anamDriftZones } from '../../src/gameplay/anam_drift_zones/module.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { createModule as anamTaxiDispatch } from '../../src/gameplay/anam_taxi_dispatch/module.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { createModule as campusLostAndFound } from '../../src/gameplay/campus_lost_and_found/module.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { createModule as campusHiddenTigers } from '../../src/gameplay/campus_hidden_tigers/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { STOPS as SHUTTLE_STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { createModule as campusRunningClub } from '../../src/gameplay/campus_running_club/module.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createModule as anamAlleyCraft } from '../../src/places/anam_alley_craft/module.ts';
import { ALLEY_SITES, EXTENTS as ALLEY_EXTENTS } from '../../src/places/anam_alley_craft/sites.ts';
import { createModule as anamBusShelters } from '../../src/places/anam_bus_shelters/module.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { createModule as anamCafePatios } from '../../src/places/anam_cafe_patios/module.ts';
import { HALF_D_M as PATIO_D, HALF_W_M as PATIO_W, PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { createModule as anamNightLanterns } from '../../src/places/anam_night_lanterns/module.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import { createModule as anamRooftopSigns } from '../../src/places/anam_rooftop_signs/module.ts';
import { createModule as anamSmartCrosswalks } from '../../src/places/anam_smart_crosswalks/module.ts';
import { CROSSWALK_SITES } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { createModule as anamStreetBanners } from '../../src/places/anam_street_banners/module.ts';
import { BANNER_SITES } from '../../src/places/anam_street_banners/sites.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { createModule as anamStreetMurals } from '../../src/places/anam_street_murals/module.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { createModule as anamSubwayCraft } from '../../src/places/anam_subway_craft/module.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { createModule as anamV4PropsB2 } from '../../src/places/anam_v4_props_b2/module.ts';
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
import { createModule as campusArtSculptures } from '../../src/places/campus_art_sculptures/module.ts';
import { createModule as campusAutumnCarpet } from '../../src/places/campus_autumn_carpet/module.ts';
import { CARPET_SITES, PATCH_RADIUS_M } from '../../src/places/campus_autumn_carpet/sites.ts';
import { createModule as campusBikeStations } from '../../src/places/campus_bike_stations/module.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { createModule as campusBusking } from '../../src/places/campus_busking/module.ts';
import { BUSKING_SITES, HALF_D_M as STAGE_D, HALF_W_M as STAGE_W } from '../../src/places/campus_busking/sites.ts';
import { createModule as campusCatShelters } from '../../src/places/campus_cat_shelters/module.ts';
import { HALF_D_M as CAT_D, HALF_W_M as CAT_W, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { createModule as campusClocks } from '../../src/places/campus_clocks/module.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { createModule as campusClubFair } from '../../src/places/campus_club_fair/module.ts';
import { BOOTH_SITES as FAIR_SITES, HALF_D_M as FAIR_D, HALF_W_M as FAIR_W } from '../../src/places/campus_club_fair/sites.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { createModule as campusHistoryWalk } from '../../src/places/campus_history_walk/module.ts';
import { HALF_D_M as PANEL_D, HALF_W_M as PANEL_W, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { FOOTPRINTS as SPORT_FOOTPRINTS, PROP_SITES as SPORT_SITES } from '../../src/places/campus_sports_craft/index.ts';
import { createModule as campusPosterPillars } from '../../src/places/campus_poster_pillars/module.ts';
import { createModule as campusSportsCraft } from '../../src/places/campus_sports_craft/module.ts';
import { createModule as campusPhotoFrames } from '../../src/places/campus_photo_frames/module.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { createModule as campusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { createModule as kuCeremonialFlags } from '../../src/places/ku_ceremonial_flags/module.ts';
import { createModule as kuCollegeMonoliths } from '../../src/places/ku_college_monoliths/module.ts';
import { createModule as kuHeroProps } from '../../src/places/ku_hero_props/module.ts';
import { PROP_SITES as HERO_PROP_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import {
  BACK_GAP_M, CampusPropsSystem, createKuCampusPropsB5, createModule, CULL_DISTANCE_M, KIOSK_SITES, LOCKER_SITES, MAX_GAP_M, MAX_RELIEF_M, MAX_SLOPE, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M,
  MIN_MODULE_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M,
  MODULE_NAME, PLANTER_SITES, pointOf, PROP_KINDS, PROP_SITES, PROPS, seat, VENDING_SITES,
} from '../../src/places/ku_campus_props_b5/index.ts';
import type { KuCampusPropsB5Module, PropKind, PropSite, PropZone } from '../../src/places/ku_campus_props_b5/index.ts';
import { createModule as kuPlazaPropsB4 } from '../../src/places/ku_plaza_props_b4/module.ts';
import { PROP_SITES as B4_SITES, PROPS as B4_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { createModule as kuSignatureProps } from '../../src/places/ku_signature_props/module.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as nightCampus } from '../../src/places/night_campus/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { loadFonts, shopFiles } from '../city/helpers.ts';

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
/** Without the survey both cities are looked at: the generated one with the raised pavement of 참살이길 and the one without it. */
const CITIES: readonly (readonly ShopFile[])[] = surveyed.length > 0 ? [surveyed, [STREET]] : [[STREET], []];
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
const near = (x: number, z: number, reach: number): readonly PropSite[] => PROP_SITES.filter((s) => Math.abs(s.x - x) < reach && Math.abs(s.z - z) < reach);
/** Points of a box on the ground that belongs to something else. */
function eachOnBox(q: { x: number; z: number; yaw: number }, halfW: number, halfD: number, f: (x: number, z: number) => void): void {
  const nu = Math.ceil(halfW / 0.1), nv = Math.ceil(halfD / 0.1);
  for (let i = -nu; i <= nu; i++) for (let k = -nv; k <= nv; k++) { const [x, z] = at(q, (halfW * i) / nu, (halfD * k) / nv); f(x, z); }
}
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
/** Has a wall behind it. */
const isBacked = (s: Pick<PropSite, 'kind'>): boolean => s.kind === 'vending_machine' || s.kind === 'parcel_locker';
const isLevel = (s: PropSite): boolean => PROPS[s.kind].footing === 'plane';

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

/** Everything on the map that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(m: RealMap, s: PropSite): string[] {
  const out: string[] = [], body = plan(s), { file, world } = m;
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null))) out.push('inside a building');
  // The cities also know the buildings of the shop survey, where that is there.
  const rings: Ring[] = [...m.cities.flatMap((c) => c.footprints.in(s.x - 6, s.z - 6, s.x + 6, s.z + 6).map((f) => f.ring)), ...file.buildings.filter((b) => closeTo(s, b.ring)).map((b) => b.ring)];
  const wall = Math.min(Infinity, ...rings.flatMap((r) => body.map(([x, z]) => ringDistance(x, z, r))));
  // The models of the landmarks reach farther than the outlines on the map, so tests 06 and 07 look at the walls behind the vending machines and the lockers.
  if (wall < (isBacked(s) ? BACK_GAP_M[0] : MIN_WALL_CLEARANCE_M)) out.push('at a wall');
  const drive = [...nearWays(s, m.drive, 8), ...nearWays(s, m.lanes, 8)];
  if (body.some(([x, z]) => edgeOf(drive, x, z) < MIN_ROAD_CLEARANCE_M || m.cities.some((c) => c.roadEdge(x, z) < MIN_ROAD_CLEARANCE_M))) out.push('on the carriageway');
  if (nearWays(s, m.walks, 8).some((q) => toLine(s, q.a, q.b) < MIN_PASSAGE_M / 2)) out.push('on a walking line');
  const crossings = nearWays(s, m.crossings, 8), stairs = nearWays(s, m.stairs, 8);
  if (body.some(([x, z]) => edgeOf(crossings, x, z) < MIN_CROSSING_CLEARANCE_M)) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (m.wet.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (body.some(([x, z]) => edgeOf(stairs, x, z) < MIN_STAIR_CLEARANCE_M || m.cities.some((c) => onSteps(c, x, z, MIN_STAIR_CLEARANCE_M)) || ['stairs', 'water', 'indoor', 'ice'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('on stairs');
  if (body.some(([x, z]) => m.cities.some((c) => beforeDoor(c, x, z, 0.5)))) out.push('before a door');
  if (file.areas.some((a) => TAKEN.has(a.kind) && closeTo(s, a.ring) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch, a building site or in a parking bay');
  return out;
}
const TAKEN: ReadonlySet<string> = new Set(['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground']);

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
async function started(h: Harness): Promise<KuCampusPropsB5Module> {
  const mod = createKuCampusPropsB5(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ASSETS = PROP_KINDS.map((k) => PROPS[k].asset);
const all = (state: string): Record<string, string> => Object.fromEntries(PROP_KINDS.map((k) => [k, state]));

// ---- the catalogue

test('01. the catalogue holds five vending machines, five parcel lockers, five kiosks and eight planters with finite numbers and names of their own', () => {
  assert.deepEqual([VENDING_SITES.length, LOCKER_SITES.length, KIOSK_SITES.length, PLANTER_SITES.length, PROP_SITES.length], [5, 5, 5, 8, 23]);
  assert.equal(new Set(PROP_SITES.map((s) => s.id)).size, 23);
  assert.equal(new Set(PROP_SITES.map((s) => s.label)).size, 23);
  for (const s of PROP_SITES) assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite), s.id);
  assert.deepEqual(ASSETS, ['props.ku_crimson_vending_machine', 'props.ku_parcel_locker_kiosk', 'props.ku_campus_notice_kiosk', 'props.ku_street_flower_planter']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[0.988, 1.85, 0.845], [1.95, 1.95, 0.576], [1.677, 2.15, 0.864], [1.4, 0.99, 0.792]]);
  const p = new Vector3();
  for (const s of PROP_SITES) { p.set(0.7, 0, -1.3).applyMatrix4(new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z)); for (const [x, z] of [pointOf(s, 0.7, -1.3), at(s, 0.7, -1.3)]) assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, s.id); }
});

// ---- the files of the deployed game, where they are there

const asset = (rel: string): URL => new URL('public/assets/' + rel, ROOT);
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
test('02. the deployed models have the sizes of the catalogue, stand on y = 0 and are centred', { skip: noFiles }, async () => {
  const manifest = JSON.parse(readFileSync(asset('props/manifest.json'), 'utf8')) as { id: string; url: string; lods?: { url: string }[] }[];
  for (const k of PROP_KINDS) {
    const entry = manifest.find((e) => e.id === PROPS[k].asset);
    assert.ok(entry, PROPS[k].asset + ' is not in the manifest');
    for (const url of [entry.url, ...(entry.lods ?? []).map((l) => l.url)]) {
      const { min, max } = new Box3().setFromObject(await readModel(url.replace(/^assets\//, '')), true), { width, height, depth } = PROPS[k];
      assert.ok(Math.abs(min.y) < 0.001 && Math.abs(max.x + min.x) < 0.002 && Math.abs(max.z + min.z) < 0.002, url + ' is not centred on the ground');
      for (const [got, want] of [[max.x - min.x, width], [max.y, height], [max.z - min.z, depth]] as const) assert.ok(Math.abs(got - want) < 0.001, url + ' measures ' + got.toFixed(4) + ', the catalogue says ' + want);
    }
  }
});

// ---- the spots on the map

onMap('03. every prop stands near the place it is named after', ({ file }) => {
  const house = (...names: string[]): Ring[] => file.buildings.filter((b) => names.includes(b.name ?? '')).map((b) => b.ring), area = (id: string): Ring[] => file.areas.filter((a) => a.id === id).map((a) => a.ring);
  const exits = (station: string): Ring[] => EXIT_SITES.filter((e) => e.station === station).map((e) => [[e.stairs.x, e.stairs.z]]);
  const near100 = (x: number, z: number): Ring[] => [[[x, z]]];
  const anchors: Readonly<Record<PropZone, readonly [Ring[], number]>> = {
    science_library: [house('과학도서관'), 1], student_union: [house('한투스퀘어', '4.18기념관'), 12], dormitory: [house('안암학사 고시동'), 1], science_campus: [house('자연계 생활관'), 1], education_hall: [house('사범대학본관'), 1],
    tiger_plaza: [house('타이거플라자'), 25], beophu: [near100(98, -540), 60], chamsari: [near100(-395, 488), 60], engineering: [house('공학관'), 1], central_plaza: [[file.holes.find((h) => h.id === 'central_plaza')!.ring], 23],
    minju_plaza: [house('4.18기념관', 'SK미래관'), 30], hana_square: [file.areas.filter((a) => a.name === 'Hana Square 광장').map((a) => a.ring), 30], main_gate: [house('고려대학교 정문'), 42], science_plaza: [near100(-613, 526), 30],
    korea_univ_station: [exits('korea_univ'), 45], business_plaza: [file.areas.filter((a) => a.name === '경영대학 광장').map((a) => a.ring), 25],
  };
  for (const s of PROP_SITES) {
    const [rings, reach] = anchors[s.zone];
    assert.ok(rings.length > 0, 'the map lost ' + s.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(s.x, s.z, r) : Math.hypot(r[0]![0]! - s.x, r[0]![1]! - s.z))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('04. no footprint touches a building, a carriageway, a walking line, a crossing, an opening, water, stairs, a doorway, a pitch or a building site', (m) => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && MIN_PASSAGE_M >= 1.8 && MIN_ROAD_CLEARANCE_M >= 0.35 && BACK_GAP_M[0] >= 0.1 && BACK_GAP_M[1] <= 0.3);
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.stairs.length > 50 && m.walks.length > 1000 && m.lanes.length > 1000);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
  for (const p of m.world.points) if (p.kind === 'crossing') for (const s of PROP_SITES) assert.ok(toBody(s, p.position.x, p.position.z) >= 3, s.id + ' hides a crossing');
});

onMap('05. the checks notice a bad spot', (m) => {
  const put = (x: number, z: number, yaw = 0, kind: PropKind = 'notice_kiosk'): string[] => problems(m, { ...PROP_SITES[0]!, kind, x, z, yaw });
  assert.ok(put(...middleOf(m.file.buildings.find((b) => b.id === '183068872')!.ring)).includes('inside a building'));
  assert.ok(put(...m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]!).includes('at an opening'));
  assert.ok(put(...m.wet[0]!.ring[0]!).includes('at water'));
  assert.ok(put(...m.crossings[0]!.a).includes('on a crossing'));
  assert.ok(put(...m.drive[0]!.a).includes('on the carriageway'));
  assert.ok(put(...m.walks[0]!.a).includes('on a walking line'));
  assert.ok(put(...m.stairs[0]!.a).includes('on stairs'));
  assert.ok(put(...middleOf(m.file.areas.find((a) => a.kind === 'construction')!.ring)).includes('on a pitch, a building site or in a parking bay'));
  const machine = VENDING_SITES[1]!;
  assert.deepEqual(put(machine.x, machine.z, machine.yaw, 'vending_machine'), []);
  assert.ok(put(...at(machine, 0, -0.3), machine.yaw, 'vending_machine').includes('at a wall'), 'too close to its wall');
  assert.ok(put(machine.x, machine.z, machine.yaw, 'notice_kiosk').includes('at a wall'), 'a kiosk needs more room');
});

/**
 * What stands behind the vending machines and the lockers: the lane of a landmark whose deployed model was measured, or null for a house of the
 * city generator, and the outer face of the wall at the height of the props.
 */
const WALLS: Readonly<Record<string, readonly [landmark: string | null, a: P2, b: P2]>> = {
  vending_machine_01: ['science_library', [-705.317, 444.887], [-704.787, 445.768]],
  vending_machine_02: ['memorial_418', [-125.255, 150.132], [-124.46, 150.784]],
  vending_machine_03: [null, [-514.213, -426.536], [-514.841, -425.723]],
  vending_machine_04: [null, [-615.694, 413.429], [-616.054, 414.392]],
  vending_machine_05: [null, [53.703, -312.233], [54.386, -313.002]],
  parcel_locker_01: ['memorial_418', [-125.442, 167.831], [-123.904, 169.093]],
  parcel_locker_02: [null, [-322.929, 39.062], [-323.027, 37.075]],
  parcel_locker_03: [null, [99.456, -539.786], [97.539, -539.252]],
  parcel_locker_04: [null, [-389.825, 493.6], [-391.815, 493.6]],
  parcel_locker_05: [null, [-744.874, 495.672], [-745.868, 493.948]],
};
test('06. each vending machine and each locker turns its back to its wall, along its whole width', () => {
  assert.deepEqual(Object.keys(WALLS), PROP_SITES.filter(isBacked).map((s) => s.id));
  for (const s of PROP_SITES) if (isBacked(s)) for (let i = 0; i <= 8; i++) {
    const { width: w, depth: d } = PROPS[s.kind], u = w * (i / 8 - 0.5), [, a, b] = WALLS[s.id]!, gap = segmentDistance(...at(s, u, -d / 2), a, b);
    assert.ok(gap >= BACK_GAP_M[0] && gap <= BACK_GAP_M[1], s.id + ' has its back ' + gap.toFixed(3) + ' m from its wall');
    // The wall is behind it, not before it.
    assert.ok(segmentDistance(...at(s, u, d / 2), a, b) > gap + d * 0.9, s.id + ' looks at its wall');
  }
});

/** One mesh of the houses and the ground that the city generator draws around a spot, without the lawns and the carriageway. */
const drawnHouses = new Map<string, Mesh>();
let fonts: ReturnType<typeof loadFonts> | null = null;
function housesAt(ix: CityIndex, x: number, z: number): Mesh[] {
  const out: Mesh[] = [];
  // A house belongs as a whole to one chunk, which may be the next one.
  const keys = new Set([...[-3, 3].flatMap((a) => [-3, 3].map((b) => chunkOf(x + a, z + b))), ...ix.footprints.in(x - 6, z - 6, x + 6, z + 6).map((f) => f.info.chunk)]);
  for (const key of keys) for (const layer of ['base', 'detail'] as const) {
    const id = key + layer;
    if (!drawnHouses.has(id)) {
      fonts ??= loadFonts();
      const [cx, cz] = key.split('_').map(Number) as [number, number], { geo } = buildChunk(ix, cx, cz, 0, fonts, layer), [ox, oy, oz] = geo.origin, points: number[] = [];
      for (const p of geo.parts) if (!['grass', 'asphalt', 'asphaltMarked'].includes(p.material)) for (const i of p.index) points.push(p.position[i * 3]! + ox, p.position[i * 3 + 1]! + oy, p.position[i * 3 + 2]! + oz);
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(points, 3));
      drawnHouses.set(id, new Mesh(g, new MeshStandardMaterial({ side: DoubleSide })));
    }
    out.push(drawnHouses.get(id)!);
  }
  return out;
}
/** Least distance from the body of a prop to the triangles of a model, between a hand above the ground and the top. */
function toModel(s: PropSite, y: number, o: Object3D, low: number, reach: number): number {
  const v = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), top = PROPS[s.kind].height;
  let least = reach;
  o.traverse((q) => {
    if (!(q instanceof Mesh)) return;
    const g = q.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index;
    for (let i = 0; i < (q instanceof InstancedMesh ? q.count : 1); i++) {
      if (q instanceof InstancedMesh) { q.getMatrixAt(i, m); m.premultiply(q.matrixWorld); } else m.copy(q.matrixWorld);
      for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
        v.forEach((c, j) => c.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
        const [a, b, c] = v, r = reach + 1.3;
        if (Math.min(a.x, b.x, c.x) > s.x + r || Math.max(a.x, b.x, c.x) < s.x - r || Math.min(a.z, b.z, c.z) > s.z + r || Math.max(a.z, b.z, c.z) < s.z - r || Math.min(a.y, b.y, c.y) > y + top || Math.max(a.y, b.y, c.y) < y + low) continue;
        const n = Math.min(600, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.05)));
        for (let e = 0; e <= n; e++) for (let f = 0; f <= n - e; f++) {
          const h = n - e - f, up = (a.y * e + b.y * f + c.y * h) / n - y;
          if (up >= low && up <= top) least = Math.min(least, toBody(s, (a.x * e + b.x * f + c.x * h) / n, (a.z * e + b.z * f + c.z * h) / n));
        }
      }
    }
  });
  return least;
}
/** Rays from the whole back of a prop to the wall that is really drawn. */
function backGaps(s: PropSite, y: number, walls: readonly Object3D[]): number[] {
  const { width: w, height: h, depth: d } = PROPS[s.kind], ray = new Raycaster(), out: number[] = [];
  ray.far = 1;
  for (let i = 0; i <= 8; i++) for (const up of [0.25, 0.6, 1, 1.4, h - 0.12]) {
    const [x, z] = at(s, w * (i / 8 - 0.5), -d / 2);
    ray.set(new Vector3(x, y + up, z), new Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw)));
    out.push(ray.intersectObjects([...walls], true)[0]?.distance ?? Infinity);
  }
  return out;
}

test('07. the walls behind machines and lockers are where the deployed models and the city generator draw them, and no model of a landmark reaches any prop', { skip: noFiles || !map || !existsSync(asset('landmarks')) ? 'public/assets/landmarks is not there' : false }, async () => {
  const { world } = map!, known = await landmarks(), solid = new MeshStandardMaterial({ side: DoubleSide }), tried = new Set<string>(), measured = new Set<string>();
  for (const l of known) {
    const id = l.id.replace('-', '_'), rel = readdirSync(asset('landmarks/')).flatMap((lane) => ['landmarks/' + lane + '/' + id + '/lod0.glb', 'landmarks/' + lane + '/lod0.glb'].slice(0, lane === id ? 2 : 1)).concat('campus/' + id + '/lod0.glb').find((p) => existsSync(asset(p)));
    const close = PROP_SITES.filter((s) => Math.hypot(s.x - l.origin[0]!, s.z - l.origin[2]!) < 200);
    if (!rel || close.length === 0) continue;
    const o = await readModel(rel);
    o.position.set(l.origin[0]!, l.origin[1]!, l.origin[2]!); o.rotation.y = l.yaw; o.updateMatrixWorld(true);
    o.traverse((q) => { if (q instanceof Mesh) (q as Mesh<BufferGeometry, Material>).material = solid; });
    tried.add(l.id);
    for (const s of close) {
      const y = world.ground(s.x, s.z)!.y + s.lift, d = toModel(s, y, o, 0.07, 1.8);
      if (WALLS[s.id]?.[0] === l.id) {
        measured.add(s.id);
        for (const gap of backGaps(s, y, [o])) assert.ok(gap >= BACK_GAP_M[0] && gap <= BACK_GAP_M[1], s.id + ' has its wall ' + gap.toFixed(3) + ' m behind it');
        assert.ok(d >= BACK_GAP_M[0], s.id + ' reaches into ' + l.id + ': ' + d.toFixed(3) + ' m');
      } else assert.ok(d >= (isBacked(s) ? MIN_PROP_CLEARANCE_M : MIN_WALL_CLEARANCE_M), s.id + ' stands ' + d.toFixed(2) + ' m from the model of ' + l.id);
    }
  }
  for (const id of ['central_plaza', 'main_gate', 'science_library', 'memorial_418', 'student_union', 'lg_posco', 'hana_square', 'science_plaza']) assert.ok(tried.has(id), id + ' was not looked at');
  assert.deepEqual([...measured].sort(), Object.entries(WALLS).filter(([, w]) => w[0]).map(([id]) => id).sort());
});

onMap('08. no prop stands before a door of a landmark or a surveyed shop, or on a floor that a landmark lays outdoors', async ({ world }) => {
  let doors = 0;
  const check = (what: string, x: number, z: number): void => { doors++; for (const s of near(x, z, 12)) assert.ok(toBody(s, x, z) >= 3, s.id + ' stands ' + toBody(s, x, z).toFixed(2) + ' m before ' + what); };
  for (const l of await landmarks()) {
    const frame = { x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw };
    for (const a of l.anchors ?? []) if (a.kind === 'door') check(l.id + '.' + a.id, ...at(frame, a.position[0]!, a.position[2]!));
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => at(frame, x!, z!)), y = f.y + l.origin[1]!;
      // Passages below the street are in nobody's way.
      for (const s of PROP_SITES) if (closeTo(s, ring, 5) && y > world.terrainHeight(s.x, s.z) - 1.5) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
  for (const f of surveyed) for (const q of f.shops) if (q.floor === 0) check(q.id, q.position[0], q.position[1]);
  assert.ok(doors >= 30, doors + ' doors');
});

onMap('09. two planters of a pair stand in one line along their way, more than 2.5 m apart, and look at it', (m) => {
  for (let i = 0; i < PLANTER_SITES.length; i += 2) {
    const [a, b] = [PLANTER_SITES[i]!, PLANTER_SITES[i + 1]!], opening = Math.min(...plan(b).map(([x, z]) => toBody(a, x, z)));
    assert.deepEqual([a.zone, a.yaw, a.lift], [b.zone, b.yaw, b.lift]);
    assert.ok(opening >= MIN_OWN_CLEARANCE_M && opening <= 4, a.id + ' leaves ' + opening.toFixed(2) + ' m');
    assert.ok(Math.abs((b.x - a.x) * Math.sin(a.yaw) + (b.z - a.z) * Math.cos(a.yaw)) < 0.1, a.id + ' and ' + b.id + ' stand askew');
  }
  // A line of nav.bin passes within 8 m of the front of everything that stands free.
  for (const s of PROP_SITES) if (!isBacked(s)) assert.ok(m.walks.some((q) => { for (let d = 1.2; d <= 8; d += 0.2) if (segmentDistance(...at(s, 0, d), q.a, q.b) < 0.15) return true; return false; }), s.id + ' looks at no way');
});

onMap('10. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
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

onMap('11. 1.8 m of open ground lie before every front', (m) => {
  const layout = planLayout(m.ix), things = [...layout.trees.map((t) => [t.x, t.z, 0.35] as const), ...layout.props.map((p) => [p.x, p.z, 0.3] as const)];
  for (const s of PROP_SITES) {
    const close = things.filter(([x, z]) => Math.hypot(x - s.x, z - s.z) < 8), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 8)).map((h) => h.ring), y0 = m.world.ground(s.x, s.z)!.y;
    ahead(s, MIN_PASSAGE_M, (x, z, far) => {
      const where = s.id + ' at ' + far.toFixed(2) + ' m';
      assert.ok(m.cities.every((c) => c.buildingAt(x, z) === null) && m.world.buildingAt(x, z) === null, where + ' looks at a wall');
      assert.ok(!onSteps(m.ix, x, z, 0) && rings.every((r) => !inRing(x, z, r)), where + ' looks into an opening, water or stairs');
      assert.ok(close.every(([a, b, r]) => Math.hypot(a - x, b - z) > r), where + ' looks at a tree or pole');
      assert.ok(Math.abs(m.world.ground(x, z)!.y - y0) < 0.35, where + ' looks at a step');
    });
  }
});

onMap('12. every footprint lies on one kind of ground at the height that the city really draws, with and without the shop survey', (m) => {
  for (const s of PROP_SITES) for (const ix of m.cities) {
    let [low, high] = [Infinity, -Infinity];
    const kinds = new Set<string>();
    for (const [x, z] of plan(s)) {
      const d = drawnAt(m, ix, x, z);
      assert.ok(d, s.id + ' stands where nothing is drawn');
      const lift = d.y - m.world.ground(x, z)!.y;
      [low, high] = [Math.min(low, lift), Math.max(high, lift)];
      kinds.add(d.material);
    }
    assert.equal(kinds.size, 1, s.id + ' stands across an edge of ' + [...kinds].join(' and '));
    assert.ok(PAVED.has([...kinds][0]!) || (kinds.has('grass') && s.kind === 'notice_kiosk'), s.id + ' stands on ' + [...kinds][0]);
    assert.ok(high - low <= 0.006 && Math.abs((low + high) / 2 - s.lift) <= 0.006, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + low.toFixed(3) + ' to ' + high.toFixed(3));
  }
});

onMap('13. the ground below a footprint differs by 12 cm at most, every base lies on it within 2 cm, and nothing is sheared', (m) => {
  const p = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
  assert.ok(MAX_RELIEF_M <= 0.12 && MAX_GAP_M <= 0.02);
  let most = 0;
  for (const s of PROP_SITES) {
    const body = seat(m.world, s)!, { width: w, depth: d } = PROPS[s.kind], heights = plan(s).map(([a, b]) => drawnAt(m, m.ix, a, b)!.y);
    assert.ok(Math.max(...heights) - Math.min(...heights) <= MAX_RELIEF_M, s.id + ' stands on ' + (Math.max(...heights) - Math.min(...heights)).toFixed(3) + ' m');
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && body.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(isLevel(s) ? Math.hypot(y.x, y.z) / y.y <= MAX_SLOPE : Math.abs(y.y - 1) < 1e-12, s.id + ' leans by ' + ((Math.acos(y.y) * 180) / Math.PI).toFixed(2) + ' degrees');
    for (let i = 0; i <= 20; i++) for (let k = 0; k <= 20; k++) {
      p.set(w * (i / 20 - 0.5), 0, d * (k / 20 - 0.5)).applyMatrix4(body);
      const gap = p.y - drawnAt(m, m.ix, p.x, p.z)!.y;
      most = Math.max(most, Math.abs(gap));
      assert.ok(Math.abs(gap) <= MAX_GAP_M, s.id + ' is ' + gap.toFixed(3) + ' m off its ground');
    }
  }
  assert.ok(most > 0);
});

// ---- the neighbours

/** Brickwork that campus_arch_detail lays on walls, at most 0.14 m thick. It is a part of the wall behind a machine. Its lamps and signs keep the full distance. */
const TRIM: ReadonlySet<string> = new Set(['campus_arch_detail.modern_brick_trim', 'campus_arch_detail.gothic_quoins', 'campus_arch_detail.gothic_cornice']);
const MIN_TRIM_GAP_M = 0.05;
const keepBox = (what: string, q: { x: number; z: number; yaw: number }, halfW: number, halfD: number, clear = MIN_PROP_CLEARANCE_M): number => {
  if (near(q.x, q.z, 12).length) eachOnBox(q, halfW, halfD, (x, z) => { for (const s of near(x, z, 8)) assert.ok(toBody(s, x, z) >= clear, s.id + ' and ' + what + ': ' + toBody(s, x, z).toFixed(2) + ' m'); });
  return near(q.x, q.z, 25).length;
};

onMap('14. trees, lamps, poles, signs, bins, benches, racks, beds and stops of the city stay clear', ({ world, file, cities }) => {
  const seen = { tree: 0, prop: 0, furniture: 0 };
  const keep = (what: string, x: number, z: number, radius: number): number => { for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) - radius >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + what + ': ' + (toBody(s, x, z) - radius).toFixed(2) + ' m'); return near(x, z, 12).length; };
  for (const ix of cities) {
    for (const keepOff of [[], [...CHAMSARI_STANDS, ...HERO_STANDS].map((q) => [q.x, q.z] as const)]) {
      const layout = planLayout(ix, keepOff);
      for (const t of layout.trees) seen.tree += keep(t.name, t.x, t.z, 0.35);
      for (const p of layout.props) seen.prop += keep(p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.2 : 0.45);
    }
    for (const key of new Set(PROP_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
      for (const p of furnitureOf(ix, key)) { seen.furniture += keepBox(p.kind, p, EXTENT[p.kind][0], EXTENT[p.kind][1]); }
      for (const t of treesOf(ix, key)) seen.tree += keep('tree', t.x, t.z, 0.35);
      for (const q of signalsOf(ix, key)) keep('signal', q.x, q.z, 0.3);
      for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.4);
      for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.25) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0);
    }
    for (const p of campusLamps(ix)) keep('campus lamp', p.x, p.z, 0.2);
    for (const r of ix.data.roads) for (const p of polesOf(ix, r)) keep('pole', p.x, p.z, 0.2);
  }
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2 : 0.35);
  for (const f of surveyed) { for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) keep(q.kind, q.x, q.z, 0.4); for (const q of f.shops) if (q.floor === 0) keep(q.id, q.position[0], q.position[1], q.width / 2); }
  assert.ok(file.points.length > 100 && seen.tree > 0 && seen.prop > 5 && seen.furniture > 5, JSON.stringify(seen));
});

onMap('15. placements of the districts, the parked cars, the earlier V4 props, the murals, the leaves, the sports fields, the signature props, the stalls, the shelters, the stations and the exits stay clear', () => {
  assert.ok(MIN_MODULE_CLEARANCE_M >= 2);
  let met = 0;
  assert.deepEqual([HERO_PROP_SITES.length, V4_SITES.length, SPORT_SITES.length, TERRACE_SITES.length > 0, BANNER_SITES.length, KU_SITES.length, FLEET_SITES.length, SHELTER_SITES.length, BIKE_STATIONS.length, EXIT_SITES.length, STALL_SITES.length, PATIO_SITES.length, FAIR_SITES.length, CLOCK_SITES.length, VIEW_SITES.length, BOARD_SITES.length, BUSKING_SITES.length, HISTORY_SITES.length, CAT_SITES.length], [21, 19, SPORT_SITES.length, true, 20, 14, 11, 6, 6, 10, 5, 10, 6, 4, 5, 8, 3, 6, 5]);
  assert.equal(B4_SITES.length, 20);
  for (const q of B4_SITES) met += keepBox(q.id, q, B4_PROPS[q.kind].width / 2, B4_PROPS[q.kind].depth / 2, MIN_MODULE_CLEARANCE_M);
  for (const q of MURAL_SITES) met += keepBox('mural ' + q.id, q, q.width / 2, 0.1, MIN_MODULE_CLEARANCE_M);
  // Leaves lie flat, so test 16 does not see them.
  for (const q of CARPET_SITES) for (const [x, z] of q.patches) for (const s of near(x, z, 8)) assert.ok(toBody(s, x, z) - PATCH_RADIUS_M >= MIN_MODULE_CLEARANCE_M, s.id + ' and the leaves of ' + q.id);
  for (const q of KU_SITES) met += keepBox(q.id, q, KU_PROPS[q.kind].width / 2, KU_PROPS[q.kind].depth / 2, MIN_MODULE_CLEARANCE_M);
  for (const q of HERO_PROP_SITES) met += keepBox(q.id, q, HERO_PROPS[q.kind].width / 2, HERO_PROPS[q.kind].depth / 2, MIN_MODULE_CLEARANCE_M);
  for (const q of CROSSWALK_SITES) for (const [x, z] of q.strips) met += keepBox('strip ' + q.id, { x, z, yaw: q.yaw }, 1.8, 0.1, MIN_MODULE_CLEARANCE_M);
  for (const q of TAXI_STOPS) met += keepBox('taxi sign ' + q.id, { x: q.sign[0], z: q.sign[1], yaw: q.yaw }, 0.3, 0.3, MIN_MODULE_CLEARANCE_M);
  for (const q of V4_SITES) met += keepBox(q.id, q, V4_PROPS[q.kind].width / 2, V4_PROPS[q.kind].depth / 2, MIN_MODULE_CLEARANCE_M);
  for (const q of SPORT_SITES) { const f = SPORT_FOOTPRINTS[q.kind], [x, z] = at(q, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2); met += keepBox(q.id, { x, z, yaw: q.yaw }, (f.u1 - f.u0) / 2, (f.v1 - f.v0) / 2, MIN_MODULE_CLEARANCE_M); }
  for (const q of BANNER_SITES) met += keepBox('banner ' + q.id, { ...q, yaw: q.turn }, 0.1, 0.1, MIN_MODULE_CLEARANCE_M);
  for (const q of allCampusMonumentSites()) met += keepBox('monument ' + q.id, q, q.halfW, q.halfD, MIN_MODULE_CLEARANCE_M);
  for (const q of FLEET_SITES) met += keepBox(q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2, MIN_MODULE_CLEARANCE_M);
  for (const q of STALL_SITES) met += keepBox(q.id, q, q.halfW, q.halfD, MIN_MODULE_CLEARANCE_M);
  for (const q of FAIR_SITES) met += keepBox('tent ' + q.id, q, FAIR_W, FAIR_D, MIN_MODULE_CLEARANCE_M);
  for (const q of BUSKING_SITES) met += keepBox('stage ' + q.id, q, STAGE_W, STAGE_D, MIN_MODULE_CLEARANCE_M);
  for (const q of CAT_SITES) met += keepBox('cats ' + q.id, q, CAT_W, CAT_D, MIN_MODULE_CLEARANCE_M);
  for (const q of HISTORY_SITES) met += keepBox('panel ' + q.id, q, PANEL_W, PANEL_D, MIN_MODULE_CLEARANCE_M);
  for (const q of BIKE_STATIONS) met += keepBox('station ' + q.id, q, STATION_W, STATION_D, MIN_MODULE_CLEARANCE_M);
  for (const q of PATIO_SITES) met += keepBox(q.id, q, PATIO_W, PATIO_D, MIN_MODULE_CLEARANCE_M);
  for (const q of SHELTER_SITES) met += keepBox(q.id, q, 1.9, 0.95, MIN_MODULE_CLEARANCE_M);
  for (const q of ALLEY_SITES) { const { halfW, halfD } = ALLEY_EXTENTS[q.kind]; met += keepBox(q.id, q, halfW, halfD, MIN_MODULE_CLEARANCE_M); }
  for (const e of EXIT_SITES) for (const s of PROP_SITES) { assert.ok(toBody(s, e.stairs.x, e.stairs.z) >= 4, s.id + ' stands before ' + e.id); for (const q of [e.pole, ...e.bollards]) assert.ok(toBody(s, q.x, q.z) >= MIN_MODULE_CLEARANCE_M, s.id + ' stands at ' + e.id); }
  for (const q of FRONT_STANDS) { const { min, max, mount } = FRONT_KINDS[q.model]; if (mount === 'ground' || q.lift + min[1] < 2.6) met += keepBox(q.id, { ...q, yaw: q.turn }, Math.max(-min[0], max[0]), Math.max(-min[2], max[2]), MIN_MODULE_CLEARANCE_M); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); met += keepBox(q.id, { ...q, yaw: q.turn }, w, d, MIN_MODULE_CLEARANCE_M); }
  for (const q of HERO_STANDS) met += keepBox(q.id, { ...q, yaw: q.turn }, 1.2, 0.8, MIN_MODULE_CLEARANCE_M);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; met += keepBox(q.kind, q, foot[0]!, foot[1]!, MIN_MODULE_CLEARANCE_M); }
  for (const q of beophu.STANDS) { const [a, b, c, d] = beophu.boxOf(q); met += keepBox(q.id, { x: q.x, z: q.z, yaw: q.turn }, Math.max(-a, b), Math.max(-c, d), MIN_MODULE_CLEARANCE_M); }
  assert.ok(met > 20, met + ' things');
});

onMap('16. nothing that 47 neighbouring modules draw comes closer than 2 m, and no trim of a wall touches what stands before it', async ({ world }) => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments], ['campus_flora', campusFlora], ['campus_festival', campusFestival],
    ['landmark_craft', landmarkCraft], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft], ['road_craft', roadCraft], ['anam_signage_craft', anamSignageCraft],
    ['world_interactions', worldInteractions], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps], ['campus_clocks', campusClocks], ['anam_alley_craft', anamAlleyCraft],
    ['anam_bus_shelters', anamBusShelters], ['campus_viewpoints', campusViewpoints], ['night_campus', nightCampus], ['campus_arch_detail', campusArchDetail],
    ['campus_club_fair', campusClubFair], ['anam_cafe_patios', anamCafePatios], ['campus_bike_stations', campusBikeStations], ['anam_subway_craft', anamSubwayCraft], ['ku_signature_props', kuSignatureProps],
    ['campus_busking', campusBusking], ['campus_history_walk', campusHistoryWalk], ['campus_running_club', campusRunningClub], ['campus_cat_shelters', campusCatShelters],
    ['anam_v4_props_b2', anamV4PropsB2], ['campus_sports_craft', campusSportsCraft], ['campus_hidden_tigers', campusHiddenTigers], ['anam_drift_zones', anamDriftZones], ['anam_street_banners', anamStreetBanners], ['anam_night_lanterns', anamNightLanterns],
    ['ku_hero_props', kuHeroProps], ['campus_photo_frames', campusPhotoFrames], ['anam_smart_crosswalks', anamSmartCrosswalks], ['anam_rooftop_signs', anamRooftopSigns], ['campus_lost_and_found', campusLostAndFound], ['anam_taxi_dispatch', anamTaxiDispatch],
    ['ku_plaza_props_b4', kuPlazaPropsB4], ['campus_autumn_carpet', campusAutumnCarpet], ['anam_street_murals', anamStreetMurals],
    ['campus_art_sculptures', campusArtSculptures], ['campus_poster_pillars', campusPosterPillars], ['ku_college_monoliths', kuCollegeMonoliths], ['ku_ceremonial_flags', kuCeremonialFlags],
  ];
  assert.equal(modules.length, 47);
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4();
  for (const [name, create] of modules) {
    // Paint of road_craft lies on the carriageway, which test 04 keeps clear.
    const clear = name === 'road_craft' ? MIN_ROAD_CLEARANCE_M : MIN_MODULE_CLEARANCE_M;
    const h = harness('missing');
    h.camera.position.set(Number.NaN, 20, Number.NaN);
    const mod: GameModule = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    let triangles = 0;
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          if (!PROP_SITES.some((s) => Math.min(a.x, b.x, c.x) < s.x + 4 && Math.max(a.x, b.x, c.x) > s.x - 4 && Math.min(a.z, b.z, c.z) < s.z + 4 && Math.max(a.z, b.z, c.z) > s.z - 4)) continue;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.2));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n, over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            // Garlands hang above. Paint lies flat, but nothing may cover the crossings and lines of road_craft either.
            if (over > 2.75 || (over < 0.06 && name !== 'road_craft')) continue;
            for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) >= (isBacked(s) && TRIM.has(o.name) ? MIN_TRIM_GAP_M : clear), s.id + ' and ' + o.name + ' of ' + name + ': ' + toBody(s, x, z).toFixed(2) + ' m');
          }
        }
      }
    });
    // The models of these three are not here, test 15 knows their boxes.
    if (!['ku_signature_props', 'ku_hero_props', 'ku_plaza_props_b4'].includes(name)) assert.ok(triangles >= (name === 'anam_street_murals' ? 20 : 101), name + ' drew ' + triangles + ' triangles');
    mod.dispose?.();
  }
});

onMap('17. places that answer E stay 2.5 m away, and the people and things of public/content 1.8 m', () => {
  const spots: { id: string; x: number; z: number }[] = [
    ...allInteractionPoints().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1] })), ...TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...SPEED_TRAPS.map((q) => ({ id: q.id, x: q.pole[0], z: q.pole[1] })),
    ...QUIZ_SPOTS.map((q) => ({ id: 'quiz ' + q.id, x: q.at[0], z: q.at[1] })), ...SHUTTLE_STOPS.map((q) => ({ id: 'shuttle ' + q.id, x: q.at[0], z: q.at[1] })), ...VIEW_SITES.map((q) => ({ id: 'view ' + q.id, x: q.x, z: q.z })),
    ...BOARD_SITES.map((q) => ({ id: 'board ' + q.id, x: q.x, z: q.z })), ...STALL_SITES.map((q) => ({ id: 'stall ' + q.id, x: q.x, z: q.z })), ...FAIR_SITES.map((q) => ({ id: 'tent ' + q.id, x: q.x, z: q.z })), ...allHabitatSpots().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...CLOCK_SITES.map((q) => ({ id: 'clock ' + q.id, x: q.x, z: q.z })),
    ...BUSKING_SITES.map((q) => ({ id: 'stage ' + q.id, x: q.x, z: q.z })), ...HISTORY_SITES.map((q) => ({ id: 'panel ' + q.id, x: q.x, z: q.z })),
    ...CAT_SITES.map((q) => ({ id: 'cats ' + q.id, x: q.x, z: q.z })), ...[...PICKUP_HUBS, ...DROP_SPOTS].map((q) => ({ id: 'delivery ' + q.id, x: q.at[0], z: q.at[1] })),
    ...[...LOST_ITEMS, ...PHOTO_FRAME_SITES].map((q) => ({ id: q.id, x: q.x, z: q.z })), ...TAXI_STOPS.map((q) => ({ id: 'taxi ' + q.id, x: q.at[0], z: q.at[1] })),
    ...TIGER_SITES.map((q) => ({ id: 'tiger ' + q.id, x: q.at[0], z: q.at[1] })), ...DRIFT_ZONES.flatMap((q) => [q.points[0]!, q.points.at(-1)!].map(([x, z]) => ({ id: 'drift ' + q.id, x, z }))),
    ...[...SPORT_SITES, ...TERRACE_SITES, ...BIKE_STATIONS, ...PATIO_SITES].map((q) => ({ id: q.id, x: q.x, z: q.z })),
    ...COURSES.flatMap((c) => [c.start, ...c.checkpoints.map((q) => q.at)].map(([x, z], i) => ({ id: 'run ' + c.id + ' ' + i, x, z }))), { id: 'cheer', x: CHEER_SPOT[0], z: CHEER_SPOT[1] },
  ];
  assert.ok(MIN_SPOT_CLEARANCE_M >= 2.5 && spots.length > 150, spots.length + ' spots');
  for (const q of spots) for (const s of PROP_SITES) assert.ok(toBody(s, q.x, q.z) >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + toBody(s, q.x, q.z).toFixed(2) + ' m from ' + q.id);
  for (const d of DOG_SPECS) for (const q of [d.home, ...d.patrol]) for (const s of near(q[0], q[1], 8)) assert.ok(toBody(s, q[0], q[1]) >= 1.2, s.id + ' stands in the way of ' + d.id);
  for (const q of UMBRELLA_STAND_SITES) for (const s of near(q.x, q.z, 8)) assert.ok(toBody(s, q.x, q.z) >= 1.2, s.id + ' stands at ' + q.id);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let points = 0;
  const check = (id: string, x: number, z: number): void => {
    points++;
    // Things to use have fixed places in these files; the rest are marks of missions that people pass.
    const clear = /^(map|ku_activities|activities)\.json/.test(id) && !/litter|rides|speedTraps/.test(id) ? MIN_SPOT_CLEARANCE_M : MIN_PASSAGE_M;
    for (const s of near(x, z, 8)) assert.ok(toBody(s, x, z) >= clear, s.id + ' is ' + toBody(s, x, z).toFixed(2) + ' m from ' + id);
  };
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) check(id, q.x, q.z);
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) check(id, o[0] as number, o[o.length - 1] as number);
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(points > 2000, points + ' points');
});

onMap('18. buses pass every prop, and props keep 2.5 m between each other', ({ world }) => {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  for (const r of routes) {
    for (const p of r.points) for (const s of near(p.x, p.z, 8)) assert.ok(toBody(s, p.x, p.z) >= 1.25 + 0.5, s.id + ' stands in the way of ' + r.spec.label);
    for (const q of r.stops) for (const s of PROP_SITES) assert.ok(toBody(s, q.x, q.z) >= 4, s.id + ' stands at the stop ' + q.name);
  }
  assert.ok(MIN_OWN_CLEARANCE_M >= 2.5);
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) for (const [x, z] of plan(b)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
});

onMap('19. the gates of the campus stay clear', () => {
  // The box around the long wall beside 안암로 also holds the ground before and behind it.
  const gates = GATE_SITES.filter((g) => g.id !== 'anam_wall');
  assert.equal(gates.length, GATE_SITES.length - 1);
  for (const g of gates) {
    const [x0, x1, z0, z1] = g.footprint as [number, number, number, number], frame = { x: g.origin[0]!, z: g.origin[2]!, yaw: g.yaw }, ring = [at(frame, x0, z0), at(frame, x1, z0), at(frame, x1, z1), at(frame, x0, z1)];
    for (const s of PROP_SITES) for (const [x, z] of plan(s, 0.2)) assert.ok(ringDistance(x, z, ring) >= MIN_PROP_CLEARANCE_M, s.id + ' stands in ' + g.id);
  }
});

// ---- the module

test('20. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuCampusPropsB5Module;
  assert.equal(mod.name, 'ku_campus_props_b5');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual(roots[0]!.position.toArray(), [0, 0, 0]);
  assert.equal(roots[0]!.children.length, 0);
  assert.deepEqual(mod.system!.stats().load, all('loading'));
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 23);
  mod.dispose();
});

test('21. each file is loaded once and cloned for its spots, which share geometry and material', async () => {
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

test('22. models stand at their spots at full size with the front ahead, and nothing moves any more', async () => {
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

test('23. without the files nothing is asked for and nothing is drawn', async () => {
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

test('24. a file that fails or holds no mesh leaves its spots empty, the other models stand, and no rejection escapes', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const bad of ['broken', 'empty'] as const) {
    const h = harness({ notice_kiosk: bad }), mod = await started(h), { load, placed } = mod.system!.stats();
    assert.deepEqual([load, placed], [{ ...all('ready'), notice_kiosk: 'absent' }, 18]);
    assert.ok(KIOSK_SITES.every((s) => !mod.system!.placements().has(s.id)));
    mod.dispose();
    // The asset port drops a failed request itself. An empty file is given back once.
    assert.deepEqual([...h.releases].sort(), ASSETS.filter((id) => bad === 'empty' || id !== PROPS.notice_kiosk.asset).sort());
  }
  await new Promise((r) => { setTimeout(r, 10); });
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('25. no shadow is cast, shadows are received, no lamp is left, and physics, keys and HUD are never touched', async () => {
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
  assert.equal(meshes, 2 * 23);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose();
  assert.deepEqual([...h.physicsCalls, ...touched], []);
});

test('26. everything is visible after loading and while the camera has no place, so the detail warmup meets all four kinds', async () => {
  const h = harness();
  h.camera.position.set(5000, 20, 5000);
  const mod = await started(h), sys = mod.system!;
  assert.equal(sys.stats().visible, 23, 'before the first frame');
  mod.frame!.stream!(FRAME);
  assert.equal(sys.stats().visible, 0, 'out of reach');
  for (const bad of [Number.NaN, Infinity]) {
    h.camera.position.set(5000, 20, 5000); mod.frame!.stream!(FRAME);
    h.camera.position.x = bad; mod.frame!.stream!(FRAME);
    assert.equal(sys.stats().visible, 23, String(bad));
  }
  mod.dispose();
  // The parent names this group in src/render/detail_warmup.ts. Once it does, name and place must fit.
  if (text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) { const q = new Group(); q.name = MODULE_NAME; assert.ok(isDeferredDetailRoot(q)); }
});

test('27. a prop is drawn within 120 m on the ground plane, at any height', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const h = harness(), mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  for (const s of PROP_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 120).map((q) => q.id).sort());
  }
  mod.dispose();
});

test('28. a frame allocates nothing', async () => {
  const body = /\n  update\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_campus_props_b5/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|[\[{]\s*\.\.\.|= [\[{]|for \(const/);
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  for (let i = 0; i < 50_000; i++) stream!(FRAME);
  // Twenty-three small objects in each of these frames would fill the young generation many times over.
  let runs = 0;
  const collected = new PerformanceObserver((list) => { runs += list.getEntries().length; });
  collected.observe({ entryTypes: ['gc'] });
  for (let i = 0; i < 300_000; i++) stream!(FRAME);
  await new Promise((r) => { setTimeout(r, 20); });
  collected.disconnect();
  assert.ok(runs <= 3, runs + ' garbage collections');
  mod.dispose();
});

test('29. dispose() releases the files, frees every shared resource once and may be repeated', async () => {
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
  assert.equal(mod.system!.stats().placed, 23, 'the module can start again');
  mod.dispose();
});

test('30. a file that arrives after dispose() is freed, released once and never shown, also when the module has started again', async () => {
  const h = harness('ok', true), mod = createKuCampusPropsB5(h.services);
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
  const late = harness('broken', true), gone = createKuCampusPropsB5(late.services);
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

test('31. missing ground and broken numbers leave a spot out', async () => {
  const s = PROP_SITES[0]!, ground = (y: number | null): WorldQuery => ({ ...anyWorld, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    assert.equal(seat(ground(y), s), null);
    const mod = await started(harness('ok', false, ground(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(anyWorld, { ...s, ...bad }), null);
  for (const q of [s, PLANTER_SITES[0]!]) assert.deepEqual(new Vector3().setFromMatrixPosition(seat(ground(12), { ...q, lift: 0.13 })!).toArray(), [q.x, 12.13, q.z]);
});

test('32. the wiring adds one import and one entry right behind kuPlazaPropsB4 and before kuHeroProps, and nothing else', () => {
  const rel = 'patches/w27_ku_campus_props_b5_wiring.patch', line = "import { createModule as kuCampusPropsB5 } from '../places/ku_campus_props_b5/module.ts';", patch = text(rel), lines = patch.split('\n');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((q) => q[1]), ['src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace(' kuPlazaPropsB4, kuHeroProps,', ' kuPlazaPropsB4, kuCampusPropsB5, kuHeroProps,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('kuCampusPropsB5')) { assert.ok(modules.includes(line)); assert.match(modules, / kuPlazaPropsB4, (?:\w+, )*kuCampusPropsB5, (?:\w+, )*kuHeroProps,/); }
  else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});

test('33. the houses that the city generator draws keep the same distances, and no body reaches into one', { skip: noFiles || !map || !existsSync(asset('city/fonts')) ? 'public/assets/city is not there' : false }, () => {
  const { world, cities } = map!, ix = cities[0]!;
  for (const s of PROP_SITES) {
    const y = world.ground(s.x, s.z)!.y + s.lift, houses = housesAt(ix, s.x, s.z), d = Math.min(...houses.map((o) => toModel(s, y, o, 0.2, 1.8)));
    if (WALLS[s.id] && WALLS[s.id]![0] === null) for (const gap of backGaps(s, y, houses)) assert.ok(gap >= BACK_GAP_M[0] && gap <= BACK_GAP_M[1], s.id + ' has its wall ' + gap.toFixed(3) + ' m behind it');
    assert.ok(d >= (isBacked(s) ? BACK_GAP_M[0] : MIN_WALL_CLEARANCE_M), s.id + ' stands ' + d.toFixed(3) + ' m from a house');
  }
});

test('34. machines, lockers and kiosks stay plumb on a slope, planters lean with it', () => {
  for (const kind of PROP_KINDS) {
    const s = PROP_SITES.find((q) => q.kind === kind)!, up = new Vector3().setFromMatrixColumn(seat(slope, { ...s, lift: 0 })!, 1), n = new Vector3(-0.01, 1, 0.008).normalize();
    assert.ok(up.distanceTo(kind === 'flower_planter' ? n : new Vector3(0, 1, 0)) < 1e-9, kind);
  }
});
