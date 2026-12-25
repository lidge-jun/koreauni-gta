/** Smoke of the rear tyres. Every puff follows a closed curve over its age, so the picture does not depend on the frame rate. */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { CardBatch } from './batch.ts';
import { CULL_DISTANCE_M, MAX_SMOKE as N, SMOKE_LIFE_S, WET_SMOKE, clamp01, lerp, smooth01 } from './config.ts';

/** Share of its speed that a puff loses, 1/s. */
const DRAG = 2.1;
/** The camera flies through smoke behind the car. Puffs this near to it are clear, and full from the second distance on, metres. */
const NEAR_M = [1.1, 3.2] as const;

export class TyreSmoke {
  private readonly batch: CardBatch;
  private readonly noise: () => number;
  // Plan coordinates are kept in double precision.
  private readonly x = new Float64Array(N);
  private readonly y = new Float64Array(N);
  private readonly z = new Float64Array(N);
  private readonly vx = new Float32Array(N);
  private readonly vy = new Float32Array(N);
  private readonly vz = new Float32Array(N);
  /** seconds; a puff is gone when its age has reached its life */ private readonly age = new Float32Array(N);
  private readonly life = new Float32Array(N);
  private readonly wide = new Float32Array(N);
  private readonly thick = new Float32Array(N);
  private readonly wet = new Float32Array(N);
  private readonly seed = new Float32Array(N);
  private next = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly roll = new Quaternion();
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly ahead = new Vector3(0, 0, 1);

  constructor(batch: CardBatch, noise: () => number) {
    this.batch = batch;
    this.noise = noise;
  }

  get active(): number {
    let n = 0;
    for (let i = 0; i < N; i++) if (this.age[i] < this.life[i]) n++;
    return n;
  }

  /** power: 0..1 of the skid. scale: 1 for a car. wet: 0..1. vx, vz: speed of the vehicle, m/s. The oldest puff makes room. */
  spawn(x: number, y: number, z: number, vx: number, vz: number, power: number, scale: number, wet: number): void {
    if (!Number.isFinite(x + y + z + vx + vz + power + scale + wet)) return;
    const r = this.noise, i = this.next, spread = 0.55 + 0.5 * power;
    this.next = (i + 1) % N;
    this.x[i] = x + (r() - 0.5) * 0.16; this.y[i] = y; this.z[i] = z + (r() - 0.5) * 0.16;
    // The tyre drags the smoke along a little.
    this.vx[i] = vx * 0.15 + (r() - 0.5) * 2 * spread; this.vz[i] = vz * 0.15 + (r() - 0.5) * 2 * spread;
    // Spray falls back sooner than smoke, which is hot and rises.
    this.vy[i] = (0.75 + 0.6 * r()) * lerp(1, 0.55, wet);
    this.life[i] = lerp(SMOKE_LIFE_S[0], SMOKE_LIFE_S[1], r()) * lerp(1, 0.7, wet);
    this.wide[i] = (1.35 + 0.95 * r()) * (0.75 + 0.45 * power) * scale;
    this.thick[i] = (0.17 + 0.25 * power) * lerp(1, WET_SMOKE, wet);
    this.wet[i] = wet;
    this.seed[i] = r() * 0.999;
    this.age[i] = 0;
  }

  update(dt: number, light: number, cameraX: number, cameraY: number, cameraZ: number, facing: Quaternion): void {
    const { batch } = this;
    batch.begin();
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      const u = this.age[i] / this.life[i];
      if (u >= 1) continue;
      const seed = this.seed[i], gone = (1 - Math.exp(-DRAG * this.age[i])) / DRAG, width = this.wide[i] * (0.2 + 0.8 * (1 - (1 - u) ** 2.2));
      // The middle stands half a card above the road, so the road does not cut a hard line through the cloud.
      const x = this.x[i] + this.vx[i] * gone, y = this.y[i] + width * 0.4 + this.vy[i] * gone, z = this.z[i] + this.vz[i] * gone, away = Math.hypot(x - cameraX, z - cameraZ);
      if (!(away < CULL_DISTANCE_M)) continue;
      const opacity = this.thick[i] * smooth01(0, 0.1, u) * clamp01(1 - u) ** 1.5 * smooth01(NEAR_M[0], NEAR_M[1], Math.hypot(away, y - cameraY)) * (1 - smooth01(CULL_DISTANCE_M - 20, CULL_DISTANCE_M, away));
      if (!(opacity > 0.002)) continue;
      this.q.copy(facing).multiply(this.roll.setFromAxisAngle(this.ahead, (seed - 0.5) * (0.5 + 1.6 * u)));
      this.m.compose(this.at.set(x, y, z), this.q, this.size.set(width, width * 0.92, 1));
      batch.push(this.m, light * (0.92 + 0.12 * seed), this.wet[i], opacity, seed);
    }
    batch.end();
  }

  reset(): void {
    this.age.fill(0);
    this.life.fill(0);
    this.next = 0;
    this.batch.clear();
  }
}
