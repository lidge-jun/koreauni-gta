/** Files, budgets, the ground under the rooms, the opening in the map, and the life of the module, without a browser. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { Mesh, MeshStandardNodeMaterial, NoColorSpace, PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { holes, patched } from '../../../assets-src/landmarks/piville/ground/world_patch.mjs';
import { COURT, inRing, Terrain, TERRACE, toGame, YAW } from '../../../assets-src/landmarks/piville/site.mjs';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../../src/contracts/place.ts';
import { chunkOf } from '../../../src/contracts/world.ts';
import { holeTouchesCell } from '../../../src/physics/static.ts';
import { site } from '../../../src/places/piville/generated/piville.ts';
import { LAMPS } from '../../../src/places/piville/landmark.ts';
import { BUILDING_IDS, createModule, HOLE } from '../../../src/places/piville/module.ts';
import { rig } from '../../physics/fixture.ts';
import { readAssets } from '../../../vite.config.ts';
import { bytes, collision, DIR, floorsOf, game, merged, ROOT, UP } from './support.ts';
import { edit } from './wiring.mjs';

const root = ROOT.pathname, world = merged(), entries = (JSON.parse(readFileSync(new URL('manifest.json', DIR), 'utf8')) as { assets: AssetEntry[] }).assets, byId = new Map(entries.map((e) => [e.id, e]));
const doc = (part: string): { materials: { name: string }[]; accessors: { count: number }[]; meshes: { primitives: { indices: number }[] }[] } => { const b = readFileSync(new URL(part + '.glb', DIR)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')); };
const triangles = (part: string): number => { const d = doc(part); return d.meshes.flatMap((m) => m.primitives).reduce((n, p) => n + d.accessors[p.indices]!.count / 3, 0); };

test('every file is listed with its size and hash, is our own work and below 20 MiB', () => {
  const files = readdirSync(DIR).filter((f) => !f.startsWith('.') && f !== 'manifest.json'); assert.equal(entries.length, files.length);
  for (const e of entries) { const b = readFileSync(new URL('public/' + e.url, ROOT)); assert.equal(b.length, e.bytes, e.id); assert.equal(createHash('sha256').update(b).digest('hex'), e.sha256, e.id); assert.equal(e.licence, 'project-original'); assert.equal(e.sourceUrl, null); assert.ok(statSync(new URL('public/' + e.url, ROOT)).size < 20 * 1024 * 1024); }
  assert.equal(readAssets(root, false).filter((a) => a.lane === 'piville').length, entries.length);
  // The public build may refuse data of other lanes that is not cleared yet, never one of ours.
  try { readAssets(root, true); } catch (e) { assert.doesNotMatch(String(e), /piville/); }
});
test('triangles and surfaces stay within the budget of a landmark', () => {
  const [near, middle, far, rooms] = ['lod0', 'lod1', 'lod2', 'interior'].map(triangles) as [number, number, number, number]; assert.ok(near + rooms <= 45000, 'near ' + (near + rooms)); assert.ok(middle <= 14000, 'middle ' + middle); assert.ok(far <= 3000, 'far ' + far); assert.ok(doc('lod2').materials.length <= 4); assert.ok(collision().indices.length / 3 <= 9000);
});
test('the house stands on the outline of the map, away from the streets with baked light', () => {
  assert.deepEqual(BUILDING_IDS, ['469055523']); const ring = world.building('469055523' as never)!.ring, mid = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]) as [number, number]; assert.equal(chunkOf(...mid), '-3_1');
  // The long side of the outline and the long side of the frame point the same way.
  const [a, b] = [ring[0]!, ring[1]!]; assert.ok(Math.abs(Math.atan2(-(b[1] - a[1]), b[0] - a[0]) - YAW) < 0.005);
  let inside = 0; for (const p of ring) { const dx = p[0] - site.origin[0]!, dz = p[1] - site.origin[2]!, x = dx * Math.cos(YAW) - dz * Math.sin(YAW), z = dx * Math.sin(YAW) + dz * Math.cos(YAW); if (x > -7.2 && x < 38 && z > -13 && z < 8.6) inside++; } assert.equal(inside, ring.length);
});
test('no ground comes up through a floor', async () => {
  const r = await rig(world); let seen = 0;
  try {
    for (const f of floorsOf()) {
      if (!/door|cafe|studio|mezzanine|landing|stair|deck|roof|bridge|terrace|court$|s3|s4|s5/.test(f.id)) continue; const xs = f.ring.map((p) => p[0]), zs = f.ring.map((p) => p[1]);
      // Rays from 1.5 m above each floor meet the bare terrain, if at all, below that floor.
      for (let x = Math.min(...xs) + 0.02; x <= Math.max(...xs); x += 0.4) for (let z = Math.min(...zs) + 0.02; z <= Math.max(...zs); z += 0.4) if (inRing(x, z, f.ring)) { const h = r.physics.raycast({ x, y: f.y + 1.5, z }, { x: 0, y: -1, z: 0 }, 8), wet = /footbridge_\d|terrace/.test(f.id) ? -0.25 : 0; seen++; assert.ok(!h || h.point.y < f.y + 0.001 - wet, f.id + ' has ground ' + (h ? (h.point.y - f.y).toFixed(2) : '') + ' m above it at ' + x.toFixed(1) + ', ' + z.toFixed(1)); }
    }
  } finally { r.dispose(); } assert.ok(seen > 5000, String(seen));
});
test('the terrace lies above the hill except where it meets the campus path', () => { const land = new Terrain(); for (let x = 17.5; x < 38; x += 0.25) for (let z = -13; z < 8.6; z += 0.25) if (inRing(x, z, TERRACE)) assert.ok(land.at(x, z) < 2.5 + (z < -11.8 && x < 23 ? 0.12 : 0), 'hill at ' + x + ', ' + z + ': ' + land.at(x, z).toFixed(2)); });
test('opened cells are closed without a gap or a step', async () => {
  const t = world.terrain, hole = world.holes.find((h) => h.id === HOLE)!, c = collision(), r = await rig(world); r.physics.addStatic('piville', { shape: 'trimesh', ...c }, { x: site.origin[0]!, y: UP, z: site.origin[2]! }, site.yaw, 'stone'); let cells = 0, outside = 0;
  try {
    for (let j = 0; j < t.nz - 1; j++) for (let i = 0; i < t.nx - 1; i++) {
      if (Math.abs(t.x0 + i * t.step + 325) > 30 || Math.abs(t.z0 + j * t.step - 170) > 30 || !holeTouchesCell(t, i, j, hole)) continue; cells++;
      for (let k = 0; k < 64; k++) { const x = t.x0 + (i + 0.06 + 0.125 * (k % 8)) * t.step, z = t.z0 + (j + 0.06 + 0.125 * Math.floor(k / 8)) * t.step, h = r.physics.raycast({ x, y: UP + 40, z }, { x: 0, y: -1, z: 0 }, 60); assert.ok(h, 'open ground at ' + x + ', ' + z); if (inRing(x, z, hole.ring)) continue; outside++; const y = world.terrainHeight(x, z); assert.ok(h.point.y > y - 0.02, 'ground sinks ' + (y - h.point.y).toFixed(2) + ' m at ' + x.toFixed(1) + ', ' + z.toFixed(1)); }
    }
  } finally { r.dispose(); } assert.ok(cells > 20 && outside > 200, cells + ' ' + outside);
});
test('the whole opening answers with a floor of the house', () => { const w = merged(), hole = w.holes.find((h) => h.id === HOLE)!; for (const f of floorsOf()) w.registerFloor(site.id, f); let n = 0; for (let x = -7; x < 17.6; x += 0.2) for (let z = -8.9; z < 5; z += 0.2) { const [gx, gz] = game(x, z); if (!inRing(gx, gz, hole.ring)) continue; n++; const g = w.ground(gx, gz, UP + 4.5); assert.ok(g && g.placeId === site.id, 'nothing at ' + x.toFixed(1) + ', ' + z.toFixed(1)); } assert.ok(n > 5000); });
test('the map patch adds one opening and nothing else, once', () => {
  const text = readFileSync(new URL('public/data/world.json', ROOT), 'utf8'), once = patched(text); assert.equal(patched(once), once); const a = JSON.parse(text) as { holes: { id: string }[] }, b = JSON.parse(once) as typeof a; assert.deepEqual(b.holes.filter((h) => h.id !== HOLE), a.holes.filter((h) => h.id !== HOLE)); assert.deepEqual({ ...b, holes: 0 }, { ...a, holes: 0 });
  const spec = holes(); assert.equal(spec.length, 1); spec[0]!.ring.forEach((p, i) => { const q = toGame(...COURT[i]!); assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01); });
});
test('the two lines of the coordinator still fit their files', () => { for (const [name, mark] of [['src/contracts/place.ts', "'469055523'"], ['src/app/modules.ts', 'places/piville/module.ts']] as const) { const now = readFileSync(new URL(name, ROOT), 'utf8'); assert.ok((edit(now, '/' + name) ?? now).includes(mark), name); } });
test('anchors in front of the doors stand on open ground, the others on a floor', () => {
  const w = merged(); for (const f of floorsOf()) w.registerFloor(site.id, f); assert.deepEqual(site.anchors.slice(0, 5).map((a) => a.id), ['piville.front', 'piville.cafe', 'piville.studio', 'piville.deck', 'piville.bridge']);
  for (const a of site.anchors) { const [x, z] = game(a.position[0]!, a.position[2]!), g = w.ground(x, z, a.position[1]! + UP + 0.1)!; assert.ok(Math.abs(g.y - UP - a.position[1]!) < 0.2, a.id + ' floats ' + (a.position[1]! + UP - g.y).toFixed(2)); }
  const front = site.anchors[0]!, [x, z] = game(front.position[0]!, front.position[2]!), way = w.route({ x: -326, y: 12, z: 199 }, { x, y: 0, z }, 'walk'); assert.ok(way && Math.hypot(way.at(-1)!.x - x, way.at(-1)!.z - z) < 8, 'no walk from the sidewalk');
});

const context = new Proxy({}, { get: () => () => undefined, set: () => true }); Object.assign(globalThis, { self: globalThis, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
function stage(o: { slow?: boolean; map?: unknown } = {}) {
  const scene = new Scene(), camera = new PerspectiveCamera(), places: PlaceDefinition[] = [], statics = new Set<string>(), cache = new Map<string, Promise<unknown>>(), gates: (() => void)[] = [], live = new Set<Texture>();
  const read = async (id: string): Promise<unknown> => { const e = byId.get(id); if (!e) { const t = new Texture(); return t; } if (o.slow) await new Promise<void>((f) => { gates.push(f); }); const b = readFileSync(new URL('public/' + e.url, ROOT)); if (e.type === 'glb') return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes(b), ''); if (e.type === 'texture') { const t = new Texture(); live.add(t); t.addEventListener('dispose', () => { live.delete(t); }); return t; } return bytes(b); };
  const assets = { has: (id: string) => byId.has(id), load: (id: string) => { let p = cache.get(id); if (!p) { p = read(id); cache.set(id, p); } return p; }, release: (id: string) => { cache.delete(id); } };
  const s = { scene, camera, assets, world: o.map ?? merged(), materials: { get: () => new MeshStandardNodeMaterial(), variant: () => new MeshStandardNodeMaterial() }, places: { register: (p: PlaceDefinition) => { places.push(p); } }, entities: { playerId: 1, get: () => null }, physics: { addStatic: (n: string) => { statics.add(n); return 1; }, removeOwner: (n: string) => { statics.delete(n); } }, environment: { night: 1, wetness: 0, rain: 0 } } as unknown as Services;
  const rest = async (): Promise<void> => { for (let i = 0; i < 40; i++) { while (gates.length) gates.shift()!(); await new Promise((f) => setTimeout(f, 2)); } };
  const module = createModule(s), models = (): Mesh['parent'][] => scene.children.filter((c) => /^piville\.(lod|int)/.test(c.name)), shown = (): string[] => models().filter((c) => c!.visible).map((c) => c!.name).sort(), stand = (x: number, z: number): void => { const [gx, gz] = game(x, z); camera.position.set(gx, 20, gz); const f = { frameDt: 0.016, alpha: 1, tick: 0 }; module.frame!.stream!(f); module.frame!.animate!(f); };
  return { scene, module, places, statics, live, shown, models, stand, rest, start: async () => { const go = module.init(); await rest(); await go; }, look: async (x: number, z: number) => { stand(x, z); await rest(); stand(x, z); return shown(); } };
}
test('the module shows the right model at every distance and leaves nothing behind', async () => {
  const g = stage(); await g.start(); assert.deepEqual(g.places.map((p) => p.id), ['piville']); assert.ok(g.statics.has('piville')); assert.ok(g.places[0]!.anchors.some((a) => a.kind === 'door'));
  assert.deepEqual(await g.look(500, 0), ['piville.lod2']); assert.deepEqual(await g.look(-120, 0), ['piville.lod1']); assert.deepEqual(await g.look(-15, 2), ['piville.interior', 'piville.lod0']); assert.equal(g.live.size, 3);
  for (const o of g.models()) o!.traverse((c) => { if (c instanceof Mesh) { const n = c.name; if (o!.name.endsWith('interior') || o!.name.endsWith('lod2') || /^(clear|glass|lamp|sign|paint)$/.test(n)) assert.equal(c.castShadow, false, o!.name + ' ' + n); } });
  const lights = g.scene.children.filter((c) => c.name === 'piville.light') as unknown as { intensity: number }[]; assert.equal(lights.length, LAMPS.length); assert.ok(lights.every((l) => l.intensity > 0)); for (const t of g.live) assert.ok(t.colorSpace === NoColorSpace || t.anisotropy === 8);
  assert.deepEqual(await g.look(500, 0), ['piville.lod2']); assert.equal(g.live.size, 1); assert.ok(lights.every((l) => l.intensity === 0)); g.module.dispose(); await g.rest(); assert.equal(g.models().length, 0); assert.equal(g.live.size, 0); assert.equal(g.statics.size, 0); assert.equal(g.scene.children.length, 0);
});
test('leaving and coming back while files are on their way leaves one model', async () => { const g = stage({ slow: true }); await g.start(); for (const x of [-15, 500, -15, 500]) g.stand(x, 0); await g.rest(); g.stand(500, 0); assert.deepEqual(g.shown(), ['piville.lod2']); assert.equal(g.models().length, 1); g.stand(-15, 0); g.module.dispose(); await g.rest(); assert.equal(g.models().length, 0); });
test('without its line in PLACE_BUILDING_IDS the module stays away', async () => { const w = merged(), warn = console.warn, said: string[] = []; console.warn = (m: string) => { said.push(m); }; try { const g = stage({ map: { ...w, building: () => ({ owner: 'city' }) } }); await g.start(); assert.equal(g.places.length, 0); assert.equal(g.scene.children.length, 0); assert.match(said.join(), /469055523/); } finally { console.warn = warn; } });
