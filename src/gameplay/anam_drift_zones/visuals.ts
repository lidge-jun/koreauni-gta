import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './catalog.ts';
import { COURSES } from './controller.ts';
import type { Run } from './controller.ts';
import { pylonsOf } from './course.ts';

export const CRIMSON = 0x8b0029;
export const GOLD = 0xd9a520;
const INK = 0x1a1715;
/** Metres on the ground plane from the camera. */
export const CULL_DISTANCE_M = 140;
export const MAX_DRAW_CALLS = 2;
/** Two gates per zone, two pylons per gate. */
export const PYLON_COUNT = COURSES.length * 4;
export const PYLON_HEIGHT_M = 3.12;
/** Nothing of a pylon is farther from its axis, so nothing hangs over the road. */
export const PYLON_REACH_M = 0.19;
/** The foot goes a little into the ground, so that no gap shows on a slope. */
export const FOOT_DEPTH_M = 0.14;

const FOOT_M = 0.26;
const COLUMN_M = 0.22;
const CELL_M = 0.11;
const COLUMN_FROM_M = 0.12;
const ROWS = 26;
const UP = new Vector3(0, 1, 0);

function painted(g: BufferGeometry, hex: number): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.getAttribute('position').count, c = new Color(hex), rgb = new Float32Array(n * 3);
  if (flat !== g) g.dispose();
  for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
  flat.setAttribute('color', new BufferAttribute(rgb, 3));
  flat.deleteAttribute('uv');
  return flat;
}
function merged(parts: BufferGeometry[]): BufferGeometry {
  const all = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return all;
}

/** A square column in a crimson and gold chequer on an ink foot. The axis is the origin, metres. */
export function buildPylon(): BufferGeometry {
  const parts = [painted(new BoxGeometry(FOOT_M, COLUMN_FROM_M + FOOT_DEPTH_M, FOOT_M).translate(0, (COLUMN_FROM_M - FOOT_DEPTH_M) / 2, 0), INK)];
  for (let side = 0; side < 4; side++) for (let row = 0; row < ROWS; row++) for (let col = 0; col < 2; col++) {
    const cell = new PlaneGeometry(CELL_M, CELL_M).translate((col - 0.5) * CELL_M, COLUMN_FROM_M + (row + 0.5) * CELL_M, COLUMN_M / 2).rotateY((side * Math.PI) / 2);
    parts.push(painted(cell, (row + col + side) % 2 === 0 ? CRIMSON : GOLD));
  }
  return merged(parts);
}
/** The lamp on top. Its colour comes from the instance. */
export function buildLamp(): BufferGeometry {
  const from = COLUMN_FROM_M + ROWS * CELL_M;
  return painted(new BoxGeometry(COLUMN_M + 0.04, PYLON_HEIGHT_M - from, COLUMN_M + 0.04).translate(0, (PYLON_HEIGHT_M + from) / 2, 0), 0xffffff);
}

/** Lamp colours: a gate that waits, the gate to reach, and the gate the car came through. */
const WAITS = new Color(0xf2b632), GOAL = new Color(0xfff3c4), PASSED = new Color(0x4a0a1c);

/**
 * The gates: one draw call for the chequered pylons and one for their lamps. No lights, no shadows and no colliders. A frame makes nothing new:
 * every matrix is made once, and buffers are sent only when a pylon comes or goes or a run begins or ends.
 */
export class GateVisuals {
  readonly root = new Group();
  readonly pylons: InstancedMesh;
  readonly lamps: InstancedMesh;
  readonly #matrices: Matrix4[] = [];
  readonly #x = new Float64Array(PYLON_COUNT);
  readonly #z = new Float64Array(PYLON_COUNT);
  /** One bit for every pylon that is drawn. */
  #mask = 0;
  /** Number of the running course and its start, or -1. */
  #lit = -1;
  #gone = false;

  constructor(s: Pick<Services, 'scene' | 'world'>) {
    this.root.name = MODULE_NAME;
    let n = 0;
    for (const { gates, zone } of COURSES) for (const gate of gates) for (const { x, z, yaw } of pylonsOf(gate)) {
      this.#x[n] = x;
      this.#z[n++] = z;
      const y = (s.world.ground(x, z)?.y ?? s.world.terrainHeight(x, z)) + zone.lift;
      this.#matrices.push(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, yaw), new Vector3(1, 1, 1)));
    }
    this.pylons = this.#mesh('pylons', buildPylon(), new MeshStandardMaterial({ name: MODULE_NAME + '.pylon', vertexColors: true, roughness: 0.55, metalness: 0.05 }));
    this.pylons.receiveShadow = true;
    this.lamps = this.#mesh('lamps', buildLamp(), new MeshBasicMaterial({ name: MODULE_NAME + '.lamp', vertexColors: true }));
    this.lamps.instanceColor = new InstancedBufferAttribute(new Float32Array(PYLON_COUNT * 3).fill(1), 3);
    s.scene.add(this.root);
  }

  #mesh(name: string, geometry: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, PYLON_COUNT);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // The gates lie hundreds of metres apart, so one box around them would say nothing. The distance decides instead.
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  /** Draw calls that this module adds to a frame. */
  get drawCalls(): number { return this.#gone ? 0 : Number(this.pylons.visible) + Number(this.lamps.visible); }
  get shown(): number { return this.#gone ? 0 : this.pylons.count; }

  /** Takes the place of the camera as it is: two loose numbers would be made anew for every call. */
  update(camera: Readonly<{ x: number; z: number }>, run: Readonly<Run> | null): void {
    if (this.#gone) return;
    let mask = 0;
    // Without Math.hypot, which makes numbers on the heap in every frame.
    for (let i = 0; i < PYLON_COUNT; i++) {
      const dx = this.#x[i]! - camera.x, dz = this.#z[i]! - camera.z;
      if (dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M) mask |= 1 << i;
    }
    const lit = run === null ? -1 : COURSES.indexOf(run.course) * 2 + run.from;
    if (mask === this.#mask && lit === this.#lit) return;
    this.#mask = mask;
    this.#lit = lit;
    let n = 0;
    for (let i = 0; i < PYLON_COUNT; i++) {
      if (!(mask & (1 << i))) continue;
      this.pylons.setMatrixAt(n, this.#matrices[i]!);
      this.lamps.setMatrixAt(n, this.#matrices[i]!);
      const gate = i >> 1;
      this.lamps.setColorAt(n++, gate === lit ? PASSED : gate === (lit ^ 1) && lit >= 0 ? GOAL : WAITS);
    }
    this.pylons.count = this.lamps.count = n;
    this.pylons.visible = this.lamps.visible = n > 0;
    this.pylons.instanceMatrix.needsUpdate = true;
    this.lamps.instanceMatrix.needsUpdate = true;
    this.lamps.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.root.removeFromParent();
    for (const mesh of [this.pylons, this.lamps]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.root.clear();
  }
}
