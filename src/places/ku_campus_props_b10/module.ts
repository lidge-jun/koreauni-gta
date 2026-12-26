/**
 * Independent GameModule 'ku_campus_props_b10': granite bollards with the tiger crest, mailboxes, newspaper stands and coffee carts on the
 * Korea University campus and in the streets of Anam. Register right behind kuCampusPropsB6 in src/app/modules.ts and in both lists of
 * src/render/detail_warmup.ts (see patches/w30_ku_campus_props_b10_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPropsB10System } from './system.ts';

export interface KuCampusPropsB10Module extends GameModule {
  readonly system: CampusPropsB10System | null;
  dispose(): void;
}

export function createKuCampusPropsB10(s: Services): KuCampusPropsB10Module {
  let system: CampusPropsB10System | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new CampusPropsB10System(s);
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

export const createModule: ModuleFactory = (s) => createKuCampusPropsB10(s);
