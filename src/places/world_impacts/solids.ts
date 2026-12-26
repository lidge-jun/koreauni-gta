/** Colliders of trunks and posts around the player. The city draws trees and lamps but gives them none, so cars used to drive through them. */
import type { Services } from '../../contracts/loop.ts';
import { TREES } from '../../city/props/trees.ts';
import { Grid, KINDS } from './kinds.ts';
import type { TreeSpot } from './kinds.ts';
import type { Thing } from './breakables.ts';

/** Posts reach this high: enough for every bumper, but below the line from the camera to the player, so a row of trees does not pull the camera in. Metres. */
const TOP = 1.2, DEEP = 0.4;
/** Metres around the player with colliders, and how much farther they are kept. */
export const REACH = 48, KEEP = 20;
const OWNER = 'world_impacts';
export const trunkRadius = (t: TreeSpot): number => Math.max(0.13, TREES[t.name].girth * t.scale * 1.1);

export class Solids {
  /** colliders in the world now */ count = 0;
  private readonly s: Services; private readonly trees: Grid<TreeSpot>; private readonly props: Grid<Thing>; private readonly live = new Map<number, { i: number; k: number }>(); private atX = Infinity; private atZ = Infinity; private whole = false;
  constructor(s: Services, trees: Grid<TreeSpot>, props: Grid<Thing>) { this.s = s; this.trees = trees; this.props = props; }

  private post(owner: string, x: number, y: number, z: number, r: number, metal: boolean, top = TOP): void {
    const half = (top + DEEP) / 2 - r; this.s.physics.addStatic(owner, { shape: 'capsule', halfHeight: Math.max(0.01, half), radius: r }, { x, y: y + (top - DEEP) / 2, z }, 0, metal ? 'stone' : 'dirt'); this.count++;
  }
  /** A thing stands again. Does nothing when its square is not near the player. */
  raise(t: Thing): void {
    const n = this.props.size, k = KINDS[t.kind];
    if (t.held || t.state !== 'up' || !k.solid || !this.live.has(Grid.key(Math.floor(t.x / n), Math.floor(t.z / n)))) return;
    this.post(OWNER + ' ' + t.id, t.x, t.y, t.z, k.radius * t.scale, true, Math.min(TOP, 2 * k.half[1] * t.scale));
    t.held = true;
  }
  drop(t: Thing): void { if (!t.held) return; t.held = false; this.s.physics.removeOwner(OWNER + ' ' + t.id); this.count--; }

  private distance(i: number, k: number, x: number, z: number): number { const n = this.trees.size; return Math.hypot(Math.max(i * n - x, 0, x - (i + 1) * n), Math.max(k * n - z, 0, z - (k + 1) * n)); }
  /** One new square per tick, so that nobody waits for a street. After a jump all of them come at once. */
  update(x: number, z: number): void {
    const jump = !(Math.hypot(x - this.atX, z - this.atZ) < 25); if (!jump && this.whole && Math.hypot(x - this.atX, z - this.atZ) < 4) return; if (this.whole || jump) { this.atX = x; this.atZ = z; }
    const n = this.trees.size; for (const [key, c] of this.live) if (this.distance(c.i, c.k, x, z) > REACH + KEEP) this.unload(key, c.i, c.k);
    this.whole = false; let made = 0;
    for (let i = Math.floor((x - REACH) / n); i <= Math.floor((x + REACH) / n); i++) for (let k = Math.floor((z - REACH) / n); k <= Math.floor((z + REACH) / n); k++) {
      const key = Grid.key(i, k); if (this.live.has(key) || this.distance(i, k, x, z) > REACH) continue; if (made > 0 && !jump) return;
      this.live.set(key, { i, k }); const trees = this.trees.cell(i, k); for (const t of trees) this.post(OWNER + ' trees ' + key, t.x, t.y, t.z, trunkRadius(t), false); for (const t of this.props.cell(i, k)) this.raise(t); if (trees.length || this.props.cell(i, k).length) made++;
    }
    this.whole = true;
  }
  private unload(key: number, i: number, k: number): void { const n = this.trees.cell(i, k).length; if (n) { this.s.physics.removeOwner(OWNER + ' trees ' + key); this.count -= n; } for (const t of this.props.cell(i, k)) this.drop(t); this.live.delete(key); }
  clear(): void { for (const [key, c] of [...this.live]) this.unload(key, c.i, c.k); this.atX = this.atZ = Infinity; this.whole = false; }
}
