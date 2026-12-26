export { CODEX_HALF, DELIVERIES_FROM, famesOf, NO_FAMES, readReputation, RUN_STARS, STREAK_FROM, TAXI_STREAK_FROM } from './fame.ts';
export { fits, LINES, LINES_V1, LinePicker, MAX_LINE_LENGTH, NIGHT_FROM, RAIN_FROM } from './lines.ts';
export { CHIME_MIN, LANDMARK_RADIUS_M, LANDMARK_SITES, LANDMARKS, landmarksNear, LINES_V2, nowhere } from './lines_v2.ts';
export { LINES_ALL, LINES_V3, noSpots, SPOT_RADIUS_M, SPOT_SITES, SPOTS, spotsNear, stageAt } from './lines_v3.ts';
export { LINES_ALL_V4, LINES_V4, noSpotsV4, SPOT_SITES_V4, SPOTS_V4, spotsNearV4 } from './lines_v4.ts';
export { LINES_ALL_V5, LINES_V5, noSpotsV5, SPOT_SITES_V5, SPOTS_V5, spotsNearV5 } from './lines_v5.ts';
export { campusBanterOf, createCampusBanter, createModule, MODULE_NAME } from './module.ts';
export { OVERLAYS } from './neighbours.ts';
export { fitsV5, LinePickerV5 } from './picker.ts';
export { clearance, EDGE_FADE_PX, hudZones, MARGIN_PX, overlaps } from './safe_area.ts';
export { BanterSystem, DEEDS_EVERY_S, FAR_M, GAP_S, MAX_BUBBLES, NEAR_M, PERSON_COOLDOWN_S, SHOW_S } from './system.ts';
export type {
  BanterBubble, BanterLine, BanterMoment, BanterStats, BanterZone, Box, CampusBanterOptions, CampusFames, CampusSpot, CampusSpotV4, CampusSpotV5, FameId, Landmark, NearSites, NearSpots,
  NearSpotsV4, NearSpotsV5, Stage, YieldReason,
} from './types.ts';
export { CAMPUS_BANTER_CSS, sizeOf } from './view.ts';
export { banterZoneAt, ZONE_SHAPES } from './zones.ts';
