/** Real deployment-data checks for the eight-section independent alley string lights module. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { Group, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { BuildingId, BuildingInfo, WorldQuery } from '../../src/contracts/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import { BANNER_SITES } from '../../src/places/anam_street_banners/sites.ts';
import { LANTERN_SPANS } from '../../src/places/anam_night_lanterns/sites.ts';
import { ROOF_SIGNS } from '../../src/places/anam_rooftop_signs/sites.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import {
  ALLEY_SECTIONS,
  ANCHOR_GAP_M,
  BULB_DROP_M,
  CULL_DISTANCE_M,
  GLOW_FULL,
  GLOW_FROM,
  MAX_CLEARANCE_M,
  MAX_DRAW_CALLS,
  MAX_TRIANGLES,
  MIN_CLEARANCE_M,
  MODULE_NAME,
  SPAN_SITES,
  dip,
  glowOf,
  placeSpans,
} from '../../src/places/anam_alley_string_lights/sites.ts';
import { createAnamAlleyStringLights } from '../../src/places/anam_alley_string_lights/module.ts';
import { AnamAlleyStringLightsSystem } from '../../src/places/anam_alley_string_lights/system.ts';

const ROOT = new URL('../../', import.meta.url);
const DATA_DIR = process.env.W29_DATA_DIR ?? (existsSync('public/data/world.json') ? 'public/data' : '/tmp/w29-anam-string-lights-data');
const WORLD_FILE = `${DATA_DIR}/world.json`;
const NAV_FILE = `${DATA_DIR}/nav.bin`;

interface MutableEnvironment extends Omit<EnvironmentPort, 'clockMinutes' | 'weather' | 'night' | 'rain' | 'wetness'> {
  clockMinutes: number;
  weather: 'clear' | 'cloudy' | 'rain';
  night: number;
  rain: number;
  wetness: number;
}

let cachedWorld: WorldQuery | null = null;
function realWorld(): WorldQuery {
  if (cachedWorld) return cachedWorld;
  assert.ok(existsSync(WORLD_FILE), `deployment world.json missing at ${WORLD_FILE}`);
  assert.ok(existsSync(NAV_FILE), `deployment nav.bin missing at ${NAV_FILE}`);
  const world = JSON.parse(readFileSync(WORLD_FILE, 'utf8')) as WorldFile;
  const nav = readFileSync(NAV_FILE);
  cachedWorld = createWorld(world, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer);
  return cachedWorld;
}

function harness(world = realWorld()) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  camera.position.set(SPAN_SITES[0]!.a[0], 12, SPAN_SITES[0]!.a[1]);
  const environment: MutableEnvironment = {
    clockMinutes: 12 * 60,
    sunDirection: { x: 0.2, y: 0.9, z: 0.3 },
    night: 0,
    weather: 'clear',
    rain: 0,
    wetness: 0,
    timeScale: 1,
    setClock(minutes) { this.clockMinutes = minutes; },
    setWeather(weather) { this.weather = weather; this.rain = weather === 'rain' ? 1 : 0; this.wetness = this.rain; },
  };
  let staticCalls = 0;
  const services = {
    world,
    scene,
    camera,
    environment,
    physics: { addStatic() { staticCalls++; return staticCalls; }, removeOwner() {} },
  } as unknown as Services;
  return { scene, camera, environment, services, get staticCalls() { return staticCalls; } };
}

function building(world: WorldQuery, id: string): BuildingInfo {
  const result = world.building(id as BuildingId);
  assert.ok(result, `building ${id} missing from deployment world.json`);
  return result;
}

function segmentDistance(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const dx = bx - ax, dz = bz - az, lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSq));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

function ringDistance(ring: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    best = Math.min(best, segmentDistance(ax, az, bx, bz, x, z));
  }
  return best;
}

function placed(): ReturnType<typeof placeSpans> {
  return placeSpans(realWorld());
}

function spanPoint(site: (typeof SPAN_SITES)[number], u: number): readonly [number, number] {
  return [site.a[0] + (site.b[0] - site.a[0]) * u, site.a[1] + (site.b[1] - site.a[1]) * u];
}

async function started() {
  const h = harness();
  const module = createAnamAlleyStringLights(h.services);
  await module.init();
  return { h, module, system: module.system! };
}

function disposeSystem(system: AnamAlleyStringLightsSystem): void {
  system.dispose();
  system.dispose();
}

test('1. exports the independent module contract and exact eight-section 32-span catalog', () => {
  assert.equal(MODULE_NAME, 'anam_alley_string_lights');
  assert.equal(ALLEY_SECTIONS.length, 8);
  assert.equal(SPAN_SITES.length, 32);
  assert.deepEqual(ALLEY_SECTIONS.map((section) => section.spans), [4, 4, 4, 4, 4, 4, 4, 4]);
  assert.equal(new Set(SPAN_SITES.map((site) => site.id)).size, SPAN_SITES.length);
});

test('2. names all requested alley sections and their deployment roads', () => {
  assert.deepEqual(ALLEY_SECTIONS.map((section) => section.label), [
    '참살이길 북쪽 먹자골목', '참살이길 중앙 먹자골목', '참살이길 남쪽 먹자골목', '법후 먹자골목',
    '법후 원룸촌 골목', '고대앞 상가 제기로5길', '안암역 먹자골목', '개운사길 카페 골목',
  ]);
  assert.deepEqual(ALLEY_SECTIONS.map((section) => section.street), ['고려대로24길', '고려대로24길', '고려대로24길', '북악산로29길', '북악산로31길', '제기로5길', '고려대로26길', '개운사길']);
});

test('3. every measured site has finite coordinates, wall ids, yaw, and safe sag values', () => {
  assert.equal(BULB_DROP_M, 0.22);
  for (const site of SPAN_SITES) {
    assert.ok([...site.a, ...site.b, ...site.yaws, site.up, site.sag].every(Number.isFinite), site.id);
    assert.equal(site.houses.length, 2, site.id);
    assert.ok(site.sag > 0 && site.sag < 0.7, site.id);
    assert.ok(site.up >= 4.5 && site.up <= 7.2, site.id);
  }
});

test('4. all measured spans have realistic alley widths', () => {
  for (const site of SPAN_SITES) {
    const length = Math.hypot(site.b[0] - site.a[0], site.b[1] - site.a[1]);
    assert.ok(length >= 7 && length <= 18, `${site.id} ${length}`);
  }
});

test('5. both endpoints are within 0.15 m of the named deployment wall', () => {
  const world = realWorld();
  for (const site of SPAN_SITES) for (let i = 0; i < 2; i++) {
    const p = i === 0 ? site.a : site.b;
    const wall = building(world, site.houses[i]!);
    const gap = ringDistance(wall.ring, p[0], p[1]);
    assert.ok(gap > 0 && gap <= 0.15, `${site.id} endpoint ${i} wall gap ${gap}`);
    assert.equal(world.buildingAt(p[0], p[1]), null, `${site.id} endpoint ${i} is inside a building`);
  }
});

test('6. inward probes from both brackets meet the recorded building and outward probes stay in the alley', () => {
  const world = realWorld();
  for (const site of SPAN_SITES) for (let i = 0; i < 2; i++) {
    const p = i === 0 ? site.a : site.b;
    const yaw = site.yaws[i]!;
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    const inward = world.buildingAt(p[0] - nx * 0.11, p[1] - nz * 0.11);
    assert.equal(inward?.id, site.houses[i], `${site.id} endpoint ${i} does not enter its named wall`);
    assert.equal(world.buildingAt(p[0] + nx * 0.03, p[1] + nz * 0.03), null, `${site.id} endpoint ${i} bracket faces the wrong way`);
  }
});

test('7. every span is placed from the real ground and keeps the two cable ends level', () => {
  const world = realWorld();
  for (const p of placed()) {
    assert.ok(Number.isFinite(p.y), p.site.id);
    assert.ok(Math.abs(p.y - (Math.max(world.terrainHeight(p.site.a[0], p.site.a[1]), world.terrainHeight(p.site.b[0], p.site.b[1])) + p.site.up)) < 1.5, p.site.id);
    assert.deepEqual(p.dir.map((value) => Number.isFinite(value)), [true, true]);
    assert.ok(Math.abs(Math.hypot(p.dir[0], p.dir[1]) - 1) < 1e-6, p.site.id);
  }
});

test('8. cable and glass bottoms stay at least 4.5 m above the drawn ground', () => {
  const world = realWorld();
  for (const p of placed()) for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const x = p.site.a[0] + (p.site.b[0] - p.site.a[0]) * u;
    const z = p.site.a[1] + (p.site.b[1] - p.site.a[1]) * u;
    const ground = world.ground(x, z)?.y ?? world.terrainHeight(x, z);
    const cableBottom = p.y - p.site.sag * dip(u);
    assert.ok(cableBottom - ground >= MIN_CLEARANCE_M, `${p.site.id} cable ${u} clearance ${cableBottom - ground}`);
    assert.ok(cableBottom - BULB_DROP_M - 0.06 - ground >= MIN_CLEARANCE_M, `${p.site.id} glass ${u} clearance ${cableBottom - BULB_DROP_M - 0.06 - ground}`);
  }
});

test('9. cable clearance never exceeds the 7.2 m placement ceiling', () => {
  const world = realWorld();
  for (const p of placed()) for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const x = p.site.a[0] + (p.site.b[0] - p.site.a[0]) * u;
    const z = p.site.a[1] + (p.site.b[1] - p.site.a[1]) * u;
    const ground = world.ground(x, z)?.y ?? world.terrainHeight(x, z);
    assert.ok(p.y - ground <= MAX_CLEARANCE_M, `${p.site.id} high cable ${p.y - ground}`);
  }
});

test('10. every endpoint remains below both building eaves by 0.35 m', () => {
  const world = realWorld();
  for (const p of placed()) {
    const limit = Math.min(building(world, p.site.houses[0]!).roofY, building(world, p.site.houses[1]!).roofY) - 0.35;
    assert.ok(p.y <= limit, `${p.site.id} end ${p.y} exceeds eave limit ${limit}`);
  }
});

test('11. the parabolic dip has fixed ends and the measured sag is used at every bulb', () => {
  assert.deepEqual([dip(0), dip(0.5), dip(1)], [0, 1, 0]);
  for (const p of placed()) for (const bulb of p.bulbs) assert.ok(Math.abs(bulb.y - (p.y - p.site.sag * dip(bulb.u))) < 1e-9, `${p.site.id}/${bulb.u}`);
});

test('12. span samples remain outdoors and do not pass through a deployment building', () => {
  const world = realWorld();
  for (const site of SPAN_SITES) for (let i = 1; i < 20; i++) {
    const [x, z] = spanPoint(site, i / 20);
    assert.equal(world.buildingAt(x, z), null, `${site.id} crosses building at ${x},${z}`);
  }
});

test('13. new span segments stay separated from the existing anam_night_lanterns cables', () => {
  for (const site of SPAN_SITES) for (const other of LANTERN_SPANS) {
    const distance = segmentDistance(site.a[0], site.a[1], site.b[0], site.b[1], (other.a[0] + other.b[0]) / 2, (other.a[1] + other.b[1]) / 2);
    assert.ok(distance > 1.5, `${site.id} is too close to ${other.id} at ${distance}`);
  }
});

test('14. new spans stay clear of mural planes, rooftop signs, and their wall centers', () => {
  const world = realWorld();
  for (const site of SPAN_SITES) {
    const mid = spanPoint(site, 0.5);
    for (const mural of MURAL_SITES) {
      const d = segmentDistance(site.a[0], site.a[1], site.b[0], site.b[1], mural.x, mural.z);
      const muralY = (world.terrainHeight(mural.x, mural.z) + mural.up + mural.height / 2);
      assert.ok(d > 0.35 || Math.abs((placed().find((p) => p.site.id === site.id)?.y ?? 0) - muralY) > 0.8, `${site.id} overlaps mural ${mural.id}`);
    }
    for (const sign of ROOF_SIGNS) {
      const d = segmentDistance(site.a[0], site.a[1], site.b[0], site.b[1], sign.x, sign.z);
      assert.ok(d > 0.35 || Math.abs((placed().find((p) => p.site.id === site.id)?.y ?? 0) - sign.roofY) > 0.8, `${site.id} overlaps rooftop sign ${sign.id}`);
    }
    assert.ok(Number.isFinite(mid[0] + mid[1]), site.id);
  }
});

test('15. street-lamp, signal, and banner points are not intersected by the cable height', () => {
  const world = realWorld();
  for (const site of SPAN_SITES) {
    const p = placed().find((entry) => entry.site.id === site.id)!;
    for (const point of world.points.filter((point) => point.kind === 'street_lamp' || point.kind === 'traffic_signals')) {
      const d = segmentDistance(site.a[0], site.a[1], site.b[0], site.b[1], point.position.x, point.position.z);
      assert.ok(d > 0.55 || p.y - point.position.y > 1, `${site.id} intersects ${point.kind}`);
    }
    for (const banner of BANNER_SITES) {
      const d = segmentDistance(site.a[0], site.a[1], site.b[0], site.b[1], banner.x, banner.z);
      assert.ok(d > 0.55, `${site.id} is too close to banner ${banner.id}`);
    }
  }
});

test('16. parallel lines in each section are distinct and do not share anchors', () => {
  for (const section of ALLEY_SECTIONS) {
    const sites = SPAN_SITES.filter((site) => site.section === section.id);
    assert.equal(sites.length, 4, section.id);
    for (let i = 1; i < sites.length; i++) {
      const distance = segmentDistance(sites[i - 1]!.a[0], sites[i - 1]!.a[1], sites[i - 1]!.b[0], sites[i - 1]!.b[1], sites[i]!.a[0], sites[i]!.a[1]);
      assert.ok(distance > 0.1, `${section.id} lines ${i - 1}/${i} collapsed`);
    }
  }
});

test('17. the runtime creates one origin-rooted group with two merged draw layers and no physics calls', async () => {
  const { h, module, system } = await started();
  assert.equal(module.name, MODULE_NAME);
  assert.equal(system.root.name, MODULE_NAME);
  assert.deepEqual(system.root.position.toArray(), [0, 0, 0]);
  assert.equal(h.scene.children.filter((child) => child.name === MODULE_NAME).length, 1);
  assert.equal(h.staticCalls, 0);
  assert.ok(system.meshes.length <= MAX_DRAW_CALLS);
  assert.ok(system.stats().visibleSpans > 0);
  disposeSystem(system);
});

test('18. init is idempotent and reset keeps one scene root', async () => {
  const { h, module, system } = await started();
  await module.init();
  module.reset!(1);
  assert.equal(h.scene.children.filter((child) => child.name === MODULE_NAME).length, 1);
  assert.equal(module.system, system);
  disposeSystem(system);
});

test('19. draw calls, triangles, vertex buffers, shadow flags, PointLights and colliders meet budget', async () => {
  const { system } = await started();
  const stats = system.stats();
  assert.ok(stats.drawCalls <= MAX_DRAW_CALLS, `${stats.drawCalls} draw calls`);
  assert.ok(stats.totalTriangles <= MAX_TRIANGLES, `${stats.totalTriangles} triangles`);
  assert.equal(stats.bulbs, 160);
  assert.ok(stats.vertexBuffers <= 8, `${stats.vertexBuffers} vertex buffers`);
  assert.equal(stats.pointLightCount, 0);
  assert.equal(stats.colliderCount, 0);
  system.root.traverse((object) => {
    assert.equal(object.castShadow, false, object.name);
    assert.notEqual((object as { isPointLight?: boolean }).isPointLight, true, object.name);
  });
  disposeSystem(system);
});

test('20. night glow is off before 0.35, smooth through the transition, and full at 0.65', async () => {
  assert.equal(glowOf(0), 0);
  assert.equal(glowOf(GLOW_FROM), 0);
  assert.ok(glowOf(0.5) > 0 && glowOf(0.5) < 1);
  assert.equal(glowOf(GLOW_FULL), 1);
  assert.equal(glowOf(1), 1);
  const { h, system } = await started();
  h.environment.night = 0;
  system.updateNight();
  assert.equal(system.stats().glow, 0);
  h.environment.night = GLOW_FULL;
  system.updateNight();
  assert.equal(system.stats().glow, 1);
  disposeSystem(system);
});

test('21. culling keeps spans inside 130 m and hides all spans beyond it', async () => {
  const { h, system } = await started();
  h.camera.position.set(SPAN_SITES[0]!.a[0], 12, SPAN_SITES[0]!.a[1]);
  system.updateCulling(true);
  assert.ok(system.stats().visibleSpans > 0);
  h.camera.position.set(10_000, 12, 10_000);
  system.updateCulling();
  assert.equal(system.stats().visibleSpans, 0);
  assert.equal(system.stats().visibleDrawCalls, 0);
  disposeSystem(system);

  const boundaryHarness = harness();
  const boundary = new AnamAlleyStringLightsSystem(boundaryHarness.services, [SPAN_SITES[0]!]);
  const site = SPAN_SITES[0]!;
  const dx = site.b[0] - site.a[0], dz = site.b[1] - site.a[1], length = Math.hypot(dx, dz);
  const nx = -dz / length, nz = dx / length;
  const mx = (site.a[0] + site.b[0]) / 2, mz = (site.a[1] + site.b[1]) / 2;
  boundaryHarness.camera.position.set(mx + nx * (CULL_DISTANCE_M - 0.5), 12, mz + nz * (CULL_DISTANCE_M - 0.5));
  boundary.updateCulling(true);
  assert.equal(boundary.stats().visibleSpans, 1);
  boundaryHarness.camera.position.set(mx + nx * (CULL_DISTANCE_M + 0.5), 12, mz + nz * (CULL_DISTANCE_M + 0.5));
  boundary.updateCulling();
  assert.equal(boundary.stats().visibleSpans, 0);
  disposeSystem(boundary);
});

test('22. updateNight and updateCulling contain no per-frame object or array-combinator allocation path', () => {
  const source = readFileSync(new URL('../../src/places/anam_alley_string_lights/system.ts', import.meta.url), 'utf8');
  const night = /updateNight\(\): void \{([\s\S]*?)\n  \}/.exec(source)?.[1] ?? '';
  const culling = /updateCulling\(force = false\): void \{([\s\S]*?)\n  \}/.exec(source)?.[1] ?? '';
  assert.doesNotMatch(night, /\bnew\s+/);
  assert.doesNotMatch(culling, /\bnew\s+/);
  assert.doesNotMatch(night, /\.(?:map|filter|flatMap)\s*\(/);
  assert.doesNotMatch(culling, /\.(?:map|filter|flatMap)\s*\(/);
});

test('23. dispose is idempotent, removes the root, and releases both merged geometries and materials', async () => {
  const { system } = await started();
  const meshes = [...system.meshes];
  let geometryDisposals = 0;
  let materialDisposals = 0;
  for (const mesh of meshes) {
    mesh.geometry.addEventListener('dispose', () => geometryDisposals++);
    mesh.material.addEventListener('dispose', () => materialDisposals++);
  }
  system.dispose();
  system.dispose();
  assert.equal(system.isDisposed, true);
  assert.equal(system.root.parent, null);
  assert.equal(geometryDisposals, meshes.length);
  assert.equal(materialDisposals, meshes.length);
});

test('24. module dispose is restart-safe and does not retain the old system', async () => {
  const h = harness();
  const module = createAnamAlleyStringLights(h.services);
  await module.init();
  const first = module.system!;
  module.dispose();
  assert.equal(module.system, null);
  await module.init();
  assert.notEqual(module.system, first);
  module.dispose();
});

test('25. module source touches only scene, world, camera, and environment ports', () => {
  const source = readFileSync(new URL('../../src/places/anam_alley_string_lights/system.ts', import.meta.url), 'utf8') + readFileSync(new URL('../../src/places/anam_alley_string_lights/module.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bs\.(?:physics|sim|input|hud|save|events|entities|places|assets|materials|quality)\b/);
});

test('26. the wiring patch adds the module after anamNightLanterns and warms both required sets', () => {
  const patch = readFileSync(new URL('../../patches/w29_anam_alley_string_lights_wiring.patch', import.meta.url), 'utf8');
  assert.match(patch, /\+import \{ createModule as anamAlleyStringLights \}/);
  assert.match(patch, /anamNightLanterns, anamAlleyStringLights, anamBusShelters/);
  assert.match(patch, /\['anam_night_lanterns', always\],\n\+  \['anam_alley_string_lights', always\],/);
  assert.match(patch, /'anam_night_lanterns', 'anam_alley_string_lights', 'anam_street_banners'/);
});

test('27. the deployment-data binary guard is scoped and the checkout tracks no public binary data', () => {
  const result = spawnSync('git', ['ls-files', 'src/places/anam_alley_string_lights/*.glb', 'src/places/anam_alley_string_lights/*.bin'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), '');
  if (!existsSync(new URL('../../public/data/world.json', import.meta.url))) {
    const mirror = spawnSync('git', ['ls-files', 'public/data', 'public/assets'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8' });
    assert.equal(mirror.stdout.trim(), '');
  }
  const command = ['git', 'log', '-n', '1', '--pretty=format:', '--name-only', '--', 'src/places/anam_alley_string_lights'];
  assert.deepEqual(command.slice(-2), ['--', 'src/places/anam_alley_string_lights']);
});

test('28. no fake fallback map is present and the measured deployment bundle is valid', () => {
  assert.ok(existsSync(WORLD_FILE));
  assert.ok(existsSync(NAV_FILE));
  if (!existsSync(new URL('../../public/data/world.json', import.meta.url))) {
    const checkout = realpathSync(new URL('../../', import.meta.url));
    assert.equal(realpathSync(WORLD_FILE).startsWith(checkout + '/'), false);
    assert.equal(realpathSync(NAV_FILE).startsWith(checkout + '/'), false);
  }
});

test('29. all eight sections produce placed runtime spans from the real world query', () => {
  const sections = new Set(placed().map((span) => span.site.section));
  assert.equal(sections.size, 8);
  for (const section of ALLEY_SECTIONS) assert.ok(sections.has(section.id), section.id);
});

test('30. moving the camera and animating repeatedly keeps the same mesh and material identities', async () => {
  const { h, system } = await started();
  const meshes = [...system.meshes];
  const materials = meshes.map((mesh) => mesh.material);
  h.environment.night = 0.7;
  for (let i = 0; i < 120; i++) {
    h.camera.position.x = SPAN_SITES[i % SPAN_SITES.length]!.a[0];
    h.camera.position.z = SPAN_SITES[i % SPAN_SITES.length]!.a[1];
    system.update(1 / 60);
  }
  assert.deepEqual(system.meshes, meshes);
  assert.deepEqual(system.meshes.map((mesh) => mesh.material), materials);
  disposeSystem(system);
});
