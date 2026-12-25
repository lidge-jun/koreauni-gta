/**
 * Independent GameModule 'anam_street_banners': university banners on the lamp posts of 고려대로, 안암로, 정문 and 중앙광장.
 * Register between campusSportsCraft and interiorLife in src/app/modules.ts (see patches/w25_anam_street_banners_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { StreetBannersSystem } from './system.ts';

export interface AnamStreetBannersModule extends GameModule {
  readonly system: StreetBannersSystem | null;
}

export function createAnamStreetBanners(s: Services): AnamStreetBannersModule {
  let system: StreetBannersSystem | null = null;
  let off: (() => void) | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new StreetBannersSystem(s);
      off = s.events.on('vehicle.collided', (e) => {
        if (e.other === null) system?.collided(e.at, e.impulse);
      });
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
      animate({ frameDt }) {
        system?.updateEnvironment(frameDt);
      },
    },
    reset() {
      system?.reset();
    },
    dispose() {
      off?.();
      off = null;
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamStreetBanners(s);
