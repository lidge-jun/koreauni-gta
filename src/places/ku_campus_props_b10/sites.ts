/**
 * Placements of the independent GameModule 'ku_campus_props_b10': granite bollards with the tiger crest, mailboxes, newspaper stands and coffee
 * carts at twenty spots on the Korea University campus and in the streets of Anam, five of each kind.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk and buses drive, and clear of walls, doors, openings of the terrain, water and stairs. The
 * coordinates were searched against world.json and nav.bin of the deployed game, the ground and furniture that the city generator draws, the
 * models and collision meshes of the landmarks, the geometry and placements of the other modules and the points of public/content, then frozen
 * here. tests/places/ku_campus_props_b10.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b10';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** From the doors of landmarks and surveyed shops. */
export const MIN_DOOR_CLEARANCE_M = 3.5;
/** A coffee cart draws a queue, so it keeps this from every door, and from every wall of a house, because a house may have its door anywhere. */
export const MIN_CART_DOOR_CLEARANCE_M = 4.5;
/** Width that stays free for people. */
export const MIN_PASSAGE_M = 1.8;
/** Open ground before the counter of a coffee cart. */
export const MIN_CART_QUEUE_M = 3;
/** From the middle of every walking line of nav.bin. Half a passage would be 0.9 m. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.2;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.6;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1.5;
/** From trees, lamps, poles and furniture of the city, landmarks and everything that other modules draw. */
export const MIN_PROP_CLEARANCE_M = 0.8;
/** From the props that other modules place. */
export const MIN_MODULE_CLEARANCE_M = 2;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 3.5;
/** From the marks of missions that people pass. */
export const MIN_MISSION_CLEARANCE_M = 1.8;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 6;
/** Between the middles of a prop and of anything of the same use that another module places: bollards, mailboxes, newspaper stands and coffee. */
export const MIN_SIMILAR_CLEARANCE_M = 25;
/** Between the middles of a coffee cart and of a stall or truck that sells food. */
export const MIN_FOOD_CLEARANCE_M = 10;

/** Largest difference in height of the ground below a bollard, a mailbox or a newspaper stand, metres. They stand plumb. */
export const MAX_RELIEF_M = 0.024;
/** Steepest ground on which a coffee cart leans, as rise over run. */
export const MAX_SLOPE = 0.035;
/** Largest distance between the base of a prop and the drawn ground, upwards or downwards, metres. */
export const MAX_CONTACT_GAP_M = 0.03;
/** A plumb prop stands this far below the lowest ground of its footprint, so that no light shows under it. */
export const SINK_M = 0.005;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type PropKind = 'tiger_bollard' | 'mailbox' | 'newspaper_stand' | 'coffee_cart';
export type PropZone =
  | 'main_gate' | 'central_plaza' | 'main_hall' | 'minju_plaza' | 'science' | 'anam_station' | 'chamsari' | 'hospital' | 'beophu'
  | 'central_library' | 'student_union' | 'sk_future' | 'medical_college' | 'science_plaza' | 'nokji';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** The middles of the feet, metres: to both sides of the middle, and ahead of and behind it along z. Null for things that stand plumb on their whole base. */
  readonly contact: { readonly halfTrack: number; readonly front: number; readonly back: number } | null;
}

/** Crest, slot, front pages and counter look towards +z. The cart stands on two legs towards -x and on two wheels towards +x. */
export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  tiger_bollard: { asset: 'props.ku_campus_stone_tiger_bollard', width: 0.45, height: 1.05, depth: 0.45, contact: null },
  mailbox: { asset: 'props.ku_anam_korean_mailbox', width: 0.52, height: 1.45, depth: 0.44, contact: null },
  newspaper_stand: { asset: 'props.ku_campus_newspaper_stand', width: 0.82, height: 1.35, depth: 0.52, contact: null },
  coffee_cart: { asset: 'props.ku_anam_campus_coffee_cart', width: 1.6, height: 2.15, depth: 0.95, contact: { halfTrack: 0.52, front: 0.36, back: -0.36 } },
};
export const PROP_KINDS: readonly PropKind[] = ['tiger_bollard', 'mailbox', 'newspaper_stand', 'coffee_cart'];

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

export const BOLLARD_SITES = sites('tiger_bollard', [
  ['main_gate', '정문 남서쪽 산책로와 잔디의 경계', -12.3, 24.95, -0.544, 0],
  ['central_plaza', '중앙광장 남쪽 산책로와 잔디의 경계', -38.5, 59, 0.94, 0],
  ['main_hall', '본관 동쪽 뜰의 산책로와 잔디의 경계', -109.35, -130.9, -2.293, 0],
  ['minju_plaza', 'SK미래관 남쪽 민주광장 가장자리, 산책로 경계', -119.5, 124.5, -0.661, 0],
  ['science', '이공계 하나스퀘어 남쪽 보행로 경계', -732.7, 442.3, -1.328, 0],
]);
export const MAILBOX_SITES = sites('mailbox', [
  ['main_gate', '고려대역 6번 출구에서 정문으로 가는 안암로 보도', 134.09, -131.81, 0.783, PAVEMENT_LIFT_M],
  ['anam_station', '안암역 서쪽 고려대로 보도', -520.4, 204.4, 0.049, PAVEMENT_LIFT_M],
  ['chamsari', '참살이길 남쪽 들머리, 안암로 보도', -388.45, 570.3, 0.986, PAVEMENT_LIFT_M],
  ['hospital', '고대안암병원 앞 고려대로 보도', -719.15, 209.45, 0.008, PAVEMENT_LIFT_M],
  ['beophu', '법후 북동쪽 북악산로 보도, 체육생활관 앞', 68.95, -433.8, 0.585, PAVEMENT_LIFT_M],
]);
export const NEWSPAPER_SITES = sites('newspaper_stand', [
  ['central_library', '중앙도서관 남쪽 보행로 옆', -19.55, -252.85, -0.727, 0],
  ['student_union', '한투스퀘어 학생회관 남동쪽 보행로 옆', -159.75, 169.1, 0.87, 0],
  ['sk_future', 'SK미래관 남서쪽, 대강당 앞 보행로 옆', -180.85, 89.35, -0.735, 0],
  ['science', '이공계 공학관 북동쪽 산책로 옆', -750.5, 456.5, -1.966, 0],
  ['medical_college', '의학도서관 북서쪽 의료원 캠퍼스 보행로 옆', -715.1, 13.2, -1.849, 0],
]);
/** The ground before the counters is open for at least MIN_CART_QUEUE_M. */
export const CART_SITES = sites('coffee_cart', [
  ['main_gate', '정문 남서쪽 잔디마당, 산책로 옆', -8, 34.9, -1.603, 0],
  ['minju_plaza', '민주광장 북서쪽 포장 공터', -145.7, 106, 2.943, 0],
  ['chamsari', '참살이길 남쪽 들머리 서편 공터', -429.35, 620.3, -1.752, 0],
  ['science_plaza', '이공계 하나스퀘어 광장 동쪽 포장 공터', -684.8, 372.5, -1.034, 0],
  ['nokji', '녹지운동장 북동쪽, 화정체육관 동편 광장', -759.95, -431.7, 2.507, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...BOLLARD_SITES, ...MAILBOX_SITES, ...NEWSPAPER_SITES, ...CART_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
