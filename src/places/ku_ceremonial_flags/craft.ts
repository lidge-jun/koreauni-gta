/**
 * Geometry of the flags, one for each draw call, and the wind.
 *   poles   granite base, steel pole, pulley, ropes and golden finial (vertex colours), for a pole of SIDE_HEIGHT_M
 *   flags   the plain cloth with a grid of 18 by 10
 *   ground  shade around the bases by day, and the light of the lamps on the ground after dark
 *
 * Metres, foot of the pole at the origin, front towards +z, the cloth towards +x.
 */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, LatheGeometry, PlaneGeometry, TorusGeometry, Vector2 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BASE_RADIUS_M, CLOTH, MODULE_NAME, POLES, SIDE_HEIGHT_M, SITE_COUNT, SKIRT_M } from './sites.ts';

// ---- wind

/** Numbers for the tests, nodes for the shader. One formula serves both, so the tests check what is drawn. */
export interface Algebra<T> {
  num(v: number): T;
  add(a: T, b: T): T;
  mul(a: T, b: T): T;
  sin(a: T): T;
}
export const NUMBERS: Algebra<number> = { num: (v) => v, add: (a, b) => a + b, mul: (a, b) => a * b, sin: Math.sin };

/** Two waves run from the hoist to the fly: the swell of the main wind and quick ripples. Speeds are multiples of 0.1, see WIND_PERIOD_S. */
export const WAVES = {
  swell: { across: 5.2, up: 0.9, speed: 4.1, share: 0.74 },
  ripple: { across: 11.9, up: -1.9, speed: 7.3, share: 0.26 },
} as const;
export const GUST = { speed: 0.6, share: 0.32 } as const;
/** Farthest swing of the fly along the normal, metres. */
export const SWING_M = 0.28;
/** Share of the swing that a soaked cloth loses. */
export const WET_CALM = 0.55;
/** How far the fly hangs below the hoist: always, and in addition when soaked, metres. */
export const DROOP_M = { dry: 0.09, wet: 0.36 } as const;
/** After this time all waves are back where they began, so the clock can start again without a jump. */
export const WIND_PERIOD_S = 20 * Math.PI;

export interface Breeze<T> { readonly phase: T; readonly seconds: T; /** 0 dry, 1 soaked */ readonly wet: T }

/**
 * How far a point of the cloth is away from its place in the plain rectangle: along the row, up, and out of the plane, metres.
 * u: 0 at the hoist, 1 at the fly. v: 0 at the lower edge, 1 at the upper. Everything has the factor u, so the hoist never moves.
 */
export function flutter<T>(k: Algebra<T>, u: T, v: T, { phase, seconds, wet }: Breeze<T>): [x: T, y: T, z: T] {
  const { num, add, mul, sin } = k;
  const wave = (w: { across: number; up: number; speed: number }, turn: number): T =>
    sin(add(add(mul(u, num(w.across)), mul(v, num(w.up))), add(mul(seconds, num(-w.speed)), mul(phase, num(turn)))));
  const gust = add(num(1 - GUST.share / 2), mul(sin(add(mul(seconds, num(GUST.speed)), phase)), num(GUST.share / 2)));
  const force = mul(gust, add(num(1), mul(wet, num(-WET_CALM))));
  // Free at the fly, held at the hoist.
  const free = mul(u, add(num(0.45), mul(u, num(0.55))));
  const out = mul(mul(free, force), mul(add(mul(wave(WAVES.swell, 1), num(WAVES.swell.share)), mul(wave(WAVES.ripple, 2), num(WAVES.ripple.share))), num(SWING_M)));
  const sag = add(num(DROOP_M.dry), mul(wet, num(DROOP_M.wet)));
  const bob = mul(mul(wave(WAVES.swell, 1), force), num(0.022));
  const down = mul(mul(u, u), add(mul(sag, num(-1)), bob));
  // Cloth does not stretch: what hangs and what lies in folds is missing in length.
  const short = mul(mul(mul(u, u), u), add(num(-0.05), mul(mul(sag, sag), num(-2 / 3 / CLOTH.width))));
  return [short, down, out];
}

/** A point of the moving cloth in the frame of its pole, seen from the lower end of the hoist. */
export function clothPoint(u: number, v: number, breeze: Breeze<number>): [x: number, y: number, z: number] {
  const [x, y, z] = flutter(NUMBERS, u, v, breeze);
  return [u * CLOTH.width + x, v * CLOTH.height + y, z];
}

// ---- poles

interface Finish { readonly hex: number; readonly rough: number; readonly metal: number; /** speckles of stone */ readonly grain: number; /** shines by itself after dark */ readonly glow?: number }
const GRANITE: Finish = { hex: 0xb4afa6, rough: 0.86, metal: 0, grain: 1 };
const POLISHED: Finish = { hex: 0xcac5bb, rough: 0.5, metal: 0, grain: 0.75 };
const STEEL: Finish = { hex: 0xc3c8cc, rough: 0.34, metal: 0.86, grain: 0 };
const DARK_STEEL: Finish = { hex: 0x7c8388, rough: 0.42, metal: 0.8, grain: 0 };
const GOLD: Finish = { hex: 0xd9a63c, rough: 0.22, metal: 0.88, grain: 0 };
const ROPE: Finish = { hex: 0xe9e2d0, rough: 0.9, metal: 0, grain: 0 };
const LENS: Finish = { hex: 0xfff1d6, rough: 0.25, metal: 0, grain: 0, glow: 2.4 };

/** Top of the granite. */
export const BASE_TOP_M = 0.34;
/** Radius of the pole at the foot and below the finial. */
export const SHAFT_RADIUS_M = { foot: 0.056, top: 0.033 } as const;
/** Below this height all poles are alike. From here on the taller one is stretched. */
const STRETCH_FROM_M = 1.3;
const HOIST_TOP_M = SIDE_HEIGHT_M - CLOTH.below;
/** Upper end of the shaft, where the pulley and the finial sit. */
const SHAFT_TOP_M = SIDE_HEIGHT_M - 0.255;
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Share of the extra height of a taller pole by which a point moves up. */
export const stretchAt = (y: number): number => clamp01((y - STRETCH_FROM_M) / (HOIST_TOP_M - CLOTH.height - 0.1 - STRETCH_FROM_M));

/** Warm light of the lamps on the base: strong right above them, weak along the pole, and once more on the pulley and the gold that look down. */
function spill(y: number, ny: number): number {
  if (y < BASE_TOP_M - 0.02) return y > 0.12 && ny > 0.5 ? 0.35 : 0.04;
  if (y < 1.6) return 0.75 * Math.exp(-(y - BASE_TOP_M) * 1.7) + 0.06;
  return 0.06 + 0.5 * clamp01((y - (SIDE_HEIGHT_M - 1.9)) / 1.5) * (0.7 + 0.3 * clamp01(0.5 - ny));
}

function finished(source: BufferGeometry, f: Finish, tint = 1): BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  if (g !== source) source.dispose();
  g.deleteAttribute('uv');
  const at = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const c = new Color(f.hex);
  const color = new Float32Array(at.count * 3);
  const look = new Float32Array(at.count * 3);
  const light = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i);
    // Darker near the ground, where rain splashes.
    const k = tint * (f.grain > 0 && n.getY(i) < 0.5 ? 0.74 + 0.26 * clamp01((y + 0.02) / 0.2) : 1);
    color.set([c.r * k, c.g * k, c.b * k], i * 3);
    look.set([f.rough, f.metal, f.grain], i * 3);
    light.set([f.glow ?? 0, f.glow ? 0 : spill(y, n.getY(i)), stretchAt(y)], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  g.setAttribute('aSurface', new Float32BufferAttribute(look, 3));
  g.setAttribute('aLight', new Float32BufferAttribute(light, 3));
  return g;
}

/** Points of an outline [radius, height] turned about the pole. */
const turned = (outline: readonly (readonly [number, number])[], sides: number): BufferGeometry => new LatheGeometry(outline.map(([r, y]) => new Vector2(r, y)), sides);
/** The same with flat faces, turned so that a face looks to the front. */
function octagon(outline: readonly (readonly [number, number])[]): BufferGeometry {
  const smooth = turned(outline, 8).rotateY(Math.PI / 8);
  const g = smooth.toNonIndexed();
  smooth.dispose();
  g.computeVertexNormals();
  return g;
}
/** An upright rod. */
const rod = (r0: number, r1: number, y0: number, y1: number, sides: number, x = 0, z = 0): BufferGeometry => new CylinderGeometry(r1, r0, y1 - y0, sides, 1, true).translate(x, (y0 + y1) / 2, z);

function joined(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error(MODULE_NAME + ': the parts of ' + name + ' do not fit together');
  for (const p of parts) p.dispose();
  g.name = MODULE_NAME + '.' + name;
  return g;
}

export function buildPoles(): BufferGeometry {
  const out: BufferGeometry[] = [];
  const R = BASE_RADIUS_M;
  // Two courses of granite with chamfered edges, the upper one polished.
  out.push(finished(octagon([[R, -SKIRT_M], [R, 0.145], [R - 0.018, 0.163], [0.2, 0.163]]), GRANITE));
  out.push(finished(octagon([[0.262, 0.155], [0.25, 0.318], [0.232, BASE_TOP_M], [0, BASE_TOP_M]]), POLISHED));
  // Flange with eight bolts and a conical shoe.
  out.push(finished(turned([[0.142, BASE_TOP_M - 0.004], [0.142, BASE_TOP_M + 0.014], [0.136, BASE_TOP_M + 0.02], [0.086, BASE_TOP_M + 0.022], [0.072, BASE_TOP_M + 0.09], [0.066, BASE_TOP_M + 0.15], [0.056, BASE_TOP_M + 0.156]], 24), STEEL));
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    out.push(finished(new CylinderGeometry(0.0095, 0.0095, 0.02, 6).translate(Math.cos(a) * 0.115, BASE_TOP_M + 0.028, Math.sin(a) * 0.115), DARK_STEEL));
  }
  // Four small lamps look up from the corners of the upper course.
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) / 4) * Math.PI * 2;
    const [x, z] = [Math.cos(a) * 0.185, Math.sin(a) * 0.185];
    out.push(finished(new CylinderGeometry(0.024, 0.027, 0.034, 12).translate(x, BASE_TOP_M + 0.015, z), DARK_STEEL));
    out.push(finished(new CylinderGeometry(0.0175, 0.0175, 0.004, 12).translate(x, BASE_TOP_M + 0.0335, z), LENS));
  }
  // The shaft tapers. It is cut where the stretch of the taller pole begins and ends.
  const cuts = [BASE_TOP_M + 0.1, STRETCH_FROM_M, HOIST_TOP_M - CLOTH.height - 0.1, SHAFT_TOP_M];
  const radius = (y: number): number => SHAFT_RADIUS_M.foot + ((SHAFT_RADIUS_M.top - SHAFT_RADIUS_M.foot) * (y - cuts[0]!)) / (SHAFT_TOP_M - cuts[0]!);
  out.push(finished(turned(cuts.map((y) => [radius(y), y] as const), 24), STEEL));
  // Joint sleeve, and the cleat to which the rope is tied.
  out.push(finished(turned([[radius(1), 1.02], [0.064, 1.025], [0.064, 1.055], [radius(1.06), 1.06]], 20), DARK_STEEL));
  out.push(finished(new BoxGeometry(0.036, 0.024, 0.02).translate(0.068, 1.19, 0), DARK_STEEL));
  out.push(finished(new CylinderGeometry(0.0075, 0.0075, 0.13, 8).translate(0.088, 1.19, 0), DARK_STEEL));
  for (let i = 0; i < 3; i++) out.push(finished(new TorusGeometry(0.017, 0.0055, 5, 12).rotateX(Math.PI / 2).translate(0.088, 1.172 + i * 0.0115, 0), ROPE));
  // Both runs of the halyard, from the cleat to the wheel.
  const wheelY = SHAFT_TOP_M - 0.035;
  const hoistX = CLOTH.hoist - 0.012;
  for (const [x, z] of [[hoistX, 0.011], [hoistX - 0.018, -0.011]] as const) {
    out.push(finished(rod(0.0042, 0.0042, 1.2, STRETCH_FROM_M, 5, x, z), ROPE));
    out.push(finished(rod(0.0042, 0.0042, STRETCH_FROM_M, cuts[2]!, 5, x, z), ROPE));
    out.push(finished(rod(0.0042, 0.0042, cuts[2]!, wheelY, 5, x, z), ROPE));
  }
  // Snap hooks at the two corners and the middle of the hoist.
  for (const down of [0.02, CLOTH.height / 2, CLOTH.height - 0.02]) {
    out.push(finished(new TorusGeometry(0.0125, 0.0032, 5, 12).translate(hoistX + 0.006, HOIST_TOP_M - down, 0), GOLD));
  }
  // Pulley: cheeks, wheel and axle on a bracket.
  out.push(finished(new BoxGeometry(0.075, 0.016, 0.03).translate(0.052, wheelY + 0.026, 0), DARK_STEEL));
  for (const z of [-0.014, 0.014]) out.push(finished(new BoxGeometry(0.05, 0.062, 0.004).translate(0.078, wheelY, z), DARK_STEEL));
  out.push(finished(new CylinderGeometry(0.022, 0.022, 0.018, 16).rotateX(Math.PI / 2).translate(0.078, wheelY, 0), STEEL));
  // Truck and finial: a golden ball in a calyx that ends in a bud.
  out.push(finished(turned([[0.033, SHAFT_TOP_M - 0.012], [0.052, SHAFT_TOP_M - 0.006], [0.052, SHAFT_TOP_M + 0.014], [0.03, SHAFT_TOP_M + 0.022], [0.021, SHAFT_TOP_M + 0.04]], 24), STEEL));
  const ball = 0.084;
  const middle = SHAFT_TOP_M + 0.122;
  const outline: [number, number][] = [[0.021, SHAFT_TOP_M + 0.036], [0.044, SHAFT_TOP_M + 0.045], [0.05, SHAFT_TOP_M + 0.055], [0.042, middle - 0.072]];
  for (let i = 3; i <= 13; i++) { const a = (i / 15) * Math.PI; outline.push([Math.sin(a) * ball, middle - Math.cos(a) * ball]); }
  const neck = middle + 0.079;
  outline.push([0.03, neck + 0.003], [0.031, neck + 0.012], [0.022, neck + 0.028], [0.009, neck + 0.044], [0, SIDE_HEIGHT_M]);
  out.push(finished(turned(outline, 28), GOLD));
  return joined(out, 'poles');
}

// ---- flags

/** The plain cloth seen from the foot of a side pole. uv: from the hoist to the fly, and up. */
export function buildFlags(): BufferGeometry {
  const g = new PlaneGeometry(CLOTH.width, CLOTH.height, CLOTH.columns, CLOTH.rows).translate(CLOTH.hoist + CLOTH.width / 2, HOIST_TOP_M - CLOTH.height / 2, 0);
  g.name = MODULE_NAME + '.flags';
  return g;
}

// ---- ground

/** The sheet with shade and light lies this far above the ground. */
export const SHEET_M = 0.012;
/** It reaches this far beyond the middles of the outer poles. */
export const SHEET_REACH_M = 1.5;

/**
 * One soft sheet for each site, because the ground is a little different everywhere. aPart holds the number of the site, the shade by day and the
 * light after dark. ground: height of the ground at a point of a row's frame, seen from the foot of its middle pole.
 */
export function buildGround(ground: (index: number, u: number, v: number) => number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const [w, d] = [POLES[2]!.u + SHEET_REACH_M, SHEET_REACH_M];
  for (let i = 0; i < SITE_COUNT; i++) {
    const g = new PlaneGeometry(2 * w, 2 * d, 50, 20).rotateX(-Math.PI / 2);
    g.deleteAttribute('uv');
    const at = g.getAttribute('position');
    const part = new Float32Array(at.count * 3);
    for (let k = 0; k < at.count; k++) {
      const [x, z] = [at.getX(k), at.getZ(k)];
      at.setY(k, ground(i, x, z) + SHEET_M);
      const edge = clamp01((w - Math.abs(x)) * 2.5) * clamp01((d - Math.abs(z)) * 2.5);
      let dark = 0;
      let light = 0;
      for (const { u } of POLES) {
        const off = Math.max(0, Math.hypot(x - u, z) - BASE_RADIUS_M * 0.95);
        dark = Math.max(dark, 0.5 * Math.exp(-off * 6.5));
        light = Math.max(light, Math.exp(-((off / 0.62) ** 2)));
      }
      part.set([i, dark * edge, light * edge], k * 3);
    }
    g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  return joined(parts, 'ground');
}
