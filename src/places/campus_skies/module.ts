/**
 * Independent GameModule 'campus_skies': flocks of magpies and pigeons, fireflies and moths at night, and leaves high over the squares.
 * Register between 'worldImpacts' and 'anamAtmosphere' in src/app/modules.ts (patches/w12_campus_skies_wiring.patch). It has to stand
 * behind 'campus', which registers the floors of 중앙광장.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusSkiesSystem } from './system.ts';

export interface CampusSkiesModule extends GameModule {
  readonly system: CampusSkiesSystem | null;
}

export function createCampusSkies(s: Services): CampusSkiesModule {
  let system: CampusSkiesSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new CampusSkiesSystem(s); },
    frame: { animate({ frameDt }) { system?.update(frameDt); } },
    reset() { system?.reset(); },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusSkies(s);
