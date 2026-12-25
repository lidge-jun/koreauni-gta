export { createCampusTransit, createModule } from './module.ts';
export type { CampusTransitModule } from './module.ts';
export { CampusTransitSystem, CULL_DISTANCE, DWELL_S, fitModel, GLB_SLOTS, MAX_DRAW_CALLS, MODULE_NAME, TRAFFIC_PATIENCE_S, YIELD_ANGLE, YIELD_DISTANCE, YIELD_GAP } from './system.ts';
export type { Bus, BusPhase, BusPose, GlbStatus, Signal, TransitStats } from './system.ts';
export { aheadOn, buildTransitRoutes, groundY, LINES, RoadGraph, sampleRoute } from './routes.ts';
export type { LineSpec, ResolvedStop, RoutePoint, TransitLineId, TransitRoute } from './routes.ts';
export { ATLAS_SIZE, buildBusBody, buildWheel, lampSpots, PANELS, SHAPES, SKIRT_Y, wheelSpots } from './geometry.ts';
export type { BusShape } from './geometry.ts';
export { createTransitTextures, LIVERIES } from './textures.ts';
