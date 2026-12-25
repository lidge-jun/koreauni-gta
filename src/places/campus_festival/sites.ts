/**
 * Placements of the independent GameModule 'campus_festival' (입실렌티 · 고연전 축제):
 *   1. ten overhead pennant garlands along 정문 -> 중앙광장 -> 본관 and in 민주광장, each between two slim masts
 *      that also carry one long cheering banner each
 *   2. the cheering podium in 민주광장 with its drum, its speaker stacks and the E spot in front of it
 *
 * The coordinates were searched against public/data/world.json, the floors of 중앙광장, the trees and lanterns of the
 * city generator, the people and marks of all missions and the placements of the other modules.
 * tests/places/campus_festival.test.ts repeats the checks.
 */
import type { WorldQuery } from '../../contracts/world.ts';

export const MODULE_NAME = 'campus_festival';

/** Horizontal distance from the camera beyond which a garland or the podium is left out, metres. */
export const CULL_DISTANCE_M = 130;
/** Frame, pennants, banners, podium and confetti are five; six is the budget. */
export const MAX_DRAW_CALLS = 6;
/** Every wire, pennant and banner stays at least this far above the ground below it, metres. */
export const MIN_OVERHEAD_CLEARANCE_M = 4.6;
/** Distance that masts, podium and E spot keep from every other E spot, metres. */
export const MIN_SPOT_CLEARANCE_M = 3;

export const CRIMSON = 0x8b0029;
export const IVORY = 0xf6f1e7;
export const GOLD = 0xc5a059;

export const BANNER_TEXTS = ['입실렌티', '민족고대', '필승 전승 압승', '안암의 함성'] as const;
export const CHEER_LINE = '민족고대! 입실렌티! 필승 전승 압승!';
export const CHEER_PROMPT = '입실렌티 응원 구호 외치기';

/** Ends of a wire above the highest ground of its span, metres. */
export const WIRE_HEIGHT_M = 6.7;
export const WIRE_SEGMENTS = 12;
export const MAST_HEIGHT_M = 7.4;
export const PENNANT = { width: 0.42, drop: 0.58, spacing: 0.6 } as const;
/** gap: between the mast and the near edge of the cloth. bottom: above the highest ground below the cloth. */
export const BANNER = { width: 0.95, height: 2.35, gap: 0.1, bottom: 4.7 } as const;

export type P2 = readonly [x: number, z: number];
export type FestivalZone = 'main_gate' | 'central_plaza' | 'main_hall' | 'minju_plaza';

export interface GarlandSpan {
  readonly id: string;
  readonly zone: FestivalZone;
  readonly label: string;
  readonly a: P2;
  readonly b: P2;
  readonly sag: number;
  /** Bare wire at the end a, metres, so that no pennant hangs in front of a banner there. */
  readonly bareM?: number;
  /** Index into BANNER_TEXTS for the mast at a and at b. */
  readonly banners: readonly [number, number];
  /**
   * Direction that both banners face, radians about y. Without it they hang in line with the wire, so that people who
   * walk below it read them.
   */
  readonly bannerYaw?: number;
}

export interface CheerStage {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** The podium looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Half extents of podium and speakers together, metres. */
  readonly halfW: number;
  readonly halfD: number;
  /** Distance of the E spot in front of the middle, metres, and its radius. */
  readonly spotAhead: number;
  readonly spotRadius: number;
}

/** Looks from the south side of the lawn towards the two paths that arrive from 중앙광장. */
export const CHEER_STAGE: CheerStage = {
  id: 'cheer_stage',
  label: '입실렌티 응원 단상',
  x: -87,
  z: 118,
  yaw: 2.86,
  halfW: 3.6,
  halfD: 1.7,
  spotAhead: 2.9,
  spotRadius: 2.4,
};

export const GARLAND_SPANS: readonly GarlandSpan[] = [
  { id: 'gate_1', zone: 'main_gate', label: '정문 안 광장', a: [-10.61, 0.02], b: [1.25, -13.51], sag: 0.8, banners: [0, 1] },
  { id: 'gate_2', zone: 'main_gate', label: '중앙광장 들머리', a: [-19.64, -7.89], b: [-7.77, -21.42], sag: 0.8, banners: [2, 3] },

  { id: 'plaza_west_1', zone: 'central_plaza', label: '중앙광장 서쪽 보행로', a: [-77.38, -34.55], b: [-70.79, -42.07], sag: 0.5, banners: [1, 0] },
  { id: 'plaza_east_1', zone: 'central_plaza', label: '중앙광장 동쪽 보행로', a: [-48.38, -67.64], b: [-41.79, -75.16], sag: 0.5, banners: [0, 1] },
  { id: 'plaza_west_2', zone: 'central_plaza', label: '중앙광장 서쪽 보행로 위', a: [-92.42, -47.74], b: [-85.83, -55.26], sag: 0.5, banners: [3, 2] },
  { id: 'plaza_east_2', zone: 'central_plaza', label: '중앙광장 동쪽 보행로 위', a: [-63.42, -80.83], b: [-56.83, -88.35], sag: 0.5, banners: [2, 3] },

  { id: 'hall_1', zone: 'main_hall', label: '본관 진입로 아래', a: [-123.2, -92.8], b: [-111.8, -104.2], sag: 0.7, banners: [0, 3] },
  { id: 'hall_2', zone: 'main_hall', label: '본관 앞', a: [-144.72, -116.74], b: [-132.7, -128.76], sag: 0.7, banners: [1, 2] },

  // Both run out from the sides of the podium and frame the place where people stand.
  { id: 'minju_1', zone: 'minju_plaza', label: '민주광장 응원석 동쪽', a: [-81.62, 119.56], b: [-78, 107.07], sag: 0.6, bareM: 2.4, banners: [0, 2], bannerYaw: CHEER_STAGE.yaw },
  { id: 'minju_2', zone: 'minju_plaza', label: '민주광장 응원석 서쪽', a: [-92.38, 116.44], b: [-88.76, 103.95], sag: 0.6, bareM: 2.4, banners: [1, 3], bannerYaw: CHEER_STAGE.yaw },
];

/** A point of the podium's frame on the map: u to its left-hand side, v towards the audience. */
export function stageToWorld(u: number, v: number, stage: Pick<CheerStage, 'x' | 'z' | 'yaw'> = CHEER_STAGE): [number, number] {
  const s = Math.sin(stage.yaw);
  const c = Math.cos(stage.yaw);
  return [stage.x + u * c + v * s, stage.z - u * s + v * c];
}

/** Where the player stands to cheer. */
export const CHEER_SPOT: P2 = stageToWorld(0, CHEER_STAGE.spotAhead);

/**
 * Height of the top surface outdoors. 중앙광장 lies over an opening in the terrain and is made of many floors; exactly on
 * the seam of two of them the query finds none, so the points around are asked as well.
 */
export function groundY(world: WorldQuery, x: number, z: number): number {
  for (const [dx, dz] of [[0, 0], [0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]] as const) {
    const hit = world.ground(x + dx, z + dz);
    if (hit && Number.isFinite(hit.y)) return hit.y;
  }
  const y = world.terrainHeight(x, z);
  return Number.isFinite(y) ? y : 0;
}

/** Height of the wire below the straight line between its ends, as a share of the sag. u: 0..1 */
export const dip = (u: number): number => 4 * u * (1 - u);

/** Corner points of an upright box of the podium's frame on the map, and its middle. */
export function footprint(halfW: number, halfD: number): P2[] {
  return [[0, 0], [-halfW, -halfD], [halfW, -halfD], [halfW, halfD], [-halfW, halfD]].map(([u, v]) => stageToWorld(u!, v!));
}
