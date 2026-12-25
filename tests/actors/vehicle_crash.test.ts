/** What a crash looks like, worked out without a screen and without the model files: a small car made of boxes stands in for them. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import { NO_ENTITY } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { VehicleController } from '../../src/contracts/physics.ts';
import type { Visual } from '../../src/actors/agents.ts';
import { Frustum } from '../../src/actors/lod.ts';
import { NEW_FORMAT } from '../../src/actors/registry.ts';
import { smashed, Traffic } from '../../src/actors/traffic.ts';
import type { Drive } from '../../src/actors/traffic.ts';
import { MOST, Pool, sparksOf } from '../../src/actors/vehicle_damage_fx.ts';
import { dentAt, Panel, readVehicle, WEAR_REC, writeWear } from '../../src/actors/vehicle_model.ts';
import type { VehicleModel } from '../../src/actors/vehicle_model.ts';
import { DamageBook, Lens, VehicleDamage } from '../../src/physics/vehicle_damage.ts';

const SIZE = { length: 4.8, width: 1.8, height: 1.45 }, FRONT = { x: -0.5, y: 0.55, z: -2.4 }, BACKWARDS = { x: 0, y: 0, z: 1 }, simple = (i: Uint32Array): Uint32Array => i;
/** Parts carry the names that the real models use. */
function boxCar(bonnet = true): Object3D {
  const root = new Group(), part = (name: string, material: string, g: BufferGeometry, x: number, y: number, z: number, glass = false): Object3D => { const o = new Mesh(g, new MeshPhysicalMaterial({ name: material, transparent: glass, opacity: glass ? 0.4 : 1 })); o.name = name; o.position.set(x, y, z); root.add(o); return o; };
  part('body', 'paint', new BoxGeometry(1.8, 0.5, 4.8, 6, 2, 16), 0, 0.5, 0); part('cabin', 'paint', new BoxGeometry(1.4, 0.5, 2, 4, 2, 6), 0, 1.2, 0.3); if (bonnet) part('lid', 'paint', new BoxGeometry(1.4, 0.03, 1.3, 12, 1, 12), 0, 0.8, -1.55); part('screen', 'glass', new BoxGeometry(1.3, 0.4, 0.02), 0, 1.15, -0.75, true);
  for (const [x, z, n] of [[-0.8, -1.4, 'wheel_fl'], [0.8, -1.4, 'wheel_fr'], [-0.8, 1.4, 'wheel_rl'], [0.8, 1.4, 'wheel_rr']] as const) part(n, 'wheel', new BoxGeometry(0.2, 0.62, 0.62), x, 0.31, z);
  for (const x of [-0.65, 0.65]) { part('lamp', 'lamp_front', new BoxGeometry(0.3, 0.12, 0.05), x, 0.65, -2.4, true); part('light', 'lamp_tail', new BoxGeometry(0.3, 0.12, 0.05), x, 0.65, 2.4, true); } return root;
}
const model = (bonnet = true): VehicleModel => readVehicle([boxCar(bonnet), boxCar(bonnet), boxCar(bonnet)], NEW_FORMAT, 160, simple);
const visual = (id: number, o: Partial<Visual> = {}): Visual => ({ id: id as EntityId, kind: 3, archetype: 30, key: 'sedan', seed: 0.3, seed2: 0.4, flags: 1, behaviour: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, px: 0, py: 0, pz: 0, pyaw: 0, ppitch: 0, proll: 0, ahead: 0, speed: 0, vx: 0, vz: 0, turn: 0, accel: 0, moved: 0, downedS: 0, fromSim: false, ex: 0, ey: 0, ez: 0, eyaw: 0, age: 1, distance: 8, stamp: 0, slot: -1, level: -1, fade: 1, ...o });
interface Car { slip: number; surface: string; drift: number; pops: number; damage: VehicleDamage }
const controller = (book: DamageBook, id: number, o: Partial<Car> = {}): VehicleController & { car: Car } => { const car: Car = { slip: 0, surface: 'asphalt', drift: 0, pops: 0, damage: book.of(id as EntityId), ...o }; return { id: id as EntityId, car, speed: 0, rpm: 0.3, get wheels() { return Array.from({ length: 4 }, () => ({ contact: true, surface: car.surface, spin: 0, steer: 0, suspension: 0, slip: car.slip })); }, feel: { state: 'ground', lean: 0, wheelie: 0, airS: 0, shock: 0, slide: 0, accelAhead: 0, accelSide: 0, stride: 0, strideHz: 0, tip: 0, charge: 0, surge: 0, comfort: 1 }, thrown: null, setInput() {}, teleport() {}, damage: car.damage, book, gearShown: 1, shifting: 0, get pops() { return car.pops; }, get drift() { return car.drift; } } as unknown as VehicleController & { car: Car }; };
function stage(): { traffic: Traffic; scene: Scene; model: VehicleModel; book: DamageBook; frame(list: readonly (readonly [Visual, VehicleController | null])[], n?: number, more?: Partial<Drive>): void } {
  const scene = new Scene(), traffic = new Traffic(scene), m = model(), camera = new PerspectiveCamera(60, 1.6, 0.1, 500), frustum = new Frustum(); camera.position.set(-6, 3, -8); camera.lookAt(0, 0.5, 0); camera.updateMatrixWorld(); frustum.set(camera); traffic.add('sedan', { key: 'sedan', asset: 'test', format: NEW_FORMAT, borrowed: false }, m);
  return { traffic, scene, model: m, book: new DamageBook(), frame(list, n = 1, more = {}) { for (let i = 0; i < n; i++) { traffic.begin(); for (const [v, c] of list) { if (!traffic.stateOf(v)) traffic.enter(v); traffic.place(v, { controller: c, occupied: true, braking: 0, dark: false, wet: 0, ...more }, 1 / 60, frustum, 1); } traffic.end(); } } };
}

test('the bonnet is found by its shape and gets an engine to cover, a bus has none', () => {
  const m = model(), without = model(false); assert.ok(m.shell.cowl && Math.abs(m.shell.cowl.z + 0.9) < 0.02 && Math.abs(m.shell.cowl.y - 0.815) < 0.01, JSON.stringify(m.shell)); assert.equal(without.shell.cowl, null);
  for (const level of m.levels.slice(0, 2)) { let lid = 0, low = 9; for (const b of level) { const a = b.geometry.getAttribute('aPart'), p = b.geometry.getAttribute('position'); for (let i = 0; i < a.count; i++) if (a.getW(i) === Panel.Hood) { lid++; low = Math.min(low, p.getY(i)); assert.ok(p.getZ(i) <= -0.89 && p.getZ(i) >= -2.21); } } assert.ok(lid > 50, 'corners ' + lid); assert.ok(low > 0.7); }
  assert.ok(m.triangles[0]! > without.triangles[0]! + 100, 'an underside and something below it');
});
test('metal moves most where it was hit, inwards, and not at all at the other end', () => {
  const d = new VehicleDamage(1 as EntityId), out = new Vector3(); d.take(1, 11, FRONT, BACKWARDS, SIZE); const hit = dentAt(d, -0.5, 0.55, -2.4, out).z, near = dentAt(d, 0.1, 0.55, -2.4, out).z; assert.ok(hit > 0.2 && hit < 0.5, String(hit)); assert.ok(near < hit && near > 0); assert.equal(dentAt(d, 0, 0.55, 2.4, out).length(), 0);
  const rec = new Float32Array(3 * WEAR_REC * 4); assert.equal(writeWear(rec, 1, d, 1, 0.3, 0), true); const o = WEAR_REC * 4; assert.equal(rec[o + 6], 1); assert.ok(Math.abs(rec[o + 5]! - 0.3) < 1e-6); assert.ok(Math.abs(rec[o + 24 + 6]! - d.dents[0]!.pz) < 1e-6); assert.equal(rec[o + 8], 0, 'the left headlamp is dark'); assert.ok(rec.subarray(0, o).every((x) => x === 0) && rec.subarray(2 * o).every((x) => x === 0), 'other cars are left alone');
  assert.equal(writeWear(rec, 1, new VehicleDamage(1 as EntityId), 1, 0, 0), false); assert.equal(rec[o + 6], 0, 'a whole car in the same place is not bent');
});
test('bending adds nothing to what travels from corner to pixel, where every place is taken', () => {
  const names = (f: string): Set<string> => new Set([...readFileSync(new URL('../../src/actors/' + f, import.meta.url), 'utf8').matchAll(/varyingProperty\('\w+', '(\w+)'/g)].map((m) => m[1]!)), had = names('vehicle_material.ts'), used = names('vehicle_model.ts'); assert.ok(used.size > 0); for (const n of used) assert.ok(had.has(n), n + ' would be the seventeenth value; WebGPU allows sixteen');
});
test('all cars of a kind share their materials, however different their dents', () => {
  const s = stage(), count = (): { meshes: number; materials: number } => { const m = new Set<unknown>(); let n = 0; s.scene.traverse((o) => { if (o instanceof Mesh) { n++; m.add(o.material); } }); return { meshes: n, materials: m.size }; }, before = count(), cars = Array.from({ length: 40 }, (_, i) => [visual(i + 1, { x: i * 0.1 }), controller(s.book, i + 1)] as const); cars.forEach(([, c], i) => { c.car.damage.take(1, 2 + i * 0.4, { ...FRONT, x: (i % 9) * 0.2 - 0.8 }, BACKWARDS, SIZE); }); s.frame(cars, 5); assert.deepEqual(count(), before); assert.equal(s.traffic.stats.vehicles, 40);
});
test('a crash throws 20 to 60 sparks, more for a harder one, and two cars throw them once', () => {
  assert.equal(sparksOf(0.8), 0); assert.ok(sparksOf(2) >= 20 && sparksOf(40) === 60); for (let b = 2; b < 20; b++) assert.ok(sparksOf(b + 1) >= sparksOf(b)); const s = stage(), a = visual(1), b = visual(2, { z: -4.8 }), A = controller(s.book, 1), B = controller(s.book, 2); s.frame([[a, A], [b, B]], 3); assert.equal(s.traffic.fx.sparks.alive, 0);
  A.car.damage.take(5, 9, FRONT, BACKWARDS, SIZE); B.car.damage.take(5, 9, { x: -0.5, y: 0.55, z: 2.4 }, { x: 0, y: 0, z: -1 }, SIZE); s.frame([[a, A], [b, B]]); const n = s.traffic.fx.sparks.alive; assert.ok(n >= 20 && n <= 60, n + ' sparks'); assert.ok(s.traffic.fx.shards.alive > 25, 'glass and paint'); s.frame([[a, A], [b, B]], 2); assert.ok(s.traffic.fx.sparks.alive <= n, 'one crash, one shower'); s.frame([[a, A], [b, B]], 200); assert.equal(s.traffic.fx.sparks.alive, 0, 'they go out');
});
test('steam first, then black smoke, then flames', () => {
  const s = stage(), v = visual(1), c = controller(s.book, 1), d = c.car.damage, fx = s.traffic.fx, dark = (): number => { let n = 0; for (let o = 0; o < fx.smoke.max * 4; o += 4) if (fx.smoke.t[o]! < fx.smoke.t[o + 1]! && fx.smoke.c[o]! < 0.1) n++; return n; }; s.frame([[v, c]], 60); assert.equal(fx.smoke.alive, 0);
  d.engine = 0.5; d.version++; s.frame([[v, c]], 90); assert.ok(fx.smoke.alive > 5 && dark() === 0 && fx.fire.alive === 0, 'white'); d.engine = 0.25; s.frame([[v, c]], 90); assert.ok(dark() > 5, 'black'); d.engine = 0.05; let most = 0; for (let i = 0; i < 90; i++) { s.frame([[v, c]]); most = Math.max(most, fx.fire.alive); } assert.ok(most > 10, 'flames ' + most);
  const e = stage(), cart = visual(3, { key: 'patrolCart' }), k = controller(e.book, 3); e.traffic.add('patrolCart', { key: 'patrolCart', asset: 'test', format: NEW_FORMAT, borrowed: false }, model(false)); k.car.damage.engine = 0.05; k.car.damage.version++; e.frame([[cart, k]], 60); assert.equal(e.traffic.fx.smoke.alive + e.traffic.fx.fire.alive, 0, 'a cart with a battery has nothing to boil');
});
test('sliding wheels leave black marks and smoke on the road, rolling ones and grass do not', () => {
  const s = stage(), v = visual(1, { speed: 12, vz: -12, distance: 10 }), c = controller(s.book, 1), fx = s.traffic.fx, go = (n: number): void => { for (let i = 0; i < n; i++) { v.z -= 0.2; s.frame([[v, c]]); } }; go(40); assert.equal(fx.marks, 0); assert.equal(fx.smoke.alive, 0);
  c.car.slip = 0.9; c.car.drift = 0.6; go(60); const n = fx.marks; assert.ok(n >= 80, n + ' pieces'); assert.ok(fx.smoke.alive > 40, fx.smoke.alive + ' clouds'); c.car.surface = 'grass'; go(40); assert.equal(fx.marks, n); c.car.surface = 'asphalt'; go(1500); assert.ok(fx.marks > MOST.marks); assert.ok(fx.smoke.alive <= MOST.smoke); let drawn = 0; s.scene.traverse((o) => { if (o.name === 'tyre marks') drawn = ((o as Mesh).geometry as unknown as { instanceCount: number }).instanceCount; }); assert.equal(drawn, MOST.marks, 'the oldest make room');
});
test('a traffic car that brakes hard leaves marks without any physics', () => { const s = stage(), v = visual(1, { speed: 9, vz: -9, accel: -8, fromSim: true }); for (let i = 0; i < 30; i++) { v.z -= 0.15; s.frame([[v, null]]); } assert.ok(s.traffic.fx.marks > 20); });
test('a blow rocks the body and springs the bonnet, which then flaps in the wind', () => {
  const s = stage(), v = visual(1), c = controller(s.book, 1); s.frame([[v, c]], 5); const q = s.traffic.stateOf(v)!; assert.equal(q.hood, 0); c.car.damage.take(3, 10, FRONT, BACKWARDS, SIZE); let low = 0; for (let i = 0; i < 25; i++) { s.frame([[v, c]]); low = Math.min(low, q.dive); } assert.ok(low < -0.02, 'the nose dips ' + low); s.frame([[v, c]], 200); assert.ok(Math.abs(q.dive) < 0.004, 'and comes to rest'); const rest = q.hood; assert.ok(rest > 0.05);
  v.speed = 18; let lo = 9, hi = 0; for (let i = 0; i < 120; i++) { s.frame([[v, c]]); if (i > 20) { lo = Math.min(lo, q.hood); hi = Math.max(hi, q.hood); } } assert.ok(hi - lo > 0.02 && hi > rest, lo + ' to ' + hi);
});
test('broken lamps give no light, on the car or on the road', () => {
  const s = stage(), v = visual(1), c = controller(s.book, 1), out = new Vector3(), { headlamps } = s.model; s.frame([[v, c]], 60, { dark: true }); const q = s.traffic.stateOf(v)!; assert.ok(q.head > 0.95); const left = headlamps.find((h) => h.x < 0)!, right = headlamps.find((h) => h.x > 0)!; assert.ok(s.traffic.toWorld(v, q, left, out).y > 0.3);
  c.car.damage.take(5, 6, FRONT, BACKWARDS, SIZE); assert.equal(c.car.damage.broken, Lens.HeadLeft); s.frame([[v, c]], 60, { dark: true }); assert.ok(q.head < 0.6 && q.head > 0.05, 'half the light: ' + q.head); assert.ok(s.traffic.toWorld(v, q, left, out).y < -100, 'its star is out of sight'); assert.ok(s.traffic.toWorld(v, q, right, out).y > 0.3); assert.ok(s.traffic.toWorld(v, q, { x: left.x, y: left.y, z: left.z }, out).y > 0.3, 'only lamps vanish, not whatever sits beside them'); assert.equal(smashed(s.model, Lens.HeadLeft, s.model.tailLamps[0]!), false);
});
test('dents stay when the simulation gets its car back, and a new game sweeps the street', () => {
  const s = stage(), v = visual(1), c = controller(s.book, 1); c.car.damage.take(5, 9, FRONT, BACKWARDS, SIZE); s.frame([[v, c]], 5); v.fromSim = true; s.frame([[v, null]], 5); const q = s.traffic.stateOf(v)!; assert.equal(q.damage, c.car.damage); assert.equal(s.traffic.wear.array[q.slot * WEAR_REC * 4 + 6], 1); s.traffic.leave(v); const w = visual(2); s.frame([[w, controller(s.book, 2)]], 2); const r = s.traffic.stateOf(w)!; assert.equal(s.traffic.wear.array[r.slot * WEAR_REC * 4 + 6], 0, 'the next car in the same place is whole'); s.traffic.leave(w); s.traffic.fx.marks = 3; s.frame([]); assert.equal(s.traffic.fx.marks, 0); void NO_ENTITY;
});
test('a full pool makes room for the newest and counts what is alive', () => { const p = new Pool(4); for (let i = 0; i < 7; i++) p.add(i, 1, 0, 0, 0, 0, 1, 1, 1, [1, 1, 1], 1, 0, 0); assert.equal(p.alive, 4); p.step(0.5, 0, 9.81, 0.3); assert.equal(p.alive, 4); p.step(0.6, 0, 9.81, 0.3); assert.equal(p.alive, 0); for (const y of [p.p[1]!, p.p[5]!]) assert.ok(y >= 0, 'nothing falls through the road'); });
