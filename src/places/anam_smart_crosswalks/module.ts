/**
 * Independent GameModule 'anam_smart_crosswalks': LED strips in the pavement before the crossings around the campus, as in Seoul.
 * Register right after roadCraft in src/app/modules.ts (see patches/w25_anam_smart_crosswalks_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { SmartCrosswalkSystem } from './system.ts';

export interface AnamSmartCrosswalksModule extends GameModule {
  readonly system: SmartCrosswalkSystem | null;
}

export function createAnamSmartCrosswalks(s: Services): AnamSmartCrosswalksModule {
  let system: SmartCrosswalkSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new SmartCrosswalkSystem(s);
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
      animate({ tick }) {
        system?.updateLights(tick);
      },
    },
    // Everything follows the tick and the camera.
    reset() {
      system?.updateCulling();
      system?.updateLights(0);
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamSmartCrosswalks(s);
