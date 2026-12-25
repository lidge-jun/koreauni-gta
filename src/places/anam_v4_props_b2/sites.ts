/**
 * Placements of the independent GameModule 'anam_v4_props_b2': coffee kiosks, recycling stations, stone lanterns and payphone booths at nineteen
 * spots on the Korea University campus and in the streets of Anam.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk, and clear of doors, openings of the terrain, water and stairs. The coordinates were searched
 * against public/data/world.json and nav.bin, the ground and furniture that the city generator draws, the geometry of the other modules and the
 * points of public/content, then frozen here. tests/places/anam_v4_props_b2.test.ts repeats the checks.
 */
export const MODULE_NAME = 'anam_v4_props_b2';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** A recycling station turns its flat back to a wall and leaves this much between them. */
export const BACK_GAP_M = [0.3, 0.7] as const;
/** Width that stays free for people. Half of it lies on each side of a walking line of nav.bin, all of it before the used side of a prop. */
export const MIN_PASSAGE_M = 1.8;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.35;
export const MIN_CROSSING_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1;
/** From trees, lamps, furniture and everything that other modules draw. */
export const MIN_PROP_CLEARANCE_M = 0.5;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 3;
/** Stone lanterns from the monument, the lanterns and the signposts of campus_monuments. */
export const MIN_MONUMENT_CLEARANCE_M = 8;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 4;

/** Steepest ground on which a prop stands, as rise over run. */
export const MAX_SLOPE = 0.035;
/** Largest distance between the drawn ground and the base of a prop, metres. */
export const MAX_GAP_M = 0.015;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type PropKind = 'coffee_kiosk' | 'recycling_station' | 'stone_lantern' | 'payphone_booth';
export type PropZone =
  | 'chamsari' | 'science_library' | 'korea_univ_station' | 'main_hall' | 'minju_plaza' | 'centennial_hall' | 'hana_square' | 'beophu' | 'inchon_hall'
  | 'central_plaza_top' | 'anam_station' | 'anam_hospital';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}

/** The kiosk counts with its awning, whose lower edge hangs at 1.55 m. */
export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  coffee_kiosk: { asset: 'props.ku_street_coffee_kiosk', width: 2.2, height: 2.45, depth: 2.46 },
  recycling_station: { asset: 'props.ku_recycling_station', width: 2.1, height: 1.15, depth: 0.68 },
  stone_lantern: { asset: 'props.ku_campus_stone_lantern', width: 0.9, height: 2.25, depth: 0.9 },
  payphone_booth: { asset: 'props.ku_korean_payphone_booth', width: 0.986, height: 2.25, depth: 0.95 },
};
export const PROP_KINDS: readonly PropKind[] = ['coffee_kiosk', 'recycling_station', 'stone_lantern', 'payphone_booth'];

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

export const KIOSK_SITES = sites('coffee_kiosk', [
  ['chamsari', '참살이길 남쪽 끝, 안암로와 만나는 모퉁이 안쪽', -394.0, 570.2, 0.075, 0],
  ['science_library', '과학도서관 서쪽, 하나스퀘어로 가는 광장 외곽', -736.5, 428.5, 0.243, 0],
  ['korea_univ_station', '고려대역 3번 출구 남쪽 보도 안쪽', 214.25, -224, -1.481, 0],
]);
export const RECYCLING_SITES = sites('recycling_station', [
  ['main_hall', '본관 북서쪽 외벽 앞', -161.1, -151.55, -2.298, 0],
  ['minju_plaza', '민주광장 옆 4.18기념관 외벽 앞', -109.92, 121.57, 2.458, 0],
  ['centennial_hall', '백주년기념삼성관 남동쪽 외벽 앞', 70.5, -131.4, 0.96, 0],
  ['hana_square', '하나스퀘어 유리건물 남동쪽 외벽 앞', -763.08, 409.23, 0.531, 0],
  ['chamsari', '참살이길 남쪽 옆 골목 상가 외벽 앞', -389.6, 508.44, 0, 0],
  ['beophu', '법후 종암로5길 상가 외벽 앞', -57.82, -410.04, -2.824, 0],
]);
export const LANTERN_SITES = sites('stone_lantern', [
  ['inchon_hall', '인촌기념관 남쪽 산책로 서편', -330.5, -109.25, 0.928, 0],
  ['inchon_hall', '인촌기념관 남쪽 산책로 동편', -326, -105.75, -2.214, 0],
  ['main_hall', '본관 서측 돌길', -180.8, -132.4, -2.289, 0],
  ['main_hall', '본관 동측 돌길', -120.2, -159.4, -0.965, 0],
  ['central_plaza_top', '중앙광장에서 백주년기념관으로 오르는 계단 위 서편', 26.6, -87, -0.727, 0],
  ['central_plaza_top', '중앙광장에서 백주년기념관으로 오르는 계단 위 동편', 34.2, -83, -2.34, 0],
]);
export const PAYPHONE_SITES = sites('payphone_booth', [
  ['anam_station', '안암역 3번 출구 동쪽 길가', -369, 231.5, -1.552, 0],
  ['korea_univ_station', '고려대역 4번 출구 남쪽 보도 안쪽', 224.5, -145, 1.878, PAVEMENT_LIFT_M],
  ['anam_hospital', '고대안암병원 앞 정류장 옆 보도 안쪽', -628.4, 235.4, -3.137, 0],
  ['beophu', '법후 종암로5길 상가 앞', -71.5, -421, 1.912, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...KIOSK_SITES, ...RECYCLING_SITES, ...LANTERN_SITES, ...PAYPHONE_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
