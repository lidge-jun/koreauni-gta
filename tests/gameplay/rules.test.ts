import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openWay } from '../../src/gameplay/kit.ts';
import { again } from '../../src/gameplay/script/run.ts';
import type { SavePort, SaveV1 } from '../../src/contracts/save.ts';
import { claimCredits, captureFee, GRADUATION_CREDITS, hospitalFee, isUnlocked, payout, shopIncome, TOTAL_CREDITS } from '../../src/gameplay/economy.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { load, newState, toSave } from '../../src/gameplay/save.ts';
import { squirrelOdds } from '../../src/gameplay/town.ts';
import { Track } from '../../src/gameplay/track.ts';
import { levelOf, Warning } from '../../src/gameplay/warning.ts';
import { world } from '../world/load.ts';
import { content, rawContent as raw } from './support.ts';

const at = (p: readonly [number, number]) => ({ x: p[0], y: 0, z: p[1] });

test('repeated work pays 100, 85, 70 percent in steps of 100 won', () => {
  assert.deepEqual([0, 1, 2, 9].map((n) => payout(8000, n)), [8000, 6800, 5600, 5600]);
  assert.equal(payout(12000, 1, 3700), 13900);
});
test('first clear and first gold pay credits once', () => {
  assert.equal(claimCredits(true, true, 5).credits, 6); assert.equal(claimCredits(false, true, 5).credits, 1); assert.equal(claimCredits(false, false, 5).credits, 0);
});
test('hospital: three free visits, then 8 percent up to 30,000 won, half with a coupon', () => {
  assert.deepEqual([0, 1, 2].map((n) => hospitalFee(1e6, n, false)), [0, 0, 0]);
  assert.equal(hospitalFee(100000, 3, false), 8000); assert.equal(hospitalFee(1e6, 3, false), 30000); assert.equal(hospitalFee(1e6, 3, true), 15000); assert.equal(hospitalFee(0, 5, false), 0);
  assert.equal(captureFee(100000), 5000); assert.equal(captureFee(1e6), 20000);
});
test('shops pay for three days at most', () => { assert.equal(shopIncome(4, 1), 4000); assert.equal(shopIncome(4, 30), 12000); assert.equal(shopIncome(4, -1), 0); });
test('the squirrel gets likelier with gifts but never certain', () => { assert.ok(squirrelOdds(0, false) < squirrelOdds(3, false)); assert.ok(squirrelOdds(3, false) < squirrelOdds(3, true)); assert.equal(squirrelOdds(99, true), 0.75); });

const HIDE = { pursuit: 'none' as const, simEscape: 0, distance: 100, frozen: false };
test('warning levels rise at 10, 30, 60, 100 and 150 points', () => { assert.deepEqual([0, 9, 10, 29, 30, 60, 99, 100, 150, 900].map(levelOf), [0, 0, 1, 1, 2, 3, 3, 4, 5, 5]); });
test('the same offence counts once in ten seconds', () => { const w = new Warning(); assert.equal(w.add('assault', 3, 0), 3); assert.equal(w.add('assault', 3, 9.9), 0); assert.equal(w.add('theft', 12, 9.9), 12); assert.equal(w.add('assault', 3, 10), 3); assert.equal(w.points, 18); });
test('hiding clears level 1 after 8 seconds outside the circle, never inside it, in a chase or in the quiet zone', () => {
  const run = (o: Partial<typeof HIDE> | { pursuit: 'chasing' }, s: number, w = new Warning()): Warning => { if (!w.points) w.add('traffic', 10, 0); for (let i = 0; i < s * 60; i++) w.tick(1 / 60, { ...HIDE, ...o }); return w; };
  assert.equal(run({}, 7.9).level, 1); assert.equal(run({}, 8.1).level, 0);
  assert.equal(run({ distance: 20 }, 60).level, 1); assert.equal(run({ pursuit: 'chasing' }, 60).level, 1); assert.equal(run({ frozen: true }, 60).level, 1);
  const w = new Warning(); w.add('x', 10, 0); w.disguised = true; assert.equal(run({}, 4.9, w).level, 0);
});
test('while the simulation searches, its progress counts', () => { const w = new Warning(); w.add('x', 60, 0); assert.equal(w.tick(1 / 60, { ...HIDE, pursuit: 'searching', simEscape: 0.99, distance: 0 }), false); assert.equal(w.tick(1 / 60, { ...HIDE, pursuit: 'searching', simEscape: 1, distance: 0 }), true); assert.equal(w.level, 0); });
test('a kiosk takes one level away', () => { const w = new Warning(); w.add('x', 75, 0); w.drop(); assert.equal(w.level, 2); w.drop(); assert.equal(w.level, 1); w.drop(); assert.equal(w.points, 0); });

test('progress along a track', () => {
  const t = new Track([{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -10 }, { x: 10, y: 0, z: -10 }]);
  assert.equal(t.length, 20); const q = t.at(5, 2); assert.deepEqual([q.x, q.z], [2, -5]);
  const p = t.project(2, -5); assert.ok(Math.abs(p.s - 5) < 1e-9 && Math.abs(p.side - 2) < 1e-9); assert.equal(t.project(20, -10).s, 20);
});

const port = (r: ReturnType<SavePort['read']>): SavePort => ({ read: () => r, write() {}, clear() {} });
const WHERE = { position: { x: 1, y: 2, z: 3 }, yaw: 0.5, clockMinutes: 600, seed: 9 };
test('saving and loading keeps money, credits, missions, progress and collectibles', () => {
  const g = newState(); g.money = 12345; g.credits = 17; g.warningPoints = 30; g.missions.race = { state: 'done', step: 0, best: 88.5 }; g.collectibles.add('tiger:aegi'); g.progress['shop.egg'] = 1;
  const save = toSave(g, WHERE, '2026-12-23T00:00:00.000Z'), l = load(port({ status: 'ok', save: JSON.parse(JSON.stringify(save)) as SaveV1 }));
  assert.equal(l.status, 'loaded'); if (l.status === 'loaded') { assert.deepEqual(l.state, g); assert.deepEqual(l.where, WHERE); }
});
test('damaged and impossible saves are refused, running activities reopen, the story keeps its step', () => {
  assert.equal(load(port({ status: 'corrupt' })).status, 'damaged'); assert.equal(load(port({ status: 'empty' })).status, 'new');
  const good = toSave(newState(), WHERE, ''), bad = (f: (s: SaveV1) => void): string => { const s = structuredClone(good); f(s); return load(port({ status: 'ok', save: s })).status; };
  assert.equal(bad((s) => { s.player.money = -5; }), 'damaged'); assert.equal(bad((s) => { s.player.credits = 1.5; }), 'damaged'); assert.equal(bad((s) => { s.player.health = 0; }), 'damaged'); assert.equal(bad((s) => { s.collectibles = ['a', 'a']; }), 'damaged'); assert.equal(bad((s) => { s.progress.day = -1; }), 'damaged');
  const s = structuredClone(good); s.missions = { race: { state: 'active', step: 1, best: null }, delivery: { state: 'active', step: 0, best: 50 }, opening: { state: 'active', step: 4, best: null } };
  const l = load(port({ status: 'ok', save: s })); assert.ok(l.status === 'loaded'); if (l.status === 'loaded') { assert.equal(l.state.missions.race.state, 'open'); assert.equal(l.state.missions.delivery.state, 'done'); assert.deepEqual(l.state.missions.opening, { state: 'active', step: 4, best: null }); }
});

test('credits add up: 130 in the plan plus the electives, and graduation is reachable', () => {
  const c = content(), core = c.activities.filter((a) => a.credits >= 5 && a.id !== 'graduation');
  assert.equal(core.reduce((n, a) => n + a.credits + 1, 0) + c.map.tigers.length + c.map.shops.length + 10, TOTAL_CREDITS);
  // Every unlock step can be reached with what is open before it, without a single gold medal.
  for (const need of [15, 40, 70, GRADUATION_CREDITS]) { const open = c.activities.filter((a) => a.unlock < need && a.id !== 'graduation').reduce((n, a) => n + a.credits, 0) + c.map.tigers.length + c.map.shops.length; assert.ok(open >= need, `${need} credits, only ${open} on offer`); }
  assert.equal(c.activities.find((a) => a.id === 'resurfacer')!.unlock, 15); assert.ok(isUnlocked(15, 15) && !isUnlocked(15, 14));
});
test('broken content is refused with every problem named', () => {
  const r = raw(), a = r.activities as Record<string, unknown>[]; a[0].params = {}; a[1].id = a[2].id; (r.map as { shops: unknown[] }).shops = [];
  assert.throws(() => checkContent(r, contentSpecs), /params\.to[\s\S]*repeated id[\s\S]*map\.shops is empty/);
});
test('every place in the content stands in the open, can be walked to, and carries no height', () => {
  const c = content(), bad: string[] = [], gate = at([0, 0]);
  const walk = (name: string, p: readonly [number, number]): void => { const b = world.buildingAt(p[0], p[1]); if (b) bad.push(`${name}: inside ${b.name ?? b.id}`); else if (!world.route(gate, at(p), 'walk')) bad.push(`${name}: no way on foot`); };
  for (const a of c.activities) { walk(a.id, a.at); for (const [k, v] of Object.entries(a.params)) { if (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number')) { if (k !== 'crowds' && k !== 'coffees') walk(`${a.id}.${k}`, v as [number, number]); } else if (Array.isArray(v) && Array.isArray(v[0])) (v as [number, number][]).forEach((p, i) => { if (p.length === 2 && typeof p[0] === 'number') walk(`${a.id}.${k}[${i}]`, p); }); } }
  for (const k of ['kiosks', 'wardrobes', 'tigers', 'shops', 'goods'] as const) for (const p of c.map[k]) walk(`${k}.${p.id}`, p.at);
  walk('statue', c.map.statue.at); walk('hospital', c.map.hospital.at); walk('office', c.map.office.at);
  for (const s of c.opening.steps) { if (s.type === 'goto') { walk('opening.goto', s.to); if (s.vehicleAt) walk('opening.vehicle', s.vehicleAt); } if (s.type === 'flyover') walk('opening.spawn', s.spawn); }
  assert.deepEqual(bad, []);
  assert.doesNotMatch(JSON.stringify([c.activities, c.map]), /"(y|height|altitude)":/);
});
test('every spoken moment in the code has a line, and every failure has its own', () => {
  const c = content(), dir = new URL('../../src/gameplay/', import.meta.url), files = [...readdirSync(dir).map((f) => f), ...readdirSync(new URL('activities/', dir)).map((f) => `activities/${f}`)].filter((f) => f.endsWith('.ts')), missing: string[] = [];
  const text = files.map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  for (const m of text.matchAll(/'((?:race|delivery|chase|tiger|cap|ambulance|shuttle|team|ice|hockey|library|clock|pool|quiet|shop|train|kettle|chair|eagle|cheer|grad|kiosk|statue|shove|hit|bill)\.[a-z0-9.]+)'/g)) if (!['statue.met', 'statue.gifts'].includes(m[1]) && !c.map.lines[m[1]] && !c.activities.some((a) => a.grants === m[1])) missing.push(m[1]);
  assert.deepEqual(missing, []);
  for (const a of c.activities) { for (const r of ['downed', 'caught']) assert.ok(a.lines.fail[r], `${a.id}: no line for ${r}`); if (a.limitS > 0 && !['resurfacer', 'hockey'].includes(a.kind)) assert.ok(a.lines.fail.time, `${a.id}: no line for time`); }
});
test('a retry from a checkpoint can still be won, and never gives back more than was there at the start', () => {
  const high = { value: 70, max: 100, good: true }, low = { value: 0, max: 100, good: false };
  assert.deepEqual([again(3, high), again(55, high), again(90, high)], [42, 55, 90]); assert.deepEqual([again(97, low), again(20, low)], [40, 20]);
});
test('a place in plain sight is shown in a straight line, one behind a building is not', () => {
  const y = (x: number, z: number) => ({ x, y: world.terrainHeight(x, z), z }); assert.ok(openWay(world, y(-278, 455.6), y(-300, 440))); assert.ok(!openWay(world, y(-278, 455.6), y(-370, 480)), 'too far');
  const b = world.buildingAt(-476, 556)!; assert.ok(b, 'a building that the map has'); assert.ok(!openWay(world, y(-479.2, 553.5), y(-470, 560)));
});
