/**
 * Placements of the independent GameModule 'ku_campus_props_b11': bronze sundials, convex traffic mirrors, capsule toy stands and granite
 * benches at twenty spots on the Korea University campus and in the streets of Anam.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk and buses drive, and clear of walls, doors, openings of the terrain, water and stairs. The
 * coordinates were searched against world.json and nav.bin of the deployed game, the ground and furniture that the city generator draws, the
 * collision meshes of the landmarks, the geometry and placements of the other modules and the points of public/content, then frozen here.
 * tests/places/ku_campus_props_b11.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b11';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;
/** Nearer than this a prop shows its full model (LOD0), and beyond the second distance its light one (LOD1) again, metres. */
export const FULL_DISTANCE_M = 28;
export const LIGHT_DISTANCE_M = 34;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
/** From the doors of landmarks and surveyed shops. */
export const MIN_DOOR_CLEARANCE_M = 3.5;
/** People stand before a capsule toy stand, so it keeps more. */
export const MIN_STAND_DOOR_CLEARANCE_M = 4.5;
/** Width that stays free for people. */
export const MIN_PASSAGE_M = 1.8;
/** From the middle of every walking line of nav.bin. Half a passage would be 0.9 m. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.2;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.6;
/** From kerbs and every other edge of the drawn ground. */
export const MIN_KERB_CLEARANCE_M = 0.2;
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
/** A bench keeps this from every other bench and picnic table, and a sundial this from the trunk of a tree. */
export const MIN_BENCH_CLEARANCE_M = 6;
export const MIN_SHADE_CLEARANCE_M = 4;
/** A sundial keeps this from sculptures, monuments and clocks. */
export const MIN_ART_CLEARANCE_M = 8;
/** A capsule toy stand keeps this from food stalls, food trucks, bus stops, bins and vending machines. */
export const MIN_STALL_CLEARANCE_M = 5;
/** Farthest a mirror stands from the corner or bend of the road that it shows. */
export const MAX_CORNER_DISTANCE_M = 12;

/** Largest difference in height of the ground below the base of a sundial or a mirror, metres. They stand plumb. */
export const MAX_RELIEF_M = 0.024;
/** Steepest ground on which a bench or a capsule toy stand leans, as rise over run. */
export const MAX_SLOPE = 0.035;
/** Largest distance between the base of a prop and the drawn ground, upwards or downwards, metres. */
export const MAX_CONTACT_GAP_M = 0.03;
/** A plumb prop stands this far below the lowest ground of its base, so that no light shows under it. */
export const SINK_M = 0.005;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type PropKind = 'sundial' | 'convex_mirror' | 'capsule_stand' | 'granite_bench';
export type PropZone =
  | 'main_hall' | 'central_library' | 'inchon_hall' | 'hana_square' | 'nokji' | 'central_plaza' | 'minju_plaza' | 'sasaek_garden' | 'aegineung' | 'medical_garden'
  | 'chamsari' | 'anam_alley' | 'godae_front' | 'beophu' | 'science_gate' | 'anam_station';

export interface PropSpec {
  readonly asset: string;
  /** Size of both models as measured with Box3, metres. They stand on y = 0, centred on x and z, and their front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** The part of the outline that stands on the ground. */
  readonly base: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number };
  /** The middles of the feet: to both sides of the middle, and ahead of and behind it along z. Null for things that stand plumb on their whole base. */
  readonly feet: { readonly halfTrack: number; readonly front: number; readonly back: number } | null;
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  /** An armillary sphere on an octagonal plinth. The crest is on the front. */
  sundial: { asset: 'props.ku_campus_bronze_sundial', width: 0.95, height: 1.35, depth: 0.95, base: { x0: -0.475, x1: 0.475, z0: -0.475, z1: 0.475 }, feet: null },
  /** The post stands on a plate at -x behind the glass, whose lower edge is 2 m above the ground. */
  convex_mirror: { asset: 'props.ku_anam_street_convex_mirror', width: 0.72, height: 2.65, depth: 0.45, base: { x0: -0.36, x1: -0.11, z0: -0.225, z1: 0.024 }, feet: null },
  /** Four castors. */
  capsule_stand: { asset: 'props.ku_anam_gacha_capsule_stand', width: 0.9, height: 1.45, depth: 0.5, base: { x0: -0.412, x1: 0.412, z0: -0.223, z1: 0.214 }, feet: { halfTrack: 0.389, front: 0.18, back: -0.188 } },
  /** Two slabs of granite carry the seat. */
  granite_bench: { asset: 'props.ku_campus_granite_wood_bench', width: 1.9, height: 0.88, depth: 0.72, base: { x0: -0.94, x1: 0.94, z0: -0.36, z1: 0.36 }, feet: { halfTrack: 0.887, front: 0.35, back: -0.35 } },
};
export const PROP_KINDS: readonly PropKind[] = ['sundial', 'convex_mirror', 'capsule_stand', 'granite_bench'];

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

/** The sun of the game reaches every dial for at least five of the seven hours from ten to four. */
export const SUNDIAL_SITES = sites('sundial', [
  ['main_hall', '본관 앞 남쪽 잔디, 진입로 옆', -161, -110.5, -2.319, 0],
  ['central_library', '중앙도서관 남쪽 포장 쉼터, 사색의 동산 맞은편 보행로 옆', -12.75, -246.75, -0.727, 0],
  ['inchon_hall', '인촌기념관 남쪽 산책로 옆 잔디', -320.25, -112.5, -2.214, 0],
  ['hana_square', '하나스퀘어 광장 남서쪽 산책로 옆 잔디', -727.5, 394.5, -2.66, 0],
  ['nokji', '녹지캠퍼스 의과대학 서쪽 정원 잔디', -615.5, 25.5, 2.442, 0],
]);
/** Each looks at the nearest road, beside a corner or a bend. */
export const MIRROR_SITES = sites('convex_mirror', [
  ['chamsari', '참살이길 북쪽 들머리, 고려대로22길과 24길이 만나는 모퉁이', -472, 235, 1.581, 0],
  ['anam_alley', '안암동 고려대로26길 골목이 꺾이는 곳의 바깥쪽 길가', -281.5, 340, -1.728, 0],
  ['beophu', '법후 북악산로 고갯길, 어린이집 앞길과 만나는 모퉁이 보도', -363, -334, -0.415, PAVEMENT_LIFT_M],
  ['science_gate', '이공계 북문 안쪽, 생명과학관 서관 옆 도로 모퉁이', -642, 292.5, -0.354, 0],
  ['godae_front', '고대앞 안암로20길과 제기로5가길 교차로 길가', 123.5, 125.5, -0.722, 0],
]);
export const CAPSULE_SITES = sites('capsule_stand', [
  ['chamsari', '참살이길 중앙 상가, 고려대로24길 서쪽 길가', -399.75, 387.75, 1.681, 0],
  ['anam_station', '안암역 3번 출구 동쪽 상가, 고려대로26길 초입', -367.5, 228, -3.068, 0],
  ['beophu', '법후 상가 북악산로29길 길가', 61.5, -531.75, 1.865, 0],
  ['godae_front', '정문 앞 상권 제기로5길 길가', 45.75, 108.75, -2.289, 0],
  ['chamsari', '참살이길 남쪽 상가 골목, 고려대로24길 남쪽 길가', -441, 519, 2.996, 0],
]);
export const BENCH_SITES = sites('granite_bench', [
  ['central_plaza', '중앙광장 남쪽 산책로 옆 잔디 가장자리', -34.5, 55.5, 0.76, 0],
  ['minju_plaza', '민주광장 북쪽 포장 쉼터, 보행로 옆', -129.75, 113.25, 0.52, 0],
  ['sasaek_garden', '사색의 동산 동쪽 포장 보행로 옆', 3, -223.5, -0.834, 0],
  ['aegineung', '애기능동산 가운데 산책로 옆 잔디', -633, 468, -2.661, 0],
  ['medical_garden', '의과대학과 의학도서관 사이 정원, 순환로 옆 잔디', -629, 31.5, -2.207, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...SUNDIAL_SITES, ...MIRROR_SITES, ...CAPSULE_SITES, ...BENCH_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
