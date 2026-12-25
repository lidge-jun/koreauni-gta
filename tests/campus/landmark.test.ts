import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Mesh, BoxGeometry, MeshBasicMaterial } from 'three/webgpu';
import type { Services } from '../../src/contracts/loop.ts';
import { site } from '../../src/places/campus/generated/main_hall.ts';
import { createLandmark, toGame } from '../../src/places/campus/landmark.ts';
import type { CampusMaterials } from '../../src/places/campus/materials.ts';

/** A stand-in for the engine that lets the test decide when a file arrives. */
function stage() {
  const scene = new Group(), waiting = new Map<string, (() => void)[]>(), released: string[] = [], dropped: string[] = [], freed: string[] = [], loads: string[] = [];
  const skin = new MeshBasicMaterial();
  const assets = {
    has: () => true,
    load: (id: string) => new Promise((done) => {
      loads.push(id);
      const give = (): void => {
        const o = new Group(), m = new Mesh(new BoxGeometry(), skin), doors = new Mesh(new BoxGeometry(), skin);
        doors.name = 'doors_leaf'; m.geometry.addEventListener('dispose', () => freed.push(id)); o.name = id; o.add(m, doors); done({ scene: o });
      };
      waiting.set(id, [...(waiting.get(id) ?? []), give]);
    }),
    release: (id: string) => { released.push(id); },
  };
  const mats = { prepare: async () => {}, resolve: () => skin, drop: (id: string) => { dropped.push(id); } };
  const services = { scene, assets, physics: { addStatic: () => 1, removeOwner: () => {} } } as unknown as Services;
  const land = createLandmark(services, mats as unknown as CampusMaterials, { site, label: 'x', buildingIds: [] });
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  return {
    scene, land, released, dropped, freed, loads, settle,
    async arrive(part: string): Promise<void> { await settle(); const id = 'campus.main_hall.' + part, q = waiting.get(id) ?? []; assert.ok(q.length, part + ' was never asked for'); q.shift()!(); await settle(); },
    stand(metres: number): void { const [x, z] = toGame(site, 0, site.footprint[3]! + metres); land.update(x, z); },
  };
}

test('the finest model that has arrived is shown, one at a time', async () => {
  const s = stage();
  s.stand(20); await s.arrive('lod2'); s.stand(20);
  assert.deepEqual(s.land.state().shown, ['lod2']);
  await s.arrive('lod1'); s.stand(20);
  assert.deepEqual(s.land.state().shown, ['lod1']);
  await s.arrive('lod0'); s.stand(20);
  assert.deepEqual(s.land.state().shown, ['lod0']);
  const door = s.scene.children.find((o) => o.name.endsWith('lod0'))!.children[1]!;
  assert.equal(door.visible, true);
  await s.arrive('interior'); s.stand(20);
  assert.deepEqual(s.land.state().shown, ['lod0', 'interior']);
  assert.equal(door.visible, false, 'the closed leaves give way to the rooms');
});
test('walking away frees the near models and keeps the far one', async () => {
  const s = stage();
  s.stand(20); for (const p of ['lod2', 'lod1', 'lod0', 'interior']) await s.arrive(p);
  s.stand(400);
  await s.settle();
  assert.deepEqual(s.land.state().loaded, ['lod2']);
  assert.deepEqual(s.freed.sort(), ['interior', 'lod0', 'lod1'].map((p) => 'campus.main_hall.' + p));
  assert.deepEqual([...s.released].sort(), [...s.dropped].sort());
  s.stand(400);
  assert.deepEqual(s.land.state().shown, ['lod2']);
  s.stand(20); await s.arrive('lod0'); s.stand(20);
  assert.deepEqual(s.land.state().shown, ['lod0'], 'coming back loads it again');
});
test('a model that arrives after the player has left is thrown away', async () => {
  const s = stage();
  s.stand(20); await s.arrive('lod2');
  s.stand(400); await s.arrive('lod0');
  assert.deepEqual(s.land.state().loaded, ['lod2']);
  assert.ok(s.freed.includes('campus.main_hall.lod0'));
});
test('leaving and coming back while a model is on its way shows it once', async () => {
  const s = stage();
  s.stand(20); await s.arrive('lod2'); await s.settle();
  s.stand(400); s.stand(20); await s.settle();
  const asked = s.loads.filter((l) => l.endsWith('lod0')).length;
  for (let i = 0; i < asked; i++) await s.arrive('lod0');
  s.stand(20);
  assert.equal(s.scene.children.filter((o) => o.name.endsWith('lod0')).length, 1);
  assert.deepEqual(s.land.state().shown, ['lod0']);
});
test('closing the place leaves nothing in the scene', async () => {
  const s = stage();
  s.stand(20); for (const p of ['lod2', 'lod1', 'lod0', 'interior']) await s.arrive(p);
  s.land.dispose(); await s.settle();
  assert.equal(s.scene.children.length, 0);
});
test('the far model carries its name and casts a shadow only within 250 m', async () => {
  const s = stage(), casts = (): boolean[] => { const out: boolean[] = []; s.scene.traverse((o) => { if (o instanceof Mesh) out.push(o.castShadow); }); return out; };
  s.stand(300); await s.arrive('lod2');
  assert.equal(s.scene.children[0]!.name, 'campus.main_hall.lod2');
  assert.deepEqual(casts(), [false, false], 'arrives without a shadow when it is far away');
  s.stand(245); assert.deepEqual(casts(), [false, false], 'no flicker at the limit');
  s.stand(200); assert.deepEqual(casts(), [true, true]);
  s.stand(245); assert.deepEqual(casts(), [true, true]);
  s.stand(260); assert.deepEqual(casts(), [false, false]);
});
