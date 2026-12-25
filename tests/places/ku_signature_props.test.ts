/**
 * GameModule ku_signature_props against the real map, the walking lines and lanes of nav.bin, the modules around it and mock models.
 * The checks of the map need public/data/world.json and nav.bin and are skipped where those files are not there.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { STOPS as SHUTTLE_STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createModule as anamAlleyCraft } from '../../src/places/anam_alley_craft/module.ts';
import { createModule as anamBusShelters } from '../../src/places/anam_bus_shelters/module.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { createModule as anamCafePatios } from '../../src/places/anam_cafe_patios/module.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import { STANDS as BEOPHU_STANDS } from '../../src/places/beophu_district/sites.ts';
import { createModule as anamSubwayCraft } from '../../src/places/anam_subway_craft/module.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
import { createModule as campusBikeStations } from '../../src/places/campus_bike_stations/module.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { createModule as campusClocks } from '../../src/places/campus_clocks/module.ts';
import { createModule as campusClubFair } from '../../src/places/campus_club_fair/module.ts';
import { BOOTH_SITES as FAIR_SITES, HALF_D_M as FAIR_D, HALF_W_M as FAIR_W } from '../../src/places/campus_club_fair/sites.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { createModule as campusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import {
  BOOTH_SITES, createKuSignatureProps, createModule, CULL_DISTANCE_M, frontOf, KIOSK_SITES, MAX_FLOAT_M, MAX_PLANE_ERROR_M, MAX_RELIEF_M, MIN_BOARD_CLEARANCE_M,
  MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M,
  MIN_STALL_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, PAVEMENT_LIFT_M, pointOf, POSTBOX_SITES, PROP_KINDS, PROP_SITES, PROPS, seat, SignaturePropsSystem,
  SINK_M, TRUCK_SITES,
} from '../../src/places/ku_signature_props/index.ts';
import type { KuSignaturePropsModule, PropKind, PropSite, PropZone } from '../../src/places/ku_signature_props/index.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as nightCampus } from '../../src/places/night_campus/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { shopFiles } from '../city/helpers.ts';

type P2 = readonly [number, number];
type Ring = readonly (readonly number[])[];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');

// ---- the map, where its files are there

/** 참살이길 has raised pavements of 4.4 m according to the shop survey. The public mirror comes without it, so this one record stands in for it there. */
const surveyed = shopFiles();
const shops: readonly ShopFile[] = surveyed.length > 0 ? surveyed : [{
  area: 'chamsari-street', note: '', items: [], buildings: [], shops: [],
  streets: [{ road: '183895344', walk: 4.4, paving: 'stonePaving', pavingColour: '#ffffff', gutter: 0.5, lines: null, survey: null, flag: 'assumed' }],
}];
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
interface RealMap { readonly file: WorldFile; readonly world: WorldQuery; readonly ix: CityIndex; readonly drive: readonly Way[]; readonly crossings: readonly Way[]; readonly lanes: readonly Way[]; readonly walks: readonly Way[]; readonly wet: WorldFile['areas'] }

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
  return {
    file, world, ix: new CityIndex(withSurveyed(cityData(world, shops))), walks, lanes,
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
/** Ground in front of the side that people use: along the side, and ahead. */
function ahead(s: PropSite, deep: number, f: (x: number, z: number, far: number) => void): void {
  const { width: w, depth: d, front } = PROPS[s.kind], side = front === '-x' ? d : w;
  for (let i = -10; i <= 10; i++) for (let b = 0.05; b <= deep; b += 0.1) { const [x, z] = front === '-x' ? at(s, -w / 2 - b, (side * i) / 20) : at(s, (side * i) / 20, d / 2 + b); f(x, z, b); }
}

/** Everything on the map that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(m: RealMap, s: PropSite): string[] {
  const out: string[] = [], body = plan(s), { file, world, ix } = m;
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || ix.buildingAt(x, z) !== null)) out.push('inside a building');
  // ix also knows the buildings of the shop survey, where that is there.
  const rings: Ring[] = [...ix.footprints.in(s.x - 6, s.z - 6, s.x + 6, s.z + 6).map((f) => f.ring), ...file.buildings.filter((b) => closeTo(s, b.ring)).map((b) => b.ring)];
  const wall = s.kind === 'postbox' ? MIN_WALL_CLEARANCE_M : MIN_PASSAGE_M;
  if (rings.some((r) => body.some(([x, z]) => ringDistance(x, z, r) < wall))) out.push('at a wall');
  const drive = [...nearWays(s, m.drive, 8), ...nearWays(s, m.lanes, 8)];
  if (body.some(([x, z]) => edgeOf(drive, x, z) < MIN_ROAD_CLEARANCE_M)) out.push('on the carriageway');
  if (nearWays(s, m.walks, 8).some((q) => toLine(s, q.a, q.b) < MIN_PASSAGE_M / 2)) out.push('on a walking line');
  const crossings = nearWays(s, m.crossings, 8);
  if (body.some(([x, z]) => edgeOf(crossings, x, z) < MIN_CROSSING_CLEARANCE_M)) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (m.wet.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || ['stairs', 'water', 'indoor'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('on stairs');
  if (body.some(([x, z]) => beforeDoor(ix, x, z, 0.3))) out.push('before a door');
  const y = body.map(([x, z]) => world.ground(x, z)?.y ?? NaN);
  if (!(Math.max(...y) - Math.min(...y) <= MAX_RELIEF_M)) out.push('on a slope');
  return out;
}

// ---- a scene without a browser, and models without files

/** Size as measured, on y = 0, with a mark on the used side, nested like a file of the asset lane, with a lamp that must go. */
function mockModel(kind: PropKind): { scene: Group; shared: { dispose: number }[] } {
  const { width, height, depth, front } = PROPS[kind], scene = new Group(), inner = new Group(), map_ = new Texture();
  const paint = new MeshStandardMaterial({ map: map_ }), glass = new MeshStandardMaterial(), body = new BoxGeometry(width, height, depth), mark = new BoxGeometry(0.02, 0.2, 0.02);
  inner.position.y = 0.1;
  inner.add(new PointLight(0xffffff, 3));
  const hull = new Mesh(body, paint), sign = new Mesh(mark, glass);
  hull.name = 'hull'; hull.castShadow = true; hull.position.y = height / 2 - 0.1;
  sign.name = 'front'; sign.castShadow = true; sign.position.set(front === '-x' ? -width / 2 + 0.01 : 0, 1, front === '+z' ? depth / 2 - 0.01 : 0);
  inner.add(hull, sign); scene.add(inner);
  const shared = [map_, paint, glass, body, mark].map((r) => { const c = { dispose: 0 }; (r as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => { c.dispose++; }); return c; });
  return { scene, shared };
}
type Outcome = 'ok' | 'missing' | 'broken' | 'empty';
interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly loads: string[]; readonly releases: string[]; readonly physicsCalls: string[]; readonly models: Record<PropKind, ReturnType<typeof mockModel>>; settle(): void }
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
  return { services, scene, camera, loads, releases, physicsCalls, models, settle: () => { settle(); } };
}
async function started(h: Harness): Promise<KuSignaturePropsModule> {
  const mod = createKuSignatureProps(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ASSETS = PROP_KINDS.map((k) => PROPS[k].asset);
const all = (state: string): Record<string, string> => Object.fromEntries(PROP_KINDS.map((k) => [k, state]));

// ---- the catalogue

test('1. the catalogue holds three booths, two trucks, five postboxes and four kiosks with finite numbers and names of their own', () => {
  assert.deepEqual([BOOTH_SITES.length, TRUCK_SITES.length, POSTBOX_SITES.length, KIOSK_SITES.length, PROP_SITES.length], [3, 2, 5, 4, 14]);
  assert.deepEqual([new Set(PROP_SITES.map((s) => s.id)).size, new Set(PROP_SITES.map((s) => s.label)).size], [14, 14]);
  for (const s of PROP_SITES) {
    assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI, s.id);
    assert.ok(s.id.startsWith(s.kind + '_') && /[가-힣]/.test(s.label), s.id);
    assert.ok(s.lift === 0 || s.lift === PAVEMENT_LIFT_M, s.id);
  }
  assert.deepEqual(ASSETS, ['props.ku_guard_booth', 'props.ku_crimson_food_truck', 'props.ku_korean_postbox', 'props.ku_campus_guide_kiosk']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[1.902, 2.55, 1.9], [2.497, 2.558, 4.6], [0.473, 1.35, 0.475], [0.937, 2.1, 0.547]]);
  assert.deepEqual(PROP_KINDS.map((k) => PROPS[k].front), ['+z', '-x', '+z', '+z']);
});

test('2. points and fronts follow the turn of three.js, and the serving hatch lies on -x', () => {
  const p = new Vector3();
  for (const s of PROP_SITES) {
    const turn = new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z);
    p.set(0.7, 0, -1.3).applyMatrix4(turn);
    for (const [x, z] of [pointOf(s, 0.7, -1.3), at(s, 0.7, -1.3)]) assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, s.id);
    p.set(s.kind === 'food_truck' ? -1 : 0, 0, s.kind === 'food_truck' ? 0 : 1).applyMatrix4(turn);
    const [fx, fz] = frontOf(s);
    assert.ok(Math.hypot(p.x - s.x - fx, p.z - s.z - fz) < 1e-9, s.id + ' looks elsewhere');
  }
});

// ---- the spots on the map

onMap('3. every prop stands near the place it is named after', ({ file }) => {
  const ringOf = (id: string): Ring => file.holes.find((h) => h.id === id)!.ring, area = (name: string): Ring => file.areas.find((a) => a.name === name)!.ring;
  const plaza = file.areas.find((a) => a.kind === 'pitch' && inRing(-92, 107, a.ring))!.ring, gate = GATE_SITES.find((g) => g.id === 'science_north')!.origin;
  const stop = (name: string): Ring => file.points.filter((p) => p.kind === 'bus_stop' && p.name === name).map((p) => p.p);
  const anchors: Readonly<Record<PropZone, readonly [Ring[], number]>> = {
    main_gate: [[file.buildings.find((b) => b.id === '944932586')!.ring], 30], science_campus: [[[[gate[0]!, gate[2]!]], area('Hana Square 광장')], 40], anam_hospital: [[stop('고대병원')], 25],
    minju_plaza: [[plaza], 8], hana_square: [[area('Hana Square 광장')], 0.01], anam_station: [[ringOf('anam_exit1')], 6], chamsari: [[[[-418.2, 237.2]]], 25],
    beophu: [[[[-98.5, -399]]], 32], central_plaza: [[ringOf('central_plaza')], 40], godae_crossing: [[file.pois.filter((p) => p.name === '고대앞사거리 교통섬').map((p) => p.p)], 45],
  };
  for (const s of PROP_SITES) {
    const [rings, reach] = anchors[s.zone], d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(s.x, s.z, r) : Math.min(...r.map((p) => Math.hypot(p[0]! - s.x, p[1]! - s.z))))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('4. no footprint touches a building, a carriageway, a walking line, a crossing, an opening, water, stairs, a doorway or a slope', (m) => {
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.walks.length > 1000 && m.lanes.length > 1000);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
});

onMap('5. the checks notice a bad spot', (m) => {
  const put = (x: number, z: number, yaw = 0, kind: PropKind = 'food_truck'): string[] => problems(m, { ...PROP_SITES[0]!, kind, x, z, yaw });
  assert.ok(put(...middleOf(m.file.buildings.find((b) => b.id === '183068872')!.ring)).includes('inside a building'));
  assert.ok(put(...m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]!).includes('at an opening'));
  assert.ok(put(...m.wet[0]!.ring[0]!).includes('at water'));
  assert.ok(put(...m.crossings[0]!.a).includes('on a crossing'));
  assert.ok(put(...m.drive[0]!.a).includes('on the carriageway'));
  assert.ok(put(...m.walks[0]!.a).includes('on a walking line'));
  // The middle of 민주광장 falls away towards 안암로.
  assert.ok(put(-80, 101).includes('on a slope'));
});

onMap('6. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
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

onMap('7. trucks serve onto an open square, and every other prop has free ground before its front', (m) => {
  const layout = planLayout(m.ix), things = [...layout.trees.map((t) => [t.x, t.z, 0.35] as const), ...layout.props.map((p) => [p.x, p.z, 0.3] as const)];
  for (const s of PROP_SITES) {
    const { openM } = PROPS[s.kind], close = things.filter(([x, z]) => Math.hypot(x - s.x, z - s.z) < 14), drive = nearWays(s, m.drive, 16), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 20)).map((h) => h.ring);
    ahead(s, openM, (x, z, far) => {
      const where = s.id + ' at ' + far.toFixed(1) + ' m';
      assert.equal(m.ix.buildingAt(x, z), null, where + ' looks at a wall');
      assert.ok(!onSteps(m.ix, x, z, 0) && rings.every((r) => !inRing(x, z, r)), where + ' looks into an opening, water or stairs');
      assert.ok(close.every(([a, b, r]) => Math.hypot(a - x, b - z) > r), where + ' looks at a tree or pole');
      if (s.kind === 'food_truck' || s.kind === 'guide_kiosk') assert.ok(edgeOf(drive, x, z) > 0, where + ' serves the carriageway');
    });
  }
  const stands = [...BOARD_SITES.map((q) => ({ ...q, w: 1.6, d: 0.5 })), ...STALL_SITES.map((q) => ({ ...q, w: q.halfW, d: q.halfD })), ...FAIR_SITES.map((q) => ({ ...q, w: FAIR_W, d: FAIR_D })), ...BIKE_STATIONS.map((q) => ({ ...q, w: STATION_W, d: STATION_D }))];
  for (const s of PROP_SITES) for (const q of stands) if (Math.hypot(q.x - s.x, q.z - s.z) < 16) ahead(s, PROPS[s.kind].openM, (x, z) => {
    const dx = x - q.x, dz = z - q.z, sin = Math.sin(q.yaw), cos = Math.cos(q.yaw);
    assert.ok(Math.abs(dx * cos - dz * sin) > q.w || Math.abs(dx * sin + dz * cos) > q.d, s.id + ' looks at ' + q.id);
  });
  // The hatch looks towards the middle of the square, the closed side away from it.
  const squares = [m.file.areas.find((a) => a.kind === 'pitch' && inRing(-92, 107, a.ring))!.ring, m.file.areas.find((a) => a.name === 'Hana Square 광장')!.ring];
  for (const [i, s] of TRUCK_SITES.entries()) {
    const [x, z] = middleOf(squares[i]!), [fx, fz] = frontOf(s), d = Math.hypot(x - s.x, z - s.z);
    assert.ok((fx * (x - s.x) + fz * (z - s.z)) / d > 0.8, s.id + ' turns its hatch away from the square');
  }
});

onMap('8. every footprint lies on one level: all of it on the raised pavement or all of it on the bare ground', ({ ix, file }) => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of PROP_SITES) {
    const drawn = new Set(plan(s, 0.05).map(([x, z]) => (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0) + Math.max(0, ...GROUND.filter((g) => inRing(x, z, g.ring)).map((g) => g.lift))));
    assert.deepEqual([...drawn], [s.lift], s.id + ' stands across an edge');
    // Kerbs go down to the road near crossings.
    if (s.lift > 0) for (const p of file.points) if (p.kind === 'crossing') assert.ok(toBody(s, p.p[0], p.p[1]) >= 9.5, s.id + ' stands on the ramp of a crossing');
  }
});

onMap('9. booths, postboxes and kiosks stand plumb without a gap below them, trucks follow the plane of their ground', ({ world }) => {
  const p = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
  let most = -Infinity;
  for (const s of PROP_SITES) {
    const m = seat(world, s)!, { width: w, depth: d } = PROPS[s.kind], heights: number[] = [];
    m.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && m.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.atan2(Math.sin(Math.atan2(z.x, z.z) - s.yaw), Math.cos(Math.atan2(z.x, z.z) - s.yaw))) < 1e-9, s.id + ' looks elsewhere');
    for (let i = 0; i <= 40; i++) for (let k = 0; k <= 40; k++) {
      p.set(w * (i / 40 - 0.5), 0, d * (k / 40 - 0.5)).applyMatrix4(m);
      const ground = world.ground(p.x, p.z);
      assert.ok(ground && Number.isFinite(ground.y), s.id);
      heights.push(ground.y);
      const gap = p.y - ground.y - s.lift;
      if (s.kind === 'food_truck') assert.ok(Math.abs(gap) <= MAX_PLANE_ERROR_M, s.id + ' is ' + gap.toFixed(3) + ' m off its ground');
      else { most = Math.max(most, gap); assert.ok(gap <= MAX_FLOAT_M && gap >= -MAX_RELIEF_M - SINK_M - 1e-3, s.id + ' is ' + gap.toFixed(3) + ' m off its ground'); }
    }
    assert.ok(Math.max(...heights) - Math.min(...heights) <= MAX_RELIEF_M, s.id);
    if (s.kind === 'food_truck') assert.ok(y.y > 0.995, s.id + ' leans'); else assert.ok(y.x === 0 && y.y === 1 && y.z === 0, s.id + ' is not plumb');
  }
  assert.ok(most <= 0, 'an upright prop floats by ' + most.toFixed(4) + ' m');
});

// ---- the neighbours

const keepBox = (what: string, q: { x: number; z: number; yaw: number }, halfW: number, halfD: number, clear = MIN_PROP_CLEARANCE_M): number => {
  if (near(q.x, q.z, 12).length) eachOnBox(q, halfW, halfD, (x, z) => { for (const s of near(x, z, 8)) assert.ok(toBody(s, x, z) >= clear, s.id + ' and ' + what + ': ' + toBody(s, x, z).toFixed(2) + ' m'); });
  return near(q.x, q.z, 25).length;
};

onMap('10. trees, lamps, poles, signs, bins, benches, racks, beds and stops of the city stay clear', ({ world, ix }) => {
  const layout = planLayout(ix), seen = { tree: 0, prop: 0, furniture: 0 };
  const keep = (what: string, x: number, z: number, radius: number): number => { for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) - radius >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + what + ': ' + (toBody(s, x, z) - radius).toFixed(2) + ' m'); return near(x, z, 12).length; };
  for (const t of layout.trees) seen.tree += keep(t.name, t.x, t.z, 0.35);
  for (const p of layout.props) seen.prop += keep(p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.2 : 0.45);
  for (const key of new Set(PROP_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    for (const p of furnitureOf(ix, key)) { seen.furniture += keepBox(p.kind, p, EXTENT[p.kind][0], EXTENT[p.kind][1]); if (p.kind === 'board' || p.kind === 'totem') for (const s of KIOSK_SITES) assert.ok(toBody(s, p.x, p.z) >= MIN_BOARD_CLEARANCE_M, s.id + ' stands at a ' + p.kind); }
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.4);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.25) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0);
  }
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2 : 0.35);
  for (const f of surveyed) { for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) keep(q.kind, q.x, q.z, 0.4); for (const q of f.shops) if (q.floor === 0) keep(q.id, q.position[0], q.position[1], q.width / 2); }
  assert.ok(seen.tree > 0 && seen.prop > 5 && seen.furniture > 5, JSON.stringify(seen));
});

onMap('11. placements of the districts, the parked cars, the stalls, the shelters, the boards and the gates stay clear', () => {
  let met = 0;
  for (const q of FLEET_SITES) met += keepBox(q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2);
  for (const q of STALL_SITES) { met += keepBox(q.id, q, q.halfW, q.halfD); for (const s of TRUCK_SITES) assert.ok(toBody(s, q.x, q.z) - Math.hypot(q.halfW, q.halfD) >= MIN_STALL_CLEARANCE_M, s.id + ' competes with ' + q.id); }
  for (const q of FAIR_SITES) met += keepBox('tent ' + q.id, q, FAIR_W, FAIR_D);
  for (const q of BIKE_STATIONS) met += keepBox('station ' + q.id, q, STATION_W, STATION_D);
  for (const q of SHELTER_SITES) met += keepBox(q.id, q, 1.9, 0.95);
  for (const q of FRONT_STANDS) { const k = FRONT_KINDS[q.model]; if (k.mount === 'ground') met += keepBox(q.id, { ...q, yaw: q.turn }, k.foot[0], k.foot[1]); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); met += keepBox(q.id, { ...q, yaw: q.turn }, w, d); }
  for (const q of HERO_STANDS) if (q.fixedY === null) met += keepBox(q.id, { ...q, yaw: q.turn }, 1.2, 0.8);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; met += keepBox(q.kind, q, foot[0]!, foot[1]!); }
  for (const q of BEOPHU_STANDS) met += keepBox(q.id, { x: q.x, z: q.z, yaw: 0 }, 0.8, 0.8);
  for (const s of KIOSK_SITES) for (const q of BOARD_SITES) assert.ok(toBody(s, q.x, q.z) >= MIN_BOARD_CLEARANCE_M, s.id + ' stands at the board ' + q.id);
  assert.ok(met > 20, met + ' things');
});

onMap('12. nothing that twenty-three neighbouring modules draw reaches a footprint', async ({ world }) => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments], ['campus_flora', campusFlora], ['campus_festival', campusFestival],
    ['landmark_craft', landmarkCraft], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft], ['road_craft', roadCraft], ['anam_signage_craft', anamSignageCraft],
    ['world_interactions', worldInteractions], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps], ['campus_clocks', campusClocks], ['anam_alley_craft', anamAlleyCraft],
    ['anam_bus_shelters', anamBusShelters], ['campus_viewpoints', campusViewpoints], ['night_campus', nightCampus], ['campus_arch_detail', campusArchDetail],
    ['campus_club_fair', campusClubFair], ['anam_cafe_patios', anamCafePatios], ['campus_bike_stations', campusBikeStations], ['anam_subway_craft', anamSubwayCraft],
  ];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4();
  for (const [name, create] of modules) {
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
            // Garlands hang above, paint lies below.
            if (over > 2.75 || over < 0.06) continue;
            for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + o.name + ' of ' + name + ': ' + toBody(s, x, z).toFixed(2) + ' m');
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose?.();
  }
});

onMap('13. places that answer E stay 3 m away, and the people and things of public/content 1.8 m', () => {
  const spots: { id: string; x: number; z: number }[] = [
    ...allInteractionPoints().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1] })), ...TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...SPEED_TRAPS.map((q) => ({ id: q.id, x: q.pole[0], z: q.pole[1] })),
    ...QUIZ_SPOTS.map((q) => ({ id: 'quiz ' + q.id, x: q.at[0], z: q.at[1] })), ...SHUTTLE_STOPS.map((q) => ({ id: 'shuttle ' + q.id, x: q.at[0], z: q.at[1] })), ...VIEW_SITES.map((q) => ({ id: 'view ' + q.id, x: q.x, z: q.z })),
    ...BOARD_SITES.map((q) => ({ id: 'board ' + q.id, x: q.x, z: q.z })), ...STALL_SITES.map((q) => ({ id: 'stall ' + q.id, x: q.x, z: q.z })), ...FAIR_SITES.map((q) => ({ id: 'tent ' + q.id, x: q.x, z: q.z })), { id: 'cheer', x: CHEER_SPOT[0], z: CHEER_SPOT[1] },
  ];
  assert.ok(spots.length > 80, spots.length + ' spots');
  for (const q of spots) for (const s of PROP_SITES) assert.ok(toBody(s, q.x, q.z) >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + toBody(s, q.x, q.z).toFixed(2) + ' m from ' + q.id);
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

onMap('14. buses pass every prop, and the props keep apart from each other', ({ world }) => {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  for (const r of routes) {
    for (const p of r.points) for (const s of near(p.x, p.z, 8)) assert.ok(toBody(s, p.x, p.z) >= 1.25 + 0.5, s.id + ' stands in the way of ' + r.spec.label);
    for (const q of r.stops) for (const s of PROP_SITES) assert.ok(toBody(s, q.x, q.z) >= 4, s.id + ' stands at the stop ' + q.name);
  }
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 10, a.id + ' and ' + b.id);
});

onMap('15. the gates of the campus stay clear', () => {
  // The box around the long wall beside 안암로 also holds the ground before and behind it.
  const gates = GATE_SITES.filter((g) => g.id !== 'anam_wall');
  assert.equal(gates.length, GATE_SITES.length - 1);
  for (const g of gates) {
    const [x0, x1, z0, z1] = g.footprint as [number, number, number, number], frame = { x: g.origin[0]!, z: g.origin[2]!, yaw: g.yaw }, ring = [at(frame, x0, z0), at(frame, x1, z0), at(frame, x1, z1), at(frame, x0, z1)];
    for (const s of PROP_SITES) for (const [x, z] of plan(s, 0.2)) assert.ok(ringDistance(x, z, ring) >= MIN_PROP_CLEARANCE_M, s.id + ' stands in ' + g.id);
  }
});

// ---- the module

test('16. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as KuSignaturePropsModule;
  assert.equal(mod.name, 'ku_signature_props');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.quaternion.toArray(), roots[0]!.scale.toArray(), roots[0]!.matrixAutoUpdate], [[0, 0, 0], [0, 0, 0, 1], [1, 1, 1], false]);
  // The parent adds the name to the detail warmup together with the wiring.
  if (text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) assert.ok(isDeferredDetailRoot(roots[0]!));
  assert.equal(roots[0]!.children.length, 0, 'nothing stands in for a model on its way');
  assert.deepEqual(mod.system!.stats().load, all('loading'));
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 14);
  mod.dispose!();
});

test('17. without the files nothing is asked for, drawn or thrown', async () => {
  const h = harness('missing'), mod = await started(h);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  assert.deepEqual(h.loads, []);
  assert.deepEqual(mod.system!.stats(), { placed: 0, visible: 0, load: all('absent'), pointLightCount: 0, colliderCount: 0, disposed: false });
  let meshes = 0;
  h.scene.traverse((o) => { if (o instanceof Mesh) meshes++; });
  assert.equal(meshes, 0, 'no stand-in shapes');
  mod.dispose!();
  assert.deepEqual(h.releases, []);
  // Tests of other modules start the game without an asset port.
  const bare = new SignaturePropsSystem({ scene: new Scene(), world: anyWorld });
  await bare.load(); bare.updateCulling(); bare.dispose();
});

test('18. a file that fails or holds no mesh leaves its spots empty and the other models stand', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const kind of PROP_KINDS) for (const bad of ['broken', 'empty', 'missing'] as const) {
    const h = harness({ [kind]: bad }), mod = await started(h), others = PROP_SITES.filter((s) => s.kind !== kind);
    assert.deepEqual(mod.system!.stats().load, { ...all('ready'), [kind]: 'absent' });
    assert.deepEqual([...mod.system!.placements().keys()].sort(), others.map((s) => s.id).sort());
    mod.dispose!();
    assert.deepEqual([...h.releases].sort(), ASSETS.filter((id) => bad === 'empty' || id !== PROPS[kind].asset).sort(), kind + ' ' + bad);
  }
  const none = harness('broken'), mod = await started(none);
  assert.equal(mod.system!.stats().placed, 0);
  mod.dispose!();
  await new Promise((r) => { setTimeout(r, 10); });
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('19. each file is loaded once and cloned for its spots, which share geometry and material', async () => {
  const h = harness(), mod = await started(h);
  await mod.system!.load();
  assert.deepEqual([...h.loads].sort(), [...ASSETS].sort());
  const placed = mod.system!.placements(), hull = (id: string): Mesh => placed.get(id)!.getObjectByName('hull') as Mesh;
  assert.deepEqual([...placed.keys()].sort(), PROP_SITES.map((s) => s.id).sort());
  for (const list of [BOOTH_SITES, TRUCK_SITES, POSTBOX_SITES, KIOSK_SITES]) {
    const source = h.models[list[0]!.kind].scene.getObjectByName('hull') as Mesh;
    assert.equal(new Set(list.map((s) => hull(s.id))).size, list.length);
    for (const s of list) { assert.equal(hull(s.id).geometry, source.geometry); assert.equal(hull(s.id).material, source.material); assert.notEqual(hull(s.id), source); }
    assert.equal(h.models[list[0]!.kind].scene.parent, null, 'the loaded model itself stays out of the scene');
  }
  mod.dispose!();
});

test('20. models stand at their spots at full size with the used side ahead, and nothing moves any more', async () => {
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
    const [fx, fz] = frontOf(s), d = Math.hypot(p.x - s.x, p.z - s.z);
    assert.ok(((p.x - s.x) * fx + (p.z - s.z) * fz) / d > 0.99, s.id + ' turns its front away');
  }
  mod.dispose!();
});

test('21. no shadow is cast, shadows are received, no lamp is left and the physics is never called', async () => {
  const h = harness(), mod = await started(h);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
  });
  assert.equal(meshes, 14 * 2);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose!();
  assert.deepEqual(h.physicsCalls, []);
});

test('22. a prop is drawn within 130 m on the ground plane, at any height, also right after its file came in and after reset()', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  h.camera.position.set(-712, 900, 372);
  const mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  const within = (): string[] => PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 130).map((q) => q.id).sort();
  assert.deepEqual(shown(), ['food_truck_02', 'guide_kiosk_03'], 'before the first frame');
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    if (on) mod.frame!.stream!(FRAME); else mod.reset!(1);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), within());
  }
  const before = shown();
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; mod.frame!.stream!(FRAME); assert.deepEqual(shown(), before, 'a broken camera keeps the last picture'); }
  mod.dispose!();
});

test('23. a frame allocates nothing', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  const body = /updateCulling\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/ku_signature_props/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|\[\s*\.\.\.|for \(const/);
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) stream!(FRAME); return process.memoryUsage().heapUsed - from; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(run(200_000), run(200_000), run(200_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
  mod.dispose!();
});

test('24. dispose() releases the files, frees every shared resource once and may be repeated', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  mod.dispose!(); mod.dispose!(); sys.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().placed === 0);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.updateCulling();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 14, 'the module can start again');
  mod.dispose!();
});

test('25. a file that arrives after dispose() is freed, released once and never shown', async () => {
  const h = harness('ok', true), mod = createKuSignatureProps(h.services);
  await mod.init();
  const sys = mod.system!, pending = sys.load();
  mod.dispose!();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.equal(sys.stats().placed, 0);
  assert.equal(h.scene.children.length, 0);
});

test('26. missing ground and broken numbers leave a spot out, and uneven ground never lets an upright prop float', async () => {
  const flat = (y: number | null): WorldQuery => ({ ...slope, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    for (const s of PROP_SITES) assert.equal(seat(flat(y), s), null);
    const h = harness('ok', false, flat(y)), mod = await started(h);
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose!();
  }
  for (const s of [BOOTH_SITES[0]!, TRUCK_SITES[0]!]) for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(slope, { ...s, ...bad }), null);
  const p = new Vector3();
  assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...POSTBOX_SITES[0]!, lift: 0.13 })!).y - (12.13 - SINK_M)) < 1e-9);
  assert.ok(Math.abs(p.setFromMatrixPosition(seat(flat(12), { ...TRUCK_SITES[0]!, lift: 0 })!).y - 12) < 1e-9);
  for (const s of PROP_SITES) {
    const m = seat(slope, s)!, { width: w, depth: d } = PROPS[s.kind];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) {
      p.set((w * u) / 2, 0, (d * v) / 2).applyMatrix4(m);
      const gap = p.y - slope.ground(p.x, p.z)!.y - s.lift;
      assert.ok(s.kind === 'food_truck' ? Math.abs(gap) < 1e-3 : gap <= 0, s.id + ' has a corner ' + gap.toFixed(3) + ' m off the slope');
    }
  }
});

test('27. the wiring adds one import and one entry behind anamParkedFleet and before ui, and nothing else', () => {
  const line = "import { createModule as kuSignatureProps } from '../places/ku_signature_props/module.ts';", lines = text('patches/w18_ku_signature_props_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('anamParkedFleet, ui,', 'anamParkedFleet, kuSignatureProps, ui,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('kuSignatureProps')) { assert.ok(modules.includes(line)); assert.match(modules, /anamParkedFleet, (?:\w+, )*kuSignatureProps, (?:\w+, )*ui,/); } else assert.match(modules, /anamParkedFleet, (?:\w+, )*ui,/);
});
