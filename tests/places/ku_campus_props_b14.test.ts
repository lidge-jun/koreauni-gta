/**
 * GameModule ku_campus_props_b14 against the real map, the shop survey, the ground that the city generator really draws, the walking lines and lanes
 * of nav.bin, the models and collision meshes of the landmarks, the modules around it, the eight deployed models and mock models.
 *
 * The files of the game are not in the public mirror. W30_PROPS_B14_DATA names a folder outside the repository that holds world.json, nav.bin,
 * assets/ and shops/ as they are deployed. Without it public/data, public/assets and assets-src are looked at. Checks without their files are skipped.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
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
import { joinSurveys } from '../../src/city/shops/record.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { rampOf } from '../../src/gameplay/anam_stunt_jumps/ramp.ts';
import { LANDING_M, RAIL_WIDTH_M, RAMP_LENGTH_M, RAMP_WIDTH_M, RUN_UP_M, STUNT_JUMPS } from '../../src/gameplay/anam_stunt_jumps/catalog.ts';
import { createModule as anamStuntJumps } from '../../src/gameplay/anam_stunt_jumps/module.ts';
import { CIRCUITS } from '../../src/gameplay/anam_street_circuits/catalog.ts';
import { createModule as anamStreetCircuits } from '../../src/gameplay/anam_street_circuits/module.ts';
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
import { createModule as kuCampusPavilions } from '../../src/places/ku_campus_pavilions/module.ts';
import { HALF_D_M as SHELTER_D, HALF_W_M as SHELTER_W, PAVILION_SITES } from '../../src/places/ku_campus_pavilions/sites.ts';
import { PROP_SITES as B6_SITES, PROPS as B6_PROPS } from '../../src/places/ku_campus_props_b6/sites.ts';
import { PROP_SITES as B7_SITES, PROPS as B7_PROPS } from '../../src/places/ku_campus_props_b7/sites.ts';
import { PROP_SITES as B8_SITES, PROPS as B8_PROPS } from '../../src/places/ku_campus_props_b8/sites.ts';
import {
  BELL_PAVILION_SITES, CampusPropsB14System, createKuCampusPropsB14, createModule, CULL_DISTANCE_M, LOD0_ENTER_M, LOD0_FETCH_M, LOD0_LEAVE_M, MAX_FLOAT_M, MAX_RELIEF_M, MIN_BIN_CLEARANCE_M, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M,
  MIN_HOLE_CLEARANCE_M, MIN_MISSION_CLEARANCE_M, MIN_MODULE_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PAVILION_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SAME_KIND_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M,
  MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, PARCEL_KIOSK_SITES, PAVEMENT_LIFT_M, PERGOLA_SITES, PLAZA_LIFT_M, pointOf, PROP_KINDS, PROP_SITES, PROPS, RECYCLE_STATION_SITES, seat, SINK_M,
} from '../../src/places/ku_campus_props_b14/index.ts';
import type { KuCampusPropsB14Module, PropKind, PropSite, PropZone } from '../../src/places/ku_campus_props_b14/index.ts';
import { HANDOVER_FRAMES } from '../../src/places/ku_campus_props_b14/system.ts';
import { createModule as kuCampusWayfinding } from '../../src/places/ku_campus_wayfinding/module.ts';
import { BASE_R_M as POST_R, WAYFINDING_SITES } from '../../src/places/ku_campus_wayfinding/sites.ts';
import { createModule as kuCeremonialFlags } from '../../src/places/ku_ceremonial_flags/module.ts';
import { BASE_RADIUS_M as POLE_R, FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { createModule as kuCollegeMonoliths } from '../../src/places/ku_college_monoliths/module.ts';
import { HALF_D_M as STONE_D, HALF_W_M as STONE_W, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { PROP_SITES as HERO_PROP_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { createModule as kuNightFacadeUplights } from '../../src/places/ku_night_facade_uplights/module.ts';
import { HALF_D_M as LAMP_D, HALF_W_M as LAMP_W, UPLIGHT_SITES } from '../../src/places/ku_night_facade_uplights/sites.ts';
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
import { createWorld } from '../../src/world/world.ts';
import { shopFiles } from '../city/helpers.ts';

type P2 = readonly [number, number];
type Ring = readonly (readonly number[])[];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');

const OUTSIDE = process.env.W30_PROPS_B14_DATA, FOLDER = OUTSIDE ? pathToFileURL(OUTSIDE.replace(/\/*$/, '/')) : null;
const deployed = (rel: string): URL => (FOLDER ? new URL(rel, FOLDER) : new URL('public/data/' + rel, ROOT));
const asset = (rel: string): URL => (FOLDER ? new URL('assets/' + rel, FOLDER) : new URL('public/assets/' + rel, ROOT));
const bufferOf = (u: URL): ArrayBuffer => { const raw = readFileSync(u), b = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw; return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

// ---- the map, where its files are there

/** 참살이길 has raised pavements of 4.4 m according to the shop survey. The public mirror comes without it, so this one record stands in for it there. */
const surveys = FOLDER ? new URL('shops/', FOLDER) : null;
const surveyed = surveys && existsSync(surveys) ? joinSurveys(readdirSync(surveys).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(new URL(f, surveys), 'utf8')) as ShopFile)) : shopFiles();
const STREET: ShopFile = {
  area: 'chamsari-street', note: '', items: [], buildings: [], shops: [],
  streets: [{ road: '183895344', walk: 4.4, paving: 'stonePaving', pavingColour: '#ffffff', gutter: 0.5, lines: null, survey: null, flag: 'assumed' }],
};
/** The surveyed city as it is deployed, and the generated one with and without the raised pavement of 참살이길, which is what a build without the survey draws. */
const CITIES: readonly (readonly ShopFile[])[] = [...(surveyed.length > 0 ? [surveyed] : []), [STREET], []];
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
interface RealMap { readonly file: WorldFile; readonly world: WorldQuery; readonly ix: CityIndex; readonly cities: readonly CityIndex[]; readonly stairs: readonly Way[]; readonly drive: readonly Way[]; readonly crossings: readonly Way[]; readonly lanes: readonly Way[]; readonly walks: readonly Way[]; readonly wet: WorldFile['areas'] }

function readMap(): RealMap | null {
  if (!['world.json', 'nav.bin'].every((f) => existsSync(deployed(f)))) return null;
  const file = JSON.parse(readFileSync(deployed('world.json'), 'utf8')) as WorldFile, world = createWorld(file, bufferOf(deployed('nav.bin'))), { nav } = world;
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
const map = readMap();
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
/** Points of the whole footprint, at most this far apart, edges included. */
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
/** The cells of the ground are not in line with the chunks, so a point within half a metre of the border may be drawn by the neighbour. */
function facetsAt(ix: CityIndex, x: number, z: number): readonly Facet[] {
  const [x0, x1, z0, z1] = [x - 0.5, x + 0.5, z - 0.5, z + 0.5].map((q) => Math.floor(q / 128)) as [number, number, number, number], own = facetsOf(ix, x0, z0, x, z);
  if (x0 === x1 && z0 === z1) return own;
  return [...own, ...(x0 === x1 ? [] : facetsOf(ix, x1, z0, x, z)), ...(z0 === z1 ? [] : facetsOf(ix, x0, z1, x, z)), ...(x0 === x1 || z0 === z1 ? [] : facetsOf(ix, x1, z1, x, z))];
}
function facetsOf(ix: CityIndex, cx: number, cz: number, x: number, z: number): readonly Facet[] {
  let drawnChunks = drawnCities.get(ix);
  if (!drawnChunks) drawnCities.set(ix, (drawnChunks = new Map()));
  const key = cx + '_' + cz;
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

/** The two files of a model, LOD1 and LOD0. */
type Level = 0 | 1;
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
type Outcome = 'ok' | 'missing' | 'broken' | 'empty' | 'single';
interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly loads: string[]; readonly releases: string[]; readonly physicsCalls: string[]; readonly models: Record<PropKind, readonly [lod1: ReturnType<typeof mockModel>, lod0: ReturnType<typeof mockModel>]>; settle(): void }
/** Outcomes belong to LOD1, those of the second record to LOD0. single: the manifest names no further level. */
function harness(outcome: Outcome | Partial<Record<PropKind, Outcome>> = 'ok', held = false, ground: WorldQuery = anyWorld, fine: Outcome | Partial<Record<PropKind, Outcome>> = 'ok'): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), loads: string[] = [], releases: string[] = [], physicsCalls: string[] = [];
  camera.position.set(0, 20, 5000);
  const models = Object.fromEntries(PROP_KINDS.map((k) => [k, [mockModel(k), mockModel(k)]])) as unknown as Harness['models'];
  const kindOf = (id: string): PropKind | undefined => PROP_KINDS.find((k) => PROPS[k].asset === id);
  const of = (id: string, level: Level): Outcome => { const k = kindOf(id), list = level === 0 ? outcome : fine; return typeof list === 'string' ? (k ? list : 'missing') : k ? list[k] ?? 'ok' : 'missing'; };
  let settle = (): void => {};
  const gate = held ? new Promise<void>((r) => { settle = r; }) : Promise.resolve();
  const assets = {
    has: (id: string) => kindOf(id) !== undefined && of(id, 0) !== 'missing', all: () => [], release: (id: string) => { releases.push(id); },
    entry: (id: string) => ({ id, ...(of(id, 1) === 'single' ? {} : { lods: [{ url: id + '.glb', triangles: 1, maxDistance: 120 }] }) }),
    async load(id: string, lod: Level = 0) { loads.push(id + '#' + lod); await gate; const q = of(id, lod); if (q === 'broken' || q === 'missing') throw new Error(id + ' returned 404'); return { scene: q === 'empty' ? new Group() : models[kindOf(id)!][lod].scene }; },
  };
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const services = { world: ground, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, places: quiet, entities: quiet, hud: {}, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, loads, releases, physicsCalls, models, settle: () => { settle(); } };
}
async function started(h: Harness): Promise<KuCampusPropsB14Module> {
  const mod = createKuCampusPropsB14(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
/** Lets answers that are already there arrive. */
const arrive = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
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
    const { width, depth } = PROPS[s.kind], reach = Math.hypot(width, depth) / 2 + 11, least = new Map<string, number>();
    for (let i = Math.floor((s.x - reach) / 4); i <= Math.floor((s.x + reach) / 4); i++) for (let k = Math.floor((s.z - reach) / 4); k <= Math.floor((s.z + reach) / 4); k++)
      for (const q of this.#squares.get(Field.#key(i, k))?.values() ?? []) { const d = toBody(s, q.x, q.z) - q.radius; if (d < q.gap) least.set(q.what, Math.min(d, least.get(q.what) ?? Infinity)); }
    return [...least].map(([what, d]) => what + ' at ' + d.toFixed(2) + ' m');
  }
}

/** How far the crown of a tree reaches out below the ridge of a bell pavilion, the highest of the four props, metres. */
const CROWN_TOP_M = 2.7;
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
  for (const s of surveyed) { for (const q of s.items) if (!/^(road|streetBanner)/.test(q.kind)) f.add('city survey', q.kind, q.x, q.z, 0.4, gap); for (const q of s.shops) if (q.floor === 0) f.add('city shop', q.id, q.position[0], q.position[1], 0, MIN_DOOR_CLEARANCE_M); }
}

/** Placements that the neighbouring modules publish, with the ground that people need before them. */
function addNeighbours(f: Field): void {
  const wide = MIN_MODULE_CLEARANCE_M, half = (id: string, q: { x: number; z: number; yaw: number }, w: number, d: number, gap = wide): void => f.box('neighbour', id, q, -w, w, -d, d, gap);
  // Every prop with a front, and the 1.8 m before it.
  for (const [name, list, sizes] of [['b6', B6_SITES, B6_PROPS], ['b7', B7_SITES, B7_PROPS], ['b8', B8_SITES, B8_PROPS]] as const) for (const q of list) {
    const { width: w, depth: d } = (sizes as Readonly<Record<string, { width: number; depth: number }>>)[q.kind]!;
    half('ku_campus_props_' + name + '.' + q.id, q, w / 2, d / 2); f.box('neighbour', 'front of ' + name + '.' + q.id, q, -w / 2, w / 2, d / 2, d / 2 + 1.8, MIN_PROP_CLEARANCE_M);
  }
  for (const q of PAVILION_SITES) half('pavilion ' + q.id, q, SHELTER_W, SHELTER_D, 4);
  for (const q of WAYFINDING_SITES) f.add('neighbour', 'post ' + q.id, q.x, q.z, POST_R, 2.5);
  for (const q of UPLIGHT_SITES) half('uplight ' + q.id, q, LAMP_W, LAMP_D, MIN_PROP_CLEARANCE_M);
  for (const q of SCULPTURE_SITES) half('sculpture ' + q.id, q, 0.9, 0.9, 4);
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
  for (const q of MONOLITH_SITES) { half('stone ' + q.id, q, STONE_W, STONE_D, 2.5); f.box('neighbour', 'readers of stone ' + q.id, q, -STONE_W, STONE_W, STONE_D, STONE_D + 2.5, MIN_PROP_CLEARANCE_M); }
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
    const q = o as { x?: unknown; z?: unknown }, gap = /^(map|ku_activities|activities|world_events)\.json/.test(file) && !/litter|rides|speedTraps/.test(id) ? 2.5 : MIN_MISSION_CLEARANCE_M;
    if (num(q.x) && num(q.z)) { points++; f.add('content', file + id, q.x, q.z, 0, gap); }
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) { points++; f.add('content', file + id, o[0] as number, o[o.length - 1] as number, 0, gap); }
    for (const [k, v] of Object.entries(o)) dig(v, file, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!, '');
  assert.ok(points > 2000, points + ' points of public/content');
}

/** Bus lines, drift courses, race tracks, and the run-up, deck and landing of every ramp. */
function addCourses(f: Field, world: WorldQuery): void {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  // Half of a bus, and 0.75 m of air.
  for (const r of routes) { for (const p of r.points) f.add('bus line', r.spec.id, p.x, p.z, 1.25, 0.75); for (const q of r.stops) f.add('bus stop', q.name, q.x, q.z, 0, 4); }
  // The catalogues hold a point for each bend, with the width of the roadway on the way to it.
  const course = (source: string, id: string, points: readonly (readonly [number, number, number])[]): void => points.forEach(([x, z, width], i) => {
    const [a, b] = points[i - 1] ?? [x, z], n = Math.max(1, Math.ceil(Math.hypot(x - a, z - b)));
    for (let k = 0; k <= n; k++) f.add(source, id, a + ((x - a) * k) / n, b + ((z - b) * k) / n, width / 2, MIN_ROAD_CLEARANCE_M);
  });
  for (const q of DRIFT_ZONES) course('drift course', q.id, q.points);
  for (const q of CIRCUITS) course('race track', q.id, q.points);
  for (const q of STUNT_JUMPS) {
    const p = rampOf(world, q), half = RAMP_WIDTH_M / 2 + RAIL_WIDTH_M;
    f.box('ramp', q.id, { x: p.entryX, z: p.entryZ, yaw: Math.atan2(p.dx, p.dz) }, -half, half, -RUN_UP_M, RAMP_LENGTH_M + LANDING_M, MIN_MODULE_CLEARANCE_M);
  }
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
  ['ku_campus_pavilions', kuCampusPavilions], ['ku_campus_wayfinding', kuCampusWayfinding], ['ku_night_facade_uplights', kuNightFacadeUplights], ['anam_stunt_jumps', anamStuntJumps], ['anam_street_circuits', anamStreetCircuits],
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
  const dir = asset('');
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
    const raw = bufferOf(u), [nv, nf] = new Uint32Array(raw, 0, 2) as unknown as [number, number];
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

async function readModel(rel: string): Promise<Object3D> {
  // The loader looks for the global object under its browser name.
  (globalThis as { self?: unknown }).self ??= globalThis;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Pictures are not needed here and cannot be unpacked without a browser.
  loader.setKTX2Loader({ load: (_url: string, done: (t: Texture) => void) => { done(new Texture()); } } as unknown as Parameters<GLTFLoader['setKTX2Loader']>[0]);
  const { scene } = await loader.parseAsync(bufferOf(asset(rel)), '');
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
  addCity(field, m, chunks); addNeighbours(field); addSpots(field); addCourses(field, m.world);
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
  if (body.some(([x, z]) => m.cities.some((c) => beforeDoor(c, x, z, 0.3))) || m.cities.some((c) => doorDistance(c, s, body) < MIN_DOOR_CLEARANCE_M)) out.push('before a door');
  if (file.areas.some((a) => TAKEN.has(a.kind) && a.name !== '자연계 중앙광장' && closeTo(s, a.ring) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch, a building site or in a parking bay');
  // Passages below the lawn are in nobody's way.
  if (FLOORS.some((q) => q.y > world.terrainHeight(s.x, s.z) - 1.5 && closeTo(s, q.ring, 5) && body.some(([x, z]) => inRing(x, z, q.ring)))) out.push('on a floor of a landmark');
  return out;
}
/** The map calls the paved plaza of the science campus 'bleachers'; its real steps are in FLOORS and in the collision mesh. */
const TAKEN: ReadonlySet<string> = new Set(['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground']);

/** How a prop lies on the drawn ground below its footprint: the relief, how far its base hangs above it and lies below it, the paving above the terrain, and what is drawn there. */
interface Lie { readonly relief: number; readonly float: number; readonly buried: number; readonly step: number; readonly lift: number; readonly materials: ReadonlySet<string> }
function lieOf(m: RealMap, ix: CityIndex, s: PropSite, gap = 0.05): Lie | null {
  const matrix = seat(m.world, s);
  if (!matrix) return null;
  const base = matrix.elements[13]!, materials = new Set<string>();
  let low = Infinity, high = -Infinity, less = Infinity, most = -Infinity;
  for (const [x, z] of plan(s, gap)) {
    const g = drawnAt(m, ix, x, z), y = m.world.ground(x, z)?.y;
    if (!g || y === undefined) return null;
    materials.add(g.material);
    [low, high, less, most] = [Math.min(low, g.y), Math.max(high, g.y), Math.min(less, g.y - y), Math.max(most, g.y - y)];
  }
  return { relief: high - low, float: base - low, buried: high - base, step: most - less, lift: (most + less) / 2, materials };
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

/** What is in the way within 1.8 m before the front that people use. */
function beforeFront(m: RealMap, s: PropSite): string[] {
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

const LISTS = [PERGOLA_SITES, PARCEL_KIOSK_SITES, BELL_PAVILION_SITES, RECYCLE_STATION_SITES] as const;

test('01. the catalogue holds five pergolas, five parcel lockers, five bell pavilions and five recycling stations with finite numbers and names of their own', () => {
  assert.deepEqual([...LISTS.map((l) => l.length), PROP_SITES.length], [5, 5, 5, 5, 20]);
  assert.deepEqual([new Set(PROP_SITES.map((s) => s.id)).size, new Set(PROP_SITES.map((s) => s.label)).size], [20, 20]);
  LISTS.forEach((l, i) => { assert.equal(new Set(l.map((s) => s.zone)).size, 5); for (const s of l) assert.equal(s.kind, PROP_KINDS[i]); });
  for (const s of PROP_SITES) {
    assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI, s.id);
    assert.ok(s.id.startsWith(s.kind + '_') && /[가-힣]/.test(s.label) && [0, PLAZA_LIFT_M, PAVEMENT_LIFT_M].includes(s.lift), s.id);
  }
});

test('02. assets, sizes and limits are the ones that were ordered', () => {
  assert.deepEqual(ASSETS, ['props.ku_campus_pergola_gazebo', 'props.ku_anam_parcel_return_kiosk', 'props.ku_campus_bell_pavilion_stand', 'props.ku_anam_street_recycle_station']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[2.8, 2.55, 1.85], [1.35, 1.95, 0.65], [1.8, 2.65, 1.8], [1.65, 1.25, 0.65]]);
  // A lower limit would make the checks below worthless.
  assert.deepEqual([MIN_WALL_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MIN_STAIR_CLEARANCE_M], [1.8, 4.5, 1.2, 0.6, 3, 1.5, 1.5, 1.5]);
  assert.deepEqual([MIN_PROP_CLEARANCE_M, MIN_MODULE_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_MISSION_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_SAME_KIND_M, MIN_PAVILION_CLEARANCE_M, MIN_BIN_CLEARANCE_M, MIN_PASSAGE_M], [0.8, 2, 3.5, 2, 8, 45, 30, 12, 1.8]);
  assert.deepEqual([MAX_RELIEF_M, MAX_FLOAT_M, SINK_M], [{ pergola: 0.09, parcel_kiosk: 0.04, bell_pavilion: 0.055, recycle_station: 0.045 }, 0.005, 0.01]);
});

const noProps = PROP_KINDS.every((k) => existsSync(asset(PROPS[k].asset.replace('.', '/') + '.glb'))) ? false : 'the models are not there';
test('03. all eight deployed files are the ones of the manifest, hold KTX2 pictures, measure what the catalogue says, stand on y = 0, are centred and look towards +z', { skip: noProps }, async () => {
  const manifest = JSON.parse(readFileSync(asset('props/manifest.json'), 'utf8')) as { id: string; url: string; bytes: number; sha256: string; triangles: number; lods?: { url: string; triangles: number }[] }[], p = new Vector3();
  let files = 0;
  for (const k of PROP_KINDS) {
    const entry = manifest.find((e) => e.id === PROPS[k].asset), { width, height, depth } = PROPS[k];
    assert.ok(entry, PROPS[k].asset + ' is not in the manifest');
    // The system asks for level 0 as LOD1 and for level 1 as LOD0.
    assert.ok(entry.url.endsWith('.lod1.glb') && entry.lods?.length === 1 && !entry.lods[0]!.url.includes('.lod') && entry.lods[0]!.triangles > entry.triangles * 1.5, k);
    for (const { url, triangles } of [entry, ...entry.lods]) {
      const raw = Buffer.from(bufferOf(asset(url.replace(/^assets\//, ''))));
      if (url === entry.url) assert.deepEqual([raw.length, createHash('sha256').update(raw).digest('hex')], [entry.bytes, entry.sha256], url);
      // The header of the file, and those of the pictures in it.
      assert.deepEqual([raw.toString('latin1', 0, 4), raw.readUInt32LE(4), raw.readUInt32LE(8)], ['glTF', 2, raw.length], url);
      const size = raw.readUInt32LE(12), json = JSON.parse(raw.toString('utf8', 20, 20 + size)) as { images: { mimeType: string; bufferView: number }[]; bufferViews: { byteOffset?: number }[]; extensionsRequired: string[] }, bin = 28 + size;
      for (const q of ['KHR_texture_basisu', 'EXT_meshopt_compression']) assert.ok(json.extensionsRequired.includes(q), url + ' ' + q);
      assert.equal(json.images.length, 2, url);
      for (const i of json.images) {
        const o = bin + (json.bufferViews[i.bufferView]!.byteOffset ?? 0), w = raw.readUInt32LE(o + 20), h = raw.readUInt32LE(o + 24);
        assert.deepEqual([i.mimeType, raw.toString('latin1', o, o + 12)], ['image/ktx2', '\u00abKTX 20\u00bb\r\n\u001a\n'], url);
        assert.ok(w === h && w >= 256 && w <= 2048 && w % 4 === 0, url + ' ' + w + ' x ' + h);
      }
      const model = await readModel(url.replace(/^assets\//, '')), { min, max } = new Box3().setFromObject(model, true), points: Vector3[] = [];
      let meshes = 0, corners = 0;
      model.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        meshes++;
        const g = o.geometry as BufferGeometry, list = g.getAttribute('position');
        corners += g.index!.count;
        for (let i = 0; i < list.count; i++) points.push(p.fromBufferAttribute(list, i).applyMatrix4(o.matrixWorld).clone());
      });
      files++;
      assert.deepEqual([meshes, corners / 3], [1, triangles], url);
      assert.ok(Math.abs(min.y) < 0.001 && Math.abs(max.x + min.x) < 0.002 && Math.abs(max.z + min.z) < 0.002, url + ' is not centred on the ground');
      for (const [got, want] of [[max.x - min.x, width], [max.y, height], [max.z - min.z, depth]] as const) assert.ok(Math.abs(got - want) < 0.001, url + ' measures ' + got.toFixed(4) + ', the catalogue says ' + want);
      const reach = (f: (q: Vector3) => boolean, of: (q: Vector3) => number): number => points.reduce((m, q) => (f(q) ? Math.max(m, of(q)) : m), -Infinity);
      // The roof of the lockers reaches out over the doors, and the lid of the bins slopes down towards the people. The other two are the same from both sides.
      if (k === 'parcel_kiosk') assert.ok(reach((q) => q.y > 1.8, (q) => q.z) > 0.3 && reach((q) => q.y > 0.3 && q.y < 1.5, (q) => q.z) < 0.26, url + ' has its doors elsewhere');
      if (k === 'recycle_station') assert.ok(reach((q) => q.z < -0.2, (q) => q.y) > 1.2 && reach((q) => q.z > 0.28, (q) => q.y) < 1.1, url + ' has its lid elsewhere');
      // The foot is higher than the ground below it may rise.
      const foot = Math.min(...points.filter((q) => q.y > 0.04).map((q) => q.y));
      assert.ok(foot > MAX_RELIEF_M[k] + SINK_M, url + ' has a foot of ' + foot.toFixed(3) + ' m');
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

onMap('05. every prop stands near the place it is named after', ({ file }) => {
  const house = (...names: string[]): Ring[] => file.buildings.filter((b) => names.includes(b.name ?? '')).map((b) => b.ring), area = (name: string): Ring[] => file.areas.filter((a) => a.name === name).map((a) => a.ring);
  const road = (name: string): Ring[] => file.roads.filter((r) => r.name === name && r.drive).flatMap((r) => r.pts.slice(1).map((b, i) => [r.pts[i]!, b])), exits = EXIT_SITES.filter((e) => e.station === 'anam').map((e) => [[e.stairs.x, e.stairs.z]]);
  const anchors: Readonly<Record<PropZone, readonly [Ring[], number]>> = {
    library_back: [house('중앙도서관'), 20], business_lawn: [area('경영대학 광장'), 12], aegineung: [area('애기능동산'), 0], nokji_garden: [area('녹지운동장'), 15], science_green: [area('Hana Square 광장'), 60],
    anam_station: [exits, 55], chamsari: [road('고려대로24길'), 20], dormitory: [house('안암학사 고시동'), 25], science_north_gate: [house('생명과학관 동관'), 25], hospital_front: [house('고려대학교 안암병원'), 45],
    main_hall: [house('본관'), 20], sasaek_garden: [area('사색의동산'), 25], inchon_hall: [house('인촌기념관'), 30], central_plaza_east: [house('고려대학교 정문'), 45], nokji_hill: [house('우정간호학관'), 50],
    main_gate: [house('고려대학교 정문'), 60], student_union: [house('한투스퀘어'), 12], science_walk: [area('Hana Square 광장'), 60], beophu: [road('북악산로'), 12],
  };
  for (const s of PROP_SITES) {
    const [rings, reach] = anchors[s.zone];
    assert.ok(rings.length > 0, 'the map lost ' + s.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(s.x, s.z, r) : segmentDistance(s.x, s.z, r[0]!, r[r.length - 1]!))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('06. no outline touches a building, a doorway, a carriageway, a walking line, a crossing, an opening, water, stairs, a parking bay, a sports ground or a floor of a landmark', (m) => {
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.stairs.length > 50 && m.walks.length > 1000 && m.lanes.length > 1000 && FLOORS.length > 100);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
});

onMap('07. mutants: these checks notice a bad spot of every kind', (m) => {
  const put = (x: number, z: number, kind: PropKind, yaw = 0): string[] => problems(m, { ...PROP_SITES[0]!, kind, x, z, yaw });
  // The last of the cities has no survey, so its first door is one that the generator makes.
  const plain = m.cities[m.cities.length - 1]!, door = plain.footprints.in(-900, -500, 300, 700).flatMap((f) => doorways(plain, f))[0]!, middle = (door.u0 + door.u1) / 2;
  for (const kind of PROP_KINDS) {
    assert.ok(put(...middleOf(m.file.buildings.find((b) => b.id === '183068872')!.ring), kind).includes('inside a building'), kind);
    assert.ok(put(...(m.file.buildings.find((b) => b.id === '183068872')!.ring[0] as unknown as P2), kind).includes('at a wall'), kind);
    assert.ok(put(...m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]! as unknown as P2, kind).includes('at an opening'), kind);
    assert.ok(put(...m.wet[0]!.ring[0]! as unknown as P2, kind).includes('at water'), kind);
    assert.ok(put(...m.crossings[0]!.a, kind).includes('on a crossing'), kind);
    assert.ok(put(...m.drive[0]!.a, kind).includes('on the carriageway'), kind);
    assert.ok(put(...m.walks[0]!.a, kind).includes('on a walking line'), kind);
    assert.ok(put(...m.stairs[0]!.a, kind).includes('on stairs'), kind);
    // 4 m before a door is still too close.
    assert.ok(put(door.f.x + door.f.rx * middle + door.f.nx * 4, door.f.z + door.f.rz * middle + door.f.nz * 4, kind).includes('before a door'), kind);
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
const furnitureNear = (kind: string, x: number, z: number): { x: number; z: number } => {
  if (!map) return { x: 0, z: 0 };
  const found: { x: number; z: number; kind: string }[] = [];
  for (let a = -512; a <= 512; a += 128) for (let b = -512; b <= 512; b += 128) for (const p of furnitureOf(map.ix, chunkOf(x + a, z + b))) if (p.kind === kind) found.push(p);
  assert.ok(found.length > 0, 'the city has no ' + kind);
  return found.sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0]!;
};
const BENCH = furnitureNear('bench', -100, 0), SHRUB = map ? shrubsOf(map.ix, chunkOf(-120, -100))[0] ?? shrubsOf(map.ix, chunkOf(-650, 450))[0]! : [0, 0, 0];
/** The foot of the arch over the start of a race, beside the road. */
const POST: P2 = ((q) => [q.at[0] + Math.cos(q.yaw) * (q.width / 2 + 0.45), q.at[1] - Math.sin(q.yaw) * (q.width / 2 + 0.45)] as const)(CIRCUITS[1]!.start);
const MUTANTS: readonly (readonly [source: RegExp, x: number, z: number])[] = [
  [/^neighbour ku_campus_props_b6\.charging_bench_01/, B6_SITES[0]!.x, B6_SITES[0]!.z], [/^neighbour ku_campus_props_b7\.book_return_01/, B7_SITES[0]!.x, B7_SITES[0]!.z], [/^neighbour ku_campus_props_b8\.drinking_fountain_01/, B8_SITES[0]!.x, B8_SITES[0]!.z],
  [/^neighbour pavilion central_east/, PAVILION_SITES[0]!.x, PAVILION_SITES[0]!.z], [/^module ku_campus_pavilions/, PAVILION_SITES[4]!.x, PAVILION_SITES[4]!.z], [/^neighbour post main_gate/, WAYFINDING_SITES[0]!.x, WAYFINDING_SITES[0]!.z], [/^module ku_campus_wayfinding/, WAYFINDING_SITES[3]!.x, WAYFINDING_SITES[3]!.z],
  [/^neighbour uplight /, UPLIGHT_SITES[0]!.x, UPLIGHT_SITES[0]!.z], [/^module ku_night_facade_uplights/, UPLIGHT_SITES[5]!.x, UPLIGHT_SITES[5]!.z], [/^ramp main_gate/, STUNT_JUMPS[0]!.x, STUNT_JUMPS[0]!.z], [/^module anam_stunt_jumps/, STUNT_JUMPS[5]!.x, STUNT_JUMPS[5]!.z],
  [/^race track anam_outer_loop/, ...CIRCUITS[0]!.start.at], [/^module anam_street_circuits/, ...POST], [/^drift course /, DRIFT_ZONES[0]!.points[1]![0], DRIFT_ZONES[0]!.points[1]![1]],
  [/^neighbour ku_plaza_props_b4\.picnic_table_01/, PLAZA_SITES[12]!.x, PLAZA_SITES[12]!.z], [/^neighbour ku_hero_props\.shuttle_bus_01/, HERO_PROP_SITES[0]!.x, HERO_PROP_SITES[0]!.z], [/^neighbour coffee_kiosk_02/, V4_SITES[1]!.x, V4_SITES[1]!.z], [/^neighbour food_truck_02/, KU_SITES[4]!.x, KU_SITES[4]!.z],
  [/^neighbour ku_campus_props_b5\.notice_kiosk_01/, B5_SITES[10]!.x, B5_SITES[10]!.z], [/^module campus_art_sculptures/, SCULPTURE_SITES[0]!.x, SCULPTURE_SITES[0]!.z], [/^neighbour flag main_gate/, FLAG_SITES[0]!.x, FLAG_SITES[0]!.z], [/^neighbour stone central_library/, MONOLITH_SITES[0]!.x, MONOLITH_SITES[0]!.z],
  [/^neighbour pillar business_plaza/, PILLAR_SITES[4]!.x, PILLAR_SITES[4]!.z], [/^neighbour arch hana_square/, PHOTO_FRAME_SITES[3]!.x, PHOTO_FRAME_SITES[3]!.z], [/^neighbour station /, BIKE_STATIONS[0]!.x, BIKE_STATIONS[0]!.z], [/^neighbour strip main_gate/, ...CROSSWALK_SITES[0]!.strips[0]],
  [/^neighbour leaves /, ...CARPET_SITES[2]!.patches[0]!], [/^neighbour taxi sign hana_square/, ...TAXI_STOPS[4]!.sign], [/^spot lost economics_book/, LOST_ITEMS[2]!.x, LOST_ITEMS[2]!.z], [/^neighbour taxi_05/, FLEET_SITES[4]!.x, FLEET_SITES[4]!.z], [/^neighbour stage minju_square/, BUSKING_SITES[0]!.x, BUSKING_SITES[0]!.z],
  [/^neighbour cats aegineung/, CAT_SITES[0]!.x, CAT_SITES[0]!.z], [/^neighbour panel science/, HISTORY_SITES[5]!.x, HISTORY_SITES[5]!.z], [/^neighbour tent /, FAIR_SITES[0]!.x, FAIR_SITES[0]!.z], [/^neighbour stall /, STALL_SITES[0]!.x, STALL_SITES[0]!.z], [/^neighbour terrace /, TERRACE_SITES[0]!.x, TERRACE_SITES[0]!.z],
  [/^module anam_cafe_patios/, PATIO_SITES[0]!.x, PATIO_SITES[0]!.z], [/^module anam_bus_shelters/, SHELTER_SITES[0]!.x, SHELTER_SITES[0]!.z], [/^module campus_clocks/, CLOCK_SITES[0]!.x, CLOCK_SITES[0]!.z], [/^module campus_viewpoints/, VIEW_SITES[0]!.x, VIEW_SITES[0]!.z], [/^module campus_boards/, BOARD_SITES[0]!.x, BOARD_SITES[0]!.z],
  [/^spot delivery hana_square/, ...DROP_SPOTS[6]!.at], [/^spot run plaza_loop start/, ...COURSES[0]!.start], [/^spot shuttle main_gate/, ...SHUTTLE_STOPS[0]!.at], [/^spot quiz /, ...QUIZ_SPOTS[0]!.at], [/^bus line ku_shuttle/, LINE.x, LINE.z],
  [/^city lamp/, LAMP.x, LAMP.z], [/^city (?:tree|prop)/, TREE.x, TREE.z], [/^city prop bollard/, BOLLARD.x, BOLLARD.z], [/^city furniture bench/, BENCH.x, BENCH.z], [/^city shrub/, SHRUB[0], SHRUB[2]],
];
/** A corner of the main building of 안암병원. */
const HOSPITAL: P2 = map && mediceSites().length > 0 ? ((q) => at({ x: q.origin[0], z: q.origin[1], yaw: q.yaw }, ...(q.footprint[9]! as [number, number])))(mediceSites()[0]!) : [0, 0];
const watched: readonly Disc[] = [...PROP_SITES.map((s) => [s.x, s.z, 14] as const), ...MUTANTS.map(([, x, z]) => [x, z, 3] as const), [-672, 518, 5], [...HOSPITAL, 4]];
const around = map ? await fieldAround(map, watched) : null;

onMap('08. trees, shrubs, lamps, poles, benches, stops, fifty-one modules, every placement of the neighbours, every place that answers E, the missions, bus lines, race tracks and ramps stay clear', () => {
  assert.equal(DRAWN.length, 51);
  for (const source of ['city tree', 'city crown', 'city prop', 'city furniture', 'city lamp', 'neighbour', 'module', 'content', 'bus line', 'race track']) assert.ok((around!.field.met.get(source) ?? 0) > 0, 'no ' + source + ' near any prop: the check would be empty');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => !/^(?:collision|model) /.test(q)), [], s.id);
});

onMap('09. mutants: a prop that is moved onto a neighbour is noticed, whatever kind it has and whichever of the fifty-one neighbours it is', () => {
  assert.equal(MUTANTS.length, 51);
  for (const [source, x, z] of MUTANTS) for (const kind of PROP_KINDS) {
    const found = around!.field.against({ ...PROP_SITES[0]!, kind, x, z });
    assert.ok(found.some((q) => source.test(q)), kind + ' on ' + source + ' finds only ' + found.slice(0, 6).join(', '));
  }
});

/** Modules of the game that put nothing on open ground where a prop could stand, and why. */
const NOTHING_THERE: Readonly<Record<string, string>> = {
  interior_life: 'rooms', skyline_craft: 'roofs', campus_skies: 'the sky', anam_atmosphere: 'air', campus_living_fx: 'air', drift_fx: 'smoke behind a car', mission_beacons: 'marks of the missions, whose points come from public/content', anam_alley_string_lights: 'lamps 4.5 m and more above the alleys',
  world_impacts: 'its things are in planLayout', campus_transit: 'its lines and stops are in buildTransitRoutes', weather_life: 'its umbrella stands are known by their sites, the rest is weather', photo_challenge: 'its spots', tiger_badges: 'its spots', campus_quiz: 'its spots', campus_jobs: 'its spots', campus_sports: 'its spots', campus_codex: 'a book',
  dynamic_events: 'points of public/content', ku_activities: 'points of public/content', npc_interactions: 'people',
};
/** Modules whose buildings and stands are known by their collision meshes, models and published stands. */
const BUILT: readonly string[] = [
  'campus', 'medice', 'anam_interiors', 'biz_inchon', 'posco_lib', 'sk_samsung', 'media_jeonggyeong', 'piville', 'hana_sci', 'science_plaza', 'tripo_heroes', 'chamsari_life', 'anam_front_district', 'campus_gates', 'beophu_district', 'humanities_hall', 'hospital_district', 'anam_parked_fleet', 'ku_signature_props', 'ku_plaza_props_b4', 'ku_campus_props_b5',
  'ku_hero_props', 'ku_campus_props_b6', 'ku_campus_props_b7', 'ku_campus_props_b8',
];
test('10. every module that src/app/modules.ts starts has been looked at', (t) => {
  const started_ = [...text('src/app/modules.ts').matchAll(/from '\.\.\/(?:places|gameplay)\/(\w+)\/module\.ts'/g)].map((q) => q[1]!).filter((n) => n !== MODULE_NAME), known = new Set([...DRAWN.map(([n]) => n), ...BUILT, ...Object.keys(NOTHING_THERE)]);
  assert.ok(started_.length >= 90, started_.length + ' modules');
  for (const n of ['ku_campus_props_b6', 'ku_campus_props_b7', 'ku_campus_props_b8', 'ku_campus_pavilions', 'ku_campus_wayfinding', 'anam_stunt_jumps', 'anam_street_circuits', 'ku_night_facade_uplights']) assert.ok(known.has(n) && !(n in NOTHING_THERE) && started_.includes(n), n);
  for (const n of known) assert.ok(started_.includes(n), n + ' is not in the game any more');
  // A module that comes later has to keep clear of this one, so it is named here but does not fail this test.
  for (const n of started_) if (!known.has(n)) t.diagnostic(n + ' came later and is not compared');
});

const noMeshes = map && around!.collisionFiles > 0 && around!.modelFiles > 0 ? false : 'the models of the landmarks are not there';
test('11. no model and no collision mesh of a landmark reaches an outline, not even where the terrain looks empty', { skip: noMeshes }, () => {
  assert.ok(around!.collisionFiles >= 41 && around!.modelFiles >= 25, around!.collisionFiles + ' and ' + around!.modelFiles + ' files');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => /^(?:collision|model) /.test(q)), [], s.id);
  // The green roof of 자연계 중앙광장 rises from flat terrain that is free on every map. The hospital has a model without a collision mesh.
  for (const kind of PROP_KINDS) {
    const found = around!.field.against({ ...PROP_SITES[0]!, kind, x: -672, z: 518 });
    for (const source of ['collision', 'model']) assert.ok(found.some((q) => q.startsWith(source + ' science_plaza')), kind + ' ' + source);
    assert.ok(around!.field.against({ ...PROP_SITES[0]!, kind, x: HOSPITAL[0], z: HOSPITAL[1] }).some((q) => q.startsWith('model medice-hospital')), kind);
  }
});

onMap('12. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
  for (const s of PROP_SITES) assert.ok(cuts(m, s) <= 1, s.id + ' cuts a passage into ' + cuts(m, s));
});

onMap('13. 1.8 m of open ground lie before every front', (m) => {
  for (const s of PROP_SITES) assert.deepEqual(beforeFront(m, s), [], s.id);
  const [x, z] = m.drive[0]!.a;
  assert.ok(beforeFront(m, { ...PROP_SITES[0]!, x, z }).includes('the carriageway'));
});

/** The nearest point of a carriageway or lane, and how far away its edge is. */
function nearestRoad(m: RealMap, s: Pick<PropSite, 'x' | 'z'>): { x: number; z: number; d: number } {
  let best = { x: 0, z: 0, d: Infinity };
  for (const { a, b, half } of [...m.drive, ...m.lanes]) {
    const dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((s.x - a[0]) * dx + (s.z - a[1]) * dz) / q)) : 0, x = a[0] + t * dx, z = a[1] + t * dz, d = Math.hypot(s.x - x, s.z - z) - half;
    if (d < best.d) best = { x, z, d };
  }
  return best;
}
onMap('14. every front looks straight at the nearest walk or road', (m) => {
  const off = (s: PropSite): number => { const w = nearestWalk(m, s), r = nearestRoad(m, s), q = w.d <= r.d ? w : r; return 1 - ((q.x - s.x) * Math.sin(s.yaw) + (q.z - s.z) * Math.cos(s.yaw)) / Math.hypot(q.x - s.x, q.z - s.z); };
  for (const s of PROP_SITES) {
    assert.ok(off(s) < 0.01, s.id + ' looks elsewhere: ' + off(s).toFixed(3));
    assert.ok(Math.min(nearestWalk(m, s).d, nearestRoad(m, s).d) <= 9, s.id + ' stands far from every way');
    for (const turn of [Math.PI / 2, Math.PI, -Math.PI / 2]) assert.ok(off({ ...s, yaw: s.yaw + turn }) > 0.9, s.id + ' turned by ' + turn);
  }
});

onMap('15. pergolas keep 30 m from every shelter of ku_campus_pavilions, and no bell pavilion stands beside one', () => {
  assert.equal(PAVILION_SITES.length, 6);
  for (const s of PERGOLA_SITES) for (const q of PAVILION_SITES) assert.ok(Math.hypot(s.x - q.x, s.z - q.z) >= MIN_PAVILION_CLEARANCE_M, s.id + ' and ' + q.id);
  for (const s of BELL_PAVILION_SITES) for (const q of PAVILION_SITES) assert.ok(Math.hypot(s.x - q.x, s.z - q.z) >= 20, s.id + ' and ' + q.id);
});

onMap('16. no other bin stands within 12 m of a recycling station', (m) => {
  const bins = [...B6_SITES.filter((q) => q.kind === 'trash_bin'), ...FRONT_STANDS.filter((q) => q.model === 'bins'), ...surveyed.flatMap((f) => f.items.filter((q) => /bin/.test(q.kind)))];
  assert.ok(bins.length > 6);
  for (const s of RECYCLE_STATION_SITES) {
    for (const q of bins) assert.ok(toBody(s, q.x!, q.z!) >= MIN_BIN_CLEARANCE_M, s.id + ' and a bin at ' + q.x + ', ' + q.z);
    for (const c of m.cities) for (let a = -20; a <= 20; a += 20) for (let b = -20; b <= 20; b += 20) for (const p of furnitureOf(c, chunkOf(s.x + a, s.z + b))) if (p.kind === 'recycle') assert.ok(toBody(s, p.x, p.z) >= MIN_BIN_CLEARANCE_M, s.id + ' and a ' + p.kind);
  }
});

/** No paving before 정문 is level and far enough from flags, gate, benches and bins, so this station stands on the lawn beside the walk. */
const LAWN = 'recycle_station_01';
onMap('17. every outline lies on one level at the height that the city really draws, on one kind of ground, lockers and all bins but one on paving', (m) => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of PROP_SITES) for (const ix of m.cities) {
    const l = lieOf(m, ix, s);
    assert.ok(l, s.id + ' stands where nothing is drawn');
    assert.ok(l.step <= 0.02, s.id + ' stands across an edge of ' + l.step.toFixed(3) + ' m');
    assert.ok(Math.abs(l.lift - s.lift) <= 0.01, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + l.lift.toFixed(3));
    assert.equal(l.materials.size, 1, s.id + ' stands on ' + [...l.materials].join(' and '));
    for (const q of l.materials) assert.ok(PAVED.has(q) || (q === 'grass' && (s.kind === 'pergola' || s.kind === 'bell_pavilion' || s.id === LAWN)), s.id + ' stands on ' + q);
  }
});

onMap('18. every prop stands plumb and touches the drawn ground over its whole footprint, and no foot goes under', (m) => {
  const x = new Vector3(), y = new Vector3(), z = new Vector3();
  for (const s of PROP_SITES) for (const ix of m.cities) {
    const l = lieOf(m, ix, s)!, body = seat(m.world, s)!;
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(y.x === 0 && y.y === 1 && y.z === 0 && Math.abs(x.dot(z)) < 1e-9 && body.determinant() > 0.999, s.id + ' leans, is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(l.float <= MAX_FLOAT_M && l.relief <= MAX_RELIEF_M[s.kind] && l.buried <= MAX_RELIEF_M[s.kind] + 0.015, s.id + ' floats ' + l.float.toFixed(3) + ' m and sinks ' + l.buried.toFixed(3) + ' m over a relief of ' + l.relief.toFixed(3) + ' m');
  }
});

onMap('19. mutants: a prop on a slope, across a kerb or at another height is noticed', (m) => {
  const bad = (s: PropSite): boolean => { const l = lieOf(m, m.ix, s, 0.1); return !l || l.step > 0.02 || Math.abs(l.lift - s.lift) > 0.01 || l.float > MAX_FLOAT_M || l.relief > MAX_RELIEF_M[s.kind]; };
  for (const s of PROP_SITES) { assert.equal(bad(s), false, s.id); for (const lift of [s.lift + 0.05, s.lift - 0.05]) assert.ok(bad({ ...s, lift }), s.id + ' at another height'); }
  // The slope beside 정문, the steep yard behind 고려대역 3번 출구, the slope west of 안암역, and the edge of the raised pavement before that exit.
  for (const kind of PROP_KINDS) for (const [x, z, lift] of [[30, 5, 0], [214, -262, 0], [-473, 235, 0], [210.5, -266.5, 0.13], [210.5, -266.5, 0]] as const) assert.ok(bad({ ...PROP_SITES[0]!, kind, x, z, yaw: 0, lift }), kind + ' at ' + x + ', ' + z);
});

test('20. props keep 8 m between each other, and two of the same kind 45 m', () => {
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) {
    for (const [x, z] of plan(b, 0.3)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
    if (a.kind === b.kind) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= MIN_SAME_KIND_M, a.id + ' and ' + b.id);
  }
});

// ---- the module

/** Moves the camera to a distance from a spot, away from the nearest one of its kind, and draws a frame. */
const from = (h: Harness, mod: KuCampusPropsB14Module, s: PropSite, d: number): void => {
  const near = PROP_SITES.filter((q) => q.kind === s.kind && q !== s).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0]!, k = d / Math.hypot(near.x - s.x, near.z - s.z);
  h.camera.position.set(s.x + (s.x - near.x) * k, 20, s.z + (s.z - near.z) * k);
  mod.frame!.stream!(FRAME);
};
const levels = (mod: KuCampusPropsB14Module, s: PropSite): readonly [lod1: boolean, lod0: boolean | null] => { const o = mod.system!.placements().get(s.id)!; return [o.getObjectByName('lod1')!.visible, o.getObjectByName('lod0')?.visible ?? null]; };
/** What three.js does with every mesh that it comes across. */
const draw = (o: Object3D): void => { if (!o.visible) return; if (o instanceof Mesh) (o as unknown as { onBeforeRender(): void }).onBeforeRender(); for (const c of o.children) draw(c); };
/** Every LOD0 is there and has been drawn long enough to stand alone. */
async function detailed(h: Harness, mod: KuCampusPropsB14Module): Promise<void> {
  for (const [s] of LISTS) { from(h, mod, s!, 10); await arrive(); for (let i = 0; i <= HANDOVER_FRAMES; i++) { draw(h.scene); mod.frame!.stream!(FRAME); } }
}

test('21. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuCampusPropsB14Module;
  assert.equal(mod.name, 'ku_campus_props_b14');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.quaternion.toArray(), roots[0]!.scale.toArray(), roots[0]!.matrixAutoUpdate], [[0, 0, 0], [0, 0, 0, 1], [1, 1, 1], false]);
  // The parent names this group in src/render/detail_warmup.ts. Once it does, name and place must fit.
  if (text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) assert.ok(isDeferredDetailRoot(roots[0]!));
  assert.equal(roots[0]!.children.length, 0, 'nothing stands in for a model on its way');
  assert.deepEqual(mod.system!.stats().lod1, all('loading'));
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20);
  mod.dispose();
});

test('22. without the files nothing is asked for, drawn or thrown', async () => {
  const h = harness('missing'), mod = await started(h);
  for (const s of PROP_SITES) from(h, mod, s, 5);
  mod.reset!(1);
  assert.deepEqual(h.loads, []);
  assert.deepEqual(mod.system!.stats(), { placed: 0, visible: 0, detailed: 0, lod1: all('absent'), lod0: all('idle'), pointLightCount: 0, colliderCount: 0, disposed: false });
  let meshes = 0;
  h.scene.traverse((o) => { if (o instanceof Mesh) meshes++; });
  assert.equal(meshes, 0, 'no stand-in shapes');
  mod.dispose();
  assert.deepEqual(h.releases, []);
  // Tests of other modules start the game without an asset port.
  const bare = new CampusPropsB14System({ scene: new Scene(), world: anyWorld });
  await bare.load(); bare.update(); bare.dispose();
});

test('23. a LOD1 that fails or holds no mesh leaves its spots empty, the other models stand, and no rejection escapes', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const kind of PROP_KINDS) for (const bad of ['broken', 'empty', 'missing'] as const) {
    const h = harness({ [kind]: bad }), mod = await started(h), others = PROP_SITES.filter((s) => s.kind !== kind);
    assert.deepEqual(mod.system!.stats().lod1, { ...all('ready'), [kind]: 'absent' });
    assert.deepEqual([...mod.system!.placements().keys()].sort(), others.map((s) => s.id).sort());
    for (const s of PROP_SITES) from(h, mod, s, 5);
    assert.ok(!h.loads.includes(PROPS[kind].asset + '#1'), 'no LOD0 without a LOD1');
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

test('24. a LOD0 that fails, holds no mesh or is not in the manifest is asked for once at most, and LOD1 stays in sight', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const bad of ['broken', 'empty', 'single'] as const) {
    const h = harness('ok', false, anyWorld, bad), mod = await started(h);
    for (let round = 0; round < 3; round++) for (const s of PROP_SITES) { from(h, mod, s, 5); await arrive(); draw(h.scene); mod.frame!.stream!(FRAME); assert.deepEqual(levels(mod, s), [true, null], s.id + ' ' + bad); }
    assert.deepEqual(mod.system!.stats().lod0, all('absent'));
    assert.equal(h.loads.filter((q) => q.endsWith('#1')).length, bad === 'single' ? 0 : 4);
    mod.dispose();
  }
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('25. each of the eight files is loaded once and cloned for its spots, which share geometry and material', async () => {
  const h = harness(), mod = await started(h);
  await mod.system!.load();
  assert.deepEqual([...h.loads].sort(), ASSETS.map((q) => q + '#0').sort(), 'LOD0 waits until somebody comes near');
  await detailed(h, mod); await detailed(h, mod);
  assert.deepEqual([...h.loads].sort(), ASSETS.flatMap((q) => [q + '#0', q + '#1']).sort());
  const placed = mod.system!.placements();
  assert.deepEqual([...placed.keys()].sort(), PROP_SITES.map((s) => s.id).sort());
  for (const list of LISTS) for (const level of [0, 1] as const) {
    const { scene } = h.models[list[0]!.kind][level], source = scene.getObjectByName('hull') as Mesh, hulls = list.map((s) => placed.get(s.id)!.getObjectByName(level === 0 ? 'lod1' : 'lod0')!.getObjectByName('hull') as Mesh);
    assert.equal(new Set(hulls).size, list.length);
    for (const q of hulls) { assert.equal(q.geometry, source.geometry); assert.equal(q.material, source.material); assert.notEqual(q, source); }
    assert.equal(scene.parent, null, 'the loaded model itself stays out of the scene');
  }
  mod.dispose();
});

test('26. LOD0 is asked for within 60 m, takes over within 24 m, goes again beyond 28 m, and the other spots keep LOD1', async () => {
  assert.deepEqual([LOD0_FETCH_M, LOD0_ENTER_M, LOD0_LEAVE_M], [60, 24, 28]);
  for (const list of LISTS) {
    const h = harness(), mod = await started(h), [s, other] = list as readonly [PropSite, PropSite], id = PROPS[s.kind].asset + '#1', asked = (): number => h.loads.filter((q) => q === id).length;
    from(h, mod, s, 60.1); await arrive();
    assert.deepEqual([asked(), levels(mod, s)], [0, [true, null]]);
    from(h, mod, s, 59.9); await arrive();
    assert.deepEqual([asked(), levels(mod, s), mod.system!.stats().lod0[s.kind]], [1, [true, false], 'ready']);
    from(h, mod, s, 24.1);
    assert.deepEqual(levels(mod, s), [true, false]);
    // The first time both are shown until LOD0 has really been drawn.
    from(h, mod, s, 23.9);
    assert.deepEqual(levels(mod, s), [true, true]);
    for (let i = 0; i < 200; i++) mod.frame!.stream!(FRAME);
    assert.deepEqual(levels(mod, s), [true, true], 'a LOD0 that the warmup holds back must not leave a gap');
    for (let i = 0; i < HANDOVER_FRAMES - 1; i++) { draw(h.scene); mod.frame!.stream!(FRAME); }
    assert.deepEqual(levels(mod, s), [true, true]);
    draw(h.scene); mod.frame!.stream!(FRAME);
    assert.deepEqual([levels(mod, s), mod.system!.stats().detailed], [[false, true], 1]);
    from(h, mod, s, 27.9);
    assert.deepEqual(levels(mod, s), [false, true], 'no flicker at the border');
    from(h, mod, s, 28.1);
    assert.deepEqual(levels(mod, s), [true, false]);
    from(h, mod, s, 27.9);
    assert.deepEqual(levels(mod, s), [true, false]);
    // From then on every spot of this kind changes at once, and never shows two or none.
    from(h, mod, other, 23.9);
    assert.deepEqual([levels(mod, other), levels(mod, s), asked()], [[false, true], [true, false], 1]);
    for (let d = 140; d > 0; d -= 0.7) { from(h, mod, other, d); for (const q of list) { const [a, b] = levels(mod, q); assert.notEqual(a, b, q.id + ' at ' + d); } }
    mod.dispose();
  }
});

test('27. the detail warmup of the game gets all forty meshes ready with one rehearsal for each of the eight files, and no prop is missing meanwhile', async () => {
  const h = harness();
  // The real files are one mesh each, so the mark on the front of the mock goes.
  for (const k of PROP_KINDS) for (const q of h.models[k]) q.scene.getObjectByName('front')!.removeFromParent();
  const mod = await started(h), root = h.scene.children.find((c) => c.name === MODULE_NAME)!, s = PERGOLA_SITES[0]!;
  // Until the parent has added the name, the group borrows one that the warmup knows.
  if (!isDeferredDetailRoot(root)) root.name = 'ku_signature_props';
  let rehearsals = 0, gaps = 0, seen = false;
  const warmup = new DetailWarmup((meshes) => { rehearsals += meshes.length; let n = 0; return { ready: () => ++n > 6, end() {} }; });
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) {
      mod.frame!.stream!(FRAME);
      warmup.before(h.scene, { hidden: false, spentMs: 1, budgetMs: 3.5, busy: false });
      // Neither a hidden mesh nor one that is being rehearsed reaches the picture.
      const shown = levels(mod, s).map((q, k) => { let on = q === true; mod.system!.placements().get(s.id)!.getObjectByName(k === 0 ? 'lod1' : 'lod0')?.traverse((o) => { if (!o.visible || o === warmup.current) on = false; }); return on; });
      if (shown.includes(true)) seen = true; else if (seen) gaps++;
      draw(h.scene); warmup.after();
    }
  };
  from(h, mod, s, 100); frames(100);
  assert.ok(seen);
  // Somebody appears right beside it, before its LOD0 is there.
  from(h, mod, s, 5); await arrive(); frames(100);
  assert.deepEqual([levels(mod, s), gaps], [[false, true], 0]);
  await detailed(h, mod); frames(400);
  const meshes: Object3D[] = [];
  root.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
  assert.deepEqual([meshes.length, rehearsals, warmup.pending], [40, 8, 0]);
  assert.ok(meshes.every((o) => warmup.isActivated(o)));
  mod.dispose();
});

test('28. both levels stand at their spots at full size with the front ahead, and nothing moves any more', async () => {
  const h = harness(), mod = await started(h), p = new Vector3();
  await detailed(h, mod);
  h.scene.updateMatrixWorld(true);
  for (const s of PROP_SITES) for (const level of ['lod1', 'lod0']) {
    const o = mod.system!.placements().get(s.id)!, spec = PROPS[s.kind], want = seat(anyWorld, s)!, box = new Box3(), back = o.matrixWorld.clone().invert(), part = o.getObjectByName(level)!;
    assert.ok(o.matrixWorld.elements.every((v, i) => Math.abs(v - want.elements[i]!) < 1e-9), s.id);
    part.traverse((q) => {
      assert.equal(q.matrixAutoUpdate, false, s.id);
      if (!(q instanceof Mesh)) return;
      const points = (q.geometry as BufferGeometry).getAttribute('position');
      for (let i = 0; i < points.count; i++) box.expandByPoint(p.fromBufferAttribute(points, i).applyMatrix4(q.matrixWorld).applyMatrix4(back));
    });
    const size = box.getSize(new Vector3());
    assert.ok(Math.abs(box.min.y) < 1e-6 && Math.abs(size.x - spec.width) < 1e-6 && Math.abs(size.y - spec.height) < 1e-6 && Math.abs(size.z - spec.depth) < 1e-6, s.id + ' has another size');
    p.setFromMatrixPosition(part.getObjectByName('front')!.matrixWorld);
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    assert.ok(((p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw)) / d > 0.99, s.id + ' turns its front away');
  }
  mod.dispose();
});

test('29. no shadow is cast, shadows are received, no lamp is left, and physics, keys and HUD are never touched', async () => {
  const h = harness(), used: string[] = [], spy = (name: string): unknown => new Proxy({}, { get: (_t, key) => { used.push(name + '.' + String(key)); return undefined; } });
  const mod = createKuCampusPropsB14({ ...h.services, input: spy('input'), hud: spy('hud'), events: spy('events'), save: spy('save') } as unknown as Services);
  await mod.init();
  await mod.system!.load();
  await detailed(h, mod);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
  });
  assert.equal(meshes, 20 * 2 * 2);
  mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose();
  assert.deepEqual([h.physicsCalls, used], [[], []]);
});

test('30. a prop is drawn within 130 m on the ground plane, at any height, also right after its file came in and after reset()', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  h.camera.position.set(-712, 900, 372);
  const mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  const within = (): string[] => PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 130).map((q) => q.id).sort();
  assert.ok(shown().length >= 1 && shown().length < 20);
  assert.deepEqual(shown(), within(), 'before the first frame');
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    if (on) mod.frame!.stream!(FRAME); else mod.reset!(1);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), within());
  }
  from(h, mod, PROP_SITES[0]!, 0);
  const before = shown();
  assert.ok(before.length > 0 && before.length < 20);
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; mod.frame!.stream!(FRAME); assert.deepEqual(shown(), before, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('31. a frame allocates nothing', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!, spots = PROP_SITES.map((s) => [s.x, s.z] as const);
  await detailed(h, mod);
  const body = /\n  update\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_campus_props_b14/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|[=(,:?]\s*[{[]|for \(const/, 'the optimiser hides small objects from the measurement below, so none may be written down either');
  // The camera goes from spot to spot, so that both levels come and go.
  const run = (n: number): number => { const start = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) { if (i % 64 === 0) { const q = spots[(i / 64) % 20]!; h.camera.position.x = q[0]; h.camera.position.z = q[1]; } stream!(FRAME); } return process.memoryUsage().heapUsed - start; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(run(200_000), run(200_000), run(200_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
  mod.dispose();
});

test('32. dispose() releases the files, frees every shared resource of both levels once and may be repeated', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  await detailed(h, mod);
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  for (const k of PROP_KINDS) for (const q of h.models[k]) assert.deepEqual(q.shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().placed === 0);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.update();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 20, 'the module can start again');
  mod.dispose();
});

test('33. a file that arrives after dispose() is freed, released once and never shown, also when the module has started again', async () => {
  const h = harness('ok', true), mod = createKuCampusPropsB14(h.services);
  await mod.init();
  const old = mod.system!, pending = old.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].map((q) => q.shared.map((c) => c.dispose)), [[1, 1, 1, 1, 1], [0, 0, 0, 0, 0]], k);
  assert.deepEqual([old.stats().placed, h.scene.children.length], [0, 0]);
  const late = harness('ok', true), again = createKuCampusPropsB14(late.services);
  await again.init();
  const first = again.system!, waiting = first.load();
  again.dispose();
  await again.init();
  late.settle();
  await waiting;
  await again.system!.load();
  assert.deepEqual([first.stats().placed, again.system!.stats().placed, late.scene.children.length], [0, 20, 1]);
  // The same for a LOD0 on its way.
  const { kind } = PERGOLA_SITES[0]!, fine = late.models[kind][1].shared;
  from(late, again, PERGOLA_SITES[0]!, 5);
  assert.ok(late.loads.includes(PROPS[kind].asset + '#1'));
  again.dispose();
  await arrive();
  assert.deepEqual([fine.map((c) => c.dispose), late.scene.children.length], [[1, 1, 1, 1, 1], 0]);
});

test('34. missing ground and broken numbers leave a spot out, and no corner hangs above an even slope', async () => {
  const flat = (y: number | null): WorldQuery => ({ ...slope, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    for (const s of PROP_SITES) assert.equal(seat(flat(y), s), null);
    const mod = await started(harness('ok', false, flat(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  const p = new Vector3();
  for (const [s] of LISTS) {
    for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(slope, { ...s!, ...bad }), null);
    assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...s!, lift: 0.13 })!).y - (12.13 - SINK_M)) < 1e-9, s!.id);
  }
  for (const s of PROP_SITES) {
    const m = seat(slope, s)!, { width, depth } = PROPS[s.kind], gaps: number[] = [];
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) { p.set(u * width, 0, v * depth).applyMatrix4(m); gaps.push(p.y - slope.ground(p.x, p.z)!.y - s.lift); }
    assert.ok(Math.abs(Math.max(...gaps) + SINK_M) < 1e-9 && Math.min(...gaps) > -MAX_RELIEF_M[s.kind], s.id + ' lies ' + gaps.map((g) => g.toFixed(3)).join(', '));
  }
});

test('35. the wiring starts the module right behind kuCampusPropsB6, names its group in both lists of the detail warmup and in the two lists of its test, and changes nothing else', () => {
  const rel = 'patches/w30_ku_campus_props_b14_wiring.patch', line = "import { createModule as kuCampusPropsB14 } from '../places/ku_campus_props_b14/module.ts';", entry = "  ['ku_campus_props_b14', always],", patch = text(rel);
  const [modules_, warmup_, listed_] = patch.split(/^(?=diff --git )/m).filter(Boolean);
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((q) => q[1]), ['src/app/modules.ts', 'src/render/detail_warmup.ts', 'tests/render/detail_warmup.test.ts']);
  const plus = (q: string): string[] => q.split('\n').filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = (q: string): string[] => q.split('\n').filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  const behind = (q: string, after: string, name: string): string => { assert.equal(q.split(after).length, 2, after); return q.replace(after, after + name); };
  assert.deepEqual([minus(modules_!).length, plus(modules_!)], [1, [line, behind(minus(modules_!)[0]!, ' kuCampusPropsB6,', ' kuCampusPropsB14,')]]);
  assert.deepEqual([minus(warmup_!).length, plus(warmup_!)], [1, [entry, behind(minus(warmup_!)[0]!, " 'ku_campus_pavilions',", " 'ku_campus_props_b14',")]]);
  // Two lists of names and the length of the first.
  const lines = minus(listed_!), more = lines[2]!.replace(/NEWEST\.length, (\d+)/, (_all, n: string) => 'NEWEST.length, ' + (Number(n) + 1));
  assert.ok(lines.length === 3 && more !== lines[2]);
  assert.deepEqual(plus(listed_!), [behind(lines[0]!, " 'ku_campus_props_b6',", " 'ku_campus_props_b14',"), behind(lines[1]!, " 'ku_campus_pavilions',", " 'ku_campus_props_b14',"), more]);
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts');
  if (modules.includes('kuCampusPropsB14')) { assert.ok(modules.includes(line) && warmup.includes(entry)); assert.match(modules, / kuCampusPropsB6, (?:\w+, )*kuCampusPropsB14, (?:\w+, )*ui,/); assert.equal(warmup.split("'ku_campus_props_b14'").length, 3); }
  else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});
