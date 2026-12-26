/**
 * Placements of the independent GameModule 'ku_campus_props_b6': solar charging benches, cash machine booths, campus map boards and recycling
 * bins at twenty spots on the Korea University campus and in the streets of Anam.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk and buses drive, and clear of walls, doors, openings of the terrain, water and stairs. The
 * coordinates were searched against world.json and nav.bin of the deployed game, the ground and furniture that the city generator draws, the
 * collision meshes of the landmarks, the geometry and placements of the other modules and the points of public/content, then frozen here.
 * tests/places/ku_campus_props_b6.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b6';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** From the doors of landmarks and surveyed shops. */
export const MIN_DOOR_CLEARANCE_M = 3.5;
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
export const MIN_MISSION_CLEARANCE_M = 1.8;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 6;
/** A charging bench keeps this from every other bench and picnic table, and its solar panel this from the trunk of a tree. */
export const MIN_BENCH_CLEARANCE_M = 6;
export const MIN_SHADE_CLEARANCE_M = 2.5;
/** A map board keeps this from notice boards, poster pillars, college stones and guide kiosks. */
export const MIN_SIGN_CLEARANCE_M = 10;
/** A recycling bin keeps this from food stalls, food trucks, bus stops and other bins. */
export const MIN_STALL_CLEARANCE_M = 5;

/** Largest difference in height of the ground below a booth, a board or a bin, metres. They stand plumb. */
export const MAX_RELIEF_M = 0.024;
/** Steepest ground on which a bench leans, as rise over run. */
export const MAX_SLOPE = 0.035;
/** Largest distance between the base of a prop and the drawn ground, upwards or downwards, metres. */
export const MAX_CONTACT_GAP_M = 0.03;
/** A plumb prop stands this far below the lowest ground of its footprint, so that no light shows under it. */
export const SINK_M = 0.005;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type PropKind = 'charging_bench' | 'atm_booth' | 'map_board' | 'trash_bin';
export type PropZone =
  | 'central_plaza' | 'minju_plaza' | 'business' | 'inchon_hall' | 'hana_square' | 'main_gate' | 'east_entrance' | 'jeonggyeong_gate' | 'science_gate' | 'hospital_entrance'
  | 'chamsari' | 'godae_front' | 'anam_ogeori' | 'beophu' | 'hospital_street';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** The middles of the feet, metres: to both sides of the middle, and ahead of and behind it along z. Null for things that stand plumb on their whole base. */
  readonly contact: { readonly halfTrack: number; readonly front: number; readonly back: number } | null;
}

/** The bench stands on two slabs of stone, each 0.16 m wide and as deep as the bench. The solar panel lies on the one towards +x. */
export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  charging_bench: { asset: 'props.ku_campus_charging_bench', width: 2, height: 0.903, depth: 0.702, contact: { halfTrack: 0.92, front: 0.35, back: -0.35 } },
  atm_booth: { asset: 'props.ku_korean_atm_booth', width: 1.06, height: 2.1, depth: 0.972, contact: null },
  map_board: { asset: 'props.ku_campus_map_board', width: 1.439, height: 1.75, depth: 0.463, contact: null },
  trash_bin: { asset: 'props.ku_anam_street_trash_bin', width: 0.812, height: 1.05, depth: 0.473, contact: null },
};
export const PROP_KINDS: readonly PropKind[] = ['charging_bench', 'atm_booth', 'map_board', 'trash_bin'];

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

/** The sun of the game reaches every panel for at least five of the seven hours from ten to four. */
export const CHARGING_BENCH_SITES = sites('charging_bench', [
  ['central_plaza', '중앙광장 남쪽 산책로 옆, 호랑이길 쪽 잔디 가장자리', -20.8, 41.6, 0.76, 0],
  ['minju_plaza', '민주광장 남서쪽, 4.18기념관과 한투스퀘어 사이 보행로 쉼터', -130.6, 149.65, -0.689, 0],
  ['business', '경영대학 광장 동쪽, 경영본관과 LG-POSCO경영관 앞 산책로', 53.5, -225, 0.839, 0],
  ['inchon_hall', '인촌기념관 남서쪽 산책로 쉼터', -324.5, -118.25, 0.928, 0],
  ['hana_square', '하나스퀘어 북쪽, 아산이학관 앞 산책로', -730.5, 347.5, 0.534, 0],
]);
export const ATM_BOOTH_SITES = sites('atm_booth', [
  ['godae_front', '고대앞 상가 제기로5길 보행로 가장자리', 56.05, 95.95, -2.281, 0],
  ['minju_plaza', '한투스퀘어 학생회관 남동쪽, 민주광장으로 가는 보행로', -157.5, 167, 0.868, 0],
  ['business', '중앙도서관 동쪽, 경영대학 광장으로 가는 보행로', -17.25, -250.75, -0.727, 0],
  ['hana_square', '하나스퀘어 광장 남쪽, 과학도서관 앞 보행로', -710.5, 396, -2.626, 0],
]);
export const MAP_BOARD_SITES = sites('map_board', [
  ['main_gate', '정문 남서쪽, 호랑이길에서 캠퍼스로 들어오는 산책로', -42.5, 71, 1.145, 0],
  ['east_entrance', '고려대역에서 정문으로 오는 안암로 동쪽 진입로', 209.16, -228.75, -1.564, PAVEMENT_LIFT_M],
  ['jeonggyeong_gate', '국제관 앞, 정경대 후문과 안암역 쪽에서 올라오는 길', -315.3, 27.8, 0.854, 0],
  ['science_gate', '자연계 캠퍼스 북문 안쪽, 이공계와 하나스퀘어로 가는 길', -577.5, 290.5, -1.467, 0],
  ['hospital_entrance', '화정체육관 동쪽 진입로', -759.5, -424.5, 2.677, 0],
]);
export const TRASH_BIN_SITES = sites('trash_bin', [
  ['chamsari', '참살이길 서쪽 골목 들머리, 고려대로24길 인근 보도', -502.04, 510.1, -2.638, 0],
  ['chamsari', '참살이길 남쪽 들머리, 안암오거리 북쪽 보도', -398.65, 586.1, -1.684, 0],
  ['godae_front', '고대앞 안암로 동쪽 보도', 93.52, -35.57, 1.808, 0],
  ['anam_ogeori', '안암오거리 동쪽, 약령시로 초입 보도', -417.35, 642.12, -1.005, 0],
  ['beophu', '법후 원룸촌 북악산로29길', 67.5, -513.25, 1.867, 0],
  ['hospital_street', '안암병원 앞 고려대로 보도', -706.75, 209.25, 0.008, PAVEMENT_LIFT_M],
]);
export const PROP_SITES: readonly PropSite[] = [...CHARGING_BENCH_SITES, ...ATM_BOOTH_SITES, ...MAP_BOARD_SITES, ...TRASH_BIN_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
