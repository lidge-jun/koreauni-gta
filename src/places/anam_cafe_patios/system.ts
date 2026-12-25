/**
 * Runtime of 'anam_cafe_patios': four InstancedMeshes that share one material, one atlas and one emissive map.
 * Decoration only: no lights, no shadow casting, nothing for the physics and no key. update() creates no objects.
 */
import { Box3, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, mix, texture, uniform, uv } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { createAtlas } from './atlas.ts';
import type { PatioAtlas } from './atlas.ts';
import { buildChair, buildRoundTable, buildSetting, buildSquareTable } from './geometry.ts';
import { CHAIR_TURN, CHAIR_U_M, chairTintOf, CULL_DISTANCE_M, GLOW_FROM, GLOW_FULL, HALF_D_M, HALF_W_M, MODULE_NAME, PATIO_SITES } from './sites.ts';
import type { PatioSite } from './sites.ts';

export type PatioServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
export type PatioPart = 'table_round' | 'table_square' | 'chair' | 'setting';

export interface PlacedPart {
  readonly part: PatioPart;
  readonly site: PatioSite;
  readonly matrix: Matrix4;
  /** sRGB. */ readonly tint: number;
}
export interface PatioStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly instances: number;
  readonly visibleInstances: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  /** 0 by day, 1 when the table lamps are fully lit. */ readonly glow: number;
  readonly wetness: number;
  readonly disposed: boolean;
}

/** Strength of the emissive map at full night. Lamps of shops use up to 3. */
export const LAMP_GLOW = 2.1;
/** What rain does to a table top: how much darker it gets, and how smooth. */
export const WET_DARKER = 0.34;
export const WET_ROUGHNESS = 0.06;

const LAYERS: readonly { readonly part: PatioPart; readonly build: () => BufferGeometry }[] = [
  { part: 'table_round', build: buildRoundTable },
  { part: 'table_square', build: buildSquareTable },
  { part: 'chair', build: buildChair },
  { part: 'setting', build: buildSetting },
];

/** One list of numbers per instance: everything as placed, and what the graphics card gets. */
interface Column { readonly size: number; readonly all: Float32Array; readonly shown: InstancedBufferAttribute }
interface Layer {
  readonly mesh: InstancedMesh;
  readonly placed: readonly PlacedPart[];
  readonly matrices: Column;
  readonly tints: Column;
  /** 1 for every instance that is drawn at the moment. */ readonly active: Uint8Array;
  readonly box: Box3;
  readonly sphere: Sphere;
}

const share = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
/** 0 up to night = GLOW_FROM, 1 from GLOW_FULL on, without a jump in between. */
export function glowOf(night: number | undefined): number {
  const t = share((share(night) - GLOW_FROM) / (GLOW_FULL - GLOW_FROM));
  return t * t * (3 - 2 * t);
}

/** Samples on each side of the plan. */
const SAMPLES_U = 8;
const SAMPLES_V = 4;
/** The plane that fits the drawn pavement below a whole set, or null where a part of it has no ground. */
export function groundMatrix(world: Services['world'], q: PatioSite): Matrix4 | null {
  if (![q.x, q.z, q.yaw, q.lift].every(Number.isFinite)) return null;
  const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
  let [sum, su, sv, uu, vv, n] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i <= SAMPLES_U; i++) {
    for (let k = 0; k <= SAMPLES_V; k++) {
      const u = HALF_W_M * ((2 * i) / SAMPLES_U - 1);
      const v = HALF_D_M * ((2 * k) / SAMPLES_V - 1);
      const y = world.ground(q.x + u * cos + v * sin, q.z - u * sin + v * cos)?.y ?? Number.NaN;
      if (!Number.isFinite(y)) return null;
      // The samples lie symmetrically about the middle, so height and both slopes separate.
      sum += y;
      su += u * y;
      sv += v * y;
      uu += u * u;
      vv += v * v;
      n++;
    }
  }
  return new Matrix4().makeBasis(new Vector3(cos, su / uu, -sin), new Vector3(0, 1, 0), new Vector3(sin, sv / vv, cos)).setPosition(q.x, sum / n + q.lift, q.z);
}

/** All furniture with its final matrices. Sites without solid ground or with broken numbers are left out. */
export function placeParts(world: Services['world'], sites: readonly PatioSite[] = PATIO_SITES): PlacedPart[] {
  const out: PlacedPart[] = [];
  for (const site of sites) {
    const ground = groundMatrix(world, site);
    if (!ground) continue;
    // Every other set is turned round, so that lamp and pot do not always stand on the same side.
    const top = ground.clone().multiply(new Matrix4().makeRotationY(site.turned ? Math.PI : 0));
    out.push({ part: site.table === 'round' ? 'table_round' : 'table_square', site, matrix: top, tint: 0xffffff });
    out.push({ part: 'setting', site, matrix: top.clone(), tint: 0xffffff });
    for (const e of [-1, 1]) {
      // Both chairs look at the table and a little towards the street.
      const local = new Matrix4().makeRotationY(e * (-Math.PI / 2 + CHAIR_TURN)).setPosition(e * CHAIR_U_M, 0, 0);
      out.push({ part: 'chair', site, matrix: local.premultiply(ground), tint: chairTintOf(site) });
    }
  }
  return out;
}

export class AnamCafePatiosSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedPart[];
  readonly atlas: PatioAtlas;
  readonly material: MeshStandardNodeMaterial;

  private readonly s: PatioServices;
  private readonly layers: Layer[] = [];
  private readonly wet = uniform(0);
  private readonly spot = new Vector3();
  private glow = 0;
  /** What the environment said last. */
  private night: number | undefined;
  private wetness: number | undefined;
  private disposed = false;

  constructor(s: PatioServices, sites: readonly PatioSite[] = PATIO_SITES) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.placements = placeParts(s.world, sites);
    this.atlas = createAtlas();
    this.material = this.paint();
    for (const { part, build } of LAYERS) this.buildLayer(part, build);
    s.scene.add(this.root);
    this.reset();
  }

  /** The colour of the corners and of the instance are multiplied by three.js itself. The emissive map gives off light on its own. */
  private paint(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.shared', vertexColors: true, emissive: 0xffffff, emissiveMap: this.atlas.glow, emissiveIntensity: 0 });
    const surface = attribute<'vec3'>('aSurface', 'vec3');
    const soaked = this.wet.mul(surface.z);
    m.colorNode = texture(this.atlas.map, uv()).rgb.mul(float(1).sub(soaked.mul(WET_DARKER))) as Node<'vec3'>;
    m.roughnessNode = mix(surface.x, float(WET_ROUGHNESS), soaked.mul(0.9));
    m.metalnessNode = surface.y;
    return m;
  }

  private buildLayer(part: PatioPart, build: () => BufferGeometry): void {
    const placed = this.placements.filter((p) => p.part === part);
    const n = placed.length;
    if (n === 0) return;
    const geometry = build();
    const mesh = new InstancedMesh(geometry, this.material, n);
    mesh.name = MODULE_NAME + '.' + part;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;

    const all = new Float32Array(n * 16);
    const tint = new Float32Array(n * 3);
    const colour = new Color();
    placed.forEach((p, i) => {
      p.matrix.toArray(all, i * 16);
      colour.setHex(p.tint).toArray(tint, i * 3);
    });
    const column = (list: Float32Array, size: number): Column => ({ all: list, size, shown: new InstancedBufferAttribute(list.slice(), size) });
    const matrices = column(all, 16);
    const tints = column(tint, 3);
    mesh.instanceMatrix = matrices.shown;
    mesh.instanceColor = tints.shown;

    const box = new Box3();
    const sphere = new Sphere();
    mesh.boundingBox = box;
    mesh.boundingSphere = sphere;
    this.layers.push({ mesh, placed, matrices, tints, active: new Uint8Array(n).fill(1), box, sphere });
    this.root.add(mesh);
  }

  /** Call once per frame, after the camera. Buffers are written only when the set of near things changes. */
  update(): void {
    if (this.disposed) return;
    const { environment } = this.s;
    const night = environment?.night;
    const wetness = environment?.wetness;
    // A number that stays the same is not worked out again, because a new one makes garbage.
    if (night !== this.night) {
      this.night = night;
      this.glow = glowOf(night);
      this.material.emissiveIntensity = this.glow * LAMP_GLOW;
    }
    if (wetness !== this.wetness) {
      this.wetness = wetness;
      this.wet.value = share(wetness);
    }
    this.cull(false);
  }

  /** Keeps the sets within CULL_DISTANCE_M on the ground plane. A camera without a place changes nothing unless force is set. */
  private cull(force: boolean): void {
    const eye = this.s.camera?.position;
    const camX = eye ? eye.x : Number.NaN;
    const camZ = eye ? eye.z : Number.NaN;
    const known = Number.isFinite(camX) && Number.isFinite(camZ);
    if (!known && !force) return;
    for (let k = 0; k < this.layers.length; k++) {
      const layer = this.layers[k]!;
      const { active, placed } = layer;
      let changed = force;
      for (let i = 0; i < placed.length; i++) {
        const { site } = placed[i]!;
        const dx = site.x - camX;
        const dz = site.z - camZ;
        const on = !known || dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M ? 1 : 0;
        if (on === active[i]) continue;
        active[i] = on;
        changed = true;
      }
      if (changed) this.show(layer);
    }
  }

  /** Copies the active instances to the front of the buffers and fits the bounds around them. */
  private show(layer: Layer): void {
    const { mesh, placed, active, matrices, tints, box, sphere } = layer;
    const reach = mesh.geometry.boundingSphere!;
    let count = 0;
    box.makeEmpty();
    for (let i = 0; i < placed.length; i++) {
      if (active[i] !== 1) continue;
      for (let k = 0; k < 16; k++) matrices.shown.array[count * 16 + k] = matrices.all[i * 16 + k]!;
      for (let k = 0; k < 3; k++) tints.shown.array[count * 3 + k] = tints.all[i * 3 + k]!;
      count++;
      // A slope stretches a shape by a few per cent.
      const r = reach.radius * 1.1;
      this.spot.copy(reach.center).applyMatrix4(placed[i]!.matrix);
      box.min.min(this.spot.addScalar(-r));
      box.max.max(this.spot.addScalar(2 * r));
    }
    if (count > 0) box.getBoundingSphere(sphere);
    else sphere.makeEmpty();
    mesh.count = count;
    mesh.visible = count > 0;
    matrices.shown.needsUpdate = true;
    tints.shown.needsUpdate = true;
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    if (this.disposed) return;
    this.update();
    this.cull(true);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
  get meshes(): readonly InstancedMesh[] {
    return this.layers.map((l) => l.mesh);
  }
  visibleParts(): PlacedPart[] {
    return this.layers.flatMap((l) => l.placed.filter((_, i) => l.active[i] === 1));
  }

  stats(): PatioStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const shown = this.layers.filter((l) => l.mesh.visible);
    return {
      drawCalls: this.layers.length,
      visibleDrawCalls: shown.length,
      instances: this.layers.reduce((n, l) => n + l.placed.length, 0),
      visibleInstances: shown.reduce((n, l) => n + l.mesh.count, 0),
      visibleTriangles: shown.reduce((n, l) => n + (l.mesh.count * l.mesh.geometry.index!.count) / 3, 0),
      pointLightCount,
      colliderCount: 0,
      glow: this.glow,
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
    this.atlas.map.dispose();
    this.atlas.glow.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
