/**
 * GameModule anam_subway_craft: line 6 pole signs, paving for blind people and bollards at the exits of 안암역 (1 to 4) and 고려대역 (1 to 6).
 * Registered right behind landmarkCraft by patches/w16_anam_subway_craft_wiring.patch. It is decoration only: it answers no key, shows no prompt and
 * adds nothing to the physics.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './config.ts';
import { loadSubwayFont } from './fonts.ts';
import { SubwayCraftSystem } from './system.ts';

export interface AnamSubwayCraftModule extends GameModule { readonly system: SubwayCraftSystem | null }

export function createAnamSubwayCraft(s: Services): AnamSubwayCraftModule {
  let system: SubwayCraftSystem | null = null, life = 0;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      if (system) return;
      const mine = life;
      await loadSubwayFont(s.assets);
      // It may have been shut down, or started a second time, while the font was on its way.
      if (mine === life) system ??= new SubwayCraftSystem(s);
    },
    frame: { stream() { system?.frame(); } },
    // Everything follows the clock and the camera, so a new game needs nothing else.
    reset() { system?.frame(); },
    dispose() { life++; system?.dispose(); system = null; },
  };
}
export const createModule: ModuleFactory = (s) => createAnamSubwayCraft(s);
