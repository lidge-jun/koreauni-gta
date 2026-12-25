import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Group, MeshStandardNodeMaterial, Texture, Vector3 } from 'three/webgpu';
import type { Services } from '../../../src/contracts/loop.ts';
import type { WorldQuery } from '../../../src/contracts/world.ts';
import type { CityIndex } from '../../../src/city/core/data.ts';
import { frameOf, seat } from '../../../src/places/anam_front_district/ground.ts';
import { createModule } from '../../../src/places/anam_front_district/module.ts';
import { KINDS, STANDS, toGame } from '../../../src/places/anam_front_district/sites.ts';
import type { Stand, ThingName } from '../../../src/places/anam_front_district/sites.ts';
import { SITES as INTERIORS } from '../../../src/places/anam_interiors/sites.ts';
import { toSite } from '../../../src/places/anam_interiors/site.ts';
import { STANDS as LIFE } from '../../../src/places/chamsari_life/sites.ts';
import { STANDS as HEROES } from '../../../src/places/tripo_heroes/sites.ts';
import { readNav } from '../../../src/world/nav.ts';
import { loadIndex, loadWorld } from '../../city/helpers.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { boxOf, createRules, FIXED, ROOM, wholeOf } from './rules.ts';
import type { Rules } from './rules.ts';
import { between, createDistrictSurvey, gapTo, spots } from './survey.ts';
import type { DistrictSurvey } from './survey.ts';

/** The things on the finished streets: the city's own meshes, doors and ways, and the game's own physics. */
let world: WorldQuery, ix: CityIndex, s: DistrictSurvey, rules: Rules, r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
const ground = STANDS.filter((q) => KINDS[q.model].mount === 'ground'), hung = STANDS.filter((q) => KINDS[q.model].mount !== 'ground'), count = (...m: ThingName[]): number => STANDS.filter((q) => m.includes(q.model)).length;
before(async () => {
  const b = readFileSync(new URL('../../../public/data/nav.bin', import.meta.url)), nav = readNav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); world = loadWorld(); ix = loadIndex(world); s = createDistrictSurvey(ix, nav, FIXED); rules = createRules(s, nav); r = await rig(world);
  const bin = (id: string): ArrayBuffer => { const f = readFileSync(new URL('../../../public/assets/landmarks/anam_front_district/' + id.replace('anam_front_district.', '') + '.bin', import.meta.url)); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
  await createModule({ ...r.services, world, physics: r.physics, scene: new Group(), places: { register() {} }, materials: { get: () => new MeshStandardNodeMaterial(), variant: () => new MeshStandardNodeMaterial() }, assets: { load: async (id: string) => (/\.(shell|collision)$/.test(id) ? bin(id) : new Texture()), release() {} } } as unknown as Services).init(); me = r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0);
});
after(() => { r.dispose(); });

test('the district has everything that was asked for', () => {
  for (const [least, ...m] of [[4, 'pocha_set'], [8, 'terrace_set'], [6, 'cart_hotteok', 'cart_skewer', 'cart_toast'], [15, 'bins'], [12, 'power_box'], [12, 'telecom_box'], [25, 'guard_fence'], [30, 'bollard'], [9, 'exit_sign'], [3, 'exit_map'], [6, 'bus_shelter'], [4, 'bike_station'], [30, 'planter'], [20, 'bench'], [2, 'phone_booth'], [8, 'crossing_shade'], [5, 'banner_stand'], [30, 'awning'], [40, 'neon_sign'], [8, 'pole_plate'], [10, 'pole_flag']] as [number, ...ThingName[]][]) assert.ok(count(...m) >= least, m.join(' and ') + ': ' + count(...m) + ' of ' + least);
});
test('exits 1 to 4 of 안암역 and of 고려대역 have posts of their own', () => { const looks = STANDS.filter((q) => q.model === 'exit_sign').map((q) => q.look); for (const l of [0, 1, 2, 3]) assert.ok(looks.includes(l), 'exit ' + (l + 1) + ' of 안암역'); for (const l of [4, 5, 6, 7]) assert.ok(looks.includes(l), 'exit ' + (l - 3) + ' of 고려대역'); });
test('nothing comes closer than 2.2 m to the things of chamsari_life and tripo_heroes', () => {
  assert.equal(FIXED.length, LIFE.length + HEROES.filter((q) => q.fixedY === null).length);
  for (const q of STANDS) { const b = KINDS[q.model].mount === 'ground' ? boxOf(q) : wholeOf(q); for (const o of FIXED) if (Math.hypot(o.x - q.x, o.z - q.z) < 9) assert.ok(between(b, o) >= ROOM.others, q.id + ' is ' + between(b, o).toFixed(2) + ' m from ' + o.id); for (const o of [...LIFE, ...HEROES]) assert.ok(Math.hypot(o.x - q.x, o.z - q.z) >= ROOM.others, q.id + ' and ' + o.id); }
});
test('nothing stands in the houses, stairs and doors of anam_interiors', () => { for (const q of ground) for (const site of INTERIORS) for (const [x, z] of spots(boxOf(q), 0.3)) { const [u, w] = toSite(site, x, z); for (const f of site.floors) { /* halls below the street are no hindrance */ if (f.ceilingY < rules.height(x, z)) continue; let c = false; for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) { const a = f.ring[i]!, b = f.ring[j]!; if (a[1]! > w !== b[1]! > w && u < (b[0]! - a[0]!) * (w - a[1]!) / (b[1]! - a[1]!) + a[0]!) c = !c; } assert.ok(!c, q.id + ' stands on ' + site.id + ' ' + f.id); } } });
test('no thing of the ground is in a house or on a roadway', () => { for (const q of ground) for (const [x, z] of spots(boxOf(q), 0.2)) { assert.equal(ix.buildingAt(x, z), null, q.id + ' is in a house'); assert.ok(ix.roadEdge(x, z) >= ROOM.kerb - 0.001, q.id + ' is ' + ix.roadEdge(x, z).toFixed(2) + ' m from the roadway'); } });
test('every place keeps all rules: crossings, stops, exits, doors, steps, missions, landmarks, posts and signs of the city', () => { for (const q of STANDS) assert.equal(rules.broken(q, STANDS), null, q.id); });
test('people keep 1.8 m to walk past wherever they had it before', () => { for (const q of ground) assert.equal(rules.narrows(q, STANDS), false, q.id + ' narrows the way'); });
test('the check of the way sees a yard that is shut and a pavement that is blocked', () => {
  // The mouth of a yard in 안암오거리, and a rail right across the pavement of 안암로 from the kerb to the houses.
  assert.equal(s.passage({ x: -355.48, z: 522.3, turn: 0.923, hx: 0.9, hz: 0.44, tall: 1 }, []), false); assert.equal(s.passage({ x: -355.48, z: 522.3, turn: 0.923, hx: 0.02, hz: 0.02, tall: 1 }, []), true);
  const q: Stand = { id: 'x', model: 'banner_stand', x: -355.48, z: 522.3, turn: 0.923, lift: 0, look: 0 }; assert.equal(rules.narrows(q, []), true);
});
test('things on walls and poles leave room for heads, and what is fixed to a wall has one', () => { for (const q of hung) { const b = wholeOf(q), low = ix.height(q.x, q.z) + q.lift + KINDS[q.model].min[1]; for (const [x, z] of spots(b, 0.3)) assert.ok(low - s.drawn(x, z) >= ROOM.head, q.id + ' hangs ' + (low - s.drawn(x, z)).toFixed(2) + ' m above the ground'); if (KINDS[q.model].mount === 'wall') assert.ok(ix.buildingAt(...toGame(q, 0, -0.12)), q.id + ' has no wall'); } });
test('no foot floats above the drawn pavement or sinks into it', () => {
  const v = new Vector3(); for (const q of ground) { const g = seat(rules.height, q), m = frameOf(q, g), k = KINDS[q.model], [hx, hz] = k.foot; for (const a of [-1, 0, 1]) for (const c of [-1, 0, 1]) { v.set(a * hx, 0, c * hz).applyMatrix4(m); const d = v.y - s.drawn(v.x, v.z); if (k.footing === 'follow') assert.ok(Math.abs(d) < 0.055, q.id + ' is ' + d.toFixed(3) + ' m off the ground'); else { assert.ok(d > -0.03, q.id + ' sinks by ' + d.toFixed(3) + ' m'); assert.ok(g.base > d, q.id + ' hangs without a base'); } } }
});
test('a changed map lifts and tilts everything with it', () => {
  for (const q of STANDS.filter((_, i) => i % 9 === 0)) for (const [gx, gz, y0] of [[0.07, -0.04, 3], [-0.02, 0.09, 40], [0, 0, 0]] as const) { const height = (x: number, z: number): number => y0 + gx * (x - q.x) + gz * (z - q.z), g = seat(height, q), m = frameOf(q, g), k = KINDS[q.model], v = new Vector3(); if (k.mount !== 'ground') { assert.ok(Math.abs(g.y - y0 - q.lift) < 1e-9, q.id); continue; } for (const a of [-1, 1]) for (const c of [-1, 1]) { v.set(a * k.foot[0], 0, c * k.foot[1]).applyMatrix4(m); const d = v.y - q.lift - height(v.x, v.z); if (k.footing === 'follow') assert.ok(Math.abs(d) < 0.012, q.id + ' ' + d); else assert.ok(d > -1e-6 && g.base - q.lift > d, q.id + ' ' + d); } }
});
test('solid things stop a runner', () => {
  const run = (from: readonly [number, number], to: readonly [number, number]): { x: number; z: number } => { me.teleport({ x: from[0], y: world.terrainHeight(...from) + 0.16, z: from[1] }, 0); me.setInput(STILL); r.step(10); for (let i = 0; i < 100; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = to[0] - p.x, dz = to[1] - p.z, l = Math.hypot(dx, dz); if (l < 0.15) break; me.setInput({ ...STILL, moveX: dx / l, moveZ: dz / l }); r.step(); } me.setInput(STILL); r.step(4); return { ...r.entities.get(r.entities.playerId)!.position }; };
  const seen = new Map<string, number>(); for (const q of ground) { const k = KINDS[q.model], b = k.solids.reduce((a, c) => ((c[1] - c[0]) * (c[5] - c[4]) > (a[1] - a[0]) * (a[5] - a[4]) ? c : a)); if ((seen.get(q.model) ?? 0) >= 3) continue; const mid = (b[0] + b[1]) / 2, from = toGame(q, mid, b[5] + 1.1), to = toGame(q, mid, b[4] - 0.5); if (ix.buildingAt(...from) || ix.open(...from) || STANDS.some((o) => o !== q && KINDS[o.model].mount === 'ground' && gapTo(boxOf(o), ...from) < 0.5) || FIXED.some((o) => gapTo(o, ...from) < 0.5)) continue; seen.set(q.model, (seen.get(q.model) ?? 0) + 1);
    const p = run(from, to), dx = p.x - q.x, dz = p.z - q.z, w = dx * Math.sin(q.turn) + dz * Math.cos(q.turn); assert.ok(w > b[5] + 0.05, q.id + ' let a runner through to ' + w.toFixed(2)); }
  for (const n of new Set(ground.map((q) => q.model))) assert.ok(seen.has(n), n + ' was never tried');
});
