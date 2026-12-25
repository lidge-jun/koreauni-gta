import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { createSurroundings } from './environment.ts';
import { site as centralPlaza } from './generated/central_plaza.ts';
import { site as mainGate } from './generated/main_gate.ts';
import { site as mainHall } from './generated/main_hall.ts';
import { createLandmark } from './landmark.ts';
import type { LandmarkInfo } from './landmark.ts';
import { createCampusMaterials } from './materials.ts';
import type { CampusMaterials } from './materials.ts';

const LANDMARKS: readonly LandmarkInfo[] = [
  { site: mainHall, label: '고려대학교 본관', buildingIds: ['183044140'] },
  { site: mainGate, label: '고려대학교 정문', buildingIds: ['944932586'] },
  { site: centralPlaza, label: '고려대학교 중앙광장', buildingIds: [] },
];

/** The landmark buildings of the campus. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  const around = createSurroundings();
  let mats: CampusMaterials | null = null, list: ReturnType<typeof createLandmark>[] = [];
  return {
    name: 'campus',
    async init() {
      const m = mats = await createCampusMaterials(s.assets, s.materials, around);
      list = LANDMARKS.map((i) => createLandmark(s, m, i));
      for (const l of list) s.places.register(l.place);
      await Promise.all(list.map((l) => l.addCollision()));
    },
    frame: {
      stream(c) {
        around.update(s.environment, c.frameDt);
        for (const l of list) l.update(s.camera.position.x, s.camera.position.z);
      },
    },
    dispose() { for (const l of list) l.dispose(); mats?.dispose(); list = []; },
  };
};
