import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import { MODELS } from '../../../src/places/chamsari_life/generated/models.ts';
import { KINDS, STANDS } from '../../../src/places/chamsari_life/sites.ts';

const root = new URL('../../../public/', import.meta.url), file = (e: AssetEntry): Buffer => readFileSync(new URL(e.url, root)), MIB = 1024 * 1024;
const entries = (JSON.parse(readFileSync(new URL('assets/landmarks/chamsari_life/manifest.json', root), 'utf8')) as { assets: (AssetEntry & { triangles: number })[] }).assets, byId = new Map(entries.map((e) => [e.id, e])), names = Object.keys(MODELS) as (keyof typeof MODELS)[];
interface Gltf { extensionsRequired: string[]; images: { mimeType: string }[]; materials: { normalTexture?: object; occlusionTexture?: object; pbrMetallicRoughness: { baseColorTexture?: object; metallicRoughnessTexture?: object } }[]; nodes: { translation?: number[]; scale?: number[]; mesh?: number }[]; meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[]; accessors: { count: number; min?: number[]; max?: number[]; normalized?: boolean; componentType: number }[] }
const gltf = (b: Buffer): Gltf => { assert.equal(b.toString('latin1', 0, 4), 'glTF'); assert.equal(b.readUInt32LE(8), b.length, 'length in the header'); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as Gltf; };
/** Corners of the model in metres. Packed positions are scaled back by their node. */
const bounds = (g: Gltf): { min: number[]; max: number[] } => {
  const node = g.nodes.find((n) => n.mesh !== undefined)!, a = g.accessors[g.meshes[node.mesh!]!.primitives[0]!.attributes.POSITION]!, unit = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType]! : 1;
  const real = (v: number[]): number[] => v.map((x, i) => (x / unit) * (node.scale?.[i] ?? 1) + (node.translation?.[i] ?? 0)); return { min: real(a.min!), max: real(a.max!) };
};

test('every file of the manifest is the one that was packed, nothing else lies beside them, and all are small', () => {
  assert.deepEqual([...byId.keys()].sort(), names.flatMap((n) => ['lod0', 'lod1'].map((l) => 'chamsari_life.' + n + '.' + l)).sort()); let sum = 0;
  assert.deepEqual(readdirSync(new URL('assets/landmarks/chamsari_life/', root)).sort(), ['manifest.json', ...entries.map((e) => e.url.split('/').at(-1)!)].sort());
  for (const e of entries) {
    const b = file(e); sum += b.length; assert.equal(b.length, e.bytes, e.id); assert.equal(createHash('sha256').update(b).digest('hex'), e.sha256, e.id); assert.ok(b.length < (e.id.endsWith('lod0') ? 2.5 * MIB : 300 * 1000), e.id + ' has ' + b.length + ' bytes');
    assert.equal(e.licence, 'project-original'); assert.equal(e.sourceUrl, null); assert.equal(e.lane, 'chamsari_life');
  }
  assert.ok(sum < 15 * MIB, 'all files together have ' + (sum / MIB).toFixed(2) + ' MiB');
});
test('models have their maps on the graphics card format and the asked number of triangles', () => {
  for (const name of names) for (const [k, lod] of ['lod0', 'lod1'].entries()) {
    const e = byId.get('chamsari_life.' + name + '.' + lod)!, g = gltf(file(e)), n = g.meshes.reduce((s, m) => s + m.primitives.reduce((c, p) => c + g.accessors[p.indices]!.count / 3, 0), 0);
    assert.equal(n, e.triangles, e.id); assert.equal(n, MODELS[name].triangles[k as 0 | 1], e.id); if (k === 0) assert.ok(n >= 7500 && n <= 20000, e.id + ' has ' + n + ' triangles'); else assert.ok(n >= 1500 && n <= 4000, e.id + ' has ' + n + ' triangles');
    for (const x of ['KHR_texture_basisu', 'EXT_meshopt_compression']) assert.ok(g.extensionsRequired.includes(x), e.id + ' lacks ' + x); assert.equal(g.images.length, 3); assert.ok(g.images.every((i) => i.mimeType === 'image/ktx2')); assert.equal(g.meshes.length, 1); assert.equal(g.meshes[0]!.primitives.length, 1, e.id + ' takes more than one draw');
    const m = g.materials[0]!; assert.ok(m.normalTexture && m.occlusionTexture && m.pbrMetallicRoughness.baseColorTexture && m.pbrMetallicRoughness.metallicRoughnessTexture, e.id + ' lacks a map');
  }
});
test('models have real size, stand on y = 0 and have their middle on the origin', () => {
  const size: Record<keyof typeof MODELS, [axis: 0 | 1 | 2, metres: number]> = { delivery_scooter: [2, 1.9], terrace_table: [0, 1.36], parasol_table: [1, 2.24], menu_board: [1, 1.1], light_sign: [1, 1.5], air_sign: [1, 2.3], vending_machine: [1, 1.83], photo_booth: [1, 2.15], ac_stack: [1, 1.9], bungeo_cart: [1, 2.15], fruit_stand: [0, 1.8] };
  for (const name of names) for (const lod of ['lod0', 'lod1']) {
    const { min, max } = bounds(gltf(file(byId.get('chamsari_life.' + name + '.' + lod)!))), d = max.map((v, i) => v - min[i]!), [axis, metres] = size[name];
    assert.ok(Math.abs(d[axis]! - metres) < metres * 0.03, name + ' ' + lod + ' measures ' + d.map((v) => v.toFixed(2)).join(' x ')); assert.ok(Math.abs(min[1]!) < 0.03, name + ' ' + lod + ' starts at ' + min[1]);
    for (const i of [0, 2]) assert.ok(Math.abs(min[i]! + max[i]!) / 2 < 0.03, name + ' ' + lod + ' is off its middle');
    if (lod === 'lod0') for (const i of [0, 1, 2] as const) { assert.ok(Math.abs(MODELS[name].min[i] - min[i]!) < 0.01, name + ' generated size'); assert.ok(Math.abs(MODELS[name].max[i] - max[i]!) < 0.01, name + ' generated size'); }
  }
});
test('every model stands somewhere, and every place has a model of its own name', () => {
  for (const n of names) assert.ok(STANDS.some((q) => q.model === n), n + ' stands nowhere'); assert.deepEqual(Object.keys(KINDS).sort(), [...names].sort()); assert.equal(new Set(STANDS.map((q) => q.id)).size, STANDS.length);
});
