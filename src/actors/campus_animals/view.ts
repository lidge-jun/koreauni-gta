import {
  AnimationMixer,
  Color,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type {
  AnimationAction,
  AnimationClip,
  BufferGeometry,
  Material,
  Object3D,
} from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { buildDogGeometries, buildPigeonGeometries, buildSquirrelGeometries } from './models.ts';
import {
  CREATURE_ASSET_KEYS,
  CULL_DISTANCE_M,
  MAX_FALLBACK_DRAW_CALLS,
} from './types.ts';
import type {
  AnimalSpecies,
  CampusAnimalsViewStats,
  CreatureAnimClip,
  DogRuntime,
  PigeonRuntime,
  SquirrelRuntime,
} from './types.ts';

interface GlbInstance {
  readonly id: string;
  readonly root: Object3D;
  readonly mixer: AnimationMixer;
  readonly actions: Map<CreatureAnimClip, AnimationAction>;
  currentClip: CreatureAnimClip | null;
}

interface FallbackMeshes {
  readonly squirrelBody: InstancedMesh;
  readonly squirrelTail: InstancedMesh;
  readonly dogBody: InstancedMesh;
  readonly dogLegs: InstancedMesh;
  readonly dogTail: InstancedMesh;
  readonly pigeonBody: InstancedMesh;
  readonly pigeonWings: InstancedMesh;
  readonly all: readonly InstancedMesh[];
  readonly geometries: readonly BufferGeometry[];
  readonly materials: readonly Material[];
}

const DOG_LEG_OFFSETS: readonly (readonly [x: number, y: number, z: number, phaseOffset: number])[] = [
  [-0.088, 0.34, -0.19, 0.0],
  [0.088, 0.34, -0.19, 0.5],
  [-0.092, 0.34, 0.19, 0.5],
  [0.092, 0.34, 0.19, 0.0],
];

const CLIP_MATCHERS: Readonly<Record<CreatureAnimClip, RegExp>> = {
  Idle: /^(idle|stand|rest|peck|sit|wait)/i,
  Walk: /^(walk|hop|trot|move|strut|patrol)/i,
  Run: /^(run|flee|fly|gallop|sprint|flap|soar|happy|jump)/i,
};

function resolveClipActions(
  mixer: AnimationMixer,
  animations: readonly AnimationClip[],
): Map<CreatureAnimClip, AnimationAction> {
  const actions = new Map<CreatureAnimClip, AnimationAction>();
  if (animations.length === 0) return actions;

  for (const key of ['Idle', 'Walk', 'Run'] as const) {
    const exact = animations.find((c) => c.name.toLowerCase() === key.toLowerCase());
    const matched = exact ?? animations.find((c) => CLIP_MATCHERS[key].test(c.name));
    if (matched) actions.set(key, mixer.clipAction(matched));
  }

  // Fallback to first available clip if naming is non-standard
  const first = mixer.clipAction(animations[0]!);
  if (!actions.has('Idle')) actions.set('Idle', first);
  if (!actions.has('Walk')) actions.set('Walk', actions.get('Idle') ?? first);
  if (!actions.has('Run')) actions.set('Run', actions.get('Walk') ?? first);
  return actions;
}

function safeCloneGltfScene(scene: Object3D): Object3D {
  try {
    return cloneSkinned(scene);
  } catch {
    return scene.clone(true);
  }
}

/**
 * Renderer for campus_animals supporting:
 * 1) Automatic 3D GLB rigged+animated upgrade slots:
 *    `creatures.live_squirrel` | `creatures.alley_dog` | `creatures.campus_pigeon`
 *    using s.assets.has(...) -> s.assets.load<GLTF>(...) + AnimationMixer (Idle/Walk/Run)
 * 2) Lightweight multi-part InstancedMesh fallback:
 *    strictly 7 draw calls (<= 8 ceiling), 0 PointLights, 60m distance culling, 0 dispose leaks.
 */
export class CampusAnimalsView {
  readonly root = new Group();
  private readonly s: Services;
  private readonly headless: boolean;
  private readonly cullDistSq: number;

  private fallback: FallbackMeshes | null = null;
  private readonly glbTemplates = new Map<AnimalSpecies, GLTF>();
  private readonly glbInstances = new Map<AnimalSpecies, Map<string, GlbInstance>>();
  private readonly glbActive: Record<AnimalSpecies, boolean> = {
    squirrel: false,
    dog: false,
    pigeon: false,
  };

  private readonly tmpMat = new Matrix4();
  private readonly tmpLocal = new Matrix4();
  private readonly tmpWorld = new Matrix4();
  private readonly tmpPos = new Vector3();
  private readonly tmpScale = new Vector3();
  private readonly tmpQuat = new Quaternion();
  private readonly tmpEuler = new Euler(0, 0, 0, 'YXZ');
  private readonly tmpColor = new Color();

  private lastCulled = 0;
  private lastVisible = 0;
  private disposed = false;

  constructor(s: Services, headless = false, cullDistanceM = CULL_DISTANCE_M) {
    this.s = s;
    this.headless = headless;
    this.cullDistSq = cullDistanceM * cullDistanceM;
    this.root.name = 'campus_animals';
  }

  /**
   * Builds fallback instanced meshes and checks s.assets.has(...) for GLB upgrade slots.
   * Awaits any available GLB assets safely (falling back automatically on missing/failed assets).
   */
  async init(squirrelCount: number, dogCount: number, pigeonCount: number): Promise<void> {
    if (this.disposed) return;
    if (!this.headless) {
      this.buildFallback(squirrelCount, dogCount, pigeonCount);
      if (!this.root.parent) this.s.scene.add(this.root);
    }
    await this.probeGlbSlots();
  }

  private buildFallback(squirrelCount: number, dogCount: number, pigeonCount: number): void {
    if (this.fallback) return;

    const sqGeo = buildSquirrelGeometries();
    const dogGeo = buildDogGeometries();
    const pgGeo = buildPigeonGeometries();

    const sqMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 });
    const dogMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.02 });
    const pgMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 });

    const makeInst = (name: string, geo: BufferGeometry, mat: Material, capacity: number): InstancedMesh => {
      const m = new InstancedMesh(geo, mat, Math.max(1, capacity));
      m.name = `campus_animals.${name}`;
      m.count = 0;
      m.visible = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    };

    const squirrelBody = makeInst('squirrel.body', sqGeo.body, sqMat, squirrelCount);
    const squirrelTail = makeInst('squirrel.tail', sqGeo.tail, sqMat, squirrelCount);
    const dogBody = makeInst('dog.body', dogGeo.body, dogMat, dogCount);
    const dogLegs = makeInst('dog.legs', dogGeo.leg, dogMat, dogCount * 4);
    const dogTail = makeInst('dog.tail', dogGeo.tail, dogMat, dogCount);
    const pigeonBody = makeInst('pigeon.body', pgGeo.body, pgMat, pigeonCount);
    const pigeonWings = makeInst('pigeon.wings', pgGeo.wing, pgMat, pigeonCount * 2);

    const all = [squirrelBody, squirrelTail, dogBody, dogLegs, dogTail, pigeonBody, pigeonWings] as const;
    if (all.length > MAX_FALLBACK_DRAW_CALLS) {
      throw new Error(`campus_animals fallback draw calls (${all.length}) exceeded ceiling (${MAX_FALLBACK_DRAW_CALLS})`);
    }

    this.fallback = {
      squirrelBody,
      squirrelTail,
      dogBody,
      dogLegs,
      dogTail,
      pigeonBody,
      pigeonWings,
      all,
      geometries: [sqGeo.body, sqGeo.tail, dogGeo.body, dogGeo.leg, dogGeo.tail, pgGeo.body, pgGeo.wing],
      materials: [sqMat, dogMat, pgMat],
    };
  }

  private async probeGlbSlots(): Promise<void> {
    const assets = this.s.assets;
    if (!assets || typeof assets.has !== 'function' || typeof assets.load !== 'function') return;

    const speciesList: readonly AnimalSpecies[] = ['squirrel', 'dog', 'pigeon'];
    await Promise.all(
      speciesList.map(async (species) => {
        const key = CREATURE_ASSET_KEYS[species];
        let hasSlot = false;
        try {
          hasSlot = assets.has(key);
        } catch {
          hasSlot = false;
        }
        if (!hasSlot) return;

        try {
          const gltf = await assets.load<GLTF>(key);
          if (this.disposed || !gltf || !gltf.scene) return;
          this.glbTemplates.set(species, gltf);
          this.glbActive[species] = true;
          if (!this.glbInstances.has(species)) {
            this.glbInstances.set(species, new Map());
          }
          if (!this.headless && !this.root.parent) {
            this.s.scene.add(this.root);
          }
        } catch {
          // Graceful fallback to procedural multi-part model when GLB fails to load
          this.glbActive[species] = false;
        }
      }),
    );
  }

  private getOrCreateGlbInstance(species: AnimalSpecies, id: string): GlbInstance | null {
    const template = this.glbTemplates.get(species);
    if (!template) return null;
    let map = this.glbInstances.get(species);
    if (!map) {
      map = new Map();
      this.glbInstances.set(species, map);
    }
    const existing = map.get(id);
    if (existing) return existing;

    const root = safeCloneGltfScene(template.scene);
    root.name = `campus_animals.glb.${id}`;
    root.rotation.order = 'YXZ';
    root.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
    const mixer = new AnimationMixer(root);
    const actions = resolveClipActions(mixer, template.animations ?? []);
    const idle = actions.get('Idle');
    if (idle) idle.play();

    this.root.add(root);
    const inst: GlbInstance = {
      id,
      root,
      mixer,
      actions,
      currentClip: idle ? 'Idle' : null,
    };
    map.set(id, inst);
    return inst;
  }

  private updateGlbInstance(
    species: AnimalSpecies,
    id: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
    scale: number,
    clip: CreatureAnimClip,
    visible: boolean,
    dt: number,
  ): void {
    const inst = this.getOrCreateGlbInstance(species, id);
    if (!inst) return;
    inst.root.visible = visible;
    if (!visible) return;

    inst.root.position.set(x, y, z);
    inst.root.rotation.set(pitch, yaw, roll);
    inst.root.scale.setScalar(scale);

    if (clip !== inst.currentClip) {
      const next = inst.actions.get(clip);
      const prev = inst.currentClip ? inst.actions.get(inst.currentClip) : undefined;
      if (next) {
        next.reset().setEffectiveWeight(1).play();
        if (prev && prev !== next) next.crossFadeFrom(prev, 0.16, false);
        inst.currentClip = clip;
      }
    }
    inst.mixer.update(dt);
  }

  private withinCull(x: number, y: number, z: number): boolean {
    const cam = this.s.camera.position;
    const dx = x - cam.x;
    const dy = y - cam.y;
    const dz = z - cam.z;
    return dx * dx + dy * dy + dz * dz <= this.cullDistSq;
  }

  frame(
    frameDt: number,
    squirrels: readonly SquirrelRuntime[],
    dogs: readonly DogRuntime[],
    pigeons: readonly PigeonRuntime[],
  ): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, frameDt));

    let culled = 0;
    let visible = 0;

    // ---- 1) Squirrels ----
    let sqCount = 0;
    for (const sq of squirrels) {
      const vis = this.withinCull(sq.position.x, sq.position.y, sq.position.z);
      if (vis) visible++;
      else culled++;

      if (this.glbActive.squirrel) {
        this.updateGlbInstance(
          'squirrel',
          sq.id,
          sq.position.x,
          sq.position.y,
          sq.position.z,
          sq.yaw,
          sq.state === 'stare' ? 0.25 * sq.alertness : sq.pitch,
          sq.roll,
          sq.scale,
          sq.animClip,
          vis,
          dt,
        );
        continue;
      }
      if (!vis || !this.fallback) continue;

      const bodyPitch = sq.state === 'stare' ? 0.34 * sq.alertness : sq.hopHeight > 0.02 ? 0.14 : 0;
      this.tmpEuler.set(bodyPitch, sq.yaw, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpWorld.compose(
        this.tmpPos.set(sq.position.x, sq.position.y, sq.position.z),
        this.tmpQuat,
        this.tmpScale.setScalar(sq.scale),
      );
      this.fallback.squirrelBody.setMatrixAt(sqCount, this.tmpWorld);
      this.fallback.squirrelBody.setColorAt(sqCount, this.tmpColor.setHex(sq.tintHex));

      // Bushy tail articulated bounce
      const tailWag = Math.sin(sq.phase * Math.PI * 2) * (sq.state === 'flee' ? 0.32 : 0.14);
      const tailPitch = sq.state === 'stare' ? -0.18 : 0.1 + sq.hopHeight * 1.1;
      this.tmpEuler.set(tailPitch, 0, tailWag);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpLocal.compose(this.tmpPos.set(0, 0.11, 0.11), this.tmpQuat, this.tmpScale.setScalar(1));
      this.tmpMat.multiplyMatrices(this.tmpWorld, this.tmpLocal);
      this.fallback.squirrelTail.setMatrixAt(sqCount, this.tmpMat);
      this.fallback.squirrelTail.setColorAt(sqCount, this.tmpColor.setHex(sq.tintHex));
      sqCount++;
    }

    // ---- 2) Neighborhood Dogs ----
    let dogCount = 0;
    let dogLegCount = 0;
    for (const dog of dogs) {
      const vis = this.withinCull(dog.position.x, dog.position.y, dog.position.z);
      if (vis) visible++;
      else culled++;

      if (this.glbActive.dog) {
        this.updateGlbInstance(
          'dog',
          dog.id,
          dog.position.x,
          dog.position.y,
          dog.position.z,
          dog.yaw,
          dog.pitch,
          dog.roll,
          dog.scale,
          dog.animClip,
          vis,
          dt,
        );
        continue;
      }
      if (!vis || !this.fallback) continue;

      const happyBounce = dog.state === 'petted' ? Math.abs(Math.sin(dog.wagPhase * 0.7)) * 0.04 : 0;
      const bodyPitch = dog.state === 'petted' ? 0.09 : 0;
      this.tmpEuler.set(bodyPitch, dog.yaw, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpWorld.compose(
        this.tmpPos.set(dog.position.x, dog.position.y + happyBounce, dog.position.z),
        this.tmpQuat,
        this.tmpScale.setScalar(dog.scale),
      );
      this.fallback.dogBody.setMatrixAt(dogCount, this.tmpWorld);
      this.fallback.dogBody.setColorAt(dogCount, this.tmpColor.setHex(dog.tintHex));

      // Articulated 4 legs stride
      const swingAmp = Math.min(0.52, dog.speed * 0.36);
      for (const [lx, ly, lz, phOff] of DOG_LEG_OFFSETS) {
        const swing = Math.sin((dog.phase + phOff) * Math.PI * 2) * swingAmp;
        this.tmpEuler.set(swing, 0, 0);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpLocal.compose(this.tmpPos.set(lx, ly, lz), this.tmpQuat, this.tmpScale.setScalar(1));
        this.tmpMat.multiplyMatrices(this.tmpWorld, this.tmpLocal);
        this.fallback.dogLegs.setMatrixAt(dogLegCount, this.tmpMat);
        this.fallback.dogLegs.setColorAt(dogLegCount, this.tmpColor.setHex(dog.tintHex));
        dogLegCount++;
      }

      // Wagging tail
      const wagAmp = dog.state === 'petted' ? 0.65 : dog.state === 'greet' ? 0.44 : 0.2;
      const wagZ = Math.sin(dog.wagPhase) * wagAmp;
      this.tmpEuler.set(0.15, 0, wagZ);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpLocal.compose(this.tmpPos.set(0, 0.45, 0.28), this.tmpQuat, this.tmpScale.setScalar(1));
      this.tmpMat.multiplyMatrices(this.tmpWorld, this.tmpLocal);
      this.fallback.dogTail.setMatrixAt(dogCount, this.tmpMat);
      this.fallback.dogTail.setColorAt(dogCount, this.tmpColor.setHex(dog.tintHex));
      dogCount++;
    }

    // ---- 3) Pigeons ----
    let pgCount = 0;
    let pgWingCount = 0;
    for (const pg of pigeons) {
      const vis = this.withinCull(pg.position.x, pg.position.y, pg.position.z);
      if (vis) visible++;
      else culled++;

      if (this.glbActive.pigeon) {
        this.updateGlbInstance(
          'pigeon',
          pg.id,
          pg.position.x,
          pg.position.y,
          pg.position.z,
          pg.yaw,
          pg.pitch,
          pg.roll,
          pg.scale,
          pg.animClip,
          vis,
          dt,
        );
        continue;
      }
      if (!vis || !this.fallback) continue;

      this.tmpEuler.set(pg.pitch, pg.yaw, pg.roll);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpWorld.compose(
        this.tmpPos.set(pg.position.x, pg.position.y, pg.position.z),
        this.tmpQuat,
        this.tmpScale.setScalar(pg.scale),
      );
      this.fallback.pigeonBody.setMatrixAt(pgCount, this.tmpWorld);
      this.fallback.pigeonBody.setColorAt(pgCount, this.tmpColor.setHex(pg.tintHex));

      const flying = pg.state === 'takeoff' || pg.state === 'circle' || pg.state === 'land';
      const flapAngle = flying ? Math.sin(pg.flapPhase * Math.PI * 2) * 0.85 : -1.18;
      for (const side of [-1, 1] as const) {
        this.tmpEuler.set(flying ? 0.08 : 0.15, flying ? 0 : side * 0.22, side * flapAngle);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpLocal.compose(
          this.tmpPos.set(side * 0.052, 0.145, 0.0),
          this.tmpQuat,
          this.tmpScale.set(side, 1, 1),
        );
        this.tmpMat.multiplyMatrices(this.tmpWorld, this.tmpLocal);
        this.fallback.pigeonWings.setMatrixAt(pgWingCount, this.tmpMat);
        this.fallback.pigeonWings.setColorAt(pgWingCount, this.tmpColor.setHex(pg.tintHex));
        pgWingCount++;
      }
      pgCount++;
    }

    if (this.fallback) {
      const flush = (mesh: InstancedMesh, count: number): void => {
        mesh.count = count;
        mesh.visible = count > 0;
        if (count > 0) {
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      };
      flush(this.fallback.squirrelBody, sqCount);
      flush(this.fallback.squirrelTail, sqCount);
      flush(this.fallback.dogBody, dogCount);
      flush(this.fallback.dogLegs, dogLegCount);
      flush(this.fallback.dogTail, dogCount);
      flush(this.fallback.pigeonBody, pgCount);
      flush(this.fallback.pigeonWings, pgWingCount);
    }

    this.lastCulled = culled;
    this.lastVisible = visible;
  }

  stats(): CampusAnimalsViewStats {
    let fallbackDrawCalls = 0;
    if (this.fallback) {
      for (const m of this.fallback.all) {
        if (m.visible && m.count > 0) fallbackDrawCalls++;
      }
    }
    let glbMixers = 0;
    let glbDrawCalls = 0;
    for (const map of this.glbInstances.values()) {
      for (const inst of map.values()) {
        glbMixers++;
        if (inst.root.visible) {
          inst.root.traverse((o) => {
            if (o instanceof Mesh && o.visible) glbDrawCalls++;
          });
        }
      }
    }
    return {
      drawCalls: fallbackDrawCalls + glbDrawCalls,
      pointLights: 0,
      culledCount: this.lastCulled,
      visibleCount: this.lastVisible,
      glbActive: { ...this.glbActive },
      glbMixerCount: glbMixers,
      disposed: this.disposed,
    };
  }

  /** Maximum number of fallback InstancedMeshes allocated (structural budget check). */
  get fallbackMeshCount(): number {
    return this.fallback ? this.fallback.all.length : 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const map of this.glbInstances.values()) {
      for (const inst of map.values()) {
        inst.mixer.stopAllAction();
        inst.mixer.uncacheRoot(inst.root);
        inst.root.removeFromParent();
      }
      map.clear();
    }
    this.glbInstances.clear();
    this.glbTemplates.clear();
    this.glbActive.squirrel = false;
    this.glbActive.dog = false;
    this.glbActive.pigeon = false;

    if (this.fallback) {
      for (const m of this.fallback.all) {
        m.removeFromParent();
        m.dispose();
      }
      for (const g of this.fallback.geometries) g.dispose();
      for (const mat of this.fallback.materials) mat.dispose();
      this.fallback = null;
    }

    this.root.removeFromParent();
    this.lastCulled = 0;
    this.lastVisible = 0;
  }
}
