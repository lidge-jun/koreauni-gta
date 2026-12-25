/** Reads time, weather and place the way a radio host would talk about them. Pure functions. */

import type { Weather } from '../../contracts/environment.ts';
import { safeFinite } from '../campus_ambience/safe_audio.ts';

export type DayPart = 'morning' | 'lunch' | 'afternoon' | 'evening' | 'night';
export type Sky = 'clear' | 'cloudy' | 'rain';
export type ZoneId =
  | 'main_gate' | 'central_plaza' | 'main_hall' | 'chamsari'
  | 'anam_ogeori' | 'beophu' | 'hospital' | 'science';

export interface Zone {
  readonly id: ZoneId;
  readonly label: string;
  /** Middle line of the zone; both ends are equal for a round zone. World metres, x and z. */
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  /** metres around the middle line */
  readonly radius: number;
}

const round = (id: ZoneId, label: string, x: number, z: number, radius: number): Zone =>
  ({ id, label, from: [x, z], to: [x, z], radius });

/** Positions follow the buildings, streets and bus stops of public/data/world.json. */
export const ZONES: readonly Zone[] = [
  round('main_gate', '정문', 0, 0, 50),
  round('central_plaza', '중앙광장', -60, -45, 48),
  round('main_hall', '본관', -150, -132, 62),
  { id: 'chamsari', label: '참살이길', from: [-412, 330], to: [-412, 515], radius: 45 },
  round('anam_ogeori', '안암오거리', -412, 585, 62),
  { id: 'beophu', label: '법후', from: [100, -560], to: [-60, -470], radius: 72 },
  round('hospital', '안암병원', -685, 120, 135),
  { id: 'science', label: '이공계', from: [-690, 355], to: [-690, 625], radius: 130 },
];

/** Metres from a point to the middle line of a zone. */
export function distanceTo(zone: Zone, x: number, z: number): number {
  const ax = zone.from[0], az = zone.from[1];
  const dx = zone.to[0] - ax;
  const dz = zone.to[1] - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
  // Runs in every frame, and Math.hypot() would make an array.
  return Math.sqrt((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
}

/** The zone the point lies deepest in, or null between the zones. */
export function zoneAt(x: number, z: number): Zone | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  let best: Zone | null = null;
  let depth = 1;
  for (const zone of ZONES) {
    const d = distanceTo(zone, x, z) / zone.radius;
    if (d < depth) {
      depth = d;
      best = zone;
    }
  }
  return best;
}

/** Minutes since midnight, 0 up to 1440, for any number. */
export const clockOf = (minutes: number): number => ((safeFinite(minutes, 720) % 1440) + 1440) % 1440;

export function dayPartOf(minutes: number): DayPart {
  const m = clockOf(minutes);
  if (m < 6 * 60 || m >= 22 * 60) return 'night';
  if (m < 11 * 60) return 'morning';
  if (m < 14 * 60) return 'lunch';
  if (m < 18 * 60) return 'afternoon';
  return 'evening';
}

export function skyOf(weather: Weather | string | null | undefined, rain: number): Sky {
  if (weather === 'rain' || weather === 'storm' || safeFinite(rain, 0) > 0.35) return 'rain';
  return weather === 'cloudy' ? 'cloudy' : 'clear';
}

/** '오전 9시', '낮 12시', '자정' */
export function hourName(hour: number): string {
  const h = ((Math.floor(safeFinite(hour, 12)) % 24) + 24) % 24;
  if (h === 0) return '자정';
  if (h === 12) return '낮 12시';
  return h < 12 ? `오전 ${h}시` : `오후 ${h - 12}시`;
}
