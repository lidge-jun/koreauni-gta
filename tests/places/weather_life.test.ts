/**
 * 'weather_life' on the real map: every coordinate against public/data/world.json, the way from dry to rain and back,
 * the budget (4 draw calls, no lights, no colliders), distances, the notice, and complete disposal.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import { createEnvironment } from '../../src/app/environment.ts';
import { createRandom } from '../../src/app/random.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { RayHit } from '../../src/contracts/physics.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { Voice } from '../../src/gameplay/voice.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { WorldClearanceIndex, pointInOgeoriChamsariBox } from '../../src/places/landmark_craft/clearance.ts';
import { familyOf } from '../../src/ui/feats.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import {
  CULL_DISTANCE_M, DRIFT_RADIUS_M, DRIFT_ZONES, GINKGO, MAX_DRAW_CALLS, MAX_DRIFT, MIST, MODULE_NAME, PETAL, PUDDLE_DRY_S, PUDDLE_FILL_S,
  PUDDLE_OFFSET_M, PUDDLE_SAMPLES, PUDDLE_SITES, STAND_HALF_D, STAND_HALF_W, STAND_SLOTS, TOAST_COOLDOWN_S, TOAST_SETTLE_S,
  UMBRELLA_STAND_SITES, createModule, createStandGeometry, createUmbrellaGeometry, createWeatherLife, driftAt, fitPlane, stepPuddle, toWorld,
} from '../../src/places/weather_life/index.ts';
import type { WeatherLifeSystem } from '../../src/places/weather_life/index.ts';

const ROOT = new URL('../../', import.meta.url), UP = new Vector3(0, 1, 0);

let world: WorldQuery | null = null, index: WorldClearanceIndex | null = null;
function realWorld(): WorldQuery {
  if (world) return world;
  for (const f of ['world.json', 'nav.bin']) assert.ok(existsSync(new URL('public/data/' + f, ROOT)), 'public/data/' + f + ' is needed for the checks on the real map');
  const b = readFileSync(new URL('public/data/nav.bin', ROOT));
  return world = createWorld(JSON.parse(readFileSync(new URL('public/data/world.json', ROOT), 'utf8')) as WorldFile, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}
const clearance = (): WorldClearanceIndex => (index ??= new WorldClearanceIndex(realWorld()));

type Env = { -readonly [K in keyof EnvironmentPort]: EnvironmentPort[K] };

function rig(at: readonly [number, number] = [-128, -112]) {
  const w = realWorld(), scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.12, 5000), hud = emptyHud(), rnd = createRandom(20261225);
  const env: Env = {
    clockMinutes: 14 * 60, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1,
    setClock(m) { env.clockMinutes = m; }, setWeather(v) { env.weather = v; },
  };
  const count = { colliders: 0 }, ground: { hit: ((x: number, y: number, z: number) => RayHit | null) | null } = { hit: null };
  const physics = {
    addStatic() { return ++count.colliders; }, addDynamic() { count.colliders++; }, addProxy() { count.colliders++; }, removeOwner() {},
    raycast: (o: { x: number; y: number; z: number }) => ground.hit?.(o.x, o.y, o.z) ?? null,
  };
  const player = { position: { x: 0, y: 0, z: 0 } };
  const s = {
    world: w, scene, camera, environment: env, physics, hud, places: { all: () => [] }, quality: { current: { propDensity: 1 } },
    entities: { playerId: 1, get: () => player }, random: (n: string) => rnd.stream(n),
  } as unknown as Services;
  const go = (x: number, z: number): void => {
    const y = w.ground(x, z)?.y ?? 0;
    Object.assign(player.position, { x, y, z });
    camera.position.set(x, y + 3, z);
    camera.updateMatrixWorld();
  };
  go(at[0], at[1]);
  const mod = createWeatherLife(s);
  let tick = 0;
  /** Runs the module for some seconds. The rain value follows the weather at once unless a test sets it itself. */
  const run = (seconds: number, step = 0.1): void => {
    for (let t = 0; t < seconds - 1e-9; t += step) { tick++; mod.tick!.resolve!({ tick, dt: step, timeS: t }); mod.frame!.animate!({ frameDt: step, alpha: 1, tick }); }
  };
  const weather = (v: string): void => { env.weather = v as Env['weather']; env.rain = v === 'rain' ? 1 : 0; env.wetness = v === 'rain' ? 0.6 : env.wetness; };
  const start = async (): Promise<WeatherLifeSystem> => { hud.screen = 'playing'; await mod.init(); return mod.system!; };
  return { s, scene, camera, env, hud, mod, count, ground, player, go, run, weather, start };
}

const rim = (p: (typeof PUDDLE_SITES)[number]): (readonly [number, number])[] => PUDDLE_SAMPLES.map(([u, v]) => toWorld(p, u * p.halfL, v * p.halfW));

test('1. registers as independent GameModule weather_life; a second init changes nothing', async () => {
  const h = rig(), mod = createModule(h.s);
  assert.equal(mod.name, 'weather_life');
  assert.equal(MODULE_NAME, 'weather_life');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('2. 18 to 24 puddles cover all five areas of the brief, with unique names and room between them', () => {
  assert.ok(PUDDLE_SITES.length >= 18 && PUDDLE_SITES.length <= 24, String(PUDDLE_SITES.length));
  assert.equal(new Set(PUDDLE_SITES.map((p) => p.id)).size, PUDDLE_SITES.length);
  for (const z of ['central_plaza', 'main_hall', 'minju', 'chamsari', 'anam_ro']) assert.ok(PUDDLE_SITES.filter((p) => p.zone === z).length >= 4, z);
  PUDDLE_SITES.forEach((p, i) => { for (const q of PUDDLE_SITES.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > p.halfL + q.halfL + 1, p.id + ' / ' + q.id); });
});

test('3. every puddle lies outside buildings, terrain holes, roadways, water, steps and the Ogeori entrance', () => {
  const w = realWorld(), ix = clearance();
  for (const p of PUDDLE_SITES) for (const [x, z] of rim(p)) {
    assert.equal(w.buildingAt(x, z), null, p.id + ' reaches into a building');
    assert.ok(ix.buildingDistance(x, z) >= 0.25, p.id + ' touches a wall');
    assert.equal(ix.inHole(x, z, 1), false, p.id + ' reaches into a terrain hole');
    assert.ok(ix.roadEdgeDistance(x, z) >= 0.3, p.id + ' reaches onto the roadway: ' + ix.roadEdgeDistance(x, z).toFixed(2));
    assert.equal(pointInOgeoriChamsariBox(x, z), false, p.id);
    const g = w.ground(x, z);
    assert.ok(g && !['water', 'indoor', 'ice', 'stairs'].includes(g.surface), p.id + ' on ' + g?.surface);
  }
});

test('4. puddles stand where their names say: beside the named roads and landmarks of world.json', () => {
  const w = realWorld(), near = (p: { x: number; z: number }, name: RegExp): number => Math.min(...w.roads.filter((r) => r.name && name.test(r.name)).flatMap((r) => r.points.slice(1).map((b, i) => {
    const a = r.points[i]!, dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
  })));
  for (const p of PUDDLE_SITES) {
    if (p.zone === 'chamsari') assert.ok(near(p, /^고려대로24길$/) < 9, p.id + ' ' + near(p, /^고려대로24길$/));
    if (p.zone === 'anam_ro') assert.ok(near(p, /^안암로$/) < 14, p.id + ' ' + near(p, /^안암로$/));
    if (p.zone === 'main_hall') assert.ok(Math.hypot(p.x + 140, p.z + 128) < 34, p.id);
    if (p.zone === 'minju') assert.ok(Math.hypot(p.x + 100, p.z - 108) < 36, p.id);
    if (p.zone === 'central_plaza') assert.ok(Math.hypot(p.x + 45, p.z + 40) < 90, p.id);
  }
});

test('5. the water lies 3.5 cm over the paving along the slope of the ground, from the middle to the rim', async () => {
  const h = rig(), sys = await h.start(), w = realWorld(), m = new Matrix4(), at = new Vector3(), q = new Quaternion(), size = new Vector3();
  for (const p of PUDDLE_SITES) {
    h.go(p.x, p.z);
    h.weather('rain');
    h.run(0.2);
    let found = false;
    for (let i = 0; i < sys.puddles.count; i++) {
      sys.puddles.getMatrixAt(i, m);
      m.decompose(at, q, size);
      if (Math.hypot(at.x - p.x, at.z - p.z) > 0.05) continue;
      found = true;
      const up = UP.clone().applyQuaternion(q), n = w.ground(p.x, p.z)!.normal;
      assert.ok(up.dot(new Vector3(n.x, n.y, n.z).normalize()) > Math.cos(0.06), p.id + ' does not follow the ground');
      for (const [x, z] of rim(p)) {
        const y = at.y - (up.x * (x - at.x) + up.z * (z - at.z)) / up.y, gap = y - (w.ground(x, z)!.y + p.lift);
        assert.ok(gap > 0.012 && gap < 0.065, p.id + ' gap ' + gap.toFixed(3));
        if (x === p.x && z === p.z) assert.ok(Math.abs(gap - PUDDLE_OFFSET_M) < 0.02);
      }
    }
    assert.ok(found, p.id + ' is not drawn');
  }
  h.mod.dispose();
});

test('6. a raised pavement that only the physics knows lifts the puddle; a single bench under one ray does not', async () => {
  const p = PUDDLE_SITES.find((q) => q.id === 'puddle_mj_north')!, h = rig([p.x, p.z]), sys = await h.start(), w = realWorld(), m = new Matrix4();
  const height = (): number => { for (let i = 0; i < sys.puddles.count; i++) { sys.puddles.getMatrixAt(i, m); if (Math.hypot(m.elements[12]! - p.x, m.elements[14]! - p.z) < 0.05) return m.elements[13]!; } throw new Error('not drawn'); };
  const hit = (x: number, y: number, z: number, from: number): RayHit => ({ point: { x, y, z }, normal: { x: 0, y: 1, z: 0 }, distance: from - y, entity: null, surface: 'sidewalk' });
  h.weather('rain');
  h.run(1);
  const flat = height();
  h.ground.hit = (x, y, z) => (Math.hypot(x - p.x, z - p.z) < 0.01 ? hit(x, w.ground(x, z)!.y + 0.3, z, y) : null);
  h.run(4);
  assert.ok(Math.abs(height() - flat) < 1e-4, 'one ray moved the puddle');
  h.ground.hit = (x, y, z) => hit(x, w.ground(x, z)!.y + 0.13, z, y);
  h.run(4);
  assert.ok(Math.abs(height() - flat - 0.13) < 1e-3, 'raised by ' + (height() - flat));
  h.mod.dispose();
});

test('7. clear and cloudy weather: puddles are hidden and cost no draw call', async () => {
  const h = rig(), sys = await h.start();
  for (const v of ['clear', 'cloudy']) {
    h.weather(v);
    h.run(3);
    assert.equal(sys.puddleLevel, 0);
    assert.equal(sys.puddles.visible, false);
    assert.equal(sys.puddles.count, 0);
  }
  h.mod.dispose();
});

test('8. clear -> rain -> dry: puddles fill smoothly, dry slowly, and are gone at the end', async () => {
  const h = rig(), sys = await h.start();
  h.run(1);
  h.weather('rain');
  h.run(1);
  const first = sys.puddleLevel;
  assert.ok(first > 0 && first < 0.2, 'no jump at the start: ' + first);
  assert.equal(sys.puddles.visible, true);
  let last = first;
  for (let i = 0; i < 20; i++) { h.run(1); assert.ok(sys.puddleLevel >= last); assert.ok(sys.puddleLevel - last < 0.1); last = sys.puddleLevel; }
  assert.equal(last, 1);
  assert.equal(sys.materials.level.value, 1);
  h.weather('clear');
  assert.ok(h.env.wetness > 0);
  h.run(PUDDLE_DRY_S / 2);
  assert.ok(sys.puddleLevel > 0.4 && sys.puddleLevel < 0.6, 'half dry: ' + sys.puddleLevel);
  assert.equal(sys.puddles.visible, true);
  h.run(PUDDLE_DRY_S / 2 + 1);
  assert.equal(sys.puddleLevel, 0);
  assert.equal(sys.puddles.visible, false);
  assert.equal(sys.puddles.count, 0);
  h.mod.dispose();
});

test('9. a storm fills puddles although the environment has no rain value for it; a photo preset wets the ground at once', async () => {
  const storm = { weather: 'storm', rain: 0, wetness: 0 };
  assert.ok(Math.abs(stepPuddle(0, storm, PUDDLE_FILL_S / 2) - 0.5) < 1e-9);
  assert.equal(stepPuddle(0, { weather: 'rain', rain: 1, wetness: 1 }, 1 / 60), 1);
  assert.ok(stepPuddle(0, { weather: 'rain', rain: 0.01, wetness: 0 }, 1 / 60) < 0.01);
  assert.ok(stepPuddle(1, { weather: 'clear', rain: 0, wetness: 0 }, 1) < stepPuddle(1, { weather: 'clear', rain: 0.5, wetness: 0.5 }, 1), 'dry streets: the rest goes sooner');
  const h = rig(), sys = await h.start();
  h.weather('storm');
  h.run(PUDDLE_FILL_S + 1);
  assert.equal(sys.puddleLevel, 1);
  assert.equal(sys.puddles.visible, true);
  assert.equal(sys.materials.rain.value, 1);
  h.mod.dispose();
});

test('10. with the real environment of the game, setWeather() brings puddles and takes them away', async () => {
  const h = rig(), { port, module } = createEnvironment();
  (h.s as { environment: EnvironmentPort }).environment = port;
  const sys = await h.start(), run = (seconds: number): void => { for (let t = 0; t < seconds; t += 0.1) { module.tick!.script!({ tick: 0, dt: 0.1, timeS: t }); h.run(0.1); } };
  port.setWeather('rain', 25);
  run(40);
  assert.equal(sys.puddleLevel, 1);
  port.setWeather('clear', 25);
  run(PUDDLE_DRY_S + 2);
  assert.equal(sys.puddles.visible, false);
  h.mod.dispose();
});

test('11. 8 to 12 umbrella stands cover all five entrances and pass every rule of the brief on the real map', () => {
  const w = realWorld(), ix = clearance(), others = [...allCampusMonumentSites().map((q) => [q.id, q.x, q.z] as const), ...allInteractionPoints().map((q) => [q.id, q.at[0], q.at[1]] as const)];
  assert.ok(UMBRELLA_STAND_SITES.length >= 8 && UMBRELLA_STAND_SITES.length <= 12);
  const doors: Record<string, readonly [number, number]> = { main_gate: [0, 0], central_library: [9.8, -271.4], lg_posco: [84.8, -205.4], anam_hospital: [-609.9, 56.2] };
  const hana = [[-794.1, 417.4], [-687.1, 351.4]] as const;
  for (const z of ['main_gate', 'central_library', 'lg_posco', 'anam_hospital', 'hana_square']) assert.equal(UMBRELLA_STAND_SITES.filter((p) => p.zone === z).length, 2, z);
  for (const p of UMBRELLA_STAND_SITES) {
    const door = p.zone === 'hana_square' ? hana : [doors[p.zone]!];
    assert.ok(Math.min(...door.map(([x, z]) => Math.hypot(p.x - x, p.z - z))) < 14, p.id + ' is far from its entrance');
    for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const [x, z] = toWorld(p, u * STAND_HALF_W, v * STAND_HALF_D);
      assert.equal(w.buildingAt(x, z), null, p.id + ' stands in a building');
      assert.equal(ix.inHole(x, z, 0.3), false, p.id + ' stands over a terrain hole');
      assert.equal(pointInOgeoriChamsariBox(x, z), false, p.id);
    }
    const road = ix.boxRoadEdgeDistance(p.x, p.z, STAND_HALF_W, STAND_HALF_D, p.yaw), way = ix.estimateSidewalkPassage(p.x, p.z, STAND_HALF_W, STAND_HALF_D, p.yaw);
    assert.ok(road >= 1.2, p.id + ' is ' + road.toFixed(2) + ' m from the roadway');
    assert.ok(way >= 1.8, p.id + ' leaves ' + way.toFixed(2) + ' m to pass');
    assert.ok(ix.boxBuildingDistance(p.x, p.z, STAND_HALF_W, STAND_HALF_D, p.yaw) >= 0.1, p.id + ' touches a wall');
    for (const [id, x, z] of others) assert.ok(Math.hypot(p.x - x, p.z - z) > 1.2, p.id + ' stands on ' + id);
  }
});

test('12. stands and umbrellas keep to their footprint, and umbrellas fit under the hood', () => {
  const g = createStandGeometry(), u = createUmbrellaGeometry();
  g.computeBoundingBox();
  u.computeBoundingBox();
  const b = g.boundingBox!, c = u.boundingBox!;
  assert.ok(b.max.x <= STAND_HALF_W && -b.min.x <= STAND_HALF_W && b.max.z <= STAND_HALF_D && -b.min.z <= STAND_HALF_D, JSON.stringify(b));
  assert.ok(b.min.y < 0 && b.max.y < 1.7);
  assert.ok(Math.abs(c.min.y) < 1e-6 && c.max.y > 0.8 && c.max.y < 1.2);
  for (const q of [g, u]) { assert.ok(q.getAttribute('color')); q.dispose(); }
});

test('13. rain fills the stands with umbrellas of many colours; dry weather empties them again', async () => {
  const p = UMBRELLA_STAND_SITES[0]!, h = rig([p.x, p.z]), sys = await h.start(), here = UMBRELLA_STAND_SITES.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < CULL_DISTANCE_M);
  h.run(1);
  const dry = sys.umbrellas.count;
  assert.equal(dry, here.reduce((n, q) => n + q.dry, 0));
  assert.equal(sys.stands.count, here.length);
  h.weather('rain');
  h.run(15);
  const some = sys.umbrellas.count;
  h.run(40);
  const wet = sys.umbrellas.count;
  assert.ok(dry < some && some < wet, dry + ' ' + some + ' ' + wet);
  assert.equal(wet, here.reduce((n, q) => n + q.wet, 0));
  for (const q of UMBRELLA_STAND_SITES) assert.ok(q.dry >= 1 && q.wet > q.dry && q.wet <= STAND_SLOTS);
  const colours = new Set(Array.from({ length: wet }, (_, i) => [0, 1, 2].map((k) => sys.umbrellas.instanceColor!.array[i * 3 + k]!.toFixed(2)).join()));
  assert.ok(colours.size >= 5, colours.size + ' colours');
  h.weather('clear');
  h.run(70);
  assert.equal(sys.umbrellas.count, dry);
  h.mod.dispose();
});

test('14. budget: at most 4 draw calls in any weather, no lights, no shadows, no colliders, only finite matrices', async () => {
  const h = rig([-2, 6]), sys = await h.start(), m = new Matrix4();
  for (const v of ['clear', 'cloudy', 'rain', 'storm', 'clear']) {
    h.weather(v);
    h.run(12);
    assert.ok(sys.visibleDrawCalls <= MAX_DRAW_CALLS, v);
    let meshes = 0;
    sys.root.traverse((o) => {
      assert.ok(!(o as { isLight?: boolean }).isLight, 'a light');
      if (!(o instanceof Mesh)) return;
      meshes++;
      assert.equal(o.castShadow, false, o.name);
      assert.ok(!Array.isArray(o.material), o.name + ' would cost more than one call');
      assert.ok(o instanceof InstancedMesh);
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); assert.ok(m.elements.every(Number.isFinite), o.name + ' ' + i); }
    });
    assert.equal(meshes, 4);
  }
  h.weather('rain');
  h.run(8);
  assert.equal(sys.visibleDrawCalls, 4, 'puddles, mist, stands and umbrellas at the main gate');
  assert.equal(MAX_DRAW_CALLS, 4);
  assert.equal(sys.stats.pointLights, 0);
  assert.equal(h.count.colliders, 0);
  assert.equal(sys.materials.puddle.depthWrite, false);
  assert.equal(sys.materials.puddle.transparent, true);
  assert.equal(sys.materials.drift.depthWrite, false);
  h.mod.dispose();
});

test('15. puddles, stands and umbrellas are left out beyond 120 m on the ground, whatever the height of the camera', async () => {
  const h = rig(), sys = await h.start();
  h.weather('rain');
  h.run(20);
  const expected = (x: number, z: number, list: readonly { x: number; z: number }[]): number => list.filter((q) => Math.hypot(q.x - x, q.z - z) < CULL_DISTANCE_M).length;
  for (const [x, z] of [[-128, -112], [-412, 410], [5, -270], [-610, 60], [0, 0]] as const) {
    h.go(x, z);
    h.camera.position.y += 90;
    h.run(0.1);
    assert.equal(sys.puddles.count, expected(x, z, PUDDLE_SITES), 'puddles at ' + x + ', ' + z);
    assert.equal(sys.stands.count, expected(x, z, UMBRELLA_STAND_SITES), 'stands at ' + x + ', ' + z);
  }
  h.go(900, 560);
  h.run(0.1);
  assert.equal(sys.puddles.visible || sys.stands.visible || sys.umbrellas.visible, false);
  assert.equal(CULL_DISTANCE_M, 120);
  h.mod.dispose();
});

const kindsOf = (sys: WeatherLifeSystem): number[] => Array.from({ length: sys.drift.count }, (_, i) => (sys.drift.geometry as BufferGeometry).getAttribute('aKind').getX(i));

test('16. petals and ginkgo leaves drift within 45 m of the player, more of them on the campus axis than elsewhere', async () => {
  const h = rig([-216, -124]), sys = await h.start(), m = new Matrix4();
  h.run(20);
  const axis = sys.drift.count, kinds = kindsOf(sys);
  assert.ok(axis > 60 && axis <= MAX_DRIFT, String(axis));
  assert.ok(kinds.includes(PETAL) && kinds.includes(GINKGO) && !kinds.includes(MIST));
  for (let i = 0; i < sys.drift.count; i++) {
    sys.drift.getMatrixAt(i, m);
    const [x, y, z] = [m.elements[12]!, m.elements[13]!, m.elements[14]!];
    assert.ok(Math.hypot(x - h.player.position.x, z - h.player.position.z) <= DRIFT_RADIUS_M);
    assert.ok(y > realWorld().ground(x, z)!.y - 1.5 && y < h.player.position.y + 25);
  }
  h.go(-412, 410);
  h.run(25);
  assert.ok(sys.drift.count > 0 && sys.drift.count < axis * 0.6, 'elsewhere ' + sys.drift.count + ', on the axis ' + axis);
  const q = { weight: 0, blossom: 0 };
  for (const z of DRIFT_ZONES) { driftAt(z.x, z.z, q); assert.ok(q.weight > 0.9, z.id); }
  assert.deepEqual(DRIFT_ZONES.map((z) => z.label), ['정문', '중앙광장', '본관 잔디', '다람쥐길', '인촌기념관']);
  h.mod.dispose();
});

test('17. rain turns petals into mist, wind carries them, and indoors nothing drifts', async () => {
  const h = rig([-128, -112]), sys = await h.start(), m = new Matrix4();
  h.run(12);
  // Mean way of the particles between two frames follows the breeze.
  const before = Array.from({ length: sys.drift.count }, (_, i) => { sys.drift.getMatrixAt(i, m); return m.elements[12]!; });
  h.run(0.1);
  const moved = before.filter((x, i) => { sys.drift.getMatrixAt(i, m); return Math.abs(m.elements[12]! - x) > 1e-4; }).length;
  assert.ok(moved > before.length * 0.5, 'nothing moves');
  h.weather('rain');
  h.run(10);
  const wet = kindsOf(sys);
  assert.ok(wet.length > 10 && wet.every((k) => k === MIST), 'mist only: ' + wet.join(''));
  assert.equal(sys.stats.mist, wet.length);
  const tint = sys.drift.geometry.getAttribute('aTint');
  for (let i = 0; i < wet.length; i++) assert.ok(tint.getW(i) <= 0.12, 'mist has to stay faint');
  h.weather('clear');
  h.run(12);
  assert.ok(kindsOf(sys).length > 10 && kindsOf(sys).every((k) => k !== MIST));
  const b = realWorld().findByName('본관')[0]!, cx = b.ring.reduce((n, p) => n + p[0], 0) / b.ring.length, cz = b.ring.reduce((n, p) => n + p[1], 0) / b.ring.length;
  assert.ok(realWorld().buildingAt(cx, cz));
  h.go(cx, cz);
  h.run(4);
  assert.equal(sys.drift.visible, false, 'petals inside the main hall');
  h.mod.dispose();
});

test('18. one short notice per change between dry and rain, at least 120 s apart, none for a passing photo preset', async () => {
  const h = rig(), sys = await h.start(), bodies = new Set<string>(), voice = new Voice();
  let tick = 0;
  // The order of the game: the voice rewrites the list in 'script', the module adds to it in 'resolve'.
  const run = (seconds: number): void => { for (let i = 0; i < seconds * 10; i++) { tick += 6; voice.tick(tick, h.hud); h.mod.tick!.resolve!({ tick, dt: 0.1, timeS: 0 }); for (const t of h.hud.toasts) bodies.add(t.id + t.body); } };
  run(5);
  assert.equal(bodies.size, 0, 'the weather at the start is no news');
  h.weather('cloudy');
  run(5);
  assert.equal(bodies.size, 0, 'clouds are no news');
  h.weather('rain');
  run(1);
  h.weather('clear');
  run(5);
  assert.equal(bodies.size, 0, 'a preset of one second is no news');
  h.weather('rain');
  run(TOAST_SETTLE_S + 0.5);
  assert.equal(h.hud.toasts.length, 1);
  const [t] = h.hud.toasts;
  assert.match(t!.body, /[가-힣].* — .*[가-힣]/);
  assert.equal(familyOf(t!), null, 'must not be taken for a trick');
  assert.ok(t!.id < 0, 'must not swallow later notices of the game');
  voice.toast('상권 정산', '켜진 간판 3개');
  run(1);
  assert.equal(h.hud.toasts.length, 2, 'both notices are shown');
  run(8);
  assert.equal(h.hud.toasts.length, 0, 'gone after its time');
  h.weather('clear');
  run(20);
  h.weather('rain');
  run(20);
  assert.equal(bodies.size, 2, 'only the notice of the game was added within the pause');
  run(TOAST_COOLDOWN_S);
  h.weather('clear');
  run(5);
  assert.equal(bodies.size, 3);
  assert.match(sys.stats.notice!, /그쳤|걷힌|접는/);
  assert.equal(TOAST_COOLDOWN_S, 120);
  h.mod.dispose();
  assert.equal(h.hud.toasts.length, 0, 'dispose takes the notice away');
});

test('19. reset() goes back to dry streets and base umbrellas', async () => {
  const h = rig([0, 0]), sys = await h.start();
  h.weather('rain');
  h.run(60);
  h.weather('clear');
  h.mod.reset!(1);
  assert.equal(sys.puddleLevel, 0);
  assert.equal(sys.puddles.visible, false);
  assert.equal(sys.umbrellas.count, UMBRELLA_STAND_SITES.filter((q) => Math.hypot(q.x, q.z) < CULL_DISTANCE_M).reduce((n, q) => n + q.dry, 0));
  h.mod.dispose();
});

test('20. dispose() frees every geometry, material and instance buffer once, leaves the scene empty, and may be called again', async () => {
  const h = rig([0, 0]), sys = await h.start(), freed = new Map<object, number>(), all = new Set<object>();
  h.weather('rain');
  h.run(5);
  const watch = (o: { addEventListener(k: 'dispose', f: () => void): void }): void => { if (!all.has(o)) { all.add(o); o.addEventListener('dispose', () => freed.set(o, (freed.get(o) ?? 0) + 1)); } };
  sys.root.traverse((o) => {
    if (!(o instanceof InstancedMesh)) return;
    watch(o as never);
    watch(o.geometry as never);
    watch(o.material as never);
    for (const v of Object.values(o.material as Material)) assert.ok(!(v as { isTexture?: boolean } | null)?.isTexture, 'the module owns no texture');
  });
  assert.equal(all.size, 12);
  h.mod.dispose();
  h.mod.dispose();
  sys.dispose();
  assert.equal(freed.size, 12);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(sys.root.children.length, 0);
  assert.equal(h.mod.system, null);
  assert.equal(sys.isDisposed, true);
  assert.equal(sys.visibleDrawCalls, 0);
  h.run(0.3);
  h.mod.reset!(1);
  assert.equal(h.scene.children.length, 0);
});

test('21. fitPlane finds a sloping plane and reports what sticks out', () => {
  const dx = [0, 1, -1, 0, 0], dz = [0, 0, 0, 1, -1], g = fitPlane(dx, dz, dx.map((x, i) => 5 + 0.1 * x - 0.2 * dz[i]!));
  assert.ok(Math.abs(g.y - 5) < 1e-9 && g.off < 1e-9);
  assert.ok(Math.abs(g.nx / g.ny + 0.1) < 1e-9 && Math.abs(g.nz / g.ny - 0.2) < 1e-9);
  assert.ok(fitPlane(dx, dz, [5.2, 5, 5, 5, 5]).off > 0.1);
});

test('22. src/app/modules.ts registers weatherLife right after nightCampus', () => {
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  assert.match(modules, /^import \{ createModule as weatherLife \} from '\.\.\/places\/weather_life\/module\.ts';$/m);
  assert.match(modules, /nightCampus,(?: campusFestival,)?(?: campusClubFair,)?(?: campusCatShelters,)? weatherLife,/);
});
