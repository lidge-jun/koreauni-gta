/** Production regressions. The street uses the game's Rapier world, entity store, event bus and Three meshes. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Matrix4, Vector3 } from 'three/webgpu';
import { EntityKind } from '../../src/contracts/entity.ts';
import { STANDS } from '../../src/places/chamsari_life/sites.ts';
import { STANDS as STATUES } from '../../src/places/tripo_heroes/sites.ts';
import { testWorld } from '../physics/fixture.ts';
import { Pavement, roadSections } from '../../src/places/world_impacts/pavement.ts';
import { groundY } from '../../src/city/props/ground.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { SHARDS } from '../../src/places/world_impacts/fx.ts';
import { synthesize } from '../../src/places/world_impacts/sound.ts';
import { loadIndex, loadWorld } from '../city/helpers.ts';
import { FIXED_DT as DT } from '../../src/contracts/loop.ts';
import { AWAY, BACK_S, POOL } from '../../src/places/world_impacts/breakables.ts';
import type { Cleared } from '../../src/places/world_impacts/city_view.ts';
import { KINDS, OWN_KINDS } from '../../src/places/world_impacts/kinds.ts';
import type { PropKind } from '../../src/places/world_impacts/kinds.ts';
import { createWorld } from '../../src/world/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { prop, ride, street } from './world_impacts/support.ts';

// On the public mirror the deployment files can stay outside the checkout.
function productionWorld() {
  const dir = process.env.WORLD_IMPACTS_DATA;
  if (!dir) return loadWorld();
  const file = JSON.parse(readFileSync(join(dir, 'world.json'), 'utf8')) as WorldFile;
  return createWorld(file, Uint8Array.from(readFileSync(join(dir, 'nav.bin'))).buffer);
}

test('a side impact on the rear quarter counts even while the centre travels away', async () => {
  const g = await street({ props: [prop('cone', 1.3, 1.8), prop('cone', 1.4, 2.6)] });
  try {
    const id = g.car('sedan', 0, 0, 14);
    g.s.entities.mutate(id, 'physics', (e) => { e.velocity.x = 12; });
    g.parts.broken.tick(1, DT);
    assert.equal(g.thing('cone').state, 'broken');
    assert.equal(g.thing('cone', 1).state, 'up', 'already past the corner before the side arrives');
  } finally { g.dispose(); }
});

test('falling lamp meshes clear the road across both arms, even at survey scale and on slopes', async () => {
  for (const kind of ['lampPost', 'campusLamp'] as const) for (const slope of [0, -0.16, 0.16]) {
    const world = { ...testWorld({ height: (x, z) => slope * (x + 0.35 * z) }), buildingAt: () => null };
    const g = await street({ world, props: [prop(kind, 0, -10, { y: world.terrainHeight(0, -10), yaw: 0.7, scale: kind === 'lampPost' ? 0.8 : 1 })] });
    try {
      const p = g.parts.broken.break(g.thing(kind), 0, -1, 14, 1500, null)!;
      g.run(5);
      assert.ok(p.landed);
      const mesh = g.parts.stock.meshes[kind], positions = mesh.geometry.getAttribute('position'), m = new Matrix4(), point = new Vector3();
      mesh.getMatrixAt(0, m);
      let low = Infinity;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(m);
        low = Math.min(low, point.y - world.terrainHeight(point.x, point.z));
      }
      assert.ok(low > -0.005 && low < 0.04, kind + ' lowest vertex ' + low);
    } finally { g.dispose(); }
  }
});

test('flicker cannot relight a snapped lamp or dim its neighbour, even after a city rewrite', async () => {
  const g = await street({ props: [prop('lampPost', 0, -10), prop('lampPost', 2, -10)] });
  try {
    g.run(DT);
    const id = g.car('sedan', 0, -6, 0), t = g.thing('lampPost');
    g.parts.broken.collided({ vehicle: id, other: null, at: { x: 0, y: 0.5, z: -10 }, impulse: 2000 });
    g.run(0.05);
    assert.ok(g.city.records[0]!.intensity < 130);
    assert.equal(g.city.records[1]!.intensity, 130);
    g.parts.broken.break(t, 0, -1, 15, 1500, null);
    for (let i = 0; i < 60; i++) {
      g.city.write(); g.run(DT);
      assert.equal(g.city.records[0]!.intensity, 0);
      assert.equal(g.city.size('lampPost 0 city solid', 0), 0);
      assert.equal(g.city.size('lampPost 1 shadow city solid', 0), 0);
    }
    g.reset();
    assert.equal(g.city.records[0]!.intensity, 130);
  } finally { g.dispose(); }
});

test('long sight lines protect distant lamps and a parked bus blocks recovery beyond the player query', async () => {
  const z = -AWAY - 20, g = await street({ props: [prop('lampPost', 0, z)] });
  try {
    const t = g.thing('lampPost');
    g.parts.broken.break(t, 0, -1, 14, 1500, null);
    g.run(0.5);
    assert.equal(t.state, 'broken', 'still in view');
    g.s.camera.lookAt(0, 0, 30); g.s.camera.updateMatrixWorld();
    const bus = g.car('bus', 0, z + 5, 0);
    g.s.entities.mutate(g.me(), 'physics', (e) => { e.vehicle = null; e.position.z = 0; });
    g.run(0.5);
    assert.equal(t.state, 'broken', 'under the front of the bus');
    g.s.physics.remove(bus); g.s.entities.despawn(bus);
    g.run(0.5);
    assert.equal(t.state, 'up');
  } finally { g.dispose(); }
});

test('city clear capacity never exposes an old broken bollard with its collider missing', async () => {
  const g = await street({ props: [prop('bollard', -1, -7), prop('bollard', 1, -7)] });
  try {
    const h = g.s.scene.userData.cityCleared as Cleared;
    h.places.length = 1; g.run(DT);
    for (const t of g.parts.things) g.parts.broken.break(t, 0, -1, 15, 1500, null);
    assert.equal(h.count.value, 1);
    assert.equal(h.places[0]!.x, -1);
    assert.equal(g.thing('bollard', 1).held, true);
    g.reset();
    assert.equal(h.count.value, 0);
    assert.equal(g.physics.stats.statics, 2);
  } finally { g.dispose(); }
});

const kinds = ['lampPost', 'campusLamp', 'litterBin', 'bollard', ...OWN_KINDS] as const;
const loose = ['cone', 'aBoard', 'trashBin', 'chair', 'table', 'planterPot', 'deliveryBox'] as const;
const isLoose = (kind: PropKind): boolean => loose.some((k) => k === kind);

test('real world.json and nav.bin: hit all 13 kinds in their streets with Rapier and check material feedback', async (ctx) => {
  const world = productionWorld(), ix = loadIndex(world), keep = [...STANDS, ...STATUES].map((p) => [p.x, p.z] as const);
  const layout = planLayout(ix, keep), pavement = new Pavement(roadSections(ix));
  let raised = 0;
  for (const p of layout.props) {
    const lift = pavement.lift(p.x, p.z);
    if (lift) raised++;
    assert.ok(Math.abs(world.terrainHeight(p.x, p.z) + lift - groundY(ix, p.x, p.z)) < 0.001, p.kind + ' kerb');
  }
  assert.ok(raised > 0);
  ctx.diagnostic('kerb checks ' + layout.props.length + ', raised ' + raised);
  assert.equal(kinds.length, 13);
  for (const k of ['deliveryBox', 'planterPot'] as const) {
    const sites = layout.props.filter((p) => p.kind === k);
    assert.ok(sites.length > 0);
    for (const p of sites) {
      assert.ok(ix.roadEdge(p.x, p.z) >= 0.3 && !ix.open(p.x, p.z));
      assert.ok(keep.every(([x, z]) => Math.hypot(x - p.x, z - p.z) > 1.3));
      assert.ok(layout.props.every((q) => p === q || Math.hypot(q.x - p.x, q.z - p.z) >= 0.6));
    }
    ctx.diagnostic(k + ' sites ' + sites.length);
  }
  // Use a level approach for each actual kerb. Start within the next sweep and run the full control/physics/animate loop.
  for (const kind of kinds) {
    const spot = layout.props.find((p) => p.kind === kind && !world.buildingAt(p.x, p.z) &&
      !world.buildingAt(p.x, p.z + 3) && Math.abs(world.terrainHeight(p.x, p.z + 3) - p.y) < 0.3);
    assert.ok(spot, kind);
    const g = await street({ props: [spot], world });
    try {
      const { x, y, z } = spot, position = { x, y: y + 0.13, z: z + 3 }, { entities, physics, camera } = g.s;
      const id = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position, yaw: 0, velocity: { x: 0, y: 0, z: -19 } });
      physics.createVehicle(id, 'sedan', position, 0);
      entities.mutate(g.me(), 'physics', (me) => { me.vehicle = id; });
      camera.position.set(x, y + 3, z + 9); camera.lookAt(x, y, z); camera.updateMatrixWorld();
      g.parts.solids.update(x, z);
      const t = g.thing(kind), { fx, stock } = g.parts, k = KINDS[kind], { asked } = fx.sounds;
      assert.equal(t.held, !isLoose(kind), kind);
      g.run(DT, ride(g, id));
      assert.notEqual(t.state, 'up', kind);
      assert.equal(t.held, false);
      assert.equal(g.physics.stats.statics, 0);
      assert.ok(fx.fragments.mesh.visible && fx.fragments.mesh.count >= 6, kind);
      assert.equal(fx.fragments.mesh.count, fx.fragments.motes.alive);
      assert.ok(fx.fragments.mesh.instanceMatrix.array.every(Number.isFinite));
      if (k.matter === 'wood') assert.ok(asked.crack && asked.knock);
      if (k.matter === 'metal') assert.ok(asked.clang && fx.sparks.motes.alive > 0);
      if (k.matter === 'plastic') assert.ok(asked.plastic);
      if (kind === 'planterPot') {
        assert.equal(asked.shatter, 1);
        assert.equal(stock.meshes.planterPot.count, 0);
        assert.equal(g.parts.broken.active, 0, 'there is no intact pot inside the fragments');
      }
      if (kind === 'trashBin' || kind === 'litterBin') assert.ok(fx.litterBits.every((b) => b.motes.alive > 0) && asked.cans);
      if (kind === 'table') assert.ok(fx.litterBits[1]!.motes.alive > 0);
      if (kind === 'hydrant') assert.ok(asked.jet && asked.splash && fx.drops.motes.alive > 0);
      if (k.lamp) assert.ok(asked.zap && asked.shatter && fx.sparks.motes.alive === 25);
      g.run(0.4, ride(g, id));
      assert.ok(g.hits().some((e) => e.vehicle === id && e.impulse > 0), kind);
      assert.equal(g.physics.stats.rescued, 0);
    } finally { g.dispose(); }
  }
});

test('a ray through each site sees no invisible wall after breaking and exactly one solid on recovery', async () => {
  for (const kind of kinds) {
    const g = await street({ props: [prop(kind, 0, -25)] });
    try {
      const t = g.thing(kind), { broken, solids } = g.parts;
      const ray = () => g.s.physics.raycast({ x: -0.7, y: 0.6, z: -25 }, { x: 1, y: 0, z: 0 }, 1.4);
      g.run(DT);
      assert.equal(!!ray(), !isLoose(kind), kind);
      if (kind === 'bollard') assert.equal(g.s.physics.raycast({ x: -0.7, y: 0.9, z: -25 }, { x: 1, y: 0, z: 0 }, 1.4), null);
      const p = broken.break(t, 0, -1, 12, 1500, null)!;
      const id = p.id;
      assert.equal(broken.break(t, 0, -1, 12, 1500, null), null);
      g.run(0.45);
      assert.equal(solids.count, 0);
      assert.equal(ray(), null, kind);
      solids.update(200, 200); solids.update(0, 0);
      assert.equal(ray(), null, 'streaming reintroduced ' + kind);
      t.since = BACK_S;
      g.run(0.3);
      assert.notEqual(t.state, 'up', kind);
      g.s.camera.lookAt(0, 0, 40); g.s.camera.updateMatrixWorld();
      g.run(0.5);
      assert.equal(t.state, 'up', kind);
      assert.equal(!!ray(), !isLoose(kind));
      if (id !== null) assert.equal(g.s.entities.get(id), null);
      assert.equal(g.physics.stats.statics, isLoose(kind) ? 0 : 1);
      assert.equal(broken.away.length, 0);
      assert.equal(g.parts.fx.gushes.some((q) => q.on), false);
    } finally { g.dispose(); }
  }
});

for (const vehicle of ['kickboard', 'scooter'] as const) {
  test(vehicle + ' hits every loose object and respects the momentum thresholds of the anchored ones', async () => {
    for (const kind of kinds) {
      const g = await street({ props: [prop(kind, 0.05, -12)] });
      try {
        const id = g.car(vehicle, 0, -6, vehicle === 'kickboard' ? 8 : 14);
        g.run(1, ride(g, id));
        const yields = isLoose(kind) || (kind === 'litterBin' && vehicle === 'scooter');
        assert.equal(g.thing(kind).state !== 'up', yields, kind);
        assert.equal(g.thing(kind).held, !yields);
        assert.ok(g.hits().some((e) => e.vehicle === id && e.impulse > 0), kind);
        if (!yields) assert.ok(g.parts.fx.sounds.asked.clang && g.s.entities.get(id)!.position.z > -12);
      } finally { g.dispose(); }
    }
  });
}

test('sprint and F reach every loose target, heavy posts react but hold, and downed players cannot shove', async () => {
  for (const kind of kinds) {
    const g = await street({ props: [prop(kind, 0, -1.15)] });
    try {
      g.s.entities.mutate(g.me(), 'physics', (e) => { e.downedS = 1; });
      g.shove.now = true; g.run(DT);
      assert.equal(g.thing(kind).state, 'up');
      g.s.entities.mutate(g.me(), 'physics', (e) => { e.downedS = 0; });
      g.run(DT); g.shove.now = false;
      assert.equal(g.thing(kind).state !== 'up', isLoose(kind), kind);
      if (!isLoose(kind)) assert.ok(g.parts.fx.sounds.asked.clang);
      g.reset();
      const before = g.parts.fx.sounds.asked.clang;
      g.walk(0, 4, 0, -1); g.run(1.4);
      assert.equal(g.thing(kind).state !== 'up', isLoose(kind), 'sprint ' + kind);
      if (isLoose(kind)) assert.ok(g.parts.fx.fragments.motes.alive > 0);
      else assert.ok(g.parts.fx.sounds.asked.clang > before && g.thing(kind).held, kind);
    } finally { g.dispose(); }
  }
});

test('a rapid row of pots costs momentum and reports precisely one blow per site', async () => {
  const g = await street({ props: Array.from({ length: 9 }, (_, i) => prop('planterPot', 0, -12 - i * 1.2)) });
  try {
    const id = g.car('sedan', 0, -6, 18);
    g.run(1.25, ride(g, id));
    const hits = g.hits().filter((e) => e.vehicle === id);
    assert.equal(hits.length, 9);
    assert.equal(new Set(hits.map((e) => e.at.z)).size, 9);
    assert.ok(hits.every((e) => e.impulse > 80 && e.other === null));
    assert.equal(g.parts.fx.sounds.asked.shatter, 9);
    assert.equal(g.parts.fx.fragments.motes.alive, 9 * 26);
    assert.ok(g.s.entities.get(id)!.velocity.z > -17.5);
  } finally { g.dispose(); }
});

test('the shard ring and GPU buffers never grow or get replaced during sustained smashes and reset', async () => {
  const g = await street({ props: loose.map((k, i) => prop(k, i * 2, -7)) });
  try {
    const { broken, fx } = g.parts, { mesh, motes } = fx.fragments;
    const original = [motes.age, motes.p, motes.v, motes.life, motes.rgb, mesh.geometry, mesh.instanceMatrix.array, mesh.instanceColor!.array];
    const slots = [...broken.pieces], nodes = [...fx.root.children];
    // Count buffer constructions even if an implementation throws them away before the next frame.
    const constructors = { ArrayBuffer, Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array };
    let allocations = 0;
    try {
      for (const [key, type] of Object.entries(constructors)) {
        Reflect.set(globalThis, key, new Proxy(type, {
          construct(target, args) { allocations++; return Reflect.construct(target, args); },
        }));
      }
      for (let n = 0; n < 80; n++) {
        for (const kind of loose) fx.scatter(kind === 'planterPot' ? 'clay' : 'plastic', kind, 0, 1, -7, 0, -1, 9);
        fx.frame(DT);
        assert.ok(mesh.count <= SHARDS);
      }
    } finally { Object.assign(globalThis, constructors); }
    assert.equal(allocations, 0);
    assert.equal(mesh.count, SHARDS);
    assert.equal(mesh.instanceMatrix.array.length, SHARDS * 16);
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    const after = [motes.age, motes.p, motes.v, motes.life, motes.rgb, mesh.geometry, mesh.instanceMatrix.array, mesh.instanceColor!.array];
    original.forEach((q, i) => assert.equal(q, after[i]));
    assert.equal(slots.length, POOL);
    slots.forEach((q, i) => assert.equal(q, broken.pieces[i]));
    assert.deepEqual(fx.root.children, nodes);
    g.reset();
    assert.equal(mesh.visible, false); assert.equal(mesh.count, 0); assert.equal(motes.alive, 0);
  } finally { g.dispose(); }
});

test('the ceramic shatter has a second shower of impacts at browser sample rates', () => {
  for (const rate of [44100, 48000]) {
    const samples = synthesize('shatter', rate);
    assert.ok(samples.every((x) => Number.isFinite(x) && Math.abs(x) < 1));
    assert.ok(samples.subarray(Math.round(0.51 * rate)).some((x) => Math.abs(x) > 0.03));
  }
});

test('reverse sweeps hit, a narrow miss stays intact, and airborne vehicles clear low props', async () => {
  const g = await street({ props: [prop('cone', 0, 3), prop('cone', 1.2, 3), prop('deliveryBox', 0, -3)] });
  try {
    const id = g.car('sedan', 0, 0, -16);
    g.parts.broken.tick(1, DT);
    assert.equal(g.thing('cone').state, 'broken');
    assert.equal(g.thing('cone', 1).state, 'up');
    g.s.entities.mutate(id, 'physics', (e) => { e.position.y = 0.8; e.velocity.z = -16; });
    g.parts.broken.tick(2, DT);
    assert.equal(g.thing('deliveryBox').state, 'up');
  } finally { g.dispose(); }
});

test('a prop outside the swept running path survives and a row inside it gives the runner a jolt', async () => {
  const g = await street({ props: [prop('chair', 0.7, -0.1), prop('deliveryBox', 0, -0.75), prop('planterPot', 0, -0.78)] });
  try {
    g.s.entities.mutate(g.me(), 'physics', (e) => { e.velocity.z = -7.2; });
    const rider = g.s.physics.character(g.me())!;
    const before = rider.velocity.z;
    g.parts.broken.tick(1, DT);
    assert.equal(g.thing('chair').state, 'up');
    assert.equal(g.thing('deliveryBox').state, 'broken');
    assert.equal(g.thing('planterPot').state, 'gone');
    assert.ok(rider.velocity.z > before, 'resists forward motion');
  } finally { g.dispose(); }
});

test('a body missed by the physics launch still reports a single impact at the original site', async () => {
  const g = await street({ props: [prop('cone', 0, -12)] });
  try {
    const id = g.car('sedan', 0, -8, 2.4);
    g.run(1.1, ride(g, id));
    assert.equal(g.hits().length, 1);
    assert.equal(g.hits()[0]!.other, g.parts.broken.pieces[0]!.id);
    assert.equal(g.hits()[0]!.at.z, -12);
    assert.ok(g.hits()[0]!.impulse > 0);
  } finally { g.dispose(); }
});

test('shattering pottery under load does not evict any of the 24 existing Rapier bodies', async () => {
  const g = await street({ props: [...Array.from({ length: POOL }, (_, i) => prop('cone', i - 12, -12)), prop('planterPot', 0, -6)] });
  try {
    const { broken, things } = g.parts;
    for (const t of things) if (t.kind === 'cone') broken.break(t, 0, -1, 6, 70, null);
    const ids = broken.pieces.map((p) => p.id!);
    broken.break(g.thing('planterPot'), 0, -1, 6, 70, null);
    g.run(DT);
    assert.equal(broken.active, POOL);
    assert.ok(ids.every((id) => g.s.entities.get(id) !== null));
    assert.equal(g.thing('planterPot').state, 'gone');
    assert.equal(g.parts.fx.fragments.mesh.count, POOL * 9 + 26);
  } finally { g.dispose(); }
});
