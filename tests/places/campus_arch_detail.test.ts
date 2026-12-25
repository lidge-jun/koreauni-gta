import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createRandom } from '../../src/app/random.ts';
import type { EnvironmentPort, Weather } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { createWorld } from '../../src/world/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import {
  MAX_DRAW_CALLS,
  MIN_WALL_OFFSET,
  MODULE_NAME,
  buildCampusPlaques,
  buildGothicDetails,
  buildModernDetails,
  buildNightLighting,
  classifyCampusBuildings,
  computeArchNightFactor,
  createCampusArchDetail,
  createModule,
  pointInRing,
  roadClearanceAt,
} from '../../src/places/campus_arch_detail/index.ts';

const ROOT = new URL('../../', import.meta.url);
const WORLD_PATH = new URL('public/data/world.json', ROOT);
const NAV_PATH = new URL('public/data/nav.bin', ROOT);

interface MutableEnv extends EnvironmentPort {
  clockMinutes: number;
  night: number;
  weather: Weather;
  rain: number;
  wetness: number;
}

let cachedWorld: WorldQuery | null = null;
function getRealWorld(): WorldQuery {
  if (cachedWorld) return cachedWorld;
  assert.ok(existsSync(WORLD_PATH), 'public/data/world.json must exist for campus_arch_detail verification');
  const wf = JSON.parse(readFileSync(WORLD_PATH, 'utf8')) as WorldFile;
  let navBuf: ArrayBuffer;
  if (existsSync(NAV_PATH)) {
    const raw = readFileSync(NAV_PATH);
    navBuf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  } else {
    // Minimal empty nav buffer fallback if nav.bin is absent
    const empty = new Uint32Array([0x56414e4b, 1, 0, 0, 0, 0, 0, 0]);
    navBuf = empty.buffer;
  }
  cachedWorld = createWorld(wf, navBuf);
  return cachedWorld;
}

function createHarness(clockMinutes = 14 * 60, envNight = 0) {
  const world = getRealWorld();
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  camera.position.set(-200, 18, 0);
  camera.updateMatrixWorld();

  const env: MutableEnv = {
    clockMinutes,
    sunDirection: { x: 0.3, y: 0.7, z: 0.4 },
    night: envNight,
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

  const rng = createRandom(20260401);
  const services: Services = {
    world,
    physics: null as unknown as Services['physics'],
    sim: null as unknown as Services['sim'],
    materials: null as unknown as Services['materials'],
    environment: env,
    entities: createEntityStore(),
    events: null as unknown as Services['events'],
    input: null as unknown as Services['input'],
    assets: null as unknown as Services['assets'],
    places: null as unknown as Services['places'],
    quality: null as unknown as Services['quality'],
    save: null as unknown as Services['save'],
    hud: null as unknown as Services['hud'],
    scene,
    camera,
    random: (stream: string) => rng.stream(stream),
  };

  return { world, scene, camera, env, services };
}

test('1. matches KNOWN_CAMPUS buildings from world.json across gothic, brick, and modern idioms', () => {
  const world = getRealWorld();
  const matched = classifyCampusBuildings(world);

  assert.ok(matched.length >= 85 && matched.length <= 110, `expected 85..110 matched campus buildings, got ${matched.length}`);
  const gothic = matched.filter((b) => b.idiom === 'gothic');
  const brick = matched.filter((b) => b.idiom === 'brick');
  const modern = matched.filter((b) => b.idiom === 'modern');

  assert.ok(gothic.length >= 8, `expected >= 8 gothic halls, got ${gothic.length}`);
  assert.ok(brick.length >= 10, `expected >= 10 brick halls, got ${brick.length}`);
  assert.ok(modern.length >= 60, `expected >= 60 modern halls, got ${modern.length}`);

  const ids = new Set(matched.map((b) => b.id));
  // Key iconic Korea University halls must be matched
  for (const expectedId of ['469055520', '532160255', '332096195', '471318175', '448707900', '26628705', '26628706', '448717746']) {
    assert.ok(ids.has(expectedId), `expected iconic campus building ${expectedId} to be matched`);
  }
});

test('2. strictly excludes all PLACE_BUILDING_IDS and place-owned buildings (0 duplicates)', async () => {
  const { services } = createHarness();
  const placeSet = new Set(PLACE_BUILDING_IDS);
  const mod = createCampusArchDetail(services);
  await mod.init();

  const { controller } = mod;
  for (const b of controller.matchedBuildings) {
    assert.equal(placeSet.has(b.id), false, `matched building ${b.id} overlaps PLACE_BUILDING_IDS`);
    assert.notEqual(b.info.owner, 'place', `matched building ${b.id} has owner==='place'`);
  }
  for (const rec of controller.instanceRecords) {
    assert.equal(placeSet.has(rec.buildingId), false, `instance belongs to PLACE_BUILDING_IDS: ${rec.buildingId}`);
  }
  for (const p of controller.plaques) {
    assert.equal(placeSet.has(p.buildingId), false, `plaque belongs to PLACE_BUILDING_IDS: ${p.buildingId}`);
  }

  mod.dispose();
});

test('3. gothic stonework generates quoins, cornices/stringcourses, porch pilasters, battlements, and iron accents', () => {
  const world = getRealWorld();
  const buildings = classifyCampusBuildings(world);
  const gothic = buildGothicDetails(buildings, world);

  assert.ok(gothic.quoins.length >= 200, `expected >= 200 corner quoin blocks, got ${gothic.quoins.length}`);
  assert.ok(gothic.corniceStringcourse.length >= 80, `expected >= 80 cornice/stringcourse elements, got ${gothic.corniceStringcourse.length}`);
  assert.ok(gothic.porchPilasters.length >= 30, `expected >= 30 porch pilaster/balustrade elements, got ${gothic.porchPilasters.length}`);
  assert.ok(gothic.battlements.length >= 60, `expected >= 60 battlement/pinnacle elements, got ${gothic.battlements.length}`);
  assert.ok(gothic.ironAccents.length >= 20, `expected >= 20 gothic iron accents, got ${gothic.ironAccents.length}`);
});

test('4. modern & brick layer generates vertical louvers, 1F glass canopies + struts, and rooftop equipment', () => {
  const world = getRealWorld();
  const buildings = classifyCampusBuildings(world);
  const modern = buildModernDetails(buildings, world);

  assert.ok(modern.louvers.length >= 400, `expected >= 400 vertical facade louvers, got ${modern.louvers.length}`);
  assert.ok(modern.brickTrim.length >= 150, `expected >= 150 brick/stone trim elements, got ${modern.brickTrim.length}`);
  assert.ok(modern.canopyFrame.length >= 100, `expected >= 100 entrance canopy frame/strut elements, got ${modern.canopyFrame.length}`);
  assert.ok(modern.canopyGlass.length >= 25, `expected >= 25 entrance canopy glass panels, got ${modern.canopyGlass.length}`);
  assert.ok(modern.parapetCap.length >= 200, `expected >= 200 parapet coping caps, got ${modern.parapetCap.length}`);
  assert.ok(modern.mechBoxes.length >= 30, `expected >= 30 rooftop mechanical louver boxes, got ${modern.mechBoxes.length}`);
  assert.ok(modern.solarPanels.length >= 80, `expected >= 80 south-facing rooftop solar panels, got ${modern.solarPanels.length}`);
  assert.ok(modern.solarMounts.length >= 300, `expected >= 300 solar mounts & roof guardrails, got ${modern.solarMounts.length}`);
});

test('5. rooftop mechanical boxes and solar panels stay strictly inside their building roof polygon at roofY', () => {
  const world = getRealWorld();
  const buildings = classifyCampusBuildings(world);
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const modern = buildModernDetails(buildings, world);

  for (const box of modern.mechBoxes) {
    const b = byId.get(box.buildingId)!;
    assert.ok(pointInRing(box.worldX, box.worldZ, b.ring), `mech box outside roof ring of ${b.id}`);
    for (const h of b.holes) {
      assert.equal(pointInRing(box.worldX, box.worldZ, h), false, `mech box inside roof hole of ${b.id}`);
    }
    assert.ok(Math.abs(box.minY - b.roofY) < 0.05, `mech box base ${box.minY} not seated on roofY ${b.roofY}`);
  }

  for (const panel of modern.solarPanels) {
    const b = byId.get(panel.buildingId)!;
    assert.ok(pointInRing(panel.worldX, panel.worldZ, b.ring), `solar panel outside roof ring of ${b.id}`);
    for (const h of b.holes) {
      assert.equal(pointInRing(panel.worldX, panel.worldZ, h), false, `solar panel inside roof hole of ${b.id}`);
    }
    assert.ok(panel.minY >= b.roofY && panel.minY <= b.roofY + 1.0, `solar panel height ${panel.minY} misaligned with roofY ${b.roofY}`);
  }
});

test('6. building name plaques pack all named buildings into 1 single atlas draw call with valid UVs', () => {
  const world = getRealWorld();
  const buildings = classifyCampusBuildings(world);
  const plaques = buildCampusPlaques(buildings);

  assert.ok(plaques.placements.length >= 50, `expected >= 50 named building plaques, got ${plaques.placements.length}`);
  assert.ok(plaques.faceMesh instanceof Mesh, 'plaque faceMesh must be a single Mesh');
  assert.ok(plaques.atlasTexture !== null, 'plaque atlasTexture must exist');
  assert.equal(plaques.frameInstances.length, plaques.placements.length);

  const uvAttr = plaques.faceMesh.geometry.getAttribute('uv');
  assert.equal(uvAttr.count, plaques.placements.length * 4);
  for (let i = 0; i < uvAttr.count; i++) {
    const u = uvAttr.getX(i);
    const v = uvAttr.getY(i);
    assert.ok(Number.isFinite(u) && u >= 0 && u <= 1, `invalid plaque UV u=${u}`);
    assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `invalid plaque UV v=${v}`);
  }

  plaques.faceMesh.geometry.dispose();
  plaques.faceMaterial?.dispose();
  plaques.atlasTexture.dispose();
});

test('7. all instances have finite coordinates, right-handed matrices, and valid ground/roof elevation', async () => {
  const { services } = createHarness();
  const mod = createCampusArchDetail(services);
  await mod.init();

  const byId = new Map(mod.controller.matchedBuildings.map((b) => [b.id, b]));
  assert.ok(mod.controller.instanceRecords.length > 1500, 'expected > 1500 architectural detail instances');

  for (const r of mod.controller.instanceRecords) {
    assert.ok(Number.isFinite(r.worldX) && Number.isFinite(r.worldY) && Number.isFinite(r.worldZ), `non-finite position on ${r.buildingId}`);
    assert.ok(Number.isFinite(r.minY) && Number.isFinite(r.maxY) && r.maxY >= r.minY, `invalid vertical span on ${r.buildingId}`);
    for (const e of r.matrix.elements) {
      assert.ok(Number.isFinite(e), `non-finite matrix element on ${r.buildingId}`);
    }
    const det = r.matrix.determinant();
    assert.ok(det > 0, `expected positive determinant (right-handed non-degenerate matrix), got ${det} on ${r.buildingId}`);

    const b = byId.get(r.buildingId)!;
    assert.ok(
      r.minY >= b.baseY - 2.0 && r.maxY <= b.parapetTopY + 4.0,
      `instance elevation [${r.minY.toFixed(2)}, ${r.maxY.toFixed(2)}] out of building envelope [${b.baseY.toFixed(2)}, ${b.parapetTopY.toFixed(2)}] for ${b.id}`,
    );
  }

  mod.dispose();
});

test('8. all wall-mounted instances enforce z-fighting minimum outward offset (>= 0.04m)', async () => {
  const { services } = createHarness();
  const mod = createCampusArchDetail(services);
  await mod.init();

  let wallMountedCount = 0;
  for (const r of mod.controller.instanceRecords) {
    if (r.wallOffset !== undefined) {
      wallMountedCount++;
      assert.ok(
        r.wallOffset >= MIN_WALL_OFFSET - 1e-6,
        `wall-mounted element on ${r.buildingId} has wallOffset=${r.wallOffset} < ${MIN_WALL_OFFSET}`,
      );
    }
  }
  assert.ok(wallMountedCount > 1000, `expected > 1000 wall-mounted elements, got ${wallMountedCount}`);

  for (const p of mod.controller.plaques) {
    assert.ok(p.wallOffset >= MIN_WALL_OFFSET, `plaque on ${p.buildingId} has wallOffset=${p.wallOffset}`);
  }

  mod.dispose();
});

test('9. ground-level entrance pilasters, balustrades, and canopies do not encroach on drivable roadways', () => {
  const world = getRealWorld();
  const buildings = classifyCampusBuildings(world);
  const gothic = buildGothicDetails(buildings, world);
  const modern = buildModernDetails(buildings, world);

  for (const r of [...gothic.porchPilasters, ...modern.canopyGlass]) {
    const clearance = roadClearanceAt(world, r.worldX, r.worldZ);
    assert.ok(
      clearance >= 0.4,
      `entrance element on ${r.buildingId} encroaches roadway (clearance=${clearance.toFixed(2)}m)`,
    );
  }
});

test('10. total draw calls strictly <= 22, zero PointLights, and valid frustum culling bounds', async () => {
  const { services } = createHarness(21 * 60, 1);
  const mod = createCampusArchDetail(services);
  await mod.init();

  const stats = mod.controller.stats();
  assert.ok(stats.totalDrawCalls > 0 && stats.totalDrawCalls <= MAX_DRAW_CALLS, `draw calls ${stats.totalDrawCalls} must be in 1..${MAX_DRAW_CALLS}`);
  assert.ok(stats.visibleDrawCalls <= MAX_DRAW_CALLS, `visible draw calls ${stats.visibleDrawCalls} exceeds ${MAX_DRAW_CALLS}`);
  assert.equal(stats.pointLightCount, 0, 'module must not spawn PointLights');

  mod.controller.root.traverse((obj) => {
    if (obj instanceof Mesh) {
      assert.equal(obj.frustumCulled, true, `mesh ${obj.name} must have frustumCulled=true`);
      const bs = obj instanceof InstancedMesh ? obj.boundingSphere : obj.geometry.boundingSphere;
      assert.ok(bs !== null && Number.isFinite(bs.radius) && bs.radius > 0, `mesh ${obj.name} must have a finite boundingSphere`);
    }
  });

  mod.dispose();
});

test('11. camera-distance spatial culling in stream() culls distant campus layers and restores near campus', async () => {
  const { services, camera } = createHarness(21 * 60, 1);
  const mod = createCampusArchDetail(services);
  await mod.init();

  // Near central Korea University campus (서관 / 우당교양관 / 법학관 zone)
  camera.position.set(-180, 15, -60);
  mod.frame!.stream!({ frameDt: 0.016, alpha: 0, tick: 1 });
  const nearStats = mod.controller.stats();
  assert.ok(nearStats.visibleInstances > 200, `expected > 200 visible instances near campus, got ${nearStats.visibleInstances}`);
  assert.ok(nearStats.visibleDrawCalls <= MAX_DRAW_CALLS);

  // Move camera far outside campus
  camera.position.set(4000, 15, 4000);
  mod.frame!.stream!({ frameDt: 0.016, alpha: 0, tick: 2 });
  const farStats = mod.controller.stats();
  assert.equal(farStats.visibleInstances, 0, `expected 0 visible instances at 4000m away, got ${farStats.visibleInstances}`);

  // Move back into Science Campus (공학관 / 정운오IT교양관 zone)
  camera.position.set(-650, 15, 450);
  mod.frame!.stream!({ frameDt: 0.016, alpha: 0, tick: 3 });
  const sciStats = mod.controller.stats();
  assert.ok(sciStats.visibleInstances > 200, `expected > 200 visible instances in Science Campus, got ${sciStats.visibleInstances}`);

  mod.dispose();
});

test('12. night architectural lighting follows 18:30~06:00 smooth fade schedule and toggles uplight glow cleanly', async () => {
  assert.equal(computeArchNightFactor(13 * 60, 0), 0);
  assert.equal(computeArchNightFactor(18 * 60, 0), 0);
  const duskMid = computeArchNightFactor(18 * 60 + 30, 0);
  assert.ok(duskMid > 0.4 && duskMid < 0.6, `expected smooth 18:30 ramp around 0.5, got ${duskMid}`);
  assert.equal(computeArchNightFactor(19 * 60, 0), 1);
  assert.equal(computeArchNightFactor(23 * 60, 0), 1);
  assert.equal(computeArchNightFactor(3 * 60, 0), 1);
  const dawnMid = computeArchNightFactor(6 * 60, 0);
  assert.ok(dawnMid > 0.4 && dawnMid < 0.6, `expected smooth 06:00 fade around 0.5, got ${dawnMid}`);
  assert.equal(computeArchNightFactor(6 * 60 + 30, 0), 0);

  const { services, env } = createHarness(14 * 60, 0);
  const mod = createCampusArchDetail(services);
  await mod.init();

  const uplightMesh = mod.controller.root.getObjectByName(`${MODULE_NAME}.uplight_wash`) as InstancedMesh;
  assert.ok(uplightMesh instanceof InstancedMesh, 'uplight_wash InstancedMesh must exist');
  assert.equal(mod.controller.nightFactor, 0);
  assert.equal(uplightMesh.visible, false, 'uplight wash should be hidden during daytime');

  // Transition to evening 21:00 and animate smooth fade-in
  env.setClock(21 * 60);
  mod.frame!.animate!({ frameDt: 0.1, alpha: 0, tick: 1 });
  const midStep = mod.controller.nightFactor;
  assert.ok(midStep > 0.1 && midStep < 0.9, `expected smooth fade intermediate value, got ${midStep}`);
  assert.equal(uplightMesh.visible, true, 'uplight wash must become visible as night fades in');

  for (let i = 0; i < 20; i++) {
    mod.frame!.animate!({ frameDt: 0.25, alpha: 0, tick: 2 + i });
  }
  assert.ok(mod.controller.nightFactor > 0.98, `expected full night factor ~1.0, got ${mod.controller.nightFactor}`);

  // Transition back to morning 09:00 and fade out
  env.setClock(9 * 60);
  env.night = 0;
  for (let i = 0; i < 25; i++) {
    mod.frame!.animate!({ frameDt: 0.25, alpha: 0, tick: 30 + i });
  }
  assert.equal(mod.controller.nightFactor, 0);
  assert.equal(uplightMesh.visible, false, 'uplight wash must hide again by morning');

  mod.dispose();
});

test('13. dispose() frees every geometry, material, texture, and scene node with zero leaks', async () => {
  const { services, scene } = createHarness(21 * 60, 1);
  const mod = createCampusArchDetail(services);
  await mod.init();

  const trackedGeos = new Set<{ dispose(): void }>();
  const trackedMats = new Set<{ dispose(): void }>();
  const trackedTex = new Set<{ dispose(): void }>();
  let geoDisposes = 0;
  let matDisposes = 0;
  let texDisposes = 0;

  mod.controller.root.traverse((obj) => {
    if (obj instanceof Mesh) {
      if (!trackedGeos.has(obj.geometry)) {
        trackedGeos.add(obj.geometry);
        const orig = obj.geometry.dispose.bind(obj.geometry);
        obj.geometry.dispose = () => {
          geoDisposes++;
          orig();
        };
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!trackedMats.has(m)) {
          trackedMats.add(m);
          const orig = m.dispose.bind(m);
          m.dispose = () => {
            matDisposes++;
            orig();
          };
          const maybeMap = (m as { map?: { dispose(): void } | null }).map;
          if (maybeMap && !trackedTex.has(maybeMap)) {
            trackedTex.add(maybeMap);
            const origTex = maybeMap.dispose.bind(maybeMap);
            maybeMap.dispose = () => {
              texDisposes++;
              origTex();
            };
          }
        }
      }
    }
  });

  assert.ok(trackedGeos.size >= 2, 'expected >= 2 geometries');
  assert.ok(trackedMats.size >= 10, 'expected >= 10 materials');
  assert.ok(trackedTex.size >= 3, 'expected >= 3 procedural textures (solar, mech louver, plaque atlas)');
  assert.ok(scene.children.includes(mod.controller.root), 'root must be attached to scene before dispose');

  mod.dispose();

  assert.equal(mod.controller.isDisposed, true);
  assert.equal(scene.children.includes(mod.controller.root), false, 'root must be removed from scene on dispose');
  assert.equal(mod.controller.root.children.length, 0, 'root must have 0 children after dispose');
  assert.equal(geoDisposes, trackedGeos.size, `expected all ${trackedGeos.size} geometries disposed, got ${geoDisposes}`);
  assert.equal(matDisposes, trackedMats.size, `expected all ${trackedMats.size} materials disposed, got ${matDisposes}`);
  assert.equal(texDisposes, trackedTex.size, `expected all ${trackedTex.size} textures disposed, got ${texDisposes}`);

  // Double dispose must be safe and idempotent
  assert.doesNotThrow(() => mod.dispose());
});

test('14. createModule factory adheres to GameModule contract, leaves src/city untouched, and wiring patch is valid', async () => {
  const { services } = createHarness();
  const gm = createModule(services);
  assert.equal(gm.name, MODULE_NAME);
  await gm.init();
  gm.frame?.stream?.({ frameDt: 0.016, alpha: 0, tick: 1 });
  gm.frame?.animate?.({ frameDt: 0.016, alpha: 0, tick: 1 });
  gm.dispose();

  // Verify lighting instances directly too
  const lighting = buildNightLighting(classifyCampusBuildings(services.world));
  assert.ok(lighting.sconceBodies.length >= 100);
  assert.ok(lighting.sconceGlobes.length >= 100);
  assert.ok(lighting.uplightWashes.length >= 100);

  // Verify src/city/ has zero modifications (preserving 18/18 baked lightmap signatures)
  const repoRoot = new URL('../../', import.meta.url).pathname;
  const cityDiff = execFileSync('git', ['diff', '--', 'src/city/'], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(cityDiff.trim(), '', 'src/city/ must not be modified');

  // Verify campusArchDetail is wired into src/app/modules.ts
  const modulesSrc = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  assert.ok(modulesSrc.includes("from '../places/campus_arch_detail/module.ts'"), 'campusArchDetail import must be wired');
  assert.ok(modulesSrc.includes('campusArchDetail'), 'campusArchDetail must be registered in MODULES');
});
