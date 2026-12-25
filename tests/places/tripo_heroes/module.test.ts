import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PointLight, Texture } from 'three/webgpu';
import type { GameModule, Services } from '../../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../../src/contracts/place.ts';
import { createModule, HUNG } from '../../../src/places/tripo_heroes/module.ts';
import { site as hana } from '../../../src/places/hana_sci/generated/hana_square.ts';
import { site as hyundai } from '../../../src/places/biz_inchon/generated/hyundai_motor.ts';
import { site as inchon } from '../../../src/places/biz_inchon/generated/inchon_hall.ts';
import { loadGlb } from '../../actors/load.ts';
import { SQUIRREL, STANDS, toGame } from '../../../src/places/tripo_heroes/sites.ts';

/** The module with its real collision files. The models are stand-ins, because Node cannot unpack their pictures. */
const root = new URL('../../../public/', import.meta.url), settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 1)); };
async function start(broken = '') {
  const loads: string[] = [], released: string[] = [], scene = new Group(), eye = { x: 9000, y: 0, z: 0 }, env = { night: 0, wetness: 0, rain: 0 }, solids: string[] = [], places: PlaceDefinition[] = [], disposed = { n: 0 };
  const load = async (id: string): Promise<unknown> => {
    loads.push(id); if (id === broken) throw new Error('no such file');
    if (id.endsWith('.collision')) { const b = readFileSync(new URL('assets/landmarks/tripo_heroes/' + id.split('.')[1] + '.collision.bin', root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    const map = new Texture(), g = new Group(); map.addEventListener('dispose', () => { disposed.n++; }); g.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map }))); return { scene: g };
  };
  const s = { scene, assets: { load, release: (id: string) => released.push(id) }, camera: { position: eye }, places: { register: (p: PlaceDefinition) => places.push(p) }, environment: env, world: { ground: () => ({ y: 10 }), terrainHeight: () => 10 }, physics: { addStatic: (o: string) => solids.push(o), removeOwner: (o: string) => { for (let i = solids.length - 1; i >= 0; i--) if (solids[i] === o) solids.splice(i, 1); } } } as unknown as Services;
  const module: GameModule = createModule(s); await module.init(); const ctx = { frameDt: 1 / 60, alpha: 0, tick: 0 }, tick = (): void => { module.frame!.stream!(ctx); module.frame!.animate!(ctx); };
  const go = async (x: number, z: number): Promise<void> => { eye.x = x; eye.z = z; tick(); await settle(); tick(); };
  return { module, scene, loads, released, solids, places, env, disposed, tick, go, lamp: scene.children.find((c): c is PointLight => c instanceof PointLight)!, shown: () => scene.children.filter((c) => c.visible && /lod/.test(c.name)).map((c) => c.name).sort() };
}

test('everything is solid from the start, and only the statues are places', async () => {
  const g = await start(); assert.equal(new Set(g.solids).size, STANDS.filter((q) => q.fixedY === null).length); assert.deepEqual(g.places.map((p) => [p.id, p.label]), [['ku_tiger_statue', '호상'], ['ku_squirrel_statue', '다람쥐 동상']]);
  assert.equal(g.scene.children.filter((c) => c instanceof PointLight).length, 1); assert.ok(g.loads.every((id) => id.endsWith('.collision')), 'far away nothing but collision is loaded'); g.module.dispose(); assert.equal(g.solids.length, 0); assert.equal(g.scene.children.length, 0);
});
test('models come, get finer, and leave memory with the camera', async () => {
  const g = await start(); await g.go(SQUIRREL.x + 90, SQUIRREL.z); assert.ok(g.shown().includes('tripo_heroes.ku_squirrel_statue.lod1')); await g.go(SQUIRREL.x + 5, SQUIRREL.z); assert.ok(g.shown().includes('tripo_heroes.ku_squirrel_statue.lod0') && !g.shown().includes('tripo_heroes.ku_squirrel_statue.lod1'), g.shown().join());
  await g.go(9000, 0); await settle(); assert.deepEqual(g.shown(), []); assert.equal(g.scene.children.filter((c) => /lod/.test(c.name)).length, 0); assert.equal(g.released.length, g.loads.filter((id) => !id.endsWith('.collision')).length); assert.equal(g.disposed.n, g.released.length); g.module.dispose();
});
test('three carts share one file, which stays until the last of them is gone', async () => {
  const g = await start(), carts = STANDS.filter((q) => q.model === 'korean_pojangmacha'); assert.equal(carts.length, 3); const [a, , c] = carts; await g.go(a!.x + 100, a!.z); await g.go(a!.x, a!.z); await g.go((a!.x + c!.x) / 2, (a!.z + c!.z) / 2); await g.go(c!.x, c!.z);
  assert.equal(g.loads.filter((id) => id === 'tripo_heroes.korean_pojangmacha.lod1').length, 1); g.module.dispose(); await settle(); assert.equal(g.released.filter((id) => id === 'tripo_heroes.korean_pojangmacha.lod1').length, 1);
});
test('the lamp burns at the nearest cart after dark only', async () => {
  // Near its cart, and more than a metre above the counter in front of it: closer, the food burns out to white.
  const hangs = (q: { x: number; z: number }): boolean => { const d = Math.hypot(g.lamp.position.x - q.x, g.lamp.position.z - q.z); return d < 1.3 && Math.hypot(d, HUNG - 0.95) > 1; };
  const g = await start(), [a, b] = STANDS.filter((q) => q.lit); await g.go(a!.x + 4, a!.z); for (let i = 0; i < 60; i++) g.tick(); assert.equal(g.lamp.intensity, 0); g.env.night = 1; for (let i = 0; i < 200; i++) g.tick(); assert.ok(g.lamp.intensity > 20); assert.ok(hangs(a!));
  await g.go(b!.x + 4, b!.z); for (let i = 0; i < 400; i++) g.tick(); assert.ok(g.lamp.intensity > 20 && hangs(b!)); g.env.night = 0; for (let i = 0; i < 200; i++) g.tick(); assert.equal(g.lamp.intensity, 0); g.module.dispose();
});
test('a missing file is reported once and does not hold up the others', async () => {
  const g = await start('tripo_heroes.ku_tiger_statue.lod1'), t = STANDS[0]!; await assert.rejects(g.go(t.x + 100, t.z), /ku_tiger_statue did not load/); g.tick(); assert.ok(g.shown().every((n) => !n.includes('tiger'))); g.module.dispose();
});

test('four models stand on the floors of their rooms, without collision and shadows of their own', async () => {
  const g = await start(), rooms = STANDS.filter((q) => q.fixedY !== null); assert.deepEqual(rooms.map((q) => q.model), ['inchon_statue', 'kubs_elephant', 'grand_piano', 'grand_piano']);
  for (const q of rooms) {
    await g.go(q.x + 40, q.z); await g.go(q.x + 5, q.z); const o = g.scene.getObjectByName('tripo_heroes.' + q.id + '.lod0')!; assert.ok(o.visible); assert.deepEqual(o.position.toArray(), [q.x, q.fixedY, q.z]); assert.ok(!g.solids.includes('tripo_heroes.' + q.id));
    o.traverse((c) => { if (c instanceof Mesh) { assert.equal(c.castShadow, false); assert.match((c.material as { name: string }).name, /room$/); } });
  }
  await g.go(9000, 0); await settle(); assert.equal(g.disposed.n, g.released.length, 'pictures leave memory'); g.module.dispose();
});
test('they stand where the shapes were that the rooms left out, and those are gone from the files', async () => {
  const at = { inchon_statue: ['inchon_hall', inchon, [0, -16], 0], kubs_elephant: ['hyundai_motor', hyundai, [0.5, -20.6], 0.03], grand_piano: ['hyundai_motor', hyundai, [2.6, -31.4], 0], grand_piano_hana: ['hana_square', hana, [-48.9, -29.8], 0] } as const;
  for (const q of STANDS) {
    if (q.fixedY === null) continue; const [id, site, [x, z], above] = at[q.id as keyof typeof at], frame = { x: site.origin[0]!, z: site.origin[2]!, turn: site.yaw }, [gx, gz] = toGame(frame, x, z); assert.ok(Math.hypot(gx - q.x, gz - q.z) < 0.35, q.id + ' is ' + Math.hypot(gx - q.x, gz - q.z).toFixed(2) + ' m off');
    const floor = site.floors.filter((f) => { let inside = false; f.ring.forEach(([ax, az], i) => { const [bx, bz] = f.ring[(i + 1) % f.ring.length] as [number, number]; if (az! > z !== bz > z && x < ((bx - ax!) * (z - az!)) / (bz - az!) + ax!) inside = !inside; }); return inside; }).map((f) => f.y + site.origin[1]!); assert.ok(floor.some((y) => Math.abs(y + above - q.fixedY!) < 0.02), q.id + ' at ' + q.fixedY + ', floors at ' + floor.join());
    // Corners of the rooms between knee and head height near the middle of the model.
    const { scene } = await loadGlb('landmarks/' + (id === 'hana_square' ? 'hana_sci/' : 'biz_inchon/') + id + '/interior.glb'); let left = 0; scene.traverse((o) => { if (!(o instanceof Mesh)) return; const p = o.geometry.getAttribute('position'); for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < 0.7 && p.getY(i) + site.origin[1]! > q.fixedY! + 0.1 && p.getY(i) + site.origin[1]! < q.fixedY! + 2.2) left++; }); assert.equal(left, 0, q.id + ': ' + left + ' corners of the old shape are still there');
  }
});
