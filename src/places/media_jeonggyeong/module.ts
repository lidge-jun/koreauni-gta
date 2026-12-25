import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { hall as mediaHall } from './generated/media_hall.ts';
import { hall as jeonggyeong } from './generated/jeonggyeong.ts';
import { createHall } from './landmark.ts';
import type { Hall, HallView } from './landmark.ts';
import { createHallMaterials } from './materials.ts';
import type { HallMaterials } from './materials.ts';

export const HALLS: readonly Hall[] = [mediaHall, jeonggyeong];
/** Outlines of the map that these models replace. PLACE_BUILDING_IDS has to list them; the second one is the surveyed twin of the media hall. */
export const BUILDING_IDS: readonly string[] = HALLS.flatMap((h) => h.buildingIds);

/** Media hall and Jeonggyeong hall of Korea University. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: HallMaterials | null = null, halls: HallView[] = [];
  return {
    name: 'media_jeonggyeong',
    async init() {
      const m = mats = await createHallMaterials(s.assets);
      halls = HALLS.map((h) => createHall(s, m, h));
      for (const h of halls) s.places.register(h.place);
      await Promise.all(halls.map((h) => h.addCollision()));
    },
    frame: {
      stream() { mats?.update(s.environment); for (const h of halls) h.update(s.camera.position.x, s.camera.position.z); },
    },
    dispose() { const m = mats; mats = null; void Promise.all(halls.map((h) => h.dispose())).then(() => m?.dispose()); halls = []; },
  };
};

