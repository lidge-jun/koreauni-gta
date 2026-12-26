/**
 * W30 audit of the activities, campus sports and the running club: the real map, the real collision of the plaza, real physics and keys.
 * Every activity is started, played, ended in every way and started again; each defect that the audit found has a test of its own.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityState } from '../../src/contracts/entity.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { campusRunningClubOf, createCampusRunningClub } from '../../src/gameplay/campus_running_club/module.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { campusSportsOf, createCampusSports } from '../../src/gameplay/campus_sports/module.ts';
import { Game } from '../../src/gameplay/game.ts';
import { content, freeSave, gameplay, player } from './support.ts';

const defs = content().activities;
const defOf = (id: string) => [...defs, ...content().missions].find((d) => d.id === id)!;
let noted: Game | null = null;
const script = Game.prototype.script;
Game.prototype.script = function (this: Game, c): void { noted = this; script.call(this, c); };

interface Open { clock?: number; rain?: boolean; before?: (s: Services) => void; modules?: (s: Services) => GameModule[]; seed?: number }
/** The gameplay module with others after it, in the order of src/app/modules.ts. */
const together = (s: Services, list: GameModule[]): GameModule => ({
  name: 'gameplay', async init() { for (const m of list) await m.init(); }, dispose() { for (const m of list) m.dispose(); }, reset(seed) { for (const m of list) m.reset?.(seed); },
  tick: Object.fromEntries((['input', 'script', 'control', 'resolve'] as const).map((k) => [k, (c: never) => { for (const m of list) (m.tick?.[k] as ((c: never) => void) | undefined)?.(c); }])),
  frame: { stream: (c) => { for (const m of list) m.frame?.stream?.(c); } },
});
async function open(at: readonly [number, number], o: Open = {}) {
  const save = freeSave({ clockMinutes: o.clock ?? 1020, player: { position: { x: at[0], y: 0, z: at[1] }, credits: 130 } }) as SaveV1;
  noted = null;
  const p = await player({ save, ...(o.before ? { before: o.before } : {}), ...(o.seed !== undefined ? { seed: o.seed } : {}), ...(o.modules ? { module: (s: Services) => together(s, [gameplay(s), ...o.modules!(s)]) } : {}) }), { s } = p.h;
  if (o.rain) s.environment.setWeather('rain', 0);
  await p.h.api.step(5); await p.h.api.teleport({ x: at[0], z: at[1] }); await p.h.api.step(10);
  const game = noted! as Game;
  return { ...p, s, game, me: () => s.entities.get(s.entities.playerId)!, ducks: () => [...s.entities.all(EntityKind.Pickup)].filter((e) => e.tags.has('duck')) };
}
type P = Awaited<ReturnType<typeof open>>;
const POOL = defOf('pool'), START = POOL.at as readonly [number, number];
const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const facing = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.atan2(-(b.x - a.x), -(b.z - a.z));
/** E until the activity runs. */
async function press(p: P, id: string): Promise<void> {
  for (let i = 0; i < 6 && p.game.missions.running !== id; i++) { await p.bot.tap('interact'); await p.h.api.step(6); }
  assert.equal(p.game.missions.running, id, JSON.stringify([(await p.bot.look()).closed[id], p.s.hud.prompt, p.h.errors.slice(0, 2)]));
}
/** Swims to the nearest duck and warms up at the whistle, with the keys of a person. */
async function rescue(p: P, watch: () => void = () => {}): Promise<void> {
  for (let i = 0; i < 900 && p.game.missions.running === 'pool'; i++) {
    watch();
    if (p.s.hud.hint?.startsWith('준비운동')) { await p.bot.hold(['crouch'], 6); continue; }
    const me = p.me().position, to = [...p.ducks()].sort((a, b) => gap(a.position, me) - gap(b.position, me))[0]; if (!to) { await p.h.api.step(1); continue; }
    p.h.api.look(facing(me, to.position), -0.1); await p.bot.hold(['moveForward', 'sprint'], 6);
  }
}
/** What an activity may leave behind once it is over. */
function leaks(p: P, id: string): string[] {
  const { body, cast } = p.game, { hud, environment, entities } = p.s, out: string[] = [], no = (bad: boolean, what: string): void => { if (bad) out.push(what); };
  no(p.game.missions.running !== null, 'running'); no(environment.timeScale !== 1, 'timeScale'); no(body.frozen, 'frozen'); no(body.wind.x !== 0 || body.wind.z !== 0, 'wind'); no(body.limit !== Infinity, 'limit');
  no(!body.driving && body.character()?.profile !== 'foot', 'profile'); no(cast.count('run:' + id) > 0, 'cast'); no([...entities.all(EntityKind.Pickup)].some((e) => e.tags.has('mission')), 'pickups');
  no(hud.timer !== null, 'timer'); no(hud.objective !== null, 'objective'); no(hud.route !== null, 'route');
  return out;
}
const badNumbers = (v: unknown, at = ''): string[] => (typeof v === 'number' ? (Number.isFinite(v) ? [] : [at + '=' + v]) : v !== null && typeof v === 'object' ? Object.entries(v).flatMap(([k, q]) => badNumbers(q, at + '.' + k)) : []);

// ---- the pool on the plaza

test('pool: heavy rain opens it on the real plaza, E starts it, and all ducks can be saved', async (t) => {
  const p = await open(START, { rain: true }), look = await p.bot.look();
  assert.deepEqual(p.s.places.all().flatMap((q) => q.floors).filter((f) => f.surface === 'water'), [], 'the real map has no floor of water');
  assert.equal(look.closed.pool, null); assert.equal(look.hud.prompt?.text, POOL.offer); assert.ok(look.hud.markers.some((m) => m.id === 'pool'));
  const credits = p.game.g.credits; await press(p, 'pool');
  assert.equal(p.ducks().length, 14);
  let far = 0, off = 0, away = 0;
  const watch = (): void => {
    away = Math.max(away, gap(p.me().position, { x: START[0], z: START[1] }));
    for (const d of p.ducks()) { const g = p.s.world.ground(d.position.x, d.position.z)!; far = Math.max(far, gap(d.position, { x: START[0], z: START[1] })); off = Math.max(off, Math.abs(d.position.y - 0.9 - g.y)); assert.notEqual(g.surface, 'indoor'); assert.equal(p.s.world.buildingAt(d.position.x, d.position.z), null); }
  };
  await rescue(p, watch);
  const { result } = p.s.hud; t.diagnostic(JSON.stringify([result, far, off, away]));
  assert.equal(result?.medal, 'clear', 'a plain run clears it and is not gold: ' + JSON.stringify([result, p.s.hud.objective]));
  assert.ok(far <= 15.01, 'ducks stay in the flooded part: ' + far); assert.ok(off < 0.02, 'ducks float on the slope of the plaza: ' + off); assert.ok(away < 25, 'nobody is carried off: ' + away);
  assert.equal(p.h.events.filter((e) => e.k === 'money.changed' && (e.e as { reason: string }).reason === 'pool').length, 1); assert.ok(p.game.g.credits > credits);
  const paid = p.game.g.money; await p.h.api.step(4); assert.deepEqual(leaks(p, 'pool'), []); await p.h.api.step(600); assert.equal(p.game.g.money, paid, 'paid once');
  // The way out is the way back in.
  await p.h.api.teleport({ x: START[0], z: START[1] }); await p.h.api.step(10); await press(p, 'pool'); assert.equal(p.ducks().length, 14);
  assert.deepEqual(p.h.errors, []);
});
test('pool: stays shut without enough water and says why', async () => {
  const p = await open(START), why = async (): Promise<string | null> => (await p.bot.look()).closed.pool!;
  assert.equal(await why(), '폭우가 오는 날에만 열립니다');
  p.s.environment.setWeather('rain', 1); await p.h.api.step(120); assert.ok(p.s.environment.wetness < 0.85); assert.equal(await why(), '비가 더 와야 물이 찹니다');
  await p.h.api.step(1600); assert.equal(await why(), null); assert.deepEqual(p.h.errors, []);
});
test('pool: time out, giving up and a knock-out leave nothing behind, and it starts again', async () => {
  const p = await open(START, { rain: true }); await press(p, 'pool');
  await p.bot.wait(() => p.game.missions.running === null, 5000, 30); assert.equal(p.s.hud.result?.medal, 'fail'); await p.h.api.step(4); assert.deepEqual(leaks(p, 'pool'), []); assert.equal(p.ducks().length, 0);
  // E tries again at once, even when the rain has just stopped.
  p.s.environment.setWeather('clear', 0); await press(p, 'pool'); assert.equal(p.ducks().length, 14);
  // Past the opening of the drain, so that the current pulls.
  await p.h.api.step(33 * 60); assert.ok(p.game.body.wind.x !== 0 || p.game.body.wind.z !== 0); p.game.missions.abort('quit'); await p.h.api.step(4); assert.deepEqual(leaks(p, 'pool'), []);
  p.s.environment.setWeather('rain', 0); await press(p, 'pool'); p.game.hurt(500, 'fall', null); await p.h.api.step(6); assert.ok(p.me().downedS > 0); assert.deepEqual(leaks(p, 'pool'), []);
  await p.h.api.step(900); assert.equal(p.me().downedS, 0); await p.h.api.teleport({ x: START[0], z: START[1] }); await p.h.api.step(10); await press(p, 'pool'); assert.deepEqual(p.h.errors, []);
});
test('pool: water elsewhere on the map does not carry it away', async () => {
  const [x, z] = [-267.7, -128.2], p = await open(START, { rain: true, before: (s) => { const y = s.world.ground(x, z)!.y; s.places.register({ id: 'far-fountain', label: 'far', buildingIds: [], center: { x, y, z }, preloadRadius: 1, activeRadius: 1, anchors: [], floors: [{ id: 'f', y: y + 0.1, surface: 'water', ceilingY: 2000, ring: [[x - 6, z - 6], [x + 6, z - 6], [x + 6, z + 6], [x - 6, z + 6]] }], load: () => Promise.resolve(), unload() {} }); } });
  await press(p, 'pool'); assert.ok(gap(p.me().position, { x: START[0], z: START[1] }) < 20, JSON.stringify(p.me().position));
});
test('pool: ducks keep out of what stands on the plaza', async () => {
  const half = 2.5, x = START[0] + 8, z = START[1], p = await open(START, { rain: true, before: (s) => { s.physics.addStatic('stall', { shape: 'box', half: { x: half, y: 2, z: half } }, { x, y: s.world.ground(START[0], START[1])?.y ?? 3.8, z }, 0, 'stone'); } });
  await press(p, 'pool'); let deep = 0;
  for (let i = 0; i < 240; i++) { await p.h.api.step(5); if (p.game.missions.running === null) break; for (const d of p.ducks()) deep = Math.max(deep, Math.min(half - Math.abs(d.position.x - x), half - Math.abs(d.position.z - z))); }
  assert.ok(deep < 1.2, 'a duck was ' + deep.toFixed(2) + ' m inside, out of reach');
});

// ---- every activity, every end

for (const d of defs) test('life cycle: ' + d.id, async () => {
  const p = await open(d.at as readonly [number, number], { clock: 1290 }), { game } = p, rules = game.missions as unknown as { active: { run: { t: number; extraS: number } } | null };
  for (const end of ['quit', 'time', 'downed', 'caught', 'reset'] as const) {
    game.missions.dismiss(); game.warning.clear(); game.body.place(d.at[0], d.at[1], d.yaw); if (d.weather) p.s.environment.setWeather(d.weather, 0); await p.h.api.step(3);
    const { money, credits } = game.g; game.missions.begin(d);
    for (let i = 0; i < 150; i++) { for (const k of i % 40 < 20 ? ['moveForward'] : [i % 2 ? 'moveLeft' : 'moveRight']) p.s.input.inject(k as never, 1, 1); await p.h.api.step(1); assert.deepEqual(badNumbers(game.missions.stage), [], end); assert.equal(game.missions.running, d.id, end + ' ' + JSON.stringify(game.missions.result)); }
    if (end === 'time' && d.limitS > 0) { for (let i = 0; i < 2 && rules.active; i++) { rules.active.run.t = d.limitS + rules.active.run.extraS; await p.h.api.step(1); } }
    else if (end === 'downed') game.hurt(500, 'fall', null); else if (end === 'caught') { game.warning.add('traffic', 30, game.timeS); p.s.events.emit('player.caught', { by: null } as never); }
    else if (end === 'reset') { game.reset(9); await p.h.api.start({ seed: 9, save: freeSave({ clockMinutes: 1290, player: { position: { x: d.at[0], y: 0, z: d.at[1] }, credits: 130 } }) as SaveV1 }); } else game.missions.abort('quit');
    await p.h.api.step(5); assert.deepEqual(leaks(p, d.id), [], end); if (end !== 'reset') { assert.ok(game.g.money <= money && game.g.credits === credits, end + ' pays nothing'); assert.equal(p.s.hud.result?.medal, 'fail', end); }
    if (end === 'downed') await p.h.api.step(900);
    if (end === 'quit' || end === 'time') { game.missions.requestRetry(); await p.h.api.step(3); assert.equal(game.missions.running, d.id, 'again after ' + end); game.missions.abort('quit'); await p.h.api.step(4); assert.deepEqual(leaks(p, d.id), [], 'again'); }
  }
  assert.deepEqual(p.h.errors, []);
});
test('what an activity does to the body and the clock ends with it, also inside a mission', async () => {
  // A mission runs an activity as one of its steps and only calls dispose() before the next step.
  for (const id of ['clock', 'cheer', 'pool', 'eagle', 'hockey', 'chair']) {
    const d = defOf(id), p = await open(d.at as readonly [number, number], { clock: 1290, rain: true }), { game } = p, { body } = game;
    game.missions.begin(d); await p.h.api.step(30); body.wind = { x: 3, z: 3 }; const { activity } = (game.missions as unknown as { active: { activity: { dispose?(): void } } }).active; activity.dispose?.();
    const wind = id === 'pool' || id === 'eagle' ? { x: 0, z: 0 } : { x: 3, z: 3 };
    assert.deepEqual({ frozen: body.frozen, limit: body.limit, wind: { ...body.wind }, scale: p.s.environment.timeScale, profile: body.character()!.profile }, { frozen: false, limit: Infinity, wind, scale: 1, profile: 'foot' }, id);
  }
});

// ---- single defects

test('eagle in the story: the gust of the last phase does not blow on after the fight', async () => {
  const d = defOf('story.s7-eagle'), p = await open([-805, -351], { clock: 1000 }), { game } = p, home = { x: -800, z: -352 };
  game.missions.begin(d); await p.h.api.step(5);
  for (let i = 0; i < 4000 && game.missions.running === d.id && !game.missions.stage?.choice; i++) {
    const me = p.me().position, all = p.s.hud.markers, sh = all.find((m) => m.id === 'shadow'), pin = all.filter((m) => m.id.startsWith('pin')).sort((a, b) => gap(a.position, me) - gap(b.position, me))[0];
    // Both pins in one go, as somebody on a tiger does: only then the last pin and the last gust fall together.
    if (pin) { if (gap(pin.position, me) > 1.8) await p.h.api.teleport(pin.position); await p.bot.hold(['shove'], 6); }
    else if (sh) { const aimed = sh.label === '그림자'; p.h.api.look(aimed ? facing(me, home) + 1.3 : facing(sh.position, me), -0.1); await p.bot.hold(['moveForward', ...(aimed ? [] : ['sprint'])], 6); } else await p.h.api.step(6);
  }
  assert.equal(game.missions.running, d.id, JSON.stringify(p.s.hud.result)); assert.ok(game.missions.stage?.choice, 'the fight is won and the eagle talks');
  assert.deepEqual({ ...game.body.wind }, { x: 0, z: 0 });
});
test('tiger: E at the moment the activity ends does not climb on a tiger that has gone', async () => {
  const at = content().map.tigers[0]!.at, p = await open(at), { game } = p; game.missions.begin({ ...defOf('tiger'), at }); await p.h.api.step(2);
  const cat = (): Readonly<EntityState> => [...p.s.entities.all(EntityKind.Animal)].find((e) => [...e.tags].some((q) => q.startsWith('tiger:')))!;
  for (let i = 0; i < 900 && !cat().tags.has('bowing'); i++) { const me = p.me().position, c = cat().position, d = gap(me, c); p.h.api.look(facing(me, c), -0.1); if (d > 4.6) await p.bot.hold(['moveForward', 'crouch'], 4); else await p.h.api.step(4); }
  assert.ok(cat().tags.has('bowing'), JSON.stringify(p.s.hud.hint));
  for (let i = 0; i < 60 && p.s.hud.prompt?.text !== '호랑이에 올라타기'; i++) { p.h.api.look(facing(p.me().position, cat().position), -0.1); await p.bot.hold(['moveForward'], 1); }
  assert.equal(p.s.hud.prompt?.text, '호랑이에 올라타기');
  // The key is answered one tick later. In between the academic office catches the player.
  game.warning.add('traffic', 30, game.timeS); p.s.input.inject('interact', 1, 1); p.s.events.emit('player.caught', { by: null } as never); await p.h.api.step(1); assert.equal(game.missions.running, null);
  await p.h.api.step(10); assert.deepEqual(p.h.errors, []); assert.equal(p.me().vehicle, null); assert.equal(p.s.hud.hint, null);
});
test('shuttle: a stop only counts with the bus', async () => {
  const d = defOf('shuttle'), p = await open(d.at as readonly [number, number]), { game } = p, stops = d.params.stops as readonly (readonly [number, number])[]; game.missions.begin(d); await p.h.api.step(30);
  const bus = p.me().vehicle!, first = p.s.hud.objective; assert.ok(bus !== null);
  await p.bot.tap('interact'); await p.h.api.step(20); assert.equal(p.me().vehicle, null);
  await p.h.api.teleport({ x: stops[0]![0], z: stops[0]![1] }); await p.h.api.step(120); assert.ok(gap(p.me().position, { x: stops[0]![0], z: stops[0]![1] }) < 4);
  assert.equal(game.missions.running, 'shuttle'); assert.equal(p.s.hud.objective, first, 'the passengers are still in the bus');
  // The bus itself still does.
  const g = p.s.world.ground(stops[0]![0], stops[0]![1])!; p.s.physics.vehicle(bus)!.teleport({ x: stops[0]![0], y: g.y + 0.3, z: stops[0]![1] }, d.yaw); game.body.sit(bus); await p.h.api.step(150); assert.notEqual(p.s.hud.objective, first); assert.deepEqual(p.h.errors, []);
});

// ---- challenges that hold the player still

const sports = (s: Services): GameModule[] => [createCampusSports(s, { headless: true, audioContext: null })], club = (s: Services): GameModule[] => [createCampusRunningClub(s, { headless: true, audioContext: null })];
/** Walks off for a second. Returns the metres that were covered. */
async function walk(p: P): Promise<number> { const from = { ...p.me().position }; await p.bot.hold(['moveForward'], 60); return gap(from, p.me().position); }
test('free throws: a mission that starts by itself keeps the player standing for its question', async () => {
  const { at } = SPORT_SPOTS.find((q) => q.kind === 'hoops')!, photo = defOf('side.way-photo2'), p = await open(at, { modules: sports }), api = campusSportsOf(p.s)!;
  assert.ok(gap({ x: at[0], z: at[1] }, { x: photo.at[0], z: photo.at[1] }) < 30, 'the question reaches the hoop');
  // From here on the couple beside the court speaks to whoever comes by.
  Object.assign(p.game.missions.state('story.s7-ridge'), { state: 'done', best: 1 });
  assert.equal(api.start('hoops'), true, String(api.blocked())); assert.equal(p.game.body.frozen, true);
  for (let i = 0; i < 1200 && p.game.missions.running === null; i++) await p.h.api.step(1);
  assert.equal(p.game.missions.running, 'side.way-photo2'); await p.h.api.step(2); assert.equal(api.active, null); assert.equal(api.lastCancel, 'mission');
  assert.equal(p.game.body.frozen, true); assert.ok(await walk(p) < 0.05); assert.deepEqual(p.h.errors, []);
});
test('running club: a mission during the countdown keeps the player standing for its question', async () => {
  const course = COURSES[0]!, p = await open(course.start, { modules: club }), api = campusRunningClubOf(p.s)!;
  assert.equal(api.start(course.id), true, String(api.blocked())); await p.h.api.step(20); assert.ok(api.run!.countdownS > 0);
  p.game.missions.begin(defOf('clock')); await p.h.api.step(3); assert.equal(api.run, null); assert.equal(api.lastCancel, 'mission');
  assert.equal(p.game.body.frozen, true); assert.ok(await walk(p) < 0.05); assert.equal(p.game.missions.running, 'clock'); assert.deepEqual(p.h.errors, []);
});
test('free throws and the countdown still let go when they end by themselves', async () => {
  const hoop = SPORT_SPOTS.find((q) => q.kind === 'hoops')!.at, a = await open(hoop, { modules: sports }), hoops = campusSportsOf(a.s)!;
  for (const end of ['quit', 'finish', 'downed'] as const) {
    a.game.body.place(hoop[0], hoop[1], 0); await a.h.api.step(5); assert.equal(hoops.start('hoops'), true, end + ' ' + hoops.blocked()); assert.equal(a.game.body.frozen, true);
    if (end === 'quit') hoops.cancel(); else if (end === 'downed') a.game.hurt(500, 'fall', null); else for (let i = 0; i < 1500 && hoops.active; i++) { if (i % 60 === 30) a.s.input.inject('jump', 1, 1); await a.h.api.step(1); }
    await a.h.api.step(4); assert.equal(hoops.active, null, end); assert.equal(a.game.body.frozen, false, end); if (end !== 'downed') assert.ok(await walk(a) > 1, end);
  }
  const course = COURSES[0]!, b = await open(course.start, { modules: club }), run = campusRunningClubOf(b.s)!; assert.equal(run.start(course.id), true); run.cancel(); await b.h.api.step(2); assert.equal(b.game.body.frozen, false); assert.ok(await walk(b) > 1);
});
