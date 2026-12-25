/**
 * Campus shuttle on the real map with the real physics, camera and Game: where the stops are, who may board, what a ride does and leaves
 * behind, the page, the sound, the marks on the ground and the wiring patch.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { InstancedMesh, Light, PerspectiveCamera, Scene } from 'three/webgpu';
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
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { campusJobsOf, createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import {
  aimCamera, ARRIVAL_LIFT_M, BOARD_RADIUS_M, CAMPUS_SHUTTLE_CSS, campusShuttleOf, CARD_S, cardText, CELEBRATIONS, createCampusShuttleTravel, CRIMSON, CULL_M, GAP_PX, IVORY, LOOP,
  MAX_DRAW_CALLS, MIN_SPOT_GAP_M, PLAN, placeMap, PROMPT, RIDES_KEY, ridesOf, REVEAL_MAX_S, rideMinutes, RING_RADIUS_M, ShuttleSynth, STOPS,
} from '../../src/gameplay/campus_shuttle_travel/index.ts';
import type { Box, ShuttleStop, SynthAudioContext } from '../../src/gameplay/campus_shuttle_travel/index.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { SPORT_SPOTS, SPRINT } from '../../src/gameplay/campus_sports/catalog.ts';
import { campusSportsOf, createCampusSports } from '../../src/gameplay/campus_sports/module.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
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
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { createLandmark as anamInterior } from '../../src/places/anam_interiors/place.ts';
import { SITES as ANAM_SITES } from '../../src/places/anam_interiors/sites.ts';
import { createHouse, HOUSES } from '../../src/places/beophu_district/houses.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { BOARDS as SIGN_BOARDS } from '../../src/places/anam_signage_craft/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { CHEER_SPOT, GARLAND_SPANS } from '../../src/places/campus_festival/sites.ts';
import { STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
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
import { planLayout } from '../../src/places/world_impacts/layout.ts';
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
const stopOf = (id: ShuttleStop['id']): ShuttleStop => STOPS.find((q) => q.id === id)!;
const gap = (a: readonly [number, number], b: readonly [number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const near = (a: number, b: number, by: number, what: string): void => { assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b); };

// ---- where the stops are

type P2 = readonly [number, number];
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
/** Metres to the kerb of the nearest carriageway, and the point of its centreline. Negative on the road. */
function kerbGap(x: number, z: number): { d: number; x: number; z: number } {
  let best = { d: Infinity, x: 0, z: 0 };
  for (const r of world.roads) {
    if (['footway', 'sidewalk', 'crossing', 'steps', 'path', 'pedestrian', 'corridor', 'cycleway'].includes(r.kind)) continue;
    for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1]!, b = r.points[i]!, dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))), px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(px - x, pz - z) - r.width / 2;
      if (d < best.d) best = { d, x: px, z: pz };
    }
  }
  return best;
}

test('catalog: the six stops in the order of the keys, one loop through all of them', () => {
  assert.deepEqual(STOPS.map((q) => q.id), ['main_gate', 'central_plaza', 'anam_station', 'hana_square', 'hospital', 'law_back']);
  assert.deepEqual([...LOOP].sort(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual([BOARD_RADIUS_M, MIN_SPOT_GAP_M, CARD_S, RIDES_KEY, PROMPT], [3, 3.5, 0.45, 'shuttle.rides', '고대 순환 셔틀 탑승']);
  assert.deepEqual(Object.keys(CELEBRATIONS), ['1', '5']);
  // Near the places the stops are named after.
  const marks: Record<ShuttleStop['id'], [number, number, number]> = { main_gate: [0, 0, 40], central_plaza: [-160, -140, 50], anam_station: [-391.33, 227.38, 40], hana_square: [-675, 344, 45], hospital: [-700, 134, 70], law_back: [-100.3, -329.3, 70] };
  for (const q of STOPS) { const [x, z, r] = marks[q.id]; assert.ok(gap(q.at, [x, z]) <= r, q.id); }
  for (const a of STOPS) for (const b of STOPS) if (a !== b) { const m = rideMinutes(a, b); assert.ok(Number.isInteger(m) && m >= 3 && m <= 5 && m === rideMinutes(b, a), a.id + ' to ' + b.id + ': ' + m); assert.ok(gap(a.at, b.at) > 50); }
  assert.deepEqual([undefined, NaN, -2, Infinity, 4.7, 5].map(ridesOf), [0, 0, 0, 0, 4, 5]);
});

test('world.json: every stop is level paving, off buildings, carriageways and terrain holes', () => {
  for (const { id, at: [x, z] } of STOPS) {
    const g = world.ground(x, z)!;
    assert.ok(g && g.placeId === null && ['sidewalk', 'stone'].includes(g.surface), id + ' stands on ' + g?.surface);
    assert.ok(g.normal.y > 0.99, id + ' slopes');
    assert.equal(world.buildingAt(x, z), null, id);
    const wall = buildingGap(x, z), kerb = kerbGap(x, z).d, hole = Math.min(...world.holes.map((q) => ringGap(x, z, q.ring)));
    assert.ok(wall >= RING_RADIUS_M, id + ' is ' + wall.toFixed(2) + ' m from a wall');
    assert.ok(kerb >= RING_RADIUS_M, id + ' is ' + kerb.toFixed(2) + ' m from a carriageway');
    assert.ok(hole >= 4, id + ' is ' + hole.toFixed(2) + ' m from a hole');
    // The whole ring lies on one plane.
    for (let a = 0; a < 16; a++) {
      const dx = Math.cos((a * Math.PI) / 8) * RING_RADIUS_M, dz = Math.sin((a * Math.PI) / 8) * RING_RADIUS_M, q = world.ground(x + dx, z + dz)!;
      assert.ok(Math.abs(q.y - (g.y - (g.normal.x * dx + g.normal.z * dz) / g.normal.y)) < 0.045, id + ': the ring cuts the ground');
    }
  }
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
  for (const q of STOPS) for (const e of spots) { const d = gap(q.at, e.at); assert.ok(d >= MIN_SPOT_GAP_M, q.id + ' is ' + d.toFixed(2) + ' m from ' + name + ' ' + e.id); }
}

test('E spots: at least 3.5 m from every one outdoors', () => {
  const from = (f: (out: Spot[]) => void): Spot[] => { const out: Spot[] = []; f(out); return out; };
  assertApart('map', from((o) => { everyAt(readJson('map'), 'map', o); }), 100);
  assertApart('activities', from((o) => { everyAt(readJson('activities'), 'activities', o); }), 10);
  assertApart('missions', from((o) => { for (const m of missionFiles) everyAt(m.data, m.file, o); }), 300);
  assertApart('ku_activities', from((o) => { everyAt(readJson('ku_activities'), 'ku', o); }), 5);
  assertApart('dynamic_events', from((o) => { everyAt(readJson('events/world_events'), 'events', o); }), 60);
  assertApart('world_interactions', allInteractionPoints(), 60);
  assertApart('campus_jobs', [...JOB_SPOTS, ...PRESS_SITES], 11);
  assertApart('campus_sports', [...SPORT_SPOTS.map((q) => ({ id: q.kind, at: q.at })), ...SPRINT.rings.map((at) => ({ id: 'ring', at }))], 7);
  assertApart('campus_festival', [{ id: 'cheer', at: CHEER_SPOT }, ...GARLAND_SPANS.flatMap((g) => [{ id: g.id, at: g.a }, { id: g.id, at: g.b }])], 21);
  // Guests of a stall and readers of a notice board stand up to two metres in front of it.
  const front = (q: { id: string; x: number; z: number; yaw: number }): Spot[] => [0, 1, 2].map((m) => ({ id: q.id + ' +' + m, at: [q.x + Math.sin(q.yaw) * m, q.z + Math.cos(q.yaw) * m] }));
  assertApart('anam_food_stalls', STALL_SITES.flatMap(front), 15);
  assertApart('campus_boards', BOARD_SITES.flatMap(front), 24);
  assertApart('anam_speed_traps', SPEED_TRAPS.map((q) => ({ id: q.id, at: q.pole })), 6);
  assertApart('anam_parked_fleet', FLEET_SITES.flatMap((q) => [-1, 0, 1].map((m) => ({ id: q.id, at: [q.x + Math.sin(q.yaw) * m * VEHICLES[q.kind].length / 2, q.z + Math.cos(q.yaw) * m * VEHICLES[q.kind].length / 2] }))), 30);
  assertApart('campus_terraces', TERRACE_SITES.map((q) => ({ id: q.id, at: [q.x, q.z] })), 10);
  assertApart('boards', BOARDS.flatMap(([x, z, yaw], i) => [{ id: 'board ' + i, at: [x, z] as const }, { id: 'before board ' + i, at: [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1] as const }]), 2);
  assertApart('animals', [{ id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }, ...DOG_SPECS.flatMap((d) => [d.home, ...d.patrol].map((at) => ({ id: d.id, at })))], 5);
});

test('E spots: at least 3.5 m from every one indoors, in the frames of the real buildings', async () => {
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

test('surroundings: clear of trees, lamps and stalls, away from the road on arrival, with room for the camera', () => {
  const plan = planLayout(loadIndex(), STANDS.map((q) => [q.x, q.z] as const)), things = [...plan.trees.map((q) => ({ n: 'tree', x: q.x, z: q.z })), ...plan.props.map((q) => ({ n: q.kind as string, x: q.x, z: q.z })), ...[...STANDS, ...FRONT_STANDS].map((q) => ({ n: String(q.model), x: q.x, z: q.z }))];
  things.push(...SIGN_BOARDS.map((q) => ({ n: q.id, x: q.x, z: q.z })));
  assert.ok(things.length > 5000);
  for (const q of STOPS) for (const t of TERRACE_SITES) assert.ok(gap(q.at, [t.x, t.z]) >= RING_RADIUS_M + Math.hypot(EXTENTS[t.kind].halfW, EXTENTS[t.kind].halfD), q.id + ' stands in ' + t.id);
  for (const { id, at: [x, z], yaw } of STOPS) {
    for (const t of things) assert.ok(Math.hypot(t.x - x, t.z - z) >= 2, id + ' stands in ' + t.n);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), road = kerbGap(x, z), away = (fx * (x - road.x) + fz * (z - road.z)) / Math.hypot(x - road.x, z - road.z);
    assert.ok(away > 0.3, id + ' looks at the road: ' + away.toFixed(2));
    for (let m = 0.5; m <= 6; m += 0.5) assert.equal(world.buildingAt(x + fx * m, z + fz * m), null, id + ' looks at a wall');
    for (let m = 0.5; m <= 4.2; m += 0.5) assert.equal(world.buildingAt(x - fx * m + Math.cos(yaw) * 0.45, z - fz * m - Math.sin(yaw) * 0.45), null, id + ': the camera is in a wall');
    const cx = x - fx * 4.2 + Math.cos(yaw) * 0.45, cz = z - fz * 4.2 - Math.sin(yaw) * 0.45;
    for (const t of plan.trees) assert.ok(Math.hypot(t.x - cx, t.z - cz) >= 3.5, id + ': the camera is in a tree');
    const way = world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk'), end = way?.at(-1);
    assert.ok(end && gap([end.x, end.z], [x, z]) <= 2.5, 'no way to ' + id);
  }
});

// ---- the running game

/** Checks every number that reaches an AudioParam. */
function fakeAudio(time = 2) {
  const log = { starts: 0, peak: 0, bad: [] as string[], closed: 0 };
  const check = (op: string, v: number, t: number): void => { if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) log.bad.push([op, v, t].join(' ')); };
  const param = (level = false) => ({ setValueAtTime(v: number, t: number) { check('set', v, t); if (level) log.peak = Math.max(log.peak, v); }, exponentialRampToValueAtTime(v: number, t: number) { check('exp', v, t); if (level) log.peak = Math.max(log.peak, v); } });
  const source = () => ({ connect() {}, start(t: number) { check('start', 0, t); log.starts++; }, stop(t: number) { check('stop', 0, t); } });
  const ctx = {
    currentTime: time, sampleRate: 48000, state: 'running', destination: {}, async resume() {}, async close() { log.closed++; },
    createOscillator: () => ({ type: 'sine', frequency: param(), ...source() }), createGain: () => ({ gain: param(true), connect() {} }), createBiquadFilter: () => ({ type: 'bandpass', frequency: param(), Q: param(), connect() {} }),
    createBuffer: (_c: number, n: number, sampleRate: number) => { const data = new Float32Array(n); return { sampleRate, getChannelData: () => data }; }, createBufferSource: () => ({ buffer: null, ...source() }),
  };
  return { ctx: ctx as unknown as SynthAudioContext, log };
}

const games = new WeakMap<Services, Game>(), { script } = Game.prototype;
Game.prototype.script = function (this: Game, c): void { games.set(this.s, this); script.call(this, c); };

interface RigOptions { at?: ShuttleStop['id']; progress?: Record<string, number>; clock?: number; storage?: Map<string, string>; headless?: boolean; audio?: SynthAudioContext | null }
async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], [x, z] = stopOf(o.at ?? 'main_gate').at;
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
      version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: o.clock ?? 780, player: { position: { x, y: world.ground(x, z)!.y, z }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
      missions: Object.fromEntries([...content.missions, { id: 'opening' }].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])), collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
    });
  }
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s), shuttle = createCampusShuttleTravel(s, { headless: o.headless ?? true, audioContext: o.audio ?? null });
  const modules: GameModule[] = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))), createCampusSports(s, { headless: true, audioContext: null }),
    createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), createCampusCodex(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }), shuttle, player.module, cam.module,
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
  /** alone: only the camera and the shuttle draw frames, for a page that offers no more than the shuttle needs. */
  const draws = { alone: false };
  const frame = (): void => {
    if (!draws.alone) { loop.runFrame(1 / 60, 1); return; }
    const c = { frameDt: 1 / 60, alpha: 1, tick: loop.tick };
    cam.module.frame!.camera!(c); shuttle.frame!.animate!(c); shuttle.frame!.ui!(c);
  };
  /** Ticks with a frame after each of them, as on a fast screen. */
  const run = (seconds: number): void => { for (let i = 0; i < Math.round(seconds * 60); i++) { loop.runTicks(1); frame(); } };
  const go = (gx: number, gz: number): void => {
    const p = { x: gx, y: world.ground(gx, gz)!.y + 0.02, z: gz };
    s.physics.character(entities.playerId)!.teleport(p, 0);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
    run(0.1);
  };
  const api = campusShuttleOf(s)!, me = () => entities.get(entities.playerId)!;
  const press = (): void => { input.port.inject('interact', 1, 1); run(0.05); };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  let mission: string | null = null;
  const pretend = (id: string | null): void => { mission = id; Object.defineProperty(game.missions, 'running', { get: () => mission, configurable: true }); };
  run(0.1);
  return {
    s, game, input, loop, rig: cam.rig, storage, errors, shuttle, modules, draws, run, go, press, stored, pretend, me, player,
    /** The running module; a new one after init. */
    get api() { return campusShuttleOf(s) ?? api; },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    offers: (): string[] => game.sandbox.offers().actions.filter((a) => a.id.startsWith('shuttle:')).map((a) => a.id),
    toasts: (): string[] => s.hud.toasts.map((t) => t.title),
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> { const r = await setup(o); try { await f(r); } finally { r.end(); } }
const kind = (r: Rig): string | null => r.api.phase?.kind ?? null;
/** Seconds since the move of a running ride, null before it. */
const arrivedS = (r: Rig): number | null | undefined => { const p = r.api.phase; return p?.kind === 'ride' ? p.arrivedS : undefined; };
/** E, the number, and the time until the card has gone. */
function ride(r: Rig, to: ShuttleStop['id']): void { r.press(); assert.equal(kind(r), 'map', 'no map: ' + r.api.blocked()); assert.equal(r.api.choose(STOPS.indexOf(stopOf(to)) + 1), true); r.run(CARD_S + REVEAL_MAX_S + 0.1); }

test('prompt: every stop offers the shuttle within three metres and nowhere else', async () => {
  await withRig({}, (r) => {
    for (const { id, at: [x, z] } of STOPS) {
      r.go(x, z);
      assert.deepEqual(r.s.hud.prompt, { key: 'E', text: PROMPT }, id);
      const open = (m: number): readonly [number, number] => { const a = [...Array(16).keys()].map((k) => [x + Math.cos((k * Math.PI) / 8) * m, z + Math.sin((k * Math.PI) / 8) * m] as const).find(([px, pz]) => world.ground(px, pz)?.placeId === null && world.buildingAt(px, pz) === null); assert.ok(a, id); return a; };
      r.go(...open(2.9)); assert.deepEqual(r.offers(), ['shuttle:' + id]);
      r.go(...open(3.15)); assert.deepEqual(r.offers(), [], id + ' reaches too far'); assert.notEqual(r.prompt(), PROMPT);
    }
  });
});

test('ride: E, a number, the card for 0.45 s, then the other stop: ground, yaw, camera, clock, save and toast', async () => {
  await withRig({ at: 'anam_station' }, (r) => {
    const from = stopOf('anam_station'), to = stopOf('hana_square'), clock = r.s.environment.clockMinutes;
    r.press();
    assert.deepEqual(r.api.phase, { kind: 'map', at: from });
    assert.equal(r.s.hud.screen, 'playing', 'the game goes on');
    assert.equal(r.prompt(), null, 'nothing else asks for E');
    assert.deepEqual([r.api.choose(3), r.api.choose(0), r.api.choose(7), r.api.choose(NaN)], [false, false, false, false], 'the present stop and other numbers');
    assert.equal(kind(r), 'map');
    assert.equal(r.api.choose(4), true);
    r.run(CARD_S - 0.04);
    near(r.me().position.x, from.at[0], 0.05, 'still here'); assert.equal(r.stored().progress[RIDES_KEY], undefined);
    // To the tick that moves the player, and no further.
    while (arrivedS(r) === null) r.loop.runTicks(1);
    const p = r.me().position;
    assert.deepEqual([p.x, p.z], [...to.at]); near(p.y, world.ground(...to.at)!.y + ARRIVAL_LIFT_M, 1e-6, 'height'); assert.equal(r.me().yaw, to.yaw);
    near(r.s.environment.clockMinutes, clock + rideMinutes(from, to), 1e-6, 'clock');
    const saved = r.stored(); assert.equal(saved.progress[RIDES_KEY], 1); assert.deepEqual([saved.player.position.x, saved.player.position.z], [...to.at]); near(saved.clockMinutes, clock + rideMinutes(from, to), 1e-6, 'saved clock');
    r.loop.runFrame(1 / 60, 1);
    near(Math.sin(r.rig.yaw - to.yaw), 0, 1e-6, 'the view'); near(r.rig.pitch, -0.12, 1e-6, 'pitch');
    r.run(REVEAL_MAX_S + 0.1);
    assert.equal(r.api.phase, null); assert.equal(r.me().authority, 'physics'); assert.equal(r.game.body.frozen, false);
    near(r.me().position.y, world.ground(...to.at)!.y, 0.03, 'stands on the ground');
    assert.ok(Math.hypot(r.s.camera.position.x - to.at[0], r.s.camera.position.z - to.at[1]) < 5, 'the camera has arrived');
    assert.ok(r.toasts().includes(CELEBRATIONS[1]!.title)); assert.equal(r.prompt(), PROMPT);
    // The keys move the player again, in the direction of the new view.
    r.s.input.inject('moveForward', 1, 30); r.run(0.6);
    assert.ok(gap([r.me().position.x, r.me().position.z], to.at) > 0.5);
  });
});

test('ride: all six stops one after the other; the fifth ride is celebrated, the others are not', async () => {
  const storage = new Map<string, string>();
  await withRig({ storage }, (r) => {
    const seen: string[] = [], toast = r.game.voice.toast.bind(r.game.voice);
    r.game.voice.toast = (title, ...rest) => { seen.push(title); toast(title, ...rest); };
    for (const id of ['law_back', 'hospital', 'central_plaza', 'hana_square', 'anam_station', 'main_gate'] as const) {
      ride(r, id);
      const { x, y, z } = r.me().position; near(x, stopOf(id).at[0], 0.05, id); near(z, stopOf(id).at[1], 0.05, id); near(y, world.ground(x, z)!.y, 0.03, id);
    }
    assert.deepEqual(seen.filter((t) => Object.values(CELEBRATIONS).some((c) => c.title === t)), [CELEBRATIONS[1]!.title, CELEBRATIONS[5]!.title]);
    assert.equal(r.api.rides, 6); assert.equal(r.game.g.money, r.stored().player.money);
  });
  await withRig({ storage }, (r) => { assert.equal(r.api.rides, 6, 'from the save'); const l = load(r.s.save); assert.equal(l.status, 'loaded'); });
});

test('clock: a ride over midnight wraps round and begins a new day once', async () => {
  await withRig({ clock: 1438 }, (r) => {
    let days = 0; const { town } = r.game, before = town.newDay.bind(town); town.newDay = () => { days++; before(); };
    ride(r, 'law_back');
    assert.ok(r.s.environment.clockMinutes < 5, String(r.s.environment.clockMinutes)); assert.equal(days, 1);
  });
});

test('guards: no prompt and no map in a mission, a chase, a vehicle, a fall, another minigame, a talk, a drawer, a menu or a building', async () => {
  await withRig({}, (r) => {
    const { s, game } = r, id = s.entities.playerId, seat = s.entities.spawn(EntityKind.Prop, { authority: 'script', position: { x: 0, y: 0, z: 0 } });
    const set = (f: (e: { vehicle: unknown; downedS: number }) => void): void => { s.entities.mutate(id, 'script', (e) => { f(e as never); }); };
    const own = (o: object, key: string, value: unknown): [() => void, () => void] => {
      const was = Object.getOwnPropertyDescriptor(o, key);
      return [() => { Object.defineProperty(o, key, { get: () => value, configurable: true }); }, () => { if (was) Object.defineProperty(o, key, was); else delete (o as Record<string, unknown>)[key]; }];
    };
    const cases: Record<string, [string, () => void, () => void]> = {
      mission: ['mission', () => { r.pretend('race'); }, () => { r.pretend(null); }],
      chase: ['pursuit', () => { game.warning.add('theft', 30, game.timeS + 100); }, () => { game.warning.reset(0); }],
      vehicle: ['vehicle', () => { set((e) => { e.vehicle = seat; }); }, () => { set((e) => { e.vehicle = null; }); }],
      fall: ['downed', () => { set((e) => { e.downedS = 5; }); }, () => { set((e) => { e.downedS = 0; }); }],
      event: ['event', ...own(directorOf(s)!, 'current', {})], ku: ['event', ...own(kuManagerOf(s)!, 'active', {})],
      sports: ['event', ...own(campusSportsOf(s)!, 'active', 'hoops')], talk: ['event', ...own(npcInteractionsOf(s)!.talk, 'activeSession', {})], job: ['event', ...own(campusJobsOf(s)!.jobs, 'routine', { kind: 'none' })],
      codex: ['layer', () => { campusCodexOf(s)!.api.open(); }, () => { campusCodexOf(s)!.api.close(); }],
      menu: ['menu', () => { s.hud.screen = 'map'; }, () => { s.hud.screen = 'playing'; }],
      indoors: ['indoors', ...own(world, 'buildingAt', () => ({}))],
    };
    for (const [name, [why, on, off]] of Object.entries(cases)) {
      assert.equal(r.api.blocked(), null, 'before ' + name);
      on();
      assert.equal(r.api.blocked(), why, name); assert.equal(r.api.open(), false, name); assert.deepEqual(r.offers(), [], name);
      off();
      assert.equal(r.api.open(), true, name); on(); r.shuttle.tick!.script!({ tick: 0, dt: 1 / 60, timeS: 0 });
      assert.equal(r.api.phase, null, name + ' closes the map'); off(); if (game.body.frozen) game.body.unfreeze();
    }
    // The map opens no second time and not while a mission holds the player.
    assert.equal(r.api.open(), true); assert.equal(r.api.open(), false); assert.equal(r.api.close(), true); assert.equal(r.api.close(), false);
    game.body.freeze(); assert.equal(r.api.open(), false); assert.deepEqual(r.offers(), []); game.body.unfreeze();
  });
});

test('guards: trouble before the move cancels the ride, a menu lets it wait, and a reset ends it', async () => {
  await withRig({}, (r) => {
    const start = [...stopOf('main_gate').at];
    r.api.open(); r.api.choose(6); r.run(0.2); r.game.warning.add('theft', 30, r.game.timeS + 100); r.run(1);
    assert.equal(r.api.phase, null); near(r.me().position.x, start[0]!, 0.1, 'not moved'); assert.equal(r.api.rides, 0); assert.equal(r.game.body.frozen, false); r.game.warning.reset(0); r.run(0.1);
    r.api.open(); r.api.choose(6); r.run(0.2); r.s.hud.screen = 'paused'; r.run(2);
    assert.equal(kind(r), 'ride'); assert.equal(r.api.rides, 0); r.s.hud.screen = 'playing'; r.run(2); assert.equal(r.api.phase, null); assert.equal(r.api.rides, 1);
    r.api.open(); r.shuttle.reset!(1); assert.equal(r.api.phase, null); assert.equal(r.game.body.frozen, false); r.run(0.1); assert.equal(r.prompt(), PROMPT, 'offered again after a reset'); assert.deepEqual(r.offers().length, 1);
  });
});

test('E: a car beside the stop is not taken while the map is open, and other offers on the same spot go first', async () => {
  await withRig({}, (r) => {
    const { sandbox } = r.game, [x, z] = stopOf('main_gate').at, before = sandbox.offers; let shop = 0;
    // Below the layer of the shuttle, where the other modules are.
    r.shuttle.reset!(1);
    sandbox.offers = () => { const b = before.call(sandbox); return { ...b, actions: [{ id: 'shop', at: [x + 0.5, z], radius: 2, text: () => '가게', act: () => { shop++; } }, ...b.actions] }; };
    r.run(0.1); assert.equal(r.prompt(), '가게'); assert.deepEqual(r.offers(), []);
    r.press(); assert.equal(shop, 1); assert.equal(r.api.phase, null);
    r.shuttle.reset!(1); sandbox.offers = before; r.run(0.1);
    r.press(); assert.equal(kind(r), 'map');
    r.game.body.spawnVehicle('hatchback', x + 1.9, z, 0); r.run(0.2); r.input.port.inject('interact', 1, 1); r.run(0.1);
    assert.equal(r.me().vehicle, null); assert.equal(r.api.phase, null, 'E closes the map');
  });
});

test('camera: the turn goes through input.look once, and the port is as before', () => {
  const input = createInput(), camera = new PerspectiveCamera(), own = Object.getOwnPropertyDescriptor(input.port, 'look');
  camera.rotation.set(0.3, 3, 0, 'YXZ');
  aimCamera({ input: input.port, camera }, -3, -0.12);
  const { dx, dy } = input.port.look; near(dx, Math.PI * 2 - 6, 1e-9, 'the short way round'); near(dy, -0.42, 1e-9, 'pitch');
  assert.deepEqual({ ...input.port.look }, { dx: 0, dy: 0 }); assert.deepEqual(Object.getOwnPropertyDescriptor(input.port, 'look'), own);
  aimCamera({ input: input.port, camera }, 1, 0)(); assert.deepEqual(Object.getOwnPropertyDescriptor(input.port, 'look'), own);
  aimCamera({ input: input.port, camera }, NaN, 0); assert.deepEqual({ ...input.port.look }, { dx: 0, dy: 0 });
});

// ---- marks on the ground

test('rings: at most two instanced draw calls, no light, shadow or collider, and nothing beyond 120 m', async () => {
  await withRig({}, (r) => {
    const { rings } = r.api, meshes = rings.root.children as InstancedMesh[];
    assert.ok(meshes.length <= MAX_DRAW_CALLS && MAX_DRAW_CALLS === 2);
    for (const m of meshes) { assert.ok(m instanceof InstancedMesh); assert.deepEqual([m.castShadow, m.receiveShadow, (m.material as MeshBasicMaterial).depthWrite], [false, false, false]); m.geometry.computeBoundingBox(); assert.ok(m.geometry.boundingBox!.max.x <= RING_RADIUS_M + 1e-6 && m.geometry.boundingBox!.max.y < 0.02); }
    r.s.scene.traverse((o) => { if (rings.root.getObjectById(o.id)) assert.ok(!(o instanceof Light)); });
    for (const f of ['addStatic', 'addDynamic', 'addProxy']) assert.ok(!['controller', 'module', 'rings', 'view', 'camera'].some((n) => source('src/gameplay/campus_shuttle_travel/' + n + '.ts').includes(f)), f);
    const look = (x: number, z: number, dt = 1 / 60): void => { r.s.camera.position.set(x, 900, z); rings.frame(dt); };
    for (const q of STOPS) {
      look(q.at[0] + CULL_M - 0.5, q.at[1]); assert.ok(rings.shown.includes(q.id), 'the height of the camera does not count'); assert.equal(rings.drawCalls, 2);
      look(q.at[0] + CULL_M + 0.5, q.at[1]); assert.ok(!rings.shown.includes(q.id));
      for (const m of meshes) assert.equal(m.count, rings.shown.length);
    }
    look(3000, 3000, NaN); assert.deepEqual([rings.drawCalls, rings.shown.length, rings.root.visible], [0, 0, false]);
    look(...stopOf('hospital').at, NaN); assert.ok(Number.isFinite((rings.glow.material as MeshBasicMaterial).opacity));
    const e = [...rings.sign.instanceMatrix.array].slice(12, 15), at = stopOf('hospital').at, first = rings.shown[0]; assert.equal(first, 'hospital'); near(e[0]!, at[0], 1e-3, 'x'); near(e[2]!, at[1], 1e-3, 'z'); near(e[1]!, world.ground(...at)!.y, 0.1, 'y');
    const objects = r.s.scene.children.length; r.shuttle.dispose(); assert.equal(r.s.scene.children.length, objects - 1); assert.equal(rings.drawCalls, 0);
  });
});

// ---- sound

test('sound: doors and chimes at the volume of the player, with numbers Web Audio accepts, and silence without Web Audio', () => {
  const was = { ...settings.now };
  try {
    settings.set('master', 1); settings.set('effects', 1);
    const loud = fakeAudio(), a = new ShuttleSynth(loud.ctx); a.depart(); a.arrive(); assert.ok(loud.log.starts >= 6); assert.deepEqual(loud.log.bad, []);
    settings.set('effects', 0.5);
    const soft = fakeAudio(), b = new ShuttleSynth(soft.ctx); b.depart(); b.arrive(); near(soft.log.peak, loud.log.peak / 2, 1e-6, 'half as loud');
    settings.set('master', 0);
    const mute = fakeAudio(), c = new ShuttleSynth(mute.ctx); c.depart(); c.arrive(); assert.equal(mute.log.starts, 0);
    settings.set('master', 1);
    for (const t of [NaN, Infinity, -3]) { const odd = fakeAudio(t); Object.assign(odd.ctx, { sampleRate: NaN }); const d = new ShuttleSynth(odd.ctx); d.depart(); d.arrive(); assert.deepEqual(odd.log.bad, [], String(t)); }
    assert.equal(typeof globalThis.AudioContext, 'undefined');
    for (const none of [new ShuttleSynth(), new ShuttleSynth(null)]) { none.depart(); none.arrive(); none.dispose(); none.depart(); }
    a.dispose(); assert.equal(loud.log.closed, 0, 'a context of others stays open');
  } finally { for (const k of ['master', 'effects'] as const) settings.set(k, was[k]); }
});

test('sound: one ride is heard twice, at the start and at the arrival', async () => {
  const { ctx, log } = fakeAudio();
  await withRig({ audio: ctx }, (r) => { r.api.open(); assert.equal(log.starts, 0); r.api.choose(2); const doors = log.starts; assert.ok(doors > 0); r.run(1); assert.ok(log.starts > doors); });
  assert.deepEqual(log.bad, []);
});

// ---- the page

test('style: every rule starts at :where(.cst-root), in crimson #8b0029 and ivory #f7f4ee', () => {
  const css = CAMPUS_SHUTTLE_CSS.replace(/@(?:media|container) [^{]+\{(.*)\}\n/g, '$1\n'), selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim());
  assert.ok(selectors.length > 40);
  for (const q of selectors) assert.ok(q.startsWith(':where(.cst-root)'), q);
  assert.deepEqual(['#8b0029', '#f7f4ee'].map((c) => CAMPUS_SHUTTLE_CSS.includes(c)), [true, true]); assert.deepEqual([CRIMSON, IVORY], [0x8b0029, 0xf7f4ee]);
  assert.doesNotMatch(CAMPUS_SHUTTLE_CSS, /!important/);
  assert.equal(cardText(stopOf('main_gate'), stopOf('hospital')), '고대 순환 셔틀 · 고려대 정문 → 고대안암병원');
  const plan = STOPS.map((q) => PLAN[q.id]); plan.forEach((a, i) => { for (const b of plan.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 20, 'nodes of the plan touch'); });
});

test('layout: the map keeps clear of the boxes measured in Chromium at 1280x720 and 1920x1080, and of late news', () => {
  const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
  const screens: [number, number, number, number, Box[]][] = [
    [1280, 720, 526, 352, [box(23, 23, 368, 79), box(497, 23, 783, 107), box(927, 23, 1257, 210), box(23, 454, 212, 697), box(23, 131, 368, 185), box(363, 574, 917, 697), box(972, 172, 1257, 577), box(1107, 157, 1260, 247), box(409, 77, 871, 123), box(972, 586, 1257, 697)]],
    [1920, 1080, 630, 421, [box(27, 27, 442, 95), box(789, 27, 1131, 129), box(1496, 27, 1893, 251), box(27, 761, 254, 1053), box(600, 904, 1320, 1053), box(1551, 422, 1893, 909), box(1737, 257, 1898, 347), box(708, 86, 1212, 132)]],
  ];
  for (const [w, h, mw, mh, boxes] of screens) {
    const p = placeMap(mw, mh, w, h, boxes), tall = Math.min(mh, p.maxHeight);
    assert.ok(p.width >= mw - 1 && tall === mh, w + ': the map keeps its size');
    for (const b of boxes) assert.ok(b.right <= p.left || b.left >= p.left + p.width || b.bottom <= p.top || b.top >= p.top + tall, w + ': ' + JSON.stringify(b));
  }
  // Three lines of subtitles push it up, a crowded screen makes it smaller, and without any room it takes the middle.
  assert.ok(placeMap(526, 352, 1280, 720, [box(363, 470, 917, 697)]).top + 352 <= 460);
  assert.equal(placeMap(526, 500, 1280, 720, [box(400, 0, 900, 200), box(400, 520, 900, 720)]).maxHeight, 320 - 2 * GAP_PX);
  const none = placeMap(526, 352, 1280, 720, [box(0, 0, 639, 720), box(641, 0, 1280, 720), box(0, 0, 0, 0)]); assert.deepEqual([none.left, none.width], [377, 526]);
});

/** As much of a page as the view uses. */
class FakeElement extends EventTarget {
  readonly children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly attributes: Record<string, string> = {}; readonly tag: string;
  readonly style: Record<string, string> = {}; parent: FakeElement | null = null; offsetWidth = 0;
  readonly classList = { add: (c: string) => { this.attributes.class += ' ' + c; }, remove: (c: string) => { this.attributes.class = this.classes.filter((q) => q !== c).join(' '); } };
  constructor(tag: string) { super(); this.tag = tag; }
  get classes(): string[] { return (this.attributes.class ?? '').split(' '); }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  remove(): void { const list = this.parent?.children; if (list) list.splice(list.indexOf(this), 1); this.parent = null; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 500, bottom: 300, width: 500, height: 300 }; }
  get text(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.text)).join(''); }
  set textContent(v: string) { this.children.splice(0, this.children.length, v); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(c.classes.includes(cls) ? [c] : []), ...c.all(cls)])); }
  querySelector(): FakeElement | null { return this.all('cst-row').find((e) => !('disabled' in e.attributes)) ?? null; }
  focus(): void { FakeElement.focused = this; }
  static focused: FakeElement | null = null;
}
function fakePage() {
  const names = ['document', 'window', 'getComputedStyle', 'innerWidth', 'innerHeight'] as const, had = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n)), state = { drawer: false, locks: 0 }, head = new FakeElement('head'), host = new FakeElement('div'), canvas = new FakeElement('canvas');
  const page = Object.assign(new EventTarget(), {
    head, body: host, activeElement: null, pointerLockElement: null as object | null, createElement: (t: string) => new FakeElement(t), createElementNS: (_: string, t: string) => new FakeElement(t), hasFocus: () => true,
    getElementById: (id: string) => (id === 'ui' ? host : id === 'view' ? canvas : null), querySelector: (q: string) => (state.drawer && q.includes('.pa-drawer.on') ? host : null), querySelectorAll: () => [],
    exitPointerLock() { page.pointerLockElement = null; page.dispatchEvent(new Event('pointerlockchange')); },
  });
  Object.assign(canvas, { requestPointerLock() { state.locks++; page.pointerLockElement = canvas; page.dispatchEvent(new Event('pointerlockchange')); } });
  const win = new EventTarget(), values: unknown[] = [page, win, () => ({ visibility: 'visible', opacity: '1' }), 1280, 720];
  names.forEach((n, i) => { Object.defineProperty(globalThis, n, { value: values[i], configurable: true, writable: true }); });
  const press = (code: string, over: object = {}): Event => { const e = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over }); win.dispatchEvent(e); return e; };
  return { page, head, host, canvas, state, win, press, restore(): void { names.forEach((n, i) => { const d = had[i]; if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; }); } };
}

test('page: map, keys, clicks, mouse lock and card, and nothing left of them afterwards', async () => {
  await withRig({ headless: false, at: 'anam_station' }, async (r) => {
    const p = fakePage();
    r.draws.alone = true;
    try {
      await r.shuttle.init(); r.run(0.1);
      let paused = 0, seen = 0; p.page.addEventListener('pointerlockchange', () => { if (!p.page.pointerLockElement) paused++; }); p.win.addEventListener('keydown', () => { seen++; });
      assert.equal(p.host.all('cst-root').length, 0, 'nothing before the first map'); p.press('Digit1'); assert.equal(seen, 1);
      p.page.pointerLockElement = p.canvas; r.press();
      const map = p.host.all('cst-map')[0]!; assert.ok(map); assert.equal(p.page.pointerLockElement, null); assert.equal(paused, 0, 'src/ui hears nothing of it');
      assert.deepEqual(map.all('cst-row').map((e) => 'disabled' in e.attributes), [false, false, true, false, false, false]); assert.match(map.all('cst-row')[2]!.text, /안암역·참살이길.*현재 위치$/);
      assert.deepEqual(map.all('cst-node').map((e) => [e.text, e.attributes['data-here']]), STOPS.map((q, i) => [String(i + 1), String(q.id === 'anam_station')])); assert.equal(FakeElement.focused, map.all('cst-row')[0]);
      for (const code of ['KeyW', 'KeyM', 'KeyP', 'KeyK', 'Digit3', 'Digit9']) p.press(code); assert.equal(seen, 1, 'the game sees no key'); assert.equal(kind(r), 'map');
      assert.equal(p.press('Escape').defaultPrevented, true); r.run(0.05); assert.equal(r.api.phase, null); assert.equal(p.host.all('cst-map').length, 0); assert.equal(p.page.pointerLockElement, p.canvas, 'the mouse steers again'); assert.equal(p.state.locks, 1);
      // A click on the view takes the mouse back and closes the map.
      r.press(); p.canvas.dispatchEvent(new Event('click')); (p.canvas as unknown as { requestPointerLock(): void }).requestPointerLock(); r.run(0.05); assert.equal(r.api.phase, null);
      // The drawer of the phone needs the mouse itself.
      r.press(); p.state.drawer = true; r.run(0.05); assert.equal(r.api.phase, null); assert.equal(p.page.pointerLockElement, null); assert.deepEqual(r.offers(), []); p.state.drawer = false; r.run(0.05);
      r.press(); p.press('Digit4', { repeat: true }); assert.equal(kind(r), 'map', 'a held key chooses nothing'); p.press('Numpad4'); r.run(0.1);
      const card = p.host.all('cst-card')[0]!; assert.ok(card.classes.includes('on')); assert.match(card.text, /^고대 순환 셔틀 · 안암역·참살이길 → 이공계·하나스퀘어약 \d분$/); assert.equal(p.press('Escape').defaultPrevented, true); assert.equal(kind(r), 'ride');
      r.run(CARD_S + REVEAL_MAX_S + 0.4); assert.equal(p.host.all('cst-card').length, 0); assert.equal(r.api.rides, 1);
      r.press(); p.host.all('cst-row')[0]!.dispatchEvent(new Event('click')); assert.equal(kind(r), 'ride'); r.run(2); near(r.me().position.x, stopOf('main_gate').at[0], 0.05, 'by click on the list');
      r.press(); p.host.all('cst-node')[5]!.dispatchEvent(new Event('click')); r.run(2); near(r.me().position.x, stopOf('law_back').at[0], 0.05, 'by click on the plan');
      r.press(); p.host.all('cst-close')[0]!.dispatchEvent(new Event('click')); r.run(0.05); assert.equal(r.api.phase, null);
      r.press(); r.s.hud.screen = 'paused'; const locks = p.state.locks; r.run(0.05); assert.equal(p.host.all('cst-map').length, 0); assert.equal(p.state.locks, locks, 'a menu keeps the mouse'); r.s.hud.screen = 'playing';
      r.shuttle.dispose(); r.shuttle.dispose(); assert.deepEqual([p.head.children.length, p.host.children.length, campusShuttleOf(r.s)], [0, 0, null]); assert.deepEqual(r.offers(), []);
      const n = seen; p.press('Escape'); assert.equal(seen, n + 1);
      await r.shuttle.init(); r.run(0.1); assert.equal(r.prompt(), PROMPT, 'it can start again'); r.shuttle.dispose();
    } finally { p.restore(); }
  });
});

test('wiring: the patch adds one import and one entry right after campusJobs, and fits src/app/modules.ts', () => {
  const patch = source('patches/w12_campus_shuttle_travel_wiring.patch'), modules = source('src/app/modules.ts');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1)), added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as campusShuttleTravel } from '../gameplay/campus_shuttle_travel/module.ts';");
  assert.equal(added[1], removed[0]!.replace('campusCodex, campusJobs, city,', 'campusCodex, campusJobs, campusShuttleTravel, city,'));
  if (modules.includes(added[0]!)) assert.match(modules, /^export const MODULES.*campusCodex, campusJobs, campusShuttleTravel, /m);
  else execFileSync('git', ['apply', '--check', 'patches/w12_campus_shuttle_travel_wiring.patch'], { cwd: root, stdio: 'pipe' });
});

after(() => { Game.prototype.script = script; });
