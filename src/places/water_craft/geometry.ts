/** Builds stone, water surface, falling water and spray of all sites from their outlines and the terrain. */
import { IcosahedronGeometry } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WorldQuery } from '../../contracts/world.ts';
import { MeshBuilder } from './mesh.ts';
import type { Range, V3 } from './mesh.ts';
import { SITES, clamp01, hashUnit, smooth01 } from './sites.ts';
import type { P2, Style, WaterSite } from './sites.ts';
import { buildTerraces, inside, lineDistance, poolOf, prepareRing } from './terraces.ts';
import type { Terraces } from './terraces.ts';

const G = 9.81, TAU = Math.PI * 2, UP: V3 = [0, 1, 0];
/** Kinds of spray, as the shader reads them. */
export const CLOUD = 0, DROPLET = 1;
/** Kinds of falling water, as the shader reads them. */
export const CURTAIN = 0, APRON = 1;
/** Stone reaches this far below the ground, metres. */
const FOOT_M = 0.45;
/** The city draws the ground of a pool at terrain height; stone tops lie this far above the water, metres. */
export const RIM_ABOVE_M = 0.1;

type Rgb = readonly [number, number, number];
const GRANITE: Rgb = [0.43, 0.41, 0.375], PALE: Rgb = [0.56, 0.54, 0.5], BLACK: Rgb = [0.02, 0.021, 0.024], BLACK_TOP: Rgb = [0.045, 0.047, 0.052];
const EARTH: Rgb = [0.105, 0.088, 0.062], ROCK: Rgb = [0.27, 0.255, 0.225], MOSS: Rgb = [0.1, 0.135, 0.05];
const LOOK: Readonly<Record<Style, { rim: number; body: Rgb; top: Rgb; rough: number; above: number; sill: number }>> = {
  granite: { rim: 0.36, body: GRANITE, top: PALE, rough: 0.72, above: RIM_ABOVE_M, sill: 0.3 },
  black: { rim: 0.42, body: BLACK, top: BLACK_TOP, rough: 0.24, above: RIM_ABOVE_M, sill: 0.34 },
  natural: { rim: 0.4, body: EARTH, top: MOSS, rough: 0.95, above: 0.05, sill: 0.34 },
};

/** Lines of the site that were computed, for tests and for the inspection of the module. */
export interface SiteShape { readonly site: WaterSite; readonly terraces: Terraces }
export interface WaterGeometry {
  readonly stone: BufferGeometry; readonly surface: BufferGeometry; readonly falls: BufferGeometry; readonly spray: BufferGeometry;
  /** Per mesh one range for every site of SITES, empty when the map lacks the outline. */
  readonly ranges: { readonly stone: readonly Range[]; readonly surface: readonly Range[]; readonly falls: readonly Range[]; readonly spray: readonly Range[] };
  readonly shapes: readonly (SiteShape | null)[];
  readonly triangles: number;
}

const tone = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** For every point of a line the direction to its right, long enough that parallel lines keep their distance at corners. */
export function mitres(line: readonly P2[], closed: boolean): P2[] {
  const n = line.length, right = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
  return line.map((p, i): P2 => {
    const before = i > 0 ? right(line[i - 1], p) : closed ? right(line[n - 1], p) : null, after = i < n - 1 ? right(p, line[i + 1]) : closed ? right(p, line[0]) : null;
    const a = before ?? after!, b = after ?? before!, x = a[0] + b[0], z = a[1] + b[1], l = Math.hypot(x, z);
    if (l < 0.2) return b;
    const k = Math.min(1.5, 2 / l) / l;
    return [x * k, z * k];
  });
}

class SiteBuilder {
  private readonly site: WaterSite;
  private readonly t: Terraces;
  private readonly world: WorldQuery;
  private readonly out: { stone: MeshBuilder; surface: MeshBuilder; falls: MeshBuilder; spray: MeshBuilder };
  private readonly look: (typeof LOOK)[Style];
  private seed: number;

  constructor(site: WaterSite, t: Terraces, world: WorldQuery, out: SiteBuilder['out']) {
    this.site = site;
    this.t = t;
    this.world = world;
    this.out = out;
    this.look = LOOK[site.style];
    this.seed = Number(site.id) | 0;
  }

  private rnd(): number { return hashUnit(this.seed++); }
  private ground(x: number, z: number): number { return this.world.terrainHeight(x, z); }
  /** Height of the water over a place in the outline. */
  private level(x: number, z: number): number { return this.t.levels[poolOf(this.t, this.ground(x, z))]; }

  build(): void {
    this.surface();
    this.rim();
    this.stepsDown();
    if (this.site.wall) this.wall();
    if (this.site.fountain) this.fountain();
    if (this.site.style === 'natural') this.boulders();
    if (this.site.lilies) this.lilies(this.site.lilies);
    if (this.site.reeds) this.reeds(this.site.reeds);
  }

  // ---- parts

  private readonly stoneAt = (points: readonly V3[], out: V3, c: Rgb, rough = this.look.rough, wet = 0): void => {
    // attributes: colour, then roughness, sway in the wind, seed, wetness
    this.out.stone.face(points, out, c, [rough, 0, 0, wet]);
  };

  private surface(): void {
    const { x, z, waves } = this.site, e = 3;
    // Water drifts down the slope of the ground.
    const sx = this.ground(x - e, z) - this.ground(x + e, z), sz = this.ground(x, z - e) - this.ground(x, z + e), l = Math.hypot(sx, sz) || 1, speed = Math.min(1, l / 0.6) * waves;
    const own = [waves, (sx / l) * speed, (sz / l) * speed, this.rnd()];
    for (const { k, poly } of this.t.pieces) this.out.surface.face(poly.map((p): V3 => [p[0], this.t.levels[k], p[1]]), UP, own);
  }

  /** Low wall along the outline. It follows the pools in steps and holds the water where the ground falls away. */
  private rim(): void {
    const { ring } = this.t, line: P2[] = [];
    // Extra points where the outline passes from one pool to the next.
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], n = 6;
      line.push(a);
      const at = (s: number): P2 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], pool = (s: number): number => { const p = at(s); return poolOf(this.t, this.ground(p[0], p[1])); };
      for (let k = 0; k < n; k++) {
        let s0 = k / n, s1 = (k + 1) / n; const from = pool(s0 + 1e-6);
        if (from === pool(s1 - 1e-6)) continue;
        for (let q = 0; q < 14; q++) { const m = (s0 + s1) / 2; if (pool(m) === from) s0 = m; else s1 = m; }
        if (s0 > 0.01 && s0 < 0.99) line.push(at(s0));
      }
    });
    const { rim, body, top, above, rough } = this.look, out = mitres(line, true), n = line.length;
    const inner = line.map((p, i): P2 => [p[0] - out[i][0] * rim, p[1] - out[i][1] * rim]);
    // The outer face stands a little outside, because the water ends exactly on the outline.
    const outer = line.map((p, i): P2 => [p[0] + out[i][0] * 0.03, p[1] + out[i][1] * 0.03]);
    const mid = (i: number): number => { const a = line[i], b = line[(i + 1) % n]; return this.level((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); };
    let run = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = outer[i], b = outer[j], c = inner[i], d = inner[j], water = mid(i), y = water + above, last = mid((i + n - 1) % n) + above;
      const side: V3 = [out[i][0] + out[j][0], 0, out[i][1] + out[j][1]], back: V3 = [-side[0], 0, -side[2]], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Stones of about 0.9 m, told apart by their shade.
      run += length;
      const k = 0.88 + 0.24 * hashUnit(this.seed + Math.floor(run / 0.9));
      const low = (p: P2): number => Math.min(this.ground(p[0], p[1]), y) - FOOT_M;
      this.stoneAt([[a[0], y, a[1]], [b[0], y, b[1]], [d[0], y, d[1]], [c[0], y, c[1]]], UP, tone(top, k));
      this.stoneAt([[a[0], low(a), a[1]], [b[0], low(b), b[1]], [b[0], y, b[1]], [a[0], y, a[1]]], side, tone(body, k));
      this.stoneAt([[c[0], low(c), c[1]], [d[0], low(d), d[1]], [d[0], y, d[1]], [c[0], y, c[1]]], back, tone(body, k), rough * 0.6, 1);
      if (Math.abs(last - y) > 0.01) { const h0 = Math.min(last, y), h1 = Math.max(last, y), away: V3 = last > y ? [b[0] - a[0], 0, b[1] - a[1]] : [a[0] - b[0], 0, a[1] - b[1]]; this.stoneAt([[a[0], h0, a[1]], [c[0], h0, c[1]], [c[0], h1, c[1]], [a[0], h1, a[1]]], away, tone(body, k)); }
    }
    this.seed += 4096;
  }

  /** A sill of stone under every contour line, with the water that runs over it. */
  private stepsDown(): void {
    const { levels, steps } = this.t, { sill, body, top, rough } = this.look, natural = this.site.style === 'natural';
    for (const s of steps) {
      const high = levels[s.k], drop = high - levels[s.k - 1], out = mitres(s.line, s.closed), wet = this.betweenRims(s.closed ? [...s.line, s.line[0]] : s.line, s.closed ? [...out, out[0]] : out), y = high - 0.02, foot = this.t.bounds[s.k] - FOOT_M;
      if (!wet) continue;
      const { line, side } = wet;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i], u = side[i - 1], v = side[i], c: P2 = [a[0] - u[0] * sill, a[1] - u[1] * sill], d: P2 = [b[0] - v[0] * sill, b[1] - v[1] * sill], face: V3 = [u[0] + v[0], 0, u[1] + v[1]], k = 0.85 + 0.3 * this.rnd();
        this.stoneAt([[a[0], foot, a[1]], [b[0], foot, b[1]], [b[0], y, b[1]], [a[0], y, a[1]]], face, tone(body, k), rough * 0.5, 1);
        this.stoneAt([[a[0], y, a[1]], [b[0], y, b[1]], [d[0], y, d[1]], [c[0], y, c[1]]], UP, tone(top, k), rough * 0.5, 1);
        this.stoneAt([[c[0], foot, c[1]], [d[0], foot, d[1]], [d[0], y, d[1]], [c[0], y, c[1]]], [-face[0], 0, -face[2]], tone(body, k), rough * 0.5, 1);
      }
      const strength = natural ? (this.site.lilies ? 0.5 : 0.75) : 0.85, calm = this.site.lilies !== undefined;
      this.curtain(line, side, high + 0.006, drop, 0, 0.1 + drop * 0.12, strength, !s.closed, () => high - drop, natural ? 0.4 : 0.55, calm ? 0.85 : natural ? 0.5 : 0);
      if (!calm) this.footSpray(line, side, 0.12 + drop * 0.12, high - drop, natural ? 2.6 : 1.7, 0.42, 0.075 * strength, 0);
    }
  }

  /** The part of a line that lies clear of the rim. Water ends there. */
  private betweenRims(line: readonly P2[], side: readonly P2[]): { line: P2[]; side: P2[] } | null {
    const { ring } = this.t, free = (p: P2): boolean => inside(p[0], p[1], ring) && lineDistance(p[0], p[1], ring, true) > this.look.rim * 0.72, out: { line: P2[]; side: P2[] } = { line: [], side: [] };
    let first = 0, last = line.length - 1;
    while (first < last && !free(line[first])) first++;
    while (last > first && !free(line[last])) last--;
    const edge = (from: number, to: number): void => {
      let a = line[from], b = line[to];
      for (let i = 0; i < 12; i++) { const m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (free(m)) a = m; else b = m; }
      out.line.push(a);
      out.side.push(side[from]);
    };
    if (!free(line[first])) return null;
    if (first > 0) edge(first, first - 1);
    for (let i = first; i <= last; i++) { out.line.push(line[i]); out.side.push(side[i]); }
    if (last < line.length - 1) edge(last, last + 1);
    return out.line.length > 1 ? out : null;
  }

  /**
   * Water that falls in front of a line, and the foam it leaves below.
   * start: distance of the lip from the line; reach: how far the water lands in front of the lip; foot: height of the water below;
   * broken: 0..1 how far stones divide the water into single runs.
   */
  private curtain(line: readonly P2[], side: readonly P2[], top: number, drop: number, start: number, reach: number, strength: number, ends: boolean, foot: (x: number, z: number) => number, foam: number, broken = 0): void {
    const m = this.out.falls, seed = this.rnd() * 40; let run = 0;
    const length = line.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);
    const rows = drop > 1 ? [0, 0.015, 0.06, 0.15, 0.3, 0.5, 0.75, 1] : [0, 0.08, 0.35, 1], columns: { u: number; p: P2; n: P2 }[] = [];
    line.forEach((p, i) => {
      if (i) {
        // Broken water needs columns that are close enough to end between two stones.
        const q = line[i - 1], l = Math.hypot(p[0] - q[0], p[1] - q[1]), n = broken ? Math.ceil(l / 0.18) : 1;
        for (let k = 1; k < n; k++) { const t = k / n; columns.push({ u: run + l * t, p: [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t], n: [side[i - 1][0] + (side[i][0] - side[i - 1][0]) * t, side[i - 1][1] + (side[i][1] - side[i - 1][1]) * t] }); }
        run += l;
      }
      columns.push({ u: run, p, n: side[i] });
    });
    const edge = (u: number): number => (ends ? clamp01(Math.min(u, length - u) / 0.22) : 1) * (1 - broken * smooth01(-0.25, 0.35, Math.sin(u * 2.7 + seed) + 0.6 * Math.sin(u * 5.9 + seed * 3)));
    for (let i = 1; i < columns.length; i++) {
      const a = columns[i - 1], b = columns[i], mx = (a.p[0] + b.p[0]) / 2 + a.n[0] * (start + reach), mz = (a.p[1] + b.p[1]) / 2 + a.n[1] * (start + reach), y0 = foot(mx, mz), fall = Math.max(0.05, top - y0);
      const nx = a.n[0] + b.n[0], nz = a.n[1] + b.n[1], l = Math.hypot(nx, nz) || 1, face: V3 = [nx / l, 0, nz / l];
      let last: [number, number] | null = null;
      for (const v of rows) {
        // attributes: metres along the line, seconds since the lip, 0..1 way down, strength; then edge and kind
        const at = (c: typeof a): number => m.vertex([c.p[0] + c.n[0] * (start + reach * Math.sqrt(v)), top - fall * v, c.p[1] + c.n[1] * (start + reach * Math.sqrt(v))], face, [c.u + seed, Math.sqrt((2 * fall * v) / G), v, strength], [edge(c.u), CURTAIN]);
        const row: [number, number] = [at(a), at(b)];
        if (last) { m.triangle(last[0], row[0], last[1]); m.triangle(last[1], row[0], row[1]); }
        last = row;
      }
      last = null;
      for (const w of [0, 0.3, 1]) {
        const at = (c: typeof a): number => { const o = start + reach * 0.8 + foam * w; return m.vertex([c.p[0] + c.n[0] * o, y0 + 0.012, c.p[1] + c.n[1] * o], UP, [c.u + seed, 0, w, strength], [edge(c.u), APRON]); };
        const row: [number, number] = [at(a), at(b)];
        if (last) { m.triangle(last[0], row[0], last[1]); m.triangle(last[1], row[0], row[1]); }
        last = row;
      }
    }
  }

  /** One card of spray. The shader turns it to the camera. */
  private card(x: number, y: number, z: number, size: number, alpha: number, reach: number, kind: number): void {
    const m = this.out.spray, seed = this.rnd(), v = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map((c) => m.vertex([x, y, z], UP, c, [seed, size, reach, kind], [alpha]));
    m.triangle(v[0], v[1], v[2]);
    m.triangle(v[0], v[2], v[3]);
  }

  /** Mist every spacing metres in front of a line, and drops per metre that jump out of the foam. */
  private footSpray(line: readonly P2[], side: readonly P2[], out: number, y: number | ((x: number, z: number) => number), spacing: number, size: number, alpha: number, drops: number): void {
    let left = spacing * 0.5 * this.rnd();
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), put = (s: number, o: number): P2 => [a[0] + (b[0] - a[0]) * s + side[i][0] * o, a[1] + (b[1] - a[1]) * s + side[i][1] * o], foot = (p: P2): number => (typeof y === 'number' ? y : y(p[0], p[1]));
      for (; left < l; left += spacing) { const p = put(left / l, out + 0.15); this.card(p[0], foot(p) + size * 0.28, p[1], size * (0.8 + 0.5 * this.rnd()), alpha, size * 0.7, CLOUD); }
      left -= l;
      for (let k = 0, n = Math.floor(l * drops + this.rnd()); k < n; k++) { const p = put(this.rnd(), out + this.rnd() * 0.12); this.card(p[0], foot(p), p[1], 0.011 + 0.012 * this.rnd(), 0.8, 0.35 + 0.5 * this.rnd(), DROPLET); }
    }
  }

  // ---- walls

  private wall(): void {
    const { from, to, rise, thickness, curtains } = this.site.wall!, black = this.site.style === 'black';
    let a = from, b = to;
    // Along the wall the outline has its inside on the left.
    const middle = (p: P2, q: P2, o: number): P2 => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(p[0] + q[0]) / 2 - ((q[1] - p[1]) / l) * o, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / l) * o]; };
    const test = middle(a, b, 0.8);
    if (!inside(test[0], test[1], this.t.ring)) [a, b] = [b, a];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / length, tz = (b[1] - a[1]) / length, at = (s: number, d: number): P2 => [a[0] + tx * s - tz * d, a[1] + tz * s + tx * d];
    let high = -Infinity, low = Infinity;
    for (let s = 0; s <= length; s += 0.5) { const p = at(s, thickness + 0.4); high = Math.max(high, this.level(p[0], p[1])); for (const d of [0, thickness]) { const q = at(s, d); low = Math.min(low, this.ground(q[0], q[1])); } }
    const top = high + rise, base = low - FOOT_M;
    const box = (s0: number, s1: number, d0: number, d1: number, y0: number, y1: number, c: Rgb, rough: number, wet: number, cap: Rgb = c): void => {
      const v = (s: number, d: number, y: number): V3 => { const p = at(s, d); return [p[0], y, p[1]]; }, n: V3 = [-tz, 0, tx], t: V3 = [tx, 0, tz], no = (q: V3): V3 => [-q[0], 0, -q[2]];
      this.stoneAt([v(s0, d1, y0), v(s1, d1, y0), v(s1, d1, y1), v(s0, d1, y1)], n, c, rough, wet);
      this.stoneAt([v(s0, d0, y0), v(s1, d0, y0), v(s1, d0, y1), v(s0, d0, y1)], no(n), c, rough, 0);
      this.stoneAt([v(s0, d0, y0), v(s0, d1, y0), v(s0, d1, y1), v(s0, d0, y1)], no(t), c, rough, wet);
      this.stoneAt([v(s1, d0, y0), v(s1, d1, y0), v(s1, d1, y1), v(s1, d0, y1)], t, c, rough, wet);
      this.stoneAt([v(s0, d0, y1), v(s1, d0, y1), v(s1, d1, y1), v(s0, d1, y1)], UP, cap, rough, wet);
    };
    const pier = black ? 0.55 : 0.95, body = black ? BLACK : GRANITE, cap = black ? BLACK_TOP : PALE, rough = black ? 0.2 : 0.62;
    // Core, piers at both ends, and slabs in courses with open joints in front.
    box(0.12, length - 0.12, -0.07, thickness - 0.1, base, top - 0.02, tone(body, 0.55), rough, 1);
    for (const s of [0, length - pier]) { box(s, s + pier, -0.09, thickness + 0.14, base, top + 0.3, body, rough, 0); box(s - 0.05, s + pier + 0.05, -0.14, thickness + 0.2, top + 0.3, top + 0.42, cap, rough, 0); }
    const course = black ? 0.78 : 0.4, slab = black ? 1.55 : 0.85;
    for (let y = top - 0.02, row = 0; y > base; y -= course, row++) for (let s = pier; s < length - pier - 0.05;) {
      const w = Math.min(slab * (0.72 + 0.56 * this.rnd()), length - pier - s), e = length - pier - s - w < 0.25 ? length - pier : s + w, p = at((s + e) / 2, thickness);
      if (y > this.ground(p[0], p[1]) - 0.3) box(s + 0.012, e - 0.012, thickness - 0.12, thickness - 0.035 * this.rnd() - (row ? 0.012 : 0), y - course + 0.018, y, tone(body, 0.72 + 0.56 * this.rnd()), rough, 1);
      s = e;
    }
    // Water comes over the top in several curtains.
    const span = length - 2 * pier, gap = black ? 0.42 : 0.5, wide = (span - gap * (curtains + 1)) / curtains;
    for (let c = 0; c < curtains; c++) {
      const s0 = pier + gap + c * (wide + gap), n = Math.max(2, Math.ceil(wide / 0.3)), line = Array.from({ length: n + 1 }, (_, i): P2 => at(s0 + (wide * i) / n, 0)), side = line.map((): P2 => [-tz, tx]), foot = (x: number, z: number): number => this.level(x, z);
      // A film on the top of the wall leads to the lip.
      const film = this.out.falls, rows = [0.1, thickness + 0.02].map((d) => [s0, s0 + wide].map((s) => { const p = at(s, d); return film.vertex([p[0], top + 0.012, p[1]], UP, [s, -0.2, 0, 0.7], [1, CURTAIN]); }));
      film.triangle(rows[0][0], rows[1][0], rows[0][1]);
      film.triangle(rows[0][1], rows[1][0], rows[1][1]);
      this.curtain(line, side, top + 0.012, rise, thickness + 0.02, 0.34, 1, true, foot, 1.15);
      this.footSpray(line, side, thickness + 0.36, foot, 0.8, 0.95, 0.17, 9);
      this.footSpray(line, side, thickness + 0.6, foot, 1.5, 1.6, 0.075, 0);
    }
  }

  // ---- fountain

  /** The place with the most room in the pool around the middle of the outline. */
  private roomiest(): { x: number; z: number; room: number } {
    const { ring, steps } = this.t, { x, z } = this.site; let best = { x, z, room: -1 };
    for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
      const px = x + i * 0.2, pz = z + j * 0.2;
      if (!inside(px, pz, ring)) continue;
      const room = Math.min(lineDistance(px, pz, ring, true), ...steps.map((s) => lineDistance(px, pz, s.line, s.closed))) - Math.hypot(i, j) * 0.02;
      if (room > best.room) best = { x: px, z: pz, room };
    }
    return best;
  }

  private fountain(): void {
    const { radius, height, jets } = this.site.fountain!, { x, z } = this.roomiest(), m = this.out.falls, n = 28, y = this.level(x, z), top = y + height;
    this.pillar(x, z, 0.16, this.ground(x, z) - FOOT_M, y + 0.14);
    const ring = (r: number, h: number, tf: number, v: number, strength: number, kind: number): number[] => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * TAU, s = Math.sin(a), c = Math.cos(a); return m.vertex([x + s * r, h, z + c * r], kind === APRON ? UP : [s, 0, c], [(i / n) * 7, tf, v, strength], [1, kind]); });
    const join = (a: readonly number[], b: readonly number[]): void => { for (let i = 0; i < n; i++) { m.triangle(a[i], b[i], a[i + 1]); m.triangle(a[i + 1], b[i], b[i + 1]); } };
    // The column rises, opens into a dome and comes down as a bell.
    const rise = Math.sqrt((2 * height) / G); let last: number[] | null = null;
    for (const v of [0, 0.35, 0.7, 0.92]) { const now = ring(0.07 + 0.05 * v, y + 0.1 + (height - 0.1) * v, -rise * Math.sqrt(1 - v), 0.35, 1, CURTAIN); if (last) join(last, now); last = now; }
    for (const q of [0.22, 0.4, 0.58, 0.74, 0.88, 1]) { const drop = q ** 2.2, now = ring(radius * q, top - (height + 0.01) * drop, Math.sqrt((2 * height * drop) / G), 0.25 + 0.7 * drop, 0.85, CURTAIN); join(last!, now); last = now; }
    let foam: number[] | null = null;
    for (const w of [0, 0.35, 1]) { const now = ring(radius * 0.92 + 0.6 * radius * w, y + 0.012, 0, w, 0.9, APRON); if (foam) join(foam, now); foam = now; }
    const circle = Array.from({ length: 13 }, (_, i): P2 => [x + Math.sin((i / 12) * TAU) * radius * 0.9, z + Math.cos((i / 12) * TAU) * radius * 0.9]), away = circle.map((p): P2 => [(p[0] - x) / (radius * 0.9), (p[1] - z) / (radius * 0.9)]);
    this.footSpray(circle, away, 0, y, 0.75, radius * 0.6, 0.1, 6);
    for (let k = 0; k < jets; k++) this.jet(x, z, (k / jets) * TAU + 0.3, radius * 2.7, radius * 1.45, 1.15);
  }

  private pillar(x: number, z: number, r: number, y0: number, y1: number): void {
    const n = 10, p = (i: number, y: number): V3 => [x + Math.sin((i / n) * TAU) * r, y, z + Math.cos((i / n) * TAU) * r], { body, top } = this.look;
    for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * TAU; this.stoneAt([p(i, y0), p(i + 1, y0), p(i + 1, y1), p(i, y1)], [Math.sin(a), 0, Math.cos(a)], body, 0.4, 1); this.stoneAt([[x, y1, z], p(i, y1), p(i + 1, y1)], UP, top, 0.4, 1); }
  }

  /** A thin jet on a parabola from outside to inside, with three sides. */
  private jet(x: number, z: number, angle: number, from: number, to: number, height: number): void {
    const s = Math.sin(angle), c = Math.cos(angle), at = (r: number): P2 => [x + s * r, z + c * r], a = at(from), b = at(to), { ring } = this.t, m = this.out.falls;
    if (!inside(a[0], a[1], ring) || lineDistance(a[0], a[1], ring, true) < this.look.rim + 0.15) return;
    const y0 = this.level(a[0], a[1]), y1 = this.level(b[0], b[1]), up = Math.sqrt(2 * G * height), total = (up + Math.sqrt(Math.max(0, up * up + 2 * G * (y0 + 0.08 - y1)))) / G, n = 12, u0 = this.rnd() * 30;
    this.pillar(a[0], a[1], 0.05, this.ground(a[0], a[1]) - FOOT_M, y0 + 0.08);
    let last: number[] | null = null;
    for (let i = 0; i <= n; i++) {
      const t = (total * i) / n, r = from + (to - from) * (i / n), p = at(r), y = y0 + 0.08 + up * t - (G * t * t) / 2, w = 0.016 + 0.022 * (i / n);
      const now = [0, 1, 2, 3].map((k) => { const o = (k / 3) * TAU, ox = Math.sin(o) * w, oy = Math.cos(o) * w; return m.vertex([p[0] + c * ox, y + oy, p[1] - s * ox], [c * Math.sin(o), Math.cos(o), -s * Math.sin(o)], [u0 + k * 0.12, t, 0.55 + 0.4 * (i / n), 1], [1, CURTAIN]); });
      if (last) for (let k = 0; k < 3; k++) { m.triangle(last[k], now[k], last[k + 1]); m.triangle(last[k + 1], now[k], now[k + 1]); }
      last = now;
    }
    for (let k = 0; k < 4; k++) this.card(b[0], y1, b[1], 0.01 + 0.009 * this.rnd(), 0.75, 0.2 + 0.2 * this.rnd(), DROPLET);
  }

  // ---- nature

  /** Weathered stone with moss on top. */
  private boulder(x: number, y: number, z: number, r: number, flat: number): void {
    const m = this.out.stone, ball = r > 0.4 ? BIG_BALL : SMALL_BALL, shift = this.rnd() * 50, turn = this.rnd() * TAU, long = 0.8 + 0.5 * this.rnd(), shade = 0.75 + 0.5 * this.rnd(), green = 0.25 + 0.75 * this.rnd(), cs = Math.cos(turn), sn = Math.sin(turn);
    const p = ball.position, points: [number, number, number][] = [], normals = new Float64Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
      const [ax, ay, az] = [p[i], p[i + 1], p[i + 2]], wave = Math.sin(ax * 2.3 + shift) * Math.sin(ay * 2.9 + shift * 1.7) + Math.sin(az * 3.7 + shift * 0.6) * 0.6 + Math.sin((ax + az) * 6.1 + shift) * 0.22, k = r * (1 + 0.17 * wave);
      const lx = ax * k * long, lz = (az * k) / long;
      points.push([lx * cs - lz * sn, Math.min(ay * k * flat, r * flat * 0.82 + ay * 0.02), lx * sn + lz * cs]);
    }
    for (let i = 0; i < ball.index.length; i += 3) {
      const [a, b, c] = [ball.index[i], ball.index[i + 1], ball.index[i + 2]], u = points[b].map((v, k) => v - points[a][k]), v = points[c].map((q, k) => q - points[a][k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const q of [a, b, c]) for (let k = 0; k < 3; k++) normals[q * 3 + k] += n[k];
    }
    const first = points.map((q, i) => {
      const l = Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) || 1, n: V3 = [normals[i * 3] / l, normals[i * 3 + 1] / l, normals[i * 3 + 2] / l], moss = clamp01((n[1] - 0.45) * 2.2) * green;
      return m.vertex([x + q[0], y + q[1], z + q[2]], n, blend(tone(ROCK, shade), MOSS, moss * 0.8), [0.92, 0, 0, clamp01(0.5 - q[1] / r)]);
    })[0];
    for (let i = 0; i < ball.index.length; i += 3) m.triangle(first + ball.index[i], first + ball.index[i + 1], first + ball.index[i + 2]);
  }

  private boulders(): void {
    const { ring, steps, levels } = this.t, out = mitres(ring, true); let next = 0;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (; next < l; next += 0.42 + 0.4 * this.rnd()) {
        const s = next / l, r = 0.27 + 0.3 * this.rnd() ** 2.5, o = -0.24 + 0.2 * this.rnd(), x = a[0] + (b[0] - a[0]) * s + out[i][0] * o, z = a[1] + (b[1] - a[1]) * s + out[i][1] * o, y = this.level(x, z), g = this.ground(x, z);
        this.boulder(x, y - 0.02, z, r, 0.62 + 0.25 * this.rnd());
        // Where the water stands above the ground outside, more stones hide the wall.
        if (y - g > 0.2) this.boulder(x + out[i][0] * 0.32, g + (y - g) * 0.35, z + out[i][1] * 0.32, Math.max(0.36, r * 1.05), 0.8);
      }
      next -= l;
    });
    for (const s of steps) {
      let gap = 0.25; const line = s.closed ? [...s.line, s.line[0]] : s.line;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (; gap < l; gap += (this.site.lilies ? 0.42 : 0.8) + 0.5 * this.rnd()) { const x = a[0] + ((b[0] - a[0]) * gap) / l, z = a[1] + ((b[1] - a[1]) * gap) / l, half = (levels[s.k] - levels[s.k - 1]) / 2 + 0.1, r = 0.26 + 0.2 * this.rnd(); this.boulder(x, levels[s.k] - half + 0.06 + 0.12 * this.rnd(), z, r, half / r); }
        gap -= l;
      }
    }
  }

  /** Room around a place to the rim and to the steps. */
  private room(x: number, z: number): number { return Math.min(lineDistance(x, z, this.t.ring, true), ...this.t.steps.map((s) => lineDistance(x, z, s.line, s.closed))); }

  private lilies(count: number): void {
    const { ring } = this.t, xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, d = Math.max(...zs) - z0, placed: [number, number, number][] = [], m = this.out.stone;
    // Lilies stand in groups.
    const hearts = Array.from({ length: 160 }, (): P2 => [x0 + this.rnd() * w, z0 + this.rnd() * d]).filter((p) => inside(p[0], p[1], ring) && this.room(p[0], p[1]) > 1.05).slice(0, 7);
    for (let i = 0; i < count * 14 && placed.length < count && hearts.length; i++) {
      const h = hearts[Math.floor(this.rnd() * hearts.length)], a = this.rnd() * TAU, o = 1.7 * Math.sqrt(this.rnd()), x = h[0] + Math.sin(a) * o, z = h[1] + Math.cos(a) * o, r = 0.15 + 0.17 * this.rnd();
      if (!inside(x, z, ring) || this.room(x, z) < r + 0.46 || placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < (p[2] + r) * 0.94)) continue;
      placed.push([x, z, r]);
      const y = this.level(x, z) + 0.016 + 0.004 * this.rnd(), turn = this.rnd() * TAU, seed = this.rnd() * TAU, shade = 0.75 + 0.5 * this.rnd(), rough = [0.42, 0.22, seed, 0], n = 16, leaf = blend([0.075, 0.2, 0.035], [0.17, 0.2, 0.03], this.rnd() ** 2);
      // A disc with a notch and a slightly raised, reddish edge.
      const mid = m.vertex([x, y, z], UP, tone(leaf, shade * 1.25), rough); let last = -1;
      for (let k = 0; k <= n; k++) {
        const b = turn + 0.2 + ((TAU - 0.4) * k) / n, s = Math.sin(b), c = Math.cos(b), e = m.vertex([x + s * r, y + 0.012 + 0.006 * Math.sin(k * 2.1), z + c * r], [-s * 0.25, 0.97, -c * 0.25], tone(blend(leaf, [0.2, 0.07, 0.03], 0.18), shade * 0.85), rough);
        if (last >= 0) m.triangle(mid, last, e);
        last = e;
      }
      if (placed.length % 6 === 1) this.blossom(x + 0.04, y + 0.02, z, seed, this.rnd() < 0.55);
    }
  }

  private blossom(x: number, y: number, z: number, seed: number, pink: boolean): void {
    const extra = [0.6, 0.22, seed, 0], c: Rgb = pink ? [0.82, 0.3, 0.44] : [0.88, 0.85, 0.78];
    for (const [n, r, h, k] of [[8, 0.12, 0.05, 0.85], [6, 0.08, 0.09, 1.05]] as const) for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + h * 20, s = Math.sin(a), q = Math.cos(a), w = 0.032, tip: V3 = [x + s * r, y + h, z + q * r], l: V3 = [x + s * r * 0.45 + q * w, y + h * 0.35, z + q * r * 0.45 - s * w], t: V3 = [x + s * r * 0.45 - q * w, y + h * 0.35, z + q * r * 0.45 + s * w];
      for (const side of [1, -1]) this.out.stone.face([[x, y, z], l, tip, t], [0, side, 0], tone(c, k), extra);
    }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, b = ((i + 1) / 6) * TAU; this.out.stone.face([[x, y + 0.075, z], [x + Math.sin(a) * 0.022, y + 0.05, z + Math.cos(a) * 0.022], [x + Math.sin(b) * 0.022, y + 0.05, z + Math.cos(b) * 0.022]], UP, [0.85, 0.5, 0.04], extra); }
  }

  /** Tufts of reeds along the rim. */
  private reeds(count: number): void {
    const { ring } = this.t, out = mitres(ring, true), m = this.out.stone;
    for (let c = 0; c < count; c++) {
      const i = Math.floor(((c + 0.7 * this.rnd()) / count) * ring.length) % ring.length, cx = ring[i][0] - out[i][0] * 0.72, cz = ring[i][1] - out[i][1] * 0.72;
      for (let k = 0; k < 13; k++) {
        const x = cx + (this.rnd() - 0.5) * 0.6, z = cz + (this.rnd() - 0.5) * 0.6, h = 0.45 + 0.65 * this.rnd(), lean = this.rnd() * TAU, o = h * 0.22 * this.rnd(), seed = this.rnd() * TAU, y = this.ground(x, z) - 0.05, w = 0.012 + 0.008 * this.rnd(), shade = 0.7 + 0.6 * this.rnd(), green: Rgb = tone([0.13, 0.2, 0.045], shade);
        if (!inside(x, z, ring)) continue;
        const rows = [0, 0.55, 1].map((v) => [0, 1, 2, 3].map((q) => { const a = (q / 3) * TAU, r = w * (1 - v * 0.92); return m.vertex([x + Math.sin(lean) * o * v * v + Math.sin(a) * r, y + h * v, z + Math.cos(lean) * o * v * v + Math.cos(a) * r], [Math.sin(a), 0.35, Math.cos(a)], tone(green, 0.6 + 0.7 * v), [0.8, v * v, seed, 0]); }));
        for (let v = 1; v < 3; v++) for (let q = 0; q < 3; q++) { m.triangle(rows[v - 1][q], rows[v - 1][q + 1], rows[v][q]); m.triangle(rows[v - 1][q + 1], rows[v][q + 1], rows[v][q]); }
      }
    }
  }
}

/** Unit ball with shared corners, the raw form of every boulder. */
function ball(detail: number): { position: Float32Array; index: number[] } {
  const raw = new IcosahedronGeometry(1, detail);
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const g = mergeVertices(raw, 1e-4), out = { position: new Float32Array(g.getAttribute('position').array), index: Array.from(g.index!.array) };
  raw.dispose();
  g.dispose();
  return out;
}
const BIG_BALL = ball(2), SMALL_BALL = ball(1);

export function buildWaterGeometry(world: WorldQuery, sites: readonly WaterSite[] = SITES): WaterGeometry {
  const out = {
    stone: new MeshBuilder([['color', 3], ['aStone', 4]]), surface: new MeshBuilder([['aWater', 4]]),
    falls: new MeshBuilder([['aFlow', 4], ['aEdge', 2]]), spray: new MeshBuilder([['aCorner', 2], ['aSpray', 4], ['aAlpha', 1]]),
  }, all = [out.stone, out.surface, out.falls, out.spray];
  const shapes = sites.map((site): SiteShape | null => {
    const found = (world.areas ?? []).find((a) => a.id === site.id), terraces = found ? buildTerraces(prepareRing(found.ring, 0.6, world), world, site.step) : null;
    if (terraces) new SiteBuilder(site, terraces, world, out).build();
    out.stone.close(0.1); out.surface.close(); out.falls.close(0.1); out.spray.close(2.2);
    return terraces ? { site, terraces } : null;
  });
  return {
    stone: out.stone.build(), surface: out.surface.build(), falls: out.falls.build(), spray: out.spray.build(),
    ranges: { stone: out.stone.ranges, surface: out.surface.ranges, falls: out.falls.ranges, spray: out.spray.ranges },
    shapes, triangles: all.reduce((n, m) => n + m.triangles, 0),
  };
}
