/**
 * Placements of the independent GameModule 'campus_sports_craft': goals, dugouts and flags of 녹지운동장, benches with ball cages and bars
 * before 화정체육관, and the boards with benches at the stairs of 애기능.
 *
 * The goals and the corner flags follow the outline of the pitch in public/data/world.json. Everything else was searched on world.json and
 * nav.bin together with what the other modules draw, then frozen here. tests/places/campus_sports_craft.test.ts repeats the checks.
 * Nothing here has a collider, so nobody can get stuck.
 *
 * Frame of a prop: u to the left-hand side seen from the front, v towards the front, y up from the ground.
 */
export const MODULE_NAME = 'campus_sports_craft';

/** Props are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 130;
export const MAX_DRAW_CALLS = 4;

export const MIN_WALL_CLEARANCE_M = 1.5;
export const MIN_ROAD_CLEARANCE_M = 1;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1.2;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
/** From the edge of a footpath. */
export const MIN_PATH_CLEARANCE_M = 0.35;
/** Free passage. Half of it stays open beside every line of nav.bin on which people walk. */
export const MIN_PASSAGE_M = 1.8;
/** From trees, lamps, furniture and everything that other modules draw. */
export const MIN_PROP_CLEARANCE_M = 0.6;
/** From places that answer E and from the points of missions and events. */
export const MIN_SPOT_CLEARANCE_M = 3;
/** From the three spots of campus_sports and from the whole lap of the sprint. */
export const MIN_SPORT_CLEARANCE_M = 4;
/** From the starts and checkpoints of campus_running_club. */
export const MIN_COURSE_CLEARANCE_M = 8;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 2;

export type PropKind = 'goal' | 'dugout' | 'corner_flag' | 'banner_pole' | 'court_set' | 'pullup_bars' | 'parallel_bars' | 'sign_set';
export type PropZone = 'nokji_field' | 'hwajeong_gym' | 'aegineung';

export interface Footprint { readonly u0: number; readonly u1: number; readonly v0: number; readonly v1: number }
/** What a prop covers on the ground, metres. */
export const FOOTPRINTS: Readonly<Record<PropKind, Footprint>> = {
  goal: { u0: -3.8, u1: 3.8, v0: -2.1, v1: 0.08 },
  dugout: { u0: -2.6, u1: 2.6, v0: -0.85, v1: 0.85 },
  corner_flag: { u0: -0.12, u1: 0.12, v0: -0.12, v1: 0.12 },
  banner_pole: { u0: -0.3, u1: 0.3, v0: -0.3, v1: 0.3 },
  court_set: { u0: -1.65, u1: 1.65, v0: -0.45, v1: 0.45 },
  pullup_bars: { u0: -2.15, u1: 2.15, v0: -0.65, v1: 0.65 },
  parallel_bars: { u0: -1.4, u1: 1.4, v0: -0.6, v1: 0.6 },
  sign_set: { u0: -1.9, u1: 1.9, v0: -0.4, v1: 0.4 },
};

/**
 * plane: the whole prop leans with the pitch, its posts stay upright. The ends of the pitch rise by up to 14 cm per metre along the goal line,
 * and a level crossbar would leave one post half a metre too short.
 * level: seats, boards and bars stay level, and only the feet follow the ground.
 */
export const SEATING: Readonly<Record<PropKind, 'plane' | 'level'>> = {
  goal: 'plane', dugout: 'level', corner_flag: 'level', banner_pole: 'level', court_set: 'level', pullup_bars: 'level', parallel_bars: 'level', sign_set: 'level',
};

export interface PropSite {
  readonly id: string;
  readonly kind: PropKind;
  readonly zone: PropZone;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Radians about y. The front looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Flags and banners: 0 crimson, 1 ivory. Boards: 0 shows the guide in front, 1 the warm-up. */
  readonly variant: 0 | 1;
}

/** Outline of the football pitch in world.json: south-west, south-east, north-east and north-west corner. */
export const PITCH_ID = '1460698330';

type Row = readonly [id: string, kind: PropKind, label: string, x: number, z: number, yaw: number, variant?: 0 | 1];
const rows = (zone: PropZone, list: readonly Row[]): readonly PropSite[] =>
  list.map(([id, kind, label, x, z, yaw, variant = 0]) => ({ id, kind, zone, label, x, z, yaw, variant }));

export const PROP_SITES: readonly PropSite[] = [
  ...rows('nokji_field', [
    ['goal_south', 'goal', '녹지운동장 남쪽 골대', -837.645, -310.25, 2.4662],
    ['goal_north', 'goal', '녹지운동장 북쪽 골대', -774.675, -388.845, -0.6754],
    ['dugout_home', 'dugout', '스탠드 앞 홈팀 벤치', -817.03, -390.95, 0.8991],
    ['dugout_away', 'dugout', '스탠드 앞 원정팀 벤치', -808.35, -401.3, 0.8991],
    ['corner_sw', 'corner_flag', '남서쪽 코너 깃발', -862.51, -330.02, 0.8991, 0],
    ['corner_se', 'corner_flag', '남동쪽 코너 깃발', -812.78, -290.48, 0.8991, 1],
    ['corner_ne', 'corner_flag', '북동쪽 코너 깃발', -749.81, -369.07, 0.8991, 0],
    ['corner_nw', 'corner_flag', '북서쪽 코너 깃발', -799.54, -408.62, 0.8991, 1],
    ['banner_south', 'banner_pole', '스탠드 앞 크림슨 응원 배너', -820.93, -385.11, 0.8991, 0],
    ['banner_north', 'banner_pole', '스탠드 앞 아이보리 응원 배너', -803.74, -406.57, 0.8991, 1],
  ]),
  ...rows('hwajeong_gym', [
    ['court_set_plaza', 'court_set', '화정체육관 앞뜰 벤치와 공 보관함', -765, -451.5, 5.236],
    ['court_set_court', 'court_set', '야외 농구 코트 옆 벤치와 공 보관함', -785.5, -402, 1.8326],
    ['pullup_plaza', 'pullup_bars', '화정체육관 앞뜰 3단 철봉', -758, -436, 2.618],
    ['parallel_plaza', 'parallel_bars', '화정체육관 앞뜰 평행봉', -756.5, -442.5, 2.0944],
  ]),
  ...rows('aegineung', [
    ['sign_stairs', 'sign_set', '애기능 계단 앞 코스 안내판과 벤치', -594, 505.5, 0.3491, 0],
    ['sign_grove', 'sign_set', '애기능 숲길 준비운동 안내판과 벤치', -588, 500.5, 5.236, 1],
  ]),
];

export type P2 = readonly [x: number, z: number];
/** A point of a prop's frame on the map. */
export function pointOf(s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): P2 {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
