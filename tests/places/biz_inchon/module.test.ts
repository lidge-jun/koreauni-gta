import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Group, Mesh, PointLight, Texture } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { AssetEntry, AssetPort } from '../../../src/contracts/assets.ts';
import type { GameModule, Services } from '../../../src/contracts/loop.ts';
import { site as main } from '../../../src/places/biz_inchon/generated/business_main.ts';
import { site as hyundai } from '../../../src/places/biz_inchon/generated/hyundai_motor.ts';
import { site as inchon } from '../../../src/places/biz_inchon/generated/inchon_hall.ts';
import type { LandmarkSite } from '../../../src/places/biz_inchon/landmark.ts';
import { createModule } from '../../../src/places/biz_inchon/module.ts';
import { toGame } from '../../../src/places/campus/landmark.ts';

/** The module with its real materials and model files. Pictures are empty, because Node cannot decode them, and nothing is drawn. */
const root = new URL('../../../public/', import.meta.url), entries = new Map((JSON.parse(readFileSync(new URL('assets/landmarks/biz_inchon/manifest.json', root), 'utf8')) as { assets: AssetEntry[] }).assets.map((a) => [a.id, a]));
const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 3)); };
async function start() {
  const cache = new Map<string, Promise<unknown>>(), loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), scene = new Group(), eye = { x: 0, y: 0, z: 0 }, me = { position: { x: 0, y: -1000, z: 0 } }, solids = new Set<string>(), places: string[] = [];
  const read = async (id: string): Promise<unknown> => { const e = entries.get(id); assert.ok(e, id + ' is not in the manifest'); if (e.type === 'texture') return new Texture(); const b = readFileSync(new URL(e.url, root)), data = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; return e.type === 'glb' ? loader.parseAsync(data, '') : data; };
  const assets = { load: (id: string) => { let p = cache.get(id); if (!p) { p = read(id); cache.set(id, p); } return p; }, release: (id: string) => { cache.delete(id); } } as unknown as AssetPort;
  const s = { scene, assets, camera: { position: eye }, places: { register: (p: { id: string }) => places.push(p.id) }, environment: { night: 0, wetness: 0, rain: 0, clockMinutes: 660 }, physics: { addStatic: (o: string) => solids.add(o), removeOwner: (o: string) => solids.delete(o) }, entities: { playerId: 1, get: () => me } } as unknown as Services;
  const module: GameModule = createModule(s); await module.init();
  const go = (b: LandmarkSite, x: number, z: number, y = 0): void => { [eye.x, eye.z] = toGame(b, x, z); me.position.x = eye.x; me.position.z = eye.z; me.position.y = b.origin[1]! + y; }, ctx = { frameDt: 1 / 60, alpha: 0, tick: 0 };
  const tick = (): void => { module.frame!.stream!(ctx); module.frame!.animate!(ctx); }, models = (): Object3D[] => scene.children.filter((c) => !(c instanceof PointLight)), draws = (): number => { let n = 0; for (const m of models()) if (m.visible) m.traverse((c) => { if (c instanceof Mesh && c.visible) n++; }); return n; };
  return { scene, cache, solids, places, module, go, tick, models, draws, lamp: scene.children.find((c): c is PointLight => c instanceof PointLight)! };
}

test('models follow the camera: far, middle, near with rooms, and back', async () => {
  const g = await start(); assert.deepEqual(g.places, ['business_main', 'hyundai_motor', 'inchon_hall']); assert.equal(g.solids.size, 3); assert.equal(g.scene.children.filter((c) => c instanceof PointLight).length, 1);
  g.go(main, 0, 900); g.tick(); await settle(); g.tick(); assert.ok(g.draws() <= 12, 'far away: ' + g.draws() + ' draws for three buildings');
  g.go(inchon, 0, 30); g.tick(); await settle(); g.tick(); const near = g.draws(); assert.ok(near > 20 && near < 50, 'near 인촌기념관: ' + near + ' draws'); const standIn: Object3D[] = []; for (const m of g.models()) m.traverse((c) => { if (c.name.endsWith('@doors')) standIn.push(c); }); assert.ok(standIn.length >= 1 && standIn.every((c) => !c.visible), 'panes in front of the rooms stay up');
  g.go(main, 0, 900); g.tick(); await settle(); g.tick(); assert.ok(g.draws() <= 12); assert.equal([...g.cache.keys()].filter((k) => /interior|lod0|lod1/.test(k)).length, 0, 'near models stay in memory');
  g.module.dispose(); assert.equal(g.scene.children.length, 0); assert.equal(g.solids.size, 0);
});
test('the one lamp is out unless the player stands in a room', async () => {
  const g = await start(); for (const [s, x, z, y, on] of [[main, 0, 12, 0, false], [main, 0, -7, 0, true], [main, -6, -8, 3.55, true], [hyundai, 0, 2, 0, false], [hyundai, 5, -30, -4.4, true], [inchon, 0, 5, 0, false], [inchon, 0, -8, 0, true], [inchon, 0, -30, -1.2, true], [inchon, 11, -22, 4.4, true]] as const) { g.go(s, x, z, y); g.tick(); assert.equal(g.lamp.intensity > 0, on, s.id + ' at ' + [x, y, z].join()); } await settle(); g.module.dispose();
});
test('a frame without changes leaves nothing for the garbage collector', async () => {
  const g = await start(); g.go(hyundai, 2, -10); g.tick(); await settle(); for (let i = 0; i < 20000; i++) g.tick();
  const gc = (globalThis as { gc?: () => void }).gc, before = process.memoryUsage().heapUsed; for (let i = 0; i < 20000; i++) g.tick(); const grown = process.memoryUsage().heapUsed - before; void gc; assert.ok(grown < 700000, 'heap grew by ' + grown + ' bytes in 20000 frames'); g.module.dispose();
});
