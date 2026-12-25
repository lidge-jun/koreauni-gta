/**
 * Independent GameModule 'anam_v4_props_b2': coffee kiosks, recycling stations, stone lanterns and payphone booths around the Anam campus.
 * Register between kuSignatureProps and ui in src/app/modules.ts (see patches/w20_anam_v4_props_b2_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { V4PropsSystem } from './system.ts';

export interface AnamV4PropsB2Module extends GameModule {
  readonly system: V4PropsSystem | null;
}

export function createAnamV4PropsB2(s: Services): AnamV4PropsB2Module {
  let system: V4PropsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new V4PropsSystem(s);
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

export const createModule: ModuleFactory = (s) => createAnamV4PropsB2(s);
