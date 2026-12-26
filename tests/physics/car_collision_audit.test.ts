/** Production collision audit. Every scenario advances the real Rapier world used by the game. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import { Group } from '../../src/physics/static.ts';
import { bookOf, Lens, Stage, VehicleDamage, Zone } from '../../src/physics/vehicle_damage.ts';
import { impactTier, sparksOf } from '../../src/actors/vehicle_damage_fx.ts';
import { crashMix, crashTier } from '../../src/audio/engines.ts';
import { COAST, rig, testWorld } from './fixture.ts';
import type { Rig } from './fixture.ts';

const bodyOf = (r: Rig, id: EntityId) => r.physics.world.bodies.getAll().find((b) => {
  const data = b.userData;
  return data !== null && typeof data === 'object' && 'id' in data && data.id === id;
});
const addProxy = (r: Rig, archetype: keyof typeof ARCHETYPES, z: number, speed = 0): EntityId => {
  const id = r.entities.spawn(EntityKind.Vehicle, { authority: 'sim', archetype, position: { x: 0, y: 0, z }, velocity: { x: 0, y: 0, z: speed } });
  const [length, width, height] = ARCHETYPES[archetype].size;
  r.physics.addProxy(id, { shape: 'box', half: { x: width / 2, y: height / 2, z: length / 2 } });
  return id;
};
const runCarPair = async (a: { archetype: string; p: { x: number; y: number; z: number }; yaw?: number; v: { x: number; y: number; z: number } }, b: { archetype: string; p: { x: number; y: number; z: number }; yaw?: number; v: { x: number; y: number; z: number } }): Promise<Rig> => {
  const r = await rig(testWorld({ size: 500 }));
  const ids = [r.vehicle(a.archetype, a.p, a.yaw ?? 0), r.vehicle(b.archetype, b.p, b.yaw ?? 0)];
  r.step(30); r.physics.vehicle(ids[0]!)!.setInput(COAST); r.physics.vehicle(ids[1]!)!.setInput(COAST);
  r.physics.vehicle(ids[0]!)!.body.setLinvel(a.v, true); r.physics.vehicle(ids[1]!)!.body.setLinvel(b.v, true);
  for (let i = 0; i < 180 && r.events.collisions().length === 0; i++) r.step();
  assert.equal(r.events.collisions().length, 2, 'both sides report the pair collision');
  return r;
};

test('VehicleProxy collides with world and VehicleProxy, and release settles without a snap-back pop', async () => {
  const r = await rig(testWorld({ size: 500 }));
  try {
    const player = r.vehicle('sedan', { x: 0, y: 0, z: 10 });
    r.entities.get(r.entities.playerId)!.vehicle = player; r.entities.get(r.entities.playerId)!.authority = 'script';
    const proxy = addProxy(r, 'sedan', 0); r.physics.vehicle(player)!.setInput(COAST); r.step(4);
    const body = bodyOf(r, proxy); assert.ok(body, 'proxy body is present');
    const groups = body!.collider(0).collisionGroups();
    assert.notEqual((groups >>> 16) & Group.VehicleProxy, 0, 'proxy is a VehicleProxy member');
    assert.notEqual(groups & Group.VehicleProxy, 0, 'proxy hits other VehicleProxy colliders');
    assert.notEqual(groups & Group.World, 0, 'proxy hits the world');
    r.physics.impulse(player, { x: 0, y: 0, z: -15 * 1500 });
    let reported = false, maxY = 0, maxSpeed = 0;
    for (let i = 0; i < 180; i++) {
      r.step(); reported ||= r.events.collisions().some((e) => e.other === proxy);
      const p = body!.translation(), v = body!.linvel(); maxY = Math.max(maxY, p.y); maxSpeed = Math.max(maxSpeed, Math.hypot(v.x, v.y, v.z));
    }
    assert.equal(reported, true, 'the player collision releases the proxy');
    assert.ok(maxY < 1.5, `proxy stayed near the road, peak centre y ${maxY}`);
    assert.ok(maxSpeed < 35, `proxy rejoined without an impulse spike, ${maxSpeed} m/s`);
    assert.ok((bookOf(r.physics).get(proxy)?.serial ?? 0) > 0, 'the proxy keeps the received damage');
  } finally { r.dispose(); }
});

test('three AI proxies form a physical pile-up and propagate damage once per contact', async () => {
  const r = await rig(testWorld({ size: 500 }));
  try {
    const player = r.vehicle('sedan', { x: 10, y: 0, z: 0 });
    r.entities.get(r.entities.playerId)!.vehicle = player; r.entities.get(r.entities.playerId)!.authority = 'script'; r.physics.vehicle(player)!.setInput(COAST);
    const ids = [addProxy(r, 'sedan', 15, -20), addProxy(r, 'sedan', 10), addProxy(r, 'sedan', 5.2)]; r.step(4);
    for (let i = 0; i < 180; i++) { r.entities.get(ids[0]!)!.position.z -= 20 / 60; r.step(); }
    const damages = ids.map((id) => bookOf(r.physics).get(id));
    assert.ok(damages.every((d) => d && d.serial > 0), damages.map((d) => d?.serial ?? 0).join(','));
    assert.ok(damages[0]!.serial <= 2 && damages[1]!.serial <= 4 && damages[2]!.serial <= 4, 'persistent contact does not duplicate damage every tick');
    const bodies = ids.map((id) => bodyOf(r, id)!); assert.ok(bodies.every((b) => b.isDynamic()), 'the connected near-field cluster is dynamic');
    for (let i = 0; i < bodies.length - 1; i++) assert.ok(Math.abs(bodies[i]!.translation().z - bodies[i + 1]!.translation().z) > 4.3, 'cars are separated after the solver step');
  } finally { r.dispose(); }
});

test('front, side and PIT collisions record both physical responses and opposite damage zones', async (t) => {
  const cases = [
    { name: 'front', a: { archetype: 'sedan', p: { x: 0, y: 0, z: 8 }, v: { x: 0, y: 0, z: -12 } }, b: { archetype: 'sedan', p: { x: 0, y: 0, z: -8 }, v: { x: 0, y: 0, z: 12 } }, zones: [Zone.Front, Zone.Rear] as const },
    { name: 'side', a: { archetype: 'sedan', p: { x: -8, y: 0, z: 0 }, yaw: -Math.PI / 2, v: { x: 12, y: 0, z: 0 } }, b: { archetype: 'sedan', p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } }, zones: [Zone.Front, Zone.Left] as const },
    { name: 'PIT', a: { archetype: 'sedan', p: { x: 0, y: 0, z: 4 }, v: { x: 4, y: 0, z: -12 } }, b: { archetype: 'sedan', p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } }, zones: [Zone.Front, Zone.Rear] as const },
  ] as const;
  for (const c of cases) {
    const r = await runCarPair(c.a, c.b); try {
      const a = r.physics.vehicle(r.events.collisions()[0]!.vehicle)!, b = r.physics.vehicle(r.events.collisions()[1]!.vehicle)!;
      t.diagnostic(`${c.name}: ${a.damage.worst.toFixed(2)} / ${b.damage.worst.toFixed(2)}`);
      assert.ok(a.damage.serial > 0 && b.damage.serial > 0); assert.ok(a.damage.zones[c.zones[0]]! > 0 && b.damage.zones[c.zones[1]]! > 0);
      assert.ok(Math.hypot(a.body.linvel().x, a.body.linvel().z) < 14 && Math.hypot(b.body.linvel().x, b.body.linvel().z) < 14, `${c.name} solver response is bounded`);
    } finally { r.dispose(); }
  }
});

test('sedan versus bus uses the mass ratio, and a wall scratch stays a scrape', async (t) => {
  const r = await runCarPair({ archetype: 'sedan', p: { x: 0, y: 0, z: 9 }, v: { x: 0, y: 0, z: -16 } }, { archetype: 'bus', p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } });
  try {
    const cars = [r.physics.vehicle(r.events.collisions()[0]!.vehicle)!, r.physics.vehicle(r.events.collisions()[1]!.vehicle)!];
    const sedan = cars.find((v) => v.spec.archetype === 'sedan')!, bus = cars.find((v) => v.spec.archetype === 'bus')!;
    t.diagnostic(`sedan ${sedan.damage.worst.toFixed(2)}, bus ${bus.damage.worst.toFixed(2)}`);
    assert.ok(sedan.damage.worst > bus.damage.worst * 4, 'the lighter vehicle receives the larger velocity change');
  } finally { r.dispose(); }

  const w = await rig(testWorld({ size: 500 }));
  try {
    w.physics.addStatic('wall', { shape: 'box', half: { x: 0.5, y: 2, z: 60 } }, { x: 1.6, y: 2, z: 0 }, 0, 'stone');
    const id = w.vehicle('sedan', { x: 0, y: 0, z: 30 }), v = w.physics.vehicle(id)!; w.step(20); v.body.setLinvel({ x: 0.7, y: 0, z: -13 }, true); w.step(60, () => v.setInput({ ...COAST, throttle: 0.5, steer: 0.25 }));
    assert.ok(v.damage.scrape.speed > 5, 'wall contact records continuous grind speed'); assert.ok(v.damage.worst < 0.3, 'a flank scrape does not become a frontal wreck');
  } finally { w.dispose(); }
});

test('collision feedback has three readable tiers and engine damage progresses to fire', () => {
  assert.deepEqual([impactTier(0.8), impactTier(4), impactTier(12)], [0, 1, 2]);
  assert.deepEqual([crashTier(0.8), crashTier(4), crashTier(12)], [0, 1, 2]);
  assert.equal(sparksOf(0.8), 0); assert.ok(sparksOf(4) >= 20 && sparksOf(4) < sparksOf(12)); assert.equal(sparksOf(40), 60);
  assert.equal(crashMix(0.8).crunch, 0); assert.equal(crashMix(4).shatter, 0); assert.ok(crashMix(12).shatter > 0);
  const d = new VehicleDamage(1 as EntityId), size = { length: 4.9, width: 1.86, height: 1.47 };
  d.take(1, 17, { x: 0, y: 0.55, z: -2.45 }, { x: 0, y: 0, z: 1 }, size);
  assert.equal(d.stage, Stage.Heavy); assert.ok(d.smoke > 0 && d.fire > 0); assert.ok(d.broken & Lens.HeadLeft);
});
