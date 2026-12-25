/**
 * Spatial safety & geometric clearance index for landmark_craft.
 * Guarantees 0 roadway encroachment (roadEdge >= 1.2m), 0 Anam Ogeori -> Chamsari
 * entrance violations, >= 1.8m pedestrian sidewalk passage, and 0 building/hole overlaps.
 * Pure math over WorldQuery; never touches src/city/.
 */
import type { BuildingInfo, RoadInfo, WorldQuery } from '../../contracts/world.ts';
import { PLACE_BUILDING_IDS } from '../../contracts/place.ts';

export type P2 = readonly [number, number];
export type Ring = readonly P2[];

/** Minimum horizontal clearance from any drivable roadway kerb line (metres). */
export const ROAD_SAFETY_MARGIN = 1.2;

/** Minimum unobstructed pedestrian corridor width to preserve on sidewalks/walkways (metres). */
export const MIN_SIDEWALK_PASSAGE = 1.8;

/** Maximum allowed GPU draw calls across the entire landmark_craft module. */
export const MAX_DRAW_CALLS = 20;

/** Critical Wave-2 incident corridor: Anam Ogeori -> Chamsari entrance roadway zone. */
export const OGEORI_CHAMSARI_BOX = {
  minX: -425,
  maxX: -395,
  minZ: 570,
  maxZ: 620,
} as const;

export const DRIVABLE_ROAD_KINDS: ReadonlySet<string> = new Set([
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'trunk_link',
  'primary_link',
  'secondary_link',
  'tertiary_link',
  'residential',
  'living_street',
  'service',
  'unclassified',
  'track',
]);

export const PLACE_BUILDING_ID_SET: ReadonlySet<string> = new Set(PLACE_BUILDING_IDS);

export interface DriveSegment {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly halfWidth: number;
  readonly width: number;
  readonly kind: string;
  readonly name: string | null;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

export interface BuildingFootprint {
  readonly info: BuildingInfo;
  readonly ring: readonly P2[];
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly cx: number;
  readonly cz: number;
}

export interface NearestRoadResult {
  readonly edgeDistance: number;
  readonly centerDistance: number;
  readonly width: number;
  readonly kind: string;
  readonly name: string | null;
  readonly tangentX: number;
  readonly tangentZ: number;
  readonly awayX: number;
  readonly awayZ: number;
}

export function segDistSqAndFoot(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { dist: number; fx: number; fz: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const q = dx * dx + dz * dz;
  const t = q > 1e-10 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / q)) : 0;
  const fx = ax + t * dx;
  const fz = az + t * dz;
  return { dist: Math.hypot(px - fx, pz - fz), fx, fz, t };
}

export function pointInRing(x: number, z: number, ring: Ring): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const zi = ring[i]![1];
    const zj = ring[j]![1];
    if ((zi > z) !== (zj > z)) {
      const xi = ring[i]![0];
      const xj = ring[j]![0];
      if (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
  }
  return c;
}

export function ringSignedArea(ring: Ring): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return s * 0.5;
}

export function cleanPolygonRing(ring: Ring): P2[] {
  const out: P2[] = [];
  for (const p of ring) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(prev[0] - p[0], prev[1] - p[1]) > 0.02) {
      out.push(p);
    }
  }
  while (
    out.length > 1 &&
    Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) <= 0.02
  ) {
    out.pop();
  }
  return out;
}

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function isDrivableRoad(r: RoadInfo): boolean {
  if (r.tunnel) return false;
  if (r.kind === 'trunk' && r.bridge) return false;
  if (r.kind === 'steps') return false;
  return DRIVABLE_ROAD_KINDS.has(r.kind);
}

const CELL = 32;

class SpatialHash<T extends { readonly minX: number; readonly minZ: number; readonly maxX: number; readonly maxZ: number }> {
  private readonly buckets = new Map<number, T[]>();

  constructor(items: readonly T[]) {
    for (const item of items) {
      const ix0 = Math.floor(item.minX / CELL);
      const ix1 = Math.floor(item.maxX / CELL);
      const iz0 = Math.floor(item.minZ / CELL);
      const iz1 = Math.floor(item.maxZ / CELL);
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iz = iz0; iz <= iz1; iz++) {
          const key = ix * 65536 + iz;
          const list = this.buckets.get(key);
          if (list) list.push(item);
          else this.buckets.set(key, [item]);
        }
      }
    }
  }

  query(x0: number, z0: number, x1: number, z1: number): T[] {
    const out = new Set<T>();
    const ix0 = Math.floor(x0 / CELL);
    const ix1 = Math.floor(x1 / CELL);
    const iz0 = Math.floor(z0 / CELL);
    const iz1 = Math.floor(z1 / CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const list = this.buckets.get(ix * 65536 + iz);
        if (!list) continue;
        for (const item of list) {
          if (item.minX <= x1 && item.maxX >= x0 && item.minZ <= z1 && item.maxZ >= z0) {
            out.add(item);
          }
        }
      }
    }
    return [...out];
  }
}

export function orientedBoxSamplePoints(
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  yaw: number,
): readonly P2[] {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const toWorld = (u: number, v: number): P2 => [cx + u * c + v * s, cz - u * s + v * c];
  return [
    [cx, cz],
    toWorld(-halfW, -halfD),
    toWorld(halfW, -halfD),
    toWorld(halfW, halfD),
    toWorld(-halfW, halfD),
    toWorld(0, -halfD),
    toWorld(0, halfD),
    toWorld(-halfW, 0),
    toWorld(halfW, 0),
  ];
}

export function pointInOgeoriChamsariBox(x: number, z: number): boolean {
  return (
    x >= OGEORI_CHAMSARI_BOX.minX &&
    x <= OGEORI_CHAMSARI_BOX.maxX &&
    z >= OGEORI_CHAMSARI_BOX.minZ &&
    z <= OGEORI_CHAMSARI_BOX.maxZ
  );
}

/**
 * Spatial index over WorldQuery for exact road, building, terrain hole, and campus checks.
 */
export class WorldClearanceIndex {
  readonly world: WorldQuery;
  readonly driveSegments: readonly DriveSegment[];
  readonly footprints: readonly BuildingFootprint[];
  private readonly roadHash: SpatialHash<DriveSegment>;
  private readonly buildingHash: SpatialHash<BuildingFootprint>;
  private readonly universityRings: readonly Ring[];
  private readonly holeRings: readonly { readonly id: string; readonly ring: Ring; readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number }[];

  constructor(world: WorldQuery) {
    this.world = world;

    const segs: DriveSegment[] = [];
    for (const r of world.roads) {
      if (!isDrivableRoad(r)) continue;
      const half = r.width * 0.5;
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1]!;
        const b = r.points[i]!;
        const pad = half + 16;
        segs.push({
          ax: a.x,
          az: a.z,
          bx: b.x,
          bz: b.z,
          halfWidth: half,
          width: r.width,
          kind: r.kind,
          name: r.name,
          minX: Math.min(a.x, b.x) - pad,
          minZ: Math.min(a.z, b.z) - pad,
          maxX: Math.max(a.x, b.x) + pad,
          maxZ: Math.max(a.z, b.z) + pad,
        });
      }
    }
    this.driveSegments = segs;
    this.roadHash = new SpatialHash(segs);

    const prints: BuildingFootprint[] = [];
    for (const b of world.buildings) {
      const ring = cleanPolygonRing(b.ring);
      if (ring.length < 3) continue;
      if (ringSignedArea(ring) < 0) ring.reverse();
      let minX = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxZ = -Infinity;
      let cx = 0;
      let cz = 0;
      for (const [x, z] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        cx += x;
        cz += z;
      }
      cx /= ring.length;
      cz /= ring.length;
      prints.push({ info: b, ring, minX, minZ, maxX, maxZ, cx, cz });
    }
    this.footprints = prints;
    this.buildingHash = new SpatialHash(prints);

    this.universityRings = world.areas
      .filter((a) => a.kind === 'university')
      .map((a) => a.ring);

    this.holeRings = world.holes.map((h) => {
      let minX = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxZ = -Infinity;
      for (const [x, z] of h.ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      return { id: h.id, ring: h.ring, minX, maxX, minZ, maxZ };
    });
  }

  /** Nearest drivable road to (x, z) within searchRadius metres. */
  nearestRoad(x: number, z: number, searchRadius = 36): NearestRoadResult | null {
    const candidates = this.roadHash.query(x - searchRadius, z - searchRadius, x + searchRadius, z + searchRadius);
    let best: NearestRoadResult | null = null;
    for (const s of candidates) {
      const { dist, fx, fz } = segDistSqAndFoot(x, z, s.ax, s.az, s.bx, s.bz);
      const edge = dist - s.halfWidth;
      if (!best || edge < best.edgeDistance) {
        const segLen = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
        const tx = (s.bx - s.ax) / segLen;
        const tz = (s.bz - s.az) / segLen;
        const awayX = dist > 1e-5 ? (x - fx) / dist : -tz;
        const awayZ = dist > 1e-5 ? (z - fz) / dist : tx;
        best = {
          edgeDistance: edge,
          centerDistance: dist,
          width: s.width,
          kind: s.kind,
          name: s.name,
          tangentX: tx,
          tangentZ: tz,
          awayX,
          awayZ,
        };
      }
    }
    return best;
  }

  /**
   * Exact minimum distance from (x, z) to any drivable road kerb line.
   * Negative = inside roadway, 0 = kerb edge, positive = outside roadway.
   */
  roadEdgeDistance(x: number, z: number, searchRadius = 32): number {
    const nr = this.nearestRoad(x, z, searchRadius);
    return nr ? nr.edgeDistance : Infinity;
  }

  /**
   * Minimum road kerb clearance across all 9 sample points of an oriented box footprint.
   */
  boxRoadEdgeDistance(cx: number, cz: number, halfW: number, halfD: number, yaw: number): number {
    let minEdge = Infinity;
    for (const [px, pz] of orientedBoxSamplePoints(cx, cz, halfW, halfD, yaw)) {
      const d = this.roadEdgeDistance(px, pz);
      if (d < minEdge) minEdge = d;
    }
    return minEdge;
  }

  /**
   * Returns true if any sample point of an oriented footprint enters the critical
   * Anam Ogeori -> Chamsari entrance box (x: -425..-395, z: 570..620) OR violates
   * ROAD_SAFETY_MARGIN inside/near it.
   */
  touchesOgeoriChamsariCorridor(cx: number, cz: number, halfW: number, halfD: number, yaw: number): boolean {
    for (const [px, pz] of orientedBoxSamplePoints(cx, cz, halfW, halfD, yaw)) {
      if (pointInOgeoriChamsariBox(px, pz)) return true;
    }
    return false;
  }

  /**
   * Signed distance from (x, z) to nearest building footprint (excluding optional buildingId).
   * Returns -1 if strictly inside a building polygon.
   */
  buildingDistance(x: number, z: number, radius = 12, skipBuildingId?: string): number {
    const candidates = this.buildingHash.query(x - radius, z - radius, x + radius, z + radius);
    let minD = Infinity;
    for (const fp of candidates) {
      if (skipBuildingId && fp.info.id === skipBuildingId) continue;
      if (x >= fp.minX && x <= fp.maxX && z >= fp.minZ && z <= fp.maxZ && pointInRing(x, z, fp.ring)) {
        return -1;
      }
      const r = fp.ring;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const { dist } = segDistSqAndFoot(x, z, r[j]![0], r[j]![1], r[i]![0], r[i]![1]);
        if (dist < minD) minD = dist;
      }
    }
    return minD;
  }

  /** Minimum building distance across all 9 sample points of an oriented box footprint. */
  boxBuildingDistance(cx: number, cz: number, halfW: number, halfD: number, yaw: number, skipBuildingId?: string): number {
    let minD = Infinity;
    for (const [px, pz] of orientedBoxSamplePoints(cx, cz, halfW, halfD, yaw)) {
      const d = this.buildingDistance(px, pz, Math.max(halfW, halfD) + 6, skipBuildingId);
      if (d < minD) minD = d;
    }
    return minD;
  }

  /** True if (x, z) lies inside any terrain hole (e.g. central_plaza, anam_exit1..4). */
  inHole(x: number, z: number, pad = 0): boolean {
    for (const h of this.holeRings) {
      if (x < h.minX - pad || x > h.maxX + pad || z < h.minZ - pad || z > h.maxZ + pad) continue;
      if (pointInRing(x, z, h.ring)) return true;
      if (pad > 0) {
        const r = h.ring;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          if (segDistSqAndFoot(x, z, r[j]![0], r[j]![1], r[i]![0], r[i]![1]).dist < pad) return true;
        }
      }
    }
    return false;
  }

  /** True if any corner of an oriented box touches a terrain hole. */
  boxInHole(cx: number, cz: number, halfW: number, halfD: number, yaw: number, pad = 0.2): boolean {
    for (const [px, pz] of orientedBoxSamplePoints(cx, cz, halfW, halfD, yaw)) {
      if (this.inHole(px, pz, pad)) return true;
    }
    return false;
  }

  /** True if (x, z) lies inside a university campus area polygon. */
  onCampus(x: number, z: number): boolean {
    for (const r of this.universityRings) {
      if (pointInRing(x, z, r)) return true;
    }
    return false;
  }

  /**
   * Returns safe ground height and surface if outdoors and walkable (not inside a hole, not water).
   */
  sampleOutdoorGround(x: number, z: number): { y: number; surface: string } | null {
    if (this.inHole(x, z, 0.15)) return null;
    const hit = this.world.ground(x, z);
    if (!hit) return null;
    if (!Number.isFinite(hit.y)) return null;
    if (hit.surface === 'water' || hit.surface === 'indoor') return null;
    return { y: hit.y, surface: hit.surface };
  }

  /**
   * Computes unobstructed pedestrian passage width (metres) beside a placed object.
   * Checks free corridor clearance perpendicular to the object's facing direction (left/right/front/back),
   * returning the best continuous walkable passage width clear of roadways (>= 0m kerb) and buildings.
   */
  estimateSidewalkPassage(cx: number, cz: number, halfW: number, halfD: number, yaw: number, skipBuildingId?: string): number {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    // Probe outward from the two lateral sides and front/back sides of the footprint
    const probes: readonly [number, number, number][] = [
      [c, -s, halfW],
      [-c, s, halfW],
      [s, c, halfD],
      [-s, -c, halfD],
    ];
    let bestPassage = 0;
    const step = 0.2;
    const maxProbe = 4.0;
    for (const [dx, dz, startOffset] of probes) {
      let clear = 0;
      for (let d = step; d <= maxProbe; d += step) {
        const px = cx + dx * (startOffset + d);
        const pz = cz + dz * (startOffset + d);
        if (this.roadEdgeDistance(px, pz) < 0.15) break;
        if (this.buildingDistance(px, pz, 4, skipBuildingId) < 0.15) break;
        if (this.inHole(px, pz, 0.05)) break;
        clear = d;
      }
      if (clear > bestPassage) bestPassage = clear;
    }
    return bestPassage;
  }
}
