import { uniform } from 'three/tsl';
import type { EnvironmentPort } from '../../contracts/environment.ts';

/** Time and weather as shader inputs. */
export function createSurroundings() {
  const night = uniform(0), wetness = uniform(0), seconds = uniform(0), /** share of lit rooms */ evening = uniform(0), /** strength of the lamps inside */ lamps = uniform(1), /** daylight at the windows */ day = uniform(1);
  return {
    night, wetness, seconds, evening, lamps, day,
    update(port: EnvironmentPort, dt: number): void {
      night.value = port.night; wetness.value = port.wetness; seconds.value = (seconds.value + dt) % 3600;
      const h = port.clockMinutes / 60, late = h >= 12 ? h : h + 24;
      // Libraries and lecture halls stay lit until late; after midnight only a few rooms do.
      evening.value = late < 22 ? 0.62 : late < 25 ? 0.62 - 0.16 * (late - 22) : 0.12;
      day.value = (1 - port.night) * (1 - 0.5 * port.rain);
      lamps.value = 0.72 + 0.28 * port.night;
    },
  };
}
export type Surroundings = ReturnType<typeof createSurroundings>;
