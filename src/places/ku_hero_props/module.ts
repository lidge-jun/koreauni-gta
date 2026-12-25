/**
 * Independent GameModule 'ku_hero_props': crimson shuttle buses, newspaper stands, granite drinking fountains and crimson benches on the Korea
 * University campus. Register right behind anamV4PropsB2 in src/app/modules.ts (see patches/w23_ku_hero_props_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { HeroPropsSystem } from './system.ts';

export interface KuHeroPropsModule extends GameModule {
  readonly system: HeroPropsSystem | null;
  dispose(): void;
}

export function createKuHeroProps(s: Services): KuHeroPropsModule {
  let system: HeroPropsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new HeroPropsSystem(s);
      // The start of the game does not wait for street decoration.
      void system.load();
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
    },
    reset() {
      system?.updateCulling();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createKuHeroProps(s);
