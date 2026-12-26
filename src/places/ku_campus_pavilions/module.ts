/**
 * GameModule 'ku_campus_pavilions': six open pavilions of granite and timber on the lawns of the campus, each with benches, a table, a name board and
 * warm lines of light below its rafters. They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register between campusTerraces and campusSportsCraft in src/app/modules.ts, see patches/w28_ku_campus_pavilions_wiring.patch.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusPavilionsSystem } from './system.ts';
import type { PavilionServices } from './system.ts';

export interface KuCampusPavilionsModule extends GameModule {
  readonly system: CampusPavilionsSystem | null;
}

export function createKuCampusPavilions(s: PavilionServices): KuCampusPavilionsModule {
  let system: CampusPavilionsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      system ??= new CampusPavilionsSystem(s);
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

export const createModule: ModuleFactory = (s) => createKuCampusPavilions(s);
