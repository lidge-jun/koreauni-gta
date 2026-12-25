/**
 * Runtime of 'anam_v4_props_b2'. Each of the four models is loaded once and cloned for its spots; the clones share geometry and material.
 * Where a model is not to be had, a simple shape takes its place. Decoration only: no light, no shadow casting, nothing for the physics.
 */
import { Group, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Services } from '../../contracts/loop.ts';
import type { WorldQuery } from '../../contracts/world.ts';
import { buildFallback, buildLanternWindows } from './fallback.ts';
import { CULL_DISTANCE_M, MODULE_NAME, pointOf, PROP_KINDS, PROP_SITES, PROPS } from './sites.ts';
import type { PropKind, PropSite } from './sites.ts';

export type PropServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'assets' | 'camera' | 'environment'>>;
/** fallback: the file is not there or could not be read, so simple shapes stand at the spots. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'fallback';

export interface PropStats {
  readonly placed: number;
  readonly visible: number;
  readonly fallbacks: number;
  readonly load: Readonly<Record<PropKind, LoadState>>;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly disposed: boolean;
}

/** Strength of the windows of a stand-in lantern at full night. */
export const WINDOW_GLOW = 0.9;
const LIMIT_SQ = CULL_DISTANCE_M * CULL_DISTANCE_M;
/** Steps on each side of the footprint at which the ground is read. */
const STEPS = 6;

/**
 * Stands a prop on the plane that fits the ground below its footprint. The body stays rigid: it tilts by at most two degrees, nothing is sheared.
 * Null where a part of the ground is missing or a number is not finite.
 */
export function seat(world: Pick<WorldQuery, 'ground'>, site: PropSite): Matrix4 | null {
  if (![site.x, site.z, site.yaw, site.lift].every(Number.isFinite)) return null;
  const { width, depth } = PROPS[site.kind];
  let sum = 0, sumU = 0, sumV = 0, uu = 0, vv = 0, n = 0;
  for (let i = 0; i <= STEPS; i++) for (let k = 0; k <= STEPS; k++) {
    const u = width * (i / STEPS - 0.5), v = depth * (k / STEPS - 0.5), [x, z] = pointOf(site, u, v), y = world.ground(x, z)?.y;
    if (y === undefined || !Number.isFinite(y)) return null;
    sum += y; sumU += u * y; sumV += v * y; uu += u * u; vv += v * v; n++;
  }
  const sin = Math.sin(site.yaw), cos = Math.cos(site.yaw);
  const front = new Vector3(sin, sumV / vv, cos).normalize(), side = new Vector3(cos, sumU / uu, -sin), up = new Vector3().crossVectors(front, side).normalize();
  side.crossVectors(up, front);
  return new Matrix4().makeBasis(side, up, front).setPosition(site.x, sum / n + site.lift, site.z);
}

const meshesOf = (o: Object3D): Mesh[] => {
  const out: Mesh[] = [];
  o.traverse((c) => { if ((c as Mesh).isMesh) out.push(c as Mesh); });
  return out;
};

/** Frees what the clones of one model share. */
function free(model: Object3D): void {
  const geometries = new Set<BufferGeometry>(), materials = new Set<Material>(), textures = new Set<Texture>();
  for (const m of meshesOf(model)) {
    geometries.add(m.geometry);
    for (const q of Array.isArray(m.material) ? m.material : [m.material]) materials.add(q);
  }
  for (const m of materials) for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) textures.add(v as Texture);
  for (const r of [...geometries, ...materials, ...textures]) r.dispose();
}

export class V4PropsSystem {
  readonly root = new Group();

  private readonly s: PropServices;
  private readonly sites: readonly PropSite[];
  /** Both lists run side by side, so that culling needs no lookup. */
  private readonly placed: PropSite[] = [];
  private readonly bodies: Object3D[] = [];
  /** Loaded models and stand-ins. They stay out of the scene, only their clones are drawn. */
  private readonly models: Object3D[] = [];
  private readonly state: Record<PropKind, LoadState> = { coffee_kiosk: 'idle', recycling_station: 'idle', stone_lantern: 'idle', payphone_booth: 'idle' };
  private windows: MeshStandardMaterial | null = null;
  private loading: Promise<void> | null = null;
  /** Goes up with dispose(). A request that comes back to another life than its own has nothing to place any more. */
  private life = 0;
  private disposed = false;

  constructor(s: PropServices, sites: readonly PropSite[] = PROP_SITES) {
    this.s = s;
    this.sites = sites;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    s.scene.add(this.root);
  }

  /** Asks for the four models, each exactly once. Never rejects: a model that is not to be had is replaced by a simple shape. */
  load(): Promise<void> {
    this.loading ??= Promise.all(PROP_KINDS.map((k) => this.fetch(k))).then(() => undefined);
    return this.loading;
  }

  private async fetch(kind: PropKind): Promise<void> {
    const { assets } = this.s, id = PROPS[kind].asset, { life } = this;
    if (this.disposed) return;
    if (!assets?.has(id)) { this.standIn(kind); return; }
    this.state[kind] = 'loading';
    let model: Object3D | undefined;
    // A failed request is dropped by the asset port itself, so there is nothing to release.
    try { model = (await assets.load<GLTF>(id))?.scene; } catch { if (life === this.life) this.standIn(kind); return; }
    if (life !== this.life) {
      // dispose() has released the id already; what arrives late is freed here.
      if (model) free(model);
      return;
    }
    if (!model || meshesOf(model).length === 0) { assets.release(id); this.standIn(kind); return; }
    this.state[kind] = 'ready';
    this.placeAll(kind, model);
  }

  private standIn(kind: PropKind): void {
    const model = new Group(), body = new Mesh(buildFallback(kind), new MeshStandardMaterial({ name: MODULE_NAME + '.fallback', vertexColors: true, roughness: 0.8 }));
    body.name = MODULE_NAME + '.fallback.' + kind;
    model.add(body);
    if (kind === 'stone_lantern') {
      this.windows = new MeshStandardMaterial({ name: MODULE_NAME + '.fallback.windows', color: 0xe8d9b8, emissive: 0xffb45e, emissiveIntensity: 0, roughness: 0.9 });
      const pane = new Mesh(buildLanternWindows(), this.windows);
      pane.name = MODULE_NAME + '.fallback.windows';
      model.add(pane);
    }
    this.state[kind] = 'fallback';
    this.placeAll(kind, model);
  }

  private placeAll(kind: PropKind, model: Object3D): void {
    this.models.push(model);
    for (const site of this.sites) if (site.kind === kind) this.place(site, model);
  }

  /** A new body is visible until a frame finds it out of reach, so that the detail warmup comes across all four kinds. */
  private place(site: PropSite, model: Object3D): void {
    const matrix = seat(this.s.world, site);
    if (!matrix) return;
    const body = new Group(), copy = model.clone(true), lights: Object3D[] = [];
    body.name = MODULE_NAME + '.' + site.id;
    copy.traverse((o) => {
      if ((o as { isLight?: boolean }).isLight) lights.push(o);
      o.castShadow = false;
      o.receiveShadow = (o as Mesh).isMesh === true;
      // Nothing moves any more, so three.js need not work the matrices out in every frame.
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    for (const l of lights) l.removeFromParent();
    body.matrixAutoUpdate = false;
    matrix.decompose(body.position, body.quaternion, body.scale);
    body.matrix.copy(matrix);
    body.add(copy);
    this.root.add(body);
    body.updateMatrixWorld(true);
    this.placed.push(site);
    this.bodies.push(body);
  }

  /** Runs in every frame and allocates nothing. While the camera has no finite place everything stays visible. */
  update(): void {
    if (this.disposed) return;
    if (this.windows) {
      const night = this.s.environment?.night ?? 0;
      this.windows.emissiveIntensity = night > 0 ? Math.min(1, night) * WINDOW_GLOW : 0;
    }
    const eye = this.s.camera?.position;
    if (!eye) return;
    const known = Number.isFinite(eye.x) && Number.isFinite(eye.z);
    for (let i = 0; i < this.bodies.length; i++) {
      const site = this.placed[i]!, dx = site.x - eye.x, dz = site.z - eye.z;
      this.bodies[i]!.visible = !known || dx * dx + dz * dz <= LIMIT_SQ;
    }
  }

  get isDisposed(): boolean { return this.disposed; }

  /** Groups on the map, by the id of their spot. */
  placements(): ReadonlyMap<string, Object3D> { return new Map(this.placed.map((q, i) => [q.id, this.bodies[i]!])); }

  stats(): PropStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      placed: this.bodies.length, visible: this.bodies.filter((b) => b.visible).length, fallbacks: this.placed.filter((q) => this.state[q.kind] === 'fallback').length,
      load: { ...this.state }, pointLightCount, colliderCount: 0, disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.life++;
    for (const k of PROP_KINDS) if (this.state[k] === 'loading' || this.state[k] === 'ready') this.s.assets?.release(PROPS[k].asset);
    for (const m of this.models) free(m);
    this.windows = null;
    this.models.length = this.bodies.length = this.placed.length = 0;
    this.root.clear();
    this.root.removeFromParent();
  }
}
