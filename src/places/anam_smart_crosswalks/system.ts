/**
 * Runtime of 'anam_smart_crosswalks': two InstancedMeshes, one for all frames and one for all lights. Everything is laid out once. After that a
 * frame writes three numbers, and the instance lists only when a strip comes into reach or leaves it. No lights, shadows, colliders or keys.
 */
import { Box3, Group, InstancedBufferAttribute, InstancedMesh, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { commonPeriod, levelsAt, TICKS, timingsOf } from './cycle.ts';
import type { Levels, Timing } from './cycle.ts';
import { buildFrame, buildLight } from './geometry.ts';
import { createMaterials, glowOf, spillOf } from './materials.ts';
import type { CrosswalkMaterials } from './materials.ts';
import { seatStrips } from './seat.ts';
import type { Strip } from './seat.ts';
import { CAP_M, CROSSWALK_SITES, CULL_DISTANCE_M, MODULE_NAME, NOMINAL_LENGTH_M } from './sites.ts';
import type { CrosswalkSite } from './sites.ts';

export type CrosswalkServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
export interface CrosswalkStats {
  readonly drawCalls: number; readonly visibleDrawCalls: number; readonly strips: number; readonly visibleStrips: number; readonly syncedSites: number;
  readonly triangles: number; readonly pointLights: number; readonly clock: number; readonly glow: number; readonly spill: number; readonly wetness: number; readonly disposed: boolean;
}
/** Farthest part of a strip or its light from its middle, metres. */
const REACH_M = 2;

export class SmartCrosswalkSystem {
  readonly root = new Group();
  readonly strips: readonly Strip[];
  /** One entry for each site. */
  readonly timings: readonly Timing[];
  readonly period: number;
  readonly frames: InstancedMesh;
  readonly lights: InstancedMesh;
  readonly #s: CrosswalkServices;
  readonly #materials: CrosswalkMaterials;
  /** Matrix, timing and size of every strip, in the order of strips. */
  readonly #matrix: Float32Array; readonly #timing: Float32Array; readonly #size: Float32Array;
  readonly #timingNow: InstancedBufferAttribute; readonly #sizeNow: InstancedBufferAttribute;
  /** 1 for every strip that is drawn. */
  readonly #shown: Uint8Array;
  readonly #middles: readonly Vector3[];
  readonly #box = new Box3(); readonly #sphere = new Sphere();
  #disposed = false;

  constructor(s: CrosswalkServices, sites: readonly CrosswalkSite[] = CROSSWALK_SITES) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    const strips = (this.strips = seatStrips(s.world, sites)), n = strips.length, room = Math.max(1, n);
    this.timings = timingsOf(s.world, sites);
    this.period = commonPeriod(this.timings);
    this.#matrix = new Float32Array(room * 16); this.#timing = new Float32Array(room * 4); this.#size = new Float32Array(room * 2);
    this.#timingNow = new InstancedBufferAttribute(new Float32Array(room * 4), 4); this.#sizeNow = new InstancedBufferAttribute(new Float32Array(room * 2), 2);
    this.#shown = new Uint8Array(n);
    this.#middles = strips.map((q) => new Vector3(q.x, q.y, q.z));
    strips.forEach((q, i) => {
      const t = this.timings[q.site]!;
      q.matrix.toArray(this.#matrix, i * 16);
      this.#timing.set([t.cycle, t.shift, t.blinkAt, t.stopAt], i * 4);
      this.#size.set([q.length * (1 - (2 * CAP_M) / NOMINAL_LENGTH_M), q.cells], i * 2);
    });
    this.#materials = createMaterials();
    const light = buildLight();
    light.setAttribute('aTiming', this.#timingNow);
    light.setAttribute('aSize', this.#sizeNow);
    this.frames = this.#mesh('frames', buildFrame(), this.#materials.frame, room);
    this.lights = this.#mesh('lights', light, this.#materials.light, room);
    s.scene.add(this.root);
    this.#shown.fill(1);
    this.#write();
    this.updateCulling();
    this.updateLights(0);
  }

  #mesh(name: string, geometry: BufferGeometry, material: Material, room: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, room);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // Both hold what is drawn at the moment and are measured in #write().
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Puts the shown strips to the front of the instance lists. Nothing here makes an object. */
  #write(): void {
    const frames = this.frames.instanceMatrix, lights = this.lights.instanceMatrix, a = frames.array, b = lights.array, t = this.#timingNow.array, q = this.#sizeNow.array;
    let n = 0;
    this.#box.makeEmpty();
    for (let i = 0; i < this.#shown.length; i++) {
      if (this.#shown[i] === 0) continue;
      for (let k = 0; k < 16; k++) a[n * 16 + k] = b[n * 16 + k] = this.#matrix[i * 16 + k]!;
      for (let k = 0; k < 4; k++) t[n * 4 + k] = this.#timing[i * 4 + k]!;
      for (let k = 0; k < 2; k++) q[n * 2 + k] = this.#size[i * 2 + k]!;
      this.#box.expandByPoint(this.#middles[i]!);
      n++;
    }
    this.frames.count = this.lights.count = n;
    this.frames.visible = this.lights.visible = n > 0;
    if (n === 0) return;
    this.#box.expandByScalar(REACH_M).getBoundingSphere(this.#sphere);
    frames.needsUpdate = lights.needsUpdate = this.#timingNow.needsUpdate = this.#sizeNow.needsUpdate = true;
  }

  /** Draws only strips within CULL_DISTANCE_M of the camera on the ground plane. A broken camera keeps the last picture. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let changed = false;
    for (let i = 0; i < this.#shown.length; i++) {
      const p = this.#middles[i]!, near = (p.x - x) ** 2 + (p.z - z) ** 2 <= CULL_DISTANCE_M ** 2 ? 1 : 0;
      if (near !== this.#shown[i]) { this.#shown[i] = near; changed = true; }
    }
    if (changed) this.#write();
  }

  /**
   * The lamps of the city read the same tick, so both change in the same frame. Spelled out without helpers and without ??:
   * the engine puts a fraction on the heap when a function returns it or when it is mixed with a fallback. air.x is clockAt(tick, period).
   * Anything that is not a number counts as nothing.
   */
  updateLights(tick: number): void {
    if (this.#disposed) return;
    const { air } = this.#materials, environment = this.#s.environment;
    air.x = tick > 0 ? (tick % (this.period * TICKS)) / TICKS : 0;
    air.y = air.z = 0;
    if (!environment) return;
    if (environment.night > 0) air.y = Math.min(1, environment.night);
    if (environment.wetness > 0) air.z = Math.min(1, environment.wetness);
  }

  /** What the strips of a site show now, by the formulas of the shader. */
  lampsOf(site: number): Levels<number> { return levelsAt(this.timings[site]!, this.#materials.air.x); }
  get visibleStrips(): readonly Strip[] { return this.#disposed ? [] : this.strips.filter((_, i) => this.#shown[i] === 1); }
  get isDisposed(): boolean { return this.#disposed; }

  stats(): CrosswalkStats {
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLights++; });
    const meshes = this.#disposed ? [] : [this.frames, this.lights], { air } = this.#materials, placed = new Set(this.strips.map((q) => q.site));
    return {
      drawCalls: meshes.length, visibleDrawCalls: meshes.filter((m) => m.visible).length, strips: this.strips.length, visibleStrips: this.visibleStrips.length,
      syncedSites: this.timings.filter((t, i) => t.synced && placed.has(i)).length, triangles: meshes.reduce((k, m) => k + (m.geometry.index!.count / 3) * this.strips.length, 0),
      pointLights, clock: air.x, glow: glowOf(air.y, air.z), spill: spillOf(air.y, air.z), wetness: air.z, disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const m of [this.frames, this.lights]) { m.visible = false; m.geometry.dispose(); m.dispose(); }
    this.#materials.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
