import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { Rig, TestWorldOptions } from './fixture.ts';
import type { Character } from '../../src/physics/character.ts';
import { rig, STILL, testWorld } from './fixture.ts';

const walker = async (o: TestWorldOptions = {}, at = { x: 0, y: 0.02, z: 0 }) => {
  const r = await rig(testWorld(o)), id = r.entities.playerId;
  const c = r.physics.createCharacter(id, at, 0) as Character, e = r.entities.get(id)!;
  r.step(20);
  return { r, c, e };
};
const flat = (r: Rig): number => { const v = r.physics.character(r.entities.playerId)!.velocity; return Math.hypot(v.x, v.z); };

test('moves within 3 ticks of input and stops from a sprint within 0.25 s', async (t) => {
  const { r, c, e } = await walker();
  const z = e.position.z; let start = 0;
  c.setInput({ ...STILL, moveZ: -1, sprint: true });
  while (e.position.z > z - 0.001 && start < 30) { r.step(); start++; }
  r.step(60);
  const top = flat(r); let stop = 0;
  c.setInput(STILL);
  while (flat(r) > 0.01 && stop < 100) { r.step(); stop++; }
  t.diagnostic(`start ${start} ticks, top ${top.toFixed(2)} m/s, stop ${stop} ticks = ${(stop / 60).toFixed(3)} s`);
  assert.ok(start <= 3); assert.ok(Math.abs(top - 7.2) < 0.05); assert.ok(stop / 60 <= 0.25);
  r.dispose();
});

test('stopping on ice takes at least twice as long', async (t) => {
  const { r, c, e } = await walker({ surface: () => 'ice' });
  c.setInput({ ...STILL, moveZ: -1 }); r.step(120); c.setInput(STILL);
  const v = flat(r), z = e.position.z; let n = 0;
  while (flat(r) > 0.01 && n < 600) { r.step(); n++; }
  t.diagnostic(`from ${v.toFixed(2)} m/s: ${n} ticks, ${(z - e.position.z).toFixed(2)} m`);
  assert.equal(c.surface, 'ice'); assert.ok(Math.abs(v / (n / 60) - 2.2) < 0.2);
  r.dispose();
});

test('jumps 1.25 m, with coyote time and a jump buffer', async (t) => {
  const { r, c, e } = await walker();
  const jump = (): number => { let top = 0; r.step(60, () => { top = Math.max(top, e.position.y); }); return top; };
  c.setInput({ ...STILL, jump: true }); const height = jump();
  assert.ok(Math.abs(height - 1.25) < 0.03, `height ${height}`);
  // Holding the key does not jump again.
  assert.ok(c.grounded); assert.ok(jump() < 0.02);
  // Buffer: press in the air and land within 0.12 s.
  c.setInput(STILL); r.step(); c.setInput({ ...STILL, jump: true }); r.step(); c.setInput(STILL);
  while (!(c.velocity.y < 0 && e.position.y < 0.45)) r.step();
  c.setInput({ ...STILL, jump: true }); r.step(); c.setInput(STILL); r.step(20);
  assert.ok(e.position.y > 0.5, `buffered jump reached ${e.position.y}`);
  // Coyote: walk off a platform and jump 4 ticks after leaving it; 10 ticks is too late.
  for (const [late, works] of [[4, true], [10, false]] as const) {
    r.physics.addStatic('ledge', { shape: 'box', half: { x: 2, y: 1, z: 2 } }, { x: 20, y: 1, z: 0 }, 0, 'stone');
    c.teleport({ x: 20, y: 2.02, z: 0 }, 0); c.setInput(STILL); r.step(5);
    c.setInput({ ...STILL, moveZ: -1 }); while (c.grounded) r.step(); r.step(late - 1);
    c.setInput({ ...STILL, moveZ: -1, jump: true }); r.step(2);
    assert.equal(c.velocity.y > 3, works, `${late} ticks after the edge`);
    r.physics.removeOwner('ledge');
  }
  t.diagnostic(`height ${height.toFixed(3)} m`);
  r.dispose();
});

test('climbs 0.35 m steps and 44 degree slopes, and refuses 0.5 m and 50 degrees', async (t) => {
  for (const [h, climbs] of [[0.15, true], [0.34, true], [0.5, false]] as const) {
    const { r, c, e } = await walker();
    r.physics.addStatic('step', { shape: 'box', half: { x: 5, y: h / 2, z: 5 } }, { x: 0, y: h / 2, z: -8 }, 0, 'stone');
    let slowest = 9, sink = 0;
    c.setInput({ ...STILL, moveZ: -1 }); r.step(20);
    r.step(70, () => { slowest = Math.min(slowest, flat(r)); sink = Math.max(sink, h - e.position.y); });
    t.diagnostic(`step ${h}: y ${e.position.y.toFixed(3)}, slowest ${slowest.toFixed(2)} m/s`);
    assert.equal(e.position.y > h - 0.03, climbs, `step ${h}`);
    if (climbs) assert.ok(slowest > 3.2, `speed fell to ${slowest} on a ${h} m step`);
    r.dispose();
  }
  for (const [deg, climbs] of [[20, true], [44, true], [50, false]] as const) {
    const { r, c, e } = await walker({ height: (_x, z) => Math.max(0, -z - 8) * Math.tan((deg * Math.PI) / 180) });
    c.setInput({ ...STILL, moveZ: -1 }); let air = 0; r.step(300, () => { if (!c.grounded) air++; });
    t.diagnostic(`${deg} degrees: y ${e.position.y.toFixed(2)} m after 5 s, ${air} ticks in the air`);
    assert.equal(e.position.y > 4, climbs, `${deg} degrees`);
    if (climbs) { c.setInput({ ...STILL, moveZ: 1, sprint: true }); air = 0; r.step(60, () => { if (!c.grounded) air++; }); assert.ok(air <= 6, `${air} ticks in the air going down`); }
    r.dispose();
  }
});

test('slides along walls and around corners without sticking', async (t) => {
  const { r, c, e } = await walker({ buildings: [{ x: 0, z: -20, w: 60, d: 20, h: 10 }] });
  for (const deg of [20, 45, 70]) {
    c.teleport({ x: -20, y: 0.02, z: -9 }, 0);
    const a = (deg * Math.PI) / 180;
    c.setInput({ ...STILL, moveX: Math.sin(a), moveZ: -Math.cos(a) }); r.step(30);
    const x = e.position.x; r.step(60);
    const share = (e.position.x - x) / (4.6 * Math.sin(a));
    t.diagnostic(`${deg} degrees off the wall normal: ${(share * 100).toFixed(0)}% of the speed along the wall`);
    assert.ok(share > 0.85, `${deg}: ${share}`); assert.ok(e.position.z > -10, 'stays outside');
  }
  r.dispose();
});

test('never passes through walls, even thin ones at launch speed', async () => {
  const { r, c, e } = await walker();
  r.physics.addStatic('wall', { shape: 'box', half: { x: 20, y: 5, z: 0.02 } }, { x: 0, y: 5, z: -10 }, 0, 'stone');
  for (let k = 0; k < 30; k++) {
    c.teleport({ x: -10 + k * 0.7, y: 0.02, z: -4 - k * 0.1 }, 0);
    r.physics.impulse(r.entities.playerId, { x: 0, y: 70 * 2, z: -70 * (10 + k * 3) });
    c.setInput({ ...STILL, moveZ: -1, sprint: true }); r.step(40);
    assert.ok(e.position.z > -10, `run ${k} ended at ${e.position.z}`);
  }
  r.dispose();
});

test('pushes light objects and is stopped by heavy ones', async (t) => {
  const { r, c, e } = await walker();
  const moved: number[] = [];
  for (const mass of [8, 40, 900]) {
    const id = r.entities.spawn(EntityKind.Prop, { position: { x: 0, y: 0.5, z: -4 }, archetype: 'box' });
    r.physics.addDynamic(id, { shape: 'box', half: { x: 0.4, y: 0.5, z: 0.4 } }, { x: 0, y: 0.5, z: -4 }, mass, 'stone');
    c.teleport({ x: 0, y: 0.02, z: 0 }, 0); c.setInput(STILL); r.step(20);
    c.setInput({ ...STILL, moveZ: -1 }); r.step(120);
    moved.push(-4 - r.entities.get(id)!.position.z);
    r.physics.remove(id); r.entities.despawn(id);
  }
  t.diagnostic(`8 kg ${moved[0].toFixed(2)} m, 40 kg ${moved[1].toFixed(2)} m, 900 kg ${moved[2].toFixed(2)} m; walker at ${e.position.z.toFixed(2)}`);
  assert.ok(moved[0] > 2); assert.ok(moved[1] > 0.8); assert.ok(moved[2] < 0.1);
  r.dispose();
});

test('sprints for 8 s, recovers in 4 s, turns at 720 degrees per second', async (t) => {
  const { r, c, e } = await walker({ size: 300 });
  c.setInput({ ...STILL, moveZ: -1, sprint: true }); let n = 0; while (c.stamina > 0 && n < 900) { r.step(); n++; }
  assert.ok(Math.abs(n / 60 - 8) < 0.05, `${n} ticks`);
  c.setInput(STILL); let k = 0; while (c.stamina < 1 && k < 900) { r.step(); k++; }
  assert.ok(Math.abs(k / 60 - 4) < 0.05, `${k} ticks`);
  const yaw = e.yaw; c.setInput({ ...STILL, moveX: -1 }); r.step(5);
  t.diagnostic(`turned ${(((e.yaw - yaw) * 180) / Math.PI).toFixed(1)} degrees in 5 ticks`);
  assert.ok(Math.abs(e.yaw - yaw - Math.PI / 3) < 0.02);
  r.dispose();
});

test('crouches under a low ceiling and stands up only when there is room', async () => {
  const { r, c, e } = await walker();
  r.physics.addStatic('roof', { shape: 'box', half: { x: 3, y: 0.2, z: 3 } }, { x: 0, y: 1.5, z: -6 }, 0, 'stone');
  c.setInput({ ...STILL, moveZ: -1 }); r.step(120); assert.ok(e.position.z > -3.1, 'standing does not fit');
  c.setInput({ ...STILL, moveZ: -1, crouch: true }); r.step(90); assert.ok(e.position.z < -3.5, 'crouched fits');
  c.setInput(STILL); r.step(10); assert.ok(!c.fits({ ...e.position }), 'still under the roof');
  c.setInput({ ...STILL, moveZ: -1 }); r.step(300); assert.ok(e.position.z < -9, 'walks out crouched');
  r.dispose();
});

test('every profile reaches its own speed and jump height', async (t) => {
  for (const [p, top, jump] of [['tiger', 19, 3.2], ['skate', 11, 0.6], ['chair', 5.2, 0.35]] as const) {
    const { r, c, e } = await walker({ size: 300, surface: () => (p === 'skate' ? 'ice' : 'asphalt') }, { x: 0, y: 0.02, z: 250 });
    c.setProfile(p); r.step(5);
    c.setInput({ ...STILL, moveZ: -1, sprint: true }); r.step(240); const v = flat(r);
    c.setInput({ ...STILL, moveZ: -1, jump: true }); let h = 0; r.step(70, () => { h = Math.max(h, e.position.y); });
    t.diagnostic(`${p}: ${v.toFixed(2)} m/s, ${h.toFixed(2)} m`);
    assert.ok(Math.abs(v - top) < 0.3); assert.ok(Math.abs(h - jump) < 0.05);
    r.dispose();
  }
});
