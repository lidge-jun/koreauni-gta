/** Files, budgets and the changes the parent makes. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import { BUILDING_IDS } from '../../../src/places/humanities_hall/module.ts';
import { readAssets } from '../../../vite.config.ts';
import { bytes, collision, folder, site } from './support.ts';
import { merged, mergedData } from './wiring.mjs';

interface Doc { meshes: { primitives: { indices: number; material: number }[] }[]; materials: { name: string }[]; accessors: { count: number }[] }
const glb = (part: string): Doc => { const b = bytes(part + '.glb'); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Doc; };
const triangles = (d: Doc): number => d.meshes.flatMap((m) => m.primitives).reduce((s, p) => s + d.accessors[p.indices]!.count / 3, 0);
const root = new URL('../../../', import.meta.url).pathname;

test('triangles, draw calls and collision stay within the budget of a landmark', () => {
  const [near, middle, far, rooms] = ['lod0', 'lod1', 'lod2', 'interior'].map(glb) as [Doc, Doc, Doc, Doc];
  assert.ok(triangles(near) + triangles(rooms) <= 45000, 'near ' + triangles(near) + ' with rooms ' + triangles(rooms)); assert.ok(triangles(middle) <= 14000, 'middle ' + triangles(middle)); assert.ok(triangles(far) <= 3000, 'far ' + triangles(far)); assert.ok(triangles(near) > triangles(middle) && triangles(middle) > triangles(far) && triangles(rooms) > 10000);
  for (const d of [near, middle, far, rooms]) assert.equal(new Set(d.materials.map((m) => m.name)).size, d.meshes.length, 'one draw for every surface'); assert.ok(near.meshes.length <= 14 && rooms.meshes.length <= 14 && far.meshes.length <= 3, [near, rooms, far].map((d) => d.meshes.length).join()); assert.ok(collision.indices.length / 3 <= 4000, 'collision ' + collision.indices.length / 3);
});
test('every file is listed with its true size and hash, is our own work, is below 20 MiB, and none is left out', () => {
  const list = (JSON.parse(bytes('manifest.json').toString()) as { assets: AssetEntry[] }).assets, names = new Set(list.map((a) => a.url.split('/').pop()!));
  for (const a of list) { const b = readFileSync(root + 'public/' + a.url); assert.equal(b.length, a.bytes, a.id); assert.equal(createHash('sha256').update(b).digest('hex'), a.sha256, a.id); assert.equal(a.licence, 'project-original'); assert.equal(a.sourceUrl, null); assert.ok(b.length < 20 * 1024 * 1024, a.id); }
  for (const n of readdirSync(folder)) if (!n.startsWith('.') && n !== 'manifest.json') assert.ok(names.has(n), n); for (const n of ['lod0.glb', 'lod1.glb', 'lod2.glb', 'interior.glb', 'collision.bin']) assert.ok(names.has(n), n);
  assert.equal(readAssets(root, false).filter((a) => a.lane === 'humanities_hall').length, list.length);
  // The public build may still refuse data of other lanes. Nothing of this one may be among it.
  try { readAssets(root, true); } catch (e) { assert.doesNotMatch(String(e), /humanities_hall/); }
});
test('the changes of the parent still fit the files they are made for', () => {
  assert.deepEqual(BUILDING_IDS, ['1460707417']);
  for (const [f, want] of [['src/contracts/place.ts', "'1460707417'"], ['src/app/modules.ts', 'humanitiesHall, actors'], ['src/ui/halls.ts', "['humanities_hall.front']"]] as const) { const code = readFileSync(root + f, 'utf8'); assert.ok((merged(root + f, code) ?? code).includes(want), f); }
});
test('the change of the map tells whether it was made, and making it twice changes nothing', () => {
  const dir = mergedData(root + 'out/humanities_hall_check/'), run = (what: string): string => spawnSync('node', [root + 'assets-src/landmarks/humanities_hall/ground.mjs', what, dir], { encoding: 'utf8' }).stdout.trim(), read = (): string => ['nav.bin', 'world.json'].map((f) => createHash('sha256').update(readFileSync(dir + f)).digest('hex')).join();
  assert.equal(run('--check'), 'patched'); const once = read(); assert.match(run('--apply'), /^0 samples lowered in nav\.bin, 0 in world\.json/); assert.equal(read(), once);
});
test('every room on the ground plan has a name on the badge', () => {
  const code = readFileSync(root + 'src/ui/halls.ts', 'utf8'), text = merged('/src/ui/halls.ts', code) ?? code, names = /\n {2}humanities_hall: \{(.*)\},\n/.exec(text)![1]!;
  for (const f of site.floors) if (f.surface === 'indoor' || /^(stair|seat)_/.test(f.id)) assert.ok(names.includes(f.id.replace(/[_-]?\d+$/, '') + ':'), f.id);
});
