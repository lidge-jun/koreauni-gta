import {
  Box3, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, MeshStandardNodeMaterial, Quaternion, Sphere, Vector3,
} from 'three/webgpu';
import type { BufferGeometry, CanvasTexture, Node } from 'three/webgpu';
import { attribute, mix, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { FLASH_S, MODULE_NAME, SPEED_TRAPS, TRAP_COUNT } from './catalog.ts';
import type { SpeedTrap } from './catalog.ts';
import { buildLenses, buildPole, createLettering, FOOT_DEPTH_M, POLE_HEIGHT_M, POLE_REACH_M } from './geometry.ts';

/** Metres on the ground plane from the camera. */
export const CULL_DISTANCE_M = 140;
export const MAX_DRAW_CALLS = 2;
/** The camera looks at the lane this far before the gate. */
const AIM_BEFORE_M = 10;
const LAMP_GLOW = 2.2;
const LAMP_FLASH = 5;
const FLASH_GLOW = 16;

const UP = new Vector3(0, 1, 0);

/** Radians about +y that turn the +z of the pole towards the traffic. */
export function poleYaw({ at, along, pole }: SpeedTrap): number {
  return Math.atan2(at[0] - along[0] * AIM_BEFORE_M - pole[0], at[1] - along[1] * AIM_BEFORE_M - pole[1]);
}

/** Brightness of a flash of that age: full at once, gone after FLASH_S. */
export const flashLevel = (ageS: number): number => (ageS >= 0 && ageS < FLASH_S ? 1 - (ageS / FLASH_S) ** 2 : 0);

export interface TrapVisualStats {
  readonly drawCalls: number;
  readonly poles: number;
  /** Highest flash now drawn, 0..1. */
  readonly flash: number;
}

/** One InstancedMesh of poles and one of their lenses. No light, no shadow, no collider. */
export class TrapVisuals {
  readonly root = new Group();
  readonly poles: InstancedMesh;
  readonly lenses: InstancedMesh;
  readonly #lettering: CanvasTexture | null;
  readonly #flash = new InstancedBufferAttribute(new Float32Array(TRAP_COUNT), 1);
  readonly #matrices: readonly Matrix4[];
  /** Seconds since the flash of each trap went off, Infinity without one. */
  readonly #age = new Float64Array(TRAP_COUNT).fill(Infinity);
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  readonly #tmp = new Vector3();
  #shown: readonly number[] = [];
  #mask = -1;
  #disposed = false;

  constructor(s: Pick<Services, 'scene' | 'world'>) {
    this.root.name = MODULE_NAME;
    this.#matrices = SPEED_TRAPS.map((t) => {
      const [x, z] = t.pole;
      const y = (s.world.ground(x, z)?.y ?? s.world.terrainHeight(x, z)) + t.lift;
      return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, poleYaw(t)), new Vector3(1, 1, 1));
    });

    this.#lettering = createLettering();
    const paint = new MeshStandardMaterial({ name: MODULE_NAME + '.pole', vertexColors: true, map: this.#lettering, roughness: 0.48, metalness: 0.25 });
    this.poles = this.#mesh('poles', buildPole(), paint);
    this.poles.receiveShadow = true;

    const glass = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.lens', roughness: 0.18, metalness: 0 });
    const part = attribute('aFlashPart', 'float') as unknown as Node<'float'>;
    const flash = attribute('aFlash', 'float') as unknown as Node<'float'>;
    const lamp = vec3(1, 0.03, 0.02).mul(flash.mul(LAMP_FLASH).add(LAMP_GLOW));
    const burst = vec3(0.92, 0.96, 1).mul(flash.mul(FLASH_GLOW));
    glass.colorNode = mix(vec3(0.3, 0.01, 0.01), vec3(0.5, 0.54, 0.58), part) as never;
    glass.emissiveNode = mix(lamp, burst, part) as never;
    const lenses = buildLenses();
    this.#flash.setUsage(DynamicDrawUsage);
    lenses.setAttribute('aFlash', this.#flash);
    this.lenses = this.#mesh('lenses', lenses, glass);
    s.scene.add(this.root);
  }

  #mesh(name: string, geometry: BufferGeometry, material: MeshStandardMaterial | MeshStandardNodeMaterial): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, TRAP_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    mesh.count = 0;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  /** Fires the flash of a trap. */
  flash(index: number): void {
    if (!this.#disposed && index >= 0 && index < TRAP_COUNT) this.#age[index] = 0;
  }

  /** Puts every flash out. */
  settle(): void {
    this.#age.fill(Infinity);
  }

  update(dt: number, camX: number, camZ: number): void {
    if (this.#disposed) return;
    if (Number.isFinite(camX) && Number.isFinite(camZ)) this.#cull(camX, camZ);
    let changed = false;
    this.#shown.forEach((trap, slot) => {
      const level = Math.fround(flashLevel(this.#age[trap]!));
      if (this.#flash.getX(slot) === level) return;
      this.#flash.setX(slot, level);
      changed = true;
    });
    if (changed) this.#flash.needsUpdate = true;
    // Ages after drawing, so even a slow frame shows the flash once.
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    for (let i = 0; i < TRAP_COUNT; i++) this.#age[i]! += step;
  }

  /** Writes the poles near the camera one after the other. Buffers are sent only when another pole comes or goes. */
  #cull(camX: number, camZ: number): void {
    let mask = 0;
    SPEED_TRAPS.forEach(({ pole: [x, z] }, i) => { if (Math.hypot(x - camX, z - camZ) <= CULL_DISTANCE_M) mask |= 1 << i; });
    if (mask === this.#mask) return;
    this.#mask = mask;
    this.#shown = SPEED_TRAPS.flatMap((_, i) => (mask & (1 << i) ? [i] : []));
    this.#box.makeEmpty();
    this.#shown.forEach((trap, slot) => {
      const m = this.#matrices[trap]!;
      const [x, y, z] = [m.elements[12]!, m.elements[13]!, m.elements[14]!];
      this.poles.setMatrixAt(slot, m);
      this.lenses.setMatrixAt(slot, m);
      this.#box.expandByPoint(this.#tmp.set(x - POLE_REACH_M, y - FOOT_DEPTH_M, z - POLE_REACH_M));
      this.#box.expandByPoint(this.#tmp.set(x + POLE_REACH_M, y + POLE_HEIGHT_M, z + POLE_REACH_M));
    });
    if (this.#shown.length > 0) this.#box.getBoundingSphere(this.#sphere);
    for (const mesh of [this.poles, this.lenses]) {
      mesh.count = this.#shown.length;
      mesh.visible = this.#shown.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  stats(): TrapVisualStats {
    const n = this.#disposed ? 0 : this.#shown.length;
    let flash = 0;
    for (let i = 0; i < n; i++) flash = Math.max(flash, this.#flash.getX(i));
    return { drawCalls: [this.poles, this.lenses].filter((m) => m.visible && m.count > 0).length, poles: n, flash };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const mesh of [this.poles, this.lenses]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.dispose();
    }
    this.#lettering?.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
