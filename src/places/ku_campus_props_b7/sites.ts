/**
 * Placements of the independent GameModule 'ku_campus_props_b7': book return boxes, bicycle repair stands, shade canopies and chargers for
 * electric cars at twenty spots on the Korea University campus and in 안암동.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole outline off the
 * carriageway, off the lines on which people walk, and clear of walls, doors, openings of the terrain, water and stairs. The coordinates were
 * searched against world.json and nav.bin of the deployed game, the ground and furniture that the city generator draws, the models and collision
 * meshes of the landmarks, the geometry and placements of the other modules and the points of public/content, then frozen here.
 * tests/places/ku_campus_props_b7.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b7';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Clearances that every outline keeps, metres. The outline of a canopy is the circle around its cloth, well outside its slab. */
export const MIN_WALL_CLEARANCE_M = 1.8;
export const MIN_DOOR_CLEARANCE_M = 3.5;
/** Width that stays free for people. */
export const MIN_PASSAGE_M = 1.8;
/** From the middle of every walking line of nav.bin. Half a passage would be 0.9 m. */
export const MIN_WALK_LINE_CLEARANCE_M = 1;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.6;
/** The cloth of a canopy hangs above the heads. It may come this close to a wall and to a walking line, while its slab keeps the two clearances above. */
export const CLOTH_WALL_CLEARANCE_M = 0.6;
export const CLOTH_WALK_LINE_CLEARANCE_M = 0.35;
export const MIN_CROSSING_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1.5;
/** From trees, lamps, bollards and furniture of the city, and from the models and collision meshes of the landmarks. */
export const MIN_PROP_CLEARANCE_M = 0.8;
/** From everything that other modules place or draw near the ground. */
export const MIN_MODULE_CLEARANCE_M = 1.5;
/** From the name stones of ku_college_monoliths. */
export const MIN_MONOLITH_CLEARANCE_M = 2.5;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 3.5;
/** Between the outlines of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 6;
/** A repair stand stands this far from the outline of its bike station. */
export const STATION_GAP_M = [2.5, 6] as const;

/** Largest distance between the underside of a base and the drawn ground, metres. */
export const MAX_CONTACT_GAP_M = 0.03;
/** Steepest plane on which a prop leans, as rise over run. */
export const MAX_SLOPE = 0.05;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;
/** Height of the pavers that hospital_district lays on the square before 메디컴플렉스. */
export const PLAZA_LIFT_M = 0.022;

export type PropKind = 'book_return' | 'repair_stand' | 'shade_canopy' | 'ev_charger';
export type PropZone =
  | 'central_library' | 'science_library' | 'law_library' | 'samsung_hall' | 'anam_station' | 'main_gate' | 'korea_univ_station' | 'hana_square' | 'hospital' | 'law_back' | 'anam_ogeori' | 'beophu'
  | 'alumni_hall' | 'business' | 'science_campus' | 'hospital_parking';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** The slab that touches the ground, metres: to both sides of the middle, and behind and ahead of it along z. */
  readonly base: { readonly half: number; readonly back: number; readonly front: number };
  /** plane: leans with the ground below its base. upright: the mast stays plumb. */
  readonly footing: 'plane' | 'upright';
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  book_return: { asset: 'props.ku_library_book_return_box', width: 0.745, height: 1.35, depth: 0.759, base: { half: 0.372, back: -0.379, front: 0.379 }, footing: 'plane' },
  repair_stand: { asset: 'props.ku_campus_bike_repair_stand', width: 0.659, height: 1.45, depth: 0.899, base: { half: 0.33, back: -0.449, front: 0.196 }, footing: 'plane' },
  shade_canopy: { asset: 'props.ku_anam_crosswalk_shade_canopy', width: 2.601, height: 2.8, depth: 2.601, base: { half: 0.42, back: -0.42, front: 0.42 }, footing: 'upright' },
  ev_charger: { asset: 'props.ku_campus_ev_charger', width: 1.15, height: 1.75, depth: 0.621, base: { half: 0.489, back: -0.31, front: 0.31 }, footing: 'plane' },
};
export const PROP_KINDS: readonly PropKind[] = ['book_return', 'repair_stand', 'shade_canopy', 'ev_charger'];
/** The cloth of a canopy is above this height everywhere, so people walk below it upright. */
export const CANOPY_HEADROOM_M = 1.97;
/** The cloth is an octagon. This circle holds all of it. */
export const CLOTH_RADIUS_M = 1.41;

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

export const BOOK_RETURN_SITES = sites('book_return', [
  ['central_library', '중앙도서관 남쪽 보행로 가장자리', -22.5, -255, -0.727, 0],
  ['science_library', '과학도서관 동쪽 보행로 가장자리', -624.75, 405.75, 0.57, 0],
  ['law_library', '해송법학도서관 동쪽 산책로 옆 잔디 가장자리', -88.5, -252.6, -2.275, 0],
  ['samsung_hall', '백주년기념삼성관(학술정보관) 동쪽 보행로 가장자리', 73.5, -129, -2.278, 0],
]);
/** One beside each station of campus_bike_stations, in the same order. */
export const REPAIR_STAND_SITES = sites('repair_stand', [
  ['anam_station', '안암역 앞 따릉이 정류장 동쪽 포장면', -454.5, 243.75, -3.136, 0],
  ['main_gate', '정문 앞 따릉이 정류장 북동쪽 포장면', 9.25, 23, 1.523, 0],
  ['korea_univ_station', '고려대역 3번 출구 따릉이 정류장 북쪽 높인 보도', 209.72, -266.6, 3.1, PAVEMENT_LIFT_M],
  ['hana_square', '하나스퀘어 북쪽 진입로 따릉이 정류장 옆 석재 포장', -746.5, 357.5, 0.534, 0],
  ['hospital', '안암병원 메디컴플렉스 앞 따릉이 정류장 옆 보도블록 광장', -609, 45.5, -2.253, PLAZA_LIFT_M],
  ['law_back', '법학관 후문 따릉이 정류장 동쪽 포장면', -99, -456.75, 2.974, 0],
]);
export const SHADE_CANOPY_SITES = sites('shade_canopy', [
  ['main_gate', '정문 안쪽 동편, 중앙광장 진입로 횡단보도 대기 구역 옆 잔디', 22.2, -29.8, 0.89, 0],
  ['anam_ogeori', '안암오거리 북측 횡단보도 동쪽 대기 구역', -362.3, 581, 0.962, 0],
  ['anam_station', '안암역 서쪽 고려대로 횡단보도 북쪽 대기 구역 옆 잔디', -503.8, 201, 0.024, 0],
  ['korea_univ_station', '고려대역 남쪽 고산자로 횡단보도 서쪽 대기 구역', 201.9, -103, 0.306, 0],
  ['hospital', '안암병원 정문 건너편, 고려대로 남쪽 횡단보도 대기 구역', -596.1, 243.75, 0.048, 0],
  ['beophu', '법후 먹자골목 입구 북악산로 횡단보도 대기 구역', 136.8, -479.8, 3.13, 0],
]);
export const EV_CHARGER_SITES = sites('ev_charger', [
  ['alumni_hall', '교우회관 앞 주차 마당 가장자리', 153, -416.4, 0.836, 0],
  ['business', '경영대학 광장 서쪽, 중앙도서관 앞 주차면 가장자리', -4.8, -251.1, 2.437, 0],
  ['science_campus', '하나스퀘어 남쪽, 과학도서관 남서쪽 도로변', -735.6, 433.2, 1.794, 0],
  ['hospital_parking', '안암병원 장례식장 앞 주차장 진입로 가장자리', -689.1, -110.1, 1.597, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...BOOK_RETURN_SITES, ...REPAIR_STAND_SITES, ...SHADE_CANOPY_SITES, ...EV_CHARGER_SITES];

/** A point of the outline in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
