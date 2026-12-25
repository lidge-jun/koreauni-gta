import type { Vec3 } from './math.ts';

export type BuildingId = string & { readonly __b: 'building' };
export type RoadId = string & { readonly __b: 'road' };
export type ChunkKey = `${number}_${number}`;
/** Metres. Chunk key is floor(x / CHUNK) _ floor(z / CHUNK). */
export const CHUNK = 128;
export const chunkOf = (x: number, z: number): ChunkKey => `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;

export type Surface = 'asphalt' | 'sidewalk' | 'stone' | 'grass' | 'dirt' | 'stairs' | 'water' | 'indoor' | 'ice';

export interface SurfaceParams {
  wheelFrictionSlip: number;
  wheelSideStiffness: number;
  /** m/s^2 */ footAccel: number;
  /** m/s^2 */ footBrake: number;
  colliderFriction: number;
}
export interface GroundHit { y: number; normal: Vec3; surface: Surface; placeId: string | null }

export interface RoadHit {
  roadId: RoadId; kind: string; name: string | null;
  segment: number; t: number;
  point: Vec3; tangent: Vec3;
  /** Metres from the query point to the centreline. */ distance: number;
  /** Metres, kerb to kerb. */ width: number;
  oneway: boolean;
}
export interface RoadFilter { drivable?: boolean; mainComponentOnly?: boolean; /** metres */ maxDistance?: number }

export interface RoadInfo {
  id: RoadId; kind: string; name: string | null; width: number; lanes: number;
  oneway: boolean; bridge: boolean; tunnel: boolean;
  /** Centreline draped on the terrain. */ points: readonly Vec3[];
}
export interface BuildingInfo {
  id: BuildingId; name: string | null; kind: string;
  source: 'osm' | 'overture' | 'vworld' | 'survey'; heightSource: 'height' | 'levels' | 'estimated';
  /** Lowest and highest terrain height under the outline, and roof height, all absolute metres. */
  baseY: number; topGroundY: number; roofY: number;
  levels: number; area: number;
  ring: readonly (readonly [number, number])[];
  holes: readonly (readonly (readonly [number, number])[])[];
  chunk: ChunkKey;
  /** 'place' buildings are drawn and collided by their place module, never by the generic city. */
  owner: 'city' | 'place';
  poiIds: readonly string[];
}
export interface PoiInfo { id: string; name: string; kind: string; position: Vec3; building: BuildingId | null; /** false for medical, religious, funeral, office and personal names */ signAllowed: boolean }
export interface AreaInfo { id: string; kind: string; name: string | null; ring: readonly (readonly [number, number])[] }
export interface PointInfo { kind: 'crossing' | 'traffic_signals' | 'bus_stop' | 'street_lamp' | 'subway_entrance' | 'tree'; name: string | null; ref: string | null; position: Vec3 }

/** A walkable surface that is not the terrain, such as a room, a basement or an ice sheet. */
export interface FloorSpec {
  id: string; y: number; surface: Surface;
  ring: readonly (readonly [number, number])[];
  /** Absolute height of the ceiling. The floor answers only for query heights below it. */ ceilingY: number;
}
/** Opening in the terrain. Renderer and physics both leave these cells out. */
export interface TerrainHole { id: string; ring: readonly (readonly [number, number])[] }

export interface TerrainGrid { readonly x0: number; readonly z0: number; readonly step: number; readonly nx: number; readonly nz: number; /** Row-major h[iz * nx + ix], metres. */ readonly h: Float32Array }

export interface WorldQuery {
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  readonly terrain: TerrainGrid;
  readonly buildings: readonly BuildingInfo[];
  readonly roads: readonly RoadInfo[];
  readonly pois: readonly PoiInfo[];
  readonly areas: readonly AreaInfo[];
  readonly points: readonly PointInfo[];
  readonly holes: readonly TerrainHole[];
  readonly attribution: readonly string[];
  /** Each grid cell is split along the (x0,z1)-(x1,z0) diagonal, as in Rapier height fields. */
  terrainHeight(x: number, z: number): number;
  /** Highest walkable surface at or below fromY + 0.5. Without fromY: the top surface outdoors. */
  ground(x: number, z: number, fromY?: number): GroundHit | null;
  surfaceParams(s: Surface): SurfaceParams;
  nearestRoad(x: number, z: number, f?: RoadFilter): RoadHit | null;
  /** Shortest drivable path that respects one-way streets, or a walking path. */
  route(from: Vec3, to: Vec3, mode: 'drive' | 'walk'): readonly Vec3[] | null;
  building(id: BuildingId): BuildingInfo | null;
  buildingAt(x: number, z: number): BuildingInfo | null;
  buildingsIn(x: number, z: number, r: number, out: BuildingInfo[]): number;
  findByName(name: string): readonly BuildingInfo[];
  registerFloor(placeId: string, floor: FloorSpec): () => void;
}
