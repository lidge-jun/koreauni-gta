import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bone, Group } from 'three/webgpu';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { HeroInteractions, interactionsOf } from '../../src/actors/hero_interactions/index.ts';
import type { Interaction, InteractionSet } from '../../src/actors/hero_interactions/index.ts';
import { bonesOf } from '../../src/actors/moves.ts';
import { createPose, forwardKinematics, sample } from '../../src/actors/pose.ts';
import { readRig } from '../../src/actors/rig.ts';

// A small articulated Three skeleton in metres, usable even in the public mirror without GLBs.
// The rotated root catches confusing local pelvis translations with model space.
function skeleton(): InteractionSet {
  const scene = new Group();
  function bone(parent: Group | Bone, name: string, x: number, y: number, z: number): Bone {
    const joint = new Bone(); joint.name = name; joint.position.set(x, y, z); parent.add(joint); return joint;
  }
  const root = bone(scene, 'Root', 0, 0, 0);
  root.rotation.x = -Math.PI / 2;
  const hip = bone(root, 'pelvis', 0, 0, 0.97);
  hip.rotation.x = Math.PI / 2;
  const spine = bone(hip, 'spine_01', 0, 0.11, 0);
  const chest = bone(bone(spine, 'spine_02', 0, 0.16, 0), 'spine_03', 0, 0.15, 0);
  bone(bone(chest, 'neck_01', 0, 0.08, 0), 'head', 0, 0.09, 0);
  for (const side of ['l', 'r']) {
    const k = side === 'l' ? 1 : -1;
    const clav = bone(chest, 'clavicle_' + side, k * 0.06, 0.035, 0);
    const upper = bone(clav, 'upperarm_' + side, k * 0.13, -0.012, 0);
    const elbow = bone(upper, 'lowerarm_' + side, k * 0.08, -0.264, -0.05);
    const hand = bone(elbow, 'hand_' + side, k * 0.03, -0.23, 0.106);
    bone(hand, 'middle_01_' + side, 0, -0.105, 0.01);
    const thigh = bone(hip, 'thigh_' + side, k * 0.09, -0.052, 0);
    const calf = bone(thigh, 'calf_' + side, k * 0.015, -0.417, 0.024);
    const foot = bone(calf, 'foot_' + side, k * 0.013, -0.403, -0.024);
    bone(foot, 'ball_' + side, 0, -0.08, 0.125);
  }
  const rig = readRig(scene);
  const clip = { name: 'neutral', frames: 1, length: 1, loop: true, r: rig.restR, hip: rig.restT.slice(3, 6) };
  return { rig, clips: { sit: clip, text: clip, talk: clip } };
}

const set = skeleton(), { rig } = set, b = bonesOf(rig);
const kinds: Interaction[] = ['benchSit', 'talk', 'kioskUse', 'photoPose', 'inspectPickup', 'phoneHold', 'doorPush', 'waveGreet'];
const near = (a: number, c: number, tol = 0.001): void => assert.ok(Math.abs(a - c) <= tol, a + ' vs ' + c);
function setup() {
  const p = createPose(rig), root = new Group(), hud = { screen: 'playing' };
  const me = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, tags: new Set<string>(), vehicle: null as number | null, downedS: 0 };
  const npc = { position: { x: -1, y: 0, z: -1 } };
  let probes = 0;
  const door = { kind: 'door', position: { x: 0, y: 0, z: 0 } };
  const s = {
    entities: { playerId: 1, get: (id: number) => id === 1 ? me : id === 2 ? npc : null },
    camera: { rotation: { x: 0 } }, hud, places: { get: () => ({ anchors: [door] }) },
    world: { ground: (x: number) => { probes++; return { y: x > 0.1 ? 0.05 : 0 }; } },
  } as unknown as Services;
  const motion = new HeroInteractions(s, set, root);
  const at = { ...me.position };
  let yaw = 0;
  function run(n: number, speed = 0, state = 'foot', blocked = false, dt = 1 / 60, progress = 1): void {
    for (let i = 0; i < n; i++) {
      sample(p, set.clips.sit, 0);
      forwardKinematics(rig, p);
      Object.assign(at, me.position);
      yaw = motion.apply(p, at, 0, dt, speed, state, progress, blocked);
    }
  }
  const get = (joint: number, axis: number) => p.wt[joint * 3 + axis];
  return { s, p, me, npc, hud, motion, root, door, run, at, probes: () => probes, yaw: () => yaw,
    x: (joint: number) => get(joint, 0), y: (joint: number) => get(joint, 1), z: (joint: number) => get(joint, 2) };
}

test('seated tag alone lowers the pelvis, bends both knees and eases out to the exact incoming pose', () => {
  const f = setup();
  f.me.tags.add('seated');
  f.run(1);
  assert.ok(f.motion.weight > 0 && f.motion.weight < 0.01);
  f.run(48);
  assert.equal(f.motion.active, 'benchSit');
  near(f.y(b.hip), 0.576, 0.004);
  for (const leg of [b.l, b.r]) {
    const { thigh, calf, foot } = leg;
    near(f.y(foot), 0.098);
    const cos = ((f.y(thigh) - f.y(calf)) * (f.y(foot) - f.y(calf)) + (f.z(thigh) - f.z(calf)) * (f.z(foot) - f.z(calf))) / (0.417 * 0.403);
    assert.ok(Math.abs(cos) < 0.18);
  }
  const before = f.y(b.hip), tilt = f.p.wr[b.spine[1] * 4 + 2];
  f.run(161);
  assert.ok(Math.abs(f.y(b.hip) - before) > 0.002);
  assert.ok(Math.abs(f.p.wr[b.spine[1] * 4 + 2] - tilt) > 0.001);
  f.me.tags.delete('seated'); f.run(10);
  assert.ok(f.y(b.hip) > before && f.y(b.hip) < 0.94);
  f.run(24);
  assert.equal(f.motion.active, null);
  near(f.y(b.hip), 0.97);
  assert.deepEqual(f.p.r, rig.restR);
});

test('seat aligns with the bench facing +Z and samples both feet only on entry, even on a step', () => {
  const f = setup();
  f.me.tags.add('seated'); f.me.position.y = 0.08;
  f.motion.seat({ kind: 'steps', hasProp: false, at: [0, 0], yaw: 0 });
  f.run(160);
  near(f.at.z, -0.55); near(f.at.y, 0); near(Math.cos(f.yaw()), -1);
  near(f.y(b.l.foot) - f.y(b.r.foot), 0.05);
  assert.equal(f.probes(), 5);
  assert.equal(f.me.position.z, 0);
});

test('talk tracks a live NPC on both sides, nods, gestures, waves on greeting and closes', () => {
  const f = setup();
  f.motion.talkTo(2 as EntityId); f.run(30);
  const first = f.p.wr[b.head * 4 + 1], hand = f.y(b.r.hand), nod = f.p.wr[b.head * 4];
  assert.ok(first > 0.28 && f.p.wr[b.spine[1] * 4 + 1] > 0.07);
  f.npc.position.x = 1; f.run(20);
  assert.ok(f.p.wr[b.head * 4 + 1] < -0.28);
  assert.ok(Math.abs(f.y(b.r.hand) - hand) > 0.02 && Math.abs(f.p.wr[b.head * 4] - nod) > 0.02);
  f.motion.play('waveGreet'); f.run(34);
  assert.ok(f.y(b.r.hand) > f.y(b.head));
  const x = f.x(b.r.hand); f.run(12);
  assert.ok(Math.abs(f.x(b.r.hand) - x) > 0.06);
  f.run(90); assert.equal(f.motion.active, 'talk');
  f.motion.talkTo(null); f.run(15); assert.equal(f.motion.active, null);
});

test('device taps extend the right hand, look down and retract without moving the feet', () => {
  const f = setup(); f.motion.action('board:1', [0, -1]); f.run(22);
  assert.ok(f.z(b.r.hand) > 0.39 && f.z(b.l.hand) < 0.15);
  assert.ok(f.p.wr[b.head * 4] > 0.07);
  const depth = f.z(b.r.hand); f.run(16);
  assert.ok(Math.abs(depth - f.z(b.r.hand)) > 0.026);
  near(f.y(b.r.foot), 0.098); f.run(80); assert.equal(f.motion.active, null);
});

test('photo mode aims with both hands before shutter, recoils once per shot and stows on close', () => {
  const f = setup(); f.motion.camera(true); f.run(45);
  const prop = f.root.getObjectByName('hero-phone')!;
  assert.ok(prop.visible && f.y(b.l.hand) > 1.4 && f.y(b.r.hand) > 1.4);
  near(f.y(b.l.hand), f.y(b.r.hand));
  near(f.x(b.l.hand), -f.x(b.r.hand)); near(prop.position.x, 0);
  const depth = f.z(b.r.hand);
  for (let i = 0; i < 2; i++) {
    f.motion.play('photoPose'); f.run(5); assert.ok(f.z(b.r.hand) < depth - 0.025);
    f.run(10); near(f.z(b.r.hand), depth);
  }
  f.motion.camera(false); f.run(70);
  assert.equal(f.motion.active, null); assert.equal(prop.visible, false);
});

test('walking phone preserves the exact lower-body sample and stows on closing the UI', () => {
  const f = setup(); f.hud.screen = 'phone'; f.run(38, 2.2);
  assert.equal(f.motion.active, 'phoneHold');
  assert.ok(f.y(b.r.hand) > 1.2 && f.p.wr[b.head * 4] > 0.19);
  const i = b.l.thigh * 4;
  assert.deepEqual(f.p.r.slice(i), rig.restR.slice(i));
  assert.deepEqual(f.p.hip, set.clips.sit.hip);
  f.hud.screen = 'playing'; f.run(10, 2.2); assert.equal(f.motion.active, null);
});

test('low pickup reaches the floor, petting strokes repeat and plaques keep the gaze higher', () => {
  const f = setup(); f.motion.play('inspectPickup'); f.run(36);
  assert.ok(f.y(b.hip) < 0.5 && f.y(b.r.hand) < 0.32);
  f.motion.reset(); f.motion.action('cat:beojji', [0, -0.5]); f.run(30);
  const stroke = f.z(b.r.hand);
  assert.ok(f.y(b.r.hand) > 0.34 && f.y(b.r.hand) < 0.55);
  f.run(19); assert.ok(f.z(b.r.hand) - stroke > 0.07);
  f.motion.reset(); f.motion.action('statue', [0, -1]); f.run(30);
  assert.ok(f.y(b.hip) > 0.8 && f.y(b.r.hand) > 1.0);
});

test('only moving past a nearby door initiates the push, with a cooldown across boundaries', () => {
  const f = setup(); f.motion.passage('hall'); f.run(1); assert.equal(f.motion.active, null);
  f.me.velocity.z = 1; f.door.position.z = 5;
  f.motion.passage('hall'); f.run(1); assert.equal(f.motion.active, null);
  f.door.position.z = 1; f.motion.passage('hall'); f.run(13, 1.9);
  assert.equal(f.motion.active, 'doorPush'); assert.ok(f.z(b.r.hand) > 0.43);
  f.run(26, 1.9); f.motion.passage('hall'); f.run(1); assert.equal(f.motion.active, null);
});

test('movement, injury, air, boarding and knockdown override gestures, with no stale replay', () => {
  for (const cause of ['move', 'hit', 'air', 'vehicle', 'down', 'skate']) {
    const f = setup(); f.motion.play('kioskUse'); f.run(20);
    if (cause === 'vehicle') f.me.vehicle = 3;
    if (cause === 'down') f.me.downedS = 1;
    f.run(10, cause === 'move' ? 1 : 0, cause === 'air' || cause === 'skate' ? cause : 'foot', cause === 'hit');
    assert.equal(f.motion.active, null, cause);
    f.me.vehicle = null; f.me.downedS = 0; f.run(1);
    assert.equal(f.motion.active, null);
  }
});

test('driver braces only during car transfer, preserving the settled driving and exit poses', () => {
  const f = setup();
  f.me.vehicle = 3; f.run(1, 0, 'car', false, 1 / 60, 0.5);
  assert.ok(f.x(b.l.hand) > 0.51);
  f.run(1, 0, 'car'); assert.deepEqual(f.p.r, rig.restR);
  f.me.vehicle = null; f.run(1, 0, 'foot', false, 1 / 60, 0.5);
  assert.ok(f.x(b.l.hand) > 0.51);
  f.run(1); assert.deepEqual(f.p.r, rig.restR);
});

test('all eight gestures retain finite, normalized rotations through bad input and reuse the buffers and phone', () => {
  const f = setup(), { r, wt, wr, hip } = f.p, device = f.root.children[0];
  f.s.camera.rotation.x = NaN;
  for (const kind of kinds) {
    f.motion.reset(); f.motion.play(kind, NaN, Infinity);
    for (let i = 0; i < 150; i++) {
      f.run(1, NaN, 'foot', false, i === 0 ? NaN : i === 1 ? Infinity : i % 7 === 0 ? 0.065 : 1 / 120);
      assert.ok(Number.isFinite(f.motion.weight) && Number.isFinite(f.yaw()));
      if (i === 30) assert.equal(f.motion.active, kind);
      assert.ok(wt.every(Number.isFinite) && wr.every(Number.isFinite) && hip.every(Number.isFinite));
      for (let j = 0; j < r.length; j += 4) near(Math.hypot(r[j], r[j + 1], r[j + 2], r[j + 3]), 1, 0.0001);
      assert.ok(f.p.r === r && f.p.wt === wt && f.p.wr === wr && f.p.hip === hip);
      assert.ok(f.root.children.length === 1 && f.root.children[0] === device);
    }
  }
});

test('sinks belong to their Services, disposing an old hero cannot detach a replacement', () => {
  const f = setup(), other = setup();
  assert.equal(interactionsOf(f.s), f.motion);
  const next = new HeroInteractions(f.s, set, f.root);
  f.motion.dispose(); assert.equal(interactionsOf(f.s), next);
  next.dispose(); assert.ok(interactionsOf(f.s) === undefined); assert.equal(f.root.children.length, 0);
  assert.equal(interactionsOf(other.s), other.motion);
});
