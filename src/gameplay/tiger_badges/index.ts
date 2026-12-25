export {
  BADGE_BONUS_REASON, BADGE_COUNT_KEY, BADGE_MILESTONES, BADGE_REWARD_REASON, BADGE_REWARD_WON, BADGE_TOTAL, badgeKey, GUARDIAN_TITLE, MODULE_NAME,
  PICKUP_HEIGHT_M, PICKUP_RADIUS_M, SENSE_COOLDOWN_S, SENSE_RADIUS_M, TIGER_BADGES,
} from './catalog.ts';
export type { BadgeMilestone, TigerBadge } from './catalog.ts';
export { TigerChime } from './audio.ts';
export { buildShieldGeometry, createEmblemTexture, paintEmblem } from './emblem.ts';
export { BadgeTracker } from './tracker.ts';
export type { BadgePickup } from './tracker.ts';
export { BadgeVisuals, CULL_DISTANCE_M, MAX_DRAW_CALLS } from './visuals.ts';
export { createModule, createTigerBadges } from './module.ts';
export type { NearestBadge, TigerBadgesAPI, TigerBadgesModule, TigerBadgesOptions } from './module.ts';
