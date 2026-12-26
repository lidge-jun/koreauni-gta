import { Vector3 } from 'three/webgpu';
import { EntityKind } from '../../contracts/entity.ts';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import type { BuildingId } from '../../contracts/world.ts';
import { settle, solidOf } from './ground.ts';
import type { Placed } from './ground.ts';
import { createHouse, distanceTo, HOUSES } from './houses.ts';
import type { LiveHouse } from './houses.ts';
import { createLamps } from './lamps.ts';
import type { Spot } from './lamps.ts';
import { createMaterials } from './materials.ts';
import type { Materials } from './materials.ts';
import { modelOf, STANDS } from './sites.ts';
import { createStreet } from './street.ts';
import type { Street } from './street.ts';

const OWNER = 'beophu_district';
export const DOOR_WALKER_KINDS = [EntityKind.Player, EntityKind.Ped, EntityKind.Pursuer, EntityKind.Animal] as const;
/** For PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = HOUSES.map((h) => h.building);
/** Lanes behind the law school gate, 개운사길 and 안암로9가길: shop fronts, signs, terraces and everything that stands before the houses, a cafe and a diner to walk into. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: Materials | null = null, street: Street | null = null, lamps: ReturnType<typeof createLamps> | null = null, houses: LiveHouse[] = [];
  return {
    name: OWNER,
    async init() {
      const m = mats = await createMaterials(s), height = (x: number, z: number): number => s.world.terrainHeight(x, z), at = new Vector3();
      // The city draws and collides every building that is not listed in PLACE_BUILDING_IDS, and two houses must not stand in one spot.
      const ours = HOUSES.filter((h) => s.world.building(h.building as BuildingId)?.owner === 'place'); for (const h of HOUSES) if (!ours.includes(h)) console.warn('beophu_district: ' + h.id + ' stays with the generic city because PLACE_BUILDING_IDS lacks ' + h.building);
      const placed: Placed[] = STANDS.map((q) => settle((x, z) => s.world.ground(x, z)?.y ?? height(x, z), q)); street = createStreet(s, m, placed); houses = ours.map((h) => createHouse(s, m, h));
      const spots: Spot[] = placed.flatMap(({ q, matrix }) => { const l = modelOf(q).lamp; if (!l) return []; at.set(l[3], l[4], l[5]).applyMatrix4(matrix); return [{ x: at.x, y: at.y, z: at.z, colour: l[0], power: l[1], reach: l[2] }]; });
      lamps = createLamps(s, [...spots, ...houses.flatMap((h) => h.spots)]);
      // Solid from the start, so that nobody walks through a table that is still on its way.
      for (const p of placed) { const b = solidOf(p); if (b) s.physics.addStatic(OWNER, { shape: 'box', half: b.half }, b.at, p.q.turn, 'stone'); }
      for (const h of houses) s.places.register(h.place); await Promise.all(houses.map((h) => h.addCollision()));
    },
    frame: {
      stream() {
        const { x, z } = s.camera.position; mats?.update(); const errors: unknown[] = []; for (const f of [street, ...houses]) try { f?.update(x, z); } catch (e) { errors.push(e); }
        // One file that does not arrive does not hold up the others.
        if (errors.length) throw errors[0];
      },
      animate({ frameDt }) {
        const { x, z } = s.camera.position; lamps?.update(x, z, s.environment.night, frameDt);
        for (const h of houses) { if (!h.house.door || distanceTo(h.house, x, z) > 40) continue; const people: { x: number; z: number }[] = []; for (const k of DOOR_WALKER_KINDS) for (const e of s.entities.all(k)) if (Math.abs(e.position.x - h.house.door.at[0]!) < 4 && Math.abs(e.position.z - h.house.door.at[1]!) < 4) people.push(e.position); h.animate(people, frameDt); }
      },
    },
    dispose() { street?.dispose(); for (const h of houses) h.dispose(); lamps?.dispose(); s.physics.removeOwner(OWNER); mats?.dispose(); street = null; houses = []; lamps = null; mats = null; },
  };
};
