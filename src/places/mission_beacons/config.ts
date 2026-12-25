import type { Vec3 } from '../../contracts/math.ts';

export const MODULE_NAME = 'mission_beacons';

/** Korea University Crimson (#8b0029) & Ivory Gold (#f2d29b) palette. */
export const KU_CRIMSON_HEX = '#8b0029';
export const IVORY_GOLD_HEX = '#f2d29b';
export const KU_CRIMSON_RGB: readonly [number, number, number] = [0x8b / 255, 0x00 / 255, 0x29 / 255];
export const IVORY_GOLD_RGB: readonly [number, number, number] = [0xf2 / 255, 0xd2 / 255, 0x9b / 255];

/** Strict rendering & instance budgets. */
export const MAX_DRAW_CALLS = 3;
export const MAX_OBJECTIVE_BEACONS = 8;
export const MAX_ROUTE_CHEVRONS = 6;

/** Grounded dual pulse ring dimensions (metres). */
export const RING_LIFT_M = 0.08;
export const RING_DIAMETER_M = 4.6;

/** Translucent vertical light shaft dimensions (metres). */
export const SHAFT_HEIGHT_M = 18;
export const SHAFT_BOTTOM_RADIUS_M = 0.72;
export const SHAFT_TOP_RADIUS_M = 0.28;

/** Proximity fade range (metres): full visibility >= 8m, smoothly fades to 0 by 2m. */
export const PROXIMITY_FADE_START_M = 8;
export const PROXIMITY_FADE_END_M = 2;

/** Route chevron placement window ahead of player along s.hud.route (metres). */
export const CHEVRON_MIN_DIST_M = 8;
export const CHEVRON_MAX_DIST_M = 45;
export const CHEVRON_LIFT_M = 0.08;
export const CHEVRON_SPACING_M = (CHEVRON_MAX_DIST_M - CHEVRON_MIN_DIST_M) / (MAX_ROUTE_CHEVRONS - 1);

/** Cubic Hermite smoothstep clamped to [0, 1]. */
export function smoothstep01(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Smooth proximity fade factor for beacon rings and vertical light shafts.
 * - distance >= 8m: 1.0 (full restrained visibility)
 * - 2m < distance < 8m: smooth fade-out so close-up view is never obstructed
 * - distance <= 2m: 0.0
 */
export function computeProximityFade(distanceM: number): number {
  if (!Number.isFinite(distanceM)) return 1;
  return smoothstep01(PROXIMITY_FADE_END_M, PROXIMITY_FADE_START_M, distanceM);
}

/**
 * Samples up to `maxCount` (default 6) ground-hugging chevron positions along `route`
 * in the [8m, 45m] interval ahead of `(playerX, playerZ)`.
 *
 * Writes directly into pre-allocated caller Float32Arrays (zero heap allocation).
 * Returns the number of valid chevron instances written (0..maxCount).
 */
export function sampleRouteChevrons(
  route: readonly Vec3[] | null,
  playerX: number,
  playerZ: number,
  outX: Float32Array,
  outZ: Float32Array,
  outTx: Float32Array,
  outTz: Float32Array,
  outArcDist: Float32Array,
  outPhase: Float32Array,
  outAlpha: Float32Array,
  maxCount = MAX_ROUTE_CHEVRONS,
): number {
  if (!route || route.length < 2 || maxCount <= 0) return 0;

  // 1. Project player onto the nearest route segment.
  let bestSeg = -1;
  let bestT = 0;
  let bestDistSq = Infinity;
  const lastSeg = route.length - 1;

  for (let i = 0; i < lastSeg; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (!Number.isFinite(lenSq) || lenSq < 1e-8) continue;

    let t = ((playerX - a.x) * dx + (playerZ - a.z) * dz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;

    const cx = a.x + dx * t;
    const cz = a.z + dz * t;
    const ex = cx - playerX;
    const ez = cz - playerZ;
    const dSq = ex * ex + ez * ez;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestSeg = i;
      bestT = t;
    }
  }

  if (bestSeg < 0) return 0;

  // 2. Walk forward along route segments from (bestSeg, bestT) and emit samples in [8m, 45m].
  const limit = Math.min(maxCount, outX.length);
  const spacing = limit > 1 ? (CHEVRON_MAX_DIST_M - CHEVRON_MIN_DIST_M) / (limit - 1) : 0;

  let outCount = 0;
  let seg = bestSeg;
  let segOffsetFrac = bestT;
  let walked = 0;

  while (seg < lastSeg && outCount < limit) {
    const a = route[seg]!;
    const b = route[seg + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz);

    if (!Number.isFinite(segLen) || segLen < 1e-5) {
      seg++;
      segOffsetFrac = 0;
      continue;
    }

    const startX = a.x + dx * segOffsetFrac;
    const startZ = a.z + dz * segOffsetFrac;
    const remLen = segLen * (1 - segOffsetFrac);
    const segEndArc = walked + remLen;
    const invLen = 1 / segLen;
    const tx = dx * invLen;
    const tz = dz * invLen;

    while (outCount < limit) {
      const targetArc = CHEVRON_MIN_DIST_M + outCount * spacing;
      if (targetArc > CHEVRON_MAX_DIST_M + 1e-5) {
        return outCount;
      }
      if (targetArc > segEndArc + 1e-5) {
        break;
      }

      const alongRem = Math.max(0, Math.min(remLen, targetArc - walked));
      outX[outCount] = startX + tx * alongRem;
      outZ[outCount] = startZ + tz * alongRem;
      outTx[outCount] = tx;
      outTz[outCount] = tz;
      outArcDist[outCount] = targetArc;
      outPhase[outCount] = outCount / limit;

      // Soft envelope at the far edge so the furthest chevron glides in smoothly.
      const nearEnv = smoothstep01(CHEVRON_MIN_DIST_M - 2, CHEVRON_MIN_DIST_M + 2, targetArc);
      const farEnv = 1 - 0.35 * smoothstep01(CHEVRON_MAX_DIST_M - 10, CHEVRON_MAX_DIST_M, targetArc);
      outAlpha[outCount] = nearEnv * farEnv;
      outCount++;
    }

    walked = segEndArc;
    seg++;
    segOffsetFrac = 0;
  }

  return outCount;
}
