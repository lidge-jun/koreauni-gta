import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { site as businessMain } from './generated/business_main.ts';
import { site as hyundaiMotor } from './generated/hyundai_motor.ts';
import { site as inchonHall } from './generated/inchon_hall.ts';
import { createLandmark } from './landmark.ts';
import type { Landmark } from './landmark.ts';
import { createMaterials } from './materials.ts';

/** Map ids of 경영본관, 현대자동차경영관 and 인촌기념관, for PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = ['448208838', '469055518', '392749251'];
/** Two passages beside 현대자동차경영관 that the map lists as houses of their own. This module draws them, so they belong in PLACE_BUILDING_IDS as well. */
export const LINK_BUILDING_IDS: readonly string[] = ['1510209716', '1510209717'];

/** The three buildings with rooms to walk into. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  const mats = createMaterials(s.assets), lamp = new PointLight(0xffe9cf, 0, 14, 1.2), list: Landmark[] = [];
  return {
    name: 'biz_inchon',
    async init() {
      for (const site of [businessMain, hyundaiMotor, inchonHall]) list.push(createLandmark(s, mats, site));
      for (const l of list) s.places.register(l.place);
      await Promise.all(list.map((l) => l.addCollision()));
      s.scene.add(lamp);
    },
    frame: {
      stream() { const { x, z } = s.camera.position; for (let i = 0; i < list.length; i++) list[i]!.update(x, z); },
      animate() {
        const p = s.entities.get(s.entities.playerId)?.position; let indoors = false;
        if (p) for (let i = 0; i < list.length; i++) if (list[i]!.inside(p.x, p.y, p.z)) { indoors = true; break; }
        mats.update(s.environment, indoors ? p! : null);
        // The rooms carry their own light. This lamp only reaches people, and is off outside.
        lamp.intensity = indoors ? 7 : 0; if (indoors) lamp.position.set(p!.x + 1, p!.y + 3, p!.z + 0.7);
      },
    },
    dispose() { for (const l of list) l.dispose(); list.length = 0; s.scene.remove(lamp); lamp.dispose(); mats.dispose(); },
  };
};
