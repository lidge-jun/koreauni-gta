/** The eight props, each as a list of pieces in its own frame. Feet go SKIRT_M into the ground. */
import { ExtrudeGeometry, Shape, SphereGeometry, TorusGeometry } from 'three/webgpu';
import { BANNER_PARTS, FLAG_PARTS, GUIDE_PART, WARMUP_PART } from './atlas.ts';
import { BALL, BOTTLE, bar, box, CAGE_WIRE, cloth, CRIMSON, DARK, GOAL_NET, IVORY, net, print, RUBBER, solid, STEEL, WHITE, WOOD, YELLOW } from './parts.ts';
import type { Finish, Piece, V3 } from './parts.ts';
import { SKIRT_M } from './seat.ts';
import type { PropKind, PropSite } from './sites.ts';

const SIDES = [-1, 1] as const;

/** Inner measures of a full-size goal. */
export const GOAL = { width: 7.32, height: 2.44, post: 0.06, depthTop: 0.9, depthFoot: 1.95 } as const;
function goal(): Piece[] {
  const { width, height, post, depthTop, depthFoot } = GOAL;
  const x = width / 2 + post;
  const y = height + post;
  const thin = 0.028;
  const out: Piece[] = [bar(WHITE, [-x - post, y, 0], [x + post, y, 0], post, 14)];
  for (const s of SIDES) {
    out.push(bar(WHITE, [s * x, -SKIRT_M, 0], [s * x, y, 0], post, 14));
    out.push(bar(WHITE, [s * x, y, 0], [s * x, y, -depthTop], thin));
    out.push(bar(WHITE, [s * x, y, -depthTop], [s * x, 0.03, -depthFoot], thin));
    out.push(bar(WHITE, [s * x, 0.03, 0], [s * x, 0.03, -depthFoot], thin));
    out.push(bar(DARK, [s * x, -SKIRT_M, -depthFoot], [s * x, 0.05, -depthFoot], thin * 1.3));
  }
  // The rear bars come in short lengths, so that they follow the ground.
  const n = 6;
  for (let i = 0; i < n; i++) out.push(bar(WHITE, [-x + (2 * x * i) / n, 0.03, -depthFoot], [-x + (2 * x * (i + 1)) / n, 0.03, -depthFoot], thin));
  out.push(bar(WHITE, [-x, y, -depthTop], [x, y, -depthTop], thin));
  const foot = 0.04;
  out.push(net(GOAL_NET, [[x, foot, -depthFoot], [-x, foot, -depthFoot], [-x, y, -depthTop], [x, y, -depthTop]], 14, 6, 0.07));
  out.push(net(GOAL_NET, [[-x, y, 0], [x, y, 0], [x, y, -depthTop], [-x, y, -depthTop]], 10, 2, -0.05));
  for (const s of SIDES) out.push(net(GOAL_NET, [[s * x, foot, 0], [s * x, foot, -depthFoot], [s * x, y, -depthTop], [s * x, y, 0]], 4, 6, s * 0.03));
  return out;
}

/** Seat of planks on steel legs, with a rest at its back when there is room. */
function bench(width: number, u: number, v: number, frame: Finish, legs: number, rest: boolean): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < 3; i++) out.push(box(WOOD, [width, 0.04, 0.115], [u, 0.45, v + (i - 1) * 0.13]));
  if (rest) for (let i = 0; i < 2; i++) out.push(box(WOOD, [width, 0.11, 0.035], [u, 0.68 + i * 0.15, v - 0.235 - i * 0.03], -0.17));
  for (let i = 0; i < legs; i++) {
    const at = u + (width - 0.3) * (i / (legs - 1) - 0.5);
    for (const s of SIDES) out.push(box(frame, [0.045, 0.43 + SKIRT_M, 0.045], [at, (0.43 - SKIRT_M) / 2, v + s * 0.15]));
    out.push(box(frame, [0.045, 0.035, 0.37], [at, 0.41, v]));
    if (rest) out.push(box(frame, [0.04, 0.48, 0.035], [at, 0.64, v - 0.215], -0.17));
  }
  return out;
}

/** Side view of the canopy, from the foot of its back to its front edge. */
const CANOPY: readonly (readonly [v: number, y: number])[] = [[-0.74, 0.16], [-0.76, 1.1], [-0.68, 1.62], [-0.44, 1.95], [-0.05, 2.12], [0.4, 2.17], [0.78, 2.12]];
export const DUGOUT = { width: 5, height: 2.25 } as const;
function dugout(): Piece[] {
  const { width } = DUGOUT;
  const half = width / 2;
  const out = bench(4.4, 0, -0.32, STEEL, 5, true);
  for (let i = 0; i + 1 < CANOPY.length; i++) {
    const [[az, ay], [bz, by]] = [CANOPY[i]!, CANOPY[i + 1]!];
    const l = Math.hypot(bz - az, by - ay) + 0.02;
    out.push(box(CRIMSON, [width, 0.03, l], [0, (ay + by) / 2, (az + bz) / 2], -Math.atan2(by - ay, bz - az)));
    for (const u of [-half, 0, half]) out.push(bar(WHITE, [u, ay, az], [u, by, bz], 0.032, 8));
  }
  const [frontV, frontY] = CANOPY[CANOPY.length - 1]!;
  out.push(box(IVORY, [width + 0.06, 0.12, 0.03], [0, frontY - 0.02, frontV]));
  for (const s of SIDES) {
    // A low wing closes each end, and a slim post carries the front edge.
    const wing = new Shape();
    wing.moveTo(0.73, 0.16);
    wing.lineTo(0.75, 1.1);
    wing.lineTo(0.67, 1.6);
    wing.lineTo(0.45, 1.92);
    wing.lineTo(-0.05, 1.25);
    wing.lineTo(-0.3, 0.7);
    wing.lineTo(-0.3, 0.16);
    out.push(solid(new ExtrudeGeometry(wing, { depth: 0.02, bevelEnabled: false }).rotateY(Math.PI / 2).translate(s * half - 0.01, 0, 0), CRIMSON));
    out.push(bar(WHITE, [s * half, -SKIRT_M, 0.7], [s * half, 2.13, 0.7], 0.032, 8));
    out.push(bar(WHITE, [s * half, 0.16, -0.74], [s * half, 0.16, 0.7], 0.026, 8));
  }
  for (const u of [-half, 0, half]) out.push(bar(WHITE, [u, -SKIRT_M, -0.74], [u, 0.2, -0.74], 0.032, 8));
  return [...out, ...bottles(1.75, 0.42)];
}

export const BOTTLES = 6;
/** Six bottles in a carrier with a handle. */
function bottles(u: number, v: number): Piece[] {
  const on = [u, v] as const;
  const out: Piece[] = [box(CRIMSON, [0.38, 0.09, 0.26], [u, 0.045, v], 0, on)];
  for (const s of SIDES) out.push(bar(STEEL, [u + s * 0.18, 0.08, v], [u + s * 0.18, 0.34, v], 0.008, 6, on));
  out.push(bar(STEEL, [u - 0.18, 0.34, v], [u + 0.18, 0.34, v], 0.011, 6, on));
  for (let i = 0; i < BOTTLES; i++) {
    const [a, b] = [u + ((i % 3) - 1) * 0.11, v + (i < 3 ? -0.06 : 0.06)];
    out.push(bar(BOTTLE, [a, 0.04, b], [a, 0.23, b], 0.036, 10, on), bar(CRIMSON, [a, 0.23, b], [a, 0.265, b], 0.02, 8, on));
  }
  return out;
}

export const FLAG = { pole: 1.52, width: 0.45, height: 0.35 } as const;
function cornerFlag(site: PropSite): Piece[] {
  const { pole, width, height } = FLAG;
  return [
    bar(YELLOW, [0, -SKIRT_M, 0], [0, pole, 0], 0.016, 8), bar(DARK, [0, -SKIRT_M, 0], [0, 0.05, 0], 0.05, 10),
    cloth(FLAG_PARTS[site.variant], width, height, 0.014, pole - height - 0.02, 0.085, site.x * 0.7, false),
  ];
}
export const BANNER = { pole: 5, width: 0.88, height: 2.75, foot: 2.1 } as const;
function bannerPole(site: PropSite): Piece[] {
  const { pole, width, height, foot } = BANNER;
  const top = foot + height;
  return [
    bar(DARK, [0, -SKIRT_M, 0], [0, 0.12, 0], 0.16, 16), bar(WHITE, [0, -SKIRT_M, 0], [0, pole, 0], 0.038, 12), solid(new SphereGeometry(0.06, 10, 8).translate(0, pole + 0.04, 0), YELLOW),
    ...[foot, top].map((y) => bar(WHITE, [0, y, 0], [width + 0.08, y, 0], 0.014, 8)),
    cloth(BANNER_PARTS[site.variant], width, height, 0.05, foot, 0.13, site.x * 0.7, true),
  ];
}

export const BALLS = 6;
export const BALL_RADIUS_M = 0.12;
export const CAGE = { width: 1.1, depth: 0.62, low: 0.2, high: 0.92 } as const;
function ballCage(u: number): Piece[] {
  const { width, depth, low, high } = CAGE;
  const [w, d] = [width / 2, depth / 2];
  const out: Piece[] = [box(DARK, [width, 0.03, depth], [u, low, 0])];
  for (const s of SIDES) for (const q of SIDES) out.push(bar(CRIMSON, [u + s * w, -SKIRT_M, q * d], [u + s * w, high, q * d], 0.02, 8));
  for (const y of [low, high]) {
    for (const s of SIDES) out.push(bar(CRIMSON, [u - w, y, s * d], [u + w, y, s * d], 0.016, 8), bar(CRIMSON, [u + s * w, y, -d], [u + s * w, y, d], 0.016, 8));
  }
  const corner = (a: number, y: number, b: number): V3 => [u + a * w, y, b * d];
  for (const s of SIDES) {
    out.push(net(CAGE_WIRE, [corner(-s, low, s), corner(s, low, s), corner(s, high, s), corner(-s, high, s)], 1, 1));
    out.push(net(CAGE_WIRE, [corner(s, low, s), corner(s, low, -s), corner(s, high, -s), corner(s, high, s)], 1, 1));
  }
  // Four balls on the floor, and two that rest on a pair of them each.
  const r = BALL_RADIUS_M;
  const floor = low + 0.015 + r;
  const upper = floor + Math.sqrt((2 * r) ** 2 - 0.125 ** 2 - 0.13 ** 2);
  const places: V3[] = [[-0.38, floor, -0.13], [-0.13, floor, 0.13], [0.13, floor, -0.13], [0.38, floor, 0.13], [-0.255, upper, 0], [0.255, upper, 0]];
  places.forEach(([a, y, b], i) => {
    const turn = i * 1.1;
    out.push(solid(new SphereGeometry(r, 16, 10).translate(u + a, y, b), BALL));
    for (const k of [0, Math.PI / 2]) out.push(solid(new TorusGeometry(r, 0.0035, 3, 22).rotateY(k + turn).rotateZ(turn * 0.4).translate(u + a, y, b), DARK));
  });
  return out;
}
const courtSet = (): Piece[] => [...bench(1.8, -0.7, 0.03, CRIMSON, 3, true), ...ballCage(1.03)];

/** A rubber mat that lies on the ground. Its short lengths follow every bend. */
function mat(width: number, depth: number): Piece[] {
  const [nu, nv] = [Math.round(width / 0.36), Math.round(depth / 0.36)];
  const out: Piece[] = [];
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) {
    out.push(box(RUBBER, [width / nu, 0.24, depth / nv], [width * ((i + 0.5) / nu - 0.5), -0.08, depth * ((k + 0.5) / nv - 0.5)]));
  }
  return out;
}

/** Heights of the three bars, from the lowest to the highest. */
export const PULLUP_BARS_M = [1.5, 1.85, 2.2] as const;
function pullupBars(): Piece[] {
  const step = 1.32;
  const out = mat(4.24, 1.24);
  for (let i = 0; i <= PULLUP_BARS_M.length; i++) {
    const u = (i - 1.5) * step;
    const top = Math.max(PULLUP_BARS_M[i - 1] ?? 0, PULLUP_BARS_M[i] ?? 0) + 0.1;
    out.push(bar(CRIMSON, [u, -SKIRT_M, 0], [u, top, 0], 0.045, 12), bar(YELLOW, [u, top, 0], [u, top + 0.03, 0], 0.05, 12));
    const h = PULLUP_BARS_M[i];
    if (h !== undefined) out.push(bar(STEEL, [u, h, 0], [u + step, h, 0], 0.017, 10));
  }
  return out;
}
export const PARALLEL = { height: 1.3, apart: 0.54, length: 2.1 } as const;
function parallelBars(): Piece[] {
  const { height, apart, length } = PARALLEL;
  const out = mat(2.74, 1.14);
  for (const s of SIDES) {
    out.push(bar(STEEL, [-length / 2, height, (s * apart) / 2], [length / 2, height, (s * apart) / 2], 0.024, 12));
    for (const q of SIDES) {
      out.push(bar(CRIMSON, [q * 0.8, -SKIRT_M, (s * apart) / 2], [q * 0.8, height, (s * apart) / 2], 0.04, 12));
      out.push(bar(YELLOW, [(q * length) / 2, height, (s * apart) / 2], [q * (length / 2 + 0.02), height, (s * apart) / 2], 0.028, 10));
    }
  }
  return out;
}

export const BOARD = { u: -1.05, y: 1.45, width: 1.5, height: 0.945 } as const;
function signSet(site: PropSite): Piece[] {
  const { u, y, width, height } = BOARD;
  const out = bench(1.7, 0.98, 0, CRIMSON, 3, true);
  for (const s of SIDES) out.push(bar(DARK, [u + s * 0.79, -SKIRT_M, 0], [u + s * 0.79, y + height / 2 + 0.14, 0], 0.036, 10));
  out.push(box(DARK, [width + 0.05, height + 0.05, 0.04], [u, y, 0]), box(CRIMSON, [width + 0.2, 0.06, 0.16], [u, y + height / 2 + 0.07, 0]));
  const [front, back] = site.variant === 0 ? [GUIDE_PART, WARMUP_PART] : [WARMUP_PART, GUIDE_PART];
  out.push(print(front, width, height, [u, y, 0.024]), print(back, width, height, [u, y, -0.024], true));
  return out;
}

const BUILD: Readonly<Record<PropKind, (site: PropSite) => Piece[]>> = {
  goal, dugout, corner_flag: cornerFlag, banner_pole: bannerPole, court_set: courtSet, pullup_bars: pullupBars, parallel_bars: parallelBars, sign_set: signSet,
};
export const piecesOf = (site: PropSite): Piece[] => BUILD[site.kind](site);
