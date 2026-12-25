/**
 * Placements and pure rules of the independent GameModule 'water_craft': the seven water and fountain outlines of world.json.
 *
 * The outlines themselves are read from the world at start-up by id, so they always match the map. 중앙광장 has no such outline: its
 * fountain belongs to 'campus_living_fx' and lies more than 100 m away from every site here.
 * Three more areas are called 육생비오톱, but they are parks (dry habitats) and hold no water.
 */
import type { EnvironmentPort } from '../../contracts/environment.ts';

export const MODULE_NAME = 'water_craft';
/** Ceiling for the whole module. It owns four meshes: stone, surface, falls, spray. */
export const MAX_DRAW_CALLS = 4;
/** Nothing is drawn beyond this horizontal distance from the camera to the middle of a site, metres. */
export const CULL_DISTANCE_M = 140;
/** Over the last metres before CULL_DISTANCE_M a site sinks into the ground and its water fades. */
export const CULL_FADE_M = 14;
/** A pool stands at least this deep at its shallow end, metres. */
export const SHALLOW_M = 0.07;

export type Style = 'granite' | 'black' | 'natural';
export type P2 = readonly [number, number];

export interface FallWall {
  /** Ends of the wall on the outline, world x and z. */ readonly from: P2; readonly to: P2;
  /** Lip above the highest pool in front of it, metres. */ readonly rise: number;
  readonly thickness: number;
  /** Curtains of water side by side. */ readonly curtains: number;
}
export interface WaterSite {
  /** id of the area in world.json */ readonly id: string;
  readonly label: string;
  /** Sites that can be in sight together. Their geometry is stored side by side. */ readonly cluster: string;
  readonly style: Style;
  /** Middle of the outline. */ readonly x: number; readonly z: number;
  /** Highest step between two pools, metres. It also limits how deep somebody wades. */ readonly step: number;
  /** 0..1 height of the waves */ readonly waves: number;
  readonly wall?: FallWall;
  /** Dome of water, and thin jets around it that bend inwards. */ readonly fountain?: { readonly radius: number; readonly height: number; readonly jets: number };
  readonly lilies?: number;
  readonly reeds?: number;
}

export const SITES: readonly WaterSite[] = [
  { id: '786079695', label: '인촌기념관 앞 분수 연못 (남)', cluster: 'inchon', style: 'granite', x: -267.89, z: -128.15, step: 0.56, waves: 0.8, fountain: { radius: 1.05, height: 1.75, jets: 10 } },
  { id: '786079696', label: '인촌기념관 앞 분수 연못 (북)', cluster: 'inchon', style: 'granite', x: -258.39, z: -138.32, step: 0.56, waves: 0.8, fountain: { radius: 1.05, height: 1.75, jets: 10 } },
  { id: '786079697', label: '인촌기념관 옆 계류', cluster: 'inchon', style: 'natural', x: -247.56, z: -153.35, step: 0.56, waves: 0.75 },
  { id: '786081236', label: '경영대학 인공폭포', cluster: 'business', style: 'granite', x: 26.36, z: -238.32, step: 0.42, waves: 1, wall: { from: [23.09, -226.94], to: [15.54, -233.42], rise: 2.5, thickness: 0.62, curtains: 3 } },
  { id: '786081237', label: '검은벽 인공폭포', cluster: 'black_wall', style: 'black', x: -544.84, z: 357.35, step: 0.6, waves: 1, wall: { from: [-548.21, 355.86], to: [-527.3, 345.07], rise: 2, thickness: 0.6, curtains: 6 } },
  { id: '802936071', label: '고려대학교 육생비오톱', cluster: 'mirae', style: 'natural', x: -56.88, z: 79.64, step: 0.6, waves: 0.32, lilies: 64, reeds: 10 },
  { id: '803623179', label: 'SK미래관 옆 분수', cluster: 'mirae', style: 'granite', x: -108.05, z: 115.77, step: 0.45, waves: 0.8, fountain: { radius: 0.5, height: 0.85, jets: 0 } },
];

// ---- numbers

/** The value itself when it is a finite number, otherwise the fallback. */
export const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
export const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);
export const smooth01 = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Deterministic [0, 1) from an integer. */
export function hashUnit(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
/** Horizontal distance only: the height of the camera does not count. */
export const inReach = (x: number, z: number, cameraX: number, cameraZ: number): boolean => Math.hypot(x - cameraX, z - cameraZ) < CULL_DISTANCE_M;

// ---- sky

type Rgb = [number, number, number];
/** What the water returns, linear. */
export interface WaterLight {
  /** 0..1 */ night: number;
  /** 0..1 strength of the rings from falling drops */ rain: number;
  readonly zenith: Rgb; readonly horizon: Rgb;
  /** colour of the glitter: sun by day, lamps at night */ readonly sun: Rgb;
  /** light on white water */ readonly foam: Rgb;
  /** unit vector */ readonly towards: Rgb;
}
export const createWaterLight = (): WaterLight => ({ night: 0, rain: 0, zenith: [0, 0, 0], horizon: [0, 0, 0], sun: [0, 0, 0], foam: [0, 0, 0], towards: [0, 1, 0] });

/** Rain that rings the water: a storm counts in full, and announced rain shows its first drops before the ramp has risen. */
export function rainStrength(env: Pick<EnvironmentPort, 'rain' | 'weather'>): number {
  const kind = env.weather as string;
  return kind === 'storm' ? 1 : Math.max(kind === 'rain' ? 0.35 : 0, clamp01(finite(env.rain, 0)));
}

const CLEAR = { zenith: [0.12, 0.34, 0.55], horizon: [0.42, 0.66, 0.74] }, GREY = { zenith: [0.3, 0.34, 0.38], horizon: [0.46, 0.5, 0.53] };
const LOW = { zenith: [0.3, 0.27, 0.38], horizon: [1, 0.46, 0.17] }, DARK = { zenith: [0.006, 0.011, 0.024], horizon: [0.15, 0.078, 0.03] };

/** Clear turquoise and blue by day, warm at a low sun, light of the lamps at night, grey in rain. */
export function readWaterLight(env: Pick<EnvironmentPort, 'night' | 'rain' | 'weather' | 'sunDirection'>, out: WaterLight): WaterLight {
  const night = out.night = clamp01(finite(env.night, 0)), rain = out.rain = rainStrength(env), kind = env.weather as string;
  const d = env.sunDirection, x = finite(d?.x, 0), y = finite(d?.y, 1), z = finite(d?.z, 0), n = Math.hypot(x, y, z);
  const cover = Math.max(rain, kind === 'cloudy' ? 0.6 : 0), up = n > 1e-6 ? y / n : 1, low = (1 - smooth01(0.1, 0.42, up)) * (1 - 0.75 * cover);
  if (n > 1e-6 && up > 0.02) { out.towards[0] = x / n; out.towards[1] = up; out.towards[2] = z / n; }
  // Below the horizon the glitter comes from lamps along the paths.
  else { out.towards[0] = 0.48; out.towards[1] = 0.36; out.towards[2] = 0.8; }
  const sunny = (1 - cover) * (1 - night), noon: Rgb = [3.2, 2.9, 2.4], dusk: Rgb = [3.4, 1.7, 0.62], lamp: Rgb = [0.62, 0.36, 0.13];
  const day: Rgb = [0.8, 0.88, 0.92], evening: Rgb = [0.88, 0.6, 0.42], dark: Rgb = [0.17, 0.125, 0.085];
  for (let i = 0; i < 3; i++) {
    const blend = (k: 'zenith' | 'horizon'): number => {
      const dry = CLEAR[k][i] + (GREY[k][i] - CLEAR[k][i]) * cover, lit = dry + (LOW[k][i] - dry) * low;
      return lit + (DARK[k][i] - lit) * night;
    };
    out.zenith[i] = blend('zenith');
    out.horizon[i] = blend('horizon');
    out.sun[i] = (noon[i] + (dusk[i] - noon[i]) * low) * sunny + lamp[i] * night;
    const bright = (day[i] + (evening[i] - day[i]) * low) * (1 - 0.35 * cover);
    out.foam[i] = bright + (dark[i] - bright) * night;
  }
  return out;
}
