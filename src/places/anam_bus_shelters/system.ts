/**
 * The six shelters in the world: four instanced meshes, no point light, no shadow casting, no collider.
 * After dark the panels shine through the emissive map. The light that falls on posts and bench is worked out once per corner.
 */
import { Box3, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, floor, max, mix, positionLocal, texture, uniform, uv, vec2, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { FEET, POOL_FRONT_M, POOL_HALF_W_M, SHELTER_HEIGHT_M, buildBench, buildFrame, buildGlass, buildSigns } from './geometry.ts';
import { CULL_DISTANCE_M, MODULE_NAME, SHELTER_COUNT, SHELTER_SITES, lampStrength } from './sites.ts';
import type { ShelterSite } from './sites.ts';
import { ATLAS_H, ATLAS_W, HEAD_COLUMNS, LED_COLUMNS, createShelterAtlas, headPart, ledPart, panelPart } from './textures.ts';
import type { ShelterAtlas } from './textures.ts';

export type ShelterServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedShelter {
  readonly site: ShelterSite;
  /** Height of the pavement in the middle, metres. */
  readonly y: number;
  readonly matrix: Matrix4;
}
export interface ShelterStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleShelters: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  /** 0 by day, 1 in full night. */
  readonly lamps: number;
  readonly disposed: boolean;
}

type LayerName = 'frame' | 'glass' | 'bench' | 'signs';
type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Emissive strength in full night. By day everything is off. */
export const NIGHT_GLOW: Readonly<Record<LayerName, number>> = { frame: 0.9, glass: 0.22, bench: 0.75, signs: 1.15 };
const LAMP = [1, 0.9, 0.76] as const;
/** The font of the user interface that the signs wait for, and the frames between two looks for it. */
const SIGN_FONT = 'Plex KR';
const FONT_LOOK_EVERY = 20;
const LIMIT_SQ = CULL_DISTANCE_M * CULL_DISTANCE_M;
const ALL = (1 << SHELTER_COUNT) - 1;

function fontArrived(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const f of document.fonts) if (f.status === 'loaded' && f.family.includes(SIGN_FONT)) return true;
  return false;
}

/** Outdoor ground, or the terrain where there is none. Always a number. */
function heightAt(world: ShelterServices['world'], x: number, z: number): number {
  const y = world.ground(x, z)?.y;
  if (y !== undefined && Number.isFinite(y)) return y;
  const t = world.terrainHeight(x, z);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Frame of a shelter on the plane that fits the ground below its feet. Posts stay upright while everything along the pavement follows its
 * slope, so each foot meets the ground without being cut off or buried.
 */
export function seat(world: ShelterServices['world'], site: ShelterSite): PlacedShelter {
  const sin = Math.sin(site.yaw), cos = Math.cos(site.yaw);
  // Least squares of y = a + b u + c v over the feet.
  let mu = 0, mv = 0, my = 0;
  const ys = FEET.map(([u, v]) => { const y = heightAt(world, site.x + u * cos + v * sin, site.z - u * sin + v * cos); mu += u; mv += v; my += y; return y; }), n = FEET.length;
  mu /= n; mv /= n; my /= n;
  let uu = 0, vv = 0, uvSum = 0, uy = 0, vy = 0;
  FEET.forEach(([u, v], i) => { const a = u - mu, b = v - mv, c = ys[i]! - my; uu += a * a; vv += b * b; uvSum += a * b; uy += a * c; vy += b * c; });
  const det = uu * vv - uvSum * uvSum, b = (uy * vv - vy * uvSum) / det, c = (vy * uu - uy * uvSum) / det, y = my - b * mu - c * mv + site.lift;
  return { site, y, matrix: new Matrix4().set(cos, 0, sin, site.x, b, 1, c, y, -sin, 0, cos, site.z, 0, 0, 0, 1) };
}

export class BusShelterSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedShelter[];
  readonly meshes: readonly InstancedMesh[];

  readonly #s: ShelterServices;
  readonly #atlas: ShelterAtlas;
  readonly #materials: Readonly<Record<LayerName, MeshStandardNodeMaterial>>;
  readonly #lamps = uniform(0);
  /** Which shelter each instance shows. Signs and glass share it. */
  readonly #which = new InstancedBufferAttribute(new Float32Array(SHELTER_COUNT), 1);
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  readonly #tmp = new Vector3();
  /** Bit n is set while shelter n is drawn. */
  #shown = -1;
  #count = 0;
  #fontLook = 0;
  #disposed = false;

  constructor(s: ShelterServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = SHELTER_SITES.map((site) => seat(s.world, site));
    this.#atlas = createShelterAtlas();
    this.#materials = this.#paint();
    const signs = buildSigns(), glass = buildGlass((index, x, z) => this.#localGround(index, x, z));
    signs.setAttribute('aSite', this.#which);
    glass.setAttribute('aSite', this.#which);
    this.meshes = [this.#layer('frame', buildFrame()), this.#layer('bench', buildBench()), this.#layer('signs', signs), this.#layer('glass', glass)];
    s.scene.add(this.root);
    this.#show(ALL);
    this.updateNight();
    this.updateCulling();
  }

  /** Height of the pavement at a point of a shelter, in the frame of that shelter. */
  #localGround(index: number, u: number, v: number): number {
    const { site, matrix } = this.placements[index]!, e = matrix.elements, x = e[0]! * u + e[8]! * v + e[12]!, z = e[2]! * u + e[10]! * v + e[14]!;
    return heightAt(this.#s.world, x, z) + site.lift - (e[1]! * u + e[9]! * v + e[13]!);
  }

  #paint(): Record<LayerName, MeshStandardNodeMaterial> {
    const material = (name: LayerName, roughness: number, metalness: number): MeshStandardNodeMaterial => {
      const m = new MeshStandardNodeMaterial();
      Object.assign(m, { name: MODULE_NAME + '.' + name, roughness, metalness, emissiveIntensity: 0 });
      return m;
    };
    const lamp = vec3(...LAMP), painted = (vertexColor() as unknown as Node<'vec4'>).rgb, lit = attribute('aLit', 'float') as unknown as F;
    const own = (name: LayerName): F => this.#lamps.mul(NIGHT_GLOW[name]) as unknown as F;

    const frame = material('frame', 0.42, 0.3);
    frame.vertexColors = true;
    frame.emissiveNode = lamp.mul(painted).mul(lit).mul(own('frame')) as never;
    const bench = material('bench', 0.55, 0.05);
    bench.vertexColors = true;
    bench.emissiveNode = lamp.mul(painted).mul(lit).mul(own('bench')) as never;

    // Every instance reads its own header, route panel and LED board.
    const site = attribute('aSite', 'float') as unknown as F, pick = attribute('aPick', 'vec3') as unknown as V3;
    const cell = (columns: number, dx: number, dy: number): Node<'vec2'> => {
      const row = floor(site.add(0.5).div(columns));
      return vec2(site.sub(row.mul(columns)).mul(dx / ATLAS_W), row.mul(-dy / ATLAS_H)) as unknown as Node<'vec2'>;
    };
    const at = uv().add(cell(HEAD_COLUMNS, headPart(1)[0], headPart(HEAD_COLUMNS)[1]).mul(pick.x))
      .add(cell(SHELTER_COUNT, panelPart(1)[0], 0).mul(pick.y))
      .add(cell(LED_COLUMNS, ledPart(1)[0], ledPart(LED_COLUMNS)[1] - ledPart(0)[1]).mul(pick.z));
    const signs = material('signs', 0.4, 0);
    signs.map = this.#atlas.map;
    signs.emissiveMap = this.#atlas.glow;
    signs.colorNode = texture(this.#atlas.map, at) as never;
    signs.emissiveNode = texture(this.#atlas.glow, at).rgb.mul(own('signs')) as never;

    const glass = material('glass', 0.08, 0);
    Object.assign(glass, { transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const ground = attribute('aGround', 'vec3') as unknown as V3, flat = ground.x, shade = ground.y, pool = ground.z;
    // An instance folds the sheets of the five other shelters into a single point.
    const owner = attribute('aOwner', 'float') as unknown as F, mine = owner.lessThan(-0.5).or(owner.sub(site).abs().lessThan(0.5));
    glass.positionNode = positionLocal.mul(mine.select(1, 0)) as never;
    glass.colorNode = mix(vec3(0.74, 0.86, 0.87), vec3(0.03, 0.028, 0.026), flat) as never;
    glass.roughnessNode = mix(0.08, 1, flat) as never;
    glass.emissiveNode = lamp.mul(flat).mul(pool).mul(own('glass')) as never;
    glass.opacityNode = mix(0.2, mix(shade, max(shade.mul(0.5), pool.mul(0.5)), this.#lamps), flat) as never;
    return { frame, glass, bench, signs };
  }

  #layer(name: LayerName, geometry: BufferGeometry): InstancedMesh {
    const mesh = new InstancedMesh(geometry, this.#materials[name], SHELTER_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = name === 'glass' ? 1 : 0;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Writes the instances of the shelters in the mask, one after the other. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    this.#count = 0;
    this.#box.makeEmpty();
    const reach = Math.hypot(POOL_HALF_W_M, POOL_FRONT_M);
    for (let i = 0; i < this.placements.length; i++) {
      const { site, matrix, y } = this.placements[i]!;
      if (!(mask & (1 << site.index))) continue;
      for (let k = 0; k < this.meshes.length; k++) this.meshes[k]!.setMatrixAt(this.#count, matrix);
      this.#which.setX(this.#count++, site.index);
      this.#box.expandByPoint(this.#tmp.set(site.x - reach, y - 0.5, site.z - reach));
      this.#box.expandByPoint(this.#tmp.set(site.x + reach, y + SHELTER_HEIGHT_M + 0.5, site.z + reach));
    }
    if (this.#count > 0) this.#box.getBoundingSphere(this.#sphere);
    this.#which.needsUpdate = true;
    for (let k = 0; k < this.meshes.length; k++) {
      const mesh = this.meshes[k]!;
      mesh.count = this.#count;
      mesh.visible = this.#count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Draws only what stands within CULL_DISTANCE_M of the camera on the ground plane. Runs in every frame and allocates nothing. */
  updateCulling(): void {
    const eye = this.#s.camera?.position;
    if (this.#disposed || !eye || !Number.isFinite(eye.x) || !Number.isFinite(eye.z)) return;
    let mask = 0;
    for (let i = 0; i < SHELTER_COUNT; i++) {
      const site = SHELTER_SITES[i]!, dx = site.x - eye.x, dz = site.z - eye.z;
      if (dx * dx + dz * dz <= LIMIT_SQ) mask |= 1 << site.index;
    }
    this.#show(mask);
  }

  updateNight(): void {
    if (this.#disposed) return;
    const lamps = lampStrength(this.#s.environment?.night ?? 0);
    if (lamps === this.#lamps.value) return;
    this.#lamps.value = lamps;
    // The shaders read the uniform. The materials carry the same number for whoever looks at them.
    const { frame, glass, bench, signs } = this.#materials;
    frame.emissiveIntensity = lamps * NIGHT_GLOW.frame;
    glass.emissiveIntensity = lamps * NIGHT_GLOW.glass;
    bench.emissiveIntensity = lamps * NIGHT_GLOW.bench;
    signs.emissiveIntensity = lamps * NIGHT_GLOW.signs;
  }

  /** The signs are drawn with fonts of the system first and once more when the font of the game is there. */
  updateFonts(arrived: () => boolean = fontArrived): void {
    if (this.#disposed || this.#fontLook < 0 || !this.#atlas.painted) return;
    if (this.#fontLook++ % FONT_LOOK_EVERY !== 0 || !arrived()) return;
    this.#fontLook = -1;
    this.#atlas.repaint();
  }

  /** Whether a shelter is drawn now. */
  isShown(site: ShelterSite): boolean { return !this.#disposed && (this.#shown & (1 << site.index)) !== 0; }
  get isDisposed(): boolean { return this.#disposed; }

  stats(): ShelterStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    return {
      drawCalls: this.root.children.length, visibleDrawCalls: this.root.children.filter((o) => o.visible).length, visibleShelters: this.#disposed ? 0 : this.#count,
      pointLightCount, colliderCount: 0, lamps: this.#lamps.value, disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const mesh of this.meshes) { mesh.geometry.dispose(); mesh.dispose(); }
    for (const m of Object.values(this.#materials)) m.dispose();
    this.#atlas.map.dispose();
    this.#atlas.glow.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
