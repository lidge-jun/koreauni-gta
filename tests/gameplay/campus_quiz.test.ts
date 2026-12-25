/**
 * GameModule 'campus_quiz' on the real map with the real physics and the real Game: the questions, where the four places are, a round from
 * the first key to the saved reward, what ends it, the card and the keys, the marker's budget and the wiring patch.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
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
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import { campusJobsOf, JOB_SPOTS } from '../../src/gameplay/campus_jobs/index.ts';
import {
  ALL_SOLVED,
  CAMPUS_QUIZ_CSS,
  campusQuizOf,
  CATEGORY_LABELS,
  countSolved,
  createCampusQuiz,
  CULL_DISTANCE_M,
  drawRound,
  isRight,
  LEASH_M,
  MARKER_RADIUS_M,
  MILESTONES,
  MIN_SPOT_CLEARANCE_M,
  MODULE_NAME,
  PROMPT_TEXT,
  QUESTION_COUNT,
  QUESTIONS,
  QUIZ_RADIUS_M,
  QUIZ_SPOTS,
  readMask,
  REWARD10_KEY,
  REWARD20_KEY,
  REWARD30_KEY,
  ROUND_SIZE,
  SOLVED_KEY,
} from '../../src/gameplay/campus_quiz/index.ts';
import type { CampusQuizAPI, QuizSpot } from '../../src/gameplay/campus_quiz/index.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { campusShuttleOf, createCampusShuttleTravel } from '../../src/gameplay/campus_shuttle_travel/module.ts';
import { campusSportsOf, createCampusSports } from '../../src/gameplay/campus_sports/module.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import { TOTAL_CREDITS } from '../../src/gameplay/economy.ts';
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { createLandmark as anamInterior } from '../../src/places/anam_interiors/place.ts';
import { SITES as ANAM_SITES } from '../../src/places/anam_interiors/sites.ts';
import { site as inchonHall } from '../../src/places/biz_inchon/generated/inchon_hall.ts';
import { createHouse, HOUSES } from '../../src/places/beophu_district/houses.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { distanceTo } from '../../src/places/campus/landmark.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { CHEER_SPOT, GARLAND_SPANS } from '../../src/places/campus_festival/sites.ts';
import { FLORA_SITES } from '../../src/places/campus_flora/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { EXTENTS, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { createLandmark as hospital } from '../../src/places/hospital_district/landmark.ts';
import { WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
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
/** Missions that start by themselves would end a round in the middle of a test. */
const quiet = Object.fromEntries(content.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done' as const, step: 0, best: 1 }]));
const city = loadIndex(world), index = new WorldClearanceIndex(world);

type At = readonly [number, number];
const gap = (a: At, b: At): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const spotOf = (id: string): QuizSpot => QUIZ_SPOTS.find((q) => q.id === id)!;
const first = QUIZ_SPOTS[0]!;
/** The middle and eight points of the rim. */
const footprint = (q: QuizSpot, r = MARKER_RADIUS_M): At[] => [q.at, ...Array.from({ length: 8 }, (_, i): At => [q.at[0] + Math.cos((i * Math.PI) / 4) * r, q.at[1] + Math.sin((i * Math.PI) / 4) * r])];
const bits = (n: number): number => 2 ** n - 1;

// ---- questions

test('1. catalog: thirty different questions, seven or eight of each category, in the order of their bits', () => {
  assert.equal(QUESTION_COUNT, 30);
  assert.equal(ALL_SOLVED, 1073741823);
  assert.deepEqual(QUESTIONS.map((q) => q.index), Array.from({ length: 30 }, (_, i) => i));
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, 30);
  assert.equal(new Set(QUESTIONS.map((q) => q.text)).size, 30);
  assert.deepEqual(Object.values(CATEGORY_LABELS), ['역사', '캠퍼스', '안암', '고대문화']);
  for (const c of Object.keys(CATEGORY_LABELS)) assert.equal(QUESTIONS.slice(0, 20).filter((q) => q.category === c).length, 5, c);
  assert.deepEqual(Object.keys(CATEGORY_LABELS).map((c) => QUESTIONS.filter((q) => q.category === c).length), [8, 8, 7, 7]);
});

test('2. catalog: four different choices, one answer among them, a question and a note of one line', () => {
  for (const q of QUESTIONS) {
    assert.equal(q.choices.length, 4, q.id);
    assert.equal(new Set(q.choices).size, 4, q.id);
    assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer <= 3, q.id);
    assert.ok(q.choices.every((c) => c.trim() === c && c.length > 0 && c.length <= 20), q.id);
    assert.match(q.text, /\?$/, q.id);
    assert.ok(q.note.length >= 15 && q.note.length <= 70 && !q.note.includes('\n') && q.note.endsWith('.'), q.id);
  }
});

test('3. catalog: the answers are the documented facts', () => {
  const facts: Record<string, string> = {
    founded: '1905년', founder: '이용익', inchon: '김성수', university: '1946년', april18: '4·19혁명',
    main_hall: '제285호', aegineung: '원빈 홍씨', hana_square: '자연계 캠퍼스', central_plaza: '중앙광장', squirrel_path: '다람쥐길',
    anam_line: '6호선', next_station: '고려대역', chamsari: '고려대로24길', district: '성북구', station_name: '고대병원앞',
    ipselenti: '입실렌티', tiger: '호랑이', crimson: '크림슨', motto: '자유·정의·진리', rivalry: '배구',
    old_library: '중앙도서관 구관', son_byeonghui: '손병희', medical_school: '1971년',
    honcheonui: '혼천의 및 혼천시계', centennial: '백주년기념삼성관', pi_ville: '파이빌99',
    ku_station_name: '종암', gaeunsa: '영도사', school_song: '조지훈', seoktap: '석탑대동제',
  };
  assert.deepEqual(Object.fromEntries(QUESTIONS.map((q) => [q.id, q.choices[q.answer]])), facts);
});

test('4. catalog: facts that the map knows agree with it', () => {
  const names = new Set(file.roads.map((r) => (r as { name?: string | null }).name));
  for (const name of QUESTIONS.find((q) => q.id === 'chamsari')!.choices) assert.ok(names.has(name), name + ' is a real street');
  assert.ok(names.has('다람쥐길'));
  assert.match(readFileSync(root + 'src/ui/format.ts', 'utf8'), /고려대로24길: '참살이길'/);
  assert.match(ANAM_SITES.find((q) => q.id === 'anam_station')!.label, /6호선 안암역\(고대병원앞\)/);
  assert.ok(HANA_SITES.some((q) => q.label.includes('하나스퀘어')));
});

test('5. mask: damaged values count as nothing solved', () => {
  for (const v of [undefined, null, '7', Number.NaN, Infinity, -1, 1.5, ALL_SOLVED + 1]) assert.equal(readMask(v), 0, String(v));
  for (const v of [0, 1, 524288, ALL_SOLVED]) assert.equal(readMask(v), v);
  assert.deepEqual([countSolved(0), countSolved(0b1011), countSolved(ALL_SOLVED)], [0, 3, 30]);
});

test('6. rounds: three different questions, those that are not solved yet first', () => {
  const rng = createRandom(9).stream('rounds');
  for (let k = 0; k < 200; k++) {
    const mask = Math.floor(rng() * (ALL_SOLVED + 1)), round = drawRound(mask, rng), left = 30 - countSolved(mask);
    assert.equal(new Set(round.map((q) => q.id)).size, ROUND_SIZE);
    const open = round.map((q) => (mask & (1 << q.index)) === 0);
    assert.equal(open.filter(Boolean).length, Math.min(ROUND_SIZE, left));
    assert.deepEqual(open, [...open].sort((a, b) => Number(b) - Number(a)), 'open questions come first');
  }
  assert.equal(drawRound(ALL_SOLVED, rng).length, ROUND_SIZE, 'after all thirty the quiz goes on');
  const seen = new Set(Array.from({ length: 200 }, () => drawRound(0, rng)).flat().map((q) => q.id));
  assert.equal(seen.size, 30, 'every question comes up');
});

// ---- places

test('7. places: four at the main gate, 본관, 인촌기념관 and 하나스퀘어, each near its landmark', () => {
  assert.deepEqual(QUIZ_SPOTS.map((q) => q.id), ['main_gate', 'main_hall', 'inchon_hall', 'hana_square']);
  const near = { main_gate: [[0, 0], 40], main_hall: [[-146, -130], 30], inchon_hall: [[-278, -149], 30], hana_square: [[-675, 344], 25] } as const;
  for (const q of QUIZ_SPOTS) assert.ok(gap(q.at, near[q.id as keyof typeof near][0]) <= near[q.id as keyof typeof near][1], q.id);
  QUIZ_SPOTS.forEach((a, i) => { for (const b of QUIZ_SPOTS.slice(i + 1)) assert.ok(gap(a.at, b.at) > 50); });
});

test('8. world.json: level open ground off buildings, roadways, terrain openings, stairs, water and doorways', () => {
  for (const q of QUIZ_SPOTS) {
    const y = world.ground(...q.at)!.y;
    for (const [x, z] of footprint(q)) {
      const g = world.ground(x, z);
      assert.ok(g && g.normal.y > 0.985 && Math.abs(g.y - y) < 0.12, q.id + ' slopes');
      assert.ok(!['water', 'stairs', 'indoor', 'ice'].includes(g.surface), q.id + ' on ' + g.surface);
      assert.equal(world.buildingAt(x, z), null, q.id);
      assert.ok(index.buildingDistance(x, z, 14) >= 2, q.id + ' is at a wall');
      assert.ok(index.roadEdgeDistance(x, z) >= 2.5, q.id + ' is ' + index.roadEdgeDistance(x, z).toFixed(2) + ' m from a road');
      assert.equal(index.inHole(x, z, 1.5), false, q.id);
      assert.ok(!onSteps(city, x, z, 1) && !city.open(x, z), q.id + ' is on stairs');
      assert.equal(beforeDoor(city, x, z, 0.5), false, q.id + ' is before a door');
    }
    // The terraces and stairs of a landmark reach more than 4 m farther than its outline, and the map does not know them.
    for (const site of [inchonHall, mainHall]) assert.ok(distanceTo(site, ...q.at) > 8, q.id + ' is on the model of ' + site.id);
    for (const d of [1, 2, 3]) for (const [x, z] of footprint(q, d)) assert.ok(!['water', 'stairs'].includes(world.ground(x, z)?.surface ?? 'water'), q.id + ' is less than 3 m from water or stairs');
  }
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
  walk('dynamic_events', 'events', readJson('events/world_events'));
  for (const d of ['side', 'story']) for (const f of readdirSync(root + 'public/content/' + d)) if (f !== 'index.json') walk('missions', d + '/' + f, readJson(d + '/' + f.replace('.json', '')));
  for (const p of allInteractionPoints()) put('world_interactions', p.id, p.at);
  for (const p of JOB_SPOTS) put('campus_jobs', p.id, p.at);
  for (const p of STOPS) put('campus_shuttle_travel', p.id, p.at);
  for (const p of SPORT_SPOTS) put('campus_sports', p.kind, p.at);
  for (const p of BOARD_SITES) put('campus_boards', p.id, [p.x, p.z]);
  put('campus_festival', 'cheer', CHEER_SPOT);
  for (const p of STALL_SITES) put('anam_food_stalls', p.id, [p.x, p.z]);
  for (const p of allCampusMonumentSites()) put('campus_monuments', p.id, [p.x, p.z]);
  for (const [x, z, yaw] of BOARDS) put('maps', 'map board', [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1]);
  for (const p of allHabitatSpots()) put('animals', p.id, p.at);
  for (const d of DOG_SPECS) for (const at of [d.home, ...d.patrol]) put('animals', d.id, at);
  put('animals', 'beojji', [BEOJJI_HOME.x, BEOJJI_HOME.z]);
  return found;
}
function assertApart(others: readonly Named[]): void {
  for (const q of QUIZ_SPOTS) for (const e of others) { const d = gap(q.at, e.at); assert.ok(Number.isFinite(d) && d >= MIN_SPOT_CLEARANCE_M, q.id + ' is ' + d.toFixed(2) + ' m from ' + e.label); }
}

test('9. E spots: at least 3.5 m from every one outdoors', () => {
  assert.equal(MIN_SPOT_CLEARANCE_M, 3.5);
  const groups = outdoorSpots();
  assert.deepEqual(Object.keys(groups).sort(), ['activities', 'anam_food_stalls', 'animals', 'campus_boards', 'campus_festival', 'campus_jobs', 'campus_monuments', 'campus_shuttle_travel', 'campus_sports', 'dynamic_events', 'ku_activities', 'map', 'maps', 'missions', 'world_interactions']);
  assert.ok(Object.values(groups).flat().length > 1000);
  assertApart(Object.values(groups).flat());
});

test('10. E spots: at least 3.5 m from every one indoors, in the frames of the real buildings', async () => {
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
  // Doors of the finished buildings, on both sides.
  for (const p of places) for (const a of p.anchors) if (a.kind === 'door') for (const q of QUIZ_SPOTS) assert.ok(gap(q.at, [a.position.x, a.position.z]) > 2.5, q.id + ' is at the door ' + a.id);
  npc.dispose();
  assert.deepEqual(errors, []);
});

test('11. surroundings: clear of trees, lamps, benches, terraces, plants, masts and statues, and a path leads there from the main gate', () => {
  for (const q of QUIZ_SPOTS) {
    const cx = Math.floor(q.at[0] / 128), cz = Math.floor(q.at[1] / 128);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      const key = cx + i + '_' + (cz + k), { trees, props } = cityThings(city, key);
      for (const t of [...trees, ...props, ...furnitureOf(city, key)]) assert.ok(gap(q.at, [t.x, t.z]) >= 1.8, q.id + ' touches something at ' + t.x.toFixed(1) + ', ' + t.z.toFixed(1));
    }
    for (const t of STANDS) assert.ok(gap(q.at, [t.x, t.z]) > 3, q.id + ' touches ' + t.id);
    for (const t of FLORA_SITES) assert.ok(gap(q.at, [t.x, t.z]) > Math.hypot(t.halfW, t.halfD) + MARKER_RADIUS_M, q.id + ' touches ' + t.id);
    for (const t of TERRACE_SITES) assert.ok(gap(q.at, [t.x, t.z]) > Math.hypot(EXTENTS[t.kind].halfW, EXTENTS[t.kind].halfD) + MARKER_RADIUS_M, q.id + ' touches ' + t.id);
    for (const t of GARLAND_SPANS) for (const p of [t.a, t.b]) assert.ok(gap(q.at, p) > 2, q.id + ' touches a mast of ' + t.id);
    const end = world.route({ x: 0, y: 0, z: 0 }, { x: q.at[0], y: 0, z: q.at[1] }, 'walk')?.at(-1);
    assert.ok(end && gap([end.x, end.z], q.at) <= 1.5, 'no way to ' + q.id);
  }
});

// ---- a running game

interface RigOptions { progress?: Record<string, number>; storage?: Map<string, string>; headless?: boolean; credits?: number; seed?: number }

async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], paid: { delta: number; reason: string }[] = [], credited: { delta: number; reason: string }[] = [], colliders: string[] = [];
  const random = createRandom(o.seed ?? 4242), input = createInput(), entities = createEntityStore(), environment = createEnvironment();
  const fail = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.message : String(e))); };
  const events = createEventBus(fail);
  const none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not here'); } }) as T;
  const save = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  const s = {
    world, physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events, input: input.port,
    assets: none('assets'), places: null, quality: createQuality('low'), save, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  events.on('credits.changed', (e) => { credited.push({ delta: e.delta, reason: e.reason }); });
  if (save.read().status === 'empty') {
    save.write({
      version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 780,
      player: { position: { x: 0, y: world.ground(0, 0)!.y, z: 0 }, yaw: 0, health: 100, money: 1000, credits: o.credits ?? 0, warningPoints: 0 },
      missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet }, collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
    });
  }
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s);
  const quizModule = createCampusQuiz(s, { headless: o.headless ?? true });
  // The order of src/app/modules.ts.
  const modules: GameModule[] = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))),
    createCampusSports(s, { headless: true, audioContext: null }), createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }), createCampusShuttleTravel(s, { headless: true, audioContext: null }), quizModule, player.module, cam.module,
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
  const game = campusQuizOf(s)!.quiz.game!;
  assert.ok(game, 'the module has found the running game');
  // The street events come and go by chance and have tests of their own.
  directorOf(s)!.closed = () => 'season';

  const quiz = () => campusQuizOf(s)!.quiz;
  const run = (seconds: number): void => { loop.runTicks(Math.round(seconds * 60)); };
  const go = (x: number, z: number): void => {
    const p = { x, y: world.ground(x, z)!.y + 0.02, z };
    s.physics.character(entities.playerId)!.teleport(p, 0);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
    loop.runTicks(4);
  };
  const tap = (a: Parameters<typeof input.port.inject>[0]): void => { input.port.inject(a, 1, 1); loop.runTicks(3); };
  const begin = (spot: QuizSpot = first): void => { go(spot.at[0], spot.at[1]); tap('interact'); assert.ok(quiz().round, 'E starts a round'); };
  /** The key of the right answer. */
  const right = (): number => { const r = quiz().round!, q = r.items[r.index]!; return q.order.indexOf(q.question.answer) + 1; };
  const wrong = (): number => (right() % 4) + 1;
  /** One whole round. The listed questions are answered wrongly. */
  const play = (misses: readonly number[] = [], spot: QuizSpot = first): void => {
    if (!quiz().round) begin(spot);
    for (let i = 0; i < ROUND_SIZE; i++) { assert.equal(quiz().choose(misses.includes(i) ? wrong() : right()), true); quiz().next(); }
    quiz().next();
    loop.runTicks(3);
    assert.equal(quiz().round, null);
  };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  const earned = (reason: string): number[] => paid.filter((p) => p.reason === 'quiz:' + reason).map((p) => p.delta);
  /** Rules see a mission without its script running. */
  const pretend = (id: string | null): void => { Object.defineProperty(game.missions, 'running', { get: () => id, configurable: true }); };
  return {
    s, game, loop, storage, errors, paid, credited, colliders, quizModule, run, go, tap, begin, right, wrong, play, stored, earned, pretend,
    get quiz() { return quiz(); },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    progress: (): Record<string, number> => game.g.progress,
    toasts: (): string[] => s.hud.toasts.map((t) => t.title),
    draw: (): void => { quizModule.frame!.ui!({ frameDt: 1 / 60, alpha: 1, tick: 0 }); },
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> {
  const r = await setup(o);
  try { await f(r); } finally { r.end(); }
}

test('12. prompt: E is offered at all four places on foot, within 2.5 m and no farther', async () => {
  await withRig({}, (r) => {
    assert.equal(QUIZ_RADIUS_M, 2.5);
    for (const q of QUIZ_SPOTS) {
      r.go(...q.at);
      assert.deepEqual(r.s.hud.prompt, { key: 'E', text: PROMPT_TEXT }, q.id);
      assert.ok(r.s.hud.markers.some((m) => m.id === 'quiz:' + q.id), q.id);
      const at = (d: number): At => [q.at[0] + d, q.at[1]];
      r.go(...at(2.4));
      assert.equal(r.prompt(), PROMPT_TEXT, q.id + ' at 2.4 m');
      r.go(...at(2.7));
      assert.notEqual(r.prompt(), PROMPT_TEXT, q.id + ' at 2.7 m');
    }
    assert.equal(PROMPT_TEXT, '고대 상식 퀴즈 도전');
  });
});

test('13. round: E starts three questions, and the press that starts it answers nothing', async () => {
  await withRig({}, (r) => {
    r.begin();
    const round = r.quiz.round!;
    assert.deepEqual([round.items.length, round.index, round.phase, round.spot.id], [3, 0, 'ask', 'main_gate']);
    for (const { order } of round.items) assert.deepEqual([...order].sort(), [0, 1, 2, 3]);
    assert.equal(r.prompt(), null, 'the card asks, so the prompt stays empty');
    r.tap('interact');
    assert.equal(r.quiz.round!.phase, 'ask', 'E does nothing while a question is open');
    assert.equal(r.s.hud.screen, 'playing', 'the game goes on');
    r.quiz.choose(r.right());
    r.run(0.05);
    assert.equal(r.prompt(), '다음 문항');
    r.tap('interact');
    assert.deepEqual([r.quiz.round!.index, r.quiz.round!.phase], [1, 'ask']);
  });
});

test('14. reward: every right answer pays 500 won and sets its bit in the save at once', async () => {
  await withRig({}, (r) => {
    r.begin();
    const { question } = r.quiz.round!.items[0]!;
    assert.equal(r.quiz.choose(r.right()), true);
    assert.ok(isRight(r.quiz.round!));
    r.run(0.05);
    assert.deepEqual(r.earned('right'), [500]);
    assert.equal(r.stored().progress[SOLVED_KEY], 1 << question.index);
    assert.equal(r.stored().player.money, 1500);
    assert.equal(r.quiz.choose(r.right()), false, 'one answer for each question');
    r.quiz.close();
    assert.equal(r.quiz.solvedCount, 1, 'closing the card loses nothing');
  });
});

test('15. reward: a wrong answer pays nothing, sets nothing and shows the right one', async () => {
  await withRig({}, (r) => {
    r.begin();
    assert.equal(r.quiz.choose(r.wrong()), true);
    r.run(0.05);
    assert.equal(isRight(r.quiz.round!), false);
    assert.equal(r.quiz.round!.phase, 'answer');
    assert.deepEqual([r.paid.length, r.quiz.mask, r.progress()[SOLVED_KEY]], [0, 0, undefined]);
    for (const n of [0, 5, 1.5, Number.NaN]) { r.quiz.next(); assert.equal(r.quiz.choose(n), false); }
  });
});

test('16. reward: three right answers add 1,000 won and one credit, two do not', async () => {
  await withRig({ progress: { [REWARD10_KEY]: 1 } }, (r) => {
    r.play([1]);
    assert.deepEqual([r.earned('right'), r.earned('perfect'), r.credited], [[500, 500], [], []]);
    r.play();
    assert.deepEqual([r.earned('right').length, r.earned('perfect'), r.credited], [5, [1000], [{ delta: 1, reason: 'quiz:perfect' }]]);
    assert.deepEqual([r.stored().player.credits, r.stored().player.money], [1, 1000 + 5 * 500 + 1000]);
  });
});

test('17. reward: credits never pass 130', async () => {
  assert.equal(TOTAL_CREDITS, 130);
  await withRig({ credits: 129 }, (r) => {
    r.play();
    assert.equal(r.game.g.credits, 130);
    r.play();
    assert.equal(r.game.g.credits, 130);
    assert.deepEqual([r.credited.length, r.earned('perfect')], [1, [1000, 1000]]);
  });
});

test('18. rounds in the game: solved questions stay away until all thirty are done', async () => {
  // One question is solved beforehand, so that the last two open ones share their round with a solved one.
  await withRig({ seed: 77, progress: { [SOLVED_KEY]: 1 } }, (r) => {
    const asked: number[] = [];
    for (let k = 0; k < 9; k++) { r.begin(); asked.push(...r.quiz.round!.items.map((q) => q.question.index)); r.play(); }
    assert.equal(new Set(asked).size, 27);
    assert.ok(!asked.includes(0));
    r.begin();
    assert.deepEqual(r.quiz.round!.items.slice(0, 2).map((q) => q.question.index).sort((a, b) => a - b), Array.from({ length: 30 }, (_, i) => i).filter((i) => i !== 0 && !asked.includes(i)));
    r.play();
    assert.equal(r.quiz.mask, ALL_SOLVED);
    r.play();
    assert.equal(r.quiz.mask, ALL_SOLVED);
  });
});

test('19. save: a new start knows the solved questions and rewards', async () => {
  const storage = new Map<string, string>();
  let mask = 0;
  await withRig({ storage }, (r) => { r.play([2]); mask = r.quiz.mask; assert.equal(countSolved(mask), 2); });
  await withRig({ storage, seed: 5 }, (r) => {
    assert.deepEqual([r.quiz.mask, r.quiz.solvedCount], [mask, 2]);
    r.begin();
    for (const { question } of r.quiz.round!.items) assert.equal(mask & (1 << question.index), 0);
  });
});

test('20. milestone: ten solved questions pay 3,000 won and the title 안암 상식왕 once', async () => {
  const storage = new Map<string, string>();
  await withRig({ storage, progress: { [SOLVED_KEY]: bits(9) } }, (r) => {
    r.begin();
    r.quiz.choose(r.right());
    r.run(0.05);
    assert.ok(r.toasts().includes('안암 상식왕'));
    assert.deepEqual([r.earned('reward10'), r.stored().progress[REWARD10_KEY]], [[3000], 1]);
    r.quiz.next();
    r.quiz.choose(r.right());
    assert.deepEqual([r.earned('reward10').length, r.earned('reward20')], [1, []]);
  });
  await withRig({ storage }, (r) => { r.play(); assert.deepEqual(r.earned('reward10'), [], 'not again after loading'); });
});

test('21. milestone: all twenty pay 5,000 won and the title 고대 박사 once', async () => {
  await withRig({ progress: { [SOLVED_KEY]: ALL_SOLVED - 1, [REWARD10_KEY]: 1 } }, (r) => {
    r.begin();
    assert.equal(r.quiz.round!.items[0]!.question.index, 0, 'the last open question comes first');
    r.quiz.choose(r.right());
    r.run(0.05);
    assert.ok(r.toasts().includes('고대 박사'));
    assert.deepEqual([r.earned('reward20'), r.earned('reward10'), r.stored().progress[REWARD20_KEY], r.stored().progress[SOLVED_KEY]], [[5000], [], 1, ALL_SOLVED]);
    r.quiz.close();
    r.play();
    assert.equal(r.earned('reward20').length, 1);
  });
});

test('22. guards: a mission, a timer, a chase, a talk, a vehicle, a fall, a menu, a job, a shuttle and a sport hold the quiz back and end a round', async () => {
  await withRig({}, (r) => {
    const { s, game } = r, me = s.entities.playerId, npc = npcInteractionsOf(s)!;
    const set = (o: object, k: string, v: unknown): (() => void) => { const had = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { get: () => v, configurable: true }); return () => { if (had) Object.defineProperty(o, k, had); else delete (o as Record<string, unknown>)[k]; }; };
    const cases: [string, string, () => () => void][] = [
      ['mission', 'mission', () => { r.pretend('race'); return () => { r.pretend(null); }; }],
      ['timer', 'mission', () => { const undo = set(s.hud, 'timer', { label: 'x', remainingS: 9, warnBelowS: 3 }); return undo; }],
      ['chase', 'pursuit', () => set(game.warning, 'level', 1)],
      ['talk', 'event', () => set(npc.talk, 'activeSession', {})],
      ['vehicle', 'vehicle', () => { s.entities.mutate(me, 'script', (e) => { e.vehicle = 999 as never; }); return () => { s.entities.mutate(me, 'script', (e) => { e.vehicle = null; }); }; }],
      ['fall', 'downed', () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 5; }); return () => { s.entities.mutate(me, 'script', (e) => { e.downedS = 0; }); }; }],
      ['menu', 'menu', () => { s.hud.screen = 'paused'; return () => { s.hud.screen = 'playing'; }; }],
      ['job', 'event', () => set(campusJobsOf(s)!.jobs, 'routine', { kind: 'study' })],
      ['shuttle', 'event', () => set(campusShuttleOf(s)!, 'phase', 'map')],
      ['sport', 'event', () => set(campusSportsOf(s)!, 'active', 'hoops')],
    ];
    for (const [name, why, on] of cases) {
      r.begin();
      const undo = on();
      try {
        assert.equal(r.quiz.block(), why, name);
        assert.equal(r.quiz.choose(r.right()), false, name + ': no answer counts');
        r.quizModule.tick!.script!({ tick: 0, dt: 1 / 60, timeS: 0 });
        assert.deepEqual([r.quiz.round, r.quiz.lastClose], [null, why], name + ' ends the round');
        assert.equal(r.quiz.start(first), false, name);
        assert.ok(!game.sandbox.offers().actions.some((a) => a.id.startsWith('quiz:')), name + ': no offer');
      } finally { undo(); }
      r.run(0.05);
      assert.equal(r.prompt(), PROMPT_TEXT, name + ' is over');
    }
    assert.equal(r.paid.length, 0);
  });
});

test('23. leash: a step aside is fine, walking away closes the card, and another floor is out of reach', async () => {
  await withRig({}, (r) => {
    r.begin();
    r.go(first.at[0] + LEASH_M - 1, first.at[1]);
    assert.ok(r.quiz.round);
    r.go(first.at[0] + LEASH_M + 1, first.at[1]);
    assert.deepEqual([r.quiz.round, r.quiz.lastClose], [null, 'left']);
    assert.equal(r.quiz.start(first), false, 'too far away');
    r.go(...first.at);
    r.s.entities.mutate(r.s.entities.playerId, 'physics', (e) => { e.position = { ...e.position, y: e.position.y + 5 }; });
    assert.equal(r.quiz.start(first), false, 'above the marker');
  });
});

// ---- keys and page

/** Puts a value in the place of a global and gives back what was there. */
function swap(name: 'window' | 'document', value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => { if (had) Object.defineProperty(globalThis, name, had); else delete (globalThis as Record<string, unknown>)[name]; };
}
function fakeWindow() {
  const win = new EventTarget(), restore = swap('window', win);
  return {
    win: win as EventTarget & { __campusQuiz?: CampusQuizAPI }, restore,
    press(code: string, over: object = {}): Event {
      const { target, ...rest } = over as { target?: object }, e = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...rest });
      if (target) Object.defineProperty(e, 'target', { value: target });
      win.dispatchEvent(e);
      return e;
    },
  };
}
/** As much of a page as the card uses. */
class FakeElement {
  readonly children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly attributes: Record<string, string> = {}; readonly on: Record<string, () => void> = {};
  parent: FakeElement | null = null; readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  addEventListener(k: string, f: () => void): void { this.on[k] = f; }
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  replaceChildren(...list: FakeElement[]): void { this.children.length = 0; this.append(...list); }
  remove(): void { const list = this.parent?.children; if (list) list.splice(list.indexOf(this), 1); this.parent = null; }
  focus(): void { /* nothing to see */ }
  get firstElementChild(): FakeElement | null { return this.children.find((c) => c instanceof FakeElement) as FakeElement ?? null; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...((c.attributes.class ?? '').split(' ').includes(cls) ? [c] : []), ...c.all(cls)])); }
}
function fakePage() {
  const head = new FakeElement('head'), host = new FakeElement('div'), state = { photo: false, focus: true, asked: 0 };
  const view = Object.assign(new FakeElement('canvas'), { requestPointerLock(): void { state.asked++; } });
  const page = Object.assign(new EventTarget(), {
    head, body: host, pointerLockElement: null as object | null, hasFocus: () => state.focus, createElement: (t: string) => new FakeElement(t), getElementById: (id: string) => (id === 'ui' ? host : id === 'view' ? view : null), querySelector: () => (state.photo ? host : null),
    exitPointerLock(): void { page.pointerLockElement = null; page.dispatchEvent(new Event('pointerlockchange')); },
  });
  return { page, head, host, state, restore: swap('document', page) };
}

test('24. keys: 1 to 4 answer, on the numpad too, Escape closes, and nothing else sees them; without a round they are left alone', async () => {
  const w = fakeWindow();
  try {
    await withRig({}, (r) => {
      let seen = 0;
      w.win.addEventListener('keydown', () => { seen++; });
      for (const code of ['Digit1', 'Digit4', 'Escape']) assert.equal(w.press(code).defaultPrevented, false);
      assert.equal(seen, 3);
      r.begin();
      seen = 0;
      w.press('Digit' + r.right(), { ctrlKey: true });
      w.press('Digit' + r.right(), { target: { tagName: 'INPUT' } });
      assert.deepEqual([seen, r.quiz.round!.phase], [2, 'ask']);
      w.press('Digit' + r.right(), { repeat: true });
      assert.equal(r.quiz.round!.phase, 'ask', 'a key that is held down does not answer');
      const e = w.press('Digit' + r.right());
      assert.deepEqual([e.defaultPrevented, seen, r.quiz.round!.right], [true, 2, 1]);
      r.quiz.next();
      w.press('Numpad' + r.right());
      assert.equal(r.quiz.round!.right, 2);
      w.press('KeyW');
      assert.equal(seen, 3, 'other keys pass');
      for (let n = 1; n <= 4; n++) {
        r.quiz.close(); r.begin();
        w.press('Digit' + n);
        assert.equal(r.quiz.round!.picked, n - 1);
      }
      seen = 0;
      assert.equal(w.press('Escape').defaultPrevented, true);
      assert.deepEqual([seen, r.quiz.round, r.quiz.lastClose], [0, null, 'closed']);
    });
  } finally { w.restore(); }
});

test('25. page: question, choices, answer with its note and the result are on the card, the buttons work, and nothing is left behind', async () => {
  await withRig({ headless: false }, async (r) => {
    // The other modules of the game start without a page.
    const w = fakeWindow(), p = fakePage();
    try {
      await r.quizModule.init();
      r.run(0.1);
      r.draw();
      assert.deepEqual([p.host.children.length, p.head.children.length], [0, 0], 'nothing before the first round');
      r.begin(); r.draw();
      const { question, order } = r.quiz.round!.items[0]!, one = (cls: string): FakeElement => p.host.all(cls)[0]!;
      assert.equal(p.host.all('cq-root').length, 1);
      assert.equal(one('cq-ask').textContent, question.text);
      assert.equal(one('cq-kind').textContent, CATEGORY_LABELS[question.category]);
      assert.deepEqual(p.host.all('cq-pick').map((b) => b.textContent), order.map((c, i) => i + 1 + question.choices[c]!));
      assert.equal(p.host.all('cq-note').length, 0, 'no note before the answer');
      p.host.all('cq-pick')[r.wrong() - 1]!.on.click!();
      assert.match(one('cq-note').textContent, /^아쉽지만 오답입니다\. /);
      assert.ok(one('cq-note').textContent.endsWith(question.note));
      assert.deepEqual(p.host.all('cq-pick').map((b) => b.attributes['data-mark']).filter(Boolean).sort(), ['right', 'wrong']);
      assert.ok(p.host.all('cq-pick').every((b) => 'disabled' in b.attributes));
      one('cq-next').on.click!();
      p.host.all('cq-pick')[r.right() - 1]!.on.click!();
      assert.match(one('cq-note').textContent, /^정답입니다\. /);
      assert.equal(one('cq-foot').children.length, 2);
      assert.match(one('cq-foot').textContent, /상금 ₩500 · 맞힌 문항 1\/30E 결과 보기|상금 ₩500 · 맞힌 문항 1\/30E 다음 문항/);
      one('cq-next').on.click!();
      p.host.all('cq-pick')[r.right() - 1]!.on.click!();
      one('cq-next').on.click!();
      assert.equal(one('cq-score').textContent, '3문항 중 2문항 정답');
      assert.match(one('cq-sums').textContent, /이번 라운드 상금₩1,000/);
      one('cq-close').on.click!();
      assert.deepEqual([r.quiz.round, p.host.children.length, p.head.children.length], [null, 0, 1]);
      r.begin(); r.draw();
      r.s.hud.screen = 'map'; r.draw();
      assert.equal(p.host.children.length, 0, 'a menu takes the card away');
      r.s.hud.screen = 'playing';
      r.begin(); r.draw();
      p.state.photo = true; r.draw();
      assert.equal(p.host.children.length, 0, 'no card in a photo');
      p.state.photo = false;
      r.begin(); r.draw();
      r.quizModule.dispose();
      assert.deepEqual([p.host.children.length, p.head.children.length], [0, 0], 'card and style are gone');
    } finally { r.quizModule.dispose(); p.restore(); w.restore(); }
  });
});

test('26. mouse: the card frees it without the pause menu, and closing gives it back; Escape in the captured view closes the card', async () => {
  await withRig({ headless: false }, async (r) => {
    // The other modules of the game start without a page.
    const w = fakeWindow(), p = fakePage();
    try {
      await r.quizModule.init();
      r.run(0.1);
      let paused = 0;
      p.page.addEventListener('pointerlockchange', () => { if (!p.page.pointerLockElement) paused++; });
      const lock = (on: boolean): void => { p.page.pointerLockElement = on ? {} : null; p.page.dispatchEvent(new Event('pointerlockchange')); };
      lock(true);
      r.begin(); r.draw();
      assert.deepEqual([p.page.pointerLockElement, paused], [null, 0]);
      w.press('Escape');
      assert.deepEqual([r.quiz.round, p.state.asked, paused], [null, 1, 0]);
      r.begin(); r.draw();
      lock(true); lock(false);
      assert.deepEqual([r.quiz.round, paused], [null, 0], 'Escape of the browser');
      lock(true); lock(false);
      assert.equal(paused, 1, 'without a card the pause menu opens');
      r.begin(); r.draw(); lock(true); p.state.focus = false; lock(false);
      assert.equal(paused, 2, 'another window has the focus');
    } finally { r.quizModule.dispose(); p.restore(); w.restore(); }
  });
});

test('27. style: every rule starts at :where(.cq-root), nothing is loaded, and the card fits a narrow window', () => {
  const rules = CAMPUS_QUIZ_CSS.replace(/@keyframes[^\n]*/g, '').replace(/@media \([^)]*\) \{/g, '');
  const selectors = [...rules.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim()).filter(Boolean);
  assert.ok(selectors.length > 25);
  for (const q of selectors) assert.ok(q.startsWith(':where(.cq-root)'), q);
  assert.doesNotMatch(CAMPUS_QUIZ_CSS, /!important|url\(|@import/);
  assert.match(CAMPUS_QUIZ_CSS, /\.cq-card \{[^}]*width: min\(35em, calc\(100% - 24px\)\)/);
  assert.match(CAMPUS_QUIZ_CSS, /#8b0029/);
  assert.match(CAMPUS_QUIZ_CSS, /#f6f1e7/);
});

test('28. window.__campusQuiz: shows the state, takes no changes and leaves with the module', async () => {
  const w = fakeWindow();
  try {
    await withRig({ progress: { [SOLVED_KEY]: bits(4) } }, (r) => {
      const api = w.win.__campusQuiz!;
      assert.deepEqual([api.solvedCount, api.totalCount, api.open, api.round], [4, 30, false, null]);
      r.begin(spotOf('hana_square'));
      assert.deepEqual([api.open, { ...api.round }], [true, { spot: 'hana_square', number: 1, size: 3, phase: 'ask', right: 0 }]);
      r.quiz.choose(r.right());
      assert.deepEqual([api.solvedCount, api.round!.right], [5, 1]);
      assert.throws(() => { (api as { solvedCount: number }).solvedCount = 20; }, TypeError);
      assert.throws(() => { (api.round as { right: number }).right = 3; }, TypeError);
      r.quizModule.dispose();
      assert.equal('__campusQuiz' in w.win, false);
    });
  } finally { w.restore(); }
});

// ---- scene, end, wiring

test('29. budget: one instanced mesh in a group at the origin, no light, no shadow, no collider, nothing beyond 110 m', async () => {
  await withRig({}, (r) => {
    const { markers } = campusQuizOf(r.s)!, { root: group, mesh } = markers;
    assert.deepEqual([group.name, group.parent, group.position.toArray(), group.children.length], [MODULE_NAME, r.s.scene, [0, 0, 0], 1]);
    assert.ok(mesh instanceof InstancedMesh);
    assert.equal(Array.isArray(mesh.material), false);
    assert.equal(mesh.castShadow, false);
    group.traverse((o) => { assert.ok(!(o as { isLight?: boolean }).isLight); });
    assert.ok(!r.colliders.some((q) => q.includes('quiz')));
    assert.ok(mesh.geometry.getAttribute('position').count / 3 < 600);
    assert.equal(CULL_DISTANCE_M, 110);
    const at = new Matrix4(), p = new Vector3();
    QUIZ_SPOTS.forEach((q) => {
      markers.cull({ x: q.at[0] + 109, z: q.at[1] } as never);
      const drawn = Array.from({ length: mesh.count }, (_, i) => { mesh.getMatrixAt(i, at); return p.setFromMatrixPosition(at).clone(); }).find((v) => gap([v.x, v.z], q.at) < 1e-3);
      assert.ok(drawn && Math.abs(drawn.y - world.ground(...q.at)!.y) < 1e-3, q.id);
      markers.cull({ x: q.at[0], z: q.at[1] + 111 } as never);
      for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, at); p.setFromMatrixPosition(at); assert.ok(gap([p.x, p.z], q.at) > 1, q.id + ' is too far away'); }
    });
    markers.cull({ x: 3000, z: 3000 } as never);
    assert.deepEqual([mesh.visible, markers.drawCalls], [false, 0]);
    markers.cull({ x: first.at[0], z: first.at[1] } as never);
    assert.equal(markers.drawCalls, 1);
  });
});

test('30. end: dispose twice frees the geometry, the offers and the keys, and the module can start again', async () => {
  const w = fakeWindow();
  try {
    await withRig({}, async (r) => {
      const { markers } = campusQuizOf(r.s)!;
      let freed = 0;
      markers.mesh.geometry.addEventListener('dispose', () => { freed++; });
      (markers.mesh.material as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
      r.begin();
      r.quizModule.dispose();
      r.quizModule.dispose();
      assert.deepEqual([freed, markers.root.parent, campusQuizOf(r.s)], [2, null, null]);
      assert.ok(!r.game.sandbox.offers().actions.some((a) => a.id.startsWith('quiz:')));
      assert.equal(w.press('Escape').defaultPrevented, false);
      r.go(...first.at);
      assert.notEqual(r.prompt(), PROMPT_TEXT);
      await r.quizModule.init();
      r.run(0.1);
      assert.equal(r.prompt(), PROMPT_TEXT);
      assert.equal(r.s.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
    });
  } finally { w.restore(); }
});

test('31. reset: an open round goes, and the solved questions come from the save', async () => {
  await withRig({}, (r) => {
    r.play([0]);
    const { mask } = r.quiz;
    r.begin();
    r.quizModule.reset!(1);
    assert.equal(campusQuizOf(r.s)!.quiz.round, null);
    r.run(0.1);
    assert.equal(r.quiz.mask, mask);
  });
});

test('32. wiring: the patch adds one import and one entry between campusJobs and city', () => {
  const patch = readFileSync(root + 'patches/w14_campus_quiz_wiring.patch', 'utf8'), modules = readFileSync(root + 'src/app/modules.ts', 'utf8');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1));
  const added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as campusQuiz } from '../gameplay/campus_quiz/module.ts';");
  assert.equal(added[1], removed[0]!.replace(' city, ', ' campusQuiz, city, '));
  assert.match(added[1]!, /campusJobs, (?:\w+, )*campusQuiz, city, /);
  // Before the patch the old line is there, after it the new entry. Later modules may change the rest of the line.
  if (modules.includes(added[0]!)) assert.match(modules, /^export const MODULES.*campusJobs, (?:\w+, )*campusQuiz, /m);
  else assert.ok(modules.includes(removed[0]!), 'the patch no longer fits src/app/modules.ts');
});

// ---- second edition: thirty questions

/** Everything of the first edition, as every save in the world knows it. */
const OLD_COUNT = 20, OLD_ALL = 1048575;
const sha = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** Counts the ones without any bitwise operator, so a mistake with signs cannot hide in both places. */
const ones = (n: number): number => [...n.toString(2)].filter((c) => c === '1').length;
const without = (...indices: number[]): number => indices.reduce((mask, i) => mask - 2 ** i, ALL_SOLVED);

test('33. first edition: index, id, category, text, choices, answer and note of 0 to 19, the four places and the old milestones are untouched', () => {
  // Digests of the catalog before the second edition. They may never change, because saves hold nothing but bit numbers.
  assert.equal(sha(QUESTIONS.slice(0, OLD_COUNT).map((q) => [q.index, q.id, q.category, q.text, q.choices, q.answer, q.note])), 'cf21db1f62e113db3a1a21a69116f154c613568996673698bb1c385901c8313d');
  assert.equal(sha(QUIZ_SPOTS.map((q) => [q.id, q.label, q.at, q.yaw])), '144be5192695b417b083dc07ca563a98cc168671d0b11b8198fdee620977e922');
  assert.deepEqual(MILESTONES.slice(0, 2), [{ at: 10, key: 'quiz.reward10', won: 3000, title: '안암 상식왕' }, { at: 20, key: 'quiz.reward20', won: 5000, title: '고대 박사' }]);
  assert.deepEqual([SOLVED_KEY, REWARD10_KEY, REWARD20_KEY], ['quiz.solved', 'quiz.reward10', 'quiz.reward20']);
});

test('34. second edition: ten new questions at 20 to 29, three, three, two and two of the categories, and no answer place stands out', () => {
  const added = QUESTIONS.slice(OLD_COUNT);
  assert.deepEqual(added.map((q) => [q.index, q.id]), [
    [20, 'old_library'], [21, 'son_byeonghui'], [22, 'medical_school'], [23, 'honcheonui'], [24, 'centennial'],
    [25, 'pi_ville'], [26, 'ku_station_name'], [27, 'gaeunsa'], [28, 'school_song'], [29, 'seoktap'],
  ]);
  assert.deepEqual(Object.keys(CATEGORY_LABELS).map((c) => added.filter((q) => q.category === c).length), [3, 3, 2, 2]);
  for (const place of [0, 1, 2, 3]) { const n = added.filter((q) => q.answer === place).length; assert.ok(n >= 2 && n <= 3, 'answer at ' + place + ': ' + n); }
  assert.equal(new Set(QUESTIONS.map((q) => q.note)).size, 30, 'no note twice');
  for (const q of added) {
    assert.ok(q.text.length <= 50, q.id + ' is too long for the card');
    assert.ok(!q.text.includes(q.choices[q.answer]), q.id + ' gives its answer away');
  }
});

test('35. second edition: the notes and questions carry the checked years, names and numbers', () => {
  const facts: Record<string, readonly string[]> = {
    old_library: ['1981년', '제286호', '박동진', '1937년'], son_byeonghui: ['1910년', '1910년 12월', '의암'], medical_school: ['우석대학교', '1971년 12월', '경성여자의학전문학교'],
    honcheonui: ['만 원권', '1669년', '송이영'], centennial: ['100주년', '2005년 5월 5일'], pi_ville: ['2016년', '38개', 'Pioneer'],
    ku_station_name: ['6호선 고려대역', '종암동'], gaeunsa: ['개운사길', '1396년', '무학대사'], school_song: ['윤이상', '1955년', '50주년'], seoktap: ['5월', '입실렌티'],
  };
  assert.deepEqual(Object.keys(facts), QUESTIONS.slice(OLD_COUNT).map((q) => q.id));
  for (const q of QUESTIONS.slice(OLD_COUNT)) for (const f of facts[q.id]!) assert.ok((q.text + q.note).includes(f), q.id + ' lacks ' + f);
  // 본관 and the old library have neighbouring numbers, and the two questions must not contradict each other.
  const hall = QUESTIONS.find((q) => q.id === 'main_hall')!;
  assert.equal(hall.choices[hall.answer], '제285호');
});

test('36. second edition: what the map knows agrees with it', () => {
  const houses = file.buildings.map((b) => (b as { name?: string | null }).name ?? ''), names = new Set(file.roads.map((r) => (r as { name?: string | null }).name));
  for (const name of ['파이빌99', '백주년기념삼성관', '타이거플라자', '한투스퀘어', '하나스퀘어', 'SK미래관', '우당교양관', '인촌기념관', '4.18기념관']) assert.ok(houses.some((h) => h.includes(name)), name + ' is a real building');
  assert.ok(names.has('개운사길'));
  assert.ok(file.areas.some((a) => (a as { name?: string | null }).name === '개운사'));
  assert.match(readFileSync(root + 'src/places/anam_subway_craft/atlas.ts', 'utf8'), /korea_univ: \{ name: '고려대\(종암\)'/);
});

test('37. bits: 0 to 29 are positive signed 32-bit numbers, all different, and together they are the full mask', () => {
  assert.equal(ALL_SOLVED, 2 ** 30 - 1);
  assert.equal(ALL_SOLVED | 0, ALL_SOLVED, 'the full mask survives the conversion to 32 bits');
  assert.equal(1 << 29, 536870912);
  let all = 0;
  for (const { index } of QUESTIONS) {
    const bit = 1 << index;
    assert.ok(bit > 0, 'bit ' + index + ' is negative');
    assert.equal(bit, 2 ** index);
    assert.equal(all & bit, 0, 'bit ' + index + ' is used twice');
    all |= bit;
    assert.ok(all > 0);
  }
  assert.equal(all, ALL_SOLVED);
  assert.ok(QUESTION_COUNT <= 31, 'the bitwise operators end at bit 30');
});

test('38. readMask: takes every save of both editions and nothing beyond bit 29', () => {
  for (const v of [0, 1, 1023, 524288, OLD_ALL - 1, OLD_ALL, OLD_ALL + 1, 2 ** 29, ALL_SOLVED - 1, ALL_SOLVED]) assert.equal(readMask(v), v);
  for (let i = 0; i < QUESTION_COUNT; i++) assert.equal(readMask(2 ** i), 2 ** i);
  for (const v of [2 ** 30, ALL_SOLVED + 1, 2 ** 31 - 1, 2 ** 31, 2 ** 32, -1, 1 << 31, -OLD_ALL, OLD_ALL + 0.5, String(OLD_ALL), true, {}]) assert.equal(readMask(v), 0, String(v));
});

test('39. countSolved: agrees with the binary digits for both editions', () => {
  assert.deepEqual([countSolved(OLD_ALL), countSolved(OLD_ALL + 1), countSolved(2 ** 29), countSolved(ALL_SOLVED - OLD_ALL), countSolved(ALL_SOLVED)], [20, 1, 1, 10, 30]);
  for (let i = 0; i < QUESTION_COUNT; i++) assert.deepEqual([countSolved(2 ** i), countSolved(without(i))], [1, 29], 'bit ' + i);
  const rng = createRandom(31).stream('masks');
  for (let k = 0; k < 500; k++) { const mask = Math.floor(rng() * (ALL_SOLVED + 1)); assert.equal(countSolved(mask), ones(mask), String(mask)); }
});

test('40. drawRound: a finished first edition gets only new questions, and each single open question comes first', () => {
  const rng = createRandom(12).stream('rounds'), seen = new Set<number>();
  for (let k = 0; k < 200; k++) for (const q of drawRound(OLD_ALL, rng)) { assert.ok(q.index >= OLD_COUNT, q.id + ' is solved already'); seen.add(q.index); }
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: 10 }, (_, i) => OLD_COUNT + i));
  for (let i = 0; i < QUESTION_COUNT; i++) {
    const round = drawRound(without(i), rng);
    assert.equal(round[0]!.index, i);
    assert.equal(new Set(round.map((q) => q.index)).size, ROUND_SIZE);
  }
});

test('41. milestone: the third one is 민족고대 석학, 7,000 won for all thirty', () => {
  assert.equal(REWARD30_KEY, 'quiz.reward30');
  assert.equal(MILESTONES.length, 3);
  assert.deepEqual(MILESTONES[2], { at: 30, key: REWARD30_KEY, won: 7000, title: '민족고대 석학' });
  assert.equal(MILESTONES.at(-1)!.at, QUESTION_COUNT, 'the last one needs every question');
  assert.equal(new Set(MILESTONES.map((m) => m.key)).size, 3);
  assert.equal(new Set(MILESTONES.map((m) => m.title)).size, 3);
  assert.ok(MILESTONES.every((m, i) => i === 0 || (m.at > MILESTONES[i - 1]!.at && m.won > MILESTONES[i - 1]!.won)));
});

test('42. old save: a finished first edition goes on with the ten new questions, is paid once for all thirty and loads again', async () => {
  const storage = new Map<string, string>();
  await withRig({ storage, progress: { [SOLVED_KEY]: OLD_ALL, [REWARD10_KEY]: 1, [REWARD20_KEY]: 1 } }, (r) => {
    assert.deepEqual([r.quiz.mask, r.quiz.solvedCount], [OLD_ALL, 20], 'nothing is lost');
    const asked: number[] = [];
    for (let k = 0; k < 3; k++) { r.begin(); asked.push(...r.quiz.round!.items.map((q) => q.question.index)); r.play(); }
    assert.equal(new Set(asked).size, 9);
    assert.ok(asked.every((i) => i >= OLD_COUNT));
    assert.deepEqual([r.quiz.solvedCount, r.earned('reward30'), r.progress()[REWARD30_KEY]], [29, [], undefined], 'nothing yet at 29');
    r.begin();
    r.quiz.choose(r.right());
    r.run(0.05);
    assert.ok(r.toasts().includes('민족고대 석학'));
    assert.match(r.s.hud.toasts.find((t) => t.title === '민족고대 석학')!.body, /^고대 상식 30\/30문항 달성\. 보너스 ₩7,000$/);
    assert.deepEqual([r.earned('reward10'), r.earned('reward20'), r.earned('reward30')], [[], [], [7000]]);
    assert.deepEqual([r.stored().progress[SOLVED_KEY], r.stored().progress[REWARD30_KEY]], [1073741823, 1]);
    r.quiz.close();
    r.play();
    assert.deepEqual([r.quiz.mask, r.earned('reward30').length], [ALL_SOLVED, 1]);
  });
  await withRig({ storage, seed: 8 }, (r) => {
    assert.deepEqual([r.quiz.mask, r.quiz.solvedCount], [1073741823, 30], 'the full mask comes back from the save');
    r.play();
    assert.deepEqual([r.earned('reward10'), r.earned('reward20'), r.earned('reward30')], [[], [], []], 'not again after loading');
    assert.equal(r.stored().progress[SOLVED_KEY], ALL_SOLVED);
  });
});

test('43. old save: twenty solved questions still pay 고대 박사, whichever they are, and the third milestone waits', async () => {
  await withRig({ progress: { [SOLVED_KEY]: bits(19), [REWARD10_KEY]: 1 } }, (r) => {
    r.begin();
    r.quiz.choose(r.right());
    r.run(0.05);
    assert.equal(r.quiz.solvedCount, 20);
    assert.deepEqual([r.earned('reward10'), r.earned('reward20'), r.earned('reward30')], [[], [5000], []]);
    assert.match(r.s.hud.toasts.find((t) => t.title === '고대 박사')!.body, /20\/30문항/);
    assert.deepEqual([r.stored().progress[REWARD20_KEY], r.stored().progress[REWARD30_KEY]], [1, undefined]);
  });
});

test('44. controller: every bit is set and stored as a positive number without touching the others', async () => {
  await withRig({ progress: { [REWARD10_KEY]: 1, [REWARD20_KEY]: 1, [REWARD30_KEY]: 1 } }, (r) => {
    for (let i = 0; i < QUESTION_COUNT; i++) {
      r.progress()[SOLVED_KEY] = without(i);
      r.begin();
      assert.equal(r.quiz.round!.items[0]!.question.index, i);
      r.quiz.choose(r.wrong());
      assert.equal(r.quiz.mask, without(i), 'a wrong answer changes nothing');
      r.quiz.close();
      r.begin();
      r.quiz.choose(r.right());
      assert.equal(r.stored().progress[SOLVED_KEY], 1073741823, 'bit ' + i);
      r.quiz.close();
    }
    // The highest bit next to an empty save.
    for (const mask of [0, OLD_ALL, 2 ** 29]) {
      r.progress()[SOLVED_KEY] = mask;
      r.begin();
      const { index } = r.quiz.round!.items[0]!.question;
      r.quiz.choose(r.right());
      assert.equal(r.stored().progress[SOLVED_KEY], mask + 2 ** index);
      assert.equal(r.quiz.solvedCount, ones(mask) + 1);
      r.quiz.close();
    }
  });
});

test('45. milestones: a save without any reward is paid all three at the thirtieth answer, and a damaged one starts over', async () => {
  await withRig({ progress: { [SOLVED_KEY]: without(29) } }, (r) => {
    r.begin();
    r.quiz.choose(r.right());
    assert.deepEqual(r.quiz.round!.milestones.map((m) => m.at), [10, 20, 30]);
    assert.equal(r.quiz.round!.won, 500 + 3000 + 5000 + 7000);
    r.run(0.05);
    assert.deepEqual([r.earned('reward10'), r.earned('reward20'), r.earned('reward30')], [[3000], [5000], [7000]]);
  });
  await withRig({ progress: { [SOLVED_KEY]: ALL_SOLVED + 1 } }, (r) => {
    assert.deepEqual([r.quiz.mask, r.quiz.solvedCount], [0, 0]);
    r.begin();
    r.quiz.choose(r.right());
    assert.deepEqual([r.quiz.solvedCount, r.quiz.round!.milestones.length], [1, 0]);
  });
});

test('46. page: the card counts to 30, names the new title in the result and shows each new question with its note', async () => {
  await withRig({ headless: false, progress: { [SOLVED_KEY]: without(29), [REWARD10_KEY]: 1, [REWARD20_KEY]: 1 } }, async (r) => {
    const w = fakeWindow(), p = fakePage();
    try {
      await r.quizModule.init();
      r.run(0.1);
      const one = (cls: string): FakeElement => p.host.all(cls)[0]!;
      r.begin(); r.draw();
      assert.match(one('cq-foot').textContent, /^맞힌 문항 29\/30/);
      p.host.all('cq-pick')[r.right() - 1]!.on.click!();
      assert.match(one('cq-foot').textContent, /^상금 ₩500 · 맞힌 문항 30\/30/);
      for (let i = 0; i < 2; i++) { one('cq-next').on.click!(); p.host.all('cq-pick')[r.wrong() - 1]!.on.click!(); }
      one('cq-next').on.click!();
      assert.match(one('cq-sums').textContent, /^민족고대 석학 달성보너스 지급이번 라운드 상금₩7,500$/);
      assert.equal(w.win.__campusQuiz!.solvedCount, 30);
      one('cq-next').on.click!();
      for (const q of QUESTIONS.slice(OLD_COUNT)) {
        r.progress()[SOLVED_KEY] = without(q.index);
        r.begin(); r.draw();
        assert.deepEqual([one('cq-kind').textContent, one('cq-ask').textContent], [CATEGORY_LABELS[q.category], q.text]);
        assert.deepEqual(p.host.all('cq-pick').map((b) => b.textContent.slice(1)).sort(), [...q.choices].sort());
        p.host.all('cq-pick')[r.right() - 1]!.on.click!();
        assert.equal(one('cq-note').textContent, '정답입니다. ' + q.note);
        r.quiz.close(); r.draw();
      }
    } finally { r.quizModule.dispose(); p.restore(); w.restore(); }
  });
});
