/**
 * Comprehensive verification of the independent GameModule `world_interactions`:
 * - Real world.json ground, building, road, and existing-interactable clearance
 * - Bench/steps sitting -> health & stamina recovery -> WASD/Space/E stand-up
 * - Vending machines, printers, ATMs, library seat kiosks & insufficient-funds guards
 * - Monument inspection compendium, SaveV1 persistence, duplicate guard & full completion
 * - Bus stop BIT real-time clock coupling, Ddareungi rent/return toggle, photo booth & snack stalls
 * - Mission/vehicle guards, Web Audio finite/positive AudioParam guards, InstancedMesh budget & dispose cleanup
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  Box3,
  BoxGeometry,
  Color,
  DataTexture,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector3,
} from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetPort } from '../../src/contracts/assets.ts';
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
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { checkCatalog as checkDynCatalog } from '../../src/gameplay/dynamic_events/catalog.ts';
import type { EventDef } from '../../src/gameplay/dynamic_events/catalog.ts';
import { createDynamicEvents } from '../../src/gameplay/dynamic_events/module.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import type { KuActivityCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { BOARDS } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { load as loadSave } from '../../src/gameplay/save.ts';
import {
  allInteractionPoints,
  KIOSKS,
  MAX_INTERACT_RADIUS,
  MONUMENTS,
  SEATS,
  TRANSIT_SPOTS,
} from '../../src/gameplay/world_interactions/catalog.ts';
import type { BitSpot, BikeStationSpot, StreetBoothSpot } from '../../src/gameplay/world_interactions/catalog.ts';
import {
  ATM_ALLOWANCE_KRW,
  LIBRARY_SEATS_KEY,
  PRINTED_REPORT_KEY,
  VENDING_HEAL,
} from '../../src/gameplay/world_interactions/kiosks.ts';
import { createWorldInteractions, worldInteractionsOf } from '../../src/gameplay/world_interactions/module.ts';
import {
  MONUMENT_COMPLETE_BONUS,
  MONUMENT_DISCOVERY_BONUS,
  MONUMENTS_COMPLETE_KEY,
  MONUMENTS_FOUND_KEY,
} from '../../src/gameplay/world_interactions/monuments.ts';
import {
  MIN_EXP_VALUE,
  safeFinite,
  safePositive,
  safeTime,
  WorldInteractionSynth,
} from '../../src/gameplay/world_interactions/synth.ts';
import type { SynthAudioContext } from '../../src/gameplay/world_interactions/synth.ts';
import {
  BIKE_CRUISE_SPEED,
  computeBitArrivals,
  PHOTOS_TAKEN_KEY,
  STREET_SNACKS_KEY,
} from '../../src/gameplay/world_interactions/transit.ts';
import {
  GLB_CULL_DISTANCE,
  MAX_FALLBACK_DRAW_CALLS,
  VISUAL_ASSET_IDS,
  WorldInteractionVisuals,
} from '../../src/gameplay/world_interactions/visuals.ts';
import type { VisualKind } from '../../src/gameplay/world_interactions/visuals.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import type { Surface } from '../../src/contracts/world.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { toGame as cpToGame } from '../../src/places/campus/landmark.ts';
import { createWorld } from '../../src/world/world.ts';
import { file, navBuffer, world } from '../world/load.ts';

const readJson = (rel: string): unknown =>
  JSON.parse(readFileSync(new URL('../../public/content/' + rel + '.json', import.meta.url), 'utf8'));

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
const rawDyn = readJson('events/world_events') as { version: number; events: EventDef[] };
const dynCatalog = checkDynCatalog(rawDyn);
const rawKu = readJson('ku_activities') as KuActivityCatalog;
const kuCatalog = checkKuCatalog(rawKu);

interface RecordedAudioOp {
  readonly kind: 'set' | 'exp';
  readonly value: number;
  readonly time: number;
}

function makeFakeAudioContext(): { ctx: SynthAudioContext; ops: RecordedAudioOp[]; closed: boolean } {
  const ops: RecordedAudioOp[] = [];
  const state = { closed: false };
  const makeParam = (): AudioParam =>
    ({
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
    }) as unknown as AudioParam;

  const ctx: SynthAudioContext = {
    currentTime: 1.25,
    sampleRate: 44100,
    state: 'running',
    destination: {} as AudioDestinationNode,
    async resume() {},
    async close() {
      state.closed = true;
    },
    createOscillator() {
      return {
        type: 'sine',
        frequency: makeParam(),
        connect() {},
        start(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
        },
        stop(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
        },
      } as unknown as OscillatorNode;
    },
    createGain() {
      return {
        gain: makeParam(),
        connect() {},
      } as unknown as GainNode;
    },
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: makeParam(),
        Q: makeParam(),
        connect() {},
      } as unknown as BiquadFilterNode;
    },
    createBuffer(_ch: number, len: number, sr: number) {
      const data = new Float32Array(len);
      return {
        sampleRate: sr,
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    },
    createBufferSource() {
      return {
        buffer: null,
        connect() {},
        start(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
        },
        stop(t?: number) {
          assert.ok(t === undefined || (Number.isFinite(t) && t >= 0));
        },
      } as unknown as AudioBufferSourceNode;
    },
  };
  return {
    ctx,
    ops,
    get closed() {
      return state.closed;
    },
  };
}

async function setupRig(opts: { headless?: boolean; audio?: SynthAudioContext | null } = {}) {
  const storage = new Map<string, string>();
  const errors: string[] = [];
  const random = createRandom(4242);
  const input = createInput();
  const entities = createEntityStore();
  const events = createEventBus((w, e) => {
    errors.push(`${w}: ${e instanceof Error ? e.message : String(e)}`);
  });
  const environment = createEnvironment();
  const places = createPlaces(() => s, (w, e) => {
    errors.push(`${w}: ${e instanceof Error ? e.message : String(e)}`);
  });
  const none = <T>(name: string): T =>
    new Proxy({}, { get: (_, k) => { throw new Error(`${name}.${String(k)} unavailable`); } }) as T;

  const s: Services = {
    world: createWorld(file, navBuffer()),
    physics: none('physics'),
    sim: createEmptySim(),
    materials: none('materials'),
    environment: environment.port,
    entities,
    events,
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
  const gp = createGameplay(s, async () => allContent);
  const dyn = createDynamicEvents(s, async () => dynCatalog);
  const ku = createKuActivities(s, async () => kuCatalog);
  const wi = createWorldInteractions(s, {
    headless: opts.headless ?? false,
    audioContext: opts.audio ?? null,
  });

  const modules: GameModule[] = [
    environment.module,
    physicsModule(s),
    gp,
    dyn,
    ku,
    wi,
    player.module,
    cam.module,
  ];
  const loop = createLoop(modules, {
    beforeTick() {
      entities.beginTick();
      input.sample();
    },
    afterTick() {
      events.flush();
    },
    onError(m, phase, e) {
      errors.push(`${m}/${phase}: ${e instanceof Error ? e.message : String(e)}`);
    },
  });

  await modules[1]!.init();
  for (const f of centralPlaza.floors) {
    const ring = f.ring.map((q) => cpToGame(centralPlaza, q[0], q[1]));
    const y = f.y + centralPlaza.origin[1];
    s.world.registerFloor(centralPlaza.id, {
      id: f.id,
      y,
      surface: f.surface as Surface,
      ceilingY: f.ceilingY + centralPlaza.origin[1],
      ring,
    });
    const xs = ring.map((r) => r[0]);
    const zs = ring.map((r) => r[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const hx = Math.max(1, (Math.max(...xs) - Math.min(...xs)) / 2);
    const hz = Math.max(1, (Math.max(...zs) - Math.min(...zs)) / 2);
    s.physics.addStatic('test.central_plaza', { shape: 'box', half: { x: hx, y: 0.2, z: hz } }, { x: cx, y: y - 0.2, z: cz }, 0, f.surface as Surface);
  }
  for (const m of modules) {
    if (m !== modules[1]) await m.init();
  }

  const start = LANDMARKS.mainGate;
  const g = s.world.ground(start.x, start.z)!;
  player.control.spawn({ x: start.x, y: g.y + 0.02, z: start.z }, start.yaw);
  s.hud.screen = 'playing';
  input.port.setContext('foot');

  // Skip the opening flight quickly by advancing past initial start tick & marking opening completed.
  loop.runTicks(2);

  // Move opening out of the way via saved progress so free play is active immediately.
  const saveNow = s.save.read();
  const baseSave =
    saveNow.status === 'ok'
      ? saveNow.save
      : {
          version: 1 as const,
          seed: 4242,
          savedAt: new Date().toISOString(),
          clockMinutes: 540,
          player: { position: { x: start.x, y: g.y + 0.02, z: start.z }, yaw: start.yaw, health: 100, money: 5000, credits: 0, warningPoints: 0 },
          missions: { opening: { state: 'done' as const, step: 0, best: 1 } },
          collectibles: [],
          unlockedRespawns: [],
          progress: { day: 0 },
        };
  baseSave.missions.opening = { state: 'done', step: 0, best: 1 };
  baseSave.player.money = 5000;
  s.save.write(baseSave);
  gp.reset?.(4242);
  wi.reset?.(4242);
  loop.runTicks(3);

  const ctrl = worldInteractionsOf(s);
  assert.ok(ctrl, 'worldInteractionsOf(s) must return controller once gameplay is active');

  const teleport = (x: number, z: number, yaw = 0): void => {
    const gr = s.world.ground(x, z);
    assert.ok(gr, `No ground at (${x}, ${z})`);
    const pos = { x, y: gr.y + 0.02, z };
    s.physics.character(s.entities.playerId)?.teleport(pos, yaw);
    s.entities.mutate(s.entities.playerId, 'physics', (e) => {
      e.position = pos;
      e.yaw = yaw;
      e.velocity = { x: 0, y: 0, z: 0 };
    });
  };

  return { s, loop, input, storage, errors, ctrl, wi, gp, player, teleport, disposeAll: () => { for (const m of [...modules].reverse()) m.dispose(); } };
}

describe('world_interactions — catalog & real world.json spatial verification', () => {
  test('1. catalog meets required counts, unique IDs, and <= 2.4m radii', () => {
    assert.ok(SEATS.length >= 18, `expected >= 18 seats, got ${SEATS.length}`);
    assert.ok(MONUMENTS.length >= 12, `expected >= 12 monuments, got ${MONUMENTS.length}`);
    assert.ok(KIOSKS.filter((k) => k.kind === 'vending').length >= 4, 'expected campus + Chamsari vending machines');
    assert.ok(KIOSKS.filter((k) => k.kind === 'printer').length >= 4, 'expected >= 4 printers');
    assert.ok(KIOSKS.filter((k) => k.kind === 'atm').length >= 3, 'expected >= 3 ATMs');
    assert.ok(KIOSKS.filter((k) => k.kind === 'library_seat').length >= 3, 'expected >= 3 library seat kiosks');
    assert.ok(TRANSIT_SPOTS.filter((t) => t.kind === 'bit').length >= 3, 'expected >= 3 BIT bus displays');
    assert.ok(TRANSIT_SPOTS.filter((t) => t.kind === 'bike').length >= 3, 'expected >= 3 bike stations');
    assert.ok(TRANSIT_SPOTS.filter((t) => t.kind === 'photo_booth').length >= 1, 'expected photo booth');
    assert.ok(TRANSIT_SPOTS.filter((t) => t.kind === 'snack_stall').length >= 2, 'expected street snack stalls');

    const pts = allInteractionPoints();
    const seen = new Set<string>();
    for (const p of pts) {
      assert.ok(!seen.has(p.id), `duplicate interaction id: ${p.id}`);
      seen.add(p.id);
      assert.ok(p.radius > 0 && p.radius <= MAX_INTERACT_RADIUS, `${p.id} radius ${p.radius} exceeds ${MAX_INTERACT_RADIUS}`);
    }
  });

  test('2. every interaction point lies on valid world.json ground, outside buildings, and clear of drivable roads', () => {
    const pts = allInteractionPoints();
    for (const p of pts) {
      const [x, z] = p.at;
      assert.ok(
        x >= world.bounds.minX && x <= world.bounds.maxX && z >= world.bounds.minZ && z <= world.bounds.maxZ,
        `${p.id} (${x},${z}) outside world bounds`,
      );
      const g = world.ground(x, z);
      assert.ok(g !== null && Number.isFinite(g.y), `${p.id} (${x},${z}) has no valid ground in world.json`);
      for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]] as const) {
        assert.ok(world.ground(x + dx, z + dz) !== null, `${p.id} (${x},${z}) is too close to terrain hole at (${dx},${dz})`);
      }
      const b = world.buildingAt(x, z);
      assert.equal(b, null, `${p.id} (${x},${z}) overlaps building ${b?.name ?? b?.id}`);
      const r = world.nearestRoad(x, z, { drivable: true, maxDistance: 20 });
      if (r) {
        const edgeGap = r.distance - r.width / 2;
        assert.ok(edgeGap >= 0.35, `${p.id} (${x},${z}) encroaches drivable road ${r.name ?? r.roadId} (edgeGap=${edgeGap.toFixed(2)}m)`);
      }
    }
  });

  test('3. zero conflict: >= 2.5m clear of eats.ts and all fixed interactables, and mutually non-overlapping', () => {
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
      ...kuCatalog.activities.map((a) => ({ label: `ku:${a.id}`, at: a.at as [number, number] })),
      ...BOARDS.map((b, i) => ({
        label: `board:${i}`,
        at: [b[0] - Math.sin(b[2]) * 1.1, b[1] - Math.cos(b[2]) * 1.1] as [number, number],
      })),
      { label: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] },
    ];

    const pts = allInteractionPoints();
    for (const p of pts) {
      for (const ex of existing) {
        const d = Math.hypot(p.at[0] - ex.at[0], p.at[1] - ex.at[1]);
        assert.ok(d >= 2.5, `${p.id} is only ${d.toFixed(2)}m from existing ${ex.label} (must be >= 2.5m)`);
      }
    }
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i]!;
        const b = pts[j]!;
        const d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
        assert.ok(d >= 2.5, `${a.id} and ${b.id} are only ${d.toFixed(2)}m apart (must be >= 2.5m)`);
      }
    }
  });
});

describe('world_interactions — gameplay mechanics & integration', () => {
  test('4. bench sit -> gradual health & stamina recovery -> immediate WASD/Space/E stand-up', async () => {
    const rig = await setupRig({ headless: true });
    try {
      const seat = SEATS[0]!;
      rig.teleport(seat.at[0], seat.at[1]);
      // Lower health & stamina so recovery is measurable.
      rig.s.entities.mutate(rig.s.entities.playerId, 'script', (e) => { e.health = 55; });
      const ch = rig.s.physics.character(rig.s.entities.playerId) as { stamina: number };
      ch.stamina = 0.2;
      rig.loop.runTicks(2);

      // Press E to sit via real input pipeline!
      rig.input.port.inject('interact', 1, 1);
      rig.loop.runTicks(3);
      assert.equal(rig.ctrl.seats.sitting, true, 'pressing E near bench should sit player down');
      assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.tags.has('seated'), true);
      assert.ok(rig.s.hud.prompt?.text.includes('일어서기'), 'seated HUD prompt must show stand-up hint');

      // Sit for 2 seconds (120 ticks) and verify health & stamina increased!
      rig.loop.runTicks(120);
      const hpAfter = rig.s.entities.get(rig.s.entities.playerId)!.health;
      const stAfter = rig.s.physics.character(rig.s.entities.playerId)!.stamina;
      assert.ok(hpAfter > 68, `health should gradually recover while seated (got ${hpAfter})`);
      assert.ok(stAfter > 0.75, `stamina should gradually recover while seated (got ${stAfter})`);

      // Press W (moveForward) -> immediate stand-up!
      rig.input.port.inject('moveForward', 1, 1);
      rig.loop.runTicks(2);
      assert.equal(rig.ctrl.seats.sitting, false, 'WASD must stand player up immediately');
      assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.tags.has('seated'), false);

      // Wait cooldown, sit again, then test Space (jump) stand-up!
      rig.loop.runTicks(35);
      rig.ctrl.seats.sit(seat);
      assert.equal(rig.ctrl.seats.sitting, true);
      rig.input.port.inject('jump', 1, 1);
      rig.loop.runTicks(2);
      assert.equal(rig.ctrl.seats.sitting, false, 'Space (jump) must stand player up immediately');

      // Sit again and test E stand-up after lock window!
      rig.loop.runTicks(35);
      rig.ctrl.seats.sit(seat);
      rig.loop.runTicks(20);
      rig.input.port.inject('interact', 1, 1);
      rig.loop.runTicks(2);
      assert.equal(rig.ctrl.seats.sitting, false, 'E must stand player up');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('5. vehicle & mission guards disable interactions and auto-stand seated player', async () => {
    const rig = await setupRig({ headless: true });
    try {
      const seat = SEATS[0]!;
      rig.teleport(seat.at[0], seat.at[1]);
      rig.loop.runTicks(2);
      assert.equal(rig.ctrl.seats.sit(seat), true);
      assert.equal(rig.ctrl.seats.sitting, true);

      // Entering a vehicle must force stand-up and disable offers.
      const vId = rig.s.entities.spawn(EntityKind.Vehicle, {
        authority: 'physics',
        archetype: 'scooter',
        position: { x: seat.at[0] + 1, y: rig.s.world.ground(seat.at[0] + 1, seat.at[1])!.y + 0.2, z: seat.at[1] },
        yaw: 0,
      });
      rig.s.physics.createVehicle(vId, 'scooter', rig.s.entities.get(vId)!.position, 0);
      rig.s.events.emit('vehicle.entered', { vehicle: vId, actor: rig.s.entities.playerId });
      rig.loop.runTicks(2);
      assert.equal(rig.ctrl.seats.sitting, false, 'vehicle.entered must auto-stand seated player');

      // Simulate player seated in vehicle entity state -> offers must be suppressed.
      rig.s.entities.setAuthority(rig.s.entities.playerId, 'script');
      rig.s.entities.mutate(rig.s.entities.playerId, 'script', (e) => { e.vehicle = vId; });
      assert.equal(rig.ctrl.isFree(), false, 'driving/in-vehicle must disable world_interactions');
      assert.equal(rig.ctrl.seats.offers(false).actions.length, 0);
      assert.equal(rig.ctrl.kiosks.offers(false).actions.length, 0);
      assert.equal(rig.ctrl.monuments.offers(false).actions.length, 0);
      assert.equal(rig.ctrl.transit.offers(false).actions.length, 0);

      // Restore on foot, simulate paused/menu -> disabled as well.
      rig.s.entities.mutate(rig.s.entities.playerId, 'script', (e) => { e.vehicle = null; });
      rig.s.entities.setAuthority(rig.s.entities.playerId, 'physics');
      rig.s.hud.screen = 'paused';
      assert.equal(rig.ctrl.isFree(), false, 'paused screen must disable world_interactions');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('6. vending machine deducts money, heals/restores stamina, boosts speed, plays canDrop SFX, and guards poor balance', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const vend = KIOSKS.find((k) => k.kind === 'vending')!;
      rig.s.entities.mutate(rig.s.entities.playerId, 'script', (e) => { e.health = 60; });
      const ch = rig.s.physics.character(rig.s.entities.playerId) as { stamina: number };
      ch.stamina = 0.25;
      const beforeMoney = inspect().hud.money;

      assert.equal(rig.ctrl.kiosks.interact(vend), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, beforeMoney - vend.price, 'vending must deduct exact drink price');
      assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 60 + VENDING_HEAL);
      assert.ok(ch.stamina >= 0.69, `stamina should jump on vending drink (got ${ch.stamina})`);
      assert.ok(rig.ctrl.kiosks.snapshot().drinkBoostS > 0, 'vending must activate drink speed boost');
      assert.ok(audio.ops.length > 0, 'canDrop Web Audio ops must have fired');

      // Drain remaining money by buying until poor, then verify insufficient balance is rejected cleanly.
      while (inspect().hud.money >= vend.price) {
        rig.loop.runTicks(90);
        rig.ctrl.kiosks.interact(vend);
        rig.loop.runTicks(1);
      }
      rig.loop.runTicks(90);
      const lowMoney = inspect().hud.money;
      assert.equal(rig.ctrl.kiosks.interact(vend), false, 'vending must fail when balance < price');
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, lowMoney, 'insufficient funds must not deduct money');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('7. campus printer deducts ₩300, increments SaveV1.progress["printed_report"], and handles insufficient funds', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const printer = KIOSKS.find((k) => k.kind === 'printer')!;
      const m0 = inspect().hud.money;

      assert.equal(rig.ctrl.kiosks.interact(printer), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, m0 - 300);
      assert.equal(inspect().progress[PRINTED_REPORT_KEY], 1);

      rig.loop.runTicks(90);
      assert.equal(rig.ctrl.kiosks.interact(printer), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().progress[PRINTED_REPORT_KEY], 2);

      const loaded = loadSave(rig.s.save);
      assert.equal(loaded.status, 'loaded');
      if (loaded.status === 'loaded') {
        assert.equal(loaded.state.progress[PRINTED_REPORT_KEY], 2, 'printed_report must persist in SaveV1');
      }
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('8. campus ATM pays daily ₩5,000 allowance once per day, saves to SaveV1, and shows balance on repeat', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const atm = KIOSKS.find((k) => k.kind === 'atm')!;
      const m0 = inspect().hud.money;

      assert.equal(rig.ctrl.kiosks.interact(atm), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, m0 + ATM_ALLOWANCE_KRW, 'first ATM use today must grant ₩5,000');
      assert.equal(rig.ctrl.kiosks.snapshot().atmClaimedToday, true);

      // Repeat on same day -> balance check only, no extra money!
      rig.loop.runTicks(90);
      assert.equal(rig.ctrl.kiosks.interact(atm), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, m0 + ATM_ALLOWANCE_KRW, 'second ATM use same day must not grant extra money');

      // Advance game day via save & reload -> new day allows withdrawal again!
      const saved = rig.s.save.read();
      assert.equal(saved.status, 'ok');
      if (saved.status === 'ok') {
        saved.save.progress.day = (saved.save.progress.day ?? 0) + 1;
        rig.s.save.write(saved.save);
      }
      rig.gp.reset?.(4242);
      rig.wi.reset?.(4242);
      rig.loop.runTicks(3);
      const ctrl2 = worldInteractionsOf(rig.s)!;
      const mDay2 = inspect().hud.money;
      assert.equal(ctrl2.kiosks.interact(atm), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, mDay2 + ATM_ALLOWANCE_KRW, 'next day ATM withdrawal must succeed');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('9. library seat kiosk reserves reading seat, restores stamina, and activates focus buff', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const lib = KIOSKS.find((k) => k.kind === 'library_seat')!;
      const ch = rig.s.physics.character(rig.s.entities.playerId) as { stamina: number };
      ch.stamina = 0.4;

      assert.equal(rig.ctrl.kiosks.interact(lib), true);
      rig.loop.runTicks(1);
      const snap = rig.ctrl.kiosks.snapshot();
      assert.ok(snap.focusBuffS > 100, 'library kiosk must enable focus buff');
      assert.ok(snap.lastSeatCode !== null, 'library kiosk must assign seat code');
      assert.ok(ch.stamina >= 0.74, 'library kiosk must refresh stamina');
      assert.equal(inspect().progress[LIBRARY_SEATS_KEY], 1);
      assert.ok(rig.s.hud.gauge?.label.includes('열람실 집중'), 'focus buff should display in HUD gauge');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('10. monument discovery records SaveV1.progress["monuments.found"], awards ₩1,000, and prevents duplicate payout', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const mon = MONUMENTS[0]!;
      const m0 = inspect().hud.money;

      const r1 = rig.ctrl.monuments.inspect(mon);
      rig.loop.runTicks(1);
      assert.equal(r1.firstTime, true);
      assert.equal(r1.found, 1);
      assert.equal(inspect().progress[MONUMENTS_FOUND_KEY], 1);
      assert.equal(inspect().hud.money, m0 + MONUMENT_DISCOVERY_BONUS);

      // Re-inspect same monument: no duplicate reward or count!
      rig.loop.runTicks(80);
      const r2 = rig.ctrl.monuments.inspect(mon);
      rig.loop.runTicks(1);
      assert.equal(r2.firstTime, false);
      assert.equal(r2.found, 1);
      assert.equal(inspect().progress[MONUMENTS_FOUND_KEY], 1);
      assert.equal(inspect().hud.money, m0 + MONUMENT_DISCOVERY_BONUS);
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('11. discovering all 13 monuments awards completion bonus + title and passes SaveV1 load validation', async () => {
    const rig = await setupRig({ headless: true });
    try {
      const m0 = inspect().hud.money;
      let lastCompleted = false;
      for (const mon of MONUMENTS) {
        const res = rig.ctrl.monuments.inspect(mon);
        lastCompleted = res.completedAll;
        rig.loop.runTicks(75);
      }
      assert.equal(lastCompleted, true, 'final monument must trigger completion bonus');
      assert.equal(inspect().progress[MONUMENTS_FOUND_KEY], MONUMENTS.length);
      assert.equal(inspect().progress[MONUMENTS_COMPLETE_KEY], 1);
      assert.equal(
        inspect().hud.money,
        m0 + MONUMENTS.length * MONUMENT_DISCOVERY_BONUS + MONUMENT_COMPLETE_BONUS,
      );

      // Verify persisted SaveV1 passes strict gameplay/save.ts load() validation!
      const loaded = loadSave(rig.s.save);
      assert.equal(loaded.status, 'loaded', 'SaveV1 with monument progress must load without damage');
      if (loaded.status === 'loaded') {
        assert.equal(loaded.state.progress[MONUMENTS_FOUND_KEY], MONUMENTS.length);
        assert.equal(loaded.state.progress[MONUMENTS_COMPLETE_KEY], 1);
      }
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('12. BIT bus display dynamically couples to environment.clockMinutes (peak, daytime, late-night)', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const bit = TRANSIT_SPOTS.find((t): t is BitSpot => t.kind === 'bit')!;

      // Peak rush hour (08:15 = 495 min)
      rig.s.environment.setClock(495);
      const peak = rig.ctrl.transit.checkBit(bit);
      assert.equal(peak.clockText, '08:15');
      assert.equal(peak.isPeak, true);
      assert.equal(peak.isLateNight, false);
      assert.ok(peak.arrivals.every((a) => a.etaMin >= 1 && a.etaMin <= 7));

      // Daytime off-peak (14:20 = 860 min)
      rig.loop.runTicks(75);
      rig.s.environment.setClock(860);
      const day = rig.ctrl.transit.checkBit(bit);
      assert.equal(day.clockText, '14:20');
      assert.equal(day.isPeak, false);
      assert.equal(day.isLateNight, false);

      // Late night (01:10 = 70 min) -> first bus countdown
      rig.loop.runTicks(75);
      rig.s.environment.setClock(70);
      const night = rig.ctrl.transit.checkBit(bit);
      assert.equal(night.clockText, '01:10');
      assert.equal(night.isLateNight, true);
      assert.ok(night.arrivals.every((a) => a.status === 'first_bus' && a.etaMin > 200));

      // Verify pure function handles out-of-range / NaN clock safely
      const fallback = computeBitArrivals(bit, Number.NaN);
      assert.equal(fallback.clockText, '00:00');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('13. Ddareungi bike rack toggles rent/return state and applies gentle speed buff on foot', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const bike = TRANSIT_SPOTS.find((t): t is BikeStationSpot => t.kind === 'bike')!;
      assert.equal(rig.ctrl.transit.hasBike, false);

      // Rent
      assert.equal(rig.ctrl.transit.toggleBike(bike), true);
      rig.loop.runTicks(2);
      assert.equal(rig.ctrl.transit.hasBike, true);
      assert.equal(rig.ctrl.transit.snapshot().rentedFrom, bike.id);
      assert.ok(rig.s.hud.gauge?.label.includes('따릉이'), 'HUD gauge should reflect active Ddareungi');
      assert.equal(BIKE_CRUISE_SPEED, 7.8);

      // Return
      rig.loop.runTicks(75);
      assert.equal(rig.ctrl.transit.toggleBike(bike), false);
      rig.loop.runTicks(2);
      assert.equal(rig.ctrl.transit.hasBike, false);
      assert.equal(rig.ctrl.transit.snapshot().rentedFrom, null);
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('14. Chamsari photo booth & bungeoppang/hotteok snack stalls deduct money, heal, and save progress', async () => {
    const audio = makeFakeAudioContext();
    const rig = await setupRig({ headless: true, audio: audio.ctx });
    try {
      const photo = TRANSIT_SPOTS.find((t): t is StreetBoothSpot => t.kind === 'photo_booth')!;
      const snack = TRANSIT_SPOTS.find((t): t is StreetBoothSpot => t.kind === 'snack_stall')!;

      const m0 = inspect().hud.money;
      assert.equal(rig.ctrl.transit.interact(photo), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, m0 - photo.price);
      assert.equal(inspect().progress[PHOTOS_TAKEN_KEY], 1);

      rig.loop.runTicks(75);
      rig.s.entities.mutate(rig.s.entities.playerId, 'script', (e) => { e.health = 70; });
      const m1 = inspect().hud.money;
      assert.equal(rig.ctrl.transit.interact(snack), true);
      rig.loop.runTicks(1);
      assert.equal(inspect().hud.money, m1 - snack.price);
      assert.equal(inspect().progress[STREET_SNACKS_KEY], 1);
      assert.ok(rig.s.entities.get(rig.s.entities.playerId)!.health >= 88, 'street snack should restore health');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });

  test('15. Web Audio AudioParam sanitizers & all WorldInteractionSynth SFX guarantee finite positive values', () => {
    assert.equal(safeFinite(Number.NaN, 123), 123);
    assert.equal(safeFinite(Number.POSITIVE_INFINITY, 123), 123);
    assert.equal(safeFinite(Number.NEGATIVE_INFINITY, 123), 123);
    assert.ok(safePositive(0, 0.1) >= MIN_EXP_VALUE);
    assert.ok(safePositive(-50, 0.1) >= MIN_EXP_VALUE);
    assert.ok(safePositive(Number.NaN, 0.2) >= MIN_EXP_VALUE);
    assert.equal(safeTime(Number.NaN, Number.NaN), 0);
    assert.equal(safeTime(-5, -2), 0);

    const fake = makeFakeAudioContext();
    const synth = new WorldInteractionSynth(fake.ctx);
    synth.canDrop();
    synth.printer();
    synth.atm(true);
    synth.atm(false);
    synth.libraryBeep();
    synth.monumentChime(false);
    synth.monumentChime(true);
    synth.busBitBeep();
    synth.bikeBell(true);
    synth.bikeBell(false);
    synth.cameraShutter();
    synth.snackSizzle();
    synth.sitChime();
    assert.ok(fake.ops.length >= 40, `expected all SFX to schedule AudioParams, got ${fake.ops.length}`);
    synth.dispose();
  });

  test('16. Procedural fallback visuals stay <= 6 draw calls, 0 PointLights, multi-part + textured, and dispose() cleans up', async () => {
    const rig = await setupRig({ headless: false });
    try {
      const drawCalls = rig.ctrl.drawCalls;
      assert.ok(
        drawCalls > 0 && drawCalls <= MAX_FALLBACK_DRAW_CALLS,
        `expected 1..${MAX_FALLBACK_DRAW_CALLS} fallback draw calls, got ${drawCalls}`,
      );
      const vis = rig.ctrl.visuals;
      assert.ok(vis, 'ctrl.visuals must be available in non-headless mode');
      assert.equal(vis.pointLightCount, 0, 'world_interactions visuals must create 0 PointLights');

      let pointLightsInScene = 0;
      rig.s.scene.traverse((o) => {
        if (o instanceof PointLight) pointLightsInScene++;
      });
      assert.equal(pointLightsInScene, 0, 'scene must contain 0 PointLights from world_interactions');

      for (const mesh of vis.meshes) {
        const mat = mesh.material as MeshStandardMaterial;
        assert.ok(mat.map !== null, `${mesh.name} must use a procedural texture map (not a solid flat box)`);
        const posAttr = mesh.geometry.getAttribute('position');
        assert.ok(posAttr.count > 24, `${mesh.name} must be multi-part geometry (> 24 vertices, got ${posAttr.count})`);
        assert.equal(mesh.castShadow, false, `${mesh.name} castShadow must be false`);
        assert.equal(mesh.receiveShadow, true, `${mesh.name} receiveShadow must be true`);
      }

      const beforeChildren = rig.s.scene.children.length;
      assert.ok(beforeChildren >= drawCalls);

      // Sit down right before dispose to ensure dispose cleanly unfreezes/stands player too.
      const seat = SEATS[0]!;
      rig.teleport(seat.at[0], seat.at[1]);
      rig.loop.runTicks(1);
      rig.ctrl.seats.sit(seat);
      assert.equal(rig.ctrl.seats.sitting, true);

      rig.wi.dispose();
      assert.equal(worldInteractionsOf(rig.s), null, 'dispose() must unregister worldInteractionsOf(s)');
      assert.equal(rig.s.scene.children.length, beforeChildren - drawCalls, 'dispose() must remove all InstancedMeshes from scene');
      assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.tags.has('seated'), false, 'dispose() must clear seated tag');

      // Calling dispose() twice must be idempotent and error-free.
      rig.wi.dispose();
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }
  });
});

interface MockGlbRecord {
  readonly gltf: GLTF;
  readonly geoDisposeCount: () => number;
  readonly matDisposeCount: () => number;
  readonly texDisposeCount: () => number;
}

function makeMockGlb(opts: { emissive?: boolean; empty?: boolean } = {}): MockGlbRecord {
  const root = new Group();
  let geoDisposes = 0;
  let matDisposes = 0;
  let texDisposes = 0;

  if (!opts.empty) {
    const geo = new BoxGeometry(0.8, 1.6, 0.6);
    const origGeoDispose = geo.dispose.bind(geo);
    geo.dispose = () => {
      geoDisposes++;
      origGeoDispose();
    };

    const tex = new DataTexture(new Uint8Array(4 * 4 * 4).fill(220), 4, 4, RGBAFormat, UnsignedByteType);
    const origTexDispose = tex.dispose.bind(tex);
    tex.dispose = () => {
      texDisposes++;
      origTexDispose();
    };

    const mat = new MeshStandardMaterial({
      color: 0xffffff,
      map: tex,
      emissive: opts.emissive ? new Color(0x88ccff) : new Color(0x000000),
      emissiveIntensity: opts.emissive ? 1.0 : 0,
    });
    const origMatDispose = mat.dispose.bind(mat);
    mat.dispose = () => {
      matDisposes++;
      origMatDispose();
    };

    const mesh = new Mesh(geo, mat);
    mesh.castShadow = true; // Verify loader resets this to false
    mesh.receiveShadow = false; // Verify loader sets this to true
    root.add(mesh);
  }

  return {
    gltf: { scene: root } as unknown as GLTF,
    geoDisposeCount: () => geoDisposes,
    matDisposeCount: () => matDisposes,
    texDisposeCount: () => texDisposes,
  };
}

function makeMockAssets(handlers: {
  has: (id: string) => boolean;
  load: (id: string) => Promise<GLTF>;
  released?: string[];
}): AssetPort {
  return {
    entry(id: string) {
      return {
        id,
        lane: 'props',
        url: `assets/${id}.glb`,
        type: 'glb',
        bytes: 1024,
        sha256: '0',
        licence: 'project-original',
        author: 'test',
        sourceUrl: null,
        attribution: null,
        modified: false,
      };
    },
    has: handlers.has,
    all: () => [],
    load<T>(id: string) {
      return handlers.load(id) as Promise<T>;
    },
    release(id: string) {
      handlers.released?.push(id);
    },
  };
}

describe('world_interactions — 3D visuals GLB loader, fallback, night emissive & zero-leak dispose', () => {
  test('17. async GLB loader loads all 10 props.ku_* assets, hides fallbacks, enforces shadows & 90m distance culling', async () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, 1, 0.12, 5000);
    const env = createEnvironment();
    const loadedIds: string[] = [];
    const releasedIds: string[] = [];
    const records = new Map<string, MockGlbRecord>();

    const allAssetIds = Object.values(VISUAL_ASSET_IDS);
    assert.deepEqual(
      [...allAssetIds].sort(),
      [
        'props.ku_atm_kiosk',
        'props.ku_bungeoppang_cart',
        'props.ku_bus_bit_kiosk',
        'props.ku_campus_bench',
        'props.ku_ddareungi_bike',
        'props.ku_library_kiosk',
        'props.ku_monument_plaque',
        'props.ku_photo_booth',
        'props.ku_print_kiosk',
        'props.ku_vending_machine',
      ],
    );

    const assets = makeMockAssets({
      has: (id) => allAssetIds.includes(id),
      load: async (id) => {
        loadedIds.push(id);
        const rec = makeMockGlb({ emissive: id !== 'props.ku_campus_bench' });
        records.set(id, rec);
        return rec.gltf;
      },
      released: releasedIds,
    });

    const visuals = new WorldInteractionVisuals(
      { scene, world, assets, environment: env.port, camera },
      false,
      {
        includeExistingTransitProps: true,
      },
    );

    try {
      await visuals.whenSettled();

      assert.equal(loadedIds.length, 10, 'all 10 props.ku_* GLB assets must be requested asynchronously');
      for (const kind of Object.keys(VISUAL_ASSET_IDS) as VisualKind[]) {
        assert.equal(visuals.getGlbStatus(kind), 'loaded', `${kind} must report loaded status`);
        const fb = visuals.getFallbackMesh(kind);
        assert.ok(fb, `${kind} fallback mesh must exist`);
        assert.equal(fb.visible, false, `${kind} fallback InstancedMesh must be hidden once GLB loads`);

        const glbGroup = visuals.getGlbGroup(kind);
        assert.ok(glbGroup, `${kind} GLB group must be mounted in scene`);
        assert.ok(glbGroup.children.length > 0, `${kind} GLB group must hold spot clones`);
        glbGroup.traverse((child) => {
          if (child instanceof Mesh) {
            assert.equal(child.castShadow, false, `${kind} GLB mesh castShadow must be false`);
            assert.equal(child.receiveShadow, true, `${kind} GLB mesh receiveShadow must be true`);
          }
        });
      }
      assert.equal(visuals.drawCalls, 0, 'all fallback draw calls must be 0 when all kinds use GLBs');

      // Verify 90m horizontal distance culling on vending GLB spots.
      const vendingGroup = visuals.getGlbGroup('vending')!;
      assert.ok(vendingGroup.children.length >= 2, 'need >= 2 vending spots for culling contrast');
      const nearSpotObj = vendingGroup.children[0]!;
      const farSpotObj = vendingGroup.children[vendingGroup.children.length - 1]!;
      assert.ok(
        Math.hypot(nearSpotObj.position.x - farSpotObj.position.x, nearSpotObj.position.z - farSpotObj.position.z) >
          GLB_CULL_DISTANCE * 2,
        'test vending spots should be well over 90m apart',
      );

      // Stand 0m from spot 0 -> visible; far spot -> culled.
      camera.position.set(nearSpotObj.position.x, nearSpotObj.position.y + 1.6, nearSpotObj.position.z);
      visuals.updateCulling();
      assert.equal(nearSpotObj.visible, true, 'GLB spot at 0m must be visible');
      assert.equal(farSpotObj.visible, false, 'GLB spot > 90m away must be culled');
      assert.equal(vendingGroup.visible, true);

      // Boundary check: 89m -> visible, 91m -> culled.
      camera.position.set(nearSpotObj.position.x + 89, nearSpotObj.position.y + 1.6, nearSpotObj.position.z);
      visuals.updateCulling();
      assert.equal(nearSpotObj.visible, true, 'GLB spot at 89m (<= 90m) must stay visible');

      camera.position.set(nearSpotObj.position.x + 91, nearSpotObj.position.y + 1.6, nearSpotObj.position.z);
      visuals.updateCulling();
      assert.equal(nearSpotObj.visible, false, 'GLB spot at 91m (> 90m) must be culled');

      // Far away from entire map -> whole group hidden.
      camera.position.set(5000, 10, 5000);
      visuals.updateCulling();
      assert.equal(vendingGroup.visible, false, 'GLB group must hide when all spots are > 90m away');
    } finally {
      visuals.dispose();
    }
    assert.equal(scene.children.length, 0, 'dispose() must leave 0 scene children after GLB load');
    assert.equal(releasedIds.length, 10, 'dispose() must release all 10 loaded GLB assets');
  });

  test('18. GLB loader rejection or empty scene cleanly falls back to procedural visuals without error', async () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, 1, 0.12, 5000);
    const env = createEnvironment();

    const assets = makeMockAssets({
      has: (id) =>
        id === VISUAL_ASSET_IDS.vending ||
        id === VISUAL_ASSET_IDS.atm ||
        id === VISUAL_ASSET_IDS.printer,
      load: async (id) => {
        if (id === VISUAL_ASSET_IDS.vending) throw new Error('simulated 503 GLB fetch error');
        if (id === VISUAL_ASSET_IDS.atm) return makeMockGlb({ empty: true }).gltf;
        return makeMockGlb({ emissive: true }).gltf;
      },
    });

    const visuals = new WorldInteractionVisuals({ scene, world, assets, environment: env.port, camera }, false);
    try {
      await visuals.whenSettled();

      assert.equal(visuals.getGlbStatus('vending'), 'failed', 'rejected load must record failed status');
      assert.equal(visuals.getFallbackMesh('vending')!.visible, true, 'vending fallback must stay visible on error');
      assert.equal(visuals.getGlbGroup('vending'), null, 'failed GLB must not mount a group');

      assert.equal(visuals.getGlbStatus('atm'), 'failed', 'empty GLB scene must record failed status');
      assert.equal(visuals.getFallbackMesh('atm')!.visible, true, 'atm fallback must stay visible on empty GLB');

      assert.equal(visuals.getGlbStatus('printer'), 'loaded', 'sibling valid GLB must still succeed');
      assert.equal(visuals.getFallbackMesh('printer')!.visible, false, 'printer fallback must hide once GLB succeeds');

      assert.equal(visuals.getGlbStatus('library_seat'), 'absent', 'unregistered asset must stay absent');
      assert.equal(visuals.getFallbackMesh('library_seat')!.visible, true);

      // 6 default kinds minus 1 loaded printer = 5 visible fallback draw calls (<= 6).
      assert.equal(visuals.drawCalls, 5);
    } finally {
      visuals.dispose();
    }
    assert.equal(scene.children.length, 0);
  });

  test('19. night emissive lighting tracks s.environment.night for fallbacks and GLBs with 0 PointLights', async () => {
    const rig = await setupRig({ headless: false });
    try {
      const vis = rig.ctrl.visuals!;
      assert.ok(vis);

      // Daytime (12:00 -> night === 0)
      rig.s.environment.setClock(720);
      rig.loop.runTicks(2);
      rig.loop.runFrame(1 / 60, 0);
      assert.ok(rig.s.environment.night < 0.05, `expected daytime night ~= 0, got ${rig.s.environment.night}`);

      const litKinds: readonly VisualKind[] = ['vending', 'printer', 'atm', 'library_seat', 'monument_plaque'];
      const dayIntensities = new Map<VisualKind, number>();
      for (const k of litKinds) {
        const mat = vis.getFallbackMesh(k)!.material as MeshStandardMaterial;
        assert.ok(mat.emissiveMap !== null, `${k} must provide an emissiveMap for night glow`);
        dayIntensities.set(k, mat.emissiveIntensity);
      }
      const benchMat = vis.getFallbackMesh('bench')!.material as MeshStandardMaterial;
      assert.equal(benchMat.emissiveIntensity, 0, 'bench must stay unlit by day');

      // Nighttime (23:00 -> night === 1)
      rig.s.environment.setClock(1380);
      rig.loop.runTicks(2);
      rig.loop.runFrame(1 / 60, 0);
      assert.ok(rig.s.environment.night > 0.9, `expected nighttime night ~= 1, got ${rig.s.environment.night}`);

      for (const k of litKinds) {
        const mat = vis.getFallbackMesh(k)!.material as MeshStandardMaterial;
        const dayVal = dayIntensities.get(k)!;
        assert.ok(
          mat.emissiveIntensity > dayVal + 0.25,
          `${k} night emissiveIntensity (${mat.emissiveIntensity}) must rise significantly above daytime (${dayVal})`,
        );
      }
      assert.equal(benchMat.emissiveIntensity, 0, 'bench must stay unlit at night');

      // Confirm 0 PointLights anywhere in scene.
      let lights = 0;
      rig.s.scene.traverse((o) => {
        if (o instanceof PointLight) lights++;
      });
      assert.equal(lights, 0, 'night lighting must use 0 PointLights');
      assert.deepEqual(rig.errors, []);
    } finally {
      rig.disposeAll();
    }

    // Also verify loaded GLB emissive material scales up with s.environment.night.
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, 1, 0.12, 5000);
    const env = createEnvironment();
    env.port.setClock(720);
    const rec = makeMockGlb({ emissive: true });
    const glbMat = (rec.gltf.scene.children[0] as Mesh).material as MeshStandardMaterial;
    const assets = makeMockAssets({
      has: (id) => id === VISUAL_ASSET_IDS.vending,
      load: async () => rec.gltf,
    });
    const visuals = new WorldInteractionVisuals({ scene, world, assets, environment: env.port, camera }, false);
    try {
      await visuals.whenSettled();
      visuals.updateNight(0);
      const glbDay = glbMat.emissiveIntensity;
      visuals.updateNight(1);
      const glbNight = glbMat.emissiveIntensity;
      assert.ok(glbNight > glbDay * 3, `GLB emissive should brighten at night (day=${glbDay}, night=${glbNight})`);
    } finally {
      visuals.dispose();
    }
  });

  test('20. dispose() guarantees zero GPU/scene leaks for fallbacks, loaded GLBs, and late-resolving in-flight GLBs', async () => {
    // Part A: Fallbacks + already-loaded GLB resources are all disposed exactly once.
    const sceneA = new Scene();
    const cameraA = new PerspectiveCamera(60, 1, 0.12, 5000);
    const envA = createEnvironment();
    const loadedRec = makeMockGlb({ emissive: true });
    const releasedA: string[] = [];
    const assetsA = makeMockAssets({
      has: (id) => id === VISUAL_ASSET_IDS.vending,
      load: async () => loadedRec.gltf,
      released: releasedA,
    });

    const visualsA = new WorldInteractionVisuals({ scene: sceneA, world, assets: assetsA, environment: envA.port, camera: cameraA }, false);
    await visualsA.whenSettled();
    assert.ok(sceneA.children.length > 0);

    // Spy on every fallback geometry, material, and texture dispose().
    let fbGeoDisposes = 0;
    let fbMatDisposes = 0;
    let fbTexDisposes = 0;
    let expectedFbTex = 0;
    for (const mesh of visualsA.meshes) {
      const g = mesh.geometry;
      const origG = g.dispose.bind(g);
      g.dispose = () => {
        fbGeoDisposes++;
        origG();
      };
      const m = mesh.material as MeshStandardMaterial;
      const origM = m.dispose.bind(m);
      m.dispose = () => {
        fbMatDisposes++;
        origM();
      };
      for (const tex of [m.map, m.emissiveMap]) {
        if (!tex) continue;
        expectedFbTex++;
        const origT = tex.dispose.bind(tex);
        tex.dispose = () => {
          fbTexDisposes++;
          origT();
        };
      }
    }

    visualsA.dispose();
    // Double dispose must be strictly idempotent (no double-dispose counts).
    visualsA.dispose();

    assert.equal(sceneA.children.length, 0, 'scene must have 0 leaked children after dispose()');
    assert.equal(fbGeoDisposes, visualsA.meshes.length, 'every fallback geometry must be disposed exactly once');
    assert.equal(fbMatDisposes, visualsA.meshes.length, 'every fallback material must be disposed exactly once');
    assert.equal(fbTexDisposes, expectedFbTex, 'every fallback CanvasTexture/DataTexture must be disposed exactly once');
    assert.equal(loadedRec.geoDisposeCount(), 1, 'loaded GLB geometry must be disposed exactly once');
    assert.equal(loadedRec.matDisposeCount(), 1, 'loaded GLB material must be disposed exactly once');
    assert.equal(loadedRec.texDisposeCount(), 1, 'loaded GLB texture must be disposed exactly once');
    assert.deepEqual(releasedA, [VISUAL_ASSET_IDS.vending], 'loaded GLB assetId must be released');

    // Part B: In-flight GLB resolving AFTER dispose() must not attach to scene and must dispose immediately.
    const sceneB = new Scene();
    const cameraB = new PerspectiveCamera(60, 1, 0.12, 5000);
    const envB = createEnvironment();
    const releasedB: string[] = [];
    let resolveDeferred!: (g: GLTF) => void;
    const deferredPromise = new Promise<GLTF>((resolve) => {
      resolveDeferred = resolve;
    });
    const assetsB = makeMockAssets({
      has: (id) => id === VISUAL_ASSET_IDS.vending,
      load: () => deferredPromise,
      released: releasedB,
    });

    const visualsB = new WorldInteractionVisuals({ scene: sceneB, world, assets: assetsB, environment: envB.port, camera: cameraB }, false);
    assert.equal(visualsB.getGlbStatus('vending'), 'loading');

    // Dispose BEFORE the async GLB resolves!
    visualsB.dispose();
    assert.equal(sceneB.children.length, 0);

    const lateRec = makeMockGlb({ emissive: true });
    resolveDeferred(lateRec.gltf);
    await visualsB.whenSettled();

    assert.equal(sceneB.children.length, 0, 'late-resolving GLB must never attach to a disposed scene');
    assert.equal(lateRec.geoDisposeCount(), 1, 'late-resolving GLB geometry must be disposed immediately');
    assert.equal(lateRec.matDisposeCount(), 1, 'late-resolving GLB material must be disposed immediately');
    assert.equal(lateRec.texDisposeCount(), 1, 'late-resolving GLB texture must be disposed immediately');
    assert.deepEqual(releasedB, [VISUAL_ASSET_IDS.vending], 'late-resolving GLB assetId must be released');
  });

  test('21. Wave 6 street visuals (snack_stall, bike_rack, bus_bit) respect <= 9 fallback budget, GLB upgrade/fallback, 90m culling & dispose', async () => {
    assert.ok(MAX_FALLBACK_DRAW_CALLS <= 9, `MAX_FALLBACK_DRAW_CALLS must stay <= 9, got ${MAX_FALLBACK_DRAW_CALLS}`);
    assert.equal(VISUAL_ASSET_IDS.snack_stall, 'props.ku_bungeoppang_cart');
    assert.equal(VISUAL_ASSET_IDS.bike_rack, 'props.ku_ddareungi_bike');
    assert.equal(VISUAL_ASSET_IDS.bus_bit, 'props.ku_bus_bit_kiosk');

    const newKinds: readonly VisualKind[] = ['snack_stall', 'bike_rack', 'bus_bit'];
    const streetSpots = TRANSIT_SPOTS.filter((t) => t.kind !== 'photo_booth').map((t) => {
      const off = t.kind === 'bit' ? 0.85 : 0.9;
      const px = t.at[0] - Math.sin(t.yaw) * off;
      const pz = t.at[1] - Math.cos(t.yaw) * off;
      const kind: VisualKind = t.kind === 'bit' ? 'bus_bit' : t.kind === 'bike' ? 'bike_rack' : 'snack_stall';
      return {
        id: t.id,
        kind,
        x: px,
        y: world.ground(px, pz)!.y,
        z: pz,
        yaw: t.yaw,
      };
    });

    // Part A: Pure procedural fallback mode (6 default kinds + 3 new street kinds = 9 <= MAX_FALLBACK_DRAW_CALLS)
    const sceneFb = new Scene();
    const cameraFb = new PerspectiveCamera(60, 1, 0.12, 5000);
    const envFb = createEnvironment();
    const visualsFb = new WorldInteractionVisuals(
      { scene: sceneFb, world, environment: envFb.port, camera: cameraFb },
      false,
      { extraSpots: streetSpots },
    );
    try {
      assert.equal(visualsFb.drawCalls, 9, '6 default + 3 new street kinds must batch into 9 InstancedMesh draw calls');
      assert.ok(visualsFb.drawCalls <= MAX_FALLBACK_DRAW_CALLS);
      assert.equal(visualsFb.pointLightCount, 0);

      let pointLights = 0;
      sceneFb.traverse((o) => {
        if (o instanceof PointLight) pointLights++;
      });
      assert.equal(pointLights, 0, 'street fallback visuals must create 0 PointLights');

      for (const kind of newKinds) {
        const mesh = visualsFb.getFallbackMesh(kind);
        assert.ok(mesh, `${kind} procedural fallback InstancedMesh must exist`);
        assert.equal(mesh.visible, true);
        assert.equal(mesh.castShadow, false, `${kind} castShadow must be false`);
        assert.equal(mesh.receiveShadow, true, `${kind} receiveShadow must be true`);
        const mat = mesh.material as MeshStandardMaterial;
        assert.ok(mat.map !== null, `${kind} must have a procedural texture map`);
        assert.ok(mat.emissiveMap !== null, `${kind} must have a procedural emissiveMap`);
        const posAttr = mesh.geometry.getAttribute('position');
        assert.ok(posAttr.count > 96, `${kind} must be rich multi-part geometry (got ${posAttr.count} vertices)`);
      }
      assert.equal(visualsFb.getFallbackMesh('snack_stall')!.count, 3, 'all 3 snack_stall spots batched');
      assert.equal(visualsFb.getFallbackMesh('bike_rack')!.count, 4, 'all 4 bike_rack spots batched');
      assert.equal(visualsFb.getFallbackMesh('bus_bit')!.count, 4, 'all 4 bus_bit spots batched');
    } finally {
      visualsFb.dispose();
    }
    assert.equal(sceneFb.children.length, 0, 'fallback dispose() must leave 0 scene children');

    // Part B: Mixed GLB upgrade (snack_stall + bus_bit load; bike_rack rejects -> safe fallback) + 90m culling + zero-leak dispose
    const sceneGlb = new Scene();
    const cameraGlb = new PerspectiveCamera(60, 1, 0.12, 5000);
    const envGlb = createEnvironment();
    const released: string[] = [];
    const snackRec = makeMockGlb({ emissive: true });
    const bitRec = makeMockGlb({ emissive: true });

    const assets = makeMockAssets({
      has: (id) =>
        id === VISUAL_ASSET_IDS.snack_stall ||
        id === VISUAL_ASSET_IDS.bike_rack ||
        id === VISUAL_ASSET_IDS.bus_bit,
      load: async (id) => {
        if (id === VISUAL_ASSET_IDS.bike_rack) throw new Error('simulated bike_rack GLB load failure');
        if (id === VISUAL_ASSET_IDS.snack_stall) return snackRec.gltf;
        return bitRec.gltf;
      },
      released,
    });

    const visualsGlb = new WorldInteractionVisuals(
      { scene: sceneGlb, world, assets, environment: envGlb.port, camera: cameraGlb },
      false,
      { extraSpots: streetSpots },
    );
    try {
      await visualsGlb.whenSettled();

      assert.equal(visualsGlb.getGlbStatus('snack_stall'), 'loaded');
      assert.equal(visualsGlb.getFallbackMesh('snack_stall')!.visible, false, 'snack_stall fallback must hide once GLB loads');
      assert.equal(visualsGlb.getGlbGroup('snack_stall')!.children.length, 3);

      assert.equal(visualsGlb.getGlbStatus('bus_bit'), 'loaded');
      assert.equal(visualsGlb.getFallbackMesh('bus_bit')!.visible, false, 'bus_bit fallback must hide once GLB loads');
      assert.equal(visualsGlb.getGlbGroup('bus_bit')!.children.length, 4);

      assert.equal(visualsGlb.getGlbStatus('bike_rack'), 'failed');
      assert.equal(visualsGlb.getFallbackMesh('bike_rack')!.visible, true, 'bike_rack must stay on safe procedural fallback on error');
      assert.equal(visualsGlb.getGlbGroup('bike_rack'), null);

      // 9 total kinds minus 2 loaded GLB kinds = 7 visible fallback draw calls (<= 9).
      assert.equal(visualsGlb.drawCalls, 7);

      // Verify 90m XZ distance culling on loaded bus_bit GLB spots.
      const bitGroup = visualsGlb.getGlbGroup('bus_bit')!;
      const nearBit = bitGroup.children[0]!;
      const farBit = bitGroup.children[1]!;
      assert.ok(
        Math.hypot(nearBit.position.x - farBit.position.x, nearBit.position.z - farBit.position.z) > GLB_CULL_DISTANCE * 2,
        'BIT bus stops must be well separated for 90m culling contrast',
      );
      cameraGlb.position.set(nearBit.position.x, nearBit.position.y + 1.6, nearBit.position.z);
      visualsGlb.updateCulling();
      assert.equal(nearBit.visible, true, 'bus_bit GLB at 0m must be visible');
      assert.equal(farBit.visible, false, 'bus_bit GLB > 90m away must be culled');

      cameraGlb.position.set(nearBit.position.x + 89.5, nearBit.position.y + 1.6, nearBit.position.z);
      visualsGlb.updateCulling();
      assert.equal(nearBit.visible, true, 'bus_bit GLB at 89.5m must remain visible');

      cameraGlb.position.set(nearBit.position.x + 90.5, nearBit.position.y + 1.6, nearBit.position.z);
      visualsGlb.updateCulling();
      assert.equal(nearBit.visible, false, 'bus_bit GLB at 90.5m must be culled');
    } finally {
      visualsGlb.dispose();
    }

    assert.equal(sceneGlb.children.length, 0, 'GLB dispose() must clear scene');
    assert.equal(snackRec.geoDisposeCount(), 1);
    assert.equal(snackRec.matDisposeCount(), 1);
    assert.equal(snackRec.texDisposeCount(), 1);
    assert.equal(bitRec.geoDisposeCount(), 1);
    assert.equal(bitRec.matDisposeCount(), 1);
    assert.equal(bitRec.texDisposeCount(), 1);
    assert.deepEqual(released.sort(), [VISUAL_ASSET_IDS.snack_stall, VISUAL_ASSET_IDS.bus_bit].sort());
  });

  test('22. Wave 6 street visuals (snack_stall, bike_rack, bus_bit) brighten night emissive for both fallbacks and GLBs with 0 PointLights', async () => {
    const newKinds: readonly VisualKind[] = ['snack_stall', 'bike_rack', 'bus_bit'];

    // Part A: Procedural fallbacks
    const sceneFb = new Scene();
    const cameraFb = new PerspectiveCamera(60, 1, 0.12, 5000);
    const envFb = createEnvironment();
    envFb.port.setClock(720); // 12:00 noon -> night ~= 0
    const visualsFb = new WorldInteractionVisuals(
      { scene: sceneFb, world, environment: envFb.port, camera: cameraFb },
      false,
      { includeExistingTransitProps: true },
    );
    try {
      visualsFb.updateNight(0);
      const dayMap = new Map<VisualKind, number>();
      for (const kind of newKinds) {
        const mat = visualsFb.getFallbackMesh(kind)!.material as MeshStandardMaterial;
        assert.ok(mat.emissiveMap !== null, `${kind} must carry an emissiveMap`);
        dayMap.set(kind, mat.emissiveIntensity);
      }

      visualsFb.updateNight(1);
      for (const kind of newKinds) {
        const mat = visualsFb.getFallbackMesh(kind)!.material as MeshStandardMaterial;
        const dayVal = dayMap.get(kind)!;
        assert.ok(
          mat.emissiveIntensity > dayVal + 0.8,
          `${kind} night emissive (${mat.emissiveIntensity}) must brighten significantly over day (${dayVal})`,
        );
      }

      let lights = 0;
      sceneFb.traverse((o) => {
        if (o instanceof PointLight) lights++;
      });
      assert.equal(lights, 0, 'night emissive must use 0 PointLights');
    } finally {
      visualsFb.dispose();
    }

    // Part B: Loaded GLB emissive scaling on all 3 new kinds
    const sceneGlb = new Scene();
    const cameraGlb = new PerspectiveCamera(60, 1, 0.12, 5000);
    const envGlb = createEnvironment();
    envGlb.port.setClock(720);
    const glbMats = new Map<VisualKind, MeshStandardMaterial>();
    const assets = makeMockAssets({
      has: (id) =>
        id === VISUAL_ASSET_IDS.snack_stall ||
        id === VISUAL_ASSET_IDS.bike_rack ||
        id === VISUAL_ASSET_IDS.bus_bit,
      load: async (id) => {
        const rec = makeMockGlb({ emissive: true });
        const kind = (Object.entries(VISUAL_ASSET_IDS).find(([, v]) => v === id)?.[0] ?? 'snack_stall') as VisualKind;
        glbMats.set(kind, (rec.gltf.scene.children[0] as Mesh).material as MeshStandardMaterial);
        return rec.gltf;
      },
    });
    const visualsGlb = new WorldInteractionVisuals(
      { scene: sceneGlb, world, assets, environment: envGlb.port, camera: cameraGlb },
      false,
      { includeExistingTransitProps: true },
    );
    try {
      await visualsGlb.whenSettled();
      visualsGlb.updateNight(0);
      const glbDay = new Map<VisualKind, number>();
      for (const kind of newKinds) glbDay.set(kind, glbMats.get(kind)!.emissiveIntensity);

      visualsGlb.updateNight(1);
      for (const kind of newKinds) {
        const nightVal = glbMats.get(kind)!.emissiveIntensity;
        const dayVal = glbDay.get(kind)!;
        assert.ok(
          nightVal > dayVal * 3,
          `${kind} GLB night emissive (${nightVal}) must scale > 3x above daytime (${dayVal})`,
        );
      }
    } finally {
      visualsGlb.dispose();
    }
  });

  test('23. real world.json grounding: snack_stall, bike_rack, bus_bit fallbacks and GLBs sit flush on valid terrain outside buildings', async () => {
    const newKinds: readonly VisualKind[] = ['snack_stall', 'bike_rack', 'bus_bit'];
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, 1, 0.12, 5000);
    const env = createEnvironment();
    const assets = makeMockAssets({
      has: (id) =>
        id === VISUAL_ASSET_IDS.snack_stall ||
        id === VISUAL_ASSET_IDS.bike_rack ||
        id === VISUAL_ASSET_IDS.bus_bit,
      load: async () => makeMockGlb({ emissive: true }).gltf,
    });

    const visuals = new WorldInteractionVisuals(
      { scene, world, assets, environment: env.port, camera },
      false,
      { includeExistingTransitProps: true },
    );
    try {
      await visuals.whenSettled();

      const mat4 = new Matrix4();
      const pos = new Vector3();

      for (const kind of newKinds) {
        // 1. Procedural geometry local Box3.min.y must be flush at y = 0.
        const fbMesh = visuals.getFallbackMesh(kind)!;
        fbMesh.geometry.computeBoundingBox();
        const localBox = fbMesh.geometry.boundingBox!;
        assert.ok(
          Math.abs(localBox.min.y) <= 0.005,
          `${kind} procedural geometry min.y must be grounded at 0 (got ${localBox.min.y.toFixed(4)})`,
        );
        assert.ok(localBox.max.y > 1.2, `${kind} procedural height must be realistic (got ${localBox.max.y.toFixed(2)}m)`);

        // 2. Every InstancedMesh instance rests on valid world.json ground, outside buildings.
        assert.ok(fbMesh.count >= 3, `${kind} must place all real catalog transit spots (got ${fbMesh.count})`);
        for (let i = 0; i < fbMesh.count; i++) {
          fbMesh.getMatrixAt(i, mat4);
          pos.setFromMatrixPosition(mat4);
          const g = world.ground(pos.x, pos.z);
          assert.ok(g !== null && Number.isFinite(g.y), `${kind}[${i}] (${pos.x.toFixed(1)}, ${pos.z.toFixed(1)}) must have valid world.json ground`);
          assert.ok(
            Math.abs(pos.y - g.y) <= 0.01,
            `${kind}[${i}] instance Y (${pos.y.toFixed(3)}) must match world.json ground Y (${g.y.toFixed(3)})`,
          );
          assert.equal(
            world.buildingAt(pos.x, pos.z),
            null,
            `${kind}[${i}] (${pos.x.toFixed(1)}, ${pos.z.toFixed(1)}) must not overlap any building`,
          );
        }

        // 3. Every loaded GLB instance (with centered mock geometry) is auto-lifted so world Box3.min.y === ground.y.
        const glbGroup = visuals.getGlbGroup(kind)!;
        assert.equal(glbGroup.children.length, fbMesh.count);
        for (const holder of glbGroup.children) {
          holder.updateMatrixWorld(true);
          const worldBox = new Box3().setFromObject(holder);
          const g = world.ground(holder.position.x, holder.position.z)!;
          assert.ok(
            Math.abs(worldBox.min.y - g.y) <= 0.01,
            `${kind} GLB ${holder.name} worldBox.min.y (${worldBox.min.y.toFixed(3)}) must sit flush on world.json ground (${g.y.toFixed(3)})`,
          );
        }
      }
    } finally {
      visuals.dispose();
    }
    assert.equal(scene.children.length, 0);
  });
});
