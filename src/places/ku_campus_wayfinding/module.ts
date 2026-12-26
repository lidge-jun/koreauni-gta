/**
 * GameModule 'ku_campus_wayfinding': twelve fingerposts at the forks of the campus, with arrows that point to the real places and name the distance.
 * They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register right after kuCollegeMonoliths in src/app/modules.ts, see patches/w28_ku_campus_wayfinding_wiring.patch. It has to stand behind 'city',
 * whose sign fonts it borrows.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { loadSignFonts } from '../anam_signage_craft/fonts.ts';
import { MODULE_NAME } from './sites.ts';
import { WayfindingSystem } from './system.ts';
import type { WayfindingServices } from './system.ts';

export interface KuCampusWayfindingModule extends GameModule {
  readonly system: WayfindingSystem | null;
}

export function createKuCampusWayfinding(s: WayfindingServices): KuCampusWayfindingModule {
  let system: WayfindingSystem | null = null;
  let life = 0;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      const mine = life;
      if (system) return;
      await loadSignFonts(s.assets);
      // It may have been shut down, or started a second time, while the fonts were on their way.
      if (mine === life) system ??= new WayfindingSystem(s);
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate() { system?.updateNight(); },
    },
    dispose() {
      life++;
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createKuCampusWayfinding(s);
