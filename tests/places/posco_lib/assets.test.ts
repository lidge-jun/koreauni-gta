import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Group, Mesh, BoxGeometry, MeshBasicMaterial } from 'three/webgpu';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import { createLandmark, distanceTo, pickLevel, toGame, toLocal } from '../../../src/places/posco_lib/landmark.ts';
import type { Library } from '../../../src/places/posco_lib/materials.ts';
import { site as library } from '../../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../../src/places/posco_lib/generated/lg_posco.ts';
import { readAssets } from '../../../vite.config.ts';

const root = new URL('../../../', import.meta.url).pathname, OUTER = ['rock', 'ashlar', 'relief', 'glass', 'clear', 'metal', 'hedge', 'print', 'lamp', 'paint'];
const ROOMS = ['marbler', 'marblec', 'wood', 'carpet', 'ceil', 'books', 'print', 'leaf', 'cloth', 'paint', 'lamp', 'lampw', 'glow', 'pane', 'clear', 'metal'];
const mine = (list: AssetEntry[]): AssetEntry[] => list.filter((a) => a.lane === 'posco_lib');
interface Doc { nodes: { name: string }[]; materials: { name: string }[]; accessors: { count: number }[]; meshes: { primitives: { indices: number; material: number }[] }[] }
const glb = (place: string, part: string): { doc: Doc; triangles: number; slots: string[] } => {
  const b = readFileSync(root + 'public/assets/landmarks/posco_lib/' + place + '/' + part + '.glb'), doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Doc, prims = doc.meshes.flatMap((m) => m.primitives);
  return { doc, triangles: prims.reduce((n, p) => n + doc.accessors[p.indices]!.count / 3, 0), slots: [...new Set(prims.map((p) => doc.materials[p.material]!.name))] };
};

test('the manifest passes the checks of the local build, and this lane those of the public build', () => {
  const all = mine(readAssets(root, false));
  assert.equal(all.length, 31);
  assert.ok(all.every((a) => a.licence === 'project-original'));
  // Entries of other lanes and of the map may be private; none of the complaints may be about this lane.
  try { readAssets(root, true); } catch (e) { assert.ok(!String(e).includes('posco_lib'), String(e)); }
  const listed = new Set(all.map((a) => a.url));
  for (const f of ['shared', 'lg_posco', 'central_library'].flatMap((d) => readdirSync(root + 'public/assets/landmarks/posco_lib/' + d).map((n) => 'assets/landmarks/posco_lib/' + d + '/' + n))) assert.ok(listed.has(f), f + ' is not in the manifest');
  assert.ok(all.reduce((n, a) => n + a.bytes, 0) < 24e6);
});
test('models keep to their budgets and use known materials', () => {
  for (const p of ['lg_posco', 'central_library']) {
    const [near, middle, far, rooms] = ['lod0', 'lod1', 'lod2', 'interior'].map((n) => glb(p, n)) as [ReturnType<typeof glb>, ReturnType<typeof glb>, ReturnType<typeof glb>, ReturnType<typeof glb>];
    assert.ok(near.triangles + rooms.triangles <= 45000, p + ' near ' + (near.triangles + rooms.triangles));
    assert.ok(middle.triangles <= 14000, p + ' middle ' + middle.triangles);
    assert.ok(far.triangles <= 3000 && far.slots.length <= 4, p + ' far ' + far.triangles + ' ' + far.slots.join());
    for (const m of [near, middle, far]) assert.ok(m.slots.every((s) => OUTER.includes(s)), p + ' ' + m.slots.join());
    assert.ok(rooms.slots.every((s) => ROOMS.includes(s)), p + ' ' + rooms.slots.join());
    for (const n of ['rooms', 'doorL', 'doorR']) assert.ok(rooms.doc.nodes.some((q) => q.name === n), p + ' has no node ' + n);
    for (const m of [near, middle]) assert.ok(m.doc.nodes.some((q) => q.name === 'closed'));
    const c = readFileSync(root + 'public/assets/landmarks/posco_lib/' + p + '/collision.bin'); assert.ok(c.readUInt32LE(4) <= 4000);
  }
});
test('frames stand on the outlines of the map', () => {
  const world = JSON.parse(readFileSync(root + 'public/data/world.json', 'utf8')) as { buildings: { id: string; ring: [number, number][] }[] };
  for (const s of [posco, library]) {
    // The outline is not quite square, so its far corners stand up to 0.6 m off the straight walls.
    const ring = world.buildings.find((b) => b.id === s.buildingIds[0])!.ring.map(([x, z]) => toLocal(s, x, z)), [x0, x1, z0] = s.footprint as [number, number, number, number];
    assert.ok(Math.abs(Math.min(...ring.map((p) => p[0])) - x0) < 0.8 && Math.abs(Math.max(...ring.map((p) => p[0])) - x1) < 0.8, s.id + ' sides');
    assert.ok(Math.abs(Math.max(...ring.map((p) => p[1]))) < 0.2 && Math.min(...ring.map((p) => p[1])) - z0 > -1, s.id + ' front and rear');
    const [x, z] = toGame(s, 0, 60); assert.ok(Math.abs(distanceTo(s, x, z) - (60 - s.footprint[3]!)) < 1e-6);
  }
  assert.equal(pickLevel(2, 54), 0); assert.equal(pickLevel(0, 66), 0); assert.equal(pickLevel(0, 68), 1); assert.equal(pickLevel(1, 181), 1); assert.equal(pickLevel(1, 183), 2);
});
test('models come and go with the camera, the far one throws no shadow', async () => {
  const scene = new Group(), released: string[] = [], skin = new MeshBasicMaterial(), settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  const make = (): Group => { const g = new Group(); for (const n of ['shell', 'closed', 'doorL', 'doorR']) { const m = new Mesh(new BoxGeometry(), skin); m.name = n; g.add(m); } return g; };
  const lib = { outer: () => skin, rooms: async () => ({ get: () => skin, dispose() {} }), dispose() {} } as unknown as Library;
  const s = { scene, assets: { load: async () => ({ scene: make() }), release: (id: string) => { released.push(id); } }, physics: { addStatic: () => 1, removeOwner() {} }, entities: { query: () => 0, get: () => null } } as unknown as Services;
  const l = createLandmark(s, lib, posco), stand = async (d: number): Promise<void> => { const [x, z] = toGame(posco, 0, posco.footprint[3]! + d); l.update(x, z, 0); await settle(); await settle(); l.update(x, z, 0); };
  await stand(400); assert.deepEqual(l.state().shown, ['lod2']);
  const shadows = (part: string): boolean[] => { const out: boolean[] = []; scene.getObjectByName('posco_lib.lg_posco.' + part)!.traverse((o) => { if (o instanceof Mesh) out.push(o.castShadow); }); return out; };
  assert.ok(shadows('lod2').every((q) => !q));
  await stand(120); assert.deepEqual(l.state().shown, ['lod1']);
  await stand(10); assert.deepEqual(l.state().shown, ['lod0', 'interior']); assert.ok(shadows('lod0').some((q) => q));
  assert.equal(scene.getObjectByName('posco_lib.lg_posco.lod0')!.getObjectByName('closed')!.visible, false);
  await stand(400); assert.deepEqual(l.state().loaded, ['lod2']);
  assert.deepEqual(released.sort(), ['interior', 'lod0', 'lod1'].map((p) => 'posco_lib.lg_posco.' + p));
  l.dispose(); await settle(); assert.equal(scene.children.length, 0);
});
