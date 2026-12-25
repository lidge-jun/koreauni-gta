/**
 * Comprehensive verification of Wave 6 [W6-NPC-ROLES]:
 * - 4 iconic KU roles (cheerleader, graduate, barista, ta) classification, spatial/time placement, and standIn fallback
 * - OpenModeling V3 (52-bone Mixamo, no dummy leaf bones like HeadTop_End, 1-step-pair Idle/Walk/Run clips) compatibility
 * - Side-by-side coexistence of 52-bone V3 GLBs and 65-bone Tripo GLBs in NpcCast without crash or foot sliding
 * - Safe handling of missing optional finger bones, partial/broken clips, and code-only 0-GLB environments
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AnimationClip,
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  Skeleton,
  SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { Behaviour } from '../../src/actors/agents.ts';
import type { Visual } from '../../src/actors/agents.ts';
import type { Placed } from '../../src/actors/crowd.ts';
import { crowdTime } from '../../src/actors/crowd_material.ts';
import { MIXAMO } from '../../src/actors/fitted.ts';
import { FADE_S, Frustum } from '../../src/actors/lod.ts';
import { SOURCE, buildMoves } from '../../src/actors/moves.ts';
import type { SourceClips } from '../../src/actors/moves.ts';
import {
  BODIES,
  NpcCast,
  fitNpcModel,
  hasOwnMovements,
  prepareNpcScene,
} from '../../src/actors/npc_cast.ts';
import type { Body, House } from '../../src/actors/npc_cast.ts';
import { ROLES, roleOf, spots, standIn } from '../../src/actors/npc_roles.ts';
import type { Quarter, Role, TownMap, Who } from '../../src/actors/npc_roles.ts';
import { createPerson, resetPerson } from '../../src/actors/person.ts';
import type { PersonState } from '../../src/actors/person.ts';
import type { Clip, Rig } from '../../src/actors/pose.ts';
import { CLIP_FPS, readClip, readRig } from '../../src/actors/rig.ts';

// ---------------------------------------------------------------------------
// Synthetic 52-bone shared rig, V3 52-bone GLTF, and Tripo 65-bone GLTF builders
// (0 dependency on binary assets so every test runs cleanly in code-only CI)
// ---------------------------------------------------------------------------

interface BoneSpec {
  readonly name: string;
  readonly parent: string | null;
  readonly world: readonly [number, number, number];
}

const FINGER_NAMES = ['index', 'middle', 'ring', 'pinky', 'thumb'] as const;

function buildSharedBoneSpecs(): BoneSpec[] {
  const specs: BoneSpec[] = [
    { name: 'Root', parent: null, world: [0, 0, 0] },
    { name: 'pelvis', parent: 'Root', world: [0, 0.95, 0] },
    { name: 'spine_01', parent: 'pelvis', world: [0, 1.07, 0] },
    { name: 'spine_02', parent: 'spine_01', world: [0, 1.21, 0] },
    { name: 'spine_03', parent: 'spine_02', world: [0, 1.36, 0] },
    { name: 'neck_01', parent: 'spine_03', world: [0, 1.49, 0] },
    { name: 'head', parent: 'neck_01', world: [0, 1.61, 0] },
  ];
  for (const [suffix, sx] of [['_l', 1], ['_r', -1]] as const) {
    specs.push(
      { name: 'clavicle' + suffix, parent: 'spine_03', world: [sx * 0.08, 1.42, 0] },
      { name: 'upperarm' + suffix, parent: 'clavicle' + suffix, world: [sx * 0.18, 1.40, 0] },
      { name: 'lowerarm' + suffix, parent: 'upperarm' + suffix, world: [sx * 0.44, 1.40, 0] },
      { name: 'hand' + suffix, parent: 'lowerarm' + suffix, world: [sx * 0.68, 1.40, 0] },
    );
    const zOffsets: Record<(typeof FINGER_NAMES)[number], [number, number]> = {
      index: [0.025, 0.0],
      middle: [0.008, 0.0],
      ring: [-0.010, 0.0],
      pinky: [-0.028, 0.0],
      thumb: [0.036, -0.025],
    };
    for (const f of FINGER_NAMES) {
      const [dz, dy] = zOffsets[f];
      specs.push(
        { name: `${f}_01${suffix}`, parent: 'hand' + suffix, world: [sx * 0.74, 1.40 + dy, dz] },
        { name: `${f}_02${suffix}`, parent: `${f}_01${suffix}`, world: [sx * 0.78, 1.40 + dy, dz] },
        { name: `${f}_03${suffix}`, parent: `${f}_02${suffix}`, world: [sx * 0.81, 1.40 + dy, dz] },
      );
    }
    specs.push(
      { name: 'thigh' + suffix, parent: 'pelvis', world: [sx * 0.10, 0.91, 0] },
      { name: 'calf' + suffix, parent: 'thigh' + suffix, world: [sx * 0.10, 0.49, 0] },
      { name: 'foot' + suffix, parent: 'calf' + suffix, world: [sx * 0.10, 0.088, 0] },
      { name: 'ball' + suffix, parent: 'foot' + suffix, world: [sx * 0.10, 0.02, 0.14] },
    );
  }
  return specs;
}

const SHARED_SPECS = buildSharedBoneSpecs();

function buildSharedRig(): Rig {
  const scene = new Group();
  const byName = new Map<string, Bone>();
  const worldPos = new Map<string, readonly [number, number, number]>();
  for (const s of SHARED_SPECS) {
    const b = new Bone();
    b.name = s.name;
    worldPos.set(s.name, s.world);
    if (!s.parent) {
      b.position.set(s.world[0], s.world[1], s.world[2]);
      scene.add(b);
    } else {
      const pw = worldPos.get(s.parent)!;
      b.position.set(s.world[0] - pw[0], s.world[1] - pw[1], s.world[2] - pw[2]);
      byName.get(s.parent)!.add(b);
    }
    byName.set(s.name, b);
  }
  scene.updateMatrixWorld(true);
  return readRig(scene);
}

/** Build a looping gait AnimationClip targeting either shared bone names or Mixamo bone names. */
function makeGaitAnimClip(
  name: string,
  duration: number,
  swingAmp: number,
  kneeAmp: number,
  cycles: number,
  boneMap: (sharedName: string) => string,
  pelvisY: number,
): AnimationClip {
  const steps = Math.max(12, Math.round(duration * CLIP_FPS));
  const times: number[] = [];
  const hipPos: number[] = [];
  const lThighQ: number[] = [];
  const rThighQ: number[] = [];
  const lCalfQ: number[] = [];
  const rCalfQ: number[] = [];
  const lFootQ: number[] = [];
  const rFootQ: number[] = [];
  const q = new Quaternion();
  const axisX = new Vector3(1, 0, 0);

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * duration;
    const phi = (i / steps) * cycles * Math.PI * 2;
    times.push(t);

    // Left/right hip swing (around +X: positive rotates thigh backwards, negative forwards)
    const lSwing = Math.sin(phi) * swingAmp;
    const rSwing = Math.sin(phi + Math.PI) * swingAmp;
    // Lower pelvis to match straight stance leg chord so stance foot stays flat on ground (y = 0.02)
    hipPos.push(0, pelvisY - 0.822 * (1 - Math.cos(lSwing)), 0);
    // Symmetric knee-lift identity: cos(s - k/2) + cos(s + k/2) = 2*cos(s)*cos(k/2) < 2*cos(s)
    // guarantees the swinging foot stays strictly above ground for the entire swing arc
    const lKnee = Math.max(0, -Math.cos(phi)) * kneeAmp;
    const rKnee = Math.max(0, -Math.cos(phi + Math.PI)) * kneeAmp;
    const lHip = lSwing - 0.5 * lKnee;
    const rHip = rSwing - 0.5 * rKnee;

    q.setFromAxisAngle(axisX, lHip);
    lThighQ.push(q.x, q.y, q.z, q.w);
    q.setFromAxisAngle(axisX, rHip);
    rThighQ.push(q.x, q.y, q.z, q.w);
    q.setFromAxisAngle(axisX, lKnee);
    lCalfQ.push(q.x, q.y, q.z, q.w);
    q.setFromAxisAngle(axisX, rKnee);
    rCalfQ.push(q.x, q.y, q.z, q.w);
    // Keep foot sole flat during stance
    q.setFromAxisAngle(axisX, -(lHip + lKnee));
    lFootQ.push(q.x, q.y, q.z, q.w);
    q.setFromAxisAngle(axisX, -(rHip + rKnee));
    rFootQ.push(q.x, q.y, q.z, q.w);
  }

  return new AnimationClip(name, duration, [
    new VectorKeyframeTrack(boneMap('pelvis') + '.position', times, hipPos),
    new QuaternionKeyframeTrack(boneMap('thigh_l') + '.quaternion', times, lThighQ),
    new QuaternionKeyframeTrack(boneMap('thigh_r') + '.quaternion', times, rThighQ),
    new QuaternionKeyframeTrack(boneMap('calf_l') + '.quaternion', times, lCalfQ),
    new QuaternionKeyframeTrack(boneMap('calf_r') + '.quaternion', times, rCalfQ),
    new QuaternionKeyframeTrack(boneMap('foot_l') + '.quaternion', times, lFootQ),
    new QuaternionKeyframeTrack(boneMap('foot_r') + '.quaternion', times, rFootQ),
  ]);
}

function makeIdleAnimClip(name: string, duration: number, boneMap: (sharedName: string) => string, pelvisY: number): AnimationClip {
  const times = [0, duration * 0.5, duration];
  const q0 = new Quaternion();
  const q1 = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.02);
  return new AnimationClip(name, duration, [
    new VectorKeyframeTrack(boneMap('pelvis') + '.position', times, [0, pelvisY, 0, 0, pelvisY + 0.005, 0, 0, pelvisY, 0]),
    new QuaternionKeyframeTrack(boneMap('spine_02') + '.quaternion', times, [
      q0.x, q0.y, q0.z, q0.w,
      q1.x, q1.y, q1.z, q1.w,
      q0.x, q0.y, q0.z, q0.w,
    ]),
  ]);
}

function makeSourceMovesFactory(source: Rig): (rig: Rig) => ReturnType<typeof buildMoves> {
  const id = (n: string): string => n;
  const pelvisY = source.restT[1 * 3 + 1]!;
  const rawAnims: Record<keyof typeof SOURCE, AnimationClip> = {
    idle: makeIdleAnimClip(SOURCE.idle, 2.0, id, pelvisY),
    walk: makeGaitAnimClip(SOURCE.walk, 1.1, 0.42, 0.55, 1, id, pelvisY),
    jog: makeGaitAnimClip(SOURCE.jog, 0.72, 0.62, 0.85, 1, id, pelvisY),
    sprint: makeGaitAnimClip(SOURCE.sprint, 0.56, 0.78, 1.05, 1, id, pelvisY),
    talk: makeIdleAnimClip(SOURCE.talk, 2.0, id, pelvisY),
    sit: makeIdleAnimClip(SOURCE.sit, 2.0, id, pelvisY),
    drive: makeIdleAnimClip(SOURCE.drive, 2.0, id, pelvisY),
    hit: makeIdleAnimClip(SOURCE.hit, 0.6, id, pelvisY),
    fall: makeIdleAnimClip(SOURCE.fall, 1.2, id, pelvisY),
    call: makeIdleAnimClip(SOURCE.call, 2.0, id, pelvisY),
    knock: makeIdleAnimClip(SOURCE.knock, 0.8, id, pelvisY),
    carry: makeGaitAnimClip(SOURCE.carry, 1.1, 0.38, 0.5, 1, id, pelvisY),
  };
  return (rig: Rig) => {
    const clips = Object.fromEntries(
      Object.entries(SOURCE).map(([k, n]) => [
        k,
        readClip(rawAnims[k as keyof typeof SOURCE], rig, source, n.endsWith('_Loop')),
      ]),
    ) as unknown as SourceClips;
    return buildMoves(rig, clips);
  };
}

function makeSimpleSkinnedGeometry(withPlain: boolean): BufferGeometry {
  const g = new BufferGeometry();
  const positions = new Float32Array([
    -0.2, 0.0, 0.0,
     0.2, 0.0, 0.0,
     0.0, 1.7, 0.0,
     0.0, 0.9, 0.2,
  ]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uvs = new Float32Array([0, 0, 1, 0, 0.5, 1, 0.5, 0.5]);
  const skinIndex = new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const skinWeight = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setAttribute('normal', new BufferAttribute(normals, 3));
  g.setAttribute('uv', new BufferAttribute(uvs, 2));
  g.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  if (withPlain) {
    g.setAttribute('_plain', new BufferAttribute(new Float32Array(4 * 4).fill(1), 4));
  }
  g.setIndex([0, 1, 2, 0, 2, 3, 1, 3, 2]);
  return g;
}

interface SyntheticMixamoOptions {
  /** 'v3_52' = exact 52 Mixamo bones (no HeadTop_End etc.); 'tripo_65' = 52 + 13 dummy leaf end-bones; 'core_22' = missing optional fingers */
  readonly rigStyle: 'v3_52' | 'tripo_65' | 'core_22';
  /** Packed 3-LOD meshes (npcnear/npcfar/npcshadow + _plain) vs single V3 SkinnedMesh without _plain */
  readonly packedLods: boolean;
  /** Attach own Idle/Walk/Run clips */
  readonly ownClips?: 'none' | 'one_pair' | 'two_pair' | 'partial_only_idle' | 'degenerate_zero_stride';
  /** Optional prefix override (e.g. 'mixamorig1') */
  readonly prefix?: string;
  /** Optional height multiplier to verify retargeting */
  readonly heightScale?: number;
}

const DUMMY_LEAF_BONES: readonly (readonly [string, string, readonly [number, number, number]])[] = [
  ['HeadTop_End', 'Head', [0, 0.14, 0]],
  ['LeftEye', 'Head', [0.03, 0.04, 0.08]],
  ['RightEye', 'Head', [-0.03, 0.04, 0.08]],
  ['LeftToe_End', 'LeftToeBase', [0, 0, 0.05]],
  ['RightToe_End', 'RightToeBase', [0, 0, 0.05]],
  ['LeftHandIndex4', 'LeftHandIndex3', [0.02, 0, 0]],
  ['LeftHandMiddle4', 'LeftHandMiddle3', [0.02, 0, 0]],
  ['LeftHandRing4', 'LeftHandRing3', [0.02, 0, 0]],
  ['LeftHandPinky4', 'LeftHandPinky3', [0.02, 0, 0]],
  ['LeftHandThumb4', 'LeftHandThumb3', [0.02, 0, 0]],
  ['RightHandIndex4', 'RightHandIndex3', [-0.02, 0, 0]],
  ['RightHandMiddle4', 'RightHandMiddle3', [-0.02, 0, 0]],
  ['RightHandRing4', 'RightHandRing3', [-0.02, 0, 0]],
  ['RightHandPinky4', 'RightHandPinky3', [-0.02, 0, 0]],
  ['RightHandThumb4', 'RightHandThumb3', [-0.02, 0, 0]],
];

function buildSyntheticMixamoGlb(opts: SyntheticMixamoOptions): GLTF {
  const prefix = opts.prefix ?? 'mixamorig';
  const scale = opts.heightScale ?? 1.0;
  const scene = new Group();
  const armature = new Group();
  armature.name = 'Armature';
  scene.add(armature);

  const byShared = new Map<string, Bone>();
  const byMixamo = new Map<string, Bone>();
  const worldPos = new Map<string, readonly [number, number, number]>();
  const allBones: Bone[] = [];

  for (const s of SHARED_SPECS) {
    if (s.name === 'Root') continue;
    const isFinger = /^(index|middle|ring|pinky|thumb)_0[123]_[lr]$/.test(s.name);
    if (opts.rigStyle === 'core_22' && isFinger) continue;

    const canon = MIXAMO.get(s.name)!;
    const mixName = prefix + canon.slice('mixamorig'.length);
    const b = new Bone();
    b.name = mixName;
    const w: readonly [number, number, number] = [s.world[0] * scale, s.world[1] * scale, s.world[2] * scale];
    worldPos.set(s.name, w);

    if (s.parent === 'Root') {
      b.position.set(w[0], w[1], w[2]);
      armature.add(b);
    } else {
      const pw = worldPos.get(s.parent!)!;
      b.position.set(w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]);
      byShared.get(s.parent!)!.add(b);
    }
    byShared.set(s.name, b);
    byMixamo.set(canon.slice('mixamorig'.length), b);
    allBones.push(b);
  }

  if (opts.rigStyle === 'tripo_65') {
    for (const [leaf, parentStem, off] of DUMMY_LEAF_BONES) {
      const parentBone = byMixamo.get(parentStem);
      if (!parentBone) continue;
      const b = new Bone();
      b.name = prefix + leaf;
      b.position.set(off[0] * scale, off[1] * scale, off[2] * scale);
      parentBone.add(b);
      allBones.push(b);
    }
  }

  scene.updateMatrixWorld(true);
  const inverses = allBones.map((b) => new Matrix4().copy(b.matrixWorld).invert());
  const skeleton = new Skeleton(allBones, inverses);
  const mat = new MeshStandardMaterial({ name: 'npc_mat', color: 0x8b1e2b });

  if (opts.packedLods) {
    for (const lvl of ['npcnear', 'npcfar', 'npcshadow'] as const) {
      const m = new SkinnedMesh(makeSimpleSkinnedGeometry(true), mat);
      m.name = lvl;
      m.bind(skeleton, new Matrix4());
      scene.add(m);
    }
  } else {
    const m = new SkinnedMesh(makeSimpleSkinnedGeometry(false), mat);
    m.name = 'V3CharacterMesh';
    m.bind(skeleton, new Matrix4());
    scene.add(m);
  }

  const mixMap = (sharedName: string): string => prefix + MIXAMO.get(sharedName)!.slice('mixamorig'.length);
  const pelvisY = 0.95 * scale;
  const animations: AnimationClip[] = [];

  if (opts.ownClips === 'one_pair') {
    // OpenModeling V3: capitalized 1-step-pair Idle/Walk/Run (walk <= 1.8s, run <= 0.95s)
    animations.push(
      makeIdleAnimClip('Idle', 2.0, mixMap, pelvisY),
      makeGaitAnimClip('Walk', 1.0, 0.44, 0.56, 1, mixMap, pelvisY),
      makeGaitAnimClip('Run', 0.65, 0.68, 0.92, 1, mixMap, pelvisY),
    );
  } else if (opts.ownClips === 'two_pair') {
    // Legacy 2-step-pair clips (walk > 1.8s, run > 0.95s) -> triggers onePair()
    animations.push(
      makeIdleAnimClip('idle', 2.0, mixMap, pelvisY),
      makeGaitAnimClip('walk', 2.2, 0.44, 0.56, 2, mixMap, pelvisY),
      makeGaitAnimClip('run', 1.3, 0.68, 0.92, 2, mixMap, pelvisY),
    );
  } else if (opts.ownClips === 'partial_only_idle') {
    animations.push(makeIdleAnimClip('Idle', 2.0, mixMap, pelvisY));
  } else if (opts.ownClips === 'degenerate_zero_stride') {
    animations.push(
      makeIdleAnimClip('Idle', 2.0, mixMap, pelvisY),
      makeIdleAnimClip('Walk', 1.0, mixMap, pelvisY),
      makeIdleAnimClip('Run', 0.6, mixMap, pelvisY),
    );
  }

  return { scene, animations } as unknown as GLTF;
}

const source = buildSharedRig();
const movesFor = makeSourceMovesFactory(source);
const DT = 1 / 60;
const FULL = Math.ceil(FADE_S / DT) + 8;
const wide = Object.assign(new Frustum(), { sees: () => true });

interface SimAgent {
  v: Visual;
  p: PersonState;
  tags: Set<string> | null;
  alone: boolean;
}
let nextId = 1;
const makeAgent = (key: string, x: number, z: number, more: Partial<Visual> = {}, tags: string[] | null = null, seedOverride?: number): SimAgent => {
  const seed = seedOverride ?? ((nextId * 0.6180339) % 1);
  const p = createPerson();
  resetPerson(p, seed, 0.25);
  return {
    p,
    alone: false,
    tags: tags ? new Set(tags) : null,
    v: {
      id: nextId++,
      kind: 2,
      archetype: 0,
      key,
      seed,
      seed2: 0.25,
      flags: 0,
      behaviour: Behaviour.Idle,
      x,
      y: 0,
      z,
      yaw: 0,
      pitch: 0,
      roll: 0,
      px: x,
      py: 0,
      pz: z,
      pyaw: 0,
      ppitch: 0,
      proll: 0,
      ahead: 0,
      speed: 0,
      vx: 0,
      vz: 0,
      turn: 0,
      accel: 0,
      moved: 0,
      downedS: 0,
      fromSim: true,
      ex: 0,
      ey: 0,
      ez: 0,
      eyaw: 0,
      age: 1,
      distance: 0,
      stamp: 0,
      slot: -1,
      level: -1,
      fade: 1,
      ...more,
    } as Visual,
  };
};

const who = (key: string, seed: number, more: Partial<Who> = {}): Who => ({
  key,
  seed,
  tags: null,
  vehicle: null,
  quarter: 'street',
  wears: null,
  ...more,
});

const share = (key: string, quarter: Quarter, role: Role | null, extra: Partial<Who> = {}): number => {
  let n = 0;
  for (let i = 0; i < 1000; i++) if (roleOf(who(key, i / 1000, { quarter, ...extra })) === role) n++;
  return n / 1000;
};

class StageHarness {
  readonly scene = new Scene();
  readonly eye = { x: 0, y: 1.6, z: 0 };
  readonly quality = { current: { tier: 'high' as const } };
  readonly environment: { clockMinutes: number };
  readonly people: SimAgent[] = [];
  readonly cast: NpcCast;

  constructor(
    registry: Partial<Record<Role, () => GLTF | Promise<GLTF>>>,
    world: TownMap = {},
    clockMinutes = 15 * 60,
  ) {
    this.environment = { clockMinutes };
    const assets: House['assets'] = {
      has: (id: string) => id.startsWith('npc.') && Boolean(registry[id.slice(4) as Role]),
      load: async <T>(id: string): Promise<T> => {
        const loader = registry[id.slice(4) as Role];
        if (!loader) throw new Error('missing ' + id);
        return (await loader()) as unknown as T;
      },
    };
    const entities: House['entities'] = {
      get: (id: number) => ({ tags: this.people.find((a) => (a.v.id as number) === id)?.tags ?? new Set() }),
    } as unknown as House['entities'];
    this.cast = new NpcCast(
      {
        scene: this.scene,
        assets,
        entities,
        world,
        quality: this.quality as unknown as House['quality'],
        camera: { position: this.eye },
        environment: this.environment,
      },
      source,
      movesFor,
    );
  }

  add(...agents: SimAgent[]): this {
    this.people.push(...agents);
    return this;
  }

  frame(n = 1, dt = DT): void {
    for (let i = 0; i < n; i++) {
      this.cast.begin();
      crowdTime.value += dt;
      for (const a of this.people) {
        const v = a.v;
        const placed: Placed = {
          state: a.p,
          key: v.key,
          seed: v.seed,
          x: v.x,
          y: v.y,
          z: v.z,
          yaw: v.yaw,
          pitch: 0,
          roll: 0,
          distance: Math.hypot(v.x - this.eye.x, v.y + 0.9 - this.eye.y, v.z - this.eye.z),
          show: true,
        };
        v.age += dt;
        a.alone = this.cast.take(placed, v, 0, dt, wide, { x: 1e3, y: 0, z: 0, speed: 0 });
      }
      this.cast.end();
      const r = { info: { render: { drawCalls: 0 } } };
      for (const o of this.scene.children) {
        if (o instanceof SkinnedMesh && o.visible && !o.name.endsWith('shadow')) {
          (o.onBeforeRender as unknown as (r: unknown) => void).call(o, r);
          r.info.render.drawCalls++;
          (o.onAfterRender as unknown as (r: unknown) => void).call(o, r);
        }
      }
    }
  }

  body(a: SimAgent): Body | null {
    return (this.cast as unknown as { known: Map<PersonState, { body: Body | null }> }).known.get(a.p)?.body ?? null;
  }
}

const boneWorld = (b: Body, mixName: string): Vector3 =>
  new Vector3().setFromMatrixPosition(b.skeleton.bones.find((q) => q.name === mixName)!.matrixWorld);

// ---------------------------------------------------------------------------
// 1. 4종 아이코닉 역할 분류 & 공간/시간대 배치 (Tests 1-5)
// ---------------------------------------------------------------------------

test('1. ROLES & BODIES register cheerleader, graduate, barista, and ta', () => {
  for (const r of ['cheerleader', 'graduate', 'barista', 'ta'] as const) {
    assert.ok(ROLES.includes(r), `ROLES missing ${r}`);
    assert.ok(BODIES[r] >= 3, `BODIES[${r}] should be >= 3`);
  }
});

test('2. cheerleader spawns at campus cheer plazas in afternoon/evening and drops to 0 in morning/night', () => {
  const afternoon = share('studentB', 'campus', 'cheerleader', {
    spots: { cheer: true },
    clockMinutes: 16 * 60,
  });
  const evening = share('studentA', 'campus', 'cheerleader', {
    spots: { cheer: true },
    clockMinutes: 19 * 60 + 30,
  });
  const morning = share('studentB', 'campus', 'cheerleader', {
    spots: { cheer: true },
    clockMinutes: 9 * 60,
  });
  const lateNight = share('studentB', 'campus', 'cheerleader', {
    spots: { cheer: true },
    clockMinutes: 23 * 60,
  });
  const street = share('studentB', 'street', 'cheerleader', {
    spots: { cheer: true },
    clockMinutes: 16 * 60,
  });

  assert.ok(afternoon > 0.2, `expected afternoon cheerleader share > 0.2, got ${afternoon}`);
  assert.ok(evening > 0.2, `expected evening cheerleader share > 0.2, got ${evening}`);
  assert.equal(morning, 0, 'no spontaneous cheerleaders in early morning');
  assert.equal(lateNight, 0, 'no spontaneous cheerleaders late at night');
  assert.equal(street, 0, 'no spontaneous cheerleaders on plain street');
});

test('3. graduate spawns near Main Hall lawn, Inchon Hall, and Central Plaza photo spots', () => {
  const stuPhoto = share('studentA', 'campus', 'graduate', { spots: { photo: true } });
  const resPhoto = share('resident', 'campus', 'graduate', { spots: { photo: true } });
  const overlapPlaza = share('studentB', 'campus', 'graduate', {
    spots: { cheer: true, photo: true },
    clockMinutes: 15 * 60,
  });
  const overlapCheer = share('studentB', 'campus', 'cheerleader', {
    spots: { cheer: true, photo: true },
    clockMinutes: 15 * 60,
  });
  const offCampus = share('studentA', 'shops', 'graduate', { spots: { photo: true } });

  assert.ok(stuPhoto > 0.15, `student photo graduate share ${stuPhoto}`);
  assert.ok(resPhoto > 0.15, `resident photo graduate share ${resPhoto}`);
  assert.ok(overlapPlaza > 0.15 && overlapCheer > 0.2, 'Central Plaza afternoon has both cheerleaders and graduates');
  assert.equal(offCampus, 0);
});

test('4. barista spawns near cafes in shops quarter and never on campus or street', () => {
  const resCafe = share('resident', 'shops', 'barista', { spots: { cafe: true } });
  const stuCafe = share('studentB', 'shops', 'barista', { spots: { cafe: true } });
  const noCafe = share('resident', 'shops', 'barista', { spots: { cafe: false } });
  const onCampus = share('resident', 'campus', 'barista', { spots: { cafe: true } });

  assert.ok(resCafe > 0.2, `resident cafe barista share ${resCafe}`);
  assert.ok(stuCafe > 0.15, `student cafe barista share ${stuCafe}`);
  assert.equal(noCafe, 0);
  assert.equal(onCampus, 0);
});

test('5. ta spawns around campus lecture halls and science/engineering zone', () => {
  const resLecture = share('resident', 'campus', 'ta', { spots: { lecture: true } });
  const stuLecture = share('studentA', 'campus', 'ta', { spots: { lecture: true } });
  const hospital = share('resident', 'hospital', 'ta', { spots: { lecture: true } });
  const street = share('resident', 'street', 'ta', { spots: { lecture: true } });

  assert.ok(resLecture > 0.2, `resident lecture TA share ${resLecture}`);
  assert.ok(stuLecture > 0.12, `student lecture TA share ${stuLecture}`);
  assert.equal(hospital, 0);
  assert.equal(street, 0);
});

// ---------------------------------------------------------------------------
// 2. standIn() 폴백 및 manifest 자동 캐스팅 (Tests 6-8)
// ---------------------------------------------------------------------------

test('6. NpcCast falls back via standIn() when new role GLBs are not yet registered in assets', async () => {
  // Only legacy existing GLBs are present in manifest; the 4 new roles are NOT registered.
  const h = new StageHarness({
    student_m: () => buildSyntheticMixamoGlb({ rigStyle: 'tripo_65', packedLods: true, ownClips: 'none' }),
    student_f: () => buildSyntheticMixamoGlb({ rigStyle: 'tripo_65', packedLods: true, ownClips: 'none' }),
    shopkeeper: () => buildSyntheticMixamoGlb({ rigStyle: 'tripo_65', packedLods: true, ownClips: 'none' }),
  });
  await h.cast.load();

  const cheer = makeAgent('studentA', -6, -6, {}, ['name:응원단장']);
  const gradM = makeAgent('studentA', -2, -6, {}, ['name:졸업생']);
  const gradF = makeAgent('studentB', 2, -6, {}, ['name:학사모 선배']);
  const barista = makeAgent('resident', 6, -6, {}, ['name:안암 바리스타']);
  const ta = makeAgent('resident', 10, -6, {}, ['name:연구실 조교']);

  h.add(cheer, gradM, gradF, barista, ta).frame(FULL);

  assert.equal(h.body(cheer)?.model.role, 'student_f', 'cheerleader falls back to student_f');
  assert.equal(h.body(gradM)?.model.role, 'student_m', 'male graduate falls back to student_m');
  assert.equal(h.body(gradF)?.model.role, 'student_f', 'female graduate falls back to student_f');
  assert.equal(h.body(barista)?.model.role, 'shopkeeper', 'barista falls back to shopkeeper');
  assert.equal(h.body(ta)?.model.role, 'student_m', 'ta falls back to student_m');

  h.cast.dispose();
});

test('7. NpcCast automatically loads and casts new role V3 GLBs once registered in assets', async () => {
  const h = new StageHarness({
    student_m: () => buildSyntheticMixamoGlb({ rigStyle: 'tripo_65', packedLods: true, ownClips: 'none' }),
    cheerleader: () => buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair' }),
    graduate: () => buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair' }),
    barista: () => buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair' }),
    ta: () => buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair' }),
  });
  await h.cast.load();

  const cheer = makeAgent('studentB', -6, -6, {}, ['name:입실렌티 단장']);
  const grad = makeAgent('studentA', -2, -6, {}, ['name:졸업생']);
  const barista = makeAgent('resident', 2, -6, {}, ['name:카페 바리스타']);
  const ta = makeAgent('resident', 6, -6, {}, ['name:대학원생']);

  h.add(cheer, grad, barista, ta).frame(FULL);

  assert.equal(h.body(cheer)?.model.role, 'cheerleader');
  assert.equal(h.body(grad)?.model.role, 'graduate');
  assert.equal(h.body(barista)?.model.role, 'barista');
  assert.equal(h.body(ta)?.model.role, 'ta');
  assert.equal(h.cast.models.get('cheerleader')!.usedOwnClips, true);
  assert.equal(h.cast.models.get('student_m')!.usedOwnClips, false);

  h.cast.dispose();
});

test('8. code-only environment with zero registered NPC GLBs operates with 0 errors', async () => {
  const h = new StageHarness({});
  await h.cast.load();
  assert.equal(h.cast.models.size, 0);

  const a = makeAgent('studentA', 0, -5, {}, ['name:응원단장']);
  const b = makeAgent('resident', 3, -5, {}, ['name:바리스타']);
  h.add(a, b).frame(60);

  assert.equal(h.body(a), null);
  assert.equal(h.body(b), null);
  assert.equal(a.alone, false);
  assert.equal(b.alone, false);
  assert.equal(h.scene.children.filter((o) => o.visible).length, 0);
  h.cast.dispose();
});

// ---------------------------------------------------------------------------
// 3. OpenModeling V3 52본 + 1-step-pair 클립 + 65본 Tripo 공존 검증 (Tests 9-14)
// ---------------------------------------------------------------------------

test('9. 52-bone V3 GLB (no HeadTop_End/leaf bones) with 1-step-pair Idle/Walk/Run fits cleanly via withOwn()', () => {
  const v3 = buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair', heightScale: 1.04 });
  let boneCount = 0;
  v3.scene.traverse((o) => {
    if (o instanceof SkinnedMesh) boneCount = o.skeleton.bones.length;
  });
  assert.equal(boneCount, 52, 'V3 GLB has exact 52 Mixamo bones without dummy leaf bones');
  assert.equal(v3.scene.getObjectByName('mixamorigHeadTop_End'), undefined);
  assert.equal(hasOwnMovements(v3.animations), true);

  const fitted = fitNpcModel(v3, source, movesFor);
  assert.equal(fitted.usedOwnClips, true);
  assert.ok(Number.isFinite(fitted.moves.stride.walk) && fitted.moves.stride.walk > 0.3, `walk stride=${fitted.moves.stride.walk}`);
  assert.ok(Number.isFinite(fitted.moves.stride.jog) && fitted.moves.stride.jog > 0.4, `jog stride=${fitted.moves.stride.jog}`);
  assert.ok(Number.isFinite(fitted.moves.stride.sprint) && fitted.moves.stride.sprint > 0.5, `sprint stride=${fitted.moves.stride.sprint}`);
  // 1-step-pair Walk (1.0s <= 1.8s) must NOT be halved by onePair()
  assert.ok(Math.abs(fitted.moves.clips.walk.length - 1.0) < 0.05, `walk length=${fitted.moves.clips.walk.length}`);
  // Footing & rest tables are recomputed for the V3 clips
  assert.equal(fitted.moves.footing.walk!.side.length, fitted.moves.clips.walk.frames);
  assert.equal(fitted.moves.rest.idle!.length, 2);
});

test('10. 2-step-pair Idle/Walk/Run clips are halved by onePair() while 1-step-pair clips are preserved', () => {
  const twoPair = buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'two_pair' });
  const fitted = fitNpcModel(twoPair, source, movesFor);
  assert.equal(fitted.usedOwnClips, true);
  // 2.2s walk halved to 1.1s
  assert.ok(Math.abs(fitted.moves.clips.walk.length - 1.1) < 0.05, `halved walk length=${fitted.moves.clips.walk.length}`);
  assert.ok(Number.isFinite(fitted.moves.stride.walk) && fitted.moves.stride.walk > 0.3);
});

test('11. 52-bone V3 NPC and 65-bone Tripo NPC coexist in the same NpcCast stage with shared shader nodes', async () => {
  const h = new StageHarness({
    student_m: () => buildSyntheticMixamoGlb({ rigStyle: 'tripo_65', packedLods: true, ownClips: 'none' }),
    cheerleader: () => buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair', heightScale: 0.96 }),
  });
  await h.cast.load();

  const tripoModel = h.cast.models.get('student_m')!;
  const v3Model = h.cast.models.get('cheerleader')!;
  assert.equal(tripoModel.bodies[0]!.skeleton.bones.length, 67, 'Tripo has 52 + 15 dummy leaf bones');
  assert.equal(v3Model.bodies[0]!.skeleton.bones.length, 52, 'V3 has 52 Mixamo bones');
  // Shared TSL shader nodes across both models
  for (const k of ['colorNode', 'roughnessNode', 'maskNode', 'maskShadowNode'] as const) {
    assert.ok(tripoModel.material[k] === v3Model.material[k], `shared shader node ${k}`);
  }
  // V3 unpacked mesh received neutral _plain vec4 attribute automatically
  assert.equal(v3Model.geometries[0]!.getAttribute('_plain').itemSize, 4);

  const tripoAgent = makeAgent('studentA', -3, -6, { behaviour: Behaviour.Walk, speed: 1.35, moved: 1.35 * DT }, ['name:신입생']);
  const v3Agent = makeAgent('studentB', 3, -6, { behaviour: Behaviour.Walk, speed: 1.35, moved: 1.35 * DT }, ['name:응원단장']);
  h.add(tripoAgent, v3Agent).frame(FULL + 30);

  const bTripo = h.body(tripoAgent)!;
  const bV3 = h.body(v3Agent)!;
  assert.ok(bTripo && bV3);
  for (const b of [bTripo, bV3]) {
    for (const q of b.skeleton.bones) {
      const y = q.matrixWorld.elements[13]!;
      assert.ok(Number.isFinite(y) && y > -0.06, `${b.model.role} bone ${q.name} y=${y}`);
    }
  }
  assert.ok(boneWorld(bV3, 'mixamorigHead').y > 1.3);
  assert.ok(boneWorld(bTripo, 'mixamorigHead').y > 1.3);

  h.cast.dispose();
  assert.equal(h.cast.models.size, 0);
});

test('12. walking 52-bone V3 NPC with 1-step-pair clips keeps planted feet steady without excessive sliding', async () => {
  const h = new StageHarness({
    cheerleader: () => buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair' }),
  });
  await h.cast.load();

  const speed = 1.3;
  const agent = makeAgent('studentB', 0, -4, { behaviour: Behaviour.Walk, speed, moved: speed * DT }, ['name:응원단장'], 0.2);
  h.add(agent).frame(FULL + 20);
  assert.equal(agent.p.move, 'walk');
  const body = h.body(agent)!;
  assert.ok(body);

  const toes = ['mixamorigLeftToeBase', 'mixamorigRightToeBase'] as const;
  const low = [Infinity, Infinity];
  for (let i = 0; i < 90; i++) {
    agent.v.z -= speed * DT;
    h.eye.z = agent.v.z + 4;
    h.frame();
    toes.forEach((t, k) => {
      low[k] = Math.min(low[k]!, boneWorld(body, t).y);
    });
  }

  let worstSlide = 0;
  const anchor: (Vector3 | null)[] = [null, null];
  for (let i = 0; i < 180; i++) {
    agent.v.z -= speed * DT;
    h.eye.z = agent.v.z + 4;
    h.frame();
    toes.forEach((t, k) => {
      const pos = boneWorld(body, t);
      if (pos.y < low[k]! + 0.01) {
        anchor[k] ??= pos.clone();
        worstSlide = Math.max(worstSlide, Math.hypot(pos.x - anchor[k]!.x, pos.z - anchor[k]!.z));
      } else {
        anchor[k] = null;
      }
    });
  }

  assert.ok(worstSlide < 0.08, `planted foot slid ${(worstSlide * 100).toFixed(1)} cm`);
  h.cast.dispose();
});

test('13. prepareNpcScene() safely handles missing optional finger bones & Mixamo prefix variants, while refusing missing core bones', () => {
  // Missing all 30 optional finger bones (only 22 core bones) + mixamorig1 prefix variant
  const slim = buildSyntheticMixamoGlb({
    rigStyle: 'core_22',
    packedLods: false,
    ownClips: 'one_pair',
    prefix: 'mixamorig1',
  });
  const added = prepareNpcScene(slim.scene, source, slim.animations);
  assert.equal(added, 30, 'synthesised 30 optional finger proxy bones');
  const fitted = fitNpcModel(slim, source, movesFor);
  assert.equal(fitted.usedOwnClips, true, 'prefix-normalised V3 clips play cleanly');
  assert.ok(fitted.fit.rig.bindT.every((v) => Number.isFinite(v)), 'no NaN in fitted rig bindT');
  assert.ok(fitted.fit.rig.restT.every((v) => Number.isFinite(v)), 'no NaN in fitted rig restT');

  // Complete 52-bone V3 rig adds 0 proxy bones
  const full52 = buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'none' });
  assert.equal(prepareNpcScene(full52.scene, source), 0);

  // Missing required core bone (pelvis) must still be refused
  const broken = new Group();
  broken.add(new Bone());
  assert.throws(() => fitNpcModel({ scene: broken, animations: [] }, source, movesFor), /no bone for pelvis/);
});

test('14. partial or degenerate own clips and failed GLB loads degrade gracefully without crashing', async () => {
  // Partial clips (only Idle) -> safely uses shared moves
  const partial = buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'partial_only_idle' });
  assert.equal(hasOwnMovements(partial.animations), false);
  const f1 = fitNpcModel(partial, source, movesFor);
  assert.equal(f1.usedOwnClips, false);

  // Degenerate zero-stride clips -> caught and falls back to shared moves
  const warn = console.warn;
  console.warn = () => {};
  const deg = buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'degenerate_zero_stride' });
  const f2 = fitNpcModel(deg, source, movesFor);
  assert.equal(f2.usedOwnClips, false);

  // Load failure on cheerleader -> already-enrolled cheerleader falls back to student_f
  let failCheer: ((err: Error) => void) | null = null;
  let notifyStarted!: () => void;
  const cheerStarted = new Promise<void>((resolve) => { notifyStarted = resolve; });
  const h = new StageHarness({
    student_f: () => buildSyntheticMixamoGlb({ rigStyle: 'tripo_65', packedLods: true, ownClips: 'none' }),
    cheerleader: () => new Promise<GLTF>((_res, rej) => { failCheer = rej; notifyStarted(); }),
  });
  const loading = h.cast.load();
  await cheerStarted;
  // Enrol cheerleader while cheerleader GLB is still in flight
  const cheer = makeAgent('studentB', 0, -5, {}, ['name:응원단장']);
  h.add(cheer).frame(5);
  // Reject cheerleader GLB load
  failCheer!(new Error('404'));
  await loading;
  console.warn = warn;

  h.frame(FULL);
  assert.equal(h.body(cheer)?.model.role, 'student_f', 'waiting cheerleader cleanly reassigned to standIn student_f');
  h.cast.dispose();
});

test('15. NpcCast wires TownMap spots() and environment.clockMinutes into live spatial role assignment', async () => {
  const box = (cx: number, cz: number, half: number): readonly (readonly [number, number])[] => [
    [cx - half, cz - half],
    [cx + half, cz - half],
    [cx + half, cz + half],
    [cx - half, cz + half],
  ];
  const world: TownMap = {
    areas: [{ kind: 'university', name: '고려대학교 서울캠퍼스', ring: box(0, 0, 200) }],
    buildings: [{ name: '4.18기념관', ring: box(0, -8, 12) }],
    pois: [{ kind: 'library', name: '고려대학교 중앙광장 열람실', position: { x: 0, y: 0, z: -8 } }],
  };
  // Verify spots(world) marks (0, -8) as a cheer spot
  assert.equal(spots(world)(0, -8).cheer, true);

  // Pick a deterministic seed that rolls cheerleader in afternoon at cheer spot
  let cheerSeed = -1;
  for (let i = 0; i < 200; i++) {
    const s = i / 200;
    if (roleOf(who('studentB', s, { quarter: 'campus', spots: { cheer: true }, clockMinutes: 16 * 60 })) === 'cheerleader') {
      cheerSeed = s;
      break;
    }
  }
  assert.ok(cheerSeed >= 0, 'found deterministic cheerleader seed');

  const h = new StageHarness(
    {
      student_f: () => buildSyntheticMixamoGlb({ rigStyle: 'tripo_65', packedLods: true, ownClips: 'none' }),
      cheerleader: () => buildSyntheticMixamoGlb({ rigStyle: 'v3_52', packedLods: false, ownClips: 'one_pair' }),
    },
    world,
    16 * 60,
  );
  await h.cast.load();

  const a = makeAgent('studentB', 0, -8, {}, null, cheerSeed);
  h.add(a).frame(FULL);
  assert.equal(h.body(a)?.model.role, 'cheerleader', 'NpcCast casts cheerleader using world spots + afternoon clockMinutes');
  h.cast.dispose();
});

test('16. prepareNpcScene() + fitNpcModel() seamlessly bridge 16-bone simplified UniRig skeletons (e.g. npc_graduate) preserving bind world positions', () => {
  const source = buildSharedRig();
  const movesFor = makeSourceMovesFactory(source);

  // Build a 16-bone UniRig-style Mixamo hierarchy (no Spine1, Spine2, LeftShoulder, RightShoulder, LeftToeBase, RightToeBase, or fingers)
  const root = new Group();
  const spec16: readonly [string, string | null, readonly [number, number, number]][] = [
    ['mixamorig:Hips', null, [0, 0.95, 0]],
    ['mixamorig:Spine', 'mixamorig:Hips', [0, 1.08, 0]],
    ['mixamorig:Neck', 'mixamorig:Spine', [0, 1.49, 0]],
    ['mixamorig:Head', 'mixamorig:Neck', [0, 1.61, 0]],
    ['mixamorig:LeftArm', 'mixamorig:Spine', [0.18, 1.40, 0]],
    ['mixamorig:LeftForeArm', 'mixamorig:LeftArm', [0.44, 1.40, 0]],
    ['mixamorig:LeftHand', 'mixamorig:LeftForeArm', [0.68, 1.40, 0]],
    ['mixamorig:RightArm', 'mixamorig:Spine', [-0.18, 1.40, 0]],
    ['mixamorig:RightForeArm', 'mixamorig:RightArm', [-0.44, 1.40, 0]],
    ['mixamorig:RightHand', 'mixamorig:RightForeArm', [-0.68, 1.40, 0]],
    ['mixamorig:LeftUpLeg', 'mixamorig:Hips', [0.10, 0.92, 0]],
    ['mixamorig:LeftLeg', 'mixamorig:LeftUpLeg', [0.10, 0.50, 0]],
    ['mixamorig:LeftFoot', 'mixamorig:LeftLeg', [0.10, 0.09, 0]],
    ['mixamorig:RightUpLeg', 'mixamorig:Hips', [-0.10, 0.92, 0]],
    ['mixamorig:RightLeg', 'mixamorig:RightUpLeg', [-0.10, 0.50, 0]],
    ['mixamorig:RightFoot', 'mixamorig:RightLeg', [-0.10, 0.09, 0]],
  ];
  const bones = new Map<string, Bone>();
  const origWorld = new Map<string, Vector3>();
  for (const [name, parentName, world] of spec16) {
    const b = new Bone();
    b.name = name;
    if (parentName) {
      const p = bones.get(parentName)!;
      const pw = origWorld.get(parentName)!;
      b.position.set(world[0] - pw.x, world[1] - pw.y, world[2] - pw.z);
      p.add(b);
    } else {
      b.position.set(world[0], world[1], world[2]);
      root.add(b);
    }
    bones.set(name, b);
    origWorld.set(name, new Vector3(world[0], world[1], world[2]));
  }
  root.updateMatrixWorld(true);

  const mixMap = (sharedName: string): string => 'mixamorig:' + MIXAMO.get(sharedName)!.slice('mixamorig'.length);
  const clips = [
    makeIdleAnimClip('Idle', 2.0, mixMap, 0.95),
    makeGaitAnimClip('Walk', 1.0, 0.44, 0.56, 1, mixMap, 0.95),
    makeGaitAnimClip('Run', 0.65, 0.68, 0.92, 1, mixMap, 0.95),
  ];

  const res = fitNpcModel({ scene: root, animations: clips }, source, movesFor);
  assert.equal(res.usedOwnClips, true, '16-bone V3 model must preserve own Idle/Walk/Run clips');
  assert.equal([...res.fit.rig.bindT, ...res.fit.rig.restT].some((v) => !Number.isFinite(v)), false, 'fitted rig must have zero NaN/Infinity');

  // Verify every real skinned bone retained its exact bind-pose world position (0 skinning drift)
  root.updateMatrixWorld(true);
  for (const [origName, expectedPos] of origWorld) {
    const canon = origName.replace(/^mixamorig:/, 'mixamorig');
    const b = root.getObjectByName(canon);
    assert.ok(b, `original bone ${canon} must still exist`);
    const actual = b.getWorldPosition(new Vector3());
    assert.ok(actual.distanceTo(expectedPos) < 1e-5, `${canon} bind world pos drifted by ${actual.distanceTo(expectedPos)}`);
  }
  // Verify bridged parent hierarchy matches shared rig (LeftArm under LeftShoulder under Spine2 under Spine1 under Spine)
  assert.equal(root.getObjectByName('mixamorigLeftArm')?.parent?.name, 'mixamorigLeftShoulder');
  assert.equal(root.getObjectByName('mixamorigLeftShoulder')?.parent?.name, 'mixamorigSpine2');
  assert.equal(root.getObjectByName('mixamorigNeck')?.parent?.name, 'mixamorigSpine2');
  assert.equal(root.getObjectByName('mixamorigSpine2')?.parent?.name, 'mixamorigSpine1');
  assert.equal(root.getObjectByName('mixamorigSpine1')?.parent?.name, 'mixamorigSpine');
});
