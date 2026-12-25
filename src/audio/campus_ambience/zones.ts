/**
 * Pure finite spatial & scheduling logic for `campus_ambience`:
 * 1. KU Main Hall (-145, -130) & Central Plaza (-30, -36) hourly Westminster clock tower chime
 * 2. Line 6 Anam Station (Exits 1-4) & Korea Univ. Station (Exits 1-6) 18m proximity chime + 25s cooldown
 * 3. Democracy Plaza (-160, 148) & Chamsari-gil (-410, 425) night (18:30-23:30) dry-weather busking zone (38m)
 * 4. Smooth auto-ducking for car/phone radio, rain, pause, and indoor entry.
 *
 * Zero Web Audio or Three.js runtime dependencies.
 */

import type { Weather } from '../../contracts/environment.ts';
import type { WorldQuery } from '../../contracts/world.ts';
import { safeClamp, safeFinite } from './safe_audio.ts';

export type StationId = 'anam' | 'korea_univ';
export type BuskingSpotId = 'democracy_plaza' | 'chamsari';
export type DuckingReason = 'none' | 'paused' | 'radio' | 'rain' | 'indoor';

export interface ClockTowerAnchor {
  readonly id: 'main_hall' | 'central_plaza';
  readonly name: string;
  readonly x: number;
  readonly z: number;
}

export interface SubwayExitAnchor {
  readonly id: string;
  readonly station: StationId;
  readonly exitNumber: number;
  readonly x: number;
  readonly z: number;
}

export interface BuskingSpotAnchor {
  readonly id: BuskingSpotId;
  readonly name: string;
  readonly x: number;
  readonly z: number;
}

export interface CampusAmbienceAnchors {
  readonly clockTowers: readonly ClockTowerAnchor[];
  readonly subwayExits: readonly SubwayExitAnchor[];
  readonly buskingSpots: readonly BuskingSpotAnchor[];
}

/** Max audible radius (m) from Main Hall / Central Plaza for hourly Westminster bell chime. */
export const CLOCK_CHIME_MAX_DISTANCE_M = 240;

/** Proximity radius (m) around Line 6 station exits that triggers the subway arrival chime. */
export const SUBWAY_EXIT_RADIUS_M = 18;

/** Minimum interval (seconds) between subway exit arrival chimes. */
export const SUBWAY_CHIME_COOLDOWN_S = 25;

/** Night busking schedule window: 18:30 (1110 min) through 23:30 (1410 min). */
export const BUSKING_START_MINUTES = 18 * 60 + 30;
export const BUSKING_END_MINUTES = 23 * 60 + 30;

/** Audible radius (m) around Democracy Plaza & Chamsari-gil night busking spots. */
export const BUSKING_RADIUS_M = 38;

/** Clock tower sound origins: KU Main Hall & Central Plaza. */
export const CLOCK_TOWER_ANCHORS: readonly ClockTowerAnchor[] = [
  { id: 'main_hall', name: '고려대 본관', x: -145, z: -130 },
  { id: 'central_plaza', name: '중앙광장', x: -30, z: -36 },
];

/**
 * Verified Seoul Metro Line 6 exit coordinates from live world.json:
 * Anam Station Exits 1-4 and Korea Univ. Station Exits 1-6.
 */
export const DEFAULT_SUBWAY_EXITS: readonly SubwayExitAnchor[] = [
  // 안암역 1~4번 출구
  { id: 'anam_1', station: 'anam', exitNumber: 1, x: -475.08, z: 204.78 },
  { id: 'anam_2', station: 'anam', exitNumber: 2, x: -396.17, z: 207.0 },
  { id: 'anam_3', station: 'anam', exitNumber: 3, x: -391.33, z: 227.38 },
  { id: 'anam_4', station: 'anam', exitNumber: 4, x: -486.78, z: 229.1 },
  // 고려대역 1~6번 출구
  { id: 'korea_univ_1', station: 'korea_univ', exitNumber: 1, x: 125.64, z: -165.36 },
  { id: 'korea_univ_2', station: 'korea_univ', exitNumber: 2, x: 165.87, z: -213.48 },
  { id: 'korea_univ_3', station: 'korea_univ', exitNumber: 3, x: 214.83, z: -252.24 },
  { id: 'korea_univ_4', station: 'korea_univ', exitNumber: 4, x: 218.09, z: -169.58 },
  { id: 'korea_univ_5', station: 'korea_univ', exitNumber: 5, x: 197.56, z: -120.11 },
  { id: 'korea_univ_6', station: 'korea_univ', exitNumber: 6, x: 147.69, z: -118.7 },
];

/** Night busking acoustic guitar performance spots. */
export const BUSKING_SPOTS: readonly BuskingSpotAnchor[] = [
  { id: 'democracy_plaza', name: '민주광장', x: -160, z: 148 },
  { id: 'chamsari', name: '참살이길', x: -410, z: 425 },
];

export const DEFAULT_CAMPUS_AMBIENCE_ANCHORS: CampusAmbienceAnchors = {
  clockTowers: CLOCK_TOWER_ANCHORS,
  subwayExits: DEFAULT_SUBWAY_EXITS,
  buskingSpots: BUSKING_SPOTS,
};

function isFinitePoint(p: { x: number; z: number } | null | undefined): p is { x: number; z: number } {
  return Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.z));
}

/**
 * Merges live `world.points` Line 6 `subway_entrance` coordinates (Anam 1-4, Korea Univ 1-6)
 * into the default verified anchor set.
 */
export function buildCampusAmbienceAnchors(
  world?: Pick<WorldQuery, 'points'> | null,
): CampusAmbienceAnchors {
  if (!world?.points?.length) return DEFAULT_CAMPUS_AMBIENCE_ANCHORS;

  const byId = new Map<string, SubwayExitAnchor>();
  for (const exit of DEFAULT_SUBWAY_EXITS) {
    byId.set(exit.id, exit);
  }

  for (const pt of world.points) {
    if (pt.kind !== 'subway_entrance' || !pt.ref || !isFinitePoint(pt.position)) continue;
    const trimmed = pt.ref.trim();
    if (!/^[1-6]$/.test(trimmed)) continue;
    const exitNumber = Number(trimmed);
    const station: StationId = pt.position.x < 0 ? 'anam' : 'korea_univ';
    if (station === 'anam' && (exitNumber < 1 || exitNumber > 4)) continue;
    if (station === 'korea_univ' && (exitNumber < 1 || exitNumber > 6)) continue;
    const id = `${station}_${exitNumber}`;
    byId.set(id, {
      id,
      station,
      exitNumber,
      x: pt.position.x,
      z: pt.position.z,
    });
  }

  return {
    clockTowers: CLOCK_TOWER_ANCHORS,
    subwayExits: Array.from(byId.values()),
    buskingSpots: BUSKING_SPOTS,
  };
}

/**
 * Computes distance-attenuated audibility (0..1) of the KU Main Hall & Central Plaza clock tower chime.
 * Returns 0 beyond `CLOCK_CHIME_MAX_DISTANCE_M` or for non-finite coordinates.
 */
export function computeClockTowerAudibility(
  x: number,
  z: number,
  anchors: readonly ClockTowerAnchor[] = CLOCK_TOWER_ANCHORS,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(z) || anchors.length === 0) return 0;
  let bestDist = Infinity;
  for (const a of anchors) {
    if (!Number.isFinite(a.x) || !Number.isFinite(a.z)) continue;
    const d = Math.hypot(x - a.x, z - a.z);
    if (d < bestDist) bestDist = d;
  }
  if (!Number.isFinite(bestDist) || bestDist >= CLOCK_CHIME_MAX_DISTANCE_M) return 0;
  const linear = 1 - bestDist / CLOCK_CHIME_MAX_DISTANCE_M;
  return safeClamp(Math.pow(linear, 1.35), 0, 1, 0);
}

/**
 * Detects top-of-hour (:00) clock transitions without duplicate firing.
 * Handles continuous progression, midnight wrap (23:59 -> 00:00), exact :00 starts,
 * micro backward jitter around :00, and non-finite inputs.
 */
export class HourlyChimeTracker {
  #prevNormMinutes: number | null = null;
  #lastChimedHour: number | null = null;

  /**
   * Returns the sharp hour (0..23) when a chime should trigger, or `null` otherwise.
   */
  update(clockMinutes: number): number | null {
    if (typeof clockMinutes !== 'number' || !Number.isFinite(clockMinutes)) return null;
    const norm = ((clockMinutes % 1440) + 1440) % 1440;
    const hour = Math.floor(norm / 60) % 24;
    const minuteInHour = norm - hour * 60;
    const exactTopOfHour = minuteInHour < 0.08 || 60 - minuteInHour < 1e-6;

    // Clear refractory guard once we have settled well into a different hour so 24h wrap works.
    if (this.#lastChimedHour !== null && hour !== this.#lastChimedHour && minuteInHour >= 2 && minuteInHour <= 58) {
      this.#lastChimedHour = null;
    }

    let triggered: number | null = null;

    if (this.#prevNormMinutes === null) {
      if (exactTopOfHour) {
        triggered = hour;
        this.#lastChimedHour = hour;
      }
    } else {
      const prevHour = Math.floor(this.#prevNormMinutes / 60) % 24;
      const prevMinInHour = this.#prevNormMinutes - prevHour * 60;
      const forwardDelta = ((norm - this.#prevNormMinutes) % 1440 + 1440) % 1440;
      const crossedTopOfHourForward =
        forwardDelta > 0 && forwardDelta <= 10 && prevMinInHour + forwardDelta >= 60;

      if ((crossedTopOfHourForward || exactTopOfHour) && this.#lastChimedHour !== hour) {
        triggered = hour;
        this.#lastChimedHour = hour;
      }
    }

    this.#prevNormMinutes = norm;
    return triggered;
  }

  get lastChimedHour(): number | null {
    return this.#lastChimedHour;
  }

  reset(): void {
    this.#prevNormMinutes = null;
    this.#lastChimedHour = null;
  }
}

export interface NearbySubwayExit {
  readonly exit: SubwayExitAnchor;
  readonly distance: number;
  /** 0..1 proximity weight (1 at exit mouth, smoothly tapering to 0 at 18m). */
  readonly proximity: number;
}

/**
 * Finds the nearest Line 6 subway exit within `SUBWAY_EXIT_RADIUS_M` (18m).
 * Returns `null` when outside 18m or coordinates are non-finite.
 */
export function findNearestSubwayExit(
  x: number,
  z: number,
  exits: readonly SubwayExitAnchor[] = DEFAULT_SUBWAY_EXITS,
): NearbySubwayExit | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  let bestExit: SubwayExitAnchor | null = null;
  let bestDist = Infinity;

  for (const ex of exits) {
    if (!Number.isFinite(ex.x) || !Number.isFinite(ex.z)) continue;
    const d = Math.hypot(x - ex.x, z - ex.z);
    if (d < bestDist) {
      bestDist = d;
      bestExit = ex;
    }
  }

  if (!bestExit || bestDist > SUBWAY_EXIT_RADIUS_M) return null;
  const proximity = safeClamp(0.35 + 0.65 * (1 - bestDist / SUBWAY_EXIT_RADIUS_M), 0.35, 1, 0.5);
  return { exit: bestExit, distance: bestDist, proximity };
}

/**
 * Enforces the 25-second cooldown for Line 6 subway exit arrival chimes.
 */
export class SubwayChimeScheduler {
  #cooldownS = 0;

  get cooldownS(): number {
    return this.#cooldownS;
  }

  /**
   * Advances cooldown by `dt` and returns `nearby` if a chime should trigger now, else `null`.
   */
  update(nearby: NearbySubwayExit | null, dt: number, allowTrigger = true): NearbySubwayExit | null {
    const safeDt = safeClamp(dt, 0, 10, 0);
    this.#cooldownS = Math.max(0, this.#cooldownS - safeDt);

    if (!allowTrigger || !nearby || this.#cooldownS > 0) {
      return null;
    }

    this.#cooldownS = SUBWAY_CHIME_COOLDOWN_S;
    return nearby;
  }

  reset(): void {
    this.#cooldownS = 0;
  }
}

/**
 * Returns true when `clockMinutes` lies in the night busking window 18:30..23:30 (inclusive).
 */
export function isBuskingTime(clockMinutes: number): boolean {
  if (typeof clockMinutes !== 'number' || !Number.isFinite(clockMinutes)) return false;
  const norm = ((clockMinutes % 1440) + 1440) % 1440;
  return norm >= BUSKING_START_MINUTES && norm <= BUSKING_END_MINUTES;
}

export interface NearbyBuskingSpot {
  readonly spot: BuskingSpotAnchor;
  readonly distance: number;
  /** 0..1 smooth distance attenuation within 38m. */
  readonly proximity: number;
}

/**
 * Finds the nearest night busking spot within `BUSKING_RADIUS_M` (38m).
 */
export function findNearestBuskingSpot(
  x: number,
  z: number,
  spots: readonly BuskingSpotAnchor[] = BUSKING_SPOTS,
): NearbyBuskingSpot | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  let bestSpot: BuskingSpotAnchor | null = null;
  let bestDist = Infinity;

  for (const spot of spots) {
    if (!Number.isFinite(spot.x) || !Number.isFinite(spot.z)) continue;
    const d = Math.hypot(x - spot.x, z - spot.z);
    if (d < bestDist) {
      bestDist = d;
      bestSpot = spot;
    }
  }

  if (!bestSpot || bestDist > BUSKING_RADIUS_M) return null;
  const linear = 1 - bestDist / BUSKING_RADIUS_M;
  const proximity = safeClamp(Math.pow(linear, 1.2), 0, 1, 0);
  if (proximity <= 0) return null;
  return { spot: bestSpot, distance: bestDist, proximity };
}

export interface DuckingInput {
  readonly weather: Weather | string | null | undefined;
  readonly rain: number;
  /** `radioState.now.station` (0 = off, 1..3 = active station). */
  readonly radioStation: number;
  /** `radioState.now.onPhone` (true when listening to radio via phone on foot). */
  readonly radioOnPhone: boolean;
  /** True when the player is currently inside a vehicle (where car radio plays when station !== 0). */
  readonly inVehicle: boolean;
  /** True when the game is paused or on a non-playing menu screen. */
  readonly paused: boolean;
  /** 0 outdoors .. 1 deep indoors. */
  readonly indoorShut: number;
}

export interface DuckingState {
  readonly isRaining: boolean;
  readonly isRadioActive: boolean;
  readonly isPaused: boolean;
  readonly isIndoor: boolean;
  /** Master campus ambience duck multiplier (0..1) applied to clock & subway chimes. */
  readonly ambienceGain: number;
  /** Night busking acoustic guitar duck multiplier (0..1). */
  readonly buskingGain: number;
  /** Low-pass cutoff frequency (Hz) for smooth indoor/radio muffling. */
  readonly lowpassHz: number;
  /** Whether new chime triggers should fire this frame. */
  readonly allowTriggers: boolean;
  /** Whether night busking guitar arpeggio should play this frame. */
  readonly allowBusking: boolean;
  readonly reason: DuckingReason;
}

/**
 * Computes immediate, finite-safe auto-ducking levels across car/phone radio,
 * rain, pause, and indoor enclosure.
 *
 * Mirrors `src/audio/score.ts` `moodOf()`: radio is audibly playing when
 * `radioStation !== 0 && (inVehicle || radioOnPhone)`.
 */
export function computeDuckingState(input: DuckingInput): DuckingState {
  const rain = safeClamp(input.rain, 0, 1, 0);
  const indoorShut = safeClamp(input.indoorShut, 0, 1, 0);
  const station = safeFinite(input.radioStation, 0);

  const isPaused = Boolean(input.paused);
  const isRaining = input.weather === 'rain' || rain > 0.35;
  const isRadioActive = station !== 0 && (Boolean(input.inVehicle) || Boolean(input.radioOnPhone));
  const isIndoor = indoorShut > 0.05;

  let ambienceGain = 1;
  let buskingGain = 1;
  let lowpassHz = 18000;
  let reason: DuckingReason = 'none';

  if (isPaused) {
    ambienceGain = 0;
    buskingGain = 0;
    lowpassHz = 600;
    reason = 'paused';
  } else {
    if (isIndoor) {
      const indoorFactor = safeClamp(1 - 0.88 * indoorShut, 0.08, 1, 0.12);
      ambienceGain *= indoorFactor;
      buskingGain *= safeClamp(1 - 2.5 * indoorShut, 0, 1, 0);
      lowpassHz = Math.min(lowpassHz, safeClamp(18000 * Math.pow(520 / 18000, indoorShut), 480, 18000, 520));
      reason = 'indoor';
    }
    if (isRadioActive) {
      ambienceGain *= 0.25;
      buskingGain = 0;
      lowpassHz = Math.min(lowpassHz, 2200);
      if (reason === 'none') reason = 'radio';
    }
    if (isRaining) {
      ambienceGain *= safeClamp(1 - 0.25 * Math.max(0.5, rain), 0.65, 1, 0.75);
      buskingGain = 0;
      if (reason === 'none') reason = 'rain';
    }
  }

  return {
    isRaining,
    isRadioActive,
    isPaused,
    isIndoor,
    ambienceGain: safeClamp(ambienceGain, 0, 1, 0),
    buskingGain: safeClamp(buskingGain, 0, 1, 0),
    lowpassHz: safeClamp(lowpassHz, 420, 18000, 18000),
    allowTriggers: !isPaused,
    allowBusking: !isPaused && !isRaining && !isRadioActive && indoorShut < 0.4,
    reason,
  };
}
