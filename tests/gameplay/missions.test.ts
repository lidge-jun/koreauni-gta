/** Written missions: the format, the places, and one run of every mission by a player who only reads the HUD. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { world } from '../world/load.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import { ACTIONS_DO, checkMission, CONDITIONS, EVENTS, RULES } from '../../src/gameplay/script/format.ts';
import type { Condition, Mission } from '../../src/gameplay/script/format.ts';
import { play, STYLES } from '../content/play.ts';
import type { Style } from '../content/play.ts';
import { content, freeSave, player, rawContent, onMissions } from './support.ts';

const only = process.env.MISSION, files = rawContent().missions, all = content(), known = { missions: new Set([...files.map((f) => (f.data as Mission).id), ...all.activities.map((a) => a.id), 'opening']), activities: new Set(all.activities.map((a) => a.id)), landmarks: new Set(Object.keys(LANDMARKS)) };
const example = (): Record<string, any> => structuredClone(files.find((f) => f.file === 'side/lost-umbrella')!.data as Record<string, any>);

test('the handbook names every word of the format', () => {
  const book = readFileSync(new URL('../../public/content/README.md', import.meta.url), 'utf8');
  assert.deepEqual([...Object.keys(CONDITIONS), ...Object.keys(ACTIONS_DO), ...Object.keys(RULES), ...EVENTS, ...Object.values(RULES).flatMap((r) => Object.keys(r))].filter((w) => !book.includes(`\`${w}\``) && !book.includes(`"${w}"`)), []);
});
test('mistakes are named with their path', () => {
  const cases: [(m: Record<string, any>) => void, RegExp][] = [
    [(m) => { m.steps[1].goal = { nearby: { to: '@door', r: 3 } }; }, /steps\[1\] \(run\)\.goal\.nearby is not a known condition/],
    [(m) => { m.steps[1].rules[0].style = 'mob'; }, /rules\[0\]\.style must be one of/],
    [(m) => { m.steps[0].talk[0].do.push({ goto: 'nowhere' }); }, /goto is not a step/],
    [(m) => { m.rules[0].empty = [{ fail: 'lost' }]; }, /needs a line under fail/],
    [(m) => { delete m.fail.caught; }, /fail\.caught needs a line/],
    [(m) => { m.cast.junior.type = 'dragon'; }, /cast\.junior\.type must be one of/],
    [(m) => { m.steps[1].enter = [{ add: { score: 1 } }]; }, /score must be listed in vars/],
    [(m) => { m.when = { done: 'story.none' }; }, /unknown mission 'story\.none'/],
    [(m) => { m.when = { all: [{ night: true }, { still: 3 }] }; }, /when\.still only has a value/],
    [(m) => { m.steps[1].rules.push({ type: 'ride', profile: 'chair' }); }, /who is needed/],
    [(m) => { m.colour = 'red'; }, /mission\.colour is not a word/],
    [(m) => { m.steps = [{ id: 'a', objective: 'x' }]; }, /can never end/],
    [(m) => { m.intro = [['나', '가'.repeat(71)]]; }, /subtitles hold 70/],
  ];
  assert.deepEqual(checkMission(example(), known), []);
  for (const [spoil, want] of cases) { const m = example(); spoil(m); assert.match(checkMission(m, known).join('\n'), want); }
});
test('every place stands in the open and can be reached on foot', () => {
  const bad: string[] = [];
  for (const { file, data } of files) for (const m of JSON.stringify(data).matchAll(/"([\w-]+)":\[(-?[\d.]+),(-?[\d.]+)\]/g)) {
    if (['every', 'clock'].includes(m[1])) continue; const x = Number(m[2]), z = Number(m[3]), b = world.buildingAt(x, z);
    if (b) bad.push(`${file}: ${m[1]} [${x}, ${z}] is inside ${b.name ?? b.id}`); else if (!world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk')) bad.push(`${file}: ${m[1]} [${x}, ${z}] cannot be reached on foot`);
  }
  assert.deepEqual(bad, []);
});
/** Finds a state of the world in which a mission is open. */
const suit = (c: Condition | undefined, o: { done: string[]; flags: string[]; rain: boolean; clock: number; credits: number; money: number }): void => {
  if (!c) return; const [k, v] = Object.entries(c)[0] as [string, never];
  if (k === 'all') for (const x of v as Condition[]) suit(x, o); else if (k === 'any') suit((v as Condition[])[0], o);
  else if (k === 'done') o.done.push(v); else if (k === 'flag') o.flags.push(v); else if (k === 'weather') o.rain = v === 'rain'; else if (k === 'night') o.clock = v ? 1290 : 780; else if (k === 'clock') o.clock = Number(String(v[0]).slice(0, 2)) * 60 + Number(String(v[0]).slice(3)) + 5; else if (k === 'credits') o.credits = Math.max(o.credits, v); else if (k === 'money') o.money = Math.max(o.money, v);
};
/** The way to play that wins where sprinting is meant to lose: a crowd in a suit, a notice with rules, a partner with a stretcher. */
const PLAY: Readonly<Record<string, Style>> = { 'story.s7-suit': STYLES[1], 'side.tale-lift': STYLES[2], 'side.stretcher': STYLES[1], /* asks again until the answer is right */ 'side.event-group': { answers: 'AW', pace: 'sprint' } };
const ORDER: Readonly<Record<string, readonly string[]>> = { 'side.town-cats': ['회색', '노랑', '까망'] };
// Every way to play each mission is covered in tests/content; here each one runs once in the game as it ships, with the index files.
for (const d of all.missions) {
  const m = d.params.mission as Mission; if (only && m.id !== only) continue;
  test(m.id + ' can be played to the end', async (t) => {
    const o = { done: [] as string[], flags: [] as string[], rain: false, clock: 780, credits: 20, money: 20000 }; suit(m.when, o);
    // What came before was finished too, otherwise an earlier mission that starts at the same place is offered instead.
    for (let i = 0; i < o.done.length; i++) { const w = (all.missions.find((x) => x.id === o.done[i])?.params.mission as Mission | undefined)?.when, before = { ...o, done: [] as string[] }; suit(w, before); for (const id of before.done) if (!o.done.includes(id)) o.done.push(id); }
    // Every other automatic mission counts as finished, so that the story does not start something else.
    const done = [...all.missions.filter((x) => (x.params.mission as Mission).auto && x.id !== m.id).map((x) => x.id), ...o.done];
    const missions = { opening: { state: 'done', step: 10, best: 1 }, ...Object.fromEntries(done.map((id) => [id, { state: 'done', step: 0, best: 1 }])) };
    const p = onMissions(await player({ save: freeSave({ clockMinutes: o.clock, missions, progress: Object.fromEntries(o.flags.map((f) => ['flag.' + f, 1])), player: { position: { x: d.at[0], y: 0, z: d.at[1] }, credits: o.credits, money: o.money } }) as SaveV1 }));
    if (process.env.TRACE) for (const k of ['entity.downed', 'entity.damaged', 'player.caught', 'player.respawned', 'crime.reported', 'warning.changed', 'mission.changed'] as const) p.h.s.events.on(k, (e) => { if (!('target' in e) || e.target === p.h.s.entities.playerId || e.source === p.h.s.entities.playerId) console.log('EVENT', (p.h.loop.tick / 60).toFixed(1), k, JSON.stringify(e)); });
    if (o.rain) p.h.s.environment.setWeather('rain', 0);
    await p.h.api.step(5); await p.h.api.teleport(m.at === undefined ? { x: -646, z: 460 } : { x: d.at[0], z: d.at[1] });
    const r = await play(p as never, m.id, PLAY[m.id] ?? STYLES[0], { ...(ORDER[m.id] ? { order: ORDER[m.id] } : {}), ...(m.prompt ? { prompt: m.prompt } : {}), ...(JSON.stringify(m.when ?? {}).includes('crouch') ? { hold: 'crouch' } : {}) }), res = r.look.hud.result;
    t.diagnostic(r.seconds.toFixed(0) + ' s, retries ' + r.retries + ', ' + JSON.stringify(res));
    assert.deepEqual(p.h.errors, []); assert.ok(res, "stuck at '" + r.look.hud.objective + "' (" + r.look.hud.hint + ') ' + JSON.stringify(p.h.api.state().player.position));
    assert.notEqual(res.medal, 'fail', res.line);
  });
}
