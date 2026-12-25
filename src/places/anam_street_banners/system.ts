/**
 * Runtime of 'anam_street_banners': one InstancedMesh of brackets and one of cloths. The instances near the camera are kept at the front of
 * their lists, so nothing is drawn or transformed for the others. Decoration only: no lights, no shadow casting and nothing for the physics.
 */
import { Box3, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { KINDS } from '../world_impacts/kinds.ts';
import { createAtlas } from './atlas.ts';
import type { Atlas } from './atlas.ts';
import { bracketGeometry, clothGeometry } from './geometry.ts';
import { createMaterials, lightStrength, nextSeconds, share01 } from './materials.ts';
import type { BannerMaterials } from './materials.ts';
import { BANNER_SITES, CLOTH, CULL_DISTANCE_M, footOf, MODULE_NAME, pointOf, POSTS, RETURN_DISTANCE_M, shaftRadius } from './sites.ts';
import type { BannerSite } from './sites.ts';

export type BannerServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
/** y: height of the lower arm. */
export interface PlacedBanner { readonly site: BannerSite; readonly y: number; readonly box: Box3 }
interface Layer {
  readonly mesh: InstancedMesh;
  /** Matrix and four numbers of every placement, whatever is drawn. */
  readonly matrices: Float32Array;
  readonly values: Float32Array;
  readonly shown: InstancedBufferAttribute;
}
export interface BannerStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly banners: number;
  readonly visibleBanners: number;
  readonly triangles: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly glow: number;
  readonly wetness: number;
  readonly seconds: number;
  readonly disposed: boolean;
}

/** A post that a vehicle breaks is reported at its very middle. Anything else touches it from outside. */
const MIDDLE_M = 0.03;
/** A harder blow this close to the middle breaks it as well, see src/places/world_impacts/breakables.ts. */
const TOUCH_M = 0.45;

export class StreetBannersSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedBanner[];
  readonly atlas: Atlas;
  readonly #s: BannerServices;
  readonly #materials: BannerMaterials;
  readonly #layers: Layer[] = [];
  readonly #sphere = new Sphere();
  readonly #box = new Box3();
  /** Bit n is set while placement n is drawn, and while its post lies on the ground. */
  #shown = 0;
  #down = 0;
  #disposed = false;

  constructor(s: BannerServices, sites: readonly BannerSite[] = BANNER_SITES) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    // A site without ground is left out. One bit each limits their number.
    this.placements = sites.slice(0, 31).flatMap((site) => {
      const foot = footOf(s.world, site);
      if (foot === null || !Number.isFinite(site.turn)) return [];
      const y = foot + POSTS[site.post].low;
      const box = new Box3();
      for (const u of [-0.15, 0.8]) for (const n of [-0.15, 0.15]) {
        const [x, z] = pointOf(site, u, n);
        for (const v of [-0.05, CLOTH.height + 0.05]) box.expandByPoint(new Vector3(x, y + v, z));
      }
      return [{ site, y, box }];
    });
    this.atlas = createAtlas();
    this.#materials = createMaterials(this.atlas.texture);
    this.#build('brackets', bracketGeometry(), this.#materials.brackets, 'aPost', ({ post }) => {
      const { low } = POSTS[post];
      return [shaftRadius(post, low), shaftRadius(post, low + CLOTH.height)];
    });
    this.#build('cloths', clothGeometry(), this.#materials.cloths, 'aLook', ({ design }, i) => [design, (i * 2.4) % (Math.PI * 2)]);
    s.scene.add(this.root);
    this.reset();
  }

  #build(name: string, geometry: BufferGeometry, material: Material, key: string, more: (s: BannerSite, i: number) => readonly [number, number]): void {
    const n = this.placements.length;
    const matrices = new Float32Array(n * 16);
    const values = new Float32Array(n * 4);
    const m = new Matrix4();
    this.placements.forEach(({ site, y }, i) => {
      m.makeRotationY(site.turn).setPosition(site.x, y, site.z).toArray(matrices, i * 16);
      values.set([Math.cos(site.turn), -Math.sin(site.turn), ...more(site, i)], i * 4);
    });
    const shown = new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4);
    shown.setUsage(DynamicDrawUsage);
    geometry.setAttribute(key, shown);
    const mesh = new InstancedMesh(geometry, material, Math.max(1, n));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.#layers.push({ mesh, matrices, values, shown });
    this.root.add(mesh);
  }

  /** Moves the placements in the mask to the front of the lists. Nothing here makes an object. */
  #show(mask: number): void {
    this.#shown = mask;
    this.#box.makeEmpty();
    let n = 0;
    for (let i = 0; i < this.placements.length; i++) {
      if (!(mask & (1 << i))) continue;
      this.#box.union(this.placements[i]!.box);
      for (let k = 0; k < this.#layers.length; k++) {
        const { mesh, matrices, values, shown } = this.#layers[k]!;
        const to = mesh.instanceMatrix.array;
        for (let j = 0; j < 16; j++) to[n * 16 + j] = matrices[i * 16 + j]!;
        for (let j = 0; j < 4; j++) shown.array[n * 4 + j] = values[i * 4 + j]!;
      }
      n++;
    }
    if (n > 0) this.#box.getBoundingSphere(this.#sphere);
    for (let k = 0; k < this.#layers.length; k++) {
      const { mesh, shown } = this.#layers[k]!;
      mesh.count = n;
      mesh.visible = n > 0;
      if (n === 0) continue;
      mesh.instanceMatrix.needsUpdate = true;
      shown.needsUpdate = true;
    }
  }

  /** Draws only what hangs within CULL_DISTANCE_M of the camera on the ground plane. A broken camera keeps the last picture. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < this.placements.length; i++) {
      const { site } = this.placements[i]!;
      // Squares, because Math.hypot makes an array in every call.
      const d = (site.x - x) ** 2 + (site.z - z) ** 2;
      if (d > RETURN_DISTANCE_M ** 2) this.#down &= ~(1 << i);
      if (d <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    mask &= ~this.#down;
    if (mask !== this.#shown) this.#show(mask);
  }

  /** Lamp posts give way to cars, see world_impacts. A banner goes with its post, or it would hang in the air. */
  collided(at: Readonly<Vec3>, impulse: number): void {
    if (this.#disposed) return;
    for (let i = 0; i < this.placements.length; i++) {
      const { site } = this.placements[i]!;
      const d = (site.x - at.x) ** 2 + (site.z - at.z) ** 2;
      if (d < MIDDLE_M ** 2 || (d < TOUCH_M ** 2 && impulse >= KINDS[site.post].breakAt)) this.#down |= 1 << i;
    }
    if (this.#shown & this.#down) this.#show(this.#shown & ~this.#down);
  }

  /** Night, rain and wind. */
  updateEnvironment(frameDt: number): void {
    if (this.#disposed) return;
    const environment = this.#s.environment;
    const { air } = this.#materials;
    air.x = lightStrength(environment?.night);
    air.y = Math.max(share01(environment?.wetness), share01(environment?.rain));
    air.z = nextSeconds(air.z, frameDt);
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    if (this.#disposed) return;
    this.#materials.air.z = 0;
    this.#down = 0;
    this.updateEnvironment(0);
    this.#show(2 ** this.placements.length - 1);
    this.updateCulling();
  }

  get meshes(): readonly InstancedMesh[] {
    return this.#layers.map((l) => l.mesh);
  }
  get visibleBanners(): readonly PlacedBanner[] {
    return this.#disposed ? [] : this.placements.filter((_, i) => this.#shown & (1 << i));
  }
  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): BannerStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const each = this.#layers.reduce((n, l) => n + l.mesh.geometry.index!.count / 3, 0);
    const visible = this.visibleBanners.length;
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((l) => l.mesh.visible).length,
      banners: this.placements.length,
      visibleBanners: visible,
      triangles: each * this.placements.length,
      visibleTriangles: each * visible,
      pointLightCount,
      glow: this.#materials.air.x,
      wetness: this.#materials.air.y,
      seconds: this.#materials.air.z,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const { mesh } of this.#layers) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#layers.length = 0;
    this.#materials.dispose();
    this.atlas.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
