import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import { MODELS } from '../../../src/places/tripo_heroes/generated/models.ts';
import { STANDS } from '../../../src/places/tripo_heroes/sites.ts';
import { readCollision } from '../../../src/places/tripo_heroes/stand.ts';

const root = new URL('../../../public/', import.meta.url), file = (e: AssetEntry): Buffer => readFileSync(new URL(e.url, root));
const entries = (JSON.parse(readFileSync(new URL('assets/landmarks/tripo_heroes/manifest.json', root), 'utf8')) as { assets: (AssetEntry & { triangles?: number })[] }).assets, byId = new Map(entries.map((e) => [e.id, e]));
interface Gltf { extensionsRequired: string[]; images: { mimeType: string }[]; materials: { normalTexture?: object; occlusionTexture?: object; pbrMetallicRoughness: { baseColorTexture?: object; metallicRoughnessTexture?: object } }[]; nodes: { translation?: number[]; scale?: number[]; mesh?: number }[]; meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[]; accessors: { count: number; min?: number[]; max?: number[]; normalized?: boolean; componentType: number }[] }
const gltf = (b: Buffer): Gltf => { assert.equal(b.toString('latin1', 0, 4), 'glTF'); assert.equal(b.readUInt32LE(8), b.length, 'length in the header'); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as Gltf; };
/** Corners of the model in metres. Packed positions are scaled back by their node. */
const bounds = (g: Gltf): { min: number[]; max: number[] } => {
  const node = g.nodes.find((n) => n.mesh !== undefined)!, a = g.accessors[g.meshes[node.mesh!]!.primitives[0]!.attributes.POSITION]!, unit = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType]! : 1;
  const real = (v: number[]): number[] => v.map((x, i) => (x / unit) * (node.scale?.[i] ?? 1) + (node.translation?.[i] ?? 0)); return { min: real(a.min!), max: real(a.max!) };
};
const STATIC = ['ku_tiger_statue', 'ku_squirrel_statue', 'korean_pojangmacha', 'inchon_statue', 'kubs_elephant', 'grand_piano'];

test('every file of the manifest is the one that was packed, and small enough', () => {
  assert.deepEqual([...new Set(entries.map((e) => e.id.split('.')[1]))].sort(), [...STATIC].sort());
  for (const e of entries) {
    const b = file(e); assert.equal(b.length, e.bytes, e.id); assert.equal(createHash('sha256').update(b).digest('hex'), e.sha256, e.id); assert.ok(b.length < 4 * 1024 * 1024, e.id + ' has ' + b.length + ' bytes');
    assert.equal(e.licence, 'project-original'); assert.equal(e.sourceUrl, null); assert.equal(e.lane, 'tripo_heroes');
  }
});
test('models have their maps on the graphics card format and the asked number of triangles', () => {
  for (const name of STATIC) for (const lod of ['lod0', 'lod1']) {
    const e = byId.get('tripo_heroes.' + name + '.' + lod)!, g = gltf(file(e)), n = g.meshes.reduce((s, m) => s + m.primitives.reduce((k, p) => k + g.accessors[p.indices]!.count / 3, 0), 0);
    assert.equal(n, e.triangles, e.id); if (lod === 'lod0') assert.ok(n >= 20000 && n <= 60000, e.id + ' has ' + n + ' triangles'); else assert.ok(n <= 6000, e.id + ' has ' + n + ' triangles');
    for (const x of ['KHR_texture_basisu', 'EXT_meshopt_compression']) assert.ok(g.extensionsRequired.includes(x), e.id + ' lacks ' + x); assert.equal(g.images.length, 3); assert.ok(g.images.every((i) => i.mimeType === 'image/ktx2'));
    const m = g.materials[0]!; assert.ok(m.normalTexture && m.occlusionTexture && m.pbrMetallicRoughness.baseColorTexture && m.pbrMetallicRoughness.metallicRoughnessTexture, e.id + ' lacks a map');
  }
});
test('models have real size, stand on y = 0 and have their middle on the origin', () => {
  const size: Record<string, [axis: 0 | 1 | 2 | 'long', metres: number]> = { ku_tiger_statue: [0, 5.5], ku_squirrel_statue: ['long', 0.62], korean_pojangmacha: [1, 2.35], inchon_statue: [1, 3], kubs_elephant: ['long', 2.7], grand_piano: [0, 1.55] };
  for (const name of STATIC) for (const lod of ['lod0', 'lod1']) {
    const { min, max } = bounds(gltf(file(byId.get('tripo_heroes.' + name + '.' + lod)!))), d = max.map((v, i) => v - min[i]!), [axis, metres] = size[name]!, is = axis === 'long' ? Math.max(d[0]!, d[2]!) : d[axis]!;
    assert.ok(Math.abs(is - metres) < metres * 0.02, name + ' ' + lod + ' measures ' + d.map((v) => v.toFixed(2)).join(' x ')); assert.ok(Math.abs(min[1]!) < 0.03, name + ' ' + lod + ' starts at ' + min[1]);
    for (const i of [0, 2]) assert.ok(Math.abs(min[i]! + max[i]!) / 2 < d[i]! * 0.02, name + ' ' + lod + ' is off its middle');
    if (name in MODELS && lod === 'lod0') { const m = MODELS[name as keyof typeof MODELS]; for (const i of [0, 1, 2]) { assert.ok(Math.abs(m.min[i]! - min[i]!) < 0.01, name + ' generated size'); assert.ok(Math.abs(m.max[i]! - max[i]!) < 0.01, name + ' generated size'); } }
  }
});
test('the collision mesh of the tiger encloses the model', () => {
  const b = file(byId.get('tripo_heroes.ku_tiger_statue.collision')!), { vertices: v, indices } = readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), { min, max } = MODELS.ku_tiger_statue;
  assert.ok(indices.length / 3 <= 1500 && indices.every((i) => i < v.length / 3)); for (const k of [0, 1, 2]) { let lo = 9, hi = -9; for (let i = k; i < v.length; i += 3) { lo = Math.min(lo, v[i]!); hi = Math.max(hi, v[i]!); } assert.ok(Math.abs(lo - min[k]!) < 0.12 && Math.abs(hi - max[k]!) < 0.12, 'axis ' + k + ': ' + lo + ' to ' + hi); }
  for (const q of STANDS) if (q.solids === null) assert.ok(byId.has('tripo_heroes.' + q.model + '.collision'));
});
