/**
 * 'water_craft' on the real map: every outline against public/data/world.json, level pools on sloping ground, waterfalls, fountains and
 * the pond, the light of day, night and rain, the budget (at most 4 draw calls, no lights, no colliders, 140 m), broken input, disposal,
 * and the wiring patch.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { CULL_DISTANCE_M as FX_CULL_M, MIST_REACH_M, MIST_SITES } from '../../src/places/campus_living_fx/sites.ts';
import {
  APRON, CULL_DISTANCE_M, CURTAIN, DROPLET, MAX_DRAW_CALLS, MODULE_NAME, SHALLOW_M, SITES, area, buildTerraces, buildWaterGeometry, createModule, createWaterCraft, createWaterLight, createWaterMaterials,
  inside, lineDistance, poolOf, prepareRing, rainStrength, readWaterLight,
} from '../../src/places/water_craft/index.ts';
import type { P2, SiteShape, WaterCraftSystem, WaterGeometry } from '../../src/places/water_craft/index.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT = new URL('../../', import.meta.url);

let world: WorldQuery | null = null, built: WaterGeometry | null = null;
function realWorld(): WorldQuery {
  if (world) return world;
  for (const f of ['world.json', 'nav.bin']) assert.ok(existsSync(new URL('public/data/' + f, ROOT)), 'public/data/' + f + ' is needed for the checks on the real map');
  const b = readFileSync(new URL('public/data/nav.bin', ROOT));
  return world = createWorld(JSON.parse(readFileSync(new URL('public/data/world.json', ROOT), 'utf8')) as WorldFile, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}
const geometry = (): WaterGeometry => (built ??= buildWaterGeometry(realWorld()));
const shape = (id: string): SiteShape => { const s = geometry().shapes.find((q) => q?.site.id === id); assert.ok(s, id); return s; };
const BUSINESS = '786081236', BLACK = '786081237', POND = '802936071';

type Env = { -readonly [K in keyof EnvironmentPort]: EnvironmentPort[K] };
function rig(w: WorldQuery = realWorld()) {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.12, 5000), physics = { calls: 0 };
  const env: Env = { clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1, setClock(m) { env.clockMinutes = m; }, setWeather(v) { env.weather = v; } };
  const s = { world: w, scene, camera, environment: env, physics: new Proxy({}, { get: () => () => { physics.calls++; return null; } }) } as unknown as Services;
  const mod = createWaterCraft(s), look = (x: number, z: number, y = 30): void => { camera.position.set(x, y, z); }, run = (dt = 1 / 60): void => { mod.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); };
  const start = async (): Promise<WaterCraftSystem> => { await mod.init(); return mod.system!; };
  return { s, scene, camera, env, physics, mod, look, run, start };
}
/** Corners of all triangles of one site in one mesh. */
function* triangles(part: 'stone' | 'surface' | 'falls' | 'spray', id: string): Generator<[number, number, number]> {
  const g: BufferGeometry = geometry()[part], r = geometry().ranges[part][SITES.findIndex((p) => p.id === id)], ix = g.index!;
  for (let i = r.start; i < r.start + r.count; i += 3) yield [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)];
}
/** Every corner of one site once. */
const corners = (part: 'stone' | 'surface' | 'falls' | 'spray', id: string): number[] => [...new Set([...triangles(part, id)].flat())];

test('1. registers as independent GameModule water_craft; a second init changes nothing', async () => {
  const h = rig(), mod = createModule(h.s);
  assert.equal(mod.name, 'water_craft');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('2. the sites are exactly the water and fountain areas of world.json, each at the middle of its outline', () => {
  const w = realWorld(), wet = w.areas.filter((a) => a.kind === 'water' || a.kind === 'fountain');
  assert.deepEqual(SITES.map((p) => p.id).sort(), wet.map((a) => a.id).sort());
  assert.equal(SITES.length, 7);
  for (const p of SITES) {
    const a = wet.find((q) => q.id === p.id)!, r = a.ring, s = area(r); let x = 0, z = 0;
    r.forEach((q, i) => { const n = r[(i + 1) % r.length], c = q[0] * n[1] - n[0] * q[1]; x += ((q[0] + n[0]) * c) / (6 * s); z += ((q[1] + n[1]) * c) / (6 * s); });
    assert.ok(Math.hypot(x - p.x, z - p.z) < 0.02, p.label + ' ' + x + ' ' + z);
    if (a.name) assert.equal(p.label, a.name);
  }
});

test('3. 중앙광장 stays with campus_living_fx: no site here reaches its water', () => {
  for (const m of MIST_SITES) for (const s of geometry().shapes) {
    const d = lineDistance(m.x, m.z, s!.terraces.ring, true);
    assert.ok(!inside(m.x, m.z, s!.terraces.ring) && d > MIST_REACH_M + 20, m.id + ' and ' + s!.site.label + ': ' + d);
  }
  const plaza = MIST_SITES[0];
  assert.ok(FX_CULL_M > 0 && Math.min(...SITES.map((p) => Math.hypot(p.x - plaza.x, p.z - plaza.z))) > 100);
});

test('4. the outline follows the map; only where a path runs it gives way, by less than 0.7 m', () => {
  const w = realWorld();
  for (const p of SITES) {
    const source = w.areas.find((a) => a.id === p.id)!.ring, { ring } = shape(p.id).terraces;
    assert.ok(area(ring) > 0);
    assert.ok(Math.abs(area(ring) - Math.abs(area(source))) < Math.abs(area(source)) * 0.02, p.label);
    let moved = 0;
    for (const [x, z] of ring) {
      const d = lineDistance(x, z, source, true), hit = w.nearestRoad(x, z, { maxDistance: 5 });
      if (d > 0.01) moved++;
      assert.ok(d < 0.7, p.label + ' moved by ' + d);
      assert.ok(!hit || hit.distance > hit.width / 2 + 0.05, p.label + ' covers ' + hit?.kind);
      assert.equal(w.buildingAt(x, z), null);
    }
    if (p.id !== '786079696' && p.id !== '786079695') assert.equal(moved, 0, p.label);
  }
});

test('5. pools stand level and just above their ground: never dry, never deeper than one step', () => {
  const w = realWorld();
  for (const p of SITES) {
    const t = shape(p.id).terraces;
    let low = Infinity, high = -Infinity;
    for (const { k, poly } of t.pieces) for (const [x, z] of poly) {
      const g = w.terrainHeight(x, z), depth = t.levels[k] - g;
      low = Math.min(low, g); high = Math.max(high, g);
      assert.ok(depth > SHALLOW_M - 1e-4 && depth < p.step + SHALLOW_M + 1e-4, p.label + ' depth ' + depth);
    }
    assert.ok(Math.abs(low - t.bounds[0]) < 1e-6 && Math.abs(high - t.bounds.at(-1)!) < 1e-6);
    for (let k = 1; k < t.levels.length; k++) assert.ok(t.levels[k] - t.levels[k - 1] > 0.15 && t.levels[k] - t.levels[k - 1] <= p.step + 1e-6);
  }
  const fall = (id: string): number => { const b = shape(id).terraces.bounds; return b.at(-1)! - b[0]; };
  assert.ok(Math.abs(fall(BLACK) - 6.6) < 0.15 && Math.abs(fall(BUSINESS) - 2.35) < 0.1, fall(BLACK) + ' ' + fall(BUSINESS));
});

test('6. the water covers the whole outline without a gap, lies flat and looks up', () => {
  const g = geometry().surface, pos = g.getAttribute('position'), normal = g.getAttribute('normal');
  for (const p of SITES) {
    let covered = 0;
    for (const [a, b, c] of triangles('surface', p.id)) {
      const up = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)) - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
      assert.ok(up > -1e-4, p.label + ': a triangle looks down');
      covered += up / 2;
      assert.ok(pos.getY(a) === pos.getY(b) && pos.getY(b) === pos.getY(c) && normal.getY(a) === 1);
    }
    const whole = area(shape(p.id).terraces.ring);
    assert.ok(Math.abs(covered - whole) < whole * 0.002, p.label + ': ' + covered.toFixed(2) + ' of ' + whole.toFixed(2) + ' m2');
  }
});

test('7. at every contour line the lower pool lies on the right, one step below', () => {
  const w = realWorld();
  for (const p of SITES) {
    const t = shape(p.id).terraces;
    for (let k = 1; k < t.levels.length; k++) assert.ok(t.steps.some((s) => s.k === k), p.label + ' has no step ' + k);
    for (const s of t.steps) for (let i = 1; i < s.line.length; i++) {
      const [a, b] = [s.line[i - 1], s.line[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
      assert.ok(Math.abs(w.terrainHeight(x, z) - t.bounds[s.k]) < 0.03, p.label + ' leaves the contour');
      if (l < 0.3) continue;
      const nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l, right = w.terrainHeight(x + nx * 0.1, z + nz * 0.1), left = w.terrainHeight(x - nx * 0.1, z - nz * 0.1);
      assert.ok(right < left, p.label + ' step ' + s.k + ' is turned round');
    }
  }
});

test('8. both waterfalls: a wall on the outline, curtains of the full height that end in a pool, foam and mist below', () => {
  const w = realWorld(), g = geometry(), pos = g.falls.getAttribute('position'), flow = g.falls.getAttribute('aFlow'), edge = g.falls.getAttribute('aEdge');
  for (const [id, least] of [[BUSINESS, 2.4], [BLACK, 3.5]] as const) {
    const { site, terraces: t } = shape(id), wall = site.wall!, ring = w.areas.find((a) => a.id === id)!.ring;
    for (const end of [wall.from, wall.to]) assert.ok(ring.some((q) => Math.hypot(q[0] - end[0], q[1] - end[1]) < 0.01), site.label + ': the wall leaves the outline');
    const list = corners('falls', id), ys = list.filter((i) => edge.getY(i) === CURTAIN).map((i) => pos.getY(i)), top = Math.max(...ys);
    assert.ok(Math.abs(top - (Math.max(...t.levels) + wall.rise)) < 0.7, site.label + ' lip ' + top);
    let tallest = 0;
    for (const i of list) {
      if (edge.getY(i) !== CURTAIN || flow.getZ(i) < 0.999) continue;
      assert.ok(t.levels.some((l) => Math.abs(l - pos.getY(i)) < 1e-3), site.label + ': water ends in the air at ' + pos.getY(i));
      tallest = Math.max(tallest, (flow.getY(i) ** 2 * 9.81) / 2);
    }
    assert.ok(tallest >= least, site.label + ' falls ' + tallest);
    assert.ok(list.some((i) => edge.getY(i) === APRON) && corners('spray', id).length > 200, site.label + ' has no foam');
    assert.ok(corners('spray', id).some((i) => g.spray.getAttribute('aSpray').getW(i) === DROPLET));
  }
});

test('9. no falling water outside the rim', () => {
  const pos = geometry().falls.getAttribute('position');
  for (const p of SITES) { const { ring } = shape(p.id).terraces; for (const i of corners('falls', p.id)) { const x = pos.getX(i), z = pos.getZ(i); assert.ok(inside(x, z, ring) || lineDistance(x, z, ring, true) < 0.45, p.label + ' spills ' + lineDistance(x, z, ring, true).toFixed(2) + ' m'); } }
});

test('10. the pond: lily pads float on the water inside the rim, and natural stones follow the rim', () => {
  const { site, terraces: t } = shape(POND), g = geometry().stone, pos = g.getAttribute('position'), own = g.getAttribute('aStone'), pads = corners('stone', POND).filter((i) => Math.abs(own.getY(i) - 0.22) < 1e-3);
  assert.ok(pads.length > (site.lilies! * 18) * 0.6, 'only ' + pads.length + ' corners of lilies');
  for (const i of pads) {
    const x = pos.getX(i), z = pos.getZ(i), over = pos.getY(i) - t.levels[poolOf(t, realWorld().terrainHeight(x, z))];
    assert.ok(inside(x, z, t.ring) && over > 0 && over < 0.2, 'a lily ' + over + ' m over the water');
  }
  for (const [x, z] of t.ring) assert.ok(corners('stone', POND).some((i) => own.getY(i) === 0 && Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) < 1), 'bare rim at ' + x + ' ' + z);
  assert.equal(corners('spray', POND).length, 0, 'a still pond makes no mist');
  assert.ok(site.waves < Math.min(...SITES.filter((p) => p.id !== POND).map((p) => p.waves)) / 2);
});

test('11. fountains stand in their pools, with room for the dome', () => {
  const g = geometry().falls, pos = g.getAttribute('position');
  for (const p of SITES.filter((q) => q.fountain)) {
    // The dome is what rises highest over its own pool; thin jets on an upper pool may reach higher in the world.
    const t = shape(p.id).terraces, over = (i: number): number => pos.getY(i) - t.levels[poolOf(t, realWorld().terrainHeight(pos.getX(i), pos.getZ(i)))], top = corners('falls', p.id).reduce((m, i) => (over(i) > over(m) ? i : m));
    assert.ok(lineDistance(pos.getX(top), pos.getZ(top), t.ring, true) > p.fountain!.radius, p.label);
    assert.ok(over(top) > p.fountain!.height * 0.9 && over(top) < p.fountain!.height * 1.1, p.label + ' is ' + over(top) + ' m high');
  }
});

test('12. light: turquoise by day, warm at a low sun and at night, grey and ringed in rain', () => {
  const at = (night: number, y: number, weather: string, rain: number) => readWaterLight({ night, rain, weather, sunDirection: { x: 0.3, y, z: 0.4 } } as unknown as EnvironmentPort, createWaterLight());
  const noon = at(0, 0.8, 'clear', 0), dusk = at(0, 0.06, 'clear', 0), night = at(1, -0.5, 'clear', 0), wet = at(0, 0.8, 'rain', 1);
  assert.ok(noon.zenith[2] > noon.zenith[0] * 3 && noon.horizon[1] > noon.horizon[0]);
  for (const l of [dusk, night]) assert.ok(l.horizon[0] > l.horizon[2] * 2 && l.sun[0] > l.sun[2] * 2);
  assert.ok(night.foam[0] < noon.foam[0] * 0.3 && night.sun[0] > 0.1);
  assert.ok(wet.sun[0] < 0.01 && Math.abs(wet.zenith[0] - wet.zenith[2]) < 0.1);
  assert.equal(rainStrength({ weather: 'clear', rain: 0 }), 0);
  assert.ok(rainStrength({ weather: 'rain', rain: 0 }) > 0.2, 'first drops');
  assert.equal(rainStrength({ weather: 'rain', rain: 1 }), 1);
  assert.equal(rainStrength({ weather: 'storm' as 'rain', rain: 0 }), 1);
  for (const l of [noon, dusk, night, wet]) assert.ok(Math.abs(Math.hypot(...l.towards) - 1) < 1e-6 && l.towards[1] > 0);
});

test('13. the shaders get time and rain every frame', async () => {
  const h = rig(), sys = await h.start(), { inputs } = sys.materials;
  h.look(SITES[3].x, SITES[3].z);
  h.run(0.1);
  const t = inputs.time.value;
  h.run(0.1);
  assert.ok(Math.abs(inputs.time.value - t - 0.1) < 1e-9);
  assert.deepEqual([inputs.rain.value, inputs.night.value], [0, 0]);
  Object.assign(h.env, { weather: 'rain', rain: 0.9, night: 1 });
  h.run();
  assert.deepEqual([inputs.rain.value, inputs.night.value], [0.9, 1]);
  h.mod.reset!(1);
  assert.equal(inputs.time.value, 0);
  h.mod.dispose();
});

test('14. budget at every site, hour and weather: at most 4 draw calls, no light, no shadow, no collider, no texture', async () => {
  const h = rig(), sys = await h.start();
  assert.equal(MAX_DRAW_CALLS, 4);
  for (const p of SITES) for (const night of [0, 1]) for (const weather of ['clear', 'rain'] as const) {
    Object.assign(h.env, { night, weather });
    h.look(p.x + 5, p.z);
    h.run();
    assert.ok(sys.stats.visibleDrawCalls >= 3 && sys.stats.visibleDrawCalls <= MAX_DRAW_CALLS);
    assert.ok(sys.stats.sites.includes(p.id));
  }
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, 'a light');
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(!Array.isArray(o.material) && o.castShadow === false);
    for (const v of Object.values(o.material)) assert.ok(!(v as { isTexture?: boolean } | null)?.isTexture, 'a texture');
  });
  assert.equal(meshes, 4);
  assert.equal(sys.stats.totalDrawCalls, 4);
  assert.equal(sys.stats.pointLights, 0);
  assert.equal(h.physics.calls, 0);
  const most = Math.max(...['inchon', 'business', 'black_wall', 'mirae'].map((c) => SITES.reduce((n, p, i) => n + (p.cluster === c ? Object.values(geometry().ranges).reduce((k, r) => k + r[i].count / 3, 0) : 0), 0)));
  assert.ok(most < 60000, most + ' triangles in sight');
  h.mod.dispose();
});

test('15. nothing is drawn from 140 m on, on the ground plane, whatever the height of the camera', async () => {
  const h = rig(), sys = await h.start();
  assert.equal(CULL_DISTANCE_M, 140);
  for (const p of SITES) {
    // Away from the other sites of the same cluster.
    const far = SITES.filter((q) => q.cluster === p.cluster && q !== p), a = far.length ? Math.atan2(p.x - far[0].x, p.z - far[0].z) : 0.7, from = (d: number, y: number): readonly string[] => { h.look(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d, y); h.run(); return sys.stats.sites; };
    for (const y of [2, 600]) {
      assert.ok(from(139.9, y).includes(p.id), p.label + ' at height ' + y);
      assert.ok(!from(140.01, y).includes(p.id), p.label + ' at height ' + y);
    }
  }
  h.look(900, -700);
  h.run();
  assert.equal(sys.stats.visibleDrawCalls, 0);
  assert.equal(sys.root.visible, false);
  h.mod.dispose();
});

test('16. the draw range holds the sites in sight and no other, all over the campus', async () => {
  const h = rig(), sys = await h.start(), g = sys.geometry;
  for (let x = -760; x <= 240; x += 40) for (let z = -400; z <= 520; z += 40) {
    h.look(x, z);
    h.run();
    const near = SITES.flatMap((p, i) => (Math.hypot(p.x - x, p.z - z) < CULL_DISTANCE_M ? [i] : []));
    assert.deepEqual(sys.stats.sites, near.map((i) => SITES[i].id), x + ' ' + z);
    for (const k of ['stone', 'surface', 'falls', 'spray'] as const) {
      const mesh = sys.meshes[k], count = near.reduce((n, i) => n + g.ranges[k][i].count, 0);
      assert.equal(mesh.visible, count > 0);
      assert.equal(mesh.geometry.drawRange.count, count);
      if (!count) continue;
      assert.equal(mesh.geometry.drawRange.start, g.ranges[k][near[0]].start);
      for (const i of near) { const s = g.ranges[k][i].sphere; if (s) assert.ok(mesh.geometry.boundingSphere!.center.distanceTo(s.center) + s.radius <= mesh.geometry.boundingSphere!.radius + 1e-3, 'would be cut from the picture'); }
    }
  }
  h.mod.dispose();
});

test('17. every number for the graphics card is finite, and every index is valid', () => {
  const g = geometry();
  for (const k of ['stone', 'surface', 'falls', 'spray'] as const) {
    const n = g[k].getAttribute('position').count;
    for (const [name, a] of Object.entries(g[k].attributes)) { assert.equal(a.count, n, k + ' ' + name); for (const v of a.array) if (!Number.isFinite(v)) assert.fail(k + ' ' + name + ' ' + v); }
    for (const i of g[k].index!.array) if (!(i >= 0 && i < n)) assert.fail(k + ' index ' + i);
    assert.equal(g.ranges[k].reduce((m, r) => m + r.count, 0), g[k].index!.count);
  }
});

test('18. NaN and Infinity from any side: no exception, no broken value, and the picture comes back', async () => {
  const h = rig(), sys = await h.start(), p = SITES[4];
  const sound = (what: string): void => {
    for (const m of [sys.materials.surface, sys.materials.stone]) assert.ok(m);
    const l = readWaterLight(h.env, createWaterLight());
    assert.ok([l.night, l.rain, ...l.zenith, ...l.horizon, ...l.sun, ...l.foam, ...l.towards, ...Object.values(sys.materials.inputs).map((u) => u.value)].every(Number.isFinite), what);
  };
  for (const v of [NaN, Infinity, -Infinity, undefined as unknown as number]) {
    h.look(p.x, p.z);
    h.mod.frame!.animate!({ frameDt: v, alpha: 1, tick: 0 });
    for (const k of ['night', 'rain'] as const) { h.env[k] = v; h.run(); sound(k + ' ' + v); h.env[k] = 0; }
    h.env.sunDirection = { x: v, y: v, z: v }; h.run(); sound('sun ' + v); h.env.sunDirection = { x: 0.3, y: 0.8, z: 0.5 };
    h.camera.position.x = v; h.run(); sound('camera ' + v);
    assert.equal(sys.stats.visibleDrawCalls, 0, 'no distance, no picture');
    h.camera.position.set(p.x, v, p.z); h.run();
    assert.equal(sys.stats.visibleDrawCalls, 4, 'the height does not matter');
    h.look(p.x, p.z); h.run(); sound('after ' + v);
    assert.equal(sys.stats.visibleDrawCalls, 4);
  }
  for (const dt of [-1, 1e9]) { const t = sys.materials.inputs.time.value; h.run(dt); assert.ok(sys.materials.inputs.time.value >= t && sys.materials.inputs.time.value <= t + 0.25 + 1e-9); }
  h.mod.dispose();
});

test('19. a map without the outlines, or with broken ones, draws nothing and breaks nothing', async () => {
  const w = realWorld(), broken = (areas: unknown, terrainHeight = w.terrainHeight): WorldQuery => ({ ...w, areas, terrainHeight }) as WorldQuery;
  const ring = w.areas.find((a) => a.id === BUSINESS)!.ring;
  for (const other of [broken([]), broken(undefined), broken([{ id: BUSINESS, kind: 'water', name: null, ring: [] }]), broken([{ id: BUSINESS, kind: 'water', name: null, ring: [[NaN, 1], [2, NaN], [3, 3]] }]), broken([{ id: BUSINESS, kind: 'water', name: null, ring }], () => NaN)]) {
    const h = rig(other), sys = await h.start();
    h.look(SITES[3].x, SITES[3].z);
    h.run();
    assert.equal(sys.stats.visibleDrawCalls, 0);
    h.mod.dispose();
  }
});

test('20. level ground needs one pool and no step; a closed hill gets a ring of falling water', () => {
  const terrain = { x0: -20, z0: -20, step: 4, nx: 11, nz: 11, h: new Float32Array(121) }, square: P2[] = [[-9, -9], [9, -9], [9, 9], [-9, 9]], ring = prepareRing(square, 0.6);
  const flat = buildTerraces(ring, { terrain, terrainHeight: () => 3 }, 0.5)!;
  assert.deepEqual([flat.levels, flat.steps.length], [[3 + SHALLOW_M], 0]);
  const at = (i: number, j: number): number => 2 - Math.max(Math.abs(i - 5), Math.abs(j - 5)) * 0.5;
  const hill = buildTerraces(ring, { terrain, terrainHeight: (x, z) => { const u = (x + 20) / 4, v = (z + 20) / 4, i = Math.min(9, Math.floor(u)), j = Math.min(9, Math.floor(v)), a = u - i, b = v - j; return a + b <= 1 ? at(i, j) + (at(i + 1, j) - at(i, j)) * a + (at(i, j + 1) - at(i, j)) * b : at(i + 1, j + 1) + (at(i, j + 1) - at(i + 1, j + 1)) * (1 - a) + (at(i + 1, j) - at(i + 1, j + 1)) * (1 - b); } }, 0.5)!;
  assert.ok(hill.levels.length > 1 && hill.steps.length === hill.levels.length - 1);
  assert.ok(hill.steps.some((s) => s.closed && Math.abs(area(s.line)) > 5));
});

test('21. the same map gives the same water', () => {
  const a = geometry(), b = buildWaterGeometry(realWorld());
  for (const k of ['stone', 'surface', 'falls', 'spray'] as const) assert.deepEqual(b[k].getAttribute('position').array, a[k].getAttribute('position').array);
});

test('22. reset() and dispose(): every geometry and material is freed once, the scene is empty, both may be called again', async () => {
  const h = rig(), sys = await h.start(), freed = new Map<object, number>();
  h.look(SITES[0].x, SITES[0].z);
  h.run();
  h.mod.reset!(1);
  h.mod.reset!(2);
  assert.equal(sys.stats.visibleDrawCalls, 4);
  const all = Object.values(sys.meshes).flatMap((m) => [m.geometry, m.material as object]);
  for (const o of all) (o as { addEventListener(k: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(o, (freed.get(o) ?? 0) + 1));
  h.mod.dispose();
  h.mod.dispose();
  sys.dispose();
  sys.reset();
  assert.equal(freed.size, 8);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(sys.root.children.length, 0);
  assert.equal(h.mod.system, null);
  assert.deepEqual([sys.isDisposed, sys.stats.visibleDrawCalls], [true, 0]);
  h.run();
  h.mod.reset!(1);
  // It can start again after that.
  const again = await h.start();
  h.run();
  assert.equal(again.stats.visibleDrawCalls, 4);
  h.mod.dispose();
});

test('23. water, falls and spray are see-through and write no depth; the module loads no file', () => {
  const m = createWaterMaterials();
  for (const k of ['surface', 'falls', 'spray'] as const) assert.ok(m[k].transparent && !m[k].depthWrite, k);
  assert.ok(!m.stone.transparent);
  m.dispose();
  for (const f of readdirSync(new URL('src/places/water_craft/', ROOT))) assert.doesNotMatch(readFileSync(new URL('src/places/water_craft/' + f, ROOT), 'utf8'), /TextureLoader|GLTFLoader|fetch\(|assets\/|Math\.random|Date\.now|PointLight\(/, f);
});

test('24. the wiring patch adds one import and one entry, right after humanitiesHall, and nothing else', () => {
  const lines = readFileSync(new URL('patches/w12_water_craft_wiring.patch', ROOT), 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1)), line = "import { createModule as waterCraft } from '../places/water_craft/module.ts';";
  assert.equal(plus.length, 2);
  assert.equal(minus.length, 1);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0].replace('humanitiesHall, ', 'humanitiesHall, waterCraft, '));
  assert.ok(lines[lines.indexOf('+' + line) - 1].includes('humanities_hall/module.ts'));
  // Once the parent has applied it, the list has to hold the same order.
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  if (modules.includes('waterCraft')) assert.match(modules, /humanitiesHall, waterCraft, hospitalDistrict,/);
});
