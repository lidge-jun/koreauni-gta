import { HIP, createPose, forwardKinematics, qdiv, qmul, qrot, reach, sample, setWorld, turnBone } from './pose.ts';
import type { Clip, PoseData, Rig } from './pose.ts';
import { evenGait, footing, standing } from './gait.ts';
import type { Footing } from './gait.ts';

/** Everything a body can do. Crowd textures hold one block of rows per name; the order is the row order. */
export const MOVES = [
  'idle', 'idleB', 'talk', 'talkB', 'call', 'text', 'wait', 'umbrellaIdle', 'walk', 'walkB', 'walkCall', 'walkText', 'umbrella', 'jog', 'sprint', 'panic', 'dodge', 'cower', 'fall', 'lie', 'rise', 'stagger', 'sit', 'drive', 'ride', 'stand', 'straddle', 'chair', 'carry',
] as const;
export type Move = (typeof MOVES)[number];
export interface MoveSet { readonly rig: Rig; readonly clips: Readonly<Record<Move, Clip>>; /** metres per loop of the walking and running moves, 0 elsewhere */ readonly stride: Readonly<Record<Move, number>>; /** the foot that carries the body in walking moves */ readonly footing: Readonly<Partial<Record<Move, Footing>>>; /** where both feet rest in all other moves, metres ahead */ readonly rest: Readonly<Partial<Record<Move, readonly [number, number]>>>; /** hand poses that props are fitted to */ readonly grips: { phone: Grip; umbrella: Grip } }
/** Where a held thing sits relative to a bone, in the rest pose of the model. */
export interface Grip { readonly bone: number; readonly q: Float32Array; readonly t: Float32Array }

/** Clip names of the shared animation file. */
export const SOURCE = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', talk: 'Idle_Talking_Loop', sit: 'Sitting_Idle_Loop', drive: 'Driving_Loop', hit: 'Hit_Chest', fall: 'Death01', call: 'Idle_TalkingPhone_Loop', knock: 'Hit_Knockback', carry: 'Walk_Carry_Loop' } as const;
export type SourceClips = Readonly<Record<keyof typeof SOURCE, Clip>>;

/** Bones as numbers, looked up once. l and r are the body's own left and right; the model faces +z and its left is +x. */
export function bonesOf(rig: Rig) {
  const b = (n: string): number => rig.index.get(n)!, side = (s: string) => ({ clavicle: b('clavicle_' + s), upperarm: b('upperarm_' + s), lowerarm: b('lowerarm_' + s), hand: b('hand_' + s), thigh: b('thigh_' + s), calf: b('calf_' + s), foot: b('foot_' + s), ball: b('ball_' + s) });
  return { hip: HIP, spine: [b('spine_01'), b('spine_02'), b('spine_03')] as const, neck: b('neck_01'), head: b('head'), l: side('l'), r: side('r') };
}
export type Bones = ReturnType<typeof bonesOf>;
/** 1 for the given subtrees, 0 elsewhere. */
export function maskOf(rig: Rig, roots: readonly number[], value = 1): Float32Array { const m = new Float32Array(rig.names.length); for (const r of roots) m.fill(value, r, rig.end[r]!); return m; }

/** Plays a function over every frame of a base clip and stores the result as a new clip. */
function derive(rig: Rig, name: string, base: Clip, frames: number, loop: boolean, length: number, edit: (p: PoseData, u: number) => void): Clip {
  const n = rig.names.length, p = createPose(rig), r = new Float32Array(frames * n * 4), hip = new Float32Array(frames * 3);
  for (let f = 0; f < frames; f++) { const u = loop ? f / frames : f / (frames - 1); sample(p, base, u); forwardKinematics(rig, p); edit(p, u); r.set(p.r, f * n * 4); hip.set(p.hip, f * 3); }
  return { name, frames, length, loop, r, hip };
}
const wave = (u: number, k = 1, shift = 0): number => Math.sin((u * k + shift) * Math.PI * 2);
const Q = new Float32Array(4);

/** Curls the fingers of one hand around something. amount 0..1.5 */
function grip(rig: Rig, p: PoseData, s: 'l' | 'r', amount: number): void {
  for (const f of ['index', 'middle', 'ring', 'pinky']) for (const [i, a] of [[1, 0.9], [2, 1.2], [3, 0.7]] as const) { const b = rig.index.get(f + '_0' + i + '_' + s); if (b !== undefined) curl(rig, p, b, a * amount); }
  for (const i of [2, 3]) { const b = rig.index.get('thumb_0' + i + '_' + s); if (b !== undefined) curl(rig, p, b, 0.35 * amount); }
}
/** Bends one joint about its own x axis. */
function curl(rig: Rig, p: PoseData, b: number, angle: number): void {
  Q[0] = Math.sin(angle / 2); Q[1] = 0; Q[2] = 0; Q[3] = Math.cos(angle / 2); const o = b * 4; T[0] = rig.restR[o]!; T[1] = rig.restR[o + 1]!; T[2] = rig.restR[o + 2]!; T[3] = rig.restR[o + 3]!; qmul(p.r, o, T, 0, Q, 0);
}
const T = new Float32Array(4);

export interface Seat { /** hip joint, model space, metres above the point the actor is placed at and ahead of it */ readonly hip: readonly [number, number]; /** forward bend of the back, radians */ readonly bend: number; readonly hands: readonly [number, number, number]; readonly feet: readonly [number, number, number]; /** side of the knees: 0 straight ahead, 1 fully outwards */ readonly knees: number; readonly grip: number; /** hands hold a handlebar */ readonly bar?: true }
/** Hands and feet are given for the left side as x, y, z (z ahead). */
export const SEATS: Readonly<Record<'ride' | 'stand' | 'straddle' | 'chair' | 'drive', Seat>> = {
  ride: { hip: [0.83, -0.14], bend: 0.12, hands: [0.31, 1.035, 0.145], feet: [0.13, 0.36, 0.20], knees: 0.12, grip: 1.45, bar: true },
  stand: { hip: [1.0, -0.20], bend: 0.1, hands: [0.21, 1.10, 0.26], feet: [0.03, 0.2, 0.02], knees: 0.15, grip: 1.45, bar: true },
  straddle: { hip: [1.30, -0.06], bend: 0.35, hands: [0.13, 1.30, 0.40], feet: [0.36, 0.62, -0.16], knees: 0.85, grip: 1.3 },
  chair: { hip: [0.56, -0.04], bend: 0.02, hands: [0.30, 0.70, 0.12], feet: [0.13, 0.08, 0.42], knees: 0.15, grip: 0.7 },
  drive: { hip: [0.52, 0], bend: -0.12, hands: [0.17, 0.885, 0.42], feet: [0.12, 0.16, 0.78], knees: 0.2, grip: 1.3 },
};
/** Points the fingers of a hand along a direction in model space. */
function aim(rig: Rig, p: PoseData, h: number, x: number, y: number, z: number): void {
  const c = h + 1, w = p.wt, ax = w[c * 3]! - w[h * 3]!, ay = w[c * 3 + 1]! - w[h * 3 + 1]!, az = w[c * 3 + 2]! - w[h * 3 + 2]!, la = Math.hypot(ax, ay, az), l = Math.hypot(x, y, z);
  if (!(la > 1e-8) || !(l > 1e-8) || !Number.isFinite(la + l)) return;
  const cx = (ay * z - az * y) / (la * l), cy = (az * x - ax * z) / (la * l), cz = (ax * y - ay * x) / (la * l), s = Math.hypot(cx, cy, cz), d = Math.min(1, Math.max(-1, (ax * x + ay * y + az * z) / (la * l)));
  if (s > 1e-4) turnBone(rig, p, h, cx / s, cy / s, cz / s, Math.atan2(s, d)); else if (d < 0) {
    if (Math.abs(ax) <= Math.abs(ay) && Math.abs(ax) <= Math.abs(az)) turnBone(rig, p, h, 0, -az / la, ay / la, Math.PI);
    else if (Math.abs(ay) <= Math.abs(az)) turnBone(rig, p, h, -az / la, 0, ax / la, Math.PI);
    else turnBone(rig, p, h, -ay / la, ax / la, 0, Math.PI);
  }
}
/** How much higher the ankles of a body are than those of the people the seats were made for, whose soles lie 8.8 cm below, metres. */
export const ankles = (rig: Rig): number => Math.max(0, rig.bindT[rig.index.get('foot_l')! * 3 + 1]! - 0.088);
/** Puts a body on a seat. base is any sitting or standing pose already in p. */
export function seat(rig: Rig, b: Bones, p: PoseData, s: Seat, lean = 0, weight = 1): void {
  const drop = p.wt[b.hip * 3 + 1]! + (s.hip[0] - p.wt[b.hip * 3 + 1]!) * weight, ahead = p.wt[b.hip * 3 + 2]! + (s.hip[1] - p.wt[b.hip * 3 + 2]!) * weight;
  setHip(rig, p, p.wt[b.hip * 3]! * (1 - weight), drop, ahead);
  for (const [i, k] of [[0, 0.4], [1, 0.35], [2, 0.25]] as const) { turnBone(rig, p, b.spine[i], 1, 0, 0, s.bend * k * weight); turnBone(rig, p, b.spine[i], 0, 0, 1, -lean * k); }
  turnBone(rig, p, b.neck, 1, 0, 0, -s.bend * 0.6 * weight); turnBone(rig, p, b.neck, 0, 0, 1, lean * 0.6);
  for (const [side, x] of [[b.l, 1], [b.r, -1]] as const) {
    reach(rig, p, side.thigh, side.calf, side.foot, s.feet[0] * x, s.feet[1] + ankles(rig), s.feet[2], x * s.knees, 0.25, 1 - s.knees * 0.6, weight); level(rig, p, side.foot, weight);
    reach(rig, p, side.upperarm, side.lowerarm, side.hand, s.hands[0] * x, s.hands[1], s.hands[2], x * 0.7, -0.7, -0.35, weight);
    // Knuckles point over the bar, so that the fingers close around it.
    if (s.bar && weight > 0.5) aim(rig, p, side.hand, -x * 0.12, -0.22, 1);
  }
  if (weight > 0.5) { grip(rig, p, 'l', s.grip); grip(rig, p, 'r', s.grip); forwardKinematics(rig, p, b.l.hand, rig.end[b.l.hand]!); forwardKinematics(rig, p, b.r.hand, rig.end[b.r.hand]!); }
}
/** Moves the pelvis to a model-space point. */
export function setHip(rig: Rig, p: PoseData, x: number, y: number, z: number): void {
  // local = conj(root) * (target - root position)
  const q = p.wr, dx = x - p.wt[0]!, dy = y - p.wt[1]!, dz = z - p.wt[2]!; Q[0] = -q[0]!; Q[1] = -q[1]!; Q[2] = -q[2]!; Q[3] = q[3]!; qrot(p.hip, 0, Q, 0, dx, dy, dz); forwardKinematics(rig, p, HIP);
}
/** Foot sole flat on the ground, keeping its direction from the rest pose. */
export function level(rig: Rig, p: PoseData, foot: number, weight = 1, pitch = 0): void {
  Q[0] = Math.sin(pitch / 2); Q[1] = 0; Q[2] = 0; Q[3] = Math.cos(pitch / 2); qmul(L, 0, Q, 0, rig.bindR, foot * 4); setWorld(rig, p, foot, L, weight);
}
const L = new Float32Array(4);

export function buildMoves(rig: Rig, raw: SourceClips): MoveSet {
  const even = { walk: evenGait(rig, raw.walk), jog: evenGait(rig, raw.jog), sprint: evenGait(rig, raw.sprint), carry: evenGait(rig, raw.carry) }, src: SourceClips = { ...raw, walk: even.walk.clip, jog: even.jog.clip, sprint: even.sprint.clip, carry: even.carry.clip };
  const b = bonesOf(rig), up = maskOf(rig, [b.r.clavicle, b.neck]), breathe = (p: PoseData, u: number, k = 1): void => { turnBone(rig, p, b.spine[2], 1, 0, 0, -0.012 * k * wave(u)); };
  const over = (p: PoseData, c: Clip, u: number, mask: Float32Array): void => { sample(p, c, u, 1, mask); forwardKinematics(rig, p); };
  const like = (name: string, c: Clip, edit: (p: PoseData, u: number) => void, frames = c.frames, length = c.length): Clip => derive(rig, name, c, frames, c.loop, length, edit);
  // Chest as the frame of reference for things held in front of the body, so they follow the walk without swinging with the arms.
  const chest = (p: PoseData, x: number, y: number, z: number): readonly [number, number, number] => { const s = b.spine[2]; qdiv(Q, 0, rig.bindR, s * 4, p.wr, s * 4); const k = 0.35, w = p.wt; void Q; return [w[s * 3]! * k + x, w[s * 3 + 1]! + y, w[s * 3 + 2]! * k + z]; };
  const tall = rig.bindT[b.head * 3 + 1]! / 1.55;
  const text = (p: PoseData, u: number): void => {
    turnBone(rig, p, b.neck, 1, 0, 0, 0.30); turnBone(rig, p, b.head, 1, 0, 0, 0.22 + 0.02 * wave(u, 2)); const [x, y, z] = chest(p, -0.07, -0.03 * tall, 0.30);
    reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, x, y - 0.05, z, -0.55, -0.8, -0.2); grip(rig, p, 'r', 0.55); reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, 0.05, y - 0.07 + 0.006 * wave(u, 5), z - 0.01, 0.6, -0.8, -0.2); grip(rig, p, 'l', 0.6); aim(rig, p, b.r.hand, 0.2, 0.85, 0.5); aim(rig, p, b.l.hand, -0.45, 0.75, 0.5);
  };
  const hold = (p: PoseData, u: number, k: number): void => { const [x, y, z] = chest(p, -0.16, -0.02 * tall, 0.23); reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, x, y + 0.008 * k * wave(u, 2), z, -0.8, -0.8, -0.1); grip(rig, p, 'r', 1.25); aim(rig, p, b.r.hand, 0.75, 0.35, 0.55); };
  const run = (p: PoseData, u: number, power = 1): void => {
    // A runner drives from the chest and pumps the elbows in opposite phases.
    turnBone(rig, p, b.spine[0], 1, 0, 0, 0.08 * power); turnBone(rig, p, b.spine[1], 1, 0, 0, 0.14 * power); turnBone(rig, p, b.spine[2], 1, 0, 0, 0.05 * power);
    turnBone(rig, p, b.neck, 0, 1, 0, 0.08 * power * wave(u, 1, 0.1));
    for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) {
      const shoulder = s.clavicle * 3, pump = wave(u, 2, x > 0 ? 0 : 0.5), forward = 0.15 * power * pump;
      reach(rig, p, s.upperarm, s.lowerarm, s.hand, p.wt[shoulder]! + x * (0.20 + 0.03 * power), p.wt[shoulder + 1]! - 0.20 + 0.08 * power * pump, p.wt[shoulder + 2]! + forward, x, 0.15, -0.35, 0.96);
    }
  };
  const evade = (p: PoseData, u: number): void => {
    // Out of the way of a car: the chest leans back and turns away, both hands come up in front of it.
    turnBone(rig, p, b.spine[0], 1, 0, 0, -0.16); turnBone(rig, p, b.spine[1], 0, 1, 0, -0.30); turnBone(rig, p, b.neck, 0, 1, 0, -0.42 + 0.05 * wave(u, 2)); turnBone(rig, p, b.neck, 1, 0, 0, 0.10); const h = b.head * 3;
    reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, p.wt[h]! - 0.17, p.wt[h + 1]! - 0.20 + 0.02 * wave(u, 2), p.wt[h + 2]! + 0.34, -0.8, -0.8, -0.1, 0.9); reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, p.wt[h]! + 0.24, p.wt[h + 1]! - 0.34 + 0.03 * wave(u, 2, 0.2), p.wt[h + 2]! + 0.30, 0.9, -0.7, -0.2, 0.85); grip(rig, p, 'r', 0.15); grip(rig, p, 'l', 0.15);
  };
  const crouch = (p: PoseData, u: number): void => {
    const foot = [b.l, b.r].map((s) => [p.wt[s.foot * 3]!, p.wt[s.foot * 3 + 1]!, p.wt[s.foot * 3 + 2]!] as const); setHip(rig, p, 0, rig.bindT[b.hip * 3 + 1]! * 0.50 + 0.006 * wave(u, 6), -0.16);
    for (const s of b.spine) turnBone(rig, p, s, 1, 0, 0, 0.36); turnBone(rig, p, b.neck, 1, 0, 0, 0.3);
    [b.l, b.r].forEach((s, i) => { const f = foot[i]!, x = i === 0 ? 1 : -1; reach(rig, p, s.thigh, s.calf, s.foot, f[0] * 1.15, f[1] + (i ? 0.05 : 0), f[2] + (i ? -0.14 : 0.10), x * 0.35, 0.2, 1); level(rig, p, s.foot, 1, i ? 0.5 : 0); const h = b.head * 3; reach(rig, p, s.upperarm, s.lowerarm, s.hand, p.wt[h]! + x * 0.09, p.wt[h + 1]! + 0.17, p.wt[h + 2]! + 0.0, x, 0.1, 0.5); });
  };
  const shift = (p: PoseData, u: number, k: number): void => {
    // Weight moves from one leg to the other while the feet stay where they are.
    const feet = [b.l, b.r].map((s) => [p.wt[s.foot * 3]!, p.wt[s.foot * 3 + 1]!, p.wt[s.foot * 3 + 2]!] as const), h = b.hip * 3; setHip(rig, p, p.wt[h]! + 0.035 * k * wave(u), p.wt[h + 1]! - 0.012 * k * Math.abs(wave(u)), p.wt[h + 2]!); turnBone(rig, p, b.hip, 0, 0, 1, -0.045 * k * wave(u)); turnBone(rig, p, b.spine[1], 0, 0, 1, 0.06 * k * wave(u)); turnBone(rig, p, b.neck, 0, 1, 0, 0.35 * k * wave(u, 1, 0.2) + 0.12 * wave(u, 3));
    [b.l, b.r].forEach((s, i) => { const f = feet[i]!; reach(rig, p, s.thigh, s.calf, s.foot, f[0], f[1], f[2], i ? -0.12 : 0.12, 0, 1); level(rig, p, s.foot); });
  };
  const sway = (p: PoseData, u: number): void => { turnBone(rig, p, b.spine[1], 0, 1, 0, 0.05 * wave(u)); turnBone(rig, p, b.neck, 0, 1, 0, 0.18 * wave(u, 1, 0.3)); turnBone(rig, p, b.head, 1, 0, 0, 0.06); };
  /** The stored idle stands like an athlete: feet wide, arms away from the body. People waiting on a street do not. */
  const relax = (p: PoseData, _u: number): void => {
    const hip = rig.bindT[b.hip * 3 + 1]!, wide = 0.095; setHip(rig, p, 0, hip - 0.006, p.wt[b.hip * 3 + 2]!); for (const s of b.spine) turnBone(rig, p, s, 1, 0, 0, -0.03);
    for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) {
      reach(rig, p, s.thigh, s.calf, s.foot, x * wide, rig.bindT[s.foot * 3 + 1]!, p.wt[s.foot * 3 + 2]! * 0.45 + rig.bindT[s.foot * 3 + 2]! * 0.55, x * 0.12, 0, 1); level(rig, p, s.foot);
      hang(p, s, x);
    }
  };
  /** Lets an arm hang at the side with a slightly bent elbow. */
  const hang = (p: PoseData, s: Bones['l'], x: number): void => { const w = p.wt, sx = w[s.upperarm * 3]!, sy = w[s.upperarm * 3 + 1]!, sz = w[s.upperarm * 3 + 2]!, long = (Math.hypot(...[0, 1, 2].map((i) => rig.bindT[s.lowerarm * 3 + i]! - rig.bindT[s.upperarm * 3 + i]!)) + Math.hypot(...[0, 1, 2].map((i) => rig.bindT[s.hand * 3 + i]! - rig.bindT[s.lowerarm * 3 + i]!))) * 0.965; reach(rig, p, s.upperarm, s.lowerarm, s.hand, sx + x * 0.085, sy - long * 0.985, sz + 0.055, x * 0.35, 0, -1); const d = s.hand; turnToward(p, d, x * -0.06, -1, 0.1); };
  /** Points the fingers of a hand along a direction. */
  const turnToward = (p: PoseData, h: number, x: number, y: number, z: number): void => aim(rig, p, h, x, y, z);
  /** Only the legs of relax, for moves with busy arms. */
  const stand = (p: PoseData): void => { setHip(rig, p, 0, rig.bindT[b.hip * 3 + 1]! - 0.006, p.wt[b.hip * 3 + 2]!); for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) { reach(rig, p, s.thigh, s.calf, s.foot, x * 0.10, rig.bindT[s.foot * 3 + 1]!, p.wt[s.foot * 3 + 2]! * 0.45 + rig.bindT[s.foot * 3 + 2]! * 0.55, x * 0.12, 0, 1); level(rig, p, s.foot); } };
  const calm: Clip = derive(rig, 'calm', src.idle, src.idle.frames, true, src.idle.length, relax), still = (name: string, seatName: keyof typeof SEATS, base: Clip): Clip => like(name, base, (p, u) => { seat(rig, b, p, SEATS[seatName]); breathe(p, u); });
  /** The recorded walk carries the arms wide, like someone with big muscles. Only the sideways distance of the hands changes, the swing stays. */
  const stroll = derive(rig, 'stroll', src.walk, src.walk.frames, true, src.walk.length, (p) => {
    for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) { const h = s.hand * 3, a = s.upperarm * 3, near = p.wt[a]! + x * 0.075; reach(rig, p, s.upperarm, s.lowerarm, s.hand, p.wt[h]! + (near - p.wt[h]!) * 0.8, p.wt[h + 1]! - 0.02, p.wt[h + 2]!, x * 0.3, -0.1, -1); }
  });
  const rise = derive(rig, 'rise', src.fall, 54, false, 1.8, () => {});
  { // Getting up: the fall backwards, slow at first, with a push from the ground in the middle.
    const n = rig.names.length, p = createPose(rig); for (let f = 0; f < rise.frames; f++) {
      const u = f / (rise.frames - 1), e = u * u * (3 - 2 * u); sample(p, src.fall, 1 - e * 0.98); forwardKinematics(rig, p);
      if (u > 0.28) { const push = Math.min(1, (u - 0.28) / 0.45); turnBone(rig, p, b.spine[0], 1, 0, 0, -0.18 * push); turnBone(rig, p, b.spine[1], 1, 0, 0, -0.14 * push); }
      if (u > 0.72) { sample(p, src.idle, 0, (u - 0.72) / 0.28); forwardKinematics(rig, p); }
      rise.r.set(p.r, f * n * 4); rise.hip.set(p.hip, f * 3);
    }
  }
  const flat = derive(rig, 'lie', src.fall, 30, true, 2.6, () => {}); { const n = rig.names.length, p = createPose(rig); for (let f = 0; f < flat.frames; f++) { sample(p, src.fall, 1); forwardKinematics(rig, p); breathe(p, f / flat.frames, 1.8); flat.r.set(p.r, f * n * 4); flat.hip.set(p.hip, f * 3); } }
  const clips: Record<Move, Clip> = {
    idle: like('idle', calm, (p, u) => { breathe(p, u); shift(p, u, 0.5); }, 150, 5), idleB: like('idleB', calm, (p, u) => { breathe(p, u * 2); shift(p, u, 1); turnBone(rig, p, b.neck, 1, 0, 0, 0.1 * wave(u, 2)); }, 210, 7),
    talk: like('talk', src.talk, (p) => stand(p)), talkB: like('talkB', src.talk, (p, u) => { stand(p); over(p, calm, u, maskOf(rig, [b.l.clavicle])); turnBone(rig, p, b.neck, 1, 0, 0, 0.12 * wave(u, 3) * wave(u, 1)); }), call: like('call', src.call, (p) => { stand(p); hang(p, b.l, 1); }), text: like('text', calm, (p, u) => { shift(p, u, 0.5); text(p, u); }, 120, 4),
    wait: like('wait', calm, (p, u) => { shift(p, u, 1.2); breathe(p, u * 2); }, 180, 6), umbrellaIdle: like('umbrellaIdle', calm, (p, u) => { shift(p, u, 0.5); hold(p, u, 0.3); }, 120, 4),
    walk: like('walk', stroll, () => {}), walkB: like('walkB', stroll, (p, u) => sway(p, u)), walkCall: like('walkCall', stroll, (p, u) => { over(p, src.call, u, up); }), walkText: like('walkText', stroll, text), umbrella: like('umbrella', stroll, (p, u) => hold(p, u, 1)),
    jog: like('jog', src.jog, (p, u) => run(p, u, 0.55)), sprint: like('sprint', src.sprint, (p, u) => run(p, u, 1.05)), panic: like('panic', src.jog, (p, u) => run(p, u, 1.2)), dodge: like('dodge', src.jog, evade), cower: like('cower', calm, crouch, 60, 1.6),
    fall: derive(rig, 'fall', src.fall, src.fall.frames, false, src.fall.length, () => {}), lie: flat, rise, stagger: derive(rig, 'stagger', src.knock, src.knock.frames, false, src.knock.length, () => {}), sit: like('sit', src.sit, () => {}),
    drive: still('drive', 'drive', src.drive), ride: still('ride', 'ride', src.sit), stand: like('stand', calm, (p, u) => { seat(rig, b, p, SEATS.stand); breathe(p, u); reach(rig, p, b.l.thigh, b.l.calf, b.l.foot, 0.02, 0.2 + ankles(rig), 0.16, 0.15, 0, 1); level(rig, p, b.l.foot); reach(rig, p, b.r.thigh, b.r.calf, b.r.foot, -0.03, 0.2 + ankles(rig), -0.16, -0.25, 0, 1); level(rig, p, b.r.foot); }),
    straddle: still('straddle', 'straddle', src.sit), chair: still('chair', 'chair', src.sit), carry: like('carry', src.carry, () => {}),
  };
  const legs: Readonly<Partial<Record<Move, number>>> = { walk: even.walk.stride, walkB: even.walk.stride, walkCall: even.walk.stride, walkText: even.walk.stride, umbrella: even.walk.stride, carry: even.carry.stride, jog: even.jog.stride, panic: even.jog.stride, dodge: even.jog.stride, sprint: even.sprint.stride };
  const stride = Object.fromEntries(MOVES.map((m) => [m, legs[m] ?? 0])) as Record<Move, number>, feet: Partial<Record<Move, Footing>> = {}, rest: Partial<Record<Move, readonly [number, number]>> = {}; for (const m of MOVES) if (legs[m]) feet[m] = footing(rig, clips[m]); else rest[m] = standing(rig, clips[m]);
  return { rig, clips, stride, footing: feet, rest, grips: { phone: fit(rig, clips.text, b.r.hand, [0, 0.62, -0.78], [0, 0.78, 0.62], [0.012, 0.075, 0.02]), umbrella: fit(rig, clips.umbrella, b.r.hand, [0, 0, 1], [0.10, 0.99, -0.06], [0.0, 0.0, 0.02]) } };
}
/**
 * Finds where a thing must sit in the rest pose so that it stands in the given direction while the clip plays.
 * front and up are model-space axes of the thing's z and y in the pose; offset is measured from the palm along model axes.
 */
function fit(rig: Rig, c: Clip, bone: number, front: readonly number[], up: readonly number[], offset: readonly number[]): Grip {
  const p = createPose(rig); sample(p, c, 0); forwardKinematics(rig, p);
  const lu = Math.hypot(...up), y = up.map((v) => v / lu), k = front[0]! * y[0]! + front[1]! * y[1]! + front[2]! * y[2]!; let z = front.map((v, i) => v - y[i]! * k); const lz = Math.hypot(...z); z = z.map((v) => v / lz); const x = [y[1]! * z[2]! - y[2]! * z[1]!, y[2]! * z[0]! - y[0]! * z[2]!, y[0]! * z[1]! - y[1]! * z[0]!];
  const want = quat(x, y, z), palm = bone + 1 < rig.names.length ? bone + 1 : bone, q = new Float32Array(4), t = new Float32Array(3), rel = new Float32Array(4), at = [0, 1, 2].map((i) => (p.wt[bone * 3 + i]! + p.wt[palm * 3 + i]!) / 2 + offset[i]!), inv = new Float32Array(4), d = new Float32Array(3);
  // bone-local pose of the thing, then carried to the rest pose of the bone
  qdiv(rel, 0, p.wr, bone * 4, want, 0); inv.set([-p.wr[bone * 4]!, -p.wr[bone * 4 + 1]!, -p.wr[bone * 4 + 2]!, p.wr[bone * 4 + 3]!]); qrot(d, 0, inv, 0, at[0]! - p.wt[bone * 3]!, at[1]! - p.wt[bone * 3 + 1]!, at[2]! - p.wt[bone * 3 + 2]!);
  qmul(q, 0, rig.bindR, bone * 4, rel, 0); qrot(t, 0, rig.bindR, bone * 4, d[0]!, d[1]!, d[2]!, rig.bindT[bone * 3]!, rig.bindT[bone * 3 + 1]!, rig.bindT[bone * 3 + 2]!); return { bone, q, t };
}
function quat(x: readonly number[], y: readonly number[], z: readonly number[]): Float32Array {
  const [a, b, c, d, e, f, g, h, i] = [x[0]!, y[0]!, z[0]!, x[1]!, y[1]!, z[1]!, x[2]!, y[2]!, z[2]!], t = a + e + i; let q: number[];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(h - f) / s, (c - g) / s, (d - b) / s, s / 4]; } else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (b + d) / s, (c + g) / s, (h - f) / s]; } else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / s, s / 4, (f + h) / s, (c - g) / s]; } else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / s, (f + h) / s, s / 4, (d - b) / s]; }
  return Float32Array.from(q);
}
