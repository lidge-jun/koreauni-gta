/**
 * GameModule 'campus_poster_pillars': eight round pillars with posters for plays, concerts, films and festivals on the squares of the campus.
 * They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register right after campusBoards in src/app/modules.ts, see patches/w26_campus_poster_pillars_wiring.patch. It has to stand behind 'city',
 * whose sign fonts it borrows.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { loadSignFonts } from '../anam_signage_craft/fonts.ts';
import { MODULE_NAME } from './sites.ts';
import { PosterPillarsSystem } from './system.ts';
import type { PosterPillarServices } from './system.ts';

export interface CampusPosterPillarsModule extends GameModule {
  readonly system: PosterPillarsSystem | null;
}

export function createCampusPosterPillars(s: PosterPillarServices): CampusPosterPillarsModule {
  let system: PosterPillarsSystem | null = null;
  let life = 0;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      const mine = life;
      if (system) return;
      await loadSignFonts(s.assets);
      // It may have been shut down, or started a second time, while the fonts were on their way.
      if (mine === life) system ??= new PosterPillarsSystem(s);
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

export const createModule: ModuleFactory = (s) => createCampusPosterPillars(s);
