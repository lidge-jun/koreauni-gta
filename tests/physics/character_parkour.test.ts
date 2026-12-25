/** What a body on foot does beyond walking: vaults, blows against walls, charges, the blink of a hit, and stairs without sinking in. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import { SLAM, VAULT, athleteOf } from '../../src/physics/character.ts';
import type { Character } from '../../src/physics/character.ts';
import { rig, STILL, testWorld } from './fixture.ts';
import type { Rig, TestWorldOptions } from './fixture.ts';

const RUN = { ...STILL, moveZ: -1, sprint: true }, FACE = -9;
const runner = async (o: TestWorldOptions = {}) => { const r = await rig(testWorld(o)), c = r.physics.createCharacter(r.entities.playerId, { x: 0, y: 0.02, z: 0 }, 0) as Character, e = r.entities.get(r.entities.playerId)!; r.step(10); return { r, c, e }; };
const flat = (c: Character): number => Math.hypot(c.velocity.x, c.velocity.z);
/** A wall across the way with its face at FACE. */
const wall = (r: Rig, height: number, deep: number, y = 0, face = FACE): void => { r.physics.addStatic('wall', { shape: 'box', half: { x: 4, y: height / 2, z: deep / 2 } }, { x: 0, y: y + height / 2, z: face - deep / 2 }, 0, 'stone'); };
/** Runs up to a distance from the wall and presses jump once. */
const leap = (r: Rig, c: Character, e: { position: { z: number } }, gap = 0.9, input = RUN): void => { c.setInput(input); for (let i = 0; i < 400 && e.position.z > FACE + 0.28 + gap; i++) r.step(); c.setInput({ ...input, jump: true }); r.step(); c.setInput(input); };

test('a run with jump goes over anything between 0.45 and 1.25 m in one go and keeps its speed', async (t) => {
  for (const [height, deep] of [[0.45, 0.3], [0.7, 0.45], [1, 0.05], [1.25, 0.3]] as const) for (const gap of [0.3, 0.9, 1.3]) {
    const { r, c, e } = await runner(); wall(r, height, deep); leap(r, c, e, gap); assert.ok(c.vault, height + ' m from ' + gap + ' m'); assert.ok(Math.abs(c.vault.height - height) < 0.03); assert.equal(c.vault.onto, false);
    let ticks = 0, top = 0, slow = 9; while (c.vault && ticks < 60) { r.step(); ticks++; top = Math.max(top, e.position.y); if (c.vault) assert.equal(c.feel.state, 'air'); } r.step(30, () => { slow = Math.min(slow, flat(c)); });
    t.diagnostic(height + ' m from ' + gap + ' m: ' + ticks + ' ticks, feet at most ' + top.toFixed(2) + ' m'); assert.ok(ticks >= 12 && ticks <= 27, ticks + ' ticks'); assert.ok(top < height + 0.14, 'low over the edge: ' + top); assert.ok(e.position.z < FACE - deep - 0.3 && e.position.y < 0.03, 'behind it and on the ground'); assert.ok(slow > 6.4, 'slowest ' + slow); r.dispose();
  }
});
test('steps, tall walls, a stand and a stroll keep their ordinary jump', async () => {
  for (const [height, input] of [[0.3, RUN], [1.45, RUN], [0.8, { ...STILL, moveZ: -0.6 }]] as const) { const { r, c, e } = await runner(); wall(r, height, 0.3); leap(r, c, e, 0.4, input); assert.equal(c.vault, null, height + ' m'); assert.ok(c.velocity.y > 5, 'jumps'); r.dispose(); }
  const { r, c, e } = await runner(); wall(r, 0.8, 0.3, 0, -0.6); c.setInput({ ...STILL, jump: true }); let top = 0; r.step(60, () => { assert.equal(c.vault, null); top = Math.max(top, e.position.y); }); assert.ok(Math.abs(top - 1.25) < 0.03); r.dispose();
});
test('something too deep to clear is climbed onto', async () => {
  const { r, c, e } = await runner(); wall(r, 0.8, 4); leap(r, c, e); assert.equal(c.vault?.onto, true); r.step(30); assert.ok(c.grounded && Math.abs(e.position.y - 0.8) < 0.03, 'stands at ' + e.position.y); assert.ok(flat(c) > 5); r.dispose();
});
test('a vault needs room above and behind, and nothing gets the body through a wall', async () => {
  const roof = await runner(); wall(roof.r, 0.9, 0.3); wall(roof.r, 0.4, 3, 1.5, FACE + 1.5); leap(roof.r, roof.c, roof.e, 1.2); assert.equal(roof.c.vault, null, 'a ceiling right over it'); roof.r.dispose();
  const back = await runner(); wall(back.r, 0.9, 0.3); wall(back.r, 5, 0.3, 0, FACE - 0.55); leap(back.r, back.c, back.e); assert.equal(back.c.vault, null, 'a house right behind it'); back.r.step(90); assert.ok(back.e.position.z > FACE - 0.6); back.r.dispose();
  // Something that comes into the way in the middle of it ends the vault.
  const late = await runner(); wall(late.r, 0.9, 0.3); leap(late.r, late.c, late.e, 1.3); assert.ok(late.c.vault); late.r.step(4); wall(late.r, 5, 0.1, 0, FACE + 0.7); late.r.step(60); assert.equal(late.c.vault, null); assert.ok(late.e.position.z > FACE + 0.7, 'stopped at ' + late.e.position.z); late.r.dispose();
});
test('head-on into a wall the body bounces off, reels and needs a moment', async () => {
  const { r, c, e } = await runner(); wall(r, 4, 0.5); c.setInput(RUN); let i = 0; while (!c.slam && i++ < 200) r.step(); assert.ok(c.slam, 'met the wall'); assert.ok(c.slam.speed > 6.5 && c.slam.z > 0.99); assert.ok(c.feel.shock > 5, 'the camera and the knees feel it'); assert.ok(c.velocity.z > 0.8, 'thrown back'); assert.ok(c.dazedS > 0.4);
  const at = e.position.z; let fast = 0; r.step(20, () => { fast = Math.max(fast, flat(c)); }); assert.ok(e.position.z > at + 0.08, 'away from it'); assert.ok(fast < 2, 'no sprint while reeling'); r.step(30); assert.equal(c.dazedS, 0); c.setInput({ ...RUN, moveZ: 1 }); r.step(40); assert.ok(flat(c) > 6.8, 'and off again'); r.dispose();
});
test('a walk, a glancing touch and a crowd are no crash', async () => {
  const slow = await runner(); wall(slow.r, 4, 0.5); slow.c.setInput({ ...STILL, moveZ: -1 }); slow.r.step(200); assert.equal(slow.c.slam, null); slow.r.dispose();
  const side = await runner({ buildings: [{ x: 0, z: -20, w: 80, d: 20, h: 10 }] }); side.c.setInput({ ...STILL, moveX: 0.8, moveZ: -0.6, sprint: true }); side.r.step(200); assert.equal(side.c.slam, null); assert.ok(flat(side.c) > 5, 'slides along'); assert.ok(SLAM.into > 4.6, 'faster than a walk'); side.r.dispose();
  const crowd = await runner(), id = crowd.r.entities.spawn(EntityKind.Ped, { archetype: 'studentA', authority: 'script', position: { x: 0, y: 0, z: -8 } }); crowd.r.physics.addProxy(id, { shape: 'capsule', halfHeight: 0.6, radius: 0.26 }); crowd.c.setInput(RUN); crowd.r.step(120); assert.equal(crowd.c.slam, null); crowd.r.dispose();
});
test('the blink of a hit stands for exactly its ticks, keeps the speed and remembers the keys', async () => {
  const { r, c, e } = await runner(); c.setInput(RUN); r.step(60); const v = flat(c), z = e.position.z; c.hold(4 / 60); r.step(4); assert.equal(e.position.z, z, 'four ticks'); r.step(); assert.ok(z - e.position.z > 0.1); assert.ok(flat(c) > v - 0.1);
  c.hold(4 / 60); c.setInput({ ...RUN, jump: true }); r.step(); c.setInput(RUN); r.step(3); assert.ok(c.grounded); r.step(2); assert.ok(c.velocity.y > 4, 'the jump comes right after'); r.dispose();
});
test('legs and shoulders sweep the ground ahead and go through people; an ordinary run does not', async () => {
  const pass = async (how: 'run' | 'slide' | 'charge'): Promise<{ z: number; box: boolean }> => {
    const { r, c, e } = await runner(), id = r.entities.spawn(EntityKind.Ped, { archetype: 'studentA', authority: 'script', position: { x: 0, y: 0, z: -7 } }); r.physics.addProxy(id, { shape: 'capsule', halfHeight: 0.6, radius: 0.26 }); c.setInput(RUN); while (e.position.z > -4.5) r.step(); assert.equal(c.sweep, null);
    let box = false; if (how === 'charge') c.lunge(0, -1, 8.4, 0.4, 0.4, true); c.setInput({ ...RUN, crouch: how === 'slide' }); r.step(26, () => { const s = c.sweep; if (s && Math.abs(-7 - s.z) < s.ahead) { box = true; assert.ok(s.dirZ < -0.99 && s.half < 0.8); } }); const z = e.position.z; r.dispose(); return { z, box };
  };
  const run = await pass('run'), slide = await pass('slide'), charge = await pass('charge'); assert.ok(run.z > -6.6 && !run.box, 'stopped at ' + run.z); assert.ok(slide.z < -7 && slide.box, 'slid to ' + slide.z); assert.ok(charge.z < -7.2 && charge.box, 'charged to ' + charge.z);
});
test('on stairs the drawn feet stay near the steps, at a walk and at a sprint', async (t) => {
  for (const sprint of [false, true]) {
    const { r, c, e } = await runner(); for (let k = 0; k < 20; k++) r.physics.addStatic('stairs', { shape: 'box', half: { x: 3, y: 0.08 * (k + 1), z: 0.15 } }, { x: 0, y: 0.08 * (k + 1), z: -6 - 0.3 * k }, 0, 'stairs'); r.physics.addStatic('stairs', { shape: 'box', half: { x: 3, y: 1.6, z: 5 } }, { x: 0, y: 1.6, z: -16.85 }, 0, 'stone');
    c.setInput({ ...RUN, sprint }); let sink = 0, jolt = 0, y = e.position.y, v = 0; r.step(170, () => { sink = Math.max(sink, c.position().y - e.position.y); const now = e.position.y - y; jolt = Math.max(jolt, Math.abs(now - v)); v = now; y = e.position.y; });
    t.diagnostic((sprint ? 'sprint' : 'walk') + ': at most ' + (sink * 100).toFixed(1) + ' cm in the steps, ' + (jolt * 100).toFixed(1) + ' cm change per tick'); assert.ok(Math.abs(e.position.y - 3.2) < 0.05); assert.ok(sink < 0.14, 'sank ' + sink); assert.ok(jolt < 0.045, 'jolt ' + jolt); r.dispose();
  }
});
test('a sprint gains less and less, a sharp turn costs more of it than a bend, and riders are no athletes', async () => {
  const { r, c } = await runner(); c.setInput(RUN); const v: number[] = []; r.step(40, () => { v.push(flat(c)); }); const gain = (from: number): number => { const i = v.findIndex((x) => x >= from); return v[i + 1]! - v[i]!; }; assert.ok(gain(4.8) > gain(6) && gain(6) > gain(6.8), [4.8, 6, 6.8].map(gain).join(' '));
  const turn = (deg: number): number => { c.teleport({ x: 0, y: 0.02, z: 0 }, 0); c.setInput(RUN); r.step(60); const a = (deg * Math.PI) / 180; c.setInput({ ...RUN, moveX: Math.sin(a), moveZ: -Math.cos(a) }); let low = 9; r.step(30, () => { low = Math.min(low, flat(c)); }); return low; }; const bend = turn(25), sharp = turn(85); assert.ok(bend > 6.8 && sharp < bend - 1, bend + ' and ' + sharp);
  assert.ok(athleteOf(c)); c.setProfile('skate'); assert.equal(athleteOf(c), null); assert.ok(VAULT.from > 4); r.dispose();
});
