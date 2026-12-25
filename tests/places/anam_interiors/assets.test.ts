import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { WorldFile } from '../../../src/world/data.ts';
import { BUILDING_IDS, OPENINGS, SITES } from '../../../src/places/anam_interiors/sites.ts';
import { floorsOf, readCollision } from '../../../src/places/anam_interiors/site.ts';

const root = new URL('../../../', import.meta.url), at = (p: string): Buffer => readFileSync(new URL(p, root));
const base = 'public/assets/landmarks/anam_interiors/';
interface Gltf { meshes: { primitives: { indices: number; material: number }[] }[]; accessors: { count: number }[] }
const model = (site: string, part: string): Gltf => { const b = at(base + site + '/' + part + '.glb'); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Gltf; };
const triangles = (g: Gltf): number => g.meshes.reduce((n, m) => n + m.primitives.reduce((k, p) => k + g.accessors[p.indices]!.count / 3, 0), 0);
const world = (): WorldFile => JSON.parse(at('public/data/world.json').toString()) as WorldFile;

test('models stay within their budgets and get cheaper with distance', () => {
  for (const s of SITES) {
    const near = triangles(model(s.id, 'lod0')), mid = triangles(model(s.id, 'lod1')), far = triangles(model(s.id, 'lod2'));
    assert.ok(near + triangles(model(s.id, 'interior')) <= 45000, s.id); assert.ok(mid <= 14000 && far <= 3000, s.id);
    assert.ok(near > mid && mid > far, s.id + ' ' + [near, mid, far].join(' '));
    const b = at(base + s.id + '/collision.bin');
    assert.ok(readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer).indices.length / 3 <= 6000, s.id);
  }
});
test('every file is listed with its real size and hash as original work', () => {
  const { assets } = JSON.parse(at(base + 'manifest.json').toString()) as { assets: { id: string; url: string; bytes: number; sha256: string; licence: string }[] };
  assert.ok(assets.length > 40);
  for (const a of assets) {
    const f = at('public/' + a.url);
    assert.equal(f.length, a.bytes, a.id); assert.equal(createHash('sha256').update(f).digest('hex'), a.sha256, a.id); assert.equal(a.licence, 'project-original', a.id);
  }
});
test('building ids are on the map once, and the union and the memorial hall are two houses', () => {
  const ids = world().buildings.map((b) => b.id as string);
  assert.equal(new Set(BUILDING_IDS).size, BUILDING_IDS.length);
  for (const id of BUILDING_IDS) assert.equal(ids.filter((q) => q === id).length, 1, id);
  assert.ok(BUILDING_IDS.includes('435326231') && BUILDING_IDS.includes('435326230'));
});
test('the map patch adds its openings, keeps all others and changes nothing the second time', () => {
  const out = mkdtempSync(join(tmpdir(), 'anam-')), script = new URL('assets-src/landmarks/anam_interiors/ground/world_patch.py', root).pathname;
  try {
    const was = world().holes.filter((h) => !(OPENINGS.holes as readonly string[]).includes(h.id));
    execFileSync('python3', [script, '--out', out]);
    const once = readFileSync(join(out, 'world.json')), nav = readFileSync(join(out, 'nav.bin')), now = (JSON.parse(once.toString()) as WorldFile).holes;
    assert.deepEqual(now.slice(0, was.length), was); assert.deepEqual(now.slice(was.length).map((h) => h.id), [...OPENINGS.holes]);
    assert.equal(nav.length, at('public/data/nav.bin').length);
    execFileSync('python3', [script, '--data', out, '--out', out]);
    assert.ok(once.equals(readFileSync(join(out, 'world.json'))) && nav.equals(readFileSync(join(out, 'nav.bin'))));
  } finally { rmSync(out, { recursive: true, force: true }); }
});
test('rooms are high enough to stand in', () => { for (const s of SITES) for (const f of floorsOf(s)) assert.ok(f.ring.length >= 3 && f.ceilingY > f.y + 1.9, s.id + ' ' + f.id); });
