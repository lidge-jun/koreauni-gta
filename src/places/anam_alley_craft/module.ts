/**
 * Independent GameModule 'anam_alley_craft': A-frame shop boards, bollards, hydrants and power cabinets in 참살이길, 고대앞, 법후 and around 안암오거리.
 * Register between skylineCraft and campusTransit in src/app/modules.ts (see patches/w15_anam_alley_craft_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { AnamAlleySystem } from './system.ts';

export interface AnamAlleyModule extends GameModule {
  readonly system: AnamAlleySystem | null;
}

export function createAnamAlleyCraft(s: Services): AnamAlleyModule {
  let system: AnamAlleySystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new AnamAlleySystem(s);
    },
    frame: {
      stream() {
        system?.update();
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

export const createModule: ModuleFactory = (s) => createAnamAlleyCraft(s);
