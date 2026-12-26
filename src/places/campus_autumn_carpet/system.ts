/**
 * Runtime of 'campus_autumn_carpet': one InstancedMesh of leaf patches on the ground and one of leaves in the wind. The carpets near the camera
 * are kept at the front of both lists, so nothing is drawn or transformed for the others. Decoration only: no lights, no shadow casting and
 * nothing to bump into.
 */
import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { buildPatch, buildWindLeaf } from './geometry.ts';
import { createMaterials, nextAngle, share01, SWIRL } from './materials.ts';
import type { CarpetMaterials } from './materials.ts';
import { CARPET_SITES, chance, CULL_DISTANCE_M, LEAVES_PER_SWIRL, MODULE_NAME, placeCarpets, WIND_LEAVES_PER_SITE } from './sites.ts';
import type { CarpetSite, PlacedCarpet, Plane } from './sites.ts';

export type CarpetServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface CarpetStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly carpets: number;
  readonly visibleCarpets: number;
  readonly patches: number;
  readonly windLeaves: number;
  readonly triangles: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly wetness: number;
  /** Clock of the wind, radians. */ readonly angle: number;
  readonly disposed: boolean;
}

/** One instance: where it lies, how far above the ground, and the two numbers for the shader. */
interface Item { readonly plane: Plane; readonly rise: number; readonly maple: number; readonly mark: number }
interface Layer {
  readonly mesh: InstancedMesh;
  /** Matrix, aAcross and aAlong of every instance, whatever is drawn. */
  readonly matrices: Float32Array;
  readonly across: Float32Array;
  readonly along: Float32Array;
  readonly shownAcross: InstancedBufferAttribute;
  readonly shownAlong: InstancedBufferAttribute;
  /** The instances of carpet n are those from first[n] up to first[n + 1]. */ readonly first: readonly number[];
}

/** Neighbours lie on one of these steps above the ground each, so that where two patches meet one of them is clearly on top, metres. */
const STEP_M = 0.0005;
const STEPS = 5;

/** Patches of a carpet as they lie. Towards the rim fewer leaves are left of the bed. */
const patchesOf = (c: PlacedCarpet, n: number): Item[] => c.patches.map((p, i) => ({
  plane: p,
  rise: ((i * 2) % STEPS) * STEP_M,
  maple: Math.round(c.site.maple * 100) + 0.01 + chance(n + 80, i) * 0.98,
  mark: 1 - 0.6 * p.rim ** 1.5,
}));

/** Leaves over a carpet. Each swirl turns round one patch, spread from the middle outwards. */
const leavesOf = (c: PlacedCarpet, n: number): Item[] => Array.from({ length: WIND_LEAVES_PER_SITE }, (_, i) => {
  const swirl = Math.floor(i / LEAVES_PER_SWIRL);
  const over = c.patches[Math.min(c.patches.length - 1, 1 + swirl * 4)]!;
  return { plane: over, rise: 0, maple: chance(n + 120, i) < c.site.maple ? 1 : 0, mark: swirl + n * 3 + 0.02 + chance(n + 100, i) * 0.96 };
});

export class AutumnCarpetSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedCarpet[];
  readonly materials: CarpetMaterials;
  readonly #s: CarpetServices;
  readonly #layers: Layer[] = [];
  readonly #sphere = new Sphere(new Vector3(), -1);
  /** Bit n is set while carpet n is drawn. */ #shown = 0;
  #disposed = false;

  constructor(s: CarpetServices, sites: readonly CarpetSite[] = CARPET_SITES) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    // One bit each limits their number.
    this.placements = placeCarpets(s.world, sites.slice(0, 31));
    this.materials = createMaterials();
    if (this.placements.length > 0) {
      this.#build('carpet', buildPatch(), this.materials.carpet, patchesOf);
      this.#build('wind', buildWindLeaf(), this.materials.wind, leavesOf);
    }
    s.scene.add(this.root);
    this.reset();
  }

  #build(name: string, geometry: BufferGeometry, material: Material, itemsOf: (c: PlacedCarpet, n: number) => Item[]): void {
    const lists = this.placements.map(itemsOf);
    const first = [0];
    for (const l of lists) first.push(first[first.length - 1]! + l.length);
    const items = lists.flat();
    const n = items.length;
    const [matrices, across, along] = [new Float32Array(n * 16), new Float32Array(n * 4), new Float32Array(n * 4)];
    items.forEach(({ plane: { at, x, up, z }, rise, maple, mark }, i) => {
      matrices.set([...x, 0, ...up, 0, ...z, 0, at[0] + up[0] * rise, at[1] + up[1] * rise, at[2] + up[2] * rise, 1], i * 16);
      across.set([...x, maple], i * 4);
      along.set([...z, mark], i * 4);
    });
    const shownAcross = new InstancedBufferAttribute(new Float32Array(n * 4), 4);
    const shownAlong = new InstancedBufferAttribute(new Float32Array(n * 4), 4);
    geometry.setAttribute('aAcross', shownAcross.setUsage(DynamicDrawUsage));
    geometry.setAttribute('aAlong', shownAlong.setUsage(DynamicDrawUsage));
    const mesh = new InstancedMesh(geometry, material, n);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingSphere = this.#sphere;
    this.#layers.push({ mesh, matrices, across, along, shownAcross, shownAlong, first });
    this.root.add(mesh);
  }

  /** Moves the instances of the carpets in the mask to the front of the lists and fits the bounds around them. Nothing here makes an object. */
  #show(mask: number): void {
    this.#shown = mask;
    let x0 = Infinity;
    let y0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < this.placements.length; i++) {
      if (!(mask & (1 << i))) continue;
      const { x, z, low, high, radius } = this.placements[i]!;
      x0 = Math.min(x0, x - radius);
      x1 = Math.max(x1, x + radius);
      z0 = Math.min(z0, z - radius);
      z1 = Math.max(z1, z + radius);
      y0 = Math.min(y0, low);
      y1 = Math.max(y1, high);
    }
    const any = x1 >= x0;
    this.#sphere.center.set(any ? (x0 + x1) / 2 : 0, any ? (y0 + y1) / 2 : 0, any ? (z0 + z1) / 2 : 0);
    // Leaves in the wind rise above the ground, and the ground slopes under a patch.
    this.#sphere.radius = any ? Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2 + (z1 - z0) ** 2) / 2 + SWIRL.high + 0.3 : -1;
    for (let k = 0; k < this.#layers.length; k++) {
      const { mesh, matrices, across, along, shownAcross, shownAlong, first } = this.#layers[k]!;
      const to = mesh.instanceMatrix.array;
      let n = 0;
      for (let i = 0; i < this.placements.length; i++) {
        if (!(mask & (1 << i))) continue;
        for (let from = first[i]!; from < first[i + 1]!; from++, n++) {
          for (let j = 0; j < 16; j++) to[n * 16 + j] = matrices[from * 16 + j]!;
          for (let j = 0; j < 4; j++) {
            shownAcross.array[n * 4 + j] = across[from * 4 + j]!;
            shownAlong.array[n * 4 + j] = along[from * 4 + j]!;
          }
        }
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n === 0) continue;
      mesh.instanceMatrix.needsUpdate = true;
      shownAcross.needsUpdate = true;
      shownAlong.needsUpdate = true;
    }
  }

  /** Draws only carpets within CULL_DISTANCE_M of the camera on the ground plane. A broken camera keeps the last picture. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < this.placements.length; i++) {
      const c = this.placements[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((c.x - x) ** 2 + (c.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    if (mask !== this.#shown) this.#show(mask);
  }

  /** Rain, water on the ground and the clock of the wind. */
  updateEnvironment(frameDt: number): void {
    if (this.#disposed) return;
    const environment = this.#s.environment;
    const { air } = this.materials;
    air.y = Math.max(share01(environment?.wetness), share01(environment?.rain));
    const next = nextAngle(air.x, frameDt, air.y);
    // At the seam of the loop both angles jump back together.
    air.z = next < air.x ? air.x - Math.PI * 2 : air.x;
    air.x = next;
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    if (this.#disposed) return;
    this.materials.air.x = 0;
    this.updateEnvironment(0);
    this.#show(2 ** this.placements.length - 1);
    this.updateCulling();
  }

  get meshes(): readonly InstancedMesh[] {
    return this.#layers.map((l) => l.mesh);
  }
  get visibleCarpets(): readonly PlacedCarpet[] {
    return this.#disposed ? [] : this.placements.filter((_, i) => this.#shown & (1 << i));
  }
  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): CarpetStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const each = (l: Layer): number => l.mesh.geometry.getAttribute('position').count / 3;
    const total = (l: Layer | undefined): number => l?.first[l.first.length - 1] ?? 0;
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((l) => l.mesh.visible).length,
      carpets: this.placements.length,
      visibleCarpets: this.visibleCarpets.length,
      patches: total(this.#layers[0]),
      windLeaves: total(this.#layers[1]),
      triangles: this.#layers.reduce((n, l) => n + each(l) * total(l), 0),
      visibleTriangles: this.#layers.reduce((n, l) => n + each(l) * l.mesh.count, 0),
      pointLightCount,
      colliderCount: 0,
      wetness: this.materials.air.y,
      angle: this.materials.air.x,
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
    this.materials.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
