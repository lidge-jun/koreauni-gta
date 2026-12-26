/** Low-poly, merged WebGPU geometry for the alley string lights. */
import { BufferAttribute, BufferGeometry, Color, Sphere, Vector3 } from 'three/webgpu';
import { ANCHOR_GAP_M, BRACKET_STEEL, BULB_DROP_M, CABLE_DARK, CABLE_PIECES, CABLE_RADIUS_M, SOCKET_BRASS, SPAN_SITES, WARM_AMBER, dip, swayWeight } from './sites.ts';
import type { BulbPoint, PlacedSpan, SpanSite } from './sites.ts';

export interface Run { readonly start: number; readonly count: number }
export interface LayerGeometry { readonly geometry: BufferGeometry; readonly runs: readonly Run[] }
export interface StringLightGeometry { readonly hardware: LayerGeometry; readonly bulbs: LayerGeometry }

const PLATE = { halfW: 0.075, halfH: 0.095, back: 0.004, front: 0.022 } as const;
const colour = new Color();

type Sway = { readonly x: number; readonly z: number; readonly phase: number; readonly weight: number };
type Look = { readonly hex: number; readonly metalness: number };

class Builder {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly paint: number[] = [];
  readonly sway: number[] = [];
  readonly index: number[] = [];
  readonly runs: Run[] = [];
  private from = 0;

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, s: Sway, look: Look): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    colour.setHex(look.hex);
    this.position.push(x, y, z);
    this.normal.push(nx / l, ny / l, nz / l);
    this.paint.push(colour.r, colour.g, colour.b, look.metalness);
    this.sway.push(s.x, s.z, s.phase, s.weight);
    return this.position.length / 3 - 1;
  }

  lathe(x: number, y: number, z: number, profile: readonly (readonly [radius: number, height: number])[], sides: number, s: Sway, look: Look): void {
    const first = this.position.length / 3;
    for (let k = 0; k < profile.length; k++) {
      const [radius, height] = profile[k]!;
      const previous = profile[Math.max(0, k - 1)]!;
      const next = profile[Math.min(profile.length - 1, k + 1)]!;
      const out = next[1] - previous[1];
      const up = previous[0] - next[0];
      for (let i = 0; i <= sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        const c = Math.cos(angle), d = Math.sin(angle);
        this.vertex(x + c * radius, y + height, z + d * radius, c * out, up, d * out, s, look);
      }
    }
    const row = sides + 1;
    for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i < sides; i++) {
      const a = first + k * row + i;
      if (profile[k + 1]![0] > 0) this.index.push(a, a + row, a + row + 1);
      if (profile[k]![0] > 0) this.index.push(a, a + row + 1, a + 1);
    }
  }

  /** A small rectangular bracket in the wall's local frame. */
  wallBox(x: number, y: number, z: number, n: readonly [number, number], halfW: number, h0: number, h1: number, w0: number, w1: number, look: Look): void {
    const still: Sway = { x: 0, z: 0, phase: 0, weight: 0 };
    const at = (along: number, height: number, away: number): [number, number, number] => [x + n[1] * along + n[0] * away, y + height, z - n[0] * along + n[1] * away];
    const face = (points: readonly (readonly [number, number, number])[], nx: number, ny: number, nz: number): void => {
      const [a, b, c, d] = points.map(([along, height, away]) => this.vertex(...at(along, height, away), nx, ny, nz, still, look));
      this.index.push(a, b, c, a, c, d);
    };
    face([[-halfW, h0, w1], [halfW, h0, w1], [halfW, h1, w1], [-halfW, h1, w1]], n[0], 0, n[1]);
    face([[halfW, h0, w1], [halfW, h0, w0], [halfW, h1, w0], [halfW, h1, w1]], n[1], 0, -n[0]);
    face([[-halfW, h0, w0], [-halfW, h1, w0], [-halfW, h1, w1], [-halfW, h0, w1]], -n[1], 0, n[0]);
    face([[-halfW, h1, w1], [halfW, h1, w1], [halfW, h1, w0], [-halfW, h1, w0]], 0, 1, 0);
    face([[-halfW, h0, w0], [halfW, h0, w0], [halfW, h0, w1], [-halfW, h0, w1]], 0, -1, 0);
  }

  closeRun(): void {
    this.runs.push({ start: this.from, count: this.index.length - this.from });
    this.from = this.index.length;
  }

  finish(): LayerGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute('aPaint', new BufferAttribute(new Float32Array(this.paint), 4));
    geometry.setAttribute('aSway', new BufferAttribute(new Float32Array(this.sway), 4));
    geometry.setIndex(new BufferAttribute(new Uint32Array(this.index), 1));
    geometry.boundingSphere = new Sphere(new Vector3(), 0);
    return { geometry, runs: this.runs };
  }
}

const still = (): Sway => ({ x: 0, z: 0, phase: 0, weight: 0 });
const swayAt = (span: PlacedSpan, u: number): Sway => ({ x: -span.dir[1] * swayWeight(u), z: span.dir[0] * swayWeight(u), phase: span.phase, weight: swayWeight(u) });

function cable(builder: Builder, span: PlacedSpan): void {
  const { site, dir, length, y } = span;
  const sides = 4;
  const first = builder.position.length / 3;
  for (let k = 0; k <= CABLE_PIECES; k++) {
    const u = k / CABLE_PIECES;
    const slope = (-site.sag * 4 * (1 - 2 * u)) / length;
    const scale = Math.hypot(1, slope);
    const cy = y - site.sag * dip(u);
    const s = swayAt(span, u);
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const c = Math.cos(angle), d = Math.sin(angle);
      const nx = -dir[1] * c - (dir[0] * slope * d) / scale;
      const ny = d / scale;
      const nz = dir[0] * c - (dir[1] * slope * d) / scale;
      builder.vertex(site.a[0] + dir[0] * length * u + nx * CABLE_RADIUS_M, cy + ny * CABLE_RADIUS_M, site.a[1] + dir[1] * length * u + nz * CABLE_RADIUS_M, nx, ny, nz, s, { hex: CABLE_DARK, metalness: 0.1 });
    }
  }
  const row = sides + 1;
  for (let k = 0; k < CABLE_PIECES; k++) for (let i = 0; i < sides; i++) {
    const a = first + k * row + i;
    builder.index.push(a, a + row, a + row + 1, a, a + row + 1, a + 1);
  }
}

function bracket(builder: Builder, x: number, y: number, z: number, yaw: number): void {
  const n: readonly [number, number] = [Math.sin(yaw), Math.cos(yaw)];
  const wallX = x - n[0] * ANCHOR_GAP_M;
  const wallZ = z - n[1] * ANCHOR_GAP_M;
  builder.wallBox(wallX, y, wallZ, n, PLATE.halfW, -PLATE.halfH, PLATE.halfH, PLATE.back, PLATE.front, { hex: BRACKET_STEEL, metalness: 0.75 });
  builder.wallBox(wallX, y, wallZ, n, 0.016, -0.032, 0.032, PLATE.front, ANCHOR_GAP_M + 0.014, { hex: SOCKET_BRASS, metalness: 0.65 });
}

function socket(builder: Builder, bulb: BulbPoint, span: PlacedSpan): void {
  const s = swayAt(span, bulb.u);
  builder.lathe(bulb.x, bulb.y, bulb.z, [[0, -0.075], [0.022, -0.075], [0.022, -0.02], [0.014, 0.018], [0, 0.018]], 5, s, { hex: SOCKET_BRASS, metalness: 0.7 });
}

function glass(builder: Builder, bulb: BulbPoint, span: PlacedSpan): void {
  const s = swayAt(span, bulb.u);
  const profile: readonly (readonly [number, number])[] = [[0, -0.06], [0.022, -0.06], [0.038, -0.035], [0.04, 0.01], [0.026, 0.06], [0.012, 0.095], [0, 0.095]];
  builder.lathe(bulb.x, bulb.y - BULB_DROP_M, bulb.z, profile, 5, s, { hex: WARM_AMBER, metalness: 1 });
}

export function buildStringLights(placed: readonly PlacedSpan[]): StringLightGeometry {
  const [hardware, bulbs] = [new Builder(), new Builder()];
  for (const span of placed) {
    const { site } = span;
    cable(hardware, span);
    bracket(hardware, site.a[0], span.y, site.a[1], site.yaws[0]);
    bracket(hardware, site.b[0], span.y, site.b[1], site.yaws[1]);
    for (const bulb of span.bulbs) {
      socket(hardware, bulb, span);
      glass(bulbs, bulb, span);
    }
    hardware.closeRun();
    bulbs.closeRun();
  }
  return { hardware: hardware.finish(), bulbs: bulbs.finish() };
}

export const ALL_SPAN_SITES = SPAN_SITES;
