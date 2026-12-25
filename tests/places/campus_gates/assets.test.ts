import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { SITES } from '../../../src/places/campus_gates/sites.ts';
import { readAssets } from '../../../vite.config.ts';

const root = new URL('../../../', import.meta.url), dir = new URL('public/assets/landmarks/campus_gates/', root);
interface Doc { meshes: { primitives: { indices: number; material: number }[] }[]; materials: { name: string }[]; accessors: { count: number }[] }
const glb = (id: string, part: string): Doc => { const b = readFileSync(new URL(id + '/' + part + '.glb', dir)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Doc; };
const triangles = (d: Doc): number => d.meshes.flatMap((m) => m.primitives).reduce((s, p) => s + d.accessors[p.indices]!.count / 3, 0);

test('every level stays within its budget, and each one is lighter than the one before', () => {
  let near = 0; for (const { id, rooms } of SITES) { const [a, b, c] = ['lod0', 'lod1', 'lod2'].map((p) => triangles(glb(id, p))) as [number, number, number], inner = rooms ? triangles(glb(id, 'interior')) : 0; near += a + inner; assert.ok(a + inner <= 16000, id + ' near ' + (a + inner)); assert.ok(b <= 6000, id + ' middle ' + b); assert.ok(c <= 2000, id + ' far ' + c); assert.ok(a > b && b > c, id + ' ' + [a, b, c].join()); assert.ok(glb(id, 'lod2').materials.length <= 5, id + ' far has ' + glb(id, 'lod2').materials.length + ' surfaces'); }
  assert.ok(near <= 45000, 'all gates together ' + near);
});
test('every file is listed with its true size and SHA-256, made by the project, below 20 MiB, and none is left out', () => {
  const list = (JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8')) as { assets: { id: string; url: string; bytes: number; sha256: string; licence: string; sourceUrl: string | null }[] }).assets, seen = new Set(list.map((a) => a.url));
  for (const a of list) { const b = readFileSync(new URL('public/' + a.url, root)); assert.equal(b.length, a.bytes, a.id); assert.equal(createHash('sha256').update(b).digest('hex'), a.sha256, a.id); assert.equal(a.licence, 'project-original', a.id); assert.equal(a.sourceUrl, null, a.id); assert.ok(b.length < 20 * 1024 * 1024, a.id); }
  for (const f of readdirSync(dir)) if (statSync(new URL(f, dir)).isDirectory()) for (const n of readdirSync(new URL(f, dir))) if (!n.startsWith('.')) assert.ok(seen.has('assets/landmarks/campus_gates/' + f + '/' + n), f + '/' + n);
  assert.equal(list.length, seen.size);
});
test('the asset check of the public build has nothing against this lane', () => {
  const path = root.pathname; assert.ok(readAssets(path, false).filter((a) => a.lane === 'campus_gates').length > 40);
  // Data of other lanes may still be refused there. Nothing of this one may be among it.
  try { readAssets(path, true); } catch (e) { assert.doesNotMatch(String(e), /campus_gates/); }
});
test('the far models use only surfaces without pictures, and no reference photograph came along', () => {
  for (const { id } of SITES) for (const m of glb(id, 'lod2').materials) assert.ok(['ashlar', 'rubble', 'zinc', 'metal', 'glass', 'bars'].includes(m.name), id + ' ' + m.name);
  for (const f of readdirSync(dir, { recursive: true }) as string[]) assert.doesNotMatch(f, /kakao|naver|\.jpe?g$/i); assert.ok(existsSync(new URL('assets-src/landmarks/campus_gates/DESIGN.md', root)));
});
