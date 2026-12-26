import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AgentFlag } from '../../src/contracts/sim.ts';
import type { Visual } from '../../src/actors/agents.ts';
import { MOVES, bonesOf } from '../../src/actors/moves.ts';
import { advance, createPerson, evaluate, holding, resetPerson, smoothHeading } from '../../src/actors/person.ts';
import { createPose, framesAt, forwardKinematics, reach, sample, turnBone, writePalette } from '../../src/actors/pose.ts';
import type { MoveSet } from '../../src/actors/moves.ts';
import { movesOf } from './load.ts';

const bodies = await Promise.all(['m', 'f'].map(async (name) => ({ name, ...(await movesOf('actors/crowd/crowd_' + name + '.lod0.glb')) })));
const visual = (): Visual => ({ speed: 0, moved: 0, age: 0, flags: AgentFlag.Active, behaviour: 16, downedS: 0, fromSim: true, yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0 } as Visual);

function step(p: ReturnType<typeof createPerson>, v: Visual, set: MoveSet, seconds: number, speed = v.speed): void {
  const dt = 1 / 60;
  for (let i = 0; i < Math.ceil(seconds / dt); i++) { v.speed = speed; v.moved = speed * dt; v.age += dt; advance(p, v, set, 0, dt); }
}

function finitePose(set: MoveSet, p: ReturnType<typeof createPerson>): void {
  const pose = createPose(set.rig), bones = bonesOf(set.rig), palette = new Float32Array(set.rig.names.length * 12);
  evaluate(p, set, bones, pose); writePalette(set.rig, pose, palette, 0);
  for (const value of pose.r) assert.ok(Number.isFinite(value));
  for (const value of pose.wr) assert.ok(Number.isFinite(value));
  for (const value of pose.wt) assert.ok(Number.isFinite(value));
  for (const value of palette) assert.ok(Number.isFinite(value));
}

for (const { name, moves } of bodies) {
  test('crowd ' + name + ': walk, jog, sprint, flee and dodge transitions keep phase finite', () => {
    const p = createPerson(), v = visual(); resetPerson(p, 0.21, 0.37); step(p, v, moves, 0.8, 1.4); assert.equal(p.move, 'walk');
    step(p, v, moves, 0.8, 3.2); assert.equal(p.move, 'jog');
    step(p, v, moves, 0.8, 5.8); assert.equal(p.move, 'sprint');
    v.flags |= AgentFlag.Fleeing; step(p, v, moves, 0.8, 3.2); assert.equal(p.move, 'panic');
    v.behaviour = 20; step(p, v, moves, 0.4, 3.7); assert.equal(p.move, 'dodge');
    assert.ok(Number.isFinite(p.phase) && p.phase >= 0 && p.phase < 1);
    finitePose(moves, p);
  });

  test('crowd ' + name + ': planted transitions stay grounded and body variants differ', () => {
    const pose = createPose(moves.rig), b = bonesOf(moves.rig), p = createPerson(), q = createPerson(), v = visual();
    resetPerson(p, 0.12, 0.11); resetPerson(q, 0.91, 0.83); v.speed = 1.4; v.moved = 1.4 / 60;
    for (let i = 0; i < 240; i++) { v.age += 1 / 60; advance(p, v, moves, 0, 1 / 60); evaluate(p, moves, b, pose); for (const value of pose.wt) assert.ok(Number.isFinite(value)); }
    const first = p.move; v.age = 1; advance(q, v, moves, 0, 1 / 60); assert.notEqual(first, q.move, 'seeded pedestrians should not share one idle gait variant');
    const hands = [b.l.hand, b.r.hand], range = [0, 0]; for (let f = 0; f < moves.clips.sprint.frames; f++) { sample(pose, moves.clips.sprint, f / moves.clips.sprint.frames); forwardKinematics(moves.rig, pose); range[0] = Math.min(range[0]!, pose.wt[hands[0]! * 3 + 2]!); range[1] = Math.max(range[1]!, pose.wt[hands[0]! * 3 + 2]!); }
    assert.ok(range[1]! - range[0]! > 0.12, 'sprint arms should pump through a useful range');
  });

  test('crowd ' + name + ': down, lie and rise are a continuous finite state path', () => {
    const p = createPerson(), v = visual(); resetPerson(p, 0.35, 0.42); v.age = 1; v.speed = 0; v.moved = 0; v.flags |= AgentFlag.Downed;
    step(p, v, moves, 0.25); assert.equal(p.move, 'fall'); step(p, v, moves, 2.6); assert.equal(p.move, 'lie');
    v.flags &= ~AgentFlag.Downed; const seen = new Set<string>(); for (let i = 0; i < 180; i++) { v.age += 1 / 60; advance(p, v, moves, 0, 1 / 60); seen.add(p.move); finitePose(moves, p); }
    assert.ok(seen.has('rise'), [...seen].join(',')); assert.ok(seen.has('idle') || seen.has('idleB') || seen.has('wait'), [...seen].join(','));
  });

  test('crowd ' + name + ': phone, umbrella, talking and seated poses keep props and joints valid', () => {
    const p = createPerson(), v = visual(); resetPerson(p, 0.18, 0.23); v.flags |= AgentFlag.Grouped | AgentFlag.Phone; step(p, v, moves, 0.8); assert.ok(p.move === 'talk' || p.move === 'call' || p.move === 'text'); assert.ok(['call', 'text', 'talk'].includes(holding(p)));
    v.flags &= ~AgentFlag.Phone; v.flags |= AgentFlag.Umbrella; step(p, v, moves, 0.8); assert.ok(['umbrella', 'umbrellaIdle'].includes(p.move));
    p.seat = 'chair'; step(p, v, moves, 0.5); assert.equal(p.move, 'chair'); finitePose(moves, p);
  });

  test('crowd ' + name + ': IK and frame sampling survive singular targets without NaN', () => {
    const p = createPose(moves.rig), b = bonesOf(moves.rig); sample(p, moves.clips.idle, 0); forwardKinematics(moves.rig, p);
    const ax = p.wt[b.r.upperarm * 3]!, ay = p.wt[b.r.upperarm * 3 + 1]!, az = p.wt[b.r.upperarm * 3 + 2]!;
    reach(moves.rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, ax, ay, az, 1, 0, 0, 1); reach(moves.rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, Number.NaN, Number.POSITIVE_INFINITY, 0, 0, 0, 0, 1); turnBone(moves.rig, p, b.r.upperarm, 0, 0, 0, 1.2); forwardKinematics(moves.rig, p);
    for (const value of p.r) assert.ok(Number.isFinite(value)); for (const value of p.wr) assert.ok(Number.isFinite(value)); for (const value of p.wt) assert.ok(Number.isFinite(value));
    const one = { name: 'one', frames: 1, length: 1, loop: false, r: new Float32Array(moves.rig.names.length * 4), hip: new Float32Array(3) }, at = { a: -1, b: -1, t: -1 }; framesAt(one, Number.NaN, at); assert.deepEqual(at, { a: 0, b: 0, t: 0 });
  });

  test('crowd ' + name + ': heading smoothing is shortest-path and allocation-free in hot paths', () => {
    const p = createPerson(); assert.equal(smoothHeading(p, Math.PI - 0.02, 1 / 60), Math.PI - 0.02); const a = smoothHeading(p, -Math.PI + 0.02, 1 / 60); assert.ok(Math.abs(a - (Math.PI - 0.02)) < 0.2);
    const files = ['src/actors/person.ts', 'src/actors/pose.ts', 'src/actors/crowd.ts'].map((file) => readFileSync(file, 'utf8'));
    for (const source of files) for (const fn of ['advance', 'evaluate', 'forwardKinematics', 'detail']) { const start = source.indexOf('function ' + fn); if (start < 0) continue; const body = source.slice(start, source.indexOf('\n}', start) + 2).replace(/\/\/.*$/gm, ''); assert.equal(/\bnew\s+/.test(body), false, fn + ' allocates in its frame path'); }
    assert.deepEqual(MOVES.slice(0, 5), ['idle', 'idleB', 'talk', 'talkB', 'call']);
  });
}
