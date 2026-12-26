/**
 * GameModule 'ku_college_monoliths': granite name stones before twelve colleges and halls of Korea University.
 * They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register after campusPhotoFrames in src/app/modules.ts, see patches/w26_ku_college_monoliths_wiring.patch.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CollegeMonolithsSystem } from './system.ts';
import type { MonolithServices } from './system.ts';

export interface KuCollegeMonolithsModule extends GameModule {
  readonly system: CollegeMonolithsSystem | null;
}

export function createKuCollegeMonoliths(s: MonolithServices): KuCollegeMonolithsModule {
  let system: CollegeMonolithsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      system ??= new CollegeMonolithsSystem(s);
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate() { system?.updateNight(); },
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createKuCollegeMonoliths(s);
