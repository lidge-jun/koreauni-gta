export {
  BULB_DROP_M,
  BULB_RADIUS_M,
  CATENARY_SEGMENTS,
  CULL_DISTANCE_M,
  MAX_DRAW_CALLS,
  MINJU_STAGE_SITE,
  MIN_STRING_CLEARANCE_M,
  MODULE_NAME,
  NIGHT_FULL_THRESHOLD,
  NIGHT_START_THRESHOLD,
  STREETLAMP_HALO_SITES,
  STRING_LIGHT_SPANS,
  TARGET_CLEARANCE_MAX_M,
  TARGET_CLEARANCE_MIN_M,
  catenaryDip,
  computeNightActivation,
  hashUnit,
  sampleGroundY,
  sampleSpanGroundRange,
  stageLocalToWorld,
} from './sites.ts';
export type {
  AlleyZone,
  HaloAxis,
  MinjuStageSpec,
  StreetlampHaloSpec,
  StringLightSpanSpec,
} from './sites.ts';
export { createNightCampusMaterials } from './materials.ts';
export type {
  AmbientPanelMaterialBundle,
  GlowBulbMaterialBundle,
  NightCampusMaterials,
  SoftHaloMaterialBundle,
} from './materials.ts';
export { NightCampusSystem } from './system.ts';
export type {
  BulbInstanceRecord,
  HaloInstanceRecord,
  NightCampusOptions,
  NightCampusServices,
  NightCampusStats,
  PanelInstanceRecord,
  SpanClearanceReport,
  WireInstanceRecord,
} from './system.ts';
export { createModule, createNightCampus } from './module.ts';
export type { NightCampusModule } from './module.ts';
