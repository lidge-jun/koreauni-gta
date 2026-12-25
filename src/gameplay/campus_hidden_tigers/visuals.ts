import { DynamicDrawUsage, Group, InstancedMesh, MeshStandardNodeMaterial, Vector2 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, normalView, positionGeometry, positionViewDirection, sin, step, uniform, vec3 } from 'three/tsl';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import { CULL_DISTANCE_M, MODULE_NAME, TIGER_SITES, TIGER_TOTAL } from './catalog.ts';
import { PEDESTAL_HEIGHT_M, pedestalGeometry, tigerGeometry } from './sculpture.ts';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export const MAX_DRAW_CALLS = 2;
/** The tiger floats this far above its pedestal, give or take BOB_M. */
export const HOVER_M = 0.09;
export const BOB_M = 0.035;
export const SPIN_RAD_S = 0.55;
const BOB_RAD_S = 1.6;
/** Half the distance over which the slope of the ground is measured, metres. */
const SLOPE_M = 0.5;
/** Turns and bobs start again after a whole round, so nothing jumps. */
const ROUND = 2 * Math.PI;

const gilding = (): F => attribute('gild', 'float') as unknown as F;
const paint = (): V3 => attribute('color', 'vec3') as unknown as V3;

/**
 * Ten statues in two draw calls: the golden tigers, and the pedestals with the rings around them. No light, no shadow, no collider, and nothing
 * for statues that are found or farther than 100 m from the camera.
 */
export class TigerVisuals {
  readonly root = new Group();
  readonly tigers: InstancedMesh;
  readonly pedestals: InstancedMesh;
  /** x: how dark it is, 0 to 1. y: phase of the breathing gold. */
  readonly #light = uniform(new Vector2(0.5, 0.5));
  readonly #night = this.#light.x as unknown as F;
  /** Angles of turn and bob. In a typed array new values take the place of the old ones, while a field would get a new number object. */
  readonly #angles = new Float64Array(2);
  /** Position of each site and the matrix of its pedestal. */
  readonly #ground = new Float32Array(TIGER_TOTAL * 3);
  readonly #seats = new Float32Array(TIGER_TOTAL * 16);
  /** Sites whose pedestals are in the buffer, or -1 before the first frame. */
  #seated = -1;
  #disposed = false;

  constructor(s: Pick<Services, 'scene' | 'world'>) {
    this.root.name = MODULE_NAME;
    this.tigers = this.#mesh('tigers', tigerGeometry(), this.#goldMaterial());
    this.pedestals = this.#mesh('pedestals', pedestalGeometry(), this.#stoneMaterial());
    this.#measure(s.world);
    s.scene.add(this.root);
  }

  #mesh(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, TIGER_TOTAL);
    mesh.name = material.name = MODULE_NAME + '.' + name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // The statues stand hundreds of metres apart. Their own distance decides what is drawn.
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  /** Polished gold with dark stripes. A warm rim keeps the outline readable in the shade and at night. */
  #goldMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    const gild = gilding();
    const facing = (normalView as unknown as V3).dot(positionViewDirection as unknown as V3).clamp(0, 1) as unknown as F;
    const rim = facing.oneMinus().pow(2.6) as unknown as F;
    m.colorNode = paint() as never;
    m.metalnessNode = mix(float(0.35), float(0.82), gild) as never;
    m.roughnessNode = mix(float(0.55), float(0.27), gild) as never;
    m.emissiveNode = vec3(1, 0.62, 0.16).mul(rim.mul(this.#night.mul(0.45).add(0.4)).add(this.#night.mul(0.12).add(0.07)).mul(gild)) as never;
    return m;
  }

  /** Crimson granite with light and dark grains, and gold that breathes. */
  #stoneMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial();
    const gild = gilding();
    const gold = step(0.1, gild) as unknown as F;
    const grain = mx_noise_float((positionGeometry as unknown as V3).mul(95)) as unknown as F;
    const cloud = mx_noise_float((positionGeometry as unknown as V3).mul(17)) as unknown as F;
    const breath = (sin(this.#light.y) as unknown as F).mul(0.25).add(0.75) as unknown as F;
    m.colorNode = paint().mul(mix(grain.mul(0.55).add(cloud.mul(0.25)).add(1), float(1), gold)) as never;
    m.metalnessNode = gold.mul(0.8) as never;
    m.roughnessNode = mix(float(0.46), float(0.32), gold) as never;
    m.emissiveNode = vec3(1, 0.62, 0.16).mul(gild.mul(breath).mul(this.#night.mul(0.2).add(0.3))) as never;
    return m;
  }

  /** Pedestal and rings follow the slope of the ground, upright edges stay upright. */
  #measure(world: Services['world']): void {
    const height = (x: number, z: number): number => world.ground(x, z)?.y ?? world.terrainHeight(x, z);
    for (const { index, at: [x, z] } of TIGER_SITES) {
      const y = height(x, z);
      const byX = (height(x + SLOPE_M, z) - height(x - SLOPE_M, z)) / (2 * SLOPE_M);
      const byZ = (height(x, z + SLOPE_M) - height(x, z - SLOPE_M)) / (2 * SLOPE_M);
      this.#ground.set([x, y, z], index * 3);
      this.#seats.set([1, byX, 0, 0, 0, 1, 0, 0, 0, byZ, 1, 0, x, y, z, 1], index * 16);
    }
  }

  /**
   * Once per frame, without any allocation: time and camera come as the objects they lie in, because a fraction handed over by itself would be
   * wrapped in a new number object. mask: the statues that are found.
   */
  update(frame: FrameCtx, eye: { readonly x: number; readonly z: number }, night: number, mask: number): void {
    if (this.#disposed) return;
    const dt = frame.frameDt;
    const camX = eye.x;
    const camZ = eye.z;
    const step = dt > 0 ? Math.min(dt, 0.1) : 0;
    const spin = (this.#angles[0]! + step * SPIN_RAD_S) % ROUND;
    const bob = (this.#angles[1]! + step * BOB_RAD_S) % ROUND;
    this.#angles[0] = spin;
    this.#angles[1] = bob;
    this.#light.value.x = night > 0 ? Math.min(1, night) : 0;
    this.#light.value.y = bob;

    const ground = this.#ground;
    const into = this.tigers.instanceMatrix.array;
    let shown = 0;
    let n = 0;
    for (let i = 0; i < TIGER_TOTAL; i++) {
      if ((mask >> i) & 1) continue;
      const x = ground[i * 3]!;
      const z = ground[i * 3 + 2]!;
      if (!((x - camX) * (x - camX) + (z - camZ) * (z - camZ) <= CULL_DISTANCE_M * CULL_DISTANCE_M)) continue;
      const turn = spin + i * 2.4;
      const sine = Math.sin(turn);
      const cosine = Math.cos(turn);
      const o = n * 16;
      into[o] = cosine; into[o + 1] = 0; into[o + 2] = -sine; into[o + 3] = 0;
      into[o + 4] = 0; into[o + 5] = 1; into[o + 6] = 0; into[o + 7] = 0;
      into[o + 8] = sine; into[o + 9] = 0; into[o + 10] = cosine; into[o + 11] = 0;
      into[o + 12] = x; into[o + 13] = ground[i * 3 + 1]! + PEDESTAL_HEIGHT_M + HOVER_M + BOB_M * Math.sin(bob + i * 1.7); into[o + 14] = z; into[o + 15] = 1;
      shown |= 1 << i;
      n++;
    }
    if (n > 0) this.tigers.instanceMatrix.needsUpdate = true;
    this.tigers.count = n;
    this.tigers.visible = n > 0;
    if (shown === this.#seated) return;
    this.#seated = shown;
    const seats = this.pedestals.instanceMatrix.array;
    let k = 0;
    for (let i = 0; i < TIGER_TOTAL; i++) {
      if (((shown >> i) & 1) === 0) continue;
      for (let j = 0; j < 16; j++) seats[k * 16 + j] = this.#seats[i * 16 + j]!;
      k++;
    }
    this.pedestals.instanceMatrix.needsUpdate = true;
    this.pedestals.count = k;
    this.pedestals.visible = k > 0;
  }

  /** Statues in the scene, as a set of bits. */
  get shown(): number { return Math.max(0, this.#seated); }
  get drawCalls(): number { return this.#disposed ? 0 : Number(this.tigers.visible) + Number(this.pedestals.visible); }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#seated = 0;
    this.root.removeFromParent();
    for (const mesh of [this.tigers, this.pedestals]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.geometry.dispose();
      (mesh.material as MeshStandardNodeMaterial).dispose();
      mesh.dispose();
    }
    this.root.clear();
  }
}
