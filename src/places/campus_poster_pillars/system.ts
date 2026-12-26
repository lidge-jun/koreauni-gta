/**
 * The eight pillars in the world: three instanced meshes, no light source, no shadow casting, no collider.
 * updateCulling() and updateNight() run in every frame and make no objects.
 */
import { Box3, Color, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, MeshStandardNodeMaterial, Quaternion, Sphere, Vector2, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, max, mix, mx_noise_float, positionGeometry, positionLocal, texture, uniform, uv, varying, vec2, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { familyOf } from '../anam_signage_craft/fonts.ts';
import { COURSE_M, EAVES, FIXED_PANEL, HEIGHT_M, HUG_M, POOL_REACH_M, SKIRT_M, buildBody, buildGround, buildWrap } from './craft.ts';
import { ATLAS_H, ATLAS_W, PITCH_X, POSTER_COLS, POSTER_FONTS, POSTER_H, createPosterAtlas } from './posters.ts';
import type { PosterAtlas } from './posters.ts';
import { BASE_R_M, CULL_DISTANCE_M, MAX_FOOT_GAP_M, MODULE_NAME, PILLAR_COUNT, PILLAR_SITES, lightStrength, pointOf } from './sites.ts';
import type { PosterPillarSite } from './sites.ts';

export type PosterPillarServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment' | 'assets'>>;

export interface PlacedPillar {
  readonly site: PosterPillarSite;
  /** Height of the pillar: the ground below its axis, on the plane that fits the edge of its base best. */
  readonly y: number;
  /** Rise of that plane along x and z of the pillar's frame. */
  readonly slope: readonly [number, number];
  readonly matrix: Matrix4;
}

export interface PosterPillarsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visiblePillars: number;
  /** Of one pillar, without the sheet on the ground, and of everything in view. */
  readonly trianglesPerPillar: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly lights: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

const UP = new Vector3(0, 1, 0);
const REACH_M = BASE_R_M + POOL_REACH_M;
/** Number of the site, slope of the ground and the four posters, side by side in one buffer for all meshes. */
const OWN_SIZE = 7;
/** Colour of the lights, between ivory and amber. */
export const WARM = 0xffd9a0;
/** Strength of the lights at full night. */
export const NIGHT_GLOW = { body: 1, wrap: 0.98, ground: 0.22 } as const;
/** Points along the edge of the base at which the ground is measured. */
const SEAT_POINTS = 32;
/** The most that uneven ground lifts or lowers a pillar, metres. */
const SEAT_SHIFT_M = MAX_FOOT_GAP_M * 0.75;
const TMP = new Vector3();

/** Whether every font of the posters is on the page. */
export function fontsArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  const here = new Set<string>();
  for (const f of document.fonts) if (f.status === 'loaded') here.add(f.family.replace(/["']/g, ''));
  return POSTER_FONTS.every((f) => here.has(familyOf(f).split('"')[1]!));
}
const trianglesOf = (g: BufferGeometry): number => (g.index?.count ?? g.getAttribute('position').count) / 3;

export class PosterPillarsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedPillar[];

  readonly #s: PosterPillarServices;
  readonly #atlas: PosterAtlas;
  readonly #layers: InstancedMesh[];
  readonly #materials: readonly MeshStandardNodeMaterial[];
  readonly #own = new InstancedInterleavedBuffer(new Float32Array(PILLAR_COUNT * OWN_SIZE), OWN_SIZE);
  /** x: strength of the lights. A vector, because writing into a uniform of one number would make an object each time. */
  readonly #lights = uniform(new Vector2());
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  #fonts: FontFaceSet | null = null;
  /** The hour for which the lights were worked out. */
  #night: number | undefined = undefined;
  /** Bit n is set while pillar n is drawn. */
  #shown = -1;
  #disposed = false;

  constructor(s: PosterPillarServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = PILLAR_SITES.map((site) => this.#place(site));
    this.#atlas = createPosterAtlas();
    const body = this.#bodyMaterial();
    const wrap = this.#wrapMaterial();
    const ground = this.#groundMaterial();
    this.#materials = [ground, body, wrap];
    this.#layers = [
      this.#layer('ground', buildGround((index, u, v) => this.#localGround(index, u, v)), ground),
      this.#layer('body', buildBody(), body),
      this.#layer('wrap', buildWrap(), wrap),
    ];
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << PILLAR_COUNT) - 1);
    this.updateCulling();

    // Without the fonts of the game the posters are drawn with those of the system first, and once more when the fonts have come.
    if (this.#atlas.painted && !fontsArrived() && typeof document !== 'undefined' && document.fonts instanceof EventTarget) {
      this.#fonts = document.fonts;
      this.#fonts.addEventListener('loadingdone', this.#onFonts);
    }
  }

  readonly #onFonts = (): void => {
    if (this.#disposed || !fontsArrived()) return;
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

  /** The pillar stands plumb. Its lowest step takes up the slope, and what is uneven along its edge is shared out evenly. */
  #place(site: PosterPillarSite): PlacedPillar {
    const edge = Array.from({ length: SEAT_POINTS }, (_, i) => {
      const a = (i / SEAT_POINTS) * Math.PI * 2;
      const [u, v] = [BASE_R_M * Math.sin(a), BASE_R_M * Math.cos(a)];
      return [u, v, this.#height(...pointOf(site, u, v))] as const;
    });
    const middle = edge.reduce((n, q) => n + q[2], 0) / SEAT_POINTS;
    // Least squares over an even circle, on which the sums do not mix.
    const share = (SEAT_POINTS * BASE_R_M * BASE_R_M) / 2;
    const slope = [edge.reduce((n, [u, , y]) => n + u * (y - middle), 0) / share, edge.reduce((n, [, v, y]) => n + v * (y - middle), 0) / share] as const;
    let low = 0;
    let high = 0;
    for (const [u, v, y] of edge) {
      const over = y - middle - slope[0] * u - slope[1] * v;
      low = Math.min(low, over);
      high = Math.max(high, over);
    }
    const y = middle + Math.min(SEAT_SHIFT_M, Math.max(-SEAT_SHIFT_M, (low + high) / 2));
    return { site, y, slope, matrix: new Matrix4().compose(new Vector3(site.x, y, site.z), new Quaternion().setFromAxisAngle(UP, site.yaw), new Vector3(1, 1, 1)) };
  }

  /** Height of the ground at a point of a pillar's frame, seen from the height of that pillar. */
  #localGround(index: number, u: number, v: number): number {
    const { site, y } = this.placements[index]!;
    return this.#height(...pointOf(site, u, v)) - y;
  }

  #bodyMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.body';
    const look = attribute('aSurface', 'vec3') as unknown as V3;
    const light = attribute('aLight', 'vec2') as unknown as V2;
    const p = positionGeometry as unknown as V3;
    // Speckles of the granite, from fine to coarse. Metal has next to none.
    const speck = (mx_noise_float(p.mul(90)) as unknown as F).mul(0.18).add((mx_noise_float(p.mul(23)) as unknown as F).mul(0.09));
    const paint = (vertexColor() as unknown as V4).rgb.mul(speck.mul(look.z).add(1)) as unknown as V3;
    m.colorNode = paint as never;
    m.roughnessNode = look.x as never;
    m.metalnessNode = look.y as never;
    const warm = new Color(WARM);
    m.emissiveNode = vec3(warm.r, warm.g, warm.b).mul(paint).mul(light.x.add(light.y)).mul(this.#lights.x).mul(NIGHT_GLOW.body) as never;
    // The same as groundShift() in craft.ts.
    const slope = attribute('aSlope', 'vec2') as unknown as V2;
    const weight = float(1).sub(p.y.sub(COURSE_M).div(HUG_M - COURSE_M).clamp(0, 1));
    m.positionNode = (positionLocal as unknown as V3).add(vec3(0, slope.x.mul(p.x).add(slope.y.mul(p.z)).mul(weight), 0)) as never;
    return m;
  }

  #wrapMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.wrap';
    m.metalness = 0;
    m.roughness = 0.62;
    m.map = this.#atlas.texture;
    // Each of the four sheets moves from the first poster of the atlas to the one that this pillar has there.
    const panel = attribute('aPanel', 'float') as unknown as F;
    const set = attribute('aPosters', 'vec4') as unknown as V4;
    const mine = (k: number): F => panel.sub(k).abs().lessThan(0.5).select(1, 0) as unknown as F;
    const n = set.x.mul(mine(0)).add(set.y.mul(mine(1))).add(set.z.mul(mine(2))).add(set.w.mul(mine(3))).add(0.5).floor() as unknown as F;
    const row = n.add(0.5).div(POSTER_COLS).floor() as unknown as F;
    const move = vec2(n.sub(row.mul(POSTER_COLS)).mul(PITCH_X / ATLAS_W), row.mul(-POSTER_H / ATLAS_H)).mul(float(1).sub(mine(FIXED_PANEL)));
    const ink = (texture(this.#atlas.texture, varying((uv() as unknown as V2).add(move)) as never) as unknown as V4).rgb as unknown as V3;
    const below = float(EAVES.y).sub((positionGeometry as unknown as V3).y).max(0) as unknown as F;
    // The eaves shade the upper end of the shaft by day.
    m.colorNode = ink.mul(float(1).sub(below.mul(-6).exp().mul(0.38))) as never;
    // After dark the ring below the eaves washes the sheets from above: bright at the crown, fading softly down to the lower band.
    const wash = below.mul(-1.45).exp().mul(0.95).add(0.05);
    const warm = new Color(WARM);
    m.emissiveNode = ink.mul(vec3(warm.r, warm.g, warm.b)).mul(wash).mul(this.#lights.x).mul(NIGHT_GLOW.wrap) as never;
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
    // By day a soft shade. After dark the same sheet carries the light of the ring.
    m.colorNode = vec3(0.004, 0.004, 0.004) as never;
    m.emissiveNode = vec3(1, 0.66, 0.34).mul(part.z).mul(this.#lights.x).mul(NIGHT_GLOW.ground) as never;
    m.opacityNode = mix(part.y, max(part.y.mul(0.6), part.z.mul(0.55)), this.#lights.x) as never;
    // An instance folds the sheets of the seven other sites into a single point.
    const own = part.x.sub(attribute('aSite', 'float') as unknown as F).abs().lessThan(0.5);
    m.positionNode = (positionLocal as unknown as V3).mul(own.select(1, 0)) as never;
    return m;
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    geometry.setAttribute('aSite', new InterleavedBufferAttribute(this.#own, 1, 0));
    geometry.setAttribute('aSlope', new InterleavedBufferAttribute(this.#own, 2, 1));
    geometry.setAttribute('aPosters', new InterleavedBufferAttribute(this.#own, 4, 3));
    const mesh = new InstancedMesh(geometry, material, PILLAR_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the pillars in the mask, one after the other. Nothing here makes an object. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    let n = 0;
    const own = this.#own.array;
    this.#box.makeEmpty();
    for (let i = 0; i < PILLAR_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      const { site, y, slope, matrix } = this.placements[i]!;
      for (let k = 0; k < this.#layers.length; k++) this.#layers[k]!.setMatrixAt(n, matrix);
      const at = n * OWN_SIZE;
      own[at] = i;
      own[at + 1] = slope[0];
      own[at + 2] = slope[1];
      for (let k = 0; k < 4; k++) own[at + 3 + k] = site.posters[k]!;
      this.#box.min.min(TMP.set(site.x - REACH_M, y - SKIRT_M - 0.5, site.z - REACH_M));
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

  /** Draws only what stands within CULL_DISTANCE_M of the camera on the ground plane. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    // A camera without a finite place keeps the last picture.
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < PILLAR_COUNT; i++) {
      const { site } = this.placements[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((site.x - x) ** 2 + (site.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    this.#show(mask);
  }

  updateNight(): void {
    const night = this.#s.environment?.night;
    if (this.#disposed || night === undefined || night === this.#night) return;
    this.#night = night;
    this.#lights.value.x = lightStrength(night);
  }

  get meshes(): readonly InstancedMesh[] {
    return [...this.#layers];
  }

  get visiblePillars(): readonly PlacedPillar[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): PosterPillarsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLightCount++; });
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((m) => m.visible && m.count > 0).length,
      visiblePillars: this.visiblePillars.length,
      trianglesPerPillar: this.#layers.slice(1).reduce((n, m) => n + trianglesOf(m.geometry), 0),
      visibleTriangles: this.#layers.reduce((n, m) => n + (m.visible ? m.count * trianglesOf(m.geometry) : 0), 0),
      pointLightCount,
      colliderCount: 0,
      lights: this.#lights.value.x,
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
