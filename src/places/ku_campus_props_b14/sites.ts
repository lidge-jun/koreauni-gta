/**
 * Placements of the independent GameModule 'ku_campus_props_b14': pergolas, parcel lockers, bell pavilions and recycling stations at twenty spots on
 * the Korea University campus and in the streets of Anam.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk and buses drive, and clear of walls, doors, openings of the terrain, water and stairs. The
 * coordinates were searched against world.json, nav.bin and the shop survey of the deployed game, the ground and furniture that the city generator
 * draws, the collision meshes and models of the landmarks, the geometry and placements of the other modules and the points of public/content, then
 * frozen here. tests/places/ku_campus_props_b14.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b14';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;
/** LOD0 is asked for within the first distance, takes over within the second and goes again beyond the third, metres. */
export const LOD0_FETCH_M = 60;
export const LOD0_ENTER_M = 24;
export const LOD0_LEAVE_M = 28;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** From the doors of landmarks, surveyed shops and generated houses. */
export const MIN_DOOR_CLEARANCE_M = 4.5;
/** Width that stays free for people. */
export const MIN_PASSAGE_M = 1.8;
/** From the middle of every walking line of nav.bin. Half a passage would be 0.9 m. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.2;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.6;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1.5;
/** From trees, lamps, poles and furniture of the city, collision meshes and everything that other modules draw. */
export const MIN_PROP_CLEARANCE_M = 0.8;
/** From the props that other modules place. */
export const MIN_MODULE_CLEARANCE_M = 2;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 3.5;
/** From the marks of missions that people pass. */
export const MIN_MISSION_CLEARANCE_M = 2;
/** Between the footprints of two props of this module, and between the middles of two of the same kind. */
export const MIN_OWN_CLEARANCE_M = 8;
export const MIN_SAME_KIND_M = 45;
/** From the middle of a pergola or bell pavilion to the middle of every shelter of ku_campus_pavilions. */
export const MIN_PAVILION_CLEARANCE_M = 30;
/** From a recycling station to every other bin on the ground. */
export const MIN_BIN_CLEARANCE_M = 12;

/** Largest difference in height of the drawn ground below a prop, metres. The lowest part of each model is higher: 0.125, 0.08, 0.075 and 0.09 m. */
export const MAX_RELIEF_M: Readonly<Record<PropKind, number>> = { pergola: 0.09, parcel_kiosk: 0.04, bell_pavilion: 0.055, recycle_station: 0.045 };
/** Largest gap between the base of a prop and the drawn ground below it, metres. */
export const MAX_FLOAT_M = 0.005;
/** A prop stands this far below the lowest ground of its footprint, so that no light shows under it. */
export const SINK_M = 0.01;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;
/** Height of the slabs that the city lays on a street without a raised pavement. */
export const PLAZA_LIFT_M = 0.022;

export type PropKind = 'pergola' | 'parcel_kiosk' | 'bell_pavilion' | 'recycle_station';
export type PropZone =
  | 'library_back' | 'business_lawn' | 'aegineung' | 'nokji_garden' | 'science_green'
  | 'anam_station' | 'chamsari' | 'dormitory' | 'science_north_gate' | 'hospital_front'
  | 'main_hall' | 'sasaek_garden' | 'inchon_hall' | 'central_plaza_east' | 'nokji_hill'
  | 'main_gate' | 'student_union' | 'science_walk' | 'beophu';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  /** Four posts and a slatted roof. The benches stand at -x and +x and look at each other, so people walk in from +z and -z. */
  pergola: { asset: 'props.ku_campus_pergola_gazebo', width: 2.8, height: 2.55, depth: 1.85 },
  /** Locker doors, screen and lettering look towards +z, the back is a plain wall. */
  parcel_kiosk: { asset: 'props.ku_anam_parcel_return_kiosk', width: 1.35, height: 1.95, depth: 0.65 },
  /** A bronze bell below a tiled roof on three square steps. The ridge runs along x. */
  bell_pavilion: { asset: 'props.ku_campus_bell_pavilion_stand', width: 1.8, height: 2.65, depth: 1.8 },
  /** Three openings slope towards +z, the back is a plain wall. */
  recycle_station: { asset: 'props.ku_anam_street_recycle_station', width: 1.65, height: 1.25, depth: 0.65 },
};
export const PROP_KINDS: readonly PropKind[] = ['pergola', 'parcel_kiosk', 'bell_pavilion', 'recycle_station'];

export interface PropSite {
  readonly id: string;
  readonly kind: PropKind;
  readonly zone: PropZone;
  /** Where it stands, in words. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Radians about y. The front looks towards (sin yaw, cos yaw), where the nearest walk or road is. */
  readonly yaw: number;
  /** Drawn paving above the terrain, metres. */
  readonly lift: number;
}

type Row = readonly [zone: PropZone, label: string, x: number, z: number, yaw: number, lift: number];
const sites = (kind: PropKind, rows: readonly Row[]): readonly PropSite[] =>
  rows.map(([zone, label, x, z, yaw, lift], i) => ({ id: kind + '_' + String(i + 1).padStart(2, '0'), kind, zone, label, x, z, yaw, lift }));

export const PERGOLA_SITES = sites('pergola', [
  ['library_back', '중앙도서관 동쪽 뒤편 잔디, 경영본관 사이 길 옆', 34, -278.5, -2.287, 0],
  ['business_lawn', '경영대학 광장 동쪽 잔디, 경영본관 앞 산책로 옆', 61, -241, 2.415, 0],
  ['aegineung', '애기능동산 동쪽 산책로 옆 잔디', -591.5, 492.5, 0.462, 0],
  ['nokji_garden', '녹지운동장 남동쪽 산책로 옆 정원', -763, -338.5, -2.255, 0],
  ['science_green', '하나스퀘어 남서쪽 이공계 녹지, 과학도서관 앞길 옆', -757.5, 433, -2.63, 0],
]);
export const PARCEL_KIOSK_SITES = sites('parcel_kiosk', [
  ['anam_station', '안암역 1번 출구 서쪽, 고려대로 북쪽 포장 쉼터', -523.75, 200.25, 0.049, 0],
  ['chamsari', '참살이길 남쪽 들머리, 안암오거리 북쪽 보도', -391, 574, -2.965, PLAZA_LIFT_M],
  ['dormitory', '안암학사 고시동 옆 포장 터, 북악산로로 나가는 길가', -520.5, -428.5, -0.585, 0],
  ['science_north_gate', '자연계 캠퍼스 북문 안쪽 보행로 옆 포장', -573.5, 283, -2.742, 0],
  ['hospital_front', '고대안암병원 앞, 고려대로 북쪽 보행로 옆 포장', -720, 197.5, -0.009, 0],
]);
export const BELL_PAVILION_SITES = sites('bell_pavilion', [
  ['main_hall', '본관 동쪽 잔디, 산책로 옆', -119, -144.5, 2.176, 0],
  ['sasaek_garden', '사색의동산 남동쪽 잔디', -9, -212, -1.416, 0],
  ['inchon_hall', '인촌기념관 남쪽 잔디, 언덕길 옆', -329.5, -130.5, 1.715, 0],
  ['central_plaza_east', '중앙광장 동편 잔디', 23.5, -41.5, -1.795, 0],
  ['nokji_hill', '녹지캠퍼스 우정간호학관 동쪽 동산 잔디', -683.25, -285.75, -0.625, 0],
]);
export const RECYCLE_STATION_SITES = sites('recycle_station', [
  ['main_gate', '정문 앞 안암로변 잔디 가장자리, 보도 옆', -18.5, 54, 0.884, 0],
  ['chamsari', '참살이길 북쪽 먹자골목 동쪽 포장 터', -393, 300.5, -1.509, 0],
  ['student_union', '한투스퀘어 학생회관 남쪽 보행로 옆 포장', -164.5, 176.5, 0.869, 0],
  ['science_walk', '하나스퀘어에서 공학관으로 가는 이공계 보행로 옆 포장', -734.5, 451.5, 1.814, 0],
  ['beophu', '법후 상가 앞 북악산로 보도변', 152, -478.5, -0.026, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...PERGOLA_SITES, ...PARCEL_KIOSK_SITES, ...BELL_PAVILION_SITES, ...RECYCLE_STATION_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
