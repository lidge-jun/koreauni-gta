import {
  Box3,
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Mesh,
  PlaneGeometry,
  Sphere,
  Vector3,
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
const MACRO_VISIBILITY_RADIUS = 520;
const MEDIUM_VISIBILITY_RADIUS = 280;
const FINE_VISIBILITY_RADIUS = 190;

interface ManagedLayer {
  readonly name: string;
  readonly mesh: InstancedMesh;
  readonly records: readonly InstanceRecord[];
  readonly maxDistance: number;
  readonly nightOnly: boolean;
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
  private readonly tmpPos = new Vector3();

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
      const mesh = new InstancedMesh(geo, mat, records.length);
      mesh.name = `${MODULE_NAME}.${name}`;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;

      const box = new Box3();
      for (let i = 0; i < records.length; i++) {
        const r = records[i]!;
        mesh.setMatrixAt(i, r.matrix);
        if (r.color !== undefined) {
          this.tmpColor.setHex(r.color);
          mesh.setColorAt(i, this.tmpColor);
        } else {
          this.tmpColor.setHex(0xffffff);
          mesh.setColorAt(i, this.tmpColor);
        }
        this.tmpPos.set(r.worldX, r.worldY, r.worldZ);
        box.expandByPoint(this.tmpPos);
      }
      box.expandByScalar(12);
      mesh.boundingBox = box;
      mesh.boundingSphere = box.getBoundingSphere(new Sphere());
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.count = records.length;

      this.root.add(mesh);
      this.layers.push({ name, mesh, records, maxDistance, nightOnly });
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
   * or night visibility toggles, keeping draw calls <= 22 while culling distant buildings cleanly.
   */
  updateStream(camX: number, camZ: number, force = false): void {
    if (this.disposed || !this.initialized) return;
    const nightOn = this.currentNight > 0.005;
    const moved = Math.hypot(camX - this.lastStreamX, camZ - this.lastStreamZ);
    if (!force && moved < STREAM_MOVE_THRESHOLD && nightOn === this.lastStreamNightOn) return;

    this.lastStreamX = camX;
    this.lastStreamZ = camZ;
    this.lastStreamNightOn = nightOn;

    const box = new Box3();
    for (const layer of this.layers) {
      if (layer.nightOnly && !nightOn) {
        layer.mesh.visible = false;
        layer.mesh.count = 0;
        continue;
      }

      const maxD2 = layer.maxDistance * layer.maxDistance;
      let count = 0;
      box.makeEmpty();

      for (let i = 0; i < layer.records.length; i++) {
        const r = layer.records[i]!;
        const dx = r.centerX - camX;
        const dz = r.centerZ - camZ;
        if (dx * dx + dz * dz > maxD2) continue;

        layer.mesh.setMatrixAt(count, r.matrix);
        if (layer.mesh.instanceColor) {
          this.tmpColor.setHex(r.color ?? 0xffffff);
          layer.mesh.setColorAt(count, this.tmpColor);
        }
        this.tmpPos.set(r.worldX, r.worldY, r.worldZ);
        box.expandByPoint(this.tmpPos);
        count++;
      }

      layer.mesh.count = count;
      layer.mesh.visible = count > 0;
      if (count > 0) {
        box.expandByScalar(12);
        layer.mesh.boundingBox = box.clone();
        layer.mesh.boundingSphere = layer.mesh.boundingBox.getBoundingSphere(new Sphere());
        layer.mesh.instanceMatrix.needsUpdate = true;
        if (layer.mesh.instanceColor) layer.mesh.instanceColor.needsUpdate = true;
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
