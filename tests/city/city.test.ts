import type { Texture, WebGPURenderer } from 'three/webgpu';
import { SheetUpload } from '../../src/city/signs/upload.ts';
import { buildProto, sameAs } from '../../src/city/props/protos.ts';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import { stripRows } from '../../src/city/signs/sheet.ts';
import { campusLamps, onCampus, polesOf } from '../../src/city/props/street.ts';
import { buildStairs, onSteps } from '../../src/city/ground/markings.ts';
import { depthBehind } from '../../src/city/shops/front.ts';
import { wallFrame } from '../../src/city/core/geo.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Builder } from '../../src/city/core/geo.ts';
import type { PartData, V3 } from '../../src/city/core/geo.ts';
import { KERB_HEIGHT } from '../../src/city/core/data.ts';
import { buildChunk, buildFar } from '../../src/city/chunk.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { checkShopFile } from '../../src/city/shops/record.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { loadFonts, loadIndex, loadWorld, rawShopFiles, shopFiles } from './helpers.ts';

import { TILE } from '../../src/city/core/merge.ts';
import { FAMILIES, SURFACE_NAMES } from '../../src/city/core/surface.ts';
import { freeUnitSpot } from '../../src/city/buildings/shell.ts';
const world = loadWorld(), ix = loadIndex(world), fonts = loadFonts();
type Shape = { origin: V3; parts: PartData[] };
type Tri = readonly [number, number, number, number, number, number, number, number, number];
const triangles = (g: Shape, keep: (p: PartData) => boolean = () => true): Tri[] => { const out: Tri[] = [], [ox, oy, oz] = g.origin; for (const p of g.parts) if (keep(p)) for (let i = 0; i < p.index.length; i += 3) { const [a, b, c] = [p.index[i] * 3, p.index[i + 1] * 3, p.index[i + 2] * 3], v = p.position; out.push([v[a] + ox, v[a + 1] + oy, v[a + 2] + oz, v[b] + ox, v[b + 1] + oy, v[b + 2] + oz, v[c] + ox, v[c + 1] + oy, v[c + 2] + oz]); } return out; };
/** Height of every upward triangle over a point. */
const over = (list: readonly Tri[], x: number, z: number): number[] => { const out: number[] = []; for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of list) { const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-9) continue; const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d; if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) out.push(ay * u + by * v + cy * (1 - u - v)); } return out; };
const ground = (cx: number, cz: number, index = ix): Shape => { const b = new Builder(chunkOrigin(index, cx, cz)); buildGround(index, cx, cz, b, NEAR); return b.finish(); };

test('the drawn ground lies on terrainHeight, sidewalks exactly one kerb higher, without gaps or overlaps', () => {
  let worst = 0, sidewalks = 0, checked = 0; let seed = 7; const rand = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const [cx, cz] of [[-4, 2], [-4, 3], [0, 0], [0, 1], [-4, 5]]) {
    const list = triangles(ground(cx, cz)).filter((t) => { const nx = (t[4] - t[1]) * (t[8] - t[2]) - (t[5] - t[2]) * (t[7] - t[1]), ny = (t[5] - t[2]) * (t[6] - t[0]) - (t[3] - t[0]) * (t[8] - t[2]), nz = (t[3] - t[0]) * (t[7] - t[1]) - (t[4] - t[1]) * (t[6] - t[0]); return ny / Math.hypot(nx, ny, nz) > 0.3; });
    for (let i = 0; i < 400; i++) {
      const x = cx * 128 + 4 + rand() * 120, z = cz * 128 + 4 + rand() * 120; if (ix.buildingAt(x, z)) continue;
      const ys = over(list, x, z); assert.ok(ys.length >= 1, `gap at ${x.toFixed(2)}, ${z.toFixed(2)}`); const h = world.terrainHeight(x, z), off = ys.map((y) => y - h); checked++;
      assert.ok(Math.max(...off) - Math.min(...off) < 0.02, `two surfaces at ${x.toFixed(2)}, ${z.toFixed(2)}: ${off}`);
      if (off[0] > 0.01) { sidewalks++; assert.ok(off[0] <= KERB_HEIGHT + 0.005, `${off[0]} above the terrain`); } else worst = Math.max(worst, Math.abs(off[0]));
    }
  }
  assert.ok(checked > 800); assert.ok(sidewalks > 40); assert.ok(worst < 0.002, `worst difference ${worst}`);
});
test('neighbouring chunks share their border points', () => {
  // The apron hangs below the border, so only the upper side of the ground is compared.
  const edge = (g: Shape, x: number): [number, number][] => { const s: [number, number][] = []; for (const p of g.parts) if (p.material !== 'kerb') for (let i = 0; i < p.position.length; i += 3) if (Math.abs(p.position[i] + g.origin[0] - x) < 0.001 && p.normal[i / 3 * 4 + 1] > 60) s.push([p.position[i + 1] + g.origin[1], p.position[i + 2] + g.origin[2]]); return s; };
  const t = world.terrain; for (const [cx, cz] of [[0, 1], [-3, 2], [-3, 3], [1, 0]]) {
    const x = t.x0 + Math.ceil((cx * 128 - t.x0) / t.step - 0.5) * t.step, a = edge(ground(cx - 1, cz), x), b = edge(ground(cx, cz), x); assert.ok(a.length > 20);
    for (const [y, z] of a) if (!ix.buildingAt(x + 0.5, z) && !ix.buildingAt(x - 0.5, z)) assert.ok(b.some(([v, w]) => Math.hypot(y - v, z - w) < 0.01), `no partner for ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}`);
  }
});
test('openings in the terrain stay open', () => {
  const ring = [[60, 60], [70, 60], [70, 70], [60, 70]] as const, open = new CityIndex(cityData({ ...world, terrain: world.terrain, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [{ id: 'test', ring }] } as unknown as typeof world, []));
  const list = triangles(ground(0, 0, open)); assert.equal(over(list, 65, 65).length, 0); assert.ok(over(list, 40, 40).length > 0);
});
test('buildings reach the lowest ground and every lightmap place is used once', () => {
  const c = buildChunk(ix, -4, 2, 0, fonts), { lightmap } = c.geo; assert.ok(lightmap && lightmap.width <= 4096 && lightmap.height <= 4096);
  for (const p of [...c.geo.parts, ...buildChunk(ix, -4, 2, 0, fonts, 'detail').geo.parts]) { assert.ok(p.uv1); const full = p.uv1 instanceof Uint16Array ? 65535 : 1; for (const v of Array.from(p.uv1, (n) => n / full)) assert.ok(v >= 0 && v <= 1); for (const v of p.position) assert.ok(Number.isFinite(v)); }
  // Texels of walls: no two triangles that face different ways may share one.
  const owner = new Map<number, number>(); let clash = 0, used = 0;
  for (const p of c.geo.parts) if (p.material === 'solid') for (let i = 0; i < p.index.length; i += 3) { if (!['slab', 'tile'].includes(SURFACE_NAMES[p.normal[p.index[i] * 4 + 3]])) continue; const k = p.index.slice(i, i + 3), us = [...k].map((q) => p.uv1![q * 2] * lightmap.width), vs = [...k].map((q) => p.uv1![q * 2 + 1] * lightmap.height), n = p.normal[k[0] * 4] * 1000 + p.normal[k[0] * 4 + 2]; const u = Math.floor((us[0] + us[1] + us[2]) / 3), v = Math.floor((vs[0] + vs[1] + vs[2]) / 3), key = v * 8192 + u; used++; if (owner.has(key) && owner.get(key) !== n) clash++; owner.set(key, n); }
  assert.ok(used > 100); assert.equal(clash, 0);
  for (const f of ix.footprints.in(-440, 340, -390, 380)) if (f.info.chunk === '-4_2') { const low = Math.min(...f.ring.map(([x, z]) => world.terrainHeight(x, z))), bottom = Math.min(...triangles(c.geo, (p) => p.material === 'solid' && p.tier === 0).filter((t) => t[0] > f.minX - 0.3 && t[0] < f.maxX + 0.3 && t[2] > f.minZ - 0.3 && t[2] < f.maxZ + 0.3).map((t) => Math.min(t[1], t[4], t[7]))); assert.ok(bottom <= low, `${f.info.id} floats ${bottom - low} m`); }
});
test('the same input gives the same chunk', () => { const a = buildChunk(ix, 0, 1, 0, fonts), b = buildChunk(ix, 0, 1, 0, fonts); assert.equal(a.geo.triangles, b.geo.triangles); for (let i = 0; i < a.geo.parts.length; i++) assert.deepEqual(a.geo.parts[i].position, b.geo.parts[i].position); });
test('the simplified city covers every chunk and matches its index ranges', () => { 
  const f = buildFar(ix); let total = 0; assert.ok(f.chunks.length > 150);
  for (const p of f.parts) { let at = 0; for (const b of p.blocks) { assert.equal(b.start, at, `${b.id} does not follow the chunk before it`); assert.ok(f.chunks.some((c) => c === b.id)); at += b.count; } assert.equal(at, p.index.length, p.material); total += at; }
  assert.equal(total / 3, f.triangles);
});
test('joined parts keep their surface, fine parts stay in their square, shadows keep the outline', () => {
  const base = buildChunk(ix, -4, 2, 0, fonts).geo, fine = buildChunk(ix, -4, 2, 0, fonts, 'detail').geo, seen = new Set<string>();
  for (const p of [...base.parts, ...fine.parts]) {
    if ((FAMILIES as readonly string[]).includes(p.material)) for (let i = 3; i < p.normal.length; i += 4) { const n = SURFACE_NAMES[p.normal[i]]; assert.ok(n, `surface number ${p.normal[i]}`); seen.add(n); }
let at = 0; const a = p.position;
    for (const { start, count, box } of p.blocks) {
      assert.equal(start, at); at += count; let square: number | null = null;
      for (let i = start; i < start + count; i += 3) {
        const c = [p.index[i], p.index[i + 1], p.index[i + 2]], [x, z] = [0, 2].map((k) => Math.floor((a[c[0] * 3 + k] + a[c[1] * 3 + k] + a[c[2] * 3 + k]) / 3 / TILE)); square ??= x * 1000 + z; assert.equal(x * 1000 + z, square, 'a block holds one square');
        for (const q of c) for (const k of [0, 1, 2]) assert.ok(a[q * 3 + k] >= box[k] && a[q * 3 + k] <= box[k + 3]);
      }
    }
    assert.equal(at, p.index.length);
  }
  for (const n of ['asphalt', 'slab', 'metalPainted', 'plaster', 'stonePaving']) assert.ok(seen.has(n), n);
  assert.ok(base.parts.length <= 6 && fine.parts.length <= 3, 'a nearby street needs few draws'); assert.equal(fine.shadow, null); const s = base.shadow!; assert.ok(s.index.length / 3 < base.triangles * 0.7); for (const i of s.index) assert.ok(i < s.position.length / 3);
  // The outline of the shadow is the outline of the street.
  const top = (a: Float32Array): number => { let m = -Infinity; for (let i = 1; i < a.length; i += 3) m = Math.max(m, a[i]); return m; }; assert.ok(Math.abs(top(s.position) - Math.max(...base.parts.filter((p) => p.tier === 0).map((p) => top(p.position)))) < 1.5);
});
test('names that must not be on signs stay off them', () => {
  const hidden = new Set(world.pois.filter((p) => !p.signAllowed).map((p) => p.name)), surveyed = new Set(shopFiles().flatMap((f) => f.shops.map((s) => s.name)));
  for (const [cx, cz] of [[0, 0], [0, 1], [-3, 2], [-3, 3]]) for (const i of buildChunk(ix, cx, cz, 0, fonts).sheet.items) if (i.drawing.kind === 'sign') for (const t of i.drawing.sign.text) assert.ok(!hidden.has(t.text) || surveyed.has(t.text), t.text);
});
test('shop records are complete, and mistakes are reported', () => {
  const known = (id: string): boolean => world.buildings.some((b) => b.id === id); assert.ok(shopFiles().length > 0); for (const f of shopFiles()) assert.deepEqual(checkShopFile(f, known), []);
  const f = structuredClone(shopFiles()[0]) as ShopFile, s = f.shops[0] as unknown as { width: number; survey: null; signs: { text: { text: string }[] }[]; flags: Record<string, string> }; s.width += 1; s.survey = null; s.signs[0].text[0].text = '02-928-1234'; delete s.flags.awning;
  const bad = checkShopFile(f, known).join('\n'); for (const w of ['bays add up', 'without a survey date', 'phone number', 'awning has no']) assert.ok(bad.includes(w), w);
});
test('raised letters are closed shapes', () => { for (const [name, font] of fonts) for (const ch of name === 'han' ? '英才麻锅' : '로뽑BR') { const g = font.glyph(ch); let area = 0; for (let i = 0; i < g.triangles.length; i += 3) { const [a, b, c] = [g.points[g.triangles[i]], g.points[g.triangles[i + 1]], g.points[g.triangles[i + 2]]], s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); assert.ok(s > -1e-6, `${name} ${ch} has a flipped piece`); area += s / 2; } assert.ok(area > 0.02 && area < 1, `${name} ${ch}: ${area}`); } });
test('raised letters of every surveyed sign keep all strokes and face outwards', () => {
  let checked = 0;
  for (const file of shopFiles()) for (const s of file.shops) for (const q of s.signs) if (q.type === 'channel') for (const t of q.text) for (const ch of t.text) {
    const font = fonts.get(t.font)!; if (ch === ' ' || !font.has(ch)) continue; const g = font.glyph(ch); let area = 0, sides = 0;
    for (let i = 0; i < g.triangles.length; i += 3) { const [a, b, c] = [g.points[g.triangles[i]], g.points[g.triangles[i + 1]], g.points[g.triangles[i + 2]]]; area += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; }
    for (const l of g.loops) l.forEach((a, i) => { const b = l[(i + 1) % l.length]; sides -= (a[0] * b[1] - b[0] * a[1]) / 2; });
    assert.ok(Math.abs(sides / area - 1) < 0.02, s.id + ' ' + ch + ': front ' + area + ', outline ' + sides); checked++;
  }
  assert.ok(checked > 100, 'only ' + checked + ' letters checked');
});
test('air conditioners stay clear of signs', () => {
  assert.equal(freeUnitSpot([1], 3, []), 1);
  assert.equal(freeUnitSpot([1, 4], 3, [[0, 3, 2.9, 3.6]]), 4, 'moves to the free end of the window');
  assert.equal(freeUnitSpot([1], 3, [[0, 3, 2.4, 2.7]]), null, 'the bracket below the unit counts too');
});
test('the sign fonts have every letter of every shop sign', () => {
  const missing = new Set<string>(), has = (c: string): boolean => [...fonts.values()].some((f) => f.has(c));
  const read = (o: unknown): void => { if (Array.isArray(o)) o.forEach(read); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === 'text' && typeof v === 'string') { for (const c of v) if (c.trim() && !has(c) && !has(c.normalize('NFD')[0])) missing.add(`${c} in ${v}`); } else read(v); } };
  read(shopFiles()); assert.deepEqual([...missing], []);
});
test('a replacement without named shops leaves confirmed shops alone', () => {
  const raw = rawShopFiles(), joined = shopFiles().flatMap((f) => f.shops), names = new Set(joined.map((s) => s.name)); for (const n of ['스타벅스', '다이소', '오프뷰티', '버거킹']) assert.ok(names.has(n), n);
  assert.ok(raw.some((f) => f.replacements)); assert.equal(new Set(joined.map((s) => s.id)).size, joined.length);
});
test('a room behind a shop front ends before the opposite wall of the house', () => {
  const box = [[0, 0], [10, 0], [10, 5], [0, 5]] as const, slanted = [[0, 0], [10, 0], [10, 2], [0, 6]] as const, wall = (r: readonly (readonly [number, number])[]): ReturnType<typeof wallFrame> => wallFrame(r[0], r[1], 0);
  assert.ok(Math.abs(depthBehind([box], wall(box), 2, 6) - 5) < 1e-6); const near = depthBehind([slanted], wall(slanted), 0, 10); assert.ok(near >= 2 && near < 2.1, String(near)); assert.ok(depthBehind([slanted], wall(slanted), 7, 9.9) > 4);
  assert.ok(Math.abs(depthBehind([box, [[4, 2], [4, 3], [6, 3], [6, 2]]], wall(box), 3, 7) - 2) < 1e-6, 'a courtyard also ends a room');
});
test('steps face up and outwards, also those added where the ground falls away', () => {
  const wrong: string[] = []; let treads = 0, walls = 0, risers = 0; for (const key of ['-1_-3', '-5_-2', '-2_-3', '-5_1', '-2_0'] as const) {
    const b = new Builder([0, 0, 0], false), solid = { vertices: [] as number[], indices: [] as number[] }; buildStairs(ix, key, b, solid); const parts = b.finish().parts, tops: number[][] = [];
    for (const p of parts) if (p.material === 'stairs') for (let i = 0; i < p.position.length / 3; i += 4) if (Math.abs(p.normal[i * 4 + 1]) > 120) tops.push([0, 1, 2].map((k) => (p.position[i * 3 + k] + p.position[(i + 2) * 3 + k]) / 2));
    for (const p of parts) if (p.material === 'stairs') for (let i = 1; i < p.normal.length; i += 4) { assert.ok(p.normal[i] >= -2, 'a step faces down'); if (p.normal[i] > 120) treads++; }
      // Side walls: the four corners of a wall lie on one side of the flight, so the wall looks away from the treads that touch its upper edge.
      else if (p.material === 'concrete') for (let i = 0; i < p.position.length / 3; i += 4) { const c = [0, 1, 2].map((k) => (p.position[i * 3 + k] + p.position[(i + 2) * 3 + k]) / 2), n = [p.normal[i * 4] / 127, p.normal[i * 4 + 2] / 127], top = Math.max(...[0, 1, 2, 3].map((k) => p.position[(i + k) * 3 + 1])); assert.ok(tops.some((t) => Math.abs(t[1] - top) < 0.02 && Math.hypot(t[0] - c[0], t[2] - c[2]) < 4 && (t[0] - c[0]) * n[0] + (t[2] - c[2]) * n[1] < -0.3), 'a side wall looks at its steps'); walls++; }
    // A riser looks away from the tread whose edge it carries.
    for (const p of parts) if (p.material === 'stairs') for (let i = 0; i < p.position.length / 3; i += 4) if (Math.abs(p.normal[i * 4 + 1]) < 10) { const c = [0, 2].map((k) => (p.position[i * 3 + k] + p.position[(i + 2) * 3 + k]) / 2), n = [p.normal[i * 4] / 127, p.normal[i * 4 + 2] / 127], top = Math.max(...[0, 1, 2, 3].map((k) => p.position[(i + k) * 3 + 1])), side = tops.filter((t) => Math.abs(t[1] - top) < 0.005 && Math.hypot(t[0] - c[0], t[2] - c[1]) < 0.35).map((t) => (t[0] - c[0]) * n[0] + (t[2] - c[1]) * n[1]); if (side.length === 1) { if (side[0] >= 0) wrong.push(key + ' ' + c.map((v) => v.toFixed(1)) + ' top ' + top.toFixed(2)); risers++; } }
    assert.ok(solid.indices.length > 0); for (const i of solid.indices) assert.ok(i < solid.vertices.length / 3);
  }
  assert.deepEqual(wrong, [], 'risers that look at their own tread'); assert.ok(treads > 400 && walls > 100 && risers > 100);
});
test('no tree and no lamp stands on steps', () => {
  let trees = 0, lamps = 0; for (const [cx, cz] of [[-1, -3], [-5, -2], [-2, 0], [-4, 2]]) { const c = buildChunk(ix, cx, cz, 0, fonts); for (const [n, list] of Object.entries(c.placements)) for (const t of list) { if (n.startsWith('tree')) trees++; else if (n === 'lampPost') lamps++; else continue; assert.ok(!onSteps(ix, t[0], t[2], 0.3), `${n} at ${t[0].toFixed(1)}, ${t[2].toFixed(1)}`); } }
  for (const p of campusLamps(ix)) assert.ok(!onSteps(ix, p.x, p.z, 0.2)); assert.ok(trees > 50); assert.ok(lamps > 0);
});
test('no utility pole stands on the university grounds', () => {
  let total = 0; for (const r of ix.data.roads) { const poles = polesOf(ix, r); total += poles.length; assert.deepEqual(poles.filter((p) => onCampus(ix, p.x, p.z)), [], r.id); assert.deepEqual(poles.filter((p) => p.x > -200 && p.x < -100 && p.z > -180 && p.z < -60), [], 'in front of the main hall'); }
  assert.ok(onCampus(ix, -150, -120)); assert.ok(total > 1000, 'the streets around it keep theirs');
});
test('campus roads have lanterns, and only there', () => {
  const lamps = campusLamps(ix); assert.ok(lamps.length > 350, String(lamps.length));
  for (const p of lamps) { assert.ok(onCampus(ix, p.x, p.z)); assert.ok(ix.roadEdge(p.x, p.z) > 0.1 && !ix.buildingAt(p.x, p.z)); }
});
test('a turned shape takes the one colour it is given from the atlas', () => {
  const b = new Builder([0, 0, 0], false); b.lathe('sign', 0, 0, 0, [[0.1, 0], [0.2, 1]], 6, { uv: [0.25, 0.5, 0.35, 0.7] }); const uv = b.finish().parts[0].uv; assert.ok(uv.length > 0);
  for (let i = 0; i < uv.length; i += 2) { assert.ok(Math.abs(uv[i] - 0.3) < 1e-3); assert.ok(Math.abs(uv[i + 1] - 0.6) < 1e-3); }
});
test('the strips of a sheet cover it once and stay small', () => {
  for (const [w, h] of [[4096, 4004], [4096, 256], [2048, 1544], [1024, 20], [1024, 1025]]) { const rows = stripRows(w, h); assert.equal(rows.reduce((a, b) => a + b, 0), h); for (const n of rows) assert.ok(n > 0 && n * w <= 1 << 20); }
});
test('a surveyed house without a shop gets no invented one', () => {
  const shops = new Set(ix.data.shopFiles.flatMap((f) => f.shops.map((s) => s.building))), places = new Set(ix.data.pois.map((p) => p.name)); let houses = 0;
  for (const f of ix.data.shopFiles) for (const b of f.buildings) { const fp = ix.byId.get(b.id); if (shops.has(b.id) || !b.survey || !fp) continue; houses++; const names = planBuilding(ix, fp).walls.flatMap((w) => w.shops.map((s) => s.name)).filter(Boolean); if (!fp.info.poiIds.length) assert.deepEqual(names, [], b.id); else for (const n of names) assert.ok([...places].some((p) => p.includes(n.trim())), b.id + ' ' + n); }
  assert.ok(houses > 80, String(houses));
});
test('paving follows the edge of the campus without teeth', () => {
  let slabs = 0; for (const [cx, cz] of [[-4, 3], [-5, -2], [0, 0]]) {
    const g = ground(cx, cz), o = g.origin; for (const p of g.parts) if (p.material === 'stonePaving') for (let i = 0; i < p.index.length; i += 3) {
      const q = [0, 1, 2].map((k) => p.index[i + k] * 3), x = q.reduce((n, k) => n + p.position[k] / 3, o[0]), z = q.reduce((n, k) => n + p.position[k + 2] / 3, o[2]); const far = Math.min(...q.map((k) => Math.hypot(p.position[k] + o[0] - x, p.position[k + 2] + o[2] - z)));
      if (/* sidewalks of surveyed streets are pure white slabs */ p.tint[q[0] / 3 * 4] === 255 || far < 0.2 || ix.areas.some((a) => a.kind !== 'university' && x > a.minX && x < a.maxX && z > a.minZ && z < a.maxZ)) continue; slabs++; for (const k of q) { const [vx, vz] = [p.position[k] + o[0], p.position[k + 2] + o[2]], [mx, mz] = [vx + (x - vx) * 0.05, vz + (z - vz) * 0.05]; assert.ok(onCampus(ix, mx, mz), `paving outside the campus at ${vx.toFixed(1)}, ${vz.toFixed(1)}`); }
    }
  }
  assert.ok(slabs > 100, String(slabs));
});
test('a shape that stands in for another looks the same', () => {
  for (const [n, level] of [['treeA', 3], ['treeC', 3], ['acRoof', 2]] as const) {
    const [name, at, scale] = sameAs(n, level), a = buildProto(name, at as 2 | 3).parts, b = buildProto(n, level).parts; assert.notEqual(name, n); assert.equal(a.length, b.length);
    a.forEach((p, k) => { assert.deepEqual(p.index, b[k].index); assert.deepEqual(p.uv, b[k].uv); assert.deepEqual(p.tint, b[k].tint); p.position.forEach((v, i) => assert.ok(Math.abs(v * scale - b[k].position[i]) < 0.04, n + ' ' + v * scale + ' ' + b[k].position[i])); });
  }
  assert.deepEqual(sameAs('treeBare', 3), ['treeBare', 3, 1]); assert.deepEqual(sameAs('acWall', 0), ['acWall', 0, 1]);
});
test('a sheet reaches the graphics card as plain numbers, strip by strip, and its smaller copies are made once at the end', () => {
  const strips = [2, 2, 1].map((height, i) => ({ width: 4, height, data: new Uint8Array(4 * height * 4).fill(i + 1) })), sent: { data: unknown; y: number; small: boolean; bytes: boolean }[] = [], given = strips.map((p) => p.data), up = new SheetUpload(strips, 4, 5);
  const renderer = { copyTextureToTexture(from: Texture, to: Texture, _: null, at: { y: number }) { assert.equal(to, up.texture); assert.equal(from.colorSpace, to.colorSpace); assert.equal(from.flipY, false); assert.equal(from.premultiplyAlpha, false); sent.push({ data: (from.image as { data: unknown }).data, y: at.y, small: to.mipmapsAutoUpdate, bytes: (from as { isDataTexture?: boolean }).isDataTexture === true }); } } as unknown as WebGPURenderer;
  while (!up.done) up.step(renderer); up.step(renderer); assert.deepEqual(sent.map((q) => [q.y, q.small, q.bytes]), [[0, false, true], [2, false, true], [4, true, true]]); sent.forEach((q, i) => { assert.equal(q.data, given[i]); }); assert.ok(strips.every((p) => p === null), 'the numbers are let go of'); up.dispose();
});
