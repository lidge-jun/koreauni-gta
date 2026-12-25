/** Crashes between vehicles: who keeps which speed, who spins, what bends, and what the car is still worth afterwards. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { bookOf, bounce, bumpImpulse, DamageBook, DENTS, Lens, severity, Stage, VehicleDamage, Zone, zoneOf } from '../../src/physics/vehicle_damage.ts';
import type { Rig } from './fixture.ts';
import { COAST, rig, testWorld } from './fixture.ts';

const DEG = 180 / Math.PI, SEDAN = { length: 4.9, width: 1.86, height: 1.47 }, wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a)), one = 1 as EntityId;
const push = (r: Rig, id: EntityId, x: number, z: number): void => { r.physics.vehicle(id)!.body.setLinvel({ x, y: 0, z }, true); };
const WALL = { size: 400, buildings: [{ x: 0, z: -30, w: 120, d: 20, h: 10 }] };
/** Into a wall at so many m/s; returns what is left of the car. */
const intoWall = async (speed: number): Promise<VehicleDamage> => { const r = await rig(testWorld(WALL)), id = r.vehicle('sedan', { x: 0, y: 0, z: -10 }), v = r.physics.vehicle(id)!; r.step(30); v.setInput(COAST); push(r, id, 0, -speed); r.step(120); const d = v.damage; r.dispose(); return d; };
const FRONT = { x: 0, y: 0.55, z: -2.45 }, BACK = { x: 0, y: 0, z: 1 };

test('a rear-end crash keeps the momentum and dents the nose of one car and the tail of the other', async (t) => {
  for (const speed of [4, 10, 20]) {
    const r = await rig(testWorld({ size: 400 })), a = r.vehicle('sedan', { x: 0, y: 0, z: 12 }), b = r.vehicle('sedan', { x: 0, y: 0, z: 0 }), A = r.physics.vehicle(a)!, B = r.physics.vehicle(b)!; r.step(30); A.setInput(COAST); B.setInput(COAST); push(r, a, 0, -speed);
    const sum = (): number => A.body.linvel().z + B.body.linvel().z; let before = 0, n = 0; while (r.events.collisions().length === 0 && n++ < 300) { before = sum(); r.step(); } r.step(2);
    t.diagnostic(speed + ' m/s: ' + A.speed.toFixed(1) + ' and ' + B.speed.toFixed(1) + ' m/s afterwards'); assert.ok(Math.abs(sum() - before) < 0.03 * speed + 0.05, 'momentum ' + before + ' -> ' + sum()); assert.ok(B.speed > A.speed, 'the car in front leaves faster');
    assert.ok(A.damage.zones[Zone.Front]! > 0 && A.damage.zones[Zone.Rear] === 0); assert.ok(B.damage.zones[Zone.Rear]! > 0 && B.damage.zones[Zone.Front] === 0); r.dispose();
  }
});
test('the harder the wall, the worse the car: scratches, steam, smoke, and the engine loses pull', async () => {
  const [bump, crash, wreck] = await Promise.all([intoWall(4), intoWall(9), intoWall(17)]) as [VehicleDamage, VehicleDamage, VehicleDamage];
  assert.deepEqual([bump.stage, crash.stage, wreck.stage], [Stage.Light, Stage.Medium, Stage.Heavy]); assert.equal(bump.steam, 0); assert.ok(crash.steam > 0 && crash.smoke === 0); assert.ok(wreck.smoke > 0 && wreck.fire > 0);
  assert.equal(bump.power, 1); assert.ok(crash.power < 1 && wreck.power < crash.power && wreck.power >= 0.5); assert.ok(bump.hood < crash.hood && crash.hood < wreck.hood);
  const lamps = (d: VehicleDamage): number => (d.broken & Lens.HeadLeft ? 1 : 0) + (d.broken & Lens.HeadRight ? 1 : 0); assert.deepEqual([lamps(crash), lamps(wreck)], [1, 2], 'one headlamp goes first'); assert.equal(wreck.broken & (Lens.TailLeft | Lens.TailRight), 0);
});
test('the same crash leaves the same car', async () => { const [a, b] = await Promise.all([intoWall(13), intoWall(13)]) as [VehicleDamage, VehicleDamage]; assert.deepEqual([...a.zones, a.engine, a.hood, a.broken], [...b.zones, b.engine, b.hood, b.broken]); assert.deepEqual(a.dents, b.dents); });
test('blows are booked to the side they came from', () => {
  const y = 0.6; assert.equal(zoneOf({ x: 0, y, z: -2.4 }, { x: 0, y: 0, z: 1 }, SEDAN), Zone.Front); assert.equal(zoneOf({ x: 0, y, z: 2.4 }, { x: 0, y: 0, z: -1 }, SEDAN), Zone.Rear); assert.equal(zoneOf({ x: -0.9, y, z: 0 }, { x: 1, y: 0, z: 0 }, SEDAN), Zone.Left); assert.equal(zoneOf({ x: 0.9, y, z: 0 }, { x: -1, y: 0, z: 0 }, SEDAN), Zone.Right); assert.equal(zoneOf({ x: 0, y: 1.45, z: 0 }, { x: 0, y: -1, z: 0 }, SEDAN), Zone.Roof);
});
test('a crash that the solver cuts into pieces counts once', () => {
  const whole = new VehicleDamage(one), parts = new VehicleDamage(one); whole.take(10, 9, FRONT, BACK, SEDAN); for (let i = 0; i < 3; i++) parts.take(10 + i, 3, FRONT, BACK, SEDAN);
  assert.ok(Math.abs(whole.zones[0]! - parts.zones[0]!) < 1e-5); assert.ok(Math.abs(whole.engine - parts.engine) < 1e-9); const apart = new VehicleDamage(one); for (let i = 0; i < 3; i++) apart.take(10 + i * 100, 3, FRONT, BACK, SEDAN); assert.ok(apart.zones[0]! < whole.zones[0]!, 'three nudges are less than one crash');
});
test('a car that trembles against a wall is not wrecked by it', () => { const d = new VehicleDamage(one); for (let i = 0; i < 300; i++) d.take(10 + i * 4, 1.2, FRONT, BACK, SEDAN); assert.equal(d.power, 1); assert.ok(d.engine > 0.99, 'engine ' + d.engine); });
test('damage stays within bounds however often a car is hit', () => {
  const d = new VehicleDamage(one); let s = 7; const r = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 400; i++) { const a = r() * Math.PI * 2; d.take(i * 5, r() * 30, { x: Math.sin(a) * 2, y: r() * 2, z: Math.cos(a) * 4 }, { x: -Math.sin(a), y: r() - 0.6, z: -Math.cos(a) }, SEDAN); assert.ok(d.dentCount <= DENTS); for (let k = 0; k < d.dentCount; k++) { const q = d.dents[k]!, deep = Math.hypot(q.px, q.py, q.pz); assert.ok(deep <= 0.461 && q.reach <= 1.36, 'dent ' + deep); assert.ok(Math.abs(q.x) <= 0.94 && Math.abs(q.z) <= 2.46 && q.y <= 1.48); } }
  for (const v of [...d.zones, ...d.glass, ...d.bumpers, d.engine, d.hood, d.power, d.smoke, d.steam, d.fire]) assert.ok(v >= 0 && v <= 1, String(v)); assert.ok(d.power >= 0.5, 'it can still be driven'); d.take(1e6, NaN, FRONT, BACK, SEDAN); d.take(1e6, 5, { x: NaN, y: 0, z: 0 }, BACK, SEDAN); assert.ok(Number.isFinite(d.engine)); d.repair(); assert.equal(d.stage, Stage.Intact); assert.equal(d.dentCount, 0);
});
test('a push against the tail spins a car out, the same push amidships does not', async (t) => {
  const turned = async (z: number): Promise<number> => {
    const r = await rig(testWorld({ size: 800 })), a = r.vehicle('sedan', { x: 2.3, y: 0, z: 300 + z }), b = r.vehicle('sedan', { x: 0, y: 0, z: 300 }); for (const id of [a, b]) r.physics.vehicle(id)!.setInput(COAST); r.step(3); push(r, a, -5, -16); push(r, b, 0, -16);
    const e = r.entities.get(b)!; let sum = 0, last = e.yaw; r.step(180, () => { sum += wrap(e.yaw - last); last = e.yaw; }); r.dispose(); return Math.abs(sum) * DEG;
  };
  const tail = await turned(1.7), middle = await turned(0); t.diagnostic('tail ' + tail.toFixed(0) + ' degrees, middle ' + middle.toFixed(0)); assert.ok(tail > 80, String(tail)); assert.ok(middle < tail * 0.6, String(middle));
});
test('a car of the simulation remembers the blow when physics takes it over, and spins', async (t) => {
  const r = await rig(testWorld({ size: 800 })), a = r.vehicle('sedan', { x: 2.3, y: 0, z: 301.7 }), b = r.entities.spawn(EntityKind.Vehicle, { authority: 'sim', archetype: 'sedan', position: { x: 0, y: 0, z: 300 }, velocity: { x: 0, y: 0, z: -16 } }); r.physics.addProxy(b, { shape: 'box', half: { x: 0.93, y: 0.73, z: 2.45 } }); r.physics.vehicle(a)!.setInput(COAST);
  const s = r.entities.get(b)!, lane = (): void => { s.position.z -= 16 / 60; }; r.step(3, lane); push(r, a, -7, -16); let n = 0; while (!r.events.collisions().some((h) => h.other === b) && n++ < 60) r.step(1, lane); assert.ok(n < 60, 'they meet');
  const noted = bookOf(r.physics).get(b); assert.ok(noted && noted.zones[Zone.Right]! > 0, 'its right side is dented before physics owns it');
  // What the street does on the next 'resolve'.
  r.step(); r.entities.setAuthority(b, 'physics'); r.physics.createVehicle(b, 'sedan', s.position, s.yaw).setInput(COAST); const v = r.physics.vehicle(b)!; assert.equal(v.damage, noted); let sum = 0, last = s.yaw; r.step(150, () => { sum += Math.abs(wrap(s.yaw - last)); last = s.yaw; }); t.diagnostic('turned ' + (sum * DEG).toFixed(0) + ' degrees'); assert.ok(sum * DEG > 60);
  // Back to its lane and hit again: the old dents are still there.
  r.physics.remove(b); r.physics.createVehicle(b, 'sedan', { x: 0, y: 0, z: 200 }, 0); assert.equal(r.physics.vehicle(b)!.damage, noted); r.physics.reset(); r.vehicle('sedan', { x: 0, y: 0, z: 0 }); assert.equal(bookOf(r.physics).get(b), null, 'a new game starts with whole cars'); r.dispose();
});
test('a car of the simulation that snaps back into its lane does not wreck whoever nudged it', async (t) => {
  // It moves freely for 0.6 s after a touch. When nobody takes it over, it returns to its place within one tick, however far that is, and hits the car that stands there now.
  const r = await rig(testWorld({ size: 400 })), a = r.vehicle('sedan', { x: 0, y: 0, z: 6 }), b = r.entities.spawn(EntityKind.Vehicle, { authority: 'sim', archetype: 'sedan', position: { x: 0, y: 0, z: 0 } }); r.physics.addProxy(b, { shape: 'box', half: { x: 0.93, y: 0.73, z: 2.45 } }); const v = r.physics.vehicle(a)!; v.setInput(COAST); r.step(10); push(r, a, 0, -2.4);
  let fastest = 0; r.step(200, () => { v.setInput({ ...COAST, throttle: v.speed < 1.6 ? 0.35 : 0 }); fastest = Math.max(fastest, v.feel.shock); }); t.diagnostic('shock ' + fastest.toFixed(1) + ' m/s, front ' + v.damage.zones[0]!.toFixed(2) + ', engine ' + v.damage.engine.toFixed(2)); assert.ok(fastest > 5, 'the snap happens'); assert.equal(v.damage.power, 1); assert.ok(v.damage.worst < 0.35, 'front ' + v.damage.worst); assert.ok(bookOf(r.physics).get(b)!.worst < 0.35); r.dispose();
});
test('one fast car sets off a pile-up', async (t) => {
  const r = await rig(testWorld({ size: 400 })), ids = [30, 6, 0, -6, -12].map((z) => r.vehicle('sedan', { x: 0, y: 0, z })), at = ids.map((i) => r.entities.get(i)!.position.z); r.step(40); for (const i of ids) r.physics.vehicle(i)!.setInput({ ...COAST, handbrake: i !== ids[0] }); push(r, ids[0]!, 0, -22); r.step(240);
  const hurt = ids.map((i) => r.physics.vehicle(i)!.damage.worst); t.diagnostic(hurt.map((h) => h.toFixed(2)).join(' ')); for (const h of hurt) assert.ok(h > 0.05, 'every car in the row is hit'); assert.ok(hurt[1]! > hurt[4]!, 'the first takes most'); ids.slice(1).forEach((i, k) => { assert.ok(r.entities.get(i)!.position.z < at[k + 1]! - 0.5, 'pushed on'); }); r.dispose();
});
test('bumpers give back a nudge and swallow a crash, and a heavy car wins', () => {
  assert.ok(bounce(1) > 0.3 && bounce(14) < 0.1); for (let v = 1; v < 20; v++) assert.ok(bounce(v + 1) <= bounce(v)); const nudge = bumpImpulse(2, 0, 1500, 0.08, 1500, 1500), crash = bumpImpulse(15, 6, 12000, 0.08, 1500, 1500); assert.ok(nudge.back / 2 > crash.back / 15); assert.ok(crash.hook > 0 && bumpImpulse(15, -6, 12000, 0.08, 1500, 1500).hook === -crash.hook); assert.equal(bumpImpulse(-3, 0, 0, 0.08, 1500, 1500).back, 0); assert.ok(severity(0.5) === 0 && severity(30) === 1);
});
test('a wreck pulls worse than a new car and stumbles, but it still drives', async (t) => {
  const run = async (hurt: boolean): Promise<{ v: number; pops: number }> => { const r = await rig(testWorld({ size: 1000 })), id = r.vehicle('sedan', { x: 0, y: 0, z: 900 }), v = r.physics.vehicle(id)!; if (hurt) for (let i = 0; i < 4; i++) v.damage.take(i * 100, 14, FRONT, BACK, SEDAN); r.step(20); v.setInput({ ...COAST, throttle: 1 }); r.step(480); const out = { v: v.speed, pops: v.pops }; r.dispose(); return out; };
  const fresh = await run(false), wreck = await run(true); t.diagnostic('8 s: ' + fresh.v.toFixed(1) + ' m/s new, ' + wreck.v.toFixed(1) + ' m/s wrecked'); assert.ok(wreck.v < fresh.v * 0.8 && wreck.v > 6); assert.ok(wreck.pops > fresh.pops, 'it backfires');
});
test('six gears, each with a drop in revs, and a bang when they are changed flat out', async (t) => {
  for (const car of ['sedan', 'hatchback', 'suv', 'taxi', 'van', 'ambulance', 'bus']) { const r = await rig(testWorld({ size: 1000 })), id = r.vehicle(car, { x: 0, y: 0, z: 950 }), v = r.physics.vehicle(id)!; r.step(20); v.setInput({ ...COAST, throttle: 1 }); const seen: number[] = [], drops: number[] = []; let high = 0; r.step(1700, () => { if (v.gearShown !== seen.at(-1)) { if (seen.length > 1) drops.push(high); seen.push(v.gearShown); high = v.rpm; } else if (v.shifting === 0 && seen.length > 1 && drops.length === seen.length - 2) { drops.push(high - v.rpm); high = v.rpm; } }); assert.deepEqual(seen.filter((g) => g > 0), [1, 2, 3, 4, 5, 6], car); if (car === 'sedan') t.diagnostic('bangs ' + v.pops); assert.ok(v.pops >= 1, car); r.dispose(); }
  const r = await rig(testWorld({ size: 1000 })), id = r.vehicle('sedan', { x: 0, y: 0, z: 950 }), v = r.physics.vehicle(id)!; r.step(20); v.setInput({ ...COAST, throttle: 1 }); let n = 0; while (v.gearShown < 3 && n++ < 600) r.step(); const before = v.rpm; r.step(8); assert.ok(v.rpm < before - 0.12, 'revs fall from ' + before + ' to ' + v.rpm); r.dispose();
  const s = await rig(testWorld({ size: 1000 })), scooter = s.physics.vehicle(s.vehicle('scooter', { x: 0, y: 0, z: 950 }))!; scooter.setInput({ ...COAST, throttle: 1 }); s.step(400); assert.equal(scooter.gearShown, 1, 'a belt has no gears'); s.dispose();
});
test('a drift holds on the throttle, ends when it is let go, and is nothing for a bus', async (t) => {
  const run = async (car: string): Promise<{ held: number[]; after: number; speed: number }> => { const r = await rig(testWorld({ size: 1000 })), id = r.vehicle(car, { x: 0, y: 0, z: 600 }), v = r.physics.vehicle(id)!; v.setInput({ ...COAST, throttle: 1 }); let n = 0; while (v.speed < 15 && n++ < 1500) r.step(); v.setInput({ ...COAST, throttle: 1, steer: 1, handbrake: true }); r.step(24); v.setInput({ ...COAST, throttle: 1, steer: 1 }); const held: number[] = []; r.step(180, () => { held.push(Math.abs(v.drift) * DEG); }); const speed = Math.hypot(v.body.linvel().x, v.body.linvel().z); v.setInput({ ...COAST, throttle: 0.6 }); r.step(75); const after = Math.abs(v.drift) * DEG; r.dispose(); return { held, after, speed }; };
  const car = await run('sedan'), low = Math.min(...car.held.slice(20)), high = Math.max(...car.held); t.diagnostic('between ' + low.toFixed(0) + ' and ' + high.toFixed(0) + ' degrees for 3 s at ' + car.speed.toFixed(1) + ' m/s, ' + car.after.toFixed(1) + ' after letting go'); assert.ok(low > 12 && high < 80); assert.ok(car.after < 8); assert.ok(car.speed > 7); const bus = await run('bus'); assert.ok(Math.max(...bus.held) < 25);
});
test('nudges cost paint and no power, and the ice resurfacer survives a day of bumping into the boards', async () => {
  const d = new VehicleDamage(one); for (let i = 0; i < 40; i++) d.take(i * 100, 3, FRONT, BACK, SEDAN); assert.equal(d.power, 1); assert.ok(d.worst > 0.3, 'it shows');
  const r = await rig(testWorld({ ...WALL, surface: () => 'ice' })), id = r.vehicle('resurfacer', { x: 0, y: 0, z: -16 }), v = r.physics.vehicle(id)!; r.step(30); let hits = 0; for (let i = 0; i < 25; i++) { v.teleport({ x: 0, y: 0, z: -16 }, 0); v.setInput(COAST); push(r, id, 0, -5); const n = v.damage.serial; r.step(60); if (v.damage.serial > n) hits++; } assert.ok(hits > 20, hits + ' hits'); assert.equal(v.damage.power, 1); assert.ok(v.damage.stage < Stage.Heavy); r.dispose();
});
test('backing round a corner is no drift', async (t) => {
  const r = await rig(testWorld({ size: 400 })), id = r.vehicle('sedan', { x: 0, y: 0, z: 0 }), v = r.physics.vehicle(id)!; r.step(20); let most = 0; r.step(260, (i) => { v.setInput({ ...COAST, brake: 1, steer: i > 150 ? 0.5 : 0 }); most = Math.max(most, Math.abs(v.drift) * DEG); }); t.diagnostic(v.speed.toFixed(1) + ' m/s, at most ' + most.toFixed(1) + ' degrees'); assert.ok(v.speed < -5); assert.ok(most < 12, String(most)); assert.equal(v.gearShown, -1); r.dispose();
});
test('people and cones leave no dents, and a flank along a wall throws sparks without a crash', async () => {
  const r = await rig(testWorld({ size: 400 })), id = r.vehicle('sedan', { x: 0, y: 0, z: 30 }), v = r.physics.vehicle(id)!, ped = r.entities.spawn(EntityKind.Ped, { authority: 'sim', archetype: 'studentA', position: { x: -0.3, y: 0, z: 10 } }), cone = r.entities.spawn(EntityKind.Prop, { archetype: 'cone' }); r.physics.addProxy(ped, { shape: 'capsule', halfHeight: 0.6, radius: 0.27 }); r.physics.addDynamic(cone, { shape: 'box', half: { x: 0.2, y: 0.35, z: 0.2 } }, { x: 0.4, y: 0.35, z: 0 }, 5, 'stone'); r.step(20); push(r, id, 0, -12); r.step(200, () => { v.setInput({ ...COAST, throttle: v.speed < 12 ? 0.4 : 0 }); }); assert.ok(r.events.collisions().length >= 1); assert.equal(v.damage.stage, Stage.Intact); r.dispose();
  const w = await rig(testWorld({ size: 400 })); w.physics.addStatic('wall', { shape: 'box', half: { x: 0.5, y: 2, z: 60 } }, { x: 1.6, y: 2, z: 0 }, 0, 'stone'); const c = w.vehicle('sedan', { x: 0, y: 0, z: 30 }), u = w.physics.vehicle(c)!; w.step(20); push(w, c, 0.7, -13); let rubbed = 0; w.step(60, () => { u.setInput({ ...COAST, throttle: 0.5, steer: 0.25 }); if (u.damage.scrape.tick >= w.physics.tickCount - 1) rubbed++; }); assert.ok(rubbed > 5, rubbed + ' ticks'); assert.ok(u.damage.scrape.speed > 5 && u.damage.scrape.x > 0.5); assert.ok(u.damage.worst < 0.3); w.dispose();
});
test('the book forgets the oldest cars and lets only one of a pair push', () => { const b = new DamageBook(); for (let i = 1; i <= DamageBook.most + 10; i++) b.of(i as EntityId); assert.equal(b.get(one), null); assert.ok(b.get((DamageBook.most + 10) as EntityId)); b.at(100); assert.equal(b.claim(5e-324, 1e-323), true); assert.equal(b.claim(1e-323, 5e-324), false); assert.equal(b.claim(1.5e-323, 5e-324), true); b.at(130); assert.equal(b.claim(5e-324, 1e-323), true); });
