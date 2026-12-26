/**
 * Independent GameModule 'ku_campus_props_b7': book return boxes, bicycle repair stands, shade canopies at crossings and chargers for electric
 * cars on the Korea University campus and in 안암동. Register right behind kuHeroProps in src/app/modules.ts and among the deferred groups of
 * src/render/detail_warmup.ts (see patches/w28_ku_campus_props_b7_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsB7System } from './system.ts';

export interface KuCampusPropsB7Module extends GameModule {
  readonly system: CampusPropsB7System | null;
  dispose(): void;
}

export function createKuCampusPropsB7(s: Services): KuCampusPropsB7Module {
  let system: CampusPropsB7System | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new CampusPropsB7System(s);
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB7(s);
