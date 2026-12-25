/**
 * Independent GameModule 'weather_life': rain puddles, drifting petals and mist, umbrella stands, and a short notice when the weather turns.
 * Register right after 'nightCampus' in src/app/modules.ts (patches/w8_weather_life_wiring.patch). It has to stand behind 'gameplay', which
 * writes the notices of the HUD that this module adds to.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { WeatherLifeSystem } from './system.ts';

export interface WeatherLifeModule extends GameModule {
  readonly system: WeatherLifeSystem | null;
}

export function createWeatherLife(s: Services): WeatherLifeModule {
  let system: WeatherLifeSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new WeatherLifeSystem(s); },
    tick: { resolve({ tick, dt }) { system?.tick(tick, dt); } },
    frame: { animate({ frameDt }) { system?.update(frameDt); } },
    reset() { system?.reset(); },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createWeatherLife(s);
