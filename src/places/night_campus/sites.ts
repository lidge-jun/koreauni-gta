/**
 * Curated, public/data/world.json-verified placements and math utilities for the
 * independent GameModule `night_campus`:
 *   1. 14 overhead fairy string light spans (catenary wires + warm amber bulbs)
 *      strung between opposing building facades/eaves across 참살이길 (고려대로24길)
 *      and 고대앞 alleys (고려대로26길) at 4.8m..5.6m above ground (0 physics colliders).
 *   2. Minju Plaza (민주광장) night busking & cheering practice stage light accents
 *      at (-102, 112): tasteful Korea Univ. crimson/gold overhead festoon lights
 *      (>= 4.8m clearance) + low-profile warm ambient emissive wash panels (0 PointLights).
 *   3. 30 campus main pedestrian axis streetlamp warm glow halos along
 *      정문 -> 중앙광장 -> 본관 -> 인촌기념관 (140m XZ distance culling).
 */
import type { WorldQuery } from '../../contracts/world.ts';

export const MODULE_NAME = 'night_campus';

/** Dusk activation threshold: strictly hidden (0 visible draw calls) when environment.night <= 0.15. */
export const NIGHT_START_THRESHOLD = 0.15;

/** Night factor at which all lights reach full nighttime brilliance. */
export const NIGHT_FULL_THRESHOLD = 0.72;

/** Horizontal XZ distance culling radius in metres. */
export const CULL_DISTANCE_M = 140;

/** Strict GPU draw-call budget across the entire night_campus module. */
export const MAX_DRAW_CALLS = 6;

/** Hard minimum overhead clearance (metres above real world.json ground) for every string light. */
export const MIN_STRING_CLEARANCE_M = 4.6;

/** Target overhead band for Chamsari/Kodae-ap string light wires & bulbs (metres above ground). */
export const TARGET_CLEARANCE_MIN_M = 4.8;
export const TARGET_CLEARANCE_MAX_M = 5.6;

/** Number of straight cable segments used to approximate each catenary wire span. */
export const CATENARY_SEGMENTS = 12;

/** Vertical drop from cable to bulb centre (metres) and bulb sphere radius (metres). */
export const BULB_DROP_M = 0.075;
export const BULB_RADIUS_M = 0.068;

export type AlleyZone = 'chamsari_main' | 'chamsari_east' | 'kodae_ap';

export interface StringLightSpanSpec {
  readonly id: string;
  readonly zone: AlleyZone;
  readonly roadId: string;
  readonly label: string;
  /** Building facade anchor A (world metres). */
  readonly ax: number;
  readonly az: number;
  /** Building facade anchor B (world metres). */
  readonly bx: number;
  readonly bz: number;
  /** Anchor height above span max ground (metres, within 5.25..5.50). */
  readonly anchorClearance: number;
  /** Mid-span catenary sag (metres, keeps lowest bulb >= 4.8m above ground). */
  readonly sag: number;
  /** Number of warm amber Edison bulbs distributed along the span. */
  readonly bulbCount: number;
}

export interface MinjuStageSpec {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly poleHeight: number;
  readonly festoonAnchorClearance: number;
  readonly festoonSag: number;
}

/** Height of the fire-box of a stone lantern of campus_monuments, which is 2.35 m tall, above ground (metres). */
export const LANTERN_GLOW_HEIGHT_M = 1.55;

export type HaloAxis = 'main_gate' | 'central_plaza' | 'main_hall' | 'inchon_hall';

export interface StreetlampHaloSpec {
  readonly id: string;
  readonly axis: HaloAxis;
  readonly x: number;
  readonly z: number;
  /** Height of the warm glow sprite above ground (metres). */
  readonly height: number;
  /** Width of the soft radial glow sprite (metres): 1.35 to 1.55 around a stone lantern, 1.9 to 2.2 around a lamp head. */
  readonly radius: number;
  /** Subtle warm colour temperature variant (0 = warm amber, 1 = golden honey). */
  readonly warmth: number;
}

/**
 * 14 overhead fairy string light spans verified against public/data/world.json:
 * every endpoint rests on a real flanking building facade (eave >= 7.3m above ground),
 * spanning 참살이길 (고려대로24길) and 고대앞 (고려대로26길) pedestrian/commercial alleys.
 */
export const STRING_LIGHT_SPANS: readonly StringLightSpanSpec[] = [
  // 참살이길 본거리 (고려대로24길, road 183895344) — 6 spans
  {
    id: 'chamsari_01',
    zone: 'chamsari_main',
    roadId: '183895344',
    label: '참살이길 남측 진입',
    ax: -402.0,
    az: 553.0,
    bx: -416.5,
    bz: 553.5,
    anchorClearance: 5.42,
    sag: 0.42,
    bulbCount: 11,
  },
  {
    id: 'chamsari_02',
    zone: 'chamsari_main',
    roadId: '183895344',
    label: '참살이길 카페거리 남단',
    ax: -404.1,
    az: 443.0,
    bx: -418.6,
    bz: 443.5,
    anchorClearance: 5.42,
    sag: 0.42,
    bulbCount: 11,
  },
  {
    id: 'chamsari_03',
    zone: 'chamsari_main',
    roadId: '183895344',
    label: '참살이길 중심 광장길',
    ax: -404.7,
    az: 421.0,
    bx: -419.2,
    bz: 421.5,
    anchorClearance: 5.44,
    sag: 0.43,
    bulbCount: 11,
  },
  {
    id: 'chamsari_04',
    zone: 'chamsari_main',
    roadId: '183895344',
    label: '참살이길 중앙 상가',
    ax: -407.2,
    az: 399.1,
    bx: -420.9,
    bz: 399.5,
    anchorClearance: 5.40,
    sag: 0.40,
    bulbCount: 11,
  },
  {
    id: 'chamsari_05',
    zone: 'chamsari_main',
    roadId: '183895344',
    label: '참살이길 북측 음식거리',
    ax: -408.1,
    az: 355.1,
    bx: -421.8,
    bz: 355.5,
    anchorClearance: 5.40,
    sag: 0.40,
    bulbCount: 11,
  },
  {
    id: 'chamsari_06',
    zone: 'chamsari_main',
    roadId: '183895344',
    label: '참살이길 안암역 방면',
    ax: -411.1,
    az: 311.1,
    bx: -424.0,
    bz: 311.6,
    anchorClearance: 5.38,
    sag: 0.38,
    bulbCount: 10,
  },

  // 참살이길 동측 먹자골목 (고려대로24길, roads 378331073 / 378331073#2) — 3 spans
  {
    id: 'chamsari_east_01',
    zone: 'chamsari_east',
    roadId: '378331073',
    label: '참살이 동측 골목 남단',
    ax: -392.5,
    az: 393.4,
    bx: -398.2,
    bz: 393.7,
    anchorClearance: 5.28,
    sag: 0.28,
    bulbCount: 8,
  },
  {
    id: 'chamsari_east_02',
    zone: 'chamsari_east',
    roadId: '378331073#2',
    label: '참살이 동측 골목 중앙',
    ax: -392.9,
    az: 370.5,
    bx: -399.2,
    bz: 370.5,
    anchorClearance: 5.30,
    sag: 0.30,
    bulbCount: 8,
  },
  {
    id: 'chamsari_east_03',
    zone: 'chamsari_east',
    roadId: '378331073#2',
    label: '참살이 동측 골목 북단',
    ax: -392.9,
    az: 318.5,
    bx: -400.6,
    bz: 318.6,
    anchorClearance: 5.32,
    sag: 0.32,
    bulbCount: 9,
  },

  // 고대앞 상가 골목 (고려대로26길, roads 337111080 / 378331046) — 5 spans
  {
    id: 'kodae_ap_01',
    zone: 'kodae_ap',
    roadId: '337111080',
    label: '고대앞 골목 북측',
    ax: -373.0,
    az: 298.9,
    bx: -363.9,
    bz: 298.6,
    anchorClearance: 5.34,
    sag: 0.34,
    bulbCount: 9,
  },
  {
    id: 'kodae_ap_02',
    zone: 'kodae_ap',
    roadId: '337111080',
    label: '고대앞 골목 중북측',
    ax: -370.3,
    az: 354.8,
    bx: -363.8,
    bz: 354.6,
    anchorClearance: 5.30,
    sag: 0.30,
    bulbCount: 8,
  },
  {
    id: 'kodae_ap_03',
    zone: 'kodae_ap',
    roadId: '337111080',
    label: '고대앞 포차 골목',
    ax: -369.4,
    az: 382.8,
    bx: -361.7,
    bz: 382.5,
    anchorClearance: 5.32,
    sag: 0.32,
    bulbCount: 9,
  },
  {
    id: 'kodae_ap_04',
    zone: 'kodae_ap',
    roadId: '337111080',
    label: '고대앞 골목 남측',
    ax: -368.7,
    az: 410.8,
    bx: -361.6,
    bz: 410.5,
    anchorClearance: 5.30,
    sag: 0.30,
    bulbCount: 8,
  },
  {
    id: 'kodae_ap_05',
    zone: 'kodae_ap',
    roadId: '378331046',
    label: '고대앞 안암연결 골목',
    ax: -366.2,
    az: 483.1,
    bx: -374.6,
    bz: 480.7,
    anchorClearance: 5.34,
    sag: 0.34,
    bulbCount: 9,
  },
];

/**
 * Minju Plaza (민주광장) night busking & cheering practice stage accent zone:
 * Verified against public/data/world.json:
 *   - Outdoors on level open plaza near 4.18기념관 steps
 *   - Building clearance: 8.9m (>= 3.0m)
 *   - Drivable road kerb clearance: 16.6m (>= 3.0m)
 *   - Terrain hole overlap: none
 *   - Monument / stele / interaction clearance: >= 15.0m
 */
export const MINJU_STAGE_SITE: MinjuStageSpec = {
  id: 'minju_plaza_busking_stage',
  name: '민주광장 야간 버스킹·응원 무대',
  x: -102.0,
  z: 112.0,
  yaw: 0.55,
  halfW: 3.8,
  halfD: 2.2,
  poleHeight: 5.28,
  festoonAnchorClearance: 5.22,
  festoonSag: 0.24,
};

/**
 * 30 soft warm streetlamp glow halos along the ceremonial Korea University pedestrian axis:
 *   정문 (Main Gate) -> 중앙광장 (Central Plaza) -> 본관 (Main Hall) -> 인촌기념관 (Inchon Hall).
 * Every coordinate is verified outdoors, outside buildings, and outside terrain holes.
 * Eleven of them surround the fire-box of a stone lantern of campus_monuments, the others a lamp head.
 */
export const STREETLAMP_HALO_SITES: readonly StreetlampHaloSpec[] = [
  // 정문 (Main Gate) — 6 halos
  { id: 'halo_gate_01', axis: 'main_gate', x: -8.5, z: 10.5, height: 3.9, radius: 2.05, warmth: 0.2 },
  { id: 'halo_gate_02', axis: 'main_gate', x: 10.5, z: -8.5, height: 3.9, radius: 2.05, warmth: 0.3 },
  { id: 'halo_gate_03', axis: 'main_gate', x: -14.8, z: 23.3, height: LANTERN_GLOW_HEIGHT_M, radius: 1.35, warmth: 0.15 },
  { id: 'halo_gate_04', axis: 'main_gate', x: -17.4, z: 27.7, height: LANTERN_GLOW_HEIGHT_M, radius: 1.35, warmth: 0.25 },
  { id: 'halo_gate_05', axis: 'main_gate', x: 16.0, z: -22.0, height: 4.0, radius: 1.9, warmth: 0.4 },
  { id: 'halo_gate_06', axis: 'main_gate', x: -24.0, z: 16.0, height: 4.0, radius: 1.9, warmth: 0.35 },

  // 중앙광장 (Central Plaza perimeter pedestrian walkways) — 8 halos
  { id: 'halo_cp_01', axis: 'central_plaza', x: -38.1, z: 33.2, height: LANTERN_GLOW_HEIGHT_M, radius: 1.45, warmth: 0.2 },
  { id: 'halo_cp_02', axis: 'central_plaza', x: -38.9, z: 28.1, height: LANTERN_GLOW_HEIGHT_M, radius: 1.45, warmth: 0.3 },
  { id: 'halo_cp_03', axis: 'central_plaza', x: -56.0, z: 36.0, height: 4.1, radius: 2.1, warmth: 0.45 },
  { id: 'halo_cp_04', axis: 'central_plaza', x: 24.0, z: -48.0, height: 4.1, radius: 2.05, warmth: 0.25 },
  { id: 'halo_cp_05', axis: 'central_plaza', x: 28.0, z: -82.0, height: 4.1, radius: 2.05, warmth: 0.35 },
  { id: 'halo_cp_06', axis: 'central_plaza', x: -26.0, z: -142.0, height: 4.0, radius: 2.0, warmth: 0.2 },
  { id: 'halo_cp_07', axis: 'central_plaza', x: -44.0, z: -142.0, height: 4.0, radius: 2.0, warmth: 0.4 },
  { id: 'halo_cp_08', axis: 'central_plaza', x: -96.0, z: -82.0, height: 4.1, radius: 2.1, warmth: 0.3 },

  // 본관 (Main Hall approach & lawn promenade) — 8 halos
  { id: 'halo_mh_01', axis: 'main_hall', x: -86.0, z: -118.0, height: 4.0, radius: 2.05, warmth: 0.25 },
  { id: 'halo_mh_02', axis: 'main_hall', x: -120.0, z: -95.0, height: LANTERN_GLOW_HEIGHT_M, radius: 1.5, warmth: 0.15 },
  { id: 'halo_mh_03', axis: 'main_hall', x: -115.0, z: -100.0, height: LANTERN_GLOW_HEIGHT_M, radius: 1.5, warmth: 0.35 },
  { id: 'halo_mh_04', axis: 'main_hall', x: -135.0, z: -115.0, height: LANTERN_GLOW_HEIGHT_M, radius: 1.55, warmth: 0.2 },
  { id: 'halo_mh_05', axis: 'main_hall', x: -130.0, z: -120.0, height: LANTERN_GLOW_HEIGHT_M, radius: 1.55, warmth: 0.3 },
  { id: 'halo_mh_06', axis: 'main_hall', x: -145.0, z: -124.0, height: 4.1, radius: 2.2, warmth: 0.45 },
  { id: 'halo_mh_07', axis: 'main_hall', x: -158.0, z: -104.0, height: 4.0, radius: 2.0, warmth: 0.25 },
  { id: 'halo_mh_08', axis: 'main_hall', x: -166.0, z: -108.0, height: 4.0, radius: 2.0, warmth: 0.4 },

  // 인촌기념관 (Inchon Memorial Hall & 다람쥐길 promenade) — 8 halos
  { id: 'halo_ic_01', axis: 'inchon_hall', x: -194.0, z: -134.0, height: 4.0, radius: 1.9, warmth: 0.2 },
  { id: 'halo_ic_02', axis: 'inchon_hall', x: -214.0, z: -126.0, height: 4.0, radius: 2.0, warmth: 0.35 },
  { id: 'halo_ic_03', axis: 'inchon_hall', x: -232.0, z: -122.0, height: 4.0, radius: 2.0, warmth: 0.25 },
  { id: 'halo_ic_04', axis: 'inchon_hall', x: -247.8, z: -119.1, height: LANTERN_GLOW_HEIGHT_M, radius: 1.45, warmth: 0.15 },
  { id: 'halo_ic_05', axis: 'inchon_hall', x: -245.1, z: -123.6, height: LANTERN_GLOW_HEIGHT_M, radius: 1.45, warmth: 0.3 },
  { id: 'halo_ic_06', axis: 'inchon_hall', x: -262.0, z: -110.0, height: 4.1, radius: 2.05, warmth: 0.4 },
  { id: 'halo_ic_07', axis: 'inchon_hall', x: -281.9, z: -111.3, height: LANTERN_GLOW_HEIGHT_M, radius: 1.5, warmth: 0.2 },
  { id: 'halo_ic_08', axis: 'inchon_hall', x: -286.0, z: -134.0, height: 4.1, radius: 2.2, warmth: 0.35 },
];

/**
 * Smooth dusk-to-night activation curve.
 * Strictly returns 0 whenever `night <= NIGHT_START_THRESHOLD` (0.15) so daytime
 * renders 0 visible draw calls, then eases smoothly to 1 by `NIGHT_FULL_THRESHOLD`.
 */
export function computeNightActivation(night: number): number {
  if (!Number.isFinite(night) || night <= NIGHT_START_THRESHOLD) return 0;
  if (night >= NIGHT_FULL_THRESHOLD) return 1;
  const t = (night - NIGHT_START_THRESHOLD) / (NIGHT_FULL_THRESHOLD - NIGHT_START_THRESHOLD);
  return t * t * (3 - 2 * t);
}

/**
 * Normalized catenary curve dip in [0, 1]: 0 at endpoints t=0,1 and 1 at midpoint t=0.5.
 */
export function catenaryDip(t: number, stiffness = 1.65): number {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  const c0 = Math.cosh(stiffness * 0.5);
  return (c0 - Math.cosh(stiffness * (clamped - 0.5))) / (c0 - 1);
}

/**
 * Deterministic [0, 1) hash for subtle per-bulb warmth and shimmer phase offsets.
 */
export function hashUnit(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * Samples real ground height at (x, z) via WorldQuery, falling back safely to terrainHeight.
 */
export function sampleGroundY(world: WorldQuery, x: number, z: number): number {
  const hit = world.ground(x, z);
  if (hit && Number.isFinite(hit.y)) return hit.y;
  const th = world.terrainHeight(x, z);
  return Number.isFinite(th) ? th : 0;
}

/**
 * Samples the maximum and minimum ground elevation along a 2D line segment (A -> B).
 */
export function sampleSpanGroundRange(
  world: WorldQuery,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  steps = 10,
): { readonly minGroundY: number; readonly maxGroundY: number } {
  let minGroundY = Infinity;
  let maxGroundY = -Infinity;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const y = sampleGroundY(world, ax + (bx - ax) * u, az + (bz - az) * u);
    if (y < minGroundY) minGroundY = y;
    if (y > maxGroundY) maxGroundY = y;
  }
  return { minGroundY, maxGroundY };
}

/**
 * Transforms a local stage point (u along stage width, v along stage depth) into world (x, z).
 */
export function stageLocalToWorld(
  stage: Pick<MinjuStageSpec, 'x' | 'z' | 'yaw'>,
  u: number,
  v: number,
): readonly [number, number] {
  const s = Math.sin(stage.yaw);
  const c = Math.cos(stage.yaw);
  return [stage.x + u * c + v * s, stage.z - u * s + v * c];
}
