/** Files, budgets and the changes that the parent makes. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import { BUILDING_IDS } from '../../../src/places/hospital_district/module.ts';
import { TRIPO } from '../../../src/places/hospital_district/props.ts';
import { readAssets } from '../../../vite.config.ts';
import { bytes, folder, KINDS, PROPS, SITES, world } from './support.ts';
import { patched } from './wiring.mjs';

interface Doc { extensionsUsed?: string[]; meshes: { name: string; primitives: { indices: number; attributes: Record<string, number> }[] }[]; materials: { name: string }[]; accessors: { count: number; componentType: number }[] }
const glb = (n: string): Doc => { const b = bytes(n + '.glb'); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Doc; };
const triangles = (d: Doc): number => d.meshes.flatMap((m) => m.primitives).reduce((s, p) => s + d.accessors[p.indices]!.count / 3, 0);
const root = new URL('../../../', import.meta.url).pathname, files = (d: string): string[] => readdirSync(new URL(d, folder), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(d + e.name + '/') : [d + e.name]));

test('every building has three levels of detail that get lighter, within the budget of a landmark', () => {
  for (const s of SITES) {
    const [near, middle, far] = ['lod0', 'lod1', 'lod2'].map((l) => triangles(glb(s.id + '/' + l))) as [number, number, number], rooms = s.light ? triangles(glb(s.id + '/interior')) : 0;
    assert.ok(near > middle && middle > far, s.id + ': ' + [near, middle, far].join()); assert.ok(near + rooms <= 45000, s.id + ' near ' + (near + rooms)); assert.ok(middle <= 14000, s.id + ' middle ' + middle); assert.ok(far <= 3000, s.id + ' far ' + far);
  }
});
test('one draw for every surface, and far models know four surfaces at most', () => {
  for (const s of SITES) { for (const l of ['lod0', 'lod1', 'lod2', ...(s.light ? ['interior'] : [])]) { const d = glb(s.id + '/' + l); assert.equal(new Set(d.materials.map((m) => m.name)).size, d.meshes.length, s.id + ' ' + l); assert.ok(d.meshes.length <= 16, s.id + ' ' + l + ' ' + d.meshes.length); } assert.ok(glb(s.id + '/lod2').meshes.length <= 5, s.id + ' far draws ' + glb(s.id + '/lod2').meshes.length); }
});
test('every file is listed with its true size and hash, is our own work, is below 20 MiB, and none is left out', () => {
  const list = (JSON.parse(bytes('manifest.json').toString()) as { assets: AssetEntry[] }).assets, urls = new Set(list.map((a) => a.url));
  for (const a of list) { const b = readFileSync(root + 'public/' + a.url); assert.equal(b.length, a.bytes, a.id); assert.equal(createHash('sha256').update(b).digest('hex'), a.sha256, a.id); assert.equal(a.licence, 'project-original'); assert.equal(a.lane, 'hospital_district'); assert.ok(b.length < 20 * 1024 * 1024, a.id); }
  for (const f of files('')) if (!f.endsWith('manifest.json')) assert.ok(urls.has('assets/landmarks/hospital_district/' + f), f + ' is not listed'); assert.equal(readAssets(root, false).filter((a) => a.lane === 'hospital_district').length, list.length);
  assert.ok(files('').reduce((s, f) => s + statSync(new URL(f, folder)).size, 0) < 25e6);
});
test('models are packed with meshopt and keep valid vertex formats', () => {
  for (const f of files('').filter((q) => q.endsWith('.glb'))) {
    const d = glb(f.slice(0, -4));
    assert.ok(d.extensionsUsed?.includes('EXT_meshopt_compression'), f);
    if (f.startsWith('tripo/')) {
      assert.ok(d.extensionsUsed?.includes('KHR_texture_basisu'), f + ' lacks KHR_texture_basisu');
      for (const m of d.meshes) for (const p of m.primitives) assert.ok([5122, 5126].includes(d.accessors[p.attributes.POSITION!]!.componentType), f + ' ' + m.name);
    } else {
      for (const m of d.meshes) for (const p of m.primitives) assert.equal(d.accessors[p.attributes.POSITION!]!.componentType, 5126, f + ' ' + m.name);
    }
  }
});
test('the patch still fits: module, buildings, names of halls and rooms', () => {
  const code = patched(), place = code['src/contracts/place.ts']!, modules = code['src/app/modules.ts']!, halls = code['src/ui/halls.ts']!;
  for (const id of BUILDING_IDS) { assert.ok(place.includes("'" + id + "'"), id); assert.ok(halls.includes("'" + id + "'"), id); assert.ok(world.building(id as never), id + ' is not on the map'); }
  const order = /MODULES[^=]*= \[([^\]]*)\]/.exec(modules)![1]!.split(',').map((q) => q.trim()); assert.ok(order.indexOf('hospitalDistrict') > Math.max(...['medice', 'physics', 'city'].map((q) => order.indexOf(q)))); assert.ok(order.indexOf('hospitalDistrict') < order.indexOf('ui'));
  for (const s of SITES) if (s.id !== 'walks') assert.ok(halls.includes("hall('hospital_district." + s.id + "'"), s.id);
  for (const s of SITES.filter((q) => q.light)) { const row = halls.split('\n').find((l) => l.startsWith("  'hospital_district." + s.id + "': {"))!; for (const f of s.floors.filter((q) => q.ceilingY < 100)) assert.match(row, new RegExp('\\b' + f.id.replace(/_\d+$/, '') + ':'), s.id + ' ' + f.id); }
});
test('the houses of the hospital stay with medice', () => { for (const id of ['26628714', '1342060850', '1342060851']) assert.ok(!BUILDING_IDS.includes(id)); assert.equal(new Set(BUILDING_IDS).size, BUILDING_IDS.length); });
test('every thing that is placed has a model in both levels and a solid', () => {
  const own = [0, 1].map((l) => new Set(glb('props/lod' + l).materials.map((m) => m.name.split('|')[0]!))) as [Set<string>, Set<string>];
  const tripoFiles = new Set(files('tripo/').map((f) => f.replace(/^tripo\//, '')));
  for (const k of new Set(PROPS.map((p) => p.kind))) {
    const tripo = TRIPO[k];
    if (tripo) {
      assert.ok(tripoFiles.has(tripo + '.lod0.glb') && tripoFiles.has(tripo + '.lod1.glb'), k + ' missing tripo lods');
      assert.ok(triangles(glb('tripo/' + tripo + '.lod1')) < triangles(glb('tripo/' + tripo + '.lod0')), k + ' lod1 not lighter');
    } else {
      assert.ok(own[0].has(k) && own[1].has(k), k);
    }
    assert.ok(KINDS[k]!.boxes.length > 0, k);
  }
  for (const k of ['er_arch', 'er_pylon', 'barrier', 'er_canopy', 'wheelchair_bay', 'stretcher_bay', 'shuttle_shelter', 'pergola', 'garden_lamp', 'bench', 'cone', 'parking_sign', 'guide_board', 'monument', 'hosp_kiosk', 'pharmacy_sign']) assert.ok(PROPS.some((p) => p.kind === k), k + ' stands nowhere');
});
