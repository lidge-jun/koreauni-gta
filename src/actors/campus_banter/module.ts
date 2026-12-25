import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { BanterSystem } from './system.ts';
import type { CampusBanterOptions } from './types.ts';

export const MODULE_NAME = 'campus_banter';

const systems = new WeakMap<Services, BanterSystem>();
/** The running system, for tests and tools. */
export const campusBanterOf = (s: Services): BanterSystem | null => systems.get(s) ?? null;

/**
 * GameModule 'campus_banter': now and then somebody nearby says a short line that fits the place, the hour and the weather. The bubbles are
 * part of the page only. Register the module after 'street_life' and 'campus_animals', whose bubbles go first.
 */
export function createCampusBanter(s: Services, options: CampusBanterOptions = {}): GameModule {
  let system: BanterSystem | null = null;
  const dispose = (): void => {
    system?.dispose();
    if (system && systems.get(s) === system) systems.delete(s);
    system = null;
  };
  return {
    name: MODULE_NAME,
    async init() {
      dispose();
      system = new BanterSystem(s, options);
      systems.set(s, system);
    },
    frame: { ui(c) { system?.frame(c); } },
    reset(seed) { system?.reset(seed); },
    dispose,
  };
}

/** The game itself: all three sets of lines. */
export const createModule: ModuleFactory = (s) => createCampusBanter(s, { edition: 3 });
