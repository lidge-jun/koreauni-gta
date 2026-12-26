import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PointLight,
  Scene,
} from 'three/webgpu';
import type { EnvironmentPort, Weather } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { PhysicsPort } from '../../src/contracts/physics.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import {
  WorldClearanceIndex,
  orientedBoxSamplePoints,
  pointInOgeoriChamsariBox,
} from '../../src/places/landmark_craft/clearance.ts';
import { STONE_LANTERN_SITES } from '../../src/places/campus_monuments/sites.ts';
import { STANDS as TRIPO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { writeNav } from '../../src/world/nav.ts';
import { createWorld } from '../../src/world/world.ts';
import {
  CULL_DISTANCE_M,
  MAX_DRAW_CALLS,
  MINJU_STAGE_SITE,
  MIN_STRING_CLEARANCE_M,
  MODULE_NAME,
  NIGHT_FULL_THRESHOLD,
  NIGHT_START_THRESHOLD,
  STREETLAMP_HALO_SITES,
  STRING_LIGHT_SPANS,
  TARGET_CLEARANCE_MAX_M,
  TARGET_CLEARANCE_MIN_M,
  catenaryDip,
  computeNightActivation,
  createModule,
  createNightCampus,
  createNightCampusMaterials,
  sampleGroundY,
  stageLocalToWorld,
} from '../../src/places/night_campus/index.ts';
import { LANTERN_GLOW_HEIGHT_M } from '../../src/places/night_campus/sites.ts';
import { FAIRY_HALO_PROFILE, STREETLAMP_HALO_PROFILE } from '../../src/places/night_campus/materials.ts';

const ROOT_URL = new URL('../../', import.meta.url);

interface WorldFileWithTerrain extends WorldFile {
  terrain: { x0: number; z0: number; step: number; nx: number; nz: number; h: number[] };
}

interface MutableEnv extends EnvironmentPort {
  clockMinutes: number;
  sunDirection: { x: number; y: number; z: number };
  night: number;
  weather: Weather;
  rain: number;
  wetness: number;
}

let cachedWorld: WorldQuery | null = null;

function getRealWorld(): WorldQuery {
  if (cachedWorld) return cachedWorld;
  const worldPath = new URL('public/data/world.json', ROOT_URL);
  const navPath = new URL('public/data/nav.bin', ROOT_URL);
  assert.ok(existsSync(worldPath), 'public/data/world.json must exist for night_campus real-data tests');
  const wf = JSON.parse(readFileSync(worldPath, 'utf8')) as WorldFileWithTerrain;

  let navBuf: ArrayBuffer;
  if (existsSync(navPath)) {
    const b = readFileSync(navPath);
    navBuf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  } else {
    const t = wf.terrain;
    navBuf = writeNav({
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
      terrain: { x0: t.x0, z0: t.z0, step: t.step, nx: t.nx, nz: t.nz, h: Float32Array.from(t.h) },
      signalsF: new Float32Array(0),
      signalsU: new Uint32Array(0),
    });
  }

  cachedWorld = createWorld(wf, navBuf);
  return cachedWorld;
}

function createHarness(world: WorldQuery) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  camera.position.set(-412, 16, 420);

  const env: MutableEnv = {
    clockMinutes: 14 * 60,
    sunDirection: { x: 0.25, y: 0.85, z: 0.45 },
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

  let staticColliderCalls = 0;
  const physics: Partial<PhysicsPort> = {
    addStatic() {
      staticColliderCalls++;
      return staticColliderCalls;
    },
    removeOwner() {},
  };

  const services = {
    world,
    scene,
    camera,
    environment: env,
    physics: physics as PhysicsPort,
  } as unknown as Services;

  return {
    services,
    scene,
    camera,
    env,
    get staticColliderCalls() {
      return staticColliderCalls;
    },
  };
}

test('1. registers cleanly as independent GameModule night_campus with idempotent init and 0 physics colliders', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createModule(h.services);

  assert.equal(mod.name, MODULE_NAME);
  assert.equal(mod.name, 'night_campus');

  await mod.init();
  await mod.init(); // idempotent second init

  const roots = h.scene.children.filter((c) => c.name === 'night_campus');
  assert.equal(roots.length, 1, 'night_campus root group must appear exactly once');
  assert.equal(h.staticColliderCalls, 0, 'night_campus must add 0 physics colliders');

  mod.dispose();
});

test('2. 14 Chamsari-gil & Kodae-ap string light spans (12..16) attach to real flanking buildings in world.json', () => {
  const world = getRealWorld();
  assert.ok(
    STRING_LIGHT_SPANS.length >= 12 && STRING_LIGHT_SPANS.length <= 16,
    `expected 12..16 overhead string light spans, got ${STRING_LIGHT_SPANS.length}`,
  );
  assert.equal(STRING_LIGHT_SPANS.length, 14);

  const zones = new Set(STRING_LIGHT_SPANS.map((s) => s.zone));
  assert.ok(zones.has('chamsari_main'), 'must cover 참살이길 main alley');
  assert.ok(zones.has('chamsari_east'), 'must cover 참살이길 east alley');
  assert.ok(zones.has('kodae_ap'), 'must cover 고대앞 alley');

  for (const sp of STRING_LIGHT_SPANS) {
    const spanLen = Math.hypot(sp.bx - sp.ax, sp.bz - sp.az);
    assert.ok(spanLen >= 5.0 && spanLen <= 16.5, `${sp.id} span length ${spanLen.toFixed(1)}m out of realistic alley range`);

    // Must not encroach on Wave-2 Anam Ogeori -> Chamsari entrance roadway box
    assert.equal(pointInOgeoriChamsariBox(sp.ax, sp.az), false, `${sp.id} anchor A enters Ogeori-Chamsari box`);
    assert.equal(pointInOgeoriChamsariBox(sp.bx, sp.bz), false, `${sp.id} anchor B enters Ogeori-Chamsari box`);

    // Probe outward 0.6m from each endpoint along span axis to confirm real flanking buildings with eave height >= anchorClearance + 1.0m
    const dx = (sp.bx - sp.ax) / spanLen;
    const dz = (sp.bz - sp.az) / spanLen;

    const findBuildingNear = (px: number, pz: number, dirX: number, dirZ: number) => {
      for (const step of [0, 0.25, 0.5, 0.8, 1.2]) {
        const b = world.buildingAt(px + dirX * step, pz + dirZ * step);
        if (b) return b;
      }
      return null;
    };

    const bA = findBuildingNear(sp.ax, sp.az, -dx, -dz);
    const bB = findBuildingNear(sp.bx, sp.bz, dx, dz);
    assert.ok(bA, `${sp.id} anchor A (${sp.ax}, ${sp.az}) must attach to a real world.json building`);
    assert.ok(bB, `${sp.id} anchor B (${sp.bx}, ${sp.bz}) must attach to a real world.json building`);

    const gA = sampleGroundY(world, sp.ax, sp.az);
    const gB = sampleGroundY(world, sp.bx, sp.bz);
    const eaveA = bA.roofY - gA;
    const eaveB = bB.roofY - gB;
    assert.ok(
      eaveA >= sp.anchorClearance + 1.0,
      `${sp.id} building A eave (${eaveA.toFixed(1)}m) must exceed anchor height (${sp.anchorClearance}m)`,
    );
    assert.ok(
      eaveB >= sp.anchorClearance + 1.0,
      `${sp.id} building B eave (${eaveB.toFixed(1)}m) must exceed anchor height (${sp.anchorClearance}m)`,
    );
  }
});

test('3. every overhead string light & stage festoon satisfies >= 4.6m clearance (and alley spans stay in 4.8m..5.6m band) vs real world.json ground', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(sys.spanReports.length, STRING_LIGHT_SPANS.length + 3);

  for (const r of sys.spanReports) {
    assert.ok(
      r.minWireClearanceM >= MIN_STRING_CLEARANCE_M,
      `${r.id} minWireClearance ${r.minWireClearanceM.toFixed(2)}m < ${MIN_STRING_CLEARANCE_M}m`,
    );
    assert.ok(
      r.minBulbBottomClearanceM >= MIN_STRING_CLEARANCE_M,
      `${r.id} minBulbBottomClearance ${r.minBulbBottomClearanceM.toFixed(2)}m < ${MIN_STRING_CLEARANCE_M}m`,
    );

    if (r.kind === 'alley_string') {
      assert.ok(
        r.minWireClearanceM >= TARGET_CLEARANCE_MIN_M,
        `${r.id} alley wire min clearance ${r.minWireClearanceM.toFixed(2)}m < ${TARGET_CLEARANCE_MIN_M}m`,
      );
      assert.ok(
        r.maxWireClearanceM <= TARGET_CLEARANCE_MAX_M + 0.15,
        `${r.id} alley wire max clearance ${r.maxWireClearanceM.toFixed(2)}m exceeds target ceiling`,
      );
    }
  }

  mod.dispose();
});

test('4. catenaryDip profile is symmetric, 0 at endpoints, and peaks cleanly at midpoint', () => {
  assert.ok(Math.abs(catenaryDip(0)) < 1e-6);
  assert.ok(Math.abs(catenaryDip(1)) < 1e-6);
  assert.ok(Math.abs(catenaryDip(0.5) - 1) < 1e-6);
  assert.ok(Math.abs(catenaryDip(0.25) - catenaryDip(0.75)) < 1e-6);
  assert.ok(catenaryDip(0.25) > 0.5 && catenaryDip(0.25) < 0.9);
  assert.equal(catenaryDip(-0.5), 0);
  assert.equal(catenaryDip(1.5), 0);
});

test('5. Minju Plaza night busking stage passes real world.json building/road/hole/monument non-collision verification', () => {
  const world = getRealWorld();
  const idx = new WorldClearanceIndex(world);
  const st = MINJU_STAGE_SITE;

  // Outside all terrain holes and on solid dry outdoor ground
  assert.equal(idx.boxInHole(st.x, st.z, st.halfW, st.halfD, st.yaw, 0.3), false, 'Minju stage must not overlap any terrain hole');
  for (const [px, pz] of orientedBoxSamplePoints(st.x, st.z, st.halfW, st.halfD, st.yaw)) {
    assert.equal(world.buildingAt(px, pz), null, `Minju stage corner (${px.toFixed(1)}, ${pz.toFixed(1)}) hits building`);
    const g = world.ground(px, pz);
    assert.ok(g && Number.isFinite(g.y) && g.surface !== 'water' && g.surface !== 'indoor', 'Minju stage must rest on outdoor walkable ground');
  }

  // Generous building and drivable roadway clearance
  const bDist = idx.boxBuildingDistance(st.x, st.z, st.halfW, st.halfD, st.yaw);
  const rDist = idx.boxRoadEdgeDistance(st.x, st.z, st.halfW, st.halfD, st.yaw);
  assert.ok(bDist >= 3.0, `Minju stage building clearance ${bDist.toFixed(2)}m must be >= 3.0m`);
  assert.ok(rDist >= 3.0, `Minju stage road clearance ${rDist.toFixed(2)}m must be >= 3.0m`);

  // Clear of all campus_monuments, tripo_heroes, and world_interactions placements
  for (const m of allCampusMonumentSites()) {
    const d = Math.hypot(st.x - m.x, st.z - m.z);
    assert.ok(d >= 4.0, `Minju stage too close to campus_monuments:${m.id} (${d.toFixed(2)}m)`);
  }
  for (const t of TRIPO_STANDS) {
    const d = Math.hypot(st.x - t.x, st.z - t.z);
    assert.ok(d >= 4.0, `Minju stage too close to tripo_heroes:${t.id} (${d.toFixed(2)}m)`);
  }
  for (const pt of allInteractionPoints()) {
    const d = Math.hypot(st.x - pt.at[0], st.z - pt.at[1]);
    assert.ok(d >= 4.0, `Minju stage too close to world_interactions:${pt.id} (${d.toFixed(2)}m)`);
  }

  // Every corner pole sits outside buildings and roads
  for (const [u, v] of [
    [-st.halfW + 0.3, -st.halfD + 0.3],
    [st.halfW - 0.3, -st.halfD + 0.3],
    [st.halfW - 0.3, st.halfD - 0.3],
    [-st.halfW + 0.3, st.halfD - 0.3],
  ] as const) {
    const [wx, wz] = stageLocalToWorld(st, u, v);
    assert.equal(world.buildingAt(wx, wz), null);
    assert.ok(idx.roadEdgeDistance(wx, wz) >= 3.0);
  }
});

test('6. Minju Plaza stage festoon lights render alternating KU crimson & gold bulbs plus 5 warm ambient wash panels', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.camera.position.set(MINJU_STAGE_SITE.x, 12, MINJU_STAGE_SITE.z);
  h.env.night = 1.0;

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(sys.activeStageBulbs, 30, 'expected 30 crimson/gold stage festoon bulbs');
  assert.equal(sys.activeStagePanels, 5, 'expected 5 warm ambient stage wash panels');

  const bulbMesh = sys.root.getObjectByName('night_campus.stage_festoon_bulbs') as InstancedMesh;
  const colorAttr = bulbMesh.geometry.getAttribute('aColor') as InstancedBufferAttribute;
  assert.ok(colorAttr);
  let crimsonCount = 0;
  let goldCount = 0;
  for (let i = 0; i < bulbMesh.count; i++) {
    const r = colorAttr.getX(i);
    const g = colorAttr.getY(i);
    const b = colorAttr.getZ(i);
    assert.ok(r > 0.6, `bulb[${i}] red channel ${r} unexpectedly dim`);
    if (g / r < 0.3) crimsonCount++;
    else if (g / r > 0.65 && b / r < 0.4) goldCount++;
  }
  assert.equal(crimsonCount, 15, 'expected 15 KU crimson festoon bulbs');
  assert.equal(goldCount, 15, 'expected 15 warm gold festoon bulbs');

  mod.dispose();
});

test('7. all 30 campus pedestrian streetlamp warm halos cover 정문·중앙광장·본관·인촌기념관 and pass world.json checks', () => {
  const world = getRealWorld();
  const idx = new WorldClearanceIndex(world);

  assert.equal(STREETLAMP_HALO_SITES.length, 30);

  const axes = new Set(STREETLAMP_HALO_SITES.map((s) => s.axis));
  for (const expected of ['main_gate', 'central_plaza', 'main_hall', 'inchon_hall'] as const) {
    assert.ok(axes.has(expected), `missing streetlamp warm halos on axis ${expected}`);
    const axisCount = STREETLAMP_HALO_SITES.filter((s) => s.axis === expected).length;
    assert.ok(axisCount >= 6, `axis ${expected} should have at least 6 halos, got ${axisCount}`);
  }

  const onLantern = (s: { readonly x: number; readonly z: number }): boolean =>
    STONE_LANTERN_SITES.some((l) => Math.hypot(l.x - s.x, l.z - s.z) < 0.5);
  for (const s of STREETLAMP_HALO_SITES) {
    assert.equal(idx.inHole(s.x, s.z, 0.2), false, `${s.id} overlaps terrain hole`);
    assert.equal(world.buildingAt(s.x, s.z), null, `${s.id} lies inside building`);
    const g = world.ground(s.x, s.z);
    assert.ok(g && Number.isFinite(g.y) && g.surface !== 'water' && g.surface !== 'indoor', `${s.id} invalid ground`);
    if (onLantern(s)) {
      // The glow surrounds the fire-box (1.30 to 1.72 m) of a lantern that is 2.35 m tall, and stays off the ground.
      assert.equal(s.height, LANTERN_GLOW_HEIGHT_M, `${s.id} floats ${s.height}m above ground`);
      assert.ok(s.height > 1.3 && s.height < 1.72, `${s.id} misses the fire-box`);
      assert.ok(s.radius >= 1.35 && s.radius <= 1.55, `${s.id} glow width ${s.radius}m does not fit a stone lantern`);
    } else {
      assert.ok(s.height >= 3.8 && s.height <= 4.5, `${s.id} lamp halo height ${s.height}m out of pedestrian range`);
      assert.ok(s.radius >= 1.9 && s.radius <= 2.2, `${s.id} glow width ${s.radius}m does not fit a lamp head`);
    }
  }
  assert.deepEqual(STREETLAMP_HALO_SITES.filter(onLantern).map((s) => s.id), [
    'halo_gate_03', 'halo_gate_04', 'halo_cp_01', 'halo_cp_02', 'halo_mh_02', 'halo_mh_03', 'halo_mh_04', 'halo_mh_05',
    'halo_ic_04', 'halo_ic_05', 'halo_ic_07',
  ]);
});

test('8. strict GPU budget: totalDrawCalls <= 6, PointLight === 0, castShadow === false, finite matrices', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.camera.position.set(-412, 16, 420);
  h.env.night = 1.0;

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.ok(sys.totalDrawCalls <= MAX_DRAW_CALLS, `totalDrawCalls ${sys.totalDrawCalls} > ${MAX_DRAW_CALLS}`);
  assert.equal(sys.totalDrawCalls, 6);
  assert.equal(sys.pointLightCount, 0);

  let pointLights = 0;
  let meshCount = 0;
  const m = new Matrix4();
  sys.root.traverse((obj) => {
    if (obj instanceof PointLight || (obj as { isPointLight?: boolean }).isPointLight) {
      pointLights++;
    }
    if (obj instanceof Mesh) {
      meshCount++;
      assert.equal(obj.castShadow, false, `${obj.name} must have castShadow === false`);
      assert.equal(obj.receiveShadow, false, `${obj.name} must have receiveShadow === false`);
    }
    if (obj instanceof InstancedMesh) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, m);
        for (let k = 0; k < 16; k++) {
          assert.ok(Number.isFinite(m.elements[k]!), `${obj.name}[${i}] matrix[${k}] is non-finite`);
        }
      }
    }
  });

  assert.equal(pointLights, 0, 'night_campus must never create any PointLight');
  assert.equal(meshCount, 6, 'scene graph must contain strictly 6 InstancedMeshes');

  mod.dispose();
});

test('9. daytime (night < 0.1 and <= 0.15) completely hides every layer with visibleDrawCalls === 0', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.camera.position.set(-412, 16, 420);

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  for (const dayNight of [0, 0.05, 0.09, 0.1, NIGHT_START_THRESHOLD]) {
    h.env.night = dayNight;
    mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
    assert.equal(sys.nightActivation, 0, `expected activation 0 at night=${dayNight}`);
    assert.equal(sys.visibleDrawCalls, 0, `expected visibleDrawCalls === 0 at night=${dayNight}`);
    assert.equal(sys.root.visible, false, `root must be hidden at night=${dayNight}`);
    assert.equal(sys.activeWireInstances, 0);
    assert.equal(sys.activeStringBulbs, 0);
    assert.equal(sys.activeStageBulbs, 0);
    assert.equal(sys.activeStagePanels, 0);
    assert.equal(sys.activeStreetlampHalos, 0);
    assert.equal(sys.activeFairyHalos, 0);
  }

  mod.dispose();
});

test('10. smooth dusk-to-night activation curve and clean return to daytime hiding', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.camera.position.set(-412, 16, 420);

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  // Pure curve monotonicity check
  assert.equal(computeNightActivation(0), 0);
  assert.equal(computeNightActivation(0.15), 0);
  const duskLow = computeNightActivation(0.25);
  const duskMid = computeNightActivation(0.45);
  const fullNight = computeNightActivation(NIGHT_FULL_THRESHOLD);
  assert.ok(duskLow > 0 && duskLow < duskMid && duskMid < fullNight && fullNight === 1);

  // Runtime transition: Day -> Dusk -> Night -> Day
  h.env.night = 0.0;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(sys.visibleDrawCalls, 0);

  h.env.night = 0.30;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  const actDusk = sys.nightActivation;
  assert.ok(actDusk > 0 && actDusk < 0.5);
  assert.ok(sys.visibleDrawCalls > 0 && sys.visibleDrawCalls <= MAX_DRAW_CALLS);
  assert.ok(sys.activeStringBulbs > 0);

  h.env.night = 1.0;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 3 });
  assert.equal(sys.nightActivation, 1);
  assert.ok(sys.visibleDrawCalls > 0 && sys.visibleDrawCalls <= MAX_DRAW_CALLS);

  // Return to day
  h.env.night = 0.05;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 4 });
  assert.equal(sys.nightActivation, 0);
  assert.equal(sys.visibleDrawCalls, 0);

  mod.dispose();
});

test('11. 140m XZ distance culling at Chamsari-gil activates alley string lights and culls distant Minju/campus layers', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.env.night = 1.0;
  h.camera.position.set(-412, 16, 410); // center of 참살이길

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(sys.cullDistanceM, CULL_DISTANCE_M);
  assert.equal(sys.cullDistanceM, 140);

  assert.ok(sys.activeWireInstances > 0, 'Chamsari catenary wires must be active within 140m');
  assert.ok(sys.activeStringBulbs > 80, `expected >80 nearby Chamsari/Kodae-ap bulbs, got ${sys.activeStringBulbs}`);
  assert.ok(sys.activeFairyHalos > 0, 'Chamsari fairy halos must be active');

  // Minju Plaza (~430m away) and Main Gate/Main Hall (~500m away) must be completely culled
  assert.equal(sys.activeStageBulbs, 0, 'Minju stage bulbs (>300m away) must be culled');
  assert.equal(sys.activeStagePanels, 0, 'Minju stage panels (>300m away) must be culled');
  assert.equal(sys.activeStreetlampHalos, 0, 'Campus streetlamp halos (>400m away) must be culled');
  assert.equal(sys.visibleDrawCalls, 3, 'only wires, string bulbs, and fairy halos should draw at Chamsari-gil');

  mod.dispose();
});

test('12. 140m XZ distance culling at Minju Plaza activates stage festoons & panels and culls Chamsari string lights', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.env.night = 1.0;
  h.camera.position.set(MINJU_STAGE_SITE.x, 14, MINJU_STAGE_SITE.z);

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(sys.activeStageBulbs, 30);
  assert.equal(sys.activeStagePanels, 5);
  assert.ok(sys.activeWireInstances > 0, 'stage poles and festoon wires must be visible');
  assert.equal(sys.activeStringBulbs, 0, 'Chamsari/Kodae-ap string lights (>300m away) must be culled');
  assert.ok(sys.visibleDrawCalls <= MAX_DRAW_CALLS);

  mod.dispose();
});

test('13. 140m XZ distance culling along 정문·인촌기념관 pedestrian axis and total cull beyond 140m from all zones', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.env.night = 1.0;

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  // Camera at 정문 (0, 0): Main Gate & Central Plaza halos visible, Inchon Hall (>260m away) culled
  h.camera.position.set(0, 12, 0);
  mod.frame!.stream!({ frameDt: 0, alpha: 1, tick: 1 });
  const gateHalos = sys.activeStreetlampHalos;
  assert.ok(gateHalos >= 10 && gateHalos < STREETLAMP_HALO_SITES.length, `expected partial halo set at Main Gate, got ${gateHalos}`);

  // Camera at 인촌기념관 (-275, -120): Inchon & Main Hall halos visible, Main Gate (>280m away) culled
  h.camera.position.set(-275, 25, -120);
  mod.frame!.stream!({ frameDt: 0, alpha: 1, tick: 2 });
  const inchonHalos = sys.activeStreetlampHalos;
  assert.ok(inchonHalos >= 8 && inchonHalos < STREETLAMP_HALO_SITES.length, `expected partial halo set at Inchon Hall, got ${inchonHalos}`);

  // Camera far away (900, 20, 900): strictly 0 visible draw calls even at full night
  h.camera.position.set(900, 20, 900);
  mod.frame!.stream!({ frameDt: 0, alpha: 1, tick: 3 });
  assert.equal(sys.visibleDrawCalls, 0, 'visibleDrawCalls must be 0 when camera is >140m from all zones');
  assert.equal(sys.root.visible, false);

  mod.dispose();
});

test('14. streetlamp halos billboard cleanly toward camera orientation without non-finite transforms', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.env.night = 1.0;
  h.camera.position.set(-130, 14, -110);
  h.camera.lookAt(-145, 14, -124);
  h.camera.updateMatrixWorld();

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  const haloMesh = sys.root.getObjectByName('night_campus.streetlamp_halos') as InstancedMesh;
  assert.ok(haloMesh && haloMesh.count > 0);
  const m1 = new Matrix4();
  haloMesh.getMatrixAt(0, m1);

  // Rotate camera and update
  h.camera.lookAt(-100, 14, -90);
  h.camera.updateMatrixWorld();
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  const m2 = new Matrix4();
  haloMesh.getMatrixAt(0, m2);

  let diff = 0;
  for (let i = 0; i < 16; i++) {
    assert.ok(Number.isFinite(m2.elements[i]!));
    diff += Math.abs(m2.elements[i]! - m1.elements[i]!);
  }
  assert.ok(diff > 1e-3, 'billboarded halo matrix must follow camera orientation');

  mod.dispose();
});

test('15. animation shimmer, rain boost, and reset() remain bounded and deterministic', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.camera.position.set(MINJU_STAGE_SITE.x, 12, MINJU_STAGE_SITE.z);
  h.env.night = 1.0;
  h.env.rain = 0.8;

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  for (let t = 0; t < 20; t++) {
    mod.frame!.animate!({ frameDt: 0.05, alpha: 1, tick: t });
  }
  assert.equal(sys.stats.disposed, false);
  assert.ok(sys.stats.visibleDrawCalls > 0 && sys.stats.visibleDrawCalls <= MAX_DRAW_CALLS);

  mod.reset?.(42);
  assert.equal(sys.activeStageBulbs, 30);

  mod.dispose();
});

test('16. complete idempotent dispose() releases all 6 geometries, 6 materials, 6 InstancedMeshes, and scene root', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  h.env.night = 1.0;
  h.camera.position.set(-412, 16, 420);

  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  const seenGeos = new Set<object>();
  const seenMats = new Set<object>();
  const seenInst = new Set<object>();
  const disposedGeos = new Set<object>();
  const disposedMats = new Set<object>();
  const disposedInst = new Set<object>();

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

  assert.equal(seenInst.size, 6);
  assert.equal(seenGeos.size, 6);
  assert.equal(seenMats.size, 6);

  mod.dispose();

  assert.equal(sys.isDisposed, true);
  assert.equal(mod.system, null);
  assert.equal(sys.visibleDrawCalls, 0);
  assert.equal(h.scene.getObjectByName('night_campus'), undefined);
  assert.equal(disposedInst.size, 6, 'every InstancedMesh must be disposed');
  assert.equal(disposedGeos.size, 6, 'every BufferGeometry must be disposed');
  assert.equal(disposedMats.size, 6, 'every Material must be disposed');

  // Idempotent second dispose + safe post-dispose frame calls
  mod.dispose();
  mod.frame!.stream!({ frameDt: 0, alpha: 1, tick: 99 });
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 99 });
  mod.reset?.(1);
  assert.equal(h.scene.children.length, 0);
});

test('17. src/app/modules.ts wires nightCampus right after campusMonuments', () => {
  const modulesText = readFileSync(new URL('src/app/modules.ts', ROOT_URL), 'utf8');
  assert.ok(
    modulesText.includes("import { createModule as nightCampus } from '../places/night_campus/module.ts';"),
    'src/app/modules.ts must import nightCampus',
  );
  assert.ok(
    /campusMonuments, (?:campusArtSculptures, )?(?:campusBoards, )?(?:campusPosterPillars, )?(?:anamFoodStalls, )?nightCampus,/.test(modulesText),
    'src/app/modules.ts must register nightCampus after campusMonuments in MODULES',
  );
});

test('18. halos stay small, faint and additive, so they never read as milky orbs', async () => {
  const h = createHarness(getRealWorld());
  h.env.night = 1.0;
  h.env.rain = 1.0; // Rain raises the opacity, so this is the strongest a halo ever gets.
  const mod = createNightCampus(h.services);
  await mod.init();
  const sys = mod.system!;

  const { materials } = sys as unknown as { materials: ReturnType<typeof createNightCampusMaterials> };
  const layers = [
    { name: 'night_campus.streetlamp_halos', bundle: materials.streetlampHalos, profile: STREETLAMP_HALO_PROFILE, maxAlpha: 0.18, min: 1.35, max: 2.2, views: [[0, 0], [-140, -110], [-275, -120]] },
    { name: 'night_campus.fairy_glow_halos', bundle: materials.fairyHalos, profile: FAIRY_HALO_PROFILE, maxAlpha: 0.15, min: 1.5, max: 2.0, views: [[-412, 420], [MINJU_STAGE_SITE.x, MINJU_STAGE_SITE.z]] },
  ] as const;

  const m = new Matrix4();
  for (const { name, bundle, profile, maxAlpha, min, max, views } of layers) {
    const mesh = sys.root.getObjectByName(name) as InstancedMesh;
    assert.equal(mesh.material, bundle.material);
    assert.equal(bundle.material.blending, AdditiveBlending, `${name} must add light`);
    assert.equal(bundle.material.depthWrite, false);
    assert.ok(profile.falloff >= 5.5 && profile.falloff <= 6.5, `${name} falloff ${profile.falloff}`);

    for (const [x, z] of views) {
      h.camera.position.set(x, 14, z);
      mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
      assert.ok(mesh.count > 0, `${name} must be drawn near ${x}, ${z}`);
      const alpha = bundle.opacityUniform.value * profile.peakAlpha;
      assert.ok(alpha > 0.05 && alpha <= maxAlpha, `${name} peak alpha ${alpha}`);
      for (let k = 0; k < mesh.count; k++) {
        mesh.getMatrixAt(k, m);
        const width = Math.hypot(m.elements[0]!, m.elements[1]!, m.elements[2]!);
        assert.ok(width >= min - 1e-4 && width <= max + 1e-4, `${name}[${k}] is ${width.toFixed(2)} m wide`);
      }
    }
  }
  mod.dispose();
});

test('19. the 30 halo ids stay as campus_skies refers to them', () => {
  const ids = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, i) => `halo_${prefix}_0${i + 1}`);
  assert.deepEqual(STREETLAMP_HALO_SITES.map((s) => s.id), [...ids('gate', 6), ...ids('cp', 8), ...ids('mh', 8), ...ids('ic', 8)]);
});
