/** Everything that is seen: four instanced layers and the podium. No lights, no shadows of its own, no colliders. */
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { ConfettiBurst } from './confetti.ts';
import { createBannerGeometry, createPennantGeometry, createRodGeometry, createStageGeometry } from './geometry.ts';
import { buildFestivalLayout } from './layout.ts';
import type { FestivalLayout } from './layout.ts';
import { createFestivalMaterials } from './materials.ts';
import type { FestivalMaterials } from './materials.ts';
import { CHEER_STAGE, CULL_DISTANCE_M, MODULE_NAME, footprint, groundY } from './sites.ts';
import { createFestivalSheet } from './textures.ts';
import type { FestivalSheet } from './textures.ts';

export type FestivalServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface FestivalStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleSpans: number;
  readonly stageVisible: boolean;
  readonly confetti: number;
  readonly pointLights: number;
  readonly disposed: boolean;
}

interface Layer {
  readonly mesh: InstancedMesh;
  /** Garland of every instance. */
  readonly spans: readonly number[];
  readonly matrices: Float32Array;
  readonly extra: { readonly attribute: InstancedBufferAttribute; readonly values: Float32Array };
}

const clamp01 = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export class FestivalSystem {
  readonly root = new Group();
  readonly layout: FestivalLayout;
  readonly stage: Mesh;
  readonly confetti: ConfettiBurst;
  private readonly s: FestivalServices;
  private readonly sheet: FestivalSheet;
  private readonly materials: FestivalMaterials;
  private readonly layers: readonly Layer[];
  private readonly shown: boolean[];
  private seconds = 0;
  private sinceFontS = 0;
  private settled = false;
  private gone = false;

  constructor(s: FestivalServices) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.layout = buildFestivalLayout(s.world);
    this.sheet = createFestivalSheet();
    this.materials = createFestivalMaterials(this.sheet.texture);
    this.settled = this.sheet.settle();

    const { frame, pennants, banners, spans, stageY } = this.layout;
    const color = new Color();
    const colorsOf = (list: readonly { readonly color: number }[]): Float32Array => {
      const out = new Float32Array(list.length * 3);
      list.forEach((q, i) => { color.setHex(q.color).toArray(out, i * 3); });
      return out;
    };
    this.layers = [
      this.layer('frame', createRodGeometry(), this.materials.frame, frame, 'aColor', 3, colorsOf(frame)),
      this.layer('pennants', createPennantGeometry(), this.materials.pennants, pennants, 'aColor', 3, colorsOf(pennants)),
      this.layer('banners', createBannerGeometry(), this.materials.banners, banners, 'aText', 1, Float32Array.from(banners, (b) => b.text)),
    ];
    this.shown = spans.map(() => true);

    this.stage = new Mesh(createStageGeometry(), this.materials.stage);
    this.stage.name = `${MODULE_NAME}.stage`;
    this.stage.position.set(CHEER_STAGE.x, stageY, CHEER_STAGE.z);
    this.stage.rotation.y = CHEER_STAGE.yaw;
    this.stage.castShadow = false;
    this.stage.receiveShadow = true;
    this.root.add(this.stage);

    const floorY = Math.min(...footprint(CHEER_STAGE.halfW, CHEER_STAGE.halfD).map(([x, z]) => groundY(s.world, x, z)));
    this.confetti = new ConfettiBurst(this.materials.confetti, stageY, floorY);
    this.root.add(this.confetti.mesh);

    s.scene.add(this.root);
    this.update(0);
  }

  private layer(
    name: string,
    geometry: BufferGeometry,
    material: Material,
    list: readonly { readonly span: number; readonly matrix: Matrix4 }[],
    attribute: string,
    size: number,
    values: Float32Array,
  ): Layer {
    const mesh = new InstancedMesh(geometry, material, list.length);
    mesh.name = `${MODULE_NAME}.${name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    list.forEach((q, i) => { mesh.setMatrixAt(i, q.matrix); });
    const extra = new InstancedBufferAttribute(values.slice(), size);
    geometry.setAttribute(attribute, extra);
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    this.root.add(mesh);
    return { mesh, spans: list.map((q) => q.span), matrices: (mesh.instanceMatrix.array as Float32Array).slice(), extra: { attribute: extra, values } };
  }

  /** A garland is drawn as a whole while all of it lies within CULL_DISTANCE_M. Buffers change only when that set does. */
  private cull(): void {
    const at = this.s.camera?.position;
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
    let changed = false;
    this.layout.spans.forEach((q, i) => {
      const on = Math.hypot(q.x - at.x, q.z - at.z) + q.radius <= CULL_DISTANCE_M;
      if (on !== this.shown[i]) {
        this.shown[i] = on;
        changed = true;
      }
    });
    if (changed) for (const l of this.layers) this.fill(l);
    const near = Math.hypot(CHEER_STAGE.x - at.x, CHEER_STAGE.z - at.z) + CHEER_STAGE.halfW <= CULL_DISTANCE_M;
    this.stage.visible = near;
    if (!near && this.confetti.active) this.confetti.stop();
  }

  private fill({ mesh, spans, matrices, extra }: Layer): void {
    const to = mesh.instanceMatrix.array as Float32Array;
    const values = extra.attribute.array as Float32Array;
    const size = extra.attribute.itemSize;
    let n = 0;
    for (let i = 0; i < spans.length; i++) {
      if (!this.shown[spans[i]!]) continue;
      to.set(matrices.subarray(i * 16, i * 16 + 16), n * 16);
      values.set(extra.values.subarray(i * size, i * size + size), n * size);
      n++;
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    extra.attribute.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }

  update(dt: number): void {
    if (this.gone) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.seconds = (this.seconds + step) % 3600;
    if (!this.settled && (this.sinceFontS += step) >= 1) {
      this.sinceFontS = 0;
      this.settled = this.sheet.settle();
    }
    this.materials.update(this.seconds, clamp01(this.s.environment?.night), clamp01(this.s.environment?.rain));
    this.cull();
    this.confetti.update(step);
  }

  burst(): void {
    if (!this.gone) this.confetti.start();
  }

  reset(): void {
    if (this.gone) return;
    this.confetti.stop();
    this.seconds = 0;
    this.update(0);
  }

  get meshes(): readonly Mesh[] {
    return [...this.layers.map((l) => l.mesh), this.stage, this.confetti.mesh];
  }

  stats(): FestivalStats {
    const drawn = this.gone ? [] : this.meshes.filter((m) => m.visible && (!(m instanceof InstancedMesh) || m.count > 0));
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLights++; });
    return {
      drawCalls: this.gone ? 0 : this.meshes.length,
      visibleDrawCalls: drawn.length,
      visibleSpans: this.gone ? 0 : this.shown.filter(Boolean).length,
      stageVisible: !this.gone && this.stage.visible,
      confetti: this.confetti.mesh.count,
      pointLights,
      disposed: this.gone,
    };
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.confetti.dispose();
    for (const { mesh } of this.layers) {
      mesh.geometry.dispose();
      mesh.dispose();
      mesh.removeFromParent();
    }
    this.stage.geometry.dispose();
    this.stage.removeFromParent();
    this.materials.dispose();
    this.sheet.dispose();
    this.root.removeFromParent();
  }
}
