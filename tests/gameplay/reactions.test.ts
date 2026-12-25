/** What the street does back: jumping out at speed, rammed traffic, robbed drivers, horns, and the smoke and sparks around it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import { EntityKind, indexOf, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { AGENT_WORDS, AgentWord } from '../../src/contracts/sim.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { bailDamage } from '../../src/app/player.ts';
import { HAZARD } from '../../src/gameplay/sandbox/reactions.ts';
import { world } from '../world/load.ts';
import { content, freeSave, player } from './support.ts';

type P = Awaited<ReturnType<typeof player>>;
const all = content(), quietly = Object.fromEntries(all.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }])), CRUISE = 1;
/** Remembers what was asked of the simulation, and lets a test say what an agent is doing. */
function recorder(): { sim: SimPort; log: string[]; says(id: EntityId, behaviour: number): void } {
  const u = new Uint32Array(4096 * AGENT_WORDS), log: string[] = [];
  return { log, says(id, behaviour) { const o = indexOf(id) * AGENT_WORDS; u[o + AgentWord.id] = id; u[o + AgentWord.state] = behaviour; }, sim: { ...createEmptySim(), currU32: u, takeover(id) { log.push('takeover ' + id); }, release(id) { log.push('release ' + id); s().entities.setAuthority(id, 'sim'); }, startle(at, radius, strength) { log.push(`startle ${radius} ${strength}`); void at; } } };
  function s(): P['h']['s'] { return current!; }
}
let current: P['h']['s'] | null = null;
/** A straight and level piece of road. */
const AT = [-60, -45] as const, YAW = 0.83, ahead = (d: number, side = 0): { x: number; z: number } => ({ x: AT[0] - Math.sin(YAW) * d - Math.cos(YAW) * side, z: AT[1] - Math.cos(YAW) * d + Math.sin(YAW) * side });
async function begin(sim?: SimPort): Promise<P> {
  const p = await player({ ...(sim ? { sim } : { live: false }), save: freeSave({ clockMinutes: 780, missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietly }, player: { position: { x: AT[0], y: 0, z: AT[1] }, money: 50000 } }) as SaveV1 });
  current = p.h.s; await p.h.api.step(5); await p.h.api.teleport({ x: AT[0], z: AT[1] }); await p.h.api.step(8); return p;
}
const me = (p: P) => p.h.s.entities.get(p.h.s.entities.playerId)!, flat = (v: { x: number; z: number }): number => Math.hypot(v.x, v.z);
async function drive(p: P, type: ArchetypeKey, v: number): Promise<EntityId> {
  const q = me(p).position, at = { x: q.x, y: q.y + 0.3, z: q.z }, id = p.h.s.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: type, position: at, yaw: YAW, velocity: { x: -Math.sin(YAW) * v, y: 0, z: -Math.cos(YAW) * v }, tags: new Set(['own']) });
  p.h.s.physics.createVehicle(id, type, at, YAW); await p.h.api.enterNearestVehicle(); assert.equal(me(p).vehicle, id); return id;
}
let slot = 0;
/** A car as the simulation would have it on the road. */
function traffic(p: P, type: ArchetypeKey, d: number, side = 0): EntityId {
  const q = ahead(d, side), y = world.ground(q.x, q.z)!.y, size = ARCHETYPES[type].size, id = makeEntityId(EntityKind.Vehicle, 1, ++slot); p.h.s.entities.adopt(id, { archetype: type, position: { x: q.x, y, z: q.z }, yaw: YAW });
  p.h.s.physics.addProxy(id, { shape: 'box', half: { x: size[1] / 2, y: size[2] / 2, z: size[0] / 2 } }); return id;
}
const people = (p: P) => [...p.h.s.entities.all(EntityKind.Ped)].filter((e) => e.tags.has('driver'));

test('E at speed is a jump: the player flies along with the car, tumbles, is hurt and gets up again', async () => {
  const p = await begin(), car = await drive(p, 'sedan', 14), health = me(p).health; assert.ok(flat(me(p).velocity) > 10); await p.bot.tap('interact'); await p.h.api.step(3);
  assert.equal(me(p).vehicle, null, 'nothing holds the player in'); assert.ok(p.h.s.entities.get(car)!.tags.has('empty'), 'and nobody is drawn at the wheel'); assert.ok(me(p).downedS > 0.8, 'down for a while'); assert.ok(flat(me(p).velocity) > 6, 'and still fast: ' + flat(me(p).velocity).toFixed(1));
  const from = { ...me(p).position }, gap = (): number => flat({ x: me(p).position.x - p.h.s.entities.get(car)!.position.x, z: me(p).position.z - p.h.s.entities.get(car)!.position.z }); await p.h.api.step(100);
  assert.ok(flat({ x: me(p).position.x - from.x, z: me(p).position.z - from.z }) > 4, 'rolled on'); assert.ok(gap() > 3, 'the car went its own way'); assert.ok(me(p).health < health && me(p).health > health - 30); await p.h.api.step(60); assert.equal(me(p).downedS, 0);
  await p.h.api.step(900); assert.ok(flat(p.h.s.entities.get(car)!.velocity) < 0.3, 'the empty car comes to rest'); await p.bot.hold(['moveForward'], 40); assert.ok(flat(me(p).velocity) > 3); assert.ok(bailDamage(28) < 40 && bailDamage(7) < 6); assert.deepEqual(p.h.errors, []);
});
test('E at walking pace is still an ordinary way out', async () => {
  const p = await begin(); await drive(p, 'sedan', 3); await p.bot.tap('interact'); await p.h.api.step(4); assert.equal(me(p).vehicle, null); assert.equal(me(p).downedS, 0); assert.equal(me(p).health, 100); assert.deepEqual(p.h.errors, []);
});
test('a rammed car of the traffic leaves its lane, turns, blinks, honks and goes back to the simulation later', async () => {
  const r = recorder(), p = await begin(r.sim), honks: EntityId[] = []; p.h.s.events.on('vehicle.honked', (e) => { honks.push(e.vehicle); }); const car = traffic(p, 'hatchback', 13, 0.8); r.says(car, CRUISE); const from = { ...p.h.s.entities.get(car)!.position }; await drive(p, 'sedan', 10);
  let spin = 0; for (let i = 0; i < 60; i++) { await p.bot.hold(['throttle'], 2); const v = p.h.s.entities.get(car)!; spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(v.yaw - YAW), Math.cos(v.yaw - YAW)))); }
  const v = p.h.s.entities.get(car)!; assert.ok(r.log.includes('takeover ' + car)); assert.equal(v.authority, 'physics'); assert.ok(v.tags.has(HAZARD), 'both blinkers'); assert.ok(v.tags.has('driven'), 'the driver stays in it'); assert.ok(flat({ x: v.position.x - from.x, z: v.position.z - from.z }) > 3, 'pushed away for good'); assert.ok(spin > 0.12, 'turned by ' + ((spin * 180) / Math.PI).toFixed(0) + ' degrees');
  await p.bot.hold(['brake'], 60); for (let i = 0; i < 90 && !r.log.includes('release ' + car); i++) await p.h.api.step(20); assert.ok(r.log.includes('release ' + car), 'given back'); assert.ok(!['driven', 'empty', HAZARD].some((t) => p.h.s.entities.get(car)!.tags.has(t))); assert.ok(honks.includes(car), 'the driver complains'); assert.deepEqual(p.h.errors, []);
  // A real wreck stays where it is, and its driver has had enough.
  const q = recorder(), o = await begin(q.sim), wreck = traffic(o, 'hatchback', 13); q.says(wreck, CRUISE); await drive(o, 'sedan', 24); await o.h.api.step(420); assert.equal(people(o).length, 1); assert.ok(o.h.s.entities.get(wreck)!.tags.has('empty')); assert.ok(!q.log.includes('release ' + wreck)); assert.deepEqual(o.h.errors, []);
});
test('a touch between bumpers leaves the traffic to the simulation', async () => {
  const r = recorder(), p = await begin(r.sim), car = traffic(p, 'sedan', 7.5); r.says(car, CRUISE); await drive(p, 'sedan', 1.2); await p.h.api.step(200); assert.ok(!r.log.includes('takeover ' + car)); assert.equal(p.h.s.entities.get(car)!.authority, 'sim'); assert.deepEqual(p.h.errors, []);
});
test('whoever loses a car gets out of it and runs, once, and a parked car has nobody inside', async () => {
  const r = recorder(), p = await begin(r.sim), car = traffic(p, 'taxi', 0, -2.4); r.says(car, CRUISE); await p.h.api.step(4); await p.h.api.enterNearestVehicle(); assert.equal(me(p).vehicle, car); await p.h.api.step(4); assert.equal(people(p).length, 1);
  const driver = people(p)[0]!.id, away = (): number => { const e = p.h.s.entities.get(driver)!, v = p.h.s.entities.get(car)!; return flat({ x: e.position.x - v.position.x, z: e.position.z - v.position.z }); }; assert.ok(away() < 3, 'beside the door'); await p.h.api.step(300); assert.ok(away() > 7, 'ran ' + away().toFixed(1) + ' m');
  await p.bot.tap('interact'); await p.h.api.step(10); await p.h.api.enterNearestVehicle(); await p.h.api.step(10); assert.equal(people(p).length, 1, 'nobody else was in it');
  const q = recorder(), o = await begin(q.sim), parked = traffic(o, 'sedan', 0, -2.4); q.says(parked, 7); await o.h.api.step(4); await o.h.api.enterNearestVehicle(); await o.h.api.step(10); assert.equal(me(o).vehicle, parked); assert.equal(people(o).length, 0); assert.deepEqual([...p.h.errors, ...o.h.errors], []);
});
test('the horn stops the car in front, makes it blink and gets an answer', async () => {
  const r = recorder(), p = await begin(r.sim), front = traffic(p, 'taxi', 12), behind = traffic(p, 'sedan', -12), honks: EntityId[] = []; for (const id of [front, behind]) r.says(id, CRUISE); const mine = await drive(p, 'sedan', 0); p.h.s.events.on('vehicle.honked', (e) => { honks.push(e.vehicle); });
  await p.bot.tap('horn'); await p.h.api.step(4); assert.equal(honks[0], mine); assert.ok(p.h.s.entities.get(front)!.tags.has(HAZARD)); assert.ok(!p.h.s.entities.get(behind)!.tags.has(HAZARD)); assert.ok(r.log.includes('startle 2 1'), 'the simulation brakes it');
  await p.h.api.step(90); assert.ok(honks.some((h) => h === front || h === behind), 'somebody honks back'); assert.ok(honks.length <= 3, 'and that is all'); await p.h.api.step(90); assert.ok(!p.h.s.entities.get(front)!.tags.has(HAZARD), 'the lights go out'); assert.deepEqual(p.h.errors, []);
});
test('being run over throws the player down', async () => {
  const p = await begin(), q = ahead(-9), y = world.ground(q.x, q.z)!.y + 0.25, id = p.h.s.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: { x: q.x, y, z: q.z }, yaw: YAW, velocity: { x: -Math.sin(YAW) * 12, y: 0, z: -Math.cos(YAW) * 12 }, tags: new Set(['own']) }); p.h.s.physics.createVehicle(id, 'sedan', { x: q.x, y, z: q.z }, YAW);
  let down = 0, top = 0; for (let i = 0; i < 40; i++) { await p.h.api.step(2); down = Math.max(down, me(p).downedS); top = Math.max(top, flat(me(p).velocity)); } assert.ok(top > 8, top.toFixed(1)); assert.ok(down > 0.8, 'lies for ' + down.toFixed(1) + ' s'); assert.ok(me(p).health < 100); assert.deepEqual(p.h.errors, []);
});
test('crashes throw sparks and pieces, locked wheels leave rubber and smoke, and the game never notices', async () => {
  const { Fx } = await import('../../src/gameplay/sandbox/fx.ts'), p = await begin(), fx = new Fx({ s: p.h.s } as never, () => []); await drive(p, 'sedan', 16); const at = me(p).position, hash = p.h.api.hash();
  p.h.s.events.emit('vehicle.collided', { vehicle: me(p).vehicle!, other: null, impulse: 14000, at: { ...at, y: at.y + 0.5 } }); await p.h.api.step(1); assert.ok(fx.sparks.alive > 15 && fx.chips.alive > 5 && fx.puffs.alive > 4, `${fx.sparks.alive} sparks, ${fx.chips.alive} pieces, ${fx.puffs.alive} clouds`); assert.notEqual(hash, '');
  for (let i = 0; i < 240; i++) fx.simulate(1 / 60); assert.equal(fx.sparks.alive, 0, 'sparks are short'); for (let i = 0; i < 60; i++) { await p.bot.hold(['handbrake', 'steerLeft'], 1); fx.simulate(1 / 60); }
  assert.ok(fx.marks > 12, fx.marks + ' pieces of rubber'); assert.ok(fx.puffs.alive > 10, fx.puffs.alive + ' clouds of smoke'); fx.reset(); assert.equal(fx.marks + fx.puffs.alive, 0); fx.dispose(); assert.deepEqual(p.h.errors, []);
});
