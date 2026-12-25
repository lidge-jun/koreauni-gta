/** GameModule anam_bus_shelters against the real map, the walking lines of nav.bin, the bus lines, the modules around it, and its budget. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, MeshStandardNodeMaterial } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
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
import { allInteractionPoints, TRANSIT_SPOTS } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import {
  ATLAS_H, ATLAS_W, BAND, BusShelterSystem, CULL_DISTANCE_M, FEET, HALF_D_M, HALF_W_M, HEADROOM_M, LAMPS_FULL_AT, LAMPS_ON_AT, LINE_SIGNS, MAP, MAX_DRAW_CALLS,
  MAX_FOOT_GAP_M, MIN_KERB_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MODULE_NAME, NIGHT_GLOW, PAVEMENT_LIFT_M,
  PLATE_ABOVE_M, PLATE_BELOW_M, POSTER, ROOF_BACK_M, ROOF_FRONT_M, SHELTER_COUNT, SHEET_LIFT_M, SHELTER_HEIGHT_M, SHELTER_SITES, buildBench, buildFrame, buildGlass, buildSigns,
  createAnamBusShelters, createModule, createShelterAtlas, headPart, lampStrength, ledPart, linesAt, nextStops, panelPart, partUv, seat, sheltersOf, shortName,
} from '../../src/places/anam_bus_shelters/index.ts';
import type { AnamBusSheltersModule, Part, ShelterSite } from '../../src/places/anam_bus_shelters/index.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { EAT_RADIUS_M, STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import { STANDS as BEOPHU_STANDS } from '../../src/places/beophu_district/sites.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { buildTransitRoutes, LINES } from '../../src/places/campus_transit/routes.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as nightCampus } from '../../src/places/night_campus/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { DetailWarmup } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [number, number];
type Ring = readonly (readonly number[])[];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const routes = buildTransitRoutes(world);
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

// ---- geometry of the map, written out here so that the module does not check itself

const segmentDistance = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
};
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number => {
  let inside = false, d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
    if (az! > z !== bz! > z && x < ((bx! - ax!) * (z - az!)) / (bz! - az!) + ax!) inside = !inside;
    d = Math.min(d, segmentDistance(x, z, ring[j]!, ring[i]!));
  }
  return inside ? 0 : d;
};
type Pose = Pick<ShelterSite, 'x' | 'z' | 'yaw'>;
const pointOf = (s: Pose, u: number, v: number): P2 => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
/** Grid over a rectangle of the shelter, at most 0.2 m apart, edges included. */
function plan(s: Pose, back: number, front: number): P2[] {
  const nu = Math.ceil((2 * HALF_W_M) / 0.2), nv = Math.ceil((front - back) / 0.2), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, HALF_W_M * ((2 * i) / nu - 1), back + ((front - back) * k) / nv));
  return out;
}
/** What stands on the ground, and everything below the roof. */
const feet = (s: Pose): P2[] => plan(s, -HALF_D_M, HALF_D_M);
const roof = (s: Pose): P2[] => plan(s, ROOF_BACK_M, ROOF_FRONT_M);
/** Distance from a point to a rectangle of the shelter, 0 inside. */
function gapTo(s: Pose, x: number, z: number, back = ROOF_BACK_M, front = ROOF_FRONT_M): number {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z, u = dx * cos - dz * sin, v = dx * sin + dz * cos;
  return Math.hypot(Math.max(0, Math.abs(u) - HALF_W_M), Math.max(0, back - v, v - front));
}
const toFeet = (s: Pose, x: number, z: number): number => gapTo(s, x, z, -HALF_D_M, HALF_D_M);
function along(a: P2, b: P2, f: (x: number, z: number) => void): void {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
  for (let i = 0; i <= n; i++) f(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
}
const near = (x: number, z: number, reach: number): readonly ShelterSite[] => SHELTER_SITES.filter((s) => Math.abs(s.x - x) < reach && Math.abs(s.z - z) < reach);

const DRIVE = file.roads.filter((r) => r.drive && !r.tunnel).flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const kerb = (x: number, z: number): number => DRIVE.reduce((d, r) => (Math.abs(r.a[0] - x) + Math.abs(r.b[0] - x) > 400 ? d : Math.min(d, segmentDistance(x, z, r.a, r.b) - r.half)), Infinity);
const STEPS = file.roads.filter((r) => r.kind === 'crossing' || r.kind === 'steps').flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2, kind: r.kind })));
const WALKS = ((): { a: P2; b: P2 }[] => {
  const { nav } = world, node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!], out: { a: P2; b: P2 }[] = [];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!) });
  return out;
})();
const wall = (x: number, z: number): number => ix.footprints.in(x - 8, z - 8, x + 8, z + 8).reduce((d, f) => Math.min(d, ringDistance(x, z, f.ring)), 8);
/** What the ground mesh of src/city/ground/mesh.ts leaves of the kerb height near a crossing. */
const kerbFactor = (x: number, z: number): number => file.points.filter((p) => p.kind === 'crossing').reduce((k, p) => Math.min(k, 0.12 + 0.88 * Math.min(1, Math.max(0, (Math.hypot(x - p.p[0], z - p.p[1]) - 9.5) / 1.5))), 1);

/** Everything on the map that a shelter at this spot would be in the way of. Empty for a good spot. */
function problems(s: Pose): string[] {
  const out: string[] = [], low = feet(s), all = roof(s);
  if (all.some(([x, z]) => wall(x, z) < MIN_WALL_CLEARANCE_M)) out.push('wall');
  if (all.some(([x, z]) => kerb(x, z) < MIN_KERB_CLEARANCE_M)) out.push('road');
  if (WALKS.some((q) => { let d = Infinity; if (segmentDistance(s.x, s.z, q.a, q.b) < 5) along(q.a, q.b, (x, z) => { d = Math.min(d, toFeet(s, x, z)); }); return d < MIN_PASSAGE_M / 2; })) out.push('walking line');
  if (STEPS.some((q) => segmentDistance(s.x, s.z, q.a, q.b) < 12 && all.some(([x, z]) => segmentDistance(x, z, q.a, q.b) - q.half < 2))) out.push('crossing or steps');
  if (file.holes.some((h) => all.some(([x, z]) => ringDistance(x, z, h.ring) < 1.5))) out.push('opening');
  if (file.areas.some((a) => /water|river|fountain|pitch|construction/.test(a.kind) && all.some(([x, z]) => ringDistance(x, z, a.ring) < 1))) out.push('water');
  if (all.some(([x, z]) => onSteps(ix, x, z, 1) || ['stairs', 'water', 'indoor'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('stairs');
  if (low.some(([x, z]) => beforeDoor(ix, x, z, 0.3))) out.push('door');
  for (const r of routes) if (r.points.some((p) => gapTo(s, p.x, p.z) < 1.25 + 0.35 + 0.3)) out.push('bus lane');
  return out;
}

// ---- a scene without a browser

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly calls: string[]; readonly hud: { prompt: unknown } }
function harness(ground: WorldQuery = world): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), calls: string[] = [], hud = { prompt: null };
  camera.position.set(SHELTER_SITES[0]!.x, 20, SHELTER_SITES[0]!.z);
  const quiet = new Proxy({}, { get: () => () => () => undefined }), noted = (port: string): object => new Proxy({}, { get: (_t, name) => () => { calls.push(port + '.' + String(name)); return 1; } });
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const assets = { has: () => false, all: () => [], release() {}, load: () => new Promise(() => {}) }, save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const services = { world: ground, scene, camera, environment, physics: noted('physics'), assets, save, events: quiet, input: noted('input'), places: quiet, entities: quiet, hud, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, calls, hud };
}
async function started(h = harness()): Promise<{ h: Harness; mod: AnamBusSheltersModule; sys: BusShelterSystem }> {
  const mod = createAnamBusShelters(h.services);
  await mod.init();
  return { h, mod, sys: mod.system! };
}

// ---- the spots

test('01. six shelters with their own id, atlas column and name', () => {
  assert.equal(SHELTER_COUNT, 6);
  assert.deepEqual(SHELTER_SITES.map((s) => s.index), [0, 1, 2, 3, 4, 5]);
  assert.equal(new Set(SHELTER_SITES.map((s) => s.id)).size, 6);
  assert.deepEqual(SHELTER_SITES.map((s) => s.name), ['고려대 정문', '고려대역', '안암역', '안암역·안암오거리', '안암병원 앞', '의과대학']);
});

test('02. each shelter stands on the boarding side of its bus lines, near their stop, parallel to the lane with its open side to the bus', () => {
  const reach: Readonly<Record<string, number>> = { main_gate: 25, korea_univ_station: 30, anam_station: 85, anam_ogeori: 55, anam_hospital: 25, medical_college: 10 };
  const served = new Set<string>();
  for (const s of SHELTER_SITES) for (const id of s.stops) {
    const route = routes.find((r) => r.stops.some((q) => q.id === id)), stop = route?.stops.find((q) => q.id === id);
    assert.ok(route && stop, s.id + ' names the unknown stop ' + id);
    served.add(route.spec.id);
    const d = Math.hypot(stop.x - s.x, stop.z - s.z);
    assert.ok(d <= reach[s.id]!, s.id + ' is ' + d.toFixed(0) + ' m from ' + stop.name);
    // The pass of the lane that has the shelter on its right, where the doors of a bus are.
    const pass = route.points.filter((p) => (s.x - p.x) * Math.cos(p.yaw) - (s.z - p.z) * Math.sin(p.yaw) > 0).reduce((a, b) => (Math.hypot(a.x - s.x, a.z - s.z) <= Math.hypot(b.x - s.x, b.z - s.z) ? a : b));
    assert.ok(Math.hypot(pass.x - s.x, pass.z - s.z) < 5.5, s.id + ' is not beside the lane of ' + route.spec.label);
    // Right of travel is (cos yaw, -sin yaw); the open side looks the other way.
    const facing = -(Math.sin(s.yaw) * Math.cos(pass.yaw) - Math.cos(s.yaw) * Math.sin(pass.yaw));
    assert.ok(facing > Math.cos((4 * Math.PI) / 180), s.id + ' is turned ' + ((Math.acos(Math.min(1, facing)) * 180) / Math.PI).toFixed(1) + ' degrees off the lane');
  }
  assert.equal(served.size, 3, 'every line has a shelter');
});

test('03. no roof or foot comes closer than 2 m to a building, and the check meets walls', () => {
  let least = Infinity;
  for (const s of SHELTER_SITES) for (const [x, z] of roof(s)) { assert.equal(world.buildingAt(x, z), null, s.id); least = Math.min(least, wall(x, z)); }
  assert.ok(least >= MIN_WALL_CLEARANCE_M && MIN_WALL_CLEARANCE_M === 2, least.toFixed(2) + ' m');
  assert.ok(least < 4, 'no wall was near');
});

test('04. no door of a campus building or a landmark is blocked', async () => {
  let doors = 0;
  for (const s of SHELTER_SITES) for (const [x, z] of roof(s)) assert.equal(beforeDoor(ix, x, z, 0), false, s.id);
  for (const l of await landmarks()) for (const a of l.anchors ?? []) if (a.kind === 'door') {
    const [x, z] = pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, a.position[0]!, a.position[2]!);
    doors++;
    for (const s of SHELTER_SITES) assert.ok(gapTo(s, x, z) >= 3, s.id + ' stands before ' + l.id + '.' + a.id);
  }
  assert.ok(doors >= 30, doors + ' doors');
});

test('05. roofs keep off the carriageway and out of reach of the buses, mirrors included', () => {
  let edge = Infinity, bus = Infinity;
  for (const s of SHELTER_SITES) {
    for (const [x, z] of roof(s)) edge = Math.min(edge, kerb(x, z), ix.roadEdge(x, z));
    for (const r of routes) for (const p of r.points) if (Math.hypot(p.x - s.x, p.z - s.z) < 12) bus = Math.min(bus, gapTo(s, p.x, p.z) - 1.25 - 0.35);
  }
  assert.ok(edge >= MIN_KERB_CLEARANCE_M && edge < 2, 'kerb ' + edge.toFixed(2));
  assert.ok(bus >= 0.3 && bus < 5, 'bus ' + bus.toFixed(2));
});

test('06. people keep a way of 1.8 m: the walking lines of nav.bin pass the feet by 0.9 m, and the free strip has nothing low above it', () => {
  let met = 0;
  for (const s of SHELTER_SITES) {
    for (const q of WALKS) if (segmentDistance(s.x, s.z, q.a, q.b) < 6) along(q.a, q.b, (x, z) => { const d = toFeet(s, x, z); if (d < 3) met++; assert.ok(d >= MIN_PASSAGE_M / 2, s.id + ' is ' + d.toFixed(2) + ' m from a walking line'); });
    const front = Math.min(...plan(s, HALF_D_M, HALF_D_M + 0.01).map(([x, z]) => kerb(x, z)));
    const behind = Math.min(...plan(s, ROOF_BACK_M - 0.01, ROOF_BACK_M).map(([x, z]) => wall(x, z)));
    assert.ok(front >= MIN_PASSAGE_M || behind >= MIN_PASSAGE_M + 1, s.id + ' leaves ' + front.toFixed(2) + ' m in front and ' + behind.toFixed(2) + ' m behind');
  }
  assert.ok(met > 60, met + ' points of walking lines');
  assert.ok(HEADROOM_M >= 2.2);
});

test('07. crossings, steps, openings of the terrain, water, pitches and doors stay free', () => {
  assert.ok(STEPS.length > 200 && file.holes.length >= 10);
  for (const s of SHELTER_SITES) assert.deepEqual(problems(s), [], s.id);
});

test('08. the checks notice a bad spot', () => {
  const s = SHELTER_SITES[0]!, moved = (q: ShelterSite, u: number, v: number): string[] => { const [x, z] = pointOf(q, u, v); return problems({ x, z, yaw: q.yaw }); };
  assert.ok(moved(s, 0, 1).includes('walking line'));
  assert.ok(moved(s, 0, 2).includes('road'));
  assert.ok(moved(s, 0, 4).includes('bus lane'));
  const house = file.buildings[0]!.ring[0]!;
  assert.ok(problems({ x: house[0], z: house[1], yaw: 0 }).includes('wall'));
  const hole = file.holes.find((h) => h.id === 'anam_exit1') ?? file.holes[0]!;
  assert.ok(problems({ x: hole.ring[0]![0], z: hole.ring[0]![1], yaw: 0 }).includes('opening'));
  const zebra = STEPS.find((q) => q.kind === 'crossing')!;
  assert.ok(problems({ x: zebra.a[0], z: zebra.a[1], yaw: 0 }).includes('crossing or steps'));
});

/** Buildings and grounds of the landmark modules, as their builds describe them. */
interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[] }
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
const keep = (what: string, x: number, z: number, radius = 0, least = MIN_PROP_CLEARANCE_M): number => {
  const by = near(x, z, 12);
  for (const s of by) { const d = gapTo(s, x, z) - radius; assert.ok(d >= least, s.id + ' and ' + what + ': ' + d.toFixed(2) + ' m'); }
  return by.length;
};
/** A box on the ground that belongs to another module or to the city. Half width along x, half depth along z. */
function keepBox(what: string, q: Pose, halfW: number, halfD: number, u = 0, v = 0): number {
  let n = 0;
  if (near(q.x, q.z, 20).length) for (let i = -10; i <= 10; i++) for (let k = -5; k <= 5; k++) n += keep(what, ...pointOf(q, u + (halfW * i) / 10, v + (halfD * k) / 5));
  return n;
}

test('09. trees, lamps, poles, signs, bins, bollards, benches, beds and shop clutter of the city stay 0.8 m clear', () => {
  const layout = planLayout(ix, CHAMSARI_STANDS.map((q) => [q.x, q.z] as const));
  let trees = 0, props = 0;
  for (const t of layout.trees) trees += keep(t.name, t.x, t.z, 0.35);
  for (const p of layout.props) props += keep(p.kind, p.x, p.z, ['pole', 'bollard', 'lampPost'].includes(p.kind) ? 0.2 : 0.45);
  for (const key of new Set(SHELTER_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    for (const p of furnitureOf(ix, key)) keepBox(p.kind, p, EXTENT[p.kind][0], EXTENT[p.kind][1]);
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.4);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.4) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w);
  }
  assert.ok(trees > 4 && props > 6, trees + ' trees, ' + props + ' props');
});

test('10. the older shelters that the city and anam_front_district have at the bus stops stay 0.8 m clear', () => {
  const kerbs = file.roads.filter((r) => r.drive && !r.tunnel && r.width >= 6.8).flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
  let stops = 0;
  for (const p of file.points) {
    if (p.kind !== 'bus_stop') continue;
    const [x, z] = p.p, k = kerbs.reduce((a, b) => (segmentDistance(x, z, a.a, a.b) - a.half <= segmentDistance(x, z, b.a, b.b) - b.half ? a : b)), l = Math.hypot(k.b[0] - k.a[0], k.b[1] - k.a[1]);
    // As src/city/props/street.ts puts it: 1.7 m behind the kerb on the side of the stop.
    const dx = (k.b[0] - k.a[0]) / l, dz = (k.b[1] - k.a[1]) / l, t = Math.max(0, Math.min(l, (x - k.a[0]) * dx + (z - k.a[1]) * dz)), cx = k.a[0] + dx * t, cz = k.a[1] + dz * t, e = -(x - cx) * dz + (z - cz) * dx >= 0 ? 1 : -1;
    if (Math.hypot(x - cx, z - cz) > 14) continue;
    stops++;
    keepBox('the shelter of ' + p.name, { x: cx - dz * e * (k.half + 1.7), z: cz + dx * e * (k.half + 1.7), yaw: Math.atan2(dz * e, -dx * e) }, 2.4, 0.96, -0.275);
  }
  const old = FRONT_STANDS.filter((q) => q.model === 'bus_shelter');
  assert.ok(stops > 30 && old.length === 8, stops + ' stops, ' + old.length + ' shelters');
  for (const q of old) keepBox(q.id, { ...q, yaw: q.turn }, 2.33, 0.73);
});

test('11. everything that the districts, the hospital, the heroes, the parked fleet and the food stalls set down stays 0.8 m clear', () => {
  let met = 0;
  for (const q of FRONT_STANDS) { const k = FRONT_KINDS[q.model]; if (k.mount !== 'wall') met += keepBox(q.id, { ...q, yaw: q.turn }, (k.max[0] - k.min[0]) / 2, (k.max[2] - k.min[2]) / 2, (k.max[0] + k.min[0]) / 2, (k.max[2] + k.min[2]) / 2); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); met += keepBox(q.id, { ...q, yaw: q.turn }, w, d); }
  for (const q of HERO_STANDS) if (q.fixedY === null) met += keep(q.id, q.x, q.z, 1.8);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; met += keepBox(q.kind, q, foot[0]!, foot[1]!); }
  for (const q of BEOPHU_STANDS) met += keep(q.id, q.x, q.z, 1);
  for (const q of FLEET_SITES) met += keepBox(q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2);
  for (const q of STALL_SITES) met += keepBox(q.id, q, q.halfW, q.halfD);
  for (const p of file.points) if (p.kind === 'subway_entrance') met += keep('subway entrance ' + p.ref, p.p[0], p.p[1], 2.5);
  for (const q of SPEED_TRAPS) {
    met += keep(q.id, q.pole[0], q.pole[1], 0.5);
    for (const e of [-1, 1]) met += keep('gate ' + q.id, q.at[0] - q.along[1] * e * (q.roadWidth / 2 + 1), q.at[1] + q.along[0] * e * (q.roadWidth / 2 + 1), 0.5);
  }
  assert.ok(met > 50, met + ' points');
  for (const a of SHELTER_SITES) for (const b of SHELTER_SITES) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 50);
});

test('12. nothing that fourteen neighbouring modules draw comes within 0.8 m', async () => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments], ['campus_flora', campusFlora], ['campus_festival', campusFestival],
    ['landmark_craft', landmarkCraft], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft], ['road_craft', roadCraft], ['anam_signage_craft', anamSignageCraft],
    ['night_campus', nightCampus], ['world_interactions', worldInteractions], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps],
  ];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4();
  for (const [name, create] of modules) {
    const h = harness();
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
          if (!SHELTER_SITES.some((s) => Math.min(a.x, b.x, c.x) < s.x + 4 && Math.max(a.x, b.x, c.x) > s.x - 4 && Math.min(a.z, b.z, c.z) < s.z + 4 && Math.max(a.z, b.z, c.z) > s.z - 4)) continue;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.2));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n, over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            // Garlands hang above the roof, paint lies on the pavement.
            if (over < SHELTER_HEIGHT_M + 0.4 && over > 0.17) keep(o.name + ' of ' + name, x, z);
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('13. places that answer E stay 2.5 m away: bus displays, seats, stalls, boards, jobs, sports, badges and speed cameras', () => {
  const spots = [
    ...allInteractionPoints().map((q) => ({ id: q.id, at: q.at })), ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, at: q.at })), ...SPORT_SPOTS.map((q) => ({ id: q.title, at: q.at })),
    ...TIGER_BADGES.map((q) => ({ id: q.id, at: q.at })), ...SPEED_TRAPS.map((q) => ({ id: q.id, at: q.pole })), ...BOARD_SITES.map((q) => ({ id: q.id, at: [q.x, q.z] as const })),
  ];
  assert.equal(TRANSIT_SPOTS.filter((q) => q.kind === 'bit').length, 4);
  assert.ok(spots.length > 60 && MIN_SPOT_CLEARANCE_M === 2.5, spots.length + ' spots');
  for (const s of SHELTER_SITES) {
    for (const q of spots) { const d = gapTo(s, q.at[0], q.at[1]); assert.ok(d >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
    for (const q of STALL_SITES) assert.ok(gapTo(s, q.x, q.z) >= EAT_RADIUS_M, s.id + ' and ' + q.id);
  }
});

test('14. the people, things and places of public/content stay 1.3 m away, eating places and kiosks 2.5 m', () => {
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let points = 0;
  const check = (id: string, x: number, z: number): void => { points++; keep(id, x, z, 0, /eats|kiosk/.test(id) ? MIN_SPOT_CLEARANCE_M : 1.3); };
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

// ---- on the ground

test('15. each shelter stands on one level: all of it on the raised pavement at full kerb height, or all of it on the bare ground', () => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of SHELTER_SITES) for (const [x, z] of feet(s)) {
    assert.equal(ix.onSidewalk(x, z) ? KERB_HEIGHT : 0, s.lift, s.id + ' stands across an edge at ' + x.toFixed(2) + ', ' + z.toFixed(2));
    if (s.lift > 0) assert.equal(kerbFactor(x, z), 1, s.id + ' stands on the ramp of a crossing');
  }
  assert.deepEqual(SHELTER_SITES.map((s) => s.lift), [0.13, 0.13, 0.13, 0.13, 0.13, 0]);
});

test('16. every foot meets the drawn ground: within 1 cm, inside the thickness of its plate, so nothing floats or sinks', () => {
  const p = new Vector3();
  assert.ok(MAX_FOOT_GAP_M <= PLATE_BELOW_M && MAX_FOOT_GAP_M <= PLATE_ABOVE_M && MAX_FOOT_GAP_M <= 0.01);
  for (const s of SHELTER_SITES) {
    const { matrix } = seat(world, s);
    for (const [u, v] of FEET) {
      p.set(u, 0, v).applyMatrix4(matrix);
      const gap = p.y - world.ground(p.x, p.z)!.y - (ix.onSidewalk(p.x, p.z) ? KERB_HEIGHT : 0);
      assert.ok(Math.abs(gap) <= MAX_FOOT_GAP_M, s.id + ' has a foot ' + (gap * 1000).toFixed(1) + ' mm off the ground');
    }
  }
});

test('17. posts stay upright on a slope, keep their height, and the roof leans less than 3 degrees', () => {
  const x = new Vector3(), y = new Vector3(), z = new Vector3();
  for (const s of SHELTER_SITES) {
    const { matrix } = seat(world, s);
    matrix.extractBasis(x, y, z);
    assert.deepEqual(y.toArray(), [0, 1, 0], s.id);
    assert.ok(Math.abs(matrix.determinant() - 1) < 1e-9, s.id + ' is mirrored or stretched');
    assert.ok(Math.abs(Math.hypot(x.x, x.z) - 1) < 1e-9 && Math.abs(Math.hypot(z.x, z.z) - 1) < 1e-9);
    assert.ok(Math.hypot(x.y, z.y) < Math.tan((3 * Math.PI) / 180), s.id + ' leans ' + Math.hypot(x.y, z.y).toFixed(3));
    assert.ok(Math.abs(Math.atan2(z.x, z.z) - s.yaw) < 1e-9, s.id + ' looks elsewhere');
  }
});

test('18. the shade and the light on the ground follow the pavement below each shelter', async () => {
  const { mod, sys } = await started(), g = sys.meshes.find((m) => m.name.endsWith('.glass'))!.geometry, at = g.getAttribute('position'), owner = g.getAttribute('aOwner'), flat = g.getAttribute('aGround'), p = new Vector3(), seen = new Set<number>();
  for (let i = 0; i < at.count; i++) {
    assert.equal(flat.getX(i), owner.getX(i) < 0 ? 0 : 1);
    assert.equal(owner.getX(i), owner.getX(i - (i % 3)), 'a triangle belongs to one shelter');
    if (owner.getX(i) < 0) continue;
    const { site, matrix } = sys.placements[owner.getX(i)]!;
    seen.add(site.index);
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    const over = p.y - world.ground(p.x, p.z)!.y - site.lift;
    assert.ok(Math.abs(over - SHEET_LIFT_M) < 1e-3, site.id + ' has its shade ' + over.toFixed(3) + ' m above the ground');
  }
  assert.equal(seen.size, 6);
  mod.dispose();
});

test('19. missing or broken ground gives finite matrices', () => {
  for (const y of [null, Number.NaN, Infinity]) {
    const bad = { ...world, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt', placeId: null }), terrainHeight: () => Number.NaN } as unknown as WorldQuery;
    for (const s of SHELTER_SITES) assert.ok(seat(bad, s).matrix.elements.every(Number.isFinite), s.id);
  }
  const flat = seat({ ...world, ground: () => ({ y: 12, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt', placeId: null }) } as unknown as WorldQuery, SHELTER_SITES[0]!);
  assert.ok(Math.abs(flat.y - 12.13) < 1e-9);
});

// ---- shape and signs

test('20. every corner is a number inside the announced outline, and nothing below 2.2 m reaches over the way in front', () => {
  for (const g of [buildFrame(), buildBench(), buildGlass(), buildSigns()]) {
    for (const [name, a] of Object.entries(g.attributes)) for (const q of a.array) if (!Number.isFinite(q)) assert.fail(g.name + '.' + name);
    const p = g.getAttribute('position'), flat = g.getAttribute('aGround');
    assert.equal(g.index, null, g.name);
    for (let i = 0; i < p.count; i++) {
      if (flat?.getX(i) === 1) continue;
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], where = g.name + ' at ' + [x, y, z].map((q) => q.toFixed(3)).join(', ');
      assert.ok(Math.abs(x) <= HALF_W_M + 1e-6 && z >= ROOF_BACK_M - 1e-6 && z <= ROOF_FRONT_M + 1e-6 && y >= -PLATE_BELOW_M - 1e-6 && y <= SHELTER_HEIGHT_M + 1e-6, where);
      if (y < HEADROOM_M) assert.ok(Math.abs(z) <= HALF_D_M + 1e-6, where + ' stands in the way');
      // Whoever sits down or stands up has nothing before the head.
      if (Math.abs(x) < 1.7 && z > -0.27 && y > 0.7) assert.ok(y >= HEADROOM_M, where + ' hangs at head height');
    }
    g.dispose();
  }
});

test('21. posts, legs and the panel end exactly on the feet that the ground was measured for', () => {
  const found = new Set<string>();
  for (const g of [buildFrame(), buildBench()]) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) + PLATE_BELOW_M) > 1e-6) continue;
      const k = FEET.findIndex(([x, z]) => Math.abs(p.getX(i) - x) <= 0.1001 && Math.abs(p.getZ(i) - z) <= 0.1001);
      assert.ok(k >= 0, 'a plate at ' + p.getX(i).toFixed(2) + ', ' + p.getZ(i).toFixed(2) + ' has no foot');
      found.add(String(k));
    }
  }
  assert.equal(found.size, FEET.length);
});

test('22. the parts of the 2048 x 1024 atlas lie inside it and never overlap, and the shader finds the part of each shelter', () => {
  assert.deepEqual([ATLAS_W, ATLAS_H], [2048, 1024]);
  const parts: Part[] = [BAND, MAP, POSTER, ...SHELTER_SITES.flatMap((s) => [headPart(s.index), panelPart(s.index), ledPart(s.index)])];
  for (const [i, [x, y, w, h]] of parts.entries()) {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_W && y + h <= ATLAS_H, 'part ' + i);
    for (const [a, b, c, d] of parts.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'part ' + i + ' overlaps');
  }
  // Every sign face reads from one part, right way round for whoever stands before it.
  const g = buildSigns(), uv = g.getAttribute('uv'), p = g.getAttribute('position'), n = g.getAttribute('normal'), pick = g.getAttribute('aPick');
  const kinds = [0, 0, 0, 0];
  for (let i = 0; i < p.count; i += 6) {
    const which = [pick.getX(i), pick.getY(i), pick.getZ(i)], sum = which[0]! + which[1]! + which[2]!;
    assert.ok(sum === 0 || sum === 1);
    kinds[sum === 0 ? 3 : which.indexOf(1)]!++;
    const right = n.getZ(i) * (p.getX(i + 1) - p.getX(i)) - n.getX(i) * (p.getZ(i + 1) - p.getZ(i));
    assert.ok(right > 0 && uv.getX(i + 1) > uv.getX(i) && uv.getY(i + 2) > uv.getY(i) && p.getY(i + 2) > p.getY(i), 'a mirrored sign');
    const { u0, u1, v0, v1 } = partUv(sum === 0 ? [BAND, MAP, POSTER].find((q) => Math.abs(partUv(q).u0 - uv.getX(i)) < 1e-6 && Math.abs(partUv(q).v0 - uv.getY(i)) < 1e-6)! : [headPart(0), panelPart(0), ledPart(0)][which.indexOf(1)]!);
    for (const [got, want] of [[uv.getX(i), u0], [uv.getX(i + 1), u1], [uv.getY(i), v0], [uv.getY(i + 2), v1]] as const) assert.ok(Math.abs(got - want) < 1e-6);
  }
  assert.deepEqual(kinds, [2, 2, 2, 4], 'headers, route panels, LED boards and shared pictures on both sides');
});

interface Painted { readonly texts: string[]; readonly fills: Set<string>; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it. */
function recordCanvas(): Painted {
  const texts: string[] = [], fills = new Set<string>(), sizes: string[] = [];
  const g = new Proxy({ fillText: (t: string) => { texts.push(t); } } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: (_o, k, v) => { if (k === 'fillStyle') fills.add(String(v)); return true; } });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, fills, sizes, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('23. the signs name every stop in Korean, wear the colours of Seoul, and are drawn again once when the fonts arrive', async () => {
  const canvas = recordCanvas();
  try {
    const { mod, sys } = await started();
    assert.deepEqual(canvas.sizes, ['2048x1024', '1024x512']);
    for (const s of SHELTER_SITES) assert.ok(canvas.texts.filter((t) => t === s.name).length >= 2, s.name + ' on the header and on the panel');
    for (const word of ['273', '144', '고대셔틀', '간선', '지선', '순환', '273 지선 정차', '144 간선 정차', '144 간선 · 고대셔틀 순환 정차', '안암 버스 노선 안내', '고려대학교']) assert.ok(canvas.texts.some((t) => t === word || (word.includes('·') && t.split(' 정차')[0]!.split(' · ').sort().join() === word.split(' 정차')[0]!.split(' · ').sort().join())), word);
    for (const colour of ['#0052A4', '#37B42D', '#8B0029']) assert.ok(canvas.fills.has(colour), colour);
    const once = canvas.texts.length;
    for (let i = 0; i < 50; i++) sys.updateFonts(() => false);
    assert.equal(canvas.texts.length, once);
    for (let i = 0; i < 100; i++) sys.updateFonts(() => true);
    assert.equal(canvas.texts.length, once * 2);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.equal(createShelterAtlas().painted, false, 'without a canvas plain colours stand in');
});

test('24. what a panel says is what the buses of campus_transit do', () => {
  assert.deepEqual(Object.fromEntries(SHELTER_SITES.map((s) => [s.id, linesAt(s).map((l) => LINE_SIGNS[l.id].number).sort()])), {
    main_gate: ['144', '고대셔틀'], korea_univ_station: ['273'], anam_station: ['273', '고대셔틀'], anam_ogeori: ['144'], anam_hospital: ['273'], medical_college: ['고대셔틀'],
  });
  for (const line of LINES) {
    assert.ok(sheltersOf(line).length > 0, line.label + ' can be boarded somewhere');
    assert.ok(line.label.includes(LINE_SIGNS[line.id].kind) || line.id === 'ku_shuttle', line.label + ' is called ' + LINE_SIGNS[line.id].kind);
    for (const s of sheltersOf(line)) {
      const next = nextStops(line, s), at = line.stops.findIndex((q) => s.stops.includes(q.id));
      assert.equal(next.length, line.stops.length - 1);
      assert.equal(next[0], shortName(line.stops[(at + 1) % line.stops.length]!.name), s.id);
    }
  }
});

// ---- the module

test('25. the module starts once, in one group at the origin that the detail warmup can take in', async () => {
  const h = harness(), mod = createModule(h.services) as AnamBusSheltersModule;
  assert.equal(mod.name, 'anam_bus_shelters');
  await mod.init(); await mod.init();
  const roots = h.scene.children.filter((c) => c.name === 'anam_bus_shelters');
  assert.equal(roots.length, 1);
  assert.equal(roots[0]!.name, MODULE_NAME);
  assert.deepEqual([...roots[0]!.position.toArray(), ...roots[0]!.scale.toArray()], [0, 0, 0, 1, 1, 1]);
  const warmup = new DetailWarmup(() => ({ ready: () => true, end() {} }) as never), seen = mod.system!.meshes.map((m) => m.visible);
  for (const hidden of [true, false, false]) { warmup.before(h.scene, { hidden }); warmup.after(); }
  assert.deepEqual(mod.system!.meshes.map((m) => m.visible), seen);
  mod.dispose();
});

test('26. budget: four instanced meshes at most, no light, no cast shadow, shadows received, no collider, no key, no prompt', async () => {
  const { h, mod, sys } = await started();
  let meshes = 0, triangles = 0;
  sys.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh && !Array.isArray(o.material), o.name);
    assert.deepEqual([o.castShadow, o.receiveShadow], [false, true], o.name);
    triangles += (o.geometry as BufferGeometry).getAttribute('position').count / 3;
  });
  assert.ok(meshes === 4 && meshes <= MAX_DRAW_CALLS && MAX_DRAW_CALLS === 4);
  assert.ok(triangles < 6000, triangles + ' triangles');
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.reset!(1);
  const s = sys.stats();
  assert.deepEqual([s.drawCalls, s.pointLightCount, s.colliderCount], [4, 0, 0]);
  assert.equal(mod.tick, undefined, 'nothing listens to E');
  assert.equal(h.hud.prompt, null);
  mod.dispose();
  assert.deepEqual(h.calls, []);
  const code = readdirSync(new URL('src/places/anam_bus_shelters/', ROOT)).map((f) => text('src/places/anam_bus_shelters/' + f)).join('\n');
  assert.doesNotMatch(code, /PointLight\(|SpotLight\(|\.physics\b|\.input\b|\.hud\b|assets\.load|fetch\(|Math\.random|Date\.now/);
});

test('27. a shelter is drawn within 120 m on the ground plane, at any height, by the instance that carries its signs', async () => {
  const { h, mod, sys } = await started(), m = new Matrix4();
  assert.equal(CULL_DISTANCE_M, 120);
  for (const s of SHELTER_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    assert.equal(sys.isShown(s), on, s.id + ' at ' + d);
    const want = SHELTER_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 120);
    assert.equal(sys.stats().visibleShelters, want.length);
    const which = sys.meshes.find((q) => q.name.endsWith('.signs'))!.geometry.getAttribute('aSite');
    for (const mesh of sys.meshes) {
      assert.deepEqual([mesh.count, mesh.visible], [want.length, want.length > 0]);
      want.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        assert.ok(m.elements.every((v, k) => Math.abs(v - sys.placements[q.index]!.matrix.elements[k]!) < 1e-4), q.id);
        assert.equal(which.getX(i), q.index);
        assert.ok(mesh.boundingBox!.containsPoint(new Vector3(q.x, sys.placements[q.index]!.y + 1, q.z)));
      });
    }
  }
  const before = sys.stats().visibleShelters;
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; mod.frame!.stream!(FRAME); assert.equal(sys.stats().visibleShelters, before, 'a broken camera keeps the last picture'); }
  h.camera.position.set(5000, 5, 5000); mod.frame!.stream!(FRAME);
  assert.equal(sys.stats().visibleDrawCalls, 0);
  mod.dispose();
});

test('28. panels, strip and bench light up through the emissive map after dark and are off by day', async () => {
  const { h, mod, sys } = await started(), mats = sys.meshes.map((m) => m.material as MeshStandardNodeMaterial), signs = mats.find((m) => m.name.endsWith('.signs'))!;
  assert.ok(signs.map && signs.emissiveMap && signs.map !== signs.emissiveMap);
  for (const m of mats) assert.ok(m.emissiveNode, m.name);
  const step = (night: number): number[] => { h.environment.night = night; mod.frame!.animate!(FRAME); return mats.map((m) => m.emissiveIntensity); };
  for (const day of [0, 0.2, LAMPS_ON_AT - 0.001, Number.NaN, -1]) assert.deepEqual(step(day), [0, 0, 0, 0], 'night ' + day);
  const dusk = step(LAMPS_ON_AT), night = step(1);
  dusk.forEach((d, i) => { assert.ok(d > 0 && night[i]! > d); });
  assert.equal(signs.emissiveIntensity, NIGHT_GLOW.signs);
  assert.equal(sys.stats().lamps, 1);
  assert.deepEqual(step(0), [0, 0, 0, 0], 'off again in the morning');
  assert.equal(lampStrength(LAMPS_FULL_AT), 1);
  for (let n = LAMPS_ON_AT; n < 1; n += 0.01) assert.ok(lampStrength(n + 0.01) >= lampStrength(n) && lampStrength(n) <= 1);
  mod.dispose();
});

test('29. a frame allocates nothing, standing still or walking in and out of reach', async () => {
  const { h, mod } = await started(), { stream, animate } = mod.frame!, s = SHELTER_SITES[0]!;
  const source = text('src/places/anam_bus_shelters/system.ts');
  for (const name of ['updateCulling', 'updateNight', '#show']) {
    const body = new RegExp('\\n  ' + name + '\\([^)]*\\): void \\{([\\s\\S]*?)\\n  \\}').exec(source)![1]!;
    assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|\[\s*\.\.\.|for \(const/, name);
  }
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) { h.camera.position.x = s.x + (i & 64 ? 200 : 0); stream!(FRAME); animate!(FRAME); } return process.memoryUsage().heapUsed - from; };
  run(50_000);
  // One small object per frame would come to more than 3 MB.
  const grown = Math.min(run(200_000), run(200_000), run(200_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
  mod.dispose();
});

test('30. dispose() frees every geometry, material and picture once, may be repeated, and the module can start again', async () => {
  const { h, mod, sys } = await started(), freed: string[] = [];
  const watch = (name: string, r: unknown): void => { (r as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => { freed.push(name); }); };
  for (const m of sys.meshes) { watch(m.name + ' geometry', m.geometry); watch(m.name + ' material', m.material); watch(m.name, m); }
  const signs = sys.meshes.find((m) => m.name.endsWith('.signs'))!.material as MeshStandardNodeMaterial;
  watch('map', signs.map); watch('glow', signs.emissiveMap);
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.equal(freed.length, 14);
  assert.equal(new Set(freed).size, 14);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().drawCalls === 0 && !sys.isShown(SHELTER_SITES[0]!));
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.reset!(1); sys.updateCulling(); sys.updateNight(); sys.updateFonts(() => true);
  await mod.init();
  assert.equal(mod.system!.stats().drawCalls, 4);
  mod.dispose();
  // Tests of other modules start the game without a camera or an environment.
  const bare = new BusShelterSystem({ scene: new Scene(), world });
  assert.equal(bare.stats().visibleShelters, 6);
  bare.updateCulling(); bare.updateNight(); bare.dispose();
});

test('31. the wiring adds one import and one entry between skylineCraft and campusTransit, and nothing else', () => {
  const line = "import { createModule as anamBusShelters } from '../places/anam_bus_shelters/module.ts';", lines = text('patches/w16_anam_bus_shelters_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('skylineCraft, campusTransit, roadCraft,', 'skylineCraft, anamBusShelters, campusTransit, roadCraft,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamBusShelters')) { assert.ok(modules.includes(line)); assert.match(modules, /skylineCraft, (?:anamAlleyCraft, )?(?:anamNightLanterns, )?anamBusShelters, campusTransit, roadCraft,/); } else assert.ok(modules.includes(minus[0]!), 'the patch no longer fits src/app/modules.ts');
});
