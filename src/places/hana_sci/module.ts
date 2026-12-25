import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import type { BuildingId } from '../../contracts/world.ts';
import { createHanaSciMaterials } from './materials.ts';
import type { HanaSciMaterials } from './materials.ts';
import { createLandmark } from './place.ts';
import { SITES } from './sites.ts';

/** Hana Square and the Science Library. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: HanaSciMaterials | null = null, list: ReturnType<typeof createLandmark>[] = [];
  return {
    name: 'hana_sci',
    async init() {
      // The city draws and collides every building that is not listed in PLACE_BUILDING_IDS, and two houses must not stand in one spot.
      const ours = SITES.filter((q) => q.buildingIds.every((id) => s.world.building(id as BuildingId)?.owner === 'place'));
      for (const q of SITES) if (!ours.includes(q)) console.warn('hana_sci: ' + q.id + ' stays with the generic city because PLACE_BUILDING_IDS lacks ' + q.buildingIds.join(', '));
      if (!ours.length) return;
      const m = mats = await createHanaSciMaterials(s.assets, s.materials);
      list = ours.map((q) => createLandmark(s, m, q));
      for (const l of list) s.places.register(l.place);
      await Promise.all(list.map((l) => l.addCollision()));
    },
    frame: {
      stream() {
        mats?.update(s.environment);
        const errors: unknown[] = [];
        for (const l of list) try { l.update(s.camera.position.x, s.camera.position.z); } catch (e) { errors.push(e); }
        // One building without its model does not hold up the other.
        if (errors.length) throw errors[0];
      },
    },
    dispose() { for (const l of list) l.dispose(); mats?.dispose(); list = []; mats = null; },
  };
};
