/**
 * The twelve name stones in the world: three instanced meshes, no light source, no shadow casting, no collider.
 * updateCulling() and updateNight() run in every frame and make no objects.
 */
import { Box3, Color, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, MeshStandardNodeMaterial, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, max, mix, mx_noise_float, normalGeometry, positionGeometry, positionLocal, texture, uniform, uv, vec2, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { COURSE_M, HUG_M, MONOLITH_H_M, POOL_REACH, SKIRT_M, UPLIGHT, buildBody, buildGround, buildPlaques, groundShift } from './craft.ts';
import type { Corners } from './craft.ts';
import { ATLAS_H, ROW_PX, createPlaqueAtlas } from './plaque.ts';
import type { PlaqueAtlas } from './plaque.ts';
import { CULL_DISTANCE_M, HALF_D_M, HALF_W_M, MAX_FOOT_GAP_M, MODULE_NAME, MONOLITH_COUNT, MONOLITH_SITES, lightStrength, pointOf } from './sites.ts';
import type { MonolithSite } from './sites.ts';

export type MonolithServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedMonolith {
  readonly site: MonolithSite;
  /** Height of the stone: the ground in the middle of its base. */
  readonly y: number;
  /** Ground below the corners of the base, seen from y. */
  readonly corners: Corners;
  readonly matrix: Matrix4;
}

export interface MonolithsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleMonoliths: number;
  /** Of one stone, without the shade on the ground, and of everything in view. */
  readonly trianglesPerMonolith: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly lights: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const UP = new Vector3(0, 1, 0);
const REACH_M = Math.hypot(HALF_W_M + POOL_REACH.side, HALF_D_M + POOL_REACH.front);
/** Number of the site and the ground below its corners, side by side in one buffer for all meshes. */
const OWN_SIZE = 5;
/** Colour of the lights, between ivory and amber. */
export const WARM = 0xffd9a0;
/** Strength of the lights at full night: the lamp and the lit stone, the letters, and the ground. */
export const NIGHT_GLOW = { body: 1, stone: 0.05, letters: 0.85, ground: 0.3 } as const;
/** Cells along each side of the base in which the ground is measured. */
const SEAT_CELLS = 8;
/** The most that uneven ground between the corners lifts or lowers a stone, metres. */
const SEAT_SHIFT_M = MAX_FOOT_GAP_M * 0.75;
/** The font of the headlines, loaded by the user interface. */
const HEADLINE_FONT = 'Nanum Notice';
const TMP = new Vector3();

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) return true;
  return false;
}
const trianglesOf = (g: BufferGeometry): number => (g.index?.count ?? g.getAttribute('position').count) / 3;

/** Light of the strip that reaches a face. Three points stand for the strip, and faces turned away stay dark. */
function uplight(): F {
  const p = positionGeometry as unknown as V3;
  const n = normalGeometry as unknown as V3;
  let sum = float(0) as unknown as F;
  for (const x of [-0.8, 0, 0.8]) {
    const to = vec3(x * UPLIGHT.half, UPLIGHT.y, UPLIGHT.z).sub(p);
    const q = to.dot(to);
    // A bright foot just above the strip, and a wider wash that still reaches the crimson band and the cap.
    const reach = float(1).div(q.add(0.03)).add(float(5).div(q.add(0.9)));
    sum = sum.add(max(n.dot(to).div(q.add(0.004).sqrt()), 0).mul(reach)) as unknown as F;
  }
  return sum;
}

export class CollegeMonolithsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedMonolith[];

  readonly #s: MonolithServices;
  readonly #atlas: PlaqueAtlas;
  readonly #layers: InstancedMesh[];
  readonly #materials: readonly MeshStandardNodeMaterial[];
  readonly #own = new InstancedInterleavedBuffer(new Float32Array(MONOLITH_COUNT * OWN_SIZE), OWN_SIZE);
  readonly #lights = uniform(0);
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  #fonts: FontFaceSet | null = null;
  /** Bit n is set while stone n is drawn. */
  #shown = -1;
  #disposed = false;

  constructor(s: MonolithServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = MONOLITH_SITES.map((site) => this.#place(site));
    this.#atlas = createPlaqueAtlas();
    const body = this.#bodyMaterial();
    const plaques = this.#plaqueMaterial();
    const ground = this.#groundMaterial();
    this.#materials = [ground, body, plaques];
    this.#layers = [
      this.#layer('ground', buildGround((index, u, v) => this.#localGround(index, u, v)), ground),
      this.#layer('body', buildBody(), body),
      this.#layer('plaques', buildPlaques(), plaques),
    ];
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << MONOLITH_COUNT) - 1);
    this.updateCulling();

    // The plates are drawn with fonts of the system first and once more when the fonts of the game are there.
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

  /** The stone stands plumb. Its lowest step takes up the slope between the four corners, and what is uneven in between is shared out evenly. */
  #place(site: MonolithSite): PlacedMonolith {
    const at = (u: number, v: number): number => this.#height(...pointOf(site, u * HALF_W_M, v * HALF_D_M));
    const feet = [at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)] as const;
    const middle = (feet[0] + feet[1] + feet[2] + feet[3]) / 4;
    const corners: Corners = [feet[0] - middle, feet[1] - middle, feet[2] - middle, feet[3] - middle];
    let low = 0;
    let high = 0;
    for (let i = 0; i <= SEAT_CELLS; i++) for (let k = 0; k <= SEAT_CELLS; k++) {
      const u = (i / SEAT_CELLS) * 2 - 1;
      const v = (k / SEAT_CELLS) * 2 - 1;
      const over = at(u, v) - middle - groundShift(corners, u * HALF_W_M, 0, v * HALF_D_M);
      low = Math.min(low, over);
      high = Math.max(high, over);
    }
    // Never so far that a corner would leave the ground.
    const y = middle + Math.min(SEAT_SHIFT_M, Math.max(-SEAT_SHIFT_M, (low + high) / 2));
    return { site, y, corners, matrix: new Matrix4().compose(new Vector3(site.x, y, site.z), new Quaternion().setFromAxisAngle(UP, site.yaw), new Vector3(1, 1, 1)) };
  }

  /** Height of the ground at a point of a stone's frame, seen from the height of that stone. */
  #localGround(index: number, u: number, v: number): number {
    const { site, y } = this.placements[index]!;
    return this.#height(...pointOf(site, u, v)) - y;
  }

  #bodyMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.body';
    const look = attribute('aSurface', 'vec4') as unknown as V4;
    const p = positionGeometry as unknown as V3;
    // Speckles of the granite, from fine to coarse. Paint and metal have none.
    const speck = (mx_noise_float(p.mul(95)) as unknown as F).mul(0.2).add((mx_noise_float(p.mul(27)) as unknown as F).mul(0.1));
    const paint = (vertexColor() as unknown as V4).rgb.mul(speck.mul(look.z).add(1)) as unknown as V3;
    m.colorNode = paint as never;
    m.roughnessNode = look.x as never;
    m.metalnessNode = look.y as never;
    const warm = new Color(WARM);
    m.emissiveNode = vec3(warm.r, warm.g, warm.b).mul(paint).mul(look.w.add(uplight().mul(NIGHT_GLOW.stone))).mul(this.#lights).mul(NIGHT_GLOW.body) as never;
    // The same as groundShift() in craft.ts.
    const c = attribute('aCorners', 'vec4') as unknown as V4;
    const s = p.x.div(2 * HALF_W_M).add(0.5);
    const t = p.z.div(2 * HALF_D_M).add(0.5);
    const weight = float(1).sub(p.y.sub(COURSE_M).div(HUG_M - COURSE_M).clamp(0, 1));
    m.positionNode = (positionLocal as unknown as V3).add(vec3(0, mix(mix(c.x, c.y, s), mix(c.z, c.w, s), t).mul(weight), 0)) as never;
    return m;
  }

  #plaqueMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.plaques';
    m.metalness = 0;
    m.roughness = 0.3;
    m.map = this.#atlas.texture;
    const row = (attribute('aSite', 'float') as unknown as F).mul(-ROW_PX / ATLAS_H);
    const ink = (texture(this.#atlas.texture, (uv() as unknown as V2).add(vec2(0, row)) as never) as unknown as V4).rgb as unknown as V3;
    m.colorNode = ink as never;
    const warm = new Color(WARM);
    // The letters shine, a little more near the lamp, and the dark stone behind them stays dark.
    const shine = max(ink.x, ink.y).smoothstep(0.04, 0.5).mul(uplight().mul(0.03).add(0.72));
    m.emissiveNode = ink.mul(shine).mul(vec3(warm.r, warm.g, warm.b)).mul(this.#lights).mul(NIGHT_GLOW.letters) as never;
    return m;
  }

  #groundMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.ground';
    m.roughness = 1;
    m.metalness = 0;
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -1;
    const part = attribute('aPart', 'vec3') as unknown as V3;
    // By day a soft shade. After dark the same sheet carries the light of the strip.
    m.colorNode = vec3(0.004, 0.004, 0.004) as never;
    m.emissiveNode = vec3(1, 0.66, 0.34).mul(part.z).mul(this.#lights).mul(NIGHT_GLOW.ground) as never;
    m.opacityNode = mix(part.y, max(part.y.mul(0.6), part.z.mul(0.55)), this.#lights) as never;
    // An instance folds the sheets of the other sites into a single point.
    const own = part.x.sub(attribute('aSite', 'float') as unknown as F).abs().lessThan(0.5);
    m.positionNode = (positionLocal as unknown as V3).mul(own.select(1, 0)) as never;
    return m;
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    geometry.setAttribute('aSite', new InterleavedBufferAttribute(this.#own, 1, 0));
    geometry.setAttribute('aCorners', new InterleavedBufferAttribute(this.#own, 4, 1));
    const mesh = new InstancedMesh(geometry, material, MONOLITH_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the stones in the mask, one after the other. Nothing here makes an object. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    let n = 0;
    const own = this.#own.array;
    this.#box.makeEmpty();
    for (let i = 0; i < MONOLITH_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      const { site, y, corners, matrix } = this.placements[i]!;
      for (let k = 0; k < this.#layers.length; k++) this.#layers[k]!.setMatrixAt(n, matrix);
      own[n * OWN_SIZE] = i;
      for (let k = 0; k < 4; k++) own[n * OWN_SIZE + 1 + k] = corners[k]!;
      this.#box.min.min(TMP.set(site.x - REACH_M, y - SKIRT_M - 0.5, site.z - REACH_M));
      this.#box.max.max(TMP.set(site.x + REACH_M, y + MONOLITH_H_M + 0.1, site.z + REACH_M));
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
    // A camera without a finite place keeps the last picture.
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < MONOLITH_COUNT; i++) {
      const { site } = this.placements[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((site.x - x) ** 2 + (site.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    this.#show(mask);
  }

  updateNight(): void {
    const { environment } = this.#s;
    if (this.#disposed || !environment) return;
    this.#lights.value = lightStrength(environment.night);
  }

  get meshes(): readonly InstancedMesh[] {
    return [...this.#layers];
  }

  get visibleMonoliths(): readonly PlacedMonolith[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): MonolithsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((m) => m.visible && m.count > 0).length,
      visibleMonoliths: this.visibleMonoliths.length,
      trianglesPerMonolith: this.#layers.slice(1).reduce((n, m) => n + trianglesOf(m.geometry), 0),
      visibleTriangles: this.#layers.reduce((n, m) => n + (m.visible ? m.count * trianglesOf(m.geometry) : 0), 0),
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
    for (const m of this.#materials) m.dispose();
    this.#atlas.texture.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
