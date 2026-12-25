/**
 * Runtime of 'campus_terraces': five InstancedMeshes that share one material and one atlas.
 * Decoration only: no lights, no shadow casting and nothing for the physics.
 */
import { Box3, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node, Texture } from 'three/webgpu';
import { attribute, float, mix, step, texture, uniform, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { createAtlas } from './atlas.ts';
import { buildBicycle, buildPergola, buildRack, buildRecycling, buildStudyTable, RACK_SLOTS } from './geometry.ts';
import { fitBed, matrixOn } from './pose.ts';
import type { Bed } from './pose.ts';
import { bicyclesOf, CULL_DISTANCE_M, EXTENTS, MODULE_NAME, TERRACE_SITES, tintsOf } from './sites.ts';
import type { TerraceKind, TerraceSite } from './sites.ts';

export type TerraceServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
export type LayerName = TerraceKind | 'bicycle';

export interface PlacedProp {
  readonly layer: LayerName;
  /** The site it stands on; a bicycle belongs to its rack. */
  readonly site: TerraceSite;
  readonly bed: Bed;
  readonly matrix: Matrix4;
  /** sRGB hex. */
  readonly tintA: number;
  readonly tintB: number;
}
export interface TerraceStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly instances: number;
  readonly visibleInstances: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly night: number;
  readonly wetness: number;
  readonly disposed: boolean;
}

const LAYERS: readonly { readonly name: LayerName; readonly build: () => BufferGeometry }[] = [
  { name: 'study_table', build: buildStudyTable },
  { name: 'bicycle_rack', build: buildRack },
  { name: 'bicycle', build: buildBicycle },
  { name: 'recycling', build: buildRecycling },
  { name: 'pergola', build: buildPergola },
];

/** One list of numbers per instance: everything as placed, and what the graphics card gets. */
interface Column { readonly size: number; readonly all: Float32Array; readonly shown: InstancedBufferAttribute }
interface Layer {
  readonly mesh: InstancedMesh;
  readonly placed: readonly PlacedProp[];
  readonly columns: readonly Column[];
  /** 1 for every instance that is drawn at the moment. */
  readonly active: Uint8Array;
  readonly box: Box3;
  readonly sphere: Sphere;
}

/** Strength of lamp strips and laptop screens by day and in the middle of the night. */
export const GLOW_DAY = 0.12;
export const GLOW_NIGHT = 1.35;
/** A bicycle stands this far beside its hoop and leans against it. Metres and radians. */
const BESIDE_HOOP_M = 0.09;
const LEAN = 0.05;
const TMP = new Vector3();
const share = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** All props with their final matrices. Sites without solid ground or with broken numbers are left out. */
export function placeProps(world: Services['world'], sites: readonly TerraceSite[] = TERRACE_SITES): PlacedProp[] {
  const out: PlacedProp[] = [];
  for (const site of sites) {
    const { halfW, halfD } = EXTENTS[site.kind];
    const bed = fitBed(world, site, halfW, halfD);
    if (!bed) continue;
    const matrix = matrixOn(site, bed);
    const [tintA, tintB] = tintsOf(site);
    out.push({ layer: site.kind, site, bed, matrix, tintA, tintB });
    for (const b of bicyclesOf(site)) {
      const local = new Matrix4().makeTranslation(RACK_SLOTS[b.slot]! + BESIDE_HOOP_M, 0, b.shift);
      local.multiply(new Matrix4().makeRotationZ(LEAN)).multiply(new Matrix4().makeRotationY(b.reversed ? Math.PI : 0));
      out.push({ layer: 'bicycle', site, bed, matrix: local.premultiply(matrix), tintA: b.tint, tintB: 0xffffff });
    }
  }
  return out;
}

export class CampusTerracesSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedProp[];
  readonly atlas: Texture;
  readonly material: MeshStandardNodeMaterial;

  private readonly s: TerraceServices;
  private readonly layers: Layer[] = [];
  private readonly night = uniform(0);
  private readonly wet = uniform(0);
  private disposed = false;

  constructor(s: TerraceServices, sites: readonly TerraceSite[] = TERRACE_SITES) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.placements = placeProps(s.world, sites);
    this.atlas = createAtlas();
    this.material = this.paint();
    for (const { name, build } of LAYERS) this.buildLayer(name, build);
    s.scene.add(this.root);
    this.reset();
  }

  /** Colour, roughness and metalness come from the corners, the picture from the atlas, two tints from the instance. */
  private paint(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.shared' });
    const map = attribute<'vec4'>('aMap', 'vec4');
    const paint = attribute<'vec4'>('aPaint', 'vec4');
    const ink = map.w;
    const between = (lo: number, hi: number) => step(float(lo), ink).mul(float(1).sub(step(float(hi), ink)));
    const white = vec3(1, 1, 1);
    const tint = mix(white, attribute<'vec3'>('aTintA', 'vec3'), between(0.5, 1.5)).mul(mix(white, attribute<'vec3'>('aTintB', 'vec3'), between(1.5, 2.5)));
    const base = texture(this.atlas, map.xy).rgb.mul(paint.xyz).mul(tint);
    // Rain darkens wood, stone and cloth and makes them shine.
    m.colorNode = base.mul(float(1).sub(this.wet.mul(0.22))) as Node<'vec3'>;
    m.roughnessNode = paint.w.mul(float(1).sub(this.wet.mul(0.4)));
    m.metalnessNode = map.z;
    m.emissiveNode = base.mul(step(float(2.5), ink)).mul(mix(float(GLOW_DAY), float(GLOW_NIGHT), this.night)) as Node<'vec3'>;
    return m;
  }

  private buildLayer(name: LayerName, build: () => BufferGeometry): void {
    const placed = this.placements.filter((p) => p.layer === name);
    const n = placed.length;
    if (n === 0) return;
    const geometry = build();
    const mesh = new InstancedMesh(geometry, this.material, n);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;

    const matrices = new Float32Array(n * 16);
    const tintA = new Float32Array(n * 3);
    const tintB = new Float32Array(n * 3);
    const colour = new Color();
    placed.forEach((p, i) => {
      p.matrix.toArray(matrices, i * 16);
      colour.setHex(p.tintA).toArray(tintA, i * 3);
      colour.setHex(p.tintB).toArray(tintB, i * 3);
    });
    const column = (all: Float32Array, size: number): Column => ({ all, size, shown: new InstancedBufferAttribute(all.slice(), size) });
    const columns = [column(matrices, 16), column(tintA, 3), column(tintB, 3)] as const;
    mesh.instanceMatrix = columns[0].shown;
    geometry.setAttribute('aTintA', columns[1].shown);
    geometry.setAttribute('aTintB', columns[2].shown);

    const box = new Box3();
    const sphere = new Sphere();
    mesh.boundingBox = box;
    mesh.boundingSphere = sphere;
    this.layers.push({ mesh, placed, columns, active: new Uint8Array(n).fill(1), box, sphere });
    this.root.add(mesh);
  }

  private fitBounds(layer: Layer): void {
    const reach = layer.mesh.geometry.boundingSphere!;
    layer.box.makeEmpty();
    layer.placed.forEach((p, i) => {
      if (!layer.active[i]) return;
      TMP.copy(reach.center).applyMatrix4(p.matrix);
      // A slope stretches a prop by a few per cent.
      const r = reach.radius * 1.1;
      layer.box.min.min(TMP.addScalar(-r));
      layer.box.max.max(TMP.addScalar(2 * r));
    });
    if (layer.box.isEmpty()) layer.sphere.makeEmpty();
    else layer.box.getBoundingSphere(layer.sphere);
  }

  /** Keeps what stands within CULL_DISTANCE_M on the ground plane. Buffers change only when that set does. */
  updateCulling(camX = this.s.camera?.position.x, camZ = this.s.camera?.position.z, force = false): void {
    if (this.disposed) return;
    const known = camX !== undefined && camZ !== undefined && Number.isFinite(camX) && Number.isFinite(camZ);
    if (!known && !force) return;
    for (const layer of this.layers) {
      const { mesh, placed, active, columns } = layer;
      let changed = force;
      placed.forEach(({ matrix }, i) => {
        const on = !known || (matrix.elements[12]! - camX) ** 2 + (matrix.elements[14]! - camZ) ** 2 <= CULL_DISTANCE_M ** 2 ? 1 : 0;
        if (on === active[i]) return;
        active[i] = on;
        changed = true;
      });
      if (!changed) continue;
      let count = 0;
      for (let i = 0; i < placed.length; i++) {
        if (!active[i]) continue;
        for (const { size, all, shown } of columns) for (let k = 0; k < size; k++) shown.array[count * size + k] = all[i * size + k]!;
        count++;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      for (const { shown } of columns) shown.needsUpdate = true;
      this.fitBounds(layer);
    }
  }

  /** Lamps and screens follow the night, surfaces the rain. */
  updateEnvironment(): void {
    if (this.disposed) return;
    this.night.value = share(this.s.environment?.night);
    this.wet.value = share(this.s.environment?.wetness);
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    this.updateEnvironment();
    this.updateCulling(this.s.camera?.position.x, this.s.camera?.position.z, true);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
  get meshes(): readonly InstancedMesh[] {
    return this.layers.map((l) => l.mesh);
  }
  visiblePlacements(): PlacedProp[] {
    return this.layers.flatMap((l) => l.placed.filter((_, i) => l.active[i] === 1));
  }

  stats(): TerraceStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const shown = this.layers.filter((l) => l.mesh.visible && l.mesh.count > 0);
    return {
      drawCalls: this.layers.length,
      visibleDrawCalls: shown.length,
      instances: this.layers.reduce((n, l) => n + l.placed.length, 0),
      visibleInstances: shown.reduce((n, l) => n + l.mesh.count, 0),
      visibleTriangles: shown.reduce((n, l) => n + (l.mesh.count * l.mesh.geometry.index!.count) / 3, 0),
      pointLightCount,
      colliderCount: 0,
      night: this.night.value,
      wetness: this.wet.value,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const { mesh } of this.layers) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.layers.length = 0;
    this.material.dispose();
    this.atlas.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
