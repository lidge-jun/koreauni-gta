import { AnimationMixer, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { AnimationClip, Bone, Object3D } from 'three/webgpu';
import { evenGait } from './gait.ts';
import { bonesOf } from './moves.ts';
import type { MoveSet } from './moves.ts';
import { HIP, createPose, forwardKinematics, reach, sample, setWorld, turnBone } from './pose.ts';
import type { Clip, PoseData, Rig } from './pose.ts';
import { CLIP_FPS } from './rig.ts';

/**
 * The player's own model comes with a Mixamo skeleton, whose bones have other names, axes and lengths than the shared one. It gets a shared
 * skeleton with its joints exactly where the model has them. Every move is worked out on that one, feet on the ground and hands on a
 * bar included, and only turns are carried over, so nothing slides between the two.
 */
const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'] as const, cap = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const LIMBS = [['clavicle', 'Shoulder'], ['upperarm', 'Arm'], ['lowerarm', 'ForeArm'], ['hand', 'Hand'], ['thigh', 'UpLeg'], ['calf', 'Leg'], ['foot', 'Foot'], ['ball', 'ToeBase']] as const;
/** Shared bone to Mixamo bone. The loader takes the colon out of the names. */
export const MIXAMO: ReadonlyMap<string, string> = new Map<string, string>([
  ['pelvis', 'Hips'], ['spine_01', 'Spine'], ['spine_02', 'Spine1'], ['spine_03', 'Spine2'], ['neck_01', 'Neck'], ['head', 'Head'],
  ...([['_l', 'Left'], ['_r', 'Right']] as const).flatMap(([s, side]) => [...LIMBS.map(([a, b]): [string, string] => [a + s, side + b]), ...FINGERS.flatMap((f) => [1, 2, 3].map((i): [string, string] => [f + '_0' + i + s, side + 'Hand' + cap(f) + i]))]),
].map(([a, b]): [string, string] => [a!, 'mixamorig' + b!]));
/** Limbs whose rest pose is brought to that of the shared skeleton, and the joint each one points at. The trunk keeps its own posture. */
const POINTS: Readonly<Record<string, string>> = { clavicle: 'upperarm', upperarm: 'lowerarm', lowerarm: 'hand', thigh: 'calf', calf: 'foot', ...Object.fromEntries(FINGERS.flatMap((f) => [[f + '_01', f + '_02'], [f + '_02', f + '_03']])) };
/** Share of the turn of the palm that the forearm takes over, so that the sleeve does not wring at the wrist. */
const PRONATE = 0.5;
const UP = new Vector3(0, 1, 0);

/** The bones that a pose is written to. */
export interface Joints { write(p: PoseData): void }
/** A model whose skeleton is the shared one. */
export function directJoints(rig: Rig, find: (name: string) => Bone): Joints {
  const bones = rig.names.map(find);
  return { write({ r, hip }) { for (let b = 1; b < bones.length; b++) bones[b]!.quaternion.set(r[b * 4]!, r[b * 4 + 1]!, r[b * 4 + 2]!, r[b * 4 + 3]!); bones[HIP]!.position.set(hip[0]!, hip[1]!, hip[2]!); } };
}
export interface Fitted {
  /** the shared skeleton with the lengths of the model */ readonly rig: Rig;
  /** find: a bone of the copy that is drawn, by its name in the file */ joints(find: (name: string) => Bone): Joints;
  /** A looping animation of the model, played on the shared skeleton. */ clip(c: AnimationClip): Clip;
}
/** Axes along a direction and towards a side. */
const axes = (dir: Vector3, side: Vector3): Quaternion => { const x = dir.clone().normalize(), z = x.clone().cross(side).normalize(); return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z)); };

/** scene: the model in its rest pose. source: the shared skeleton. */
export function fitRig(scene: Object3D, source: Rig): Fitted {
  scene.updateMatrixWorld(true); const n = source.names.length, at: Vector3[] = [new Vector3()], turn: Quaternion[] = [new Quaternion()], bones: Object3D[] = [scene], size = new Vector3();
  for (let i = 1; i < n; i++) { const name = source.names[i]!, b = scene.getObjectByName(MIXAMO.get(name) ?? '?'); if (!b) throw new Error('the model has no bone for ' + name); bones[i] = b; b.matrixWorld.decompose((at[i] = new Vector3()), (turn[i] = new Quaternion()), size); }
  const id = (name: string): number => source.index.get(name)!, own = (i: number): Vector3 => at[i]!, shared = (i: number): Vector3 => new Vector3().fromArray(source.bindT, i * 3), way = (p: (i: number) => Vector3, a: number, b: number): Vector3 => p(b).clone().sub(p(a)).normalize();
  const palm = (s: string, p: (i: number) => Vector3): Quaternion => axes(way(p, id('hand' + s), id('middle_01' + s)), way(p, id('pinky_01' + s), id('index_01' + s)));
  // How far each bone turns, in the space of the model, from its own rest pose to that of the shared skeleton.
  const lean: Quaternion[] = [new Quaternion()];
  for (let i = 1; i < n; i++) {
    const name = source.names[i]!, s = /_[lr]$/.exec(name)?.[0] ?? '', stem = s ? name.slice(0, -2) : name, up = lean[source.parent[i]!]!, to = POINTS[stem];
    if (stem === 'foot') { const ball = id('ball' + s), a = way(own, i, ball), b = way(shared, i, ball); lean[i] = new Quaternion().setFromAxisAngle(UP, Math.atan2(b.x, b.z) - Math.atan2(a.x, a.z)); } // soles are flat in both rest poses
    else if (stem === 'hand') lean[i] = palm(s, shared).multiply(palm(s, own).invert());
    else if (to) { const end = id(to + s); lean[i] = new Quaternion().setFromUnitVectors(way(own, i, end).applyQuaternion(up), way(shared, i, end)).multiply(up); } else lean[i] = up.clone();
  }
  for (const s of ['_l', '_r']) {
    const arm = id('lowerarm' + s), hand = id('hand' + s), axis = way(shared, arm, hand), rest = lean[hand]!.clone().multiply(lean[arm]!.clone().invert()), twist = 2 * Math.atan2(axis.dot(new Vector3(rest.x, rest.y, rest.z)), rest.w);
    lean[arm]!.premultiply(new Quaternion().setFromAxisAngle(axis, Math.atan2(Math.sin(twist), Math.cos(twist)) * PRONATE));
  }
  // Joints of the model in that pose. The hips go as high as the legs then need, so that the soles stay on the ground.
  const bind: Vector3[] = [shared(0)], raise = new Vector3(); for (let i = 1; i < n; i++) { const p = source.parent[i]!; bind[i] = i === HIP ? own(i).clone() : own(i).clone().sub(own(p)).applyQuaternion(lean[p]!).add(bind[p]!); }
  raise.y = ['foot_l', 'foot_r'].reduce((s, f) => s + (own(id(f)).y - bind[id(f)]!.y) / 2, 0); for (let i = 1; i < n; i++) bind[i]!.add(raise);
  const bindR = source.bindR.slice(), bindT = new Float32Array(n * 3), restT = new Float32Array(n * 3), q = new Quaternion(), v = new Vector3(), axesOf = (i: number): Quaternion => new Quaternion().fromArray(bindR, i * 4);
  bind.forEach((b, i) => { b.toArray(bindT, i * 3); const p = source.parent[i]!; if (p < 0) b.toArray(restT, 0); else v.copy(b).sub(bind[p]!).applyQuaternion(axesOf(p).invert()).toArray(restT, i * 3); });
  const rig: Rig = { names: source.names, parent: source.parent, end: source.end, index: source.index, restR: source.restR.slice(), restT, bindR, bindT };
  // A bone of the model stands in a fixed way on its shared bone, so its own turn is before * shared turn * after.
  const root = axesOf(0), above = bones[HIP]!.parent!, stand = above.matrixWorld.clone().invert(), after = lean.map((l, i) => axesOf(i).invert().multiply(l).multiply(turn[i]!)), before = after.map((_, i) => (i <= HIP ? above.getWorldQuaternion(new Quaternion()).invert().multiply(root) : after[source.parent[i]!]!.clone().invert())), undo = after.map((a) => a.clone().invert());
  return {
    rig,
    joints(find) {
      const own = bones.map((b, i) => (i === 0 ? null : find(b.name)));
      return { write({ r, hip }) {
        for (let b = 1; b < n; b++) own[b]!.quaternion.copy(before[b]!).multiply(q.set(r[b * 4]!, r[b * 4 + 1]!, r[b * 4 + 2]!, r[b * 4 + 3]!)).multiply(after[b]!);
        own[HIP]!.position.set(hip[0]!, hip[1]!, hip[2]!).applyQuaternion(root).add(bind[0]!).applyMatrix4(stand);
      } };
    },
    clip(c) {
      const frames = Math.max(2, Math.round(c.duration * CLIP_FPS)), r = new Float32Array(frames * n * 4), hip = new Float32Array(frames * 3), kept: (() => void)[] = [], mixer = new AnimationMixer(scene), back = root.clone().invert(), a = new Quaternion(), b = new Quaternion();
      scene.traverse((o) => { const t = o.position.clone(), u = o.quaternion.clone(), s = o.scale.clone(); kept.push(() => { o.position.copy(t); o.quaternion.copy(u); o.scale.copy(s); }); }); mixer.clipAction(c).play();
      for (let f = 0; f < frames; f++) {
        mixer.setTime(Math.min(c.duration - 1e-4, (f / frames) * c.duration)); scene.updateMatrixWorld(true); root.toArray(r, f * n * 4);
        for (let i = 1; i < n; i++) { const p = source.parent[i]!; bones[i]!.getWorldQuaternion(b).multiply(undo[i]!); if (p === 0) a.copy(root); else bones[p]!.getWorldQuaternion(a).multiply(undo[p]!); a.invert().multiply(b).normalize().toArray(r, (f * n + i) * 4); }
        bones[HIP]!.getWorldPosition(v).add(raise).sub(bind[0]!).applyQuaternion(back).toArray(hip, f * 3);
      }
      mixer.stopAllAction(); mixer.uncacheRoot(scene); for (const k of kept) k(); scene.updateMatrixWorld(true); return { name: c.name, frames, length: c.duration, loop: true, r, hip };
    },
  };
}

/** The walk and the run of the model hold two pairs of steps that are almost alike. Their mean is one pair that ends where it begins. */
export function onePair(rig: Rig, c: Clip): Clip {
  const n = rig.names.length, frames = Math.round(c.frames / 2), p = createPose(rig), r = new Float32Array(frames * n * 4), hip = new Float32Array(frames * 3);
  for (let f = 0; f < frames; f++) { const u = f / frames / 2; sample(p, c, u); sample(p, c, u + 0.5, 0.5); r.set(p.r, f * n * 4); hip.set(p.hip, f * 3); } return { ...c, frames, length: c.length / 2, r, hip };
}
/** Mean angle of the trunk ahead of upright, radians. */
export function trunk(rig: Rig, c: Clip): number { const p = createPose(rig), b = bonesOf(rig); let y = 0, z = 0; for (let f = 0; f < c.frames; f++) { sample(p, c, f / c.frames); forwardKinematics(rig, p); y += p.wt[b.neck * 3 + 1]! - p.wt[b.hip * 3 + 1]!; z += p.wt[b.neck * 3 + 2]! - p.wt[b.hip * 3 + 2]!; } return Math.atan2(z, y); }
/** Brings the trunk to a mean angle and the hips up by some metres. The feet stay where they are and the face keeps its direction. */
export function upright(rig: Rig, c: Clip, angle: number, rise: number): Clip {
  // Half of the bend sits in the hips, so the trunk follows a turn only in part.
  let bend = 0, out = tilt(rig, c, 0, rise); for (let i = 0; i < 6; i++) { bend += (angle - trunk(rig, out)) * 1.3; out = tilt(rig, c, bend, rise); } return out;
}
function tilt(rig: Rig, c: Clip, by: number, rise: number): Clip {
  const n = rig.names.length, p = createPose(rig), b = bonesOf(rig), r = c.r.slice(), hip = c.hip.slice(), feet = [b.l, b.r].map((s) => ({ s, at: [0, 0, 0], turn: new Float32Array(4) })), face = new Float32Array(4);
  for (let f = 0; f < c.frames; f++) {
    sample(p, c, f / c.frames); forwardKinematics(rig, p); for (const k of feet) { k.at = [0, 1, 2].map((i) => p.wt[k.s.foot * 3 + i]!); k.turn.set(p.wr.subarray(k.s.foot * 4, k.s.foot * 4 + 4)); } face.set(p.wr.subarray(b.head * 4, b.head * 4 + 4));
    p.hip[2] = p.hip[2]! + rise; forwardKinematics(rig, p, HIP); turnBone(rig, p, b.hip, 1, 0, 0, by * 0.45); turnBone(rig, p, b.spine[0], 1, 0, 0, by * 0.2); turnBone(rig, p, b.spine[1], 1, 0, 0, by * 0.35); turnBone(rig, p, b.neck, 1, 0, 0, -by * 0.6); setWorld(rig, p, b.head, face);
    feet.forEach((k, i) => { reach(rig, p, k.s.thigh, k.s.calf, k.s.foot, k.at[0]!, k.at[1]!, k.at[2]!, i ? -0.1 : 0.1, 0.1, 1); setWorld(rig, p, k.s.foot, k.turn); }); r.set(p.r, f * n * 4); hip.set(p.hip, f * 3);
  }
  return { ...c, r, hip };
}
/** Two gaits in step, mixed. share: how much of the second. */
function blend(rig: Rig, a: Clip, c: Clip, share: number): Clip {
  const n = rig.names.length, frames = Math.max(a.frames, c.frames), p = createPose(rig), r = new Float32Array(frames * n * 4), hip = new Float32Array(frames * 3);
  for (let f = 0; f < frames; f++) { sample(p, a, f / frames); sample(p, c, f / frames, share); r.set(p.r, f * n * 4); hip.set(p.hip, f * 3); } return { ...a, frames, r, hip };
}
/**
 * The run of the model covers 2.4 m with a pair of steps and hangs far ahead. At the speeds of the game that would be six steps a second in
 * a constant fall, so it borrows length from the shared runs, and its trunk comes up to these angles, radians.
 */
const JOG = { lean: 0.15, long: 0.3 } as const, SPRINT = { lean: 0.26, long: 0.5 } as const, RISE = 0.02;
/** The model stands, walks and runs with its own movements; everything else comes from the shared ones. */
export function withOwn(set: MoveSet, fit: Fitted, animations: readonly AnimationClip[]): MoveSet {
  const { rig } = set, own = (name: string): Clip => { const c = animations.find((a) => a.name.toLowerCase() === name); if (!c) throw new Error('the model has no movement ' + name); return fit.clip(c); };
  const rawRun = own('run'), rawWalk = own('walk');
  const run = evenGait(rig, rawRun.length > 0.95 ? onePair(rig, rawRun) : rawRun).clip;
  const walk = evenGait(rig, rawWalk.length > 1.8 ? onePair(rig, rawWalk) : rawWalk);
  const faster = (shared: Clip, k: { lean: number; long: number }): ReturnType<typeof evenGait> => evenGait(rig, upright(rig, blend(rig, run, shared, k.long), k.lean, RISE)), jog = faster(set.clips.jog, JOG), sprint = faster(set.clips.sprint, SPRINT);
  return { ...set, clips: { ...set.clips, idle: own('idle'), walk: walk.clip, jog: jog.clip, sprint: sprint.clip }, stride: { ...set.stride, walk: walk.stride, jog: jog.stride, sprint: sprint.stride } };
}
