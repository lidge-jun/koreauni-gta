import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createEntityStore } from '../../src/app/entities.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { EventBus, GameEvents } from '../../src/contracts/events.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import { archetypeHash } from '../../src/sim/abi.ts';
import { createSimBridge } from '../../src/sim/bridge.ts';
import type { SimBridge, SimCore, SimWasm } from '../../src/sim/bridge.ts';
import { loadSimWasm } from '../../src/sim/module.ts';

const town = new Uint8Array(readFileSync(new URL('./data/town.bin', import.meta.url)));
const wasm = await loadSimWasm({ module_or_path: readFileSync(new URL('../../src/sim/pkg/anam_sim_bg.wasm', import.meta.url)) });

function bus(): EventBus & { log: [string, unknown][] } {
  const log: [string, unknown][] = [], on = new Map<string, ((e: never) => void)[]>();
  return {
    log,
    emit(k, e) { log.push([k, e]); for (const f of on.get(k) ?? []) f(e as never); },
    on<K extends keyof GameEvents>(k: K, f: (e: Readonly<GameEvents[K]>) => void) {
      const list = on.get(k) ?? [];
      list.push(f as (e: never) => void);
      on.set(k, list);
      return () => { list.splice(list.indexOf(f as (e: never) => void), 1); };
    },
  };
}
function game(seed = 5) {
  const entities = createEntityStore(), events = bus();
  const player = entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position: { x: 0, y: 30, z: 0 } });
  const sim = createSimBridge(wasm, town, seed, { entities, events });
  let tick = 0;
  const run = (n: number): void => { for (let i = 0; i < n; i++) { entities.beginTick(); sim.step(++tick, null, 0); } };
  return { entities, events, player, sim, run };
}
const fake = (o: Partial<{ abi: number; hash: number }>): SimWasm => ({
  memory: wasm.memory, abiVersion: () => o.abi ?? 1, archetypeHash: () => o.hash ?? archetypeHash(), create: wasm.create,
});

test('a version, archetype or map mismatch stops the start and names both sides', () => {
  const deps = { entities: createEntityStore(), events: bus() };
  assert.throws(() => createSimBridge(fake({ abi: 2 }), town, 1, deps), /ABI mismatch.*version 2.*expects 1/);
  assert.throws(() => createSimBridge(fake({ hash: 12 }), town, 1, deps), /archetype tables differ.*12/);
  const bad = town.slice(); bad[0] = 0;
  assert.throws(() => createSimBridge(fake({}), bad, 1, deps), /nav\.bin was refused/);
});

test('entities mirror the agents of the buffer', () => {
  const g = game();
  g.sim.setDensity(40, 100);
  g.run(120);
  const vehicles = [...g.entities.all(EntityKind.Vehicle)], peds = [...g.entities.all(EntityKind.Ped)];
  assert.ok(vehicles.length >= 38 && peds.length >= 95, `${vehicles.length} vehicles, ${peds.length} people`);
  for (const s of [...vehicles, ...peds]) {
    const o = (s.id & 0xfffff) * 16;
    assert.equal(g.sim.currU32[o + 12], s.id);
    assert.equal(g.sim.currF32[o], s.position.x);
    assert.equal(g.sim.currF32[o + 3], s.yaw);
    assert.equal(s.authority, 'sim');
  }
  g.sim.setDensity(0, 0);
  g.run(2);
  assert.equal([...g.entities.all(EntityKind.Vehicle)].length, 0);
});

test('takeover and release keep the pose, at any distance', () => {
  const g = game();
  g.sim.setDensity(40, 0);
  g.run(200);
  const car = [...g.entities.all(EntityKind.Vehicle)].find((s) => Math.hypot(s.velocity.x, s.velocity.z) > 3)!;
  const from = { ...car.position };
  g.sim.takeover(car.id);
  assert.equal(car.authority, 'physics');
  g.run(30);
  assert.deepEqual({ ...car.position }, from, 'the bridge moved a body that belongs to physics');
  // Physics carries it far away from the player.
  g.entities.mutate(car.id, 'physics', (s) => { s.position.x += 2; s.velocity.x = 0; s.velocity.y = 0; s.velocity.z = 0; });
  g.entities.mutate(g.player, 'physics', (s) => { s.position.x = -from.x + (from.x > 0 ? -150 : 150); });
  g.run(60);
  const o = (car.id & 0xfffff) * 16;
  assert.ok(Math.abs(g.sim.currF32[o]! - car.position.x) < 1e-3);
  const at = { ...car.position };
  g.sim.release(car.id);
  assert.equal(car.authority, 'sim');
  g.run(1);
  assert.ok(Math.hypot(car.position.x - at.x, car.position.z - at.z) < 0.6, 'the car jumped on release');
  assert.throws(() => g.sim.takeover(g.player), /does not belong/);
});

test('the player in a stolen car is one body, and the car stays put afterwards', () => {
  const g = game();
  g.sim.setDensity(30, 0);
  g.run(200);
  const car = [...g.entities.all(EntityKind.Vehicle)][0]!;
  g.sim.takeover(car.id);
  g.entities.mutate(car.id, 'physics', (s) => { s.velocity.x = 0; s.velocity.y = 0; s.velocity.z = 0; });
  g.entities.mutate(g.player, 'physics', (s) => { s.position.x = car.position.x; s.position.y = car.position.y; s.position.z = car.position.z; s.vehicle = car.id; });
  g.events.emit('vehicle.entered', { vehicle: car.id, actor: g.player });
  g.run(30);
  g.entities.mutate(g.player, 'physics', (s) => { s.vehicle = null; s.position.x += 2.5; });
  g.sim.release(car.id);
  g.run(1);
  const at = { ...car.position };
  g.run(300);
  assert.ok(Math.hypot(car.position.x - at.x, car.position.z - at.z) < 0.05, 'a car without a driver drove off');
});

test('knock-outs from gameplay reach the crowd and end again', () => {
  const g = game();
  g.sim.setDensity(0, 60);
  g.run(120);
  const ped = [...g.entities.all(EntityKind.Ped)][0]!;
  g.entities.mutate(ped.id, 'script', (s) => { s.downedS = 2; });
  g.run(3);
  assert.ok(g.events.log.some(([k, e]) => k === 'entity.downed' && (e as { id: EntityId }).id === ped.id));
  assert.ok(ped.downedS > 0);
  const at = { ...ped.position };
  g.run(60);
  assert.ok(Math.hypot(ped.position.x - at.x, ped.position.z - at.z) < 0.5);
  g.run(120);
  assert.equal(ped.downedS, 0);
});

test('an entity that other code removes disappears from the simulation', () => {
  const g = game();
  g.sim.setDensity(20, 0);
  g.run(120);
  const car = [...g.entities.all(EntityKind.Vehicle)][0]!;
  g.sim.takeover(car.id);
  g.run(2);
  g.entities.despawn(car.id);
  g.run(2);
  assert.notEqual(g.sim.currU32[(car.id & 0xfffff) * 16 + 12], car.id);
});

test('a warning becomes a pursuit, a capture and events', () => {
  const g = game();
  g.sim.setDensity(20, 40);
  g.run(120);
  // On a pavement, where someone else is walking.
  const p = { ...[...g.entities.all(EntityKind.Ped)][0]!.position };
  g.entities.mutate(g.player, 'physics', (s) => { Object.assign(s.position, p); });
  g.run(1);
  g.sim.setWarning(3, p);
  const states = new Set<string>();
  for (let i = 0; i < 90 * 60 && !g.events.log.some(([k]) => k === 'player.caught'); i++) { g.run(1); states.add(g.sim.pursuit.state); }
  assert.ok(states.has('suspicious') && states.has('chasing'), [...states].join());
  const caught = g.events.log.find(([k]) => k === 'player.caught');
  assert.ok(caught && g.entities.get((caught[1] as { by: EntityId }).by));
  g.run(1);
  assert.equal(g.sim.pursuit.state, 'none');
  assert.ok(g.events.log.some(([k, e]) => k === 'pursuit.changed' && (e as { state: string }).state === 'chasing'));
});

test('limits throw, and reset starts again from the same state', () => {
  const g = game(9);
  assert.throws(() => { for (let i = 0; i < 257; i++) g.sim.setDensity(1, 1); }, /commands/);
  const play = (): number => { g.sim.setDensity(40, 80); g.run(300); return g.sim.stateHash(); };
  const h = game(4);
  h.sim.setDensity(40, 80);
  h.run(300);
  g.sim.reset(4);
  assert.equal([...g.entities.all(EntityKind.Vehicle)].length, 0);
  // Ticks are part of the hash, so the comparison needs the same numbers.
  assert.equal(play(), h.sim.stateHash());
});

test('views follow a new memory buffer', () => {
  let buffer = new ArrayBuffer(1 << 17), steps = 0;
  const core: SimCore = {
    load_nav: () => true, last_error: () => '', reset() {}, state_hash: () => 1, pursuit_state: () => 0, pursuers: () => 0, escape: () => 0,
    step() { if (++steps === 2) buffer = new ArrayBuffer(1 << 18); return 0; },
    prev_ptr: () => 0, curr_ptr: () => 32768, obstacles_ptr: () => 65536, commands_ptr: () => 73728, events_ptr: () => 81920,
  };
  const w: SimWasm = { memory: { get buffer() { return buffer; } }, abiVersion: () => 1, archetypeHash, create: () => core };
  const s: SimBridge = createSimBridge(w, town, 1, { entities: createEntityStore(), events: bus() });
  const port: SimPort = s;
  s.step(1, null, 0);
  const first = port.currF32;
  s.step(2, null, 0);
  assert.notEqual(port.currF32, first);
  assert.equal(port.currF32.buffer, buffer);
});
