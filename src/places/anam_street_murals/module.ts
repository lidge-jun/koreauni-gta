/**
 * Independent GameModule 'anam_street_murals': painted walls in 참살이길, 법후, 고대앞 and at the edges of the campus.
 * Register right after anamStreetBanners in src/app/modules.ts (see patches/w26_anam_street_murals_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { StreetMuralsSystem } from './system.ts';

export interface AnamStreetMuralsModule extends GameModule {
  readonly system: StreetMuralsSystem | null;
}

export function createAnamStreetMurals(s: Services): AnamStreetMuralsModule {
  let system: StreetMuralsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new StreetMuralsSystem(s);
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
      animate() {
        system?.updateEnvironment();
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

export const createModule: ModuleFactory = (s) => createAnamStreetMurals(s);
