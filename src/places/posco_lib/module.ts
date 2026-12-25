import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { createSurroundings } from './environment.ts';
import { site as library } from './generated/central_library.ts';
import { site as posco } from './generated/lg_posco.ts';
import { createLandmark, insideRooms } from './landmark.ts';
import type { Landmark } from './landmark.ts';
import { createLibrary } from './materials.ts';
import type { Library } from './materials.ts';

/** World ids of the buildings this module draws and collides. They belong in PLACE_BUILDING_IDS. */
export const BUILDING_IDS: readonly string[] = [...posco.buildingIds, ...library.buildingIds];

/** LG-POSCO hall and central library with their rooms. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  const around = createSurroundings(), lamp = new PointLight(0xfff0dc, 0, 16, 1);
  let lib: Library | null = null, list: Landmark[] = [];
  return {
    name: 'posco_lib',
    async init() {
      const l = lib = await createLibrary(s.assets, around);
      list = [posco, library].map((site) => createLandmark(s, l, site));
      for (const q of list) s.places.register(q.place);
      await Promise.all(list.map((q) => q.addCollision()));
      s.scene.add(lamp);
    },
    frame: {
      stream({ frameDt }) {
        around.update(s.environment, frameDt);
        // A file missing in one building must not stop the other.
        const failed: unknown[] = [];
        for (const q of list) try { q.update(s.camera.position.x, s.camera.position.z, frameDt); } catch (e) { failed.push(e); }
        if (failed.length) throw failed.length > 1 ? new AggregateError(failed, 'posco_lib: files of both buildings did not load') : failed[0];
      },
      animate({ frameDt }) {
        for (const q of list) q.animate(frameDt);
        // Rooms carry their own light. This lamp only reaches people and vehicles in them.
        const me = s.entities.get(s.entities.playerId), indoors = me !== null && list.some((q) => insideRooms(q.site, me.position));
        lamp.intensity = indoors ? 9 / (1 + 1.4 * s.environment.night) : 0;
        if (indoors) lamp.position.set(me.position.x + 1.1, me.position.y + 3.0, me.position.z + 0.8);
      },
    },
    dispose() { for (const q of list) q.dispose(); lib?.dispose(); s.scene.remove(lamp); list = []; },
  };
};
