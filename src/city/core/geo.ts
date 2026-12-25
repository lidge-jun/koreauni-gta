/** Geometry builder without three.js, so the worker, node tests and the light baker can all run it. */
export type V3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];

/** Lightmap density. */
export const TEXELS_PER_METRE = 8;
const GUTTER = 1;

class Floats {
  a = new Float32Array(1024); n = 0;
  private grow(): void { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; }
  /** One to four numbers. Written out because this runs millions of times per street. */
  push(x: number, y?: number, z?: number, w?: number): void {
    if (this.n + 4 > this.a.length) this.grow(); this.a[this.n++] = x; if (y === undefined) return; this.a[this.n++] = y; if (z === undefined) return; this.a[this.n++] = z; if (w !== undefined) this.a[this.n++] = w;
  }
  done(): Float32Array { return this.a.slice(0, this.n); }
}
const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexCache = new Map<number, Rgb>();
/** 0xRRGGBB sRGB to linear 0..1. */
export const rgb = (hex: number): Rgb => {
  let c = hexCache.get(hex);
  if (!c) { c = [toLinear((hex >> 16 & 255) / 255), toLinear((hex >> 8 & 255) / 255), toLinear((hex & 255) / 255)]; hexCache.set(hex, c); }
  return c;
};
export const parseHex = (s: string): number => {
  if (!/^#[0-9a-f]{6}$/i.test(s)) throw new Error(`colour "${s}" is not #rrggbb`);
  return parseInt(s.slice(1), 16);
};
export const scaleRgb = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Vertical working plane. u runs right as seen from outside, v is absolute height, w points outwards. */
export interface Frame { x: number; y: number; z: number; rx: number; rz: number; nx: number; nz: number }
export const at = (f: Frame, u: number, v: number, w: number): V3 => [f.x + f.rx * u + f.nx * w, f.y + v, f.z + f.rz * u + f.nz * w];
/** Frame on the wall from ring corner a to b of an outline with positive area; u = 0 is at b. */
export const wallFrame = (a: readonly [number, number], b: readonly [number, number], y: number): Frame & { length: number } => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  return { x: b[0], y, z: b[1], rx: -dx / l, rz: -dz / l, nx: dz / l, nz: -dx / l, length: l };
};
/** Frame standing at a point and facing yaw (0 = north, positive turns left). */
export const standFrame = (x: number, y: number, z: number, yaw: number): Frame => {
  const nx = -Math.sin(yaw), nz = -Math.cos(yaw);
  return { x, y, z, rx: nz, rz: -nx, nx, nz };
};
export const shiftFrame = (f: Frame, u: number, v: number, w: number): Frame => { const [x, y, z] = at(f, u, v, w); return { ...f, x, y, z }; };
/** Same place, turned by an angle about the vertical axis. */
export const turnFrame = (f: Frame, a: number): Frame => {
  const c = Math.cos(a), s = Math.sin(a);
  return { ...f, rx: f.rx * c + f.nx * s, rz: f.rz * c + f.nz * s, nx: f.nx * c - f.rx * s, nz: f.nz * c - f.rz * s };
};

export interface QuadOpts {
  tint?: Rgb;
  /** Texture coordinates in metres (or 0..1 for the sign atlas) of the first and third corner. */ uv?: readonly [number, number, number, number];
  /** Lightmap chart and the position of the four corners inside it, metres. */ chart?: number; cuv?: readonly number[];
  /** 0..1 water streak at the bottom and top edge. */ streak?: readonly [number, number];
  /** Overrides the grime from height above ground. */ grime?: number;
  /** Self-light for signs and lamps, 0..1. */ glow?: number;
  /** Normals per corner for smooth shapes. */ normals?: readonly V3[];
}
interface Chart { w: number; h: number }
export interface Lamp { x: number; y: number; z: number; /** linear */ colour: Rgb; /** candela */ intensity: number; /** metres */ range: number; kind: 'interior' | 'sign' | 'street' | 'spot' }

class Part {
  pos = new Floats(); nor = new Floats(); uv = new Floats(); cuv = new Floats(); tint = new Floats(); wear = new Floats(); glow = new Floats(); facade: Floats | null = null;
  index: number[] = []; charts: number[] = []; inside: boolean[] = [];
  get count(): number { return this.pos.n / 3; }
}
export interface PartData {
  material: string; /** drawn into the shadow maps */ shadow: boolean; /** 0 always there, 1 shown from across the street, 2 from the pavement, 3 from a few steps */ tier: number; position: Float32Array; normal: Int8Array; uv: Float32Array; /** 0..1, 16-bit in the detail layer */ uv1: Float32Array | Uint16Array | null;
  /** rgb linear tint, a glow */ tint: Uint8Array;
  /** x grime, y water streak, z edge wear, w exposed to rain */ wear: Uint8Array;
  /** rgb local light from shop lamps, linear, / 4 */ light: Uint8Array | null;
  facade: Float32Array | null; index: Uint32Array | Uint16Array;
}
export interface GeoData { origin: V3; parts: PartData[]; triangles: number; lightmap: { width: number; height: number; texelsPerMetre: number } | null; lamps: Lamp[] }

export class Builder {
  readonly origin: V3;
  readonly lamps: Lamp[] = [];
  /** Height used for ground grime. */ groundY = -Infinity;
  /** 1 = rain reaches this surface. */ exposed = 1;
  /** Set while building rooms: vertices then receive the lamps as stored light. */ inside = false;
  /** Distance step of what is being added, see PartData. Steps 2 and 3 form a second layer that is only loaded close to the camera. */ tier = 0;
  /** Cleared for parts whose shadow nobody would miss. */ shade = true;
  tint: Rgb = [1, 1, 1];
  private parts = new Map<string, Part>();
  private charts: (Chart & { detail: boolean })[] = [];
  private readonly lightmapped: boolean;
  constructor(origin: V3, lightmapped = true) { this.origin = origin; this.lightmapped = lightmapped; }

  get detail(): boolean { return this.tier > 1; }
  /** Set when only one layer is wanted: shapes of the other one are not made at all. */ only: 'base' | 'detail' | null = null;
  private get unwanted(): boolean { return this.only !== null && this.detail !== (this.only === 'detail'); }
  part(m: string): Part { const k = `${m}|${this.shade ? 1 : 0}|${this.tier}`; let p = this.parts.get(k); if (!p) this.parts.set(k, p = new Part()); return p; }
  /** Reserves lightmap space for a flat surface, metres. */
  chart(w: number, h: number): number { this.charts.push({ w, h, detail: this.detail }); return this.charts.length - 1; }

  private grimeAt(y: number): number { return this.groundY === -Infinity ? 0.15 : Math.min(1, 0.12 + Math.exp(-Math.max(0, y - this.groundY) / 0.45) * 0.88); }

  vertex(p: Part, v: V3, n: V3, u: number, w: number, o: QuadOpts, chart: number, cu: number, cv: number, streak: number, edge: number): number {
    const t = o.tint ?? this.tint, [ox, oy, oz] = this.origin;
    p.pos.push(v[0] - ox, v[1] - oy, v[2] - oz); p.nor.push(n[0], n[1], n[2]); p.uv.push(u, w); p.cuv.push(cu, cv);
    p.tint.push(t[0], t[1], t[2]); p.glow.push(o.glow ?? 0); p.wear.push(o.grime ?? this.grimeAt(v[1]), streak, edge, this.exposed);
    p.charts.push(chart); p.inside.push(this.inside);
    return p.count - 1;
  }

  /** Corners run counter-clockwise as seen from the front: left-bottom, right-bottom, right-top, left-top. */
  quad(m: string, a: V3, b: V3, c: V3, d: V3, o: QuadOpts = {}): void {
    if (this.unwanted) return;
    const p = this.part(m);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2], qx = d[0] - b[0], qy = d[1] - b[1], qz = d[2] - b[2];
    let nx = wy * qz - wz * qy, ny = wz * qx - wx * qz, nz = wx * qy - wy * qx; const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-9) return;
    nx /= nl; ny /= nl; nz /= nl;
    const w = Math.max(Math.hypot(ux, uy, uz), Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2])), h = Math.max(Math.hypot(vx, vy, vz), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]));
    const t = o.uv ?? [0, 0, w, h], s = o.streak ?? [0, 0], n: V3 = [nx, ny, nz];
    const chart = o.chart ?? (this.lightmapped ? this.chart(w, h) : -1), k = o.cuv ?? [0, 0, w, 0, w, h, 0, h], N = o.normals;
    const i = this.vertex(p, a, N ? N[0] : n, t[0], t[1], o, chart, k[0], k[1], s[0], 1);
    this.vertex(p, b, N ? N[1] : n, t[2], t[1], o, chart, k[2], k[3], s[0], 1);
    this.vertex(p, c, N ? N[2] : n, t[2], t[3], o, chart, k[4], k[5], s[1], 1);
    this.vertex(p, d, N ? N[3] : n, t[0], t[3], o, chart, k[6], k[7], s[1], 1);
    p.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** Rectangle on a frame, facing outwards. Texture coordinates continue along the wall. */
  face(m: string, f: Frame, u0: number, v0: number, u1: number, v1: number, w = 0, o: QuadOpts = {}): void {
    if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4 || this.unwanted) return;
    this.quad(m, at(f, u0, v0, w), at(f, u1, v0, w), at(f, u1, v1, w), at(f, u0, v1, w), o.uv ? o : { ...o, uv: [u0, f.y + v0, u1, f.y + v1] });
  }

  /** Box on a frame. skip: letters of faces to leave out (f front, k back, l left, r right, t top, b bottom). */
  box(m: string, f: Frame, u0: number, u1: number, v0: number, v1: number, w0: number, w1: number, o: QuadOpts = {}, skip = ''): void {
    if (u1 <= u0 || v1 <= v0 || w1 <= w0 || this.unwanted) return;
    const P = (u: number, v: number, w: number): V3 => at(f, u, v, w), y = f.y;
    if (!skip.includes('f')) this.quad(m, P(u0, v0, w1), P(u1, v0, w1), P(u1, v1, w1), P(u0, v1, w1), { ...o, uv: [u0, y + v0, u1, y + v1] });
    if (!skip.includes('k')) this.quad(m, P(u1, v0, w0), P(u0, v0, w0), P(u0, v1, w0), P(u1, v1, w0), { ...o, uv: [u1, y + v0, u0, y + v1] });
    if (!skip.includes('r')) this.quad(m, P(u1, v0, w1), P(u1, v0, w0), P(u1, v1, w0), P(u1, v1, w1), { ...o, uv: [w1, y + v0, w0, y + v1] });
    if (!skip.includes('l')) this.quad(m, P(u0, v0, w0), P(u0, v0, w1), P(u0, v1, w1), P(u0, v1, w0), { ...o, uv: [w0, y + v0, w1, y + v1] });
    if (!skip.includes('t')) this.quad(m, P(u0, v1, w1), P(u1, v1, w1), P(u1, v1, w0), P(u0, v1, w0), { ...o, uv: [u0, -w1, u1, -w0] });
    if (!skip.includes('b')) this.quad(m, P(u0, v0, w0), P(u1, v0, w0), P(u1, v0, w1), P(u0, v0, w1), { ...o, uv: [u0, w0, u1, w1] });
  }

  /** Smooth tube along a polyline. */
  tube(m: string, path: readonly V3[], radius: number | readonly number[], sides: number, o: QuadOpts = {}, caps = false): void {
    if (path.length < 2 || this.unwanted) return;
    const p = this.part(m), rings: number[][] = []; let along = 0, side: V3 = [1, 0, 0];
    let total = 0; for (let i = 1; i < path.length; i++) total += dist(path[i - 1], path[i]);
    const R = (i: number): number => (typeof radius === 'number' ? radius : radius[i]), girth = 2 * Math.PI * Math.max(...(typeof radius === 'number' ? [radius] : radius));
    const chart = o.chart ?? (this.lightmapped ? this.chart(total, girth) : -1);
    for (let i = 0; i < path.length; i++) {
      const q = path[Math.max(0, i - 1)], r = path[Math.min(path.length - 1, i + 1)], d = norm(sub(r, q));
      let a = cross(d, side); if (Math.hypot(...a) < 0.05) a = cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
      a = norm(a); const b = norm(cross(a, d)); side = b;
      if (i > 0) along += dist(path[i - 1], path[i]);
      const ring: number[] = [];
      for (let k = 0; k <= sides; k++) {
        const t = k / sides * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), n: V3 = [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s];
        const v = path[i], e = R(i);
        ring.push(this.vertex(p, [v[0] + n[0] * e, v[1] + n[1] * e, v[2] + n[2] * e], n, k / sides * girth, along, o, chart, along, k / sides * girth, 0, 0.3));
      }
      rings.push(ring);
    }
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) { const a = rings[i - 1][k], b = rings[i - 1][k + 1], c = rings[i][k + 1], d = rings[i][k]; p.index.push(a, c, b, a, d, c); }
    if (caps) { this.disc(m, path[path.length - 1], norm(sub(path[path.length - 1], path[path.length - 2])), R(path.length - 1), sides, o); this.disc(m, path[0], norm(sub(path[0], path[1])), R(0), sides, o); }
  }

  disc(m: string, c: V3, n: V3, radius: number, sides: number, o: QuadOpts = {}, uvRect?: readonly [number, number, number, number]): void {
    if (this.unwanted) return;
    const p = this.part(m), a = norm(cross(Math.abs(n[1]) > 0.9 ? [0, 0, -1] : [0, 1, 0], n)), b = cross(n, a);
    const chart = this.lightmapped ? this.chart(radius * 2, radius * 2) : -1, first: number[] = [];
    for (let k = 0; k < sides; k++) {
      const t = k / sides * Math.PI * 2, x = Math.cos(t), y = Math.sin(t);
      const u = uvRect ? uvRect[0] + (uvRect[2] - uvRect[0]) * (x + 1) / 2 : x * radius, v = uvRect ? uvRect[1] + (uvRect[3] - uvRect[1]) * (y + 1) / 2 : y * radius;
      first.push(this.vertex(p, [c[0] + (a[0] * x + b[0] * y) * radius, c[1] + (a[1] * x + b[1] * y) * radius, c[2] + (a[2] * x + b[2] * y) * radius], n, u, v, o, chart, (x + 1) * radius, (y + 1) * radius, 0, 1));
    }
    for (let k = 1; k < sides - 1; k++) p.index.push(first[0], first[k], first[k + 1]);
  }

  /** Solid of revolution about the vertical axis; profile is [radius, height] from bottom to top. */
  lathe(m: string, x: number, y: number, z: number, profile: readonly (readonly [number, number])[], sides: number, o: QuadOpts = {}): void {
    if (this.unwanted) return;
    const p = this.part(m); let girth = 0, len = 0; const spot = o.uv ? [(o.uv[0] + o.uv[2]) / 2, (o.uv[1] + o.uv[3]) / 2] as const : null; // one colour of an atlas
    for (const [r] of profile) girth = Math.max(girth, r * 2 * Math.PI);
    for (let i = 1; i < profile.length; i++) len += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]);
    const chart = this.lightmapped ? this.chart(girth, len) : -1; let run = 0;
    for (let i = 1; i < profile.length; i++) {
      const [r0, h0] = profile[i - 1], [r1, h1] = profile[i], l = Math.hypot(r1 - r0, h1 - h0); if (l < 1e-6) continue;
      const ny = (r0 - r1) / l, nr = (h1 - h0) / l, base = p.count;
      for (let k = 0; k <= sides; k++) {
        const t = k / sides * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), n: V3 = [c * nr, ny, s * nr], g = k / sides * girth;
        this.vertex(p, [x + c * r0, y + h0, z + s * r0], n, spot ? spot[0] : g, spot ? spot[1] : run, o, chart, g, run, 0, 0.5);
        this.vertex(p, [x + c * r1, y + h1, z + s * r1], n, spot ? spot[0] : g, spot ? spot[1] : run + l, o, chart, g, run + l, 0, 0.5);
      }
      for (let k = 0; k < sides; k++) { const a = base + k * 2; p.index.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      run += l;
    }
  }

  /** Flat polygon facing up, given as triangulated corners. */
  polygon(m: string, points: readonly V3[], triangles: readonly number[], n: V3, o: QuadOpts = {}): void {
    const p = this.part(m); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, , z] of points) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    const chart = this.lightmapped ? this.chart(x1 - x0, z1 - z0) : -1, first = p.count;
    for (const v of points) this.vertex(p, v, n, v[0], v[2], o, chart, v[0] - x0, v[2] - z0, 0, 0.5);
    for (const i of triangles) p.index.push(first + i);
  }

  setFacade(m: string, from: number, v: readonly [number, number, number, number]): void {
    const p = this.part(m); p.facade ??= new Floats();
    if (p.facade.n !== from * 4) throw new Error(`facade attribute of ${m} is out of step`);
    for (let i = from; i < p.count; i++) p.facade.push(...v);
  }

  /** Set for the distant version, which has no finer parts. */ coarse = false;
  private step(tier: number, f: () => void): void { if (this.coarse) return; const t = this.tier, s = this.shade; this.tier = Math.max(t, tier); this.shade = false; f(); this.tier = t; this.shade = s; }
  /** Parts that matter from across the street: shown up to about 60 m. */
  mid(f: () => void): void { this.step(1, f); }
  /** Parts that matter from the pavement in front: shown up to about 30 m, in the detail layer. */
  fine(f: () => void): void { this.step(2, f); }
  /** Parts that matter within a few steps, such as goods on a shelf: shown up to about 14 m, in the detail layer. */
  micro(f: () => void): void { this.step(3, f); }
  /** Runs the function with everything it adds left out of the shadow maps. */
  plain(f: () => void): void { const s = this.shade; this.shade = false; f(); this.shade = s; }

  finish(detail = false): GeoData {
    const order = this.charts.map((c, i) => i).filter((i) => this.charts[i].detail === detail), T = TEXELS_PER_METRE;
    const tw = this.charts.map((c) => Math.max(1, Math.ceil(c.w * T))), th = this.charts.map((c) => Math.max(1, Math.ceil(c.h * T)));
    let lightmap: GeoData['lightmap'] = null; const px = new Float32Array(this.charts.length), py = new Float32Array(this.charts.length); let W = 0, H = 0;
    if (this.lightmapped && order.length) {
      let area = 0, widest = 0; for (const i of order) { area += (tw[i] + GUTTER) * (th[i] + GUTTER); widest = Math.max(widest, tw[i] + GUTTER * 2); }
      W = Math.max(widest, Math.ceil(Math.sqrt(area * 1.08) / 64) * 64); order.sort((a, b) => th[b] - th[a] || tw[b] - tw[a] || a - b);
      let x = GUTTER, y = GUTTER, row = 0;
      for (const i of order) { if (x + tw[i] + GUTTER > W) { x = GUTTER; y += row + GUTTER; row = 0; } px[i] = x; py[i] = y; x += tw[i] + GUTTER; row = Math.max(row, th[i]); }
      H = Math.ceil((y + row + GUTTER) / 4) * 4; lightmap = { width: W, height: H, texelsPerMetre: T };
    }
    // Shop lamps by 8 m squares: a corner of a room only asks the lamps around it.
    const squares = new Map<string, Lamp[]>(), none: readonly Lamp[] = []; for (const l of this.lamps) if (l.kind === 'interior') for (let i = Math.floor((l.x - l.range) / 8); i <= Math.floor((l.x + l.range) / 8); i++) for (let k = Math.floor((l.z - l.range) / 8); k <= Math.floor((l.z + l.range) / 8); k++) { const q = `${i} ${k}`, e = squares.get(q); if (e) e.push(l); else squares.set(q, [l]); }
    const lit = (x: number, z: number): readonly Lamp[] => squares.get(`${Math.floor(x / 8)} ${Math.floor(z / 8)}`) ?? none;
    const parts: PartData[] = []; let triangles = 0;
    for (const [key, p] of this.parts) {
      const [material, shade, step] = key.split('|'), tier = Number(step), shadow = shade === '1'; if (!p.index.length || tier > 1 !== detail) continue;
      const n = p.count, normal = new Int8Array(n * 4), tint = new Uint8Array(n * 4), wear = new Uint8Array(n * 4), uv1 = lightmap ? new Float32Array(n * 2) : null;
      const anyInside = p.inside.includes(true), light = anyInside ? new Uint8Array(n * 4) : null, b255 = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) { normal[i * 4 + k] = Math.round(p.nor.a[i * 3 + k] * 127); tint[i * 4 + k] = b255(p.tint.a[i * 3 + k]); }
        tint[i * 4 + 3] = b255(p.glow.a[i]);
        for (let k = 0; k < 4; k++) wear[i * 4 + k] = b255(p.wear.a[i * 4 + k]);
        const c = p.charts[i]; if (c >= 0 && this.lightmapped && this.charts[c].detail !== detail) throw new Error(material + ' uses light-map space of the other layer');
        if (uv1 && c >= 0) {
          // Corners sit on texel centres, so bilinear filtering never reads a neighbouring chart.
          const q = this.charts[c], fu = q.w > 0 ? p.cuv.a[i * 2] / q.w : 0, fv = q.h > 0 ? p.cuv.a[i * 2 + 1] / q.h : 0;
          uv1[i * 2] = (px[c] + 0.5 + Math.min(1, Math.max(0, fu)) * (tw[c] - 1)) / W; uv1[i * 2 + 1] = (py[c] + 0.5 + Math.min(1, Math.max(0, fv)) * (th[c] - 1)) / H;
        }
        if (light && p.inside[i]) {
          let r = 0.02, g = 0.018, b = 0.016; const x = p.pos.a[i * 3] + this.origin[0], y = p.pos.a[i * 3 + 1] + this.origin[1], z = p.pos.a[i * 3 + 2] + this.origin[2];
          for (const l of lit(x, z)) {
            const dx = l.x - x, dy = l.y - y, dz = l.z - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > l.range * l.range) continue;
            const d = Math.sqrt(d2) || 1, cos = (p.nor.a[i * 3] * dx + p.nor.a[i * 3 + 1] * dy + p.nor.a[i * 3 + 2] * dz) / d, fade = (1 - d2 / (l.range * l.range)) ** 2;
            // Half-Lambert stands in for light bounced around a small room until the baked map exists.
            const e = l.intensity * (cos * 0.5 + 0.5) * fade / (0.6 + d2); r += l.colour[0] * e; g += l.colour[1] * e; b += l.colour[2] * e;
          }
          light[i * 4] = b255(r / 4); light[i * 4 + 1] = b255(g / 4); light[i * 4 + 2] = b255(b / 4);
        }
      }
      if (p.facade && p.facade.n !== n * 4) throw new Error(`facade attribute of ${material} covers ${p.facade.n / 4} of ${n} vertices`);
      triangles += p.index.length / 3;
      parts.push({ material, shadow, tier, position: p.pos.done(), normal, uv: p.uv.done(), uv1: detail && uv1 ? Uint16Array.from(uv1, (v) => Math.round(v * 65535)) : uv1, tint, wear, light, facade: p.facade?.done() ?? null, index: detail && n < 65536 ? new Uint16Array(p.index) : new Uint32Array(p.index) });
    }
    return { origin: this.origin, parts, triangles, lightmap, lamps: this.lamps };
  }
}

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Deterministic random numbers from any key. */
export const hashString = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export type Rand = (() => number) & { range(a: number, b: number): number; pick<T>(a: readonly T[]): T; chance(p: number): boolean };
export const seeded = (key: string): Rand => {
  let a = hashString(key);
  const f = (() => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }) as Rand;
  f.range = (x, y) => x + (y - x) * f(); f.pick = (l) => l[Math.floor(f() * l.length)]; f.chance = (p) => f() < p;
  return f;
};
