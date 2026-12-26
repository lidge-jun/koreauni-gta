/**
 * The twelve fingerposts in the world: three instanced meshes, no light source, no shadow casting, no collider.
 * updateCulling() and updateNight() run in every frame and make no objects.
 */
import { Box3, Color, DynamicDrawUsage, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, MeshStandardNodeMaterial, Quaternion, Sphere, Vector2, Vector3 } from 'three/webgpu';
import type { BufferAttribute, BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, max, mix, mx_noise_float, positionGeometry, positionLocal, smoothstep, texture, uniform, uv, varying, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { familyOf } from '../anam_signage_craft/fonts.ts';
import { ATLAS_H, ATLAS_W, WAYFINDING_FONTS, cellOf, createWayfindingAtlas } from './atlas.ts';
import type { WayfindingAtlas } from './atlas.ts';
import { COURSE_M, HEIGHT_M, HUG_M, PLATE, POOL_INDICES, POOL_REACH_M, SKIRT_M, buildArrow, buildGround, buildPost } from './craft.ts';
import { ARROW_COUNT, BASE_R_M, CULL_DISTANCE_M, MAX_FOOT_GAP_M, MODULE_NAME, SITE_COUNT, WAYFINDING_ARROWS, WAYFINDING_SITES, lightStrength } from './sites.ts';
import type { WayfindingArrow, WayfindingSite } from './sites.ts';

export type WayfindingServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment' | 'assets'>>;

export interface PlacedPost {
  readonly site: WayfindingSite;
  /** Height of the post: the ground below its axis, on the plane that fits the edge of its base best. */
  readonly y: number;
  /** Rise of that plane along x and z. */
  readonly slope: readonly [number, number];
  readonly matrix: Matrix4;
  readonly arrows: readonly PlacedArrow[];
}

export interface PlacedArrow {
  readonly arrow: WayfindingArrow;
  /** From the first cell of the atlas to the one of this arrow. */
  readonly move: readonly [number, number];
  readonly matrix: Matrix4;
}

export interface WayfindingStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visiblePosts: number;
  readonly visibleArrows: number;
  /** With all posts in view, and of what is in view now. */
  readonly totalTriangles: number;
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
const ONE = new Vector3(1, 1, 1);
const REACH_M = Math.max(BASE_R_M + POOL_REACH_M, PLATE.tip);
/** Colour of the lights, between ivory and amber. */
export const WARM = 0xffd9a0;
/** Strength of the lights at full night. */
export const NIGHT_GLOW = { post: 1, letters: 0.85, plate: 0.09, collar: 0.3, ground: 0.16 } as const;
/** The green channel of the atlas, from which on a colour counts as ivory. Crimson has 0 there, brass 0.27 and ivory 0.88. */
export const IVORY_GREEN = [0.4, 0.8] as const;
/** Points along the edge of the base at which the ground is measured. */
const SEAT_POINTS = 32;
/** The most that uneven ground lifts or lowers a post, metres. */
const SEAT_SHIFT_M = MAX_FOOT_GAP_M * 0.75;
const TMP = new Vector3();

/** Whether every font of the arrows is on the page. */
export function fontsArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  const here = new Set<string>();
  for (const f of document.fonts) if (f.status === 'loaded') here.add(f.family.replace(/["']/g, ''));
  return WAYFINDING_FONTS.every((f) => here.has(familyOf(f).split('"')[1]!));
}
const trianglesOf = (g: BufferGeometry): number => (g.index?.count ?? g.getAttribute('position').count) / 3;

export class WayfindingSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedPost[];

  readonly #s: WayfindingServices;
  readonly #atlas: WayfindingAtlas;
  readonly #ground: InstancedMesh;
  readonly #posts: InstancedMesh;
  readonly #arrows: InstancedMesh;
  readonly #layers: InstancedMesh[];
  readonly #materials: readonly MeshStandardNodeMaterial[];
  readonly #slopes = new InstancedInterleavedBuffer(new Float32Array(SITE_COUNT * 2), 2);
  readonly #cells = new InstancedInterleavedBuffer(new Float32Array(ARROW_COUNT * 2), 2);
  /** The index of the ground with the sheets of all posts, from which the visible ones are copied. */
  readonly #sheets: Uint32Array;
  /** x: strength of the lights. A vector, because writing into a uniform of one number would make an object each time. */
  readonly #lights = uniform(new Vector2());
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  #fonts: FontFaceSet | null = null;
  /** The hour for which the lights were worked out. */
  #night: number | undefined = undefined;
  /** Bit n is set while post n is drawn. */
  #shown = -1;
  #disposed = false;

  constructor(s: WayfindingServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = WAYFINDING_SITES.map((site) => this.#place(site));
    this.#atlas = createWayfindingAtlas();

    const sheets = buildGround((x, z) => this.#height(x, z));
    this.#sheets = Uint32Array.from(sheets.index!.array);
    (sheets.index as BufferAttribute).setUsage(DynamicDrawUsage);
    const post = buildPost();
    post.setAttribute('aSlope', new InterleavedBufferAttribute(this.#slopes, 2, 0));
    const arrow = buildArrow();
    arrow.setAttribute('aCell', new InterleavedBufferAttribute(this.#cells, 2, 0));

    this.#materials = [this.#groundMaterial(), this.#postMaterial(), this.#arrowMaterial()];
    // The sheets carry their places on the map themselves, so one instance shows all of them.
    this.#ground = this.#layer('ground', sheets, this.#materials[0]!, 1);
    this.#ground.setMatrixAt(0, new Matrix4());
    this.#posts = this.#layer('post', post, this.#materials[1]!, SITE_COUNT);
    this.#arrows = this.#layer('arrow', arrow, this.#materials[2]!, ARROW_COUNT);
    this.#layers = [this.#ground, this.#posts, this.#arrows];
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << SITE_COUNT) - 1);
    this.updateCulling();

    // Without the font of the game the arrows are lettered with that of the system first, and once more when the font has come.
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

  /** The post stands plumb. Its lower step takes up the slope, and what is uneven along its edge is shared out evenly. */
  #place(site: WayfindingSite): PlacedPost {
    const edge = Array.from({ length: SEAT_POINTS }, (_, i) => {
      const a = (i / SEAT_POINTS) * Math.PI * 2;
      const [u, v] = [BASE_R_M * Math.sin(a), BASE_R_M * Math.cos(a)];
      return [u, v, this.#height(site.x + u, site.z + v)] as const;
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
    const arrows = WAYFINDING_ARROWS.filter((a) => a.site === site).map((arrow): PlacedArrow => {
      const [px, py] = cellOf(arrow);
      return { arrow, move: [px / ATLAS_W, -py / ATLAS_H], matrix: new Matrix4().compose(new Vector3(site.x, y + arrow.y, site.z), new Quaternion().setFromAxisAngle(UP, arrow.yaw), ONE) };
    });
    return { site, y, slope, matrix: new Matrix4().makeTranslation(site.x, y, site.z), arrows };
  }

  #postMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.post';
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
    m.emissiveNode = vec3(warm.r, warm.g, warm.b).mul(paint).mul(light.x.add(light.y)).mul(this.#lights.x).mul(NIGHT_GLOW.post) as never;
    // The same as groundShift() in craft.ts.
    const slope = attribute('aSlope', 'vec2') as unknown as V2;
    const weight = float(1).sub(p.y.sub(COURSE_M).div(HUG_M - COURSE_M).clamp(0, 1));
    m.positionNode = (positionLocal as unknown as V3).add(vec3(0, slope.x.mul(p.x).add(slope.y.mul(p.z)).mul(weight), 0)) as never;
    return m;
  }

  #arrowMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.arrow';
    m.map = this.#atlas.texture;
    const look = attribute('aLook', 'vec4') as unknown as V4;
    const move = attribute('aCell', 'vec2') as unknown as V2;
    const ink = (texture(this.#atlas.texture, varying((uv() as unknown as V2).add(move)) as never) as unknown as V4).rgb as unknown as V3;
    const paint = mix(ink, look.rgb, look.a) as unknown as V3;
    m.colorNode = paint as never;
    m.roughnessNode = mix(float(0.48), float(0.38), look.a) as never;
    m.metalnessNode = look.a.mul(0.5) as never;
    // After dark the ivory letters glow by themselves. Plate, edge and collar get just enough light of the ring to show their colours.
    const warm = new Color(WARM);
    const letters = smoothstep(IVORY_GREEN[0], IVORY_GREEN[1], ink.g).mul(NIGHT_GLOW.letters).add(NIGHT_GLOW.plate);
    m.emissiveNode = paint.mul(vec3(warm.r, warm.g, warm.b)).mul(mix(letters, float(NIGHT_GLOW.collar), look.a)).mul(this.#lights.x) as never;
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
    const part = attribute('aPart', 'vec2') as unknown as V2;
    // By day a soft shade. After dark the same sheet carries the light of the ring.
    m.colorNode = vec3(0.004, 0.004, 0.004) as never;
    m.emissiveNode = vec3(1, 0.66, 0.34).mul(part.y).mul(this.#lights.x).mul(NIGHT_GLOW.ground) as never;
    m.opacityNode = mix(part.x, max(part.x.mul(0.6), part.y.mul(0.5)), this.#lights.x) as never;
    return m;
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial, count: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the posts in the mask, one after the other. Nothing here makes an object. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    let posts = 0;
    let arrows = 0;
    const index = this.#ground.geometry.index!;
    this.#box.makeEmpty();
    for (let i = 0; i < SITE_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      const placed = this.placements[i]!;
      const { site, y, slope } = placed;
      this.#posts.setMatrixAt(posts, placed.matrix);
      this.#slopes.array[posts * 2] = slope[0];
      this.#slopes.array[posts * 2 + 1] = slope[1];
      for (let k = 0; k < POOL_INDICES; k++) index.array[posts * POOL_INDICES + k] = this.#sheets[i * POOL_INDICES + k]!;
      for (let k = 0; k < placed.arrows.length; k++) {
        const { matrix, move } = placed.arrows[k]!;
        this.#arrows.setMatrixAt(arrows, matrix);
        this.#cells.array[arrows * 2] = move[0];
        this.#cells.array[arrows * 2 + 1] = move[1];
        arrows++;
      }
      this.#box.min.min(TMP.set(site.x - REACH_M, y - SKIRT_M - 0.5, site.z - REACH_M));
      this.#box.max.max(TMP.set(site.x + REACH_M, y + HEIGHT_M + 0.1, site.z + REACH_M));
      posts++;
    }
    if (posts > 0) this.#box.getBoundingSphere(this.#sphere);
    this.#slopes.needsUpdate = true;
    this.#cells.needsUpdate = true;
    index.needsUpdate = true;
    this.#ground.geometry.setDrawRange(0, posts * POOL_INDICES);
    this.#ground.count = posts > 0 ? 1 : 0;
    this.#posts.count = posts;
    this.#arrows.count = arrows;
    for (let k = 0; k < this.#layers.length; k++) {
      const mesh = this.#layers[k]!;
      mesh.visible = posts > 0;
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
    for (let i = 0; i < SITE_COUNT; i++) {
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

  /** Ground, posts and arrows. Empty after dispose(). */
  get meshes(): readonly InstancedMesh[] {
    return [...this.#layers];
  }

  get visiblePosts(): readonly PlacedPost[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): WayfindingStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLightCount++; });
    const [ground, posts, arrows] = this.#layers;
    const [perPost, perArrow] = [posts ? trianglesOf(posts.geometry) : 0, arrows ? trianglesOf(arrows.geometry) : 0];
    const seen = this.visiblePosts;
    const visibleArrows = seen.reduce((n, p) => n + p.arrows.length, 0);
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((m) => m.visible && m.count > 0).length,
      visiblePosts: seen.length,
      visibleArrows,
      totalTriangles: (ground ? trianglesOf(ground.geometry) : 0) + SITE_COUNT * perPost + ARROW_COUNT * perArrow,
      visibleTriangles: (seen.length * POOL_INDICES) / 3 + seen.length * perPost + visibleArrows * perArrow,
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
