import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  AdditiveBlending,
  Box3,
  InstancedMesh,
  Light,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector3,
} from 'three/webgpu';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId, EntityState, EntityStore } from '../../src/contracts/entity.ts';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { HudState } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { Vec3 } from '../../src/contracts/math.ts';
import type { GroundHit, WorldQuery } from '../../src/contracts/world.ts';
import {
  CHEVRON_LIFT_M,
  CHEVRON_MAX_DIST_M,
  CHEVRON_MIN_DIST_M,
  IVORY_GOLD_HEX,
  KU_CRIMSON_HEX,
  MAX_DRAW_CALLS,
  MAX_OBJECTIVE_BEACONS,
  MAX_ROUTE_CHEVRONS,
  MODULE_NAME,
  PROXIMITY_FADE_END_M,
  PROXIMITY_FADE_START_M,
  RING_LIFT_M,
  SHAFT_HEIGHT_M,
  computeProximityFade,
  createMissionBeacons,
  sampleRouteChevrons,
} from '../../src/places/mission_beacons/index.ts';
import { createModule } from '../../src/places/mission_beacons/module.ts';

const ROOT_URL = new URL('../../', import.meta.url);

interface GroundFn {
  (x: number, z: number): GroundHit | null;
}

interface HarnessOptions {
  readonly ground?: GroundFn;
  readonly terrainHeight?: (x: number, z: number) => number;
  readonly playerPos?: Vec3;
  readonly night?: number;
}

function createHarness(opts: HarnessOptions = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  const hud: HudState = emptyHud();
  hud.screen = 'playing';

  const playerId = makeEntityId(EntityKind.Player, 1, 1);
  const playerPos: Vec3 = opts.playerPos
    ? { ...opts.playerPos }
    : { x: 0, y: 10, z: 0 };

  const playerEntity: EntityState = {
    id: playerId,
    kind: EntityKind.Player,
    authority: 'physics',
    position: playerPos,
    yaw: 0,
    pitch: 0,
    roll: 0,
    velocity: { x: 0, y: 0, z: 0 },
    health: 100,
    maxHealth: 100,
    archetype: 'player',
    downedS: 0,
    vehicle: null,
    tags: new Set(),
  };

  camera.position.set(playerPos.x, playerPos.y + 4, playerPos.z + 8);

  const entities = {
    playerId,
    get(id: EntityId): Readonly<EntityState> | null {
      return id === playerId ? playerEntity : null;
    },
  } as unknown as EntityStore;

  const terrainHeight = opts.terrainHeight ?? ((x: number, z: number) => 10 + 0.05 * x - 0.03 * z);
  const ground: GroundFn = opts.ground ?? ((x: number, z: number) => ({
    y: terrainHeight(x, z),
    normal: { x: 0, y: 1, z: 0 },
    surface: 'asphalt',
    placeId: null,
  }));

  const world = {
    terrainHeight,
    ground,
  } as unknown as WorldQuery;

  const environment = {
    clockMinutes: 14 * 60,
    sunDirection: { x: 0.3, y: 0.85, z: 0.4 },
    night: opts.night ?? 0,
    weather: 'clear',
    rain: 0,
    wetness: 0,
    timeScale: 1,
    setClock() {},
    setWeather() {},
  } as unknown as EnvironmentPort;

  const services = {
    world,
    entities,
    environment,
    hud,
    scene,
    camera,
    random: () => () => 0.5,
  } as unknown as Services;

  return { services, scene, camera, hud, playerPos };
}

test('01. module name, initial idle state (all meshes visible = false, 0 active draw calls), and 0 PointLights', async () => {
  const h = createHarness();
  const mod = createMissionBeacons(h.services);
  assert.equal(mod.name, MODULE_NAME);
  assert.equal(mod.name, 'mission_beacons');
  assert.equal(mod.system, null);

  await mod.init();
  const sys = mod.system!;
  assert.ok(sys);

  // Also verify module.ts wrapper creates a GameModule named 'mission_beacons'.
  const wrapped = createModule(h.services);
  assert.equal(wrapped.name, 'mission_beacons');

  // Idle before any update: all meshes must be hidden (0 visible draw calls).
  assert.equal(sys.ringMesh.visible, false);
  assert.equal(sys.shaftMesh.visible, false);
  assert.equal(sys.chevronMesh.visible, false);
  assert.equal(sys.activeDrawCalls(), 0);

  // Strictly zero PointLights (and zero lights of any kind).
  let pointLights = 0;
  let anyLights = 0;
  sys.root.traverse((obj) => {
    if (obj instanceof PointLight) pointLights++;
    if (obj instanceof Light) anyLights++;
  });
  assert.equal(pointLights, 0, 'PointLight count must strictly be 0');
  assert.equal(anyLights, 0, 'no scene lights may be created by mission_beacons');

  mod.dispose();
});

test('02. draw call budget strictly <= 3 and castShadow === false across all meshes when fully active', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.markers = [
    { id: 'obj-1', kind: 'objective', label: '중앙광장', position: { x: 0, y: 10, z: -60 } },
    { id: 'obj-2', kind: 'objective', label: '본관', position: { x: 35, y: 10, z: -40 } },
  ];
  h.hud.route = [
    { x: 0, y: 10, z: 0 },
    { x: 0, y: 10, z: -60 },
  ];

  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

  assert.equal(sys.totalDrawCalls(), 3);
  assert.ok(sys.totalDrawCalls() <= MAX_DRAW_CALLS, 'total draw calls must be <= 3');
  assert.equal(sys.activeDrawCalls(), 3);
  assert.ok(sys.activeDrawCalls() <= 3, 'active draw calls must be <= 3');

  let meshCount = 0;
  sys.root.traverse((obj) => {
    if (obj instanceof Mesh) {
      meshCount++;
      assert.equal(obj.castShadow, false, `${obj.name} must have castShadow === false`);
      assert.equal(obj.receiveShadow, false, `${obj.name} must have receiveShadow === false`);
      assert.ok(obj instanceof InstancedMesh, `${obj.name} should use InstancedMesh`);
    }
  });
  assert.equal(meshCount, 3);

  mod.dispose();
});

test('03. KU Crimson (#8b0029) & Ivory Gold (#f2d29b) palette, 18m shaft geometry, depthWrite false, additive blending', async () => {
  assert.equal(KU_CRIMSON_HEX.toLowerCase(), '#8b0029');
  assert.equal(IVORY_GOLD_HEX.toLowerCase(), '#f2d29b');
  assert.equal(SHAFT_HEIGHT_M, 18);
  assert.equal(RING_LIFT_M, 0.08);

  const h = createHarness();
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  // Shaft material requirements: translucent, depthWrite: false, AdditiveBlending.
  assert.equal(sys.shaftMaterial.transparent, true);
  assert.equal(sys.shaftMaterial.depthWrite, false);
  assert.equal(sys.shaftMaterial.blending, AdditiveBlending);

  // Ring & chevron materials also must not write depth.
  assert.equal(sys.ringMaterial.transparent, true);
  assert.equal(sys.ringMaterial.depthWrite, false);
  assert.equal(sys.chevronMaterial.transparent, true);
  assert.equal(sys.chevronMaterial.depthWrite, false);

  // Shaft geometry must span [0, 18] vertically so base hugs ground + 0.08m and rises 18m.
  sys.shaftMesh.geometry.computeBoundingBox();
  const box = sys.shaftMesh.geometry.boundingBox as Box3;
  assert.ok(Math.abs(box.min.y - 0) < 1e-4, `shaft base should be 0, got ${box.min.y}`);
  assert.ok(Math.abs(box.max.y - 18) < 1e-4, `shaft top should be 18m, got ${box.max.y}`);

  mod.dispose();
});

test('04. active/inactive toggle: responds only to kind === objective and ignores non-objective markers', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  // Only non-objective markers present -> beacons stay completely off.
  h.hud.markers = [
    { id: 'act-1', kind: 'activity', label: '알바', position: { x: 20, y: 10, z: -20 } },
    { id: 'shop-1', kind: 'shop', label: '편의점', position: { x: 25, y: 10, z: -10 } },
    { id: 'tiger-1', kind: 'tiger', label: '호랑이', position: { x: -15, y: 10, z: -15 } },
    { id: 'kiosk-1', kind: 'kiosk', label: '키오스크', position: { x: 12, y: 10, z: 12 } },
    { id: 'hosp-1', kind: 'hospital', label: '안암병원', position: { x: -30, y: 10, z: 30 } },
  ];
  h.hud.route = null;

  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(sys.objectiveCount, 0);
  assert.equal(sys.ringMesh.visible, false);
  assert.equal(sys.shaftMesh.visible, false);
  assert.equal(sys.chevronMesh.visible, false);
  assert.equal(sys.activeDrawCalls(), 0);

  // Add an objective marker -> ring & shaft activate immediately, chevrons stay off (route is null).
  h.hud.markers.push({ id: 'mission:1', kind: 'objective', label: 'SK미래관', position: { x: 30, y: 10, z: -40 } });
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });

  assert.equal(sys.objectiveCount, 1);
  assert.equal(sys.ringMesh.visible, true);
  assert.equal(sys.ringMesh.count, 1);
  assert.equal(sys.shaftMesh.visible, true);
  assert.equal(sys.shaftMesh.count, 1);
  assert.equal(sys.chevronMesh.visible, false);
  assert.equal(sys.activeDrawCalls(), 2);

  mod.dispose();
});

test('05. clearing active mission/objective immediately sets all meshes visible = false (0 visible draw calls)', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.markers = [{ id: 'm1', kind: 'objective', label: '정문', position: { x: 0, y: 10, z: -50 } }];
  h.hud.route = [{ x: 0, y: 10, z: 0 }, { x: 0, y: 10, z: -50 }];
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(sys.activeDrawCalls(), 3);

  // Mission finishes: markers cleared and route nulled.
  h.hud.markers = [];
  h.hud.route = null;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });

  assert.equal(sys.objectiveCount, 0);
  assert.equal(sys.chevronCount, 0);
  assert.equal(sys.ringMesh.visible, false);
  assert.equal(sys.ringMesh.count, 0);
  assert.equal(sys.shaftMesh.visible, false);
  assert.equal(sys.shaftMesh.count, 0);
  assert.equal(sys.chevronMesh.visible, false);
  assert.equal(sys.chevronMesh.count, 0);
  assert.equal(sys.activeDrawCalls(), 0);

  mod.dispose();
});

test('06. ground hugging: ring and shaft sit at world.ground(x, z).y + 0.08m and ring aligns to terrain normal', async () => {
  const slopeNormal = new Vector3(0.2, 0.96, -0.196).normalize();
  const groundCalls: Array<[number, number]> = [];
  const h = createHarness({
    playerPos: { x: 0, y: 10, z: 0 },
    ground: (x, z) => {
      groundCalls.push([x, z]);
      return {
        y: 23.5 + x * 0.1,
        normal: { x: slopeNormal.x, y: slopeNormal.y, z: slopeNormal.z },
        surface: 'stone',
        placeId: null,
      };
    },
  });

  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  // Deliberately pass a wrong marker.position.y (999) to ensure world.ground(x, z) is authoritative.
  h.hud.markers = [{ id: 'hill', kind: 'objective', label: '애기능 언덕', position: { x: 20, y: 999, z: -30 } }];
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

  assert.ok(groundCalls.some(([gx, gz]) => gx === 20 && gz === -30), 'world.ground(x, z) must be queried');

  const expectedGroundY = 23.5 + 20 * 0.1; // 25.5
  const expectedY = expectedGroundY + RING_LIFT_M; // 25.58

  const ringMat = new Matrix4();
  const shaftMat = new Matrix4();
  const pos = new Vector3();
  sys.ringMesh.getMatrixAt(0, ringMat);
  pos.setFromMatrixPosition(ringMat);
  assert.ok(Math.abs(pos.x - 20) < 1e-4);
  assert.ok(Math.abs(pos.y - expectedY) < 1e-4, `ring Y should be ${expectedY}, got ${pos.y}`);
  assert.ok(Math.abs(pos.z - -30) < 1e-4);

  // Verify ring local +Y aligns with sloped terrain normal.
  const ringUp = new Vector3(0, 1, 0).transformDirection(ringMat);
  assert.ok(ringUp.dot(slopeNormal) > 0.999, 'ring plane must tilt to match terrain normal');

  // Verify shaft base also sits at expectedY but stands strictly vertical (+Y).
  sys.shaftMesh.getMatrixAt(0, shaftMat);
  pos.setFromMatrixPosition(shaftMat);
  assert.ok(Math.abs(pos.y - expectedY) < 1e-4, `shaft base Y should be ${expectedY}, got ${pos.y}`);
  const shaftUp = new Vector3(0, 1, 0).transformDirection(shaftMat);
  assert.ok(shaftUp.dot(new Vector3(0, 1, 0)) > 0.9999, 'vertical shaft must stay upright along world +Y');

  mod.dispose();
});

test('07. ground hugging falls back cleanly to terrainHeight when world.ground returns null', async () => {
  const h = createHarness({
    playerPos: { x: 0, y: 0, z: 0 },
    ground: () => null,
    terrainHeight: (x, z) => 14.2 + x * 0.01 - z * 0.01,
  });

  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.markers = [{ id: 'fallback', kind: 'objective', label: '외곽', position: { x: 10, y: 0, z: -20 } }];
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

  const expectedY = 14.2 + 10 * 0.01 - (-20) * 0.01 + RING_LIFT_M; // 14.5 + 0.08 = 14.58
  const m = new Matrix4();
  sys.ringMesh.getMatrixAt(0, m);
  const pos = new Vector3().setFromMatrixPosition(m);
  assert.ok(Math.abs(pos.y - expectedY) < 1e-4, `fallback Y should be ${expectedY}, got ${pos.y}`);

  mod.dispose();
});

test('08. proximity fade curve: 1.0 at >= 8m, smooth monotonic decrease inside 8m, 0.0 at <= 2m', () => {
  assert.equal(PROXIMITY_FADE_START_M, 8);
  assert.equal(computeProximityFade(50), 1);
  assert.equal(computeProximityFade(8), 1);
  assert.equal(computeProximityFade(PROXIMITY_FADE_END_M), 0);
  assert.equal(computeProximityFade(0.5), 0);
  assert.equal(computeProximityFade(0), 0);

  // Strictly monotonic fade between 2m and 8m.
  let prev = 0;
  for (let d = 2.5; d <= 7.5; d += 0.5) {
    const f = computeProximityFade(d);
    assert.ok(f > prev && f < 1, `fade at ${d}m (${f}) must be strictly in (${prev}, 1)`);
    prev = f;
  }
  // Midpoint (5m) of symmetric smoothstep [2, 8] is 0.5.
  assert.ok(Math.abs(computeProximityFade(5) - 0.5) < 1e-6);
});

test('09. live player approach smoothly fades both ring and shaft aFade attributes within 8m', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.markers = [{ id: 'obj', kind: 'objective', label: '도서관', position: { x: 0, y: 10, z: -20 } }];

  // 20m away -> full visibility (fade === 1).
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  const ringFades = sys.ringFadeAttr.array as Float32Array;
  const shaftFades = sys.shaftFadeAttr.array as Float32Array;
  assert.equal(ringFades[0], 1);
  assert.equal(shaftFades[0], 1);

  // Move to 5m away (within 8m) -> half faded (~0.5).
  h.playerPos.z = -15;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  assert.ok(ringFades[0]! > 0.45 && ringFades[0]! < 0.55, `expected ~0.5 at 5m, got ${ringFades[0]}`);
  assert.equal(shaftFades[0], ringFades[0]);

  // Move to 1.5m away (inside 2m) -> completely faded out (0) so close-up view is unobstructed.
  h.playerPos.z = -18.5;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 3 });
  assert.equal(ringFades[0], 0);
  assert.equal(shaftFades[0], 0);

  mod.dispose();
});

test('10. multiple simultaneous objective markers cap at MAX_OBJECTIVE_BEACONS without adding draw calls', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.markers = Array.from({ length: MAX_OBJECTIVE_BEACONS + 4 }, (_, i) => ({
    id: `obj:${i}`,
    kind: 'objective' as const,
    label: `목표 ${i}`,
    position: { x: (i + 1) * 10, y: 10, z: -20 },
  }));

  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(sys.objectiveCount, MAX_OBJECTIVE_BEACONS);
  assert.equal(sys.ringMesh.count, MAX_OBJECTIVE_BEACONS);
  assert.equal(sys.shaftMesh.count, MAX_OBJECTIVE_BEACONS);
  assert.equal(sys.totalDrawCalls(), 3);
  assert.equal(sys.activeDrawCalls(), 2);

  mod.dispose();
});

test('11. route chevrons: places up to 6 ground-hugging InstancedMesh chevrons in 8~45m ahead of player', async () => {
  const h = createHarness({
    playerPos: { x: 0, y: 10, z: 0 },
    ground: (x, z) => ({ y: 12 + z * -0.05 + x * 0.02, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt', placeId: null }),
  });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  // Straight 100m route heading north (-Z).
  h.hud.route = [
    { x: 0, y: 10, z: 0 },
    { x: 0, y: 10, z: -100 },
  ];

  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

  assert.equal(sys.chevronMesh.visible, true);
  assert.equal(sys.chevronCount, MAX_ROUTE_CHEVRONS);
  assert.equal(sys.chevronMesh.count, 6);

  const m = new Matrix4();
  const pos = new Vector3();
  for (let i = 0; i < MAX_ROUTE_CHEVRONS; i++) {
    sys.chevronMesh.getMatrixAt(i, m);
    pos.setFromMatrixPosition(m);
    const distFromPlayer = Math.hypot(pos.x - h.playerPos.x, pos.z - h.playerPos.z);
    assert.ok(
      distFromPlayer >= CHEVRON_MIN_DIST_M - 1e-3 && distFromPlayer <= CHEVRON_MAX_DIST_M + 1e-3,
      `chevron ${i} distance ${distFromPlayer}m must be in [${CHEVRON_MIN_DIST_M}, ${CHEVRON_MAX_DIST_M}]m`,
    );
    const expectedY = 12 + pos.z * -0.05 + pos.x * 0.02 + CHEVRON_LIFT_M;
    assert.ok(Math.abs(pos.y - expectedY) < 1e-4, `chevron ${i} Y should hug ground + ${CHEVRON_LIFT_M}m`);
  }

  mod.dispose();
});

test('12. route chevrons: direction auto-alignment matches route tangent on L-turn and sloped ground', async () => {
  const hillNormal = new Vector3(0, Math.cos(0.18), Math.sin(0.18)).normalize();
  const h = createHarness({
    playerPos: { x: 0, y: 10, z: 0 },
    ground: (_x, _z) => ({
      y: 10,
      normal: { x: hillNormal.x, y: hillNormal.y, z: hillNormal.z },
      surface: 'asphalt',
      placeId: null,
    }),
  });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  // L-shaped route: 20m North (-Z), then 60m East (+X).
  h.hud.route = [
    { x: 0, y: 10, z: 0 },
    { x: 0, y: 10, z: -20 },
    { x: 60, y: 10, z: -20 },
  ];

  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(sys.chevronCount, 6);

  // Local chevron apex points along (0, 0, -1).
  const localForward = new Vector3(0, 0, -1);
  const localUp = new Vector3(0, 1, 0);
  const m = new Matrix4();
  const worldFwd = new Vector3();
  const worldUp = new Vector3();

  // Chevron 0 (arc=8m) and Chevron 1 (arc=15.4m) lie on the North segment -> heading -Z.
  for (const idx of [0, 1]) {
    sys.chevronMesh.getMatrixAt(idx, m);
    worldFwd.copy(localForward).transformDirection(m);
    worldUp.copy(localUp).transformDirection(m);
    assert.ok(worldFwd.z < -0.95 && Math.abs(worldFwd.x) < 0.05, `chevron ${idx} must face North (-Z), got (${worldFwd.x}, ${worldFwd.y}, ${worldFwd.z})`);
    assert.ok(worldUp.dot(hillNormal) > 0.999, `chevron ${idx} must hug sloped ground normal`);
  }

  // Chevrons 2..5 (arc >= 22.8m) lie past the corner on the East segment -> heading +X.
  for (let idx = 2; idx < 6; idx++) {
    sys.chevronMesh.getMatrixAt(idx, m);
    worldFwd.copy(localForward).transformDirection(m);
    worldUp.copy(localUp).transformDirection(m);
    assert.ok(worldFwd.x > 0.95 && Math.abs(worldFwd.z) < 0.05, `chevron ${idx} must face East (+X), got (${worldFwd.x}, ${worldFwd.y}, ${worldFwd.z})`);
    assert.ok(worldUp.dot(hillNormal) > 0.999, `chevron ${idx} must hug sloped ground normal`);
  }

  mod.dispose();
});

test('13. route chevrons: sequential phase offsets (0..5/6), short remaining route reduces count, <8m hides completely', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.route = [
    { x: 0, y: 10, z: 0 },
    { x: 0, y: 10, z: -50 },
  ];

  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(sys.chevronCount, 6);

  // Verify strictly increasing sequential phase offsets in aChevron attribute.
  const chevAttr = sys.chevronAttr.array as Float32Array;
  for (let i = 0; i < 6; i++) {
    const expectedPhase = i / 6;
    assert.ok(
      Math.abs(chevAttr[i * 2]! - expectedPhase) < 1e-5,
      `chevron ${i} phase should be ${expectedPhase}, got ${chevAttr[i * 2]}`,
    );
    assert.ok(chevAttr[i * 2 + 1]! > 0 && chevAttr[i * 2 + 1]! <= 1);
  }

  // Advance player to z = -30 (only 20m remaining -> chevrons at 8m and 15.4m -> 2 chevrons).
  h.playerPos.z = -30;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  assert.equal(sys.chevronCount, 2);
  assert.equal(sys.chevronMesh.count, 2);
  assert.equal(sys.chevronMesh.visible, true);

  // Advance player to z = -45 (only 5m remaining < 8m -> 0 chevrons, visible = false).
  h.playerPos.z = -45;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 3 });
  assert.equal(sys.chevronCount, 0);
  assert.equal(sys.chevronMesh.count, 0);
  assert.equal(sys.chevronMesh.visible, false);

  // Pure helper also returns 0 cleanly on null / single-point / degenerate routes.
  const scratch = new Float32Array(6);
  assert.equal(sampleRouteChevrons(null, 0, 0, scratch, scratch, scratch, scratch, scratch, scratch, scratch), 0);
  assert.equal(sampleRouteChevrons([{ x: 0, y: 0, z: 0 }], 0, 0, scratch, scratch, scratch, scratch, scratch, scratch, scratch), 0);

  mod.dispose();
});

test('14. zero-alloc frame update stability and reset() restores clean idle state', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.markers = [{ id: 'm1', kind: 'objective', label: '중앙도서관', position: { x: 0, y: 10, z: -60 } }];
  h.hud.route = [{ x: 0, y: 10, z: 0 }, { x: 0, y: 10, z: -60 }];

  // Capture typed array references before running 120 frames.
  const ringMatArr = sys.ringMesh.instanceMatrix.array;
  const shaftMatArr = sys.shaftMesh.instanceMatrix.array;
  const chevMatArr = sys.chevronMesh.instanceMatrix.array;
  const ringFadeArr = sys.ringFadeAttr.array;
  const shaftFadeArr = sys.shaftFadeAttr.array;
  const chevAttrArr = sys.chevronAttr.array;

  for (let f = 0; f < 120; f++) {
    h.playerPos.z = -f * 0.25;
    mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: f });
  }

  // Exact same underlying TypedArray instances (no per-frame reallocation).
  assert.equal(sys.ringMesh.instanceMatrix.array, ringMatArr);
  assert.equal(sys.shaftMesh.instanceMatrix.array, shaftMatArr);
  assert.equal(sys.chevronMesh.instanceMatrix.array, chevMatArr);
  assert.equal(sys.ringFadeAttr.array, ringFadeArr);
  assert.equal(sys.shaftFadeAttr.array, shaftFadeArr);
  assert.equal(sys.chevronAttr.array, chevAttrArr);
  assert.ok(sys.elapsedTime > 1.9 && sys.elapsedTime < 2.1);

  // reset() zeroes clock and hides all meshes cleanly.
  mod.reset!(42);
  assert.equal(sys.elapsedTime, 0);
  assert.equal(sys.objectiveCount, 0);
  assert.equal(sys.chevronCount, 0);
  assert.equal(sys.activeDrawCalls(), 0);
  assert.equal(sys.ringMesh.visible, false);
  assert.equal(sys.shaftMesh.visible, false);
  assert.equal(sys.chevronMesh.visible, false);

  mod.dispose();
});

test('15. dispose() frees every BufferGeometry, Material, and InstancedMesh, detaches from scene, and is idempotent', async () => {
  const h = createHarness({ playerPos: { x: 0, y: 10, z: 0 } });
  const mod = createMissionBeacons(h.services);
  await mod.init();
  const sys = mod.system!;

  h.hud.markers = [{ id: 'm1', kind: 'objective', label: '정문', position: { x: 0, y: 10, z: -40 } }];
  h.hud.route = [{ x: 0, y: 10, z: 0 }, { x: 0, y: 10, z: -40 }];
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

  const seenGeos = new Set<unknown>();
  const disposedGeos = new Set<unknown>();
  const seenMats = new Set<unknown>();
  const disposedMats = new Set<unknown>();
  const seenInst = new Set<unknown>();
  const disposedInst = new Set<unknown>();

  sys.root.traverse((obj) => {
    if (obj instanceof InstancedMesh) {
      seenInst.add(obj);
      const orig = obj.dispose.bind(obj);
      obj.dispose = () => {
        disposedInst.add(obj);
        orig();
      };
    }
    if (obj instanceof Mesh) {
      if (!seenGeos.has(obj.geometry)) {
        seenGeos.add(obj.geometry);
        const orig = obj.geometry.dispose.bind(obj.geometry);
        obj.geometry.dispose = () => {
          disposedGeos.add(obj.geometry);
          orig();
        };
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!seenMats.has(mat)) {
          seenMats.add(mat);
          const orig = mat.dispose.bind(mat);
          mat.dispose = () => {
            disposedMats.add(mat);
            orig();
          };
        }
      }
    }
  });

  assert.equal(seenGeos.size, 3);
  assert.equal(seenMats.size, 3);
  assert.equal(seenInst.size, 3);

  mod.dispose();

  assert.equal(sys.isDisposed, true);
  assert.equal(mod.system, null);
  assert.equal(h.scene.getObjectByName(MODULE_NAME), undefined);
  assert.equal(disposedGeos.size, seenGeos.size, 'every BufferGeometry must be disposed');
  assert.equal(disposedMats.size, seenMats.size, 'every Material must be disposed');
  assert.equal(disposedInst.size, seenInst.size, 'every InstancedMesh must be disposed');

  // Idempotent second dispose + safe animate/reset calls after dispose.
  mod.dispose();
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 99 });
  mod.reset!(1);
  assert.equal(h.scene.children.length, 0);
});

test('16. missionBeacons is wired into src/app/modules.ts right after anamAtmosphere', () => {
  const modulesText = readFileSync(new URL('src/app/modules.ts', ROOT_URL), 'utf8');
  assert.ok(
    modulesText.includes("import { createModule as missionBeacons } from '../places/mission_beacons/module.ts';"),
    'src/app/modules.ts must import missionBeacons',
  );
  assert.ok(
    modulesText.includes('anamAtmosphere, campusLivingFx, driftFx, missionBeacons,'),
    'src/app/modules.ts must insert missionBeacons after anamAtmosphere (and campusLivingFx, driftFx) in MODULES',
  );
});
