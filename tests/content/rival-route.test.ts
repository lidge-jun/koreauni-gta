/**
 * "최단 거리의 함정" once hung on a coin toss: the rival reached the first line in the same second as somebody who walks, so one nudge in the crowd lost the
 * leg, and she kept running after a lost leg and was counted as its winner as well. Whoever walks could then never win, not even by trying again.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mission } from '../../src/gameplay/script/format.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { freeSave } from '../gameplay/support.ts';
import { load, player } from './load.ts';
import { play, STYLES } from './play.ts';

const all = load(), d = all.missions.find((x) => x.id === 'side.rival-route')!, m = d.params.mission as Mission;
const begin = async (seed: number) => {
  const done = [...all.missions.filter((x) => (x.params.mission as Mission).auto).map((x) => x.id), 'story.s3-team'];
  const p = await player(all, { seed, save: freeSave({ clockMinutes: 780, missions: { opening: { state: 'done', step: 10, best: 1 }, ...Object.fromEntries(done.map((id) => [id, { state: 'done', step: 0, best: 1 }])) }, player: { position: { x: d.at[0], y: 0, z: d.at[1] }, credits: 20, money: 20000 } }) as SaveV1 });
  await p.h.api.step(5); await p.h.api.teleport({ x: d.at[0], z: d.at[1] }); return p;
};
// Before the repair a walk lost with 1, 2, 4, 6 and 7, and 8 counted one leg for both sides.
for (const seed of [1, 2, 4, 6, 7, 8]) test('walking clears the mission at the first try, seed ' + seed, async () => {
  const r = await play(await begin(seed), m.id, STYLES[1], { prompt: m.prompt }); assert.equal(r.retries, 0); assert.equal(r.look.hud.result?.medal, 'clear'); assert.match(r.look.hud.result!.title, / 2점$/);
  assert.ok(!r.log.some((l) => l.startsWith('도착. 오차')), 'the rival claims a leg that she lost');
});
test('gold still takes a sprint', async () => { const r = await play(await begin(3), m.id, STYLES[0], { prompt: m.prompt }); assert.equal(r.look.hud.result?.medal, 'gold'); });
test('whoever stands still still loses to her', async () => {
  const { h, bot } = await begin(1234); await bot.tap('interact'); const said = new Set<string>();
  for (let i = 0; i < 60 * 90 && !h.s.hud.result; i++) { await h.api.step(1); if (h.s.hud.subtitle) said.add(h.s.hud.subtitle.text); if (h.s.hud.prompt?.key.includes('·') && i % 30 === 0) await bot.tap('moveLeft'); }
  assert.equal(h.s.hud.result?.medal, 'fail'); assert.ok([...said].some((l) => l.startsWith('안녕하세요. 네')), 'she greets on her way');
});
