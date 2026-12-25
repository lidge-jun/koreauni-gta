import type { Vec3 } from '../contracts/math.ts';

export interface OnTrack { /** metres from the start */ s: number; /** metres, positive to the right */ side: number; distance: number }
/** A path with a length, for placing things along it and measuring progress. */
export class Track {
  readonly points: readonly Vec3[];
  readonly length: number;
  private readonly at0: number[] = [0];
  constructor(points: readonly Vec3[]) {
    const p = points.filter((q, i) => i === 0 || Math.hypot(q.x - points[i - 1].x, q.z - points[i - 1].z) > 0.01);
    if (p.length < 2) throw new Error('a track needs two different points');
    this.points = p;
    for (let i = 1; i < p.length; i++) this.at0.push(this.at0[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z));
    this.length = this.at0[p.length - 1];
  }
  /** Point at s metres, moved sideways. dx, dz: direction of travel. */
  at(s: number, side = 0): { x: number; y: number; z: number; dx: number; dz: number } {
    const c = Math.max(0, Math.min(this.length, s));
    let i = 1;
    while (i < this.points.length - 1 && this.at0[i] < c) i++;
    const a = this.points[i - 1], b = this.points[i], l = this.at0[i] - this.at0[i - 1], t = (c - this.at0[i - 1]) / l, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
    return { x: a.x + (b.x - a.x) * t - dz * side, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t + dx * side, dx, dz };
  }
  /** Nearest place on the track. from and to limit the search, metres. */
  project(x: number, z: number, from = 0, to = this.length): OnTrack {
    let best: OnTrack = { s: from, side: 0, distance: Infinity };
    for (let i = 1; i < this.points.length; i++) {
      if (this.at0[i] < from || this.at0[i - 1] > to) continue;
      const a = this.points[i - 1], b = this.points[i], l = this.at0[i] - this.at0[i - 1], dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
      const t = Math.max(0, Math.min(l, (x - a.x) * dx + (z - a.z) * dz)), px = x - a.x - dx * t, pz = z - a.z - dz * t, d = Math.hypot(px, pz);
      if (d < best.distance) best = { s: this.at0[i - 1] + t, side: -px * dz + pz * dx, distance: d };
    }
    return best;
  }
}
