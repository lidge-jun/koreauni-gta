/**
 * The six sculptures in the world: three static meshes, no light source, no shadow casting, no collider.
 * Each mesh holds all sites, and its draw range shows the ones in view. updateCulling() and updateNight() run in every frame and make no objects.
 */
import { Box3, Color, Group, Mesh, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, max, mix, mx_noise_float, texture, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { buildGround, buildPlaques, buildSculptures, HIGHEST_M, POOL_REACH_M, SKIRT_M } from './craft.ts';
import type { Batch, Seat, Span } from './craft.ts';
import { createPlaqueAtlas } from './plaques.ts';
import type { PlaqueAtlas } from './plaques.ts';
import { CULL_DISTANCE_M, HALF_M, lightStrength, MODULE_NAME, pointOf, SCULPTURE_COUNT, SCULPTURE_SITES } from './sites.ts';
import type { SculptureSite } from './sites.ts';

export type ArtSculptureServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface ArtSculpturesStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleSculptures: number;
  readonly triangles: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly lights: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type SculptureMesh = Mesh<BufferGeometry, MeshStandardNodeMaterial>;

const REACH_M = HALF_M + POOL_REACH_M;
/** Colour of the uplights, between ivory and amber. */
export const WARM = 0xffc98a;
/** Strength of the lights at full night. */
export const NIGHT_GLOW = { sculptures: 1.5, plaques: 0.5, ground: 0.3 } as const;
/** The font of the plaques, loaded by the user interface. */
const PLAQUE_FONT = 'Nanum Notice';
/** Frames between two looks for that font. */
const FONT_EVERY = 60;

/** What there is to draw from one sculpture to another in the order of the sites: a range of vertices in each mesh, and the bounds. */
interface View { readonly starts: readonly number[]; readonly counts: readonly number[]; readonly box: Box3; readonly sphere: Sphere }

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(PLAQUE_FONT)) return true;
  return false;
}

export class ArtSculpturesSystem {
  readonly root = new Group();
  readonly seats: readonly Seat[];

  readonly #s: ArtSculptureServices;
  readonly #atlas: PlaqueAtlas;
  readonly #meshes: SculptureMesh[] = [];
  readonly #spans: (readonly Span[])[] = [];
  /** Worked out once, so that nothing is made when a sculpture comes into view: first sculpture times their number, plus the last one. */
  readonly #views: readonly (View | null)[];
  readonly #lights = uniform(0);
  /** The fonts of the page while the one of the plaques is still to come. */
  #fonts: FontFaceSet | null = null;
  #frames = 0;
  /** Bit n is set while sculpture n is drawn. */
  #shown = -1;
  #disposed = false;

  constructor(s: ArtSculptureServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.seats = SCULPTURE_SITES.map((site) => this.#seat(site));
    this.#atlas = createPlaqueAtlas();
    this.#layer('ground', buildGround(this.seats), this.#groundMaterial());
    this.#layer('sculptures', buildSculptures(this.seats), this.#sculptureMaterial());
    this.#layer('plaques', buildPlaques(this.seats), this.#plaqueMaterial());
    this.#views = Array.from({ length: SCULPTURE_COUNT ** 2 }, (_, i) => this.#view(Math.floor(i / SCULPTURE_COUNT), i % SCULPTURE_COUNT));
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << SCULPTURE_COUNT) - 1);
    this.updateCulling();

    // The plaques are drawn with fonts of the system first and once more when the fonts of the game are there.
    if (this.#atlas.painted && !fontArrived() && typeof document !== 'undefined' && document.fonts instanceof EventTarget) {
      this.#fonts = document.fonts;
      this.#fonts.addEventListener('loadingdone', this.#onFonts);
    }
  }

  readonly #onFonts = (): void => {
    if (this.#disposed || !this.#fonts || !fontArrived()) return;
    this.#fonts.removeEventListener('loadingdone', this.#onFonts);
    this.#fonts = null;
    this.#atlas.repaint();
  };

  /** The user interface adds fonts that are loaded already, and the browser sends no event for those. So this looks for itself until the font is there. */
  updateFonts(): void {
    if (this.#fonts && ++this.#frames % FONT_EVERY === 0) this.#onFonts();
  }

  #height(x: number, z: number): number {
    const { world } = this.#s;
    const y = world.ground(x, z)?.y;
    if (y !== undefined && Number.isFinite(y)) return y;
    const t = world.terrainHeight(x, z);
    return Number.isFinite(t) ? t : 0;
  }

  /** A sculpture stands plumb at the mean height of the four corners of its base. */
  #seat(site: SculptureSite): Seat {
    let y = 0;
    for (const u of [-1, 1]) for (const v of [-1, 1]) y += this.#height(...pointOf(site, u * HALF_M, v * HALF_M)) / 4;
    return { site, y, ground: (u, v) => this.#height(...pointOf(site, u, v)) - y };
  }

  #sculptureMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    const paint = attribute('color', 'vec3') as unknown as V3;
    const look = attribute('artSurface', 'vec4') as unknown as V4;
    const local = attribute('artLocal', 'vec4') as unknown as V4;
    const p = local.xyz as unknown as V3;
    // Speckles of the granite, from fine to coarse.
    const speck = (mx_noise_float(p.mul(90)) as unknown as F).mul(0.2).add((mx_noise_float(p.mul(23)) as unknown as F).mul(0.1)).mul(look.z);
    // Brushed metal: lines that are long in one direction and fine in the others.
    const brush = (mx_noise_float(p.mul(vec3(7, 210, 7))) as unknown as F).mul(look.w);
    const tone = paint.mul(speck.add(brush.mul(0.1)).add(1)) as unknown as V3;
    m.colorNode = tone as never;
    m.metalnessNode = look.x as never;
    m.roughnessNode = look.y.add(brush.mul(0.12)).clamp(0.08, 1) as never;
    const warm = new Color(WARM);
    // Metal throws back more of the lamp than its dark colour would.
    m.emissiveNode = vec3(warm.r, warm.g, warm.b).mul(tone.add(look.x.mul(0.05))).mul(local.w).mul(this.#lights).mul(NIGHT_GLOW.sculptures) as never;
    return m;
  }

  #plaqueMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.metalness = 0;
    m.roughness = 0.62;
    m.map = this.#atlas.texture;
    const ink = (texture(this.#atlas.texture, uv() as unknown as V2) as unknown as V4).rgb as unknown as V3;
    m.colorNode = ink as never;
    const warm = new Color(WARM);
    m.emissiveNode = ink.mul(vec3(warm.r, warm.g, warm.b)).mul(this.#lights).mul(NIGHT_GLOW.plaques) as never;
    return m;
  }

  #groundMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.roughness = 1;
    m.metalness = 0;
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -1;
    const pool = attribute('artPool', 'vec2') as unknown as V2;
    // By day a soft shade. After dark the same sheet carries the light of the lamps.
    m.colorNode = vec3(0.004, 0.004, 0.004) as never;
    m.emissiveNode = vec3(1, 0.62, 0.3).mul(pool.y).mul(this.#lights).mul(NIGHT_GLOW.ground) as never;
    m.opacityNode = mix(pool.x, max(pool.x.mul(0.6), pool.y.mul(0.6)), this.#lights) as never;
    return m;
  }

  #layer(name: string, { geometry, spans }: Batch, material: MeshStandardNodeMaterial): void {
    const mesh = new Mesh(geometry, material);
    mesh.name = material.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.#meshes.push(mesh);
    this.#spans.push(spans);
    this.root.add(mesh);
  }

  #view(first: number, last: number): View | null {
    if (last < first) return null;
    const box = new Box3();
    for (const { site, y } of this.seats.slice(first, last + 1)) {
      box.expandByPoint(new Vector3(site.x - REACH_M, y - SKIRT_M - 0.5, site.z - REACH_M));
      box.expandByPoint(new Vector3(site.x + REACH_M, y + HIGHEST_M + 0.1, site.z + REACH_M));
    }
    const starts = this.#spans.map((spans) => spans[first]!.start);
    return { starts, counts: this.#spans.map((spans, k) => spans[last]!.start + spans[last]!.count - starts[k]!), box, sphere: box.getBoundingSphere(new Sphere()) };
  }

  /** Shows the sculptures in the mask. Those in view at the same time follow each other in the geometry, so one range is enough. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    let first = -1;
    let last = -1;
    for (let i = 0; i < SCULPTURE_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      if (first < 0) first = i;
      last = i;
    }
    const view = first < 0 ? null : this.#views[first * SCULPTURE_COUNT + last]!;
    for (let k = 0; k < this.#meshes.length; k++) {
      const mesh = this.#meshes[k]!;
      mesh.visible = view !== null;
      if (!view) continue;
      mesh.geometry.setDrawRange(view.starts[k]!, view.counts[k]!);
      mesh.geometry.boundingBox = view.box;
      mesh.geometry.boundingSphere = view.sphere;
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
    for (let i = 0; i < SCULPTURE_COUNT; i++) {
      const { site } = this.seats[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((site.x - x) ** 2 + (site.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    this.#show(mask);
  }

  updateNight(): void {
    const { environment } = this.#s;
    if (this.#disposed || !environment) return;
    const now = lightStrength(environment.night);
    // Every number that is put into the uniform becomes an object, so it is only set when it changes.
    if (now !== this.#lights.value) this.#lights.value = now;
  }

  get meshes(): readonly SculptureMesh[] {
    return [...this.#meshes];
  }

  /** Sculptures in view, as a set of bits. */
  get shown(): number {
    return this.#disposed ? 0 : this.#shown;
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): ArtSculpturesStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    let shown = 0;
    for (let i = 0; i < SCULPTURE_COUNT; i++) shown += (this.shown >> i) & 1;
    return {
      drawCalls: this.#meshes.length,
      visibleDrawCalls: this.#meshes.filter((m) => m.visible).length,
      visibleSculptures: shown,
      triangles: this.#meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0),
      visibleTriangles: this.#meshes.reduce((n, m) => n + (m.visible ? m.geometry.drawRange.count / 3 : 0), 0),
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
    for (const mesh of this.#meshes) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.#meshes.length = 0;
    this.#atlas.texture.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
