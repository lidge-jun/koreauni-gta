import RAPIER from '@dimforge/rapier3d-compat';
import { ShapeUtils, Vector2 } from 'three/webgpu';
import type { Vec3 } from '../contracts/math.ts';
import type { ColliderSpec } from '../contracts/physics.ts';
import type { BuildingInfo, TerrainGrid, TerrainHole, WorldQuery } from '../contracts/world.ts';
import { CHUNK } from '../contracts/world.ts';

/** Collision groups. Query is a bit that only ray and shape queries use, so that every collider can be found by them. */
export const Group = { World: 1, Bounds: 2, Vehicle: 4, Character: 8, Prop: 16, VehicleProxy: 32, PedProxy: 64, Query: 0x8000 } as const;
export const groups = (member: number, hits: number): number => (((member & 0xffff) << 16) | ((hits | Group.Query) & 0xffff)) >>> 0;
/** Groups for a query that should find the given members. */
export const queryGroups = (find: number): number => ((Group.Query << 16) | find) >>> 0;
export const SOLID = Group.World | Group.Bounds;
export const WORLD_GROUPS = groups(Group.World, Group.Vehicle | Group.Prop | Group.VehicleProxy);

/**
 * Casts a ray and, when it finds nothing, tries again 1.3 cm to the side. A ray that runs exactly along a grid line of a
 * height field slips between the two triangles and misses the ground.
 */
export function castSure(world: RAPIER.World, o: Vec3, d: Vec3, max: number, solid: boolean, find: number, ignore?: RAPIER.RigidBody): RAPIER.RayColliderIntersection | null {
  return world.castRayAndGetNormal(new RAPIER.Ray(o, d), max, solid, undefined, find, undefined, ignore)
    ?? world.castRayAndGetNormal(new RAPIER.Ray({ x: o.x + 0.011, y: o.y, z: o.z + 0.007 }, d), max, solid, undefined, find, undefined, ignore);
}

type Ring = readonly (readonly [number, number])[];

const segmentsCross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean => {
  const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number): number => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const a = o(cx, cz, dx, dz, ax, az), b = o(cx, cz, dx, dz, bx, bz), c = o(ax, az, bx, bz, cx, cz), d = o(ax, az, bx, bz, dx, dz);
  return a > 0 !== b > 0 && c > 0 !== d > 0;
};
export const insideRing = (x: number, z: number, ring: Ring): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
/** True when any part of the grid cell lies inside the opening. */
export const holeTouchesCell = (t: TerrainGrid, ix: number, iz: number, hole: TerrainHole): boolean => {
  const x0 = t.x0 + ix * t.step, z0 = t.z0 + iz * t.step, x1 = x0 + t.step, z1 = z0 + t.step;
  if (insideRing((x0 + x1) / 2, (z0 + z1) / 2, hole.ring)) return true;
  for (let i = 0, j = hole.ring.length - 1; i < hole.ring.length; j = i++) {
    const [ax, az] = hole.ring[j], [bx, bz] = hole.ring[i];
    if (bx > x0 && bx < x1 && bz > z0 && bz < z1) return true;
    if (segmentsCross(ax, az, bx, bz, x0, z0, x1, z0) || segmentsCross(ax, az, bx, bz, x1, z0, x1, z1)
      || segmentsCross(ax, az, bx, bz, x1, z1, x0, z1) || segmentsCross(ax, az, bx, bz, x0, z1, x0, z0)) return true;
  }
  return false;
};

export interface TerrainPart { desc: RAPIER.ColliderDesc; kind: 'heightfield' | 'trimesh'; cells: number; openCells: number }

/** One collider per 128 m block of cells. Neighbouring blocks share their border samples, so there is no seam. */
export function terrainParts(world: WorldQuery): TerrainPart[] {
  const t = world.terrain, span = Math.round(CHUNK / t.step), parts: TerrainPart[] = [];
  if (t.h.length !== t.nx * t.nz) throw new Error(`terrain has ${t.h.length} samples, expected ${t.nx * t.nz}`);
  for (let i = 0; i < t.h.length; i++) if (!Number.isFinite(t.h[i])) throw new Error(`terrain sample ${i} is not a number`);
  for (let cz = 0; cz < t.nz - 1; cz += span) for (let cx = 0; cx < t.nx - 1; cx += span) {
    const nx = Math.min(span, t.nx - 1 - cx), nz = Math.min(span, t.nz - 1 - cz);
    const x0 = t.x0 + cx * t.step, z0 = t.z0 + cz * t.step, x1 = x0 + nx * t.step, z1 = z0 + nz * t.step;
    const near = world.holes.filter(({ ring }) => ring.some(([x]) => x > x0) && ring.some(([x]) => x < x1) && ring.some(([, z]) => z > z0) && ring.some(([, z]) => z < z1));
    const open = new Set<number>();
    for (const hole of near) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) if (holeTouchesCell(t, cx + ix, cz + iz, hole)) open.add(iz * nx + ix);
    if (open.size === 0) {
      // Rapier wants column-major heights with rows along z, the world stores rows along x.
      const heights = new Float32Array((nx + 1) * (nz + 1));
      for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) heights[ix * (nz + 1) + iz] = t.h[(cz + iz) * t.nx + cx + ix];
      const desc = RAPIER.ColliderDesc.heightfield(nz, nx, heights, { x: nx * t.step, y: 1, z: nz * t.step }, RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES)
        .setTranslation((x0 + x1) / 2, 0, (z0 + z1) / 2);
      parts.push({ desc, kind: 'heightfield', cells: nx * nz, openCells: 0 });
      continue;
    }
    const vertices = new Float32Array((nx + 1) * (nz + 1) * 3), indices: number[] = [];
    for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) vertices.set([ix * t.step, t.h[(cz + iz) * t.nx + cx + ix], iz * t.step], (iz * (nx + 1) + ix) * 3);
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      if (open.has(iz * nx + ix)) continue;
      const a = iz * (nx + 1) + ix, b = a + 1, c = a + nx + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
    if (indices.length > 0) {
      const desc = RAPIER.ColliderDesc.trimesh(vertices, new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED).setTranslation(x0, 0, z0);
      parts.push({ desc, kind: 'trimesh', cells: nx * nz - open.size, openCells: open.size });
    }
  }
  return parts;
}

const cleanRing = (ring: Ring): [number, number][] => {
  const out: [number, number][] = [];
  for (const [x, z] of ring) { const last = out[out.length - 1]; if (!last || Math.hypot(last[0] - x, last[1] - z) > 0.01) out.push([x, z]); }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.01) out.pop();
  return out;
};
const signedArea = (r: Ring): number => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s / 2; };

/** Closed prism from 1 m below the lowest ground up to the roof, with faces pointing outwards. */
export function buildingMesh(b: BuildingInfo): { vertices: Float32Array; indices: Uint32Array } {
  const outer = cleanRing(b.ring), inner = b.holes.map(cleanRing).filter((h) => h.length >= 3);
  if (outer.length < 3) throw new Error(`building ${b.id} has an outline with ${outer.length} corners`);
  if (!(b.roofY > b.baseY)) throw new Error(`building ${b.id} has its roof at ${b.roofY} and its base at ${b.baseY}`);
  if (signedArea(outer) < 0) outer.reverse();
  for (const h of inner) if (signedArea(h) > 0) h.reverse();
  const rings = [outer, ...inner], points = rings.flat(), n = points.length, bottom = b.baseY - 1;
  const vertices = new Float32Array(n * 6), indices: number[] = [];
  points.forEach(([x, z], i) => { vertices.set([x, bottom, z], i * 3); vertices.set([x, b.roofY, z], (n + i) * 3); });
  let first = 0;
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) { const p = first + i, q = first + ((i + 1) % r.length); indices.push(p, n + q, q, p, n + p, n + q); }
    first += r.length;
  }
  const flat = ShapeUtils.triangulateShape(outer.map(([x, z]) => new Vector2(x, z)), inner.map((h) => h.map(([x, z]) => new Vector2(x, z))));
  if (flat.length === 0) throw new Error(`building ${b.id} has an outline that cannot be triangulated`);
  for (const [i, j, k] of flat) {
    const [px, pz] = points[i], [qx, qz] = points[j], [rx, rz] = points[k];
    const up = (qz - pz) * (rx - px) - (qx - px) * (rz - pz);
    if (up > 0) indices.push(n + i, n + j, n + k, i, k, j); else indices.push(n + i, n + k, n + j, i, j, k);
  }
  return { vertices, indices: new Uint32Array(indices) };
}

export function specDesc(c: ColliderSpec): RAPIER.ColliderDesc {
  switch (c.shape) {
    case 'box':
      if (!(c.half.x > 0 && c.half.y > 0 && c.half.z > 0)) throw new Error('box collider needs positive half sizes');
      return RAPIER.ColliderDesc.cuboid(c.half.x, c.half.y, c.half.z);
    case 'capsule':
      if (!(c.radius > 0 && c.halfHeight >= 0)) throw new Error('capsule collider needs a positive radius');
      return RAPIER.ColliderDesc.capsule(c.halfHeight, c.radius);
    case 'trimesh':
      if (c.indices.length === 0 || c.indices.length % 3 !== 0) throw new Error('trimesh collider needs whole triangles');
      return RAPIER.ColliderDesc.trimesh(c.vertices, c.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED);
  }
}
/** Half the height of a shape, for bodies whose entity position is on the ground. */
export const specHalfHeight = (c: ColliderSpec): number => {
  if (c.shape === 'box') return c.half.y;
  if (c.shape === 'capsule') return c.halfHeight + c.radius;
  throw new Error('a moving proxy cannot be a trimesh');
};
