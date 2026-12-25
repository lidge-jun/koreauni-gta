import { GATE_EXTRA_M } from './catalog.ts';
import type { SpeedTrap } from './catalog.ts';

/** No vehicle moves this far in one tick. Something that does was put down elsewhere. */
export const JUMP_M = 4;
/** A car on a bridge above or in a tunnel below does not pass the gate. */
export const GATE_HEIGHT_M = 4;

export const gateHalfWidth = (trap: Pick<SpeedTrap, 'roadWidth'>): number => (trap.roadWidth + GATE_EXTRA_M) / 2;

/** Both ends of the gate, from left to right as the camera watches. */
export function gateEnds({ at: [x, z], along: [tx, tz], roadWidth }: SpeedTrap): readonly [readonly [number, number], readonly [number, number]] {
  const half = gateHalfWidth({ roadWidth });
  return [[x + tz * half, z - tx * half], [x - tz * half, z + tx * half]];
}

/** Whether the step from a to b crosses the gate, in either direction. A step that only arrives on the line counts, one that leaves it does not. */
export function crossesGate({ at: [x, z], along: [tx, tz], roadWidth }: SpeedTrap, ax: number, az: number, bx: number, bz: number): boolean {
  const from = (ax - x) * tx + (az - z) * tz;
  const to = (bx - x) * tx + (bz - z) * tz;
  if (!((from < 0 && to >= 0) || (from > 0 && to <= 0))) return false;
  if (!(Math.hypot(bx - ax, bz - az) <= JUMP_M)) return false;
  const k = from / (from - to);
  const across = (ax + (bx - ax) * k - x) * -tz + (az + (bz - az) * k - z) * tx;
  return Math.abs(across) <= gateHalfWidth({ roadWidth });
}
