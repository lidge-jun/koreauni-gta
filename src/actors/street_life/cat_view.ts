import {
  AnimationMixer,
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three/webgpu';
import type { AnimationAction, BufferGeometry, Material, Object3D } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { EntityId, Pose } from '../../contracts/entity.ts';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import type { BeojjiMode } from './types.ts';

const MAX_VIEW_M = 65;
const CAT_ASSET_ID = 'creature.cat_beojji';
const DOWN = { x: 0, y: -1, z: 0 } as const;

interface LimbRig {
  readonly pivot: Group;
  readonly phase: number;
}

/**
 * Self-contained lightweight calico 3D mesh for campus cat Beojji.
 * Avoids importing from src/gameplay to keep src/actors chunk boundaries acyclic.
 */
export class BeojjiView {
  private readonly s: Services;
  private readonly headless: boolean;
  private readonly root = new Group();
  private readonly standGroup = new Group();
  private readonly sitGroup = new Group();
  private readonly headGroup = new Group();
  private readonly sitHeadGroup = new Group();
  private readonly tailSegments: Group[] = [];
  private readonly limbs: LimbRig[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };

  private built = false;
  private disposed = false;
  private glbLoading = false;
  private glbModel: Object3D | null = null;
  private mixer: AnimationMixer | null = null;
  private actions: { idle: AnimationAction | null; walk: AnimationAction | null; run: AnimationAction | null } = {
    idle: null,
    walk: null,
    run: null,
  };
  private activeClip: 'idle' | 'walk' | 'run' | null = null;
  private phase = 0;
  private clock = 0;
  private lookTimer = 0;
  private groundLift = 0;
  private shownLift = 0;
  private sitBlend = 0;

  constructor(s: Services, headless = false) {
    this.s = s;
    this.headless = headless;
    this.root.name = 'street_life_beojji';
    this.root.visible = false;
  }

  private addGeo<T extends BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private addMat<T extends Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private build(): void {
    if (this.built) return;
    this.built = true;

    // Calico palette: warm cream base, ginger patches, charcoal patches, rosy nose/ears, amber eyes.
    const cream = this.addMat(new MeshStandardMaterial({ color: 0xf1eadc, roughness: 0.88 }));
    const ginger = this.addMat(new MeshStandardMaterial({ color: 0xc97434, roughness: 0.88 }));
    const dark = this.addMat(new MeshStandardMaterial({ color: 0x262222, roughness: 0.9 }));
    const pink = this.addMat(new MeshStandardMaterial({ color: 0xd4928a, roughness: 0.6 }));
    const iris = this.addMat(new MeshStandardMaterial({ color: 0xc4952e, roughness: 0.2 }));
    const pupil = this.addMat(new MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.15 }));
    const collar = this.addMat(new MeshStandardMaterial({ color: 0x8b1029, roughness: 0.55 }));

    const makeMesh = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    const buildHead = (target: Group): void => {
      const skull = this.addGeo(new SphereGeometry(0.068, 14, 12));
      skull.scale(1.04, 0.92, 1.05);
      target.add(makeMesh(skull, cream, 0, 0, 0));

      const patchR = this.addGeo(new SphereGeometry(0.044, 10, 8));
      target.add(makeMesh(patchR, ginger, 0.032, 0.024, -0.01));
      const patchL = this.addGeo(new SphereGeometry(0.038, 10, 8));
      target.add(makeMesh(patchL, dark, -0.034, 0.026, 0.008));

      const muzzle = this.addGeo(new SphereGeometry(0.032, 10, 8));
      muzzle.scale(1.1, 0.78, 0.9);
      target.add(makeMesh(muzzle, cream, 0, -0.018, -0.052));

      const nose = this.addGeo(new SphereGeometry(0.009, 8, 6));
      target.add(makeMesh(nose, pink, 0, -0.012, -0.078));

      const earGeo = this.addGeo(new CylinderGeometry(0.004, 0.024, 0.052, 6));
      const innerEarGeo = this.addGeo(new CylinderGeometry(0.002, 0.014, 0.036, 6));
      for (const side of [-1, 1] as const) {
        const ear = makeMesh(earGeo, side < 0 ? dark : ginger, side * 0.042, 0.062, -0.004);
        ear.rotation.z = -side * 0.24;
        target.add(ear);
        const inner = makeMesh(innerEarGeo, pink, side * 0.041, 0.058, -0.014);
        inner.rotation.z = -side * 0.24;
        target.add(inner);

        const eye = makeMesh(this.addGeo(new SphereGeometry(0.012, 8, 8)), iris, side * 0.028, 0.008, -0.058);
        const p = makeMesh(this.addGeo(new SphereGeometry(0.006, 6, 6)), pupil, side * 0.028, 0.008, -0.067);
        target.add(eye, p);
      }
    };

    // Standing torso (-z forward)
    const torsoGeo = this.addGeo(new SphereGeometry(0.095, 16, 12));
    torsoGeo.scale(0.84, 0.88, 2.05);
    this.standGroup.add(makeMesh(torsoGeo, cream, 0, 0.22, 0.01));

    const backGinger = this.addGeo(new SphereGeometry(0.082, 12, 10));
    backGinger.scale(0.82, 0.76, 1.12);
    this.standGroup.add(makeMesh(backGinger, ginger, 0.018, 0.245, -0.035));

    const hipDark = this.addGeo(new SphereGeometry(0.08, 12, 10));
    hipDark.scale(0.82, 0.8, 0.95);
    this.standGroup.add(makeMesh(hipDark, dark, -0.015, 0.238, 0.11));

    // Crimson Korea University collar
    const collarGeo = this.addGeo(new CylinderGeometry(0.052, 0.056, 0.018, 12));
    const standCollar = makeMesh(collarGeo, collar, 0, 0.255, -0.155);
    standCollar.rotation.x = 0.45;
    this.standGroup.add(standCollar);

    this.headGroup.position.set(0, 0.305, -0.215);
    buildHead(this.headGroup);
    this.standGroup.add(this.headGroup);

    // 4 articulated legs
    const legGeo = this.addGeo(new CylinderGeometry(0.018, 0.014, 0.18, 8));
    const pawGeo = this.addGeo(new SphereGeometry(0.02, 8, 6));
    pawGeo.scale(0.9, 0.6, 1.25);
    const legSpecs: readonly (readonly [number, number, number, Material])[] = [
      [-0.048, -0.115, 0.0, cream],
      [0.048, -0.115, 0.5, ginger],
      [-0.05, 0.12, 0.25, dark],
      [0.05, 0.12, 0.75, cream],
    ];
    for (const [lx, lz, ph, mat] of legSpecs) {
      const pivot = new Group();
      pivot.position.set(lx, 0.18, lz);
      pivot.add(makeMesh(legGeo, mat, 0, -0.09, 0));
      pivot.add(makeMesh(pawGeo, cream, 0, -0.175, -0.012));
      this.standGroup.add(pivot);
      this.limbs.push({ pivot, phase: ph });
    }

    // Articulated tail (3 segments)
    const segGeo = this.addGeo(new CylinderGeometry(0.013, 0.017, 0.095, 8));
    let tailParent: Object3D = this.standGroup;
    for (let i = 0; i < 3; i++) {
      const g = new Group();
      if (i === 0) g.position.set(0, 0.24, 0.195);
      else g.position.set(0, 0.088, 0);
      g.add(makeMesh(segGeo, i === 2 ? dark : ginger, 0, 0.045, 0));
      tailParent.add(g);
      tailParent = g;
      this.tailSegments.push(g);
    }

    // Sitting pose (tucked haunches, upright chest)
    const sitBody = this.addGeo(new SphereGeometry(0.1, 16, 12));
    sitBody.scale(0.88, 1.32, 0.96);
    this.sitGroup.add(makeMesh(sitBody, cream, 0, 0.14, 0.02));
    const sitPatch = this.addGeo(new SphereGeometry(0.085, 12, 10));
    sitPatch.scale(0.85, 0.95, 0.85);
    this.sitGroup.add(makeMesh(sitPatch, ginger, 0.022, 0.17, 0.04));
    const sitDark = this.addGeo(new SphereGeometry(0.075, 10, 8));
    this.sitGroup.add(makeMesh(sitDark, dark, -0.03, 0.095, 0.06));
    const sitCollar = makeMesh(collarGeo, collar, 0, 0.258, -0.035);
    sitCollar.rotation.x = 0.2;
    this.sitGroup.add(sitCollar);
    for (const side of [-1, 1] as const) {
      this.sitGroup.add(makeMesh(legGeo, cream, side * 0.032, 0.095, -0.058));
      this.sitGroup.add(makeMesh(pawGeo, cream, side * 0.032, 0.012, -0.075));
    }
    const sitTail = this.addGeo(new BoxGeometry(0.03, 0.026, 0.18));
    const wrappedTail = makeMesh(sitTail, dark, 0.068, 0.022, 0.04);
    wrappedTail.rotation.y = 0.55;
    this.sitGroup.add(wrappedTail);

    this.sitHeadGroup.position.set(0, 0.315, -0.045);
    buildHead(this.sitHeadGroup);
    this.sitGroup.add(this.sitHeadGroup);

    this.root.add(this.standGroup, this.sitGroup);
    this.root.scale.setScalar(1.08);
    this.s.scene.add(this.root);
    this.loadGlb();
  }

  private loadGlb(): void {
    if (this.glbLoading || this.disposed || !this.s.assets?.has?.(CAT_ASSET_ID)) return;
    this.glbLoading = true;
    void this.s.assets.load<GLTF>(CAT_ASSET_ID).then((gltf) => {
      if (this.disposed || !gltf?.scene) return;
      const model = cloneSkinned(gltf.scene);
      // openmodeling cat faces +Z while BeojjiView yaw aligns -Z forward.
      model.rotation.y = Math.PI;
      model.traverse((o) => {
        if (o instanceof Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
        }
      });
      this.glbModel = model;
      this.root.add(model);
      this.standGroup.visible = false;
      this.sitGroup.visible = false;

      if (gltf.animations && gltf.animations.length > 0) {
        const mixer = new AnimationMixer(model);
        const byName = (k: string) =>
          gltf.animations.find((a) => a.name.toLowerCase() === k) ?? gltf.animations[0] ?? null;
        const make = (k: string): AnimationAction | null => {
          const clip = byName(k);
          return clip ? mixer.clipAction(clip) : null;
        };
        this.mixer = mixer;
        this.actions = { idle: make('idle'), walk: make('walk'), run: make('run') };
        if (this.actions.idle) {
          this.actions.idle.play();
          this.activeClip = 'idle';
        }
      }
    }).catch(() => {
      // Keep procedural fallback silently if asset is unavailable in stripped test builds.
    });
  }

  private playClip(next: 'idle' | 'walk' | 'run', timeScale: number): void {
    const target = this.actions[next];
    if (!target) return;
    target.timeScale = timeScale;
    if (this.activeClip === next) return;
    const prev = this.activeClip ? this.actions[this.activeClip] : null;
    target.reset().fadeIn(0.18).play();
    if (prev && prev !== target) prev.fadeOut(0.18);
    this.activeClip = next;
  }

  frame(
    { alpha, frameDt }: FrameCtx,
    entityId: EntityId | null,
    mode: BeojjiMode,
    purring: boolean,
    happyS: number,
  ): void {
    if (this.headless) return;
    if (!this.built) this.build();
    if (entityId === null || !this.s.entities.renderPose(entityId, alpha, this.pose)) {
      this.root.visible = false;
      return;
    }

    const p = this.pose.position;
    const cam = this.s.camera.position;
    const distSq = (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2;
    if (distSq > MAX_VIEW_M * MAX_VIEW_M) {
      this.root.visible = false;
      return;
    }

    const dt = Math.min(0.1, frameDt);
    this.clock += dt;
    this.root.visible = true;

    const e = this.s.entities.get(entityId);
    const speed = e ? Math.hypot(e.velocity.x, e.velocity.z) : 0;

    if (distSq < 400 && (this.lookTimer -= dt) <= 0) {
      this.lookTimer = 0.14;
      const hit = this.s.physics.raycast(
        { x: p.x, y: p.y + 0.45, z: p.z },
        DOWN,
        0.85,
        this.s.entities.playerId,
      );
      if (hit && hit.entity === null && hit.normal.y > 0.6 && Math.abs(hit.point.y - p.y) < 0.32) {
        this.groundLift = hit.point.y - p.y;
      } else {
        this.groundLift = 0;
      }
    }
    this.shownLift += ((distSq < 400 ? this.groundLift : 0) - this.shownLift) * Math.min(1, dt * 14);

    this.root.position.set(p.x, p.y + this.shownLift, p.z);
    this.root.rotation.y = this.pose.yaw;

    if (this.glbModel) {
      this.standGroup.visible = false;
      this.sitGroup.visible = false;
      const wantClip: 'idle' | 'walk' | 'run' =
        speed >= 1.9 || mode === 'evade' ? 'run' : speed >= 0.16 ? 'walk' : 'idle';
      const rate =
        wantClip === 'run'
          ? Math.max(0.85, Math.min(1.6, speed / 2.8))
          : wantClip === 'walk'
            ? Math.max(0.75, Math.min(1.5, speed / 1.1))
            : purring || happyS > 0
              ? 1.15
              : 1.0;
      this.playClip(wantClip, rate);
      this.mixer?.update(dt);
      const purrVib = purring ? Math.sin(this.clock * 20) * 0.008 : 0;
      const happyHop = happyS > 0 ? Math.abs(Math.sin(this.clock * 9)) * 0.035 : 0;
      this.glbModel.position.y = happyHop;
      this.glbModel.scale.set(1 + purrVib, 1, 1 + purrVib);
      return;
    }

    const wantSit = (mode === 'sit_purr' || (mode === 'idle' && speed < 0.15)) && happyS <= 0;
    this.sitBlend += ((wantSit ? 1 : 0) - this.sitBlend) * Math.min(1, dt * 8);
    const sitting = this.sitBlend > 0.5;
    this.sitGroup.visible = sitting;
    this.standGroup.visible = !sitting;

    if (sitting) {
      const purrVib = purring ? Math.sin(this.clock * 22) * 0.012 : 0;
      const breath = 1 + Math.sin(this.clock * 2.8) * 0.02 + purrVib;
      this.sitGroup.scale.set(breath, 1, breath);
      this.sitHeadGroup.rotation.set(
        purring ? 0.08 + Math.sin(this.clock * 3.1) * 0.05 : Math.sin(this.clock * 0.9) * 0.04,
        Math.sin(this.clock * 0.55) * 0.25,
        purring ? Math.sin(this.clock * 2.2) * 0.1 : 0,
      );
    } else {
      const stride = 0.28 + speed * 0.12;
      this.phase = (this.phase + (speed * dt) / Math.max(0.2, stride)) % 1;
      const swing = Math.min(0.85, speed * 0.22);
      for (const limb of this.limbs) {
        limb.pivot.rotation.x = Math.sin((this.phase + limb.phase) * Math.PI * 2) * swing;
      }
      const tailRate = happyS > 0 ? 7.5 : mode === 'evade' ? 10 : 2.1;
      this.tailSegments.forEach((seg, i) => {
        seg.rotation.x = i === 0 ? (happyS > 0 ? 0.15 : 0.45) : -0.18;
        seg.rotation.z = Math.sin(this.clock * tailRate - i * 0.6) * (0.14 + i * 0.08);
      });
      this.headGroup.rotation.set(
        happyS > 0 ? -0.18 : 0,
        Math.sin(this.clock * 0.7) * 0.18,
        happyS > 0 ? Math.sin(this.clock * 4) * 0.16 : 0,
      );
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.mixer && this.glbModel) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.glbModel);
    }
    this.mixer = null;
    this.actions = { idle: null, walk: null, run: null };
    this.activeClip = null;
    if (this.glbModel) {
      this.glbModel.removeFromParent();
      this.glbModel = null;
    }
    this.root.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.built = false;
  }
}
