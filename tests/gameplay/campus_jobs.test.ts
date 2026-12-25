/**
 * GameModule 'campus_jobs' on the real map with the real physics and the real Game: where its places are, the three routines from the first
 * key to the saved reward, what ends them, what they leave alone on the screen, and the wiring patch.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { DOG_SPECS } from '../../src/actors/campus_animals/index.ts';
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
import {
  ANSWER_S,
  BARISTA_KEY,
  BARISTA_REASON,
  CAMPUS_JOBS_CSS,
  CUSTOMERS,
  campusJobsOf,
  createCampusJobs,
  DRINKS,
  FOCUS_S,
  FRONT_S,
  JOB_RADIUS,
  JOB_SPOTS,
  makeOrders,
  PRESS_FEE,
  PRESS_KEY,
  PRESS_RADIUS_M,
  PRESS_REASON,
  PRESS_SITE_KEY,
  PRESS_SITES,
  SHIFT_ORDERS,
  SHIFT_PAY,
  SHIFT_S,
  STUDY_BONUS,
  STUDY_COOLDOWN_S,
  STUDY_DAY_KEY,
  STUDY_KEY,
  STUDY_REASON,
  STUDY_S,
} from '../../src/gameplay/campus_jobs/index.ts';
import type { BaristaRun, JobSpot, PressSite } from '../../src/gameplay/campus_jobs/index.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import type { Game } from '../../src/gameplay/game.ts';
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { PHOTO_CHALLENGE_CSS } from '../../src/gameplay/photo_challenge/toast.ts';
import { load } from '../../src/gameplay/save.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import type { SynthAudioContext } from '../../src/gameplay/world_interactions/synth.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { createLandmark as anamInterior } from '../../src/places/anam_interiors/place.ts';
import { SITES as ANAM_SITES } from '../../src/places/anam_interiors/sites.ts';
import { createHouse, HOUSES } from '../../src/places/beophu_district/houses.ts';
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
import { PhotoModeController } from '../../src/ui/phone_apps/photo_mode.ts';
import { PHONE_APPS_CSS } from '../../src/ui/phone_apps/styles.ts';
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
const allContent: typeof shipped = { ...shipped, map: { ...shipped.map, rides: shipped.map.rides.filter((q) => world.ground(q.at[0], q.at[1]) !== null) } };
/** Missions that start by themselves would end a shift in the middle of a test. */
const quiet = Object.fromEntries(allContent.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done' as const, step: 0, best: 1 }]));
const kuRaw = readJson('ku_activities') as { activities: { id: string; at: [number, number]; altSpots?: { at: [number, number] }[] }[] };
const eventsRaw = readJson('events/world_events') as { events: { id: string; spots: Record<string, { x: number; z: number }> }[] };

const spotOf = (id: string): JobSpot => JOB_SPOTS.find((q) => q.id === id)!;
const cafes = JOB_SPOTS.filter((q) => q.kind === 'barista'), desks = JOB_SPOTS.filter((q) => q.kind === 'study'), board = JOB_SPOTS.find((q) => q.kind === 'press')!;
const siteOf = (id: string): PressSite => PRESS_SITES.find((q) => q.id === id)!;
const gap = (a: readonly [number, number], b: readonly [number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---- a running game

interface RigOptions { progress?: Record<string, number>; storage?: Map<string, string>; headless?: boolean; audio?: SynthAudioContext | null; seed?: number }

async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], paid: { delta: number; reason: string }[] = [];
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
  if (save.read().status === 'empty') {
    save.write({
      version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 780,
      player: { position: { x: 0, y: world.ground(0, 0)!.y, z: 0 }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
      missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet }, collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
    });
  }
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s);
  const jobsModule = createCampusJobs(s, { headless: o.headless ?? true, audioContext: o.audio ?? null });
  const modules: GameModule[] = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(allContent)), createDynamicEvents(s, () => Promise.resolve(eventsRaw)), createKuActivities(s, () => Promise.resolve(checkKuCatalog(kuRaw))),
    createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), jobsModule, player.module, cam.module,
  ];
  const loop = createLoop(modules, {
    beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); },
  });
  await physics.init();
  for (const m of modules) if (m !== physics) await m.init();
  player.control.spawn({ x: 0, y: world.ground(0, 0)!.y + 0.02, z: 0 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  loop.runTicks(3);
  const game = campusJobsOf(s)!.jobs.game as Game;
  assert.ok(game, 'the module has found the running game');
  // The street events come and go by chance and have tests of their own.
  directorOf(s)!.closed = () => 'season';

  const run = (seconds: number): void => { loop.runTicks(Math.round(seconds * 60)); };
  const go = (x: number, z: number): void => {
    const p = { x, y: world.ground(x, z)!.y + 0.02, z };
    s.physics.character(entities.playerId)!.teleport(p, 0);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
    loop.runTicks(4);
  };
  const tap = (a: Parameters<typeof input.port.inject>[0], ticks = 1): void => { input.port.inject(a, 1, ticks); loop.runTicks(ticks + 2); };
  const prompt = (): string | null => s.hud.prompt?.text ?? null;
  const at = (spot: JobSpot): void => { go(spot.at[0], spot.at[1]); };
  /** Walks up to a place and presses E. */
  const begin = (spot: JobSpot): void => { at(spot); tap('interact'); };
  const right = (): number => { const r = campusJobsOf(s)!.jobs.routine as BaristaRun, q = r.orders[r.index]!; return q.options.indexOf(q.drink) + 1; };
  /** Serves the customers one after the other, the listed ones wrongly. */
  const serve = (wrong: readonly number[] = []): void => {
    for (let i = 0; i < SHIFT_ORDERS; i++) { const n = right(); assert.equal(campusJobsOf(s)!.jobs.choose(wrong.includes(i) ? (n % 3) + 1 : n), true); run(ANSWER_S + 0.1); }
  };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  const toasts = (): string[] => s.hud.toasts.map((t) => t.title);
  const earned = (reason: string): number[] => paid.filter((p) => p.reason === reason).map((p) => p.delta);
  /** Rules see a mission without its script running. */
  let mission: string | null = null;
  const pretend = (id: string | null): void => { mission = id; Object.defineProperty(game.missions, 'running', { get: () => mission, configurable: true }); };
  return {
    s, game, input, loop, player, storage, errors, paid, jobsModule, modules, run, go, tap, prompt, at, begin, serve, right, stored, toasts, earned, pretend,
    get jobs() { return campusJobsOf(s)!.jobs; },
    get view() { return campusJobsOf(s)!.view; },
    progress: (): Record<string, number> => game.g.progress,
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> {
  const r = await setup(o);
  try { await f(r); } finally { r.end(); }
}

/** A window for keys, put in place before the module starts. */
function fakeWindow(): { win: EventTarget; press(code: string, over?: object): Event; restore(): void } {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'window'), win = new EventTarget();
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  return {
    win,
    press(code, over = {}) {
      const { target, ...rest } = over as { target?: object }, e = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...rest });
      if (target) Object.defineProperty(e, 'target', { value: target });
      win.dispatchEvent(e);
      return e;
    },
    restore() { if (had) Object.defineProperty(globalThis, 'window', had); else delete (globalThis as { window?: unknown }).window; },
  };
}

// ---- where the places are

test('catalog: two cafes, two study places, one board, six places to report from', () => {
  assert.deepEqual([cafes.length, desks.length, JOB_SPOTS.length, PRESS_SITES.length], [2, 2, 5, 6]);
  assert.equal(new Set(JOB_SPOTS.map((q) => q.id)).size, 5);
  assert.equal(new Set(PRESS_SITES.map((q) => q.id)).size, 6);
  assert.equal(new Set(PRESS_SITES.flatMap((q) => q.headlines)).size, PRESS_SITES.flatMap((q) => q.headlines).length);
  assert.ok(PRESS_SITES.every((q) => q.headlines.length >= 2));
  for (const name of ['아이스 아메리카노', '바닐라 라떼', '유자차', '호랑이 라떼']) assert.ok(DRINKS.some((d) => d.name === name), name);
  assert.deepEqual([SHIFT_S, SHIFT_ORDERS, STUDY_S, FOCUS_S, STUDY_BONUS, STUDY_COOLDOWN_S, PRESS_FEE, PRESS_RADIUS_M], [45, 3, 8, 180, 1500, 90, 5000, 18]);
  assert.deepEqual(SHIFT_PAY, [0, 4500, 6000, 7500]);
  assert.deepEqual([BARISTA_KEY, STUDY_KEY, PRESS_KEY], ['jobs.barista', 'jobs.study', 'jobs.press']);
});

const wallGap = (x: number, z: number): number => {
  let d = Infinity;
  for (const b of file.buildings) for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) {
    const [ax, az] = b.ring[j]!, [cx, cz] = b.ring[i]!, t = Math.max(0, Math.min(1, ((x - ax) * (cx - ax) + (z - az) * (cz - az)) / ((cx - ax) ** 2 + (cz - az) ** 2 || 1)));
    d = Math.min(d, Math.hypot(ax + (cx - ax) * t - x, az + (cz - az) * t - z));
  }
  return d;
};
const inRing = (x: number, z: number, ring: readonly (readonly [number, number])[]): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit; }
  return hit;
};

test('world.json: every place is level open ground, off buildings, drivable roads and terrain holes', () => {
  for (const { id, at: [x, z] } of JOB_SPOTS) {
    const g = world.ground(x, z)!, road = world.nearestRoad(x, z, { drivable: true, maxDistance: 40 });
    assert.ok(g && g.normal.y > 0.985, id + ' slopes');
    assert.equal(world.buildingAt(x, z), null, id);
    assert.ok(!file.buildings.some((b) => inRing(x, z, b.ring)), id + ' is inside a building');
    assert.ok(wallGap(x, z) >= 1, id + ' is ' + wallGap(x, z).toFixed(2) + ' m from a wall');
    assert.ok(!road || road.distance - road.width / 2 >= 1.2, id + ' is on a road');
    for (const hole of world.holes) for (let a = 0; a < 8; a++) assert.ok(!inRing(x + Math.cos(a) * 1.5, z + Math.sin(a) * 1.5, hole.ring), id + ' is at the hole ' + hole.id);
  }
});

/** Everything outdoors that answers E, parked rides included, with every stop of whatever moves. */
function outdoorSpots(): { label: string; at: readonly [number, number] }[] {
  type Marked = { id: string; at: [number, number] };
  const map = readJson('map') as Record<'kiosks' | 'wardrobes' | 'shops' | 'goods' | 'homes' | 'eats' | 'cats' | 'tigers' | 'rumors', Marked[]> & { statue: Marked; jeon: { at: [number, number] }; travel: { id: string; stops: Marked[] }[] };
  const list = (['kiosks', 'wardrobes', 'shops', 'goods', 'homes', 'eats', 'cats', 'tigers', 'rumors'] as const).flatMap((k) => { assert.ok(map[k].length > 0, k); return map[k].map((q) => ({ label: k + ':' + q.id, at: q.at })); });
  return [
    ...list, { label: 'statue', at: map.statue.at }, { label: 'jeon', at: map.jeon.at }, ...map.travel.flatMap((t) => t.stops.map((q) => ({ label: t.id + ':' + q.id, at: q.at }))),
    ...shipped.map.rides.map((q) => ({ label: 'ride:' + q.id, at: q.at })),
    ...shipped.activities.map((a) => ({ label: 'activity:' + a.id, at: a.at })), ...shipped.missions.map((a) => ({ label: 'mission:' + a.id, at: a.at })),
    ...kuRaw.activities.flatMap((a) => [{ label: 'ku:' + a.id, at: a.at }, ...(a.altSpots ?? []).map((q) => ({ label: 'ku:' + a.id + ':alt', at: q.at }))]),
    ...eventsRaw.events.flatMap((e) => Object.entries(e.spots).map(([k, q]) => ({ label: 'event:' + e.id + ':' + k, at: [q.x, q.z] as const }))),
    ...allInteractionPoints().map((p) => ({ label: 'world:' + p.id, at: p.at })),
    ...BOARDS.map(([x, z, yaw], i) => ({ label: 'board:' + i, at: [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1] as const })),
    ...DOG_SPECS.flatMap((d) => [d.home, ...d.patrol].map((at) => ({ label: 'dog:' + d.id, at }))), { label: 'cat:beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] as const },
  ];
}
function assertApart(others: readonly { label: string; at: readonly [number, number] }[]): void {
  for (const q of JOB_SPOTS) for (const e of others) { const d = gap(q.at, e.at); assert.ok(Number.isFinite(d) && d >= 3, q.id + ' is ' + d.toFixed(2) + ' m from ' + e.label); }
}

test('E spots: at least 3 m from every one outdoors: map, activities, missions, ku_activities, events, world_interactions, boards, street_life, campus_animals', () => {
  const others = outdoorSpots();
  assert.ok(others.length > 500, others.length + ' spots');
  for (const part of ['eats:', 'cats:', 'activity:', 'mission:', 'ku:', 'event:', 'world:', 'board:', 'dog:', 'cat:beojji']) assert.ok(others.some((q) => q.label.startsWith(part)), part);
  assertApart(others);
  JOB_SPOTS.forEach((a, i) => { for (const b of JOB_SPOTS.slice(i + 1)) assert.ok(gap(a.at, b.at) >= 3, a.id + ' and ' + b.id); });
});

test('E spots: at least 3 m from every one indoors: interiors and npc_interactions, in the frames of the real buildings', async () => {
  const own = createWorld(file, navBuffer()), errors: string[] = [], scene = new Scene();
  const s = { world: own, hud: emptyHud(), entities: createEntityStore(), events: createEventBus(() => {}), input: createInput().port, environment: createEnvironment().port, scene, camera: new PerspectiveCamera(), random: createRandom(1).stream, save: createSave({ getItem: () => null, setItem: () => {}, removeItem: () => {} }), assets: { all: () => [], has: () => false, load: () => Promise.reject(new Error('no pictures here')), release: () => {} } } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w) => { errors.push(w); }).registry;
  const plain = {} as never, places: PlaceDefinition[] = [
    ...[posco, library].map((q) => poscoLib(s, plain, q).place), ...[future, samsung].map((q) => skSamsung(s, plain, q).place), ...HALLS.map((q) => createHall(s, plain, q).place), ...HANA_SITES.map((q) => hanaSci(s, plain, q).place),
    ...ANAM_SITES.map((q) => anamInterior(s, plain, q, null).place), ...HOUSES.map((q) => createHouse(s, plain, q).place), ...HOSPITAL_SITES.map((q) => hospital(s, plain, q).place),
  ];
  for (const p of places) s.places.register(p);
  const rooms = Object.entries(PLACES).flatMap(([id, plan]) => { const f = frameOf(s.places.get(id)!, plan.ref)!; return plan.spots.map((q) => ({ label: 'room:' + q.id, at: inFrame(f, q.at[0], q.at[2]) })); });
  const npc = createNpcInteractions(s, { headless: true });
  await npc.init();
  const indoor = npcInteractionsOf(s)!.indoor.resolvedSpots().map((q) => ({ label: q.id, at: [q.x, q.z] as const }));
  assert.equal(rooms.length, Object.values(PLACES).reduce((n, p) => n + p.spots.length, 0));
  assert.ok(indoor.length >= 12, 'only ' + indoor.length + ' of the npc_interactions spots were found');
  assertApart([...rooms, ...indoor]);
  npc.dispose();
  assert.deepEqual(errors, []);
});

test('surroundings: clear of trees, lamps, stalls and tables, and a path leads there from the main gate', () => {
  const plan = planLayout(loadIndex(), STANDS.map((q) => [q.x, q.z] as const));
  const things = [...plan.trees.map((q) => ({ n: 'tree ' + q.name, ...q })), ...plan.props.map((q) => ({ n: q.kind, ...q })), ...STANDS.map((q) => ({ n: q.model, ...q }))];
  assert.ok(things.length > 5000);
  for (const q of JOB_SPOTS) for (const t of things) assert.ok(gap(q.at, [t.x, t.z]) >= 1.5, q.id + ' stands in ' + t.n);
  for (const q of [...JOB_SPOTS, ...PRESS_SITES]) {
    const way = world.route({ x: 0, y: 0, z: 0 }, { x: q.at[0], y: 0, z: q.at[1] }, 'walk'), end = way?.at(-1);
    assert.ok(end && gap([end.x, end.z], q.at) <= 1.5, 'no way to ' + q.id);
  }
  for (const q of PRESS_SITES) { assert.equal(world.buildingAt(q.at[0], q.at[1]), null, q.id); assert.ok(gap(q.at, board.at) > PRESS_RADIUS_M * 2, q.id + ' is next to the board'); }
});

// ---- cafe

test('cafe: E at either terrace starts a shift, three right drinks pay 7,500 won and are saved', async () => {
  await withRig({}, (r) => {
    cafes.forEach((spot, i) => {
      r.at(spot);
      assert.equal(r.prompt(), '카페 알바 시작');
      assert.equal(r.s.hud.prompt?.key, 'E');
      r.tap('interact');
      const shift = r.jobs.routine as BaristaRun;
      assert.equal(shift.kind, 'barista');
      assert.equal(shift.spot, spot);
      assert.equal(r.s.hud.screen, 'playing', 'the game goes on');
      r.serve();
      assert.equal(r.jobs.routine, null);
      assert.deepEqual(r.earned(BARISTA_REASON), Array(i + 1).fill(7500));
      assert.equal(r.progress()[BARISTA_KEY], i + 1);
    });
    assert.equal(r.game.g.money, 16000);
    assert.ok(r.toasts().includes('카페 알바 완료'));
    const l = load(r.s.save);
    assert.equal(l.status, 'loaded');
    assert.equal(l.status === 'loaded' && l.state.progress[BARISTA_KEY], 2);
    assert.equal(r.stored().player.money, 16000);
  });
});

test('cafe: two right pay 6,000, one pays 4,500, none pays nothing and does not count', async () => {
  await withRig({}, (r) => {
    for (const wrong of [[1], [0, 2], [0, 1, 2]]) { r.begin(cafes[0]!); r.serve(wrong); }
    assert.deepEqual(r.earned(BARISTA_REASON), [6000, 4500]);
    assert.equal(r.progress()[BARISTA_KEY], 2);
    assert.equal(r.s.hud.toasts.at(-1)?.title, '카페 알바 종료');
  });
});

test('cafe: the shift ends after 45 seconds and pays for what was right until then', async () => {
  await withRig({}, (r) => {
    r.begin(cafes[0]!);
    r.jobs.choose(r.right());
    assert.equal(r.jobs.choose(1), false, 'one answer per customer');
    r.run(SHIFT_S - 1);
    assert.equal(r.jobs.routine?.kind, 'barista');
    r.run(1.2);
    assert.equal(r.jobs.routine, null);
    assert.deepEqual(r.earned(BARISTA_REASON), [4500]);
  });
});

test('cafe: orders are three different drinks from three customers, each once among its three keys and never named', () => {
  const random = createRandom(5).stream('orders'), seen = new Set<string>(), keys = [0, 0, 0];
  for (let i = 0; i < 400; i++) {
    const orders = makeOrders(random);
    assert.equal(orders.length, SHIFT_ORDERS);
    assert.equal(new Set(orders.map((q) => q.drink.id)).size, SHIFT_ORDERS);
    assert.equal(new Set(orders.map((q) => q.customer)).size, SHIFT_ORDERS);
    for (const q of orders) {
      assert.equal(new Set(q.options).size, 3);
      assert.ok(q.options.includes(q.drink) && q.drink.orders.includes(q.line) && CUSTOMERS.includes(q.customer));
      seen.add(q.drink.id);
      keys[q.options.indexOf(q.drink)]!++;
    }
  }
  assert.equal(seen.size, DRINKS.length);
  assert.ok(keys.every((n) => n > 300), 'the right key is spread evenly: ' + keys.join());
  for (const d of DRINKS) for (const line of d.orders) for (const e of DRINKS) assert.ok(!line.includes(e.name), line);
});

test('cafe: keys 1, 2, 3 and Escape work through the window and reach nothing else; without a shift they are left alone', async () => {
  const w = fakeWindow();
  try {
    await withRig({}, (r) => {
      let seen = 0;
      w.win.addEventListener('keydown', () => { seen++; });
      for (const code of ['Digit1', 'Escape']) assert.equal(w.press(code).defaultPrevented, false);
      assert.equal(seen, 2);
      r.begin(cafes[0]!);
      const shift = r.jobs.routine as BaristaRun;
      w.press('Digit' + r.right(), { repeat: true });
      w.press('Digit' + r.right(), { ctrlKey: true });
      w.press('Digit' + r.right(), { target: { tagName: 'INPUT' } });
      assert.equal(shift.answer, null);
      seen = 0;
      const e = w.press('Digit' + r.right());
      assert.deepEqual([e.defaultPrevented, seen, shift.right], [true, 0, 1]);
      r.run(ANSWER_S + 0.1);
      w.press('Numpad' + r.right());
      assert.equal(shift.right, 2);
      w.press('KeyW');
      assert.equal(seen, 1, 'other keys pass');
      assert.equal(w.press('Escape').defaultPrevented, true);
      assert.deepEqual([seen, r.jobs.routine], [1, null]);
      r.run(0.1);
      assert.ok(r.toasts().includes('카페 알바 중단'));
      assert.deepEqual(r.earned(BARISTA_REASON), []);
      assert.equal(r.progress()[BARISTA_KEY], undefined);
    });
  } finally { w.restore(); }
});

test('cafe: a step aside is fine, walking away ends the shift without pay', async () => {
  await withRig({}, (r) => {
    const [x, z] = cafes[0]!.at;
    r.begin(cafes[0]!);
    r.go(x, z + 3);
    assert.equal(r.jobs.routine?.kind, 'barista');
    r.go(x, z + 6);
    assert.equal(r.jobs.routine, null);
    assert.deepEqual(r.paid, []);
  });
});

test('cafe: during a shift E offers nothing and nobody nearby starts to talk', async () => {
  await withRig({}, (r) => {
    const [x, z] = cafes[0]!.at;
    r.begin(cafes[0]!);
    r.s.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentCrimson', position: { x: x + 1, y: world.ground(x, z)!.y, z }, health: 100, maxHealth: 100 });
    for (let i = 0; i < 40; i++) { r.loop.runTicks(1); assert.equal(r.prompt(), null); }
    r.tap('interact');
    assert.equal(npcInteractionsOf(r.s)!.talk.activeSession, null);
    assert.equal(r.jobs.routine?.kind, 'barista');
  });
});

// ---- study

test('study: eight quiet seconds give the focus buff for 180 seconds, 1,500 won and a saved count', async () => {
  await withRig({}, (r) => {
    desks.forEach((desk, i) => {
      r.at(desk);
      assert.equal(r.prompt(), '시험기간 집중 공부');
      r.tap('interact');
      assert.equal(r.jobs.routine?.kind, 'study');
      r.run(STUDY_S - 0.3);
      assert.equal(r.jobs.routine?.kind, 'study');
      r.run(0.4);
      assert.equal(r.jobs.routine, null);
      assert.ok(r.jobs.focusS > FOCUS_S - 1 && r.jobs.focusS <= FOCUS_S);
      assert.equal(r.progress()[STUDY_KEY], i + 1);
      r.run(STUDY_COOLDOWN_S);
    });
    assert.deepEqual(r.earned(STUDY_REASON), [1500, 1500]);
    assert.equal(r.stored().progress[STUDY_KEY], 2);
    assert.equal(r.stored().progress[STUDY_DAY_KEY], 4);
  });
});

test('study: moving, Escape or being pushed ends the session at once, without a buff', async () => {
  const w = fakeWindow();
  try {
    await withRig({}, (r) => {
      for (const key of ['moveForward', 'moveLeft', 'jump'] as const) {
        r.begin(desks[0]!);
        r.run(1);
        r.input.port.inject(key, 1, 1);
        r.loop.runTicks(1);
        assert.equal(r.jobs.routine, null, key);
      }
      r.begin(desks[0]!);
      assert.equal(w.press('Escape').defaultPrevented, true);
      assert.equal(r.jobs.routine, null);
      r.begin(desks[0]!);
      r.go(desks[0]!.at[0] + 1.5, desks[0]!.at[1]);
      assert.equal(r.jobs.routine, null);
      assert.deepEqual([r.jobs.focusS, r.paid.length, r.progress()[STUDY_KEY]], [0, 0, undefined]);
      r.at(desks[0]!);
      assert.equal(r.prompt(), '시험기간 집중 공부', 'a session that was given up costs no waiting');
    });
  } finally { w.restore(); }
});

test('study: E finishes early, but not with the press that began it', async () => {
  await withRig({}, (r) => {
    r.begin(desks[1]!);
    r.tap('interact', 20);
    assert.equal(r.jobs.routine?.kind, 'study');
    assert.equal(r.prompt(), null);
    r.run(1.5);
    assert.equal(r.prompt(), '집중 공부 마치기');
    r.tap('interact');
    assert.equal(r.jobs.routine, null);
    assert.ok(r.jobs.focusS > FOCUS_S - 1);
    assert.deepEqual(r.earned(STUDY_REASON), [1500]);
  });
});

test('study: the second session of a day waits 90 seconds, also after loading; a new day does not wait', async () => {
  const storage = new Map<string, string>();
  await withRig({ storage }, (r) => {
    r.begin(desks[0]!);
    r.run(STUDY_S + 0.2);
    r.at(desks[1]!);
    assert.match(r.prompt()!, /^\d+초 동안은 다시 집중할 수 없습니다$/);
    r.tap('interact');
    assert.equal(r.jobs.routine, null);
    r.run(STUDY_COOLDOWN_S - 2);
    assert.match(r.prompt()!, /^\d+초 동안은/);
    r.run(2.5);
    assert.equal(r.prompt(), '시험기간 집중 공부');
    r.tap('interact');
    r.run(STUDY_S + 0.2);
    assert.equal(r.progress()[STUDY_KEY], 2);
    r.progress().day = 4;
    assert.equal(r.jobs.studyWaitS, 0);
    r.progress().day = 3;
  });
  await withRig({ storage }, (r) => {
    assert.ok(r.jobs.studyWaitS > STUDY_COOLDOWN_S - 1);
    assert.equal(r.jobs.focusS, 0);
  });
});

test('focus buff: stamina comes back faster, the time stands still behind menus, missions and chases, and it ends', async () => {
  await withRig({}, (r) => {
    const legs = r.s.physics.character(r.s.entities.playerId) as { stamina: number };
    const refill = (): number => { legs.stamina = 0.2; r.run(1); return legs.stamina - 0.2; };
    r.at(desks[0]!);
    const usual = refill();
    r.tap('interact');
    r.run(STUDY_S + 0.2);
    const quick = refill();
    assert.ok(quick > usual + 0.04, usual.toFixed(3) + ' and ' + quick.toFixed(3));
    const left = r.jobs.focusS;
    r.s.hud.screen = 'paused'; r.run(3); r.s.hud.screen = 'playing';
    r.pretend('race'); r.run(3); r.pretend(null);
    r.game.warning.add('theft', 30, r.game.timeS); r.run(1); assert.equal(r.jobs.suspended, true); r.game.warning.reset(0);
    assert.ok(Math.abs(r.jobs.focusS - left) < 0.1, 'it stood still');
    r.run(FOCUS_S);
    assert.equal(r.jobs.focusS, 0);
    assert.ok(Math.abs(refill() - usual) < 0.01);
  });
});

// ---- newspaper

/** Reads the assignment from the board, with one that is known. */
const assign = (r: Rig, id: string): PressSite => { r.progress()[PRESS_SITE_KEY] = PRESS_SITES.indexOf(siteOf(id)) + 1; r.run(0.1); assert.equal(r.jobs.assignment?.id, id); return siteOf(id); };

test('press: the board gives one of six places, keeps it across saves and leaves objective and route alone', async () => {
  const storage = new Map<string, string>();
  let first = '';
  await withRig({ storage }, (r) => {
    r.at(board);
    assert.equal(r.prompt(), '고대신문 오늘의 취재 받기');
    r.tap('interact');
    first = r.jobs.assignment!.id;
    assert.ok(PRESS_SITES.some((q) => q.id === first));
    assert.ok(r.toasts().some((t) => t.startsWith('오늘의 취재지')));
    assert.equal(r.prompt(), '취재 수첩 확인');
    r.tap('interact');
    assert.equal(r.jobs.assignment!.id, first, 'the same one until it is done');
    assert.deepEqual([r.s.hud.objective, r.s.hud.hint, r.s.hud.route, r.s.hud.timer, r.s.hud.gauge], [null, null, null, null, null]);
    assert.equal(r.s.hud.markers.find((m) => m.id === 'jobs:site')?.kind, 'activity', 'an ordinary mark, no objective');
  });
  await withRig({ storage }, (r) => { assert.equal(r.jobs.assignment?.id, first); });
});

test('press: every place is given in turn, never the same twice running', async () => {
  await withRig({}, (r) => {
    const seen = new Set<string>();
    let last = '';
    for (let i = 0; i < 30; i++) {
      r.jobs.start(board);
      const site = r.jobs.assignment!;
      assert.notEqual(site.id, last);
      seen.add(last = site.id);
      assert.equal(r.jobs.file('interview', site), true);
    }
    assert.equal(seen.size, 6);
  });
});

test('press: E within 18 m pays 5,000 won and prints a headline of that place; farther away E does nothing', async () => {
  await withRig({}, (r) => {
    for (const { id, at: [x, z], headlines, name } of PRESS_SITES) {
      const before = r.earned(PRESS_REASON).length;
      assign(r, id);
      const open = ([dx, dz]: readonly [number, number]): boolean => world.ground(x + dx, z + dz) !== null && world.buildingAt(x + dx, z + dz) === null;
      const out = ([[19.5, 0], [-19.5, 0], [0, 19.5], [0, -19.5]] as const).find(open)!;
      r.go(x + out[0], z + out[1]);
      assert.doesNotMatch(r.prompt() ?? '', /현장 인터뷰/);
      assert.equal(r.jobs.canFile, false, id);
      // Somewhere within reach where nothing else answers E.
      const free = ([[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [9, 0], [-9, 0], [0, 9], [0, -9]] as const).filter(open).find(([dx, dz]) => { r.go(x + dx, z + dz); return /현장 인터뷰/.test(r.prompt() ?? ''); });
      assert.ok(free, 'no room for an interview at ' + id);
      assert.equal(r.prompt(), name + ' 현장 인터뷰 (K 포토모드 취재)');
      r.tap('interact');
      assert.equal(r.jobs.assignment, null);
      assert.equal(r.earned(PRESS_REASON).length, before + 1);
      assert.ok(headlines.includes(r.jobs.front!.headline));
      assert.deepEqual([r.jobs.front!.method, r.jobs.front!.paid], ['interview', PRESS_FEE]);
      r.tap('interact');
      assert.equal(r.earned(PRESS_REASON).length, before + 1, 'paid once');
    }
    assert.equal(r.stored().progress[PRESS_KEY], 6);
    assert.equal(r.stored().progress[PRESS_SITE_KEY], 0);
  });
});

test('press: photo mode within 18 m files the article, and the front page waits until the game is back', async () => {
  await withRig({}, (r) => {
    const photo = new PhotoModeController(r.s, null), site = assign(r, 'tiger_statue');
    assert.equal(photo.enter(), true);
    assert.equal(r.progress()[PRESS_KEY], undefined, 'too far away');
    photo.exit();
    r.go(site.at[0] + 6, site.at[1]);
    assert.equal(photo.enter(), true);
    assert.equal(r.s.hud.screen, 'paused');
    assert.deepEqual([r.jobs.front?.method, r.jobs.assignment, r.progress()[PRESS_KEY]], ['photo', null, 1]);
    assert.deepEqual(r.game.g.money, 1000 + PRESS_FEE);
    const frames = (seconds: number): void => { for (let i = 0; i < seconds * 10; i++) r.jobsModule.frame!.ui!({ frameDt: 0.1, alpha: 1, tick: 0 }); };
    frames(20);
    assert.ok(r.view.front, 'still to be read');
    photo.exit();
    frames(FRONT_S - 1);
    assert.ok(r.view.front);
    frames(1.5);
    assert.equal(r.view.front, null);
  });
});

test('press: an interview never takes the place of another prompt', async () => {
  await withRig({}, (r) => {
    let tried = 0;
    for (const { id, at } of PRESS_SITES) for (const p of allInteractionPoints().filter((q) => gap(q.at, at) < PRESS_RADIUS_M - 1)) {
      assign(r, id);
      r.go(p.at[0], p.at[1]);
      assert.equal(r.jobs.canFile, true);
      assert.ok(r.prompt(), p.id);
      assert.doesNotMatch(r.prompt()!, /현장 인터뷰/, p.id);
      r.tap('interact');
      assert.equal(r.jobs.assignment?.id, id, 'E belonged to ' + p.id);
      // Up from the bench, and the short rest every place takes after use.
      r.tap('jump');
      r.run(2);
      tried++;
    }
    assert.ok(tried >= 4, tried + ' places');
    assert.deepEqual(r.earned(PRESS_REASON), []);
  });
});

// ---- what comes first

test('guards: a mission, a chase, a vehicle, a fall or a KU activity ends a running routine and closes every offer', async () => {
  await withRig({}, (r) => {
    const me = r.s.entities.playerId, seat = r.s.entities.spawn(EntityKind.Prop, { authority: 'script', position: { x: 0, y: 0, z: 0 } });
    const set = (f: (e: { vehicle: unknown; downedS: number }) => void): void => { r.s.entities.mutate(me, 'physics', (e) => { f(e as never); }); };
    const reasons: Record<string, [() => void, () => void]> = {
      mission: [() => { r.pretend('race'); }, () => { r.pretend(null); }],
      chase: [() => { r.game.warning.add('theft', 30, r.game.timeS += 100); }, () => { r.game.warning.reset(0); }],
      vehicle: [() => { set((e) => { e.vehicle = seat; }); }, () => { set((e) => { e.vehicle = null; }); }],
      fall: [() => { set((e) => { e.downedS = 5; }); }, () => { set((e) => { e.downedS = 0; }); }],
      ku: [() => { const m = kuManagerOf(r.s)!; Object.defineProperty(m, 'active', { get: () => ({}), configurable: true }); }, () => { delete (kuManagerOf(r.s) as { active?: unknown }).active; }],
    };
    for (const [name, [on, off]] of Object.entries(reasons)) for (const spot of [cafes[0]!, desks[0]!]) {
      r.at(spot);
      assert.equal(r.jobs.start(spot), true, name);
      on();
      r.jobs.tick(1 / 60);
      assert.equal(r.jobs.routine, null, name + ' ends ' + spot.kind);
      assert.equal(r.jobs.free, false, name);
      assert.equal(r.jobs.start(spot), false, name + ' keeps ' + spot.kind + ' closed');
      if (name !== 'ku') assert.ok(!r.game.sandbox.offers().actions.some((a) => a.id.startsWith('jobs:')), name);
      off();
    }
    assert.deepEqual(r.paid, []);
    assert.equal(r.jobs.free, true);
  });
});

test('guards: a real mission holds back the assignment and gives it back afterwards', async () => {
  await withRig({}, (r) => {
    const site = assign(r, 'central_plaza');
    r.go(...(site.at as [number, number]));
    assert.equal(r.jobs.canFile, true);
    const def = allContent.activities.find((a) => a.kind === 'race') ?? allContent.activities[0]!;
    r.begin(cafes[0]!);
    r.game.missions.begin(def);
    r.run(0.1);
    assert.equal(r.game.missions.running, def.id);
    assert.deepEqual([r.jobs.routine, r.jobs.suspended, r.jobs.canFile], [null, true, false]);
    assert.equal(r.jobs.assignment?.id, 'central_plaza', 'kept');
    r.game.missions.abort('quit');
    r.game.missions.closeResult();
    r.run(0.1);
    assert.equal(r.jobs.suspended, false);
    r.go(...(site.at as [number, number]));
    assert.equal(r.jobs.canFile, true);
  });
});

test('reset and a second save: nothing of the old game stays', async () => {
  await withRig({}, (r) => {
    r.begin(desks[0]!); r.run(STUDY_S + 0.2); assign(r, 'lg_posco'); r.begin(cafes[0]!);
    assert.equal(r.jobs.routine?.kind, 'barista');
    const fresh = r.stored();
    fresh.progress = { day: 9 };
    r.s.save.write(fresh);
    for (const m of r.modules) m.reset?.(1);
    r.player.control.spawn({ x: 0, y: world.ground(0, 0)!.y + 0.02, z: 0 }, 0);
    r.run(0.1);
    assert.deepEqual(r.jobs.snapshot(), { routine: null, focusS: 0, cooldownS: 0, assignment: null, suspended: false, counts: { barista: 0, study: 0, press: 0 } });
    r.begin(cafes[1]!);
    r.serve();
    assert.deepEqual(r.earned(BARISTA_REASON), [7500], 'E offers each place once');
  });
});

// ---- the page

test('style: every rule starts at :where(.cj-root), in the KU colours, without round corners or mouse targets', () => {
  const css = CAMPUS_JOBS_CSS.replace(/@keyframes cj-in \{.*\}\s*\}\n/, '').replace(/@media [^{]+\{(.*)\}\n/g, '$1\n');
  const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim());
  assert.ok(selectors.length > 40);
  for (const q of selectors) assert.ok(q.startsWith(':where(.cj-root)'), q);
  for (const colour of ['#8b0029', '#f6f1e7', '#1a1715']) assert.ok(CAMPUS_JOBS_CSS.includes(colour), colour);
  assert.doesNotMatch(CAMPUS_JOBS_CSS, /border-radius|pointer-events: auto|!important/);
});

test('layout: card and chips keep off .verdict, the stamp card, .pa-dock, .pc-hint and the E prompt from 1280 to 3840 pixels', () => {
  const ui = readFileSync(root + 'src/ui/ui.css', 'utf8');
  // The numbers this layout relies on, as their owners wrote them.
  assert.match(ui, /--gap:1\.5em/);
  assert.match(ui, /font:400 clamp\(14px,calc\(9px \+ \.47vw\),26px\)/);
  assert.match(ui, /\.verdict\{position:absolute;right:var\(--gap\);[^}]*width:min\(23\.5em,/);
  assert.match(ui, /\.tc\{left:50%;top:var\(--gap\);width:19em;/);
  assert.match(PHOTO_CHALLENGE_CSS, /\.pc-hint \{[^}]*bottom: 136px;/);
  assert.match(PHOTO_CHALLENGE_CSS, /\.pc-receipt \{[^}]*right: 22px;\s*width: min\(352px,/);
  assert.match(PHONE_APPS_CSS, /\.pa-dock \{[^}]*right: 1\.4em;\s*top: 28%;/);
  assert.match(CAMPUS_JOBS_CSS, /\.cj-chips \{ position: absolute; top: 1\.5em; right: max\(25\.4em, 414px\); width: 7em;/);
  assert.match(CAMPUS_JOBS_CSS, /max-width: 1359px\) \{ :where\(\.cj-root\) \.cj-chips \{ right: 25\.4em; \}/);
  assert.match(CAMPUS_JOBS_CSS, /\[data-busy="true"\] \.cj-chip\[data-chip="press"\] \{ display: none; \}\n@media \(min-width: 1680px\) \{ :where\(\.cj-root\) \.cj-chips \{ grid-auto-flow: column; grid-auto-columns: 7em;/);
  assert.match(PHONE_APPS_CSS, /\.pa-eta-toast \{[^}]*top: 5\.4em;/);
  assert.match(CAMPUS_JOBS_CSS, /\.cj-card \{ position: absolute; left: 50%; bottom: max\(184px, 14em, var\(--cj-lift, 0px\)\);/);
  for (let w = 1280; w <= 3840; w += 20) {
    const em = Math.min(26, Math.max(14, 9 + 0.0047 * w)), chipsRight = w - (w < 1360 ? 25.4 * em : Math.max(25.4 * em, 414)), chipsLeft = chipsRight - (w < 1680 ? 7 : 14.35) * em;
    assert.ok(chipsRight < w - 25 * em, w + ': .verdict');
    // The stamp card is 352px and its padding and border, from 72px down. Below 1360 pixels only the upper chip is there with it, 2.5em high.
    if (w < 1360) assert.ok(4 * em < 72, w + ': stamp card'); else assert.ok(chipsRight < w - (22 + 352 + 30 + 2), w + ': stamp card');
    assert.ok(chipsLeft > w / 2 + 9.5 * em, w + ': clock in the middle');
    // The dock is a button column of at most 13em at the right edge.
    assert.ok(chipsRight < w - 14.4 * em, w + ': .pa-dock');
    // .pc-hint is 12.5px text with 6px above and below; the prompt grows with the text of src/ui and lifts by one line of subtitles.
    const card = Math.max(184, 14 * em);
    assert.ok(card > 136 + 34, w + ': .pc-hint');
    assert.ok(card > (1.5 + 1.2 * (2 * 1.45 + 0.9) + 0.9 + 2.4) * em, w + ': E prompt over two lines of subtitles');
  }
});

/** As much of a page as the view uses. */
class FakeElement {
  readonly children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly style: Record<string, string> = {}; readonly attributes: Record<string, string> = {};
  parent: FakeElement | null = null; hidden = false; readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  addEventListener(): void {}
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  prepend(c: FakeElement): void { c.remove(); c.parent = this; this.children.unshift(c); }
  remove(): void { const list = this.parent?.children; if (list) list.splice(list.indexOf(this), 1); this.parent = null; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.children.length = 0; this.children.push(v); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...((c.attributes.class ?? '').split(' ').includes(cls) ? [c] : []), ...c.all(cls)])); }
}
function fakePage() {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document'), head = new FakeElement('head'), host = new FakeElement('div'), state = { photo: false, focus: true };
  const page = Object.assign(new EventTarget(), {
    head, body: host, pointerLockElement: null as object | null, hasFocus: () => state.focus, createElement: (t: string) => new FakeElement(t), getElementById: (id: string) => (id === 'ui' ? host : null), querySelector: () => (state.photo ? host : null),
  });
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true, writable: true });
  return { page, head, host, state, restore(): void { if (had) Object.defineProperty(globalThis, 'document', had); else delete (globalThis as { document?: unknown }).document; } };
}

test('page: nothing is there until it is needed, one card and two chips at most, and all of it goes', async () => {
  await withRig({ headless: false }, async (r) => {
    const p = fakePage();
    try {
      await r.jobsModule.init();
      r.run(0.1);
      const draw = (): void => { r.jobsModule.frame!.ui!({ frameDt: 0.1, alpha: 1, tick: 0 }); };
      const mine = (): FakeElement => p.host.all('cj-root')[0]!;
      draw();
      assert.equal(p.host.all('cj-root').length, 0);
      r.begin(cafes[0]!); draw();
      const shift = r.jobs.routine as BaristaRun, order = shift.orders[0]!;
      assert.equal(mine().all('cj-card').length, 1);
      assert.deepEqual(mine().all('cj-key').map((k) => k.textContent), order.options.map((o, i) => i + 1 + o.name));
      assert.ok(mine().all('cj-card')[0]!.textContent.includes(order.line));
      assert.match(mine().all('cj-head')[0]!.textContent, /주문 1\/3.*0:45$/);
      r.jobs.choose(r.right()); draw();
      assert.ok(mine().all('cj-key')[order.options.indexOf(order.drink)]!.attributes['data-mark'] === 'right');
      r.jobs.cancel('esc'); draw();
      assert.equal(mine().hidden, true);
      r.begin(desks[0]!); draw();
      assert.match(mine().all('cj-head')[0]!.textContent, /중앙도서관 앞 라운지.*0:08$/);
      r.run(STUDY_S + 0.2); assign(r, 'inchon_hall'); draw();
      assert.deepEqual(mine().all('cj-chip').map((c) => c.dataset.chip ?? c.attributes['data-chip']), ['focus', 'press']);
      assert.match(mine().all('cj-chip')[0]!.textContent, /^집중 버프(3:00|2:59)$/);
      assert.match(mine().all('cj-chip')[1]!.textContent, /^취재\d+m인촌기념관$/);
      p.state.photo = true; draw(); assert.equal(mine().hidden, true, 'no chips in a photo'); p.state.photo = false;
      r.pretend('race'); draw(); assert.equal(mine().hidden, true, 'no chips in a mission'); r.pretend(null);
      r.jobs.file('interview', siteOf('inchon_hall')); draw();
      assert.ok(siteOf('inchon_hall').headlines.includes(mine().all('cj-title')[0]!.textContent));
      assert.match(mine().all('cj-mast')[0]!.textContent, /고대신문/);
      r.s.hud.screen = 'map'; draw(); assert.equal(mine().hidden, true); r.s.hud.screen = 'playing';
      assert.equal(p.head.children.length, 1);
      r.jobsModule.dispose();
      assert.deepEqual([p.head.children.length, p.host.children.length], [0, 0]);
    } finally { p.restore(); }
  });
});

test('page: Escape that lets go of the mouse gives up the routine and opens no pause menu; without a routine it is left alone', async () => {
  await withRig({ headless: false }, async (r) => {
    const p = fakePage();
    try {
      await r.jobsModule.init();
      r.run(0.1);
      let paused = 0;
      const pointer = (locked: boolean): void => { p.page.pointerLockElement = locked ? {} : null; p.page.dispatchEvent(new Event('pointerlockchange')); };
      p.page.addEventListener('pointerlockchange', () => { if (!p.page.pointerLockElement) paused++; });
      pointer(true); pointer(false);
      assert.equal(paused, 1);
      pointer(true); r.begin(cafes[0]!); pointer(false);
      assert.deepEqual([paused, r.jobs.routine], [1, null]);
      pointer(true); r.begin(cafes[0]!); p.state.focus = false; pointer(false);
      assert.equal(paused, 2, 'another window has the focus: the pause menu opens');
      assert.equal(r.jobs.routine?.kind, 'barista');
      r.jobsModule.dispose();
    } finally { p.restore(); }
  });
});

// ---- sound, scene, end

function fakeAudio() {
  const log = { starts: 0, bad: [] as string[], closed: 0 };
  const check = (v: number, t: number, positive: boolean): void => { if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (positive && v <= 0)) log.bad.push(v + ' at ' + t); };
  const param = () => ({ setValueAtTime(v: number, t: number) { check(v, t, false); }, exponentialRampToValueAtTime(v: number, t: number) { check(v, t, true); } });
  const source = () => ({ connect() {}, start(t: number) { check(0, t, false); log.starts++; }, stop(t: number) { check(0, t, false); } });
  const ctx = {
    currentTime: 2, sampleRate: 48000, state: 'running', destination: {}, async resume() {}, async close() { log.closed++; },
    createOscillator: () => ({ type: 'sine', frequency: param(), ...source() }), createGain: () => ({ gain: param(), connect() {} }), createBiquadFilter: () => ({ type: 'lowpass', frequency: param(), Q: param(), connect() {} }),
    createBuffer: (_c: number, n: number, sampleRate: number) => { const data = new Float32Array(n); return { sampleRate, getChannelData: () => data }; }, createBufferSource: () => ({ buffer: null, ...source() }),
  };
  return { ctx: ctx as unknown as SynthAudioContext, log };
}

test('sound: every routine is heard, with numbers Web Audio accepts, and a context of others is not closed', async () => {
  const { ctx, log } = fakeAudio();
  await withRig({ audio: ctx }, (r) => {
    const heard = (f: () => void): void => { const n = log.starts; f(); assert.ok(log.starts > n); };
    heard(() => { r.begin(cafes[0]!); });
    heard(() => { r.jobs.choose(r.right()); });
    r.run(1);
    heard(() => { r.jobs.choose((r.right() % 3) + 1); });
    r.jobs.cancel('esc');
    heard(() => { r.begin(desks[0]!); });
    heard(() => { r.run(STUDY_S + 0.2); });
    heard(() => { r.begin(board); });
    heard(() => { r.jobs.file('photo', r.jobs.assignment!); });
  });
  assert.deepEqual(log.bad, []);
  assert.equal(log.closed, 0);
});

test('budget and end: nothing in the 3D scene, and dispose twice gives back offers, keys and photo mode', async () => {
  const w = fakeWindow(), enter = PhotoModeController.prototype.enter;
  try {
    await withRig({}, async (r) => {
      const things = r.s.scene.children.length;
      assert.notEqual(PhotoModeController.prototype.enter, enter);
      r.begin(cafes[0]!); r.serve(); r.begin(desks[0]!); r.run(9); r.begin(board);
      r.jobsModule.frame!.ui!({ frameDt: 0.1, alpha: 1, tick: 0 });
      assert.equal(r.s.scene.children.length, things);
      assert.deepEqual(Object.keys(r.jobsModule.frame!), ['ui']);
      r.jobsModule.dispose();
      r.jobsModule.dispose();
      assert.equal(campusJobsOf(r.s), null);
      assert.equal(PhotoModeController.prototype.enter, enter);
      assert.ok(!r.game.sandbox.offers().actions.some((a) => a.id.startsWith('jobs:')));
      assert.equal(w.press('Escape').defaultPrevented, false);
      r.at(cafes[0]!);
      assert.equal(r.prompt(), null);
      await r.jobsModule.init();
      r.run(0.1);
      assert.equal(r.prompt(), '카페 알바 시작', 'it can start again');
    });
  } finally { w.restore(); }
});

test('wiring: the patch adds one import and one entry right after campusCodex', () => {
  const patch = readFileSync(root + 'patches/w9_campus_jobs_wiring.patch', 'utf8'), modules = readFileSync(root + 'src/app/modules.ts', 'utf8');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1));
  const added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as campusJobs } from '../gameplay/campus_jobs/module.ts';");
  assert.equal(added[1], removed[0]!.replace('campusCodex, ', 'campusCodex, campusJobs, '));
  // Before the patch the old line is there, after it the new one.
  const wired = modules.includes(added[0]!);
  if (wired) assert.match(modules, /^export const MODULES.*campusCodex, campusJobs, /m);
  else assert.ok(modules.includes(removed[0]!), 'the patch no longer fits src/app/modules.ts');
});
