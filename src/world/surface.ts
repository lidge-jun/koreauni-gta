import type { Surface, SurfaceParams } from '../contracts/world.ts';

/** Foot values start from game design section 4 (28 and 35 m/s^2 on hard ground, 2.2 m/s^2 braking on ice). */
export const SURFACE_PARAMS: Readonly<Record<Surface, Readonly<SurfaceParams>>> = {
  asphalt: { wheelFrictionSlip: 2, wheelSideStiffness: 1, footAccel: 28, footBrake: 35, colliderFriction: 0.9 },
  sidewalk: { wheelFrictionSlip: 1.9, wheelSideStiffness: 0.95, footAccel: 28, footBrake: 35, colliderFriction: 0.9 },
  stone: { wheelFrictionSlip: 1.8, wheelSideStiffness: 0.92, footAccel: 28, footBrake: 35, colliderFriction: 0.85 },
  grass: { wheelFrictionSlip: 1.15, wheelSideStiffness: 0.7, footAccel: 24, footBrake: 28, colliderFriction: 0.7 },
  dirt: { wheelFrictionSlip: 1.3, wheelSideStiffness: 0.75, footAccel: 25, footBrake: 30, colliderFriction: 0.75 },
  stairs: { wheelFrictionSlip: 1.4, wheelSideStiffness: 0.8, footAccel: 24, footBrake: 35, colliderFriction: 0.9 },
  water: { wheelFrictionSlip: 0.8, wheelSideStiffness: 0.5, footAccel: 12, footBrake: 18, colliderFriction: 0.4 },
  indoor: { wheelFrictionSlip: 1.6, wheelSideStiffness: 0.9, footAccel: 28, footBrake: 35, colliderFriction: 0.8 },
  ice: { wheelFrictionSlip: 0.36, wheelSideStiffness: 0.1, footAccel: 2.5, footBrake: 2.2, colliderFriction: 0.05 },
};

const ROADS: Record<string, Surface> = {
  footway: 'stone', pedestrian: 'stone', corridor: 'stone', sidewalk: 'sidewalk', crossing: 'asphalt', cycleway: 'asphalt',
  path: 'dirt', track: 'dirt', steps: 'stairs',
};
/** Every other road kind is a paved carriageway. */
export const roadSurface = (kind: string): Surface => ROADS[kind] ?? 'asphalt';

const AREAS: Record<string, Surface> = {
  wood: 'grass', forest: 'grass', park: 'grass', garden: 'grass', grass: 'grass', scrub: 'grass', stadium: 'grass', university: 'grass',
  pitch: 'grass', track: 'dirt', sand: 'dirt', playground: 'dirt', school: 'dirt', construction: 'stone', bleachers: 'stone',
  fountain: 'water', water: 'water', river: 'water', parking: 'asphalt', parking_space: 'asphalt', fuel: 'asphalt', fitness_station: 'dirt',
};
/** OSM kind, tagged surface and name of an area, or null when the area says nothing about the ground. */
export function areaSurface(kind: string, tagged: string | null, name: string | null): Surface | null {
  if (kind === 'fountain' || kind === 'water' || kind === 'river') return 'water';
  if (tagged && /^(paving_stones|sett|cobblestone|concrete|paved|bricks?)/.test(tagged)) return 'stone';
  if (tagged === 'asphalt') return 'asphalt';
  if (tagged && /^(sand|dirt|ground|earth|clay|gravel|fine_gravel)$/.test(tagged)) return 'dirt';
  if (kind === 'park' && name && name !== '중앙광장' && /광장$/.test(name)) return 'stone';
  return AREAS[kind] ?? null;
}
/** Ground between buildings where the map has no area. */
export const DEFAULT_SURFACE: Surface = 'sidewalk';
