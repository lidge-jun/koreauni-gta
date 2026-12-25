import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Vector3 } from 'three/webgpu';
import type { WorldQuery } from '../../../src/contracts/world.ts';
import type { CityIndex } from '../../../src/city/core/data.ts';
import { frameOf } from '../../../src/places/chamsari_life/crowd.ts';
import { seat } from '../../../src/places/chamsari_life/ground.ts';
import { createModule } from '../../../src/places/chamsari_life/module.ts';
import { KINDS, sizeOf, STANDS, toGame } from '../../../src/places/chamsari_life/sites.ts';
import type { ModelName, Stand } from '../../../src/places/chamsari_life/sites.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import { readNav } from '../../../src/world/nav.ts';
import { loadIndex, loadWorld } from '../../city/helpers.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { boxOf, createRules } from './rules.ts';
import type { Rules } from './rules.ts';
import { createSurvey, gapTo, spots } from './survey.ts';
import type { Survey } from './survey.ts';

/** The things on the finished streets: the city's own meshes, doors and ways, and the game's own physics. */
let world: WorldQuery, ix: CityIndex, s: Survey, rules: Rules, r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => {
  const b = readFileSync(new URL('../../../public/data/nav.bin', import.meta.url)), nav = readNav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  world = loadWorld(); ix = loadIndex(world); s = createSurvey(ix, nav); rules = createRules(s, nav); r = await rig(world);
  await createModule({ ...r.services, world, physics: r.physics, scene: { add() {}, remove() {} } } as unknown as Services).init(); me = r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0);
});
after(() => { r.dispose(); });
const count = (m: ModelName): number => STANDS.filter((q) => q.model === m).length;

test('there is as much of everything as the streets are meant to have', () => {
  const range = (m: ModelName[], lo: number, hi: number): void => { const n = m.reduce((k, q) => k + count(q), 0); assert.ok(n >= lo && n <= hi, m.join(' and ') + ': ' + n); };
  range(['delivery_scooter'], 8, 12); range(['terrace_table'], 6, 10); range(['parasol_table'], 5, 8); range(['menu_board', 'light_sign', 'air_sign'], 12, 16); range(['vending_machine', 'photo_booth'], 3, 5); range(['ac_stack'], 10, 15); range(['bungeo_cart', 'fruit_stand'], 2, 4);
});
test('nothing stands in a house, on a roadway, a crossing or steps, before a door, at a stop, in a tree, a post or other things of the street', () => { for (const q of STANDS) assert.equal(rules.broken(q, STANDS), null, q.id); });
test('people keep 1.8 m to walk past wherever they had it before', () => { for (const q of STANDS) assert.equal(rules.narrows(q, STANDS), false, q.id + ' narrows the way'); });
test('the check of the way sees a dead end that is closed', () => {
  // The mouth of the yard beside s1-16416-25179-2: a stall here once shut it off while every street around stayed open.
  const stall = { id: 'x', model: 'fruit_stand', x: -355.48, z: 522.3, turn: 0.923, lift: 0.016, shade: 0 } as const; assert.equal(rules.narrows(stall, []), true); assert.equal(rules.narrows(STANDS.find((q) => q.id === 'fruit_stand_ogeori_1')!, []), false);
});
test('no foot floats above the drawn pavement or sinks into it', () => {
  const v = new Vector3(); for (const q of STANDS) {
    const g = seat(rules.height, q), m = frameOf(q, g), [hx, hz] = sizeOf(q.model);
    for (const a of [-1, 0, 1]) for (const c of [-1, 0, 1]) { v.set(a * hx, 0, c * hz).applyMatrix4(m); const d = v.y - s.drawn(v.x, v.z); if (KINDS[q.model].footing === 'follow') assert.ok(Math.abs(d) < 0.045, q.id + ' is ' + d.toFixed(3) + ' m off the ground'); else { assert.ok(d > -0.02, q.id + ' sinks by ' + d.toFixed(3) + ' m'); assert.ok(g.base > d, q.id + ' hangs ' + d.toFixed(3) + ' m above the ground without a base'); } }
  }
});
test('a changed map lifts and tilts everything with it', () => {
  for (const q of STANDS.slice(0, 20)) for (const [gx, gz, y0] of [[0.07, -0.04, 3], [-0.02, 0.09, 40], [0, 0, 0]] as const) {
    const height = (x: number, z: number): number => y0 + gx * (x - q.x) + gz * (z - q.z), g = seat(height, q), m = frameOf(q, g), [hx, hz] = sizeOf(q.model), v = new Vector3(); assert.ok(g.off < 1e-6);
    for (const a of [-1, 1]) for (const c of [-1, 1]) { v.set(a * hx, 0, c * hz).applyMatrix4(m); const d = v.y - q.lift - height(v.x, v.z); if (KINDS[q.model].footing === 'follow') assert.ok(Math.abs(d) < 0.01, q.id + ' ' + d); else assert.ok(d > -1e-6 && g.base - q.lift > d, q.id + ' ' + d); }
  }
});
test('everything stops a runner, and a runner gets past', () => {
  const run = (from: readonly [number, number], to: readonly [number, number], seconds: number): { x: number; z: number } => { me.teleport({ x: from[0], y: world.terrainHeight(...from) + 0.05, z: from[1] }, 0); me.setInput(STILL); r.step(12); for (let i = 0; i < seconds * 60; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = to[0] - p.x, dz = to[1] - p.z, l = Math.hypot(dx, dz); if (l < 0.15) break; me.setInput({ ...STILL, moveX: dx / l, moveZ: dz / l }); r.step(); } me.setInput(STILL); r.step(6); return r.entities.get(r.entities.playerId)!.position; };
  const solid = (q: Stand): { x: number; z: number; turn: number; hx: number; hz: number; tall: number } => { const b = boxOf(q), k = KINDS[q.model].solid; return { ...b, hx: b.hx * k[0], hz: b.hz * k[2] }; }; let tried = 0;
  for (const q of STANDS) { const [, hz] = sizeOf(q.model), from = toGame(q, 0, hz + 1.3); if (ix.buildingAt(...from) || STANDS.some((o) => o.id !== q.id && gapTo(boxOf(o), ...from) < 0.6)) continue; tried++; const p = run(from, [q.x, q.z], 2.5); assert.ok(gapTo(solid(q), p.x, p.z) > 0.05, q.id + ' was walked into'); }
  assert.ok(tried > STANDS.length * 0.7, 'only ' + tried + ' were tried');
});
test('boxes of the rules cover the models', () => { for (const q of STANDS) for (const [x, z] of spots(boxOf(q))) assert.ok(gapTo(boxOf(q), x, z) < 1e-6); });
