import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  Box3,
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
} from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetPort } from '../../src/contracts/assets.ts';
import type { EnvironmentPort, Weather } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { ColliderSpec, PhysicsPort } from '../../src/contracts/physics.ts';
import type { Surface, WorldQuery } from '../../src/contracts/world.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import {
  WorldClearanceIndex,
  orientedBoxSamplePoints,
} from '../../src/places/landmark_craft/clearance.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { writeNav } from '../../src/world/nav.ts';
import { createWorld } from '../../src/world/world.ts';
import {
  GLB_CULL_DISTANCE,
  MAX_FALLBACK_DRAW_CALLS,
  MODULE_NAME,
  MONUMENT_418_ASSET_ID,
  MONUMENT_418_HEIGHT,
  MONUMENT_418_SITE,
  PHYSICS_OWNER,
  STONE_LANTERN_ASSET_ID,
  STONE_LANTERN_HEIGHT,
  STONE_LANTERN_SITES,
  WAYFINDING_STELE_SITES,
  allCampusMonumentSites,
  buildMonument418Geometries,
  buildStoneLanternGeometries,
  createCampusMonuments,
  createModule,
  createMonumentPlaqueTextures,
  createWayfindingAtlasTextures,
  wayfindingCellUv,
} from '../../src/places/campus_monuments/index.ts';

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

interface RecordedCollider {
  readonly owner: string;
  readonly spec: ColliderSpec;
  readonly p: { x: number; y: number; z: number };
  readonly yaw: number;
  readonly surface: Surface;
}

let cachedWorld: WorldQuery | null = null;

function getRealWorld(): WorldQuery {
  if (cachedWorld) return cachedWorld;
  const worldPath = new URL('public/data/world.json', ROOT_URL);
  const navPath = new URL('public/data/nav.bin', ROOT_URL);
  assert.ok(existsSync(worldPath), 'public/data/world.json must exist for campus_monuments tests');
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

function makeFakeGlb(height: number, withEmissive = true): { gltf: GLTF; mesh: Mesh; mat: MeshStandardMaterial; geo: BoxGeometry } {
  const root = new Group();
  const geo = new BoxGeometry(1.2, height, 1.2);
  // Intentionally center at y = 0 (min.y = -height/2) to verify grounding shifts feet flush to y = 0
  const mat = new MeshStandardMaterial({
    color: 0xbcb7ad,
    emissive: withEmissive ? new Color(0xffb854) : new Color(0x000000),
    emissiveIntensity: withEmissive ? 1.0 : 0.0,
  });
  const mesh = new Mesh(geo, mat);
  root.add(mesh);
  return { gltf: { scene: root } as unknown as GLTF, mesh, mat, geo };
}

interface HarnessOptions {
  readonly assets?: Partial<AssetPort>;
}

function createHarness(world: WorldQuery, opts: HarnessOptions = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  camera.position.set(MONUMENT_418_SITE.x, 12, MONUMENT_418_SITE.z);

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

  const addedColliders: RecordedCollider[] = [];
  const removedOwners: string[] = [];
  let nextHandle = 1;
  const physics: Partial<PhysicsPort> = {
    addStatic(owner, spec, p, yaw, surface) {
      addedColliders.push({ owner, spec, p: { ...p }, yaw, surface });
      return nextHandle++;
    },
    removeOwner(owner) {
      removedOwners.push(owner);
    },
  };

  const releasedAssets: string[] = [];
  const defaultAssets: AssetPort = {
    entry(id) {
      throw new Error(`unexpected entry(${id})`);
    },
    has: () => false,
    all: () => [],
    load<T>(): Promise<T> {
      return Promise.reject(new Error('not configured'));
    },
    release(id) {
      releasedAssets.push(id);
    },
    ...opts.assets,
  };

  const services = {
    world,
    scene,
    camera,
    environment: env,
    physics: physics as PhysicsPort,
    assets: defaultAssets,
  } as unknown as Services;

  return {
    services,
    scene,
    camera,
    env,
    addedColliders,
    removedOwners,
    releasedAssets,
  };
}

test('1. registers cleanly as independent GameModule campus_monuments with idempotent init', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createModule(h.services);
  assert.equal(mod.name, MODULE_NAME);
  assert.equal(mod.name, 'campus_monuments');

  await mod.init();
  await mod.init(); // idempotent second init must not duplicate scene groups

  const root = h.scene.getObjectByName('campus_monuments');
  assert.ok(root, 'campus_monuments root group must be attached to scene');
  assert.equal(h.scene.children.filter((c) => c.name === 'campus_monuments').length, 1);

  mod.dispose();
});

test('2. 4.18 기념탑 real world.json validation: outdoor dry ground, outside buildings, road >= 3m, existing spots >= 4m', () => {
  const world = getRealWorld();
  const idx = new WorldClearanceIndex(world);
  const m = MONUMENT_418_SITE;

  // Grounded on solid dry outdoor surface, outside terrain holes
  assert.equal(idx.boxInHole(m.x, m.z, m.halfW, m.halfD, m.yaw, 0.35), false, '4.18 monument must not overlap any terrain hole');
  const g = world.ground(m.x, m.z);
  assert.ok(g && Number.isFinite(g.y), '4.18 monument must stand on finite ground');
  assert.notEqual(g.surface, 'water', '4.18 monument must not stand on water');
  assert.notEqual(g.surface, 'indoor', '4.18 monument must stand outdoors');

  // Outside every building footprint
  assert.equal(world.buildingAt(m.x, m.z), null, '4.18 monument center must be outside all buildings');
  for (const [px, pz] of orientedBoxSamplePoints(m.x, m.z, m.halfW, m.halfD, m.yaw)) {
    assert.equal(world.buildingAt(px, pz), null, `4.18 monument corner (${px.toFixed(1)}, ${pz.toFixed(1)}) hit building`);
  }
  const bDist = idx.boxBuildingDistance(m.x, m.z, m.halfW, m.halfD, m.yaw);
  assert.ok(bDist >= 3.0, `4.18 monument building clearance ${bDist.toFixed(2)}m must be >= 3.0m`);

  // Drivable roadway clearance >= 3.0m
  const roadEdge = idx.boxRoadEdgeDistance(m.x, m.z, m.halfW, m.halfD, m.yaw);
  assert.ok(roadEdge >= 3.0, `4.18 monument road clearance ${roadEdge.toFixed(2)}m must be >= 3.0m`);

  // Clearance >= 4.0m from all tripo_heroes & world_interactions spots
  for (const st of STANDS) {
    const d = Math.hypot(m.x - st.x, m.z - st.z);
    assert.ok(d >= 4.0, `4.18 monument too close to tripo_heroes:${st.id} (${d.toFixed(2)}m)`);
  }
  for (const pt of allInteractionPoints()) {
    const d = Math.hypot(m.x - pt.at[0], m.z - pt.at[1]);
    assert.ok(d >= 4.0, `4.18 monument too close to world_interactions:${pt.id} (${d.toFixed(2)}m)`);
  }

  // Clear of opening player spawn (126, -165)
  assert.ok(Math.hypot(m.x - 126, m.z - -165) >= 10.0);
});

test('3. all 16 traditional granite stone lanterns (8 balanced pairs) pass real world.json ground/building/road/spot checks', () => {
  const world = getRealWorld();
  const idx = new WorldClearanceIndex(world);

  assert.ok(
    STONE_LANTERN_SITES.length >= 14 && STONE_LANTERN_SITES.length <= 18,
    `expected 14..18 stone lanterns, got ${STONE_LANTERN_SITES.length}`,
  );
  assert.equal(STONE_LANTERN_SITES.length, 16);

  // Verify all 4 ceremonial pedestrian axis segments have balanced left/right pairs
  const axes = new Set(STONE_LANTERN_SITES.map((s) => s.axis));
  for (const expected of ['main_gate_central', 'central_main_hall', 'central_minju', 'main_hall_inchon'] as const) {
    assert.ok(axes.has(expected), `missing stone lanterns on axis ${expected}`);
  }
  const leftCount = STONE_LANTERN_SITES.filter((s) => s.side === 'left').length;
  const rightCount = STONE_LANTERN_SITES.filter((s) => s.side === 'right').length;
  assert.equal(leftCount, 8);
  assert.equal(rightCount, 8);

  for (const s of STONE_LANTERN_SITES) {
    assert.equal(idx.boxInHole(s.x, s.z, s.halfW, s.halfD, s.yaw, 0.25), false, `${s.id} in terrain hole`);
    const g = world.ground(s.x, s.z);
    assert.ok(g && Number.isFinite(g.y) && g.surface !== 'water' && g.surface !== 'indoor', `${s.id} invalid ground`);
    assert.equal(world.buildingAt(s.x, s.z), null, `${s.id} inside building`);
    const bDist = idx.boxBuildingDistance(s.x, s.z, s.halfW, s.halfD, s.yaw);
    assert.ok(bDist >= 2.0, `${s.id} building clearance ${bDist.toFixed(2)}m < 2.0m`);
    const rDist = idx.boxRoadEdgeDistance(s.x, s.z, s.halfW, s.halfD, s.yaw);
    assert.ok(rDist >= 3.0, `${s.id} road clearance ${rDist.toFixed(2)}m < 3.0m`);

    for (const st of STANDS) {
      const d = Math.hypot(s.x - st.x, s.z - st.z);
      assert.ok(d >= 4.0, `${s.id} too close to tripo_heroes:${st.id} (${d.toFixed(2)}m)`);
    }
    for (const pt of allInteractionPoints()) {
      const d = Math.hypot(s.x - pt.at[0], s.z - pt.at[1]);
      assert.ok(d >= 4.0, `${s.id} too close to world_interactions:${pt.id} (${d.toFixed(2)}m)`);
    }
  }
});

test('4. all 6 granite directional wayfinding steles cover all required landmarks and pass world.json collision checks', () => {
  const world = getRealWorld();
  const idx = new WorldClearanceIndex(world);

  assert.equal(WAYFINDING_STELE_SITES.length, 6);

  // Verify every required Korean landmark appears in wayfinding signage
  const allText = WAYFINDING_STELE_SITES.map(
    (s) => `${s.hubKr} ${s.directions.map((d) => d.target).join(' ')}`,
  ).join(' ');
  for (const required of ['정문', '본관', '중앙도서관', '민주광장', '안암역', 'LG-POSCO경영관']) {
    assert.ok(allText.includes(required), `wayfinding steles must include Korean destination "${required}"`);
  }

  // Unique atlas cell UVs
  const uvKeys = new Set<string>();
  for (const s of WAYFINDING_STELE_SITES) {
    const [u0, v0, u1, v1] = wayfindingCellUv(s.cellIndex);
    assert.ok(u0 >= 0 && u1 <= 1 && u1 > u0 && v0 >= 0 && v1 <= 1 && v1 > v0);
    const key = `${u0.toFixed(3)}_${v0.toFixed(3)}`;
    assert.equal(uvKeys.has(key), false, `duplicate atlas cell UV for ${s.id}`);
    uvKeys.add(key);

    assert.equal(idx.boxInHole(s.x, s.z, s.halfW, s.halfD, s.yaw, 0.25), false, `${s.id} in terrain hole`);
    const g = world.ground(s.x, s.z);
    assert.ok(g && Number.isFinite(g.y) && g.surface !== 'water' && g.surface !== 'indoor', `${s.id} invalid ground`);
    assert.equal(world.buildingAt(s.x, s.z), null, `${s.id} inside building`);
    assert.ok(idx.boxBuildingDistance(s.x, s.z, s.halfW, s.halfD, s.yaw) >= 2.0, `${s.id} too close to building`);
    assert.ok(idx.boxRoadEdgeDistance(s.x, s.z, s.halfW, s.halfD, s.yaw) >= 3.0, `${s.id} too close to road`);

    for (const st of STANDS) {
      assert.ok(Math.hypot(s.x - st.x, s.z - st.z) >= 4.0, `${s.id} overlaps tripo_heroes:${st.id}`);
    }
    for (const pt of allInteractionPoints()) {
      assert.ok(Math.hypot(s.x - pt.at[0], s.z - pt.at[1]) >= 4.0, `${s.id} overlaps world_interactions:${pt.id}`);
    }
  }
});

test('5. no internal overlap among all 23 campus_monuments placements (>= 4.0m pairwise separation)', () => {
  const all = allCampusMonumentSites();
  assert.equal(all.length, 23);

  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]!;
      const b = all[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(d >= 4.0, `${a.id} and ${b.id} are only ${d.toFixed(2)}m apart (must be >= 4.0m)`);
    }
  }
});

test('6. procedural 4.18 기념탑 and stone lantern geometries match exact target heights and ground at y=0', () => {
  const mon = buildMonument418Geometries();
  mon.granite.computeBoundingBox();
  const mb = mon.granite.boundingBox!;
  assert.ok(Math.abs(mb.min.y) < 1e-4, `4.18 monument min.y=${mb.min.y} must rest at 0`);
  assert.ok(
    Math.abs(mb.max.y - MONUMENT_418_HEIGHT) < 0.05,
    `4.18 monument height=${mb.max.y.toFixed(3)}m must equal ${MONUMENT_418_HEIGHT}m`,
  );
  assert.ok(mon.bronze.attributes.position!.count > 0);
  assert.ok(mon.uplight.attributes.position!.count > 0);
  mon.granite.dispose();
  mon.bronze.dispose();
  mon.uplight.dispose();

  const lan = buildStoneLanternGeometries();
  lan.body.computeBoundingBox();
  const lb = lan.body.boundingBox!;
  assert.ok(Math.abs(lb.min.y) < 1e-4, `stone lantern min.y=${lb.min.y} must rest at 0`);
  assert.ok(
    Math.abs(lb.max.y - STONE_LANTERN_HEIGHT) < 0.05,
    `stone lantern height=${lb.max.y.toFixed(3)}m must equal ${STONE_LANTERN_HEIGHT}m`,
  );
  assert.ok(lan.glass.attributes.position!.count > 0);
  lan.body.dispose();
  lan.glass.dispose();
});

test('7. strict performance budget: fallback draw calls <= 10, PointLight === 0, small decorations castShadow === false', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  // Draw calls strictly <= 10
  assert.ok(sys.fallbackDrawCalls > 0, 'must build fallback meshes');
  assert.ok(
    sys.fallbackDrawCalls <= MAX_FALLBACK_DRAW_CALLS,
    `fallback draw calls ${sys.fallbackDrawCalls} exceeds budget ${MAX_FALLBACK_DRAW_CALLS}`,
  );
  assert.equal(sys.fallbackDrawCalls, 7);

  // Zero PointLights in scene graph
  assert.equal(sys.pointLightCount, 0);
  let pointLights = 0;
  sys.root.traverse((obj) => {
    if (obj instanceof PointLight || (obj as { isPointLight?: boolean }).isPointLight) {
      pointLights++;
    }
  });
  assert.equal(pointLights, 0, 'campus_monuments must never create any PointLight');

  // Small decorative meshes strictly castShadow === false
  for (const name of [
    'campus_monuments.418_bronze',
    'campus_monuments.418_uplight',
    'campus_monuments.stone_lantern_body',
    'campus_monuments.stone_lantern_glass',
    'campus_monuments.wayfinding_stele_body',
    'campus_monuments.wayfinding_stele_sign',
  ]) {
    const obj = sys.root.getObjectByName(name);
    assert.ok(obj, `expected mesh ${name}`);
    assert.equal(obj.castShadow, false, `small decoration ${name} must have castShadow = false`);
  }

  // Every InstancedMesh matrix is finite
  const m = new Matrix4();
  sys.root.traverse((obj) => {
    if (!(obj instanceof InstancedMesh)) return;
    for (let i = 0; i < obj.count; i++) {
      obj.getMatrixAt(i, m);
      for (let k = 0; k < 16; k++) {
        assert.ok(Number.isFinite(m.elements[k]!), `${obj.name}[${i}] matrix[${k}] is non-finite`);
      }
    }
  });

  mod.dispose();
});

test('8. registers Rapier static colliders for 4.18 기념탑 and removes them on dispose()', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(sys.colliderCount, 2);
  assert.equal(h.addedColliders.length, 2);

  for (const col of h.addedColliders) {
    assert.equal(col.owner, PHYSICS_OWNER);
    assert.equal(col.surface, 'stone');
    assert.equal(col.spec.shape, 'box');
    assert.equal(col.p.x, sys.monumentPlacement.x);
    assert.equal(col.p.z, sys.monumentPlacement.z);
    assert.ok(col.p.y > sys.monumentPlacement.y, 'collider center must sit above ground');
  }

  mod.dispose();
  assert.deepEqual(h.removedOwners, [PHYSICS_OWNER]);
  assert.equal(sys.colliderCount, 0);
});

test('9. 4.18 기념탑 async V3 GLB upgrade scales to exact 6.8m, grounds cleanly, and hides procedural fallback', async () => {
  const world = getRealWorld();
  // Create a raw GLB with arbitrary 2.0m height centered at origin to test scaling & grounding
  const fake = makeFakeGlb(2.0, true);
  const h = createHarness(world, {
    assets: {
      has: (id) => id === MONUMENT_418_ASSET_ID,
      load: async <T>(id: string): Promise<T> => {
        assert.equal(id, MONUMENT_418_ASSET_ID);
        return fake.gltf as unknown as T;
      },
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  await sys.whenSettled();

  assert.equal(sys.monumentGlbStatus, 'loaded');
  assert.equal(sys.isMonumentFallbackVisible, false, 'procedural 4.18 fallback must hide after GLB loads');
  assert.ok(sys.monumentGlbGroup, 'GLB group must be attached');

  sys.monumentGlbGroup.updateMatrixWorld(true);
  const box = new Box3().setFromObject(sys.monumentGlbGroup);
  const actualHeight = box.max.y - box.min.y;
  assert.ok(
    Math.abs(actualHeight - MONUMENT_418_HEIGHT) < 0.02,
    `loaded 4.18 GLB height ${actualHeight.toFixed(3)}m must equal ${MONUMENT_418_HEIGHT}m`,
  );
  assert.ok(
    Math.abs(box.min.y - sys.monumentPlacement.y) < 0.02,
    `loaded 4.18 GLB base ${box.min.y.toFixed(3)}m must rest on groundY=${sys.monumentPlacement.y.toFixed(3)}m`,
  );

  mod.dispose();
});

test('10. 4.18 기념탑 GLB load failure keeps procedural fallback visible cleanly', async () => {
  const world = getRealWorld();
  const h = createHarness(world, {
    assets: {
      has: (id) => id === MONUMENT_418_ASSET_ID,
      load: async () => {
        throw new Error('simulated network 404');
      },
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  await sys.whenSettled();

  assert.equal(sys.monumentGlbStatus, 'failed');
  assert.equal(sys.isMonumentFallbackVisible, true, 'fallback must remain visible when GLB fails');
  assert.equal(sys.monumentGlbGroup, null);

  mod.dispose();
});

test('11. stone lantern async V3 GLB upgrade spawns 16 grounded castShadow=false clones and hides fallback', async () => {
  const world = getRealWorld();
  const fake = makeFakeGlb(1.5, true);
  const h = createHarness(world, {
    assets: {
      has: (id) => id === STONE_LANTERN_ASSET_ID,
      load: async <T>(id: string): Promise<T> => {
        assert.equal(id, STONE_LANTERN_ASSET_ID);
        return fake.gltf as unknown as T;
      },
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  await sys.whenSettled();

  assert.equal(sys.lanternGlbStatus, 'loaded');
  assert.equal(sys.isLanternFallbackVisible, false, 'procedural lantern InstancedMeshes must hide after GLB loads');
  const group = sys.lanternGlbGroup;
  assert.ok(group);
  assert.equal(group.children.length, STONE_LANTERN_SITES.length);

  // Verify every clone is grounded to its placement y, scaled to 2.35m, and castShadow=false
  group.updateMatrixWorld(true);
  for (let i = 0; i < group.children.length; i++) {
    const inst = group.children[i]!;
    const p = sys.lanternPlacements[i]!;
    const box = new Box3().setFromObject(inst);
    assert.ok(Math.abs(box.max.y - box.min.y - STONE_LANTERN_HEIGHT) < 0.02, `lantern[${i}] height mismatch`);
    assert.ok(Math.abs(box.min.y - p.y) < 0.02, `lantern[${i}] grounding mismatch`);
    inst.traverse((c) => {
      if (c instanceof Mesh) assert.equal(c.castShadow, false, `lantern GLB mesh must keep castShadow=false`);
    });
  }

  mod.dispose();
});

test('12. stone lantern GLB load failure restores procedural InstancedMesh fallback cleanly', async () => {
  const world = getRealWorld();
  const h = createHarness(world, {
    assets: {
      has: (id) => id === STONE_LANTERN_ASSET_ID,
      load: async () => {
        throw new Error('simulated lantern GLB error');
      },
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  await sys.whenSettled();

  assert.equal(sys.lanternGlbStatus, 'failed');
  assert.equal(sys.isLanternFallbackVisible, true);
  assert.equal(sys.lanternGlbGroup, null);

  mod.dispose();
});

test('13. 110m XZ distance culling hides distant GLB instances and reveals nearby ones', async () => {
  const world = getRealWorld();
  const monGlb = makeFakeGlb(2.0, true);
  const lanGlb = makeFakeGlb(1.5, true);
  const h = createHarness(world, {
    assets: {
      has: (id) => id === MONUMENT_418_ASSET_ID || id === STONE_LANTERN_ASSET_ID,
      load: async <T>(id: string): Promise<T> =>
        (id === MONUMENT_418_ASSET_ID ? monGlb.gltf : lanGlb.gltf) as unknown as T,
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;
  await sys.whenSettled();

  assert.equal(GLB_CULL_DISTANCE, 110);

  // Camera right at 4.18 Monument (-120, 110): monument visible, nearby lanterns visible, distant Inchon lanterns culled
  h.camera.position.set(MONUMENT_418_SITE.x, 20, MONUMENT_418_SITE.z);
  mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

  assert.equal(sys.monumentGlbGroup!.visible, true);
  let visibleLanterns = 0;
  let culledLanterns = 0;
  for (let i = 0; i < sys.lanternPlacements.length; i++) {
    const p = sys.lanternPlacements[i]!;
    const dist = Math.hypot(p.x - h.camera.position.x, p.z - h.camera.position.z);
    const vis = sys.lanternGlbGroup!.children[i]!.visible;
    assert.equal(vis, dist <= GLB_CULL_DISTANCE, `lantern ${p.id} at ${dist.toFixed(1)}m visibility mismatch`);
    if (vis) visibleLanterns++;
    else culledLanterns++;
  }
  assert.ok(visibleLanterns > 0 && culledLanterns > 0, 'camera at 민주광장 should see near lanterns and cull far ones');

  // Move camera far beyond 110m from everything
  h.camera.position.set(900, 20, 900);
  mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  assert.equal(sys.monumentGlbGroup!.visible, false, '4.18 GLB must cull beyond 110m XZ');
  assert.equal(sys.lanternGlbGroup!.visible, false, 'all stone lantern GLBs must cull beyond 110m XZ');

  mod.dispose();
});

test('14. nighttime emissive glow responds smoothly to environment.night with 0 PointLights', async () => {
  const world = getRealWorld();
  const monGlb = makeFakeGlb(2.0, true);
  const h = createHarness(world, {
    assets: {
      has: (id) => id === MONUMENT_418_ASSET_ID,
      load: async <T>(): Promise<T> => monGlb.gltf as unknown as T,
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;
  await sys.whenSettled();

  // Day
  h.env.night = 0;
  h.env.sunDirection = { x: 0.2, y: 0.85, z: 0.4 };
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  const dayLantern = sys.lanternEmissiveIntensity;
  const dayUplight = sys.monumentUplightIntensity;
  const dayGlbEmissive = monGlb.mat.emissiveIntensity;
  assert.equal(sys.nightFactor, 0);
  assert.ok(dayLantern < 0.08, `day lantern glow should be near off, got ${dayLantern}`);
  assert.ok(dayUplight < 0.08, `day uplight glow should be near off, got ${dayUplight}`);

  // Dusk
  h.env.night = 0.5;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  assert.ok(sys.lanternEmissiveIntensity > dayLantern);
  assert.ok(sys.monumentUplightIntensity > dayUplight);

  // Full night
  h.env.night = 1;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 3 });
  assert.equal(sys.nightFactor, 1);
  assert.ok(sys.lanternEmissiveIntensity > 2.0, `night lantern window glow ${sys.lanternEmissiveIntensity} too dim`);
  assert.ok(sys.monumentUplightIntensity > 2.0, `night monument uplight ${sys.monumentUplightIntensity} too dim`);
  assert.ok(monGlb.mat.emissiveIntensity > dayGlbEmissive * 5, 'GLB emissive should intensify at night');
  assert.equal(sys.pointLightCount, 0);

  // Back to day
  h.env.night = 0;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 4 });
  assert.equal(sys.lanternEmissiveIntensity, dayLantern);

  mod.dispose();
});

test('15. nighttime emissive glow also activates from low sunAltitude (sunDirection.y) even when environment.night === 0', async () => {
  const world = getRealWorld();
  const h = createHarness(world);
  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  h.env.night = 0;
  h.env.sunDirection = { x: 0.98, y: -0.15, z: 0.1 };
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

  assert.equal(sys.nightFactor, 1);
  assert.ok(sys.lanternEmissiveIntensity > 2.0);
  assert.ok(sys.monumentUplightIntensity > 2.0);

  mod.dispose();
});

test('16. Korean CanvasTexture generators (plaque + 6-cell wayfinding atlas) initialize and dispose cleanly', () => {
  const plaque = createMonumentPlaqueTextures();
  assert.ok(plaque.map);
  assert.ok(plaque.emissiveMap);
  plaque.map.dispose();
  plaque.emissiveMap.dispose();

  const atlas = createWayfindingAtlasTextures(WAYFINDING_STELE_SITES);
  assert.ok(atlas.map);
  assert.ok(atlas.emissiveMap);
  atlas.map.dispose();
  atlas.emissiveMap.dispose();
});

test('17. complete idempotent dispose() releases every GPU mesh/geometry/material/texture, GLB assets, and colliders', async () => {
  const world = getRealWorld();
  const monGlb = makeFakeGlb(2.0, true);
  const lanGlb = makeFakeGlb(1.5, true);
  const h = createHarness(world, {
    assets: {
      has: (id) => id === MONUMENT_418_ASSET_ID || id === STONE_LANTERN_ASSET_ID,
      load: async <T>(id: string): Promise<T> =>
        (id === MONUMENT_418_ASSET_ID ? monGlb.gltf : lanGlb.gltf) as unknown as T,
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;
  await sys.whenSettled();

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
      for (const m of mats) {
        if (!seenMats.has(m)) {
          seenMats.add(m);
          const orig = m.dispose.bind(m);
          m.dispose = () => {
            disposedMats.add(m);
            orig();
          };
        }
      }
    }
  });

  assert.ok(seenGeos.size >= 7);
  assert.ok(seenMats.size >= 7);
  assert.equal(seenInst.size, 3);

  mod.dispose();

  assert.equal(sys.isDisposed, true);
  assert.equal(mod.system, null);
  assert.equal(h.scene.getObjectByName('campus_monuments'), undefined);
  assert.equal(disposedGeos.size, seenGeos.size, 'every BufferGeometry must be disposed');
  assert.equal(disposedMats.size, seenMats.size, 'every Material must be disposed');
  assert.equal(disposedInst.size, seenInst.size, 'every InstancedMesh must be disposed');
  assert.deepEqual(h.removedOwners, [PHYSICS_OWNER]);
  assert.ok(h.releasedAssets.includes(MONUMENT_418_ASSET_ID));
  assert.ok(h.releasedAssets.includes(STONE_LANTERN_ASSET_ID));

  // Idempotent second dispose + safe frame ticks after dispose
  mod.dispose();
  mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 99 });
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 99 });
  assert.equal(h.scene.children.length, 0);
});

test('18. dispose() while async GLB load is in flight cleanly disposes late-arriving GLB without attaching to scene', async () => {
  const world = getRealWorld();
  const fake = makeFakeGlb(2.0, true);
  let resolveLoad!: (v: GLTF) => void;
  let geoDisposed = false;
  let matDisposed = false;
  const origGeoDispose = fake.geo.dispose.bind(fake.geo);
  fake.geo.dispose = () => {
    geoDisposed = true;
    origGeoDispose();
  };
  const origMatDispose = fake.mat.dispose.bind(fake.mat);
  fake.mat.dispose = () => {
    matDisposed = true;
    origMatDispose();
  };

  const h = createHarness(world, {
    assets: {
      has: (id) => id === MONUMENT_418_ASSET_ID,
      load: <T>(): Promise<T> =>
        new Promise<T>((res) => {
          resolveLoad = res as (v: GLTF) => void;
        }),
    },
  });

  const mod = createCampusMonuments(h.services);
  await mod.init();
  const sys = mod.system!;

  // Dispose before GLB promise resolves
  mod.dispose();
  resolveLoad(fake.gltf);
  await sys.whenSettled();

  assert.equal(geoDisposed, true, 'late-arriving GLB geometry must be disposed immediately');
  assert.equal(matDisposed, true, 'late-arriving GLB material must be disposed immediately');
  assert.equal(h.scene.children.length, 0, 'late-arriving GLB must not attach to scene after dispose');
  assert.ok(h.releasedAssets.includes(MONUMENT_418_ASSET_ID));
});

test('19. campusMonuments is wired into src/app/modules.ts right after landmarkCraft', () => {
  const modulesText = readFileSync(new URL('src/app/modules.ts', ROOT_URL), 'utf8');
  assert.ok(
    modulesText.includes("import { createModule as campusMonuments } from '../places/campus_monuments/module.ts';"),
    'src/app/modules.ts must import campusMonuments',
  );
  assert.match(
    modulesText,
    /landmarkCraft, (?:anamSubwayCraft, )?campusMonuments,/,
    'src/app/modules.ts must register campusMonuments after landmarkCraft in MODULES',
  );
});
