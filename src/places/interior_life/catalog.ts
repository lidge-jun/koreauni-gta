/**
 * Authoritative interior spatial catalog for `interior_life`.
 *
 * Every interior zone and prop placement is derived directly from the real
 * generated floor polygons, ceiling heights, door positions, and walk paths of:
 *   - anam_interiors (shop_waffle, shop_bunsik, shop_cu)
 *   - beophu_district (beophu_cafe, beophu_diner)
 *   - anam_front_district (chamsari_karaoke, anam_bakery)
 *   - hospital_district (atrium, pharmacies)
 *   - posco_lib (central_library)
 *   - piville (piville cafe)
 *   - hana_sci (science_library, hana_square lounge & cafe)
 *
 * Spatial safety invariants (verified by unit tests):
 *   - Every prop footprint lies strictly inside its room's indoor floor polygon.
 *   - Every prop's [minY, maxY] sits strictly inside [floorY, ceilingY - 0.04].
 *   - Every prop keeps >= 1.8m clearance from doorways and walking corridors.
 *   - Every signage board's front normal points into the room toward the player.
 */
import { site as shopBunsik } from '../anam_interiors/generated/shop_bunsik.ts';
import { site as shopCu } from '../anam_interiors/generated/shop_cu.ts';
import { site as shopWaffle } from '../anam_interiors/generated/shop_waffle.ts';
import { site as anamBakery } from '../anam_front_district/generated/anam_bakery.ts';
import { site as chamsariKaraoke } from '../anam_front_district/generated/chamsari_karaoke.ts';
import { HOUSES as beophuHouses } from '../beophu_district/generated/houses.ts';
import { SITES as hospitalSites } from '../hospital_district/generated/district.ts';
import { site as hanaSquare } from '../hana_sci/generated/hana_square.ts';
import { site as scienceLibrary } from '../hana_sci/generated/science_library.ts';
import { site as pivilleSite } from '../piville/generated/piville.ts';
import { site as centralLibrary } from '../posco_lib/generated/central_library.ts';

/** Activation distance in metres: hidden (0 draw calls) outside this range. */
export const ACTIVATION_RADIUS = 28;

/** Minimum preserved clearance from doors and indoor walking corridors (metres). */
export const MIN_PASSAGE_CLEARANCE = 1.8;

/** Hard ceiling for total GPU draw calls across this entire module. */
export const MAX_DRAW_CALLS = 8;

export type InteriorCategory =
  | 'cafe'
  | 'diner'
  | 'convenience'
  | 'karaoke'
  | 'bakery'
  | 'hospital'
  | 'pharmacy'
  | 'library';

export type StaticBoardId =
  | 'cafe_menu'
  | 'diner_menu'
  | 'diner_poster'
  | 'cu_promo'
  | 'karaoke_price'
  | 'bakery_board'
  | 'pharmacy_guide'
  | 'library_seats';

export type PropKind =
  | 'board'
  | 'frame'
  | 'glow'
  | 'glass'
  | 'hospital_queue'
  | 'mirrorball'
  | 'karaoke_neon';

export type Point2 = readonly [number, number];
export type Ring2 = readonly Point2[];

export interface InteriorPropSpec {
  readonly id: string;
  readonly zoneId: string;
  readonly kind: PropKind;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  /** World Y-rotation in radians such that local +Z matches (normalX, normalZ). */
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly normalX: number;
  readonly normalZ: number;
  readonly floorY: number;
  readonly ceilingY: number;
  readonly minY: number;
  readonly maxY: number;
  /** Optional static atlas board key when kind === 'board'. */
  readonly boardId?: StaticBoardId;
  /** Albedo / frame hex colour. */
  readonly colorHex: number;
  /** Emissive hex colour (used for boards, glow bars, and neon accents). */
  readonly emissiveHex: number;
  /** Emissive strength multiplier (0 = matte non-emissive). */
  readonly emissivePower: number;
  /** True for ceiling-mounted items well above headroom (>= floorY + 2.0m). */
  readonly overhead?: boolean;
}

export interface InteriorZoneSpec {
  readonly id: string;
  readonly label: string;
  readonly category: InteriorCategory;
  readonly sourcePlaceId: string;
  /** World-space activation center [x, y, z] inside the room. */
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
  readonly floorY: number;
  readonly ceilingY: number;
  /** Indoor floor polygon rings in world XZ coordinates. */
  readonly floorRings: readonly Ring2[];
  /** Axis-aligned XZ bounds of floorRings for fast proximity checks. */
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** Door positions in world XZ coordinates (must stay >= 1.8m clear). */
  readonly doorPoints: readonly Point2[];
  /** Indoor walking corridor waypoints in world XZ coordinates. */
  readonly walkPaths: readonly (readonly Point2[])[];
  readonly props: readonly InteriorPropSpec[];
}

interface SiteFrame {
  readonly origin: readonly number[];
  readonly yaw: number;
}

/** Transforms a site-local (x, z) point into game world (gx, gz). Matches hana_sci / campus / posco_lib. */
export function siteToGame(frame: SiteFrame, x: number, z: number): [number, number] {
  const s = Math.sin(frame.yaw);
  const c = Math.cos(frame.yaw);
  return [frame.origin[0]! + x * c + z * s, frame.origin[2]! - x * s + z * c];
}

/** Transforms a site-local 2D unit direction (dx, dz) into game world (wx, wz). */
export function siteDirToGame(frame: SiteFrame, dx: number, dz: number): [number, number] {
  const s = Math.sin(frame.yaw);
  const c = Math.cos(frame.yaw);
  const wx = dx * c + dz * s;
  const wz = -dx * s + dz * c;
  const len = Math.hypot(wx, wz) || 1;
  return [wx / len, wz / len];
}

/** Standard ray-casting point-in-polygon test (inclusive of boundary within eps). */
export function pointInRing2D(px: number, pz: number, ring: Ring2, eps = 1e-4): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j]!;
    const [bx, bz] = ring[i]!;
    // Treat points right on an edge (within eps) as inside.
    if (distancePointToSegment2D(px, pz, ax, az, bx, bz) <= eps) return true;
    const intersect = (bz > pz) !== (az > pz) && px < ((ax - bx) * (pz - bz)) / (az - bz) + bx;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInAnyRing2D(px: number, pz: number, rings: readonly Ring2[]): boolean {
  for (let i = 0; i < rings.length; i++) {
    if (pointInRing2D(px, pz, rings[i]!)) return true;
  }
  return false;
}

export function distancePointToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-12) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

export function distancePointToRing2D(px: number, pz: number, ring: Ring2): number {
  if (pointInRing2D(px, pz, ring)) return 0;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j]!;
    const [bx, bz] = ring[i]!;
    const d = distancePointToSegment2D(px, pz, ax, az, bx, bz);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Horizontal distance in metres from a world (x, z) point to an interior zone.
 * Returns 0 when inside any of the zone's indoor floor polygons.
 */
export function zoneDistanceXZ(zone: InteriorZoneSpec, x: number, z: number): number {
  // Fast AABB lower-bound check before polygon edge checks.
  const dx = Math.max(zone.minX - x, 0, x - zone.maxX);
  const dz = Math.max(zone.minZ - z, 0, z - zone.maxZ);
  const aabbDist = Math.hypot(dx, dz);
  if (aabbDist > ACTIVATION_RADIUS + 4) return aabbDist;

  let best = Infinity;
  for (let i = 0; i < zone.floorRings.length; i++) {
    const d = distancePointToRing2D(x, z, zone.floorRings[i]!);
    if (d === 0) return 0;
    if (d < best) best = d;
  }
  return best;
}

/** Returns the 4 world XZ corners of an oriented prop's horizontal footprint. */
export function propCornersXZ(prop: InteriorPropSpec): readonly Point2[] {
  const hw = prop.width * 0.5;
  const hd = Math.max(prop.depth * 0.5, 0.01);
  // Local +Z is (sin(yaw), cos(yaw)) = (nx, nz); local +X is (cos(yaw), -sin(yaw)) = (nz, -nx)
  const rx = prop.normalZ;
  const rz = -prop.normalX;
  const nx = prop.normalX;
  const nz = prop.normalZ;
  return [
    [prop.worldX - rx * hw - nx * hd, prop.worldZ - rz * hw - nz * hd],
    [prop.worldX + rx * hw - nx * hd, prop.worldZ + rz * hw - nz * hd],
    [prop.worldX + rx * hw + nx * hd, prop.worldZ + rz * hw + nz * hd],
    [prop.worldX - rx * hw + nx * hd, prop.worldZ - rz * hw + nz * hd],
  ];
}

/** Minimum XZ distance from a prop's center/corners to a target point. */
export function propDistanceToPointXZ(prop: InteriorPropSpec, px: number, pz: number): number {
  let best = Math.hypot(prop.worldX - px, prop.worldZ - pz);
  const corners = propCornersXZ(prop);
  for (let i = 0; i < corners.length; i++) {
    const [cx, cz] = corners[i]!;
    const d = Math.hypot(cx - px, cz - pz);
    if (d < best) best = d;
  }
  return best;
}

/** Minimum XZ distance from a prop's center/corners to a polyline walking corridor. */
export function propDistanceToPathXZ(prop: InteriorPropSpec, path: readonly Point2[]): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return propDistanceToPointXZ(prop, path[0]![0], path[0]![1]);
  const pts: Point2[] = [[prop.worldX, prop.worldZ], ...propCornersXZ(prop)];
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i]!;
    const [bx, bz] = path[i + 1]!;
    for (let k = 0; k < pts.length; k++) {
      const [px, pz] = pts[k]!;
      const d = distancePointToSegment2D(px, pz, ax, az, bx, bz);
      if (d < best) best = d;
    }
  }
  return best;
}

function ringCentroid(ring: Ring2): [number, number] {
  let sx = 0;
  let sz = 0;
  for (const [x, z] of ring) {
    sx += x;
    sz += z;
  }
  const n = Math.max(1, ring.length);
  return [sx / n, sz / n];
}

function ringsBounds(rings: readonly Ring2[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of rings) {
    for (const [x, z] of r) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
  };
}

interface PropBuilder {
  add(spec: Omit<InteriorPropSpec, 'zoneId' | 'yaw' | 'floorY' | 'ceilingY' | 'minY' | 'maxY'>): void;
  addFramedBoard(opts: {
    id: string;
    worldX: number;
    worldY: number;
    worldZ: number;
    normalX: number;
    normalZ: number;
    width: number;
    height: number;
    boardId: StaticBoardId;
    frameColorHex: number;
    emissiveHex: number;
    emissivePower: number;
  }): void;
  addPastryShowcase(opts: {
    id: string;
    worldX: number;
    worldY: number;
    worldZ: number;
    normalX: number;
    normalZ: number;
    width: number;
    height: number;
    depth: number;
    frameColorHex: number;
    glowColorHex?: number;
  }): void;
  addDeskLampGlow(opts: {
    id: string;
    worldX: number;
    worldY: number;
    worldZ: number;
    normalX: number;
    normalZ: number;
    width: number;
  }): void;
  readonly list: InteriorPropSpec[];
}

function createPropBuilder(zoneId: string, floorY: number, ceilingY: number): PropBuilder {
  const list: InteriorPropSpec[] = [];

  const add: PropBuilder['add'] = (spec) => {
    const len = Math.hypot(spec.normalX, spec.normalZ) || 1;
    const nx = spec.normalX / len;
    const nz = spec.normalZ / len;
    const yaw = Math.atan2(nx, nz);
    const minY = spec.worldY - spec.height * 0.5;
    const maxY = spec.worldY + spec.height * 0.5;
    list.push({
      ...spec,
      zoneId,
      normalX: nx,
      normalZ: nz,
      yaw,
      floorY,
      ceilingY,
      minY,
      maxY,
    });
  };

  const addFramedBoard: PropBuilder['addFramedBoard'] = (opts) => {
    const len = Math.hypot(opts.normalX, opts.normalZ) || 1;
    const nx = opts.normalX / len;
    const nz = opts.normalZ / len;
    const frameDepth = 0.055;
    // Backing frame slab
    add({
      id: `${opts.id}_frame`,
      kind: 'frame',
      worldX: opts.worldX,
      worldY: opts.worldY,
      worldZ: opts.worldZ,
      normalX: nx,
      normalZ: nz,
      width: opts.width + 0.08,
      height: opts.height + 0.08,
      depth: frameDepth,
      colorHex: opts.frameColorHex,
      emissiveHex: 0x000000,
      emissivePower: 0,
    });
    // High-res CanvasTexture front face slightly proud of the backing frame
    const faceOffset = frameDepth * 0.5 + 0.008;
    add({
      id: opts.id,
      kind: 'board',
      boardId: opts.boardId,
      worldX: opts.worldX + nx * faceOffset,
      worldY: opts.worldY,
      worldZ: opts.worldZ + nz * faceOffset,
      normalX: nx,
      normalZ: nz,
      width: opts.width,
      height: opts.height,
      depth: 0.012,
      colorHex: 0xffffff,
      emissiveHex: opts.emissiveHex,
      emissivePower: opts.emissivePower,
    });
  };

  const addPastryShowcase: PropBuilder['addPastryShowcase'] = (opts) => {
    const len = Math.hypot(opts.normalX, opts.normalZ) || 1;
    const nx = opts.normalX / len;
    const nz = opts.normalZ / len;
    const glowHex = opts.glowColorHex ?? 0xffcf82;
    // Base tray / shelf
    add({
      id: `${opts.id}_base`,
      kind: 'frame',
      worldX: opts.worldX,
      worldY: opts.worldY - opts.height * 0.5 + 0.035,
      worldZ: opts.worldZ,
      normalX: nx,
      normalZ: nz,
      width: opts.width,
      height: 0.07,
      depth: opts.depth,
      colorHex: opts.frameColorHex,
      emissiveHex: 0x000000,
      emissivePower: 0,
    });
    // Warm golden pastry display glow bar tucked under the upper hood
    add({
      id: `${opts.id}_glow`,
      kind: 'glow',
      worldX: opts.worldX,
      worldY: opts.worldY + opts.height * 0.5 - 0.055,
      worldZ: opts.worldZ,
      normalX: nx,
      normalZ: nz,
      width: opts.width - 0.12,
      height: 0.045,
      depth: 0.07,
      colorHex: glowHex,
      emissiveHex: glowHex,
      emissivePower: 2.1,
    });
    // Subtle transparent glass showcase enclosure
    add({
      id: `${opts.id}_glass`,
      kind: 'glass',
      worldX: opts.worldX,
      worldY: opts.worldY + 0.02,
      worldZ: opts.worldZ,
      normalX: nx,
      normalZ: nz,
      width: opts.width - 0.02,
      height: opts.height - 0.06,
      depth: opts.depth - 0.02,
      colorHex: 0xfff5e4,
      emissiveHex: glowHex,
      emissivePower: 0.18,
    });
  };

  const addDeskLampGlow: PropBuilder['addDeskLampGlow'] = (opts) => {
    const len = Math.hypot(opts.normalX, opts.normalZ) || 1;
    const nx = opts.normalX / len;
    const nz = opts.normalZ / len;
    // Sleek dark-bronze reading desk light hood
    add({
      id: `${opts.id}_hood`,
      kind: 'frame',
      worldX: opts.worldX,
      worldY: opts.worldY + 0.045,
      worldZ: opts.worldZ,
      normalX: nx,
      normalZ: nz,
      width: opts.width,
      height: 0.05,
      depth: 0.14,
      colorHex: 0x453528,
      emissiveHex: 0x000000,
      emissivePower: 0,
    });
    // Warm amber reading-desk glow diffuser strip (0 PointLights)
    add({
      id: `${opts.id}_glow`,
      kind: 'glow',
      worldX: opts.worldX,
      worldY: opts.worldY,
      worldZ: opts.worldZ,
      normalX: nx,
      normalZ: nz,
      width: opts.width - 0.06,
      height: 0.036,
      depth: 0.10,
      colorHex: 0xffd188,
      emissiveHex: 0xffc970,
      emissivePower: 2.2,
    });
  };

  return { add, addFramedBoard, addPastryShowcase, addDeskLampGlow, list };
}

/** Places a point along a world wall edge A->B at parameter t in [0,1], offset inward toward refPoint. */
function wallPointWorld(
  a: Point2,
  b: Point2,
  t: number,
  inset: number,
  refPoint: Point2,
): { x: number; z: number; nx: number; nz: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  let nx = -dz / len;
  let nz = dx / len;
  const mx = a[0] + dx * t;
  const mz = a[1] + dz * t;
  if ((refPoint[0] - mx) * nx + (refPoint[1] - mz) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { x: mx + nx * inset, z: mz + nz * inset, nx, nz };
}

function buildZoneFromSite(opts: {
  id: string;
  label: string;
  category: InteriorCategory;
  sourcePlaceId: string;
  frame: SiteFrame;
  yOffset: number;
  floorIds: readonly string[];
  rawFloors: readonly { id: string; y: number; surface: string; ring: readonly (readonly number[])[]; ceilingY: number }[];
  rawDoorPoints: readonly Point2[];
  rawWalkPaths: readonly (readonly Point2[])[];
  populate: (b: PropBuilder, toWorld: (lx: number, lz: number) => [number, number], dirToWorld: (dx: number, dz: number) => [number, number], floorY: number, ceilingY: number) => void;
}): InteriorZoneSpec {
  const matched = opts.rawFloors.filter((f) => opts.floorIds.includes(f.id));
  const floorRings: Ring2[] = matched.map((f) =>
    f.ring.map((p) => siteToGame(opts.frame, p[0]!, p[1]!)),
  );
  const floorY = matched[0]!.y + opts.yOffset;
  const ceilingY = Math.min(...matched.map((f) => f.ceilingY + opts.yOffset));
  const bounds = ringsBounds(floorRings);
  const doorPoints = opts.rawDoorPoints.map(([lx, lz]) => siteToGame(opts.frame, lx, lz));
  const walkPaths = opts.rawWalkPaths.map((path) =>
    path.map(([lx, lz]) => siteToGame(opts.frame, lx, lz)),
  );

  const builder = createPropBuilder(opts.id, floorY, ceilingY);
  opts.populate(
    builder,
    (lx, lz) => siteToGame(opts.frame, lx, lz),
    (dx, dz) => siteDirToGame(opts.frame, dx, dz),
    floorY,
    ceilingY,
  );

  return {
    id: opts.id,
    label: opts.label,
    category: opts.category,
    sourcePlaceId: opts.sourcePlaceId,
    centerX: bounds.centerX,
    centerY: floorY + 1.4,
    centerZ: bounds.centerZ,
    floorY,
    ceilingY,
    floorRings,
    minX: bounds.minX,
    maxX: bounds.maxX,
    minZ: bounds.minZ,
    maxZ: bounds.maxZ,
    doorPoints,
    walkPaths,
    props: builder.list,
  };
}

/**
 * Builds the complete, immutable catalog of all 14 walkable interior zones
 * and their spatially verified props.
 */
export function buildInteriorCatalog(): readonly InteriorZoneSpec[] {
  const zones: InteriorZoneSpec[] = [];

  // ---------------------------------------------------------------------------
  // 1. 와플앨리 (참살이 카페) — Warm espresso menu board + pastry display glow
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'shop_waffle',
      label: '와플앨리 (참살이 카페)',
      category: 'cafe',
      sourcePlaceId: shopWaffle.id,
      frame: shopWaffle,
      yOffset: 0,
      floorIds: ['shop'],
      rawFloors: shopWaffle.floors,
      rawDoorPoints: [[6.18, 0.14]],
      rawWalkPaths: [[[6.18, 0.4], [6.18, 1.6], [4.4, 5.6]]],
      populate(b, toW, dirW, floorY) {
        const [nx, nz] = dirW(1, 0); // left wall x=0.35 faces +X into shop
        const [mx, mz] = toW(0.50, 6.2);
        b.addFramedBoard({
          id: 'waffle_cafe_menu',
          worldX: mx,
          worldY: floorY + 2.12,
          worldZ: mz,
          normalX: nx,
          normalZ: nz,
          width: 2.15,
          height: 0.98,
          boardId: 'cafe_menu',
          frameColorHex: 0x3b281c,
          emissiveHex: 0xffddb0,
          emissivePower: 0.48,
        });
        const [px, pz] = toW(0.68, 8.4);
        b.addPastryShowcase({
          id: 'waffle_pastry_case',
          worldX: px,
          worldY: floorY + 1.12,
          worldZ: pz,
          normalX: nx,
          normalZ: nz,
          width: 1.35,
          height: 0.44,
          depth: 0.36,
          frameColorHex: 0x4b3424,
        });
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 2. 카페 법후 (법후 카페) — Warm espresso menu board + pastry display glow
  // ---------------------------------------------------------------------------
  {
    const cafe = beophuHouses.find((h) => h.id === 'beophu_cafe')!;
    const hallFloor = cafe.floors.find((f) => f.id === 'hall')!;
    const barFloor = cafe.floors.find((f) => f.id === 'bar')!;
    const floorRings: Ring2[] = [
      hallFloor.ring.map((p) => [p[0]!, p[1]!]),
      barFloor.ring.map((p) => [p[0]!, p[1]!]),
    ];
    const floorY = hallFloor.y;
    const ceilingY = Math.min(hallFloor.ceilingY, barFloor.ceilingY);
    const bounds = ringsBounds(floorRings);
    const hallCenter = ringCentroid(floorRings[0]!);
    const backA: Point2 = [barFloor.ring[0]![0]!, barFloor.ring[0]![1]!];
    const backB: Point2 = [barFloor.ring[1]![0]!, barFloor.ring[1]![1]!];
    const doorAnchor = cafe.anchors.find((a) => a.id === 'door')!;
    const counterAnchor = cafe.anchors.find((a) => a.id === 'counter')!;

    const b = createPropBuilder('beophu_cafe', floorY, ceilingY);
    const menuPt = wallPointWorld(backA, backB, 0.56, 0.14, hallCenter);
    b.addFramedBoard({
      id: 'beophu_cafe_menu',
      worldX: menuPt.x,
      worldY: floorY + 2.04,
      worldZ: menuPt.z,
      normalX: menuPt.nx,
      normalZ: menuPt.nz,
      width: 2.35,
      height: 1.02,
      boardId: 'cafe_menu',
      frameColorHex: 0x3f2b1e,
      emissiveHex: 0xffddb0,
      emissivePower: 0.48,
    });
    const pastryPt = wallPointWorld(backA, backB, 0.28, 0.34, hallCenter);
    b.addPastryShowcase({
      id: 'beophu_cafe_pastry',
      worldX: pastryPt.x,
      worldY: floorY + 1.12,
      worldZ: pastryPt.z,
      normalX: pastryPt.nx,
      normalZ: pastryPt.nz,
      width: 1.4,
      height: 0.44,
      depth: 0.36,
      frameColorHex: 0x4d3625,
    });

    zones.push({
      id: 'beophu_cafe',
      label: '카페 법후',
      category: 'cafe',
      sourcePlaceId: cafe.id,
      centerX: bounds.centerX,
      centerY: floorY + 1.4,
      centerZ: bounds.centerZ,
      floorY,
      ceilingY,
      floorRings,
      minX: bounds.minX,
      maxX: bounds.maxX,
      minZ: bounds.minZ,
      maxZ: bounds.maxZ,
      doorPoints: [[doorAnchor.position[0]!, doorAnchor.position[2]!]],
      walkPaths: [
        [
          [doorAnchor.position[0]!, doorAnchor.position[2]!],
          [counterAnchor.position[0]!, counterAnchor.position[2]!],
        ],
      ],
      props: b.list,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. 파이빌99 1층 카페 — Warm espresso menu board + pastry display glow
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'piville_cafe',
      label: '파이빌99 카페',
      category: 'cafe',
      sourcePlaceId: pivilleSite.id,
      frame: pivilleSite,
      yOffset: pivilleSite.origin[1]!,
      floorIds: ['cafe'],
      rawFloors: pivilleSite.floors,
      rawDoorPoints: [
        [0.075, 1.22],
        [12.125, -1.22],
        [0.98, 2.38],
      ],
      rawWalkPaths: [
        [
          [0.5, 1.2],
          [4.0, -0.6],
          [11.5, -1.2],
        ],
      ],
      populate(b, toW, dirW, floorY) {
        const [nx, nz] = dirW(0, 1); // north back wall z=-4.76 faces +Z into cafe
        const [mx, mz] = toW(5.6, -4.58);
        b.addFramedBoard({
          id: 'piville_cafe_menu',
          worldX: mx,
          worldY: floorY + 1.88,
          worldZ: mz,
          normalX: nx,
          normalZ: nz,
          width: 2.05,
          height: 0.90,
          boardId: 'cafe_menu',
          frameColorHex: 0x3b281c,
          emissiveHex: 0xffddb0,
          emissivePower: 0.45,
        });
        const [px, pz] = toW(8.4, -4.36);
        b.addPastryShowcase({
          id: 'piville_pastry_case',
          worldX: px,
          worldY: floorY + 1.08,
          worldZ: pz,
          normalX: nx,
          normalZ: nz,
          width: 1.3,
          height: 0.40,
          depth: 0.34,
          frameColorHex: 0x4b3424,
        });
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 4. 하나스퀘어 카페 — Warm espresso menu board + pastry display glow
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'hana_square_cafe',
      label: '하나스퀘어 카페',
      category: 'cafe',
      sourcePlaceId: hanaSquare.id,
      frame: hanaSquare,
      yOffset: 0,
      floorIds: ['cafe'],
      rawFloors: hanaSquare.floors,
      rawDoorPoints: [[-3.0, -41.0]],
      rawWalkPaths: [
        [
          [-3.0, -41.0],
          [-3.0, -44.8],
        ],
      ],
      populate(b, toW, dirW, floorY) {
        const [nx, nz] = dirW(0, 1); // back wall z=-49.3 faces +Z
        const [mx, mz] = toW(-9.6, -49.12);
        b.addFramedBoard({
          id: 'hana_cafe_menu',
          worldX: mx,
          worldY: floorY + 2.04,
          worldZ: mz,
          normalX: nx,
          normalZ: nz,
          width: 2.2,
          height: 0.98,
          boardId: 'cafe_menu',
          frameColorHex: 0x3d2a1d,
          emissiveHex: 0xffddb0,
          emissivePower: 0.48,
        });
        const [px, pz] = toW(-6.8, -48.92);
        b.addPastryShowcase({
          id: 'hana_cafe_pastry',
          worldX: px,
          worldY: floorY + 1.12,
          worldZ: pz,
          normalX: nx,
          normalZ: nz,
          width: 1.35,
          height: 0.42,
          depth: 0.36,
          frameColorHex: 0x4b3424,
        });
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 5. 팡이네분식 (참살이 식당) — Cozy Anam diner menu board + wall poster
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'shop_bunsik',
      label: '팡이네분식 (참살이 식당)',
      category: 'diner',
      sourcePlaceId: shopBunsik.id,
      frame: shopBunsik,
      yOffset: 0,
      floorIds: ['hall'],
      rawFloors: shopBunsik.floors,
      rawDoorPoints: [[6.35, 0.14]],
      rawWalkPaths: [[[6.35, 0.4], [6.0, 1.2], [5.8, 5.0]]],
      populate(b, toW, dirW, floorY) {
        const [nx, nz] = dirW(-1, 0); // right wall x=8.38 faces -X into dining hall
        const [mx, mz] = toW(8.26, 5.6);
        b.addFramedBoard({
          id: 'bunsik_diner_menu',
          worldX: mx,
          worldY: floorY + 2.02,
          worldZ: mz,
          normalX: nx,
          normalZ: nz,
          width: 2.05,
          height: 0.94,
          boardId: 'diner_menu',
          frameColorHex: 0x6f4a2b,
          emissiveHex: 0xffe4be,
          emissivePower: 0.42,
        });
        const [px, pz] = toW(8.26, 8.2);
        b.addFramedBoard({
          id: 'bunsik_diner_poster',
          worldX: px,
          worldY: floorY + 1.82,
          worldZ: pz,
          normalX: nx,
          normalZ: nz,
          width: 0.92,
          height: 1.14,
          boardId: 'diner_poster',
          frameColorHex: 0x5c3c22,
          emissiveHex: 0xffe4c4,
          emissivePower: 0.34,
        });
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 6. 법후식당 (법후 식당) — Cozy Anam diner menu board + wall poster
  // ---------------------------------------------------------------------------
  {
    const diner = beophuHouses.find((h) => h.id === 'beophu_diner')!;
    const hallFloor = diner.floors.find((f) => f.id === 'hall')!;
    const kitchenFloor = diner.floors.find((f) => f.id === 'kitchen')!;
    const floorRings: Ring2[] = [
      hallFloor.ring.map((p) => [p[0]!, p[1]!]),
      kitchenFloor.ring.map((p) => [p[0]!, p[1]!]),
    ];
    const floorY = hallFloor.y;
    const ceilingY = Math.min(hallFloor.ceilingY, kitchenFloor.ceilingY);
    const bounds = ringsBounds(floorRings);
    const hallCenter = ringCentroid(floorRings[0]!);
    const backA: Point2 = [kitchenFloor.ring[0]![0]!, kitchenFloor.ring[0]![1]!];
    const backB: Point2 = [kitchenFloor.ring[1]![0]!, kitchenFloor.ring[1]![1]!];
    const sideA: Point2 = [hallFloor.ring[4]![0]!, hallFloor.ring[4]![1]!];
    const sideB: Point2 = [hallFloor.ring[0]![0]!, hallFloor.ring[0]![1]!];
    const doorPt: Point2 = [diner.door!.at[0]!, diner.door!.at[1]!];
    const counterAnchor = diner.anchors.find((a) => a.id === 'counter')!;

    const b = createPropBuilder('beophu_diner', floorY, ceilingY);
    const menuPt = wallPointWorld(backA, backB, 0.56, 0.14, hallCenter);
    b.addFramedBoard({
      id: 'beophu_diner_menu',
      worldX: menuPt.x,
      worldY: floorY + 2.02,
      worldZ: menuPt.z,
      normalX: menuPt.nx,
      normalZ: menuPt.nz,
      width: 2.3,
      height: 0.98,
      boardId: 'diner_menu',
      frameColorHex: 0x6f4a2b,
      emissiveHex: 0xffe4be,
      emissivePower: 0.42,
    });
    const posterPt = wallPointWorld(sideA, sideB, 0.46, 0.14, hallCenter);
    b.addFramedBoard({
      id: 'beophu_diner_poster',
      worldX: posterPt.x,
      worldY: floorY + 1.80,
      worldZ: posterPt.z,
      normalX: posterPt.nx,
      normalZ: posterPt.nz,
      width: 0.94,
      height: 1.16,
      boardId: 'diner_poster',
      frameColorHex: 0x5c3c22,
      emissiveHex: 0xffe4c4,
      emissivePower: 0.34,
    });

    zones.push({
      id: 'beophu_diner',
      label: '법후식당',
      category: 'diner',
      sourcePlaceId: diner.id,
      centerX: bounds.centerX,
      centerY: floorY + 1.4,
      centerZ: bounds.centerZ,
      floorY,
      ceilingY,
      floorRings,
      minX: bounds.minX,
      maxX: bounds.maxX,
      minZ: bounds.minZ,
      maxZ: bounds.maxZ,
      doorPoints: [doorPt],
      walkPaths: [
        [
          doorPt,
          [counterAnchor.position[0]!, counterAnchor.position[2]!],
        ],
      ],
      props: b.list,
    });
  }

  // ---------------------------------------------------------------------------
  // 7. CU 고대점 (편의점) — Cool-white beverage cooler LED strips + "1+1 에너지드링크" banner
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'shop_cu',
      label: 'CU 고대점 (편의점)',
      category: 'convenience',
      sourcePlaceId: shopCu.id,
      frame: shopCu,
      yOffset: 0,
      floorIds: ['shop'],
      rawFloors: shopCu.floors,
      rawDoorPoints: [[6.15, 0.12]],
      rawWalkPaths: [[[6.15, 0.4], [7.3, 1.8], [7.3, 6.3], [4.4, 6.3]]],
      populate(b, toW, dirW, floorY) {
        const [bnx, bnz] = dirW(0, -1); // back wall z=13.4 faces -Z into store
        const [lnx, lnz] = dirW(1, 0); // left deep wall x=0.6 faces +X into store

        // Beverage cooler top cool-white LED strip + subtle glass front along back wall
        const [cx, cz] = toW(4.1, 13.18);
        b.add({
          id: 'cu_cooler_header_glow',
          kind: 'glow',
          worldX: cx,
          worldY: floorY + 2.02,
          worldZ: cz,
          normalX: bnx,
          normalZ: bnz,
          width: 4.5,
          height: 0.065,
          depth: 0.07,
          colorHex: 0xdff6ff,
          emissiveHex: 0xc8eeff,
          emissivePower: 2.4,
        });
        // Three vertical cool-white cooler divider light strips
        for (let i = 0; i < 3; i++) {
          const lx = 2.0 + i * 2.1;
          const [vx, vz] = toW(lx, 13.18);
          b.add({
            id: `cu_cooler_vstrip_${i}`,
            kind: 'glow',
            worldX: vx,
            worldY: floorY + 1.18,
            worldZ: vz,
            normalX: bnx,
            normalZ: bnz,
            width: 0.055,
            height: 1.62,
            depth: 0.06,
            colorHex: 0xdff6ff,
            emissiveHex: 0xc8eeff,
            emissivePower: 2.1,
          });
        }
        // Subtle reflective beverage cooler showcase glass
        b.add({
          id: 'cu_cooler_glass',
          kind: 'glass',
          worldX: cx,
          worldY: floorY + 1.18,
          worldZ: cz,
          normalX: bnx,
          normalZ: bnz,
          width: 4.45,
          height: 1.64,
          depth: 0.14,
          colorHex: 0xdcf4ff,
          emissiveHex: 0xbce8ff,
          emissivePower: 0.22,
        });

        // "1+1 에너지드링크" promo banner mounted above the beverage cooler
        const [bx, bz] = toW(4.1, 13.22);
        b.addFramedBoard({
          id: 'cu_promo_banner_back',
          worldX: bx,
          worldY: floorY + 2.34,
          worldZ: bz,
          normalX: bnx,
          normalZ: bnz,
          width: 2.7,
          height: 0.56,
          boardId: 'cu_promo',
          frameColorHex: 0x3b2466,
          emissiveHex: 0xd9f5ff,
          emissivePower: 0.62,
        });

        // Side-wall 1+1 promo poster facing +X on the deep left wall (x=0.6)
        const [sx, sz] = toW(0.74, 9.4);
        b.addFramedBoard({
          id: 'cu_promo_banner_side',
          worldX: sx,
          worldY: floorY + 1.72,
          worldZ: sz,
          normalX: lnx,
          normalZ: lnz,
          width: 1.45,
          height: 0.72,
          boardId: 'cu_promo',
          frameColorHex: 0x3b2466,
          emissiveHex: 0xd9f5ff,
          emissivePower: 0.55,
        });
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 8. 닥터브이 코인노래방 — Neon price board ("2곡 500원 · 5곡 1,000원") + mirrorball & ambient neon pulse
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'chamsari_karaoke',
      label: '닥터브이 코인노래연습장',
      category: 'karaoke',
      sourcePlaceId: chamsariKaraoke.id,
      frame: chamsariKaraoke,
      yOffset: 0,
      floorIds: ['lounge'],
      rawFloors: chamsariKaraoke.floors,
      rawDoorPoints: [[1.54, 0.46]],
      rawWalkPaths: [
        [
          [1.54, 0.7],
          [1.7, 2.2],
          [1.7, 5.4],
          [2.35, 6.7],
          [2.5, 7.9],
        ],
      ],
      populate(b, toW, dirW, floorY, ceilingY) {
        const [bnx, bnz] = dirW(0, -1); // back wall z=9.38 faces -Z
        const [rnx, rnz] = dirW(-1, 0); // right wall x=6.95 faces -X
        const [lnx, lnz] = dirW(1, 0); // left wall x=0.22 faces +X

        // Subtle neon price board on back wall (shifted toward x=5.45 for >= 2.2m walk-path clearance)
        const [px, pz] = toW(5.45, 9.22);
        b.addFramedBoard({
          id: 'karaoke_neon_price',
          worldX: px,
          worldY: floorY + 1.76,
          worldZ: pz,
          normalX: bnx,
          normalZ: bnz,
          width: 2.05,
          height: 0.92,
          boardId: 'karaoke_price',
          frameColorHex: 0x1e132c,
          emissiveHex: 0xff7ce8,
          emissivePower: 0.78,
        });

        // Ceiling-suspended rotating mirrorball (0 PointLights; overhead >= floorY + 2.0m)
        const [mbx, mbz] = toW(4.6, 6.0);
        b.add({
          id: 'karaoke_mirrorball_stem',
          kind: 'frame',
          worldX: mbx,
          worldY: ceilingY - 0.11,
          worldZ: mbz,
          normalX: bnx,
          normalZ: bnz,
          width: 0.04,
          height: 0.14,
          depth: 0.04,
          colorHex: 0x2b2436,
          emissiveHex: 0x000000,
          emissivePower: 0,
          overhead: true,
        });
        b.add({
          id: 'karaoke_mirrorball',
          kind: 'mirrorball',
          worldX: mbx,
          worldY: ceilingY - 0.34,
          worldZ: mbz,
          normalX: bnx,
          normalZ: bnz,
          width: 0.42,
          height: 0.42,
          depth: 0.42,
          colorHex: 0xeaf4ff,
          emissiveHex: 0xff5ce0,
          emissivePower: 1.65,
          overhead: true,
        });

        // Ambient pulsing neon cove light strips along ceiling perimeter (0 PointLights)
        const coveY = ceilingY - 0.14;
        const [c1x, c1z] = toW(4.6, 9.24);
        b.add({
          id: 'karaoke_neon_cove_back',
          kind: 'karaoke_neon',
          worldX: c1x,
          worldY: coveY,
          worldZ: c1z,
          normalX: bnx,
          normalZ: bnz,
          width: 3.8,
          height: 0.075,
          depth: 0.06,
          colorHex: 0xff3ed6,
          emissiveHex: 0xff3ed6,
          emissivePower: 2.3,
          overhead: true,
        });
        const [c2x, c2z] = toW(6.81, 6.2);
        b.add({
          id: 'karaoke_neon_cove_right',
          kind: 'karaoke_neon',
          worldX: c2x,
          worldY: coveY,
          worldZ: c2z,
          normalX: rnx,
          normalZ: rnz,
          width: 4.8,
          height: 0.075,
          depth: 0.06,
          colorHex: 0x2be9ff,
          emissiveHex: 0x2be9ff,
          emissivePower: 2.3,
          overhead: true,
        });
        const [c3x, c3z] = toW(0.36, 6.2);
        b.add({
          id: 'karaoke_neon_cove_left',
          kind: 'karaoke_neon',
          worldX: c3x,
          worldY: coveY,
          worldZ: c3z,
          normalX: lnx,
          normalZ: lnz,
          width: 4.4,
          height: 0.075,
          depth: 0.06,
          colorHex: 0x9b5cff,
          emissiveHex: 0x9b5cff,
          emissivePower: 2.2,
          overhead: true,
        });
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 9. 안암책빵 — Warm bakery board ("오늘의 소금빵 · 고대크림빵") + warm display glow
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'anam_bakery',
      label: '안암책빵 (베이커리·북카페)',
      category: 'bakery',
      sourcePlaceId: anamBakery.id,
      frame: anamBakery,
      yOffset: 0,
      floorIds: ['shop'],
      rawFloors: anamBakery.floors,
      rawDoorPoints: [[4.28, -0.02]],
      rawWalkPaths: [
        [
          [4.28, 0.4],
          [4.3, 1.6],
          [4.3, 4.6],
          [5.15, 5.2],
        ],
      ],
      populate(b, toW, dirW, floorY) {
        const [nx, nz] = dirW(1, 0); // left wall x=0.2 faces +X into bakery
        const [mx, mz] = toW(0.34, 5.4);
        b.addFramedBoard({
          id: 'anam_bakery_board',
          worldX: mx,
          worldY: floorY + 2.02,
          worldZ: mz,
          normalX: nx,
          normalZ: nz,
          width: 2.2,
          height: 0.98,
          boardId: 'bakery_board',
          frameColorHex: 0x4f3622,
          emissiveHex: 0xffd79e,
          emissivePower: 0.48,
        });
        const [px, pz] = toW(0.56, 7.25);
        b.addPastryShowcase({
          id: 'anam_bakery_pastry',
          worldX: px,
          worldY: floorY + 1.12,
          worldZ: pz,
          normalX: nx,
          normalZ: nz,
          width: 1.45,
          height: 0.44,
          depth: 0.36,
          frameColorHex: 0x5c3e26,
          glowColorHex: 0xffc872,
        });
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 10. 안암병원 메디컴플렉스 아트리움 — Live clock-synced digital waiting queue display
  // ---------------------------------------------------------------------------
  {
    const atrium = hospitalSites.find((s) => s.id === 'atrium')!;
    zones.push(
      buildZoneFromSite({
        id: 'hospital_atrium',
        label: '안암병원 아트리움',
        category: 'hospital',
        sourcePlaceId: 'hospital_district.atrium',
        frame: atrium,
        yOffset: atrium.origin[1]!,
        floorIds: ['lobby'],
        rawFloors: atrium.floors,
        rawDoorPoints: [
          [9.0, 0.02],
          [9.0, -3.1],
        ],
        rawWalkPaths: [
          [
            [9.0, -0.5],
            [9.0, -5.0],
            [6.6, -8.6],
            [6.6, -14.6],
          ],
        ],
        populate(b, toW, dirW, floorY) {
          const [nx, nz] = dirW(-1, 0); // east wall x=17.0 faces -X into waiting area
          const [qx, qz] = toW(16.82, -8.2);
          // Sleek dark-aluminum monitor housing
          b.add({
            id: 'hospital_queue_frame',
            kind: 'frame',
            worldX: qx,
            worldY: floorY + 2.52,
            worldZ: qz,
            normalX: nx,
            normalZ: nz,
            width: 2.92,
            height: 1.46,
            depth: 0.075,
            colorHex: 0x1d2530,
            emissiveHex: 0x000000,
            emissivePower: 0,
          });
          // Live clock-synced digital queue display screen (dedicated CanvasTexture)
          b.add({
            id: 'hospital_queue_screen',
            kind: 'hospital_queue',
            worldX: qx + nx * 0.048,
            worldY: floorY + 2.52,
            worldZ: qz + nz * 0.048,
            normalX: nx,
            normalZ: nz,
            width: 2.76,
            height: 1.32,
            depth: 0.012,
            colorHex: 0xffffff,
            emissiveHex: 0xdaf2ff,
            emissivePower: 0.92,
          });
          // Clean medical-teal header accent LED strip above monitor
          b.add({
            id: 'hospital_queue_accent',
            kind: 'glow',
            worldX: qx + nx * 0.03,
            worldY: floorY + 3.30,
            worldZ: qz + nz * 0.03,
            normalX: nx,
            normalZ: nz,
            width: 2.72,
            height: 0.048,
            depth: 0.05,
            colorHex: 0x56d8ff,
            emissiveHex: 0x45cfff,
            emissivePower: 1.9,
          });
        },
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // 11. 고대약국 (병원 앞 약국거리) — Pharmacy dispensing guide board + clinical mint glow
  // ---------------------------------------------------------------------------
  {
    const pharm = hospitalSites.find((s) => s.id === 'pharmacies')!;
    zones.push(
      buildZoneFromSite({
        id: 'hospital_pharmacy',
        label: '고대약국 (병원 앞 약국거리)',
        category: 'pharmacy',
        sourcePlaceId: 'hospital_district.pharmacies',
        frame: pharm,
        yOffset: pharm.origin[1]!,
        floorIds: ['shop'],
        rawFloors: pharm.floors,
        rawDoorPoints: [[16.1, -1.01]],
        rawWalkPaths: [
          [
            [16.1, -1.2],
            [16.1, -3.0],
            [13.4, -4.1],
          ],
        ],
        populate(b, toW, dirW, floorY) {
          const [nx, nz] = dirW(0, 1); // back wall z=-6.3 faces +Z toward counter & entrance
          const [gx, gz] = toW(13.5, -6.16);
          b.addFramedBoard({
            id: 'pharmacy_dispensing_board',
            worldX: gx,
            worldY: floorY + 2.02,
            worldZ: gz,
            normalX: nx,
            normalZ: nz,
            width: 2.25,
            height: 0.92,
            boardId: 'pharmacy_guide',
            frameColorHex: 0x1f4a3f,
            emissiveHex: 0xdffef5,
            emissivePower: 0.56,
          });
          // Soft clinical mint-white counter backlight strip
          b.add({
            id: 'pharmacy_counter_glow',
            kind: 'glow',
            worldX: gx,
            worldY: floorY + 1.38,
            worldZ: gz + nz * 0.02,
            normalX: nx,
            normalZ: nz,
            width: 2.35,
            height: 0.05,
            depth: 0.055,
            colorHex: 0xc8fff0,
            emissiveHex: 0xb6ffeb,
            emissivePower: 1.85,
          });
        },
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // 12. 고려대학교 중앙도서관 열람실 — Seat status board + warm desk lamp glows
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'central_library',
      label: '중앙도서관 열람실',
      category: 'library',
      sourcePlaceId: centralLibrary.id,
      frame: centralLibrary,
      yOffset: centralLibrary.origin[1]!,
      floorIds: ['reading'],
      rawFloors: centralLibrary.floors,
      rawDoorPoints: [[22.0, -9.8]],
      rawWalkPaths: [
        [
          [22.5, -9.8],
          [30.0, -9.8],
          [30.0, -18.0],
        ],
      ],
      populate(b, toW, dirW, floorY) {
        const [enx, enz] = dirW(-1, 0); // east wall x=37.2 faces -X into reading room
        const [nnx, nnz] = dirW(0, 1); // north back wall z=-29.6 faces +Z

        const [bx, bz] = toW(37.02, -9.8);
        b.addFramedBoard({
          id: 'central_lib_seat_board',
          worldX: bx,
          worldY: floorY + 2.22,
          worldZ: bz,
          normalX: enx,
          normalZ: enz,
          width: 2.35,
          height: 1.08,
          boardId: 'library_seats',
          frameColorHex: 0x3a2a24,
          emissiveHex: 0xfff0d8,
          emissivePower: 0.54,
        });

        // Three warm reading desk task-lamp glow bars along the far north carrel wall
        for (let i = 0; i < 3; i++) {
          const lx = 25.4 + i * 4.2;
          const [dx, dz] = toW(lx, -29.25);
          b.addDeskLampGlow({
            id: `central_lib_desk_glow_${i}`,
            worldX: dx,
            worldY: floorY + 1.18,
            worldZ: dz,
            normalX: nnx,
            normalZ: nnz,
            width: 1.55,
          });
        }
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 13. 고려대학교 과학도서관 — Seat status board + warm desk lamp glows
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'science_library',
      label: '과학도서관 열람실',
      category: 'library',
      sourcePlaceId: scienceLibrary.id,
      frame: scienceLibrary,
      yOffset: 0,
      floorIds: ['lobby', 'infinity'],
      rawFloors: scienceLibrary.floors,
      rawDoorPoints: [[0.0, 4.0]],
      rawWalkPaths: [
        [
          [0.0, 4.5],
          [0.0, 9.5],
          [-12.0, 10.4],
        ],
      ],
      populate(b, toW, dirW, floorY) {
        const [nx, nz] = dirW(0, -1); // back wall z=20.5 faces -Z into lobby/infinity zone
        const [bx, bz] = toW(5.6, 20.32);
        b.addFramedBoard({
          id: 'science_lib_seat_board',
          worldX: bx,
          worldY: floorY + 2.04,
          worldZ: bz,
          normalX: nx,
          normalZ: nz,
          width: 2.3,
          height: 1.04,
          boardId: 'library_seats',
          frameColorHex: 0x3a2a24,
          emissiveHex: 0xfff0d8,
          emissivePower: 0.54,
        });

        for (let i = 0; i < 3; i++) {
          const lx = 19.2 + i * 4.4;
          const [dx, dz] = toW(lx, 20.14);
          b.addDeskLampGlow({
            id: `science_lib_desk_glow_${i}`,
            worldX: dx,
            worldY: floorY + 1.16,
            worldZ: dz,
            normalX: nx,
            normalZ: nz,
            width: 1.55,
          });
        }
      },
    }),
  );

  // ---------------------------------------------------------------------------
  // 14. 고려대학교 하나스퀘어 라운지 — Seat status board + warm desk lamp glows
  // ---------------------------------------------------------------------------
  zones.push(
    buildZoneFromSite({
      id: 'hana_square_lounge',
      label: '하나스퀘어 열람 라운지',
      category: 'library',
      sourcePlaceId: hanaSquare.id,
      frame: hanaSquare,
      yOffset: 0,
      floorIds: ['lounge'],
      rawFloors: hanaSquare.floors,
      rawDoorPoints: [[-46.0, -34.5]],
      rawWalkPaths: [
        [
          [-46.0, -34.5],
          [-46.0, -32.2],
        ],
      ],
      populate(b, toW, dirW, floorY) {
        const [enx, enz] = dirW(-1, 0); // east wall x=-38.0 faces -X into lounge
        const [snx, snz] = dirW(0, -1); // south wall z=-27.0 faces -Z into lounge
        const [bx, bz] = toW(-38.18, -30.8);
        b.addFramedBoard({
          id: 'hana_lounge_seat_board',
          worldX: bx,
          worldY: floorY + 2.02,
          worldZ: bz,
          normalX: enx,
          normalZ: enz,
          width: 2.2,
          height: 1.0,
          boardId: 'library_seats',
          frameColorHex: 0x3a2a24,
          emissiveHex: 0xfff0d8,
          emissivePower: 0.54,
        });

        for (let i = 0; i < 2; i++) {
          const lx = -42.0 + i * 2.6;
          const [dx, dz] = toW(lx, -27.28);
          b.addDeskLampGlow({
            id: `hana_lounge_desk_glow_${i}`,
            worldX: dx,
            worldY: floorY + 1.15,
            worldZ: dz,
            normalX: snx,
            normalZ: snz,
            width: 1.4,
          });
        }
      },
    }),
  );

  return zones;
}
