/**
 * Destinations, placements and rules of the independent GameModule 'ku_campus_wayfinding': twelve fingerposts at the forks of the footpaths of
 * Korea University. Every arrow points to the real place of its destination on the map and names the distance as the crow flies.
 *
 * The destinations are the middles of the buildings, squares and gates of public/data/world.json. Every post was searched on world.json and nav.bin
 * together with the ground and furniture that the city draws, the collision meshes of the landmarks, and everything that the other modules draw and
 * answer, then frozen here. tests/places/ku_campus_wayfinding.test.ts repeats the checks. The posts have no collider, no prompt and no light source.
 *
 * North is -z and east is +x. Frame of a post: its axis at the origin, y up from the ground below the axis.
 */
export const MODULE_NAME = 'ku_campus_wayfinding';

/** Posts are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 3;
export const MAX_TRIANGLES = 10_000;

/** Radius of the granite base, metres. */
export const BASE_R_M = 0.34;
/** Heights of the middle of the arrows above the ground, metres, from the lowest one up. */
export const TIER_Y_M = [2.05, 2.28, 2.51, 2.74] as const;

/** Clearances from the edge of the base, metres. */
export const MIN_WALL_CLEARANCE_M = 1.6;
export const MIN_DOOR_CLEARANCE_M = 3.5;
export const MIN_ROAD_CLEARANCE_M = 1.5;
/** From every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.5;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
/** From trees, lamps, benches, shrubs and beds of the city, and from the models and collision meshes of the landmarks. */
export const MIN_PROP_CLEARANCE_M = 1.5;
/** From everything that another module sets up near the ground. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 2.5;
/** From every spot that answers E. */
export const MIN_SPOT_CLEARANCE_M = 3.5;
/** From places of missions and activities in public/content. */
export const MIN_MISSION_CLEARANCE_M = 1.8;
/** A post belongs to its fork: distance from the edge of the base to the middle of the fork, metres. */
export const FORK_DISTANCE_M = [1.6, 6] as const;

/** Largest difference in height of the drawn ground below one base, metres. */
export const MAX_RELIEF_M = 0.06;
/** Largest gap between the lowest course of the base and the ground along its edge, metres. */
export const MAX_FOOT_GAP_M = 0.02;

// ---- destinations

export interface WayfindingTarget {
  readonly name: string;
  readonly english: string;
  /** Where the arrows point, metres. */
  readonly x: number;
  readonly z: number;
}

export type TargetId =
  | 'main_gate' | 'central_plaza' | 'main_hall' | 'inchon_hall' | 'sk_future_hall' | 'samsung_hall' | 'business_plaza' | 'central_library'
  | 'school_of_law' | 'liberal_arts' | 'political_science' | 'minju_plaza' | 'memorial_418' | 'student_union' | 'anam_station' | 'chamsari'
  | 'hana_square' | 'science_library' | 'engineering' | 'aegineung' | 'life_sciences' | 'tiger_dome' | 'anam_hospital';

export const TARGETS: Readonly<Record<TargetId, WayfindingTarget>> = {
  main_gate: { name: '정문', english: 'Main Gate', x: 1.4, z: -1.2 },
  central_plaza: { name: '중앙광장', english: 'Central Plaza', x: -53.1, z: -49.2 },
  main_hall: { name: '본관', english: 'Main Hall', x: -161.3, z: -140.4 },
  inchon_hall: { name: '인촌기념관', english: 'Inchon Memorial Hall', x: -300.8, z: -169.4 },
  sk_future_hall: { name: 'SK미래관', english: 'SK Future Hall', x: -128.2, z: 33.8 },
  samsung_hall: { name: '백주년기념삼성관', english: 'Centennial Samsung Hall', x: 22.9, z: -141.6 },
  business_plaza: { name: '경영광장', english: 'Business School Plaza', x: 51.1, z: -231.8 },
  central_library: { name: '중앙도서관', english: 'Central Library', x: -3.1, z: -299.5 },
  school_of_law: { name: 'CJ법학관', english: 'School of Law', x: -51.9, z: -334.1 },
  liberal_arts: { name: '문과대학', english: 'College of Liberal Arts', x: -216.3, z: -52.6 },
  political_science: { name: '정경관', english: 'Political Science & Economics', x: -325, z: 123.6 },
  minju_plaza: { name: '민주광장', english: 'Minju Plaza', x: -93.1, z: 108.8 },
  memorial_418: { name: '4.18기념관', english: 'April 18 Memorial Hall', x: -112.8, z: 146.1 },
  student_union: { name: '학생회관', english: 'Student Union', x: -159.9, z: 146 },
  anam_station: { name: '안암역', english: 'Anam Station · Line 6', x: -437.3, z: 217 },
  chamsari: { name: '참살이길', english: 'Chamsari-gil', x: -413.9, z: 440 },
  hana_square: { name: '하나스퀘어', english: 'Hana Square', x: -719.9, z: 371.6 },
  science_library: { name: '과학도서관', english: 'Science Library', x: -663.7, z: 399.7 },
  engineering: { name: '공학관', english: 'College of Engineering', x: -786.8, z: 507.1 },
  aegineung: { name: '애기능동산', english: 'Aegineung Hill', x: -644.7, z: 467 },
  life_sciences: { name: '생명과학관', english: 'College of Life Sciences', x: -531.7, z: 294.8 },
  tiger_dome: { name: '화정체육관', english: 'Hwajeong Tiger Dome', x: -818.6, z: -484.2 },
  anam_hospital: { name: '안암병원', english: 'KU Anam Hospital', x: -673.3, z: 131.5 },
};

// ---- directions and distances

interface Spot { readonly x: number; readonly z: number }

/** As the crow flies, metres. */
export const distanceTo = (from: Spot, to: Spot): number => Math.hypot(to.x - from.x, to.z - from.z);

/** Compass bearing in degrees, clockwise from north: 90 is east. */
export const bearingTo = (from: Spot, to: Spot): number => ((Math.atan2(to.x - from.x, from.z - to.z) * 180) / Math.PI + 360) % 360;

/** Rotation about y in radians that turns +x towards the destination. */
export const yawTo = (from: Spot, to: Spot): number => Math.atan2(from.z - to.z, to.x - from.x);

/** What the sign says about a distance: to the nearest ten metres. */
export const distanceLabel = (metres: number): string => Math.round(metres / 10) * 10 + 'm';

// ---- posts

export type WayfindingId =
  | 'main_gate' | 'main_hall' | 'sk_minju' | 'samsung_business' | 'library_law' | 'liberal_political' | 'minju_418' | 'union_chamsari'
  | 'hana_square' | 'science_engineering' | 'aegineung_life' | 'dome_hospital';

export interface WayfindingSite {
  readonly id: WayfindingId;
  /** Row in the atlas. */
  readonly index: number;
  /** Where it stands, in words. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** The fork beside which it stands: a node of nav.bin at which three or more footpaths meet. */
  readonly fork: readonly [x: number, z: number];
  /** Three or four destinations, from the lowest arrow up. The nearest one is at the top. */
  readonly arrows: readonly TargetId[];
}

export const WAYFINDING_SITES: readonly WayfindingSite[] = [
  { id: 'main_gate', index: 0, label: '정문 앞, 중앙광장으로 들어가는 갈림길', x: -11, z: 23, fork: [-7.62, 18.37], arrows: ['main_hall', 'samsung_hall', 'sk_future_hall', 'central_plaza'] },
  { id: 'main_hall', index: 1, label: '본관 서쪽, 인촌기념관으로 오르는 갈림길', x: -228, z: -114.6, fork: [-225.63, -110.69], arrows: ['school_of_law', 'inchon_hall', 'main_hall', 'liberal_arts'] },
  { id: 'sk_minju', index: 2, label: '중앙광장 남쪽, SK미래관과 민주광장으로 갈라지는 길', x: -64.2, z: 50.6, fork: [-70.05, 50.8], arrows: ['central_plaza', 'main_gate', 'sk_future_hall', 'minju_plaza'] },
  { id: 'samsung_business', index: 3, label: '백주년기념삼성관 동쪽, 경영광장으로 가는 갈림길', x: 50.2, z: -158.8, fork: [49.3, -162.71], arrows: ['main_gate', 'central_library', 'business_plaza', 'samsung_hall'] },
  { id: 'library_law', index: 4, label: '중앙도서관 서쪽, 법학관으로 가는 갈림길', x: -70.8, z: -291.6, fork: [-65.78, -289.92], arrows: ['main_hall', 'business_plaza', 'central_library', 'school_of_law'] },
  { id: 'liberal_political', index: 5, label: '문과대학과 정경관 사이 갈림길', x: -306.8, z: 54.4, fork: [-301.29, 56.17], arrows: ['inchon_hall', 'anam_station', 'liberal_arts', 'political_science'] },
  { id: 'minju_418', index: 6, label: '민주광장 아래, 학생회관과 4.18기념관 사이 갈림길', x: -141.4, z: 147.8, fork: [-137.46, 148.42], arrows: ['anam_station', 'minju_plaza', 'memorial_418', 'student_union'] },
  { id: 'union_chamsari', index: 7, label: '학생회관 남서쪽, 참살이길 방면으로 내려가는 갈림길', x: -196, z: 169.4, fork: [-196.87, 174.27], arrows: ['chamsari', 'anam_station', 'political_science', 'student_union'] },
  { id: 'hana_square', index: 8, label: '하나스퀘어 광장 남서쪽 갈림길', x: -730, z: 397.6, fork: [-733.92, 395.72], arrows: ['anam_hospital', 'engineering', 'science_library', 'hana_square'] },
  { id: 'science_engineering', index: 9, label: '과학도서관과 공학관 사이 갈림길', x: -715.4, z: 457.6, fork: [-712.2, 460.17], arrows: ['engineering', 'hana_square', 'science_library', 'aegineung'] },
  { id: 'aegineung_life', index: 10, label: '애기능동산과 생명과학관 사이 갈림길', x: -574.2, z: 373.6, fork: [-578.27, 374.09], arrows: ['anam_station', 'aegineung', 'science_library', 'life_sciences'] },
  { id: 'dome_hospital', index: 11, label: '녹지운동장 남쪽, 화정체육관과 안암병원으로 갈라지는 길', x: -816.6, z: -280.6, fork: [-817.24, -277.65], arrows: ['hana_square', 'anam_hospital', 'tiger_dome'] },
];
export const SITE_COUNT = WAYFINDING_SITES.length;

/** One arrow of a post, worked out from the two places. */
export interface WayfindingArrow {
  /** Place in the list of all arrows. */
  readonly index: number;
  readonly site: WayfindingSite;
  /** Counted from the lowest arrow, also the column in the atlas. */
  readonly tier: number;
  /** Middle of the arrow above the ground, metres. */
  readonly y: number;
  readonly target: TargetId;
  readonly name: string;
  readonly english: string;
  readonly distance: number;
  readonly label: string;
  readonly bearing: number;
  readonly yaw: number;
}

export const WAYFINDING_ARROWS: readonly WayfindingArrow[] = WAYFINDING_SITES
  .flatMap((site) => site.arrows.map((target, tier) => ({ site, target, tier })))
  .map(({ site, target, tier }, index) => {
    const to = TARGETS[target];
    const distance = distanceTo(site, to);
    return { index, site, tier, y: TIER_Y_M[tier]!, target, name: to.name, english: to.english, distance, label: distanceLabel(distance), bearing: bearingTo(site, to), yaw: yawTo(site, to) };
  });
export const ARROW_COUNT = WAYFINDING_ARROWS.length;
export const arrowsOf = (site: WayfindingSite): readonly WayfindingArrow[] => WAYFINDING_ARROWS.filter((a) => a.site === site);

// ---- light

/** From this value of environment.night on the posts are lit, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.4;
export const LIGHTS_FULL_AT = 0.7;

/** 0 by day, a first dim light at LIGHTS_ON_AT, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night >= LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return 0.25 + 0.75 * t * t * (3 - 2 * t);
}
