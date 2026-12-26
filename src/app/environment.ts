import type { EnvironmentPort, Weather } from '../contracts/environment.ts';
import type { GameModule } from '../contracts/loop.ts';

const LAT = 37.59 * Math.PI / 180;
/** Late October: low golden sun and a sunset near 17:50. */
const DECLINATION = -11.5 * Math.PI / 180;
const NOON = 12.27 * 60;
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Seconds that a change of weather takes unless told otherwise. */
const TRANSITION_S = 20;

/** Clock, sun position and wetness. The render lane reads this port and draws it. */
export function createEnvironment(): { port: EnvironmentPort; module: GameModule } {
  let clock = 17 * 60 + 10, scale = 1, weather: Weather = 'clear', rain = 0, rate = 0, wetness = 0;
  const sun = { x: 0, y: 1, z: 0 };
  const place = (): void => {
    const h = ((clock - NOON) / 1440) * Math.PI * 2, cd = Math.cos(DECLINATION), sd = Math.sin(DECLINATION);
    sun.x = -cd * Math.sin(h);
    sun.y = Math.sin(LAT) * sd + Math.cos(LAT) * cd * Math.cos(h);
    sun.z = Math.sin(LAT) * cd * Math.cos(h) - Math.cos(LAT) * sd;
  };
  place();
  const port: EnvironmentPort = {
    get clockMinutes() { return clock; },
    sunDirection: sun,
    get night() { return 1 - smooth(-0.12, 0.06, sun.y); },
    get weather() { return weather; },
    get rain() { return rain; },
    get wetness() { return wetness; },
    // Once the clock is no number it never is one again, and sun, lamps and shadows go with it. So the last good value stays.
    get timeScale() { return scale; },
    set timeScale(v) { if (Number.isFinite(v)) scale = v; },
    setClock(m) { if (!Number.isFinite(m)) return; clock = ((m % 1440) + 1440) % 1440; place(); },
    setWeather(w, transitionS = TRANSITION_S) {
      weather = w;
      if (transitionS <= 0) { rain = w === 'rain' ? 1 : 0; wetness = rain; rate = 0; } else rate = 1 / (Number.isFinite(transitionS) ? transitionS : TRANSITION_S);
    },
  };
  return {
    port,
    module: {
      name: 'environment', init: async () => {}, dispose() {},
      tick: {
        script({ dt }) {
          port.setClock(clock + dt * scale);
          const target = weather === 'rain' ? 1 : 0;
          if (rate > 0) rain += Math.sign(target - rain) * Math.min(Math.abs(target - rain), rate * dt);
          wetness = Math.min(1, Math.max(0, wetness + (rain > 0.05 ? rain / 25 : -1 / 180) * dt));
        },
      },
    },
  };
}
