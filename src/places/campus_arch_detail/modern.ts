import {
  MIN_WALL_OFFSET,
  makeWallBoxMatrix,
  makeWorldBoxMatrix,
  pointInsideBuilding,
  roadClearanceAt,
  wallPoint,
} from './classify.ts';
import type { ClassifiedBuilding, InstanceRecord, WallSegment } from './classify.ts';
import type { WorldQuery } from '../../contracts/world.ts';

export interface ModernInstances {
  readonly louvers: InstanceRecord[];
  readonly brickTrim: InstanceRecord[];
  readonly canopyFrame: InstanceRecord[];
  readonly canopyGlass: InstanceRecord[];
  readonly parapetCap: InstanceRecord[];
  readonly mechBoxes: InstanceRecord[];
  readonly solarPanels: InstanceRecord[];
  readonly solarMounts: InstanceRecord[];
}

/** Engineering/IT/Science modern buildings that showcase rhythmic vertical brise-soleil louvers. */
const LOUVER_HIGHLIGHT_RE = /IT|공학|창의|국제|과학|융합|미래|로봇|산학|정보|R&D|의과|의학|법학|교육관|지구환경|식품/;

function pushWallBox(
  out: InstanceRecord[],
  b: ClassifiedBuilding,
  w: WallSegment,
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

function pushRoofBox(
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
  tiltXRad = 0,
): void {
  const centerY = vBottom + height * 0.5;
  out.push({
    matrix: makeWorldBoxMatrix(x, centerY, z, yawRad, sx, height, sz, tiltXRad),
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
 * Generates architectural details for red-brick & modern campus buildings
 * (정운오IT교양관, 공학관, 창의관, 국제관, 운초우선교육관, 교우회관, 생명과학관 등):
 * - Rhythmic vertical aluminum/stone brise-soleil facade louvers
 * - Brick/stone horizontal belt courses & corner trim strips
 * - 1F glass + steel entrance canopies with upward diagonal tension tie-rod struts
 * - Flat-roof parapet coping caps, louvered mechanical boxes, south-facing solar panel arrays, and roof guardrails
 */
export function buildModernDetails(
  buildings: readonly ClassifiedBuilding[],
  world: WorldQuery,
): ModernInstances {
  const louvers: InstanceRecord[] = [];
  const brickTrim: InstanceRecord[] = [];
  const canopyFrame: InstanceRecord[] = [];
  const canopyGlass: InstanceRecord[] = [];
  const parapetCap: InstanceRecord[] = [];
  const mechBoxes: InstanceRecord[] = [];
  const solarPanels: InstanceRecord[] = [];
  const solarMounts: InstanceRecord[] = [];

  for (const b of buildings) {
    if (b.idiom === 'gothic') continue;

    const front = b.frontWall;
    const isModern = b.idiom === 'modern';
    const isBrick = b.idiom === 'brick';
    const isLouverShowcase = isModern && LOUVER_HIGHLIGHT_RE.test(b.name ?? b.info.name ?? '');

    // Sort walls by length descending to pick primary facades for rhythmic louver fins
    const sortedWalls = [...b.walls].sort((a, c) => c.length - a.length);
    const louverWalls = new Set<WallSegment>();
    if (isModern && b.levels >= 2 && !b.known.open) {
      if (front.length >= 5.0) louverWalls.add(front);
      for (const w of sortedWalls) {
        if (louverWalls.size >= (isLouverShowcase ? 3 : 2)) break;
        if (w.length >= 6.5 && w.roadClearance >= 0.7) louverWalls.add(w);
      }
    }

    // 1. Vertical Aluminum / Stone Brise-Soleil Louvers
    for (const w of louverWalls) {
      const y0 = b.firstY + 0.16;
      const y1 = b.roofY - 0.16;
      const finH = y1 - y0;
      if (finH < 2.2) continue;

      const bayPitch = isLouverShowcase
        ? Math.max(1.5, Math.min(2.4, (b.known.bay ?? 3.0) * 0.65))
        : Math.max(2.2, Math.min(3.6, b.known.bay ?? 3.0));
      const usableLen = w.length - 1.2;
      if (usableLen < bayPitch) continue;

      const count = Math.min(26, Math.max(2, Math.floor(usableLen / bayPitch)));
      const step = usableLen / count;
      const finColor = b.known.metal ?? 0x8d979f;
      const finDepth = isLouverShowcase ? 0.28 : 0.22;
      const finWidth = isLouverShowcase ? 0.085 : 0.1;

      for (let i = 0; i <= count; i++) {
        const u = 0.6 + i * step;
        // Clean standoff wBack = 0.11m (outside flush cladding & window frames)
        pushWallBox(louvers, b, w, u, y0, finH, 0.11, finDepth, finWidth, finColor);
      }

      // Horizontal top/bottom louver header tie bar
      pushWallBox(louvers, b, w, w.length * 0.5, y1 - 0.08, 0.09, 0.12, finDepth * 0.85, usableLen + 0.15, finColor);
    }

    // 2. Red-brick & Stone Belt Courses + Corner Framing Strips
    for (const w of b.walls) {
      if (w.length < 2.4) continue;
      const span = w.length - 0.16;
      const midU = w.length * 0.5;

      // 1F-2F horizontal architectural belt course (clear of front canopy zone)
      const beltY = b.firstY + 0.12;
      if (beltY < b.roofY - 0.8 && (isBrick || b.levels >= 3)) {
        if (w === front && front.length >= 5.0) {
          const leftEnd = b.doorU - 2.8;
          const rightStart = b.doorU + 2.8;
          if (leftEnd > 0.6) {
            pushWallBox(brickTrim, b, w, leftEnd * 0.5, beltY, 0.14, 0.05, 0.09, leftEnd - 0.1, b.stoneColor);
          }
          if (w.length - rightStart > 0.6) {
            const rw = w.length - rightStart - 0.1;
            pushWallBox(
              brickTrim,
              b,
              w,
              rightStart + rw * 0.5,
              beltY,
              0.14,
              0.05,
              0.09,
              rw,
              b.stoneColor,
            );
          }
        } else {
          pushWallBox(brickTrim, b, w, midU, beltY, 0.14, 0.05, 0.09, span, b.stoneColor);
        }
      }

      // Rooftop Parapet Coping Caps (flat-roof modern & brick buildings)
      if (b.roofStyle === 'flat' && w.length >= 1.8) {
        pushWallBox(
          parapetCap,
          b,
          w,
          midU,
          b.parapetTopY + 0.06,
          0.09,
          0.055,
          0.22,
          w.length + 0.04,
          b.metalColor,
        );
      }
    }

    // Vertical stone corner pilaster strips on red-brick buildings
    if (isBrick) {
      for (const c of b.corners) {
        if (!c.convex || c.turnRad < 0.45) continue;
        if (c.prevWall.length < 2.4 || c.nextWall.length < 2.4) continue;
        const y0 = Math.max(c.groundY, b.baseY) + 0.1;
        const h = b.roofY - 0.25 - y0;
        if (h < 2.2) continue;
        pushWallBox(brickTrim, b, c.prevWall, 0.16, y0, h, 0.05, 0.085, 0.28, b.stoneColor);
        pushWallBox(brickTrim, b, c.nextWall, c.nextWall.length - 0.16, y0, h, 0.05, 0.085, 0.28, b.stoneColor);
      }
    }

    // 3. 1F Glass + Steel Entrance Canopy & Diagonal Tension Struts
    const firstFloorH = b.firstY - b.streetY;
    if (
      b.known.porch !== 'none' &&
      !b.known.open &&
      front.length >= 4.2 &&
      firstFloorH >= 2.95 &&
      b.frontRoadClearance >= 1.8
    ) {
      const canopyW = Math.min(5.2, Math.max(2.6, front.length * 0.34));
      const halfW = canopyW * 0.5;
      const uCenter = Math.max(halfW + 0.35, Math.min(front.length - halfW - 0.35, b.doorU));
      const canopyD = Math.min(1.85, Math.max(0.95, b.frontRoadClearance - 1.25));
      const canopyY = Math.min(b.firstY - 0.24, b.streetY + 3.4);

      const [tipX, , tipZ] = wallPoint(front, uCenter, canopyY, 0.06 + canopyD);
      const [tipLX, , tipLZ] = wallPoint(front, uCenter - halfW, canopyY, 0.06 + canopyD);
      const [tipRX, , tipRZ] = wallPoint(front, uCenter + halfW, canopyY, 0.06 + canopyD);

      if (
        canopyY >= b.streetY + 2.75 &&
        roadClearanceAt(world, tipX, tipZ) >= 0.65 &&
        roadClearanceAt(world, tipLX, tipLZ) >= 0.55 &&
        roadClearanceAt(world, tipRX, tipRZ) >= 0.55
      ) {
        const wBack = 0.06;
        // Front fascia beam
        pushWallBox(canopyFrame, b, front, uCenter, canopyY, 0.14, wBack + canopyD - 0.08, 0.1, canopyW, b.metalColor);
        // Back wall ledger beam
        pushWallBox(canopyFrame, b, front, uCenter, canopyY, 0.14, wBack, 0.08, canopyW, b.metalColor);
        // Side cantilever beams + center mullion
        for (const offset of [-halfW + 0.04, 0, halfW - 0.04]) {
          pushWallBox(canopyFrame, b, front, uCenter + offset, canopyY + 0.01, 0.11, wBack, canopyD, 0.08, b.metalColor);
        }
        // Tinted architectural glass roof pane
        pushWallBox(
          canopyGlass,
          b,
          front,
          uCenter,
          canopyY + 0.08,
          0.035,
          wBack + 0.06,
          canopyD - 0.12,
          canopyW - 0.16,
          0x9fc4d4,
        );

        // Two diagonal tension tie-rod support struts from outer canopy back up to wall anchors
        const rise = Math.min(1.05, Math.max(0.55, b.roofY - canopyY - 0.5));
        const run = canopyD * 0.82;
        const rodLen = Math.hypot(run, rise);
        // Local +Y is rod length, tilted backward toward wall (negative Z) by +atan2(run, rise) around X
        const tiltRad = -Math.atan2(run, rise);
        const rodMidY = canopyY + 0.12 + rise * 0.5;
        const rodMidOut = wBack + run * 0.5;
        for (const side of [-1, 1]) {
          const su = uCenter + side * (halfW - 0.28);
          const [rx, ry, rz] = wallPoint(front, su, rodMidY, rodMidOut);
          const mat = makeWallBoxMatrix(front, su, rodMidY, rodMidOut, 0.045, rodLen, 0.045, tiltRad);
          canopyFrame.push({
            matrix: mat,
            color: b.metalColor,
            buildingId: b.id,
            chunk: b.chunk,
            centerX: b.centerX,
            centerZ: b.centerZ,
            worldX: rx,
            worldY: ry,
            worldZ: rz,
            minY: canopyY + 0.1,
            maxY: canopyY + 0.12 + rise,
            wallOffset: wBack,
          });
        }
      }
    }

    // 4. Flat-Roof Architectural Equipment: Mechanical Louver Boxes, South-Facing Solar Panels & Safe Roof Guardrails
    if (b.roofStyle === 'flat' && !b.known.open) {
      const longWall = sortedWalls[0]!;
      const roofYaw = Math.atan2(longWall.nx, longWall.nz);

      // Compute roof bounding box for deterministic interior sampling
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const [px, pz] of b.ring) {
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minZ = Math.min(minZ, pz);
        maxZ = Math.max(maxZ, pz);
      }

      const placedMech: Array<readonly [number, number]> = [];

      // Mechanical room louver box (strictly inside roof polygon with >= 2.8m edge margin)
      if (b.known.plant !== false && b.info.area >= 160) {
        const mechW = Math.min(4.8, Math.max(2.6, Math.sqrt(b.info.area) * 0.16));
        const mechD = Math.min(3.4, Math.max(2.2, mechW * 0.72));
        const mechH = 2.25;
        const margin = Math.max(mechW, mechD) * 0.55 + 1.1;

        const candidates: Array<readonly [number, number]> = [
          [b.centerX, b.centerZ],
          [b.centerX + (maxX - minX) * 0.16, b.centerZ - (maxZ - minZ) * 0.12],
          [b.centerX - (maxX - minX) * 0.16, b.centerZ + (maxZ - minZ) * 0.12],
          [b.centerX - (maxX - minX) * 0.18, b.centerZ - (maxZ - minZ) * 0.16],
          [b.centerX + (maxX - minX) * 0.18, b.centerZ + (maxZ - minZ) * 0.16],
        ];
        const maxBoxes = b.info.area >= 950 ? 2 : 1;
        for (const [cx, cz] of candidates) {
          if (placedMech.length >= maxBoxes) break;
          if (!pointInsideBuilding(cx, cz, b.ring, b.holes, margin)) continue;
          if (placedMech.some(([mx, mz]) => Math.hypot(mx - cx, mz - cz) < mechW + 2.5)) continue;
          pushRoofBox(mechBoxes, b, cx, b.roofY, cz, roofYaw, mechW, mechH, mechD, 0xc3c9ce);
          // Cap trim on top of mechanical box
          pushRoofBox(parapetCap, b, cx, b.roofY + mechH, cz, roofYaw, mechW + 0.16, 0.12, mechD + 0.16, 0x5c6369);
          placedMech.push([cx, cz]);
        }
      }

      // South-facing angled rooftop solar panel arrays (tilted 26 deg toward +Z south)
      if (b.info.area >= 150) {
        const panelW = 1.95;
        const panelD = 1.15;
        const tiltRad = (26 * Math.PI) / 180;
        const stepX = 2.35;
        const stepZ = 2.45;
        const margin = 2.1;
        const maxPanels = Math.min(12, Math.max(2, Math.floor(b.info.area / 140)));
        let placedPanels = 0;

        for (let z = minZ + margin; z <= maxZ - margin && placedPanels < maxPanels; z += stepZ) {
          for (let x = minX + margin; x <= maxX - margin && placedPanels < maxPanels; x += stepX) {
            if (!pointInsideBuilding(x, z, b.ring, b.holes, margin)) continue;
            if (placedMech.some(([mx, mz]) => Math.hypot(mx - x, mz - z) < 4.2)) continue;

            // Angled photovoltaic panel facing south (+Z)
            pushRoofBox(solarPanels, b, x, b.roofY + 0.42, z, 0, panelW, 0.06, panelD, 0xffffff, tiltRad);
            // Galvanized steel support stanchions grounded on roof slab
            pushRoofBox(solarMounts, b, x - panelW * 0.34, b.roofY, z - 0.25, 0, 0.08, 0.62, 0.08, 0x8e959a);
            pushRoofBox(solarMounts, b, x + panelW * 0.34, b.roofY, z - 0.25, 0, 0.08, 0.62, 0.08, 0x8e959a);
            pushRoofBox(solarMounts, b, x - panelW * 0.34, b.roofY, z + 0.28, 0, 0.08, 0.26, 0.08, 0x8e959a);
            pushRoofBox(solarMounts, b, x + panelW * 0.34, b.roofY, z + 0.28, 0, 0.08, 0.26, 0.08, 0x8e959a);
            placedPanels++;
          }
        }
      }

      // Safe rooftop perimeter steel safety guardrail (strictly inset inside the roof parapet)
      for (const w of b.walls) {
        if (w.length < 4.5) continue;
        const inset = -0.32;
        const [mx, , mz] = wallPoint(w, w.length * 0.5, b.parapetTopY, inset);
        if (!pointInsideBuilding(mx, mz, b.ring, b.holes, 0.15)) continue;

        const railLen = w.length - 0.7;
        const railY = b.parapetTopY + 0.36;
        const [rx, ry, rz] = wallPoint(w, w.length * 0.5, railY, inset);
        solarMounts.push({
          matrix: makeWallBoxMatrix(w, w.length * 0.5, railY, inset, railLen, 0.045, 0.045),
          color: 0x9aa1a6,
          buildingId: b.id,
          chunk: b.chunk,
          centerX: b.centerX,
          centerZ: b.centerZ,
          worldX: rx,
          worldY: ry,
          worldZ: rz,
          minY: railY - 0.025,
          maxY: railY + 0.025,
        });
      }
    }
  }

  return {
    louvers,
    brickTrim,
    canopyFrame,
    canopyGlass,
    parapetCap,
    mechBoxes,
    solarPanels,
    solarMounts,
  };
}
