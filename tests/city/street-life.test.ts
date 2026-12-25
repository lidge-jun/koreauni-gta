/** Trees, furniture and litter keep out of people's way, and cost no draws of their own. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChunk, chunkRange } from '../../src/city/chunk.ts';
import { inside, segDist } from '../../src/city/core/data.ts';
import { at, Builder } from '../../src/city/core/geo.ts';
import { ACROSS, acrossToWear } from '../../src/city/ground/noise.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import { planPorch } from '../../src/city/buildings/porch.ts';
import { beforeDoor, BED_DEPTH, BED_GAP, bedsOf, EXTENT, furnitureOf, furnitureSolids, signalsOf } from '../../src/city/props/furniture.ts';
import type { Piece } from '../../src/city/props/furniture.ts';
import { onCampus, pathDistance, tilted, wallDistance } from '../../src/city/props/ground.ts';
import { driftsOf, Grove, lined, shrubsOf, treesAround, treesOf } from '../../src/city/props/plants.ts';
import { PROTO_NAMES } from '../../src/city/props/protos.ts';
import { loadFonts, loadIndex } from './helpers.ts';

const ix = loadIndex(), fonts = loadFonts(), range = chunkRange(ix), keys: string[] = [];
for (let x = range.x0; x <= range.x1; x++) for (let z = range.z0; z <= range.z1; z++) keys.push(x + '_' + z);
const pieces = keys.flatMap((k) => furnitureOf(ix, k)), beds = keys.flatMap((k) => bedsOf(ix, k)), signals = keys.flatMap((k) => signalsOf(ix, k)), trees = keys.flatMap((k) => treesOf(ix, k));
/** Corners and middle of a piece on the ground. */
const spots = (p: Piece): [number, number][] => { const [half, deep] = EXTENT[p.kind], c = Math.cos(p.yaw), s = Math.sin(p.yaw); return [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].map(([a, b]) => [p.x + a * half * c + b * deep * s, p.z - a * half * s + b * deep * c]); };
const plaza = (x: number, z: number): boolean => x > -120 && x < -10 && z > -110 && z < 10;
const where = (n: string, x: number, z: number): string => n + ' at ' + x.toFixed(1) + ', ' + z.toFixed(1);
/** The named buildings that other lanes model, by id. */
const LANDMARKS = ['183044140', '744727180', '435326229', '6913139', '469055517', '26628700', /* media hall, known by its surveyed outline until its lane lands */ 'vw17232-21529', '172669887', '803710534', '804525738', '944932586'];

test('the campus is furnished', () => {
  const n = (k: string): number => pieces.filter((p) => p.kind === k).length; for (const [k, least] of [['bench', 40], ['stoneBench', 20], ['recycle', 12], ['rack', 15], ['board', 8], ['totem', 5]] as const) assert.ok(n(k) >= least, k + ' ' + n(k));
  assert.ok(beds.length > 100 && signals.length > 60, beds.length + ' beds, ' + signals.length + ' signals'); for (const k of ['treeA', 'treeB', 'treeC', 'pine'] as const) assert.ok(trees.filter((t) => t.name === k).length > 200, k);
});
test('nothing stands in front of an entrance, on a road, a path or steps', () => {
  // Doors are worked out here again from the buildings, not read from the code that places the furniture.
  const doors: { x: number; z: number; rx: number; rz: number; nx: number; nz: number; half: number; out: number }[] = [];
  for (const f of ix.byId.values()) { if (f.info.owner !== 'city' || f.info.kind === 'roof' || !onCampus(ix, ...f.ring[0])) continue; const p = planBuilding(ix, f), c = p.campus; if (!c || c.annex) continue; const e = planPorch(ix, p, c, c.front), w = c.front.f, u = e?.u ?? c.door, [x, , z] = at(w, u, 0, 0); doors.push({ x, z, rx: w.rx, rz: w.rz, nx: w.nx, nz: w.nz, half: (e?.width ?? 2) / 2, out: (e ? e.depth + e.steps.length * e.tread : 0) + 4 }); }
  assert.ok(doors.length > 80, String(doors.length));
  const blocked = (x: number, z: number): boolean => doors.some((d) => { const u = (x - d.x) * d.rx + (z - d.z) * d.rz, w = (x - d.x) * d.nx + (z - d.z) * d.nz; return Math.abs(u) < d.half && w > 0 && w < d.out; });
  for (const p of pieces) for (const [x, z] of spots(p)) {
    const n = where(p.kind, x, z); assert.ok(!blocked(x, z), n + ' blocks a door'); assert.ok(wallDistance(ix, x, z, 5) >= 4, n + ' is close to a wall'); assert.ok(ix.roadEdge(x, z) > 0.2, n + ' stands on a road'); assert.ok(pathDistance(ix, x, z) > 0, n + ' stands on a path'); assert.ok(!onSteps(ix, x, z, 0.2), n + ' stands on steps'); assert.ok(!plaza(x, z), n + ' stands in the plaza'); assert.ok(onCampus(ix, x, z), n + ' left the campus');
  }
  for (const b of beds) for (const u of [b.u0, (b.u0 + b.u1) / 2, b.u1]) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) { const [x, , z] = at(b.f, u, 0, w), n = where('bed', x, z); assert.ok(!blocked(x, z), n + ' blocks a door'); assert.ok(!plaza(x, z), n); assert.ok(pathDistance(ix, x, z) > 0 && ix.roadEdge(x, z) > 0.5, n + ' reaches a way'); }
});
test('the landmarks keep their ground', () => {
  const near = (x: number, z: number, m: number): boolean => wallDistance(ix, x, z, m, (id) => LANDMARKS.includes(id)) < m; assert.equal(LANDMARKS.filter((id) => ix.byId.has(id)).length, LANDMARKS.length);
  for (const p of pieces) assert.ok(!near(p.x, p.z, 9.5), where(p.kind, p.x, p.z)); for (const b of beds) { const [x, , z] = at(b.f, (b.u0 + b.u1) / 2, 0, 0.7); assert.ok(!near(x, z, 9), where('bed', x, z)); }
});
test('signals stand on the pavement beside a crossing', () => {
  const crossings = ix.data.points.filter((p) => p.kind === 'crossing').map((p) => p.position);
  for (const s of signals) { assert.ok(ix.roadEdge(s.x, s.z) > 0.3, where('signal on the road', s.x, s.z)); assert.ok(!ix.buildingAt(s.x, s.z)); assert.ok(crossings.some((c) => Math.abs(Math.abs((c.x - s.x) * s.dx + (c.z - s.z) * s.dz) - 3.1) < 0.3 && Math.hypot(c.x - s.x, c.z - s.z) < s.half * 2 + 5), where('signal', s.x, s.z)); assert.ok(ix.roadEdge(s.x + s.nx * 1.5, s.z + s.nz * 1.5) < 0, 'it faces the roadway'); }
});
test('trees keep off roads, campus paths, houses, doors, crossings and signals', () => {
  const mapped = (t: { x: number; z: number }): boolean => ix.data.points.some((p) => p.kind === 'tree' && Math.hypot(p.position.x - t.x, p.position.z - t.z) < 0.1), rows = ix.data.roads.filter(lined);
  for (const t of trees) { if (t.pit) continue; assert.ok(!beforeDoor(ix, t.x, t.z, 0), where(t.name + ' before a door', t.x, t.z)); assert.ok(!signals.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < 1.2), where(t.name + ' in a signal', t.x, t.z));
    // Street trees stand on the pavement, which the map also calls a footpath.
    if (!mapped(t) && ix.roadEdge(t.x, t.z) > 1.3) assert.ok(pathDistance(ix, t.x, t.z) > 0.5, where(t.name + ' on a path', t.x, t.z)); assert.ok(ix.roadEdge(t.x, t.z) > 0.4 || ix.data.points.some((p) => p.kind === 'tree' && Math.hypot(p.position.x - t.x, p.position.z - t.z) < 0.1), where(t.name, t.x, t.z)); assert.ok(!ix.buildingAt(t.x, t.z), where(t.name + ' inside a house', t.x, t.z)); }
  for (const p of ix.data.points) if (p.kind === 'crossing') { const c = p.position, s = ix.drive.in(c.x, c.z, c.x, c.z).filter((q) => rows.includes(ix.data.roads[q.road]) && segDist(c.x, c.z, q.ax, q.az, q.bx, q.bz) < 1)[0]; if (!s) continue; const l = Math.hypot(s.bx - s.ax, s.bz - s.az), dx = (s.bx - s.ax) / l, dz = (s.bz - s.az) / l; for (const t of trees) { const a = t.x - c.x, b = t.z - c.z; if (Math.abs(a * dx + b * dz) < 1.2 && Math.abs(Math.abs(b * dx - a * dz) - s.half - 0.75) < 0.05) assert.fail(where(t.name + ' in the mouth of a crossing', t.x, t.z)); } }
  for (const k of ['-2_-1', '-5_3', '-4_2']) for (const [n, list] of [['shrub', shrubsOf(ix, k)], ['leaves', driftsOf(ix, k)]] as const) for (const [x, , z] of list) assert.ok(!ix.buildingAt(x, z), where(n, x, z));
});
test('the same lists come out for every reader and in any order', () => {
  const again = loadIndex(); for (const k of ['-2_-2', '-6_3', '0_-1']) { treesOf(again, '-3_-1'); assert.deepEqual(treesOf(again, k), treesOf(ix, k)); assert.deepEqual(furnitureOf(again, k), furnitureOf(ix, k)); assert.deepEqual(bedsOf(again, k), bedsOf(ix, k)); }
  const a = buildChunk(ix, -2, -2, 0, fonts), b = buildChunk(ix, -2, -2, 0, fonts, 'detail'); assert.ok(a.placements.treeB && a.placements.leaves && a.placements.shrub); assert.ok(b.cover.length === 2);
  // Only leaves lie on the slope; a turn of 8 or more would shear anything else.
  for (const k of ['-2_-3', '-6_2', '-4_2']) for (const [n, list] of Object.entries(buildChunk(ix, ...(k.split('_').map(Number) as [number, number]), 0, fonts).placements)) for (const p of list) assert.ok(n === 'leaves' ? p[3] >= 8 : Math.abs(p[3]) < 8, n + ' turn ' + p[3]);
});
test('leaves lie where trees stand and nowhere else', () => {
  const grove = new Grove(treesAround(ix, -2, -2)), t = treesOf(ix, '-2_-2').find((q) => q.name === 'treeB' || q.name === 'treeC')!; assert.ok(grove.litter(t.x + 0.5, t.z).cover > 0.5); const none = new Grove([]); assert.equal(none.litter(0, 0).cover, 0);
  const pine = new Grove([{ name: 'pine', x: 0, z: 0, yaw: 0, scale: 1, seed: 0.5, pit: false }]); assert.equal(pine.litter(0.3, 0).cover, 0); const maple = new Grove([{ ...t, name: 'treeA', x: 0, z: 0 }]), ginkgo = new Grove([{ ...t, name: 'treeB', x: 0, z: 0 }]); assert.ok(maple.litter(1, 0).hue > 0.6 && ginkgo.litter(1, 0).hue < 0.25);
});
test('wheel tracks run along the road, and only there', () => {
  // The place across the road, read back from the drawn corners, matches the distance to the middle of the road.
  const [cx, cz] = [0, -1], b = new Builder(chunkOrigin(ix, cx, cz)); buildGround(ix, cx, cz, b, NEAR); const g = b.finish(), o = g.origin; let checked = 0, off = 0;
  for (const p of g.parts) for (let i = 0; i < p.position.length / 3; i++) {
    const traffic = p.tint[i * 4 + 3], x = p.position[i * 3] + o[0], z = p.position[i * 3 + 2] + o[2]; if (p.material !== 'asphalt') { if (['kerb', 'concrete', 'dirt', 'granite'].includes(p.material)) assert.equal(traffic, 0, p.material); continue; } if (traffic < 250) continue;
    const near = ix.drive.in(x, z, x, z).map((s) => ({ d: segDist(x, z, s.ax, s.az, s.bx, s.bz), half: s.half })).sort((q, r) => q.d - q.half - r.d + r.half)[0], lanes = Math.max(1, Math.round(near.half * 2 / 3.3)), across = (p.wear[i * 4 + 2] / 255 - 0.5) * ACROSS - (lanes % 2 ? 1.55 : 0); checked++; if (Math.abs(Math.abs(across) - near.d) > 0.12) off++;
  }
  // Along any edge the place across the road changes no faster than the edge is long: lanes never swap sides within a road.
  let edges = 0, jumps = 0; for (const p of g.parts) if (p.material === 'asphalt') for (let i = 0; i < p.index.length; i += 3) for (const [q, r] of [[0, 1], [1, 2], [2, 0]]) { const a = p.index[i + q], c = p.index[i + r]; if (p.tint[a * 4 + 3] < 250 || p.tint[c * 4 + 3] < 250) continue; edges++; if (Math.abs(p.wear[a * 4 + 2] - p.wear[c * 4 + 2]) / 255 * ACROSS > Math.hypot(p.position[a * 3] - p.position[c * 3], p.position[a * 3 + 2] - p.position[c * 3 + 2]) + 0.3) jumps++; } assert.ok(edges > 300 && jumps <= edges * 0.02, jumps + ' of ' + edges + ' edges');
  assert.ok(checked > 200, String(checked)); assert.ok(off < checked * 0.03, off + ' of ' + checked); assert.equal(acrossToWear(0), 0.5);
});
test('a turn on sloping ground can be read back', () => { for (const [yaw, gx, gz] of [[0.3, 0, 0], [5.9, 0.2, -0.15], [-1.2, -0.4, 0.3]]) { const w = Math.fround(tilted(yaw, gx, gz)), code = Math.floor(w / 8), t = w - code * 8; assert.ok(Math.abs(Math.sin(t) - Math.sin(yaw)) < 0.005); assert.ok(Math.abs((Math.floor(code / 64) - 32) / 40 - gx) < 0.014 && Math.abs(code % 64 - 32 - gz * 40) < 0.6); assert.ok(w >= 8); } });
test('furniture joins the meshes of its chunk and gives feet something to stand against', () => {
  assert.deepEqual([...PROTO_NAMES].sort(), ['acRoof', 'acTall', 'acWall', 'lampPost', 'leaves', 'pine', 'shrub', 'treeA', 'treeB', 'treeBare', 'treeC']);
  for (const [x, z] of [[-5, 3], [-2, -1], [-4, 4], [-4, 2]]) { const near = buildChunk(ix, x, z, 0, fonts), fine = buildChunk(ix, x, z, 0, fonts, 'detail'), far = buildChunk(ix, x, z, 1, fonts), names = (c: typeof near): string => c.geo.parts.map((p) => p.material).join(); assert.ok(near.geo.parts.length <= 6, names(near)); assert.ok(fine.geo.parts.length <= 3, names(fine)); assert.ok(!names(far).includes('glassClear'), 'clear glass across the city: ' + names(far)); assert.equal(far.placements.leaves, undefined); }
  const key = keys.find((k) => furnitureOf(ix, k).some((p) => p.kind === 'board'))!, into = { vertices: [] as number[], indices: [] as number[] }; furnitureSolids(ix, key, into); const n = furnitureOf(ix, key).filter((p) => p.kind !== 'rack').length + bedsOf(ix, key).length; assert.equal(into.vertices.length, n * 24); assert.equal(into.indices.length, n * 30); assert.ok(into.vertices.every(Number.isFinite));
});
test('the park on the science campus is a lawn again', () => {
  const park = ix.areas.find((a) => a.name === '애기능동산')!; assert.ok(park); const b = new Builder(chunkOrigin(ix, -5, 3)); buildGround(ix, -5, 3, b, NEAR); const g = b.finish(); let lawn = 0, paved = 0;
  for (const p of g.parts) if (p.material === 'grass' || p.material === 'stonePaving') for (let i = 0; i < p.index.length; i += 3) { const x = p.position[p.index[i] * 3] + g.origin[0], z = p.position[p.index[i] * 3 + 2] + g.origin[2]; if (inside(x, z, park.ring) && wallDistance(ix, x, z, 6) >= 6) { if (p.material === 'grass') lawn++; else paved++; } } assert.ok(lawn > paved * 10, lawn + ' lawn, ' + paved + ' paved');
});
