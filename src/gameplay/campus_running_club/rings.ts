import { BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, RingGeometry, Shape, ShapeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { COURSES } from './catalog.ts';
import type { Course, Spot } from './catalog.ts';
import type { Run } from './controller.ts';

export const CRIMSON = 0x8b0029;
export const IVORY = 0xf7f4ee;
export const GOLD = 0xd9a520;
/** Outer edge of both kinds of rings, metres. */
export const RING_RADIUS_M = 1.5;
/** Horizontal distance from the camera beyond which a mark is left out, metres. */
export const CULL_M = 120;
export const MAX_DRAW_CALLS = 2;
const START_LIFT_M = 0.06;
/** The city draws the pavements of a street 0.13 m above the ground that carries the player, and five checkpoints lie on them. */
const GOAL_LIFT_M = 0.18;
const WALL_M = 2.4;
const PULSE_S = 1.6;
const UP = new Vector3(0, 1, 0);

/** One colour for a part. Its opacity goes from the first value at the ground to the second at the top. */
function tinted(g: BufferGeometry, hex: number, low = 1, high = low): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g, at = flat.getAttribute('position'), c = new Color(hex), rgba = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) {
    c.toArray(rgba, i * 4);
    rgba[i * 4 + 3] = low + (high - low) * Math.min(1, Math.max(0, at.getY(i) / WALL_M));
  }
  flat.setAttribute('color', new Float32BufferAttribute(rgba, 4));
  flat.deleteAttribute('uv');
  flat.deleteAttribute('normal');
  if (flat !== g) g.dispose();
  return flat;
}
const band = (inner: number, outer: number): BufferGeometry => new RingGeometry(inner, outer, 56, 1).rotateX(-Math.PI / 2);
function chevron(z: number): BufferGeometry {
  const s = new Shape();
  s.moveTo(-0.62, -0.3);
  s.lineTo(0, 0.3);
  s.lineTo(0.62, -0.3);
  s.lineTo(0.62, 0.02);
  s.lineTo(0, 0.62);
  s.lineTo(-0.62, 0.02);
  s.closePath();
  return new ShapeGeometry(s).rotateX(-Math.PI / 2).translate(0, 0.004, z);
}
function merged(parts: BufferGeometry[]): BufferGeometry {
  const all = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return all;
}

/**
 * The marks on the ground: one draw call for the three starts and one for the checkpoint to run to, whose ring carries a low wall of light.
 * No lights, no shadows and no colliders. A frame allocates nothing: every matrix is made once.
 */
export class RunRings {
  readonly root = new Group();
  readonly starts: InstancedMesh;
  readonly goal: InstancedMesh;
  readonly #s: Services;
  readonly #startAt: Matrix4[] = [];
  readonly #goalAt = new Map<string, Matrix4[]>();
  /** The resting place of the goal ring, before the pulse. */
  #goalNow = new Matrix4();
  /** One bit for every start that is drawn. */
  #mask = 0;
  #shownCourse = '';
  #shownNext = -1;
  readonly #clock = new Float64Array(1);
  #gone = false;

  constructor(s: Services) {
    this.#s = s;
    const start = merged([tinted(band(1.3, RING_RADIUS_M), CRIMSON), tinted(band(1.18, 1.25), IVORY), tinted(chevron(0.5), CRIMSON), tinted(chevron(0), IVORY), tinted(chevron(-0.5), CRIMSON)]);
    const goal = merged([
      tinted(band(1.24, RING_RADIUS_M), CRIMSON), tinted(band(1.02, 1.2), GOLD), tinted(band(0.01, 1), CRIMSON, 0.22),
      tinted(new CylinderGeometry(RING_RADIUS_M, RING_RADIUS_M, WALL_M, 48, 1, true).translate(0, WALL_M / 2, 0), GOLD, 0.62, 0),
    ]);
    // forceSinglePass: three.js would otherwise draw the see-through wall twice, back and front.
    const material = (): MeshBasicMaterial => new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    this.starts = new InstancedMesh(start, material(), COURSES.length);
    this.goal = new InstancedMesh(goal, material(), 1);
    this.root.name = 'campus_running_club.rings';
    for (const mesh of [this.starts, this.goal]) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      // The marks lie hundreds of metres apart, so one box around them would say nothing. The distance decides instead.
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.count = 0;
      mesh.visible = false;
      this.root.add(mesh);
    }
    s.scene.add(this.root);
  }

  /** Draw calls that this module adds to a frame. */
  get drawCalls(): number { return this.#gone ? 0 : Number(this.starts.visible) + Number(this.goal.visible); }

  /** Along the slope of the ground, with the chevrons pointing from one place to another, and high enough that no bump covers a part of the ring. */
  #lay([x, z]: Spot, towards: Spot, lift: number): Matrix4 {
    const { world } = this.#s, g = world.ground(x, z), tilt = new Quaternion(), turn = new Quaternion().setFromAxisAngle(UP, Math.atan2(x - towards[0], z - towards[1]));
    let bump = 0;
    if (g) {
      const { normal: n } = g;
      tilt.setFromUnitVectors(UP, new Vector3(n.x, n.y, n.z).normalize());
      for (let i = 0; i < 16; i++) {
        const dx = Math.cos((i * Math.PI) / 8) * RING_RADIUS_M, dz = Math.sin((i * Math.PI) / 8) * RING_RADIUS_M, q = world.ground(x + dx, z + dz, g.y + 0.5);
        if (q) bump = Math.max(bump, q.y - g.y + (n.x * dx + n.z * dz) / n.y);
      }
    }
    return new Matrix4().compose(new Vector3(x, (g?.y ?? 0) + bump + lift, z), tilt.multiply(turn), new Vector3(1, 1, 1));
  }

  #far(at: Spot): boolean {
    const { x, z } = this.#s.camera.position, dx = at[0] - x, dz = at[1] - z;
    // Without Math.hypot, which makes numbers on the heap in every frame.
    return !(dx * dx + dz * dz <= CULL_M * CULL_M);
  }

  frame(dt: number, run: Readonly<Run> | null): void {
    if (this.#gone) return;
    this.#clock[0] = (this.#clock[0]! + (Number.isFinite(dt) ? Math.max(0, dt) : 0)) % PULSE_S;
    this.#drawStarts(run !== null);
    this.#drawGoal(run);
  }

  #drawStarts(running: boolean): void {
    let mask = 0;
    if (!running) for (let i = 0; i < COURSES.length; i++) if (!this.#far(COURSES[i]!.start)) mask |= 1 << i;
    if (mask === this.#mask) return;
    this.#mask = mask;
    if (this.#startAt.length === 0) for (const c of COURSES) this.#startAt.push(this.#lay(c.start, c.checkpoints[0]!.at, START_LIFT_M));
    let n = 0;
    for (let i = 0; i < COURSES.length; i++) if (mask & (1 << i)) this.starts.setMatrixAt(n++, this.#startAt[i]!);
    this.starts.count = n;
    this.starts.instanceMatrix.needsUpdate = true;
    this.starts.visible = n > 0;
  }

  /** Apart from #drawGoal, because the function inside would cost every frame an object, used or not. */
  #moveGoal({ id, start, checkpoints }: Course, next: number): void {
    let all = this.#goalAt.get(id);
    if (!all) this.#goalAt.set(id, (all = checkpoints.map((c, i) => this.#lay(c.at, checkpoints[i + 1]?.at ?? checkpoints[i - 1]?.at ?? start, GOAL_LIFT_M))));
    this.#shownCourse = id;
    this.#shownNext = next;
    this.#goalNow = all[next]!;
    this.goal.setMatrixAt(0, this.#goalNow);
    this.goal.count = 1;
  }

  #drawGoal(run: Readonly<Run> | null): void {
    const to = run?.course.checkpoints[run.next];
    if (!run || !to || this.#far(to.at)) { this.goal.visible = false; return; }
    if (this.#shownCourse !== run.course.id || this.#shownNext !== run.next) this.#moveGoal(run.course, run.next);
    // Only the wall of light has a height, so the pulse is a stretch of the upright axis. Written straight into the array, it makes no objects.
    const { array } = this.goal.instanceMatrix, { elements } = this.#goalNow, stretch = 1 + 0.14 * Math.sin((this.#clock[0]! / PULSE_S) * Math.PI * 2);
    for (let i = 4; i < 7; i++) array[i] = elements[i]! * stretch;
    this.goal.instanceMatrix.needsUpdate = true;
    this.goal.visible = true;
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.#s.scene.remove(this.root);
    for (const mesh of [this.starts, this.goal]) {
      mesh.visible = false;
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.root.clear();
  }
}
