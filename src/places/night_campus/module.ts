/**
 * Independent GameModule `night_campus`:
 *   - Chamsari-gil & Kodae-ap overhead catenary fairy string lights (14 spans, 4.8m..5.6m clearance)
 *   - Minju Plaza night busking & cheering practice stage crimson/gold festoon + warm ambient panels
 *   - Campus main pedestrian streetlamp warm glow halos (정문 · 중앙광장 · 본관 · 인촌기념관, 140m culling)
 *
 * Register right after `campusMonuments` in `src/app/modules.ts` via `patches/w7_night_campus_wiring.patch`.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { NightCampusSystem } from './system.ts';
import type { NightCampusOptions } from './system.ts';

export interface NightCampusModule extends GameModule {
  readonly system: NightCampusSystem | null;
}

export function createNightCampus(
  s: Services,
  options: NightCampusOptions = {},
): NightCampusModule {
  let system: NightCampusSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new NightCampusSystem(s, options);
    },
    frame: {
      stream() {
        if (!system || system.isDisposed) return;
        system.update(0);
      },
      animate({ frameDt }) {
        if (!system || system.isDisposed) return;
        system.update(frameDt);
      },
    },
    reset() {
      if (!system || system.isDisposed) return;
      system.reset();
    },
    dispose() {
      if (!system) return;
      system.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createNightCampus(s);
