/**
 * GameModule anam_signage_craft: hanging signs on real shop walls and folding menu boards on the pavement in 참살이길, 안암오거리, 고대앞 and 법후.
 * Registered right behind roadCraft by patches/w11_anam_signage_wiring.patch. It has to stand behind 'city', whose sign fonts it borrows.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './config.ts';
import { loadSignFonts } from './fonts.ts';
import { AnamSignageSystem } from './system.ts';

export interface AnamSignageModule extends GameModule { readonly system: AnamSignageSystem | null }

export function createAnamSignageCraft(s: Services): AnamSignageModule {
  let system: AnamSignageSystem | null = null, life = 0;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      const mine = life;
      if (system) return;
      await loadSignFonts(s.assets);
      // It may have been shut down, or started a second time, while the fonts were on their way.
      if (mine === life) system ??= new AnamSignageSystem(s);
    },
    frame: { animate() { system?.frame(); } },
    // Everything follows the clock and the camera, so a new game needs nothing.
    reset() { system?.frame(); },
    dispose() { life++; system?.dispose(); system = null; },
  };
}
export const createModule: ModuleFactory = (s) => createAnamSignageCraft(s);
