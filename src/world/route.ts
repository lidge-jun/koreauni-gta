import { NavEdgeFlag, NavNodeFlag, NAV_EDGE_WORDS as EW, NAV_NODE_WORDS as NW, NAV_WALL_WORDS as WW } from '../contracts/nav.ts';
import type { Vec3 } from '../contracts/math.ts';
import { BoxGrid, project, segmentsCross } from './geometry.ts';
import type { Nav } from './nav.ts';

export type RouteMode = 'drive' | 'walk';
/** Farthest distance from a query point to the network, metres. */
const REACH = { drive: 60, walk: 80 } as const;

interface Snap { edge: number; t: number; x: number; z: number; distance: number }

/** True when a straight line at ground level meets no building wall. */
export function wallsClear(nav: Nav, ax: number, az: number, bx: number, bz: number): boolean {
  const { x0, z0 } = nav.terrain, c = nav.cellSize;
  const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - x0) / c)), i1 = Math.min(nav.cellsX - 1, Math.floor((Math.max(ax, bx) - x0) / c));
  const j0 = Math.max(0, Math.floor((Math.min(az, bz) - z0) / c)), j1 = Math.min(nav.cellsZ - 1, Math.floor((Math.max(az, bz) - z0) / c));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const cell = j * nav.cellsX + i;
    for (let k = nav.cellStart[cell]; k < nav.cellStart[cell + 1]; k++) {
      const w = nav.cellWalls[k] * WW, v = nav.walls;
      if (segmentsCross(ax, az, bx, bz, v[w], v[w + 1], v[w + 2], v[w + 3])) return false;
    }
  }
  return true;
}

export class Router {
  readonly #nav: Nav; readonly #grid: BoxGrid;
  readonly #cost: Float64Array; readonly #via: Int32Array; readonly #mark: Uint32Array; #stamp = 0;

  constructor(nav: Nav) {
    this.#nav = nav;
    const boxes = new Float32Array(nav.edgeCount * 4), n = nav.nodesF, e = nav.edgesU;
    for (let i = 0; i < nav.edgeCount; i++) {
      const a = e[i * EW] * NW, b = e[i * EW + 1] * NW;
      boxes[i * 4] = Math.min(n[a], n[b]); boxes[i * 4 + 1] = Math.min(n[a + 2], n[b + 2]);
      boxes[i * 4 + 2] = Math.max(n[a], n[b]); boxes[i * 4 + 3] = Math.max(n[a + 2], n[b + 2]);
    }
    const t = nav.terrain;
    this.#grid = new BoxGrid({ minX: t.x0, minZ: t.z0, maxX: t.x0 + (t.nx - 1) * t.step, maxZ: t.z0 + (t.nz - 1) * t.step }, 16, boxes);
    this.#cost = new Float64Array(nav.nodeCount); this.#via = new Int32Array(nav.nodeCount); this.#mark = new Uint32Array(nav.nodeCount);
  }

  /** Nearest usable edges, closest first. On foot the line to the edge must not pass through a wall. */
  #snap(x: number, z: number, mode: RouteMode, mainOnly: boolean): Snap[] {
    const nav = this.#nav, { nodesF: n, nodesU: nu, edgesU: e } = nav, flag = mode === 'drive' ? NavEdgeFlag.Drive : NavEdgeFlag.Walk;
    const main = mode === 'drive' ? NavNodeFlag.MainDrive : NavNodeFlag.MainWalk;
    for (let r = 12; ; r = Math.min(r * 2.6, REACH[mode])) {
      const found: Snap[] = [];
      this.#grid.visit(x - r, z - r, x + r, z + r, (i) => {
        if (!(e[i * EW + 5] & flag)) return;
        const a = e[i * EW] * NW, b = e[i * EW + 1] * NW;
        if (mainOnly && !(nu[a + 3] & nu[b + 3] & main)) return;
        const t = project(x, z, n[a], n[a + 2], n[b], n[b + 2]), px = n[a] + (n[b] - n[a]) * t, pz = n[a + 2] + (n[b + 2] - n[a + 2]) * t;
        const d = Math.hypot(px - x, pz - z);
        if (d <= r) found.push({ edge: i, t, x: px, z: pz, distance: d });
      });
      found.sort((p, q) => p.distance - q.distance || p.edge - q.edge);
      const usable: Snap[] = [];
      for (const s of found) {
        if (usable.length && s.distance > usable[0].distance + (mode === 'drive' ? 0.05 : 4)) break;
        if (mode === 'drive' || wallsClear(nav, x, z, s.x, s.z)) usable.push(s);
      }
      if (usable.length || r >= REACH[mode]) return usable;
    }
  }

  #edgeCost(i: number, mode: RouteMode): number {
    const L = this.#nav.edgesF[i * EW + 2], f = this.#nav.edgesU[i * EW + 5];
    if (mode === 'drive') return L;
    return L * (f & NavEdgeFlag.Drive ? 1.25 : f & NavEdgeFlag.Stairs ? 1.15 : 1);
  }

  route(from: Vec3, to: Vec3, mode: RouteMode): Vec3[] | null {
    return this.#search(from, to, mode, true) ?? this.#search(from, to, mode, false);
  }

  #search(from: Vec3, to: Vec3, mode: RouteMode, mainOnly: boolean): Vec3[] | null {
    const nav = this.#nav, { nodesF: n, nodesU: nu, edgesU: e } = nav;
    const starts = this.#snap(from.x, from.z, mode, mainOnly), ends = this.#snap(to.x, to.z, mode, mainOnly);
    if (!starts.length || !ends.length) return null;
    const flag = mode === 'drive' ? NavEdgeFlag.Drive : NavEdgeFlag.Walk, stamp = ++this.#stamp;
    const heap: number[] = [], keys: number[] = [];
    const push = (node: number, key: number): void => {
      let i = heap.length; heap.push(node); keys.push(key);
      while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= key) break; heap[i] = heap[p]; keys[i] = keys[p]; i = p; }
      heap[i] = node; keys[i] = key;
    };
    const pop = (): number => {
      const top = heap[0], node = heap.pop()!, key = keys.pop()!, size = heap.length;
      if (size) {
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= size) break;
          if (c + 1 < size && keys[c + 1] < keys[c]) c++;
          if (keys[c] >= key) break;
          heap[i] = heap[c]; keys[i] = keys[c]; i = c;
        }
        heap[i] = node; keys[i] = key;
      }
      return top;
    };
    const rest = (node: number): number => Math.hypot(n[node * NW] - to.x, n[node * NW + 2] - to.z) * 0.999;
    const reach = (node: number, cost: number, via: number): void => {
      if (this.#mark[node] === stamp && this.#cost[node] <= cost) return;
      this.#mark[node] = stamp; this.#cost[node] = cost; this.#via[node] = via; push(node, cost + Math.max(0, rest(node) - REACH[mode]));
    };
    // Leaving the first edge is encoded as via = -1 - index into starts.
    let direct: { cost: number; a: Snap; b: Snap } | null = null;
    starts.forEach((s, k) => {
      const c = this.#edgeCost(s.edge, mode);
      reach(e[s.edge * EW + 1], s.distance * 1.5 + c * (1 - s.t), -1 - k);
      for (const g of ends) if (g.edge === s.edge && g.t >= s.t) {
        const cost = (s.distance + g.distance) * 1.5 + c * (g.t - s.t);
        if (!direct || cost < direct.cost) direct = { cost, a: s, b: g };
      }
    });
    const goals = new Map<number, Snap[]>();
    for (const g of ends) { const a = e[g.edge * EW]; goals.set(a, [...(goals.get(a) ?? []), g]); }
    let best = (direct as { cost: number } | null)?.cost ?? Infinity, last: { node: number; goal: Snap } | null = null;
    while (heap.length) {
      const key = keys[0], node = pop();
      if (key >= best) break;
      const cost = this.#cost[node];
      if (key > cost + Math.max(0, rest(node) - REACH[mode]) + 1e-6) continue;
      for (const g of goals.get(node) ?? []) {
        const total = cost + this.#edgeCost(g.edge, mode) * g.t + g.distance * 1.5;
        if (total < best) { best = total; last = { node, goal: g }; }
      }
      const first = nu[node * NW + 5], end = first + nu[node * NW + 6];
      for (let i = first; i < end; i++) if (e[i * EW + 5] & flag) reach(e[i * EW + 1], cost + this.#edgeCost(i, mode), i);
    }
    if (best === Infinity) return null;
    const points: { x: number; z: number; edge: number }[] = [];
    if (last) {
      const l = last as { node: number; goal: Snap }; points.push({ x: l.goal.x, z: l.goal.z, edge: l.goal.edge });
      let node = l.node;
      for (;;) {
        const via = this.#via[node], edge = via >= 0 ? via : starts[-1 - via].edge;
        points.push({ x: n[node * NW], z: n[node * NW + 2], edge });
        if (via < 0) { const s = starts[-1 - via]; points.push({ x: s.x, z: s.z, edge: s.edge }); break; }
        node = e[via * EW];
      }
      points.reverse();
    } else { const d = direct!; points.push({ x: (d as { a: Snap }).a.x, z: (d as { a: Snap }).a.z, edge: (d as { a: Snap }).a.edge }, { x: (d as { b: Snap }).b.x, z: (d as { b: Snap }).b.z, edge: (d as { b: Snap }).b.edge }); }
    return mode === 'walk' ? this.#onFoot(points, from, to) : this.#inLane(points, to);
  }

  #onFoot(points: { x: number; z: number }[], from: Vec3, to: Vec3): Vec3[] {
    return tidy([from, ...points, to]);
  }

  /** Two-way streets are driven in the middle of the right half, one-way streets in the middle. */
  #inLane(points: { x: number; z: number; edge: number }[], to: Vec3): Vec3[] {
    const { edgesF, edgesU, nodesU } = this.#nav, line = points.filter((p, i) => i === 0 || Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) > 0.05);
    const twoWay = (i: number): boolean => {
      const a = edgesU[i * EW], b = edgesU[i * EW + 1], first = nodesU[b * NW + 5];
      for (let k = first; k < first + nodesU[b * NW + 6]; k++) if (edgesU[k * EW + 1] === a && edgesU[k * EW + 5] & NavEdgeFlag.Drive) return true;
      return false;
    };
    // Segment i runs from point i to i + 1. points[i + 1].edge is the edge that leads to that point.
    const seg = line.slice(1).map((p, i) => {
      const dx = p.x - line[i].x, dz = p.z - line[i].z, d = Math.hypot(dx, dz), half = edgesF[p.edge * EW + 3];
      return { dx: dx / d, dz: dz / d, off: twoWay(p.edge) ? half / 2 : 0 };
    });
    const out = line.map((p, i) => {
      const a = seg[Math.max(0, i - 1)], b = seg[Math.min(seg.length - 1, i)];
      if (!a || !b) return { x: p.x, y: 0, z: p.z };
      let nx = -(a.dz + b.dz), nz = a.dx + b.dx; const m = Math.hypot(nx, nz), off = Math.min(a.off, b.off);
      if (m < 0.3) return { x: p.x, y: 0, z: p.z };
      nx /= m; nz /= m;
      const k = off / Math.max(0.7, nx * -a.dz + nz * a.dx);
      return { x: p.x + nx * k, y: 0, z: p.z + nz * k };
    });
    const end = points[points.length - 1], half = edgesF[end.edge * EW + 3];
    if (Math.hypot(to.x - end.x, to.z - end.z) <= half) out[out.length - 1] = { x: to.x, y: 0, z: to.z };
    return tidy(out);
  }
}

function tidy(points: readonly { x: number; z: number }[]): Vec3[] {
  const out: Vec3[] = [];
  for (const p of points) { const q = out[out.length - 1]; if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.05) out.push({ x: p.x, y: 0, z: p.z }); }
  return out;
}
