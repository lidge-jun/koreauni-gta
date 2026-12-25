import { uniform } from 'three/tsl';
import { Vector3 } from 'three/webgpu';
import type { EnvironmentPort } from '../../contracts/environment.ts';

/** Weather and time as shader inputs. This is the only file of the lane that reads EnvironmentPort. */
export function createSurroundings() {
  const night = uniform(0), wetness = uniform(0), rain = uniform(0), evening = uniform(0), seconds = uniform(0), sun = uniform(new Vector3(0, 1, 0));
  /** Strength of the ground lamps that light the walls at night, */
  const wash = uniform(1.15);
  return {
    night, wetness, rain, evening, seconds, sun, wash,
    update(port: EnvironmentPort, dt: number): void {
      // The host turns its one light into a moon from the opposite side once the sun is down.
      const d = port.sunDirection, day = d.y > -0.03;
      sun.value.set(day ? d.x : -d.x * 0.5, day ? Math.max(0.03, d.y) : 0.8, day ? d.z : -d.z * 0.5).normalize();
      night.value = port.night;
      wetness.value = port.wetness;
      rain.value = port.rain;
      seconds.value = (seconds.value + dt) % 3600;
      // Share of rooms in use: full until ten in the evening, falling to a few after two.
      const h = port.clockMinutes / 60, late = h >= 12 ? 0 : 1;
      // Photographs of the hall at night show most rooms dark.
      evening.value = late ? 0.06 : 0.42 - 0.3 * Math.min(1, Math.max(0, (h - 22) / 2));
    },
  };
}
export type Surroundings = ReturnType<typeof createSurroundings>;
