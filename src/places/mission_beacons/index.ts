import type { GameModule, Services } from '../../contracts/loop.ts';
import { MissionBeaconsSystem } from './beacons.ts';
import type { MissionBeaconsStats } from './beacons.ts';
import {
  CHEVRON_LIFT_M,
  CHEVRON_MAX_DIST_M,
  CHEVRON_MIN_DIST_M,
  CHEVRON_SPACING_M,
  IVORY_GOLD_HEX,
  IVORY_GOLD_RGB,
  KU_CRIMSON_HEX,
  KU_CRIMSON_RGB,
  MAX_DRAW_CALLS,
  MAX_OBJECTIVE_BEACONS,
  MAX_ROUTE_CHEVRONS,
  MODULE_NAME,
  PROXIMITY_FADE_END_M,
  PROXIMITY_FADE_START_M,
  RING_DIAMETER_M,
  RING_LIFT_M,
  SHAFT_BOTTOM_RADIUS_M,
  SHAFT_HEIGHT_M,
  SHAFT_TOP_RADIUS_M,
  computeProximityFade,
  sampleRouteChevrons,
  smoothstep01,
} from './config.ts';
import {
  buildChevronGeometry,
  buildRingGeometry,
  buildShaftGeometry,
} from './geometry.ts';

export function createMissionBeacons(
  s: Services,
): GameModule & { readonly system: MissionBeaconsSystem | null } {
  let system: MissionBeaconsSystem | null = null;

  return {
    name: MODULE_NAME,
    get system(): MissionBeaconsSystem | null {
      return system;
    },
    async init(): Promise<void> {
      system = new MissionBeaconsSystem(s);
    },
    frame: {
      animate({ frameDt }): void {
        system?.update(frameDt);
      },
    },
    reset(): void {
      system?.reset();
    },
    dispose(): void {
      system?.dispose();
      system = null;
    },
  };
}

export {
  MissionBeaconsSystem,
  MODULE_NAME,
  KU_CRIMSON_HEX,
  IVORY_GOLD_HEX,
  KU_CRIMSON_RGB,
  IVORY_GOLD_RGB,
  MAX_DRAW_CALLS,
  MAX_OBJECTIVE_BEACONS,
  MAX_ROUTE_CHEVRONS,
  RING_LIFT_M,
  RING_DIAMETER_M,
  SHAFT_HEIGHT_M,
  SHAFT_BOTTOM_RADIUS_M,
  SHAFT_TOP_RADIUS_M,
  PROXIMITY_FADE_START_M,
  PROXIMITY_FADE_END_M,
  CHEVRON_MIN_DIST_M,
  CHEVRON_MAX_DIST_M,
  CHEVRON_LIFT_M,
  CHEVRON_SPACING_M,
  smoothstep01,
  computeProximityFade,
  sampleRouteChevrons,
  buildRingGeometry,
  buildShaftGeometry,
  buildChevronGeometry,
};
export type { MissionBeaconsStats };
