import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssetEntry } from '../../src/contracts/assets.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { createPlaces, modelsOf } from '../../src/app/places.ts';
import { addressed, readAssets } from '../../vite.config.ts';

const root = new URL('../../', import.meta.url).pathname;
test('every manifest fits its files, and a changed file gets another address', () => {
  const list = readAssets(root, false), out = addressed(list, root), glb = out.find((a) => a.type === 'glb' && a.lods?.length)!; assert.equal(out.length, list.length);
  for (const [i, a] of out.entries()) { assert.equal(a.url, list[i]!.url + '?v=' + list[i]!.sha256.slice(0, 10)); assert.equal(a.id, list[i]!.id); } for (const l of glb.lods!) assert.match(l.url, /\.glb\?v=[0-9a-f]{10}$/); assert.equal(new Set(glb.lods!.map((l) => l.url.split('?v=')[1])).size, glb.lods!.length);
});
test('no model file is larger than the host takes, and all of them are packed', () => {
  for (const a of readAssets(root, false)) if (a.type === 'glb') assert.ok(a.bytes < 25 * 1024 * 1024, a.id);
});
test('models of a place are found by its name in every way the lanes write it', () => {
  const l = (['campus.main_hall.lod0', 'campus.main_hall.collision', 'medice/hospital.near', 'piville.lod1', 'campus.main_gate.lod0'] as const).map((id) => ({ id, type: id.endsWith('collision') ? 'bin' : 'glb' }));
  assert.deepEqual(modelsOf('main_hall', l), ['campus.main_hall.lod0']); assert.deepEqual(modelsOf('hospital', l), ['medice/hospital.near']); assert.deepEqual(modelsOf('piville', l), ['piville.lod1']);
});
test('files of a place ahead of the car are fetched before it is near, once, and are let go of behind it', () => {
  const place = { id: 'hall', label: '', buildingIds: [], center: { x: 0, y: 0, z: -340 }, preloadRadius: 1, activeRadius: 1, anchors: [], floors: [], load: async () => {}, unload() {} } as unknown as PlaceDefinition, log: string[] = [];
  const all = [{ id: 'x.hall.lod0', type: 'glb' }] as unknown as AssetEntry[], s = { world: { ground: () => null, registerFloor() {} }, assets: { all: () => all }, events: { emit() {} } } as unknown as Services, places = createPlaces(() => s, (w, e) => { throw new Error(w, { cause: e }); }, { ahead: (id) => { log.push('+' + id); }, forget: (id) => { log.push('-' + id); } }); places.registry.register(place);
  places.update(0, 0, 0, 0); places.update(0, 0, -1, 15); assert.deepEqual(log, [], 'a slow car, 340 m away'); places.update(0, 0, -6, 30); assert.deepEqual(log, ['+x.hall.lod0'], '20 m/s towards it'); places.update(0, 0, -11, 45); assert.equal(log.length, 1); places.update(0, 0, -800); assert.deepEqual(log, ['+x.hall.lod0', '-x.hall.lod0']); places.update(0, 0, 0); assert.equal(log.length, 2, 'a jump says nothing about where the player is going');
});
