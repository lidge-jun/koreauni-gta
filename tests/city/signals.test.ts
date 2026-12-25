/** The lamps of the traffic lights: what they show, when they change, and that they agree with the cars and people of the simulation. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group } from 'three/webgpu';
import { buildChunk, chunkRange } from '../../src/city/chunk.ts';
import { signalsOf } from '../../src/city/props/furniture.ts';
import type { Signal } from '../../src/city/props/furniture.ts';
import { ALL_RED_S, AMBER_S, BLINK_S, lightsAt, SignalPlan } from '../../src/city/props/signal_phase.ts';
import type { Control } from '../../src/city/props/signal_phase.ts';
import { signalsIn } from '../../src/city/props/signal_place.ts';
import { Lit, litAt, SignalLamps } from '../../src/city/props/signals.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { Behaviour } from '../../src/actors/agents.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../src/contracts/sim.ts';
import { harness } from '../gameplay/harness.ts';
import { world } from '../world/load.ts';
import { loadFonts, loadIndex } from './helpers.ts';

const ix = loadIndex(), plan = new SignalPlan(world.nav), range = chunkRange(ix), poles: Signal[] = [];
for (let x = range.x0; x <= range.x1; x++) for (let z = range.z0; z <= range.z1; z++) poles.push(...signalsOf(ix, x + '_' + z));
const S = (s: number): number => Math.round(s * 60);

test('a junction runs through green, amber and red, and people walk only while cars stand', () => {
  const c: Control = { signal: 0, cycle: 60, offset: 0, walk: 1 }, at = (s: number) => lightsAt(c, S(s)); // cars 0 to 30 s, people 30 to 60 s
  assert.deepEqual([0, 25, 30 - ALL_RED_S - AMBER_S + 0.1, 30 - ALL_RED_S + 0.1, 31, 59].map((s) => at(s).car), ['green', 'green', 'amber', 'red', 'red', 'red']);
  assert.deepEqual([0, 29.9, 30, 60 - ALL_RED_S - BLINK_S + 0.1, 60 - ALL_RED_S + 0.1, 60].map((s) => at(s).walk), ['red', 'red', 'green', 'blink', 'red', 'red']);
  for (let t = 0; t < S(180); t += 7) for (const offset of [0, 17, 41]) for (const walk of [0, 1] as const) { const l = lightsAt({ ...c, offset, walk }, t); assert.ok(l.walk === 'red' || l.car === 'red', 'people walk in front of moving cars at ' + t); }
  assert.equal(lightsAt({ ...c, offset: 13 }, S(17)).car, lightsAt(c, S(30)).car); assert.deepEqual(lightsAt(null, 5), { car: 'flash', walk: 'off', walkS: 0 });
});
test('lamps follow the lights: one colour at a time, the arrow with the green light, blinking where it has to', () => {
  const c: Control = { signal: 0, cycle: 60, offset: 0, walk: 1 };
  assert.equal(litAt(c, true, S(5)), Lit.Stop | Lit.Green | Lit.Arrow); assert.equal(litAt(c, false, S(5)), Lit.Stop); assert.equal(litAt(c, true, S(27)), Lit.Stop | Lit.Amber); assert.equal(litAt(c, true, S(35)), Lit.Walk | Lit.Red);
  const blink = [0, 30].map((k) => litAt(c, true, S(52) + k)); assert.deepEqual(blink.sort((a, b) => a - b), [Lit.Red, Lit.Red | Lit.Walk]); assert.deepEqual([0, 30].map((k) => litAt(null, true, k)), [Lit.Amber, 0]);
});
test('main crossings near a signal of the simulation are controlled, and both poles of a crossing show people the same', () => {
  const middle = (s: (typeof poles)[number]): [number, number] => [s.x + s.nx * (s.half + 0.62) - s.dx * 3.1, s.z + s.nz * (s.half + 0.62) - s.dz * 3.1], controls = poles.map((s) => plan.at(...middle(s), s.dx, s.dz)), n = controls.filter(Boolean).length;
  assert.ok(n >= 55, n + ' of ' + poles.length + ' poles have a signal'); assert.ok(new Set(controls.filter(Boolean).map((c) => c!.signal)).size >= 10);
  poles.forEach((s, i) => { const [x, z] = middle(s); poles.forEach((q, k) => { if (k <= i) return; const [a, b] = middle(q); if (Math.hypot(a - x, b - z) < 0.5 && Math.abs(s.dx * q.dx + s.dz * q.dz) > 0.99) assert.deepEqual(controls[i], controls[k], 'at ' + x.toFixed(0) + ', ' + z.toFixed(0)); }); });
  // The crossing in front of the main gate is one of them.
  assert.ok(plan.at(50, -5, ...(((s) => [s.dx, s.dz]) as (s: (typeof poles)[number]) => [number, number])(poles.reduce((p, q) => (Math.hypot(q.x - 50, q.z + 5) < Math.hypot(p.x - 50, p.z + 5) ? q : p)))));
});
test('lamps for cars change only where the simulation holds cars in that direction, never green while people walk', () => {
  const mast = (x: number, z: number, dx: number, dz: number) => plan.cars(x, z, dx, dz); let held = 0; for (const s of poles) { if (!s.mast) continue; const x = s.x + s.nx * (s.half + 0.62) - s.dx * 3.1, z = s.z + s.nz * (s.half + 0.62) - s.dz * 3.1, c = mast(x, z, s.dx, s.dz), p = plan.at(x, z, s.dx, s.dz); if (!c) continue; held++; assert.ok(p && p.walk === c.walk && p.cycle === c.cycle, 'cars and people disagree at ' + x.toFixed(0) + ', ' + z.toFixed(0)); }
  assert.ok(held >= 12, held + ' heads for cars change');
  // No phase in this direction, and a signal in the middle of a road where nobody stops: amber blinks. The other direction at the main gate has a phase.
  assert.equal(mast(211, -148, -0.24, -0.97), null); assert.equal(mast(-607, 221, -1, 0.01), null); assert.equal(mast(197, -316, 0, -1), null); assert.ok(mast(50, -5, -0.63, 0.78)); assert.equal(mast(50, -5, 0.63, -0.78), null); assert.equal(litAt(plan.at(50, -5, 0.63, -0.78), true, 0, null) & (Lit.Red | Lit.Green), 0);
});
test('cars of the running simulation that go straight on pass their lamp on green', async () => {
  const h = await harness({ live: true }), { s } = h, head = poles.filter((q) => q.mast).map((q) => ({ x: q.x + q.nx * (q.half + 0.62) - q.dx * 3.1, z: q.z + q.nz * (q.half + 0.62) - q.dz * 3.1, q })).filter((q) => Math.hypot(q.x + 400, q.z - 663) < 3 && q.q.dz < 0)[0], c = plan.cars(head.x, head.z, head.q.dx, head.q.dz)!; assert.ok(c);
  await h.api.start({ save: null }); s.sim.setDensity(90, 0); await h.api.teleport({ x: head.q.x, z: head.q.z }); const last = new Map<number, { along: number; far: boolean }>(), count = { red: 0, amber: 0, green: 0, flash: 0 };
  for (let i = 0; i < 60 * 180; i++) {
    h.loop.runTicks(1); if (i % 30 === 0) h.loop.runFrame(1 / 60, 1); const u = s.sim.currU32, f = s.sim.currF32;
    for (let slot = 0; slot < s.sim.capacity; slot++) {
      const o = slot * AGENT_WORDS; if (!(u[o + AgentWord.flags] & AgentFlag.Active) || u[o + AgentWord.id] >>> 28 !== EntityKind.Vehicle) continue; const x = f[o] - head.x, z = f[o + 2] - head.z, along = x * head.q.dx + z * head.q.dz, side = Math.abs(x * head.q.dz - z * head.q.dx), old = last.get(slot);
      if (side > head.q.half || Math.abs(along) > 30) { last.delete(slot); continue; } // Whoever comes out of a side street was never on this line 20 m before.
      const far = (old?.far ?? false) || along < -20; last.set(slot, { along, far }); if (old && old.along < 0 && along >= 0 && far) count[lightsAt(c, h.loop.tick).car]++;
    }
  }
  assert.ok(count.green >= 8, JSON.stringify(count)); assert.ok(count.red <= count.green * 0.15, JSON.stringify(count)); assert.deepEqual(h.errors, []);
});
test('poles arrive with their chunk, their lenses are dark there, and one mesh lights them', () => {
  const fonts = loadFonts(), near = buildChunk(ix, 0, -1, 0, fonts), far = buildChunk(ix, 0, -1, 1, fonts), list = signalsIn(near.placements); assert.equal(list.length, signalsOf(ix, '0_-1').length); assert.ok(list.length > 0); assert.deepEqual(signalsIn(far.placements), list);
  const root = new Group(), lamps = new SignalLamps(root, plan), g = () => lamps.mesh.geometry, shown = (): string => [...(g().index!.array as Uint32Array).subarray(0, g().drawRange.count)].join(); lamps.set('0_-1', near.placements); const seen = new Set<string>();
  for (let t = 0; t < 60 * 90; t += 15) { lamps.update(t, 0); assert.ok(g().drawRange.count <= g().index!.count); seen.add(shown()); } assert.equal(root.children.length, 1); assert.equal(lamps.count, list.length); assert.ok(seen.size >= 6, seen.size + ' pictures');
  // Every lamp hangs on its pole and in front of it.
  const p = g().getAttribute('position'); for (let i = 0; i < p.count; i++) assert.ok(list.some(([x, y, z]) => Math.hypot(p.getX(i) - x, p.getZ(i) - z) < 7 && p.getY(i) - y > 2.4 && p.getY(i) - y < 6.2)); lamps.set('0_-1', null); lamps.update(0, 0); assert.equal(lamps.mesh.visible, false); assert.equal(lamps.count, 0);
});
test('people of the running simulation step onto a crossing only while its lamp shows the green man', async () => {
  const h = await harness({ live: true }), { s } = h, { nav } = world; await h.api.start({ save: null }); s.sim.setDensity(80, 260); await h.api.teleport({ x: -100, z: 196 }); const before = new Map<number, number>(); let entered = 0;
  for (let i = 0; i < 60 * 60; i++) {
    // People appear around the camera, which moves with the pictures.
    h.loop.runTicks(1); if (i % 30 === 0) h.loop.runFrame(1 / 60, 1); const u = s.sim.currU32, f = s.sim.currF32;
    for (let slot = 0; slot < s.sim.capacity; slot++) {
      const o = slot * AGENT_WORDS; if (!(u[o + AgentWord.flags] & AgentFlag.Active) || u[o + AgentWord.id] >>> 28 !== EntityKind.Ped) continue; const state = u[o + AgentWord.state] & 255, edge = u[o + AgentWord.state] >>> 8, old = before.get(slot); before.set(slot, state);
      if (state !== Behaviour.Cross || old === undefined || old === state || old === Behaviour.Flee) continue; const flags = nav.edgesU[edge * 8 + 5]; if (!(flags & NavEdgeFlag.Crossing) || !(flags & (NavEdgeFlag.PhaseA | NavEdgeFlag.PhaseB))) continue;
      const a = nav.edgesU[edge * 8] * 8, b = nav.edgesU[edge * 8 + 1] * 8, z = plan.zebras.find((q) => Math.hypot(q.ax - nav.nodesF[a], q.az - nav.nodesF[a + 2]) + Math.hypot(q.bx - nav.nodesF[b], q.bz - nav.nodesF[b + 2]) < 0.01 || Math.hypot(q.bx - nav.nodesF[a], q.bz - nav.nodesF[a + 2]) + Math.hypot(q.ax - nav.nodesF[b], q.az - nav.nodesF[b + 2]) < 0.01); if (!z) continue;
      const l = lightsAt(z.control, h.loop.tick); entered++; assert.ok(l.walk === 'green' || l.walk === 'blink', 'somebody walks at ' + l.walk + ', ' + f[o].toFixed(0) + ', ' + f[o + 2].toFixed(0) + ' in tick ' + h.loop.tick);
    }
  }
  assert.ok(entered >= 15, entered + ' people crossed'); assert.deepEqual(h.errors, []);
});
