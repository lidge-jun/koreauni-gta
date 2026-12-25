/**
 * Curated, world.json-verified placements for the independent GameModule `campus_monuments`:
 *   1. 4.18 기념탑 (6.8m granite & bronze memorial obelisk in front of 4.18기념관 / 민주광장)
 *   2. 16 traditional Korea University granite stone lanterns (8 balanced flanking pairs along
 *      정문 -> 중앙광장 -> 본관 -> 민주광장 -> 인촌기념관 pedestrian axes)
 *   3. 6 carved granite Korean directional wayfinding steles at major campus plaza intersections
 *      (정문 · 본관 · 중앙도서관 · 민주광장 · 안암역 · LG-POSCO경영관)
 *
 * Every coordinate has been verified against public/data/world.json:
 *   - Outdoors on dry walkable ground (outside terrain holes, water, and indoor floors)
 *   - Outside every building footprint
 *   - >= 3.0 m horizontal clearance from every drivable roadway kerb edge
 *   - >= 4.0 m clearance from every tripo_heroes and world_interactions spot
 */

export const MODULE_NAME = 'campus_monuments';
export const PHYSICS_OWNER = 'campus_monuments';

/** Asset manifest IDs for optional 5090 openmodeling V3 GLB upgrades. */
export const MONUMENT_418_ASSET_ID = 'props.ku_418_monument';
export const STONE_LANTERN_ASSET_ID = 'props.ku_stone_lantern';

/** Target real-world heights (metres) when normalizing loaded GLB models and procedural fallbacks. */
export const MONUMENT_418_HEIGHT = 6.8;
export const STONE_LANTERN_HEIGHT = 2.35;
export const WAYFINDING_STELE_HEIGHT = 1.72;

/** Horizontal XZ distance culling ceiling (metres) for loaded GLB instances. */
export const GLB_CULL_DISTANCE = 110;

/** Strict fallback GPU draw-call ceiling across all procedural meshes in campus_monuments. */
export const MAX_FALLBACK_DRAW_CALLS = 10;

export interface MonumentSite {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly targetHeight: number;
  readonly halfW: number;
  readonly halfD: number;
}

export type LanternAxis =
  | 'main_gate_central'
  | 'central_main_hall'
  | 'central_minju'
  | 'main_hall_inchon';

export interface StoneLanternSite {
  readonly id: string;
  readonly axis: LanternAxis;
  readonly pairIndex: number;
  readonly side: 'left' | 'right';
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfW: number;
  readonly halfD: number;
}

export interface DirectionEntry {
  readonly arrow: '↑' | '←' | '→' | '↖' | '↗';
  readonly target: string;
  readonly distanceLabel: string;
}

export interface WayfindingSteleSite {
  readonly id: string;
  readonly hubKr: string;
  readonly hubEn: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly cellIndex: number;
  readonly directions: readonly DirectionEntry[];
}

/**
 * 4.18 기념탑 (6.8m) — placed on the level paved promenade of 민주광장 in front of 4.18기념관,
 * on the ceremonial approach from 정문 and 중앙광장 toward 민주광장.
 */
export const MONUMENT_418_SITE: MonumentSite = {
  id: 'monument_418',
  name: '4.18 기념탑',
  x: -120.0,
  z: 110.0,
  yaw: 0.85,
  targetHeight: MONUMENT_418_HEIGHT,
  halfW: 1.45,
  halfD: 1.45,
};

/**
 * 16 traditional Korea University granite stone lanterns (8 balanced left/right flanking pairs)
 * lining the ceremonial pedestrian axis:
 *   정문 -> 중앙광장 -> 본관 -> 민주광장 -> 인촌기념관.
 */
export const STONE_LANTERN_SITES: readonly StoneLanternSite[] = [
  // Pair 1: 정문 -> 중앙광장 진입 보행 축
  { id: 'lantern_gate_01L', axis: 'main_gate_central', pairIndex: 1, side: 'left', x: -14.8, z: 23.3, yaw: -2.11, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_gate_01R', axis: 'main_gate_central', pairIndex: 1, side: 'right', x: -17.4, z: 27.7, yaw: -2.11, halfW: 0.42, halfD: 0.42 },

  // Pair 2: 중앙광장 남측 산책 보행 축
  { id: 'lantern_cp_02L', axis: 'main_gate_central', pairIndex: 2, side: 'left', x: -38.1, z: 33.2, yaw: 1.73, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_cp_02R', axis: 'main_gate_central', pairIndex: 2, side: 'right', x: -38.9, z: 28.1, yaw: 1.73, halfW: 0.42, halfD: 0.42 },

  // Pair 3: 중앙광장 -> 본관 진입 축 (하단)
  { id: 'lantern_mh_03L', axis: 'central_main_hall', pairIndex: 3, side: 'left', x: -120.0, z: -95.0, yaw: -2.35, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_mh_03R', axis: 'central_main_hall', pairIndex: 3, side: 'right', x: -115.0, z: -100.0, yaw: -2.35, halfW: 0.42, halfD: 0.42 },

  // Pair 4: 본관 앞 잔디광장 진입 축 (상단)
  { id: 'lantern_mh_04L', axis: 'central_main_hall', pairIndex: 4, side: 'left', x: -135.0, z: -115.0, yaw: -2.35, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_mh_04R', axis: 'central_main_hall', pairIndex: 4, side: 'right', x: -130.0, z: -120.0, yaw: -2.35, halfW: 0.42, halfD: 0.42 },

  // Pair 5: 중앙광장 -> 민주광장 보행 축 (중간)
  { id: 'lantern_mj_05L', axis: 'central_minju', pairIndex: 5, side: 'left', x: -56.2, z: 95.9, yaw: 2.41, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_mj_05R', axis: 'central_minju', pairIndex: 5, side: 'right', x: -60.0, z: 92.4, yaw: 2.41, halfW: 0.42, halfD: 0.42 },

  // Pair 6: 민주광장 · 4.18기념관 진입 보행 축
  { id: 'lantern_mj_06L', axis: 'central_minju', pairIndex: 6, side: 'left', x: -72.3, z: 103.1, yaw: 0.82, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_mj_06R', axis: 'central_minju', pairIndex: 6, side: 'right', x: -68.8, z: 99.4, yaw: 0.82, halfW: 0.42, halfD: 0.42 },

  // Pair 7: 본관 -> 인촌기념관 다람쥐길 앞 쉼터 축
  { id: 'lantern_ic_07L', axis: 'main_hall_inchon', pairIndex: 7, side: 'left', x: -247.8, z: -119.1, yaw: 1.03, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_ic_07R', axis: 'main_hall_inchon', pairIndex: 7, side: 'right', x: -245.1, z: -123.6, yaw: 1.03, halfW: 0.42, halfD: 0.42 },

  // Pair 8: 인촌기념관 진입 보행 축
  { id: 'lantern_ic_08L', axis: 'main_hall_inchon', pairIndex: 8, side: 'left', x: -281.9, z: -111.3, yaw: -0.65, halfW: 0.42, halfD: 0.42 },
  { id: 'lantern_ic_08R', axis: 'main_hall_inchon', pairIndex: 8, side: 'right', x: -277.7, z: -108.2, yaw: -0.65, halfW: 0.42, halfD: 0.42 },
];

/**
 * 6 carved Korean granite directional wayfinding steles at major campus plaza intersections
 * covering: 정문 · 본관 · 중앙도서관 · 민주광장 · 안암역 · LG-POSCO경영관.
 */
export const WAYFINDING_STELE_SITES: readonly WayfindingSteleSite[] = [
  {
    id: 'stele_main_gate',
    hubKr: '정문 광장',
    hubEn: 'MAIN GATE PLAZA',
    x: -8.0,
    z: 8.0,
    yaw: 0.78,
    halfW: 0.62,
    halfD: 0.28,
    cellIndex: 0,
    directions: [
      { arrow: '↑', target: '본관 · 중앙광장', distanceLabel: '180m' },
      { arrow: '↗', target: 'LG-POSCO경영관', distanceLabel: '210m' },
      { arrow: '↗', target: '중앙도서관', distanceLabel: '290m' },
      { arrow: '←', target: '민주광장 · 4.18기념탑', distanceLabel: '160m' },
    ],
  },
  {
    id: 'stele_main_hall',
    hubKr: '본관 잔디광장',
    hubEn: 'MAIN HALL LAWN',
    x: -130.0,
    z: -110.0,
    yaw: 0.78,
    halfW: 0.62,
    halfD: 0.28,
    cellIndex: 1,
    directions: [
      { arrow: '↑', target: '본관 · 인촌기념관', distanceLabel: '150m' },
      { arrow: '→', target: '중앙도서관 · LG-POSCO경영관', distanceLabel: '200m' },
      { arrow: '←', target: '민주광장 · 안암역', distanceLabel: '220m' },
      { arrow: '↗', target: '정문 · 중앙광장', distanceLabel: '170m' },
    ],
  },
  {
    id: 'stele_central_lib',
    hubKr: '중앙도서관 광장',
    hubEn: 'CENTRAL LIBRARY PLAZA',
    x: 5.0,
    z: -239.0,
    yaw: 0.82,
    halfW: 0.62,
    halfD: 0.28,
    cellIndex: 2,
    directions: [
      { arrow: '↑', target: '중앙도서관', distanceLabel: '55m' },
      { arrow: '→', target: 'LG-POSCO경영관', distanceLabel: '110m' },
      { arrow: '←', target: '본관 · 인촌기념관', distanceLabel: '190m' },
      { arrow: '↗', target: '정문 · 민주광장', distanceLabel: '240m' },
    ],
  },
  {
    id: 'stele_minju_plaza',
    hubKr: '민주광장',
    hubEn: 'DEMOCRACY PLAZA',
    x: -111.0,
    z: 100.0,
    yaw: 0.85,
    halfW: 0.62,
    halfD: 0.28,
    cellIndex: 3,
    directions: [
      { arrow: '↑', target: '4.18기념탑 · 4.18기념관', distanceLabel: '35m' },
      { arrow: '←', target: '안암역 · 정경관', distanceLabel: '240m' },
      { arrow: '→', target: '정문 · 중앙광장', distanceLabel: '150m' },
      { arrow: '↗', target: '본관 · 중앙도서관', distanceLabel: '230m' },
    ],
  },
  {
    id: 'stele_anam_gate',
    hubKr: '안암역 · 정후 교차점',
    hubEn: 'ANAM STATION GATE',
    x: -333.0,
    z: 185.0,
    yaw: 0.45,
    halfW: 0.62,
    halfD: 0.28,
    cellIndex: 4,
    directions: [
      { arrow: '←', target: '안암역 (6호선)', distanceLabel: '85m' },
      { arrow: '→', target: '민주광장 · 4.18기념탑', distanceLabel: '220m' },
      { arrow: '↗', target: '본관 · 중앙도서관', distanceLabel: '330m' },
      { arrow: '↑', target: '정문 · LG-POSCO경영관', distanceLabel: '380m' },
    ],
  },
  {
    id: 'stele_lg_posco',
    hubKr: 'LG-POSCO경영관 광장',
    hubEn: 'LG-POSCO BUSINESS PLAZA',
    x: 59.0,
    z: -159.0,
    yaw: -0.78,
    halfW: 0.62,
    halfD: 0.28,
    cellIndex: 5,
    directions: [
      { arrow: '↑', target: 'LG-POSCO경영관', distanceLabel: '45m' },
      { arrow: '↖', target: '중앙도서관', distanceLabel: '115m' },
      { arrow: '←', target: '본관 · 민주광장', distanceLabel: '215m' },
      { arrow: '→', target: '정문 · 안암역 방면', distanceLabel: '175m' },
    ],
  },
];

export interface SpatialSpotRecord {
  readonly id: string;
  readonly kind: 'monument_418' | 'stone_lantern' | 'wayfinding_stele';
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfW: number;
  readonly halfD: number;
}

/** Flat list of every monument, stone lantern, and wayfinding stele placement for spatial tests. */
export function allCampusMonumentSites(): readonly SpatialSpotRecord[] {
  return [
    {
      id: MONUMENT_418_SITE.id,
      kind: 'monument_418',
      x: MONUMENT_418_SITE.x,
      z: MONUMENT_418_SITE.z,
      yaw: MONUMENT_418_SITE.yaw,
      halfW: MONUMENT_418_SITE.halfW,
      halfD: MONUMENT_418_SITE.halfD,
    },
    ...STONE_LANTERN_SITES.map((s) => ({
      id: s.id,
      kind: 'stone_lantern' as const,
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      halfW: s.halfW,
      halfD: s.halfD,
    })),
    ...WAYFINDING_STELE_SITES.map((s) => ({
      id: s.id,
      kind: 'wayfinding_stele' as const,
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      halfW: s.halfW,
      halfD: s.halfD,
    })),
  ];
}
