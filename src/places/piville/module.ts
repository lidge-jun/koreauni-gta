import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import type { BuildingId } from '../../contracts/world.ts';
import { site } from './generated/piville.ts';
import { createLandmark } from './landmark.ts';
import { createMaterials } from './materials.ts';
import type { Materials } from './materials.ts';
import { createPavement } from './pavement.ts';
import type { Pavement } from './pavement.ts';

/** Map id of the house, for PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = [site.building];
/** Opening in the terrain that ground/world_patch.mjs adds to world.json. */
export const HOLE = 'piville_court';

/** π-Ville 99, the container house beside Jeonggyeong hall, with rooms, decks and flights to walk. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: Materials | null = null, pavement: Pavement | null = null, house: ReturnType<typeof createLandmark> | null = null;
  const lamp = new PointLight(0xffe6c8, 0, 12, 1.2);
  return {
    name: 'piville',
    async init() {
      // Two houses must not stand in one spot.
      if (s.world.building(site.building as BuildingId)?.owner !== 'place') { console.warn('piville is left out: PLACE_BUILDING_IDS lacks ' + site.building); return; }
      const open = s.world.holes.some((h) => h.id === HOLE); if (!open) console.warn('piville: the hill stands in the cafe. Run assets-src/landmarks/piville/ground/world_patch.mjs.');
      mats = createMaterials(s.assets); if (open) pavement = await createPavement(s);
      house = createLandmark(s, mats, site, pavement); s.places.register(house.place); await house.addCollision(); s.scene.add(lamp);
    },
    frame: {
      stream() { house?.update(s.camera.position.x, s.camera.position.z); pavement?.update(s.environment); },
      animate() {
        if (!house || !mats) return;
        const p = s.entities.get(s.entities.playerId)?.position, indoors = p !== undefined && house.inside(p);
        mats.update(s.environment, indoors ? p : null);
        // The rooms carry their own light. This lamp only reaches people, and is off outside.
        lamp.intensity = indoors ? 5 : 0; if (indoors) lamp.position.set(p.x + 0.8, p.y + 2.3, p.z + 0.6);
      },
    },
    dispose() { house?.dispose(); pavement?.dispose(); mats?.dispose(); s.scene.remove(lamp); lamp.dispose(); house = null; pavement = null; mats = null; },
  };
};
