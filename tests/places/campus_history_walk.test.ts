/**
 * GameModule 'campus_history_walk': places on the real map, the look in its budget, and reading with the real Game, player and keys.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, Texture } from 'three/webgpu';
import { allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { createCamera } from '../../src/app/camera.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createPlayer } from '../../src/app/player.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { campusRunningClubOf, COURSES, createCampusRunningClub, START_RADIUS_M } from '../../src/gameplay/campus_running_club/index.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions } from '../../src/gameplay/npc_interactions/module.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import { EAT_RADIUS_M, STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { FLEET_SITES } from '../../src/places/anam_parked_fleet/index.ts';
import { BOARD_SITES, CARD_CSS as BOARD_CSS, READ_RADIUS_M as BOARD_RADIUS_M } from '../../src/places/campus_boards/index.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/index.ts';
import { BOOTH_SITES, CARD_CSS as FAIR_CSS, VISIT_RADIUS_M } from '../../src/places/campus_club_fair/index.ts';
import {
  ALL_READ, ATLAS_H, ATLAS_W, BOARD, CARD_CSS, CLOSE_PROMPT, COMPLETE_REWARD_WON, COMPLETE_TITLE, COURSE_M, CULL_DISTANCE_M, EVERYONE, GLOW, HALF_D_M, HALF_W_M, HEADER_PART, HISTORY_SITES,
  HISTORY_STORIES, HUG_M, LEAVE_RADIUS_M, LED, LED_PART, MAX_DRAW_CALLS, MAX_FOOT_GAP_M, MAX_HEIGHT_GAP_M, MIN_HOLE_CLEARANCE_M, MIN_MEMORIAL_CLEARANCE_M, MIN_MISSION_CLEARANCE_M,
  MIN_NEIGHBOUR_CLEARANCE_M, MIN_PATH_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M,
  MODULE_NAME, NIGHT_GLOW, PANEL_HEIGHT_M, READ_KEY, READ_PROMPT, READ_RADIUS_M, SITE_COUNT, SKIRT_M, TILT_RAD, countRead, createCampusHistoryWalk, createHistoryAtlas, createModule, groundShift,
  lightStrength, nearestPanel, onBoard, panelPart, platePart, pointOf, readMask,
} from '../../src/places/campus_history_walk/index.ts';
import type { CampusHistoryWalkModule, HistorySite, Part } from '../../src/places/campus_history_walk/index.ts';
import { MONUMENT_418_SITE } from '../../src/places/campus_monuments/sites.ts';
import { CHEER_SPOT, CHEER_STAGE } from '../../src/places/campus_festival/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import * as signature from '../../src/places/ku_signature_props/sites.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const TICK = { tick: 1, dt: 1 / 60, timeS: 0 };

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
const closeTo = (s: P2Site, ring: readonly (readonly number[])[], m: number): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!);
  return s.x > Math.min(...xs) - m && s.x < Math.max(...xs) + m && s.z > Math.min(...zs) - m && s.z < Math.max(...zs) + m;
};
interface P2Site { readonly x: number; readonly z: number; readonly yaw: number }
/** Points of the whole footprint, at most 0.2 m apart, edges included. */
function plan(s: P2Site): P2[] {
  const nu = Math.ceil((2 * HALF_W_M) / 0.2), nv = Math.ceil((2 * HALF_D_M) / 0.2), out: P2[] = [], sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) {
    const u = HALF_W_M * ((2 * i) / nu - 1), v = HALF_D_M * ((2 * k) / nv - 1);
    out.push([s.x + u * cos + v * sin, s.z - u * sin + v * cos]);
  }
  return out;
}
/** Distance from a point to the footprint, 0 inside. */
function toPanel(s: P2Site, x: number, z: number): number {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - HALF_W_M), Math.max(0, Math.abs(dx * sin + dz * cos) - HALF_D_M));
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
function wayDistance(s: P2Site, ways: readonly Way[]): number {
  let least = Infinity;
  for (const w of ways) if (segmentDistance(s.x, s.z, w.a, w.b) < w.half + 16) for (const [x, z] of plan(s)) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half);
  return least;
}
const wallDistance = (s: P2Site): number => Math.min(Infinity, ...file.buildings.filter((b) => closeTo(s, b.ring, 40)).flatMap((b) => plan(s).map(([x, z]) => ringDistance(x, z, b.ring))));

/** Everything on the map that a panel at this spot would be in the way of. Empty for a good spot. */
function problems(s: P2Site): string[] {
  const out: string[] = [], body = plan(s);
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null) || wallDistance(s) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (body.some(([x, z]) => beforeDoor(ix, x, z, 0))) out.push('before a door');
  if (wayDistance(s, DRIVE) < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (wayDistance(s, CROSSINGS) < 3 || world.points.some((p) => p.kind === 'crossing' && toPanel(s, p.position.x, p.position.z) < 5)) out.push('at a crossing');
  if (wayDistance(s, STEPS) < MIN_STAIR_CLEARANCE_M || body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (file.holes.some((h) => closeTo(s, h.ring, 8) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (WET.some((a) => closeTo(s, a.ring, 8) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (wayDistance(s, FOOT) < MIN_PATH_CLEARANCE_M) out.push('on a footpath or its stone border');
  if (wayDistance(s, WALKS) < MIN_WALK_LINE_CLEARANCE_M) out.push('on a walking line');
  return out;
}

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly physicsCalls: string[] }
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), physicsCalls: string[] = [];
  camera.position.set(-80, 20, 0);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, places: quiet, entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls };
}
async function shown(v = view()): Promise<{ v: View; mod: CampusHistoryWalkModule }> {
  const mod = createCampusHistoryWalk(v.services, { headless: true });
  await mod.init();
  return { v, mod };
}

// ---- places

test('1. campus_history_walk is a module of its own, init() may run twice, and its group stands still at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'campus_history_walk');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === 'campus_history_walk');
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.type, roots[0]!.matrixAutoUpdate, roots[0]!.position.toArray(), roots[0]!.scale.toArray()], ['Group', false, [0, 0, 0], [1, 1, 1]]);
  assert.deepEqual(roots[0]!.matrix.elements, new Matrix4().elements);
  mod.dispose();
});

test('2. six panels from 1905 to today, in order, each with its own heading, text and source', () => {
  assert.deepEqual(HISTORY_SITES.map((s) => [s.id, s.index, s.year]), [
    ['boseong_1905', 0, '1905'], ['main_hall_1934', 1, '1934'], ['university_1946', 2, '1946'], ['april18_1960', 3, '1960'], ['goyeonjeon_1965', 4, '1965'], ['science_med_campus', 5, '2006~'],
  ]);
  assert.deepEqual(HISTORY_STORIES.map((t) => t.id), HISTORY_SITES.map((s) => s.id));
  assert.deepEqual(HISTORY_STORIES.map((t) => t.title), ['보성전문학교 개교', '석조 본관 준공', '고려대학교 승격', '4·18 고려대 의거', '정기 고연전, 5개 종목 체제로 재개', '하나스퀘어와 안암병원 메디컴플렉스']);
  for (const t of HISTORY_STORIES) {
    assert.ok(t.body.length === 3 && t.body.join('').length >= 70 && t.source && t.panel.length >= 4 && t.panel.length <= 5, t.id);
    assert.equal(t.head.join(' '), t.title, t.id + ': panel and card have the same heading');
  }
});

test('3. the facts that were checked against their sources stay as they are, and what no source confirmed stays out', () => {
  const said = HISTORY_STORIES.map((t) => [...t.panel, ...t.body].join(' '));
  const facts: readonly (readonly string[])[] = [
    ['1905년 5월 5일', '이용익', '교육구국'], ['박동진', '1933년 9월', '1934년 9월', '1981년 9월 25일', '사적 제285호'], ['1946년 8월', '현상윤', '정법대학, 경상대학, 문과대학'],
    ['1960년 4월 18일', '3,000여 명', '인촌 동상', '국회의사당', '종로4가 천일백화점', '4·19혁명'], ['1925년 정구', '1956년', '1961년부터 1964년까지', '1965년', '야구, 농구, 빙구, 럭비, 축구'],
    ['2006년 8월 28일', '하나스퀘어', '2017년 7월', '2023년 7월', '지하 5층, 지상 12층', '2023년 9월 6일'],
  ];
  facts.forEach((list, i) => { for (const f of list) assert.ok(said[i]!.includes(f), HISTORY_SITES[i]!.id + ' no longer says ' + f); });
  const all = HISTORY_STORIES.flatMap((t) => [t.title, ...t.panel, ...t.body]).join(' ');
  for (const w of ['8월 15일', '학원 사찰', '드높이자', '구국대장정', 'SK미래관', '㎡', '정기 고연전 개막']) assert.ok(!all.includes(w), w);
});

test('4. each panel stands at the place it tells of, and no two within 40 m', () => {
  const ring = (id: string): readonly (readonly number[])[] => file.buildings.find((b) => b.id === id)!.ring, plaza = file.holes.find((h) => h.id === 'central_plaza')!.ring;
  const lawn = file.areas.find((a) => a.id === '448204961')!.ring, hana = file.areas.find((a) => a.name === 'Hana Square 광장')!.ring;
  const near: readonly (readonly [ring: readonly (readonly number[])[], most: number])[] = [[plaza, 30], [ring('183044140'), 50], [ring('469055517'), 45], [lawn, 30], [plaza, 55], [hana, 1]];
  HISTORY_SITES.forEach((s, i) => { const [r, most] = near[i]!, d = ringDistance(s.x, s.z, r); assert.ok(d <= most, s.id + ' is ' + d.toFixed(0) + ' m away'); });
  assert.ok(Math.hypot(HISTORY_SITES[0]!.x, HISTORY_SITES[0]!.z) < 50, '1905 is close to the main gate');
  for (const a of HISTORY_SITES) for (const b of HISTORY_SITES) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 40, a.id + ' and ' + b.id);
});

test('5. every footprint keeps 1.8 m from every outer wall', () => {
  let least = Infinity;
  for (const s of HISTORY_SITES) {
    for (const [x, z] of plan(s)) assert.equal(world.buildingAt(x, z), null, s.id);
    const d = wallDistance(s);
    least = Math.min(least, d);
    assert.ok(d >= MIN_WALL_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from a wall');
  }
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && least < 20, 'the check must have met walls');
});

/** Buildings of the landmark modules, as their builds describe them. */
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
const onMap = (l: Landmark, x: number, z: number): P2 => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x, z);

test('6. no panel stands before a door, or above any floor of a landmark', async () => {
  let doors = 0, floors = 0;
  for (const s of HISTORY_SITES) for (const [x, z] of plan(s)) assert.equal(beforeDoor(ix, x, z, 0), false, s.id);
  for (const l of await landmarks()) {
    for (const a of l.anchors ?? []) if (a.kind === 'door') {
      const [x, z] = onMap(l, a.position[0]!, a.position[2]!);
      doors++;
      for (const s of HISTORY_SITES) assert.ok(toPanel(s, x, z) >= 6, s.id + ' stands before ' + l.id + '.' + a.id);
    }
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => onMap(l, x!, z!));
      floors++;
      for (const s of HISTORY_SITES) if (closeTo(s, ring, 5)) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
  assert.ok(doors >= 30 && floors > 100, doors + ' doors, ' + floors + ' floors');
});

test('7. carriageways, crossings, stairs, openings, water, footpaths and walking lines stay free', () => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000);
  for (const s of HISTORY_SITES) {
    assert.deepEqual(problems(s), [], s.id);
    for (const [x, z] of plan(s)) {
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice', 'asphalt'].includes(g.surface), s.id + ' on ' + g?.surface);
      assert.equal(ix.open(x, z), false, s.id);
    }
  }
});

test('8. the checks notice a bad spot', () => {
  const at = (x: number, z: number, yaw = 0): string[] => problems({ x, z, yaw });
  const middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(at(-166, -140).includes('at a wall'));
  assert.ok(at(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(at(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(at(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(at(-60, -45).includes('at an opening'));
  assert.ok(at(HISTORY_SITES[0]!.x + 3, HISTORY_SITES[0]!.z).length + at(HISTORY_SITES[0]!.x - 3, HISTORY_SITES[0]!.z).length > 0, 'a few metres decide');
  assert.ok(at(-57, 80).includes('at water'));
  const long = WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!;
  assert.ok(at(...middle(long)).includes('on a walking line'));
});

test('9. readers stand on open level ground in front of every panel, and a way passes close by', () => {
  for (const s of HISTORY_SITES) {
    const near = Math.min(...FOOT.map((w) => segmentDistance(s.x, s.z, w.a, w.b) - w.half));
    // The lawn in front of 본관 is wide, and its panel stands in the middle of it.
    assert.ok(near < (s.id === 'main_hall_1934' ? 9.5 : READ_RADIUS_M), s.id + ': way ' + near.toFixed(1) + ' m away');
    for (const u of [-1, 0, 1]) for (const v of [1, 1.8, 2.6]) {
      const [x, z] = pointOf(s, u, v), g = world.ground(x, z)!;
      assert.equal(world.buildingAt(x, z), null, s.id);
      assert.ok(Math.abs(g.y - world.ground(s.x, s.z)!.y) < 0.45 && !['water', 'stairs', 'indoor'].includes(g.surface), s.id + ' has a step in front');
    }
  }
});

test('10. trees, lamps, poles, benches, racks, boards, shrubs and beds of the city keep 1.6 m', () => {
  const seen = { tree: 0, prop: 0, furniture: 0, lamp: 0, green: 0 };
  const keep = (kind: keyof typeof seen, what: string, x: number, z: number): void => {
    for (const s of HISTORY_SITES) {
      const d = toPanel(s, x, z);
      if (d < 14) seen[kind]++;
      assert.ok(d >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + what);
    }
  };
  for (const key of new Set(HISTORY_SITES.flatMap((s) => [-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) keep('tree', 'a tree', t.x, t.z);
    for (const p of props) keep('prop', 'a ' + p.kind, p.x, p.z);
    for (const p of furnitureOf(ix, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) keep('furniture', 'a ' + p.kind, ...pointOf(p, u * EXTENT[p.kind][0], v * EXTENT[p.kind][1]));
    for (const q of shrubsOf(ix, key)) keep('green', 'a shrub', q[0], q[2]);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) keep('green', 'a bed', b.f.x + b.f.rx * u + b.f.nx * (BED_GAP + BED_DEPTH), b.f.z + b.f.rz * u + b.f.nz * (BED_GAP + BED_DEPTH));
  }
  for (const p of campusLamps(ix)) keep('lamp', 'a campus lamp', p.x, p.z);
  for (const p of world.points) if (p.kind !== 'crossing') keep('lamp', 'a ' + p.kind, p.position.x, p.position.z);
  assert.ok(seen.tree > 5 && seen.furniture > 20 && seen.lamp > 3, JSON.stringify(seen));
});

/** Every module that draws near the ground without a file, those merged last included. */
const NEIGHBOURS = [
  'places/campus_club_fair', 'places/campus_bike_stations', 'places/anam_cafe_patios', 'places/campus_festival', 'places/campus_terraces', 'places/campus_boards', 'places/campus_monuments',
  'places/campus_flora', 'places/campus_clocks', 'places/campus_viewpoints', 'places/campus_transit', 'places/campus_living_fx', 'places/anam_food_stalls', 'places/anam_alley_craft', 'places/anam_bus_shelters', 'places/anam_subway_craft',
  'places/landmark_craft', 'places/science_beophu_craft', 'places/water_craft', 'places/road_craft', 'places/anam_signage_craft', 'places/campus_arch_detail', 'places/night_campus',
  'gameplay/world_interactions', 'gameplay/anam_speed_traps', 'gameplay/campus_shuttle_travel', 'gameplay/campus_quiz', 'gameplay/campus_running_club', 'gameplay/campus_sports', 'gameplay/tiger_badges', 'actors/campus_animals',
] as const;

test('11. nothing that 31 neighbouring modules draw comes closer than 3.5 m', async () => {
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4();
  let met = 0;
  assert.equal(NEIGHBOURS.length, 31);
  for (const name of NEIGHBOURS) {
    const { createModule: create } = await import(new URL('src/' + name + '/module.ts', ROOT).href) as { createModule: ModuleFactory };
    const v = view();
    // Culling must not hide anything from this test.
    v.camera.position.set(Number.NaN, 20, Number.NaN);
    const mod: GameModule = create(v.services);
    await mod.init();
    v.scene.updateMatrixWorld(true);
    let triangles = 0;
    v.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((c, j) => c.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          const close = HISTORY_SITES.filter((s) => x0 < s.x + 8 && x1 > s.x - 8 && z0 < s.z + 8 && z1 > s.z - 8);
          if (close.length === 0) continue;
          met++;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
          for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
            const q = n - u - w, x = (a.x * u + b.x * w + c.x * q) / n, z = (a.z * u + b.z * w + c.z * q) / n, over = (a.y * u + b.y * w + c.y * q) / n - world.terrainHeight(x, z);
            // Garlands hang above the panels, paint and puddles lie on the ground.
            if (over > PANEL_HEIGHT_M + 0.4 || over < 0.05) continue;
            for (const s of close) assert.ok(toPanel(s, x, z) >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + toPanel(s, x, z).toFixed(2) + ' m from ' + o.name + ' of ' + name);
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
  assert.ok(met > 0, 'the check must have met something');
});

test('12. 4.18 기념탑, the booths of the fair and the boards keep 6 m, and so do bikes, parked cars, statues, the cheering podium and the bus lines', () => {
  assert.ok(MIN_MEMORIAL_CLEARANCE_M === 6 && BOOTH_SITES.length === 6 && BIKE_STATIONS.length === 6);
  for (const s of HISTORY_SITES) {
    const m = MONUMENT_418_SITE;
    assert.ok(toPanel(s, m.x, m.z) - Math.hypot(m.halfW, m.halfD) >= MIN_MEMORIAL_CLEARANCE_M, s.id + ' and 4.18 기념탑');
    for (const q of [...BOARD_SITES, ...BIKE_STATIONS, ...FLEET_SITES, ...STANDS]) assert.ok(toPanel(s, q.x, q.z) >= MIN_MEMORIAL_CLEARANCE_M, s.id + ' and ' + q.id);
    // Half the diagonal of a tent is 2.4 m.
    for (const q of BOOTH_SITES) assert.ok(toPanel(s, q.x, q.z) >= MIN_MEMORIAL_CLEARANCE_M + 2.4, s.id + ' and the booth ' + q.id);
    assert.ok(toPanel(s, CHEER_STAGE.x, CHEER_STAGE.z) >= 10, s.id + ' stands in front of the podium');
    for (const r of buildTransitRoutes(world)) for (const p of r.points) assert.ok(toPanel(s, p.x, p.z) >= 1.25 + 1, s.id + ' stands in the way of ' + r.spec.label);
  }
});

test('13. the guard booths, food trucks, postboxes and guide kiosks of ku_signature_props keep 3.5 m, and the guests of a truck keep their ground', () => {
  assert.equal(signature.PROP_SITES.length, 14);
  for (const q of signature.PROP_SITES) {
    // Their models are files, so the sizes that the module has measured stand in for them.
    const { width, depth, front, openM } = signature.PROPS[q.kind], [fx, fz] = signature.frontOf(q), half = (front === '-x' ? width : depth) / 2;
    for (const s of HISTORY_SITES) {
      for (let u = -1; u <= 1; u += 0.1) for (let v = -1; v <= 1; v += 0.1) {
        const [x, z] = signature.pointOf(q, (u * width) / 2, (v * depth) / 2);
        assert.ok(toPanel(s, x, z) >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + toPanel(s, x, z).toFixed(2) + ' m from ' + q.id);
      }
      for (let o = 0; o <= half + openM; o += 0.2) assert.ok(toPanel(s, q.x + fx * o, q.z + fz * o) >= 1.6, s.id + ' stands in front of ' + q.id);
    }
  }
});

interface Named { readonly id: string; readonly at: P2 }
const E_SPOTS: readonly Named[] = [
  ...allInteractionPoints().map((q) => ({ id: q.id, at: q.at })), ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, at: q.at })), ...SPORT_SPOTS.map((q) => ({ id: q.title, at: q.at })),
  ...TIGER_BADGES.map((q) => ({ id: q.id, at: q.at })), ...ANAM_12_LANDMARKS.map((q) => ({ id: q.id, at: q.at })), ...allHabitatSpots().map((q) => ({ id: q.id, at: q.at })),
  ...[...STALL_SITES, ...BOOTH_SITES, ...BOARD_SITES].map((q) => ({ id: q.id, at: [q.x, q.z] as const })),
  { id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }, { id: 'cheer spot', at: CHEER_SPOT }, ...Object.entries(LANDMARKS).map(([id, q]) => ({ id, at: [q.x, q.z] as const })),
];

test('14. every spot that answers E keeps 3.5 m from every panel, and no other spot shares its reach', async () => {
  assert.ok(E_SPOTS.length > 95, E_SPOTS.length + ' spots');
  for (const q of E_SPOTS) for (const s of HISTORY_SITES) { const d = toPanel(s, ...q.at); assert.ok(d >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
  for (const s of HISTORY_SITES) {
    for (const [list, reach] of [[BOARD_SITES, BOARD_RADIUS_M], [STALL_SITES, EAT_RADIUS_M], [BOOTH_SITES, VISIT_RADIUS_M]] as const) for (const q of list) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) > READ_RADIUS_M + reach, s.id + ' and ' + q.id);
  }
  for (const c of COURSES) for (const s of HISTORY_SITES) {
    assert.ok(Math.hypot(c.start[0] - s.x, c.start[1] - s.z) > READ_RADIUS_M + START_RADIUS_M, s.id + ' shares the reach of the start of ' + c.id);
    for (const q of [c.start, ...c.checkpoints.map((k) => k.at)]) assert.ok(toPanel(s, ...q) >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' stands on the course ' + c.id);
  }
  // Whatever any module lists with a place, whether it answers E or not.
  let listed = 0;
  for (const area of ['places', 'gameplay']) for (const name of readdirSync(new URL('src/' + area + '/', ROOT))) for (const f of ['sites.ts', 'catalog.ts']) {
    const url = new URL('src/' + area + '/' + name + '/' + f, ROOT);
    if (name === MODULE_NAME || !existsSync(url)) continue;
    for (const list of Object.values(await import(url.href) as object)) if (Array.isArray(list)) for (const q of list as { id?: unknown; x?: unknown; z?: unknown; at?: unknown }[]) {
      const at = Array.isArray(q?.at) ? q.at as unknown[] : [q?.x, q?.z], x = at[0], z = at[at.length - 1];
      if (typeof x !== 'number' || typeof z !== 'number') continue;
      listed++;
      for (const s of HISTORY_SITES) assert.ok(toPanel(s, x, z) >= MIN_NEIGHBOUR_CLEARANCE_M && Math.hypot(x - s.x, z - s.z) > READ_RADIUS_M + 3, s.id + ' is ' + toPanel(s, x, z).toFixed(1) + ' m from ' + String(q.id) + ' of ' + name);
    }
  }
  assert.ok(listed > 500, listed + ' places');
});

test('15. every coordinate in the missions, activities and all 33 street events keeps 3 m', () => {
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
  assert.ok(MIN_MISSION_CLEARANCE_M === 3 && spots.length > 2000, spots.length + ' points');
  for (const q of spots) for (const s of HISTORY_SITES) { const d = toPanel(s, ...q.at); assert.ok(d >= MIN_MISSION_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
  const { events } = JSON.parse(text('public/content/events/world_events.json')) as { events: { id: string; spots: Record<string, { x: number; z: number }> }[] };
  assert.equal(events.length, 33);
  for (const e of events) for (const [k, p] of Object.entries(e.spots)) for (const s of HISTORY_SITES) assert.ok(toPanel(s, p.x, p.z) >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + toPanel(s, p.x, p.z).toFixed(2) + ' m from ' + e.id + '.' + k);
});

test('16. every plinth sits on the ground: its lowest course follows the slope within 2 cm, without air below it, and the panel stands level', async () => {
  const { mod } = await shown();
  assert.ok(MAX_FOOT_GAP_M <= 0.02);
  for (const { site, y, corners, matrix } of mod.system!.placements) {
    for (let i = -20; i <= 20; i++) for (let k = -20; k <= 20; k++) {
      const u = (i / 20) * HALF_W_M, v = (k / 20) * HALF_D_M, [x, z] = pointOf(site, u, v), gap = y + groundShift(corners, u, 0, v) - world.ground(x, z)!.y;
      assert.ok(Math.abs(gap) <= MAX_FOOT_GAP_M, site.id + ' is ' + gap.toFixed(3) + ' m off the ground');
      assert.ok(gap - SKIRT_M < -0.1, site.id + ': air below the plinth');
      // The tufts of the city are 8 to 13 cm tall, so the second course shows above them.
      assert.ok(gap + 0.32 > 0.2, site.id + ' sinks into the lawn');
    }
    const e = matrix.elements;
    assert.deepEqual([e[4], e[5], e[6]], [0, 1, 0], site.id + ' leans');
    assert.ok(Math.max(...corners) - Math.min(...corners) < 0.16, site.id + ' stands on a slope');
  }
  mod.dispose();
});

/** Height of the drawn ground of the city at a point, from the triangles of its ground mesh. */
function drawnGround(x: number, z: number, list: readonly (readonly Vector3[])[]): number {
  let y = Number.NaN;
  for (const [a, b, c] of list as readonly (readonly [Vector3, Vector3, Vector3])[]) {
    const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(det) < 1e-9) continue;
    const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det, v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const h = u * a.y + v * b.y + (1 - u - v) * c.y;
    if (!(y >= h)) y = h;
  }
  return y;
}

test('17. the ground that the city draws lies at the same height, 하나스퀘어 included', async () => {
  const { mod } = await shown();
  for (const { site, y, corners } of mod.system!.placements) {
    const list: Vector3[][] = [];
    for (const key of new Set([-2, 2].flatMap((a) => [-2, 2].map((b) => chunkOf(site.x + a, site.z + b))))) {
      const [cx, cz] = key.split('_').map(Number) as [number, number], b = new Builder(chunkOrigin(ix, cx, cz), true);
      buildGround(ix, cx, cz, b, NEAR, { vertices: [], indices: [] });
      const geo = b.finish();
      for (const p of geo.parts) for (let k = 0; k < p.index.length; k += 3) {
        const t = [0, 1, 2].map((j) => new Vector3().fromArray(p.position, p.index[k + j]! * 3).add(new Vector3(...geo.origin)));
        if (Math.min(...t.map((q) => q.x)) < site.x + 2 && Math.max(...t.map((q) => q.x)) > site.x - 2 && Math.min(...t.map((q) => q.z)) < site.z + 2 && Math.max(...t.map((q) => q.z)) > site.z - 2) list.push(t);
      }
    }
    for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) {
      const [x, z] = pointOf(site, u * HALF_W_M, v * HALF_D_M), gap = y + groundShift(corners, u * HALF_W_M, 0, v * HALF_D_M) - drawnGround(x, z, list);
      assert.ok(Math.abs(gap) <= MAX_FOOT_GAP_M, site.id + ' is ' + gap.toFixed(3) + ' m off the drawn ground');
    }
  }
  mod.dispose();
});

test('18. only the lowest course follows the ground: slab, supports and board stay level', () => {
  const corners = [0.1, -0.05, 0.2, -0.15] as const;
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([u, v], i) => { assert.ok(Math.abs(groundShift(corners, u! * HALF_W_M, 0, v! * HALF_D_M) - corners[i]!) < 1e-12); });
  assert.equal(groundShift(corners, -HALF_W_M, -SKIRT_M, -HALF_D_M), 0.1, 'the skirt moves with the course');
  assert.equal(groundShift(corners, -HALF_W_M, COURSE_M, -HALF_D_M), 0.1, 'and so does its top');
  assert.ok(Math.abs(groundShift(corners, -HALF_W_M, (HUG_M + COURSE_M) / 2, -HALF_D_M) - 0.05) < 1e-12);
  for (const y of [HUG_M, 0.32, 1, PANEL_HEIGHT_M]) assert.equal(Math.abs(groundShift(corners, 1, y, 0.5)), 0);
});

// ---- look

test('19. budget: three instanced meshes, no point light, no shadow casting, no collider, no file', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 3 && meshes.length <= MAX_DRAW_CALLS);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.deepEqual([o.castShadow, o.receiveShadow, o.matrixAutoUpdate], [false, true, false], o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
  });
  assert.equal(drawables, meshes.length);
  assert.deepEqual([mod.system!.stats().drawCalls, mod.system!.stats().pointLightCount], [meshes.length, 0]);
  for (let i = 0; i < 5; i++) { mod.tick!.script!(TICK); mod.tick!.resolve!(TICK); mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  const triangles = meshes.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position!.count) / 3, 0);
  assert.ok(triangles < 6000, triangles + ' triangles');
  mod.dispose();
  assert.deepEqual(v.physicsCalls, []);
  for (const f of readdirSync(new URL('src/places/campus_history_walk/', ROOT))) {
    const code = text('src/places/campus_history_walk/' + f);
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|assets\.load|fetch\(|PointLight\(|Math\.random|Date\.now/.test(code), f);
    assert.ok(code.split('\n').length <= 351, f + ' is too long');
  }
});

test('20. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrices of the instances may take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
  }
  mod.dispose();
});

test('21. plinth, frame and prints stay within the footprint, the board leans back by 18 to 25 degrees, and every panel has prints of its own', async () => {
  const { mod } = await shown(), [, body, sheets] = mod.system!.meshes;
  let top = 0, low = 0;
  for (const m of [body!, sheets!]) {
    const at = m.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      assert.ok(Number.isFinite(at.getX(i) + at.getY(i) + at.getZ(i)) && Math.abs(at.getX(i)) <= HALF_W_M + 1e-6 && Math.abs(at.getZ(i)) <= HALF_D_M + 1e-6, m.name + ' reaches out to ' + at.getX(i).toFixed(2) + ', ' + at.getZ(i).toFixed(2));
      top = Math.max(top, at.getY(i));
      low = Math.min(low, at.getY(i));
    }
  }
  assert.ok(top <= PANEL_HEIGHT_M && top > 1.7 && Math.abs(low + SKIRT_M) < 1e-6, low.toFixed(3) + ' to ' + top.toFixed(3));
  const lean = (TILT_RAD * 180) / Math.PI;
  assert.ok(lean >= 18 && lean <= 25, lean + ' degrees');
  const foot = onBoard(0, -BOARD.h / 2, 0), head = onBoard(0, BOARD.h / 2, 0);
  assert.ok(head[1] > foot[1] && head[2] < foot[2], 'its top is further away from the reader');
  const g = sheets!.geometry, part = g.getAttribute('aPart'), normal = g.getAttribute('normal'), uv = g.getAttribute('uv'), own = new Map<number, number>();
  for (let i = 0; i < part.count; i++) {
    own.set(part.getX(i), (own.get(part.getX(i)) ?? 0) + 1);
    if (part.getY(i) !== Math.fround(GLOW.led)) assert.ok(normal.getZ(i) > 0.9, 'prints face the reader');
    assert.ok(uv.getX(i) > 0 && uv.getX(i) < 1 && uv.getY(i) > 0 && uv.getY(i) < 1);
  }
  assert.deepEqual([...own.keys()].sort((a, b) => a - b), [EVERYONE, 0, 1, 2, 3, 4, 5]);
  for (let i = 0; i < SITE_COUNT; i++) assert.equal(own.get(i), 8, 'a panel and a year plate');
  mod.dispose();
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

test('22. one atlas of 2048 x 1024 carries every year, heading, line and source, and its parts do not overlap', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, ['2048x1024']);
    assert.equal(ATLAS_W + 'x' + ATLAS_H, '2048x1024');
    for (const s of HISTORY_SITES) assert.equal(canvas.texts.filter((q) => q === s.year).length, 2, s.year + ' on panel and plate');
    for (const t of HISTORY_STORIES) for (const words of [...t.head, t.english, ...t.panel, '자료 ' + t.source]) assert.ok(canvas.texts.includes(words), words);
    assert.ok(canvas.texts.includes('고려대학교 120년 역사 산책'));
    mod.dispose();
  } finally { canvas.restore(); }
  const parts: Part[] = [HEADER_PART, LED_PART, ...HISTORY_SITES.flatMap((s) => [panelPart(s.index), platePart(s.index)])];
  parts.forEach(([x, y, w, h], i) => {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_W && y + h <= ATLAS_H, 'part ' + i + ' leaves the atlas');
    for (const [a, b, c, d] of parts.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'part ' + i + ' lies on another');
  });
  assert.equal(createHistoryAtlas().painted, false, 'without a canvas a plain colour stands in');
});

test('23. from night 0.35 on the prints and the bar shine through the emissive map, and by day everything is off', async () => {
  const { v, mod } = await shown(), [ground, body, sheets] = mod.system!.meshes.map((m) => m.material as MeshStandardMaterial);
  assert.ok(sheets!.emissiveMap && sheets!.emissiveMap === sheets!.map, 'the prints shine themselves');
  assert.ok(ground!.transparent && !ground!.depthWrite);
  const at = (night: number): number[] => { v.environment.night = night; mod.frame!.animate!(FRAME); return [body!.emissiveIntensity, sheets!.emissiveIntensity, mod.system!.stats().lights]; };
  assert.deepEqual(at(0), [0, 0, 0]);
  assert.deepEqual(at(0.349), [0, 0, 0]);
  const dusk = at(0.35), night = at(1);
  dusk.forEach((d, i) => { assert.ok(d > 0 && night[i]! > d); });
  assert.deepEqual(night, [NIGHT_GLOW.body, NIGHT_GLOW.sheets, 1]);
  assert.deepEqual(at(Number.NaN), [0, 0, 0]);
  let last = 0;
  for (let n = 0.35; n <= 1; n += 0.01) { const q = lightStrength(n); assert.ok(q >= last && q <= 1); last = q; }
  assert.deepEqual([lightStrength(0.34), lightStrength(0.65), lightStrength(9)], [0, 1, 1]);
  for (const m of [body!, sheets!]) assert.ok(m.emissive.r > m.emissive.g && m.emissive.g > m.emissive.b, 'warm light');
  assert.ok(GLOW.led > GLOW.header && GLOW.header < 1 && GLOW.panel < GLOW.header && GLOW.panel > 0, 'the bar is the brightest, the text stays soft');
  assert.ok(onBoard(LED.u, LED.v, LED.out)[1] > 1.7, 'the bar hangs above the text');
  mod.dispose();
});

test('24. panels beyond 120 m on the ground plane are left out, and the others keep their own place and ground', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const { v, mod } = await shown(), system = mod.system!, m = new Matrix4(), at = new Vector3();
  for (const s of HISTORY_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const drawn = HISTORY_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 120);
    assert.equal(drawn.includes(s), on);
    assert.deepEqual(system.visiblePanels.map((p) => p.site.id), drawn.map((q) => q.id));
    for (const mesh of system.meshes) {
      assert.deepEqual([mesh.count, mesh.visible], [drawn.length, drawn.length > 0]);
      drawn.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        at.setFromMatrixPosition(m);
        assert.ok(Math.hypot(at.x - q.x, at.z - q.z) < 1e-3, q.id);
        const g = mesh.geometry, { corners } = system.placements[q.index]!;
        assert.equal(g.getAttribute('aPanel').getX(i), q.index);
        assert.ok(Math.abs(g.getAttribute('aCorners').getX(i) - corners[0]) < 1e-6 && Math.abs(g.getAttribute('aCorners').getW(i) - corners[3]) < 1e-6, q.id);
        assert.ok(mesh.boundingBox!.containsPoint(at.set(q.x, system.footY(q) + 1, q.z)), q.id + ' is in the box');
      });
    }
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visiblePanels, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('25. a frame allocates nothing, also while panels come and go', async () => {
  const v = view(), me = { position: { x: -78, y: 0, z: 90 } };
  Object.assign(v.services, { input: { pressed: () => false } });
  Object.assign(v.services.entities, { get: () => me });
  const { mod } = await shown(v), { stream, animate } = mod.frame!, { script, resolve } = mod.tick!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) v.camera.position.x = i % 1000 ? 60 : -80; stream!(FRAME); animate!(FRAME); script!(TICK); resolve!(TICK); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('26. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) { const q = m.material as MeshStandardMaterial; for (const t of [m, m.geometry, q, q.map, q.emissiveMap]) if (t) things.add(t); }
  assert.equal(things.size, 3 * 3 + 1);
  let freed = 0;
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, things.size);
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.frame!.ui!(FRAME); mod.tick!.script!(TICK); mod.tick!.resolve!(TICK); mod.reset!(1); system.updateCulling(); system.updateNight();
  assert.ok(system.isDisposed && system.stats().visiblePanels === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

// ---- reading, in the real Game


const contentFile = (n: string): unknown => JSON.parse(text('public/content/' + n + '.json'));
const CONTENT = checkContent({
  activities: contentFile('activities'), map: contentFile('map'), opening: contentFile('opening'),
  missions: ['story', 'side'].flatMap((d) => (contentFile(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: contentFile(d + '/' + n) }))),
}, contentSpecs);
const quiet = Object.fromEntries(CONTENT.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
/** A save after the opening, in which no mission starts by itself. */
const freeGame = (over: { money?: number; progress?: Record<string, number> } = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-23T00:00:00.000Z', clockMinutes: 780, collectibles: [], unlockedRespawns: [],
  missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet } as SaveV1['missions'], progress: over.progress ?? {},
  player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: over.money ?? 5000, credits: 0, warningPoints: 0 },
});

interface Play {
  readonly s: Services; readonly mod: CampusHistoryWalkModule; readonly storage: Map<string, string>; readonly paid: number[]; readonly errors: unknown[];
  /** A prompt that some other module shows, or null. */ other: Services['hud']['prompt'];
  /** Puts the player in front of a panel, at a distance from its middle. */ at(site: HistorySite, distance: number): Promise<void>;
  go(x: number, z: number, yaw?: number): Promise<void>; step(ticks?: number): Promise<void>; press(): Promise<void>; saved(): SaveV1; end(): void;
}
/** The game without a screen: map, physics, keys, player and rules, with campus_history_walk in its place behind them. */
async function play(over: Parameters<typeof freeGame>[0] = {}, storage = new Map<string, string>()): Promise<Play> {
  const errors: unknown[] = [];
  // The basement of 중앙광장 has no floor here, because its module is not running. What the Game parks there finds no ground.
  const fail = (_where: string, e: unknown): void => { if (!String(e).includes('no ground for patrolCart')) errors.push(e); };
  const random = createRandom(1234), input = createInput(), entities = createEntityStore(), events = createEventBus(fail), environment = createEnvironment(), places = createPlaces(() => s, fail);
  const s = {
    world, sim: createEmptySim(), environment: environment.port, entities, events, input: input.port, places: places.registry, quality: createQuality('low'),
    assets: { has: () => false, all: () => [], load: () => Promise.reject(new Error('no files here')), release() {} },
    save: createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } }),
    hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  const paid: number[] = [];
  events.on('money.changed', (e: GameEvents['money.changed']) => { if (e.reason === 'campus_history_walk') paid.push(e.delta); });
  const camera = createCamera(s, () => { input.frame(); }), body = createPlayer(s, camera.rig), mod = createCampusHistoryWalk(s, { headless: true });
  const g: Pick<Play, 'other'> = { other: null };
  const other: GameModule = { name: 'other', async init() {}, tick: { resolve() { if (g.other) s.hud.prompt = g.other; } }, dispose() {} };
  const modules = [
    environment.module, createPhysics(s), createGameplay(s, () => Promise.resolve(CONTENT)), createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), createCampusRunningClub(s, { headless: true, audioContext: null }), other, mod, body.module,
  ];
  if (storage.size === 0) s.save.write(freeGame(over));
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  for (const m of modules) await m.init();
  body.control.spawn({ x: -30, y: world.ground(-30, 40)!.y + 0.02, z: 40 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  const step = async (ticks = 4): Promise<void> => { for (let i = 0; i < ticks; i++) loop.runTicks(1); mod.frame!.ui!(FRAME); };
  const go = async (x: number, z: number, yaw = 0): Promise<void> => { s.physics.character(entities.playerId)!.teleport({ x, y: world.ground(x, z)!.y + 0.02, z }, yaw); await step(6); };
  await step(10);
  return Object.assign(g, {
    s, mod, storage, paid, errors, step, go,
    async at(site: HistorySite, distance: number) {
      const [x, z] = pointOf(site, 0, distance);
      await go(x, z, site.yaw);
      const p = entities.get(entities.playerId)!.position;
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.1, site.id + ': the player stands ' + Math.hypot(p.x - x, p.z - z).toFixed(2) + ' m off');
    },
    async press() { input.port.inject('interact', 1, 1); await step(4); },
    saved(): SaveV1 { const r = s.save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; },
    end() { for (const m of [...modules].reverse()) m.dispose(); },
  });
}

test('27. the prompt comes within 2.8 m, and E opens the card while the game goes on', async () => {
  const g = await play(), site = HISTORY_SITES[0]!;
  assert.equal(READ_RADIUS_M, 2.8);
  await g.at(site, READ_RADIUS_M + 0.15);
  assert.equal(g.s.hud.prompt, null);
  await g.press();
  assert.equal(g.mod.open, null, 'E does nothing out of reach');
  await g.at(site, READ_RADIUS_M - 0.15);
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: '역사 패널 읽기' });
  await g.press();
  assert.equal(g.mod.open!.story, HISTORY_STORIES[0]);
  assert.equal(g.s.hud.screen, 'playing');
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: '패널 닫기' });
  const clock = g.s.environment.clockMinutes;
  await g.step(60);
  assert.ok(g.s.environment.clockMinutes > clock, 'the clock runs on');
  assert.ok(g.mod.open, 'the card stays');
  assert.deepEqual(g.errors, []);
  g.end();
});

test('28. E closes the card, and so does walking 4 m away', async () => {
  const g = await play(), site = HISTORY_SITES[4]!;
  assert.equal(LEAVE_RADIUS_M, 4);
  await g.at(site, 2.2);
  await g.press();
  assert.ok(g.mod.open);
  await g.press();
  assert.equal(g.mod.open, null);
  assert.equal(g.s.hud.prompt?.text, READ_PROMPT);
  await g.press();
  await g.at(site, LEAVE_RADIUS_M - 0.2);
  assert.ok(g.mod.open, 'still beside the panel');
  assert.equal(g.s.hud.prompt?.text, CLOSE_PROMPT);
  await g.at(site, LEAVE_RADIUS_M + 0.2);
  assert.equal(g.mod.open, null);
  assert.equal(g.s.hud.prompt, null);
  g.end();
});

test('29. a panel on another level or a broken position is out of reach', () => {
  const s = HISTORY_SITES[2]!, foot = (): number => 10, at = (y: number, x = s.x): HistorySite | null => nearestPanel({ x, y, z: s.z }, foot);
  assert.equal(MAX_HEIGHT_GAP_M, 2);
  assert.deepEqual([at(10), at(12), at(8)], [s, s, s]);
  assert.deepEqual([at(12.1), at(7.9), at(Number.NaN), at(10, Number.NaN), at(10, s.x + 2.81)], [null, null, null, null, null]);
});

test('30. a prompt of another module goes first and keeps the key', async () => {
  const g = await play();
  g.other = { key: 'E', text: '학생에게 말 걸기' };
  await g.at(HISTORY_SITES[2]!, 2.2);
  assert.equal(g.s.hud.prompt?.text, '학생에게 말 걸기');
  await g.press();
  assert.equal(g.mod.open, null);
  assert.equal(g.mod.read, 0);
  g.other = null;
  await g.step();
  assert.equal(g.s.hud.prompt?.text, READ_PROMPT);
  await g.press();
  assert.ok(g.mod.open);
  g.end();
});

test('31. pursuit, falls and menus switch the panels off and close an open card', async () => {
  const g = await play(), site = HISTORY_SITES[5]!, { s } = g, me = s.entities.playerId;
  const busy: Record<string, { on(): void; off(): void }> = {
    pursuit: { on() { (s.sim.pursuit as { state: string }).state = 'chasing'; }, off() { (s.sim.pursuit as { state: string }).state = 'none'; } },
    fall: { on() { s.entities.mutate(me, 'physics', (e) => { e.downedS = 1; }); }, off() { s.entities.mutate(me, 'physics', (e) => { e.downedS = 0; }); } },
    menu: { on() { s.hud.screen = 'paused'; }, off() { s.hud.screen = 'playing'; } },
    map: { on() { s.hud.screen = 'map'; }, off() { s.hud.screen = 'playing'; } },
  };
  for (const [name, { on, off }] of Object.entries(busy)) {
    await g.at(site, 2.2);
    await g.press();
    assert.ok(g.mod.open, name);
    on();
    await g.step(2);
    assert.equal(g.mod.open, null, name + ' closes the card');
    assert.notEqual(s.hud.prompt?.text, READ_PROMPT, name);
    off();
    await g.step(2);
  }
  g.end();
});

test('32. a run of the running club goes on past a panel', async () => {
  const g = await play(), site = HISTORY_SITES[4]!, [x, z] = pointOf(site, 0, 2.2), start = COURSES.find((c) => c.id === 'anam_street_run')!.start;
  await g.go(...start);
  await g.press();
  await g.step(200);
  assert.ok(campusRunningClubOf(g.s)?.run, 'the run has started');
  // In steps short enough to count as running.
  for (let i = 1; i <= 4; i++) await g.go(start[0] + ((x - start[0]) * i) / 4, start[1] + ((z - start[1]) * i) / 4);
  assert.ok(campusRunningClubOf(g.s)?.run, 'the run goes on');
  assert.notEqual(g.s.hud.prompt?.text, READ_PROMPT);
  await g.press();
  assert.equal(g.mod.open, null);
  assert.equal(g.mod.read, 0);
  g.end();
});

test('33. a running mission has no time for history', async () => {
  const g = await play(), race = CONTENT.activities.find((a) => a.id === 'race')!;
  await g.go(race.at[0], race.at[1]);
  await g.press();
  assert.equal(inspect().running, 'race');
  await g.at(HISTORY_SITES[0]!, 2.2);
  assert.equal(inspect().running, 'race');
  assert.notEqual(g.s.hud.prompt?.text, READ_PROMPT);
  await g.press();
  assert.equal(g.mod.open, null);
  assert.equal(g.mod.read, 0);
  g.end();
});

test('34. a panel is saved as one bit of history.read, and a new start knows it', async () => {
  assert.equal(READ_KEY, 'history.read');
  const g = await play();
  await g.at(HISTORY_SITES[1]!, 2.2);
  await g.press();
  assert.equal(g.saved().progress['history.read'], 1 << 1);
  await g.press();
  await g.at(HISTORY_SITES[4]!, 2.2);
  await g.press();
  assert.equal(g.saved().progress['history.read'], (1 << 1) | (1 << 4));
  assert.equal(g.mod.open!.count, 2);
  assert.deepEqual(g.paid, []);
  g.end();
  const later = await play({}, g.storage);
  assert.equal(later.mod.read, (1 << 1) | (1 << 4));
  later.end();
});

test('35. all six panels can be read on the real map; the last one pays 3,000 won and one toast, once', async () => {
  const g = await play({ money: 5000 }), toasts = new Set<number>();
  const count = (): number => { for (const t of g.s.hud.toasts) if (t.title === '고려대 120년 역사 산책 완주') toasts.add(t.id); return toasts.size; };
  for (const [i, site] of HISTORY_SITES.entries()) {
    await g.at(site, 2.2);
    assert.equal(g.s.hud.prompt?.text, READ_PROMPT, site.id + ' offers its card');
    for (const m of g.s.hud.markers) assert.ok(Math.hypot(m.position.x - site.x, m.position.z - site.z) >= MIN_NEIGHBOUR_CLEARANCE_M, site.id + ' is too close to ' + m.id);
    await g.press();
    assert.equal(g.mod.open?.site, site);
    assert.equal(g.mod.open?.count, i + 1);
    assert.deepEqual(g.paid, i === 5 ? [3000] : []);
    assert.equal(count(), i === 5 ? 1 : 0);
    if (i < 5) await g.press();
  }
  assert.deepEqual([COMPLETE_REWARD_WON, COMPLETE_TITLE], [3000, '고려대 120년 역사 산책 완주']);
  assert.equal(g.s.hud.money, 8000);
  assert.deepEqual([g.saved().progress['history.read'], g.saved().player.money], [63, 8000], 'mark and money are in the same save');
  const toast = g.s.hud.toasts.find((t) => t.title === COMPLETE_TITLE)!;
  assert.ok(toast.body.includes('₩3,000') && toast.tone === 'good');
  for (const site of HISTORY_SITES) { if (g.mod.open) await g.press(); await g.at(site, 2.2); await g.press(); assert.equal(g.mod.open?.rewardWon, 0, 'a panel can be read again'); }
  assert.deepEqual(g.paid, [3000]);
  assert.equal(count(), 1);
  assert.deepEqual(g.errors, []);
  g.end();
  const later = await play({}, g.storage);
  await later.at(HISTORY_SITES[2]!, 2.2);
  await later.press();
  assert.ok(later.mod.open);
  assert.deepEqual(later.paid, [], 'nor after a new start');
  later.end();
});

test('36. damaged values count as nothing read', () => {
  for (const v of [undefined, null, 'x', Number.NaN, -1, 1.5, ALL_READ + 1, Infinity]) assert.equal(readMask(v), 0, String(v));
  assert.equal(readMask(ALL_READ), 63);
  assert.equal(countRead(0b10_1001), 3);
  assert.equal(SITE_COUNT, 6);
});


// ---- the card on the page

/** As much of a page as the card uses. */
class FakeElement {
  className = ''; textContent = ''; id = ''; type = ''; title = '';
  parent: FakeElement | null = null;
  readonly dataset: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly listeners: Record<string, () => void> = {};
  readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  append(...more: (FakeElement | string)[]): void {
    for (const m of more) { const e = typeof m === 'string' ? Object.assign(new FakeElement('#text'), { textContent: m }) : m; e.parent = this; this.children.push(e); }
  }
  remove(): void { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  addEventListener(k: string, f: () => void): void { this.listeners[k] = f; }
  all(name: string): FakeElement[] { return this.children.flatMap((c) => [...(c.className === name ? [c] : []), ...c.all(name)]); }
  get text(): string { return this.textContent + this.children.map((c) => c.text).join(''); }
}
function fakePage() {
  const ui = new FakeElement('div'), head = new FakeElement('head'), faces: { status: string; family: string }[] = [], fonts = Object.assign(new EventTarget(), { [Symbol.iterator]: () => faces[Symbol.iterator]() });
  const doc = Object.assign(new EventTarget(), {
    head, body: new FakeElement('body'), pointerLockElement: null as unknown, focused: true, fonts,
    createElement: (tag: string) => new FakeElement(tag), getElementById: (id: string) => (id === 'ui' ? ui : null), querySelector: () => null, hasFocus() { return doc.focused; },
  });
  const win = new EventTarget(), had = (['window', 'document'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  // Counts what is still being listened to.
  const counts = new Map<EventTarget, number>();
  for (const t of [win, doc, fonts]) {
    counts.set(t, 0);
    const { addEventListener: add, removeEventListener: remove } = t;
    t.addEventListener = (...a: Parameters<typeof add>): void => { counts.set(t, counts.get(t)! + 1); add.apply(t, a); };
    t.removeEventListener = (...a: Parameters<typeof remove>): void => { counts.set(t, counts.get(t)! - 1); remove.apply(t, a); };
  }
  return { ui, head, doc, win, faces, fonts, listening: (t: EventTarget): number => counts.get(t)!, restore() { for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; } };
}

test('37. card and Escape: the whole card is on the page, Escape closes it before the menu sees the key, and nothing is left behind', async () => {
  // The Game runs first, without a page. Then the page appears and a second module on the same Services shows its card there.
  const g = await play(), canvas = recordCanvas(), page = fakePage();
  try {
    const site = HISTORY_SITES[3]!, story = HISTORY_STORIES[3]!;
    const mod = createCampusHistoryWalk(g.s);
    await mod.init();
    await g.at(site, 2.2);
    let pressed = false;
    const input = g.s.input.pressed;
    Object.defineProperty(g.s.input, 'pressed', { value: () => pressed, configurable: true, writable: true });
    const tick = (press = false): void => { pressed = press; mod.tick!.script!(TICK); pressed = false; g.s.hud.prompt = null; mod.tick!.resolve!(TICK); };
    const open = (): void => { tick(); tick(true); };
    let menu = 0;
    assert.deepEqual([page.listening(page.win), page.listening(page.doc)], [1, 1]);
    page.win.addEventListener('keydown', () => { menu++; });
    page.doc.addEventListener('pointerlockchange', () => { menu++; });
    const escape = (): Event => { const e = Object.assign(new Event('keydown', { cancelable: true }), { code: 'Escape', repeat: false }); page.win.dispatchEvent(e); return e; };

    assert.equal(escape().defaultPrevented, false, 'without a card Escape belongs to the menu');
    assert.equal(menu, 1);
    open();
    const [root] = page.ui.children;
    assert.equal(page.ui.children.length, 1);
    assert.equal(root!.className, 'hw-root');
    for (const q of [site.year, story.title, site.place, '자료 ' + story.source, '읽은 패널 1/6', ...story.body]) assert.ok(root!.text.includes(q), q);
    const marks = root!.all('hw-mark');
    assert.deepEqual(marks.map((m) => m.textContent), ['1905', '1934', '1946', '1960', '1965', '2006~']);
    assert.deepEqual(marks.map((m) => m.dataset.seen + '/' + m.dataset.now), ['false/false', 'false/false', 'false/false', 'true/true', 'false/false', 'false/false']);
    assert.equal(root!.all('hw-card')[0]!.attributes['aria-modal'], 'false');
    assert.equal(escape().defaultPrevented, true);
    assert.equal(menu, 1, 'the menu stays closed');
    assert.equal(page.ui.children.length, 0);

    // With the mouse steering, the browser only reports that the mouse is free again.
    open();
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(mod.open, null);
    assert.equal(menu, 1);
    open();
    page.doc.focused = false;
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(menu, 2, 'another window came up: the game may pause');
    assert.ok(mod.open);
    page.ui.all('hw-close')[0]!.listeners.click!();
    assert.equal(mod.open, null);
    open();
    g.s.hud.screen = 'map';
    mod.frame!.ui!(FRAME);
    assert.equal(page.ui.children.length, 0, 'gone behind the map');
    g.s.hud.screen = 'playing';

    // Photo mode, the phone and the cards of other modules take the same place on the page.
    open();
    let taken = '';
    page.doc.querySelector = ((q: string) => { taken = q; return {}; }) as never;
    mod.frame!.ui!(FRAME);
    assert.equal(mod.open, null, 'photo mode closes the card');
    open();
    assert.equal(mod.open, null, 'and keeps it closed');
    for (const q of ['#ui.pa-photo-active', '.ui.shooting', '.pa-drawer.on', '.cb-card', '.cf-card', '.cv-card']) assert.ok(taken.includes(q), q);
    page.doc.querySelector = () => null;
    open();
    assert.equal(page.head.children.length, 1, 'one style sheet');

    // The panels are drawn once more when the font of the headings is there.
    const once = canvas.texts.length;
    page.fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once, 'another font');
    page.faces.push({ status: 'loaded', family: 'Nanum Notice' });
    page.fonts.dispatchEvent(new Event('loadingdone'));
    page.fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once * 2);

    mod.dispose();
    assert.equal(page.ui.children.length + page.head.children.length, 0);
    escape();
    assert.equal(menu, 3);
    assert.deepEqual([page.listening(page.win), page.listening(page.doc), page.listening(page.fonts)], [1, 1, 0], 'only the listeners of this test are left');
    Object.defineProperty(g.s.input, 'pressed', { value: input, configurable: true, writable: true });
  } finally {
    page.restore();
    canvas.restore();
  }
  g.end();
});

test('38. the card keeps to paper, ink and crimson, to its own rules, and to the place that campus_boards has checked at every window size', () => {
  const css = CARD_CSS.replace(/@keyframes [\w-]+ \{ (?:from|to) \{[^}]*\} \}/g, '').replace(/@media \([^)]*\) \{/g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(/,(?![^(]*\))/)).map((q) => q.trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const q of selectors) assert.ok(/^(?:#ui\S* )?(?::where\(\.hw-root\)|\.hw-root)/.test(q), q);
  assert.deepEqual([...new Set(CARD_CSS.match(/#[0-9a-f]{6}\b/g))].sort(), ['#1a1715', '#8b0029', '#f6f1e7']);
  assert.ok(!CARD_CSS.includes('!important'));
  for (const rule of [
    'bottom: calc(var(--hw-gap) + var(--hw-dial) + 3.6em); width: min(27em, calc(100vw - 23.5em - 3 * var(--hw-gap))); max-height: calc(100vh - 2 * var(--hw-gap) - var(--hw-dial) - 3.6em)', 'width: min(27em, calc(100vw - 21em - 3 * var(--hw-gap)))',
    'top: calc(var(--hw-gap) + 17em); bottom: auto; width: calc(100vw - 2 * var(--hw-gap)); max-height: max(8em, calc(100vh - 2 * var(--hw-gap) - 41em))', '--hw-gap: 1.5em; --hw-dial: 12.6em', '--hw-gap: 1em; --hw-dial: 11.2em',
  ]) {
    assert.ok(CARD_CSS.includes(rule), rule);
    assert.ok(BOARD_CSS.includes(rule.replaceAll('--hw-', '--cb-')) && FAIR_CSS.includes(rule.replaceAll('--hw-', '--cf-')), 'the other cards have moved: ' + rule);
  }
});

test('39. the wiring adds one import and one entry between anamCafePatios and skylineCraft, and nothing else', () => {
  const line = "import { createModule as campusHistoryWalk } from '../places/campus_history_walk/module.ts';", lines = text('patches/w20_campus_history_walk_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('anamCafePatios, skylineCraft,', 'anamCafePatios, campusHistoryWalk, skylineCraft,'));
  assert.notEqual(plus[1], minus[0]);
  // The order that tests/places/anam_cafe_patios.test.ts asks for still holds.
  assert.match(plus[1]!, /beophuDistrict,(?: \w+,)* anamCafePatios,(?: \w+,)* skylineCraft,/);
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusHistoryWalk')) { assert.ok(modules.includes(line)); assert.match(modules, /anamCafePatios,(?: \w+,)* campusHistoryWalk,(?: \w+,)* skylineCraft,/); } else assert.ok(modules.includes(minus[0]!), 'the patch no longer fits src/app/modules.ts');
});
