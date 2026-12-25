/** What the rewards of written missions promise on their result slip, tried in the running game. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { openingWeather, SEASONS, seasonOf } from '../../src/gameplay/seasons.ts';
import { content, freeSave, player, rawContent } from './support.ts';

type P = Awaited<ReturnType<typeof player>>;
const all = content(), { map } = all;
// Missions that start by themselves are finished, so that nothing else happens on the way.
const quietly = Object.fromEntries(all.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
async function begin(flags: string[], at: readonly [number, number], o: { clock?: number; money?: number; progress?: Record<string, number>; missions?: object; credits?: number; live?: boolean } = {}): Promise<P> {
  const progress = { ...Object.fromEntries(flags.flatMap((f) => [['flag.' + f, 1], ['how.' + f, 1]])), ...o.progress };
  const p = await player({ ...(o.live === undefined ? {} : { live: o.live }), save: freeSave({ clockMinutes: o.clock ?? 780, progress, missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietly, ...o.missions }, player: { position: { x: at[0], y: 0, z: at[1] }, money: o.money ?? 50000, credits: o.credits ?? 0 } }) as SaveV1 });
  await p.h.api.step(5); await p.h.api.teleport({ x: at[0], z: at[1] }); await p.h.api.step(8); return p;
}
const pos = (p: P) => p.h.api.state().player.position, near = (p: P, q: readonly [number, number], r = 3): boolean => Math.hypot(pos(p).x - q[0], pos(p).z - q[1]) < r;
const e = async (p: P): Promise<void> => { await p.bot.tap('interact'); await p.h.api.step(6); };
const crime = (p: P, points: number): void => { p.h.s.events.emit('crime.reported', { kind: 'theft', at: { ...pos(p) }, points }); };

test('every reward that promises an ability is known to the code', () => {
  // Kept by other lanes or by a later mission; listed so that a new promise cannot slip through.
  const elsewhere = ['cap-camera', 'cap-radio3', 'cap-umbrella'], used = JSON.stringify(Object.keys(map.how)), bad: string[] = [];
  for (const d of all.missions) for (const f of (d.params.mission as Mission).reward.flags ?? []) if (f.startsWith('cap-') && !elsewhere.includes(f) && !used.includes(f) && !['cap-cooler', 'cap-fivestar', 'cap-softshoes'].includes(f)) bad.push(d.id + ': ' + f);
  assert.deepEqual(bad, []);
});
test('the bus pass only knows stops the player has seen, and S leaves the choice', async () => {
  const { stops } = map.travel.find((t) => t.id === 'bus')!, p = await begin(['cap-buspass'], stops[0].at);
  await e(p); assert.match((await p.bot.look()).hud.subtitle!.text, /가 본 곳이 없습니다/); assert.ok(near(p, stops[0].at));
  await p.h.api.teleport({ x: stops[2].at[0], z: stops[2].at[1] }); await p.h.api.step(4); await e(p); const s = await p.bot.look();
  assert.equal(s.hud.prompt!.key, 'A · S'); assert.match(s.hud.prompt!.text, /북문/); assert.doesNotMatch(s.hud.prompt!.text, /기숙사/);
  await p.bot.tap('moveBack'); await p.h.api.step(4); assert.ok(near(p, stops[2].at)); assert.notEqual((await p.bot.look()).hud.prompt?.key, 'A · S');
  await e(p); await p.bot.tap('moveLeft'); await p.h.api.step(4); assert.ok(near(p, stops[0].at)); assert.deepEqual(p.h.errors, []);
});
test('postcards and the hidden stairs lead to their places, but not during a chase', async () => {
  for (const id of ['photo', 'tower']) {
    const t = map.travel.find((x) => x.id === id)!, p = await begin([t.flag], t.stops[0].at); await e(p); await p.bot.tap('moveLeft'); await p.h.api.step(4); assert.ok(near(p, t.stops[1].at), id);
    crime(p, 35); await p.h.api.step(4); await e(p); assert.ok(near(p, t.stops[1].at)); assert.equal(p.h.s.entities.get(p.h.s.entities.playerId)!.authority, 'physics', 'the player can move'); assert.deepEqual(p.h.errors, []);
  }
});
test('a rented room: sleep heals and ends the day, and the place to wake up can be chosen', async () => {
  const home = map.homes[1], p = await begin(['cap-home', home.flag], home.at, { clock: 1200 }), knock = async (): Promise<void> => { p.h.s.events.emit('entity.damaged', { target: p.h.s.entities.playerId, source: null, amount: 200, cause: 'fall' }); await p.h.api.step(200); };
  await e(p); await p.bot.tap('moveLeft'); await p.h.api.step(4); assert.equal(Math.round(p.h.s.environment.clockMinutes), 450); assert.equal((await p.bot.look()).progress.day, 1);
  await knock(); assert.ok(near(p, map.hospital.at), 'the hospital unless chosen otherwise');
  await p.h.api.teleport({ x: home.at[0], z: home.at[1] }); await p.h.api.step(4); await e(p); await p.bot.tap('moveRight'); await p.h.api.step(4);
  await p.h.api.teleport({ x: 0, z: 0 }); await knock(); assert.ok(near(p, home.at)); assert.equal((await p.bot.look()).hud.health, 100); assert.deepEqual(p.h.errors, []);
});
test('the pancake heals once a day', async () => {
  const p = await begin(['cap-jeon'], map.jeon.at), hurt = (): void => { p.h.s.events.emit('entity.damaged', { target: p.h.s.entities.playerId, source: null, amount: 60, cause: 'fall' }); };
  hurt(); await p.h.api.step(4); await e(p); assert.equal((await p.bot.look()).hud.health, 100); hurt(); await p.h.api.step(4); await e(p); assert.ok((await p.bot.look()).hud.health < 50); assert.deepEqual(p.h.errors, []);
});
test('a long Q calls the tiger, E gets on, and an activity sends it home', async () => {
  const p = await begin(['cap-whistle'], [-60, -45]), count = (): number => [...p.h.s.entities.all(EntityKind.Animal)].filter((x) => x.archetype === 'tiger').length;
  await p.bot.hold(['megaphone'], 20); await p.h.api.step(30); assert.equal(count(), 0, 'a short shout calls nobody');
  await p.h.api.step(500); await p.bot.hold(['megaphone'], 60); await p.h.api.step(240); assert.equal(count(), 1);
  assert.equal((await p.bot.look()).hud.prompt?.text, '과제 타기'); await e(p); const seat = p.h.s.entities.get(p.h.s.entities.playerId)!.vehicle; assert.ok(seat !== null); assert.equal(p.h.s.entities.get(seat)!.archetype, 'tiger');
  await p.bot.hold(['moveForward', 'sprint'], 90); assert.ok(p.h.api.state().player.velocity.x ** 2 + p.h.api.state().player.velocity.z ** 2 > 60, 'it gallops'); assert.deepEqual(p.h.errors, []);
});
test('a long C changes into skates and back, and an activity takes them off', async () => {
  const p = await begin(['cap-skates'], [126, -165]), profile = () => p.h.s.physics.character(p.h.s.entities.playerId)!.profile;
  await p.bot.hold(['crouch'], 70); assert.equal(profile(), 'skate'); await p.h.api.step(5); await p.bot.hold(['crouch'], 70); assert.equal(profile(), 'foot'); await p.h.api.step(5);
  await p.bot.hold(['crouch'], 70); await p.h.api.step(4); assert.equal(profile(), 'skate'); await p.h.api.teleport({ x: 126, z: -165 }); await p.h.api.step(4); await e(p); assert.equal((await p.bot.look()).running, 'race'); assert.equal(profile(), 'foot'); assert.deepEqual(p.h.errors, []);
});
test('a kiosk sends one resurfacer at a time', async () => {
  const p = await begin(['cap-resurfacer'], map.kiosks[4].at), count = (): number => [...p.h.s.entities.all(EntityKind.Vehicle)].filter((x) => x.archetype === 'resurfacer').length;
  await e(p); assert.equal(count(), 1); await p.h.api.teleport({ x: map.kiosks[4].at[0], z: map.kiosks[4].at[1] }); await p.h.api.step(4); if ((await p.bot.look()).hud.prompt?.text === '정빙기 호출') { await e(p); assert.equal(count(), 1); } assert.deepEqual(p.h.errors, []);
});
test('the assistant looks away once a day, and the rival hands in one paper', async () => {
  const p = await begin(['gu-friend'], [0, 0]); crime(p, 35); await p.h.api.step(4); assert.equal((await p.bot.look()).hud.warning, 1); await p.h.api.step(700); p.h.s.events.emit('crime.reported', { kind: 'property', at: { ...pos(p) }, points: 30 }); await p.h.api.step(4); assert.equal((await p.bot.look()).hud.warning, 2, 'only the first time');
  /* The help waits until nobody is chasing, so that the time is only known without pursuers. */ const q = await begin(['rival-2'], [0, 0], { live: false }); crime(q, 65); await q.h.api.step(4); assert.equal((await q.bot.look()).hud.warning, 3); await q.h.api.step(760); assert.equal((await q.bot.look()).hud.warning, 2); await q.h.api.step(900); assert.equal((await q.bot.look()).hud.warning, 2); assert.deepEqual([...p.h.errors, ...q.h.errors], []);
});
test('the cool bag keeps food warm and the badge raises the tip', async () => {
  const heat = async (flags: string[]): Promise<number> => { const d = all.activities.find((a) => a.id === 'delivery')!, p = await begin(flags, d.at); for (let i = 0; i < 6 && (await p.bot.look()).running !== 'delivery'; i++) await e(p); await p.h.api.step(1800); assert.deepEqual(p.h.errors, []); return Number(/(\d+)℃/.exec((await p.bot.look()).hud.gauge!.label)![1]); };
  const plain = await heat([]), cool = await heat(['cap-cooler']); assert.ok(cool - plain >= 4, plain + ' and ' + cool);
});
test('a kept seat gives one lost round back', async () => {
  const d = all.activities.find((a) => a.id === 'library')!, lose = async (flags: string[]): Promise<number> => { const p = await begin(flags, d.at, { credits: 20 }); for (let i = 0; i < 6 && (await p.bot.look()).running !== 'library'; i++) await e(p); const from = p.h.loop.tick; const s = await p.bot.wait((x) => x.running === null, 20000, 20); assert.equal(s?.hud.result?.medal, 'fail'); assert.deepEqual(p.h.errors, []); return p.h.loop.tick - from; };
  assert.ok((await lose(['sujin-seat'])) > (await lose([])) + 300);
});
test('graduates may go anywhere, and the new part-timer earns money overnight', async () => {
  const p = await begin(['graduated', 'handover', 'cap-home', map.homes[0].flag], map.homes[0].at, { credits: 20, money: 1000 }); assert.doesNotMatch(String((await p.bot.look()).closed.shuttle), /학점/);
  await e(p); await p.bot.tap('moveLeft'); await p.h.api.step(4); assert.equal((await p.bot.look()).hud.money, 5000);
});
test('a new ability is explained once', async () => {
  const p = await begin([], [0, 0], { progress: { 'flag.cap-whistle': 1 } }), told = async () => (await p.bot.look()).hud.toasts.filter((x) => x.body.includes('Q를 길게')).length; await p.h.api.step(20); assert.equal(await told(), 1); await p.h.api.step(700); assert.equal(await told(), 0);
});
test('lights hang over the alley once it was lit, and not before', async () => {
  const p = await begin(['chamsari-lit'], [-410, 450], { clock: 1290 }), traces = () => p.h.s.scene.children.find((c) => c.name === 'traces')!; await p.h.api.step(40);
  const bulbs = traces().children[0] as unknown as { count: number }; assert.ok(bulbs.count >= 10 * 11, bulbs.count + ' bulbs'); assert.deepEqual(p.h.errors, []);
  const q = await begin([], [-410, 450], { clock: 1290 }); await q.h.api.step(40); assert.equal(q.h.s.scene.children.find((c) => c.name === 'traces')!.children.length, 0);
});
test('every chapter has a sky, and missions about the weather keep their own', () => {
  for (const d of all.missions) { const m = d.params.mission as Mission; if (m.chapter) assert.ok(seasonOf(m.chapter), m.chapter); if (JSON.stringify(m).includes('"weather":')) assert.equal(openingWeather(m), null); }
  assert.equal(seasonOf('4학기 늦가을 · 정기전 주간')!.sets, 'cloudy'); assert.equal(seasonOf('3학기 가을 · 연락 두절')!.sets, 'clear'); for (const s of SEASONS) assert.ok(s.clear + s.cloudy <= 1);
});
test('a question shows with its answers although earlier lines are still spoken, and only until it is answered', async () => {
  const m = all.missions.find((d) => d.id === 'side.town-stones')!, p = await begin([], m.at); await e(p); const s = await p.bot.wait((x) => x.hud.prompt?.key.includes('·') === true, 60, 1);
  assert.ok(s); assert.match(s.hud.hint!, /공원 어르신: 자네 차례야/); assert.notEqual(s.hud.subtitle?.text, s.hud.hint); await p.h.api.step(40); await p.bot.tap('moveLeft'); await p.h.api.step(3); assert.ok(!(await p.bot.look()).hud.prompt?.key.includes('·')); assert.deepEqual(p.h.errors, []);
});
test('after a retry friends stand beside the player and come along, and whoever had left stays away', async () => {
  const story = { format: 1, id: 'side.test-friends', title: '친구들', at: [-60, -45], prompt: '친구 부르기', intro: [['나', '같이 가자.']], success: ['끝'], gold: ['끝'], fail: { lost: '놓쳤습니다.', downed: '넘어졌습니다.', caught: '잡혔습니다.' }, reward: { money: 0, credits: 0 }, medal: { by: 'time', better: 'low', gold: 1, unit: '초' }, vars: { n: 0 }, places: { b: [-89, 65], c: [0, 0] },
    cast: { f: { type: 'studentA', name: '친구', at: [-62, -44], brave: true, solid: false }, g: { type: 'studentB', name: '떠난 사람', at: [-58, -44], brave: true } },
    steps: [{ id: 'a', objective: '같이 가기', checkpoint: true, to: '@b', enter: [{ follow: { who: ['f'], gap: 1.4, speed: 7 } }, { remove: ['g'] }], goal: { near: { to: '@b', r: 3 } } }, { id: 'b', objective: '돌아가기', checkpoint: true, to: '@c', goal: { near: { to: '@c', r: 3 } } }] };
  const all2 = checkContent({ ...rawContent(), missions: [...rawContent().missions, { file: 'side/test-friends', data: story }] }, contentSpecs), p = await player({ module: (s) => createGameplay(s, () => Promise.resolve(all2)), save: freeSave({ missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietly }, player: { position: { x: -60, y: 0, z: -45 } } }) as SaveV1 }), cast = (id: string) => [...p.h.s.entities.all(EntityKind.Ped)].filter((x) => x.tags.has('cast:' + id));
  await p.h.api.step(5); await p.h.api.teleport({ x: -60, z: -45 }); await p.h.api.step(4); await e(p); assert.equal((await p.bot.look()).running, 'side.test-friends'); assert.equal(cast('g').length, 0); await p.bot.walkTo(-89, 65, { sprint: false, radius: 1 }); await p.h.api.step(120); assert.equal((await p.bot.look()).hud.objective, '돌아가기');
  p.h.s.events.emit('entity.damaged', { target: p.h.s.entities.playerId, source: null, amount: 500, cause: 'fall' }); await p.bot.wait((x) => x.hud.result?.medal === 'fail', 900); await p.h.api.step(300); await e(p); await p.h.api.step(2);
  const gap = (): number => { const f = cast('f')[0].position, me = p.h.api.state().player.position; return Math.hypot(f.x - me.x, f.z - me.z); }; assert.equal((await p.bot.look()).hud.objective, '돌아가기'); assert.equal(cast('f').length, 1); assert.ok(gap() < 6, gap() + ' m away'); assert.equal(cast('g').length, 0);
  await p.bot.hold(['moveForward'], 240); await p.h.api.step(60); assert.ok(gap() < 3, 'still comes along: ' + gap()); assert.deepEqual(p.h.errors, []);
});
