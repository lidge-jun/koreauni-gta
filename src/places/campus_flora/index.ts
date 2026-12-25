export { createCampusFlora, createModule } from './module.ts';
export type { CampusFloraModule } from './module.ts';
export { CampusFloraSystem } from './system.ts';
export type { CampusFloraServices, CampusFloraStats, PlacedFlora } from './system.ts';
export {
  CULL_DISTANCE_M,
  FERN_SITES,
  FLORA_SITES,
  FOOTPRINTS,
  IVY_TRELLIS_SITES,
  MAX_DRAW_CALLS,
  MIN_PASSAGE_M,
  MIN_ROAD_CLEARANCE_M,
  MIN_SPOT_CLEARANCE_M,
  MODULE_NAME,
  PLANTER_SITES,
  ROCK_SITES,
  STONE_POT_SITES,
  WILDFLOWER_SITES,
} from './sites.ts';
export type { EntranceSite, FloraKind, FloraSite, PlanterSite, PlanterZone } from './sites.ts';
export { ATLAS_PX, CELL, CELL_PX, OPAQUE_CELLS, cellUv, createFloraAtlas, paintFloraAtlas } from './textures.ts';
export type { CellName } from './textures.ts';
export {
  KERB_HEIGHT_M,
  SKIRT_M,
  TRELLIS_HEIGHT_M,
  buildBedFlowers,
  buildBoxwoodHedge,
  buildFern,
  buildIvyTrellis,
  buildMossyRock,
  buildPlanterKerb,
  buildStonePot,
  buildWildflowers,
} from './geometry.ts';
