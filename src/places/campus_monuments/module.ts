/**
 * Independent GameModule `campus_monuments`:
 *   - 4.18 기념탑 (6.8m granite & bronze monument, async V3 GLB upgrade, Rapier static collider, night uplight glow)
 *   - 16 Korea University traditional granite stone lanterns (flanking main campus pedestrian axes, async GLB + 110m culling, warm night window glow)
 *   - 6 carved granite Korean directional wayfinding steles at major campus plaza intersections
 *
 * Register right after `landmarkCraft` in `src/app/modules.ts` via `patches/w6_monuments_wiring.patch`.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { CampusMonumentsSystem } from './system.ts';
import type { CampusMonumentsOptions } from './system.ts';

export interface CampusMonumentsModule extends GameModule {
  readonly system: CampusMonumentsSystem | null;
}

export function createCampusMonuments(
  s: Services,
  options: CampusMonumentsOptions = {},
): CampusMonumentsModule {
  let system: CampusMonumentsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new CampusMonumentsSystem(s, options);
    },
    frame: {
      stream() {
        if (!system || system.isDisposed) return;
        system.updateCulling();
      },
      animate() {
        if (!system || system.isDisposed) return;
        system.updateEnvironment();
      },
    },
    dispose() {
      if (!system) return;
      system.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusMonuments(s);
