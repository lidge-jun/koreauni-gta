import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { idiomOf, plaqueOf, useOf } from '../../src/city/buildings/campus.ts';
import { KNOWN_CAMPUS } from '../../src/city/buildings/known_campus.ts';
import { planBuilding, storeysIn } from '../../src/city/buildings/plan.ts';
import type { BuildingPlan } from '../../src/city/buildings/plan.ts';
import { planPorch, RISER } from '../../src/city/buildings/porch.ts';
import { cornersOf, hull, inset, simplify } from '../../src/city/buildings/pitched.ts';
import { roofOf } from '../../src/city/buildings/rooftop.ts';
import { gpuHash, lookOfRoom, roomFor } from '../../src/city/buildings/rooms.ts';
import { buildChunk } from '../../src/city/chunk.ts';
import { inside } from '../../src/city/core/data.ts';
import { at } from '../../src/city/core/geo.ts';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import type { BuildingId } from '../../src/contracts/world.ts';
import { loadFonts, loadIndex, loadWorld } from './helpers.ts';

const ix = loadIndex(), fonts = loadFonts(), plans: BuildingPlan[] = [...ix.byId.values()].filter((f) => f.info.owner === 'city').map((f) => planBuilding(ix, f)).filter((p) => p.campus), byId = new Map<string, BuildingPlan>(plans.map((p) => [p.fp.info.id, p]));

test('named buildings get the architecture they are known for', () => {
  for (const [name, idiom] of [['문과대학 서관', 'gothic'], ['법학관구관', 'modern'], ['인촌기념관', 'gothic'], ['사범대학본관', 'gothic'], ['우당교양관', 'brick'], ['생명과학관 서관', 'brick'], ['교우회관', 'brick'], ['법학관신관', 'brick'], ['국제관', 'modern'], ['고려대학교 의과대학', 'modern'], ['신공학관', 'modern'], ['창의관', 'modern'], ['하나과학관', 'modern']] as const) assert.equal(idiomOf(name, 0, 4, 0.5), idiom, name);
  for (const [id, idiom] of [['469055520', 'gothic'], ['332096195', 'gothic'], ['448717746', 'modern'], ['448707045', 'modern'], ['337127951', 'modern']] as const) assert.equal(byId.get(id)?.campus?.idiom, idiom, id);
  assert.ok(plans.length >= 35, `${plans.length} buildings`); assert.equal(useOf('중앙도서관', 'university'), 'library'); assert.equal(plaqueOf('고려대학교 의과대학'), '의과대학'); assert.equal(plaqueOf('법학관구관'), '법학관 구관');
  // Pale stone on the new law hall, a white frame and dark windows on the old one, stone piers on CJ law hall.
  assert.equal(byId.get('337127950')?.campus?.skin.material, 'slab'); assert.equal(byId.get('337127951')?.campus?.skin.material, 'plaster'); assert.equal(byId.get('337127951')?.campus?.glazing, 'grid'); assert.equal(byId.get('337127949')?.campus?.roof, 'flat');
});
test('no campus building gets a shop front, invented or not', () => { for (const p of plans) assert.ok(p.style === 'campus' && p.walls.every((w) => w.shops.length === 0), p.fp.info.name ?? p.fp.info.id); });
test('plaque texts can be written with the fonts and carry no phone number', () => { for (const p of plans) for (const t of [p.campus!.name ?? '', ...p.campus!.tenants]) { assert.ok(!/\d{3,4}-\d{4}/.test(t), t); for (const c of t) assert.ok(!c.trim() || [...fonts.values()].some((f) => f.has(c) || f.has(c.normalize('NFD')[0])), `${c} in ${t}`); } });
test('entrance steps are low enough to walk up and lie on top of the ground', () => {
  let porches = 0, longest = 0; const high: string[] = []; for (const p of plans) {
    const c = p.campus!, e = c.annex ? null : planPorch(ix, p, c, c.front); if (!e) continue; porches++; longest = Math.max(longest, e.steps.length); let last = e.floor;
    for (const v of e.steps) { assert.ok(last - v > 0 && last - v <= RISER + 1e-9, `${p.fp.info.name}: riser ${last - v}`); last = v; }
    e.steps.forEach((v, i) => { { const u = 0, [x, , z] = at(c.front.f, Math.max(0, Math.min(c.front.f.length, e.u + u * e.width)), 0, e.depth + i * e.tread + 0.05), y = ix.height(x, z); assert.ok(y <= v + RISER, `${p.fp.info.name}: ground ${(y - v).toFixed(2)} m above step ${i}`); } });
    { const [x, , z] = at(c.front.f, e.u, 0, e.depth + e.steps.length * e.tread + 0.12), rise = (e.steps.at(-1) ?? e.floor) - ix.height(x, z); if (rise > 0.25) high.push(`${p.fp.info.name ?? p.fp.info.id} ${rise.toFixed(2)}`); }
  }
  assert.deepEqual(high, [], 'too high to step up'); assert.ok(RISER <= 0.18); assert.ok(porches >= plans.length * 0.9, `${porches} of ${plans.length} have an entrance`); assert.ok(longest > 2, 'no steps at all');
});
test('nobody is pushed against the end of the map at the foot of the steps', () => {
  // The invisible wall stands 2 m inside the last height sample, see src/physics/module.ts; a person is 0.28 m wide to each side.
  const t = ix.data.terrain, x0 = t.x0 + 2, z0 = t.z0 + 2, x1 = t.x0 + (t.nx - 1) * t.step - 2, z1 = t.z0 + (t.nz - 1) * t.step - 2; let near = Infinity;
  for (const p of plans) { const c = p.campus!, e = c.annex ? null : planPorch(ix, p, c, c.front); if (!e) continue; for (const u of [e.u - e.width / 2, e.u, e.u + e.width / 2]) { const [x, , z] = at(c.front.f, u, 0, e.depth + e.steps.length * e.tread + 0.9), room = Math.min(x - x0, x1 - x, z - z0, z1 - z); near = Math.min(near, room); assert.ok(room > 0.3, `${p.fp.info.name ?? p.fp.info.id}: ${room.toFixed(2)} m left`); } }
  assert.ok(near < 5, 'no building near the edge is looked at any more');
});
test('pitched roofs stay over their buildings', () => {
  let n = 0; for (const p of plans) { const s = roofOf(p); if (!s) continue; n++; /* the first hoop of a dome is the hull itself */ const over = s.kind === 'dome' ? hull(p.fp.ring) : p.fp.ring; for (const [x, z] of s.kind === 'dome' ? cornersOf(s).slice(over.length) : cornersOf(s)) assert.ok(inside(x, z, over), `${p.fp.info.name ?? p.fp.info.id}: ${x}, ${z}`); assert.ok(s.rise > 0.5 && s.rise < (p.campus!.roof === 'arched' ? 16 : 6)); } assert.ok(n > 10, `${n} roofs`);
  assert.equal(simplify([[0, 0], [5, 0.05], [10, 0], [10, 10], [0, 10]], 0.2)?.length, 4); assert.equal(inset([[0, 0], [0, 10], [10, 10], [10, 0]], 6), null, 'folds over');
});
test('a chosen room looks as asked for, lit or not', () => {
  for (const seed of [0, 1, 12345]) { const v = gpuHash(seed); assert.ok(v >= 0 && v <= 1); assert.equal(gpuHash(seed + 0.9), v, 'the fraction is cut off'); }
  for (const lit of [true, false]) for (let i = 0; i < 50; i++) { const r = lookOfRoom(...roomFor('library', lit, `k${i}`)); assert.equal(r?.lit, lit); assert.ok(r?.shelf); assert.deepEqual(roomFor('dorm', lit, `k${i}`), roomFor('dorm', lit, `k${i}`)); }
});
test('a campus chunk carries its plaques, solid steps and columns, and no more meshes than one per family', () => {
  const p = byId.get('469055520')!, [cx, cz] = p.fp.info.chunk.split('_').map(Number), near = buildChunk(ix, cx, cz, 0, fonts), names = near.sheet.items.flatMap((i) => (i.drawing.kind === 'plaque' ? [i.drawing.text] : []));
  assert.ok(names.includes('문과대학 서관'), names.join()); assert.ok(near.extra.length > 0, 'nothing to stand on'); assert.ok(near.geo.parts.length <= 8, `${near.geo.parts.length} meshes`);
  for (const s of near.extra) { assert.ok(s.indices.every((i) => i < s.vertices.length / 3)); assert.ok(s.vertices.every(Number.isFinite)); }
});
test('researched buildings follow their records', () => {
  const world = loadWorld();
  const table = Object.entries(KNOWN_CAMPUS), file = JSON.parse(readFileSync(new URL('../../assets-src/city/campus_buildings_2026.json', import.meta.url), 'utf8')) as { buildings: { id: string; name: string; levels: number | null; height: number | null; confidence: string; sources: string[]; entrance?: [number, number] }[] };
  assert.ok(table.length >= 90, table.length + ' records'); assert.deepEqual(table.map(([id]) => id).sort(), file.buildings.map((b) => b.id).sort()); for (const [id] of table) assert.ok(!PLACE_BUILDING_IDS.includes(id), id + ' has a place module');
  for (const b of file.buildings) {
    const i = world.building(b.id as BuildingId), p = byId.get(b.id); assert.ok(i, b.id); if (b.levels === null) continue; assert.equal(i.levels, b.levels, b.name); if (!p || p.campus!.annex || !b.entrance) continue;
    // A roof cannot lie below the highest ground beside it, so a house in a steep slope may stand taller than its record.
    const high = p.roofY - p.streetY; assert.ok(Math.abs(high - b.height!) < 0.3 || Math.abs(p.roofY - (i.topGroundY + 2.6)) < 0.05, b.name + ': ' + high.toFixed(2) + ' m instead of ' + b.height); assert.ok(p.floorH > 2.6 && p.floorH < 6.7, b.name + ': floors of ' + p.floorH.toFixed(2) + ' m');
  }
  // Floors above the entrance. The west hall and the graduate school have wings lower than the block their register counts, the nursing school and the day care stand in a slope.
  for (const [id, n] of [['332096195', 6], ['532160255', 1], ['448717746', 7], ['803623206', 2], ['469055520', 4], ['435326228', 3], ['26628705', 7], ['26628706', 8], ['448707045', 8], ['448707900', 10], ['172672467', 3], ['448711918', 4], ['448715680', 3]] as const) assert.equal(byId.get(id)?.levels, n, id);
  // The street survey counted fewer floors in these two; what is drawn and what people bump into must agree.
  for (const [id, n] of [['1460707418', 6], ['448718311', 4]] as const) { const p = planBuilding(ix, ix.byId.get(id)!), i = world.building(id as BuildingId)!; assert.equal(p.levels, n, id); assert.ok(Math.abs(p.roofY - i.roofY) < 1, id + ': drawn ' + p.roofY + ', solid ' + i.roofY); }
  assert.equal(byId.get('532160255')!.campus!.tower, false); assert.equal(byId.get('469055520')!.campus!.tower, true); assert.equal(roofOf(byId.get('172672467')!)?.kind, 'dome');
});
test('floors fill the height between the entrance and the roof', () => { for (const [usable, floor, first] of [[24, 4, 4.4], [10.5, 10.5, 10.5], [7.1, 3.3, 3.8], [3, 4, 5]] as const) { const s = storeysIn(usable, floor, first), rest = s.n > 1 ? (usable - s.first) / (s.n - 1) : 0; assert.ok(s.n >= 1 && s.first > 0); assert.ok(s.n === 1 ? s.first === usable : Math.abs(s.first / rest - first / floor) < 1e-9); } });
test('a hall the map draws twice is built once, under its name', () => { const low = byId.get('183068872')!, tall = byId.get('532160255')!; assert.equal(low.campus!.annex, true); assert.equal(tall.campus!.annex, false); assert.equal(tall.campus!.name, '대강당'); });
