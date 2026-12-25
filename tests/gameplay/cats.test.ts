/** The bodies of the street cats: paws on the ground at every gait, less hair far away, five coats that differ. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Mesh } from 'three/webgpu';
import type { BufferAttribute, Object3D } from 'three/webgpu';
import { CatBody, catSkins } from '../../src/gameplay/sandbox/cat_model.ts';

const COATS = ['orange', 'grey', 'tuxedo', 'calico', 'black'] as const, skins = catSkins();
const shown = (o: Object3D): boolean => { for (let q: Object3D | null = o; q; q = q.parent) if (!q.visible) return false; return true; };
/** What is drawn of the cat: its box in metres and its triangles. */
const drawn = (cat: CatBody): { box: Box3; triangles: number } => {
  cat.root.updateMatrixWorld(true); const box = new Box3(); let triangles = 0;
  cat.root.traverse((o) => { if (!(o instanceof Mesh) || !shown(o)) return; box.expandByObject(o, true); const g = o.geometry, all = g.getIndex()?.count ?? g.getAttribute('position').count; triangles += Math.min(all, g.drawRange.count) / 3; }); return { box, triangles };
};

test('a cat has the size of a cat and keeps its paws on the ground from sitting to running', () => {
  for (const [speed, happy] of [[0, 0], [0, 1], [0.6, 0], [1.5, 0], [4, 0]] as const) {
    const cat = new CatBody('orange', skins); cat.root.visible = true; let low = 9, sunk = 0;
    for (let i = 0; i < 90; i++) { cat.pose({ speed, happy, time: i / 60, dt: 1 / 60, distance: 2 }); if (i < 40 || i % 3) continue; const { box } = drawn(cat); low = Math.min(low, box.min.y); sunk = Math.min(sunk, box.min.y); const h = box.max.y - box.min.y, l = box.max.z - box.min.z; assert.ok(h > 0.2 && h < 0.6, `${speed} m/s: ${h.toFixed(2)} m high`); assert.ok(l > 0.15 && l < 1, `${speed} m/s: ${l.toFixed(2)} m long`); }
    assert.ok(sunk > -0.03, `${speed} m/s: ${(-sunk).toFixed(3)} m under the ground`); assert.ok(low < 0.03, `${speed} m/s: never closer to the ground than ${low.toFixed(3)} m`);
  }
});
test('hair is drawn in layers near by and costs little far away', () => {
  const cat = new CatBody('calico', skins); cat.root.visible = true; const at = (distance: number): number => { cat.pose({ speed: 0, happy: 0, time: 0, dt: 1 / 60, distance }); return drawn(cat).triangles; };
  const near = at(2), street = at(15), far = at(60); assert.ok(near > street && street > far, `${near} ${street} ${far}`); assert.ok(far < near / 3, `${far} of ${near} triangles far away`);
});
test('every coat has colours of its own', () => {
  const mean = COATS.map((c) => { const cat = new CatBody(c, skins), sum = [0, 0, 0]; let n = 0; cat.root.traverse((o) => { const a = o instanceof Mesh ? (o.geometry.getAttribute('color') as BufferAttribute | undefined) : undefined; if (!a) return; for (let i = 0; i < a.count; i++) { sum[0]! += a.getX(i); sum[1]! += a.getY(i); sum[2]! += a.getZ(i); n++; } }); assert.ok(n > 0, c); return sum.map((v) => v / n); });
  for (let i = 0; i < mean.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(...mean[i]!.map((v, k) => v - mean[j]![k]!)) > 0.03, `${COATS[i]} looks like ${COATS[j]}`);
});
