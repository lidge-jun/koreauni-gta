/**
 * The five rows in the world: three instanced meshes, no light source, no shadow casting, no collider.
 * updateCulling() and updateAir() run in every frame and make no objects.
 */
import { Box3, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, cross, faceDirection, float, frontFacing, max, mix, mx_noise_float, positionGeometry, positionLocal, sin, texture, transformNormalToView, uniform, uv, vec2, vec3, vertexColor } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { ART, ATLAS_H, ATLAS_W, ROW_PX, createFlagAtlas } from './atlas.ts';
import type { FlagAtlas } from './atlas.ts';
import { SHEET_REACH_M, WIND_PERIOD_S, buildFlags, buildGround, buildPoles, flutter } from './craft.ts';
import type { Algebra } from './craft.ts';
import { CENTRE_HEIGHT_M, CLOTH, CULL_DISTANCE_M, DESIGN, FLAG_SITES, MODULE_NAME, POLES, POLE_COUNT, SIDE_HEIGHT_M, SITE_COUNT, SKIRT_M, lightStrength, pointOf } from './sites.ts';
import type { FlagSite, PoleSpec } from './sites.ts';

export type CeremonialFlagServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedPole {
  readonly site: FlagSite;
  readonly pole: PoleSpec;
  readonly x: number;
  readonly z: number;
  /** The ground in the middle of its own base. */
  readonly y: number;
  readonly matrix: Matrix4;
}

export interface CeremonialFlagsStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleSites: number;
  readonly visiblePoles: number;
  readonly trianglesPerPole: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly lights: number;
  readonly wetness: number;
  readonly seconds: number;
  readonly disposed: boolean;
}

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Colour of the lamps on the bases. */
export const WARM = 0xffd29a;
/** Strength of the light at full night. */
export const NIGHT_GLOW = { poles: 0.9, flags: 0.34, ground: 0.3 } as const;
/** Colour that a soaked cloth loses. */
export const WET_DARK = 0.3;
/** Farthest that anything of a row reaches from its middle pole on the ground plane. */
const REACH_M = Math.max(POLES[2]!.u + CLOTH.hoist + CLOTH.width + 0.1, Math.hypot(POLES[2]!.u + SHEET_REACH_M, SHEET_REACH_M));
/** A long pause between two frames counts as this much for the wind, seconds. */
const LONGEST_STEP_S = 0.1;
const TMP = new Vector3();

const share01 = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);
const trianglesOf = (g: BufferGeometry): number => (g.index?.count ?? g.getAttribute('position').count) / 3;

/** The arithmetic of the wind on the graphics card. */
const NODES: Algebra<F> = {
  num: (v) => float(v) as unknown as F,
  add: (a, b) => a.add(b) as unknown as F,
  mul: (a, b) => a.mul(b) as unknown as F,
  sin: (a) => sin(a) as unknown as F,
};

export class CeremonialFlagsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedPole[];

  readonly #s: CeremonialFlagServices;
  readonly #atlas: FlagAtlas;
  readonly #poles: InstancedMesh;
  readonly #flags: InstancedMesh;
  readonly #ground: InstancedMesh;
  readonly #layers: InstancedMesh[];
  readonly #rows: readonly Matrix4[];
  /** Of every pole and flag in view: cosine and sine of the yaw, phase of the wind, number of the design. */
  readonly #own = new InstancedBufferAttribute(new Float32Array(POLE_COUNT * 4), 4);
  readonly #site = new InstancedBufferAttribute(new Float32Array(SITE_COUNT), 1);
  /** x: light of the lamps, y: wetness, z: seconds of the wind. Written in place, because a uniform of one number makes an object each time. */
  readonly #air = new Vector3();
  readonly #airNode = uniform(this.#air) as unknown as { readonly x: F; readonly y: F; readonly z: F };
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  /** Bit n is set while row n is drawn. */
  #shown = -1;
  #disposed = false;

  constructor(s: CeremonialFlagServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = FLAG_SITES.flatMap((site) => POLES.map((pole): PlacedPole => {
      const [x, z] = pointOf(site, pole.u, 0);
      const y = this.#height(x, z);
      return { site, pole, x, z, y, matrix: new Matrix4().makeRotationY(site.yaw).setPosition(x, y, z) };
    }));
    this.#rows = FLAG_SITES.map((site) => new Matrix4().makeRotationY(site.yaw).setPosition(site.x, this.#height(site.x, site.z), site.z));
    this.#atlas = createFlagAtlas();
    this.#ground = this.#layer('ground', buildGround((index, u, v) => this.#localGround(index, u, v)), this.#groundMaterial(), SITE_COUNT);
    this.#poles = this.#layer('poles', buildPoles(), this.#poleMaterial(), POLE_COUNT);
    this.#flags = this.#layer('flags', buildFlags(), this.#flagMaterial(), POLE_COUNT);
    this.#ground.geometry.setAttribute('aSite', this.#site);
    this.#poles.geometry.setAttribute('aOwn', this.#own);
    this.#flags.geometry.setAttribute('aOwn', this.#own);
    this.#layers = [this.#ground, this.#poles, this.#flags];
    s.scene.add(this.root);
    this.updateAir(0);
    this.#show((1 << SITE_COUNT) - 1);
    this.updateCulling();
  }

  #height(x: number, z: number): number {
    const { world } = this.#s;
    const y = world.ground(x, z)?.y;
    if (y !== undefined && Number.isFinite(y)) return y;
    const t = world.terrainHeight(x, z);
    return Number.isFinite(t) ? t : 0;
  }

  /** Height of the ground at a point of a row's frame, seen from the foot of its middle pole. */
  #localGround(index: number, u: number, v: number): number {
    const site = FLAG_SITES[index]!;
    return this.#height(...pointOf(site, u, v)) - this.#height(site.x, site.z);
  }

  /** How far the top of a pole and its flag stand above those of a side pole. */
  #extra(): F {
    const design = (attribute('aOwn', 'vec4') as unknown as V4).w;
    return design.lessThan(DESIGN.taegeukgi + 0.5).select(CENTRE_HEIGHT_M - SIDE_HEIGHT_M, 0) as unknown as F;
  }

  #poleMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.poles';
    const look = attribute('aSurface', 'vec3') as unknown as V3;
    const light = attribute('aLight', 'vec3') as unknown as V3;
    const p = positionGeometry as unknown as V3;
    // Speckles of the granite, from fine to coarse, and the fine lines that the brush leaves on steel.
    const speck = (mx_noise_float(p.mul(95)) as unknown as F).mul(0.2).add((mx_noise_float(p.mul(26)) as unknown as F).mul(0.1));
    const brushed = (mx_noise_float(p.mul(vec3(30, 420, 30))) as unknown as F).mul(look.y);
    const paint = (vertexColor() as unknown as V4).rgb.mul(speck.mul(look.z).add(1)).mul(brushed.mul(0.06).add(1)) as unknown as V3;
    // Wet stone is darker, and everything wet is smoother.
    m.colorNode = paint.mul(float(1).sub(this.#airNode.y.mul(look.z).mul(0.22))) as never;
    m.roughnessNode = look.x.add(brushed.mul(0.09)).mul(float(1).sub(this.#airNode.y.mul(0.3))).clamp(0.08, 1) as never;
    m.metalnessNode = look.y as never;
    const warm = new Color(WARM);
    m.emissiveNode = vec3(warm.r, warm.g, warm.b).mul(paint).mul(light.x.add(light.y)).mul(this.#airNode.x).mul(NIGHT_GLOW.poles) as never;
    m.positionNode = (positionLocal as unknown as V3).add(vec3(0, this.#extra().mul(light.z), 0)) as never;
    return m;
  }

  #flagMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    m.name = MODULE_NAME + '.flags';
    m.side = DoubleSide;
    m.metalness = 0;
    m.map = this.#atlas.texture;
    const own = attribute('aOwn', 'vec4') as unknown as V4;
    const at = uv() as unknown as V2;
    const { x: lights, y: wet, z: seconds } = this.#airNode;
    // Along the cloth and out of its plane, on the map.
    const along = vec3(own.x, 0, own.y.negate()) as unknown as V3;
    const out = vec3(own.y, 0, own.x) as unknown as V3;
    const breeze = { phase: own.z as unknown as F, seconds, wet };
    const moved = (u: F, v: F): V3 => { const [x, y, z] = flutter(NODES, u, v, breeze); return along.mul(x).add(out.mul(z)).add(vec3(0, y, 0)) as unknown as V3; };
    const [u, v] = [at.x as unknown as F, at.y as unknown as F];
    m.positionNode = (positionLocal as unknown as V3).add(vec3(0, this.#extra(), 0)).add(moved(u, v)) as never;
    // The folds catch the light: two directions in the cloth, measured over a short distance, give its normal.
    const d = 0.02;
    const slope = (du: number, dv: number): V3 => moved(u.add(du) as unknown as F, v.add(dv) as unknown as F).sub(moved(u.sub(du) as unknown as F, v.sub(dv) as unknown as F)) as unknown as V3;
    const across = along.mul(2 * d * CLOTH.width).add(slope(d, 0));
    const up = vec3(0, 2 * d * CLOTH.height, 0).add(slope(0, d));
    // Which side is seen is known only to the fragment shader, so that comes after the varying.
    m.normalNode = transformNormalToView(cross(across as never, up as never).normalize() as never).toVarying().normalize().mul(faceDirection) as never;

    // The national flag is one cloth, so its back is the mirror image. The flags of the university are printed on both sides and can be read from both.
    const design = own.w.add(0.5).floor() as unknown as F;
    const turned = frontFacing.or(design.lessThan(DESIGN.taegeukgi + 0.5)).select(at.x, float(1).sub(at.x)) as unknown as F;
    const spot = vec2(
      turned.mul(ART.w).add(ART.x).div(ATLAS_W) as never,
      float(1).sub(design.mul(ROW_PX).add(ART.y).add(float(1).sub(at.y).mul(ART.h)).div(ATLAS_H)) as never,
    );
    const ink = (texture(this.#atlas.texture, spot as never) as unknown as V4).rgb as unknown as V3;
    // Soaked cloth is darker, most of all at the fly where the water gathers.
    m.colorNode = ink.mul(float(1).sub(wet.mul(mix(float(WET_DARK * 0.75), float(WET_DARK), at.x)))) as never;
    m.roughnessNode = mix(float(0.82), float(0.5), wet) as never;
    const warm = new Color(WARM);
    // The lamps stand below, so the lower part is brighter.
    const reach = mix(float(1), float(0.34), at.y.smoothstep(0, 1));
    m.emissiveNode = ink.mul(vec3(warm.r, warm.g, warm.b)).mul(reach).mul(lights).mul(NIGHT_GLOW.flags) as never;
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
    const lights = this.#airNode.x;
    // By day a soft shade. After dark the same sheet carries the light of the lamps.
    m.colorNode = vec3(0.004, 0.004, 0.004) as never;
    m.emissiveNode = vec3(1, 0.66, 0.34).mul(part.z).mul(lights).mul(NIGHT_GLOW.ground) as never;
    m.opacityNode = mix(part.y, max(part.y.mul(0.6), part.z.mul(0.5)), lights) as never;
    // An instance folds the sheets of the four other sites into a single point.
    const own = part.x.sub(attribute('aSite', 'float') as unknown as F).abs().lessThan(0.5);
    m.positionNode = (positionLocal as unknown as V3).mul(own.select(1, 0)) as never;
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

  /** Writes the rows in the mask, one after the other. Nothing here makes an object. */
  #show(mask: number): void {
    if (mask === this.#shown) return;
    this.#shown = mask;
    let rows = 0;
    let n = 0;
    const own = this.#own.array;
    this.#box.makeEmpty();
    for (let i = 0; i < SITE_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      this.#ground.setMatrixAt(rows, this.#rows[i]!);
      this.#site.array[rows++] = i;
      for (let k = 0; k < POLES.length; k++) {
        const at = i * POLES.length + k;
        const { site, pole, y, matrix } = this.placements[at]!;
        this.#poles.setMatrixAt(n, matrix);
        this.#flags.setMatrixAt(n, matrix);
        own[n * 4] = Math.cos(site.yaw);
        own[n * 4 + 1] = Math.sin(site.yaw);
        // Neighbours feel the same wind a little later, yet no two move alike.
        own[n * 4 + 2] = (at * 2.4) % (Math.PI * 2);
        own[n * 4 + 3] = pole.design;
        n++;
        this.#box.min.min(TMP.set(site.x - REACH_M, y - SKIRT_M - 0.5, site.z - REACH_M));
        this.#box.max.max(TMP.set(site.x + REACH_M, y + pole.height + 0.1, site.z + REACH_M));
      }
    }
    if (n > 0) this.#box.getBoundingSphere(this.#sphere);
    this.#own.needsUpdate = true;
    this.#site.needsUpdate = true;
    this.#ground.count = rows;
    this.#poles.count = n;
    this.#flags.count = n;
    for (let k = 0; k < this.#layers.length; k++) {
      const mesh = this.#layers[k]!;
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
    for (let i = 0; i < SITE_COUNT; i++) {
      const site = FLAG_SITES[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((site.x - x) ** 2 + (site.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    this.#show(mask);
  }

  /** Night, rain and wind. */
  updateAir(frameDt: number): void {
    if (this.#disposed) return;
    const { environment } = this.#s;
    const air = this.#air;
    air.x = environment ? lightStrength(environment.night) : 0;
    air.y = Math.max(share01(environment?.wetness), share01(environment?.rain));
    const seconds = air.z + (frameDt > 0 ? Math.min(LONGEST_STEP_S, frameDt) : 0);
    air.z = seconds >= WIND_PERIOD_S ? seconds - WIND_PERIOD_S : seconds;
  }

  get meshes(): readonly InstancedMesh[] {
    return [...this.#layers];
  }

  get visibleSites(): readonly FlagSite[] {
    return this.#disposed ? [] : FLAG_SITES.filter((s) => this.#shown & (1 << s.index));
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): CeremonialFlagsStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const rows = this.visibleSites.length;
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: this.#layers.filter((m) => m.visible && m.count > 0).length,
      visibleSites: rows,
      visiblePoles: rows * POLES.length,
      trianglesPerPole: trianglesOf(this.#poles.geometry) + trianglesOf(this.#flags.geometry),
      visibleTriangles: this.#layers.reduce((n, m) => n + (m.visible ? m.count * trianglesOf(m.geometry) : 0), 0),
      pointLightCount,
      lights: this.#air.x,
      wetness: this.#air.y,
      seconds: this.#air.z,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const mesh of this.#layers) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardNodeMaterial).dispose();
      mesh.dispose();
    }
    this.#layers.length = 0;
    this.#atlas.texture.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
