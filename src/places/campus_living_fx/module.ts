/**
 * Independent GameModule 'campus_living_fx': steam over stalls and restaurants, leaves that whirl up behind the player, and fountain water.
 * Register right after 'anamAtmosphere' in src/app/modules.ts (patches/w10_campus_living_fx_wiring.patch). It has to stand behind 'campus',
 * which registers the floors of 중앙광장 that the fountain stands on.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusLivingFxSystem } from './system.ts';

export interface CampusLivingFxModule extends GameModule {
  readonly system: CampusLivingFxSystem | null;
}

export function createCampusLivingFx(s: Services): CampusLivingFxModule {
  let system: CampusLivingFxSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new CampusLivingFxSystem(s); },
    frame: { animate({ frameDt }) { system?.update(frameDt); } },
    reset() { system?.reset(); },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusLivingFx(s);
