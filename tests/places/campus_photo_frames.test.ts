/**
 * GameModule 'campus_photo_frames': places on the real map, the seat on the slope, the look in its budget, light after dark, culling and clean-up.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, Texture } from 'three/webgpu';
import { allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { FLEET_SITES } from '../../src/places/anam_parked_fleet/index.ts';
import { PROP_SITES as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as mainGate } from '../../src/places/campus/generated/main_gate.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/index.ts';
import { BUSKING_SITES } from '../../src/places/campus_busking/sites.ts';
import { SHELTER_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { MONUMENT_418_SITE } from '../../src/places/campus_monuments/sites.ts';
import {
  ARCH, ATLAS_H, ATLAS_W, CAMERA_V_M, COURSE_M, CULL_DISTANCE_M, FRAME_COUNT, FRAME_H_M, FRAME_W_M, HALF_D_M, HALF_W_M, HEADLINE, HUG_M, LIGHTS_FULL_AT, LIGHTS_ON_AT, MAX_DRAW_CALLS, MAX_FOOT_GAP_M,
  MAX_RELIEF_M, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_MISSION_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MIN_PATH_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_STAIR_CLEARANCE_M,
  MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, OPEN_HALF_M, PHOTO_FRAME_SITES, ROW_PX, SHEET_M, SKIRT_M, THRESHOLD_M, archAt, createCampusPhotoFrames, createModule,
  createSignAtlas, groundShift, lightStrength, pointOf,
} from '../../src/places/campus_photo_frames/index.ts';
import type { CampusPhotoFramesModule, PhotoFrameSite } from '../../src/places/campus_photo_frames/index.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { PROP_SITES as SPORTS_PROPS } from '../../src/places/campus_sports_craft/sites.ts';
import { PROPS, PROP_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
interface Spot { readonly x: number; readonly z: number; readonly yaw: number }
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

// ---- geometry of the map, written out here so that the module does not check itself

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
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
const closeTo = (s: Spot, ring: Ring, m: number): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!);
  return s.x > Math.min(...xs) - m && s.x < Math.max(...xs) + m && s.z > Math.min(...zs) - m && s.z < Math.max(...zs) + m;
};
/** Points of the whole footprint, at most 0.16 m apart, edges included. */
function plan(s: Spot): P2[] {
  const nu = Math.ceil((2 * HALF_W_M) / 0.16), nv = Math.ceil((2 * HALF_D_M) / 0.16), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, HALF_W_M * ((2 * i) / nu - 1), HALF_D_M * ((2 * k) / nv - 1)));
  return out;
}
const local = (s: Spot, x: number, z: number): P2 => {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return [dx * cos - dz * sin, dx * sin + dz * cos];
};
/** Distance from a point to the footprint, 0 inside. */
function toBase(s: Spot, x: number, z: number): number {
  const [u, v] = local(s, x, z);
  return Math.hypot(Math.max(0, Math.abs(u) - HALF_W_M), Math.max(0, Math.abs(v) - HALF_D_M));
}
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps'));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
/** Lines of nav.bin on which people walk. */
const WALKS: readonly Way[] = (() => {
  const { nav } = world, out: Way[] = [], node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: 0 });
  return out;
})();
/** Least distance between the footprint and the edge of any of these ways. */
function wayDistance(s: Spot, ways: readonly Way[]): number {
  let least = Infinity;
  for (const w of ways) if (segmentDistance(s.x, s.z, w.a, w.b) < w.half + 16) for (const [x, z] of plan(s)) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half);
  return least;
}
const wallDistance = (s: Spot): number => {
  let least = Infinity;
  for (const b of file.buildings) if (closeTo(s, b.ring, 16)) for (const [x, z] of plan(s)) least = Math.min(least, ringDistance(x, z, b.ring));
  return least;
};
const relief = (s: Spot): number => { const y = plan(s).map(([x, z]) => world.ground(x, z)?.y ?? Number.NaN); return Math.max(...y) - Math.min(...y); };

/** Everything on the map that an arch at this spot would be in the way of. Empty for a good spot. */
function problems(s: Spot): string[] {
  const out: string[] = [], body = plan(s);
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null) || wallDistance(s) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (body.some(([x, z]) => beforeDoor(ix, x, z, 0.5))) out.push('before a door');
  if (wayDistance(s, DRIVE) < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (wayDistance(s, CROSSINGS) < MIN_CROSSING_CLEARANCE_M) out.push('at a crossing');
  if (wayDistance(s, STEPS) < MIN_STAIR_CLEARANCE_M || body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (body.some(([x, z]) => ix.open(x, z)) || file.holes.some((h) => closeTo(s, h.ring, 8) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (WET.some((a) => closeTo(s, a.ring, 8) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (wayDistance(s, FOOT) < MIN_PATH_CLEARANCE_M) out.push('on a footpath');
  if (wayDistance(s, WALKS) < MIN_WALK_LINE_CLEARANCE_M) out.push('on a walking line');
  if (!(relief(s) <= MAX_RELIEF_M)) out.push('on a slope');
  return out;
}

interface Named { readonly id: string; readonly at: P2 }
const named = (list: readonly { readonly id?: string; readonly title?: string; readonly at: readonly number[] }[]): Named[] => list.map((q) => ({ id: q.id ?? q.title ?? '', at: [q.at[0]!, q.at.at(-1)!] }));
const placed = (group: string, list: readonly { readonly id: string; readonly x: number; readonly z: number }[]): Named[] => list.map((q) => ({ id: group + '.' + q.id, at: [q.x, q.z] }));
/** Everything that answers E, and the middle of everything the neighbours have set up. */
const NEIGHBOURS: readonly Named[] = [
  ...named(allInteractionPoints()), ...named([...JOB_SPOTS, ...PRESS_SITES]), ...named(SPORT_SPOTS), ...named(TIGER_BADGES), ...named(STOPS), ...named(QUIZ_SPOTS), ...named(TIGER_SITES), ...placed('campus_sports_craft', SPORTS_PROPS), ...COURSES.map((q) => ({ id: q.id, at: q.start })),
  ...COURSES.flatMap((q) => q.checkpoints.map((p) => ({ id: p.name, at: p.at }))), ...named(allHabitatSpots().filter((q) => q.species === 'dog')),
  ...placed('stall', STALL_SITES), ...placed('campus_boards', BOARD_SITES), ...placed('campus_club_fair', BOOTH_SITES), ...placed('campus_history_walk', HISTORY_SITES), ...placed('campus_busking', BUSKING_SITES),
  ...placed('campus_viewpoints', VIEW_SITES), ...placed('campus_cat_shelters', SHELTER_SITES), ...placed('campus_bike_stations', BIKE_STATIONS), ...placed('campus_clocks', CLOCK_SITES),
  ...placed('anam_v4_props_b2', V4_PROPS), ...placed('ku_signature_props', PROP_SITES), ...placed('tripo_heroes', STANDS), ...placed('anam_parked_fleet', FLEET_SITES), ...placed('campus_monuments', [MONUMENT_418_SITE]),
  { id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }, { id: 'cheer spot', at: CHEER_SPOT },
];
/** The widest reach of a spot that answers E. */
const WIDEST_REACH_M = 3;
const nearest = (s: Spot): { readonly id: string; readonly d: number } =>
  NEIGHBOURS.reduce((best, q) => { const d = toBase(s, ...q.at); return d < best.d ? { id: q.id, d } : best; }, { id: '', d: Infinity });

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly touched: Set<string> }
/** touched: the ports that a module has asked for anything. */
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), touched = new Set<string>();
  camera.position.set(-70, 20, 20);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const quiet = new Proxy({}, { get: () => () => () => undefined });
  const rest: Record<string, unknown> = {
    physics: new Proxy({}, { get: () => () => 1 }), events: quiet, input: quiet, places: quiet, save: { read: () => ({ status: 'empty' }), write() {}, clear() {} },
    assets: { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} },
    entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5,
  };
  const services = new Proxy({ world, scene, camera, environment, ...rest }, { get(o, k: string) { if (k in rest) touched.add(k); return (o as Record<string, unknown>)[k]; } }) as unknown as Services;
  return { services, scene, camera, environment, touched };
}
async function shown(v = view()): Promise<{ v: View; mod: CampusPhotoFramesModule }> {
  const mod = createCampusPhotoFrames(v.services);
  await mod.init();
  return { v, mod };
}

// ---- places

test('1. campus_photo_frames is a module of its own, init() may run twice, and its group stands at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'campus_photo_frames');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.scale.toArray()], [[0, 0, 0], [1, 1, 1]]);
  mod.dispose();
});

test('2. four arches stand in the parts of the campus they are named after', () => {
  assert.deepEqual(PHOTO_FRAME_SITES.map((s) => [s.id, s.index, s.title]), [['central_plaza', 0, '중앙광장'], ['main_hall', 1, '본관'], ['minju_square', 2, '민주광장'], ['hana_square', 3, '하나스퀘어']]);
  const [plaza, hall, minju, hana] = PHOTO_FRAME_SITES as unknown as [PhotoFrameSite, PhotoFrameSite, PhotoFrameSite, PhotoFrameSite];
  const building = (id: string): Ring => file.buildings.find((b) => b.id === id)!.ring, area = (id: string): Ring => file.areas.find((a) => a.id === id)!.ring;
  assert.ok(ringDistance(plaza.x, plaza.z, file.holes.find((h) => h.id === 'central_plaza')!.ring) < 30, 'on the lawn at the upper end of 중앙광장');
  assert.equal(world.ground(plaza.x, plaza.z)!.surface, 'grass');
  assert.ok(ringDistance(hall.x, hall.z, building('183044140')) < 70 && ringDistance(hall.x, hall.z, area('1459350904')) === 0, 'on the lawn before 본관');
  assert.ok(ringDistance(minju.x, minju.z, area('448204961')) < 12, 'at 민주광장');
  assert.ok(ringDistance(hana.x, hana.z, area('352453975')) < 5, 'on Hana Square');
});

test('3. the landmark stands in the opening for a photographer in front of the arch, and nothing stands between the two', () => {
  for (const s of PHOTO_FRAME_SITES) {
    const [u, v] = local(s, s.view.x, s.view.z);
    assert.ok(v < -15, s.id + ': ' + s.view.name + ' lies behind the arch');
    // Where the line from the camera to the landmark crosses the opening.
    const across = (u * CAMERA_V_M) / (CAMERA_V_M - v);
    assert.ok(Math.abs(across) < OPEN_HALF_M * 0.8, s.id + ': ' + s.view.name + ' is ' + across.toFixed(2) + ' m beside the middle');
    const [cx, cz] = pointOf(s, 0, CAMERA_V_M), foot = world.ground(cx, cz)!;
    assert.ok(world.buildingAt(cx, cz) === null && !ix.open(cx, cz) && !['water', 'indoor'].includes(foot.surface), s.id);
    let last = foot.y;
    for (let k = 1; k <= 50; k++) {
      const y = world.ground(...pointOf(s, 0, CAMERA_V_M * (1 - k / 50)))!.y;
      assert.ok(Math.abs(y - last) < 0.15, s.id + ' has a step in front');
      last = y;
    }
    for (const key of new Set([-8, 0, 8].flatMap((a) => [-8, 0, 8].map((b) => chunkOf(s.x + a, s.z + b))))) {
      const { trees, props } = cityThings(ix, key);
      for (const t of [...trees, ...props]) { const [a, b] = local(s, t.x, t.z); assert.ok(!(Math.abs(a) < OPEN_HALF_M && b > -4 && b < CAMERA_V_M + 0.5), s.id + ': something stands in the picture'); }
    }
  }
  // Mutation: an arch turned by a quarter shows something else.
  const s = PHOTO_FRAME_SITES[2]!, [u, v] = local({ ...s, yaw: s.yaw + 0.5 }, s.view.x, s.view.z);
  assert.ok(Math.abs((u * CAMERA_V_M) / (CAMERA_V_M - v)) > OPEN_HALF_M);
});

test('4. walls, doors, carriageways, crossings, stairs, openings, water, footpaths and walking lines stay free', () => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000);
  for (const s of PHOTO_FRAME_SITES) {
    assert.deepEqual(problems(s), [], s.id);
    for (const [x, z] of plan(s)) {
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice', 'asphalt'].includes(g.surface), s.id + ' on ' + g?.surface);
    }
  }
});

test('5. mutation: the checks notice arches that were moved to a bad spot', () => {
  const at = (x: number, z: number, yaw = 0.4): string[] => problems({ x, z, yaw });
  const middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(at(-166, -140).includes('at a wall'));
  assert.ok(at(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(at(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(at(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(at(-60, -45).includes('at an opening'));
  assert.ok(at(-57, 80).includes('at water'));
  assert.ok(at(...middle(WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!)).includes('on a walking line'));
  assert.ok(at(-110, -90).includes('on a slope'));
  // Each arch on top of a neighbour of its own.
  for (const s of PHOTO_FRAME_SITES) { const q = nearest(s), n = NEIGHBOURS.find((k) => k.id === q.id)!; assert.ok(nearest({ ...s, x: n.at[0] + 3, z: n.at[1] }).d < MIN_NEIGHBOUR_CLEARANCE_M, s.id); }
});

test('6. trees, lamps, poles, benches, racks, boards, shrubs and beds of the city stay clear', () => {
  let seen = 0;
  const keep = (what: string, x: number, z: number): void => {
    for (const s of PHOTO_FRAME_SITES) {
      const d = toBase(s, x, z);
      if (d < 16) seen++;
      assert.ok(d >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + what);
    }
  };
  for (const key of new Set(PHOTO_FRAME_SITES.flatMap((s) => [-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) keep('a tree', t.x, t.z);
    for (const p of props) keep('a ' + p.kind, p.x, p.z);
    for (const p of furnitureOf(ix, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) keep('a ' + p.kind, ...pointOf(p, u * EXTENT[p.kind][0], v * EXTENT[p.kind][1]));
    for (const q of shrubsOf(ix, key)) keep('a shrub', q[0], q[2]);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) keep('a bed', b.f.x + b.f.rx * u + b.f.nx * (BED_GAP + BED_DEPTH), b.f.z + b.f.rz * u + b.f.nz * (BED_GAP + BED_DEPTH));
  }
  for (const p of campusLamps(ix)) keep('a campus lamp', p.x, p.z);
  for (const p of world.points) if (p.kind !== 'crossing') keep('a ' + p.kind, p.position.x, p.position.z);
  assert.ok(seen > 15, seen + ' things nearby');
});

/** Buildings of the landmark modules, as their builds describe them. Their models are files that this test does not have. */
interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ceilingY: number; ring: number[][] }[] }
test('7. no arch stands before a door, or on a floor that a landmark lays outdoors', async () => {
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
  let doors = 0, floors = 0;
  for (const l of found.values()) {
    const onMap = (x: number, z: number): P2 => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x, z);
    for (const a of l.anchors ?? []) if (a.kind === 'door') {
      const [x, z] = onMap(a.position[0]!, a.position[2]!);
      doors++;
      for (const s of PHOTO_FRAME_SITES) assert.ok(toBase(s, x, z) >= 5, s.id + ' stands before ' + l.id + '.' + a.id);
    }
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => onMap(x!, z!));
      floors++;
      // Rooms below the ground, such as the corridor under Hana Square, are in nobody's way.
      const under = (x: number, z: number): boolean => l.origin[1]! + f.ceilingY < world.terrainHeight(x, z) - 1;
      for (const s of PHOTO_FRAME_SITES) if (closeTo(s, ring, 5)) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring) && !under(x, z), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
  assert.ok(found.size >= 20 && doors >= 30 && floors > 100, found.size + ' landmarks, ' + doors + ' doors, ' + floors + ' floors');
});

/** The models of the campus bring paving, trees and walls of their own, which world.ground() knows nothing about. Their footprint covers all of it. */
const MODELS = [centralPlaza, mainGate, mainHall];
const inModel = (s: Spot): string[] => MODELS.filter((l) => {
  const [x0, x1, z0, z1] = l.footprint as unknown as [number, number, number, number], at = { x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw };
  return plan(s).some(([x, z]) => { const [u, v] = local(at, x, z); return Math.hypot(Math.max(0, x0 - u, u - x1), Math.max(0, z0 - v, v - z1)) < MIN_NEIGHBOUR_CLEARANCE_M; });
}).map((l) => l.id);

test('8. every arch stays 4 m clear of the ground that the models of 중앙광장, 정문 and 본관 cover', () => {
  for (const s of PHOTO_FRAME_SITES) assert.deepEqual(inModel(s), [], s.id);
  // Mutation: this lawn is empty on the map, but the model of the plaza lays a raised terrace with trees over it.
  assert.deepEqual([problems({ x: -48.5, z: 6, yaw: 0.765 }), inModel({ x: -48.5, z: 6, yaw: 0.765 })], [[], ['central_plaza']]);
});

/** Modules that need the files of their models, a page or a build by Vite. What they put on the map is checked in 4, 6, 7, 8, 10 and 11. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

test('9. nothing that any other module of the game draws near the ground comes within 4 m of a base', async () => {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), drew = new Set<string>();
  let met = 0;
  for (const name of names) {
    const v = view();
    // Culling must not hide anything from this test.
    v.camera.position.set(Number.NaN, 20, Number.NaN);
    v.environment.night = 1;
    let mod: GameModule;
    try {
      const { createModule: create } = await import(new URL('src/' + name + '/module.ts', ROOT).href) as { createModule: ModuleFactory };
      mod = create(v.services);
      await mod.init();
    } catch (e) {
      assert.ok(NOT_HERE.has(name), name + ' does not start: ' + String(e));
      continue;
    }
    v.scene.updateMatrixWorld(true);
    v.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!at) return;
      drew.add(name);
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((c, j) => c.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          const [a, b, c] = corners;
          const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          const close = PHOTO_FRAME_SITES.filter((s) => x0 < s.x + 12 && x1 > s.x - 12 && z0 < s.z + 12 && z1 > s.z - 12);
          if (close.length === 0) continue;
          met++;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
          for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
            const q = n - u - w, x = (a.x * u + b.x * w + c.x * q) / n, z = (a.z * u + b.z * w + c.z * q) / n, over = (a.y * u + b.y * w + c.y * q) / n - world.terrainHeight(x, z);
            // Garlands and halos of lamps hang above, paint and puddles lie on the ground.
            if (over > FRAME_H_M + 0.4 || over < 0.05) continue;
            for (const s of close) assert.ok(toBase(s, x, z) >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + toBase(s, x, z).toFixed(2) + ' m from ' + o.name + ' of ' + name);
          }
        }
      }
    });
    mod.dispose();
  }
  for (const name of ['campus_monuments', 'campus_clocks', 'campus_boards', 'campus_viewpoints', 'campus_club_fair', 'campus_history_walk', 'campus_busking', 'campus_cat_shelters', 'campus_bike_stations', 'anam_cafe_patios', 'campus_festival', 'campus_terraces', 'landmark_craft', 'water_craft']) assert.ok(drew.has('places/' + name), name + ' was asked');
  assert.ok(drew.size >= 30 && met > 20, drew.size + ' modules, ' + met + ' triangles near an arch');
});

test('10. every spot that answers E and every neighbour is more than 4 m from the base, and its reach ends before the arch', () => {
  assert.ok(MIN_NEIGHBOUR_CLEARANCE_M >= 4 && MIN_NEIGHBOUR_CLEARANCE_M > WIDEST_REACH_M);
  assert.ok(NEIGHBOURS.length > 150 && NEIGHBOURS.every((q) => q.at.every(Number.isFinite)), NEIGHBOURS.length + ' spots');
  for (const s of PHOTO_FRAME_SITES) {
    const q = nearest(s);
    assert.ok(q.d >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + q.d.toFixed(2) + ' m from ' + q.id);
    // Models from files, which test 9 does not see.
    for (const p of PROP_SITES) assert.ok(toBase(s, p.x, p.z) >= Math.hypot(PROPS[p.kind].width, PROPS[p.kind].depth) / 2 + MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' and ' + p.id);
    for (const r of buildTransitRoutes(world)) for (const p of r.points) assert.ok(toBase(s, p.x, p.z) >= 1.25 + 1, s.id + ' stands in the way of ' + r.spec.label);
    for (const p of allHabitatSpots()) assert.ok(toBase(s, ...p.at) >= 1.5, s.id + ' and ' + p.id);
    for (const o of PHOTO_FRAME_SITES) if (o !== s) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) > 25);
  }
});

test('11. missions and activities keep their places', () => {
  const spots: Named[] = [], num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) spots.push({ id, at: [q.x, q.z] });
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) spots.push({ id, at: [o[0] as number, o[o.length - 1] as number] });
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots.length > 2000, spots.length + ' points');
  for (const q of spots) for (const s of PHOTO_FRAME_SITES) { const d = toBase(s, ...q.at); assert.ok(d >= MIN_MISSION_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
});

/** The body as the vertex shader draws it at a site: corners near the ground follow the slope. */
function drawn(mod: CampusPhotoFramesModule, index: number): { readonly at: P2; readonly x: number; readonly y: number; readonly z: number; readonly raw: number }[] {
  const { site, y, corners } = mod.system!.placements[index]!, p = mod.system!.meshes[1]!.geometry.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => { const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)]; return { at: pointOf(site, a, c), x: a, y: y + b + groundShift(corners, a, b, c), z: c, raw: b }; });
}

test('12. the base sits on the ground: every corner within 2 cm, 15 cm of granite below, and no soil on the paving', async () => {
  assert.equal(SKIRT_M, 0.15);
  const { mod } = await shown(), { placements } = mod.system!;
  for (const { site, y, corners, matrix } of placements) {
    assert.deepEqual([matrix.elements[4], matrix.elements[5], matrix.elements[6]], [0, 1, 0], site.id + ' leans');
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const [x, z] = pointOf(site, u * HALF_W_M, v * HALF_D_M), gap = y + groundShift(corners, u * HALF_W_M, 0, v * HALF_D_M) - world.ground(x, z)!.y;
      assert.ok(Math.abs(gap) <= MAX_FOOT_GAP_M, site.id + ': corner ' + gap.toFixed(4));
    }
    let bottom = 0, paving = 0;
    for (const p of drawn(mod, site.index)) {
      const over = p.y - world.ground(...p.at)!.y;
      if (p.raw < -SKIRT_M + 1e-4) { bottom++; assert.ok(over < -0.1, site.id + ': air below the base, ' + over.toFixed(3)); }
      // Feet stand on the ground, so the paving may neither hide below it nor swallow them.
      if (Math.abs(p.x) < OPEN_HALF_M && Math.abs(p.raw - THRESHOLD_M) < 1e-4) { paving++; assert.ok(over > SHEET_M && over < 0.055, site.id + ': paving ' + over.toFixed(3)); }
    }
    assert.ok(bottom > 8 && paving > 4);
  }
  // Mutation: a level base without groundShift() would miss the ground by more than 2 cm at the slope of some site.
  assert.ok(placements.some(({ corners }) => Math.max(...corners.map(Math.abs)) > MAX_FOOT_GAP_M));
  assert.deepEqual([groundShift([1, 1, 1, 1], 0, COURSE_M, 0), groundShift([1, 1, 1, 1], 0, HUG_M, 0)], [1, 0], 'the upper step is level');
  mod.dispose();
});

// ---- look

test('13. budget: three draw calls, no light, no shadow casting, no collider, and no port besides scene, world, camera and environment', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 4 && meshes.length === 3);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh && o.receiveShadow, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
  });
  assert.equal(drawables, meshes.length);
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount], [3, 0]);
  assert.ok(stats.trianglesPerFrame < 8_000, stats.trianglesPerFrame + ' triangles');
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  assert.deepEqual([mod.tick, mod.frame!.ui, mod.reset], [undefined, undefined, undefined], 'no E and no HUD');
  mod.dispose();
  assert.deepEqual([...v.touched], [], 'neither physics nor input, HUD, events or save');
});

test('14. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrices of the instances take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
  }
  mod.dispose();
});

test('15. an arch 2.8 m wide and 2.45 m high, open from the ground up, all above its footprint', async () => {
  assert.deepEqual([FRAME_W_M, FRAME_H_M], [2.8, 2.45]);
  const { mod } = await shown(), { geometry } = mod.system!.meshes[1]!, at = geometry.getAttribute('position');
  let top = 0, wide = 0;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    for (const name of ['position', 'normal', 'color', 'aSurface', 'aLight']) { const a = geometry.getAttribute(name); for (let k = 0; k < a.itemSize; k++) assert.ok(Number.isFinite(a.getComponent(i, k)), name); }
    assert.ok(Math.abs(x) <= HALF_W_M + 1e-6 && Math.abs(z) <= HALF_D_M + 1e-6 && y >= -SKIRT_M - 1e-6, [x, y, z].join());
    // Nothing but the flat paving stands in the way of a person.
    if (y > THRESHOLD_M + 0.01) assert.ok(Math.abs(x) >= OPEN_HALF_M - 1e-6 || y >= archAt(x, 0.05) - 1e-6, 'in the opening: ' + [x, y, z].join());
    top = Math.max(top, y);
    if (y > 2.34 && y < 2.365 && Math.abs(z) > 0.1 && Math.abs(z) < 0.1205) wide = Math.max(wide, Math.abs(x));
  }
  assert.ok(Math.abs(top - FRAME_H_M) < 1e-6 && Math.abs(2 * wide - FRAME_W_M) < 1e-6, top + ' high, ' + 2 * wide + ' wide');
  assert.ok(archAt(0, 0.05) > 1.9 && archAt(0.7, 0.05) > 1.8, 'headroom');
  assert.ok(2 * ARCH.half > 2.3);
  mod.dispose();
});

test('16. the colours of the university: crimson #8B0029 and ivory #F6F1E7', () => {
  const craft = text('src/places/campus_photo_frames/craft.ts'), sign = text('src/places/campus_photo_frames/sign.ts');
  assert.ok(craft.includes('CRIMSON: Finish = { hex: 0x8b0029') && craft.includes('IVORY: Finish = { hex: 0xf6f1e7'));
  assert.ok(sign.includes("CRIMSON = '#8b0029'") && sign.includes("IVORY = '#f6f1e7'"));
});

interface Painted { readonly texts: string[]; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it. */
function recordCanvas(): Painted {
  const texts: string[] = [], sizes: string[] = [];
  const g = new Proxy({ fillText: (t: string) => { texts.push(t); } } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: () => true });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, sizes, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('17. one atlas carries all headers, and both sides of an arch show the row of its site', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, [ATLAS_W + 'x' + ATLAS_H]);
    assert.equal(HEADLINE, 'KOREA UNIVERSITY 1905');
    assert.deepEqual(canvas.texts, PHOTO_FRAME_SITES.flatMap((s) => [HEADLINE, s.title]));
    const { geometry } = mod.system!.meshes[2]!, uv = geometry.getAttribute('uv'), n = geometry.getAttribute('normal'), sides = new Set<number>();
    assert.equal(FRAME_COUNT * ROW_PX, ATLAS_H);
    for (let i = 0; i < uv.count; i++) { sides.add(Math.round(n.getZ(i))); assert.ok(uv.getX(i) > 0 && uv.getX(i) < 1 && uv.getY(i) < 1 && uv.getY(i) > 1 - ROW_PX / ATLAS_H); }
    assert.deepEqual([...sides].sort(), [-1, 1]);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.equal(createSignAtlas().painted, false, 'without a canvas a plain colour stands in');
});

test('18. above night 0.35 header and moulding shine without a light source, and damaged values stay dark', async () => {
  const { v, mod } = await shown(), lights = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().lights; };
  assert.equal(LIGHTS_ON_AT, 0.35);
  for (const dark of [0, 0.2, 0.35, -1, Number.NaN]) assert.equal(lights(dark), 0, String(dark));
  assert.ok(lights(0.351) > 0.25);
  let last = 0;
  for (let n = 0.36; n <= 1; n += 0.02) { assert.ok(lights(n) >= last); last = lights(n); }
  assert.deepEqual([lights(LIGHTS_FULL_AT), lights(1), lights(9)], [1, 1, 1]);
  assert.equal(lights(0), 0, 'dark again in the morning');
  assert.equal(lightStrength(1), 1);
  const [ground, body, signs] = mod.system!.meshes.map((m) => m.material as MeshStandardMaterial & { emissiveNode: unknown });
  assert.ok(ground!.emissiveNode && body!.emissiveNode && signs!.emissiveNode);
  const light = mod.system!.meshes[1]!.geometry.getAttribute('aLight');
  let glowing = 0, lit = 0;
  for (let i = 0; i < light.count; i++) { if (light.getX(i) > 0) glowing++; if (light.getY(i) > 0.05) lit++; }
  assert.ok(glowing > 300 && lit > 300 && glowing < light.count / 3, glowing + ' corners shine, ' + lit + ' are lit by them');
  mod.dispose();
});

test('19. arches beyond 120 m on the ground plane are left out, and the others keep their place and header', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const { v, mod } = await shown(), system = mod.system!, m = new Matrix4(), at = new Vector3();
  for (const s of PHOTO_FRAME_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const want = PHOTO_FRAME_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 120);
    assert.equal(want.includes(s), on);
    assert.deepEqual(system.visibleFrames.map((p) => p.site.id), want.map((q) => q.id));
    for (const mesh of system.meshes) {
      assert.deepEqual([mesh.count, mesh.visible], [want.length, want.length > 0]);
      want.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        at.setFromMatrixPosition(m);
        const { corners, y } = system.placements[q.index]!, own = mesh.geometry.getAttribute('aCorners');
        assert.ok(Math.hypot(at.x - q.x, at.z - q.z) < 1e-3, q.id);
        assert.equal(mesh.geometry.getAttribute('aSite').getX(i), q.index);
        corners.forEach((c, k) => assert.ok(Math.abs(own.getComponent(i, k) - c) < 1e-6));
        assert.ok(mesh.boundingBox!.containsPoint(at.set(q.x, y + 1, q.z)), q.id + ' is in the box');
      });
    }
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleTriangles === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleFrames, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('20. a frame allocates nothing, also while arches come and go and night falls', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) { v.camera.position.x = i % 1000 ? 90 : -80; v.environment.night = i % 1000 ? 1 : 0; } stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('21. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) { const q = m.material as MeshStandardMaterial; for (const t of [m, m.geometry, q, q.map]) if (t) things.add(t); }
  assert.equal(things.size, 3 * 3 + 1);
  let freed = 0;
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, things.size);
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); system.updateCulling(); system.updateNight();
  assert.ok(system.isDisposed && system.stats().visibleFrames === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

test('22. the headers are drawn once more when the font of the game has arrived, and nothing listens after dispose()', async () => {
  const canvas = recordCanvas(), faces: { status: string; family: string }[] = [], fonts = Object.assign(new EventTarget(), { [Symbol.iterator]: () => faces[Symbol.iterator]() });
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: { fonts }, configurable: true, writable: true });
  try {
    const { mod } = await shown(), once = canvas.texts.length;
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once, 'another font');
    faces.push({ status: 'loaded', family: 'Nanum Notice' });
    fonts.dispatchEvent(new Event('loadingdone'));
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once * 2);
    mod.dispose();
    faces.length = 0;
    const later = await shown(), drawnThen = canvas.texts.length;
    later.mod.dispose();
    faces.push({ status: 'loaded', family: 'Nanum Notice' });
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, drawnThen);
  } finally {
    if (had) Object.defineProperty(globalThis, 'document', had); else delete (globalThis as { document?: unknown }).document;
    canvas.restore();
  }
});

test('23. the wiring adds the module after campusHistoryWalk and warms its meshes together, and nothing else', () => {
  const lines = text('patches/w24_campus_photo_frames_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts', '+++ b/src/render/detail_warmup.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [4, 2]);
  const line = "import { createModule as campusPhotoFrames } from '../places/campus_photo_frames/module.ts';";
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('campusHistoryWalk, skylineCraft,', 'campusHistoryWalk, campusPhotoFrames, skylineCraft,'));
  assert.equal(plus[2], "  ['campus_photo_frames', always],");
  assert.equal(plus[3], minus[1]!.replace("'road_craft',", "'road_craft', 'campus_photo_frames',"));
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusPhotoFrames')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /campusHistoryWalk, campusPhotoFrames,/);
    assert.ok(isDeferredDetailRoot(Object.assign(new Scene(), { name: MODULE_NAME })));
  } else assert.ok(modules.includes(minus[0]!) && text('src/render/detail_warmup.ts').includes(minus[1]!), 'the patch no longer fits');
});
