/** The ice sheet: what the surface looks like and how skating and resurfacing change it. */
import { DataTexture, LinearFilter, NodeMaterial, RGBAFormat, UnsignedByteType, ClampToEdgeWrapping } from 'three/webgpu';
import type { Material } from 'three/webgpu';
import { cameraPosition, dot, float, max, mix, mx_noise_float, positionWorld, reflect, smoothstep, texture, toneMappingExposure, uv, vec2, vec3 } from 'three/tsl';
import type { Library, N, SiteTextures } from './materials.ts';

export interface IceShape { cx: number; cz: number; hx: number; hz: number; r: number; y: number }
const CELL = 0.25;

/**
 * Paintable state of the sheet, in metres of the building's own frame. Wear 1 is cut up and white with snow, 0 is a fresh mirror.
 * The resurfacing activity calls resurface() along the path of the machine, scratch() for the rival, and reads fresh().
 */
export class IceSheet {
  readonly shape: IceShape; readonly nx: number; readonly nz: number; readonly texture: DataTexture;
  readonly #data: Uint8Array; readonly #inside: Uint8Array; readonly #count: number; #fresh = 0; #dirty = false; #drying = false;
  constructor(shape: IceShape) {
    this.shape = shape; this.nx = Math.ceil((shape.hx * 2) / CELL); this.nz = Math.ceil((shape.hz * 2) / CELL);
    this.#data = new Uint8Array(this.nx * this.nz * 4); this.#inside = new Uint8Array(this.nx * this.nz); let n = 0;
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) if (this.contains(...this.#at(i, j))) { this.#inside[j * this.nx + i] = 1; n++; }
    this.#count = n;
    this.texture = new DataTexture(this.#data, this.nx, this.nz, RGBAFormat, UnsignedByteType);
    this.texture.minFilter = this.texture.magFilter = LinearFilter; this.texture.wrapS = this.texture.wrapT = ClampToEdgeWrapping;
    this.reset();
  }
  #at(i: number, j: number): [number, number] { return [this.shape.cx - this.shape.hx + (i + 0.5) * CELL, this.shape.cz - this.shape.hz + (j + 0.5) * CELL]; }
  contains(x: number, z: number): boolean { const s = this.shape, dx = Math.max(0, Math.abs(x - s.cx) - (s.hx - s.r)), dz = Math.max(0, Math.abs(z - s.cz) - (s.hz - s.r)); return dx * dx + dz * dz <= s.r * s.r; }

  /** The state after an ordinary day: busy lanes, worn goal mouths, one strip that the machine did this morning. */
  reset(): void {
    const s = this.shape;
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const [x, z] = this.#at(i, j), u = (x - s.cx) / s.hx, v = (z - s.cz) / s.hz, lane = Math.exp(-(((Math.hypot(u * 1.05, v) - 0.74) / 0.16) ** 2)), goal = Math.exp(-(((Math.abs(u) - 0.86) / 0.07) ** 2) - (v / 0.16) ** 2);
      const wave = 0.5 + 0.5 * Math.sin(x * 0.9 + Math.sin(z * 0.7) * 1.7) * Math.sin(z * 0.8 + Math.cos(x * 0.33) * 2.1), k = (j * this.nx + i) * 4;
      this.#data[k] = Math.round(255 * Math.min(1, 0.4 + lane * 0.34 + goal * 0.4 + wave * 0.16)); this.#data[k + 1] = 0; this.#data[k + 2] = Math.round(255 * Math.min(1, goal * 0.7 + lane * 0.12 * wave)); this.#data[k + 3] = 255;
    }
    this.#dirty = true; this.#recount();
  }
  #recount(): void { let n = 0; for (let k = 0; k < this.#inside.length; k++) if (this.#inside[k] && this.#data[k * 4] < 64) n++; this.#fresh = n; }
  #paint(x: number, z: number, yaw: number, width: number, length: number, f: (k: number, edge: number) => void): number {
    const s = this.shape, r = Math.hypot(width, length) / 2 + CELL, ax = -Math.sin(yaw), az = -Math.cos(yaw); let changed = 0;
    const i0 = Math.max(0, Math.floor((x - r - s.cx + s.hx) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((x + r - s.cx + s.hx) / CELL)), j0 = Math.max(0, Math.floor((z - r - s.cz + s.hz) / CELL)), j1 = Math.min(this.nz - 1, Math.floor((z + r - s.cz + s.hz) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const n = j * this.nx + i; if (!this.#inside[n]) continue;
      const [px, pz] = this.#at(i, j), dx = px - x, dz = pz - z, along = Math.abs(dx * ax + dz * az), across = Math.abs(dx * az - dz * ax); if (along > length / 2 || across > width / 2) continue;
      const was = this.#data[n * 4] < 64; f(n * 4, Math.min(1, (width / 2 - across) / 0.4)); const is = this.#data[n * 4] < 64; if (was !== is) { this.#fresh += is ? 1 : -1; changed++; }
    }
    this.#dirty = true; return changed;
  }
  /** Lays fresh water. yaw is in the building's frame. Returns how many cells became fresh, one cell is 0.0625 square metres. */
  resurface(x: number, z: number, yaw: number, width = 4, length = 1): number { this.#drying = true; return this.#paint(x, z, yaw, width, length, (k) => { this.#data[k] = 6; this.#data[k + 1] = 255; this.#data[k + 2] = 0; }); }
  /** Cuts the surface up. amount 0..1 */
  scratch(x: number, z: number, yaw: number, width: number, length: number, amount: number): number { return this.#paint(x, z, yaw, width, length, (k, edge) => { this.#data[k] = Math.min(255, this.#data[k] + 255 * amount * edge); this.#data[k + 2] = Math.min(255, this.#data[k + 2] + 90 * amount * edge); }); }
  /** Share of the sheet that is fresh, 0..1. */
  fresh(): number { return this.#fresh / this.#count; }
  wearAt(x: number, z: number): number { const i = Math.floor((x - this.shape.cx + this.shape.hx) / CELL), j = Math.floor((z - this.shape.cz + this.shape.hz) / CELL); return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? 1 : this.#data[(j * this.nx + i) * 4] / 255; }
  /** Water freezes in about twenty seconds. Call once per second of game time. */
  dry(): void { if (!this.#drying) return; let wet = false; for (let k = 1; k < this.#data.length; k += 4) if (this.#data[k]) { this.#data[k] = Math.max(0, this.#data[k] - 13); wet = true; } this.#drying = wet; this.#dirty = true; }
  upload(): void { if (this.#dirty) { this.texture.needsUpdate = true; this.#dirty = false; } }
}

/** The hall is reflected from a stored picture; people and machines are added as dark upright shapes. */
export function iceMaterial(lib: Library, site: SiteTextures, sheet: IceSheet, haze: (c: N) => N): Material {
  const m = new NodeMaterial(); m.name = 'medice ice'; m.fog = false;
  const s = sheet.shape, p = uv() as N, v = (positionWorld as N).sub(cameraPosition).normalize(), at = p.sub(vec2(s.cx - s.hx, s.cz - s.hz)).div(vec2(s.hx * 2, s.hz * 2)) as N, state = texture(sheet.texture, at) as N, wear = state.r, wet = state.g, snow = state.b;
  // Marks lie on top, paint and white base about 2 cm below, so the picture shifts a little with the view.
  const ax = vec3(site.axis.x, 0, site.axis.z), az = vec3(-site.axis.z, 0, site.axis.x), low = max(float(0.18), v.y.negate()), sink = vec2(dot(v, ax), dot(v, az)).div(low).mul(0.016) as N;
  const paintUv = at.add(sink.div(vec2(s.hx * 2, s.hz * 2))) as N, paint = (texture(lib.tex('icepaint_c'), vec2(paintUv.x, paintUv.y.oneMinus())) as N).rgb;
  const a = texture(lib.tex('icecuts_n'), p.div(8)) as N, turned = vec2(p.x.mul(0.81).sub(p.y.mul(0.59)), p.x.mul(0.59).add(p.y.mul(0.81))) as N, b = texture(lib.tex('icecuts_n'), turned.div(5.3)) as N, broad = texture(lib.tex('icecuts_n'), turned.div(23)) as N;
  const cuts = max(a.b.mul(smoothstep(0.08, 0.55, wear)), b.b.mul(smoothstep(0.35, 0.95, wear))).add(broad.b.mul(wear).mul(0.18)).clamp(0, 1) as N;
  const cloud = (mx_noise_float(vec3(p.mul(0.5), 1)) as N).mul(0.5).add((mx_noise_float(vec3(p.mul(2.1), 4)) as N).mul(0.25)) as N, bed = vec3(0.8, 0.87, 0.92).mul(cloud.mul(0.05).add(1));
  const frost = cuts.mul(0.5).add(wear.mul(0.13)).add(snow.mul(0.4)).clamp(0, 0.85) as N, albedo = mix(bed.mul(paint), vec3(0.88, 0.92, 0.95), frost).mul(mix(float(1), float(0.86), wet)) as N;
  const slope = a.xy.mul(2).sub(1).mul(wear.mul(0.42)).add(b.xy.mul(2).sub(1).mul(wear.mul(0.25))).add(broad.xy.mul(2).sub(1).mul(0.05)) as N, n = vec3(0, 1, 0).add(ax.mul(slope.x)).sub(az.mul(slope.y)).normalize() as N;
  const rough = mix(float(0.035), float(0.3), wear).add(cuts.mul(0.16)).add(snow.mul(0.3)).sub(wet.mul(0.03)).clamp(0.03, 0.85) as N, facing = max(float(0.03), dot(n, v).negate()), fres = float(0.02).add(max(float(0.55), rough.oneMinus()).sub(0.02).mul(facing.oneMinus().pow(5))) as N;
  const bounce = reflect(v, n) as N, light = lib.lightOf(site).mul(lib.shadows()), seen = lib.room(site, bounce, rough).mul(lib.figures(bounce, rough));
  m.colorNode = haze(albedo.mul(light).add(seen.mul(fres.mul(mix(float(1.35), float(1), rough))))).div(toneMappingExposure);
  return m;
}
