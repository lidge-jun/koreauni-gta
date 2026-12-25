import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, Group, Mesh, Texture } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { AssetEntry, AssetPort } from '../../../src/contracts/assets.ts';
import type { GameModule, Services } from '../../../src/contracts/loop.ts';
import type { Vec3 } from '../../../src/contracts/math.ts';
import { site as library } from '../../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../../src/places/posco_lib/generated/lg_posco.ts';
import { toGame } from '../../../src/places/posco_lib/landmark.ts';
import { createModule } from '../../../src/places/posco_lib/module.ts';
import type { Site } from '../../../src/places/posco_lib/site.ts';

/** The module with its real materials and model files. Pictures are empty, because Node cannot decode them, and nothing is drawn. */
const root = new URL('../../../public/', import.meta.url);
const entries = new Map((JSON.parse(readFileSync(new URL('assets/landmarks/posco_lib/manifest.json', root), 'utf8')) as { assets: AssetEntry[] }).assets.map((a) => [a.id, a]));
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 2)); };

/** Files with the cache of src/app/assets.ts. Names in missing do not load. */
function files() {
  const cache = new Map<string, Promise<unknown>>(), asked = new Map<string, number>(), missing = new Set<string>(), freed = new Set<string>(), loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const read = async (id: string): Promise<unknown> => {
    const e = entries.get(id); assert.ok(e, id + ' is not in the manifest'); asked.set(id, (asked.get(id) ?? 0) + 1);
    if (missing.has(id)) throw new Error(id + ' returned 404');
    if (e.type === 'texture') { const t = new Texture(); t.addEventListener('dispose', () => freed.add(id)); return t; }
    const b = readFileSync(new URL(e.url, root)), data = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    return e.type === 'glb' ? loader.parseAsync(data, '') : data;
  };
  const load = (id: string): Promise<unknown> => { let p = cache.get(id); if (!p) { p = read(id); cache.set(id, p); p.catch(() => cache.delete(id)); } return p; };
  return { port: { load, release: (id: string) => { cache.delete(id); } } as unknown as AssetPort, cache, asked, missing, freed };
}
async function start() {
  const f = files(), scene = new Group(), eye: Vec3 = { x: 0, y: 0, z: 0 }, people: Vec3[] = [], solids: string[] = [], me = { position: { x: 0, y: -1000, z: 0 } };
  const s = {
    scene, assets: f.port, camera: { position: eye }, places: { register() {} }, environment: { night: 0, wetness: 0, rain: 0, clockMinutes: 660 },
    physics: { addStatic: (_o: string, _c: unknown, _p: Vec3, _y: number, surface: string) => solids.push(surface), removeOwner: () => { solids.length = 0; } },
    entities: { playerId: -1, get: (id: number) => (id < 0 ? me : { position: people[id]! }), query: (x: number, z: number, r: number, _k: unknown, out: number[]) => { out.length = 0; people.forEach((p, i) => { if (Math.hypot(p.x - x, p.z - z) < r) out.push(i); }); return out.length; } },
  } as unknown as Services;
  const module: GameModule = createModule(s);
  await module.init!();
  const stand = (b: Site, z: number): void => { [eye.x, eye.z] = toGame(b, 0, z); };
  const tick = (dt = 1 / 60): void => { const t = { frameDt: dt } as Parameters<NonNullable<NonNullable<GameModule['frame']>['stream']>>[0]; module.frame!.stream!(t); module.frame!.animate!(t as never); };
  const part = (b: Site, n: string): Object3D | undefined => scene.getObjectByName('posco_lib.' + b.id + '.' + n);
  return { ...f, scene, people, solids, module, stand, tick, part };
}

test('doors open for a person by at least 2.2 m between the leaves, and close again', async () => {
  const g = await start();
  for (const b of [posco, library]) {
    g.stand(b, 8); g.tick(); await settle(); g.tick();
    const rooms = g.part(b, 'interior'); assert.ok(rooms, b.id + ' has no rooms'); assert.ok(rooms.visible);
    const d = b.doors[0]!, clear = (): number => {
      const span = (n: string): Box3 => { const o = rooms.getObjectByName(n)!, box = new Box3(); o.updateMatrix(); o.traverse((c) => { if (c instanceof Mesh) { c.geometry.computeBoundingBox(); const q = (c.geometry.boundingBox as Box3).clone(); for (let k: Object3D = c; k !== rooms; k = k.parent!) { k.updateMatrix(); q.applyMatrix4(k.matrix); } box.union(q); } }); return box; };
      return span(d.nodes[1]!).min.x - span(d.nodes[0]!).max.x;
    };
    assert.ok(Math.abs(clear()) < 0.02, b.id + ' does not close');
    const [x, z] = toGame(b, 0, d.at[2]! + 1.5); g.people.push({ x, y: b.origin[1]!, z });
    for (let i = 0; i < 90; i++) g.tick();
    assert.ok(clear() >= 2.2, b.id + ' opens ' + clear().toFixed(2) + ' m');
    g.people.length = 0; for (let i = 0; i < 90; i++) g.tick();
    assert.ok(Math.abs(clear()) < 0.02, b.id + ' stays open');
  }
  g.module.dispose!();
});
test('a missing file is reported, asked for again after a pause, and leaves the other building alone', async () => {
  const g = await start(), far = 'posco_lib.lg_posco.lod2', faults: string[] = [], tick = (): void => { try { g.tick(0.1); } catch (e) { faults.push(String(e)); } };
  g.missing.add(far); g.stand(posco, 60);
  for (let i = 0; i < 60; i++) { tick(); await new Promise((r) => setTimeout(r, 0)); }  // six seconds of the game: at 0, 2 and 6
  await settle();
  assert.ok(g.asked.get(far)! >= 2 && g.asked.get(far)! <= 3, 'asked ' + g.asked.get(far) + ' times');
  assert.ok(faults.length >= 1 && faults.length <= 3 && faults.every((e) => e.includes(far)), faults.join());
  tick(); assert.ok(['lod0', 'lod1', 'lod2'].some((n) => g.part(library, n)?.visible), 'the library is drawn');
  g.missing.clear();
  for (let i = 0; i < 200; i++) { tick(); if (i % 20 === 0) await settle(); }
  assert.ok(g.part(posco, 'lod2'), 'the model arrives once the file is there');
  g.module.dispose!();
});
test('pictures of both buildings are loaded once, and dispose gives everything back', async () => {
  const g = await start();
  for (const [b, z] of [[posco, 5], [library, 5], [posco, 5]] as const) { g.stand(b, z); g.tick(); await settle(); g.tick(); }
  assert.deepEqual([...new Set(g.solids)].sort(), ['indoor', 'stone']);
  for (const n of ['wood_c', 'marbler_c', 'rock_c', 'prints_c']) assert.equal(g.asked.get('posco_lib.' + n), 1, n);
  const pictures = [...g.asked.keys()].filter((id) => entries.get(id)!.type === 'texture');
  g.module.dispose!(); await settle();
  assert.deepEqual(pictures.filter((id) => !g.freed.has(id)), []); assert.deepEqual([...g.cache.keys()], []); assert.equal(g.scene.children.length, 0); assert.equal(g.solids.length, 0);
});
