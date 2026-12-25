/**
 * The five shelters in the world: three instanced meshes, no point light, no shadow casting, no collider.
 * updateCulling() and updateWeather() run in every frame and make no objects.
 */
import { Box3, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, MeshStandardNodeMaterial, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, positionGeometry, positionLocal, texture, uniform, uv, vec2, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { ATLAS_W, COLUMN_PX, createShelterAtlas } from './atlas.ts';
import type { ShelterAtlas } from './atlas.ts';
import { DECK_RECT, EMPTY_DROP_M, HEIGHT_M, POST_U_M, POST_V_M, SHADE_REACH_M, SKIRT_M, buildBody, buildPrints, buildShade } from './geometry.ts';
import { CULL_DISTANCE_M, HALF_D_M, HALF_W_M, MODULE_NAME, SHELTER_COUNT, SHELTER_SITES, pointOf } from './sites.ts';
import type { ShelterSite } from './sites.ts';

export type ShelterServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedShelter {
  readonly site: ShelterSite;
  /** Height of the shelter: the highest ground below its deck. */
  readonly y: number;
  readonly matrix: Matrix4;
}

export interface CatSheltersStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleShelters: number;
  readonly pointLightCount: number;
  readonly wetness: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const UP = new Vector3(0, 1, 0);
const REACH_M = Math.hypot(HALF_W_M + SHADE_REACH_M, HALF_D_M + SHADE_REACH_M);
/** Number of the shelter and 1 for full bowls, side by side in one buffer for all meshes. */
const OWN_SIZE = 2;
/** The boards stay readable after dark. */
const NIGHT_PRINT = 0.22;
/** The font of the headlines, loaded by the user interface. */
const HEADLINE_FONT = 'Nanum Notice';
const TMP = new Vector3();

const share = (n: number | undefined): number => (n !== undefined && n > 0 ? Math.min(1, n) : 0);

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) return true;
  return false;
}

export class CatSheltersSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedShelter[];

  readonly #s: ShelterServices;
  readonly #atlas: ShelterAtlas;
  readonly #layers: InstancedMesh[];
  readonly #materials: readonly MeshStandardNodeMaterial[];
  readonly #own = new InstancedInterleavedBuffer(new Float32Array(SHELTER_COUNT * OWN_SIZE), OWN_SIZE);
  readonly #wet = uniform(0);
  readonly #night = uniform(0);
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  #fonts: FontFaceSet | null = null;
  /** Bit n is set while shelter n is drawn, and while its bowls are full. */
  #shown = -1;
  #full = 0;
  #disposed = false;

  constructor(s: ShelterServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = SHELTER_SITES.map((site) => this.#place(site));
    this.#atlas = createShelterAtlas();
    const body = this.#bodyMaterial();
    const print = this.#printMaterial();
    const shade = this.#shadeMaterial();
    this.#materials = [shade, body, print];
    this.#layers = [
      this.#layer('shade', buildShade((index, u, v) => this.#localGround(index, u, v)), shade),
      this.#layer('body', buildBody(), body),
      this.#layer('prints', buildPrints(), print),
    ];
    s.scene.add(this.root);
    this.updateWeather();
    this.#show((1 << SHELTER_COUNT) - 1);
    this.updateCulling();

    // The boards are drawn with fonts of the system first and once more when the fonts of the game are there.
    if (this.#atlas.painted && !fontArrived() && typeof document !== 'undefined' && document.fonts instanceof EventTarget) {
      this.#fonts = document.fonts;
      this.#fonts.addEventListener('loadingdone', this.#onFonts);
    }
  }

  readonly #onFonts = (): void => {
    if (this.#disposed || !fontArrived()) return;
    this.#fonts?.removeEventListener('loadingdone', this.#onFonts);
    this.#fonts = null;
    this.#atlas.repaint();
  };

  #height(x: number, z: number): number {
    const { world } = this.#s;
    const y = world.ground(x, z)?.y;
    if (y !== undefined && Number.isFinite(y)) return y;
    const t = world.terrainHeight(x, z);
    return Number.isFinite(t) ? t : 0;
  }

  /** The deck stays level at the highest ground below it. The plinth covers what is lower. */
  #place(site: ShelterSite): PlacedShelter {
    let y = this.#height(...pointOf(site, POST_U_M, POST_V_M));
    const { u0, u1, v0, v1 } = DECK_RECT;
    for (let i = 0; i <= 8; i++) for (let k = 0; k <= 8; k++) y = Math.max(y, this.#height(...pointOf(site, u0 + ((u1 - u0) * i) / 8, v0 + ((v1 - v0) * k) / 8)));
    return { site, y, matrix: new Matrix4().compose(new Vector3(site.x, y, site.z), new Quaternion().setFromAxisAngle(UP, site.yaw), new Vector3(1, 1, 1)) };
  }

  /** Height of the ground at a point of a shelter, seen from the height of that shelter. */
  #localGround(index: number, u: number, v: number): number {
    const { site, y } = this.placements[index]!;
    return this.#height(...pointOf(site, u, v)) - y;
  }

  #bodyMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.body';
    const finish = attribute('aFinish', 'vec4') as unknown as V4;
    const p = positionGeometry as unknown as V3;
    // Grain runs along the boards. Rain darkens it and lays a thin film of water over it.
    const grain = (mx_noise_float(vec3(p.x.mul(5), p.y.mul(85), p.z.mul(85)) as never) as unknown as F).mul(0.13).add((mx_noise_float(p.mul(vec3(3, 24, 24)) as never) as unknown as F).mul(0.1));
    const wood = finish.z;
    const wet = this.#wet.mul(wood) as unknown as F;
    const paint = (vertexColor() as unknown as V4).rgb;
    m.colorNode = paint.mul(float(1).add(grain.mul(wood))).mul(float(1).sub(wet.mul(0.34))) as never;
    m.roughnessNode = mix(finish.x, float(0.24), wet.mul(0.8)) as never;
    m.metalnessNode = finish.y as never;
    // Until somebody comes by, food and water lie below the bottom of the bowls.
    const full = attribute('aFull', 'float') as unknown as F;
    m.positionNode = (positionLocal as unknown as V3).sub(vec3(0, finish.w.mul(float(1).sub(full)).mul(EMPTY_DROP_M), 0)) as never;
    return m;
  }

  #printMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.prints';
    m.metalness = 0;
    m.map = this.#atlas.texture;
    const column = (attribute('aShelter', 'float') as unknown as F).mul(COLUMN_PX / ATLAS_W);
    const ink = (texture(this.#atlas.texture, (uv() as unknown as V2).add(vec2(column, 0)) as never) as unknown as V4).rgb;
    m.colorNode = ink.mul(float(1).sub(this.#wet.mul(0.12))) as never;
    m.roughnessNode = mix(float(0.58), float(0.22), this.#wet) as never;
    m.emissiveNode = ink.mul(this.#night).mul(NIGHT_PRINT) as never;
    return m;
  }

  #shadeMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.shade';
    m.roughness = 1;
    m.metalness = 0;
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    const part = attribute('aShade', 'vec2') as unknown as V2;
    m.colorNode = vec3(0.006, 0.005, 0.004) as never;
    m.opacityNode = part.y as never;
    // An instance folds the sheets of the four other shelters into a single point.
    const own = part.x.sub(attribute('aShelter', 'float') as unknown as F).abs().lessThan(0.5);
    m.positionNode = (positionLocal as unknown as V3).mul(own.select(1, 0)) as never;
    return m;
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    geometry.setAttribute('aShelter', new InterleavedBufferAttribute(this.#own, 1, 0));
    geometry.setAttribute('aFull', new InterleavedBufferAttribute(this.#own, 1, 1));
    const mesh = new InstancedMesh(geometry, material, SHELTER_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the shelters in the mask, one after the other. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    this.#write();
  }

  #write(): void {
    let n = 0;
    const own = this.#own.array;
    this.#box.makeEmpty();
    for (let i = 0; i < SHELTER_COUNT; i++) {
      if (!(this.#shown & (1 << i))) continue;
      const { site, y, matrix } = this.placements[i]!;
      for (let k = 0; k < this.#layers.length; k++) this.#layers[k]!.setMatrixAt(n, matrix);
      own[n * OWN_SIZE] = i;
      own[n * OWN_SIZE + 1] = this.#full & (1 << i) ? 1 : 0;
      this.#box.min.min(TMP.set(site.x - REACH_M, y - SKIRT_M - 0.2, site.z - REACH_M));
      this.#box.max.max(TMP.set(site.x + REACH_M, y + HEIGHT_M + 0.1, site.z + REACH_M));
      n++;
    }
    if (n > 0) this.#box.getBoundingSphere(this.#sphere);
    this.#own.needsUpdate = true;
    for (let k = 0; k < this.#layers.length; k++) {
      const mesh = this.#layers[k]!;
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Bowls of the shelters in the mask are full, all others empty. */
  setFull(mask: number): void {
    if (this.#disposed || mask === this.#full) return;
    this.#full = mask;
    this.#write();
  }

  /** Draws only what stands within CULL_DISTANCE_M of the camera on the ground plane. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    // A camera without a finite place keeps the last picture.
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < SHELTER_COUNT; i++) {
      const { site } = this.placements[i]!;
      if ((site.x - x) ** 2 + (site.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    this.#show(mask);
  }

  updateWeather(): void {
    if (this.#disposed) return;
    this.#wet.value = share(this.#s.environment?.wetness);
    this.#night.value = share(this.#s.environment?.night);
  }

  footY(site: ShelterSite): number {
    return this.placements[site.index]!.y;
  }

  get meshes(): readonly InstancedMesh[] {
    return [...this.#layers];
  }

  get visibleShelters(): readonly PlacedShelter[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  /** Set of shelters whose bowls are full. */
  get full(): number {
    return this.#full;
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): CatSheltersStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((m) => m.visible && m.count > 0).length,
      visibleShelters: this.visibleShelters.length,
      pointLightCount,
      wetness: this.#wet.value,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#fonts?.removeEventListener('loadingdone', this.#onFonts);
    this.#fonts = null;
    for (const mesh of this.#layers) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#layers.length = 0;
    for (const m of this.#materials) m.dispose();
    this.#atlas.texture.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
