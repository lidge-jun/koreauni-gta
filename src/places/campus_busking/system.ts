/**
 * Runtime of 'campus_busking': three InstancedMeshes for props, prints, and light with rain covers. No point light, no shadow casting, no
 * collider. update() creates no objects.
 */
import { Box3, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, texture, uniform, uv, vec2, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import type { WorldQuery } from '../../contracts/world.ts';
import { BOARD_STEP, createBuskingAtlas, SCORE_STEP } from './atlas.ts';
import type { BuskingAtlas } from './atlas.ts';
import { buildPrints, buildProps, buildVeil, SKIRT_M, STAGE_HEIGHT_M } from './geometry.ts';
import { BUSKING_SITES, CULL_DISTANCE_M, HALF_D_M, HALF_W_M, isBuskingHour, isDry, MODULE_NAME, pointOf } from './sites.ts';
import type { BuskingSite } from './sites.ts';

export type BuskingSceneServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedStage {
  readonly site: BuskingSite;
  /** Frame of the stage: it lies on the plane of the ground. */
  readonly matrix: Matrix4;
  /** Height of the middle, for whoever wants to know whether the player is on the same floor. */
  readonly y: number;
}
export interface BuskingStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleStages: number;
  readonly triangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly lampGlow: number;
  readonly ledGlow: number;
  /** 0 when the things lie open, 1 when the rain covers are on. */
  readonly cover: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const LAMP_GLOW = 2.4;
export const LED_GLOW = 1.8;
/** Share of the warm light that the prints and the ground below the lamp give back. */
const PRINT_GLOW = 0.42;
const POOL_ALPHA = 0.3;
/** Seconds in which lamps, LED and covers follow the weather. */
const EASE_S = 1.2;
const LIMIT_SQ = CULL_DISTANCE_M ** 2;
const share = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);

/** 0 by day and for broken numbers, 1 from dusk on, without a jump in between. */
export function glowOf(night: number | undefined): number {
  const t = share(night === undefined ? 0 : night / 0.6);
  return t * t * (3 - 2 * t);
}

/** The plane that fits the ground below the whole stage. It tilts and is never sheared. Null without solid ground. */
export function stageMatrix(world: Pick<WorldQuery, 'ground'>, q: Pick<BuskingSite, 'x' | 'z' | 'yaw'>): Matrix4 | null {
  if (![q.x, q.z, q.yaw].every(Number.isFinite)) return null;
  let [sum, sumU, sumV, uu, vv, n] = [0, 0, 0, 0, 0, 0];
  for (let i = -6; i <= 6; i++) for (let k = -4; k <= 4; k++) {
    const [u, v] = [(HALF_W_M * i) / 6, (HALF_D_M * k) / 4];
    const y = world.ground(...pointOf(q, u, v))?.y;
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
  return new Matrix4().makeBasis(side, up, front).setPosition(q.x, sum / n, q.z);
}

export class BuskingSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedStage[];
  readonly atlas: BuskingAtlas;
  readonly #s: BuskingSceneServices;
  readonly #materials: readonly MeshStandardNodeMaterial[];
  readonly #meshes: readonly InstancedMesh[];
  readonly #column: InstancedBufferAttribute;
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  readonly #lamp = uniform(0);
  readonly #led = uniform(0);
  readonly #cover = uniform(0);
  readonly #wet = uniform(0);
  /** Bit n is set while placement n is drawn. */
  #shown = -1;
  /** 0 packed away in the rain, 1 in use. NaN before the first look at the sky. */
  #power = Number.NaN;
  #on = Number.NaN;
  #offFonts: (() => void) | null = null;
  #disposed = false;

  constructor(s: BuskingSceneServices, sites: readonly BuskingSite[] = BUSKING_SITES) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.placements = sites.flatMap((site) => {
      const matrix = stageMatrix(s.world, site);
      return matrix ? [{ site, matrix, y: matrix.elements[13] }] : [];
    });
    this.atlas = createBuskingAtlas();

    const damp = float(1).sub(this.#wet.mul(0.2)) as unknown as F;
    const paint = (vertexColor() as unknown as V4).rgb as unknown as V3;
    const finish = attribute('aFinish', 'vec4') as unknown as V4;
    const props = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.props' });
    props.colorNode = paint.mul(damp) as never;
    props.roughnessNode = finish.x.mul(float(1).sub(this.#wet.mul(0.35))) as never;
    props.metalnessNode = finish.y as never;
    props.emissiveNode = paint.mul(finish.z.mul(this.#lamp).add(finish.w.mul(this.#led))) as never;

    const prints = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.prints', roughness: 0.85, metalness: 0 });
    const own = attribute('aPrint', 'vec2') as unknown as V2;
    // 1 is the board, 2 the sheet. Both have one column for every stage, of different width.
    const width = own.x.mul(own.x.sub(2)).negate().mul(BOARD_STEP).add(own.x.mul(own.x.sub(1)).mul(0.5 * SCORE_STEP)) as unknown as F;
    const at = (uv() as unknown as V2).add(vec2(width.mul(attribute('aColumn', 'float') as unknown as F), 0) as unknown as V2);
    const picture = (texture(this.atlas.map, at as never) as unknown as V4).rgb as unknown as V3;
    prints.colorNode = picture.mul(damp) as never;
    prints.emissiveNode = picture.mul(own.y).mul(this.#lamp).mul(PRINT_GLOW / LAMP_GLOW) as never;

    const veil = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.veil', roughness: 0.4, metalness: 0, transparent: true, depthWrite: false });
    const kind = attribute('aVeil', 'vec2') as unknown as V2;
    veil.colorNode = paint.mul(kind.y) as never;
    veil.emissiveNode = paint.mul(kind.x.greaterThan(0).select(float(1), float(0))).mul(this.#lamp).mul(1 / LAMP_GLOW) as never;
    veil.opacityNode = kind.x.mul(this.#lamp).mul(POOL_ALPHA / LAMP_GLOW).add(kind.y.mul(this.#cover).mul(0.97)) as never;

    this.#materials = [props, prints, veil];
    const sheets = buildPrints();
    this.#column = new InstancedBufferAttribute(new Float32Array(Math.max(1, this.placements.length)), 1);
    sheets.setAttribute('aColumn', this.#column);
    this.#meshes = [this.#mesh('props', buildProps(), props), this.#mesh('prints', sheets, prints), this.#mesh('veil', buildVeil(), veil)];
    s.scene.add(this.root);
    this.#show((1 << this.placements.length) - 1);
    this.update(0);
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

  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    this.#box.makeEmpty();
    const { min, max } = this.#box;
    const reach = Math.hypot(HALF_W_M, HALF_D_M) + 0.15;
    let n = 0;
    for (let i = 0; i < this.placements.length; i++) {
      if (!(mask & (1 << i))) continue;
      const { site, matrix, y } = this.placements[i];
      for (let k = 0; k < this.#meshes.length; k++) this.#meshes[k].setMatrixAt(n, matrix);
      this.#column.setX(n, site.index);
      min.set(Math.min(min.x, site.x - reach), Math.min(min.y, y - SKIRT_M - 0.2), Math.min(min.z, site.z - reach));
      max.set(Math.max(max.x, site.x + reach), Math.max(max.y, y + STAGE_HEIGHT_M + 0.2), Math.max(max.z, site.z + reach));
      n++;
    }
    if (n > 0) this.#box.getBoundingSphere(this.#sphere);
    else this.#sphere.makeEmpty();
    for (const mesh of this.#meshes) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.#column.needsUpdate = true;
  }

  /** Once per frame. dt: real seconds. A broken camera keeps the last picture. */
  update(dt: number): void {
    if (this.#disposed) return;
    const at = this.#s.camera?.position;
    if (at && Number.isFinite(at.x) && Number.isFinite(at.z)) {
      let mask = 0;
      for (let i = 0; i < this.placements.length; i++) {
        const { site } = this.placements[i];
        const dx = site.x - at.x;
        const dz = site.z - at.z;
        if (dx * dx + dz * dz <= LIMIT_SQ) mask |= 1 << i;
      }
      this.#show(mask);
    }
    const env = this.#s.environment;
    const dry = isDry(env) ? 1 : 0;
    const open = dry === 1 && isBuskingHour(env?.clockMinutes ?? Number.NaN) ? 1 : 0;
    const step = dt > 0 ? Math.min(1, dt / EASE_S) : 0;
    this.#power = this.#power >= 0 ? this.#power + Math.max(-step, Math.min(step, dry - this.#power)) : dry;
    this.#on = this.#on >= 0 ? this.#on + Math.max(-step, Math.min(step, open - this.#on)) : open;
    this.#lamp.value = glowOf(env?.night) * this.#power * LAMP_GLOW;
    this.#led.value = this.#on * LED_GLOW;
    this.#cover.value = 1 - this.#power;
    this.#wet.value = share(env?.wetness);
    // Neither light on the ground nor covers: the third draw call is saved.
    this.#meshes[2].visible = this.#shown !== 0 && (this.#lamp.value > 0 || this.#cover.value > 0);
  }

  /** The board is drawn with fonts of the system first and once more when the font of the user interface is there. */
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

  /** Takes over the present sky at once, without easing. */
  reset(): void {
    this.#power = this.#on = Number.NaN;
    this.update(0);
  }

  /** Height of a stage, or NaN when it found no ground. */
  footY(site: BuskingSite): number {
    for (let i = 0; i < this.placements.length; i++) if (this.placements[i].site === site) return this.placements[i].y;
    return Number.NaN;
  }

  get meshes(): readonly InstancedMesh[] { return this.#meshes; }
  get isDisposed(): boolean { return this.#disposed; }
  get visibleStages(): readonly PlacedStage[] { return this.#disposed ? [] : this.placements.filter((_, i) => this.#shown & (1 << i)); }

  stats(): BuskingStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const drawn = this.#disposed ? [] : this.#meshes.filter((m) => m.visible && m.count > 0);
    return {
      drawCalls: this.root.children.length,
      visibleDrawCalls: drawn.length,
      visibleStages: this.visibleStages.length,
      triangles: drawn.reduce((n, m) => n + (m.count * m.geometry.getAttribute('position').count) / 3, 0),
      pointLightCount,
      colliderCount: 0,
      lampGlow: this.#lamp.value,
      ledGlow: this.#led.value,
      cover: this.#cover.value,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#offFonts?.();
    this.#offFonts = null;
    for (const m of this.#meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    for (const m of this.#materials) m.dispose();
    this.atlas.map.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
