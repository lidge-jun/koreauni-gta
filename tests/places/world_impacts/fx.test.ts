import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEAVES, Motes } from '../../../src/places/world_impacts/fx.ts';
import { RECIPES, synthesize } from '../../../src/places/world_impacts/sound.ts';
import type { SoundName } from '../../../src/places/world_impacts/sound.ts';
import { ride, street, tree } from './support.ts';

test('tyres throw up water in the rain at speed, and nothing on a dry road or at walking pace', async () => {
  const run = async (wet: number, speed: number): Promise<number> => { const g = await street({}); g.env.rain = g.env.wetness = wet; const id = g.car('sedan', 0, 60, speed); g.run(1, ride(g, id)); const n = g.parts.fx.drops.motes.alive + g.parts.fx.puffs.motes.alive; g.dispose(); return n; };
  const fast = await run(1, 20), slow = await run(1, 9); assert.ok(fast > 60, fast + ' at 72 km/h'); assert.ok(slow > 5 && slow < fast, slow + ' at 32 km/h'); assert.equal(await run(0, 20), 0); assert.equal(await run(1, 4), 0);
});
test('leaves whirl up behind a fast car under trees, turning to both sides, and stick when wet', async () => {
  const run = async (speed: number, wet: number, trees = true) => { const g = await street({ trees: trees ? Array.from({ length: 12 }, (_, i) => tree(i % 2 ? 3 : -3, 40 - i * 5)) : [] }); g.env.wetness = wet; const id = g.car('sedan', 0, 50, speed); let up = 0; g.run(1.6, () => { ride(g, id)(); const { p, age, life } = g.parts.fx.leaves.motes; for (let i = 0; i < LEAVES; i++) if (age[i]! < life[i]!) up = Math.max(up, p[i * 3 + 1]!); }); const n = g.parts.fx.leaves.motes.alive, x = g.parts.fx.leaves.motes.p; let left = 0, right = 0; for (let i = 0; i < n; i++) if (x[i * 3]! < 0) left++; else right++; g.dispose(); return { n, up, left, right }; };
  const dry = await run(19, 0); assert.ok(dry.n > 25, dry.n + ' leaves'); assert.ok(dry.up > 0.6 && dry.up < 4, 'up to ' + dry.up.toFixed(1) + ' m'); assert.ok(dry.left > 5 && dry.right > 5); const wet = await run(19, 1); assert.ok(wet.n < dry.n * 0.5, wet.n + ' when wet'); assert.equal((await run(5, 0)).n, 0); assert.equal((await run(19, 0, false)).n, 0);
});
test('particles live in fixed lists: the oldest makes room and nothing is made while playing', () => {
  const m = new Motes(4), lists = [m.p, m.v, m.age]; for (let i = 0; i < 9; i++) m.add(i, 1, 0, 0, 0, 0, 1, 1, 0, 1, [1, 1, 1], 0, 0); assert.equal(m.alive, 4); assert.deepEqual([...m.p].filter((_, i) => i % 3 === 0), [8, 5, 6, 7]); for (let i = 0; i < 120; i++) m.step(1 / 60, 0, 9.81, 0.3); assert.equal(m.alive, 0); assert.ok(lists[0] === m.p && lists[1] === m.v && lists[2] === m.age);
});
test('nothing that lies or flies is drawn far from the camera', async () => { const g = await street({ trees: [tree(0, 180)] }); g.s.camera.position.set(0, 3, -120); g.parts.trees.hit(g.parts.trunks.nearest(0, 180, 1)!, 14000, 0, 1); assert.equal(g.parts.fx.leaves.motes.alive, 0); g.dispose(); });
test('every sound is audible, free of clipping, and starts and ends in silence', () => {
  for (const n of Object.keys(RECIPES) as SoundName[]) { const r = RECIPES[n], d = synthesize(n, 24000); let top = 0, sum = 0; for (const v of d) { assert.ok(Number.isFinite(v), n); top = Math.max(top, Math.abs(v)); sum += v * v; } assert.ok(Math.abs(top - r.peak) < 0.01 && top < 1, n + ' peaks at ' + top.toFixed(2)); assert.ok(Math.sqrt(sum / d.length) > 0.01, n + ' is too quiet'); assert.ok(Math.abs(d.reduce((a, b) => a + b, 0) / d.length) < 0.01, n + ' has an offset'); if ('loop' in r) assert.ok(Math.abs(d[0]! - d[d.length - 1]!) < 0.35, n + ' clicks at its seam'); else assert.ok(Math.abs(d[0]!) < 0.02 && Math.abs(d[d.length - 1]!) < 0.02, n); }
});
