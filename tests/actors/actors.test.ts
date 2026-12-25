import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createEntityStore } from '../../src/app/entities.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../src/contracts/sim.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import { Agents, readAgent } from '../../src/actors/agents.ts';
import type { Visual } from '../../src/actors/agents.ts';
import { Footing } from '../../src/actors/footing.ts';
import { createPerson, resetPerson } from '../../src/actors/person.ts';
import { selectLevel } from '../../src/actors/lod.ts';
import { PERSON_LEVELS } from '../../src/actors/crowd.ts';
import { difference, drawLook, drawUnlike } from '../../src/actors/looks.ts';
import type { Look } from '../../src/actors/looks.ts';
import { chooseModel } from '../../src/actors/registry.ts';
import { readNav } from '../../src/world/nav.ts';
import { createStandIn } from './stand_in_sim.ts';

const pose = () => ({ position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 });
const buffers = (n: number) => { const prev = new Float32Array(n * AGENT_WORDS), curr = new Float32Array(n * AGENT_WORDS); return { prev, curr, pu: new Uint32Array(prev.buffer), cu: new Uint32Array(curr.buffer) }; };
const write = (f: Float32Array, u: Uint32Array, slot: number, id: number, v: { x: number; z?: number; yaw?: number; vx?: number; flags?: number; arch?: number }): void => { const o = slot * AGENT_WORDS; f[o] = v.x; f[o + 1] = 1; f[o + 2] = v.z ?? 0; f[o + 3] = v.yaw ?? 0; f[o + 4] = v.vx ?? 0; u[o + AgentWord.id] = id; u[o + AgentWord.archetype] = (v.arch ?? ARCHETYPES.studentA.index) | (77 << 16); u[o + AgentWord.flags] = v.flags ?? AgentFlag.Active; };
const simOf = (b: ReturnType<typeof buffers>, n: number): SimPort => ({ capacity: n, prevF32: b.prev, currF32: b.curr, currU32: b.cu } as unknown as SimPort);

test('a record is read between two ticks, the short way round', () => {
  const b = buffers(2), id = makeEntityId(EntityKind.Ped, 1, 1), p = pose(); write(b.prev, b.pu, 1, id, { x: 1, yaw: 3.1 }); write(b.curr, b.cu, 1, id, { x: 2, yaw: -3.1 });
  assert.equal(readAgent(b.prev, b.curr, b.pu, b.cu, 0, 0.5, p), false, 'an empty slot is not drawn');
  assert.ok(readAgent(b.prev, b.curr, b.pu, b.cu, 1, 0.25, p)); assert.ok(Math.abs(p.position.x - 1.25) < 1e-6); assert.ok(Math.abs(Math.cos(p.yaw) - Math.cos(3.1 + 0.25 * (2 * Math.PI - 6.2))) < 1e-5 && Math.abs(p.yaw) > 3.09);
});
test('a slot that changed hands and a teleport are not smeared', () => {
  const b = buffers(1), p = pose(); write(b.prev, b.pu, 0, makeEntityId(EntityKind.Ped, 1, 0), { x: 0 }); write(b.curr, b.cu, 0, makeEntityId(EntityKind.Ped, 2, 0), { x: 3 }); readAgent(b.prev, b.curr, b.pu, b.cu, 0, 0.5, p); assert.equal(p.position.x, 3);
  write(b.prev, b.pu, 0, 9, { x: 0 }); write(b.curr, b.cu, 0, 9, { x: 50 }); readAgent(b.prev, b.curr, b.pu, b.cu, 0, 0.1, p); assert.equal(p.position.x, 50);
});
test('taking a vehicle over from the simulation does not make the picture jump', () => {
  const b = buffers(1), store = createEntityStore(), id = makeEntityId(EntityKind.Vehicle, 1, 0), agents = new Agents(), sim = simOf(b, 1), dt = 1 / 60; let x = 0, largest = 0, last = NaN;
  store.adopt(id, { archetype: 'sedan', position: { x: 0, y: 1, z: 0 } });
  for (let t = 0; t < 120; t++) {
    b.prev.set(b.curr); store.beginTick(); x += 8 * dt; const free = t >= 60; write(b.curr, b.cu, 0, id, { x, vx: 8, yaw: -Math.PI / 2, arch: ARCHETYPES.sedan.index, flags: AgentFlag.Active | (free ? AgentFlag.Physics : 0) }); if (t === 0) { b.prev.set(b.curr); }
    if (t === 60) store.setAuthority(id, 'physics');
    // Physics starts 12 cm away from where the simulation had it, as a suspension settling would.
    store.mutate(id, free ? 'physics' : 'sim', (e) => { e.position.x = x + (free ? 0.12 : 0); e.yaw = -Math.PI / 2; e.velocity.x = 8; });
    agents.update(sim, store, 1, dt); const v = agents.get(id)!; if (t > 1) largest = Math.max(largest, Math.abs(v.x - last - 8 * dt)); last = v.x;
  }
  assert.ok(largest < 0.03, 'largest step beyond the normal motion ' + largest.toFixed(3) + ' m'); assert.ok(Math.abs(last - x - 0.12) < 0.005, 'the picture ends where physics is'); assert.equal(agents.count, 1);
});
test('visuals are reused and leave when the slot empties', () => {
  const b = buffers(1), store = createEntityStore(), agents = new Agents(), log: string[] = []; agents.onEnter = (v) => { log.push('in ' + v.id); }; agents.onLeave = (v) => { log.push('out ' + v.id); };
  write(b.curr, b.cu, 0, 5, { x: 1 }); agents.update(simOf(b, 1), store, 1, 0.016); const first = agents.list[0]; b.cu[AgentWord.flags] = 0; agents.update(simOf(b, 1), store, 1, 0.016); write(b.curr, b.cu, 0, 6, { x: 9 }); agents.update(simOf(b, 1), store, 1, 0.016); assert.equal(agents.list[0], first); assert.deepEqual(log, ['in 5', 'out 5', 'in 6']); assert.equal(agents.list[0]!.moved, 0);
});
test('levels follow the distance and do not flicker at a border', () => {
  const l = PERSON_LEVELS; assert.deepEqual([2, 8, 20, 80, 400].map((d) => selectLevel(d, -1, l)), [0, 1, 2, 3, -1]); let level = 0, changes = 0; for (let i = 0; i < 400; i++) { const n = selectLevel(l.far[0]! + 0.5 * Math.sin(i * 0.9), level, l); if (n !== level) changes++; level = n; } assert.ok(changes <= 1, String(changes));
  assert.equal(selectLevel(l.far[0]! * 1.5, 0, l, 2), 0, 'a longer lens keeps the finer level'); for (let d = 0.5; d < 250; d += 0.5) { const n = selectLevel(d, -1, l); assert.ok(n >= selectLevel(Math.max(0.1, d - 0.5), -1, l)); }
});
test('people who stand close together differ in clothes, hair and belongings', () => {
  let least = 6, seed = 0.17; for (let g = 0; g < 200; g++) { const group: Look[] = []; for (let i = 0; i < 9; i++) { seed = (seed * 7.137 + 0.391) % 1; group.push(drawUnlike(['studentA', 'studentB', 'resident'][i % 3]!, seed, group, group.length)); } for (let i = 0; i < 9; i++) for (let k = 0; k < i; k++) least = Math.min(least, difference(group[i]!, group[k]!)); } assert.ok(least >= 2, 'the most similar pair differs in ' + least + ' traits');
  const kinds = new Set(Array.from({ length: 400 }, (_, i) => { const l = drawLook('studentA', i / 400); return [l.top, l.bottom, l.shoes, l.hair, l.bag, ...l.dye].join(); })); assert.ok(kinds.size > 395); assert.deepEqual(drawLook('resident', 0.5), drawLook('resident', 0.5));
});
test('a missing model falls back to the nearest one and says so', () => {
  const has = (list: string[]) => ({ has: (id: string) => list.includes(id) }); assert.equal(chooseModel('taxi', has(['vehicles.sedan']))!.borrowed, true); const own = chooseModel('sedan', has(['vehicles.sedan', 'vehicle.sedan']))!; assert.equal(own.asset, 'vehicle.sedan'); assert.equal(own.borrowed, false); assert.equal(chooseModel('kickboard', has(['vehicle.sedan', 'vehicle.scooter']))!.key, 'scooter'); assert.equal(chooseModel('sedan', has([])), null);
});
test('people step onto a kerb the simulation does not know, and ignore cars and benches', () => {
  let kind: 'kerb' | 'car' | 'bench' = 'kerb', rays = 0; const footing = new Footing({ physics: { raycast: (o: { x: number; y: number; z: number }) => { rays++; const y = o.x > 0 ? { kerb: 0.15, car: 0.2, bench: 0.45 }[kind] : 0; return { point: { x: o.x, y, z: o.z }, normal: { x: 0, y: 1, z: 0 }, distance: o.y - y, entity: kind === 'car' && o.x > 0 ? 7 : null, surface: 'sidewalk' } as never; } } });
  const p = createPerson(), v = { id: 3, x: -1, y: 0, z: 0, yaw: -Math.PI / 2, speed: 1.4, distance: 5, fromSim: true } as unknown as Visual, dt = 1 / 60; let last = 0, step = 0; resetPerson(p, 0.5, 0.5);
  for (let i = 0; i < 90; i++) { v.x += 1.4 * dt; const y = footing.lift(p, v, dt); step = Math.max(step, Math.abs(y - last)); last = y; } assert.ok(Math.abs(last - 0.15) < 0.005, String(last)); assert.ok(step < 0.04, 'largest rise in one frame ' + step); assert.ok(rays < 16, rays + ' rays in 1.5 s');
  for (const k of ['car', 'bench'] as const) { kind = k; for (let i = 0; i < 60; i++) last = footing.lift(p, v, dt); assert.ok(Math.abs(last - 0.15) < 0.005, k + ' ' + last); } v.fromSim = false; for (let i = 0; i < 60; i++) last = footing.lift(p, v, dt); assert.ok(Math.abs(last) < 0.001, 'physics knows its own height');
});
test('the stand-in simulation keeps to the documented layout', () => {
  const file = readFileSync(new URL('../../public/data/nav.bin', import.meta.url)), nav = readNav(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), sim = createStandIn(nav, 280, 3); sim.setDensity(80, 200); let jump = 0; const focus = { x: -415, z: 408 };
  for (let t = 0; t < 1200; t++) { sim.step(1 / 60, focus, 0); for (let i = 0; i < 280; i++) { const o = i * AGENT_WORDS; if (sim.currU32[o + AgentWord.flags] === 0) continue; for (let k = 0; k < 12; k++) assert.ok(Number.isFinite(sim.currF32[o + k])); if (new Uint32Array(sim.prevF32.buffer)[o + AgentWord.id] === sim.currU32[o + AgentWord.id]) jump = Math.max(jump, Math.hypot(sim.currF32[o]! - sim.prevF32[o]!, sim.currF32[o + 2]! - sim.prevF32[o + 2]!)); } }
  let cars = 0, people = 0; for (let i = 0; i < 280; i++) if (sim.currU32[i * AGENT_WORDS + AgentWord.flags]) { if ((sim.currU32[i * AGENT_WORDS + AgentWord.id]! >>> 28) === EntityKind.Vehicle) cars++; else people++; } assert.ok(people > 180 && cars > 40, cars + ' vehicles, ' + people + ' people'); assert.ok(jump < 0.4, 'largest step ' + jump); void (0 as unknown as EntityId);
});
