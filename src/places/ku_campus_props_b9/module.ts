/**
 * Independent GameModule 'ku_campus_props_b9': cafe parasol sets, fire hydrants, stone planter urns and utility boxes on the campus and in Anam.
 * Register right behind kuCampusPropsB8 in src/app/modules.ts and name it in src/render/detail_warmup.ts (see patches/w29_ku_campus_props_b9_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsSystem } from './props.ts';

export interface KuCampusPropsB9Module extends GameModule {
  readonly system: CampusPropsSystem | null;
}

export function createKuCampusPropsB9(s: Services): KuCampusPropsB9Module {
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB9(s);
