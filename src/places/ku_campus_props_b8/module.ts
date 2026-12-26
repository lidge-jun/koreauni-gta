/**
 * Independent GameModule 'ku_campus_props_b8': drinking fountains, emergency bell posts, bus arrival totems and chess tables around the Anam campus.
 * Register right behind kuPlazaPropsB4 in src/app/modules.ts (see patches/w28_ku_campus_props_b8_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsSystem } from './system.ts';

export interface KuCampusPropsB8Module extends GameModule {
  readonly system: CampusPropsSystem | null;
}

export function createKuCampusPropsB8(s: Services): KuCampusPropsB8Module {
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB8(s);
