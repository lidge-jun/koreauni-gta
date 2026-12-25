/** The poses of blows, tackles, bumps and vaults on the skeleton of the student and on that of the earlier player. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fitRig, withOwn } from '../../src/actors/fitted.ts';
import { calmAction, heroAction, HeroMoves } from '../../src/actors/hero_moves.ts';
import type { Beat, HeroAction } from '../../src/actors/hero_moves.ts';
import { bonesOf, buildMoves, SOURCE } from '../../src/actors/moves.ts';
import type { MoveSet, SourceClips } from '../../src/actors/moves.ts';
import { createPose } from '../../src/actors/pose.ts';
import { readClip, readRig } from '../../src/actors/rig.ts';
import { calmFeel } from '../../src/physics/feel.ts';
import { loadGlb } from '../actors/load.ts';
import { CHAIN, TACKLE } from '../../src/gameplay/combat.ts';

const [student, earlier, player, anim] = await Promise.all(['actors/player/ku_student.glb', 'actors/hero/hero.lod0.glb', 'core/player.glb', 'core/people_animations.glb'].map(loadGlb)), source = readRig(player!.scene), fit = fitRig(student!.scene, source);
const movesFor = (rig: typeof source): MoveSet => buildMoves(rig, Object.fromEntries(Object.entries(SOURCE).map(([k, n]) => [k, readClip(anim!.animations.find((a) => a.name === n)!, rig, source, n.endsWith('_Loop'))])) as unknown as SourceClips);
const BODIES = { 'the student': withOwn(movesFor(fit.rig), fit, student!.animations), 'the earlier player': movesFor(readRig(earlier!.scene)) };
after(calmAction);
function body(set: MoveSet) {
  const pose = createPose(set.rig), b = bonesOf(set.rig), moves = new HeroMoves(set, b, pose), k: Beat = { speed: 0, phase: 0.2, time: 1, ahead: 0, side: 0, turn: 0, rise: 0, airS: 0, sink: 0, look: 0, lookUp: 0, tired: 0, feel: calmFeel(), steer: 0, skid: 0, slide: 0, crouch: 0 }; pose.r.set(set.rig.restR);
  const at = (i: number): [number, number, number] => [pose.wt[i * 3]!, pose.wt[i * 3 + 1]!, pose.wt[i * 3 + 2]!];
  return { b, at, k, pose, show(a: Partial<HeroAction>, how: 'foot' | 'air' = 'foot'): void { calmAction(); Object.assign(heroAction, { driven: true, rate: 0 }, a); k.time += 1 / 60; if (how === 'foot') moves.foot(k, k.speed > 0.5 ? 0 : 1); else moves.air(k); for (const v of pose.wt) assert.ok(Number.isFinite(v)); } };
}
const [JAB, CROSS, KICK] = CHAIN as readonly [typeof CHAIN[number], typeof CHAIN[number], typeof CHAIN[number]], timed = (s: typeof JAB, t: number): Partial<HeroAction> => ({ move: s.move, t, hit: s.hitS, length: s.endS });
for (const [name, set] of Object.entries(BODIES)) {
  test(name + ': the left hand, the right hand and the right heel meet the target when the rules say so', () => {
    const q = body(set), { b } = q; q.show({}); const [, tall] = q.at(b.head), chest = q.at(b.spine[2])[1], hip = q.at(b.hip)[1];
    q.show(timed(JAB, JAB.hitS)); const l = q.at(b.l.hand); assert.ok(l[2] > 0.42 && l[1] > chest - 0.08 && l[1] < tall + 0.1, 'left hand ' + l); assert.ok(l[2] > q.at(b.r.hand)[2] + 0.12); q.show(timed(JAB, JAB.hitS * 0.5)); assert.ok(q.at(b.l.hand)[0] > l[0] + 0.15, 'it comes round from the side');
    q.show(timed(CROSS, CROSS.hitS)); const r = q.at(b.r.hand); assert.ok(r[2] > 0.55 && Math.abs(r[0]) < 0.2 && r[1] > chest - 0.08, 'right hand ' + r); assert.ok(r[2] > l[2], 'reaches farther');
    q.k.speed = 1.3; q.show(timed(KICK, KICK.hitS)); const f = q.at(b.r.foot); assert.ok(f[2] > 0.6 && f[1] > hip * 0.8, 'heel ' + f); assert.ok(q.at(b.l.foot)[1] < hip * 0.3, 'on one foot'); const s = [q.at(b.l.upperarm), q.at(b.r.upperarm)]; assert.ok(s[0]![0] < s[1]![0], 'half way round, with the back to the target');
  });
  test(name + ': the kick turns once without a jump and ends as it began', () => {
    const q = body(set), { b } = q; q.k.speed = 1; let turn = 0, last: number | null = null, step = 0, foot: [number, number, number] | null = null; const angle = (): number => { const l = q.at(b.l.thigh), r = q.at(b.r.thigh); return Math.atan2(l[2] - r[2], l[0] - r[0]); };
    for (let t = 0; t <= KICK.endS + 1e-6; t += 1 / 120) { q.show(timed(KICK, t)); const a = angle(); if (last !== null) { const d = Math.atan2(Math.sin(a - last), Math.cos(a - last)); turn += d; step = Math.max(step, Math.abs(d)); } last = a; const f = q.at(b.r.foot); if (foot) assert.ok(Math.hypot(f[0] - foot[0], f[1] - foot[1], f[2] - foot[2]) < 0.24, 'the foot jumps at ' + t.toFixed(3)); foot = f; }
    assert.ok(Math.abs(Math.abs(turn) - Math.PI * 2) < 0.1, 'turned ' + turn); assert.ok(step < 0.5, 'largest step ' + step);
  });
  test(name + ': tackle, bump and vault keep the feet out of the ground and use the hands', () => {
    const q = body(set), { b } = q; q.show({}); const up = q.at(b.head), low = Math.min(q.at(b.l.foot)[1], q.at(b.r.foot)[1]), hip = q.at(b.hip)[1]; q.k.speed = 8; q.show(timed(TACKLE, 0.2)); assert.ok(q.at(b.r.upperarm)[2] > q.at(b.l.upperarm)[2] + 0.12, 'right shoulder first'); assert.ok(q.at(b.head)[1] < up[1] - 0.12, 'low');
    q.k.speed = 0; q.show({ move: 'bump', t: 0.08, hit: 0.05, length: 0.62 }); assert.ok(q.at(b.head)[2] < up[2] - 0.1, 'thrown back'); assert.ok(Math.min(q.at(b.l.hand)[1], q.at(b.r.hand)[1]) > hip, 'hands up'); for (const s of [b.l, b.r]) assert.ok(q.at(s.foot)[1] > low - 0.03 && q.at(s.foot)[1] < low + 0.12, 'on the ground: ' + q.at(s.foot)[1] + ' of ' + low);
    q.show({ move: 'vault', u: 0.45, handY: 0.15, handZ: 0.05 }, 'air'); const h = q.at(b.r.hand); assert.ok(Math.abs(h[1] - 0.18) < 0.12 && Math.abs(h[2] - 0.05) < 0.1, 'the hand stays where the wall is: ' + h); assert.ok(Math.min(q.at(b.l.foot)[1], q.at(b.r.foot)[1]) > low + 0.1, 'legs drawn up'); assert.ok(q.at(b.l.foot)[0] > 0.1, 'past it on the free side');
  });
}
test('without anybody who decides about blows the F key shows the old push, and a calm body is the same with and without the rules', () => {
  const q = body(BODIES['the student']); q.show({ driven: false }); const still = q.pose.wt.slice(); q.k.time -= 1 / 60; q.show({}); assert.deepEqual(q.pose.wt, still); assert.equal(heroAction.move, 'none');
});
