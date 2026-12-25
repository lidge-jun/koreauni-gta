/** Turns the placements into wires, pennants, masts and banners with real heights. No GPU objects, so tests read the same numbers. */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import {
  BANNER,
  CHEER_STAGE,
  CRIMSON,
  GARLAND_SPANS,
  GOLD,
  IVORY,
  MAST_HEIGHT_M,
  PENNANT,
  WIRE_HEIGHT_M,
  WIRE_SEGMENTS,
  dip,
  footprint,
  groundY,
} from './sites.ts';
import type { GarlandSpan, P2 } from './sites.ts';

export interface Placed {
  /** Garland that the item belongs to. */
  readonly span: number;
  readonly matrix: Matrix4;
  /** sRGB hex. */
  readonly color: number;
}
export interface PlacedBanner {
  readonly span: number;
  readonly matrix: Matrix4;
  readonly text: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}
export interface MastSite {
  readonly span: number;
  readonly x: number;
  readonly z: number;
  readonly y: number;
}
export interface SpanReport {
  readonly id: string;
  readonly length: number;
  /** Middle of everything that belongs to the garland, and the radius around it on the ground plane. */
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly minWireM: number;
  readonly minPennantM: number;
  readonly minBannerM: number;
  readonly pennants: number;
}
export interface FestivalLayout {
  /** Wires, masts, collars, finials and banner arms: a cylinder of radius 1 and height 1 for each. */
  readonly frame: readonly Placed[];
  readonly pennants: readonly Placed[];
  readonly banners: readonly PlacedBanner[];
  readonly masts: readonly MastSite[];
  readonly spans: readonly SpanReport[];
  /** Foot of the podium: the highest ground below it. The skirts reach down to the rest. */
  readonly stageY: number;
}

const WIRE_COLOR = 0x2b2724;
const MAST_COLOR = 0x3a2a26;
const PENNANT_COLORS = [CRIMSON, IVORY, GOLD] as const;
const UP = new Vector3(0, 1, 0);

/** Places the unit cylinder between two points. */
function rod(from: Vector3, to: Vector3, radius: number): Matrix4 {
  const along = new Vector3().subVectors(to, from);
  const length = along.length();
  const turn = new Quaternion().setFromUnitVectors(UP, along.divideScalar(length));
  return new Matrix4().compose(new Vector3().addVectors(from, to).multiplyScalar(0.5), turn, new Vector3(radius, length, radius));
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function buildFestivalLayout(world: WorldQuery, sites: readonly GarlandSpan[] = GARLAND_SPANS): FestivalLayout {
  const frame: Placed[] = [];
  const pennants: Placed[] = [];
  const banners: PlacedBanner[] = [];
  const masts: MastSite[] = [];
  const spans: SpanReport[] = [];

  sites.forEach((site, span) => {
    const [ax, az] = site.a;
    const [bx, bz] = site.b;
    const length = Math.hypot(bx - ax, bz - az);
    const at = (u: number): P2 => [lerp(ax, bx, u), lerp(az, bz, u)];

    let top = -Infinity;
    for (let i = 0; i <= WIRE_SEGMENTS; i++) top = Math.max(top, groundY(world, ...at(i / WIRE_SEGMENTS)));
    const wireY = (u: number): number => top + WIRE_HEIGHT_M - site.sag * dip(u);
    const point = (u: number): Vector3 => {
      const [x, z] = at(u);
      return new Vector3(x, wireY(u), z);
    };

    let minWireM = Infinity;
    for (let i = 0; i <= WIRE_SEGMENTS; i++) {
      const p = point(i / WIRE_SEGMENTS);
      minWireM = Math.min(minWireM, p.y - groundY(world, p.x, p.z));
      if (i > 0) frame.push({ span, matrix: rod(point((i - 1) / WIRE_SEGMENTS), p, 0.014), color: WIRE_COLOR });
    }

    // Pennants hang from the wire and lean with it.
    const bare = site.bareM ?? 0;
    const count = Math.floor((length - bare - 0.7) / PENNANT.spacing);
    let minPennantM = Infinity;
    const x = new Vector3();
    const y = new Vector3();
    const z = new Vector3();
    const tip = new Vector3();
    for (let i = 0; i < count; i++) {
      const u = ((length + bare) / 2 + (i - (count - 1) / 2) * PENNANT.spacing) / length;
      const half = PENNANT.width / 2 / length;
      x.subVectors(point(u + half), point(u - half)).normalize();
      z.crossVectors(x, UP).normalize();
      y.crossVectors(z, x);
      const hang = point(u);
      const matrix = new Matrix4().makeBasis(x, y, z).scale(tip.set(PENNANT.width, PENNANT.drop, 1)).setPosition(hang);
      tip.set(0, -1, 0).applyMatrix4(matrix);
      minPennantM = Math.min(minPennantM, tip.y - groundY(world, tip.x, tip.z));
      pennants.push({ span, matrix, color: PENNANT_COLORS[i % PENNANT_COLORS.length]! });
    }

    let minBannerM = Infinity;
    for (const end of [0, 1] as const) {
      const [mx, mz] = at(end);
      const foot = groundY(world, mx, mz);
      const peak = foot + MAST_HEIGHT_M;
      masts.push({ span, x: mx, z: mz, y: foot });
      const post = (y0: number, y1: number, radius: number, color: number): void => {
        frame.push({ span, matrix: rod(new Vector3(mx, y0, mz), new Vector3(mx, y1, mz), radius), color });
      };
      post(foot - 0.3, peak, 0.055, MAST_COLOR);
      post(foot - 0.3, foot + 0.42, 0.13, CRIMSON);
      post(peak, peak + 0.17, 0.085, GOLD);

      // Away from the wire, so that cloth and pennants never touch.
      const out: P2 = end === 0 ? [(ax - bx) / length, (az - bz) / length] : [(bx - ax) / length, (bz - az) / length];
      let yaw = Math.atan2(-out[1], out[0]);
      let side = 1;
      if (site.bannerYaw !== undefined) {
        yaw = site.bannerYaw;
        // The other garland of the pair is on the inner side.
        const fromStage = (mx - CHEER_STAGE.x) * Math.cos(yaw) - (mz - CHEER_STAGE.z) * Math.sin(yaw);
        side = fromStage < 0 ? -1 : 1;
      }
      const ex = Math.cos(yaw) * side;
      const ez = -Math.sin(yaw) * side;
      const middle = BANNER.gap + BANNER.width / 2;
      const outer = BANNER.gap + BANNER.width;
      let below = foot;
      for (const d of [BANNER.gap, middle, outer]) below = Math.max(below, groundY(world, mx + ex * d, mz + ez * d));
      const bottom = below + BANNER.bottom;
      for (const h of [bottom + 0.02, bottom + BANNER.height - 0.02]) {
        frame.push({
          span,
          matrix: rod(new Vector3(mx, h, mz), new Vector3(mx + ex * (outer + 0.05), h, mz + ez * (outer + 0.05)), 0.018),
          color: GOLD,
        });
      }
      minBannerM = Math.min(minBannerM, bottom - below);
      const cx = mx + ex * middle;
      const cz = mz + ez * middle;
      banners.push({
        span,
        x: cx,
        z: cz,
        yaw,
        text: site.banners[end],
        matrix: new Matrix4().compose(
          new Vector3(cx, bottom + BANNER.height / 2, cz),
          new Quaternion().setFromAxisAngle(UP, yaw),
          new Vector3(BANNER.width, BANNER.height, 1),
        ),
      });
    }

    spans.push({
      id: site.id,
      length,
      x: (ax + bx) / 2,
      z: (az + bz) / 2,
      radius: length / 2 + BANNER.gap + BANNER.width + 0.1,
      minWireM,
      minPennantM,
      minBannerM,
      pennants: count,
    });
  });

  let stageY = -Infinity;
  for (const [px, pz] of footprint(CHEER_STAGE.halfW, CHEER_STAGE.halfD)) stageY = Math.max(stageY, groundY(world, px, pz));
  return { frame, pennants, banners, masts, spans, stageY };
}
