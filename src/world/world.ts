import { NavEdgeFlag, NavNodeFlag, NAV_EDGE_WORDS as EW, NAV_NODE_WORDS as NW } from '../contracts/nav.ts';
import type { Vec3 } from '../contracts/math.ts';
import { PLACE_BUILDING_IDS } from '../contracts/place.ts';
import {
  chunkOf, type AreaInfo, type BuildingId, type BuildingInfo, type FloorSpec, type GroundHit, type PointInfo, type PoiInfo, type RoadFilter,
  type RoadHit, type RoadId, type RoadInfo, type Surface, type SurfaceParams, type TerrainGrid, type TerrainHole, type WorldQuery,
} from '../contracts/world.ts';
import type { WorldFile } from './data.ts';
import { BoxGrid, insideRing, project, type Ring } from './geometry.ts';
import { readNav, type Nav } from './nav.ts';
import { Router } from './route.ts';
import { areaSurface, DEFAULT_SURFACE, roadSurface, SURFACE_PARAMS } from './surface.ts';

/** Tolerance above the query height, from the WorldQuery contract. */
const STEP_UP = 0.5;
/** Floors with a ceiling this high count as outdoors and answer queries without a height. */
const OPEN_AIR = 1000;
/** Margin of a box that only rejects points early, metres. Covers the rounding of Float32Array boxes. */
const BOX_PAD = 0.01;

export interface UndergroundOutline { readonly id: string; readonly name: string | null; readonly levels: number; readonly ring: Ring }
/** WorldQuery plus data that the shared contract does not carry yet. */
export interface World extends WorldQuery {
  readonly nav: Nav;
  readonly underground: readonly UndergroundOutline[];
}

const boxOf = (rings: readonly Ring[], out: Float32Array, pad = 0): void => {
  rings.forEach((r, i) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, z] of r) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); }
    out.set([a - pad, b - pad, c + pad, d + pad], i * 4);
  });
};
const ringArea = (r: Ring): number => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
/** True when the point lies outside box i of a flat table. */
const outsideBox = (x: number, z: number, boxes: Float32Array, i: number): boolean => { const o = i * 4; return x < boxes[o] || z < boxes[o + 1] || x > boxes[o + 2] || z > boxes[o + 3]; };

/** Builds the whole query object from world.json and nav.bin. Works in the browser and in Node. */
export function createWorld(file: WorldFile, navBuffer: ArrayBuffer): World {
  const nav = readNav(navBuffer), terrain: TerrainGrid = nav.terrain, { x0, z0, step, nx, nz, h } = terrain;
  const bounds = { minX: x0, minZ: z0, maxX: x0 + (nx - 1) * step, maxZ: z0 + (nz - 1) * step };
  const inBounds = (x: number, z: number): boolean => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;

  // Height on the triangles of a Rapier height field.
  const cell = { a: 0, b: 0, c: 0, d: 0, fx: 0, fz: 0 };
  const locate = (x: number, z: number): void => {
    const gx = Math.max(0, Math.min(nx - 1, (x - x0) / step)), gz = Math.max(0, Math.min(nz - 1, (z - z0) / step));
    const i = Math.min(nx - 2, Math.floor(gx)), j = Math.min(nz - 2, Math.floor(gz)), k = j * nx + i;
    cell.a = h[k]; cell.b = h[k + 1]; cell.c = h[k + nx]; cell.d = h[k + nx + 1]; cell.fx = gx - i; cell.fz = gz - j;
  };
  const terrainHeight = (x: number, z: number): number => {
    locate(x, z);
    const { a, b, c, d, fx, fz } = cell;
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  };

  const placeIds = new Set(PLACE_BUILDING_IDS), poisOf = new Map<string, string[]>();
  const pois: PoiInfo[] = file.pois.map((p) => {
    if (p.building !== null) poisOf.set(p.building, [...(poisOf.get(p.building) ?? []), p.id]);
    return { id: p.id, name: p.name, kind: p.kind, position: { x: p.p[0], y: terrainHeight(p.p[0], p.p[1]), z: p.p[1] }, building: p.building as BuildingId | null, signAllowed: p.sign };
  });
  const buildings: BuildingInfo[] = file.buildings.map((b) => {
    const cx = b.ring.reduce((s, p) => s + p[0], 0) / b.ring.length, cz = b.ring.reduce((s, p) => s + p[1], 0) / b.ring.length;
    return {
      id: b.id as BuildingId, name: b.name, kind: b.kind, source: b.source, heightSource: b.heightSource, baseY: b.baseY, topGroundY: b.topGroundY, roofY: b.roofY,
      levels: b.levels, area: b.area, ring: b.ring, holes: b.holes, chunk: chunkOf(cx, cz), owner: placeIds.has(b.id) ? 'place' : 'city', poiIds: poisOf.get(b.id) ?? [],
    };
  });
  const byId = new Map(buildings.map((b) => [b.id as string, b]));
  if (byId.size !== buildings.length) throw new Error('world.json: duplicate building ids');

  const roads: RoadInfo[] = [];
  // Flat segment table: ax az bx bz, plus road, index within the road, half width, drivable, main network.
  const segXZ: number[] = [], segRoad: number[] = [], segAt: number[] = [], segHalf: number[] = [], segDrive: boolean[] = [], segMain: boolean[] = [];
  for (const r of file.roads) {
    const index = roads.length;
    roads.push({
      id: r.id as RoadId, kind: r.kind, name: r.name, width: r.width, lanes: r.lanes, oneway: r.oneway, bridge: r.bridge, tunnel: r.tunnel,
      points: r.pts.map(([x, z], i) => ({ x, y: r.deck ? r.deck[i] : terrainHeight(x, z), z })),
    });
    if (r.tunnel || r.layer >= 2) continue;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      segXZ.push(...r.pts[i], ...r.pts[i + 1]); segRoad.push(index); segAt.push(i); segHalf.push(r.width / 2);
      segDrive.push(r.drive); segMain.push(typeof r.main === 'string' ? r.main[i] === '1' : r.main === 1);
    }
  }
  const segments = Float64Array.from(segXZ), roadBoxes = new Float32Array(segRoad.length * 4);
  // What surfaceAt reads per segment: padded box, squared half width, surface.
  const roadReach = new Float32Array(segRoad.length * 4), segHalfSq = Float64Array.from(segHalf, (w) => w * w), segSurface = segRoad.map((r) => roadSurface(roads[r].kind));
  for (let i = 0; i < segRoad.length; i++) {
    const [ax, az, bx, bz] = segments.subarray(i * 4, i * 4 + 4), w = segHalf[i];
    roadBoxes.set([Math.min(ax, bx) - w, Math.min(az, bz) - w, Math.max(ax, bx) + w, Math.max(az, bz) + w], i * 4);
    roadReach.set([Math.min(ax, bx) - w - BOX_PAD, Math.min(az, bz) - w - BOX_PAD, Math.max(ax, bx) + w + BOX_PAD, Math.max(az, bz) + w + BOX_PAD], i * 4);
  }
  const roadGrid = new BoxGrid(bounds, 16, roadBoxes);

  const buildingBoxes = new Float32Array(buildings.length * 4); boxOf(buildings.map((b) => b.ring), buildingBoxes);
  const buildingGrid = new BoxGrid(bounds, 32, buildingBoxes);

  const areas: AreaInfo[] = file.areas.map((a) => ({ id: a.id, kind: a.kind, name: a.name, ring: a.ring }));
  // Smaller areas lie on top of larger ones.
  const ground = file.areas.map((a) => ({ ring: a.ring as Ring, size: ringArea(a.ring), surface: areaSurface(a.kind, a.surface, a.name) }))
    .filter((a): a is { ring: Ring; size: number; surface: Surface } => a.surface !== null).sort((p, q) => p.size - q.size);
  const areaBoxes = new Float32Array(ground.length * 4); boxOf(ground.map((a) => a.ring), areaBoxes);
  const areaGrid = new BoxGrid(bounds, 32, areaBoxes);
  // One mark per entry of areaGrid. Where no edge of the outline comes near the cell, the whole cell is inside or outside.
  const EDGE = 0, OUTSIDE = 1, INSIDE = 2, areaCover = new Uint8Array(areaGrid.to(bounds.maxX, bounds.maxZ));
  for (let j = 0; j < areaGrid.nz; j++) for (let i = 0; i < areaGrid.nx; i++) {
    const size = areaGrid.cell, a = areaGrid.x0 + i * size - BOX_PAD, b = areaGrid.z0 + j * size - BOX_PAD, c = a + size + 2 * BOX_PAD, d = b + size + 2 * BOX_PAD, x = (a + c) / 2, z = (b + d) / 2;
    for (let k = areaGrid.from(x, z), end = areaGrid.to(x, z); k < end; k++) {
      const { ring } = ground[areaGrid.item(k)];
      const near = ring.some((p, n) => { const q = ring[(n + 1) % ring.length]; return !(Math.max(p[0], q[0]) < a || Math.max(p[1], q[1]) < b || Math.min(p[0], q[0]) > c || Math.min(p[1], q[1]) > d); });
      areaCover[k] = near ? EDGE : insideRing(x, z, ring) ? INSIDE : OUTSIDE;
    }
  }
  const holes: TerrainHole[] = file.holes.map((x) => ({ id: x.id, ring: x.ring }));
  const holeReach = new Float32Array(holes.length * 4); boxOf(holes.map((o) => o.ring), holeReach, BOX_PAD);
  const holeGrid = new BoxGrid(bounds, 32, holeReach);
  const inHole = (x: number, z: number): boolean => {
    for (let k = holeGrid.from(x, z), end = holeGrid.to(x, z); k < end; k++) {
      const i = holeGrid.item(k);
      if (!outsideBox(x, z, holeReach, i) && insideRing(x, z, holes[i].ring)) return true;
    }
    return false;
  };
  const points: PointInfo[] = file.points.map((p) => ({ kind: p.kind, name: p.name, ref: p.ref, position: { x: p.p[0], y: terrainHeight(p.p[0], p.p[1]), z: p.p[1] } }));

  /** Carriageways cover walkways, walkways cover areas. */
  const surfaceAt = (x: number, z: number): Surface => {
    let walkway: Surface | null = null;
    for (let k = roadGrid.from(x, z), end = roadGrid.to(x, z); k < end; k++) {
      const i = roadGrid.item(k), o = i * 4;
      if (outsideBox(x, z, roadReach, i) || (!segDrive[i] && walkway === 'stairs')) continue;
      const t = project(x, z, segments[o], segments[o + 1], segments[o + 2], segments[o + 3]);
      const dx = segments[o] + (segments[o + 2] - segments[o]) * t - x, dz = segments[o + 1] + (segments[o + 3] - segments[o + 1]) * t - z;
      if (dx * dx + dz * dz > segHalfSq[i]) continue;
      const s = segSurface[i];
      if (segDrive[i]) return s;
      if (walkway === null || s === 'stairs' || walkway === 'dirt') walkway = s;
    }
    if (walkway) return walkway;
    // A cell lists its areas from small to large, so the first hit is the top one.
    for (let k = areaGrid.from(x, z), end = areaGrid.to(x, z); k < end; k++) {
      const cover = areaCover[k];
      if (cover === OUTSIDE) continue;
      const area = ground[areaGrid.item(k)];
      if (cover === INSIDE || insideRing(x, z, area.ring)) return area.surface;
    }
    return DEFAULT_SURFACE;
  };

  // The grid holds positions in floors, in the order of registration. The first query after a change rebuilds it.
  const floors: { readonly placeId: string; readonly floor: FloorSpec; readonly box: Float32Array }[] = [];
  let floorGrid: BoxGrid | null = null, floorDirty = false;
  const indexFloors = (): BoxGrid => {
    const boxes = new Float32Array(floors.length * 4);
    // A NaN side rejects nothing in ground(), so such a box covers every cell in that direction.
    floors.forEach(({ box }, i) => { for (let k = 0; k < 4; k++) boxes[i * 4 + k] = Number.isNaN(box[k]) ? (k < 2 ? -Infinity : Infinity) : box[k]; });
    floorDirty = false;
    return floorGrid = new BoxGrid(bounds, 16, boxes);
  };
  const buildingAt = (x: number, z: number): BuildingInfo | null => {
    if (!inBounds(x, z)) return null;
    for (let k = buildingGrid.from(x, z), end = buildingGrid.to(x, z); k < end; k++) {
      const b = buildings[buildingGrid.item(k)];
      if (insideRing(x, z, b.ring) && !b.holes.some((r) => insideRing(x, z, r))) return b;
    }
    return null;
  };
  /** Whether a building near the point has a city roof between two heights. Most queries at street level can skip the outlines. */
  const roofBetween = (x: number, z: number, above: number, limit: number): boolean => {
    for (let k = buildingGrid.from(x, z), end = buildingGrid.to(x, z); k < end; k++) {
      const b = buildings[buildingGrid.item(k)];
      if (b.roofY <= limit && b.roofY > above && b.owner === 'city') return true;
    }
    return false;
  };
  const router = new Router(nav);

  return {
    nav, bounds, terrain, buildings, roads, pois, areas, points, holes, attribution: file.attribution,
    underground: file.underground.map((u) => ({ id: u.id, name: u.name, levels: u.levels, ring: u.ring })),
    terrainHeight,
    ground(x, z, fromY) {
      if (!inBounds(x, z)) return null;
      const limit = fromY === undefined ? Infinity : fromY + STEP_UP;
      let y = -Infinity, surface: Surface | null = null, placeId: string | null = null, onTerrain = false, sx = 0, sz = 0;
      if (!inHole(x, z)) {
        const g = terrainHeight(x, z);
        if (g <= limit) {
          // The slope comes from the cell that terrainHeight has just found.
          const { a, b, c, d, fx, fz } = cell, lower = fx + fz <= 1;
          y = g; onTerrain = true; sx = (lower ? b - a : d - c) / step; sz = (lower ? c - a : d - b) / step;
        }
      }
      if (floors.length > 0) {
        const grid = floorDirty || floorGrid === null ? indexFloors() : floorGrid;
        for (let k = grid.from(x, z), end = grid.to(x, z); k < end; k++) {
          const f = floors[grid.item(k)];
          if (f.floor.y <= y || f.floor.y > limit) continue;
          if (fromY === undefined ? f.floor.ceilingY < OPEN_AIR : fromY >= f.floor.ceilingY) continue;
          if (outsideBox(x, z, f.box, 0) || !insideRing(x, z, f.floor.ring)) continue;
          y = f.floor.y; surface = f.floor.surface; placeId = f.placeId; onTerrain = false;
        }
      }
      // Roofs can be stood on, but only a query from roof height finds them. Place modules register their own.
      if (fromY !== undefined && limit > y && roofBetween(x, z, y, limit)) {
        const b = buildingAt(x, z);
        if (b && b.owner === 'city' && b.roofY <= limit && b.roofY > y) return { y: b.roofY, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null };
      }
      if (onTerrain) { const m = Math.hypot(sx, 1, sz); return { y, normal: { x: -sx / m, y: 1 / m, z: -sz / m }, surface: surfaceAt(x, z), placeId: null }; }
      return surface === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface, placeId };
    },
    surfaceParams: (s): SurfaceParams => SURFACE_PARAMS[s],
    nearestRoad(x, z, f?: RoadFilter): RoadHit | null {
      const max = f?.maxDistance ?? Infinity, span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) + 400;
      let best = -1, bestD = Infinity, bestT = 0;
      for (let r = Math.min(16, max); ; r = Math.min(r * 2, max)) {
        roadGrid.visit(x - r, z - r, x + r, z + r, (i) => {
          if ((f?.drivable && !segDrive[i]) || (f?.mainComponentOnly && !segMain[i])) return;
          const o = i * 4, t = project(x, z, segments[o], segments[o + 1], segments[o + 2], segments[o + 3]);
          const d = Math.hypot(segments[o] + (segments[o + 2] - segments[o]) * t - x, segments[o + 1] + (segments[o + 3] - segments[o + 1]) * t - z);
          if (d < bestD) { bestD = d; best = i; bestT = t; }
        });
        if (bestD <= r || r >= max || r > span) break;
      }
      if (best < 0 || bestD > max) return null;
      const o = best * 4, r = roads[segRoad[best]], [ax, az, bx, bz] = segments.subarray(o, o + 4), px = ax + (bx - ax) * bestT, pz = az + (bz - az) * bestT;
      const a = r.points[segAt[best]], b = r.points[segAt[best] + 1], L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1;
      return {
        roadId: r.id, kind: r.kind, name: r.name, segment: segAt[best], t: bestT, point: { x: px, y: terrainHeight(px, pz), z: pz },
        tangent: { x: (b.x - a.x) / L, y: (b.y - a.y) / L, z: (b.z - a.z) / L }, distance: bestD, width: r.width, oneway: r.oneway,
      };
    },
    route(from, to, mode) {
      const path = router.route(from, to, mode);
      if (path) for (const p of path) p.y = terrainHeight(p.x, p.z);
      return path;
    },
    building: (id) => byId.get(id) ?? null,
    buildingAt,
    buildingsIn(x, z, r, out) {
      out.length = 0;
      buildingGrid.visit(x - r, z - r, x + r, z + r, (i) => {
        const ring = buildings[i].ring;
        let near = insideRing(x, z, ring);
        for (let k = 0, j = ring.length - 1; !near && k < ring.length; j = k++) {
          const t = project(x, z, ring[j][0], ring[j][1], ring[k][0], ring[k][1]);
          near = Math.hypot(ring[j][0] + (ring[k][0] - ring[j][0]) * t - x, ring[j][1] + (ring[k][1] - ring[j][1]) * t - z) <= r;
        }
        if (near) out.push(buildings[i]);
      });
      return out.length;
    },
    findByName: (name) => buildings.filter((b) => b.name === name),
    registerFloor(placeId, floor) {
      if (floor.ring.length < 3 || !(floor.ceilingY > floor.y)) throw new Error(`registerFloor ${placeId}/${floor.id}: needs a ring and a ceiling above the floor`);
      if (floors.some((f) => f.placeId === placeId && f.floor.id === floor.id)) throw new Error(`registerFloor: ${placeId}/${floor.id} is already registered`);
      const box = new Float32Array(4); boxOf([floor.ring], box, 0.01);
      const entry = { placeId, floor, box }; floors.push(entry); floorDirty = true;
      return () => { const i = floors.indexOf(entry); if (i >= 0) { floors.splice(i, 1); floorDirty = true; } };
    },
  };
}

/** Marks used by tests and tools to tell edges apart. */
export const isDrivable = (nav: Nav, edge: number): boolean => (nav.edgesU[edge * EW + 5] & NavEdgeFlag.Drive) !== 0;
export const onMainDrive = (nav: Nav, edge: number): boolean =>
  isDrivable(nav, edge) && (nav.nodesU[nav.edgesU[edge * EW] * NW + 3] & nav.nodesU[nav.edgesU[edge * EW + 1] * NW + 3] & NavNodeFlag.MainDrive) !== 0;
