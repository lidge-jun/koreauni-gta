import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import type { BuildingId } from '../../contracts/world.ts';
import { createAnamMaterials } from './materials.ts';
import type { AnamMaterials } from './materials.ts';
import { createPavement } from './pavement.ts';
import type { Pavement } from './pavement.ts';
import { createLandmark } from './place.ts';
import { BUILDING_IDS, OPENINGS, SITES } from './sites.ts';

export { BUILDING_IDS };

/** Student union, 4.18 memorial hall, Anam station and three shops of Chamsari-gil. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: AnamMaterials | null = null, pavement: Pavement | null = null, list: ReturnType<typeof createLandmark>[] = [];
  return {
    name: 'anam_interiors',
    async init() {
      // Two houses must not stand in one spot, and stairs must not lead into closed ground: what the map does not make room for stays away.
      const room = (q: (typeof SITES)[number]): boolean => (q.id === OPENINGS.site ? OPENINGS.holes.every((id) => s.world.holes.some((h) => h.id === id)) : q.buildingIds.every((id) => s.world.building(id as BuildingId)?.owner === 'place'));
      const ours = SITES.filter(room);
      for (const q of SITES) if (!ours.includes(q)) console.warn('anam_interiors: ' + q.id + ' is left out. ' + (q.id === OPENINGS.site ? 'Run ground/world_patch.py for its openings.' : 'PLACE_BUILDING_IDS lacks ' + q.buildingIds.join(', ')));
      if (!ours.length) return;
      const m = mats = await createAnamMaterials(s.assets);
      if (ours.some((q) => q.id === OPENINGS.site)) pavement = await createPavement(s);
      list = ours.map((q) => createLandmark(s, m, q, q.id === OPENINGS.site ? pavement : null));
      for (const l of list) s.places.register(l.place);
      await Promise.all(list.map((l) => l.addCollision()));
    },
    frame: {
      stream() {
        mats?.update(s.environment); pavement?.update(s.environment);
        let first: unknown = null;
        // One building without its model does not hold up the others.
        for (const l of list) try { l.update(s.camera.position.x, s.camera.position.z); } catch (e) { first ??= e; }
        if (first !== null) throw first;
      },
      animate({ frameDt }) { for (const l of list) l.animate(frameDt); },
    },
    dispose() { for (const l of list) l.dispose(); pavement?.dispose(); mats?.dispose(); list = []; mats = pavement = null; },
  };
};
