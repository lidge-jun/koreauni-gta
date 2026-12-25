/**
 * Where the food stalls, bus shelters and viewpoints of the campus are heard, and when. Pure functions without Web Audio.
 *
 * No coordinate is written down here. The three lists come from the modules that draw them. Everything that runs once per frame
 * returns plain numbers or writes into an object of the caller, so it leaves no garbage behind.
 */

import { SHELTER_SITES } from '../../places/anam_bus_shelters/sites.ts';
import { STALL_SITES } from '../../places/anam_food_stalls/sites.ts';
import { smooth01 } from '../../places/campus_skies/sites.ts';
import { VIEW_SITES } from '../../places/campus_viewpoints/sites.ts';

export { SHELTER_SITES, STALL_SITES, VIEW_SITES };

// ---- space

/** Nothing is heard from these distances on, metres. */
export const STALL_RADIUS_M = 22;
export const SHELTER_RADIUS_M = 18;
export const VIEW_RADIUS_M = 28;
/** Rain on the glass of a shelter or on the cloth of a stall. */
export const CANOPY_RADIUS_M = 16;

export interface Spot { readonly id: string; readonly x: number; readonly z: number }

export const distanceTo = (s: Spot, x: number, z: number): number => Math.hypot(s.x - x, s.z - z);

/** Index of the closest spot nearer than radius, or -1. A broken position is out of reach. */
export function nearest(spots: readonly Spot[], x: number, z: number, radius: number): number {
  let best = -1;
  let gap = radius;
  for (let i = 0; i < spots.length; i++) {
    const d = distanceTo(spots[i]!, x, z);
    if (d < gap) {
      gap = d;
      best = i;
    }
  }
  return best;
}

/** Horizontal unit vector to the right of the camera. Zero puts everything in the middle. */
export interface Aim { x: number; z: number }
/** Reads the first column of the camera matrix, laid flat. */
export function aim(out: Aim, elements: ArrayLike<number> | null | undefined): void {
  const x = elements?.[0] ?? 0;
  const z = elements?.[2] ?? 0;
  const n = Math.hypot(x, z);
  const good = Number.isFinite(n) && n > 1e-6;
  out.x = good ? x / n : 0;
  out.z = good ? z / n : 0;
}

// ---- night and rain, each 0..1. Broken numbers give silence.

export const COOK_NIGHT_START = 0.25;
export const COOK_STORM = 0.7;
/** The griddle of a stall by day, for guests on foot. */
const COOK_DAY = 0.45;

/** Every stall cooks from dusk on. By day only guests on foot hear it. A downpour keeps the guests away and covers the rest. */
export function cookStrength(night: number, rain: number, onFoot: boolean): number {
  if (!Number.isFinite(night) || !Number.isFinite(rain)) return 0;
  const dark = night >= COOK_NIGHT_START ? 0.6 + 0.4 * smooth01(COOK_NIGHT_START, 0.6, night) : 0;
  return Math.max(dark, onFoot ? COOK_DAY : 0) * (1 - 0.6 * smooth01(0.45, COOK_STORM, rain));
}

/** Rain covers part of the wind in the pines. */
export const windStrength = (rain: number): number => (Number.isFinite(rain) ? 1 - 0.4 * smooth01(0.1, 0.8, rain) : 0);

export const CANOPY_RAIN_START = 0.12;
export const canopyStrength = (rain: number): number => (rain >= CANOPY_RAIN_START && rain < Infinity ? 0.35 + 0.65 * smooth01(CANOPY_RAIN_START, 0.75, rain) : 0);
/** Share of the dense patter that a shower adds to the single drops. */
export const downpour = (rain: number): number => (Number.isFinite(rain) ? smooth01(0.3, 0.9, rain) : 0);

// ---- when a bus is announced

/** Shortest and longest pause between two chimes of one shelter, seconds. */
export const CHIME_GAP_S = [35, 65] as const;
/** Whoever arrives at a shelter hears nothing for this long, seconds. */
export const SETTLE_S = 5;
/** Real seconds around the full hour that belong to campus_ambience and to the carillon of campus_clocks, which answers it. */
export const BELLS_BEFORE_S = 4;
export const BELLS_AFTER_S = 16;

/** True while the bells of the campus ring, or are about to. */
export function bellsNear(clockMinutes: number, timeScale: number): boolean {
  // With a much faster clock the hours follow each other so closely that nobody could keep out of their way.
  if (!Number.isFinite(clockMinutes) || !(timeScale > 0) || 60 / timeScale < CHIME_GAP_S[0]) return false;
  const minute = ((clockMinutes % 60) + 60) % 60;
  return minute / timeScale < BELLS_AFTER_S || (60 - minute) / timeScale < BELLS_BEFORE_S;
}

/** Seconds until the next chime: a random gap, moved within CHIME_GAP_S to where no bell rings. */
export function chimeGap(rng: () => number, clockMinutes: number, timeScale: number): number {
  const [from, to] = CHIME_GAP_S;
  const gap = from + rng() * (to - from);
  for (let shift = 0; shift <= to - from; shift += 0.5) {
    if (gap + shift <= to && !bellsNear(clockMinutes + (gap + shift) * timeScale, timeScale)) return gap + shift;
    if (gap - shift >= from && !bellsNear(clockMinutes + (gap - shift) * timeScale, timeScale)) return gap - shift;
  }
  return gap;
}
