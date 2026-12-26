/**
 * The forty lamps in the world: three instanced meshes, no light source, no shadow casting, no collider.
 * updateCulling() and updateLight() run in every frame and make no objects.
 */
import { Box3, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { buildBody, buildLens, buildWash, trianglesOf } from './geometry.ts';
import { createUplightMaterials } from './materials.ts';
import type { UplightMaterials } from './materials.ts';
import { CULL_DISTANCE_M, MODULE_NAME, UPLIGHT_SITES, beamHeight, groundOf, lightStrength, pointOf, rainStrength, tintOf, washBack } from './sites.ts';
import type { UplightSite } from './sites.ts';

export type UplightServices = Pick<Services, 'scene'> & Partial<Pick<Services, 'camera' | 'environment'>>;

/** The sheet on the ground lies this far above it, over the rim of the bezel. */
export const POOL_LIFT_M = 0.03;

/**
 * From the frame of a lamp to the world. Bezel and glass lie in the slope of the ground: every point moves up or down with the ground below it, and
 * upright lines stay upright.
 */
export function lampMatrix(s: UplightSite, to = new Matrix4()): Matrix4 {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return to.set(cos, 0, sin, s.x, s.slopeU, 1, s.slopeV, s.y, -sin, 0, cos, s.z, 0, 0, 0, 1);
}
/** From the unit sheet of buildWash() to the world. The sheet stands before the wall, upright, and its foot follows the ground. */
export function washMatrix(s: UplightSite, to = new Matrix4()): Matrix4 {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  const back = -washBack(s);
  const [x, z] = pointOf(s, 0, back);
  const { halfW, pool } = s;
  return to.set(
    cos * halfW, 0, sin * pool, x,
    s.slopeU * halfW, beamHeight(s), s.slopeV * pool, groundOf(s, 0, back) + POOL_LIFT_M,
    -sin * halfW, 0, cos * pool, z,
    0, 0, 0, 1,
  );
}

export interface UplightStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly uplights: number;
  readonly visibleUplights: number;
  /** Of everything, whether it is in view or not. */
  readonly triangles: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  /** 0 by day, 1 at full night. */
  readonly night: number;
  readonly rain: number;
  readonly disposed: boolean;
}

/** Values of one kind for every lamp, and the list for those that are drawn, which come first in it. */
interface Column {
  readonly all: Float32Array;
  readonly shown: InstancedBufferAttribute;
}

export class FacadeUplightsSystem {
  readonly root = new Group();
  readonly sites: readonly UplightSite[];
  readonly materials: UplightMaterials;
  readonly #s: UplightServices;
  readonly #meshes: InstancedMesh[] = [];
  readonly #wash: InstancedMesh;
  readonly #columns: Column[] = [];
  readonly #boxes: readonly Box3[];
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  /** 1 where the lamp of that number is drawn. */
  readonly #near: Uint8Array;
  #count = 0;
  #disposed = false;

  constructor(s: UplightServices, sites: readonly UplightSite[] = UPLIGHT_SITES) {
    this.#s = s;
    this.sites = sites;
    this.#near = new Uint8Array(sites.length);
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.materials = createUplightMaterials();

    const lamps = sites.map((q) => lampMatrix(q));
    const beams = sites.map((q) => washMatrix(q));
    const geometries = [buildBody(), buildLens(), buildWash()] as const;
    // The box of a lamp holds its bezel, the beam on the wall and the light on the ground.
    this.#boxes = sites.map((_, i) => {
      const box = new Box3();
      const p = new Vector3();
      for (const [g, m] of [[geometries[0], lamps[i]!], [geometries[2], beams[i]!]] as const) {
        const at = g.getAttribute('position');
        for (let k = 0; k < at.count; k++) box.expandByPoint(p.fromBufferAttribute(at, k).applyMatrix4(m));
      }
      return box;
    });

    const tint = this.#column(3, (q) => tintOf(q.hall));
    const beam = this.#column(3, (q) => [q.halfW, beamHeight(q), q.pool]);
    geometries[0].setAttribute('aTint', tint);
    geometries[1].setAttribute('aTint', tint);
    geometries[2].setAttribute('aTint', tint);
    geometries[2].setAttribute('aBeam', beam);
    this.#mesh('body', geometries[0], this.materials.body, lamps).receiveShadow = true;
    this.#mesh('lens', geometries[1], this.materials.lens, lamps);
    this.#wash = this.#mesh('wash', geometries[2], this.materials.wash, beams);
    s.scene.add(this.root);
    this.reset();
  }

  #column(size: number, of: (s: UplightSite) => readonly number[]): InstancedBufferAttribute {
    const all = new Float32Array(this.sites.flatMap((q) => [...of(q)]));
    return this.#listed(all, new InstancedBufferAttribute(all.slice(), size));
  }
  #listed(all: Float32Array, shown: InstancedBufferAttribute): InstancedBufferAttribute {
    shown.setUsage(DynamicDrawUsage);
    this.#columns.push({ all, shown });
    return shown;
  }

  #mesh(name: string, geometry: BufferGeometry, material: Material, matrices: readonly Matrix4[]): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, Math.max(1, matrices.length));
    matrices.forEach((m, i) => { mesh.setMatrixAt(i, m); });
    this.#listed(new Float32Array(mesh.instanceMatrix.array), mesh.instanceMatrix);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.#meshes.push(mesh);
    this.root.add(mesh);
    return mesh;
  }

  /** Moves the lamps that are near to the front of all lists. */
  #show(): void {
    let n = 0;
    this.#box.makeEmpty();
    for (let i = 0; i < this.#near.length; i++) {
      if (this.#near[i] === 0) continue;
      for (let k = 0; k < this.#columns.length; k++) {
        const { all, shown } = this.#columns[k]!;
        const { array, itemSize } = shown;
        for (let j = 0; j < itemSize; j++) array[n * itemSize + j] = all[i * itemSize + j]!;
      }
      this.#box.union(this.#boxes[i]!);
      n++;
    }
    this.#count = n;
    if (n > 0) {
      this.#box.getBoundingSphere(this.#sphere);
      for (let k = 0; k < this.#columns.length; k++) this.#columns[k]!.shown.needsUpdate = true;
    }
    for (let k = 0; k < this.#meshes.length; k++) this.#meshes[k]!.count = n;
    this.#reveal();
  }

  /** By day the sheets of light are not drawn at all. */
  #reveal(): void {
    const some = this.#count > 0;
    for (let k = 0; k < this.#meshes.length; k++) this.#meshes[k]!.visible = some;
    this.#wash.visible = some && this.materials.uNight.value > 0;
  }

  /** Draws only lamps within CULL_DISTANCE_M of the camera on the ground plane. A broken camera keeps the last picture. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let changed = false;
    for (let i = 0; i < this.sites.length; i++) {
      const s = this.sites[i]!;
      // Squares, because Math.hypot makes an array in every call.
      const near = (s.x - x) ** 2 + (s.z - z) ** 2 <= CULL_DISTANCE_M ** 2 ? 1 : 0;
      if (near === this.#near[i]) continue;
      this.#near[i] = near;
      changed = true;
    }
    if (changed) this.#show();
  }

  /** Takes hour and weather from the environment. */
  updateLight(): void {
    const { environment } = this.#s;
    if (this.#disposed || !environment) return;
    const night = lightStrength(environment.night);
    const rain = rainStrength(environment.rain, environment.wetness);
    const { uNight, uRain } = this.materials;
    if (rain !== uRain.value) uRain.value = rain;
    if (night === uNight.value) return;
    uNight.value = night;
    this.#reveal();
  }

  /** Back to the state after the start, for the present camera, hour and weather. May be repeated. */
  reset(): void {
    if (this.#disposed) return;
    this.#near.fill(1);
    this.#show();
    this.updateCulling();
    this.updateLight();
  }

  /** body, lens and wash. */
  get meshes(): readonly InstancedMesh[] {
    return [...this.#meshes];
  }
  get visibleUplights(): readonly UplightSite[] {
    return this.#disposed ? [] : this.sites.filter((_, i) => this.#near[i] === 1);
  }
  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): UplightStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLightCount++; });
    const drawn = this.#meshes.filter((m) => m.visible && m.count > 0);
    return {
      drawCalls: this.#meshes.length,
      visibleDrawCalls: drawn.length,
      uplights: this.sites.length,
      visibleUplights: this.visibleUplights.length,
      triangles: this.#meshes.reduce((n, m) => n + trianglesOf(m.geometry) * this.sites.length, 0),
      visibleTriangles: drawn.reduce((n, m) => n + trianglesOf(m.geometry) * m.count, 0),
      pointLightCount,
      colliderCount: 0,
      night: this.materials.uNight.value,
      rain: this.materials.uRain.value,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const mesh of this.#meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#meshes.length = 0;
    this.#columns.length = 0;
    this.materials.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
