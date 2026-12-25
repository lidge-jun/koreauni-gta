/**
 * GameModule road_craft: crossings, stop lines and words on the road, lights for people and blue street signs around the campus.
 * Registered behind campusTransit by patches/w9_road_craft_wiring.patch.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './config.ts';
import { RoadCraftSystem } from './system.ts';

export interface RoadCraftModule extends GameModule { readonly system: RoadCraftSystem | null }

export function createRoadCraft(s: Services): RoadCraftModule {
  let system: RoadCraftSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new RoadCraftSystem(s); },
    frame: { animate() { system?.frame(); } },
    // Everything follows the clock and the camera, so a new game needs nothing.
    reset() { system?.frame(); },
    dispose() { system?.dispose(); system = null; },
  };
}
export const createModule: ModuleFactory = (s) => createRoadCraft(s);
