import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { site as main } from '../../../src/places/biz_inchon/generated/business_main.ts';
import { site as hyundai } from '../../../src/places/biz_inchon/generated/hyundai_motor.ts';
import { site as inchon } from '../../../src/places/biz_inchon/generated/inchon_hall.ts';
import { BUILDING_IDS } from '../../../src/places/biz_inchon/module.ts';
import { readAssets } from '../../../vite.config.ts';

const root = new URL('../../../', import.meta.url), dir = new URL('public/assets/landmarks/biz_inchon/', root), sites = [main, hyundai, inchon];
interface Doc { meshes: { primitives: { indices: number; material: number }[] }[]; materials: { name: string }[]; accessors: { count: number }[] }
const glb = (id: string, part: string): Doc => { const b = readFileSync(new URL(id + '/' + part + '.glb', dir)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Doc; };
const triangles = (d: Doc): number => d.meshes.flatMap((m) => m.primitives).reduce((s, p) => s + d.accessors[p.indices]!.count / 3, 0);

test('the module names the three buildings of the map', () => { assert.deepEqual([...BUILDING_IDS], ['448208838', '469055518', '392749251']); assert.deepEqual(sites.map((s) => s.building), [...BUILDING_IDS]); });
test('triangles and draw calls stay within the budget of a landmark', () => {
  for (const { id } of sites) {
    const near = glb(id, 'lod0'), rooms = glb(id, 'interior'), middle = glb(id, 'lod1'), far = glb(id, 'lod2');
    assert.ok(triangles(near) + triangles(rooms) <= 65000, id + ' near ' + triangles(near) + ' with rooms ' + triangles(rooms)); assert.ok(triangles(middle) <= 14000, id + ' middle ' + triangles(middle)); assert.ok(triangles(far) <= 3000, id + ' far ' + triangles(far));
    // One mesh, and so one draw, for each surface.
    for (const d of [near, rooms, middle, far]) assert.equal(new Set(d.materials.map((m) => m.name)).size, d.meshes.length); assert.ok(far.meshes.length <= 4, id + ' far needs ' + far.meshes.length + ' draws'); assert.ok(near.meshes.length <= 22 && rooms.meshes.length <= 16, id + ' near needs ' + near.meshes.length + ' + ' + rooms.meshes.length + ' draws');
    assert.ok(triangles(near) > triangles(middle) && triangles(middle) > triangles(far) && triangles(rooms) > 4000);
  }
});
test('every file is listed with its true size and hash, made by the project, and none is left out', () => {
  const list = (JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8')) as { assets: { id: string; url: string; bytes: number; sha256: string; licence: string }[] }).assets, seen = new Set(list.map((a) => a.url));
  for (const a of list) { const b = readFileSync(new URL('public/' + a.url, root)); assert.equal(b.length, a.bytes, a.id); assert.equal(createHash('sha256').update(b).digest('hex'), a.sha256, a.id); assert.equal(a.licence, 'project-original'); }
  for (const f of ['shared', ...sites.map((s) => s.id)]) for (const n of readdirSync(new URL(f, dir))) if (!n.startsWith('.')) assert.ok(seen.has('assets/landmarks/biz_inchon/' + f + '/' + n), n);
});
test('the asset check of the build accepts the lane', () => {
  const path = new URL('.', root).pathname; assert.equal(readAssets(path, false).filter((a) => a.lane === 'biz_inchon').length, 34);
  // The public build may still refuse data of other lanes. Nothing of this one may be among it.
  try { readAssets(path, true); } catch (e) { assert.doesNotMatch(String(e), /biz_inchon/); }
});
test('no photograph is stored with the lane', () => {
  const files = (u: URL): string[] => readdirSync(u, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(new URL(e.name + '/', u)) : [e.name]));
  for (const f of [new URL('assets-src/landmarks/biz_inchon/', root), new URL('src/places/biz_inchon/', root), dir]) assert.deepEqual(files(f).filter((n) => /\.(jpe?g|png|heic|gif)$/i.test(n)), []);
});
