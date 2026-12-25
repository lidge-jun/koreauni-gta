import { Matrix4, Vector3 } from 'three/webgpu';
import { idiomOf, plaqueOf } from '../../city/buildings/campus.ts';
import type { Idiom, KnownCampus, Roof } from '../../city/buildings/campus.ts';
import { KNOWN_CAMPUS } from '../../city/buildings/known_campus.ts';
import { PLACE_BUILDING_IDS } from '../../contracts/place.ts';
import type { BuildingInfo, ChunkKey, WorldQuery } from '../../contracts/world.ts';

export type ArchIdiom = Idiom;
export type Point2 = readonly [number, number];

/** Minimum outward offset from a wall plane to prevent z-fighting (metres). */
export const MIN_WALL_OFFSET = 0.04;
/** Maximum flush trim offset for relief elements on wall planes (metres). */
export const FLUSH_TRIM_MAX_OFFSET = 0.18;

const PLACE_ID_SET: ReadonlySet<string> = new Set(PLACE_BUILDING_IDS);
const SHOPPING_RE = /타이거플라자|한투스퀘어|은행|스타벅스/;

export interface WallSegment {
  readonly index: number;
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  /** Origin of wall frame (at point b, matching city/core/geo.ts wallFrame). */
  readonly x: number;
  readonly z: number;
  /** Unit right vector along wall as seen from outside (from b toward a). */
  readonly rx: number;
  readonly rz: number;
  /** Unit outward normal in XZ plane. */
  readonly nx: number;
  readonly nz: number;
  readonly length: number;
  /** Lowest terrain height sampled along this wall (metres). */
  readonly lowY: number;
  /** Terrain height at wall midpoint 0.5m outside (metres). */
  readonly midY: number;
  /** Clearance from wall midpoint outward to nearest drivable roadway kerb (metres, Infinity if > 20m). */
  readonly roadClearance: number;
}

export interface CornerInfo {
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly prevWall: WallSegment;
  readonly nextWall: WallSegment;
  readonly convex: boolean;
  /** Exterior turning angle in radians (0 = straight, PI/2 = 90 deg corner). */
  readonly turnRad: number;
  /** Outward unit bisector in XZ plane. */
  readonly bisectorX: number;
  readonly bisectorZ: number;
}

export interface ClassifiedBuilding {
  readonly id: string;
  readonly info: BuildingInfo;
  readonly known: KnownCampus;
  readonly idiom: ArchIdiom;
  /** Clean building name for entrance plaques, or null when unnamed. */
  readonly name: string | null;
  readonly ring: readonly Point2[];
  readonly holes: readonly (readonly Point2[])[];
  readonly centerX: number;
  readonly centerZ: number;
  readonly boundingRadius: number;
  readonly chunk: ChunkKey;
  readonly baseY: number;
  readonly streetY: number;
  readonly firstY: number;
  readonly floorH: number;
  readonly roofY: number;
  readonly parapetTopY: number;
  readonly levels: number;
  readonly roofStyle: Roof;
  readonly walls: readonly WallSegment[];
  readonly corners: readonly CornerInfo[];
  readonly frontWall: WallSegment;
  /** Door center along frontWall (u from 0 to frontWall.length). */
  readonly doorU: number;
  /** Clearance from front entrance outward to nearest drivable road kerb (metres). */
  readonly frontRoadClearance: number;
  readonly skinColor: number;
  readonly stoneColor: number;
  readonly metalColor: number;
}

export interface InstanceRecord {
  readonly matrix: Matrix4;
  readonly color?: number;
  readonly buildingId: string;
  readonly chunk: ChunkKey;
  readonly centerX: number;
  readonly centerZ: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly minY: number;
  readonly maxY: number;
  /** Outward distance of the element's wall-facing back plane from the building wall (metres), if wall-mounted. */
  readonly wallOffset?: number;
}

export function ringSignedArea(ring: readonly Point2[]): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return s / 2;
}

export function cleanPolygonRing(ring: readonly Point2[]): Point2[] {
  const out: Point2[] = [];
  for (const p of ring) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(prev[0] - p[0], prev[1] - p[1]) > 0.02) {
      out.push([p[0], p[1]]);
    }
  }
  while (out.length > 1) {
    const first = out[0]!;
    const last = out[out.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 0.02) out.pop();
    else break;
  }
  return out;
}

export function pointInRing(x: number, z: number, ring: readonly Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0];
    const zi = ring[i]![1];
    const xj = ring[j]![0];
    const zj = ring[j]![1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointToSegmentDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const q = dx * dx + dz * dz;
  const t = q > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / q)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

/** True when (x, z) lies strictly inside the outer ring, outside holes, and at least margin metres from every edge. */
export function pointInsideBuilding(
  x: number,
  z: number,
  ring: readonly Point2[],
  holes: readonly (readonly Point2[])[],
  margin: number,
): boolean {
  if (!pointInRing(x, z, ring)) return false;
  for (const h of holes) {
    if (pointInRing(x, z, h)) return false;
  }
  if (margin <= 0) return true;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    if (pointToSegmentDist(x, z, a[0], a[1], b[0], b[1]) < margin) return false;
  }
  for (const h of holes) {
    for (let i = 0; i < h.length; i++) {
      const a = h[i]!;
      const b = h[(i + 1) % h.length]!;
      if (pointToSegmentDist(x, z, a[0], a[1], b[0], b[1]) < margin) return false;
    }
  }
  return true;
}

/** Distance from (x, z) to the nearest drivable roadway kerb (negative = inside roadway, Infinity = > 20m away). */
export function roadClearanceAt(world: WorldQuery, x: number, z: number): number {
  const hit = world.nearestRoad(x, z, { drivable: true, maxDistance: 20 });
  if (!hit) return Infinity;
  return hit.distance - hit.width / 2;
}

/** World coordinates of a local point (u along wall, v absolute Y, w outward normal) on a wall segment. */
export function wallPoint(
  w: Pick<WallSegment, 'x' | 'z' | 'rx' | 'rz' | 'nx' | 'nz'>,
  u: number,
  v: number,
  outward: number,
): readonly [number, number, number] {
  return [
    w.x + w.rx * u + w.nx * outward,
    v,
    w.z + w.rz * u + w.nz * outward,
  ];
}

const _right = new Vector3();
const _up = new Vector3();
const _out = new Vector3();
const _pos = new Vector3();
const _scale = new Vector3();
const _rot = new Matrix4();

/**
 * Builds a right-handed world Matrix4 aligned to a wall frame:
 * local +X = along wall (rx, 0, rz), local +Y = up (0, 1, 0), local +Z = outward normal (nx, 0, nz).
 */
export function makeWallBoxMatrix(
  w: Pick<WallSegment, 'x' | 'z' | 'rx' | 'rz' | 'nx' | 'nz'>,
  u: number,
  centerY: number,
  centerOutward: number,
  sx: number,
  sy: number,
  sz: number,
  tiltXRad = 0,
): Matrix4 {
  _right.set(w.rx, 0, w.rz);
  _up.set(0, 1, 0);
  _out.set(w.nx, 0, w.nz);
  const m = new Matrix4().makeBasis(_right, _up, _out);
  if (tiltXRad !== 0) {
    _rot.makeRotationX(tiltXRad);
    m.multiply(_rot);
  }
  _scale.set(sx, sy, sz);
  m.scale(_scale);
  _pos.set(
    w.x + w.rx * u + w.nx * centerOutward,
    centerY,
    w.z + w.rz * u + w.nz * centerOutward,
  );
  m.setPosition(_pos);
  return m;
}

/** Builds a world Matrix4 at (x, y, z) rotated around Y by yawRad (and optional X tilt) with scale (sx, sy, sz). */
export function makeWorldBoxMatrix(
  x: number,
  y: number,
  z: number,
  yawRad: number,
  sx: number,
  sy: number,
  sz: number,
  tiltXRad = 0,
): Matrix4 {
  const m = new Matrix4().makeRotationY(yawRad);
  if (tiltXRad !== 0) {
    _rot.makeRotationX(tiltXRad);
    m.multiply(_rot);
  }
  _scale.set(sx, sy, sz);
  m.scale(_scale);
  m.setPosition(x, y, z);
  return m;
}

/** Matches src/city/buildings/plan.ts storeysIn so floor bands align with the city shell. */
function fitStoreys(usable: number, floor: number, first: number): { n: number; firstH: number; floorH: number } {
  const n = Math.max(1, Math.round((usable - first) / floor) + 1);
  const k = usable / (first + (n - 1) * floor);
  const firstH = n === 1 ? usable : first * k;
  const floorH = n > 1 ? (usable - firstH) / (n - 1) : usable;
  return { n, firstH, floorH };
}

function deterministicHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function selectFrontWall(
  walls: readonly WallSegment[],
  known: KnownCampus,
): { frontWall: WallSegment; doorU: number } {
  if (known.at) {
    const [tx, tz] = known.at;
    let best = walls[0]!;
    let bestD = Infinity;
    for (const w of walls) {
      const d = pointToSegmentDist(tx, tz, w.ax, w.az, w.bx, w.bz);
      if (d < bestD) {
        bestD = d;
        best = w;
      }
    }
    const rawU = (tx - best.x) * best.rx + (tz - best.z) * best.rz;
    const margin = Math.min(1.8, best.length * 0.25);
    const doorU = Math.max(margin, Math.min(best.length - margin, rawU));
    return { frontWall: best, doorU };
  }

  let candidates = walls;
  if (known.front !== undefined) {
    const a = (known.front * Math.PI) / 180;
    const dirX = Math.sin(a);
    const dirZ = -Math.cos(a);
    const aligned = walls.filter((w) => w.nx * dirX + w.nz * dirZ > 0.65 && w.length >= 4);
    if (aligned.length > 0) candidates = aligned;
  }

  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const w of candidates) {
    // Prefer longer facades with comfortable clearance from roads (not cramped alleys, not inside roads).
    const roadBonus = Number.isFinite(w.roadClearance)
      ? (w.roadClearance >= 1.5 && w.roadClearance <= 16 ? 8 : w.roadClearance < 0.8 ? -12 : 2)
      : 0;
    const score = Math.min(w.length, 48) + roadBonus;
    if (score > bestScore) {
      bestScore = score;
      best = w;
    }
  }
  return { frontWall: best, doorU: best.length * 0.5 };
}

function safeTerrainHeight(world: WorldQuery, x: number, z: number, fallback: number): number {
  const h = world.terrainHeight(x, z);
  return Number.isFinite(h) ? h : fallback;
}

/**
 * Matches world.json building footprints with KNOWN_CAMPUS metadata while strictly excluding
 * PLACE_BUILDING_IDS (dedicated GLB landmarks), residential houses, twin outlines, and shops.
 */
export function classifyCampusBuildings(world: WorldQuery): ClassifiedBuilding[] {
  const result: ClassifiedBuilding[] = [];

  for (const info of world.buildings) {
    const id = info.id as string;
    const known = KNOWN_CAMPUS[id];
    if (!known) continue;
    if (PLACE_ID_SET.has(id) || info.owner === 'place') continue;
    if (known.idiom === 'house') continue;
    if (known.twin !== undefined) continue;
    if (info.kind === 'roof') continue;
    if (SHOPPING_RE.test(info.name ?? '') || SHOPPING_RE.test(known.plaque ?? '')) continue;
    if (known.glazing === 'blank' && known.porch === 'none') continue;

    const ring = cleanPolygonRing(info.ring);
    if (ring.length < 3) continue;
    if (ringSignedArea(ring) < 0) ring.reverse();
    if (Math.abs(ringSignedArea(ring)) < 20) continue;

    const holes = info.holes
      .map(cleanPolygonRing)
      .filter((h) => h.length >= 3)
      .map((h) => (ringSignedArea(h) > 0 ? h.reverse() : h));

    // Centroid and bounding radius
    let sumX = 0;
    let sumZ = 0;
    for (const [x, z] of ring) {
      sumX += x;
      sumZ += z;
    }
    const centerX = sumX / ring.length;
    const centerZ = sumZ / ring.length;
    let boundingRadius = 0;
    for (const [x, z] of ring) {
      boundingRadius = Math.max(boundingRadius, Math.hypot(x - centerX, z - centerZ));
    }

    // Build wall segments matching city/core/geo.ts wallFrame(a, b, 0)
    const walls: WallSegment[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const length = Math.hypot(dx, dz);
      if (length < 0.2) continue;
      const rx = -dx / length;
      const rz = -dz / length;
      const nx = dz / length;
      const nz = -dx / length;

      const samples = Math.max(2, Math.min(8, Math.ceil(length / 4)));
      let lowY = Infinity;
      for (let k = 0; k <= samples; k++) {
        const t = k / samples;
        const sx = a[0] + dx * t;
        const sz = a[1] + dz * t;
        lowY = Math.min(lowY, safeTerrainHeight(world, sx, sz, info.baseY));
      }
      const midX = (a[0] + b[0]) * 0.5 + nx * 0.5;
      const midZ = (a[1] + b[1]) * 0.5 + nz * 0.5;
      const midY = safeTerrainHeight(world, midX, midZ, info.baseY);
      const roadClearance = roadClearanceAt(world, midX, midZ);

      walls.push({
        index: walls.length,
        ax: a[0],
        az: a[1],
        bx: b[0],
        bz: b[1],
        x: b[0],
        z: b[1],
        rx,
        rz,
        nx,
        nz,
        length,
        lowY,
        midY,
        roadClearance,
      });
    }
    if (walls.length < 3) continue;

    // Exterior corners
    const corners: CornerInfo[] = [];
    for (let i = 0; i < walls.length; i++) {
      const prevWall = walls[(i + walls.length - 1) % walls.length]!;
      const nextWall = walls[i]!;
      // Corner vertex is shared between prevWall.b and nextWall.a
      const cx = nextWall.ax;
      const cz = nextWall.az;
      const d0x = -prevWall.rx;
      const d0z = -prevWall.rz;
      const d1x = -nextWall.rx;
      const d1z = -nextWall.rz;
      const cross = d0x * d1z - d0z * d1x;
      const dot = Math.max(-1, Math.min(1, d0x * d1x + d0z * d1z));
      const turnRad = Math.acos(dot);
      const convex = cross > 0.22;
      const bxRaw = prevWall.nx + nextWall.nx;
      const bzRaw = prevWall.nz + nextWall.nz;
      const bl = Math.hypot(bxRaw, bzRaw) || 1;
      const groundY = safeTerrainHeight(world, cx, cz, info.baseY);

      corners.push({
        x: cx,
        z: cz,
        groundY,
        prevWall,
        nextWall,
        convex,
        turnRad,
        bisectorX: bxRaw / bl,
        bisectorZ: bzRaw / bl,
      });
    }

    const { frontWall, doorU } = selectFrontWall(walls, known);
    const [doorOutX, , doorOutZ] = wallPoint(frontWall, doorU, 0, 0.6);
    const streetY = safeTerrainHeight(world, doorOutX, doorOutZ, frontWall.midY);
    const frontRoadClearance = roadClearanceAt(world, doorOutX, doorOutZ);

    let minCornerY = info.baseY;
    for (const c of corners) minCornerY = Math.min(minCornerY, c.groundY);
    const baseY = Number.isFinite(minCornerY) ? minCornerY : streetY;

    const rawLevels = Math.max(1, known.levels ?? info.levels);
    const rawFloor = known.floor ?? 3.6;
    const rawFirst = known.first ?? rawFloor * 1.15;
    const formulaHeight = rawFirst + Math.max(0, rawLevels - 1) * rawFloor;

    let roofY: number;
    if (known.height !== undefined) {
      roofY = streetY + known.height;
    } else if (Number.isFinite(info.roofY) && info.roofY > streetY + 2.6) {
      roofY = info.roofY;
    } else {
      roofY = streetY + Math.max(2.6, formulaHeight);
    }

    const usable = Math.max(2.6, roofY - streetY);
    const { n: levels, firstH, floorH } = fitStoreys(usable, rawFloor, rawFirst);
    const firstY = streetY + firstH;

    const idiom: ArchIdiom =
      known.idiom ?? idiomOf(known.plaque ?? info.name, centerX, levels, deterministicHash(id));

    const roofStyle: Roof = known.roof ?? (idiom === 'gothic' ? 'pitched' : 'flat');
    const parapet = roofStyle !== 'flat' && !known.battlements ? 0.12 : 0.95;
    const parapetTopY = roofY + parapet;

    const rawPlaque = known.plaque !== undefined ? known.plaque.trim() || null : plaqueOf(info.name);
    const name = rawPlaque && rawPlaque.length > 0 ? rawPlaque : null;

    const skinColor = known.skin?.[1] ?? (idiom === 'gothic' ? 0xc8c1b4 : idiom === 'brick' ? 0xa96c57 : 0xd3cfc8);
    const stoneColor = known.stone ?? (idiom === 'gothic' ? 0xd9d2c4 : 0xd5cfc4);
    const metalColor = known.metal ?? (idiom === 'gothic' ? 0x2f3132 : idiom === 'brick' ? 0x454a4d : 0x526470);

    result.push({
      id,
      info,
      known,
      idiom,
      name,
      ring,
      holes,
      centerX,
      centerZ,
      boundingRadius,
      chunk: info.chunk,
      baseY,
      streetY,
      firstY,
      floorH,
      roofY,
      parapetTopY,
      levels,
      roofStyle,
      walls,
      corners,
      frontWall,
      doorU,
      frontRoadClearance,
      skinColor,
      stoneColor,
      metalColor,
    });
  }

  return result;
}
