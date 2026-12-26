/**
 * Independent GameModule 'ku_night_facade_uplights': warm uplights at the foot of ten halls of Korea University.
 * They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register right behind nightCampus in src/app/modules.ts, see patches/w28_ku_night_facade_uplights_wiring.patch.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { FacadeUplightsSystem } from './craft.ts';
import type { UplightServices } from './craft.ts';
import { MODULE_NAME } from './sites.ts';

export interface KuNightFacadeUplightsModule extends GameModule {
  readonly system: FacadeUplightsSystem | null;
}

export function createKuNightFacadeUplights(s: UplightServices): KuNightFacadeUplightsModule {
  let system: FacadeUplightsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      system ??= new FacadeUplightsSystem(s);
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate() { system?.updateLight(); },
    },
    reset() { system?.reset(); },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createKuNightFacadeUplights(s);
