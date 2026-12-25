import {
  Box3,
  BoxGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  PlaneGeometry,
  Sphere,
} from 'three/webgpu';
import type { BufferGeometry, Material, Object3D } from 'three/webgpu';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { classifyCampusBuildings } from './classify.ts';
import type { ClassifiedBuilding, InstanceRecord } from './classify.ts';
import { buildGothicDetails } from './gothic.ts';
import { buildNightLighting, computeArchNightFactor } from './lighting.ts';
import { createArchMaterials } from './materials.ts';
import type { ArchMaterials } from './materials.ts';
import { buildModernDetails } from './modern.ts';
import { buildCampusPlaques } from './plaques.ts';
import type { PlaquePlacement } from './plaques.ts';

export const MODULE_NAME = 'campus_arch_detail';
/** Hard architectural draw call ceiling for this entire module. */
export const MAX_DRAW_CALLS = 22;

const STREAM_MOVE_THRESHOLD = 16;
const STREAM_MOVE_THRESHOLD_SQ = STREAM_MOVE_THRESHOLD * STREAM_MOVE_THRESHOLD;
const MACRO_VISIBILITY_RADIUS = 520;
const MEDIUM_VISIBILITY_RADIUS = 280;
const FINE_VISIBILITY_RADIUS = 190;

interface BuildingSlice {
  readonly centerX: number;
  readonly centerZ: number;
  readonly start: number;
  readonly count: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

interface ManagedLayer {
  readonly name: string;
  readonly mesh: InstancedMesh;
  readonly records: readonly InstanceRecord[];
  readonly slices: readonly BuildingSlice[];
  /** Contiguous pre-packed 4x4 matrices (16 floats per instance), ordered by slices. */
  readonly srcMatrices: Float32Array;
  /** Contiguous pre-linearized RGB colors (3 floats per instance), or null when uniform-colored. */
  readonly srcColors: Float32Array | null;
  /** Reused per-layer bounding volumes (zero Box3/Sphere reallocation during updateStream). */
  readonly boundingBox: Box3;
  readonly boundingSphere: Sphere;
  /** Bitsets tracking active building slices so unchanged layers skip CPU copies and GPU uploads. */
  readonly activeMask: Uint32Array;
  readonly nextMask: Uint32Array;
  readonly maxDistance: number;
  readonly nightOnly: boolean;
  readonly isPlaqueFrames: boolean;
}

export interface ArchDetailStats {
  readonly matchedBuildings: number;
  readonly gothicBuildings: number;
  readonly brickBuildings: number;
  readonly modernBuildings: number;
  readonly plaqueCount: number;
  readonly totalDrawCalls: number;
  readonly visibleDrawCalls: number;
  readonly totalInstances: number;
  readonly visibleInstances: number;
  readonly nightFactor: number;
  readonly pointLightCount: number;
}

/**
 * Independent Korea University campus architectural detail layer.
 * Enhances ~90-100 campus buildings from KNOWN_CAMPUS without touching src/city/ (preserving 18/18 baked lightmap signatures).
 */
export class CampusArchDetail {
  readonly root = new Group();
  private readonly s: Services;
  private materials: ArchMaterials | null = null;
  private readonly geometries: BufferGeometry[] = [];
  private readonly layers: ManagedLayer[] = [];
  private plaqueFaceMesh: Mesh | null = null;
  private plaqueFaceMat: Material | null = null;
  private plaqueAtlasTex: { dispose(): void } | null = null;

  private buildings: ClassifiedBuilding[] = [];
  private allRecords: InstanceRecord[] = [];
  private plaquePlacements: PlaquePlacement[] = [];

  private currentNight = 0;
  private lastStreamX = Infinity;
  private lastStreamZ = Infinity;
  private lastStreamNightOn = false;
  private initialized = false;
  private disposed = false;

  private readonly tmpColor = new Color();

  constructor(s: Services) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get matchedBuildings(): readonly ClassifiedBuilding[] {
    return this.buildings;
  }

  get instanceRecords(): readonly InstanceRecord[] {
    return this.allRecords;
  }

  get plaques(): readonly PlaquePlacement[] {
    return this.plaquePlacements;
  }

  get nightFactor(): number {
    return this.currentNight;
  }

  init(): void {
    if (this.initialized || this.disposed) return;
    this.initialized = true;

    this.s.scene.add(this.root);
    const mats = (this.materials = createArchMaterials());

    this.buildings = classifyCampusBuildings(this.s.world);
    const gothic = buildGothicDetails(this.buildings, this.s.world);
    const modern = buildModernDetails(this.buildings, this.s.world);
    const plaques = buildCampusPlaques(this.buildings);
    const lighting = buildNightLighting(this.buildings);

    this.plaquePlacements = plaques.placements;

    const unitBox = new BoxGeometry(1, 1, 1);
    const unitPlane = new PlaneGeometry(1, 1);
    this.geometries.push(unitBox, unitPlane);

    const addInstancedLayer = (
      name: string,
      geo: BufferGeometry,
      mat: Material,
      records: readonly InstanceRecord[],
      maxDistance: number,
      castShadow: boolean,
      receiveShadow: boolean,
      nightOnly = false,
    ): void => {
      if (records.length === 0) return;

      // Group instances by building center so updateStream checks ~90 buildings instead of ~12,000 instances
      // and copies contiguous matrix/color slices without setColorAt() or Box3 reallocations.
      const grouped = new Map<string, InstanceRecord[]>();
      const firstHex = records[0]!.color ?? 0xffffff;
      let hasColorVariation = false;
      for (let i = 0; i < records.length; i++) {
        const r = records[i]!;
        if (!hasColorVariation && (r.color ?? 0xffffff) !== firstHex) hasColorVariation = true;
        const key = `${r.buildingId}:${r.centerX}:${r.centerZ}`;
        let list = grouped.get(key);
        if (!list) {
          list = [];
          grouped.set(key, list);
        }
        list.push(r);
      }

      const total = records.length;
      const srcMatrices = new Float32Array(total * 16);
      const srcColors = hasColorVariation ? new Float32Array(total * 3) : null;
      const slices: BuildingSlice[] = [];

      let cursor = 0;
      let allMinX = Infinity, allMinY = Infinity, allMinZ = Infinity;
      let allMaxX = -Infinity, allMaxY = -Infinity, allMaxZ = -Infinity;

      for (const list of grouped.values()) {
        const start = cursor;
        const first = list[0]!;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

        for (let j = 0; j < list.length; j++) {
          const r = list[j]!;
          srcMatrices.set(r.matrix.elements, cursor * 16);
          if (srcColors) {
            this.tmpColor.setHex(r.color ?? 0xffffff);
            this.tmpColor.toArray(srcColors, cursor * 3);
          }
          if (r.worldX < minX) minX = r.worldX;
          if (r.worldY < minY) minY = r.worldY;
          if (r.worldZ < minZ) minZ = r.worldZ;
          if (r.worldX > maxX) maxX = r.worldX;
          if (r.worldY > maxY) maxY = r.worldY;
          if (r.worldZ > maxZ) maxZ = r.worldZ;
          cursor++;
        }

        if (minX < allMinX) allMinX = minX;
        if (minY < allMinY) allMinY = minY;
        if (minZ < allMinZ) allMinZ = minZ;
        if (maxX > allMaxX) allMaxX = maxX;
        if (maxY > allMaxY) allMaxY = maxY;
        if (maxZ > allMaxZ) allMaxZ = maxZ;

        slices.push({
          centerX: first.centerX,
          centerZ: first.centerZ,
          start,
          count: list.length,
          minX,
          minY,
          minZ,
          maxX,
          maxY,
          maxZ,
        });
      }

      const mesh = new InstancedMesh(geo, mat, total);
      mesh.name = `${MODULE_NAME}.${name}`;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;

      (mesh.instanceMatrix.array as Float32Array).set(srcMatrices);
      mesh.instanceMatrix.needsUpdate = true;

      if (srcColors) {
        mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(srcColors), 3);
        mesh.instanceColor.needsUpdate = true;
      } else if (firstHex !== 0xffffff) {
        // Uniform non-white color: populate once at init; updateStream never rewrites or re-uploads instanceColor.
        this.tmpColor.setHex(firstHex);
        const uniformColors = new Float32Array(total * 3);
        const r = this.tmpColor.r, g = this.tmpColor.g, b = this.tmpColor.b;
        for (let i = 0; i < total; i++) {
          const o = i * 3;
          uniformColors[o] = r;
          uniformColors[o + 1] = g;
          uniformColors[o + 2] = b;
        }
        mesh.instanceColor = new InstancedBufferAttribute(uniformColors, 3);
        mesh.instanceColor.needsUpdate = true;
      }

      const boundingBox = new Box3();
      boundingBox.min.set(allMinX - 12, allMinY - 12, allMinZ - 12);
      boundingBox.max.set(allMaxX + 12, allMaxY + 12, allMaxZ + 12);
      const boundingSphere = boundingBox.getBoundingSphere(new Sphere());
      mesh.boundingBox = boundingBox;
      mesh.boundingSphere = boundingSphere;
      mesh.count = total;

      const maskWords = Math.max(1, Math.ceil(slices.length / 32));
      const activeMask = new Uint32Array(maskWords);
      for (let si = 0; si < slices.length; si++) {
        activeMask[si >>> 5]! |= 1 << (si & 31);
      }
      const nextMask = new Uint32Array(maskWords);

      this.root.add(mesh);
      this.layers.push({
        name,
        mesh,
        records,
        slices,
        srcMatrices,
        srcColors,
        boundingBox,
        boundingSphere,
        activeMask,
        nextMask,
        maxDistance,
        nightOnly,
        isPlaqueFrames: name === 'plaque_frames',
      });
      for (const r of records) this.allRecords.push(r);
    };

    // Gothic stonework & iron (up to 5 draw calls; host buildings already cast shadows, so trim skips CSM pass)
    addInstancedLayer('gothic_quoins', unitBox, mats.gothicGranite, gothic.quoins, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('gothic_cornice', unitBox, mats.gothicTrim, gothic.corniceStringcourse, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('gothic_porch', unitBox, mats.gothicTrim, gothic.porchPilasters, MEDIUM_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('gothic_battlements', unitBox, mats.gothicBattlement, gothic.battlements, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('gothic_iron', unitBox, mats.gothicIron, gothic.ironAccents, FINE_VISIBILITY_RADIUS, false, true);

    // Modern & red-brick architecture (up to 8 draw calls)
    addInstancedLayer('modern_louvers', unitBox, mats.modernLouver, modern.louvers, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('modern_brick_trim', unitBox, mats.brickTrim, modern.brickTrim, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('modern_canopy_frame', unitBox, mats.canopySteel, modern.canopyFrame, MEDIUM_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('modern_canopy_glass', unitBox, mats.canopyGlass, modern.canopyGlass, MEDIUM_VISIBILITY_RADIUS, false, false);
    addInstancedLayer('modern_parapet_cap', unitBox, mats.parapetCap, modern.parapetCap, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('modern_mech_box', unitBox, mats.mechLouverBox, modern.mechBoxes, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('modern_solar_panels', unitBox, mats.solarPanel, modern.solarPanels, MACRO_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('modern_solar_mounts', unitBox, mats.solarMount, modern.solarMounts, MEDIUM_VISIBILITY_RADIUS, false, true);

    // KU Building Name Plaques (up to 2 draw calls: 1 instanced frame + 1 merged single-atlas face mesh)
    addInstancedLayer('plaque_frames', unitBox, mats.plaqueFrame, plaques.frameInstances, MEDIUM_VISIBILITY_RADIUS, false, true);
    if (plaques.faceMesh) {
      this.plaqueFaceMesh = plaques.faceMesh;
      this.plaqueFaceMat = plaques.faceMaterial;
      this.plaqueAtlasTex = plaques.atlasTexture;
      this.root.add(plaques.faceMesh);
    }

    // Night Architectural Lighting (up to 3 draw calls, 0 PointLights)
    addInstancedLayer('sconce_body', unitBox, mats.sconceBody, lighting.sconceBodies, FINE_VISIBILITY_RADIUS, false, true);
    addInstancedLayer('sconce_glow', unitBox, mats.sconceGlow, lighting.sconceGlobes, FINE_VISIBILITY_RADIUS, false, false);
    addInstancedLayer('uplight_wash', unitPlane, mats.uplightWash, lighting.uplightWashes, MEDIUM_VISIBILITY_RADIUS, false, false, true);

    // Snap initial lighting to current world clock / environment state
    const env = this.s.environment;
    this.currentNight = computeArchNightFactor(env.clockMinutes, env.night);
    mats.update(env, this.currentNight);
    for (const layer of this.layers) {
      if (layer.nightOnly) layer.mesh.visible = this.currentNight > 0.005;
    }
  }

  /**
   * Camera-distance zone visibility compaction. Runs only when the camera moves meaningfully
   * or night visibility toggles, diffing per-building slice bitmasks so unchanged layers skip
   * buffer rewrites/uploads and changed layers copy contiguous Float32Array slices with zero
   * setColorAt() or Box3/Sphere reallocations.
   */
  updateStream(camX: number, camZ: number, force = false): void {
    if (this.disposed || !this.initialized) return;
    const nightOn = this.currentNight > 0.005;
    const dxMove = camX - this.lastStreamX;
    const dzMove = camZ - this.lastStreamZ;
    if (!force && dxMove * dxMove + dzMove * dzMove < STREAM_MOVE_THRESHOLD_SQ && nightOn === this.lastStreamNightOn) {
      return;
    }

    this.lastStreamX = camX;
    this.lastStreamZ = camZ;
    this.lastStreamNightOn = nightOn;

    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li]!;
      if (layer.nightOnly && !nightOn) {
        if (layer.mesh.visible || layer.mesh.count !== 0) {
          layer.mesh.visible = false;
          layer.mesh.count = 0;
          layer.activeMask.fill(0);
        }
        continue;
      }

      const maxD2 = layer.maxDistance * layer.maxDistance;
      const slices = layer.slices;
      const nextMask = layer.nextMask;
      nextMask.fill(0);

      for (let si = 0; si < slices.length; si++) {
        const sl = slices[si]!;
        const dx = sl.centerX - camX;
        const dz = sl.centerZ - camZ;
        if (dx * dx + dz * dz <= maxD2) {
          nextMask[si >>> 5]! |= 1 << (si & 31);
        }
      }

      let changed = false;
      for (let wi = 0; wi < nextMask.length; wi++) {
        if (nextMask[wi] !== layer.activeMask[wi]) {
          changed = true;
          break;
        }
      }
      if (!changed) {
        if (layer.nightOnly && layer.mesh.count > 0 && !layer.mesh.visible) {
          layer.mesh.visible = true;
        }
        continue;
      }

      layer.activeMask.set(nextMask);

      const dstMat = layer.mesh.instanceMatrix.array as Float32Array;
      const srcMat = layer.srcMatrices;
      const srcCol = layer.srcColors;
      const dstCol = srcCol && layer.mesh.instanceColor ? (layer.mesh.instanceColor.array as Float32Array) : null;

      let count = 0;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (let si = 0; si < slices.length; si++) {
        if ((nextMask[si >>> 5]! & (1 << (si & 31))) === 0) continue;
        const sl = slices[si]!;
        dstMat.set(srcMat.subarray(sl.start * 16, (sl.start + sl.count) * 16), count * 16);
        if (dstCol && srcCol) {
          dstCol.set(srcCol.subarray(sl.start * 3, (sl.start + sl.count) * 3), count * 3);
        }
        if (sl.minX < minX) minX = sl.minX;
        if (sl.minY < minY) minY = sl.minY;
        if (sl.minZ < minZ) minZ = sl.minZ;
        if (sl.maxX > maxX) maxX = sl.maxX;
        if (sl.maxY > maxY) maxY = sl.maxY;
        if (sl.maxZ > maxZ) maxZ = sl.maxZ;
        count += sl.count;
      }

      layer.mesh.count = count;
      layer.mesh.visible = count > 0;
      if (count > 0) {
        layer.boundingBox.min.set(minX - 12, minY - 12, minZ - 12);
        layer.boundingBox.max.set(maxX + 12, maxY + 12, maxZ + 12);
        layer.boundingBox.getBoundingSphere(layer.boundingSphere);
        layer.mesh.instanceMatrix.needsUpdate = true;
        if (dstCol && layer.mesh.instanceColor) {
          layer.mesh.instanceColor.needsUpdate = true;
        }
      }

      if (layer.isPlaqueFrames && this.plaqueFaceMesh) {
        this.plaqueFaceMesh.visible = count > 0;
      }
    }
  }

  /** Smoothly updates time-of-day night lighting & rain wetness response. */
  updateAnimate(frameDt: number): void {
    if (this.disposed || !this.initialized || !this.materials) return;
    const env = this.s.environment;
    const target = computeArchNightFactor(env.clockMinutes, env.night);
    const dt = Number.isFinite(frameDt) && frameDt > 0 ? Math.min(frameDt, 0.5) : 0;
    if (dt === 0) {
      this.currentNight = target;
    } else {
      const alpha = 1 - Math.exp(-dt * 3.5);
      this.currentNight += (target - this.currentNight) * alpha;
      if (Math.abs(target - this.currentNight) < 1e-3) this.currentNight = target;
    }

    this.materials.update(env, this.currentNight);
    const nightOn = this.currentNight > 0.005;
    if (nightOn !== this.lastStreamNightOn && Number.isFinite(this.lastStreamX)) {
      this.updateStream(this.lastStreamX, this.lastStreamZ, true);
    } else {
      for (const layer of this.layers) {
        if (layer.nightOnly) layer.mesh.visible = nightOn && layer.mesh.count > 0;
      }
    }
  }

  /** Total Mesh/InstancedMesh draw calls registered under this module's root. */
  totalDrawCalls(): number {
    let n = 0;
    this.root.traverse((o: Object3D) => {
      if (o instanceof Mesh) n++;
    });
    return n;
  }

  /** Currently visible draw calls this frame. */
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

  /** Counts PointLight objects under root (must strictly be 0). */
  pointLightCount(): number {
    let n = 0;
    this.root.traverse((o: Object3D) => {
      if ((o as { isPointLight?: boolean }).isPointLight) n++;
    });
    return n;
  }

  stats(): ArchDetailStats {
    let gothicBuildings = 0;
    let brickBuildings = 0;
    let modernBuildings = 0;
    for (const b of this.buildings) {
      if (b.idiom === 'gothic') gothicBuildings++;
      else if (b.idiom === 'brick') brickBuildings++;
      else modernBuildings++;
    }
    let visibleInstances = 0;
    for (const l of this.layers) {
      if (l.mesh.visible) visibleInstances += l.mesh.count;
    }
    return {
      matchedBuildings: this.buildings.length,
      gothicBuildings,
      brickBuildings,
      modernBuildings,
      plaqueCount: this.plaquePlacements.length,
      totalDrawCalls: this.totalDrawCalls(),
      visibleDrawCalls: this.visibleDrawCalls(),
      totalInstances: this.allRecords.length,
      visibleInstances,
      nightFactor: this.currentNight,
      pointLightCount: this.pointLightCount(),
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const l of this.layers) {
      this.root.remove(l.mesh);
      l.mesh.dispose();
    }
    this.layers.length = 0;

    if (this.plaqueFaceMesh) {
      this.root.remove(this.plaqueFaceMesh);
      this.plaqueFaceMesh.geometry.dispose();
      this.plaqueFaceMesh = null;
    }
    if (this.plaqueFaceMat) {
      this.plaqueFaceMat.dispose();
      this.plaqueFaceMat = null;
    }
    if (this.plaqueAtlasTex) {
      this.plaqueAtlasTex.dispose();
      this.plaqueAtlasTex = null;
    }

    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;

    if (this.materials) {
      this.materials.dispose();
      this.materials = null;
    }

    this.s.scene.remove(this.root);
    this.buildings = [];
    this.allRecords = [];
    this.plaquePlacements = [];
  }
}

export function createCampusArchDetail(s: Services): GameModule & { readonly controller: CampusArchDetail } {
  const controller = new CampusArchDetail(s);
  return {
    name: MODULE_NAME,
    controller,
    async init() {
      controller.init();
    },
    frame: {
      stream() {
        controller.updateStream(s.camera.position.x, s.camera.position.z);
      },
      animate({ frameDt }) {
        controller.updateAnimate(frameDt);
      },
    },
    dispose() {
      controller.dispose();
    },
  };
}

/**
 * Independent architectural detail GameModule for Korea University campus buildings.
 * Register after 'campusGates' in src/app/modules.ts (see patches/w4_arch1_wiring.patch).
 */
export const createModule: ModuleFactory = (s): GameModule => createCampusArchDetail(s);
