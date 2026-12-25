import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { WorldFile } from '../../../src/world/data.ts';
import { createWorld } from '../../../src/world/world.ts';
import { holeTouchesCell } from '../../../src/physics/static.ts';
import { SITES } from '../../../src/places/hana_sci/sites.ts';
import { distanceTo, floorsOf, pickLevel, readCollision, toGame, toSite } from '../../../src/places/hana_sci/site.ts';

const root = new URL('../../../', import.meta.url), at = (p: string): Buffer => readFileSync(new URL(p, root));
const bytes = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const base = 'public/assets/landmarks/hana_sci/';
interface Gltf { nodes: { name: string; mesh: number }[]; meshes: { primitives: { indices: number; material: number; attributes: Record<string, number> }[] }[]; accessors: { count: number; min?: number[]; max?: number[] }[]; materials: { name: string }[] }
const model = (site: string, part: string): Gltf => { const b = at(base + site + '/' + part + '.glb'); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Gltf; };
const triangles = (g: Gltf): number => g.meshes.reduce((n, m) => n + m.primitives.reduce((k, p) => k + g.accessors[p.indices]!.count / 3, 0), 0);

test('models stay within their budgets', () => {
  for (const s of SITES) {
    const near = triangles(model(s.id, 'lod0')), rooms = triangles(model(s.id, 'interior')), far = model(s.id, 'lod2');
    assert.ok(near + rooms <= 45000, s.id + ' near ' + (near + rooms));
    assert.ok(triangles(model(s.id, 'lod1')) <= 14000); assert.ok(triangles(far) <= 3000, s.id + ' far ' + triangles(far));
    assert.ok(new Set(far.meshes.flatMap((m) => m.primitives.map((p) => p.material))).size <= 4);
    assert.ok(readCollision(bytes(at(base + s.id + '/collision.bin'))).indices.length / 3 <= 6000);
  }
});
test('every file is listed with its real size and hash as original work', () => {
  const { assets } = JSON.parse(at(base + 'manifest.json').toString()) as { assets: { id: string; url: string; bytes: number; sha256: string; licence: string }[] };
  for (const a of assets) {
    const f = at('public/' + a.url);
    assert.equal(f.length, a.bytes, a.id); assert.equal(createHash('sha256').update(f).digest('hex'), a.sha256, a.id); assert.equal(a.licence, 'project-original');
  }
  for (const s of SITES) for (const p of ['lod0', 'lod1', 'lod2', 'interior', 'collision', 'lod0_light', 'interior_light']) assert.ok(assets.some((a) => a.id === 'hana_sci.' + s.id + '.' + p), s.id + ' ' + p);
});
/** What the models cover themselves: x and z ranges of COVERED in ground.py, with the outer rim of the eastern court and the steps of the plaza door. */
const COVERED = [[-114, -82.5, -46.8, -30.8], [-117.2, -113, -47.8, -29.8], [-82.7, -61.4, -49.7, -27.9], [8.2, 29, -43.3, -32], [3.6, 8.2, -42.65, -32.65], [28.8, 57.82, -46.6, -29]] as const;
test('opened ground outside the buildings is rebuilt at the height of the terrain', () => {
  const file = JSON.parse(at('public/data/world.json').toString()) as WorldFile, world = createWorld(file, bytes(at('public/data/nav.bin'))), t = world.terrain;
  const { holes } = JSON.parse(at('assets-src/landmarks/hana_sci/ground/holes.json').toString()) as Pick<WorldFile, 'holes'>, meshes = SITES.map((s) => readCollision(bytes(at(base + s.id + '/collision.bin'))));
  /** Highest collision surface at or below y in the site frame. */
  const near = (x: number, z: number): [Float32Array, Uint32Array][] => meshes.map(({ vertices: v, indices: q }) => {
    const out: number[] = [], off = (i: number, k: number, c: number): boolean => { const a = [v[q[i]! * 3 + k]!, v[q[i + 1]! * 3 + k]!, v[q[i + 2]! * 3 + k]!]; return Math.max(...a) < c - 3 || Math.min(...a) > c + 3; };
    for (let i = 0; i < q.length; i += 3) if (!off(i, 0, x) && !off(i, 2, z)) out.push(q[i]!, q[i + 1]!, q[i + 2]!);
    return [v, Uint32Array.from(out)];
  });
  const under = (tris: [Float32Array, Uint32Array][], x: number, z: number, y: number): number => {
    let best = -Infinity;
    for (const [v, q] of tris) for (let i = 0; i < q.length; i += 3) {
      const [a, b, c] = [q[i]! * 3, q[i + 1]! * 3, q[i + 2]! * 3], x0 = v[a]!, z0 = v[a + 2]!, ux = v[b]! - x0, uz = v[b + 2]! - z0, wx = v[c]! - x0, wz = v[c + 2]! - z0, d = ux * wz - uz * wx;
      if (Math.abs(d) < 1e-9) continue;
      const r = ((x - x0) * wz - (z - z0) * wx) / d, k = (ux * (z - z0) - uz * (x - x0)) / d;
      if (r < -1e-6 || k < -1e-6 || r + k > 1 + 1e-6) continue;
      const h = v[a + 1]! + (v[b + 1]! - v[a + 1]!) * r + (v[c + 1]! - v[a + 1]!) * k;
      if (h <= y && h > best) best = h;
    }
    return best;
  };
  let seen = 0;
  for (const hole of holes) for (let iz = 0; iz < t.nz - 1; iz++) for (let ix = 0; ix < t.nx - 1; ix++) {
    const gx = t.x0 + ix * t.step, gz = t.z0 + iz * t.step;
    if (gx < -850 || gx > -580 || gz < 280 || gz > 480 || !holeTouchesCell(t, ix, iz, hole)) continue;
    const tris = near(...toSite(SITES[0], gx + t.step / 2, gz + t.step / 2));
    for (let k = 0; k < 81; k++) {
      // Walls along the courts end 1 m above the ground. Anything higher is a roof and holds nobody, except for the ground floor of the library on its slope.
      const x = gx + (0.06 + 0.11 * (k % 9)) * t.step, z = gz + (0.04 + 0.112 * Math.floor(k / 9)) * t.step, [a, b] = toSite(SITES[0], x, z), h = under(tris, a, b, Math.max(world.terrainHeight(x, z) + 1.2, hole.id === 'science_library' ? 9.85 : 0));
      // West of the lounge the library is a closed volume that nobody enters.
      if (hole.id === 'science_library' && a < -36.4) continue;
      assert.ok(h > 2.19, 'nothing to stand on at ' + a.toFixed(1) + ', ' + b.toFixed(1));
      const open = under(tris, a, b, world.terrainHeight(x, z) + 0.02), covered = hole.id === 'science_library' || COVERED.some(([x0, x1, z0, z1]) => a > x0 - 0.02 && a < x1 + 0.02 && b > z0 - 0.02 && b < z1 + 0.02);
      if (!covered) { seen++; assert.ok(Math.abs(open - world.terrainHeight(x, z)) < 0.011, 'ground at ' + a.toFixed(1) + ', ' + b.toFixed(1) + ' is ' + open.toFixed(3) + ', terrain ' + world.terrainHeight(x, z).toFixed(3)); }
    }
  }
  assert.ok(seen > 2500, 'only ' + seen + ' points checked');
});
test('doors are at least 2.2 m wide and 2.4 m high, and entrance steps at most 18 cm', () => {
  const all = SITES.map((s) => readCollision(bytes(at(base + s.id + '/collision.bin'))));
  /** Triangles that reach into a rectangle of the site frame. */
  const within = (x0: number, x1: number, z0: number, z1: number): typeof all => all.map(({ vertices: v, indices: q }) => {
    const out: number[] = [], misses = (i: number, k: number, lo: number, hi: number): boolean => { const a = [v[q[i]! * 3 + k]!, v[q[i + 1]! * 3 + k]!, v[q[i + 2]! * 3 + k]!]; return Math.max(...a) < lo || Math.min(...a) > hi; };
    for (let i = 0; i < q.length; i += 3) if (!misses(i, 0, x0, x1) && !misses(i, 2, z0, z1)) out.push(q[i]!, q[i + 1]!, q[i + 2]!);
    return { vertices: v, indices: Uint32Array.from(out) };
  });
  let meshes = all;
  /** Whether something stands between two points of the site frame. */
  const blocked = (p: readonly number[], q: readonly number[]): boolean => {
    const d = [0, 1, 2].map((k) => q[k]! - p[k]!) as [number, number, number], cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!], dot = (a: number[], b: number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    return meshes.some(({ vertices: v, indices: n }) => {
      for (let i = 0; i < n.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => [...v.subarray(n[i + k]! * 3, n[i + k]! * 3 + 3)]) as [number[], number[], number[]];
        if ([0, 1, 2].some((k) => Math.max(a[k]!, b[k]!, c[k]!) < Math.min(p[k]!, q[k]!) - 1e-4 || Math.min(a[k]!, b[k]!, c[k]!) > Math.max(p[k]!, q[k]!) + 1e-4)) continue;
        const e = b.map((x, k) => x - a[k]!), f = c.map((x, k) => x - a[k]!), h = cross(d, f), det = dot(e, h);
        if (Math.abs(det) < 1e-9) continue;
        const s = a.map((x, k) => p[k]! - x), u = dot(s, h) / det, g = cross(s, e), w = dot(d, g) / det, t = dot(f, g) / det;
        if (u >= 0 && w >= 0 && u + w <= 1 && t >= 0 && t <= 1) return true;
      }
      return false;
    });
  };
  // name, middle of the door, floor, direction through it
  for (const [name, x, z, y, along] of [['gate of Hana Square', -116.4, -38.8, 6.32, 'x'], ['atrium to the court', -82.5, -38.8, 2.2, 'x'], ['court to the basement', -61.8, -37.65, 2.2, 'x'], ['pavilion, basement', 29, -37.65, 2.2, 'x'], ['pavilion, plaza', 8.2, -37.65, 9.4, 'x'], ['library', 0, 3.6, 9.8, 'z']] as const) {
    meshes = along === 'x' ? within(x - 1, x + 1, z - 5, z + 5) : within(x - 5, x + 5, z - 1, z + 1);
    let best = 0, run = 0;
    for (let k = -90; k <= 90; k++) {
      const o = k * 0.05, free = [0.2, 0.7, 1.2, 1.7, 2.2, 2.4].every((h) => along === 'x' ? !blocked([x - 0.6, y + h, z + o + 0.003], [x + 0.6, y + h, z + o + 0.003]) : !blocked([x + o + 0.003, y + h, z - 0.7], [x + o + 0.003, y + h, z + 0.7]));
      run = free ? run + 0.05 : 0; best = Math.max(best, run);
    }
    assert.ok(best >= 2.2, name + ' is ' + best.toFixed(2) + ' m wide'); assert.ok(best < 8.9, name + ' was not found');
  }
  const world = createWorld(JSON.parse(at('public/data/world.json').toString()) as WorldFile, bytes(at('public/data/nav.bin')));
  /** Highest rise between points 2 cm apart on a line, with the ground of the city and what the models put on it. */
  const rise = (p: readonly [number, number], q: readonly [number, number], y: number): number => {
    meshes = within(Math.min(p[0], q[0]) - 0.1, Math.max(p[0], q[0]) + 0.1, Math.min(p[1], q[1]) - 0.1, Math.max(p[1], q[1]) + 0.1);
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.02); let last = Infinity, most = 0;
    for (let i = 0; i <= n; i++) {
      const x = p[0] + (q[0] - p[0]) * i / n, z = p[1] + (q[1] - p[1]) * i / n; let h = world.terrainHeight(...toGame(SITES[0], x, z));
      for (const { vertices: v, indices: m } of meshes) for (let k = 0; k < m.length; k += 3) {
        const a = m[k]! * 3, b = m[k + 1]! * 3, c = m[k + 2]! * 3, ux = v[b]! - v[a]!, uz = v[b + 2]! - v[a + 2]!, wx = v[c]! - v[a]!, wz = v[c + 2]! - v[a + 2]!, d = ux * wz - uz * wx;
        if (Math.abs(d) < 1e-9) continue;
        const r = ((x - v[a]!) * wz - (z - v[a + 2]!) * wx) / d, s = (ux * (z - v[a + 2]!) - uz * (x - v[a]!)) / d, g = v[a + 1]! + (v[b + 1]! - v[a + 1]!) * r + (v[c + 1]! - v[a + 1]!) * s;
        if (r >= -1e-6 && s >= -1e-6 && r + s <= 1 + 1e-6 && g <= y + 0.02 && g > h) h = g;
      }
      if (i) most = Math.max(most, h - last);
      last = h;
    }
    return most;
  };
  for (const z of [-41.4, -36.2]) { const r = rise([-120, z], [-115.5, z], 6.32); assert.ok(r <= 0.18, 'gate, z ' + z + ': ' + r.toFixed(3)); }
  for (const z of [-38.9, -37.65, -36.4]) { const r = rise([2, z], [7.8, z], 9.4); assert.ok(r <= 0.18, 'plaza door, z ' + z + ': ' + r.toFixed(3)); }
  for (const x of [-8, -4, -1, 1, 4, 8]) { const r = rise([x, -3], [x, 1.9], 9.8); assert.ok(r <= 0.18, 'front steps, x ' + x + ': ' + r.toFixed(3)); }
});
test('floors and stairs follow the brief', () => {
  for (const s of SITES) for (const f of floorsOf(s)) assert.ok(f.ring.length >= 3 && f.ceilingY > f.y + 1.9, s.id + ' ' + f.id);
  // Flights are stored in bands of three steps, so neighbours of one flight differ by at most three risers of 18 cm.
  for (const s of SITES) {
    const bands = new Map<string, number[]>();
    for (const f of s.floors) { const m = /^(.*)_(\d+)$/.exec(f.id); if (m && /stair|front|court_(low|high)|east_\d|pav_|main_(low|high)|under_(low|high)/.test(m[1]!)) bands.set(m[1]!, [...(bands.get(m[1]!) ?? []), f.y]); }
    assert.ok(bands.size >= 5, s.id);
    for (const [n, ys] of bands) { ys.sort((a, b) => a - b); for (let i = 1; i < ys.length; i++) assert.ok(ys[i]! - ys[i - 1]! <= 0.541, s.id + ' ' + n + ' climbs ' + (ys[i]! - ys[i - 1]!)); }
  }
});
test('distance and choice of model', () => {
  const s = SITES[1], [x, z] = toGame(s, 0, -50.9);
  assert.ok(Math.abs(distanceTo(s, x, z) - 50) < 1e-6);
  assert.equal(pickLevel(2, 59), 0); assert.equal(pickLevel(0, 70), 0); assert.equal(pickLevel(0, 73), 1); assert.equal(pickLevel(1, 183), 2);
  assert.ok(existsSync(new URL('assets-src/landmarks/hana_sci/ground/city_mesh.patch', root)));
});
