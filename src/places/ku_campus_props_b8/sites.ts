/**
 * Placements of the independent GameModule 'ku_campus_props_b8': drinking fountains, emergency bell posts, bus arrival totems and chess tables at
 * twenty spots on the Korea University campus and in the streets around it, five of each kind.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk, and clear of doors, openings of the terrain, water and stairs. The coordinates were searched
 * against world.json and nav.bin of the deployed game, the ground and furniture that the city generator draws, the models of the landmarks, the
 * geometry of the other modules and the points of public/content, then frozen here. tests/places/ku_campus_props_b8.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b8';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** From the doors of houses and landmarks. */
export const MIN_DOOR_CLEARANCE_M = 3;
/** From the fronts of shops, which line the pavements. */
export const MIN_SHOP_CLEARANCE_M = 1.5;
/** Width that stays free for people. Half of it lies on each side of a walking line of nav.bin, all of it before a front. */
export const MIN_PASSAGE_M = 1.8;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.5;
export const MIN_CROSSING_CLEARANCE_M = 2;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1.5;
/** From trees, lamps, poles and furniture of the city, and from everything that the models of the landmarks hold. */
export const MIN_PROP_CLEARANCE_M = 0.8;
/** From everything that other modules place. */
export const MIN_MODULE_CLEARANCE_M = 2;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 2.5;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 4;

/** Largest difference in height of the ground below one footprint, metres. */
export const MAX_RELIEF_M = 0.12;
/** Steepest ground on which a chess table leans, as rise over run. */
export const MAX_SLOPE = 0.05;
/** Largest distance between the drawn ground and the base of a prop, metres. */
export const MAX_GAP_M = 0.02;

export type PropKind = 'drinking_fountain' | 'emergency_bell' | 'bus_totem' | 'chess_table';
export type PropZone =
  | 'central_plaza' | 'minju_plaza' | 'nokji_field' | 'aegineung' | 'hana_square' | 'inchon_hill' | 'beophu' | 'gaeunsa_gil' | 'science_walk' | 'hwajeong'
  | 'main_gate' | 'anam_station' | 'korea_univ_station' | 'anam_hospital' | 'shuttle_stop' | 'sasaek_garden' | 'business_plaza';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** plane: leans with the slope. upright: a post that was set plumb and only turns about y. */
  readonly footing: 'plane' | 'upright';
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  /** The high basin looks towards +z, a second, lower one towards +x. */
  drinking_fountain: { asset: 'props.ku_campus_drinking_fountain', width: 0.632, height: 1.05, depth: 0.72, footing: 'upright' },
  /** Button and lettering look towards +z, the camera arm reaches out to +x. */
  emergency_bell: { asset: 'props.ku_campus_emergency_bell_post', width: 0.673, height: 2.35, depth: 0.482, footing: 'upright' },
  /** Screen and route map look towards +z, the back is a plain door. */
  bus_totem: { asset: 'props.ku_anam_bus_route_totem', width: 0.852, height: 2.4, depth: 0.415, footing: 'upright' },
  /** The two stools stand at -x and +x of the board. */
  chess_table: { asset: 'props.ku_outdoor_chess_granite_table', width: 1.75, height: 0.78, depth: 1.032, footing: 'plane' },
};
export const PROP_KINDS: readonly PropKind[] = ['drinking_fountain', 'emergency_bell', 'bus_totem', 'chess_table'];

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

export const FOUNTAIN_SITES = sites('drinking_fountain', [
  ['central_plaza', '중앙광장 남쪽 진입로 옆 포장 쉼터', -9, 31.2, -1.603, 0],
  ['minju_plaza', '민주광장 북쪽 포장 쉼터, 산책로 옆', -103, 87, 0.84, 0],
  ['nokji_field', '녹지운동장 남동쪽 산책로 옆 잔디', -766, -335, -2.255, 0],
  ['aegineung', '애기능동산 북동쪽 산책로 옆 포장 쉼터', -621, 432, -1.171, 0],
  ['hana_square', '하나스퀘어 광장 북서쪽 산책로 옆 포장 쉼터', -736.5, 351.5, 0.534, 0],
]);
export const BELL_SITES = sites('emergency_bell', [
  ['inchon_hill', '인촌기념관 북동쪽 언덕길 옆', -265, -198, 0, 0],
  ['beophu', '법후 골목 입구 보행로 옆', -99, -402, 0.483, 0],
  ['gaeunsa_gil', '개운사길 길가 공터', -422, 79.5, -1.51, 0],
  ['science_walk', '이공계 원숭이길 산책로 옆', -543, 578, 1.539, 0],
  ['hwajeong', '화정체육관과 녹지운동장 사이 보행로 옆', -832, -407, 0.614, 0],
]);
export const TOTEM_SITES = sites('bus_totem', [
  ['main_gate', '정문 동쪽 진입로 옆 포장 보도', 24, -9.5, 2.393, 0],
  ['anam_station', '안암역 1번 출구 북쪽 포장 보도', -475, 190.5, 1.386, 0],
  ['korea_univ_station', '고려대역 고대앞삼거리 정류장 옆 보도', 230, -127, -1.434, 0.13],
  ['anam_hospital', '고대안암병원 앞 고대병원 정류장 옆 보도', -665, 209, 0.008, 0.13],
  ['shuttle_stop', '하나스퀘어 교내 셔틀 정류장 옆 포장 보도', -694, 387, -2.626, 0],
]);
export const CHESS_SITES = sites('chess_table', [
  ['sasaek_garden', '사색의 동산 서쪽 가장자리 잔디 쉼터', -27.5, -223, 0.339, 0],
  ['inchon_hill', '인촌 언덕 패컬티하우스 앞 쉼터', -285, -70, 0.85, 0],
  ['business_plaza', '경영대학 광장 남동쪽 산책로 옆 잔디', 50, -215, -2.303, 0],
  ['aegineung', '애기능동산 남서쪽 산책로 옆 잔디 쉼터', -695, 509, -2.633, 0],
  ['minju_plaza', '민주광장 서쪽 산책로 옆 포장 쉼터', -138, 120, -0.684, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...FOUNTAIN_SITES, ...BELL_SITES, ...TOTEM_SITES, ...CHESS_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
