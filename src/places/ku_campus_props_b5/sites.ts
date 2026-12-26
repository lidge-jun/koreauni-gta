/**
 * Placements of the independent GameModule 'ku_campus_props_b5': vending machines, parcel lockers, notice kiosks and flower planters on the
 * Korea University campus and in the streets of Anam around it.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk, and clear of doors, openings of the terrain, water and stairs. The coordinates were searched
 * against world.json and nav.bin of the deployed game, the ground, houses and furniture that the city generator draws, the models of the
 * landmarks, the geometry of the other modules and the points of public/content, then frozen here. tests/places/ku_campus_props_b5.test.ts
 * repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b5';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 120;

/** Clearances that every footprint keeps, metres. Vending machines and parcel lockers have a wall behind them, see BACK_GAP_M. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** A vending machine or a parcel locker turns its flat back to a wall and leaves this much between them. */
export const BACK_GAP_M = [0.1, 0.3] as const;
/** Width that stays free for people. Half of it lies on each side of a walking line of nav.bin, all of it before a used side. */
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
/** Steepest ground below a footprint, as rise over run. */
export const MAX_SLOPE = 0.05;
/** Largest distance between the drawn ground and the base of a prop, metres. */
export const MAX_GAP_M = 0.02;

export type PropKind = 'vending_machine' | 'parcel_locker' | 'notice_kiosk' | 'flower_planter';
export type PropZone =
  | 'science_library' | 'student_union' | 'dormitory' | 'science_campus' | 'education_hall' | 'tiger_plaza' | 'beophu' | 'chamsari' | 'engineering'
  | 'central_plaza' | 'minju_plaza' | 'hana_square' | 'main_gate' | 'science_plaza' | 'korea_univ_station' | 'business_plaza';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** plane: leans with the slope. upright: tall furniture that was set plumb and only turns about y. */
  readonly footing: 'plane' | 'upright';
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  vending_machine: { asset: 'props.ku_crimson_vending_machine', width: 0.988, height: 1.85, depth: 0.845, footing: 'upright' },
  parcel_locker: { asset: 'props.ku_parcel_locker_kiosk', width: 1.95, height: 1.95, depth: 0.576, footing: 'upright' },
  notice_kiosk: { asset: 'props.ku_campus_notice_kiosk', width: 1.677, height: 2.15, depth: 0.864, footing: 'upright' },
  flower_planter: { asset: 'props.ku_street_flower_planter', width: 1.4, height: 0.99, depth: 0.792, footing: 'plane' },
};
export const PROP_KINDS: readonly PropKind[] = ['vending_machine', 'parcel_locker', 'notice_kiosk', 'flower_planter'];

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

export const VENDING_SITES = sites('vending_machine', [
  ['science_library', '과학도서관 서쪽 외벽 앞', -705.54, 445.62, -1.03, 0],
  ['student_union', '학생회관 앞마당, 4.18기념관 북서쪽 외벽 앞', -125.22, 150.9, -0.687, 0],
  ['dormitory', '안암학사 고시동 외벽 앞', -514.98, -426.48, -2.229, 0],
  ['science_campus', '자연계 생활관 외벽 앞, 보행로 교차점 옆', -616.41, 413.71, -1.929, 0],
  ['education_hall', '중앙도서관 동편, 사범대학 본관 외벽 앞', 54.47, -312.24, 0.845, 0],
]);
export const LOCKER_SITES = sites('parcel_locker', [
  ['student_union', '학생회관 건너편, 4.18기념관 남쪽 날개 외벽 앞', -124.95, 168.8, -0.687, 0],
  ['tiger_plaza', '타이거플라자 남쪽 보행로 옆, 이웃 건물 외벽 앞', -322.53, 38.05, 1.612, 0],
  ['beophu', '법후 북악산로 뒷골목, 원룸 건물 외벽 앞', 98.38, -539.93, -2.863, 0],
  ['chamsari', '참살이길 동쪽 상가 옆, 붉은 벽돌 외벽 앞', -390.82, 493.16, 3.142, 0],
  ['engineering', '자연계 공학관 외벽 앞', -744.99, 494.59, 2.094, 0],
]);
export const KIOSK_SITES = sites('notice_kiosk', [
  ['central_plaza', '중앙광장 동편 산책로 옆 잔디, 광장을 보는 자리', 20, -33, -1.475, 0],
  ['minju_plaza', '민주광장 북쪽 보행로 옆', -115.5, 106.5, -2.302, 0],
  ['hana_square', '하나스퀘어 광장 남쪽 보행로 옆', -723.5, 403.5, -2.626, 0],
  ['main_gate', '정문 서편 담장 안쪽 산책로 옆 잔디', -16, 43.5, -2.278, 0],
  ['science_plaza', '사이언스플라자 가운데 포장 광장', -618, 515, 2.705, 0],
]);
/** Four pairs, side by side along the edge of a way: 01 and 02, 03 and 04, 05 and 06, 07 and 08. */
export const PLANTER_SITES = sites('flower_planter', [
  ['korea_univ_station', '고려대역 서쪽 보도 가장자리, 북편', 156.6, -122.37, -2.28, 0.13],
  ['korea_univ_station', '고려대역 서쪽 보도 가장자리, 남편', 159.4, -125.63, -2.28, 0.13],
  ['business_plaza', '경영대학 광장 산책로 옆, 북편', 14.41, -253.62, 0.855, 0],
  ['business_plaza', '경영대학 광장 산책로 옆, 남편', 11.59, -250.38, 0.855, 0],
  ['hana_square', '하나스퀘어 북쪽 길가 넓은 보도, 동편', -743.13, 347.93, 0.52, 0],
  ['hana_square', '하나스퀘어 북쪽 길가 넓은 보도, 서편', -746.87, 350.07, 0.52, 0],
  ['student_union', '학생회관 앞 포장 마당, 동편', -144.61, 151.36, 0.869, 0],
  ['student_union', '학생회관 앞 포장 마당, 서편', -147.39, 154.64, 0.869, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...VENDING_SITES, ...LOCKER_SITES, ...KIOSK_SITES, ...PLANTER_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
