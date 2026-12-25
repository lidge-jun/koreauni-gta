import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial, MeshStandardNodeMaterial, PointLight, Texture } from 'three/webgpu';
import type { Services } from '../../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../../src/contracts/place.ts';
import { WARM } from '../../../src/places/anam_front_district/crowd.ts';
import { LAMPS } from '../../../src/places/anam_front_district/lamps.ts';
import { createModule } from '../../../src/places/anam_front_district/module.ts';
import { BUILDING_IDS, ROOMS } from '../../../src/places/anam_front_district/rooms.ts';
import { toMap } from '../../../src/places/anam_front_district/site.ts';
import { KINDS, shiftOf, STANDS } from '../../../src/places/anam_front_district/sites.ts';
import type { ThingName } from '../../../src/places/anam_front_district/sites.ts';
import { CHANGES, writePatch } from './wiring.mjs';

/** The module with stand-ins for the models and pictures, because Node has no graphics card. */
const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 1)); };
const root = new URL('../../../', import.meta.url), file = (id: string): ArrayBuffer => { const b = readFileSync(new URL('public/assets/landmarks/anam_front_district/' + id.replace('anam_front_district.', '') + '.bin', root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
async function start(o: { broken?: string; owned?: boolean } = {}) {
  const loads: string[] = [], released: string[] = [], scene = new Group(), eye = { x: 9000, y: 0, z: 0 }, env = { night: 0, wetness: 0, rain: 0, sunDirection: { x: 0, y: 1, z: 0 } }, solids: string[] = [], places: PlaceDefinition[] = [];
  const load = async (id: string): Promise<unknown> => {
    if (id === o.broken) throw new Error('no such file'); loads.push(id); if (/\.(shell|collision)$/.test(id)) return file(id); if (!/\.(lod\d|room)$/.test(id)) return new Texture(); const g = new Group();
    for (const n of id.endsWith('.room') ? ['room', 'glass', 'front'] : ['solid']) { const m = new Mesh(new BoxGeometry(), new MeshStandardMaterial()); m.name = n; g.add(m); } return { scene: g };
  };
  const s = { scene, assets: { load, release: (id: string) => released.push(id) }, camera: { position: eye }, environment: env, places: { register: (p: PlaceDefinition) => places.push(p) }, materials: { get: () => new MeshStandardNodeMaterial(), variant: () => new MeshStandardNodeMaterial() }, world: { ground: () => ({ y: 10 }), terrainHeight: () => 10, building: (id: string) => ({ id, owner: o.owned === false ? 'city' : 'place' }) }, physics: { addStatic: (n: string) => solids.push(n), removeOwner: (n: string) => { for (let i = solids.length - 1; i >= 0; i--) if (solids[i] === n) solids.splice(i, 1); } } } as unknown as Services;
  const module = createModule(s); await module.init(); const ctx = { frameDt: 1 / 60, alpha: 0, tick: 0 }, tick = (): void => { module.frame!.stream!(ctx); module.frame!.animate!(ctx); }, go = async (x: number, z: number): Promise<void> => { eye.x = x; eye.z = z; tick(); await settle(); for (let i = 0; i < WARM + 2; i++) tick(); };
  const lights: PointLight[] = []; scene.traverse((c) => { if (c instanceof PointLight) lights.push(c); }); const crowds = (): InstancedMesh[] => scene.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh);
  return { module, eye, scene, loads, released, solids, places, env, tick, go, crowds, lights, shown: () => crowds().filter((c) => c.visible) };
}

test('everything is solid from the start, no model is asked for far away, and all of it goes again', async () => {
  const g = await start(); g.tick(); const boxes = STANDS.filter((q) => !(q.model === 'exit_sign' && q.id.startsWith('exit_sign_korea_stn_'))).reduce((n, q) => n + KINDS[q.model].solids.length, 0); assert.equal(g.solids.length, boxes + ROOMS.length); assert.ok(!g.loads.some((l) => /\.(lod\d|room)$/.test(l)), 'a model was loaded far away'); assert.equal(g.lights.length, LAMPS); assert.deepEqual(g.places.map((p) => p.id), ROOMS.map((r) => r.id));
  g.module.dispose(); await settle(); assert.equal(g.solids.length, 0); assert.equal(g.scene.children.length, 0); assert.deepEqual([...g.released].sort(), [...g.loads].filter((l) => !/^(city|env)\./.test(l)).sort());
});
test('one draw for each kind and distance, however many stand there', async () => {
  const g = await start(); for (const m of Object.keys(KINDS) as ThingName[]) { const q = STANDS.find((o) => o.model === m)!; await g.go(q.x + 1, q.z); const names = g.shown().map((c) => c.name); assert.equal(new Set(names).size, names.length, 'something is drawn twice'); assert.ok(names.length <= Object.keys(KINDS).length * 2); assert.ok(names.includes('anam_front_district.' + m + '.lod0'), m + ' is not shown in the fine version');
    const drawn = g.shown().filter((c) => c.name.startsWith('anam_front_district.' + m + '.')).reduce((n, c) => n + c.count, 0), there = STANDS.filter((o) => o.model === m && Math.hypot(o.x - q.x - 1, o.z - q.z) < KINDS[m].gone).length; assert.ok(drawn >= there, m + ': ' + drawn + ' of ' + there); } g.module.dispose();
});
test('things show the picture that belongs to them', async () => {
  const g = await start(), q = STANDS.find((o) => o.model === 'awning' && o.look > 0)!; await g.go(q.x, q.z); const c = g.shown().find((o) => o.name.endsWith('awning.lod0'))!, a = c.geometry.getAttribute('aShift'), want = shiftOf(q); let hit = false; for (let i = 0; i < c.count; i++) if (Math.abs(a.getX(i) - want[0]) < 1e-5 && Math.abs(a.getY(i) - want[1]) < 1e-5) hit = true; assert.ok(hit); assert.notDeepEqual([...want], [0, 0]); g.module.dispose();
});
test('models leave memory with the camera, also when it turns back while files are on their way', async () => {
  const g = await start(), q = STANDS[0]!; await g.go(q.x, q.z); assert.ok(g.crowds().length > 2); await g.go(9000, 0); await settle(); assert.equal(g.crowds().length, 0); void g.go(q.x, q.z); await g.go(9000, 0); await settle(); assert.equal(g.crowds().length, 0); const lods = (l: string[]): number => l.filter((n) => /\.lod\d$/.test(n)).length; assert.equal(lods(g.released), lods(g.loads)); g.module.dispose();
});
test('lamps burn after dark, those in the rooms always, and their number never changes', async () => {
  const g = await start(), q = STANDS.find((o) => o.model === 'cart_hotteok')!; await g.go(q.x, q.z); for (let i = 0; i < 90; i++) g.tick(); assert.ok(g.lights.every((l) => l.intensity === 0)); g.env.night = 1; for (let i = 0; i < 300; i++) g.tick(); assert.ok(g.lights.some((l) => l.intensity > 5 && Math.hypot(l.position.x - q.x, l.position.z - q.z) < 2)); assert.equal(g.lights.length, LAMPS);
  g.env.night = 0; const r = ROOMS[0]!, [x, z] = toMap(r, r.lamps[0]!.at[0], r.lamps[0]!.at[2]); g.eye.x = x; g.eye.z = z; for (let i = 0; i < 300; i++) g.tick(); assert.ok(g.lights.some((l) => l.intensity > 4), 'the room is dark by day'); g.module.dispose();
});
test('houses change from the plain outside to the open front with its room, never both and never neither', async () => {
  const g = await start(), groups = (id: string): string[] => g.scene.children.filter((c) => c.visible && c.name.startsWith('anam_front_district.' + id + '.') && !/detail/.test(c.name)).map((c) => c.name.split('.').at(-1)!); for (const r of ROOMS) { const [x, z] = toMap(r, r.walk.door[0]!, -6), rooms = (): number => g.scene.children.filter((c) => c.visible && c.children.some((m) => m.name === 'front')).length;
    await g.go(x + 1500, z); assert.deepEqual(groups(r.id), ['far']); g.eye.x = x; g.tick(); assert.deepEqual(groups(r.id), ['mid'], 'a gap while the room is on its way'); await g.go(x, z); assert.deepEqual(groups(r.id), ['near']); assert.equal(rooms(), 1); await g.go(x + 120, z); assert.deepEqual(groups(r.id), ['mid']); assert.equal(rooms(), 0); } g.module.dispose();
});
test('without the wiring the houses stay with the city and the street is still furnished', async () => { const g = await start({ owned: false }); assert.equal(g.places.length, 0); assert.ok(!g.loads.some((l) => l.includes('shell'))); const q = STANDS[0]!; await g.go(q.x, q.z); assert.ok(g.shown().length > 0); g.module.dispose(); });
test('a missing file is reported and does not hold up the others', async () => { const q = STANDS.find((o) => o.model === 'planter')!, g = await start({ broken: 'anam_front_district.planter.lod1' }); await assert.rejects(g.go(q.x, q.z), /planter did not load/); g.tick(); assert.ok(g.shown().length > 0); g.module.dispose(); });
test('the wiring patch is up to date and lists the module and both houses', () => {
  const read = (f: string): string => readFileSync(new URL(f, root), 'utf8'), wired = read('src/app/modules.ts').includes('anam_front_district'); const now = wired ? null : writePatch(root.pathname), patch = read('assets-src/landmarks/anam_front_district/patches/d3_wiring.patch'); if (now !== null) assert.equal(patch, now); for (const id of BUILDING_IDS) assert.ok(patch.includes(id), id);
  const modules = wired ? read('src/app/modules.ts') : CHANGES['src/app/modules.ts']!(read('src/app/modules.ts')); assert.match(modules, /chamsariLife, anamFrontDistrict, campusGates/); assert.match(patch, /hall\('chamsari_karaoke'/); assert.match(patch, /hall\('anam_bakery'/);
});
test('legacy scanned exit_sign (baked Anam Station text) is suppressed at Korea Univ. station exits 1-6', async () => {
  const g = await start(), ku4 = STANDS.find((o) => o.id === 'exit_sign_korea_stn_4')!;
  await g.go(ku4.x, ku4.z);
  assert.equal(g.shown().some((o) => o.name.includes('exit_sign')), false, 'no mislabeled Anam exit_sign at Korea Univ. Exit 4');
  const anam2 = STANDS.find((o) => o.id === 'exit_sign_anamyeok_2')!;
  await g.go(anam2.x, anam2.z);
  assert.equal(g.shown().some((o) => o.name.includes('exit_sign')), true, 'Anam station exit_sign remains active');
  g.module.dispose();
});
