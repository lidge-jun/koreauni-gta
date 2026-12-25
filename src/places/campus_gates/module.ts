import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import type { BuildingId } from '../../contracts/world.ts';
import { createGateMaterials } from './materials.ts';
import type { GateMaterials } from './materials.ts';
import { createPlace } from './place.ts';
import { SITES } from './sites.ts';

/** Map ids for PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = SITES.flatMap((s) => s.buildings);
/** Walls belong to no place that has a name; people are never "at" one. */
const UNNAMED = new Set(['anam_wall']);

/** Back gates, walls and fences of the campus, and the law library. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: GateMaterials | null = null, list: ReturnType<typeof createPlace>[] = []; const lamp = new PointLight(0xffe9cf, 0, 13, 1.2);
  return {
    name: 'campus_gates',
    async init() {
      // The city draws and collides every building that is not listed in PLACE_BUILDING_IDS, and two houses must not stand in one spot.
      const ours = SITES.filter((q) => q.buildings.every((id) => s.world.building(id as BuildingId)?.owner === 'place'));
      for (const q of SITES) if (!ours.includes(q)) console.warn('campus_gates: ' + q.id + ' stays with the generic city because PLACE_BUILDING_IDS lacks ' + q.buildings.join(', '));
      const m = mats = await createGateMaterials(s.assets); list = ours.map((q) => createPlace(s, m, q));
      for (const l of list) if (!UNNAMED.has(l.site.id)) s.places.register(l.place);
      await Promise.all(list.map((l) => l.addCollision())); s.scene.add(lamp);
    },
    frame: {
      stream() {
        const errors: unknown[] = []; for (const l of list) try { l.update(s.camera.position.x, s.camera.position.z); } catch (e) { errors.push(e); }
        // One gate without its model does not hold up the others.
        if (errors.length) throw errors[0];
      },
      animate() {
        const p = s.entities.get(s.entities.playerId)?.position, indoors = p !== undefined && list.some((l) => l.inside(p.x, p.y, p.z)); mats?.update(s.environment, indoors ? p : null);
        // The rooms carry their own light. This lamp only reaches people, and is off outside.
        lamp.intensity = indoors ? 6 : 0; if (indoors) lamp.position.set(p.x + 1, p.y + 2.7, p.z + 0.7);
      },
    },
    dispose() { for (const l of list) l.dispose(); s.scene.remove(lamp); lamp.dispose(); mats?.dispose(); list = []; mats = null; },
  };
};
