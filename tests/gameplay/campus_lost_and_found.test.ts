/**
 * GameModule 'campus_lost_and_found' on the real map with the real physics, the real Game and its neighbours: where the ten things lie, how they
 * look and what they cost, picking them up with real legs and keys, pay, save, what holds them back, clean-up and the wiring.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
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
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { anamDeliveryOf, createAnamDeliveryExpress } from '../../src/gameplay/anam_delivery_express/module.ts';
import { COURSES as DRIFT_COURSES } from '../../src/gameplay/anam_drift_zones/controller.ts';
import { createAnamDriftZones } from '../../src/gameplay/anam_drift_zones/module.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { FOUND_KEY as TIGER_KEY, PROMPT as TIGER_PROMPT, TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { campusHiddenTigersOf, createCampusHiddenTigers } from '../../src/gameplay/campus_hidden_tigers/module.ts';
import {
  ALL_FOUND, campusLostAndFoundOf, COMPLETE_REASON, COMPLETE_WON, countOf, createCampusLostAndFound, CULL_DISTANCE_M, FIND_REASON, FIND_WON, FOUND_KEY, GLINT_TOP_M, ITEM_TOTAL, itemsGeometry,
  LOST_FOUND_TITLE, LOST_ITEMS, lostFoundBlockOf, LostFoundSystem, maskOf, MAX_DRAW_CALLS, MODULE_NAME, nearestLost, PICK_RADIUS_M, POST_RADIUS_M, promptOf, RING_RADIUS_M, ringGeometry, spotOf, won,
} from '../../src/gameplay/campus_lost_and_found/index.ts';
import type { CampusLostAndFoundAPI, LostItem, LostItemId } from '../../src/gameplay/campus_lost_and_found/index.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { campusJobsOf, createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { campusQuizOf, createCampusQuiz } from '../../src/gameplay/campus_quiz/module.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { campusRunningClubOf, createCampusRunningClub } from '../../src/gameplay/campus_running_club/module.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { campusShuttleOf, createCampusShuttleTravel } from '../../src/gameplay/campus_shuttle_travel/module.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { campusSportsOf, createCampusSports } from '../../src/gameplay/campus_sports/module.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import { openWay } from '../../src/gameplay/kit.ts';
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions, worldInteractionsOf } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { SHELTER_SITES as BUS_SHELTERS } from '../../src/places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { createLandmark as anamInterior } from '../../src/places/anam_interiors/place.ts';
import { SITES as ANAM_SITES } from '../../src/places/anam_interiors/sites.ts';
import { FLEET_SITES } from '../../src/places/anam_parked_fleet/sites.ts';
import { PROP_SITES as V4_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { createHouse, HOUSES } from '../../src/places/beophu_district/houses.ts';
import { STANDS as BEOPHU_STANDS } from '../../src/places/beophu_district/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES } from '../../src/places/campus_busking/sites.ts';
import { SHELTER_SITES as CAT_SHELTERS } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { PROP_SITES as SPORTS_SITES } from '../../src/places/campus_sports_craft/sites.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { GROUND, PROPS as HOSPITAL_PROPS, SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { createLandmark as hospital } from '../../src/places/hospital_district/landmark.ts';
import { PROP_SITES as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as KU_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { createHall } from '../../src/places/media_jeonggyeong/landmark.ts';
import { HALLS } from '../../src/places/media_jeonggyeong/module.ts';
import { site as library } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { createLandmark as poscoLib } from '../../src/places/posco_lib/landmark.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as future } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createLandmark as skSamsung } from '../../src/places/sk_samsung/landmark.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { createWorld } from '../../src/world/world.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, navBuffer, world } from '../world/load.ts';


const ROOT = new URL('../../', import.meta.url), root = fileURLToPath(ROOT), OWN = root + 'src/gameplay/campus_lost_and_found/', PATCH = 'patches/w26_campus_lost_and_found_wiring.patch';
const readJson = (name: string): unknown => JSON.parse(readFileSync(root + 'public/content/' + name + '.json', 'utf8'));
const shipped = checkContent({
  activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'),
  missions: ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) }))),
}, contentSpecs);
/** One cart is parked on the roof of the central plaza, a floor that only the finished building brings along. */
const content: typeof shipped = { ...shipped, map: { ...shipped.map, rides: shipped.map.rides.filter((q) => world.ground(q.at[0], q.at[1]) !== null) } };
/** Missions that start by themselves would push in in the middle of a test. */
const quiet = Object.fromEntries(content.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done' as const, step: 0, best: 1 }]));
const city = loadIndex(world);

type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
const gap = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
interface Site extends LostItem { readonly at: P2 }
const SITES: readonly Site[] = LOST_ITEMS.map((q) => ({ ...q, at: spotOf(q) }));
const siteOf = (id: LostItemId): Site => SITES.find((q) => q.id === id)!;
/** The item that most of the tests pick up, and one on its own. */
const card = siteOf('student_card'), muffler = siteOf('cheer_muffler');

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
const ringDistance = (x: number, z: number, ring: Ring): number => (inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity));
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel)), FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps')), CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind)), TAKEN = file.areas.filter((a) => ['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground'].includes(a.kind));
const LANES: Way[] = [], WALKS: Way[] = [];
{
  const { nav } = world, node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) {
    const flags = nav.edgesU[e * 8 + 5]!, q = { a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!) };
    if (flags & NavEdgeFlag.Drive) LANES.push({ ...q, half: nav.edgesF[e * 8 + 3]! });
    if (flags & NavEdgeFlag.Walk) WALKS.push({ ...q, half: 0 });
  }
}
/** From the ring to the edge of the nearest of these ways. */
const wayGap = ([x, z]: P2, ways: readonly Way[]): number => ways.reduce((d, w) => Math.min(d, segmentDistance(x, z, w.a, w.b) - w.half), Infinity) - RING_RADIUS_M;
const wallGap = ([x, z]: P2): number => file.buildings.reduce((d, b) => Math.min(d, ringDistance(x, z, b.ring)), Infinity) - RING_RADIUS_M;
/** The middle, and points on circles up to the outer ring. */
const plan = ([x, z]: P2): P2[] => [[x, z], ...[0.3, RING_RADIUS_M].flatMap((r) => Array.from({ length: 16 }, (_, i): P2 => [x + Math.cos((i * Math.PI) / 8) * r, z + Math.sin((i * Math.PI) / 8) * r]))];

/** Everything on the map that an item at this spot would be in the way of. Empty for a good spot. */
function problems(at: P2): string[] {
  const out: string[] = [], body = plan(at);
  if (body.some((p) => world.buildingAt(...p) !== null || city.buildingAt(...p) !== null) || wallGap(at) < 1) out.push('at a wall');
  if (wayGap(at, DRIVE) < 1.5 || wayGap(at, LANES) < 1.5 || body.some((p) => city.roadEdge(...p) < 1.5)) out.push('at the carriageway');
  if (wayGap(at, CROSSINGS) < 3) out.push('at a crossing');
  if (wayGap(at, STEPS) < 1.4 || body.some((p) => onSteps(city, ...p, 1.4) || world.ground(...p)?.surface === 'stairs')) out.push('at stairs');
  if (file.holes.some((h) => ringDistance(...at, h.ring) < 2) || city.open(...at)) out.push('at an opening');
  if (WET.some((a) => ringDistance(...at, a.ring) < 2) || body.some((p) => world.ground(...p)?.surface === 'water')) out.push('at water');
  if (wayGap(at, WALKS) < 0.9 || wayGap(at, FOOT) < 0.3) out.push('on a walking line');
  if (body.some((p) => beforeDoor(city, ...p, 0.5))) out.push('before a door');
  if (TAKEN.some((a) => ringDistance(...at, a.ring) < 0.5)) out.push('on a pitch, a building site or in a parking bay');
  return out;
}

/** Buildings and grounds of the landmark modules, as their builds describe them. */
interface Landmark { id: string; origin: number[]; yaw: number; footprint?: number[]; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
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
  return [...found.values()];
}

// ---- catalogue

test('1. catalogue: ten things with ids, names, zones, posts and thanks of their own, in frozen lists', () => {
  assert.equal(ITEM_TOTAL, 10);
  assert.deepEqual(LOST_ITEMS.map((q) => q.name), ['고대 학생증', '무선 이어폰 케이스', '경제학원론 전공책', '크림슨 장우산', '호랑이 키링', '노트북 파우치', '실험실 가운', '응원 머플러', '필통과 형광펜', '텀블러']);
  assert.deepEqual(LOST_ITEMS.map((q) => q.index), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const pick of ['id', 'name', 'zone', 'hint', 'ownerReply'] as const) assert.equal(new Set(LOST_ITEMS.map((q) => q[pick])).size, 10, pick);
  for (const q of LOST_ITEMS) {
    assert.ok([q.x, q.z, q.yaw].every(Number.isFinite) && Math.abs(q.yaw) <= Math.PI && Object.isFrozen(q), q.id);
    assert.ok(q.hint.length >= 12 && q.hint.length <= 45 && q.ownerReply.length >= 12 && q.ownerReply.length <= 45 && !/\n/.test(q.hint + q.ownerReply), q.id);
    assert.deepEqual([q.reward, won(q.reward)], [1500, '₩1,500']);
  }
  assert.ok(Object.isFrozen(LOST_ITEMS));
  assert.deepEqual([MODULE_NAME, FOUND_KEY, FIND_WON, COMPLETE_WON, LOST_FOUND_TITLE], ['campus_lost_and_found', 'lost_found.mask', 1500, 5000, '안암의 수호천사']);
  assert.deepEqual([PICK_RADIUS_M, CULL_DISTANCE_M, ALL_FOUND], [2.5, 80, 1023]);
  assert.notEqual(FOUND_KEY, TIGER_KEY);
});

test('2. save value: only whole numbers from 0 to 1023 count, everything else is nothing found', () => {
  for (const v of [NaN, Infinity, -Infinity, -1, -1023, -0, 0.5, 3.7, 1024, 1023 | 2048, 1e9, 2 ** 53, '7', '', null, undefined, true, {}, [3], 7n]) assert.ok(Object.is(maskOf(v), 0), String(v));
  for (const v of [0, 1, 512, 1022, 1023]) assert.equal(maskOf(v), v);
  assert.deepEqual([0, 1, 5, 1022, 1023].map(countOf), [0, 1, 2, 9, 10]);
});

test('3. search: the nearest thing that is still lost, within the radius only', () => {
  for (const q of SITES) {
    assert.equal(nearestLost(q.x + 1, q.z, 0, 2.5), q.index);
    assert.deepEqual([nearestLost(q.x + 2.49, q.z, 0, 2.5), nearestLost(q.x + 2.51, q.z, 0, 2.5), nearestLost(q.x, q.z, 1 << q.index, 12)], [q.index, -1, -1], q.id);
  }
  assert.deepEqual([nearestLost(NaN, 0, 0, 12), nearestLost(0, 0, ALL_FOUND, 1e6)], [-1, -1]);
});

// ---- places on the real map

test('4. zones: every thing lies at the place its post names', () => {
  const house = (name: string): number[][][] => file.buildings.filter((b) => b.name === name).map((b) => b.ring as unknown as number[][]);
  const near: Record<LostItemId, readonly [number[][][], number]> = {
    student_card: [[file.holes.find((h) => h.id === 'central_plaza')!.ring as unknown as number[][]], 16], earbuds_case: [[[[...DROP_SPOTS.find((q) => q.id === 'minju_plaza')!.at]]], 20], economics_book: [house('고려대학교 정경관'), 12],
    crimson_umbrella: [house('SK미래관'), 12], tiger_keyring: [house('4.18기념관'), 6], laptop_pouch: [house('LG-POSCO경영관'), 6], lab_coat: [house('과학도서관'), 16], cheer_muffler: [file.areas.filter((a) => a.name === '녹지운동장').map((a) => a.ring as unknown as number[][]), 20],
    pencil_case: [house('법학관신관'), 14], tumbler: [file.pois.filter((q) => q.kind === 'cafe' && gap(q.p as unknown as P2, [-440, 460]) < 100).map((q) => [[...q.p]]), 12],
  };
  const lane = waysOf(file.roads.filter((q) => q.name === '고려대로24길')), cup = siteOf('tumbler');
  assert.ok(Math.min(...lane.map((w) => segmentDistance(...cup.at, w.a, w.b))) <= 18, '참살이길 is 고려대로24길');
  for (const q of SITES) {
    const [rings, reach] = near[q.id];
    assert.ok(rings.length > 0, 'the map lost ' + q.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(...q.at, r) : segmentDistance(...q.at, r[0]!, r.at(-1)!))));
    assert.ok(d <= reach, q.id + ' is ' + d.toFixed(1) + ' m from ' + q.zone);
  }
});

test('5. spread: at least 30 m between any two items', () => {
  for (const a of SITES) for (const b of SITES) if (a.index < b.index) assert.ok(gap(a.at, b.at) >= 30, a.id + ' and ' + b.id + ': ' + gap(a.at, b.at).toFixed(1) + ' m');
});

test('6. ground: solid, open and even under the whole ring, with no step around it', () => {
  for (const q of SITES) {
    const [x, z] = q.at, g = world.ground(x, z)!, height = (a: number, b: number): number => world.ground(a, b)!.y;
    const byX = height(x + 0.5, z) - height(x - 0.5, z), byZ = height(x, z + 0.5) - height(x, z - 0.5);
    assert.ok(Math.hypot(byX, byZ) <= 0.09, q.id + ' lies on a slope of ' + Math.hypot(byX, byZ).toFixed(3));
    for (const p of plan(q.at)) {
      const h = world.ground(...p);
      assert.ok(h && Number.isFinite(h.y) && ['grass', 'sidewalk', 'stone', 'dirt'].includes(h.surface) && h.placeId === null, q.id + ' on ' + h?.surface);
      assert.ok(Math.abs(h.y - g.y - byX * (p[0] - x) - byZ * (p[1] - z)) <= 0.02, q.id + ' is uneven');
    }
    for (let i = 0; i < 16; i++) assert.ok(Math.abs((world.ground(x + Math.cos(i * Math.PI / 8) * PICK_RADIUS_M, z + Math.sin(i * Math.PI / 8) * PICK_RADIUS_M)?.y ?? 99) - g.y) < 0.4, q.id + ' has a step beside it');
  }
});

test('7. off limits: no building, carriageway, crossing, staircase, opening, water, walking line or doorway is touched', () => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000 && LANES.length > 1000 && TAKEN.length > 10);
  for (const q of SITES) assert.deepEqual(problems(q.at), [], q.id);
  for (const p of world.points) if (p.kind === 'crossing') for (const q of SITES) assert.ok(gap(q.at, [p.position.x, p.position.z]) >= 4, q.id + ' stands at a crossing');
});

test('8. the checks notice a bad spot', () => {
  const middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], ring = (r: Ring): P2 => [r[0]![0]!, r[0]![1]!];
  assert.ok(problems([-166, -140]).includes('at a wall'));
  assert.ok(problems(middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(problems(middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(problems(middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(problems([-60, -45]).includes('at an opening'));
  assert.ok(problems(ring(WET[0]!.ring)).includes('at water'));
  assert.ok(problems(middle(WALKS.find((w) => gap(w.a, w.b) > 5)!)).includes('on a walking line'));
  assert.ok(problems(ring(TAKEN[0]!.ring)).includes('on a pitch, a building site or in a parking bay'));
});

type Corner = readonly [number, number, number];
/** Triangles of the ground that the city generator really draws in the chunk of a point. */
const drawnChunks = new Map<string, (readonly [Corner, Corner, Corner])[]>();
function drawnY(x: number, z: number): number {
  const [cx, cz] = [Math.floor(x / 128), Math.floor(z / 128)], key = cx + '_' + cz;
  let list = drawnChunks.get(key);
  if (!list) {
    drawnChunks.set(key, (list = []));
    const b = new Builder(chunkOrigin(city, cx, cz), true);
    buildGround(city, cx, cz, b, { ...NEAR, edging: true }, { vertices: [], indices: [] });
    buildMarkings(city, key as never, b);
    const g = b.finish(false), [ox, oy, oz] = g.origin;
    for (const p of g.parts) for (let i = 0; i < p.index.length; i += 3) {
      const corner = (k: number): Corner => { const j = p.index[i + k]! * 3; return [p.position[j]! + ox, p.position[j + 1]! + oy, p.position[j + 2]! + oz]; };
      list.push([corner(0), corner(1), corner(2)]);
    }
  }
  let best = -Infinity;
  for (const [a, b, c] of list) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
    if (Math.min(u, v, 1 - u - v) >= -1e-6) best = Math.max(best, a[1] * u + b[1] * v + c[1] * (1 - u - v));
  }
  for (const g of GROUND) if (g.slot === 'paver' && inRing(x, z, g.ring)) best = Math.max(best, world.terrainHeight(x, z) + g.lift);
  return best;
}
type Eye = { x: number; z: number };
interface Bench { readonly scene: Scene; readonly system: LostFoundSystem }
/** One frame of the things alone, with the kinds of objects that the game hands over. */
const show = (v: LostFoundSystem, frameDt: number, x: number, z: number, night: number, mask: number): void => { const eye: Eye = new Vector3(x, 0, z); v.update({ frameDt, alpha: 1, tick: 0 }, eye, night, mask); };
const bench = (): Bench => { const scene = new Scene(); return { scene, system: new LostFoundSystem({ scene, world }) }; };

test('9. grounding: things and rings lie on the drawn ground, neither buried nor floating', () => {
  const { system } = bench(), m = new Matrix4(), p = new Vector3();
  for (const q of SITES) {
    show(system, 0, q.x, q.z, 0, ALL_FOUND & ~(1 << q.index));
    for (const mesh of [system.items, system.rings]) {
      assert.equal(mesh.count, 1);
      mesh.getMatrixAt(0, m);
      for (const [x, z] of plan([0, 0])) {
        p.set(x, 0, z).applyMatrix4(m);
        const off = p.y - drawnY(p.x, p.z);
        // The ring is painted 18 mm above this plane.
        assert.ok(Math.abs(off) <= 0.01, q.id + ' is ' + off.toFixed(3) + ' m off the drawn ground');
      }
    }
    // The front looks towards the nearest path.
    system.items.getMatrixAt(0, m);
    p.set(0, 0, 1).applyMatrix4(m);
    const path = WALKS.reduce((best, w) => { const d = segmentDistance(q.x, q.z, w.a, w.b); return d < best.d ? { d, w } : best; }, { d: Infinity, w: WALKS[0]! }).w;
    assert.ok(segmentDistance(p.x, p.z, path.a, path.b) < segmentDistance(q.x, q.z, path.a, path.b) - 0.9, q.id + ' turns its back on the path');
  }
  system.dispose();
});

test('10. landmarks: clear of their doors, of the floors they lay outdoors and of their models, which reach farther than the outlines on the map', async () => {
  const all = await landmarks();
  let doors = 0, floors = 0;
  assert.ok(all.length >= 20, all.length + ' landmarks');
  for (const l of all) {
    const [ox, , oz] = l.origin as [number, number, number], sin = Math.sin(l.yaw), cos = Math.cos(l.yaw), onMap = (u: number, v: number): P2 => [ox + u * cos + v * sin, oz - u * sin + v * cos];
    for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; for (const q of SITES) assert.ok(gap(q.at, onMap(a.position[0]!, a.position[2]!)) >= 4, q.id + ' stands before ' + l.id + '.' + a.id); }
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([u, v]) => onMap(u!, v!));
      floors++;
      for (const q of SITES) if (f.y + l.origin[1]! > world.ground(...q.at)!.y - 1.5) assert.ok(ringDistance(...q.at, ring) > RING_RADIUS_M, q.id + ' stands on ' + l.id + '.' + f.id);
    }
    // The central plaza lies below the ground, and its opening is part of the checks above.
    if (l.footprint && l.id !== 'central_plaza') for (const q of SITES) {
      const dx = q.at[0] - ox, dz = q.at[1] - oz, u = dx * cos - dz * sin, v = dx * sin + dz * cos, [x0, x1, z0, z1] = l.footprint as [number, number, number, number];
      assert.ok(Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(z0 - v, 0, v - z1)) >= 0.8, q.id + ' touches the model of ' + l.id);
    }
  }
  assert.ok(doors >= 30 && floors > 100, doors + ' doors, ' + floors + ' floors');
});

test('11. city: trees, lamps, poles, benches, racks, shrubs, beds, signals and stops keep a distance of their own', () => {
  const seen = { tree: 0, prop: 0, furniture: 0, lamp: 0 };
  const keep = (kind: keyof typeof seen, what: string, x: number, z: number, least = 0.8): void => {
    for (const q of SITES) { const d = gap(q.at, [x, z]) - RING_RADIUS_M; if (d < 16) seen[kind]++; assert.ok(d >= least, q.id + ' is ' + d.toFixed(2) + ' m from ' + what); }
  };
  for (const key of new Set(SITES.flatMap((q) => [-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(q.at[0] + a, q.at[1] + b)))))) {
    const { trees, props } = cityThings(city, key);
    for (const t of [...trees, ...treesOf(city, key)]) keep('tree', 'a tree', t.x, t.z);
    for (const p of props) keep('prop', 'a ' + p.kind, p.x, p.z);
    for (const p of furnitureOf(city, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) { const a = u * EXTENT[p.kind][0], b = v * EXTENT[p.kind][1]; keep('furniture', 'a ' + p.kind, p.x + a * Math.cos(p.yaw) + b * Math.sin(p.yaw), p.z - a * Math.sin(p.yaw) + b * Math.cos(p.yaw)); }
    for (const p of shrubsOf(city, key)) keep('furniture', 'a shrub', p[0], p[2]);
    for (const p of signalsOf(city, key)) keep('lamp', 'a signal', p.x, p.z);
    for (const b of bedsOf(city, key)) for (let u = b.u0; u <= b.u1; u += 0.5) keep('furniture', 'a bed', b.f.x + b.f.rx * u + b.f.nx * (BED_GAP + BED_DEPTH), b.f.z + b.f.rz * u + b.f.nz * (BED_GAP + BED_DEPTH));
  }
  for (const p of campusLamps(city)) keep('lamp', 'a campus lamp', p.x, p.z);
  for (const r of city.data.roads) for (const p of polesOf(city, r)) keep('lamp', 'a pole', p.x, p.z);
  for (const p of world.points) keep('lamp', 'a ' + p.kind, p.position.x, p.position.z);
  assert.ok(seen.tree > 10 && seen.prop > 2 && seen.furniture > 5 && seen.lamp > 0, JSON.stringify(seen));
});

/** Modules that need the files of their models, a page or a build by Vite. What they put on the map is checked in 7, 10, 13 and 14. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

test('12. neighbours: nothing that any other module of the game draws near the ground reaches an item', async () => {
  const names = [...readFileSync(root + 'src/app/modules.ts', 'utf8').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), drew = new Set<string>();
  let met = 0;
  for (const name of names) {
    const scene = new Scene(), camera = new PerspectiveCamera(), idle = new Proxy({}, { get: () => () => () => undefined });
    // Culling must not hide anything from this test.
    camera.position.set(NaN, 20, NaN);
    const s = {
      world, scene, camera, environment: { night: 1, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 }, physics: new Proxy({}, { get: () => () => 1 }),
      assets: { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} },
      save: { read: () => ({ status: 'empty' }), write() {}, clear() {} }, events: idle, input: idle, places: idle, entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5,
    } as unknown as Services;
    let mod: GameModule;
    try {
      mod = ((await import(new URL('src/' + name + '/module.ts', ROOT).href)) as { createModule: ModuleFactory }).createModule(s);
      await mod.init();
    } catch (e) { assert.ok(NOT_HERE.has(name), name + ' does not start: ' + String(e)); continue; }
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!at) return;
      drew.add(name);
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((c, j) => c.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          const [a, b, c] = corners, x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          for (const q of SITES) {
            const [x, z] = q.at;
            if (x0 > x + 8 || x1 < x - 8 || z0 > z + 8 || z1 < z - 8) continue;
            met++;
            const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
            for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
              const r = n - u - w, px = (a.x * u + b.x * w + c.x * r) / n, pz = (a.z * u + b.z * w + c.z * r) / n, over = (a.y * u + b.y * w + c.y * r) / n - world.terrainHeight(px, pz);
              // Garlands and branches hang above, paint and puddles lie on the ground.
              if (over < 1.6 && over > 0.05) assert.ok(gap(q.at, [px, pz]) - RING_RADIUS_M >= 0.6, q.id + ' is ' + gap(q.at, [px, pz]).toFixed(2) + ' m from ' + o.name + ' of ' + name);
            }
          }
        }
      }
    });
    mod.dispose();
  }
  assert.ok(drew.size >= 30 && met > 20, drew.size + ' modules, ' + met + ' triangles near an item');
  for (const name of ['campus_monuments', 'campus_clocks', 'anam_cafe_patios', 'campus_bike_stations', 'campus_boards', 'campus_club_fair', 'campus_flora', 'campus_terraces', 'campus_cat_shelters', 'campus_history_walk', 'campus_busking']) assert.ok(drew.has('places/' + name), name + ' was asked');
});

interface Placed { readonly id?: string; readonly kind?: string; readonly x: number; readonly z: number }
test('13. props: signature props, V4 props, bike racks, patios, parked cars, statues and street furniture from model files stay 3.5 m away', () => {
  const lists: Record<string, readonly Placed[]> = {
    KU_SITES, V4_SITES, BIKE_STATIONS, PATIO_SITES, FLEET_SITES, HERO_STANDS, FRONT_STANDS, CHAMSARI_STANDS, BEOPHU_STANDS, HOSPITAL_PROPS, UMBRELLA_STAND_SITES, BUS_SHELTERS,
    TIGER_SITES: TIGER_SITES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), HERO_PROPS, PHOTO_FRAME_SITES, SPORTS_SITES,
    GATE_SITES: (GATE_SITES as readonly { id: string; origin: readonly number[] }[]).map((q) => ({ id: q.id, x: q.origin[0]!, z: q.origin[2]! })),
  };
  assert.deepEqual([KU_SITES.length, V4_SITES.length, BIKE_STATIONS.length, PATIO_SITES.length, HERO_PROPS.length, PHOTO_FRAME_SITES.length, TIGER_SITES.length], [14, 19, 6, 10, 21, 4, 10]);
  for (const [name, list] of Object.entries(lists)) {
    assert.ok(list.length > 0, name);
    for (const p of list) for (const q of SITES) { const d = gap(q.at, [p.x, p.z]); assert.ok(d >= 3.5, q.id + ' is ' + d.toFixed(2) + ' m from ' + name + ' ' + (p.id ?? p.kind ?? '')); }
  }
});

interface Named { readonly label: string; readonly at: P2 }
/** Everything outdoors that answers E, with every stop of whatever moves, and everybody a mission puts on the campus. */
function outdoorSpots(): Record<string, Named[]> {
  const found: Record<string, Named[]> = {};
  const put = (group: string, label: string, at: P2): void => { (found[group] ??= []).push({ label, at }); };
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  /** Takes every position of a data file, however deep it lies. */
  const walk = (group: string, label: string, v: unknown): void => {
    if (typeof v !== 'object' || v === null) return;
    if (Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(num)) put(group, label, [v[0]!, v.at(-1)!]);
    const { x, z } = v as { x?: unknown; z?: unknown };
    if (num(x) && num(z)) put(group, label, [x, z]);
    for (const [k, q] of Object.entries(v)) walk(group, label + '.' + k, q);
  };
  for (const name of ['map', 'activities', 'ku_activities', 'opening']) walk(name, name, readJson(name));
  const { events } = readJson('events/world_events') as { events: { id: string }[] };
  assert.equal(events.length, 48);
  for (const e of events) { const n = found.dynamic_events?.length ?? 0; walk('dynamic_events', e.id, e); assert.ok(found.dynamic_events!.length > n, e.id + ' has a place'); }
  for (const d of ['side', 'story']) for (const f of readdirSync(root + 'public/content/' + d)) if (f !== 'index.json') walk('missions', f, readJson(d + '/' + f.replace('.json', '')));
  const named: Record<string, readonly { id?: string; kind?: string; at: P2 }[]> = { world_interactions: allInteractionPoints(), JOB_SPOTS, PRESS_SITES, QUIZ_SPOTS, STOPS, SPORT_SPOTS, PICKUP_HUBS, DROP_SPOTS, habitats: allHabitatSpots(), TIGER_SITES, TIGER_BADGES, ANAM_12_LANDMARKS, SPEED_TRAPS: SPEED_TRAPS.map((q) => ({ id: q.id, at: q.pole })) };
  for (const [group, list] of Object.entries(named)) for (const p of list) put(group, p.id ?? p.kind ?? '', p.at);
  const placed: Record<string, readonly { id: string; x: number; z: number }[]> = { CAT_SHELTERS, HISTORY_SITES, BUSKING_SITES, BOOTH_SITES, BOARD_SITES, VIEW_SITES, STALL_SITES, BIKE_STATIONS, CLOCK_SITES, monuments: allCampusMonumentSites() };
  for (const [group, list] of Object.entries(placed)) for (const p of list) put(group, p.id, [p.x, p.z]);
  for (const c of COURSES) for (const at of [c.start, ...c.checkpoints.map((q) => q.at)]) put('COURSES', c.id, at);
  for (const [x, z, yaw] of BOARDS) put('map boards', 'map board', [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1]);
  for (const d of DOG_SPECS) for (const at of [d.home, ...d.patrol]) put('dogs', d.id, at);
  put('beojji', 'beojji', [BEOJJI_HOME.x, BEOJJI_HOME.z]);
  put('cheer', 'cheer spot', CHEER_SPOT);
  return found;
}

test('14. E spots: 5.5 m from every one outdoors, so that no two reaches overlap, all 40 street events and the hidden tigers among them', () => {
  const groups = outdoorSpots();
  assert.deepEqual(['CAT_SHELTERS', 'HISTORY_SITES', 'BUSKING_SITES', 'BOOTH_SITES', 'STALL_SITES', 'STOPS', 'VIEW_SITES', 'BOARD_SITES', 'SPORT_SPOTS'].map((k) => groups[k]!.length), [5, 6, 3, 6, STALL_SITES.length, STOPS.length, VIEW_SITES.length, BOARD_SITES.length, SPORT_SPOTS.length]);
  assert.equal(groups.PICKUP_HUBS!.length + groups.DROP_SPOTS!.length, 11);
  assert.ok(Object.values(groups).flat().length > 2000);
  // The widest reach among the others is 3 m.
  for (const list of Object.values(groups)) for (const e of list) for (const q of SITES) { const d = gap(q.at, e.at); assert.ok(d >= 5.5 && d >= PICK_RADIUS_M + 3, q.id + ' is ' + d.toFixed(2) + ' m from ' + e.label); }
});

test('15. E spots: 5.5 m from every one indoors as well, in the frames of the real buildings, and off their doors', async () => {
  const own = createWorld(file, navBuffer()), errors: string[] = [];
  const s = { world: own, hud: emptyHud(), entities: createEntityStore(), events: createEventBus(() => {}), input: createInput().port, environment: createEnvironment().port, scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(1).stream, save: createSave({ getItem: () => null, setItem: () => {}, removeItem: () => {} }), assets: { all: () => [], has: () => false, load: () => Promise.reject(new Error('no pictures here')), release: () => {} } } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w) => { errors.push(w); }).registry;
  const plain = {} as never, places: PlaceDefinition[] = [
    ...[posco, library].map((q) => poscoLib(s, plain, q).place), ...[future, samsung].map((q) => skSamsung(s, plain, q).place), ...HALLS.map((q) => createHall(s, plain, q).place), ...HANA_SITES.map((q) => hanaSci(s, plain, q).place),
    ...ANAM_SITES.map((q) => anamInterior(s, plain, q, null).place), ...HOUSES.map((q) => createHouse(s, plain, q).place), ...HOSPITAL_SITES.map((q) => hospital(s, plain, q).place),
  ];
  for (const p of places) s.places.register(p);
  const rooms = Object.entries(PLACES).flatMap(([id, plan]) => { const f = frameOf(s.places.get(id)!, plan.ref)!; return plan.spots.map((q): Named => ({ label: 'room:' + q.id, at: inFrame(f, q.at[0], q.at[2]) as P2 })); });
  const npc = createNpcInteractions(s, { headless: true });
  await npc.init();
  const indoor = npcInteractionsOf(s)!.indoor.resolvedSpots().map((q): Named => ({ label: q.id, at: [q.x, q.z] }));
  assert.ok(rooms.length > 0 && indoor.length >= 12);
  for (const e of [...rooms, ...indoor]) for (const q of SITES) assert.ok(gap(q.at, e.at) >= 5.5, q.id + ' is ' + gap(q.at, e.at).toFixed(2) + ' m from ' + e.label);
  for (const p of places) for (const a of p.anchors) if (a.kind === 'door') for (const q of SITES) assert.ok(gap(q.at, [a.position.x, a.position.z]) >= 4, q.id + ' is at the door ' + a.id);
  npc.dispose();
  assert.deepEqual(errors, []);
});

const wayTo = (q: Site, from: P2 = [0, 0]) => world.route({ x: from[0], y: 0, z: from[1] }, { x: q.at[0], y: 0, z: q.at[1] }, 'walk');
test('16. on foot: a walking route leads from the main gate to every item, and its last stretch is open ground', () => {
  for (const q of SITES) {
    const path = wayTo(q), end = path?.at(-1);
    assert.ok(path && end && gap([end.x, end.z], q.at) <= 1.5, 'no way to ' + q.id);
    const last = path.findLast((p) => gap([p.x, p.z], q.at) > 1.2)!, y = world.ground(last.x, last.z)!.y;
    assert.ok(openWay(world, { x: last.x, y, z: last.z }, { x: q.at[0], y: 0, z: q.at[1] }), q.id + ' is shut off from the path at ' + last.x.toFixed(1) + ', ' + last.z.toFixed(1));
  }
});

// ---- a running game

interface RigOptions { progress?: Record<string, number>; storage?: Map<string, string> }
async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], paid: { delta: number; reason: string }[] = [], colliders: string[] = [], writes = { n: 0 };
  const random = createRandom(4242), input = createInput(), entities = createEntityStore(), environment = createEnvironment();
  const fail = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.stack : String(e))); };
  const events = createEventBus(fail);
  const none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not here'); } }) as T;
  const save = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { writes.n++; storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  const s = {
    world, physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events, input: input.port,
    assets: none('assets'), places: null, quality: createQuality('low'), save, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  if (save.read().status === 'empty') {
    save.write({
      version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 720,
      player: { position: { x: 0, y: world.ground(0, 0)!.y, z: 0 }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
      missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet }, collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
    });
  }
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s);
  const module = createCampusLostAndFound(s), mute = { headless: true, audioContext: null };
  const drift = createAnamDriftZones(s, mute);
  // The order of src/app/modules.ts.
  const modules: GameModule[] = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))),
    createCampusSports(s, mute), createWorldInteractions(s, mute), createNpcInteractions(s, { headless: true }), drift, createCampusCodex(s), createCampusJobs(s, mute),
    createCampusShuttleTravel(s, mute), createCampusRunningClub(s, mute), createCampusQuiz(s, { headless: true }), createAnamDeliveryExpress(s, mute), createCampusHiddenTigers(s, { createContext: () => null }), module, player.module, cam.module,
  ];
  const loop = createLoop(modules, {
    beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); },
  });
  await physics.init();
  const { addStatic } = s.physics;
  s.physics.addStatic = (...a) => { colliders.push(a[0]); return addStatic.apply(s.physics, a); };
  for (const m of modules) if (m !== physics) await m.init();
  player.control.spawn({ x: 0, y: world.ground(0, 0)!.y + 0.02, z: 0 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  loop.runTicks(3);
  const live = () => campusLostAndFoundOf(s)!, game = live().finds.game!;
  assert.ok(game, 'the module has found the running game');
  // The street events come and go by chance and have tests of their own.
  directorOf(s)!.closed = () => 'season';

  const me = () => entities.get(entities.playerId)!;
  const run = (seconds: number): void => { loop.runTicks(Math.round(seconds * 60)); };
  const go = (x: number, z: number): void => {
    const p = { x, y: world.ground(x, z)!.y + 0.02, z };
    s.physics.character(entities.playerId)!.teleport(p, 0);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
    loop.runTicks(4);
  };
  const at = (q: Site, off = 1): void => { go(q.at[0] + off, q.at[1]); };
  const tap = (): void => { input.port.inject('interact', 1, 1); loop.runTicks(3); };
  const seat = (archetype: ArchetypeKey, x: number, z: number): EntityId => { const id = game.body.spawnVehicle(archetype, x, z, 0); loop.runTicks(20); game.body.sit(id); loop.runTicks(20); return id; };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  const draw = (dt = 1 / 60): void => { module.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); };
  return {
    s, game, loop, storage, errors, paid, colliders, writes, module, drift, cam, me, run, go, at, tap, seat, stored, draw,
    get live() { return live(); }, get finds() { return live().finds; }, get system() { return live().system; },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    /** Whether the prompt on the screen belongs to this module. */
    offered: (): boolean => LOST_ITEMS.some((q) => promptOf(q) === s.hud.prompt?.text),
    toasts: (): string[] => s.hud.toasts.map((t) => t.title),
    earned: (reason: string): number[] => paid.filter((p) => p.reason === reason).map((p) => p.delta),
    find: (q: Site): void => { at(q); assert.equal(s.hud.prompt?.text, promptOf(q), q.id); tap(); },
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> {
  const r = await setup(o);
  try { await f(r); } finally { r.end(); }
}

/** Puts a value in the place of a property and gives back what was there. */
const set = (o: object, k: string, v: unknown): (() => void) => { const had = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { get: () => v, configurable: true }); return () => { if (had) Object.defineProperty(o, k, had); else delete (o as Record<string, unknown>)[k]; }; };

function swap(name: string, value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => { if (had) Object.defineProperty(globalThis, name, had); else delete (globalThis as Record<string, unknown>)[name]; };
}
/** A page on which one element may be open: whatever selector mentions it finds it. */
function fakePage() {
  const state = { open: null as string | null };
  const page = Object.assign(new EventTarget(), { hidden: false, pointerLockElement: null, hasFocus: () => true, querySelector: (q: string) => (state.open !== null && q.includes(state.open) ? {} : null), querySelectorAll: () => [], getElementById: () => null });
  return { page, state, restore: swap('document', page) };
}

test('17. real legs: along the footpaths with keys and physics the player reaches every thing, and E picks it up', async () => {
  await withRig({}, (r) => {
    for (const q of SITES) {
      const path = wayTo(q)!;
      let from = path.length - 1;
      for (let far = 0; from > 0 && far < 30; from--) far += gap([path[from]!.x, path[from]!.z], [path[from - 1]!.x, path[from - 1]!.z]);
      r.go(path[from]!.x, path[from]!.z);
      assert.notEqual(r.prompt(), promptOf(q), q.id + ' is out of reach at the start');
      let i = from, ticks = 0;
      while (r.prompt() !== promptOf(q) && ticks < 60 * 60) {
        const p = r.me().position;
        while (i < path.length - 1 && gap([path[i]!.x, path[i]!.z], [p.x, p.z]) < 1) i++;
        r.cam.rig.yaw = Math.atan2(p.x - path[i]!.x, p.z - path[i]!.z);
        r.s.input.inject('moveForward', 1, 1);
        r.loop.runTicks(1);
        ticks++;
      }
      const { x, z } = r.me().position;
      assert.equal(r.prompt(), promptOf(q), q.id + ': stuck ' + gap([x, z], q.at).toFixed(1) + ' m away at ' + x.toFixed(1) + ', ' + z.toFixed(1));
      r.tap();
      assert.equal(r.finds.last!.item.id, q.id);
    }
    assert.equal(r.finds.count, 10);
  });
});

test('18. prompt: E is offered within 2.5 m on the same floor, not beyond, and no mark on the map gives a lost thing away', async () => {
  await withRig({}, (r) => {
    for (const q of SITES) {
      r.at(q, 2.4);
      assert.deepEqual(r.s.hud.prompt, { key: 'E', text: q.name + ' 줍기' }, q.id);
      r.at(q, 2.65);
      assert.equal(r.offered(), false, q.id + ' at 2.65 m');
      assert.ok(!r.s.hud.markers.some((m) => m.id.startsWith('lost_found') || gap([m.position.x, m.position.z], q.at) < 5), q.id);
    }
    r.at(card);
    r.s.entities.mutate(r.s.entities.playerId, 'physics', (e) => { e.position = { ...e.position, y: e.position.y + 5 }; });
    assert.equal(r.finds.collect(card.index), null, 'another floor');
    r.go(0, 0);
    r.tap();
    assert.deepEqual([r.finds.mask, r.finds.collect(card.index), r.finds.collect(-1), r.finds.collect(99), r.finds.collect(NaN)], [0, null, null, null, null]);
  });
});

test('19. find: mark, 1,500 won and save in one go, a notice with the thanks, and never twice, not even after a reload', async () => {
  const storage = new Map<string, string>(), book = siteOf('economics_book');
  await withRig({ storage }, (r) => {
    const before = r.writes.n;
    r.find(card);
    const { progress, player } = r.stored(), toast = r.s.hud.toasts.at(-1)!;
    assert.deepEqual([progress[FOUND_KEY], player.money, r.earned(FIND_REASON), r.earned(COMPLETE_REASON), r.writes.n - before], [1, r.game.g.money, [1500], [], 1]);
    assert.deepEqual([toast.title, toast.body, toast.tone], ['고대 학생증 주인 찾기 완료 (1/10)', card.ownerReply + ' 사례금 ₩1,500', 'good']);
    for (let i = 0; i < 3; i++) { r.at(card); assert.equal(r.offered(), false); r.tap(); }
    assert.equal(r.finds.collect(card.index), null);
    r.find(book);
    assert.deepEqual([r.earned(FIND_REASON), r.finds.mask, r.finds.title, r.toasts().at(-1)], [[1500, 1500], 0b101, null, '경제학원론 전공책 주인 찾기 완료 (2/10)']);
    assert.equal(r.stored().progress[TIGER_KEY] ?? 0, 0, 'the record of the hidden tigers is left alone');
  });
  await withRig({ storage }, (r) => {
    assert.deepEqual([r.finds.mask, r.finds.count], [0b101, 2]);
    for (const q of [card, book]) { r.at(q); assert.equal(r.offered(), false); r.tap(); }
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON)], [[], []]);
  });
});

test('20. all ten: the bonus of 5,000 won and the title arrive once, and a reload neither pays nor offers anything again', async () => {
  const storage = new Map<string, string>();
  await withRig({ storage }, (r) => {
    // Out of order, so that the last one is not the last of the catalogue.
    for (const q of [...SITES].reverse()) { assert.deepEqual([r.earned(COMPLETE_REASON), r.finds.title], [[], null]); r.find(q); }
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON), r.finds.title], [Array(10).fill(1500), [5000], '안암의 수호천사']);
    assert.deepEqual([r.stored().progress[FOUND_KEY], r.stored().player.money], [1023, 1000 + r.paid.reduce((n, p) => n + p.delta, 0)]);
    const last = r.s.hud.toasts.at(-1)!;
    assert.ok(last.title.includes(LOST_FOUND_TITLE) && last.body.includes('₩5,000') && r.toasts().at(-2)!.endsWith('(10/10)'));
    assert.equal(r.toasts().filter((t) => t.includes(LOST_FOUND_TITLE)).length, 1);
    for (const q of SITES) { r.at(q); r.tap(); assert.equal(r.finds.collect(q.index), null); }
    assert.deepEqual([r.earned(FIND_REASON).length, r.earned(COMPLETE_REASON)], [10, [5000]]);
  });
  await withRig({ storage }, (r) => {
    for (const q of SITES) { r.at(q); assert.equal(r.offered(), false); r.tap(); }
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON), r.finds.count, r.finds.title], [[], [], 10, LOST_FOUND_TITLE]);
    r.draw();
    assert.equal(r.system.drawCalls, 0);
  });
});

test('21. pay: a lucky day of the game adds its tenth, and the notices name what arrived', async () => {
  await withRig({ progress: { luckUntilDay: 9, 'statue.met': 1, [FOUND_KEY]: ALL_FOUND & ~1 } }, (r) => {
    r.find(card);
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON), r.finds.last!.paid, r.finds.last!.bonus], [[1650], [5500], 1650, 5500]);
    assert.ok(r.s.hud.toasts.at(-1)!.body.includes('₩5,500') && r.s.hud.toasts.at(-2)!.body.includes('₩1,650'));
  });
});

test('22. damaged save: a value no game could have written counts as nothing found and is replaced by the next find', async () => {
  for (const bad of [1024, 1023 | 2048, 5000, 2.5, 1e12]) await withRig({ progress: { [FOUND_KEY]: bad } }, (r) => {
    assert.deepEqual([r.finds.mask, r.finds.count, r.finds.title], [0, 0, null], String(bad));
    r.find(card);
    assert.deepEqual([r.stored().progress[FOUND_KEY], r.earned(FIND_REASON), r.earned(COMPLETE_REASON)], [1, [1500], []]);
  });
  // The save port refuses these, but a running game may hold them.
  await withRig({}, (r) => {
    for (const bad of [NaN, -3, -1023, Infinity, '1023', null]) {
      (r.game.g.progress as Record<string, unknown>)[FOUND_KEY] = bad;
      r.draw();
      assert.deepEqual([r.finds.mask, r.live.api.foundCount, r.live.api.title], [0, 0, null], String(bad));
    }
    r.find(card);
    assert.equal(r.stored().progress[FOUND_KEY], 1);
  });
});

test('23. guards: missions, timers, chases, talks, seats and every other activity hold a thing back, and it is there again afterwards', async () => {
  await withRig({}, (r) => {
    const { s, game } = r, me = s.entities.playerId, npc = npcInteractionsOf(s)!;
    const cases: [string, string, () => () => void][] = [
      ['mission', 'mission', () => set(game.missions, 'running', 'race')], ['timer', 'mission', () => set(s.hud, 'timer', { label: 'x', remainingS: 9, warnBelowS: 3 })], ['opening', 'mission', () => set(game.opening, 'running', true)],
      ['warning', 'pursuit', () => set(game.warning, 'level', 1)], ['chase', 'pursuit', () => set(s.sim, 'pursuit', { state: 'chasing', escape: 0 })],
      ['street event', 'event', () => set(directorOf(s)!, 'current', {})], ['KU game', 'event', () => set(kuManagerOf(s)!, 'active', {})], ['job', 'event', () => set(campusJobsOf(s)!.jobs, 'routine', { kind: 'study' })],
      ['sport', 'event', () => set(campusSportsOf(s)!, 'active', 'hoops')], ['shuttle', 'event', () => set(campusShuttleOf(s)!, 'phase', { kind: 'map' })], ['quiz', 'event', () => set(campusQuizOf(s)!.quiz, 'round', {})],
      ['running club', 'event', () => set(campusRunningClubOf(s)!, 'run', {})], ['delivery', 'delivery', () => set(anamDeliveryOf(s)!.delivery, 'active', {})],
      ['talk', 'busy', () => set(npc.talk, 'activeSession', {})], ['karaoke', 'busy', () => set(npc.indoor, 'isKaraokeActive', true)], ['seat', 'busy', () => set(worldInteractionsOf(s)!.seats, 'sitting', true)],
      ['codex', 'menu', () => set(campusCodexOf(s)!, 'api', { isOpen: true })], ['pause', 'menu', () => set(s.hud, 'screen', 'paused')], ['map', 'menu', () => set(s.hud, 'screen', 'map')], ['title', 'menu', () => set(s.hud, 'screen', 'title')],
      ['held', 'held', () => set(game.body, 'frozen', true)],
      ['down', 'downed', () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 5; }); return () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 0; }); }; }],
    ];
    r.at(card);
    for (const [name, why, on] of cases) {
      assert.equal(lostFoundBlockOf(s, game), null, 'before ' + name);
      assert.ok(game.sandbox.offers().actions.some((a) => a.id === 'lost_found:student_card'), 'offered before ' + name);
      const undo = on();
      try {
        assert.equal(lostFoundBlockOf(s, game), why, name);
        assert.ok(!game.sandbox.offers().actions.some((a) => a.id.startsWith('lost_found:')), name + ' leaves no offer');
        assert.equal(r.finds.collect(card.index), null, name);
      } finally { undo(); }
    }
    assert.deepEqual([r.finds.mask, r.paid.length], [0, 0]);
    r.run(0.1);
    r.find(card);
  });
});

test('24. drift zones: a real run holds a thing back through its vehicle, and getting out ends the run', async () => {
  await withRig({}, (r) => {
    const { s } = r, gate = DRIFT_COURSES[0]!.gates[0], id = r.seat('sedan', gate.x, gate.z), dt = 1 / 60;
    const put = (x: number, z: number): void => { s.entities.mutate(id, 'physics', (e) => { e.position = { x, y: s.world.ground(gate.x, gate.z)!.y + 0.4, z }; }); r.drift.tick!.resolve!({ tick: 0, dt, timeS: 0 }); };
    for (const ahead of [-1, 1]) put(gate.x + gate.inX * ahead, gate.z + gate.inZ * ahead);
    assert.notEqual(r.drift.run, null, 'the course has begun');
    assert.equal(lostFoundBlockOf(s, r.game), 'vehicle');
    assert.equal(r.finds.collect(card.index), null);
    r.game.body.vacate(id);
    r.drift.tick!.resolve!({ tick: 0, dt, timeS: 0 });
    assert.deepEqual([r.drift.run, r.drift.lastCancel], [null, 'onfoot']);
    r.go(card.x + 1, card.z);
    assert.equal(r.prompt(), promptOf(card));
  });
});

test('25. cards: open boards, panels, phones and cameras on the page hold a thing back too', async () => {
  await withRig({}, (r) => {
    r.at(card);
    const p = fakePage();
    try {
      for (const cls of ['.cb-card', '.cf-card', '.hw-card', '.cv-root', '.cs-root:not([hidden])', '.pa-drawer.on', '.ni-card', '.ccx-panel', '#ui.pa-photo-active']) {
        p.state.open = cls;
        assert.notEqual(lostFoundBlockOf(r.s, r.game), null, cls);
        assert.equal(r.finds.collect(card.index), null, cls);
      }
      p.state.open = null;
      assert.equal(lostFoundBlockOf(r.s, r.game), null);
    } finally { p.restore(); }
  });
});

test('26. yielding: whoever else answers E at this spot goes first, and the key belongs to the prompt on the screen', async () => {
  await withRig({}, async (r) => {
    const { sandbox } = r.game, spot = { id: 'other', at: [card.x + 2, card.z] as const, radius: 3, text: (): string | null => '다른 일', act: (): void => { other++; } };
    let other = 0;
    // The other module lies below: it wrapped the offers earlier.
    r.module.dispose();
    const before = sandbox.offers;
    sandbox.offers = () => { const b = before.call(sandbox); return { markers: b.markers, actions: [...b.actions, spot] }; };
    await r.module.init();
    r.at(card);
    assert.equal(r.prompt(), '다른 일');
    r.tap();
    assert.deepEqual([other, r.finds.mask], [1, 0]);
    spot.text = () => null;
    r.run(0.1);
    assert.equal(r.prompt(), promptOf(card), 'silent spots do not count');
    const action = sandbox.offers().actions.find((a) => a.id === 'lost_found:student_card')!;
    for (const words of ['다른 안내', promptOf(muffler), TIGER_PROMPT]) { r.s.hud.prompt = { key: 'E', text: words }; action.act(); assert.equal(r.finds.mask, 0, words); }
    r.s.hud.prompt = null;
    action.act();
    assert.equal(r.finds.mask, 0);
    r.s.hud.prompt = { key: 'E', text: promptOf(card) };
    action.act();
    assert.equal(r.finds.mask, 1);
  });
});

test('27. hidden tigers: both collections run side by side, and one key press serves only one of them', async () => {
  await withRig({}, (r) => {
    const tiger = TIGER_SITES[0]!;
    r.go(tiger.at[0] + 1, tiger.at[1]);
    assert.equal(r.prompt(), TIGER_PROMPT);
    r.tap();
    assert.deepEqual([campusHiddenTigersOf(r.s)!.tigers.count, r.finds.count, r.earned(FIND_REASON)], [1, 0, []]);
    r.find(card);
    assert.deepEqual([campusHiddenTigersOf(r.s)!.tigers.count, r.finds.count], [1, 1]);
    const { progress } = r.stored();
    assert.deepEqual([progress[TIGER_KEY], progress[FOUND_KEY]], [1, 1]);
  });
});

test('28. vehicles: nothing is offered in one, and after getting out and stepping away from it the thing can be picked up', async () => {
  await withRig({}, (r) => {
    const id = r.seat('scooter', card.x - 1.4, card.z);
    assert.deepEqual([lostFoundBlockOf(r.s, r.game), r.finds.collect(card.index), r.offered()], ['vehicle', null, false]);
    r.game.body.vacate(id);
    r.go(card.x + 1.6, card.z);
    assert.equal(r.prompt(), promptOf(card), 'a parked scooter is no hindrance');
    r.tap();
    assert.deepEqual([r.finds.count, r.me().vehicle], [1, null]);
  });
});

test('29. posts: the post about a thing appears once within 24 m, not over another notice, not while something else goes on, and never for found things', async () => {
  await withRig({ progress: { [FOUND_KEY]: 1 << muffler.index } }, (r) => {
    const posts = (): string[] => r.s.hud.toasts.filter((t) => t.title.startsWith('에타 분실물 제보')).map((t) => t.body);
    // The street events announce themselves here as well.
    r.game.voice.clear();
    r.go(card.x, card.z + POST_RADIUS_M + 1);
    r.run(2);
    assert.deepEqual(posts(), []);
    const undo = set(r.game.missions, 'running', 'race');
    r.game.missions.tick = () => {};
    r.go(card.x + 4, card.z);
    r.finds.tick(1);
    undo();
    delete (r.game.missions as unknown as Record<string, unknown>).tick;
    assert.deepEqual(posts(), []);
    r.game.voice.clear();
    r.game.voice.toast('다른 알림', '먼저 온 소식', 'info', 2);
    r.run(1);
    assert.deepEqual(posts(), [], 'another notice goes first');
    r.run(2);
    assert.deepEqual(posts(), [card.hint]);
    assert.ok(r.s.hud.toasts.length <= 3);
    r.run(8);
    assert.deepEqual(posts(), [], 'it goes by itself');
    r.go(0, 200); r.run(1);
    r.go(card.x + 4, card.z); r.run(3);
    assert.deepEqual(posts(), [], 'once in a session');
    r.go(muffler.x + 4, muffler.z); r.run(3);
    assert.deepEqual(posts(), [], 'found before');
  });
});

// ---- scene

test('30. scene: one group at the origin, two instanced meshes, no light, no collider, and shadows are received but not cast', async () => {
  await withRig({}, (r) => {
    const { root: group, items, rings } = r.system;
    assert.deepEqual([group.name, group.parent, group.position.toArray(), group.scale.toArray(), group.children.length, MAX_DRAW_CALLS], ['campus_lost_and_found', r.s.scene, [0, 0, 0], [1, 1, 1], 2, 2]);
    let lights = 0, meshes = 0;
    group.traverse((o) => { if ((o as { isLight?: boolean }).isLight) lights++; if (o instanceof Mesh) { meshes++; assert.deepEqual([o.castShadow, o.receiveShadow], [false, true], o.name); } });
    assert.deepEqual([lights, meshes], [0, 2]);
    for (const m of [items, rings]) assert.ok(m instanceof InstancedMesh && m.instanceMatrix.count === 10 && m.geometry.groups.length === 0 && !Array.isArray(m.material), m.name);
    assert.ok(items.material instanceof MeshStandardNodeMaterial && !items.material.transparent && rings.material instanceof MeshBasicNodeMaterial && !rings.material.depthWrite);
    assert.ok(!r.colliders.some((c) => /lost/.test(c)));
    for (const f of readdirSync(OWN)) assert.doesNotMatch(readFileSync(OWN + f, 'utf8'), /PointLight|SpotLight|addStatic|castShadow = true|createElement|innerHTML|Math\.random|Date\.now|performance\.now/, f);
    for (const q of SITES) { r.s.camera.position.set(q.x, 5, q.z); r.draw(); assert.ok(r.system.drawCalls > 0 && r.system.drawCalls <= 2, q.id); }
  });
});

/** Words that WGSL keeps for itself. The names of attributes end up in the shader unchanged, and one of these makes the whole shader fail. */
const WGSL_RESERVED = new Set(('NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile compile_fragment concept const_cast '
  + 'consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough filter final finally friend from fxgroup get goto groupshared highp impl implements import '
  + 'inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset partial '
  + 'pass patch pixelfragment precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super target '
  + 'template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield '
  + 'alias break case const const_assert continue continuing default diagnostic discard else enable false fn for if let loop override requires return struct switch true var while').split(' '));
test('31. WebGPU: at most eight vertex buffers for a mesh, those of the motion vectors included, and no attribute is named with a word that WGSL reserves', () => {
  const { system } = bench();
  assert.ok(WGSL_RESERVED.has('trait') && WGSL_RESERVED.size > 150);
  for (const m of [system.items, system.rings]) {
    // One buffer for the matrices of this frame and one for those of the last.
    const buffers = new Set(Object.values(m.geometry.attributes)).size + 2;
    assert.ok(buffers <= 8, m.name + ' needs ' + buffers + ' vertex buffers');
    for (const name of Object.keys(m.geometry.attributes)) assert.ok(!WGSL_RESERVED.has(name) && /^[a-z][A-Za-z0-9]*$/.test(name), name);
  }
  assert.ok(system.items.geometry.getAttribute('lostWhich') === system.which && system.which.isInstancedBufferAttribute && system.which.count === 10);
  system.dispose();
});

test('32. culling: a thing is drawn up to 80 m from the camera on the ground plane, whatever the height, and each instance carries its own number', () => {
  const { system } = bench(), { x, z } = muffler, bit = 1 << muffler.index, m = new Matrix4(), p = new Vector3();
  show(system, 0.016, x, z - 79.9, 0, 0); assert.deepEqual([system.shown, system.drawCalls, system.items.count, system.rings.count], [bit, 2, 1, 1]);
  show(system, 0.016, x, z - 80.1, 0, 0); assert.deepEqual([system.shown, system.drawCalls, system.items.visible, system.rings.visible], [0, 0, false, false]);
  show(system, 0.016, NaN, z, 0, 0); assert.equal(system.drawCalls, 0);
  let several = 0;
  for (let i = 0; i < 600; i++) {
    const cx = -900 + (i % 30) * 37, cz = -600 + Math.floor(i / 30) * 60;
    show(system, 0.016, cx, cz, 0, 0);
    const want = SITES.filter((q) => gap(q.at, [cx, cz]) <= 80);
    assert.equal(system.shown, want.reduce((n, q) => n | (1 << q.index), 0));
    assert.deepEqual([system.items.count, system.rings.count], [want.length, want.length]);
    if (want.length > 1) several++;
    want.forEach((q, k) => {
      assert.equal(system.which.getX(k), q.index);
      for (const mesh of [system.items, system.rings]) { mesh.getMatrixAt(k, m); p.setFromMatrixPosition(m); assert.ok(gap([p.x, p.z], q.at) < 1e-3, mesh.name); }
    });
  }
  assert.ok(several > 0, 'more than one thing at a time');
  system.dispose();
});

test('33. found: the thing leaves the scene with the very next frame, ring included, and the others stay', async () => {
  await withRig({}, (r) => {
    const q = siteOf('earbuds_case'), other = siteOf('tiger_keyring'), eye = (): void => { r.s.camera.position.set((q.x + other.x) / 2, 9, (q.z + other.z) / 2 + 20); r.draw(); };
    eye();
    assert.ok((r.system.shown & (1 << q.index)) && (r.system.shown & (1 << other.index)));
    const n = r.system.items.count;
    r.find(q);
    eye();
    assert.equal(r.system.shown & (1 << q.index), 0);
    assert.ok(r.system.shown & (1 << other.index));
    assert.deepEqual([r.system.items.count, r.system.rings.count], [n - 1, n - 1]);
    for (let k = 0; k < n - 1; k++) assert.notEqual(r.system.which.getX(k), q.index);
  });
});

test('34. frames: 200,000 of them leave nothing on the heap and send no matrices while nothing changes', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  await withRig({}, (r) => {
    const frame = { frameDt: 1 / 60, alpha: 1, tick: 0 }, animate = r.module.frame!.animate!;
    r.s.camera.position.set(card.x + 6, 9.21, card.z + 3);
    const play = (n: number): void => { for (let i = 0; i < n; i++) animate(frame); };
    play(50_000);
    assert.equal(r.system.drawCalls, 2);
    const { version } = r.system.items.instanceMatrix;
    collect();
    const before = process.memoryUsage().heapUsed;
    play(200_000);
    const grown = process.memoryUsage().heapUsed - before;
    assert.ok(grown < 200_000, (grown / 200_000).toFixed(2) + ' bytes for each frame');
    assert.equal(r.system.items.instanceMatrix.version, version);
  });
});

test('35. odd frame times, darkness and camera places do no harm', () => {
  const { system } = bench();
  for (const dt of [NaN, -5, Infinity, 1e9, 0, 0.016]) for (const night of [NaN, -1, 7, 0.4]) {
    show(system, dt, card.x, card.z, night, 0);
    assert.ok([...system.items.instanceMatrix.array, ...system.rings.instanceMatrix.array].every(Number.isFinite));
    assert.equal(system.drawCalls, 2);
  }
  system.dispose();
});

test('36. models: ten small things of their own shape inside the ring, with outward faces, crimson and ivory among the colours', () => {
  const g = itemsGeometry(), p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color'), t = g.getAttribute('lostTrait');
  assert.deepEqual([n.count, c.count, t.count, p.count % 3], [p.count, p.count, p.count, 0]);
  assert.ok(p.count / 3 < 12_000, p.count / 3 + ' triangles');
  for (const a of [p, n, c, t]) assert.ok([...a.array].every(Number.isFinite));
  const seen = Array.from({ length: ITEM_TOTAL }, () => ({ faces: 0, reach: 0, low: Infinity, high: -Infinity, volume: 0, colours: new Set<string>() }));
  const [a, b, d] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    const q = seen[t.getX(i)]!;
    q.faces++;
    [a, b, d].forEach((v, k) => {
      v.fromBufferAttribute(p, i + k);
      assert.equal(t.getX(i + k), t.getX(i), 'a face belongs to one thing');
      assert.ok(t.getY(i + k) >= 0 && t.getY(i + k) <= 1 && t.getZ(i + k) > 0 && t.getZ(i + k) <= 1);
      assert.ok(Math.abs(Math.hypot(n.getX(i + k), n.getY(i + k), n.getZ(i + k)) - 1) < 1e-3, 'a face without a direction');
      q.reach = Math.max(q.reach, Math.hypot(v.x, v.z)); q.low = Math.min(q.low, v.y); q.high = Math.max(q.high, v.y);
    });
    q.volume += a.dot(b.clone().cross(d)) / 6;
    q.colours.add([c.getX(i), c.getY(i), c.getZ(i)].map((v) => v.toFixed(3)).join());
  }
  seen.forEach((q, i) => {
    const { id } = LOST_ITEMS[i]!;
    assert.ok(q.faces >= 150 && q.colours.size >= 2 && q.volume > 0, id + ' has ' + q.faces + ' faces');
    assert.ok(q.reach <= RING_RADIUS_M && q.reach >= 0.2, id + ' reaches ' + q.reach.toFixed(2) + ' m');
    assert.ok(q.low > -0.03 && q.low < 0.01 && q.high > 0.06 && q.high < 0.6, id + ' from ' + q.low.toFixed(3) + ' to ' + q.high.toFixed(3) + ' m');
  });
  assert.equal(new Set(seen.map((q) => q.faces + ':' + q.high.toFixed(3))).size, 10);
  const ring = ringGeometry(), at = ring.getAttribute('position');
  for (let i = 0; i < at.count; i++) assert.ok(Math.hypot(at.getX(i), at.getZ(i)) <= RING_RADIUS_M + 1e-6 && at.getY(i) > 0 && at.getY(i) <= GLINT_TOP_M, 'no pillar and no beacon');
  g.dispose(); ring.dispose();
});

// ---- life of the module

test('37. window.__campusLostAndFound: shows the state, takes no changes and leaves with the module', async () => {
  const win = new EventTarget() as EventTarget & { __campusLostAndFound?: CampusLostAndFoundAPI }, restore = swap('window', win);
  try {
    await withRig({ progress: { [FOUND_KEY]: 6 } }, (r) => {
      const api = win.__campusLostAndFound!;
      assert.deepEqual(Object.keys(api).sort(), ['foundCount', 'foundMask', 'items', 'title', 'total']);
      assert.deepEqual([api.foundCount, api.total, api.foundMask, api.title, api.items.length], [2, 10, 6, null, 10]);
      assert.deepEqual(api.items.map((q) => q.found), LOST_ITEMS.map((q) => q.index === 1 || q.index === 2));
      for (const f of [() => { (api as { foundCount: number }).foundCount = 9; }, () => { (api as { extra?: number }).extra = 1; }, () => { (api.items as unknown[]).push(1); }, () => { (api.items[0] as { found: boolean }).found = true; }]) assert.throws(f, TypeError);
      r.find(card);
      assert.deepEqual([api.foundCount, api.foundMask, api.items[0]!.found], [3, 7, true]);
      r.module.dispose();
      assert.equal('__campusLostAndFound' in win, false);
    });
  } finally { restore(); }
});

test('38. end: dispose twice frees every geometry and material exactly once, the offers are as before, and the module can start again', async () => {
  await withRig({}, async (r) => {
    const { system } = r.live, freed = new Map<string, number>();
    for (const m of [system.items, system.rings]) for (const [what, o] of [['geometry', m.geometry], ['material', m.material as MeshStandardNodeMaterial]] as const) (o as BufferGeometry).addEventListener('dispose', () => { const k = m.name + '.' + what; freed.set(k, (freed.get(k) ?? 0) + 1); });
    r.s.camera.position.set(card.x, 5, card.z);
    r.draw();
    r.at(card);
    r.module.dispose();
    r.module.dispose();
    system.dispose();
    assert.deepEqual([[...freed.values()], system.root.parent, system.drawCalls, system.root.children.length, campusLostAndFoundOf(r.s)], [[1, 1, 1, 1], null, 0, 0, null]);
    show(system, 1, card.x, card.z, 0, 0);
    r.draw();
    r.run(0.1);
    assert.equal(r.offered(), false);
    for (let k = 0; k < 3; k++) { await r.module.init(); r.run(0.1); }
    assert.equal(r.prompt(), promptOf(card));
    assert.equal(r.s.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
    assert.equal(r.game.sandbox.offers().actions.filter((a) => a.id.startsWith('lost_found:')).length, 1);
    r.module.dispose();
    const bare = r.game.sandbox.offers;
    await r.module.init();
    r.run(0.1);
    assert.notEqual(r.game.sandbox.offers, bare);
    r.module.dispose();
    assert.equal(r.game.sandbox.offers, bare, 'no layer is left around the offers');
  });
});

test('39. title and reset: before the game has read its save the stored finds count, so found things never flash up', async () => {
  const progress = { [FOUND_KEY]: 1 }, scene = new Scene(), camera = new PerspectiveCamera();
  camera.position.set(card.x, 5, card.z);
  const s = { world, scene, camera, hud: emptyHud(), environment: { night: 0 }, entities: createEntityStore(), save: { read: () => ({ status: 'ok', save: { progress } }) } } as unknown as Services;
  const module = createCampusLostAndFound(s);
  await module.init();
  module.frame!.animate!({ frameDt: 0.016, alpha: 1, tick: 0 });
  assert.equal(campusLostAndFoundOf(s)!.system.shown & 1, 0);
  module.dispose();
  await withRig({}, (r) => {
    r.find(card);
    r.module.reset!(1);
    assert.deepEqual([r.finds.game, r.finds.mask, r.finds.last], [null, 1, null]);
    r.run(0.1);
    assert.deepEqual([r.finds.mask, r.finds.game === r.game], [1, true]);
    r.at(muffler);
    assert.equal(r.prompt(), promptOf(muffler));
  });
});

// ---- wiring

test('40. wiring: the patch registers the module between campusHiddenTigers and city, and its group with the progressive warm-up', () => {
  const patch = readFileSync(root + PATCH, 'utf8'), modules = readFileSync(root + 'src/app/modules.ts', 'utf8'), warmup = readFileSync(root + 'src/render/detail_warmup.ts', 'utf8');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts', 'src/render/detail_warmup.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1));
  const added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [4, 2]);
  assert.equal(added[0], "import { createModule as campusLostAndFound } from '../gameplay/campus_lost_and_found/module.ts';");
  assert.equal(added[1], removed[0]!.replace(' campusHiddenTigers, city, ', ' campusHiddenTigers, campusLostAndFound, city, '));
  assert.equal(added[2], "  ['campus_lost_and_found', always],");
  assert.equal(added[3], removed[1]!.replace("'campus_hidden_tigers', ", "'campus_hidden_tigers', 'campus_lost_and_found', "));
  assert.ok(added[1] !== removed[0] && added[3] !== removed[1]);
  if (modules.includes(added[0]!)) {
    assert.match(modules, /^export const MODULES.*campusHiddenTigers, campusLostAndFound, /m);
    assert.equal(warmup.split("'campus_lost_and_found'").length, 3, 'once in DEFERRED and once in REVEALED_TOGETHER');
  } else execFileSync('git', ['apply', '--check', PATCH], { cwd: root });
});

test('41. repository: the module is made of its five files and runs on the real map', () => {
  assert.deepEqual(readdirSync(OWN).sort(), ['catalog.ts', 'craft.ts', 'index.ts', 'module.ts', 'system.ts']);
  assert.ok(statSync(root + 'public/data/world.json').size > 1e6);
});
