/**
 * The five stalls in the world: four instanced meshes, no point light, no shadow casting, no collider.
 * After dark signs, cloth and bulbs shine through the emissive map. The light that falls on counters and food is worked out once per
 * corner when the geometry is made.
 */
import { Box3, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, materialEmissive, max, mix, positionLocal, uniform, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { FOOT_DEPTH_M, POOL_REACH_M, STALL_HEIGHT_M, buildBody, buildGround, buildSheets, buildVinyl } from './geometry.ts';
import { CULL_DISTANCE_M, MODULE_NAME, STALL_COUNT, STALL_SITES, lampStrength } from './sites.ts';
import type { StallSite } from './sites.ts';
import { createStallAtlas } from './textures.ts';
import type { StallAtlas } from './textures.ts';

export type FoodStallsServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedStall {
  readonly site: StallSite;
  /** Height of the feet in the middle, metres. */
  readonly y: number;
  /** The frame of the stall on the map. */
  readonly matrix: Matrix4;
}

export interface FoodStallsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleStalls: number;
  readonly pointLightCount: number;
  /** 0 by day, 1 in full night. */
  readonly lamps: number;
  readonly disposed: boolean;
}

interface Layer {
  readonly mesh: InstancedMesh;
  /** Which stall each instance shows. */
  readonly stalls: InstancedBufferAttribute;
}
type F = Node<'float'>;
type V3 = Node<'vec3'>;

const WARM = 0xffcf94;
/** Emissive strength in full night. By day everything is off. */
const NIGHT_GLOW = { body: 0.8, sheets: 0.95, vinyl: 0.12, ground: 0.5 } as const;
/** The font of the headlines, loaded by the user interface. */
const HEADLINE_FONT = 'Nanum Notice';
/** Frames between two looks for that font. */
const FONT_LOOK_EVERY = 20;
const TMP = new Vector3();

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) return true;
  return false;
}

export class FoodStallsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedStall[];

  readonly #s: FoodStallsServices;
  readonly #atlas: StallAtlas;
  readonly #materials: Readonly<Record<keyof typeof NIGHT_GLOW, MeshStandardNodeMaterial>>;
  readonly #lamps = uniform(0);
  readonly #layers: Layer[];
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  /** Bit n is set while stall n is drawn. */
  #shown = -1;
  #fontLook = 0;
  #disposed = false;

  constructor(s: FoodStallsServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = STALL_SITES.map((site) => this.#place(site));
    this.#atlas = createStallAtlas();

    const material = (name: string, roughness: number, more: Partial<MeshStandardNodeMaterial> = {}): MeshStandardNodeMaterial => {
      const m = new MeshStandardNodeMaterial();
      Object.assign(m, { name: MODULE_NAME + '.' + name, roughness, metalness: 0, emissiveIntensity: 0, ...more });
      m.emissive.set(WARM);
      // An instance folds the corners of the four other stalls into a single point.
      const own = (attribute('aKind', 'float') as unknown as F).sub(attribute('aStall', 'float') as unknown as F).abs().lessThan(0.5);
      m.positionNode = positionLocal.mul(own.select(1, 0)) as never;
      return m;
    };
    const light = materialEmissive as unknown as V3;
    const body = material('body', 0.5, { vertexColors: true });
    body.emissiveNode = light.mul((vertexColor() as unknown as Node<'vec4'>).rgb).mul(attribute('aLit', 'float') as unknown as F) as never;

    const sheets = material('sheets', 0.62, { side: DoubleSide, map: this.#atlas.map, emissiveMap: this.#atlas.glow });
    sheets.emissiveNode = light.mul(attribute('aGlow', 'float') as unknown as F) as never;

    const vinyl = material('vinyl', 0.12, { side: DoubleSide, transparent: true, opacity: 0.2, depthWrite: false });
    vinyl.color.set(0xe6efec);

    const ground = material('ground', 1, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    ground.color.set(0x0c0a09);
    const shade = attribute('aShade', 'float') as unknown as F;
    ground.opacityNode = mix(shade, max(shade.mul(0.6), attribute('aPool', 'float') as unknown as F), this.#lamps) as never;
    this.#materials = { body, sheets, vinyl, ground };

    this.#layers = [
      this.#layer('ground', buildGround((index, u, v) => this.#localGround(index, u, v)), ground),
      this.#layer('body', buildBody(), body),
      this.#layer('sheets', buildSheets(), sheets),
      this.#layer('vinyl', buildVinyl(), vinyl),
    ];
    s.scene.add(this.root);
    this.#show((1 << STALL_COUNT) - 1);
    this.updateNight();
    this.updateCulling();
  }

  #height(x: number, z: number): number {
    const { world } = this.#s;
    const y = world.ground(x, z)?.y;
    if (y !== undefined && Number.isFinite(y)) return y;
    const t = world.terrainHeight(x, z);
    return Number.isFinite(t) ? t : 0;
  }

  /** Carts lean with the ground below them. The tent stands upright on the middle height, and its poles reach down. */
  #place(site: StallSite): PlacedStall {
    const sin = Math.sin(site.yaw);
    const cos = Math.cos(site.yaw);
    const at = (u: number, v: number): number => this.#height(site.x + u * cos + v * sin, site.z - u * sin + v * cos);
    const a = site.halfW * 0.7;
    const b = site.halfD * 0.7;
    const [lb, rb, lf, rf] = [at(-a, -b), at(a, -b), at(-a, b), at(a, b)];
    const y = (lb + rb + lf + rf) / 4;
    const leans = site.footing === 'follow';
    const right = new Vector3(cos, leans ? (rb + rf - lb - lf) / (4 * a) : 0, -sin).normalize();
    const front = new Vector3(sin, leans ? (lf + rf - lb - rb) / (4 * b) : 0, cos).normalize();
    const up = new Vector3().crossVectors(front, right).normalize();
    front.crossVectors(right, up);
    return { site, y, matrix: new Matrix4().makeBasis(right, up, front).setPosition(site.x, y, site.z) };
  }

  /** Height of the ground at a point of a stall, in the frame of that stall. */
  #localGround(index: number, u: number, v: number): number {
    const { matrix } = this.placements[index]!;
    const p = TMP.set(u, 0, v).applyMatrix4(matrix);
    const up = matrix.elements[5]!;
    return (this.#height(p.x, p.z) - p.y) * up;
  }

  #layer(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): Layer {
    const stalls = new InstancedBufferAttribute(new Float32Array(STALL_COUNT), 1);
    geometry.setAttribute('aStall', stalls);
    const mesh = new InstancedMesh(geometry, material, STALL_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = name === 'body' || name === 'sheets';
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = name === 'vinyl' ? 1 : 0;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return { mesh, stalls };
  }

  /** Writes the instances of the stalls in the mask, one after the other. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    const drawn = this.placements.filter((p) => mask & (1 << p.site.index));
    for (const { mesh, stalls } of this.#layers) {
      drawn.forEach(({ site, matrix }, i) => {
        mesh.setMatrixAt(i, matrix);
        stalls.setX(i, site.index);
      });
      mesh.count = drawn.length;
      mesh.visible = drawn.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
      stalls.needsUpdate = true;
    }
    this.#box.makeEmpty();
    for (const { site, y } of drawn) {
      const r = Math.hypot(site.halfW, site.halfD) + POOL_REACH_M * Math.SQRT2;
      this.#box.min.min(TMP.set(site.x - r, y - 1, site.z - r));
      this.#box.max.max(TMP.set(site.x + r, y + STALL_HEIGHT_M + FOOT_DEPTH_M, site.z + r));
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
    const lamps = lampStrength(night);
    if (lamps === this.#lamps.value) return;
    this.#lamps.value = lamps;
    for (const [name, strength] of Object.entries(NIGHT_GLOW)) this.#materials[name as keyof typeof NIGHT_GLOW].emissiveIntensity = lamps * strength;
  }

  /** The signs are drawn with fonts of the system first and once more when the fonts of the game are there. */
  updateFonts(arrived: () => boolean = fontArrived): void {
    if (this.#disposed || this.#fontLook < 0 || !this.#atlas.painted) return;
    if (this.#fontLook++ % FONT_LOOK_EVERY !== 0 || !arrived()) return;
    this.#fontLook = -1;
    this.#atlas.repaint();
  }

  footY(site: StallSite): number {
    return this.placements[site.index]!.y;
  }

  get meshes(): readonly InstancedMesh[] {
    return this.#layers.map((l) => l.mesh);
  }

  get visibleStalls(): readonly PlacedStall[] {
    return this.#disposed ? [] : this.placements.filter((p) => this.#shown & (1 << p.site.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): FoodStallsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((l) => l.mesh.visible && l.mesh.count > 0).length,
      visibleStalls: this.visibleStalls.length,
      pointLightCount,
      lamps: this.#lamps.value,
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
    this.#atlas.map.dispose();
    this.#atlas.glow.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
