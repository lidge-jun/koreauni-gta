import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import { EntityKind, indexOf, kindOf, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { GameModule } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';

const fail = (w: string, e: unknown): never => { throw new Error(w, { cause: e }); };

test('loop runs phases in order and drops ticks past the limit', () => {
  const seen: string[] = [];
  const m: GameModule = { name: 'm', init: async () => {}, dispose() {}, tick: { resolve: () => seen.push('resolve'), input: () => seen.push('input'), physics: () => seen.push('physics') }, frame: { render: () => seen.push('render') } };
  const loop = createLoop([m], { beforeTick() {}, afterTick: () => seen.push('events'), onError: (a, b, e) => fail(a + b, e) });
  loop.advance(1 / 60);
  assert.deepEqual(seen, ['input', 'physics', 'resolve', 'events', 'render']);
  loop.advance(0.2);
  assert.equal(loop.tick, 6);
  assert.equal(loop.droppedTicks, 7);
});
test('a module that throws is reported and the others keep running', () => {
  const errors: string[] = []; let ran = 0;
  const bad: GameModule = { name: 'bad', init: async () => {}, dispose() {}, tick: { sim: () => { throw new Error('x'); } } };
  const good: GameModule = { name: 'good', init: async () => {}, dispose() {}, tick: { sim: () => { ran++; } } };
  createLoop([bad, good], { beforeTick() {}, afterTick() {}, onError: (mod, phase) => errors.push(`${mod}/${phase}`) }).runTicks(2);
  assert.deepEqual([errors, ran], [['bad/sim', 'bad/sim'], 2]);
});
test('events raised by a handler wait for the next flush', () => {
  const bus = createEventBus(fail); const got: number[] = [];
  bus.on('warning.changed', (e) => { got.push(e.to); if (e.to < 3) bus.emit('warning.changed', { from: e.to, to: e.to + 1 }); });
  bus.emit('warning.changed', { from: 0, to: 1 });
  bus.flush(); assert.deepEqual(got, [1]);
  bus.flush(); assert.deepEqual(got, [1, 2]);
});
test('entity ids round-trip and stale ids do not resolve', () => {
  const id = makeEntityId(EntityKind.Prop, 255, 0xfffff);
  assert.equal(id, 0x8fffffff); assert.equal(kindOf(id), EntityKind.Prop); assert.equal(indexOf(id), 0xfffff);
  const s = createEntityStore(), a = s.spawn(EntityKind.Vehicle, { archetype: 'sedan' });
  s.despawn(a);
  const b = s.spawn(EntityKind.Vehicle, { archetype: 'taxi' });
  assert.equal(indexOf(a), indexOf(b)); assert.notEqual(a, b); assert.equal(s.get(a), null);
});
test('only the owner may move an entity', () => {
  const s = createEntityStore(), id = s.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan' });
  assert.throws(() => s.mutate(id, 'sim', (e) => { e.position.x = 1; }), /belongs to physics/);
  assert.ok(s.mutate(id, 'script', (e) => { e.health = 50; }));
  assert.ok(s.mutate(id, 'physics', (e) => { e.position.x = 5; }));
  assert.deepEqual(s.query(0, 0, 6, [EntityKind.Vehicle], []), 1);
  assert.throws(() => s.adopt(makeEntityId(EntityKind.Ped, 1, 5000) as EntityId, {}), /index range/);
});
test('render pose interpolates across the angle wrap and skips teleports', () => {
  const s = createEntityStore(), id = s.spawn(EntityKind.Player, { yaw: 3.1 }), out = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  s.mutate(id, 'script', (e) => { e.yaw = -3.1; e.position.x = 2; });
  s.renderPose(id, 0.5, out);
  assert.ok(Math.abs(Math.abs(out.yaw) - Math.PI) < 0.01); assert.equal(out.position.x, 1);
  s.beginTick(); s.mutate(id, 'script', (e) => { e.position.x = 200; }); s.renderPose(id, 0.1, out);
  assert.equal(out.position.x, 200);
});
test('random streams repeat after a reset and do not disturb each other', () => {
  const a = createRandom(7), x = a.stream('traffic'), first = [x(), x()];
  a.stream('other')(); a.reset(7);
  assert.deepEqual([x(), x()], first);
  a.reset(8); assert.notDeepEqual([x(), x()], first);
});
test('save survives a round trip and reports damage', () => {
  const m = new Map<string, string>(), storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  const port = createSave(storage);
  assert.equal(port.read().status, 'empty');
  const save: SaveV1 = { version: 1, seed: 1, savedAt: '2026-12-23T00:00:00Z', clockMinutes: 540, player: { position: { x: 1, y: 2, z: 3 }, yaw: 0, health: 90, money: 8000, credits: 5, warningPoints: 0 }, missions: { race: { state: 'done', step: 2, best: 94.5 } }, collectibles: ['t1'], unlockedRespawns: [], progress: { shops: 1 } };
  port.write(save);
  assert.deepEqual(port.read(), { status: 'ok', save });
  for (const damage of ['{', '{"version":2}', JSON.stringify({ ...save, player: { ...save.player, money: null } })]) { m.set('anam.save.v1', damage); assert.equal(port.read().status, 'corrupt'); }
});
test('injected input lasts exactly the requested ticks and has edges', () => {
  const i = createInput(); i.port.inject('jump', 1, 2);
  const log: string[] = [];
  for (let k = 0; k < 4; k++) { i.sample(); log.push(`${i.port.value('jump')}${i.port.pressed('jump') ? 'P' : ''}${i.port.released('jump') ? 'R' : ''}`); }
  assert.deepEqual(log, ['1P', '1', '0R', '0']);
});
test('archetype numbers are unique and fit the simulation record', () => {
  const n = Object.values(ARCHETYPES).map((a) => a.index);
  assert.equal(new Set(n).size, n.length); assert.ok(n.every((i) => i > 0 && i < 65536));
});
