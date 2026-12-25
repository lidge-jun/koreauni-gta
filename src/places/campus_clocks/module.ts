/**
 * Independent GameModule 'campus_clocks': four post clocks on the campus that show the time of the game, and their carillon on the hour.
 * Register between weatherLife and beophuDistrict in src/app/modules.ts (see patches/w14_campus_clocks_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { CampusChime } from './chime.ts';
import type { ChimeOptions } from './chime.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusClocksSystem } from './system.ts';

export type CampusClocksOptions = ChimeOptions;

export interface CampusClocksModule extends GameModule {
  readonly system: CampusClocksSystem | null;
  readonly chime: CampusChime | null;
}

export function createCampusClocks(s: Services, options: CampusClocksOptions = {}): CampusClocksModule {
  let system: CampusClocksSystem | null = null;
  let chime: CampusChime | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    get chime() { return chime; },
    async init() {
      system ??= new CampusClocksSystem(s);
      chime ??= new CampusChime(s, options);
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate() {
        system?.updateHands();
        system?.updateNight();
      },
      ui({ frameDt }) { chime?.update(frameDt); },
    },
    reset() {
      system?.reset();
      chime?.reset();
    },
    dispose() {
      chime?.dispose();
      system?.dispose();
      chime = null;
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusClocks(s);
