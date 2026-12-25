/** Rubber on the road: a ring of flat pieces that lie on the ground behind the rear tyres and fade. */
import { Matrix4, Vector3 } from 'three/webgpu';
import type { CardBatch } from './batch.ts';
import { CULL_DISTANCE_M, MARK_FADE_S, MARK_LIFT_M, MAX_MARKS as N, clamp01, smooth01 } from './config.ts';
import type { RoadPoint } from './sense.ts';

/** Length of a piece, metres: short in a slow bend, longer at speed, so that the ring holds about three seconds of both tyres up to 20 m/s. */
export const pieceLength = (speed: number): number => Math.min(1.25, Math.max(0.35, speed * 0.062));
/** Pieces one tyre may lay in one frame, for slow machines. */
const MOST_AT_ONCE = 8;
/** Places of the ring ahead of the newest piece over which old pieces thin out. */
const THIN = 12;

export interface TyrePoint extends RoadPoint { x: number; z: number }
/** End of the mark that a tyre is drawing. open: piece that still grows with the tyre, or -1. */
interface Head { on: boolean; open: number; x: number; y: number; z: number; opacity: number }
const head = (): Head => ({ on: false, open: -1, x: 0, y: 0, z: 0, opacity: 0 });

export const markFade = (ageS: number): number => 1 - smooth01(0, 1, ageS / MARK_FADE_S);

export class SkidMarks {
  /** Pieces laid since the last reset. */ laid = 0;
  private readonly batch: CardBatch;
  private readonly noise: () => number;
  private readonly heads: readonly Head[] = [head(), head()];
  /** Start xyz and end xyz of every piece on the ground, metres. */ private readonly line = new Float64Array(N * 6);
  private readonly normal = new Float32Array(N * 3);
  private readonly width = new Float32Array(N);
  /** Opacity at the start and at the end. */ private readonly ends = new Float32Array(N * 2);
  private readonly seed = new Float32Array(N);
  /** seconds; MARK_FADE_S and above is a free place */ private readonly age = new Float32Array(N).fill(MARK_FADE_S);
  private next = 0;
  private readonly m = new Matrix4();
  private readonly along = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();

  constructor(batch: CardBatch, noise: () => number) {
    this.batch = batch;
    this.noise = noise;
  }

  get active(): number {
    let n = 0;
    for (let i = 0; i < N; i++) if (this.age[i] < MARK_FADE_S) n++;
    return n;
  }

  /** The tyre rolls again or left the road: the mark runs out and the next one starts anew. */
  lift(tyre: number): void {
    const h = this.heads[tyre];
    if (h.on && h.open >= 0) this.ends[h.open * 2 + 1] = 0;
    h.on = false;
    h.open = -1;
  }

  /** Draws on to where the tyre is now. reach: farther than this in one frame is a jump, metres. road: ground between the two places. */
  lay(tyre: number, p: Readonly<TyrePoint>, opacity: number, width: number, speed: number, reach: number, road: (x: number, z: number, nearY: number) => RoadPoint | null): void {
    if (!Number.isFinite(p.x + p.y + p.z + p.nx + p.ny + p.nz + opacity + width + speed + reach)) { this.lift(tyre); return; }
    const h = this.heads[tyre], step = pieceLength(speed), far = Math.hypot(p.x - h.x, p.z - h.z);
    if (h.on && far > reach) this.lift(tyre);
    if (!h.on) { h.on = true; h.open = -1; h.x = p.x; h.y = p.y; h.z = p.z; h.opacity = 0; return; }
    if (far < 0.02) return;
    const parts = Math.min(MOST_AT_ONCE, Math.ceil(far / (step * 1.5))), { x, y, z } = h;
    for (let k = 1; k < parts; k++) {
      const t = k / parts, px = x + (p.x - x) * t, pz = z + (p.z - z) * t, g = road(px, pz, y + (p.y - y) * t);
      if (!g) { this.lift(tyre); h.on = true; h.x = p.x; h.y = p.y; h.z = p.z; h.opacity = 0; return; }
      this.draw(h, px, g.y, pz, g.nx, g.ny, g.nz, opacity, width);
      this.close(h, opacity);
    }
    this.draw(h, p.x, p.y, p.z, p.nx, p.ny, p.nz, opacity, width);
    if (Math.hypot(p.x - h.x, p.z - h.z) >= step) this.close(h, opacity);
  }

  /** Stretches the open piece from the head to a point, or begins one. */
  private draw(h: Head, x: number, y: number, z: number, nx: number, ny: number, nz: number, opacity: number, width: number): void {
    if (h.open < 0) {
      const i = h.open = this.next;
      this.next = (i + 1) % N;
      // The oldest piece makes room. Should another tyre still draw on it, that tyre begins a new one.
      for (const o of this.heads) if (o !== h && o.open === i) o.open = -1;
      this.age[i] = 0;
      this.seed[i] = this.noise();
      this.laid++;
    }
    const i = h.open, l = i * 6;
    this.line[l] = h.x; this.line[l + 1] = h.y; this.line[l + 2] = h.z;
    this.line[l + 3] = x; this.line[l + 4] = y; this.line[l + 5] = z;
    this.normal[i * 3] = nx; this.normal[i * 3 + 1] = ny; this.normal[i * 3 + 2] = nz;
    this.ends[i * 2] = h.opacity; this.ends[i * 2 + 1] = opacity;
    this.width[i] = width;
  }

  private close(h: Head, opacity: number): void {
    const l = h.open * 6;
    h.x = this.line[l + 3]; h.y = this.line[l + 4]; h.z = this.line[l + 5];
    h.opacity = opacity;
    h.open = -1;
  }

  /** shown: false on foot, when the marks grow older unseen. */
  update(dt: number, shown: boolean, cameraX: number, cameraZ: number): void {
    const { batch, along, right, up } = this;
    batch.begin();
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= MARK_FADE_S) continue;
      this.age[i] += dt;
      const fade = markFade(this.age[i]), l = i * 6, x = (this.line[l] + this.line[l + 3]) / 2, y = (this.line[l + 1] + this.line[l + 4]) / 2, z = (this.line[l + 2] + this.line[l + 5]) / 2, away = Math.hypot(x - cameraX, z - cameraZ);
      if (!shown || !(fade > 0.004) || !(away < CULL_DISTANCE_M)) continue;
      along.set(this.line[l + 3] - this.line[l], this.line[l + 4] - this.line[l + 1], this.line[l + 5] - this.line[l + 2]);
      up.set(this.normal[i * 3], this.normal[i * 3 + 1], this.normal[i * 3 + 2]);
      if (!(right.crossVectors(along, up).lengthSq() > 1e-10)) continue;
      right.normalize();
      up.crossVectors(right, along).normalize();
      // The pieces overlap by two millimetres: enough to close a bend, too little to show as a dark line.
      along.multiplyScalar(1 + 0.002 / along.length());
      right.multiplyScalar(this.width[i]);
      this.m.makeBasis(right, along, up).setPosition(x, y + MARK_LIFT_M, z);
      // The pieces next in line to be replaced are thinned out first, so that none of them vanishes at a stroke.
      const k = fade * Math.min(1, ((i - this.next + N) % N + 1) / THIN) * (1 - smooth01(CULL_DISTANCE_M - 20, CULL_DISTANCE_M, away));
      batch.push(this.m, clamp01(this.ends[i * 2] * k), clamp01(this.ends[i * 2 + 1] * k), this.seed[i], 0);
    }
    batch.end();
  }

  reset(): void {
    this.age.fill(MARK_FADE_S);
    for (const h of this.heads) { h.on = false; h.open = -1; }
    this.next = this.laid = 0;
    this.batch.clear();
  }
}
