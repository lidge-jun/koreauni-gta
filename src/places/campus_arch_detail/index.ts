export {
  FLUSH_TRIM_MAX_OFFSET,
  MIN_WALL_OFFSET,
  classifyCampusBuildings,
  cleanPolygonRing,
  makeWallBoxMatrix,
  makeWorldBoxMatrix,
  pointInRing,
  pointInsideBuilding,
  pointToSegmentDist,
  ringSignedArea,
  roadClearanceAt,
  wallPoint,
} from './classify.ts';
export type {
  ArchIdiom,
  ClassifiedBuilding,
  CornerInfo,
  InstanceRecord,
  Point2,
  WallSegment,
} from './classify.ts';
export { buildGothicDetails } from './gothic.ts';
export type { GothicInstances } from './gothic.ts';
export { buildModernDetails } from './modern.ts';
export type { ModernInstances } from './modern.ts';
export { buildCampusPlaques } from './plaques.ts';
export type { PlaqueBuildResult, PlaquePlacement } from './plaques.ts';
export {
  NIGHT_FULL_END_MIN,
  NIGHT_FULL_START_MIN,
  NIGHT_OFF_MID_MIN,
  NIGHT_ON_MID_MIN,
  NIGHT_RAMP_END_MIN,
  NIGHT_RAMP_START_MIN,
  buildNightLighting,
  computeArchNightFactor,
} from './lighting.ts';
export type { LightingInstances } from './lighting.ts';
export { createArchMaterials } from './materials.ts';
export type { ArchMaterials } from './materials.ts';
export {
  CampusArchDetail,
  MAX_DRAW_CALLS,
  MODULE_NAME,
  createCampusArchDetail,
  createModule,
} from './module.ts';
export type { ArchDetailStats } from './module.ts';
