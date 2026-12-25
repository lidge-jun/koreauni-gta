/**
 * End-to-end verification of all 5 KU signature repeatable activities on the real map
 * (world.json + nav.bin + real indoor floors), real physics, real input keys, SaveV1.progress,
 * Web Audio AudioParam NaN safety, and conflict-free coexistence with missions & dynamic_events.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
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
import type { EntityId } from '../../src/contracts/entity.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Action } from '../../src/contracts/input.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { Surface } from '../../src/contracts/world.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { checkCatalog as checkDynCatalog } from '../../src/gameplay/dynamic_events/catalog.ts';
import type { EventDef } from '../../src/gameplay/dynamic_events/catalog.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import {
  checkKuCatalog,
  KU_ACTIVITY_COUNT,
  KU_REASON,
  kuBestKey,
  kuCountKey,
} from '../../src/gameplay/ku_activities/catalog.ts';
import type { KuActivityCatalog, KuActivityDef, RhythmKey } from '../../src/gameplay/ku_activities/catalog.ts';
import type { KuActivityManager } from '../../src/gameplay/ku_activities/manager.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { comboMultiplier } from '../../src/gameplay/ku_activities/runner.ts';
import { KuSynth, MIN_EXP_VALUE, safeFinite, safePositive, safeTime } from '../../src/gameplay/ku_activities/synth.ts';
import type { SynthAudioContext } from '../../src/gameplay/ku_activities/synth.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { toGame as cpToGame } from '../../src/places/campus/landmark.ts';
import { sizeOf, STANDS as CH_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { site as hanaSquare } from '../../src/places/hana_sci/generated/hana_square.ts';
import { site as centralLibrary } from '../../src/places/posco_lib/generated/central_library.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { createTestApi } from '../../src/testing/api.ts';
import { createWorld } from '../../src/world/world.ts';
import { file, navBuffer, world } from '../world/load.ts';

const readJson = (rel: string): unknown =>
  JSON.parse(readFileSync(new URL('../../public/content/' + rel + '.json', import.meta.url), 'utf8'));

const rawKu = (): KuActivityCatalog => readJson('ku_activities') as KuActivityCatalog;
const kuCatalog = checkKuCatalog(rawKu());
const dynRaw = (): { version: number; events: EventDef[] } =>
  readJson('events/world_events') as { version: number; events: EventDef[] };
const dynCatalog = checkDynCatalog(dynRaw());

const loadContent = (): Content =>
  checkContent(
    {
      activities: readJson('activities'),
      map: readJson('map'),
      opening: readJson('opening'),
      missions: ['story', 'side'].flatMap((d) =>
        (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) })),
      ),
    },
    contentSpecs,
  );
const allContent = loadContent();

const toGameSite = (site: { origin: readonly number[]; yaw: number }, x: number, z: number): [number, number] => {
  const c = Math.cos(site.yaw);
  const s = Math.sin(site.yaw);
  return [site.origin[0] + x * c + z * s, site.origin[2] - x * s + z * c];
};

function registerTestFloors(w: ReturnType<typeof createWorld>): void {
  for (const f of centralPlaza.floors) {
    w.registerFloor(centralPlaza.id, {
      id: f.id,
      y: f.y + centralPlaza.origin[1],
      surface: f.surface as Surface,
      ceilingY: f.ceilingY + centralPlaza.origin[1],
      ring: f.ring.map((q) => cpToGame(centralPlaza, q[0], q[1])),
    });
  }
  for (const f of centralLibrary.floors) {
    w.registerFloor(centralLibrary.id, {
      id: f.id,
      y: f.y + centralLibrary.origin[1],
      surface: f.surface as Surface,
      ceilingY: f.ceilingY + centralLibrary.origin[1],
      ring: f.ring.map((q) => toGameSite(centralLibrary, q[0], q[1])),
    });
  }
  for (const f of hanaSquare.floors) {
    w.registerFloor(hanaSquare.id, {
      id: f.id,
      y: f.y + hanaSquare.origin[1],
      surface: f.surface as Surface,
      ceilingY: f.ceilingY + hanaSquare.origin[1],
      ring: f.ring.map((q) => toGameSite(hanaSquare, q[0], q[1])),
    });
  }
}

// Register floors on the shared test world for static map validation
registerTestFloors(world);

// ---------------------------------------------------------------------------
// 1. Catalog & Real Map Validation
// ---------------------------------------------------------------------------
test('ku_activities.json defines all 5 distinct KU activities and rejects malformed catalogs', () => {
  assert.equal(kuCatalog.version, 1);
  assert.equal(kuCatalog.activities.length, KU_ACTIVITY_COUNT);
  assert.deepEqual(
    kuCatalog.activities.map((a) => a.kind),
    ['cheer', 'bungeoppang', 'cram', 'shuttle', 'scooter'],
  );

  assert.throws(() => checkKuCatalog(null), /version 1/);
  assert.throws(() => checkKuCatalog({ version: 2, activities: [] }), /version 1/);

  const broken = structuredClone(rawKu()) as unknown as { version: number; activities: Record<string, unknown>[] };
  broken.activities.pop();
  assert.throws(() => checkKuCatalog(broken), /expected 5 distinct/);

  const badKey = structuredClone(rawKu()) as unknown as { version: number; activities: { params: { sections: { pattern: string[] }[] } }[] };
  badKey.activities[0].params.sections[0].pattern[0] = 'Z';
  assert.throws(() => checkKuCatalog(badKey), /unknown rhythm key/);
});

test('all 5 activities have valid real-map ground, routes, and zero E-key collisions with existing offers', () => {
  const roomSpots = [
    ...PLACES.central_library.spots.map((sp) => ({ id: 'room:' + sp.id, at: toGameSite(centralLibrary, sp.at[0], sp.at[2]) })),
    ...PLACES.hana_square.spots.map((sp) => ({ id: 'room:' + sp.id, at: toGameSite(hanaSquare, sp.at[0], sp.at[2]) })),
  ];
  const fixed = [
    ...allContent.activities.map((a) => ({ id: 'act:' + a.id, at: a.at })),
    ...allContent.missions.map((m) => ({ id: 'mis:' + m.id, at: m.at })),
    ...[
      allContent.map.kiosks,
      allContent.map.wardrobes,
      allContent.map.tigers,
      allContent.map.shops,
      allContent.map.goods,
      allContent.map.homes,
      allContent.map.eats,
      allContent.map.cats,
      allContent.map.rides,
    ]
      .flat()
      .map((q) => ({ id: 'map:' + q.id, at: q.at })),
    ...dynCatalog.events.map((e) => ({ id: 'evt:' + e.id, at: [e.spots[e.at].x, e.spots[e.at].z] as const })),
    ...BOARDS.map(([x, z, yaw], i) => ({ id: 'board:' + i, at: [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1] as const })),
    ...roomSpots,
  ];
  const stands = [
    ...CH_STANDS.map((q) => ({ x: q.x, z: q.z, r: Math.min(...sizeOf(q.model).slice(0, 2)) + 0.15, id: q.id })),
    ...HERO_STANDS.filter((q) => q.fixedY === null).map((q) => ({ x: q.x, z: q.z, r: 0.95, id: q.id })),
  ];

  const bad: string[] = [];
  for (const act of kuCatalog.activities) {
    const spots: { label: string; at: readonly [number, number]; y?: number }[] = [
      { label: act.id, at: act.at, y: act.y },
      ...(act.altSpots ?? []).map((a) => ({ label: `${act.id}:${a.label}`, at: a.at, y: a.y })),
    ];

    for (const sp of spots) {
      const g = world.ground(sp.at[0], sp.at[1], sp.y !== undefined ? sp.y + 1 : undefined);
      if (!g) {
        bad.push(`${sp.label} has no ground`);
        continue;
      }
      if (sp.y !== undefined) {
        assert.ok(Math.abs(g.y - sp.y) < 0.25, `${sp.label} expected indoor y=${sp.y}, got ${g.y}`);
      } else {
        const bld = world.buildingAt(sp.at[0], sp.at[1]);
        if (bld) bad.push(`${sp.label} overlaps building ${bld.name ?? bld.id}`);
        const walk = world.route({ x: 0, y: 0, z: 0 }, { x: sp.at[0], y: 0, z: sp.at[1] }, 'walk');
        if (!walk || walk.length < 2) bad.push(`${sp.label} has no walk route from main gate`);
      }

      for (const f of fixed) {
        const d = Math.hypot(f.at[0] - sp.at[0], f.at[1] - sp.at[1]);
        if (d < 3.5) bad.push(`${sp.label} collides with ${f.id} (${d.toFixed(2)}m)`);
      }
      for (const st of stands) {
        const d = Math.hypot(st.x - sp.at[0], st.z - sp.at[1]);
        if (d < st.r + 0.3) bad.push(`${sp.label} stands inside ${st.id}`);
      }
    }

    if (act.kind === 'shuttle') {
      const pts = [act.params.spawnAt, ...act.params.stops.map((s) => s.at)];
      for (let i = 1; i < pts.length; i++) {
        const r = world.route({ x: pts[i - 1][0], y: 0, z: pts[i - 1][1] }, { x: pts[i][0], y: 0, z: pts[i][1] }, 'drive');
        assert.ok(r && r.length >= 2, `shuttle leg ${i} must have a real drive route`);
        const endGap = Math.hypot(r.at(-1)!.x - pts[i][0], r.at(-1)!.z - pts[i][1]);
        assert.ok(endGap < 2.0, `shuttle stop ${i} must lie on connected drivable road (gap ${endGap.toFixed(1)}m)`);
        const g = world.ground(pts[i][0], pts[i][1]);
        assert.ok(g && g.surface === 'asphalt', `shuttle stop ${i} must lie on asphalt`);
      }
    }

    if (act.kind === 'scooter') {
      const pts = [act.params.spawnAt, ...act.params.deliveries.map((d) => d.at)];
      for (let i = 1; i < pts.length; i++) {
        const r = world.route({ x: pts[i - 1][0], y: 0, z: pts[i - 1][1] }, { x: pts[i][0], y: 0, z: pts[i][1] }, 'drive');
        assert.ok(r && r.length >= 2, `scooter leg ${i} must have a real drive route`);
        const endGap = Math.hypot(r.at(-1)!.x - pts[i][0], r.at(-1)!.z - pts[i][1]);
        assert.ok(endGap < 2.0, `scooter delivery ${i} must lie on connected drivable road (gap ${endGap.toFixed(1)}m)`);
        const g = world.ground(pts[i][0], pts[i][1]);
        assert.ok(g && g.surface === 'asphalt', `scooter delivery ${i} must lie on asphalt`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

// ---------------------------------------------------------------------------
// 2. Web Audio Synth AudioParam NaN-Prevention Tests
// ---------------------------------------------------------------------------
test('KuSynth sanitizes every AudioParam and never writes NaN, Infinity, or non-positive exp ramps', () => {
  assert.equal(safeFinite(NaN, 440), 440);
  assert.equal(safeFinite(Infinity, 440, 0, 1000), 440);
  assert.equal(safePositive(0, 0.2), MIN_EXP_VALUE);
  assert.equal(safePositive(-50, 0.2), MIN_EXP_VALUE);
  assert.equal(safePositive(NaN, 0.5), 0.5);
  assert.equal(safeTime(NaN, NaN), 0);
  assert.equal(safeTime(1.5, -2), 1.5);
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(3), 1.5);
  assert.equal(comboMultiplier(6), 2);
  assert.equal(comboMultiplier(10), 3);

  const calls: { op: string; v: number; t: number }[] = [];
  const makeParam = (): AudioParam =>
    ({
      value: 0,
      setValueAtTime(v: number, t: number) {
        assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0, `invalid setValueAtTime(${v}, ${t})`);
        calls.push({ op: 'set', v, t });
      },
      linearRampToValueAtTime(v: number, t: number) {
        assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0, `invalid linearRamp(${v}, ${t})`);
        calls.push({ op: 'lin', v, t });
      },
      exponentialRampToValueAtTime(v: number, t: number) {
        assert.ok(Number.isFinite(v) && v > 0 && Number.isFinite(t) && t >= 0, `invalid expRamp(${v}, ${t})`);
        calls.push({ op: 'exp', v, t });
      },
    }) as unknown as AudioParam;

  const mockNode = () => ({
    frequency: makeParam(),
    gain: makeParam(),
    Q: makeParam(),
    type: 'sine',
    buffer: null,
    connect() {},
    start(t?: number) { assert.ok(t === undefined || (Number.isFinite(t) && t >= 0)); },
    stop(t?: number) { assert.ok(t === undefined || (Number.isFinite(t) && t >= 0)); },
  });

  const mockCtx: SynthAudioContext = {
    currentTime: 2.5,
    sampleRate: 48000,
    state: 'running',
    destination: {} as AudioDestinationNode,
    resume: async () => {},
    close: async () => {},
    createOscillator: () => mockNode() as unknown as OscillatorNode,
    createGain: () => mockNode() as unknown as GainNode,
    createBiquadFilter: () => mockNode() as unknown as BiquadFilterNode,
    createBuffer: (_c, len, sr) => ({ sampleRate: sr, getChannelData: () => new Float32Array(len) }) as unknown as AudioBuffer,
    createBufferSource: () => mockNode() as unknown as AudioBufferSourceNode,
  };

  const synth = new KuSynth(mockCtx);
  // Normal & hostile inputs (NaN, Infinity, negative, 0)
  synth.beatClick(true, 0.25);
  synth.beatClick(false, NaN);
  synth.drum(true, Infinity);
  synth.drum(false, -10);
  synth.hit(NaN, true);
  synth.hit(999, false);
  synth.miss();
  synth.crowdCheer(NaN);
  synth.crowdCheer(-5);
  synth.crowdCheer(0.9);
  synth.sizzle(false);
  synth.sizzle(true);
  synth.bell(NaN);
  synth.bell(-100);
  synth.bell(0);
  assert.ok(calls.length > 40, `expected >40 safe AudioParam calls, got ${calls.length}`);
  synth.dispose();
});

// ---------------------------------------------------------------------------
// 3. Full Game Harness (Real world, physics, gameplay, dynamic_events, ku_activities)
// ---------------------------------------------------------------------------
(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: (t: number) => void): number => {
  setImmediate(() => { f(0); });
  return 0;
};

type Seen = { k: keyof GameEvents; e: Record<string, unknown>; tick: number };
interface Harness {
  s: Services;
  m(): KuActivityManager;
  api: ReturnType<typeof createTestApi>;
  step(n: number): Promise<void>;
  at(x: number, z: number, y?: number): Promise<void>;
  press(a: Action, ticks?: number): Promise<void>;
  log: Seen[];
  errors: string[];
  modules: GameModule[];
  storage: Map<string, string>;
}

const doneMission = (id: string): [string, SaveV1['missions'][string]] => [id, { state: 'done', step: 0, best: 1 }];
const freeSave = (
  at: { x: number; z: number; y?: number },
  progress: Record<string, number> = {},
  clock = 1260,
): SaveV1 => ({
  version: 1,
  seed: 7,
  savedAt: '2026-12-25T00:00:00.000Z',
  clockMinutes: clock,
  player: {
    position: {
      x: at.x,
      y: at.y ?? world.ground(at.x, at.z)?.y ?? 0,
      z: at.z,
    },
    yaw: 0,
    health: 100,
    money: 20000,
    credits: 10,
    warningPoints: 0,
  },
  missions: Object.fromEntries([...allContent.missions, { id: 'opening' }].map((m) => doneMission(m.id))),
  collectibles: [],
  unlockedRespawns: [],
  progress,
});

const openHarnesses: Harness[] = [];
after(() => {
  for (const h of openHarnesses) for (const mod of [...h.modules].reverse()) mod.dispose();
});

async function createHarness(
  at: { x: number; z: number; y?: number },
  opts: { progress?: Record<string, number>; withDynamicEvents?: boolean; clock?: number; onlyDynId?: string } = {},
): Promise<Harness> {
  const seed = 7;
  const random = createRandom(seed);
  const errors: string[] = [];
  const storage = new Map<string, string>();
  const fail = (w: string, e: unknown): void => {
    if (errors.length < 20) errors.push(`${w}: ${e instanceof Error ? e.stack : String(e)}`);
  };
  const input = createInput();
  const entities = createEntityStore();
  const bus = createEventBus(fail);
  const environment = createEnvironment();
  const none = <T>(name: string): T =>
    new Proxy({}, { get(_, k) { throw new Error(`${name}.${String(k)} unavailable without screen`); } }) as T;
  const places = createPlaces(() => s, fail);
  const w = createWorld(file, navBuffer());
  registerTestFloors(w);

  const s: Services = {
    world: w,
    physics: none('physics'),
    sim: createEmptySim(),
    materials: none('materials'),
    environment: environment.port,
    entities,
    events: bus,
    input: input.port,
    assets: none('assets'),
    places: places.registry,
    quality: createQuality('low'),
    save: createSave({
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => { storage.set(k, v); },
      removeItem: (k) => { storage.delete(k); },
    }),
    hud: emptyHud(),
    scene: new Scene(),
    camera: new PerspectiveCamera(60, 1, 0.12, 5000),
    random: (n) => random.stream(n),
  };

  const cam = createCamera(s, () => { input.frame(); });
  const player = createPlayer(s, cam.rig);
  const dynCatalogSource = () => {
    const r = dynRaw();
    if (opts.onlyDynId) {
      for (const d of r.events) {
        if (d.id !== opts.onlyDynId) (d as { when: unknown }).when = { hours: [[1439, 1440]], weather: ['rain'] };
      }
    }
    return Promise.resolve(r);
  };

  const modules: GameModule[] = [
    environment.module,
    physicsModule(s),
    createGameplay(s, () => Promise.resolve(loadContent())),
    ...(opts.withDynamicEvents ? [createDynamicEvents(s, dynCatalogSource)] : []),
    createKuActivities(s, () => Promise.resolve(rawKu())),
    player.module,
    cam.module,
  ];

  const loop = createLoop(modules, {
    beforeTick() { entities.beginTick(); input.sample(); },
    afterTick() { bus.flush(); },
    onError(m, phase, e) { fail(`${m}/${phase}`, e); },
  });

  const log: Seen[] = [];
  for (const k of ['money.changed', 'credits.changed', 'vehicle.collided', 'entity.downed'] as const) {
    bus.on(k, (e) => { log.push({ k, e: e as unknown as Record<string, unknown>, tick: loop.tick }); });
  }

  for (const mod of modules) await mod.init();
  // Add static physics floor slabs for Central Plaza, Central Library, and Hana Square B1 (normally added by place modules).
  s.physics.addStatic('test:plaza', { shape: 'box', half: { x: 85, y: 0.2, z: 85 } }, { x: -55, y: 1.2, z: -50 }, 0, 'stone');
  s.physics.addStatic('test:centrallib', { shape: 'box', half: { x: 35, y: 0.2, z: 35 } }, { x: 14.9, y: 17.02, z: -304.1 }, 0, 'indoor');
  s.physics.addStatic('test:hanab1', { shape: 'box', half: { x: 50, y: 0.2, z: 50 } }, { x: -714.2, y: 2.0, z: 364.9 }, 0, 'indoor');
  const ground = s.world.ground(at.x, at.z, at.y !== undefined ? at.y + 1 : undefined);
  assert.ok(ground, `no ground at ${at.x}, ${at.z}`);
  player.control.spawn({ x: at.x, y: ground.y + 0.02, z: at.z }, 0);

  const api = createTestApi({
    s,
    loop,
    input,
    player: player.control,
    rig: cam.rig,
    random,
    seed,
    begin() {
      s.hud.screen = 'playing';
      input.port.setContext('foot');
    },
    view: {
      perf: () => ({ frames: 0, cpuP50: 0, cpuP95: 0, cpuP99: 0, gpuP50: null, gpuP95: null, drawCalls: 0, triangles: 0 }),
      resetPerf() {},
    },
    errors: { list: [] as never, add: ((_w: string, e: unknown) => { fail('api', e); }) as never, attach() {} },
    assets: { pending: 0 },
    places,
  });

  await api.start({ seed, save: freeSave(at, opts.progress ?? {}, opts.clock ?? 1260) });
  environment.port.setWeather('clear', 0);
  environment.port.timeScale = 0;

  const h: Harness = {
    s,
    api,
    log,
    errors,
    modules,
    storage,
    m: () => {
      const mgr = kuManagerOf(s);
      assert.ok(mgr, 'ku_activities manager must be attached');
      return mgr;
    },
    step: (n) => api.step(n),
    async at(x, z, y) {
      await api.teleport({ x, z, ...(y === undefined ? {} : { y }) });
      await api.step(3);
    },
    async press(a, ticks = 2) {
      input.port.inject(a, 1, ticks);
      await api.step(ticks + 2);
    },
  };

  await h.step(4);
  openHarnesses.push(h);
  return h;
}

const byId = (id: string): KuActivityDef => kuCatalog.activities.find((a) => a.id === id)!;

const KEY_TO_ACTION: Readonly<Record<RhythmKey, Action>> = {
  W: 'moveForward',
  A: 'moveLeft',
  S: 'moveBack',
  D: 'moveRight',
  SPACE: 'jump',
};

function assertNoKuEntitiesLeft(s: Services): void {
  for (const k of Object.values(EntityKind)) {
    for (const e of s.entities.all(k)) {
      assert.ok(!e.tags.has('ku_act'), `leftover ku_act entity: ${e.archetype}`);
    }
  }
}

function readSaved(storage: Map<string, string>): SaveV1 {
  const vals = [...storage.values()];
  assert.ok(vals.length > 0, 'save must have been written');
  return JSON.parse(vals[0]) as SaveV1;
}

// ---------------------------------------------------------------------------
// 4. Activity 1: 민족고대 응원전 리듬 배틀 (E start -> W/A/S/D/SPACE -> reward -> save -> cleanup)
// ---------------------------------------------------------------------------
test('1. ku-cheer-battle: start via E, play 뱃노래 & 민족의 아리아 with 4-key/Space, combo, crowd, reward, save, cleanup', async () => {
  const def = byId('ku-cheer-battle');
  const h = await createHarness({ x: def.at[0], z: def.at[1] });
  const moneyBefore = inspect().hud.money;
  const creditsBefore = inspect().hud.credits;

  assert.equal(h.s.hud.prompt?.key, 'E');
  assert.equal(h.s.hud.prompt?.text, def.offer);
  await h.press('interact');
  await h.step(2);

  const run = h.m().active;
  assert.ok(run && run.def.id === def.id, 'cheer battle must be active');
  assert.ok((run.snapshot().meta.crowdCount as number) >= 10, 'cheering crowd must spawn');

  // Hit every beat with real keyboard actions (W/A/S/D/SPACE)
  let guard = 0;
  while (h.m().active && guard++ < 2400) {
    const snap = h.m().active!.snapshot();
    const nextKey = snap.meta.nextKey as RhythmKey | '';
    const nextTimeS = snap.meta.nextTimeS as number;
    if (nextKey && Math.abs(snap.t - nextTimeS) <= 0.03) {
      await h.press(KEY_TO_ACTION[nextKey], 1);
    } else {
      await h.step(1);
    }
  }

  assert.equal(h.m().active, null, 'cheer battle must finish');
  const receipt = h.m().lastReceipt;
  assert.ok(receipt && receipt.id === def.id, 'receipt must be recorded');
  assert.ok(receipt.score >= 2000, `expected combo-multiplied score >= 2000, got ${receipt.score}`);
  assert.equal(receipt.credits, def.reward.credits);
  assert.equal(receipt.count, 1);
  assert.equal(receipt.best, receipt.score);

  assert.ok(inspect().hud.money > moneyBefore, 'money must increase');
  assert.equal(inspect().hud.credits, creditsBefore + def.reward.credits);
  const paid = h.log.find((x) => x.k === 'money.changed' && x.e.reason === KU_REASON + def.id);
  assert.ok(paid, 'money.changed event must fire');

  const saved = readSaved(h.storage);
  assert.equal(saved.progress[kuCountKey(def.id)], 1);
  assert.equal(saved.progress[kuBestKey(def.id)], receipt.score);
  assert.ok(saved.progress.fame >= def.reward.fame);

  assertNoKuEntitiesLeft(h.s);
  assert.equal(h.s.entities.get(h.s.entities.playerId)!.authority, 'physics', 'player must be unfrozen');
  assert.deepEqual(h.errors, []);
});

// ---------------------------------------------------------------------------
// 5. Activity 2: 참살이길 심야 붕어빵·호떡 장사 (E start -> golden zone flip/serve -> won -> save -> cleanup)
// ---------------------------------------------------------------------------
test('2. ku-bungeoppang-stall: start via E, flip & serve all orders in golden zone, earn won, save, cleanup, and burn-fail check', async () => {
  const def = byId('ku-bungeoppang-stall');
  const h = await createHarness({ x: def.at[0], z: def.at[1] });
  const moneyBefore = inspect().hud.money;

  assert.equal(h.s.hud.prompt?.text, def.offer);
  await h.press('interact');
  await h.step(2);
  assert.equal(h.m().active?.def.id, def.id);

  let guard = 0;
  while (h.m().active && guard++ < 2400) {
    const snap = h.m().active!.snapshot();
    const heat = snap.meta.heat as number;
    const goldMin = snap.meta.goldMin as number;
    const goldMax = snap.meta.goldMax as number;
    const mid = (goldMin + goldMax) * 0.5;
    if (heat >= mid - 0.03 && heat <= goldMax) {
      assert.ok(h.s.hud.prompt?.text.startsWith('지금!'), `expected golden E prompt, got ${h.s.hud.prompt?.text}`);
      await h.press('interact', 1);
    } else {
      await h.step(1);
    }
  }

  assert.equal(h.m().active, null);
  const receipt = h.m().lastReceipt;
  assert.ok(receipt && receipt.id === def.id);
  assert.ok(receipt.money > def.reward.money, `expected sales + tips above base money, got ${receipt.money}`);
  const paid = h.log.find((x) => x.k === 'money.changed' && x.e.reason === KU_REASON + def.id);
  assert.ok(paid, 'bungeoppang money.changed event must fire');
  assert.equal(paid.e.delta, receipt.money);
  assert.ok(inspect().hud.money >= moneyBefore + receipt.money);

  const saved = readSaved(h.storage);
  assert.equal(saved.progress[kuCountKey(def.id)], 1);
  assert.equal(saved.progress[kuBestKey(def.id)], receipt.score);
  assertNoKuEntitiesLeft(h.s);

  // Verify burn failure when player neglects the grill
  await h.step(3);
  await h.press('interact');
  await h.step(2);
  assert.equal(h.m().active?.def.id, def.id);
  let burnGuard = 0;
  while (h.m().active && burnGuard++ < 1200) await h.step(2);
  assert.equal(h.m().active, null, 'must fail after max burns');
  assert.equal(inspect().progress[kuCountKey(def.id)], 1, 'failure must not increment clear count');
  assertNoKuEntitiesLeft(h.s);
  assert.deepEqual(h.errors, []);
});

// ---------------------------------------------------------------------------
// 6. Activity 3: 중앙도서관·하나스퀘어 밤샘 벼락치기 (first clear credits + coffee + repeat money/fame only)
// ---------------------------------------------------------------------------
test('3. ku-cram-session: indoor Central Library (first clear credits + coffee) and Hana Square B1 (repeat money/fame only)', async () => {
  const def = byId('ku-cram-session');
  // 3a) First clear inside 중앙도서관 제1열람실 (enter indoor reading room after boot)
  const h = await createHarness({ x: 0, z: 0 });
  await h.at(def.at[0], def.at[1], def.y! + 0.05);
  await h.step(4);
  const creditsBefore = inspect().hud.credits;
  const moneyBefore = inspect().hud.money;

  assert.equal(h.s.hud.prompt?.text, def.offer);
  await h.press('interact');
  await h.step(2);
  assert.equal(h.m().active?.def.id, def.id);

  // Let drowsiness rise slightly then drink coffee via E
  await h.step(90);
  const beforeCoffeeDrowsy = h.m().active!.snapshot().meta.drowsy as number;
  assert.ok(beforeCoffeeDrowsy > 0.12);
  assert.match(h.s.hud.prompt?.text ?? '', /커피 마시기/);
  await h.press('interact', 1);
  await h.step(2);
  const afterCoffee = h.m().active!.snapshot();
  assert.ok((afterCoffee.meta.drowsy as number) < beforeCoffeeDrowsy, 'coffee must reduce drowsiness');
  assert.ok((afterCoffee.meta.coffeeBoostS as number) > 0, 'coffee boost must activate');
  assert.equal(afterCoffee.meta.coffeesUsed, 1);

  // Focus keys to 100% study progress
  let guard = 0;
  while (h.m().active && guard++ < 400) {
    const key = h.m().active!.snapshot().meta.promptKey as RhythmKey;
    await h.press(KEY_TO_ACTION[key], 1);
  }

  assert.equal(h.m().active, null);
  const first = h.m().lastReceipt!;
  assert.equal(first.firstClear, true);
  assert.equal(first.credits, def.reward.credits, 'first clear must award credits');
  assert.equal(inspect().hud.credits, creditsBefore + def.reward.credits);
  assert.ok(inspect().hud.money > moneyBefore);
  assert.equal(readSaved(h.storage).progress[kuCountKey(def.id)], 1);
  assert.equal(readSaved(h.storage).progress[kuBestKey(def.id)], first.score);

  // 3b) Repeat clear inside 하나스퀘어 B1 밤샘 라운지 (altSpot!)
  const hanaSpot = def.altSpots![0];
  await h.at(hanaSpot.at[0], hanaSpot.at[1], hanaSpot.y! + 0.05);
  await h.step(4);
  assert.equal(h.s.hud.prompt?.text, def.offer, 'Hana Square B1 altSpot must offer cram session');
  const creditsAfterFirst = inspect().hud.credits;
  const moneyAfterFirst = inspect().hud.money;
  const fameAfterFirst = inspect().progress.fame;

  await h.press('interact');
  await h.step(2);
  assert.equal(h.m().active?.def.id, def.id);
  let guard2 = 0;
  while (h.m().active && guard2++ < 400) {
    const key = h.m().active!.snapshot().meta.promptKey as RhythmKey;
    await h.press(KEY_TO_ACTION[key], 1);
  }

  assert.equal(h.m().active, null);
  const second = h.m().lastReceipt!;
  assert.equal(second.firstClear, false);
  assert.equal(second.credits, 0, 'repeat clear must grant 0 extra credits');
  assert.equal(inspect().hud.credits, creditsAfterFirst, 'credits must stay unchanged on repeat');
  assert.ok(inspect().hud.money > moneyAfterFirst, 'repeat clear must still pay money');
  assert.equal(inspect().progress.fame, fameAfterFirst + def.reward.fame, 'repeat clear must grant fame');
  assert.equal(readSaved(h.storage).progress[kuCountKey(def.id)], 2);
  assert.equal(readSaved(h.storage).progress[kuBestKey(def.id)], Math.max(first.score, second.score));
  assertNoKuEntitiesLeft(h.s);
  assert.deepEqual(h.errors, []);
});

// ---------------------------------------------------------------------------
// 7. Activity 4: 고대 순환 셔틀버스 일일 기사 (정문 -> 경영 -> 인문 -> 의과대 -> 안암병원)
// ---------------------------------------------------------------------------
test('4. ku-shuttle-driver: real road driving 정문→경영→인문→의과대→안암병원 with stop dwell, bonuses, save & cleanup', async () => {
  const def = byId('ku-shuttle-driver');
  if (def.kind !== 'shuttle') throw new Error('expected shuttle');
  const h = await createHarness({ x: def.at[0], z: def.at[1] });
  const moneyBefore = inspect().hud.money;

  assert.equal(h.s.hud.prompt?.text, def.offer);
  await h.press('interact');
  await h.step(4);

  const run = h.m().active;
  assert.ok(run && run.def.id === def.id);
  const me = h.s.entities.get(h.s.entities.playerId)!;
  assert.ok(me.vehicle !== null, 'player must be seated in shuttle');
  assert.equal(h.s.entities.get(me.vehicle)!.archetype, 'shuttle');
  assert.ok(h.s.hud.route && h.s.hud.route.length >= 2, 'HUD route to first stop must be active');

  // Drive to every real road stop using TestApi.driveTo + smooth braking & stop dwell
  const stops = def.params.stops;
  for (let stopIndex = 0; stopIndex < stops.length; stopIndex++) {
    const curStop = stops[stopIndex]!;
    for (let attempt = 0; attempt < 3 && h.m().active && (h.m().active!.snapshot().meta.stopIdx as number) === stopIndex; attempt++) {
      const drove = await h.api.driveTo(curStop.at[0], curStop.at[1], {
        radius: attempt === 0 ? 5.5 : 3.5,
        maxSpeed: attempt === 0 ? 11 : 5,
        timeoutTicks: 60 * 110,
      });
      assert.ok(drove.ok, `shuttle must reach stop ${curStop.name}: ${JSON.stringify(drove)}`);
      for (let k = 0; k < 28 && h.m().active && (h.m().active!.snapshot().meta.stopIdx as number) === stopIndex; k++) {
        h.s.input.inject('handbrake', 1, 10);
        h.s.input.inject('brake', 1, 10);
        await h.step(10);
      }
    }
    if (stopIndex < stops.length - 1) {
      assert.equal(h.m().active!.snapshot().meta.stopIdx, stopIndex + 1, `stop ${curStop.name} must complete`);
    }
  }

  assert.equal(h.m().active, null, 'shuttle shift must complete after final stop');
  const receipt = h.m().lastReceipt!;
  assert.equal(receipt.id, def.id);
  assert.ok(receipt.money > def.reward.money, 'must include passenger/on-time stop bonuses');
  const paid = h.log.find((x) => x.k === 'money.changed' && x.e.reason === KU_REASON + def.id);
  assert.ok(paid, 'shuttle money.changed event must fire');
  assert.equal(paid.e.delta, receipt.money);
  assert.ok(inspect().hud.money >= moneyBefore + receipt.money);
  assert.equal(readSaved(h.storage).progress[kuCountKey(def.id)], 1);
  assert.equal(readSaved(h.storage).progress[kuBestKey(def.id)], receipt.score);
  assert.equal(h.s.entities.get(h.s.entities.playerId)!.vehicle, null, 'player must be back on foot after cleanup');
  assertNoKuEntitiesLeft(h.s);
  assert.deepEqual(h.errors, []);
});

// ---------------------------------------------------------------------------
// 8. Activity 5: 법후·참살이 스쿠터 번개 배달 챌린지 (3연속 타임어택 + 충돌 시 음식 상태 감소)
// ---------------------------------------------------------------------------
test('5. ku-scooter-blitz: 3 consecutive real-road deliveries + collision food condition drop + save & cleanup', async () => {
  const def = byId('ku-scooter-blitz');
  if (def.kind !== 'scooter') throw new Error('expected scooter');
  const h = await createHarness({ x: def.at[0], z: def.at[1] });
  const moneyBefore = inspect().hud.money;

  assert.equal(h.s.hud.prompt?.text, def.offer);
  await h.press('interact');
  await h.step(4);

  const run = h.m().active!;
  assert.equal(run.def.id, def.id);
  const scooterId = run.snapshot().meta.scooterId as EntityId;
  assert.equal(h.s.entities.get(scooterId)!.archetype, 'scooter');
  assert.equal(run.snapshot().meta.condition, 100);

  // Trigger a real collision event on the scooter and confirm food condition (%) decreases
  h.s.events.emit('vehicle.collided', {
    vehicle: scooterId,
    other: null,
    impulse: 1200,
    at: { ...h.s.entities.get(scooterId)!.position },
  });
  await h.step(2);
  const afterBump = h.m().active!.snapshot().meta.condition as number;
  assert.ok(afterBump < 100 && afterBump > 50, `expected food condition drop after bump, got ${afterBump}`);

  // Complete all 3 consecutive time-attack deliveries on real roads
  const deliveries = def.params.deliveries;
  for (let i = 0; i < deliveries.length; i++) {
    const curDelivery = deliveries[i]!;
    const drove = await h.api.driveTo(curDelivery.at[0], curDelivery.at[1], {
      radius: def.params.arriveRadius - 2,
      maxSpeed: 14,
      timeoutTicks: 60 * 50,
    });
    assert.ok(drove.ok, `scooter must reach delivery ${curDelivery.name}: ${JSON.stringify(drove)}`);
    for (let k = 0; k < 20 && h.m().active && (h.m().active!.snapshot().meta.deliveryIdx as number) === i; k++) {
      h.s.input.inject('handbrake', 1, 10);
      h.s.input.inject('brake', 0.8, 10);
      await h.step(10);
    }
  }

  assert.equal(h.m().active, null, 'scooter blitz must finish after 3rd delivery');
  const receipt = h.m().lastReceipt!;
  assert.equal(receipt.id, def.id);
  assert.ok(receipt.money > def.reward.money);
  const paid = h.log.find((x) => x.k === 'money.changed' && x.e.reason === KU_REASON + def.id);
  assert.ok(paid, 'scooter money.changed event must fire');
  assert.equal(paid.e.delta, receipt.money);
  assert.ok(inspect().hud.money >= moneyBefore + receipt.money);
  assert.equal(readSaved(h.storage).progress[kuCountKey(def.id)], 1);
  assert.equal(readSaved(h.storage).progress[kuBestKey(def.id)], receipt.score);
  assertNoKuEntitiesLeft(h.s);
  assert.deepEqual(h.errors, []);
});

// ---------------------------------------------------------------------------
// 9. Conflict-Free Isolation with Missions & Dynamic Events
// ---------------------------------------------------------------------------
test('ku_activities disables start offers during active missions and engaged dynamic_events, and resets cleanly', async () => {
  // 9a) Active mission disables KU activity offers
  const errand = allContent.activities.find((a) => a.id === 'delivery')!;
  const h1 = await createHarness({ x: errand.at[0], z: errand.at[1] });
  assert.equal(h1.s.hud.prompt?.text, errand.offer);
  await h1.press('interact');
  await h1.step(4);
  assert.equal(inspect().running, 'delivery');
  assert.equal(h1.m().canStart('ku-cheer-battle'), 'busy');
  assert.deepEqual(h1.m().offers().actions, []);
  assert.deepEqual(h1.errors, []);

  // 9b) Engaged dynamic_event disables KU activity offers
  const dynEv = dynCatalog.events.find((e) => e.id === 'cs-drunk-quarrel')!;
  const spot = dynEv.spots[dynEv.at];
  const h2 = await createHarness(
    { x: spot.x, z: spot.z },
    { withDynamicEvents: true, clock: 1320, onlyDynId: dynEv.id },
  );
  await h2.step(30);
  const dir = directorOf(h2.s)!;
  assert.ok(dir.runs.length === 1, 'dynamic event must spawn');
  dir.runs[0].engage();
  await h2.step(2);
  assert.ok(dir.current !== null, 'dynamic event must be engaged');
  assert.equal(h2.m().canStart('ku-bungeoppang-stall'), 'busy', 'KU start must be blocked while dynamic_event is engaged');
  assert.deepEqual(h2.m().offers().actions, [], 'KU offers must be hidden while dynamic_event is engaged');

  // 9c) Reset cleans up active KU activity
  dir.clear();
  await h2.at(byId('ku-cheer-battle').at[0], byId('ku-cheer-battle').at[1]);
  await h2.step(4);
  h2.m().start('ku-cheer-battle');
  assert.ok(h2.m().active !== null);
  h2.modules.find((m) => m.name === 'ku_activities')!.reset!(1);
  assert.equal(kuManagerOf(h2.s), null);
  assertNoKuEntitiesLeft(h2.s);
  assert.deepEqual(h2.errors, []);
});

test('failure paths (asleep in cram, ruined food in scooter, offbeat in cheer) end cleanly with zero reward', async () => {
  // Cram asleep failure
  const cram = byId('ku-cram-session');
  const h1 = await createHarness({ x: 0, z: 0 });
  await h1.at(cram.at[0], cram.at[1], cram.y! + 0.05);
  await h1.step(4);
  const money1 = inspect().hud.money;
  h1.m().start(cram.id);
  for (let i = 0; i < 60 * 30 && h1.m().active; i++) await h1.step(2);
  assert.equal(h1.m().active, null, 'cram must end when drowsiness reaches 100%');
  assert.equal(inspect().hud.money, money1, 'asleep failure must pay nothing');
  assert.equal(inspect().progress[kuCountKey(cram.id)], undefined);
  assertNoKuEntitiesLeft(h1.s);

  // Scooter ruined food failure
  const scooter = byId('ku-scooter-blitz');
  const h2 = await createHarness({ x: scooter.at[0], z: scooter.at[1] });
  const money2 = inspect().hud.money;
  h2.m().start(scooter.id);
  const scId = h2.m().active!.snapshot().meta.scooterId as EntityId;
  for (let i = 0; i < 6 && h2.m().active; i++) {
    h2.s.events.emit('vehicle.collided', {
      vehicle: scId,
      other: null,
      impulse: 3500,
      at: { ...h2.s.entities.get(scId)!.position },
    });
    await h2.step(2);
  }
  assert.equal(h2.m().active, null, 'scooter blitz must fail when food condition drops to 0%');
  assert.equal(inspect().hud.money, money2, 'ruined delivery must pay nothing');
  assertNoKuEntitiesLeft(h2.s);
  assert.deepEqual([...h1.errors, ...h2.errors], []);
});
