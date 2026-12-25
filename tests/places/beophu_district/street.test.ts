/** Everything that stands in the lanes, checked against the finished streets of the city. */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Vector3 } from 'three/webgpu';
import { ZONES } from '../../../assets-src/landmarks/beophu_district/place.ts';
import type { ModelName, Stand, Zone } from '../../../src/places/beophu_district/sites.ts';
import { boxOf, hangs, HOUSE_IDS, modelOf, STANDS } from '../../../src/places/beophu_district/sites.ts';
import { frameOf, seat } from '../../../src/places/beophu_district/ground.ts';
import { loadIndex, loadWorld } from '../../city/helpers.ts';
import { spots } from '../chamsari_life/survey.ts';
import { createLanes, footprint, ROOM } from './survey.ts';
import type { Lanes } from './survey.ts';

let lanes: Lanes; const zone = (z: Zone): Stand[] => STANDS.filter((q) => q.zone === z), many = (l: readonly Stand[], ...m: ModelName[]): number => l.filter((q) => m.includes(q.model)).length;
before(() => { const real = loadWorld(), ours = new Set<string>(Object.values(HOUSE_IDS)); lanes = createLanes(loadIndex({ ...real, buildings: real.buildings.map((b) => (ours.has(b.id) ? { ...b, owner: 'place' as const } : b)) })); });

test('the food street has at least fifty places, with every kind that was asked for', () => {
  const l = zone('beophu'); assert.ok(l.filter((q) => modelOf(q).group === 'food').length >= 50);
  for (const [what, n, least] of [['awnings', many(l, 'awning_plain', 'awning_stripe'), 10], ['lit signs', many(l, 'blade_sign', 'blade_small', 'round_sign', 'light_stand'), 25], ['waiting chairs', many(l, 'waiting_chairs'), 4], ['kiosks', many(l, 'order_kiosk'), 3], ['terraces and parasols', many(l, 'deck_terrace', 'parasol_wood', 'parasol_plastic', 'drum_table'), 10], ['ice freezers', many(l, 'ice_freezer'), 3], ['drink racks', many(l, 'drink_rack'), 3], ['scooters', many(l, 'scooter', 'scooter_bay'), 6], ['shop fronts', l.filter((q) => q.model.startsWith('front_')).length, 20]] as const) assert.ok(n >= least, what + ': ' + n);
});
test('the lanes of the studio flats have at least fifty places, with every kind that was asked for', () => {
  const l = zone('beophu'); assert.ok(l.filter((q) => modelOf(q).group === 'home').length >= 50);
  for (const [what, n, least] of [['letter boxes', many(l, 'mailboxes'), 10], ['parcel lockers', many(l, 'parcel_locker'), 3], ['recycling', many(l, 'recycling'), 3], ['road mirrors', many(l, 'convex_mirror'), 6], ['drums and cones', many(l, 'nopark_drums', 'cones'), 8], ['tyre stops', many(l, 'tyre_stop'), 4], ['stacked air conditioners', many(l, 'ac_rack'), 5], ['gas pipes', many(l, 'gas_risers'), 3], ['switch boxes', many(l, 'switch_box'), 3], ['handrails', many(l, 'handrail'), 4], ['pots', many(l, 'flower_pots', 'big_pot'), 10], ['bicycle racks', many(l, 'bike_rack'), 3]] as const) assert.ok(n >= least, what + ': ' + n);
  assert.ok(l.some((q) => q.model === 'light_stand' && ['gosi', 'reading', 'studycafe'].includes(q.art!)), 'no sign of a study house');
});
test('개운사길 and 안암로9가길 have their own share, and everything lies in its quarter', () => { for (const z of ['gaeunsa', 'anam9ga'] as const) assert.ok(zone(z).length >= 50, z + ' ' + zone(z).length); for (const q of STANDS) { const [x0, z0, x1, z1] = ZONES[q.zone].box; assert.ok(q.x > x0 && q.x < x1 && q.z > z0 && q.z < z1, q.id); } });
test('nothing stands in a house, on a roadway or steps, before a door, on a crossing, or in things of other lanes and gates', () => { const bad = STANDS.map((q) => [q.id, lanes.broken(q, STANDS)] as const).filter(([, why]) => why !== null); assert.deepEqual(bad, []); });
test('people keep 1.8 m to walk past wherever they had it before', () => {
  assert.equal(ROOM.walk, 1.8); const bad: string[] = []; for (const z of Object.keys(ZONES) as Zone[]) { const l = zone(z), r = lanes.raster(...ZONES[z].box); for (const q of l) r.add(q); for (const q of l) if (!hangs(q) && modelOf(q).solid && !r.passable(q)) bad.push(q.id); } assert.deepEqual(bad, []);
});
test('the check of the way notices a lane that is closed', () => {
  const z = zone('beophu').find((q) => q.model === 'scooter_bay')!, r = lanes.raster(z.x - 30, z.z - 30, z.x + 30, z.z + 30); let shut = false;
  // A row of bays from wall to wall across the lane in front of this one.
  const row = Array.from({ length: 17 }, (_, i): Stand => ({ ...z, id: 'bar' + i, x: z.x + Math.sin(z.turn) * (i - 3) * 1.1, z: z.z + Math.cos(z.turn) * (i - 3) * 1.1 })); for (const q of row) r.add(q); for (const q of row) shut ||= !r.passable(q); assert.ok(shut);
});
test('feet follow the slope: nothing floats above the drawn ground or sinks into it', () => {
  const v = new Vector3(); let sloped = 0; for (const q of STANDS) {
    if (hangs(q)) continue; const g = seat(lanes.height, q), m = frameOf(q, g), [x0, x1, z0, z1] = boxOf(q); if (Math.hypot(g.riseX, g.riseZ) > 0.03 || g.base > 0.15) sloped++;
    for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, (z0 + z1) / 2, z1]) { v.set(x / (q.stretch ?? 1), 0, z).applyMatrix4(m); const d = v.y - lanes.drawn(v.x, v.z); if (modelOf(q).footing === 'follow') assert.ok(Math.abs(d) <= ROOM.feet + 1e-6, q.id + ' is ' + d.toFixed(3) + ' m off the ground'); else assert.ok(d > -0.05 && g.base > d, q.id + ' stands ' + d.toFixed(3) + ' m above the ground on a base of ' + g.base.toFixed(3)); }
  } assert.ok(sloped > 30, 'only ' + sloped + ' on a slope');
});
test('what hangs over people leaves 2.05 m, and over cars 4.3 m', () => { for (const q of STANDS) { const m = modelOf(q); if (!hangs(q) || m.max[2]! < 0.36) continue; const y = seat(lanes.height, q).y + m.min[1]!; for (const [x, z] of spots(footprint(q), 0.3)) if (!lanes.ix.buildingAt(x, z)) assert.ok(y - lanes.height(x, z) >= (lanes.ix.roadEdge(x, z) < 0.05 ? 4.3 : 2.05) - 1e-6, q.id); } });
test('nothing crowds the two houses people can enter', () => { for (const q of STANDS) for (const [x, z] of spots(footprint(q), 0.4)) { const b = lanes.ix.buildingAt(x, z); assert.ok(!b || !Object.values(HOUSE_IDS).includes(b.info.id as never), q.id); } });
