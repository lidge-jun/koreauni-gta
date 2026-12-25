/**
 * GameModule campus_transit: the Korea University loop shuttle and the Seoul buses 273 and 144 on their real streets.
 * Registered behind beophuDistrict by patches/w8_campus_transit_wiring.patch.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { CampusTransitSystem, MODULE_NAME } from './system.ts';

export interface CampusTransitModule extends GameModule { readonly system: CampusTransitSystem | null }

export function createCampusTransit(s: Services): CampusTransitModule {
  let system: CampusTransitSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new CampusTransitSystem(s); },
    // After 'physics', so the buses react to where everybody is now.
    tick: { resolve({ dt }) { system?.tick(dt); } },
    frame: { animate({ alpha }) { system?.frame(alpha); } },
    reset() { system?.reset(); },
    dispose() { system?.dispose(); system = null; },
  };
}
export const createModule: ModuleFactory = (s) => createCampusTransit(s);
