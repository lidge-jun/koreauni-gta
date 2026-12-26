/**
 * Runtime of 'ku_campus_props_b11'. The light model (LOD1) of each kind is loaded once at the start and cloned for its spots. The full model (LOD0)
 * of a kind is asked for when the camera first comes near one of them. All clones of a file share geometry and material. Decoration only: no
 * light, no shadow casting, nothing for the physics. Without the files the group stays empty.
 */
import { Group, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Services } from '../../contracts/loop.ts';
import type { WorldQuery } from '../../contracts/world.ts';
import { CULL_DISTANCE_M, FULL_DISTANCE_M, LIGHT_DISTANCE_M, MODULE_NAME, pointOf, PROP_KINDS, PROP_SITES, PROPS, SINK_M } from './sites.ts';
import type { PropKind, PropSite } from './sites.ts';

export type PropServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'assets' | 'camera'>>;
/** absent: the file is not there or could not be read. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'absent';

export interface PropStats {
  readonly placed: number;
  readonly visible: number;
  /** Spots that show the full model and nothing else. */
  readonly detailed: number;
  readonly light: Readonly<Record<PropKind, LoadState>>;
  readonly full: Readonly<Record<PropKind, LoadState>>;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly disposed: boolean;
}

/** One spot on the map. */
interface Place {
  readonly site: PropSite;
  readonly body: Group;
  readonly light: Object3D;
  full: Object3D | null;
  /** The camera is near enough for the full model. */
  near: boolean;
  /** Meshes of the full model that have not been on the picture yet. */
  unseen: number;
}

const CULL_SQ = CULL_DISTANCE_M * CULL_DISTANCE_M;
const FULL_SQ = FULL_DISTANCE_M * FULL_DISTANCE_M;
const LIGHT_SQ = LIGHT_DISTANCE_M * LIGHT_DISTANCE_M;
/** Number under which the asset port keeps the full model: the manifest names the light one first. */
const FULL_LOD = 1;
/** Steps on each side of the base at which the ground is read. An even number, so that the middle and the corners are among them. */
const STEPS = 6;

/**
 * Stands a prop on its ground. Null where a part of the ground is missing or a number is not finite.
 *
 * Benches and capsule toy stands touch the ground at four points. They take the plane that fits the ground at these four best, so the body
 * stays rigid and tilts with the ground. Sundials and mirrors stay plumb and go down to the lowest ground below their base, so none of its
 * edges hangs in the air. The post of a mirror stands beside the middle of the model, and only the ground below its plate counts.
 */
export function seat(world: Pick<WorldQuery, 'ground'>, site: PropSite): Matrix4 | null {
  if (![site.x, site.z, site.yaw, site.lift].every(Number.isFinite)) return null;
  const { base, feet } = PROPS[site.kind];
  let low = Infinity;
  for (let i = 0; i <= STEPS; i++) for (let k = 0; k <= STEPS; k++) {
    const [x, z] = pointOf(site, base.x0 + ((base.x1 - base.x0) * i) / STEPS, base.z0 + ((base.z1 - base.z0) * k) / STEPS), y = world.ground(x, z)?.y;
    if (y === undefined || !Number.isFinite(y)) return null;
    low = Math.min(low, y);
  }
  if (!feet) return new Matrix4().makeRotationY(site.yaw).setPosition(site.x, low - SINK_M + site.lift, site.z);
  const { halfTrack, front, back } = feet, length = front - back;
  const read = (u: number, v: number): number => { const [x, z] = pointOf(site, u, v); return world.ground(x, z)?.y ?? Number.NaN; };
  const fl = read(halfTrack, front), fr = read(-halfTrack, front), bl = read(halfTrack, back), br = read(-halfTrack, back);
  // The best plane through the corners of a rectangle: slopes from the middles of opposite sides, height from the mean.
  const slopeU = (fl + bl - fr - br) / (4 * halfTrack), slopeV = (fl + fr - bl - br) / (2 * length), y = (fl + fr + bl + br) / 4 - (slopeV * (front + back)) / 2;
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

/** A clone that stands still, casts no shadow and has no lamp. */
function copyOf(model: Object3D): Object3D {
  const copy = model.clone(true), lights: Object3D[] = [];
  copy.traverse((o) => {
    if ((o as { isLight?: boolean }).isLight) lights.push(o);
    o.castShadow = false;
    o.receiveShadow = (o as Mesh).isMesh === true;
    // Nothing moves any more, so three.js need not work the matrices out in every frame.
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  for (const l of lights) l.removeFromParent();
  return copy;
}

const drawCalls = (renderer: unknown): number => (renderer as { info: { render: { drawCalls: number } } }).info.render.drawCalls;

/**
 * Counts a place down as the meshes of its full model come onto the picture. The renderer leaves a mesh out while its shaders are being
 * compiled, and the detail warmup hides it until its turn, so being visible does not mean being drawn. Only a draw call does.
 */
function watch(place: Place, full: Object3D): void {
  for (const m of meshesOf(full)) {
    place.unseen++;
    let calls = 0, drawn = false;
    m.onBeforeRender = (renderer) => { calls = drawCalls(renderer); };
    m.onAfterRender = (renderer) => { if (!drawn && drawCalls(renderer) > calls) { drawn = true; place.unseen--; } };
  }
}

const states = (): Record<PropKind, LoadState> => ({ sundial: 'idle', convex_mirror: 'idle', capsule_stand: 'idle', granite_bench: 'idle' });

export class CampusPropsB11System {
  readonly root = new Group();

  private readonly s: PropServices;
  private readonly sites: readonly PropSite[];
  private readonly places: Place[] = [];
  /** Loaded models. They stay out of the scene, only their clones are drawn. */
  private readonly models: Object3D[] = [];
  private readonly light = states();
  private readonly full = states();
  private loading: Promise<void> | null = null;
  private readonly asked: Promise<void>[] = [];
  private disposed = false;

  constructor(s: PropServices, sites: readonly PropSite[] = PROP_SITES) {
    this.s = s;
    this.sites = sites;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    s.scene.add(this.root);
  }

  /** Asks for the four light models, each exactly once. Never rejects: a model that is not there leaves its spots empty. */
  load(): Promise<void> {
    this.loading ??= Promise.all(PROP_KINDS.map((k) => this.fetchLight(k))).then(() => undefined);
    return this.loading;
  }

  /** Resolves when every file that was asked for up to now has come in or failed. */
  async settled(): Promise<void> {
    await this.loading;
    await Promise.all(this.asked);
  }

  /** The model of a file, or null if there is none to show. Never rejects. */
  private async read(kind: PropKind, lod: number, state: Record<PropKind, LoadState>): Promise<Object3D | null> {
    state[kind] = 'loading';
    let model: Object3D | undefined;
    // A build may come without these files. A failed request is dropped by the asset port itself, so there is nothing to release.
    try { model = (await this.s.assets!.load<GLTF>(PROPS[kind].asset, lod))?.scene; } catch { state[kind] = 'absent'; return null; }
    if (this.disposed) {
      // dispose() has released the id already; what arrives late is freed here.
      if (model) free(model);
      return null;
    }
    if (!model || meshesOf(model).length === 0) {
      state[kind] = 'absent';
      // One release lets go of both files, so an empty full model stays where it is while the light one is in use.
      if (lod !== FULL_LOD) this.s.assets!.release(PROPS[kind].asset);
      return null;
    }
    this.models.push(model);
    state[kind] = 'ready';
    return model;
  }

  private async fetchLight(kind: PropKind): Promise<void> {
    const { assets } = this.s, id = PROPS[kind].asset;
    if (this.disposed) return;
    if (!assets?.has(id)) { this.light[kind] = this.full[kind] = 'absent'; return; }
    const model = await this.read(kind, 0, this.light);
    if (this.disposed) return;
    if (!model) { this.full[kind] = 'absent'; return; }
    // Without a file of its own the port would answer with the light model again.
    if (!assets.entry(id).lods?.length) this.full[kind] = 'absent';
    for (const site of this.sites) if (site.kind === kind) this.place(site, model);
    this.update();
  }

  /** Runs once for each kind. If the file is not there, the light model stays at every distance. */
  private async fetchFull(kind: PropKind): Promise<void> {
    const model = await this.read(kind, FULL_LOD, this.full);
    if (!model || this.disposed) return;
    for (const place of this.places) if (place.site.kind === kind) {
      const full = copyOf(model);
      full.visible = false;
      watch(place, full);
      place.full = full;
      place.body.add(full);
      full.updateMatrixWorld(true);
    }
    this.update();
  }

  private place(site: PropSite, model: Object3D): void {
    const matrix = seat(this.s.world, site);
    if (!matrix) return;
    const body = new Group(), light = copyOf(model);
    body.name = MODULE_NAME + '.' + site.id;
    body.matrixAutoUpdate = false;
    matrix.decompose(body.position, body.quaternion, body.scale);
    body.matrix.copy(matrix);
    body.add(light);
    this.root.add(body);
    body.updateMatrixWorld(true);
    this.places.push({ site, body, light, full: null, near: false, unseen: 0 });
  }

  /**
   * Runs in every frame and allocates nothing, apart from the one request for each full model. A camera without a finite place keeps the last
   * picture. The light model goes only after the full one has been drawn, so no prop is missing for a moment.
   */
  update(): void {
    const eye = this.s.camera?.position;
    if (this.disposed || !eye || !Number.isFinite(eye.x) || !Number.isFinite(eye.z)) return;
    for (let i = 0; i < this.places.length; i++) {
      const p = this.places[i]!, dx = p.site.x - eye.x, dz = p.site.z - eye.z, d = dx * dx + dz * dz;
      p.body.visible = d <= CULL_SQ;
      // Between the two distances everything stays as it is, so that nothing flickers at the border.
      if (d <= FULL_SQ) p.near = true;
      else if (d > LIGHT_SQ) p.near = false;
      if (p.near && this.full[p.site.kind] === 'idle') this.asked.push(this.fetchFull(p.site.kind));
      if (!p.full) continue;
      p.full.visible = p.near;
      p.light.visible = !p.near || p.unseen > 0;
    }
  }

  get isDisposed(): boolean { return this.disposed; }

  /** Groups on the map, by the id of their spot. */
  placements(): ReadonlyMap<string, Object3D> { return new Map(this.places.map((p) => [p.site.id, p.body])); }

  stats(): PropStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      placed: this.places.length, visible: this.places.filter((p) => p.body.visible).length, detailed: this.places.filter((p) => p.body.visible && p.full?.visible === true && !p.light.visible).length,
      light: { ...this.light }, full: { ...this.full }, pointLightCount, colliderCount: 0, disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // One release lets go of both files of an id.
    for (const k of PROP_KINDS) if (this.light[k] === 'loading' || this.light[k] === 'ready') this.s.assets?.release(PROPS[k].asset);
    for (const m of this.models) free(m);
    this.models.length = this.places.length = this.asked.length = 0;
    this.root.clear();
    this.root.removeFromParent();
  }
}
