/** The game with the real traffic, crowd and pursuit running. One unknown body near the player stops all of them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import { EntityKind, indexOf, SIM_INDEX_LIMIT } from '../../src/contracts/entity.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { world } from '../world/load.ts';
import { content, freeSave, player } from './support.ts';

const all = content(), { map } = all;
async function live(at: readonly [number, number]) {
  const p = await player({ live: true, save: freeSave({ clockMinutes: 780, player: { position: { x: at[0], y: 0, z: at[1] } } }) as SaveV1 });
  await p.h.api.step(5); await p.h.api.teleport({ x: at[0], z: at[1] }); return p;
}
test('caught in the first chase, the player tries again where it began and not across the town', async () => {
  const at = [-651, 206] as const, p = await player({ save: freeSave({ missions: { opening: { state: 'active', step: 5, best: null } }, player: { position: { x: at[0], y: world.ground(at[0], at[1])!.y, z: at[1] } } }) as SaveV1 });
  await p.h.api.step(35); assert.equal((await p.bot.look()).running, 'chase'); assert.equal((await p.bot.look()).hud.warning, 1);
  p.h.s.events.emit('player.caught', { by: p.h.s.entities.playerId }); await p.h.api.step(30); assert.equal((await p.bot.look()).hud.warning, 0);
  const again = await p.bot.wait((s) => s.running === 'chase', 400), me = p.h.s.entities.get(p.h.s.entities.playerId)!.position; assert.ok(again); assert.ok(Math.hypot(me.x - at[0], me.z - at[1]) < 12, `${me.x.toFixed(0)}, ${me.z.toFixed(0)}`);
});
test("during a mission a tap on E never takes somebody's car, holding E does, and in free play a tap is enough", async () => {
  const at = [-60, -45] as const, begin = async (busy: boolean) => {
    const p = await player({ save: freeSave({ clockMinutes: 780, missions: { opening: { state: 'done', step: 10, best: 1 }, ...Object.fromEntries(all.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }])) } }) as SaveV1 }), race = all.activities.find((d) => d.id === 'race')!;
    await p.h.api.step(5); if (busy) { await p.h.api.teleport({ x: race.at[0], z: race.at[1] }); await p.h.api.step(8); await p.bot.tap('interact'); await p.h.api.step(4); assert.equal((await p.bot.look()).running, 'race'); }
    await p.h.api.teleport({ x: at[0], z: at[1] }); const { entities, physics } = p.h.s, q = { x: at[0] + 2, y: world.ground(at[0] + 2, at[1])!.y + 0.25, z: at[1] }, car = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: q, yaw: 0, tags: new Set(['parked']) });
    physics.createVehicle(car, 'sedan', q, 0); await p.h.api.step(20); return { p, car, seat: () => entities.get(entities.playerId)!.vehicle };
  };
  const a = await begin(true); assert.deepEqual((await a.p.bot.look()).hud.prompt, { key: 'E 길게', text: '세단 타기' }); await a.p.bot.tap('interact'); await a.p.h.api.step(10); assert.equal(a.seat(), null); await a.p.bot.hold(['interact'], 40); assert.equal(a.seat(), a.car);
  const b = await begin(false); assert.equal((await b.p.bot.look()).hud.prompt?.key, 'E'); await b.p.bot.tap('interact'); await b.p.h.api.step(4); assert.equal(b.seat(), b.car); assert.deepEqual([...a.p.h.errors, ...b.p.h.errors], []);
});
test('real passers-by follow the battle cry, and the simulation gets every one of them back', async () => {
  const p = await live([-60, -45]), { entities, events } = p.h.s; await p.h.api.step(240); let radius = 0, most = 0; events.on('crowd.startled', (x) => { radius = Math.max(radius, x.radius); });
  const borrowed = () => [...entities.all(EntityKind.Ped)].filter((e) => indexOf(e.id) < SIM_INDEX_LIMIT && e.authority === 'script').length;
  for (let i = 0; i < 12 && most === 0; i++) { await p.bot.tap('megaphone'); await p.h.api.step(6); most = borrowed(); if (most === 0) await p.h.api.step(520); }
  assert.ok(most > 0, 'somebody comes'); assert.equal(radius, 25); await p.h.api.step(900); assert.equal(borrowed(), 0); assert.equal(p.h.errors.length, 0, p.h.errors[0]?.message);
});
test('whoever reaches the ceremony is no longer wanted', async () => {
  const d = all.activities.find((x) => x.id === 'graduation')!, to = (d.params as { to: [number, number] }).to, p = await player({ live: true, save: freeSave({ credits: 200, missions: { opening: { state: 'done', step: 10, best: 1 }, 'story.s8-grad': { state: 'active', step: 0, best: null }, ...Object.fromEntries(all.missions.filter((x) => (x.params.mission as Mission).auto || x.id === 'story.s8-eve').map((x) => [x.id, { state: 'done', step: 0, best: 1 }])) } }) as SaveV1 });
  const m = all.missions.find((x) => x.id === 'story.s8-grad')!; await p.h.api.step(5); await p.h.api.teleport({ x: m.at[0], z: m.at[1] }); await p.h.api.step(10); await p.bot.tap('interact'); await p.h.api.step(20); assert.equal((await p.bot.look()).hud.warning, 5);
  await p.h.api.teleport({ x: to[0], z: to[1] }); await p.h.api.step(10); assert.equal((await p.bot.look()).hud.warning, 0); await p.h.api.step(600); assert.equal(p.h.seen('player.caught'), 0); assert.equal(p.h.errors.length, 0, p.h.errors[0]?.message);
});
const near = (tag: string, p: Awaited<ReturnType<typeof live>>) => Object.values(EntityKind).flatMap((k) => [...p.h.s.entities.all(k)]).filter((e) => e.tags.has(tag));

for (const [what, tag, at] of [['a street cat', 'cat', map.cats[0].at], ...(['cone', 'sign', 'box'] as const).map((type) => [`a ${type}`, 'litter', map.litter.find((q) => q.type === type)!.at] as const)] as const)
  test(`traffic and crowd keep running next to ${what}`, async () => {
    const p = await live([at[0] + 5, at[1]]); await p.h.api.step(120);
    assert.ok(near(tag, p).length > 0, 'it is there');
    const { sim, entities } = p.h.s, before = sim.stateHash(); await p.h.api.step(60);
    assert.equal(p.h.errors.length, 0, p.h.errors[0]?.message); assert.notEqual(sim.stateHash(), before, 'the simulation moves on');
    assert.ok([...entities.all(EntityKind.Ped)].some((e) => e.authority === 'sim'), 'people walk about');
    for (const kind of [EntityKind.Ped, EntityKind.Vehicle, EntityKind.Pursuer, EntityKind.Animal, EntityKind.Boss, EntityKind.Prop]) for (const e of entities.all(kind)) assert.ok(e.archetype in ARCHETYPES, e.archetype);
  });
