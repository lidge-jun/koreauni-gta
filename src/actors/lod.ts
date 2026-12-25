import type { PerspectiveCamera } from 'three/webgpu';

/** Distances in metres at which the next coarser level takes over, for a 60 degree view. */
export interface Levels { readonly far: readonly number[]; /** nothing is drawn beyond */ readonly end: number }
/** Level changes happen this much later than they would going the other way, so nobody flickers at a border. */
const STICKY = 0.08, LEAST_M = 0.7;
/** Seconds of a cross-fade between two levels. */
export const FADE_S = 0.35;

/** 0 is the finest level; -1 means too far to draw. current is the level drawn now, or -1. */
export function selectLevel(distance: number, current: number, l: Levels, scale = 1): number {
  const d = distance / scale, n = l.far.length;
  if (d > l.end * (current >= 0 ? 1 + STICKY : 1)) return -1;
  let level = 0;
  while (level < n && d > l.far[level]! + (current < 0 ? 0 : (current > level ? -1 : 1) * Math.max(LEAST_M, l.far[level]! * STICKY))) level++;
  return level;
}
/** Longer lenses and more pixels move every border outwards. */
export const viewScale = (fovDeg: number, tier: 'low' | 'medium' | 'high' | 'ultra'): number => (Math.tan(Math.PI / 6) / Math.tan((fovDeg * Math.PI) / 360)) * { low: 0.6, medium: 0.8, high: 1, ultra: 1.25 }[tier];

/** Six planes as nx, ny, nz, d; kept as plain numbers so that testing hundreds of agents costs almost nothing. */
export class Frustum {
  readonly p = new Float64Array(24);
  set(camera: PerspectiveCamera): void {
    const a = camera.projectionMatrix.elements, b = camera.matrixWorldInverse.elements, m = this.m;
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!;
    // left, right, bottom, top, then the plane through the camera; far is handled by distance.
    for (let i = 0; i < 5; i++) {
      const row = i < 2 ? 0 : 1, s = i % 2 === 0 ? 1 : -1; let l = 0;
      for (let c = 0; c < 4; c++) { const v = i === 4 ? m[c * 4 + 3]! : m[c * 4 + 3]! + s * m[c * 4 + row]!; this.p[i * 4 + c] = v; if (c < 3) l += v * v; }
      l = 1 / Math.sqrt(l || 1); for (let c = 0; c < 4; c++) this.p[i * 4 + c]! *= l;
    }
  }
  private readonly m = new Float64Array(16);
  sees(x: number, y: number, z: number, radius: number): boolean {
    const p = this.p;
    for (let i = 0; i < 20; i += 4) if (p[i]! * x + p[i + 1]! * y + p[i + 2]! * z + p[i + 3]! < -radius) return false;
    return true;
  }
}
