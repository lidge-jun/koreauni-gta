/**
 * Independent GameModule 'campus_autumn_carpet': carpets of ginkgo and maple leaves below 16 trees of the campus and 안암동, and a few leaves
 * that the wind turns just above them.
 * Register right after campusFlora in src/app/modules.ts (see patches/w26_campus_autumn_carpet_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { AutumnCarpetSystem } from './system.ts';

export interface CampusAutumnCarpetModule extends GameModule {
  readonly system: AutumnCarpetSystem | null;
}

export function createCampusAutumnCarpet(s: Services): CampusAutumnCarpetModule {
  let system: AutumnCarpetSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new AutumnCarpetSystem(s);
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

export const createModule: ModuleFactory = (s) => createCampusAutumnCarpet(s);
