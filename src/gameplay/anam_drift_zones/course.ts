import { GATE_EXTRA_M, PYLON_OFFSET_M } from './catalog.ts';
import type { DriftZone } from './catalog.ts';

/** No vehicle moves this far in one tick. Something that does was put down elsewhere. */
export const JUMP_M = 4;
/** Metres of centreline on either side of the last place that are searched for the next one, so that a hairpin never jumps to its other leg. */
const REACH_M = 14;

export type GateEnd = 0 | 1;
export interface Gate {
  /** Middle of the gate, on the centreline. */
  readonly x: number;
  readonly z: number;
  /** Unit vector along the road, into the course. */
  readonly inX: number;
  readonly inZ: number;
  readonly half: number;
}
export interface PylonSpot { readonly x: number; readonly z: number; /** Radians about +y that turn its side to the road. */ readonly yaw: number }

export interface Course {
  readonly zone: DriftZone;
  /** Metres from the first point to every point. */
  readonly at: Float64Array;
  readonly length: number;
  readonly gates: readonly [Gate, Gate];
}

export function courseOf(zone: DriftZone): Course {
  const { points } = zone, at = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) at[i] = at[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  const gate = (a: DriftZone['points'][number], b: DriftZone['points'][number]): Gate => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x: a[0], z: a[1], inX: (b[0] - a[0]) / l, inZ: (b[1] - a[1]) / l, half: a[2] / 2 + GATE_EXTRA_M };
  };
  return { zone, at, length: at[at.length - 1]!, gates: [gate(points[0]!, points[1]!), gate(points[points.length - 1]!, points[points.length - 2]!)] };
}

/** Both pylons of a gate, just outside the kerbs. */
export function pylonsOf(gate: Gate): readonly [PylonSpot, PylonSpot] {
  const off = gate.half - GATE_EXTRA_M + PYLON_OFFSET_M, yaw = Math.atan2(gate.inX, gate.inZ);
  return [{ x: gate.x - gate.inZ * off, z: gate.z + gate.inX * off, yaw }, { x: gate.x + gate.inZ * off, z: gate.z - gate.inX * off, yaw }];
}

/** 1 when the step from a to b crosses the gate into the course, -1 when it leaves the course there, else 0. A step that only arrives on the line counts. */
export function crossing(g: Gate, ax: number, az: number, bx: number, bz: number): -1 | 0 | 1 {
  const from = (ax - g.x) * g.inX + (az - g.z) * g.inZ, to = (bx - g.x) * g.inX + (bz - g.z) * g.inZ;
  if (!((from < 0 && to >= 0) || (from > 0 && to <= 0))) return 0;
  const dx = bx - ax, dz = bz - az;
  if (!(dx * dx + dz * dz <= JUMP_M * JUMP_M)) return 0;
  const k = from / (from - to), across = (ax + dx * k - g.x) * -g.inZ + (az + dz * k - g.z) * g.inX;
  return Math.abs(across) <= g.half ? (to > from ? 1 : -1) : 0;
}

/** Follows a car along the centreline. It keeps numbers only, so a tick makes nothing new. */
export class Tracker {
  #course: Course | null = null;
  #segment = 0;
  /** Square of the distance to the nearest piece seen by this move. */
  #nearest = Infinity;
  /** Metres along the centreline from its first point. */
  along = 0;
  /** Metres from the centreline. */
  off = 0;
  /** Half of the road there, metres. */
  half = 0;

  begin(course: Course, end: GateEnd): void {
    this.#course = course;
    this.#segment = end === 0 ? 1 : course.at.length - 1;
    this.along = end === 0 ? 0 : course.length;
    this.off = 0;
    this.half = course.gates[end].half - GATE_EXTRA_M;
  }

  move(x: number, z: number): void {
    const course = this.#course;
    if (!course) return;
    const { at } = course, here = this.along, from = this.#segment;
    this.#nearest = Infinity;
    for (let i = from; i >= 1 && at[i]! >= here - REACH_M; i--) this.#look(course, i, x, z);
    for (let i = from + 1; i < at.length && at[i - 1]! <= here + REACH_M; i++) this.#look(course, i, x, z);
    this.off = Math.sqrt(this.#nearest);
    this.half = course.zone.points[this.#segment]![2] / 2;
  }

  #look({ at, zone: { points } }: Course, i: number, x: number, z: number): void {
    const a = points[i - 1]!, b = points[i]!, dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, k = q > 0 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / q)) : 0;
    const ex = x - a[0] - dx * k, ez = z - a[1] - dz * k, d = ex * ex + ez * ez;
    if (!(d < this.#nearest)) return;
    this.#nearest = d;
    this.#segment = i;
    this.along = at[i - 1]! + (at[i]! - at[i - 1]!) * k;
  }
}
