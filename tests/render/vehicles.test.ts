/** Parts of vehicles that look alike to a shader wear one material, and each still gets its own measures and pictures. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshPhysicalNodeMaterial, NearestFilter, Scene, StorageBufferAttribute, Texture, Vector3 } from 'three/webgpu';
import type { MeshStandardNodeMaterial, Node } from 'three/webgpu';
import { ShadowMesh } from '../../src/actors/shadow_mesh.ts';
import { CAR_REC, vehicleMaterial } from '../../src/actors/vehicle_material.ts';
import type { Bucket, VehicleModel } from '../../src/actors/vehicle_model.ts';

const record = (): StorageBufferAttribute => new StorageBufferAttribute(new Float32Array(CAR_REC * 4), 4);
const bucket = (o: Partial<Bucket> = {}): Bucket => {
  const g = new InstancedBufferGeometry(); for (const [n, size] of [['position', 3], ['normal', 3], ['uv', 2], ['aPivot', 3]] as const) g.setAttribute(n, new BufferAttribute(new Float32Array(size * 3), size)); for (const n of ['aPart', 'aBase', 'aSurface']) g.setAttribute(n, new BufferAttribute(new Uint8Array(12), 4, n !== 'aPart')); g.setAttribute('aSlot', new InstancedBufferAttribute(new Uint32Array(2), 1)); g.setIndex([0, 1, 2]);
  return { geometry: g, map: null, normalMap: null, surfaceMap: null, glass: false, coat: false, triangles: 1, ...o };
};
const car = (radius: number, base: number, frontSignals = false): VehicleModel => ({ wheelRadius: radius, wheelBase: base, fork: { pivot: new Vector3(0, radius, 1), axis: new Vector3(0, 1, 0) }, steering: { pivot: new Vector3(radius, 1, 0), axis: new Vector3(0, 0, 1) }, spots: { frontSignals } }) as unknown as VehicleModel;
interface Asks { isUniformNode?: boolean; isTextureNode?: boolean; value: unknown; update?(e: { object: Mesh }): void; updateType?: string }
const asking = (m: MeshStandardNodeMaterial): Asks[] => { const l = new Set<Asks>(); for (const n of [m.colorNode, m.roughnessNode, m.emissiveNode, m.normalNode]) (n as Node | null)?.traverse((q) => { const a = q as unknown as Asks; if ((a.isUniformNode || a.isTextureNode) && a.updateType === 'object') l.add(a); }); return [...l]; };
const valuesFor = (m: MeshStandardNodeMaterial, object: Mesh): unknown[] => asking(m).map((n) => { n.update!({ object }); return n.value; });

test('the same part of another vehicle wears the same material', () => {
  const r = record(), pictures = (): Partial<Bucket> => ({ map: new Texture(), surfaceMap: new Texture(), normalMap: new Texture(), coat: true }), all = [car(0.3, 2.6), car(0.34, 2.9), car(0.5, 6, true)].map((m) => vehicleMaterial(r, m, bucket(pictures()), 0, false)); assert.equal(new Set(all).size, 1); assert.ok(all[0] instanceof MeshPhysicalNodeMaterial);
  assert.notEqual(vehicleMaterial(record(), car(0.3, 2.6), bucket(pictures()), 0, false), all[0], 'other traffic reads other records');
});
test('parts whose shaders differ keep materials of their own', () => {
  const r = record(), m = car(0.3, 2.6), map = new Texture(), rough = new Texture(); rough.minFilter = rough.magFilter = NearestFilter;
  const kinds = [vehicleMaterial(r, m, bucket(), 0, false), vehicleMaterial(r, m, bucket(), 1, false), vehicleMaterial(r, m, bucket(), 2, true), vehicleMaterial(r, m, bucket({ glass: true }), 0, false), vehicleMaterial(r, m, bucket({ coat: true }), 0, false), vehicleMaterial(r, m, bucket({ map }), 0, false), vehicleMaterial(r, m, bucket({ map: rough }), 0, false), vehicleMaterial(r, m, bucket({ surfaceMap: map }), 0, false), vehicleMaterial(r, m, bucket({ normalMap: map }), 0, false)]; assert.equal(new Set(kinds).size, kinds.length);
  assert.equal(vehicleMaterial(r, m, bucket({ coat: true }), 2, true), kinds[2], 'far away the clear coat is left out'); assert.ok(kinds[3]!.transparent && !kinds[0]!.transparent);
});
test('each vehicle is drawn with its own wheels, blinkers and pictures', () => {
  const r = record(), [a, b] = [bucket({ map: new Texture(), surfaceMap: new Texture() }), bucket({ map: new Texture(), surfaceMap: new Texture() })], m = vehicleMaterial(r, car(0.3, 2.6), a, 0, false); assert.equal(vehicleMaterial(r, car(0.5, 6, true), b, 0, false), m); const [one, two] = [new Mesh(a.geometry, m), new Mesh(b.geometry, m)];
  for (let i = 0; i < 2; i++) { const x = valuesFor(m, one), y = valuesFor(m, two); assert.ok([0.3, 1.3, 1, a.map, a.surfaceMap].every((v) => x.includes(v)), 'first'); assert.ok([0.5, 3, 0, b.map, b.surfaceMap].every((v) => y.includes(v)), 'second'); assert.ok(!y.includes(a.map) && !x.includes(b.map)); }
});
test('the shadow of a vehicle turns its wheels around the same places as the vehicle', () => {
  const r = record(), scene = new Scene(), [a, b] = [bucket(), bucket()], m = vehicleMaterial(r, car(0.3, 2.6), a, 0, false); vehicleMaterial(r, car(0.5, 6), b, 0, false); const shadow = new ShadowMesh(b.geometry, m, 'bus', scene); assert.notEqual(shadow.mesh.geometry, b.geometry); assert.deepEqual(valuesFor(m, shadow.mesh), valuesFor(m, new Mesh(b.geometry, m))); assert.ok(valuesFor(m, shadow.mesh).includes(0.5));
});
test('a material that was thrown away is not handed out again', () => {
  const r = record(), m = car(0.3, 2.6), first = vehicleMaterial(r, m, bucket(), 0, false); first.dispose(); first.dispose(); const next = vehicleMaterial(r, m, bucket(), 0, false); assert.notEqual(next, first); first.dispose(); assert.equal(vehicleMaterial(r, m, bucket(), 0, false), next);
});
