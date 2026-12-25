/**
 * Independent GameModule 'anam_cafe_patios': ten small café terraces before the shops of 참살이길, 고대앞, 법후 and 안암오거리.
 * Register between beophuDistrict and skylineCraft in src/app/modules.ts (see patches/w16_anam_cafe_patios_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { AnamCafePatiosSystem } from './system.ts';

export interface AnamCafePatiosModule extends GameModule {
  readonly system: AnamCafePatiosSystem | null;
}

export function createAnamCafePatios(s: Services): AnamCafePatiosModule {
  let system: AnamCafePatiosSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      system ??= new AnamCafePatiosSystem(s);
    },
    frame: {
      stream() {
        system?.update();
      },
    },
    reset() {
      system?.reset();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamCafePatios(s);
