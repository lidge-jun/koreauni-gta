/**
 * Independent GameModule 'anam_rooftop_signs': lit signs on the roof edges of 안암로, 고려대로, 참살이길 and 안암오거리.
 * Register right behind skylineCraft in src/app/modules.ts (see patches/w26_anam_rooftop_signs_wiring.patch). It has to stand behind 'city',
 * whose sign fonts it borrows.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { loadSignFonts } from '../anam_signage_craft/fonts.ts';
import { MODULE_NAME } from './sites.ts';
import { RooftopSignsSystem } from './system.ts';

export interface AnamRooftopSignsModule extends GameModule {
  readonly system: RooftopSignsSystem | null;
}

export function createAnamRooftopSigns(s: Services): AnamRooftopSignsModule {
  let system: RooftopSignsSystem | null = null;
  let life = 0;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      const mine = life;
      if (system) return;
      await loadSignFonts(s.assets);
      // It may have been shut down, or started a second time, while the fonts were on their way.
      if (mine === life) system ??= new RooftopSignsSystem(s);
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
      animate() {
        system?.updateGlow();
      },
    },
    reset() {
      system?.reset();
    },
    dispose() {
      life++;
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamRooftopSigns(s);
