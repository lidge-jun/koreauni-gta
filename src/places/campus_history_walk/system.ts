/**
 * The six panels in the world: three instanced meshes, no point light, no shadow casting, no collider.
 * After dark the prints and the LED bar shine through the emissive map, and the shader works out how much of the bar reaches stone and metal.
 */
import { Box3, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, MeshStandardNodeMaterial, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, dot, float, materialEmissive, max, mix, mx_noise_float, normalGeometry, positionGeometry, positionLocal, uniform, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { COURSE_M, HUG_M, LED, PANEL_HEIGHT_M, POOL_REACH_M, SKIRT_M, buildBody, buildGround, buildSheets, groundShift, onBoard } from './geometry.ts';
import type { Corners } from './geometry.ts';
import { CULL_DISTANCE_M, HALF_D_M, HALF_W_M, HISTORY_SITES, MODULE_NAME, SITE_COUNT, lightStrength, pointOf } from './sites.ts';
import type { HistorySite } from './sites.ts';
import { createHistoryAtlas } from './textures.ts';
import type { HistoryAtlas } from './textures.ts';

export type HistoryWalkServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedPanel {
  readonly site: HistorySite;
  /** Height of the panel, metres. */
  readonly y: number;
  /** How far the plane below each of the four corners lies above or below y. */
  readonly corners: Corners;
  readonly matrix: Matrix4;
}

export interface HistoryWalkStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visiblePanels: number;
  readonly pointLightCount: number;
  /** 0 by day, 1 in full night. */
  readonly lights: number;
  readonly disposed: boolean;
}

/** What an instance needs to know, in one buffer for all three meshes: number of the panel, ground below its four corners. */
const OWN = { aPanel: [0, 1], aCorners: [1, 4] } as const;
const OWN_SIZE = 5;
type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const UP = new Vector3(0, 1, 0);
/** Radius of the ground that belongs to a panel, its pool of light included. */
const REACH_M = Math.hypot(HALF_W_M + POOL_REACH_M, HALF_D_M + POOL_REACH_M);
/** Steps in which the ground below a panel is measured. */
const SEAT_CELLS = 12;
const WARM = 0xffcf96;
/** Emissive strength in full night. By day everything is off. */
export const NIGHT_GLOW = { body: 0.9, sheets: 0.85 } as const;
/** The font of the headings, loaded by the user interface. */
const HEADING_FONT = 'Nanum Notice';

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(HEADING_FONT)) return true;
  return false;
}

export class HistoryWalkSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedPanel[];

  readonly #s: HistoryWalkServices;
  readonly #atlas: HistoryAtlas;
  readonly #body: MeshStandardNodeMaterial;
  readonly #sheets: MeshStandardNodeMaterial;
  readonly #ground: MeshStandardNodeMaterial;
  readonly #lights = uniform(0);
  readonly #layers: InstancedMesh[];
  readonly #own = new InstancedInterleavedBuffer(new Float32Array(SITE_COUNT * OWN_SIZE), OWN_SIZE);
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  #fonts: FontFaceSet | null = null;
  /** Bit n is set while panel n is drawn. */
  #shown = -1;
  #night = Number.NaN;
  #disposed = false;

  constructor(s: HistoryWalkServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.placements = HISTORY_SITES.map((site) => this.#place(site));
    this.#atlas = createHistoryAtlas();
    const light = materialEmissive as unknown as V3;

    const body = (this.#body = this.#material('body', null, true));
    const look = attribute('aSurface', 'vec3') as unknown as V3;
    const at = positionGeometry as unknown as V3;
    // Speckles of the granite, from fine to coarse. Metal has none.
    const speck = (mx_noise_float(at.mul(90)) as unknown as F).mul(0.16).add((mx_noise_float(at.mul(23)) as unknown as F).mul(0.09));
    const paint = (vertexColor() as unknown as V4).rgb.mul(speck.mul(look.z).add(1)) as unknown as V3;
    body.colorNode = paint as never;
    body.roughnessNode = look.x as never;
    body.metalnessNode = look.y as never;
    // Light of the LED bar: from the nearest point of the bar, weaker with the square of the distance.
    const bar = onBoard(LED.u, LED.v, LED.out);
    const way = vec3((at.x.clamp(-LED.half, LED.half) as unknown as F).sub(at.x), float(bar[1]).sub(at.y), float(bar[2]).sub(at.z)) as unknown as V3;
    const far = dot(way, way) as unknown as F;
    const facing = max(0, dot(normalGeometry as unknown as V3, way).div(far.add(1e-4).sqrt())) as unknown as F;
    body.emissiveNode = light.mul(paint).mul(facing.mul(0.75).add(0.03).div(far.add(0.4))) as never;

    const print = attribute('aPart', 'vec2') as unknown as V2;
    const sheets = (this.#sheets = this.#material('sheets', print.x, false));
    sheets.roughness = 0.58;
    sheets.map = this.#atlas.texture;
    sheets.emissiveMap = this.#atlas.texture;
    sheets.emissiveNode = light.mul(print.y) as never;

    const part = attribute('aPart', 'vec3') as unknown as V3;
    const ground = (this.#ground = this.#material('ground', part.x, false));
    ground.roughness = 1;
    ground.transparent = true;
    ground.depthWrite = false;
    ground.polygonOffset = true;
    ground.polygonOffsetFactor = -2;
    ground.polygonOffsetUnits = -2;
    // By day a soft shade. After dark the same sheet carries the warm light of the bar.
    ground.colorNode = vec3(0.004, 0.004, 0.004) as never;
    ground.emissiveNode = vec3(1, 0.62, 0.3).mul(part.z).mul(this.#lights).mul(0.4) as never;
    ground.opacityNode = mix(part.y, max(part.y.mul(0.5), part.z), this.#lights) as never;

    this.#layers = [
      this.#layer('ground', buildGround((index, u, v) => this.#localGround(index, u, v)), ground),
      this.#layer('body', buildBody(), body),
      this.#layer('sheets', buildSheets(), sheets),
    ];
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << SITE_COUNT) - 1);
    this.updateCulling();

    // The panels are drawn with fonts of the system first and once more when the fonts of the game are there.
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

  #place(site: HistorySite): PlacedPanel {
    const at = (u: number, v: number): number => this.#height(...pointOf(site, u * HALF_W_M, v * HALF_D_M));
    const feet = [at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)] as const;
    const middle = (feet[0] + feet[1] + feet[2] + feet[3]) / 4;
    const corners: Corners = [feet[0] - middle, feet[1] - middle, feet[2] - middle, feet[3] - middle];
    // The ground between the corners is not quite even. The plinth sits halfway between its highest and its lowest point there.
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

  /** Height of the ground at a point of a panel's frame, seen from the height of that panel. */
  #localGround(index: number, u: number, v: number): number {
    const { site, y } = this.placements[index]!;
    return this.#height(...pointOf(site, u, v)) - y;
  }

  /**
   * kind: number of the panel a corner belongs to. An instance folds the corners of the five other panels into a single point.
   * hug: corners near the ground follow its slope, as groundShift() in geometry.ts works out for the tests.
   */
  #material(name: string, kind: F | null, hug: boolean): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.' + name;
    m.metalness = 0;
    m.emissive.set(WARM);
    m.emissiveIntensity = 0;
    let at = positionLocal as unknown as V3;
    if (hug) {
      const c = attribute('aCorners', 'vec4') as unknown as V4;
      const p = positionGeometry as unknown as V3;
      const s = p.x.div(2 * HALF_W_M).add(0.5);
      const t = p.z.div(2 * HALF_D_M).add(0.5);
      const weight = float(1).sub(p.y.sub(COURSE_M).div(HUG_M - COURSE_M).clamp(0, 1));
      at = at.add(vec3(0, mix(mix(c.x, c.y, s), mix(c.z, c.w, s), t).mul(weight), 0)) as unknown as V3;
    }
    if (kind) {
      const own = kind.lessThan(-0.5).or(kind.sub(attribute('aPanel', 'float') as unknown as F).abs().lessThan(0.5));
      at = at.mul(own.select(1, 0)) as unknown as V3;
    }
    m.positionNode = at as never;
    return m;
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    for (const [key, [offset, size]] of Object.entries(OWN)) geometry.setAttribute(key, new InterleavedBufferAttribute(this.#own, size, offset));
    const mesh = new InstancedMesh(geometry, material, SITE_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the instances of the panels in the mask, one after the other. Nothing here makes an object. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    let n = 0;
    const own = this.#own.array;
    this.#box.makeEmpty();
    for (let i = 0; i < SITE_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      const { site, y, corners, matrix } = this.placements[i]!;
      for (let k = 0; k < this.#layers.length; k++) this.#layers[k]!.setMatrixAt(n, matrix);
      const at = n * OWN_SIZE;
      own[at] = i;
      for (let k = 0; k < 4; k++) own[at + OWN.aCorners[0] + k] = corners[k]!;
      this.#box.min.min(TMP.set(site.x - REACH_M, y - 1 - SKIRT_M, site.z - REACH_M));
      this.#box.max.max(TMP.set(site.x + REACH_M, y + PANEL_HEIGHT_M + 0.2, site.z + REACH_M));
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
    for (let i = 0; i < SITE_COUNT; i++) {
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
    const lights = lightStrength(night);
    this.#lights.value = lights;
    this.#body.emissiveIntensity = lights * NIGHT_GLOW.body;
    this.#sheets.emissiveIntensity = lights * NIGHT_GLOW.sheets;
  }

  footY(site: HistorySite): number {
    return this.placements[site.index]!.y;
  }

  get meshes(): readonly InstancedMesh[] {
    return [...this.#layers];
  }

  get visiblePanels(): readonly PlacedPanel[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): HistoryWalkStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((m) => m.visible && m.count > 0).length,
      visiblePanels: this.visiblePanels.length,
      pointLightCount,
      lights: this.#lights.value,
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
