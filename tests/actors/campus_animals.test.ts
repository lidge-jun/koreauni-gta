import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  AnimationClip,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  PerspectiveCamera,
  PointLight,
  Scene,
} from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  allHabitatSpots,
  campusAnimalsOf,
  CREATURE_ASSET_KEYS,
  createCampusAnimals,
  CULL_DISTANCE_M,
  DOG_SPECS,
  MAX_FALLBACK_DRAW_CALLS,
  PIGEON_MAX_CRUISE_ALT_M,
  PIGEON_MIN_CRUISE_ALT_M,
  PIGEON_SPECS,
  SQUIRREL_SPECS,
} from '../../src/actors/campus_animals/index.ts';
import type { BarkAudioContextLike, CampusAnimalsOptions } from '../../src/actors/campus_animals/index.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import type { AssetPort } from '../../src/contracts/assets.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { RoadHit, WorldQuery } from '../../src/contracts/world.ts';
import { BOARDS } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createInput } from '../../src/input/keyboard.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { writeNav } from '../../src/world/nav.ts';
import { createWorld } from '../../src/world/world.ts';

interface WorldFileWithTerrain extends WorldFile {
  terrain: { x0: number; z0: number; step: number; nx: number; nz: number; h: number[] };
}

const REPO_ROOT = new URL('../../', import.meta.url);
const WORLD_JSON_URL = new URL('public/data/world.json', REPO_ROOT);
const HAS_WORLD_JSON = existsSync(WORLD_JSON_URL);

function loadRealWorld(): WorldQuery {
  const wf = JSON.parse(readFileSync(WORLD_JSON_URL, 'utf8')) as WorldFileWithTerrain;
  const t = wf.terrain;
  const navBuf = writeNav({
    nodeCount: 0,
    edgeCount: 0,
    wallCount: 0,
    signalCount: 0,
    cellsX: 1,
    cellsZ: 1,
    cellSize: 10000,
    nodesF: new Float32Array(0),
    nodesU: new Uint32Array(0),
    edgesF: new Float32Array(0),
    edgesU: new Uint32Array(0),
    walls: new Float32Array(0),
    cellStart: new Uint32Array(2),
    cellWalls: new Uint32Array(0),
    terrain: {
      x0: t.x0,
      z0: t.z0,
      step: t.step,
      nx: t.nx,
      nz: t.nz,
      h: Float32Array.from(t.h),
    },
    signalsF: new Float32Array(0),
    signalsU: new Uint32Array(0),
  });
  return createWorld(wf, navBuf);
}

const REAL_WORLD: WorldQuery | null = HAS_WORLD_JSON ? loadRealWorld() : null;

function makeFlatWorld(): WorldQuery {
  return {
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 },
    terrain: { x0: -1200, z0: -1200, step: 10, nx: 2, nz: 2, h: new Float32Array(4) },
    buildings: [],
    roads: [],
    pois: [],
    areas: [],
    points: [],
    holes: [],
    attribution: [],
    terrainHeight: () => 0,
    ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'grass', placeId: null }),
    surfaceParams: () => ({
      wheelFrictionSlip: 1,
      wheelSideStiffness: 1,
      footAccel: 10,
      footBrake: 10,
      colliderFriction: 0.8,
    }),
    nearestRoad: () => null,
    route: () => null,
    building: () => null,
    buildingAt: () => null,
    buildingsIn: () => 0,
    findByName: () => [],
    registerFloor: () => () => {},
  } as unknown as WorldQuery;
}

interface RecordedAudioOp {
  readonly kind: 'set' | 'exp';
  readonly value: number;
  readonly time: number;
}

function makeFakeAudioContext(): {
  ctx: BarkAudioContextLike;
  ops: RecordedAudioOp[];
  oscStarts: number;
  bufStarts: number;
  closed: boolean;
} {
  const ops: RecordedAudioOp[] = [];
  const state = { oscStarts: 0, bufStarts: 0, closed: false };

  const makeParam = () => ({
    value: 0,
    setValueAtTime(v: number, t: number) {
      assert.ok(Number.isFinite(v), `setValueAtTime value must be finite, got ${v}`);
      assert.ok(Number.isFinite(t) && t >= 0, `setValueAtTime time must be finite >= 0, got ${t}`);
      ops.push({ kind: 'set', value: v, time: t });
      return this;
    },
    exponentialRampToValueAtTime(v: number, t: number) {
      assert.ok(Number.isFinite(v) && v > 0, `exponentialRamp value must be finite > 0, got ${v}`);
      assert.ok(Number.isFinite(t) && t >= 0, `exponentialRamp time must be finite >= 0, got ${t}`);
      ops.push({ kind: 'exp', value: v, time: t });
      return this;
    },
  });

  const ctx: BarkAudioContextLike = {
    currentTime: 2.5,
    sampleRate: 44100,
    state: 'running',
    destination: { connect() {} },
    resume() {},
    close() {
      state.closed = true;
    },
    createOscillator() {
      return {
        type: 'sawtooth',
        frequency: makeParam(),
        onended: null,
        connect() { return this; },
        disconnect() {},
        start(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
          state.oscStarts++;
        },
        stop(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
        },
      };
    },
    createGain() {
      return {
        gain: makeParam(),
        connect() { return this; },
        disconnect() {},
      };
    },
    createBiquadFilter() {
      return {
        type: 'bandpass',
        frequency: makeParam(),
        Q: makeParam(),
        connect() { return this; },
        disconnect() {},
      };
    },
    createBuffer(_ch: number, len: number, sr: number) {
      const data = new Float32Array(len);
      return { sampleRate: sr, getChannelData: () => data };
    },
    createBufferSource() {
      return {
        buffer: null,
        onended: null,
        connect() { return this; },
        disconnect() {},
        start(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
          state.bufStarts++;
        },
        stop(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
        },
      };
    },
  };

  return {
    ctx,
    ops,
    get oscStarts() { return state.oscStarts; },
    get bufStarts() { return state.bufStarts; },
    get closed() { return state.closed; },
  };
}

function makeMockGltf(label: string): GLTF {
  const scene = new Group();
  scene.name = `mock_glb_${label}`;
  const mesh = new Mesh(new BoxGeometry(0.3, 0.3, 0.3), new MeshStandardMaterial({ color: 0xaa7744 }));
  mesh.name = `mesh_${label}`;
  scene.add(mesh);

  const makeClip = (name: string) =>
    new AnimationClip(name, 1.0, [new NumberKeyframeTrack('.position[y]', [0, 0.5, 1.0], [0, 0.08, 0])]);

  return {
    scene,
    scenes: [scene],
    animations: [makeClip('Idle'), makeClip('Walk'), makeClip('Run')],
    cameras: [],
    asset: {},
    parser: {} as never,
    userData: {},
  } as unknown as GLTF;
}

interface HarnessOpts extends CampusAnimalsOptions {
  world?: WorldQuery;
  assets?: Partial<AssetPort>;
  playerPos?: { x: number; z: number; yaw?: number };
}

function makeHarness(opts: HarnessOpts = {}) {
  const entities = createEntityStore();
  const events = createEventBus((w, e) => {
    throw new Error(`${w}: ${String(e)}`);
  });
  const input = createInput();
  const env = createEnvironment();
  const rand = createRandom(202605);
  const storage = new Map<string, string>();
  const save = createSave({
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => { storage.set(k, v); },
    removeItem: (k) => { storage.delete(k); },
  });
  const hud = emptyHud();
  hud.screen = 'playing';

  const world = opts.world ?? REAL_WORLD ?? makeFlatWorld();

  const defaultAssets: AssetPort = {
    entry(id) { throw new Error(`missing asset ${id}`); },
    has: () => false,
    all: () => [],
    async load() { throw new Error('unexpected load'); },
    release() {},
  };

  const assets: AssetPort = {
    ...defaultAssets,
    ...opts.assets,
  };

  const s: Services = {
    world,
    physics: { raycast: () => null, sphereCast: () => 10 } as never,
    sim: createEmptySim(),
    materials: {} as never,
    environment: env.port,
    entities,
    events,
    input: input.port,
    assets,
    places: { get: () => null, all: () => [], register() {} } as never,
    quality: { current: { tier: 'medium', maxVehicles: 20, maxPeds: 40 }, set() {}, onChange: () => () => {} } as never,
    save,
    hud,
    scene: new Scene(),
    camera: new PerspectiveCamera(60, 1, 0.1, 500),
    random: (n) => rand.stream(n),
  };

  const startPos = opts.playerPos ?? { x: 0, z: 0, yaw: 0 };
  const startY = world.ground(startPos.x, startPos.z)?.y ?? 0;
  const playerId = entities.spawn(EntityKind.Player, {
    authority: 'script',
    archetype: 'player',
    position: { x: startPos.x, y: startY, z: startPos.z },
    yaw: startPos.yaw ?? 0,
  });

  const mod = createCampusAnimals(s, {
    headless: opts.headless ?? true,
    audioContext: opts.audioContext,
    dogCooldownS: opts.dogCooldownS ?? 0.05,
    cullDistanceM: opts.cullDistanceM ?? CULL_DISTANCE_M,
  });

  const loop = createLoop([mod], {
    beforeTick() {
      entities.beginTick();
      input.sample();
    },
    afterTick() {
      events.flush();
    },
    onError(name, phase, e) {
      throw new Error(`${name}/${phase}: ${e instanceof Error ? e.message : String(e)}`);
    },
  });

  const movePlayer = (x: number, z: number, vx = 0, vz = 0): void => {
    const gy = world.ground(x, z)?.y ?? world.terrainHeight(x, z);
    entities.mutate(playerId, 'script', (e) => {
      e.position.x = x;
      e.position.y = gy;
      e.position.z = z;
      e.velocity.x = vx;
      e.velocity.y = 0;
      e.velocity.z = vz;
    });
  };

  return { s, mod, loop, input, entities, world, playerId, movePlayer };
}

describe('campus_animals (W5-CREATURES) — catalog, world.json spatial integrity & E-spot clearance', () => {
  test('1. catalog defines exact species counts (3 squirrels, 3 dogs, 12 pigeons), unique IDs, and GLB slot keys', () => {
    assert.equal(SQUIRREL_SPECS.length, 3, 'expected 3 campus squirrels');
    assert.equal(DOG_SPECS.length, 3, 'expected 3 neighborhood dogs');
    assert.equal(PIGEON_SPECS.length, 12, 'expected 12 campus pigeons');

    assert.equal(SQUIRREL_SPECS.filter((s) => s.zone === 'daramji').length, 2);
    assert.equal(SQUIRREL_SPECS.filter((s) => s.zone === 'aegineung').length, 1);
    assert.deepEqual(
      DOG_SPECS.map((d) => d.district),
      ['beophu', 'chamsari_outer', 'jegi_pyeongsang'],
    );
    assert.equal(PIGEON_SPECS.filter((p) => p.flock === 'central_plaza').length, 4);
    assert.equal(PIGEON_SPECS.filter((p) => p.flock === 'clocktower').length, 4);
    assert.equal(PIGEON_SPECS.filter((p) => p.flock === 'mainhall_lawn').length, 4);

    const ids = [...SQUIRREL_SPECS, ...DOG_SPECS, ...PIGEON_SPECS].map((x) => x.id);
    assert.equal(new Set(ids).size, 18, 'all 18 animal IDs must be unique');

    assert.equal(CREATURE_ASSET_KEYS.squirrel, 'creatures.live_squirrel');
    assert.equal(CREATURE_ASSET_KEYS.dog, 'creatures.alley_dog');
    assert.equal(CREATURE_ASSET_KEYS.pigeon, 'creatures.campus_pigeon');
  });

  test('2. every habitat, patrol, shelter, and landing coordinate is valid on real world.json with 0 building/road intrusions', () => {
    const rw = REAL_WORLD;
    assert.ok(rw, 'public/data/world.json must be available for verification');
    const spots = allHabitatSpots();
    assert.ok(spots.length >= 40);

    for (const ref of spots) {
      const [x, z] = ref.at;
      assert.ok(
        x >= rw.bounds.minX && x <= rw.bounds.maxX && z >= rw.bounds.minZ && z <= rw.bounds.maxZ,
        `${ref.id} (${x},${z}) outside world bounds`,
      );
      const g = rw.ground(x, z);
      assert.ok(g !== null && Number.isFinite(g.y), `${ref.id} (${x},${z}) has no valid ground in world.json`);
      const b = rw.buildingAt(x, z);
      assert.equal(b, null, `${ref.id} (${x},${z}) intrudes building ${b?.name ?? b?.id}`);
      const road: RoadHit | null = rw.nearestRoad(x, z, { drivable: true, maxDistance: 25 });
      if (road) {
        const edgeGap: number = road.distance - road.width / 2;
        assert.ok(edgeGap >= 1.0, `${ref.id} (${x},${z}) intrudes drivable road ${road.name ?? road.roadId} (edgeGap=${edgeGap.toFixed(2)}m)`);
      }
    }
  });

  test('3. all 3 dog patrol & E-interaction coordinates stay >= 3.0m clear of every existing E spot', () => {
    const readJson = (rel: string): unknown =>
      JSON.parse(readFileSync(new URL(`public/content/${rel}.json`, REPO_ROOT), 'utf8'));

    const mapJson = readJson('map') as {
      eats: { id: string; at: [number, number] }[];
      cats: { id: string; at: [number, number] }[];
      shops: { id: string; at: [number, number] }[];
      kiosks: { id: string; at: [number, number] }[];
      wardrobes: { id: string; at: [number, number] }[];
      statue: { at: [number, number] };
      jeon: { at: [number, number] };
      homes: { id: string; at: [number, number] }[];
      travel: { stops: { id: string; at: [number, number] }[] }[];
    };
    const kuJson = readJson('ku_activities') as { activities: { id: string; at: [number, number] }[] };
    const actJson = readJson('activities') as { id: string; at: [number, number] }[];
    const dynJson = readJson('events/world_events') as {
      events: { id: string; at: string; spots: Record<string, { x: number; z: number }> }[];
    };

    const existing: { label: string; at: [number, number] }[] = [
      ...mapJson.eats.map((e) => ({ label: `eat:${e.id}`, at: e.at })),
      ...mapJson.cats.map((e) => ({ label: `cat:${e.id}`, at: e.at })),
      ...mapJson.shops.map((e) => ({ label: `shop:${e.id}`, at: e.at })),
      ...mapJson.kiosks.map((e) => ({ label: `kiosk:${e.id}`, at: e.at })),
      ...mapJson.wardrobes.map((e) => ({ label: `wardrobe:${e.id}`, at: e.at })),
      { label: 'statue', at: mapJson.statue.at },
      { label: 'jeon', at: mapJson.jeon.at },
      ...mapJson.homes.map((e) => ({ label: `home:${e.id}`, at: e.at })),
      ...mapJson.travel.flatMap((t) => t.stops.map((st) => ({ label: `travel:${st.id}`, at: st.at }))),
      ...kuJson.activities.map((a) => ({ label: `ku:${a.id}`, at: a.at })),
      ...actJson.map((a) => ({ label: `act:${a.id}`, at: a.at })),
      ...allInteractionPoints().map((p) => ({ label: `wi:${p.id}`, at: [p.at[0], p.at[1]] as [number, number] })),
      ...BOARDS.map((b, i) => ({
        label: `board:${i}`,
        at: [b[0] - Math.sin(b[2]) * 1.1, b[1] - Math.cos(b[2]) * 1.1] as [number, number],
      })),
      { label: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] },
      ...dynJson.events.map((ev) => ({
        label: `dyn:${ev.id}`,
        at: [ev.spots[ev.at]!.x, ev.spots[ev.at]!.z] as [number, number],
      })),
    ];

    for (const dog of DOG_SPECS) {
      const dogPts = [dog.home, ...dog.patrol];
      for (const [dx, dz] of dogPts) {
        for (const e of existing) {
          const dist = Math.hypot(dx - e.at[0], dz - e.at[1]);
          assert.ok(
            dist >= 3.0,
            `${dog.id} (${dx},${dz}) is only ${dist.toFixed(2)}m from existing E spot ${e.label} (must be >= 3.0m)`,
          );
        }
      }
    }
  });

  test('4. runtime simulation on real world.json stays ground-snapped with 0 building/road intrusions across 300 ticks', async () => {
    assert.ok(REAL_WORLD, 'public/data/world.json must be available');
    const h = makeHarness({ world: REAL_WORLD, playerPos: { x: 200, z: -200 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;
    assert.ok(ctrl);

    h.loop.runTicks(300);

    for (const sq of ctrl.squirrels()) {
      const g = REAL_WORLD.ground(sq.position.x, sq.position.z);
      assert.ok(g !== null, `${sq.id} lost ground`);
      assert.ok(Math.abs(sq.groundY - g.y) < 0.05, `${sq.id} groundY mismatch`);
      assert.equal(REAL_WORLD.buildingAt(sq.position.x, sq.position.z), null, `${sq.id} entered building`);
      const r = REAL_WORLD.nearestRoad(sq.position.x, sq.position.z, { drivable: true, maxDistance: 16 });
      assert.ok(!r || r.distance - r.width / 2 >= 0.6, `${sq.id} entered drivable road`);
    }
    for (const dog of ctrl.dogs()) {
      const g = REAL_WORLD.ground(dog.position.x, dog.position.z);
      assert.ok(g !== null, `${dog.id} lost ground`);
      assert.ok(Math.abs(dog.position.y - g.y) < 0.05, `${dog.id} not snapped to ground`);
      assert.equal(REAL_WORLD.buildingAt(dog.position.x, dog.position.z), null, `${dog.id} entered building`);
      const r = REAL_WORLD.nearestRoad(dog.position.x, dog.position.z, { drivable: true, maxDistance: 16 });
      assert.ok(!r || r.distance - r.width / 2 >= 0.6, `${dog.id} entered drivable road`);
    }
    for (const pg of ctrl.pigeons()) {
      const g = REAL_WORLD.ground(pg.position.x, pg.position.z);
      assert.ok(g !== null, `${pg.id} lost ground`);
      assert.ok(Math.abs(pg.position.y - g.y) < 0.05, `${pg.id} not snapped to ground`);
      assert.equal(REAL_WORLD.buildingAt(pg.position.x, pg.position.z), null, `${pg.id} entered building`);
    }

    h.mod.dispose();
  });
});

describe('campus_animals — squirrel, dog, and pigeon behaviors', () => {
  test('5. squirrels hop along 다람쥐길/애기능 patrol with positive hopHeight and pause cycles', async () => {
    const h = makeHarness({ playerPos: { x: 100, z: 100 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    let sawHopLift = false;
    let sawMoved = false;
    const initPos = ctrl.squirrels()[0]!.position;
    for (let i = 0; i < 120; i++) {
      h.loop.runTicks(1);
      const sq = ctrl.squirrels()[0]!;
      if (sq.hopHeight > 0.05) sawHopLift = true;
      if (Math.hypot(sq.position.x - initPos.x, sq.position.z - initPos.z) > 0.4) sawMoved = true;
    }

    assert.ok(sawHopLift, 'squirrel should hop with positive hopHeight');
    assert.ok(sawMoved, 'squirrel should move along patrol');
    h.mod.dispose();
  });

  test('6. squirrel flees rapidly toward tree/bush shelter when player runs within 5m', async () => {
    const h = makeHarness({ playerPos: { x: 100, z: 100 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    const sq0 = ctrl.squirrels()[0]!;
    // Place player 3.0m away from squirrel and running fast (> 2.8 m/s + sprint)
    h.movePlayer(sq0.position.x + 2.8, sq0.position.z + 1.0, -4.8, 0);
    h.input.port.inject('sprint', 1, 30);
    h.loop.runTicks(4);

    const startled = ctrl.squirrels()[0]!;
    assert.equal(startled.state, 'flee', 'running player within 5m should make squirrel flee');
    assert.equal(startled.animClip, 'Run');

    const startDistShelter = Math.hypot(
      startled.position.x - startled.spec.shelter[0],
      startled.position.z - startled.spec.shelter[1],
    );
    h.loop.runTicks(40);
    const afterFlee = ctrl.squirrels()[0]!;
    const endDistShelter = Math.hypot(
      afterFlee.position.x - afterFlee.spec.shelter[0],
      afterFlee.position.z - afterFlee.spec.shelter[1],
    );
    assert.ok(
      endDistShelter < startDistShelter || endDistShelter < 0.8,
      `squirrel should flee toward shelter (${startDistShelter.toFixed(2)}m -> ${endDistShelter.toFixed(2)}m)`,
    );
    h.mod.dispose();
  });

  test('7. squirrel stops and stares attentively when player approaches quietly within 5m', async () => {
    const h = makeHarness({ playerPos: { x: 100, z: 100 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    const sq0 = ctrl.squirrels()[0]!;
    // Quiet slow walk at ~0.9 m/s from 3.6m toward 3.2m
    let px = sq0.position.x + 3.6;
    const pz = sq0.position.z;
    h.movePlayer(px, pz, 0, 0);
    h.loop.runTicks(2);
    for (let i = 0; i < 25; i++) {
      px -= 0.9 / 60;
      h.movePlayer(px, pz, -0.9, 0);
      h.loop.runTicks(1);
    }

    const watching = ctrl.squirrels()[0]!;
    assert.equal(watching.state, 'stare', 'quiet approach within 5m should trigger stare state');
    assert.equal(watching.speed, 0, 'staring squirrel should stop moving');
    assert.ok(watching.alertness > 0.5, 'staring squirrel should raise alertness');
    assert.equal(watching.animClip, 'Idle');
    h.mod.dispose();
  });

  test('8. neighborhood dog greets, shows E prompt, and reacts to E pet with Korean speech bubble + Web Audio bark', async () => {
    const audio = makeFakeAudioContext();
    const h = makeHarness({ playerPos: { x: 100, z: 100 }, audioContext: audio.ctx, dogCooldownS: 0.05 });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    const dog0 = ctrl.dogs()[0]!;
    // Stand 1.5m from dog on foot
    h.movePlayer(dog0.position.x + 1.5, dog0.position.z, 0, 0);
    h.s.hud.prompt = null;
    h.loop.runTicks(4);

    assert.equal(ctrl.dogs()[0]!.state, 'greet', 'dog should greet player standing nearby');
    const prompt = h.s.hud.prompt as { key: string; text: string } | null;
    assert.ok(prompt !== null && prompt.key === 'E', 'E prompt should be offered near dog');
    assert.ok(prompt.text.includes(dog0.spec.name), 'prompt should name the dog');

    // Press E to pet
    h.input.port.inject('interact', 1, 1);
    h.loop.runTicks(3);

    const petted = ctrl.dogs()[0]!;
    assert.equal(petted.state, 'petted');
    assert.equal(petted.petCount, 1);
    assert.ok(petted.wagRate >= 10, 'petted dog should wag tail excitedly');

    const bubble = ctrl.bubbles.get(dog0.id);
    assert.ok(bubble !== null, 'petting dog must show Korean speech bubble');
    assert.equal(bubble.speaker, dog0.spec.name);
    assert.ok(/[가-힣]/.test(bubble.text), `speech bubble must be Korean, got: ${bubble.text}`);

    assert.equal(ctrl.barkSynth.totalBarks, 1, 'petting dog must synthesize a bark');
    assert.ok(audio.oscStarts >= 2, 'double bark should start >= 2 oscillators');
    assert.ok(audio.bufStarts >= 2, 'double bark should start >= 2 breath noise bursts');
    assert.ok(audio.ops.length >= 12, 'AudioParam automation ops recorded and validated finite/>0');

    h.mod.dispose();
  });

  test('9. dog prompt does not overwrite an existing HUD prompt claimed by another system', async () => {
    const h = makeHarness({ playerPos: { x: 100, z: 100 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;
    const dog0 = ctrl.dogs()[0]!;

    h.movePlayer(dog0.position.x + 1.4, dog0.position.z, 0, 0);
    h.s.hud.prompt = { key: 'E', text: '기존 상호작용' };
    h.loop.runTicks(2);

    assert.equal(h.s.hud.prompt.text, '기존 상호작용', 'must not clobber existing HUD prompt');
    h.mod.dispose();
  });

  test('10. pigeon takes off when player approaches within 4.5m, climbs to 6..10m, circles, and lands safely far away', async () => {
    const h = makeHarness({ playerPos: { x: 200, z: 200 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    const pg0 = ctrl.pigeons()[0]!;
    assert.equal(pg0.state, 'peck');
    assert.equal(pg0.altitude, 0);

    const originX = pg0.position.x;
    const originZ = pg0.position.z;

    // Approach within 3.0m (< 4.5m spook threshold)
    h.movePlayer(originX + 2.5, originZ, 0, 0);
    h.loop.runTicks(3);

    const takingOff = ctrl.pigeons()[0]!;
    assert.equal(takingOff.state, 'takeoff', 'pigeon must take off when player enters 4.5m');
    assert.ok(
      takingOff.targetAltitude >= PIGEON_MIN_CRUISE_ALT_M && takingOff.targetAltitude <= PIGEON_MAX_CRUISE_ALT_M,
      `targetAltitude ${takingOff.targetAltitude.toFixed(2)}m must be in [6, 10]m`,
    );

    let sawCircle = false;
    let sawLand = false;
    let maxAlt = 0;
    let relanded = false;

    for (let i = 0; i < 900; i++) {
      h.loop.runTicks(1);
      const cur = ctrl.pigeons()[0]!;
      if (cur.altitude > maxAlt) maxAlt = cur.altitude;
      if (cur.state === 'circle') sawCircle = true;
      if (cur.state === 'land') sawLand = true;
      if (sawLand && cur.state === 'peck' && cur.altitude === 0) {
        relanded = true;
        break;
      }
    }

    assert.ok(sawCircle, 'pigeon must enter soaring circle phase');
    assert.ok(sawLand, 'pigeon must enter landing descent phase');
    assert.ok(relanded, 'pigeon must complete landing and resume pecking');
    assert.ok(
      maxAlt >= PIGEON_MIN_CRUISE_ALT_M - 0.1 && maxAlt <= PIGEON_MAX_CRUISE_ALT_M + 0.1,
      `peak cruise altitude ${maxAlt.toFixed(2)}m must stay within 6..10m AGL`,
    );

    const finalPg = ctrl.pigeons()[0]!;
    const distFromPlayer = Math.hypot(finalPg.position.x - (originX + 2.5), finalPg.position.z - originZ);
    assert.ok(distFromPlayer > 5.0, `pigeon should land far from player (got ${distFromPlayer.toFixed(2)}m)`);
    h.mod.dispose();
  });

  test('11. vehicle approaching within 4.5m startles grounded pigeons into flight', async () => {
    const h = makeHarness({ playerPos: { x: 200, z: 200 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    const pg = ctrl.pigeons()[4]!; // clocktower flock
    const carY = h.world.ground(pg.position.x, pg.position.z)?.y ?? 0;
    h.entities.spawn(EntityKind.Vehicle, {
      authority: 'script',
      archetype: 'sedan',
      position: { x: pg.position.x + 3.2, y: carY, z: pg.position.z },
      velocity: { x: -6, y: 0, z: 0 },
    });

    h.loop.runTicks(15);
    assert.equal(ctrl.pigeons()[4]!.state, 'takeoff', 'vehicle within 4.5m must spook pigeon');
    h.mod.dispose();
  });
});

describe('campus_animals — 3D GLB upgrade slots, fallback draw-call budget, 60m culling & dispose', () => {
  test('12. 3D GLB upgrade slots load via s.assets.has/load<GLTF> and play Idle/Walk/Run via AnimationMixer', async () => {
    const loadedIds: string[] = [];
    const mockAssets: Partial<AssetPort> = {
      has: (id) =>
        id === CREATURE_ASSET_KEYS.squirrel ||
        id === CREATURE_ASSET_KEYS.dog ||
        id === CREATURE_ASSET_KEYS.pigeon,
      async load<T>(id: string): Promise<T> {
        loadedIds.push(id);
        return makeMockGltf(id) as unknown as T;
      },
    };

    const h = makeHarness({ headless: false, assets: mockAssets, playerPos: { x: -216, z: -130 } });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    assert.equal(loadedIds.length, 3, 'all 3 GLB slots must be loaded when assets.has is true');
    assert.deepEqual(ctrl.view.stats().glbActive, { squirrel: true, dog: true, pigeon: true });

    // Position camera right near 다람쥐길 squirrels, then run tick + frame
    h.s.camera.position.set(-216, 20, -128);
    h.loop.runTicks(2);
    h.loop.runFrame(1 / 60, 0.5);

    const st = ctrl.view.stats();
    assert.ok(st.glbMixerCount > 0, 'GLB instances should create AnimationMixers');
    assert.equal(st.pointLights, 0);

    // Move camera near dog and pet it -> AnimationMixer transitions to Run clip cleanly
    const dog0 = ctrl.dogs()[0]!;
    h.s.camera.position.set(dog0.position.x, dog0.position.y + 2, dog0.position.z + 3);
    ctrl.petDog(dog0.id);
    h.loop.runTicks(2);
    h.loop.runFrame(1 / 60, 0.5);
    assert.equal(ctrl.dogs()[0]!.animClip, 'Run');

    h.mod.dispose();
  });

  test('13. GLB load rejection falls back seamlessly to multi-part procedural model', async () => {
    const mockAssets: Partial<AssetPort> = {
      has: (id) => id === CREATURE_ASSET_KEYS.squirrel || id === CREATURE_ASSET_KEYS.dog,
      async load<T>(id: string): Promise<T> {
        if (id === CREATURE_ASSET_KEYS.squirrel) throw new Error('simulated 404');
        return makeMockGltf(id) as unknown as T;
      },
    };

    const h = makeHarness({ headless: false, assets: mockAssets });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    assert.deepEqual(ctrl.view.stats().glbActive, { squirrel: false, dog: true, pigeon: false });

    // Place camera near 다람쥐길 squirrel: fallback squirrel meshes render cleanly
    const sq0 = ctrl.squirrels()[0]!;
    h.s.camera.position.set(sq0.position.x, sq0.position.y + 2, sq0.position.z + 4);
    h.loop.runTicks(2);
    h.loop.runFrame(1 / 60, 0.5);

    const st = ctrl.view.stats();
    assert.ok(st.drawCalls >= 1 && st.drawCalls <= MAX_FALLBACK_DRAW_CALLS);
    assert.equal(st.pointLights, 0);

    h.mod.dispose();
  });

  test('14. fallback renderer obeys draw calls <= 8 and PointLight === 0 with all 18 animals visible', async () => {
    // Use a large cull distance here solely to force ALL 18 animals visible simultaneously for worst-case draw-call check
    const h = makeHarness({ headless: false, cullDistanceM: 5000 });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    h.s.camera.position.set(-150, 20, -100);
    h.loop.runTicks(3);
    h.loop.runFrame(1 / 60, 0.5);

    const st = ctrl.view.stats();
    assert.equal(st.visibleCount, 18, 'all 18 animals visible in worst-case budget check');
    assert.ok(
      ctrl.view.fallbackMeshCount <= MAX_FALLBACK_DRAW_CALLS,
      `allocated fallback InstancedMeshes (${ctrl.view.fallbackMeshCount}) must be <= ${MAX_FALLBACK_DRAW_CALLS}`,
    );
    assert.ok(
      st.drawCalls > 0 && st.drawCalls <= MAX_FALLBACK_DRAW_CALLS,
      `active fallback drawCalls (${st.drawCalls}) must be in [1, ${MAX_FALLBACK_DRAW_CALLS}]`,
    );
    assert.equal(st.pointLights, 0, 'PointLight count must be 0');

    // Verify scene graph contains zero PointLights
    let lightCount = 0;
    h.s.scene.traverse((o) => {
      if (o instanceof PointLight) lightCount++;
    });
    assert.equal(lightCount, 0, 'scene graph must contain 0 PointLights');

    h.mod.dispose();
  });

  test('15. 60m distance culling hides distant animals and drops draw calls to 0 when > 60m away', async () => {
    const h = makeHarness({ headless: false, cullDistanceM: 60 });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    // Stand right at 본관 잔디 / 시계탑: nearby pigeons visible, far dogs/aegineung culled
    h.s.camera.position.set(-130, 12, -118);
    h.loop.runTicks(2);
    h.loop.runFrame(1 / 60, 0.5);
    const nearStats = ctrl.view.stats();
    assert.ok(nearStats.visibleCount >= 8, `expected nearby pigeons visible, got ${nearStats.visibleCount}`);
    assert.ok(nearStats.culledCount >= 6, `expected distant habitats culled, got ${nearStats.culledCount}`);
    assert.ok(nearStats.drawCalls <= MAX_FALLBACK_DRAW_CALLS);

    // Move camera far away (> 60m from every animal)
    h.s.camera.position.set(900, 10, 900);
    h.loop.runFrame(1 / 60, 0.5);
    const farStats = ctrl.view.stats();
    assert.equal(farStats.visibleCount, 0, 'all 18 animals must be culled beyond 60m');
    assert.equal(farStats.culledCount, 18);
    assert.equal(farStats.drawCalls, 0, 'culled animals must emit 0 draw calls');

    h.mod.dispose();
  });

  test('16. dispose() cleans up scene objects, mixers, bubbles, audio, and controller with 0 leaks', async () => {
    const audio = makeFakeAudioContext();
    const mockAssets: Partial<AssetPort> = {
      has: (id) => id === CREATURE_ASSET_KEYS.dog,
      async load<T>(id: string): Promise<T> {
        return makeMockGltf(id) as unknown as T;
      },
    };

    const h = makeHarness({ headless: false, assets: mockAssets, audioContext: audio.ctx });
    await h.mod.init();
    const ctrl = campusAnimalsOf(h.s)!;

    const dog0 = ctrl.dogs()[0]!;
    h.s.camera.position.set(dog0.position.x, dog0.position.y + 2, dog0.position.z + 2);
    ctrl.petDog(dog0.id);
    h.loop.runTicks(2);
    h.loop.runFrame(1 / 60, 0.5);

    assert.ok(h.s.scene.getObjectByName('campus_animals') !== undefined, 'campus_animals group attached to scene');
    assert.ok(ctrl.bubbles.count > 0);
    assert.ok(ctrl.view.stats().glbMixerCount > 0);

    h.mod.dispose();

    assert.equal(campusAnimalsOf(h.s), null, 'WeakMap controller removed on dispose');
    assert.equal(h.s.scene.getObjectByName('campus_animals'), undefined, 'campus_animals group removed from scene');
    assert.equal(ctrl.view.root.children.length, 0, 'all fallback & GLB child nodes removed');
    assert.equal(ctrl.view.fallbackMeshCount, 0, 'all fallback meshes disposed');
    assert.equal(ctrl.view.stats().glbMixerCount, 0, 'all GLB mixers cleared');
    assert.equal(ctrl.view.stats().disposed, true);
    assert.equal(ctrl.bubbles.count, 0, 'all speech bubbles cleared');
    assert.equal(ctrl.barkSynth.isDisposed, true, 'bark synth marked disposed');
    assert.equal(ctrl.squirrels().length + ctrl.dogs().length + ctrl.pigeons().length, 0);

    // Further tick/frame/pet calls after dispose must be no-ops
    h.loop.runTicks(5);
    h.loop.runFrame(1 / 60, 0.5);
    assert.equal(ctrl.bubbles.count, 0);
    assert.equal(h.s.scene.getObjectByName('campus_animals'), undefined);
  });

  test('17. campusAnimals is wired into src/app/modules.ts after streetLife', () => {
    const modulesText = readFileSync(new URL('src/app/modules.ts', REPO_ROOT), 'utf8');
    assert.ok(modulesText.includes('../actors/campus_animals/module.ts'), 'src/app/modules.ts must import campus_animals module');
    const streetIdx = modulesText.indexOf('streetLife,');
    const animalsIdx = modulesText.indexOf('campusAnimals,');
    assert.ok(streetIdx > 0 && animalsIdx > streetIdx, 'campusAnimals must be registered right after streetLife in MODULES');
  });
});
