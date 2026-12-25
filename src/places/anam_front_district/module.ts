import { BoxGeometry, Color, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CityMaterials } from '../../city/materials.ts';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import type { BuildingId } from '../../contracts/world.ts';
import { createCrowd } from './crowd.ts';
import type { Crowd, Placed } from './crowd.ts';
import { BASE, frameOf, seat } from './ground.ts';
import { createHouse } from './house.ts';
import type { House } from './house.ts';
import { createLamps } from './lamps.ts';
import type { Spot } from './lamps.ts';
import { createMaterials } from './materials.ts';
import type { DistrictMaterials } from './materials.ts';
import { BUILDING_IDS, ROOMS } from './rooms.ts';
import { KINDS, STANDS } from './sites.ts';
import type { ThingName } from './sites.ts';

export { BUILDING_IDS };
const OWNER = 'anam_front_district';
/**
 * 참살이길, 고대앞, 안암오거리 and the exits of 안암역 and 고려대역 in full: street furniture, signs, awnings and stalls, and two houses to walk into.
 * Register this module after 'physics' and 'city' in src/app/modules.ts, and list BUILDING_IDS in PLACE_BUILDING_IDS in src/contracts/place.ts.
 */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: DistrictMaterials | null = null, city: CityMaterials | null = null, crowds: Crowd[] = [], houses: House[] = [], lamps: ReturnType<typeof createLamps> | null = null, bases: Mesh | null = null;
  return {
    name: OWNER,
    async init() {
      const m = mats = createMaterials(s.assets); await m.load(); const street = m.street(), pane = m.pane(), height = (x: number, z: number): number => s.world.ground(x, z)?.y ?? s.world.terrainHeight(x, z);
      // Legacy scanned exit_sign GLB bakes '6 안암역 (Anam)' into its texture; anam_subway_craft provides accurate Line 6 pole signs for 고려대역 1~6.
      const activeStands = STANDS.filter((q) => !(q.model === 'exit_sign' && q.id.startsWith('exit_sign_korea_stn_')));
      const placed: Placed[] = activeStands.map((q) => { const g = seat(height, q); return { q, seat: g, matrix: frameOf(q, g) }; }), at = new Vector3(), turned = new Matrix4(); crowds = (Object.keys(KINDS) as ThingName[]).map((k) => createCrowd(s, m, { street, pane }, k, placed.filter((p) => p.q.model === k))).filter((c) => c.list.length);
      // Two houses must not stand in one spot: a house that the city still draws keeps its closed front.
      const ours = ROOMS.filter((r) => s.world.building(r.buildingId as BuildingId)?.owner === 'place'); for (const r of ROOMS) if (!ours.includes(r)) console.warn(OWNER + ': ' + r.id + ' stays closed. PLACE_BUILDING_IDS lacks ' + r.buildingId);
      if (ours.length) { const c = city = new CityMaterials(s.materials); await c.load(s.assets); const own = { room: m.room(), glazing: m.glazing(), front: street }; houses = ours.map((r) => createHouse(s, c, own, r)); for (const h of houses) s.places.register(h.place); await Promise.all(houses.flatMap((h) => [h.addCollision(), h.loadShell()])); }
      const spots: Spot[] = placed.flatMap(({ q, matrix }): Spot[] => { const k = KINDS[q.model], l = k.lamp; if (!l) return []; at.set(...l.at).applyMatrix4(matrix); return [{ x: at.x, y: at.y, z: at.z, colour: new Color(k.lamps?.[q.look % k.lamps.length] ?? l.colour).getHex(), power: l.power, reach: l.reach }]; }); lamps = createLamps(s, [...spots, ...houses.flatMap((h) => h.spots)]);
      const blocks = placed.filter((p) => p.seat.base > 0).map(({ q, seat: g, matrix }) => { const [hx, hz] = KINDS[q.model].foot; return new BoxGeometry((hx + BASE.rim) * 2, g.base, (hz + BASE.rim) * 2).translate(0, -g.base / 2 + 0.002, 0).applyMatrix4(matrix); });
      if (blocks.length) { bases = new Mesh(mergeGeometries(blocks), m.concrete()); bases.name = OWNER + '.bases'; bases.receiveShadow = true; bases.matrixAutoUpdate = false; s.scene.add(bases); for (const b of blocks) b.dispose(); }
      // Solid from the start, so that nobody walks through a bench that is still on its way.
      // Skip static colliders that protrude into narrow driveable road clearance (e.g. 4.2m Chamsari-gil) so vehicles never snag on curb props.
      const clearOfRoad = (cx: number, cz: number, yaw: number, hx: number, hz: number): boolean => {
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        const pts: readonly [number, number][] = [
          [cx, cz],
          [cx + hx * cos + hz * sin, cz - hx * sin + hz * cos],
          [cx - hx * cos + hz * sin, cz + hx * sin + hz * cos],
          [cx + hx * cos - hz * sin, cz - hx * sin - hz * cos],
          [cx - hx * cos - hz * sin, cz + hx * sin - hz * cos],
        ];
        for (const [px, pz] of pts) {
          if (typeof s.world.nearestRoad !== 'function') return true;
          const hit = s.world.nearestRoad(px, pz, { drivable: true, maxDistance: 16 });
          if (!hit) continue;
          const margin = hit.width <= 7.5 ? 2.2 : 1.3;
          if (hit.distance < hit.width / 2 + margin) return false;
        }
        return true;
      };
      for (const { q, matrix } of placed) for (const [x0, x1, y0, y1, z0, z1] of KINDS[q.model].solids) {
        const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, hz = (z1 - z0) / 2;
        at.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).applyMatrix4(turned.copy(matrix));
        if (!clearOfRoad(at.x, at.z, q.turn, hx, hz)) continue;
        s.physics.addStatic(OWNER, { shape: 'box', half: { x: hx, y: hy, z: hz } }, { x: at.x, y: at.y, z: at.z }, q.turn, KINDS[q.model].surface);
      }
    },
    frame: {
      stream() {
        const { x, z } = s.camera.position; let first: unknown = null;
        // One model that does not arrive does not hold up the others.
        for (const c of [...crowds, ...houses]) try { c.update(x, z); } catch (e) { first ??= e; }
        if (first !== null) throw first;
      },
      animate({ frameDt }) { mats?.update(s.environment); if (city) { city.night.value = s.environment.night; city.wetness.value = s.environment.wetness; } lamps?.update(s.camera.position.x, s.camera.position.z, s.environment.night, frameDt); },
    },
    dispose() { for (const c of crowds) c.dispose(); for (const h of houses) h.dispose(); lamps?.dispose(); if (bases) { s.scene.remove(bases); bases.geometry.dispose(); } s.physics.removeOwner(OWNER); city?.dispose(); mats?.dispose(); crowds = []; houses = []; lamps = null; bases = null; mats = null; city = null; },
  };
};
