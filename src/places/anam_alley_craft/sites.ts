/**
 * Placements of the independent GameModule 'anam_alley_craft':
 *   1. 24 A-frame boards in front of shop walls
 *   2. 44 bollards in 16 short rows where a crossing or a lane meets the pavement
 *   3. 14 red pillar hydrants along the kerbs of the quarter and around the campus
 *   4. 10 green and grey power cabinets at the outer edge of the pavement
 *
 * The coordinates were searched against public/data/world.json, the shapes the city generator draws with and without the shop survey, and what the
 * other modules put near the ground, then frozen here. tests/places/anam_alley_craft.test.ts repeats the checks.
 *
 * Frame of every site: +z looks towards the space where people walk. An A-frame has its shop wall behind it, everything else the kerb.
 */
import { POSTERS } from './atlas.ts';

export const MODULE_NAME = 'anam_alley_craft';
/** Horizontal distance from the camera beyond which an instance is left out, metres. */
export const CULL_DISTANCE_M = 115;
/** One draw call for each of the four kinds. Six is the budget. */
export const MAX_DRAW_CALLS = 6;

/** Clearances that every site keeps, metres. Roads are measured from the edge of the carriageway. */
export const MIN_PASSAGE_M = 1.8;
export const WALL_GAP_M = [0.35, 0.55] as const;
export const MIN_ROAD_CLEARANCE_M = 0.27;
export const MIN_BUILDING_CLEARANCE_M = 0.35;
export const MIN_HOLE_CLEARANCE_M = 0.9;
export const MIN_STAIR_CLEARANCE_M = 0.5;
export const MIN_WATER_CLEARANCE_M = 1;
export const MIN_SPOT_CLEARANCE_M = 1.8;
/** Middle to middle in a row. Korean streets space them about 1.5 m, so that wheelchairs pass and cars do not. */
export const BOLLARD_SPACING_M = 1.5;

/** The night factor of the environment from which tape and posters show, and where they reach full strength. */
export const GLOW_FROM = 0.15;
export const GLOW_FULL = 0.65;

export type AlleyKind = 'a_frame' | 'bollard' | 'hydrant' | 'cabinet';
export type AlleyDistrict = 'chamsari' | 'godae_ap' | 'godae_front' | 'beophu' | 'ogeori' | 'anam_station' | 'campus_edge';
export const DISTRICT_LABELS: Readonly<Record<AlleyDistrict, string>> = {
  chamsari: '참살이길',
  godae_ap: '고대앞 (고려대로26길)',
  godae_front: '고대 정문 앞',
  beophu: '법후',
  ogeori: '안암오거리',
  anam_station: '안암역',
  campus_edge: '캠퍼스 외곽',
};

/** Half width, half depth and height of each kind, metres. */
export const EXTENTS: Readonly<Record<AlleyKind, { readonly halfW: number; readonly halfD: number; readonly height: number }>> = {
  a_frame: { halfW: 0.31, halfD: 0.25, height: 1 },
  bollard: { halfW: 0.11, halfD: 0.11, height: 0.85 },
  hydrant: { halfW: 0.22, halfD: 0.2, height: 0.91 },
  cabinet: { halfW: 0.58, halfD: 0.38, height: 1.38 },
};

export interface AlleySite {
  readonly id: string;
  readonly kind: AlleyKind;
  readonly district: AlleyDistrict;
  readonly x: number;
  readonly z: number;
  /** The front looks towards (sin yaw, cos yaw). */ readonly yaw: number;
  /** Drawn pavement above the terrain, metres. It is 0.13 on a raised kerb and falls to the road at crossings. */ readonly lift: number;
  /** Poster of an A-frame, colour of the other kinds. */ readonly variant: number;
  /** World id of the house an A-frame belongs to. */ readonly building?: string;
  readonly street?: string;
  /** Bollards with the same row stand in one line. */ readonly row?: string;
  /** What a row of bollards guards. */ readonly at?: 'crossing' | 'alley';
}

const poster = (id: string): number => {
  const i = POSTERS.findIndex((p) => p.id === id);
  if (i < 0) throw new Error('anam_alley_craft: no poster ' + id);
  return i;
};

export const A_FRAME_SITES: readonly AlleySite[] = [
  { id: 'a_frame.chamsari.01', kind: 'a_frame', district: 'chamsari', x: -412.637, z: 293.406, yaw: -1.5111, lift: 0.13, variant: poster('souvenir'), building: '73ae46e4-b25a-4f49-8039-40df82fbee27' },
  { id: 'a_frame.chamsari.02', kind: 'a_frame', district: 'chamsari', x: -413.73, z: 258.068, yaw: -1.52509, lift: 0.13, variant: poster('beer'), building: '8934fefe-4ee6-4d54-95aa-00503b2a9df7' },
  { id: 'a_frame.chamsari.03', kind: 'a_frame', district: 'chamsari', x: -402.847, z: 522.184, yaw: -1.50854, lift: 0, variant: poster('americano'), building: '00755d04-e76b-493a-bd0d-96496259f616' },
  { id: 'a_frame.chamsari.04', kind: 'a_frame', district: 'chamsari', x: -409.471, z: 338.519, yaw: -1.55801, lift: 0, variant: poster('bunsik'), building: '30a49380-2cb2-461e-b792-d6e4c071806b' },
  { id: 'a_frame.chamsari.05', kind: 'a_frame', district: 'chamsari', x: -416.95, z: 487.93, yaw: 1.5708, lift: 0.13, variant: poster('print'), building: '8ca1ed4d-8c03-42c2-8889-ad1b31a059bd' },
  { id: 'a_frame.chamsari.06', kind: 'a_frame', district: 'chamsari', x: -416.75, z: 524.514, yaw: 1.5708, lift: 0.13, variant: poster('beer'), building: 'x-og-60' },
  { id: 'a_frame.chamsari.07', kind: 'a_frame', district: 'chamsari', x: -413.515, z: 280.3, yaw: -1.45894, lift: 0.13, variant: poster('study'), building: 'ae75ac9d-eb48-46fc-b75d-a96da3f89bbe' },
  { id: 'a_frame.chamsari.08', kind: 'a_frame', district: 'chamsari', x: -402.656, z: 525.244, yaw: -1.50854, lift: 0, variant: poster('bunsik'), building: '00755d04-e76b-493a-bd0d-96496259f616' },
  { id: 'a_frame.chamsari.09', kind: 'a_frame', district: 'chamsari', x: -407.95, z: 379.81, yaw: -1.5708, lift: 0, variant: poster('bakery'), building: '2dd8b60c-40f8-4599-b5a0-4c5b9e98cefb' },
  { id: 'a_frame.chamsari.10', kind: 'a_frame', district: 'chamsari', x: -405.35, z: 415.51, yaw: -1.5708, lift: 0, variant: poster('karaoke'), building: 'x-ch-rodeo' },
  { id: 'a_frame.chamsari.11', kind: 'a_frame', district: 'chamsari', x: -390.257, z: 564.803, yaw: 0.38051, lift: 0, variant: poster('bunsik'), building: 'x-og-77' },
  { id: 'a_frame.godae_ap.01', kind: 'a_frame', district: 'godae_ap', x: -327.293, z: 222.44, yaw: -3.08378, lift: 0.13, variant: poster('bakery'), building: 'vw16726-22253' },
  { id: 'a_frame.godae_ap.02', kind: 'a_frame', district: 'godae_ap', x: -349.576, z: 322.015, yaw: 0.0656, lift: 0, variant: poster('burger'), building: '52104f5f-a898-424b-b793-8959525c491f' },
  { id: 'a_frame.godae_ap.03', kind: 'a_frame', district: 'godae_ap', x: -364.505, z: 295.468, yaw: -1.54145, lift: 0, variant: poster('donkatsu'), building: 'vw16399-22955' },
  { id: 'a_frame.godae_ap.04', kind: 'a_frame', district: 'godae_ap', x: -375.197, z: 483.19, yaw: 1.603, lift: 0, variant: poster('burger'), building: 'x-og-51-annex' },
  { id: 'a_frame.ogeori.01', kind: 'a_frame', district: 'ogeori', x: -504.315, z: 613.574, yaw: -1.93925, lift: 0, variant: poster('print'), building: '496284461' },
  { id: 'a_frame.ogeori.02', kind: 'a_frame', district: 'ogeori', x: -455.096, z: 705.059, yaw: -0.88853, lift: 0, variant: poster('karaoke'), building: 'vw15533-27062' },
  { id: 'a_frame.ogeori.03', kind: 'a_frame', district: 'ogeori', x: -452.061, z: 637.227, yaw: 1.57511, lift: 0, variant: poster('room'), building: 'vw15398-26350' },
  { id: 'a_frame.ogeori.04', kind: 'a_frame', district: 'ogeori', x: -379.87, z: 679.24, yaw: -1.5708, lift: 0, variant: poster('donkatsu'), building: 'vw16236-26751' },
  { id: 'a_frame.beophu.01', kind: 'a_frame', district: 'beophu', x: 97.735, z: -472.13, yaw: 0.26248, lift: 0, variant: poster('karaoke'), building: '751818ac-d5b7-4580-8ac5-92554ca33072' },
  { id: 'a_frame.beophu.02', kind: 'a_frame', district: 'beophu', x: 180.087, z: -454.635, yaw: 1.62138, lift: 0, variant: poster('jeyuk'), building: 'vw21740-15430' },
  { id: 'a_frame.beophu.03', kind: 'a_frame', district: 'beophu', x: 174.438, z: -488.712, yaw: 1.55871, lift: 0, variant: poster('jeyuk'), building: 'vw21640-15058' },
  { id: 'a_frame.godae_front.01', kind: 'a_frame', district: 'godae_front', x: 80.507, z: 42.896, yaw: 1.27141, lift: 0, variant: poster('americano'), building: '48f3f224-d93d-4616-bceb-dd8385b1854f' },
  { id: 'a_frame.godae_front.02', kind: 'a_frame', district: 'godae_front', x: 121.011, z: -69.099, yaw: -2.19575, lift: 0, variant: poster('souvenir'), building: '132c9477-ef19-4280-8144-81b74fd9aa1f' },
];

export const BOLLARD_SITES: readonly AlleySite[] = [
  { id: 'bollard.chamsari.01', kind: 'bollard', district: 'chamsari', x: -415.098, z: 324.393, yaw: 1.61502, lift: 0, variant: 1, street: '고려대로24길', row: 'r1', at: 'crossing' },
  { id: 'bollard.chamsari.02', kind: 'bollard', district: 'chamsari', x: -415.165, z: 322.895, yaw: 1.61502, lift: 0.016, variant: 1, street: '고려대로24길', row: 'r1', at: 'crossing' },
  { id: 'bollard.chamsari.03', kind: 'bollard', district: 'chamsari', x: -415.231, z: 321.396, yaw: 1.61502, lift: 0.016, variant: 1, street: '고려대로24길', row: 'r1', at: 'crossing' },
  { id: 'bollard.chamsari.04', kind: 'bollard', district: 'chamsari', x: -407.386, z: 435.342, yaw: 0.01299, lift: 0, variant: 0, street: '고려대로26길', row: 'r2', at: 'crossing' },
  { id: 'bollard.chamsari.05', kind: 'bollard', district: 'chamsari', x: -408.885, z: 435.361, yaw: 0.01299, lift: 0.016, variant: 0, street: '고려대로26길', row: 'r2', at: 'crossing' },
  { id: 'bollard.chamsari.06', kind: 'bollard', district: 'chamsari', x: -410.385, z: 435.381, yaw: 0.01299, lift: 0.016, variant: 0, street: '고려대로26길', row: 'r2', at: 'crossing' },
  { id: 'bollard.chamsari.07', kind: 'bollard', district: 'chamsari', x: -407.702, z: 516.791, yaw: -0.02992, lift: 0.016, variant: 1, street: '고려대로26길', row: 'r3', at: 'crossing' },
  { id: 'bollard.chamsari.08', kind: 'bollard', district: 'chamsari', x: -406.202, z: 516.836, yaw: -0.02992, lift: 0.016, variant: 1, street: '고려대로26길', row: 'r3', at: 'crossing' },
  { id: 'bollard.chamsari.09', kind: 'bollard', district: 'chamsari', x: -404.703, z: 516.881, yaw: -0.02992, lift: 0, variant: 1, street: '고려대로26길', row: 'r3', at: 'crossing' },
  { id: 'bollard.chamsari.10', kind: 'bollard', district: 'chamsari', x: -414.786, z: 334.705, yaw: 1.59298, lift: 0.016, variant: 0, street: '고려대로24길', row: 'r4', at: 'alley' },
  { id: 'bollard.chamsari.11', kind: 'bollard', district: 'chamsari', x: -414.819, z: 333.205, yaw: 1.59298, lift: 0.016, variant: 0, street: '고려대로24길', row: 'r4', at: 'alley' },
  { id: 'bollard.chamsari.12', kind: 'bollard', district: 'chamsari', x: -414.853, z: 331.705, yaw: 1.59298, lift: 0, variant: 0, street: '고려대로24길', row: 'r4', at: 'alley' },
  { id: 'bollard.anam_station.01', kind: 'bollard', district: 'anam_station', x: -427.072, z: 190.233, yaw: -1.51776, lift: 0, variant: 1, street: '개운사길', row: 'r5', at: 'crossing' },
  { id: 'bollard.anam_station.02', kind: 'bollard', district: 'anam_station', x: -426.992, z: 191.731, yaw: -1.51776, lift: 0, variant: 1, street: '개운사길', row: 'r5', at: 'crossing' },
  { id: 'bollard.anam_station.03', kind: 'bollard', district: 'anam_station', x: -426.913, z: 193.229, yaw: -1.51776, lift: 0, variant: 1, street: '개운사길', row: 'r5', at: 'crossing' },
  { id: 'bollard.anam_station.04', kind: 'bollard', district: 'anam_station', x: -375.162, z: 223.856, yaw: -1.55337, lift: 0, variant: 0, street: '고려대로26길', row: 'r6', at: 'crossing' },
  { id: 'bollard.anam_station.05', kind: 'bollard', district: 'anam_station', x: -375.136, z: 225.356, yaw: -1.55337, lift: 0.016, variant: 0, street: '고려대로26길', row: 'r6', at: 'crossing' },
  { id: 'bollard.anam_station.06', kind: 'bollard', district: 'anam_station', x: -375.109, z: 226.855, yaw: -1.55337, lift: 0, variant: 0, street: '고려대로26길', row: 'r6', at: 'crossing' },
  { id: 'bollard.anam_station.07', kind: 'bollard', district: 'anam_station', x: -466.141, z: 228.679, yaw: 1.57933, lift: 0, variant: 1, street: '고려대로22길', row: 'r7', at: 'crossing' },
  { id: 'bollard.anam_station.08', kind: 'bollard', district: 'anam_station', x: -466.128, z: 230.179, yaw: 1.57933, lift: 0, variant: 1, street: '고려대로22길', row: 'r7', at: 'crossing' },
  { id: 'bollard.anam_station.09', kind: 'bollard', district: 'anam_station', x: -466.115, z: 231.678, yaw: 1.57933, lift: 0, variant: 1, street: '고려대로22길', row: 'r7', at: 'crossing' },
  { id: 'bollard.anam_station.10', kind: 'bollard', district: 'anam_station', x: -419.316, z: 182.031, yaw: 1.62833, lift: 0, variant: 0, street: '개운사길', row: 'r8', at: 'alley' },
  { id: 'bollard.anam_station.11', kind: 'bollard', district: 'anam_station', x: -419.23, z: 183.529, yaw: 1.62833, lift: 0, variant: 0, street: '개운사길', row: 'r8', at: 'alley' },
  { id: 'bollard.anam_station.12', kind: 'bollard', district: 'anam_station', x: -419.144, z: 185.026, yaw: 1.62833, lift: 0, variant: 0, street: '개운사길', row: 'r8', at: 'alley' },
  { id: 'bollard.anam_station.13', kind: 'bollard', district: 'anam_station', x: -418.169, z: 237.96, yaw: 1.60804, lift: 0.016, variant: 1, street: '고려대로24길', row: 'r9', at: 'crossing' },
  { id: 'bollard.anam_station.14', kind: 'bollard', district: 'anam_station', x: -418.225, z: 236.461, yaw: 1.60804, lift: 0.016, variant: 1, street: '고려대로24길', row: 'r9', at: 'crossing' },
  { id: 'bollard.anam_station.15', kind: 'bollard', district: 'anam_station', x: -362.803, z: 201.594, yaw: -3.06249, lift: 0.016, variant: 0, street: '고려대로', row: 'r10', at: 'crossing' },
  { id: 'bollard.anam_station.16', kind: 'bollard', district: 'anam_station', x: -361.308, z: 201.475, yaw: -3.06249, lift: 0.016, variant: 0, street: '고려대로', row: 'r10', at: 'crossing' },
  { id: 'bollard.godae_ap.01', kind: 'bollard', district: 'godae_ap', x: -293.207, z: 361.148, yaw: 1.00898, lift: 0, variant: 1, street: '고려대로26길', row: 'r11', at: 'alley' },
  { id: 'bollard.godae_ap.02', kind: 'bollard', district: 'godae_ap', x: -294.006, z: 362.417, yaw: 1.00898, lift: 0, variant: 1, street: '고려대로26길', row: 'r11', at: 'alley' },
  { id: 'bollard.godae_ap.03', kind: 'bollard', district: 'godae_ap', x: -294.805, z: 363.687, yaw: 1.00898, lift: 0, variant: 1, street: '고려대로26길', row: 'r11', at: 'alley' },
  { id: 'bollard.godae_ap.04', kind: 'bollard', district: 'godae_ap', x: -326.469, z: 409.002, yaw: 0.98487, lift: 0, variant: 0, street: '고려대로26길', row: 'r12', at: 'alley' },
  { id: 'bollard.godae_ap.05', kind: 'bollard', district: 'godae_ap', x: -327.298, z: 410.252, yaw: 0.98487, lift: 0, variant: 0, street: '고려대로26길', row: 'r12', at: 'alley' },
  { id: 'bollard.godae_ap.06', kind: 'bollard', district: 'godae_ap', x: -328.128, z: 411.501, yaw: 0.98487, lift: 0, variant: 0, street: '고려대로26길', row: 'r12', at: 'alley' },
  { id: 'bollard.godae_ap.07', kind: 'bollard', district: 'godae_ap', x: -370.687, z: 474.06, yaw: -1.86113, lift: 0, variant: 1, street: '고려대로26길', row: 'r13', at: 'alley' },
  { id: 'bollard.godae_ap.08', kind: 'bollard', district: 'godae_ap', x: -370.257, z: 472.623, yaw: -1.86113, lift: 0, variant: 1, street: '고려대로26길', row: 'r13', at: 'alley' },
  { id: 'bollard.godae_ap.09', kind: 'bollard', district: 'godae_ap', x: -369.828, z: 471.185, yaw: -1.86113, lift: 0, variant: 1, street: '고려대로26길', row: 'r13', at: 'alley' },
  { id: 'bollard.godae_ap.10', kind: 'bollard', district: 'godae_ap', x: -372.475, z: 285.566, yaw: -1.52993, lift: 0, variant: 0, street: '고려대로26길', row: 'r14', at: 'alley' },
  { id: 'bollard.godae_ap.11', kind: 'bollard', district: 'godae_ap', x: -372.414, z: 287.064, yaw: -1.52993, lift: 0, variant: 0, street: '고려대로26길', row: 'r14', at: 'alley' },
  { id: 'bollard.godae_ap.12', kind: 'bollard', district: 'godae_ap', x: -372.352, z: 288.563, yaw: -1.52993, lift: 0, variant: 0, street: '고려대로26길', row: 'r14', at: 'alley' },
  { id: 'bollard.godae_ap.13', kind: 'bollard', district: 'godae_ap', x: -311.543, z: 502.986, yaw: -0.33959, lift: 0, variant: 1, street: '이면도로', row: 'r15', at: 'crossing' },
  { id: 'bollard.godae_ap.14', kind: 'bollard', district: 'godae_ap', x: -310.128, z: 503.485, yaw: -0.33959, lift: 0.016, variant: 1, street: '이면도로', row: 'r15', at: 'crossing' },
  { id: 'bollard.godae_ap.15', kind: 'bollard', district: 'godae_ap', x: -365.427, z: 330.748, yaw: 1.60453, lift: 0, variant: 0, street: '고려대로26길', row: 'r16', at: 'alley' },
  { id: 'bollard.godae_ap.16', kind: 'bollard', district: 'godae_ap', x: -365.376, z: 332.248, yaw: 1.60453, lift: 0, variant: 0, street: '고려대로26길', row: 'r16', at: 'alley' },
];

export const HYDRANT_SITES: readonly AlleySite[] = [
  { id: 'hydrant.chamsari.01', kind: 'hydrant', district: 'chamsari', x: -395.268, z: 298.263, yaw: 1.63239, lift: 0, variant: 0, street: '고려대로24길' },
  { id: 'hydrant.chamsari.02', kind: 'hydrant', district: 'chamsari', x: -406.97, z: 561.61, yaw: 1.6099, lift: 0.13, variant: 1, street: '고려대로24길' },
  { id: 'hydrant.godae_ap.01', kind: 'hydrant', district: 'godae_ap', x: -289.783, z: 434.272, yaw: -2.19236, lift: 0.13, variant: 0, street: '안암로' },
  { id: 'hydrant.godae_ap.02', kind: 'hydrant', district: 'godae_ap', x: -280.283, z: 218.778, yaw: 0.0414, lift: 0.13, variant: 1, street: '고려대로' },
  { id: 'hydrant.anam_station.01', kind: 'hydrant', district: 'anam_station', x: -493.228, z: 205.372, yaw: -3.09583, lift: 0.13, variant: 0, street: '고려대로' },
  { id: 'hydrant.ogeori.01', kind: 'hydrant', district: 'ogeori', x: -498.385, z: 706.527, yaw: 0.70957, lift: 0.13, variant: 1, street: '안암로' },
  { id: 'hydrant.ogeori.02', kind: 'hydrant', district: 'ogeori', x: -321.258, z: 719.543, yaw: 1.69697, lift: 0, variant: 0, street: '무학로42길' },
  { id: 'hydrant.beophu.01', kind: 'hydrant', district: 'beophu', x: 251.952, z: -537.436, yaw: 0.55395, lift: 0.13, variant: 1, street: '월곡로' },
  { id: 'hydrant.beophu.02', kind: 'hydrant', district: 'beophu', x: 65.217, z: -431.803, yaw: 0.61748, lift: 0.13, variant: 0, street: '북악산로' },
  { id: 'hydrant.godae_front.01', kind: 'hydrant', district: 'godae_front', x: 122.825, z: -80.147, yaw: 0.92607, lift: 0.13, variant: 1, street: '안암로' },
  { id: 'hydrant.campus_edge.01', kind: 'hydrant', district: 'campus_edge', x: -371.192, z: -350.739, yaw: 2.54944, lift: 0.13, variant: 0, street: '북악산로' },
  { id: 'hydrant.campus_edge.02', kind: 'hydrant', district: 'campus_edge', x: -53.6, z: 106.643, yaw: -2.25311, lift: 0.109, variant: 1, street: '안암로' },
  { id: 'hydrant.campus_edge.03', kind: 'hydrant', district: 'campus_edge', x: -551.338, z: -533.173, yaw: 3.00382, lift: 0.016, variant: 0, street: '북악산로' },
  { id: 'hydrant.campus_edge.04', kind: 'hydrant', district: 'campus_edge', x: 186.784, z: -299.246, yaw: -1.57705, lift: 0.13, variant: 1, street: '종암로' },
];

export const CABINET_SITES: readonly AlleySite[] = [
  { id: 'cabinet.anam_station.01', kind: 'cabinet', district: 'anam_station', x: -359.375, z: 222.689, yaw: 0.0791, lift: 0.13, variant: 0, street: '고려대로' },
  { id: 'cabinet.anam_station.02', kind: 'cabinet', district: 'anam_station', x: -490.251, z: 226.659, yaw: 0.04576, lift: 0.13, variant: 1, street: '고려대로' },
  { id: 'cabinet.godae_ap.01', kind: 'cabinet', district: 'godae_ap', x: -341.058, z: 505.951, yaw: -2.19595, lift: 0.13, variant: 0, street: '안암로' },
  { id: 'cabinet.godae_ap.02', kind: 'cabinet', district: 'godae_ap', x: -291.887, z: 359.615, yaw: 1.00898, lift: 0, variant: 1, street: '고려대로26길' },
  { id: 'cabinet.godae_front.01', kind: 'cabinet', district: 'godae_front', x: 112.554, z: -101.764, yaw: -2.21613, lift: 0.13, variant: 0, street: '안암로' },
  { id: 'cabinet.godae_front.02', kind: 'cabinet', district: 'godae_front', x: 0.732, z: 73.246, yaw: 0.89191, lift: 0.13, variant: 1, street: '안암로' },
  { id: 'cabinet.beophu.01', kind: 'cabinet', district: 'beophu', x: 198.702, z: -558.078, yaw: 1.71728, lift: 0.13, variant: 0, street: '종암로' },
  { id: 'cabinet.beophu.02', kind: 'cabinet', district: 'beophu', x: 77.903, z: -440.575, yaw: 0.61657, lift: 0.13, variant: 1, street: '북악산로' },
  { id: 'cabinet.beophu.03', kind: 'cabinet', district: 'beophu', x: 207.782, z: -430.656, yaw: 1.57881, lift: 0.13, variant: 0, street: '종암로' },
  { id: 'cabinet.beophu.04', kind: 'cabinet', district: 'beophu', x: 48.35, z: -589.863, yaw: -1.27339, lift: 0, variant: 1, street: '북악산로29길' },
];

export const ALLEY_SITES: readonly AlleySite[] = [...A_FRAME_SITES, ...BOLLARD_SITES, ...HYDRANT_SITES, ...CABINET_SITES];

/** Oak, black, walnut and white lacquer for the frames of the boards. */
const FRAME_TINTS = [0xb98a55, 0x26282a, 0x6d4630, 0xe9e4d8] as const;
/** Light and dark granite. */
const GRANITE_TINTS = [0xe4e0d8, 0xb9b6b1] as const;
export const CABINET_TINTS = [0x4f7a5c, 0x9ba3a1] as const;
/** Colour of an instance, sRGB. */
export function tintOf(q: AlleySite): number {
  if (q.kind === 'a_frame') return FRAME_TINTS[q.variant % FRAME_TINTS.length]!;
  if (q.kind === 'bollard') return GRANITE_TINTS[q.variant % GRANITE_TINTS.length]!;
  if (q.kind === 'cabinet') return CABINET_TINTS[q.variant % CABINET_TINTS.length]!;
  return 0xffffff;
}
