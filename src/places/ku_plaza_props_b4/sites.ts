/**
 * Placements of the independent GameModule 'ku_plaza_props_b4': tiger bollards, umbrella stands, picnic tables and scooter racks at twenty spots
 * on the Korea University campus and at the stations and streets around it.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk, and clear of doors, openings of the terrain, water and stairs. The coordinates were searched
 * against world.json and nav.bin of the deployed game, the ground and furniture that the city generator draws, the models of the landmarks, the
 * geometry of the other modules and the points of public/content, then frozen here. tests/places/ku_plaza_props_b4.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_plaza_props_b4';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 120;

/** Clearances that every footprint keeps, metres. Umbrella stands have a wall behind them, see BACK_GAP_M. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** An umbrella stand turns its flat back to a wall and leaves this much between them. */
export const BACK_GAP_M = [0.1, 0.3] as const;
/** Width that stays free for people. Half of it lies on each side of a walking line of nav.bin, all of it before a used side and between two bollards. */
export const MIN_PASSAGE_M = 1.8;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.35;
export const MIN_CROSSING_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1;
/** From trees, lamps, poles and furniture of the city. */
export const MIN_PROP_CLEARANCE_M = 0.8;
/** From everything that other modules place. */
export const MIN_MODULE_CLEARANCE_M = 2;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 2.5;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 2.5;

/** Largest difference in height of the ground below one footprint, metres. */
export const MAX_RELIEF_M = 0.12;
/** Steepest ground on which a table, a rack or an umbrella stand leans, as rise over run. */
export const MAX_SLOPE = 0.05;
/** Largest distance between the drawn ground and the base of a prop, metres. */
export const MAX_GAP_M = 0.02;

export type PropKind = 'tiger_bollard' | 'umbrella_stand' | 'picnic_table' | 'scooter_rack';
export type PropZone =
  | 'main_gate' | 'central_plaza' | 'main_hall' | 'inchon_hall' | 'central_library' | 'centennial_hall' | 'business_hall' | 'hana_square' | 'minju_plaza' | 'aegineung' | 'science_plaza'
  | 'anam_station' | 'korea_univ_station';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** plane: leans with the slope. upright: a stone that was set plumb and only turns about y. */
  readonly footing: 'plane' | 'upright';
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  tiger_bollard: { asset: 'props.ku_tiger_stone_bollard', width: 0.332, height: 0.85, depth: 0.334, footing: 'upright' },
  umbrella_stand: { asset: 'props.ku_campus_umbrella_stand', width: 0.841, height: 0.9, depth: 0.402, footing: 'plane' },
  picnic_table: { asset: 'props.ku_wooden_pergola_table', width: 1.796, height: 0.76, depth: 1.599, footing: 'plane' },
  scooter_rack: { asset: 'props.ku_campus_scooter_rack', width: 2.1, height: 1.567, depth: 1.359, footing: 'plane' },
};
export const PROP_KINDS: readonly PropKind[] = ['tiger_bollard', 'umbrella_stand', 'picnic_table', 'scooter_rack'];

export interface PropSite {
  readonly id: string;
  readonly kind: PropKind;
  readonly zone: PropZone;
  /** Where it stands, in words. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Radians about y. The front looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Drawn paving above the terrain, metres. */
  readonly lift: number;
}

type Row = readonly [zone: PropZone, label: string, x: number, z: number, yaw: number, lift: number];
const sites = (kind: PropKind, rows: readonly Row[]): readonly PropSite[] =>
  rows.map(([zone, label, x, z, yaw, lift], i) => ({ id: kind + '_' + String(i + 1).padStart(2, '0'), kind, zone, label, x, z, yaw, lift }));

/** Four pairs, one on each side of a way: 01 and 02, 03 and 04, 05 and 06, 07 and 08. The shields look at the people who come in. */
export const BOLLARD_SITES = sites('tiger_bollard', [
  ['main_gate', '정문 앞 진입로 동편', 21.56, -1.36, 0.171, 0],
  ['main_gate', '정문 앞 진입로 서편', 16.24, -0.44, 0.171, 0],
  ['central_plaza', '중앙광장 남쪽 계단 건너편 산책로 입구 북편', -57.29, 42.01, 0.637, 0],
  ['central_plaza', '중앙광장 남쪽 계단 건너편 산책로 입구 남편', -59.71, 43.79, 0.637, 0],
  ['main_hall', '본관 정면 계단 앞길 동편', -148.31, -121.56, 0.09, 0],
  ['main_hall', '본관 정면 계단 앞길 서편', -154.09, -121.04, 0.09, 0],
  ['inchon_hall', '인촌기념관 정면 계단 아래 보행로 북편', -272.3, -143.6, 0.805, 0],
  ['inchon_hall', '인촌기념관 정면 계단 아래 보행로 남편', -274.54, -141.27, 0.805, 0],
]);
export const UMBRELLA_SITES = sites('umbrella_stand', [
  ['central_library', '중앙도서관 정면 화단 벽 앞, 출입구 동편', 24.2, -283.3, 0.876, 0],
  ['centennial_hall', '백주년기념삼성관 남동쪽 외벽 기둥 사이', 72.3, -134.7, 0.886, 0],
  ['hana_square', '하나스퀘어 유리건물 출입구 옆 벽 앞', -790.95, 423.55, -1.03, 0],
  ['business_hall', '경영본관 정면 계단 옆벽 앞', 76.6, -236.2, 0.844, 0],
]);
export const TABLE_SITES = sites('picnic_table', [
  ['minju_plaza', '민주광장 북쪽 외곽 포장 쉼터', -108, 91, -2.288, 0],
  ['main_hall', '본관 동편 잔디밭', -122.5, -142.75, -0.965, 0],
  ['aegineung', '애기능 동산 동쪽 산책로 옆 쉼터 잔디', -626, 434, 1.97, 0],
  ['science_plaza', '사이언스플라자 북동편 자연계 녹지', -575, 486, -1.373, 0],
]);
export const RACK_SITES = sites('scooter_rack', [
  ['anam_station', '안암역 남쪽, 참살이길 서편 골목 초입 공터', -443.25, 243.5, -3.07, 0],
  ['main_gate', '정문 안쪽 중앙광장 동편 길가 보도', 32.13, -69.25, 0.843, 0],
  ['korea_univ_station', '고려대역 5번과 6번 출구 사이 넓은 보도', 177.75, -129, 2.902, 0],
  ['hana_square', '하나스퀘어 북쪽 길가 넓은 포장 보도', -751, 359, 0.52, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...BOLLARD_SITES, ...UMBRELLA_SITES, ...TABLE_SITES, ...RACK_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
