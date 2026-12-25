/** Flocks on closed courses. Every bird is a pure function of time, so the picture depends neither on the frame rate nor on earlier frames. */
import { Matrix4, Vector3 } from 'three/webgpu';
import type { SkyBatch } from './batch.ts';
import { MAGPIE, PIGEON } from './materials.ts';
import { MAX_BIRDS, ORBITS, TAU, birdPresence, clamp01, hashUnit, nearness, smooth01 } from './sites.ts';
import type { Orbit, Sky } from './sites.ts';

const G = 9.81, STEPS = 512, GROUND_SAMPLES = 96, HARMONICS = 3;
/** Birds are drawn a little larger than life, so that wings can still be made out from the ground. */
export const BIRD_SCALE = 1.6;
/** Steepest bank, radians */
const MAX_BANK = 0.75;

/** Closed course: place, direction and curvature over the distance flown, and the smoothed height of the ground below. */
export class Course {
  readonly orbit: Orbit;
  /** metres */ readonly length: number;
  /** Parameter of the curve at equal distances. */ private readonly t = new Float64Array(STEPS + 1);
  /** mean, then cosine and sine of each harmonic */ private readonly ground = new Float64Array(1 + HARMONICS * 2);
  /** Result of the last at(): place, unit direction, curvature vector (1/m, towards the inside of the turn). */
  x = 0; z = 0; dirX = 0; dirZ = 1; bendX = 0; bendZ = 0;

  constructor(orbit: Orbit) {
    this.orbit = orbit;
    const { a, b, shape } = orbit, fine = STEPS * 4, sum = new Float64Array(fine + 1);
    const speed = (t: number): number => Math.hypot(a * Math.sin(t), shape === 'eight' ? 2 * b * Math.cos(2 * t) : b * Math.cos(t));
    for (let i = 1; i <= fine; i++) sum[i] = sum[i - 1] + (speed(((i - 0.5) / fine) * TAU) * TAU) / fine;
    this.length = sum[fine];
    for (let i = 0, k = 0; i <= STEPS; i++) {
      const want = (i / STEPS) * this.length;
      while (k < fine - 1 && sum[k + 1] < want) k++;
      this.t[i] = ((k + clamp01((want - sum[k]) / (sum[k + 1] - sum[k]))) / fine) * TAU;
    }
  }

  /** s: metres along the course, any number. side: metres off it. */
  at(s: number, side: number): void {
    const { a, b, ux, uz, x, z, shape, turn } = this.orbit, w = ((((s / this.length) % 1) + 1) % 1) * STEPS, i = Math.min(STEPS - 1, Math.floor(w)), t = this.t[i] + (this.t[i + 1] - this.t[i]) * (w - i);
    const c = Math.cos(t), n = Math.sin(t), eight = shape === 'eight';
    const p = a * c, q = eight ? b * Math.sin(2 * t) : b * n, p1 = -a * n, q1 = eight ? 2 * b * Math.cos(2 * t) : b * c, p2 = -a * c, q2 = eight ? -4 * b * Math.sin(2 * t) : -b * n;
    const v = Math.hypot(p1, q1), bend = (p1 * q2 - q1 * p2) / v ** 3, tx = (ux * p1 - uz * q1) / v, tz = (uz * p1 + ux * q1) / v;
    // (-tz, tx) points to the side the curve bends to when bend is positive.
    this.x = x + ux * p - uz * q - tz * side;
    this.z = z + uz * p + ux * q + tx * side;
    this.dirX = tx * turn; this.dirZ = tz * turn;
    this.bendX = -tz * bend; this.bendZ = tx * bend;
  }

  /** Reads the ground below the course and keeps its slow changes only, so that no bird jumps over a wall or a step. */
  seat(groundY: (x: number, z: number) => number): void {
    this.ground.fill(0);
    for (let i = 0; i < GROUND_SAMPLES; i++) {
      this.at((i / GROUND_SAMPLES) * this.length, 0);
      const y = groundY(this.x, this.z), w = (i / GROUND_SAMPLES) * TAU;
      this.ground[0] += y / GROUND_SAMPLES;
      for (let k = 1; k <= HARMONICS; k++) {
        this.ground[k * 2 - 1] += (2 * y * Math.cos(k * w)) / GROUND_SAMPLES;
        this.ground[k * 2] += (2 * y * Math.sin(k * w)) / GROUND_SAMPLES;
      }
    }
  }
  floorY(s: number): number {
    const w = (s / this.length) * TAU;
    let y = this.ground[0];
    for (let k = 1; k <= HARMONICS; k++) y += this.ground[k * 2 - 1] * Math.cos(k * w) + this.ground[k * 2] * Math.sin(k * w);
    return y;
  }
}

interface Bird {
  readonly course: number;
  /** place in the flock, metres */ readonly along: number; readonly side: number; readonly up: number;
  /** 0..1 */ readonly seed: number;
  /** leaves when the share of birds falls below this */ readonly leaves: number;
}

const BIRDS: readonly Bird[] = ORBITS.flatMap((o, course) => Array.from({ length: o.count }, (_, i): Bird => {
  const h = (k: number): number => hashUnit(course * 7919 + i * 131 + k * 17);
  // A loose, staggered band: neighbours keep about three metres along the course and lie on different sides and heights.
  return { course, along: (i - (o.count - 1) / 2) * 3.1 + (h(1) - 0.5) * 1.2, side: ((i % 3) - 1) * 3.4 + (h(2) - 0.5) * 1.6, up: (((i * 2) % 5) - 2) * 1.8 + (h(3) - 0.5) * 0.9, seed: h(4), leaves: 0.04 + (0.92 * ((i * 7 + course * 3) % 10)) / 10 };
}));

export class SoaringBirds {
  readonly courses: readonly Course[] = ORBITS.map((o) => new Course(o));
  private readonly batch: SkyBatch;
  private readonly m = new Matrix4();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly ahead = new Vector3();
  private readonly level = new Vector3();

  constructor(batch: SkyBatch) { this.batch = batch; }

  seat(groundY: (x: number, z: number) => number): void { for (const c of this.courses) c.seat(groundY); }

  update(timeS: number, sky: Sky, cameraX: number, cameraZ: number): void {
    const { batch } = this, presence = birdPresence(sky);
    batch.begin();
    if (presence > 0) for (let i = 0; i < MAX_BIRDS; i++) this.fly(BIRDS[i], timeS, presence, cameraX, cameraZ);
    batch.end();
  }

  private fly(b: Bird, timeS: number, presence: number, cameraX: number, cameraZ: number): void {
    const course = this.courses[b.course], o = course.orbit, here = clamp01((presence - b.leaves) / 0.04);
    if (here <= 0) return;
    // The flock breathes: birds overtake one another a little and trade height.
    const w = b.seed * TAU, s = o.turn * (timeS * o.speed + b.along + 0.8 * Math.sin(timeS * 0.23 + w));
    course.at(s, b.side + 0.7 * Math.sin(timeS * 0.31 + w * 3));
    const near = nearness(course.x, course.z, cameraX, cameraZ);
    if (near <= 0) return;
    const wave = timeS * 0.37 + w * 2, y = course.floorY(s) + o.height + b.up + 0.9 * Math.sin(wave);
    const climb = ((course.floorY(s + o.turn * 2) - course.floorY(s - o.turn * 2)) / 4) * o.speed + 0.9 * 0.37 * Math.cos(wave);
    this.ahead.set(course.dirX, climb / o.speed, course.dirZ).normalize();
    this.level.set(-course.dirZ, 0, course.dirX);
    // Leans into the turn as far as the turn needs.
    const bank = Math.max(-MAX_BANK, Math.min(MAX_BANK, Math.atan((o.speed ** 2 * (course.bendX * this.level.x + course.bendZ * this.level.z)) / G)));
    this.up.crossVectors(this.level, this.ahead).multiplyScalar(Math.cos(bank)).addScaledVector(this.level, Math.sin(bank));
    this.right.crossVectors(this.up, this.ahead).normalize();
    this.up.crossVectors(this.ahead, this.right);
    const size = BIRD_SCALE * (0.94 + 0.12 * b.seed) * smooth01(0, 1, near) * smooth01(0, 1, here);
    this.m.makeBasis(this.right, this.up, this.ahead).scale(this.level.set(size, size, size)).setPosition(course.x, y, course.z);
    // A few beats, then a glide. Magpies beat slower and glide more often.
    const magpie = o.species === 'magpie', rhythm = Math.sin(timeS * (magpie ? 1.25 : 0.8) + w * 5) + 0.5 * Math.sin(timeS * 0.47 + w * 7);
    const power = 0.06 + 0.94 * smooth01(magpie ? -0.35 : -0.75, magpie ? 0.1 : -0.35, rhythm), beat = (timeS * (magpie ? 4.1 : 5) * (0.94 + 0.12 * b.seed) + b.seed) % 1;
    const shade = 0.88 + 0.24 * b.seed;
    this.batch.push(this.m, shade, shade, shade, 1, beat * TAU, power, magpie ? MAGPIE : PIGEON, clamp01(1 - power + Math.abs(bank)));
  }
}
