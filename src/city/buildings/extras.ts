/** What turns a box with windows into a Korean street house: footings, eaves, balconies, ducts, roof clutter. */
import { at, rgb } from '../core/geo.ts';
import type { Frame, Rand, Rgb, V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import { KERB_HEIGHT } from '../core/data.ts';
import type { BuildingPlan, WallPlan } from './plan.ts';
import { FLUSH } from './parts.ts';
import type { Hole, Out } from './parts.ts';
import { streetItem } from '../shops/outside.ts';
import { turnFrame } from '../core/geo.ts';
import type { FrontItem } from '../shops/record.ts';

const M = 'metalPainted', STEEL = rgb(0xb9bdbd), GALVANISED = rgb(0xc2c7c8);
export type Span = readonly [from: number, to: number];
/** Ground level just outside a wall, metres above sea level. */
export function groundAt(ix: CityIndex, f: Frame, u: number, out = 0.12): number { const [x, , z] = at(f, u, 0, out); return ix.height(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0); }
const between = (length: number, taken: readonly Span[]): Span[] => {
  const out: [number, number][] = [[0, length]];
  for (const [a, c] of taken) for (let i = out.length - 1; i >= 0; i--) { const [p, q] = out[i]; if (c <= p || a >= q) continue; out.splice(i, 1, ...([[p, a], [c, q]] as [number, number][]).filter(([x, y]) => y - x > 0.05)); }
  return out;
};

/** A plinth that follows the slope and a strip of poured concrete at its foot, so a house never ends in a bare line in the dirt. */
export function footing(ix: CityIndex, o: Out, p: BuildingPlan, w: WallPlan, doors: readonly Span[]): void {
  const { b } = o, f = w.f, L = f.length; if (w.clear < 0.12 || L < 0.4) return; const near = o.near, step = near ? 2 : 6, H = p.style === 'campus' ? 0.75 : 0.32 + p.seed * 0.3, D = near ? 0.035 : FLUSH - 0.02, stone = p.style === 'campus' ? 'graniteDark' : p.seed > 0.6 ? 'granite' : 'concrete', t = { tint: p.style === 'campus' ? rgb(0xe8e4dc) : rgb(0xd6d1c7), streak: [0.1, 0.55] as const }, W = Math.min(0.42, w.clear * 0.45);
  b.plain(() => {
    for (const [a, z] of between(L, doors)) {
      const n = Math.max(1, Math.ceil((z - a) / step)), us = Array.from({ length: n + 1 }, (_, i) => a + (z - a) * i / n), g = us.map((u) => groundAt(ix, f, u)), P = (i: number, v: number, x: number): V3 => at(f, us[i], v, x);
      for (let i = 0; i < n; i++) {
        const g0 = g[i], g1 = g[i + 1]; b.groundY = Math.min(g0, g1);
        b.quad(stone, P(i, g0 - 0.35, D), P(i + 1, g1 - 0.35, D), P(i + 1, g1 + H, D), P(i, g0 + H, D), { ...t, uv: [us[i], g0 - 0.35, us[i + 1], g0 + H] }); if (!near) continue; b.quad(stone, P(i, g0 + H, D), P(i + 1, g1 + H, D), P(i + 1, g1 + H + 0.02, 0), P(i, g0 + H + 0.02, 0), { tint: t.tint, grime: 0.7 });
        // The strip stops where paving or a road already reaches the wall.
        const [mx, , mz] = at(f, (us[i] + us[i + 1]) / 2, 0, W); if (W < 0.15 || ix.onSidewalk(mx, mz) || ix.roadEdge(mx, mz) < 0.25) continue; const e0 = groundAt(ix, f, us[i], W), e1 = groundAt(ix, f, us[i + 1], W), c = { tint: rgb(0xc3beb4), grime: 0.7 };
        b.mid(() => { b.quad('concrete', P(i, e0 + 0.05, W), P(i + 1, e1 + 0.05, W), P(i + 1, g1 + 0.08, D), P(i, g0 + 0.08, D), c); b.quad('concrete', P(i, e0 - 0.2, W + 0.015), P(i + 1, e1 - 0.2, W + 0.015), P(i + 1, e1 + 0.05, W), P(i, e0 + 0.05, W), c); });
      }
    }
  });
  b.groundY = w.low;
}
/** Raises or drops openings that the slope would bury. */
export function clearOfGround(ix: CityIndex, f: Frame, holes: readonly Hole[]): Hole[] {
  return holes.flatMap((h) => { const g = Math.max(groundAt(ix, f, h.u0), groundAt(ix, f, (h.u0 + h.u1) / 2), groundAt(ix, f, h.u1)) + 0.5; return h.v0 >= g ? [h] : h.v1 - g > 0.55 ? [{ ...h, v0: g }] : []; });
}
/** Small barred windows of a half-buried storey, where the street falls away below the entrance floor. */
export function cellarWindows(ix: CityIndex, p: BuildingPlan, w: WallPlan, free: (u0: number, u1: number) => boolean): Hole[] {
  const out: Hole[] = [], f = w.f; if (p.style === 'campus' || p.style === 'shed') return out;
  for (let u = 0.9; u < f.length - 1.7; u += 2.9) { const v1 = p.streetY - 0.25, g = Math.max(groundAt(ix, f, u), groundAt(ix, f, u + 1)) + 0.45, v0 = Math.max(g, v1 - 0.75); if (v1 - v0 > 0.4 && free(u, u + 1)) out.push({ u0: u, u1: u + 1, v0, v1 }); }
  return out;
}

/** Short tiled roof around the top edge, as on most red-brick houses of the nineties. */
export function eaves(o: Out, w: WallPlan, y: number, tile: Rgb): void {
  const { b } = o, f = w.f, L = f.length, D = Math.min(0.55, w.clear * 0.6); if (D < 0.2 || L < 1.2) return; const P = (u: number, v: number, x: number): V3 => at(f, u, v, x), t = { tint: tile, grime: 0.55, streak: [0.5, 0.2] as const };
  b.quad('tile', P(-D, y, D), P(L + D, y, D), P(L, y + 0.42, 0.02), P(0, y + 0.42, 0.02), t); b.quad('concrete', P(0, y - 0.12, 0), P(L, y - 0.12, 0), P(L + D, y - 0.05, D), P(-D, y - 0.05, D), { tint: rgb(0xd8d3c8), grime: 0.6 }); b.quad('concrete', P(-D, y - 0.05, D), P(L + D, y - 0.05, D), P(L + D, y + 0.01, D), P(-D, y + 0.01, D), { tint: rgb(0xd8d3c8), grime: 0.75 });
  if (o.near) b.fine(() => { for (let u = 0.1; u < L; u += 0.24) b.quad('tile', P(u, y + 0.03, D), P(u + 0.07, y + 0.03, D), P(u + 0.07, y + 0.45, 0.02), P(u, y + 0.45, 0.02), { tint: [tile[0] * 0.8, tile[1] * 0.8, tile[2] * 0.8], grime: 0.5 }); });
}
/** Balcony with a parapet or a railing in front of one window. */
export function balcony(o: Out, w: WallPlan, h: Hole, floor: number, solid: boolean, tint: Rgb, r: Rand): void {
  const { b } = o, f = w.f, u0 = Math.max(0.05, h.u0 - 0.35), u1 = Math.min(f.length - 0.05, h.u1 + 0.35), D = 0.75, top = floor + 1.02, slab = { tint: rgb(0xcfcac0), grime: 0.65, streak: [0.6, 0.1] as const }, rail = { tint: r.chance(0.5) ? rgb(0xe8e8e4) : rgb(0x4a4f52), grime: 0.4 };
  b.box('concrete', f, u0, u1, floor - 0.14, floor, 0, D, slab, 'k'); if (solid) { b.box('plaster', f, u0, u1, floor, top - 0.05, D - 0.08, D, { tint, grime: 0.4, streak: [0.5, 0.5] }, 'b'); for (const [a, c] of [[u0, u0 + 0.08], [u1 - 0.08, u1]]) b.box('plaster', f, a, c, floor, top - 0.05, 0, D - 0.08, { tint, grime: 0.4 }, 'kfb'); b.box('concrete', f, u0 - 0.03, u1 + 0.03, top - 0.05, top, D - 0.12, D + 0.03, slab); return; }
  b.box(M, f, u0, u1, top - 0.05, top, D - 0.05, D, rail); for (const u of [u0, u1 - 0.04]) b.box(M, f, u, u + 0.04, top - 0.05, top, 0, D - 0.05, rail, 'kf'); if (!o.near) { b.plain(() => b.box(M, f, u0, u1, floor + 0.1, floor + 0.14, D - 0.04, D - 0.01, rail)); return; }
  b.mid(() => { for (let u = u0 + 0.02; u < u1; u += 0.13) b.box(M, f, u, u + 0.018, floor, top - 0.05, D - 0.035, D - 0.017, rail, 'ktb'); for (const u of [u0, u1 - 0.02]) for (let x = 0.1; x < D; x += 0.13) b.box(M, f, u, u + 0.018, floor, top - 0.05, x, x + 0.018, rail, 'ktb'); });
}
/** Kitchen exhaust: a square duct that leaves the wall above the shop and climbs over the roof. */
export function kitchenDuct(o: Out, p: BuildingPlan, w: WallPlan, u: number): void {
  const { b } = o, f = w.f, v = p.firstY - 0.55, top = p.roofY + p.parapet + 0.9, t = { tint: GALVANISED, grime: 0.55, streak: [0.35, 0.2] as const };
  b.box(M, f, u - 0.35, u + 0.35, v - 0.3, v + 0.3, 0, 0.62, t, 'k'); b.box(M, f, u - 0.2, u + 0.2, v + 0.3, top, 0.12, 0.52, t, 'b'); b.box(M, f, u - 0.27, u + 0.27, top, top + 0.1, 0.05, 0.59, t);
  if (o.near) b.fine(() => { for (let y = v + 1; y < top; y += 1.2) b.box(M, f, u - 0.225, u + 0.225, y, y + 0.05, 0.095, 0.545, t, 'k'); b.disc(M, at(f, u, v, 0.625), [f.nx, 0, f.nz], 0.22, 14, { tint: rgb(0x3a3d3f), grime: 0.5 }); });
}
/** Steel railing on top of the parapet, one wall at a time. */
export function roofRail(o: Out, w: WallPlan, y: number): void {
  const { b } = o, f = w.f, L = f.length, t = { tint: STEEL, grime: 0.35 }; if (L < 1) return; const n = Math.max(1, Math.round(L / 1.6));
  b.plain(() => { b.box(M, f, 0, L, y + 0.55, y + 0.59, -0.12, -0.08, t, 'k'); }); if (!o.near) return; b.mid(() => { b.box(M, f, 0, L, y + 0.28, y + 0.31, -0.115, -0.085, t, 'k'); for (let i = 0; i <= n; i++) b.box(M, f, Math.min(L - 0.04, L * i / n), Math.min(L, L * i / n + 0.04), y, y + 0.55, -0.12, -0.08, t, 'b'); });
}
/** Satellite dish on a wall bracket. */
export function dish(o: Out, f: Frame, u: number, v: number): void {
  const { b } = o, c = at(f, u, v, 0.42), t = { tint: rgb(0xe9e9e5), grime: 0.4 }, n: V3 = [f.nx * 0.75 + f.rx * 0.25, 0.6, f.nz * 0.75 + f.rz * 0.25], l = Math.hypot(...n), q: V3 = [n[0] / l, n[1] / l, n[2] / l];
  b.mid(() => { b.disc(M, c, q, 0.24, 10, t); b.disc(M, [c[0] - q[0] * 0.01, c[1] - q[1] * 0.01, c[2] - q[2] * 0.01], [-q[0], -q[1], -q[2]], 0.24, 10, { tint: rgb(0xb8b9b5), grime: 0.5 }); b.tube(M, [at(f, u, v - 0.15, 0), at(f, u, v - 0.15, 0.3), at(f, u, v, 0.41)], 0.018, 4, { tint: STEEL }); b.tube(M, [[c[0], c[1] - 0.2, c[2]], [c[0] + q[0] * 0.28, c[1] + q[1] * 0.28 - 0.08, c[2] + q[2] * 0.28]], 0.01, 3, { tint: STEEL }); });
}
/** Frame of an advertising board on the roof edge above the street. */
export function roofBoard(o: Out, w: WallPlan, y: number, r: Rand): void {
  const { b } = o, f = w.f, L = Math.min(f.length * 0.8, 9), a = (f.length - L) / 2, H = r.range(1.7, 2.4), t = { tint: rgb(0x8b8f90), grime: 0.6 };
  for (const v of [0.35, 0.35 + H]) b.box(M, f, a, a + L, y + v - 0.04, y + v + 0.04, -0.75, -0.68, t); const n = Math.max(2, Math.round(L / 1.5)); for (let i = 0; i <= n; i++) b.box(M, f, a + L * i / n - 0.03, a + L * i / n + 0.03, y - 0.3, y + 0.35 + H, -0.78, -0.72, t, 'b');
  if (o.near) b.mid(() => { for (let i = 0; i <= n; i++) b.tube(M, [at(f, a + L * i / n, y + H * 0.8, -0.78), at(f, a + L * i / n, y - 0.6, -2)], 0.025, 4, t); });
}
const DAILY: readonly FrontItem['kind'][] = ['plant', 'plant', 'plant', 'bags', 'bin', 'scooter', 'box', 'crates', 'cone', 'gasBottles', 'stool'];
/** Pots, bins, a parked scooter: what people leave along the wall of their house. */
export function belongings(ix: CityIndex, o: Out, w: WallPlan, taken: readonly Span[], r: Rand): void {
  const f = w.f; if (!o.near || w.clear < 1.6 || w.street > 12 || f.length < 3) return;
  for (let u = r.range(0.5, 2); u < f.length - 0.6; u += r.range(0.7, 4.2)) {
    if (taken.some(([a, c]) => u > a - 0.7 && u < c + 0.7)) continue; const kind = r.pick(DAILY), out = kind === 'scooter' ? 0.75 : r.range(0.35, 0.5), [x, , z] = at(f, u, 0, out); if (kind === 'scooter' && w.clear < 2.4 || ix.roadEdge(x, z) < (kind === 'scooter' ? 0.9 : 0.35)) continue;
    const y = groundAt(ix, f, u, out), g = turnFrame({ ...f, x, y, z }, kind === 'scooter' ? Math.PI / 2 + r.range(-0.2, 0.2) : r.range(-0.4, 0.4)), item: FrontItem = { kind, flag: 'assumed', u: 0, out: 0, colour: r.pick(['#2b2d30', '#b3241c', '#e8e6df', '#2f5d8a', '#6d7072']) }; if (kind === 'scooter') o.b.mid(() => streetItem(o, g, item, r)); else streetItem(o, g, item, r); if (kind === 'scooter') u += 1.4;
  }
}
