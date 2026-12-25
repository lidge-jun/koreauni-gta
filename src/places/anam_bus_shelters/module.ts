/**
 * Independent GameModule 'anam_bus_shelters': six smart bus shelters beside the stops of campus_transit. Decoration only: no key, no prompt.
 * Register between skylineCraft and campusTransit in src/app/modules.ts (see patches/w16_anam_bus_shelters_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { BusShelterSystem } from './system.ts';

export interface AnamBusSheltersModule extends GameModule {
  readonly system: BusShelterSystem | null;
}

export function createAnamBusShelters(s: Services): AnamBusSheltersModule {
  let system: BusShelterSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new BusShelterSystem(s); },
    frame: {
      stream() { system?.updateCulling(); },
      animate() {
        system?.updateNight();
        system?.updateFonts();
      },
    },
    reset() {
      system?.updateCulling();
      system?.updateNight();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamBusShelters(s);
