/** Steam over snack stalls and shop doors. A puff is a pure function of time, so nothing has to be stored between frames. */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { CardBatch } from './batch.ts';
import { PUFFS_PER_SITE, STEAM_SITES, clamp01, hashUnit, nearness, smooth01, steamOpacity, steamWarmth } from './sites.ts';
import type { Sky } from './sites.ts';

/** Height a puff gains before it is gone, metres. */
export const STEAM_RISE_M = 1.75;

export class Steam {
  /** stalls and restaurants that are drawn */ active = 0;
  private readonly batch: CardBatch;
  /** outlets, absolute metres */ private readonly y = new Float64Array(STEAM_SITES.length);
  private readonly m = new Matrix4();
  private readonly at = new Vector3();
  private readonly size = new Vector3();

  constructor(batch: CardBatch) { this.batch = batch; }

  /** Puts every outlet on the ground. */
  seat(groundY: (x: number, z: number) => number): void {
    STEAM_SITES.forEach((p, i) => { this.y[i] = groundY(p.x, p.z) + p.lift + p.height; });
  }

  update(timeS: number, sky: Sky, cameraX: number, cameraZ: number, facing: Quaternion): void {
    const { batch } = this, warm = steamWarmth(sky), opacity = steamOpacity(sky), light = 0.86 - 0.42 * sky.night;
    // White against the day, the colour of the shop lamps in the evening.
    const r = light * (1 + 0.62 * warm), g = light * (1 + 0.16 * warm), b = light * (1.03 - 0.36 * warm);
    const breeze = 0.16 + 0.12 * Math.sin(timeS * 0.31);
    this.active = 0;
    batch.begin();
    for (let i = 0; i < STEAM_SITES.length; i++) {
      const p = STEAM_SITES[i], near = nearness(p.x, p.z, cameraX, cameraZ);
      if (near <= 0) continue;
      this.active++;
      const outX = Math.sin(p.yaw), outZ = Math.cos(p.yaw), life = 3.6 + hashUnit(i * 71 + 5) * 0.9;
      for (let k = 0; k < PUFFS_PER_SITE; k++) {
        const clock = timeS / life + k / PUFFS_PER_SITE, turn = Math.floor(clock), u = clock - turn;
        const seed = hashUnit(i * 4099 + k * 131 + turn * 17), other = hashUnit(i * 911 + k * 37 + turn * 53);
        const sway = Math.sin(timeS * 0.9 + seed * 6.283 + u * 3) * 0.13 * u, lean = 0.42 * smooth01(0, 0.45, u) + (0.12 + breeze) * u * u;
        const side = (other - 0.5) * (p.kind === 'stall' ? 0.7 : 0.45) + sway;
        const width = (0.24 + 0.66 * Math.sqrt(u)) * (0.85 + 0.3 * seed);
        this.at.set(p.x + outX * lean + outZ * side, this.y[i] + STEAM_RISE_M * u ** 0.85, p.z + outZ * lean - outX * side);
        this.m.compose(this.at, facing, this.size.set(width, width * 1.15, 1));
        batch.push(this.m, r, g, b, opacity * near * smooth01(0, 0.14, u) * clamp01(1 - u) ** 1.25, seed);
      }
    }
    batch.end();
  }
}
