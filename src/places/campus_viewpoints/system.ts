/**
 * The five viewpoints in the world: three instanced meshes that share one picture, no point light, no shadow casting, no collider.
 */
import { Box3, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, mx_noise_float, positionGeometry, smoothstep, texture, uniform, uv, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { COLLAR_R_M, SKIRT_M, STONE_HEIGHT_M, buildMedallion, buildPlates, buildStone, createSignAtlas, signShift } from './geometry.ts';
import type { SignAtlas, SignText } from './geometry.ts';
import { CULL_DISTANCE_M, HALF_D_M, HALF_W_M, MEDALLION_V_M, MODULE_NAME, VIEW_COUNT, VIEW_SITES, bearingOf, pointOf, windOf } from './sites.ts';
import type { ViewSite } from './sites.ts';

export type ViewpointsServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedView {
  readonly site: ViewSite;
  /** Height of the paving around the medallion, metres. */
  readonly y: number;
  /** Frame of the stone and its sign on the map. */
  readonly matrix: Matrix4;
  /** Frame of the compass. It always looks north. */
  readonly north: Matrix4;
}

export interface ViewpointsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleSites: number;
  readonly pointLightCount: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** The sign can still be read after dark. */
const NIGHT_GLOW = 0.55;
/** The headline font of the user interface. */
const HEADLINE_FONT = 'Nanum Notice';

/** Heights count from the main gate, which is the origin of the map. */
export function signTextOf(site: ViewSite, metres: number): SignText {
  const bearing = bearingOf(site);
  const m = Math.round(metres);
  return {
    name: site.name,
    direction: windOf(bearing) + ' ' + bearing + '° ' + site.towards,
    height: '정문 기준 ' + (m < 0 ? '−' : '+') + Math.abs(m) + ' m',
  };
}

export class ViewpointsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedView[];

  readonly #s: ViewpointsServices;
  readonly #atlas: SignAtlas;
  readonly #materials: readonly MeshStandardNodeMaterial[];
  readonly #meshes: InstancedMesh[];
  readonly #shift = new InstancedBufferAttribute(new Float32Array(VIEW_COUNT * 2), 2);
  readonly #glow = uniform(0);
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  /** Bit n is set while viewpoint n is drawn. */
  #shown = -1;
  #offFonts: (() => void) | null = null;
  #disposed = false;

  constructor(s: ViewpointsServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = VIEW_SITES.map((site) => this.#place(site));
    const gate = this.#height(0, 0);
    this.#atlas = createSignAtlas(this.placements.map((p) => signTextOf(p.site, p.y - gate)));

    const material = (name: string, roughness: number, metalness: number): MeshStandardNodeMaterial => {
      const m = new MeshStandardNodeMaterial();
      Object.assign(m, { name: MODULE_NAME + '.' + name, roughness, metalness });
      return m;
    };
    const tint = (vertexColor() as unknown as Node<'vec4'>).rgb as V3;

    // Granite: pale quartz and dark mica on the colour of the block.
    const granite = material('granite', 0.78, 0);
    const p = positionGeometry as unknown as V3;
    const fine = mx_noise_float(p.mul(150)) as unknown as F;
    const broad = mx_noise_float(p.mul(17)) as unknown as F;
    const mica = smoothstep(0.28, 0.5, fine) as unknown as F;
    const quartz = smoothstep(0.3, 0.55, fine.negate()) as unknown as F;
    granite.colorNode = tint.mul(broad.mul(0.07).add(1)).mul(mica.mul(-0.42).add(1)).add(quartz.mul(0.09)) as never;

    const plates = material('plates', 0.42, 0);
    const shift = (attribute('aShift', 'vec2') as unknown as V2).mul(attribute('aSign', 'float') as unknown as F);
    const ink = texture(this.#atlas.map, (uv() as unknown as V2).add(shift) as never).rgb;
    plates.colorNode = ink as never;
    plates.emissiveNode = ink.mul(this.#glow) as never;

    const brass = material('brass', 0.34, 0.82);
    brass.colorNode = tint.mul(texture(this.#atlas.map, uv()).rgb) as never;

    this.#materials = [granite, plates, brass];
    const signs = buildPlates();
    signs.setAttribute('aShift', this.#shift);
    this.#meshes = [this.#mesh('stone', buildStone(), granite), this.#mesh('plates', signs, plates), this.#mesh('medallion', buildMedallion(), brass)];
    s.scene.add(this.root);
    this.#show((1 << VIEW_COUNT) - 1);
    this.update();
    this.#awaitFonts();
  }

  #height(x: number, z: number): number {
    const { world } = this.#s;
    const y = world.ground(x, z)?.y;
    if (y !== undefined && Number.isFinite(y)) return y;
    const t = world.terrainHeight(x, z);
    return Number.isFinite(t) ? t : 0;
  }

  /** Stone and medallion stand level, flush with the highest ground below the medallion. Their skirts reach down on the lower side. */
  #place(site: ViewSite): PlacedView {
    const [cx, cz] = pointOf(site, 0, MEDALLION_V_M);
    let y = this.#height(cx, cz);
    for (let i = 0; i < 16; i++) {
      const t = (i * Math.PI) / 8;
      for (const r of [COLLAR_R_M, COLLAR_R_M / 2]) y = Math.max(y, this.#height(cx + Math.sin(t) * r, cz + Math.cos(t) * r));
    }
    return { site, y, matrix: new Matrix4().makeRotationY(site.yaw).setPosition(site.x, y, site.z), north: new Matrix4().makeTranslation(cx, y, cz) };
  }

  #mesh(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, VIEW_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the instances of the viewpoints in the mask, one after the other. Buffers are only sent when the mask changes. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    const reach = Math.hypot(HALF_W_M, HALF_D_M);
    this.#box.makeEmpty();
    let n = 0;
    for (let i = 0; i < this.placements.length; i++) {
      const { site, y, matrix, north } = this.placements[i]!;
      if (!(mask & (1 << site.index))) continue;
      this.#meshes[0]!.setMatrixAt(n, matrix);
      this.#meshes[1]!.setMatrixAt(n, matrix);
      this.#meshes[2]!.setMatrixAt(n, north);
      const [u, v] = signShift(site.index);
      this.#shift.setXY(n, u, v);
      const { min, max } = this.#box;
      min.set(Math.min(min.x, site.x - reach), Math.min(min.y, y - SKIRT_M), Math.min(min.z, site.z - reach));
      max.set(Math.max(max.x, site.x + reach), Math.max(max.y, y + STONE_HEIGHT_M + 0.05), Math.max(max.z, site.z + reach));
      n++;
    }
    if (n > 0) this.#box.getBoundingSphere(this.#sphere);
    this.#shift.needsUpdate = true;
    for (const mesh of this.#meshes) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Once per frame. Draws what stands within CULL_DISTANCE_M of the camera on the ground plane and lights the signs at night.
   * It allocates nothing while the camera stays on the same side of every limit.
   */
  update(): void {
    if (this.#disposed) return;
    const at = this.#s.camera?.position;
    if (at && Number.isFinite(at.x) && Number.isFinite(at.z)) {
      let mask = 0;
      for (let i = 0; i < VIEW_COUNT; i++) {
        const site = VIEW_SITES[i]!;
        const dx = site.x - at.x;
        const dz = site.z - at.z;
        if (dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M) mask |= 1 << site.index;
      }
      this.#show(mask);
    }
    const night = this.#s.environment?.night ?? 0;
    this.#glow.value = night > 0 ? Math.min(1, night) * NIGHT_GLOW : 0;
  }

  /** The signs are drawn with fonts of the system first and once more when the headline font of the game is there. */
  #awaitFonts(): void {
    if (!this.#atlas.painted || typeof document === 'undefined' || !document.fonts || typeof document.fonts.addEventListener !== 'function') return;
    const fonts = document.fonts;
    const look = (): void => {
      let here = false;
      for (const f of fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) here = true;
      if (!here) return;
      this.#offFonts?.();
      this.#offFonts = null;
      this.#atlas.repaint();
    };
    fonts.addEventListener('loadingdone', look);
    this.#offFonts = () => { fonts.removeEventListener('loadingdone', look); };
    look();
  }

  footY(site: ViewSite): number {
    return this.placements[site.index]!.y;
  }

  get meshes(): readonly InstancedMesh[] {
    return this.#meshes;
  }

  get glow(): number {
    return this.#glow.value;
  }

  get visibleSites(): readonly PlacedView[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): ViewpointsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#meshes.length,
      visibleDrawCalls: this.#meshes.filter((m) => m.visible && m.count > 0).length,
      visibleSites: this.visibleSites.length,
      pointLightCount,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#offFonts?.();
    this.#offFonts = null;
    for (const mesh of this.#meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#meshes.length = 0;
    for (const m of this.#materials) m.dispose();
    this.#atlas.map.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
