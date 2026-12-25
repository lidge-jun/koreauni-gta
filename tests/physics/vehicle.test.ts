import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { Surface } from '../../src/contracts/world.ts';
import { COAST, rig, STILL, testWorld } from './fixture.ts';

const CARS = ['sedan', 'hatchback', 'taxi', 'suv', 'van', 'ambulance'] as const;
const ALL = [...CARS, 'bus', 'shuttle', 'patrolCart', 'scooter', 'kickboard', 'resurfacer'] as const;

/** Distance needed to stop from a speed in m/s. */
async function stopFrom(archetype: string, speed: number, surface: Surface): Promise<{ distance: number; drift: number }> {
  const r = await rig(testWorld({ size: 400, surface: () => surface })), id = r.vehicle(archetype, { x: 0, y: 0, z: 200 }), v = r.physics.vehicle(id)!, e = r.entities.get(id)!;
  r.step(60);
  r.physics.impulse(id, { x: 0, y: 0, z: -speed * r.physics.world.bodies.getAll().find((b) => b.isDynamic())!.mass() });
  r.step(5); v.setInput({ ...COAST, throttle: 1 }); let n = 0; while (v.speed < speed && n++ < 600) r.step();
  const z = e.position.z; v.setInput({ ...COAST, brake: 1 }); n = 0;
  while (v.speed > 0.05 && n++ < 3000) r.step();
  const out = { distance: z - e.position.z, drift: Math.abs(e.position.x) };
  r.dispose();
  return out;
}

test('50 km/h to a stop takes 9 to 14 m on asphalt and more than twice that on ice', async (t) => {
  for (const a of CARS) {
    const dry = await stopFrom(a, 50 / 3.6, 'asphalt'), ice = await stopFrom(a, 50 / 3.6, 'ice');
    t.diagnostic(`${a}: asphalt ${dry.distance.toFixed(2)} m, ice ${ice.distance.toFixed(2)} m`);
    assert.ok(dry.distance >= 9 && dry.distance <= 14, `${a} ${dry.distance}`);
    assert.ok(ice.distance >= 2 * dry.distance); assert.ok(dry.drift < 0.1);
  }
});

test('every vehicle rests level, stays put on a 14% slope and sleeps', async (t) => {
  for (const a of ALL) for (const grade of [0, 0.143]) {
    const r = await rig(testWorld({ height: (_x, z) => z * grade })), id = r.vehicle(a, { x: 0, y: 0, z: 0 }), e = r.entities.get(id)!;
    r.step(60); const p = { ...e.position }, wheels = r.physics.vehicle(id)!.wheels.filter((w) => w.contact).length;
    r.step(540);
    const crept = Math.hypot(e.position.x - p.x, e.position.z - p.z);
    assert.equal(wheels, r.physics.vehicle(id)!.wheels.length, `${a} wheels`);
    assert.ok(crept < 0.02, `${a} crept ${crept} m on ${grade}`); assert.ok(Math.abs(e.position.y) < 0.03 + grade, `${a} rests at ${e.position.y}`);
    if (grade) t.diagnostic(`${a}: crept ${(crept * 1000).toFixed(2)} mm in 9 s`);
    r.dispose();
  }
});

test('accelerates to its top speed, brakes into reverse', async (t) => {
  for (const [a, top] of [['sedan', 28], ['scooter', 17], ['bus', 18], ['kickboard', 8.5]] as const) {
    const r = await rig(testWorld({ size: 1000 })), id = r.vehicle(a, { x: 0, y: 0, z: 950 }), v = r.physics.vehicle(id)!;
    r.step(20); v.setInput({ ...COAST, throttle: 1 }); let first = 0, n = 0, t50 = 0, shifts = 0, rpm = 0;
    r.step(1800, () => { n++; if (!first && v.speed > 0.01) first = n; if (!t50 && v.speed > 50 / 3.6) t50 = n; if (v.rpm < rpm - 0.03) shifts++; rpm = v.rpm; });
    t.diagnostic(`${a}: first motion at tick ${first}, 0-50 km/h ${t50 ? (t50 / 60).toFixed(2) + ' s' : '-'}, ${v.speed.toFixed(2)} m/s after 30 s`);
    assert.ok(v.wheels.every((w) => w.spin > 100), 'wheels roll forwards');
    assert.ok(first <= 3); assert.ok(v.speed > top * 0.95 && v.speed < top * 1.02, `${a} reached ${v.speed}`);
    v.setInput({ ...COAST, brake: 1 }); r.step(900); assert.ok(v.speed < -0.8, `${a} reverses at ${v.speed}`);
    r.dispose();
  }
});

test('steers right for positive input, less at speed, and keeps all wheels down', async (t) => {
  const yaw: Record<string, number> = {};
  for (const speed of [6, 24]) for (const a of ALL) {
    const r = await rig(testWorld({ size: 1000 })), id = r.vehicle(a, { x: 0, y: 0, z: 900 }), v = r.physics.vehicle(id)!, e = r.entities.get(id)!;
    v.setInput({ ...COAST, throttle: 1 }); let n = 0; while (v.speed < speed && n++ < 1800) r.step();
    let down = 9, roll = 0; const from = e.yaw;
    r.step(120, () => { v.setInput({ ...COAST, throttle: v.speed < speed ? 0.6 : 0, steer: 1 }); down = Math.min(down, v.wheels.filter((w) => w.contact).length); roll = Math.max(roll, Math.abs(e.roll)); });
    if (a === 'sedan') yaw[speed] = Math.max(...v.wheels.map((w) => Math.abs(w.steer)));
    assert.ok(e.position.x > 0.5, `${a} at ${speed} went to x ${e.position.x}`); assert.ok(down >= (v.wheels.length === 2 ? 1 : 3), `${a} at ${speed}: ${down} wheels`);
    if (v.wheels.length === 4) assert.ok(roll < 0.12, `${a} rolled ${roll}`); else assert.ok(roll < 0.58);
    assert.notEqual(from, e.yaw);
    r.dispose();
  }
  t.diagnostic(`sedan steering angle: ${(yaw[6] * 57.3).toFixed(1)} degrees at 6 m/s, ${(yaw[24] * 57.3).toFixed(1)} at 24 m/s`);
  assert.ok(yaw[24] < yaw[6] * 0.5);
});

test('the handbrake swings the tail out and the slide can be caught', async (t) => {
  const slideOf = async (hand: boolean): Promise<{ peak: number; end: number; speed: number }> => {
    const r = await rig(testWorld({ size: 400 })), id = r.vehicle('sedan', { x: 0, y: 0, z: 380 }), v = r.physics.vehicle(id)!, e = r.entities.get(id)!;
    v.setInput({ ...COAST, throttle: 1 }); while (v.speed < 15) r.step();
    const slide = (): number => { const d = Math.atan2(-e.velocity.x, -e.velocity.z) - e.yaw; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 57.3; };
    let peak = 0;
    v.setInput({ ...COAST, throttle: 0.6, steer: 1, handbrake: hand }); r.step(40, () => { peak = Math.max(peak, slide()); });
    v.setInput({ ...COAST, throttle: 0.6, steer: -0.3 }); r.step(90, () => { peak = Math.max(peak, slide()); });
    const out = { peak, end: slide(), speed: v.speed }; r.dispose(); return out;
  };
  const with_ = await slideOf(true), without = await slideOf(false);
  t.diagnostic(`handbrake: slide ${with_.peak.toFixed(1)} degrees, ${with_.end.toFixed(1)} after 1.5 s; without: ${without.peak.toFixed(1)}`);
  assert.ok(with_.peak > 18 && with_.peak < 80); assert.ok(with_.end < 8); assert.ok(without.peak < 10);
});

test('does not tunnel into a wall at 28 m/s, thick or thin, and reports the crash', async (t) => {
  for (const [name, half] of [['building', 0], ['0.1 m wall', 0.05]] as const) for (const angle of [0, 0.5]) {
    const r = await rig(testWorld({ size: 400, buildings: half ? [] : [{ x: 0, z: -30, w: 120, d: 20, h: 10 }] }));
    if (half) r.physics.addStatic('wall', { shape: 'box', half: { x: 60, y: 5, z: half } }, { x: 0, y: 5, z: -20 + half }, 0, 'stone');
    const id = r.vehicle('sedan', { x: 0, y: 0, z: 10 }, angle), v = r.physics.vehicle(id)!, e = r.entities.get(id)!;
    r.entities.get(r.entities.playerId)!.vehicle = id; r.entities.get(r.entities.playerId)!.authority = 'script';
    r.step(5); r.physics.impulse(id, { x: -Math.sin(angle) * 28 * 1500, y: 0, z: -Math.cos(angle) * 28 * 1500 });
    v.setInput({ ...COAST, throttle: 1 }); let nose = 99;
    r.step(180, () => { nose = Math.min(nose, e.position.z - Math.abs(Math.cos(e.yaw)) * 2.45 - Math.abs(Math.sin(e.yaw)) * 0.93); });
    const hits = r.events.collisions();
    t.diagnostic(`${name} at ${(angle * 57.3).toFixed(0)} degrees: deepest corner ${(-20 - nose).toFixed(3)} m inside, impulse ${hits[0]?.impulse.toFixed(0)} kg m/s of ${(28 * 1500 * Math.cos(angle)).toFixed(0)}, ${hits.length} reports`);
    assert.ok(e.position.z > -20, `centre at ${e.position.z}`); assert.ok(nose > -20.35, `nose at ${nose}`);
    assert.ok(hits.length >= 1 && hits.length <= 4); assert.equal(hits[0].other, null); assert.ok(hits[0].impulse > 8000);
    r.dispose();
  }
});

test('rights itself after a roll-over', async (t) => {
  for (const a of ALL) for (const roll of [Math.PI / 2, Math.PI]) {
    const r = await rig(), id = r.vehicle(a, { x: 0, y: 0, z: 0 }), e = r.entities.get(id)!, body = r.physics.world.bodies.getAll().find((b) => b.isDynamic())!;
    body.setTranslation({ x: 0, y: 3.5, z: 0 }, true); body.setRotation({ x: 0, y: 0, z: Math.sin(roll / 2), w: Math.cos(roll / 2) }, true);
    let n = 0, steady = 0; const two = r.physics.vehicle(id)!.wheels.length === 2;
    // A fallen two-wheeler stays down until somebody gets on and opens the throttle.
    while (steady < 60 && n < 1200) { if (two) r.physics.vehicle(id)!.setInput({ ...COAST, throttle: n > 200 && n < 330 ? 0.3 : 0 }); r.step(); n++; steady = Math.abs(e.roll) < 0.1 && Math.abs(e.pitch) < 0.1 && r.physics.vehicle(id)!.wheels.every((w) => w.contact) ? steady + 1 : 0; }
    if (a === 'sedan' || a === 'bus') t.diagnostic(`${a} from ${(roll * 57.3).toFixed(0)} degrees: upright after ${((n - 60) / 60).toFixed(1)} s`);
    assert.ok(n < 1200, `${a} stayed down from ${roll}`);
    r.dispose();
  }
});

test('hits people without stopping dead and throws the player aside', async (t) => {
  const r = await rig(), id = r.vehicle('sedan', { x: 0, y: 0, z: 30 }), v = r.physics.vehicle(id)!, me = r.entities.playerId;
  const c = r.physics.createCharacter(me, { x: 0.3, y: 0.02, z: 0 }, 0);
  const ped = r.entities.spawn(EntityKind.Ped, { authority: 'sim', archetype: 'studentA', position: { x: -0.3, y: 0, z: -25 } });
  r.physics.addProxy(ped, { shape: 'capsule', halfHeight: 0.6, radius: 0.27 });
  r.step(30); r.physics.impulse(id, { x: 0, y: 0, z: -12 * 1500 }); c.setInput(STILL);
  let fastest = 0, inside = 0; const e = r.entities.get(id)!, p = r.entities.get(me)!;
  r.step(480, () => { v.setInput({ ...COAST, throttle: v.speed < 12 ? 0.5 : 0 }); fastest = Math.max(fastest, Math.hypot(c.velocity.x, c.velocity.z)); if (Math.abs(p.position.x - e.position.x) < 0.7 && Math.abs(p.position.z - e.position.z) < 2 && p.position.y < 1) inside++; });
  const hits = r.events.collisions();
  t.diagnostic(`player thrown at ${fastest.toFixed(1)} m/s, ${hits.length} reports, car still at ${v.speed.toFixed(1)} m/s, ${inside} ticks inside the car`);
  assert.ok(fastest > 8); assert.ok(hits.some((h) => h.other === me)); assert.ok(hits.some((h) => h.other === ped)); assert.ok(v.speed > 8); assert.ok(inside === 0);
  r.dispose();
});

test('a simulated car has real mass in a crash and hands its motion over', async (t) => {
  const r = await rig(), id = r.vehicle('sedan', { x: 0, y: 0, z: 30 }), other = r.entities.spawn(EntityKind.Vehicle, { authority: 'sim', archetype: 'sedan', position: { x: 0, y: 0, z: 0 } });
  r.physics.addProxy(other, { shape: 'box', half: { x: 0.93, y: 0.73, z: 2.45 } });
  r.physics.vehicle(id)!.setInput(COAST); r.step(30); r.physics.impulse(id, { x: 0, y: 0, z: -15 * 1500 });
  let hit = null as null | { impulse: number }; for (let i = 0; i < 200 && !hit; i++) { r.step(); hit = r.events.collisions().find((h) => h.other === other) ?? null; }
  assert.ok(hit, 'the crash is reported');
  const mine = r.physics.vehicle(id)!.speed;
  // What src/app does on the next 'resolve'.
  r.step(); const s = r.entities.get(other)!; r.entities.setAuthority(other, 'physics'); r.physics.createVehicle(other, 'sedan', s.position, s.yaw); r.step();
  const theirs = r.physics.vehicle(other)!.speed;
  t.diagnostic(`15 m/s into a standing car: ${mine.toFixed(1)} m/s left, the other leaves at ${theirs.toFixed(1)} m/s, impulse ${hit.impulse.toFixed(0)}`);
  assert.ok(mine > 4 && mine < 11); assert.ok(theirs > 4 && theirs < 11);
  r.dispose();
});
