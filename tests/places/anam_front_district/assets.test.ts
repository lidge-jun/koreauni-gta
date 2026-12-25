import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import { readShell } from '../../../src/places/anam_front_district/house.ts';
import { ROOMS } from '../../../src/places/anam_front_district/rooms.ts';
import { readCollision } from '../../../src/places/anam_front_district/site.ts';
import { KINDS, STANDS } from '../../../src/places/anam_front_district/sites.ts';
import type { ThingName } from '../../../src/places/anam_front_district/sites.ts';

const root = new URL('../../../public/', import.meta.url), folder = new URL('assets/landmarks/anam_front_district/', root), MIB = 1024 * 1024, names = Object.keys(KINDS) as ThingName[];
const entries = (JSON.parse(readFileSync(new URL('manifest.json', folder), 'utf8')) as { assets: (AssetEntry & { triangles?: number })[] }).assets, byId = new Map(entries.map((e) => [e.id, e])), file = (id: string): Buffer => { const e = byId.get('anam_front_district.' + id); assert.ok(e, id + ' is not in the manifest'); return readFileSync(new URL(e.url, root)); }, buffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
interface Gltf { extensionsRequired?: string[]; meshes: { name: string; primitives: { attributes: Record<string, number>; indices: number }[] }[]; accessors: { count: number; min?: number[]; max?: number[] }[] }
const gltf = (b: Buffer): Gltf => { assert.equal(b.toString('latin1', 0, 4), 'glTF'); assert.equal(b.readUInt32LE(8), b.length, 'length in the header'); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as Gltf; }, triangles = (g: Gltf): number => g.meshes.reduce((n, m) => n + m.primitives.reduce((k, p) => k + g.accessors[p.indices]!.count / 3, 0), 0);

test('every file of the folder is in the manifest with its real size and hash, and all are far below 20 MiB', () => {
  assert.deepEqual(readdirSync(folder).filter((f) => !f.startsWith('.')).sort(), ['manifest.json', ...entries.map((e) => e.url.split('/').at(-1)!)].sort()); assert.equal(byId.size, entries.length, 'an id is used twice'); let sum = 0;
  for (const e of entries) { const b = readFileSync(new URL(e.url, root)); sum += b.length; assert.equal(b.length, e.bytes, e.id); assert.equal(createHash('sha256').update(b).digest('hex'), e.sha256, e.id); assert.ok(b.length < 20 * MIB, e.id); assert.equal(e.lane, 'anam_front_district'); assert.equal(e.licence, 'project-original'); assert.equal(e.sourceUrl, null); assert.ok(e.author); }
  assert.ok(sum < 40 * MIB, 'all files together have ' + (sum / MIB).toFixed(1) + ' MiB');
});
test('every thing has a fine and a plain model within its budget, and the plain one is much cheaper', () => {
  for (const n of names) {
    const [a, b] = [0, 1].map((l) => triangles(gltf(file(n + '.lod' + l)))) as [number, number];
    assert.deepEqual([a, b], [...KINDS[n].triangles], n);
    if (KINDS[n].style === 'scan') {
      assert.ok(a <= 50000 && b <= 16000, n + ' has ' + a + ' and ' + b);
      assert.ok(b < a, n + ' does not get cheaper: ' + a + ' to ' + b);
      assert.ok(KINDS[n].gone <= 160, n + ' culls beyond 160 m: ' + KINDS[n].gone);
      for (const l of [0, 1]) {
        const g = gltf(file(n + '.lod' + l));
        assert.ok(g.extensionsRequired!.includes('EXT_meshopt_compression'), n + ' lod' + l + ' lacks meshopt');
        assert.ok(g.extensionsRequired!.includes('KHR_texture_basisu'), n + ' lod' + l + ' lacks ktx2');
      }
    } else {
      assert.ok(a <= 20000 && b <= 4000, n + ' has ' + a + ' and ' + b);
      assert.ok(b < a * 0.62, n + ' does not get cheaper: ' + a + ' to ' + b);
    }
  }
});
test('models of the kit take one draw, and one more for their glass', () => {
  for (const n of names) if (KINDS[n].style === 'kit') for (const l of [0, 1]) { const g = gltf(file(n + '.lod' + l)); assert.ok(g.extensionsRequired!.includes('EXT_meshopt_compression'), n); assert.equal(g.meshes[0]!.name, 'solid'); assert.ok(g.meshes.length === 1 || (g.meshes.length === 2 && g.meshes[1]!.name === 'glass'), n); for (const m of g.meshes) for (const a of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0', '_SURFACE']) assert.ok(a in m.primitives[0]!.attributes, n + ' lacks ' + a); }
});
test('models have real sizes, and things for the ground stand on it', () => {
  const metres: Partial<Record<ThingName, [axis: 0 | 1 | 2, from: number, to: number]>> = { bus_shelter: [0, 3.4, 4.8], phone_booth: [1, 2.2, 2.5], bench: [0, 1.5, 1.9], bins: [1, 0.8, 1.25], bollard: [1, 0.7, 0.9], guard_fence: [0, 1.95, 2.1], exit_sign: [1, 3.2, 4], power_box: [1, 1.2, 1.6], crossing_shade: [1, 2.8, 3.4], neon_sign: [1, 1.2, 1.8], awning: [0, 2.2, 2.6], bike_station: [0, 1.5, 4], cart_hotteok: [1, 2.1, 2.5], ttareungi_bike: [1, 0.9, 1.3], neon_karaoke: [1, 2.5, 3.2] };
  for (const [n, [axis, from, to]] of Object.entries(metres) as [ThingName, [0 | 1 | 2, number, number]][]) { const { min, max } = KINDS[n], d = max[axis] - min[axis]; assert.ok(d >= from && d <= to, n + ' measures ' + d); }
  for (const n of names) if (KINDS[n].mount === 'ground') { const { min, solids } = KINDS[n]; assert.ok(min[1] <= 0.01 && min[1] >= -0.13, n + ' starts at ' + min[1]); assert.ok(solids.length > 0, n + ' can be walked through'); }
});
test('collision boxes stay within their models', () => {
  for (const n of names) for (const [x0, x1, y0, y1, z0, z1] of KINDS[n].solids) { const { min, max } = KINDS[n]; assert.ok(x0 < x1 && y0 < y1 && z0 < z1, n); assert.ok(x0 > min[0] - 0.06 && x1 < max[0] + 0.06 && z0 > min[2] - 0.06 && z1 < max[2] + 0.06 && y1 < max[1] + 0.06, n + ' has a box that nobody sees'); }
});
test('rooms and houses are in the budget, and their collision is small', () => {
  for (const r of ROOMS) {
    const g = gltf(file(r.id + '.room')), n = triangles(g); assert.deepEqual(g.meshes.map((m) => m.name), ['room', 'glass', 'front'], r.id); assert.ok(n > 15000 && n <= 80000, r.id + ' has ' + n); assert.ok('_LIGHT' in g.meshes[0]!.primitives[0]!.attributes, r.id + ' has no stored light');
    const c = readCollision(buffer(file(r.id + '.collision'))); assert.ok(c.indices.length / 3 < 1500, r.id); assert.ok(c.indices.every((i) => i < c.vertices.length / 3)); assert.ok(c.vertices.every(Number.isFinite));
    const { groups } = readShell(buffer(file(r.id + '.shell'))), count = (k: keyof typeof groups): number => groups[k].reduce((s, p) => s + p.geometry.index!.count / 3, 0); assert.ok(count('near') + count('detail') < 45000, r.id); assert.ok(count('mid') < 1500 && count('far') < 60, r.id); assert.ok(groups.near.some((p) => p.material === 'sign') || groups.detail.some((p) => p.material === 'sign'), r.id + ' has lost its signs');
  }
});
test('every kind stands somewhere, ids are used once, and the street is dense', () => { for (const n of names) assert.ok(STANDS.some((q) => q.model === n), n + ' stands nowhere'); assert.equal(new Set(STANDS.map((q) => q.id)).size, STANDS.length); assert.ok(STANDS.length >= 400, STANDS.length + ' things'); });
