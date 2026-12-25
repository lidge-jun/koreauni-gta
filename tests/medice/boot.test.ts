/** Starts the module with the files that ship, without a browser: every place must initialise, load, unload and load again. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Object3D, PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import type { Mesh } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { AssetEntry } from '../../src/contracts/assets.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SiteMeta } from '../../src/places/medice/layout.ts';
import { createModule } from '../../src/places/medice/module.ts';
import { world } from '../world/load.ts';

const PUBLIC = new URL('../../public/', import.meta.url), entries = JSON.parse(readFileSync(new URL('assets/medice/manifest.json', PUBLIC), 'utf8')) as AssetEntry[], byId = new Map(entries.map((e) => [e.id, e]));
const bytes = (e: AssetEntry): Buffer => readFileSync(new URL(e.url, PUBLIC)), metas = entries.filter((e) => e.id.endsWith('.site')).map((e) => JSON.parse(bytes(e).toString('utf8')) as SiteMeta);
const context = new Proxy({}, { get: () => () => undefined, set: () => true });
Object.assign(globalThis, { self: globalThis, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });

function start() {
  const places: PlaceDefinition[] = [], statics = new Map<string, number>(), scene = new Scene(), missing: string[] = [];
  const load = async (id: string): Promise<unknown> => {
    const e = byId.get(id); if (!e) { missing.push(id); throw new Error('asset ' + id + ' is not in the manifest'); }
    const b = bytes(e); assert.equal(b.length, e.bytes, id);
    if (e.type === 'json') return JSON.parse(b.toString('utf8'));
    if (e.type === 'glb') return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
    return new Texture();
  };
  const s = {
    world, scene, camera: new PerspectiveCamera(), assets: { all: () => entries, has: (id: string) => byId.has(id), entry: (id: string) => byId.get(id), load, release: () => undefined },
    physics: { addStatic: (owner: string, c: { indices: Uint32Array; vertices: Float32Array }) => { assert.ok(c.indices.length > 0 && c.vertices.every(Number.isFinite), owner); statics.set(owner, (statics.get(owner) ?? 0) + 1); return 1; }, removeOwner: (o: string) => { statics.delete(o); } },
    places: { register: (p: PlaceDefinition) => { places.push(p); } }, entities: { playerId: 1, get: () => null, query: () => 0 }, environment: { night: 0, wetness: 0, clockMinutes: 600 },
    quality: { current: { lod0Distance: 60, lod1Distance: 160 } }, random: () => () => 0.5,
  } as unknown as Services;
  return { module: createModule(s), places, statics, scene, missing };
}
const names = (o: Object3D): string[] => { const out: string[] = []; o.traverse((m) => { if ((m as Mesh).isMesh) out.push(m.name); }); return out; };

test('the module starts with exactly the places that the manifest ships', async () => {
  const g = start(); await g.module.init(); assert.ok(metas.length > 0); assert.deepEqual(g.places.map((p) => p.id).sort(), metas.map((m) => m.id).sort()); assert.deepEqual(g.missing, []); g.module.dispose();
});
for (const m of metas) test('initialises, loads and unloads ' + m.id, async () => {
  const g = start(); await g.module.init(); const p = g.places.find((q) => q.id === m.id)!, root = g.scene.children.find((c) => c.name === m.id)!, far = names(root); assert.ok(far.length > 0, 'nothing to see from far away');
  for (const n of far) assert.ok(!/^(int|lob|ice|door)/.test(n), 'indoor part ' + n + ' in the far model');
  for (let round = 0; round < 2; round++) {
    await p.load('exterior'); assert.ok((g.statics.get(m.id) ?? 0) > 0, 'no collision'); if (m.files.interior) { await p.load('interior'); assert.ok(names(root).some((n) => /^int/.test(n)), 'no interior'); }
    if (m.files.interior) p.unload('interior'); p.unload('exterior'); assert.equal(g.statics.has(m.id), false); assert.deepEqual(names(root), far);
  }
  assert.deepEqual(g.missing, []); g.module.dispose();
});
test('a shipped place has its light and its pictures of the rooms', () => {
  for (const m of metas) { const need = [m.files.near + '.ao', m.files.near + '.night', ...(m.files.interior ? [m.files.interior + '.light', ...Object.keys(m.probes ?? {}).map((n) => m.files.interior + '.' + n)] : [])]; for (const id of need) assert.ok(byId.has(id), id); if (m.files.interior) assert.ok(Object.keys(m.probes ?? {}).length > 0, m.id); }
});
