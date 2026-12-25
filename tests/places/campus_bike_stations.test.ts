/**
 * GameModule 'campus_bike_stations' against the real map, the ground that the city generator really draws, everything the other modules put
 * near the ground, and mock bikes. Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import {
  Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Texture, Vector3,
} from 'three/webgpu';
import type { BufferGeometry, InstancedBufferAttribute, Material } from 'three/webgpu';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { ALLEY_SITES, EXTENTS as ALLEY_EXTENTS } from '../../src/places/anam_alley_craft/sites.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { EAT_RADIUS_M, STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import {
  ATLAS_H, ATLAS_W, BIKE_ASSET, BIKE_SIZE_M, BIKE_STATIONS, BIKE_V_M, bikeMatrix, BIKES_PER_STATION, BikeStationsSystem, buildKiosk, buildPanels, buildRail,
  createCampusBikeStations, createModule, createStationAtlas, CULL_DISTANCE_M, DOCK_U_M, glowOf, GREEN, GUIDE_LINES, GUIDE_PART, HALF_D_M, HALF_W_M, KIOSK_HEIGHT_M,
  KIOSK_U_M, KIOSK_V_M, kioskMatrix, MAX_DRAW_CALLS, MAX_WHEEL_GAP_M, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_LANE_CLEARANCE_M, MIN_PASSAGE_M,
  MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_STOP_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M,
  MODULE_NAME, namePart, nameShift, partUv, PAVEMENT_LIFT_M, pointOf, railMatrix, SERVICE_NAME, SIGN_GLOW, SKIRT_M, TITLE_PART, TYRES_M,
} from '../../src/places/campus_bike_stations/index.ts';
import type { BikeStation, CampusBikeStationsModule } from '../../src/places/campus_bike_stations/index.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [number, number];
const ROOT = new URL('../../', import.meta.url);
const FOLDER = 'src/places/campus_bike_stations/';
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
/** The city as the game builds it. The shop survey is part of it where the private files are present. */
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));

// ---- geometry of the map, written out here so that the module does not check itself

const inRing = (x: number, z: number, ring: readonly (readonly number[])[]): boolean => {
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
const ringDistance = (x: number, z: number, ring: readonly (readonly number[])[]): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
/** Points at most 0.15 m apart over the whole footprint, edges included. */
const plan = (s: BikeStation): P2[] => {
  const nu = Math.ceil((2 * HALF_W_M) / 0.15), nv = Math.ceil((2 * HALF_D_M) / 0.15), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, HALF_W_M * ((2 * i) / nu - 1), HALF_D_M * ((2 * k) / nv - 1)));
  return out;
};
/** Distance from a point to the footprint; 0 inside. */
function toBody(s: BikeStation, x: number, z: number): number {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - HALF_W_M), Math.max(0, Math.abs(dx * sin + dz * cos) - HALF_D_M));
}
/** Least distance from the footprint to a line, sampled every 0.1 m. */
function toLine(s: BikeStation, a: P2, b: P2): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
  let least = Infinity;
  for (let i = 0; i <= n; i++) least = Math.min(least, toBody(s, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n));
  return least;
}
const near = (x: number, z: number, reach: number): readonly BikeStation[] => BIKE_STATIONS.filter((s) => Math.abs(s.x - x) < reach && Math.abs(s.z - z) < reach);
/** Nothing with this radius at this point may come closer to a station than the gap. Returns how many stations were near enough to matter. */
function keep(what: string, x: number, z: number, radius: number, gap = MIN_PROP_CLEARANCE_M): number {
  for (const s of near(x, z, 9)) assert.ok(toBody(s, x, z) - radius >= gap, s.id + ' and ' + what + ' at ' + x.toFixed(2) + ', ' + z.toFixed(2) + ': ' + (toBody(s, x, z) - radius).toFixed(2) + ' m');
  return near(x, z, 14).length;
}
function keepBox(what: string, q: { x: number; z: number; yaw: number }, x0: number, x1: number, z0: number, z1: number, gap = MIN_PROP_CLEARANCE_M): number {
  if (near(q.x, q.z, 20).length === 0) return 0;
  const nu = Math.max(1, Math.ceil((x1 - x0) / 0.15)), nv = Math.max(1, Math.ceil((z1 - z0) / 0.15));
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) keep(what, ...pointOf(q, x0 + ((x1 - x0) * i) / nu, z0 + ((z1 - z0) * k) / nv), 0, gap);
  return 1;
}

interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const STAIRS = waysOf(file.roads.filter((r) => r.kind === 'steps'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
/** Metres to the edge of the nearest of these ways, negative on it. */
const edge = (s: BikeStation, list: readonly Way[]): number => {
  const close = list.filter((w) => segmentDistance(s.x, s.z, w.a, w.b) < w.half + 15);
  return Math.min(Infinity, ...plan(s).map(([x, z]) => close.reduce((d, w) => Math.min(d, segmentDistance(x, z, w.a, w.b) - w.half), Infinity)));
};
/** Lanes as crates/sim/src/roads.rs lays them out: lane count by width, traffic keeps right. */
const { LANES, WALKS } = (() => {
  const { nav } = world, lanes: { a: P2; b: P2 }[] = [], walks: { a: P2; b: P2 }[] = [];
  const node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  const drives = new Set<string>();
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Drive) drives.add(nav.edgesU[e * 8] + '>' + nav.edgesU[e * 8 + 1]);
  for (let e = 0; e < nav.edgeCount; e++) {
    const from = nav.edgesU[e * 8]!, to = nav.edgesU[e * 8 + 1]!, flags = nav.edgesU[e * 8 + 5]!, a = node(from), b = node(to), length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.05) continue;
    if (flags & NavEdgeFlag.Walk) walks.push({ a, b });
    if (!(flags & NavEdgeFlag.Drive)) continue;
    const both = drives.has(to + '>' + from), hw = nav.edgesF[e * 8 + 3]!, room = both ? hw : 2 * hw;
    const n = Math.min(Math.max(1, Math.min(4, nav.edgesU[e * 8 + 6]!)), Math.max(1, Math.floor(room / 2.7))), dx = (b[0] - a[0]) / length, dz = (b[1] - a[1]) / length;
    for (let k = 0; k < n; k++) { const o = both ? (hw * (k + 0.5)) / n : -hw + (2 * hw * (k + 0.5)) / n; lanes.push({ a: [a[0] - dz * o, a[1] + dx * o], b: [b[0] - dz * o, b[1] + dx * o] }); }
  }
  return { LANES: lanes, WALKS: walks };
})();
const linesNear = (s: BikeStation, list: readonly { a: P2; b: P2 }[], reach: number): readonly { a: P2; b: P2 }[] => list.filter((q) => segmentDistance(s.x, s.z, q.a, q.b) < reach);

// ---- the ground as it is drawn: the mesh of the city generator, and the pavers that hospital_district lays on it

type Corner = readonly [number, number, number];
interface Facet { readonly t: readonly [Corner, Corner, Corner]; readonly material: string }
const drawnChunks = new Map<string, Map<string, Facet[]>>();
function facetsAt(x: number, z: number): readonly Facet[] {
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

// ---- a scene without a browser, and a bike without a file

/** Size and stance of the real model: two tyres on y = 0, the basket in front at +z. Nested like a file of the asset lane, with a lamp that must go. */
function mockBike(): { scene: Group; shared: { dispose: number }[] } {
  const scene = new Group(), inner = new Group(), map = new Texture();
  const paint = new MeshStandardMaterial({ map }), rubber = new MeshStandardMaterial(), frame = new BoxGeometry(BIKE_SIZE_M.width, 0.5, BIKE_SIZE_M.length), wheel = new BoxGeometry(0.07, 0.57, 0.57);
  inner.position.y = 0.1;
  inner.add(new PointLight(0xffffff, 3));
  const hull = new Mesh(frame, paint);
  hull.name = 'frame';
  hull.castShadow = true;
  hull.position.y = BIKE_SIZE_M.height - 0.25 - 0.1;
  inner.add(hull);
  for (const [name, z] of [['front', TYRES_M.front], ['back', TYRES_M.back]] as const) { const w = new Mesh(wheel, rubber); w.name = name; w.castShadow = true; w.position.set(0, 0.285 - 0.1, z); inner.add(w); }
  scene.add(inner);
  const shared = [map, paint, rubber, frame, wheel].map((r) => { const c = { dispose: 0 }; (r as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => { c.dispose++; }); return c; });
  return { scene, shared };
}
type Outcome = 'ok' | 'missing' | 'broken' | 'empty';
interface Harness {
  readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly hud: Record<string, unknown>;
  readonly loads: string[]; readonly releases: string[]; readonly calls: string[]; readonly bike: ReturnType<typeof mockBike>; settle(): void;
}
function harness(outcome: Outcome = 'ok', held = false, ground: WorldQuery = world): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), loads: string[] = [], releases: string[] = [], calls: string[] = [], bike = mockBike();
  camera.position.set(BIKE_STATIONS[0]!.x, 20, BIKE_STATIONS[0]!.z);
  let settle = (): void => {};
  const gate = held ? new Promise<void>((r) => { settle = r; }) : Promise.resolve();
  const assets = {
    has: (id: string) => outcome !== 'missing' && id === BIKE_ASSET, all: () => [], entry: () => { throw new Error('no entry'); }, release: (id: string) => { releases.push(id); },
    async load(id: string) { loads.push(id); await gate; if (outcome === 'broken') throw new Error(id + ' returned 404'); return { scene: outcome === 'empty' ? new Group() : bike.scene }; },
  };
  const spy = (port: string, answer: unknown): unknown => new Proxy({}, { get: (_t, name) => () => { calls.push(port + '.' + String(name)); return answer; } });
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1 }, hud = { prompt: null, screen: 'playing', toasts: [], markers: [] };
  const services = { world: ground, scene, camera, environment, physics: spy('physics', 1), assets, save, events: quiet, input: spy('input', false), places: quiet, entities: quiet, hud, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, hud, loads, releases, calls, bike, settle: () => { settle(); } };
}
async function started(h: Harness): Promise<CampusBikeStationsModule> {
  const mod = createCampusBikeStations(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const eachVertex = (g: BufferGeometry, f: (v: Vector3, i: number) => void): void => { const at = g.getAttribute('position'), v = new Vector3(); for (let i = 0; i < at.count; i++) f(v.fromBufferAttribute(at, i), i); };

// ---- places

test('01. campus_bike_stations is a module of its own with one group at the origin, and init() may run twice', async () => {
  const h = harness('missing'), mod = createModule(h.services) as CampusBikeStationsModule;
  assert.equal(mod.name, 'campus_bike_stations');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.length, 1);
  const root = h.scene.children[0]!;
  assert.deepEqual([root.name, root.type, ...root.position.toArray(), ...root.rotation.toArray().slice(0, 3)], ['campus_bike_stations', 'Group', 0, 0, 0, 0, 0, 0]);
  assert.ok(isDeferredDetailRoot(root), 'the detail warmup knows the group by its name and place');
  assert.equal(mod.system!.placements.length, 6, 'every station finds its ground');
  mod.dispose();
});

test('02. six stations with their numbers and names, each near the place it is named after', () => {
  assert.deepEqual(BIKE_STATIONS.map((s) => s.number + ' ' + s.name), ['#1304 안암역 앞', '#1308 고려대 정문', '#1312 고려대역 앞', '#1315 하나스퀘어 앞', '#1319 고대안암병원 앞', '#1322 법학관 후문']);
  assert.equal(new Set(BIKE_STATIONS.map((s) => s.id)).size, 6);
  const exits = (x: number, z: number): P2[] => file.points.filter((p) => p.kind === 'subway_entrance' && Math.hypot(p.p[0] - x, p.p[1] - z) < 110).map((p) => p.p);
  const houses = (name: string): P2[] => file.buildings.filter((b) => b.name === name).flatMap((b) => b.ring as readonly P2[]);
  const anchors: Readonly<Record<BikeStation['id'], readonly [readonly P2[], number]>> = {
    anam_station: [exits(-440, 215), 35], main_gate: [[[0, 0]], 30], korea_univ_station: [exits(170, -180), 12], hana_square: [houses('하나스퀘어 유리건물'), 45],
    // The medical complex, whose front hall hospital_district draws at this point. 종암로5길 is the lane behind the law school.
    hospital: [[[-605.33, 64.65]], 20], law_back: [file.roads.filter((r) => r.drive && r.name === '종암로5길').flatMap((r) => r.pts as readonly P2[]), 20],
  };
  for (const s of BIKE_STATIONS) {
    const [at, reach] = anchors[s.id];
    assert.ok(at.length > 0, 'the map lost ' + s.id);
    const d = Math.min(...at.map(([x, z]) => Math.hypot(x - s.x, z - s.z)));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(0) + ' m from its place');
    for (const q of BIKE_STATIONS) assert.ok(q === s || Math.hypot(q.x - s.x, q.z - s.z) > 100, s.id + ' and ' + q.id);
  }
});

test('03. no station enters a building, and 2 m stay free before every wall', () => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 2);
  let least = Infinity;
  for (const s of BIKE_STATIONS) for (const [x, z] of plan(s)) {
    assert.equal(world.buildingAt(x, z), null, s.id);
    for (const f of ix.footprints.in(x - 6, z - 6, x + 6, z + 6)) { const d = ringDistance(x, z, f.ring); least = Math.min(least, d); assert.ok(d >= MIN_WALL_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + f.info.id); }
  }
  assert.ok(least < 6, 'the check must have met walls');
});

test('04. no station stands before a campus door, a door of a landmark or a surveyed shop', async () => {
  let doors = 0;
  const check = (what: string, x: number, z: number): void => { doors++; for (const s of near(x, z, 12)) assert.ok(toBody(s, x, z) >= 3, s.id + ' stands before ' + what); };
  for (const s of BIKE_STATIONS) for (const [x, z] of plan(s)) assert.equal(beforeDoor(ix, x, z, 0.3), false, s.id);
  for (const l of await landmarks()) for (const a of l.anchors ?? []) if (a.kind === 'door') { const [x, z] = pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!); check(l.id + '.' + a.id, x, z); }
  for (const f of shopFiles()) for (const q of f.shops) if (q.floor === 0) check(q.id, q.position[0], q.position[1]);
  assert.ok(doors >= 30, doors + ' doors');
});

test('05. every station stays off the carriageway and away from the lanes of the simulated traffic', () => {
  for (const s of BIKE_STATIONS) {
    const d = edge(s, DRIVE);
    assert.ok(d >= MIN_ROAD_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from the carriageway');
    for (const [x, z] of plan(s)) assert.ok(ix.roadEdge(x, z) >= MIN_ROAD_CLEARANCE_M, s.id + ' by the index of the city');
    for (const q of linesNear(s, LANES, 10)) assert.ok(toLine(s, q.a, q.b) >= MIN_LANE_CLEARANCE_M, s.id + ' is ' + toLine(s, q.a, q.b).toFixed(2) + ' m from a lane');
  }
  assert.ok(Math.min(...BIKE_STATIONS.map((s) => edge(s, DRIVE))) < 2, 'the check must have met kerbs');
});

test('06. crossings stay free, and a passage of 1.8 m along every line on which people walk', () => {
  assert.ok(MIN_PASSAGE_M >= 1.8);
  let met = 0;
  for (const s of BIKE_STATIONS) {
    assert.ok(edge(s, CROSSINGS) >= MIN_CROSSING_CLEARANCE_M, s.id + ' is ' + edge(s, CROSSINGS).toFixed(2) + ' m from a crossing');
    for (const p of world.points) if (p.kind === 'crossing') assert.ok(toBody(s, p.position.x, p.position.z) >= 3, s.id + ' hides a crossing');
    for (const q of linesNear(s, WALKS, 8)) { met++; const d = toLine(s, q.a, q.b); assert.ok(d >= MIN_PASSAGE_M / 2, s.id + ' is ' + d.toFixed(2) + ' m from a walking line'); }
  }
  assert.ok(met >= 6 && CROSSINGS.length > 100, met + ' lines');
});

test('07. whoever takes a bike out has 1.8 m of open, level ground behind it', () => {
  for (const s of BIKE_STATIONS) for (const u of [-1.6, -0.8, 0, 0.8, 1.6]) for (let d = 0.1; d <= MIN_PASSAGE_M; d += 0.1) {
    const [x, z] = pointOf(s, u, HALF_D_M + d), g = world.ground(x, z);
    assert.equal(world.buildingAt(x, z), null, s.id + ' faces a wall');
    assert.ok(g && !['stairs', 'water', 'indoor'].includes(g.surface), s.id + ' faces ' + g?.surface);
    assert.ok(ix.roadEdge(x, z) >= 0, s.id + ' lets bikes out onto the road');
  }
});

test('08. no station touches a stair, an opening of the terrain or water', () => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6);
  for (const s of BIKE_STATIONS) {
    assert.ok(edge(s, STAIRS) >= MIN_STAIR_CLEARANCE_M, s.id + ' at a stair');
    for (const [x, z] of plan(s)) {
      for (const h of file.holes) assert.ok(ringDistance(x, z, h.ring) >= MIN_HOLE_CLEARANCE_M, s.id + ' at ' + h.id);
      for (const a of WET) assert.ok(ringDistance(x, z, a.ring) >= MIN_WATER_CLEARANCE_M, s.id + ' at water');
      assert.equal(onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M), false, s.id + ' on steps');
      assert.ok(!['stairs', 'water', 'indoor', 'ice', 'asphalt'].includes(world.ground(x, z)!.surface), s.id);
    }
  }
});

test('09. no station stands on a floor that a landmark lays outdoors, or in a parking bay or a sports ground', async () => {
  for (const l of await landmarks()) for (const f of l.floors ?? []) {
    const ring = f.ring.map(([x, z]) => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x!, z!)), y = f.y + l.origin[1]!;
    // Passages below the street are in nobody's way.
    for (const s of BIKE_STATIONS) if (ringDistance(s.x, s.z, ring) < 4 && y > world.terrainHeight(s.x, s.z) - 1.5) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
  }
  for (const a of file.areas) if (['pitch', 'track', 'parking', 'parking_space', 'bleachers', 'construction'].includes(a.kind)) for (const s of BIKE_STATIONS) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, a.ring), false, s.id + ' in ' + a.kind);
});

test('10. trees, lamps, poles, signals, benches, bins, beds, shrubs and stops of the city stay clear', () => {
  const seen = { tree: 0, prop: 0, furniture: 0, pole: 0 };
  for (const keepOut of [[], [...CHAMSARI_STANDS, ...HERO_STANDS].map((q) => [q.x, q.z] as const)]) {
    const layout = planLayout(ix, keepOut);
    for (const t of layout.trees) seen.tree += keep(t.name, t.x, t.z, 0.35);
    for (const p of layout.props) seen.prop += keep(p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.2 : 0.45, 0.3);
  }
  for (const key of new Set(BIKE_STATIONS.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    for (const p of furnitureOf(ix, key)) { seen.furniture++; keepBox(p.kind, p, -EXTENT[p.kind][0], EXTENT[p.kind][0], -EXTENT[p.kind][1], EXTENT[p.kind][1]); }
    for (const t of treesOf(ix, key)) seen.tree += keep('tree', t.x, t.z, 0.35);
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.4);
    for (const q of signalsOf(ix, key)) keep('signal', q.x, q.z, 0.3);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.3) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0);
  }
  for (const p of campusLamps(ix)) seen.pole += keep('campus lamp', p.x, p.z, 0.2);
  for (const r of ix.data.roads) for (const p of polesOf(ix, r)) seen.pole += keep('pole', p.x, p.z, 0.2);
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2.5 : 0.35);
  for (const f of shopFiles()) for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) keep(q.kind, q.x, q.z, 0.4);
  assert.ok(seen.tree > 0 && seen.prop > 5 && seen.furniture > 0 && seen.pole > 0, JSON.stringify(seen));
});

test('11. nothing overlaps what the districts, the hospital and the heroes set down, and the old bike racks stay 3 m away', () => {
  let met = 0;
  for (const q of FRONT_STANDS) {
    const { min, max, mount } = FRONT_KINDS[q.model];
    if (mount === 'ground' || q.lift + min[1] < 2.2) met += keepBox(q.id, { ...q, yaw: q.turn }, min[0], max[0], min[2], max[2], /bike/.test(q.model) ? 3 : MIN_PROP_CLEARANCE_M);
  }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); met += keepBox(q.id, { ...q, yaw: q.turn }, -w, w, -d, d); }
  for (const q of HERO_STANDS) if (q.fixedY === null) met += keepBox(q.id, { ...q, yaw: q.turn }, -1.2, 1.2, -0.8, 0.8);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; met += keepBox(q.kind, q, -foot[0]!, foot[0]!, -foot[1]!, foot[1]!, q.kind === 'bike_rack' ? 3 : MIN_PROP_CLEARANCE_M); }
  for (const q of beophu.STANDS) if (q.up === undefined || q.up <= 2.2) { const [a, b, c, d] = beophu.boxOf(q); met += keepBox(q.id, { x: q.x, z: q.z, yaw: q.turn }, a, b, c, d, q.model === 'bike_rack' ? 3 : MIN_PROP_CLEARANCE_M); }
  assert.ok(met > 20, met + ' things');
});

test('12. every spot of world_interactions stays 3 m away, every shuttle stop and viewpoint 3.5 m, measured from the edge of the station', () => {
  assert.ok(MIN_SPOT_CLEARANCE_M >= 3 && MIN_STOP_CLEARANCE_M >= 3.5);
  const spots = allInteractionPoints();
  assert.ok(spots.length > 50 && spots.filter((p) => p.id.startsWith('bike.')).length === 4);
  const far = (id: string, x: number, z: number, gap: number): void => { for (const s of BIKE_STATIONS) assert.ok(toBody(s, x, z) >= gap, s.id + ' is ' + toBody(s, x, z).toFixed(2) + ' m from ' + id); };
  for (const p of spots) far(p.id, p.at[0], p.at[1], MIN_SPOT_CLEARANCE_M);
  assert.deepEqual([STOPS.length, VIEW_SITES.length], [6, 5]);
  for (const p of STOPS) far('shuttle ' + p.id, p.at[0], p.at[1], MIN_STOP_CLEARANCE_M);
  for (const p of QUIZ_SPOTS) far('quiz ' + p.id, p.at[0], p.at[1], MIN_SPOT_CLEARANCE_M);
  for (const p of VIEW_SITES) far('view ' + p.id, p.x, p.z, MIN_STOP_CLEARANCE_M);
});

test('13. no overlap with the parked vehicles, the things of the alleys, food stalls, speed cameras, bus shelters and clocks', () => {
  assert.deepEqual([FLEET_SITES.length, ALLEY_SITES.length, STALL_SITES.length, SPEED_TRAPS.length], [11, 92, 5, 6]);
  for (const q of FLEET_SITES) { const { width, length } = VEHICLES[q.kind]; keepBox(q.id, q, -width / 2, width / 2, -length / 2, length / 2, MIN_PASSAGE_M); }
  for (const q of ALLEY_SITES) { const { halfW, halfD } = ALLEY_EXTENTS[q.kind]; keepBox(q.id, q, -halfW, halfW, -halfD, halfD, 1); }
  for (const s of BIKE_STATIONS) {
    for (const q of STALL_SITES) assert.ok(toBody(s, q.x, q.z) >= EAT_RADIUS_M, s.id + ' stands at ' + q.id);
    for (const q of SPEED_TRAPS) assert.ok(toBody(s, q.pole[0], q.pole[1]) >= 3, s.id + ' stands at ' + q.id);
    for (const q of [...SHELTER_SITES, ...CLOCK_SITES]) assert.ok(toBody(s, q.x, q.z) >= 5, s.id + ' stands at the shelter or clock ' + q.id);
  }
});

test('14. jobs, sports, badges, animals, umbrella stands and every point of the missions stay free', () => {
  const spots: { id: string; x: number; z: number }[] = [
    ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1] })), ...TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...allHabitatSpots().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...DOG_SPECS.flatMap((d) => [d.home, ...d.patrol].map((p) => ({ id: d.id, x: p[0], z: p[1] }))), ...UMBRELLA_STAND_SITES.map((q) => ({ id: q.id, x: q.x, z: q.z })),
  ];
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) spots.push({ id, x: q.x, z: q.z });
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) spots.push({ id, x: o[0] as number, z: o[o.length - 1] as number });
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots.length > 2000, spots.length + ' points');
  for (const q of spots) for (const s of near(q.x, q.z, 8)) assert.ok(toBody(s, q.x, q.z) >= 1.2, s.id + ' is ' + toBody(s, q.x, q.z).toFixed(2) + ' m from ' + q.id);
});

test('15. nothing that eighteen neighbouring modules draw near the ground comes close, and no painted crossing lies below a station', async () => {
  const names = [
    'places/campus_terraces', 'places/campus_boards', 'places/campus_monuments', 'places/campus_flora', 'places/campus_festival', 'places/landmark_craft', 'places/science_beophu_craft', 'places/water_craft', 'places/road_craft',
    'places/anam_signage_craft', 'places/campus_arch_detail', 'places/campus_viewpoints', 'places/anam_alley_craft', 'places/anam_food_stalls', 'gameplay/world_interactions', 'gameplay/anam_speed_traps',
    'places/anam_bus_shelters', 'places/campus_clocks',
  ];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4();
  for (const name of names) {
    const h = harness('missing');
    // Culling must not hide anything from this test.
    h.camera.position.set(Number.NaN, 20, Number.NaN);
    const { createModule: create } = (await import('../../src/' + name + '/module.ts')) as { createModule: ModuleFactory };
    const mod: GameModule = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    let triangles = 0;
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          if (!BIKE_STATIONS.some((s) => Math.min(a.x, b.x, c.x) < s.x + 4 && Math.max(a.x, b.x, c.x) > s.x - 4 && Math.min(a.z, b.z, c.z) < s.z + 4 && Math.max(a.z, b.z, c.z) > s.z - 4)) continue;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.2));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n, over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            // Garlands and awnings hang above. Paint lies flat, but nobody may stand on it either.
            if (over > 2.6 || (over < 0.06 && name !== 'places/road_craft')) continue;
            for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) >= 0.4, s.id + ' and ' + o.name + ' of ' + name);
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('16. the bus lines of campus_transit and their stops pass every station', () => {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  for (const r of routes) {
    for (const p of r.points) for (const s of near(p.x, p.z, 8)) assert.ok(toBody(s, p.x, p.z) >= 1.25 + 0.5, s.id + ' stands in the way of ' + r.spec.label);
    for (const q of r.stops) for (const s of BIKE_STATIONS) assert.ok(toBody(s, q.x, q.z) >= 5, s.id + ' stands at the stop ' + q.name);
  }
});

// ---- the ground

test('17. every station stands at the height of the paving that is really drawn, with all bikes on paved ground', () => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of BIKE_STATIONS) {
    let [low, high] = [Infinity, -Infinity];
    for (const [x, z] of plan(s)) {
      const d = drawnAt(x, z);
      assert.ok(d, s.id + ' stands where nothing is drawn');
      const lift = d.y - world.ground(x, z)!.y;
      [low, high] = [Math.min(low, lift), Math.max(high, lift)];
      const v = (x - s.x) * Math.sin(s.yaw) + (z - s.z) * Math.cos(s.yaw);
      // Only the rail behind the wheels may lie along the edge of a lawn.
      assert.ok(PAVED.has(d.material) || (d.material === 'grass' && v < BIKE_V_M - TYRES_M.front - 0.2), s.id + ' has wheels on ' + d.material);
    }
    assert.ok(high - low <= 0.012, s.id + ' stands across an edge of ' + (high - low).toFixed(3) + ' m');
    assert.ok(Math.abs((low + high) / 2 - s.lift) <= 0.006, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + low.toFixed(3) + ' to ' + high.toFixed(3));
  }
  assert.ok(BIKE_STATIONS.some((s) => s.lift === PAVEMENT_LIFT_M), 'one of them stands on a raised pavement');
});

test('18. rail and bikes lie on the slope without shear, tyres touch the drawn ground, and the pillar stands upright in it', () => {
  const p = new Vector3(), [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
  for (const s of BIKE_STATIONS) {
    const rail = railMatrix(world, s)!, kiosk = kioskMatrix(world, s)!;
    rail.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && rail.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(y.y > 0.997, s.id + ' stands on a slope');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    DOCK_U_M.forEach((_, dock) => {
      const bike = bikeMatrix(rail, dock);
      for (const at of [TYRES_M.front, TYRES_M.back]) { p.set(0, 0, at).applyMatrix4(bike); const gap = p.y - drawnAt(p.x, p.z)!.y; assert.ok(Math.abs(gap) <= MAX_WHEEL_GAP_M, s.id + ' has a tyre ' + gap.toFixed(3) + ' m off the ground'); }
    });
    assert.deepEqual(kiosk.elements.slice(4, 7), [0, 1, 0], s.id + ' has a leaning pillar');
    for (const u of [-0.25, 0.25]) for (const v of [-0.15, 0.15]) {
      p.set(u, 0, v).applyMatrix4(kiosk);
      const over = p.y - drawnAt(p.x, p.z)!.y;
      assert.ok(over - SKIRT_M < -0.04 && over > -0.02, s.id + ' has a corner of the pillar ' + over.toFixed(3) + ' m off the ground');
    }
  }
});

// ---- shapes

test('19. shapes are finite, stay inside the footprint, reach below the ground and look outwards', () => {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let triangles = 0;
  for (const [g, du, dv] of [[buildRail(), 0, 0], [buildKiosk(), KIOSK_U_M, KIOSK_V_M], [buildPanels(), KIOSK_U_M, KIOSK_V_M]] as const) {
    for (const [name, at] of Object.entries(g.attributes)) for (const v of at.array) if (!Number.isFinite(v)) assert.fail(g.name + '.' + name);
    eachVertex(g, (v) => {
      assert.ok(Math.abs(v.x + du) <= HALF_W_M + 1e-6 && Math.abs(v.z + dv) <= HALF_D_M + 1e-6, g.name + ' reaches ' + v.toArray().map((q) => q.toFixed(3)).join(', '));
      assert.ok(v.y >= -SKIRT_M - 0.02 && v.y <= KIOSK_HEIGHT_M + 1e-6, g.name + ' height ' + v.y);
    });
    const at = g.getAttribute('position'), nor = g.getAttribute('normal');
    triangles += at.count / 3;
    for (let i = 0; i < at.count; i += 3) {
      a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1).sub(a); c.fromBufferAttribute(at, i + 2).sub(a);
      b.cross(c);
      for (let k = 0; k < 3; k++) { c.fromBufferAttribute(nor, i + k); assert.ok(Math.abs(c.length() - 1) < 1e-4 && b.dot(c) > 0, g.name + ' triangle ' + i / 3 + ' looks inwards'); }
    }
    if (!g.name.endsWith('panels')) assert.ok(Math.abs(g.boundingBox!.min.y + SKIRT_M) < 0.02, g.name + ' floats on a slope');
    g.dispose();
  }
  assert.ok(triangles < 6000, triangles + ' triangles');
});

test('20. each cradle holds a front wheel: steel close to both sides of the tyre, nothing inside the bike, and room between two bikes', () => {
  const rail = buildRail(), nose = BIKE_V_M - BIKE_SIZE_M.length / 2;
  for (const dock of DOCK_U_M) {
    const sides = { left: Infinity, right: Infinity };
    eachVertex(rail, (v) => {
      const u = v.x - dock;
      if (Math.abs(u) > 0.2 || v.y < 0.06) return;
      // The wheel is 7 cm wide and 57 cm high, its hub and fork begin 14 cm behind the nose.
      if (v.z > nose + 0.002) assert.ok(Math.abs(u) > 0.04, 'steel in the tyre at ' + v.toArray().map((q) => q.toFixed(3)).join(', '));
      assert.ok(v.z < nose + 0.18 || v.y < 0.1, 'steel at the hub');
      if (v.z > nose && v.y > 0.15 && v.y < 0.4) { if (u < 0) sides.left = Math.min(sides.left, -u); else sides.right = Math.min(sides.right, u); }
    });
    for (const [side, gap] of Object.entries(sides)) assert.ok(gap > 0.04 && gap < 0.09, side + ' hoop is ' + gap.toFixed(3) + ' m from the middle of the wheel');
  }
  for (let i = 1; i < DOCK_U_M.length; i++) assert.ok(DOCK_U_M[i]! - DOCK_U_M[i - 1]! >= BIKE_SIZE_M.width + 0.1, 'handlebars touch');
  assert.ok(DOCK_U_M[0] - BIKE_SIZE_M.width / 2 > KIOSK_U_M + 0.25 + 0.1, 'the first bike clears the pillar');
  for (const u of DOCK_U_M) assert.ok(Math.abs(u) + BIKE_SIZE_M.width / 2 <= HALF_W_M && Math.abs(BIKE_V_M) + BIKE_SIZE_M.length / 2 <= HALF_D_M, 'a bike leaves the footprint');
  assert.equal(DOCK_U_M.length, 4);
});

// ---- signs

/** Canvases that write down what is written on them. */
function recordCanvas(): { texts: string[]; sizes: string[]; fills: Set<string>; restore(): void } {
  const texts: string[] = [], sizes: string[] = [], fills = new Set<string>(), page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  const g = new Proxy({} as Record<string, unknown>, {
    get: (_o, k: string) => (k === 'fillText' ? (t: string) => { texts.push(t); } : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}),
    set: (_o, k: string, v) => { if (k === 'fillStyle' && typeof v === 'string') fills.add(v); return true; },
  });
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, sizes, fills, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('21. the atlas of 1024 x 512 names the service, every station with its number, and the steps, in Korean', () => {
  const canvas = recordCanvas();
  try {
    const atlas = createStationAtlas();
    assert.equal(atlas.painted, true);
    assert.deepEqual([ATLAS_W, ATLAS_H], [1024, 512]);
    assert.deepEqual(canvas.sizes, ['1024x512', '1024x512'], 'one sheet and its backlight');
    assert.equal(SERVICE_NAME, '서울자전거 따릉이');
    for (const words of [SERVICE_NAME, '이용 안내', ...GUIDE_LINES.flat(), ...BIKE_STATIONS.flatMap((s) => [s.number, s.name])]) assert.ok(canvas.texts.includes(words), words);
    assert.equal(GREEN.toLowerCase(), '#2db400');
    assert.ok(canvas.fills.has(GREEN));
    atlas.map.dispose(); atlas.emissiveMap.dispose();
  } finally { canvas.restore(); }
  const plain = createStationAtlas();
  assert.equal(plain.painted, false, 'without a canvas a plain colour stands in');
  assert.ok(plain.map.image && plain.emissiveMap.image);
});

test('22. the parts of the atlas do not overlap, and each station shows its own name on both faces', async () => {
  const parts = [GUIDE_PART, TITLE_PART, ...BIKE_STATIONS.map((_, i) => namePart(i))];
  parts.forEach(([x, y, w, h], i) => {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_W && y + h <= ATLAS_H, 'part ' + i);
    for (const [a, b, c, d] of parts.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'part ' + i + ' overlaps another');
  });
  const base = partUv(namePart(0));
  BIKE_STATIONS.forEach((_, i) => { const [u, v] = nameShift(i), want = partUv(namePart(i)); assert.ok(Math.abs(base.u0 + u - want.u0) < 1e-9 && Math.abs(base.v1 + v - want.v1) < 1e-9, 'name ' + i); });
  const g = buildPanels(), sign = g.getAttribute('aSign'), nor = g.getAttribute('normal'), faces = new Set<number>();
  for (let i = 0; i < sign.count; i++) if (sign.getX(i) === 1) faces.add(nor.getZ(i));
  assert.deepEqual([...faces].sort(), [-1, 1]);
  const h = harness('missing'), mod = await started(h), shift = mod.system!.meshes[2]!.geometry.getAttribute('aShift') as InstancedBufferAttribute, m = new Matrix4();
  for (const [i, s] of BIKE_STATIONS.entries()) {
    h.camera.position.set(s.x, 5, s.z);
    mod.frame!.stream!(FRAME);
    mod.system!.visibleStations.forEach(({ site }, n) => { if (site !== s) return; const [u, v] = nameShift(i); assert.ok(Math.abs(shift.getX(n) - u) < 1e-6 && Math.abs(shift.getY(n) - v) < 1e-6, s.id); mod.system!.meshes[2]!.getMatrixAt(n, m); const [x, z] = pointOf(s, KIOSK_U_M, KIOSK_V_M); assert.ok(Math.hypot(m.elements[12]! - x, m.elements[14]! - z) < 1e-3, s.id); });
  }
  mod.dispose();
});

test('23. signs and lamps are dark by day and light up from dusk on, without a jump', async () => {
  const h = harness('missing'), mod = await started(h), sys = mod.system!;
  assert.equal(sys.glow, 0);
  let last = 0;
  for (let n = 0; n <= 100; n++) { const v = glowOf(n / 100); assert.ok(v >= last && v - last < 0.05, 'at ' + n); last = v; }
  h.environment.night = 1;
  mod.frame!.stream!(FRAME);
  assert.equal(sys.glow, SIGN_GLOW);
  assert.ok(SIGN_GLOW > 0.5);
  for (const day of [0, -1, Number.NaN]) { h.environment.night = day; mod.frame!.stream!(FRAME); assert.equal(sys.glow, 0, 'night ' + day); }
  assert.notEqual(sys.atlas.emissiveMap, sys.atlas.map, 'the backlight is a picture of its own');
  assert.ok((sys.meshes[2]!.material as { emissiveNode?: unknown }).emissiveNode);
  mod.dispose();
});

// ---- the module

test('24. the budget holds: three instanced meshes, no light, no shadow casting, no collider, no other file', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  assert.equal(MAX_DRAW_CALLS, 3);
  assert.equal(sys.meshes.length, 3);
  let instanced = 0, meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.equal(o.receiveShadow, true, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
    if (o instanceof InstancedMesh) instanced++;
  });
  assert.equal(instanced, 3);
  assert.equal(meshes, 3 + 6 * BIKES_PER_STATION * 3, 'the mock bike has three meshes');
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = sys.stats();
  assert.deepEqual([s.drawCalls, s.pointLightCount, s.colliderCount, s.bikes], [3, 0, 0, 18]);
  mod.dispose();
  assert.deepEqual(h.calls, [], 'neither physics nor keys are asked');
  assert.doesNotMatch(readdirSync(new URL(FOLDER, ROOT)).map((f) => text(FOLDER + f)).join('\n'), /PointLight\(|SpotLight\(|\.physics\b|fetch\(|Math\.random|Date\.now|\.hud\b|\.input\b/);
});

test('25. decoration takes no key and writes nothing to the HUD', async () => {
  const h = harness(), mod = await started(h), before = JSON.stringify(h.hud);
  assert.equal(mod.tick, undefined);
  assert.deepEqual(Object.keys(mod.frame!), ['stream']);
  for (const s of BIKE_STATIONS) { h.camera.position.set(s.x, 2, s.z); mod.frame!.stream!(FRAME); }
  assert.equal(JSON.stringify(h.hud), before);
  mod.dispose();
});

test('26. without the file only racks and pillars stand, nothing is asked for and nothing is thrown', async () => {
  const h = harness('missing'), mod = await started(h);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  assert.deepEqual(h.loads, []);
  const s = mod.system!.stats();
  assert.deepEqual([s.load, s.bikes, s.visibleDrawCalls, s.visibleStations], ['absent', 0, 3, 1]);
  let meshes = 0;
  h.scene.traverse((o) => { if (o instanceof Mesh) meshes++; });
  assert.equal(meshes, 3, 'no stand-in shapes');
  mod.dispose();
  assert.deepEqual(h.releases, []);
  // Tests of other modules start the game without an asset port.
  const bare = new BikeStationsSystem({ scene: new Scene(), world });
  await bare.load(); bare.update(); bare.dispose();
});

test('27. a file that fails or holds no mesh leaves the racks empty, without an unhandled rejection', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const [bad, releases] of [['broken', []], ['empty', [BIKE_ASSET]]] as const) {
    const h = harness(bad), mod = await started(h);
    assert.deepEqual([mod.system!.stats().load, mod.system!.stats().bikes, mod.system!.stats().visibleDrawCalls], ['absent', 0, 3], bad);
    mod.dispose();
    assert.deepEqual(h.releases, releases, bad);
  }
  await new Promise((r) => { setTimeout(r, 10); });
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('28. the bike is loaded once and cloned three times for each station, and all clones share geometry and material', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  await sys.load();
  assert.deepEqual(h.loads, ['props.ku_ddareungi_bike']);
  assert.equal(BIKES_PER_STATION, 3);
  assert.equal(sys.bikes.length, 18);
  for (const s of BIKE_STATIONS) {
    const names = sys.bikes.map((b) => b.name).filter((n) => n.includes('.' + s.id + '.'));
    assert.deepEqual(names, [0, 1, 2, 3].filter((d) => d !== s.empty).map((d) => MODULE_NAME + '.bike.' + s.id + '.' + (d + 1)), s.id);
  }
  const frames = sys.bikes.map((b) => b.getObjectByName('frame') as Mesh);
  assert.deepEqual([new Set(frames).size, new Set(frames.map((f) => f.geometry)).size, new Set(frames.map((f) => f.material)).size], [18, 1, 1]);
  assert.equal(h.bike.scene.parent, null, 'the loaded model itself stays out of the scene');
  let lamps = 0;
  h.bike.scene.traverse((o) => { if ((o as { isLight?: boolean }).isLight) lamps++; });
  assert.equal(lamps, 1, 'and is not changed, because the asset port hands it out to others as well');
  mod.dispose();
});

test('29. every bike stands in its dock on both tyres, nose to the post, inside the footprint', async () => {
  const h = harness(), mod = await started(h), p = new Vector3(), box = new Box3();
  for (const b of mod.system!.bikes) {
    const [, , id, dock] = b.name.split('.') as [string, string, string, string], s = BIKE_STATIONS.find((q) => q.id === id)!;
    for (const name of ['front', 'back']) {
      p.set(0, -0.285, 0).applyMatrix4((b.getObjectByName(name) as Mesh).matrixWorld);
      assert.ok(Math.abs(p.y - drawnAt(p.x, p.z)!.y) <= MAX_WHEEL_GAP_M, b.name + ' floats at ' + name);
      const dx = p.x - s.x, dz = p.z - s.z, u = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw), v = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw);
      assert.ok(Math.abs(u - DOCK_U_M[Number(dock) - 1]!) < 0.01, b.name + ' stands beside its cradle');
      assert.ok(name === 'front' ? v < -0.3 : v > 0.4, b.name + ' stands the wrong way round');
    }
    box.setFromObject(b);
    assert.ok(Math.abs(box.max.y - box.min.y - BIKE_SIZE_M.height) < 0.12, b.name + ' has another size');
  }
  mod.dispose();
});

test('30. a station is drawn within 120 m on the ground plane, at any height, together with its bikes', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const h = harness(), mod = await started(h), sys = mod.system!, m = new Matrix4();
  assert.deepEqual([sys.stats().visibleStations, sys.stats().visibleBikes], [1, 3], 'right after the file came in');
  for (const s of BIKE_STATIONS) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const want = BIKE_STATIONS.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 120);
    assert.deepEqual(sys.visibleStations.map((q) => q.site), want);
    assert.equal(want.includes(s), on, s.id + ' at ' + d);
    for (const mesh of sys.meshes) {
      assert.deepEqual([mesh.count, mesh.visible], [want.length, want.length > 0]);
      want.forEach((q, i) => { mesh.getMatrixAt(i, m); assert.ok(Math.hypot(m.elements[12]! - q.x, m.elements[14]! - q.z) < HALF_W_M, q.id); assert.ok(mesh.boundingBox!.containsPoint(new Vector3(q.x, m.elements[13]! + 1, q.z))); });
    }
    assert.ok(sys.bikes.every((b) => b.visible === want.some((q) => b.name.includes('.' + q.id + '.'))));
  }
  const before = sys.visibleStations;
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; mod.frame!.stream!(FRAME); assert.deepEqual(sys.visibleStations, before, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('31. a frame allocates nothing and sends no buffer while the same stations stay in reach', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!, versions = (): number[] => mod.system!.meshes.map((q) => q.instanceMatrix.version), before = versions();
  h.camera.position.x += 1;
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) stream!(FRAME); return process.memoryUsage().heapUsed - from; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(...Array.from({ length: 5 }, () => run(200_000)));
  assert.ok(grown < 500_000, grown + ' bytes');
  assert.deepEqual(versions(), before);
  const body = /  update\(\): void \{([\s\S]*?)\n  \}/.exec(text(FOLDER + 'system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|\[\s*\.\.\.|for \(const/);
  mod.dispose();
});

test('32. dispose() frees every geometry, material, picture and buffer once, releases the file once, and may be repeated', async () => {
  const canvas = recordCanvas();
  try {
    const h = harness(), mod = await started(h), sys = mod.system!, freed = new Map<object, number>(), all = new Set<object>();
    const watch = (o: object): void => { if (!all.has(o)) { all.add(o); (o as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed.set(o, (freed.get(o) ?? 0) + 1); }); } };
    for (const m of sys.meshes) for (const o of [m, m.geometry, m.material as Material]) watch(o);
    watch(sys.atlas.map); watch(sys.atlas.emissiveMap);
    assert.equal(all.size, 3 + 3 + 2 + 2);
    mod.dispose(); mod.dispose(); sys.dispose();
    assert.equal(freed.size, all.size);
    assert.ok([...freed.values()].every((n) => n === 1));
    assert.deepEqual(h.releases, [BIKE_ASSET]);
    assert.deepEqual(h.bike.shared.map((c) => c.dispose), [1, 1, 1, 1, 1]);
    assert.equal(h.scene.children.length, 0);
    assert.equal(mod.system, null);
    assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().bikes === 0);
    mod.frame!.stream!(FRAME); mod.reset!(1); sys.update();
    await mod.init();
    await mod.system!.load();
    assert.equal(mod.system!.stats().bikes, 18, 'the module can start again');
    mod.dispose();
  } finally { canvas.restore(); }
});

test('33. init() does not wait for the file, and one that arrives after dispose() is freed, released once and never shown', async () => {
  const h = harness('ok', true), mod = createCampusBikeStations(h.services);
  await mod.init();
  const sys = mod.system!, pending = sys.load();
  assert.deepEqual([sys.stats().load, sys.stats().bikes, sys.stats().visibleDrawCalls], ['loading', 0, 3], 'racks are there at once');
  mod.dispose();
  assert.deepEqual(h.releases, [BIKE_ASSET]);
  h.settle();
  await pending;
  assert.deepEqual(h.releases, [BIKE_ASSET]);
  assert.deepEqual(h.bike.shared.map((c) => c.dispose), [1, 1, 1, 1, 1]);
  assert.equal(sys.stats().bikes, 0);
  assert.equal(h.scene.children.length, 0);
});

test('34. missing ground and broken numbers leave a station out, and the others keep their own names', async () => {
  const s = BIKE_STATIONS[0]!, ground = (y: number | null): WorldQuery => ({ ...world, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'sidewalk', placeId: null }) });
  for (const y of [null, Number.NaN, Infinity]) {
    assert.equal(railMatrix(ground(y), s), null);
    assert.equal(kioskMatrix(ground(y), s), null);
    const h = harness('ok', false, ground(y)), mod = await started(h);
    assert.deepEqual([mod.system!.placements.length, mod.system!.stats().bikes, mod.system!.stats().visibleDrawCalls], [0, 0, 0]);
    mod.dispose();
  }
  for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(railMatrix(world, { ...s, ...bad }), null);
  assert.deepEqual(new Vector3().setFromMatrixPosition(railMatrix(ground(12), { ...s, lift: 0.13 })!).toArray(), [s.x, 12.13, s.z]);
  const h = harness('missing'), sys = new BikeStationsSystem(h.services, [{ ...s, x: Number.NaN }, BIKE_STATIONS[1]!]);
  h.camera.position.set(BIKE_STATIONS[1]!.x, 2, BIKE_STATIONS[1]!.z);
  sys.update();
  const shift = sys.meshes[2]!.geometry.getAttribute('aShift');
  assert.deepEqual([sys.placements.length, shift.getX(0)], [1, Math.fround(nameShift(1)[0])]);
  sys.dispose();
});

test('35. the wiring adds one import and one entry right behind weatherLife, and nothing else', () => {
  const patch = text('patches/w16_campus_bike_stations_wiring.patch'), line = "import { createModule as campusBikeStations } from '../places/campus_bike_stations/module.ts';";
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = patch.split('\n'), plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace(' weatherLife, ', ' weatherLife, campusBikeStations, '));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusBikeStations')) {
    assert.ok(modules.includes(line));
    assert.match(modules, / weatherLife, campusBikeStations, (?:\w+, )*beophuDistrict,/);
  } else if (modules.includes(minus[0]!)) execFileSync('git', ['apply', '--check', 'patches/w16_campus_bike_stations_wiring.patch'], { cwd: ROOT, stdio: 'pipe' });
});
