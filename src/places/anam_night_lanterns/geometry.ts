/**
 * Shapes of 'anam_night_lanterns', built once in map coordinates:
 *   frame:  cables, wall brackets, sockets, lantern caps and tassels
 *   lights: paper, glass and bulbs, everything that shines
 * Every span owns one run of the index, so that a far string can be left out without touching the vertices.
 *
 * aSway.xy  way of the wind on the map, times the share of it that this point follows, 0 at the walls
 * aSway.z   phase of the string
 * aSway.w   metres below the cable, so that lanterns swing
 * aPaint    linear colour, and metalness (frame) or strength of the light (lights)
 * aShade    only lights: height inside the shade 0..1, and the number of bamboo rings, 0 for glass
 */
import { BufferAttribute, BufferGeometry, Color, Sphere, Vector3 } from 'three/webgpu';
import { ANCHOR_GAP_M, CREAM, CRIMSON, dip, HANG_SIZE, swayWeight } from './sites.ts';
import type { Hang, PlacedSpan } from './sites.ts';

export interface Run { readonly start: number; readonly count: number }
export interface SpanGeometry { readonly geometry: BufferGeometry; readonly runs: readonly Run[] }

const CABLE = 0x1b1a1a;
const IRON = 0x3a3835;
const STEEL = 0x8a8d8f;
const WOOD = 0x3c2417;
const BRASS = 0x9a7434;
export const CABLE_RADIUS_M = 0.011;
/** Straight pieces of a cable. */
export const CABLE_PIECES = 28;
/** Half width and half height of the plate on the wall, metres. */
export const PLATE = { halfW: 0.07, halfH: 0.1, back: 0.004, front: 0.018 } as const;

/** Light of a bulb and of the shades. Crimson paper swallows most of it, so it is lit more strongly. */
const POWER = { bulb: 2.6, glass: 1.15, hanji: 1, crimson: 2.1 } as const;

interface Sway { readonly x: number; readonly z: number; readonly phase: number; /** height of the cable above the point */ readonly from: number }
interface Look { readonly hex: number; readonly w: number; readonly rings?: number; readonly v0?: number; readonly v1?: number }
const colour = new Color();

class Builder {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly paint: number[] = [];
  readonly sway: number[] = [];
  readonly shade: number[] = [];
  readonly index: number[] = [];
  readonly runs: Run[] = [];
  private from = 0;

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, s: Sway, look: Look, v = 0): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    colour.setHex(look.hex);
    this.position.push(x, y, z);
    this.normal.push(nx / l, ny / l, nz / l);
    this.paint.push(colour.r, colour.g, colour.b, look.w);
    this.sway.push(s.x, s.z, s.phase, Number.isFinite(s.from) ? Math.max(0, s.from - y) : 0);
    this.shade.push(v, look.rings ?? 0);
    return this.position.length / 3 - 1;
  }

  /** Turns a profile of [radius, height] around the upright axis through x, z. It runs from the bottom to the top. */
  lathe(x: number, y: number, z: number, profile: readonly (readonly [number, number])[], sides: number, s: Sway, look: Look): void {
    const first = this.position.length / 3;
    const [low, high] = [profile[0][1], profile[profile.length - 1][1]];
    profile.forEach(([r, h], k) => {
      const [p, q] = [profile[Math.max(0, k - 1)], profile[Math.min(profile.length - 1, k + 1)]];
      // Outwards, square to the profile.
      const [out, up] = [q[1] - p[1], p[0] - q[0]];
      const v = high > low ? (h - low) / (high - low) : 0;
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2;
        const [c, d] = [Math.cos(t), Math.sin(t)];
        this.vertex(x + c * r, y + h, z + d * r, c * out, up, d * out, s, look, (look.v0 ?? 0) + ((look.v1 ?? 1) - (look.v0 ?? 0)) * v);
      }
    });
    const row = sides + 1;
    for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i < sides; i++) {
      const a = first + k * row + i;
      if (profile[k + 1][0] > 0) this.index.push(a, a + row, a + row + 1);
      if (profile[k][0] > 0) this.index.push(a, a + row + 1, a + 1);
    }
  }

  /** Box in the frame of a wall: u along it, y up, w away from it. */
  wallBox(x: number, y: number, z: number, n: readonly [number, number], u: number, h0: number, h1: number, w0: number, w1: number, look: Look): void {
    const still: Sway = { x: 0, z: 0, phase: 0, from: Number.NaN };
    const at = (a: number, h: number, w: number): [number, number, number] => [x + n[1] * a + n[0] * w, y + h, z - n[0] * a + n[1] * w];
    const face = (p: readonly (readonly [number, number, number])[], nx: number, ny: number, nz: number): void => {
      const [a, b, c, d] = p.map(([q, h, w]) => this.vertex(...at(q, h, w), nx, ny, nz, still, look));
      this.index.push(a, b, c, a, c, d);
    };
    face([[-u, h0, w1], [u, h0, w1], [u, h1, w1], [-u, h1, w1]], n[0], 0, n[1]);
    face([[u, h0, w1], [u, h0, w0], [u, h1, w0], [u, h1, w1]], n[1], 0, -n[0]);
    face([[-u, h0, w0], [-u, h0, w1], [-u, h1, w1], [-u, h1, w0]], -n[1], 0, n[0]);
    face([[-u, h1, w1], [u, h1, w1], [u, h1, w0], [-u, h1, w0]], 0, 1, 0);
    face([[-u, h0, w0], [u, h0, w0], [u, h0, w1], [-u, h0, w1]], 0, -1, 0);
  }

  closeRun(): void {
    this.runs.push({ start: this.from, count: this.index.length - this.from });
    this.from = this.index.length;
  }

  finish(shaded: boolean): SpanGeometry {
    const g = new BufferGeometry();
    const set = (name: string, list: number[], size: number): void => { g.setAttribute(name, new BufferAttribute(new Float32Array(list), size)); };
    set('position', this.position, 3);
    set('normal', this.normal, 3);
    set('aPaint', this.paint, 4);
    set('aSway', this.sway, 4);
    if (shaded) set('aShade', this.shade, 2);
    g.setIndex(new BufferAttribute(new Uint32Array(this.index), 1));
    g.boundingSphere = new Sphere(new Vector3(), 0);
    return { geometry: g, runs: this.runs };
  }
}

/** The wind blows along the street, which is square to the string. */
const swayAt = (p: PlacedSpan, u: number, y: number): Sway => ({ x: -p.dir[1] * swayWeight(u), z: p.dir[0] * swayWeight(u), phase: p.phase, from: y });

function cable(b: Builder, p: PlacedSpan): void {
  const { span, dir, length, y } = p;
  const sides = 5;
  const first = b.position.length / 3;
  for (let k = 0; k <= CABLE_PIECES; k++) {
    const u = k / CABLE_PIECES;
    const slope = (-span.sag * 4 * (1 - 2 * u)) / length;
    const l = Math.hypot(1, slope);
    const cy = y - span.sag * dip(u);
    // The cable is one line for the wind: all points of a ring move alike.
    const s = { ...swayAt(p, u, cy), from: Number.NaN };
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      const [c, d] = [Math.cos(t), Math.sin(t)];
      const n = [-dir[1] * c - (dir[0] * slope * d) / l, d / l, dir[0] * c - (dir[1] * slope * d) / l] as const;
      b.vertex(span.a[0] + dir[0] * length * u + n[0] * CABLE_RADIUS_M, cy + n[1] * CABLE_RADIUS_M, span.a[1] + dir[1] * length * u + n[2] * CABLE_RADIUS_M, ...n, s, { hex: CABLE, w: 0 });
    }
  }
  const row = sides + 1;
  for (let k = 0; k < CABLE_PIECES; k++) for (let i = 0; i < sides; i++) {
    const a = first + k * row + i;
    b.index.push(a, a + row, a + row + 1, a, a + row + 1, a + 1);
  }
}

/** Plate with four bolts and an eye for the cable. All of it stays in front of the wall. */
function bracket(b: Builder, x: number, y: number, z: number, n: readonly [number, number]): void {
  const [wx, wz] = [x - n[0] * ANCHOR_GAP_M, z - n[1] * ANCHOR_GAP_M];
  b.wallBox(wx, y, wz, n, PLATE.halfW, -PLATE.halfH, PLATE.halfH, PLATE.back, PLATE.front, { hex: IRON, w: 0.6 });
  b.wallBox(wx, y, wz, n, 0.014, -0.03, 0.03, PLATE.front, ANCHOR_GAP_M + 0.012, { hex: STEEL, w: 0.85 });
  for (const u of [-1, 1]) for (const v of [-1, 1]) {
    const [bx, bz] = [wx + n[1] * u * 0.048, wz - n[0] * u * 0.048];
    b.wallBox(bx, y + v * 0.075, bz, n, 0.009, -0.009, 0.009, PLATE.front, PLATE.front + 0.008, { hex: STEEL, w: 0.85 });
  }
}

const RADIUS = HANG_SIZE.hanji.radius;
/** Radius of the wooden rings above and below the paper, and the height of the paper. */
const RING = 0.13;
const BODY = 0.45;
/** Paper body of the tall lantern, height above its lower ring. */
const PAPER: readonly (readonly [number, number])[] = Array.from({ length: 9 }, (_, i) => {
  const t = i / 8;
  return [RING + (RADIUS - RING) * Math.sin(Math.PI * t) ** 0.7, BODY * t] as const;
});
const GLOBE: readonly (readonly [number, number])[] = Array.from({ length: 9 }, (_, i) => {
  const t = (-Math.PI / 2) + (Math.PI * 0.86 * i) / 8;
  return [i === 0 ? 0 : HANG_SIZE.glass.radius * Math.cos(t), HANG_SIZE.glass.radius * (1 + Math.sin(t))] as const;
});

function hang(frame: Builder, lights: Builder, p: PlacedSpan, h: Hang): void {
  const s = swayAt(p, h.u, h.y);
  const { x, y, z } = h;
  const drop = HANG_SIZE[h.kind].drop;
  if (h.kind === 'bulb') {
    frame.lathe(x, y, z, [[0, -0.068], [0.02, -0.068], [0.02, -0.02], [0.012, 0.014], [0, 0.014]], 7, s, { hex: CABLE, w: 0 });
    lights.lathe(x, y - drop, z, [[0, 0], [0.024, 0.008], [0.039, 0.034], [0.038, 0.052], [0.022, 0.086], [0.016, 0.096]], 8, s, { hex: h.colour, w: POWER.bulb });
    return;
  }
  if (h.kind === 'glass') {
    frame.lathe(x, y, z, [[0, -0.135], [0.086, -0.14], [0.09, -0.12], [0.032, -0.08], [0.022, -0.03], [0.012, 0.014], [0, 0.014]], 10, s, { hex: BRASS, w: 0.8 });
    lights.lathe(x, y - drop, z, GLOBE, 14, s, { hex: h.colour, w: POWER.glass });
    return;
  }
  // Hook, upper cap, paper, lower cap and tassel.
  const [top, bottom] = [-0.1, -0.1 - BODY];
  frame.lathe(x, y, z, [[0, top + 0.026], [0.008, top + 0.026], [0.008, 0.014], [0, 0.014]], 5, s, { hex: STEEL, w: 0.85 });
  frame.lathe(x, y, z, [[0, top - 0.012], [RING + 0.008, top - 0.012], [RING + 0.014, top + 0.004], [RING + 0.008, top + 0.014], [0.05, top + 0.03], [0, top + 0.03]], 14, s, { hex: WOOD, w: 0 });
  frame.lathe(x, y, z, [[0, bottom - 0.026], [0.05, bottom - 0.026], [RING + 0.008, bottom - 0.014], [RING + 0.014, bottom - 0.004], [RING + 0.008, bottom + 0.012], [0, bottom + 0.012]], 14, s, { hex: WOOD, w: 0 });
  frame.lathe(x, y, z, [[0, -drop], [0.026, -drop], [0.019, bottom - 0.08], [0.027, bottom - 0.064], [0.016, bottom - 0.046], [0.004, bottom - 0.04], [0.004, bottom - 0.02]], 7, s, { hex: h.colour === CRIMSON ? BRASS : CRIMSON, w: 0 });
  if (h.colour === CRIMSON) {
    // As on a wedding lantern: a coloured body above a pale skirt.
    const cut = 2;
    lights.lathe(x, y + bottom, z, PAPER.slice(0, cut + 1), 16, s, { hex: CREAM, w: POWER.hanji, rings: 9, v1: cut / 8 });
    lights.lathe(x, y + bottom, z, PAPER.slice(cut), 16, s, { hex: CRIMSON, w: POWER.crimson, rings: 9, v0: cut / 8 });
  } else lights.lathe(x, y + bottom, z, PAPER, 16, s, { hex: h.colour, w: POWER.hanji, rings: 9 });
}

export function buildSpans(placed: readonly PlacedSpan[]): { readonly frame: SpanGeometry; readonly lights: SpanGeometry } {
  const [frame, lights] = [new Builder(), new Builder()];
  for (const p of placed) {
    const { a, b, yaws } = p.span;
    cable(frame, p);
    bracket(frame, a[0], p.y, a[1], [Math.sin(yaws[0]), Math.cos(yaws[0])]);
    bracket(frame, b[0], p.y, b[1], [Math.sin(yaws[1]), Math.cos(yaws[1])]);
    for (const h of p.hangs) hang(frame, lights, p, h);
    frame.closeRun();
    lights.closeRun();
  }
  return { frame: frame.finish(false), lights: lights.finish(true) };
}
