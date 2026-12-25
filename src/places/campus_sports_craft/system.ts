/**
 * Runtime of 'campus_sports_craft': four InstancedMeshes with one instance each. The corners of every prop are already on the map, and the
 * index list of a mesh holds the triangles of the props near the camera, so nothing is drawn or transformed for the others.
 * Decoration only: no lights, no shadow casting and nothing for the physics.
 */
import { Box3, BufferAttribute, BufferGeometry, Group, InstancedMesh, Sphere } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { createAtlas } from './atlas.ts';
import { piecesOf } from './geometry.ts';
import { createMaterials, lightStrength, nextSeconds, share01 } from './materials.ts';
import type { SportsMaterials } from './materials.ts';
import { LAYER_ATTRIBUTES, LAYERS } from './parts.ts';
import type { LayerName, Piece } from './parts.ts';
import { fitBed, seat } from './seat.ts';
import type { Bed } from './seat.ts';
import { CULL_DISTANCE_M, MODULE_NAME, PROP_SITES } from './sites.ts';
import type { PropSite } from './sites.ts';

export type SportsServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
export interface PlacedProp { readonly site: PropSite; readonly bed: Bed }

/** The triangles of one prop in one mesh. */
export interface Share { readonly from: number; readonly count: number; readonly box: Box3 }
interface Layer {
  readonly name: LayerName;
  readonly mesh: InstancedMesh;
  /** All triangles, prop after prop. */
  readonly all: Uint32Array;
  readonly index: BufferAttribute;
  /** One entry for each placement, null where the prop has nothing in this layer. */
  readonly shares: readonly (Share | null)[];
  readonly box: Box3;
  readonly sphere: Sphere;
}
export interface SportsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleProps: number;
  readonly triangles: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly lights: number;
  readonly wetness: number;
  readonly seconds: number;
  readonly disposed: boolean;
}

/** Puts the pieces of all props into one geometry and notes which triangles belong to whom. */
function merge(name: LayerName, props: readonly (readonly Piece[])[]): { geometry: BufferGeometry; shares: (Share | null)[]; all: Uint32Array } {
  const mine = props.map((list) => list.filter((p) => p.layer === name).map((p) => p.geometry));
  const flat = mine.flat();
  const vertices = flat.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const all = new Uint32Array(flat.reduce((n, g) => n + (g.index?.count ?? g.getAttribute('position').count), 0));
  const columns = Object.entries({ position: 3, normal: 3, ...LAYER_ATTRIBUTES[name] }).map(([key, size]) => ({ key, size, values: new Float32Array(vertices * size) }));
  let vertex = 0;
  let corner = 0;
  const shares = mine.map((list): Share | null => {
    if (list.length === 0) return null;
    const from = corner;
    const box = new Box3();
    for (const g of list) {
      const n = g.getAttribute('position').count;
      for (const { key, size, values } of columns) values.set(g.getAttribute(key).array, vertex * size);
      const count = g.index?.count ?? n;
      for (let i = 0; i < count; i++) all[corner + i] = vertex + (g.index ? g.index.getX(i) : i);
      g.computeBoundingBox();
      box.union(g.boundingBox!);
      vertex += n;
      corner += count;
    }
    // Cloth swings out of its box.
    if (name === 'flags') box.expandByScalar(0.2);
    return { from, count: corner - from, box };
  });
  const geometry = new BufferGeometry();
  geometry.name = MODULE_NAME + '.' + name;
  for (const { key, size, values } of columns) geometry.setAttribute(key, new BufferAttribute(values, size));
  return { geometry, shares, all };
}

export class CampusSportsCraftSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedProp[];
  readonly atlas: Texture;
  readonly #s: SportsServices;
  readonly #materials: SportsMaterials;
  readonly #layers: Layer[] = [];
  /** Bit n is set while placement n is drawn. */
  #shown = 0;
  #disposed = false;

  constructor(s: SportsServices, sites: readonly PropSite[] = PROP_SITES) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    // A site without solid ground is left out. One bit each limits their number.
    this.placements = sites.slice(0, 31).flatMap((site) => {
      const bed = fitBed(s.world, site);
      return bed ? [{ site, bed }] : [];
    });
    this.atlas = createAtlas();
    this.#materials = createMaterials(this.atlas);
    const props = this.placements.map(({ site, bed }) => {
      const list = piecesOf(site);
      for (const p of list) seat(p.geometry, s.world, site, bed, p.on);
      return list;
    });
    for (const name of LAYERS) this.#build(name, props);
    for (const p of props.flat()) p.geometry.dispose();
    s.scene.add(this.root);
    this.reset();
  }

  #build(name: LayerName, props: readonly (readonly Piece[])[]): void {
    const { geometry, shares, all } = merge(name, props);
    if (all.length === 0) {
      geometry.dispose();
      return;
    }
    const index = new BufferAttribute(all.slice(), 1);
    geometry.setIndex(index);
    const mesh = new InstancedMesh(geometry, this.#materials.layers[name], 1);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    const box = new Box3();
    const sphere = new Sphere();
    mesh.boundingBox = box;
    mesh.boundingSphere = sphere;
    geometry.boundingBox = box;
    geometry.boundingSphere = sphere;
    this.#layers.push({ name, mesh, all, index, shares, box, sphere });
    this.root.add(mesh);
  }

  /** Lists the triangles of the props in the mask. Nothing here makes an object. */
  #show(mask: number): void {
    this.#shown = mask;
    for (let k = 0; k < this.#layers.length; k++) {
      const { mesh, all, index, shares, box, sphere } = this.#layers[k]!;
      const to = index.array;
      let n = 0;
      box.makeEmpty();
      for (let i = 0; i < shares.length; i++) {
        const q = shares[i];
        if (!q || !(mask & (1 << i))) continue;
        for (let c = q.from; c < q.from + q.count; c++) to[n++] = all[c]!;
        box.union(q.box);
      }
      mesh.visible = n > 0;
      if (n === 0) continue;
      box.getBoundingSphere(sphere);
      mesh.geometry.setDrawRange(0, n);
      index.needsUpdate = true;
    }
  }

  /** Draws only what stands within CULL_DISTANCE_M of the camera on the ground plane. A broken camera keeps the last picture. */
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

  /** Night, rain and wind. */
  updateEnvironment(frameDt: number): void {
    if (this.#disposed) return;
    const environment = this.#s.environment;
    const { air } = this.#materials;
    air.x = lightStrength(environment?.night);
    air.y = share01(environment?.wetness);
    air.z = nextSeconds(air.z, frameDt);
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    if (this.#disposed) return;
    this.#materials.air.z = 0;
    this.updateEnvironment(0);
    this.#show(2 ** this.placements.length - 1);
    this.updateCulling();
  }

  get meshes(): readonly InstancedMesh[] {
    return this.#layers.map((l) => l.mesh);
  }
  /** The part of a placement in a layer, for the tests. */
  shareOf(layer: LayerName, placement: number): Share | null {
    return this.#layers.find((l) => l.name === layer)?.shares[placement] ?? null;
  }
  /** Every triangle of a layer, whatever is drawn at the moment. */
  trianglesOf(layer: LayerName): Uint32Array {
    return this.#layers.find((l) => l.name === layer)?.all ?? new Uint32Array();
  }
  get visibleProps(): readonly PlacedProp[] {
    return this.#disposed ? [] : this.placements.filter((_, i) => this.#shown & (1 << i));
  }
  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): SportsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const shown = this.#layers.filter((l) => l.mesh.visible);
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: shown.length,
      visibleProps: this.visibleProps.length,
      triangles: this.#layers.reduce((n, l) => n + l.all.length / 3, 0),
      visibleTriangles: shown.reduce((n, l) => n + l.mesh.geometry.drawRange.count / 3, 0),
      pointLightCount,
      lights: this.#materials.air.x,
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
