/**
 * Campus sports: three challenges on the real map with real physics, real key input, the running Game, dynamic_events, ku_activities,
 * world_interactions and npc_interactions beside them.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { DoubleSide, InstancedMesh, Light, PerspectiveCamera, Scene } from 'three/webgpu';
import type { Material } from 'three/webgpu';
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
import { treesOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Action } from '../../src/contracts/input.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import { yawOf } from '../../src/contracts/math.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import {
  ALL3_BONUS_WON, ALL3_KEY, betterOf, campusSportsOf, CARD_BOTTOM_PX, CARD_GAP_PX, createCampusSports, finite, HOOPS, HoopsChallenge,
  hoopsWon, MIN_LEVEL, placeCard, SPORT_SPOTS, SPORTS_CSS, SPRINT, SprintChallenge, sprintWon, SportsSynth, spotOf, STAIRS, StairsChallenge, stairsWon,
} from '../../src/gameplay/campus_sports/index.ts';
import type { ChallengeInput, SportKind, SynthAudioContext } from '../../src/gameplay/campus_sports/index.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { campusJobsOf, createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { createDynamicEvents } from '../../src/gameplay/dynamic_events/module.ts';
import { Game } from '../../src/gameplay/game.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { load as loadSave } from '../../src/gameplay/save.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { site as anamBakery } from '../../src/places/anam_front_district/generated/anam_bakery.ts';
import { site as chamsariKaraoke } from '../../src/places/anam_front_district/generated/chamsari_karaoke.ts';
import { anchorsOf as frontAnchors } from '../../src/places/anam_front_district/site.ts';
import { site as shopBunsik } from '../../src/places/anam_interiors/generated/shop_bunsik.ts';
import { site as shopCu } from '../../src/places/anam_interiors/generated/shop_cu.ts';
import { site as shopWaffle } from '../../src/places/anam_interiors/generated/shop_waffle.ts';
import { anchorsOf as shopAnchors } from '../../src/places/anam_interiors/site.ts';
import { HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { site as hanaSquare } from '../../src/places/hana_sci/generated/hana_square.ts';
import { site as scienceLibrary } from '../../src/places/hana_sci/generated/science_library.ts';
import { SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { hall as jeonggyeong } from '../../src/places/media_jeonggyeong/generated/jeonggyeong.ts';
import { hall as mediaHall } from '../../src/places/media_jeonggyeong/generated/media_hall.ts';
import { site as centralLibrary } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as lgPosco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as skFuture } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createTestApi } from '../../src/testing/api.ts';
import { createWorld } from '../../src/world/world.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, navBuffer, world } from '../world/load.ts';

const root = new URL('../../', import.meta.url);
const source = (path: string): string => readFileSync(new URL(path, root), 'utf8');
const readJson = (rel: string): unknown => JSON.parse(source('public/content/' + rel + '.json'));
const loadContent = (): Content => checkContent({
  activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'),
  missions: ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) }))),
}, contentSpecs);
const content = loadContent();

// ---- every place where E already does something

interface Site { readonly origin: readonly number[]; readonly yaw: number; readonly anchors: readonly { readonly id: string; readonly kind: string; readonly position: readonly number[]; readonly yaw: number }[] }
const placeOf = (id: string, anchors: readonly Anchor[], center: readonly number[]): PlaceDefinition => ({
  id, label: id, buildingIds: [], center: { x: center[0]!, y: center[1]!, z: center[2]! }, preloadRadius: 1, activeRadius: 1, anchors: [...anchors], floors: [], load: async () => {}, unload() {},
});
const siteOf = (id: string, site: Site): PlaceDefinition => {
  const [ox, oy, oz] = site.origin as [number, number, number], c = Math.cos(site.yaw), n = Math.sin(site.yaw);
  return placeOf(id, site.anchors.map((a) => {
    const [x, y, z] = a.position as [number, number, number];
    return { id: a.id, kind: a.kind as AnchorKind, position: { x: ox + x * c + z * n, y: oy + y, z: oz - x * n + z * c }, yaw: a.yaw + site.yaw };
  }), site.origin);
};
const houseOf = (id: string): PlaceDefinition => {
  const h = HOUSES.find((q) => q.id === id)!;
  return placeOf(id, h.anchors.map((a) => ({ id: id + '.' + a.id, kind: a.kind as AnchorKind, position: { x: a.position[0]!, y: a.position[1]!, z: a.position[2]! }, yaw: a.yaw })), [h.ring[0]![0]!, h.origin[1]!, h.ring[0]![1]!]);
};
const hospitalOf = (id: string): PlaceDefinition => siteOf('hospital_district.' + id, HOSPITAL_SITES.find((q) => q.id === id)! as unknown as Site);
const INDOORS: readonly PlaceDefinition[] = [
  siteOf('central_library', centralLibrary), siteOf('science_library', scienceLibrary), siteOf('hana_square', hanaSquare), siteOf('sk_future', skFuture),
  siteOf('samsung_centennial', samsung), siteOf('lg_posco', lgPosco), siteOf('jeonggyeong', jeonggyeong.site), siteOf('media-hall', mediaHall.site),
  hospitalOf('atrium'), hospitalOf('pharmacies'), houseOf('beophu_cafe'), houseOf('beophu_diner'),
  placeOf('chamsari_karaoke', frontAnchors(chamsariKaraoke), [0, 0, 0]), placeOf('anam_bakery', frontAnchors(anamBakery), [0, 0, 0]),
  placeOf('shop_cu', shopAnchors(shopCu), [0, 0, 0]), placeOf('shop_waffle', shopAnchors(shopWaffle), [0, 0, 0]), placeOf('shop_bunsik', shopAnchors(shopBunsik), [0, 0, 0]),
];

type Point = { id: string; x: number; z: number };
/** Every "at": [x, z] and { x, z } below a value, whatever it is called. */
function everyAt(value: unknown, id: string, out: Point[]): void {
  if (Array.isArray(value)) { value.forEach((v, i) => { everyAt(v, id + '.' + i, out); }); return; }
  if (typeof value !== 'object' || value === null) return;
  const o = value as Record<string, unknown>;
  if (Array.isArray(o.at) && typeof o.at[0] === 'number' && typeof o.at[1] === 'number') out.push({ id: id + ':' + String(o.id ?? o.label ?? ''), x: o.at[0], z: o.at[1] });
  if (typeof o.x === 'number' && typeof o.z === 'number') out.push({ id, x: o.x, z: o.z });
  for (const [k, v] of Object.entries(o)) if (k !== 'at') everyAt(v, id + '.' + k, out);
}
async function existingSpots(): Promise<Map<string, Point[]>> {
  const groups = new Map<string, Point[]>(), group = (name: string): Point[] => { const list: Point[] = []; groups.set(name, list); return list; };
  const missions = group('missions'); for (const q of [...content.activities, ...content.missions]) missions.push({ id: q.id, x: q.at[0], z: q.at[1] });
  everyAt(readJson('map'), 'map', group('map'));
  const ku = group('ku_activities'); everyAt((readJson('ku_activities') as { activities: { id: string; at: unknown; altSpots?: unknown }[] }).activities.map(({ id, at, altSpots }) => ({ id, at, altSpots })), 'ku', ku);
  everyAt((readJson('events/world_events') as { events: unknown }).events, 'event', group('dynamic_events'));
  const facilities = group('world_interactions'); for (const q of allInteractionPoints()) facilities.push({ id: q.id, x: q.at[0], z: q.at[1] });
  const interiors = group('interiors');
  BOARDS.forEach(([x, z, yaw], i) => { interiors.push({ id: 'board ' + i, x, z }, { id: 'board front ' + i, x: x - Math.sin(yaw) * 1.1, z: z - Math.cos(yaw) * 1.1 }); });
  for (const [id, plan] of Object.entries(PLACES)) {
    const place = INDOORS.find((p) => p.id === id); assert.ok(place, 'no site for the rooms of ' + id);
    const frame = frameOf(place, plan.ref); assert.ok(frame, 'no frame for ' + id);
    for (const q of plan.spots) { const [x, z] = inFrame(frame, q.at[0], q.at[2]); interiors.push({ id: q.id, x, z }); }
  }
  const h = await harness({ x: 0, z: 0 }); for (const p of INDOORS) h.s.places.register(p);
  const npc = group('npc_interactions'); for (const q of npcInteractionsOf(h.s)!.indoor.resolvedSpots()) npc.push({ id: q.id, x: q.x, z: q.z });
  const jobs = group('campus_jobs'); for (const q of [...JOB_SPOTS, ...PRESS_SITES]) jobs.push({ id: q.id, x: q.at[0], z: q.at[1] });
  group('campus_festival').push({ id: 'cheer', x: CHEER_SPOT[0], z: CHEER_SPOT[1] });
  const life = group('street_life'); life.push({ id: 'beojji', ...BEOJJI_HOME });
  const animals = group('campus_animals'); for (const d of DOG_SPECS) for (const [x, z] of [d.home, ...d.patrol]) animals.push({ id: d.id, x, z });
  return groups;
}

// ---- the running game

(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: (t: number) => void): number => { setImmediate(() => { f(0); }); return 0; };

/** Checks every number that reaches an AudioParam. */
function fakeAudio() {
  const log: { op: string; v: number; t: number }[] = [], bad: string[] = []; let sources = 0, closed = 0;
  const param = (): AudioParam => { const f = (op: string) => (v: number, t: number): void => { log.push({ op, v, t }); if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) bad.push([op, v, t].join(' ')); }; return { value: 0, setValueAtTime: f('set'), linearRampToValueAtTime: f('lin'), exponentialRampToValueAtTime: f('exp') } as unknown as AudioParam; };
  const node = () => ({ frequency: param(), gain: param(), Q: param(), type: '', buffer: null, connect() {}, start(t: number) { sources++; if (!Number.isFinite(t)) bad.push('start ' + t); }, stop(t: number) { if (!Number.isFinite(t)) bad.push('stop ' + t); } });
  const context = {
    currentTime: 1.5, sampleRate: 48000, state: 'running', destination: {}, resume: async () => {}, close: async () => { closed++; },
    createOscillator: node, createGain: node, createBiquadFilter: node, createBufferSource: node, createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
  };
  return { context: context as unknown as SynthAudioContext, raw: context, log, bad, get sources() { return sources; }, get closed() { return closed; } };
}

interface Harness {
  s: Services; api: ReturnType<typeof createTestApi>; game: Game; sports: GameModule; modules: GameModule[]; errors: string[]; paid: { delta: number; reason: string }[]; audio: ReturnType<typeof fakeAudio>;
  step(n: number): Promise<void>; press(a: Action, ticks?: number): Promise<void>; saved(): SaveV1;
}
const open: Harness[] = [];
const games = new WeakMap<Services, Game>(), { script } = Game.prototype;
Game.prototype.script = function (this: Game, c): void { games.set(this.s, this); script.call(this, c); };
after(() => { for (const h of open) for (const m of [...h.modules].reverse()) m.dispose(); });

async function harness(at: { x: number; z: number }, progress: Record<string, number> = {}): Promise<Harness> {
  const errors: string[] = [], storage = new Map<string, string>(), fail = (w: string, e: unknown): void => { errors.push(w + ': ' + (e instanceof Error ? e.stack : String(e))); };
  const random = createRandom(7), input = createInput(), entities = createEntityStore(), bus = createEventBus(fail), environment = createEnvironment(), audio = fakeAudio();
  const none = <T>(name: string): T => new Proxy({}, { get(_, k) { throw new Error(name + '.' + String(k) + ' is not there without a screen'); } }) as T;
  const places = createPlaces(() => s, fail);
  const s: Services = {
    world: createWorld(file, navBuffer()), physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events: bus, input: input.port, assets: none('assets'),
    places: places.registry, quality: createQuality('low'), hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n) => random.stream(n),
    save: createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } }),
  };
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), sports = createCampusSports(s, { headless: true, audioContext: audio.context });
  const modules = [environment.module, physicsModule(s), createGameplay(s, () => Promise.resolve(loadContent())), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(readJson('ku_activities'))), sports, createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }), player.module, cam.module];
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { bus.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  const paid: Harness['paid'] = []; bus.on('money.changed', ({ delta, reason }) => { paid.push({ delta, reason }); });
  for (const m of modules) await m.init();
  const y = s.world.ground(at.x, at.z)!.y; player.control.spawn({ x: at.x, y: y + 0.02, z: at.z }, 0);
  const api = createTestApi({
    s, loop, input, player: player.control, rig: cam.rig, random, seed: 7, places, assets: { pending: 0 }, begin() { s.hud.screen = 'playing'; input.port.setContext('foot'); },
    view: { perf: () => ({ frames: 0, cpuP50: 0, cpuP95: 0, cpuP99: 0, gpuP50: null, gpuP95: null, drawCalls: 0, triangles: 0 }), resetPerf() {} }, errors: { list: [] as never, add: ((_w: string, e: unknown) => { fail('api', e); }) as never, attach() {} },
  });
  const save: SaveV1 = {
    version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 840, player: { position: { x: at.x, y, z: at.z }, yaw: 0, health: 100, money: 20000, credits: 10, warningPoints: 0 },
    missions: Object.fromEntries([...content.missions, { id: 'opening' }].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])), collectibles: [], unlockedRespawns: [], progress,
  };
  await api.start({ seed: 7, save }); environment.port.setWeather('clear', 0); environment.port.timeScale = 0;
  await api.step(4); const game = games.get(s); assert.ok(game, errors.join('\n'));
  const h: Harness = {
    s, api, game, sports, modules, errors, paid, audio, step: (n) => api.step(n),
    async press(a, ticks = 2) { input.port.inject(a, 1, ticks); await api.step(ticks + 2); },
    saved: () => JSON.parse([...storage.values()][0]!) as SaveV1,
  };
  open.push(h); return h;
}
const atSpot = (kind: SportKind, progress: Record<string, number> = {}): Promise<Harness> => harness({ x: spotOf(kind).at[0], z: spotOf(kind).at[1] }, progress);
const sportsOf = (h: Harness) => campusSportsOf(h.s)!;
const me = (h: Harness) => h.s.entities.get(h.s.entities.playerId)!;
const offersOf = (h: Harness): string[] => h.game.sandbox.offers().actions.map((a) => a.id);
async function begin(h: Harness, kind: SportKind): Promise<void> {
  assert.deepEqual(h.s.hud.prompt, { key: 'E', text: spotOf(kind).offer });
  await h.press('interact'); assert.equal(sportsOf(h).active, kind);
}
/** Shoots until the five shots are over. goals: how many are meant to go in. */
async function shoot(h: Harness, goals: number): Promise<void> {
  for (let tick = 0, shot = 0; sportsOf(h).active && tick < 3000; tick++) {
    const { bar, pips, line } = sportsOf(h).view!, now = pips!.indexOf('now');
    const inside = bar.value > bar.zone![0] + 0.02 && bar.value < bar.zone![1] - 0.02, far = bar.value > 0.95;
    if (now === shot && /바늘/.test(line) && (shot < goals ? inside : far)) { h.s.input.inject('jump', 1, 1); shot++; }
    await h.step(1);
  }
  assert.equal(sportsOf(h).active, null);
}
/** Runs the lap by the keyboard: forward and sprint, with the camera turned to the next ring. */
async function lap(h: Harness, sprint = true): Promise<void> {
  for (let tick = 0; sportsOf(h).active && tick < 4000; tick++) {
    const next = sportsOf(h).view!.pips!.indexOf('now'), ring = SPRINT.rings[next]!, p = me(h).position;
    h.api.look(yawOf(ring[0] - p.x, ring[1] - p.z), -0.2); h.s.input.inject('moveForward', 1, 2); if (sprint) h.s.input.inject('sprint', 1, 2);
    await h.step(1); if (next >= 0) assert.ok(sportsOf(h).drawCalls <= 2);
  }
}
/** One step every so many ticks, left and right in turn. */
async function climb(h: Harness, every: number): Promise<void> {
  for (let tick = 0, foot = 0; sportsOf(h).active && tick < 1200; tick++) { if (tick % every === 0) h.s.input.inject(foot++ % 2 ? 'moveRight' : 'moveLeft', 1, 1); await h.step(1); }
  assert.equal(sportsOf(h).active, null);
}
const slope = (x: number, z: number): number => Math.acos(Math.min(1, world.ground(x, z)!.normal.y)) * 180 / Math.PI;
const idle: ChallengeInput = { shoot: false, left: false, right: false, x: 0, z: 0, height: 0 };
const mute = (): SportsSynth => new SportsSynth({ context: null });

// ---- places

test('01 three sports lie at their landmarks on world.json', () => {
  assert.deepEqual(SPORT_SPOTS.map((q) => [q.kind, q.progressKey]), [['hoops', 'sports.hoops'], ['sprint', 'sports.sprint'], ['stairs', 'sports.stairs']]);
  const gym = world.buildings.find((b) => b.name === '화정체육관')!, [hx, hz] = spotOf('hoops').at;
  assert.ok(Math.min(...gym.ring.map(([x, z]) => Math.hypot(x - hx, z - hz))) < 12, 'in front of the gym');
  const field = file.areas.find((a) => a.name === '녹지운동장')!, inside = (x: number, z: number): boolean => field.ring.reduce((on, [ax, az], i) => { const [bx, bz] = field.ring[(i + 1) % field.ring.length]!; return az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax ? !on : on; }, false);
  for (const [x, z] of [spotOf('sprint').at, ...SPRINT.rings]) assert.ok(inside(x, z), 'on the field');
  const stairs = file.roads.filter((r) => r.name === '애기능 산책로' && r.kind === 'steps').flatMap((r) => r.pts), [sx, sz] = spotOf('stairs').at;
  assert.ok(Math.min(...stairs.map(([x, z]) => Math.hypot(x - sx, z - sz))) < 5, 'at the foot of the stairs');
});
test('02 all places stand on flat open ground outside buildings, roads and holes, and can be walked to', () => {
  for (const { kind, at: [x, z] } of [...SPORT_SPOTS, ...SPRINT.rings.map((at, i) => ({ kind: 'ring ' + i, at }))]) {
    const around = Array.from({ length: 16 }, (_, i) => [x + Math.cos(i * Math.PI / 8) * 1.5, z + Math.sin(i * Math.PI / 8) * 1.5] as const);
    for (const [px, pz] of [[x, z] as const, ...around]) {
      assert.ok(world.ground(px, pz), kind + ' has ground'); assert.equal(world.buildingAt(px, pz), null, kind + ' is outside');
      const road = world.nearestRoad(px, pz, { drivable: true, maxDistance: 40 }); assert.ok(!road || road.distance > road.width / 2 + 1, kind + ' is off the road');
      assert.ok(slope(px, pz) < (kind.startsWith('ring') ? 10 : 6), kind + ' is flat: ' + slope(px, pz).toFixed(1));
    }
    assert.ok((world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk')?.length ?? 0) > 1, kind + ' can be reached');
  }
});
test('03 every existing E spot is at least 3 m away', async () => {
  const groups = await existingSpots(); let n = 0;
  for (const [name, least] of [['missions', 100], ['map', 100], ['ku_activities', 5], ['dynamic_events', 10], ['world_interactions', 40], ['interiors', 30], ['npc_interactions', 17], ['campus_jobs', 11], ['campus_festival', 1], ['street_life', 1], ['campus_animals', 12]] as const) assert.ok(groups.get(name)!.length >= least, name + ' has ' + groups.get(name)!.length);
  for (const [name, points] of groups) for (const p of points) { n++; for (const q of SPORT_SPOTS) { const d = Math.hypot(p.x - q.at[0], p.z - q.at[1]); assert.ok(d >= 3, q.kind + ' is ' + d.toFixed(2) + ' m from ' + name + ' ' + p.id); } }
  assert.ok(n > 300); for (const a of SPORT_SPOTS) for (const b of SPORT_SPOTS) assert.ok(a === b || Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 20);
});
test('04 the lap is 200 m, free of buildings, trees, roads and mission offers, and has no steep part', () => {
  const ix = loadIndex(world), path = [spotOf('sprint').at, ...SPRINT.rings]; let length = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1]!, [bx, bz] = path[i]!, d = Math.hypot(bx - ax, bz - az); length += d;
    for (let t = 0; t <= 1; t += 1 / d) {
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t; assert.equal(world.buildingAt(x, z), null); assert.ok(slope(x, z) < 14); const road = world.nearestRoad(x, z, { drivable: true, maxDistance: 20 }); assert.ok(!road || road.distance > road.width / 2 + 2);
      for (const tree of treesOf(ix, chunkOf(x, z))) assert.ok(Math.hypot(tree.x - x, tree.z - z) > 1.5, 'a tree stands in the way');
      for (const q of [...content.missions, ...content.activities]) assert.ok(Math.hypot(q.at[0] - x, q.at[1] - z) > 4.5, q.id + ' is offered on the lap');
    }
  }
  assert.ok(Math.abs(length - 200) < 0.5, 'length ' + length.toFixed(2));
});

// ---- rules

test('05 rewards follow the rules', () => {
  assert.deepEqual([0, 1, 4, 5].map(hoopsWon), [0, 1000, 4000, 8000]);
  assert.deepEqual([20, 32, 32.01, 45, 45.01].map(sprintWon), [5500, 5500, 3500, 3500, 0]);
  assert.deepEqual([0, STAIRS.goal - 1, STAIRS.goal, 60, STAIRS.top, 200].map(stairsWon), [0, 0, 3000, 3800, 4500, 4500]);
  assert.deepEqual([betterOf('hoops', 3, 2), betterOf('hoops', 3, 5), betterOf('sprint', 30, 40), betterOf('sprint', 40, 30), betterOf('sprint', 0, 30), betterOf('stairs', NaN, 50), betterOf('stairs', undefined, 50)], [3, 5, 30, 30, 30, 50, 50]);
});
test('06 the sweet spot decides, from its first to its last share', () => {
  for (const [edge, goal] of [[-0.001, false], [0.001, true], [0.999, true], [1.001, false]] as const) {
    const run = new HoopsChallenge(() => 0.5, mute()), [from, to] = run.zone, want = from + (to - from) * edge, dt = 1e-4;
    let t = 0; while (run.needle < want) { run.tick(dt, idle); t += dt; if (t > 2) assert.fail('the needle never came'); }
    run.tick(0, { ...idle, shoot: true }); assert.equal(run.phase, 'flight'); run.tick(HOOPS.flightS, idle); assert.deepEqual(run.shots, [goal], 'edge ' + edge);
  }
});
test('07 rings count only in their order and only near the ground', () => {
  const run = new SprintChallenge(mute()), at = (i: number, height = 0): ChallengeInput => ({ ...idle, x: SPRINT.rings[i]![0], z: SPRINT.rings[i]![1], height });
  run.tick(1, at(3)); assert.equal(run.running, false); run.tick(1, at(2)); assert.equal(run.running, true); assert.equal(run.next, 0);
  run.tick(1, at(0, 9)); assert.equal(run.next, 0); run.tick(1, at(0)); assert.equal(run.next, 1); run.tick(1, at(3)); assert.equal(run.next, 1); run.tick(1, at(1)); run.tick(1, at(2)); const end = run.tick(1, at(3)); assert.ok(end?.ok); assert.equal(end.record, run.elapsedS);
});
test('08 only alternating steps count, and a repeated foot costs one', () => {
  const run = new StairsChallenge(mute()), press = (k: 'left' | 'right' | null): void => { run.tick(0.01, { ...idle, left: k === 'left', right: k === 'right' }); };
  press('left'); press('right'); press('left'); assert.equal(run.steps, 3); press('left'); assert.equal(run.steps, 2); press(null); assert.equal(run.steps, 2); press('right'); assert.equal(run.steps, 3);
});

// ---- played through

test('09 hoops: E, five goals with Space, swishes, 8,000 won and the record in the save', async () => {
  const h = await atSpot('hoops'), money = inspect().hud.money; await begin(h, 'hoops');
  const before = h.audio.sources; await shoot(h, 5);
  const { receipt } = sportsOf(h); assert.deepEqual({ ...receipt }, { kind: 'hoops', ok: true, won: 8000, record: 5, best: 5, newBest: true, all3: false });
  assert.deepEqual(h.paid.filter((q) => q.reason === 'sports:hoops'), [{ delta: 8000, reason: 'sports:hoops' }]); assert.equal(h.saved().progress['sports.hoops'], 5); assert.equal(h.saved().player.money, money + 8000);
  assert.ok(h.audio.sources > before + 10); assert.deepEqual(h.audio.bad, []); assert.deepEqual(h.errors, []);
});
test('10 hoops: misses pay nothing, a lower score keeps the record, and the player can move again', async () => {
  const h = await atSpot('hoops', { 'sports.hoops': 4 }); await begin(h, 'hoops'); assert.equal(me(h).authority, 'script'); await shoot(h, 2);
  assert.equal(sportsOf(h).receipt!.won, 2000); assert.equal(h.saved().progress['sports.hoops'], 4); assert.equal(me(h).authority, 'physics');
  const { x, z } = me(h).position; h.s.input.inject('moveForward', 1, 30); await h.step(40); assert.ok(Math.hypot(me(h).position.x - x, me(h).position.z - z) > 0.8);
});
test('11 hoops: five misses are no clear and leave no record', async () => {
  const h = await atSpot('hoops'); await begin(h, 'hoops'); await shoot(h, 0);
  assert.equal(sportsOf(h).receipt!.ok, false); assert.equal(h.game.g.progress['sports.hoops'], undefined); assert.deepEqual(h.paid, []);
});
test('12 sprint: a clean run by keyboard wins gold within 32 s', async (t) => {
  const h = await atSpot('sprint'); await begin(h, 'sprint'); assert.equal(sportsOf(h).drawCalls, 2); await lap(h);
  const { receipt } = sportsOf(h); t.diagnostic('lap ' + receipt!.record + ' s'); assert.ok(receipt!.ok); assert.ok(receipt!.record <= SPRINT.goldS && receipt!.record > 24, 'took ' + receipt!.record); assert.equal(receipt!.won, 5500);
  assert.equal(h.saved().progress['sports.sprint'], receipt!.record); assert.equal(sportsOf(h).drawCalls, 0); assert.deepEqual(h.errors, []);
});
test('13 sprint: a run without the sprint key is a normal clear and keeps the better time', async (t) => {
  const h = await atSpot('sprint', { 'sports.sprint': 31.5 }); await begin(h, 'sprint'); await lap(h, false);
  const { receipt } = sportsOf(h); t.diagnostic('lap ' + receipt!.record + ' s'); assert.ok(receipt!.record > SPRINT.goldS && receipt!.record <= SPRINT.limitS, 'took ' + receipt!.record); assert.equal(receipt!.won, 3500); assert.equal(h.saved().progress['sports.sprint'], 31.5);
});
test('14 sprint: standing still runs out of time without a reward', async () => {
  const h = await atSpot('sprint'); await begin(h, 'sprint'); await h.step(60 * (SPRINT.graceS + SPRINT.limitS) + 30);
  assert.equal(sportsOf(h).active, null); assert.equal(sportsOf(h).receipt!.ok, false); assert.equal(sportsOf(h).drawCalls, 0); assert.deepEqual(h.paid, []); assert.equal(h.game.g.progress['sports.sprint'], undefined);
});
test('15 stairs: twelve seconds of A and D in turn pay 3,000 to 4,500 won', async () => {
  const h = await atSpot('stairs'); await begin(h, 'stairs'); const { x, z } = me(h).position; await climb(h, 10);
  const { receipt } = sportsOf(h); assert.ok(receipt!.ok); assert.ok(receipt!.record >= STAIRS.top - 2, 'steps ' + receipt!.record); assert.ok(receipt!.won >= 4300 && receipt!.won <= 4500); assert.equal(h.saved().progress['sports.stairs'], receipt!.record);
  assert.ok(Math.hypot(me(h).position.x - x, me(h).position.z - z) < 0.3, 'the player stays in place');
});
test('16 stairs: a slow pace misses the goal', async () => {
  const h = await atSpot('stairs'); await begin(h, 'stairs'); await climb(h, 24); assert.equal(sportsOf(h).receipt!.ok, false); assert.deepEqual(h.paid, []); assert.equal(h.game.g.progress['sports.stairs'], undefined);
});
test('17 the third clear brings the title and 3,000 won once, and the save loads again', async () => {
  const h = await atSpot('hoops', { 'sports.sprint': 35, 'sports.stairs': 50 }); await begin(h, 'hoops'); await shoot(h, 1);
  assert.equal(sportsOf(h).receipt!.all3, true); assert.ok(h.s.hud.toasts.some((q) => q.title === '안암 철인')); assert.equal(h.saved().progress[ALL3_KEY], 1);
  await h.step(10); await begin(h, 'hoops'); await shoot(h, 1); assert.equal(sportsOf(h).receipt!.all3, false); assert.deepEqual(h.paid.filter((q) => q.reason === 'sports:all3'), [{ delta: ALL3_BONUS_WON, reason: 'sports:all3' }]);
  h.game.g.progress['statue.met'] = 1; h.game.g.progress.luckUntilDay = 9; await h.step(10); await begin(h, 'hoops'); await shoot(h, 1); assert.equal(sportsOf(h).receipt!.won, 1100); assert.ok(h.s.hud.toasts.some((q) => q.body.includes('+1,100원')), 'the notice names what arrived');
  const loaded = loadSave(h.s.save); assert.equal(loaded.status, 'loaded');
});

// ---- beside everything else

test('18 a mission ends the challenge at once and gives the player back', async () => {
  const h = await atSpot('stairs'); await begin(h, 'stairs'); h.s.events.emit('mission.changed', { id: 'x', state: 'active', step: 0 }); await h.step(1);
  assert.equal(sportsOf(h).active, null); assert.equal(sportsOf(h).lastCancel, 'mission'); assert.equal(me(h).authority, 'physics');
  await h.step(4); await begin(h, 'stairs'); Object.defineProperty(h.game.missions, 'running', { configurable: true, get: () => ({ id: 'm' }) }); await h.step(1); assert.equal(sportsOf(h).lastCancel, 'mission'); assert.equal(sportsOf(h).active, null); assert.equal(sportsOf(h).blocked(), 'mission'); assert.ok(!offersOf(h).some((q) => q.startsWith('campus_sports')));
  delete (h.game.missions as unknown as Record<string, unknown>).running; assert.deepEqual(h.paid, []);
});
test('19 getting into a car ends the sprint, and nothing is offered from the seat', async () => {
  const h = await atSpot('sprint'); await begin(h, 'sprint'); assert.equal(sportsOf(h).drawCalls, 2);
  const { x, z } = me(h).position, car = h.game.body.spawnVehicle('sedan', x + 3, z, 0); h.game.body.sit(car); await h.step(1);
  assert.equal(sportsOf(h).active, null); assert.equal(sportsOf(h).lastCancel, 'vehicle'); assert.equal(sportsOf(h).drawCalls, 0); assert.equal(sportsOf(h).blocked(), 'vehicle'); assert.equal(sportsOf(h).start('sprint'), false); assert.ok(!offersOf(h).some((q) => q.startsWith('campus_sports')));
});
test('20 a warning, a chase, a fall, a KU activity and a shift in the cafe end or prevent a challenge', async () => {
  const h = await atSpot('hoops'); await begin(h, 'hoops'); h.game.warning.reset(30); await h.step(1); assert.equal(sportsOf(h).lastCancel, 'pursuit'); assert.equal(sportsOf(h).start('hoops'), false); h.game.warning.reset(0); await h.step(3);
  const { sim } = h.s; assert.ok(sportsOf(h).start('hoops')); h.s.sim = Object.create(sim, { pursuit: { value: { state: 'chasing', pursuers: 1, escape: 0 } } }) as Services['sim']; await h.step(1); assert.equal(sportsOf(h).lastCancel, 'pursuit'); h.s.sim = sim; await h.step(1);
  assert.ok(sportsOf(h).start('hoops')); h.s.events.emit('entity.downed', { id: h.s.entities.playerId, by: null }); await h.step(1); assert.equal(sportsOf(h).lastCancel, 'downed'); assert.equal(me(h).authority, 'physics');
  const ku = kuManagerOf(h.s)!; ku.start('ku-cheer-battle'); assert.equal(sportsOf(h).blocked(), 'event'); assert.equal(sportsOf(h).start('hoops'), false); ku.abort(); await h.step(2);
  const { jobs } = campusJobsOf(h.s)!; assert.equal(sportsOf(h).blocked(), null); assert.ok(jobs.start(JOB_SPOTS.find((q) => q.kind === 'study')!)); assert.equal(sportsOf(h).blocked(), 'event'); assert.equal(sportsOf(h).start('hoops'), false); jobs.cancel('esc'); assert.equal(sportsOf(h).blocked(), null);
});
test('21 a prompt that is already there is never replaced', async () => {
  const h = await atSpot('hoops'), [x, z] = spotOf('hoops').at, { eats } = h.game.content.map as unknown as { eats: unknown[] };
  eats.push({ id: 'cart', kind: 'cafe', label: '수레', item: '커피', price: 100, at: [x + 1.2, z] }); await h.step(2); assert.equal(h.s.hud.prompt!.text, '커피 100원'); eats.pop(); await h.step(2); assert.equal(h.s.hud.prompt!.text, spotOf('hoops').offer);
  const car = h.game.body.spawnVehicle('sedan', x + 2.2, z, 0); await h.step(3); assert.match(h.s.hud.prompt!.text, /타기$/); h.game.body.removeVehicle(car); await h.step(2); assert.equal(h.s.hud.prompt!.text, spotOf('hoops').offer);
});
test('22 while a challenge runs E only gives up, and the offers come back afterwards', async () => {
  const h = await atSpot('stairs'); const before = offersOf(h); await begin(h, 'stairs'); assert.deepEqual(offersOf(h), ['campus_sports:quit']);
  await h.step(60); assert.equal(h.s.hud.prompt!.text, '도전 그만두기'); await h.press('interact'); assert.equal(sportsOf(h).lastCancel, 'quit'); assert.equal(sportsOf(h).active, null); await h.step(3); assert.deepEqual(offersOf(h), before); assert.equal(me(h).authority, 'physics');
});
test('23 a menu stops the clock of a challenge', async () => {
  const h = await atSpot('stairs'); await begin(h, 'stairs'); await climbSome(h, 30); const line = sportsOf(h).view!.line; h.s.hud.screen = 'paused'; await h.step(300); assert.equal(sportsOf(h).view!.line, line); assert.equal(sportsOf(h).active, 'stairs'); h.s.hud.screen = 'playing'; await h.step(30); assert.notEqual(sportsOf(h).view!.line, line);
});
async function climbSome(h: Harness, ticks: number): Promise<void> { for (let i = 0; i < ticks; i++) { if (i % 10 === 0) h.s.input.inject(i % 20 ? 'moveRight' : 'moveLeft', 1, 1); await h.step(1); } }

// ---- drawing, sound and page

test('24 nothing is drawn until a sprint runs, then at most two instanced calls without light, shadow or collider', async () => {
  const h = await atSpot('sprint'), { rings } = sportsOf(h); assert.ok(rings); assert.equal(rings.root.visible, false); assert.equal(sportsOf(h).drawCalls, 0);
  const statics = h.s.physics.addStatic; let solids = 0; h.s.physics.addStatic = (...a) => { solids++; return statics.apply(h.s.physics, a); };
  await begin(h, 'sprint'); const meshes: InstancedMesh[] = []; rings.root.traverse((o) => { assert.ok(!(o instanceof Light)); assert.equal(o.castShadow, false); if ((o as InstancedMesh).isMesh) { assert.ok(o instanceof InstancedMesh); meshes.push(o); } });
  assert.equal(meshes.length, 2); assert.equal(sportsOf(h).drawCalls, 2); assert.equal(rings.rings.count, SPRINT.rings.length); assert.equal(solids, 0); h.s.physics.addStatic = statics;
  for (const m of meshes) { const q = m.material as Material; assert.ok(!Array.isArray(q) && (!q.transparent || q.side !== DoubleSide || q.forceSinglePass), 'three.js draws a see-through double-sided material twice'); assert.ok([...m.instanceMatrix.array].every(Number.isFinite)); } sportsOf(h).cancel(); assert.equal(rings.root.visible, false); assert.equal(sportsOf(h).drawCalls, 0);
  assert.ok(sportsOf(h).start('sprint')); assert.equal(sportsOf(h).drawCalls, 2); sportsOf(h).cancel();
});
test('25 no AudioParam ever gets NaN, Infinity or an impossible ramp', () => {
  for (const hostile of [1.5, NaN, Infinity, -5, 0]) for (const rate of [48000, NaN, 0]) for (const volume of [1, 0, NaN, Infinity, -1]) {
    const a = fakeAudio(); Object.assign(a.raw, { currentTime: hostile, sampleRate: rate }); const synth = new SportsSynth({ context: a.context, volume: () => volume });
    synth.release(); synth.swish(); synth.rim(); synth.whistle(); synth.slip(); synth.cleared(); synth.failed(); for (const n of [0, 1, 4, NaN, Infinity, -Infinity, -9, 1e9]) { synth.ring(n); synth.step(true, n); synth.step(false, n); }
    assert.ok(a.log.length > 100); assert.deepEqual(a.bad, []); assert.equal(a.log.filter((q) => Number.isNaN(q.v) || Number.isNaN(q.t)).length, 0); if (volume === 0) assert.ok(a.log.filter((q) => q.op === 'lin').every((q) => q.v === MIN_LEVEL));
    synth.dispose(); synth.dispose(); const n = a.log.length; synth.swish(); assert.equal(a.log.length, n); assert.equal(a.closed, 0, 'an injected context belongs to its owner');
  }
  assert.deepEqual([finite(NaN, 5, 0, 9), finite(Infinity, 5, 0, 9), finite(-3, 5, 0, 9), finite(12, 5, 0, 9)], [5, 5, 0, 9]);
});
test('26 every style rule stays inside :where(.cs-root) and uses the KU Editorial colours', () => {
  const selectors = [...SPORTS_CSS.matchAll(/(?:^|})\s*([^{}]+)\{/g)].flatMap((m) => m[1]!.split(',').map((q) => q.trim())); assert.ok(selectors.length > 20);
  for (const q of selectors) { assert.ok(q.startsWith(':where(.cs-root)'), q); for (const c of q.matchAll(/\.([a-z][\w-]*)/g)) assert.ok(c[1]!.startsWith('cs-'), q); }
  for (const c of ['#8b0029', '#f6f1e7', '#1a1715']) assert.ok(SPORTS_CSS.includes(c)); assert.ok(!/!important|@import|gradient\(90deg|backdrop-filter/.test(SPORTS_CSS)); assert.match(SPORTS_CSS, /pointer-events:none/);
});
test('27 the card keeps clear of prompt, photo hint, phone dock and result slip at every window size', () => {
  for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 720], [2560, 1440], [900, 700], [420, 800]] as const) {
    const width = Math.min(400, w - 24), height = 112, prompt = { left: w / 2 - 120, right: w / 2 + 120, top: h - 66, bottom: h - 24 }, hint = { left: w / 2 - 130, right: w / 2 + 130, top: h - 170, bottom: h - 136 };
    const dock = w > 960 ? { left: w - 150, right: w - 22, top: h * 0.28 - 90, bottom: h * 0.28 + 90 } : { left: w - 142, right: w - 14, top: h - 268, bottom: h - 88 }, slip = { left: w - 390, right: w - 24, top: 75, bottom: 300 }, sub = { left: w / 2 - 300, right: w / 2 + 300, top: h - 250, bottom: h - 90 };
    for (const boxes of [[], [prompt], [prompt, hint, dock], [prompt, hint, dock, sub, ...(w > 900 ? [slip] : [])]]) {
      const bottom = placeCard(width, height, w, h, boxes), card = { left: (w - width) / 2, right: (w + width) / 2, top: h - bottom - height, bottom: h - bottom }; assert.ok(bottom >= CARD_BOTTOM_PX);
      for (const b of boxes) assert.ok(card.right <= b.left || card.left >= b.right || card.bottom + CARD_GAP_PX <= b.top || card.top >= b.bottom + CARD_GAP_PX, [w, h].join('x') + ' touches ' + JSON.stringify(b));
    }
  }
  assert.ok(placeCard(400, 112, 1280, 300, [{ left: 0, right: 1280, top: 0, bottom: 300 }]) + 112 <= 300, 'stays on the screen when there is no free place');
});
test('28 Escape gives up before the pause menu sees the key, by keyboard and by a released mouse', async () => {
  const h = await atSpot('hoops'), g = globalThis as Record<string, unknown>, on = new Map<string, (e: unknown) => void>(), page = { hasFocus: () => true, pointerLockElement: null as unknown, querySelector: (): unknown => null };
  const target = { addEventListener: (k: string, f: (e: unknown) => void) => { on.set(k, f); }, removeEventListener: (k: string) => { on.delete(k); } };
  const twin = createCampusSports(h.s, { audioContext: null }), was = { window: g.window, document: g.document }; h.sports.dispose();
  const paged = async (f: () => void | Promise<void>): Promise<void> => { g.window = target; g.document = Object.assign(page, target); try { await f(); } finally { for (const k of ['window', 'document'] as const) if (was[k] === undefined) delete g[k]; else g[k] = was[k]; } };
  await paged(() => twin.init()); const tick = (): void => { twin.tick!.script!({ tick: 0, dt: 1 / 60, timeS: 0 }); }; tick();
  let stopped = 0; const key = { code: 'Escape', repeat: false, preventDefault() {}, stopImmediatePropagation() { stopped++; } };
  await paged(() => { on.get('keydown')!(key); }); assert.equal(stopped, 0, 'without a challenge Escape opens the menu');
  assert.ok(campusSportsOf(h.s)!.start('hoops')); await paged(() => { on.get('keydown')!({ ...key, code: 'KeyM' }); }); assert.equal(campusSportsOf(h.s)!.active, 'hoops');
  await paged(() => { on.get('keydown')!(key); }); assert.equal(stopped, 1); assert.equal(campusSportsOf(h.s)!.active, null); assert.equal(campusSportsOf(h.s)!.lastCancel, 'quit'); assert.equal(h.s.hud.screen, 'playing');
  assert.ok(campusSportsOf(h.s)!.start('hoops')); page.hasFocus = () => false; await paged(() => { on.get('pointerlockchange')!(key); }); assert.equal(campusSportsOf(h.s)!.active, 'hoops'); page.hasFocus = () => true; await paged(() => { on.get('pointerlockchange')!(key); }); assert.equal(campusSportsOf(h.s)!.active, null);
  assert.ok(campusSportsOf(h.s)!.start('hoops')); page.querySelector = () => ({}); await paged(() => { on.get('keydown')!(key); }); assert.equal(campusSportsOf(h.s)!.active, 'hoops', 'an open drawer closes first'); await paged(() => { twin.dispose(); }); assert.equal(on.size, 0);
});
test('29 dispose in the middle of a challenge leaves nothing behind and may be called again', async () => {
  const h = await atSpot('sprint'), scene = h.s.scene.children.length; await begin(h, 'sprint'); const { rings } = sportsOf(h); let freed = 0; for (const m of [rings!.rings, rings!.shaft]) m.geometry.addEventListener('dispose', () => { freed++; });
  h.sports.dispose(); h.sports.dispose(); h.sports.dispose(); assert.equal(freed, 2); assert.equal(campusSportsOf(h.s), null); assert.equal(h.s.scene.children.length, scene - 1); assert.ok(!h.s.scene.children.includes(rings!.root));
  await h.step(10); assert.ok(!offersOf(h).some((q) => q.startsWith('campus_sports'))); assert.deepEqual(h.errors, []); await h.sports.init(); await h.step(4); await begin(h, 'sprint'); h.sports.reset!(7); assert.equal(sportsOf(h).active, null); assert.equal(sportsOf(h).drawCalls, 0);
});
test('30 the wiring patch adds one import and one entry right after kuActivities', () => {
  const patch = source('patches/w10_campus_sports_wiring.patch'), files = [...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), added = patch.split('\n').filter((l) => /^\+(?!\+\+)/.test(l)), removed = patch.split('\n').filter((l) => /^-(?!--)/.test(l));
  assert.deepEqual(files, ['src/app/modules.ts']); assert.equal(added.length, 2); assert.equal(removed.length, 1); assert.equal(added[0], "+import { createModule as campusSports } from '../gameplay/campus_sports/module.ts';"); assert.match(added[1]!, /kuActivities, campusSports, worldInteractions/); assert.equal(added[1]!.replace(' campusSports,', '').slice(1), removed[0]!.slice(1));
  const modules = source('src/app/modules.ts');
  if (modules.includes('campusSports')) {
    assert.ok(modules.includes("import { createModule as campusSports } from '../gameplay/campus_sports/module.ts';"));
    assert.match(modules, /\bkuActivities, campusSports, worldInteractions\b/);
  } else {
    execFileSync('git', ['apply', '--check', 'patches/w10_campus_sports_wiring.patch'], { cwd: root });
  }
});
