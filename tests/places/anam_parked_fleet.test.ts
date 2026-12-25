/** GameModule anam_parked_fleet against the real map, the lanes and walking lines of nav.bin, the modules around it and mock models. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import {
  Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Texture, Vector3,
} from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { EAT_RADIUS_M, STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import {
  createAnamParkedFleet, createModule, CULL_DISTANCE_M, FLEET_SITES, MAX_WHEEL_GAP_M, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M,
  MIN_LANE_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WATER_CLEARANCE_M,
  MODULE_NAME, ParkedFleetSystem, PAVEMENT_LIFT_M, SCOOTER_SITES, seat, TAXI_SITES, VEHICLES,
} from '../../src/places/anam_parked_fleet/index.ts';
import type { AnamParkedFleetModule, FleetSite, FleetZone } from '../../src/places/anam_parked_fleet/index.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import { STANDS as BEOPHU_STANDS } from '../../src/places/beophu_district/sites.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [number, number];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');

/**
 * 참살이길 has raised pavements of 4.4 m according to the shop survey (assets-src/city/shops). The public mirror comes without that folder,
 * so this one street record stands in for it there.
 */
const CHAMSARI_ROAD = '183895344';
const surveyed = shopFiles();
const shops: readonly ShopFile[] = surveyed.length > 0 ? surveyed : [{
  area: 'chamsari-street', note: '', items: [], buildings: [], shops: [],
  streets: [{ road: CHAMSARI_ROAD, walk: 4.4, paving: 'stonePaving', pavingColour: '#ffffff', gutter: 0.5, lines: null, survey: null, flag: 'assumed' }],
}];
const ix = new CityIndex(withSurveyed(cityData(world, shops)));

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
const closeTo = (s: FleetSite, ring: readonly (readonly number[])[], m = 40): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!);
  return s.x > Math.min(...xs) - m && s.x < Math.max(...xs) + m && s.z > Math.min(...zs) - m && s.z < Math.max(...zs) + m;
};
const halves = (s: FleetSite): P2 => [VEHICLES[s.kind].width / 2, VEHICLES[s.kind].length / 2];
const pointOf = (s: Pick<FleetSite, 'x' | 'z' | 'yaw'>, u: number, v: number): P2 => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
/** Grid over the whole body, at most 0.2 m apart, edges included. */
function plan(s: FleetSite): P2[] {
  const [w, d] = halves(s), nu = Math.ceil((2 * w) / 0.2), nv = Math.ceil((2 * d) / 0.2), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, w * ((2 * i) / nu - 1), d * ((2 * k) / nv - 1)));
  return out;
}
/** Distance from a point to the body; 0 inside. */
function toBody(s: FleetSite, x: number, z: number): number {
  const [w, d] = halves(s), sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - w), Math.max(0, Math.abs(dx * sin + dz * cos) - d));
}
/** Least distance from the body to a line, sampled every 0.2 m. */
function toLine(s: FleetSite, a: P2, b: P2): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
  let least = Infinity;
  for (let i = 0; i <= n; i++) least = Math.min(least, toBody(s, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n));
  return least;
}

interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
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
const nearLine = <T extends { a: P2; b: P2 }>(s: FleetSite, list: readonly T[], reach: number): T[] => list.filter((q) => segmentDistance(s.x, s.z, q.a, q.b) < reach);

/** Everything on the map that a body at this spot would be in the way of. Empty for a good spot. */
function problems(s: FleetSite): string[] {
  const out: string[] = [], body = plan(s);
  const houses = file.buildings.filter((b) => closeTo(s, b.ring, 8));
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null)) out.push('inside a building');
  if (houses.some((b) => body.some(([x, z]) => ringDistance(x, z, b.ring) < MIN_PASSAGE_M))) out.push('no passage before a wall');
  if (nearLine(s, DRIVE, 20).some((r) => body.some(([x, z]) => segmentDistance(x, z, r.a, r.b) - r.half < MIN_ROAD_CLEARANCE_M))) out.push('on the carriageway');
  if (nearLine(s, LANES, 8).some((q) => toLine(s, q.a, q.b) < MIN_LANE_CLEARANCE_M)) out.push('in a traffic lane');
  // Half of the passage on each side of the line that people follow.
  if (nearLine(s, WALKS, 8).some((q) => toLine(s, q.a, q.b) < MIN_PASSAGE_M / 2)) out.push('on a walking line');
  if (nearLine(s, CROSSINGS, 10).some((r) => body.some(([x, z]) => segmentDistance(x, z, r.a, r.b) - r.half < MIN_CROSSING_CLEARANCE_M))) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (WET.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('on stairs');
  if (body.some(([x, z]) => beforeDoor(ix, x, z, 0))) out.push('before a door');
  return out;
}

/** A box on the ground that belongs to another module or to the city. */
function eachOnBox(q: { x: number; z: number; yaw: number }, halfW: number, halfD: number, f: (x: number, z: number) => void): void {
  for (let i = -8; i <= 8; i++) for (let k = -4; k <= 4; k++) { const [x, z] = pointOf(q, (halfW * i) / 8, (halfD * k) / 4); f(x, z); }
}
const near = (x: number, z: number, reach: number): readonly FleetSite[] => FLEET_SITES.filter((s) => Math.abs(s.x - x) < reach && Math.abs(s.z - z) < reach);

// ---- a scene without a browser, and models without files

/** Size as announced, wheels on y = 0, front towards +z with a red lamp there, nested like a file of the asset lane, with a lamp that must go. */
function mockModel(kind: 'taxi' | 'scooter'): { scene: Group; shared: { dispose: number }[] } {
  const { length, width, height, halfTrack, halfBase } = VEHICLES[kind], scene = new Group(), inner = new Group();
  const map = new Texture(), paint = new MeshStandardMaterial({ map }), rubber = new MeshStandardMaterial(), body = new BoxGeometry(width, height - 0.2, length), wheel = new BoxGeometry(0.1, 0.4, 0.4);
  inner.position.y = 0.1; inner.add(new PointLight(0xffffff, 3));
  const hull = new Mesh(body, paint); hull.name = 'hull'; hull.castShadow = true; hull.position.y = 0.2 + (height - 0.2) / 2 - 0.1; inner.add(hull);
  for (const u of halfTrack ? [-halfTrack, halfTrack] : [0]) for (const v of [-halfBase, halfBase]) { const w = new Mesh(wheel, rubber); w.name = 'wheel'; w.castShadow = true; w.position.set(u, 0.1, v); inner.add(w); }
  scene.add(inner);
  const shared = [map, paint, rubber, body, wheel].map((r) => { const c = { dispose: 0 }; (r as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => { c.dispose++; }); return c; });
  return { scene, shared };
}
type Outcome = 'ok' | 'missing' | 'broken' | 'empty';
interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly loads: string[]; readonly releases: string[]; readonly physicsCalls: string[]; readonly models: Record<'taxi' | 'scooter', ReturnType<typeof mockModel>>; settle(): void }
function harness(outcome: Outcome | Record<'taxi' | 'scooter', Outcome> = 'ok', held = false, ground: WorldQuery = world): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), loads: string[] = [], releases: string[] = [], physicsCalls: string[] = [];
  camera.position.set(-416, 20, 262);
  const models = { taxi: mockModel('taxi'), scooter: mockModel('scooter') };
  const kindOf = (id: string): 'taxi' | 'scooter' => (id === VEHICLES.taxi.asset ? 'taxi' : 'scooter'), of = (id: string): Outcome => (typeof outcome === 'string' ? outcome : outcome[kindOf(id)]);
  let settle = (): void => {};
  const gate = held ? new Promise<void>((r) => { settle = r; }) : Promise.resolve();
  const assets = {
    has: (id: string) => of(id) !== 'missing', all: () => [], entry: () => { throw new Error('no entry'); }, release: (id: string) => { releases.push(id); },
    async load(id: string) { loads.push(id); await gate; if (of(id) === 'broken') throw new Error(id + ' returned 404'); return { scene: of(id) === 'empty' ? new Group() : models[kindOf(id)].scene }; },
  };
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const services = { world: ground, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, places: quiet, entities: quiet, hud: {}, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, loads, releases, physicsCalls, models, settle: () => { settle(); } };
}
async function started(h: Harness): Promise<AnamParkedFleetModule> {
  const mod = createAnamParkedFleet(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ASSETS = [VEHICLES.taxi.asset, VEHICLES.scooter.asset];

// ---- the spots

test('1. five taxis and six scooters stand in the requested parts of Anam, each near the place it is named after', () => {
  assert.equal(TAXI_SITES.length, 5);
  assert.equal(SCOOTER_SITES.length, 6);
  assert.equal(new Set(FLEET_SITES.map((s) => s.id)).size, 11);
  assert.deepEqual(TAXI_SITES.map((s) => s.zone), ['anam_station', 'korea_univ_station', 'anam_hospital', 'chamsari', 'beophu']);
  for (const z of ['chamsari', 'godae_front', 'beophu', 'anam_ogeori'] as const) assert.ok(SCOOTER_SITES.some((s) => s.zone === z), z);
  const point = (x: number, z: number): P2[] => file.points.filter((p) => p.kind === 'subway_entrance' && Math.hypot(p.p[0] - x, p.p[1] - z) < 1).map((p) => p.p);
  const road = (name: string): P2[] => file.roads.filter((r) => r.name === name && r.drive).flatMap((r) => r.pts);
  const poi = (name: string): P2[] => file.pois.filter((p) => p.name === name).map((p) => p.p);
  const anchors: Readonly<Record<FleetZone, readonly [P2[], number]>> = {
    anam_station: [point(-486.78, 229.1), 30], korea_univ_station: [point(218.09, -169.58), 35],
    // The medical complex, whose front hall hospital_district draws at this point.
    anam_hospital: [[[-605.33, 64.65]], 30], chamsari: [road('고려대로24길').filter(([x]) => Math.abs(x + 413) < 12), 40], beophu: [road('북악산로27길'), 45],
    godae_front: [road('제기로5길'), 45], anam_ogeori: [poi('안암오거리'), 50],
  };
  for (const s of FLEET_SITES) {
    const [at, reach] = anchors[s.zone];
    assert.ok(at.length > 0, 'the map lost ' + s.zone);
    const d = Math.min(...at.map(([x, z]) => Math.hypot(x - s.x, z - s.z)));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(0) + ' m from ' + s.zone);
  }
});

test('2. no body enters a building, and 1.8 m stay free before every wall, so no entrance is blocked', () => {
  let least = Infinity;
  for (const s of FLEET_SITES) for (const [x, z] of plan(s)) {
    assert.equal(world.buildingAt(x, z), null, s.id);
    // ix also knows the buildings of the shop survey, where that is there.
    for (const f of ix.footprints.in(x - 6, z - 6, x + 6, z + 6)) { const d = ringDistance(x, z, f.ring); least = Math.min(least, d); assert.ok(d >= MIN_PASSAGE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + f.info.id); }
  }
  assert.ok(MIN_PASSAGE_M >= 1.8 && least < 3, 'the check must have met walls');
});

test('3. no body stands before a campus door, a door of a landmark or a surveyed shop', async () => {
  let doors = 0;
  const check = (what: string, x: number, z: number): void => { doors++; for (const s of near(x, z, 12)) assert.ok(toBody(s, x, z) >= MIN_PASSAGE_M, s.id + ' stands before ' + what); };
  for (const s of FLEET_SITES) for (const [x, z] of plan(s)) assert.equal(beforeDoor(ix, x, z, 0), false, s.id);
  for (const l of await landmarks()) for (const a of l.anchors ?? []) if (a.kind === 'door') { const [x, z] = pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!); check(l.id + '.' + a.id, x, z); }
  for (const f of surveyed) for (const q of f.shops) if (q.floor === 0) check(q.id, q.position[0], q.position[1]);
  assert.ok(doors >= 30, doors + ' doors');
});

test('4. every body stays off the carriageway and 2.2 m away from the middle of every lane of the simulated traffic', () => {
  let edge = Infinity, lane = Infinity;
  for (const s of FLEET_SITES) {
    for (const r of nearLine(s, DRIVE, 20)) for (const [x, z] of plan(s)) edge = Math.min(edge, segmentDistance(x, z, r.a, r.b) - r.half);
    for (const q of nearLine(s, LANES, 10)) lane = Math.min(lane, toLine(s, q.a, q.b));
  }
  assert.ok(edge >= MIN_ROAD_CLEARANCE_M && edge < 1, 'kerb ' + edge.toFixed(2));
  assert.ok(lane >= MIN_LANE_CLEARANCE_M && lane < 4, 'lane ' + lane.toFixed(2));
});

test('5. a passage of 1.8 m stays free along every line on which people walk, and crossings stay free', () => {
  let met = 0;
  for (const s of FLEET_SITES) {
    for (const q of nearLine(s, WALKS, 8)) { met++; const d = toLine(s, q.a, q.b); assert.ok(d >= MIN_PASSAGE_M / 2, s.id + ' is ' + d.toFixed(2) + ' m from a walking line'); }
    for (const p of world.points) if (p.kind === 'crossing') assert.ok(toBody(s, p.position.x, p.position.z) >= 5, s.id + ' hides a crossing');
  }
  assert.ok(met >= 11 && CROSSINGS.length > 100);
});

test('6. no body touches an opening of the terrain, stairs, water, a pitch or a building site', () => {
  const taken = file.areas.filter((a) => ['pitch', 'track', 'bleachers', 'construction', 'sand', 'fitness_station'].includes(a.kind));
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && taken.length > 20);
  for (const s of FLEET_SITES) {
    assert.deepEqual(problems(s), [], s.id);
    for (const [x, z] of plan(s)) {
      for (const a of taken) assert.equal(inRing(x, z, a.ring), false, s.id + ' stands in ' + a.kind);
      assert.ok(!['water', 'stairs', 'indoor'].includes(world.ground(x, z)!.surface), s.id);
    }
  }
  // The taxi of 법후 uses a car park of the map and stays within it.
  const lots = file.areas.filter((a) => a.kind === 'parking');
  for (const [x, z] of plan(TAXI_SITES[4]!)) assert.ok(lots.some((a) => inRing(x, z, a.ring)), 'taxi_05 reaches over the edge of the car park');
});

test('7. the checks notice a bad spot', () => {
  const at = (x: number, z: number, yaw: number, kind: 'taxi' | 'scooter' = 'taxi'): string[] => problems({ ...TAXI_SITES[0]!, kind, x, z, yaw });
  assert.ok(at(189.31, -126.92, 0.695).includes('on a crossing'));
  assert.ok(at(-606.64, 206.78, -1.527).includes('on a crossing'));
  assert.ok(at(-464.8, 233, 0.01).includes('on the carriageway') || at(-468.5, 245, 0.05).includes('on the carriageway'));
  assert.ok(at(-468.5, 245, 0.05).includes('in a traffic lane'));
  assert.ok(at(-471.21, 184.54, 0.013).includes('no passage before a wall'));
  const [hx, hz] = file.holes.find((h) => h.id === 'anam_exit4')!.ring[0]!, lake = WET[0]!.ring[0]!, house = file.buildings[0]!.ring;
  assert.ok(at(hx, hz, 0).includes('at an opening'));
  assert.ok(at(lake[0], lake[1], 0).includes('at water'));
  assert.ok(at((house[0]![0] + house[2]![0]) / 2, (house[0]![1] + house[2]![1]) / 2, 0).includes('inside a building'));
  const walk = WALKS.find((q) => Math.hypot(q.a[0] - q.b[0], q.a[1] - q.b[1]) > 5)!;
  assert.ok(at(walk.a[0], walk.a[1], 0, 'scooter').includes('on a walking line'));
});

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

test('8. no body stands on a floor or a stair that a landmark lays outdoors', async () => {
  for (const l of await landmarks()) for (const f of l.floors ?? []) {
    const ring = f.ring.map(([x, z]) => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x!, z!)), y = f.y + l.origin[1]!;
    for (const s of FLEET_SITES) {
      // The passages of 안암역 run several metres below the street.
      if (!closeTo(s, ring, 5) || y < world.terrainHeight(s.x, s.z) - 1.5) continue;
      for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
});

test('9. trees, lamps, poles, signs, bins, benches, beds and shop clutter of the city stay clear', () => {
  const layout = planLayout(ix), seen = { tree: 0, prop: 0, furniture: 0 };
  const keep = (what: string, x: number, z: number, radius: number): number => { for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) - radius >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + what + ': ' + (toBody(s, x, z) - radius).toFixed(2) + ' m'); return near(x, z, 12).length; };
  for (const t of layout.trees) seen.tree += keep(t.name, t.x, t.z, 0.35);
  for (const p of layout.props) seen.prop += keep(p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.2 : 0.45);
  for (const key of new Set(FLEET_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    for (const p of furnitureOf(ix, key)) eachOnBox(p, EXTENT[p.kind][0], EXTENT[p.kind][1], (x, z) => { seen.furniture += keep(p.kind, x, z, 0); });
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.4);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0);
  }
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2.5 : 0.35);
  for (const f of surveyed) for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) keep(q.kind, q.x, q.z, 0.4);
  assert.ok(seen.tree > 0 && seen.prop > 10, JSON.stringify(seen));
});

test('10. nothing overlaps the things that the districts, the hospital and the heroes set down', () => {
  let met = 0;
  const box = (what: string, q: { x: number; z: number; yaw: number }, w: number, d: number): void => {
    if (near(q.x, q.z, 20).length) met++;
    if (near(q.x, q.z, 12).length) eachOnBox(q, w, d, (x, z) => { for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + what); });
  };
  for (const q of FRONT_STANDS) { const k = FRONT_KINDS[q.model]; if (k.mount === 'ground') box(q.id, { ...q, yaw: q.turn }, k.foot[0], k.foot[1]); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); box(q.id, { ...q, yaw: q.turn }, w, d); }
  for (const q of HERO_STANDS) if (q.fixedY === null) box(q.id, { ...q, yaw: q.turn }, 1.2, 0.8);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; box(q.kind, q, foot[0]!, foot[1]!); }
  for (const q of BEOPHU_STANDS) box(q.id, { x: q.x, z: q.z, yaw: 0 }, 0.8, 0.8);
  assert.ok(met > 20, met + ' things');
});

test('11. nothing that thirteen neighbouring modules draw reaches a body', async () => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments], ['campus_flora', campusFlora], ['campus_festival', campusFestival],
    ['landmark_craft', landmarkCraft], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft], ['road_craft', roadCraft], ['anam_signage_craft', anamSignageCraft],
    ['world_interactions', worldInteractions], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps],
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
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          if (!FLEET_SITES.some((s) => Math.min(a.x, b.x, c.x) < s.x + 4 && Math.max(a.x, b.x, c.x) > s.x - 4 && Math.min(a.z, b.z, c.z) < s.z + 4 && Math.max(a.z, b.z, c.z) > s.z - 4)) continue;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.2));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n, over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            // Garlands and awnings hang above, paint lies below the tyres.
            if (over > 2.5 || over < 0.06) continue;
            for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + o.name + ' of ' + name);
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('12. the bus lines of campus_transit and their stops pass every body', () => {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  for (const r of routes) {
    for (const p of r.points) for (const s of near(p.x, p.z, 8)) assert.ok(toBody(s, p.x, p.z) >= 1.25 + 0.5, s.id + ' stands in the way of ' + r.spec.label);
    for (const q of r.stops) for (const s of FLEET_SITES) assert.ok(toBody(s, q.x, q.z) >= 8, s.id + ' stands at the stop ' + q.name);
  }
});

test('13. places that answer E, food stalls, speed cameras, jobs, sports, badges and every point of the missions stay free', () => {
  const spots: { id: string; x: number; z: number }[] = [
    ...allInteractionPoints().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1] })), ...TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...SPEED_TRAPS.map((q) => ({ id: q.id, x: q.pole[0], z: q.pole[1] })),
  ];
  for (const q of STALL_SITES) for (const s of FLEET_SITES) assert.ok(toBody(s, q.x, q.z) >= EAT_RADIUS_M, s.id + ' stands at the stall ' + q.id);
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
  for (const q of spots) for (const s of near(q.x, q.z, 8)) assert.ok(toBody(s, q.x, q.z) >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + toBody(s, q.x, q.z).toFixed(2) + ' m from ' + q.id);
});

test('14. the vehicles leave 1.8 m between each other', () => {
  for (const a of FLEET_SITES) for (const b of FLEET_SITES) if (a !== b) for (const [x, z] of plan(b)) assert.ok(toBody(a, x, z) >= MIN_PASSAGE_M, a.id + ' and ' + b.id);
});

test('15. each body stands on one level: all of it on the raised pavement or all of it on the bare ground', () => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of FLEET_SITES) {
    const drawn = new Set(plan(s).map(([x, z]) => {
      const raised = ix.onSidewalk(x, z) ? KERB_HEIGHT : 0;
      return raised + Math.max(0, ...GROUND.filter((g) => g.slot === 'paver' && inRing(x, z, g.ring)).map((g) => g.lift));
    }));
    assert.equal(drawn.size, 1, s.id + ' stands across an edge');
    assert.ok(Math.abs([...drawn][0]! - s.lift) <= 0.003, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + [...drawn][0]);
  }
  assert.ok(FLEET_SITES.some((s) => s.lift === PAVEMENT_LIFT_M) && FLEET_SITES.some((s) => s.lift === 0));
});

test('16. tyres touch the ground, bodies stay rigid and look along their spot', () => {
  const p = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
  for (const s of FLEET_SITES) {
    const m = seat(world, s)!, { halfTrack, halfBase } = VEHICLES[s.kind];
    for (const u of [-halfTrack, halfTrack]) for (const v of [-halfBase, halfBase]) {
      p.set(u, 0, v).applyMatrix4(m);
      const gap = p.y - world.ground(p.x, p.z)!.y - s.lift;
      assert.ok(Math.abs(gap) <= MAX_WHEEL_GAP_M, s.id + ' has a tyre ' + gap.toFixed(3) + ' m off the ground');
    }
    m.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && m.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(y.y > 0.98, s.id + ' stands on a slope');
    assert.ok(Math.abs(Math.atan2(z.x, z.z) - s.yaw) < 1e-9, s.id + ' looks elsewhere');
  }
});

// ---- the module

test('17. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as AnamParkedFleetModule;
  assert.equal(mod.name, 'anam_parked_fleet');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual(roots[0]!.position.toArray(), [0, 0, 0]);
  assert.ok(isDeferredDetailRoot(roots[0]!), 'the detail warmup knows the group by its name and place');
  assert.equal(roots[0]!.children.length, 0, 'nothing stands in for a model on its way');
  assert.deepEqual(mod.system!.stats().load, { taxi: 'loading', scooter: 'loading' });
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 11);
  mod.dispose();
});

test('18. without the files nothing is asked for, drawn or thrown', async () => {
  const h = harness('missing'), mod = await started(h);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  assert.deepEqual(h.loads, []);
  assert.deepEqual(mod.system!.stats(), { placed: 0, visible: 0, load: { taxi: 'absent', scooter: 'absent' }, pointLightCount: 0, colliderCount: 0, disposed: false });
  let meshes = 0; h.scene.traverse((o) => { if (o instanceof Mesh) meshes++; });
  assert.equal(meshes, 0, 'no stand-in shapes');
  mod.dispose();
  assert.deepEqual(h.releases, []);
  // Tests of other modules start the game without an asset port.
  const bare = new ParkedFleetSystem({ scene: new Scene(), world });
  await bare.load(); bare.updateCulling(); bare.dispose();
});

test('19. a file that fails or holds no mesh leaves its spots empty and the other model stands', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const [bad, releases] of [['broken', [VEHICLES.scooter.asset]], ['empty', [VEHICLES.taxi.asset, VEHICLES.scooter.asset]]] as const) {
    const h = harness({ taxi: bad, scooter: 'ok' }), mod = await started(h);
    assert.deepEqual(mod.system!.stats().load, { taxi: 'absent', scooter: 'ready' });
    assert.deepEqual([...mod.system!.placements().keys()], SCOOTER_SITES.map((s) => s.id));
    mod.dispose();
    assert.deepEqual(h.releases, releases, bad);
  }
  const all = harness('broken'), mod = await started(all);
  assert.equal(mod.system!.stats().placed, 0);
  mod.dispose();
  await new Promise((r) => { setTimeout(r, 10); });
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('20. each file is loaded once and cloned for its spots, which share geometry and material', async () => {
  const h = harness(), mod = await started(h);
  await mod.system!.load();
  assert.deepEqual([...h.loads].sort(), [...ASSETS].sort());
  const placed = mod.system!.placements();
  assert.deepEqual([...placed.keys()].sort(), FLEET_SITES.map((s) => s.id).sort());
  const hull = (id: string): Mesh => placed.get(id)!.getObjectByName('hull') as Mesh;
  for (const list of [TAXI_SITES, SCOOTER_SITES]) {
    assert.equal(new Set(list.map((s) => hull(s.id))).size, list.length);
    assert.equal(new Set(list.map((s) => hull(s.id).geometry)).size, 1);
    assert.equal(new Set(list.map((s) => hull(s.id).material)).size, 1);
  }
  assert.equal(h.models.taxi.scene.parent, null, 'the loaded model itself stays out of the scene');
  mod.dispose();
});

test('21. loaded models stand at their spots at full size, on the ground, with the front ahead', async () => {
  const h = harness(), mod = await started(h), p = new Vector3();
  h.scene.updateMatrixWorld(true);
  for (const s of FLEET_SITES) {
    const o = mod.system!.placements().get(s.id)!, spec = VEHICLES[s.kind], want = seat(world, s)!;
    assert.ok(o.matrixWorld.elements.every((v, i) => Math.abs(v - want.elements[i]!) < 1e-9), s.id);
    const box = new Box3(), back = o.matrixWorld.clone().invert();
    o.traverse((q) => { if (!(q instanceof Mesh)) return; const at = (q.geometry as BufferGeometry).getAttribute('position'); for (let i = 0; i < at.count; i++) box.expandByPoint(p.fromBufferAttribute(at, i).applyMatrix4(q.matrixWorld).applyMatrix4(back)); });
    const size = box.getSize(new Vector3());
    assert.ok(Math.abs(box.min.y) < 0.01, s.id + ' does not stand on its wheels');
    assert.ok(Math.abs(size.x - spec.width) < 0.01 && Math.abs(size.z - spec.length) < 0.01 && Math.abs(size.y - spec.height) < 0.01, s.id + ' has another size');
    let wheels = 0;
    o.traverse((w) => {
      if (w.name !== 'wheel') return;
      wheels++;
      p.set(0, -0.2, 0).applyMatrix4(w.matrixWorld);
      assert.ok(Math.abs(p.y - world.ground(p.x, p.z)!.y - s.lift) <= MAX_WHEEL_GAP_M, s.id + ' floats');
    });
    assert.equal(wheels, s.kind === 'taxi' ? 4 : 2);
    p.set(0, 0, 5).applyMatrix4(o.matrixWorld);
    assert.ok(Math.abs(Math.atan2(p.x - s.x, p.z - s.z) - s.yaw) < 0.01, s.id);
  }
  mod.dispose();
});

test('22. no shadow is cast, shadows are received, no lamp is left and the physics is never called', async () => {
  const h = harness(), mod = await started(h);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
  });
  assert.equal(meshes, 5 * 5 + 6 * 3);
  mod.frame!.stream!(FRAME); mod.reset!(1);
  const s = mod.system!.stats();
  assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
  mod.dispose();
  assert.deepEqual(h.physicsCalls, []);
});

test('23. a vehicle is drawn within 120 m on the ground plane, at any height, also right after its file came in', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const h = harness();
  h.camera.position.set(-95, 900, -380);
  const mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  assert.deepEqual(shown(), ['scooter_05', 'taxi_05'], 'before the first frame');
  for (const s of FLEET_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), FLEET_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 120).map((q) => q.id).sort());
  }
  const before = shown();
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; mod.frame!.stream!(FRAME); assert.deepEqual(shown(), before, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('24. a frame allocates nothing', async () => {
  const h = harness(), mod = await started(h), { stream } = mod.frame!;
  const body = /updateCulling\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/anam_parked_fleet/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|\[\s*\.\.\.|for \(const/);
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) stream!(FRAME); return process.memoryUsage().heapUsed - from; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(run(200_000), run(200_000), run(200_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
  mod.dispose();
});

test('25. dispose() releases both files, frees every shared resource once and may be repeated', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  for (const m of [h.models.taxi, h.models.scooter]) assert.deepEqual(m.shared.map((c) => c.dispose), [1, 1, 1, 1, 1]);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().placed === 0);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.updateCulling();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 11, 'the module can start again');
  mod.dispose();
});

test('26. a file that arrives after dispose() is freed, released once and never shown', async () => {
  const h = harness('ok', true), mod = createAnamParkedFleet(h.services);
  await mod.init();
  const sys = mod.system!, pending = sys.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 2);
  for (const m of [h.models.taxi, h.models.scooter]) assert.deepEqual(m.shared.map((c) => c.dispose), [1, 1, 1, 1, 1]);
  assert.equal(sys.stats().placed, 0);
  assert.equal(h.scene.children.length, 0);
});

test('27. missing ground and broken numbers leave a spot out', async () => {
  const s = TAXI_SITES[0]!, ground = (y: number | null): WorldQuery => ({ ...world, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt', placeId: null }) });
  for (const y of [null, Number.NaN, Infinity]) {
    assert.equal(seat(ground(y), s), null);
    const h = harness('ok', false, ground(y)), mod = await started(h);
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(world, { ...s, ...bad }), null);
  const flat = seat(ground(12), { ...s, lift: 0.13 })!, at: Object3D['position'] = new Vector3().setFromMatrixPosition(flat);
  assert.deepEqual(at.toArray(), [s.x, 12.13, s.z]);
});

test('28. the wiring adds one import and one entry between missionBeacons and ui, and nothing else', () => {
  const line = "import { createModule as anamParkedFleet } from '../places/anam_parked_fleet/module.ts';", lines = text('patches/w14_anam_parked_fleet_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('missionBeacons, ui,', 'missionBeacons, anamParkedFleet, ui,'));
  assert.ok(plus[1]!.includes('hospitalDistrict, campusTerraces, interiorLife, actors'));
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamParkedFleet')) { assert.ok(modules.includes(line)); assert.match(modules, /missionBeacons, (?:campusViewpoints, )?anamParkedFleet, (?:\w+, )*ui,/); } else assert.ok(modules.includes(minus[0]!), 'the patch no longer fits src/app/modules.ts');
});
