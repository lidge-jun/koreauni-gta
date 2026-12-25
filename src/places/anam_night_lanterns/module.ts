/**
 * Independent GameModule 'anam_night_lanterns': strings of bulbs and paper lanterns across 참살이길, the lanes behind the law school and 고대앞.
 * Register between anamAlleyCraft and anamBusShelters in src/app/modules.ts (see patches/w22_anam_night_lanterns_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { AnamNightLanternSystem } from './system.ts';

export interface AnamNightLanternsModule extends GameModule {
  readonly system: AnamNightLanternSystem | null;
}

export function createAnamNightLanterns(s: Services): AnamNightLanternsModule {
  let system: AnamNightLanternSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new AnamNightLanternSystem(s);
    },
    frame: {
      stream(c) {
        system?.update(c.frameDt);
      },
    },
    reset() {
      system?.reset();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamNightLanterns(s);
