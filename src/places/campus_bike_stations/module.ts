/**
 * Independent GameModule 'campus_bike_stations': six Seoul public bike stations around the campus.
 * Decoration only: it takes no key, writes nothing to the HUD and never calls the physics.
 * Register right behind weatherLife, before beophuDistrict, in src/app/modules.ts (see patches/w16_campus_bike_stations_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { BikeStationsSystem } from './system.ts';

export interface CampusBikeStationsModule extends GameModule {
  readonly system: BikeStationsSystem | null;
}

export function createCampusBikeStations(s: Services): CampusBikeStationsModule {
  let system: BikeStationsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new BikeStationsSystem(s);
      // The start of the game does not wait for the bikes. Racks and signs are there at once.
      void system.load();
    },
    frame: {
      stream() {
        system?.update();
      },
    },
    reset() {
      system?.update();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusBikeStations(s);
