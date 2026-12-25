/**
 * The eight boards in the world: four instanced meshes, no point light, no shadow casting, no collider.
 * At night the lamp below the roof lights the board through its emissive map.
 */
import {
  Box3,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  Quaternion,
  Sphere,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, floor, materialEmissive, mod, texture, uv, varying, vec2 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { BOARD_HEIGHT_M, FOOT_DEPTH_M, POST_X_M, buildCork, buildFrame, buildGlass, buildPosters } from './geometry.ts';
import { BOARD_COUNT, BOARD_SITES, CULL_DISTANCE_M, HALF_W_M, MODULE_NAME } from './sites.ts';
import type { BoardSite } from './sites.ts';
import { ATLAS_COLS, ATLAS_ROWS, createCorkTexture, createLightTexture, createPosterAtlas } from './textures.ts';
import type { PosterAtlas } from './textures.ts';

export type CampusBoardsServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedBoard {
  readonly site: BoardSite;
  /** Height of the feet, metres. */
  readonly y: number;
}

export interface CampusBoardsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleBoards: number;
  readonly pointLightCount: number;
  readonly night: number;
  readonly disposed: boolean;
}

interface Layer {
  readonly mesh: InstancedMesh;
  /** Index of the board for each instance, only for the posters. */
  readonly cells: InstancedBufferAttribute | null;
}

const UP = new Vector3(0, 1, 0);
const WARM = 0xffd3a0;
/** Emissive strength in full night. By day the lamp is off. */
const NIGHT_GLOW = { posters: 0.85, cork: 0.8, glass: 0.05 } as const;
/** The font of the headlines, loaded by the user interface. */
const HEADLINE_FONT = 'Nanum Notice';
/** Frames between two looks for that font. */
const FONT_LOOK_EVERY = 20;

const clamp01 = (v: number): number => (v > 0 ? Math.min(1, v) : 0);

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) return true;
  return false;
}

export class CampusBoardsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedBoard[];

  readonly #s: CampusBoardsServices;
  readonly #atlas: PosterAtlas;
  readonly #textures: { dispose(): void }[];
  readonly #materials: { readonly posters: MeshStandardNodeMaterial; readonly cork: MeshStandardMaterial; readonly glass: MeshStandardMaterial; readonly frame: MeshStandardMaterial };
  readonly #layers: Layer[];
  readonly #matrices: Matrix4[];
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  /** Bit n is set while board n is drawn. */
  #shown = -1;
  #night = -1;
  #fontLook = 0;
  #disposed = false;

  constructor(s: CampusBoardsServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = BOARD_SITES.map((site) => ({ site, y: this.#footY(site) }));
    this.#matrices = this.placements.map(({ site, y }) =>
      new Matrix4().compose(new Vector3(site.x, y, site.z), new Quaternion().setFromAxisAngle(UP, site.yaw), new Vector3(1, 1, 1)));

    this.#atlas = createPosterAtlas();
    const cork = createCorkTexture();
    const light = createLightTexture();
    this.#textures = [this.#atlas.texture, cork, light];

    const warm = new Color(WARM);
    const posters = new MeshStandardNodeMaterial();
    posters.name = MODULE_NAME + '.posters';
    posters.roughness = 0.82;
    posters.metalness = 0;
    posters.emissive.copy(warm);
    posters.emissiveMap = light;
    // The same sheets hang on every board, each board starts at its own cell of the atlas.
    const cell = mod((attribute('aCell', 'float') as unknown as Node<'float'>).add(attribute('aBoard', 'float') as unknown as Node<'float'>), BOARD_COUNT);
    const row = floor(cell.div(ATLAS_COLS));
    const corner = vec2(cell.sub(row.mul(ATLAS_COLS)), row.oneMinus());
    const at = varying(uv().add(corner).div(vec2(ATLAS_COLS, ATLAS_ROWS)), 'vCampusBoardsUv');
    const paper = texture(this.#atlas.texture, at).rgb;
    posters.colorNode = paper as never;
    posters.emissiveNode = (materialEmissive as unknown as Node<'vec3'>).mul(paper).mul(attribute('aGlow', 'float') as unknown as Node<'float'>) as never;

    this.#materials = {
      posters,
      cork: new MeshStandardMaterial({ name: MODULE_NAME + '.cork', map: cork, roughness: 0.94, metalness: 0, emissive: new Color(0x8a5f36).multiply(warm), emissiveMap: light }),
      frame: new MeshStandardMaterial({ name: MODULE_NAME + '.frame', vertexColors: true, roughness: 0.48, metalness: 0.12 }),
      glass: new MeshStandardMaterial({ name: MODULE_NAME + '.glass', color: 0xc9dcdd, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false, emissive: warm }),
    };

    this.#layers = [
      this.#layer('frame', buildFrame(), this.#materials.frame),
      this.#layer('cork', buildCork(), this.#materials.cork),
      this.#layer('posters', buildPosters(), this.#materials.posters, true),
      this.#layer('glass', buildGlass(), this.#materials.glass),
    ];
    s.scene.add(this.root);
    this.updateNight();
    this.#show((1 << BOARD_COUNT) - 1);
    this.updateCulling();
  }

  /** A board stands on the higher of its two posts. The other foot reaches down to the ground. */
  #footY(site: BoardSite): number {
    const { world } = this.#s;
    const at = (side: number): number => {
      const x = site.x + side * POST_X_M * Math.cos(site.yaw);
      const z = site.z - side * POST_X_M * Math.sin(site.yaw);
      const y = world.ground(x, z)?.y;
      return y !== undefined && Number.isFinite(y) ? y : world.terrainHeight(x, z);
    };
    return Math.max(at(-1), at(1));
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardMaterial | MeshStandardNodeMaterial, withCell = false): Layer {
    const mesh = new InstancedMesh(geometry, material, BOARD_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = name !== 'glass';
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    let cells: InstancedBufferAttribute | null = null;
    if (withCell) {
      cells = new InstancedBufferAttribute(new Float32Array(BOARD_COUNT), 1);
      geometry.setAttribute('aBoard', cells);
    }
    this.root.add(mesh);
    return { mesh, cells };
  }

  /** Writes the instances of the boards in the mask, one after the other. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    const drawn = this.placements.filter((p) => mask & (1 << p.site.index));
    for (const { mesh, cells } of this.#layers) {
      drawn.forEach(({ site }, i) => {
        mesh.setMatrixAt(i, this.#matrices[site.index]!);
        cells?.setX(i, site.index);
      });
      mesh.count = drawn.length;
      mesh.visible = drawn.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (cells) cells.needsUpdate = true;
    }
    this.#box.makeEmpty();
    for (const { site, y } of drawn) {
      this.#box.min.min(TMP.set(site.x - HALF_W_M, y - FOOT_DEPTH_M, site.z - HALF_W_M));
      this.#box.max.max(TMP.set(site.x + HALF_W_M, y + BOARD_HEIGHT_M, site.z + HALF_W_M));
    }
    if (drawn.length > 0) this.#box.getBoundingSphere(this.#sphere);
  }

  /** Draws only what stands within CULL_DISTANCE_M of the camera on the ground plane. */
  updateCulling(x = this.#s.camera?.position.x, z = this.#s.camera?.position.z): void {
    if (this.#disposed || x === undefined || z === undefined || !Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (const { site } of this.placements) if (Math.hypot(site.x - x, site.z - z) <= CULL_DISTANCE_M) mask |= 1 << site.index;
    this.#show(mask);
  }

  updateNight(night = this.#s.environment?.night ?? 0): void {
    if (this.#disposed) return;
    const n = Number.isFinite(night) ? clamp01(night) : 0;
    if (Math.abs(n - this.#night) < 0.002) return;
    this.#night = n;
    this.#materials.posters.emissiveIntensity = n * NIGHT_GLOW.posters;
    this.#materials.cork.emissiveIntensity = n * NIGHT_GLOW.cork;
    this.#materials.glass.emissiveIntensity = n * NIGHT_GLOW.glass;
  }

  /** The posters are drawn with fonts of the system first and once more when the fonts of the game are there. */
  updateFonts(arrived: () => boolean = fontArrived): void {
    if (this.#disposed || this.#fontLook < 0 || !this.#atlas.painted) return;
    if (this.#fontLook++ % FONT_LOOK_EVERY !== 0 || !arrived()) return;
    this.#fontLook = -1;
    this.#atlas.repaint();
  }

  footY(site: BoardSite): number {
    return this.placements[site.index]!.y;
  }

  get meshes(): readonly InstancedMesh[] {
    return this.#layers.map((l) => l.mesh);
  }

  get visibleBoards(): readonly PlacedBoard[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): CampusBoardsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((l) => l.mesh.visible && l.mesh.count > 0).length,
      visibleBoards: this.visibleBoards.length,
      pointLightCount,
      night: Math.max(0, this.#night),
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const { mesh } of this.#layers) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#layers.length = 0;
    for (const m of Object.values(this.#materials)) m.dispose();
    for (const t of this.#textures) t.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

const TMP = new Vector3();
