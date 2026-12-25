/**
 * Independent GameModule 'anam_parked_fleet': parked Seoul taxis and delivery scooters on the kerbs around the Anam campus.
 * Register between missionBeacons and ui in src/app/modules.ts (see patches/w14_anam_parked_fleet_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { ParkedFleetSystem } from './system.ts';

export interface AnamParkedFleetModule extends GameModule {
  readonly system: ParkedFleetSystem | null;
}

export function createAnamParkedFleet(s: Services): AnamParkedFleetModule {
  let system: ParkedFleetSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new ParkedFleetSystem(s);
      // The start of the game does not wait for street decoration.
      void system.load();
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
    },
    reset() {
      system?.updateCulling();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamParkedFleet(s);
