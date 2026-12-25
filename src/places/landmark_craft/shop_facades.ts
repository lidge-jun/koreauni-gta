/**
 * Korean university-town commercial building facade & rooftop architectural detail layer
 * for Chamsari-gil, Anam Ogeori, Korea Univ. Front, and Beophu districts.
 *
 * Strictly attaches flush to non-campus city building walls (0.08..0.92m protrusion)
 * and inside rooftop footprints with ZERO physics colliders, enforcing:
 *   - roadEdge >= 1.2m on every corner
 *   - 0 encroachment in Anam Ogeori -> Chamsari entrance box (-425..-395, 570..620)
 *   - >= 1.8m unobstructed pedestrian sidewalk passage
 *
 * Draw calls: 7 InstancedMeshes total:
 *   1. shop_awnings         (1st-floor sloped awnings, striped/solid 5-color Korean palette)
 *   2. shop_awning_lights   (warm under-awning nighttime downlight emissive strip)
 *   3. shop_window_railings (2nd-4th floor stainless fall-protection window railings)
 *   4. shop_ac_units        (wall-mounted AC condenser + L-brackets + vertical pipe)
 *   5. shop_sign_brackets   (upper-floor projecting vertical sign steel L-brackets)
 *   6. shop_roof_parapets   (rooftop steel parapet frame + HVAC duct/antenna)
 *   7. shop_roof_tanks      (Korean cylindrical stainless-steel rooftop water tank)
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
  PLACE_BUILDING_ID_SET,
  ROAD_SAFETY_MARGIN,
  WorldClearanceIndex,
  hashString,
  pointInRing,
} from './clearance.ts';
import type { BuildingFootprint } from './clearance.ts';
import { CraftBuilder, hexRgb } from './geometry.ts';
import type { Rgb } from './geometry.ts';

export type CommercialDistrict = 'chamsari' | 'anam_ogeori' | 'godae_front' | 'beophu';
export type ShopDetailKind =
  | 'awning'
  | 'window_railing'
  | 'ac_unit'
  | 'sign_bracket'
  | 'roof_parapet'
  | 'roof_tank';

export interface ShopFacadePlacement {
  readonly id: string;
  readonly district: CommercialDistrict;
  readonly buildingId: string;
  readonly kind: ShopDetailKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly yaw: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly protrusion: number;
  readonly minRoadEdge: number;
  readonly sidewalkPassage: number;
  readonly tintIndex: number;
}

interface DistrictBox {
  readonly id: CommercialDistrict;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const COMMERCIAL_DISTRICTS: readonly DistrictBox[] = [
  { id: 'chamsari', minX: -480, maxX: -340, minZ: 230, maxZ: 570 },
  { id: 'anam_ogeori', minX: -480, maxX: -320, minZ: 570, maxZ: 740 },
  { id: 'godae_front', minX: -120, maxX: 250, minZ: -280, maxZ: 140 },
  { id: 'beophu', minX: -340, maxX: -20, minZ: -540, maxZ: -330 },
];

/** Authentic Korean shopfront awning palette: deep green, crimson, navy, warm beige, terracotta. */
export const AWNING_PALETTE: readonly Rgb[] = [
  hexRgb(0x1e4d38), // deep green
  hexRgb(0x862633), // KU crimson
  hexRgb(0x1d3354), // deep navy
  hexRgb(0xcbb799), // warm beige
  hexRgb(0xb55239), // terracotta
];

const DARK_METAL = hexRgb(0x282d33);
const STAINLESS = hexRgb(0xcbd3dc);
const AC_BODY = hexRgb(0xe2dfd7);
const AC_GRILLE = hexRgb(0x3a3f46);
const PIPE_PVC = hexRgb(0xd4d0c7);
const DUCT_GALV = hexRgb(0x9ca4ad);
const TANK_STEEL = hexRgb(0xd5dce3);
const WARM_DOWNLIGHT = hexRgb(0xffd084);
const WHITE = hexRgb(0xffffff);

const FABRIC_LOOK = [0.82, 0.02, 0] as const;
const METAL_LOOK = [0.42, 0.62, 0] as const;
const STAINLESS_LOOK = [0.22, 0.86, 0] as const;
const AC_LOOK = [0.58, 0.25, 0] as const;
const LIGHT_LOOK = [0.2, 0.05, 1.0] as const;

const MAX_AWNINGS = 420;
const MAX_RAILINGS = 480;
const MAX_AC_UNITS = 360;
const MAX_SIGN_BRACKETS = 260;
const MAX_ROOF_PARAPETS = 340;
const MAX_ROOF_TANKS = 220;

const SHOP_ZONE_CELL_SIZE = 120;
const SHOP_STREAM_MOVE_THRESHOLD = 16;
const SHOP_STREAM_MOVE_THRESHOLD_SQ = SHOP_STREAM_MOVE_THRESHOLD * SHOP_STREAM_MOVE_THRESHOLD;
export const SHOP_DETAIL_VISIBILITY_RADIUS = 260;
export const SHOP_ROOF_VISIBILITY_RADIUS = 340;

interface ShopZoneSlice {
  readonly start: number;
  readonly count: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

interface ManagedShopLayer {
  readonly mesh: InstancedMesh;
  readonly zones: readonly ShopZoneSlice[];
  readonly srcMatrices: Float32Array;
  readonly srcTints: Float32Array | null;
  readonly tintAttr: InstancedBufferAttribute | null;
  readonly boundingBox: Box3;
  readonly boundingSphere: Sphere;
  readonly activeMask: Uint32Array;
  readonly nextMask: Uint32Array;
  readonly maxDistance: number;
}

/**
 * 1st-floor sloped commercial awning (unit width = 1.0 along X, wall at z = 0, protrudes +Z = 0..0.82m).
 * Local origin sits at wall mounting line (y = 0 is bottom of valance).
 */
function buildAwningGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  const fullUv = [0, 0, 1, 1] as const;
  // Wall mounting steel bar
  b.box(-0.5, 0.42, 0, 0.5, 0.50, 0.06, DARK_METAL, METAL_LOOK);
  // Sloped fabric canopy body (z = 0.04..0.82, drops from y=0.49 to y=0.14)
  b.slopedBox(-0.5, 0.5, 0.04, 0.82, 0.43, 0.50, 0.12, 0.19, WHITE, FABRIC_LOOK, fullUv);
  // Front vertical valance skirt flap
  b.box(-0.5, 0.0, 0.78, 0.5, 0.14, 0.82, WHITE, FABRIC_LOOK, {
    frontUv: [0, 0.82, 1, 1],
    backUv: [0, 0.82, 1, 1],
  });
  // Left & right dark metal folding support arms underneath
  for (const sx of [-0.46, 0.46]) {
    b.box(sx - 0.015, 0.08, 0.02, sx + 0.015, 0.14, 0.74, DARK_METAL, METAL_LOOK);
  }
  return b.finish();
}

/** Warm nighttime downlight strip tucked under the awning (wall at z = 0, protrudes +Z = 0.10..0.24m). */
function buildAwningLightGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  b.box(-0.42, 0.02, 0.10, 0.42, 0.07, 0.22, WARM_DOWNLIGHT, LIGHT_LOOK);
  return b.finish();
}

/** 2nd-4th floor stainless steel window fall-protection railing (unit width = 1.0 along X, protrudes +Z = 0..0.16m). */
function buildWindowRailingGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Horizontal top & bottom stainless bars
  b.box(-0.5, 0.58, 0.11, 0.5, 0.62, 0.15, STAINLESS, STAINLESS_LOOK);
  b.box(-0.5, 0.08, 0.11, 0.5, 0.12, 0.15, STAINLESS, STAINLESS_LOOK);
  // Vertical balusters
  for (const bx of [-0.46, -0.23, 0, 0.23, 0.46]) {
    b.box(bx - 0.012, 0.08, 0.115, bx + 0.012, 0.60, 0.145, STAINLESS, STAINLESS_LOOK);
  }
  // Wall standoff mounting brackets back to z = 0
  for (const bx of [-0.46, 0.46]) {
    b.box(bx - 0.016, 0.57, 0, bx + 0.016, 0.61, 0.12, STAINLESS, STAINLESS_LOOK);
    b.box(bx - 0.016, 0.09, 0, bx + 0.016, 0.13, 0.12, STAINLESS, STAINLESS_LOOK);
  }
  return b.finish();
}

/** Wall-mounted exterior Korean AC condenser unit + steel L-brackets + vertical refrigerant pipe (protrudes +Z = 0..0.44m). */
function buildAcUnitGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Steel L-bracket arms bolted to wall
  for (const sx of [-0.30, 0.30]) {
    b.box(sx - 0.02, -0.06, 0, sx + 0.02, 0.0, 0.42, DARK_METAL, METAL_LOOK);
    b.box(sx - 0.02, -0.34, 0, sx + 0.02, 0.0, 0.04, DARK_METAL, METAL_LOOK);
  }
  // AC condenser sheet-metal housing
  b.box(-0.40, 0.0, 0.08, 0.40, 0.58, 0.42, AC_BODY, AC_LOOK);
  // Dark louvered fan grille recess on front face
  b.box(-0.28, 0.08, 0.415, 0.14, 0.50, 0.435, AC_GRILLE, METAL_LOOK);
  // Vertical refrigerant PVC conduit pipe running beside the unit flush against wall
  b.cylinder(0.47, 0.08, -0.90, 0.65, 0.032, 0.032, 8, PIPE_PVC, AC_LOOK, true, true);
  b.box(0.39, 0.16, 0.07, 0.48, 0.22, 0.14, PIPE_PVC, AC_LOOK);
  return b.finish();
}

/** Upper-floor projecting vertical sign steel L-bracket + slim structural frame (protrudes +Z = 0..0.68m). */
function buildSignBracketGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Wall mounting plates
  b.box(-0.08, -0.08, 0, 0.08, 0.12, 0.04, DARK_METAL, METAL_LOOK);
  b.box(-0.08, 1.48, 0, 0.08, 1.68, 0.04, DARK_METAL, METAL_LOOK);
  // Top & bottom projecting steel cantilever arms
  b.box(-0.03, 0.0, 0.03, 0.03, 0.06, 0.68, DARK_METAL, METAL_LOOK);
  b.box(-0.03, 1.54, 0.03, 0.03, 1.60, 0.68, DARK_METAL, METAL_LOOK);
  // Outer vertical steel brace rod & slim support frame
  b.box(-0.03, 0.0, 0.62, 0.03, 1.60, 0.68, DARK_METAL, METAL_LOOK);
  b.box(-0.025, 0.06, 0.16, 0.025, 1.54, 0.20, DARK_METAL, METAL_LOOK);
  return b.finish();
}

/** Rooftop steel parapet frame + galvanized ventilation duct & antenna mast (unit roof edge module). */
function buildRoofParapetGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Steel rooftop safety parapet rail frame (2.4m wide × 0.88m tall)
  b.box(-1.2, 0.82, -0.04, 1.2, 0.88, 0.04, DARK_METAL, METAL_LOOK);
  b.box(-1.2, 0.42, -0.03, 1.2, 0.47, 0.03, DARK_METAL, METAL_LOOK);
  for (const px of [-1.16, 0, 1.16]) {
    b.box(px - 0.03, 0, -0.03, px + 0.03, 0.86, 0.03, DARK_METAL, METAL_LOOK);
  }
  // Galvanized rooftop HVAC duct box tucked just behind the parapet (-Z = inward)
  b.box(-0.68, 0, -0.78, 0.24, 0.62, -0.22, DUCT_GALV, METAL_LOOK);
  b.box(-0.62, 0.62, -0.70, -0.24, 0.96, -0.32, DUCT_GALV, METAL_LOOK);
  // Slim TV / telecom rooftop antenna mast
  b.cylinder(0.86, -0.35, 0, 1.95, 0.022, 0.015, 6, STAINLESS, STAINLESS_LOOK, true, false);
  b.box(0.56, 1.68, -0.37, 1.16, 1.72, -0.33, STAINLESS, STAINLESS_LOOK);
  b.box(0.66, 1.44, -0.37, 1.06, 1.48, -0.33, STAINLESS, STAINLESS_LOOK);
  return b.finish();
}

/** Iconic Korean cylindrical stainless-steel rooftop water tank on steel tripod/quad stand. */
function buildRoofTankGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // 4 steel support legs + ring cradle (y = 0..0.46)
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.46, 0.46]) {
      b.box(sx - 0.04, 0, sz - 0.04, sx + 0.04, 0.48, sz + 0.04, DARK_METAL, METAL_LOOK);
    }
  }
  b.box(-0.50, 0.42, -0.50, 0.50, 0.48, 0.50, DARK_METAL, METAL_LOOK);
  // Ribbed cylindrical stainless tank body (radius 0.62m, y = 0.48..1.88)
  b.cylinder(0, 0, 0.48, 1.88, 0.62, 0.62, 14, TANK_STEEL, STAINLESS_LOOK, false, true);
  // Horizontal reinforcement ribs
  b.cylinder(0, 0, 0.88, 0.93, 0.645, 0.645, 14, STAINLESS, STAINLESS_LOOK, true, true);
  b.cylinder(0, 0, 1.38, 1.43, 0.645, 0.645, 14, STAINLESS, STAINLESS_LOOK, true, true);
  // Conical stainless tank lid + top inspection hatch
  b.cylinder(0, 0, 1.88, 2.16, 0.63, 0.14, 14, TANK_STEEL, STAINLESS_LOOK, true, false);
  b.cylinder(0.22, 0.12, 1.98, 2.14, 0.13, 0.13, 8, STAINLESS, STAINLESS_LOOK, true, false);
  return b.finish();
}

function classifyDistrict(cx: number, cz: number): CommercialDistrict | null {
  for (const d of COMMERCIAL_DISTRICTS) {
    if (cx >= d.minX && cx <= d.maxX && cz >= d.minZ && cz <= d.maxZ) return d.id;
  }
  return null;
}

export class ShopFacadesCraft {
  readonly placements: ShopFacadePlacement[] = [];
  readonly meshes: InstancedMesh[] = [];
  private readonly layers: ManagedShopLayer[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private lastStreamX = Infinity;
  private lastStreamZ = Infinity;

  constructor(
    root: Group,
    clearance: WorldClearanceIndex,
    awningTex: Texture,
    nightUniform: Node<'float'>,
    wetUniform: Node<'float'>,
    sharedNightMat: MeshStandardNodeMaterial,
  ) {
    const awnings: ShopFacadePlacement[] = [];
    const railings: ShopFacadePlacement[] = [];
    const acUnits: ShopFacadePlacement[] = [];
    const signBrackets: ShopFacadePlacement[] = [];
    const roofParapets: ShopFacadePlacement[] = [];
    const roofTanks: ShopFacadePlacement[] = [];

    const checkWallAttachment = (
      fp: BuildingFootprint,
      wallX: number,
      wallZ: number,
      nx: number,
      nz: number,
      yaw: number,
      halfW: number,
      protrusion: number,
    ): { cx: number; cz: number; minRoadEdge: number; passage: number } | null => {
      const halfD = protrusion * 0.5;
      const cx = wallX + nx * halfD;
      const cz = wallZ + nz * halfD;

      // 1. Absolute exclusion of Anam Ogeori -> Chamsari roadway corridor box
      if (clearance.touchesOgeoriChamsariCorridor(cx, cz, halfW, halfD, yaw)) return null;

      // 2. Every single corner must have >= 1.2m clearance from any drivable roadway kerb
      const minRoadEdge = clearance.boxRoadEdgeDistance(cx, cz, halfW, halfD, yaw);
      if (minRoadEdge < ROAD_SAFETY_MARGIN) return null;

      // 3. Must preserve >= 1.8m unobstructed pedestrian corridor in front of the protrusion
      // Check free space straight outward from the outer tip of the protrusion toward kerb / opposite building
      const outerX = wallX + nx * protrusion;
      const outerZ = wallZ + nz * protrusion;
      const outerRoadEdge = clearance.roadEdgeDistance(outerX, outerZ);
      const outerOtherBldg = clearance.buildingDistance(outerX, outerZ, 8, fp.info.id);
      if (outerOtherBldg < MIN_SIDEWALK_PASSAGE) return null;
      // If facing a road within 18m, verify at least 1.8m clear corridor remains between outer edge and kerb
      if (outerRoadEdge < 18 && outerRoadEdge < MIN_SIDEWALK_PASSAGE) return null;

      if (clearance.boxInHole(cx, cz, halfW, halfD, yaw, 0.15)) return null;

      const passage = Math.min(outerOtherBldg, outerRoadEdge);
      return { cx, cz, minRoadEdge, passage };
    };

    for (const fp of clearance.footprints) {
      const b = fp.info;
      if (b.owner !== 'city') continue;
      if (PLACE_BUILDING_ID_SET.has(b.id)) continue;
      if (b.area < 28) continue;

      const district = classifyDistrict(fp.cx, fp.cz);
      if (!district) continue;
      if (clearance.onCampus(fp.cx, fp.cz)) continue;

      const wallHeight = b.roofY - b.topGroundY;
      if (!Number.isFinite(wallHeight) || wallHeight < 3.4) continue;

      const bSeed = hashString(`shop:${b.id}`);
      const ring = fp.ring;

      // --- 1. Street-facing facade walls ---
      let facadesOnBuilding = 0;
      for (let i = 0; i < ring.length; i++) {
        const p0 = ring[i]!;
        const p1 = ring[(i + 1) % ring.length]!;
        const dx = p1[0] - p0[0];
        const dz = p1[1] - p0[1];
        const edgeLen = Math.hypot(dx, dz);
        if (edgeLen < 3.4) continue;

        const tx = dx / edgeLen;
        const tz = dz / edgeLen;
        // Outward normal test
        let nx = tz;
        let nz = -tx;
        const mx = (p0[0] + p1[0]) * 0.5;
        const mz = (p0[1] + p1[1]) * 0.5;
        if (pointInRing(mx + nx * 0.18, mz + nz * 0.18, ring)) {
          nx = -nx;
          nz = -nz;
        }

        // Only dress facades facing near streets (<= 18m from drivable road)
        const wallRoad = clearance.roadEdgeDistance(mx + nx * 0.2, mz + nz * 0.2, 24);
        if (wallRoad > 18 || wallRoad < ROAD_SAFETY_MARGIN) continue;

        const groundHit = clearance.sampleOutdoorGround(mx + nx * 0.35, mz + nz * 0.35);
        if (!groundHit) continue;
        const groundY = groundHit.y;
        const localHeight = b.roofY - groundY;
        if (localHeight < 3.4) continue;

        // Local +Z faces outward along (nx, nz), +X runs along wall tangent
        const yaw = Math.atan2(nx, nz);
        const edgeSeed = hashString(`edge:${b.id}:${i}`);
        facadesOnBuilding++;
        if (facadesOnBuilding > 2) break;

        // A. 1st-floor commercial awning (protrusion = 0.82m, y = groundY + 2.68m)
        if (awnings.length < MAX_AWNINGS && localHeight >= 3.6) {
          const awningW = Math.min(3.6, Math.max(2.2, edgeLen - 1.1));
          const ok = checkWallAttachment(fp, mx, mz, nx, nz, yaw, awningW * 0.5, 0.82);
          if (ok) {
            const tintIndex = Math.floor(edgeSeed * AWNING_PALETTE.length) % AWNING_PALETTE.length;
            const item: ShopFacadePlacement = {
              id: `awning_${b.id}_${i}`,
              district,
              buildingId: b.id,
              kind: 'awning',
              x: mx,
              y: groundY + 2.68,
              z: mz,
              centerX: ok.cx,
              centerZ: ok.cz,
              yaw,
              scaleX: awningW,
              scaleY: 1,
              scaleZ: 1,
              halfW: awningW * 0.5,
              halfD: 0.41,
              protrusion: 0.82,
              minRoadEdge: ok.minRoadEdge,
              sidewalkPassage: ok.passage,
              tintIndex,
            };
            awnings.push(item);
            this.placements.push(item);
          }
        }

        // B. 2nd-4th floor stainless window fall-protection railings (protrusion = 0.16m)
        if (railings.length < MAX_RAILINGS && localHeight >= 6.4) {
          const railW = Math.min(2.6, Math.max(1.5, edgeLen * 0.42));
          const maxFloors = Math.min(3, Math.floor((localHeight - 3.6) / 3.0));
          for (let fl = 0; fl < maxFloors; fl++) {
            if (railings.length >= MAX_RAILINGS) break;
            const ry = groundY + 4.05 + fl * 3.0;
            if (ry + 0.9 > b.roofY) break;
            const ok = checkWallAttachment(fp, mx, mz, nx, nz, yaw, railW * 0.5, 0.16);
            if (!ok) break;
            const item: ShopFacadePlacement = {
              id: `railing_${b.id}_${i}_f${fl + 2}`,
              district,
              buildingId: b.id,
              kind: 'window_railing',
              x: mx,
              y: ry,
              z: mz,
              centerX: ok.cx,
              centerZ: ok.cz,
              yaw,
              scaleX: railW,
              scaleY: 1,
              scaleZ: 1,
              halfW: railW * 0.5,
              halfD: 0.08,
              protrusion: 0.16,
              minRoadEdge: ok.minRoadEdge,
              sidewalkPassage: ok.passage,
              tintIndex: 0,
            };
            railings.push(item);
            this.placements.push(item);
          }
        }

        // C. Wall-mounted exterior AC condenser unit + bracket + vertical pipe (protrusion = 0.44m)
        if (acUnits.length < MAX_AC_UNITS && localHeight >= 6.2 && edgeLen >= 4.4 && edgeSeed < 0.78) {
          const sideOff = (edgeLen * 0.32) * (edgeSeed < 0.39 ? -1 : 1);
          const ax = mx + tx * sideOff;
          const az = mz + tz * sideOff;
          const ok = checkWallAttachment(fp, ax, az, nx, nz, yaw, 0.52, 0.44);
          if (ok) {
            const item: ShopFacadePlacement = {
              id: `ac_${b.id}_${i}`,
              district,
              buildingId: b.id,
              kind: 'ac_unit',
              x: ax,
              y: groundY + 3.85,
              z: az,
              centerX: ok.cx,
              centerZ: ok.cz,
              yaw,
              scaleX: 1,
              scaleY: 1,
              scaleZ: 1,
              halfW: 0.52,
              halfD: 0.22,
              protrusion: 0.44,
              minRoadEdge: ok.minRoadEdge,
              sidewalkPassage: ok.passage,
              tintIndex: 0,
            };
            acUnits.push(item);
            this.placements.push(item);
          }
        }

        // D. Upper-floor projecting vertical sign support bracket (protrusion = 0.68m)
        if (signBrackets.length < MAX_SIGN_BRACKETS && localHeight >= 6.8 && edgeLen >= 4.6 && edgeSeed > 0.35) {
          const cornerOff = (edgeLen * 0.38) * (edgeSeed > 0.68 ? 1 : -1);
          const sx = mx + tx * cornerOff;
          const sz = mz + tz * cornerOff;
          const ok = checkWallAttachment(fp, sx, sz, nx, nz, yaw, 0.14, 0.68);
          if (ok) {
            const item: ShopFacadePlacement = {
              id: `sign_bracket_${b.id}_${i}`,
              district,
              buildingId: b.id,
              kind: 'sign_bracket',
              x: sx,
              y: groundY + 4.35,
              z: sz,
              centerX: ok.cx,
              centerZ: ok.cz,
              yaw,
              scaleX: 1,
              scaleY: 1,
              scaleZ: 1,
              halfW: 0.14,
              halfD: 0.34,
              protrusion: 0.68,
              minRoadEdge: ok.minRoadEdge,
              sidewalkPassage: ok.passage,
              tintIndex: 0,
            };
            signBrackets.push(item);
            this.placements.push(item);
          }
        }
      }

      // --- 2. Rooftop architectural finishes (strictly inside roof footprint at y = roofY) ---
      if (wallHeight >= 5.5 && b.area >= 48) {
        // Rooftop steel parapet + HVAC duct/antenna centered near roof interior
        if (roofParapets.length < MAX_ROOF_PARAPETS) {
          const rx = fp.cx;
          const rz = fp.cz;
          const roofYaw = bSeed * Math.PI * 2;
          if (
            pointInRing(rx, rz, ring) &&
            !clearance.touchesOgeoriChamsariCorridor(rx, rz, 1.25, 0.85, roofYaw) &&
            clearance.boxRoadEdgeDistance(rx, rz, 1.25, 0.85, roofYaw) >= ROAD_SAFETY_MARGIN
          ) {
            const minRoadEdge = clearance.boxRoadEdgeDistance(rx, rz, 1.25, 0.85, roofYaw);
            const item: ShopFacadePlacement = {
              id: `roof_parapet_${b.id}`,
              district,
              buildingId: b.id,
              kind: 'roof_parapet',
              x: rx,
              y: b.roofY,
              z: rz,
              centerX: rx,
              centerZ: rz,
              yaw: roofYaw,
              scaleX: 1,
              scaleY: 1,
              scaleZ: 1,
              halfW: 1.25,
              halfD: 0.85,
              protrusion: 0,
              minRoadEdge,
              sidewalkPassage: 4.0,
              tintIndex: 0,
            };
            roofParapets.push(item);
            this.placements.push(item);
          }
        }

        // Cylindrical stainless rooftop water tank placed at an inset corner inside roof polygon
        if (roofTanks.length < MAX_ROOF_TANKS && b.area >= 65 && bSeed < 0.72) {
          const v0 = ring[0]!;
          // Pull 35% from first vertex toward centroid so it stays cleanly inset on roof corner
          const tx = v0[0] + (fp.cx - v0[0]) * 0.42;
          const tz = v0[1] + (fp.cz - v0[1]) * 0.42;
          const tankYaw = bSeed * Math.PI * 2;
          if (
            pointInRing(tx, tz, ring) &&
            Math.hypot(tx - fp.cx, tz - fp.cz) >= 1.5 &&
            !clearance.touchesOgeoriChamsariCorridor(tx, tz, 0.68, 0.68, tankYaw) &&
            clearance.boxRoadEdgeDistance(tx, tz, 0.68, 0.68, tankYaw) >= ROAD_SAFETY_MARGIN
          ) {
            const minRoadEdge = clearance.boxRoadEdgeDistance(tx, tz, 0.68, 0.68, tankYaw);
            const item: ShopFacadePlacement = {
              id: `roof_tank_${b.id}`,
              district,
              buildingId: b.id,
              kind: 'roof_tank',
              x: tx,
              y: b.roofY,
              z: tz,
              centerX: tx,
              centerZ: tz,
              yaw: tankYaw,
              scaleX: 1,
              scaleY: 1,
              scaleZ: 1,
              halfW: 0.68,
              halfD: 0.68,
              protrusion: 0,
              minRoadEdge,
              sidewalkPassage: 4.0,
              tintIndex: 0,
            };
            roofTanks.push(item);
            this.placements.push(item);
          }
        }
      }
    }

    if (this.placements.length === 0) return;

    const colNode = attribute('aColour', 'vec3') as unknown as Node<'vec3'>;
    const srfNode = attribute('aSurface', 'vec3') as unknown as Node<'vec3'>;

    // 1. Striped fabric awning material (per-instance aTint * awning stripe texture)
    const awningMat = new MeshStandardNodeMaterial();
    awningMat.name = 'landmark_craft shop_awning';
    const tintNode = attribute('aTint', 'vec3') as unknown as Node<'vec3'>;
    const stripeTex = texture(awningTex, uv()).rgb;
    awningMat.colorNode = colNode.mul(tintNode).mul(stripeTex).mul(mix(float(1), float(0.68), wetUniform)) as never;
    awningMat.roughnessNode = mix(srfNode.x, float(0.36), wetUniform.mul(0.6)) as never;
    awningMat.metalnessNode = srfNode.y as never;
    this.materials.push(awningMat);

    // 2. Shared metallic/architectural solid material for railings, AC units, brackets, parapets, tanks
    const metalMat = new MeshStandardNodeMaterial();
    metalMat.name = 'landmark_craft shop_metal';
    metalMat.colorNode = colNode.mul(mix(float(1), float(0.75), wetUniform)) as never;
    metalMat.roughnessNode = mix(srfNode.x, float(0.20), wetUniform.mul(0.7)) as never;
    metalMat.metalnessNode = srfNode.y as never;
    this.materials.push(metalMat);

    const mat4 = new Matrix4();
    const quat = new Quaternion();
    const pos = new Vector3();
    const scale = new Vector3();
    const up = new Vector3(0, 1, 0);
    const tmpBox = new Box3();

    const addInstanced = (
      name: string,
      geo: BufferGeometry,
      mat: Material,
      items: readonly ShopFacadePlacement[],
      castShadow: boolean,
      maxDistance: number,
      withTint = false,
    ): void => {
      if (items.length === 0) {
        geo.dispose();
        return;
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const geoBox = geo.boundingBox ?? new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
      this.geometries.push(geo);

      // Partition items into spatial district cells so updateStream culls distant commercial zones cleanly.
      const grouped = new Map<string, ShopFacadePlacement[]>();
      for (let i = 0; i < items.length; i++) {
        const p = items[i]!;
        const cx = Math.floor(p.centerX / SHOP_ZONE_CELL_SIZE);
        const cz = Math.floor(p.centerZ / SHOP_ZONE_CELL_SIZE);
        const key = `${p.district}:${cx}:${cz}`;
        let list = grouped.get(key);
        if (!list) {
          list = [];
          grouped.set(key, list);
        }
        list.push(p);
      }

      const total = items.length;
      const srcMatrices = new Float32Array(total * 16);
      const srcTints = withTint ? new Float32Array(total * 3) : null;
      const zones: ShopZoneSlice[] = [];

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
          scale.set(p.scaleX, p.scaleY, p.scaleZ);
          mat4.compose(pos, quat, scale);
          srcMatrices.set(mat4.elements, cursor * 16);

          if (srcTints) {
            const rgb = AWNING_PALETTE[p.tintIndex % AWNING_PALETTE.length]!;
            srcTints[cursor * 3] = rgb[0];
            srcTints[cursor * 3 + 1] = rgb[1];
            srcTints[cursor * 3 + 2] = rgb[2];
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

      let tintAttr: InstancedBufferAttribute | null = null;
      if (srcTints) {
        tintAttr = new InstancedBufferAttribute(new Float32Array(srcTints), 3);
        geo.setAttribute('aTint', tintAttr);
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
        srcTints,
        tintAttr,
        boundingBox,
        boundingSphere,
        activeMask,
        nextMask,
        maxDistance,
      });
    };

    if (awnings.length > 0) {
      addInstanced(
        'landmark_craft shop_awnings',
        buildAwningGeometry(),
        awningMat,
        awnings,
        false,
        SHOP_DETAIL_VISIBILITY_RADIUS,
        true,
      );
      addInstanced(
        'landmark_craft shop_awning_lights',
        buildAwningLightGeometry(),
        sharedNightMat,
        awnings,
        false,
        SHOP_DETAIL_VISIBILITY_RADIUS,
      );
    }

    addInstanced('landmark_craft shop_window_railings', buildWindowRailingGeometry(), metalMat, railings, false, SHOP_DETAIL_VISIBILITY_RADIUS);
    addInstanced('landmark_craft shop_ac_units', buildAcUnitGeometry(), metalMat, acUnits, false, SHOP_DETAIL_VISIBILITY_RADIUS);
    addInstanced('landmark_craft shop_sign_brackets', buildSignBracketGeometry(), metalMat, signBrackets, false, SHOP_DETAIL_VISIBILITY_RADIUS);
    addInstanced('landmark_craft shop_roof_parapets', buildRoofParapetGeometry(), metalMat, roofParapets, false, SHOP_ROOF_VISIBILITY_RADIUS);
    addInstanced('landmark_craft shop_roof_tanks', buildRoofTankGeometry(), metalMat, roofTanks, false, SHOP_ROOF_VISIBILITY_RADIUS);
  }

  /**
   * Camera-distance commercial zone visibility optimization. Compacts only active spatial zones
   * into each InstancedMesh and updates boundingBox/boundingSphere in-place for frustum culling.
   */
  updateStream(camX: number, camZ: number, force = false): void {
    if (this.layers.length === 0) return;
    const dxMove = camX - this.lastStreamX;
    const dzMove = camZ - this.lastStreamZ;
    if (!force && dxMove * dxMove + dzMove * dzMove < SHOP_STREAM_MOVE_THRESHOLD_SQ) return;

    this.lastStreamX = camX;
    this.lastStreamZ = camZ;

    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li]!;
      const maxD2 = layer.maxDistance * layer.maxDistance;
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
      const srcTints = layer.srcTints;
      const dstTints = layer.tintAttr ? (layer.tintAttr.array as Float32Array) : null;

      let count = 0;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (let zi = 0; zi < zones.length; zi++) {
        if ((nextMask[zi >>> 5]! & (1 << (zi & 31))) === 0) continue;
        const z = zones[zi]!;
        dstMat.set(srcMat.subarray(z.start * 16, (z.start + z.count) * 16), count * 16);
        if (dstTints && srcTints) {
          dstTints.set(srcTints.subarray(z.start * 3, (z.start + z.count) * 3), count * 3);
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
        if (layer.tintAttr) layer.tintAttr.needsUpdate = true;
      }
    }
  }

  /** Currently active visible instance count across all shop facade meshes. */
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
