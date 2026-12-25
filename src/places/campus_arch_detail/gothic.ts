import {
  MIN_WALL_OFFSET,
  makeWallBoxMatrix,
  makeWorldBoxMatrix,
  roadClearanceAt,
  wallPoint,
} from './classify.ts';
import type { ClassifiedBuilding, InstanceRecord } from './classify.ts';
import type { WorldQuery } from '../../contracts/world.ts';

export interface GothicInstances {
  readonly quoins: InstanceRecord[];
  readonly corniceStringcourse: InstanceRecord[];
  readonly porchPilasters: InstanceRecord[];
  readonly battlements: InstanceRecord[];
  readonly ironAccents: InstanceRecord[];
}

function pushWallBox(
  out: InstanceRecord[],
  b: ClassifiedBuilding,
  w: ClassifiedBuilding['walls'][number],
  u: number,
  vBottom: number,
  height: number,
  wBack: number,
  depth: number,
  width: number,
  color?: number,
  tiltXRad = 0,
): void {
  const safeBack = Math.max(MIN_WALL_OFFSET, wBack);
  const centerY = vBottom + height * 0.5;
  const centerOut = safeBack + depth * 0.5;
  const [wx, wy, wz] = wallPoint(w, u, centerY, centerOut);
  const matrix = makeWallBoxMatrix(w, u, centerY, centerOut, width, height, depth, tiltXRad);
  out.push({
    matrix,
    color,
    buildingId: b.id,
    chunk: b.chunk,
    centerX: b.centerX,
    centerZ: b.centerZ,
    worldX: wx,
    worldY: wy,
    worldZ: wz,
    minY: vBottom,
    maxY: vBottom + height,
    wallOffset: safeBack,
  });
}

function pushWorldBox(
  out: InstanceRecord[],
  b: ClassifiedBuilding,
  x: number,
  vBottom: number,
  z: number,
  yawRad: number,
  sx: number,
  height: number,
  sz: number,
  color?: number,
): void {
  const centerY = vBottom + height * 0.5;
  out.push({
    matrix: makeWorldBoxMatrix(x, centerY, z, yawRad, sx, height, sz),
    color,
    buildingId: b.id,
    chunk: b.chunk,
    centerX: b.centerX,
    centerZ: b.centerZ,
    worldX: x,
    worldY: centerY,
    worldZ: z,
    minY: vBottom,
    maxY: vBottom + height,
  });
}

/**
 * Generates gothic stone architectural relief for Korea University granite gothic halls
 * (서관, 대강당, 우당교양관, 사범대학 본관, 동원글로벌리더십홀, 대학원 등):
 * - Alternating granite corner quoins
 * - Eaves cornices & inter-floor stone stringcourses
 * - Entrance gothic porch pilasters, pediment lintel & stone stair balustrades
 * - Rooftop battlements, parapet stone crown & corner pinnacles
 * - Wrought-iron entrance balustrade rails & gothic finial accents
 */
export function buildGothicDetails(
  buildings: readonly ClassifiedBuilding[],
  world: WorldQuery,
): GothicInstances {
  const quoins: InstanceRecord[] = [];
  const corniceStringcourse: InstanceRecord[] = [];
  const porchPilasters: InstanceRecord[] = [];
  const battlements: InstanceRecord[] = [];
  const ironAccents: InstanceRecord[] = [];

  for (const b of buildings) {
    if (b.idiom !== 'gothic') continue;

    const front = b.frontWall;
    const porchHalfW = Math.min(2.75, Math.max(1.8, front.length * 0.24));
    const hasEntranceSpace = front.length >= 4.4 && b.frontRoadClearance >= 1.6;

    // 1. Corner Quoins (alternating long/short granite blocks on convex exterior corners)
    const courseH = 0.46;
    const coursePitch = 0.52;
    for (const c of b.corners) {
      if (!c.convex || c.turnRad < 0.45) continue;
      if (c.prevWall.length < 2.2 || c.nextWall.length < 2.2) continue;

      const yStart = Math.max(c.groundY, b.baseY) + 0.08;
      const yEnd = b.roofY - 0.36;
      if (yEnd - yStart < 1.2) continue;

      const maxCourses = Math.min(36, Math.floor((yEnd - yStart) / coursePitch));
      for (let i = 0; i < maxCourses; i++) {
        const y0 = yStart + i * coursePitch;
        const longOnPrev = i % 2 === 0;
        const prevW = longOnPrev ? 0.62 : 0.34;
        const nextW = longOnPrev ? 0.34 : 0.62;
        const shade = longOnPrev ? 0xe4dfd3 : 0xd0c9bc;

        // Corner sits at u = 0 of prevWall and u = nextWall.length of nextWall.
        pushWallBox(quoins, b, c.prevWall, prevW * 0.5, y0, courseH, 0.055, 0.095, prevW, shade);
        pushWallBox(
          quoins,
          b,
          c.nextWall,
          c.nextWall.length - nextW * 0.5,
          y0,
          courseH,
          0.055,
          0.095,
          nextW,
          shade,
        );
      }

      // Corner turret pinnacle on battlemented / taller gothic buildings
      if (b.known.battlements || b.levels >= 3) {
        const yaw = Math.atan2(c.bisectorX, c.bisectorZ);
        const px = c.x - c.bisectorX * 0.24;
        const pz = c.z - c.bisectorZ * 0.24;
        const pBase = b.parapetTopY;
        pushWorldBox(battlements, b, px, pBase, pz, yaw, 0.52, 0.68, 0.52, 0xd8d2c6);
        pushWorldBox(battlements, b, px, pBase + 0.68, pz, yaw, 0.6, 0.14, 0.6, 0xe4dfd2);
        pushWorldBox(battlements, b, px, pBase + 0.82, pz, yaw, 0.3, 0.44, 0.3, 0xd4cec2);
        pushWorldBox(ironAccents, b, px, pBase + 1.26, pz, yaw, 0.06, 0.45, 0.06, 0x26292c);
      }
    }

    // 2. Eaves Cornice & Inter-floor Stringcourse Mouldings
    for (const w of b.walls) {
      if (w.length < 2.4) continue;
      const span = w.length - 0.16;
      const midU = w.length * 0.5;

      // Upper eaves cornice crown (cleanly above city's roofY-0.30..roofY-0.02 band)
      pushWallBox(corniceStringcourse, b, w, midU, b.roofY + 0.02, 0.16, 0.06, 0.18, span, 0xe5e0d4);
      // Sub-cornice drip moulding
      pushWallBox(corniceStringcourse, b, w, midU, b.roofY - 0.44, 0.09, 0.055, 0.11, span, 0xd6cfc2);

      // 1F-2F inter-floor stone stringcourse (split around front entrance porch zone)
      const scY = b.firstY + 0.18;
      if (scY < b.roofY - 0.9) {
        if (w === front && hasEntranceSpace) {
          const leftEnd = b.doorU - porchHalfW - 0.35;
          const rightStart = b.doorU + porchHalfW + 0.35;
          if (leftEnd > 0.6) {
            pushWallBox(corniceStringcourse, b, w, leftEnd * 0.5, scY, 0.15, 0.055, 0.11, leftEnd - 0.1, 0xdfd9cc);
          }
          if (w.length - rightStart > 0.6) {
            const rw = w.length - rightStart - 0.1;
            pushWallBox(
              corniceStringcourse,
              b,
              w,
              rightStart + rw * 0.5,
              scY,
              0.15,
              0.055,
              0.11,
              rw,
              0xdfd9cc,
            );
          }
        } else {
          pushWallBox(corniceStringcourse, b, w, midU, scY, 0.15, 0.055, 0.11, span, 0xdfd9cc);
        }
      }

      // Upper floor stringcourse on tall gothic halls (>= 4 floors)
      if (b.levels >= 4) {
        const upperScY = b.firstY + b.floorH * (b.levels - 2) + 0.16;
        if (upperScY < b.roofY - 0.8 && upperScY > scY + 1.5) {
          pushWallBox(corniceStringcourse, b, w, midU, upperScY, 0.13, 0.05, 0.095, span, 0xd8d1c4);
        }
      }

      // 4. Rooftop Battlements / Stone Parapet Crown
      if (w.length >= 3.0) {
        if (b.known.battlements) {
          // Decorative parapet frieze coping band below existing merlons (zero overlap with city's merlons)
          pushWallBox(battlements, b, w, midU, b.parapetTopY - 0.12, 0.11, 0.06, 0.12, span, 0xd9d3c6);
        } else if (b.roofStyle === 'flat' || w === front || w.length >= 8.0) {
          // Full crenelated stone merlons + coping caps along parapet crown
          const merlonStep = 1.85;
          const count = Math.max(2, Math.floor((w.length - 0.8) / merlonStep));
          const pitch = (w.length - 0.8) / count;
          const merlonW = Math.min(0.95, pitch * 0.52);
          for (let i = 0; i < count; i++) {
            const u = 0.4 + (i + 0.5) * pitch;
            pushWallBox(battlements, b, w, u, b.parapetTopY, 0.54, 0.045, 0.22, merlonW, 0xcac3b6);
            pushWallBox(
              battlements,
              b,
              w,
              u,
              b.parapetTopY + 0.54,
              0.1,
              0.045,
              0.28,
              merlonW + 0.1,
              0xe2dcd0,
            );
          }
        }
      }
    }

    // 3. Entrance Gothic Porch/Arch Pilasters & Stone Stair Balustrades
    if (hasEntranceSpace) {
      const pilasterH = Math.min(3.65, Math.max(2.7, b.firstY - b.streetY - 0.2));
      const leftU = Math.max(0.45, b.doorU - porchHalfW);
      const rightU = Math.min(front.length - 0.45, b.doorU + porchHalfW);
      const spanW = rightU - leftU;

      if (spanW >= 2.2) {
        const [lx, , lz] = wallPoint(front, leftU, 0, 0.35);
        const [rx, , rz] = wallPoint(front, rightU, 0, 0.35);
        const safeLeft = roadClearanceAt(world, lx, lz) >= 0.9;
        const safeRight = roadClearanceAt(world, rx, rz) >= 0.9;

        if (safeLeft && safeRight) {
          for (const pu of [leftU, rightU]) {
            // Plinth base seated into ground
            pushWallBox(porchPilasters, b, front, pu, b.streetY - 0.1, 0.52, 0.055, 0.28, 0.5, 0xcbc4b6);
            // Main gothic stone pilaster shaft
            pushWallBox(
              porchPilasters,
              b,
              front,
              pu,
              b.streetY + 0.42,
              pilasterH - 0.64,
              0.06,
              0.22,
              0.38,
              0xdad4c8,
            );
            // Molded stone capital
            pushWallBox(
              porchPilasters,
              b,
              front,
              pu,
              b.streetY + pilasterH - 0.22,
              0.24,
              0.055,
              0.3,
              0.52,
              0xe6e1d5,
            );
          }

          // Entrance gothic lintel architrave + stepped pediment crown
          const lintelY = b.streetY + pilasterH + 0.02;
          pushWallBox(porchPilasters, b, front, b.doorU, lintelY, 0.24, 0.06, 0.28, spanW + 0.62, 0xe4dfd3);
          pushWallBox(
            porchPilasters,
            b,
            front,
            b.doorU,
            lintelY + 0.24,
            0.16,
            0.06,
            0.22,
            spanW * 0.72,
            0xdcd6c9,
          );
          // Central gothic crest finial
          pushWallBox(ironAccents, b, front, b.doorU, lintelY + 0.4, 0.48, 0.12, 0.08, 0.08, 0x26292c);

          // Low stone stair balustrades + wrought iron handrails flanking entrance threshold
          const balOut = Math.min(1.05, b.frontRoadClearance - 1.3);
          if (balOut >= 0.65) {
            const [blx, , blz] = wallPoint(front, leftU, 0, balOut + 0.2);
            const [brx, , brz] = wallPoint(front, rightU, 0, balOut + 0.2);
            if (roadClearanceAt(world, blx, blz) >= 0.8 && roadClearanceAt(world, brx, brz) >= 0.8) {
              for (const pu of [leftU - 0.12, rightU + 0.12]) {
                // Stone cheek wall curb
                pushWallBox(
                  porchPilasters,
                  b,
                  front,
                  pu,
                  b.streetY - 0.12,
                  0.68,
                  0.14,
                  balOut,
                  0.26,
                  0xd5cfc2,
                );
                // Front granite newel post
                pushWallBox(
                  porchPilasters,
                  b,
                  front,
                  pu,
                  b.streetY - 0.12,
                  0.92,
                  0.14 + balOut - 0.18,
                  0.32,
                  0.34,
                  0xe2ddd0,
                );
                // Wrought-iron top handrail bar
                pushWallBox(
                  ironAccents,
                  b,
                  front,
                  pu,
                  b.streetY + 0.86,
                  0.055,
                  0.14,
                  balOut,
                  0.06,
                  0x26292c,
                );
              }
            }
          }
        }
      }
    }
  }

  return {
    quoins,
    corniceStringcourse,
    porchPilasters,
    battlements,
    ironAccents,
  };
}
