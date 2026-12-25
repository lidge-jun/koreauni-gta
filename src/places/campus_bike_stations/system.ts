/**
 * Runtime of 'campus_bike_stations': three InstancedMeshes for rails, pillars and signs, and three clones of the bike for every station.
 * The bike is loaded once and its clones share geometry and material. Without the file the racks stand empty.
 * No point light, no shadow casting, no collider. update() creates no objects.
 */
import { Box3, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, Node, Object3D, Texture } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, texture, uniform, uv, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import type { WorldQuery } from '../../contracts/world.ts';
import { createStationAtlas, nameShift } from './atlas.ts';
import type { StationAtlas } from './atlas.ts';
import { buildKiosk, buildPanels, buildRail, KIOSK_HEIGHT_M, SKIRT_M } from './geometry.ts';
import { BIKE_ASSET, BIKE_STATIONS, BIKE_V_M, CULL_DISTANCE_M, DOCK_U_M, HALF_D_M, HALF_W_M, KIOSK_U_M, KIOSK_V_M, MODULE_NAME, pointOf } from './sites.ts';
import type { BikeStation } from './sites.ts';

export type StationServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'assets' | 'camera' | 'environment'>>;
/** absent: the file is not there or could not be read, so the racks stay empty. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'absent';

export interface PlacedStation {
  readonly site: BikeStation;
  /** Rail and bikes lie on the plane of the ground. */
  readonly rail: Matrix4;
  /** The pillar stands upright. */
  readonly kiosk: Matrix4;
}
export interface BikeStationsStats {
  /** Instanced meshes, without the bikes. */
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleStations: number;
  readonly bikes: number;
  readonly visibleBikes: number;
  readonly load: LoadState;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly glow: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** Strength of the LEDs behind the signs at full night. */
export const SIGN_GLOW = 0.95;
/** Lamps on docks and pillar, as a multiple of the glow of the signs. */
const LAMP_GLOW = 1.6;
const LIMIT_SQ = CULL_DISTANCE_M * CULL_DISTANCE_M;
const UP = new Vector3(0, 1, 0);

/** 0 by day, SIGN_GLOW from dusk on, without a jump in between. */
export function glowOf(night: number | undefined): number {
  const t = night !== undefined && night > 0 ? Math.min(1, night / 0.6) : 0;
  return t * t * (3 - 2 * t) * SIGN_GLOW;
}

/**
 * Frame of rail and bikes: the plane that fits the ground below the whole station. The rack stays rigid, it tilts and is never sheared.
 * Null where a part of the ground is missing or a number is not finite.
 */
export function railMatrix(world: Pick<WorldQuery, 'ground'>, q: BikeStation): Matrix4 | null {
  if (![q.x, q.z, q.yaw, q.lift].every(Number.isFinite)) return null;
  let [sum, sumU, sumV, uu, vv, n] = [0, 0, 0, 0, 0, 0];
  for (let i = -6; i <= 6; i++) for (let k = -4; k <= 4; k++) {
    const [u, v] = [(HALF_W_M * i) / 6, (HALF_D_M * k) / 4];
    const [x, z] = pointOf(q, u, v);
    const y = world.ground(x, z)?.y;
    if (y === undefined || !Number.isFinite(y)) return null;
    sum += y;
    sumU += u * y;
    sumV += v * y;
    uu += u * u;
    vv += v * v;
    n++;
  }
  const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
  const front = new Vector3(sin, sumV / vv, cos).normalize();
  const side = new Vector3(cos, sumU / uu, -sin);
  const up = new Vector3().crossVectors(front, side).normalize();
  side.crossVectors(up, front);
  return new Matrix4().makeBasis(side, up, front).setPosition(q.x, sum / n + q.lift, q.z);
}

/** Frame of the pillar, or null where it finds no ground. */
export function kioskMatrix(world: Pick<WorldQuery, 'ground'>, q: BikeStation): Matrix4 | null {
  const [x, z] = pointOf(q, KIOSK_U_M, KIOSK_V_M);
  const y = world.ground(x, z)?.y;
  if (y === undefined || ![x, y, z, q.yaw, q.lift].every(Number.isFinite)) return null;
  return new Matrix4().makeRotationY(q.yaw).setPosition(x, y + q.lift, z);
}

/** A bike in a dock: the front of the model looks towards +z, its nose stands in the cradle at the back of the station. */
export const bikeMatrix = (rail: Matrix4, dock: number): Matrix4 =>
  rail.clone().multiply(new Matrix4().makeRotationAxis(UP, Math.PI).setPosition(DOCK_U_M[dock]!, 0, BIKE_V_M));

const meshesOf = (o: Object3D): Mesh[] => { const out: Mesh[] = []; o.traverse((c) => { if ((c as Mesh).isMesh) out.push(c as Mesh); }); return out; };

/** Frees what the clones of the bike share. */
function free(model: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  for (const m of meshesOf(model)) {
    geometries.add(m.geometry);
    for (const q of Array.isArray(m.material) ? m.material : [m.material]) materials.add(q);
  }
  for (const m of materials) for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) textures.add(v as Texture);
  for (const r of [...geometries, ...materials, ...textures]) r.dispose();
}

export class BikeStationsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedStation[];
  readonly atlas: StationAtlas;

  readonly #s: StationServices;
  readonly #materials: readonly MeshStandardNodeMaterial[];
  readonly #meshes: InstancedMesh[];
  readonly #shift: InstancedBufferAttribute;
  /** Position in the list of all stations, which is also the cell in the atlas. */
  readonly #cells: readonly number[];
  readonly #glow = uniform(0);
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  /** Bikes and the index of the placement they belong to run side by side, so that culling needs no lookup. */
  readonly #bikes: Object3D[] = [];
  readonly #home: number[] = [];
  #model: Object3D | null = null;
  #state: LoadState = 'idle';
  #loading: Promise<void> | null = null;
  /** Bit n is set while placement n is drawn. */
  #shown = -1;
  #offFonts: (() => void) | null = null;
  #disposed = false;

  constructor(s: StationServices, stations: readonly BikeStation[] = BIKE_STATIONS) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    const placed: PlacedStation[] = [];
    const cells: number[] = [];
    stations.forEach((site, i) => {
      const [rail, kiosk] = [railMatrix(s.world, site), kioskMatrix(s.world, site)];
      if (!rail || !kiosk) return;
      placed.push({ site, rail, kiosk });
      cells.push(i);
    });
    this.placements = placed;
    this.#cells = cells;
    this.atlas = createStationAtlas(stations);

    const finish = attribute('aFinish', 'vec3') as unknown as V3;
    const paint = (vertexColor() as unknown as Node<'vec4'>).rgb as V3;
    const steel = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.steel' });
    steel.colorNode = paint as never;
    steel.roughnessNode = finish.x as never;
    steel.metalnessNode = finish.y as never;
    steel.emissiveNode = paint.mul(finish.z).mul(this.#glow).mul(LAMP_GLOW) as never;

    const sign = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.sign', roughness: 0.35, metalness: 0 });
    const at = (uv() as unknown as V2).add((attribute('aShift', 'vec2') as unknown as V2).mul(attribute('aSign', 'float') as unknown as F));
    sign.colorNode = texture(this.atlas.map, at as never).rgb as never;
    sign.emissiveNode = texture(this.atlas.emissiveMap, at as never).rgb.mul(this.#glow) as never;

    this.#materials = [steel, sign];
    const panels = buildPanels();
    this.#shift = new InstancedBufferAttribute(new Float32Array(Math.max(1, placed.length) * 2), 2);
    panels.setAttribute('aShift', this.#shift);
    this.#meshes = [this.#mesh('rail', buildRail(), steel), this.#mesh('kiosk', buildKiosk(), steel), this.#mesh('sign', panels, sign)];
    s.scene.add(this.root);
    this.#show((1 << placed.length) - 1);
    this.update();
    this.#awaitFonts();
  }

  #mesh(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, Math.max(1, this.placements.length));
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Asks for the bike once. Never rejects: without the file the racks stay empty. */
  load(): Promise<void> {
    this.#loading ??= this.#bring();
    return this.#loading;
  }

  async #bring(): Promise<void> {
    const { assets } = this.#s;
    if (this.#disposed) return;
    if (!assets?.has(BIKE_ASSET)) { this.#state = 'absent'; return; }
    this.#state = 'loading';
    let model: Object3D | undefined;
    // A failed request is dropped by the asset port itself, so there is nothing to release.
    try { model = (await assets.load<GLTF>(BIKE_ASSET))?.scene; } catch { this.#state = 'absent'; return; }
    if (this.#disposed) {
      // dispose() has released the id already. What arrives late is freed here.
      if (model) free(model);
      return;
    }
    if (!model || meshesOf(model).length === 0) { this.#state = 'absent'; assets.release(BIKE_ASSET); return; }
    this.#model = model;
    this.#state = 'ready';
    this.placements.forEach((p, i) => {
      DOCK_U_M.forEach((_, dock) => { if (dock !== p.site.empty) this.#park(model, p, i, dock); });
    });
    this.update();
  }

  #park(model: Object3D, p: PlacedStation, home: number, dock: number): void {
    const body = new Group();
    const copy = model.clone(true);
    const lights: Object3D[] = [];
    body.name = MODULE_NAME + '.bike.' + p.site.id + '.' + (dock + 1);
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
    body.matrix.copy(bikeMatrix(p.rail, dock));
    body.matrix.decompose(body.position, body.quaternion, body.scale);
    body.visible = (this.#shown & (1 << home)) !== 0;
    body.add(copy);
    this.root.add(body);
    body.updateMatrixWorld(true);
    this.#bikes.push(body);
    this.#home.push(home);
  }

  /** Writes the stations in the mask, one after the other. Buffers are only sent when the mask changes. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    const reach = Math.hypot(HALF_W_M, HALF_D_M);
    this.#box.makeEmpty();
    let n = 0;
    for (let i = 0; i < this.placements.length; i++) {
      if (!(mask & (1 << i))) continue;
      const { site, rail, kiosk } = this.placements[i]!;
      this.#meshes[0]!.setMatrixAt(n, rail);
      this.#meshes[1]!.setMatrixAt(n, kiosk);
      this.#meshes[2]!.setMatrixAt(n, kiosk);
      const [u, v] = nameShift(this.#cells[i]!);
      this.#shift.setXY(n, u, v);
      const y = rail.elements[13]!;
      const { min, max } = this.#box;
      min.set(Math.min(min.x, site.x - reach), Math.min(min.y, y - SKIRT_M - 0.3), Math.min(min.z, site.z - reach));
      max.set(Math.max(max.x, site.x + reach), Math.max(max.y, y + KIOSK_HEIGHT_M + 0.3), Math.max(max.z, site.z + reach));
      n++;
    }
    if (n > 0) this.#box.getBoundingSphere(this.#sphere);
    this.#shift.needsUpdate = true;
    for (const mesh of this.#meshes) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < this.#bikes.length; i++) this.#bikes[i]!.visible = (mask & (1 << this.#home[i]!)) !== 0;
  }

  /**
   * Once per frame. Draws the stations within CULL_DISTANCE_M of the camera on the ground plane and lights them at night.
   * A camera without a finite place keeps the last picture.
   */
  update(): void {
    if (this.#disposed) return;
    this.#glow.value = glowOf(this.#s.environment?.night);
    const at = this.#s.camera?.position;
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
    let mask = 0;
    for (let i = 0; i < this.placements.length; i++) {
      const { site } = this.placements[i]!;
      const dx = site.x - at.x;
      const dz = site.z - at.z;
      if (dx * dx + dz * dz <= LIMIT_SQ) mask |= 1 << i;
    }
    this.#show(mask);
  }

  /** The signs are drawn with fonts of the system first and once more when the font of the user interface is there. */
  #awaitFonts(): void {
    if (!this.atlas.painted || typeof document === 'undefined' || typeof document.fonts?.addEventListener !== 'function') return;
    const { fonts } = document;
    const look = (): void => {
      let here = false;
      for (const f of fonts) if (f.status === 'loaded' && f.family.includes('Plex KR') && Number.parseInt(f.weight, 10) >= 600) here = true;
      if (!here) return;
      this.#offFonts?.();
      this.#offFonts = null;
      this.atlas.repaint();
    };
    fonts.addEventListener('loadingdone', look);
    this.#offFonts = () => { fonts.removeEventListener('loadingdone', look); };
    look();
  }

  get meshes(): readonly InstancedMesh[] { return this.#meshes; }
  get bikes(): readonly Object3D[] { return this.#bikes; }
  get glow(): number { return this.#glow.value; }
  get isDisposed(): boolean { return this.#disposed; }
  get visibleStations(): readonly PlacedStation[] { return this.#disposed ? [] : this.placements.filter((_, i) => this.#shown & (1 << i)); }

  stats(): BikeStationsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#meshes.length, visibleDrawCalls: this.#meshes.filter((m) => m.visible).length, visibleStations: this.visibleStations.length,
      bikes: this.#bikes.length, visibleBikes: this.#bikes.filter((b) => b.visible).length, load: this.#state, pointLightCount, colliderCount: 0, glow: this.glow, disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#offFonts?.();
    this.#offFonts = null;
    if (this.#state === 'loading' || this.#state === 'ready') this.#s.assets?.release(BIKE_ASSET);
    if (this.#model) free(this.#model);
    this.#model = null;
    this.#bikes.length = this.#home.length = 0;
    for (const mesh of this.#meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#meshes.length = 0;
    for (const m of this.#materials) m.dispose();
    this.atlas.map.dispose();
    this.atlas.emissiveMap.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
