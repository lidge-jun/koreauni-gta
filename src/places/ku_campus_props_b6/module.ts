/**
 * Independent GameModule 'ku_campus_props_b6': solar charging benches, cash machine booths, campus map boards and recycling bins on the
 * Korea University campus and in the streets of Anam. Register right behind kuHeroProps in src/app/modules.ts and in the DEFERRED groups of
 * src/render/detail_warmup.ts (see patches/w28_ku_campus_props_b6_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsB6System } from './system.ts';

export interface KuCampusPropsB6Module extends GameModule {
  readonly system: CampusPropsB6System | null;
  dispose(): void;
}

export function createKuCampusPropsB6(s: Services): KuCampusPropsB6Module {
  let system: CampusPropsB6System | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new CampusPropsB6System(s);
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB6(s);
