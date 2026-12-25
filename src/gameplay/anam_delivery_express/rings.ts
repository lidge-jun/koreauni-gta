import { BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, RingGeometry, TorusGeometry, Vector3 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Spot } from '../content.ts';
import { DROP_RADIUS_M, DROP_SPOTS, HUB_SHOW_M, MODULE_NAME, PICKUP_HUBS, PICKUP_RADIUS_M } from './catalog.ts';
import type { DropSpot } from './catalog.ts';

const CRIMSON = new Color(0x8b0029);
const GOLD = new Color(0xd8a53a);
const IVORY = new Color(0xf6f1e7);
const UP = new Vector3(0, 1, 0);
/** The city draws pavement 0.13 m above the terrain. The rings lie just above it. */
const LIFT_M = 0.17;
const WALL_M = 1.5;
/** The mark in the middle is drawn for a ring of one metre; each place scales it. */
const HUB_SIZE = PICKUP_RADIUS_M * 0.5;
const DROP_SIZE = DROP_RADIUS_M * 0.62;
export const MAX_DRAW_CALLS = 2;

/** A crimson band, a gold line inside it and a gold arrowhead in the middle, in one geometry with colours at its corners. */
export function markGeometry(): BufferGeometry {
  const position: number[] = [], colour: number[] = [];
  const add = (part: BufferGeometry, c: Color): void => {
    const flat = part.index ? part.toNonIndexed() : part, at = flat.getAttribute('position');
    position.push(...at.array);
    for (let i = 0; i < at.count; i++) colour.push(c.r, c.g, c.b);
    if (flat !== part) flat.dispose();
    part.dispose();
  };
  const lay = (part: BufferGeometry): BufferGeometry => part.rotateX(-Math.PI / 2);
  add(lay(new TorusGeometry(1, 0.055, 6, 56)), CRIMSON);
  add(lay(new RingGeometry(0.8, 0.88, 56)), GOLD);
  // Three parcels around the middle: the sign of a place where bags change hands.
  for (let i = 0; i < 3; i++) add(lay(new RingGeometry(0.2, 0.44, 12, 1, (i * Math.PI * 2) / 3 + Math.PI / 6 + 0.16, (Math.PI * 2) / 3 - 0.32)), i === 0 ? GOLD : IVORY);
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(position, 3));
  out.setAttribute('color', new Float32BufferAttribute(colour, 3));
  return out;
}

/** What the rings show. */
export interface RingState {
  /** The pickup places wait for somebody. */ readonly waiting: boolean;
  /** Where the running delivery goes. */ readonly drop: DropSpot | null;
  /** The player. */ readonly x: number; readonly z: number;
}

/**
 * Marks on the ground: the pickup places near a player without an order, or the one place a running delivery goes to.
 * One draw call for the marks and one for the soft wall over the destination. No lights, no shadows, no colliders.
 */
export class DeliveryRings {
  readonly root = new Group();
  readonly marks: InstancedMesh;
  readonly wall: InstancedMesh;
  readonly #s: Services;
  readonly #matrix = new Matrix4();
  readonly #turn = new Quaternion();
  readonly #size = new Vector3();
  readonly #at = new Vector3();
  readonly #drop = new Vector3();
  #shown = '';
  #clock = 0;
  #gone = false;

  constructor(s: Services) {
    this.#s = s;
    const side = new CylinderGeometry(1, 1, WALL_M, 40, 1, true).translate(0, WALL_M / 2, 0);
    this.marks = new InstancedMesh(markGeometry(), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }), PICKUP_HUBS.length);
    // forceSinglePass: three.js would otherwise draw the see-through wall twice, back and front.
    this.wall = new InstancedMesh(side, new MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide, forceSinglePass: true }), 1);
    this.root.name = MODULE_NAME;
    for (const [mesh, name] of [[this.marks, 'marks'], [this.wall, 'wall']] as const) {
      mesh.name = MODULE_NAME + '.' + name;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      // The places lie hundreds of metres apart, so one box around all of them would say nothing.
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      this.root.add(mesh);
    }
    this.root.visible = false;
    s.scene.add(this.root);
  }

  /** Draw calls that this module adds to the current frame. */
  get drawCalls(): number { return this.root.visible ? Number(this.marks.visible) + Number(this.wall.visible) : 0; }
  /** Ids of the places that are drawn. */
  get shown(): readonly string[] { return this.#shown === '' ? [] : this.#shown.split(' '); }

  show(state: RingState): void {
    if (this.#gone) return;
    const list: readonly { id: string; at: Spot }[] = state.drop ? [state.drop]
      : state.waiting ? PICKUP_HUBS.filter(({ at }) => Math.hypot(at[0] - state.x, at[1] - state.z) <= HUB_SHOW_M) : [];
    const key = list.map((q) => q.id).join(' ');
    if (key === this.#shown) return;
    this.#shown = key;
    const size = state.drop ? DROP_SIZE : HUB_SIZE;
    list.forEach(({ at }, i) => {
      this.#place(at, size);
      this.marks.setMatrixAt(i, this.#matrix);
    });
    this.marks.count = list.length;
    this.marks.visible = this.root.visible = list.length > 0;
    this.marks.instanceMatrix.needsUpdate = true;
    this.wall.visible = state.drop !== null;
    this.wall.count = state.drop ? 1 : 0;
    if (state.drop) {
      this.#drop.copy(this.#at);
      this.#pulse();
    }
  }

  /** Heights are read each time, because floors of the campus can arrive after the start. */
  #place([x, z]: Spot, size: number): void {
    const { world } = this.#s, g = world.ground(x, z);
    if (g) this.#turn.setFromUnitVectors(UP, this.#at.set(g.normal.x, g.normal.y, g.normal.z).normalize());
    else this.#turn.identity();
    this.#at.set(x, (g?.y ?? world.terrainHeight(x, z)) + LIFT_M, z);
    this.#matrix.compose(this.#at, this.#turn, this.#size.setScalar(size));
  }

  #pulse(): void {
    const breath = 0.85 + 0.15 * Math.sin(this.#clock * 3.4);
    this.wall.setMatrixAt(0, this.#matrix.compose(this.#drop, this.#turn.identity(), this.#size.set(DROP_SIZE, breath, DROP_SIZE)));
    this.wall.instanceMatrix.needsUpdate = true;
  }

  frame(dt: number): void {
    if (this.#gone || !this.wall.visible) return;
    this.#clock = (this.#clock + (Number.isFinite(dt) ? Math.max(0, dt) : 0)) % 3600;
    this.#pulse();
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.#shown = '';
    this.root.visible = false;
    this.root.removeFromParent();
    for (const mesh of [this.marks, this.wall]) {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.root.clear();
  }
}

/** Every place that can carry a mark, for tests and tools. */
export const MARKED_PLACES: readonly { readonly id: string; readonly at: Spot }[] = [...PICKUP_HUBS, ...DROP_SPOTS];
