import { Bone, BoxGeometry, BufferAttribute, Color, CylinderGeometry, DetachedBindMode, DoubleSide, Euler, Group, InstancedMesh, LatheGeometry, Matrix4, MeshStandardMaterial, MeshStandardNodeMaterial, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector2, Vector3 } from 'three/webgpu';
import type { AnimationClip, BufferGeometry, Object3D, Scene } from 'three/webgpu';
import { attribute, float, interleavedGradientNoise, materialColor, materialRoughness, max, min, mix, screenCoordinate, smoothstep, userData, uv } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetPort } from '../contracts/assets.ts';
import type { EntityStore } from '../contracts/entity.ts';
import type { EnvironmentPort } from '../contracts/environment.ts';
import type { QualityPort, QualityTier } from '../contracts/quality.ts';
import { wrap } from './agents.ts';
import type { Visual } from './agents.ts';
import { turn } from './crowd.ts';
import type { Placed } from './crowd.ts';
import { crowdTime } from './crowd_material.ts';
import { MIXAMO, fitRig, withOwn } from './fitted.ts';
import type { Fitted, Joints } from './fitted.ts';
import { footing, standing } from './gait.ts';
import { FADE_S, selectLevel } from './lod.ts';
import type { Frustum, Levels } from './lod.ts';
import { bonesOf, seat } from './moves.ts';
import type { Bones, Grip, Move, MoveSet, Seat } from './moves.ts';
import { ROLES, quarters, roleOf, spots, standIn } from './npc_roles.ts';
import type { Quarter, Role, SpotFlags, TownMap } from './npc_roles.ts';
import { advance, createPerson, evaluate, holding } from './person.ts';
import type { PersonState } from './person.ts';
import { Dye } from './person_model.ts';
import { createPose, forwardKinematics, reach, sample, turnBone } from './pose.ts';
import type { PoseData, Rig } from './pose.ts';
import { BodyMaterial, bodyWet } from './surface.ts';

/** People with a model of their own come this near and leave the stage this much later, metres. The same lead decides who takes the place of whom. */
export const COMES = 28, LEAD = 3;
/** Most of them at once, by quality. */
export const MOST: Readonly<Record<QualityTier, number>> = { low: 8, medium: 16, high: 24, ultra: 24 };
/** Bodies kept for each role. They are made while the model loads and never again. Beyond that the crowd stands in, which also keeps a street from filling with twins. */
export const BODIES: Readonly<Record<Role, number>> = {
  student_m: 8, student_f: 8, student_padding: 8, professor: 3, guard: 6, doctor: 5, nurse: 5, shopkeeper: 4, rider: 5,
  cheerleader: 4, graduate: 4, barista: 3, ta: 4,
};
/** Nobody comes on this close beside a twin, metres; and at most so many come on in one frame. */
const TWIN = 2, A_FRAME = 2;
/** The near level of a model ends here. */ const FINE: Levels = { far: [8], end: 1e9 };
/** Head and breath are worked out within this distance, metres. */ const LIVELY = 12;
/** Beyond this nobody outside the picture throws a shadow into it, metres. */ const SHADE = 22;
const HAND: ReadonlySet<Move> = new Set<Move>(['text', 'walkText', 'call', 'walkCall']), CALLS: ReadonlySet<Move> = new Set<Move>(['call', 'walkCall']), CANOPY: ReadonlySet<Move> = new Set<Move>(['umbrella', 'umbrellaIdle']), LOW: ReadonlySet<Move> = new Set<Move>(['fall', 'lie', 'rise', 'cower']);

/** What the crowd asks before it draws somebody. See patches/c8_wiring.patch. */
export interface Stage {
  begin(): void;
  /** Draws a person with a model of their own. True when nobody else has to draw them. */ take(a: Placed, v: Visual, rain: number, dt: number, frustum: Frustum, eye: { x: number; y: number; z: number; speed: number }): boolean;
  /** 0..1 how much of the last person that take() was asked about is drawn here already. The crowd leaves out the same pixels. */ readonly handover: number;
  /** The person is gone. */ drop(p: PersonState): void;
  end(): void; dispose(): void;
}
/** What the stage needs of the game. */
export interface House {
  readonly scene: Scene;
  readonly assets: Pick<AssetPort, 'has' | 'load'>;
  readonly entities: Pick<EntityStore, 'get'>;
  readonly world: TownMap;
  readonly quality: Pick<QualityPort, 'current'>;
  readonly camera: { readonly position: { readonly x: number; readonly y: number; readonly z: number } };
  readonly environment?: Pick<EnvironmentPort, 'clockMinutes'>;
}

// One set of nodes for all roles: what differs are pictures and two numbers per body, so everybody shares one shader.
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- the node types of three.js reject most mixed operators
const seen = userData('npcSeen', 'float') as N, tone = userData('npcTone', 'vec3') as N;
/** The picture, and the colour of the vertices where a pixel covers a good part of a piece of the layout: see plainColours in assets-src/actors/npcs/pack_npcs.mjs. */
const COLOUR = ((): N => { const plain = (attribute('_plain', 'vec4') as N).toVarying(), x = (uv() as N).dFdx(), y = (uv() as N).dFdy(), a = x.dot(x), b = y.dot(y), pixel = max(min(a, b), max(a, b).div(16)).sqrt(), wide = plain.w.sub(1).mul(12).exp2(); return mix(materialColor as N, plain.xyz.mul(plain.xyz), smoothstep(wide.mul(0.22), wide.mul(0.6), pixel)); })();
const LOOKS = { color: COLOUR.mul(tone).mul(float(1).sub(bodyWet.mul(0.28))), rough: (materialRoughness as N).max(0.42).mul(float(1).sub(bodyWet.mul(0.3))), gloss: float(0.5), mask: (interleavedGradientNoise(screenCoordinate as never) as N).lessThan(seen), solid: seen.greaterThan(-1) };
function materialOf(from?: MeshStandardMaterial): BodyMaterial {
  const m = new BodyMaterial();
  if (from) {
    m.name = 'npc ' + from.name; m.map = from.map; m.normalMap = from.normalMap;
    if (from.normalScale) m.normalScale.copy(from.normalScale);
    if (from.color) m.color.copy(from.color);
    m.roughnessMap = from.roughnessMap; m.aoMap = from.aoMap;
  } else {
    m.name = 'npc default';
  }
  m.metalness = 0; m.side = DoubleSide; for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 4;
  m.colorNode = LOOKS.color; m.roughnessNode = LOOKS.rough; m.gloss = LOOKS.gloss as never; m.maskNode = LOOKS.mask; m.maskShadowNode = LOOKS.solid; return m;
}

/** Optional bones (fingers, toe balls, simplified UniRig spine/clavicle intermediates, or leaf head when weighted to neck) synthesised cleanly if absent. */
const OPTIONAL_BONE = /^(?:(?:index|middle|ring|pinky|thumb)_0[123]_[lr]|ball_[lr]|spine_0[23]|clavicle_[lr]|head)$/;
const MIXAMO_PREFIX = /^mixamorig\d*[:_]?/;

function isSourceDescendant(source: Rig, idx: number, ancestor: number): boolean {
  let cur = source.parent[idx] ?? -1;
  while (cur > 0) {
    if (cur === ancestor) return true;
    cur = source.parent[cur] ?? -1;
  }
  return false;
}

/**
 * Prepares a loaded Mixamo scene (16..52-bone openmodeling V3 or 65-bone Tripo) before fitRig():
 * - Leaves complete 52-bone / 65-bone rigs untouched.
 * - Normalises Mixamo prefix variants (e.g. mixamorig:Hips / mixamorig1Hips / mixamorig_Hips) if exact names are absent.
 * - Safely synthesises missing optional finger/toe/spine/clavicle bones under their parent bone, preserving
 *   exact world bind transforms via attach() so SkinnedMesh inverseBindMatrices and rotation clips stay valid.
 */
export function prepareNpcScene(scene: Object3D, source: Rig, animations?: readonly AnimationClip[]): number {
  scene.updateMatrixWorld(true);
  const byExact = new Map<string, Object3D>();
  const byStem = new Map<string, Object3D>();
  scene.traverse((o) => {
    if (!o.name) return;
    if ((o as Bone).isBone || !byExact.has(o.name)) byExact.set(o.name, o);
    const stripped = o.name.replace(MIXAMO_PREFIX, '');
    if (stripped !== o.name && ((o as Bone).isBone || !byStem.has(stripped))) byStem.set(stripped, o);
  });

  // First pass: normalise prefix variants only when the canonical mixamorig* bone is missing.
  const renamed = new Map<string, string>();
  for (let i = 1; i < source.names.length; i++) {
    const canon = MIXAMO.get(source.names[i]!);
    if (!canon || byExact.has(canon)) continue;
    const alt = byStem.get(canon.slice('mixamorig'.length));
    if (alt) { renamed.set(alt.name, canon); alt.name = canon; byExact.set(canon, alt); }
  }
  if (renamed.size > 0 && animations) {
    for (const clip of animations) {
      for (const track of clip.tracks) {
        const dot = track.name.indexOf('.');
        if (dot <= 0) continue;
        const target = track.name.slice(0, dot), next = renamed.get(target);
        if (next) track.name = next + track.name.slice(dot);
      }
    }
  }

  // Reverse map from canonical Mixamo bone name to shared rig index (for bridging skipped chain bones).
  const canonToSource = new Map<string, number>();
  for (let i = 1; i < source.names.length; i++) {
    const canon = MIXAMO.get(source.names[i]!);
    if (canon) canonToSource.set(canon, i);
  }

  // Second pass: synthesise missing optional bones in depth-first order.
  let added = 0;
  const pPos = new Vector3(), pQuat = new Quaternion(), pScale = new Vector3(), invQ = new Quaternion(), delta = new Vector3(), targetPos = new Vector3();
  const invScale = (v: Vector3, s: Vector3): void => {
    v.set(
      v.x / (Math.abs(s.x) > 1e-6 ? s.x : 1),
      v.y / (Math.abs(s.y) > 1e-6 ? s.y : 1),
      v.z / (Math.abs(s.z) > 1e-6 ? s.z : 1),
    );
  };
  for (let i = 1; i < source.names.length; i++) {
    const name = source.names[i]!, canon = MIXAMO.get(name);
    if (!canon || byExact.has(canon) || !OPTIONAL_BONE.test(name)) continue;
    const p = source.parent[i]!;
    if (p <= 0) continue;
    const parentCanon = MIXAMO.get(source.names[p]!);
    const parentObj = parentCanon ? byExact.get(parentCanon) : undefined;
    if (!parentObj) continue;

    parentObj.updateMatrixWorld(true);
    parentObj.matrixWorld.decompose(pPos, pQuat, pScale);
    invQ.copy(pQuat).invert();

    // Interpolate bridged chain bones cleanly along the model's real torso/shoulder geometry when available.
    const bridgeTarget =
      name === 'spine_02' ? (byExact.get('mixamorigSpine2') ?? byExact.get('mixamorigNeck'))
      : name === 'spine_03' ? byExact.get('mixamorigNeck')
      : name === 'clavicle_l' ? byExact.get('mixamorigLeftArm')
      : name === 'clavicle_r' ? byExact.get('mixamorigRightArm')
      : undefined;
    const bridgeFrac =
      name === 'spine_02' ? (byExact.has('mixamorigSpine2') ? 0.5 : 1 / 3)
      : name === 'spine_03' ? 0.5
      : 0.4;

    if (bridgeTarget) {
      bridgeTarget.updateMatrixWorld(true);
      bridgeTarget.getWorldPosition(targetPos);
      delta.copy(targetPos).sub(pPos).multiplyScalar(bridgeFrac);
    } else {
      delta.set(
        source.bindT[i * 3]! - source.bindT[p * 3]!,
        source.bindT[i * 3 + 1]! - source.bindT[p * 3 + 1]!,
        source.bindT[i * 3 + 2]! - source.bindT[p * 3 + 2]!,
      );
    }
    delta.applyQuaternion(invQ);
    invScale(delta, pScale);

    const proxy = new Bone();
    proxy.name = canon;
    proxy.position.copy(delta);
    parentObj.add(proxy);
    proxy.updateMatrixWorld(true);
    byExact.set(canon, proxy);

    // Reparent any direct child of parentObj that belongs beneath this bridged bone in source.parent,
    // using attach() so each real skinned bone keeps its exact bind-pose matrixWorld.
    for (const child of [...parentObj.children]) {
      if (child === proxy) continue;
      const cIdx = canonToSource.get(child.name);
      if (cIdx !== undefined && isSourceDescendant(source, cIdx, i)) {
        proxy.attach(child);
      }
    }
    added++;
  }
  if (added > 0) scene.updateMatrixWorld(true);
  return added;
}

/** True when a GLB carries its own Idle/Walk/Run animation clips (case-insensitive, e.g. openmodeling V3). */
export function hasOwnMovements(animations: readonly AnimationClip[] | undefined): boolean {
  if (!animations || animations.length === 0) return false;
  const names = new Set(animations.map((a) => a.name.toLowerCase()));
  return names.has('idle') && names.has('walk') && names.has('run');
}

/**
 * Fits an NPC GLB (both 52-bone openmodeling V3 with 1-step-pair Idle/Walk/Run clips and 65-bone Tripo)
 * to the shared rig, recomputing footing/rest tables when own clips are applied so feet stay planted.
 */
export function fitNpcModel(
  file: Pick<GLTF, 'scene' | 'animations'>,
  source: Rig,
  movesFor: (rig: Rig) => MoveSet,
): { readonly fit: Fitted; readonly moves: MoveSet; readonly usedOwnClips: boolean } {
  prepareNpcScene(file.scene, source, file.animations);
  const fit = fitRig(file.scene, source);
  const base = movesFor(fit.rig);
  if (!hasOwnMovements(file.animations)) return { fit, moves: base, usedOwnClips: false };
  try {
    const own = withOwn(base, fit, file.animations);
    const valid =
      Number.isFinite(own.stride.walk) && own.stride.walk > 0.1 &&
      Number.isFinite(own.stride.jog) && own.stride.jog > 0.1 &&
      Number.isFinite(own.stride.sprint) && own.stride.sprint > 0.1;
    if (!valid) return { fit, moves: base, usedOwnClips: false };
    const moves: MoveSet = {
      ...own,
      footing: {
        ...own.footing,
        walk: footing(fit.rig, own.clips.walk),
        jog: footing(fit.rig, own.clips.jog),
        sprint: footing(fit.rig, own.clips.sprint),
      },
      rest: {
        ...own.rest,
        idle: standing(fit.rig, own.clips.idle),
      },
    };
    return { fit, moves, usedOwnClips: true };
  } catch (e) {
    console.warn('actors: own clips could not be used, keeping shared movements: ' + (e instanceof Error ? e.message : String(e)));
    return { fit, moves: base, usedOwnClips: false };
  }
}

function resolveLevels(meshes: readonly SkinnedMesh[]): readonly [SkinnedMesh, SkinnedMesh, SkinnedMesh] {
  const byName = (n: string): SkinnedMesh | undefined => meshes.find((o) => o.name.replace('.', '') === 'npc' + n);
  const near = byName('near'), far = byName('far'), shadow = byName('shadow');
  if (near && far && shadow) return [near, far, shadow];
  if (meshes.length === 0) throw new Error('it has no skinned mesh and cannot be cast');
  let primary = meshes[0]!;
  let best = primary.geometry.index?.count ?? primary.geometry.getAttribute('position')?.count ?? 0;
  for (let i = 1; i < meshes.length; i++) {
    const m = meshes[i]!, c = m.geometry.index?.count ?? m.geometry.getAttribute('position')?.count ?? 0;
    if (c > best) { primary = m; best = c; }
  }
  return [primary, primary, primary];
}

function ensurePlainAttribute(g: BufferGeometry): void {
  if (g.getAttribute('_plain')) return;
  const pos = g.getAttribute('position');
  if (!pos) return;
  const data = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const o = i * 4;
    data[o] = 1; data[o + 1] = 1; data[o + 2] = 1; data[o + 3] = 2;
  }
  g.setAttribute('_plain', new BufferAttribute(data, 4));
}

const Q = new Float32Array(4), HALF = new Matrix4(), TURN = new Quaternion(), REST = new Quaternion(), GRIP = new Quaternion(), AT = new Vector3(), FROM = new Vector3(), ONE = new Vector3(1, 1, 1), NONE = new Matrix4().makeScale(0, 0, 0), TINT = new Color(), LEVEL = new Euler(0, 0, 0, 'YXZ');
/** Bent over a desk like the figures of src/gameplay/sandbox/sitters.ts, whose chairs and tables these are. */
const STUDY: Seat = { hip: [0.55, -0.03], bend: 0.42, hands: [0.12, 0.815, 0.40], feet: [0.105, 0.08, 0.36], knees: 0.1, grip: 0.4 };

/** Where the hand of somebody on the phone is as seen from the head, metres to the left, up and ahead: measured on the bodies of the crowd, whose arms the movement was made for. */
const EAR = new Vector3(-0.165, -0.065, 0.012);

/**
 * Whether a mesh has been drawn yet. The renderer leaves out what is new until its shader is ready, see src/render/compile.ts, and nobody may
 * vanish from the crowd before the body that takes over can be seen.
 */
class Sight {
  ready = false; private asked = 0; private drawn = 0; private calls = 0;
  watch(m: SkinnedMesh): void { const count = (r: unknown): number => (r as { info: { render: { drawCalls: number } } }).info.render.drawCalls; m.onBeforeRender = (r) => { this.asked++; this.calls = count(r); }; m.onAfterRender = (r) => { if (count(r) > this.calls) this.drawn++; }; }
  /** Looks at the last picture: every pass that wanted the mesh has to have got it. */ settle(): void { if (this.asked > 0 && this.drawn === this.asked) this.ready = true; this.asked = this.drawn = 0; }
}
/** One copy of a model. Its bones are not in the scene: they are worked out only while somebody uses them, and the corners go straight to their place in the world. */
export interface Body { readonly model: Model; readonly root: Group; readonly joints: Joints; readonly skeleton: Skeleton; readonly near: SkinnedMesh; readonly far: SkinnedMesh; /** never seen, throws the shadow of both */ readonly shadow: SkinnedMesh; readonly nearSight: Sight; readonly farSight: Sight; readonly ball: Sphere; level: number; /** the frame before belongs to somebody else */ fresh: boolean }
/** Everything the bodies of a role share. */
export class Model {
  readonly role: Role; readonly rig: Rig; readonly moves: MoveSet; readonly bones: Bones; readonly pose: PoseData; readonly material: BodyMaterial; readonly bodies: Body[] = []; readonly free: Body[] = []; readonly geometries: readonly BufferGeometry[]; readonly study: { r: Float32Array; hip: Float32Array }; readonly usedOwnClips: boolean; /** what the arm of this body is short of EAR in a call */ private readonly ear = new Vector3();
  constructor(role: Role, file: GLTF, source: Rig, movesFor: (rig: Rig) => MoveSet, scene: Scene) {
    const { fit, moves, usedOwnClips } = fitNpcModel(file, source, movesFor);
    const meshes: SkinnedMesh[] = []; file.scene.traverse((o) => { if (o instanceof SkinnedMesh) meshes.push(o); });
    const levels = resolveLevels(meshes), near = levels[0];
    for (const g of new Set(levels.map((m) => m.geometry))) ensurePlainAttribute(g);
    const rawMat = Array.isArray(near.material) ? near.material[0] : near.material;
    this.role = role; this.rig = fit.rig; this.moves = moves; this.usedOwnClips = usedOwnClips; this.bones = bonesOf(fit.rig); this.pose = createPose(fit.rig); this.material = materialOf(rawMat instanceof MeshStandardMaterial ? rawMat : undefined); this.geometries = levels.map((m) => m.geometry);
    const { pose } = this; sample(pose, this.moves.clips.sit, 0); forwardKinematics(this.rig, pose); seat(this.rig, this.bones, pose, STUDY); this.study = { r: pose.r.slice(), hip: pose.hip.slice() };
    sample(pose, this.moves.clips.call, 0.25); forwardKinematics(this.rig, pose); this.ear.copy(EAR).sub(this.fromHead(AT, TURN));
    for (let i = 0; i < BODIES[role]; i++) { const b = this.make(fit, file, levels); this.bodies.push(b); this.free.unshift(b); }
    // One body waits in the scene, where src/render/ahead.ts gets the shaders of all of them ready. The others come in with their first person.
    join(this.bodies[0]!, scene);
  }
  /** The right hand as seen from the head. turned: gets the way the head has turned since the rest pose. */
  private fromHead(out: Vector3, turned: Quaternion): Vector3 {
    const { pose, bones: b, rig } = this, h = b.head, k = b.r.hand; turned.fromArray(pose.wr, h * 4).multiply(REST.fromArray(rig.bindR, h * 4).invert()); return out.fromArray(pose.wt, k * 3).sub(FROM.fromArray(pose.wt, h * 3)).applyQuaternion(REST.copy(turned).invert());
  }
  /** Brings the phone to the ear, whatever the length of the arm. */
  listen(): void {
    const { pose, bones: { head, r }, rig } = this, w = pose.wt; this.fromHead(AT, TURN).add(this.ear).applyQuaternion(TURN); reach(rig, pose, r.upperarm, r.lowerarm, r.hand, w[head * 3]! + AT.x, w[head * 3 + 1]! + AT.y, w[head * 3 + 2]! + AT.z, -0.8, -0.8, -0.1);
  }
  private make(fit: Fitted, file: GLTF, levels: readonly SkinnedMesh[]): Body {
    const root = new Group(), copy = clone(file.scene), found = new Map<string, Bone>(), drawn: SkinnedMesh[] = []; copy.traverse((o) => { if (o instanceof SkinnedMesh) drawn.push(o); else if ((o as Bone).isBone || !found.has(o.name)) found.set(o.name, o as Bone); }); for (const o of drawn) o.removeFromParent(); root.add(copy);
    const find = (n: string): Bone => { const b = found.get(n); if (!b) throw new Error('the copy of ' + this.role + ' has no bone ' + n); return b; }, from = levels[0]!.skeleton, skeleton = new Skeleton(from.bones.map((b) => find(b.name)), from.boneInverses), ball = new Sphere(new Vector3(), 1.35), own = { npcSeen: 0, npcTone: new Vector3(1, 1, 1) };
    const hang = (level: number, name: string): SkinnedMesh => {
      const m = new SkinnedMesh(this.geometries[level]!, this.material); m.name = 'npc ' + this.role + ' ' + name; m.bindMode = DetachedBindMode; m.bind(skeleton, new Matrix4()); m.boundingSphere = ball; m.userData = own; m.matrixAutoUpdate = false; m.visible = false; m.receiveShadow = true; m.castShadow = false; return m;
    }, near = hang(0, 'near'), far = hang(1, 'far'), shadow = hang(2, 'shadow');
    // Outside the shadow passes there are no copies of it and the renderer skips the mesh, as with ShadowMesh.
    shadow.castShadow = true; shadow.count = 0; shadow.onBeforeShadow = () => { shadow.count = 1; }; shadow.onAfterShadow = () => { shadow.count = 0; };
    const nearSight = new Sight(), farSight = new Sight(); nearSight.watch(near); farSight.watch(far);
    return { model: this, root, joints: fit.joints(find), skeleton, near, far, shadow, nearSight, farSight, ball, level: -1, fresh: true };
  }
  dispose(): void { for (const b of this.bodies) { for (const m of [b.near, b.far, b.shadow]) m.removeFromParent(); b.skeleton.dispose(); } for (const g of new Set(this.geometries)) g.dispose(); this.material.dispose(); }
}

/** Somebody who has been close enough to be asked who they are. */
interface Entry { p: PersonState; key: string; role: Role | null; body: Body | null; leaving: boolean; /** 0..1 how much of the body is there */ seen: number; distance: number; x: number; z: number; stamp: number; /** number of the chair of somebody who studies, or -1 */ chair: number }

const join = (b: Body, scene: Scene): void => { if (!b.near.parent) scene.add(b.near, b.far, b.shadow); };
const hide = (b: Body): void => { b.near.visible = b.far.visible = b.shadow.visible = false; };

/**
 * Gives the people nearest to the camera a rigged model of their own and hands them back to the crowd when they walk away. Both draw them for
 * a third of a second in between, dissolving into each other in the same pose. A role without a file stays with the crowd.
 */
export class NpcCast implements Stage {
  readonly models = new Map<Role, Model>();
  handover = 0;
  /** for tests and measurements */ readonly stats = { on: 0, near: 0, seated: 0, changes: 0 };
  private readonly house: House; private readonly source: Rig; private readonly movesFor: (rig: Rig) => MoveSet; private readonly expected = new Set<Role>(); private readonly known = new Map<PersonState, Entry>(); private readonly list: Entry[] = []; private readonly pool: Entry[] = [];
  private stamp = 0; private clock = crowdTime.value; private gone = false; private map: ((x: number, z: number) => Quarter) | null = null; private spotMap: ((x: number, z: number) => SpotFlags) | null = null; private readonly phones: InstancedMesh; private readonly canopies: InstancedMesh; private readonly chairs: Chairs;

  /** source: the shared skeleton. movesFor: all moves for a skeleton of the same bones. */
  constructor(house: House, source: Rig, movesFor: (rig: Rig) => MoveSet) {
    this.house = house; this.source = source; this.movesFor = movesFor; for (const r of ROLES) if (house.assets.has('npc.' + r)) this.expected.add(r); this.chairs = new Chairs(house.scene);
    const held = (name: string, g: BufferGeometry, m: MeshStandardNodeMaterial): InstancedMesh => { const o = new InstancedMesh(g, m, MOST.ultra); o.name = 'npc ' + name; o.count = 0; o.visible = false; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; for (let i = 0; i < MOST.ultra; i++) o.setColorAt(i, TINT.set(0xffffff)); house.scene.add(o); return o; };
    this.phones = held('phones', new BoxGeometry(0.072, 0.15, 0.008), new MeshStandardNodeMaterial({ color: 0x0b0c0e, roughness: 0.3 })); this.canopies = held('umbrellas', umbrella(), new MeshStandardNodeMaterial({ roughness: 0.75, side: DoubleSide, vertexColors: true }));
  }
  /** Loads one model after the other beside the game. Until a role is there, and if its file is damaged, its people stay in the crowd. */
  async load(): Promise<void> {
    for (const role of [...this.expected]) {
      if (!this.house.assets.has('npc.' + role)) { this.expected.delete(role); continue; }
      try { const file = await this.house.assets.load<GLTF>('npc.' + role); await new Promise((r) => { setTimeout(r, 0); }); if (this.gone) return; this.models.set(role, new Model(role, file, this.source, this.movesFor, this.house.scene)); }
      catch (e) {
        this.expected.delete(role);
        for (const entry of this.list) {
          if (entry.role === role && !entry.body) {
            const fb = standIn(role, entry.key);
            entry.role = fb && this.expected.has(fb) ? fb : null;
          }
        }
        console.warn('actors: the model of ' + role + ' cannot be used, the crowd stands in: ' + (e instanceof Error ? e.message : String(e)));
      }
    }
  }

  // ---- who is on the stage

  private enrol(a: Placed, v: Visual): Entry {
    this.map ??= quarters(this.house.world);
    this.spotMap ??= spots(this.house.world);
    const p = a.state, l = p.look;
    const role = roleOf({
      key: a.key,
      seed: a.seed,
      tags: p.seat ? null : this.house.entities.get(v.id)?.tags ?? null,
      vehicle: p.seat ? v.key : null,
      quarter: this.map(a.x, a.z),
      spots: this.spotMap(a.x, a.z),
      clockMinutes: this.house.environment?.clockMinutes,
      wears: l ? { top: l.top, quilt: l.quilt } : null,
    });
    const picked = role && !this.expected.has(role) ? standIn(role, a.key) : role;
    return this.add(p, a.key, picked && this.expected.has(picked) ? picked : null, -1);
  }
  private add(p: PersonState, key: string, role: Role | null, chair: number): Entry {
    const e: Entry = this.pool.pop() ?? { p, key, role, body: null, leaving: false, seen: 0, distance: 0, x: 0, z: 0, stamp: 0, chair }; e.p = p; e.key = key; e.role = role; e.body = null; e.leaving = false; e.seen = 0; e.stamp = this.stamp; e.chair = chair; this.known.set(p, e); this.list.push(e); return e;
  }
  drop(p: PersonState): void { const e = this.known.get(p); if (!e) return; this.release(e); this.known.delete(p); const i = this.list.indexOf(e), last = this.list.pop()!; if (last !== e) this.list[i] = last; this.pool.push(e); }
  private release(e: Entry): void { const b = e.body; if (!b) return; hide(b); b.model.free.push(b); e.body = null; e.leaving = false; e.seen = 0; if (e.chair >= 0) this.chairs.show(e.chair, true); }
  private enter(e: Entry): void {
    const b = e.body = this.models.get(e.role!)!.free.pop()!; join(b, this.house.scene); b.fresh = true; b.level = -1; e.leaving = false; e.seen = 0; this.stats.changes++;
    // The same clothes look a little older or newer on everybody.
    const k = 0.84 + e.p.mood * 0.26, warm = ((e.p.mood * 7.3) % 1 - 0.5) * 0.06; (b.near.userData.npcTone as Vector3).set(k * (1 + warm), k, k * (1 - warm));
  }
  private twin(e: Entry): boolean { for (const o of this.list) if (o.body && o.role === e.role && o.chair < 0 && (o.x - e.x) ** 2 + (o.z - e.z) ** 2 < TWIN * TWIN) return true; return false; }

  /** Decides from where everybody was in the last frame. */
  begin(): void {
    const { list, models, stats } = this; if (models.size === 0) return; this.chairs.scan(this.stamp, (p, i) => this.add(p, i % 5 < 2 ? 'studentB' : 'studentA', i % 5 < 2 && this.expected.has('student_f') ? 'student_f' : this.expected.has('student_m') ? 'student_m' : null, i), (p) => { this.drop(p); });
    const most = MOST[this.house.quality.current.tier], eye = this.house.camera.position; let on = 0, leaving = 0;
    for (const e of list) {
      if (e.chair >= 0) { this.chairs.spot(e.chair, AT); e.x = AT.x; e.z = AT.z; e.distance = Math.hypot(AT.x - eye.x, AT.y + 0.8 - eye.y, AT.z - eye.z); e.stamp = this.stamp; }
      if (!e.body) continue; if (e.stamp !== this.stamp) { this.release(e); continue; } if (e.distance > COMES + LEAD) e.leaving = true; on++; if (e.leaving) leaving++;
    }
    for (let k = 0; k < A_FRAME; k++) {
      let best: Entry | null = null; if (on < most) for (const e of list) if (this.may(e) && (!best || e.distance < best.distance) && models.get(e.role!)!.free.length > 0 && !this.twin(e)) best = e;
      if (!best) break; this.enter(best); on++;
    }
    // Whoever waits outside is let in when somebody inside is clearly farther away, one after the other.
    if (leaving === 0) {
      if (on > most) { let last: Entry | null = null; for (const e of list) if (e.body && (!last || e.distance > last.distance)) last = e; last!.leaving = true; }
      let next: Entry | null = null; for (const e of list) if (this.may(e) && (!next || e.distance < next.distance) && (on >= most || models.get(e.role!)!.free.length === 0) && !this.twin(e)) next = e;
      if (next) { const full = models.get(next.role!)!.free.length === 0; let last: Entry | null = null; for (const e of list) if (e.body && (!full || e.role === next.role) && (!last || e.distance > last.distance)) last = e; if (last && next.distance + LEAD < last.distance) last.leaving = true; }
    }
    this.stamp++; stats.on = on; stats.near = stats.seated = 0; this.phones.count = this.canopies.count = 0;
  }
  private may(e: Entry): boolean { return !e.body && e.role !== null && e.stamp === this.stamp && e.distance <= COMES && this.models.has(e.role); }

  // ---- drawing them

  take(a: Placed, v: Visual, rain: number, dt: number, frustum: Frustum, eye: { x: number; y: number; z: number; speed: number }): boolean {
    this.handover = 0; if (this.models.size === 0 || !a.show) return false; let e = this.known.get(a.state); if (!e) { if (a.distance > COMES + LEAD) return false; e = this.enrol(a, v); }
    e.distance = a.distance; e.x = a.x; e.z = a.z; e.stamp = this.stamp; const b = e.body; if (!b) return false;
    // While both draw a person the crowd moves the clocks.
    const p = a.state, alone = e.seen >= 1 && !e.leaving; if (alone) advance(p, v, b.model.moves, rain, dt); if (this.fade(e, dt)) return false; this.handover = e.seen;
    if (!frustum.sees(a.x, a.y + 0.9, a.z, 1.35) && a.distance >= SHADE) { hide(b); b.fresh = true; return alone; }
    const { rig, moves, bones, pose } = b.model, l = p.seat ? null : p.look, tall = l?.scale ?? 1, wide = tall * (l?.width ?? 1), lean = p.seat ? 0 : Math.max(-0.10, Math.min(0.14, v.accel * 0.014)), tilt = p.seat ? 0 : Math.max(-0.16, Math.min(0.16, v.turn * v.speed * 0.022));
    evaluate(p, moves, bones, pose); if (a.distance < LIVELY) this.enliven(p, a, v, rig, bones, pose, dt, eye); const held = holding(p); if (CALLS.has(held)) b.model.listen();
    turn(Q, a.yaw + Math.PI, -a.pitch + lean, -a.roll - tilt); b.root.position.set(a.x - Math.sin(a.yaw) * p.shift, a.y, a.z - Math.cos(a.yaw) * p.shift); b.root.quaternion.set(Q[0]!, Q[1]!, Q[2]!, Q[3]!); b.root.scale.set(wide, tall, wide); this.show(e, b);
    if (e.seen > 0.5) { if (HAND.has(held)) this.hold(this.phones, b, moves.grips.phone); else if (CANOPY.has(held)) { const c = l?.dye[Dye.Umbrella] ?? 0x606060, part = (s: number): number => (((c >> s) & 255) / 255) ** 2; this.canopies.setColorAt(this.canopies.count, TINT.setRGB(part(16), part(8), part(0))); this.hold(this.canopies, b, moves.grips.umbrella); } }
    return alone;
  }
  /** Moves the dissolve on. True when the body has just been given back. */
  private fade(e: Entry, dt: number): boolean { const b = e.body!; if (!e.leaving && !b.nearSight.ready && !b.farSight.ready) return false; e.seen = Math.max(0, Math.min(1, e.seen + (e.leaving ? -dt : dt) / FADE_S)); if (e.leaving && e.seen <= 0) { this.release(e); this.stats.changes++; return true; } return false; }
  private show(e: Entry, b: Body): void {
    b.joints.write(b.model.pose); b.root.updateMatrixWorld(true); b.ball.center.set(b.root.position.x, b.root.position.y + 0.9, b.root.position.z); b.level = selectLevel(e.distance, b.level, FINE); const fine = b.level === 0; const n = b.nearSight, f = b.farSight; n.settle(); f.settle();
    // A level that cannot be drawn yet has the other one beside it for these frames.
    b.near.visible = fine || (n.ready && !f.ready); b.far.visible = !fine || (f.ready && !n.ready); b.shadow.visible = true; b.near.userData.npcSeen = e.seen >= 1 ? 2 : e.seen; if (fine) this.stats.near++;
    // Motion vectors of the first picture must not lead back to whoever had this body before.
    if (b.fresh) { b.skeleton.update(); b.fresh = false; }
  }
  /** Looking, balancing and breathing, as the crowd does it for people close by. */
  private enliven(p: PersonState, a: Placed, v: Visual, rig: Rig, b: Bones, pose: PoseData, dt: number, eye: { x: number; y: number; z: number; speed: number }): void {
    const k = Math.min(1, (LIVELY - a.distance) / 3), dx = eye.x - a.x, dz = eye.z - a.z, d = Math.hypot(dx, dz), side = wrap(Math.atan2(-dx, -dz) - a.yaw); if ((eye.speed > 3.5 || d < 1.7 + p.mood * 1.2) && d < 7 && Math.abs(side) < 2) p.stare = 1.2 + p.mood * 2.2;
    const looking = p.stare > 0 && !LOW.has(p.move) && Math.abs(side) < 2, yaw = looking ? Math.max(-1.05, Math.min(1.05, side)) : 0, pitch = looking ? Math.max(-0.35, Math.min(0.35, Math.atan2(eye.y - a.y - 1.55, Math.max(0.6, d)))) : 0, rate = 1 - Math.exp(-dt / 0.22); p.headYaw += (yaw - p.headYaw) * rate; p.headPitch += (pitch - p.headPitch) * rate;
    if (Math.abs(p.headYaw) + Math.abs(p.headPitch) > 0.002) { turnBone(rig, pose, b.spine[2], 0, 1, 0, p.headYaw * 0.2 * k); turnBone(rig, pose, b.neck, 0, 1, 0, p.headYaw * 0.35 * k); turnBone(rig, pose, b.head, 0, 1, 0, p.headYaw * 0.4 * k); turnBone(rig, pose, b.head, 1, 0, 0, -p.headPitch * 0.8 * k); }
    const chest = Math.sin((v.age * (0.24 + v.speed * 0.05) + p.mood) * Math.PI * 2) * (0.012 + Math.min(0.02, v.speed * 0.004)) * k; turnBone(rig, pose, b.spine[2], 1, 0, 0, -chest); turnBone(rig, pose, b.neck, 1, 0, 0, chest);
  }
  /** Puts a thing into a hand: how the bone has turned since the rest pose, times the place of the thing there. */
  private hold(o: InstancedMesh, b: Body, g: Grip): void {
    const { rig, pose } = b.model, i = g.bone; if (o.count >= MOST.ultra) return; TURN.fromArray(pose.wr, i * 4).multiply(REST.fromArray(rig.bindR, i * 4).invert());
    AT.fromArray(g.t).sub(FROM.fromArray(rig.bindT, i * 3)).applyQuaternion(TURN).add(FROM.fromArray(pose.wt, i * 3)); HALF.compose(AT, TURN.multiply(GRIP.fromArray(g.q)), ONE).premultiply(b.root.matrixWorld); o.setMatrixAt(o.count++, HALF);
  }
  /** People at desks have no agent: they are drawn here. */
  private study(e: Entry, dt: number): void {
    const b = e.body!, { rig, pose, study, bones } = b.model, p = e.p; if (this.fade(e, dt)) return; this.chairs.show(e.chair, e.seen < 1 || e.leaving); p.clock = (p.clock + dt * (0.2 + p.mood * 0.06)) % 1; p.fromClock = (p.fromClock + dt / (17 + p.mood * 11)) % 1;
    pose.r.set(study.r); pose.hip.set(study.hip); forwardKinematics(rig, pose); const up = Math.max(0, Math.sin(p.fromClock * Math.PI * 2) - 0.8) * 5, air = Math.sin(p.clock * Math.PI * 2) * 0.012;
    // Mostly bent over a book; now and then somebody looks up and around.
    turnBone(rig, pose, bones.spine[2], 1, 0, 0, -air); turnBone(rig, pose, bones.neck, 1, 0, 0, 0.34 - up * 0.42 + air); turnBone(rig, pose, bones.head, 1, 0, 0, 0.16 - up * 0.2); turnBone(rig, pose, bones.neck, 0, 1, 0, up * (p.mood - 0.5) * 1.4);
    this.chairs.spot(e.chair, b.root.position, LEVEL); b.root.quaternion.setFromEuler(LEVEL); b.root.scale.setScalar(0.96 + p.mood * 0.06); this.show(e, b); this.stats.seated++;
  }
  end(): void {
    const dt = Math.min(0.1, Math.max(0, crowdTime.value - this.clock)); this.clock = crowdTime.value; if (this.models.size === 0) return; for (const e of this.list) if (e.chair >= 0 && e.body) this.study(e, dt); this.chairs.flush();
    for (const o of [this.phones, this.canopies]) { o.visible = o.count > 0; if (o.count > 0) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; } }
  }
  dispose(): void { this.gone = true; for (const e of this.list) this.release(e); this.chairs.flush(); this.list.length = 0; this.known.clear(); for (const m of this.models.values()) m.dispose(); this.models.clear(); for (const o of [this.phones, this.canopies]) { o.removeFromParent(); o.geometry.dispose(); (o.material as MeshStandardNodeMaterial).dispose(); o.dispose(); } }
}

/**
 * The students that src/gameplay/sandbox/sitters.ts puts on the chairs of the buildings: simple figures, all in two instanced meshes. The ones
 * near the camera get a body here, and their figure is shrunk to nothing for that time.
 */
class Chairs {
  private readonly scene: Scene; private meshes: readonly InstancedMesh[] = []; private version = -1; private home = new Float32Array(0); private people: PersonState[] = []; private readonly spare: PersonState[] = []; private count = 0; private hidden = new Uint8Array(0); private changed = false;
  constructor(scene: Scene) { this.scene = scene; }
  /** Notices when the figures move to another building. */
  scan(frame: number, come: (p: PersonState, chair: number) => void, go: (p: PersonState) => void): void {
    if (this.meshes.length === 0) { if (frame % 30 !== 0) return; this.meshes = this.scene.children.filter((o): o is InstancedMesh => o.name === 'sitters' && o instanceof InstancedMesh); if (this.meshes.length === 0) return; }
    const m = this.meshes[0]!, n = m.visible ? m.count : 0; if (n === this.count && m.instanceMatrix.version === this.version) return;
    // The owner has written all places anew, so nothing is hidden any more.
    this.hidden = new Uint8Array(n); for (const p of this.people) { go(p); this.spare.push(p); } this.people = []; this.changed = false; this.home = (m.instanceMatrix.array as Float32Array).slice(0, n * 16); this.count = n; this.version = m.instanceMatrix.version;
    for (let i = 0; i < n; i++) { const p = this.spare.pop() ?? createPerson(); p.mood = (i * 0.61803 + 0.21) % 1; p.clock = p.mood; p.fromClock = (i * 0.377) % 1; p.seat = 'sit'; this.people.push(p); come(p, i); }
  }
  spot(i: number, at: Vector3, turned: Euler | null = null): void { const h = this.home, o = i * 16; at.set(h[o + 12]!, h[o + 13]!, h[o + 14]!); turned?.set(0, Math.atan2(h[o + 8]!, h[o]!), 0); }
  show(i: number, on: boolean): void { if (i >= this.count || (this.hidden[i] === 0) === on) return; this.hidden[i] = on ? 0 : 1; if (on) HALF.fromArray(this.home, i * 16); for (const m of this.meshes) m.setMatrixAt(i, on ? HALF : NONE); this.changed = true; }
  flush(): void { if (!this.changed) return; this.changed = false; for (const m of this.meshes) m.instanceMatrix.needsUpdate = true; this.version = this.meshes[0]!.instanceMatrix.version; }
}

/** The umbrella of the crowd in one piece: the origin is the grip, y points up. */
function umbrella(): BufferGeometry {
  const edge = Array.from({ length: 6 }, (_, i) => { const k = (i / 5) * 1.22; return new Vector2(Math.max(1e-4, 0.54 * Math.sin(k) / Math.sin(1.22)), 0.80 - 0.24 * (1 - Math.cos(k)) / (1 - Math.cos(1.22))); }), canopy = new LatheGeometry(edge, 16), pole = new CylinderGeometry(0.006, 0.006, 0.92, 6).translate(0, 0.39, 0), handle = new CylinderGeometry(0.013, 0.013, 0.16, 6).translate(0, -0.02, 0), parts = [canopy, pole, handle];
  // The colour of the person's own umbrella falls on the canopy; the pole stays dark.
  for (const q of parts) q.setAttribute('color', new BufferAttribute(new Float32Array(q.getAttribute('position').count * 3).fill(q === canopy ? 1 : 0.06), 3)); const g = mergeGeometries(parts); if (!g) throw new Error('the parts of the umbrella do not fit together'); for (const q of parts) q.dispose(); return g;
}
