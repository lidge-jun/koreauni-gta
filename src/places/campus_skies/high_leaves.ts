/**
 * Leaves high over the squares. They sink from 14 to 3 m in about half a minute while the wind carries them, and are gone long before they
 * reach the ground: the leaves around feet and wheels belong to 'campus_living_fx' and 'anam_atmosphere'.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { SkyBatch } from './batch.ts';
import { GINKGO, MAPLE } from './materials.ts';
import { LEAF_ZONES, MAX_HIGH_LEAVES as N, TAU, WIND_X, WIND_Z, hashUnit, leafStrength, nearness, smooth01 } from './sites.ts';
import type { LeafZone, Sky } from './sites.ts';

type Rgb = readonly [number, number, number];
/** Linear colours. */
const GINKGOS: readonly Rgb[] = [[0.86, 0.55, 0.04], [0.8, 0.47, 0.03], [0.9, 0.65, 0.1]];
const MAPLES: readonly Rgb[] = [[0.6, 0.045, 0.02], [0.7, 0.12, 0.02], [0.48, 0.025, 0.025], [0.76, 0.21, 0.03]];
/** Points of a flight where the ground is read. */
const MARKS = 8, TRIES = 10;
/** Free space on all sides of the way, for the curl and the rocking, metres. */
const SIDE = 1.7;
/** Heights of a flight without its swaying, metres. */
const TOP = 13.3, DROP = 9.6;

export interface LeafWorld {
  groundY(x: number, z: number): number;
  /** True where a flight may pass: no building below. */
  open(x: number, z: number): boolean;
}

export class HighLeaves {
  private readonly batch: SkyBatch;
  private readonly world: LeafWorld;
  /** flight that is stored for each leaf; NaN: none */ private readonly turn = new Float64Array(N).fill(NaN);
  private readonly ok = new Uint8Array(N);
  private readonly x = new Float64Array(N);
  private readonly z = new Float64Array(N);
  /** whole way of the wind, metres */ private readonly dx = new Float64Array(N);
  private readonly dz = new Float64Array(N);
  private readonly ground = new Float64Array(N * MARKS);
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly at = new Vector3();
  private readonly size = new Vector3();

  constructor(batch: SkyBatch, world: LeafWorld) {
    this.batch = batch;
    this.world = world;
  }

  /** density: 0..1 share of leaves for weaker machines. */
  update(timeS: number, sky: Sky, density: number, cameraX: number, cameraZ: number): void {
    const { batch } = this, strength = leafStrength(sky);
    batch.begin();
    if (strength > 0) for (let q = 0, i = 0; q < LEAF_ZONES.length; q++) {
      const zone = LEAF_ZONES[q], some = Math.round(zone.count * density), near = Math.hypot(zone.x - cameraX, zone.z - cameraZ) < 260;
      for (let k = 0; k < zone.count; k++, i++) if (near && k < some) this.draw(i, zone, timeS, strength, cameraX, cameraZ);
    }
    batch.end();
  }

  private draw(i: number, zone: LeafZone, timeS: number, strength: number, cameraX: number, cameraZ: number): void {
    const a = hashUnit(i * 71 + 3), b = hashUnit(i * 131 + 9), life = 24 + 12 * a, clock = timeS / life + hashUnit(i * 37 + 1), turn = Math.floor(clock), u = clock - turn;
    if (this.turn[i] !== turn) this.launch(i, zone, turn, life);
    if (!this.ok[i]) return;
    // Rocks from side to side like every falling leaf, and wanders in a wide, slow curl.
    const w = a * TAU, rock = timeS * (1.5 + 0.7 * b) + w, curl = timeS * 0.45 + b * TAU, sway = 0.45 * Math.sin(rock);
    const x = this.x[i] + this.dx[i] * u + 0.7 * Math.sin(curl) + WIND_Z * sway, z = this.z[i] + this.dz[i] * u + 0.7 * Math.cos(curl) - WIND_X * sway;
    const near = nearness(x, z, cameraX, cameraZ);
    if (near <= 0) return;
    const f = u * (MARKS - 1), k = Math.min(MARKS - 2, Math.floor(f)), g0 = this.ground[i * MARKS + k], g1 = this.ground[i * MARKS + k + 1];
    const y = g0 + (g1 - g0) * (f - k) + TOP - DROP * u - 0.14 * Math.cos(rock * 2);
    this.e.set(-Math.PI / 2 + 0.75 * Math.cos(rock) + 0.35 * Math.sin(timeS * 0.7 + w), w * 3 + timeS * (0.25 + 0.5 * b) * (b < 0.5 ? 1 : -1), 0.65 * Math.sin(rock + 0.6), 'YXZ');
    const maple = hashUnit(i * 977 + 5) >= zone.ginkgo, palette = maple ? MAPLES : GINKGOS, [r, g, c] = palette[Math.floor(b * 977) % palette.length], width = (maple ? 0.25 : 0.21) * (0.85 + 0.35 * a);
    this.m.compose(this.at.set(x, y, z), this.q.setFromEuler(this.e), this.size.set(width, width, width));
    this.batch.push(this.m, r, g, c, 0.97 * strength * near * smooth01(0, 0.05, u) * (1 - smooth01(0.93, 1, u)), maple ? MAPLE : GINKGO, 0, 0, 0);
  }

  /** Chooses the way of one flight: inside the zone and never over a building. Without such a way the leaf sits this flight out. */
  private launch(i: number, zone: LeafZone, turn: number, life: number): void {
    const { world, ground } = this;
    this.turn[i] = turn;
    this.ok[i] = 0;
    for (let n = 0; n < TRIES && !this.ok[i]; n++) {
      const h = (k: number): number => hashUnit(i * 7919 + turn * 104729 + n * 613 + k * 31), veer = (h(0) - 0.5) * 0.9, way = life * (0.32 + 0.3 * h(1)), c = Math.cos(veer), s = Math.sin(veer);
      const dx = (WIND_X * c - WIND_Z * s) * way, dz = (WIND_X * s + WIND_Z * c) * way, from = h(2) * TAU, r = zone.radius * Math.sqrt(h(3));
      const x = zone.x + Math.sin(from) * r - dx / 2, z = zone.z + Math.cos(from) * r - dz / 2;
      let free = true;
      for (let k = 0; k < MARKS && free; k++) {
        const u = k / (MARKS - 1), px = x + dx * u, pz = z + dz * u;
        free = world.open(px, pz) && world.open(px + SIDE, pz) && world.open(px - SIDE, pz) && world.open(px, pz + SIDE) && world.open(px, pz - SIDE);
        ground[i * MARKS + k] = world.groundY(px, pz);
      }
      if (!free) continue;
      this.x[i] = x; this.z[i] = z; this.dx[i] = dx; this.dz[i] = dz;
      this.ok[i] = 1;
    }
  }

  /** Forgets all flights, for example when the ground has changed. */
  reset(): void {
    this.turn.fill(NaN);
    this.ok.fill(0);
    this.batch.clear();
  }
}
