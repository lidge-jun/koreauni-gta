import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { NAV_EDGE_WORDS, NAV_HEADER_WORDS, NAV_NODE_WORDS, NAV_WALL_WORDS, NavEdgeFlag, NavNodeFlag } from '../../../src/contracts/nav.ts';
import { distanceTo, floorsOf, pickLevel, readCollision, toGame, toSite } from '../../../src/places/hana_sci/site.ts';
import { site } from '../../../src/places/science_plaza/generated/site.ts';
import { assetFor } from '../../../src/places/science_plaza/materials.ts';
import { createWorld } from '../../../src/world/world.ts';
import { at, base, bytes, isPatched, patched, present, root } from './support.ts';

interface Gltf { nodes: { name: string; mesh: number }[]; meshes: { primitives: { indices: number; material: number; attributes: Record<string, number> }[] }[]; accessors: { count: number; min?: number[]; max?: number[] }[]; materials: { name: string }[] }
const model = (part: string): Gltf => { const b = at(base + part + '.glb'); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Gltf; };
const triangles = (g: Gltf): number => g.meshes.reduce((n, m) => n + m.primitives.reduce((k, p) => k + g.accessors[p.indices]!.count / 3, 0), 0);
const mesh = readCollision(bytes(at(base + 'collision.bin')));

test('models stay within their budgets', () => {
  const near = triangles(model('lod0')), rooms = triangles(model('interior')), far = model('lod2');
  assert.ok(near <= 45000 && rooms <= 45000, near + ' and ' + rooms);
  assert.ok(triangles(model('lod1')) <= 16000); assert.ok(triangles(far) <= 4000);
  assert.ok(mesh.indices.length / 3 <= 11000, 'collision ' + mesh.indices.length / 3);
  // One draw call for every material of a model.
  assert.ok(model('lod0').meshes.length <= 20); assert.ok(model('interior').meshes.length <= 16); assert.ok(far.meshes.length <= 3);
});
test('no corner of a model is missing or lost in space', () => {
  for (const part of ['lod0', 'lod1', 'lod2', 'interior']) for (const a of model(part).accessors) if (a.min) for (const [k, [lo, hi]] of ([[-90, 90], [-1, 30], [-90, 120]] as const).entries()) assert.ok(a.min[k]! >= lo && a.max![k]! <= hi, part + ' reaches ' + a.min.join() + ' to ' + a.max!.join());
  assert.ok(mesh.vertices.every(Number.isFinite)); assert.ok(mesh.indices.every((i) => i < mesh.vertices.length / 3));
});
test('every file is listed with its real size and hash as original work', () => {
  const { assets } = JSON.parse(at(base + 'manifest.json').toString()) as { assets: { id: string; url: string; bytes: number; sha256: string; licence: string; sourceUrl: string | null; author: string }[] };
  for (const a of assets) {
    const f = at('public/' + a.url);
    assert.equal(f.length, a.bytes, a.id); assert.equal(createHash('sha256').update(f).digest('hex'), a.sha256, a.id);
    assert.equal(a.licence, 'project-original'); assert.equal(a.sourceUrl, null); assert.equal(a.author, 'project'); assert.ok(a.bytes < 20 * 1024 * 1024, a.id);
  }
  assert.deepEqual(assets.map((a) => a.url.split('/').pop()).sort(), readdirSync(new URL(base, root)).filter((f) => f !== 'manifest.json').sort());
  for (const p of ['lod0', 'lod1', 'lod2', 'interior', 'collision', 'lod0_light', 'interior_light', 'signs_c']) assert.ok(assets.some((a) => a.id === 'science_plaza.' + p), p);
});
test('surfaces come from Hana Square, lettering and light from the plaza', () => {
  assert.equal(assetFor('hana_sci.signs_c'), 'science_plaza.signs_c'); assert.equal(assetFor('hana_sci.granite_c'), 'hana_sci.granite_c');
  assert.equal(assetFor('hana_sci.science_plaza.lod0_light'), 'science_plaza.lod0_light'); assert.equal(assetFor('hana_sci.hana_square.lod0_light'), 'hana_sci.hana_square.lod0_light');
});

const HOLES = ['science_valley', 'science_garden', 'science_stair1', 'science_stair3', 'science_atrium'];
test('the map patch opens the ground, keeps everything else and stays west of x -512', () => {
  const { world, nav } = patched(), w = createWorld(world, nav), before = present();
  assert.ok(HOLES.every((id) => world.holes.some((h) => h.id === id)));
  if (!isPatched()) {
    assert.deepEqual(world.holes.slice(0, before.world.holes.length), before.world.holes, 'older openings stay as they are');
    const t = createWorld(before.world, before.nav).terrain, q = w.terrain; let changed = 0;
    for (let i = 0; i < t.h.length; i++) if (t.h[i] !== q.h[i]) { changed++; assert.ok(t.x0 + (i % t.nx) * t.step < -512, 'sample at x ' + (t.x0 + (i % t.nx) * t.step)); }
    assert.ok(changed > 800, changed + ' samples');
    const ids = new Set(before.world.areas.map((a) => a.id)), old = new Map(before.world.areas.map((a) => [a.id, JSON.stringify(a)]));
    for (const a of world.areas) if (!ids.has(a.id) || old.get(a.id) !== JSON.stringify(a)) assert.ok(a.ring.every(([x]) => x! < -512), a.id);
  }
  const plaza = world.areas.find((a) => a.id === '1448121967')!;
  assert.equal(plaza.name, '자연계 중앙광장'); assert.notEqual(plaza.kind, 'construction');
  // The terrain in nav.bin is the one of world.json, and nodes lie on it.
  const u = new Uint32Array(nav), f = new Float32Array(nav), nodes = u[2]!, edges = u[3]!, ground = NAV_HEADER_WORDS + nodes * NAV_NODE_WORDS + edges * NAV_EDGE_WORDS + u[4]! * NAV_WALL_WORDS + u[8]! * u[9]! + 1 + u[5]!;
  for (let i = 0; i < w.terrain.h.length; i++) assert.ok(Math.abs(f[ground + i]! - w.terrain.h[i]!) < 1e-3);
  const off = NAV_HEADER_WORDS + nodes * NAV_NODE_WORDS, usable = [new Uint8Array(nodes), new Uint8Array(nodes)] as const, rings = world.holes.filter((h) => HOLES.includes(h.id)).map((h) => h.ring);
  const inside = (x: number, z: number, r: readonly (readonly number[])[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i]![1]! > z !== r[j]![1]! > z && x < ((r[j]![0]! - r[i]![0]!) * (z - r[i]![1]!)) / (r[j]![1]! - r[i]![1]!) + r[i]![0]!) c = !c; return c; };
  for (let e = 0; e < edges; e++) {
    const o = off + e * NAV_EDGE_WORDS, a = u[o]!, b = u[o + 1]!, flags = u[o + 5]!;
    if (flags & NavEdgeFlag.Drive) usable[0][a] = usable[0][b] = 1; if (flags & NavEdgeFlag.Walk) usable[1][a] = usable[1][b] = 1;
    const at_ = (k: number): [number, number] => [f[NAV_HEADER_WORDS + k * NAV_NODE_WORDS]!, f[NAV_HEADER_WORDS + k * NAV_NODE_WORDS + 2]!], p = at_(a), q = at_(b);
    if (p[0] > -480 || p[0] < -740 || p[1] < 400 || p[1] > 680) continue;
    for (let k = 0; k <= 10; k++) assert.ok(!rings.some((r) => inside(p[0] + (q[0] - p[0]) * k / 10, p[1] + (q[1] - p[1]) * k / 10, r)), 'a way leads over an opening near ' + p.join());
    if (u[o + 7]! !== 0xffffffff) assert.ok(u[o + 7]! < world.roads.length);
  }
  for (let k = 0; k < nodes; k++) {
    const o = NAV_HEADER_WORDS + k * NAV_NODE_WORDS, flags = u[o + 3]!, x = f[o]!, z = f[o + 2]!;
    if (x > -480 || x < -740 || z < 400 || z > 680) continue;
    if (flags & NavNodeFlag.Drive) assert.ok(usable[0][k], 'node ' + k + ' at ' + x + ', ' + z + ' has no road left'); if (flags & NavNodeFlag.Walk) assert.ok(usable[1][k], 'node ' + k + ' has no way left');
    if (x < -520 && x > -720 && z > 460 && z < 640) assert.ok(Math.abs(f[o + 1]! - w.terrainHeight(x, z)) < 0.7, 'node ' + k + ' hangs at ' + f[o + 1]!);
  }
});
test('running the patch on its own result changes nothing', () => { assert.deepEqual(patched().world.holes.filter((h) => HOLES.includes(h.id)).length, HOLES.length); });

test('opened ground outside the plaza is rebuilt at the height of the terrain', async () => {
  const { holeTouchesCell } = await import('../../../src/physics/static.ts');
  const { world: file, nav } = patched(), world = createWorld(file, nav), t = world.terrain, { vertices: v, indices: q } = mesh;
  const under = (x: number, z: number, y: number): number => {
    let best = -Infinity;
    for (let i = 0; i < q.length; i += 3) {
      const a = q[i]! * 3, b = q[i + 1]! * 3, c = q[i + 2]! * 3, x0 = v[a]!, z0 = v[a + 2]!, ux = v[b]! - x0, uz = v[b + 2]! - z0, wx = v[c]! - x0, wz = v[c + 2]! - z0, d = ux * wz - uz * wx; if (Math.abs(d) < 1e-9) continue;
      const r = ((x - x0) * wz - (z - z0) * wx) / d, k = (ux * (z - z0) - uz * (x - x0)) / d; if (r < -1e-5 || k < -1e-5 || r + k > 1 + 1e-5) continue;
      const h = v[a + 1]! + (v[b + 1]! - v[a + 1]!) * r + (v[c + 1]! - v[a + 1]!) * k; if (h <= y && h > best) best = h;
    }
    return best;
  };
  const rings = file.holes.filter((h) => HOLES.includes(h.id)); let seen = 0, open = 0;
  for (let iz = 0; iz < t.nz - 1; iz++) for (let ix = 0; ix < t.nx - 1; ix++) {
    const gx = t.x0 + ix * t.step, gz = t.z0 + iz * t.step;
    if (gx < -720 || gx > -510 || gz < 420 || gz > 660 || !rings.some((h) => holeTouchesCell(t, ix, iz, h))) continue;
    for (let k = 0; k < 9; k++) {
      const x = gx + (0.17 + 0.33 * (k % 3)) * t.step, z = gz + (0.15 + 0.35 * Math.floor(k / 3)) * t.step, [a, b] = toSite(site, x, z), ground = world.terrainHeight(x, z), h = under(a, b, ground + 0.6);
      assert.ok(h > 2.49, 'nothing to stand on at ' + a.toFixed(1) + ', ' + b.toFixed(1)); seen++;
      if (h < 8) open++;
    }
  }
  assert.ok(seen > 1500 && open > 800, seen + ' points, ' + open + ' below the deck');
});
test('floors, anchors and stairs', () => {
  const floors = floorsOf(site), ids = new Set(site.anchors.map((a) => a.id));
  for (const id of ['gate', 'gate_west', 'gate_east', 'lawn', 'b1_atrium', 'cafe', 'hall', 'lounge', 'roof', 'garden']) assert.ok(ids.has('science_plaza.' + id), id);
  assert.equal(new Set(floors.map((f) => f.id)).size, floors.length, 'names of floors are unique');
  for (const f of floors) assert.ok(f.ring.length >= 3 && f.ceilingY > f.y + 1.9, f.id);
  const bands = new Map<string, number[]>();
  for (const f of site.floors) { const m = /^(stair\d_(?:low|high)|aisle\d+|b1_stair_(?:low|high))_(\d+)$/.exec(f.id); if (m) bands.set(m[1]!, [...(bands.get(m[1]!) ?? []), f.y]); }
  assert.ok(bands.size >= 10, bands.size + ' flights');
  for (const [n, ys] of bands) { ys.sort((a, b) => a - b); for (let i = 1; i < ys.length; i++) assert.ok(ys[i]! - ys[i - 1]! <= 0.541, n + ' climbs ' + (ys[i]! - ys[i - 1]!)); }
});
test('anchors stand on a floor or on the ground', () => {
  const { world: file, nav } = patched(), world = createWorld(file, nav);
  for (const f of floorsOf(site)) world.registerFloor(site.id, f);
  for (const a of site.anchors) {
    if (a.id === 'science_plaza.roof') continue;
    const [x, z] = toGame(site, a.position[0]!, a.position[2]!), g = world.ground(x, z, a.position[1]! + 0.1);
    assert.ok(g && Math.abs(g.y - a.position[1]!) < 0.12, a.id + ' at ' + a.position.join() + ' has ground at ' + g?.y);
  }
});
test('distance and choice of model', () => {
  assert.equal(distanceTo(site, ...toGame(site, 0, 40)), 0); assert.ok(Math.abs(distanceTo(site, ...toGame(site, 0, 140)) - 50) < 1e-6);
  assert.equal(pickLevel(2, 59), 0); assert.equal(pickLevel(0, 73), 1); assert.equal(pickLevel(1, 183), 2);
});
