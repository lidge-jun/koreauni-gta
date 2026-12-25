/**
 * Independent GameModule `campus_flora`: formal granite planters around 중앙광장, 본관 and 인촌기념관, the mossy
 * boulders and undergrowth of 다람쥐길, and stone pots with ivy trellises at the doors of the stone buildings.
 *
 * Register right after `campusArchDetail` in src/app/modules.ts (see patches/w8_campus_flora_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusFloraSystem } from './system.ts';

export interface CampusFloraModule extends GameModule {
  readonly system: CampusFloraSystem | null;
}

export function createCampusFlora(s: Services): CampusFloraModule {
  let system: CampusFloraSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new CampusFloraSystem(s);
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

export const createModule: ModuleFactory = (s) => createCampusFlora(s);
