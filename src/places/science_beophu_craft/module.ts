/**
 * Independent GameModule `science_beophu_craft`: building details of the science campus and of the lanes behind the law school.
 * Register right after `campusFlora` in src/app/modules.ts (see patches/w9_science_beophu_craft_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { ScienceBeophuCraftSystem } from './system.ts';

export interface ScienceBeophuCraftModule extends GameModule {
  readonly system: ScienceBeophuCraftSystem | null;
}

export function createScienceBeophuCraft(s: Services): ScienceBeophuCraftModule {
  let system: ScienceBeophuCraftSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new ScienceBeophuCraftSystem(s);
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
      animate() {
        system?.updateEnvironment();
      },
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createScienceBeophuCraft(s);
