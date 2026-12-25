/**
 * Runtime system for the independent GameModule `campus_monuments`.
 *
 * Manages:
 *   1. 4.18 기념탑 (6.8m granite & bronze memorial obelisk):
 *      - Async 5090 openmodeling V3 GLB upgrade (`props.ku_418_monument`) normalized to 6.8m & grounded
 *      - Multi-part procedural fallback (hidden once GLB loads, restored if GLB fails)
 *      - Rapier static colliders (`s.physics.addStatic`) to prevent walk/drive pass-through
 *      - Nighttime warm granite uplight emissive glow (0 PointLights)
 *   2. 16 Traditional Korea University Granite Stone Lanterns (8 flanking pairs):
 *      - Async GLB upgrade (`props.ku_stone_lantern`) normalized to 2.35m with 110m XZ distance culling
 *      - 2-draw-call InstancedMesh procedural fallback (body + inner warm amber glass chamber)
 *      - Nighttime inner-window warm amber emissive glow synced to `environment.night` / `sunAltitude`
 *   3. 6 Carved Granite Korean Directional Wayfinding Steles:
 *      - 2-draw-call procedural granite body (`InstancedMesh`) + shared Korean `CanvasTexture` sign atlas
 *
 * Strict budgets:
 *   - Fallback draw calls: 7 (<= 10)
 *   - PointLights: 0
 *   - Small decorations: castShadow = false
 *   - GLB distance culling: 110m XZ
 *   - Complete, idempotent dispose() releasing every GPU, asset, and physics resource
 */
import {
  Box3,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Services } from '../../contracts/loop.ts';
import {
  buildMonument418Geometries,
  buildStoneLanternGeometries,
  buildWayfindingSteleBodyGeometry,
  buildWayfindingSteleSignsGeometry,
} from './geometry.ts';
import {
  GLB_CULL_DISTANCE,
  MAX_FALLBACK_DRAW_CALLS,
  MODULE_NAME,
  MONUMENT_418_ASSET_ID,
  MONUMENT_418_HEIGHT,
  MONUMENT_418_SITE,
  PHYSICS_OWNER,
  STONE_LANTERN_ASSET_ID,
  STONE_LANTERN_HEIGHT,
  STONE_LANTERN_SITES,
  WAYFINDING_STELE_SITES,
} from './sites.ts';
import type { MonumentSite, StoneLanternSite, WayfindingSteleSite } from './sites.ts';
import { createMonumentPlaqueTextures, createWayfindingAtlasTextures } from './textures.ts';

export type GlbLoadStatus = 'absent' | 'loading' | 'loaded' | 'failed';

export type CampusMonumentsServices = Pick<Services, 'scene' | 'world'> &
  Partial<Pick<Services, 'assets' | 'environment' | 'camera' | 'physics'>>;

export interface CampusMonumentsOptions {
  /** Override 110m XZ GLB distance culling radius (metres). */
  readonly cullDistance?: number;
}

export interface PlacedPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface CampusMonumentsStats {
  readonly fallbackDrawCalls: number;
  readonly maxFallbackDrawCalls: number;
  readonly pointLightCount: number;
  readonly monument418Height: number;
  readonly stoneLanternCount: number;
  readonly wayfindingSteleCount: number;
  readonly colliderCount: number;
  readonly monumentGlbStatus: GlbLoadStatus;
  readonly lanternGlbStatus: GlbLoadStatus;
  readonly nightFactor: number;
  readonly lanternEmissiveIntensity: number;
  readonly monumentUplightIntensity: number;
  readonly disposed: boolean;
}

interface GlbInstance {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly object: Object3D;
}

interface GlbEmissiveBinding {
  readonly material: MeshStandardMaterial;
  readonly baseIntensity: number;
}

interface LoadedGlbEntry {
  readonly assetId: string;
  readonly group: Group;
  readonly instances: readonly GlbInstance[];
  readonly geometries: ReadonlySet<BufferGeometry>;
  readonly materials: ReadonlySet<Material>;
  readonly textures: ReadonlySet<Texture>;
  readonly emissiveBindings: readonly GlbEmissiveBinding[];
}

const UP = new Vector3(0, 1, 0);
const BLACK = new Color(0x000000);
const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'lightMap',
] as const;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function safeHasAsset(assets: Services['assets'] | undefined, assetId: string): boolean {
  if (!assets) return false;
  try {
    return typeof assets.has === 'function' && assets.has(assetId);
  } catch {
    return false;
  }
}

function safeReleaseAsset(assets: Services['assets'] | undefined, assetId: string): void {
  if (!assets) return;
  try {
    if (typeof assets.release === 'function') assets.release(assetId);
  } catch {
    // Headless unit test mocks may omit release().
  }
}

function collectResources(root: Object3D): {
  geometries: Set<BufferGeometry>;
  materials: Set<Material>;
  textures: Set<Texture>;
  meshCount: number;
} {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  let meshCount = 0;

  root.traverse((child) => {
    const isMesh = child instanceof Mesh || Boolean((child as { isMesh?: boolean }).isMesh);
    if (!isMesh) return;
    const mesh = child as Mesh;
    meshCount++;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      materials.add(mat);
      const rec = mat as unknown as Record<string, unknown>;
      for (const slot of TEXTURE_SLOTS) {
        const tex = rec[slot] as Texture | null | undefined;
        if (tex && typeof tex.dispose === 'function') textures.add(tex);
      }
    }
  });

  return { geometries, materials, textures, meshCount };
}

function disposeResourceSets(
  geometries: ReadonlySet<BufferGeometry>,
  materials: ReadonlySet<Material>,
  textures: ReadonlySet<Texture>,
): void {
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const t of textures) t.dispose();
}

/**
 * Normalizes a cloned GLB scene uniformly to `targetHeight` metres and grounds its bottom flush at y = 0.
 */
function fitAndGroundClone(source: Object3D, targetHeight: number): Object3D {
  const holder = new Group();
  const clone = source.clone(true);
  clone.updateMatrixWorld(true);
  const rawBounds = new Box3().setFromObject(clone);
  const rawH = rawBounds.max.y - rawBounds.min.y;
  const scale = Number.isFinite(rawH) && rawH > 1e-4 ? targetHeight / rawH : 1;

  clone.scale.multiplyScalar(scale);
  clone.updateMatrixWorld(true);

  const scaledBounds = new Box3().setFromObject(clone);
  if (Number.isFinite(scaledBounds.min.y)) {
    clone.position.y -= scaledBounds.min.y;
  }
  const cx = (scaledBounds.min.x + scaledBounds.max.x) * 0.5;
  const cz = (scaledBounds.min.z + scaledBounds.max.z) * 0.5;
  if (Number.isFinite(cx)) clone.position.x -= cx;
  if (Number.isFinite(cz)) clone.position.z -= cz;

  holder.add(clone);
  return holder;
}

export class CampusMonumentsSystem {
  readonly root = new Group();
  readonly monumentPlacement: PlacedPoint;
  readonly lanternPlacements: readonly PlacedPoint[];
  readonly stelePlacements: readonly PlacedPoint[];

  private readonly s: CampusMonumentsServices;
  private readonly cullDistanceSq: number;

  // Fallback meshes (7 draw calls total, strictly <= 10)
  private readonly monumentFallbackGroup = new Group();
  private readonly monumentGraniteMesh: Mesh;
  private readonly monumentBronzeMesh: Mesh;
  private readonly monumentUplightMesh: Mesh;
  private readonly lanternBodyMesh: InstancedMesh;
  private readonly lanternGlassMesh: InstancedMesh;
  private readonly steleBodyMesh: InstancedMesh;
  private readonly steleSignMesh: Mesh;

  // Owned GPU resources for guaranteed zero-leak disposal
  private readonly ownedGeometries: BufferGeometry[] = [];
  private readonly ownedMaterials: Material[] = [];
  private readonly ownedTextures: Texture[] = [];
  private readonly ownedInstancedMeshes: InstancedMesh[] = [];

  // Night-reactive materials (0 PointLights)
  private readonly monumentBronzeMat: MeshStandardMaterial;
  private readonly monumentUplightMat: MeshStandardMaterial;
  private readonly lanternGlassMat: MeshStandardMaterial;
  private readonly steleSignMat: MeshStandardMaterial;

  // Async V3 GLB upgrades
  private monumentGlb: LoadedGlbEntry | null = null;
  private lanternGlb: LoadedGlbEntry | null = null;
  private monumentGlbState: GlbLoadStatus = 'absent';
  private lanternGlbState: GlbLoadStatus = 'absent';
  private readonly pendingLoads: Promise<void>[] = [];

  private registeredColliders = 0;
  private currentNightFactor = 0;
  private disposed = false;

  constructor(s: CampusMonumentsServices, options: CampusMonumentsOptions = {}) {
    this.s = s;
    const cull = options.cullDistance ?? GLB_CULL_DISTANCE;
    this.cullDistanceSq = cull * cull;

    this.root.name = MODULE_NAME;
    s.scene.add(this.root);

    // 1. Sample exact outdoor ground heights from WorldQuery
    this.monumentPlacement = this.sampleSite(MONUMENT_418_SITE);
    this.lanternPlacements = STONE_LANTERN_SITES.map((site) => this.sampleSite(site));
    this.stelePlacements = WAYFINDING_STELE_SITES.map((site) => this.sampleSite(site));

    // 2. Build 4.18 기념탑 procedural fallback (3 draw calls: granite, bronze plaque, uplight glow)
    const monGeo = buildMonument418Geometries();
    this.ownedGeometries.push(monGeo.granite, monGeo.bronze, monGeo.uplight);

    const graniteMat = new MeshStandardMaterial({
      name: 'campus_monuments.monument_granite',
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    });
    const plaqueTex = createMonumentPlaqueTextures();
    this.ownedTextures.push(plaqueTex.map, plaqueTex.emissiveMap);

    this.monumentBronzeMat = new MeshStandardMaterial({
      name: 'campus_monuments.monument_bronze',
      map: plaqueTex.map,
      emissive: new Color(0xffd28a),
      emissiveMap: plaqueTex.emissiveMap,
      emissiveIntensity: 0.04,
      roughness: 0.42,
      metalness: 0.68,
    });
    this.monumentUplightMat = new MeshStandardMaterial({
      name: 'campus_monuments.monument_uplight',
      vertexColors: true,
      emissive: new Color(0xffc978),
      emissiveIntensity: 0.02,
      roughness: 0.28,
      metalness: 0.05,
    });
    this.ownedMaterials.push(graniteMat, this.monumentBronzeMat, this.monumentUplightMat);

    this.monumentGraniteMesh = new Mesh(monGeo.granite, graniteMat);
    this.monumentGraniteMesh.name = 'campus_monuments.418_granite';
    // Hero 6.8m obelisk casts a clean silhouette shadow; small bronze & uplight trims stay castShadow=false
    this.monumentGraniteMesh.castShadow = true;
    this.monumentGraniteMesh.receiveShadow = true;

    this.monumentBronzeMesh = new Mesh(monGeo.bronze, this.monumentBronzeMat);
    this.monumentBronzeMesh.name = 'campus_monuments.418_bronze';
    this.monumentBronzeMesh.castShadow = false;
    this.monumentBronzeMesh.receiveShadow = true;

    this.monumentUplightMesh = new Mesh(monGeo.uplight, this.monumentUplightMat);
    this.monumentUplightMesh.name = 'campus_monuments.418_uplight';
    this.monumentUplightMesh.castShadow = false;
    this.monumentUplightMesh.receiveShadow = false;

    this.monumentFallbackGroup.name = 'campus_monuments.418_fallback';
    this.monumentFallbackGroup.position.set(
      this.monumentPlacement.x,
      this.monumentPlacement.y,
      this.monumentPlacement.z,
    );
    this.monumentFallbackGroup.rotation.y = this.monumentPlacement.yaw;
    this.monumentFallbackGroup.add(this.monumentGraniteMesh, this.monumentBronzeMesh);
    this.root.add(this.monumentFallbackGroup);

    // Night uplight base strips stay mounted at the monument base for both fallback & GLB modes
    this.monumentUplightMesh.position.set(
      this.monumentPlacement.x,
      this.monumentPlacement.y,
      this.monumentPlacement.z,
    );
    this.monumentUplightMesh.rotation.y = this.monumentPlacement.yaw;
    this.root.add(this.monumentUplightMesh);

    // 3. Build 16 Granite Stone Lanterns procedural fallback (2 InstancedMesh draw calls)
    const lanternGeo = buildStoneLanternGeometries();
    this.ownedGeometries.push(lanternGeo.body, lanternGeo.glass);

    const lanternBodyMat = new MeshStandardMaterial({
      name: 'campus_monuments.stone_lantern_body',
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.03,
    });
    this.lanternGlassMat = new MeshStandardMaterial({
      name: 'campus_monuments.stone_lantern_glass',
      vertexColors: true,
      emissive: new Color(0xffae42),
      emissiveIntensity: 0.02,
      roughness: 0.3,
      metalness: 0.02,
    });
    this.ownedMaterials.push(lanternBodyMat, this.lanternGlassMat);

    this.lanternBodyMesh = this.buildInstancedMesh(
      'campus_monuments.stone_lantern_body',
      lanternGeo.body,
      lanternBodyMat,
      this.lanternPlacements,
      false,
      true,
    );
    this.lanternGlassMesh = this.buildInstancedMesh(
      'campus_monuments.stone_lantern_glass',
      lanternGeo.glass,
      this.lanternGlassMat,
      this.lanternPlacements,
      false,
      false,
    );
    this.root.add(this.lanternBodyMesh, this.lanternGlassMesh);

    // 4. Build 6 Carved Granite Wayfinding Steles (2 draw calls: InstancedMesh body + merged Korean CanvasTexture signs)
    const steleBodyGeo = buildWayfindingSteleBodyGeometry();
    const steleSignGeo = buildWayfindingSteleSignsGeometry(
      this.stelePlacements.map((p, i) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        cellIndex: WAYFINDING_STELE_SITES[i]!.cellIndex,
      })),
    );
    this.ownedGeometries.push(steleBodyGeo, steleSignGeo);

    const steleBodyMat = new MeshStandardMaterial({
      name: 'campus_monuments.wayfinding_stele_body',
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.05,
    });
    const steleTex = createWayfindingAtlasTextures(WAYFINDING_STELE_SITES);
    this.ownedTextures.push(steleTex.map, steleTex.emissiveMap);

    this.steleSignMat = new MeshStandardMaterial({
      name: 'campus_monuments.wayfinding_stele_sign',
      map: steleTex.map,
      emissive: new Color(0xffe0aa),
      emissiveMap: steleTex.emissiveMap,
      emissiveIntensity: 0.05,
      roughness: 0.44,
      metalness: 0.08,
    });
    this.ownedMaterials.push(steleBodyMat, this.steleSignMat);

    this.steleBodyMesh = this.buildInstancedMesh(
      'campus_monuments.wayfinding_stele_body',
      steleBodyGeo,
      steleBodyMat,
      this.stelePlacements,
      false,
      true,
    );
    this.steleSignMesh = new Mesh(steleSignGeo, this.steleSignMat);
    this.steleSignMesh.name = 'campus_monuments.wayfinding_stele_sign';
    this.steleSignMesh.castShadow = false;
    this.steleSignMesh.receiveShadow = true;
    this.root.add(this.steleBodyMesh, this.steleSignMesh);

    // 5. Register Rapier static colliders for 4.18 Monument
    this.registerMonumentColliders();

    // 6. Trigger optional async 5090 openmodeling V3 GLB upgrades
    this.tryLoadMonumentGlb();
    this.tryLoadStoneLanternGlb();

    // 7. Apply initial environment lighting state
    this.updateEnvironment();
  }

  private sampleSite(site: MonumentSite | StoneLanternSite | WayfindingSteleSite): PlacedPoint {
    const hit = this.s.world.ground(site.x, site.z);
    const y = hit && Number.isFinite(hit.y) ? hit.y : this.s.world.terrainHeight(site.x, site.z);
    return {
      id: site.id,
      x: site.x,
      y: Number.isFinite(y) ? y : 0,
      z: site.z,
      yaw: site.yaw,
    };
  }

  private buildInstancedMesh(
    name: string,
    geometry: BufferGeometry,
    material: Material,
    placements: readonly PlacedPoint[],
    castShadow: boolean,
    receiveShadow: boolean,
  ): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, placements.length);
    mesh.name = name;
    const mat = new Matrix4();
    const quat = new Quaternion();
    const pos = new Vector3();
    const one = new Vector3(1, 1, 1);

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      mat.compose(pos.set(p.x, p.y, p.z), quat.setFromAxisAngle(UP, p.yaw), one);
      mesh.setMatrixAt(i, mat);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.computeBoundingSphere();
    this.ownedInstancedMeshes.push(mesh);
    return mesh;
  }

  private registerMonumentColliders(): void {
    const physics = this.s.physics;
    if (!physics || typeof physics.addStatic !== 'function') return;

    const p = this.monumentPlacement;
    // Lower stepped granite plinth collider (2.8m x 0.96m x 2.8m)
    physics.addStatic(
      PHYSICS_OWNER,
      { shape: 'box', half: { x: 1.4, y: 0.48, z: 1.4 } },
      { x: p.x, y: p.y + 0.48, z: p.z },
      p.yaw,
      'stone',
    );
    // Upper granite obelisk shaft collider (1.3m x 5.84m x 1.3m)
    physics.addStatic(
      PHYSICS_OWNER,
      { shape: 'box', half: { x: 0.65, y: 2.92, z: 0.65 } },
      { x: p.x, y: p.y + 0.96 + 2.92, z: p.z },
      p.yaw,
      'stone',
    );
    this.registeredColliders = 2;
  }

  private collectEmissiveBindings(materials: ReadonlySet<Material>): GlbEmissiveBinding[] {
    const bindings: GlbEmissiveBinding[] = [];
    for (const mat of materials) {
      const std = mat as MeshStandardMaterial;
      const hasEmissive =
        std.emissiveMap != null || (std.emissive instanceof Color && !std.emissive.equals(BLACK));
      if (hasEmissive && typeof std.emissiveIntensity === 'number') {
        bindings.push({
          material: std,
          baseIntensity: std.emissiveIntensity > 0 ? std.emissiveIntensity : 1,
        });
      }
    }
    return bindings;
  }

  private tryLoadMonumentGlb(): void {
    if (!safeHasAsset(this.s.assets, MONUMENT_418_ASSET_ID)) {
      this.monumentGlbState = 'absent';
      return;
    }

    this.monumentGlbState = 'loading';
    const task = this.s.assets!
      .load<GLTF>(MONUMENT_418_ASSET_ID)
      .then((gltf) => {
        if (!gltf || !gltf.scene) {
          if (!this.disposed) this.monumentGlbState = 'failed';
          return;
        }
        const resources = collectResources(gltf.scene);
        if (this.disposed) {
          disposeResourceSets(resources.geometries, resources.materials, resources.textures);
          safeReleaseAsset(this.s.assets, MONUMENT_418_ASSET_ID);
          return;
        }
        if (resources.meshCount === 0) {
          this.monumentGlbState = 'failed';
          return;
        }

        const p = this.monumentPlacement;
        const fitted = fitAndGroundClone(gltf.scene, MONUMENT_418_HEIGHT);
        fitted.name = 'campus_monuments.glb.418_monument.instance';
        fitted.traverse((child) => {
          const isMesh = child instanceof Mesh || Boolean((child as { isMesh?: boolean }).isMesh);
          if (!isMesh) return;
          const m = child as Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
        });
        fitted.position.set(p.x, p.y, p.z);
        fitted.rotation.y = p.yaw;
        fitted.updateMatrixWorld(true);

        const group = new Group();
        group.name = 'campus_monuments.glb.418_monument';
        group.add(fitted);
        this.root.add(group);

        const entry: LoadedGlbEntry = {
          assetId: MONUMENT_418_ASSET_ID,
          group,
          instances: [{ id: p.id, x: p.x, z: p.z, object: fitted }],
          geometries: resources.geometries,
          materials: resources.materials,
          textures: resources.textures,
          emissiveBindings: this.collectEmissiveBindings(resources.materials),
        };
        this.monumentGlb = entry;
        this.monumentGlbState = 'loaded';

        // Hide procedural granite + bronze fallback now that V3 GLB is active
        this.monumentFallbackGroup.visible = false;

        this.applyNightToGlbEntry(entry, this.currentNightFactor);
        this.updateCulling();
      })
      .catch(() => {
        if (this.disposed) return;
        this.monumentGlbState = 'failed';
        this.monumentFallbackGroup.visible = true;
      });

    this.pendingLoads.push(task);
  }

  private tryLoadStoneLanternGlb(): void {
    if (!safeHasAsset(this.s.assets, STONE_LANTERN_ASSET_ID)) {
      this.lanternGlbState = 'absent';
      return;
    }

    this.lanternGlbState = 'loading';
    const task = this.s.assets!
      .load<GLTF>(STONE_LANTERN_ASSET_ID)
      .then((gltf) => {
        if (!gltf || !gltf.scene) {
          if (!this.disposed) this.lanternGlbState = 'failed';
          return;
        }
        const resources = collectResources(gltf.scene);
        if (this.disposed) {
          disposeResourceSets(resources.geometries, resources.materials, resources.textures);
          safeReleaseAsset(this.s.assets, STONE_LANTERN_ASSET_ID);
          return;
        }
        if (resources.meshCount === 0) {
          this.lanternGlbState = 'failed';
          return;
        }

        const group = new Group();
        group.name = 'campus_monuments.glb.stone_lantern';
        const instances: GlbInstance[] = [];

        for (const p of this.lanternPlacements) {
          const fitted = fitAndGroundClone(gltf.scene, STONE_LANTERN_HEIGHT);
          fitted.name = `campus_monuments.glb.stone_lantern.${p.id}`;
          fitted.traverse((child) => {
            const isMesh = child instanceof Mesh || Boolean((child as { isMesh?: boolean }).isMesh);
            if (!isMesh) return;
            const m = child as Mesh;
            // Small campus lanterns keep castShadow=false for crisp CSM performance
            m.castShadow = false;
            m.receiveShadow = true;
          });
          fitted.position.set(p.x, p.y, p.z);
          fitted.rotation.y = p.yaw;
          fitted.updateMatrixWorld(true);
          group.add(fitted);
          instances.push({ id: p.id, x: p.x, z: p.z, object: fitted });
        }

        this.root.add(group);
        const entry: LoadedGlbEntry = {
          assetId: STONE_LANTERN_ASSET_ID,
          group,
          instances,
          geometries: resources.geometries,
          materials: resources.materials,
          textures: resources.textures,
          emissiveBindings: this.collectEmissiveBindings(resources.materials),
        };
        this.lanternGlb = entry;
        this.lanternGlbState = 'loaded';

        // Hide procedural stone lantern body + glass InstancedMesh fallbacks
        this.lanternBodyMesh.visible = false;
        this.lanternGlassMesh.visible = false;

        this.applyNightToGlbEntry(entry, this.currentNightFactor);
        this.updateCulling();
      })
      .catch(() => {
        if (this.disposed) return;
        this.lanternGlbState = 'failed';
        this.lanternBodyMesh.visible = true;
        this.lanternGlassMesh.visible = true;
      });

    this.pendingLoads.push(task);
  }

  /**
   * Computes effective nighttime factor [0..1] from both `environment.night` and solar altitude
   * (`environment.sunDirection.y`), so dusk/night glows respond seamlessly to either signal.
   */
  private resolveNightFactor(nightOverride?: number): number {
    if (nightOverride !== undefined) return clamp01(nightOverride);
    const env = this.s.environment;
    if (!env) return 0;
    const envNight = clamp01(env.night);
    const sunY = env.sunDirection?.y;
    const sunNight =
      typeof sunY === 'number' && Number.isFinite(sunY) ? clamp01((0.08 - sunY) / 0.16) : 0;
    return Math.max(envNight, sunNight);
  }

  private applyNightToGlbEntry(entry: LoadedGlbEntry, night: number): void {
    const scale = 0.08 + 2.15 * night;
    for (const b of entry.emissiveBindings) {
      b.material.emissiveIntensity = b.baseIntensity * scale;
    }
  }

  /** Updates horizontal XZ distance culling (default 110m) for loaded GLB instances. */
  updateCulling(camX?: number, camZ?: number): void {
    if (this.disposed) return;
    const cx = camX ?? this.s.camera?.position.x;
    const cz = camZ ?? this.s.camera?.position.z;
    if (cx === undefined || cz === undefined || !Number.isFinite(cx) || !Number.isFinite(cz)) {
      return;
    }

    const cullEntry = (entry: LoadedGlbEntry | null): void => {
      if (!entry) return;
      let anyVisible = false;
      for (const inst of entry.instances) {
        const dx = inst.x - cx;
        const dz = inst.z - cz;
        const vis = dx * dx + dz * dz <= this.cullDistanceSq;
        inst.object.visible = vis;
        if (vis) anyVisible = true;
      }
      entry.group.visible = anyVisible;
    };

    cullEntry(this.monumentGlb);
    cullEntry(this.lanternGlb);
  }

  /**
   * Synchronizes nighttime granite uplights, stone lantern warm-amber inner windows,
   * and wayfinding stele legibility glow with `s.environment` (0 PointLights).
   */
  updateEnvironment(nightOverride?: number): void {
    if (this.disposed) return;
    const night = this.resolveNightFactor(nightOverride);
    this.currentNightFactor = night;

    // 4.18 Monument base granite uplight + bronze relief highlight
    this.monumentUplightMat.emissiveIntensity = 0.02 + 2.68 * night;
    this.monumentBronzeMat.emissiveIntensity = 0.04 + 0.62 * night;

    // Traditional granite stone lanterns: ONLY the inner frosted glass chamber glows warm amber at night
    this.lanternGlassMat.emissiveIntensity = 0.02 + 2.38 * night;

    // Granite wayfinding directional steles: subtle evening legibility on engraved text
    this.steleSignMat.emissiveIntensity = 0.05 + 0.75 * night;

    if (this.monumentGlb) this.applyNightToGlbEntry(this.monumentGlb, night);
    if (this.lanternGlb) this.applyNightToGlbEntry(this.lanternGlb, night);
  }

  /** Resolves once all triggered async V3 GLB loads have settled. */
  async whenSettled(): Promise<void> {
    if (this.pendingLoads.length === 0) return;
    await Promise.all(this.pendingLoads);
  }

  /** Number of currently visible procedural fallback draw calls (strictly <= 10). */
  get fallbackDrawCalls(): number {
    let count = 0;
    if (this.monumentFallbackGroup.visible) {
      if (this.monumentGraniteMesh.visible) count++;
      if (this.monumentBronzeMesh.visible) count++;
    }
    if (this.monumentUplightMesh.visible) count++;
    if (this.lanternBodyMesh.visible) count++;
    if (this.lanternGlassMesh.visible) count++;
    if (this.steleBodyMesh.visible) count++;
    if (this.steleSignMesh.visible) count++;
    return count;
  }

  /** Strict budget guarantee: zero PointLights created by campus_monuments. */
  get pointLightCount(): number {
    return 0;
  }

  get colliderCount(): number {
    return this.registeredColliders;
  }

  get monumentGlbStatus(): GlbLoadStatus {
    return this.monumentGlbState;
  }

  get lanternGlbStatus(): GlbLoadStatus {
    return this.lanternGlbState;
  }

  get monumentGlbGroup(): Group | null {
    return this.monumentGlb?.group ?? null;
  }

  get lanternGlbGroup(): Group | null {
    return this.lanternGlb?.group ?? null;
  }

  get isMonumentFallbackVisible(): boolean {
    return this.monumentFallbackGroup.visible;
  }

  get isLanternFallbackVisible(): boolean {
    return this.lanternBodyMesh.visible || this.lanternGlassMesh.visible;
  }

  get nightFactor(): number {
    return this.currentNightFactor;
  }

  get lanternEmissiveIntensity(): number {
    return this.lanternGlassMat.emissiveIntensity;
  }

  get monumentUplightIntensity(): number {
    return this.monumentUplightMat.emissiveIntensity;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  stats(): CampusMonumentsStats {
    return {
      fallbackDrawCalls: this.fallbackDrawCalls,
      maxFallbackDrawCalls: MAX_FALLBACK_DRAW_CALLS,
      pointLightCount: this.pointLightCount,
      monument418Height: MONUMENT_418_HEIGHT,
      stoneLanternCount: this.lanternPlacements.length,
      wayfindingSteleCount: this.stelePlacements.length,
      colliderCount: this.registeredColliders,
      monumentGlbStatus: this.monumentGlbState,
      lanternGlbStatus: this.lanternGlbState,
      nightFactor: this.currentNightFactor,
      lanternEmissiveIntensity: this.lanternEmissiveIntensity,
      monumentUplightIntensity: this.monumentUplightIntensity,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    // Remove Rapier static colliders owned by this module
    if (this.registeredColliders > 0 && this.s.physics && typeof this.s.physics.removeOwner === 'function') {
      this.s.physics.removeOwner(PHYSICS_OWNER);
    }
    this.registeredColliders = 0;

    // Dispose loaded GLB instances and release cached assets
    for (const entry of [this.monumentGlb, this.lanternGlb]) {
      if (!entry) continue;
      entry.group.removeFromParent();
      entry.group.clear();
      disposeResourceSets(entry.geometries, entry.materials, entry.textures);
      safeReleaseAsset(this.s.assets, entry.assetId);
    }
    this.monumentGlb = null;
    this.lanternGlb = null;

    // Dispose procedural InstancedMeshes, BufferGeometries, Materials, and CanvasTextures
    for (const im of this.ownedInstancedMeshes) im.dispose();
    for (const geo of this.ownedGeometries) geo.dispose();
    for (const mat of this.ownedMaterials) mat.dispose();
    for (const tex of this.ownedTextures) tex.dispose();

    this.monumentFallbackGroup.clear();
    this.root.clear();
    this.root.removeFromParent();
  }
}
