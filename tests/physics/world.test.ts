import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import { COAST, rig, seeded, STILL, testWorld } from './fixture.ts';

const hills = (x: number, z: number): number => 6 * Math.sin(x / 23) + 5 * Math.cos(z / 17) + x * 0.02;

test('ray casts agree with terrainHeight, across chunk borders and next to openings', async (t) => {
  const hole = { id: 'pit', ring: [[10, 10], [30, 10], [30, 26], [10, 26]] as const };
  const world = testWorld({ size: 300, height: hills, holes: [hole] }), r = await rig(world), next = seeded(7);
  let worst = 0, open = 0;
  for (let i = 0; i < 4000; i++) {
    const x = -290 + next() * 580, z = i % 4 === 0 ? -300 + 128 * Math.ceil(next() * 4) + (next() - 0.5) * 0.02 : -290 + next() * 580;
    const hit = r.physics.raycast({ x, y: 100, z }, { x: 0, y: -1, z: 0 }, 300);
    // Whole 4 m cells are left out: the ring covers x 8..32 and z 8..28 on this grid.
    if (x > 8 && x < 32 && z > 8 && z < 28) { assert.equal(hit, null, `opening at ${x}, ${z}`); open++; continue; }
    assert.ok(hit, `no ground at ${x}, ${z}`); worst = Math.max(worst, Math.abs(hit.point.y - world.terrainHeight(x, z)));
  }
  t.diagnostic(`worst difference ${(worst * 1000).toFixed(3)} mm, ${open} rays through the opening, ${r.physics.stats.terrainHeightfields} height fields, ${r.physics.stats.terrainMeshes} meshes`);
  assert.ok(worst < 0.001); assert.ok(open > 5); assert.equal(r.physics.stats.terrainMeshes, 1);
  r.dispose();
});

test('wheels and rays do not slip through the lines of the terrain grid', async () => {
  const r = await rig(), id = r.vehicle('kickboard', { x: 0, y: 0, z: 150 }), v = r.physics.vehicle(id)!, e = r.entities.get(id)!; let off = 0, low = 0;
  r.step(1500, (i) => { v.setInput({ ...COAST, throttle: 1 }); if (i > 60 && v.wheels.some((w) => !w.contact)) off++; low = Math.min(low, e.position.y); });
  assert.ok(e.position.z < 0); assert.equal(off, 0); assert.ok(low > -0.05);
  for (let k = -400; k <= 400; k++) { const hit = r.physics.raycast({ x: 0, y: 5, z: k * 0.37 }, { x: 0, y: -1, z: 0 }, 10); assert.ok(hit && Math.abs(hit.point.y) < 1e-3, `missed at z ${k * 0.37}`); }
  r.dispose();
});

test('statics appear at once, answer with their surface and go away with their owner', async () => {
  const r = await rig(), down = { x: 0, y: -1, z: 0 };
  r.physics.addStatic('rink', { shape: 'box', half: { x: 5, y: 0.1, z: 5 } }, { x: 0, y: 1, z: 0 }, 0.3, 'ice');
  const hit = r.physics.raycast({ x: 0, y: 5, z: 0 }, down, 10)!;
  assert.equal(hit.surface, 'ice'); assert.ok(Math.abs(hit.point.y - 1.1) < 1e-4); assert.equal(hit.entity, null);
  assert.ok(Math.abs(r.physics.sphereCast({ x: 0, y: 5, z: 0 }, down, 0.25, 10) - 3.65) < 0.01);
  assert.equal(r.physics.sphereCast({ x: 0, y: 5, z: 0 }, down, 0.25, 2), 2);
  r.physics.removeOwner('rink');
  assert.ok(Math.abs(r.physics.raycast({ x: 0, y: 5, z: 0 }, down, 10)!.point.y) < 1e-4);
  assert.throws(() => r.physics.addStatic('city', { shape: 'box', half: { x: 1, y: 1, z: 1 } }, { x: 0, y: 0, z: 0 }, 0, 'stone'), /reserved/);
  r.dispose();
});

test('queries name the entity and can ignore it', async () => {
  const r = await rig(), id = r.vehicle('sedan', { x: 0, y: 0, z: 0 }), o = { x: 0, y: 0.6, z: 20 }, d = { x: 0, y: 0, z: -1 };
  r.step(10);
  const hit = r.physics.raycast(o, d, 50)!; assert.equal(hit.entity, id); assert.ok(Math.abs(hit.distance - 17.55) < 0.02);
  assert.equal(r.physics.raycast(o, d, 50, id), null);
  assert.ok(r.physics.sphereCast(o, d, 0.25, 50) < 17.4); assert.equal(r.physics.sphereCast(o, d, 0.25, 50, id), 50);
  r.dispose();
});

test('bad calls fail loudly', async () => {
  const r = await rig(), id = r.vehicle('sedan', { x: 0, y: 0, z: 0 });
  assert.throws(() => r.physics.createVehicle(id, 'sedan', { x: 0, y: 0, z: 0 }, 0), /already/);
  assert.throws(() => r.vehicle('tiger', { x: 0, y: 0, z: 0 }), /not a drivable/);
  assert.throws(() => r.physics.createCharacter(12345 as never, { x: 0, y: 0, z: 0 }, 0), /does not exist/);
  assert.throws(() => r.physics.raycast({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1), /direction/);
  assert.throws(() => r.physics.vehicle(id)!.setInput({ ...COAST, steer: NaN }), /not a number/);
  assert.throws(() => r.module.tick!.physics!({ tick: 0, dt: 1 / 30, timeS: 0 }), /fixed step/);
  r.dispose();
});

test('proxies follow the simulation exactly and survive being despawned', async (t) => {
  const r = await rig(), id = r.entities.spawn(EntityKind.Vehicle, { authority: 'sim', archetype: 'taxi', position: { x: 0, y: 0, z: 0 } });
  r.physics.addProxy(id, { shape: 'box', half: { x: 0.93, y: 0.8, z: 2.45 } });
  r.vehicle('sedan', { x: 6, y: 0, z: 0 });
  let worst = 0; const s = r.entities.get(id)!;
  r.step(400, (i) => { s.position.z = -i * 0.15; s.yaw = Math.sin(i / 60) * 0.4; }); 
  for (let i = 400; i < 500; i++) { s.position.z = -i * 0.15; r.step(); const hit = r.physics.raycast({ x: 0, y: 5, z: s.position.z }, { x: 0, y: -1, z: 0 }, 10)!; assert.equal(hit.entity, id); worst = Math.max(worst, Math.abs(hit.point.y - 1.6)); }
  t.diagnostic(`roof off by ${(worst * 1000).toFixed(2)} mm`); assert.ok(worst < 0.005);
  r.entities.despawn(id); r.step();
  assert.equal(r.physics.raycast({ x: 0, y: 5, z: s.position.z }, { x: 0, y: -1, z: 0 }, 10)!.entity, null);
  r.dispose();
});

test('the same seed gives the same hash, also after reset', async (t) => {
  const run = async (seed: number, warm: boolean): Promise<string> => {
    const r = await rig(testWorld({ size: 200, height: hills, buildings: [{ x: 20, z: 20, w: 20, d: 20, h: 8 }, { x: -40, z: 0, w: 12, d: 50, h: 8 }] }));
    const play = (n: number): void => {
      const next = seeded(seed), me = r.entities.playerId, c = r.physics.createCharacter(me, { x: 0, y: hills(0, 0) + 0.1, z: 0 }, 0), cars = ['sedan', 'bus', 'scooter', 'van'].map((a, i) => r.vehicle(a, { x: -20 + i * 8, y: hills(-20 + i * 8, -20), z: -20 }));
      const box = r.entities.spawn(EntityKind.Prop, { archetype: 'box' }); r.physics.addDynamic(box, { shape: 'box', half: { x: 0.3, y: 0.3, z: 0.3 } }, { x: 0, y: 9, z: -4 }, 10, 'stone');
      const mounts = (['tiger', 'officeChair'] as const).map((a, i) => { const id = r.entities.spawn(i ? EntityKind.Prop : EntityKind.Animal, { archetype: a }); return r.physics.createCharacter(id, { x: 60 + i * 6, y: hills(60 + i * 6, 60) + 0.3, z: 60 }, 0); });
      r.step(n, (i) => { if (i % 20) return; for (const m of mounts) m.setInput({ moveX: next() * 2 - 1, moveZ: next() * 2 - 1, sprint: next() > 0.4, jump: next() > 0.6, crouch: false }); c.setInput({ moveX: next() * 2 - 1, moveZ: next() * 2 - 1, sprint: next() > 0.5, jump: next() > 0.7, crouch: false }); for (const id of cars) r.physics.vehicle(id)!.setInput({ throttle: next(), brake: next() > 0.8 ? 1 : 0, steer: next() * 2 - 1, handbrake: next() > 0.8, hop: next() > 0.8 }); });
    };
    if (warm) { play(200); r.module.reset!(1); for (const id of [...r.entities.states.keys()]) if (id !== r.entities.playerId) r.entities.states.delete(id); (r.entities as unknown as { next: number }).next = 4097; }
    play(1200);
    const h = r.physics.hash(); r.dispose(); return h;
  };
  const [a, b, c, d] = [await run(3, false), await run(3, false), await run(3, true), await run(4, false)];
  t.diagnostic(`${a} ${b}, after reset ${c}, other seed ${d}`);
  assert.equal(a, b); assert.equal(a, c); assert.notEqual(a, d);
});

test('a kerb made of triangles is climbed on foot and by car without a jolt', async (t) => {
  const r = await rig();
  // A raised sheet with a kerb face, as the city lane draws it.
  const v = new Float32Array([-20, 0, -10, 20, 0, -10, 20, 0.13, -10, -20, 0.13, -10, -20, 0.13, -60, 20, 0.13, -60]);
  r.physics.addStatic('sidewalk', { shape: 'trimesh', vertices: v, indices: new Uint32Array([0, 1, 2, 0, 2, 3, 3, 2, 5, 3, 5, 4]) }, { x: 0, y: 0, z: 0 }, 0, 'sidewalk');
  const me = r.entities.playerId, c = r.physics.createCharacter(me, { x: 0, y: 0.02, z: -5 }, 0), e = r.entities.get(me)!;
  r.step(10); c.setInput({ ...STILL, moveZ: -1 }); let slow = 9, last = e.position.y, snap = 0; r.step(20);
  r.step(100, () => { slow = Math.min(slow, Math.hypot(c.velocity.x, c.velocity.z)); snap = Math.max(snap, Math.abs(e.position.y - last)); last = e.position.y; });
  assert.ok(Math.abs(e.position.y - 0.13) < 0.01); assert.equal(c.surface, 'sidewalk'); assert.ok(slow > 4);
  const id = r.vehicle('sedan', { x: 10, y: 0, z: 30 }), car = r.physics.vehicle(id)!, k = r.entities.get(id)!; let up = 0, before = 0;
  while (k.position.z > -30) { car.setInput({ ...COAST, throttle: car.speed < 8 ? 0.6 : 0 }); r.step(); up = Math.max(up, Math.abs(k.velocity.y - before)); before = k.velocity.y; }
  t.diagnostic(`on foot: at least ${slow.toFixed(2)} m/s, ${(snap * 100).toFixed(1)} cm per tick at most; car: vertical speed changes by ${up.toFixed(2)} m/s per tick at most, ${car.speed.toFixed(1)} m/s after the kerb`);
  assert.ok(snap < 0.05); assert.ok(car.speed > 6.5); assert.ok(up < 0.6); assert.ok(Math.abs(k.position.y - 0.13) < 0.03);
  r.dispose();
});
