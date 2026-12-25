/**
 * GameModule ku_hero_props against the real map, the ground that the city generator really draws, the walking lines and lanes of nav.bin, the
 * collision meshes of the landmarks, the modules around it and mock models. The checks of the map need public/data/world.json and nav.bin and are
 * skipped where those files are not there; the one of the collision meshes needs public/assets as well.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Sphere, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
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
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { createModule as anamDriftZones } from '../../src/gameplay/anam_drift_zones/module.ts';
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
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import { HOUSES as BEOPHU_HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { createModule as anamStreetBanners } from '../../src/places/anam_street_banners/module.ts';
import { createModule as anamSubwayCraft } from '../../src/places/anam_subway_craft/module.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { createModule as anamV4PropsB2 } from '../../src/places/anam_v4_props_b2/module.ts';
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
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
import { allCampusMonumentSites, STONE_LANTERN_SITES } from '../../src/places/campus_monuments/sites.ts';
import { createModule as campusSportsCraft } from '../../src/places/campus_sports_craft/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { createModule as campusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import {
  CAMPUS_BENCH_SITES, createKuHeroProps, createModule, CULL_DISTANCE_M, GRANITE_FOUNTAIN_SITES, HeroPropsSystem, BUS_EXTRA_M, MAX_CONTACT_GAP_M, MAX_RELIEF_M, MAX_SLOPE, MIN_CROSSING_CLEARANCE_M,
  MIN_HOLE_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M,
  MIN_WATER_CLEARANCE_M, MODULE_NAME, NEWSPAPER_STAND_SITES, PAVEMENT_LIFT_M, pointOf, PROP_KINDS, PROP_SITES, PROPS, seat, SHUTTLE_BUS_SITES, SINK_M,
} from '../../src/places/ku_hero_props/index.ts';
import type { KuHeroPropsModule, PropKind, PropSite, PropZone } from '../../src/places/ku_hero_props/index.ts';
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
async function started(h: Harness): Promise<KuHeroPropsModule> {
  const mod = createKuHeroProps(h.services);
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
  /** Samples a triangle every 0.15 m and keeps the points for which the ground says so. */
  triangle(source: string, id: string, a: Vector3, b: Vector3, c: Vector3, gap: number, keep: (over: number) => boolean, ground: (x: number, z: number) => number): void {
    const xs = [a.x, b.x, c.x], zs = [a.z, b.z, c.z];
    if (!this.watches(Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs))) return;
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.15));
    for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
      const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n;
      if (this.watches(x, x, z, z) && keep((a.y * u + b.y * v + c.y * w) / n - ground(x, z))) this.add(source, id, x, z, 0, gap);
    }
  }
  /** What comes closer to this footprint than it may, with the distance in metres. */
  against(s: PropSite): string[] {
    const { width, depth } = PROPS[s.kind], reach = Math.hypot(width, depth) / 2 + 5.5, more = s.kind === 'shuttle_bus' ? BUS_EXTRA_M : 0, least = new Map<string, number>();
    for (let i = Math.floor((s.x - reach) / 4); i <= Math.floor((s.x + reach) / 4); i++) for (let k = Math.floor((s.z - reach) / 4); k <= Math.floor((s.z + reach) / 4); k++)
      for (const q of this.#squares.get(Field.#key(i, k))?.values() ?? []) { const d = toBody(s, q.x, q.z) - q.radius; if (d < q.gap + more) least.set(q.what, Math.min(d, least.get(q.what) ?? Infinity)); }
    return [...least].map(([what, d]) => what + ' at ' + d.toFixed(2) + ' m');
  }
  /** Distance to the nearest thing of the city or of another module. */
  nearest(s: PropSite): number {
    const reach = 9;
    let least = Infinity;
    for (let i = Math.floor((s.x - reach) / 4); i <= Math.floor((s.x + reach) / 4); i++) for (let k = Math.floor((s.z - reach) / 4); k <= Math.floor((s.z + reach) / 4); k++)
      for (const q of this.#squares.get(Field.#key(i, k))?.values() ?? []) if (/^(city|module|neighbour|collision)/.test(q.what)) least = Math.min(least, toBody(s, q.x, q.z) - q.radius);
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
  for (const p of m.world.points) if (p.kind === 'crossing') f.add('city crossing', '', p.position.x, p.position.z, 0, 3); else f.add('city point', p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2 : 0.35, gap);
  for (const s of surveyed) { for (const q of s.items) if (!/^(road|streetBanner)/.test(q.kind)) f.add('city survey', q.kind, q.x, q.z, 0.4, gap); for (const q of s.shops) if (q.floor === 0) f.add('city shop', q.id, q.position[0], q.position[1], q.width / 2, 3); }
}

/** Placements that the neighbouring modules publish, with the ground that people need before them. */
function addNeighbours(f: Field): void {
  const wide = MIN_PASSAGE_M, half = (id: string, q: { x: number; z: number; yaw: number }, w: number, d: number, gap = wide): void => f.box('neighbour', id, q, -w, w, -d, d, gap);
  assert.deepEqual(
    [V4_SITES.length, KU_SITES.length, FLEET_SITES.length, SHELTER_SITES.length, BIKE_STATIONS.length, EXIT_SITES.length, STALL_SITES.length, PATIO_SITES.length, FAIR_SITES.length, CLOCK_SITES.length, VIEW_SITES.length, BOARD_SITES.length, BUSKING_SITES.length, HISTORY_SITES.length, CAT_SITES.length, PICKUP_HUBS.length + DROP_SPOTS.length],
    [19, 14, 11, 6, 6, 10, 5, 10, 6, 4, 5, 8, 3, 6, 5, 11], 'a neighbour has other places than the ones that were looked at');
  for (const q of V4_SITES) { const { width: w, depth: d } = V4_PROPS[q.kind]; half(q.id, q, w / 2, d / 2); f.box('neighbour', 'front of ' + q.id, q, -w / 2, w / 2, d / 2, d / 2 + 1.8, MIN_PROP_CLEARANCE_M); }
  for (const q of KU_SITES) {
    const { width, depth, front, openM } = KU_PROPS[q.kind], w = width / 2, d = depth / 2, open = Math.min(5, openM);
    half(q.id, q, w, d);
    // Guests queue before the hatch of a truck, and people read a kiosk.
    if (front === '-x') f.box('neighbour', 'front of ' + q.id, q, -w - open, -w, -d, d, MIN_PROP_CLEARANCE_M); else f.box('neighbour', 'front of ' + q.id, q, -w, w, d, d + open, MIN_PROP_CLEARANCE_M);
  }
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
  put('view', flat(VIEW_SITES)); put('board', flat(BOARD_SITES)); put('stall', flat(STALL_SITES)); put('tent', flat(FAIR_SITES)); put('clock', flat(CLOCK_SITES)); put('stage', flat(BUSKING_SITES)); put('panel', flat(HISTORY_SITES)); put('cats', flat(CAT_SITES)); put('bikes', flat(BIKE_STATIONS));
  put('animal', allHabitatSpots()); put('tiger', TIGER_SITES); put('cheer', [{ id: '', at: CHEER_SPOT }]);
  for (const d of DOG_SPECS) put('dog', [d.home, ...d.patrol].map((q) => ({ id: d.id, at: q })), 1.2);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((n) => { const u = new URL(n, dir); return statSync(u).isDirectory() ? walk(new URL(n + '/', dir)) : n.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let points = 0;
  const dig = (o: unknown, file: string, id: string): void => {
    if (!o || typeof o !== 'object') return;
    // Things to use have fixed places in these files; the rest are marks of missions that people pass.
    const q = o as { x?: unknown; z?: unknown }, gap = /^(map|ku_activities|activities|world_events)\.json/.test(file) && !/litter|rides|speedTraps/.test(id) ? 3 : MIN_PASSAGE_M;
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
  ['anam_street_banners', anamStreetBanners],
];
async function addDrawn(f: Field, world: WorldQuery): Promise<void> {
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), ground = (x: number, z: number): number => world.terrainHeight(x, z);
  for (const [name, create] of DRAWN) {
    const h = harness('missing');
    // Culling must not hide anything from this test.
    h.camera.position.set(Number.NaN, 20, Number.NaN);
    const mod: GameModule = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    // Garlands and signs hang above. Paint lies flat, but nothing may cover the crossings and lines of road_craft either.
    const keep = (over: number): boolean => over <= 3.1 && (over >= 0.06 || (name === 'road_craft' && over > -1));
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
          f.triangle('module', name, ...corners, MIN_PROP_CLEARANCE_M, keep, ground);
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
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

async function fieldAround(m: RealMap, watched: readonly Disc[]): Promise<{ field: Field; collisionFiles: number }> {
  const field = new Field(watched), chunks = new Set<string>();
  for (const [x, z, r] of watched) for (let a = -r - 14; a <= r + 14; a += 14) for (let b = -r - 14; b <= r + 14; b += 14) chunks.add(chunkOf(x + a, z + b));
  addCity(field, m, chunks); addNeighbours(field); addSpots(field); addBuses(field, m.world);
  await addDrawn(field, m.world);
  const marks = await landmarks();
  for (const l of marks) for (const a of l.anchors ?? []) if (a.kind === 'door') field.add('door', l.id + '.' + a.id, ...at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!), 0, 3);
  return { field, collisionFiles: await addCollision(field, m.world) };
}

/** Outdoor floors of the landmarks: they lie on another height than the terrain, and people walk on them. */
interface Floor { readonly id: string; readonly y: number; readonly ring: Ring }
async function floorsOf(): Promise<Floor[]> {
  return (await landmarks()).flatMap((l) => (l.floors ?? []).map((q) => ({ id: l.id + '.' + q.id, y: q.y + l.origin[1]!, ring: q.ring.map(([x, z]) => at({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x!, z!)) })));
}
const FLOORS = await floorsOf();

/** Everything on the map that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(m: RealMap, s: PropSite): string[] {
  const out: string[] = [], body = plan(s, s.kind === 'shuttle_bus' ? 0.2 : 0.1), { file, world } = m, more = s.kind === 'shuttle_bus' ? BUS_EXTRA_M : 0;
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null))) out.push('inside a building');
  // The cities also know the buildings of the shop survey, where that is there.
  const rings: Ring[] = [...m.cities.flatMap((c) => c.footprints.in(s.x - 8, s.z - 8, s.x + 8, s.z + 8).map((f) => f.ring)), ...file.buildings.filter((b) => closeTo(s, b.ring)).map((b) => b.ring)];
  if (rings.some((r) => body.some(([x, z]) => ringDistance(x, z, r) < MIN_WALL_CLEARANCE_M + more))) out.push('at a wall');
  const drive = [...nearWays(s, m.drive, 9), ...nearWays(s, m.lanes, 9)];
  if (body.some(([x, z]) => edgeOf(drive, x, z) < MIN_ROAD_CLEARANCE_M + more || m.cities.some((c) => c.roadEdge(x, z) < MIN_ROAD_CLEARANCE_M + more))) out.push('on the carriageway');
  if (nearWays(s, m.walks, 9).some((q) => toLine(s, q.a, q.b) < MIN_WALK_LINE_CLEARANCE_M + more)) out.push('on a walking line');
  const crossings = nearWays(s, m.crossings, 9), stairs = nearWays(s, m.stairs, 9);
  if (body.some(([x, z]) => edgeOf(crossings, x, z) < MIN_CROSSING_CLEARANCE_M + more)) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M + more))) out.push('at an opening');
  if (m.wet.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M + more))) out.push('at water');
  if (body.some(([x, z]) => edgeOf(stairs, x, z) < MIN_STAIR_CLEARANCE_M + more || m.cities.some((c) => onSteps(c, x, z, MIN_STAIR_CLEARANCE_M)) || ['stairs', 'water', 'indoor', 'ice'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('on stairs');
  if (body.some(([x, z]) => m.cities.some((c) => beforeDoor(c, x, z, 0.3)))) out.push('before a door');
  if (file.areas.some((a) => TAKEN.has(a.kind) && !MAY(s, a) && closeTo(s, a.ring) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch, a building site or in a parking bay');
  // Passages below the lawn are in nobody's way.
  if (FLOORS.some((q) => q.y > world.terrainHeight(s.x, s.z) - 1.5 && closeTo(s, q.ring, 5) && body.some(([x, z]) => inRing(x, z, q.ring)))) out.push('on a floor of a landmark');
  return out;
}
/** A bus may wait in a car park. The map calls the paved plaza of the science campus 'bleachers'; its real steps are in FLOORS and in the collision mesh. */
const MAY = (s: PropSite, a: WorldFile['areas'][number]): boolean => (s.kind === 'shuttle_bus' && a.kind === 'parking') || a.name === '자연계 중앙광장';
const TAKEN: ReadonlySet<string> = new Set(['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground']);

/** How a footprint lies on the drawn ground: levels, relief, and the gaps below wheels, feet and edges. */
interface Lie { readonly relief: number; readonly tilt: number; readonly contact: number; readonly float: number; readonly buried: number; readonly step: number; readonly lift: number; readonly materials: ReadonlySet<string> }
function lieOf(m: RealMap, ix: CityIndex, s: PropSite): Lie | null {
  const matrix = seat(m.world, s);
  if (!matrix) return null;
  const { width: w, depth: d, contact } = PROPS[s.kind], p = new Vector3(), up = new Vector3().setFromMatrixColumn(matrix, 1), materials = new Set<string>();
  let low = Infinity, high = -Infinity, less = Infinity, most = -Infinity, float = -Infinity, buried = 0, touch = 0;
  for (const [x, z] of plan(s, s.kind === 'shuttle_bus' ? 0.2 : 0.05)) {
    const g = drawnAt(m, ix, x, z), y = m.world.ground(x, z)?.y;
    if (!g || y === undefined) return null;
    materials.add(g.material);
    [low, high, less, most] = [Math.min(low, g.y), Math.max(high, g.y), Math.min(less, g.y - y), Math.max(most, g.y - y)];
    // Height of the base above the drawn ground: the plane y = 0 of the model at this point.
    const base = matrix.elements[13]! - (up.x * (x - s.x) + up.z * (z - s.z)) / up.y, gap = base - g.y;
    [float, buried] = [Math.max(float, gap), Math.max(buried, -gap)];
  }
  if (contact) for (const u of [-contact.halfTrack, contact.halfTrack]) for (const v of [contact.back, contact.front]) for (const du of [-0.07, 0, 0.07]) for (const dv of [-0.07, 0, 0.07]) {
    p.set(u + du, 0, v + dv).applyMatrix4(matrix);
    touch = Math.max(touch, Math.abs(p.y - (drawnAt(m, ix, p.x, p.z)?.y ?? Infinity)));
  }
  assert.ok(w > 0 && d > 0);
  return { relief: high - low, tilt: Math.hypot(up.x, up.z) / up.y, contact: touch, float, buried, step: most - less, lift: (most + less) / 2, materials };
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

// ---- the catalogue

const LISTS = [SHUTTLE_BUS_SITES, NEWSPAPER_STAND_SITES, GRANITE_FOUNTAIN_SITES, CAMPUS_BENCH_SITES] as const;

test('01. the catalogue holds two buses, six newspaper stands, five fountains and eight benches with finite numbers and names of their own', () => {
  assert.deepEqual([...LISTS.map((l) => l.length), PROP_SITES.length], [2, 6, 5, 8, 21]);
  assert.deepEqual([new Set(PROP_SITES.map((s) => s.id)).size, new Set(PROP_SITES.map((s) => s.label)).size], [21, 21]);
  LISTS.forEach((l, i) => { for (const s of l) assert.equal(s.kind, PROP_KINDS[i]); });
  for (const s of PROP_SITES) {
    assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI, s.id);
    assert.ok(s.id.startsWith(s.kind + '_') && /[가-힣]/.test(s.label) && (s.lift === 0 || s.lift === PAVEMENT_LIFT_M), s.id);
  }
});

test('02. assets and sizes are the ones of the models', () => {
  assert.deepEqual(ASSETS, ['props.ku_crimson_shuttle_bus', 'props.ku_newspaper_stand', 'props.ku_granite_fountain', 'props.ku_crimson_campus_bench']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[2.492, 2.885, 6.8], [0.596, 1.25, 0.466], [0.802, 1.05, 0.639], [1.8, 0.949, 0.833]]);
  for (const k of PROP_KINDS) { const { contact: c, width: w, depth: d } = PROPS[k]; if (c) assert.ok(c.halfTrack <= w / 2 && c.front <= d / 2 && -c.back <= d / 2 && c.front > 0 && c.back < 0, k); }
  assert.deepEqual(PROP_KINDS.filter((k) => PROPS[k].contact), ['shuttle_bus', 'campus_bench'], 'wheels and feet');
});

/** The files of the models lie beside the game where the assets are there. Their bounds stand in the head of the file, so nothing has to be unpacked. */
const FILES = PROP_KINDS.map((k) => ({ kind: k, url: new URL('public/assets/' + PROPS[k].asset.replace('.', '/') + '.lod1.glb', ROOT) }));
test('03. the real files have the size that the catalogue says, stand on y = 0 and are one mesh each', { skip: FILES.every((f) => existsSync(f.url)) ? false : 'public/assets/props is not there' }, () => {
  for (const { kind, url } of FILES) {
    const b = readFileSync(url), head = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as { nodes: { mesh?: number; translation?: number[]; scale?: number[]; rotation?: number[] }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { min: number[]; max: number[]; normalized?: boolean; componentType: number }[] };
    const node = head.nodes.find((n) => n.mesh !== undefined)!, { min, max, normalized, componentType } = head.accessors[head.meshes[0]!.primitives[0]!.attributes.POSITION]!, unit = normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[componentType]! : 1;
    assert.deepEqual([head.meshes.length, head.meshes[0]!.primitives.length, node.rotation], [1, 1, undefined], kind);
    const size = [0, 1, 2].map((i) => ((max[i]! - min[i]!) / unit) * (node.scale?.[i] ?? 1)), low = (min[1]! / unit) * (node.scale?.[1] ?? 1) + (node.translation?.[1] ?? 0), { width, height, depth } = PROPS[kind];
    [width, height, depth].forEach((want, i) => { assert.ok(Math.abs(size[i]! - want) < 0.002, kind + ' measures ' + size.map((v) => v.toFixed(3)).join(' x ')); });
    assert.ok(Math.abs(low) < 0.002, kind + ' stands at ' + low);
  }
});

test('04. points follow the turn of three.js, fronts look along +z and the doors of a bus lie on its right', () => {
  const p = new Vector3();
  for (const s of PROP_SITES) {
    const turn = new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z);
    p.set(0.7, 0, -1.3).applyMatrix4(turn);
    for (const [x, z] of [pointOf(s, 0.7, -1.3), at(s, 0.7, -1.3)]) assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, s.id);
    const [fx, fz] = at({ x: 0, z: 0, yaw: s.yaw }, 0, 1);
    assert.ok(Math.hypot(fx - Math.sin(s.yaw), fz - Math.cos(s.yaw)) < 1e-9, s.id);
  }
  // Ahead times up is right: +z times +y is -x.
  assert.deepEqual(new Vector3(0, 0, 1).cross(new Vector3(0, 1, 0)).toArray(), [-1, 0, 0]);
});

// ---- the spots on the map

onMap('05. every prop stands near the place it is named after', ({ file }) => {
  const house = (name: string): Ring[] => file.buildings.filter((b) => b.name === name).map((b) => b.ring), hole = (id: string): Ring => file.holes.find((h) => h.id === id)!.ring, area = (name: string): Ring => file.areas.find((a) => a.name === name)!.ring;
  const road = (name: string): Ring[] => file.roads.filter((r) => r.name === name && r.drive).flatMap((r) => r.pts.map((p) => [p])), square = file.areas.find((a) => a.kind === 'pitch' && inRing(-92, 107, a.ring))!.ring, run = (id: string): Ring[] => { const c = COURSES.find((q) => q.id === id)!; return [c.start, ...c.checkpoints.map((q) => q.at)].map((q) => [q]); };
  const anchors: Readonly<Record<PropZone, readonly [Ring[], number]>> = {
    alumni_hall: [house('교우회관'), 12], science_plaza: [[area('자연계 중앙광장')], 0.01], main_gate: [house('고려대학교 정문'), 25], central_plaza: [[hole('central_plaza')], 32], minju_plaza: [[square], 25], sk_future: [house('SK미래관'), 8],
    hana_square: [[area('Hana Square 광장')], 18], beophu: [road('종암로5길'), 35], inchon_trail: [run('squirrel_trail'), 8], street_run: [[[COURSES.find((q) => q.id === 'anam_street_run')!.start]], 20],
    law: [[area('법학관 하늘정원')], 15], aegineung: [[area('애기능동산')], 0.01], humanities: [run('plaza_loop'), 20], business: [[area('경영대학 광장')], 8],
  };
  for (const s of PROP_SITES) {
    const [rings, reach] = anchors[s.zone];
    assert.ok(rings.length > 0, 'the map lost ' + s.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(s.x, s.z, r) : Math.hypot(r[0]![0]! - s.x, r[0]![1]! - s.z))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('06. no footprint touches a building, a carriageway, a walking line, a crossing, an opening, water, stairs, a doorway, a sports ground or a floor of a landmark', (m) => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && MIN_PASSAGE_M >= 1.8 && MIN_WALK_LINE_CLEARANCE_M >= MIN_PASSAGE_M / 2 && MIN_ROAD_CLEARANCE_M >= 0.6 && BUS_EXTRA_M >= 0.4);
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.stairs.length > 50 && m.walks.length > 1000 && m.lanes.length > 1000 && FLOORS.length > 100);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
});

onMap('07. mutants: these checks notice a bad spot of every kind', (m) => {
  const put = (x: number, z: number, yaw = 0, kind: PropKind = 'shuttle_bus'): string[] => problems(m, { ...PROP_SITES[0]!, kind, x, z, yaw });
  for (const kind of PROP_KINDS) {
    assert.ok(put(...middleOf(m.file.buildings.find((b) => b.id === '183068872')!.ring), 0, kind).includes('inside a building'), kind);
    assert.ok(put(...m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]! as unknown as P2, 0, kind).includes('at an opening'), kind);
    assert.ok(put(...m.wet[0]!.ring[0]! as unknown as P2, 0, kind).includes('at water'), kind);
    assert.ok(put(...m.crossings[0]!.a, 0, kind).includes('on a crossing'), kind);
    assert.ok(put(...m.drive[0]!.a, 0, kind).includes('on the carriageway'), kind);
    assert.ok(put(...m.walks[0]!.a, 0, kind).includes('on a walking line'), kind);
    assert.ok(put(...m.stairs[0]!.a, 0, kind).includes('on stairs'), kind);
    assert.ok(put(...middleOf(m.file.areas.find((a) => a.kind === 'construction')!.ring), 0, kind).includes('on a pitch, a building site or in a parking bay'), kind);
  }
  assert.ok(put(-690, 335).length > 0, 'the court of 하나스퀘어');
  // A car park is for buses only.
  const park = m.file.areas.find((a) => a.kind === 'parking' && inRing(148.5, -406.5, a.ring))!;
  assert.ok(park && put(148.5, -406.5, 2.443, 'campus_bench').includes('on a pitch, a building site or in a parking bay'));
  // Every prop moved onto the walking line before it, and every one pushed 1 m towards it when it stood at the limit.
  for (const s of PROP_SITES) { const w = nearestWalk(m, s); assert.ok(problems(m, { ...s, x: w.x, z: w.z }).includes('on a walking line'), s.id); }
});

/** Spots of other things onto which the mutants are moved, by the source that has to notice them. */
const LAMP = map ? [...campusLamps(map.ix)].sort((a, b) => Math.hypot(a.x + 80, a.z) - Math.hypot(b.x + 80, b.z))[0]! : { x: 0, z: 0 };
const TREE = map ? treesOf(map.ix, chunkOf(-120, -100))[0] ?? treesOf(map.ix, chunkOf(-650, 450))[0]! : { x: 0, z: 0 };
const LINE = map ? buildTransitRoutes(map.world)[0]!.points[40]! : { x: 0, z: 0 };
const MUTANTS: readonly (readonly [source: RegExp, x: number, z: number])[] = [
  [/^neighbour coffee_kiosk_02/, V4_SITES[1]!.x, V4_SITES[1]!.z], [/^neighbour recycling_station_02/, V4_SITES[4]!.x, V4_SITES[4]!.z], [/^neighbour stone_lantern_03/, V4_SITES[11]!.x, V4_SITES[11]!.z], [/^neighbour payphone_booth_04/, V4_SITES[18]!.x, V4_SITES[18]!.z],
  [/^neighbour food_truck_02/, KU_SITES[4]!.x, KU_SITES[4]!.z], [/^neighbour taxi_05/, FLEET_SITES[4]!.x, FLEET_SITES[4]!.z], [/^neighbour stage minju_square/, BUSKING_SITES[0]!.x, BUSKING_SITES[0]!.z], [/^neighbour cats aegineung/, CAT_SITES[0]!.x, CAT_SITES[0]!.z],
  [/^neighbour panel science/, HISTORY_SITES[5]!.x, HISTORY_SITES[5]!.z], [/^neighbour tent /, FAIR_SITES[0]!.x, FAIR_SITES[0]!.z], [/^neighbour station /, BIKE_STATIONS[0]!.x, BIKE_STATIONS[0]!.z], [/^neighbour stall /, STALL_SITES[0]!.x, STALL_SITES[0]!.z],
  [/^module anam_cafe_patios/, PATIO_SITES[0]!.x, PATIO_SITES[0]!.z], [/^module anam_bus_shelters/, SHELTER_SITES[0]!.x, SHELTER_SITES[0]!.z], [/^module campus_clocks/, CLOCK_SITES[0]!.x, CLOCK_SITES[0]!.z], [/^module campus_viewpoints/, VIEW_SITES[0]!.x, VIEW_SITES[0]!.z], [/^module campus_boards/, BOARD_SITES[0]!.x, BOARD_SITES[0]!.z],
  [/^spot delivery hana_square/, ...DROP_SPOTS[6]!.at], [/^spot run plaza_loop start/, ...COURSES[0]!.start], [/^spot shuttle main_gate/, ...SHUTTLE_STOPS[0]!.at], [/^spot quiz /, ...QUIZ_SPOTS[0]!.at], [/^bus line ku_shuttle/, LINE.x, LINE.z], [/^city lamp/, LAMP.x, LAMP.z], [/^city (?:tree|prop)/, TREE.x, TREE.z],
];
const watched: readonly Disc[] = [...PROP_SITES.map((s) => [s.x, s.z, s.kind === 'shuttle_bus' ? 12 : 9] as const), ...MUTANTS.map(([, x, z]) => [x, z, 3] as const), [-672, 518, 5]];
const around = map ? await fieldAround(map, watched) : null;

onMap('08. trees, lamps, poles, benches, beds, stops, thirty-five modules, every placement of the neighbours, every place that answers E, the missions and the bus lines stay clear', () => {
  assert.ok(MIN_PROP_CLEARANCE_M >= 0.6 && MIN_SPOT_CLEARANCE_M >= 3.5 && DRAWN.length === 35);
  for (const source of ['city tree', 'city prop', 'city furniture', 'city lamp', 'neighbour', 'module', 'content', 'spot run', 'spot shuttle', 'spot delivery', 'bus line']) assert.ok((around!.field.met.get(source) ?? 0) > 0, 'no ' + source + ' near any prop: the check would be empty');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => !q.startsWith('collision')), [], s.id);
});

onMap('09. mutants: a prop that is moved onto a neighbour is noticed, whatever kind it has and whichever neighbour it is', () => {
  for (const [source, x, z] of MUTANTS) for (const kind of PROP_KINDS) {
    const found = around!.field.against({ ...PROP_SITES[0]!, kind, x, z });
    assert.ok(found.some((q) => source.test(q)), kind + ' on ' + source + ' finds only ' + found.slice(0, 6).join(', '));
  }
});

test('10. no collision mesh of a landmark reaches a footprint, not even where the terrain looks empty', { skip: map && around!.collisionFiles > 0 ? false : 'the collision meshes of public/assets are not there' }, () => {
  assert.ok(around!.collisionFiles >= 41, around!.collisionFiles + ' files');
  for (const s of PROP_SITES) assert.deepEqual(around!.field.against(s).filter((q) => q.startsWith('collision')), [], s.id);
  // The green roof of 자연계 중앙광장 rises from flat terrain that is free on every map.
  const bus = { ...SHUTTLE_BUS_SITES[1]!, x: -672, z: 518 };
  assert.ok(around!.field.against(bus).some((q) => q.startsWith('collision science_plaza')));
});

onMap('11. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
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

onMap('12. stands, fountains and benches stand at the edge of a walk and look onto it', (m) => {
  for (const s of PROP_SITES) {
    if (s.kind === 'shuttle_bus') continue;
    // Some walking lines of nav.bin run along the middle of a carriageway. Nobody reads a newspaper there.
    const w = nearestWalk(m, s), roads = [...nearWays(s, m.drive, 9), ...nearWays(s, m.lanes, 9)];
    assert.ok(edgeOf(roads, w.x, w.z) > 0.3, s.id + ' looks onto a road');
    const ahead_ = ((w.x - s.x) * Math.sin(s.yaw) + (w.z - s.z) * Math.cos(s.yaw)) / w.d, gap = w.d - PROPS[s.kind].depth / 2;
    assert.ok(ahead_ > 0.99, s.id + ' looks ' + ((Math.acos(Math.min(1, ahead_)) * 180) / Math.PI).toFixed(0) + ' degrees past its walk');
    assert.ok(gap >= MIN_WALK_LINE_CLEARANCE_M && gap <= 4.1, s.id + ' is ' + gap.toFixed(2) + ' m from its walk');
  }
});

onMap('13. every bench turns its back to a lawn, a bed or a building, and nobody walks close behind it', (m) => {
  for (const s of CAMPUS_BENCH_SITES) {
    const d = PROPS.campus_bench.depth / 2, [bx, bz] = at(s, 0, -d), wall = Math.min(Infinity, ...m.ix.footprints.in(bx - 8, bz - 8, bx + 8, bz + 8).map((f) => ringDistance(bx, bz, f.ring)));
    const lawn = [0.5, 1, 1.5, 2, 2.5].filter((b) => drawnAt(m, m.ix, ...at(s, 0, -d - b))?.material === 'grass').length;
    assert.ok(lawn >= 4 || wall <= 2.5, s.id + ' has ' + lawn + ' of 5 points of lawn and a wall at ' + wall.toFixed(1) + ' m behind it');
    for (const q of m.walks) if (segmentDistance(s.x, s.z, q.a, q.b) < 4) for (let b = 0; b <= 1.8; b += 0.3) assert.ok(segmentDistance(...at(s, 0, -d - b), q.a, q.b) > 0.5, s.id + ' has people behind it');
  }
});

onMap('14. 1.8 m of open ground lie before every front and before the doors of the buses', (m) => {
  const layout = planLayout(m.ix), things = [...layout.trees.map((t) => [t.x, t.z, 0.35] as const), ...layout.props.map((p) => [p.x, p.z, 0.3] as const)];
  for (const s of PROP_SITES) {
    const close = things.filter(([x, z]) => Math.hypot(x - s.x, z - s.z) < 10), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 10)).map((h) => h.ring), drive = nearWays(s, m.drive, 10), y0 = m.world.ground(s.x, s.z)!.y;
    const look = (x: number, z: number, far: number): void => {
      const where = s.id + ' at ' + far.toFixed(2) + ' m';
      assert.ok(m.cities.every((c) => c.buildingAt(x, z) === null) && m.world.buildingAt(x, z) === null, where + ' looks at a wall');
      assert.ok(!onSteps(m.ix, x, z, 0) && rings.every((r) => !inRing(x, z, r)), where + ' looks into an opening, water or stairs');
      assert.ok(close.every(([a, b, r]) => Math.hypot(a - x, b - z) > r), where + ' looks at a tree or pole');
      assert.ok(Math.abs(m.world.ground(x, z)!.y - y0) < 0.35, where + ' looks at a step');
      assert.ok(edgeOf(drive, x, z) > 0, where + ' serves the carriageway');
    };
    ahead(s, MIN_PASSAGE_M, look);
    if (s.kind === 'shuttle_bus') for (let v = -3.4; v <= 3.4; v += 0.2) for (let b = 0.05; b <= 2; b += 0.1) look(...at(s, -PROPS.shuttle_bus.width / 2 - b, v), b);
  }
});

onMap('15. every footprint lies on one level at the height that the city really draws, with and without the raised pavement of 참살이길', (m) => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of PROP_SITES) for (const ix of m.cities) {
    const l = lieOf(m, ix, s);
    assert.ok(l, s.id + ' stands where nothing is drawn');
    assert.ok(l.step <= 0.012, s.id + ' stands across an edge of ' + l.step.toFixed(3) + ' m');
    assert.ok(Math.abs(l.lift - s.lift) <= 0.006, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + l.lift.toFixed(3));
    for (const q of l.materials) assert.ok(PAVED.has(q) || (q === 'grass' && s.kind === 'campus_bench'), s.id + ' stands on ' + q);
  }
});

onMap('16. stands and fountains stand plumb without a gap below them, and the ground under them is almost level', (m) => {
  for (const s of [...NEWSPAPER_STAND_SITES, ...GRANITE_FOUNTAIN_SITES]) {
    const l = lieOf(m, m.ix, s)!;
    assert.ok(l.tilt === 0 && l.relief <= MAX_RELIEF_M && l.float <= 0.001 && l.buried <= MAX_RELIEF_M + SINK_M + 0.001, s.id + ' ' + JSON.stringify({ ...l, materials: [...l.materials] }));
  }
});

onMap('17. all four wheels of a bus and all four feet of a bench touch the drawn ground within 3 cm, and nothing leans', (m) => {
  assert.ok(MAX_CONTACT_GAP_M <= 0.03 && MAX_SLOPE <= 0.035);
  const x = new Vector3(), y = new Vector3(), z = new Vector3();
  for (const s of [...SHUTTLE_BUS_SITES, ...CAMPUS_BENCH_SITES]) {
    const l = lieOf(m, m.ix, s)!, body = seat(m.world, s)!;
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && body.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(l.contact <= MAX_CONTACT_GAP_M && l.tilt <= MAX_SLOPE, s.id + ' touches within ' + l.contact.toFixed(3) + ' m and leans ' + l.tilt.toFixed(3));
    if (s.kind === 'campus_bench') assert.ok(l.relief <= MAX_RELIEF_M, s.id + ' stands on ' + l.relief.toFixed(3));
    // The bays of the buses are flat over their whole length.
    else assert.ok(l.relief <= 0.03 && l.float <= MAX_CONTACT_GAP_M && l.buried <= MAX_CONTACT_GAP_M, s.id + ' ' + l.relief.toFixed(3));
  }
});

onMap('18. mutants: a bus on a slope, across a kerb or on a hump is noticed', (m) => {
  const bad = (x: number, z: number, yaw = 0): boolean => { const l = lieOf(m, m.ix, { ...SHUTTLE_BUS_SITES[0]!, x, z, yaw }); return !l || l.relief > 0.03 || l.contact > MAX_CONTACT_GAP_M || l.tilt > MAX_SLOPE || l.step > 0.012; };
  for (const s of SHUTTLE_BUS_SITES) assert.equal(bad(s.x, s.z, s.yaw), false, s.id);
  // The slope beside 정문, the way up to 본관, the kerb of 안암로 and the hill of 애기능동산.
  for (const [x, z] of [[30, 5], [-150, -75], [-10, 52], [-640, 470]] as const) assert.ok(bad(x, z), x + ', ' + z);
  const hump = { ...m.world, ground: (x: number, z: number) => ({ y: 10 + 0.05 * Math.sign(x) * Math.sign(z), normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) } as unknown as WorldQuery, p = new Vector3(), flat = { ...SHUTTLE_BUS_SITES[0]!, x: 0, z: 0, yaw: 0 };
  // A plane cannot follow a twisted ground: every wheel is off by the whole twist.
  p.set(0.98, 0, 2.1).applyMatrix4(seat(hump, flat)!);
  assert.ok(Math.abs(Math.abs(p.y - hump.ground(p.x, p.z)!.y) - 0.05) < 1e-6);
});

onMap('19. props keep 6 m between each other, and two of the same kind are never seen side by side', () => {
  assert.ok(MIN_OWN_CLEARANCE_M >= 6);
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) {
    for (const [x, z] of plan(b, 0.3)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
    if (a.kind === b.kind) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 30, a.id + ' and ' + b.id);
  }
});

// ---- the module

test('20. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuHeroPropsModule;
  assert.equal(mod.name, 'ku_hero_props');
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
  assert.equal(mod.system!.stats().placed, 21);
  mod.dispose();
});

test('21. without the files nothing is asked for, drawn or thrown', async () => {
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
  const bare = new HeroPropsSystem({ scene: new Scene(), world: anyWorld });
  await bare.load(); bare.updateCulling(); bare.dispose();
});

test('22. a file that fails or holds no mesh leaves its spots empty, the other models stand, and no rejection escapes', async () => {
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

test('23. each file is loaded once and cloned for its spots, which share geometry and material', async () => {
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

test('24. the detail warmup of the game gets all twenty-one ready with one rehearsal for each of the four models', async () => {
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
  assert.deepEqual([meshes.length, rehearsals, warmup.pending], [21, 4, 0]);
  assert.ok(meshes.every((o) => warmup.isActivated(o)));
  mod.dispose();
});

test('25. models stand at their spots at full size with the front ahead, and nothing moves any more', async () => {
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

test('26. no shadow is cast, shadows are received, no lamp is left, and physics, keys and HUD are never touched', async () => {
  const h = harness(), used: string[] = [], spy = (name: string): unknown => new Proxy({}, { get: (_t, key) => { used.push(name + '.' + String(key)); return undefined; } });
  const mod = createKuHeroProps({ ...h.services, input: spy('input'), hud: spy('hud'), events: spy('events'), save: spy('save') } as unknown as Services);
  await mod.init();
  await mod.system!.load();
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
  });
  assert.equal(meshes, 21 * 2);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose();
  assert.deepEqual([h.physicsCalls, used], [[], []]);
});

test('27. a prop is drawn within 130 m on the ground plane, at any height, also right after its file came in and after reset()', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  h.camera.position.set(-712, 900, 372);
  const mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  const within = (): string[] => PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 130).map((q) => q.id).sort();
  assert.ok(shown().length >= 3 && shown().length < 21);
  assert.deepEqual(shown(), within(), 'before the first frame');
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    if (on) mod.frame!.stream!(FRAME); else mod.reset!(1);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), within());
  }
  const before = shown();
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; mod.frame!.stream!(FRAME); assert.deepEqual(shown(), before, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('28. a frame allocates nothing', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  const body = /updateCulling\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_hero_props/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|[=(,:?]\s*[{[]|for \(const/, 'the optimiser hides small objects from the measurement below, so none may be written down either');
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) stream!(FRAME); return process.memoryUsage().heapUsed - from; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(run(200_000), run(200_000), run(200_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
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
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.updateCulling();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 21, 'the module can start again');
  mod.dispose();
});

test('30. a file that arrives after dispose() is freed, released once and never shown, also when the module has started again', async () => {
  const h = harness('ok', true), mod = createKuHeroProps(h.services);
  await mod.init();
  const old = mod.system!, pending = old.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.deepEqual([old.stats().placed, h.scene.children.length], [0, 0]);
  const late = harness('ok', true), again = createKuHeroProps(late.services);
  await again.init();
  const first = again.system!, waiting = first.load();
  again.dispose();
  await again.init();
  late.settle();
  await waiting;
  await again.system!.load();
  assert.deepEqual([first.stats().placed, again.system!.stats().placed, late.scene.children.length], [0, 21, 1]);
  again.dispose();
});

test('31. missing ground and broken numbers leave a spot out, and a slope never lets a stand or a wheel float', async () => {
  const flat = (y: number | null): WorldQuery => ({ ...slope, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    for (const s of PROP_SITES) assert.equal(seat(flat(y), s), null);
    const mod = await started(harness('ok', false, flat(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const [s] of LISTS) for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(slope, { ...s!, ...bad }), null);
  const p = new Vector3();
  assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...NEWSPAPER_STAND_SITES[0]!, lift: 0.13 })!).y - (12.13 - SINK_M)) < 1e-9);
  for (const s of [SHUTTLE_BUS_SITES[0]!, CAMPUS_BENCH_SITES[0]!]) assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...s, lift: 0 })!).y - 12) < 1e-9, s.id);
  for (const s of PROP_SITES) {
    const m = seat(slope, s)!, { width: w, depth: d, contact: c } = PROPS[s.kind];
    for (const [u, v] of c ? [[c.halfTrack, c.front], [-c.halfTrack, c.front], [c.halfTrack, c.back], [-c.halfTrack, c.back]] as const : [[w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2], [0, 0]] as const) {
      p.set(u, 0, v).applyMatrix4(m);
      const gap = p.y - slope.ground(p.x, p.z)!.y - s.lift;
      assert.ok(c ? Math.abs(gap) < 1e-3 : gap <= 0, s.id + ' has a point ' + gap.toFixed(4) + ' m off the slope');
    }
  }
});

test('32. the wiring adds one import and one entry right behind anamV4PropsB2 and before ui, and nothing else', () => {
  const rel = 'patches/w23_ku_hero_props_wiring.patch', line = "import { createModule as kuHeroProps } from '../places/ku_hero_props/module.ts';", patch = text(rel), lines = patch.split('\n');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((q) => q[1]), ['src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace(' kuSignatureProps, anamV4PropsB2, ui,', ' kuSignatureProps, anamV4PropsB2, kuHeroProps, ui,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('kuHeroProps')) { assert.ok(modules.includes(line)); assert.match(modules, / anamV4PropsB2, (?:\w+, )*kuHeroProps, (?:\w+, )*ui,/); }
  else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});
