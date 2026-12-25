import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, PerspectiveCamera, Scene } from 'three/webgpu';
import type { EnvironmentPort, Weather } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { createWorld } from '../../src/world/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import {
  MAX_DRAW_CALLS,
  MIN_SIDEWALK_PASSAGE,
  OGEORI_CHAMSARI_BOX,
  ROAD_SAFETY_MARGIN,
  WorldClearanceIndex,
  createLandmarkCraft,
  createModule,
} from '../../src/places/landmark_craft/module.ts';
import {
  orientedBoxSamplePoints,
  pointInOgeoriChamsariBox,
  pointInRing,
} from '../../src/places/landmark_craft/clearance.ts';
import {
  ATLAS_CELLS,
  KU_CRIMSON_HEX,
  LINE6_OCHRE_HEX,
  atlasCellShift,
  createAwningStripeTexture,
  createSignageAtlasTexture,
  subwayExitCell,
} from '../../src/places/landmark_craft/signage_atlas.ts';

const ROOT_URL = new URL('../../', import.meta.url);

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
  const worldPath = new URL('public/data/world.json', ROOT_URL);
  const navPath = new URL('public/data/nav.bin', ROOT_URL);
  assert.ok(existsSync(worldPath), 'public/data/world.json must exist for landmark_craft tests');
  const worldFile = JSON.parse(readFileSync(worldPath, 'utf8')) as WorldFile;
  const navBuf = existsSync(navPath)
    ? (() => {
        const b = readFileSync(navPath);
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      })()
    : new ArrayBuffer(0);
  cachedWorld = createWorld(worldFile, navBuf);
  return cachedWorld;
}

function createHarness(world: WorldQuery) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  const env: MutableEnv = {
    clockMinutes: 14 * 60,
    sunDirection: { x: 0.3, y: 0.8, z: 0.4 },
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

  let physicsCalls = 0;
  const physicsProxy = new Proxy(
    {},
    {
      get() {
        physicsCalls++;
        return () => {
          physicsCalls++;
        };
      },
    },
  );

  const services = {
    world,
    scene,
    camera,
    environment: env,
    physics: physicsProxy,
  } as unknown as Services;

  return {
    services,
    scene,
    env,
    get physicsCalls() {
      return physicsCalls;
    },
  };
}

test('1. module registers cleanly as landmark_craft with zero physics colliders', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createModule(h.services);
  assert.equal(mod.name, 'landmark_craft');
  await mod.init();

  const root = h.scene.getObjectByName('landmark_craft');
  assert.ok(root, 'landmark_craft root group must be attached to scene');
  assert.equal(h.physicsCalls, 0, 'landmark_craft must create zero physics colliders');

  mod.dispose();
});

test('2. places all 10 Seoul Metro Line 6 exits (Anam 1-4 & Korea Univ 1-6) with identity colors', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(LINE6_OCHRE_HEX, '#CD7C2F');
  assert.equal(KU_CRIMSON_HEX, '#862633');

  const anamExits = sys.subwayExits.filter((e) => e.station === 'anam').map((e) => e.exitNumber).sort();
  const kuExits = sys.subwayExits.filter((e) => e.station === 'korea_univ').map((e) => e.exitNumber).sort();
  assert.deepEqual(anamExits, [1, 2, 3, 4], 'must place Anam Station exits 1-4');
  assert.deepEqual(kuExits, [1, 2, 3, 4, 5, 6], 'must place Korea Univ Station exits 1-6');
  assert.equal(sys.subwayExits.length, 10);

  for (const e of sys.subwayExits) {
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.z), `finite coords for ${e.id}`);
    assert.ok(Math.hypot(e.x - e.rawX, e.z - e.rawZ) <= 18.5, `${e.id} stayed near real OSM station exit`);
  }

  mod.dispose();
});

test('3. campus plaza craft dresses all 7 core KU landmark axes with all 4 architectural elements', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  const zones = new Set(sys.plazaItems.map((p) => p.zone));
  for (const expected of ['main_gate', 'central_plaza', 'main_hall', 'minju_plaza', 'inchon', 'central_lib', 'lg_posco']) {
    assert.ok(zones.has(expected), `expected campus plaza craft in zone ${expected}`);
  }

  const kinds = new Set(sys.plazaItems.map((p) => p.kind));
  for (const expected of ['granite_planter', 'wayfinding_stone', 'ku_banner', 'ground_light'] as const) {
    assert.ok(kinds.has(expected), `expected plaza element kind ${expected}`);
  }
  assert.ok(sys.plazaItems.length >= 40, `expected rich campus plaza craft, got ${sys.plazaItems.length}`);

  mod.dispose();
});

test('4. plaza craft never overlaps PLACE_BUILDING_IDS, world buildings, terrain holes, or water', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;
  const clearance = new WorldClearanceIndex(world);
  const placeSet = new Set(PLACE_BUILDING_IDS);

  for (const p of sys.plazaItems) {
    assert.ok(p.minBuildingDist >= 1.5, `${p.id} building dist ${p.minBuildingDist} < 1.5m`);
    assert.equal(clearance.boxInHole(p.x, p.z, p.halfW, p.halfD, p.yaw, 0.2), false, `${p.id} overlaps terrain hole`);
    const g = world.ground(p.x, p.z);
    assert.ok(g && g.surface !== 'water' && g.surface !== 'indoor', `${p.id} must stand on outdoor dry ground`);

    for (const [px, pz] of orientedBoxSamplePoints(p.x, p.z, p.halfW, p.halfD, p.yaw)) {
      const b = world.buildingAt(px, pz);
      if (b) {
        assert.equal(placeSet.has(b.id), false, `${p.id} overlapped PLACE_BUILDING_ID ${b.id}`);
        assert.fail(`${p.id} corner (${px.toFixed(1)}, ${pz.toFixed(1)}) hit building ${b.id}`);
      }
    }
  }

  mod.dispose();
});

test('5. shop facades cover all 4 Anam commercial districts on non-campus city buildings with 0.08..0.95m protrusion', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;
  const placeSet = new Set(PLACE_BUILDING_IDS);

  const districts = new Set(sys.shopFacadeItems.map((f) => f.district));
  for (const d of ['chamsari', 'anam_ogeori', 'godae_front', 'beophu'] as const) {
    assert.ok(districts.has(d), `expected commercial facade craft in ${d}`);
  }

  const kinds = new Set(sys.shopFacadeItems.map((f) => f.kind));
  for (const k of ['awning', 'window_railing', 'ac_unit', 'sign_bracket', 'roof_parapet', 'roof_tank'] as const) {
    assert.ok(kinds.has(k), `expected shop facade kind ${k}`);
  }

  for (const f of sys.shopFacadeItems) {
    assert.equal(placeSet.has(f.buildingId), false, `${f.id} must not attach to PLACE_BUILDING_IDS`);
    if (f.kind !== 'roof_parapet' && f.kind !== 'roof_tank') {
      assert.ok(
        f.protrusion >= 0.08 && f.protrusion <= 0.95,
        `${f.id} protrusion ${f.protrusion}m outside [0.08, 0.95]`,
      );
    }
  }

  mod.dispose();
});

test('6. every single InstancedMesh matrix and placement coordinate is strictly finite (zero NaN/Infinity)', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  const m = new Matrix4();
  let totalInstances = 0;
  sys.root.traverse((obj) => {
    if (!(obj instanceof InstancedMesh)) return;
    assert.ok(obj.count > 0, `${obj.name} has positive instance count`);
    for (let i = 0; i < obj.count; i++) {
      obj.getMatrixAt(i, m);
      for (let k = 0; k < 16; k++) {
        assert.ok(Number.isFinite(m.elements[k]!), `${obj.name}[${i}] matrix element ${k} is not finite`);
      }
      totalInstances++;
    }
  });
  assert.ok(totalInstances > 500, `expected rich instance population, got ${totalInstances}`);

  mod.dispose();
});

test('7. zero drivable roadway encroachment: every corner of every placement maintains roadEdge >= 1.2m', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;
  const independentIndex = new WorldClearanceIndex(world);

  for (const e of sys.subwayExits) {
    const edge = independentIndex.boxRoadEdgeDistance(e.x, e.z, e.halfW, e.halfD, e.yaw);
    assert.ok(edge >= ROAD_SAFETY_MARGIN - 1e-6, `subway ${e.id} violates 1.2m road margin: ${edge.toFixed(3)}m`);
  }
  for (const p of sys.plazaItems) {
    const edge = independentIndex.boxRoadEdgeDistance(p.x, p.z, p.halfW, p.halfD, p.yaw);
    assert.ok(edge >= ROAD_SAFETY_MARGIN - 1e-6, `plaza ${p.id} violates 1.2m road margin: ${edge.toFixed(3)}m`);
  }
  for (const f of sys.shopFacadeItems) {
    const edge = independentIndex.boxRoadEdgeDistance(f.centerX, f.centerZ, f.halfW, f.halfD, f.yaw);
    assert.ok(edge >= ROAD_SAFETY_MARGIN - 1e-6, `shop ${f.id} violates 1.2m road margin: ${edge.toFixed(3)}m`);
  }

  mod.dispose();
});

test('8. Wave-2 critical Anam Ogeori -> Chamsari entrance box (-425..-395, 570..620) has strictly 0 encroachments', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.deepEqual(OGEORI_CHAMSARI_BOX, { minX: -425, maxX: -395, minZ: 570, maxZ: 620 });

  let violations = 0;
  const checkBox = (cx: number, cz: number, hw: number, hd: number, yaw: number) => {
    for (const [px, pz] of orientedBoxSamplePoints(cx, cz, hw, hd, yaw)) {
      if (pointInOgeoriChamsariBox(px, pz)) violations++;
    }
  };

  for (const e of sys.subwayExits) checkBox(e.x, e.z, e.halfW, e.halfD, e.yaw);
  for (const p of sys.plazaItems) checkBox(p.x, p.z, p.halfW, p.halfD, p.yaw);
  for (const f of sys.shopFacadeItems) checkBox(f.centerX, f.centerZ, f.halfW, f.halfD, f.yaw);

  assert.equal(violations, 0, 'Anam Ogeori -> Chamsari entrance zone must have zero encroachments');

  mod.dispose();
});

test('9. every placed architectural element preserves >= 1.8m unobstructed pedestrian sidewalk passage', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  for (const e of sys.subwayExits) {
    assert.ok(e.sidewalkPassage >= MIN_SIDEWALK_PASSAGE, `${e.id} passage ${e.sidewalkPassage} < 1.8m`);
  }
  for (const p of sys.plazaItems) {
    assert.ok(p.sidewalkPassage >= MIN_SIDEWALK_PASSAGE, `${p.id} passage ${p.sidewalkPassage} < 1.8m`);
  }
  for (const f of sys.shopFacadeItems) {
    assert.ok(f.sidewalkPassage >= MIN_SIDEWALK_PASSAGE, `${f.id} passage ${f.sidewalkPassage} < 1.8m`);
  }

  mod.dispose();
});

test('10. total GPU draw calls strictly <= 20 across all subway, plaza, and shop facade InstancedMeshes', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  const drawCalls = sys.totalDrawCalls();
  assert.ok(drawCalls > 0, 'must create active InstancedMeshes');
  assert.ok(drawCalls <= MAX_DRAW_CALLS, `draw call count ${drawCalls} exceeds budget ${MAX_DRAW_CALLS}`);
  assert.equal(sys.stats().totalDrawCalls, drawCalls);

  mod.dispose();
});

test('11. shared signage atlas maps every subway exit and campus stele to unique UV cells cleanly', () => {
  const seen = new Set<string>();
  for (let n = 1; n <= 4; n++) {
    const cell = subwayExitCell('anam', n);
    const [du, dv] = atlasCellShift(cell);
    const key = `${du.toFixed(3)}_${dv.toFixed(3)}`;
    assert.equal(seen.has(key), false, `duplicate UV shift for anam exit ${n}`);
    seen.add(key);
  }
  for (let n = 1; n <= 6; n++) {
    const cell = subwayExitCell('korea_univ', n);
    const [du, dv] = atlasCellShift(cell);
    const key = `${du.toFixed(3)}_${dv.toFixed(3)}`;
    assert.equal(seen.has(key), false, `duplicate UV shift for korea_univ exit ${n}`);
    seen.add(key);
  }
  for (const cell of [ATLAS_CELLS.plazaGate, ATLAS_CELLS.plazaMainHall, ATLAS_CELLS.plazaInchonLib, ATLAS_CELLS.plazaPosco, ATLAS_CELLS.kuBanner]) {
    const [du, dv] = atlasCellShift(cell);
    const key = `${du.toFixed(3)}_${dv.toFixed(3)}`;
    assert.equal(seen.has(key), false, `duplicate UV shift for plaza cell ${cell}`);
    seen.add(key);
  }

  const atlas = createSignageAtlasTexture();
  const awning = createAwningStripeTexture();
  assert.ok(atlas, 'signage atlas texture created');
  assert.ok(awning, 'awning stripe texture created');
  atlas.dispose();
  awning.dispose();
});

test('12. nighttime lighting toggle smoothly modulates emissive glow from day (0) to night (1)', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  // Daytime
  h.env.night = 0;
  h.env.wetness = 0;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  const dayStrength = sys.nightEmissiveStrength;
  assert.equal(sys.nightFactor, 0);
  assert.ok(dayStrength < 0.1, `day glow should be dim, got ${dayStrength}`);

  // Dusk
  h.env.night = 0.5;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  const duskStrength = sys.nightEmissiveStrength;
  assert.equal(sys.nightFactor, 0.5);
  assert.ok(duskStrength > dayStrength, 'dusk glow must exceed daytime glow');

  // Night
  h.env.night = 1;
  h.env.wetness = 0.8;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 3 });
  const nightStrength = sys.nightEmissiveStrength;
  assert.equal(sys.nightFactor, 1);
  assert.ok(nightStrength > 2.5 && nightStrength > duskStrength, `night glow ${nightStrength} must be strongly lit`);

  // Return to daytime
  h.env.night = 0;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 4 });
  assert.equal(sys.nightEmissiveStrength, dayStrength);

  mod.dispose();
});

test('13. rooftop parapets and cylindrical stainless water tanks sit strictly inside host roof polygons at roofY', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  const roofItems = sys.shopFacadeItems.filter((f) => f.kind === 'roof_parapet' || f.kind === 'roof_tank');
  assert.ok(roofItems.length >= 100, `expected rooftop details across commercial districts, got ${roofItems.length}`);

  const byId = new Map(world.buildings.map((b) => [b.id as string, b]));
  for (const r of roofItems) {
    const bldg = byId.get(r.buildingId);
    assert.ok(bldg, `host building ${r.buildingId} exists`);
    assert.ok(Math.abs(r.y - bldg.roofY) < 1e-4, `${r.id} y=${r.y} must sit on roofY=${bldg.roofY}`);
    assert.equal(pointInRing(r.x, r.z, bldg.ring), true, `${r.id} must sit inside host building roof polygon`);
  }

  mod.dispose();
});

test('14. dispose() releases every InstancedMesh, geometry, material, detaches root, and is idempotent', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  const sys = mod.system!;

  const root = h.scene.getObjectByName('landmark_craft');
  assert.ok(root, 'root group present in scene');

  const seenMeshes = new Set<object>();
  const seenGeos = new Set<object>();
  const seenMats = new Set<object>();
  const disposedMeshes = new Set<object>();
  const disposedGeos = new Set<object>();
  const disposedMats = new Set<object>();

  root.traverse((o) => {
    if (!(o instanceof InstancedMesh)) return;
    seenMeshes.add(o);
    const origMesh = o.dispose.bind(o);
    o.dispose = () => {
      disposedMeshes.add(o);
      origMesh();
    };
    const g = o.geometry;
    if (!seenGeos.has(g)) {
      seenGeos.add(g);
      const origGeo = g.dispose.bind(g);
      g.dispose = () => {
        disposedGeos.add(g);
        origGeo();
      };
    }
    const mat = o.material as { dispose(): void };
    if (!seenMats.has(mat)) {
      seenMats.add(mat);
      const origMat = mat.dispose.bind(mat);
      mat.dispose = () => {
        disposedMats.add(mat);
        origMat();
      };
    }
  });

  assert.ok(seenMeshes.size > 0 && seenMeshes.size <= MAX_DRAW_CALLS);

  mod.dispose();

  assert.equal(sys.isDisposed, true);
  assert.equal(mod.system, null);
  assert.equal(h.scene.getObjectByName('landmark_craft'), undefined, 'root must be detached from scene');
  assert.equal(root.children.length, 0, 'all children must be detached');
  assert.equal(disposedMeshes.size, seenMeshes.size, 'every InstancedMesh must be disposed');
  assert.equal(disposedGeos.size, seenGeos.size, 'every BufferGeometry must be disposed');
  assert.equal(disposedMats.size, seenMats.size, 'every Material must be disposed');

  // Idempotent second dispose + safe frame tick
  mod.dispose();
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 99 });
  assert.equal(h.scene.children.length, 0);
});

test('15. landmarkCraft is wired into src/app/modules.ts and Exit 1 clears opening player spawn', async () => {
  const modulesSrc = readFileSync(new URL('src/app/modules.ts', ROOT_URL), 'utf8');
  assert.ok(modulesSrc.includes("from '../places/landmark_craft/module.ts'"), 'landmarkCraft import must be wired');
  assert.ok(modulesSrc.includes('landmarkCraft'), 'landmarkCraft must be registered in MODULES');

  const h = createHarness(getRealWorld());
  const mod = createLandmarkCraft(h.services);
  await mod.init();
  for (const exit of mod.system!.subwayExits) {
    const dist = Math.hypot(exit.x - 126, exit.z - -165);
    assert.ok(dist >= 5.5, `${exit.id} overlaps opening player spawn (126, -165): dist=${dist.toFixed(2)}m`);
  }
  mod.dispose();
});

test('16. src/city/ remains 100% untouched (preserving 18/18 baked lightmap signatures)', () => {
  const diff = execFileSync('git', ['diff', '--name-only', '--', 'src/city/'], {
    cwd: ROOT_URL,
    encoding: 'utf8',
  }).trim();
  assert.equal(diff, '', `src/city/ must not be modified; found changes: ${diff}`);

  // When full private assets (assets-src/city/shops, fonts, baked index) exist locally, verify 18/18 signatures live
  const bakedIndex = new URL('public/assets/env/baked/index.json', ROOT_URL);
  const sampleFont = new URL('public/assets/city/fonts/NanumGothic-ExtraBold.ttf', ROOT_URL);
  const shopsDir = new URL('assets-src/city/shops/', ROOT_URL);
  if (existsSync(bakedIndex) && existsSync(sampleFont) && existsSync(shopsDir)) {
    const out = execFileSync('node', ['tests/city/signatures.mjs'], {
      cwd: ROOT_URL,
      encoding: 'utf8',
    });
    const lines = out.trim().split('\n').filter(Boolean);
    assert.equal(lines.length, 18, `expected 18 baked chunk signatures, got ${lines.length}`);
    for (const line of lines) {
      assert.ok(line.includes('fits the bake'), `lightmap signature mismatch: ${line}`);
    }
  }
});
