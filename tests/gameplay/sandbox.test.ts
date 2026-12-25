/** Small things to do anywhere: shops, capsules, stunts, speed cameras, street cats, flying cones and shouts. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { draw, PRIZES } from '../../src/gameplay/sandbox/eats.ts';
import { DAY_LIMIT, trickPay } from '../../src/gameplay/sandbox/stunts.ts';
import { recordPay } from '../../src/gameplay/sandbox/traps.ts';
import { world } from '../world/load.ts';
import { content, freeSave, player } from './support.ts';

type P = Awaited<ReturnType<typeof player>>;
type At = readonly [number, number];
const all = content(), { map } = all, quietly = Object.fromEntries(all.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
async function begin(at: At, o: { money?: number; progress?: Record<string, number>; live?: boolean } = {}): Promise<P> {
  const p = await player({ ...(o.live === undefined ? {} : { live: o.live }), save: freeSave({ clockMinutes: 780, progress: o.progress ?? {}, missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietly }, player: { position: { x: at[0], y: 0, z: at[1] }, money: o.money ?? 50000 } }) as SaveV1 });
  await p.h.api.step(5); await p.h.api.teleport({ x: at[0], z: at[1] }); await p.h.api.step(8); return p;
}
const pos = (p: P) => p.h.api.state().player.position, me = (p: P) => p.h.s.entities.get(p.h.s.entities.playerId)!, money = async (p: P): Promise<number> => (await p.bot.look()).hud.money, toasts = async (p: P): Promise<string[]> => (await p.bot.look()).hud.toasts.map((t) => t.title + ' | ' + t.body);
const e = async (p: P): Promise<void> => { await p.bot.tap('interact'); await p.h.api.step(4); };
const speed = (p: P): number => Math.hypot(p.h.api.state().player.velocity.x, p.h.api.state().player.velocity.z);
const hurt = (p: P, amount: number): void => { p.h.s.events.emit('entity.damaged', { target: p.h.s.entities.playerId, source: null, amount, cause: 'fall' }); };
const eat = (kind: string) => map.eats.find((x) => x.kind === kind)!;
/** Puts a vehicle under the player with a speed along its nose. */
async function launch(p: P, type: 'sedan' | 'scooter', yaw: number, v: number): Promise<EntityId> {
  const q = pos(p), id = p.h.s.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: type, position: { x: q.x, y: q.y + 0.3, z: q.z }, yaw, velocity: { x: -Math.sin(yaw) * v, y: 0, z: -Math.cos(yaw) * v }, tags: new Set(['own']) });
  p.h.s.physics.createVehicle(id, type, { x: q.x, y: q.y + 0.3, z: q.z }, yaw); await p.h.api.enterNearestVehicle(); return id;
}

test('every place is in the open, apart from other things that use E, and a vehicle never stands on one', () => {
  const bad: string[] = [], taken: [string, At][] = [...all.activities.filter((a) => a.kind !== 'tiger').map((a) => [a.id, a.at] as [string, At]), ...all.missions.map((a) => [a.id, a.at] as [string, At]), ...[...map.kiosks, ...map.wardrobes, ...map.shops, ...map.goods, ...map.homes, map.statue].map((x) => [x.id, x.at] as [string, At]), ...map.travel.flatMap((t) => t.stops.map((q) => [t.id + '.' + q.id, q.at] as [string, At]))];
  const open = (id: string, at: At): void => { const b = world.buildingAt(at[0], at[1]); if (b) bad.push(id + ' is inside ' + (b.name ?? b.id)); else if (!world.route({ x: 0, y: 0, z: 0 }, { x: at[0], y: 0, z: at[1] }, 'walk')) bad.push(id + ' cannot be reached'); }, apart = (id: string, at: At, r: number, list = taken): void => { for (const [k, q] of list) if (Math.hypot(at[0] - q[0], at[1] - q[1]) < r) bad.push(id + ' is ' + Math.hypot(at[0] - q[0], at[1] - q[1]).toFixed(1) + ' m from ' + k); };
  for (const x of [...map.eats, ...map.cats, ...map.rides]) { open(x.id, x.at); }
  for (const x of map.eats) apart(x.id, x.at, 3); for (const x of map.cats) apart(x.id, x.at, 3); for (const x of map.rides) apart(x.id, x.at, 5, [...taken, ...map.eats.map((q) => [q.id, q.at] as [string, At]), ...map.cats.map((q) => [q.id, q.at] as [string, At])]);
  assert.ok(map.speedTraps.length >= 4 && map.eats.length >= 15 && map.cats.length >= 5); for (const x of map.speedTraps) { const r = world.nearestRoad(x.at[0], x.at[1], { drivable: true, maxDistance: 5 }); if (!r) bad.push(x.id + ' is not on a road'); }
  assert.deepEqual(bad, []);
});
test('coffee makes the player faster than the own legs and never tired for ninety seconds, but not in an activity', async () => {
  const c = eat('cafe'), p = await begin(c.at); await e(p); assert.equal(await money(p), 50000 - c.price); assert.match((await p.bot.look()).hud.gauge!.label, /카페인/);
  await p.h.api.teleport({ x: -60, z: -45 }); await p.h.api.step(4); let top = 0; for (let i = 0; i < 16; i++) { p.h.api.look(i * 0.4, -0.1); await p.bot.hold(['moveForward', 'sprint'], 60); top = Math.max(top, speed(p)); assert.equal((await p.bot.look()).hud.stamina, 1); }
  assert.ok(top > 8.6 && top < 9.6, top.toFixed(2) + ' m/s'); await p.h.api.step(90 * 60); assert.equal((await p.bot.look()).hud.gauge, null);
  await p.bot.hold(['moveForward', 'sprint'], 60); assert.ok(speed(p) < 7.5); assert.deepEqual(p.h.errors, []);
});
test('a meal heals, makes shoves strong and stops one fall', async () => {
  const p = await begin(eat('meal').at); hurt(p, 60); await p.h.api.step(4); await e(p); assert.equal((await p.bot.look()).hud.health, 100);
  hurt(p, 60); await p.h.api.step(4); assert.equal((await p.bot.look()).hud.health, 100, 'the first fall does nothing'); hurt(p, 60); await p.h.api.step(4); assert.ok((await p.bot.look()).hud.health < 50); assert.deepEqual(p.h.errors, []);
});
test('capsules give something every time and cost more than they return on average', async () => {
  assert.ok(Math.abs(PRIZES.reduce((n, x) => n + x.share, 0) - 1) < 1e-9); assert.ok(PRIZES.reduce((n, x) => n + x.share * x.won, 0) < 400); assert.equal(draw(0).prize, 'candy'); assert.equal(draw(0.9999).prize, 'jackpot');
  const p = await begin(eat('gacha').at, { money: 20000 }); for (let i = 0; i < 25; i++) { await e(p); await p.h.api.step(125); } const s = await p.bot.look(); assert.ok(Object.keys(s.progress).filter((k) => k.startsWith('gacha.')).length >= 1); assert.ok(s.hud.money < 20000 + 11000 && s.hud.money >= 0); assert.deepEqual(p.h.errors, []);
  const poor = await begin(eat('gacha').at, { money: 300 }); await e(poor); assert.equal(await money(poor), 300);
});
test('tricks pay more in a chain, with a limit for each, and a limit for the day', async () => {
  assert.deepEqual([1, 2, 3, 9].map((n) => trickPay(200, n)), [200, 400, 600, 1000]); assert.equal(trickPay(9000, 5), 1500);
  // Two people stand beside the way of a runner.
  const run = async (q: P): Promise<string[]> => { q.h.api.look(0.83, -0.1); await q.h.api.step(3); const m = pos(q), f = { x: -Math.sin(0.83), z: -Math.cos(0.83) }; for (const [d, s] of [[9, 0.95], [14, 0.95]]) { const x = m.x + f.x * d - f.z * s, z = m.z + f.z * d + f.x * s; q.h.s.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentA', position: { x, y: world.ground(x, z)!.y, z } }); } const said: string[] = []; for (let i = 0; i < 22; i++) { await q.bot.hold(['moveForward', 'sprint'], 10); said.push(...await toasts(q)); } return said; };
  const q = await begin([-60, -45]), before = await money(q), said = await run(q); assert.ok(said.some((x) => /^니어미스 \| \d\.\dm 차이 · \+200원$/.test(x)), said.join('; ')); assert.ok(said.some((x) => /^니어미스 ×2 \| .*\+400원$/.test(x)), said.join('; ')); assert.equal((await money(q)) - before, 600);
  // The view of the game always shows the one that was started last.
  const p = await begin([-60, -45], { progress: { stuntDay: 1, stuntPaid: DAY_LIMIT - 100 } });
  await run(p); assert.equal(await money(p), 50100, 'the limit of the day'); assert.deepEqual([...p.h.errors, ...q.h.errors], []);
});
test('inside an activity a trick gets its card but no money', async () => {
  const d = all.activities.find((x) => x.id === 'delivery')!, p = await begin(d.at); for (let i = 0; i < 6 && (await p.bot.look()).running !== 'delivery'; i++) await e(p); await p.h.api.step(4); const car = await launch(p, 'sedan', 0, 4), before = await money(p), o = p.h.s.entities.get(car)!.position; assert.equal(me(p).vehicle, car);
  p.h.s.physics.vehicle(car)!.teleport({ x: o.x, y: o.y + 6, z: o.z }, 0); const said: string[] = []; for (let i = 0; i < 30; i++) { await p.h.api.step(6); said.push(...await toasts(p)); } assert.ok(said.some((x) => /^점프 \| 공중 체공 \d\.\d초$/.test(x)), said.join('; ')); assert.equal(await money(p), before); assert.deepEqual(p.h.errors, []);
});
test('a long flight in a car pays, and a speed camera keeps the record', async () => {
  const t = map.speedTraps[0], road = world.nearestRoad(t.at[0], t.at[1], { drivable: true, maxDistance: 5 })!, back = 60, p = await begin([t.at[0] - road.tangent.x * back, t.at[1] - road.tangent.z * back]), yaw = Math.atan2(-road.tangent.x, -road.tangent.z);
  await launch(p, 'sedan', yaw, 20); const before = await money(p), said: string[] = []; for (let i = 0; i < 60; i++) { await p.bot.hold(['throttle'], 5); said.push(...await toasts(p)); if (said.some((x) => x.startsWith('과속 단속'))) break; }
  await p.h.api.step(3); const s = await p.bot.look(), record = s.progress['trap.' + t.id]; assert.ok(record > 50, said.join('; ') + ' at ' + (speed(p) * 3.6).toFixed(0) + ' km/h, ' + JSON.stringify(pos(p)) + ' for ' + t.at); assert.match(said.find((x) => x.startsWith('과속 단속'))!, /신기록 \+/); assert.ok(s.hud.money > before); assert.ok(s.warningPoints >= 3); assert.equal(recordPay(72, 60), 1100); assert.equal(recordPay(200, 50), 3000);
  const q = await begin([-60, -45]); const car = await launch(q, 'sedan', 0.83, 6), o = q.h.s.entities.get(car)!.position; q.h.s.physics.vehicle(car)!.teleport({ x: o.x, y: o.y + 5, z: o.z }, 0.83); const air: string[] = []; for (let i = 0; i < 30; i++) { await q.h.api.step(6); air.push(...await toasts(q)); } assert.ok(air.some((x) => /^점프 \| 공중 체공 \d\.\d초/.test(x)), air.join('; ')); assert.deepEqual([...p.h.errors, ...q.h.errors], []);
});
test('cones fly when a car hits them, pay once, and stand again later', async () => {
  const cone = map.litter.find((q) => q.type === 'cone' && Math.hypot(q.at[0] + 44, q.at[1] + 48) < 6)!, yaw = 0.83, p = await begin([cone.at[0] + Math.sin(yaw) * 14, cone.at[1] + Math.cos(yaw) * 14]); await p.h.api.step(20);
  const things = () => [...p.h.s.entities.all(EntityKind.Pickup)].filter((x) => x.tags.has('litter')), it = things().sort((a, b) => Math.hypot(a.position.x - cone.at[0], a.position.z - cone.at[1]) - Math.hypot(b.position.x - cone.at[0], b.position.z - cone.at[1]))[0], from = { ...it.position };
  await launch(p, 'sedan', yaw, 15); const said: string[] = []; for (let i = 0; i < 24; i++) { await p.bot.hold(['throttle'], 5); said.push(...await toasts(p)); } const now = p.h.s.entities.get(it.id); assert.ok(!now || Math.hypot(now.position.x - from.x, now.position.z - from.z) > 3, 'it flew'); assert.ok(said.some((x) => x.includes('물건')), said.join('; '));
  await p.h.api.teleport({ x: -410, z: 450 }); await p.h.api.step(60); assert.ok(things().every((x) => x.position.x < -300)); await p.h.api.teleport({ x: 0, z: 0 }); await p.h.api.step(60); assert.ok(things().some((x) => Math.hypot(x.position.x - cone.at[0], x.position.z - cone.at[1]) < 0.6)); assert.deepEqual(p.h.errors, []);
});
test('a street cat runs from runners, likes calm people, and tells a friend a secret', async () => {
  const c = map.cats[0], p = await begin([c.at[0] + 14, c.at[1]]), cat = () => [...p.h.s.entities.all(EntityKind.Pickup)].find((x) => x.tags.has('name:' + c.name))!; await p.h.api.step(4); assert.ok(cat());
  p.h.api.look(Math.PI / 2, -0.1); await p.bot.hold(['moveForward', 'sprint'], 135); assert.ok(Math.hypot(cat().position.x - c.at[0], cat().position.z - c.at[1]) > 1, 'it ran'); await p.h.api.step(1200); assert.ok(Math.hypot(cat().position.x - c.at[0], cat().position.z - c.at[1]) < 0.6, 'it came back');
  for (let day = 0; day < 2; day++) { await p.h.api.teleport({ x: c.at[0] + 1, z: c.at[1] }); await p.h.api.step(6); assert.match((await p.bot.look()).hud.prompt!.text, /쓰다듬기/); await e(p); await p.h.api.step(200); assert.match((await p.bot.look()).hud.prompt!.text, /간식/); await e(p); await p.h.api.step(300); if (!day) { await e(p); assert.equal((await p.bot.look()).progress['cat.' + c.id], 2, 'twice a day at most'); p.h.s.environment.setClock(1439.9); await p.h.api.step(200); } }
  assert.equal((await p.bot.look()).progress['cat.' + c.id], 4); assert.equal(await money(p), 50000 - 1000 + 2000); assert.deepEqual(p.h.errors, []);
});
test('a shout is heard far away in free play, and people of the simulation follow the battle cry and go home again', async () => {
  // These four stand in for agents of the simulation; live.test.ts does the same with real ones.
  const p = await begin([-60, -45], { live: false }), { entities, events } = p.h.s; let radius = 0; events.on('crowd.startled', (x) => { radius = Math.max(radius, x.radius); });
  const ids = [3, 5, 7, 9].map((d) => entities.spawn(EntityKind.Ped, { authority: 'sim', archetype: 'studentB', position: { x: -60 + d, y: pos(p).y, z: -45 } })), gapOf = (i: EntityId): number => Math.hypot(entities.get(i)!.position.x - pos(p).x, entities.get(i)!.position.z - pos(p).z);
  let cheered = false; for (let i = 0; i < 12 && !cheered; i++) { await p.bot.tap('megaphone'); await p.h.api.step(6); cheered = ids.some((x) => entities.get(x)!.authority === 'script'); if (!cheered) await p.h.api.step(520); }
  assert.ok(cheered); assert.equal(radius, 25); await p.h.api.step(200); assert.ok(gapOf(ids[3]) < 6); await p.h.api.step(500); assert.ok(ids.every((x) => entities.get(x)!.authority === 'sim')); assert.deepEqual(p.h.errors, []);
});
test('the horn is an event, and a vehicle three metres away is taken with one press', async () => {
  const r = map.rides.find((x) => x.type === 'kickboard')!, p = await begin([r.at[0] + 12, r.at[1]]); await p.h.api.step(40); const board = [...p.h.s.entities.all(EntityKind.Vehicle)].find((x) => x.archetype === 'kickboard')!; assert.ok(board);
  await p.h.api.teleport({ x: board.position.x + 2.8, z: board.position.z }); await p.h.api.step(6); assert.equal((await p.bot.look()).hud.prompt?.text, '킥보드 타기'); await e(p); assert.equal(me(p).vehicle, board.id); assert.equal((await p.bot.look()).warningPoints, 0, 'shared, not stolen');
  let honked: EntityId | null = null; p.h.s.events.on('vehicle.honked', (x) => { honked = x.vehicle; }); await p.bot.tap('horn'); await p.h.api.step(3); assert.equal(honked, board.id); await e(p); await p.h.api.step(10); assert.equal(me(p).vehicle, null, 'E gets off again'); assert.deepEqual(p.h.errors, []);
  const s = map.rides.find((x) => x.type === 'scooter')!, q = await begin([s.at[0] + 12, s.at[1]]); await q.h.api.step(40); await q.h.api.teleport({ x: s.at[0] + 1.4, z: s.at[1] }); await q.h.api.step(6); await e(q); assert.ok((await q.bot.look()).warningPoints >= 12, 'somebody wants it back'); assert.deepEqual(q.h.errors, []);
});
