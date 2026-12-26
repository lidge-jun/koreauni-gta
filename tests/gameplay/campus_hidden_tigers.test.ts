/**
 * GameModule 'campus_hidden_tigers' on the real map with the real physics, the real Game and its neighbours: where the ten statues stand, how they
 * look and what they cost, finding them with real legs and keys, pay, save, what holds them back, the sounds and the wiring.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { InstancedMesh, Matrix4, Mesh, MeshStandardNodeMaterial, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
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
import type { CampusAudioContextLike } from '../../src/audio/campus_ambience/safe_audio.ts';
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
import {
  ALL_FOUND, BOB_M, campusHiddenTigersOf, COLLECT_RADIUS_M, COMPLETE_REASON, COMPLETE_TITLE, COMPLETE_WON, countOf, createCampusHiddenTigers, CULL_DISTANCE_M, FIND_REASON, FIND_WON, FOUND_KEY,
  HINT_EVERY_S, HINT_RADIUS_M, HOVER_M, maskOf, MAX_DRAW_CALLS, MODULE_NAME, nearestHidden, PEDESTAL_HEIGHT_M, pedestalGeometry, PROMPT, RING_RADIUS_M, SKIRT_M, STATUE_HEIGHT_M, TIGER_SITES, TIGER_TOTAL,
  tigerBlockOf, tigerGeometry, TigerSynth, TigerVisuals,
} from '../../src/gameplay/campus_hidden_tigers/index.ts';
import type { CampusHiddenTigersAPI, TigerId, TigerSite } from '../../src/gameplay/campus_hidden_tigers/index.ts';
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
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { GROUND, PROPS as HOSPITAL_PROPS, SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { createLandmark as hospital } from '../../src/places/hospital_district/landmark.ts';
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
import { settings } from '../../src/ui/settings.ts';
import { createWorld } from '../../src/world/world.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, navBuffer, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url), root = fileURLToPath(ROOT), OWN = root + 'src/gameplay/campus_hidden_tigers/';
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
const siteOf = (id: TigerId): TigerSite => TIGER_SITES.find((q) => q.id === id)!;
const gate = siteOf('main_gate');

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
/** From the outer gold ring to the edge of the nearest of these ways. */
const wayGap = ([x, z]: P2, ways: readonly Way[]): number => ways.reduce((d, w) => Math.min(d, segmentDistance(x, z, w.a, w.b) - w.half), Infinity) - RING_RADIUS_M;
const wallGap = ([x, z]: P2): number => file.buildings.reduce((d, b) => Math.min(d, ringDistance(x, z, b.ring)), Infinity) - RING_RADIUS_M;
/** The middle, and points on circles up to the outer ring. */
const plan = ([x, z]: P2): P2[] => [[x, z], ...[0.26, RING_RADIUS_M].flatMap((r) => Array.from({ length: 16 }, (_, i): P2 => [x + Math.cos((i * Math.PI) / 8) * r, z + Math.sin((i * Math.PI) / 8) * r]))];

/** Everything on the map that a statue at this spot would be in the way of. Empty for a good spot. */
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

test('1. catalogue: ten statues with ids, zones, names and diary lines of their own, in frozen lists', () => {
  assert.equal(TIGER_TOTAL, 10);
  assert.deepEqual(TIGER_SITES.map((q) => q.id), ['humanities', 'main_gate', 'central_plaza', 'main_hall', 'minju_plaza', 'inchon_hall', 'hana_square', 'aegineung', 'chamsari', 'beophu']);
  assert.deepEqual(TIGER_SITES.map((q) => q.index), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const pick of ['id', 'zone', 'name', 'log'] as const) assert.equal(new Set(TIGER_SITES.map((q) => q[pick])).size, 10, pick);
  for (const q of TIGER_SITES) {
    assert.ok(q.at.every(Number.isFinite) && Object.isFrozen(q) && Object.isFrozen(q.at), q.id);
    assert.ok(/호랑이|수호상/.test(q.name) && q.log.length >= 15 && q.log.length <= 45, q.id + ': ' + q.log);
  }
  assert.ok(Object.isFrozen(TIGER_SITES));
  assert.deepEqual([MODULE_NAME, FOUND_KEY, FIND_WON, COMPLETE_WON, FIND_REASON, COMPLETE_REASON], ['campus_hidden_tigers', 'tigers.found', 1000, 10000, 'hidden_tigers:find', 'hidden_tigers:complete']);
  assert.deepEqual([COLLECT_RADIUS_M, HINT_RADIUS_M, HINT_EVERY_S, CULL_DISTANCE_M, ALL_FOUND], [2.2, 12, [4, 3], 100, 1023]);
});

test('2. save value: only whole numbers from 0 to 1023 count, everything else is nothing found', () => {
  for (const v of [NaN, Infinity, -Infinity, -1, -0, 0.5, 3.7, 1024, 4096, 1e9, '7', '', null, undefined, true, {}, [3], 7n]) assert.ok(Object.is(maskOf(v), 0), String(v));
  for (const v of [0, 1, 512, 1022, 1023]) assert.equal(maskOf(v), v);
  assert.deepEqual([0, 1, 5, 1022, 1023].map(countOf), [0, 1, 2, 9, 10]);
});

test('3. search: the nearest statue that is still hidden, within the radius only', () => {
  for (const q of TIGER_SITES) {
    const [x, z] = q.at;
    assert.equal(nearestHidden(x + 1, z, 0, 2.2), q.index);
    assert.deepEqual([nearestHidden(x + 2.19, z, 0, 2.2), nearestHidden(x + 2.21, z, 0, 2.2), nearestHidden(x, z, 1 << q.index, 12)], [q.index, -1, -1], q.id);
  }
  assert.deepEqual([nearestHidden(NaN, 0, 0, 12), nearestHidden(0, 0, ALL_FOUND, 1e6)], [-1, -1]);
});

// ---- places on the real map

test('4. zones: every statue stands in the part of the campus or of Anam it is named after', () => {
  const house = (name: string): number[][][] => file.buildings.filter((b) => b.name === name).map((b) => b.ring as unknown as number[][]), area = (id: string): number[][][] => file.areas.filter((a) => a.id === id).map((a) => a.ring as unknown as number[][]);
  const road = (name: string): number[][][] => file.roads.filter((r) => r.name === name).flatMap((r) => r.pts.slice(1).map((b, i) => [[...r.pts[i]!], [...b]]));
  const near: Record<TigerId, readonly [number[][][], number]> = {
    humanities: [house('문과대학서관'), 12], main_gate: [house('고려대학교 정문'), 45], central_plaza: [[file.holes.find((h) => h.id === 'central_plaza')!.ring as unknown as number[][]], 30], main_hall: [house('본관'), 15],
    minju_plaza: [[[[...DROP_SPOTS.find((q) => q.id === 'minju_plaza')!.at]]], 25], inchon_hall: [house('인촌기념관'), 25], hana_square: [house('하나스퀘어 유리건물'), 10], aegineung: [area('786081238'), 1], chamsari: [road('고려대로24길'), 45], beophu: [road('종암로5길'), 40],
  };
  for (const q of TIGER_SITES) {
    const [rings, reach] = near[q.id];
    assert.ok(rings.length > 0, 'the map lost ' + q.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(...q.at, r) : segmentDistance(...q.at, r[0]!, r.at(-1)!))));
    assert.ok(d <= reach, q.id + ' is ' + d.toFixed(1) + ' m from ' + q.zone);
  }
});

test('5. spread: at least 45 m between any two statues', () => {
  for (const a of TIGER_SITES) for (const b of TIGER_SITES) if (a.index < b.index) assert.ok(gap(a.at, b.at) >= 45, a.id + ' and ' + b.id + ': ' + gap(a.at, b.at).toFixed(1) + ' m');
});

test('6. ground: solid, open and even under the whole statue, with no step around it', () => {
  for (const q of TIGER_SITES) {
    const [x, z] = q.at, g = world.ground(x, z)!, height = (a: number, b: number): number => world.ground(a, b)!.y;
    const byX = height(x + 0.5, z) - height(x - 0.5, z), byZ = height(x, z + 0.5) - height(x, z - 0.5);
    assert.ok(Math.hypot(byX, byZ) <= 0.09, q.id + ' stands on a slope of ' + Math.hypot(byX, byZ).toFixed(3));
    for (const p of plan(q.at)) {
      const h = world.ground(...p);
      assert.ok(h && Number.isFinite(h.y) && ['grass', 'sidewalk', 'stone', 'dirt'].includes(h.surface) && h.placeId === null, q.id + ' on ' + h?.surface);
      assert.ok(Math.abs(h.y - g.y - byX * (p[0] - x) - byZ * (p[1] - z)) <= 0.02, q.id + ' is uneven');
    }
    for (let i = 0; i < 16; i++) assert.ok(Math.abs((world.ground(x + Math.cos(i * Math.PI / 8) * COLLECT_RADIUS_M, z + Math.sin(i * Math.PI / 8) * COLLECT_RADIUS_M)?.y ?? 99) - g.y) < 0.4, q.id + ' has a step beside it');
  }
});

test('7. off limits: no building, carriageway, crossing, staircase, opening, water, walking line or doorway is touched', () => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000 && LANES.length > 1000 && TAKEN.length > 10);
  for (const q of TIGER_SITES) assert.deepEqual(problems(q.at), [], q.id);
  for (const p of world.points) if (p.kind === 'crossing') for (const q of TIGER_SITES) assert.ok(gap(q.at, [p.position.x, p.position.z]) >= 4, q.id + ' stands at a crossing');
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
interface Bench { readonly scene: Scene; readonly visuals: TigerVisuals }
/** One frame of the statues alone, with the kinds of objects that the game hands over. */
const show = (v: TigerVisuals, frameDt: number, x: number, z: number, night: number, mask: number): void => { v.update({ frameDt, alpha: 1, tick: 0 }, new Vector3(x, 0, z), night, mask); };
const bench = (): Bench => { const scene = new Scene(); return { scene, visuals: new TigerVisuals({ scene, world }) }; };

test('9. grounding: the foot of every pedestal and both rings lie on the drawn ground, without a gap or a buried ring', () => {
  const { visuals } = bench(), m = new Matrix4(), p = new Vector3();
  for (const q of TIGER_SITES) {
    show(visuals, 0, q.at[0], q.at[1], 0, ALL_FOUND & ~(1 << q.index));
    visuals.pedestals.getMatrixAt(0, m);
    for (const [x, z] of plan([0, 0])) {
      // The ground line of the model.
      p.set(x, 0, z).applyMatrix4(m);
      const off = p.y - drawnY(p.x, p.z);
      assert.ok(Math.abs(off) <= 0.015, q.id + ' is ' + off.toFixed(3) + ' m off the drawn ground');
    }
  }
  assert.ok(SKIRT_M >= 0.1, 'the pedestal goes on below the ground');
  visuals.dispose();
});

test('10. landmarks: clear of their doors, of the floors they lay outdoors and of their models, which reach farther than the outlines on the map', async () => {
  const all = await landmarks();
  let doors = 0, floors = 0;
  assert.ok(all.length >= 20, all.length + ' landmarks');
  for (const l of all) {
    const [ox, , oz] = l.origin as [number, number, number], sin = Math.sin(l.yaw), cos = Math.cos(l.yaw), onMap = (u: number, v: number): P2 => [ox + u * cos + v * sin, oz - u * sin + v * cos];
    for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; for (const q of TIGER_SITES) assert.ok(gap(q.at, onMap(a.position[0]!, a.position[2]!)) >= 4, q.id + ' stands before ' + l.id + '.' + a.id); }
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([u, v]) => onMap(u!, v!));
      floors++;
      for (const q of TIGER_SITES) if (f.y + l.origin[1]! > world.ground(...q.at)!.y - 1.5) assert.ok(ringDistance(...q.at, ring) > RING_RADIUS_M, q.id + ' stands on ' + l.id + '.' + f.id);
    }
    // The central plaza lies below the ground, and its opening is part of the checks above.
    if (l.footprint && l.id !== 'central_plaza') for (const q of TIGER_SITES) {
      const dx = q.at[0] - ox, dz = q.at[1] - oz, u = dx * cos - dz * sin, v = dx * sin + dz * cos, [x0, x1, z0, z1] = l.footprint as [number, number, number, number];
      assert.ok(Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(z0 - v, 0, v - z1)) >= 0.8, q.id + ' touches the model of ' + l.id);
    }
  }
  assert.ok(doors >= 30 && floors > 100, doors + ' doors, ' + floors + ' floors');
});

test('11. city: trees, lamps, poles, benches, racks, shrubs, beds, signals and stops keep a distance of their own', () => {
  const seen = { tree: 0, prop: 0, furniture: 0, lamp: 0 };
  const keep = (kind: keyof typeof seen, what: string, x: number, z: number, least = 0.8): void => {
    for (const q of TIGER_SITES) { const d = gap(q.at, [x, z]) - RING_RADIUS_M; if (d < 16) seen[kind]++; assert.ok(d >= least, q.id + ' is ' + d.toFixed(2) + ' m from ' + what); }
  };
  for (const key of new Set(TIGER_SITES.flatMap((q) => [-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(q.at[0] + a, q.at[1] + b)))))) {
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

test('12. neighbours: nothing that any other module of the game draws near the ground reaches a statue', async () => {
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
          for (const q of TIGER_SITES) {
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
  assert.ok(drew.size >= 30 && met > 20, drew.size + ' modules, ' + met + ' triangles near a statue');
  for (const name of ['campus_monuments', 'campus_clocks', 'anam_cafe_patios', 'campus_bike_stations', 'campus_boards', 'campus_club_fair', 'campus_flora', 'campus_terraces', 'campus_cat_shelters', 'campus_history_walk', 'campus_busking']) assert.ok(drew.has('places/' + name), name + ' was asked');
});

interface Placed { readonly id?: string; readonly kind?: string; readonly x: number; readonly z: number }
test('13. props: signature props, V4 props, bike racks, patios, parked cars, statues and street furniture from model files stay 3.5 m away', () => {
  const lists: Record<string, readonly Placed[]> = {
    KU_SITES, V4_SITES, BIKE_STATIONS, PATIO_SITES, FLEET_SITES, HERO_STANDS, FRONT_STANDS, CHAMSARI_STANDS, BEOPHU_STANDS, HOSPITAL_PROPS, UMBRELLA_STAND_SITES, BUS_SHELTERS,
    GATE_SITES: (GATE_SITES as readonly { id: string; origin: readonly number[] }[]).map((q) => ({ id: q.id, x: q.origin[0]!, z: q.origin[2]! })),
  };
  assert.deepEqual([KU_SITES.length, V4_SITES.length, BIKE_STATIONS.length, PATIO_SITES.length], [14, 19, 6, 10]);
  for (const [name, list] of Object.entries(lists)) {
    assert.ok(list.length > 0, name);
    for (const p of list) for (const q of TIGER_SITES) { const d = gap(q.at, [p.x, p.z]); assert.ok(d >= 3.5, q.id + ' is ' + d.toFixed(2) + ' m from ' + name + ' ' + (p.id ?? p.kind ?? '')); }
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
  const named: Record<string, readonly { id?: string; kind?: string; at: P2 }[]> = { world_interactions: allInteractionPoints(), JOB_SPOTS, PRESS_SITES, QUIZ_SPOTS, STOPS, SPORT_SPOTS, PICKUP_HUBS, DROP_SPOTS, habitats: allHabitatSpots() };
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

test('14. E spots: 5.5 m from every one outdoors, so that no two reaches overlap, all 33 street events among them', () => {
  const groups = outdoorSpots();
  assert.deepEqual(['CAT_SHELTERS', 'HISTORY_SITES', 'BUSKING_SITES', 'BOOTH_SITES', 'STALL_SITES', 'STOPS', 'VIEW_SITES', 'BOARD_SITES', 'SPORT_SPOTS'].map((k) => groups[k]!.length), [5, 6, 3, 6, STALL_SITES.length, STOPS.length, VIEW_SITES.length, BOARD_SITES.length, SPORT_SPOTS.length]);
  assert.equal(groups.PICKUP_HUBS!.length + groups.DROP_SPOTS!.length, 11);
  assert.ok(Object.values(groups).flat().length > 2000);
  // The widest reach among the others is 3 m.
  for (const list of Object.values(groups)) for (const e of list) for (const q of TIGER_SITES) { const d = gap(q.at, e.at); assert.ok(d >= 5.5 && d > COLLECT_RADIUS_M + 3, q.id + ' is ' + d.toFixed(2) + ' m from ' + e.label); }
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
  for (const e of [...rooms, ...indoor]) for (const q of TIGER_SITES) assert.ok(gap(q.at, e.at) >= 5.5, q.id + ' is ' + gap(q.at, e.at).toFixed(2) + ' m from ' + e.label);
  for (const p of places) for (const a of p.anchors) if (a.kind === 'door') for (const q of TIGER_SITES) assert.ok(gap(q.at, [a.position.x, a.position.z]) >= 4, q.id + ' is at the door ' + a.id);
  npc.dispose();
  assert.deepEqual(errors, []);
});

test('16. tiger badges: the 15 badges glitter within 12 m too, so both kinds are never heard at once', () => {
  assert.equal(TIGER_BADGES.length, 15);
  for (const b of TIGER_BADGES) for (const q of TIGER_SITES) assert.ok(gap(q.at, b.at) > 2 * HINT_RADIUS_M, q.id + ' is ' + gap(q.at, b.at).toFixed(1) + ' m from badge ' + b.id);
});

const wayTo = (q: TigerSite, from: P2 = [0, 0]) => world.route({ x: from[0], y: 0, z: from[1] }, { x: q.at[0], y: 0, z: q.at[1] }, 'walk');
test('17. on foot: a walking route leads from the main gate to every statue, and its last stretch is open ground', () => {
  for (const q of TIGER_SITES) {
    const path = wayTo(q), end = path?.at(-1);
    assert.ok(path && end && gap([end.x, end.z], q.at) <= 1.5, 'no way to ' + q.id);
    const last = path.findLast((p) => gap([p.x, p.z], q.at) > 1.2)!, y = world.ground(last.x, last.z)!.y;
    assert.ok(openWay(world, { x: last.x, y, z: last.z }, { x: q.at[0], y: 0, z: q.at[1] }), q.id + ' is shut off from the path at ' + last.x.toFixed(1) + ', ' + last.z.toFixed(1));
  }
});

// ---- a running game

interface RigOptions { progress?: Record<string, number>; storage?: Map<string, string>; audio?: CampusAudioContextLike | null }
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
  const module = createCampusHiddenTigers(s, { createContext: () => o.audio ?? null }), mute = { headless: true, audioContext: null };
  // The order of src/app/modules.ts.
  const modules: GameModule[] = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))),
    createCampusSports(s, mute), createWorldInteractions(s, mute), createNpcInteractions(s, { headless: true }), createCampusCodex(s), createCampusJobs(s, mute),
    createCampusShuttleTravel(s, mute), createCampusRunningClub(s, mute), createCampusQuiz(s, { headless: true }), createAnamDeliveryExpress(s, mute), module, player.module, cam.module,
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
  const live = () => campusHiddenTigersOf(s)!, game = live().tigers.game!;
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
  const at = (q: TigerSite, off = 1): void => { go(q.at[0] + off, q.at[1]); };
  const tap = (): void => { input.port.inject('interact', 1, 1); loop.runTicks(3); };
  const seat = (archetype: ArchetypeKey, x: number, z: number): EntityId => { const id = game.body.spawnVehicle(archetype, x, z, 0); loop.runTicks(20); game.body.sit(id); loop.runTicks(20); return id; };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  const draw = (dt = 1 / 60): void => { module.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); module.frame!.ui!({ frameDt: dt, alpha: 1, tick: 0 }); };
  return {
    s, game, loop, storage, errors, paid, colliders, writes, module, cam, me, run, go, at, tap, seat, stored, draw,
    get live() { return live(); }, get tigers() { return live().tigers; }, get visuals() { return live().visuals; },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    toasts: (): string[] => s.hud.toasts.map((t) => t.title),
    earned: (reason: string): number[] => paid.filter((p) => p.reason === reason).map((p) => p.delta),
    find: (q: TigerSite): void => { at(q); assert.equal(s.hud.prompt?.text, PROMPT, q.id); tap(); },
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> {
  const r = await setup(o);
  try { await f(r); } finally { r.end(); }
}

test('18. real legs: along the footpaths with keys and physics the player reaches every statue, and E collects it', async () => {
  await withRig({}, (r) => {
    for (const q of TIGER_SITES) {
      const path = wayTo(q)!;
      // The last stretch of the way from the main gate, some 30 m of it.
      let from = path.length - 1;
      for (let far = 0; from > 0 && far < 30; from--) far += gap([path[from]!.x, path[from]!.z], [path[from - 1]!.x, path[from - 1]!.z]);
      r.go(path[from]!.x, path[from]!.z);
      assert.notEqual(r.prompt(), PROMPT, q.id + ' is out of reach at the start');
      let i = from, ticks = 0;
      while (r.prompt() !== PROMPT && ticks < 60 * 60) {
        const p = r.me().position;
        while (i < path.length - 1 && gap([path[i]!.x, path[i]!.z], [p.x, p.z]) < 1) i++;
        r.cam.rig.yaw = Math.atan2(p.x - path[i]!.x, p.z - path[i]!.z);
        r.s.input.inject('moveForward', 1, 1);
        r.loop.runTicks(1);
        ticks++;
      }
      const { x, z } = r.me().position;
      assert.equal(r.prompt(), PROMPT, q.id + ': stuck ' + gap([x, z], q.at).toFixed(1) + ' m away at ' + x.toFixed(1) + ', ' + z.toFixed(1));
      r.tap();
      assert.equal(r.tigers.last!.site, q);
    }
    assert.equal(r.tigers.count, 10);
  });
});

test('19. prompt: E is offered within 2.2 m on the same floor, not beyond, and there is no mark on the map that gives a hidden statue away', async () => {
  await withRig({}, (r) => {
    for (const q of TIGER_SITES) {
      r.at(q, 2.1);
      assert.deepEqual(r.s.hud.prompt, { key: 'E', text: '황금 호랑이 상 수집' }, q.id);
      r.at(q, 2.35);
      assert.notEqual(r.prompt(), PROMPT, q.id + ' at 2.35 m');
      assert.ok(!r.s.hud.markers.some((m) => m.id.startsWith('hidden_tiger') || gap([m.position.x, m.position.z], q.at) < 5), q.id);
    }
    r.at(gate);
    r.s.entities.mutate(r.s.entities.playerId, 'physics', (e) => { e.position = { ...e.position, y: e.position.y + 5 }; });
    assert.equal(r.tigers.collect(gate.index), null, 'another floor');
    r.go(0, 0);
    r.tap();
    assert.deepEqual([r.tigers.mask, r.tigers.collect(gate.index), r.tigers.collect(-1), r.tigers.collect(99)], [0, null, null, null]);
  });
});

test('20. find: mark, 1,000 won and save in one go, a toast with the diary line, and never twice, not even after a reload', async () => {
  const storage = new Map<string, string>();
  await withRig({ storage }, (r) => {
    const before = r.writes.n;
    r.find(gate);
    const { progress, player } = r.stored(), toast = r.s.hud.toasts.at(-1)!;
    assert.deepEqual([progress[FOUND_KEY], player.money, r.earned(FIND_REASON), r.earned(COMPLETE_REASON), r.writes.n - before], [1 << gate.index, r.game.g.money, [1000], [], 1]);
    assert.deepEqual([toast.title, toast.body, toast.tone], ['황금 호랑이 발견 (1/10)', gate.log, 'good']);
    for (let i = 0; i < 3; i++) { r.at(gate); assert.notEqual(r.prompt(), PROMPT); r.tap(); }
    assert.equal(r.tigers.collect(gate.index), null);
    r.find(siteOf('beophu'));
    assert.deepEqual([r.earned(FIND_REASON), r.tigers.mask, r.toasts().at(-1)], [[1000, 1000], (1 << 1) | (1 << 9), '황금 호랑이 발견 (2/10)']);
  });
  await withRig({ storage }, (r) => {
    assert.deepEqual([r.tigers.mask, r.tigers.count], [(1 << 1) | (1 << 9), 2]);
    r.at(gate);
    r.tap();
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON)], [[], []]);
  });
});

test('21. all ten: the bonus of 10,000 won arrives once with its toast, and a reload neither pays nor offers anything again', async () => {
  const storage = new Map<string, string>();
  await withRig({ storage }, (r) => {
    for (const q of TIGER_SITES) { assert.deepEqual(r.earned(COMPLETE_REASON), []); r.find(q); }
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON)], [Array(10).fill(1000), [10000]]);
    assert.deepEqual([r.stored().progress[FOUND_KEY], r.stored().player.money], [1023, 1000 + r.paid.reduce((n, p) => n + p.delta, 0)]);
    const last = r.s.hud.toasts.at(-1)!;
    assert.deepEqual([last.title, r.toasts().at(-2)], [COMPLETE_TITLE, '황금 호랑이 발견 (10/10)']);
    assert.ok(COMPLETE_TITLE === '고대 황금호랑이 수호자' && last.body.includes('₩10,000'));
  });
  await withRig({ storage }, (r) => {
    for (const q of TIGER_SITES) { r.at(q); assert.notEqual(r.prompt(), PROMPT); r.tap(); }
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON), r.tigers.count], [[], [], 10]);
    r.draw();
    assert.equal(r.visuals.drawCalls, 0);
  });
});

test('22. pay: a lucky day of the game adds its tenth, and the toast names what arrived', async () => {
  await withRig({ progress: { luckUntilDay: 9, 'statue.met': 1, [FOUND_KEY]: ALL_FOUND & ~(1 << gate.index) } }, (r) => {
    r.find(gate);
    assert.deepEqual([r.earned(FIND_REASON), r.earned(COMPLETE_REASON), r.tigers.last!.paid, r.tigers.last!.bonus], [[1100], [11000], 1100, 11000]);
    assert.ok(r.s.hud.toasts.at(-1)!.body.includes('₩11,000'));
  });
});

test('23. damaged save: a value no game could have written counts as nothing found and is replaced by the next find', async () => {
  for (const bad of [1024, 5000, 2.5, 1e12]) await withRig({ progress: { [FOUND_KEY]: bad } }, (r) => {
    assert.deepEqual([r.tigers.mask, r.tigers.count], [0, 0], String(bad));
    r.find(gate);
    assert.deepEqual([r.stored().progress[FOUND_KEY], r.earned(COMPLETE_REASON)], [1 << gate.index, []]);
  });
  // The save port refuses these, but a running game may hold them.
  await withRig({}, (r) => {
    for (const bad of [NaN, -3, Infinity, '1023', null]) {
      (r.game.g.progress as Record<string, unknown>)[FOUND_KEY] = bad;
      r.draw();
      assert.deepEqual([r.tigers.mask, r.live.api.foundCount], [0, 0], String(bad));
    }
    r.find(gate);
    assert.equal(r.stored().progress[FOUND_KEY], 1 << gate.index);
  });
});

/** Puts a value in the place of a property and gives back what was there. */
const set = (o: object, k: string, v: unknown): (() => void) => { const had = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { get: () => v, configurable: true }); return () => { if (had) Object.defineProperty(o, k, had); else delete (o as Record<string, unknown>)[k]; }; };

test('24. guards: missions, timers, chases, talks, seats, cards and every other activity hold a statue back, and it is there again afterwards', async () => {
  await withRig({}, (r) => {
    const { s, game } = r, me = s.entities.playerId, npc = npcInteractionsOf(s)!;
    const cases: [string, string, () => () => void][] = [
      ['mission', 'mission', () => set(game.missions, 'running', 'race')], ['timer', 'mission', () => set(s.hud, 'timer', { label: 'x', remainingS: 9, warnBelowS: 3 })], ['opening', 'mission', () => set(game.opening, 'running', true)],
      ['warning', 'pursuit', () => set(game.warning, 'level', 1)], ['chase', 'pursuit', () => set(s.sim, 'pursuit', { state: 'chasing', escape: 0 })],
      ['street event', 'event', () => set(directorOf(s)!, 'current', {})], ['KU game', 'event', () => set(kuManagerOf(s)!, 'active', {})], ['job', 'event', () => set(campusJobsOf(s)!.jobs, 'routine', { kind: 'study' })],
      ['sport', 'event', () => set(campusSportsOf(s)!, 'active', 'hoops')], ['shuttle', 'event', () => set(campusShuttleOf(s)!, 'phase', { kind: 'map' })], ['quiz', 'event', () => set(campusQuizOf(s)!.quiz, 'round', {})],
      ['running club', 'event', () => set(campusRunningClubOf(s)!, 'run', {})], ['delivery', 'delivery', () => set(anamDeliveryOf(s)!.delivery, 'active', {})],
      ['talk', 'busy', () => set(npc.talk, 'activeSession', {})], ['karaoke', 'busy', () => set(npc.indoor, 'isKaraokeActive', true)], ['seat', 'busy', () => set(worldInteractionsOf(s)!.seats, 'sitting', true)],
      ['codex', 'menu', () => set(campusCodexOf(s)!, 'api', { isOpen: true })], ['pause', 'menu', () => set(s.hud, 'screen', 'paused')], ['held', 'held', () => set(game.body, 'frozen', true)],
      ['down', 'downed', () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 5; }); return () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 0; }); }; }],
    ];
    r.at(gate);
    for (const [name, why, on] of cases) {
      assert.equal(tigerBlockOf(s, game), null, 'before ' + name);
      const undo = on();
      try {
        assert.equal(tigerBlockOf(s, game), why, name);
        assert.ok(!game.sandbox.offers().actions.some((a) => a.id.startsWith('hidden_tiger:')), name + ' leaves no offer');
        assert.equal(r.tigers.collect(gate.index), null, name);
      } finally { undo(); }
    }
    assert.deepEqual([r.tigers.mask, r.paid.length], [0, 0]);
    r.run(0.1);
    r.find(gate);
  });
});

test('25. cards: open boards, panels, phones and cameras on the page hold a statue back too', async () => {
  await withRig({}, (r) => {
    r.at(gate);
    const p = fakePage();
    try {
      for (const cls of ['.cb-card', '.cf-card', '.hw-card', '.cv-root', '.cs-root:not([hidden])', '.pa-drawer.on', '.ni-card', '.ccx-panel']) {
        p.state.open = cls;
        assert.notEqual(tigerBlockOf(r.s, r.game), null, cls);
        assert.equal(r.tigers.collect(gate.index), null, cls);
      }
      p.state.open = null;
      assert.equal(tigerBlockOf(r.s, r.game), null);
    } finally { p.restore(); }
  });
});

test('26. yielding: whoever else answers E at this spot goes first, and the key belongs to the prompt on the screen', async () => {
  await withRig({}, (r) => {
    const { sandbox } = r.game, spot = { id: 'other', at: [gate.at[0] + 2, gate.at[1]] as const, radius: 3, text: (): string | null => '다른 일', act: (): void => { other++; } };
    let other = 0;
    // The other module lies below: it wrapped the offers earlier.
    r.module.dispose();
    const before = sandbox.offers;
    sandbox.offers = () => { const b = before.call(sandbox); return { markers: b.markers, actions: [...b.actions, spot] }; };
    return r.module.init().then(() => {
      r.at(gate);
      assert.equal(r.prompt(), '다른 일');
      r.tap();
      assert.deepEqual([other, r.tigers.mask], [1, 0]);
      spot.text = () => null;
      r.run(0.1);
      assert.equal(r.prompt(), PROMPT, 'silent spots do not count');
      const action = sandbox.offers().actions.find((a) => a.id === 'hidden_tiger:main_gate')!;
      r.s.hud.prompt = { key: 'E', text: '다른 안내' };
      action.act();
      assert.equal(r.tigers.mask, 0);
      r.s.hud.prompt = { key: 'E', text: PROMPT };
      action.act();
      assert.equal(r.tigers.mask, 1 << gate.index);
    });
  });
});

test('27. vehicles: nothing is offered or heard in one, and after getting out and stepping away from it the statue can be collected', async () => {
  const a = fakeAudio();
  await withRig({ audio: a.context }, (r) => {
    const [x, z] = gate.at, id = r.seat('scooter', x - 1.4, z);
    a.log.length = 0;
    r.run(5);
    assert.deepEqual([tigerBlockOf(r.s, r.game), r.tigers.collect(gate.index), a.log.length], ['vehicle', null, 0]);
    assert.notEqual(r.prompt(), PROMPT);
    r.game.body.vacate(id);
    r.go(x + 1.6, z);
    assert.equal(r.prompt(), PROMPT, 'a parked scooter 2 m away is no hindrance');
    r.tap();
    assert.deepEqual([r.tigers.count, r.me().vehicle], [1, null]);
  });
});

// ---- scene

test('28. scene: one group at the origin, two instanced meshes, no light, no shadow, no collider', async () => {
  await withRig({}, (r) => {
    const { root: group, tigers, pedestals } = r.visuals;
    assert.deepEqual([group.name, group.parent, group.position.toArray(), group.scale.toArray(), group.children.length, MAX_DRAW_CALLS], ['campus_hidden_tigers', r.s.scene, [0, 0, 0], [1, 1, 1], 2, 2]);
    group.traverse((o) => { assert.ok(!(o as { isLight?: boolean }).isLight && !o.castShadow && !o.receiveShadow, o.name); });
    for (const m of [tigers, pedestals]) {
      assert.ok(m instanceof InstancedMesh && m.instanceMatrix.count === 10 && m.material instanceof MeshStandardNodeMaterial && !m.material.transparent, m.name);
      assert.ok(m.geometry.groups.length === 0 && m.geometry.getAttribute('position').count / 3 < 2000, m.name);
    }
    assert.ok(tigers.material !== pedestals.material);
    assert.ok(!r.colliders.some((c) => /tiger/.test(c)));
    for (const f of readdirSync(OWN)) assert.doesNotMatch(readFileSync(OWN + f, 'utf8'), /PointLight|SpotLight|addStatic|castShadow = true/, f);
    for (const q of TIGER_SITES) { r.s.camera.position.set(q.at[0], 5, q.at[1]); r.draw(); assert.ok(r.visuals.drawCalls > 0 && r.visuals.drawCalls <= 2, q.id); }
  });
});

test('29. culling: a statue is drawn up to 100 m from the camera on the ground plane, whatever the height, and nothing is drawn beyond', () => {
  const { visuals } = bench(), [x, z] = siteOf('beophu').at, bit = 1 << siteOf('beophu').index;
  // Away from all others.
  show(visuals, 0.016, x, z - 99.9, 0, 0); assert.deepEqual([visuals.shown, visuals.drawCalls, visuals.tigers.count, visuals.pedestals.count], [bit, 2, 1, 1]);
  show(visuals, 0.016, x, z - 100.1, 0, 0); assert.deepEqual([visuals.shown, visuals.drawCalls, visuals.tigers.visible, visuals.pedestals.visible], [0, 0, false, false]);
  show(visuals, 0.016, NaN, z, 0, 0); assert.equal(visuals.drawCalls, 0);
  for (let i = 0; i < 400; i++) {
    const cx = -900 + (i % 20) * 55, cz = -600 + Math.floor(i / 20) * 65;
    show(visuals, 0.016, cx, cz, 0, 0);
    assert.equal(visuals.shown, TIGER_SITES.reduce((m, q) => (gap(q.at, [cx, cz]) <= 100 ? m | (1 << q.index) : m), 0));
    assert.equal(visuals.tigers.count, countOf(visuals.shown));
  }
  visuals.dispose();
});

test('30. found: the statue leaves the scene with the very next frame, pedestal and rings included, and the others stay', async () => {
  await withRig({}, (r) => {
    const q = siteOf('hana_square'), other = siteOf('aegineung'), m = new Matrix4(), p = new Vector3();
    r.s.camera.position.set((q.at[0] + other.at[0]) / 2, 9, (q.at[1] + other.at[1]) / 2);
    r.draw();
    assert.equal(r.visuals.shown, (1 << q.index) | (1 << other.index));
    r.find(q);
    r.s.camera.position.set((q.at[0] + other.at[0]) / 2, 9, (q.at[1] + other.at[1]) / 2);
    r.draw();
    assert.deepEqual([r.visuals.shown, r.visuals.tigers.count, r.visuals.pedestals.count], [1 << other.index, 1, 1]);
    for (const mesh of [r.visuals.tigers, r.visuals.pedestals]) { mesh.getMatrixAt(0, m); p.setFromMatrixPosition(m); assert.ok(gap([p.x, p.z], other.at) < 1e-3, mesh.name); }
  });
});

test('31. frames: 200,000 of them leave nothing on the heap', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  await withRig({}, (r) => {
    const frame = { frameDt: 1 / 60, alpha: 1, tick: 0 }, animate = r.module.frame!.animate!, ui = r.module.frame!.ui!;
    r.s.camera.position.set(-715.37, 9.21, 435.83);
    const play = (n: number): void => { for (let i = 0; i < n; i++) { animate(frame); ui(frame); } };
    play(50_000);
    assert.equal(r.visuals.drawCalls, 2);
    collect();
    const before = process.memoryUsage().heapUsed;
    play(200_000);
    const grown = process.memoryUsage().heapUsed - before;
    assert.ok(grown < 200_000, (grown / 200_000).toFixed(2) + ' bytes for each frame');
  });
});

test('32. motion: the tiger turns slowly and floats above its pedestal, and odd frame times do no harm', () => {
  const { visuals } = bench(), q = siteOf('beophu'), m = new Matrix4(), p = new Vector3(), a = visuals.tigers.instanceMatrix.array, y0 = world.ground(...q.at)!.y + PEDESTAL_HEIGHT_M;
  let low = Infinity, high = -Infinity, turned = 0, last = NaN;
  for (let i = 0; i < 60 * 12; i++) {
    show(visuals, 1 / 60, q.at[0], q.at[1], 0.5, 0);
    visuals.tigers.getMatrixAt(0, m);
    p.setFromMatrixPosition(m);
    low = Math.min(low, p.y - y0); high = Math.max(high, p.y - y0);
    const yaw = Math.atan2(a[8]!, a[10]!);
    if (Number.isFinite(last)) { const d = Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last)); assert.ok(d > 0 && d < 0.02); turned += d; }
    last = yaw;
    assert.ok(Math.abs(m.determinant() - 1) < 1e-5);
  }
  assert.ok(low > 0.03 && Math.abs(low - (HOVER_M - BOB_M)) < 0.003 && Math.abs(high - (HOVER_M + BOB_M)) < 0.003, 'it floats between ' + low.toFixed(3) + ' and ' + high.toFixed(3) + ' m');
  assert.ok(turned > Math.PI && turned < 4 * Math.PI, 'about one turn in 12 s');
  for (const dt of [NaN, -5, Infinity, 1e9, 0]) for (const night of [NaN, -1, 7]) { show(visuals, dt, q.at[0], q.at[1], night, 0); assert.ok([...a].every(Number.isFinite)); }
  visuals.dispose();
});

test('33. models: a pedestal of 0.35 m and a small tiger, carved with outward faces, in crimson and gold', () => {
  for (const [name, g, tall] of [['tiger', tigerGeometry(), STATUE_HEIGHT_M], ['pedestal', pedestalGeometry(), PEDESTAL_HEIGHT_M]] as const) {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!, p = g.getAttribute('position'), n = g.getAttribute('normal');
    assert.ok(Math.abs(max.y - tall) < 0.03, name + ' is ' + max.y.toFixed(3) + ' m high');
    assert.ok(Math.max(-min.x, max.x, -min.z, max.z) <= RING_RADIUS_M + 1e-6, name);
    assert.deepEqual(['position', 'normal', 'color', 'gild'].map((k) => g.getAttribute(k).count), Array(4).fill(p.count));
    for (const k of ['position', 'normal', 'color', 'gild']) assert.ok([...g.getAttribute(k).array].every(Number.isFinite), name + '.' + k);
    let volume = 0;
    for (let i = 0; i < p.count; i += 3) {
      assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-4, name + ' has a face without a direction');
      volume += (p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i) + p.getZ(i) * n.getZ(i)) * new Vector3().subVectors(new Vector3().fromBufferAttribute(p, i + 1), new Vector3().fromBufferAttribute(p, i)).cross(new Vector3().subVectors(new Vector3().fromBufferAttribute(p, i + 2), new Vector3().fromBufferAttribute(p, i))).length() / 6;
    }
    assert.ok(volume > 0, name + ' is inside out');
    g.dispose();
  }
  assert.equal(PEDESTAL_HEIGHT_M, 0.35);
});

// ---- sound

/** A context that checks every number on its way to an AudioParam or a start time. */
function fakeAudio() {
  const log: { op: string; v: number; t: number }[] = [], bad: string[] = [], state = { sources: 0, stopped: 0, closed: 0, cutoff: 0, bus: 0 }, live = new Set<object>();
  const check = (op: string, v: number, t = 0): void => { log.push({ op, v, t }); if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) bad.push([op, v, t].join(' ')); };
  const param = (name: 'cutoff' | 'bus' | null) => ({
    get value() { return 0; }, set value(v: number) { check('value', v); if (name) state[name] = v; },
    setValueAtTime(v: number, t: number) { check('set', v, t); if (name === 'cutoff') state.cutoff = v; }, linearRampToValueAtTime(v: number, t: number) { check('lin', v, t); }, exponentialRampToValueAtTime(v: number, t: number) { check('exp', v, t); },
    setTargetAtTime(v: number, t: number) { check('target', v, t); }, cancelScheduledValues(t: number) { check('cancel', 0, t); },
  });
  const node = (kind: 'osc' | 'gain' | 'low') => {
    const n = {
      type: '', gain: param(kind === 'gain' ? 'bus' : null), frequency: param(kind === 'low' ? 'cutoff' : null), Q: param(null), onended: null as (() => void) | null, connect() {}, disconnect() {},
      start(t = 0) { state.sources++; live.add(n); check('start', 0, t); }, stop(t?: number) { if (t === undefined) { state.stopped++; live.delete(n); } else check('stop', 0, t); },
    };
    return n;
  };
  const raw = { currentTime: 1.5, sampleRate: 48000, state: 'running', destination: {}, resume: async () => {}, close: async () => { state.closed++; }, createOscillator: () => node('osc'), createGain: () => node('gain'), createBiquadFilter: () => node('low') };
  const finish = (): void => { for (const n of [...live] as { onended: (() => void) | null }[]) { live.delete(n); n.onended?.(); } };
  return { context: raw as unknown as CampusAudioContextLike, raw, log, bad, state, live, finish };
}

test('34. sound: no AudioParam gets NaN or Infinity, the settings rule the volume, and without Web Audio it is silent', () => {
  for (const currentTime of [1.5, NaN, Infinity, -5]) {
    const a = fakeAudio(), q = new TigerSynth({ createContext: () => a.context });
    a.raw.currentTime = currentTime;
    for (const near of [0, 0.5, 1, NaN, Infinity, -Infinity, -4, 9]) q.hint(near);
    q.found(false);
    q.found(true);
    assert.deepEqual(a.bad, [], String(currentTime));
    assert.ok(a.state.sources > 100 && q.sounding);
    a.finish();
    assert.equal(q.sounding, false, 'every sound leaves the graph with its last tone');
    q.dispose(); q.dispose();
    const n = a.log.length;
    q.hint(1); q.found(true);
    assert.deepEqual([a.log.length, a.state.closed], [n, 1]);
  }
  const { effects, master } = settings.now, a = fakeAudio(), q = new TigerSynth({ createContext: () => a.context });
  try {
    settings.set('effects', 0); q.found(true); assert.equal(a.state.sources, 0, 'silent settings make no sound at all');
    settings.set('effects', 1); settings.set('master', 1); q.found(false); const loud = a.log.filter((e) => e.v > 0).length; assert.ok(loud > 0);
  } finally { settings.set('effects', effects); settings.set('master', master); q.dispose(); }
  assert.doesNotThrow(() => { for (const createContext of [undefined, () => null, () => { throw new Error('no device'); }]) { const s = new TigerSynth({ createContext }); s.hint(1); s.found(true); s.stop(); s.dispose(); } });
});

test('35. sound: a find is a run of bells, and the tenth a longer fanfare', () => {
  const play = (all: boolean): { notes: number; end: number } => { const a = fakeAudio(), q = new TigerSynth({ createContext: () => a.context }); q.found(all); return { notes: a.state.sources, end: Math.max(...a.log.filter((e) => e.op === 'stop').map((e) => e.t)) - 1.5 }; };
  const one = play(false), ten = play(true);
  assert.ok(ten.notes > 2 * one.notes && ten.end > one.end + 0.8 && one.end > 1 && ten.end < 5, JSON.stringify([one, ten]));
});

test('36. hint: on foot within 12 m a chime every 3 to 4 seconds, clearer up close, and none farther away or beside a found statue', async () => {
  const a = fakeAudio();
  await withRig({ audio: a.context }, (r) => {
    /** Ticks at which a chime begins, over some seconds. */
    const listen = (seconds: number): number[] => { const out: number[] = []; for (let i = 0; i < seconds * 60; i++) { const n = a.state.sources; r.loop.runTicks(1); if (a.state.sources > n) out.push(i / 60); } return out; };
    const [x, z] = gate.at;
    r.go(x, z + 13);
    assert.deepEqual(listen(9), [], 'silent at 13 m');
    const steps = (d: number): { every: number; cutoff: number } => { r.go(x, z + d); const t = listen(14); assert.ok(t.length >= 3, d + ' m: ' + t.length); return { every: t[2]! - t[1]!, cutoff: a.state.cutoff }; };
    const far = steps(11), near = steps(1.5);
    for (const q of [far, near]) assert.ok(q.every >= 3 && q.every <= 4.05, 'every ' + q.every.toFixed(2) + ' s');
    assert.ok(near.every < far.every && near.cutoff > far.cutoff + 500, JSON.stringify([far, near]));
    r.find(gate);
    a.finish();
    assert.deepEqual(listen(9), [], 'a found statue is silent');
    assert.deepEqual(a.bad, []);
  });
});

test('37. silence: a menu, photo mode and a hidden tab stop every sound at once, and nothing new begins there', async () => {
  const a = fakeAudio();
  await withRig({ audio: a.context }, async (r) => {
    // The other modules of the game start without a page.
    const p = fakePage();
    try {
      await r.module.init();
      r.run(0.1);
      const { synth } = r.live, ring = (): void => { p.state.open = null; p.page.hidden = false; r.s.hud.screen = 'playing'; synth.hint(1); assert.ok(synth.sounding); };
      r.at(gate, 3);
      const cases: [string, () => void][] = [
        ['menu', () => { r.s.hud.screen = 'paused'; r.draw(); }], ['map', () => { r.s.hud.screen = 'map'; r.draw(); }], ['photo mode', () => { p.state.open = '#ui.pa-photo-active'; r.draw(); }],
        ['hidden tab', () => { p.page.hidden = true; p.page.dispatchEvent(new Event('visibilitychange')); }],
      ];
      for (const [name, on] of cases) {
        ring();
        on();
        assert.deepEqual([synth.sounding, a.live.size], [false, 0], name);
        const n = a.state.sources;
        r.run(9);
        assert.equal(a.state.sources, n, name + ' stays silent');
      }
      ring();
      r.draw();
      assert.ok(synth.sounding, 'an ordinary frame lets it ring');
    } finally { r.module.dispose(); p.restore(); }
  });
});

test('38. sources: no sound file, no chance and no wall clock', () => {
  for (const f of readdirSync(OWN)) {
    const text = readFileSync(OWN + f, 'utf8');
    assert.doesNotMatch(text, /\.(?:mp3|ogg|wav|m4a|flac)\b|fetch\(|decodeAudioData/, f);
    assert.doesNotMatch(text, /Math\.random|Date\.now|performance\.now/, f);
  }
});

// ---- page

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

test('39. window.__campusHiddenTigers: shows the state, takes no changes and leaves with the module', async () => {
  const win = new EventTarget() as EventTarget & { __campusHiddenTigers?: CampusHiddenTigersAPI }, restore = swap('window', win);
  try {
    await withRig({ progress: { [FOUND_KEY]: 5 } }, (r) => {
      const api = win.__campusHiddenTigers!;
      assert.deepEqual(Object.keys(api).sort(), ['foundCount', 'foundMask', 'sites', 'total']);
      assert.deepEqual([api.foundCount, api.total, api.foundMask, api.sites.length], [2, 10, 5, 10]);
      assert.deepEqual(api.sites.map((q) => q.found), TIGER_SITES.map((q) => q.index === 0 || q.index === 2));
      assert.deepEqual(api.sites.map((q) => [q.id, q.x, q.z]), TIGER_SITES.map((q) => [q.id, ...q.at]));
      for (const f of [() => { (api as { foundCount: number }).foundCount = 9; }, () => { (api as { extra?: number }).extra = 1; }, () => { (api.sites as unknown[]).push(1); }, () => { (api.sites[0] as { found: boolean }).found = false; }]) assert.throws(f, TypeError);
      r.find(gate);
      assert.deepEqual([api.foundCount, api.foundMask, api.sites[1]!.found], [3, 7, true]);
      r.module.dispose();
      assert.equal('__campusHiddenTigers' in win, false);
    });
  } finally { restore(); }
});

test('40. end: dispose twice frees everything, the offers are as before, and the module can start again', async () => {
  await withRig({}, async (r) => {
    const { visuals } = r.live;
    let freed = 0;
    for (const m of [visuals.tigers, visuals.pedestals]) { m.geometry.addEventListener('dispose', () => { freed++; }); (m.material as MeshStandardNodeMaterial).addEventListener('dispose', () => { freed++; }); }
    r.s.camera.position.set(gate.at[0], 5, gate.at[1]);
    r.draw();
    r.at(gate);
    r.module.dispose();
    r.module.dispose();
    assert.deepEqual([freed, visuals.root.parent, visuals.drawCalls, visuals.root.children.length, campusHiddenTigersOf(r.s)], [4, null, 0, 0, null]);
    show(visuals, 1, 0, 0, 0, 0);
    r.draw();
    r.run(0.1);
    assert.notEqual(r.prompt(), PROMPT);
    assert.ok(!r.game.sandbox.offers().actions.some((a) => a.id.startsWith('hidden_tiger:')));
    for (let k = 0; k < 3; k++) { await r.module.init(); r.run(0.1); }
    assert.equal(r.prompt(), PROMPT);
    assert.equal(r.s.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
    assert.equal(r.game.sandbox.offers().actions.filter((a) => a.id.startsWith('hidden_tiger:')).length, 1);
    r.module.dispose();
    const bare = r.game.sandbox.offers;
    await r.module.init();
    r.run(0.1);
    assert.notEqual(r.game.sandbox.offers, bare);
    r.module.dispose();
    assert.equal(r.game.sandbox.offers, bare, 'no layer is left around the offers');
  });
});

test('41. title and reset: before the game has read its save the stored finds count, so found statues never flash up', async () => {
  const progress = { [FOUND_KEY]: 1 << gate.index }, scene = new Scene(), camera = new PerspectiveCamera();
  camera.position.set(gate.at[0], 5, gate.at[1]);
  const s = { world, scene, camera, hud: emptyHud(), environment: { night: 0 }, entities: createEntityStore(), save: { read: () => ({ status: 'ok', save: { progress } }) } } as unknown as Services;
  const module = createCampusHiddenTigers(s, { createContext: () => null });
  await module.init();
  module.frame!.animate!({ frameDt: 0.016, alpha: 1, tick: 0 });
  assert.equal(campusHiddenTigersOf(s)!.visuals.shown & (1 << gate.index), 0);
  module.dispose();
  await withRig({}, (r) => {
    r.find(gate);
    r.module.reset!(1);
    assert.deepEqual([r.tigers.game, r.tigers.mask, r.tigers.last], [null, 1 << gate.index, null]);
    r.run(0.1);
    assert.deepEqual([r.tigers.mask, r.tigers.game === r.game], [1 << gate.index, true]);
    r.at(siteOf('beophu'));
    assert.equal(r.prompt(), PROMPT);
  });
});

// ---- wiring

test('42. wiring: the patch adds one import and one entry between anamDeliveryExpress and city', () => {
  const patch = readFileSync(root + 'patches/w24_campus_hidden_tigers_wiring.patch', 'utf8'), modules = readFileSync(root + 'src/app/modules.ts', 'utf8');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1));
  const added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as campusHiddenTigers } from '../gameplay/campus_hidden_tigers/module.ts';");
  assert.equal(added[1], removed[0]!.replace(' anamDeliveryExpress, city, ', ' anamDeliveryExpress, campusHiddenTigers, city, '));
  assert.notEqual(added[1], removed[0]);
  if (modules.includes(added[0]!)) assert.match(modules, /^export const MODULES.*anamDeliveryExpress, (?:\w+, )*campusHiddenTigers, /m);
  else {
    assert.ok(modules.includes(removed[0]!), 'the patch no longer fits src/app/modules.ts');
    execFileSync('git', ['apply', '--check', 'patches/w24_campus_hidden_tigers_wiring.patch'], { cwd: root });
  }
});

test('43. repository: the module carries no binary map data and runs on the real map', () => {
  assert.deepEqual(readdirSync(OWN).filter((f) => !f.endsWith('.ts')), []);
  assert.ok(statSync(root + 'public/data/world.json').size > 1e6);
});
