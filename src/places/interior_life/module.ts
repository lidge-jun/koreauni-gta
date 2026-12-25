/**
 * Independent GameModule `interior_life`: ultra-lightweight proximity-activated
 * interior liveliness layer for Korea University & Anam walkable indoor spaces.
 *
 * Guarantees:
 *   - Strictly <= 8 total GPU draw calls (7 batched meshes total)
 *   - PointLight === 0 (100% emissive TSL materials, no dynamic point lights)
 *   - castShadow === false on every mesh
 *   - Complete hiding outside 28m (0 visible draw calls)
 *   - Zero physics colliders / zero doorway or walking-corridor obstruction (>= 1.8m)
 *   - Live environment.clockMinutes-synced Anam Hospital Atrium digital queue display
 *   - Pure emissive karaoke mirrorball & neon cove color pulse
 *   - Idempotent dispose() releasing every geometry, material, texture, and mesh
 */
import {
  Box3,
  BoxGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Sphere,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import {
  ACTIVATION_RADIUS,
  MAX_DRAW_CALLS,
  MIN_PASSAGE_CLEARANCE,
  buildInteriorCatalog,
  zoneDistanceXZ,
} from './catalog.ts';
import type { InteriorPropSpec, InteriorZoneSpec, PropKind } from './catalog.ts';
import { createInteriorLifeMaterials } from './materials.ts';
import type { InteriorLifeMaterials } from './materials.ts';
import {
  HospitalQueueBoardTexture,
  STATIC_BOARD_SPECS,
  computeHospitalQueueState,
  createStaticInteriorAtlas,
  staticBoardUvRect,
} from './textures.ts';
import type { HospitalQueueState } from './textures.ts';

export const MODULE_NAME = 'interior_life';

export {
  ACTIVATION_RADIUS,
  MAX_DRAW_CALLS,
  MIN_PASSAGE_CLEARANCE,
  STATIC_BOARD_SPECS,
  buildInteriorCatalog,
  computeHospitalQueueState,
  zoneDistanceXZ,
};
export type { HospitalQueueState, InteriorPropSpec, InteriorZoneSpec };

interface InstancedLayerEntry {
  readonly zoneIndex: number;
  readonly matrix: Float32Array;
  readonly colorHex: number;
  readonly uvRect?: readonly [number, number, number, number];
  readonly vec4Data?: readonly [number, number, number, number];
  readonly floatData?: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
}

interface ManagedInstancedLayer {
  readonly name: string;
  readonly mesh: InstancedMesh;
  readonly entries: readonly InstancedLayerEntry[];
  readonly boundingBox: Box3;
  readonly boundingSphere: Sphere;
  readonly uvAttr?: InstancedBufferAttribute;
  readonly vec4Attr?: InstancedBufferAttribute;
  readonly floatAttr?: InstancedBufferAttribute;
  readonly hasInstanceColor: boolean;
}

export interface InteriorLifeStats {
  readonly zoneCount: number;
  readonly activeZoneCount: number;
  readonly propCount: number;
  readonly totalDrawCalls: number;
  readonly visibleDrawCalls: number;
  readonly pointLightCount: number;
  readonly shadowCasterCount: number;
  readonly hospitalQueueRedraws: number;
  readonly pulseTime: number;
  readonly disposed: boolean;
}

function composePropMatrix(prop: InteriorPropSpec): Float32Array {
  const mat = new Matrix4();
  const pos = new Vector3(prop.worldX, prop.worldY, prop.worldZ);
  const quat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), prop.yaw);
  const scale = new Vector3(prop.width, prop.height, prop.depth);
  mat.compose(pos, quat, scale);
  return new Float32Array(mat.elements);
}

export class InteriorLifeSystem {
  readonly root = new Group();
  readonly zones: readonly InteriorZoneSpec[];
  readonly props: readonly InteriorPropSpec[];

  private readonly s: Services;
  private readonly staticAtlas: Texture;
  private readonly hospitalQueueTex: HospitalQueueBoardTexture;
  private readonly materials: InteriorLifeMaterials;
  private readonly geometries: BufferGeometry[] = [];
  private readonly instancedLayers: ManagedInstancedLayer[] = [];

  private hospitalQueueMesh: Mesh | null = null;
  private hospitalZoneIndex = -1;

  private mirrorballMesh: Mesh | null = null;
  private karaokeZoneIndex = -1;
  private mirrorballBaseYaw = 0;

  private activeMask = -1; // force initial sync
  private pulseTime = 0;
  private disposed = false;

  private readonly tmpColor = new Color();

  constructor(s: Services) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    s.scene.add(this.root);

    this.zones = buildInteriorCatalog();
    const allProps: InteriorPropSpec[] = [];
    for (const z of this.zones) {
      for (const p of z.props) allProps.push(p);
    }
    this.props = allProps;

    this.staticAtlas = createStaticInteriorAtlas();
    this.hospitalQueueTex = new HospitalQueueBoardTexture(s.environment.clockMinutes);
    this.materials = createInteriorLifeMaterials(this.staticAtlas, this.hospitalQueueTex.texture);

    this.buildMeshes();
    this.materials.updateEnvironment(s.environment.night);
    // Perform initial 28m culling pass against the starting camera position
    this.updateStream(s.camera.position.x, s.camera.position.z, true);
  }

  private buildMeshes(): void {
    const unitPlane = new PlaneGeometry(1, 1);
    const unitBox = new BoxGeometry(1, 1, 1);
    const mirrorballGeo = new IcosahedronGeometry(0.21, 1);
    this.geometries.push(unitPlane, unitBox, mirrorballGeo);

    const byKind = (kind: PropKind): Array<{ zoneIndex: number; prop: InteriorPropSpec }> => {
      const out: Array<{ zoneIndex: number; prop: InteriorPropSpec }> = [];
      for (let zi = 0; zi < this.zones.length; zi++) {
        const z = this.zones[zi]!;
        for (const p of z.props) {
          if (p.kind === kind) out.push({ zoneIndex: zi, prop: p });
        }
      }
      return out;
    };

    // Draw Call #1: Static Korean signage atlas boards (PlaneGeometry + aUvRect + aEmissive)
    const boardItems = byKind('board');
    if (boardItems.length > 0) {
      const geo = unitPlane.clone();
      this.geometries.push(geo);
      const count = boardItems.length;
      const uvAttr = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
      const emAttr = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
      geo.setAttribute('aUvRect', uvAttr);
      geo.setAttribute('aEmissive', emAttr);

      const entries: InstancedLayerEntry[] = boardItems.map(({ zoneIndex, prop }) => {
        const uvRect = staticBoardUvRect(prop.boardId!);
        this.tmpColor.setHex(prop.emissiveHex);
        return {
          zoneIndex,
          matrix: composePropMatrix({ ...prop, depth: 1 }),
          colorHex: prop.colorHex,
          uvRect,
          vec4Data: [this.tmpColor.r, this.tmpColor.g, this.tmpColor.b, prop.emissivePower],
          worldX: prop.worldX,
          worldY: prop.worldY,
          worldZ: prop.worldZ,
        };
      });
      this.addInstancedLayer(
        'static_boards',
        geo,
        this.materials.staticBoard,
        entries,
        false,
        uvAttr,
        emAttr,
      );
    }

    // Draw Call #2: 3D backing frames, lamp shades, showcase bases (BoxGeometry + instanceColor)
    const frameItems = byKind('frame');
    if (frameItems.length > 0) {
      const entries: InstancedLayerEntry[] = frameItems.map(({ zoneIndex, prop }) => ({
        zoneIndex,
        matrix: composePropMatrix(prop),
        colorHex: prop.colorHex,
        worldX: prop.worldX,
        worldY: prop.worldY,
        worldZ: prop.worldZ,
      }));
      this.addInstancedLayer('board_frames', unitBox, this.materials.frame, entries, true);
    }

    // Draw Call #3: Warm & cool emissive glow strips (BoxGeometry + aGlow, 0 PointLights)
    const glowItems = byKind('glow');
    if (glowItems.length > 0) {
      const geo = unitBox.clone();
      this.geometries.push(geo);
      const glowAttr = new InstancedBufferAttribute(new Float32Array(glowItems.length * 4), 4);
      geo.setAttribute('aGlow', glowAttr);
      const entries: InstancedLayerEntry[] = glowItems.map(({ zoneIndex, prop }) => {
        this.tmpColor.setHex(prop.emissiveHex);
        return {
          zoneIndex,
          matrix: composePropMatrix(prop),
          colorHex: prop.colorHex,
          vec4Data: [this.tmpColor.r, this.tmpColor.g, this.tmpColor.b, prop.emissivePower],
          worldX: prop.worldX,
          worldY: prop.worldY,
          worldZ: prop.worldZ,
        };
      });
      this.addInstancedLayer(
        'warm_glow',
        geo,
        this.materials.glow,
        entries,
        false,
        undefined,
        glowAttr,
      );
    }

    // Draw Call #4: Subtle glass showcase enclosures (pastry display & CU beverage cooler)
    const glassItems = byKind('glass');
    if (glassItems.length > 0) {
      const entries: InstancedLayerEntry[] = glassItems.map(({ zoneIndex, prop }) => ({
        zoneIndex,
        matrix: composePropMatrix(prop),
        colorHex: prop.colorHex,
        worldX: prop.worldX,
        worldY: prop.worldY,
        worldZ: prop.worldZ,
      }));
      this.addInstancedLayer('showcase_glass', unitBox, this.materials.glass, entries, false);
    }

    // Draw Call #5: Live clock-synced Anam Hospital Atrium digital waiting queue screen
    const hospitalItems = byKind('hospital_queue');
    if (hospitalItems.length > 0) {
      const { zoneIndex, prop } = hospitalItems[0]!;
      this.hospitalZoneIndex = zoneIndex;
      const geo = new PlaneGeometry(prop.width, prop.height);
      this.geometries.push(geo);
      const mesh = new Mesh(geo, this.materials.hospitalQueue);
      mesh.name = `${MODULE_NAME}.hospital_queue_board`;
      mesh.position.set(prop.worldX, prop.worldY, prop.worldZ);
      mesh.rotation.y = prop.yaw;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.visible = false;
      this.hospitalQueueMesh = mesh;
      this.root.add(mesh);
    }

    // Draw Call #6: Dr. V Coin Karaoke rotating faceted mirrorball (0 PointLights)
    const mirrorballItems = byKind('mirrorball');
    if (mirrorballItems.length > 0) {
      const { zoneIndex, prop } = mirrorballItems[0]!;
      this.karaokeZoneIndex = zoneIndex;
      this.mirrorballBaseYaw = prop.yaw;
      const mesh = new Mesh(mirrorballGeo, this.materials.karaokeMirrorball);
      mesh.name = `${MODULE_NAME}.karaoke_mirrorball`;
      mesh.position.set(prop.worldX, prop.worldY, prop.worldZ);
      mesh.rotation.y = prop.yaw;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.visible = false;
      this.mirrorballMesh = mesh;
      this.root.add(mesh);
    }

    // Draw Call #7: Dr. V Coin Karaoke ambient pulsing neon cove strips (0 PointLights)
    const neonItems = byKind('karaoke_neon');
    if (neonItems.length > 0) {
      const geo = unitBox.clone();
      this.geometries.push(geo);
      const phaseAttr = new InstancedBufferAttribute(new Float32Array(neonItems.length), 1);
      geo.setAttribute('aNeonPhase', phaseAttr);
      const entries: InstancedLayerEntry[] = neonItems.map(({ zoneIndex, prop }, idx) => ({
        zoneIndex,
        matrix: composePropMatrix(prop),
        colorHex: prop.colorHex,
        floatData: idx * 2.0943951, // 120-degree phase stagger across cove strips
        worldX: prop.worldX,
        worldY: prop.worldY,
        worldZ: prop.worldZ,
      }));
      this.addInstancedLayer(
        'karaoke_neon_pulse',
        geo,
        this.materials.karaokeNeon,
        entries,
        false,
        undefined,
        undefined,
        phaseAttr,
      );
    }
  }

  private addInstancedLayer(
    name: string,
    geo: BufferGeometry,
    mat: Material,
    entries: readonly InstancedLayerEntry[],
    hasInstanceColor: boolean,
    uvAttr?: InstancedBufferAttribute,
    vec4Attr?: InstancedBufferAttribute,
    floatAttr?: InstancedBufferAttribute,
  ): void {
    const mesh = new InstancedMesh(geo, mat, entries.length);
    mesh.name = `${MODULE_NAME}.${name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;

    if (hasInstanceColor) {
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(entries.length * 3), 3);
    }

    const boundingBox = new Box3();
    const boundingSphere = new Sphere();
    mesh.boundingBox = boundingBox;
    mesh.boundingSphere = boundingSphere;

    this.root.add(mesh);
    this.instancedLayers.push({
      name,
      mesh,
      entries,
      boundingBox,
      boundingSphere,
      uvAttr,
      vec4Attr,
      floatAttr,
      hasInstanceColor,
    });
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get queueState(): HospitalQueueState {
    return this.hospitalQueueTex.currentState;
  }

  get hospitalQueueRedraws(): number {
    return this.hospitalQueueTex.redrawCount;
  }

  get currentPulseTime(): number {
    return this.pulseTime;
  }

  get mirrorballRotationY(): number {
    return this.mirrorballMesh ? this.mirrorballMesh.rotation.y : 0;
  }

  get nightFactor(): number {
    return this.materials.nightUniform.value;
  }

  /** IDs of all interior zones currently activated (within 28m). */
  activeZoneIds(): string[] {
    if (this.activeMask <= 0) return [];
    const out: string[] = [];
    for (let i = 0; i < this.zones.length; i++) {
      if ((this.activeMask & (1 << i)) !== 0) {
        out.push(this.zones[i]!.id);
      }
    }
    return out;
  }

  /**
   * Proximity streaming pass: activates only interior zones within ACTIVATION_RADIUS (28m).
   * Outside 28m of all zones, every mesh is hidden (visibleDrawCalls() === 0).
   */
  updateStream(x: number, z: number, force = false): void {
    if (this.disposed) return;

    let nextMask = 0;
    for (let i = 0; i < this.zones.length; i++) {
      if (zoneDistanceXZ(this.zones[i]!, x, z) <= ACTIVATION_RADIUS) {
        nextMask |= 1 << i;
      }
    }

    if (!force && nextMask === this.activeMask) return;
    this.activeMask = nextMask;

    // Update InstancedMesh layers
    for (let li = 0; li < this.instancedLayers.length; li++) {
      const layer = this.instancedLayers[li]!;
      const dstMat = layer.mesh.instanceMatrix.array as Float32Array;
      const dstCol = layer.hasInstanceColor && layer.mesh.instanceColor
        ? (layer.mesh.instanceColor.array as Float32Array)
        : null;
      const dstUv = layer.uvAttr ? (layer.uvAttr.array as Float32Array) : null;
      const dstVec4 = layer.vec4Attr ? (layer.vec4Attr.array as Float32Array) : null;
      const dstFloat = layer.floatAttr ? (layer.floatAttr.array as Float32Array) : null;

      let count = 0;
      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;

      for (let ei = 0; ei < layer.entries.length; ei++) {
        const entry = layer.entries[ei]!;
        if ((nextMask & (1 << entry.zoneIndex)) === 0) continue;

        dstMat.set(entry.matrix, count * 16);
        if (dstCol) {
          this.tmpColor.setHex(entry.colorHex);
          this.tmpColor.toArray(dstCol, count * 3);
        }
        if (dstUv && entry.uvRect) {
          const o = count * 4;
          dstUv[o] = entry.uvRect[0];
          dstUv[o + 1] = entry.uvRect[1];
          dstUv[o + 2] = entry.uvRect[2];
          dstUv[o + 3] = entry.uvRect[3];
        }
        if (dstVec4 && entry.vec4Data) {
          const o = count * 4;
          dstVec4[o] = entry.vec4Data[0];
          dstVec4[o + 1] = entry.vec4Data[1];
          dstVec4[o + 2] = entry.vec4Data[2];
          dstVec4[o + 3] = entry.vec4Data[3];
        }
        if (dstFloat && entry.floatData !== undefined) {
          dstFloat[count] = entry.floatData;
        }

        if (entry.worldX < minX) minX = entry.worldX;
        if (entry.worldY < minY) minY = entry.worldY;
        if (entry.worldZ < minZ) minZ = entry.worldZ;
        if (entry.worldX > maxX) maxX = entry.worldX;
        if (entry.worldY > maxY) maxY = entry.worldY;
        if (entry.worldZ > maxZ) maxZ = entry.worldZ;
        count++;
      }

      layer.mesh.count = count;
      layer.mesh.visible = count > 0;
      if (count > 0) {
        layer.boundingBox.min.set(minX - 4, minY - 4, minZ - 4);
        layer.boundingBox.max.set(maxX + 4, maxY + 4, maxZ + 4);
        layer.boundingBox.getBoundingSphere(layer.boundingSphere);
        layer.mesh.instanceMatrix.needsUpdate = true;
        if (dstCol && layer.mesh.instanceColor) layer.mesh.instanceColor.needsUpdate = true;
        if (layer.uvAttr) layer.uvAttr.needsUpdate = true;
        if (layer.vec4Attr) layer.vec4Attr.needsUpdate = true;
        if (layer.floatAttr) layer.floatAttr.needsUpdate = true;
      }
    }

    // Update Hospital Atrium live queue display visibility & immediate clock sync on entry
    if (this.hospitalQueueMesh && this.hospitalZoneIndex >= 0) {
      const active = (nextMask & (1 << this.hospitalZoneIndex)) !== 0;
      this.hospitalQueueMesh.visible = active;
      if (active) {
        this.hospitalQueueTex.update(this.s.environment.clockMinutes);
      }
    }

    // Update Dr. V Coin Karaoke mirrorball visibility
    if (this.mirrorballMesh && this.karaokeZoneIndex >= 0) {
      this.mirrorballMesh.visible = (nextMask & (1 << this.karaokeZoneIndex)) !== 0;
    }
  }

  /**
   * Per-frame animation pass:
   *   - Syncs night emissive warmth from EnvironmentPort
   *   - Updates Anam Hospital Atrium digital queue board from `environment.clockMinutes` when active
   *   - Animates Dr. V Coin Karaoke mirrorball spin & neon pulse when active
   */
  updateAnimate(frameDt: number): void {
    if (this.disposed) return;
    this.materials.updateEnvironment(this.s.environment.night);

    if (this.activeMask <= 0) return;

    if (
      this.hospitalZoneIndex >= 0 &&
      (this.activeMask & (1 << this.hospitalZoneIndex)) !== 0
    ) {
      this.hospitalQueueTex.update(this.s.environment.clockMinutes);
    }

    if (
      this.karaokeZoneIndex >= 0 &&
      (this.activeMask & (1 << this.karaokeZoneIndex)) !== 0
    ) {
      const dt = Number.isFinite(frameDt) && frameDt > 0 ? Math.min(frameDt, 0.25) : 0;
      if (dt > 0) {
        this.pulseTime += dt;
        this.materials.updatePulseTime(this.pulseTime);
        if (this.mirrorballMesh) {
          this.mirrorballMesh.rotation.y = this.mirrorballBaseYaw + this.pulseTime * 0.55;
          this.mirrorballMesh.updateMatrix();
        }
      }
    }
  }

  /** Total Mesh/InstancedMesh draw calls registered under this module's root (strictly <= 8). */
  totalDrawCalls(): number {
    let n = 0;
    this.root.traverse((o: Object3D) => {
      if (o instanceof Mesh) n++;
    });
    return n;
  }

  /** Currently visible draw calls this frame (strictly 0 when > 28m from all interiors). */
  visibleDrawCalls(): number {
    let n = 0;
    this.root.traverse((o: Object3D) => {
      if (o instanceof Mesh && o.visible) {
        if (o instanceof InstancedMesh && o.count === 0) return;
        n++;
      }
    });
    return n;
  }

  /** Counts PointLights under root (must strictly be 0). */
  pointLightCount(): number {
    let n = 0;
    this.root.traverse((o: Object3D) => {
      if ((o as { isPointLight?: boolean }).isPointLight) n++;
    });
    return n;
  }

  /** Counts shadow-casting meshes under root (must strictly be 0). */
  shadowCasterCount(): number {
    let n = 0;
    this.root.traverse((o: Object3D) => {
      if (o instanceof Mesh && o.castShadow) n++;
    });
    return n;
  }

  stats(): InteriorLifeStats {
    return {
      zoneCount: this.zones.length,
      activeZoneCount: this.activeZoneIds().length,
      propCount: this.props.length,
      totalDrawCalls: this.totalDrawCalls(),
      visibleDrawCalls: this.visibleDrawCalls(),
      pointLightCount: this.pointLightCount(),
      shadowCasterCount: this.shadowCasterCount(),
      hospitalQueueRedraws: this.hospitalQueueRedraws,
      pulseTime: this.pulseTime,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const layer of this.instancedLayers) {
      this.root.remove(layer.mesh);
      layer.mesh.dispose();
    }
    this.instancedLayers.length = 0;

    if (this.hospitalQueueMesh) {
      this.root.remove(this.hospitalQueueMesh);
      this.hospitalQueueMesh = null;
    }
    if (this.mirrorballMesh) {
      this.root.remove(this.mirrorballMesh);
      this.mirrorballMesh = null;
    }

    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;

    this.materials.dispose();
    this.staticAtlas.dispose();
    this.hospitalQueueTex.dispose();
    this.s.scene.remove(this.root);
    this.activeMask = 0;
  }
}

export interface InteriorLifeModule extends GameModule {
  readonly system: InteriorLifeSystem | null;
}

export function createInteriorLife(s: Services): InteriorLifeModule {
  let system: InteriorLifeSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new InteriorLifeSystem(s);
    },
    frame: {
      stream() {
        if (!system || system.isDisposed) return;
        system.updateStream(s.camera.position.x, s.camera.position.z);
      },
      animate({ frameDt }) {
        if (!system || system.isDisposed) return;
        system.updateAnimate(frameDt);
      },
    },
    dispose() {
      if (!system) return;
      system.dispose();
      system = null;
    },
  };
}

/**
 * Independent interior liveliness GameModule.
 * Register immediately after `hospitalDistrict` in `src/app/modules.ts`
 * (via `patches/w6_interior_life_wiring.patch`).
 */
export const createModule: ModuleFactory = (s) => createInteriorLife(s);
