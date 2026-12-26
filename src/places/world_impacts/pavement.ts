/** The city draws kerbs above Rapier's terrain. Keep just the road cross sections from the
 * worker, so settling debris can follow those kerbs without rebuilding CityIndex on the main thread. */
import { KERB_HEIGHT, KERB_WIDTH, segDist } from '../../city/core/data.ts';
import type { CityIndex } from '../../city/core/data.ts';
import { Grid } from './kinds.ts';

const STEP = 6, CELL = 12;

export function roadSections(ix: CityIndex): Float32Array {
  const t = ix.data.terrain;
  const roads = ix.drive.in(t.x0, t.z0, t.x0 + (t.nx - 1) * t.step, t.z0 + (t.nz - 1) * t.step);
  const data = new Float32Array(roads.length * STEP);
  let n = 0;
  for (const s of roads) {
    data[n++] = s.ax; data[n++] = s.az; data[n++] = s.bx; data[n++] = s.bz;
    data[n++] = s.half; data[n++] = s.walk;
  }
  return data;
}

export class Pavement {
  private readonly data: Float32Array;
  private readonly cells = new Map<number, number[]>();
  constructor(data: Float32Array) {
    this.data = data;
    for (let n = 0; n < data.length; n += STEP) {
      const x = data[n]!, z = data[n + 1]!, u = data[n + 2]!, v = data[n + 3]!;
      const w = data[n + 4]! + Math.max(KERB_WIDTH, data[n + 5]!);
      for (let i = Math.floor((Math.min(x, u) - w) / CELL); i <= Math.floor((Math.max(x, u) + w) / CELL); i++) {
        for (let j = Math.floor((Math.min(z, v) - w) / CELL); j <= Math.floor((Math.max(z, v) + w) / CELL); j++) {
          const key = Grid.key(i, j), cell = this.cells.get(key);
          if (cell) cell.push(n); else this.cells.set(key, [n]);
        }
      }
    }
  }
  /** Same test as CityIndex.onSidewalk, including a crossing street cutting through a pavement. */
  lift(x: number, z: number): number {
    const cell = this.cells.get(Grid.key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return 0;
    const a = this.data;
    let lift = 0;
    for (let i = 0; i < cell.length; i++) {
      const n = cell[i]!, edge = segDist(x, z, a[n]!, a[n + 1]!, a[n + 2]!, a[n + 3]!) - a[n + 4]!;
      if (edge < KERB_WIDTH) return 0;
      if (edge < a[n + 5]!) lift = KERB_HEIGHT;
    }
    return lift;
  }
}
