import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InstancedMesh, NormalBlending, PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../../src/app/entities.ts';
import { createRandom } from '../../../src/app/random.ts';
import { EntityKind, makeEntityId } from '../../../src/contracts/entity.ts';
import type { EntityId } from '../../../src/contracts/entity.ts';
import type { EnvironmentPort, Weather } from '../../../src/contracts/environment.ts';
import { FIXED_DT } from '../../../src/contracts/loop.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import type { PlaceDefinition, PlaceRegistry } from '../../../src/contracts/place.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../../src/contracts/sim.ts';
import type { SimPort } from '../../../src/contracts/sim.ts';
import type { BuildingId, BuildingInfo, GroundHit, PointInfo, Surface, WorldQuery } from '../../../src/contracts/world.ts';
import { LANDMARKS } from '../../../src/world/landmarks.ts';
import { SURFACE_PARAMS } from '../../../src/world/surface.ts';
import {
  CAMERA_RADIUS,
  MAX_DRAW_CALLS,
  MAX_LEAVES,
  MAX_SNOWFLAKES,
  RAIN_EFFECT_THRESHOLD,
  RIPPLE_RADIUS,
  createAnamAtmosphere,
  dawnFogFactor,
} from '../../../src/places/anam_atmosphere/index.ts';
import { createModule } from '../../../src/places/anam_atmosphere/module.ts';

interface MutableEnv extends EnvironmentPort {
  clockMinutes: number;
  night: number;
  weather: Weather;
  rain: number;
  wetness: number;
  snow?: number;
}

interface HarnessOptions {
  readonly camX?: number;
  readonly camY?: number;
  readonly camZ?: number;
  readonly trees?: readonly { x: number; z: number; name?: string }[];
  readonly buildings?: readonly { id?: string; x: number; z: number; w: number; d: number; h: number }[];
  readonly indoorRects?: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[];
  readonly places?: readonly PlaceDefinition[];
  readonly defaultSurface?: Surface;
  readonly simCapacity?: number;
}

function createHarness(opts: HarnessOptions = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  camera.position.set(opts.camX ?? 0, opts.camY ?? 2.2, opts.camZ ?? 0);
  camera.lookAt((opts.camX ?? 0), (opts.camY ?? 2.2) - 0.1, (opts.camZ ?? 0) - 10);
  camera.updateMatrixWorld();

  const entities = createEntityStore();
  const random = createRandom(20261111);

  const env: MutableEnv = {
    clockMinutes: 15 * 60,
    sunDirection: { x: 0.3, y: 0.7, z: 0.4 },
    night: 0,
    weather: 'clear',
    rain: 0,
    wetness: 0,
    timeScale: 1,
    setClock(m: number) {
      env.clockMinutes = ((m % 1440) + 1440) % 1440;
    },
    setWeather(w: Weather) {
      env.weather = w;
      env.rain = w === 'rain' ? 1 : 0;
      env.wetness = env.rain;
    },
  };

  const buildings: BuildingInfo[] = (opts.buildings ?? []).map((b, i) => ({
    id: (b.id ?? `bldg_${i}`) as BuildingId,
    name: null,
    kind: 'university',
    source: 'osm',
    heightSource: 'height',
    baseY: 0,
    topGroundY: 0,
    roofY: b.h,
    levels: 3,
    area: b.w * b.d,
    ring: [
      [b.x - b.w / 2, b.z - b.d / 2],
      [b.x + b.w / 2, b.z - b.d / 2],
      [b.x + b.w / 2, b.z + b.d / 2],
      [b.x - b.w / 2, b.z + b.d / 2],
    ],
    holes: [],
    chunk: '0_0',
    owner: 'city',
    poiIds: [],
  }));

  const indoorRects = opts.indoorRects ?? [];
  const inIndoorRect = (x: number, z: number): boolean =>
    indoorRects.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);

  const points: PointInfo[] = (opts.trees ?? []).map((t) => ({
    kind: 'tree',
    name: t.name ?? '은행나무',
    ref: null,
    position: { x: t.x, y: 0, z: t.z },
  }));

  const buildingAt = (x: number, z: number): BuildingInfo | null => {
    for (const b of buildings) {
      const [[x0, z0], [x1], , [, z1]] = b.ring as [[number, number], [number, number], [number, number], [number, number]];
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return b;
    }
    return null;
  };

  const world: WorldQuery = {
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 },
    terrain: { x0: -1200, z0: -1200, step: 40, nx: 61, nz: 61, h: new Float32Array(61 * 61) },
    buildings,
    roads: [],
    pois: [],
    areas: [],
    points,
    holes: [],
    attribution: [],
    terrainHeight: () => 0,
    ground(x: number, z: number): GroundHit {
      const surface: Surface = inIndoorRect(x, z) ? 'indoor' : (opts.defaultSurface ?? 'sidewalk');
      return { y: 0, normal: { x: 0, y: 1, z: 0 }, surface, placeId: null };
    },
    surfaceParams: (sf) => SURFACE_PARAMS[sf],
    nearestRoad: () => null,
    route: () => null,
    building: (id) => buildings.find((b) => b.id === id) ?? null,
    buildingAt,
    buildingsIn: (_x, _z, _r, out) => { out.length = 0; return 0; },
    findByName: () => [],
    registerFloor: () => () => {},
  };

  const placeList: PlaceDefinition[] = [...(opts.places ?? [])];
  const places: PlaceRegistry = {
    register(p) { placeList.push(p); },
    get(id) { return placeList.find((p) => p.id === id) ?? null; },
    all: () => placeList,
    nearestAnchor: () => null,
  };

  const cap = opts.simCapacity ?? 16;
  const simBuf = new ArrayBuffer(cap * AGENT_WORDS * 4);
  const currF32 = new Float32Array(simBuf);
  const currU32 = new Uint32Array(simBuf);
  const sim: SimPort = {
    capacity: cap,
    prevF32: new Float32Array(cap * AGENT_WORDS),
    currF32,
    currU32,
    setDensity() {},
    setWarning() {},
    startle() {},
    takeover() {},
    release() {},
    disguise() {},
    pursuit: { state: 'none', pursuers: 0, escape: 0 },
    stateHash: () => 0,
  };

  const s = {
    world,
    entities,
    environment: env,
    places,
    sim,
    scene,
    camera,
    quality: { current: { tier: 'high' } },
    random: (name: string) => random.stream(name),
  } as unknown as Services;

  const playerId = entities.spawn(EntityKind.Player, {
    archetype: 'player',
    authority: 'physics',
    position: { x: camera.position.x, y: 0, z: camera.position.z },
  });

  const setSimAgent = (
    slot: number,
    id: EntityId,
    x: number,
    y: number,
    z: number,
    vx = 0,
    vz = 0,
    flags = AgentFlag.Active,
  ): void => {
    const o = slot * AGENT_WORDS;
    currF32[o + AgentWord.x] = x;
    currF32[o + AgentWord.y] = y;
    currF32[o + AgentWord.z] = z;
    currF32[o + AgentWord.yaw] = 0;
    currF32[o + AgentWord.vx] = vx;
    currF32[o + AgentWord.vz] = vz;
    currU32[o + AgentWord.id] = id;
    currU32[o + AgentWord.flags] = flags;
  };

  return { s, env, entities, scene, camera, playerId, sim, setSimAgent };
}

test('draw call budget strictly <= 6 even with every atmospheric subsystem active simultaneously', async () => {
  const h = createHarness({
    camX: LANDMARKS.centralPlaza.x,
    camZ: LANDMARKS.centralPlaza.z,
    defaultSurface: 'grass',
    trees: [{ x: LANDMARKS.centralPlaza.x + 4, z: LANDMARKS.centralPlaza.z + 4 }],
  });
  h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: LANDMARKS.centralPlaza.x + 6, y: 0, z: LANDMARKS.centralPlaza.z - 5 },
  });

  const mod = createAnamAtmosphere(h.s);
  await mod.init();
  const sys = mod.system!;

  // Force all 5 subsystems active at once: dawn time + rain + explicit snow + leaves + umbrellas + ripples.
  h.env.clockMinutes = 6 * 60 + 15;
  h.env.rain = 0.8;
  h.env.wetness = 0.8;
  sys.setSnow(0.9);

  for (let i = 0; i < 60; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i });

  const stats = sys.stats();
  assert.equal(sys.totalDrawCalls(), MAX_DRAW_CALLS, 'total InstancedMesh count should equal 6');
  assert.ok(stats.activeDrawCalls <= MAX_DRAW_CALLS, `active draw calls ${stats.activeDrawCalls} > ${MAX_DRAW_CALLS}`);
  assert.ok(stats.leaves > 0 && stats.leaves <= MAX_LEAVES, `leaves ${stats.leaves}`);
  assert.ok(stats.ripples > 0, 'rain ripples active');
  assert.ok(stats.umbrellas > 0, 'umbrellas active');
  assert.ok(stats.fogCards > 0, 'dawn fog active');
  assert.ok(stats.snowflakes > 0 && stats.snowflakes <= MAX_SNOWFLAKES, `snowflakes ${stats.snowflakes}`);

  // Ginkgo & maple share a single material; dawn fog is alpha-blended 1 draw call.
  assert.equal(sys.leaves.ginkgoMesh.material, sys.leaves.mapleMesh.material);
  assert.equal(sys.dawnFog.visibleDrawCalls, 1);
  assert.equal(sys.dawnFog.material.transparent, true);
  assert.equal(sys.dawnFog.material.depthWrite, false);
  assert.equal(sys.dawnFog.material.blending, NormalBlending);

  mod.dispose();
});

test('autumn leaves respect 320 cap, 50m camera radius, and swirl upward in vehicle and runner vortices', async () => {
  const h = createHarness({
    camX: 0,
    camZ: 0,
    trees: Array.from({ length: 8 }, (_, i) => ({ x: -12 + i * 3, z: -4 })),
  });
  const mod = createAnamAtmosphere(h.s);
  await mod.init();
  const sys = mod.system!;

  // Seed resting leaves along the lane (x = 0, z = -8..8).
  sys.leaves.reset();
  for (let i = 0; i < 60; i++) {
    const z = -10 + (i / 60) * 20;
    const x = (i % 2 === 0 ? 1 : -1) * (0.8 + (i % 5) * 0.45);
    sys.leaves.px[i] = x;
    sys.leaves.py[i] = 0.02;
    sys.leaves.pz[i] = z;
    sys.leaves.groundY[i] = 0;
    sys.leaves.life[i] = 30;
    sys.leaves.age[i] = 0;
    sys.leaves.scale[i] = 0.1;
    sys.leaves.seed[i] = (i % 10) / 10;
    sys.leaves.kind[i] = i % 2;
    sys.leaves.state[i] = 2; // STATE_RESTING
  }

  // Stationary car causes zero vortex lift.
  const parkedCar = h.entities.spawn(EntityKind.Vehicle, {
    archetype: 'sedan',
    authority: 'physics',
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
  });
  mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: 1 });
  assert.equal(sys.leaves.vortexEvents, 0, 'stationary car must not lift leaves');

  // Fast passing vehicle at 18 m/s lifts and swirls resting leaves upward.
  h.entities.mutate(parkedCar, 'physics', (e) => {
    e.position.z = 10;
    e.velocity.z = -18;
  });
  let maxLeafHeight = 0;
  let leftSwirl = 0;
  let rightSwirl = 0;
  for (let i = 0; i < 60; i++) {
    h.entities.mutate(parkedCar, 'physics', (e) => {
      e.position.z -= 18 * FIXED_DT;
    });
    mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i + 2 });
    for (let j = 0; j < 60; j++) {
      if (sys.leaves.state[j] !== 0) {
        maxLeafHeight = Math.max(maxLeafHeight, sys.leaves.py[j]!);
        if (sys.leaves.state[j] === 3) {
          if (sys.leaves.px[j]! < 0) leftSwirl++;
          else if (sys.leaves.px[j]! > 0) rightSwirl++;
        }
      }
    }
  }
  assert.ok(sys.leaves.vortexEvents > 15, `expected vehicle vortex hits > 15, got ${sys.leaves.vortexEvents}`);
  assert.ok(maxLeafHeight > 0.75, `expected leaves lifted above 0.75m, got ${maxLeafHeight.toFixed(2)}m`);
  assert.ok(leftSwirl > 5 && rightSwirl > 5, `expected leaves swirling on both sides (L=${leftSwirl}, R=${rightSwirl})`);
  assert.ok(sys.leaves.activeCount <= MAX_LEAVES, 'leaf pool strictly <= 320');

  // Now test running player vortex (no vehicle).
  h.entities.despawn(parkedCar);
  sys.leaves.reset();
  for (let i = 0; i < 30; i++) {
    sys.leaves.px[i] = (i % 2 === 0 ? 1 : -1) * 0.9;
    sys.leaves.py[i] = 0.02;
    sys.leaves.pz[i] = -3 + i * 0.2;
    sys.leaves.groundY[i] = 0;
    sys.leaves.life[i] = 30;
    sys.leaves.age[i] = 0;
    sys.leaves.scale[i] = 0.1;
    sys.leaves.seed[i] = 0.4;
    sys.leaves.kind[i] = 0;
    sys.leaves.state[i] = 2; // STATE_RESTING
  }
  h.entities.mutate(h.playerId, 'physics', (e) => {
    e.position.x = 0;
    e.position.z = 4;
    e.velocity.z = -6.5; // sprinting
  });
  let runnerMaxY = 0;
  for (let i = 0; i < 45; i++) {
    h.entities.mutate(h.playerId, 'physics', (e) => {
      e.position.z -= 6.5 * FIXED_DT;
    });
    mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i + 100 });
    for (let j = 0; j < 30; j++) {
      if (sys.leaves.state[j] !== 0) runnerMaxY = Math.max(runnerMaxY, sys.leaves.py[j]!);
    }
  }
  assert.ok(sys.leaves.vortexEvents > 5, `expected runner vortex hits > 5, got ${sys.leaves.vortexEvents}`);
  assert.ok(runnerMaxY > 0.35, `expected runner to lift leaves > 0.35m, got ${runnerMaxY.toFixed(2)}m`);

  // Move camera 120m away: all old leaves outside 50m radius must be culled immediately.
  h.camera.position.set(500, 2.2, 500);
  h.camera.updateMatrixWorld();
  mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: 200 });
  assert.equal(sys.leaves.activeCount, 0, 'leaves outside 50m camera radius must be culled');

  mod.dispose();
});

test('rain ripples pool within 35m and umbrellas strictly exclude indoor peds, vehicle occupants, downed and far peds', async () => {
  const indoorPlace: PlaceDefinition = {
    id: 'test_hall',
    label: 'Test Hall',
    buildingIds: [],
    center: { x: 20, y: 0, z: 0 },
    preloadRadius: 50,
    activeRadius: 40,
    anchors: [],
    floors: [
      {
        id: 'lobby',
        y: 0,
        surface: 'stone',
        ceilingY: 4.5,
        ring: [[16, -4], [24, -4], [24, 4], [16, 4]],
      },
    ],
    load: async () => {},
    unload: () => {},
  };

  const h = createHarness({
    camX: 0,
    camZ: 0,
    buildings: [{ id: 'city_shop', x: -18, z: 0, w: 8, d: 8, h: 12 }],
    indoorRects: [{ minX: -4, maxX: 4, minZ: -20, maxZ: -12 }],
    places: [indoorPlace],
  });

  // Outdoor peds (should receive umbrellas)
  const outdoorEntityPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 5, y: 0, z: 5 },
  });
  const outdoorSimPed = makeEntityId(EntityKind.Ped, 1, 10);
  h.setSimAgent(0, outdoorSimPed, -6, 0, 8, 1.2, 0, AgentFlag.Active);

  // Indoor peds (ALL must be excluded)
  const indoorSurfacePed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 0, y: 0, z: -16 }, // inside indoorRects -> surface === 'indoor'
  });
  const indoorBuildingPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: -18, y: 0, z: 0 }, // inside city_shop building below roofY
  });
  const indoorPlaceFloorPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 20, y: 0, z: 0 }, // under PlaceDefinition floor ceilingY = 4.5
  });
  const indoorTaggedPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 8, y: 0, z: 8 },
    tags: new Set(['indoor']),
  });

  // Vehicle occupants (ALL must be excluded)
  const carId = h.entities.spawn(EntityKind.Vehicle, {
    archetype: 'sedan',
    authority: 'physics',
    position: { x: 10, y: 0, z: -5 },
  });
  const driverPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 10, y: 0, z: -5 },
    vehicle: carId,
  });
  const riderTaggedPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 11, y: 0, z: -5 },
    tags: new Set(['rider']),
  });

  // Outdoor rooftop ped (y >= bldg.roofY) is outdoors and SHOULD receive an umbrella.
  const rooftopPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: -18, y: 12, z: 0 }, // on top of city_shop (h = 12)
  });

  // Downed & out-of-range (> 50m) peds (must be excluded)
  const downedPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 4, y: 0, z: 4 },
    downedS: 5,
  });
  const farPed = h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: 65, y: 0, z: 0 }, // > 50m camera radius
  });

  const mod = createAnamAtmosphere(h.s);
  await mod.init();
  const sys = mod.system!;

  // Below threshold (rain = 0.15): zero ripples and zero umbrellas.
  h.env.rain = RAIN_EFFECT_THRESHOLD;
  for (let i = 0; i < 20; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i });
  assert.equal(sys.ripples.activeCount, 0, 'no ripples at rain === 0.15');
  assert.equal(sys.umbrellas.activeCount, 0, 'no umbrellas at rain === 0.15');

  // Above threshold (rain = 0.7): ripples spawn within 35m and ONLY outdoor walking peds get umbrellas.
  h.env.rain = 0.7;
  h.env.wetness = 0.7;
  for (let i = 0; i < 45; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i + 20 });

  assert.ok(sys.ripples.activeCount > 0, 'ripples must spawn when rain > 0.15');
  for (let i = 0; i < sys.ripples.active.length; i++) {
    if (sys.ripples.active[i] === 0) continue;
    const dist = Math.hypot(sys.ripples.px[i]!, sys.ripples.pz[i]!);
    assert.ok(dist <= RIPPLE_RADIUS + 0.01, `ripple at ${dist.toFixed(1)}m exceeds 35m radius`);
  }

  const covered = new Set(sys.umbrellas.coveredIds);
  assert.ok(covered.has(outdoorEntityPed), 'outdoor entity ped must have umbrella');
  assert.ok(covered.has(outdoorSimPed), 'outdoor sim ped must have umbrella');
  assert.ok(covered.has(rooftopPed), 'ped standing on open rooftop must have umbrella');
  assert.equal(covered.has(indoorSurfacePed), false, 'indoor surface ped must NOT have umbrella');
  assert.equal(covered.has(indoorBuildingPed), false, 'ped inside building footprint must NOT have umbrella');
  assert.equal(covered.has(indoorPlaceFloorPed), false, 'ped under indoor place floor must NOT have umbrella');
  assert.equal(covered.has(indoorTaggedPed), false, 'indoor-tagged ped must NOT have umbrella');
  assert.equal(covered.has(driverPed), false, 'vehicle occupant (e.vehicle !== null) must NOT have umbrella');
  assert.equal(covered.has(riderTaggedPed), false, 'rider-tagged ped must NOT have umbrella');
  assert.equal(covered.has(downedPed), false, 'downed ped must NOT have umbrella');
  assert.equal(covered.has(farPed), false, 'ped beyond 50m camera radius must NOT have umbrella');
  assert.equal(sys.umbrellas.activeCount, 3, 'exactly 3 eligible outdoor pedestrians should be covered');

  mod.dispose();
});

test('dawn fog activates only during 05:00-07:30 on campus lawns & hospital hill, and weather transitions stay clean', async () => {
  const h = createHarness({
    camX: LANDMARKS.hospitalRespawn.x,
    camZ: LANDMARKS.hospitalRespawn.z,
  });
  h.entities.spawn(EntityKind.Ped, {
    archetype: 'student',
    authority: 'script',
    position: { x: LANDMARKS.hospitalRespawn.x + 5, y: 0, z: LANDMARKS.hospitalRespawn.z + 5 },
  });

  const mod = createAnamAtmosphere(h.s);
  await mod.init();
  const sys = mod.system!;

  // Verify dawnFogFactor window boundaries.
  assert.equal(dawnFogFactor(4 * 60 + 59), 0);
  assert.ok(dawnFogFactor(6 * 60) > 0.95);
  assert.equal(dawnFogFactor(7 * 60 + 31), 0);

  // 1. Afternoon clear (14:00): no fog, no rain, no snow.
  h.env.clockMinutes = 14 * 60;
  h.env.weather = 'clear';
  h.env.rain = 0;
  h.env.night = 0;
  for (let i = 0; i < 20; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i });
  assert.equal(sys.dawnFog.activeCount, 0);
  assert.equal(sys.dawnFog.mesh.visible, false);
  assert.equal(sys.snow.activeCount, 0);
  assert.equal(sys.ripples.activeCount, 0);
  assert.equal(sys.umbrellas.activeCount, 0);

  // 2. Dawn 06:00 on Anam Hospital hill: low ground fog active in 1 draw call.
  h.env.clockMinutes = 6 * 60;
  h.env.night = 0.25;
  for (let i = 0; i < 10; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i + 30 });
  assert.ok(sys.dawnFog.activeCount > 0, 'dawn fog cards must appear on hospital hill at 06:00');
  assert.equal(sys.dawnFog.visibleDrawCalls, 1);

  // 3. Cold cloudy late night (23:30): dawn fog turns off, snowflakes appear (<= 260) within 50m.
  h.env.clockMinutes = 23 * 60 + 30;
  h.env.weather = 'cloudy';
  h.env.night = 1;
  h.env.rain = 0;
  for (let i = 0; i < 60; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i + 50 });
  assert.equal(sys.dawnFog.activeCount, 0, 'dawn fog off at 23:30');
  assert.ok(sys.snow.activeCount > 20 && sys.snow.activeCount <= MAX_SNOWFLAKES, `snow count ${sys.snow.activeCount}`);
  for (let i = 0; i < MAX_SNOWFLAKES; i++) {
    if (sys.snow.active[i] === 0) continue;
    const d = Math.hypot(sys.snow.px[i]! - h.camera.position.x, sys.snow.pz[i]! - h.camera.position.z);
    assert.ok(d <= CAMERA_RADIUS + 0.1, `snowflake at ${d.toFixed(1)}m exceeds 50m radius`);
  }

  // 4. Transition from snow -> rain: snow fades out completely (no clash with rain shader), ripples & umbrellas turn on.
  h.env.weather = 'rain';
  h.env.rain = 0.75;
  h.env.wetness = 0.75;
  for (let i = 0; i < 90; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i + 120 });
  assert.equal(sys.snow.activeCount, 0, 'ambient snow must fade to 0 during active rain');
  assert.equal(sys.snow.mesh.visible, false);
  assert.ok(sys.ripples.activeCount > 0, 'rain ripples active after transition');
  assert.ok(sys.umbrellas.activeCount > 0, 'umbrellas active after transition');

  // 5. Transition from rain -> clear: ripples & umbrellas fade to 0 cleanly.
  h.env.weather = 'clear';
  h.env.rain = 0;
  for (let i = 0; i < 90; i++) mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: i + 220 });
  assert.equal(sys.ripples.activeCount, 0, 'ripples must clear after rain ends');
  assert.equal(sys.ripples.mesh.visible, false);
  assert.equal(sys.umbrellas.activeCount, 0, 'umbrellas must close after rain ends');
  assert.equal(sys.umbrellas.mesh.visible, false);

  mod.dispose();
});

test('dispose() frees every geometry, material, InstancedMesh, detaches from scene, and is idempotent', async () => {
  const h = createHarness({ camX: 0, camZ: 0 });
  const mod = createModule(h.s);
  assert.equal(mod.name, 'anam_atmosphere');
  await mod.init();

  const root = h.scene.getObjectByName('anam_atmosphere');
  assert.ok(root, 'anam_atmosphere root group must be attached to scene');

  const meshes: InstancedMesh[] = [];
  const disposedGeos = new Set<object>();
  const disposedMats = new Set<object>();
  const disposedMeshes = new Set<object>();

  root.traverse((o) => {
    if (o instanceof InstancedMesh) {
      meshes.push(o);
      const geo = o.geometry;
      const origGeoDispose = geo.dispose.bind(geo);
      geo.dispose = () => { disposedGeos.add(geo); origGeoDispose(); };

      const mat = o.material as { dispose(): void };
      const origMatDispose = mat.dispose.bind(mat);
      mat.dispose = () => { disposedMats.add(mat); origMatDispose(); };

      const origMeshDispose = o.dispose.bind(o);
      o.dispose = () => { disposedMeshes.add(o); origMeshDispose(); };
    }
  });

  assert.equal(meshes.length, MAX_DRAW_CALLS);
  mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: 1 });

  mod.dispose();

  assert.equal(h.scene.getObjectByName('anam_atmosphere'), undefined, 'root must be detached from scene');
  assert.equal(root.children.length, 0, 'all children must be detached from root');
  assert.equal(disposedMeshes.size, MAX_DRAW_CALLS, 'all 6 InstancedMeshes must be disposed');
  assert.equal(disposedGeos.size, MAX_DRAW_CALLS, 'all 6 geometries must be disposed');
  // 5 unique materials (leaves share 1 material across ginkgo + maple, plus ripples, umbrellas, fog, snow).
  assert.equal(disposedMats.size, 5, 'all 5 shared materials must be disposed');

  // Calling dispose() again and ticking after dispose must be completely safe no-ops.
  mod.dispose();
  mod.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: 2 });
  assert.equal(h.scene.children.length, 0);
});
