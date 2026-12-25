/** Names, limits and measures of anam_signage_craft. Lengths in metres. */
export const MODULE_NAME = 'anam_signage_craft';
export const MAX_DRAW_CALLS = 4;
/** Horizontal distance from the camera beyond which nothing is drawn. */ export const CULL_DISTANCE = 130;

/** Lowest point of a hanging sign above the ground below it. */ export const MIN_CLEARANCE = 3.4;
/** The city raises its pavements by this much above the terrain, and people walk on top. */ export const KERB_HEIGHT = 0.13;
/** Highest point of a sign below the roof of its house. */ export const ROOF_MARGIN = 0.3;

/** Lit box of a hanging sign. It starts `gap` in front of the wall. */
export const BLADE = { width: 0.62, height: 1.86, thick: 0.17, gap: 0.24 } as const;
/** From the wall to the outermost edge, and half the width of the whole sign with its wall plates. */
export const BLADE_REACH = BLADE.gap + BLADE.width, BLADE_HALF = 0.1;
/** Folding board on the pavement: half width, half depth at the feet, height. */
export const BOARD = { halfWidth: 0.28, halfDepth: 0.25, height: 0.98 } as const;

export const BOARD_ROAD_GAP = 1, BOARD_WALL_GAP = [0.4, 1.2] as const, BOARD_SPOT_GAP = 1.8;

/** The boxes start to glow at this value of environment.night and reach full strength at the second one. */
export const GLOW_FROM = 0.2, GLOW_FULL = 0.7;
/** Emissive strength at night: the light boxes, and the posters that only catch the light of the shop behind them. */
export const BLADE_GLOW = 1.5, POSTER_GLOW = 0.28;
/** 0 by day, 1 at night, without a step in between. */
export function glowOf(night: number): number {
  const t = Number.isFinite(night) ? Math.min(1, Math.max(0, (night - GLOW_FROM) / (GLOW_FULL - GLOW_FROM))) : 0;
  return t * t * (3 - 2 * t);
}
