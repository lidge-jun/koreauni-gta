/**
 * Runtime of 'ku_campus_props_b14'. Each of the four models comes in two files: LOD1, which is loaded at the start and drawn from afar, and LOD0,
 * which is loaded when the camera first comes near one of its spots and drawn close up. Every file is loaded once and cloned for its spots, and the
 * clones share geometry and material. Decoration only: no light, no shadow casting, nothing for the physics. Without the files the group stays empty.
 */
import { Group, Matrix4, Mesh } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Services } from '../../contracts/loop.ts';
import type { WorldQuery } from '../../contracts/world.ts';
import { CULL_DISTANCE_M, LOD0_ENTER_M, LOD0_FETCH_M, LOD0_LEAVE_M, MODULE_NAME, pointOf, PROP_KINDS, PROP_SITES, PROPS, SINK_M } from './sites.ts';
import type { PropKind, PropSite } from './sites.ts';

export type PropServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'assets' | 'camera'>>;
/** absent: the file is not there or could not be read, so nothing is drawn from it. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'absent';

export interface PropStats {
  readonly placed: number;
  readonly visible: number;
  /** Props of which LOD0 is shown. */
  readonly detailed: number;
  readonly lod1: Readonly<Record<PropKind, LoadState>>;
  readonly lod0: Readonly<Record<PropKind, LoadState>>;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly disposed: boolean;
}

/** The manifest names LOD1 as the file of the asset and LOD0 as its first further level, so the asset port counts them the other way round. */
const LOD1_FILE = 0;
const LOD0_FILE = 1;
const CULL_SQ = CULL_DISTANCE_M * CULL_DISTANCE_M;
const FETCH_SQ = LOD0_FETCH_M * LOD0_FETCH_M;
const ENTER_SQ = LOD0_ENTER_M * LOD0_ENTER_M;
const LEAVE_SQ = LOD0_LEAVE_M * LOD0_LEAVE_M;
/**
 * Frames in which three.js has to come across the first LOD0 of a model before its LOD1 goes. The detail warmup hides a new mesh until its turn and
 * holds it back while its shaders are compiled, and the prop would be missing meanwhile. Clones of a warm mesh are drawn at once.
 */
export const HANDOVER_FRAMES = 30;
/** Steps on each side of the footprint at which the ground is read. An even number, so that the middle and the corners are among them. */
const STEPS = 6;

/**
 * Stands a prop on its ground. All four stay plumb and go down to the lowest ground of their footprint, so none of their feet or edges hangs in the
 * air. Null where a part of the ground is missing or a number is not finite.
 */
export function seat(world: Pick<WorldQuery, 'ground'>, site: PropSite): Matrix4 | null {
  if (![site.x, site.z, site.yaw, site.lift].every(Number.isFinite)) return null;
  const { width, depth } = PROPS[site.kind];
  let low = Infinity;
  for (let i = 0; i <= STEPS; i++) for (let k = 0; k <= STEPS; k++) {
    const [x, z] = pointOf(site, width * (i / STEPS - 0.5), depth * (k / STEPS - 0.5)), y = world.ground(x, z)?.y;
    if (y === undefined || !Number.isFinite(y)) return null;
    low = Math.min(low, y);
  }
  return new Matrix4().makeRotationY(site.yaw).setPosition(site.x, low - SINK_M + site.lift, site.z);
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

/** A copy for one spot. Nothing in it moves any more, so three.js need not work the matrices out in every frame. */
function copyOf(model: Object3D): Object3D {
  const copy = model.clone(true), lights: Object3D[] = [];
  copy.traverse((o) => {
    if ((o as { isLight?: boolean }).isLight) lights.push(o);
    o.castShadow = false;
    o.receiveShadow = (o as Mesh).isMesh === true;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  for (const l of lights) l.removeFromParent();
  return copy;
}

const perKind = <T>(value: T): Record<PropKind, T> => ({ pergola: value, parcel_kiosk: value, bell_pavilion: value, recycle_station: value });

export class CampusPropsB14System {
  readonly root = new Group();

  private readonly s: PropServices;
  private readonly sites: readonly PropSite[];
  /** These lists run side by side, so that a frame needs no lookup and allocates nothing. */
  private readonly placed: PropSite[] = [];
  private readonly bodies: Object3D[] = [];
  private readonly fars: Object3D[] = [];
  private readonly nears: (Object3D | null)[] = [];
  private readonly close: boolean[] = [];
  /** Loaded models. They stay out of the scene, only their clones are drawn. */
  private readonly models: Object3D[] = [];
  private readonly lod1 = perKind<LoadState>('idle');
  private readonly lod0 = perKind<LoadState>('idle');
  /** Whether three.js has come across a LOD0 of the model since the last frame, and in how many frames it has while one was wanted. */
  private readonly met = perKind(false);
  private readonly drawn = perKind(0);
  private loading: Promise<void> | null = null;
  private disposed = false;

  constructor(s: PropServices, sites: readonly PropSite[] = PROP_SITES) {
    this.s = s;
    this.sites = sites;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    s.scene.add(this.root);
  }

  /** Asks for LOD1 of the four models, each exactly once. Never rejects: a model that is not there leaves its spots empty. */
  load(): Promise<void> {
    this.loading ??= Promise.all(PROP_KINDS.map((k) => this.fetchFar(k))).then(() => undefined);
    return this.loading;
  }

  private async fetchFar(kind: PropKind): Promise<void> {
    const { assets } = this.s, id = PROPS[kind].asset;
    if (this.disposed) return;
    if (!assets?.has(id)) { this.lod1[kind] = 'absent'; return; }
    this.lod1[kind] = 'loading';
    let model: Object3D | undefined;
    // A build may come without these files. A failed request is dropped by the asset port itself, so there is nothing to release.
    try { model = (await assets.load<GLTF>(id, LOD1_FILE))?.scene; } catch { this.lod1[kind] = 'absent'; return; }
    if (this.disposed) {
      // dispose() has released the id already; what arrives late is freed here.
      if (model) free(model);
      return;
    }
    if (!model || meshesOf(model).length === 0) { this.lod1[kind] = 'absent'; assets.release(id); return; }
    this.models.push(model);
    this.lod1[kind] = 'ready';
    for (const site of this.sites) if (site.kind === kind) this.place(site, model);
    this.update();
  }

  private place(site: PropSite, model: Object3D): void {
    const matrix = seat(this.s.world, site);
    if (!matrix) return;
    const body = new Group(), far = copyOf(model);
    body.name = MODULE_NAME + '.' + site.id;
    far.name = 'lod1';
    body.matrixAutoUpdate = false;
    matrix.decompose(body.position, body.quaternion, body.scale);
    body.matrix.copy(matrix);
    body.add(far);
    this.root.add(body);
    body.updateMatrixWorld(true);
    this.placed.push(site);
    this.bodies.push(body);
    this.fars.push(far);
    this.nears.push(null);
    this.close.push(false);
  }

  /** Asked for once, by the first frame near one of the spots. Where LOD0 is missing, LOD1 stays. */
  private async fetchNear(kind: PropKind): Promise<void> {
    const assets = this.s.assets!, id = PROPS[kind].asset;
    this.lod0[kind] = 'loading';
    let model: Object3D | undefined;
    try {
      // Without further levels the asset port would hand out LOD1 a second time.
      if (!assets.entry(id).lods?.length) { this.lod0[kind] = 'absent'; return; }
      model = (await assets.load<GLTF>(id, LOD0_FILE))?.scene;
    } catch { this.lod0[kind] = 'absent'; return; }
    if (this.disposed) { if (model) free(model); return; }
    if (!model || meshesOf(model).length === 0) { this.lod0[kind] = 'absent'; return; }
    this.models.push(model);
    this.lod0[kind] = 'ready';
    const meet = (): void => { this.met[kind] = true; };
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.placed[i]!.kind !== kind) continue;
      const near = copyOf(model), body = this.bodies[i]!;
      near.name = 'lod0';
      near.visible = false;
      for (const m of meshesOf(near)) m.onBeforeRender = meet;
      body.add(near);
      near.updateMatrixWorld(true);
      this.nears[i] = near;
    }
    this.update();
  }

  /** Runs in every frame and allocates nothing but the one request for each LOD0. A camera without a finite place keeps the last picture. */
  update(): void {
    const eye = this.s.camera?.position;
    if (this.disposed || !eye || !Number.isFinite(eye.x) || !Number.isFinite(eye.z)) return;
    for (let i = 0; i < this.bodies.length; i++) {
      const site = this.placed[i]!, near = this.nears[i], dx = site.x - eye.x, dz = site.z - eye.z, d = dx * dx + dz * dz, close = d <= (this.close[i] ? LEAVE_SQ : ENTER_SQ);
      this.bodies[i]!.visible = d <= CULL_SQ;
      this.close[i] = close;
      if (d <= FETCH_SQ && this.lod0[site.kind] === 'idle') void this.fetchNear(site.kind);
      if (!near) continue;
      if (close && this.met[site.kind] && this.drawn[site.kind] < HANDOVER_FRAMES) this.drawn[site.kind]++;
      near.visible = close;
      this.fars[i]!.visible = !close || this.drawn[site.kind] < HANDOVER_FRAMES;
    }
    this.met.pergola = this.met.parcel_kiosk = this.met.bell_pavilion = this.met.recycle_station = false;
  }

  get isDisposed(): boolean { return this.disposed; }

  /** Groups on the map, by the id of their spot. */
  placements(): ReadonlyMap<string, Object3D> { return new Map(this.placed.map((q, i) => [q.id, this.bodies[i]!])); }

  stats(): PropStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      placed: this.bodies.length, visible: this.bodies.filter((b) => b.visible).length, detailed: this.nears.filter((n, i) => n?.visible === true && this.bodies[i]!.visible).length,
      lod1: { ...this.lod1 }, lod0: { ...this.lod0 }, pointLightCount, colliderCount: 0, disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // This lets go of both files of a model.
    for (const k of PROP_KINDS) if (this.lod1[k] === 'loading' || this.lod1[k] === 'ready') this.s.assets?.release(PROPS[k].asset);
    for (const m of this.models) free(m);
    this.models.length = this.placed.length = this.bodies.length = this.fars.length = this.nears.length = this.close.length = 0;
    this.root.clear();
    this.root.removeFromParent();
  }
}
