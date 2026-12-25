/**
 * 'campus_skies' on the real map: every coordinate against public/data/world.json, the flocks, the lights at night, the leaves high over the
 * squares, the budget (at most 3 draw calls, no lights, no shadows, no colliders, 160 m), broken input, disposal, and the wiring patch.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { createEnvironment } from '../../src/app/environment.ts';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { site as plaza } from '../../src/places/campus/generated/central_plaza.ts';
import { createLandmark } from '../../src/places/campus/landmark.ts';
import { WAKE_LIFE_S } from '../../src/places/campus_living_fx/index.ts';
import { STONE_LANTERN_SITES } from '../../src/places/campus_monuments/sites.ts';
import {
  BIRD_MAX_M, BIRD_MIN_M, BIRD_NIGHT_LIMIT, BIRD_RAIN_LIMIT, CULL_DISTANCE_M, FIREFLY, FLY_NIGHT_START, FLY_RAIN_LIMIT, FLY_SITES, GINKGO, LEAF_MAX_M, LEAF_MIN_M, LEAF_RAIN_LIMIT, LEAF_ZONES,
  MAGPIE, MAPLE, MAX_BIRDS, MAX_DRAW_CALLS, MAX_FLIES, MAX_HIGH_LEAVES, MODULE_NAME, MOTH, ORBITS, PIGEON, birdPresence, createBird, createCampusSkies, createModule, flyStrength, leafStrength,
} from '../../src/places/campus_skies/index.ts';
import type { CampusSkiesSystem, SkyBatch } from '../../src/places/campus_skies/index.ts';
import { WorldClearanceIndex, pointInRing } from '../../src/places/landmark_craft/clearance.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT = new URL('../../', import.meta.url);

let world: WorldQuery | null = null, index: WorldClearanceIndex | null = null;
/** The real map with the floors of 중앙광장, as the module 'campus' registers them. */
function realWorld(): WorldQuery {
  if (world) return world;
  for (const f of ['world.json', 'nav.bin']) assert.ok(existsSync(new URL('public/data/' + f, ROOT)), 'public/data/' + f + ' is needed for the checks on the real map');
  const b = readFileSync(new URL('public/data/nav.bin', ROOT));
  world = createWorld(JSON.parse(readFileSync(new URL('public/data/world.json', ROOT), 'utf8')) as WorldFile, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  for (const f of createLandmark({} as Services, {} as never, { site: plaza, label: '', buildingIds: [] }).place.floors) world.registerFloor('central_plaza', f);
  return world;
}
const clearance = (): WorldClearanceIndex => (index ??= new WorldClearanceIndex(realWorld()));
const groundY = (x: number, z: number): number => { const w = realWorld(); return w.ground(x, z)?.y ?? w.terrainHeight(x, z); };

type Env = { -readonly [K in keyof EnvironmentPort]: EnvironmentPort[K] };
/** Between 본관, 중앙광장 and 민주광장 */
const CAMPUS = [-110, -40] as const;

function rig(at: readonly [number, number] = CAMPUS) {
  const w = realWorld(), scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.12, 5000), physics = { calls: 0 };
  const env: Env = {
    clockMinutes: 14 * 60, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1,
    setClock(m) { env.clockMinutes = m; }, setWeather(v) { env.weather = v; },
  };
  const quality = { current: { propDensity: 1 } };
  const s = {
    world: w, scene, camera, environment: env, quality, physics: new Proxy({}, { get: () => () => { physics.calls++; return null; } }),
  } as unknown as Services;
  const look = (x: number, z: number, y = groundY(x, z) + 1.7): void => { camera.position.set(x, y, z); camera.updateMatrixWorld(); };
  look(...at);
  const mod = createCampusSkies(s);
  const run = (seconds: number, step = 1 / 60, each?: () => void): void => {
    for (let i = 0, n = Math.round(seconds / step); i < n; i++) { mod.frame!.animate!({ frameDt: step, alpha: 1, tick: i }); each?.(); }
  };
  const start = async (): Promise<CampusSkiesSystem> => { await mod.init(); return mod.system!; };
  return { s, scene, camera, env, mod, quality, physics, look, run, start };
}

interface Item { x: number; y: number; z: number; size: number; r: number; g: number; b: number; a: number; look: readonly [number, number, number, number]; up: Vector3; ahead: Vector3 }
function items(batch: SkyBatch): Item[] {
  const m = new Matrix4(), tint = batch.mesh.geometry.getAttribute('aTint'), look = batch.mesh.geometry.getAttribute('aLook');
  return Array.from({ length: batch.mesh.count }, (_, i) => {
    batch.mesh.getMatrixAt(i, m);
    const e = m.elements, size = Math.hypot(e[4], e[5], e[6]);
    return {
      x: e[12], y: e[13], z: e[14], size, r: tint.getX(i), g: tint.getY(i), b: tint.getZ(i), a: tint.getW(i),
      look: [look.getX(i), look.getY(i), look.getZ(i), look.getW(i)], up: new Vector3(e[4], e[5], e[6]).normalize(), ahead: new Vector3(e[8], e[9], e[10]).normalize(),
    };
  });
}
const mean = (list: readonly number[]): number => list.reduce((n, v) => n + v, 0) / list.length;
const gap = (a: { x: number; z: number }, x: number, z: number): number => Math.hypot(a.x - x, a.z - z);
const all = (sys: CampusSkiesSystem): readonly SkyBatch[] => [sys.soaringBirds, sys.lanternFireflies, sys.highLeaves];
function assertSound(sys: CampusSkiesSystem, what: string): void {
  for (const b of all(sys)) {
    const m = new Matrix4();
    for (let i = 0; i < b.mesh.count; i++) { b.mesh.getMatrixAt(i, m); assert.ok(m.elements.every(Number.isFinite), what + ': matrix of ' + b.mesh.name); }
    for (const c of items(b)) assert.ok([c.r, c.g, c.b, ...c.look].every(Number.isFinite) && c.a > 0 && c.a <= 1, what + ': ' + b.mesh.name + ' ' + JSON.stringify(c));
    assert.equal(b.mesh.visible, b.mesh.count > 0, what + ': an empty mesh has to be hidden');
  }
}

test('1. registers as independent GameModule campus_skies; a second init changes nothing', async () => {
  const h = rig(), mod = createModule(h.s);
  assert.equal(mod.name, 'campus_skies');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('2. four flocks of 32 to 40 birds, magpies and pigeons, over all five places', () => {
  const w = realWorld();
  assert.equal(ORBITS.length, 4);
  assert.ok(MAX_BIRDS >= 32 && MAX_BIRDS <= 40, MAX_BIRDS + ' birds');
  assert.deepEqual(new Set(ORBITS.map((o) => o.species)), new Set(['magpie', 'pigeon']));
  assert.deepEqual(new Set(ORBITS.map((o) => o.shape)), new Set(['ring', 'eight']));
  for (const o of ORBITS) assert.ok(Math.abs(Math.hypot(o.ux, o.uz) - 1) < 0.002, o.id);
  const middle = (name: string): [number, number] => { const b = w.findByName(name)[0]; assert.ok(b, name); return [mean(b.ring.map((p) => p[0])), mean(b.ring.map((p) => p[1]))]; };
  const hill = w.areas.find((a) => a.id === '786081238')!;
  assert.equal(hill.name, '애기능동산');
  const places: [string, number, number][] = [['본관', ...middle('본관')], ['중앙광장', -60, -45], ['민주광장', -110, 105], ['인촌기념관', ...middle('인촌기념관')], ['자연계', mean(hill.ring.map((p) => p[0])), mean(hill.ring.map((p) => p[1]))]];
  for (const [name, x, z] of places) assert.ok(ORBITS.some((o) => gap(o, x, z) < o.a + 30), name + ' has no birds');
});

test('3. every bird keeps 18 to 36 m above the ground, clear of all roofs and of its neighbours, on a closed lap', async () => {
  const w = realWorld();
  for (const o of ORBITS) {
    const h = rig([o.x, o.z]), sys = await h.start(), course = sys.flocks.courses.find((c) => c.orbit === o)!;
    let most = 0;
    h.run((course.length / o.speed) * 1.5, 0.1, () => {
      const flock = items(sys.soaringBirds).filter((b) => gap(b, o.x, o.z) < o.a + 16);
      most = Math.max(most, flock.length);
      flock.forEach((b, i) => {
        const up = b.y - groundY(b.x, b.z), house = w.buildingAt(b.x, b.z);
        assert.ok(up >= BIRD_MIN_M && up <= BIRD_MAX_M, o.id + ' at ' + up.toFixed(1) + ' m');
        if (house) assert.ok(b.y - house.roofY > 2, o.id + ' touches ' + house.name);
        for (let k = 0; k < i; k++) assert.ok(Math.hypot(b.x - flock[k].x, b.y - flock[k].y, b.z - flock[k].z) > 1.2, o.id + ': two birds collide');
      });
    });
    assert.equal(most, o.count, o.id);
    course.at(0, 0);
    const { x, z, dirX, dirZ } = course;
    course.at(course.length, 0);
    assert.ok(gap(course, x, z) < 1e-6 && Math.abs(course.dirX - dirX) + Math.abs(course.dirZ - dirZ) < 1e-6, o.id + ' is not closed');
    h.mod.dispose();
  }
});

test('4. birds fly forwards at a steady speed, lean into the turn, beat their wings and glide', async () => {
  for (const o of ORBITS) {
    const h = rig([o.x, o.z]), sys = await h.start(), dt = 1 / 30, speeds: number[] = [], lean: number[] = [], power: number[] = [];
    h.run(2, dt);
    let before = items(sys.soaringBirds), old = before.map(() => null as Vector3 | null);
    const kind = o.species === 'magpie' ? MAGPIE : PIGEON;
    for (let n = 0; n < 400; n++) {
      h.run(dt, dt);
      const now = items(sys.soaringBirds);
      if (now.length !== before.length) { before = now; old = now.map(() => null); continue; }
      now.forEach((b, i) => {
        if (gap(b, o.x, o.z) > o.a + 16 || b.look[2] !== kind) return;
        const v = new Vector3(b.x - before[i].x, b.y - before[i].y, b.z - before[i].z).divideScalar(dt), last = old[i];
        speeds.push(v.length() / o.speed);
        assert.ok(v.clone().normalize().dot(b.ahead) > 0.97, o.id + ' does not look where it flies');
        assert.ok(b.up.y > 0.6, o.id + ' flies on its back');
        if (last) lean.push(Math.sign(v.clone().sub(last).setY(0).dot(b.up)));
        power.push(b.look[1]);
        old[i] = v;
      });
      before = now;
    }
    assert.ok(Math.min(...speeds) > 0.6 && Math.max(...speeds) < 1.45, o.id + ' speed ' + Math.min(...speeds) + '..' + Math.max(...speeds));
    assert.ok(mean(lean) > 0.6, o.id + ' leans out of the turn: ' + mean(lean));
    assert.ok(Math.min(...power) < 0.1 && Math.max(...power) > 0.95, o.id + ' never glides or never beats');
    h.mod.dispose();
  }
});

test('5. wings beat several times a second and in no common rhythm', async () => {
  const h = rig([-95, -82]), sys = await h.start(), turns = new Float64Array(MAX_BIRDS);
  let last = items(sys.soaringBirds).map((b) => b.look[0]);
  h.run(2, 1 / 60, () => { const now = items(sys.soaringBirds).map((b) => b.look[0]); if (now.length === last.length) now.forEach((p, i) => { if (p < last[i]) turns[i]++; }); last = now; });
  assert.ok(turns[0] >= 6 && turns[0] <= 13, turns[0] + ' beats in two seconds');
  assert.ok(new Set(last.map((p) => p.toFixed(2))).size > last.length * 0.7);
  h.mod.dispose();
});

test('6. the bird is one light mesh whose parts the shader can tell apart', () => {
  const g = createBird(), part = g.getAttribute('aPart'), p = g.getAttribute('position'), n = g.getAttribute('normal');
  assert.ok(g.index!.count / 3 <= 200, g.index!.count / 3 + ' triangles');
  for (let i = 0; i < part.count; i++) {
    assert.ok([p.getX(i), p.getY(i), p.getZ(i)].every(Number.isFinite) && Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5);
    if (part.getW(i) === 1) assert.equal(Math.sign(p.getX(i)), part.getX(i), 'side of the wing');
  }
  assert.deepEqual([...new Set(Array.from({ length: part.count }, (_, i) => part.getW(i)))].sort(), [0, 1, 2]);
  assert.ok(Math.max(...g.index!.array) < p.count);
  g.dispose();
});

test('7. birds rest in rain from 0.5, in storms and from night 0.75 on; before that they leave one by one', async () => {
  const h = rig(), sys = await h.start(), count = (night: number, rain: number, weather = 'clear'): number => { Object.assign(h.env, { night, rain, weather }); h.run(0.05); assert.equal(sys.soaringBirds.mesh.visible, sys.soaringBirds.mesh.count > 0); return sys.soaringBirds.mesh.count; };
  const full = count(0, 0);
  assert.ok(full > 10);
  assert.equal(count(0, BIRD_RAIN_LIMIT, 'rain'), 0);
  assert.equal(count(0, 1, 'rain'), 0);
  assert.equal(count(0, 0, 'storm'), 0);
  assert.equal(count(BIRD_NIGHT_LIMIT, 0), 0);
  assert.equal(count(1, 0), 0);
  const some = count(0.66, 0);
  assert.ok(some > 0 && some < full, some + ' of ' + full);
  assert.equal(count(0, 0), full);
  assert.deepEqual([BIRD_RAIN_LIMIT, BIRD_NIGHT_LIMIT], [0.5, 0.75]);
  assert.ok(birdPresence({ night: 0.745, rain: 0 }) < 0.02 && birdPresence({ night: 0, rain: 0.495 }) < 0.02, 'no jump at the limits');
  h.mod.dispose();
});

test('8. lights: all 16 stone lanterns, some street lamps, and the woods of 다람쥐길 and 애기능; at most 120', () => {
  const w = realWorld(), ix = clearance(), lanterns = FLY_SITES.filter((p) => p.kind === 'lantern'), forest = FLY_SITES.filter((p) => p.kind === 'forest');
  assert.equal(new Set(FLY_SITES.map((p) => p.id)).size, FLY_SITES.length);
  assert.deepEqual(lanterns.map((p) => [p.id, p.x, p.z]), STONE_LANTERN_SITES.map((p) => [p.id, p.x, p.z]));
  assert.equal(FLY_SITES.filter((p) => p.kind === 'lamp').length, 6);
  assert.ok(MAX_FLIES <= 120 && MAX_FLIES >= 100, MAX_FLIES + ' lights');
  const hill = w.areas.find((a) => a.id === '786081238')!, trail = w.roads.filter((r) => r.name === '다람쥐길'), walks = w.roads.filter((r) => r.name === '애기능 산책로');
  const toPath = (x: number, z: number, roads: typeof trail): number => Math.min(...roads.flatMap((r) => r.points.slice(1).map((b, i) => {
    const a = r.points[i], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
  })));
  assert.equal(forest.filter((p) => p.id.startsWith('squirrel')).length, 4);
  for (const p of forest) {
    const aegi = p.id.startsWith('aegi'), d = toPath(p.x, p.z, aegi ? walks : trail);
    assert.ok(d > 2 && d < 6, p.id + ' lies ' + d.toFixed(1) + ' m from its path');
    if (aegi) assert.ok(pointInRing(p.x, p.z, hill.ring), p.id + ' is not on 애기능동산');
    assert.ok(ix.buildingDistance(p.x, p.z) > p.reach && ix.roadEdgeDistance(p.x, p.z) > p.reach, p.id + ' reaches a wall or a roadway');
    assert.equal(w.ground(p.x, p.z)!.surface, 'grass', p.id);
  }
  for (const p of FLY_SITES) assert.equal(w.buildingAt(p.x, p.z), null, p.id);
});

test('9. fireflies float around their site, over the slope, never in the ground or in a house; moths circle the light', async () => {
  const w = realWorld();
  for (const p of FLY_SITES) {
    const h = rig([p.x, p.z]), sys = await h.start();
    h.env.night = 1;
    let moths = 0, seen = 0;
    h.run(60, 0.5, () => {
      for (const c of items(sys.lanternFireflies)) {
        if (gap(c, p.x, p.z) > p.reach || FLY_SITES.some((q) => q !== p && gap(c, q.x, q.z) <= q.reach)) continue;
        const up = c.y - groundY(c.x, c.z);
        seen++;
        assert.ok(up > 0.3 && up < 5, p.id + ' at ' + up.toFixed(2) + ' m');
        assert.equal(w.buildingAt(c.x, c.z), null, p.id);
        if (p.kind === 'lantern') assert.ok(gap(c, p.x, p.z) > 0.5, p.id + ': inside the stone');
        if (c.look[0] === MOTH) { moths++; assert.ok(Math.abs(c.y - groundY(p.x, p.z) - p.light) < 0.4 && gap(c, p.x, p.z) < 1.2, p.id + ': the moth has lost the light'); }
      }
    });
    assert.ok(seen > 50, p.id + ' stays dark');
    assert.equal(moths > 0, p.moths > 0, p.id);
    h.mod.dispose();
  }
});

test('10. fireflies are warm gold, pulse, and drift slowly without jumps', async () => {
  const h = rig([-125, -107]), sys = await h.start();
  h.env.night = 1;
  h.run(1);
  const first = items(sys.lanternFireflies), low = first.map((c) => c.a), high = first.map((c) => c.a);
  let last = first;
  h.run(5, 1 / 30, () => {
    const now = items(sys.lanternFireflies);
    assert.equal(now.length, last.length);
    now.forEach((c, i) => {
      low[i] = Math.min(low[i], c.a); high[i] = Math.max(high[i], c.a);
      if (c.look[0] !== FIREFLY) return;
      assert.ok(c.r > c.g && c.g > c.b * 2, 'colour');
      assert.ok(Math.hypot(c.x - last[i].x, c.y - last[i].y, c.z - last[i].z) < 1.7 / 30, 'jumps');
    });
    last = now;
  });
  first.forEach((c, i) => { if (c.look[0] === FIREFLY) assert.ok(high[i] > low[i] * 3, 'does not pulse: ' + low[i] + '..' + high[i]); });
  assert.equal(sys.materials.fly.depthWrite, false);
  h.mod.dispose();
});

test('11. lights glow from night 0.45 on and only without rain; by day the mesh is hidden', async () => {
  const h = rig(), sys = await h.start(), on = (night: number, rain: number, weather = 'clear'): boolean => { Object.assign(h.env, { night, rain, weather }); h.run(0.05); assert.equal(sys.lanternFireflies.mesh.visible, sys.lanternFireflies.mesh.count > 0); return sys.lanternFireflies.mesh.visible; };
  assert.equal(on(0, 0), false);
  assert.equal(on(FLY_NIGHT_START - 0.001, 0), false);
  assert.equal(on(FLY_NIGHT_START, 0), true);
  assert.equal(on(1, 0), true);
  assert.equal(on(1, FLY_RAIN_LIMIT, 'rain'), false);
  assert.equal(on(1, 1, 'rain'), false);
  assert.equal(on(1, 0, 'storm'), false);
  assert.equal(FLY_NIGHT_START, 0.45);
  assert.ok(flyStrength({ night: 0.45, rain: 0 }) < 0.3 && flyStrength({ night: 1, rain: 0 }) === 1);
  h.mod.dispose();
});

test('12. leaves: at most 72 over 중앙광장, 본관, 민주광장 and 다람쥐길, always 3 to 14 m up and never in a house', async () => {
  const w = realWorld();
  assert.deepEqual(LEAF_ZONES.map((q) => q.label), ['중앙광장', '본관', '민주광장', '다람쥐길']);
  assert.ok(MAX_HIGH_LEAVES <= 72);
  for (const q of LEAF_ZONES) {
    const h = rig([q.x, q.z]), sys = await h.start(), kinds = new Set<number>();
    let fewest = Infinity;
    h.run(150, 0.25, () => {
      const here = items(sys.highLeaves).filter((c) => gap(c, q.x, q.z) < q.radius + 14);
      fewest = Math.min(fewest, here.length);
      for (const c of here) {
        const up = c.y - groundY(c.x, c.z);
        kinds.add(c.look[0]);
        assert.ok(up >= LEAF_MIN_M && up <= LEAF_MAX_M, q.id + ' at ' + up.toFixed(2) + ' m');
        assert.equal(w.buildingAt(c.x, c.z), null, q.id + ' in a house');
      }
    });
    assert.ok(fewest >= q.count * 0.6, q.id + ' has only ' + fewest);
    assert.deepEqual([...kinds].sort(), [GINKGO, MAPLE]);
    h.mod.dispose();
  }
});

test('13. leaves sink slowly on the wind, far slower than the whirls of campus_living_fx', async () => {
  const h = rig([-60, -45]), sys = await h.start(), start = items(sys.highLeaves), sink: number[] = [], drift: number[] = [];
  h.run(4, 1 / 60);
  const end = items(sys.highLeaves);
  // The same leaf is the one with the same size and colour.
  for (const a of start) { const b = end.find((c) => Math.abs(c.size - a.size) < 1e-6 && c.r === a.r); if (b && gap(b, a.x, a.z) < 6 && b.y < a.y + 1) { sink.push((a.y - b.y) / 4); drift.push(((b.x - a.x) * 0.62 + (b.z - a.z) * 0.78) / 4); } }
  assert.ok(sink.length > 10);
  assert.ok(mean(sink) > 0.15 && mean(sink) < 0.6, 'sinks at ' + mean(sink));
  assert.ok(mean(drift) > 0.2 && mean(drift) < 1, 'drifts at ' + mean(drift));
  assert.ok((LEAF_MAX_M - LEAF_MIN_M) / mean(sink) > WAKE_LIFE_S * 5);
  h.mod.dispose();
});

test('14. no leaves from rain 0.5 on and in storms; light rain thins them out; weak machines draw half', async () => {
  const h = rig([-60, -45]), sys = await h.start(), set = (rain: number, weather = 'rain'): number => { Object.assign(h.env, { rain, weather }); h.run(0.05); return sys.highLeaves.mesh.count; };
  const full = set(0, 'clear');
  assert.equal(set(LEAF_RAIN_LIMIT), 0);
  assert.equal(sys.highLeaves.mesh.visible, false);
  assert.equal(set(1), 0);
  assert.equal(set(0, 'storm'), 0);
  assert.equal(LEAF_RAIN_LIMIT, 0.5);
  assert.ok(leafStrength({ night: 0, rain: 0.3 }) < 0.7 && leafStrength({ night: 0, rain: 0.495 }) < 0.02);
  h.quality.current.propDensity = 0;
  const half = set(0, 'clear');
  assert.ok(half > 0 && half < full * 0.65, half + ' of ' + full);
  h.mod.dispose();
});

test('15. with the real clock of the game: birds at noon, lights at midnight, only leaves or nothing in rain', async () => {
  const h = rig(), { port, module } = createEnvironment();
  (h.s as { environment: EnvironmentPort }).environment = port;
  const sys = await h.start(), at = (minutes: number): void => { port.setClock(minutes); h.run(0.1); };
  at(12 * 60);
  assert.ok(sys.soaringBirds.mesh.visible && !sys.lanternFireflies.mesh.visible && sys.highLeaves.mesh.visible);
  at(0);
  assert.equal(port.night, 1);
  assert.ok(!sys.soaringBirds.mesh.visible && sys.lanternFireflies.mesh.visible);
  port.setWeather('rain', 10);
  for (let t = 0; t < 12; t += 0.1) module.tick!.script!({ tick: 0, dt: 0.1, timeS: t });
  h.run(0.1);
  assert.equal(sys.visibleDrawCalls, 0);
  assert.equal(sys.root.visible, false);
  h.mod.dispose();
});

test('16. nothing is drawn beyond 160 m on the ground, whatever the height of the camera; near the limit it shrinks', async () => {
  assert.equal(CULL_DISTANCE_M, 160);
  for (const night of [0, 0.6, 1]) {
    const h = rig(), sys = await h.start();
    h.env.night = night;
    for (const [x, z, y] of [[-110, -40, 2], [-110, -40, 400], [60, 80, 2], [-300, 20, 60], [-500, 440, 5], [-250, -260, 30]] as const) {
      h.look(x, z, y);
      h.run(3, 0.1, () => { for (const b of all(sys)) for (const c of items(b)) assert.ok(gap(c, x, z) < CULL_DISTANCE_M, b.mesh.name + ' at ' + gap(c, x, z)); });
    }
    h.look(900, 560);
    h.run(0.1);
    assert.equal(sys.visibleDrawCalls, 0);
    assert.equal(sys.root.visible, false);
    h.mod.dispose();
  }
  const h = rig(), sys = await h.start(), o = ORBITS[1];
  h.look(o.x, o.z, 300);
  h.run(0.1);
  const near = mean(items(sys.soaringBirds).filter((c) => gap(c, o.x, o.z) < 50).map((c) => c.size));
  h.look(o.x + 155, o.z);
  let least = Infinity;
  h.run(20, 0.1, () => { for (const c of items(sys.soaringBirds)) if (gap(c, h.camera.position.x, h.camera.position.z) > 154) least = Math.min(least, c.size); });
  assert.ok(least < near * 0.3, least + ' of ' + near);
  h.mod.dispose();
});

test('17. budget at every hour, weather and place: at most 3 draw calls, no light, no shadow, no texture, no collider', async () => {
  const h = rig(), sys = await h.start();
  let most = 0;
  for (const at of [CAMPUS, [-60, -45], [-216, -124], [-270, -130], [-618, 508], [0, 0], [600, -400]] as const) for (const night of [0, 0.5, 0.7, 1]) for (const [rain, weather] of [[0, 'clear'], [0.2, 'rain'], [1, 'rain'], [0, 'storm']] as const) {
    Object.assign(h.env, { night, rain, weather });
    h.look(at[0], at[1]);
    h.run(0.5, 1 / 30);
    most = Math.max(most, sys.visibleDrawCalls);
    assertSound(sys, at + ' ' + night + ' ' + weather);
  }
  assert.equal(MAX_DRAW_CALLS, 3);
  assert.equal(most, 3, 'at dusk all three together');
  let meshes = 0;
  sys.root.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, 'a light');
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh && !Array.isArray(o.material));
    assert.equal(o.castShadow, false);
    for (const v of Object.values(o.material)) assert.ok(!(v as { isTexture?: boolean } | null)?.isTexture, 'the module owns no texture');
  });
  assert.equal(meshes, 3);
  assert.equal(sys.stats.pointLights, 0);
  assert.equal(sys.stats.totalDrawCalls, 3);
  assert.deepEqual(all(sys).map((b) => b.capacity), [MAX_BIRDS, MAX_FLIES, MAX_HIGH_LEAVES]);
  assert.equal(h.physics.calls, 0, 'the module must not touch the physics');
  h.mod.dispose();
});

test('18. NaN and Infinity from any side: no exception, no broken matrix, and the picture comes back', async () => {
  const bad = [NaN, Infinity, -Infinity, undefined as unknown as number], w = realWorld(), h = rig(), sys = await h.start(), dusk = 0.6;
  h.env.night = dusk;
  const swap = (world: Partial<WorldQuery>): void => { (h.s as { world: WorldQuery }).world = { ...w, ...world }; h.mod.reset!(1); };
  for (const v of bad) {
    const cases: [string, () => void, () => void][] = [
      ['frameDt', () => { h.mod.frame!.animate!({ frameDt: v, alpha: 1, tick: 0 }); }, () => {}],
      ['night', () => { h.env.night = v; }, () => { h.env.night = dusk; }],
      ['rain', () => { h.env.rain = v; }, () => { h.env.rain = 0; }],
      ['sun', () => { h.env.sunDirection = { x: v, y: v, z: v }; }, () => { h.env.sunDirection = { x: 0, y: 1, z: 0 }; }],
      ['density', () => { h.quality.current.propDensity = v; }, () => { h.quality.current.propDensity = 1; }],
      ['camera', () => { h.camera.position.x = v; }, () => { h.look(...CAMPUS); }],
      ['camera turn', () => { h.camera.quaternion.set(v, 0, 0, 1); }, () => { h.camera.quaternion.identity(); }],
      ['ground', () => { swap({ ground: () => ({ y: v, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }), terrainHeight: () => v }); }, () => { swap({}); }],
      ['no ground', () => { swap({ ground: () => null }); }, () => { swap({}); }],
    ];
    for (const [what, spoil, repair] of cases) {
      spoil();
      h.run(0.3);
      assertSound(sys, what + ' = ' + v);
      if (what === 'camera') assert.equal(sys.visibleDrawCalls, 0, 'no distance, no picture');
      if (what === 'camera turn') assert.ok(sys.lanternFireflies.mesh.count > 0, 'the last good view has to stay in use');
      repair();
      h.run(0.3);
      assertSound(sys, 'after ' + what + ' = ' + v);
      assert.equal(sys.visibleDrawCalls, 3, 'not everything comes back after ' + what + ' = ' + v);
    }
  }
  for (const dt of [-1, 1e9]) { h.mod.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); assertSound(sys, 'frameDt ' + dt); }
  for (const f of [birdPresence, flyStrength, leafStrength]) assert.ok(!(f({ night: NaN, rain: NaN }) > 0) || Number.isFinite(f({ night: NaN, rain: NaN })));
  h.mod.dispose();
});

test('19. the picture depends on the time alone: 30 and 120 frames a second agree, and reset() starts over', async () => {
  const play = async (fps: number, before = 0): Promise<Item[]> => {
    const h = rig(), sys = await h.start();
    h.env.night = 0.6;
    if (before) { h.run(before); h.mod.reset!(1); }
    h.run(3, 1 / fps);
    const list = all(sys).flatMap(items);
    h.mod.dispose();
    return list;
  };
  const a = await play(30);
  for (const b of [await play(120), await play(30, 41)]) {
    assert.equal(b.length, a.length);
    a.forEach((c, i) => assert.ok(Math.hypot(c.x - b[i].x, c.y - b[i].y, c.z - b[i].z) < 1e-3, 'differs at ' + i));
  }
});

test('20. dispose() frees every geometry, material and instance buffer once, empties the scene, and may be called again', async () => {
  const h = rig(), sys = await h.start(), freed = new Map<object, number>(), kept = new Set<object>();
  h.run(0.5);
  const watch = (o: object): void => { kept.add(o); (o as { addEventListener(k: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(o, (freed.get(o) ?? 0) + 1)); };
  for (const b of all(sys)) { watch(b.mesh); watch(b.mesh.geometry); watch(b.mesh.material as object); }
  assert.equal(kept.size, 9);
  h.mod.dispose();
  h.mod.dispose();
  sys.dispose();
  assert.equal(freed.size, 9);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(sys.root.children.length, 0);
  assert.equal(h.mod.system, null);
  assert.equal(sys.isDisposed, true);
  assert.equal(sys.visibleDrawCalls, 0);
  h.run(0.2);
  h.mod.reset!(1);
  sys.update(0.1);
  sys.reset();
  assert.equal(h.scene.children.length, 0);
});

test('21. the wiring patch adds one import and one entry, between worldImpacts and anamAtmosphere, and nothing else', () => {
  const patch = readFileSync(new URL('patches/w12_campus_skies_wiring.patch', ROOT), 'utf8'), lines = patch.split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1)), line = "import { createModule as campusSkies } from '../places/campus_skies/module.ts';";
  assert.equal(plus.length, 2);
  assert.equal(minus.length, 1);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0].replace('worldImpacts, anamAtmosphere, ', 'worldImpacts, campusSkies, anamAtmosphere, '));
  assert.ok(lines[lines.indexOf('+' + line) - 1].includes('world_impacts/module.ts'));
  // Once the parent has applied it, the list has to hold the same order.
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  if (modules.includes('campusSkies')) assert.match(modules, /actors, streetLife, campusAnimals, (?:campusBanter, )?worldImpacts, campusSkies, anamAtmosphere,/);
});
