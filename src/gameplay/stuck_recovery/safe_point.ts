import { ARCHETYPES, type ArchetypeKey } from '../../contracts/archetypes.ts';
import type { EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { NAV_EDGE_WORDS, NAV_NODE_WORDS, NavEdgeFlag, NavNodeFlag } from '../../contracts/nav.ts';
import type { World } from '../../world/world.ts';

const DOWN = { x: 0, y: -1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };
const HISTORY = 12;

type Body = Readonly<EntityState>;

/** Keep contact samples in preallocated storage. Perform the expensive clearance
 * queries only on escape, when the current streamed colliders actually matter. */
export class SafePoints {
  private readonly samples = new Float64Array(HISTORY * 4);
  private order = new Uint32Array(0);
  private distance = new Float64Array(0);
  private readonly compare = (a: number, b: number): number => this.distance[a] - this.distance[b];

  prepare(s: Services): void {
    const n = (s.world as Partial<World>).nav?.nodeCount ?? 0;
    if (n === this.order.length) return;
    this.order = new Uint32Array(n);
    this.distance = new Float64Array(n);
  }

  private count = 0;
  private next = 0;
  private readonly origin = { x: 0, y: 0, z: 0 };
  private readonly direction = { x: 0, y: 0, z: 0 };
  readonly target: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;

  clear(): void { this.next = this.count = 0; }

  remember(p: Vec3, yaw: number, driving: boolean): void {
    const a = this.samples;
    if (this.count) {
      const i = (this.next + a.length - 4) % a.length;
      const d2 = (a[i] - p.x) ** 2 + (a[i + 2] - p.z) ** 2;
      if (d2 < (driving ? 9 : 1)) return;
      if (d2 > 35 ** 2) this.clear(); // scripted warp
    }
    a[this.next] = p.x;
    a[this.next + 1] = p.y;
    a[this.next + 2] = p.z;
    a[this.next + 3] = yaw;
    this.next = (this.next + 4) % a.length;
    if (this.count < HISTORY) this.count++;
  }

  /** A registered basement, a stair flight through a hole or a real landing
   * immediately below the feet takes priority over the terrain datum. */
  lost(s: Services, e: Body): boolean {
    const p = e.position;
    if (p.y >= s.world.terrainHeight(p.x, p.z) - 1.5) return false;
    // ground() tolerates a 0.5 m step up. On the basement ramps that
    // can hide a fall through a nominal floor until the engine's -3 m
    // rescue fires. Check actual support as the body penetrates the floor.
    const floor = s.world.ground(p.x, p.z, p.y);
    if (floor && (floor.y <= p.y + 0.08 || e.velocity.y >= 0)) return false;
    const o = this.origin;
    o.x = p.x; o.y = p.y + 0.35; o.z = p.z;
    const hit = s.physics.raycast(o, DOWN, 2, e.id);
    return !hit || hit.entity !== null || hit.normal.y < 0.55;
  }

  /** No motion with keys held is insufficient evidence. Require nearby solid
   * geometry at torso/bumper height, not a stalled engine on an open road. */
  obstructed(s: Services, e: Body, driving: boolean): boolean {
    const o = this.origin, d = this.direction;
    const size = ARCHETYPES[e.archetype as ArchetypeKey]?.size;
    o.y = e.position.y + (driving ? 0.62 : 0.88);
    const sin = Math.sin(e.yaw), cos = Math.cos(e.yaw);
    for (let i = 0; i < (driving ? 3 : 8); i++) {
      const offset = driving && size ? (i - 1) * Math.max(0, size[1] / 2 - 0.23) : 0;
      o.x = e.position.x + cos * offset; o.z = e.position.z - sin * offset;
      d.x = driving ? -sin : Math.sin(i * Math.PI / 4);
      d.z = driving ? -cos : Math.cos(i * Math.PI / 4);
      const reach = driving && size ? size[0] / 2 + 0.18 : 0.34;
      if (s.physics.sphereCast(o, d, 0.24, reach, e.id) < reach) return true;
    }
    return false;
  }

  private valid(s: Services, e: Body, driving: boolean, x: number, y: number, z: number, yaw: number): boolean {
    const g = s.world.ground(x, z, y);
    if (!g || g.surface === 'water' || g.normal.y < 0.8 || Math.abs(g.y - y) > 0.48) return false;
    const size = ARCHETYPES[e.archetype as ArchetypeKey]?.size;
    if (driving && !size) return false;
    const half = driving ? size[0] / 2 : 0, width = driving ? size[1] / 2 : 0;
    const top = driving ? Math.max(1.2, size[2]) : 1.8;
    const o = this.origin, sin = Math.sin(yaw), cos = Math.cos(yaw);
    // Sweep vertical columns across the whole footprint including the corners.
    let support = g.y;
    const rows = Math.ceil(half / 0.24), cols = Math.ceil(width / 0.24);
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const u = rows ? (i * 2 / rows - 1) * half : 0, v = cols ? (j * 2 / cols - 1) * width : 0;
      o.x = x + u * sin + v * cos; o.z = z + u * cos - v * sin; o.y = g.y + 0.65;
      const b = s.world.bounds;
      if (o.x < b.minX + 2.4 || o.x > b.maxX - 2.4 || o.z < b.minZ + 2.4 || o.z > b.maxZ - 2.4
        || s.world.buildingAt(o.x, o.z)?.owner === 'city') return false;
      const hit = s.physics.raycast(o, DOWN, 1, e.id);
      if (!hit || hit.entity !== null || hit.normal.y < 0.8 || hit.surface === 'water' || Math.abs(hit.point.y - g.y) > 0.28) return false;
      if (!driving) support = hit.point.y;
      o.y = hit.point.y + 0.45;
      const travel = top - 0.72;
      if (s.physics.sphereCast(o, UP, 0.34, travel, e.id) < travel) return false;
    }
    this.target.x = x; this.target.y = support + (driving ? 0.1 : 0.04); this.target.z = z; this.yaw = yaw;
    return true;
  }

  find(s: Services, e: Body, driving: boolean, lost: boolean): boolean {
    const a = this.samples, p = e.position;
    const minimum = lost ? 0 : driving ? 16 : 2.25;
    for (let n = 1; n <= this.count; n++) {
      const i = (this.next + a.length - n * 4) % a.length;
      const d = (a[i] - p.x) ** 2 + (a[i + 2] - p.z) ** 2;
      if (d >= minimum && d < 45 ** 2 && this.valid(s, e, driving, a[i], a[i + 1], a[i + 2], a[i + 3])) return true;
    }

    // The concrete map owns the parsed nav.bin views. No second download.
    const nav = (s.world as Partial<World>).nav;
    if (!nav) return false;
    const flag = driving ? NavNodeFlag.MainDrive : NavNodeFlag.MainWalk;
    const mode = driving ? NavEdgeFlag.Drive : NavEdgeFlag.Walk;
    const { nodesF: f, nodesU: u, edgesU: edge } = nav;
    // Sorting is confined to an escape with no usable contact history.
    // Bound the search even when successive nearby nodes are all obstructed.
    this.prepare(s);
    for (let i = 0; i < nav.nodeCount; i++) {
      const k = i * NAV_NODE_WORDS;
      const d = (f[k] - p.x) ** 2 + (f[k + 2] - p.z) ** 2;
      this.distance[i] = (u[k + 3] & flag) && d >= minimum ? d : Infinity;
      this.order[i] = i;
    }
    this.order.sort(this.compare);
    for (let i = 0; i < nav.nodeCount; i++) {
      const node = this.order[i], k = node * NAV_NODE_WORDS;
      if (!Number.isFinite(this.distance[node])) break;
      for (let j = u[k + 5]; j < u[k + 5] + u[k + 6]; j++) {
        const at = j * NAV_EDGE_WORDS;
        if (!(edge[at + 5] & mode)) continue;
        const to = edge[at + 1] * NAV_NODE_WORDS;
        const yaw = Math.atan2(f[k] - f[to], f[k + 2] - f[to + 2]);
        if (this.valid(s, e, driving, f[k], f[k + 1], f[k + 2], yaw)) return true;
        if (!driving) break;
      }
    }
    return false;
  }
}
