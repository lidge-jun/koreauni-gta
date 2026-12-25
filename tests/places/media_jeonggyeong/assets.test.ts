/** Files, budgets, floors against the terrain, and the life of the module, without a browser. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Mesh, NoColorSpace, PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { withSurveyed } from '../../../src/city/chunk.ts';
import { cityData } from '../../../src/city/core/data.ts';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../../src/contracts/place.ts';
import { readCollision } from '../../../src/places/campus/landmark.ts';
import { assetId } from '../../../src/places/media_jeonggyeong/landmark.ts';
import { createHallMaterials, LIGHT, SHARED } from '../../../src/places/media_jeonggyeong/materials.ts';
import { BUILDING_IDS, createModule, HALLS } from '../../../src/places/media_jeonggyeong/module.ts';
import { insideRing } from '../../../src/world/geometry.ts';
import { readAssets } from '../../../vite.config.ts';
import { shopFiles } from '../../city/helpers.ts';
import { IDS, patch } from './harness.mjs';
import { buffer, file, game, GROUND, handedOver, PUBLIC } from './support.ts';

const root = new URL('../../../', import.meta.url).pathname, world = handedOver(), entries = (JSON.parse(readFileSync(new URL('assets/landmarks/media_jeonggyeong/manifest.json', PUBLIC), 'utf8')) as { assets: AssetEntry[] }).assets, byId = new Map(entries.map((e) => [e.id, e]));
const doc = (b: Buffer): { materials: { name: string }[]; accessors: { count: number }[]; meshes: { primitives: { indices: number }[] }[] } => JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
const triangles = (b: Buffer): number => { const d = doc(b); return d.meshes.flatMap((m) => m.primitives).reduce((n, p) => n + d.accessors[p.indices]!.count / 3, 0); };

test('every file is listed with its size and hash, and is our own work', () => {
  const mine = readAssets(root, false).filter((a) => a.lane === 'media_jeonggyeong'); assert.equal(mine.length, entries.length); assert.ok(entries.every((e) => e.licence === 'project-original' && e.sourceUrl === null));
  // The public build may refuse files of other lanes that are not cleared yet, never one of ours.
  try { readAssets(root, true); } catch (e) { assert.ok(!String(e).includes('media_jeonggyeong'), String(e)); }
});
for (const h of HALLS) {
  test(h.folder + ' stays within its budget', () => {
    const [n0, n1, n2, rooms] = ['lod0', 'lod1', 'lod2', 'interior'].map((p) => triangles(file(h, p + '.glb'))) as [number, number, number, number];
    assert.ok(n0 + rooms <= 45000, 'near ' + (n0 + rooms)); assert.ok(n1 <= 14000 && n1 < n0, 'middle ' + n1); assert.ok(n2 <= 3000 && n2 < n1, 'far ' + n2); assert.ok(doc(file(h, 'lod2.glb')).materials.length <= 4); assert.ok(readCollision(buffer(file(h, 'collision.bin'))).indices.length / 3 <= 6000);
  });
  test(h.folder + ': no ground comes up through a floor inside', () => {
    let seen = 0;
    for (const f of h.site.floors.filter((q) => q.surface === 'indoor')) {
      const ring = f.ring.map((p) => game(h, p[0]!, p[1]!)), xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.25) for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.25) if (insideRing(x, z, ring)) { seen++; const over = f.y + h.site.origin[1]! - world.terrainHeight(x, z); assert.ok(over >= 0.03, f.id + ' lies ' + over.toFixed(3) + ' m above the ground at ' + x.toFixed(1) + ', ' + z.toFixed(1)); }
    }
    assert.ok(seen > 5000, String(seen));
  });
  test(h.folder + ': outdoor steps are at most 18 cm high and end on the ground', () => {
    for (const name of h.folder === 'media_hall' ? ['step'] : ['front', 'rear']) {
      const s = h.site.floors.filter((f) => new RegExp('^' + name + '_[0-9]+$').test(f.id)); assert.ok(s.length >= 5); s.forEach((f, i) => { if (i) assert.ok(f.y - s[i - 1]!.y <= 0.1801 && f.y > s[i - 1]!.y); });
      // The five steps under the arch stand on the court, the others run into the ground.
      const court = h.site.floors.find((f) => f.id === 'court'); if (name === 'front') { assert.equal(s.length, 5); assert.ok(court && s[0]!.y - court.y <= 0.1801); continue; }
      for (const p of s[0]!.ring) { const [x, z] = game(h, p[0]!, p[1]!); assert.ok(world.terrainHeight(x, z) > s[0]!.y + h.site.origin[1]!, name + ' hangs in the air at ' + p.join(', ') + ': ' + (s[0]!.y + h.site.origin[1]! - world.terrainHeight(x, z)).toFixed(2)); }
    }
  });
}
test('Sangnam hall: the door of the arch is on the second floor, the one towards the back gate a floor lower, and the ground agrees', () => {
  const h = HALLS[1]!, y = (id: string): number => h.site.floors.find((f) => f.id === id)!.y, ground = (x: number, z: number): number => world.terrainHeight(...game(h, x, z)) - h.site.origin[1]!;
  assert.equal(y('porch'), 0); assert.equal(y('rear'), -4.4); assert.equal(y('hall_1'), -4.4); assert.equal(y('stairs'), -4.4); assert.equal(y('upper'), 0); assert.equal(y('court'), -0.75);
  for (let x = -9; x <= 9; x += 0.5) for (let z = 0.5; z <= 13.4; z += 0.5) assert.ok(ground(x, z) < -0.75, 'ground through the court at ' + x + ', ' + z);
  for (let x = -4.9; x <= -0.6; x += 0.3) for (let z = -81.4; z <= -76; z += 0.3) assert.ok(ground(x, z) < -4.5, 'ground on the landing at ' + x + ', ' + z);
  for (const z of [-60, -70, -78]) for (const x of [-10.5, 10.5]) assert.ok(ground(x, z) < -4.6, 'first floor buried at ' + x + ', ' + z);
});
test('the ground patch can run twice, and leaves the court of Pi-Ville and the lightmap chunks alone', () => {
  const now = JSON.parse(readFileSync(new URL('data/world.json', PUBLIC), 'utf8')) as { terrain: { x0: number; z0: number; step: number; nx: number } }, { samples } = JSON.parse(readFileSync(new URL('grade.json', 'file://' + GROUND), 'utf8')) as { samples: [number, number, number][] }, t = now.terrain;
  const chunks = new Set<string>(), points = new Set(samples.map((q) => q[0])); for (const [k] of samples) for (const dx of [-0.1, 0.1]) for (const dz of [-0.1, 0.1]) chunks.add(Math.floor((t.x0 + (k % t.nx) * t.step + dx) / 128) + '_' + Math.floor((t.z0 + Math.floor(k / t.nx) * t.step + dz) / 128));
  assert.deepEqual([...chunks].filter((c) => /^(-4_[1-5]|-1_0|0_-1|0_0|0_1)$/.test(c)), []); for (const k of [81261, 80908, 80202, 81615, 81262, 80909, 80556, 80557, 80203, 80204, 81969]) assert.ok(!points.has(k), String(k));
  const out = mkdtempSync(join(tmpdir(), 'sangnam-')); try { const run = (...a: string[]): string => execFileSync('python3', [GROUND, ...a], { encoding: 'utf8' }); run('--out', out); assert.equal(run('--data', out, '--check').trim(), 'patched'); } finally { rmSync(out, { recursive: true }); }
});
test('stairs indoors are at most 18 cm high', () => { for (const h of HALLS) for (const n of ['stair', 'stair_a', 'stair_b']) { const s = h.site.floors.filter((f) => new RegExp('^' + n + '_\\d+$').test(f.id)); s.forEach((f, i) => { if (i) assert.ok(f.y - s[i - 1]!.y <= 0.1801); }); } });
test('the town leaves the halls out once src/city/chunk.ts asks who owns a surveyed building', () => {
  // Today it calls every surveyed outline its own, so the grey twin of the media hall would stand in the lobby. The change is in harness.mjs.
  const asks = readFileSync(root + 'src/city/chunk.ts', 'utf8').includes('PLACE_BUILDING_IDS'), left = withSurveyed(cityData(world, shopFiles())).buildings.filter((b) => BUILDING_IDS.includes(b.id) && b.owner === 'city').map((b) => b.id as string);
  assert.deepEqual(left, asks ? [] : ['vw17232-21529']);
});
test('the three changes of the coordinator still fit the files they are made for', () => {
  for (const [name, mark] of [['src/contracts/place.ts', "'vw17232-21529'"], ['src/app/modules.ts', 'mediaJeonggyeong'], ['src/city/chunk.ts', 'PLACE_BUILDING_IDS.includes']] as const) { const now = readFileSync(root + name, 'utf8'); assert.ok((patch(now, '/' + name) ?? now).includes(mark), name); }
  assert.deepEqual([...IDS].sort(), [...BUILDING_IDS].sort());
});

const context = new Proxy({}, { get: () => () => undefined, set: () => true }); Object.assign(globalThis, { self: globalThis, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
function stage(slow = false) {
  const scene = new Scene(), camera = new PerspectiveCamera(), places: PlaceDefinition[] = [], statics = new Map<string, number>(), cache = new Map<string, Promise<unknown>>(), gates: (() => void)[] = [], live = new Set<Texture>();
  const read = async (id: string): Promise<unknown> => { const e = byId.get(id); if (!e) throw new Error('asset ' + id + ' is not in the manifest'); if (slow && !id.includes('.shared.')) await new Promise<void>((f) => { gates.push(f); }); const b = readFileSync(new URL(e.url, PUBLIC)); if (e.type === 'glb') return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer(b), ''); if (e.type === 'texture') { const t = new Texture(); live.add(t); t.addEventListener('dispose', () => { live.delete(t); }); return t; } return buffer(b); };
  const assets = { has: (id: string) => byId.has(id), load: (id: string) => { let p = cache.get(id); if (!p) { p = read(id); cache.set(id, p); } return p; }, release: (id: string) => { cache.delete(id); } };
  const s = { scene, camera, assets, world, places: { register: (p: PlaceDefinition) => { places.push(p); } }, physics: { addStatic: (o: string) => { statics.set(o, (statics.get(o) ?? 0) + 1); return 1; }, removeOwner: (o: string) => { statics.delete(o); } }, environment: { night: 0, wetness: 0, rain: 0 } } as unknown as Services;
  const rest = async (): Promise<void> => { for (let i = 0; i < 40; i++) { while (gates.length) gates.shift()!(); await new Promise((f) => setTimeout(f, 2)); } };
  const module = createModule(s), shown = (): string[] => scene.children.filter((o: Object3D) => o.visible && !o.name.endsWith('.lamp')).map((o) => o.name.replace('media_jeonggyeong.', '')).sort(), stand = (x: number, z: number): void => { camera.position.set(x, 20, z); module.frame!.stream!({ frameDt: 0.016, alpha: 1, tick: 0 }); };
  return { scene, module, places, statics, cache, live, shown, stand, rest, start: async () => { const go = module.init(); await rest(); await go; } };
}
const models = (g: ReturnType<typeof stage>): number => g.scene.children.filter((o) => !o.name.endsWith('.lamp')).length;
const look = async (g: ReturnType<typeof stage>, x: number, z: number): Promise<string[]> => { g.stand(x, z); await g.rest(); g.stand(x, z); return g.shown(); };
test('the module registers both halls with collision, floors and anchors, and shows the right model at every distance', async () => {
  const g = stage(); await g.start(); assert.deepEqual(g.places.map((p) => p.id), ['media-hall', 'jeonggyeong']); assert.equal(g.statics.size, 2); for (const p of g.places) assert.ok(p.floors.length > 20 && p.anchors.some((a) => a.kind === 'door'));
  assert.deepEqual(await look(g, 500, 500), ['jeonggyeong.lod2', 'media_hall.lod2']); assert.deepEqual(await look(g, -240, 285), ['jeonggyeong.lod1', 'media_hall.lod1']);
  assert.deepEqual(await look(g, -296, 141), ['jeonggyeong.interior', 'jeonggyeong.lod0', 'media_hall.interior', 'media_hall.lod0']);
  // Leaving one hall keeps the shared sheets of the other alive.
  assert.deepEqual(await look(g, -245, 172), ['jeonggyeong.lod1', 'media_hall.interior', 'media_hall.lod0']); assert.equal(g.live.size, SHARED.length + LIGHT.length); assert.deepEqual(await look(g, 500, 500), ['jeonggyeong.lod2', 'media_hall.lod2']); assert.equal(g.live.size, SHARED.length);
  g.module.dispose(); await g.rest(); assert.equal(g.scene.children.length, 0); assert.equal(g.live.size, 0); assert.equal(g.statics.size, 0);
});
test('leaving, coming back and closing while files are on their way leaves nothing behind', async () => {
  const g = stage(true); await g.start(); g.stand(-296, 141); g.stand(500, 500); g.stand(-296, 141); g.stand(500, 500); await g.rest(); g.stand(500, 500); assert.deepEqual(g.shown(), ['jeonggyeong.lod2', 'media_hall.lod2']); assert.equal(models(g), 2); assert.equal(g.live.size, SHARED.length);
  g.stand(-296, 141); g.module.dispose(); await g.rest(); assert.equal(g.scene.children.length, 0); assert.equal(g.live.size, 0);
});
test('only near and middle models throw shadows, and maps with numbers stay linear', async () => {
  const g = stage(); await g.start(); await look(g, -296, 141); for (const o of g.scene.children) o.traverse((c) => { if (c instanceof Mesh) { const name = (c.material as { name: string }).name, near = /lod[01]$/.test(o.name); assert.equal(c.castShadow, near && /\/(solid|glass)$/.test(name), o.name + ' ' + name); } });
  const made: Record<string, Texture> = {}, load = async (id: string): Promise<Texture> => (made[id] ??= Object.assign(new Texture(), { colorSpace: 'srgb' })), m = await createHallMaterials({ load, release() {}, has: () => true } as never); await m.rooms(HALLS[0]!); for (const [id, t] of Object.entries(made)) assert.equal(t.colorSpace === NoColorSpace, /_(n|mask)$/.test(id), id); assert.ok(byId.has(assetId(HALLS[0]!, LIGHT[0]!))); g.module.dispose(); await g.rest();
});

