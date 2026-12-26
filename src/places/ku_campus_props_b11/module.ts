/**
 * Independent GameModule 'ku_campus_props_b11': bronze sundials, convex traffic mirrors, capsule toy stands and granite benches on the Korea
 * University campus and in the streets of Anam. Register right behind kuCampusPropsB6 in src/app/modules.ts and in both lists of
 * src/render/detail_warmup.ts (see patches/w30_ku_campus_props_b11_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsB11System } from './system.ts';

export interface KuCampusPropsB11Module extends GameModule {
  readonly system: CampusPropsB11System | null;
  dispose(): void;
}

export function createKuCampusPropsB11(s: Services): KuCampusPropsB11Module {
  let system: CampusPropsB11System | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new CampusPropsB11System(s);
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB11(s);
