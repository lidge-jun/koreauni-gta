import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { cityWorld, straights } from './city.ts';
import type { Stretch } from './city.ts';
import type { Rig } from './fixture.ts';
import { COAST, rig, seeded, STILL } from './fixture.ts';
import { holeTouchesCell } from '../../src/physics/static.ts';

const world = cityWorld();
const inside = (x: number, y: number, z: number): string | null => { const b = world.buildingAt(x, z); return b && b.owner === 'city' && y < b.roofY - 0.6 && y > b.baseY - 1 ? b.id : null; };
const freeSpot = (next: () => number): { x: number; y: number; z: number } => {
  const b = world.bounds;
  for (;;) { const x = b.minX + 6 + next() * (b.maxX - b.minX - 12), z = b.minZ + 6 + next() * (b.maxZ - b.minZ - 12); if (world.buildingsIn(x, z, 1, []) === 0) return { x, y: world.terrainHeight(x, z) + 0.05, z }; }
};

test('the collision world matches the map', async (t) => {
  const start = performance.now(), r = await rig(world), built = performance.now() - start, next = seeded(11);
  let worst = 0, roofs = 0, roofWorst = 0;
  for (let i = 0; i < 2000; i++) {
    const x = world.bounds.minX + 3 + next() * (world.bounds.maxX - world.bounds.minX - 6), z = world.bounds.minZ + 3 + next() * (world.bounds.maxZ - world.bounds.minZ - 6);
    // Cells that a hole reaches into have no terrain. The place that owns the hole brings its own floor.
    const t0 = world.terrain, ix = Math.floor((x - t0.x0) / t0.step), iz = Math.floor((z - t0.z0) / t0.step);
    if (world.holes.some((h) => holeTouchesCell(t0, ix, iz, h))) continue;
    const hit = r.physics.raycast({ x, y: 400, z }, { x: 0, y: -1, z: 0 }, 600);
    assert.ok(hit, `no ground at ${x}, ${z}`);
    const b = world.buildingAt(x, z);
    if (b && b.owner === 'city') { roofs++; roofWorst = Math.max(roofWorst, b.roofY - hit.point.y); } else worst = Math.max(worst, Math.abs(hit.point.y - world.ground(x, z)!.y));
  }
  t.diagnostic(`built in ${built.toFixed(0)} ms: ${JSON.stringify(r.physics.stats)}`);
  t.diagnostic(`ground off by ${(worst * 1000).toFixed(2)} mm at most, ${roofs} samples on roofs, lowest ${roofWorst.toFixed(3)} m below its own roof`);
  assert.ok(worst < 0.02); assert.ok(roofWorst < 0.02);
  r.dispose();
});

test('10 minutes of random walking: never through the ground or a wall', async (t) => {
  const r = await rig(world), next = seeded(21), me = r.entities.playerId, e = r.entities.get(me)!, c = r.physics.createCharacter(me, { x: 0, y: world.terrainHeight(0, 0) + 0.05, z: 0 }, 0);
  let lowest = 0, walls = 0, metres = 0, blocked = 0, input = STILL; const stuck: string[] = [];
  r.step(1); let from = { ...e.position };
  r.step(36000, (i) => {
    if (i % 1800 === 1799) { c.teleport(freeSpot(next), 0); from = { ...e.position }; }
    if (i % 90 === 0) { const a = next() * 2 * Math.PI; input = { moveX: Math.sin(a), moveZ: Math.cos(a), sprint: next() > 0.4, jump: false, crouch: false }; }
    c.setInput({ ...input, jump: i % 90 === 40 && next() > 0.5 });
    const p = e.position;
    metres += Math.hypot(c.velocity.x, c.velocity.z) / 60;
    lowest = Math.min(lowest, p.y - world.terrainHeight(p.x, p.z));
    const b = inside(p.x, p.y, p.z); if (b) walls++;
    if (i % 1800 === 1700 && Math.hypot(p.x - from.x, p.z - from.z) < 1) { blocked++; stuck.push(`(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`); }
  });
  t.diagnostic(`${metres.toFixed(0)} m walked, lowest ${(lowest * 100).toFixed(1)} cm against the terrain, ${walls} ticks inside a building, ${r.physics.stats.rescued} rescues, ${blocked} of 20 stretches went nowhere ${stuck.join(' ')}`);
  assert.ok(lowest > -0.12); assert.equal(walls, 0); assert.equal(r.physics.stats.rescued, 0);
  r.dispose();
});

test('10 minutes of random driving: never through the ground or a wall', async (t) => {
  const r = await rig(world), next = seeded(31), roads = straights(world, 25), pick = () => roads[Math.floor(next() * roads.length)], first = pick();
  const id = r.vehicle('sedan', first.a, first.yaw), v = r.physics.vehicle(id)!, e = r.entities.get(id)!, p = r.entities.get(r.entities.playerId)!;
  p.vehicle = id; p.authority = 'script';
  let lowest = 0, walls = 0, metres = 0, fastest = 0, steer = 0, throttle = 1, brake = 0, hand = false, flips = 0; const where: string[] = [];
  r.step(36000, (i) => {
    if (i % 1200 === 1199) { const s = pick(); v.teleport(s.a, s.yaw); }
    if (i % 45 === 0) { steer = next() > 0.5 ? 0 : (next() * 2 - 1); throttle = next() > 0.15 ? 1 : 0; brake = next() > 0.9 ? 1 : 0; hand = next() > 0.95; if (Math.abs(v.speed) < 0.5 && next() > 0.5) { throttle = 0; brake = 1; } }
    v.setInput({ throttle, brake, steer, handbrake: hand });
    metres += Math.abs(v.speed) / 60; fastest = Math.max(fastest, v.speed);
    const q = e.position; lowest = Math.min(lowest, q.y - world.terrainHeight(q.x, q.z));
    const b = inside(q.x, q.y + 0.5, q.z); if (b) { walls++; if (where.length < 5) where.push(`${b} (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}) tick ${i}`); }
    if (Math.abs(e.roll) > 1.2 && i % 60 === 0) flips++;
  });
  t.diagnostic(`${metres.toFixed(0)} m driven, up to ${fastest.toFixed(1)} m/s, lowest ${(lowest * 100).toFixed(1)} cm against the terrain, ${walls} ticks inside a building ${where.join('; ')}, ${r.physics.stats.rescued} rescues, ${flips} s on its side, ${r.events.collisions().length} crash reports`);
  assert.equal(walls, 0); assert.equal(r.physics.stats.rescued, 0); assert.ok(lowest > -0.6);
  r.dispose();
});

test('at 40 km/h on the typical real road the body moves less than 2 cm RMS', async (t) => {
  const rms = (a: number[]): number => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  /** What is left after taking out the road itself: a moving average over one second. */
  const detail = (a: number[]): number[] => a.slice(30, a.length - 30).map((x, i) => x - a.slice(i, i + 61).reduce((s, y) => s + y, 0) / 61);
  const r = await rig(world), all: { name: string; heave: number; pitch: number; ground: number }[] = [];
  for (const s of straights(world, 70).slice(0, 40)) {
    const id = r.vehicle('sedan', s.a, s.yaw), v = r.physics.vehicle(id)!, e = r.entities.get(id)!, y: number[] = [], nose: number[] = [], g: number[] = [];
    r.physics.impulse(id, { x: -Math.sin(s.yaw) * 11.1 * 1500, y: 0, z: -Math.cos(s.yaw) * 11.1 * 1500 });
    for (let i = 0; i < 1500; i++) {
      const dx = e.position.x - s.a.x, dz = e.position.z - s.a.z, along = -dx * Math.sin(s.yaw) - dz * Math.cos(s.yaw), off = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw);
      if (along > s.length - 6) break;
      const err = Math.atan2(Math.sin(e.yaw - s.yaw), Math.cos(e.yaw - s.yaw));
      v.setInput({ ...COAST, throttle: Math.min(1, Math.max(0, (11.11 - v.speed) * 1.5 + 0.1)), steer: Math.max(-1, Math.min(1, err * 2 - off * 0.25)) });
      r.step();
      if (i > 30) { y.push(e.position.y); nose.push(Math.sin(e.pitch) * 1.4); g.push(world.terrainHeight(e.position.x, e.position.z)); }
    }
    if (y.length > 150) all.push({ name: `${s.name} (${s.a.x.toFixed(0)}, ${s.a.z.toFixed(0)}) to (${s.b.x.toFixed(0)}, ${s.b.z.toFixed(0)})`, heave: rms(detail(y)), pitch: rms(detail(nose)), ground: rms(detail(g)) });
    r.physics.remove(id); r.entities.despawn(id);
  }
  all.sort((a, b) => b.heave - a.heave);
  const cm = (x: number): string => (x * 100).toFixed(2), mid = (k: 'heave' | 'pitch' | 'ground'): number => all.map((x) => x[k]).sort((x, y) => x - y)[all.length >> 1];
  const over = all.filter((x) => x.heave >= 0.02 || x.pitch >= 0.02), smooth = all.filter((x) => x.ground < 0.02);
  t.diagnostic(`${all.length} roads together: heave ${cm(rms(all.map((x) => x.heave)))} cm, pitch at the axle ${cm(rms(all.map((x) => x.pitch)))} cm, bare terrain ${cm(rms(all.map((x) => x.ground)))} cm RMS`);
  t.diagnostic(`median road: heave ${cm(mid('heave'))}, pitch ${cm(mid('pitch'))}, terrain ${cm(mid('ground'))} cm; ${all.length - over.length} of ${all.length} roads stay below 2 cm`);
  for (const x of over) t.diagnostic(`over 2 cm: ${x.name} heave ${cm(x.heave)}, pitch ${cm(x.pitch)}, terrain ${cm(x.ground)} cm`);
  assert.ok(all.length >= 10); assert.ok(mid('heave') < 0.02 && mid('pitch') < 0.02);
  // A road whose own surface is that smooth must never shake the car more than that.
  assert.ok(smooth.every((x) => x.heave < 0.022 && x.pitch < 0.02), 'a smooth road shakes the car');
  r.dispose();
});

test('step time with 12 vehicles, 200 proxies and the whole city', async (t) => {
  const r: Rig = await rig(world), next = seeded(5), roads = straights(world, 40), me = r.entities.playerId, c = r.physics.createCharacter(me, freeSpot(next), 0), cars: EntityId[] = [];
  for (let i = 0; i < 12; i++) { const s = roads[i * 3]; cars.push(r.vehicle((['sedan', 'taxi', 'suv', 'van', 'bus', 'scooter'] as const)[i % 6], s.a, s.yaw)); }
  const agents: { id: EntityId; s: Stretch; speed: number; at: number }[] = [];
  for (let i = 0; i < 200; i++) {
    const car = i < 60, s = roads[Math.floor(next() * roads.length)], id = makeEntityId(car ? EntityKind.Vehicle : EntityKind.Ped, 1, i + 1);
    r.entities.adopt(id, { authority: 'sim', archetype: car ? 'sedan' : 'studentA', position: { ...s.a }, yaw: s.yaw });
    r.physics.addProxy(id, car ? { shape: 'box', half: { x: 0.93, y: 0.73, z: 2.45 } } : { shape: 'capsule', halfHeight: 0.6, radius: 0.27 }); agents.push({ id, s, speed: car ? 9 : 1.4, at: next() * s.length });
  }
  const times: number[] = [];
  r.step(3000, (i) => {
    for (const a of agents) { a.at = (a.at + a.speed / 60) % a.s.length; const e = r.entities.get(a.id)!, k = a.at / a.s.length; e.position.x = a.s.a.x + (a.s.b.x - a.s.a.x) * k; e.position.z = a.s.a.z + (a.s.b.z - a.s.a.z) * k; e.position.y = world.terrainHeight(e.position.x, e.position.z); }
    if (i % 60 === 0) { c.setInput({ ...STILL, moveX: next() * 2 - 1, moveZ: next() * 2 - 1, sprint: true }); for (const id of cars) r.physics.vehicle(id)!.setInput({ throttle: next(), brake: 0, steer: (next() - 0.5) * 0.5, handbrake: false }); }
  });
  for (let i = 0; i < 3000; i++) { const s = performance.now(); r.step(); times.push(performance.now() - s); }
  times.sort((a, b) => a - b);
  t.diagnostic(`p50 ${times[1500].toFixed(3)} ms, p99 ${times[2970].toFixed(3)} ms, max ${times[2999].toFixed(3)} ms, ${JSON.stringify(r.physics.stats)}`);
  assert.ok(times[1500] < 4);
  r.dispose();
});

test('the start at the main gate lets the player walk 10 m in four directions', async (t) => {
  const r = await rig(world), me = r.entities.playerId, e = r.entities.get(me)!, c = r.physics.createCharacter(me, { x: 0, y: world.terrainHeight(0, 0) + 0.05, z: 0 }, 0), out: string[] = [];
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    c.teleport({ x: 0, y: world.terrainHeight(0, 0) + 0.05, z: 0 }, 0); c.setInput({ ...STILL, moveX: x, moveZ: z }); r.step(180);
    out.push(Math.hypot(e.position.x, e.position.z).toFixed(1));
  }
  t.diagnostic(`east, west, south, north: ${out.join(', ')} m in 3 s`);
  assert.ok(out.every((d) => Number(d) > 10));
  r.dispose();
});

test('two runs with one seed on the real map give the same hash', async (t) => {
  const run = async (seed: number): Promise<string> => {
    const r = await rig(world), next = seeded(seed), roads = straights(world, 40), c = r.physics.createCharacter(r.entities.playerId, freeSpot(next), 0);
    const cars = (['sedan', 'bus', 'scooter', 'suv'] as const).map((a) => { const s = roads[Math.floor(next() * roads.length)]; return r.vehicle(a, s.a, s.yaw); });
    r.step(1800, (i) => { if (i % 30) return; c.setInput({ moveX: next() * 2 - 1, moveZ: next() * 2 - 1, sprint: true, jump: next() > 0.7, crouch: false }); for (const id of cars) r.physics.vehicle(id)!.setInput({ throttle: next(), brake: 0, steer: next() * 2 - 1, handbrake: next() > 0.9 }); });
    const h = r.physics.hash(); r.dispose(); return h;
  };
  const [a, b, c] = [await run(8), await run(8), await run(9)];
  t.diagnostic(`${a} ${b}, other seed ${c}`); assert.equal(a, b); assert.notEqual(a, c);
});
