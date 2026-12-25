/** Names, limits and measures of anam_subway_craft. Lengths in metres. */
export const MODULE_NAME = 'anam_subway_craft';
export const MAX_DRAW_CALLS = 4;
/** Horizontal distance from the camera to the pole of an exit beyond which nothing of that exit is drawn. */
export const CULL_DISTANCE_M = 130;

/** Colour of Seoul subway line 6. */
export const LINE6 = 0xcd7c2f, LINE6_CSS = '#cd7c2f';

/** The city raises its pavements by this much above the terrain. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

/**
 * Pole sign. The pole stands on the origin. The light box hangs out to the right of its front like a flag, from x0 to x1, so that it stays above
 * the pavement where the pole stands close to the kerb.
 */
export const POLE = { height: 3.6, radius: 0.06, baseHalf: 0.15 } as const;
export const SIGN = { x0: -0.4, x1: 1.1, y0: 3, y1: 3.527, thick: 0.2 } as const;
/** Small notice at eye level on both sides of the pole. */
export const NOTICE = { width: 0.36, height: 0.18, y: 1.56 } as const;

export const BOLLARD = { height: 0.9, radius: 0.057, baseRadius: 0.085 } as const;

/** Paving tile for blind people: edge length, and the height of its top above the drawn ground. */
export const TILE = 0.3, TILE_LIFT_M = 0.025;

/** Clearances that the sites keep. tests/places/anam_subway_craft.test.ts checks them against the map. */
export const MIN_HOLE_CLEARANCE_M = 0.5;
export const MIN_PASSAGE_M = 1.8;
export const MIN_KERB_CLEARANCE_M = 0.25;
/** From a post to a line on which people walk. */
export const MIN_WALK_CLEARANCE_M = 0.45;
export const MIN_CROSSING_CLEARANCE_M = 0.3;
export const MIN_PROP_CLEARANCE_M = 0.3;
/** Ground before the stairs on which no post stands: half its width and its length. */
export const ENTRY = { halfWidth: 1.35, length: 3 } as const;

/** The signs start to glow at this value of environment.night and reach full strength at the second one. */
export const GLOW_FROM = 0.15, GLOW_FULL = 0.65, SIGN_GLOW = 1.35;
/** 0 by day, 1 at night, without a step in between. */
export function glowOf(night: number): number {
  const t = Number.isFinite(night) ? Math.min(1, Math.max(0, (night - GLOW_FROM) / (GLOW_FULL - GLOW_FROM))) : 0;
  return t * t * (3 - 2 * t);
}
