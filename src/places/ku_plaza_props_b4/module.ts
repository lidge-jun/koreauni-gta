/**
 * Independent GameModule 'ku_plaza_props_b4': tiger bollards, umbrella stands, picnic tables and scooter racks around the Anam campus.
 * Register right behind anamV4PropsB2 in src/app/modules.ts (see patches/w26_ku_plaza_props_b4_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { PlazaPropsSystem } from './system.ts';

export interface KuPlazaPropsB4Module extends GameModule {
  readonly system: PlazaPropsSystem | null;
}

export function createKuPlazaPropsB4(s: Services): KuPlazaPropsB4Module {
  let system: PlazaPropsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new PlazaPropsSystem(s);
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

export const createModule: ModuleFactory = (s) => createKuPlazaPropsB4(s);
