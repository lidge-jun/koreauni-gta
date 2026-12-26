import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { parseAst } from 'vite';
import type { Visual } from '../../src/actors/agents.ts';
import { fitRig, withOwn } from '../../src/actors/fitted.ts';
import { Footing } from '../../src/actors/footing.ts';
import { evenGait } from '../../src/actors/gait.ts';
import { Hero } from '../../src/actors/hero.ts';
import { calmAction, heroAction, HeroMoves } from '../../src/actors/hero_moves.ts';
import type { Beat } from '../../src/actors/hero_moves.ts';
import { bonesOf, buildMoves, SOURCE } from '../../src/actors/moves.ts';
import type { SourceClips } from '../../src/actors/moves.ts';
import { createPerson } from '../../src/actors/person.ts';
import { Plant } from '../../src/actors/plant.ts';
import { createPose, qrot } from '../../src/actors/pose.ts';
import type { PoseData } from '../../src/actors/pose.ts';
import { readClip, readRig } from '../../src/actors/rig.ts';
import { Traffic } from '../../src/actors/traffic.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { calmFeel } from '../../src/physics/feel.ts';
import { loadGlb, movesOf } from './load.ts';

// Use the production retargeted walk/run, including its asymmetric toe offsets.
const [student, shared, animations] = await Promise.all([
  loadGlb('actors/player/ku_student.glb'), loadGlb('core/player.glb'), loadGlb('core/people_animations.glb'),
]);
const source = readRig(shared.scene), fit = fitRig(student.scene, source), { rig } = fit;
const raw = Object.fromEntries(Object.entries(SOURCE).map(([name, clip]) =>
  [name, readClip(animations.animations.find(a => a.name === clip)!, rig, source, clip.endsWith('_Loop'))])) as unknown as SourceClips;
const set = withOwn(buildMoves(rig, raw), fit, student.animations), b = bonesOf(rig), legs = [b.l, b.r];

function actor(speed = 0) {
  const p = createPose(rig), m = new HeroMoves(set, b, p);
  const k: Beat = { speed, phase: 0, time: 0, ahead: 0, side: 0, turn: 0, rise: 0, airS: 0, sink: 0,
    look: 0, lookUp: 0, tired: 0, feel: null, steer: 0, skid: 0, slide: 0, crouch: 0 };
  return { m, p, k, x: (n: number) => p.wt[3 * n]!, y: (n: number) => p.wt[3 * n + 1]!, z: (n: number) => p.wt[3 * n + 2]! };
}

/** Flexion from straight, degrees. Use joint centres rather than local bone axes. */
function bend(p: PoseData, a: number, b: number, c: number): number {
  const v = (i: number) => new Vector3().fromArray(p.wt, i * 3);
  return v(b).sub(v(a)).angleTo(v(c).sub(v(b))) * 180 / Math.PI;
}
function valid(p: PoseData): void {
  assert.ok(p.wt.every(Number.isFinite) && p.wr.every(Number.isFinite) && p.r.every(Number.isFinite) && p.hip.every(Number.isFinite));
  for (let i = 0; i < p.r.length; i += 4) {
    const norm = Math.hypot(p.r[i]!, p.r[i + 1]!, p.r[i + 2]!, p.r[i + 3]!);
    assert.ok(Math.abs(norm - 1) < 0.001, 'unit joint rotation ' + rig.names[i / 4]);
  }
  for (const s of legs) {
    assert.ok(bend(p, s.thigh, s.calf, s.foot) < 145, 'knee');
    assert.ok(bend(p, s.upperarm, s.lowerarm, s.hand) < 150, 'elbow');
  }
}

test('0–8 m/s, including both crossfades, stays finite with planted balls and a continuous stride', () => {
  const { k, m, p, y, z } = actor();
  let last = m.stride(0), worst = 0, contacts = 0;
  for (let n = 0; n <= 80; n++) {
    k.speed = n / 10;
    const stride = m.stride(k.speed);
    assert.ok(stride > 1 && stride < 6 && Math.abs(stride - last) < 0.24);
    last = stride;
    const from = [NaN, NaN];
    for (let i = 0; i < 96; i++) {
      k.phase = i / 96; k.time += 1 / 120;
      m.foot(k, n === 0 ? 1 : 0);
      valid(p);
      if (n === 0) continue;
      for (let j = 0; j < 2; j++) {
        const ball = legs[j]!.ball, gap = y(ball) - rig.bindT[ball * 3 + 1]!;
        assert.ok(gap > -0.001, 'toe below the sole at ' + k.speed);
        if (gap > 0.008) { from[j] = NaN; continue; }
        const at = z(ball) + stride * k.phase;
        if (Number.isNaN(from[j])) from[j] = at;
        else { worst = Math.max(worst, Math.abs(at - from[j]!)); contacts++; }
      }
    }
  }
  assert.ok(contacts > 2000 && worst < 0.005, 'stance drift ' + worst);
  console.log('steady stance samples', contacts, 'peak longitudinal drift (mm)', worst * 1000);
});

test('distance integration preserves world contact through acceleration and deceleration at 30/60/120 Hz', () => {
  for (const hz of [30, 60, 120]) {
    const { m, k, p, y, z } = actor(), plant = new Plant(rig, b, () => 0);
    const from = [NaN, NaN];
    let distance = 0, worst = 0, samples = 0;
    for (let i = 0; i < hz * 4; i++) {
      k.time = i / hz; k.speed = 4 * (2 - Math.abs(k.time - 2)); k.ahead = k.time < 2 ? 4 : -4;
      distance += k.speed / hz;
      k.phase = (k.phase + k.speed / hz / m.stride(k.speed)) % 1;
      m.foot(k, 0);
      plant.apply(p, 0, 0, distance, -Math.PI, 0, 1 / hz);
      valid(p);
      for (let j = 0; j < 2; j++) {
        const ball = legs[j]!.ball, at = z(ball) + distance;
        if (y(ball) - rig.bindT[ball * 3 + 1]! > 0.008) from[j] = NaN;
        else if (Number.isNaN(from[j])) from[j] = at;
        else { samples++; worst = Math.max(worst, Math.abs(at - from[j]!)); }
      }
    }
    assert.ok(samples > hz && worst < 0.003, hz + ' Hz, slip ' + worst);
  }
});

test('both player rigs cross the loop and half-loop seams without an ankle jump', async () => {
  const earlier = (await movesOf('actors/hero/hero.lod0.glb')).moves;
  for (const moves of [set, earlier]) {
    const pose = createPose(moves.rig), bones = bonesOf(moves.rig);
    const hero = new HeroMoves(moves, bones, pose), { k } = actor();
    for (const speed of [1.5, 2.7, 4, 6.2, 7.2]) for (const seam of [0.5, 1]) {
      k.speed = speed; k.phase = seam - 0.00001; hero.foot(k, 0);
      const before = pose.wt.slice();
      k.phase = (seam + 0.00001) % 1; hero.foot(k, 0); valid(pose);
      for (const foot of [bones.l.foot, bones.r.foot]) {
        const a = new Vector3().fromArray(before, foot * 3), v = new Vector3().fromArray(pose.wt, foot * 3);
        assert.ok(a.distanceTo(v) < 0.001, 'ankle seam at ' + speed);
      }
    }
  }
});

test('a tight pivot yields continuously at the anchor limit and a respawn clears the old floor', () => {
  const { m, k, p, x, y, z } = actor(1.5);
  let floor = 0;
  const plant = new Plant(rig, b, () => floor);
  let px = 0, pz = 0, lastX = NaN, lastZ = 0, peak = 0;
  k.turn = 8;
  for (let i = 0; i < 240; i++) {
    const yaw = k.turn * (i + 1) / 60, c = -Math.cos(yaw), s = -Math.sin(yaw);
    px += s * k.speed / 60; pz += c * k.speed / 60;
    k.phase = (k.phase + k.speed / 60 / m.stride(k.speed)) % 1;
    m.foot(k, 0); plant.apply(p, px, 0, pz, yaw, 0, 1 / 60);
    if (y(b.l.ball) - rig.bindT[b.l.ball * 3 + 1]! >= 0.008) { lastX = NaN; continue; }
    const bx = px + c * x(b.l.ball) + s * z(b.l.ball), bz = pz - s * x(b.l.ball) + c * z(b.l.ball);
    if (Number.isFinite(lastX)) peak = Math.max(peak, Math.hypot(bx - lastX, bz - lastZ));
    lastX = bx; lastZ = bz;
  }
  assert.ok(peak < 0.055, 'pivot jumped ' + peak);
  floor = 10; k.turn = k.speed = 0; m.foot(k, 1);
  const rest = y(b.hip); plant.apply(p, 25, floor, 0, 0, 1, 1 / 60);
  assert.ok(Math.abs(y(b.hip) - rest) < 0.02);
});

test('a static source take is rejected before resampling divides by zero', () => {
  const c = raw.walk, r = c.r.slice(), hip = c.hip.slice(), size = rig.names.length * 4;
  for (let f = 1; f < c.frames; f++) { r.copyWithin(f * size, 0, size); hip.copyWithin(f * 3, 0, 3); }
  assert.throws(() => evenGait(rig, { ...c, r, hip }), /ground travel|stride/);
});

test('sprint drives the chest, counter-rotates the shoulders and pumps a loosely closed fist', () => {
  const { m, p, k, y, z, x } = actor(7.2);
  let high = 0, heel = 0, min = Infinity, max = 0;
  for (let i = 0; i < 120; i++) {
    k.phase = i / 120; m.foot(k, 0);
    const elbow = bend(p, b.l.upperarm, b.l.lowerarm, b.l.hand);
    min = Math.min(min, elbow); max = Math.max(max, elbow);
    assert.ok(Math.abs(x(b.l.lowerarm) - x(b.l.upperarm)) < 0.10, 'elbows close to ribs');
    assert.ok(z(b.neck) - z(b.hip) > 0.135);
    if (i === 0 || i === 60) {
      const hip = z(b.l.thigh) - z(b.r.thigh), shoulder = z(b.l.upperarm) - z(b.r.upperarm);
      assert.ok(hip * shoulder < -0.004 && (z(b.l.hand) - z(b.r.hand)) * hip < 0);
    }
    high = Math.max(high, y(b.l.calf)); heel = Math.max(heel, y(b.l.foot));
    for (const hand of ['l', 'r']) {
      const at = rig.index.get('index_02_' + hand)! * 4;
      let dot = 0;
      for (let j = 0; j < 4; j++) dot += p.r[at + j]! * rig.restR[at + j]!;
      const curl = 2 * Math.acos(Math.min(1, Math.abs(dot)));
      assert.ok(curl > 0.95 && curl < 1.6, 'finger curl ' + curl);
    }
  }
  assert.ok(high > 0.79 && heel > 0.60, 'knee drive and heel recovery');
  assert.ok(min > 78 && max < 104 && max - min > 15);
});

test('drive, braking and skid move weight fore and aft without a discontinuity at skid onset', () => {
  const { m, p, k, y, z } = actor(5);
  k.phase = 0.25; m.foot(k, 0);
  const at = z(b.hip), tall = y(b.hip);
  k.ahead = 20; m.foot(k, 0);
  assert.ok(z(b.hip) > at + 0.08 && z(b.neck) > z(b.hip) + 0.13);
  k.ahead = -19;
  const hand = new Vector3(), previous = new Vector3();
  for (let i = 0; i <= 100; i++) {
    k.skid = i / 100; m.foot(k, 0); valid(p);
    hand.fromArray(p.wt, b.l.hand * 3);
    if (i > 0) assert.ok(hand.distanceTo(previous) < 0.025, 'hand snap at ' + k.skid);
    previous.copy(hand);
  }
  assert.ok(y(b.hip) < tall - 0.07 && z(b.hip) < at - 0.06);
  assert.ok(z(b.l.foot) - z(b.hip) > 0.48 && y(b.l.foot) < 0.13);
  assert.ok(z(b.neck) < z(b.hip) - 0.06, 'chest rocks back');
});

test('corner bank and forward gaze follow both turn signs without exceeding the lean limit', () => {
  const { m, k, p, x } = actor(7);
  const out = new Float32Array(3);
  for (const turn of [-8, -1.4, 1.4, 8]) {
    k.turn = turn; k.phase = 0.25; m.foot(k, 0); valid(p);
    const bank = x(b.hip) * Math.sign(turn);
    assert.ok(bank > 0.28 && bank < 0.45);
    qrot(out, 0, p.wr, b.head * 4, 0, 0, 1);
    assert.ok(out[0]! * Math.sign(turn) > 0.07, 'the head leads');
  }
});

test('jump keeps its lead leg across phase wrap, opens both arms and extends before contact', () => {
  const { m, p, k, x, y, z } = actor(7);
  let width = 0, high = 0;
  for (let i = 0; i <= 40; i++) {
    k.airS = 0.08 + i / 60; k.phase = (0.49 + i / 24) % 1; k.rise = 6 - i * 0.3; k.time = k.airS;
    m.air(k); valid(p);
    if (i === 0) { width = x(b.l.hand) - x(b.r.hand); high = y(b.hip); assert.ok(y(b.l.foot) > 0.46); }
    assert.ok(z(b.l.foot) > z(b.r.foot) + 0.18, 'lead swapped in flight');
  }
  assert.ok(y(b.hip) < high - 0.03 && y(b.l.foot) < 0.14 && y(b.r.foot) < 0.14);
  assert.ok(x(b.l.hand) - x(b.r.hand) > width + 0.22);
  m.foot(k, 0); k.phase = 0.86; k.airS = 0.1; k.rise = 4; m.air(k);
  assert.ok(z(b.r.foot) > z(b.l.foot));
});

test('real Hero.frame landing spring compresses, rebounds and settles on the skinned student', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), feel = calmFeel();
  const me = { vehicle: null, downedS: 0, id: 1, velocity: new Vector3() };
  const body = { profile: 'foot', grounded: true, feel, stamina: 1 };
  const s = { scene, camera, entities: { get: () => me, playerId: 1 }, physics: { character: () => body }, input: { value: () => 0 },
    events: { on: () => () => {} }, world: { ground: () => ({ y: 0 }) } } as unknown as Services;
  const traffic = new Traffic(scene), hero = new Hero(s, student, set, traffic, fit);
  const v = { x: 0, y: 0, z: 0, speed: 0, turn: 0, yaw: 0, moved: 0 } as Visual;
  const hip = hero.root.getObjectByName('mixamorigHips')!, at = new Vector3();
  const frame = () => { hero.frame(v, 1, 1 / 120, 0); return hip.getWorldPosition(at).y; };
  try {
    for (let i = 0; i < 30; i++) frame();
    const start = frame(); feel.shock = 10;
    let bottom = start, recovery = 0;
    for (let i = 0; i < 120; i++) {
      const height = frame(); bottom = Math.min(bottom, height);
      if (i > 24) recovery = Math.max(recovery, height);
    }
    assert.ok(start - bottom > 0.06 && start - bottom < 0.15);
    assert.ok(recovery > bottom + 0.065 && Math.abs(frame() - start) < 0.02);
    const { m, k, y } = actor(); m.foot(k, 1); const rest = y(b.hip);
    k.sink = -0.009; m.foot(k, 1); assert.ok(y(b.hip) > rest + 0.007, 'signed rebound retained');
  } finally { hero.dispose(); traffic.dispose(); }
});

test('fatigue changes the rest posture without high frequency flutter after two hours', () => {
  const { m, k, y, z } = actor();
  let last = 0, first = 0;
  for (let i = 0; i <= 120; i++) {
    k.tired = i / 120; k.time = 7200 + i / 60; m.foot(k, 1);
    const lean = Math.atan2(z(b.neck) - z(b.hip), y(b.neck) - y(b.hip));
    if (i === 0) first = lean; else assert.ok(Math.abs(lean - last) < 0.012, 'fatigue flutter');
    last = lean;
  }
  assert.ok(last > first + 0.07);
});

test('Rapier stair treads support moving feet in both directions without a one-frame root step', async () => {
  await RAPIER.init();
  for (const sign of [1, -1]) {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    try {
      const tread = 0.34, rise = sign * 0.16;
      for (let i = -3; i < 26; i++) {
        world.createCollider(RAPIER.ColliderDesc.cuboid(1, 0.08, tread / 2).setTranslation(0, i * rise - 0.08, (i + 0.5) * tread));
      }
      world.step();
      const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
      let hits = 0;
      const plant = new Plant(rig, b, (x, z, top) => {
        ray.origin.x = x; ray.origin.y = top; ray.origin.z = z;
        const h = world.castRay(ray, 0.7, true);
        if (!h) return null;
        hits++; return top - h.timeOfImpact;
      });
      const { k, m, p, y, z } = actor(1.35);
      let prev = 0, hip = 0, peak = 0, hop = 0, error = 0, samples = 0, dist = 0;
      for (let i = 0; i < 320; i++) {
        k.time += 1 / 60; dist += k.speed / 60;
        k.phase = (k.phase + k.speed / 60 / m.stride(k.speed)) % 1;
        const root = Math.floor(dist / tread) * rise;
        m.foot(k, 0);
        const gap = y(b.l.ball) - rig.bindT[b.l.ball * 3 + 1]!;
        plant.apply(p, 0, root, dist, -Math.PI, 0, 1 / 60); valid(p);
        const current = y(b.l.foot) + root, pelvis = y(b.hip) + root;
        if (i > 0) { peak = Math.max(peak, Math.abs(current - prev)); hop = Math.max(hop, Math.abs(pelvis - hip)); }
        if (gap < 0.008) {
          const target = Math.floor((dist + z(b.l.ball)) / tread) * rise;
          error = Math.max(error, Math.abs(y(b.l.ball) - rig.bindT[b.l.ball * 3 + 1]! - gap + root - target));
          samples++;
        }
        prev = current; hip = pelvis;
      }
      console.log('Rapier riser', rise, 'max ankle/hip step, support error (m)', peak, hop, error);
      assert.ok(hits > 250 && samples > 100, 'moving contacts were queried');
      assert.ok(peak < 0.065 && hop < 0.045 && error < 0.05);
    } finally { world.free(); }
  }
});

test('slope pitch follows grade, steep edges stay level and release discards an unfinished pivot', () => {
  for (const grade of [-0.22, 0.22]) {
    const { k, m, p, y, z } = actor();
    const plant = new Plant(rig, b, (_x, z) => z * grade);
    for (let i = 0; i < 40; i++) {
      m.foot(k, 1); plant.apply(p, 0, 0, 0, -Math.PI, 1, 1 / 60);
    }
    const rise = y(b.l.ball) - y(b.l.foot) - (rig.bindT[b.l.ball * 3 + 1]! - rig.bindT[b.l.foot * 3 + 1]!);
    assert.ok(rise * Math.sign(grade) > 0.02 && Math.abs(rise) < 0.05);
    assert.ok(Math.abs(y(b.l.foot) - rig.bindT[b.l.foot * 3 + 1]! - grade * z(b.l.foot)) < 0.012);
    m.foot(k, 1); plant.apply(p, 0, 0, 0, -Math.PI + 0.9, 1, 1 / 60);
    assert.ok(plant.stepping); plant.release(); assert.ok(!plant.stepping);
  }
  const { m, p, k, y } = actor(), plant = new Plant(rig, b, (x, z) => x < 0 ? NaN : z > 0.22 ? 0.16 : 0);
  for (let i = 0; i < 30; i++) { m.foot(k, 1); plant.apply(p, 0, 0, 0, -Math.PI, 1, 1 / 60); }
  valid(p);
  assert.ok(Math.abs(y(b.l.ball) - rig.bindT[b.l.ball * 3 + 1]!) < 0.01);
});

test('simulation handover rechecks the pavement and bounds the rise over a kerb', () => {
  let rays = 0;
  const footing = new Footing({ physics: { raycast: () => {
    rays++;
    return { point: { y: rays === 1 ? -0.26 : 0.25 }, normal: { y: 1 }, entity: null } as never;
  } } });
  const p = createPerson(), v = { fromSim: true, x: 0, z: 0, y: 0, speed: 0, yaw: 0, distance: 10 } as Visual;
  footing.lift(p, v, 1 / 60); v.fromSim = false;
  const prior = footing.lift(p, v, 1 / 60); v.fromSim = true;
  const next = footing.lift(p, v, 1 / 60);
  assert.equal(rays, 2); assert.ok(next > prior && next - prior < 0.038);
});

test('combat and vault retain their targets, other states are independent of a preceding sprint', () => {
  const { p, m, k, y } = actor(7.2), plant = new Plant(rig, b, () => 0.18);
  k.phase = 0.14; k.time = 0.5;
  try {
    for (const move of ['jab', 'cross', 'kick', 'bump', 'sweep', 'tackle', 'vault'] as const) {
      Object.assign(heroAction, { move, driven: true, t: 0.1, hit: 0.1, length: 0.32, u: 0.5, handY: 1, handZ: 0.1 });
      if (move === 'vault') m.air(k); else m.foot(k, 0);
      assert.ok(p.wt.every(Number.isFinite));
      const before = p.r.slice();
      plant.apply(p, 0, 0, 0, 0, 1, 1 / 60);
      assert.deepEqual(p.r, before, move + ' overridden by planting');
      if (move === 'kick') assert.ok(y(b.r.foot) > 0.9);
    }
  } finally { calmAction(); }
  const clean = actor();
  k.feel = calmFeel();
  for (const pose of ['skate', 'chair', 'bike', 'board', 'mount', 'down', 'getUp'] as const) {
    m.foot(k, 0);
    for (const a of [m, clean.m]) {
      if (pose === 'down' || pose === 'getUp') a[pose](0.6);
      else if (pose === 'bike' || pose === 'board') a.bike(k, pose === 'board', 0.4);
      else a[pose](k);
    }
    assert.deepEqual(p.r, clean.p.r, pose); assert.deepEqual(p.hip, clean.p.hip, pose);
  }
});

test('locomotion frame methods create no arrays, objects, closures or typed-array views', () => {
  // Inspect executable JS after Node strips types. Heap deltas also count JIT
  // number boxing, unrelated GC and allocations in the supplied ground query.
  const forbidden = new Set(['ArrayExpression', 'ObjectExpression', 'NewExpression', 'ArrowFunctionExpression',
    'FunctionExpression', 'FunctionDeclaration', 'SpreadElement', 'TemplateLiteral']);
  function check(node: unknown, method: string): void {
    if (!node || typeof node !== 'object') return;
    const n = node as { type?: string; callee?: { property?: { name?: string } } };
    if (n.type) assert.ok(!forbidden.has(n.type), method + ' allocates via ' + n.type);
    if (n.type === 'CallExpression') assert.doesNotMatch(n.callee?.property?.name ?? '', /^(map|filter|slice|subarray|bind|concat|from|entries|keys|values)$/);
    for (const child of Object.values(node)) check(child, method);
  }
  for (const [cls, names] of [
    [HeroMoves, 'run fast stride foot targets clock act fist aim swing brace slide weight head breathe air'],
    [Plant, 'apply surface release stepping'], [Footing, 'lift'],
  ] as const) {
    const tree = parseAst(cls.toString()).body[0]!;
    assert.ok(tree.type === 'ClassDeclaration');
    const methods = tree.body.body;
    for (const name of names.split(' ')) {
      const method: (typeof methods)[number] | undefined = methods.find(d => d.type === 'MethodDefinition' && d.key.type === 'Identifier' && d.key.name === name);
      assert.ok(method?.type === 'MethodDefinition', name);
      check(method.value.body, cls.name + '.' + name);
    }
  }
});
