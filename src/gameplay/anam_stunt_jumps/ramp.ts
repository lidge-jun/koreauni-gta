import type { WorldQuery } from '../../contracts/world.ts';
import { EASE_M, ENTRY_DEG, LAUNCH_DEG, LIP_M, RAIL_HEIGHT_M, RAIL_WIDTH_M, RAMP_LENGTH_M, RAMP_WIDTH_M } from './catalog.ts';
import type { StuntJump } from './catalog.ts';

const RAD = Math.PI / 180, SLOW = Math.tan(ENTRY_DEG * RAD), STEEP = Math.tan(LAUNCH_DEG * RAD);
/** Metres over which the deck changes from the ground below its front edge to a level beam. */
const BLEND_M = 2.5;
/** How far the walls reach into the ground, so that no gap shows or catches a wheel on a slope. */
export const FOOT_M = 0.35;
/** Rails rise out of the deck between these two places. */
export const RAIL_FROM_M = 0.6;
export const RAIL_FULL_M = 1.6;

/** Height of the deck above the ground line, metres from the front edge. */
export const profile = (s: number): number => LIP_M + (s < EASE_M ? SLOW * s + ((STEEP - SLOW) * s * s) / (2 * EASE_M) : ((SLOW + STEEP) * EASE_M) / 2 + STEEP * (s - EASE_M));
export const railHeight = (s: number): number => RAIL_HEIGHT_M * Math.min(1, Math.max(0, (s - RAIL_FROM_M) / (RAIL_FULL_M - RAIL_FROM_M)));

/** A ramp on its ground. s runs along the jump from the front edge, r to the right of it, both in metres. */
export interface Ramp {
  readonly jump: StuntJump;
  /** Unit vector of the jump on the ground plane. */
  readonly dx: number;
  readonly dz: number;
  /** Middle of the front edge. */
  readonly entryX: number;
  readonly entryZ: number;
  readonly yaw: number;
  /** Ground below the middle of the front edge, and the origin of the model and the collider. */
  readonly baseY: number;
  readonly lipY: number;
  ground(s: number, r: number): number;
  deck(s: number, r: number): number;
}

export function rampOf(world: Pick<WorldQuery, 'terrainHeight'>, jump: StuntJump): Ramp {
  const a = jump.headingDeg * RAD, dx = Math.sin(a), dz = -Math.cos(a), entryX = jump.x - (dx * RAMP_LENGTH_M) / 2, entryZ = jump.z - (dz * RAMP_LENGTH_M) / 2;
  const ground = (s: number, r: number): number => world.terrainHeight(entryX + dx * s - dz * r, entryZ + dz * s + dx * r);
  const half = RAMP_WIDTH_M / 2, front = (ground(0, -half) + ground(0, 0) + ground(0, half)) / 3, grade = (ground(RAMP_LENGTH_M, 0) - ground(0, 0)) / RAMP_LENGTH_M;
  const deck = (s: number, r: number): number => {
    const t = Math.min(1, s / BLEND_M), k = t * t * (3 - 2 * t);
    return (1 - k) * ground(s, r) + k * (front + grade * s) + profile(s);
  };
  return { jump, dx, dz, entryX, entryZ, yaw: -a, baseY: ground(0, 0), lipY: deck(RAMP_LENGTH_M, 0), ground, deck };
}

/** Places along the deck at which the collider has corners. */
const ROWS = 24;
const COLUMNS = 4;

/** Closed solid of deck, walls and rails about (entryX, baseY, entryZ), for a static triangle mesh. */
export function colliderOf(ramp: Ramp): { vertices: Float32Array; indices: Uint32Array } {
  const { dx, dz, baseY } = ramp, vertices: number[] = [], indices: number[] = [], half = RAMP_WIDTH_M / 2;
  const at = (s: number, r: number, y: number): number => vertices.push(dx * s - dz * r, y - baseY, dz * s + dx * r) / 3 - 1;
  const quad = (a: number, b: number, c: number, d: number): void => { indices.push(a, b, c, a, c, d); };
  const deck: number[][] = [], foot: number[][] = [];
  for (let i = 0; i <= ROWS; i++) {
    const s = (RAMP_LENGTH_M * i) / ROWS, top: number[] = [], low: number[] = [];
    for (let j = 0; j <= COLUMNS; j++) {
      const r = RAMP_WIDTH_M * (j / COLUMNS - 0.5);
      top.push(at(s, r, ramp.deck(s, r)));
      low.push(at(s, r, ramp.ground(s, r) - FOOT_M));
    }
    deck.push(top);
    foot.push(low);
  }
  for (let i = 0; i < ROWS; i++) {
    const a = deck[i]!, b = deck[i + 1]!, c = foot[i]!, d = foot[i + 1]!;
    for (let j = 0; j < COLUMNS; j++) { quad(a[j]!, a[j + 1]!, b[j + 1]!, b[j]!); quad(c[j + 1]!, c[j]!, d[j]!, d[j + 1]!); }
    quad(c[0]!, a[0]!, b[0]!, d[0]!);
    quad(a[COLUMNS]!, c[COLUMNS]!, d[COLUMNS]!, b[COLUMNS]!);
  }
  for (let j = 0; j < COLUMNS; j++) {
    quad(foot[0]![j]!, foot[0]![j + 1]!, deck[0]![j + 1]!, deck[0]![j]!);
    quad(foot[ROWS]![j + 1]!, foot[ROWS]![j]!, deck[ROWS]![j]!, deck[ROWS]![j + 1]!);
  }
  for (const side of [-1, 1]) {
    let last: [number, number, number, number] | null = null;
    for (const s of [RAIL_FROM_M, RAIL_FULL_M, 3, 4.4, 5.8, RAMP_LENGTH_M]) {
      const inner = side * half, outer = side * (half + RAIL_WIDTH_M), y = ramp.deck(s, inner), top = y + Math.max(0.001, railHeight(s)), low = ramp.ground(s, outer) - FOOT_M;
      const now: [number, number, number, number] = [at(s, inner, y - 0.02), at(s, inner, top), at(s, outer, top), at(s, outer, low)];
      if (last) for (let k = 0; k < 3; k++) { if (side > 0) quad(last[k]!, now[k]!, now[k + 1]!, last[k + 1]!); else quad(last[k + 1]!, now[k + 1]!, now[k]!, last[k]!); }
      if (last === null || s === RAMP_LENGTH_M) { if ((last === null) === side > 0) quad(now[0], now[1], now[2], now[3]); else quad(now[3], now[2], now[1], now[0]); }
      last = now;
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}
