/**
 * Independent GameModule 'campus_sports_craft': the fittings of 녹지운동장, 화정체육관 and the stairs of 애기능.
 * Register right after campusTerraces in src/app/modules.ts (see patches/w24_campus_sports_craft_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusSportsCraftSystem } from './system.ts';

export interface CampusSportsCraftModule extends GameModule {
  readonly system: CampusSportsCraftSystem | null;
}

export function createCampusSportsCraft(s: Services): CampusSportsCraftModule {
  let system: CampusSportsCraftSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new CampusSportsCraftSystem(s);
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
      animate({ frameDt }) {
        system?.updateEnvironment(frameDt);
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

export const createModule: ModuleFactory = (s) => createCampusSportsCraft(s);
