/**
 * Placements of the independent GameModule 'ku_hero_props': crimson shuttle buses, stands of the student newspaper, granite drinking fountains
 * and crimson benches at twenty-one spots on the Korea University campus.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk and buses drive, and clear of walls, doors, openings of the terrain, water and stairs. The
 * coordinates were searched against public/data/world.json and nav.bin, the ground and furniture that the city generator draws, the collision
 * meshes of the landmarks, the geometry and placements of the other modules and the points of public/content, then frozen here.
 * tests/places/ku_hero_props.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_hero_props';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** Width that stays free for people. */
export const MIN_PASSAGE_M = 1.8;
/** From the middle of every walking line of nav.bin. Half a passage would be 0.9 m. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.2;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.6;
export const MIN_CROSSING_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1;
/** From trees, lamps, furniture, collision meshes and everything that other modules draw. */
export const MIN_PROP_CLEARANCE_M = 0.6;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 3.5;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 6;
/** What a bus keeps on top of all of these. */
export const BUS_EXTRA_M = 0.4;

/** Largest difference in height of the ground below the footprint of a stand, a fountain or a bench, metres. */
export const MAX_RELIEF_M = 0.06;
/** Largest distance between a wheel of a bus or a foot of a bench and the drawn ground, metres. */
export const MAX_CONTACT_GAP_M = 0.03;
/** Steepest plane on which a bus or a bench stands, as rise over run. */
export const MAX_SLOPE = 0.035;
/** A plumb prop stands this far below the lowest ground of its footprint, so that no light shows under it. */
export const SINK_M = 0.01;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type PropKind = 'shuttle_bus' | 'newspaper_stand' | 'granite_fountain' | 'campus_bench';
export type PropZone =
  | 'alumni_hall' | 'science_plaza' | 'main_gate' | 'central_plaza' | 'minju_plaza' | 'sk_future' | 'hana_square' | 'beophu' | 'inchon_trail' | 'street_run'
  | 'law' | 'aegineung' | 'humanities' | 'business';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** Where wheels or feet touch the ground, metres: to both sides of the middle, and ahead of and behind it along z. Null for things that stand flat and plumb. */
  readonly contact: { readonly halfTrack: number; readonly front: number; readonly back: number } | null;
}

/** The doors of the bus are on its right, towards -x. The bench has its back towards -z. */
export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  shuttle_bus: { asset: 'props.ku_crimson_shuttle_bus', width: 2.492, height: 2.885, depth: 6.8, contact: { halfTrack: 0.98, front: 2.1, back: -1.62 } },
  newspaper_stand: { asset: 'props.ku_newspaper_stand', width: 0.596, height: 1.25, depth: 0.466, contact: null },
  granite_fountain: { asset: 'props.ku_granite_fountain', width: 0.802, height: 1.05, depth: 0.639, contact: null },
  campus_bench: { asset: 'props.ku_crimson_campus_bench', width: 1.8, height: 0.949, depth: 0.833, contact: { halfTrack: 0.86, front: 0.31, back: -0.28 } },
};
export const PROP_KINDS: readonly PropKind[] = ['shuttle_bus', 'newspaper_stand', 'granite_fountain', 'campus_bench'];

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

/** Both bays lie on level paving beside a campus road. The doors look onto open ground. */
export const SHUTTLE_BUS_SITES = sites('shuttle_bus', [
  ['alumni_hall', '교우회관 앞 북쪽 주차 마당의 셔틀 대기 자리', 148.5, -406.5, 2.443, 0],
  ['science_plaza', '자연계 중앙광장 남서쪽, 신공학관 앞 셔틀 회차 자리', -630, 626, -2.618, 0],
]);
export const NEWSPAPER_STAND_SITES = sites('newspaper_stand', [
  ['main_gate', '정문 남서쪽 보행로 가장자리', -7, 10.5, 2.679, 0],
  ['central_plaza', '중앙광장 남쪽 산책로 가장자리', -45.25, 13.25, -2.744, 0],
  ['minju_plaza', '민주광장 남쪽 4.18기념관 옆 보행로', -97.25, 152.25, 0.881, 0],
  ['sk_future', 'SK미래관 남쪽 보행로 가장자리', -128.75, 105, -2.516, 0],
  ['hana_square', '하나스퀘어 광장 남쪽 보행로', -715.75, 399, -2.626, 0],
  ['beophu', '법후 입구 북악산로 북쪽 보행로 가장자리', -46.75, -385, 0.346, 0],
]);
export const GRANITE_FOUNTAIN_SITES = sites('granite_fountain', [
  ['central_plaza', '중앙광장 동쪽 산책로 가장자리', 35.5, -72, 0.844, 0],
  ['minju_plaza', '민주광장 북동쪽 보행로 가장자리', -84.5, 65.25, 0.882, 0],
  ['hana_square', '하나스퀘어 광장 남서쪽 보행로', -727.75, 414.75, -1.26, 0],
  ['inchon_trail', '인촌기념관 앞 다람쥐길 러닝 코스 옆', -257.75, -161.25, 1.519, 0],
  ['street_run', '안암로 러닝 코스 출발점 옆 보도', -16, 58.75, -2.257, PAVEMENT_LIFT_M],
]);
export const CAMPUS_BENCH_SITES = sites('campus_bench', [
  ['central_plaza', '중앙광장 동쪽 바깥 산책로 옆 잔디', 39.25, -51, -1.722, 0],
  ['street_run', '안암로 산책로 옆 잔디', -36.25, 66.25, -1.854, 0],
  ['law', '법학관 하늘정원 옆 산책로 잔디', -100.5, -281, -1.945, 0],
  ['minju_plaza', '민주광장 서쪽, 건물을 등진 자리', -137.75, 124.5, 2.457, 0],
  ['hana_square', '하나스퀘어 셔틀 정류장 옆 잔디 가장자리', -697, 388.5, -2.626, 0],
  ['aegineung', '애기능동산 산책로 옆 잔디', -638.5, 454.5, 0.492, 0],
  ['humanities', '문과대학 언덕길 옆 잔디', -192.75, -24.25, -2.265, 0],
  ['business', '경영대학 광장 산책로 옆 잔디', 45.25, -210.25, -2.303, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...SHUTTLE_BUS_SITES, ...NEWSPAPER_STAND_SITES, ...GRANITE_FOUNTAIN_SITES, ...CAMPUS_BENCH_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
