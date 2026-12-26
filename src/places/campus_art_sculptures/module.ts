/**
 * GameModule 'campus_art_sculptures': six modern sculptures on the campus, each on a granite base with a bronze plaque and uplights.
 * They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register after campusMonuments in src/app/modules.ts, see patches/w27_campus_art_sculptures_wiring.patch.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { ArtSculpturesSystem } from './system.ts';
import type { ArtSculptureServices } from './system.ts';

export interface CampusArtSculpturesModule extends GameModule {
  readonly system: ArtSculpturesSystem | null;
}

export function createCampusArtSculptures(s: ArtSculptureServices): CampusArtSculpturesModule {
  let system: ArtSculpturesSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      system ??= new ArtSculpturesSystem(s);
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate() {
        system?.updateNight();
        system?.updateFonts();
      },
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusArtSculptures(s);
