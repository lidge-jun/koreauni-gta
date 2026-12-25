import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import { MODELS } from '../../../src/places/beophu_district/generated/models.ts';
import { HOUSES, readCollision } from '../../../src/places/beophu_district/houses.ts';
import { HOUSE_IDS, STANDS } from '../../../src/places/beophu_district/sites.ts';
import { TRIPO } from '../../../src/places/beophu_district/street.ts';
import { merged } from './wiring.mjs';

const dir = new URL('../../../public/assets/landmarks/beophu_district/', import.meta.url), read = (n: string): Buffer => readFileSync(new URL(n, dir)), MIB = 1024 * 1024;
const entries = (JSON.parse(read('manifest.json').toString()) as { assets: (AssetEntry & { triangles?: number })[] }).assets, of = (n: string): AssetEntry & { triangles?: number } => entries.find((e) => e.id === 'beophu_district.' + n)!;
interface Gltf { extensionsRequired?: string[]; nodes: { name?: string }[]; materials: { name: string }[]; meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[] }
const gltf = (n: string): Gltf => { const b = read(n); assert.equal(b.toString('latin1', 0, 4), 'glTF'); assert.equal(b.readUInt32LE(8), b.length); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as Gltf; };

test('the manifest lists exactly the files that lie there, with their real size and hash', () => {
  assert.deepEqual(readdirSync(dir).filter((f) => !f.startsWith('.')).sort(), ['manifest.json', ...entries.map((e) => e.url.split('/').at(-1)!)].sort());
  for (const e of entries) { const b = read(e.url.split('/').at(-1)!); assert.equal(b.length, e.bytes, e.id); assert.equal(createHash('sha256').update(b).digest('hex'), e.sha256, e.id); assert.equal(e.lane, 'beophu_district'); assert.equal(e.licence, 'project-original'); }
});
test('every file stays below 20 MiB and the whole district stays within budget', () => { for (const e of entries) assert.ok(e.bytes < 20 * MIB, e.id); const sum = entries.reduce((n, e) => n + e.bytes, 0); assert.ok(sum < 22 * MIB, (sum / MIB).toFixed(2) + ' MiB'); });
test('houses, kit and Tripo Wave 2 props keep to their budgets and formats', () => {
  for (const [n, most] of [['kit_base', 60000], ['kit_detail', 60000], ['cafe_shell', 24000], ['cafe_rooms', 24000], ['cafe_far', 3000], ['diner_shell', 24000], ['diner_rooms', 24000], ['diner_far', 3000]] as const) { const t = of(n).triangles!; assert.ok(t > 0 && t <= most, n + ' has ' + t); }
  for (const [model, spec] of Object.entries(TRIPO)) {
    assert.ok(spec.gone <= 160, model + ' culls beyond 160 m');
    const a = of(spec.asset + '.lod0'), b = of(spec.asset + '.lod1');
    assert.ok(a && b, model + ' missing lods in manifest');
    assert.ok(a.triangles! <= 50000 && b.triangles! <= 16000 && b.triangles! < a.triangles!, model + ' tris');
    for (const l of [0, 1]) {
      const g = gltf(spec.asset + '.lod' + l + '.glb');
      assert.ok(g.extensionsRequired?.includes('EXT_meshopt_compression'), spec.asset + ' lod' + l + ' lacks meshopt');
      assert.ok(g.extensionsRequired?.includes('KHR_texture_basisu'), spec.asset + ' lod' + l + ' lacks ktx2');
    }
  }
});
test('every surface of the two rooms has a second set of coordinates for its light map', () => {
  for (const h of HOUSES) { const g = gltf(h.key + '_rooms.glb'); assert.ok(g.nodes.some((n) => n.name === 'rooms')); for (const m of g.meshes) for (const p of m.primitives) assert.ok('TEXCOORD_1' in p.attributes, h.key); const b = read(h.key + '_light.webp'); assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP'); }
  assert.deepEqual(gltf('diner_rooms.glb').nodes.map((n) => n.name).filter((n) => n?.startsWith('leaf_')).sort(), ['leaf_left', 'leaf_right']);
});
test('collision files are whole and every corner index exists', () => { for (const h of HOUSES) { const b = read(h.key + '_collision.bin'), c = readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); assert.ok(c.indices.length > 300); assert.ok(c.vertices.every(Number.isFinite)); assert.ok(c.indices.every((i) => i < c.vertices.length / 3)); } });
test('every model stands somewhere, every place has a model and a name of its own', () => { for (const m of Object.keys(MODELS)) assert.ok(STANDS.some((q) => q.model === m), m + ' stands nowhere'); assert.ok(STANDS.every((q) => q.model in MODELS)); assert.equal(new Set(STANDS.map((q) => q.id)).size, STANDS.length); });
test('the patch for the shared files fits and registers the module, both houses and the names of their rooms', () => {
  const m = merged(), modules = m.get('src/app/modules.ts')!, place = m.get('src/contracts/place.ts')!, halls = m.get('src/ui/halls.ts')!; assert.match(modules, /places\/beophu_district\/module\.ts/); assert.match(modules, /MODULES[^;]*campusGates[^;]*beophuDistrict/); for (const id of Object.values(HOUSE_IDS)) { assert.ok(place.includes("'" + id + "'"), id); assert.ok(halls.includes(id), id); }
  for (const h of HOUSES) { assert.ok(halls.includes(h.label)); const rooms = halls.match(new RegExp('\\n  ' + h.id + ': \\{([^}]*)\\}'))![1]!; for (const f of h.floors) assert.match(rooms, new RegExp('\\b' + f.id + ':'), h.id + ' ' + f.id); }
});
