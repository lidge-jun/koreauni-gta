import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { GROUND, KINDS, PROPS, SITES } from './generated/district.ts';
import { createLandmark } from './landmark.ts';
import type { Landmark } from './landmark.ts';
import { createMaterials } from './materials.ts';
import { createBarriers, createDoors } from './moving.ts';
import { createProps } from './props.ts';
import type { Props } from './props.ts';
import { mediceRamp } from './seat.ts';
import type { SiteMeta } from '../medice/layout.ts';

/** Map ids that belong in PLACE_BUILDING_IDS in src/contracts/place.ts. The houses of the hospital itself stay with places/medice. */
export const BUILDING_IDS: readonly string[] = SITES.flatMap((s) => s.buildings);

/**
 * Hospital district: entrance hall of the Medi-Complex, College of Medicine, Moonsook Hall, College of Nursing, the pharmacies across the road, the ambulance drive, shuttle stop and garden.
 * Register this module after 'medice', 'physics' and 'city' in src/app/modules.ts: the drive stands on floors that medice lays over the terrain.
 */
export const createModule: ModuleFactory = (s): GameModule => {
  const mats = createMaterials(s.assets), lamp = new PointLight(0xfff0dc, 0, 15, 1.2), landmarks: Landmark[] = []; let props: Props | null = null, doors: ReturnType<typeof createDoors> | null = null, barriers: ReturnType<typeof createBarriers> | null = null;
  return {
    name: 'hospital_district',
    async init() {
      await mats.prepare();
      // The city draws and collides every building that is not listed in PLACE_BUILDING_IDS, and two houses must not stand in one spot.
      const mine = SITES.filter((q) => { const free = q.buildings.filter((id) => s.world.building(id as Parameters<typeof s.world.building>[0])?.owner !== 'place'); if (free.length) console.warn('hospital_district leaves out ' + q.id + ': PLACE_BUILDING_IDS lacks ' + free.join(', ')); return free.length === 0; });
      // Heights of loose things are read before our own floors are there, so nothing climbs onto a step of ours.
      const over = s.assets.has('medice/hospital.site') ? mediceRamp(s.world, await s.assets.load<SiteMeta>('medice/hospital.site')) : null;
      props = createProps(s, mats, KINDS, PROPS, GROUND, over); props.addCollision(); props.layGround();
      barriers = s.assets.has('hospital_district.tripo.hosp_barrier_gate.lod0') ? null : createBarriers(s, mats, props.placed.filter((q) => q.kind === 'barrier'));
      for (const q of mine) { const l = createLandmark(s, mats, q); landmarks.push(l); s.places.register(l.place); }
      await Promise.all(landmarks.map((l) => l.addCollision())); doors = createDoors(s, mats, mine); s.scene.add(lamp);
    },
    frame: {
      stream() { const { x, z } = s.camera.position; for (const l of landmarks) l.update(x, z); props?.update(x, z); },
      animate({ frameDt }) {
        const p = s.entities.get(s.entities.playerId)?.position, room = p === undefined ? undefined : landmarks.find((l) => l.inside(p.x, p.y, p.z));
        mats.update(s.environment, room && p ? p : null, frameDt); doors?.update(frameDt); barriers?.update(frameDt);
        // The rooms carry their own light. This lamp only reaches people, and is off outside.
        lamp.intensity = room ? 8 : 0; if (room && p) lamp.position.set(p.x + 1, p.y + 2.6, p.z + 0.7);
      },
    },
    dispose() { for (const l of landmarks) l.dispose(); landmarks.length = 0; props?.dispose(); props = null; doors?.dispose(); barriers?.dispose(); doors = barriers = null; s.scene.remove(lamp); lamp.dispose(); mats.dispose(); },
  };
};
