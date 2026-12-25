export { createCampusMonuments, createModule } from './module.ts';
export type { CampusMonumentsModule } from './module.ts';
export { CampusMonumentsSystem } from './system.ts';
export type {
  CampusMonumentsOptions,
  CampusMonumentsServices,
  CampusMonumentsStats,
  GlbLoadStatus,
  PlacedPoint,
} from './system.ts';
export {
  GLB_CULL_DISTANCE,
  MAX_FALLBACK_DRAW_CALLS,
  MODULE_NAME,
  MONUMENT_418_ASSET_ID,
  MONUMENT_418_HEIGHT,
  MONUMENT_418_SITE,
  PHYSICS_OWNER,
  STONE_LANTERN_ASSET_ID,
  STONE_LANTERN_HEIGHT,
  STONE_LANTERN_SITES,
  WAYFINDING_STELE_HEIGHT,
  WAYFINDING_STELE_SITES,
  allCampusMonumentSites,
} from './sites.ts';
export type {
  DirectionEntry,
  LanternAxis,
  MonumentSite,
  SpatialSpotRecord,
  StoneLanternSite,
  WayfindingSteleSite,
} from './sites.ts';
export {
  BRONZE_GOLD_HEX,
  KU_CRIMSON_HEX,
  createMonumentPlaqueTextures,
  createWayfindingAtlasTextures,
  wayfindingCellUv,
} from './textures.ts';
export {
  buildMonument418Geometries,
  buildStoneLanternGeometries,
  buildWayfindingSteleBodyGeometry,
  buildWayfindingSteleSignsGeometry,
} from './geometry.ts';
