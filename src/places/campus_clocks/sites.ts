/**
 * Placements and pure rules of the independent GameModule 'campus_clocks': four post clocks with two dials each.
 *
 * The coordinates were searched against world.json (outlines, roadways, footpaths, stairs, openings, water), the floors of the landmarks,
 * the furniture, trees and lanterns of the city generator, every place that answers E and the meshes of the other modules, then frozen
 * here. tests/places/campus_clocks.test.ts repeats the checks. The planters of 중앙광장 exist only in the model of the plaza, so the places
 * were also measured in the running game: nothing that stands there comes closer than 3 m. Clocks have no collider.
 */
export const MODULE_NAME = 'campus_clocks';

/** Horizontal distance from the camera beyond which a clock is left out, metres. */
export const CULL_DISTANCE_M = 130;
/** Body, dials, hour hands and minute hands are four; five is the budget. */
export const MAX_DRAW_CALLS = 5;

/** Half the side of the square granite plinth, metres. */
export const PLINTH_HALF_M = 0.5;
/** Free ground on every side of the plinth: people pass a clock left and right. */
export const MIN_PASSAGE_M = 1.8;
/** From the edge of a footpath, so that the path keeps its whole width. */
export const MIN_PATH_CLEARANCE_M = 0.2;
/** Largest difference of the ground below one plinth, metres. */
export const MAX_RELIEF_M = 0.15;

export type ClockZone = 'main_gate' | 'central_plaza' | 'minju_plaza' | 'hana_square';

export interface ClockSite {
  readonly id: ClockZone;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** One dial looks towards (sin yaw, cos yaw), the other one the opposite way: along the walkway, at the gate to the street and the campus. */
  readonly yaw: number;
}

export const CLOCK_SITES: readonly ClockSite[] = [
  { id: 'main_gate', label: '정문 광장', x: 15.5, z: -19.25, yaw: 0.872 },
  { id: 'central_plaza', label: '중앙광장', x: -35, z: 17, yaw: 1.891 },
  { id: 'minju_plaza', label: '민주광장', x: -86, z: 83.75, yaw: 0.816 },
  { id: 'hana_square', label: '하나스퀘어', x: -716, z: 384, yaw: -1.089 },
];

// ---- time

const TAU = Math.PI * 2;

/** Minutes since midnight in 0..1440. A broken number becomes NaN. */
export function wrapMinutes(clockMinutes: number): number {
  // Infinity % 1440 is NaN as well.
  const m = clockMinutes % 1440;
  return m < 0 ? m + 1440 : m;
}

/** Clockwise from twelve, radians: (h % 12 + m / 60) * 30 degrees. */
export const hourAngle = (minutes: number): number => ((minutes % 720) / 720) * TAU;
/** Clockwise from twelve, radians: m * 6 degrees. */
export const minuteAngle = (minutes: number): number => ((minutes % 60) / 60) * TAU;

// ---- light

/** The dials stay dark up to this value of environment.night and are fully lit from NIGHT_FULL on. */
export const NIGHT_START = 0.15;
export const NIGHT_FULL = 0.6;
export const GLOW_NIGHT = 0.95;

/** Emissive strength of the dials. 0 by day and for broken numbers. */
export function dialGlow(night: number | undefined): number {
  if (night === undefined || !(night > NIGHT_START)) return 0;
  const t = Math.min(1, (night - NIGHT_START) / (NIGHT_FULL - NIGHT_START));
  return GLOW_NIGHT * t * t * (3 - 2 * t);
}
