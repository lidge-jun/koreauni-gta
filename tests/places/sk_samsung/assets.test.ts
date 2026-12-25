import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { site as samsung } from '../../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as future } from '../../../src/places/sk_samsung/generated/sk_future.ts';
import { readAssets } from '../../../vite.config.ts';

const root = new URL('../../../', import.meta.url), dir = new URL('public/assets/landmarks/sk_samsung/', root), sites = [future, samsung];
interface Doc { meshes: { primitives: { indices: number; material: number }[] }[]; materials: { name: string }[]; accessors: { count: number }[] }
const glb = (id: string, part: string): Doc => { const b = readFileSync(new URL(id + '/' + part + '.glb', dir)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Doc; };
const triangles = (d: Doc): number => d.meshes.flatMap((m) => m.primitives).reduce((s, p) => s + d.accessors[p.indices]!.count / 3, 0);

test('triangles and surfaces stay within the budget of a landmark', () => {
  for (const { id } of sites) {
    const near = triangles(glb(id, 'lod0')), rooms = triangles(glb(id, 'interior')), middle = triangles(glb(id, 'lod1')), far = glb(id, 'lod2');
    assert.ok(near + rooms <= 45000, id + ' near ' + near + ' with rooms ' + rooms); assert.ok(middle <= 14000, id + ' middle ' + middle); assert.ok(triangles(far) <= 3000, id + ' far ' + triangles(far)); assert.ok(far.materials.length <= 4, id + ' far has ' + far.materials.length + ' surfaces');
    assert.ok(near > middle && middle > triangles(far) && rooms > 4000);
  }
});
test('every file is listed with its true size and hash, made by the project, and none is left out', () => {
  const list = (JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8')) as { assets: { id: string; url: string; bytes: number; sha256: string; licence: string }[] }).assets, seen = new Set(list.map((a) => a.url));
  for (const a of list) { const b = readFileSync(new URL('public/' + a.url, root)); assert.equal(b.length, a.bytes, a.id); assert.equal(createHash('sha256').update(b).digest('hex'), a.sha256, a.id); assert.equal(a.licence, 'project-original'); }
  for (const f of ['shared', 'sk_future', 'samsung_centennial']) for (const n of readdirSync(new URL(f, dir))) if (!n.startsWith('.')) assert.ok(seen.has('assets/landmarks/sk_samsung/' + f + '/' + n), n);
});
test('the asset check of the build accepts the lane', () => {
  const path = new URL('.', root).pathname; assert.equal(readAssets(path, false).filter((a) => a.lane === 'sk_samsung').length, 24);
  // The public build may still refuse data of other lanes. Nothing of this one may be among it.
  try { readAssets(path, true); } catch (e) { assert.doesNotMatch(String(e), /sk_samsung/); }
});
test('pictures that hold numbers are named so that they are read as numbers', () => { for (const { id } of sites) for (const n of ['light_lamp_mask.webp', 'light_day_mask.webp']) assert.ok(readdirSync(new URL(id, dir)).includes(n)); });
