import { Bone, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { AnimationClip, Object3D } from 'three/webgpu';
import { HIP } from './pose.ts';
import type { Clip, Rig } from './pose.ts';

/** Frames per second of the stored animations. */
export const CLIP_FPS = 30;

/** Reads the skeleton below a loaded model, depth first, in the model's own space. Throws when the rig is not the shared one. */
export function readRig(scene: Object3D): Rig {
  scene.updateMatrixWorld(true);
  let root: Object3D | null = null; scene.traverse((o) => { if (root === null && (o as Bone).isBone) root = o; });
  if (root === null) throw new Error('the model has no skeleton');
  const bones: Object3D[] = [], parent: number[] = [], end: number[] = [];
  const walk = (o: Object3D, p: number): void => { const i = bones.length; bones.push(o); parent.push(p); for (const c of o.children) if ((c as Bone).isBone) walk(c, i); end[i] = bones.length; };
  walk(root, -1);
  const n = bones.length, rig = { names: bones.map((b) => b.name), parent: Int16Array.from(parent), end: Int16Array.from(end), restR: new Float32Array(n * 4), restT: new Float32Array(n * 3), bindR: new Float32Array(n * 4), bindT: new Float32Array(n * 3), index: new Map(bones.map((b, i) => [b.name, i])) };
  const inverse = new Matrix4().copy(scene.matrixWorld).invert(), m = new Matrix4(), t = new Vector3(), q = new Quaternion(), s = new Vector3();
  bones.forEach((b, i) => {
    m.multiplyMatrices(inverse, b.matrixWorld).decompose(t, q, s); if (Math.abs(s.x - 1) + Math.abs(s.y - 1) + Math.abs(s.z - 1) > 0.01) throw new Error(`bone ${b.name} is scaled`);
    rig.bindR.set([q.x, q.y, q.z, q.w], i * 4); rig.bindT.set([t.x, t.y, t.z], i * 3);
    // The first bone keeps everything above it in its local pose, so model space equals the scene root.
    if (i === 0) { rig.restR.set([q.x, q.y, q.z, q.w], 0); rig.restT.set([t.x, t.y, t.z], 0); } else { rig.restR.set([b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], i * 4); rig.restT.set([b.position.x, b.position.y, b.position.z], i * 3); }
  });
  for (const name of NEEDED) if (!rig.index.has(name)) throw new Error(`the skeleton has no bone ${name}`);
  if (rig.index.get('pelvis') !== HIP) throw new Error('the pelvis must follow the root bone');
  return rig;
}
const NEEDED = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', ...['l', 'r'].flatMap((s) => ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball'].map((b) => `${b}_${s}`))];

/** Resamples a loaded animation for a rig. Hip height follows the leg length of the rig the clip is played on. */
export function readClip(c: AnimationClip, rig: Rig, source: Rig, loop: boolean): Clip {
  // A loop stores its first pose again at the end; that frame is left out.
  const n = rig.names.length, frames = Math.max(2, Math.round(c.duration * CLIP_FPS) + (loop ? 0 : 1)), r = new Float32Array(frames * n * 4), hip = new Float32Array(frames * 3), scale = rig.bindT[HIP * 3 + 1]! / source.bindT[HIP * 3 + 1]!;
  for (let f = 0; f < frames; f++) { r.set(rig.restR, f * n * 4); hip.set(rig.restT.subarray(HIP * 3, HIP * 3 + 3), f * 3); }
  for (const t of c.tracks) {
    const dot = t.name.lastIndexOf('.'), b = rig.index.get(t.name.slice(0, dot)), what = t.name.slice(dot + 1); if (b === undefined) continue;
    if (what !== 'quaternion' && !(what === 'position' && b === HIP)) continue;
    // The root keeps its model-space pose; the clips do not move it.
    if (b === 0) continue;
    const curve = (t as unknown as { createInterpolant(): { evaluate(at: number): ArrayLike<number> } }).createInterpolant();
    for (let f = 0; f < frames; f++) { const v = curve.evaluate(Math.min(c.duration, f / CLIP_FPS)); if (what === 'quaternion') for (let i = 0; i < 4; i++) r[(f * n + b) * 4 + i] = v[i]!; else for (let i = 0; i < 3; i++) hip[f * 3 + i] = v[i]! * scale; }
  }
  return { name: c.name, frames, length: c.duration, loop, r, hip };
}
