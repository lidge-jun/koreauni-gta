/**
 * Independent GameModule `landmark_craft` for Seoul Metro Line 6 exits (Anam 1-4,
 * Korea Univ. 1-6), Korea University core landmark approaches & plazas, and
 * Korean university-town commercial facades across Chamsari, Anam Ogeori,
 * Korea Univ. Front, and Beophu.
 *
 * Guarantees:
 *   - 0 edits to src/city/ (18/18 baked lightmap signatures preserved)
 *   - <= 20 total GPU draw calls (InstancedMesh + shared CanvasTexture atlases)
 *   - 0 MB external assets
 *   - 0 physics colliders / 0 roadway encroachment (roadEdge >= 1.2m)
 *   - >= 1.8m pedestrian sidewalk passage preserved everywhere
 *   - Time-of-day reactive warm nighttime emissive glow
 *   - Idempotent dispose() releasing every mesh, geometry, material, and texture
 */
import { Group, InstancedMesh, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import { attribute, float, mix, uniform } from 'three/tsl';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import {
  MAX_DRAW_CALLS,
  MIN_SIDEWALK_PASSAGE,
  OGEORI_CHAMSARI_BOX,
  ROAD_SAFETY_MARGIN,
  WorldClearanceIndex,
} from './clearance.ts';
import { PlazaCraft } from './plaza_craft.ts';
import type { PlazaItemPlacement } from './plaza_craft.ts';
import { ShopFacadesCraft } from './shop_facades.ts';
import type { ShopFacadePlacement } from './shop_facades.ts';
import { createAwningStripeTexture, createSignageAtlasTexture } from './signage_atlas.ts';
import { SubwayExitsCraft } from './subway_exits.ts';
import type { SubwayExitPlacement } from './subway_exits.ts';

export {
  MAX_DRAW_CALLS,
  MIN_SIDEWALK_PASSAGE,
  OGEORI_CHAMSARI_BOX,
  ROAD_SAFETY_MARGIN,
  WorldClearanceIndex,
};

export interface LandmarkCraftStats {
  readonly totalDrawCalls: number;
  readonly subwayExitCount: number;
  readonly plazaItemCount: number;
  readonly shopFacadeCount: number;
  readonly nightFactor: number;
  readonly nightEmissiveStrength: number;
  readonly disposed: boolean;
}

export class LandmarkCraftSystem {
  readonly root = new Group();
  readonly clearance: WorldClearanceIndex;
  readonly subway: SubwayExitsCraft;
  readonly plaza: PlazaCraft;
  readonly shopFacades: ShopFacadesCraft;

  private readonly signageAtlas: Texture;
  private readonly awningTex: Texture;
  private readonly nightGlowMat: MeshStandardNodeMaterial;
  private readonly nightUniform = uniform(0);
  private readonly wetUniform = uniform(0);
  private disposed = false;

  constructor(s: Services) {
    this.root.name = 'landmark_craft';
    this.root.matrixAutoUpdate = false;
    s.scene.add(this.root);

    this.clearance = new WorldClearanceIndex(s.world);
    this.signageAtlas = createSignageAtlasTexture();
    this.awningTex = createAwningStripeTexture();

    // Shared warm nighttime emissive material for subway ceiling LEDs, plaza ground lights, & awning downlights
    const glowMat = new MeshStandardNodeMaterial();
    glowMat.name = 'landmark_craft night_glow';
    const colNode = attribute('aColour', 'vec3') as unknown as Node<'vec3'>;
    glowMat.colorNode = colNode as never;
    glowMat.roughnessNode = float(0.24) as never;
    glowMat.metalnessNode = float(0.05) as never;
    glowMat.emissiveNode = colNode.mul(mix(float(0.04), float(3.2), this.nightUniform)) as never;
    this.nightGlowMat = glowMat;

    const nightNode = this.nightUniform as unknown as Node<'float'>;
    const wetNode = this.wetUniform as unknown as Node<'float'>;

    this.subway = new SubwayExitsCraft(
      this.root,
      this.clearance,
      this.signageAtlas,
      nightNode,
      wetNode,
      this.nightGlowMat,
    );
    this.plaza = new PlazaCraft(
      this.root,
      this.clearance,
      this.signageAtlas,
      nightNode,
      wetNode,
      this.nightGlowMat,
    );
    this.shopFacades = new ShopFacadesCraft(
      this.root,
      this.clearance,
      this.awningTex,
      nightNode,
      wetNode,
      this.nightGlowMat,
    );

    this.updateEnvironment(s.environment.night, s.environment.wetness);
  }

  get subwayExits(): readonly SubwayExitPlacement[] {
    return this.subway.placements;
  }

  get plazaItems(): readonly PlazaItemPlacement[] {
    return this.plaza.placements;
  }

  get shopFacadeItems(): readonly ShopFacadePlacement[] {
    return this.shopFacades.placements;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Total InstancedMesh draw calls registered in scene (strictly <= MAX_DRAW_CALLS = 20). */
  totalDrawCalls(): number {
    let count = 0;
    this.root.traverse((obj) => {
      if (obj instanceof InstancedMesh && obj.count > 0) count++;
    });
    return count;
  }

  /** Current night uniform value (0 by day, 1 at night). */
  get nightFactor(): number {
    return this.nightUniform.value;
  }

  /** Effective night glow intensity scale (0.04 day -> 3.2 night). */
  get nightEmissiveStrength(): number {
    return 0.04 + (3.2 - 0.04) * this.nightUniform.value;
  }

  /** Updates camera-distance zone visibility for plaza craft and commercial shop facades. */
  updateStream(camX: number, camZ: number, force = false): void {
    if (this.disposed) return;
    this.plaza.updateStream(camX, camZ, force);
    this.shopFacades.updateStream(camX, camZ, force);
  }

  /** Syncs night illumination and rain wetness from EnvironmentPort. */
  updateEnvironment(night: number, wetness: number): void {
    if (this.disposed) return;
    const clampedNight = Math.max(0, Math.min(1, Number.isFinite(night) ? night : 0));
    const clampedWet = Math.max(0, Math.min(1, Number.isFinite(wetness) ? wetness : 0));
    this.nightUniform.value = clampedNight;
    this.wetUniform.value = clampedWet;
  }

  stats(): LandmarkCraftStats {
    return {
      totalDrawCalls: this.totalDrawCalls(),
      subwayExitCount: this.subway.placements.length,
      plazaItemCount: this.plaza.placements.length,
      shopFacadeCount: this.shopFacades.placements.length,
      nightFactor: this.nightFactor,
      nightEmissiveStrength: this.nightEmissiveStrength,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.subway.dispose();
    this.plaza.dispose();
    this.shopFacades.dispose();
    this.nightGlowMat.dispose();
    this.signageAtlas.dispose();
    this.awningTex.dispose();
    this.root.removeFromParent();
  }
}

export interface LandmarkCraftModule extends GameModule {
  readonly system: LandmarkCraftSystem | null;
}

export function createLandmarkCraft(s: Services): LandmarkCraftModule {
  let system: LandmarkCraftSystem | null = null;
  return {
    name: 'landmark_craft',
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new LandmarkCraftSystem(s);
    },
    frame: {
      stream() {
        if (!system || system.isDisposed) return;
        system.updateStream(s.camera.position.x, s.camera.position.z);
      },
      animate() {
        if (!system || system.isDisposed) return;
        system.updateEnvironment(s.environment.night, s.environment.wetness);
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
 * Independent landmark & commercial facade detail module.
 * Register after campusGates in src/app/modules.ts (via patches/w4_arch2_wiring.patch).
 */
export const createModule: ModuleFactory = (s) => createLandmarkCraft(s);
