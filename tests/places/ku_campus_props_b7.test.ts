/**
 * GameModule ku_campus_props_b7 against the real map, the ground that the city generator really draws, the walking lines and lanes of nav.bin,
 * the models and collision meshes of the landmarks, the modules around it and mock models. The checks of the map need public/data/world.json and
 * nav.bin, those of the models the files under public/assets. Both are skipped where the files are not there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Sphere, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, doorways, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { TREES } from '../../src/city/props/trees.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { createModule as anamDriftZones } from '../../src/gameplay/anam_drift_zones/module.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { createModule as anamTaxiDispatch } from '../../src/gameplay/anam_taxi_dispatch/module.ts';
import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { createModule as campusLostAndFound } from '../../src/gameplay/campus_lost_and_found/module.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { createModule as campusHiddenTigers } from '../../src/gameplay/campus_hidden_tigers/module.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as anamDeliveryExpress } from '../../src/gameplay/anam_delivery_express/module.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { STOPS as SHUTTLE_STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { createModule as campusRunningClub } from '../../src/gameplay/campus_running_club/module.ts';
import { createModule as campusShuttleTravel } from '../../src/gameplay/campus_shuttle_travel/module.ts';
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
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as anamNightLanterns } from '../../src/places/anam_night_lanterns/module.ts';
import { createModule as anamRooftopSigns } from '../../src/places/anam_rooftop_signs/module.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import { createModule as anamSmartCrosswalks } from '../../src/places/anam_smart_crosswalks/module.ts';
import { CROSSWALK_SITES, lengthOf, STRIP_WIDTH_M } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { HOUSES as BEOPHU_HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { createModule as anamStreetBanners } from '../../src/places/anam_street_banners/module.ts';
import { BANNER_SITES } from '../../src/places/anam_street_banners/sites.ts';
import { createModule as anamStreetMurals } from '../../src/places/anam_street_murals/module.ts';
import { createModule as anamSubwayCraft } from '../../src/places/anam_subway_craft/module.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { createModule as anamV4PropsB2 } from '../../src/places/anam_v4_props_b2/module.ts';
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
import { createModule as campusArtSculptures } from '../../src/places/campus_art_sculptures/module.ts';
import { SCULPTURE_SITES } from '../../src/places/campus_art_sculptures/sites.ts';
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
import { createModule as campusPhotoFrames } from '../../src/places/campus_photo_frames/module.ts';
import { HALF_D_M as ARCH_D, HALF_W_M as ARCH_W, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { createModule as campusPosterPillars } from '../../src/places/campus_poster_pillars/module.ts';
import { BASE_R_M as PILLAR_R, PILLAR_SITES } from '../../src/places/campus_poster_pillars/sites.ts';
import { createModule as campusSportsCraft } from '../../src/places/campus_sports_craft/module.ts';
import { FOOTPRINTS as SPORT_FOOTPRINTS, PROP_SITES as SPORT_SITES } from '../../src/places/campus_sports_craft/sites.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { EXTENTS as TERRACE_EXTENTS, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { createModule as campusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { PROP_SITES as B5_SITES, PROPS as B5_PROPS } from '../../src/places/ku_campus_props_b5/sites.ts';
import {
  BOOK_RETURN_SITES, CANOPY_HEADROOM_M, CLOTH_RADIUS_M, CLOTH_WALK_LINE_CLEARANCE_M, CLOTH_WALL_CLEARANCE_M, createKuCampusPropsB7, createModule, CULL_DISTANCE_M, CampusPropsB7System, EV_CHARGER_SITES, MAX_CONTACT_GAP_M, MAX_SLOPE, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M,
  MIN_HOLE_CLEARANCE_M, MIN_MODULE_CLEARANCE_M, MIN_MONOLITH_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M,
  MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, PAVEMENT_LIFT_M, PLAZA_LIFT_M, pointOf, PROP_KINDS, PROP_SITES, PROPS, REPAIR_STAND_SITES, seat, SHADE_CANOPY_SITES, STATION_GAP_M,
} from '../../src/places/ku_campus_props_b7/index.ts';
import type { KuCampusPropsB7Module, PropKind, PropSite, PropZone } from '../../src/places/ku_campus_props_b7/index.ts';
import { createModule as kuCeremonialFlags } from '../../src/places/ku_ceremonial_flags/module.ts';
import { BASE_RADIUS_M as POLE_R, FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { createModule as kuCollegeMonoliths } from '../../src/places/ku_college_monoliths/module.ts';
import { HALF_D_M as STONE_D, HALF_W_M as STONE_W, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { PROP_SITES as HERO_PROP_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { createModule as kuSignatureProps } from '../../src/places/ku_signature_props/module.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as nightCampus } from '../../src/places/night_campus/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { placeSite } from '../../src/places/medice/layout.ts';
import type { SiteMeta } from '../../src/places/medice/layout.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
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
/** Points of the whole footprint, at most this far apart, edges included. The footprint of a canopy is round. */
function plan(s: PropSite, gap = 0.1): P2[] {
  const { width: w, depth: d } = PROPS[s.kind], nu = Math.ceil(w / gap), nv = Math.ceil(d / gap), out: P2[] = [];
  if (s.kind === 'shade_canopy') {
    for (let r = 0; r <= CLOTH_RADIUS_M + 1e-9; r += CLOTH_RADIUS_M / Math.ceil(CLOTH_RADIUS_M / gap)) { const n = Math.max(1, Math.ceil((2 * Math.PI * r) / gap)); for (let i = 0; i < n; i++) out.push(at(s, r * Math.sin((2 * Math.PI * i) / n), r * Math.cos((2 * Math.PI * i) / n))); }
    return out;
  }
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(at(s, w * (i / nu - 0.5), d * (k / nv - 0.5)));
  return out;
}
/** Corners and middles of the sides of the slab on the ground. */
function slabOf(s: PropSite): P2[] {
  const { half, back, front } = PROPS[s.kind].base, out: P2[] = [];
  for (const u of [-half, 0, half]) for (const v of [back, (back + front) / 2, front]) out.push(at(s, u, v));
  return out;
}
/** Distance from a point to the footprint; 0 inside. */
function toBody(s: PropSite, x: number, z: number): number {
  const { width: w, depth: d } = PROPS[s.kind], sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  if (s.kind === 'shade_canopy') return Math.max(0, Math.hypot(dx, dz) - CLOTH_RADIUS_M);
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
async function started(h: Harness): Promise<KuCampusPropsB7Module> {
  const mod = createKuCampusPropsB7(h.services);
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
/** Points in squares of four metres. Only what lies near one of the watched discs is kept. */
class Field {
  readonly #squares = new Map<number, Map<string, Thing>>();
  readonly #watched: readonly Disc[];
  /** How many points each source has brought near a watched disc. */
  readonly met = new Map<string, number>();
  constructor(watched: readonly Disc[]) { this.#watched = watched; }
  static #key(i: number, k: number): number { return (i + 4096) * 8192 + k + 4096; }
  watches(x0: number, x1: number, z0: number, z1: number): boolean { return this.#watched.some(([x, z, r]) => x0 < x + r && x1 > x - r && z0 < z + r && z1 > z - r); }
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
  /**
   * Samples a triangle at least every 0.15 m and keeps the points for which the ground says so. Only the parts near a watched disc are cut up,
   * so the roof of a hospital costs no more than a bench.
   */
  triangle(source: string, id: string, a: Vector3, b: Vector3, c: Vector3, gap: number, keep: (over: number) => boolean, ground: (x: number, z: number) => number): void {
    const cut = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void => {
      if (!this.watches(Math.min(ax, bx, cx), Math.max(ax, bx, cx), Math.min(az, bz, cz), Math.max(az, bz, cz))) return;
      const ab = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2, bc = (bx - cx) ** 2 + (by - cy) ** 2 + (bz - cz) ** 2, ca = (cx - ax) ** 2 + (cy - ay) ** 2 + (cz - az) ** 2, most = Math.max(ab, bc, ca);
      if (most <= 0.0225) { for (const [x, y, z] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] as const) if (this.watches(x, x, z, z) && keep(y - ground(x, z))) this.add(source, id, x, z, 0, gap); return; }
      // Across the longest side.
      if (most === ab) { const x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2; cut(ax, ay, az, x, y, z, cx, cy, cz); cut(x, y, z, bx, by, bz, cx, cy, cz); }
      else if (most === bc) { const x = (bx + cx) / 2, y = (by + cy) / 2, z = (bz + cz) / 2; cut(ax, ay, az, bx, by, bz, x, y, z); cut(ax, ay, az, x, y, z, cx, cy, cz); }
      else { const x = (cx + ax) / 2, y = (cy + ay) / 2, z = (cz + az) / 2; cut(ax, ay, az, bx, by, bz, x, y, z); cut(x, y, z, bx, by, bz, cx, cy, cz); }
    };
    cut(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  /** Everything within this distance of a point. */
  at(x: number, z: number, reach: number): string[] {
    const out: string[] = [];
    for (let i = Math.floor((x - reach) / 4); i <= Math.floor((x + reach) / 4); i++) for (let k = Math.floor((z - reach) / 4); k <= Math.floor((z + reach) / 4); k++)
      for (const q of this.#squares.get(Field.#key(i, k))?.values() ?? []) if (Math.hypot(q.x - x, q.z - z) <= reach) out.push(q.what);
    return out;
  }
  /** What comes closer to this footprint than it may, with the distance in metres. */
  against(s: PropSite): string[] {
    const { width, depth } = PROPS[s.kind], reach = Math.hypot(width, depth) / 2 + 5.5, least = new Map<string, number>();
    for (let i = Math.floor((s.x - reach) / 4); i <= Math.floor((s.x + reach) / 4); i++) for (let k = Math.floor((s.z - reach) / 4); k <= Math.floor((s.z + reach) / 4); k++)
      for (const q of this.#squares.get(Field.#key(i, k))?.values() ?? []) { if (s.kind !== 'shade_canopy' && q.what === 'city crown') continue; const d = toBody(s, q.x, q.z) - q.radius; if (d < q.gap) least.set(q.what, Math.min(d, least.get(q.what) ?? Infinity)); }
    return [...least].map(([what, d]) => what + ' at ' + d.toFixed(2) + ' m');
  }
}

/** What of the landmarks, 0.06 to 3.1 m above the ground, stands on the straight way between two points. */
function between(f: Field, a: P2, b: P2): string[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1)), out = new Set<string>();
  for (let i = 0; i <= n; i++) for (const what of f.at(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, 0.2)) if (/^(?:collision|model|neighbour gate) /.test(what)) out.add(what);
  return [...out];
}
/** The point of a crossing that is nearest to a canopy. */
function nearestCrossing(m: RealMap, s: Pick<PropSite, 'x' | 'z'>): { at: P2; d: number } {
  let best: { at: P2; d: number } = { at: [0, 0], d: Infinity };
  for (const { a, b, half } of m.crossings) {
    const dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((s.x - a[0]) * dx + (s.z - a[1]) * dz) / q)) : 0, x = a[0] + t * dx, z = a[1] + t * dz, d = Math.hypot(s.x - x, s.z - z) - half;
    if (d < best.d) best = { at: [x, z], d };
  }
  return best;
}
/** How far the crown of a tree reaches out below the top of a canopy, metres. */
const CROWN_TOP_M = 3.1;
function crownReach(name: keyof typeof TREES, scale: number): number {
  const { base, height, reach, shape } = TREES[name], t = Math.min(1, (CROWN_TOP_M / scale - base) / (height - base));
  let r = 0;
  for (let i = 0; t > 0 && i <= 20; i++) r = Math.max(r, shape((t * i) / 20) * reach * scale);
  return r;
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
      for (const t of treesOf(ix, key)) { f.add('city tree', '', t.x, t.z, 0.35, gap); const r = crownReach(t.name, t.scale); if (r > 0) f.add('city crown', '', t.x, t.z, r, 0.2); }
      for (const q of signalsOf(ix, key)) f.add('city signal', '', q.x, q.z, 0.3, gap);
      for (const q of shrubsOf(ix, key)) f.add('city shrub', '', q[0], q[2], 0.4, gap);
      for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.25) for (let w = BED_GAP; w <= BED_GAP + BED_DEPTH + 1e-9; w += BED_DEPTH / 4) f.add('city bed', '', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0, gap);
    }
    for (const p of campusLamps(ix)) f.add('city lamp', '', p.x, p.z, 0.2, gap);
    for (const r of ix.data.roads) for (const p of polesOf(ix, r)) f.add('city pole', '', p.x, p.z, 0.2, gap);
  }
  for (const p of m.world.points) if (p.kind === 'crossing') f.add('city crossing', '', p.position.x, p.position.z, 0, 3); else f.add('city point', p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2 : 0.35, gap);
  for (const s of surveyed) { for (const q of s.items) if (!/^(road|streetBanner)/.test(q.kind)) f.add('city survey', q.kind, q.x, q.z, 0.4, gap); for (const q of s.shops) if (q.floor === 0) f.add('city shop', q.id, q.position[0], q.position[1], 0, 3); }
}

/** Placements that the neighbouring modules publish, with the ground that people need before them. */
function addNeighbours(f: Field): void {
  const wide = MIN_MODULE_CLEARANCE_M, half = (id: string, q: { x: number; z: number; yaw: number }, w: number, d: number, gap = wide): void => f.box('neighbour', id, q, -w, w, -d, d, gap);
  assert.deepEqual(
    [B5_SITES.length, HERO_PROP_SITES.length, PLAZA_SITES.length, MONOLITH_SITES.length, FLAG_SITES.length, PILLAR_SITES.length, PHOTO_FRAME_SITES.length, CARPET_SITES.length, CROSSWALK_SITES.length, TAXI_STOPS.length, LOST_ITEMS.length, BANNER_SITES.length, V4_SITES.length, KU_SITES.length, FLEET_SITES.length, SHELTER_SITES.length, BIKE_STATIONS.length, EXIT_SITES.length, STALL_SITES.length, PATIO_SITES.length, FAIR_SITES.length, CLOCK_SITES.length, VIEW_SITES.length, BOARD_SITES.length, BUSKING_SITES.length, HISTORY_SITES.length, CAT_SITES.length, PICKUP_HUBS.length + DROP_SPOTS.length],
    [23, 21, 20, 12, 5, 8, 4, 16, 16, 8, 10, 20, 19, 14, 11, 6, 6, 10, 5, 10, 6, 4, 5, 8, 3, 6, 5, 11], 'a neighbour has other places than the ones that were looked at');
  for (const q of V4_SITES) { const { width: w, depth: d } = V4_PROPS[q.kind]; half(q.id, q, w / 2, d / 2); f.box('neighbour', 'front of ' + q.id, q, -w / 2, w / 2, d / 2, d / 2 + 1.8, MIN_PROP_CLEARANCE_M); }
  for (const q of KU_SITES) {
    const { width, depth, front, openM } = KU_PROPS[q.kind], w = width / 2, d = depth / 2, open = Math.min(5, openM);
    half(q.id, q, w, d);
    // Guests queue before the hatch of a truck, and people read a kiosk.
    if (front === '-x') f.box('neighbour', 'front of ' + q.id, q, -w - open, -w, -d, d, MIN_PROP_CLEARANCE_M); else f.box('neighbour', 'front of ' + q.id, q, -w, w, d, d + open, MIN_PROP_CLEARANCE_M);
  }
  for (const q of HERO_PROP_SITES) { const { width: w, depth: d } = HERO_PROPS[q.kind]; half('ku_hero_props.' + q.id, q, w / 2, d / 2); if (q.kind !== 'shuttle_bus') f.box('neighbour', 'front of ' + q.id, q, -w / 2, w / 2, d / 2, d / 2 + 1.8, MIN_PROP_CLEARANCE_M); else f.box('neighbour', 'doors of ' + q.id, q, -w / 2 - 1.8, -w / 2, -d / 2, d / 2, MIN_PROP_CLEARANCE_M); }
  for (const q of PLAZA_SITES) { const { width: w, depth: d } = PLAZA_PROPS[q.kind]; half('ku_plaza_props_b4.' + q.id, q, w / 2, d / 2); f.box('neighbour', 'front of ' + q.id, q, -w / 2, w / 2, d / 2, d / 2 + 1.8, MIN_PROP_CLEARANCE_M); }
  for (const q of B5_SITES) { const { width: w, depth: d } = B5_PROPS[q.kind]; half('ku_campus_props_b5.' + q.id, q, w / 2, d / 2); f.box('neighbour', 'front of ' + q.id, q, -w / 2, w / 2, d / 2, d / 2 + 1.8, MIN_PROP_CLEARANCE_M); }
  // People read a stone, stand before an arch to be photographed, and look at a poster from all sides.
  for (const q of MONOLITH_SITES) { half('stone ' + q.id, q, STONE_W, STONE_D, MIN_MONOLITH_CLEARANCE_M); f.box('neighbour', 'readers of stone ' + q.id, q, -STONE_W, STONE_W, STONE_D, STONE_D + 2.5, MIN_PROP_CLEARANCE_M); }
  for (const q of PHOTO_FRAME_SITES) { half('arch ' + q.id, q, ARCH_W, ARCH_D); f.box('neighbour', 'photographer of ' + q.id, q, -ARCH_W, ARCH_W, ARCH_D, 4.6, MIN_PROP_CLEARANCE_M); }
  for (const q of PILLAR_SITES) f.add('neighbour', 'pillar ' + q.id, q.x, q.z, PILLAR_R, wide);
  for (const q of FLAG_SITES) for (const p of POLES) f.add('neighbour', 'flag ' + q.id, ...at(q, p.u, 0), POLE_R, wide);
  for (const q of CARPET_SITES) for (const [x, z] of q.patches) f.add('neighbour', 'leaves ' + q.id, x, z, PATCH_RADIUS_M, 0.2);
  for (const q of CROSSWALK_SITES) for (const [x, z] of q.strips) half('strip ' + q.id, { x, z, yaw: q.yaw }, lengthOf(q.cells) / 2, STRIP_WIDTH_M / 2, MIN_PROP_CLEARANCE_M);
  for (const q of TAXI_STOPS) half('taxi sign ' + q.id, { x: q.sign[0], z: q.sign[1], yaw: q.yaw }, 0.3, 0.3);
  for (const q of BANNER_SITES) f.add('neighbour', 'banner ' + q.id, q.x, q.z, 0.1, MIN_PROP_CLEARANCE_M);
  for (const q of SPORT_SITES) { const p = SPORT_FOOTPRINTS[q.kind]; f.box('neighbour', 'sport ' + q.id, q, p.u0, p.u1, p.v0, p.v1, wide); }
  for (const q of TERRACE_SITES) { const p = TERRACE_EXTENTS[q.kind]; half('terrace ' + q.id, q, p.halfW, p.halfD); }
  for (const q of FLEET_SITES) half(q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2);
  for (const q of STALL_SITES) half('stall ' + q.id, q, q.halfW, q.halfD);
  for (const q of FAIR_SITES) half('tent ' + q.id, q, FAIR_W, FAIR_D);
  // The audience of a stage and the readers of a panel stand before it.
  for (const q of BUSKING_SITES) { half('stage ' + q.id, q, STAGE_W, STAGE_D); f.box('neighbour', 'audience of ' + q.id, q, -STAGE_W, STAGE_W, STAGE_D, STAGE_D + 3, MIN_PROP_CLEARANCE_M); }
  for (const q of HISTORY_SITES) { half('panel ' + q.id, q, PANEL_W, PANEL_D); f.box('neighbour', 'readers of ' + q.id, q, -PANEL_W, PANEL_W, PANEL_D, PANEL_D + 2.8, MIN_PROP_CLEARANCE_M); }
  for (const q of CAT_SITES) half('cats ' + q.id, q, CAT_W, CAT_D);
  for (const q of BIKE_STATIONS) half('station ' + q.id, q, STATION_W, STATION_D);
  for (const q of PATIO_SITES) half(q.id, q, PATIO_W, PATIO_D);
  for (const q of SHELTER_SITES) half(q.id, q, 1.9, 0.95);
  for (const q of ALLEY_SITES) half(q.id, q, ALLEY_EXTENTS[q.kind].halfW, ALLEY_EXTENTS[q.kind].halfD, MIN_PROP_CLEARANCE_M);
  for (const q of allCampusMonumentSites()) half(q.id, q, q.halfW, q.halfD);
  for (const e of EXIT_SITES) { f.add('neighbour', e.id, e.stairs.x, e.stairs.z, 0, 4); for (const q of [e.pole, ...e.bollards]) f.add('neighbour', e.id, q.x, q.z, 0, wide); }
  for (const q of FRONT_STANDS) { const { min, max, mount } = FRONT_KINDS[q.model]; if (mount === 'ground' || q.lift + min[1] < 3) f.box('neighbour', q.id, { ...q, yaw: q.turn }, min[0], max[0], min[2], max[2], MIN_PROP_CLEARANCE_M); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); half(q.id, { ...q, yaw: q.turn }, w, d, MIN_PROP_CLEARANCE_M); }
  // The statue of the tiger stands on two steps of granite.
  for (const q of HERO_STANDS) if (q.fixedY === null) half(q.id, { ...q, yaw: q.turn }, q.base === 'plinth' ? 3.2 : 1.2, q.base === 'plinth' ? 3.2 : 0.8);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; half(q.kind, q, foot[0]!, foot[1]!, MIN_PROP_CLEARANCE_M); }
  for (const q of beophu.STANDS) { const [a, b, c, d] = beophu.boxOf(q); f.box('neighbour', q.id, { x: q.x, z: q.z, yaw: q.turn }, a, b, c, d, MIN_PROP_CLEARANCE_M); }
  for (const q of UMBRELLA_STAND_SITES) f.add('neighbour', q.id, q.x, q.z, 0.4, 1.2);
  // The box around the long wall beside 안암로 also holds the ground before and behind it.
  for (const g of GATE_SITES) if (g.id !== 'anam_wall') { const [x0, x1, z0, z1] = g.footprint as [number, number, number, number]; f.box('neighbour', 'gate ' + g.id, { x: g.origin[0]!, z: g.origin[2]!, yaw: g.yaw }, x0, x1, z0, z1, MIN_PROP_CLEARANCE_M); }
}

/** Places that answer E, courses, delivery points, animals, and every point of the missions, events and activities. */
function addSpots(f: Field): void {
  const put = (source: string, list: readonly { readonly id: string; readonly at: readonly number[] }[], gap = MIN_SPOT_CLEARANCE_M): void => { for (const q of list) f.add('spot ' + source, q.id, q.at[0]!, q.at[1]!, 0, gap); };
  const flat = (list: readonly { readonly id: string; readonly x: number; readonly z: number }[]): { id: string; at: P2 }[] => list.map((q) => ({ id: q.id, at: [q.x, q.z] }));
  put('interaction', allInteractionPoints()); put('job', [...JOB_SPOTS, ...PRESS_SITES]); put('sport', SPORT_SPOTS.map((q) => ({ id: q.title, at: q.at }))); put('badge', TIGER_BADGES); put('trap', SPEED_TRAPS.map((q) => ({ id: q.id, at: q.pole })));
  put('quiz', QUIZ_SPOTS); put('shuttle', SHUTTLE_STOPS); put('photo', ANAM_12_LANDMARKS); put('delivery', [...PICKUP_HUBS, ...DROP_SPOTS]); put('run', COURSES.flatMap((c) => [{ id: c.id + ' start', at: c.start }, ...c.checkpoints.map((q) => ({ id: c.id + ' ' + q.name, at: q.at }))]));
  put('view', flat(VIEW_SITES)); put('board', flat(BOARD_SITES)); put('stall', flat(STALL_SITES)); put('tent', flat(FAIR_SITES)); put('clock', flat(CLOCK_SITES)); put('stage', flat(BUSKING_SITES)); put('panel', flat(HISTORY_SITES)); put('cats', flat(CAT_SITES)); put('lost', flat(LOST_ITEMS)); put('taxi', TAXI_STOPS); put('arch', flat(PHOTO_FRAME_SITES)); put('bikes', flat(BIKE_STATIONS));
  put('animal', allHabitatSpots()); put('tiger', TIGER_SITES); put('cheer', [{ id: '', at: CHEER_SPOT }]);
  for (const d of DOG_SPECS) put('dog', [d.home, ...d.patrol].map((q) => ({ id: d.id, at: q })), 1.2);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((n) => { const u = new URL(n, dir); return statSync(u).isDirectory() ? walk(new URL(n + '/', dir)) : n.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let points = 0;
  const dig = (o: unknown, file: string, id: string): void => {
    if (!o || typeof o !== 'object') return;
    // Things to use have fixed places in these files; the rest are marks of missions that people pass.
    const q = o as { x?: unknown; z?: unknown }, gap = /^(map|ku_activities|activities|world_events)\.json/.test(file) && !/litter|rides|speedTraps/.test(id) ? 2.5 : MIN_MODULE_CLEARANCE_M;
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
  // Half of a bus, and 0.75 m of air.
  // The courses of anam_drift_zones: a point of the roadway with its width.
  for (const q of DRIFT_ZONES) for (const [x, z, width] of q.points) f.add('drift course', q.id, x, z, width / 2, MIN_ROAD_CLEARANCE_M);
  for (const r of routes) { for (const p of r.points) f.add('bus line', r.spec.id, p.x, p.z, 1.25, 0.75); for (const q of r.stops) f.add('bus stop', q.name, q.x, q.z, 0, 4); }
}

/** Modules that draw something without their files. */
const DRAWN: readonly (readonly [string, ModuleFactory])[] = [
  ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments], ['campus_flora', campusFlora], ['campus_festival', campusFestival],
  ['landmark_craft', landmarkCraft], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft], ['road_craft', roadCraft], ['anam_signage_craft', anamSignageCraft],
  ['world_interactions', worldInteractions], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps], ['campus_clocks', campusClocks], ['anam_alley_craft', anamAlleyCraft],
  ['anam_bus_shelters', anamBusShelters], ['campus_viewpoints', campusViewpoints], ['night_campus', nightCampus], ['campus_arch_detail', campusArchDetail],
  ['campus_club_fair', campusClubFair], ['anam_cafe_patios', anamCafePatios], ['campus_bike_stations', campusBikeStations], ['anam_subway_craft', anamSubwayCraft],
  ['campus_busking', campusBusking], ['campus_history_walk', campusHistoryWalk], ['campus_cat_shelters', campusCatShelters], ['anam_v4_props_b2', anamV4PropsB2],
  ['campus_running_club', campusRunningClub], ['campus_shuttle_travel', campusShuttleTravel], ['anam_delivery_express', anamDeliveryExpress],
  ['anam_drift_zones', anamDriftZones], ['campus_hidden_tigers', campusHiddenTigers], ['anam_night_lanterns', anamNightLanterns], ['campus_sports_craft', campusSportsCraft],
  ['anam_street_banners', anamStreetBanners], ['anam_street_murals', anamStreetMurals], ['anam_rooftop_signs', anamRooftopSigns], ['anam_smart_crosswalks', anamSmartCrosswalks], ['campus_autumn_carpet', campusAutumnCarpet],
  ['campus_art_sculptures', campusArtSculptures], ['campus_photo_frames', campusPhotoFrames], ['campus_poster_pillars', campusPosterPillars], ['ku_ceremonial_flags', kuCeremonialFlags], ['ku_college_monoliths', kuCollegeMonoliths], ['campus_lost_and_found', campusLostAndFound], ['anam_taxi_dispatch', anamTaxiDispatch],
];
/** What these lay on the ground counts as well, however flat it is: paint, LED strips and leaves. */
const FLAT: Readonly<Record<string, number>> = { road_craft: MIN_ROAD_CLEARANCE_M, anam_smart_crosswalks: MIN_PROP_CLEARANCE_M, campus_autumn_carpet: 0.2 };
async function addDrawn(f: Field, world: WorldQuery): Promise<void> {
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), ground = (x: number, z: number): number => world.terrainHeight(x, z);
  for (const [name, create] of DRAWN) {
    const h = harness('missing');
    // Culling must not hide anything from this test.
    h.camera.position.set(Number.NaN, 20, Number.NaN);
    const mod: GameModule = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    // Garlands and signs hang above.
    const gap = FLAT[name] ?? MIN_MODULE_CLEARANCE_M, keep = (over: number): boolean => over <= 3.1 && (over >= 0.06 || (name in FLAT && over > -1));
    let triangles = 0;
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const ball = new Sphere();
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        triangles += (list?.count ?? points.count) / 3;
        const { center: c, radius: r } = ball.copy(g.boundingSphere!).applyMatrix4(m);
        if (Number.isFinite(r) && !f.watches(c.x - r, c.x + r, c.z - r, c.z + r)) continue;
        for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          f.triangle('module', name, ...corners, gap, keep, ground);
        }
      }
    });
    assert.ok(triangles >= 20, name + ' drew ' + triangles + ' triangles');
    mod.dispose?.();
  }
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
    const b = readFileSync(u), raw = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, [nv, nf] = new Uint32Array(raw, 0, 2) as unknown as [number, number];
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

async function fieldAround(m: RealMap, watched: readonly Disc[]): Promise<{ field: Field; collisionFiles: number; modelFiles: number }> {
  const field = new Field(watched), chunks = new Set<string>();
  for (const [x, z, r] of watched) for (let a = -r - 14; a <= r + 14; a += 14) for (let b = -r - 14; b <= r + 14; b += 14) chunks.add(chunkOf(x + a, z + b));
  addCity(field, m, chunks); addNeighbours(field); addSpots(field); addBuses(field, m.world);
  await addDrawn(field, m.world);
  const marks = await landmarks();
  for (const l of marks) for (const a of l.anchors ?? []) if (a.kind === 'door') field.add('door', l.id + '.' + a.id, ...at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!), 0, MIN_DOOR_CLEARANCE_M);
  return { field, collisionFiles: await addCollision(field, m.world), modelFiles: await addModels(field, m.world) };
}

/** Outdoor floors of the landmarks: they lie on another height than the terrain, and people walk on them. */
interface Floor { readonly id: string; readonly y: number; readonly ring: Ring }
async function floorsOf(): Promise<Floor[]> {
  const medice = map ? mediceSites().flatMap((q) => placeSite(map.world, q).floors.map((l) => ({ id: q.id + '.' + l.id, y: l.y, ring: l.ring as unknown as Ring }))) : [];
  return medice.concat((await landmarks()).flatMap((l) => (l.floors ?? []).map((q) => ({ id: l.id + '.' + q.id, y: q.y + l.origin[1]!, ring: q.ring.map(([x, z]) => at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x!, z!)) }))));
}
const FLOORS = await floorsOf();

/** Distance from the outline to the nearest entrance of a building of the city. */
function doorDistance(c: CityIndex, s: PropSite, body: readonly P2[]): number {
  let least = Infinity;
  for (const f of c.footprints.in(s.x - 16, s.z - 16, s.x + 16, s.z + 16)) for (const d of doorways(c, f)) for (const [x, z] of body) {
    const dx = x - d.f.x, dz = z - d.f.z, u = dx * d.f.rx + dz * d.f.rz, w = dx * d.f.nx + dz * d.f.nz;
    if (w > -1) least = Math.min(least, Math.hypot(Math.max(0, d.u0 - u, u - d.u1), Math.max(0, w)));
  }
  return least;
}

/** Everything on the map that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(m: RealMap, s: PropSite): string[] {
  const out: string[] = [], cloth = s.kind === 'shade_canopy', body = plan(s, cloth ? 0.2 : 0.1), slab = slabOf(s), { file, world } = m;
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null))) out.push('inside a building');
  // The cities also know the buildings of the shop survey, where that is there.
  const rings: Ring[] = [...m.cities.flatMap((c) => c.footprints.in(s.x - 8, s.z - 8, s.x + 8, s.z + 8).map((f) => f.ring)), ...file.buildings.filter((b) => closeTo(s, b.ring)).map((b) => b.ring)];
  if (rings.some((r) => body.some(([x, z]) => ringDistance(x, z, r) < (cloth ? CLOTH_WALL_CLEARANCE_M : MIN_WALL_CLEARANCE_M)) || slab.some(([x, z]) => ringDistance(x, z, r) < MIN_WALL_CLEARANCE_M))) out.push('at a wall');
  const drive = [...nearWays(s, m.drive, 9), ...nearWays(s, m.lanes, 9)];
  if (body.some(([x, z]) => edgeOf(drive, x, z) < MIN_ROAD_CLEARANCE_M || m.cities.some((c) => c.roadEdge(x, z) < MIN_ROAD_CLEARANCE_M))) out.push('on the carriageway');
  if (nearWays(s, m.walks, 9).some((q) => toLine(s, q.a, q.b) < (cloth ? CLOTH_WALK_LINE_CLEARANCE_M : MIN_WALK_LINE_CLEARANCE_M) || slab.some(([x, z]) => segmentDistance(x, z, q.a, q.b) < MIN_WALK_LINE_CLEARANCE_M))) out.push('on a walking line');
  const crossings = nearWays(s, m.crossings, 9), stairs = nearWays(s, m.stairs, 9);
  if (body.some(([x, z]) => edgeOf(crossings, x, z) < MIN_CROSSING_CLEARANCE_M)) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (m.wet.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (body.some(([x, z]) => edgeOf(stairs, x, z) < MIN_STAIR_CLEARANCE_M || m.cities.some((c) => onSteps(c, x, z, MIN_STAIR_CLEARANCE_M)) || ['stairs', 'water', 'indoor', 'ice'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('on stairs');
  if (body.some(([x, z]) => m.cities.some((c) => beforeDoor(c, x, z, 0.3))) || m.cities.some((c) => doorDistance(c, s, body) < MIN_DOOR_CLEARANCE_M)) out.push('before a door');
  if (file.areas.some((a) => TAKEN.has(a.kind) && a.name !== '자연계 중앙광장' && closeTo(s, a.ring) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch, a building site or in a parking bay');
  // Passages below the lawn are in nobody's way.
  if (FLOORS.some((q) => q.y > world.terrainHeight(s.x, s.z) - 1.5 && closeTo(s, q.ring, 5) && body.some(([x, z]) => inRing(x, z, q.ring)))) out.push('on a floor of a landmark');
  return out;
}
/** The map calls the paved plaza of the science campus 'bleachers'; its real steps are in FLOORS and in the collision mesh. */
const TAKEN: ReadonlySet<string> = new Set(['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground']);

/** How a prop lies on the drawn ground: the relief below its slab, how much it leans, how far it floats or sinks, the paving under its whole outline, and the least height below a cloth. */
interface Lie { readonly relief: number; readonly tilt: number; readonly float: number; readonly buried: number; readonly step: number; readonly lift: number; readonly room: number; readonly materials: ReadonlySet<string> }
function lieOf(m: RealMap, ix: CityIndex, s: PropSite): Lie | null {
  const matrix = seat(m.world, s);
  if (!matrix) return null;
  const { half, back, front } = PROPS[s.kind].base, up = new Vector3().setFromMatrixColumn(matrix, 1), materials = new Set<string>(), p = new Vector3();
  let low = Infinity, high = -Infinity, less = Infinity, most = -Infinity, float = -Infinity, buried = -Infinity, room = Infinity;
  // The slab, every 4 cm.
  const nu = Math.ceil((2 * half) / 0.04), nv = Math.ceil((front - back) / 0.04);
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) {
    p.set(half * ((2 * i) / nu - 1), 0, back + ((front - back) * k) / nv).applyMatrix4(matrix);
    const g = drawnAt(m, ix, p.x, p.z), y = m.world.ground(p.x, p.z)?.y;
    if (!g || y === undefined) return null;
    materials.add(g.material);
    [low, high, less, most] = [Math.min(low, g.y), Math.max(high, g.y), Math.min(less, g.y - y), Math.max(most, g.y - y)];
    [float, buried] = [Math.max(float, p.y - g.y), Math.max(buried, g.y - p.y)];
  }
  // The rest of the outline.
  for (const [x, z] of plan(s)) {
    const g = drawnAt(m, ix, x, z), y = m.world.ground(x, z)?.y;
    if (!g || y === undefined) return null;
    materials.add(g.material);
    [less, most, room] = [Math.min(less, g.y - y), Math.max(most, g.y - y), Math.min(room, matrix.elements[13]! + CANOPY_HEADROOM_M - g.y)];
  }
  return { relief: high - low, tilt: Math.hypot(up.x, up.z) / up.y, float, buried, step: most - less, lift: (most + less) / 2, room, materials };
}
/** The point of a walking line that is nearest to a prop, and how far away it is. */
function nearestWalk(m: RealMap, s: Pick<PropSite, 'x' | 'z'>): { x: number; z: number; d: number } {
  let best = { x: 0, z: 0, d: Infinity };
  for (const { a, b } of m.walks) {
    const dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((s.x - a[0]) * dx + (s.z - a[1]) * dz) / q)) : 0, x = a[0] + t * dx, z = a[1] + t * dz, d = Math.hypot(s.x - x, s.z - z);
    if (d < best.d) best = { x, z, d };
  }
  return best;
}

/** What is in the way within 1.8 m before the front that people use. A canopy has no front. */
function beforeFront(m: RealMap, s: PropSite): string[] {
  if (s.kind === 'shade_canopy') return [];
  const out = new Set<string>(), y0 = m.world.ground(s.x, s.z)!.y, drive = nearWays(s, m.drive, 10), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 10)).map((h) => h.ring);
  const things = [...LAYOUT(m).trees.map((t) => [t.x, t.z, 0.35] as const), ...LAYOUT(m).props.map((p) => [p.x, p.z, 0.3] as const)].filter(([x, z]) => Math.hypot(x - s.x, z - s.z) < 10);
  ahead(s, MIN_PASSAGE_M, (x, z) => {
    if (m.cities.some((c) => c.buildingAt(x, z) !== null) || m.world.buildingAt(x, z) !== null) out.add('a wall');
    if (onSteps(m.ix, x, z, 0) || rings.some((r) => inRing(x, z, r))) out.add('an opening, water or stairs');
    if (things.some(([a, b, r]) => Math.hypot(a - x, b - z) <= r)) out.add('a tree or pole');
    if (!(Math.abs((m.world.ground(x, z)?.y ?? Infinity) - y0) < 0.35)) out.add('a step');
    // The driver of a car stands beside it, never on the carriageway.
    if (edgeOf(drive, x, z) <= 0) out.add('the carriageway');
  });
  return [...out];
}
let layout_: ReturnType<typeof planLayout> | null = null;
const LAYOUT = (m: RealMap): ReturnType<typeof planLayout> => (layout_ ??= planLayout(m.ix));

/** Parts into which a prop cuts free ground, wide enough for a passage of 1.8 m, that was one before. */
function cuts(m: RealMap, s: PropSite): number {
  const STEP = 0.25, REACH = 11, half = MIN_PASSAGE_M / 2, n = Math.round((2 * REACH) / STEP) + 1, x0 = s.x - REACH, z0 = s.z - REACH, before = new Uint8Array(n * n), after = new Uint8Array(n * n);
  const rings: Ring[] = [...m.ix.footprints.in(x0 - 1, z0 - 1, s.x + REACH + 1, s.z + REACH + 1).map((f) => f.ring), ...[...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, REACH + 1)).map((h) => h.ring)];
  const drive = nearWays(s, m.drive, REACH + 2), round = [...LAYOUT(m).trees.map((t) => [t.x, t.z, 0.35]), ...LAYOUT(m).props.map((p) => [p.x, p.z, 0.3])].filter(([x, z]) => Math.abs(x! - s.x) < REACH + 2 && Math.abs(z! - s.z) < REACH + 2);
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
  if (seen.size === 0) return Infinity;
  // A strip of less than 2 m2 between a prop and a kerb leads nowhere and is no way.
  return Math.max(...[...seen.values()].map((q) => [...q.values()].filter((cells) => cells * STEP * STEP > 2).length));
}

// ---- the catalogue

const LISTS = [BOOK_RETURN_SITES, REPAIR_STAND_SITES, SHADE_CANOPY_SITES, EV_CHARGER_SITES] as const;

test('01. the catalogue holds four return boxes, six repair stands, six canopies and four chargers with finite numbers and names of their own', () => {
  assert.deepEqual([...LISTS.map((l) => l.length), PROP_SITES.length], [4, 6, 6, 4, 20]);
  assert.deepEqual([new Set(PROP_SITES.map((s) => s.id)).size, new Set(PROP_SITES.map((s) => s.label)).size], [20, 20]);
  LISTS.forEach((l, i) => { for (const s of l) assert.equal(s.kind, PROP_KINDS[i]); });
  for (const s of PROP_SITES) {
    assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI, s.id);
    assert.ok(s.id.startsWith(s.kind + '_') && /[가-힣]/.test(s.label) && [0, PLAZA_LIFT_M, PAVEMENT_LIFT_M].includes(s.lift), s.id);
  }
});

test('02. assets, sizes and slabs are the ones of the models', () => {
  assert.deepEqual(ASSETS, ['props.ku_library_book_return_box', 'props.ku_campus_bike_repair_stand', 'props.ku_anam_crosswalk_shade_canopy', 'props.ku_campus_ev_charger']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[0.745, 1.35, 0.759], [0.659, 1.45, 0.899], [2.601, 2.8, 2.601], [1.15, 1.75, 0.621]]);
  for (const k of PROP_KINDS) { const { base: b, width: w, depth: d } = PROPS[k]; assert.ok(b.half <= w / 2 + 0.001 && b.front <= d / 2 + 1e-9 && -b.back <= d / 2 + 1e-9 && b.front > 0 && b.back < 0, k); }
  assert.deepEqual(PROP_KINDS.filter((k) => PROPS[k].footing === 'upright'), ['shade_canopy'], 'a mast stands plumb');
});

const noProps = PROP_KINDS.every((k) => existsSync(asset(PROPS[k].asset.replace('.', '/') + '.glb'))) ? false : 'public/assets/props is not there';
test('03. all eight deployed files have the size that the catalogue says, stand on y = 0, are centred and are one mesh each', { skip: noProps }, async () => {
  const manifest = JSON.parse(readFileSync(asset('props/manifest.json'), 'utf8')) as { id: string; url: string; lods?: { url: string }[] }[], p = new Vector3();
  let files = 0;
  for (const k of PROP_KINDS) {
    const entry = manifest.find((e) => e.id === PROPS[k].asset), { width, height, depth, base } = PROPS[k];
    assert.ok(entry, PROPS[k].asset + ' is not in the manifest');
    for (const url of [entry.url, ...(entry.lods ?? []).map((l) => l.url)]) {
      const model = await readModel(url.replace(/^assets\//, '')), { min, max } = new Box3().setFromObject(model, true), slab = new Box3();
      let meshes = 0, radius = 0, eaves = Infinity, reach = -Infinity;
      model.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        meshes++;
        const points = (o.geometry as BufferGeometry).getAttribute('position');
        for (let i = 0; i < points.count; i++) {
          p.fromBufferAttribute(points, i).applyMatrix4(o.matrixWorld);
          const r = Math.hypot(p.x, p.z);
          radius = Math.max(radius, r);
          if (p.y < 0.03) slab.expandByPoint(p);
          if (r > 0.6) eaves = Math.min(eaves, p.y);
          if (p.y > 1.2) reach = Math.max(reach, p.z);
        }
      });
      files++;
      assert.equal(meshes, 1, url);
      assert.ok(Math.abs(min.y) < 0.001 && Math.abs(max.x + min.x) < 0.002 && Math.abs(max.z + min.z) < 0.002, url + ' is not centred on the ground');
      for (const [got, want] of [[max.x - min.x, width], [max.y, height], [max.z - min.z, depth]] as const) assert.ok(Math.abs(got - want) < 0.001, url + ' measures ' + got.toFixed(4) + ', the catalogue says ' + want);
      for (const [got, want] of [[slab.min.x, -base.half], [slab.max.x, base.half], [slab.min.z, base.back], [slab.max.z, base.front]] as const) assert.ok(Math.abs(got - want) < 0.002, url + ' has its slab at ' + got.toFixed(4) + ', the catalogue says ' + want);
      // The cloth is above the heads, and its circle holds all of it.
      if (k === 'shade_canopy') assert.ok(eaves >= CANOPY_HEADROOM_M && radius <= CLOTH_RADIUS_M, url + ' ' + eaves + ' ' + radius);
      // The arms on which a bicycle hangs reach out to the front, past the slab.
      if (k === 'repair_stand') assert.ok(reach > base.front + 0.2, url + ' has its arms at ' + reach);
    }
  }
  assert.equal(files, 8);
});

test('04. points follow the turn of three.js, and fronts look along +z', () => {
  const p = new Vector3();
  for (const s of PROP_SITES) {
    p.set(0.7, 0, -1.3).applyMatrix4(new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z));
    for (const [x, z] of [pointOf(s, 0.7, -1.3), at(s, 0.7, -1.3)]) assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, s.id);
    const [fx, fz] = at({ x: 0, z: 0, yaw: s.yaw }, 0, 1);
    assert.ok(Math.hypot(fx - Math.sin(s.yaw), fz - Math.cos(s.yaw)) < 1e-9, s.id);
  }
});

// ---- the spots on the map

const stripsOf = (id: string): Ring[] => CROSSWALK_SITES.filter((q) => q.id === id).flatMap((q) => q.strips.map((p) => [p]));
onMap('05. every prop stands near the place it is named after', ({ file }) => {
  const house = (name: string): Ring[] => file.buildings.filter((b) => b.name === name).map((b) => b.ring), area = (name: string): Ring[] => file.areas.filter((a) => a.name === name).map((a) => a.ring);
  const exits = (station: string): Ring[] => EXIT_SITES.filter((e) => e.station === station).map((e) => [[e.stairs.x, e.stairs.z]]);
  const anchors: Readonly<Record<PropZone, readonly [Ring[], number]>> = {
    central_library: [house('중앙도서관'), 10], science_library: [house('과학도서관'), 4], law_library: [house('해송법학도서관'), 12], samsung_hall: [house('백주년기념삼성관'), 7],
    anam_station: [exits('anam'), 40], main_gate: [house('고려대학교 정문'), 36], korea_univ_station: [exits('korea_univ'), 16], hana_square: [area('Hana Square 광장'), 30], hospital: [[...house('고려대학교 안암병원'), ...stripsOf('anam_hospital_gate')], 35],
    law_back: [file.roads.filter((r) => r.name === '종암로5길' && r.drive).flatMap((r) => r.pts.map((p) => [p])), 20], anam_ogeori: [stripsOf('anam_ogeori_north'), 8], beophu: [stripsOf('beophu_alley'), 7],
    alumni_hall: [house('교우회관'), 5], business: [area('경영대학 광장'), 20], science_campus: [area('Hana Square 광장'), 40], hospital_parking: [house('안암병원 장례식장'), 8],
  };
  for (const s of PROP_SITES) {
    const [rings, reach] = anchors[s.zone];
    assert.ok(rings.length > 0, 'the map lost ' + s.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(s.x, s.z, r) : Math.hypot(r[0]![0]! - s.x, r[0]![1]! - s.z))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('06. no outline touches a building, a doorway, a carriageway, a walking line, a crossing, an opening, water, stairs, a parking bay, a sports ground or a floor of a landmark', (m) => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && MIN_DOOR_CLEARANCE_M >= 3.5 && MIN_WALK_LINE_CLEARANCE_M >= MIN_PASSAGE_M / 2 && MIN_ROAD_CLEARANCE_M >= 0.6 && CLOTH_WALL_CLEARANCE_M >= 0.6 && CLOTH_WALK_LINE_CLEARANCE_M > 0);
  // The slab lies so far inside the circle of the cloth that people pass beside it even where the cloth hangs over their way.
  assert.ok(CLOTH_RADIUS_M - PROPS.shade_canopy.base.half * Math.SQRT2 + CLOTH_WALK_LINE_CLEARANCE_M >= MIN_PASSAGE_M / 2);
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.stairs.length > 50 && m.walks.length > 1000 && m.lanes.length > 1000 && FLOORS.length > 100);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
});

onMap('07. mutants: these checks notice a bad spot of every kind', (m) => {
  const put = (x: number, z: number, kind: PropKind, yaw = 0): string[] => problems(m, { ...PROP_SITES[0]!, kind, x, z, yaw });
  const door = m.cities[0]!.footprints.in(-900, -500, 300, 700).flatMap((f) => doorways(m.cities[0]!, f))[0]!, middle = (door.u0 + door.u1) / 2;
  for (const kind of PROP_KINDS) {
    assert.ok(put(...middleOf(m.file.buildings.find((b) => b.id === '183068872')!.ring), kind).includes('inside a building'), kind);
    assert.ok(put(...(m.file.buildings.find((b) => b.id === '183068872')!.ring[0] as unknown as P2), kind).includes('at a wall'), kind);
    assert.ok(put(...m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]! as unknown as P2, kind).includes('at an opening'), kind);
    assert.ok(put(...m.wet[0]!.ring[0]! as unknown as P2, kind).includes('at water'), kind);
    assert.ok(put(...m.crossings[0]!.a, kind).includes('on a crossing'), kind);
    assert.ok(put(...m.drive[0]!.a, kind).includes('on the carriageway'), kind);
    assert.ok(put(...m.walks[0]!.a, kind).includes('on a walking line'), kind);
    assert.ok(put(...m.stairs[0]!.a, kind).includes('on stairs'), kind);
    assert.ok(put(door.f.x + door.f.rx * middle + door.f.nx * 3, door.f.z + door.f.rz * middle + door.f.nz * 3, kind).includes('before a door'), kind);
    for (const area of ['construction', 'parking', 'parking_space']) assert.ok(put(...middleOf(m.file.areas.find((a) => a.kind === area)!.ring), kind).includes('on a pitch, a building site or in a parking bay'), kind + ' ' + area);
  }
  // Every prop moved onto the walking line before it.
  for (const s of PROP_SITES) { const w = nearestWalk(m, s); assert.ok(problems(m, { ...s, x: w.x, z: w.z }).includes('on a walking line'), s.id); }
});

/** Spots of other things onto which the mutants are moved, by the source that has to notice them. */
const LAMP = map ? [...campusLamps(map.ix)].sort((a, b) => Math.hypot(a.x + 80, a.z) - Math.hypot(b.x + 80, b.z))[0]! : { x: 0, z: 0 };
const TREE = map ? treesOf(map.ix, chunkOf(-120, -100))[0] ?? treesOf(map.ix, chunkOf(-650, 450))[0]! : { x: 0, z: 0 };
const LINE = map ? buildTransitRoutes(map.world)[0]!.points[40]! : { x: 0, z: 0 };
const BOLLARD = map ? planLayout(map.ix).props.find((p) => p.kind === 'bollard')! : { x: 0, z: 0 };
const MUTANTS: readonly (readonly [source: RegExp, x: number, z: number])[] = [
  [/^neighbour ku_plaza_props_b4\.picnic_table_01/, PLAZA_SITES[12]!.x, PLAZA_SITES[12]!.z], [/^neighbour ku_hero_props\.shuttle_bus_01/, HERO_PROP_SITES[0]!.x, HERO_PROP_SITES[0]!.z], [/^neighbour coffee_kiosk_02/, V4_SITES[1]!.x, V4_SITES[1]!.z], [/^neighbour food_truck_02/, KU_SITES[4]!.x, KU_SITES[4]!.z],
  [/^neighbour ku_campus_props_b5\.notice_kiosk_01/, B5_SITES[10]!.x, B5_SITES[10]!.z], [/^neighbour ku_campus_props_b5\.flower_planter_05/, B5_SITES[19]!.x, B5_SITES[19]!.z], [/^module campus_art_sculptures/, SCULPTURE_SITES[0]!.x, SCULPTURE_SITES[0]!.z],
  [/^neighbour flag main_gate/, FLAG_SITES[0]!.x, FLAG_SITES[0]!.z], [/^module ku_ceremonial_flags/, FLAG_SITES[1]!.x, FLAG_SITES[1]!.z], [/^neighbour stone central_library/, MONOLITH_SITES[0]!.x, MONOLITH_SITES[0]!.z], [/^module ku_college_monoliths/, MONOLITH_SITES[10]!.x, MONOLITH_SITES[10]!.z],
  [/^neighbour pillar business_plaza/, PILLAR_SITES[4]!.x, PILLAR_SITES[4]!.z], [/^module campus_poster_pillars/, PILLAR_SITES[0]!.x, PILLAR_SITES[0]!.z], [/^neighbour arch hana_square/, PHOTO_FRAME_SITES[3]!.x, PHOTO_FRAME_SITES[3]!.z], [/^module campus_photo_frames/, PHOTO_FRAME_SITES[0]!.x, PHOTO_FRAME_SITES[0]!.z],
  [/^neighbour station /, BIKE_STATIONS[0]!.x, BIKE_STATIONS[0]!.z], [/^module campus_bike_stations/, BIKE_STATIONS[3]!.x, BIKE_STATIONS[3]!.z], [/^neighbour strip main_gate/, ...CROSSWALK_SITES[0]!.strips[0]], [/^module anam_smart_crosswalks/, ...CROSSWALK_SITES[4]!.strips[0]],
  [/^neighbour leaves /, ...CARPET_SITES[2]!.patches[0]!], [/^module campus_autumn_carpet/, ...CARPET_SITES[12]!.patches[0]!], [/^neighbour taxi sign hana_square/, ...TAXI_STOPS[4]!.sign], [/^spot lost economics_book/, LOST_ITEMS[2]!.x, LOST_ITEMS[2]!.z],
  [/^neighbour taxi_05/, FLEET_SITES[4]!.x, FLEET_SITES[4]!.z], [/^neighbour stage minju_square/, BUSKING_SITES[0]!.x, BUSKING_SITES[0]!.z], [/^neighbour cats aegineung/, CAT_SITES[0]!.x, CAT_SITES[0]!.z], [/^neighbour panel science/, HISTORY_SITES[5]!.x, HISTORY_SITES[5]!.z],
  [/^neighbour tent /, FAIR_SITES[0]!.x, FAIR_SITES[0]!.z], [/^neighbour stall /, STALL_SITES[0]!.x, STALL_SITES[0]!.z], [/^neighbour terrace /, TERRACE_SITES[0]!.x, TERRACE_SITES[0]!.z], [/^module anam_cafe_patios/, PATIO_SITES[0]!.x, PATIO_SITES[0]!.z],
  [/^module anam_bus_shelters/, SHELTER_SITES[0]!.x, SHELTER_SITES[0]!.z], [/^module campus_clocks/, CLOCK_SITES[0]!.x, CLOCK_SITES[0]!.z], [/^module campus_viewpoints/, VIEW_SITES[0]!.x, VIEW_SITES[0]!.z], [/^module campus_boards/, BOARD_SITES[0]!.x, BOARD_SITES[0]!.z],
  [/^spot delivery hana_square/, ...DROP_SPOTS[6]!.at], [/^spot run plaza_loop start/, ...COURSES[0]!.start], [/^spot shuttle main_gate/, ...SHUTTLE_STOPS[0]!.at], [/^spot quiz /, ...QUIZ_SPOTS[0]!.at], [/^bus line ku_shuttle/, LINE.x, LINE.z],
  [/^city lamp/, LAMP.x, LAMP.z], [/^city (?:tree|prop)/, TREE.x, TREE.z], [/^city prop bollard/, BOLLARD.x, BOLLARD.z],
];
/** A corner of the main building of 안암병원. */
const HOSPITAL: P2 = map && mediceSites().length > 0 ? ((q) => at({ x: q.origin[0], z: q.origin[1], yaw: q.yaw }, ...(q.footprint[9]! as [number, number])))(mediceSites()[0]!) : [0, 0];
const watched: readonly Disc[] = [...PROP_SITES.map((s) => [s.x, s.z, 9] as const), ...MUTANTS.map(([, x, z]) => [x, z, 3] as const), [-672, 518, 5], [...HOSPITAL, 4], [-10, 20, 5]];
const around = map ? await fieldAround(map, watched) : null;

onMap('08. trees, lamps, poles, bollards, beds, stops, forty-six modules, every placement of the neighbours, every place that answers E, the missions and the bus lines stay clear', () => {
  assert.ok(MIN_PROP_CLEARANCE_M >= 0.8 && MIN_MODULE_CLEARANCE_M >= 1.5 && MIN_SPOT_CLEARANCE_M >= 3.5 && MIN_MONOLITH_CLEARANCE_M >= 2.5);
  assert.equal(DRAWN.length, 46);
  for (const source of ['city tree', 'city crown', 'city prop', 'city furniture', 'city lamp', 'neighbour', 'module', 'content', 'spot bikes', 'bus line']) assert.ok((around!.field.met.get(source) ?? 0) > 0, 'no ' + source + ' near any prop: the check would be empty');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => !/^(?:collision|model) /.test(q)), [], s.id);
});

onMap('09. mutants: a prop that is moved onto a neighbour is noticed, whatever kind it has and whichever of the forty-three neighbours it is', () => {
  assert.equal(MUTANTS.length, 43);
  for (const [source, x, z] of MUTANTS) for (const kind of PROP_KINDS) {
    const found = around!.field.against({ ...PROP_SITES[0]!, kind, x, z });
    assert.ok(found.some((q) => source.test(q)), kind + ' on ' + source + ' finds only ' + found.slice(0, 6).join(', '));
  }
  // Only the cloth of a canopy is high enough to meet the crown of a tree.
  const [tree, reach] = map!.ix ? [...treesOf(map!.ix, chunkOf(TREE.x, TREE.z))].map((t) => [t, crownReach(t.name, t.scale)] as const).find(([t, r]) => r > 0.5 && t.x === TREE.x)! : [TREE, 0];
  const beside = (kind: PropKind): PropSite => ({ ...PROP_SITES[0]!, kind, x: tree.x + reach, z: tree.z });
  assert.ok(around!.field.against(beside('shade_canopy')).some((q) => q.startsWith('city crown')));
  assert.ok(!around!.field.against(beside('book_return')).some((q) => q.startsWith('city crown')));
});

/** Modules of the game that put nothing on open ground where a prop could stand, and why. */
const NOTHING_THERE: Readonly<Record<string, string>> = {
  interior_life: 'rooms', skyline_craft: 'roofs', campus_skies: 'the sky', anam_atmosphere: 'air', campus_living_fx: 'air', drift_fx: 'smoke behind a car', mission_beacons: 'marks of the missions, whose points come from public/content',
  world_impacts: 'its things are in planLayout', campus_transit: 'its lines and stops are in buildTransitRoutes', weather_life: 'its umbrella stands are known by their sites, the rest is weather', photo_challenge: 'its spots', tiger_badges: 'its spots', campus_quiz: 'its spots', campus_jobs: 'its spots', campus_sports: 'its spots', campus_codex: 'a book',
  dynamic_events: 'points of public/content', ku_activities: 'points of public/content', npc_interactions: 'people',
};
/** Modules whose buildings and stands are known by their collision meshes, models and published stands. */
const BUILT: readonly string[] = [
  'campus', 'medice', 'anam_interiors', 'biz_inchon', 'posco_lib', 'sk_samsung', 'media_jeonggyeong', 'piville', 'hana_sci', 'science_plaza', 'tripo_heroes', 'chamsari_life', 'anam_front_district', 'campus_gates', 'beophu_district', 'humanities_hall', 'hospital_district', 'anam_parked_fleet', 'ku_signature_props', 'ku_plaza_props_b4', 'ku_campus_props_b5', 'ku_hero_props',
];
test('10. every module that src/app/modules.ts starts has been looked at', (t) => {
  const started_ = [...text('src/app/modules.ts').matchAll(/from '\.\.\/(?:places|gameplay)\/(\w+)\/module\.ts'/g)].map((q) => q[1]!).filter((n) => n !== MODULE_NAME), known = new Set([...DRAWN.map(([n]) => n), ...BUILT, ...Object.keys(NOTHING_THERE)]);
  assert.ok(started_.length >= 80, started_.length + ' modules');
  for (const n of ['ku_plaza_props_b4', 'ku_hero_props', 'anam_v4_props_b2', 'ku_signature_props', 'ku_ceremonial_flags', 'ku_college_monoliths', 'campus_poster_pillars', 'campus_photo_frames', 'campus_bike_stations', 'anam_smart_crosswalks', 'campus_autumn_carpet', 'ku_campus_props_b5', 'campus_art_sculptures']) assert.ok(known.has(n) && !(n in NOTHING_THERE) && started_.includes(n), n);
  for (const n of known) assert.ok(started_.includes(n), n + ' is not in the game any more');
  // A module that comes later has to keep clear of this one, so it is named here but does not fail this test.
  for (const n of started_) if (!known.has(n)) t.diagnostic(n + ' came later and is not compared');
});

const noMeshes = map && around!.collisionFiles > 0 && around!.modelFiles > 0 ? false : 'the models of public/assets are not there';
test('11. no model and no collision mesh of a landmark reaches an outline, not even where the terrain looks empty', { skip: noMeshes }, () => {
  assert.ok(around!.collisionFiles >= 41 && around!.modelFiles >= 25, around!.collisionFiles + ' and ' + around!.modelFiles + ' files');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => /^(?:collision|model) /.test(q)), [], s.id);
  // The green roof of 자연계 중앙광장 rises from flat terrain that is free on every map.
  for (const kind of PROP_KINDS) { const found = around!.field.against({ ...PROP_SITES[0]!, kind, x: -672, z: 518 }); for (const source of ['collision', 'model']) assert.ok(found.some((q) => q.startsWith(source + ' science_plaza')), kind + ' ' + source); }
  // The hospital has a model without a collision mesh.
  for (const kind of PROP_KINDS) assert.ok(around!.field.against({ ...PROP_SITES[0]!, kind, x: HOSPITAL[0], z: HOSPITAL[1] }).some((q) => q.startsWith('model medice-hospital')), kind);
});

onMap('12. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
  for (const s of PROP_SITES) assert.ok(cuts(m, s) <= 1, s.id + ' cuts a passage into ' + cuts(m, s));
});

onMap('13. 1.8 m of open ground lie before every front', (m) => {
  for (const s of PROP_SITES) assert.deepEqual(beforeFront(m, s), [], s.id);
  const [x, z] = m.drive[0]!.a;
  assert.ok(beforeFront(m, { ...EV_CHARGER_SITES[0]!, x, z }).includes('the carriageway'));
});

onMap('14. return boxes look onto a walk, 3.5 m from every door and 2.5 m from every name stone', (m) => {
  for (const s of BOOK_RETURN_SITES) {
    const w = nearestWalk(m, s), ahead_ = ((w.x - s.x) * Math.sin(s.yaw) + (w.z - s.z) * Math.cos(s.yaw)) / w.d;
    assert.ok(ahead_ > 0.99 && w.d <= 2.5, s.id + ' looks past its walk, which is ' + w.d.toFixed(2) + ' m away');
    for (const c of m.cities) assert.ok(doorDistance(c, s, plan(s)) >= MIN_DOOR_CLEARANCE_M, s.id + ' stands before a door');
    for (const q of MONOLITH_SITES) for (let u = -1; u <= 1; u += 0.1) for (const v of [-STONE_D, STONE_D]) assert.ok(toBody(s, ...at(q, u * STONE_W, v)) >= MIN_MONOLITH_CLEARANCE_M, s.id + ' stands at the stone of ' + q.id);
  }
});

onMap('15. one repair stand stands 2.5 to 6 m from each of the six bike stations, and cyclists reach its front from a walk', (m) => {
  assert.deepEqual(REPAIR_STAND_SITES.map((s) => s.zone), BIKE_STATIONS.map((q) => q.id));
  REPAIR_STAND_SITES.forEach((s, i) => {
    let d = Infinity;
    for (let u = -1; u <= 1.001; u += 0.05) for (let v = -1; v <= 1.001; v += 0.05) d = Math.min(d, toBody(s, ...at(BIKE_STATIONS[i]!, u * STATION_W, v * STATION_D)));
    assert.ok(d >= STATION_GAP_M[0] && d <= STATION_GAP_M[1], s.id + ' is ' + d.toFixed(2) + ' m from its station');
    const [x, z] = at(s, 0, 1);
    assert.ok(nearestWalk(m, { x, z }).d <= 5, s.id + ' looks away from every walk');
  });
  assert.deepEqual([...STATION_GAP_M], [2.5, 6]);
});

onMap('16. every canopy shades the ground where people wait for a crossing, and hangs over neither the crossing nor its LED strips, bollards or carriageway', (m) => {
  for (const s of SHADE_CANOPY_SITES) {
    const crossing = Math.min(...nearWays(s, m.crossings, 12).map((q) => toLine(s, q.a, q.b) - q.half)), road = Math.min(...plan(s).map(([x, z]) => Math.min(edgeOf(nearWays(s, m.drive, 12), x, z), ...m.cities.map((c) => c.roadEdge(x, z)))));
    assert.ok(crossing >= MIN_CROSSING_CLEARANCE_M && crossing <= 4.5, s.id + ' is ' + crossing.toFixed(2) + ' m from its crossing');
    assert.deepEqual(between(around!.field, [s.x, s.z], nearestCrossing(m, s).at), [], s.id + ' is walled off from its crossing');
    assert.ok(road >= MIN_ROAD_CLEARANCE_M, s.id + ' hangs ' + road.toFixed(2) + ' m from the carriageway');
    for (const q of CROSSWALK_SITES) for (const [x, z] of q.strips) for (let u = -1; u <= 1; u += 0.05) assert.ok(toBody(s, ...at({ x, z, yaw: q.yaw }, (u * lengthOf(q.cells)) / 2, 0)) >= MIN_PROP_CLEARANCE_M, s.id + ' hangs over the strip of ' + q.id);
    for (const p of LAYOUT(m).props) if (p.kind === 'bollard') assert.ok(toBody(s, p.x, p.z) >= MIN_PROP_CLEARANCE_M, s.id + ' hangs over a bollard');
  }
  // The lawn behind the wall of the campus is 3 m from a crossing as well, but nobody who waits there gets through the wall.
  if (around!.collisionFiles > 0) assert.ok(between(around!.field, [-11.3, 21.7], nearestCrossing(m, { x: -11.3, z: 21.7 }).at).some((q) => q.endsWith('anam_wall')));
});

onMap('17. every charger stands outside the car parks, at the edge of one or beside a road, and looks at the cars', (m) => {
  const parks = m.file.areas.filter((a) => /^parking/.test(a.kind)).map((a) => a.ring);
  assert.ok(parks.length >= 40);
  for (const s of EV_CHARGER_SITES) {
    const body = plan(s), park = (x: number, z: number): number => Math.min(...parks.map((r) => ringDistance(x, z, r))), road = nearWays(s, m.drive, 14), bay = Math.min(...body.map(([x, z]) => park(x, z)));
    assert.ok(bay >= 0.1, s.id + ' stands in a car park');
    const cars = (x: number, z: number): number => Math.min(park(x, z), edgeOf(road, x, z)), front = cars(...at(s, 0, 0.31));
    assert.ok(front <= 2.6, s.id + ' is ' + front.toFixed(2) + ' m from the nearest car');
    assert.ok(cars(...at(s, 0, 0.31 + front)) < 0.12 && cars(...at(s, 0, -0.31)) > front + 0.5, s.id + ' turns its back to the cars');
  }
});

onMap('18. every outline lies on one level at the height that the city really draws, with and without the raised pavement of 참살이길', (m) => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of PROP_SITES) for (const ix of m.cities) {
    const l = lieOf(m, ix, s);
    assert.ok(l, s.id + ' stands where nothing is drawn');
    assert.ok(l.step <= 0.012, s.id + ' stands across an edge of ' + l.step.toFixed(3) + ' m');
    assert.ok(Math.abs(l.lift - s.lift) <= 0.006, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + l.lift.toFixed(3));
    for (const q of l.materials) assert.ok(PAVED.has(q) || (q === 'grass' && !(s.kind === 'ev_charger')), s.id + ' stands on ' + q);
  }
});

onMap('19. every slab touches the drawn ground within 3 cm over its whole area, nothing leans, and people walk upright below every cloth', (m) => {
  assert.ok(MAX_CONTACT_GAP_M <= 0.03 && MAX_SLOPE <= 0.05);
  const x = new Vector3(), y = new Vector3(), z = new Vector3();
  for (const s of PROP_SITES) for (const ix of m.cities) {
    const l = lieOf(m, ix, s)!, body = seat(m.world, s)!;
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && body.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(l.float <= MAX_CONTACT_GAP_M && l.buried <= MAX_CONTACT_GAP_M, s.id + ' floats ' + l.float.toFixed(3) + ' m and sinks ' + l.buried.toFixed(3) + ' m');
    assert.ok(s.kind === 'shade_canopy' ? l.tilt === 0 && l.room >= 1.85 : l.tilt <= MAX_SLOPE, s.id + ' leans ' + l.tilt.toFixed(3) + ' with ' + l.room.toFixed(2) + ' m below it');
  }
});

onMap('20. mutants: a prop on a slope, across a kerb, at another height or on a hump is noticed', (m) => {
  const bad = (s: PropSite): boolean => { const l = lieOf(m, m.ix, s); return !l || l.step > 0.012 || Math.abs(l.lift - s.lift) > 0.006 || Math.max(l.float, l.buried) > MAX_CONTACT_GAP_M || l.tilt > MAX_SLOPE; };
  for (const s of PROP_SITES) { assert.equal(bad(s), false, s.id); for (const lift of [s.lift + 0.05, s.lift - 0.05]) assert.ok(bad({ ...s, lift }), s.id + ' at another height'); }
  // The slope beside 정문, the steep yard behind 고려대역 3번 출구, the slope west of 안암역, and the edge of the raised pavement before that exit.
  for (const kind of PROP_KINDS) for (const [x, z, lift] of [[30, 5, 0], [214, -262, 0], [-473, 235, 0], [210.5, -266.5, 0.13], [210.5, -266.5, 0]] as const) assert.ok(bad({ ...PROP_SITES[0]!, kind, x, z, yaw: 0, lift }), kind + ' at ' + x + ', ' + z);
  // No plane follows a twisted ground.
  const hump = { ...m.world, ground: (x: number, z: number) => ({ y: 10 + 0.05 * Math.sign(x) * Math.sign(z), normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) } as unknown as WorldQuery, p = new Vector3();
  for (const [s] of LISTS) { const { half, front } = PROPS[s!.kind].base; p.set(half, 0, front).applyMatrix4(seat(hump, { ...s!, x: 0, z: 0, yaw: 0 })!); assert.ok(Math.abs(p.y - hump.ground(p.x, p.z)!.y) > MAX_CONTACT_GAP_M, s!.id); }
});

test('21. props keep 6 m between each other, and two of the same kind are never seen side by side', () => {
  assert.ok(MIN_OWN_CLEARANCE_M >= 6);
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) {
    for (const [x, z] of plan(b, 0.3)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
    if (a.kind === b.kind) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 60, a.id + ' and ' + b.id);
  }
});

// ---- the module

test('22. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuCampusPropsB7Module;
  assert.equal(mod.name, 'ku_campus_props_b7');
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
  const bare = new CampusPropsB7System({ scene: new Scene(), world: anyWorld });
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
  const mod = createKuCampusPropsB7({ ...h.services, input: spy('input'), hud: spy('hud'), events: spy('events'), save: spy('save') } as unknown as Services);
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
  h.camera.position.set(-712, 900, 372);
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
  h.camera.position.set(PROP_SITES[0]!.x, 20, PROP_SITES[0]!.z);
  mod.frame!.stream!(FRAME);
  const before = shown();
  assert.ok(before.length > 0 && before.length < 20);
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; mod.frame!.stream!(FRAME); assert.deepEqual(shown(), before, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('30. a frame allocates nothing', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  const body = /updateCulling\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_campus_props_b7/system.ts'))![1]!;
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
  const h = harness('ok', true), mod = createKuCampusPropsB7(h.services);
  await mod.init();
  const old = mod.system!, pending = old.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.deepEqual([old.stats().placed, h.scene.children.length], [0, 0]);
  const late = harness('ok', true), again = createKuCampusPropsB7(late.services);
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

test('33. missing ground and broken numbers leave a spot out, and every slab lies on an even slope', async () => {
  const flat = (y: number | null): WorldQuery => ({ ...slope, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    for (const s of PROP_SITES) assert.equal(seat(flat(y), s), null);
    const mod = await started(harness('ok', false, flat(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const [s] of LISTS) for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(slope, { ...s!, ...bad }), null);
  const p = new Vector3();
  for (const [s] of LISTS) assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...s!, lift: 0.13 })!).y - 12.13) < 1e-9, s!.id);
  for (const s of PROP_SITES) {
    const m = seat(slope, s)!, { half, back, front } = PROPS[s.kind].base, gaps: number[] = [];
    for (const u of [-half, 0, half]) for (const v of [back, 0, front]) { p.set(u, 0, v).applyMatrix4(m); gaps.push(p.y - slope.ground(p.x, p.z)!.y - s.lift); }
    const most = Math.max(...gaps), least = Math.min(...gaps);
    // A slab that leans lies flat on an even slope. The slab below a plumb mast is as high above the slope on one side as it is below it on the other.
    assert.ok(s.kind === 'shade_canopy' ? most < 0.01 && Math.abs(most + least) < 1e-3 : Math.max(most, -least) < 1e-3, s.id + ' lies ' + least.toFixed(4) + ' to ' + most.toFixed(4) + ' m above the slope');
  }
});

test('34. the wiring adds one import and one entry between kuHeroProps and ui, names the group for the detail warmup, and changes nothing else', () => {
  const rel = 'patches/w28_ku_campus_props_b7_wiring.patch', line = "import { createModule as kuCampusPropsB7 } from '../places/ku_campus_props_b7/module.ts';", entry = "  ['ku_campus_props_b7', always],", patch = text(rel);
  const [modules_, warmup_] = patch.split(/^(?=diff --git )/m).filter(Boolean);
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((q) => q[1]), ['src/app/modules.ts', 'src/render/detail_warmup.ts']);
  const plus = (q: string): string[] => q.split('\n').filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = (q: string): string[] => q.split('\n').filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus(modules_!).length, minus(modules_!).length], [2, 1]);
  assert.equal(plus(modules_!)[0], line);
  assert.equal(plus(modules_!)[1], minus(modules_!)[0]!.replace(' kuHeroProps, ui,', ' kuHeroProps, kuCampusPropsB7, ui,'));
  assert.notEqual(plus(modules_!)[1], minus(modules_!)[0]);
  assert.deepEqual([plus(warmup_!), minus(warmup_!)], [[entry], []]);
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts');
  if (modules.includes('kuCampusPropsB7')) { assert.ok(modules.includes(line) && warmup.includes(entry)); assert.match(modules, / kuHeroProps, (?:\w+, )*kuCampusPropsB7, (?:\w+, )*ui,/); }
  else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});
