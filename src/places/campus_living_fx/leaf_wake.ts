/** Leaves that whirl up behind the player. Every leaf follows a closed curve over its age, so the picture does not depend on the frame rate. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { CardBatch } from './batch.ts';
import { GINKGO, MAPLE } from './materials.ts';
import { CULL_DISTANCE_M, MAX_WAKE_LEAVES as N, WAKE_LIFE_S, WAKE_MIN_SPEED, clamp01, smooth01, wakeRate } from './sites.ts';

const TAU = Math.PI * 2;
/** Leaves that may no longer be seen, because the player went inside or heavy rain set in, are gone this many times sooner. */
const HURRY = 8;
type Rgb = readonly [number, number, number];
/** Linear colours. */
const GINKGOS: readonly Rgb[] = [[0.86, 0.55, 0.04], [0.78, 0.45, 0.025], [0.9, 0.65, 0.1]];
const MAPLES: readonly Rgb[] = [[0.56, 0.035, 0.02], [0.66, 0.09, 0.02], [0.44, 0.02, 0.025], [0.72, 0.17, 0.03]];

/** Whoever stirs the leaves up. */
export interface Runner { x: number; y: number; z: number; vx: number; vz: number; vehicle: boolean }
/** Ground under a point for something at height nearY, or null where no leaf can lie: inside, in water, or far above or below. */
export type LeafGround = (x: number, z: number, nearY: number) => number | null;

/** Height of a leaf over its age, 0..1: thrown up quickly, then it settles slowly. */
export const liftCurve = (u: number): number => Math.sin(Math.PI * clamp01(u) ** 0.62);

export class LeafWake {
  private readonly batch: CardBatch;
  private readonly random: () => number;
  /** seconds; WAKE_LIFE_S and above is a free place */ private readonly age = new Float32Array(N).fill(WAKE_LIFE_S);
  // Start and end on the ground. Plan coordinates are kept in double precision.
  private readonly x = new Float64Array(N);
  private readonly z = new Float64Array(N);
  private readonly y0 = new Float32Array(N);
  private readonly y1 = new Float32Array(N);
  private readonly dx = new Float32Array(N);
  private readonly dz = new Float32Array(N);
  private readonly high = new Float32Array(N);
  private readonly orbit = new Float32Array(N);
  private readonly spin = new Float32Array(N);
  private readonly seed = new Float32Array(N);
  private debt = 0;
  private cursor = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly at = new Vector3();
  private readonly size = new Vector3();

  constructor(batch: CardBatch, random: () => number) {
    this.batch = batch;
    this.random = random;
  }

  /** Leaves in the air or just landed. */
  get active(): number {
    let n = 0;
    for (let i = 0; i < N; i++) if (this.age[i] < WAKE_LIFE_S) n++;
    return n;
  }

  /**
   * runner: null while nobody may stir leaves up. hurry: what still flies has to go now.
   * density: 0..1 share of leaves for weaker machines.
   */
  update(dt: number, runner: Readonly<Runner> | null, hurry: boolean, rain: number, density: number, cameraX: number, cameraZ: number, ground: LeafGround): void {
    for (let i = 0; i < N; i++) if (this.age[i] < WAKE_LIFE_S) this.age[i] += dt * (hurry ? HURRY : 1);
    const speed = runner ? Math.hypot(runner.vx, runner.vz) : 0, rate = runner && !hurry ? wakeRate(speed, runner.vehicle, rain) * density : 0;
    if (rate > 0 && runner) {
      this.debt = Math.min(12, this.debt + rate * dt);
      for (; this.debt >= 1; this.debt--) this.spawn(runner, speed, dt, ground);
    } else this.debt = 0;
    this.draw(cameraX, cameraZ);
  }

  private spawn(p: Readonly<Runner>, speed: number, dt: number, ground: LeafGround): void {
    const r = this.random, fx = p.vx / speed, fz = p.vz / speed, power = clamp01((speed - WAKE_MIN_SPEED) / (p.vehicle ? 14 : 5));
    // Behind the rear wheels of a vehicle, behind the heels of a runner, and anywhere on the way of this frame.
    const side = r() < 0.5 ? 1 : -1, back = (p.vehicle ? 1.3 + r() * 0.9 : 0.25 + r() * 0.4) + r() * Math.min(speed * dt, 4), off = side * (p.vehicle ? 0.45 + r() * 0.6 : 0.08 + r() * 0.35);
    const x = p.x - fx * back - fz * off, z = p.z - fz * back + fx * off, y = ground(x, z, p.y);
    if (y === null) return;
    let i = this.cursor;
    for (let k = 0; k < N && this.age[i] < WAKE_LIFE_S; k++) i = (i + 1) % N;
    if (this.age[i] < WAKE_LIFE_S) return;
    this.cursor = (i + 1) % N;
    // The wake drags leaves along a little and pushes them outwards.
    const along = (p.vehicle ? 1.4 + power * 3.4 : 0.5 + power) * (0.5 + r()), out = side * (p.vehicle ? 0.5 + power * 0.7 : 0.25 + power * 0.3) * (0.5 + r());
    let dx = fx * along - fz * out, dz = fz * along + fx * out, end = ground(x + dx, z + dz, y);
    if (end === null || Math.abs(end - y) > 0.8) { dx = dz = 0; end = y; }
    this.x[i] = x; this.z[i] = z;
    this.y0[i] = y; this.y1[i] = end;
    this.dx[i] = dx; this.dz[i] = dz;
    this.high[i] = (p.vehicle ? 0.7 + power * 1.1 : 0.45 + power * 0.65) * (0.45 + r() * 0.75);
    this.orbit[i] = (p.vehicle ? 0.4 + power * 0.45 : 0.25 + power * 0.25) * (0.5 + r() * 0.8);
    // Both sides of a wake turn against each other.
    this.spin[i] = side * (7 + r() * 5 + power * 3);
    this.seed[i] = r();
    this.age[i] = 0;
  }

  private draw(cameraX: number, cameraZ: number): void {
    const { batch } = this;
    batch.begin();
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= WAKE_LIFE_S) continue;
      const u = this.age[i] / WAKE_LIFE_S, seed = this.seed[i], swept = 1 - (1 - u) ** 2, turn = seed * TAU + this.spin[i] * swept, ring = this.orbit[i] * smooth01(0, 0.4, u) * (1 - 0.35 * u);
      const x = this.x[i] + this.dx[i] * swept + Math.cos(turn) * ring, z = this.z[i] + this.dz[i] * swept + Math.sin(turn) * ring;
      if (!(Math.hypot(x - cameraX, z - cameraZ) < CULL_DISTANCE_M)) continue;
      const y = this.y0[i] + (this.y1[i] - this.y0[i]) * swept + 0.03 + this.high[i] * liftCurve(u);
      // Tumbles in the air and comes to lie flat.
      const loose = 1 - smooth01(0.78, 1, u), flip = seed * 40 + this.age[i] * (5 + seed * 4);
      this.e.set(-Math.PI / 2 + Math.sin(flip) * 1.3 * loose, Math.cos(flip * 0.8) * 1.1 * loose, seed * 40 + turn);
      const maple = seed * 61 % 1 < 0.42, palette = maple ? MAPLES : GINKGOS, [r, g, b] = palette[Math.floor(seed * 977) % palette.length];
      const width = (maple ? 0.17 : 0.15) * (0.8 + (seed * 13 % 1) * 0.45) * smooth01(0, 0.05, u);
      this.m.compose(this.at.set(x, y, z), this.q.setFromEuler(this.e), this.size.set(width, width, width));
      batch.push(this.m, r, g, b, 0.97 * (1 - smooth01(0.88, 1, u)), maple ? MAPLE : GINKGO);
    }
    batch.end();
  }

  reset(): void {
    this.age.fill(WAKE_LIFE_S);
    this.debt = this.cursor = 0;
    this.batch.clear();
  }
}
