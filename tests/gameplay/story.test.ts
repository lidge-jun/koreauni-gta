/** The whole story in one save, from the end of the opening to the graduation, walking from one part to the next. Nothing is teleported or skipped. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { play, STYLES } from '../content/play.ts';
import type { Style } from '../content/play.ts';
import { content, freeSave, player, onMissions } from './support.ts';

const all = content(), mission = (id: string): Mission => all.missions.find((d) => d.id === id)!.params.mission as Mission, story = all.missions.filter((d) => d.id.startsWith('story.'));
const CAREFUL: Readonly<Record<string, Style>> = { 'story.s7-suit': STYLES[1], 'side.event-group': { answers: 'AW', pace: 'sprint' } };

test('from the first tiger to the graduation in one save', { skip: process.env.LONG ? false : 'takes minutes; run it with LONG=1' }, async (t) => {
  const p = onMissions(await player({ save: freeSave({ missions: { opening: { state: 'done', step: 10, best: 300 } }, player: { position: { x: -646, y: 6, z: 460 }, credits: 21, money: 31200 } }) as SaveV1 })), { bot, h } = p, began = h.loop.tick, by: string[] = [];
  await h.api.step(5); await h.api.teleport({ x: -646, z: 460 });
  const minutes = (): string => ((h.loop.tick - began) / 3600).toFixed(1), run = async (id: string): Promise<void> => {
    const m = mission(id), r = await play(p as never, id, CAREFUL[id] ?? STYLES[0], { ...(m.prompt ? { prompt: m.prompt } : {}), retries: 6 }), res = r.look.hud.result; by.push(minutes() + ' min ' + id + ' ' + (res?.medal ?? 'none') + (r.retries ? ' after ' + r.retries + ' retries' : ''));
    if (h.s.hud.screen === 'result') { h.s.hud.screen = 'playing'; await h.api.step(3); }
    if (id.startsWith('story.')) assert.ok(res && res.medal !== 'fail', id + ': ' + (res?.line ?? 'stuck at ' + r.look.hud.objective + ' ' + JSON.stringify(h.api.state().player.position)) + '\n' + by.join('\n'));
  };
  for (let guard = 0; guard < 200; guard++) {
    const s = await bot.look(), left = story.filter((d) => s.missions[d.id]?.best == null); if (!left.length) break;
    if (s.running) { await run(s.running); continue; }
    if (h.s.hud.screen === 'result') { h.s.hud.screen = 'playing'; await h.api.step(3); continue; }
    const next = left.find((d) => s.closed[d.id] === null); if (!next) { await h.api.step(60); if (guard > 190) assert.fail('nothing of the story is open: ' + left.map((d) => d.id + ' ' + s.closed[d.id]).join(', ') + '\n' + by.join('\n')); continue; }
    // The last part may have ended in a car; the way to the next one is walked.
    if (h.s.entities.get(h.s.entities.playerId)!.vehicle !== null) { await bot.hold(['handbrake'], 60); await bot.tap('interact'); await h.api.step(12); continue; }
    const m = mission(next.id); if (m.auto && m.at === undefined) { await bot.wait((x) => x.running !== null, 3600, 30); continue; }
    const go = await bot.chase((x) => x.running !== null || Math.hypot(h.api.state().player.position.x - next.at[0], h.api.state().player.position.z - next.at[1]) < 1.4, { limitTicks: 40000, radius: 1.4, slice: 120, at: { x: next.at[0], z: next.at[1] } }); assert.ok(go.ok, next.id + ' cannot be reached from ' + JSON.stringify([h.api.state().player.position, h.api.state().vehicle, h.s.entities.get(h.s.entities.playerId)!.authority, h.s.hud.screen, h.s.hud.prompt, h.s.hud.subtitle, h.s.hud.hint]) + '\n' + by.join('\n'));
    if (go.look.running === null) { await h.api.step(6); await run(next.id); }
  }
  const s = await bot.look(); t.diagnostic(by.join('\n')); t.diagnostic(minutes() + ' minutes, ' + s.hud.credits + ' credits, ' + s.hud.money + ' won'); assert.deepEqual(h.errors, []); assert.ok(s.missions['story.s8-grad']?.best != null, 'not graduated'); assert.equal(s.progress['flag.graduated'], 1);
});
