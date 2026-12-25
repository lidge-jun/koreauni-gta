import {
  MIN_WALL_OFFSET,
  makeWallBoxMatrix,
  wallPoint,
} from './classify.ts';
import type { ClassifiedBuilding, InstanceRecord } from './classify.ts';

export interface LightingInstances {
  readonly sconceBodies: InstanceRecord[];
  readonly sconceGlobes: InstanceRecord[];
  readonly uplightWashes: InstanceRecord[];
}

/** Dusk start (18:00), evening midpoint (18:30), full night (19:00), dawn midpoint (06:00), dawn end (06:30). */
export const NIGHT_RAMP_START_MIN = 18 * 60; // 18:00
export const NIGHT_ON_MID_MIN = 18 * 60 + 30; // 18:30
export const NIGHT_FULL_START_MIN = 19 * 60; // 19:00
export const NIGHT_FULL_END_MIN = 5 * 60 + 30; // 05:30
export const NIGHT_OFF_MID_MIN = 6 * 60; // 06:00
export const NIGHT_RAMP_END_MIN = 6 * 60 + 30; // 06:30

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes architectural night lighting intensity (0..1) from world clock minutes and environment.night.
 * Smoothly fades in across 18:00..19:00 (active at 18:30) and fades out across 05:30..06:30 (off after 06:30).
 */
export function computeArchNightFactor(clockMinutes: number, envNight = 0): number {
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  let clockFactor = 0;
  if (m >= NIGHT_FULL_START_MIN || m <= NIGHT_FULL_END_MIN) {
    clockFactor = 1;
  } else if (m >= NIGHT_RAMP_START_MIN && m < NIGHT_FULL_START_MIN) {
    clockFactor = smoothstep01(NIGHT_RAMP_START_MIN, NIGHT_FULL_START_MIN, m);
  } else if (m > NIGHT_FULL_END_MIN && m <= NIGHT_RAMP_END_MIN) {
    clockFactor = 1 - smoothstep01(NIGHT_FULL_END_MIN, NIGHT_RAMP_END_MIN, m);
  }
  const envClamped = Number.isFinite(envNight) ? Math.max(0, Math.min(1, envNight)) : 0;
  return Math.max(clockFactor, envClamped);
}

/**
 * Generates zero-PointLight architectural night illumination for Korea University campus buildings:
 * - Warm-white entrance wall sconces (iron housing + shared emissive glass globe)
 * - Soft upward-fading architectural uplight glow planes washing stone corners & main facades
 */
export function buildNightLighting(buildings: readonly ClassifiedBuilding[]): LightingInstances {
  const sconceBodies: InstanceRecord[] = [];
  const sconceGlobes: InstanceRecord[] = [];
  const uplightWashes: InstanceRecord[] = [];

  for (const b of buildings) {
    const front = b.frontWall;

    // 1. Entrance Warm-White Wall Sconces flanking the main doorway
    if (front.length >= 3.2 && b.known.porch !== 'none') {
      const flankHalf = Math.min(2.35, Math.max(1.2, front.length * 0.18));
      const sconceY = Math.min(b.firstY - 0.65, b.streetY + 2.38);
      if (sconceY > b.streetY + 1.5) {
        const wBack = Math.max(MIN_WALL_OFFSET, 0.06);
        for (const side of [-1, 1]) {
          const u = b.doorU + side * flankHalf;
          if (u < 0.35 || u > front.length - 0.35) continue;

          // Wall bracket backplate + top hood
          const [bx, by, bz] = wallPoint(front, u, sconceY + 0.17, wBack + 0.08);
          sconceBodies.push({
            matrix: makeWallBoxMatrix(front, u, sconceY + 0.17, wBack + 0.08, 0.22, 0.06, 0.18),
            color: 0x242628,
            buildingId: b.id,
            chunk: b.chunk,
            centerX: b.centerX,
            centerZ: b.centerZ,
            worldX: bx,
            worldY: by,
            worldZ: bz,
            minY: sconceY + 0.14,
            maxY: sconceY + 0.2,
            wallOffset: wBack,
          });
          const [px, py, pz] = wallPoint(front, u, sconceY, wBack + 0.025);
          sconceBodies.push({
            matrix: makeWallBoxMatrix(front, u, sconceY, wBack + 0.025, 0.12, 0.36, 0.05),
            color: 0x242628,
            buildingId: b.id,
            chunk: b.chunk,
            centerX: b.centerX,
            centerZ: b.centerZ,
            worldX: px,
            worldY: py,
            worldZ: pz,
            minY: sconceY - 0.18,
            maxY: sconceY + 0.18,
            wallOffset: wBack,
          });

          // Warm-white emissive glass lantern globe
          const globeOffset = wBack + 0.05;
          const [gx, gy, gz] = wallPoint(front, u, sconceY, globeOffset + 0.065);
          sconceGlobes.push({
            matrix: makeWallBoxMatrix(front, u, sconceY, globeOffset + 0.065, 0.14, 0.26, 0.13),
            color: 0xffe8c2,
            buildingId: b.id,
            chunk: b.chunk,
            centerX: b.centerX,
            centerZ: b.centerZ,
            worldX: gx,
            worldY: gy,
            worldZ: gz,
            minY: sconceY - 0.13,
            maxY: sconceY + 0.13,
            wallOffset: globeOffset,
          });
        }
      }
    }

    // 2. Soft Architectural Uplight Wash Planes (gothic halls + major named campus halls)
    const wallH = b.roofY - b.streetY;
    if (wallH < 3.5) continue;

    const isGothic = b.idiom === 'gothic';
    const washOffset = Math.max(MIN_WALL_OFFSET, 0.11);
    const washH = Math.min(isGothic ? 8.5 : 6.2, wallH * 0.78);
    const washW = isGothic ? 2.6 : 2.2;

    if (isGothic) {
      // Gothic granite halls get warm golden uplighting along their front piers & prominent corners
      const frontSpots = Math.min(6, Math.max(2, Math.floor(front.length / 7)));
      for (let i = 0; i < frontSpots; i++) {
        const t = (i + 0.5) / frontSpots;
        const u = Math.max(1.2, Math.min(front.length - 1.2, front.length * t));
        const baseY = b.streetY + 0.25;
        const centerY = baseY + washH * 0.5;
        const [ux, uy, uz] = wallPoint(front, u, centerY, washOffset);
        uplightWashes.push({
          matrix: makeWallBoxMatrix(front, u, centerY, washOffset, washW, washH, 1),
          color: 0xffd592,
          buildingId: b.id,
          chunk: b.chunk,
          centerX: b.centerX,
          centerZ: b.centerZ,
          worldX: ux,
          worldY: uy,
          worldZ: uz,
          minY: baseY,
          maxY: baseY + washH,
          wallOffset: washOffset,
        });
      }

      // Secondary major facades of gothic halls also get corner uplight accents
      for (const w of b.walls) {
        if (w === front || w.length < 9.0) continue;
        for (const u of [1.8, w.length - 1.8]) {
          const baseY = Math.max(w.lowY, b.streetY - 1.0) + 0.25;
          const h = Math.min(washH, b.roofY - baseY - 0.3);
          if (h < 2.2) continue;
          const centerY = baseY + h * 0.5;
          const [ux, uy, uz] = wallPoint(w, u, centerY, washOffset);
          uplightWashes.push({
            matrix: makeWallBoxMatrix(w, u, centerY, washOffset, washW * 0.85, h, 1),
            color: 0xffd592,
            buildingId: b.id,
            chunk: b.chunk,
            centerX: b.centerX,
            centerZ: b.centerZ,
            worldX: ux,
            worldY: uy,
            worldZ: uz,
            minY: baseY,
            maxY: baseY + h,
            wallOffset: washOffset,
          });
        }
      }
    } else if (front.length >= 6.0 && (b.name !== null || b.levels >= 4)) {
      // Named / multi-storey modern & brick halls get clean front entrance flank uplights
      const offsets =
        front.length >= 16
          ? [front.length * 0.2, b.doorU - 2.6, b.doorU + 2.6, front.length * 0.8]
          : [b.doorU - 2.4, b.doorU + 2.4];

      for (const rawU of offsets) {
        if (rawU < 1.0 || rawU > front.length - 1.0) continue;
        const baseY = b.streetY + 0.25;
        const centerY = baseY + washH * 0.5;
        const [ux, uy, uz] = wallPoint(front, rawU, centerY, washOffset);
        uplightWashes.push({
          matrix: makeWallBoxMatrix(front, rawU, centerY, washOffset, washW, washH, 1),
          color: 0xffe2b4,
          buildingId: b.id,
          chunk: b.chunk,
          centerX: b.centerX,
          centerZ: b.centerZ,
          worldX: ux,
          worldY: uy,
          worldZ: uz,
          minY: baseY,
          maxY: baseY + washH,
          wallOffset: washOffset,
        });
      }
    }
  }

  return {
    sconceBodies,
    sconceGlobes,
    uplightWashes,
  };
}
