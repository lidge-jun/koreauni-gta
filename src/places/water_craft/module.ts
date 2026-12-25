/**
 * Independent GameModule 'water_craft': pools, waterfalls and fountains on the water outlines of the campus.
 * Register right after 'humanitiesHall' in src/app/modules.ts (patches/w12_water_craft_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { WaterCraftSystem } from './system.ts';

export interface WaterCraftModule extends GameModule {
  readonly system: WaterCraftSystem | null;
}

export function createWaterCraft(s: Services): WaterCraftModule {
  let system: WaterCraftSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new WaterCraftSystem(s); },
    frame: { animate({ frameDt }) { system?.update(frameDt); } },
    reset() { system?.reset(); },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createWaterCraft(s);
