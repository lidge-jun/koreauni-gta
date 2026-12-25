/**
 * The six tents in the world: three instanced meshes, no point light, no shadow casting, no collider.
 * After dark banners, posters, screen and bulbs shine through the emissive map. The light that falls on canopy, counters and everything on
 * show is worked out once per corner when the geometry is made.
 */
import { Box3, Color, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, MeshStandardNodeMaterial, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, materialEmissive, max, mix, positionGeometry, positionLocal, uniform, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { DECK_M, HUG_M, POOL_REACH_M, SKIRT_M, TENT_HEIGHT_M, buildBody, buildGround, buildSheets, groundShift } from './geometry.ts';
import type { Corners } from './geometry.ts';
import { BOOTH_COUNT, BOOTH_SITES, CULL_DISTANCE_M, HALF_D_M, HALF_W_M, MODULE_NAME, lampStrength, pointOf } from './sites.ts';
import type { BoothSite } from './sites.ts';
import { createFairAtlas } from './textures.ts';
import type { FairAtlas } from './textures.ts';

export type ClubFairServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedBooth {
  readonly site: BoothSite;
  /** Height of the tent, metres. */
  readonly y: number;
  /** How far the plane below each of the four corners lies above or below y. */
  readonly corners: Corners;
  readonly matrix: Matrix4;
}

export interface ClubFairStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleBooths: number;
  readonly pointLightCount: number;
  /** 0 by day, 1 in full night. */
  readonly lamps: number;
  readonly disposed: boolean;
}

/**
 * What an instance needs to know, in one buffer for all three meshes: number of the tent, ground below its four corners, both colours.
 * WebGPU takes eight vertex buffers at most, so these are not buffers of their own.
 */
const OWN = { aBooth: [0, 1], aCorners: [1, 4], aMain: [5, 3], aSecond: [8, 3] } as const;
const OWN_SIZE = 11;
type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const UP = new Vector3(0, 1, 0);
/** Radius of the ground that belongs to a tent, its pool of light included. */
const REACH_M = Math.hypot(HALF_W_M + POOL_REACH_M, HALF_D_M + POOL_REACH_M);
/** Steps in which the ground below a tent is measured. */
const SEAT_CELLS = 12;
const WARM = 0xffd09a;
/** Emissive strength in full night. By day everything is off. */
const NIGHT_GLOW = { body: 0.8, sheets: 0.8 } as const;
/** The font of the headlines, loaded by the user interface. */
const HEADLINE_FONT = 'Nanum Notice';

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) return true;
  return false;
}

export class ClubFairSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedBooth[];

  readonly #s: ClubFairServices;
  readonly #atlas: FairAtlas;
  readonly #body: MeshStandardNodeMaterial;
  readonly #sheets: MeshStandardNodeMaterial;
  readonly #ground: MeshStandardNodeMaterial;
  readonly #lamps = uniform(0);
  readonly #layers: InstancedMesh[];
  readonly #own = new InstancedInterleavedBuffer(new Float32Array(BOOTH_COUNT * OWN_SIZE), OWN_SIZE);
  readonly #tints: readonly { readonly main: Color; readonly second: Color }[];
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  #fonts: FontFaceSet | null = null;
  /** Bit n is set while tent n is drawn. */
  #shown = -1;
  #night = Number.NaN;
  #disposed = false;

  constructor(s: ClubFairServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = BOOTH_SITES.map((site) => this.#place(site));
    this.#tints = BOOTH_SITES.map((site) => ({ main: new Color(site.main), second: new Color(site.second) }));
    this.#atlas = createFairAtlas();

    const light = materialEmissive as unknown as V3;
    // Number of the tent, light of the lamps and number of the colour, see geometry.ts.
    const part = attribute('aPart', 'vec3') as unknown as V3;
    const body = (this.#body = this.#material('body', 0.72, part.x, true));
    // The two colours of a tent, for the parts that ask for them.
    const paint = part.z.lessThan(0.5).select((vertexColor() as unknown as V4).rgb, part.z.lessThan(1.5).select(attribute('aMain', 'vec3') as unknown as V3, attribute('aSecond', 'vec3') as unknown as V3)) as unknown as V3;
    body.colorNode = paint as never;
    body.emissiveNode = light.mul(paint).mul(part.y) as never;

    const print = attribute('aPart', 'vec2') as unknown as V2;
    const sheets = (this.#sheets = this.#material('sheets', 0.66, print.x, true));
    sheets.map = this.#atlas.texture;
    sheets.emissiveMap = this.#atlas.texture;
    sheets.emissiveNode = light.mul(print.y) as never;

    const ground = (this.#ground = this.#material('ground', 1, part.x, false));
    ground.transparent = true;
    ground.depthWrite = false;
    ground.polygonOffset = true;
    ground.polygonOffsetFactor = -2;
    ground.polygonOffsetUnits = -2;
    // By day a soft shade. After dark the same sheet carries the warm light of the bulbs.
    const shade = part.y;
    const pool = part.z;
    ground.colorNode = vec3(0.004, 0.004, 0.004) as never;
    ground.emissiveNode = vec3(1, 0.62, 0.3).mul(pool).mul(this.#lamps).mul(0.55) as never;
    ground.opacityNode = mix(shade, max(shade.mul(0.5), pool), this.#lamps) as never;

    this.#layers = [
      this.#layer('ground', buildGround((index, u, v) => this.#localGround(index, u, v)), ground),
      this.#layer('body', buildBody(), body),
      this.#layer('sheets', buildSheets(), sheets),
    ];
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << BOOTH_COUNT) - 1);
    this.updateCulling();

    // The banners are drawn with fonts of the system first and once more when the fonts of the game are there.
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

  #place(site: BoothSite): PlacedBooth {
    const at = (u: number, v: number): number => this.#height(...pointOf(site, u * HALF_W_M, v * HALF_D_M));
    const feet = [at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)] as const;
    const middle = (feet[0] + feet[1] + feet[2] + feet[3]) / 4;
    const corners: Corners = [feet[0] - middle, feet[1] - middle, feet[2] - middle, feet[3] - middle];
    // The ground between the corners is not quite even. The tent stands halfway between its highest and its lowest point there.
    let low = 0;
    let high = 0;
    for (let i = 0; i <= SEAT_CELLS; i++) {
      for (let k = 0; k <= SEAT_CELLS; k++) {
        const u = (i / SEAT_CELLS) * 2 - 1;
        const v = (k / SEAT_CELLS) * 2 - 1;
        const over = at(u, v) - middle - groundShift(corners, u * HALF_W_M, 0, v * HALF_D_M);
        low = Math.min(low, over);
        high = Math.max(high, over);
      }
    }
    const y = middle + (low + high) / 2;
    return {
      site,
      y,
      corners,
      matrix: new Matrix4().compose(new Vector3(site.x, y, site.z), new Quaternion().setFromAxisAngle(UP, site.yaw), new Vector3(1, 1, 1)),
    };
  }

  /** Height of the ground at a point of a tent, seen from the height of that tent. */
  #localGround(index: number, u: number, v: number): number {
    const { site, y, corners } = this.placements[index]!;
    // The edge of the sheet follows the edge of the deck.
    if (Math.abs(u) < HALF_W_M && Math.abs(v) < HALF_D_M) return groundShift(corners, u, 0, v);
    return this.#height(...pointOf(site, u, v)) - y;
  }

  /** hug: corners near the ground follow its slope, as groundShift() in geometry.ts works out for the tests. */
  #material(name: string, roughness: number, kind: F, hug: boolean): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.' + name;
    m.roughness = roughness;
    m.metalness = 0;
    m.emissive.set(WARM);
    m.emissiveIntensity = 0;
    // An instance folds the corners of the five other tents into a single point.
    const own = kind.lessThan(-0.5).or(kind.sub(attribute('aBooth', 'float') as unknown as F).abs().lessThan(0.5));
    let at = positionLocal as unknown as V3;
    if (hug) {
      const c = attribute('aCorners', 'vec4') as unknown as V4;
      const p = positionGeometry as unknown as V3;
      const s = p.x.div(2 * HALF_W_M).add(0.5);
      const t = p.z.div(2 * HALF_D_M).add(0.5);
      const weight = float(1).sub(p.y.sub(DECK_M).div(HUG_M - DECK_M).clamp(0, 1));
      at = at.add(vec3(0, mix(mix(c.x, c.y, s), mix(c.z, c.w, s), t).mul(weight), 0)) as unknown as V3;
    }
    m.positionNode = at.mul(own.select(1, 0)) as never;
    return m;
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    for (const [key, [offset, size]] of Object.entries(OWN)) geometry.setAttribute(key, new InterleavedBufferAttribute(this.#own, size, offset));
    const mesh = new InstancedMesh(geometry, material, BOOTH_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = name !== 'ground';
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the instances of the tents in the mask, one after the other. Nothing here makes an object. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    let n = 0;
    const own = this.#own.array;
    this.#box.makeEmpty();
    for (let i = 0; i < BOOTH_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      const { site, y, corners, matrix } = this.placements[i]!;
      const { main, second } = this.#tints[i]!;
      for (let k = 0; k < this.#layers.length; k++) this.#layers[k]!.setMatrixAt(n, matrix);
      const at = n * OWN_SIZE;
      own[at] = i;
      for (let k = 0; k < 4; k++) own[at + OWN.aCorners[0] + k] = corners[k]!;
      main.toArray(own, at + OWN.aMain[0]);
      second.toArray(own, at + OWN.aSecond[0]);
      this.#box.min.min(TMP.set(site.x - REACH_M, y - 1 - SKIRT_M, site.z - REACH_M));
      this.#box.max.max(TMP.set(site.x + REACH_M, y + TENT_HEIGHT_M + 0.2, site.z + REACH_M));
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

  /** Draws only what stands within CULL_DISTANCE_M of the camera on the ground plane. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < BOOTH_COUNT; i++) {
      const { site } = this.placements[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((site.x - x) ** 2 + (site.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    this.#show(mask);
  }

  updateNight(): void {
    const { environment } = this.#s;
    if (this.#disposed || !environment || environment.night === this.#night) return;
    const { night } = environment;
    this.#night = night;
    const lamps = lampStrength(night);
    this.#lamps.value = lamps;
    this.#body.emissiveIntensity = lamps * NIGHT_GLOW.body;
    this.#sheets.emissiveIntensity = lamps * NIGHT_GLOW.sheets;
  }

  footY(site: BoothSite): number {
    return this.placements[site.index]!.y;
  }

  get meshes(): readonly InstancedMesh[] {
    return [...this.#layers];
  }

  get visibleBooths(): readonly PlacedBooth[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): ClubFairStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((m) => m.visible && m.count > 0).length,
      visibleBooths: this.visibleBooths.length,
      pointLightCount,
      lamps: this.#lamps.value,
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
    this.#body.dispose();
    this.#sheets.dispose();
    this.#ground.dispose();
    this.#atlas.texture.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

const TMP = new Vector3();
