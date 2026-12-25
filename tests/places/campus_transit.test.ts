import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import type { AssetPort } from '../../src/contracts/assets.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import { FIXED_DT } from '../../src/contracts/loop.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import {
  aheadOn, buildBusBody, buildTransitRoutes, CampusTransitSystem, createCampusTransit, createModule, CULL_DISTANCE, DWELL_S, GLB_SLOTS, LINES, LIVERIES, MAX_DRAW_CALLS, MODULE_NAME,
  sampleRoute, SHAPES, SKIRT_Y, TRAFFIC_PATIENCE_S, YIELD_DISTANCE, YIELD_GAP,
} from '../../src/places/campus_transit/index.ts';
import type { Bus, TransitRoute } from '../../src/places/campus_transit/index.ts';

const ROOT = new URL('../../', import.meta.url);
let shared: WorldQuery | null = null, lines: TransitRoute[] | null = null;
function world(): WorldQuery {
  if (shared) return shared;
  const file = new URL('public/data/world.json', ROOT), nav = new URL('public/data/nav.bin', ROOT);
  assert.ok(existsSync(file) && existsSync(nav), 'campus_transit is tested on the real map: put world.json and nav.bin into public/data');
  const b = readFileSync(nav);
  return (shared = createWorld(JSON.parse(readFileSync(file, 'utf8')) as WorldFile, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
}
const routes = (): TransitRoute[] => (lines ??= buildTransitRoutes(world()));

interface Stage { system: CampusTransitSystem; s: Services; env: { night: number; rain: number }; touched: string[]; run(seconds: number, each?: () => void): void }
function stage(assets?: Partial<AssetPort>): Stage {
  const touched: string[] = [], env = { night: 0, rain: 0 };
  const physics = new Proxy({}, { get: (_, k) => () => { touched.push(String(k)); } });
  const s = { world: world(), scene: new Scene(), camera: new PerspectiveCamera(), entities: createEntityStore(), environment: env as unknown as EnvironmentPort, physics, assets: { has: () => false, release() {}, ...assets } } as unknown as Services;
  const system = new CampusTransitSystem(s);
  return { system, s, env, touched, run(seconds, each) { for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) { system.tick(FIXED_DT); each?.(); } } };
}
/** The one bus under test. The others wait far away on their own lines. */
const only = (t: Stage, i: number): Bus => t.system.buses[i]!;
const lookAt = (t: Stage, b: Bus, off = 0): void => { t.s.camera.position.set(b.pose.x + off, b.pose.y + 4, b.pose.z); };
/** A point before the front bumper: metres ahead and to the right. */
const before = (b: Bus, ahead: number, right = 0): { x: number; y: number; z: number } => {
  const fx = -Math.sin(b.pose.yaw), fz = -Math.cos(b.pose.yaw), d = b.shape.length / 2 + ahead;
  return { x: b.pose.x + fx * d - fz * right, y: b.pose.y, z: b.pose.z + fz * d + fx * right };
};
/** A bus at cruising speed on a straight stretch without a stop. */
function cruising(t: Stage, i = 1): Bus {
  const b = only(t, i), { route } = b, n = route.points.length;
  const clear = (k: number): boolean => route.stops.every((q) => aheadOn(route, k * route.step, q.s) > 170) && Array.from({ length: 120 }, (_, j) => route.points[(k + j) % n]!).every((p) => p.limit > route.spec.cruise - 0.01 && Math.abs(p.yaw - route.points[k]!.yaw) < 0.12);
  const at = route.points.findIndex((_, k) => clear(k));
  assert.ok(at >= 0, 'a straight stretch exists');
  t.system.place(b, at * route.step);
  t.run(9);
  assert.ok(b.speed > 6, 'the bus is under way');
  return b;
}
const spawnPlayer = (t: Stage, p: { x: number; y: number; z: number }): EntityId => t.s.entities.spawn(EntityKind.Player, { position: { ...p }, authority: 'physics', archetype: 'player' });

test('1. three closed loops follow the streets each line is named after', () => {
  const [shuttle, green, blue] = routes();
  assert.deepEqual(routes().map((r) => r.spec.id), ['ku_shuttle', 'seoul_273', 'seoul_144']);
  for (const r of routes()) {
    assert.ok(r.length > 1500 && r.length < 5000, r.spec.id + ' is ' + r.length.toFixed(0) + ' m long');
    const a = r.points[r.points.length - 1]!, b = r.points[0]!;
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < r.step * 1.5, r.spec.id + ' closes');
  }
  for (const name of ['고려대로', '안암로', '종암로', '북악산로']) assert.ok(shuttle!.streets.includes(name), 'shuttle on ' + name);
  for (const name of ['고려대로', '안암로']) assert.ok(green!.streets.includes(name), '273 on ' + name);
  for (const name of ['종암로', '안암로']) assert.ok(blue!.streets.includes(name), '144 on ' + name);
});

test('2. every point of every line lies on the ground of world.json', () => {
  for (const r of routes()) for (const [i, p] of r.points.entries()) {
    const g = world().ground(p.x, p.z);
    assert.ok(g, r.spec.id + ' point ' + i + ' is over a hole');
    assert.ok(Math.abs(g.y - p.y) < 1e-6, r.spec.id + ' point ' + i + ' floats');
  }
});

test('3. no part of a bus touches a building anywhere on its line', () => {
  const t = stage();
  for (const b of t.system.buses) for (let s = 0; s < b.route.length; s += 1) {
    t.system.place(b, s);
    const { x, z, yaw } = b.pose, fx = -Math.sin(yaw), fz = -Math.cos(yaw), L = b.shape.length / 2, W = b.shape.width / 2;
    for (const a of [-L, -L / 2, 0, L / 2, L]) for (const c of [-W, 0, W]) {
      const hit = world().buildingAt(x + fx * a - fz * c, z + fz * a + fx * c);
      assert.equal(hit, null, b.route.spec.id + ' at ' + s + ' m hits ' + (hit?.name ?? hit?.id));
    }
  }
  t.system.dispose();
});

test('4. the lines stay on the carriageway and clear of subway stairs', () => {
  for (const r of routes()) {
    let off = 0;
    for (const p of r.points) {
      const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      for (const c of [-1.25, 1.25]) { const g = world().ground(p.x + rx * c, p.z + rz * c); assert.ok(g, r.spec.id + ' has a wheel over a hole at ' + p.x.toFixed(0) + ', ' + p.z.toFixed(0)); if (g.surface !== 'asphalt') off++; }
    }
    assert.ok(off / (r.points.length * 2) < 0.005, r.spec.id + ' leaves the asphalt at ' + off + ' edge points');
  }
});

test('5. the lines bend and climb smoothly', () => {
  for (const r of routes()) r.points.forEach((p, i) => {
    const q = r.points[(i + 1) % r.points.length]!, turn = Math.abs(Math.atan2(Math.sin(q.yaw - p.yaw), Math.cos(q.yaw - p.yaw)));
    assert.ok(Math.hypot(q.x - p.x, q.z - p.z) < 1.2);
    assert.ok(turn < 0.3, r.spec.id + ' turns ' + turn.toFixed(2) + ' rad in one metre at ' + i);
    assert.ok(Math.abs(p.pitch) < 0.2, r.spec.id + ' pitch ' + p.pitch.toFixed(2));
    assert.ok(p.limit >= 2 && p.limit <= r.spec.cruise);
  });
});

test('6. three or four stops per line, each beside its lane on the kerb side', () => {
  for (const r of routes()) {
    assert.ok(r.stops.length >= 3 && r.stops.length <= 4);
    r.stops.forEach((q, i) => {
      const [x, z] = r.spec.stops[i]!.at;
      assert.ok(Math.hypot(q.x - x, q.z - z) < 10, r.spec.id + ' ' + q.name + ' is ' + Math.hypot(q.x - x, q.z - z).toFixed(1) + ' m from its stop');
    });
  }
  const names = routes()[0]!.stops.map((q) => q.name).join();
  assert.ok(names.includes('안암역') && names.includes('중앙광장'));
});

test('7. the body stands on both axles and follows heading, slope and camber', () => {
  const t = stage();
  for (const b of t.system.buses) for (let s = 0; s < b.route.length; s += 37) {
    t.system.place(b, s);
    const { x, y, z, yaw, pitch } = b.pose, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (const axle of [b.shape.frontAxle, b.shape.rearAxle]) assert.ok(Math.abs(y + Math.tan(pitch) * axle - world().ground(x + fx * axle, z + fz * axle)!.y) < 0.12, b.route.spec.id + ' axle off the ground at ' + s);
    const p = sampleRoute(b.route, s, { x: 0, z: 0, limit: 0 });
    assert.ok(Math.hypot(x + fx * b.shape.frontAxle - p.x, z + fz * b.shape.frontAxle - p.z) < 1e-6);
  }
  t.system.dispose();
});

test('8. a bus brakes softly, stands five seconds at the stop and leaves again', () => {
  const t = stage();
  for (const b of t.system.buses) {
    const stop = b.route.stops[1]!;
    t.system.place(b, stop.s - 70);
    const served = b.served; let stood = 0, hardest = 0, jolt = 0, last = 0;
    t.run(40, () => { if (last > 0.15) hardest = Math.max(hardest, (last - b.speed) / FIXED_DT); if (b.speed === 0) jolt = Math.max(jolt, last); last = b.speed; if (b.phase === 'stopped') { stood += FIXED_DT; assert.equal(b.speed, 0); assert.ok(Math.abs(aheadOn(b.route, stop.s - 5, b.s) - 5) < 0.05); } });
    assert.ok(Math.abs(stood - DWELL_S) < 0.05, b.route.spec.id + ' stood ' + stood.toFixed(2) + ' s');
    assert.ok(hardest < 3, b.route.spec.id + ' braked with ' + hardest.toFixed(1) + ' m/s2');
    assert.ok(jolt < 0.12, b.route.spec.id + ' lost its last ' + jolt.toFixed(2) + ' m/s at once');
    assert.equal(b.served - served, 1); assert.ok(b.speed > 1); assert.notEqual(t.system.nextStop(b).id, stop.id);
  }
  t.system.dispose();
});

test('9. hazard lamps blink at the stop, the indicator before and after it', () => {
  const t = stage(), b = only(t, 0);
  t.system.place(b, b.route.stops[1]!.s - 20);
  assert.equal(t.system.signal(b), 'right');
  let on = 0, off = 0; const seen = new Set<string>();
  t.run(20, () => { seen.add(t.system.signal(b)); if (b.phase === 'stopped') { assert.equal(t.system.lit(b, 'left'), t.system.lit(b, 'right')); assert.ok(t.system.lit(b, 'brake')); if (t.system.lit(b, 'left')) on++; else off++; } });
  assert.ok(on > 100 && off > 100, 'the lamps blink'); assert.ok(seen.has('hazard') && seen.has('left'));
  lookAt(t, b); t.system.frame(1); assert.ok(t.system.stats().ledGlow > 1, 'the boards stay lit');
  t.system.dispose();
});

test('10. a bus halts for a player on foot within 14 m and waits as long as it takes', () => {
  const t = stage(), b = cruising(t), at = before(b, YIELD_DISTANCE - 0.5), id = spawnPlayer(t, at);
  t.run(8);
  const gap = (): number => Math.hypot(at.x - b.pose.x, at.z - b.pose.z) - b.shape.length / 2;
  assert.equal(b.speed, 0); assert.equal(b.phase, 'yielding'); assert.ok(gap() > YIELD_GAP - 0.6, 'gap ' + gap().toFixed(2));
  const s = b.s; t.run(TRAFFIC_PATIENCE_S * 3); assert.equal(b.s, s, 'it never pushes past the player');
  t.s.entities.mutate(id, 'physics', (e) => { e.position.x += 60; });
  t.run(4); assert.ok(b.speed > 2, 'it goes on once the way is clear');
  t.system.dispose();
});

test('11. the view is 40 degrees wide and 14 m deep', () => {
  for (const [ahead, right, yields] of [[13, 0, true], [12, 3.9, true], [12, -3.9, true], [12, 6.5, false], [6, 5, false], [16.5, 0, false], [-16, 0, false]] as const) {
    const t = stage(), b = cruising(t);
    spawnPlayer(t, before(b, ahead, right)); t.system.tick(FIXED_DT);
    assert.equal(b.phase === 'yielding', yields, ahead + ' m ahead, ' + right + ' m aside');
    t.system.dispose();
  }
});

test('12. a bus halts for the vehicle the player drives, however it stands', () => {
  for (const turn of [0, Math.PI / 2]) {
    const t = stage(), b = cruising(t), at = before(b, 13), car = t.s.entities.spawn(EntityKind.Vehicle, { position: { ...at }, yaw: b.pose.yaw + turn, authority: 'physics', archetype: 'sedan' });
    const id = spawnPlayer(t, at); t.s.entities.mutate(id, 'physics', (e) => { e.vehicle = car; });
    t.run(TRAFFIC_PATIENCE_S * 2 + 8);
    assert.equal(b.speed, 0); assert.ok(Math.hypot(at.x - b.pose.x, at.z - b.pose.z) > b.shape.length / 2 + 2);
    t.system.dispose();
  }
});

test('13. somebody in the station below the street does not stop a bus', () => {
  const t = stage(), b = cruising(t), p = before(b, 8);
  spawnPlayer(t, { ...p, y: p.y - 7 }); t.system.tick(FIXED_DT);
  assert.equal(b.phase, 'driving'); t.system.dispose();
});

test('14. an abandoned car holds a bus up for a while but never for good', () => {
  const t = stage(), b = cruising(t), at = before(b, 12);
  t.s.entities.spawn(EntityKind.Vehicle, { position: { ...at }, yaw: b.pose.yaw, authority: 'physics', archetype: 'sedan' });
  t.run(6); assert.equal(b.speed, 0); const s = b.s;
  t.run(TRAFFIC_PATIENCE_S + 14); assert.ok(b.s > s + 25, 'moved ' + (b.s - s).toFixed(1) + ' m');
  t.system.dispose();
});

test('15. half an hour of service: every line completes its loop, serves every stop and nobody gets stuck', () => {
  const t = stage(), start = t.system.buses.map((b) => b.s), idle = t.system.buses.map(() => 0);
  let longest = 0;
  t.run(1800, () => t.system.buses.forEach((b, i) => { idle[i] = b.speed < 0.05 ? idle[i]! + FIXED_DT : 0; longest = Math.max(longest, idle[i]!); }));
  t.system.buses.forEach((b, i) => { assert.ok(b.s - start[i]! > b.route.length * 2, b.route.spec.id + ' drove ' + (b.s - start[i]!).toFixed(0) + ' m'); assert.ok(b.served >= b.route.stops.length * 2); });
  assert.ok(longest < DWELL_S + TRAFFIC_PATIENCE_S + 8, 'longest halt ' + longest.toFixed(1) + ' s');
  t.system.dispose();
});

test('16. no collider, no entity, no light, no shadow, at most six draw calls', () => {
  const t = stage(), [shuttle, green, blue] = t.system.buses as [Bus, Bus, Bus];
  // All three before the main gate at night, two of them with every lamp lit.
  t.env.night = 1;
  t.system.place(shuttle, shuttle.route.stops[3]!.s); t.system.place(blue, blue.route.stops[3]!.s - 25); t.system.place(green, green.route.stops[1]!.s);
  t.s.camera.position.set((shuttle.pose.x + green.pose.x) / 2, shuttle.pose.y + 5, (shuttle.pose.z + green.pose.z) / 2);
  let most = 0;
  t.run(3, () => { t.system.frame(0.5); assert.equal(t.system.stats().visibleBuses, 3); most = Math.max(most, t.system.drawCalls); });
  assert.equal(MAX_DRAW_CALLS, 6); assert.equal(most, 6);
  let meshes = 0;
  t.system.root.traverse((o: Object3D) => { assert.notEqual((o as { isLight?: boolean }).isLight, true); if ((o as Mesh).isMesh) { meshes++; assert.equal(o.castShadow, false, o.name); assert.equal(Array.isArray((o as Mesh).material), false); } });
  assert.ok(meshes <= MAX_DRAW_CALLS, meshes + ' meshes in all');
  const { colliders, pointLights } = t.system.stats();
  assert.equal(colliders, 0); assert.equal(pointLights, 0); assert.deepEqual(t.touched, [], 'physics was never called');
  assert.equal([...t.s.entities.all(EntityKind.Vehicle)].length, 0);
  t.system.dispose();
});

test('17. boards, cabin and headlights come on at night', () => {
  const t = stage(), b = only(t, 0); lookAt(t, b);
  t.system.frame(1); const day = t.system.stats();
  t.env.night = 1; t.system.frame(1); const night = t.system.stats();
  assert.equal(day.cabinGlow, 0); assert.equal(day.headlights, false); assert.ok(day.ledGlow > 0);
  assert.ok(night.cabinGlow > 0.5 && night.ledGlow > day.ledGlow); assert.equal(night.headlights, true); assert.equal(night.pointLights, 0);
  t.system.dispose();
});

test('18. buses farther than 180 m from the camera are not drawn', () => {
  const t = stage(), b = only(t, 0); assert.equal(CULL_DISTANCE, 180);
  t.s.camera.position.set(b.pose.x + CULL_DISTANCE - 2, 900, b.pose.z); t.system.frame(1); assert.equal(b.visible, true, 'height does not count');
  t.s.camera.position.x = b.pose.x + CULL_DISTANCE + 2; t.system.frame(1); assert.equal(b.visible, false);
  t.s.camera.position.set(9000, 0, 9000); t.system.frame(1);
  assert.equal(t.system.drawCalls, 0); assert.equal(t.system.root.visible, false); assert.equal(t.system.stats().visibleBuses, 0);
  const s = b.s; t.run(3); assert.ok(b.s > s, 'it keeps its timetable while nobody looks');
  t.system.dispose();
});

const model = (meshes: number): { scene: Group } => {
  const scene = new Group();
  for (let i = 0; i < meshes; i++) scene.add(new Mesh(new BoxGeometry(2, 3, 9).translate(0, 5, 0), new MeshStandardMaterial({ emissive: new Color(0xffcc88) })));
  return { scene };
};
test('19. a finished model replaces the built body and keeps the budget', async () => {
  const released: string[] = [], ids = Object.values(GLB_SLOTS);
  assert.deepEqual(ids, ['props.ku_shuttle_bus', 'props.seoul_bus_273']);
  const t = stage({ has: (id) => ids.includes(id), load: async <T>() => model(1) as T, release: (id) => { released.push(id); } });
  assert.equal(t.system.stats().glb.ku_shuttle, 'loading');
  const b = only(t, 0); lookAt(t, b); t.system.frame(1); assert.ok(t.system.root.getObjectByName('campus_transit.ku_shuttle')!.visible, 'the built body shows until the model is there');
  await t.system.settled(); t.system.frame(1);
  assert.deepEqual(t.system.stats().glb, { ku_shuttle: 'loaded', seoul_273: 'loaded', seoul_144: 'absent' });
  assert.equal(t.system.root.getObjectByName('campus_transit.ku_shuttle')!.visible, false); assert.ok(t.system.drawCalls <= MAX_DRAW_CALLS);
  t.system.dispose(); assert.deepEqual(released.sort(), [...ids].sort());
});

test('20. a model that fails or costs too many draw calls leaves the built bus in place', async () => {
  const t = stage({ has: () => true, load: async <T>(id: string) => { if (id === GLB_SLOTS.ku_shuttle) throw new Error('broken file'); return model(4) as T; } });
  await t.system.settled(); const { glb } = t.system.stats();
  assert.equal(glb.ku_shuttle, 'failed'); assert.equal(glb.seoul_273, 'over_budget');
  for (const i of [0, 1]) { lookAt(t, only(t, i)); t.system.frame(1); assert.ok(t.system.root.getObjectByName('campus_transit.' + LINES[i]!.id)!.visible); }
  t.system.dispose();
});

test('21. body shapes, liveries and board texts', () => {
  assert.deepEqual(LINES.map((l) => l.led), ['고려대 셔틀 · 안암역↔중앙광장', '273 고려대앞 · 혜화', '144 안암오거리 · 종로']);
  assert.equal(LIVERIES.ku_shuttle.lower, '#8b0029');
  for (const l of LINES) {
    const g = buildBusBody(l.id), box = g.boundingBox!, s = SHAPES[l.id];
    assert.ok(Math.abs(box.max.z - box.min.z - s.length) < 0.4 && box.min.y >= SKIRT_Y - 0.05 && box.max.y < s.height + 0.4);
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv'), ix = g.index!;
    for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1);
    // Faces wound the wrong way would be invisible from outside.
    for (let i = 0; i < ix.count; i += 3) {
      const [a, b, c] = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)], e = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)] as const, f = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)] as const;
      assert.ok((e[1] * f[2] - e[2] * f[1]) * n.getX(a) + (e[2] * f[0] - e[0] * f[2]) * n.getY(a) + (e[0] * f[1] - e[1] * f[0]) * n.getZ(a) > -1e-6, l.id + ' triangle ' + i / 3);
    }
    g.dispose();
  }
});

test('22. dispose frees everything once, also with a model still on its way', async () => {
  const gate = Promise.withResolvers<unknown>(), released: string[] = [];
  const t = stage({ has: (id) => id === GLB_SLOTS.ku_shuttle, load: <T>() => gate.promise as Promise<T>, release: (id) => { released.push(id); } });
  let freed = 0; const parts: Mesh[] = [];
  t.system.root.traverse((o) => { if ((o as Mesh).isMesh) { parts.push(o as Mesh); (o as Mesh).geometry.addEventListener('dispose', () => { freed++; }); } });
  t.system.dispose(); t.system.dispose();
  assert.equal(freed, parts.length); assert.equal(t.s.scene.children.length, 0); assert.equal(t.system.disposed, true);
  gate.resolve(model(1)); await t.system.settled();
  assert.deepEqual(released, [GLB_SLOTS.ku_shuttle]); assert.equal(t.system.root.children.length, 0);
  t.system.tick(FIXED_DT); t.system.frame(1); assert.equal(t.system.drawCalls, 0);
});

test('23. the module starts once, resets to the same place and shuts down', async () => {
  const t = stage(); t.system.dispose();
  const m = createCampusTransit(t.s); assert.equal(m.name, MODULE_NAME); assert.equal(createModule(t.s).name, 'campus_transit');
  await m.init(); const first = m.system; await m.init(); assert.equal(m.system, first);
  const start = first!.buses.map((b) => b.s);
  for (let i = 1; i <= 300; i++) m.tick!.resolve!({ tick: i, dt: FIXED_DT, timeS: i * FIXED_DT });
  m.frame!.animate!({ frameDt: FIXED_DT, alpha: 0.5, tick: 300 });
  assert.ok(first!.buses.every((b, i) => b.s > start[i]!));
  m.reset!(1); assert.deepEqual(first!.buses.map((b) => b.s), start);
  m.dispose(); m.dispose(); assert.equal(m.system, null); assert.equal(t.s.scene.children.length, 0);
});

test('24. src/app/modules.ts registers campusTransit right behind beophuDistrict', () => {
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  assert.match(modules, /^import \{ createModule as campusTransit \} from '\.\.\/places\/campus_transit\/module\.ts';$/m);
  assert.match(modules, /^export const MODULES.*beophuDistrict,.* campusTransit, /m);
});
