/**
 * GameModule skyline_craft: stair houses, air handling units, cooling towers, steel tanks, roof edges and obstacle lights on
 * the flat roofs of 안암 and the hospital quarter. Decoration only, all of it on or above the roof slabs.
 */
import type { GameModule, Services } from '../../contracts/loop.ts';
import type { SkylineLayout } from './layout.ts';
import { MODULE_NAME, SkylineSystem } from './system.ts';

export { campusKeepOut } from './keepout.ts';
export type { KeepOut } from './keepout.ts';
export { BEACON_HEIGHT, EDGE_CLEARANCE, EDGE_IN, EDGE_OUT, ITEM_GAP, MIN_AREA, MIN_HEIGHT, MIN_RISE, planSkyline, SIZES } from './layout.ts';
export type { RoofInfo, RoofItem, RoofKind, SkylineLayout } from './layout.ts';
export { SHAPES } from './geometry.ts';
export { BEACON_GLOW, BEACON_PERIOD, CULL_DISTANCE, CULL_STEP, KINDS, MAX_DRAW_CALLS, MODULE_NAME, SkylineSystem } from './system.ts';

export interface SkylineModule extends GameModule { readonly system: SkylineSystem | null }

/** plan works out the layout. The game does that in a worker, tests do it in place. */
export function createSkylineCraft(s: Services, plan: () => Promise<SkylineLayout>): SkylineModule {
  let system: SkylineSystem | null = null, starting: Promise<void> | null = null, run = 0;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    init() {
      const mine = run;
      return (starting ??= plan().then((layout) => { if (mine === run) system = new SkylineSystem(s, layout); }));
    },
    frame: { stream() { system?.cull(); }, animate({ frameDt }) { system?.animate(frameDt); } },
    dispose() { run++; starting = null; system?.dispose(); system = null; },
  };
}
