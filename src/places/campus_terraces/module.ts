/**
 * Independent GameModule 'campus_terraces': study tables with parasols, bicycle racks, recycling stations and pergolas on the campus.
 * Register right after hospitalDistrict in src/app/modules.ts (see patches/w12_campus_terraces_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusTerracesSystem } from './system.ts';

export interface CampusTerracesModule extends GameModule {
  readonly system: CampusTerracesSystem | null;
}

export function createCampusTerraces(s: Services): CampusTerracesModule {
  let system: CampusTerracesSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new CampusTerracesSystem(s);
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
      animate() {
        system?.updateEnvironment();
      },
    },
    reset() {
      system?.reset();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusTerraces(s);
