import type { Vec3 } from './math.ts';

export type Weather = 'clear' | 'cloudy' | 'rain';
export interface EnvironmentPort {
  /** Minutes since midnight, 0..1440. */ readonly clockMinutes: number;
  /** Unit vector towards the sun. */ readonly sunDirection: Readonly<Vec3>;
  /** 0 by day, 1 at night. Street lamps, windows and signs follow it. */ readonly night: number;
  readonly weather: Weather;
  /** 0..1 falling rain. */ readonly rain: number;
  /** 0..1 water on the ground; rises in rain and dries slowly. */ readonly wetness: number;
  /** Game minutes per real second. */ timeScale: number;
  setClock(minutes: number): void;
  setWeather(w: Weather, /** seconds */ transitionS?: number): void;
}
