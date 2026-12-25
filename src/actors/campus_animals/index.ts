export { DogBarkSynth, MIN_EXP_VALUE, safeFinite, safePositive, safeTime } from './audio.ts';
export { CampusAnimalsSim } from './behaviors.ts';
export type { PetDogResult } from './behaviors.ts';
export { CampusAnimalBubbles } from './bubbles.ts';
export {
  allHabitatSpots,
  DOG_SPECS,
  PIGEON_FLOCK_LANDINGS,
  PIGEON_SPECS,
  SQUIRREL_SPECS,
} from './catalog.ts';
export type { HabitatSpotRef } from './catalog.ts';
export { buildDogGeometries, buildPigeonGeometries, buildSquirrelGeometries } from './models.ts';
export { campusAnimalsOf, createCampusAnimals, createModule } from './module.ts';
export type { CampusAnimalsController } from './module.ts';
export {
  CREATURE_ASSET_KEYS,
  CULL_DISTANCE_M,
  DOG_GREET_RADIUS_M,
  DOG_INTERACT_RADIUS_M,
  MAX_FALLBACK_DRAW_CALLS,
  PIGEON_MAX_CRUISE_ALT_M,
  PIGEON_MIN_CRUISE_ALT_M,
  PIGEON_SPOOK_RADIUS_M,
  SQUIRREL_REACT_RADIUS_M,
  SQUIRREL_RUN_SPEED_MPS,
} from './types.ts';
export type {
  AnimalPoseState,
  AnimalSpecies,
  BarkAudioContextLike,
  CampusAnimalsOptions,
  CampusAnimalsStats,
  CampusAnimalsViewStats,
  CreatureAnimClip,
  CreatureAssetKey,
  DogRuntime,
  DogSpec,
  DogSpeechBubble,
  DogState,
  PigeonRuntime,
  PigeonSpec,
  PigeonState,
  Spot,
  SquirrelRuntime,
  SquirrelSpec,
  SquirrelState,
} from './types.ts';
export { CampusAnimalsView } from './view.ts';
