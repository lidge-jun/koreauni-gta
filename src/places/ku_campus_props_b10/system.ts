/**
 * Runtime of 'ku_campus_props_b10'. Each of the four models is loaded once and cloned for its spots; the clones share geometry and material, so
 * the detail warmup gets every one of the twenty ready with four rehearsals. Decoration only: no light, no shadow casting, nothing for the
 * physics. Without the files the group stays empty.
 */
import { Group, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Services } from '../../contracts/loop.ts';
import type { WorldQuery } from '../../contracts/world.ts';
import { CULL_DISTANCE_M, MODULE_NAME, pointOf, PROP_KINDS, PROP_SITES, PROPS, SINK_M } from './sites.ts';
import type { PropKind, PropSite } from './sites.ts';

export type PropServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'assets' | 'camera'>>;
/** absent: the file is not there or could not be read, so nothing is drawn. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'absent';

export interface PropStats {
  readonly placed: number;
  readonly visible: number;
  readonly load: Readonly<Record<PropKind, LoadState>>;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly disposed: boolean;
}

const LIMIT_SQ = CULL_DISTANCE_M * CULL_DISTANCE_M;
/** Steps on each side of the footprint at which the ground is read. An even number, so that the middle and the corners are among them. */
const STEPS = 6;

/**
 * Stands a prop on its ground. Null where a part of the ground is missing or a number is not finite.
 *
 * Coffee carts touch the ground at four points. They take the plane that fits the ground at these four best, so the body stays rigid and
 * tilts with the ground. Bollards, mailboxes and newspaper stands stay plumb and go down to the lowest ground of their footprint, so none
 * of their edges hangs in the air.
 */
export function seat(world: Pick<WorldQuery, 'ground'>, site: PropSite): Matrix4 | null {
  if (![site.x, site.z, site.yaw, site.lift].every(Number.isFinite)) return null;
  const { width, depth, contact } = PROPS[site.kind];
  let low = Infinity;
  for (let i = 0; i <= STEPS; i++) for (let k = 0; k <= STEPS; k++) {
    const [x, z] = pointOf(site, width * (i / STEPS - 0.5), depth * (k / STEPS - 0.5)), y = world.ground(x, z)?.y;
    if (y === undefined || !Number.isFinite(y)) return null;
    low = Math.min(low, y);
  }
  if (!contact) return new Matrix4().makeRotationY(site.yaw).setPosition(site.x, low - SINK_M + site.lift, site.z);
  const { halfTrack, front, back } = contact, base = front - back;
  const read = (u: number, v: number): number => { const [x, z] = pointOf(site, u, v); return world.ground(x, z)?.y ?? Number.NaN; };
  const fl = read(halfTrack, front), fr = read(-halfTrack, front), bl = read(halfTrack, back), br = read(-halfTrack, back);
  // The best plane through the corners of a rectangle: slopes from the middles of opposite sides, height from the mean.
  const slopeU = (fl + bl - fr - br) / (4 * halfTrack), slopeV = (fl + fr - bl - br) / (2 * base), y = (fl + fr + bl + br) / 4 - (slopeV * (front + back)) / 2;
  if (!Number.isFinite(y)) return null;
  const sin = Math.sin(site.yaw), cos = Math.cos(site.yaw);
  const ahead = new Vector3(sin, slopeV, cos).normalize(), left = new Vector3(cos, slopeU, -sin), up = new Vector3().crossVectors(ahead, left).normalize();
  left.crossVectors(up, ahead);
  return new Matrix4().makeBasis(left, up, ahead).setPosition(site.x, y + site.lift, site.z);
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

export class CampusPropsB10System {
  readonly root = new Group();

  private readonly s: PropServices;
  private readonly sites: readonly PropSite[];
  /** Both lists run side by side, so that culling needs no lookup. */
  private readonly placed: PropSite[] = [];
  private readonly bodies: Object3D[] = [];
  /** Loaded models. They stay out of the scene, only their clones are drawn. */
  private readonly models: Object3D[] = [];
  private readonly state: Record<PropKind, LoadState> = { tiger_bollard: 'idle', mailbox: 'idle', newspaper_stand: 'idle', coffee_cart: 'idle' };
  private loading: Promise<void> | null = null;
  private disposed = false;

  constructor(s: PropServices, sites: readonly PropSite[] = PROP_SITES) {
    this.s = s;
    this.sites = sites;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    s.scene.add(this.root);
  }

  /** Asks for the four models, each exactly once. Never rejects: a model that is not there leaves its spots empty. */
  load(): Promise<void> {
    this.loading ??= Promise.all(PROP_KINDS.map((k) => this.fetch(k))).then(() => undefined);
    return this.loading;
  }

  private async fetch(kind: PropKind): Promise<void> {
    const { assets } = this.s, id = PROPS[kind].asset;
    if (this.disposed) return;
    if (!assets?.has(id)) { this.state[kind] = 'absent'; return; }
    this.state[kind] = 'loading';
    let model: Object3D | undefined;
    // A build may come without these files. A failed request is dropped by the asset port itself, so there is nothing to release.
    try { model = (await assets.load<GLTF>(id))?.scene; } catch { this.state[kind] = 'absent'; return; }
    if (this.disposed) {
      // dispose() has released the id already; what arrives late is freed here.
      if (model) free(model);
      return;
    }
    if (!model || meshesOf(model).length === 0) { this.state[kind] = 'absent'; assets.release(id); return; }
    this.models.push(model);
    this.state[kind] = 'ready';
    for (const site of this.sites) if (site.kind === kind) this.place(site, model);
    this.updateCulling();
  }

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

  /** Runs in every frame and allocates nothing. A camera without a finite place keeps the last picture. */
  updateCulling(): void {
    const eye = this.s.camera?.position;
    if (this.disposed || !eye || !Number.isFinite(eye.x) || !Number.isFinite(eye.z)) return;
    for (let i = 0; i < this.bodies.length; i++) {
      const site = this.placed[i]!, dx = site.x - eye.x, dz = site.z - eye.z;
      this.bodies[i]!.visible = dx * dx + dz * dz <= LIMIT_SQ;
    }
  }

  get isDisposed(): boolean { return this.disposed; }

  /** Groups on the map, by the id of their spot. */
  placements(): ReadonlyMap<string, Object3D> { return new Map(this.placed.map((q, i) => [q.id, this.bodies[i]!])); }

  stats(): PropStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      placed: this.bodies.length, visible: this.bodies.filter((b) => b.visible).length, load: { ...this.state }, pointLightCount, colliderCount: 0, disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const k of PROP_KINDS) if (this.state[k] === 'loading' || this.state[k] === 'ready') this.s.assets?.release(PROPS[k].asset);
    for (const m of this.models) free(m);
    this.models.length = this.bodies.length = this.placed.length = 0;
    this.root.clear();
    this.root.removeFromParent();
  }
}
