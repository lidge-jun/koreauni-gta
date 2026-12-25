import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { site } from './generated/humanities_hall.ts';
import { createLandmark } from './landmark.ts';
import type { Landmark } from './landmark.ts';
import { createMaterials } from './materials.ts';

/** Map id of 인문사회관, for PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = [site.building];

/** 인문사회관 with its rooms. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  const mats = createMaterials(s.assets), lamp = new PointLight(0xffe9cf, 0, 14, 1.2); let hall: Landmark | null = null;
  return {
    name: 'humanities_hall',
    async init() {
      // The city draws and collides every building that is not listed in PLACE_BUILDING_IDS, and two houses must not stand in one spot.
      if (s.world.building(site.building as Parameters<typeof s.world.building>[0])?.owner !== 'place') { console.warn('humanities_hall is left out: PLACE_BUILDING_IDS lacks ' + site.building); return; }
      hall = createLandmark(s, mats, site); s.places.register(hall.place); await hall.addCollision(); s.scene.add(lamp);
    },
    frame: {
      stream() { hall?.update(s.camera.position.x, s.camera.position.z); },
      animate() {
        const p = s.entities.get(s.entities.playerId)?.position, indoors = p !== undefined && hall !== null && hall.inside(p.x, p.y, p.z);
        mats.update(s.environment, indoors ? p : null);
        // The rooms carry their own light. This lamp only reaches people, and is off outside.
        lamp.intensity = indoors ? 7 : 0; if (indoors) lamp.position.set(p.x + 1, p.y + 3, p.z + 0.7);
      },
    },
    dispose() { hall?.dispose(); hall = null; s.scene.remove(lamp); lamp.dispose(); mats.dispose(); },
  };
};
