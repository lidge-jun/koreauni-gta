/**
 * The running club on the real map with the real physics, camera and Game: where the courses lie, whether their target times can be run,
 * who may start, what ends a run, what it pays and stores, the marks on the ground, the sound, the page and the wiring patch.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { InstancedMesh, Light, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { MeshBasicMaterial } from 'three/webgpu';
import { DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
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
import { KERB_HEIGHT } from '../../src/city/core/data.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { campusJobsOf, createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import {
  ACE_TITLE, CAMPUS_RUNNING_CLUB_CSS, campusRunningClubOf, CHECKPOINT_RADIUS_M, clockText, COMPLETE_KEY, COMPLETE_WON, COUNTDOWN_S, COURSES, createCampusRunningClub, CRIMSON, CULL_M, FLOOR_M, GAP_PX, GOLD, IVORY,
  LIMIT_SHARE, MARKER_FROM_M, MAX_DRAW_CALLS, MIN_SPOT_GAP_M, placeCard, PROMPT, recordKey, recordOf, RESULT_S, RING_RADIUS_M, RunSynth, STAR_WON, START_RADIUS_M, starsOf, tenthsOf,
} from '../../src/gameplay/campus_running_club/index.ts';
import type { Box, Course, CourseId, SynthAudioContext } from '../../src/gameplay/campus_running_club/index.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { campusShuttleOf, createCampusShuttleTravel } from '../../src/gameplay/campus_shuttle_travel/module.ts';
import { SPORT_SPOTS, SPRINT } from '../../src/gameplay/campus_sports/catalog.ts';
import { campusSportsOf, createCampusSports } from '../../src/gameplay/campus_sports/module.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import { Game } from '../../src/gameplay/game.ts';
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { load } from '../../src/gameplay/save.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions, worldInteractionsOf } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { CHARACTER_PROFILES } from '../../src/physics/profiles.ts';
import { holeTouchesCell } from '../../src/physics/static.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { createLandmark as anamInterior } from '../../src/places/anam_interiors/place.ts';
import { SITES as ANAM_SITES } from '../../src/places/anam_interiors/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createHouse, HOUSES } from '../../src/places/beophu_district/houses.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { CHEER_SPOT, GARLAND_SPANS } from '../../src/places/campus_festival/sites.ts';
import { EXTENTS, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { STANDS } from '../../src/places/chamsari_life/sites.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { createLandmark as hospital } from '../../src/places/hospital_district/landmark.ts';
import { createHall } from '../../src/places/media_jeonggyeong/landmark.ts';
import { HALLS } from '../../src/places/media_jeonggyeong/module.ts';
import { site as library } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { createLandmark as poscoLib } from '../../src/places/posco_lib/landmark.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as future } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createLandmark as skSamsung } from '../../src/places/sk_samsung/landmark.ts';
import { Grid } from '../../src/places/world_impacts/kinds.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { Solids } from '../../src/places/world_impacts/solids.ts';
import { SEEN_M } from '../../src/ui/portal.ts';
import { settings } from '../../src/ui/settings.ts';
import { createWorld } from '../../src/world/world.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, navBuffer, world } from '../world/load.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = (path: string): string => readFileSync(root + path, 'utf8');
const readJson = (name: string): unknown => JSON.parse(source('public/content/' + name + '.json'));
const missionFiles = ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) })));
const shipped = checkContent({ activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'), missions: missionFiles }, contentSpecs);
/** One cart is parked on the roof of the central plaza, a floor that only the finished building brings along. */
const content: typeof shipped = { ...shipped, map: { ...shipped.map, rides: shipped.map.rides.filter((q) => world.ground(q.at[0], q.at[1]) !== null) } };
type P2 = readonly [number, number];
const courseOf = (id: CourseId): Course => COURSES.find((q) => q.id === id)!;
const gap = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const near = (a: number, b: number, by: number, what: string): void => { assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b); };
const at3 = ([x, z]: P2) => ({ x, y: 0, z });
/** The walking route of the world for every leg of a course. */
const legsOf = (c: Course): (readonly { x: number; z: number }[])[] => c.checkpoints.map((q, i) => {
  const from = i === 0 ? c.start : c.checkpoints[i - 1]!.at, way = world.route(at3(from), at3(q.at), 'walk');
  assert.ok(way && way.length >= 2, 'no way to ' + q.name);
  assert.ok(gap([way[0]!.x, way[0]!.z], from) < 0.1 && gap([way.at(-1)!.x, way.at(-1)!.z], q.at) < 0.1, q.name + ' is not on the way');
  return way;
});
const lengthOf = (way: readonly { x: number; z: number }[]): number => way.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - way[i]!.x, p.z - way[i]!.z), 0);

// ---- where the courses lie

const segGap = (x: number, z: number, a: P2, b: P2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
};
const inRing = (x: number, z: number, ring: readonly P2[]): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit; }
  return hit;
};
const ringGap = (x: number, z: number, ring: readonly P2[]): number => (inRing(x, z, ring) ? 0 : Math.min(...ring.map((p, i) => segGap(x, z, p, ring[(i + 1) % ring.length]!))));
const buildingGap = (x: number, z: number): number => Math.min(...file.buildings.map((b) => ringGap(x, z, b.ring as readonly P2[])));
/** Metres to the edge of the nearest road of some kinds. Negative on it. */
const roadGap = (x: number, z: number, wanted: (r: (typeof file.roads)[number]) => boolean): number => Math.min(...file.roads.filter(wanted).flatMap((r) => r.pts.slice(1).map((p, i) => segGap(x, z, r.pts[i] as P2, p as P2) - r.width / 2)));
const kerbGap = (x: number, z: number): number => roadGap(x, z, (r) => r.drive);
const stairGap = (x: number, z: number): number => roadGap(x, z, (r) => r.kind === 'steps');
const waters = file.areas.filter((a) => /water|fountain|pond|pool|basin|stream/.test(a.kind));
const waterGap = (x: number, z: number): number => Math.min(...waters.map((a) => ringGap(x, z, a.ring as readonly P2[])));
const holeGap = (x: number, z: number): number => Math.min(...world.holes.map((q) => ringGap(x, z, q.ring)));

test('catalog: three courses with one start and 6 to 8 checkpoints each, rewards and keys as agreed', () => {
  assert.deepEqual(COURSES.map((c) => [c.id, c.name]), [['plaza_loop', '중앙광장·본관 크림슨 루프'], ['squirrel_trail', '인촌기념관·다람쥐길 트레일'], ['anam_street_run', '정문·참살이길 스트리트 런']]);
  for (const c of COURSES) {
    assert.ok(c.checkpoints.length >= 6 && c.checkpoints.length <= 8, c.id + ' has ' + c.checkpoints.length);
    assert.equal(new Set(c.checkpoints.map((q) => q.name)).size, c.checkpoints.length);
    assert.ok(c.goldS < c.silverS && c.silverS < c.bronzeS, c.id);
  }
  assert.deepEqual([START_RADIUS_M, MIN_SPOT_GAP_M, COUNTDOWN_S, PROMPT, ACE_TITLE], [3, 3.5, 3, '러닝 크루 타임어택 시작', '안암 러닝 크루 에이스']);
  assert.deepEqual([[...STAR_WON], COMPLETE_WON, COMPLETE_KEY], [[0, 1500, 3000, 5000], 10_000, 'runclub.complete']);
  assert.deepEqual(COURSES.map((c) => recordKey(c.id)), ['runclub.plaza_loop', 'runclub.squirrel_trail', 'runclub.anam_street_run']);
});

test('times: tenths of a second, lower is better, and the stars change exactly at the target', () => {
  assert.equal(tenthsOf(54.3), 543);
  assert.equal(clockText(754), '1:15.4');
  assert.deepEqual([undefined, NaN, -4, 0, Infinity, 543].map(recordOf), [null, null, null, null, null, 543]);
  for (const c of COURSES) {
    assert.deepEqual([c.goldS, c.goldS + 0.1, c.silverS, c.silverS + 0.1, c.bronzeS, c.bronzeS + 0.1].map((s) => starsOf(c, tenthsOf(s))), [3, 2, 2, 1, 1, 0], c.id);
    assert.equal(starsOf(c, null), 0);
  }
});

test('world.json: every start is level paving, off buildings, carriageways, holes, water and stairs', () => {
  for (const { id, start: [x, z] } of COURSES) {
    const g = world.ground(x, z)!;
    assert.ok(g && g.placeId === null && ['sidewalk', 'stone'].includes(g.surface), id + ' stands on ' + g?.surface);
    assert.ok(g.normal.y > 0.99, id + ' slopes');
    assert.equal(world.buildingAt(x, z), null, id);
    for (const [what, m, least] of [['a wall', buildingGap(x, z), START_RADIUS_M], ['a carriageway', kerbGap(x, z), RING_RADIUS_M], ['a hole', holeGap(x, z), 4], ['water', waterGap(x, z), 4], ['stairs', stairGap(x, z), START_RADIUS_M]] as const) assert.ok(m >= least, id + ' is ' + m.toFixed(2) + ' m from ' + what);
    // The whole ring lies on one plane.
    for (let a = 0; a < 16; a++) {
      const dx = Math.cos((a * Math.PI) / 8) * RING_RADIUS_M, dz = Math.sin((a * Math.PI) / 8) * RING_RADIUS_M;
      assert.ok(Math.abs(world.ground(x + dx, z + dz)!.y - (g.y - (g.normal.x * dx + g.normal.z * dz) / g.normal.y)) < 0.05, id + ': the ring cuts the ground');
    }
  }
});

test('world.json: every checkpoint is a walkway or a plaza, off buildings, carriageways, holes, water and stairs', () => {
  assert.ok(waters.length > 3 && world.holes.length > 5);
  for (const c of COURSES) for (const { name, at: [x, z] } of c.checkpoints) {
    const g = world.ground(x, z)!, who = c.id + ' ' + name;
    assert.ok(g && g.placeId === null && ['sidewalk', 'stone'].includes(g.surface), who + ' stands on ' + g?.surface);
    assert.ok(g.normal.y > 0.97, who + ' slopes');
    assert.equal(world.buildingAt(x, z), null, who);
    for (const [what, m, least] of [['a wall', buildingGap(x, z), 1], ['a carriageway', kerbGap(x, z), 1], ['a hole', holeGap(x, z), 3], ['water', waterGap(x, z), 3], ['stairs', stairGap(x, z), 2]] as const) assert.ok(m >= least, who + ' is ' + m.toFixed(2) + ' m from ' + what);
  }
});

test('nav.bin: walking routes join every checkpoint to the next, and the courses have the lengths they promise', () => {
  const range: Record<CourseId, [number, number]> = { plaza_loop: [350, 450], squirrel_trail: [400, 500], anam_street_run: [450, 600] };
  for (const c of COURSES) {
    const sum = legsOf(c).reduce((s, way) => s + lengthOf(way), 0), [low, high] = range[c.id];
    near(sum, c.lengthM, 1, c.id);
    assert.ok(sum >= low && sum <= high, c.id + ' is ' + sum.toFixed(0) + ' m long');
    for (const way of legsOf(c)) assert.ok(lengthOf(way) < CULL_M, c.id + ': a leg of ' + lengthOf(way).toFixed(0) + ' m, its end would be out of sight');
    // Two rings never count at the same time.
    const line = [c.start, ...c.checkpoints.map((q) => q.at)];
    for (let i = 1; i < line.length; i++) assert.ok(gap(line[i - 1]!, line[i]!) > 2 * CHECKPOINT_RADIUS_M + 1, c.id + ' ' + i);
  }
  // The loop comes back to the side of the main hall where it began.
  assert.ok(gap(courseOf('plaza_loop').start, courseOf('plaza_loop').checkpoints.at(-1)!.at) < 45);
  // Nothing in common with the sprint of campus_sports.
  for (const c of COURSES) for (const q of [c.start, ...c.checkpoints.map((k) => k.at)]) for (const s of [[-802, -314] as const, ...SPRINT.rings]) assert.ok(gap(q, s) > 300);
});

type Spot = { id: string; at: P2 };
/** Every "at": [x, z] and { x, z } below a value, whatever it is called. */
function everyAt(value: unknown, id: string, out: Spot[]): void {
  if (Array.isArray(value)) { value.forEach((v, i) => { everyAt(v, id + '.' + i, out); }); return; }
  if (typeof value !== 'object' || value === null) return;
  const o = value as Record<string, unknown>, own = id + ':' + String(o.id ?? o.label ?? '');
  if (Array.isArray(o.at) && typeof o.at[0] === 'number' && typeof o.at[1] === 'number') out.push({ id: own, at: [o.at[0], o.at[1]] });
  if (typeof o.x === 'number' && typeof o.z === 'number') out.push({ id: own, at: [o.x, o.z] });
  for (const [k, v] of Object.entries(o)) if (k !== 'at') everyAt(v, id + '.' + k, out);
}
function assertApart(name: string, spots: readonly Spot[], atLeast: number): void {
  assert.ok(spots.length >= atLeast, name + ': only ' + spots.length + ' spots');
  for (const q of COURSES) for (const e of spots) { const d = gap(q.start, e.at); assert.ok(d >= MIN_SPOT_GAP_M, q.id + ' starts ' + d.toFixed(2) + ' m from ' + name + ' ' + e.id); }
}

test('E spots: the starts are at least 3.5 m from every one outdoors', () => {
  const from = (f: (out: Spot[]) => void): Spot[] => { const out: Spot[] = []; f(out); return out; };
  assertApart('map', from((o) => { everyAt(readJson('map'), 'map', o); }), 100);
  assertApart('activities', from((o) => { everyAt(readJson('activities'), 'activities', o); }), 10);
  assertApart('missions', from((o) => { for (const m of missionFiles) everyAt(m.data, m.file, o); }), 300);
  assertApart('ku_activities', from((o) => { everyAt(readJson('ku_activities'), 'ku', o); }), 5);
  assertApart('dynamic_events', from((o) => { everyAt(readJson('events/world_events'), 'events', o); }), 60);
  assertApart('world_interactions', allInteractionPoints(), 60);
  assertApart('campus_shuttle_travel', STOPS, 6);
  assertApart('campus_jobs', [...JOB_SPOTS, ...PRESS_SITES], 11);
  assertApart('campus_sports', [...SPORT_SPOTS.map((q) => ({ id: q.kind, at: q.at })), ...SPRINT.rings.map((at) => ({ id: 'ring', at }))], 7);
  assertApart('tiger_badges', TIGER_BADGES, 12);
  assertApart('campus_festival', [{ id: 'cheer', at: CHEER_SPOT }, ...GARLAND_SPANS.flatMap((g) => [{ id: g.id, at: g.a }, { id: g.id, at: g.b }])], 21);
  // Guests of a stall and readers of a notice board stand up to two metres in front of it.
  const front = (q: { id: string; x: number; z: number; yaw: number }): Spot[] => [0, 1, 2].map((m) => ({ id: q.id + ' +' + m, at: [q.x + Math.sin(q.yaw) * m, q.z + Math.cos(q.yaw) * m] }));
  assertApart('anam_food_stalls', STALL_SITES.flatMap(front), 15);
  assertApart('campus_boards', BOARD_SITES.flatMap(front), 24);
  assertApart('anam_speed_traps', SPEED_TRAPS.map((q) => ({ id: q.id, at: q.pole })), 6);
  assertApart('anam_parked_fleet', FLEET_SITES.flatMap((q) => [-1, 0, 1].map((m) => ({ id: q.id, at: [q.x + Math.sin(q.yaw) * m * VEHICLES[q.kind].length / 2, q.z + Math.cos(q.yaw) * m * VEHICLES[q.kind].length / 2] as const }))), 30);
  assertApart('campus_terraces', TERRACE_SITES.map((q) => ({ id: q.id, at: [q.x, q.z] })), 10);
  assertApart('boards', BOARDS.flatMap(([x, z, yaw], i) => [{ id: 'board ' + i, at: [x, z] as const }, { id: 'before board ' + i, at: [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1] as const }]), 2);
  assertApart('animals', [{ id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }, ...DOG_SPECS.flatMap((d) => [d.home, ...d.patrol].map((at) => ({ id: d.id, at })))], 5);
});

test('E spots: the starts are at least 3.5 m from every one indoors, in the frames of the real buildings', async () => {
  const own = createWorld(file, navBuffer()), errors: string[] = [];
  const s = { world: own, hud: emptyHud(), entities: createEntityStore(), events: createEventBus(() => {}), input: createInput().port, environment: createEnvironment().port, scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(1).stream, save: createSave({ getItem: () => null, setItem: () => {}, removeItem: () => {} }), assets: { all: () => [], has: () => false, load: () => Promise.reject(new Error('no pictures here')), release: () => {} } } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w) => { errors.push(w); }).registry;
  const plain = {} as never, places: PlaceDefinition[] = [
    ...[posco, library].map((q) => poscoLib(s, plain, q).place), ...[future, samsung].map((q) => skSamsung(s, plain, q).place), ...HALLS.map((q) => createHall(s, plain, q).place), ...HANA_SITES.map((q) => hanaSci(s, plain, q).place),
    ...ANAM_SITES.map((q) => anamInterior(s, plain, q, null).place), ...HOUSES.map((q) => createHouse(s, plain, q).place), ...HOSPITAL_SITES.map((q) => hospital(s, plain, q).place),
  ];
  for (const p of places) s.places.register(p);
  assertApart('rooms', Object.entries(PLACES).flatMap(([id, plan]) => { const f = frameOf(s.places.get(id)!, plan.ref)!; return plan.spots.map((q) => ({ id: q.id, at: inFrame(f, q.at[0], q.at[2]) })); }), 20);
  const npc = createNpcInteractions(s, { headless: true });
  await npc.init();
  assertApart('npc_interactions', npcInteractionsOf(s)!.indoor.resolvedSpots().map((q) => ({ id: q.id, at: [q.x, q.z] as const })), 12);
  npc.dispose();
  assert.deepEqual(errors, []);
});

const index = loadIndex(), layout = planLayout(index, STANDS.map((q) => [q.x, q.z] as const));

test('surroundings: starts and checkpoints are clear of trees, lamps, stalls and terraces', () => {
  const things = [...layout.trees.map((q) => ({ n: 'tree', x: q.x, z: q.z })), ...layout.props.map((q) => ({ n: q.kind as string, x: q.x, z: q.z })), ...[...STANDS, ...FRONT_STANDS].map((q) => ({ n: String(q.model), x: q.x, z: q.z }))];
  assert.ok(things.length > 5000);
  // The rings of the starts lie low, so no start stands on a pavement that is drawn higher than the ground.
  for (const c of COURSES) assert.equal(index.onSidewalk(...c.start), false, c.id);
  for (const c of COURSES) for (const [name, [x, z], least] of [['start', c.start, 2], ...c.checkpoints.map((q) => [q.name, q.at, 1.2] as const)] as const) {
    for (const t of things) assert.ok(Math.hypot(t.x - x, t.z - z) >= least, c.id + ' ' + name + ' stands in ' + t.n);
    for (const t of TERRACE_SITES) assert.ok(gap([x, z], [t.x, t.z]) >= 1 + Math.hypot(EXTENTS[t.kind].halfW, EXTENTS[t.kind].halfD), c.id + ' ' + name + ' stands in ' + t.id);
  }
});

// ---- the running game

/** Checks every number that reaches an AudioParam. */
function fakeAudio(time = 2) {
  const log = { starts: 0, peak: 0, bad: [] as string[], closed: 0, pitches: [] as number[] };
  const check = (op: string, v: number, t: number): void => { if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) log.bad.push([op, v, t].join(' ')); };
  const param = (level = false) => ({ setValueAtTime(v: number, t: number) { check('set', v, t); if (level) log.peak = Math.max(log.peak, v); else log.pitches.push(v); }, exponentialRampToValueAtTime(v: number, t: number) { check('exp', v, t); if (level) log.peak = Math.max(log.peak, v); } });
  const ctx = {
    currentTime: time, sampleRate: 48000, state: 'running', destination: {}, async resume() {}, async close() { log.closed++; },
    createOscillator: () => ({ type: 'sine', frequency: param(), connect() {}, start(t: number) { check('start', 0, t); log.starts++; }, stop(t: number) { check('stop', 0, t); } }), createGain: () => ({ gain: param(true), connect() {} }),
  };
  return { ctx: ctx as unknown as SynthAudioContext, log };
}

const games = new WeakMap<Services, Game>(), { script } = Game.prototype;
Game.prototype.script = function (this: Game, c): void { games.set(this.s, this); script.call(this, c); };

interface RigOptions { at?: CourseId; progress?: Record<string, number>; storage?: Map<string, string>; headless?: boolean; audio?: SynthAudioContext | null }
async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], [x, z] = courseOf(o.at ?? 'plaza_loop').start;
  const random = createRandom(11), input = createInput(), entities = createEntityStore(), environment = createEnvironment();
  const fail = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.stack : String(e))); };
  const events = createEventBus(fail), none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not here'); } }) as T;
  const save = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  const s = {
    world, physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events, input: input.port,
    assets: none('assets'), places: null, quality: createQuality('low'), save, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  if (save.read().status === 'empty') {
    save.write({
      version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 780, player: { position: { x, y: world.ground(x, z)!.y, z }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
      missions: Object.fromEntries([...content.missions, { id: 'opening' }].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])), collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
    });
  }
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s), club = createCampusRunningClub(s, { headless: o.headless ?? true, audioContext: o.audio ?? null });
  const modules: GameModule[] = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))), createCampusSports(s, { headless: true, audioContext: null }),
    createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), createCampusCodex(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }), createCampusShuttleTravel(s, { headless: true, audioContext: null }), club, player.module, cam.module,
  ];
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  await physics.init();
  for (const m of modules) if (m !== physics) await m.init();
  player.control.spawn({ x, y: world.ground(x, z)!.y + 0.02, z }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  loop.runTicks(3);
  const game = games.get(s)!;
  assert.ok(game, errors.join('\n'));
  // The street events come and go by chance and have tests of their own.
  directorOf(s)!.closed = () => 'season';
  environment.port.timeScale = 0;
  const run = (seconds: number): void => { loop.runTicks(Math.round(seconds * 60)); };
  const put = (gx: number, gz: number): void => {
    const p = { x: gx, y: world.ground(gx, gz)!.y + 0.02, z: gz };
    s.physics.character(entities.playerId)!.teleport(p, 0);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
  };
  const go = (gx: number, gz: number): void => { put(gx, gz); run(0.1); };
  const me = () => entities.get(entities.playerId)!, api = () => campusRunningClubOf(s)!;
  const press = (): void => { input.port.inject('interact', 1, 1); run(0.05); };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  let mission: string | null = null;
  const pretend = (id: string | null): void => { mission = id; Object.defineProperty(game.missions, 'running', { get: () => mission, configurable: true }); };
  const toasts: string[] = [], toast = game.voice.toast.bind(game.voice);
  game.voice.toast = (title, ...rest) => { toasts.push(title); toast(title, ...rest); };
  // The codex pays for places visited on the way, so only the money of the club is counted.
  let earned = 0;
  events.on('money.changed', (e) => { if (e.reason.startsWith('runclub:')) earned += e.delta; });
  run(0.1);
  return {
    s, game, input, loop, rig: cam.rig, storage, errors, club, modules, run, go, put, press, stored, pretend, me, toasts, player,
    get api() { return api(); },
    get earned() { return earned; },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    offers: (): string[] => game.sandbox.offers().actions.filter((a) => a.id.startsWith('runclub:')).map((a) => a.id),
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> { const r = await setup(o); try { await f(r); } finally { r.end(); } }
/** From the start with E to the start signal. */
function begin(r: Rig, id: CourseId): void {
  r.go(...courseOf(id).start);
  r.press();
  assert.equal(r.api.run?.course.id, id, 'no run: ' + r.api.blocked());
  while (r.api.run!.countdownS > 0) r.run(1 / 60);
}
/** Passes the rest of a course in the given time, by leaps that stay below what counts as being carried away. */
function finishIn(r: Rig, seconds: number): void {
  const run = r.api.run as { t: number } | null, { course } = r.api.run!;
  for (let i = r.api.run!.next; i < course.checkpoints.length; i++) {
    const to = course.checkpoints[i]!.at;
    for (;;) {
      const { x, z } = r.me().position, d = gap([x, z], to);
      if (d < 0.5) break;
      const step = Math.min(4, d), nx = x + ((to[0] - x) / d) * step, nz = z + ((to[1] - z) / d) * step;
      // Over the open middle of the plaza the ground is missing here; no leg needs it.
      r.put(nx, nz);
      r.loop.runTicks(1);
      assert.ok(r.api.run || i === course.checkpoints.length - 1, 'ended by ' + r.api.lastCancel);
      if (!r.api.run || r.api.run.next > i) break;
      if (i === course.checkpoints.length - 1) run!.t = seconds - 1 / 60;
    }
  }
}
function race(r: Rig, id: CourseId, seconds: number): void { begin(r, id); finishIn(r, seconds); assert.equal(r.api.run, null); assert.equal(r.api.receipt?.tenths, tenthsOf(seconds)); }

// ---- can the times be run

/** Terrain cells that the engine leaves open because an opening touches them, by the opening. */
function openCellAt(x: number, z: number): string | null {
  const t = world.terrain, ix = Math.floor((x - t.x0) / t.step), iz = Math.floor((z - t.z0) / t.step);
  return world.holes.find((q) => holeTouchesCell(t, ix, iz, q))?.id ?? null;
}
/** The station closes the open cells around its entrances with paving of its own, whose file is not part of the public code. Here they are closed along the terrain. */
function paveStation(s: Services): void {
  const t = world.terrain, vertices: number[] = [], indices: number[] = [];
  for (const hole of world.holes.filter((q) => q.id.startsWith('anam_exit'))) {
    const cell = (v: number, from: number): number => Math.floor((v - from) / t.step), xs = hole.ring.map((p) => p[0]), zs = hole.ring.map((p) => p[1]);
    for (let iz = cell(Math.min(...zs), t.z0) - 1; iz <= cell(Math.max(...zs), t.z0) + 1; iz++) for (let ix = cell(Math.min(...xs), t.x0) - 1; ix <= cell(Math.max(...xs), t.x0) + 1; ix++) {
      if (!holeTouchesCell(t, ix, iz, hole)) continue;
      const x = t.x0 + ix * t.step, z = t.z0 + iz * t.step, n = vertices.length / 3;
      for (const [px, pz] of [[x, z], [x + t.step, z], [x, z + t.step], [x + t.step, z + t.step]] as const) vertices.push(px, world.terrainHeight(px, pz), pz);
      indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
  }
  s.physics.addStatic('test paving', { shape: 'trimesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }, { x: 0, y: 0, z: 0 }, 0, 'stone');
}

test('openings: the courses only cross open terrain cells where the station lays its paving, at its second entrance', () => {
  for (const c of COURSES) {
    for (const [i, way] of legsOf(c).entries()) for (let k = 1; k < way.length; k++) {
      const a = way[k - 1]!, b = way[k]!, d = Math.hypot(b.x - a.x, b.z - a.z);
      for (let m = 0; m <= d; m += 0.25) {
        const x = a.x + ((b.x - a.x) * m) / (d || 1), z = a.z + ((b.z - a.z) * m) / (d || 1), cell = openCellAt(x, z);
        assert.ok(world.ground(x, z), c.id + ': no ground at ' + x + ', ' + z);
        if (cell) assert.deepEqual([c.id, i, cell], ['anam_street_run', 6, 'anam_exit2']);
      }
    }
    // The starts and checkpoints themselves stand on whole terrain.
    for (const [x, z] of [c.start, ...c.checkpoints.map((q) => q.at)]) for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) assert.equal(openCellAt(x + dx, z + dz), null, c.id + ' ' + x);
  }
});

/** Runs along the walking routes like a player who holds W, with or without Shift, between the trunks and posts of the real street. */
function runCourse(r: Rig, c: Course, sprint: boolean): { seconds: number; passed: string[]; fastest: number } {
  const trunks = new Grid(layout.trees), props = new Grid(layout.props.map((p, id) => ({ ...p, id, state: 'up' as const, since: 0, held: false }))), solids = new Solids(r.s, trunks, props);
  solids.update(...c.start);
  begin(r, c.id);
  const way = legsOf(c).flat(), passed: string[] = [];
  let i = 0, next = 0, fastest = 0, stuckS = 0, dodgeS = 0, side = 1, ticks = 0;
  while (r.api.run) {
    const { x, z } = r.me().position;
    solids.update(x, z);
    while (i < way.length - 1 && Math.hypot(way[i]!.x - x, way[i]!.z - z) < 1) i++;
    const to = way[i]!;
    r.rig.yaw = Math.atan2(x - to.x, z - to.z) + (dodgeS > 0 ? side * 1.1 : 0);
    r.s.input.inject('moveForward', 1, 1);
    if (sprint) r.s.input.inject('sprint', 1, 1);
    r.loop.runTicks(1);
    const p = r.me().position, moved = Math.hypot(p.x - x, p.z - z) * 60;
    fastest = Math.max(fastest, moved);
    dodgeS -= 1 / 60;
    stuckS = moved < 1.5 && ticks > 30 ? stuckS + 1 / 60 : 0;
    if (stuckS > 0.15) { stuckS = 0; dodgeS = 0.35; side = -side; }
    assert.equal(world.buildingAt(p.x, p.z), null, c.id + ' leads through a building');
    if (r.api.run && r.api.run.next > next) { passed.push(c.checkpoints[next]!.name); next = r.api.run.next; }
    assert.ok(++ticks < 60 * 240, c.id + ': stuck at ' + p.x.toFixed(1) + ', ' + p.z.toFixed(1));
  }
  solids.clear();
  assert.ok(r.api.receipt, c.id + ' ended by ' + r.api.lastCancel + ' at checkpoint ' + next);
  return { seconds: r.api.receipt!.tenths / 10, passed, fastest };
}

test('physics: sprinting along the routes earns three stars on every course, walking them earns one or two', async () => {
  const { walk, sprint } = CHARACTER_PROFILES.foot;
  assert.deepEqual([walk, sprint], [4.6, 7.2]);
  await withRig({}, (r) => {
    paveStation(r.s);
    for (const c of COURSES) {
      const fast = runCourse(r, c, true), slow = runCourse(r, c, false);
      assert.equal(fast.passed.length, c.checkpoints.length - 1);
      assert.ok(fast.fastest <= sprint + 0.6 && slow.fastest <= walk + 0.6, c.id + ': faster than legs: ' + fast.fastest + ', ' + slow.fastest);
      assert.equal(starsOf(c, tenthsOf(fast.seconds)), 3, c.id + ' sprinted in ' + fast.seconds + ' s');
      assert.ok([1, 2].includes(starsOf(c, tenthsOf(slow.seconds))), c.id + ' walked in ' + slow.seconds + ' s');
      // A slip on the way does not cost the gold at once.
      assert.ok(c.goldS - fast.seconds >= 2, c.id + ' leaves only ' + (c.goldS - fast.seconds).toFixed(1) + ' s');
      console.log(c.id + ': sprint ' + fast.seconds + ' s, walk ' + slow.seconds + ' s, targets ' + [c.goldS, c.silverS, c.bronzeS].join('/'));
    }
  });
});

/** Shortest way over any open ground between two places, on a grid of one metre: every short cut that a player could find. */
function openWayM(a: P2, b: P2): number {
  const pad = 60, x0 = Math.round(Math.min(a[0], b[0])) - pad, z0 = Math.round(Math.min(a[1], b[1])) - pad, w = Math.round(Math.max(a[0], b[0])) + pad - x0 + 1, n = w * (Math.round(Math.max(a[1], b[1])) + pad - z0 + 1);
  const cost = new Float64Array(n).fill(Infinity), high = new Float64Array(n).fill(-1e9), buckets: number[][] = [], end = (Math.round(b[1]) - z0) * w + Math.round(b[0]) - x0, begin = (Math.round(a[1]) - z0) * w + Math.round(a[0]) - x0;
  const y = (i: number): number => { if (high[i] === -1e9) { const x = (i % w) + x0, z = Math.floor(i / w) + z0, g = world.ground(x, z); high[i] = g && !world.buildingAt(x, z) ? g.y : NaN; } return high[i]!; };
  const steps = ([[1, 0], [0, 1], [1, 1], [1, -1], [1, 2], [2, 1], [1, -2], [2, -1]] as const).flatMap(([p, q]) => [[p, q], [-p, -q]] as const);
  cost[begin] = 0; buckets[0] = [begin];
  for (let k = 0; k < buckets.length; k++) for (const i of buckets[k] ?? []) {
    if (i === end) return cost[i]!;
    if (Math.floor(cost[i]! * 4) < k) continue;
    const px = i % w, pz = Math.floor(i / w);
    for (const [dx, dz] of steps) {
      if (px + dx < 0 || px + dx >= w || pz + dz < 0) continue;
      const j = i + dz * w + dx, flat = Math.hypot(dx, dz), up = y(j) - y(i);
      if (j >= n || !(Math.abs(up) <= flat)) continue;
      const c = cost[i]! + Math.hypot(flat, up);
      if (c < cost[j]! - 1e-9) { cost[j] = c; (buckets[Math.floor(c * 4)] ??= []).push(j); }
    }
  }
  return Infinity;
}

test('fairness: even with every short cut a walk is too slow for gold', () => {
  for (const c of COURSES) {
    const line = [c.start, ...c.checkpoints.map((q) => q.at)];
    // The rings count a little early, once on each side of a bend.
    const short = line.slice(1).reduce((s, q, i) => s + openWayM(line[i]!, q), 0) - CHECKPOINT_RADIUS_M;
    assert.ok(short <= c.lengthM && short > c.lengthM * 0.7, c.id + ': ' + short.toFixed(0) + ' m of ' + c.lengthM);
    assert.ok(short / CHARACTER_PROFILES.foot.walk > c.goldS, c.id + ' can be walked in ' + (short / CHARACTER_PROFILES.foot.walk).toFixed(1) + ' s');
  }
});

// ---- start and countdown

test('prompt: E offers the run within three metres of every start and nowhere else', async () => {
  await withRig({}, (r) => {
    for (const { id, start: [x, z] } of COURSES) {
      r.go(x, z);
      assert.deepEqual(r.s.hud.prompt, { key: 'E', text: PROMPT }, id);
      const open = (m: number): P2 => { const a = [...Array(16).keys()].map((k) => [x + Math.cos((k * Math.PI) / 8) * m, z + Math.sin((k * Math.PI) / 8) * m] as const).find(([px, pz]) => world.ground(px, pz)?.placeId === null && world.buildingAt(px, pz) === null); assert.ok(a, id); return a; };
      r.go(...open(2.9)); assert.deepEqual(r.offers(), ['runclub:' + id]);
      r.go(...open(3.15)); assert.deepEqual(r.offers(), [], id + ' reaches too far'); assert.notEqual(r.prompt(), PROMPT);
    }
    assert.equal(r.api.start('plaza_loop'), false, 'not from another place');
    // The map shows a start from farther away. Nearer, src/ui would lay its own disc over the ring.
    assert.ok(MARKER_FROM_M >= SEEN_M);
    const shown = (): string[] => r.s.hud.markers.filter((m) => m.id.startsWith('runclub:')).map((m) => m.id);
    r.go(-101.2, -74.8); assert.deepEqual(shown(), ['runclub:squirrel_trail', 'runclub:anam_street_run']); r.go(-113, -128.9); assert.deepEqual(shown(), ['runclub:squirrel_trail']);
  });
});

test('prompt: whatever else is offered on the same spot goes first', async () => {
  await withRig({}, (r) => {
    const { sandbox } = r.game, [x, z] = courseOf('plaza_loop').start, before = sandbox.offers;
    let shop = 0;
    r.club.reset!(1);
    // Below the layer of the club, where the other modules are.
    sandbox.offers = () => { const b = before.call(sandbox); return { ...b, actions: [{ id: 'shop', at: [x + 0.5, z], radius: 2, text: () => '가게', act: () => { shop++; } }, ...b.actions] }; };
    r.run(0.1);
    assert.equal(r.prompt(), '가게'); assert.deepEqual(r.offers(), []);
    r.press(); assert.equal(shop, 1); assert.equal(r.api.run, null);
  });
});

test('countdown: three beeps and a signal, the player stands, and the clock begins at the signal', async () => {
  const { ctx, log } = fakeAudio();
  await withRig({ audio: ctx }, (r) => {
    r.press();
    const run = r.api.run!, from = { ...r.me().position };
    assert.equal(run.course.id, 'plaza_loop'); assert.equal(log.starts, 1);
    assert.equal(r.game.body.frozen, true); assert.equal(r.prompt(), null, 'nothing asks for E');
    r.s.input.inject('moveForward', 1, 600);
    r.run(1); assert.equal(log.starts, 2); r.run(1); assert.equal(log.starts, 3);
    assert.equal(run.t, 0); near(r.me().position.x, from.x, 0.01, 'still at the start');
    let ticks = 0;
    while (run.countdownS > 0) { r.run(1 / 60); assert.ok(++ticks < 70); }
    assert.equal(log.starts, 5); assert.equal(r.game.body.frozen, false); assert.equal(r.me().authority, 'physics');
    r.run(1); near(run.t, 1, 0.02, 'the clock'); assert.ok(gap([r.me().position.x, r.me().position.z], [from.x, from.z]) > 2, 'the keys move the player');
  });
  assert.deepEqual(log.bad, []);
});

test('countdown: E does not get into a car that stands beside the start', async () => {
  await withRig({}, (r) => {
    const [x, z] = courseOf('plaza_loop').start;
    r.press(); r.game.body.spawnVehicle('hatchback', x + 1.9, z, 0);
    r.run(0.2); r.press();
    assert.equal(r.me().vehicle, null); assert.ok(r.api.run); assert.equal(r.prompt(), null);
  });
});

// ---- on the way

test('checkpoints: they only count in their order and only within the ring, and the map shows the next one', async () => {
  await withRig({}, (r) => {
    begin(r, 'plaza_loop');
    const { checkpoints } = courseOf('plaza_loop'), state = r.api.run as { next: number }, hud = r.s.hud;
    r.run(0.05);
    const labels = (): string[] => hud.markers.filter((m) => m.id.startsWith('runclub:')).map((m) => m.label);
    assert.deepEqual(labels(), [], 'the first one is near'); state.next = 4; r.run(0.05); assert.deepEqual(labels(), ['체크포인트 5/7 · SK미래관 서쪽']); state.next = 0; r.run(0.05);
    near(hud.route!.at(-1)!.x, checkpoints[0]!.at[0], 0.1, 'the route');
    // Towards the second one, past the first.
    const walkTo = ([tx, tz]: P2, stop: number): void => { for (;;) { const { x, z } = r.me().position, d = gap([x, z], [tx, tz]) - stop; if (Math.abs(d) < 0.01) return; const k = Math.sign(d) * Math.min(4, Math.abs(d)) / (d + stop); r.put(x + (tx - x) * k, z + (tz - z) * k); r.loop.runTicks(1); if (Math.abs(d) <= 4) return; } };
    walkTo(checkpoints[1]!.at, 0.3); assert.equal(state.next, 0, 'the second does not count before the first');
    walkTo(checkpoints[0]!.at, CHECKPOINT_RADIUS_M + 0.3); assert.equal(state.next, 0, 'beside the ring');
    walkTo(checkpoints[0]!.at, CHECKPOINT_RADIUS_M - 0.3); r.loop.runTicks(1); assert.equal(state.next, 1);
    r.run(0.05); near(hud.route!.at(-1)!.z, checkpoints[1]!.at[1], 0.1, 'the route goes on');
    // On another floor it would not count.
    assert.ok(FLOOR_M < 3);
  });
});

test('E: nobody else answers on the way, and all come back afterwards', async () => {
  await withRig({}, (r) => {
    begin(r, 'plaza_loop');
    assert.deepEqual(r.game.sandbox.offers().actions, []);
    // Another game that begins without E ends the run: never two at once.
    assert.equal(campusSportsOf(r.s)!.start('sprint'), true); r.run(0.05); assert.deepEqual([r.api.run, r.api.lastCancel], [null, 'event']); campusSportsOf(r.s)!.cancel(); r.run(0.1);
    r.go(...STOPS[0]!.at); assert.equal(r.prompt(), '고대 순환 셔틀 탑승');
    assert.equal(campusShuttleOf(r.s)!.open(), true); r.run(0.05); assert.equal(r.api.blocked(), 'event'); campusShuttleOf(r.s)!.close();
  });
});

type Case = readonly [why: string, on: () => void, off: () => void];
function casesOf(r: Rig): Record<string, Case> {
  const { s, game } = r, id = s.entities.playerId, seat = s.entities.spawn(EntityKind.Prop, { authority: 'script', position: { x: 0, y: 0, z: 0 } });
  const set = (f: (e: { vehicle: unknown; downedS: number }) => void): void => { s.entities.mutate(id, 'script', (e) => { f(e as never); }); };
  const own = (o: object, key: string, value: unknown): [() => void, () => void] => {
    const was = Object.getOwnPropertyDescriptor(o, key);
    return [() => { Object.defineProperty(o, key, { get: () => value, configurable: true }); }, () => { if (was) Object.defineProperty(o, key, was); else delete (o as Record<string, unknown>)[key]; }];
  };
  return {
    mission: ['mission', () => { r.pretend('race'); }, () => { r.pretend(null); }],
    chase: ['pursuit', () => { game.warning.add('theft', 30, game.timeS + 100); }, () => { game.warning.reset(0); }],
    vehicle: ['vehicle', () => { set((e) => { e.vehicle = seat; }); }, () => { set((e) => { e.vehicle = null; }); }],
    fall: ['downed', () => { set((e) => { e.downedS = 5; }); }, () => { set((e) => { e.downedS = 0; }); }],
    event: ['event', ...own(directorOf(s)!, 'current', {})], ku: ['event', ...own(kuManagerOf(s)!, 'active', {})], sports: ['event', ...own(campusSportsOf(s)!, 'active', 'hoops')],
    talk: ['event', ...own(npcInteractionsOf(s)!.talk, 'activeSession', {})], job: ['event', ...own(campusJobsOf(s)!.jobs, 'routine', { kind: 'none' })], shuttle: ['event', ...own(campusShuttleOf(s)!, 'phase', { kind: 'map' })],
    bench: ['event', ...own(worldInteractionsOf(s)!.seats, 'sitting', true)],
    codex: ['layer', () => { campusCodexOf(s)!.api.open(); }, () => { campusCodexOf(s)!.api.close(); }],
    paused: ['menu', () => { s.hud.screen = 'paused'; }, () => { s.hud.screen = 'playing'; }], map: ['menu', () => { s.hud.screen = 'map'; }, () => { s.hud.screen = 'playing'; }], phone: ['menu', () => { s.hud.screen = 'phone'; }, () => { s.hud.screen = 'playing'; }],
  };
}
const tickOnly = (r: Rig): void => { r.club.tick!.script!({ tick: 0, dt: 1 / 60, timeS: 0 }); };

test('guards: no prompt and no start in a mission, a chase, a vehicle, a fall, another minigame, a drawer or a menu', async () => {
  await withRig({}, (r) => {
    for (const [name, [why, on, off]] of Object.entries(casesOf(r))) {
      assert.equal(r.api.blocked(), null, 'before ' + name);
      on();
      assert.equal(r.api.blocked(), why, name); assert.equal(r.api.start('plaza_loop'), false, name); assert.deepEqual(r.offers(), [], name);
      off();
    }
    r.game.body.freeze(); assert.equal(r.api.start('plaza_loop'), false, 'held by somebody else'); assert.deepEqual(r.offers(), []); r.game.body.unfreeze();
    assert.equal(r.api.start('plaza_loop'), true); assert.equal(r.api.start('plaza_loop'), false, 'one at a time');
  });
});

test('guards: the same things end a run, in the countdown and on the way, and free the player without pay or record', async () => {
  await withRig({}, (r) => {
    const cases = casesOf(r);
    for (const [name, [why, on, off]] of Object.entries(cases)) for (const waiting of [true, false]) if (name !== 'event') {
      assert.equal(r.api.start('plaza_loop'), true, name);
      if (!waiting) (r.api.run as { countdownS: number }).countdownS = 0.001;
      tickOnly(r); assert.ok(r.api.run, name);
      on(); tickOnly(r);
      assert.equal(r.api.run, null, name + ' ends the run'); assert.equal(r.api.lastCancel, why, name); assert.equal(r.game.body.frozen, false, name); assert.equal(r.api.receipt, null);
      off();
    }
    assert.equal(r.game.g.money, 1000); assert.equal(r.api.best('plaza_loop'), null); assert.ok(!Object.keys(r.game.g.progress).some((k) => k.startsWith('runclub.')));
    assert.ok(r.toasts.includes('중앙광장·본관 크림슨 루프'));
  });
});

test('guards: being carried away, giving up, a time without end and a reset end a run, too', async () => {
  await withRig({}, (r) => {
    begin(r, 'plaza_loop'); r.go(...courseOf('anam_street_run').start); assert.deepEqual([r.api.run, r.api.lastCancel], [null, 'moved']);
    begin(r, 'plaza_loop'); assert.equal(r.api.cancel(), true); assert.equal(r.api.lastCancel, 'quit'); assert.equal(r.api.cancel(), false);
    begin(r, 'plaza_loop'); (r.api.run as { t: number }).t = courseOf('plaza_loop').bronzeS * LIMIT_SHARE - 0.01; r.run(0.05); assert.equal(r.api.lastCancel, 'timeout');
    r.go(...courseOf('plaza_loop').start); r.press(); assert.equal(r.game.body.frozen, true); r.club.reset!(1); assert.equal(r.game.body.frozen, false); assert.equal(r.api.run, null);
    r.run(0.1); assert.equal(r.prompt(), PROMPT, 'offered again'); assert.equal(r.offers().length, 1);
  });
});

test('street events: one that begins by itself beside the runner holds up a start, but does not cost a run', async () => {
  await withRig({}, (r) => {
    const street = directorOf(r.s)!, thief = (street as unknown as { catalog: { events: Parameters<typeof street.begin>[0][] } }).catalog.events.find((e) => e.id === 'cp-acorn-thief')!;
    begin(r, 'plaza_loop');
    street.begin(thief).engage(); r.run(0.5);
    assert.ok(street.current); assert.ok(r.api.run, 'ended by ' + r.api.lastCancel); assert.equal(r.api.blocked(), null);
    r.api.cancel(); r.run(0.1); assert.equal(r.api.blocked(), 'event'); assert.deepEqual(r.offers(), []);
    street.clear(); r.run(0.1); assert.equal(r.api.blocked(), null);
  });
});

test('vehicle: getting into a real car on the way ends the run', async () => {
  await withRig({}, (r) => {
    begin(r, 'plaza_loop');
    const { x, z } = r.me().position;
    r.game.body.spawnVehicle('hatchback', x + 1.9, z, 0); r.run(0.2); r.press(); r.run(0.1);
    assert.notEqual(r.me().vehicle, null); assert.deepEqual([r.api.run, r.api.lastCancel], [null, 'vehicle']);
  });
});

// ---- result, pay and save

test('pay: stars by time, and later only the difference to the best run', async () => {
  await withRig({}, (r) => {
    const c = courseOf('plaza_loop'), runs: [number, number, number, number, boolean][] = [
      // seconds, stars, paid, best in tenths, new best
      [c.bronzeS + 2, 0, 0, tenthsOf(c.bronzeS + 2), true], [c.bronzeS - 1, 1, 1500, tenthsOf(c.bronzeS - 1), true], [c.bronzeS - 0.5, 1, 0, tenthsOf(c.bronzeS - 1), false], [c.silverS - 0.3, 2, 1500, tenthsOf(c.silverS - 0.3), true],
      [c.bronzeS, 1, 0, tenthsOf(c.silverS - 0.3), false], [c.goldS, 3, 2000, c.goldS * 10, true], [54.3, 3, 0, 543, true],
    ];
    for (const [seconds, stars, paid, best, newBest] of runs) {
      const before = r.earned;
      race(r, c.id, seconds);
      const { course: _, ...slip } = r.api.receipt!;
      assert.deepEqual(slip, { tenths: tenthsOf(seconds), stars, best, newBest, paid, bonus: 0, total: starsOf(c, best) }, seconds + ' s');
      r.loop.runTicks(1); assert.equal(r.earned - before, paid); assert.equal(r.api.best(c.id), best);
      const saved = r.stored(); assert.equal(saved.progress['runclub.plaza_loop'], best); assert.ok(saved.player.money >= 1000 + r.earned, 'the money is saved with the time');
    }
    assert.equal(r.earned, 5000, 'five thousand for a course altogether');
    assert.equal(r.stored().progress['runclub.plaza_loop'], 543, '54.3 s');
    r.run(RESULT_S + 0.1); assert.equal(r.api.receipt, null, 'the result goes away');
  });
});

test('pay: a first run with three stars gets everything at once', async () => {
  await withRig({ at: 'squirrel_trail' }, (r) => { race(r, 'squirrel_trail', 70); r.loop.runTicks(1); assert.equal(r.earned, 5000); assert.equal(r.api.receipt!.paid, 5000); });
});

test('nine stars: ten thousand and the title once, also after loading', async () => {
  const storage = new Map<string, string>(), count = (r: Rig): number => r.toasts.filter((t) => t === ACE_TITLE).length;
  await withRig({ storage }, (r) => {
    race(r, 'squirrel_trail', 70); race(r, 'plaza_loop', courseOf('plaza_loop').goldS + 1);
    race(r, 'anam_street_run', 90); assert.equal(r.api.totalStars, 8); assert.equal(count(r), 0); assert.equal(r.stored().progress['runclub.complete'], undefined);
    r.run(0.05); const before = r.earned;
    race(r, 'plaza_loop', 66); assert.deepEqual([r.api.receipt!.paid, r.api.receipt!.bonus, r.api.receipt!.total], [2000, 10_000, 9]);
    r.loop.runTicks(1); assert.equal(r.earned - before, 12_000); assert.equal(count(r), 1); assert.equal(r.stored().progress['runclub.complete'], 1);
    race(r, 'plaza_loop', 60); assert.equal(r.api.receipt!.bonus, 0); assert.equal(count(r), 1); r.run(0.05); assert.equal(r.earned, 3 * 5000 + 10_000);
  });
  await withRig({ storage }, (r) => {
    assert.equal(load(r.s.save).status, 'loaded'); assert.deepEqual(COURSES.map((c) => r.api.best(c.id)), [600, 700, 900]); assert.equal(r.api.totalStars, 9);
    race(r, 'plaza_loop', 59); assert.equal(count(r), 0); assert.equal(r.api.receipt!.paid + r.api.receipt!.bonus, 0);
  });
});

// ---- marks on the ground

test('rings: two instanced draw calls at most, no light, shadow or collider, and nothing beyond 120 m', async () => {
  await withRig({}, (r) => {
    const { rings } = r.api, meshes = rings.root.children as InstancedMesh[], look = (x: number, z: number, dt = 1 / 60): void => { r.s.camera.position.set(x, 900, z); rings.frame(dt, r.api.run); };
    assert.deepEqual([meshes.length, MAX_DRAW_CALLS], [2, 2]);
    for (const m of meshes) { assert.ok(m instanceof InstancedMesh); assert.deepEqual([m.castShadow, m.receiveShadow, (m.material as MeshBasicMaterial).depthWrite, (m.material as MeshBasicMaterial).forceSinglePass], [false, false, false, true]); m.geometry.computeBoundingBox(); assert.ok(m.geometry.boundingBox!.max.x <= RING_RADIUS_M + 1e-6); }
    rings.root.traverse((o) => { assert.ok(!(o instanceof Light)); });
    for (const f of readdirSync(root + 'src/gameplay/campus_running_club')) assert.doesNotMatch(source('src/gameplay/campus_running_club/' + f), /addStatic|addDynamic|addProxy|PointLight|SpotLight/, f);
    const place = (m: InstancedMesh, i = 0): Vector3 => { const a = new Matrix4(); m.getMatrixAt(i, a); return new Vector3().setFromMatrixPosition(a); };
    for (const { start: [x, z] } of COURSES) {
      look(x + CULL_M - 0.5, z); assert.ok(rings.starts.visible && rings.starts.count >= 1, 'the height of the camera does not count');
      assert.ok([...Array(rings.starts.count).keys()].some((i) => { const p = place(rings.starts, i); return Math.hypot(p.x - x, p.z - z) < 0.01 && Math.abs(p.y - world.ground(x, z)!.y) < 0.1; }));
      const n = rings.starts.count; look(x + CULL_M + 0.5, z); assert.ok(rings.starts.count < n || !rings.starts.visible);
    }
    look(3000, 3000, NaN); assert.equal(rings.drawCalls, 0);
    r.press();
    for (const [i, { at: [x, z] }] of courseOf('plaza_loop').checkpoints.entries()) {
      (r.api.run as { next: number }).next = i; look(x, z, NaN); assert.equal(rings.drawCalls, 1, 'the starts are hidden during a run');
      const p = place(rings.goal); near(p.x, x, 0.01, 'x'); near(p.z, z, 0.01, 'z'); const lift = p.y - world.ground(x, z)!.y; assert.ok(lift > 0.13 && lift < 0.4, 'over the ground by ' + lift); assert.ok([...rings.goal.instanceMatrix.array].every(Number.isFinite));
      // No bump of the ground comes through the ring.
      const a = new Matrix4(); rings.goal.getMatrixAt(0, a);
      for (let k = 0; k < 16; k++) { const q = new Vector3(Math.cos((k * Math.PI) / 8) * RING_RADIUS_M, 0, Math.sin((k * Math.PI) / 8) * RING_RADIUS_M).applyMatrix4(a); assert.ok(q.y > world.ground(q.x, q.z)!.y + KERB_HEIGHT + 0.02, 'checkpoint ' + (i + 1) + ' sinks in'); }
      look(x, z + CULL_M + 0.5); assert.equal(rings.drawCalls, 0); look(x, z + CULL_M - 0.5); assert.equal(rings.drawCalls, 1);
    }
  });
});

test('rings: a frame makes no objects, and dispose may come twice', async () => {
  await withRig({}, (r) => {
    const { rings } = r.api, objects = r.s.scene.children.length;
    r.press(); r.s.camera.position.set(...[courseOf('plaza_loop').start[0], 20, courseOf('plaza_loop').start[1]] as [number, number, number]);
    rings.frame(0.016, r.api.run);
    const { version } = rings.starts.instanceMatrix, { array } = rings.goal.instanceMatrix;
    const { run } = r.api, grown = (now: typeof run): number => {
      for (let i = 0; i < 20_000; i++) rings.frame(0.016, now);
      // The garbage collector may clear up in the middle of a stretch and hide what it cost, so the middle one of nine counts.
      return [...Array(9).keys()].map(() => {
        const heap = process.memoryUsage().heapUsed;
        for (let i = 0; i < 20_000; i++) rings.frame(0.016, now);
        return process.memoryUsage().heapUsed - heap;
      }).sort((a, b) => a - b)[4]!;
    };
    // One object of 16 bytes in every frame would be 320 000 bytes.
    assert.ok(grown(run) < 100_000, 'a frame of a run makes objects');
    assert.equal(rings.starts.instanceMatrix.version, version, 'the starts are not sent again'); assert.equal(rings.goal.instanceMatrix.array, array);
    assert.ok(grown(null) < 100_000, 'a frame between two runs makes objects');
    let freed = 0; for (const m of [rings.starts, rings.goal]) m.geometry.addEventListener('dispose', () => { freed++; });
    r.club.dispose(); r.club.dispose(); rings.dispose(); rings.frame(0.016, null);
    assert.equal(freed, 2); assert.equal(rings.drawCalls, 0); assert.equal(r.s.scene.children.length, objects - 1); assert.equal(campusRunningClubOf(r.s), null); assert.deepEqual(r.offers(), []); assert.equal(r.game.body.frozen, false);
  });
});

// ---- sound

const all = (a: RunSynth): void => { a.count(); a.go(); for (let i = 1; i <= 8; i++) a.pass(i, 8); for (const n of [0, 1, 2, 3]) a.finish(n); };

test('sound: beeps, rising chimes and a fanfare at the volume of the player, with numbers Web Audio accepts', () => {
  const was = { ...settings.now };
  try {
    settings.set('master', 1); settings.set('effects', 1);
    const loud = fakeAudio(); all(new RunSynth(loud.ctx)); assert.deepEqual(loud.log.bad, []);
    const chimes = [1, 2, 3, 4, 5, 6, 7].map((n) => { const a = fakeAudio(); new RunSynth(a.ctx).pass(n, 9); return a.log.pitches[0]!; }); assert.deepEqual(chimes, [...chimes].sort((a, b) => a - b)); assert.equal(new Set(chimes).size, 7);
    const parts = [1, 3].map((n) => { const a = fakeAudio(); new RunSynth(a.ctx).finish(n); return a.log.starts; }); assert.ok(parts[1]! > parts[0]!);
    settings.set('master', 0.5); const soft = fakeAudio(); all(new RunSynth(soft.ctx)); near(soft.log.peak, loud.log.peak / 2, 1e-6, 'half as loud');
    settings.set('master', 1); settings.set('effects', 0); const mute = fakeAudio(); all(new RunSynth(mute.ctx)); assert.equal(mute.log.starts, 0);
    settings.set('effects', 1);
    for (const t of [NaN, Infinity, -3]) { const odd = fakeAudio(t), a = new RunSynth(odd.ctx); all(a); a.pass(NaN, NaN); a.finish(NaN); assert.deepEqual(odd.log.bad, [], String(t)); }
  } finally { for (const k of ['master', 'effects'] as const) settings.set(k, was[k]); }
});

test('sound: silence without Web Audio, and a context of others stays open', () => {
  assert.equal(typeof globalThis.AudioContext, 'undefined');
  for (const none of [new RunSynth(), new RunSynth(null)]) { all(none); none.dispose(); none.dispose(); all(none); }
  const { ctx, log } = fakeAudio(), a = new RunSynth(ctx); a.dispose(); all(a); assert.deepEqual([log.closed, log.starts], [0, 0]);
});

// ---- the page

test('style: every rule starts at :where(.crc-root), in crimson #8b0029, ivory #f7f4ee and ink #1a1715', () => {
  const selectors = [...CAMPUS_RUNNING_CLUB_CSS.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim());
  assert.ok(selectors.length > 20);
  for (const q of selectors) assert.ok(q.startsWith(':where(.crc-root)'), q);
  for (const c of ['#8b0029', '#f7f4ee', '#1a1715']) assert.ok(CAMPUS_RUNNING_CLUB_CSS.includes(c), c);
  assert.deepEqual([CRIMSON, IVORY], [0x8b0029, 0xf7f4ee]); assert.ok(GOLD > 0);
  assert.doesNotMatch(CAMPUS_RUNNING_CLUB_CSS, /!important/);
});

test('layout: the card keeps clear of the boxes measured in Chromium at 1280x720 and 1920x1080', () => {
  const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
  const screens: [number, number, number, number, Box[]][] = [
    [1280, 720, 435, 112, [box(23, 23, 368, 79), box(497, 23, 783, 107), box(927, 23, 1257, 210), box(23, 131, 368, 185), box(1107, 157, 1260, 247), box(409, 77, 871, 123)]],
    [1920, 1080, 523, 134, [box(27, 27, 442, 95), box(789, 27, 1131, 129), box(1496, 27, 1893, 251), box(1737, 257, 1898, 347), box(708, 86, 1212, 132)]],
  ];
  for (const [w, h, cw, ch, boxes] of screens) {
    const top = placeCard(cw, ch, w, h, boxes), left = (w - cw) / 2;
    for (const b of boxes) assert.ok(b.right <= left || b.left >= left + cw || b.bottom <= top || b.top >= top + ch, w + ': ' + JSON.stringify(b));
    assert.ok(top + ch < h * 0.42, 'the runner stays in sight');
    assert.equal(placeCard(cw, ch, w, h, []), 24, 'at the top when nothing is there');
  }
  assert.equal(placeCard(400, 100, 1280, 720, [box(0, 0, 1280, 500)]), 24, 'without any room it stays'); assert.equal(GAP_PX, 10);
});

/** As much of a page as the view uses. */
class FakeElement extends EventTarget {
  readonly children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly attributes: Record<string, string> = {}; readonly tag: string;
  readonly style: Record<string, string> = {}; parent: FakeElement | null = null; hidden = false;
  readonly classList = { toggle: (c: string, on: boolean) => { this.attributes.class = [...this.classes.filter((q) => q !== '' && q !== c), ...(on ? [c] : [])].join(' '); } };
  constructor(tag: string) { super(); this.tag = tag; }
  get classes(): string[] { return (this.attributes.class ?? '').split(' '); }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  remove(): void { const l = this.parent?.children; if (l) l.splice(l.indexOf(this), 1); this.parent = null; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 435, bottom: 112, width: 435, height: 112 }; }
  get text(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.text)).join(''); }
  set textContent(v: string) { this.children.splice(0, this.children.length, v); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(c.classes.includes(cls) ? [c] : []), ...c.all(cls)])); }
}
function fakePage() {
  const names = ['document', 'window', 'getComputedStyle', 'innerWidth', 'innerHeight'] as const, had = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n)), state = { drawer: false, others: [] as object[], listeners: 0 }, head = new FakeElement('head'), host = new FakeElement('div');
  const page = Object.assign(new EventTarget(), {
    head, body: host, pointerLockElement: null as object | null, createElement: (t: string) => new FakeElement(t), createElementNS: (_: string, t: string) => new FakeElement(t), hasFocus: () => true,
    getElementById: (id: string) => (id === 'ui' ? host : null), querySelector: () => (state.drawer ? host : null), querySelectorAll: () => state.others,
  });
  const win = new EventTarget();
  for (const target of [win, page as EventTarget]) {
    const add = target.addEventListener.bind(target), remove = target.removeEventListener.bind(target);
    target.addEventListener = (...a: Parameters<typeof add>) => { state.listeners++; add(...a); };
    target.removeEventListener = (...a: Parameters<typeof remove>) => { state.listeners--; remove(...a); };
  }
  const values: unknown[] = [page, win, () => ({ visibility: 'visible', opacity: '1' }), 1280, 720];
  names.forEach((n, i) => { Object.defineProperty(globalThis, n, { value: values[i], configurable: true, writable: true }); });
  const press = (code: string): Event => { const e = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false }); win.dispatchEvent(e); return e; };
  return { page, head, host, state, win, press, restore(): void { names.forEach((n, i) => { const d = had[i]; if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }); } };
}

test('page: countdown, clock, checkpoint and targets, Escape and the lost mouse give up, the result, and nothing left', async () => {
  await withRig({ headless: false }, async (r) => {
    const p = fakePage(), c = courseOf('plaza_loop'), draw = (dt = 1 / 60): void => { r.club.frame!.ui!({ frameDt: dt, alpha: 1, tick: 0 }); }, text = (cls: string): string => p.host.all(cls).map((e) => e.text).join('|');
    try {
      await r.club.init(); r.run(0.1); draw();
      let keys = 0, locks = 0; p.win.addEventListener('keydown', () => { keys++; }); p.page.addEventListener('pointerlockchange', () => { locks++; });
      assert.equal(p.host.children.length, 0, 'nothing before the first run'); p.press('Escape'); assert.equal(keys, 1, 'Escape belongs to the menu');
      r.press(); draw();
      assert.equal(text('crc-clock'), '3'); assert.equal(text('crc-line'), '체크포인트 1/7 · 본관 동쪽 뜰'); assert.equal(text('crc-goals'), '★★★1:08.0★★1:20.0★1:38.0'); assert.equal(text('crc-head'), '중앙광장·본관 크림슨 루프[Esc] 포기');
      r.run(1); draw(); assert.equal(text('crc-clock'), '2'); while (r.api.run!.countdownS > 0) r.run(1 / 60); draw(); assert.equal(text('crc-clock'), '출발!');
      const run = r.api.run as { t: number; next: number }; run.t = 65.43; run.next = 2; draw();
      assert.equal(text('crc-clock'), '1:05.4'); assert.match(text('crc-line'), /^체크포인트 3\/7/); assert.equal(p.host.all('on').length, 2, 'two pips'); assert.equal(p.host.all('gone').length, 0);
      run.t = 80.2; draw(); assert.equal(p.host.all('gone').length, 2, 'two targets are gone');
      // It makes room for a notice of the phone within 0.2 seconds, and at once after a change of the window.
      const card = p.host.all('crc-card')[0]!, notice = (bottom: number): void => { p.state.others = [{ getBoundingClientRect: () => ({ left: 456, top: 78, right: 823, bottom, width: 367, height: bottom - 78 }) }]; };
      draw(0.2); assert.equal(card.style.top, '24px'); notice(124); draw(0.1); assert.equal(card.style.top, '24px'); draw(0.11); assert.equal(card.style.top, '134px');
      notice(150); (globalThis as { innerWidth: number }).innerWidth = 1300; draw(0.001); assert.equal(card.style.top, '160px'); p.state.others = [];
      const other = p.press('KeyW'); assert.equal(other.defaultPrevented, false); assert.equal(keys, 2);
      assert.equal(p.press('Escape').defaultPrevented, true); assert.equal(keys, 2, 'the menu does not open'); assert.equal(r.api.lastCancel, 'quit'); draw(); assert.equal(p.host.children.length, 0);
      begin(r, 'plaza_loop'); p.page.dispatchEvent(new Event('pointerlockchange')); assert.equal(locks, 0); assert.deepEqual([r.api.run, r.api.lastCancel], [null, 'quit']);
      r.go(...c.start); r.press(); p.state.drawer = true; r.run(0.05); assert.equal(r.api.lastCancel, 'layer'); assert.deepEqual(r.offers(), []); p.state.drawer = false;
      race(r, 'plaza_loop', 66.6); draw();
      assert.equal(text('crc-clock'), '1:06.6'); assert.equal(text('crc-stars'), '★★★'); assert.equal(text('crc-line'), '최고 기록 · 목표 달성'); assert.equal(text('crc-foot'), '모은 별 3/9+₩5,000'); assert.equal(p.press('Escape').defaultPrevented, false);
      p.state.drawer = true; draw(); assert.equal(p.host.all('crc-root')[0]!.hidden, true, 'not over the drawer or a photo'); p.state.drawer = false; draw(); assert.equal(p.host.all('crc-root')[0]!.hidden, false);
      r.run(RESULT_S + 0.1); draw(); assert.equal(p.host.children.length, 0);
      // The two that are left belong to this test.
      r.club.dispose(); r.club.dispose(); assert.equal(p.state.listeners, 2); assert.equal(p.head.children.length, 0); const n = keys; p.press('Escape'); assert.equal(keys, n + 1);
      await r.club.init(); r.go(...c.start); assert.equal(r.prompt(), PROMPT, 'it can start again'); r.club.dispose();
    } finally { p.restore(); }
  });
});

test('wiring: the patch adds one import and one entry between campusShuttleTravel and city, and fits src/app/modules.ts', () => {
  const name = 'patches/w16_campus_running_club_wiring.patch', patch = source(name), modules = source('src/app/modules.ts');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1)), added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as campusRunningClub } from '../gameplay/campus_running_club/module.ts';");
  assert.equal(added[1], removed[0]!.replace('campusShuttleTravel, city,', 'campusShuttleTravel, campusRunningClub, city,'));
  if (modules.includes(added[0]!)) assert.match(modules, /^export const MODULES.*campusShuttleTravel, (?:\w+, )*campusRunningClub, (?:\w+, )*city, campus, /m);
  else execFileSync('git', ['apply', '--check', name], { cwd: root, stdio: 'pipe' });
});

after(() => { Game.prototype.script = script; });
