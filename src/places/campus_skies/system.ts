/** Runtime of 'campus_skies': reads the services, guards every number that comes in, and drives birds, lights and leaves. */
import { Group, Quaternion } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { SkyBatch } from './batch.ts';
import { SoaringBirds } from './birds.ts';
import { LanternFireflies } from './fireflies.ts';
import { createBird, createCard, createLeafCard } from './geometry.ts';
import { HighLeaves } from './high_leaves.ts';
import { createSkyMaterials } from './materials.ts';
import type { SkyMaterials } from './materials.ts';
import { MAX_BIRDS, MAX_FLIES, MAX_HIGH_LEAVES, MODULE_NAME, clamp01, finite, readSky } from './sites.ts';

export interface SkyStats {
  readonly visibleDrawCalls: number;
  readonly totalDrawCalls: number;
  readonly pointLights: number;
  readonly birds: number;
  readonly flies: number;
  readonly flySites: number;
  readonly leaves: number;
  readonly disposed: boolean;
}

export class CampusSkiesSystem {
  readonly root = new Group();
  readonly materials: SkyMaterials;
  readonly soaringBirds: SkyBatch;
  readonly lanternFireflies: SkyBatch;
  readonly highLeaves: SkyBatch;
  readonly flocks: SoaringBirds;

  private readonly s: Services;
  private readonly batches: readonly SkyBatch[];
  private readonly lights: LanternFireflies;
  private readonly leaves: HighLeaves;
  private readonly sky = { night: 0, rain: 0 };
  private readonly facing = new Quaternion();
  private timeS = 0;
  private disposed = false;

  constructor(s: Services) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.materials = createSkyMaterials();
    this.soaringBirds = new SkyBatch(this.root, 'soaring_birds', createBird(), this.materials.bird, MAX_BIRDS, 0);
    this.lanternFireflies = new SkyBatch(this.root, 'lantern_fireflies', createCard(), this.materials.fly, MAX_FLIES, 6);
    this.highLeaves = new SkyBatch(this.root, 'high_leaves', createLeafCard(), this.materials.leaf, MAX_HIGH_LEAVES, 4);
    this.batches = [this.soaringBirds, this.lanternFireflies, this.highLeaves];
    this.flocks = new SoaringBirds(this.soaringBirds);
    this.lights = new LanternFireflies(this.lanternFireflies);
    this.leaves = new HighLeaves(this.highLeaves, { groundY: this.groundY, open: (x, z) => this.s.world.buildingAt(x, z) === null });
    this.seat();
    s.scene.add(this.root);
    this.update(0);
  }

  /** 중앙광장 is a hole in the terrain. Until 'campus' has registered its floors, the terrain height stands in. */
  private readonly groundY = (x: number, z: number): number => finite(this.s.world.ground(x, z)?.y, finite(this.s.world.terrainHeight(x, z), 0));

  private seat(): void {
    this.flocks.seat(this.groundY);
    this.lights.seat(this.groundY);
    this.leaves.reset();
  }

  update(frameDt: number): void {
    if (this.disposed) return;
    const { camera, environment, quality } = this.s, { x, z } = camera.position, q = camera.quaternion, sun = environment.sunDirection;
    this.timeS += Math.min(0.25, Math.max(0, finite(frameDt, 0)));
    if (!Number.isFinite(x + z)) {
      // Without a camera there is no distance to judge.
      for (const b of this.batches) b.clear();
      this.root.visible = false;
      return;
    }
    if (Number.isFinite(q.x + q.y + q.z + q.w)) this.facing.copy(q);
    readSky(environment, this.sky);
    this.materials.update(this.sky.night, finite(sun?.x, NaN), finite(sun?.y, NaN), finite(sun?.z, NaN));
    this.flocks.update(this.timeS, this.sky, x, z);
    this.lights.update(this.timeS, this.sky, x, z, this.facing);
    this.leaves.update(this.timeS, this.sky, 0.5 + 0.5 * clamp01(finite(quality?.current?.propDensity, 1)), x, z);
    this.root.visible = this.batches.some((b) => b.mesh.visible);
  }

  // ---- inspection

  get isDisposed(): boolean { return this.disposed; }
  get visibleDrawCalls(): number { return this.root.visible ? this.batches.filter((b) => b.mesh.visible && b.mesh.count > 0).length : 0; }
  get stats(): SkyStats {
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLights++; });
    return {
      visibleDrawCalls: this.visibleDrawCalls, totalDrawCalls: this.batches.length, pointLights, birds: this.soaringBirds.mesh.count,
      flies: this.lanternFireflies.mesh.count, flySites: this.lights.active, leaves: this.highLeaves.mesh.count, disposed: this.disposed,
    };
  }

  reset(): void {
    if (this.disposed) return;
    this.timeS = 0;
    this.seat();
    this.update(0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const b of this.batches) b.dispose();
    this.materials.dispose();
    this.root.visible = false;
    this.root.removeFromParent();
  }
}
