/**
 * Runtime of the independent GameModule `campus_flora`: eight InstancedMeshes over one shared atlas material.
 * Decoration only: no point lights, no shadow casting and no physics colliders.
 */
import {
  Box3,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Sphere,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry, DataTexture } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import {
  buildBedFlowers,
  buildBoxwoodHedge,
  buildFern,
  buildIvyTrellis,
  buildMossyRock,
  buildPlanterKerb,
  buildStonePot,
  buildWildflowers,
} from './geometry.ts';
import { CULL_DISTANCE_M, FLORA_SITES, MODULE_NAME } from './sites.ts';
import type { FloraKind, FloraSite } from './sites.ts';
import { createFloraAtlas, seededRandom } from './textures.ts';

export type CampusFloraServices = Pick<Services, 'scene' | 'world'> &
  Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedFlora {
  readonly site: FloraSite;
  /** Height of the foot, metres above sea level. */
  readonly y: number;
}

export interface CampusFloraStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly instances: number;
  readonly visibleInstances: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly disposed: boolean;
}

interface LayerSpec {
  readonly name: string;
  readonly kind: FloraKind;
  readonly build: () => BufferGeometry;
  /** Instances differ by up to this share of brightness. */
  readonly variation: number;
}

const LAYERS: readonly LayerSpec[] = [
  { name: 'planter_kerb', kind: 'planter', build: buildPlanterKerb, variation: 0.08 },
  { name: 'boxwood_hedge', kind: 'planter', build: buildBoxwoodHedge, variation: 0.14 },
  { name: 'bed_flowers', kind: 'planter', build: buildBedFlowers, variation: 0.1 },
  { name: 'mossy_rock', kind: 'rock', build: buildMossyRock, variation: 0.22 },
  { name: 'fern', kind: 'fern', build: buildFern, variation: 0.24 },
  { name: 'wildflowers', kind: 'wildflower', build: buildWildflowers, variation: 0.12 },
  { name: 'stone_pot', kind: 'stone_pot', build: buildStonePot, variation: 0.08 },
  { name: 'ivy_trellis', kind: 'ivy_trellis', build: buildIvyTrellis, variation: 0.12 },
];

interface FloraLayer {
  readonly mesh: InstancedMesh;
  readonly placed: readonly PlacedFlora[];
  readonly srcMatrices: Float32Array;
  readonly srcColors: Float32Array;
  /** 1 for every instance that is drawn at the moment. */
  readonly active: Uint8Array;
  readonly box: Box3;
  readonly sphere: Sphere;
}

const UP = new Vector3(0, 1, 0);
const DRY_ROUGHNESS = 0.9;

export class CampusFloraSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedFlora[];

  private readonly s: CampusFloraServices;
  private readonly layers: FloraLayer[] = [];
  private readonly atlas: DataTexture;
  private readonly material: MeshStandardMaterial;
  private wetness = -1;
  private disposed = false;

  constructor(s: CampusFloraServices) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.placements = FLORA_SITES.map((site) => ({ site, y: this.footHeight(site) }));

    this.atlas = createFloraAtlas();
    this.material = new MeshStandardMaterial({
      name: `${MODULE_NAME}.atlas`,
      map: this.atlas,
      vertexColors: true,
      alphaTest: 0.5,
      roughness: DRY_ROUGHNESS,
      metalness: 0,
    });

    for (const spec of LAYERS) this.layers.push(this.buildLayer(spec));
    s.scene.add(this.root);
    this.updateEnvironment();
    this.updateCulling();
  }

  /** Planters, pots and trellises stand on the highest ground below them, their stone reaches down to the rest. */
  private footHeight(site: FloraSite): number {
    if (site.deckY !== undefined) return site.deckY;
    const at = (x: number, z: number): number => {
      const hit = this.s.world.ground(x, z);
      return hit && Number.isFinite(hit.y) ? hit.y : this.s.world.terrainHeight(x, z);
    };
    let y = at(site.x, site.z);
    if (site.kind === 'planter' || site.kind === 'stone_pot' || site.kind === 'ivy_trellis') {
      const sin = Math.sin(site.yaw);
      const cos = Math.cos(site.yaw);
      for (const a of [-1, 1]) {
        for (const b of [-1, 1]) {
          const u = a * site.halfW;
          const v = b * site.halfD;
          y = Math.max(y, at(site.x + u * cos + v * sin, site.z - u * sin + v * cos));
        }
      }
    }
    return Number.isFinite(y) ? y : 0;
  }

  private buildLayer(spec: LayerSpec): FloraLayer {
    const placed = this.placements.filter((p) => p.site.kind === spec.kind);
    const n = placed.length;
    const mesh = new InstancedMesh(spec.build(), this.material, n);
    mesh.name = `${MODULE_NAME}.${spec.name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;

    const srcMatrices = new Float32Array(n * 16);
    const srcColors = new Float32Array(n * 3);
    const rnd = seededRandom(0x5eed + spec.name.length * 977 + n);
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const tilt = new Quaternion();
    const axis = new Vector3();
    const pos = new Vector3();
    const scale = new Vector3();
    const color = new Color();
    for (let i = 0; i < n; i++) {
      const { site, y } = placed[i]!;
      turn.setFromAxisAngle(UP, site.yaw);
      let sink = 0;
      scale.setScalar(site.scale);
      if (spec.kind === 'rock') {
        // Boulders lie deep in the slope, each at an angle and height of its own.
        const a = rnd() * Math.PI * 2;
        turn.premultiply(tilt.setFromAxisAngle(axis.set(Math.cos(a), 0, Math.sin(a)), rnd() * 0.16));
        scale.y *= 0.8 + rnd() * 0.45;
        sink = 0.05 * site.scale;
      }
      matrix.compose(pos.set(site.x, y - sink, site.z), turn, scale).toArray(srcMatrices, i * 16);
      const k = 1 - spec.variation * rnd();
      color.setRGB(k * (1 - 0.05 * rnd()), k, k * (1 - 0.08 * rnd())).toArray(srcColors, i * 3);
    }
    mesh.instanceMatrix = new InstancedBufferAttribute(srcMatrices.slice(), 16);
    mesh.instanceColor = new InstancedBufferAttribute(srcColors.slice(), 3);

    const box = new Box3();
    const sphere = new Sphere();
    mesh.boundingBox = box;
    mesh.boundingSphere = sphere;
    const layer: FloraLayer = { mesh, placed, srcMatrices, srcColors, active: new Uint8Array(n).fill(1), box, sphere };
    this.fitBounds(layer);
    this.root.add(mesh);
    return layer;
  }

  private fitBounds(layer: FloraLayer): void {
    layer.box.makeEmpty();
    for (let i = 0; i < layer.placed.length; i++) {
      if (!layer.active[i]) continue;
      const { site, y } = layer.placed[i]!;
      layer.box.min.min(TMP.set(site.x - 1.8, y - 0.8, site.z - 1.8));
      layer.box.max.max(TMP.set(site.x + 1.8, y + 3.4, site.z + 1.8));
    }
    if (!layer.box.isEmpty()) layer.box.getBoundingSphere(layer.sphere);
  }

  /** Keeps only what stands within CULL_DISTANCE_M on the ground plane. Buffers change only when that set does. */
  updateCulling(camX = this.s.camera?.position.x, camZ = this.s.camera?.position.z): void {
    if (this.disposed || camX === undefined || camZ === undefined || !Number.isFinite(camX) || !Number.isFinite(camZ)) return;
    const reach = CULL_DISTANCE_M * CULL_DISTANCE_M;
    for (const layer of this.layers) {
      let changed = false;
      for (let i = 0; i < layer.placed.length; i++) {
        const { site } = layer.placed[i]!;
        const dx = site.x - camX;
        const dz = site.z - camZ;
        const on = dx * dx + dz * dz <= reach ? 1 : 0;
        if (on !== layer.active[i]) {
          layer.active[i] = on;
          changed = true;
        }
      }
      if (!changed) continue;
      const { mesh, srcMatrices, srcColors } = layer;
      const matrices = mesh.instanceMatrix.array as Float32Array;
      const colors = mesh.instanceColor!.array as Float32Array;
      let count = 0;
      for (let i = 0; i < layer.placed.length; i++) {
        if (!layer.active[i]) continue;
        for (let k = 0; k < 16; k++) matrices[count * 16 + k] = srcMatrices[i * 16 + k]!;
        for (let k = 0; k < 3; k++) colors[count * 3 + k] = srcColors[i * 3 + k]!;
        count++;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      this.fitBounds(layer);
    }
  }

  /** Rain darkens stone and leaves and makes them shine. */
  updateEnvironment(): void {
    if (this.disposed) return;
    const raw = this.s.environment?.wetness ?? 0;
    const wet = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
    if (Math.abs(wet - this.wetness) < 0.004) return;
    this.wetness = wet;
    this.material.roughness = DRY_ROUGHNESS - 0.42 * wet;
    this.material.color.setScalar(1 - 0.24 * wet);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get meshes(): readonly InstancedMesh[] {
    return this.layers.map((l) => l.mesh);
  }

  /** Placements that are drawn at the moment, one entry each even where a planter spans three meshes. */
  visiblePlacements(): PlacedFlora[] {
    const out = new Set<PlacedFlora>();
    for (const l of this.layers) l.placed.forEach((p, i) => { if (l.active[i]) out.add(p); });
    return [...out];
  }

  stats(): CampusFloraStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const shown = this.layers.filter((l) => l.mesh.visible && l.mesh.count > 0);
    return {
      drawCalls: this.layers.length,
      visibleDrawCalls: shown.length,
      instances: this.layers.reduce((n, l) => n + l.placed.length, 0),
      visibleInstances: shown.reduce((n, l) => n + l.mesh.count, 0),
      pointLightCount,
      colliderCount: 0,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const { mesh } of this.layers) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.layers.length = 0;
    this.material.dispose();
    this.atlas.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

const TMP = new Vector3();
