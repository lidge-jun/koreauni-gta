/**
 * Runtime of 'anam_street_murals': one InstancedMesh of painted sheets. The murals near the camera are kept at the front of its lists, so
 * nothing is drawn or transformed for the others. Decoration only: no lights, no shadow casting and nothing for the physics.
 */
import { Box3, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, Vector3 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { createAtlas } from './atlas.ts';
import type { Atlas } from './atlas.ts';
import { placeSheet, sheetGeometry } from './geometry.ts';
import { createMaterials, lightStrength, share01, wallCode } from './materials.ts';
import type { MuralMaterials } from './materials.ts';
import { baseOf, CULL_DISTANCE_M, MODULE_NAME, MURAL_SITES } from './sites.ts';
import type { MuralSite } from './sites.ts';

export type MuralServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
/** y: height of the lower edge. */
export interface PlacedMural { readonly site: MuralSite; readonly y: number; readonly box: Box3 }
export interface MuralStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly murals: number;
  readonly visibleMurals: number;
  readonly triangles: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly glow: number;
  readonly wetness: number;
  readonly disposed: boolean;
}

export class StreetMuralsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedMural[];
  readonly atlas: Atlas;
  readonly mesh: InstancedMesh;
  readonly #s: MuralServices;
  readonly #materials: MuralMaterials;
  /** Matrix and look of every placement, whatever is drawn. */
  readonly #matrices: Float32Array;
  readonly #looks: Float32Array;
  readonly #look: InstancedBufferAttribute;
  readonly #sphere = new Sphere();
  readonly #box = new Box3();
  /** Bit n is set while placement n is drawn. */
  #shown = 0;
  #disposed = false;

  constructor(s: MuralServices, sites: readonly MuralSite[] = MURAL_SITES) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    const m = new Matrix4();
    const corner = new Vector3();
    // A site without ground is left out. One bit each limits their number.
    this.placements = sites.slice(0, 31).flatMap((site) => {
      const y = baseOf(s.world, site);
      if (y === null || !Number.isFinite(site.yaw)) return [];
      placeSheet(site, y, m);
      const box = new Box3();
      for (const u of [-0.5, 0.5]) for (const v of [0, 1]) box.expandByPoint(corner.set(u, v, 0).applyMatrix4(m));
      return [{ site, y, box }];
    });
    const n = this.placements.length;
    this.#matrices = new Float32Array(n * 16);
    this.#looks = new Float32Array(n * 4);
    this.placements.forEach(({ site, y }, i) => {
      placeSheet(site, y, m).toArray(this.#matrices, i * 16);
      this.#looks.set([site.design, site.width, site.height, wallCode(site.wall)], i * 4);
    });

    this.atlas = createAtlas();
    this.#materials = createMaterials(this.atlas.texture);
    const geometry = sheetGeometry();
    this.#look = new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4);
    this.#look.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aLook', this.#look);
    this.mesh = new InstancedMesh(geometry, this.#materials.paint, Math.max(1, n));
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.name = MODULE_NAME + '.paint';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.boundingBox = this.#box;
    this.mesh.boundingSphere = this.#sphere;
    this.root.add(this.mesh);
    s.scene.add(this.root);
    this.reset();
  }

  /** Moves the placements in the mask to the front of the lists. Nothing here makes an object. */
  #show(mask: number): void {
    this.#shown = mask;
    this.#box.makeEmpty();
    const to = this.mesh.instanceMatrix.array;
    const look = this.#look.array;
    let n = 0;
    for (let i = 0; i < this.placements.length; i++) {
      if (!(mask & (1 << i))) continue;
      this.#box.union(this.placements[i]!.box);
      for (let j = 0; j < 16; j++) to[n * 16 + j] = this.#matrices[i * 16 + j]!;
      for (let j = 0; j < 4; j++) look[n * 4 + j] = this.#looks[i * 4 + j]!;
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    this.#box.getBoundingSphere(this.#sphere);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.#look.needsUpdate = true;
  }

  /** Draws only what is within CULL_DISTANCE_M of the camera on the ground plane. A broken camera keeps the last picture. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < this.placements.length; i++) {
      const { site } = this.placements[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((site.x - x) ** 2 + (site.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    if (mask !== this.#shown) this.#show(mask);
  }

  /** Night and rain. */
  updateEnvironment(): void {
    if (this.#disposed) return;
    const environment = this.#s.environment;
    const { air } = this.#materials;
    air.x = lightStrength(environment?.night);
    air.y = Math.max(share01(environment?.wetness), share01(environment?.rain));
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    if (this.#disposed) return;
    this.updateEnvironment();
    this.#show(2 ** this.placements.length - 1);
    this.updateCulling();
  }

  get visibleMurals(): readonly PlacedMural[] {
    return this.#disposed ? [] : this.placements.filter((_, i) => this.#shown & (1 << i));
  }
  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): MuralStats {
    let pointLightCount = 0;
    let drawCalls = 0;
    this.root.traverse((o) => {
      if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++;
      if ((o as { isMesh?: boolean }).isMesh) drawCalls++;
    });
    const each = this.mesh.geometry.index!.count / 3;
    const visible = this.visibleMurals.length;
    return {
      drawCalls,
      visibleDrawCalls: visible > 0 ? drawCalls : 0,
      murals: this.placements.length,
      visibleMurals: visible,
      triangles: each * this.placements.length,
      visibleTriangles: each * visible,
      pointLightCount,
      glow: this.#materials.air.x,
      wetness: this.#materials.air.y,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.#materials.dispose();
    this.atlas.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
