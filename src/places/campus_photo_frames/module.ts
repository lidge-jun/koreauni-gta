/**
 * GameModule 'campus_photo_frames': four crimson photo arches for pictures with the photo mode of the phone (K).
 * They are scenery only. The module neither reads input nor writes to the HUD, the save, the physics or the event bus.
 *
 * Register after campusHistoryWalk in src/app/modules.ts, see patches/w24_campus_photo_frames_wiring.patch.
 */
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { PhotoFramesSystem } from './system.ts';
import type { PhotoFrameServices } from './system.ts';

export interface CampusPhotoFramesModule extends GameModule {
  readonly system: PhotoFramesSystem | null;
}

export function createCampusPhotoFrames(s: PhotoFrameServices): CampusPhotoFramesModule {
  let system: PhotoFramesSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() {
      system ??= new PhotoFramesSystem(s);
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate() { system?.updateNight(); },
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusPhotoFrames(s);
