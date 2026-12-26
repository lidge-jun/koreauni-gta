/**
 * Placements of the independent GameModule 'anam_street_murals': ten murals on blank outer walls of 참살이길, 법후, 고대앞 and the edges of
 * the campus.
 *
 * The walls were searched on world.json and nav.bin with the houses, shop fronts and signs that src/city really draws, with and without the
 * shop survey, near and far, together with what the other modules put on walls. Then they were frozen here. A wall was taken only where
 * nothing at all stands out from it or is cut into it behind the mural. tests/places/anam_street_murals.test.ts repeats the checks.
 *
 * Frame of a mural: u to the right as seen from the street, y up, n away from the wall.
 */
export const MODULE_NAME = 'anam_street_murals';

/** Murals are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 130;
export const MAX_DRAW_CALLS = 2;

/** Distance of the paint from the plain of the wall. Plinths stand out by 0.035 m and flat far windows by 0.08 m, so neither ever meets it. */
export const WALL_OFFSET_M = 0.04;
export const OFFSET_RANGE_M = [0.035, 0.045] as const;
export const WIDTH_RANGE_M = [2.6, 4.2] as const;
export const HEIGHT_RANGE_M = [1.8, 2.6] as const;
/** Lower edge above the ground in front of it, everywhere along the mural. */
export const LIFT_RANGE_M = [0.65, 1.1] as const;
/** From both ends of the wall. */
export const MIN_END_M = 0.4;
/** From windows, doors, signs, pipes, cables, air conditioners and everything else on the wall. */
export const MIN_GAP_M = 0.1;

export type MuralZone = 'chamsari' | 'beophu' | 'godae_front' | 'campus_edge';
/** 0 tiger, 1 자유 · 정의 · 진리, 2 music and coffee, 3 crimson wave. */
export type DesignIndex = 0 | 1 | 2 | 3;
/** What the wall is made of: how much of its joints comes through the paint. */
export type WallKind = 'plaster' | 'brick' | 'stone';

export interface MuralSite {
  readonly id: string;
  readonly zone: MuralZone;
  readonly label: string;
  readonly building: string;
  readonly wall: WallKind;
  readonly design: DesignIndex;
  /** Middle of the mural on the plain of the wall. */
  readonly x: number;
  readonly z: number;
  /** Radians about y. The mural looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  /** Lower edge above the terrain below its middle. */
  readonly up: number;
}

export const MURAL_SITES: readonly MuralSite[] = [
  { id: 'chamsari_26gil', zone: 'chamsari', label: '참살이길 동쪽, 고려대로26길 석조 외벽', building: '4c7695d1-7322-4052-8e70-1d70e0e3bbe5', wall: 'stone', design: 3, x: -354.623, z: 453.065, yaw: -2.1954, width: 3.6, height: 1.8, up: 0.768 },
  { id: 'chamsari_shops', zone: 'chamsari', label: '참살이길과 고려대로26길 사이, 상가 옆 외벽', building: 'dc326513-12bd-4a58-b723-ae7a121499bb', wall: 'stone', design: 2, x: -378.7, z: 262.092, yaw: -2.9905, width: 2.7, height: 1.8, up: 0.788 },
  { id: 'chamsari_west', zone: 'chamsari', label: '참살이길 서쪽, 안암로 쪽 단층 외벽', building: 'vw15455-25332', wall: 'stone', design: 0, x: -452.301, z: 532.323, yaw: 1.4121, width: 4.2, height: 2.6, up: 0.83 },
  { id: 'beophu_gym', zone: 'beophu', label: '법후 북악산로, 체육생활관 길가 외벽', building: '448705121', wall: 'plaster', design: 0, x: 121.886, z: -455.838, yaw: 2.4224, width: 4.2, height: 2.25, up: 1 },
  { id: 'beophu_31gil', zone: 'beophu', label: '법후 북악산로31길 모퉁이, 타일 외벽', building: '4fff631a-703a-408a-8add-fdde93e7da01', wall: 'stone', design: 2, x: 111.461, z: -564.866, yaw: -2.8406, width: 2.8, height: 1.9, up: 0.831 },
  { id: 'beophu_3gil', zone: 'beophu', label: '법후 종암로3길 빌라 외벽', building: 'fbe1006f-9d65-4689-81aa-749e400b89e1', wall: 'stone', design: 3, x: 21.852, z: -532.387, yaw: 1.876, width: 3, height: 2.05, up: 0.858 },
  { id: 'godae_20ga', zone: 'godae_front', label: '고대앞 안암로20가길, 석재로 마감한 1층 외벽', building: 'd9ac9d9f-2933-4341-b9c4-ce5c42db63fb', wall: 'stone', design: 1, x: 132.38, z: 75.68, yaw: -1.5667, width: 3.2, height: 2.2, up: 0.852 },
  { id: 'godae_brick', zone: 'godae_front', label: '고대앞 고산자로60길 옆, 붉은 벽돌 외벽', building: 'vw22015-20993', wall: 'brick', design: 2, x: 203.059, z: 101.763, yaw: 1.1859, width: 3.6, height: 1.8, up: 0.828 },
  { id: 'campus_international', zone: 'campus_edge', label: '캠퍼스 서쪽 가장자리, 국제관 외벽', building: '394382777', wall: 'stone', design: 1, x: -306.55, z: 47.647, yaw: -0.6979, width: 3.5, height: 2.4, up: 0.941 },
  { id: 'campus_science', zone: 'campus_edge', label: '자연계 캠퍼스 가장자리, 생명과학관 동관 외벽', building: '26628712', wall: 'stone', design: 0, x: -518.635, z: 320.103, yaw: -1.0251, width: 3.2, height: 1.8, up: 0.936 },
];

/** Height of the lower edge, or null where the map has no ground. */
export function baseOf(world: { terrainHeight(x: number, z: number): number }, s: Pick<MuralSite, 'x' | 'z' | 'up'>): number | null {
  const y = world.terrainHeight(s.x, s.z) + s.up;
  return Number.isFinite(s.x + s.z + y) ? y : null;
}
/** A point of a mural's frame on the map. */
export function pointOf(s: Pick<MuralSite, 'x' | 'z' | 'yaw'>, u: number, n: number): readonly [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + n * sin, s.z - u * sin + n * cos];
}
