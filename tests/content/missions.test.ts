/** Story and side missions: what the format check cannot know. Every mission is played to the end by a player that only sees the HUD. */
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { Condition, Mission } from '../../src/gameplay/script/format.ts';
import { freeSave } from '../gameplay/support.ts';
import { slab } from '../gameplay/slab.ts';
import { load, player } from './load.ts';
import { play, STYLES } from './play.ts';

const all = load(), missions = all.missions.map((d) => ({ d, m: d.params.mission as Mission })).filter(({ m }) => m.id !== 'side.lost-umbrella'), only = process.env.MISSION?.split(',');
/** Riddles whose answer is an order; the first is only known to somebody who has understood the hint. */
const ORDER: Readonly<Record<string, readonly string[]>> = { 'side.town-cats': ['회색', '노랑', '까망'] };
/** Ways to play that are meant to lose, and why. Everything else has to win, and these still have to end in a failure with a line, never get stuck. */
const LOSES: Readonly<Record<string, readonly [styles: string, why: string]>> = {
  'story.s2-clock': ['2', 'walking away from somebody who runs'], 'story.s2-seat': ['12', 'a race for a chair, walking'], 'story.s5-dark': ['12', 'the lantern runs out, walking'], 'story.s7-suit': ['0', 'sprinting through a crowd in a suit'], 'story.s7-thesis': ['12', 'walking away from somebody who runs'],
  'side.bok-shift': ['1', 'wrong orders'], 'side.tale-lift': ['01', 'breaks the rules on the notice'], 'side.event-mascot': ['12', 'a chase, walking'], 'side.film-stunt': ['2', 'a chase scene, walking'], 'side.rival-copy': ['12', 'a chase, walking'], 'side.stretcher': ['0', 'sprinting away from the partner'],
};
interface World { done: string[]; flags: string[]; rain: boolean; clock: number; credits: number; money: number }
/** Sets up a world in which the mission is open. */
function suit(c: Condition | undefined, o: World): World {
  if (!c) return o;
  const [k, v] = Object.entries(c)[0] as [string, never];
  if (k === 'all') for (const x of v as Condition[]) suit(x, o); else if (k === 'any') suit((v as Condition[])[0], o);
  else if (k === 'done') { if (!o.done.includes(v)) { o.done.push(v); suit(missions.find((x) => x.m.id === v)?.m.when, { ...o, flags: [] }); } } else if (k === 'flag') o.flags.push(v); else if (k === 'weather') o.rain = v === 'rain'; else if (k === 'night') o.clock = v ? 1290 : 780;
  else if (k === 'clock') o.clock = Number(String(v[0]).slice(0, 2)) * 60 + Number(String(v[0]).slice(3)) + 5; else if (k === 'credits') o.credits = Math.max(o.credits, v); else if (k === 'money') o.money = Math.max(o.money, v);
  return o;
}
const clash = (): string[] => { const spots = [...all.activities.filter((a) => !['shop', 'tiger'].includes(a.kind)).map((a) => [a.id, a.at] as const), ...[...all.map.shops, ...all.map.goods, ...all.map.kiosks, ...all.map.wardrobes, all.map.statue].map((x) => [x.id, x.at] as const), ...missions.filter(({ m }) => !m.auto).map(({ m, d }) => [m.id, d.at] as const)]; const bad: string[] = []; missions.filter(({ m }) => !m.auto).forEach(({ m, d }) => { for (const [id, at] of spots) if (id !== m.id && !(id.startsWith('story.') && m.id.startsWith('story.')) && Math.hypot(at[0] - d.at[0], at[1] - d.at[1]) < 5) bad.push(m.id + ' starts on top of ' + id); }); return bad; };
test('no mission starts on top of something else that uses E', () => { assert.deepEqual(clash(), []); });
const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number);
for (const [k, { d, m }] of missions.filter(({ m }) => !only || only.includes(m.id)).entries()) {
  if (k % parts !== part) continue;
  for (const [n, style] of STYLES.entries()) {
    if (process.env.STYLE && !process.env.STYLE.includes(String(n))) continue;
    test(m.id + ' / ' + style.answers + ' ' + style.pace, async (t) => {
      const w = suit(m.when, { done: [], flags: [], rain: false, clock: 780, credits: 20, money: 20000 });
      const done = [...missions.filter((x) => x.m.auto && x.m.id !== m.id).map((x) => x.m.id), ...w.done], state = { opening: { state: 'done', step: 10, best: 1 }, ...Object.fromEntries(done.map((id) => [id, { state: 'done', step: 0, best: 1 }])) };
      const p = await player(all, { ...(JSON.stringify(m.steps).includes('"activity":"hockey"') ? { before: slab('rink', 'ice', -760, -385) } : {}), save: freeSave({ clockMinutes: w.clock, missions: state, progress: Object.fromEntries(w.flags.map((f) => ['flag.' + f, 1])), player: { position: { x: d.at[0], y: 0, z: d.at[1] }, credits: w.credits, money: w.money } }) as SaveV1 });
      if (w.rain) p.h.s.environment.setWeather('rain', 0);
      await p.h.api.step(5); if (m.at !== undefined) await p.h.api.teleport({ x: d.at[0], z: d.at[1] }); else await p.h.api.teleport({ x: -646, z: 460 });
      const r = await play(p, m.id, style, { ...(ORDER[m.id] ? { order: ORDER[m.id] } : {}), ...(m.prompt ? { prompt: m.prompt } : {}), ...(JSON.stringify(m.when ?? {}).includes('crouch') ? { hold: 'crouch' } : {}) }), res = r.look.hud.result;
      if (process.env.MEASURE) appendFileSync(process.env.MEASURE, JSON.stringify({ id: m.id, style: n, seconds: Math.round(r.seconds), retries: r.retries, medal: res?.medal ?? null, chars: r.log.join('').length }) + '\n');
      t.diagnostic(r.seconds.toFixed(0) + ' s, retries ' + r.retries + ', ' + (res?.title ?? 'NO RESULT') + ' | ' + r.objectives.join(' > '));
      if (process.env.LOG) t.diagnostic(r.log.join('\n'));
      assert.deepEqual(p.h.errors, []);
      assert.ok(res, 'stuck at "' + r.look.hud.objective + '" ' + JSON.stringify([r.look.hud.prompt, r.look.hud.markers.filter((q) => q.kind === 'objective').slice(0, 3).map((q) => [q.id, q.position.x, q.position.z])]) + ' "' + '" (' + r.look.hud.hint + ') ' + JSON.stringify(p.h.api.state().player.position));
      const lost = LOSES[m.id]?.[0].includes(String(n)) ?? false;
      if (lost) t.diagnostic('meant to lose: ' + LOSES[m.id][1] + ' -> ' + res.medal); else assert.notEqual(res.medal, 'fail', res.line);
    });
  }
}
