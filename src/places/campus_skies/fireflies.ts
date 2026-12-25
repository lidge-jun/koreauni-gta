/** Fireflies and moths at stone lanterns, street lamps and the edge of the woods. Every light is a pure function of time. */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { SkyBatch } from './batch.ts';
import { FIREFLY, MOTH } from './materials.ts';
import { CULL_DISTANCE_M, FLY_SITES, TAU, flyStrength, hashUnit, nearness } from './sites.ts';
import type { FlySite, Sky } from './sites.ts';

/** The ground around a site is read once, in the middle and on two rings. Between them it is interpolated, so that lights follow a slope. */
const SPOKES = 12, MARKS = 1 + SPOKES * 2;

export class LanternFireflies {
  /** sites that are drawn */ active = 0;
  private readonly batch: SkyBatch;
  /** ground, absolute metres: middle, inner ring, outer ring of each site */ private readonly y = new Float64Array(FLY_SITES.length * MARKS);
  private readonly m = new Matrix4();
  private cameraX = 0;
  private cameraZ = 0;
  private readonly q = new Quaternion();
  private readonly roll = new Quaternion();
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly ahead = new Vector3(0, 0, 1);

  constructor(batch: SkyBatch) { this.batch = batch; }

  seat(groundY: (x: number, z: number) => number): void {
    FLY_SITES.forEach((p, i) => {
      this.y[i * MARKS] = groundY(p.x, p.z);
      for (let k = 0; k < SPOKES * 2; k++) {
        const a = ((k % SPOKES) / SPOKES) * TAU, r = p.reach * (k < SPOKES ? 0.5 : 1);
        this.y[i * MARKS + 1 + k] = groundY(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r);
      }
    });
  }

  private groundAt(site: number, angle: number, r: number): number {
    const o = site * MARKS, w = ((((angle / TAU) % 1) + 1) % 1) * SPOKES, a = Math.floor(w) % SPOKES, b = (a + 1) % SPOKES, f = w - Math.floor(w), d = Math.min(2, (r / FLY_SITES[site].reach) * 2);
    const ring = (n: number): number => { const s = o + 1 + n * SPOKES; return this.y[s + a] + (this.y[s + b] - this.y[s + a]) * f; };
    const near = ring(0);
    return d < 1 ? this.y[o] + (near - this.y[o]) * d : near + (ring(1) - near) * (d - 1);
  }

  update(timeS: number, sky: Sky, cameraX: number, cameraZ: number, facing: Quaternion): void {
    const { batch } = this, strength = flyStrength(sky);
    this.active = 0;
    this.cameraX = cameraX;
    this.cameraZ = cameraZ;
    batch.begin();
    if (strength > 0) for (let i = 0; i < FLY_SITES.length; i++) {
      const p = FLY_SITES[i];
      // Skips whole sites. near() then judges the distance of every single light.
      if (!(Math.hypot(p.x - cameraX, p.z - cameraZ) < CULL_DISTANCE_M)) continue;
      this.active++;
      for (let k = 0; k < p.fireflies; k++) this.firefly(p, i, i * 389 + k * 53, timeS, strength, facing);
      for (let k = 0; k < p.moths; k++) this.moth(p, i, i * 613 + k * 97 + 7, timeS, strength, facing);
    }
    batch.end();
  }

  /** 0..1 for the light that was placed last */
  private near(): number { return nearness(this.at.x, this.at.z, this.cameraX, this.cameraZ); }

  /** Wanders slowly and pulses once in two to four seconds. */
  private firefly(p: FlySite, site: number, id: number, t: number, opacity: number, facing: Quaternion): void {
    const a = hashUnit(id), b = hashUnit(id + 1), c = hashUnit(id + 2), w = a * TAU;
    const angle = w + t * (0.1 + 0.12 * b) * (c < 0.5 ? 1 : -1) + 0.8 * Math.sin(t * (0.21 + 0.1 * c) + b * TAU);
    const r = p.inner + (p.reach - p.inner) * (0.5 + 0.32 * Math.sin(t * (0.17 + 0.09 * a) + c * TAU) + 0.18 * Math.sin(t * 0.61 + w));
    const h = p.low + (p.high - p.low) * (0.5 + 0.36 * Math.sin(t * (0.23 + 0.12 * c) + w) + 0.14 * Math.sin(t * 0.83 + b * TAU));
    const pulse = 0.1 + 0.9 * (0.5 + 0.5 * Math.sin((t * TAU) / (2.2 + 1.8 * b) + a * 40)) ** 2.4, width = 0.3 + 0.12 * b;
    this.m.compose(this.at.set(p.x + Math.sin(angle) * r, this.groundAt(site, angle, r) + h, p.z + Math.cos(angle) * r), facing, this.size.set(width, width, width));
    // Warm gold at the lanterns, a touch greener under the trees.
    const forest = p.kind === 'forest';
    this.batch.push(this.m, forest ? 1.75 : 2.1, forest ? 1.5 : 1.28, forest ? 0.26 : 0.3, opacity * pulse * this.near(), FIREFLY, 0, 0, 0);
  }

  /** Circles the light in uneven loops. */
  private moth(p: FlySite, site: number, id: number, t: number, opacity: number, facing: Quaternion): void {
    const a = hashUnit(id), b = hashUnit(id + 1), w = a * TAU, way = b < 0.5 ? 1 : -1, angle = w + way * (t * (1.5 + b) + 0.7 * Math.sin(t * 2.3 + w));
    const r = 0.8 + 0.18 * Math.sin(t * 1.7 + b * TAU) + 0.08 * Math.sin(t * 5.1 + w), h = p.light + 0.24 * Math.sin(t * 2.1 + w) + 0.09 * Math.sin(t * 6.7 + b * TAU);
    const size = 0.1 + 0.035 * b;
    this.q.copy(facing).multiply(this.roll.setFromAxisAngle(this.ahead, 0.6 * Math.sin(t * 1.9 + w) + way * 0.4));
    // The light sits at the same height all around, whatever the ground does.
    this.m.compose(this.at.set(p.x + Math.sin(angle) * r, this.y[site * MARKS] + h, p.z + Math.cos(angle) * r), this.q, this.size.set(size, size, size));
    this.batch.push(this.m, 1.05, 0.82, 0.52, opacity * 0.85 * this.near(), MOTH, ((t * (8 + 2 * a)) % 1) * TAU, 0, 0);
  }
}
