import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PointLight, Texture } from 'three/webgpu';
import type { Services } from '../../../src/contracts/loop.ts';
import { SLACK, WARM } from '../../../src/places/chamsari_life/crowd.ts';
import { LAMPS } from '../../../src/places/chamsari_life/lamps.ts';
import { markGlow } from '../../../src/places/chamsari_life/materials.ts';
import { createModule } from '../../../src/places/chamsari_life/module.ts';
import { KINDS, STANDS } from '../../../src/places/chamsari_life/sites.ts';

/** The module with stand-ins for the models, because Node cannot unpack their pictures. */
const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 1)); };
async function start(broken = '') {
  const loads: string[] = [], released: string[] = [], scene = new Group(), eye = { x: 9000, y: 0, z: 0 }, env = { night: 0, wetness: 0 }, solids: string[] = [], disposed = { n: 0 };
  const load = async (id: string): Promise<unknown> => { loads.push(id); if (id === broken) throw new Error('no such file'); const map = new Texture(), g = new Group(); map.addEventListener('dispose', () => { disposed.n++; }); g.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map }))); return { scene: g }; };
  const s = { scene, assets: { load, release: (id: string) => released.push(id) }, camera: { position: eye }, environment: env, world: { ground: () => ({ y: 10 }), terrainHeight: () => 10 }, physics: { addStatic: (o: string) => solids.push(o), removeOwner: (o: string) => { for (let i = solids.length - 1; i >= 0; i--) if (solids[i] === o) solids.splice(i, 1); } } } as unknown as Services;
  const module = createModule(s); await module.init(); const ctx = { frameDt: 1 / 60, alpha: 0, tick: 0 }, tick = (): void => { module.frame!.stream!(ctx); module.frame!.animate!(ctx); }, go = async (x: number, z: number): Promise<void> => { eye.x = x; eye.z = z; tick(); await settle(); for (let i = 0; i < WARM + 2; i++) tick(); };
  const crowds = (): InstancedMesh[] => scene.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh), lights: PointLight[] = []; scene.traverse((o) => { if (o instanceof PointLight) lights.push(o); });
  return { module, eye, scene, loads, released, solids, env, disposed, tick, go, crowds, lights, shown: () => crowds().filter((c) => c.visible) };
}

test('everything is solid from the start while no file is asked for, and all of it goes again', async () => {
  const g = await start(); g.tick(); assert.equal(g.solids.length, STANDS.length); assert.equal(g.loads.length, 0); assert.equal(g.lights.length, LAMPS); g.module.dispose(); assert.equal(g.solids.length, 0); assert.equal(g.scene.children.length, 0);
});
test('one draw for each model and distance, one file however many stand there, nearest ones in the fine version', async () => {
  const g = await start(); for (const q of STANDS) { await g.go(q.x + 1, q.z); const fine = g.shown().find((c) => c.name === 'chamsari_life.' + q.model + '.lod0'); assert.ok(fine && fine.count > 0, q.id + ' is not shown in the fine version'); assert.ok(g.shown().length <= Object.keys(KINDS).length * 2);
    // Each thing within sight is drawn exactly once.
    for (const m of new Set(STANDS.map((o) => o.model))) { const n = STANDS.filter((o) => o.model === m && Math.hypot(o.x - q.x - 1, o.z - q.z) < KINDS[m].gone).length, drawn = g.shown().filter((c) => c.name.startsWith('chamsari_life.' + m + '.')).reduce((k, c) => k + c.count, 0); assert.ok(drawn >= n && drawn <= STANDS.filter((o) => o.model === m && Math.hypot(o.x - q.x - 1, o.z - q.z) < KINDS[m].gone + SLACK).length, m + ' near ' + q.id + ': ' + drawn + ' of ' + n); } }
  const at = new Matrix4(), q = STANDS.find((o) => o.model === 'air_sign')!; await g.go(q.x, q.z); const c = g.shown().find((o) => o.name.endsWith('air_sign.lod0'))!; let hit = false; for (let i = 0; i < c.count; i++) { c.getMatrixAt(i, at); if (Math.abs(at.elements[12]! - q.x) < 1e-3 && Math.abs(at.elements[14]! - q.z) < 1e-3) hit = true; } assert.ok(hit, 'the sign stands somewhere else'); g.module.dispose(); await settle();
  assert.equal(g.released.length, g.loads.length); assert.equal(g.disposed.n, g.loads.length);
});
test('the plain model stays until the fine one has been drawn for a while', async () => {
  const g = await start(), q = STANDS.find((o) => o.model === 'bungeo_cart')!, count = (lod: string): number => g.shown().find((c) => c.name === 'chamsari_life.bungeo_cart.' + lod)?.count ?? 0;
  await g.go(q.x + 100, q.z); assert.equal(count('lod0'), 0); const all = count('lod1'); assert.ok(all > 0); g.eye.x = q.x + 3; g.tick(); await settle(); g.tick(); assert.equal(count('lod0'), 1); assert.equal(count('lod1'), all, 'gone before the fine one is ready'); assert.equal(g.shown().find((c) => c.name.endsWith('bungeo_cart.lod0'))!.frustumCulled, false);
  for (let i = 0; i < WARM; i++) g.tick(); assert.equal(count('lod0'), 1); assert.equal(count('lod1'), all - 1); assert.equal(g.shown().find((c) => c.name.endsWith('bungeo_cart.lod0'))!.frustumCulled, true); g.module.dispose();
});
test('models leave memory with the camera and come back', async () => {
  const g = await start(), q = STANDS[0]!; await g.go(q.x, q.z); assert.ok(g.crowds().length > 2); const n = g.loads.length; await g.go(9000, 0); await settle(); assert.equal(g.crowds().length, 0); assert.equal(g.released.length, n); assert.equal(g.disposed.n, n); await g.go(q.x, q.z); assert.ok(g.shown().length > 0); g.module.dispose();
});
test('a camera that turns back while a file is on its way leaves nothing behind', async () => {
  const g = await start(), q = STANDS[0]!; await g.go(9000, 0); g.module.frame!.stream!({ frameDt: 0, alpha: 0, tick: 0 }); void g.go(q.x, q.z); await g.go(9000, 0); await settle(); assert.equal(g.crowds().length, 0); assert.equal(g.released.length, g.loads.length); g.module.dispose();
});
test('signs light the street after dark only, the nearest first, and the number of lights never changes', async () => {
  const g = await start(), q = STANDS.find((o) => o.model === 'bungeo_cart')!, l = KINDS.bungeo_cart.lamp!; await g.go(q.x + 3, q.z); for (let i = 0; i < 60; i++) g.tick(); assert.ok(g.lights.every((p) => p.intensity === 0)); g.env.night = 1; for (let i = 0; i < 300; i++) g.tick();
  const near = g.lights.find((p) => Math.hypot(p.position.x - q.x, p.position.z - q.z) < 1.5)!; assert.ok(near && near.intensity > l.power * 0.9 && near.distance === l.reach); assert.equal(g.lights.length, LAMPS);
  g.env.night = 0; for (let i = 0; i < 300; i++) g.tick(); assert.ok(g.lights.every((p) => p.intensity === 0)); g.module.dispose();
});
test('a missing file is reported and does not hold up the others', async () => {
  const q = STANDS.find((o) => o.model === 'vending_machine')!, g = await start('chamsari_life.vending_machine.lod1'); await assert.rejects(g.go(q.x, q.z), /vending_machine did not load/); g.tick(); assert.ok(g.shown().length > 0); g.module.dispose();
});
test('only the faces of a sign glow', () => {
  const g = new BoxGeometry(0.6, 1.5, 0.2).translate(0, 0.75, 0); markGlow(g, new Matrix4(), KINDS.light_sign.glow); const a = g.getAttribute('aGlow'), n = g.getAttribute('normal'), p = g.getAttribute('position'); for (let i = 0; i < a.count; i++) assert.equal(a.getX(i) > 0.5, Math.abs(n.getZ(i)) > 0.5 && p.getY(i) > 0.2);
  const dark = new BoxGeometry(); markGlow(dark, new Matrix4(), KINDS.ac_stack.glow); assert.ok((dark.getAttribute('aGlow').array as Uint8Array).every((v) => v === 0));
});
