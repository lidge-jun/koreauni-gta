/**
 * Places and rules of the independent GameModule 'ku_night_facade_uplights': forty lamps let into the ground before ten halls of Korea
 * University, three to five for each hall. After dark every lamp sends a beam of warm light up the stone above it.
 *
 * The places were measured on the models of the halls as they are deployed, near and middle level, on the ground that the city generator
 * draws, on world.json and on nav.bin, and then frozen here. tests/places/ku_night_facade_uplights.test.ts repeats the measurements. The walls
 * of the models count, because players see those. The outline of 본관 in world.json, for one, lies 1.5 to 2 m before its wall.
 *
 * Frame of a lamp: u to the right of somebody who looks at the wall, v away from the wall, y up from the ground at the lamp.
 */
export const MODULE_NAME = 'ku_night_facade_uplights';

/** Lamps are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 160;
/** The light fades out before that, so that nothing goes dark at once. Full up to the first distance, gone at the second. */
export const FADE_M = [120, 156] as const;
export const MAX_DRAW_CALLS = 3;
export const MAX_TRIANGLES = 4000;

/** Half length and half depth of the granite bezel, metres. */
export const HALF_W_M = 0.34;
export const HALF_D_M = 0.13;

/** From the wall at the foot of the beam to the middle of the lamp, metres, and what is allowed. */
export const WALL_GAP_M = 0.36;
export const WALL_GAP_RANGE_M = [0.28, 0.45] as const;
/** From the outermost stone behind a beam to the sheet that carries its light, metres, and what is allowed. */
export const WASH_OFFSET_M = 0.08;
export const WASH_OFFSET_RANGE_M = [0.06, 0.1] as const;
/** A beam is never higher than this, and never higher than this share of the wall up to the eaves. */
export const BEAM_MAX_M = 7.5;
export const BEAM_SHARE = 0.72;

/** Clearances of the bezel, metres. */
export const MIN_DOOR_CLEARANCE_M = 2;
export const MIN_ROAD_CLEARANCE_M = 1;
/** From every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 0.6;
export const MIN_CROSSING_CLEARANCE_M = 2;
export const MIN_STAIR_CLEARANCE_M = 0.8;
export const MIN_HOLE_CLEARANCE_M = 1;
/** From every spot that answers E. */
export const MIN_ANSWER_CLEARANCE_M = 1;
/** From everything that another module draws near the ground. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 0.6;
/** From trees, lamps, benches, shrubs and beds of the city. */
export const MIN_PROP_CLEARANCE_M = 0.5;
/** The most that the ground below a bezel leaves its plane, metres. */
export const MAX_UNEVEN_M = 0.03;

export type HallId =
  | 'main_hall' | 'central_library' | 'inchon_hall' | 'samsung_centennial' | 'lg_posco'
  | 'hyundai_motor' | 'sk_future' | 'jeonggyeong' | 'memorial_418' | 'science_library';
/** warm: golden amber. accent: the same light with a touch of the crimson of the university. */
export type Hue = 'warm' | 'accent';

export interface Hall {
  readonly name: string;
  /** The building in world.json, by its number and by its name there. */
  readonly building: string;
  readonly mapName: string;
  /** Height of the eaves in world.json, metres above the sea. */
  readonly roofY: number;
  readonly hue: Hue;
  readonly kelvin: number;
  /** Which part of the hall is lit. */
  readonly where: string;
}

export const HALLS: Readonly<Record<HallId, Hall>> = {
  main_hall: { name: '본관', building: '183044140', mapName: '본관', roofY: 32.64, hue: 'accent', kelvin: 2700, where: 'both flanks of the tower over the entrance, and the gables at the ends of the front' },
  central_library: { name: '중앙도서관', building: '469055517', mapName: '중앙도서관', roofY: 39.31, hue: 'warm', kelvin: 2700, where: 'both towers of the Gothic entrance, and three bays of the wall beside the footpath to the east' },
  inchon_hall: { name: '인촌기념관', building: '392749251', mapName: '인촌기념관', roofY: 33.62, hue: 'warm', kelvin: 2700, where: 'corner buttresses of both wings of the front' },
  samsung_centennial: { name: '백주년기념삼성관', building: '435326229', mapName: '백주년기념삼성관', roofY: 25.06, hue: 'warm', kelvin: 2850, where: 'pillars of the front on both sides of the entrance' },
  lg_posco: { name: 'LG-POSCO경영관', building: '6913139', mapName: 'LG-POSCO경영관', roofY: 28.18, hue: 'warm', kelvin: 2850, where: 'stone pillars of the front on both sides of the great arch' },
  hyundai_motor: { name: '현대자동차경영관', building: '469055518', mapName: '현대자동차경영관', roofY: 30.01, hue: 'warm', kelvin: 3000, where: 'the stone corner of the front, and stone pillars beside the footpath. The rest of the front is glass' },
  sk_future: { name: 'SK미래관', building: '744727180', mapName: 'SK미래관', roofY: 27.19, hue: 'warm', kelvin: 3000, where: 'the upper end of the front towards the central plaza, beyond the retaining wall that hides the rest of its foot' },
  jeonggyeong: { name: '정경관', building: '172669887', mapName: '고려대학교 정경관', roofY: 40.98, hue: 'warm', kelvin: 2850, where: 'pillars of the wall beside the footpath. Porch, planters and sign fill the narrow front' },
  memorial_418: { name: '4.18기념관', building: '435326230', mapName: '4.18기념관', roofY: 12.58, hue: 'accent', kelvin: 2700, where: 'pillars of the front towards the square, and the wall around the corner' },
  science_library: { name: '과학도서관', building: '26628700', mapName: '과학도서관', roofY: 26.14, hue: 'warm', kelvin: 3000, where: 'stone wings of the front' },
};

export interface UplightSite {
  readonly id: string;
  readonly hall: HallId;
  /** Middle of the bezel. y is the height of the drawn ground there. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Rotation about y in radians. The wall looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
  /** How much the ground rises for each metre along u and along v. */
  readonly slopeU: number;
  readonly slopeV: number;
  /** How far stone higher up stands out before the foot of the wall, metres. */
  readonly relief: number;
  /** Half the width of the beam, metres. A beam on a pillar is as wide as the pillar. */
  readonly halfW: number;
  /** How far the light on the ground reaches from the sheet on the wall, metres. It ends before steps and kerbs. */
  readonly pool: number;
}

export const UPLIGHT_SITES: readonly UplightSite[] = [
  { id: 'main_hall_1', hall: 'main_hall', x: -173.982, y: 12.228, z: -111.517, yaw: 0.8565, slopeU: 0.002, slopeV: 0, relief: 0.032, halfW: 0.8, pool: 0.4 },
  { id: 'main_hall_2', hall: 'main_hall', x: -157.727, y: 12.205, z: -135.674, yaw: 0.8565, slopeU: 0, slopeV: 0, relief: 0.153, halfW: 0.62, pool: 1.2 },
  { id: 'main_hall_3', hall: 'main_hall', x: -152.885, y: 12.205, z: -141.27, yaw: 0.8565, slopeU: 0, slopeV: 0, relief: 0.16, halfW: 0.62, pool: 1.2 },
  { id: 'main_hall_4', hall: 'main_hall', x: -131.273, y: 12.228, z: -160.782, yaw: 0.8565, slopeU: -0.003, slopeV: 0, relief: 0.037, halfW: 0.8, pool: 0.44 },
  { id: 'central_library_1', hall: 'central_library', x: 6.875, y: 16.681, z: -266.577, yaw: 0.85574, slopeU: -0.014, slopeV: 0, relief: 0, halfW: 1.1, pool: 1.2 },
  { id: 'central_library_2', hall: 'central_library', x: 14.218, y: 16.529, z: -275.033, yaw: 0.85574, slopeU: -0.014, slopeV: 0, relief: 0, halfW: 1.1, pool: 1.2 },
  { id: 'central_library_3', hall: 'central_library', x: 30.305, y: 15.485, z: -304.479, yaw: 2.42654, slopeU: -0.066, slopeV: 0.011, relief: 0, halfW: 1.2, pool: 1.2 },
  { id: 'central_library_4', hall: 'central_library', x: 25.774, y: 15.045, z: -308.412, yaw: 2.42654, slopeU: -0.109, slopeV: 0.038, relief: 0, halfW: 1.2, pool: 1.2 },
  { id: 'central_library_5', hall: 'central_library', x: 20.866, y: 14.529, z: -312.674, yaw: 2.42654, slopeU: -0.108, slopeV: 0.055, relief: 0, halfW: 1.2, pool: 0.28 },
  { id: 'inchon_hall_1', hall: 'inchon_hall', x: -304.999, y: 18.935, z: -126.407, yaw: 0.8337, slopeU: 0.045, slopeV: 0.03, relief: 0, halfW: 0.48, pool: 1.2 },
  { id: 'inchon_hall_2', hall: 'inchon_hall', x: -300.025, y: 19.072, z: -131.886, yaw: 0.8337, slopeU: 0.081, slopeV: -0.002, relief: 0, halfW: 0.48, pool: 0.28 },
  { id: 'inchon_hall_3', hall: 'inchon_hall', x: -262.923, y: 23.607, z: -172.758, yaw: 0.8337, slopeU: 0.073, slopeV: 0.133, relief: 0, halfW: 0.48, pool: 1.2 },
  { id: 'inchon_hall_4', hall: 'inchon_hall', x: -257.949, y: 24.185, z: -178.237, yaw: 0.8337, slopeU: 0.084, slopeV: 0.123, relief: 0, halfW: 0.48, pool: 1.2 },
  { id: 'samsung_centennial_1', hall: 'samsung_centennial', x: 5.047, y: 5.906, z: -119.873, yaw: -0.6847, slopeU: -0.074, slopeV: -0.152, relief: 0, halfW: 0.5, pool: 0.28 },
  { id: 'samsung_centennial_2', hall: 'samsung_centennial', x: 25.651, y: 3.774, z: -103.05, yaw: -0.6847, slopeU: -0.109, slopeV: -0.206, relief: 0, halfW: 0.5, pool: 1.2 },
  { id: 'samsung_centennial_3', hall: 'samsung_centennial', x: 29.021, y: 3.628, z: -100.299, yaw: -0.6847, slopeU: 0.013, slopeV: -0.107, relief: 0, halfW: 0.5, pool: 0.83 },
  { id: 'samsung_centennial_4', hall: 'samsung_centennial', x: 32.352, y: 3.489, z: -97.58, yaw: -0.6847, slopeU: -0.075, slopeV: -0.128, relief: 0, halfW: 0.5, pool: 1.08 },
  { id: 'lg_posco_1', hall: 'lg_posco', x: 92.533, y: 10.104, z: -217.468, yaw: -2.34511, slopeU: -0.046, slopeV: -0.011, relief: 0, halfW: 0.44, pool: 0.48 },
  { id: 'lg_posco_2', hall: 'lg_posco', x: 89.904, y: 9.966, z: -214.78, yaw: -2.34511, slopeU: -0.032, slopeV: 0, relief: 0, halfW: 0.44, pool: 0.48 },
  { id: 'lg_posco_3', hall: 'lg_posco', x: 75.276, y: 9.43, z: -199.824, yaw: -2.34511, slopeU: -0.009, slopeV: 0.009, relief: 0, halfW: 0.44, pool: 0.53 },
  { id: 'lg_posco_4', hall: 'lg_posco', x: 72.493, y: 9.395, z: -196.979, yaw: -2.34511, slopeU: -0.009, slopeV: 0.009, relief: 0, halfW: 0.44, pool: 0.53 },
  { id: 'hyundai_motor_1', hall: 'hyundai_motor', x: 133.841, y: 10.912, z: -280.247, yaw: 0.8405, slopeU: -0.077, slopeV: -0.041, relief: 0, halfW: 1.2, pool: 1.2 },
  { id: 'hyundai_motor_2', hall: 'hyundai_motor', x: 132.539, y: 10.822, z: -284.58, yaw: 2.4113, slopeU: 0.009, slopeV: -0.076, relief: 0, halfW: 1.2, pool: 1.2 },
  { id: 'hyundai_motor_3', hall: 'hyundai_motor', x: 116.964, y: 11.391, z: -298.741, yaw: 2.4113, slopeU: 0.076, slopeV: -0.098, relief: 0.02, halfW: 0.95, pool: 1.2 },
  { id: 'hyundai_motor_4', hall: 'hyundai_motor', x: 109.813, y: 12.289, z: -305.145, yaw: 2.4113, slopeU: 0.102, slopeV: -0.085, relief: 0.02, halfW: 0.95, pool: 1.2 },
  { id: 'sk_future_1', hall: 'sk_future', x: -139.18, y: 5.965, z: -22.313, yaw: 2.4398, slopeU: 0.036, slopeV: 0, relief: 0.16, halfW: 1.1, pool: 1.2 },
  { id: 'sk_future_2', hall: 'sk_future', x: -140.285, y: 6.046, z: -24.491, yaw: 2.4398, slopeU: 0.036, slopeV: 0, relief: 0.06, halfW: 0.5, pool: 1.2 },
  { id: 'sk_future_3', hall: 'sk_future', x: -143.037, y: 6.145, z: -25.573, yaw: 2.4398, slopeU: 0.036, slopeV: 0, relief: 0.16, halfW: 1.1, pool: 1.2 },
  { id: 'jeonggyeong_1', hall: 'jeonggyeong', x: -300.469, y: 20.25, z: 109.394, yaw: 0.87797, slopeU: 0, slopeV: 0, relief: 0.04, halfW: 1, pool: 1.2 },
  { id: 'jeonggyeong_2', hall: 'jeonggyeong', x: -303.598, y: 20.25, z: 113.165, yaw: 0.87797, slopeU: 0, slopeV: 0, relief: 0.04, halfW: 1, pool: 1.2 },
  { id: 'jeonggyeong_3', hall: 'jeonggyeong', x: -306.728, y: 20.25, z: 116.935, yaw: 0.87797, slopeU: 0, slopeV: 0, relief: 0.04, halfW: 1, pool: 1.2 },
  { id: 'jeonggyeong_4', hall: 'jeonggyeong', x: -309.858, y: 20.25, z: 120.705, yaw: 0.87797, slopeU: 0, slopeV: 0, relief: 0.04, halfW: 1, pool: 1.2 },
  { id: 'memorial_418_1', hall: 'memorial_418', x: -120.278, y: 5.35, z: 130.154, yaw: -2.25805, slopeU: 0, slopeV: 0, relief: 0, halfW: 0.5, pool: 1.2 },
  { id: 'memorial_418_2', hall: 'memorial_418', x: -116.376, y: 5.35, z: 125.4, yaw: -2.25805, slopeU: 0, slopeV: 0, relief: 0, halfW: 0.5, pool: 1.2 },
  { id: 'memorial_418_3', hall: 'memorial_418', x: -114.41, y: 5.35, z: 123.004, yaw: -2.25805, slopeU: 0, slopeV: 0, relief: 0, halfW: 0.5, pool: 1.2 },
  { id: 'memorial_418_4', hall: 'memorial_418', x: -130.482, y: 5.18, z: 146.307, yaw: -0.68725, slopeU: 0, slopeV: 0, relief: 0, halfW: 1.1, pool: 1.2 },
  { id: 'science_library_1', hall: 'science_library', x: -720.844, y: 8.411, z: 415.163, yaw: -2.60053, slopeU: 0.063, slopeV: -0.149, relief: 0, halfW: 1.2, pool: 0.73 },
  { id: 'science_library_2', hall: 'science_library', x: -715.872, y: 8.533, z: 412.176, yaw: -2.60053, slopeU: 0.03, slopeV: -0.102, relief: 0, halfW: 1.2, pool: 0.68 },
  { id: 'science_library_3', hall: 'science_library', x: -706.958, y: 8.47, z: 406.819, yaw: -2.60053, slopeU: 0.082, slopeV: -0.16, relief: 0, halfW: 1.2, pool: 0.63 },
  { id: 'science_library_4', hall: 'science_library', x: -628.441, y: 10.189, z: 359.641, yaw: -2.60053, slopeU: -0.086, slopeV: -0.008, relief: 0, halfW: 1.2, pool: 1.2 },
];
export const UPLIGHT_COUNT = UPLIGHT_SITES.length;

/** Height of the wall from the ground at the lamp to the eaves. */
export const wallHeight = (s: Pick<UplightSite, 'hall' | 'y'>): number => HALLS[s.hall].roofY - s.y;
export const beamHeight = (s: Pick<UplightSite, 'hall' | 'y'>): number => Math.max(0, Math.min(BEAM_MAX_M, wallHeight(s) * BEAM_SHARE));
/** From the middle of the lamp back to the sheet on the wall. */
export const washBack = (s: Pick<UplightSite, 'relief'>): number => WALL_GAP_M - s.relief - WASH_OFFSET_M;

/** A point of a lamp's frame on the map. */
export function pointOf(s: Pick<UplightSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
/** Height of the ground at a point of a lamp's frame. */
export const groundOf = (s: Pick<UplightSite, 'y' | 'slopeU' | 'slopeV'>, u: number, v: number): number => s.y + s.slopeU * u + s.slopeV * v;

/** The lamps are dark up to the first value of environment.night, and shine at full strength from the second one on. */
export const LIGHTS_ON_AT = 0.42;
export const LIGHTS_FULL_AT = 0.85;

/** 0..1. Anything that is not a number counts as nothing. */
export const share01 = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);
/** 0 by day, 1 at night, rising softly in between. */
export function lightStrength(night: number | undefined): number {
  const t = share01((share01(night) - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return t * t * (3 - 2 * t);
}
/** How wet the ground is. Puddles stay for a while after the rain. */
export const rainStrength = (rain: number | undefined, wetness: number | undefined): number => Math.max(share01(rain), 0.7 * share01(wetness));

type Rgb = readonly [r: number, g: number, b: number];
/** Linear colour of a lamp of this colour temperature, red at 1. Tanner Helland's fit, for 2000 K to 6000 K. */
export function kelvinColour(kelvin: number): Rgb {
  const t = kelvin / 1000;
  const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const green = (99.4708025861 * Math.log(t * 10) - 161.1195681661) / 255;
  const blue = (138.5177312231 * Math.log(t * 10 - 10) - 305.0447927307) / 255;
  return [1, linear(green), linear(Math.max(0, blue))];
}
/** Like a camera at night, the picture takes light of this colour temperature for white. Without that, lamps of 2700 K look salmon, not golden. */
export const WHITE_KELVIN = 4500;
/** The picture of the game pales bright colours, so the light is a little deeper than that of a real lamp. */
export const DEPTH = 1.25;
/** What the accent leaves of green and blue. */
const ACCENT: Rgb = [1, 0.66, 0.36];
/** Linear colour of the light of a hall, red at 1. */
export function tintOf(hall: HallId): Rgb {
  const { kelvin, hue } = HALLS[hall];
  const [, g, b] = kelvinColour(kelvin);
  const [, whiteG, whiteB] = kelvinColour(WHITE_KELVIN);
  const [r, keepG, keepB] = hue === 'accent' ? ACCENT : [1, 1, 1];
  return [r, (g / whiteG) ** DEPTH * keepG, (b / whiteB) ** DEPTH * keepB];
}
