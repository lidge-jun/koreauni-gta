/** Independent decoration-only GameModule for the eight Anam alley string-light sections. */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { AnamAlleyStringLightsSystem } from './system.ts';

export interface AnamAlleyStringLightsModule extends GameModule {
  readonly system: AnamAlleyStringLightsSystem | null;
}

export function createAnamAlleyStringLights(s: Services): AnamAlleyStringLightsModule {
  let system: AnamAlleyStringLightsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new AnamAlleyStringLightsSystem(s);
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

export const createModule: ModuleFactory = (s) => createAnamAlleyStringLights(s);
