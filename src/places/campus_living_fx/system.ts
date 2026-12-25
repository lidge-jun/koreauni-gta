/** Runtime of 'campus_living_fx': reads the services, guards every number that comes in, and drives steam, leaves and water. */
import { Group, Quaternion } from 'three/webgpu';
import type { EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { isIndoorPosition } from '../anam_atmosphere/config.ts';
import { CardBatch, createCard, createLeafCard } from './batch.ts';
import { LeafWake } from './leaf_wake.ts';
import type { Runner } from './leaf_wake.ts';
import { createLivingFxMaterials } from './materials.ts';
import type { LivingFxMaterials } from './materials.ts';
import { MAX_MIST, PlazaMist } from './plaza_mist.ts';
import { MAX_STEAM, MAX_WAKE_LEAVES, MODULE_NAME, WAKE_MIN_SPEED, WAKE_RAIN_LIMIT, clamp01, finite, readSky } from './sites.ts';
import { Steam } from './steam.ts';

/** The place of the runner is judged again after this time, seconds. */
const LOOK_S = 0.15;
/** Higher above the ground than this nobody stirs leaves up: a jump, a fall, a bridge, metres. */
const REACH_M = 1.2;
/** Faster than this is a teleport or a broken value, m/s. */
const TOO_FAST = 150;

export interface LivingFxStats {
  readonly visibleDrawCalls: number;
  readonly totalDrawCalls: number;
  readonly pointLights: number;
  readonly steamPuffs: number;
  readonly steamSites: number;
  readonly leaves: number;
  readonly mist: number;
  readonly mistSites: number;
  readonly disposed: boolean;
}

export class CampusLivingFxSystem {
  readonly root = new Group();
  readonly materials: LivingFxMaterials;
  readonly steam: CardBatch;
  readonly leafWake: CardBatch;
  readonly plazaMist: CardBatch;

  private readonly s: Services;
  private readonly batches: readonly CardBatch[];
  private readonly vapour: Steam;
  private readonly wake: LeafWake;
  private readonly water: PlazaMist;
  private readonly sky = { night: 0, rain: 0 };
  private readonly facing = new Quaternion();
  private readonly runner: Runner = { x: 0, y: 0, z: 0, vx: 0, vz: 0, vehicle: false };
  private timeS = 0;
  private lookS = 0;
  private outdoors = false;
  private disposed = false;

  constructor(s: Services) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.materials = createLivingFxMaterials();
    this.steam = new CardBatch(this.root, 'steam', createCard(), this.materials.steam, MAX_STEAM, 5);
    this.leafWake = new CardBatch(this.root, 'leaf_wake', createLeafCard(), this.materials.leaf, MAX_WAKE_LEAVES, 4);
    this.plazaMist = new CardBatch(this.root, 'plaza_mist', createCard(), this.materials.mist, MAX_MIST, 5);
    this.batches = [this.steam, this.leafWake, this.plazaMist];
    this.vapour = new Steam(this.steam);
    this.wake = new LeafWake(this.leafWake, s.random(MODULE_NAME));
    this.water = new PlazaMist(this.plazaMist);
    this.seat();
    s.scene.add(this.root);
    this.update(0);
  }

  private seat(): void {
    const { world } = this.s;
    this.vapour.seat((x, z) => finite(world.ground(x, z)?.y, finite(world.terrainHeight(x, z), 0)));
    this.water.seat((x, z, fallback) => finite(world.ground(x, z)?.y, fallback));
  }

  // ---- who runs, and where

  /** The player, or what the player rides. False when there is nobody or a number is broken. */
  private findRunner(): boolean {
    const { entities } = this.s, me: Readonly<EntityState> | null = entities.get(entities.playerId);
    if (!me) return false;
    const ride = me.vehicle === null || me.vehicle === undefined ? null : entities.get(me.vehicle), { position: p, velocity: v } = ride ?? me, r = this.runner;
    r.x = finite(p?.x, NaN); r.y = finite(p?.y, NaN); r.z = finite(p?.z, NaN);
    r.vx = finite(v?.x, NaN); r.vz = finite(v?.z, NaN);
    r.vehicle = ride !== null;
    return Number.isFinite(r.x + r.y + r.z) && Math.hypot(r.vx, r.vz) < TOO_FAST;
  }

  /** Height of open ground where leaves can lie, close to nearY; null inside, on water or ice, and on roofs. */
  private readonly leafGround = (x: number, z: number, nearY: number): number | null => {
    const { world } = this.s, g = world.ground(x, z, nearY + 0.5);
    if (!g || !Number.isFinite(g.y) || g.surface === 'water' || g.surface === 'indoor' || g.surface === 'ice' || Math.abs(nearY - g.y) > REACH_M) return null;
    const b = world.buildingAt(x, z);
    if (b && nearY >= b.roofY - 0.5) return null;
    // Feet and wheels stand on raised pavements that the world query does not know.
    return Math.max(g.y, Math.min(nearY, g.y + 0.2));
  };

  private judgePlace(dt: number): void {
    this.lookS -= dt;
    if (this.lookS > 0) return;
    this.lookS = LOOK_S;
    const { x, y, z } = this.runner;
    this.outdoors = !isIndoorPosition(this.s.world, this.s.places, x, y, z);
  }

  private stirLeaves(dt: number, cameraX: number, cameraZ: number): void {
    const { hud, quality } = this.s, r = this.runner, present = this.findRunner();
    const fast = present && Math.hypot(r.vx, r.vz) >= WAKE_MIN_SPEED;
    if (fast || (present && this.wake.active > 0)) this.judgePlace(dt); else this.lookS = 0;
    // Behind a menu the runner keeps a velocity but does not move.
    const playing = !hud || hud.screen === 'playing' || hud.screen === 'result', soaked = this.sky.rain >= WAKE_RAIN_LIMIT;
    const free = fast && playing && this.outdoors && this.leafGround(r.x, r.z, r.y) !== null;
    this.wake.update(dt, free ? r : null, soaked || !present || !this.outdoors, this.sky.rain, 0.5 + 0.5 * clamp01(finite(quality?.current?.propDensity, 1)), cameraX, cameraZ, this.leafGround);
  }

  // ---- frame

  update(frameDt: number): void {
    if (this.disposed) return;
    const dt = Math.min(0.25, Math.max(0, finite(frameDt, 0))), { camera, environment } = this.s, { x, z } = camera.position, q = camera.quaternion;
    this.timeS += dt;
    if (!Number.isFinite(x + z)) {
      // Without a camera there is no distance to judge.
      for (const b of this.batches) b.clear();
      this.root.visible = false;
      return;
    }
    if (Number.isFinite(q.x + q.y + q.z + q.w)) this.facing.copy(q);
    readSky(environment, this.sky);
    this.materials.update(this.sky.night);
    this.vapour.update(this.timeS, this.sky, x, z, this.facing);
    this.stirLeaves(dt, x, z);
    this.water.update(this.timeS, this.sky, x, z, this.facing);
    this.root.visible = this.batches.some((b) => b.mesh.visible);
  }

  // ---- inspection

  get isDisposed(): boolean { return this.disposed; }
  get visibleDrawCalls(): number { return this.root.visible ? this.batches.filter((b) => b.mesh.visible && b.mesh.count > 0).length : 0; }
  get stats(): LivingFxStats {
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLights++; });
    return {
      visibleDrawCalls: this.visibleDrawCalls, totalDrawCalls: this.batches.length, pointLights,
      steamPuffs: this.steam.mesh.count, steamSites: this.vapour.active, leaves: this.leafWake.mesh.count,
      mist: this.plazaMist.mesh.count, mistSites: this.water.active, disposed: this.disposed,
    };
  }

  reset(): void {
    if (this.disposed) return;
    this.timeS = this.lookS = 0;
    this.outdoors = false;
    this.wake.reset();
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
