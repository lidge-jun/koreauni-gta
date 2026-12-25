/**
 * Runtime of 'anam_alley_craft': four InstancedMeshes that share one material and one atlas.
 * Decoration only: no lights, no shadow casting and nothing for the physics. update() creates no objects.
 */
import { Box3, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node, Texture } from 'three/webgpu';
import { attribute, float, mix, step, texture, uniform, vec2, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { createAtlas, posterShift } from './atlas.ts';
import { buildAFrame, buildBollard, buildCabinet, buildHydrant } from './geometry.ts';
import { ALLEY_SITES, CULL_DISTANCE_M, EXTENTS, GLOW_FROM, GLOW_FULL, MODULE_NAME, tintOf } from './sites.ts';
import type { AlleyKind, AlleySite } from './sites.ts';

export type AlleyServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedSite {
  readonly site: AlleySite;
  readonly matrix: Matrix4;
}
export interface AlleyStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly instances: number;
  readonly visibleInstances: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  /** 0 by day, 1 at full night strength. */ readonly glow: number;
  readonly wetness: number;
  readonly disposed: boolean;
}

/** Light that posters and tape give off at night, as a part of their own colour. Shop signs use 1 and more. */
export const POSTER_GLOW = 0.16;
export const BAND_GLOW = 0.3;

const LAYERS: readonly { readonly kind: AlleyKind; readonly build: () => BufferGeometry }[] = [
  { kind: 'a_frame', build: buildAFrame },
  { kind: 'bollard', build: buildBollard },
  { kind: 'hydrant', build: buildHydrant },
  { kind: 'cabinet', build: buildCabinet },
];

interface Column { readonly size: number; readonly all: Float32Array; readonly shown: InstancedBufferAttribute }
interface Layer {
  readonly mesh: InstancedMesh;
  readonly placed: readonly PlacedSite[];
  readonly columns: readonly Column[];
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

/** Matrix of a site on the ground, or null where there is none. A-frames lie on the slope with all feet, the other things stand upright. */
function matrixOf(world: Services['world'], q: AlleySite): Matrix4 | null {
  if (![q.x, q.z, q.yaw, q.lift].every(Number.isFinite)) return null;
  const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
  const { halfW, halfD } = EXTENTS[q.kind];
  const height = (u: number, v: number): number => world.ground(q.x + u * cos + v * sin, q.z - u * sin + v * cos)?.y ?? Number.NaN;
  const [left, right, back, front] = [height(-halfW, 0), height(halfW, 0), height(0, -halfD), height(0, halfD)];
  const y = (left + right + back + front) / 4 + q.lift;
  if (!Number.isFinite(y)) return null;
  const [slopeU, slopeV] = q.kind === 'a_frame' ? [(right - left) / (2 * halfW), (front - back) / (2 * halfD)] : [0, 0];
  return new Matrix4().makeBasis(new Vector3(cos, slopeU, -sin), new Vector3(0, 1, 0), new Vector3(sin, slopeV, cos)).setPosition(q.x, y, q.z);
}

/** Sites without solid ground or with broken numbers are left out. */
export function placeSites(world: Services['world'], sites: readonly AlleySite[] = ALLEY_SITES): PlacedSite[] {
  const out: PlacedSite[] = [];
  for (const site of sites) {
    const matrix = matrixOf(world, site);
    if (matrix) out.push({ site, matrix });
  }
  return out;
}

export class AnamAlleySystem {
  readonly root = new Group();
  readonly placements: readonly PlacedSite[];
  readonly atlas: Texture;
  readonly material: MeshStandardNodeMaterial;

  private readonly s: AlleyServices;
  private readonly layers: Layer[] = [];
  private readonly glow = uniform(0);
  private readonly wet = uniform(0);
  private readonly spot = new Vector3();
  private disposed = false;

  constructor(s: AlleyServices, sites: readonly AlleySite[] = ALLEY_SITES) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.placements = placeSites(s.world, sites);
    this.atlas = createAtlas();
    this.material = this.paint();
    for (const { kind, build } of LAYERS) this.buildLayer(kind, build);
    s.scene.add(this.root);
    this.reset();
  }

  private paint(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.shared' });
    const map = attribute<'vec4'>('aMap', 'vec4');
    const paint = attribute<'vec4'>('aPaint', 'vec4');
    // Two numbers that pick the poster and three for the tint of the instance.
    const shift = attribute<'vec2'>('aPoster', 'vec2');
    const ink = map.w;
    const is = (n: number) => step(float(n - 0.5), ink).mul(float(1).sub(step(float(n + 0.5), ink)));
    const picture = texture(this.atlas, map.xy.add(shift.mul(is(2)) as unknown as ReturnType<typeof vec2>)).rgb;
    const base = picture.mul(paint.xyz).mul(mix(vec3(1, 1, 1), attribute<'vec3'>('aTint', 'vec3'), is(1)));
    // Rain darkens stone and paint a little and makes them shine.
    m.colorNode = base.mul(float(1).sub(this.wet.mul(0.18))) as Node<'vec3'>;
    m.roughnessNode = paint.w.mul(float(1).sub(this.wet.mul(0.4)));
    m.metalnessNode = map.z;
    m.emissiveNode = base.mul(is(2).mul(POSTER_GLOW).add(is(3).mul(BAND_GLOW)).mul(this.glow)) as Node<'vec3'>;
    return m;
  }

  private buildLayer(kind: AlleyKind, build: () => BufferGeometry): void {
    const placed = this.placements.filter((p) => p.site.kind === kind);
    const n = placed.length;
    if (n === 0) return;
    const geometry = build();
    const mesh = new InstancedMesh(geometry, this.material, n);
    mesh.name = MODULE_NAME + '.' + kind;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;

    const matrices = new Float32Array(n * 16);
    const tints = new Float32Array(n * 3);
    const posters = new Float32Array(n * 2);
    const colour = new Color();
    placed.forEach(({ site, matrix }, i) => {
      matrix.toArray(matrices, i * 16);
      colour.setHex(tintOf(site)).toArray(tints, i * 3);
      if (kind === 'a_frame') posters.set(posterShift(site.variant), i * 2);
    });
    const column = (all: Float32Array, size: number): Column => ({ all, size, shown: new InstancedBufferAttribute(all.slice(), size) });
    const columns = [column(matrices, 16), column(tints, 3), column(posters, 2)] as const;
    mesh.instanceMatrix = columns[0].shown;
    geometry.setAttribute('aTint', columns[1].shown);
    geometry.setAttribute('aPoster', columns[2].shown);

    const box = new Box3();
    const sphere = new Sphere();
    mesh.boundingBox = box;
    mesh.boundingSphere = sphere;
    this.layers.push({ mesh, placed, columns, active: new Uint8Array(n).fill(1), box, sphere });
    this.root.add(mesh);
  }

  /** Call once per frame, after the camera. Buffers are written only when the set of near things changes. */
  update(): void {
    if (this.disposed) return;
    const { camera, environment } = this.s;
    this.glow.value = glowOf(environment?.night);
    this.wet.value = share(environment?.wetness);
    if (camera) this.cull(camera.position.x, camera.position.z, false);
  }

  /** Keeps what stands within CULL_DISTANCE_M on the ground plane. A camera without a place changes nothing unless force is set. */
  private cull(camX: number, camZ: number, force: boolean): void {
    const known = Number.isFinite(camX) && Number.isFinite(camZ);
    if (!known && !force) return;
    for (let k = 0; k < this.layers.length; k++) {
      const layer = this.layers[k]!;
      const { active, placed } = layer;
      let changed = force;
      for (let i = 0; i < placed.length; i++) {
        const { x, z } = placed[i]!.site;
        const dx = x - camX;
        const dz = z - camZ;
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
    const { mesh, placed, active, columns, box, sphere } = layer;
    const reach = mesh.geometry.boundingSphere!;
    let count = 0;
    box.makeEmpty();
    for (let i = 0; i < placed.length; i++) {
      if (active[i] !== 1) continue;
      for (let c = 0; c < columns.length; c++) {
        const { size, all, shown } = columns[c]!;
        for (let k = 0; k < size; k++) shown.array[count * size + k] = all[i * size + k]!;
      }
      count++;
      // A slope stretches an A-frame by a few per cent.
      const r = reach.radius * 1.1;
      this.spot.copy(reach.center).applyMatrix4(placed[i]!.matrix);
      box.min.min(this.spot.addScalar(-r));
      box.max.max(this.spot.addScalar(2 * r));
    }
    if (count > 0) box.getBoundingSphere(sphere);
    else sphere.makeEmpty();
    mesh.count = count;
    mesh.visible = count > 0;
    for (let c = 0; c < columns.length; c++) columns[c]!.shown.needsUpdate = true;
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    if (this.disposed) return;
    this.update();
    const eye = this.s.camera?.position;
    this.cull(eye?.x ?? Number.NaN, eye?.z ?? Number.NaN, true);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
  get meshes(): readonly InstancedMesh[] {
    return this.layers.map((l) => l.mesh);
  }
  visibleSites(): AlleySite[] {
    return this.layers.flatMap((l) => l.placed.filter((_, i) => l.active[i] === 1).map((p) => p.site));
  }

  stats(): AlleyStats {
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
      glow: this.glow.value,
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
