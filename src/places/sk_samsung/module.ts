import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { site as samsungCentennial } from './generated/samsung_centennial.ts';
import { site as skFuture } from './generated/sk_future.ts';
import { createLandmark } from './landmark.ts';
import { createMaterials } from './materials.ts';

/** Map ids of both buildings, for PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = [skFuture.building, samsungCentennial.building];

/** SK미래관 and 백주년기념삼성관 with rooms to walk into. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  const mats = createMaterials(s.assets), lamp = new PointLight(0xffe9cf, 0, 14, 1.2);
  let list: ReturnType<typeof createLandmark>[] = [];
  return {
    name: 'sk_samsung',
    async init() {
      list = [skFuture, samsungCentennial].map((site) => createLandmark(s, mats, site));
      for (const l of list) s.places.register(l.place);
      await Promise.all(list.map((l) => l.addCollision()));
      s.scene.add(lamp);
    },
    frame: {
      stream() { for (const l of list) l.update(s.camera.position.x, s.camera.position.z); },
      animate() {
        const me = s.entities.get(s.entities.playerId), p = me?.position, indoors = p !== undefined && list.some((l) => l.inside(p.x, p.y, p.z));
        mats.update(s.environment, indoors ? p : null);
        // The rooms carry their own light. This lamp only reaches people, and is off outside.
        lamp.intensity = indoors ? 7 : 0; if (indoors) lamp.position.set(p.x + 1, p.y + 3.4, p.z + 0.7);
      },
    },
    dispose() { for (const l of list) l.dispose(); s.scene.remove(lamp); lamp.dispose(); mats.dispose(); list = []; },
  };
};
