/**
 * Where the food stalls, bus shelters, viewpoints, subway exits, café terraces, club tents and bike stations of the campus are heard, and
 * when. Pure functions without Web Audio.
 *
 * No coordinate is written down here. The seven lists come from the modules that draw them. Everything that runs once per frame
 * returns plain numbers or writes into an object of the caller, so it leaves no garbage behind.
 */

import { SHELTER_SITES } from '../../places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../places/anam_food_stalls/sites.ts';
import { EXIT_SITES } from '../../places/anam_subway_craft/sites.ts';
import { BIKE_STATIONS } from '../../places/campus_bike_stations/sites.ts';
import { BOOTH_SITES } from '../../places/campus_club_fair/sites.ts';
import { smooth01 } from '../../places/campus_skies/sites.ts';
import { VIEW_SITES } from '../../places/campus_viewpoints/sites.ts';

export { BIKE_STATIONS, BOOTH_SITES, EXIT_SITES, PATIO_SITES, SHELTER_SITES, STALL_SITES, VIEW_SITES };

// ---- space

/** Nothing is heard from these distances on, metres. */
export const STALL_RADIUS_M = 22;
export const SHELTER_RADIUS_M = 18;
export const VIEW_RADIUS_M = 28;
/** Rain on the glass of a shelter or on the cloth of a stall. */
export const CANOPY_RADIUS_M = 16;
/** Trains below the stairs, the terrace of a café, a tent of the club fair, and a bike station. */
export const EXIT_RADIUS_M = 24;
export const PATIO_RADIUS_M = 18;
export const BOOTH_RADIUS_M = 24;
export const BIKE_RADIUS_M = 16;

export interface Spot { readonly id: string; readonly x: number; readonly z: number }

/** Objects of one shape. With a different shape for every list, the engine would store each coordinate anew whenever nearest() reads it. */
const spot = (id: string, x: number, z: number): Spot => ({ id, x, z });
/** The sound of a train comes up the stairs. */
export const EXIT_SPOTS: readonly Spot[] = EXIT_SITES.map((q) => spot(q.id, q.stairs.x, q.stairs.z));
export const PATIO_SPOTS: readonly Spot[] = PATIO_SITES.map((q) => spot(q.id, q.x, q.z));
export const BOOTH_SPOTS: readonly Spot[] = BOOTH_SITES.map((q) => spot(q.id, q.x, q.z));
export const BIKE_SPOTS: readonly Spot[] = BIKE_STATIONS.map((q) => spot(q.id, q.x, q.z));
/** The stations below the exits. All exits of one station hear the same train. */
export const STATIONS = [...new Set(EXIT_SITES.map((q) => q.station))];
/** For each exit: index into STATIONS. */
export const EXIT_STATION: readonly number[] = EXIT_SITES.map((q) => STATIONS.indexOf(q.station));
/** The tent of the cheering squad, and the one of the band. */
export const CHEER_BOOTH: Spot | null = BOOTH_SPOTS.find((q) => q.id === 'cheer') ?? null;
export const BAND_BOOTH: Spot | null = BOOTH_SPOTS.find((q) => q.id === 'band') ?? null;

/** Written out, because Math.hypot() makes an array in every call and this runs for every spot in every frame. */
export function distanceTo(s: Spot, x: number, z: number): number {
  const dx = s.x - x;
  const dz = s.z - z;
  return Math.sqrt(dx * dx + dz * dz);
}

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

// ---- the hours of trains, cafés, the fair and bikes, each 0..1. The same number sets how loud they are and how often they are heard.

const DAY_MIN = 1440;
/** 1 from one time of day to another, also across midnight, and 0 elsewhere. It swells over the minutes before and fades over those after. */
export function between(clockMinutes: number, from: number, to: number, fadeMin: number): number {
  if (!Number.isFinite(clockMinutes)) return 0;
  const after = (((clockMinutes - from) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const span = (to - from + DAY_MIN) % DAY_MIN;
  if (after <= span) return 1;
  return Math.max(0, 1 - Math.min(after - span, DAY_MIN - after) / fadeMin);
}

/** Rain sends people away, and wet chairs and saddles keep some of them away for a while. An unknown wetness counts as dry. */
export const dryStrength = (rain: number, wetness: number): number =>
  Number.isFinite(rain) ? (1 - 0.95 * smooth01(0.08, 0.5, rain)) * (Number.isFinite(wetness) ? 1 - 0.35 * smooth01(0.3, 0.9, wetness) : 1) : 0;

/** After the last train only works trains run, 01:00 to 05:00. */
export const LAST_TRAIN_MIN = 60;
export const FIRST_TRAIN_MIN = 300;
export const NIGHT_TRAINS = 0.18;
export const trainService = (clockMinutes: number): number =>
  Number.isFinite(clockMinutes) ? 1 - (1 - NIGHT_TRAINS) * between(clockMinutes, LAST_TRAIN_MIN, FIRST_TRAIN_MIN, 10) : 0;

/** Terraces are busy from 08:00 to 22:30. */
export const PATIO_OPENS_MIN = 480;
export const PATIO_CLOSES_MIN = 1350;
const PATIO_NIGHT = 0.08;
export const patioStrength = (clockMinutes: number, rain: number, wetness: number): number =>
  Number.isFinite(clockMinutes) ? (PATIO_NIGHT + (1 - PATIO_NIGHT) * between(clockMinutes, PATIO_OPENS_MIN, PATIO_CLOSES_MIN, 20)) * dryStrength(rain, wetness) : 0;

/** The fair is on from 09:00 to 21:00 and silent at night. */
export const FAIR_OPENS_MIN = 540;
export const FAIR_CLOSES_MIN = 1260;
export const fairStrength = (clockMinutes: number, rain: number, wetness: number): number =>
  between(clockMinutes, FAIR_OPENS_MIN, FAIR_CLOSES_MIN, 20) * dryStrength(rain, wetness);

/** Few people ride between 23:00 and 05:30. */
export const BIKE_NIGHT_FROM_MIN = 1380;
export const BIKE_NIGHT_TO_MIN = 330;
const BIKE_NIGHT = 0.12;
export const bikeStrength = (clockMinutes: number, rain: number, wetness: number): number =>
  Number.isFinite(clockMinutes) ? (1 - (1 - BIKE_NIGHT) * between(clockMinutes, BIKE_NIGHT_FROM_MIN, BIKE_NIGHT_TO_MIN, 30)) * dryStrength(rain, wetness) : 0;

// ---- one train

/** Shortest and longest time from one train to the next by day, seconds. At night it is divided by trainService(). */
export const TRAIN_GAP_S = [24, 42] as const;
/** The rumble grows until the train brakes at the platform, where the chime plays. Then the train leaves. Seconds after the first rumble. */
export const TRAIN_ARRIVES_S = 5;
export const TRAIN_PASS_S = 13;
/** Seconds, and the strength that is reached then: it comes, brakes, stands, speeds up and is gone. */
const TRAIN_COURSE = [[0, 0], [4.2, 1], [5.8, 0.35], [7, 0.35], [9, 0.85], [TRAIN_PASS_S, 0]] as const;
/** 0..1: how strongly the ground trembles this long after the first rumble. */
export function trainSwell(seconds: number): number {
  if (!(seconds > 0)) return 0;
  for (let i = 1; i < TRAIN_COURSE.length; i++) {
    const to = TRAIN_COURSE[i]!;
    if (seconds >= to[0]) continue;
    const from = TRAIN_COURSE[i - 1]!;
    return from[1] + (to[1] - from[1]) * smooth01(from[0], to[0], seconds);
  }
  return 0;
}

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
