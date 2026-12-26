/**
 * Independent GameModule 'ku_campus_props_b14': pergolas, parcel lockers, bell pavilions and recycling stations on the Korea University campus and
 * in the streets of Anam. Register right behind kuCampusPropsB6 in src/app/modules.ts and in both lists of src/render/detail_warmup.ts (see
 * patches/w30_ku_campus_props_b14_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsB14System } from './system.ts';

export interface KuCampusPropsB14Module extends GameModule {
  readonly system: CampusPropsB14System | null;
  dispose(): void;
}

export function createKuCampusPropsB14(s: Services): KuCampusPropsB14Module {
  let system: CampusPropsB14System | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new CampusPropsB14System(s);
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB14(s);
