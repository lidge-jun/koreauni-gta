/** Weight on foot and behind the wheel: planted turns, slides, heavy landings, drifts and rammed cars that keep sliding. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { Character } from '../../src/physics/character.ts';
import { CHARACTER_PROFILES, RUNNER } from '../../src/physics/profiles.ts';
import { COAST, rig, STILL, testWorld } from './fixture.ts';
import type { Rig } from './fixture.ts';

const flat = (v: { x: number; z: number }): number => Math.hypot(v.x, v.z), wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a)), NORTH = { ...STILL, moveZ: -1, sprint: true }, SOUTH = { ...STILL, moveZ: 1, sprint: true };
const walker = (r: Rig, p: { x: number; y: number; z: number }, yaw: number) => r.physics.createCharacter(r.entities.spawn(EntityKind.Player, { archetype: 'player', position: { ...p }, yaw }), p, yaw) as Character;
const runner = async () => { const r = await rig(testWorld()), c = walker(r, { x: 0, y: 0.02, z: 0 }, 0); c.setInput(NORTH); r.step(60); return { r, c }; };

test('a sprint builds up: quick first steps, longer last ones', async () => {
  const r = await rig(testWorld()), c = walker(r, { x: 0, y: 0.02, z: 0 }, 0); r.step(5); c.setInput(NORTH); let walk = 0, full = 0; r.step(60, (i) => { const v = flat(c.velocity); if (!walk && v >= CHARACTER_PROFILES.foot.walk - 0.05) walk = i + 1; if (!full && v >= CHARACTER_PROFILES.foot.sprint - 0.05) full = i + 1; });
  assert.ok(walk > 0 && walk <= 12, walk + ' ticks to walking speed'); assert.ok(full - walk > walk * 0.7 && full <= 26, full + ' ticks to a sprint');
});
test('turning back at a sprint plants the feet, skids and then whips round', async () => {
  const { r, c } = await runner(), z0 = c.position().z; assert.ok(flat(c.velocity) > 7); c.setInput(SOUTH); let skid = 0, far = 0, yawAtStop: number | null = null, back = 0;
  r.step(60, (i) => { if (c.feel.state === 'slide') skid++; far = Math.min(far, c.position().z - z0); if (yawAtStop === null && c.velocity.z >= 0) yawAtStop = c.yaw; if (!back && c.velocity.z > CHARACTER_PROFILES.foot.walk) back = i + 1; });
  assert.ok(skid >= 8 && skid <= 22, skid + ' ticks of skidding'); assert.ok(far < -0.5 && far > -1.6, 'carried on for ' + (-far).toFixed(2) + ' m'); assert.ok(Math.abs(wrap(yawAtStop!)) < 1.6, 'the body follows after the feet'); assert.ok(Math.abs(wrap(c.yaw - Math.PI)) < 0.05); assert.ok(back > 0 && back <= 30, 'away again after ' + back + ' ticks'); assert.equal(c.feel.state, 'ground');
});
test('a gentle bend and a walk never skid', async () => {
  const { r, c } = await runner(); let skid = 0; const count = (): void => { if (c.feel.state === 'slide') skid++; }; c.setInput({ ...NORTH, moveX: 1, moveZ: -1 }); r.step(30, count); c.setInput({ ...STILL, moveZ: -1 }); r.step(60); c.setInput({ ...STILL, moveZ: 1 }); r.step(40, count); assert.equal(skid, 0);
});
test('crouching at a run slides under things and ends in a crouch; standing still it only crouches', async () => {
  const { r, c } = await runner(), z0 = c.position().z; c.setInput({ ...NORTH, crouch: true }); r.step(1); assert.ok(flat(c.velocity) > 7.2, 'a kick to begin with'); let ticks = 1; r.step(90, () => { if (c.feel.state === 'slide' && c.feel.tip === 1) ticks++; });
  assert.ok(ticks > 30 && ticks < 60, ticks + ' ticks'); assert.ok(z0 - c.position().z > 4, 'metres: ' + (z0 - c.position().z).toFixed(1)); assert.ok(flat(c.velocity) <= CHARACTER_PROFILES.foot.crouch + 0.05); c.setInput(STILL); r.step(40); c.setInput({ ...STILL, crouch: true }); r.step(10, () => { assert.equal(c.feel.state, 'ground'); });
  // Out of a slide into a jump.
  c.setInput(NORTH); r.step(90); c.setInput({ ...NORTH, crouch: true }); r.step(8); c.setInput({ ...NORTH, crouch: true, jump: true }); r.step(4); assert.equal(c.feel.state, 'air'); assert.ok(flat(c.velocity) > 6);
});
test('a fall from three metres costs speed for a moment, an ordinary jump does not', async () => {
  const drop = async (y: number): Promise<number> => { const r = await rig(testWorld()), c = walker(r, { x: 0, y: 0.02, z: 0 }, 0); c.setInput(NORTH); r.step(60); c.teleport({ x: 0, y, z: 0 }, 0); c.impulse({ x: 0, y: 0, z: -7.2 * 70 }); let low = 9, on = 0; r.step(150, () => { if (c.grounded) { on++; if (on < 20) low = Math.min(low, flat(c.velocity)); } }); return low; };
  const heavy = await drop(3), light = await drop(1); assert.ok(heavy < 5, heavy.toFixed(1)); assert.ok(light > 5.8, light.toFixed(1)); assert.ok(RUNNER.heavyFrom > 7.5);
});
test('a car leaves a drift faster than it would leave the same bend without one', async () => {
  const run = async (slide: boolean): Promise<number> => { const r = await rig(testWorld()), id = r.vehicle('sedan', { x: 0, y: 0.05, z: 0 }, 0), v = r.physics.vehicle(id)!; v.body.setLinvel({ x: 0, y: 0, z: -14 }, true); r.step(20, () => { v.setInput({ ...COAST, throttle: 0.5 }); }); r.step(28, () => { v.setInput({ ...COAST, steer: 0.8, handbrake: slide, throttle: 0.4 }); }); r.step(20, () => { v.setInput({ ...COAST, throttle: 1 }); }); const a = flat(v.body.linvel()); r.step(24, () => { v.setInput({ ...COAST, throttle: 1 }); }); return flat(v.body.linvel()) - a; };
  const drift = await run(true), plain = await run(false); assert.ok(drift > plain, `${drift.toFixed(2)} against ${plain.toFixed(2)} m/s`);
});
