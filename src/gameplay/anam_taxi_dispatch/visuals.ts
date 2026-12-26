import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, Shape, ShapeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import { CULL_DISTANCE_M, MODULE_NAME, STANDS, TAXI_STOPS } from './catalog.ts';
import type { TaxiStop } from './catalog.ts';

export const CRIMSON = 0x8b0029;
export const GOLD = 0xe0a526;
const IVORY = 0xf7f4ee;
const INK = 0x1a1715;
export const MAX_DRAW_CALLS = 2;
/** The ring encloses a car: half its length and half its width, metres. It keeps inside the lane. */
export const RING_HALF_LENGTH_M = 3.2;
export const RING_HALF_WIDTH_M = 1.28;
const BAND_M = 0.16;
/** Above the road, whose own lines lie 0.012 m high. */
const RING_LIFT_M = 0.05;
export const SIGN_HEIGHT_M = 2.86;
/** Nothing of a sign is farther from its post on the ground plane. */
export const SIGN_REACH_M = 0.42;
/** The foot goes a little into the ground, so that no gap shows on a slope. */
export const FOOT_DEPTH_M = 0.14;
const UP = new Vector3(0, 1, 0);

function painted(g: BufferGeometry, hex: number): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.getAttribute('position').count, c = new Color(hex), rgb = new Float32Array(n * 3);
  if (flat !== g) g.dispose();
  for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
  flat.setAttribute('color', new BufferAttribute(rgb, 3));
  flat.deleteAttribute('uv');
  flat.deleteAttribute('normal');
  return flat;
}
function merged(parts: BufferGeometry[]): BufferGeometry {
  const all = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return all;
}

/** A long ring with round ends. y of the shape is the way of the car. */
function oval(halfW: number, halfL: number): Shape {
  const s = new Shape(), straight = halfL - halfW;
  s.moveTo(halfW, -straight);
  s.lineTo(halfW, straight);
  s.absarc(0, straight, halfW, 0, Math.PI, false);
  s.lineTo(-halfW, -straight);
  s.absarc(0, -straight, halfW, Math.PI, Math.PI * 2, false);
  return s;
}
const lay = (s: Shape): BufferGeometry => new ShapeGeometry(s, 14).rotateX(-Math.PI / 2);

/** The ring on the road with two arrowheads that show how to park. */
export function buildRing(colour: number): BufferGeometry {
  const band = oval(RING_HALF_WIDTH_M, RING_HALF_LENGTH_M), parts: BufferGeometry[] = [];
  band.holes.push(oval(RING_HALF_WIDTH_M - BAND_M, RING_HALF_LENGTH_M - BAND_M));
  parts.push(painted(lay(band), colour));
  for (const from of [-0.95, 0.15]) {
    const v = new Shape();
    v.moveTo(-0.55, from);
    v.lineTo(0, from + 0.5);
    v.lineTo(0.55, from);
    v.lineTo(0.55, from + 0.26);
    v.lineTo(0, from + 0.76);
    v.lineTo(-0.55, from + 0.26);
    v.closePath();
    parts.push(painted(lay(v), colour));
  }
  return merged(parts);
}

/** TAXI in squares, five rows of four letters. */
const LETTERS = ['### ### # # ###', ' #  # # # #  # ', ' #  ###  #   # ', ' #  # # # #  # ', ' #  # # # # ###'];
const CELL_M = 0.05;

/** A slim post with the lamp of a taxi roof on top. TAXI stands on both sides of it. */
export function buildSign(lamp: number, letters: number): BufferGeometry {
  const parts = [
    painted(new BoxGeometry(0.26, 0.08 + FOOT_DEPTH_M, 0.26).translate(0, (0.08 - FOOT_DEPTH_M) / 2, 0), INK),
    painted(new BoxGeometry(0.08, 2.36, 0.08).translate(0, 1.24, 0), INK),
    painted(new BoxGeometry(0.82, 0.05, 0.18).translate(0, 2.42, 0), INK),
    painted(new BoxGeometry(0.78, SIGN_HEIGHT_M - 2.445, 0.16).translate(0, (SIGN_HEIGHT_M + 2.445) / 2, 0), lamp),
  ];
  const cols = LETTERS[0]!.length;
  for (const side of [0, 1]) LETTERS.forEach((row, r) => {
    for (let c = 0; c < cols; c++) {
      if (row[c] !== '#') continue;
      const g = new PlaneGeometry(CELL_M, CELL_M).translate((c - (cols - 1) / 2) * CELL_M, 2.655 + (2 - r) * CELL_M, 0.083);
      parts.push(painted(side ? g.rotateY(Math.PI) : g, letters));
    }
  });
  return merged(parts);
}

/**
 * Marks of the stops: one draw call for the rings on the road and one for the signs beside it. No lights, no shadows and no colliders.
 * Stands and the goal never show together, so each mesh changes between a crimson and a golden shape instead of adding a draw call.
 * A frame makes nothing new: every matrix is made once, and buffers are sent only when a mark comes or goes or while the golden ring breathes.
 */
export class TaxiMarks {
  readonly root = new Group();
  readonly rings: InstancedMesh;
  readonly signs: InstancedMesh;
  readonly #s: Pick<Services, 'world'>;
  readonly #shapes = { waits: [buildRing(CRIMSON), buildSign(CRIMSON, IVORY)], goal: [buildRing(GOLD), buildSign(GOLD, INK)] } as const;
  readonly #x = new Float64Array(TAXI_STOPS.length);
  readonly #z = new Float64Array(TAXI_STOPS.length);
  readonly #ringAt: Matrix4[] = TAXI_STOPS.map(() => new Matrix4());
  readonly #signAt: Matrix4[] = TAXI_STOPS.map(() => new Matrix4());
  /** Seconds, in an array of its own: a changing fraction in a field would be a new number on the heap in every frame. */
  readonly #clock = new Float64Array(1);
  /** One bit for every stop that is drawn, and the golden one or -1. */
  #mask = 0;
  #goal = -1;
  #gone = false;

  constructor(s: Pick<Services, 'scene' | 'world'>) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    TAXI_STOPS.forEach(({ at }, i) => { this.#x[i] = at[0]; this.#z[i] = at[1]; });
    this.rings = this.#mesh('rings', this.#shapes.waits[0]);
    this.signs = this.#mesh('signs', this.#shapes.waits[1]);
    s.scene.add(this.root);
  }

  #mesh(name: string, geometry: BufferGeometry): InstancedMesh {
    // At most the four stands or the one destination are shown.
    const mesh = new InstancedMesh(geometry, new MeshBasicMaterial({ name: MODULE_NAME + '.' + name, vertexColors: true }), STANDS.length);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // The stops lie hundreds of metres apart, so one box around them would say nothing. The distance decides instead.
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  /** Draw calls that this module adds to a frame. */
  get drawCalls(): number { return this.#gone ? 0 : Number(this.rings.visible) + Number(this.signs.visible); }
  /** Ids of the stops that are drawn. */
  get shown(): readonly string[] { return TAXI_STOPS.filter((_, i) => this.#mask & (1 << i)).map((q) => q.id); }

  /** Heights are read when a mark appears, because floors of the campus can arrive after the start. */
  #settle(i: number): void {
    const { at: [x, z], yaw, sign, signLift } = TAXI_STOPS[i]!, { world } = this.#s, g = world.ground(x, z), turn = new Quaternion().setFromAxisAngle(UP, yaw), one = new Vector3(1, 1, 1);
    const lean = g ? new Quaternion().setFromUnitVectors(UP, new Vector3(g.normal.x, g.normal.y, g.normal.z).normalize()) : new Quaternion();
    this.#ringAt[i]!.compose(new Vector3(x, (g?.y ?? world.terrainHeight(x, z)) + RING_LIFT_M, z), lean.multiply(turn), one);
    this.#signAt[i]!.compose(new Vector3(sign[0], (world.ground(sign[0], sign[1])?.y ?? world.terrainHeight(sign[0], sign[1])) + signLift, sign[1]), turn, one);
  }

  /**
   * open: passengers wait at the stands. goal: where the running ride goes.
   * It takes the frame and the place of the camera as they are, because loose fractions would be made anew for every call.
   */
  update(frame: Readonly<Pick<FrameCtx, 'frameDt'>>, camera: Readonly<{ x: number; z: number }>, open: boolean, goal: TaxiStop | null): void {
    if (this.#gone) return;
    const target = goal === null ? -1 : TAXI_STOPS.indexOf(goal);
    let mask = 0;
    // Without Math.hypot, which makes numbers on the heap in every frame.
    for (let i = 0; i < TAXI_STOPS.length; i++) {
      if (target >= 0 ? i !== target : !open || i >= STANDS.length) continue;
      const dx = this.#x[i]! - camera.x, dz = this.#z[i]! - camera.z;
      if (dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M) mask |= 1 << i;
    }
    if (mask !== this.#mask || target !== this.#goal) this.#lay(mask, target);
    if (target < 0 || mask === 0) return;
    const clock = this.#clock, dt = frame.frameDt;
    if (dt > 0 && dt < 1) clock[0] = (clock[0]! + dt) % 3600;
    // The ring only shrinks, in length and width, so it never leaves the lane.
    const breath = 0.95 + 0.05 * Math.sin(clock[0]! * 4), from = this.#ringAt[target]!.elements, to = this.rings.instanceMatrix.array;
    for (let i = 0; i < 16; i++) to[i] = i < 3 || (i > 7 && i < 11) ? from[i]! * breath : from[i]!;
    this.rings.instanceMatrix.needsUpdate = true;
  }

  #lay(mask: number, target: number): void {
    this.#mask = mask;
    this.#goal = target;
    let n = 0;
    for (let i = 0; i < TAXI_STOPS.length; i++) {
      if (!(mask & (1 << i))) continue;
      this.#settle(i);
      this.rings.setMatrixAt(n, this.#ringAt[i]!);
      this.signs.setMatrixAt(n++, this.#signAt[i]!);
    }
    [this.rings.geometry, this.signs.geometry] = this.#shapes[target >= 0 ? 'goal' : 'waits'];
    for (const mesh of [this.rings, this.signs]) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.#mask = 0;
    this.root.removeFromParent();
    for (const mesh of [this.rings, this.signs]) {
      mesh.count = 0;
      mesh.visible = false;
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    for (const shape of [...this.#shapes.waits, ...this.#shapes.goal]) shape.dispose();
    this.root.clear();
  }
}
