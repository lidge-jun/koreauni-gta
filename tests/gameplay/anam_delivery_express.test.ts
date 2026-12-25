/**
 * GameModule 'anam_delivery_express' on the real map with the real physics and the real Game: where its eleven places are, whether every order can
 * be delivered in time by running and by driving, the pay, the bag, what ends a delivery, the keys, the ticket, the rings, the sounds and the wiring.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Color, DoubleSide, InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { MeshBasicMaterial } from 'three/webgpu';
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
import { onSteps } from '../../src/city/ground/markings.ts';
import { beforeDoor, furnitureOf } from '../../src/city/props/furniture.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import {
  anamDeliveryOf, BEST_STREAK_KEY, comboBonus, countOf, crashLoss, createAnamDeliveryExpress, DELIVERY_CSS, DELIVERY_ORDERS, DeliverySynth, DONE_KEY, DROP_RADIUS_M, DROP_SPOTS,
  dropOf, EARNED_KEY, FRAGILE_FACTOR, HUB_SHOW_M, hubOf, hurtLoss, landingLoss, MARKED_PLACES, MAX_DRAW_CALLS, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_WALL_CLEARANCE_M,
  MODULE_NAME, nextOrder, PAY_REASON, PICKUP_HUBS, PICKUP_RADIUS_M, placeTicket, reachTo, RECEIPT_S, receiptTicket, runTicket, speedTip, TICKET_GAP_PX, TICKET_TOP_PX, wantedAt, won,
} from '../../src/gameplay/anam_delivery_express/index.ts';
import type { AnamDeliveryAPI, Box, DeliveryOrder, PickupHub, SynthAudioContext } from '../../src/gameplay/anam_delivery_express/index.ts';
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
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { createLandmark as anamInterior } from '../../src/places/anam_interiors/place.ts';
import { SITES as ANAM_SITES } from '../../src/places/anam_interiors/sites.ts';
import { FLEET_SITES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createHouse, HOUSES } from '../../src/places/beophu_district/houses.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { distanceTo } from '../../src/places/campus/landmark.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES } from '../../src/places/campus_busking/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT, GARLAND_SPANS } from '../../src/places/campus_festival/sites.ts';
import { FLORA_SITES } from '../../src/places/campus_flora/sites.ts';
import { HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { EXTENTS, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { createLandmark as hospital } from '../../src/places/hospital_district/landmark.ts';
import { WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import { PROP_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { createHall } from '../../src/places/media_jeonggyeong/landmark.ts';
import { HALLS } from '../../src/places/media_jeonggyeong/module.ts';
import { site as library } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { createLandmark as poscoLib } from '../../src/places/posco_lib/landmark.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as future } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createLandmark as skSamsung } from '../../src/places/sk_samsung/landmark.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { PhotoModeController } from '../../src/ui/phone_apps/photo_mode.ts';
import { settings } from '../../src/ui/settings.ts';
import { createWorld } from '../../src/world/world.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, navBuffer, world } from '../world/load.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = (name: string): unknown => JSON.parse(readFileSync(root + 'public/content/' + name + '.json', 'utf8'));
const shipped = checkContent({
  activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'),
  missions: ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) }))),
}, contentSpecs);
/** One cart is parked on the roof of the central plaza, a floor that only the finished building brings along. */
const content: typeof shipped = { ...shipped, map: { ...shipped.map, rides: shipped.map.rides.filter((q) => world.ground(q.at[0], q.at[1]) !== null) } };
/** Missions that start by themselves would end a delivery in the middle of a test. */
const quiet = Object.fromEntries(content.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done' as const, step: 0, best: 1 }]));
const city = loadIndex(world), index = new WorldClearanceIndex(world);

type At = readonly [number, number];
const gap = (a: At, b: At): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ring = (at: At, r: number): At[] => Array.from({ length: 8 }, (_, i): At => [at[0] + Math.cos((i * Math.PI) / 4) * r, at[1] + Math.sin((i * Math.PI) / 4) * r]);
const orderOf = (id: string): DeliveryOrder => DELIVERY_ORDERS.find((q) => q.id === id)!;
const [chamsari, anam, beophu] = PICKUP_HUBS as unknown as [PickupHub, PickupHub, PickupHub];
const NOON = 12 * 60;

// ---- orders and pay

test('1. catalog: three pickup places, eight destinations and twelve orders, four at each place', () => {
  assert.deepEqual(PICKUP_HUBS.map((q) => q.id), ['hub_chamsari', 'hub_anam', 'hub_beophu']);
  assert.deepEqual(DROP_SPOTS.map((q) => q.id), ['main_gate', 'central_plaza', 'central_library', 'lg_posco', 'minju_plaza', 'sk_future', 'hana_square', 'anam_hospital']);
  assert.equal(DELIVERY_ORDERS.length, 12);
  for (const pick of ['id', 'menu', 'customer'] as const) assert.equal(new Set(DELIVERY_ORDERS.map((q) => q[pick])).size, 12, pick);
  for (const h of PICKUP_HUBS) assert.equal(DELIVERY_ORDERS.filter((q) => q.hubId === h.id).length, 4, h.id);
  assert.deepEqual(new Set(DELIVERY_ORDERS.map((q) => q.dropId)), new Set(DROP_SPOTS.map((q) => q.id)), 'every destination is used');
  const wanted: Record<string, [string, string]> = {
    '참살이 떡볶이 세트': ['hub_chamsari', 'minju_plaza'], '안암 제육덮밥': ['hub_anam', 'central_library'], '법후 국밥': ['hub_beophu', 'sk_future'], '밤샘 아이스 아메리카노 4잔': ['hub_chamsari', 'hana_square'],
    '고연전 뒤풀이 치킨': ['hub_anam', 'central_plaza'], '병원 야근 김밥·어묵': ['hub_chamsari', 'anam_hospital'],
  };
  for (const [menu, way] of Object.entries(wanted)) { const q = DELIVERY_ORDERS.find((o) => o.menu === menu)!; assert.deepEqual([q.hubId, q.dropId], way, menu); }
});

test('2. catalog: pay, tips and time limits stay in their ranges, and drinks and soups are fragile', () => {
  for (const q of DELIVERY_ORDERS) {
    assert.ok(q.basePay >= 3500 && q.basePay <= 5500 && q.basePay % 500 === 0, q.id);
    assert.ok(q.tipMax > 0 && q.tipMax <= 2500 && q.tipMax % 100 === 0, q.id);
    assert.ok(Number.isInteger(q.limitS) && q.limitS >= 55, q.id);
    if (/아메리카노|라떼|국밥|칼국수|라면|어묵|떡볶이/.test(q.menu)) assert.equal(q.fragile, true, q.id);
  }
  assert.ok(DELIVERY_ORDERS.some((q) => !q.fragile));
  // Two ways are longer than anybody can run in 95 s: 655 m and 604 m on foot, with legs that make 7.2 m/s at best.
  assert.deepEqual(DELIVERY_ORDERS.filter((q) => q.limitS > 95).map((q) => q.id), ['anam_jeyuk', 'beophu_gukbap']);
});

test('3. orders: the hours pass midnight, and at every hour each place has something', () => {
  const coffee = orderOf('chamsari_americano');
  assert.deepEqual([18, 19, 23, 0, 4, 5, 12].map((h) => wantedAt(coffee, h * 60)), [false, true, true, true, true, false, false]);
  assert.deepEqual([wantedAt(coffee, 24 * 60 + 30), wantedAt(coffee, -60), wantedAt(coffee, NaN)], [true, true, false]);
  for (let h = 0; h < 24; h++) for (const hub of PICKUP_HUBS) assert.equal(nextOrder(hub.id, h * 60, [], 0).hubId, hub.id);
});

test('4. orders: the choice is fixed by its inputs, fits the time of day, never repeats the last one and gets round to all four', () => {
  for (const hub of PICKUP_HUBS) {
    let history: string[] = [];
    const seen = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const minutes = (k * 61) % 1440, q = nextOrder(hub.id, minutes, history, k), last = history.at(-1);
      assert.equal(nextOrder(hub.id, minutes, [...history], k), q, 'the same state gives the same order');
      assert.notEqual(q.id, last);
      if (DELIVERY_ORDERS.some((o) => o.hubId === hub.id && o.id !== last && wantedAt(o, minutes))) assert.ok(wantedAt(q, minutes), q.id + ' at ' + minutes);
      history = [...history.filter((id) => id !== q.id), q.id];
      seen.add(q.id);
    }
    assert.equal(seen.size, 4, hub.id);
  }
  for (const done of [NaN, -3, 1.5, Infinity]) assert.ok(nextOrder('hub_anam', NOON, [], done));
  for (const f of readdirSync(root + 'src/gameplay/anam_delivery_express')) assert.doesNotMatch(readFileSync(root + 'src/gameplay/anam_delivery_express/' + f, 'utf8'), /Math\.random|Date\.now|performance\.now/, f);
});

test('5. pay: the tip follows time and bag, the bonus the row of deliveries', () => {
  const q = { tipMax: 2000, limitS: 80 };
  assert.deepEqual([speedTip(q, 80, 100), speedTip(q, 40, 100), speedTip(q, 40, 50), speedTip(q, 0, 100), speedTip(q, 80, 0)], [2000, 1000, 500, 0, 0]);
  assert.deepEqual([speedTip(q, 200, 300), speedTip(q, NaN, 100), speedTip(q, -5, 100)], [2000, 0, 0]);
  for (const o of DELIVERY_ORDERS) for (let k = 0; k <= 20; k++) { const tip = speedTip(o, (o.limitS * k) / 20, 100 - k); assert.ok(tip >= 0 && tip <= o.tipMax && tip % 100 === 0); }
  assert.deepEqual([0, 1, 2, 3, 4, 50].map(comboBonus), [0, 0, 1000, 2000, 2000, 2000]);
  assert.deepEqual([undefined, null, NaN, -4, Infinity, '7', 3].map(countOf), [0, 0, 0, 0, 0, 0, 3]);
});

test('6. bag: small knocks do nothing, bigger ones cost more, and no single one breaks an untouched bag', () => {
  assert.deepEqual([hurtLoss(0), hurtLoss(-3), hurtLoss(NaN), crashLoss(1.9), crashLoss(NaN), landingLoss(9, 9), landingLoss(NaN, 9)], [0, 0, 0, 0, 0, 0, 0]);
  for (const f of [hurtLoss, crashLoss, (v: number) => landingLoss(v, 5.5)]) { let last = 0; for (let v = 1; v < 200; v++) { const now = f(v); assert.ok(now >= last && Number.isFinite(now)); last = now; } assert.ok(last * FRAGILE_FACTOR < 100); }
});

// ---- where the places are

test('7. world.json: all eleven places are level open ground off buildings, roadways, terrain openings, stairs, water and doorways', () => {
  assert.equal(MARKED_PLACES.length, 11);
  for (const { id, at } of MARKED_PLACES) {
    const y = world.ground(...at)!.y;
    for (const [x, z] of [at, ...ring(at, 1)]) {
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && g.normal.y > 0.985 && Math.abs(g.y - y) < 0.15, id + ' slopes');
      assert.ok(!['water', 'stairs', 'indoor', 'ice'].includes(g.surface) && g.placeId === null, id + ' on ' + g.surface);
      assert.equal(world.buildingAt(x, z), null, id);
      assert.ok(index.buildingDistance(x, z, 14) >= MIN_WALL_CLEARANCE_M, id + ' is at a wall');
      assert.ok(index.roadEdgeDistance(x, z) >= MIN_ROAD_CLEARANCE_M, id + ' is ' + index.roadEdgeDistance(x, z).toFixed(2) + ' m from a road');
      assert.equal(index.inHole(x, z, 1), false, id);
      assert.ok(!onSteps(city, x, z, 1) && !city.open(x, z), id + ' is on stairs');
      assert.equal(beforeDoor(city, x, z, 0.4), false, id + ' is before a door');
    }
    for (const p of [at, ...ring(at, 0.8)]) assert.ok(['sidewalk', 'stone', 'asphalt'].includes(world.ground(...p)!.surface), id + ' lies on pavement');
    for (const r of [2, 3]) for (const [x, z] of ring(at, r)) assert.ok(!['water', 'stairs'].includes(world.ground(x, z)?.surface ?? 'water'), id + ' is less than 3 m from water or stairs');
    // Models of landmarks reach farther than their outlines, and the map does not know it.
    for (const site of [mainHall, library, posco, future, samsung]) assert.ok(distanceTo(site, ...at) > 2.5, id + ' is on the model of ' + site.id);
  }
});

test('8. neighbours: each destination is at the landmark it names, and the places keep apart from each other', () => {
  const near: Record<string, [At, number]> = {
    main_gate: [[0, 0], 32], central_plaza: [[-29.5, -28.5], 40], central_library: [[-14, -311], 80], lg_posco: [[103, -192], 45], minju_plaza: [[-160, 148], 32], sk_future: [[-137, 28], 60], hana_square: [[-675, 344], 30], anam_hospital: [[-700, 134], 70],
    hub_chamsari: [[-407, 440], 30], hub_anam: [[-375, 183], 25], hub_beophu: [[-98, -388], 25],
  };
  for (const { id, at } of MARKED_PLACES) assert.ok(gap(at, near[id]![0]) <= near[id]![1], id + ' is ' + gap(at, near[id]![0]).toFixed(0) + ' m away');
  MARKED_PLACES.forEach((a, i) => { for (const b of MARKED_PLACES.slice(i + 1)) assert.ok(gap(a.at, b.at) > 25, a.id + ' and ' + b.id); });
});

interface Named { readonly label: string; readonly at: At }
/** Everything outdoors that answers E, with every stop of whatever moves, and everybody a mission puts on the campus. */
function outdoorSpots(): Record<string, Named[]> {
  const found: Record<string, Named[]> = {};
  const put = (group: string, label: string, at: At): void => { (found[group] ??= []).push({ label, at }); };
  /** Takes every position of a data file, however deep it lies. */
  const walk = (group: string, label: string, v: unknown): void => {
    if (Array.isArray(v)) { v.forEach((q, i) => { walk(group, label + '/' + i, q); }); return; }
    if (typeof v !== 'object' || v === null) return;
    const o = v as Record<string, unknown>, { at, x, z } = o;
    if (Array.isArray(at) && typeof at[0] === 'number' && typeof at[1] === 'number') put(group, label + ':' + String(o.id ?? ''), [at[0], at[1]]);
    if (typeof x === 'number' && typeof z === 'number') put(group, label, [x, z]);
    for (const [k, q] of Object.entries(o)) walk(group, label + '.' + k, q);
  };
  walk('map', 'map', readJson('map'));
  walk('activities', 'activities', readJson('activities'));
  walk('ku_activities', 'ku', readJson('ku_activities'));
  const { events } = readJson('events/world_events') as { events: { id: string }[] };
  assert.equal(events.length, 40);
  for (const e of events) { const n = found.dynamic_events?.length ?? 0; walk('dynamic_events', e.id, e); assert.ok(found.dynamic_events!.length > n, e.id + ' has a place'); }
  for (const d of ['side', 'story']) for (const f of readdirSync(root + 'public/content/' + d)) if (f !== 'index.json') walk('missions', d + '/' + f, readJson(d + '/' + f.replace('.json', '')));
  for (const p of allInteractionPoints()) put('world_interactions', p.id, p.at);
  for (const p of JOB_SPOTS) put('JOB_SPOTS', p.id, p.at);
  for (const p of PRESS_SITES) put('PRESS_SITES', p.id, p.at);
  for (const p of QUIZ_SPOTS) put('QUIZ_SPOTS', p.id, p.at);
  for (const p of STOPS) put('STOPS', p.id, p.at);
  for (const p of SPORT_SPOTS) put('SPORT_SPOTS', p.kind, p.at);
  for (const [group, list] of Object.entries({ BOARD_SITES, STALL_SITES, VIEW_SITES, SHELTER_SITES, CLOCK_SITES, FLEET_SITES, BOOTH_SITES, BIKE_STATIONS, PROP_SITES, PATIO_SITES, BUSKING_SITES, HISTORY_SITES })) for (const p of list as readonly { id: string; x: number; z: number }[]) put(group, p.id, [p.x, p.z]);
  for (const c of COURSES) for (const at of [c.start, ...c.checkpoints.map((q) => q.at)]) put('COURSES', c.id, at);
  put('campus_festival', 'cheer', CHEER_SPOT);
  for (const p of allCampusMonumentSites()) put('campus_monuments', p.id, [p.x, p.z]);
  for (const [x, z, yaw] of BOARDS) put('maps', 'map board', [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1]);
  for (const p of allHabitatSpots()) put('animals', p.id, p.at);
  for (const d of DOG_SPECS) for (const at of [d.home, ...d.patrol]) put('animals', d.id, at);
  put('animals', 'beojji', [BEOJJI_HOME.x, BEOJJI_HOME.z]);
  return found;
}
function assertApart(others: readonly Named[]): void {
  for (const q of MARKED_PLACES) for (const e of others) { const d = gap(q.at, e.at); assert.ok(Number.isFinite(d) && d >= MIN_SPOT_CLEARANCE_M, q.id + ' is ' + d.toFixed(2) + ' m from ' + e.label); }
}

test('9. E spots: at least 3.5 m from every one outdoors, all 33 street events among them', () => {
  assert.equal(MIN_SPOT_CLEARANCE_M, 3.5);
  const groups = outdoorSpots();
  assert.deepEqual(Object.keys(groups).sort(), ['BIKE_STATIONS', 'BOARD_SITES', 'BOOTH_SITES', 'BUSKING_SITES', 'CLOCK_SITES', 'COURSES', 'FLEET_SITES', 'HISTORY_SITES', 'JOB_SPOTS', 'PATIO_SITES', 'PRESS_SITES', 'PROP_SITES', 'QUIZ_SPOTS', 'SHELTER_SITES', 'SPORT_SPOTS', 'STALL_SITES', 'STOPS', 'VIEW_SITES', 'activities', 'animals', 'campus_festival', 'campus_monuments', 'dynamic_events', 'ku_activities', 'map', 'maps', 'missions', 'world_interactions']);
  assert.ok(Object.values(groups).flat().length > 1500);
  assertApart(Object.values(groups).flat());
});

test('10. E spots: at least 3.5 m from every one indoors, in the frames of the real buildings, and off their doors', async () => {
  const own = createWorld(file, navBuffer()), errors: string[] = [];
  const s = { world: own, hud: emptyHud(), entities: createEntityStore(), events: createEventBus(() => {}), input: createInput().port, environment: createEnvironment().port, scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(1).stream, save: createSave({ getItem: () => null, setItem: () => {}, removeItem: () => {} }), assets: { all: () => [], has: () => false, load: () => Promise.reject(new Error('no pictures here')), release: () => {} } } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w) => { errors.push(w); }).registry;
  const plain = {} as never, places: PlaceDefinition[] = [
    ...[posco, library].map((q) => poscoLib(s, plain, q).place), ...[future, samsung].map((q) => skSamsung(s, plain, q).place), ...HALLS.map((q) => createHall(s, plain, q).place), ...HANA_SITES.map((q) => hanaSci(s, plain, q).place),
    ...ANAM_SITES.map((q) => anamInterior(s, plain, q, null).place), ...HOUSES.map((q) => createHouse(s, plain, q).place), ...HOSPITAL_SITES.map((q) => hospital(s, plain, q).place),
  ];
  for (const p of places) s.places.register(p);
  const rooms = Object.entries(PLACES).flatMap(([id, plan]) => { const f = frameOf(s.places.get(id)!, plan.ref)!; return plan.spots.map((q) => ({ label: 'room:' + q.id, at: inFrame(f, q.at[0], q.at[2]) as At })); });
  const npc = createNpcInteractions(s, { headless: true });
  await npc.init();
  const indoor = npcInteractionsOf(s)!.indoor.resolvedSpots().map((q) => ({ label: q.id, at: [q.x, q.z] as const }));
  assert.ok(rooms.length > 0 && indoor.length >= 12);
  assertApart([...rooms, ...indoor]);
  for (const p of places) for (const a of p.anchors) if (a.kind === 'door') for (const q of MARKED_PLACES) assert.ok(gap(q.at, [a.position.x, a.position.z]) > 2.5, q.id + ' is at the door ' + a.id);
  npc.dispose();
  assert.deepEqual(errors, []);
});

test('11. surroundings: clear of trees, lamps, benches, terraces, plants, parked cars, masts and statues, and paths lead there', () => {
  for (const q of MARKED_PLACES) {
    const cx = Math.floor(q.at[0] / 128), cz = Math.floor(q.at[1] / 128);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      const key = cx + i + '_' + (cz + k), { trees, props } = cityThings(city, key);
      for (const t of [...trees, ...props, ...furnitureOf(city, key)]) assert.ok(gap(q.at, [t.x, t.z]) >= 1.8, q.id + ' touches something at ' + t.x.toFixed(1) + ', ' + t.z.toFixed(1));
    }
    for (const t of STANDS) assert.ok(gap(q.at, [t.x, t.z]) > 3, q.id + ' touches ' + t.id);
    for (const t of FLORA_SITES) assert.ok(gap(q.at, [t.x, t.z]) > Math.hypot(t.halfW, t.halfD) + 1, q.id + ' touches ' + t.id);
    for (const t of TERRACE_SITES) assert.ok(gap(q.at, [t.x, t.z]) > Math.hypot(EXTENTS[t.kind].halfW, EXTENTS[t.kind].halfD) + 1, q.id + ' touches ' + t.id);
    for (const t of GARLAND_SPANS) for (const p of [t.a, t.b]) assert.ok(gap(q.at, p) > 2, q.id + ' touches a mast of ' + t.id);
    const end = world.route({ x: 0, y: 0, z: 0 }, { x: q.at[0], y: 0, z: q.at[1] }, 'walk')?.at(-1);
    assert.ok(end && gap([end.x, end.z], q.at) <= 1.5, 'no way to ' + q.id);
  }
});

// ---- a running game

interface RigOptions { progress?: Record<string, number>; storage?: Map<string, string>; headless?: boolean; audio?: SynthAudioContext | null }

async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], paid: { delta: number; reason: string }[] = [], colliders: string[] = [];
  const random = createRandom(4242), input = createInput(), entities = createEntityStore(), environment = createEnvironment();
  const fail = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.stack : String(e))); };
  const events = createEventBus(fail);
  const none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not here'); } }) as T;
  const save = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  const s = {
    world, physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events, input: input.port,
    assets: none('assets'), places: null, quality: createQuality('low'), save, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  if (save.read().status === 'empty') {
    save.write({
      version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: NOON,
      player: { position: { x: 0, y: world.ground(0, 0)!.y, z: 0 }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
      missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet }, collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
    });
  }
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s);
  const module = createAnamDeliveryExpress(s, { headless: o.headless ?? true, audioContext: o.audio ?? null });
  // The order of src/app/modules.ts.
  const modules: GameModule[] = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))),
    createCampusSports(s, { headless: true, audioContext: null }), createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }),
    createCampusShuttleTravel(s, { headless: true, audioContext: null }), createCampusRunningClub(s, { headless: true, audioContext: null }), createCampusQuiz(s, { headless: true }), module, player.module, cam.module,
  ];
  const loop = createLoop(modules, {
    beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); },
  });
  await physics.init();
  const { addStatic } = s.physics;
  s.physics.addStatic = (...a) => { colliders.push(a[0]); return addStatic.apply(s.physics, a); };
  const pressed = s.input.pressed;
  for (const m of modules) if (m !== physics) await m.init();
  player.control.spawn({ x: 0, y: world.ground(0, 0)!.y + 0.02, z: 0 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  loop.runTicks(3);
  const game = anamDeliveryOf(s)!.delivery.game!;
  assert.ok(game, 'the module has found the running game');
  // The street events come and go by chance and have tests of their own.
  directorOf(s)!.closed = () => 'season';

  const me = () => entities.get(entities.playerId)!, live = () => anamDeliveryOf(s)!, delivery = () => live().delivery;
  const run = (seconds: number): void => { loop.runTicks(Math.round(seconds * 60)); };
  const go = (x: number, z: number, yaw = 0): void => {
    const y = world.ground(x, z)!.y, { vehicle } = me();
    if (vehicle !== null) { s.physics.vehicle(vehicle)!.teleport({ x, y: y + 0.4, z }, yaw); loop.runTicks(30); return; }
    const p = { x, y: y + 0.02, z };
    s.physics.character(entities.playerId)!.teleport(p, yaw);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
    loop.runTicks(4);
  };
  const tap = (a: Parameters<typeof input.port.inject>[0] = 'interact'): void => { input.port.inject(a, 1, 1); loop.runTicks(3); };
  const at = (q: { at: At }): void => { go(q.at[0], q.at[1]); };
  /** Goes to a pickup place and presses E. */
  const begin = (hub: PickupHub = chamsari): DeliveryOrder => { at(hub); tap(); const { active } = delivery(); assert.ok(active, 'E takes an order'); return active.order; };
  const finish = (): void => { at(delivery().active!.drop); tap(); };
  const seat = (archetype: ArchetypeKey, x: number, z: number, yaw = 0): EntityId => { const id = game.body.spawnVehicle(archetype, x, z, yaw); loop.runTicks(20); game.body.sit(id); loop.runTicks(20); return id; };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  /** Rules see a mission without its script running. */
  const pretend = (id: string | null): void => { Object.defineProperty(game.missions, 'running', { get: () => id, configurable: true }); };
  return {
    s, game, loop, storage, errors, paid, colliders, module, cam, me, run, go, at, tap, begin, finish, seat, stored, pretend, pressed,
    get live() { return live(); }, get delivery() { return delivery(); },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    progress: (): Record<string, number> => game.g.progress,
    toasts: (): string[] => s.hud.toasts.map((t) => t.title),
    earned: (): number[] => paid.filter((p) => p.reason === PAY_REASON).map((p) => p.delta),
    draw: (dt = 1 / 60): void => { module.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); module.frame!.ui!({ frameDt: dt, alpha: 1, tick: 0 }); },
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> {
  const r = await setup(o);
  try { await f(r); } finally { r.end(); }
}

const yawOf = (x: number, z: number): number => Math.atan2(-x, -z), wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Runs along the footpaths with real keys until E is offered. Returns the seconds. */
function runTo(r: Rig, to: At): number {
  const p0 = r.me().position, path = [...world.route(p0, { x: to[0], y: 0, z: to[1] }, 'walk')!, { x: to[0], y: 0, z: to[1] }];
  let i = 0, ticks = 0;
  while (reachTo(r.s, to) >= DROP_RADIUS_M - 0.1 && ticks < 60 * 180) {
    const p = r.me().position;
    while (i < path.length - 1 && Math.hypot(path[i]!.x - p.x, path[i]!.z - p.z) < 1.2) i++;
    r.cam.rig.yaw = yawOf(path[i]!.x - p.x, path[i]!.z - p.z);
    r.s.input.inject('moveForward', 1, 1);
    r.s.input.inject('sprint', 1, 1);
    r.loop.runTicks(1);
    ticks++;
  }
  return ticks / 60;
}
/** Drives along a path with real keys, slower in bends. Returns the seconds. */
function driveTo(r: Rig, to: At, mode: 'walk' | 'drive', most: number): number {
  const id = r.me().vehicle!, path = [...world.route(r.me().position, { x: to[0], y: 0, z: to[1] }, mode)!, { x: to[0], y: 0, z: to[1] }], near = mode === 'drive' ? 5 : 2.5;
  let i = 0, ticks = 0;
  while (reachTo(r.s, to) >= DROP_RADIUS_M - 0.1 && ticks < 60 * 180) {
    const v = r.s.entities.get(id)!, p = v.position, c = r.s.physics.vehicle(id)!;
    assert.equal(r.me().vehicle, id, 'thrown off at ' + p.x.toFixed(0) + ', ' + p.z.toFixed(0));
    while (i < path.length - 1 && Math.hypot(path[i]!.x - p.x, path[i]!.z - p.z) < near) i++;
    const a = path[i]!, b = path[Math.min(i + 1, path.length - 1)]!, d = Math.hypot(a.x - p.x, a.z - p.z), off = wrap(yawOf(a.x - p.x, a.z - p.z) - v.yaw);
    const turn = i < path.length - 1 ? Math.abs(wrap(yawOf(b.x - a.x, b.z - a.z) - yawOf(a.x - p.x, a.z - p.z))) : 0;
    const goal = Math.min(most, 3 + (most - 3) * Math.max(0, 1 - Math.abs(off) / 0.9), Math.sqrt(Math.max(9, (3.5 + 5 * Math.max(0, 1 - turn / 1.2)) ** 2 + 8 * Math.max(0, d - 4))));
    r.s.input.inject(off > 0 ? 'steerLeft' : 'steerRight', Math.min(1, Math.abs(off) * 1.8), 1);
    if (c.speed < goal) r.s.input.inject('throttle', Math.min(1, 0.25 + (goal - c.speed) * 0.3), 1);
    else if (c.speed > goal + 0.8) r.s.input.inject('brake', Math.min(1, (c.speed - goal) * 0.25), 1);
    r.loop.runTicks(1);
    ticks++;
  }
  return ticks / 60;
}

test('12. in time on foot: a runner with real legs brings every one of the twelve orders, with E at both ends', async () => {
  await withRig({}, (r) => {
    const open = new Set(DELIVERY_ORDERS.map((q) => q.id));
    for (let k = 0; open.size > 0 && k < 40; k++) {
      const want = DELIVERY_ORDERS.find((q) => open.has(q.id))!;
      r.s.environment.setClock(want.hours[0] * 60 + 30);
      r.at(hubOf(want.hubId));
      r.run(4.5);
      r.tap();
      const { order, drop } = r.delivery.active!;
      // Something else fits this hour too and comes first.
      if (!open.has(order.id)) { r.finish(); continue; }
      const seconds = runTo(r, drop.at);
      assert.ok(r.delivery.active, order.id + ' was too late after ' + seconds.toFixed(1) + ' s of ' + order.limitS);
      assert.ok(seconds <= order.limitS * 0.94, order.id + ' takes ' + seconds.toFixed(1) + ' s of ' + order.limitS);
      assert.ok(seconds >= order.limitS * 0.6, order.id + ' is no challenge with ' + seconds.toFixed(1) + ' s of ' + order.limitS);
      assert.equal(r.delivery.active.condition, 100, order.id + ': running does the bag no harm');
      r.tap();
      assert.equal(r.delivery.receipt!.order.id, order.id);
      open.delete(order.id);
    }
    assert.deepEqual([...open], []);
  });
});

test('13. in time on wheels: a kick scooter, a scooter and a car do it too, and E hands over without getting out', async () => {
  await withRig({}, (r) => {
    // The clock and the save decide which order waits, so each ride looks for its own.
    const rides: [ArchetypeKey, string, 'walk' | 'drive', number][] = [['kickboard', 'anam_chicken', 'walk', 9], ['scooter', 'beophu_gukbap', 'walk', 13], ['hatchback', 'chamsari_gimbap', 'drive', 18]];
    for (const [archetype, id, mode, most] of rides) {
      const order = orderOf(id), hub = hubOf(order.hubId), drop = dropOf(order.dropId).at;
      const path = world.route({ x: hub.at[0], y: 0, z: hub.at[1] }, { x: drop[0], y: 0, z: drop[1] }, mode)!, next = path.find((q) => Math.hypot(q.x - hub.at[0], q.z - hub.at[1]) > 6)!;
      for (let k = 0; r.delivery.offerAt(hub).id !== id && k < 24; k++) { r.s.environment.setClock(((order.hours[0] + k) % 24) * 60 + 5); if (r.delivery.offerAt(hub).id !== id && wantedAt(order, r.s.environment.clockMinutes)) { r.begin(hub); r.finish(); } }
      const vehicle = r.seat(archetype, hub.at[0], hub.at[1], yawOf(next.x - hub.at[0], next.z - hub.at[1]));
      r.tap();
      assert.equal(r.delivery.active!.order.id, id);
      assert.equal(r.me().vehicle, vehicle, 'E took the order and nobody got out');
      const seconds = driveTo(r, drop, mode, most);
      assert.ok(r.delivery.active && seconds < order.limitS, archetype + ' needs ' + seconds.toFixed(1) + ' s of ' + order.limitS);
      assert.equal(r.prompt(), '배달 완료하기');
      r.tap();
      assert.deepEqual([r.delivery.active, r.delivery.receipt!.failure, r.me().vehicle], [null, null, vehicle]);
      r.run(1.5);
      r.game.body.vacate(vehicle);
      r.game.body.removeVehicle(vehicle);
      r.game.warning.clear();
    }
  });
});

test('14. prompt: E is offered at all three places within 2.4 m, at the destination within 3 m, and nowhere else', async () => {
  await withRig({}, (r) => {
    assert.deepEqual([PICKUP_RADIUS_M, DROP_RADIUS_M], [2.4, 3]);
    for (const hub of PICKUP_HUBS) {
      r.at(hub);
      assert.deepEqual(r.s.hud.prompt, { key: 'E', text: '배달 픽업 · ' + r.delivery.offerAt(hub).menu }, hub.id);
      assert.ok(r.s.hud.markers.some((m) => m.id === 'delivery:' + hub.id && m.kind === 'activity'));
      r.go(hub.at[0], hub.at[1] + 2.3);
      assert.match(r.prompt() ?? '', /^배달 픽업/, hub.id + ' at 2.3 m');
      r.go(hub.at[0], hub.at[1] + 2.6);
      assert.doesNotMatch(r.prompt() ?? '', /^배달/, hub.id + ' at 2.6 m');
    }
    r.begin();
    const { at } = r.delivery.active!.drop;
    r.at(chamsari);
    assert.equal(r.prompt(), null, 'no second order');
    r.go(at[0], at[1] + 3.2);
    assert.equal(r.prompt(), null);
    r.go(at[0], at[1] + 2.9);
    assert.equal(r.prompt(), '배달 완료하기');
    r.s.entities.mutate(r.s.entities.playerId, 'physics', (e) => { e.position = { ...e.position, y: e.position.y + 5 }; });
    assert.equal(r.delivery.deliver(), false, 'another floor');
  });
});

test('15. vehicles: away from a place E still gets out, a prompt of somebody else stays, and a car reaches with its body', async () => {
  await withRig({}, (r) => {
    const [x, z] = chamsari.at, id = r.seat('hatchback', x, z);
    assert.match(r.prompt() ?? '', /^배달 픽업/);
    const half = ARCHETYPES.hatchback.size[1] / 2;
    r.go(x + half + 2.2, z);
    assert.ok(Math.abs(reachTo(r.s, chamsari.at) - 2.2) < 0.25);
    assert.match(r.prompt() ?? '', /^배달 픽업/, 'the door is within reach');
    r.go(x, z + 9);
    assert.equal(r.prompt(), null);
    r.tap();
    assert.equal(r.me().vehicle, null, 'E gets out');
    r.game.body.sit(id);
    r.go(x, z);
    const other = { key: 'E', text: '다른 안내' };
    r.s.hud.prompt = other;
    r.live.delivery.resolve();
    assert.equal(r.s.hud.prompt, other);
    r.s.input.inject('interact', 1, 1);
    r.loop.runTicks(1);
    assert.equal(r.delivery.active, null, 'the key belongs to the prompt on the screen');
  });
});

test('16. pay: base, tip and bonus arrive together, are saved at once and come back with the save', async () => {
  const storage = new Map<string, string>();
  let earned = 0;
  await withRig({ storage }, (r) => {
    const order = r.begin();
    r.run(10);
    const { leftS } = r.delivery.active!;
    assert.ok(Math.abs(order.limitS - leftS - 10) < 0.2);
    r.finish();
    const receipt = r.delivery.receipt!, tip = speedTip(order, leftS - 0.1, 100);
    assert.deepEqual([receipt.base, receipt.tip, receipt.combo, receipt.paid], [order.basePay, tip, 0, order.basePay + tip]);
    assert.deepEqual(r.earned(), [receipt.paid]);
    earned = receipt.paid;
    const { progress, player } = r.stored();
    assert.deepEqual([progress[DONE_KEY], progress[BEST_STREAK_KEY], progress[EARNED_KEY], player.money], [1, 1, earned, 1000 + earned]);
    assert.deepEqual([DONE_KEY, BEST_STREAK_KEY, EARNED_KEY], ['delivery.done', 'delivery.bestStreak', 'delivery.earned']);
  });
  await withRig({ storage }, (r) => {
    assert.deepEqual([r.delivery.doneCount, r.delivery.bestStreak, r.delivery.earned, r.delivery.streak], [1, 1, earned, 0]);
    r.begin(); r.finish();
    assert.equal(r.delivery.doneCount, 2);
    assert.ok(r.delivery.earned > earned);
  });
});

test('17. pay: a lucky day adds a tenth, and the receipt and the sum show what arrived', async () => {
  await withRig({ progress: { luckUntilDay: 9, 'statue.met': 1 } }, (r) => {
    r.begin(); r.finish();
    const { base, tip, paid } = r.delivery.receipt!;
    assert.equal(paid, Math.round((base + tip) * 1.1));
    assert.deepEqual([r.delivery.earned, r.earned()], [paid, [paid]]);
  });
});

test('18. combo: the second in a row adds 1,000 won, the third and later 2,000, and a lost order starts it again', async () => {
  await withRig({}, (r) => {
    const play = (hub: PickupHub): number => { r.begin(hub); r.finish(); return r.delivery.receipt!.combo; };
    assert.deepEqual([play(chamsari), play(anam), play(beophu), play(chamsari)], [0, 1000, 2000, 2000]);
    assert.deepEqual([r.delivery.streak, r.delivery.bestStreak], [4, 4]);
    const last = r.delivery.receipt!.order.id;
    assert.notEqual(r.begin(chamsari).id, last, 'never the same order twice in a row');
    r.delivery.cancel('quit');
    assert.deepEqual([r.delivery.streak, play(anam), r.delivery.bestStreak, r.delivery.doneCount], [0, 0, 4, 5]);
  });
});

test('19. late: the order is lost without pay when the time is over, and the receipt stays 3.2 s', async () => {
  await withRig({}, (r) => {
    const order = r.begin(beophu);
    r.go(-70, -390);
    r.run(order.limitS - 1);
    assert.ok(r.delivery.active);
    r.run(1.1);
    assert.deepEqual([r.delivery.active, r.delivery.receipt!.failure, r.delivery.receipt!.paid, r.paid.length, r.delivery.doneCount], [null, 'late', 0, 0, 0]);
    assert.equal(RECEIPT_S, 3.2);
    r.run(2.9);
    assert.ok(r.delivery.receipt);
    r.run(0.4);
    assert.equal(r.delivery.receipt, null);
  });
});

test('20. bag: blows and crashes wear it down, fragile orders faster, one accident counts once, and at 0 % it is lost', async () => {
  await withRig({}, (r) => {
    const { s } = r, me = s.entities.playerId;
    const hit = (amount: number): void => { s.events.emit('entity.damaged', { target: me, source: null, amount, cause: 'melee' }); r.loop.runTicks(1); };
    const take = (id: string): void => { const q = orderOf(id); for (let k = 0; k < 24; k++) { s.environment.setClock(((q.hours[0] + k) % 24) * 60 + 5); if (r.delivery.offerAt(hubOf(q.hubId)).id === id) break; } assert.equal(r.begin(hubOf(q.hubId)).id, id); };
    take('chamsari_sandwich');
    hit(10);
    const firm = 100 - r.delivery.active!.condition;
    assert.ok(Math.abs(firm - hurtLoss(10)) < 1e-9);
    hit(10);
    assert.equal(100 - r.delivery.active!.condition, firm, 'the same moment');
    hit(20);
    assert.ok(Math.abs(100 - r.delivery.active!.condition - hurtLoss(20)) < 1e-9, 'only the worst of it');
    s.events.emit('entity.damaged', { target: me, source: me, amount: 0, cause: 'melee' });
    s.events.emit('entity.damaged', { target: 12345 as EntityId, source: me, amount: 40, cause: 'melee' });
    r.run(1);
    assert.ok(Math.abs(100 - r.delivery.active!.condition - hurtLoss(20)) < 1e-9, 'blows that hurt nobody, or others');
    r.delivery.cancel('quit');
    take('chamsari_tteokbokki');
    hit(10);
    assert.ok(Math.abs(100 - r.delivery.active!.condition - firm * FRAGILE_FACTOR) < 1e-9);
    s.entities.mutate(me, 'script', (e) => { e.health = 100; });
    for (let k = 0; k < 8 && r.delivery.active; k++) { r.run(0.7); s.entities.mutate(me, 'script', (e) => { e.health = 100; }); hit(20); }
    assert.deepEqual([r.delivery.active, r.delivery.receipt!.failure, r.delivery.streak, r.paid.length], [null, 'broken', 0, 0]);
  });
});

test('21. bag: a crash of the own vehicle and a hard landing count, a hop does not', async () => {
  await withRig({}, (r) => {
    const id = r.seat('scooter', ...chamsari.at);
    r.tap();
    const run = (): number => r.delivery.active!.condition;
    r.run(0.7);
    assert.equal(run(), 100);
    r.s.events.emit('vehicle.collided', { vehicle: id, other: null, impulse: 1.5 * 190, at: { x: 0, y: 0, z: 0 } });
    r.s.events.emit('vehicle.collided', { vehicle: 777 as EntityId, other: null, impulse: 9000, at: { x: 0, y: 0, z: 0 } });
    r.loop.runTicks(1);
    assert.equal(run(), 100, 'a touch, and the crash of somebody else');
    r.s.events.emit('vehicle.collided', { vehicle: id, other: null, impulse: 5 * 190, at: { x: 0, y: 0, z: 0 } });
    r.loop.runTicks(1);
    const factor = r.delivery.active!.order.fragile ? FRAGILE_FACTOR : 1;
    assert.ok(Math.abs(100 - run() - crashLoss(5) * factor) < 1e-6);
    r.run(1);
    const before = run(), v = r.s.physics.vehicle(id)!, p = r.me().position;
    r.s.input.inject('jump', 1, 1);
    r.run(1.2);
    assert.equal(run(), before, 'a hop');
    v.teleport({ x: p.x, y: p.y + 5, z: p.z }, 0);
    r.run(1.6);
    assert.ok(run() < before, 'a fall of five metres');
  });
});

test('22. guards: a mission, a timer, a chase, a job, a sport, a shuttle, a quiz, a run, an event and a KU game hold it back and end it', async () => {
  await withRig({}, (r) => {
    const { s, game } = r;
    const set = (o: object, k: string, v: unknown): (() => void) => { const had = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { get: () => v, configurable: true }); return () => { if (had) Object.defineProperty(o, k, had); else delete (o as Record<string, unknown>)[k]; }; };
    const cases: [string, string, () => () => void][] = [
      ['mission', 'mission', () => { r.pretend('race'); return () => { r.pretend(null); }; }],
      ['timer', 'mission', () => set(s.hud, 'timer', { label: 'x', remainingS: 9, warnBelowS: 3 })],
      ['chase', 'pursuit', () => set(game.warning, 'level', 1)],
      ['job', 'event', () => set(campusJobsOf(s)!.jobs, 'routine', { kind: 'study' })],
      ['sport', 'event', () => set(campusSportsOf(s)!, 'active', 'hoops')],
      ['shuttle', 'event', () => set(campusShuttleOf(s)!, 'phase', { kind: 'map' })],
      ['quiz', 'event', () => set(campusQuizOf(s)!.quiz, 'round', {})],
      ['run', 'event', () => set(campusRunningClubOf(s)!, 'run', {})],
      ['event', 'event', () => set(directorOf(s)!, 'current', {})],
      ['ku', 'event', () => set(kuManagerOf(s)!, 'active', {})],
    ];
    for (const [name, why, on] of cases) {
      r.begin();
      const undo = on();
      try {
        assert.equal(r.delivery.deliver(), false, name);
        r.module.tick!.script!({ tick: 0, dt: 1 / 60, timeS: 0 });
        assert.deepEqual([r.delivery.active, r.delivery.lastCancel, r.delivery.blocked()], [null, why, why], name);
        assert.equal(r.delivery.start(chamsari), false, name);
      } finally { undo(); }
      r.run(0.05);
      assert.match(r.prompt() ?? '', /^배달 픽업/, name + ' is over');
    }
    assert.equal(r.paid.length, 0);
    // These only keep a new order away.
    const me = s.entities.playerId, npc = npcInteractionsOf(s)!, waits: [string, () => () => void][] = [
      ['busy', () => set(npc.talk, 'activeSession', {})], ['downed', () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 5; }); return () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 0; }); }; }],
      ['menu', () => { s.hud.screen = 'paused'; return () => { s.hud.screen = 'playing'; }; }], ['held', () => set(game.body, 'frozen', true)],
    ];
    for (const [why, on] of waits) { const undo = on(); try { assert.deepEqual([r.delivery.blocked(), r.delivery.start(chamsari)], [why, false]); } finally { undo(); } }
  });
});

test('23. guards: the real events of a chase, a mission and a knock-out end it, a tumble off a scooter does not', async () => {
  await withRig({}, (r) => {
    const { s } = r, me = s.entities.playerId;
    for (const [reason, emit] of [
      ['pursuit', () => { s.events.emit('warning.changed', { from: 0, to: 1 }); }], ['mission', () => { s.events.emit('mission.changed', { id: 'x', state: 'active', step: 0 }); }], ['downed', () => { s.events.emit('entity.downed', { id: me, by: null }); }],
    ] as const) { r.begin(); emit(); r.loop.runTicks(1); assert.deepEqual([r.delivery.active, r.delivery.lastCancel], [null, reason]); }
    r.begin();
    s.events.emit('warning.changed', { from: 1, to: 0 });
    s.events.emit('mission.changed', { id: 'x', state: 'offered', step: 0 });
    s.entities.mutate(me, 'script', (e) => { e.downedS = 1; });
    r.run(1.2);
    assert.ok(r.delivery.active);
    r.game.warning.add('assault', 20, 1);
    r.run(0.1);
    assert.deepEqual([r.delivery.active, r.delivery.lastCancel], [null, 'pursuit']);
    assert.ok(r.toasts().includes('배달 취소'));
  });
});

test('24. photo mode: opening it gives the order back, and a photo mode that stays shut does nothing', async () => {
  const before = PhotoModeController.prototype.enter;
  await withRig({}, (r) => {
    const photo = new PhotoModeController(r.s, null);
    r.begin();
    r.s.hud.screen = 'map';
    assert.equal(photo.enter(), false);
    assert.ok(r.delivery.active);
    r.s.hud.screen = 'playing';
    assert.equal(photo.enter(), true);
    assert.deepEqual([r.delivery.active, r.delivery.lastCancel], [null, 'photo']);
    photo.exit();
    r.run(0.1);
    assert.match(r.prompt() ?? '', /^배달 픽업/);
  });
  assert.equal(PhotoModeController.prototype.enter, before, 'the method is as it was');
});

test('25. offers: during a delivery no job, quiz, bench or event answers E, missions still do, and all come back', async () => {
  await withRig({}, (r) => {
    const { sandbox } = r.game, before = sandbox.offers().actions.length;
    assert.ok(before > 5);
    r.begin();
    const during = sandbox.offers();
    assert.deepEqual([during.actions.length, during.markers.map((m) => [m.kind, m.id])], [0, [['objective', 'delivery:' + r.delivery.active!.drop.id]]]);
    r.at(QUIZ_SPOTS[0]!);
    assert.equal(r.prompt(), null);
    r.tap();
    assert.equal(campusQuizOf(r.s)!.quiz.round, null);
    r.finish();
    r.at(QUIZ_SPOTS[0]!);
    assert.equal(r.prompt(), '고대 상식 퀴즈 도전');
    r.tap();
    assert.ok(campusQuizOf(r.s)!.quiz.round);
    assert.equal(r.delivery.blocked(), 'event');
  });
});

test('26. menus: time and bag stand still behind a menu', async () => {
  await withRig({}, (r) => {
    r.begin();
    const { leftS } = r.delivery.active!;
    r.s.hud.screen = 'paused';
    r.run(5);
    assert.equal(r.delivery.active!.leftS, leftS);
    r.s.hud.screen = 'playing';
    r.run(1);
    assert.ok(Math.abs(leftS - r.delivery.active!.leftS - 1) < 0.05);
  });
});

// ---- keys and page

/** Puts a value in the place of a global and gives back what was there. */
function swap(name: string, value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => { if (had) Object.defineProperty(globalThis, name, had); else delete (globalThis as Record<string, unknown>)[name]; };
}
function fakeWindow() {
  const win = new EventTarget(), restore = swap('window', win);
  return {
    win: win as EventTarget & { __anamDelivery?: AnamDeliveryAPI }, restore,
    press(code: string, over: object = {}): Event {
      const { target, ...rest } = over as { target?: object }, e = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...rest });
      if (target) Object.defineProperty(e, 'target', { value: target });
      win.dispatchEvent(e);
      return e;
    },
  };
}
/** As much of a page as the ticket uses. */
class FakeElement {
  children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly attributes: Record<string, string> = {}; readonly style: Record<string, string> = {};
  hidden = false; parent: FakeElement | null = null; box: Box = { left: 0, top: 0, right: 0, bottom: 0 }; readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  remove(): void { const list = this.parent?.children; if (list) list.splice(list.indexOf(this), 1); this.parent = null; }
  getBoundingClientRect(): Box & { width: number; height: number } { return { ...this.box, width: this.box.right - this.box.left, height: this.box.bottom - this.box.top }; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.children = [v]; }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...((c.attributes.class ?? '').split(' ').includes(cls) ? [c] : []), ...c.all(cls)])); }
}
function fakePage() {
  const head = new FakeElement('head'), host = new FakeElement('div'), state = { photo: false, layer: false, focus: true, neighbours: [] as FakeElement[] };
  const page = Object.assign(new EventTarget(), {
    head, body: host, pointerLockElement: null as object | null, hasFocus: () => state.focus, createElement: (t: string) => new FakeElement(t), getElementById: (id: string) => (id === 'ui' ? host : null),
    querySelector: (q: string) => (state.photo || (state.layer && q.includes('.pa-drawer.on')) ? host : null), querySelectorAll: () => state.neighbours,
  });
  const undo = [swap('document', page), swap('innerWidth', 1280), swap('innerHeight', 720), swap('getComputedStyle', () => ({ visibility: 'visible', opacity: '1' }))];
  return { page, head, host, state, restore: () => { for (const f of undo) f(); } };
}

test('27. Escape: gives the order up and nobody else sees it, but an open layer, a menu, other keys and an idle rider leave it alone', async () => {
  await withRig({}, async (r) => {
    // The other modules of the game start without a page.
    const w = fakeWindow(), p = fakePage();
    try {
      await r.module.init();
      let seen = 0;
      w.win.addEventListener('keydown', () => { seen++; });
      assert.equal(w.press('Escape').defaultPrevented, false);
      r.begin();
      for (const f of [() => { p.state.layer = true; return () => { p.state.layer = false; }; }, () => { p.state.photo = true; return () => { p.state.photo = false; }; }, () => { r.s.hud.screen = 'paused'; return () => { r.s.hud.screen = 'playing'; }; }]) { const undo = f(); w.press('Escape'); undo(); assert.ok(r.delivery.active); }
      w.press('KeyW'); w.press('Escape', { ctrlKey: true }); w.press('Escape', { target: { tagName: 'INPUT' } });
      assert.deepEqual([seen, r.delivery.active !== null], [7, true]);
      assert.equal(w.press('Escape', { repeat: true }).defaultPrevented, true);
      assert.ok(r.delivery.active, 'a key that is held down gives nothing up');
      assert.equal(w.press('Escape').defaultPrevented, true);
      assert.deepEqual([seen, r.delivery.active, r.delivery.lastCancel, r.s.hud.screen], [7, null, 'quit', 'playing']);
      w.press('Escape');
      assert.equal(seen, 8);
    } finally { r.module.dispose(); p.restore(); w.restore(); }
  });
});

test('28. mouse: Escape in the captured view gives the order up without the pause menu; another window with the focus still pauses', async () => {
  await withRig({}, async (r) => {
    const w = fakeWindow(), p = fakePage();
    try {
      await r.module.init();
      let paused = 0;
      p.page.addEventListener('pointerlockchange', () => { if (!p.page.pointerLockElement) paused++; });
      const lock = (on: boolean): void => { p.page.pointerLockElement = on ? {} : null; p.page.dispatchEvent(new Event('pointerlockchange')); };
      lock(true); r.begin(); lock(false);
      assert.deepEqual([r.delivery.active, r.delivery.lastCancel, paused], [null, 'quit', 0]);
      lock(true); lock(false);
      assert.equal(paused, 1, 'without an order the pause menu opens');
      lock(true); r.begin(); p.state.focus = false; lock(false);
      assert.deepEqual([paused, r.delivery.active !== null], [2, true]);
      p.state.focus = p.state.layer = true; lock(true); lock(false);
      assert.deepEqual([paused, r.delivery.active !== null], [3, true], 'a drawer frees the mouse');
    } finally { r.module.dispose(); p.restore(); w.restore(); }
  });
});

test('29. ticket: menu, destination, metres, time and bag, then the receipt for 3.2 s, and nothing is left behind', async () => {
  await withRig({ headless: false }, async (r) => {
    const w = fakeWindow(), p = fakePage();
    try {
      await r.module.init();
      r.run(0.1);
      const mine = (cls: string): FakeElement => p.host.all(cls)[0]!;
      r.draw();
      assert.equal(p.host.all('ade-root').length, 0, 'nothing before the first order');
      const order = r.begin(), { drop } = r.delivery.active!;
      r.draw();
      assert.equal(mine('ade-small').textContent, order.menu + ' · ' + order.customer);
      assert.equal(mine('ade-main').textContent, drop.label);
      assert.equal(mine('ade-side').textContent, Math.round(gap(chamsari.at, drop.at)) + 'm');
      assert.match(mine('ade-figure').textContent, /^1:3\d$/);
      assert.deepEqual([mine('ade-pack').textContent, mine('ade-key').textContent, mine('ade-bar').hidden, mine('ade-key').hidden], ['포장 100%', 'Esc 취소', false, false]);
      const box = new FakeElement('div'); box.box = { left: 500, top: 10, right: 760, bottom: 50 };
      p.state.neighbours = [box]; mine('ade-card').box = { left: 0, top: 0, right: 400, bottom: 56 };
      r.draw(1);
      assert.deepEqual([mine('ade-card').style.left, mine('ade-card').style.top], ['768px', '6px'], 'it steps aside');
      p.state.photo = true; r.draw(); assert.equal(mine('ade-root').hidden, true, 'not in a photo'); p.state.photo = false;
      r.s.hud.screen = 'map'; r.draw(); assert.equal(mine('ade-root').hidden, true); r.s.hud.screen = 'playing';
      r.finish(); r.draw();
      const { base, tip, paid } = r.delivery.receipt!;
      assert.deepEqual([mine('ade-root').hidden, mine('ade-card').dataset.tone, mine('ade-figure').textContent], [false, 'done', won(paid)]);
      assert.equal(mine('ade-main').textContent, '배달료 ' + won(base) + ' + 속도 팁 ' + won(tip));
      assert.deepEqual([mine('ade-bar').hidden, mine('ade-key').hidden, mine('ade-card').dataset.fade], [true, true, 'false']);
      r.run(2.95); r.draw(); assert.equal(mine('ade-card').dataset.fade, 'true');
      r.run(0.4); r.draw(); assert.equal(mine('ade-root').hidden, true);
      r.module.dispose();
      assert.deepEqual([p.host.children.length, p.head.children.length], [0, 0], 'ticket and style are gone');
    } finally { r.module.dispose(); p.restore(); w.restore(); }
  });
});

test('30. ticket: the words for a late, a broken and a combo delivery, and a warning near the end', () => {
  const order = orderOf('beophu_gukbap'), drop = dropOf(order.dropId), base = { order, drop, base: 0, tip: 0, combo: 0, paid: 0, streak: 0, best: 2 };
  assert.deepEqual([receiptTicket({ ...base, failure: 'late' }).main, receiptTicket({ ...base, failure: 'broken' }).main], ['제한 시간이 지났습니다', '포장이 터져 돌려보냈습니다']);
  const good = receiptTicket({ ...base, failure: null, base: 5500, tip: 1200, combo: 2000, paid: 8700, streak: 3, best: 4 });
  assert.deepEqual([good.main, good.figure, good.pack], ['배달료 ₩5,500 + 속도 팁 ₩1,200 + 콤보 ₩2,000', '₩8,700', '3연속 성공 · 최고 4연속']);
  const run = runTicket({ order, hub: beophu, drop, t: 0, leftS: 14.2, condition: 31.6 }, 87.4);
  assert.deepEqual([run.figure, run.side, run.pack, run.late, run.worn, run.escape], ['0:15', '87m', '포장 32%', true, true, true]);
});

test('31. place: the ticket stays at the top and touches no neighbour at any window size', () => {
  for (const [w, h] of [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [900, 700], [420, 800]] as const) {
    const width = Math.min(380, w - 24), height = 54, ledger = { left: w - 352, top: 22, right: w - 22, bottom: 56 }, gauge = { left: w / 2 - 142, top: 22, right: w / 2 + 142, bottom: 56 }, todo = { left: 22, top: 22, right: 367, bottom: 80 }, chip = { left: w - 520, top: 22, right: w - 414, bottom: 70 };
    assert.deepEqual(placeTicket(width, height, w, h, []), { left: Math.round((w - width) / 2), top: TICKET_TOP_PX });
    const radio = { left: w / 2 - 190, top: 64, right: w / 2 + 190, bottom: 151 };
    assert.deepEqual(placeTicket(width, height, w, h, [radio]), { left: Math.round((w - width) / 2), top: TICKET_TOP_PX }, 'the radio card fits below');
    for (const boxes of [[ledger], [ledger, chip], [ledger, gauge], [ledger, gauge, todo, chip]]) {
      const { left, top } = placeTicket(width, height, w, h, boxes), card = { left, top, right: left + width, bottom: top + height };
      assert.ok(left >= 8 && card.right <= w - 8 && top >= TICKET_TOP_PX, [w, h].join('x'));
      for (const b of boxes) assert.ok(card.right + TICKET_GAP_PX <= b.left + 1 || card.left >= b.right + TICKET_GAP_PX - 1 || card.top >= b.bottom || card.bottom <= b.top, [w, h].join('x') + ' touches ' + JSON.stringify(b));
    }
  }
  const rules = DELIVERY_CSS.replace(/@media \([^)]*\) \{/g, ''), selectors = [...rules.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const q of selectors) { assert.ok(q.startsWith(':where(.ade-root)'), q); for (const c of q.matchAll(/\.([a-z][\w-]*)/g)) assert.ok(c[1]!.startsWith('ade-'), q); }
  assert.doesNotMatch(DELIVERY_CSS, /!important|url\(|@import/);
  assert.match(DELIVERY_CSS, /pointer-events: none/);
});

test('32. window.__anamDelivery: shows the state, takes no changes and leaves with the module', async () => {
  const w = fakeWindow();
  try {
    await withRig({ progress: { [DONE_KEY]: 6, [BEST_STREAK_KEY]: 4, [EARNED_KEY]: 31000 } }, (r) => {
      const api = w.win.__anamDelivery!;
      assert.deepEqual(Object.keys(api).sort(), ['active', 'bestStreak', 'doneCount', 'drops', 'earned', 'hubs']);
      assert.deepEqual([api.active, api.doneCount, api.bestStreak, api.earned, api.hubs.length, api.drops.length], [null, 6, 4, 31000, 3, 8]);
      const order = r.begin();
      assert.deepEqual([api.active!.order, api.active!.hub, api.active!.drop, api.active!.condition], [order.id, order.hubId, order.dropId, 100]);
      for (const f of [() => { (api as { doneCount: number }).doneCount = 9; }, () => { (api.active as { leftS: number }).leftS = 999; }, () => { (api.hubs as unknown[]).push(1); }, () => { (api.drops[0] as { x: number }).x = 0; }]) assert.throws(f, TypeError);
      r.module.dispose();
      assert.equal('__anamDelivery' in w.win, false);
    });
  } finally { w.restore(); }
});

// ---- scene, sound, end, wiring

test('33. rings: a group at the origin with at most two draw calls, no light, no shadow, no collider, and pickup places only within 45 m', async () => {
  await withRig({}, (r) => {
    const { rings } = r.live, { root: group, marks, wall } = rings, at = new Matrix4(), p = new Vector3();
    assert.deepEqual([group.name, group.parent, group.position.toArray(), group.children.length, MAX_DRAW_CALLS], ['anam_delivery_express', r.s.scene, [0, 0, 0], 2, 2]);
    assert.equal(group.name, MODULE_NAME);
    group.traverse((o) => { assert.ok(!(o as { isLight?: boolean }).isLight && !o.castShadow && !o.receiveShadow); });
    for (const m of [marks, wall]) { const q = m.material as MeshBasicMaterial; assert.ok(m instanceof InstancedMesh && !Array.isArray(q) && (!q.transparent || q.side !== DoubleSide || q.forceSinglePass)); assert.ok(m.geometry.getAttribute('position').count < 6000); }
    assert.ok(!r.colliders.some((q) => q.includes('delivery')));
    assert.deepEqual([rings.shown, rings.drawCalls], [[], 0], 'nothing at the main gate');
    for (const hub of PICKUP_HUBS) {
      r.at(hub);
      assert.deepEqual([rings.shown, rings.drawCalls], [[hub.id], 1]);
      marks.getMatrixAt(0, at); p.setFromMatrixPosition(at);
      assert.ok(gap([p.x, p.z], hub.at) < 1e-3 && Math.abs(p.y - world.ground(...hub.at)!.y - 0.17) < 1e-3);
    }
    assert.equal(HUB_SHOW_M, 45);
    rings.show({ waiting: true, drop: null, x: chamsari.at[0] + 44.9, z: chamsari.at[1] }); assert.equal(rings.drawCalls, 1);
    rings.show({ waiting: true, drop: null, x: chamsari.at[0] + 45.1, z: chamsari.at[1] }); assert.equal(rings.drawCalls, 0);
    r.begin();
    const { drop } = r.delivery.active!;
    assert.deepEqual([rings.shown, rings.drawCalls, marks.count, wall.count], [[drop.id], 2, 1, 1]);
    for (const dt of [1 / 60, NaN, -1, 1e9]) r.draw(dt);
    for (const m of [marks, wall]) assert.ok([...m.instanceMatrix.array].every(Number.isFinite));
    wall.getMatrixAt(0, at); p.setFromMatrixPosition(at);
    assert.ok(gap([p.x, p.z], drop.at) < 1e-3);
    const colours = new Set(Array.from({ length: marks.geometry.getAttribute('color').count }, (_, i) => new Color().fromBufferAttribute(marks.geometry.getAttribute('color') as never, i).getHexString()));
    assert.ok(colours.has('8b0029') && colours.has('d8a53a'), 'crimson and gold');
  });
});

/** Checks every number that reaches an AudioParam. */
function fakeAudio() {
  const log: { op: string; v: number; t: number }[] = [], bad: string[] = [], state = { sources: 0, closed: 0 };
  const param = (): AudioParam => { const f = (op: string) => (v: number, t: number): void => { log.push({ op, v, t }); if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) bad.push([op, v, t].join(' ')); }; return { setValueAtTime: f('set'), linearRampToValueAtTime: f('lin'), exponentialRampToValueAtTime: f('exp') } as unknown as AudioParam; };
  const node = () => ({ frequency: param(), gain: param(), type: '', connect() {}, disconnect() {}, start(t: number) { state.sources++; if (!Number.isFinite(t)) bad.push('start ' + t); }, stop(t: number) { if (!Number.isFinite(t)) bad.push('stop ' + t); } });
  const raw = { currentTime: 1.5, sampleRate: 48000, state: 'running', destination: {}, resume: async () => {}, close: async () => { state.closed++; }, createOscillator: node, createGain: node };
  return { context: raw as unknown as SynthAudioContext, raw, log, bad, state };
}

test('34. sound: no AudioParam gets NaN or Infinity, the settings rule the volume, and without Web Audio it is silent', async () => {
  const all = (q: DeliverySynth): void => { q.accepted(); q.failed(); q.knocked(); q.hurry(); for (const n of [1, 2, 9, NaN, Infinity, -4]) q.settled(n); };
  for (const currentTime of [1.5, NaN, Infinity, -5]) for (const volume of [1, 0.3, NaN, Infinity, -1]) {
    const a = fakeAudio(); Object.assign(a.raw, { currentTime });
    const q = new DeliverySynth({ context: a.context, volume: () => volume });
    all(q);
    assert.deepEqual(a.bad, []);
    if (volume > 0 && Number.isFinite(volume)) assert.ok(a.state.sources > 20); else assert.equal(a.state.sources, 0);
    q.dispose(); q.dispose();
    const n = a.log.length; all(q);
    assert.deepEqual([a.log.length, a.state.closed], [n, 0], 'an injected context belongs to its owner');
  }
  assert.doesNotThrow(() => { const q = new DeliverySynth(); all(q); q.dispose(); });
  assert.doesNotThrow(() => { all(new DeliverySynth({ context: null })); });
  const { effects } = settings.now, audio = fakeAudio(), top = (): number => Math.max(...audio.log.splice(0).filter((q) => q.op === 'lin').map((q) => q.v));
  await withRig({ audio: audio.context }, (r) => {
    try {
      r.begin();
      const loud = top();
      r.delivery.cancel('quit');
      settings.set('effects', effects / 2);
      r.begin();
      assert.ok(Math.abs(top() / loud - 0.25) < 1e-6);
      r.finish();
      assert.ok(audio.log.length > 0 && audio.bad.length === 0);
    } finally { settings.set('effects', effects); }
  });
  for (const f of readdirSync(root + 'src/gameplay/anam_delivery_express')) assert.doesNotMatch(readFileSync(root + 'src/gameplay/anam_delivery_express/' + f, 'utf8'), /\.(?:mp3|ogg|wav|m4a)\b/, f);
});

test('35. end: dispose twice frees everything, the keys and the offers are as before, and the module can start again', async () => {
  const w = fakeWindow();
  try {
    await withRig({}, async (r) => {
      const { rings } = r.live;
      let freed = 0;
      for (const m of [rings.marks, rings.wall]) { m.geometry.addEventListener('dispose', () => { freed++; }); (m.material as MeshBasicMaterial).addEventListener('dispose', () => { freed++; }); }
      r.begin();
      r.module.dispose();
      r.module.dispose();
      assert.deepEqual([freed, rings.root.parent, rings.drawCalls, anamDeliveryOf(r.s)], [4, null, 0, null]);
      assert.equal(r.s.input.pressed, r.pressed, 'the input port is as it was');
      assert.ok(!r.game.sandbox.offers().actions.some((a) => a.id.startsWith('delivery:')));
      assert.equal(w.press('Escape').defaultPrevented, false);
      r.at(chamsari);
      assert.doesNotMatch(r.prompt() ?? '', /^배달/);
      for (let k = 0; k < 3; k++) { await r.module.init(); r.run(0.1); }
      assert.match(r.prompt() ?? '', /^배달 픽업/);
      assert.equal(r.s.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
    });
  } finally { w.restore(); }
});

test('36. reset: a running delivery goes without a message, and the counters come from the save', async () => {
  await withRig({}, (r) => {
    r.begin(); r.finish(); r.begin(anam);
    r.module.reset!(1);
    assert.deepEqual([r.delivery.active, r.delivery.receipt, r.delivery.lastCancel, r.live.rings.drawCalls], [null, null, 'reset', 0]);
    r.run(0.1);
    assert.deepEqual([r.delivery.doneCount, r.delivery.streak], [1, 0]);
    assert.ok(!r.toasts().includes('배달 취소'));
  });
});

test('37. wiring: the patch adds one import and one entry between campusQuiz and city', () => {
  const patch = readFileSync(root + 'patches/w19_anam_delivery_express_wiring.patch', 'utf8'), modules = readFileSync(root + 'src/app/modules.ts', 'utf8');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1));
  const added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as anamDeliveryExpress } from '../gameplay/anam_delivery_express/module.ts';");
  assert.equal(added[1], removed[0]!.replace(' campusQuiz, city, ', ' campusQuiz, anamDeliveryExpress, city, '));
  // The line that tests/gameplay/campus_quiz.test.ts looks for still reads as it expects.
  assert.match(added[1]!, /^export const MODULES.*campusJobs, (?:\w+, )*campusQuiz, /);
  if (modules.includes(added[0]!)) assert.match(modules, /^export const MODULES.*campusQuiz, anamDeliveryExpress, /m);
  else assert.ok(modules.includes(removed[0]!), 'the patch no longer fits src/app/modules.ts');
});
