/** Seats the parts of a prop on the ground of the map. Every corner is worked out once at the start, so a frame costs nothing. */
import type { BufferGeometry } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import { FOOTPRINTS, pointOf, SEATING } from './sites.ts';
import type { PropSite } from './sites.ts';

/** Feet reach this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.3;
/** From here on up nothing follows the ground any more, metres above the bed. */
export const HUG_M = 0.5;

export interface Bed {
  /** Height of the bed below the origin of the prop, metres above sea level. */
  readonly y: number;
  /** Rise per metre along u and v. 0 for a level prop. */
  readonly slopeU: number;
  readonly slopeV: number;
}

/** 1 up to the ground, falling to 0 at HUG_M. */
export const hugWeight = (y: number): number => 1 - Math.min(1, Math.max(0, y / HUG_M));

const SAMPLES = 8;
/** Null where part of the footprint has no ground, or where a number is not finite. */
export function fitBed(world: Pick<WorldQuery, 'ground'>, site: PropSite): Bed | null {
  if (![site.x, site.z, site.yaw].every(Number.isFinite)) return null;
  const f = FOOTPRINTS[site.kind];
  const [mu, mv] = [(f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2];
  let [n, sum, uu, vv, uh, vh] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i <= SAMPLES; i++) {
    for (let k = 0; k <= SAMPLES; k++) {
      const u = (f.u1 - f.u0) * (i / SAMPLES - 0.5);
      const v = (f.v1 - f.v0) * (k / SAMPLES - 0.5);
      const h = world.ground(...pointOf(site, mu + u, mv + v))?.y;
      if (h === undefined || !Number.isFinite(h)) return null;
      n++;
      sum += h;
      uu += u * u;
      vv += v * v;
      uh += u * h;
      vh += v * h;
    }
  }
  if (SEATING[site.kind] === 'level') return { y: sum / n, slopeU: 0, slopeV: 0 };
  // The samples lie evenly about the middle, so the three unknowns separate.
  const slopeU = uh / uu;
  const slopeV = vh / vv;
  return { y: sum / n - slopeU * mu - slopeV * mv, slopeU, slopeV };
}

/** Height of the bed at a point of the prop's frame. */
export const bedAt = (b: Bed, u: number, v: number): number => b.y + b.slopeU * u + b.slopeV * v;

/**
 * Moves a part from the frame of its prop to its place on the map. on: the part stands on the ground at this point and stays rigid, like a
 * bottle carrier. Without it each corner near the ground follows the ground below it.
 */
export function seat(g: BufferGeometry, world: Pick<WorldQuery, 'ground'>, site: PropSite, bed: Bed, on?: readonly [u: number, v: number]): void {
  const at = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const sin = Math.sin(site.yaw);
  const cos = Math.cos(site.yaw);
  const above = (u: number, v: number): number => (world.ground(...pointOf(site, u, v))?.y ?? bedAt(bed, u, v)) - bedAt(bed, u, v);
  const lift = on ? above(on[0], on[1]) : 0;
  for (let i = 0; i < at.count; i++) {
    const [u, y, v] = [at.getX(i), at.getY(i), at.getZ(i)];
    const weight = hugWeight(y);
    const [x, z] = pointOf(site, u, v);
    at.setXYZ(i, x, bedAt(bed, u, v) + y + (on ? lift : weight > 0 ? above(u, v) * weight : 0), z);
    // Leaning a shape turns its normals the other way.
    const [nu, ny, nv] = [normal.getX(i) - bed.slopeU * normal.getY(i), normal.getY(i), normal.getZ(i) - bed.slopeV * normal.getY(i)];
    const l = Math.hypot(nu, ny, nv) || 1;
    normal.setXYZ(i, (nu * cos + nv * sin) / l, ny / l, (nv * cos - nu * sin) / l);
  }
}
