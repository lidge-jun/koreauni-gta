import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { site } from './generated/site.ts';
import { createPlazaMaterials } from './materials.ts';
import type { PlazaMaterials } from './materials.ts';
import { createPlaza } from './place.ts';
import type { Plaza } from './place.ts';

/**
 * The finished central plaza of the science campus: deck, valley, green roof and the rooms below ground.
 * Register this module after 'hana_sci' in src/app/modules.ts. The map has to carry the openings of
 * assets-src/landmarks/science_plaza/ground/world_patch.py; without them the building site stays as it is.
 */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: PlazaMaterials | null = null, plaza: Plaza | null = null;
  return {
    name: site.id,
    async init() {
      if (!s.world.holes.some((h) => h.id === 'science_valley')) { console.warn('science_plaza: the map has no openings for the plaza, so the building site stays'); return; }
      mats = await createPlazaMaterials(s.assets, s.materials);
      plaza = createPlaza(s, mats);
      s.places.register(plaza.place);
      await plaza.addCollision();
    },
    frame: { stream() { mats?.update(s.environment); plaza?.update(s.camera.position.x, s.camera.position.z); } },
    dispose() { plaza?.dispose(); mats?.dispose(); plaza = null; mats = null; },
  };
};
