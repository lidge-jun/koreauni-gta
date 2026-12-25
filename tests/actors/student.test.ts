/** The player's own model: its skeleton follows the shared one exactly, its feet stay where they are put, and a bad file does not stop the game. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Bone, SkinnedMesh, Vector3 } from 'three/webgpu';
import { MIXAMO, fitRig, trunk, withOwn } from '../../src/actors/fitted.ts';
import { HeroMoves } from '../../src/actors/hero_moves.ts';
import type { Beat } from '../../src/actors/hero_moves.ts';
import { SOURCE, buildMoves, bonesOf } from '../../src/actors/moves.ts';
import type { SourceClips } from '../../src/actors/moves.ts';
import { createPose, forwardKinematics, sample } from '../../src/actors/pose.ts';
import { readClip, readRig } from '../../src/actors/rig.ts';
import { loadGlb } from './load.ts';

const [file, shared, anim] = await Promise.all([loadGlb('actors/player/ku_student.glb'), loadGlb('core/player.glb'), loadGlb('core/people_animations.glb')]), source = readRig(shared.scene), fit = fitRig(file.scene, source), { rig } = fit;
const moves = withOwn(buildMoves(rig, Object.fromEntries(Object.entries(SOURCE).map(([k, n]) => [k, readClip(anim.animations.find((a) => a.name === n)!, rig, source, n.endsWith('_Loop'))])) as unknown as SourceClips), fit, file.animations), b = bonesOf(rig);
const beat = (speed: number): Beat => ({ speed, phase: 0, time: 0, ahead: 0, side: 0, turn: 0, rise: 0, airS: 0, sink: 0, look: 0, lookUp: 0, tired: 0, feel: null, steer: 0, skid: 0, slide: 0, crouch: 0 });

test('the file is the listed one, with Mixamo bones and three movements', () => {
  const [e] = JSON.parse(readFileSync(new URL('../../public/assets/actors/player/manifest.json', import.meta.url), 'utf8')) as { id: string; url: string; bytes: number; sha256: string; triangles?: number }[], bytes = readFileSync(new URL('../../public/' + e!.url, import.meta.url));
  assert.equal(e!.id, 'people.student'); assert.equal(bytes.length, e!.bytes); assert.equal(createHash('sha256').update(bytes).digest('hex'), e!.sha256); assert.deepEqual(file.animations.map((a) => a.name).sort(), ['idle', 'run', 'walk']); let bones = 0, triangles = 0; file.scene.traverse((o) => { if (o instanceof SkinnedMesh) { bones = o.skeleton.bones.length; triangles += o.geometry.index!.count / 3; } }); assert.ok(bones >= 52, `expected >= 52 Mixamo bones, got ${bones}`); if (e!.triangles !== undefined) assert.equal(triangles, e!.triangles);
});
test('every joint of the model is where the shared skeleton has it, in every move', () => {
  const p = createPose(rig), v = new Vector3(), joints = fit.joints((n) => file.scene.getObjectByName(n) as Bone); let worst = 0;
  for (const clip of Object.values(moves.clips)) for (const u of [0, 0.37, 0.8]) { sample(p, clip, u); forwardKinematics(rig, p); joints.write(p); file.scene.updateMatrixWorld(true); rig.names.forEach((n, i) => { if (i === 0) return; file.scene.getObjectByName(MIXAMO.get(n)!)!.getWorldPosition(v); worst = Math.max(worst, Math.hypot(v.x - p.wt[i * 3]!, v.y - p.wt[i * 3 + 1]!, v.z - p.wt[i * 3 + 2]!)); }); }
  assert.ok(worst < 1e-4, 'largest gap ' + worst);
});
test('feet that are down stay in place at the speeds of the game, and the run does not lean like a fall', () => {
  const report: string[] = [];
  for (const speed of [1.0, 1.5, 4.6, 7.2]) {
    const p = createPose(rig), m = new HeroMoves(moves, b, p), k = beat(speed), dt = 1 / 240, low = [Infinity, Infinity], balls = [b.l.ball, b.r.ball]; for (let i = 0; i < 200; i++) { k.phase = i / 200; m.foot(k, 0); balls.forEach((f, j) => { low[j] = Math.min(low[j]!, p.wt[f * 3 + 1]!); }); }
    let z = 0, worst = 0; const from = [NaN, NaN]; for (let i = 0; i < 960; i++) { z += speed * dt; k.time += dt; k.phase = (k.phase + (speed * dt) / m.stride(speed)) % 1; m.foot(k, 0); balls.forEach((f, j) => { const at = z + p.wt[f * 3 + 2]!; if (p.wt[f * 3 + 1]! < low[j]! + 0.008) { if (Number.isNaN(from[j]!)) from[j] = at; worst = Math.max(worst, Math.abs(at - from[j]!)); } else from[j] = NaN; }); }
    const steps = (speed / m.stride(speed)) * 120; report.push(speed + ' m/s: ' + (worst * 100).toFixed(1) + ' cm, ' + steps.toFixed(0) + ' steps a minute'); assert.ok(worst < 0.06, report.at(-1)); assert.ok(steps < 260, report.at(-1));
  }
  console.log(report.join(' | ')); assert.ok(trunk(rig, moves.clips.jog) < 0.2 && trunk(rig, moves.clips.sprint) < 0.32, 'the trunk hangs ahead'); assert.ok(Math.abs(trunk(rig, moves.clips.idle)) < 0.08);
});
test('movements close without a jump and keep the hips over the feet', () => {
  for (const name of ['idle', 'walk', 'jog', 'sprint'] as const) { const c = moves.clips[name], n = rig.names.length, turn = (f: number, g: number, k: number): number => { let d = 0; for (let j = 0; j < 4; j++) d += c.r[(f * n + k) * 4 + j]! * c.r[(g * n + k) * 4 + j]!; return 2 * Math.acos(Math.min(1, Math.abs(d))); }; for (const k of [b.l.thigh, b.r.upperarm, b.head]) { let most = 0; for (let f = 1; f < c.frames; f++) most = Math.max(most, turn(f - 1, f, k)); assert.ok(turn(c.frames - 1, 0, k) < most * 1.3 + 0.03, name + ' jumps at its end'); }
    const p = createPose(rig); let x = 0, z = 0; for (let f = 0; f < c.frames; f++) { sample(p, c, f / c.frames); forwardKinematics(rig, p); x += p.wt[3]! / c.frames; z += p.wt[5]! / c.frames; } assert.ok(Math.hypot(x, z) < 0.05, name + ' stands ' + Math.hypot(x, z).toFixed(2) + ' m beside its place'); }
});
test('a model without the bones is refused by name', () => { assert.throws(() => fitRig(shared.scene, source), /no bone for pelvis/); });
