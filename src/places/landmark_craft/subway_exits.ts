/**
 * Seoul Metro Line 6 subway entrance architecture for Anam Station (Exits 1-4)
 * and Korea University Station (Exits 1-6).
 *
 * Draw calls: 5 InstancedMeshes total:
 *   1. subway_canopy_frame (dark steel portal frame + Line 6 #CD7C2F ochre band)
 *   2. subway_canopy_glass (translucent tempered glass roof & clerestory panels)
 *   3. subway_handrails    (brushed stainless entrance guardrails + stanchions)
 *   4. subway_totem_signs  (pole sign with shared signage_atlas per-exit UV shift)
 *   5. subway_night_lights (warm under-canopy & stair-mouth night LED glow)
 *
 * Zero physics colliders; every exit footprint strictly enforces roadEdge >= 1.2m,
 * sidewalk passage >= 1.8m, and zero overlap with buildings or terrain holes.
 */
import {
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry, Material, Node, Texture } from 'three/webgpu';
import { attribute, float, mix, texture, uv } from 'three/tsl';
import {
  MIN_SIDEWALK_PASSAGE,
  ROAD_SAFETY_MARGIN,
  WorldClearanceIndex,
} from './clearance.ts';
import { CraftBuilder, hexRgb } from './geometry.ts';
import {
  CELL0_UV,
  LINE6_OCHRE_NUM,
  atlasCellShift,
  subwayExitCell,
} from './signage_atlas.ts';

export type StationId = 'anam' | 'korea_univ';

export interface SubwayExitPlacement {
  readonly id: string;
  readonly station: StationId;
  readonly stationName: string;
  readonly exitRef: string;
  readonly exitNumber: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly minRoadEdge: number;
  readonly sidewalkPassage: number;
  readonly rawX: number;
  readonly rawZ: number;
}

const CANOPY_HALF_W = 1.65;
const CANOPY_HALF_D = 0.88;
const ENVELOPE_HALF_W = 2.08;
const ENVELOPE_HALF_D = 0.94;
/** Opening player spawn right outside Korea Univ. Station Exit 1 — never place canopy on top of it. */
const OPENING_SPAWN_X = 126;
const OPENING_SPAWN_Z = -165;
const OPENING_SPAWN_CLEARANCE = 6.0;

const DARK_STEEL = hexRgb(0x232a32);
const LINE6_OCHRE = hexRgb(LINE6_OCHRE_NUM);
const STAINLESS = hexRgb(0xd0d7de);
const GLASS_TINT = hexRgb(0x98c6dc);
const WARM_LED = hexRgb(0xffcf86);
const SIGN_WHITE = hexRgb(0xffffff);

const STEEL_LOOK = [0.42, 0.58, 0] as const;
const OCHRE_LOOK = [0.36, 0.22, 0.28] as const;
const STAINLESS_LOOK = [0.24, 0.85, 0] as const;
const GLASS_LOOK = [0.12, 0.15, 0] as const;
const LED_LOOK = [0.22, 0.05, 1.0] as const;
const SIGN_FACE_LOOK = [0.38, 0.08, 0.65] as const;

function buildCanopyFrameGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  const hw = CANOPY_HALF_W;
  const hd = CANOPY_HALF_D;
  const colW = 0.11;
  const hFront = 2.95;
  const hBack = 2.75;

  // 4 corner structural H-columns + base plates
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (hw - colW * 0.6);
      const cz = sz * (hd - colW * 0.6);
      const h = sz > 0 ? hFront : hBack;
      b.box(cx - 0.12, 0, cz - 0.12, cx + 0.12, 0.08, cz + 0.12, DARK_STEEL, STEEL_LOOK);
      b.box(cx - colW * 0.5, 0.08, cz - colW * 0.5, cx + colW * 0.5, h, cz + colW * 0.5, DARK_STEEL, STEEL_LOOK);
    }
  }

  // Upper perimeter dark-steel fascia box beams
  b.box(-hw - 0.08, hFront - 0.24, hd - 0.12, hw + 0.08, hFront + 0.06, hd + 0.06, DARK_STEEL, STEEL_LOOK);
  b.box(-hw - 0.08, hBack - 0.24, -hd - 0.06, hw + 0.08, hBack + 0.06, -hd + 0.12, DARK_STEEL, STEEL_LOOK);
  b.slopedBox(-hw - 0.08, -hw + 0.08, -hd - 0.06, hd + 0.06, hBack - 0.24, hBack + 0.06, hFront - 0.24, hFront + 0.06, DARK_STEEL, STEEL_LOOK);
  b.slopedBox(hw - 0.08, hw + 0.08, -hd - 0.06, hd + 0.06, hBack - 0.24, hBack + 0.06, hFront - 0.24, hFront + 0.06, DARK_STEEL, STEEL_LOOK);

  // Intermediate steel roof rafters
  for (const rx of [-0.85, 0, 0.85]) {
    b.slopedBox(rx - 0.04, rx + 0.04, -hd + 0.05, hd - 0.05, hBack - 0.12, hBack - 0.02, hFront - 0.12, hFront - 0.02, DARK_STEEL, STEEL_LOOK);
  }

  // Seoul Metro Line 6 official ochre (#CD7C2F) identity fascia band around all 4 sides
  b.box(-hw - 0.10, hFront - 0.16, hd + 0.06, hw + 0.10, hFront - 0.02, hd + 0.095, LINE6_OCHRE, OCHRE_LOOK);
  b.box(-hw - 0.10, hBack - 0.16, -hd - 0.095, hw + 0.10, hBack - 0.02, -hd - 0.06, LINE6_OCHRE, OCHRE_LOOK);
  b.slopedBox(-hw - 0.10, -hw - 0.06, -hd - 0.06, hd + 0.06, hBack - 0.16, hBack - 0.02, hFront - 0.16, hFront - 0.02, LINE6_OCHRE, OCHRE_LOOK);
  b.slopedBox(hw + 0.06, hw + 0.10, -hd - 0.06, hd + 0.06, hBack - 0.16, hBack - 0.02, hFront - 0.16, hFront - 0.02, LINE6_OCHRE, OCHRE_LOOK);

  // Low granite entrance kerb trim along rear & side outer borders (leaves front entrance open)
  b.box(-hw, 0, -hd - 0.05, hw, 0.18, -hd + 0.10, hexRgb(0x8e9296), [0.75, 0.05, 0]);

  return b.finish();
}

function buildCanopyGlassGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  const hw = CANOPY_HALF_W - 0.04;
  const hd = CANOPY_HALF_D + 0.02;
  // Sloped tempered glass roof
  b.slopedBox(-hw, hw, -hd, hd, 2.77, 2.81, 2.97, 3.01, GLASS_TINT, GLASS_LOOK);
  // Rear upper windscreen glass panel (height 1.05..2.65m)
  b.box(-hw + 0.08, 1.05, -CANOPY_HALF_D + 0.01, hw - 0.08, 2.54, -CANOPY_HALF_D + 0.04, GLASS_TINT, GLASS_LOOK);
  // Side glass wind-shield panels on both ends
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? hw - 0.04 : -hw;
    b.box(x0, 1.05, -CANOPY_HALF_D + 0.08, x0 + 0.04, 2.55, CANOPY_HALF_D - 0.18, GLASS_TINT, GLASS_LOOK);
  }
  return b.finish();
}

function buildHandrailsGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  const hw = CANOPY_HALF_W - 0.24;
  const hd = CANOPY_HALF_D - 0.14;
  // Left & right stainless stair-mouth guardrails along the canopy sides + front corner return
  for (const sx of [-1, 1]) {
    const rx = sx * hw;
    // Vertical stanchions
    for (const rz of [-hd + 0.08, 0, hd - 0.08]) {
      b.cylinder(rx, rz, 0, 0.96, 0.022, 0.022, 8, STAINLESS, STAINLESS_LOOK, true, false);
      b.cylinder(rx, rz, 0, 0.03, 0.055, 0.045, 8, STAINLESS, STAINLESS_LOOK, true, false);
    }
    // Top & mid horizontal stainless rails
    b.box(rx - 0.024, 0.92, -hd + 0.04, rx + 0.024, 0.97, hd - 0.04, STAINLESS, STAINLESS_LOOK);
    b.box(rx - 0.018, 0.50, -hd + 0.06, rx + 0.018, 0.54, hd - 0.06, STAINLESS, STAINLESS_LOOK);
  }
  // Rear stainless safety balustrade across the back of the stairwell
  b.box(-hw, 0.92, -hd + 0.04, hw, 0.97, -hd + 0.09, STAINLESS, STAINLESS_LOOK);
  b.box(-hw, 0.50, -hd + 0.05, hw, 0.54, -hd + 0.085, STAINLESS, STAINLESS_LOOK);
  for (const rx of [-0.65, 0, 0.65]) {
    b.cylinder(rx, -hd + 0.065, 0, 0.95, 0.02, 0.02, 8, STAINLESS, STAINLESS_LOOK, true, false);
  }
  return b.finish();
}

function buildTotemSignGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  // Positioned cleanly just outside the -X canopy edge at x = -1.92, z = 0.22
  const px = -1.90;
  const pz = 0.22;
  // Base plinth + tall dark-steel square mast
  b.box(px - 0.14, 0, pz - 0.14, px + 0.14, 0.12, pz + 0.14, DARK_STEEL, STEEL_LOOK);
  b.box(px - 0.065, 0.12, pz - 0.065, px + 0.065, 3.45, pz + 0.065, DARK_STEEL, STEEL_LOOK);
  // Line 6 ochre cap ring at pole top
  b.box(px - 0.085, 3.36, pz - 0.085, px + 0.085, 3.50, pz + 0.085, LINE6_OCHRE, OCHRE_LOOK);
  // Sign box frame housing (y = 2.38..3.32) with double-sided UV-mapped faces (CELL0_UV shifted per-instance)
  b.box(px - 0.34, 2.38, pz - 0.09, px + 0.34, 3.32, pz + 0.09, DARK_STEEL, STEEL_LOOK);
  // Front (+Z) and back (-Z) backlit signage plaques using CELL0_UV
  b.quad(
    [px - 0.32, 2.41, pz + 0.095],
    [px + 0.32, 2.41, pz + 0.095],
    [px + 0.32, 3.29, pz + 0.095],
    [px - 0.32, 3.29, pz + 0.095],
    SIGN_WHITE,
    SIGN_FACE_LOOK,
    CELL0_UV,
  );
  b.quad(
    [px + 0.32, 2.41, pz - 0.095],
    [px - 0.32, 2.41, pz - 0.095],
    [px - 0.32, 3.29, pz - 0.095],
    [px + 0.32, 3.29, pz - 0.095],
    SIGN_WHITE,
    SIGN_FACE_LOOK,
    CELL0_UV,
  );
  return b.finish();
}

function buildNightLightsGeometry(): BufferGeometry {
  const b = new CraftBuilder();
  const hw = CANOPY_HALF_W - 0.25;
  // Twin recessed ceiling warm LED lightbars under the glass canopy
  b.box(-hw, 2.66, -0.35, hw, 2.71, -0.23, WARM_LED, LED_LOOK);
  b.box(-hw, 2.72, 0.28, hw, 2.77, 0.40, WARM_LED, LED_LOOK);
  // Warm step-mouth guidance LED strip on front column headers
  for (const sx of [-1, 1]) {
    const cx = sx * (CANOPY_HALF_W - 0.06);
    b.box(cx - 0.04, 1.85, CANOPY_HALF_D - 0.01, cx + 0.04, 2.45, CANOPY_HALF_D + 0.03, WARM_LED, LED_LOOK);
  }
  return b.finish();
}

/**
 * Finds the nearest safe sidewalk placement around an OSM subway_entrance coordinate.
 * Strictly enforces roadEdge >= 1.2m, sidewalkPassage >= 1.8m, and clear of buildings & holes.
 */
function findSafeExitPose(
  clearance: WorldClearanceIndex,
  rawX: number,
  rawZ: number,
): { x: number; y: number; z: number; yaw: number; minRoadEdge: number; sidewalkPassage: number } | null {
  const baseRoad = clearance.nearestRoad(rawX, rawZ, 48);
  const baseYaw = baseRoad ? Math.atan2(-baseRoad.tangentZ, baseRoad.tangentX) : 0;
  const candidateYaws = [baseYaw, baseYaw + Math.PI * 0.5];

  const evaluate = (cx: number, cz: number, yaw: number) => {
    if (Math.hypot(cx - OPENING_SPAWN_X, cz - OPENING_SPAWN_Z) < OPENING_SPAWN_CLEARANCE) return null;
    if (clearance.touchesOgeoriChamsariCorridor(cx, cz, ENVELOPE_HALF_W, ENVELOPE_HALF_D, yaw)) return null;
    if (clearance.boxInHole(cx, cz, ENVELOPE_HALF_W, ENVELOPE_HALF_D, yaw, 0.25)) return null;
    const minRoadEdge = clearance.boxRoadEdgeDistance(cx, cz, ENVELOPE_HALF_W, ENVELOPE_HALF_D, yaw);
    if (minRoadEdge < ROAD_SAFETY_MARGIN) return null;
    const minBldg = clearance.boxBuildingDistance(cx, cz, ENVELOPE_HALF_W, ENVELOPE_HALF_D, yaw);
    if (minBldg < 0.45) return null;
    const g = clearance.sampleOutdoorGround(cx, cz);
    if (!g) return null;
    const passage = clearance.estimateSidewalkPassage(cx, cz, ENVELOPE_HALF_W, ENVELOPE_HALF_D, yaw);
    if (passage < MIN_SIDEWALK_PASSAGE) return null;
    return { x: cx, y: g.y, z: cz, yaw, minRoadEdge, sidewalkPassage: passage };
  };

  // Try raw spot first
  for (const yaw of candidateYaws) {
    const direct = evaluate(rawX, rawZ, yaw);
    if (direct) return direct;
  }

  // Spiral outward up to 18m prioritizing away-from-road direction
  for (let r = 0.6; r <= 18.0; r += 0.6) {
    const steps = Math.max(12, Math.round(r * 6));
    let best: { x: number; y: number; z: number; yaw: number; minRoadEdge: number; sidewalkPassage: number; score: number } | null = null;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const cx = rawX + Math.cos(a) * r;
      const cz = rawZ + Math.sin(a) * r;
      const localRoad = clearance.nearestRoad(cx, cz, 40);
      const yaw = localRoad ? Math.atan2(-localRoad.tangentZ, localRoad.tangentX) : baseYaw;
      const hit = evaluate(cx, cz, yaw);
      if (!hit) continue;
      // Prefer closest spot with generous sidewalk margin
      const score = r - Math.min(2.0, hit.sidewalkPassage * 0.25);
      if (!best || score < best.score) {
        best = { ...hit, score };
      }
    }
    if (best) {
      return {
        x: best.x,
        y: best.y,
        z: best.z,
        yaw: best.yaw,
        minRoadEdge: best.minRoadEdge,
        sidewalkPassage: best.sidewalkPassage,
      };
    }
  }
  return null;
}

export class SubwayExitsCraft {
  readonly placements: SubwayExitPlacement[] = [];
  readonly meshes: InstancedMesh[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];

  constructor(
    root: Group,
    clearance: WorldClearanceIndex,
    signageAtlas: Texture,
    nightUniform: Node<'float'>,
    wetUniform: Node<'float'>,
    sharedNightMat: MeshStandardNodeMaterial,
  ) {
    // Collect Anam (1-4) and Korea Univ (1-6) subway entrance points from world.points
    const rawPoints = clearance.world.points.filter(
      (p) => p.kind === 'subway_entrance' && p.ref !== null && /^[1-6]$/.test(p.ref.trim()),
    );

    const seenKeys = new Set<string>();
    for (const pt of rawPoints) {
      const exitNum = Number(pt.ref!.trim());
      const station: StationId = pt.position.x < 0 ? 'anam' : 'korea_univ';
      if (station === 'anam' && (exitNum < 1 || exitNum > 4)) continue;
      if (station === 'korea_univ' && (exitNum < 1 || exitNum > 6)) continue;

      const key = `${station}_${exitNum}`;
      if (seenKeys.has(key)) continue;

      const pose = findSafeExitPose(clearance, pt.position.x, pt.position.z);
      if (!pose) continue;
      seenKeys.add(key);

      this.placements.push({
        id: `subway_${key}`,
        station,
        stationName: station === 'anam' ? '안암역' : '고려대역',
        exitRef: String(exitNum),
        exitNumber: exitNum,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: pose.yaw,
        halfW: ENVELOPE_HALF_W,
        halfD: ENVELOPE_HALF_D,
        minRoadEdge: pose.minRoadEdge,
        sidewalkPassage: pose.sidewalkPassage,
        rawX: pt.position.x,
        rawZ: pt.position.z,
      });
    }

    const count = this.placements.length;
    if (count === 0) return;

    // 1. Frame + Handrails shared PBR vertex-color material
    const solidMat = new MeshStandardNodeMaterial();
    solidMat.name = 'landmark_craft subway_metal';
    const colNode = attribute('aColour', 'vec3') as unknown as Node<'vec3'>;
    const srfNode = attribute('aSurface', 'vec3') as unknown as Node<'vec3'>;
    solidMat.colorNode = colNode.mul(mix(float(1), float(0.75), wetUniform)) as never;
    solidMat.roughnessNode = mix(srfNode.x, float(0.18), wetUniform.mul(0.7)) as never;
    solidMat.metalnessNode = srfNode.y as never;
    solidMat.emissiveNode = colNode.mul(srfNode.z).mul(mix(float(0.05), float(0.9), nightUniform)) as never;
    this.materials.push(solidMat);

    // 2. Tempered canopy glass material
    const glassMat = new MeshStandardNodeMaterial();
    glassMat.name = 'landmark_craft subway_glass';
    glassMat.transparent = true;
    glassMat.opacity = 0.42;
    glassMat.depthWrite = false;
    glassMat.colorNode = colNode as never;
    glassMat.roughnessNode = float(0.12) as never;
    glassMat.metalnessNode = float(0.16) as never;
    this.materials.push(glassMat);

    // 3. Totem signage atlas material (per-instance UV shift into signage_atlas)
    const signMat = new MeshStandardNodeMaterial();
    signMat.name = 'landmark_craft subway_totem_sign';
    const uvShift = attribute('aUvShift', 'vec2') as unknown as Node<'vec2'>;
    const sampled = texture(signageAtlas, uv().add(uvShift)).rgb;
    const signBase = colNode.mul(sampled);
    signMat.colorNode = signBase.mul(mix(float(1), float(0.82), wetUniform)) as never;
    signMat.roughnessNode = mix(srfNode.x, float(0.22), wetUniform.mul(0.6)) as never;
    signMat.metalnessNode = srfNode.y as never;
    signMat.emissiveNode = signBase.mul(srfNode.z).mul(mix(float(0.06), float(1.7), nightUniform)) as never;
    this.materials.push(signMat);

    const frameGeo = buildCanopyFrameGeometry();
    const glassGeo = buildCanopyGlassGeometry();
    const railGeo = buildHandrailsGeometry();
    const totemGeo = buildTotemSignGeometry();
    const lightGeo = buildNightLightsGeometry();
    this.geometries.push(frameGeo, glassGeo, railGeo, totemGeo, lightGeo);

    // Per-instance UV shifts for totem signs
    const shiftArr = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const p = this.placements[i]!;
      const cell = subwayExitCell(p.station, p.exitNumber);
      const [du, dv] = atlasCellShift(cell);
      shiftArr[i * 2] = du;
      shiftArr[i * 2 + 1] = dv;
    }
    totemGeo.setAttribute('aUvShift', new InstancedBufferAttribute(shiftArr, 2));

    const specs: readonly [string, BufferGeometry, Material, boolean][] = [
      ['landmark_craft subway_canopy_frame', frameGeo, solidMat, true],
      ['landmark_craft subway_canopy_glass', glassGeo, glassMat, false],
      ['landmark_craft subway_handrails', railGeo, solidMat, false],
      ['landmark_craft subway_totem_signs', totemGeo, signMat, false],
      ['landmark_craft subway_night_lights', lightGeo, sharedNightMat, false],
    ];

    const mat4 = new Matrix4();
    const quat = new Quaternion();
    const pos = new Vector3();
    const scale = new Vector3(1, 1, 1);
    const up = new Vector3(0, 1, 0);

    for (const [name, geo, mat, castShadow] of specs) {
      const mesh = new InstancedMesh(geo, mat, count);
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      for (let i = 0; i < count; i++) {
        const p = this.placements[i]!;
        pos.set(p.x, p.y, p.z);
        quat.setFromAxisAngle(up, p.yaw);
        mat4.compose(pos, quat, scale);
        mesh.setMatrixAt(i, mat4);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.count = count;
      root.add(mesh);
      this.meshes.push(mesh);
    }
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose();
    }
    for (const g of this.geometries) g.dispose();
    for (const mat of this.materials) mat.dispose();
    this.meshes.length = 0;
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
