/** Above the walls of a campus building: slate and gables, clock towers, plant rooms, rails and machines. */
import { at, rgb, scaleRgb, seeded, shiftFrame, wallFrame } from '../core/geo.ts';
import type { Frame } from '../core/geo.ts';
import { inside } from '../core/data.ts';
import type { P2 } from '../core/data.ts';
import type { BuildingPlan, WallPlan } from './plan.ts';
import { roofRail } from './extras.ts';
import { glow, place, SIGN } from './parts.ts';
import type { Out } from './parts.ts';
import { archedRoof, drawRoof, roofShape } from './pitched.ts';
import type { RoofShape } from './pitched.ts';
import { depthBehind } from '../shops/front.ts';
import { archHead, plate } from './stonework.ts';

/** The same shape for every distance. */
export const roofOf = (p: BuildingPlan): RoofShape | null => (p.campus?.roof === 'arched' ? archedRoof(p.fp.ring, p.campus.known?.rise ?? 5) : p.campus?.roof === 'pitched' ? roofShape(p.fp.ring, p.fp.holes, p.campus.known?.slope ?? (p.campus.idiom === 'gothic' ? 0.86 : 0.5), p.campus.known?.rise ?? (p.levels <= 3 ? 4.2 : 5.6), p.campus.known !== null) : null);
/** Height at which slates start, a little above the roof slab. */ const EAVES = 0.2;

export function campusTop(p: BuildingPlan, o: Out): void {
  const { b } = o, c = p.campus!, shape = roofOf(p), top = p.roofY + p.parapet, stone = { tint: c.stone, grime: 0.4 }, q = seeded(`roof ${p.fp.info.id}`); b.groundY = p.roofY;
  if (shape) {
    drawRoof(b, shape, p.roofY + EAVES, c.slate, rgb(0x8d8f8c), c.known?.roofing === 'metal' ? 'metalPainted' : 'tile');
    if (shape.kind === 'gable') gables(p, o, shape);
    if (o.near && (shape.kind === 'gable' || shape.kind === 'hip')) b.mid(() => ridge(p, o, shape)); if (shape.kind === 'hip') dormers(p, o, shape);
  } else flatKit(p, o);
  if (c.known?.eaves) overhang(p, o, c.known.eaves, shape !== null && c.roof === 'pitched');
  if (c.tower) tower(p, o); else if ((c.idiom === 'gothic' && !c.known || c.known?.gable) && !c.known?.keep && c.front.f.length > (c.known ? 7 : 14) && depthBehind([p.fp.ring, ...p.fp.holes], c.front.f, c.door - 3, c.door + 3) > 6) {
    // Gable over the middle of the front, with a round window.
    const f = c.front.f, h = Math.min(4.4, f.length * 0.17), u = Math.max(h, Math.min(f.length - h, c.door)), s = { tint: c.skin.tint }, y = top + h * 0.78; plate(b, c.skin.material, f, [[u - h, top - 0.9], [u + h, top - 0.9], [u + h, top], [u, y], [u - h, top]], 0.24, s); for (const [e, d] of [[u - h, 1], [u + h, -1]] as const) { const P = (x: number, v: number, w: number): readonly [number, number, number] => at(f, x, v, w), [i, k] = [P(e, top, 0.3), P(u, y, 0.3)], [m, n] = [P(u, y, -5), P(e, top, -5)]; if (d > 0) b.quad('tile', n, i, k, m, { tint: c.slate }); else b.quad('tile', i, n, m, k, { tint: c.slate });
      b.plain(() => { const edge = [[e - d * 0.15, top - 0.05], [e + d * 0.22, top - 0.05], [u, y - 0.2], [u, y + 0.2]] as const; plate(b, 'granite', f, d > 0 ? edge : [edge[1], edge[0], edge[3], edge[2]], 0.33, stone); b.quad('granite', ...(d > 0 ? [P(e - d * 0.15, top - 0.05, -0.1), P(e - d * 0.15, top - 0.05, 0.33), P(u, y + 0.2, 0.33), P(u, y + 0.2, -0.1)] as const : [P(e - d * 0.15, top - 0.05, 0.33), P(e - d * 0.15, top - 0.05, -0.1), P(u, y + 0.2, -0.1), P(u, y + 0.2, 0.33)] as const), stone); }); }
    if (c.idiom === 'gothic') b.plain(() => { const n = [f.nx, 0, f.nz] as const; b.disc('granite', at(f, u, top + h * 0.2, 0.27), n, 0.72, o.near ? 20 : 8, stone); b.disc('glass', at(f, u, top + h * 0.2, 0.3), n, 0.54, o.near ? 20 : 8, { tint: rgb(0xffffff) }); if (o.near) b.mid(() => { for (const a of [0, Math.PI / 3, Math.PI * 2 / 3]) b.tube('granite', [at(f, u - Math.cos(a) * 0.55, top + h * 0.2 - Math.sin(a) * 0.55, 0.32), at(f, u + Math.cos(a) * 0.55, top + h * 0.2 + Math.sin(a) * 0.55, 0.32)], 0.035, 4, stone); }); });
  }
  void q; b.groundY = -Infinity;
}
/** Edge of a roof that stands out over the walls: a level slab, or tiles that go on down the slope. */
function overhang(p: BuildingPlan, o: Out, out: number, sloped: boolean): void {
  const { b } = o, c = p.campus!, y = p.roofY + (sloped ? EAVES : p.parapet), tone = c.known!.slate === undefined ? rgb(0x7d8482) : rgb(c.known!.slate);
  for (const w of p.walls) {
    const f = w.f, L = f.length, D = Math.min(out, w.clear * 0.8); if (D < 0.15 || L < 0.3) continue; const P = (u: number, v: number, x: number): readonly [number, number, number] => at(f, u, v, x), t = { tint: tone, grime: 0.35 };
    // Neighbouring pieces meet beyond the corner, so each one is a little longer than its wall.
    const more = p.fp.ring.length > 12 ? D * 0.22 : D; if (!sloped) { b.box('metalPainted', f, -more, L + more, y - 0.1, y + 0.32, -0.3, D, t, 'k'); continue; }
    const drop = D * 0.42; b.quad('tile', P(-more, y - drop, D), P(L + more, y - drop, D), P(L, y + 0.12, -0.25), P(0, y + 0.12, -0.25), t); b.quad('wood', P(0, y - 0.25, 0), P(L, y - 0.25, 0), P(L + more, y - drop - 0.12, D), P(-more, y - drop - 0.12, D), { tint: rgb(0x8a5a44), grime: 0.4 }); b.quad('tile', P(-more, y - drop - 0.12, D), P(L + more, y - drop - 0.12, D), P(L + more, y - drop, D), P(-more, y - drop, D), t);
  }
}
/** End walls rise with the roof and stand a little above it. */
function gables(p: BuildingPlan, o: Out, s: Extract<RoofShape, { kind: 'gable' }>): void {
  const { b } = o, c = p.campus!, y = p.roofY + p.parapet, ridge = p.roofY + EAVES + s.rise + 0.45, r = s.ring, n = r.length;
  for (const i of [s.along + 1, s.along + 3]) {
    const a = r[i % n], d = r[(i + 1) % n], f = shiftFrame(wallFrame(a, d, 0), 0, 0, 0.27), L = Math.hypot(d[0] - a[0], d[1] - a[1]), wall = { tint: c.skin.tint }, stone = { tint: c.stone, grime: 0.45 }, back: Frame = { ...shiftFrame(f, L, 0, -0.4), rx: -f.rx, rz: -f.rz, nx: -f.nx, nz: -f.nz };
    plate(b, c.skin.material, f, [[-0.27, y], [L + 0.27, y], [L / 2, ridge]], 0, wall); plate(b, c.skin.material, back, [[-0.27, y], [L + 0.27, y], [L / 2, ridge]], 0, wall);
    for (const [e, k] of [[-0.35, 1], [L + 0.35, -1]] as const) { const P = (u: number, v: number, w: number): readonly [number, number, number] => at(f, u, v, w), [q0, q1, q2, q3] = [P(e, y, -0.46), P(e, y, 0.08), P(L / 2, ridge + 0.1, 0.08), P(L / 2, ridge + 0.1, -0.46)]; if (k > 0) b.quad('granite', q0, q1, q2, q3, stone); else b.quad('granite', q1, q0, q3, q2, stone); if (o.near) b.plain(() => { const e2 = [[e, y - 0.18], [e + k * 0.2, y - 0.18], [L / 2, ridge - 0.12], [L / 2, ridge + 0.1]] as const; plate(b, 'granite', f, k > 0 ? e2 : [e2[1], e2[0], e2[3], e2[2]], 0.08, stone); }); }
    if (ridge - y > 2.2) b.plain(() => { const w = 0.55, v = y + (ridge - y) * 0.12, h = Math.min(2, (ridge - y) * 0.5); b.face('glass', f, L / 2 - w, v, L / 2 + w, v + h, 0.02, { tint: rgb(0xffffff) }); archHead(b, c.skin.material, f, L / 2 - w, L / 2 + w, v + h, w * 1.2, 0.04, wall, o.near ? 4 : 2); if (o.near) b.mid(() => { b.box('granite', f, L / 2 - 0.05, L / 2 + 0.05, v, v + h, 0.02, 0.09, stone, 'k'); b.box('granite', f, L / 2 - w - 0.12, L / 2 + w + 0.12, v - 0.14, v, 0, 0.12, stone, 'k'); }); });
  }
}
/** Ridge tiles and hips. */
function ridge(p: BuildingPlan, o: Out, s: Extract<RoofShape, { kind: 'gable' | 'hip' }>): void {
  const { b } = o, c = p.campus!, y = p.roofY + EAVES, t = { tint: scaleRgb(c.slate, 0.8), grime: 0.4 };
  if (s.kind === 'gable') { const r = s.ring, i = s.along, mid = (a: P2, d: P2): [number, number, number] => [(a[0] + d[0]) / 2, y + s.rise + 0.03, (a[1] + d[1]) / 2]; b.tube('tile', [mid(r[i], r[(i + 3) % 4]), mid(r[(i + 1) % 4], r[(i + 2) % 4])], 0.11, 6, t); return; }
  s.eaves.forEach((e, i) => { const q = s.top[i], n = s.top[(i + 1) % s.top.length]; b.tube('tile', [[e[0], y, e[1]], [q[0], y + s.rise + 0.02, q[1]]], 0.09, 5, t); if (Math.hypot(n[0] - q[0], n[1] - q[1]) > 0.3) b.tube('tile', [[q[0], y + s.rise + 0.02, q[1]], [n[0], y + s.rise + 0.02, n[1]]], 0.09, 5, t); });
}
/** Small gabled windows in long slopes. */
function dormers(p: BuildingPlan, o: Out, s: Extract<RoofShape, { kind: 'hip' }>): void {
  const { b } = o, c = p.campus!, y = p.roofY + EAVES; if (s.rise < 2.2) return;
  s.eaves.forEach((a, i) => {
    const d = s.eaves[(i + 1) % s.eaves.length], f = wallFrame(a, d, 0), L = f.length; if (L < 9) return; const t0 = s.top[i], back = Math.abs((t0[0] - a[0]) * f.nx + (t0[1] - a[1]) * f.nz), slope = s.rise / back, n = Math.max(1, Math.floor((L - 4) / 6.5)), w = 0.75, v0 = y + 0.55, v1 = v0 + 1.15, peak = v1 + 0.6, in0 = -0.55 / slope + 0.12, end = (v: number): number => -(v - y) / slope; if (peak > y + s.rise) return;
    for (let k = 0; k < n; k++) {
      const u = L / 2 + (k - (n - 1) / 2) * 6.5, P = (x: number, v: number, z: number): readonly [number, number, number] => at(f, x, v, z), m = { tint: scaleRgb(c.slate, 1.15), grime: 0.3 };
      plate(b, c.idiom === 'gothic' ? 'granite' : 'plaster', f, [[u - w, v0 - 0.2], [u + w, v0 - 0.2], [u + w, v1], [u, peak], [u - w, v1]], in0, { tint: c.stone }); b.plain(() => b.face('glass', f, u - 0.45, v0 + 0.08, u + 0.45, v1 - 0.02, in0 + 0.04, { tint: rgb(0xffffff) }));
      b.quad('tile', P(u - w, v0 - 0.2, end(v0 - 0.2)), P(u - w, v0 - 0.2, in0), P(u - w, v1, in0), P(u - w, v1, end(v1)), m); b.quad('tile', P(u + w, v0 - 0.2, in0), P(u + w, v0 - 0.2, end(v0 - 0.2)), P(u + w, v1, end(v1)), P(u + w, v1, in0), m);
      b.quad('tile', P(u - w - 0.1, v1 - 0.06, end(v1)), P(u - w - 0.1, v1 - 0.06, in0 + 0.15), P(u, peak, in0 + 0.15), P(u, peak, end(peak)), m); b.quad('tile', P(u + w + 0.1, v1 - 0.06, in0 + 0.15), P(u + w + 0.1, v1 - 0.06, end(v1)), P(u, peak, end(peak)), P(u, peak, in0 + 0.15), m);
    }
  });
}
/** Clock tower over the entrance: louvred openings, four clock faces, battlements and pinnacles. */
function tower(p: BuildingPlan, o: Out): void {
  const { b } = o, c = p.campus!, f = c.front.f, s = Math.min(c.known?.towerSize ?? 6.6, f.length * 0.24, depthBehind([p.fp.ring, ...p.fp.holes], f, c.door - 3.5, c.door + 3.5) - 0.4), wall = { tint: c.skin.tint }, stone = { tint: c.stone, grime: 0.4 }, y0 = p.roofY - 0.4 + (c.known?.keep?.[1] ?? 0), H = s * 1.5 + p.parapet, y1 = y0 + H, u = Math.max(s / 2, Math.min(f.length - s / 2, c.door)); if (s < 3) return;
  const centre = shiftFrame(f, u, 0, -s / 2 + 0.32), h = s / 2, sides: Frame[] = [0, 1, 2, 3].map((k) => { const [rx, rz, nx, nz] = [[f.rx, f.rz, f.nx, f.nz], [-f.nx, -f.nz, f.rx, f.rz], [-f.rx, -f.rz, -f.nx, -f.nz], [f.nx, f.nz, -f.rx, -f.rz]][k]; return { x: centre.x + nx * h, y: 0, z: centre.z + nz * h, rx, rz, nx, nz }; });
  sides.forEach((g, k) => {
    b.face(c.skin.material, g, -h, y0, h, y1, 0, wall); for (const x of [-h, h - 0.7]) b.box(c.skin.material, g, x - (x < 0 ? 0.16 : 0), x + 0.7 + (x < 0 ? 0 : 0.16), y0, y1 + 0.3, 0, 0.16, wall, 'kb'); b.box('granite', g, -h - 0.25, h + 0.25, y1 - 0.4, y1, 0, 0.28, stone, 'k'); b.plain(() => b.box('granite', g, -h - 0.18, h + 0.18, y0 + H * 0.42, y0 + H * 0.42 + 0.2, 0, 0.2, stone, 'k'));
    const n = 5, w = s / n; for (let i = 0; i < n; i++) b.box(c.skin.material, g, -h + w * (i + 0.22), -h + w * (i + 0.78), y1, y1 + 0.75, -0.3, 0.05, wall, o.near ? 'b' : 'bk'); if (o.near) b.mid(() => { for (let i = 0; i < n; i++) b.box('granite', g, -h + w * (i + 0.18), -h + w * (i + 0.82), y1 + 0.75, y1 + 0.85, -0.35, 0.1, stone, 'b'); });
    b.plain(() => {
      const R = s * 0.17, v = y0 + H * 0.72, N = [g.nx, 0, g.nz] as const, hand = (a: number, l: number, t: number, z: number): void => { const [x, q] = [Math.sin(a), Math.cos(a)]; plate(b, 'metalPainted', g, [[-q * t - x * 0.12, v + x * t - q * 0.12], [q * t - x * 0.12, v - x * t - q * 0.12], [q * t + x * l, v - x * t + q * l], [-q * t + x * l, v + x * t + q * l]], z, { tint: rgb(0x1d1f21) }); };
      b.disc('granite', at(g, 0, v, 0.05), N, R * 1.18, o.near ? 24 : 10, stone); b.disc(SIGN, at(g, 0, v, 0.09), N, R, o.near ? 24 : 10, glow(o, rgb(0xf6f0dc), 0.3), o.sheet.white); hand(Math.PI * 1.72, R * 0.55, 0.05, 0.12); hand(Math.PI * 0.33, R * 0.82, 0.035, 0.13);
      if (o.near) b.mid(() => { for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, [x, q] = [Math.sin(a), Math.cos(a)], t = i % 3 ? 0.018 : 0.035; plate(b, 'metalPainted', g, [[-q * t + x * R * 0.8, v + x * t + q * R * 0.8], [q * t + x * R * 0.8, v - x * t + q * R * 0.8], [q * t + x * R * 0.94, v - x * t + q * R * 0.94], [-q * t + x * R * 0.94, v + x * t + q * R * 0.94]], 0.115, { tint: rgb(0x1d1f21) }); } });
      if (k !== 2 || H > 6) for (const x of [-s * 0.17, s * 0.17]) { const w2 = s * 0.1, v0 = y0 + p.parapet + 0.5, v1 = y0 + H * 0.4; if (v1 - v0 < 1) continue; b.face('metalPainted', g, x - w2, v0, x + w2, v1, 0.02, { tint: rgb(0x2a2c2d) }); archHead(b, c.skin.material, g, x - w2, x + w2, v1, w2 * 1.25, 0.05, wall, o.near ? 4 : 2); if (o.near) b.mid(() => { for (let q = v0 + 0.1; q < v1 - w2; q += 0.2) b.box('wood', g, x - w2, x + w2, q, q + 0.05, 0.02, 0.1, { tint: rgb(0x8c7a66) }, 'klr'); }); }
    });
  });
  b.quad('roof', at(sides[0], -h, y1, 0), at(sides[0], h, y1, 0), at(sides[0], h, y1, -s), at(sides[0], -h, y1, -s), { tint: rgb(0x8d8f8c) }); for (const [x, z] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const q = at(centre, x * (h - 0.2), 0, z * (h - 0.2)); b.lathe('granite', q[0], y1 + 0.3, q[2], [[0.42, 0], [0.42, 0.9], [0.52, 0.95], [0.52, 1.05], [0, 2.4]], o.near ? 8 : 4, stone); }
  if (o.near) b.mid(() => b.tube('metalPainted', [[centre.x, y1, centre.z], [centre.x, y1 + 5.2, centre.z]], [0.05, 0.025], 6, { tint: rgb(0xd8dadb) }));
}

/** Flat roof: plant room behind louvres, stair head, rails, machines, vents and pipes. */
function flatKit(p: BuildingPlan, o: Out): void {
  const { b } = o, c = p.campus!, q = seeded(`plant ${p.fp.info.id}`), y = p.roofY, ring = p.fp.ring, solid = (x: number, z: number): boolean => inside(x, z, ring) && !p.fp.holes.some((h) => inside(x, z, h)); for (const w of p.walls) if (w.f.length > 1.5) roofRail(o, w, y + p.parapet + 0.05);
  const fits = (f: Frame, u0: number, u1: number, w0: number, w1: number): boolean => { for (let i = 0; i <= 4; i++) for (let k = 0; k <= 4; k++) { const [x, , z] = at(f, u0 + (u1 - u0) * i / 4, 0, w0 + (w1 - w0) * k / 4); if (!solid(x, z)) return false; } return true; };
  const long = p.walls.reduce((m: WallPlan, w) => (w.f.length > m.f.length ? w : m)).f, L = long.length, deep = depthBehind([ring, ...p.fp.holes], long, L * 0.3, L * 0.7), louvre = { tint: rgb(0x9aa0a2), grime: 0.4 }; if (!Number.isFinite(deep) || deep < 6) return;
  // Rooms on the roof stand well back from the edge.
  const place0 = (from: number, wide: number, back: number, size: number): readonly [number, number, number, number] | null => { for (const [k, r] of [[1, 1], [0.75, 0.8], [0.5, 0.6]]) { const u0 = from, u1 = from + wide * k, w1 = -back * r, w0 = w1 - size * k; if (fits(long, u0 - 0.8, u1 + 0.8, w0 - 0.8, w1 + 0.8)) return [u0, u1, w0, w1]; } return null; };
  const plant = c.known?.plant === false ? null : place0(L * q.range(0.2, 0.42), Math.min(16, L * 0.28), deep * 0.3, Math.min(8, deep * 0.36)), head = place0(L * q.range(0.68, 0.76), 5.2, deep * 0.25, Math.min(6, deep * 0.4));
  if (plant) {
    const [u0, u1, w0, w1] = plant, H = 3.3; b.box(c.idiom === 'brick' ? 'redBrick' : 'metalPanel', long, u0, u1, y, y + H, w0, w1, c.idiom === 'brick' ? { tint: c.skin.tint, grime: 0.3 } : { tint: rgb(0xc9ccce), grime: 0.35 }, 'b'); b.box('concrete', long, u0 - 0.2, u1 + 0.2, y + H, y + H + 0.18, w0 - 0.2, w1 + 0.2, { tint: p.trim });
    const n = Math.max(2, Math.round((u1 - u0) / 3)), one = (u1 - u0) / n; b.plain(() => { for (let i = 0; i < n; i++) { if (i === 1) { b.face('metalPainted', long, u0 + one * (i + 0.5) - 0.5, y + 0.05, u0 + one * (i + 0.5) + 0.5, y + 2.15, w1 + 0.03, { tint: rgb(0x5f6f74) }); continue; } b.face('metalPainted', long, u0 + one * i + 0.35, y + 0.9, u0 + one * (i + 1) - 0.35, y + 2.7, w1 + 0.03, { tint: rgb(0x3a3e40) }); if (o.near) b.mid(() => { for (let v = y + 0.95; v < y + 2.65; v += 0.2) b.box('metalPainted', long, u0 + one * i + 0.35, u0 + one * (i + 1) - 0.35, v, v + 0.06, w1 + 0.02, w1 + 0.12, louvre, 'klrb'); }); } });
    // Ducts run from the plant room over the roof, cooling towers stand beside it.
    b.plain(() => { const d = Math.min(3.2, -w1 - 1.2); if (d > 1) b.box('metalPainted', long, u1 - 1.6, u1 - 0.9, y + 0.5, y + 1.1, w1, w1 + d, { tint: rgb(0xc2c7c8), grime: 0.45 }, 'k'); });
    for (let i = 0; i < 2; i++) { const g = at(long, u1 + 2.2 + i * 2.6, 0, (w0 + w1) / 2); if (solid(g[0], g[2])) { b.lathe('metalPainted', g[0], y + 0.35, g[2], [[0.95, 0], [1.05, 0.5], [1.05, 1.5], [0.7, 1.9], [0.7, 2.2]], o.near ? 14 : 7, { tint: rgb(0xb9c7c4), grime: 0.45 }); b.plain(() => b.disc('metalPainted', [g[0], y + 2.5, g[2]], [0, 1, 0], 0.68, o.near ? 14 : 7, { tint: rgb(0x33383a) })); } }
  }
  if (head) { const [u0, u1, w0, w1] = head; b.box(c.idiom === 'modern' ? c.panel.material : c.skin.material, long, u0, u1, y, y + 2.9, w0, w1, { tint: c.idiom === 'modern' ? c.panel.tint : c.skin.tint, grime: 0.3 }, 'b'); b.box('granite', long, u0 - 0.15, u1 + 0.15, y + 2.9, y + 3.1, w0 - 0.15, w1 + 0.15, { tint: c.stone }); b.plain(() => b.face('metalPainted', long, u0 + 0.6, y + 0.05, u0 + 1.55, y + 2.1, w1 + 0.03, { tint: rgb(0x6a5a4c) })); }
  const row = 3 + Math.floor(q() * 5); for (let i = 0; i < row; i++) { const g = at(long, L * 0.08 + i * 1.15, y + 0.12, -deep * 0.55); if (solid(g[0], g[2]) && !(plant && L * 0.08 + i * 1.15 > plant[0] - 1.2)) place(o, i % 3 ? 'acRoof' : 'acTall', g, long); }
  if (o.near) b.mid(() => { for (let i = 0; i < 6; i++) { const g = at(long, L * (0.1 + 0.16 * i) + q.range(-1, 1), 0, -deep * q.range(0.68, 0.85)); if (solid(g[0], g[2])) b.lathe('metalPainted', g[0], y, g[2], [[0.13, 0], [0.13, 0.55], [0.3, 0.6], [0.26, 0.78], [0, 0.88]], 8, { tint: rgb(0xc4c8c9), grime: 0.5 }); } const run = [0.06, 0.94].map((k) => at(long, L * k, y + 0.22, -deep * 0.62)); if (run.every((g) => solid(g[0], g[2]))) for (const d of [0, 0.16]) b.tube('metalPainted', run.map((g) => [g[0] + long.nx * d, g[1], g[2] + long.nz * d] as const), 0.05, 5, { tint: rgb(d ? 0xb7bcbd : 0xa9674a), grime: 0.5 }); });
}
