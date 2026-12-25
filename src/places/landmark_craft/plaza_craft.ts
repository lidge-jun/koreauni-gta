/**
 * Korea University core landmark approach & plaza architectural craft:
 *   Main Gate -> Central Plaza rim -> Main Hall -> Democracy Plaza ->
 *   Inchon Memorial Hall -> Central Library -> LG-POSCO Business Plaza.
 *
 * Places granite planter curbs, carved stone wayfinding steles, KU crimson (#862633)
 * university banner poles, and nighttime stone ground lights strictly along the
 * left/right margins of campus pedestrian axes — never overlapping PLACE_BUILDING_IDS,
 * buildings, terrain holes, water, or drivable roadways (+1.2m safety margin).
 *
 * Draw calls: 5 InstancedMeshes total:
 *   1. plaza_granite_planters
 *   2. plaza_wayfinding_stones (shared signage_atlas + per-instance UV shift)
 *   3. plaza_ku_banners        (shared signage_atlas KU crimson crest cell)
 *   4. plaza_light_housings
 *   5. plaza_night_glow        (shared warm night emissive material)
 */
import {
  Box3,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardNodeMaterial,
  Quaternion,
  Sphere,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry, Material, Node, Texture } from 'three/webgpu';
import { attribute, float, mix, texture, uv } from 'three/tsl';
import {
  MIN_SIDEWALK_PASSAGE,
  ROAD_SAFETY_MARGIN,
  WorldClearanceIndex,
  hashString,
  isDrivableRoad,
} from './clearance.ts';
import { CraftBuilder, hexRgb } from './geometry.ts';
import {
  ATLAS_CELLS,
  CELL0_UV,
  KU_CRIMSON_NUM,
  atlasCellShift,
  atlasCellUv,
} from './signage_atlas.ts';

export type PlazaItemKind = 'granite_planter' | 'wayfinding_stone' | 'ku_banner' | 'ground_light';

export interface PlazaItemPlacement {
  readonly id: string;
  readonly zone: string;
  readonly kind: PlazaItemKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly minRoadEdge: number;
  readonly minBuildingDist: number;
  readonly sidewalkPassage: number;
  readonly atlasCell: number;
}

interface CampusAxisZone {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly steleCell: number;
  readonly maxItems: number;
}

const CAMPUS_AXES: readonly CampusAxisZone[] = [
  { id: 'main_gate', minX: -35, maxX: 40, minZ: -35, maxZ: 35, steleCell: ATLAS_CELLS.plazaGate, maxItems: 10 },
  { id: 'central_plaza', minX: -148, maxX: 35, minZ: -142, maxZ: 35, steleCell: ATLAS_CELLS.plazaGate, maxItems: 18 },
  { id: 'main_hall', minX: -165, maxX: -90, minZ: -145, maxZ: -75, steleCell: ATLAS_CELLS.plazaMainHall, maxItems: 12 },
  { id: 'minju_plaza', minX: -195, maxX: -75, minZ: 50, maxZ: 150, steleCell: ATLAS_CELLS.plazaMainHall, maxItems: 16 },
  { id: 'inchon', minX: -275, maxX: -195, minZ: -205, maxZ: -110, steleCell: ATLAS_CELLS.plazaInchonLib, maxItems: 12 },
  { id: 'central_lib', minX: -58, maxX: 48, minZ: -268, maxZ: -205, steleCell: ATLAS_CELLS.plazaInchonLib, maxItems: 12 },
  { id: 'lg_posco', minX: 12, maxX: 98, minZ: -265, maxZ: -155, steleCell: ATLAS_CELLS.plazaPosco, maxItems: 16 },
];

const GRANITE_LIGHT = hexRgb(0xcbc6bc);
const GRANITE_MID = hexRgb(0xb2ada3);
const GRANITE_DARK = hexRgb(0x7c7974);
const SOIL_DARK = hexRgb(0x3a3026);
const SHRUB_GREEN = hexRgb(0x355c37);
const BRONZE_DARK = hexRgb(0x2c2725);
const GOLD_TRIM = hexRgb(0xd4af37);
const KU_CRIMSON = hexRgb(KU_CRIMSON_NUM);
const WARM_GLOW = hexRgb(0xffd48c);
const WHITE = hexRgb(0xffffff);

const STONE_LOOK = [0.78, 0.04, 0] as const;
const FOLIAGE_LOOK = [0.85, 0.0, 0] as const;
const BRONZE_LOOK = [0.38, 0.65, 0] as const;
const FABRIC_LOOK = [0.76, 0.02, 0] as const;
const PLAQUE_LOOK = [0.46, 0.08, 0.35] as const;
const GLOW_LOOK = [0.22, 0.05, 1.0] as const;

function buildGranitePlanterGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Base granite footing plinth
  b.box(-1.08, 0, -0.44, 1.08, 0.10, 0.44, GRANITE_DARK, STONE_LOOK);
  // Main granite curb walls
  b.box(-1.02, 0.10, -0.39, 1.02, 0.46, 0.39, GRANITE_LIGHT, STONE_LOOK);
  // Beveled top granite coping lip
  b.box(-1.06, 0.44, -0.42, 1.06, 0.52, 0.42, GRANITE_MID, STONE_LOOK);
  // Dark planting soil bed
  b.box(-0.90, 0.48, -0.28, 0.90, 0.54, 0.28, SOIL_DARK, FOLIAGE_LOOK);
  // Clipped Korean campus boxwood hedge cluster
  b.box(-0.84, 0.53, -0.24, 0.84, 0.86, 0.24, SHRUB_GREEN, FOLIAGE_LOOK);
  b.box(-0.74, 0.84, -0.18, 0.74, 0.94, 0.18, hexRgb(0x3f6b3e), FOLIAGE_LOOK);
  return b.finish();
}

function buildWayfindingStoneGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Stepped granite monument base
  b.box(-0.56, 0, -0.26, 0.56, 0.16, 0.26, GRANITE_DARK, STONE_LOOK);
  b.box(-0.48, 0.16, -0.20, 0.48, 1.48, 0.20, GRANITE_LIGHT, STONE_LOOK);
  // Chamfered granite cap & KU crimson crown inlay
  b.box(-0.50, 1.48, -0.22, 0.50, 1.56, 0.22, GRANITE_MID, STONE_LOOK);
  b.box(-0.49, 1.40, -0.21, 0.49, 1.47, 0.21, KU_CRIMSON, [0.45, 0.1, 0.18]);
  // Double-sided engraved plaque face using CELL0_UV (shifted per-instance via aUvShift)
  b.quad(
    [-0.40, 0.52, 0.205],
    [0.40, 0.52, 0.205],
    [0.40, 1.32, 0.205],
    [-0.40, 1.32, 0.205],
    WHITE,
    PLAQUE_LOOK,
    CELL0_UV,
  );
  b.quad(
    [0.40, 0.52, -0.205],
    [-0.40, 0.52, -0.205],
    [-0.40, 1.32, -0.205],
    [0.40, 1.32, -0.205],
    WHITE,
    PLAQUE_LOOK,
    CELL0_UV,
  );
  return b.finish();
}

function buildKuBannerGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  const bannerUv = atlasCellUv(ATLAS_CELLS.kuBanner);
  // Granite & bronze mast base
  b.cylinder(0, 0, 0, 0.18, 0.18, 0.14, 10, GRANITE_DARK, STONE_LOOK, true, false);
  b.cylinder(0, 0, 0.18, 4.35, 0.048, 0.036, 10, BRONZE_DARK, BRONZE_LOOK, true, false);
  // Gold finial sphere/cap at top
  b.cylinder(0, 0, 4.35, 4.48, 0.055, 0.02, 10, GOLD_TRIM, [0.28, 0.82, 0], true, false);
  // Upper & lower banner arm brackets projecting +X
  b.box(0.03, 3.84, -0.02, 0.72, 3.89, 0.02, BRONZE_DARK, BRONZE_LOOK);
  b.box(0.03, 2.38, -0.02, 0.72, 2.43, 0.02, BRONZE_DARK, BRONZE_LOOK);
  // Double-sided KU Crimson banner panel (x = 0.08..0.68, y = 2.42..3.85)
  b.quad(
    [0.08, 2.42, 0.012],
    [0.68, 2.42, 0.012],
    [0.68, 3.85, 0.012],
    [0.08, 3.85, 0.012],
    WHITE,
    FABRIC_LOOK,
    bannerUv,
  );
  b.quad(
    [0.68, 2.42, -0.012],
    [0.08, 2.42, -0.012],
    [0.08, 3.85, -0.012],
    [0.68, 3.85, -0.012],
    WHITE,
    FABRIC_LOOK,
    bannerUv,
  );
  return b.finish();
}

function buildLightHousingGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Sculpted granite low bollard / floor luminaire plinth
  b.box(-0.18, 0, -0.18, 0.18, 0.10, 0.18, GRANITE_DARK, STONE_LOOK);
  b.box(-0.14, 0.10, -0.14, 0.14, 0.40, 0.14, GRANITE_LIGHT, STONE_LOOK);
  // Dark bronze top cap hood shading the glowing lens below
  b.box(-0.16, 0.50, -0.16, 0.16, 0.56, 0.16, BRONZE_DARK, BRONZE_LOOK);
  return b.finish();
}

function buildNightGlowGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Warm glowing luminaire glass core between granite plinth (0.40m) and bronze cap (0.50m)
  b.box(-0.125, 0.40, -0.125, 0.125, 0.50, 0.125, WARM_GLOW, GLOW_LOOK);
  return b.finish();
}

const ITEM_FOOTPRINTS: Readonly<Record<PlazaItemKind, readonly [number, number]>> = {
  granite_planter: [1.08, 0.44],
  wayfinding_stone: [0.56, 0.26],
  ku_banner: [0.42, 0.24],
  ground_light: [0.20, 0.20],
};

const PLAZA_STREAM_MOVE_THRESHOLD = 16;
const PLAZA_STREAM_MOVE_THRESHOLD_SQ = PLAZA_STREAM_MOVE_THRESHOLD * PLAZA_STREAM_MOVE_THRESHOLD;
export const PLAZA_VISIBILITY_RADIUS = 260;

interface PlazaZoneSlice {
  readonly start: number;
  readonly count: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

interface ManagedPlazaLayer {
  readonly mesh: InstancedMesh;
  readonly zones: readonly PlazaZoneSlice[];
  readonly srcMatrices: Float32Array;
  readonly srcUvShifts: Float32Array | null;
  readonly uvShiftAttr: InstancedBufferAttribute | null;
  readonly boundingBox: Box3;
  readonly boundingSphere: Sphere;
  readonly activeMask: Uint32Array;
  readonly nextMask: Uint32Array;
}

export class PlazaCraft {
  readonly placements: PlazaItemPlacement[] = [];
  readonly meshes: InstancedMesh[] = [];
  private readonly layers: ManagedPlazaLayer[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private lastStreamX = Infinity;
  private lastStreamZ = Infinity;

  constructor(
    root: Group,
    clearance: WorldClearanceIndex,
    signageAtlas: Texture,
    nightUniform: Node<'float'>,
    wetUniform: Node<'float'>,
    sharedNightMat: MeshStandardNodeMaterial,
  ) {
    const footways = clearance.world.roads.filter(
      (r) => !isDrivableRoad(r) && !r.tunnel && r.kind !== 'steps',
    );

    const placedPoints: { x: number; z: number }[] = [];
    const farFromOthers = (x: number, z: number, minGap: number): boolean => {
      for (const p of placedPoints) {
        if (Math.hypot(p.x - x, p.z - z) < minGap) return false;
      }
      return true;
    };

    const zoneCounts = new Map<string, number>();
    const zoneSteles = new Map<string, number>();

    const tryPlace = (
      zone: CampusAxisZone,
      kind: PlazaItemKind,
      x: number,
      z: number,
      yaw: number,
      minGap: number,
    ): boolean => {
      const count = zoneCounts.get(zone.id) ?? 0;
      if (count >= zone.maxItems) return false;
      if (!farFromOthers(x, z, minGap)) return false;

      const [hw, hd] = ITEM_FOOTPRINTS[kind];
      if (clearance.touchesOgeoriChamsariCorridor(x, z, hw, hd, yaw)) return false;
      if (clearance.boxInHole(x, z, hw, hd, yaw, 0.45)) return false;

      const minRoadEdge = clearance.boxRoadEdgeDistance(x, z, hw, hd, yaw);
      if (minRoadEdge < ROAD_SAFETY_MARGIN) return false;

      // Never overlap PLACE_BUILDING_IDS or any building footprint (keep >= 1.5m clearance)
      const minBldg = clearance.boxBuildingDistance(x, z, hw, hd, yaw);
      if (minBldg < 1.5) return false;

      const g = clearance.sampleOutdoorGround(x, z);
      if (!g) return false;

      const passage = clearance.estimateSidewalkPassage(x, z, hw, hd, yaw);
      if (passage < MIN_SIDEWALK_PASSAGE) return false;

      placedPoints.push({ x, z });
      zoneCounts.set(zone.id, count + 1);
      if (kind === 'wayfinding_stone') {
        zoneSteles.set(zone.id, (zoneSteles.get(zone.id) ?? 0) + 1);
      }

      this.placements.push({
        id: `plaza_${zone.id}_${kind}_${this.placements.length}`,
        zone: zone.id,
        kind,
        x,
        y: g.y,
        z,
        yaw,
        halfW: hw,
        halfD: hd,
        minRoadEdge,
        minBuildingDist: minBldg,
        sidewalkPassage: passage,
        atlasCell: kind === 'wayfinding_stone' ? zone.steleCell : ATLAS_CELLS.kuBanner,
      });
      return true;
    };

    // Walk along campus pedestrian footways in each core landmark axis and flank left/right edges
    for (const zone of CAMPUS_AXES) {
      let stepIdx = 0;
      for (const r of footways) {
        if ((zoneCounts.get(zone.id) ?? 0) >= zone.maxItems) break;
        for (let i = 1; i < r.points.length; i++) {
          if ((zoneCounts.get(zone.id) ?? 0) >= zone.maxItems) break;
          const a = r.points[i - 1]!;
          const b = r.points[i]!;
          const mx = (a.x + b.x) * 0.5;
          const mz = (a.z + b.z) * 0.5;
          if (mx < zone.minX || mx > zone.maxX || mz < zone.minZ || mz > zone.maxZ) continue;

          const segLen = Math.hypot(b.x - a.x, b.z - a.z);
          if (segLen < 2.2) continue;
          const tx = (b.x - a.x) / segLen;
          const tz = (b.z - a.z) / segLen;
          const nx = -tz;
          const nz = tx;
          const baseYaw = Math.atan2(-tz, tx);

          for (const side of [-1, 1] as const) {
            const offset = 2.65;
            const px = mx + nx * side * offset;
            const pz = mz + nz * side * offset;

            // Choose architectural element in ceremonial rhythm
            const steleCount = zoneSteles.get(zone.id) ?? 0;
            const h = hashString(`${zone.id}:${r.id}:${i}:${side}`);
            let kind: PlazaItemKind;
            if (steleCount < 2 && stepIdx % 5 === 0) {
              kind = 'wayfinding_stone';
            } else if (h < 0.34) {
              kind = 'granite_planter';
            } else if (h < 0.64) {
              kind = 'ku_banner';
            } else {
              kind = 'ground_light';
            }

            const facingYaw = kind === 'wayfinding_stone' ? Math.atan2(-nx * side, -nz * side) : baseYaw;
            tryPlace(zone, kind, px, pz, facingYaw, 6.2);
            stepIdx++;
          }
        }
      }
    }

    if (this.placements.length === 0) return;

    const planters = this.placements.filter((p) => p.kind === 'granite_planter');
    const steles = this.placements.filter((p) => p.kind === 'wayfinding_stone');
    const banners = this.placements.filter((p) => p.kind === 'ku_banner');
    const lights = this.placements.filter((p) => p.kind === 'ground_light');

    const colNode = attribute('aColour', 'vec3') as unknown as Node<'vec3'>;
    const srfNode = attribute('aSurface', 'vec3') as unknown as Node<'vec3'>;

    // 1. Granite & bronze solid material (shared by planters and light housings)
    const stoneMat = new MeshStandardNodeMaterial();
    stoneMat.name = 'landmark_craft plaza_stone';
    stoneMat.colorNode = colNode.mul(mix(float(1), float(0.72), wetUniform)) as never;
    stoneMat.roughnessNode = mix(srfNode.x, float(0.24), wetUniform.mul(0.7)) as never;
    stoneMat.metalnessNode = srfNode.y as never;
    stoneMat.emissiveNode = colNode.mul(srfNode.z).mul(mix(float(0.05), float(0.8), nightUniform)) as never;
    this.materials.push(stoneMat);

    // 2. Atlas-textured wayfinding stone material (per-instance UV shift)
    const steleMat = new MeshStandardNodeMaterial();
    steleMat.name = 'landmark_craft plaza_stele';
    const uvShift = attribute('aUvShift', 'vec2') as unknown as Node<'vec2'>;
    const steleTex = texture(signageAtlas, uv().add(uvShift)).rgb;
    const steleBase = colNode.mul(steleTex);
    steleMat.colorNode = steleBase.mul(mix(float(1), float(0.76), wetUniform)) as never;
    steleMat.roughnessNode = mix(srfNode.x, float(0.24), wetUniform.mul(0.65)) as never;
    steleMat.metalnessNode = srfNode.y as never;
    steleMat.emissiveNode = steleBase.mul(srfNode.z).mul(mix(float(0.04), float(1.2), nightUniform)) as never;
    this.materials.push(steleMat);

    // 3. Static-UV atlas material for KU crimson banners
    const bannerMat = new MeshStandardNodeMaterial();
    bannerMat.name = 'landmark_craft plaza_banner';
    const bannerTex = texture(signageAtlas, uv()).rgb;
    const bannerBase = colNode.mul(bannerTex);
    bannerMat.colorNode = bannerBase.mul(mix(float(1), float(0.78), wetUniform)) as never;
    bannerMat.roughnessNode = mix(srfNode.x, float(0.45), wetUniform.mul(0.5)) as never;
    bannerMat.metalnessNode = srfNode.y as never;
    this.materials.push(bannerMat);

    const mat4 = new Matrix4();
    const quat = new Quaternion();
    const pos = new Vector3();
    const scale = new Vector3(1, 1, 1);
    const up = new Vector3(0, 1, 0);
    const tmpBox = new Box3();

    const addInstanced = (
      name: string,
      geo: BufferGeometry,
      mat: Material,
      items: readonly PlazaItemPlacement[],
      castShadow: boolean,
      withUvShift = false,
    ): void => {
      if (items.length === 0) {
        geo.dispose();
        return;
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const geoBox = geo.boundingBox ?? new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
      this.geometries.push(geo);

      // Partition items by campus plaza axis zone for camera-distance zone visibility culling.
      const grouped = new Map<string, PlazaItemPlacement[]>();
      for (let i = 0; i < items.length; i++) {
        const p = items[i]!;
        let list = grouped.get(p.zone);
        if (!list) {
          list = [];
          grouped.set(p.zone, list);
        }
        list.push(p);
      }

      const total = items.length;
      const srcMatrices = new Float32Array(total * 16);
      const srcUvShifts = withUvShift ? new Float32Array(total * 2) : null;
      const zones: PlazaZoneSlice[] = [];

      let cursor = 0;
      let allMinX = Infinity, allMinY = Infinity, allMinZ = Infinity;
      let allMaxX = -Infinity, allMaxY = -Infinity, allMaxZ = -Infinity;

      for (const list of grouped.values()) {
        const start = cursor;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

        for (let j = 0; j < list.length; j++) {
          const p = list[j]!;
          pos.set(p.x, p.y, p.z);
          quat.setFromAxisAngle(up, p.yaw);
          mat4.compose(pos, quat, scale);
          srcMatrices.set(mat4.elements, cursor * 16);

          if (srcUvShifts) {
            const [du, dv] = atlasCellShift(p.atlasCell);
            srcUvShifts[cursor * 2] = du;
            srcUvShifts[cursor * 2 + 1] = dv;
          }

          tmpBox.copy(geoBox).applyMatrix4(mat4);
          if (tmpBox.min.x < minX) minX = tmpBox.min.x;
          if (tmpBox.min.y < minY) minY = tmpBox.min.y;
          if (tmpBox.min.z < minZ) minZ = tmpBox.min.z;
          if (tmpBox.max.x > maxX) maxX = tmpBox.max.x;
          if (tmpBox.max.y > maxY) maxY = tmpBox.max.y;
          if (tmpBox.max.z > maxZ) maxZ = tmpBox.max.z;
          cursor++;
        }

        if (minX < allMinX) allMinX = minX;
        if (minY < allMinY) allMinY = minY;
        if (minZ < allMinZ) allMinZ = minZ;
        if (maxX > allMaxX) allMaxX = maxX;
        if (maxY > allMaxY) allMaxY = maxY;
        if (maxZ > allMaxZ) allMaxZ = maxZ;

        zones.push({ start, count: list.length, minX, minY, minZ, maxX, maxY, maxZ });
      }

      let uvShiftAttr: InstancedBufferAttribute | null = null;
      if (srcUvShifts) {
        uvShiftAttr = new InstancedBufferAttribute(new Float32Array(srcUvShifts), 2);
        geo.setAttribute('aUvShift', uvShiftAttr);
      }

      const mesh = new InstancedMesh(geo, mat, total);
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      (mesh.instanceMatrix.array as Float32Array).set(srcMatrices);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.count = total;

      const boundingBox = new Box3(
        new Vector3(allMinX, allMinY, allMinZ),
        new Vector3(allMaxX, allMaxY, allMaxZ),
      );
      const boundingSphere = boundingBox.getBoundingSphere(new Sphere());
      mesh.boundingBox = boundingBox;
      mesh.boundingSphere = boundingSphere;

      const maskWords = Math.max(1, Math.ceil(zones.length / 32));
      const activeMask = new Uint32Array(maskWords);
      for (let zi = 0; zi < zones.length; zi++) {
        activeMask[zi >>> 5]! |= 1 << (zi & 31);
      }
      const nextMask = new Uint32Array(maskWords);

      root.add(mesh);
      this.meshes.push(mesh);
      this.layers.push({
        mesh,
        zones,
        srcMatrices,
        srcUvShifts,
        uvShiftAttr,
        boundingBox,
        boundingSphere,
        activeMask,
        nextMask,
      });
    };

    addInstanced('landmark_craft plaza_granite_planters', buildGranitePlanterGeometry(), stoneMat, planters, true);
    addInstanced('landmark_craft plaza_wayfinding_stones', buildWayfindingStoneGeometry(), steleMat, steles, true, true);
    addInstanced('landmark_craft plaza_ku_banners', buildKuBannerGeometry(), bannerMat, banners, true);
    addInstanced('landmark_craft plaza_light_housings', buildLightHousingGeometry(), stoneMat, lights, true);
    addInstanced('landmark_craft plaza_night_glow', buildNightGlowGeometry(), sharedNightMat, lights, false);
  }

  /**
   * Camera-distance campus axis zone visibility optimization. Compacts only nearby plaza zones
   * and updates boundingBox/boundingSphere in-place for frustum culling.
   */
  updateStream(camX: number, camZ: number, force = false): void {
    if (this.layers.length === 0) return;
    const dxMove = camX - this.lastStreamX;
    const dzMove = camZ - this.lastStreamZ;
    if (!force && dxMove * dxMove + dzMove * dzMove < PLAZA_STREAM_MOVE_THRESHOLD_SQ) return;

    this.lastStreamX = camX;
    this.lastStreamZ = camZ;

    const maxD2 = PLAZA_VISIBILITY_RADIUS * PLAZA_VISIBILITY_RADIUS;
    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li]!;
      const zones = layer.zones;
      const nextMask = layer.nextMask;
      nextMask.fill(0);

      for (let zi = 0; zi < zones.length; zi++) {
        const z = zones[zi]!;
        const dx = camX < z.minX ? z.minX - camX : camX > z.maxX ? camX - z.maxX : 0;
        const dz = camZ < z.minZ ? z.minZ - camZ : camZ > z.maxZ ? camZ - z.maxZ : 0;
        if (dx * dx + dz * dz <= maxD2) {
          nextMask[zi >>> 5]! |= 1 << (zi & 31);
        }
      }

      let changed = false;
      for (let wi = 0; wi < nextMask.length; wi++) {
        if (nextMask[wi] !== layer.activeMask[wi]) {
          changed = true;
          break;
        }
      }
      if (!changed) continue;

      layer.activeMask.set(nextMask);

      const dstMat = layer.mesh.instanceMatrix.array as Float32Array;
      const srcMat = layer.srcMatrices;
      const srcUv = layer.srcUvShifts;
      const dstUv = layer.uvShiftAttr ? (layer.uvShiftAttr.array as Float32Array) : null;

      let count = 0;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (let zi = 0; zi < zones.length; zi++) {
        if ((nextMask[zi >>> 5]! & (1 << (zi & 31))) === 0) continue;
        const z = zones[zi]!;
        dstMat.set(srcMat.subarray(z.start * 16, (z.start + z.count) * 16), count * 16);
        if (dstUv && srcUv) {
          dstUv.set(srcUv.subarray(z.start * 2, (z.start + z.count) * 2), count * 2);
        }
        if (z.minX < minX) minX = z.minX;
        if (z.minY < minY) minY = z.minY;
        if (z.minZ < minZ) minZ = z.minZ;
        if (z.maxX > maxX) maxX = z.maxX;
        if (z.maxY > maxY) maxY = z.maxY;
        if (z.maxZ > maxZ) maxZ = z.maxZ;
        count += z.count;
      }

      layer.mesh.count = count;
      layer.mesh.visible = count > 0;
      if (count > 0) {
        layer.boundingBox.min.set(minX, minY, minZ);
        layer.boundingBox.max.set(maxX, maxY, maxZ);
        layer.boundingBox.getBoundingSphere(layer.boundingSphere);
        layer.mesh.instanceMatrix.needsUpdate = true;
        if (layer.uvShiftAttr) layer.uvShiftAttr.needsUpdate = true;
      }
    }
  }

  /** Currently active visible instance count across all plaza craft meshes. */
  visibleInstances(): number {
    let total = 0;
    for (const m of this.meshes) {
      if (m.visible) total += m.count;
    }
    return total;
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose();
    }
    for (const g of this.geometries) g.dispose();
    for (const mat of this.materials) mat.dispose();
    this.meshes.length = 0;
    this.layers.length = 0;
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
