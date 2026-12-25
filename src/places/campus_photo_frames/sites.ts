/**
 * Placements and rules of the independent GameModule 'campus_photo_frames': four crimson photo arches, each with a landmark of the campus behind it.
 *
 * Every place was searched on public/data/world.json and nav.bin together with what the other modules draw and answer, then frozen here.
 * tests/places/campus_photo_frames.test.ts repeats the checks. The arches have no collider, no prompt and no light source.
 *
 * Frame of an arch: u to the right of the photographer, v towards the photographer, y up from the height of the site.
 */
export const MODULE_NAME = 'campus_photo_frames';

/** Arches are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 4;

/** Half width and half depth of the granite base on the ground plane, metres. */
export const HALF_W_M = 1.85;
export const HALF_D_M = 0.46;
/** A photographer who stands this far in front has the whole arch in the picture, metres. */
export const CAMERA_V_M = 4.6;

/** Clearances of the whole footprint, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
export const MIN_ROAD_CLEARANCE_M = 1.5;
/** Free passage beside every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.8;
/** The city lays a low stone border 1.2 m beside its footpaths. It must not run below the base. */
export const MIN_PATH_CLEARANCE_M = 1.3;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 2;
/** From everything that another module draws near the ground, and from every spot that answers E. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 4;
/** From trees, lamps, benches, shrubs and beds of the city. */
export const MIN_PROP_CLEARANCE_M = 1.5;
/** From places of missions and activities in public/content. */
export const MIN_MISSION_CLEARANCE_M = 1.8;

/** Largest difference in height of the ground below one base, metres. */
export const MAX_RELIEF_M = 0.1;
/** Largest gap between the lowest course of the base and the ground at its corners, metres. */
export const MAX_FOOT_GAP_M = 0.02;

export type PhotoFrameId = 'central_plaza' | 'main_hall' | 'minju_square' | 'hana_square';

export interface PhotoFrameSite {
  readonly id: PhotoFrameId;
  /** Row in the atlas. */
  readonly index: number;
  /** Second line of the header. */
  readonly title: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The photographer stands towards (sin yaw, cos yaw), the landmark lies the other way. */
  readonly yaw: number;
  /** What the picture shows behind the arch, and where that is on the map. */
  readonly view: { readonly name: string; readonly x: number; readonly z: number };
}

const MAIN_HALL = { name: '본관', x: -156, z: -137 } as const;

export const PHOTO_FRAME_SITES: readonly PhotoFrameSite[] = [
  { id: 'central_plaza', index: 0, title: '중앙광장', x: -115.5, z: -87.5, yaw: 0.759, view: MAIN_HALL },
  { id: 'main_hall', index: 1, title: '본관', x: -99.75, z: -109.5, yaw: 1.116, view: MAIN_HALL },
  { id: 'minju_square', index: 2, title: '민주광장', x: -98, z: 125.5, yaw: 0.957, view: { name: '4.18 기념탑', x: -120, z: 110 } },
  { id: 'hana_square', index: 3, title: '하나스퀘어', x: -740, z: 379.5, yaw: 2.324, view: { name: '하나스퀘어 유리건물', x: -764, z: 402 } },
];

export const FRAME_COUNT = PHOTO_FRAME_SITES.length;

/** Above this value of environment.night the arches are lit, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.35;
export const LIGHTS_FULL_AT = 0.65;

/** 0 by day, a first dim light just above LIGHTS_ON_AT, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night > LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return 0.3 + 0.7 * t * t * (3 - 2 * t);
}

/** A point of an arch's frame on the map. */
export function pointOf(s: Pick<PhotoFrameSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
