/**
 * GameModule 'ku_ceremonial_flags': five rows of three flagpoles with the national flag between two flags of the university.
 * They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register after campusPhotoFrames in src/app/modules.ts, see patches/w26_ku_ceremonial_flags_wiring.patch.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CeremonialFlagsSystem } from './system.ts';
import type { CeremonialFlagServices } from './system.ts';

export interface KuCeremonialFlagsModule extends GameModule {
  readonly system: CeremonialFlagsSystem | null;
}

export function createKuCeremonialFlags(s: CeremonialFlagServices): KuCeremonialFlagsModule {
  let system: CeremonialFlagsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      system ??= new CeremonialFlagsSystem(s);
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate(c) { system?.updateAir(c.frameDt); },
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createKuCeremonialFlags(s);
