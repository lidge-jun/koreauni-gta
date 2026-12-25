/** The index of a packed mesh always holds the squares in view, each once, whatever the camera did before. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Mesh, PerspectiveCamera } from 'three/webgpu';
import { Packed, PackedPlaces, sightOf } from '../../src/city/core/packed.ts';
import type { Block } from '../../src/city/core/merge.ts';
import { seeded } from '../../src/city/core/geo.ts';

/** A field of N by N squares of ten metres; square k has 1 + k % 3 triangles whose corners are numbered from 1000 * (k + 1). */
const N = 12, STEPS = [Infinity, 40];
const field = (short: boolean): { source: Uint16Array | Uint32Array; blocks: Block[] } => {
  const numbers: number[] = [], blocks: Block[] = [];
  for (let k = 0; k < N * N; k++) { const x = (k % N) * 10, z = Math.floor(k / N) * 10, count = (1 + k % 3) * 3; blocks.push({ tier: k % 5 === 0 ? 1 : 0, box: [x, 0, z, x + 10, 3, z + 10], start: numbers.length, count, id: String(k) }); for (let i = 0; i < count; i++) numbers.push((short ? 100 : 1000) * (k + 1) + i); }
  return { source: short ? Uint16Array.from(numbers) : Uint32Array.from(numbers), blocks };
};
for (const short of [true, false]) test(`squares in view are drawn once, ${short ? 'short' : 'long'} index`, () => {
  const { source, blocks } = field(short), g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
  const gone = new Set<string>(), mesh = new Mesh(g), p = new Packed(mesh, source, blocks, [0, 0, 0], (id) => gone.has(id)), camera = new PerspectiveCamera(60, 1.7, 0.1, 500), r = seeded('packed'), index = g.index!; let gpu = index.array.slice(), partial = 0, uploads = 0; index.clearUpdateRanges();
  // Only what is announced reaches the GPU, in whole steps of four bytes.
  const upload = (): void => { const list = index.updateRanges; if (!list.length) return; uploads++; let sent = 0; for (const { start, count } of list) { if (short) assert.ok(start % 2 === 0 && (count % 2 === 0 || start + count === index.array.length)); gpu.set(index.array.subarray(start, start + count), start); sent += count; } if (sent < g.drawRange.count) partial++; index.clearUpdateRanges(); };
  p.warm(); upload(); p.ready();
  for (let step = 0; step < 400; step++) {
    if (r.chance(0.1)) { const id = String(Math.floor(r() * N * N)); if (!gone.delete(id)) gone.add(id); }
    camera.position.set(60 + Math.sin(step / 60) * 50, 1.7, 60 + Math.cos(step / 45) * 50); camera.rotation.set(0, step / 25, 0); const s = sightOf(camera, STEPS, null); p.update(s, step % 4 === 0); upload();
    const drawn = mesh.visible ? [...gpu.subarray(0, g.drawRange.count)] : [], found = new Map<number, number>(); for (const v of drawn) if (v) found.set(v, (found.get(v) ?? 0) + 1); for (const n of found.values()) assert.equal(n, 1, 'a triangle is drawn twice');
    for (const b of blocks) { const first = source[b.start], there = found.has(first); if (gone.has(b.id!)) { assert.ok(!there, 'a square that was left out is still drawn'); continue; } const c = [(b.box[0] + b.box[3]) / 2, 1.5, (b.box[2] + b.box[5]) / 2], d = Math.hypot(c[0] - camera.position.x, c[2] - camera.position.z), q = camera.position.clone().set(c[0], c[1], c[2]).project(camera); if (Math.abs(q.x) < 1 && Math.abs(q.y) < 1 && q.z < 1 && q.z > -1 && d < STEPS[b.tier]) for (let i = 0; i < b.count; i++) assert.ok(found.has(source[b.start + i]), `square ${b.id} is missing at step ${step}`); }
  }
  assert.ok(partial > uploads / 2, `${partial} of ${uploads} uploads were partial`);
});

test('buffers are not marked as dynamic, which would send them whole in every frame', async () => {
  const { BoxGeometry, DynamicDrawUsage, InstancedBufferGeometry, Mesh } = await import('three/webgpu'), box = [0, 0, 0, 1, 1, 1] as const;
  const mesh = new Mesh(new BoxGeometry()); new Packed(mesh, new Uint16Array(6), [{ tier: 0, box, start: 0, count: 6 }], [0, 0, 0]); assert.notEqual(mesh.geometry.getIndex()!.usage, DynamicDrawUsage);
  const g = new InstancedBufferGeometry(); new PackedPlaces(new Mesh(g), g, new Float32Array(4), [{ tier: 0, box, start: 0, count: 1 }], [0, 0, 0]); assert.notEqual((g.getAttribute('aPlace') as { usage: number }).usage, DynamicDrawUsage);
});
