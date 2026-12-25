/** Shapes campus buildings are put together from: arches, buttresses, belts, plaques, lanterns, and solids to stand on. */
import { at, cross, rgb, sub } from '../core/geo.ts';
import type { Builder, Frame, QuadOpts, Rgb, V3 } from '../core/geo.ts';
import type { Clad } from './campus.ts';
import { glow, SIGN } from './parts.ts';
import type { Hole, Out } from './parts.ts';

export type P = readonly [u: number, v: number];
const skipped = (b: Builder): boolean => b.only !== null && b.detail !== (b.only === 'detail');
/** Flat shape on a wall plane, corners counter-clockwise as seen from outside, drawn as a fan around the first one. */
export function plate(b: Builder, m: string, f: Frame, pts: readonly P[], w: number, o: QuadOpts = {}): void {
  if (skipped(b)) return;
  const p = b.part(m), u0 = Math.min(...pts.map((q) => q[0])), v0 = Math.min(...pts.map((q) => q[1])), chart = b.chart(Math.max(...pts.map((q) => q[0])) - u0, Math.max(...pts.map((q) => q[1])) - v0), n: V3 = [f.nx, 0, f.nz];
  const ids = pts.map(([u, v]) => b.vertex(p, at(f, u, v, w), n, u, f.y + v, o, chart, u - u0, v - v0, 0, 1)); for (let k = 2; k < ids.length; k++) p.index.push(ids[0], ids[k - 1], ids[k]);
}
/** The same plane seen from behind; u runs the other way. */
export const reverse = (f: Frame): Frame => ({ ...f, rx: -f.rx, rz: -f.rz, nx: -f.nx, nz: -f.nz });
/** Quad whose front looks towards a point, whatever the order of its corners. */
export function facing(b: Builder, m: string, q: readonly [V3, V3, V3, V3], to: V3, o: QuadOpts = {}): void {
  const n = cross(sub(q[1], q[0]), sub(q[2], q[0])), d = sub(to, q[0]); if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] >= 0) b.quad(m, ...q, o); else b.quad(m, q[0], q[3], q[2], q[1], o);
}
/** Half an arch from its springing (0, 0) to the crown (half, rise): pointed when it is taller than half its width, else round. */
export function archCurve(half: number, rise: number, steps: number): P[] {
  const r = (half * half + rise * rise) / (2 * half), end = Math.asin(Math.min(1, rise / r));
  return Array.from({ length: steps + 1 }, (_, i): P => { const a = i / steps; if (i === steps) return [half, rise]; return rise > half ? [r - r * Math.cos(a * end), r * Math.sin(a * end)] : [half * (1 - Math.cos(a * Math.PI / 2)), rise * Math.sin(a * Math.PI / 2)]; });
}
/** Stone above an arched opening that would otherwise be a rectangle: fills its two upper corners at depth w. depth > 0 also draws the underside, that far back. */
export function archHead(b: Builder, m: string, f: Frame, u0: number, u1: number, top: number, rise: number, w: number, o: QuadOpts, steps: number, depth = 0): void {
  const half = (u1 - u0) / 2, c = archCurve(half, rise, steps), spring = top - rise, left = c.map(([x, y]): P => [u0 + x, spring + y]), right = c.map(([x, y]): P => [u1 - x, spring + y]).reverse();
  plate(b, m, f, [[u0, top], ...left.slice(0, -1), left[steps]], w, o); plate(b, m, f, [[u1, top], ...right], w, o); if (depth <= 0) return;
  const middle = at(f, u0 + half, spring, w - depth / 2); for (const line of [left, right]) for (let i = 1; i < line.length; i++) { const [a, d] = [line[i - 1], line[i]]; facing(b, m, [at(f, a[0], a[1], w), at(f, d[0], d[1], w), at(f, d[0], d[1], w - depth), at(f, a[0], a[1], w - depth)], middle, o); }
}
/** Pier in two stages with sloped shoulders. */
export function buttress(b: Builder, clad: Clad, cap: Rgb, f: Frame, u: number, y0: number, split: number, y1: number, width: number, deep: number, upper: number, near: boolean): void {
  const h = width / 2, a = u - h, c = u + h, t = { tint: clad.tint }, s = { tint: cap, grime: 0.55 }, M = (v: number, w: number, q: number): V3 => at(f, q, v, w);
  const shoulder = (v: number, from: number, to: number): void => { const r = (from - to) * 1.5; b.quad(clad.material, M(v, from, a), M(v, from, c), M(v + r, to, c), M(v + r, to, a), s); b.quad(clad.material, M(v, from, c), M(v, to, c), M(v + r, to, c), M(v + r, to, c), s); b.quad(clad.material, M(v, to, a), M(v, from, a), M(v + r, to, a), M(v + r, to, a), s); };
  b.box(clad.material, f, a, c, y0, split, 0, deep, t, 'kbt'); b.box(clad.material, f, a, c, split, y1, 0, upper, t, 'kbt');
  if (near) b.plain(() => { shoulder(split, deep, upper); shoulder(y1, upper, 0); }); else b.box(clad.material, f, a, c, y1 - 0.01, y1, 0, upper, s, 'kbflr');
}
/** Raised stone frame around an opening. */
export function surround(b: Builder, m: string, f: Frame, h: Hole, tint: Rgb, wide = 0.16, out = 0.05): void {
  const t = { tint, grime: 0.3 }; b.box(m, f, h.u0 - wide, h.u1 + wide, h.v1, h.v1 + wide * 1.35, 0, out + 0.02, t, 'k'); for (const [a, c, s] of [[h.u0 - wide, h.u0, 'kbt'], [h.u1, h.u1 + wide, 'kbt']] as const) b.box(m, f, a, c, h.v0, h.v1, 0, out, t, s);
}
/** Name cut into a slab. The slab stands on the wall at depth w. */
export function nameplate(o: Out, f: Frame, text: string, u: number, v: number, width: number, height: number, w: number, look: 'stone' | 'bronze' | 'steel', depth = 0.06): void {
  const { b } = o, slab = { stone: ['granite', 0xf4eee0], bronze: ['metalPainted', 0x4a3a28], steel: ['metalPainted', 0x3a4045] }[look] as [string, number], paint = { stone: ['#d8d0c0', '#2a2622'], bronze: ['#41321f', '#ecd9a8'], steel: ['#30363a', '#f4f4f0'] }[look];
  b.plain(() => { b.box(slab[0], f, u - width / 2 - 0.05, u + width / 2 + 0.05, v - 0.05, v + height + 0.05, w, w + depth, { tint: rgb(slab[1]), grime: 0.25 }, 'k');
    b.face(SIGN, f, u - width / 2, v, u + width / 2, v + height, w + depth + 0.006, { uv: o.sheet.add({ kind: 'plaque', text, colour: paint[0], ink: paint[1], carved: look === 'stone' }, width, height, o.near ? 2.6 : 3), tint: [1, 1, 1], glow: 0.1, grime: 0.1 }); });
}
/** Letters need room: width of a plaque for a text at a given height. */
export const plaqueWidth = (text: string, height: number, most: number): number => { let n = 0; for (const c of text) n += /[가-힣]/.test(c) ? 0.72 : c === ' ' ? 0.3 : 0.45; return Math.min(most, Math.max(height * 2.4, (n + 0.9) * height)); };
/** Wall lantern: iron cage around a warm glass. */
export function lantern(o: Out, f: Frame, u: number, v: number, w: number): void {
  const { b } = o, iron = { tint: rgb(0x24272a), grime: 0.3 };
  b.plain(() => { b.box(SIGN, f, u - 0.08, u + 0.08, v, v + 0.3, w + 0.1, w + 0.26, glow(o, rgb(0xffd9a0), 0.85), 'kt'); b.box('metalPainted', f, u - 0.12, u + 0.12, v + 0.3, v + 0.36, w + 0.02, w + 0.3, iron); b.box('metalPainted', f, u - 0.1, u + 0.1, v - 0.04, v, w + 0.08, w + 0.28, iron);
    b.fine(() => { for (const [x, z] of [[-0.09, 0.09], [0.09, 0.09], [-0.09, 0.27], [0.09, 0.27]]) b.box('metalPainted', f, u + x - 0.008, u + x + 0.008, v, v + 0.3, w + z - 0.008, w + z + 0.008, iron, 'tb'); }); });
}
/** Box people cannot walk through and can stand on. */
export class Solids {
  private readonly v: number[] = []; private readonly i: number[] = [];
  box(f: Frame, u0: number, u1: number, v0: number, v1: number, w0: number, w1: number): void {
    const n = this.v.length / 3; for (const v of [v0, v1]) for (const [u, w] of [[u0, w0], [u1, w0], [u1, w1], [u0, w1]]) this.v.push(...at(f, u, v, w));
    for (let k = 0; k < 4; k++) { const q = (k + 1) % 4; this.i.push(n + k, n + 4 + q, n + q, n + k, n + 4 + k, n + 4 + q); } this.i.push(n + 4, n + 6, n + 5, n + 4, n + 7, n + 6, n, n + 1, n + 2, n, n + 2, n + 3);
  }
  addTo(o: Out): void { if (o.solids && this.i.length) o.solids.push({ vertices: new Float32Array(this.v), indices: new Uint32Array(this.i) }); }
}
