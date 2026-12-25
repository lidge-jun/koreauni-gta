/** Water of the plaza fountain and of the lawn sprinklers. Drops fly on parabolas that follow from the time alone. */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { CardBatch } from './batch.ts';
import { DROP, MIST } from './materials.ts';
import { JET_RING_M, MIST_SITES, hashUnit, mistStrength, nearness, smooth01 } from './sites.ts';
import type { Sky } from './sites.ts';

const G = 9.81, TAU = Math.PI * 2;

export interface Jet {
  readonly site: number;
  /** nozzle from the middle of the site, metres */ readonly x: number; readonly z: number;
  /** m/s at full pressure */ readonly up: number; readonly outX: number; readonly outZ: number;
  readonly drops: number;
  /** drop width, metres */ readonly width: number;
  /** share by which the middle jet swells every seven seconds */ readonly swell: number;
}
const SPRAYS_FOUNTAIN = 10, SPRAYS_SPRINKLER = 4;

/** One tall jet in the middle, eight around it that bend inwards, and four fine fans on each lawn. */
export const JETS: readonly Jet[] = MIST_SITES.flatMap((p, site): Jet[] => {
  if (p.kind === 'fountain') return [
    { site, x: 0, z: 0, up: 5.7, outX: 0, outZ: 0, drops: 28, width: 0.075, swell: 0.16 },
    ...Array.from({ length: 8 }, (_, k): Jet => {
      const a = (k / 8) * TAU + 0.2, s = Math.sin(a), c = Math.cos(a);
      return { site, x: s * JET_RING_M, z: c * JET_RING_M, up: 4.5, outX: -s * 1.35, outZ: -c * 1.35, drops: 12, width: 0.06, swell: 0 };
    }),
  ];
  return Array.from({ length: 4 }, (_, k): Jet => {
    const a = (k / 4) * TAU + site;
    return { site, x: 0, z: 0, up: 3.3, outX: Math.sin(a) * 2.6, outZ: Math.cos(a) * 2.6, drops: 6, width: 0.04, swell: 0 };
  });
});
export const MAX_MIST = JETS.reduce((n, j) => n + j.drops, 0) + MIST_SITES.reduce((n, p) => n + (p.kind === 'fountain' ? SPRAYS_FOUNTAIN : SPRAYS_SPRINKLER), 0);

export class PlazaMist {
  /** fountains and sprinklers that are drawn */ active = 0;
  private readonly batch: CardBatch;
  private readonly y = new Float64Array(MIST_SITES.length);
  private readonly near = new Float64Array(MIST_SITES.length);
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly roll = new Quaternion();
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly ahead = new Vector3(0, 0, 1);

  constructor(batch: CardBatch) { this.batch = batch; }

  /** Puts every nozzle on the ground. */
  seat(groundY: (x: number, z: number, fallback: number) => number): void {
    MIST_SITES.forEach((p, i) => { this.y[i] = groundY(p.x, p.z, p.y); });
  }

  update(timeS: number, sky: Sky, cameraX: number, cameraZ: number, facing: Quaternion): void {
    const { batch } = this, strength = mistStrength(sky);
    this.active = 0;
    batch.begin();
    if (strength > 0) {
      MIST_SITES.forEach((p, i) => { if ((this.near[i] = nearness(p.x, p.z, cameraX, cameraZ)) > 0) this.active++; });
      if (this.active > 0) {
        this.right.set(1, 0, 0).applyQuaternion(facing);
        this.up.set(0, 1, 0).applyQuaternion(facing);
        const light = 1 - 0.6 * sky.night;
        this.drops(timeS, strength, light, facing);
        this.sprays(timeS, strength, light, facing);
      }
    }
    batch.end();
  }

  private drops(timeS: number, strength: number, light: number, facing: Quaternion): void {
    // Falling pressure lowers the jets before it thins them out.
    const pressure = 0.45 + 0.55 * strength;
    for (let j = 0; j < JETS.length; j++) {
      const jet = JETS[j], p = MIST_SITES[jet.site], near = this.near[jet.site];
      if (near <= 0) continue;
      const span = (2 * jet.up * pressure * (1 + jet.swell)) / G;
      for (let k = 0; k < jet.drops; k++) {
        const clock = timeS / span + k / jet.drops, turn = Math.floor(clock), t = (clock - turn) * span;
        const a = hashUnit(j * 977 + k * 61 + turn * 13), b = hashUnit(j * 389 + k * 29 + turn * 101);
        // Speed at the moment the drop left the nozzle.
        const vy0 = jet.up * pressure * (1 + jet.swell * Math.sin((TAU * (timeS - t)) / 7)) * (0.94 + 0.06 * a);
        const rise = vy0 * t - (G * t * t) / 2;
        if (rise < 0) continue;
        const vx = jet.outX * pressure + (a - 0.5) * 0.34, vz = jet.outZ * pressure + (b - 0.5) * 0.34, vy = vy0 - G * t;
        this.at.set(p.x + jet.x + vx * t, this.y[jet.site] + 0.03 + rise, p.z + jet.z + vz * t);
        // The streak lies along the way of the drop as the camera sees it.
        const sx = vx * this.right.x + vy * this.right.y + vz * this.right.z, sy = vx * this.up.x + vy * this.up.y + vz * this.up.z;
        this.q.copy(facing).multiply(this.roll.setFromAxisAngle(this.ahead, Math.atan2(-sx, sy)));
        this.m.compose(this.at, this.q, this.size.set(jet.width, jet.width * 1.3 + Math.hypot(sx, sy) * 0.055, 1));
        const glint = 0.5 + 0.5 * Math.sin(timeS * (17 + a * 9) + b * TAU), c = light * (0.82 + 0.6 * glint ** 6);
        this.batch.push(this.m, c * 0.93, c * 0.98, c * 1.03, near * strength * (0.5 + 0.3 * glint), DROP);
      }
    }
  }

  private sprays(timeS: number, strength: number, light: number, facing: Quaternion): void {
    MIST_SITES.forEach((p, i) => {
      if (this.near[i] <= 0) return;
      const fountain = p.kind === 'fountain', n = fountain ? SPRAYS_FOUNTAIN : SPRAYS_SPRINKLER, reach = fountain ? JET_RING_M : 1.3;
      for (let k = 0; k < n; k++) {
        const clock = timeS / 4.2 + k / n, turn = Math.floor(clock), u = clock - turn, seed = hashUnit(i * 613 + k * 47 + turn * 19);
        const a = seed * TAU, d = reach * (0.25 + 0.7 * hashUnit(k * 83 + turn * 7 + i)), w = (fountain ? 1.5 : 0.95) * (0.75 + 0.5 * u);
        this.at.set(p.x + Math.sin(a) * d + 0.35 * u, this.y[i] + w * 0.2 + 0.2 * u, p.z + Math.cos(a) * d + 0.2 * u);
        this.m.compose(this.at, facing, this.size.set(w * 1.25, w * 0.55, 1));
        this.batch.push(this.m, light * 0.86, light * 0.92, light * 0.97, 0.09 * this.near[i] * strength * smooth01(0, 0.25, u) * (1 - smooth01(0.5, 1, u)), MIST + seed * 0.999);
      }
    });
  }
}
