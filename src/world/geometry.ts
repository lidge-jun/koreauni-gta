export type Ring = readonly (readonly [number, number])[];

export function insideRing(x: number, z: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[i][0], az = ring[i][1], bx = ring[j][0], bz = ring[j][1];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
/** Parameter 0..1 of the point on segment ab closest to p. */
export function project(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, q = dx * dx + dz * dz;
  return q === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / q));
}
export function segmentsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, q = rx * sz - rz * sx;
  if (Math.abs(q) < 1e-9) return false;
  const t = ((cx - ax) * sz - (cz - az) * sx) / q, u = ((cx - ax) * rz - (cz - az) * rx) / q;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

/** Uniform grid over bounding boxes, stored flat so that point queries do not allocate. */
export class BoxGrid {
  readonly x0: number; readonly z0: number; readonly cell: number; readonly nx: number; readonly nz: number;
  readonly #start: Uint32Array; readonly #items: Uint32Array;
  readonly #seen: Uint32Array; #stamp = 0;

  /** boxes: minX, minZ, maxX, maxZ per item. */
  constructor(b: { minX: number; minZ: number; maxX: number; maxZ: number }, cell: number, boxes: Float32Array) {
    this.x0 = b.minX; this.z0 = b.minZ; this.cell = cell;
    this.nx = Math.max(1, Math.ceil((b.maxX - b.minX) / cell)); this.nz = Math.max(1, Math.ceil((b.maxZ - b.minZ) / cell));
    const n = boxes.length / 4, count = new Uint32Array(this.nx * this.nz + 1);
    const each = (f: (cell: number, item: number) => void): void => {
      for (let i = 0; i < n; i++) {
        const i1 = this.ix(boxes[i * 4 + 2]), j1 = this.iz(boxes[i * 4 + 3]);
        for (let j = this.iz(boxes[i * 4 + 1]); j <= j1; j++) for (let k = this.ix(boxes[i * 4]); k <= i1; k++) f(j * this.nx + k, i);
      }
    };
    each((c) => { count[c + 1]++; });
    for (let c = 0; c < this.nx * this.nz; c++) count[c + 1] += count[c];
    this.#start = count; this.#items = new Uint32Array(count[this.nx * this.nz]); this.#seen = new Uint32Array(n);
    const fill = count.slice();
    each((c, i) => { this.#items[fill[c]++] = i; });
  }
  ix(x: number): number { return Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.x0) / this.cell))); }
  iz(z: number): number { return Math.max(0, Math.min(this.nz - 1, Math.floor((z - this.z0) / this.cell))); }
  /** Range of items() for the cell that contains the point. */
  from(x: number, z: number): number { return this.#start[this.iz(z) * this.nx + this.ix(x)]; }
  to(x: number, z: number): number { return this.#start[this.iz(z) * this.nx + this.ix(x) + 1]; }
  item(k: number): number { return this.#items[k]; }
  /** Visits every item whose cells touch the box once. Return true from f to stop. Not re-entrant. */
  visit(minX: number, minZ: number, maxX: number, maxZ: number, f: (item: number) => boolean | void): void {
    const stamp = ++this.#stamp, i1 = this.ix(maxX), j1 = this.iz(maxZ);
    for (let j = this.iz(minZ); j <= j1; j++) for (let i = this.ix(minX); i <= i1; i++) {
      const c = j * this.nx + i;
      for (let k = this.#start[c]; k < this.#start[c + 1]; k++) {
        const it = this.#items[k];
        if (this.#seen[it] === stamp) continue;
        this.#seen[it] = stamp;
        if (f(it) === true) return;
      }
    }
  }
}
