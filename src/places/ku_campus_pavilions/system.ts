/**
 * The six pavilions in the world: three static meshes, no light source, no shadow casting, no collider.
 * Each mesh holds all sites, and its draw range shows the ones in view. updateCulling() and updateNight() run in every frame and make no objects.
 */
import { Box3, Color, Group, Mesh, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, max, mix, mx_noise_float, texture, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { buildGlow, buildPlaques, buildStructure, POOL_REACH_M, SKIRT_M } from './craft.ts';
import type { Batch, Seat, Span } from './craft.ts';
import { createPlaqueAtlas } from './plaques.ts';
import type { PlaqueAtlas } from './plaques.ts';
import { CULL_DISTANCE_M, DRAW_ORDER, HALF_D_M, HALF_W_M, HEIGHT_M, lightStrength, MODULE_NAME, PAVILION_COUNT, PAVILION_SITES, pointOf } from './sites.ts';
import type { PavilionSite } from './sites.ts';

export type PavilionServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PavilionsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visiblePavilions: number;
  /** Triangles of all six pavilions, each counted once. */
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
type PavilionMesh = Mesh<BufferGeometry, MeshStandardNodeMaterial>;

const REACH_M = Math.hypot(HALF_W_M, HALF_D_M) + POOL_REACH_M;
/** Colour of the lines of light, a warm white of about 2700 K. */
export const WARM = 0xffc182;
/** Strength of the lights at full night. */
export const NIGHT_GLOW = { structure: 1.35, plaques: 0.7, lines: 3.2, ground: 0.3 } as const;
/** The font of the name boards, loaded by the user interface. */
const PLAQUE_FONT = 'Nanum Notice';
/** Frames between two looks for that font. */
const FONT_EVERY = 60;

/** What there is to draw for a set of pavilions: a range of the index of each mesh, and the bounds. */
interface View { readonly starts: readonly number[]; readonly counts: readonly number[]; readonly box: Box3; readonly sphere: Sphere }

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(PLAQUE_FONT)) return true;
  return false;
}

/** The shortest row of places in DRAW_ORDER that holds every pavilion in the mask. */
function rowOf(mask: number): readonly [first: number, last: number] {
  let best: [number, number] = [0, DRAW_ORDER.length - 1];
  for (let first = 0; first < DRAW_ORDER.length; first++) {
    let seen = 0;
    for (let last = first; last < DRAW_ORDER.length; last++) {
      seen |= 1 << DRAW_ORDER[last]!;
      if ((seen & mask) !== mask) continue;
      if (last - first < best[1] - best[0]) best = [first, last];
      break;
    }
  }
  return best;
}

export class CampusPavilionsSystem {
  readonly root = new Group();
  readonly seats: readonly Seat[];

  readonly #s: PavilionServices;
  readonly #atlas: PlaqueAtlas;
  readonly #meshes: PavilionMesh[] = [];
  readonly #spans: (readonly Span[])[] = [];
  /** Worked out once for every set of pavilions, so that nothing is made when one comes into view. */
  readonly #views: readonly (View | null)[];
  readonly #lights = uniform(0);
  /** The fonts of the page while the one of the name boards is still to come. */
  #fonts: FontFaceSet | null = null;
  #frames = 0;
  /** Bit n is set while pavilion n is drawn. */
  #shown = -1;
  #disposed = false;

  constructor(s: PavilionServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.seats = PAVILION_SITES.map((site) => this.#seat(site));
    this.#atlas = createPlaqueAtlas();
    this.#layer('structure', buildStructure(this.seats), this.#structureMaterial());
    this.#layer('plaques', buildPlaques(this.seats), this.#plaqueMaterial());
    this.#layer('glow', buildGlow(this.seats), this.#glowMaterial());
    this.#views = Array.from({ length: 1 << PAVILION_COUNT }, (_, mask) => this.#view(mask));
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << PAVILION_COUNT) - 1);
    this.updateCulling();

    // The boards are drawn with fonts of the system first and once more when the fonts of the game are there.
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

  /** A pavilion stands plumb, halfway between the lowest and the highest ground at the edge of its plinth. */
  #seat(site: PavilionSite): Seat {
    let low = Infinity;
    let high = -Infinity;
    for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) {
      if (Math.abs(i) < 4 && Math.abs(k) < 4) continue;
      const h = this.#height(...pointOf(site, (i / 4) * HALF_W_M, (k / 4) * HALF_D_M));
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
    const y = (low + high) / 2;
    return { site, y, ground: (u, v) => this.#height(...pointOf(site, u, v)) - y };
  }

  #structureMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    const tint = attribute('pavTint', 'vec4') as unknown as V4;
    const look = attribute('pavSurface', 'vec4') as unknown as V4;
    const p = attribute('pavGrain', 'vec3') as unknown as V3;
    // Speckles of the granite, from fine to coarse, and streaks of the timber. The place is squeezed along each plank already.
    const fine = mx_noise_float(p.mul(85)) as unknown as F;
    const broad = mx_noise_float(p.mul(21)) as unknown as F;
    const speck = fine.mul(0.2).add(broad.mul(0.09)).mul(look.z);
    const wood = fine.mul(0.16).add(broad.mul(0.24)).mul(look.w);
    const tone = tint.rgb.mul(speck.add(wood).add(1)) as unknown as V3;
    m.colorNode = tone as never;
    m.metalnessNode = look.x as never;
    m.roughnessNode = look.y.add(wood.mul(0.3)).clamp(0.08, 1) as never;
    const warm = new Color(WARM);
    // Bronze throws back more of the light than its dark colour would.
    m.emissiveNode = vec3(warm.r, warm.g, warm.b).mul(tone.add(look.x.mul(0.04))).mul(tint.w).mul(this.#lights).mul(NIGHT_GLOW.structure) as never;
    return m;
  }

  #plaqueMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.metalness = 0;
    m.roughness = 0.55;
    m.map = this.#atlas.texture;
    const ink = (texture(this.#atlas.texture, uv() as unknown as V2) as unknown as V4).rgb as unknown as V3;
    m.colorNode = ink as never;
    const warm = new Color(WARM);
    // The eaves shade the board, so a little of its own colour is always there.
    m.emissiveNode = ink.mul(mix(vec3(0.06, 0.06, 0.06), vec3(warm.r, warm.g, warm.b).mul(NIGHT_GLOW.plaques), this.#lights)) as never;
    return m;
  }

  #glowMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.roughness = 1;
    m.metalness = 0;
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -1;
    const pool = attribute('pavPool', 'vec3') as unknown as V3;
    const warm = new Color(WARM);
    // By day a soft shade on the ground. After dark the same sheet carries the warm wash, and the lines shine.
    m.colorNode = vec3(0.004, 0.004, 0.004) as never;
    m.emissiveNode = vec3(warm.r, warm.g, warm.b).mul(pool.y.mul(NIGHT_GLOW.ground).add(pool.z.mul(NIGHT_GLOW.lines))).mul(this.#lights) as never;
    m.opacityNode = mix(pool.x, max(pool.x.mul(0.6), pool.y.mul(0.55)).add(pool.z), this.#lights).clamp(0, 1) as never;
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

  #view(mask: number): View | null {
    if (mask === 0) return null;
    const [first, last] = rowOf(mask);
    const box = new Box3();
    for (let i = first; i <= last; i++) {
      const { site, y } = this.seats[DRAW_ORDER[i]!]!;
      box.expandByPoint(new Vector3(site.x - REACH_M, y - SKIRT_M - 0.6, site.z - REACH_M));
      box.expandByPoint(new Vector3(site.x + REACH_M, y + HEIGHT_M + 0.1, site.z + REACH_M));
    }
    const starts = this.#spans.map((spans) => spans[first]!.start);
    return { starts, counts: this.#spans.map((spans, k) => spans[last]!.start + spans[last]!.count - starts[k]!), box, sphere: box.getBoundingSphere(new Sphere()) };
  }

  /** Shows the pavilions in the mask. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    const view = this.#views[mask]!;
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
    for (let i = 0; i < PAVILION_COUNT; i++) {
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

  get meshes(): readonly PavilionMesh[] {
    return [...this.#meshes];
  }

  /** Pavilions in view, as a set of bits. */
  get shown(): number {
    return this.#disposed ? 0 : this.#shown;
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): PavilionsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    let shown = 0;
    for (let i = 0; i < PAVILION_COUNT; i++) shown += (this.shown >> i) & 1;
    return {
      drawCalls: this.#meshes.length,
      visibleDrawCalls: this.#meshes.filter((m) => m.visible).length,
      visiblePavilions: shown,
      triangles: this.#meshes.reduce((n, _, k) => n + (this.#spans[k]![0]!.count / 3) * PAVILION_COUNT, 0),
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
