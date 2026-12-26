/**
 * Independent GameModule 'ku_campus_props_b5': vending machines, parcel lockers, notice kiosks and flower planters on the campus and in Anam.
 * Register right behind kuPlazaPropsB4 in src/app/modules.ts (see patches/w27_ku_campus_props_b5_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsSystem } from './system.ts';

export interface KuCampusPropsB5Module extends GameModule {
  readonly system: CampusPropsSystem | null;
}

export function createKuCampusPropsB5(s: Services): KuCampusPropsB5Module {
  let system: CampusPropsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new CampusPropsSystem(s);
      // The start of the game does not wait for street decoration.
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB5(s);
