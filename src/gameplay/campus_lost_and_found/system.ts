import { DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector2 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, cameraPosition, float, instanceIndex, mix, positionLocal, positionWorld, sin, smoothstep, step, uniform, vec3 } from 'three/tsl';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import { CULL_DISTANCE_M, ITEM_TOTAL, LOST_ITEMS, MODULE_NAME } from './catalog.ts';
import { itemsGeometry, ringGeometry } from './craft.ts';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export const MAX_DRAW_CALLS = 2;
/** The ring and its glints grow stronger between these distances from the camera, metres. */
export const GLOW_FAR_M = 34;
export const GLOW_NEAR_M = 7;
/** Half the distance over which the slope of the ground is measured, metres. */
const SLOPE_M = 0.5;
const PULSE_RAD_S = 1.5;
/** The clock of the glints starts again after a whole number of all their turns, so nothing jumps. */
const ROUND = 40 * Math.PI;

/** The names of attributes end up in the shader as they are, so words that WGSL reserves, such as trait, must not be used. */
const inside = (name: string): V3 => attribute(name, 'vec3') as unknown as V3;

/**
 * Up to ten lost things in two draw calls: the things, and the rings with their glints. No light, no shadow of their own, no collider, and nothing
 * for things that are found or farther than 80 m from the camera.
 *
 * All things share one geometry. Each instance carries the number of its thing, and the vertex stage draws the vertices of all others into one point.
 */
export class LostFoundSystem {
  readonly root = new Group();
  readonly items: InstancedMesh;
  readonly rings: InstancedMesh;
  /** Number of the thing that an instance shows. */
  readonly which = new InstancedBufferAttribute(new Float32Array(ITEM_TOTAL), 1);
  /** x: how dark it is, 0 to 1. y: phase of the glints. */
  readonly #light = uniform(new Vector2(0, 0));
  /** In a typed array a new value takes the place of the old one, while a field would get a new number object. */
  readonly #clock = new Float64Array(1);
  readonly #x = new Float64Array(ITEM_TOTAL);
  readonly #z = new Float64Array(ITEM_TOTAL);
  readonly #itemSeats = new Float32Array(ITEM_TOTAL * 16);
  readonly #ringSeats = new Float32Array(ITEM_TOTAL * 16);
  /** Things that are in the buffers, as a set of bits, or -1 before the first frame. */
  #shown = -1;
  #disposed = false;

  constructor(s: Pick<Services, 'scene' | 'world'>) {
    this.root.name = MODULE_NAME;
    this.which.setUsage(DynamicDrawUsage);
    const things = itemsGeometry();
    things.setAttribute('lostWhich', this.which);
    this.items = this.#mesh('items', things, this.#itemMaterial());
    this.rings = this.#mesh('rings', ringGeometry(), this.#ringMaterial());
    this.#measure(s.world);
    s.scene.add(this.root);
  }

  #mesh(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial | MeshBasicNodeMaterial): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, ITEM_TOTAL);
    mesh.name = material.name = MODULE_NAME + '.' + name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // The things lie hundreds of metres apart. Their own distance decides what is drawn.
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  #itemMaterial(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial(), trait = inside('lostTrait'), paint = inside('color');
    const mine = step((trait.x as unknown as F).sub(attribute('lostWhich', 'float') as unknown as F).abs(), 0.5) as unknown as F;
    // Triangles whose corners fall into one point are not drawn.
    m.positionNode = (positionLocal as unknown as V3).mul(mine) as never;
    m.colorNode = paint as never;
    m.metalnessNode = trait.y as never;
    m.roughnessNode = trait.z as never;
    // Just enough to tell the colours apart after dark.
    m.emissiveNode = paint.mul((this.#light.x as unknown as F).mul(0.07)) as never;
    return m;
  }

  /** A faint warm ring from afar that becomes clear up close, with glints that come and go one after the other. */
  #ringMaterial(): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    const glow = inside('lostGlow'), time = this.#light.y as unknown as F, night = this.#light.x as unknown as F;
    const away = (positionWorld as unknown as V3).distance(cameraPosition as unknown as V3) as unknown as F;
    const near = smoothstep(GLOW_NEAR_M, GLOW_FAR_M, away).oneMinus() as unknown as F;
    const turn = (glow.y as unknown as F).add(float(instanceIndex).mul(0.37)).mul(2 * Math.PI) as unknown as F;
    const ring = (sin(time) as unknown as F).mul(0.1).add(0.5) as unknown as F;
    const glint = (sin(time.mul(1.4).add(turn)) as unknown as F).max(0).pow(3) as unknown as F;
    m.colorNode = mix(vec3(0.93, 0.71, 0.36), vec3(1, 0.95, 0.8), glow.z).mul(night.mul(-0.5).add(1)) as never;
    m.opacityNode = (glow.x as unknown as F).mul(mix(ring.mul(near.mul(0.8).add(0.2)), glint.mul(near), glow.z)) as never;
    return m;
  }

  /** Things and rings follow the slope of the ground. */
  #measure(world: Services['world']): void {
    const height = (x: number, z: number): number => world.ground(x, z)?.y ?? world.terrainHeight(x, z);
    for (const { index, x, z, yaw } of LOST_ITEMS) {
      const y = height(x, z), sin = Math.sin(yaw), cos = Math.cos(yaw);
      const byX = (height(x + SLOPE_M, z) - height(x - SLOPE_M, z)) / (2 * SLOPE_M), byZ = (height(x, z + SLOPE_M) - height(x, z - SLOPE_M)) / (2 * SLOPE_M);
      this.#x[index] = x;
      this.#z[index] = z;
      this.#ringSeats.set([1, byX, 0, 0, 0, 1, 0, 0, 0, byZ, 1, 0, x, y, z, 1], index * 16);
      this.#itemSeats.set([cos, byX * cos - byZ * sin, -sin, 0, 0, 1, 0, 0, sin, byX * sin + byZ * cos, cos, 0, x, y, z, 1], index * 16);
    }
  }

  /** Once per frame, without any allocation. mask: the things that are found. Buffers are sent only when a thing comes or goes. */
  update(frame: FrameCtx, eye: { readonly x: number; readonly z: number }, night: number, mask: number): void {
    if (this.#disposed) return;
    const dt = frame.frameDt;
    this.#clock[0] = (this.#clock[0]! + (dt > 0 ? Math.min(dt, 0.1) : 0) * PULSE_RAD_S) % ROUND;
    this.#light.value.x = night > 0 ? Math.min(1, night) : 0;
    this.#light.value.y = this.#clock[0]!;

    let shown = 0;
    for (let i = 0; i < ITEM_TOTAL; i++) {
      if ((mask >> i) & 1) continue;
      const dx = this.#x[i]! - eye.x, dz = this.#z[i]! - eye.z;
      if (dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M) shown |= 1 << i;
    }
    if (shown === this.#shown) return;
    this.#shown = shown;
    const items = this.items.instanceMatrix.array, rings = this.rings.instanceMatrix.array;
    let n = 0;
    for (let i = 0; i < ITEM_TOTAL; i++) {
      if (((shown >> i) & 1) === 0) continue;
      for (let j = 0; j < 16; j++) {
        items[n * 16 + j] = this.#itemSeats[i * 16 + j]!;
        rings[n * 16 + j] = this.#ringSeats[i * 16 + j]!;
      }
      this.which.array[n++] = i;
    }
    this.items.instanceMatrix.needsUpdate = this.rings.instanceMatrix.needsUpdate = this.which.needsUpdate = true;
    this.items.count = this.rings.count = n;
    this.items.visible = this.rings.visible = n > 0;
  }

  /** Things in the scene, as a set of bits. */
  get shown(): number { return Math.max(0, this.#shown); }
  get drawCalls(): number { return this.#disposed ? 0 : Number(this.items.visible) + Number(this.rings.visible); }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#shown = 0;
    this.root.removeFromParent();
    for (const mesh of [this.items, this.rings]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.geometry.dispose();
      (mesh.material as MeshStandardNodeMaterial | MeshBasicNodeMaterial).dispose();
      mesh.dispose();
    }
    this.root.clear();
  }
}
