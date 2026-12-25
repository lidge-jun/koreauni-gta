/** Poles, cables, lamps, trees, bus stops and surveyed street items of one chunk. */
import { at, parseHex, rgb, seeded, standFrame } from '../core/geo.ts';
import type { Rand, V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import { DRIVE, inside, KERB_HEIGHT, segDist } from '../core/data.ts';
import { chunkOf } from '../../contracts/world.ts';
import type { RoadInfo } from '../../contracts/world.ts';
import { yawOf } from '../../contracts/math.ts';
import { glow, handbill, lamp, SIGN } from '../buildings/parts.ts';
import type { Out } from '../buildings/parts.ts';
import { drape } from '../ground/mesh.ts';
import { onSteps } from '../ground/markings.ts';
import { along, groundY, onCampus } from './ground.ts';
import { campusLamps, polesOf } from './lanterns.ts';
import type { Pole } from './lanterns.ts';
import { BED_DEPTH, BED_GAP, bedsOf, furnitureOf, signalsOf } from './furniture.ts';
import { bollard, busStop, drawPiece, drawSignal, flowerBed, lampBanner, litterBin } from './shapes.ts';
import { driftsOf, isLampPlace, lined, ROW, rowFree, shrubsOf, treesOf } from './plants.ts';
import { streetItem } from '../shops/outside.ts';
import type { FrontItem, StreetItem } from '../shops/record.ts';

export type ProtoName = 'lampPost' | 'treeA' | 'treeB' | 'treeC' | 'treeBare' | 'pine' | 'shrub' | 'leaves' | 'acWall' | 'acRoof' | 'acTall';
/** x, y, z, yaw, scale, tint seed */
export type Placement = readonly [number, number, number, number, number, number];
export type Placements = Partial<Record<ProtoName, Placement[]>>;

export { campusLamps, onCampus, polesOf };
/** Black post with two six-sided lanterns on curved arms, as on the campus roads. */
export function buildCampusLamp(o: Out, p: Pole): void {
  const { b } = o, g = { x: p.x, y: p.y, z: p.z, nx: p.dx, nz: p.dz, rx: p.dz, rz: -p.dx }, M = 'metalPainted', t = { tint: rgb(0x2b3130), grime: 0.3 }, near = o.near, n = near ? 12 : 5; b.groundY = p.y;
  b.lathe(M, p.x, p.y, p.z, near ? [[0.15, -0.3], [0.15, 0.06], [0.11, 0.14], [0.1, 0.95], [0.12, 0.98], [0.12, 1.05], [0.075, 1.14], [0.062, 3.95], [0.085, 3.98], [0.085, 4.42], [0.045, 4.5], [0.03, 4.62], [0, 4.66]] : [[0.12, -0.3], [0.1, 1.05], [0.065, 1.14], [0.065, 4.45], [0, 4.6]], n, t);
  for (const e of [1, -1]) {
    const [x, , z] = at(g, 0.46 * e, 0, 0); b.tube(M, near ? [at(g, 0.06 * e, 4.02, 0), at(g, 0.24 * e, 4.06, 0), at(g, 0.4 * e, 4.2, 0), at(g, 0.46 * e, 4.42, 0)] : [at(g, 0.05 * e, 4.05, 0), at(g, 0.46 * e, 4.42, 0)], 0.022, near ? 6 : 3, t);
    b.lathe(M, x, p.y, z, near ? [[0, 4.3], [0.025, 4.34], [0.03, 4.42], [0.085, 4.5], [0.1, 4.56]] : [[0.03, 4.42], [0.1, 4.56]], 6, t);
    b.lathe(SIGN, x, p.y, z, [[0.092, 4.56], [0.165, 4.93]], 6, glow(o, rgb(0xffe2b4), 1));
    b.lathe(M, x, p.y, z, near ? [[0.165, 4.92], [0.205, 4.93], [0.2, 4.96], [0.075, 5.07], [0.03, 5.1], [0.018, 5.18], [0, 5.24]] : [[0.205, 4.93], [0.03, 5.1], [0, 5.24]], 6, t);
    if (near) b.fine(() => { for (let i = 0; i < 6; i++) { const q = i / 6 * Math.PI * 2, c = Math.cos(q), s = Math.sin(q); b.tube(M, [[x + c * 0.095, p.y + 4.55, z + s * 0.095], [x + c * 0.169, p.y + 4.94, z + s * 0.169]], 0.009, 4, t); } });
  }
  const seed = seeded('lamp ' + Math.round(p.x) + ' ' + Math.round(p.z))(); if (seed < 0.62) lampBanner(o, g, seed / 0.62);
  b.lamps.push(lamp(at(g, 0, 4.75, 0.2), 0xffd6a0, 50, 17, 'street'));
}
/** dx, dz point from the pole towards the street. */
export function buildPole(ix: CityIndex, o: Out, p: Pole, r: Rand): void {
  const { b } = o, g = { x: p.x, y: p.y, z: p.z, nx: p.dx, nz: p.dz, rx: p.dz, rz: -p.dx }, C = 'concrete', M = 'metalPainted', t = { tint: rgb(0xd0cbc0), grime: 0.45 }, near = o.near; b.groundY = p.y;
  b.tube(C, [[p.x, p.y - 0.4, p.z], [p.x, p.y + p.height * 0.5, p.z], [p.x, p.y + p.height, p.z]], [0.19, 0.155, 0.12], near ? 10 : 6, t, true);
  const arm = { tint: rgb(0x7d8284), grime: 0.6 }, H = p.height; b.box(M, g, -0.95, 0.95, H - 0.55, H - 0.47, 0.1, 0.18, arm); b.box(M, g, -0.7, 0.7, H - 1.25, H - 1.18, 0.1, 0.17, arm);
  if (near) b.fine(() => { for (const [y, us] of [[H - 0.47, [-0.85, -0.3, 0.3, 0.85]], [H - 1.18, [-0.6, 0.6]]] as const) for (const u of us) { const [x, , z] = at(g, u, 0, 0.14); b.lathe('plaster', x, p.y + y, z, [[0.02, 0], [0.05, 0.03], [0.035, 0.07], [0.055, 0.1], [0.02, 0.16]], 8, { tint: rgb(0xe9e6df), grime: 0.2 }); } });
  if (p.transformer) for (const u of [-0.42, 0.42]) { const [x, , z] = at(g, u, 0, 0.36); b.lathe(M, x, p.y + H - 2.65, z, [[0, 0], [0.24, 0.02], [0.26, 0.1], [0.26, 0.85], [0.2, 0.92], [0.08, 0.95], [0.05, 1.12], [0, 1.12]], near ? 12 : 7, { tint: rgb(0xa9b0b0), grime: 0.5 }); b.box(M, g, u - 0.06, u + 0.06, H - 2.3, H - 2.2, 0.1, 0.3, arm); }
  if (!near) return;
  // Warning wrap, notice boxes, steps, meters, loose coils and pasted notices.
  const [cx, cz] = [p.x, p.z]; for (let i = 0; i < 7; i++) { const y = p.y + 0.35 + i * 0.15; b.tube('metalPainted', [[cx, y, cz], [cx, y + 0.15, cz]], 0.194, 10, { tint: rgb(i % 2 ? 0x1c1c1b : 0xe8b81c), grime: 0.5 }); }
  b.fine(() => { for (let i = 0; i < 9; i++) { const y = 2.1 + i * 0.42, u = i % 2 ? 0.15 : -0.15; b.tube(M, [at(g, u, y, 0), at(g, u * 2.1, y, 0)], 0.011, 5, arm); } });
  b.box(M, g, -0.17, 0.17, 2.6, 3.15, 0.14, 0.34, { tint: rgb(0xc9ccc8), grime: 0.4 }); b.box(M, g, -0.12, 0.13, 3.7, 3.95, 0.13, 0.3, { tint: rgb(0x2b2d2f) }); b.tube('plaster', [at(g, 0.13, 0.2, 0.13), at(g, 0.13, 2.6, 0.13)], 0.03, 7, { tint: rgb(0x6d7072), grime: 0.5 });
  const coil = (y: number, R: number): void => b.fine(() => { for (let k = 0; k < 4; k++) b.tube(M, Array.from({ length: 17 }, (_, i): V3 => at(g, 0.2 + Math.cos(i / 16 * 6.283) * (R + k * 0.012), y + Math.sin(i / 16 * 6.283) * (R * 0.8 + k * 0.01), 0.16 + k * 0.015)), 0.008, 3, { tint: rgb(0x1b1c1d) }); }); coil(H - 3.4, 0.2); if (r.chance(0.6)) coil(H - 4, 0.15);
  b.fine(() => { for (let i = 0; i < 6; i++) { const a = r() * 6.28, y = r.range(1.15, 1.9), f = { x: p.x + Math.cos(a) * 0.196, y: p.y + y, z: p.z + Math.sin(a) * 0.196, nx: Math.cos(a), nz: Math.sin(a), rx: Math.sin(a), rz: -Math.cos(a) }, W = r.range(0.14, 0.2), uv = handbill(o, r); b.quad(SIGN, at(f, -W / 2, 0, 0.003), at(f, W / 2, 0, 0.003), at(f, W / 2, W * 1.4, 0.005), at(f, -W / 2, W * 1.4, 0.005), { uv, grime: 0.4 }); } });
  if (p.lit) { b.tube(M, [at(g, 0, 5.6, 0.12), at(g, 0, 6, 0.6), at(g, 0, 6.05, 1.35)], 0.028, 7, arm); b.box(M, g, -0.11, 0.11, 6, 6.09, 1.1, 1.65, { tint: rgb(0x8d9294) }, 'b'); b.box(SIGN, g, -0.09, 0.09, 5.985, 6, 1.14, 1.6, glow(o, rgb(0xffd49a), 1), 't'); b.lamps.push(lamp(at(g, 0, 5.8, 1.4), 0xffc680, 55, 16, 'street')); }
}
/** Bundle between two poles: a few power lines on top, thick communication bundle below. */
export function buildSpan(o: Out, a: Pole, c: Pole, r: Rand): void {
  const { b } = o, L = Math.hypot(c.x - a.x, c.z - a.z); if (L > 46 || L < 3) return;
  const line = (ua: number, ha: number, uc: number, hc: number, sag: number, R: number): void => { const n = o.near ? 9 : 5, A: V3 = [a.x + a.dz * ua + a.dx * 0.15, a.y + ha, a.z - a.dx * ua + a.dz * 0.15], C: V3 = [c.x + c.dz * uc + c.dx * 0.15, c.y + hc, c.z - c.dx * uc + c.dz * 0.15]; b.tube('metalPainted', Array.from({ length: n + 1 }, (_, i): V3 => { const t = i / n; return [A[0] + (C[0] - A[0]) * t, A[1] + (C[1] - A[1]) * t - sag * 4 * t * (1 - t), A[2] + (C[2] - A[2]) * t]; }), R, b.detail || R > 0.025 ? 4 : 3, { tint: rgb(0x191a1b), grime: 0.1 }); };
  b.plain(() => {
  const same = a.dx * c.dx + a.dz * c.dz > 0 ? 1 : -1; for (const u of [-0.85, -0.3, 0.3, 0.85]) line(u, a.height - 0.32, u * same, c.height - 0.32, L * 0.014, 0.011); for (const u of [-0.6, 0.6]) line(u, a.height - 1.03, u * same, c.height - 1.03, L * 0.018, 0.012);
  if (a.bundle && c.bundle) { for (let i = 0; i < (o.near ? 11 : 2); i++) { const add = (): void => line(r.range(-0.12, 0.12), 5.5 - i * 0.045 + r.range(-0.04, 0.04), r.range(-0.12, 0.12), 5.5 - i * 0.045, L * r.range(0.008, 0.022), r.pick([0.012, 0.018, 0.03, 0.042])); if (i < 4) add(); else b.fine(add); } if (o.near) for (const t of [0.12, 0.85]) { const x = a.x + (c.x - a.x) * t, y = a.y + (c.y - a.y) * t + 5.2 - L * 0.03, z = a.z + (c.z - a.z) * t, h = Math.hypot(c.x - a.x, c.z - a.z), g = { x, y, z, rx: (c.x - a.x) / h, rz: (c.z - a.z) / h, nx: -(c.z - a.z) / h, nz: (c.x - a.x) / h }; b.box('metalPainted', g, -0.24, 0.24, -0.1, 0.1, -0.09, 0.09, { tint: rgb(0x1d1e1f), grime: 0.2 }); for (let k = 0; k < 4; k++) b.fine(() => b.tube('metalPainted', Array.from({ length: 13 }, (_, i): V3 => { const q = i / 12 * Math.PI * 2; return at(g, 0.55 + Math.cos(q) * (0.2 + k * 0.015), -0.12 + Math.sin(q) * (0.14 + k * 0.012), 0.03 * k); }), 0.008, 3, { tint: rgb(0x1a1b1c) })); } }
  if (o.near) for (let i = 0; i < 7; i++) { const add = (): void => line(r.range(-0.1, 0.1), a.height - 3 - i * 0.07, r.range(-0.1, 0.1), c.height - 3 - r() * 0.4, L * r.range(0.018, 0.034), i < 2 ? 0.024 : r.pick([0.009, 0.014, 0.024])); if (i < 2) add(); else b.fine(add); } else line(0, a.height - 3.2, 0, c.height - 3.2, L * 0.025, 0.035);
  });
}
/** Wires from a pole to the nearest walls. */
export function buildDrops(ix: CityIndex, o: Out, p: Pole, r: Rand): void {
  const list = ix.footprints.in(p.x - 11, p.z - 11, p.x + 11, p.z + 11), done: number[] = [];
  for (const f of list) { if (done.length > 4) break; let best = 12, q: V3 | null = null; for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) { const [ax, az] = f.ring[j], [bx, bz] = f.ring[i], t = r.range(0.2, 0.8), x = ax + (bx - ax) * t, z = az + (bz - az) * t, d = Math.hypot(x - p.x, z - p.z); if (d < best) { best = d; q = [x, Math.min(f.info.roofY - 0.3, p.y + r.range(4.2, 5.6)), z]; } } if (!q || best < 0.6) continue; done.push(best); const A: V3 = [p.x, p.y + p.height - 3.3, p.z], n = 8; for (let k = 0; k < 2; k++) o.b.fine(() => o.b.tube('metalPainted', Array.from({ length: n + 1 }, (_, i): V3 => { const t = i / n; return [A[0] + (q[0] - A[0]) * t, A[1] - k * 0.12 + (q[1] - A[1]) * t - (0.25 + k * 0.2) * 4 * t * (1 - t), A[2] + (q[2] - A[2]) * t]; }), 0.009, 3, { tint: rgb(0x191a1b) })); }
}

export function buildStreet(ix: CityIndex, key: string, o: Out): Placements {
  const out = o.props, { roads, points } = ix.data, here = (x: number, z: number): boolean => chunkOf(x, z) === key, add = (n: ProtoName, p: Placement): void => { (out[n] ??= []).push(p); };
  const y = (x: number, z: number): number => groundY(ix, x, z), free = (x: number, z: number, m: number): boolean => { for (const f of ix.footprints.in(x - m, z - m, x + m, z + m)) { if (inside(x, z, f.ring)) return false; for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) if (segDist(x, z, f.ring[j][0], f.ring[j][1], f.ring[i][0], f.ring[i][1]) < m) return false; } return true; };
  for (const r of roads) {
    const poles = polesOf(ix, r); poles.forEach((p, i) => { if (!here(p.x, p.z)) return; const q = seeded(`${r.id} ${i}`); buildPole(ix, o, p, q); if (poles[i + 1]) buildSpan(o, p, poles[i + 1], q); if (o.near) buildDrops(ix, o, p, q); });
    if (!lined(r)) continue;
    along(r.points, 0, ROW, (x0, z0, dx, dz, k) => { for (const e of [1, -1]) {
      const off = r.width / 2 + 0.75, x = x0 - dz * e * off, z = z0 + dx * e * off; if (!isLampPlace(k, e) || !here(x, z) || !rowFree(ix, x, z) || onSteps(ix, x, z, 0.4)) continue;
      add('lampPost', [x, y(x, z), z, yawOf(dz * e, -dx * e), 1, 0]); o.b.lamps.push(lamp([x + dz * e * 1.9, y(x, z) + 7.6, z - dx * e * 1.9], 0xffcf94, 130, 26, 'street'));
    } });
  }
  // Trees come from one list that the ground reads as well.
  for (const t of treesOf(ix, key)) { const Y = y(t.x, t.z); add(t.name, [t.x, Y, t.z, t.yaw, t.scale, t.seed]); if (t.pit && o.near) treePit(ix, o, t.x, t.z, Y); }
  if (o.near) { for (const p of driftsOf(ix, key)) add('leaves', p); } for (const p of shrubsOf(ix, key)) add('shrub', p);
  for (const p of campusLamps(ix)) if (here(p.x, p.z)) buildCampusLamp(o, p);
  for (const p of points) {
    const { x, z } = p.position; if (!here(x, z)) continue;
    if (p.kind === 'street_lamp' && !onSteps(ix, x, z, 0.4)) { add('lampPost', [x, y(x, z), z, 0, 1, 0]); o.b.lamps.push(lamp([x, y(x, z) + 7.6, z - 1.9], 0xffcf94, 130, 26, 'street')); }
    if (p.kind === 'bus_stop' || p.kind === 'crossing') {
      let best: { d: number; x: number; z: number; dx: number; dz: number; half: number; walk: number } | null = null; for (const s of ix.drive.in(x - 12, z - 12, x + 12, z + 12)) { if (s.half < 3.4) continue; const ex = s.bx - s.ax, ez = s.bz - s.az, q = ex * ex + ez * ez; if (q < 0.01) continue; const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / q)), cx = s.ax + ex * t, cz = s.az + ez * t, d = Math.hypot(x - cx, z - cz) - s.half; if (!best || d < best.d) best = { d, x: cx, z: cz, dx: ex / Math.sqrt(q), dz: ez / Math.sqrt(q), half: s.half, walk: s.walk }; }
      if (!best || !best.walk) continue;
      if (p.kind === 'bus_stop') { const e = -(x - best.x) * best.dz + (z - best.z) * best.dx >= 0 ? 1 : -1, nx = -best.dz * e, nz = best.dx * e, off = best.half + 1.7, px = best.x + nx * off, pz = best.z + nz * off; if (free(px, pz, 1)) { o.b.groundY = y(px, pz); busStop(o, standFrame(px, y(px, pz), pz, yawOf(-nx, -nz)), '버스정류장'); const qx = px + best.dx * 2.8, qz = pz + best.dz * 2.8; if (free(qx, qz, 0.4) && !onSteps(ix, qx, qz, 0.4)) litterBin(o, standFrame(qx, y(qx, qz), qz, yawOf(-nx, -nz))); } }
      else if (o.near) for (const e of [1, -1]) for (const s of [-1.3, 0, 1.3]) { const px = best.x - best.dz * e * (best.half + 0.45) + best.dx * s, pz = best.z + best.dx * e * (best.half + 0.45) + best.dz * s; if (ix.roadEdge(px, pz) > 0.3 && !onSteps(ix, px, pz, 0.4)) { o.b.groundY = y(px, pz); bollard(o, px, y(px, pz), pz); } }
    }
  }
  for (const f of ix.data.shopFiles) surveyed(ix, f.items, o, here, add);
  for (const p of furnitureOf(ix, key)) drawPiece(ix, o, p, y(p.x, p.z)); for (const p of signalsOf(ix, key)) drawSignal(o, p, y(p.x, p.z));
  for (const d of bedsOf(ix, key)) { flowerBed(o, d.f, d.u0, d.u1, d.low, d.top, BED_GAP, BED_DEPTH); for (let i = 0; i < 4; i++) { const [px, , pz] = at(d.f, d.u0 + 0.42 + i * 0.72, 0, BED_GAP + 0.5); add('shrub', [px, d.top - 0.14, pz, (d.seed * 6 + i * 1.7) % 6.28, 0.72 + ((d.seed * 9 + i * 0.31) % 1) * 0.2, (d.seed + (i % 2) * 0.35) % 1]); } }
  return out;
}
function surveyed(ix: CityIndex, items: readonly StreetItem[], o: Out, here: (x: number, z: number) => boolean, add: (n: ProtoName, p: Placement) => void): void {
  const { b } = o, y = (x: number, z: number): number => ix.height(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0), poles: Pole[] = [];
  const street = (x: number, z: number): { dx: number; dz: number; tx: number; tz: number } => { let best = 99, r = { dx: 0, dz: 1, tx: 1, tz: 0 }; for (const s of ix.drive.in(x - 12, z - 12, x + 12, z + 12)) { const ex = s.bx - s.ax, ez = s.bz - s.az, q = ex * ex + ez * ez; if (q < 0.01) continue; const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / q)), vx = s.ax + ex * t - x, vz = s.az + ez * t - z, d = Math.hypot(vx, vz), l = Math.sqrt(q); if (d < best && d > 0.05) { best = d; r = { dx: vx / d, dz: vz / d, tx: ex / l, tz: ez / l }; } } return r; };
  items.forEach((q, i) => {
    const r = seeded(`item ${q.kind} ${q.x} ${q.z}`);
    if (q.kind === 'pole') { const d = street(q.x, q.z); poles.push({ x: q.x, y: y(q.x, q.z), z: q.z, dx: d.dx, dz: d.dz, height: q.height ?? 9.5, transformer: q.transformer ?? false, lit: true, bundle: true }); return; }
    if (!here(q.x, q.z)) return; const Y = y(q.x, q.z);
    switch (q.kind) {
      case 'tree': break; // see plants.ts
      case 'lampPost': { const d = street(q.x, q.z); add('lampPost', [q.x, Y, q.z, yawOf(d.dx, d.dz), 0.8, 0]); break; }
      case 'cctv': { const d = street(q.x, q.z), g = { x: q.x, y: Y, z: q.z, nx: d.dx, nz: d.dz, rx: d.dz, rz: -d.dx }, t = { tint: rgb(0x4b4a46), grime: 0.4 }; b.box('metalPainted', g, -0.11, 0.11, -0.1, 5.2, -0.11, 0.11, t); b.box('metalPainted', g, -0.08, 0.08, 5, 5.2, 0.1, 2.6, t); if (o.near) { b.box('metalPainted', g, -0.06, 0.06, 4.8, 4.98, 1.6, 1.95, { tint: rgb(0xe9e8e4) }); b.box('metalPainted', g, -0.17, 0.17, 1.5, 2.1, 0.11, 0.2, { tint: rgb(0xd3d3cc), grime: 0.5 }); b.face(SIGN, g, -0.15, 2.2, 0.15, 2.6, 0.115, { uv: o.sheet.add({ kind: 'poster', style: 'notice', title: 'CCTV', colour: '#1d5fa8', seed: 3 }, 0.3, 0.4, 1.4), grime: 0.3 }); } break; }
      case 'streetBanner': banner(o, q, Y); break;
      case 'roadArrow': { const d = street(q.x, q.z), s = q.yaw ? -1 : 1, dx = d.tx * s, dz = d.tz * s, P = (u: number, w: number): [number, number] => [q.x + dx * u - dz * w, q.z + dz * u + dx * w], w = rgb(0xe9e8e2); drape(ix, b, 'asphaltMarked', [P(-2.4, -0.1), P(0.6, -0.1), P(0.6, 0.1), P(-2.4, 0.1)], 0.014, w, undefined, { grime: 0.5 }); drape(ix, b, 'asphaltMarked', [P(0.6, -0.42), P(2.6, 0), P(0.6, 0.42)], 0.014, w, undefined, { grime: 0.5 }); break; }
      case 'roadPatch': { const x2 = q.x2 ?? q.x, z2 = q.z2 ?? q.z, l = Math.hypot(x2 - q.x, z2 - q.z) || 1, nx = -(z2 - q.z) / l * (q.width ?? 4) / 2, nz = (x2 - q.x) / l * (q.width ?? 4) / 2; drape(ix, b, 'asphaltMarked', [[q.x + nx, q.z + nz], [x2 + nx, z2 + nz], [x2 - nx, z2 - nz], [q.x - nx, q.z - nz]], 0.007, rgb(parseHex(q.colour ?? '#7fb9ac')), undefined, { grime: 0.5 }); break; }
      case 'roadText': { const d = street(q.x, q.z), s = q.yaw ? -1 : 1, dx = d.tx * s, dz = d.tz * s, W = q.width ?? 2.4, H = q.height ?? 2.6, uv = o.sheet.add({ kind: 'paint', text: q.text ?? '', colour: q.colour ?? '#e9e8e2' }, W, H, 0.7), P = (u: number, w: number): [number, number] => [q.x + dx * u - dz * w, q.z + dz * u + dx * w]; drape(ix, b, SIGN, [P(-H / 2, -W / 2), P(H / 2, -W / 2), P(H / 2, W / 2), P(-H / 2, W / 2)], 0.014, rgb(0xffffff), (x, z) => { const ex = x - q.x, ez = z - q.z, u = (ex * dx + ez * dz) / H + 0.5, w = (-ex * dz + ez * dx) / W + 0.5; return [uv[0] + (uv[2] - uv[0]) * w, uv[1] + (uv[3] - uv[1]) * u]; }, { grime: 0.4 }); break; }
      case 'wall': { const x2 = q.x2 ?? q.x, z2 = q.z2 ?? q.z, l = Math.hypot(x2 - q.x, z2 - q.z); if (l < 0.1) break; const n = Math.max(1, Math.ceil(l / 2)); for (let k = 0; k < n; k++) { const ax = q.x + (x2 - q.x) * k / n, az = q.z + (z2 - q.z) * k / n, bx = q.x + (x2 - q.x) * (k + 1) / n, bz = q.z + (z2 - q.z) * (k + 1) / n, low = Math.min(ix.height(ax, az), ix.height(bx, bz)), g = { x: ax, y: low, z: az, rx: (bx - ax) / (l / n), rz: (bz - az) / (l / n), nx: -(bz - az) / (l / n), nz: (bx - ax) / (l / n) }; b.groundY = low; b.box('concrete', g, 0, l / n, -0.4, q.height ?? 1, -0.09, 0.09, { tint: rgb(parseHex(q.colour ?? '#d8d3c8')), streak: [0.2, 0.9] }, 'lr'); } break; }
      default: { const d = street(q.x, q.z), yaw = yawOf(d.dx, d.dz) + (q.yaw ?? 0); if (o.near) streetItem(o, standFrame(q.x, Y, q.z, yaw), { kind: q.kind as FrontItem['kind'], flag: q.flag, u: 0, out: 0, colour: q.colour, text: q.text }, r); }
    }
    void i;
  });
  poles.forEach((p, i) => { if (!here(p.x, p.z)) return; const r = seeded(`survey pole ${p.x}`); buildPole(ix, o, p, r); if (o.near) buildDrops(ix, o, p, r); const next = poles.slice(i + 1).filter((q) => p.dx * q.dx + p.dz * q.dz > 0.5).sort((q, s) => Math.hypot(q.x - p.x, q.z - p.z) - Math.hypot(s.x - p.x, s.z - p.z))[0]; if (next) buildSpan(o, p, next, r); });
}
function treePit(ix: CityIndex, o: Out, x: number, z: number, y: number): void {
  const { b } = o, g = standFrame(x, y, z, 0); b.box('dirt', g, -0.5, 0.5, -0.05, 0.012, -0.5, 0.5, { grime: 0.6 }, 'b'); for (const [a, c, d, e] of [[-0.6, 0.6, 0.5, 0.6], [-0.6, 0.6, -0.6, -0.5], [-0.6, -0.5, -0.5, 0.5], [0.5, 0.6, -0.5, 0.5]]) b.box('granite', g, a, c, -0.05, 0.025, d, e, { tint: rgb(0xbdb7ab), grime: 0.7 }, 'b'); void ix;
}
/** Cloth banner hung across the street between two points. */
function banner(o: Out, q: StreetItem, base: number): void {
  const { b } = o, x2 = q.x2!, z2 = q.z2!, h = q.height ?? 5.2, L = Math.hypot(x2 - q.x, z2 - q.z), H = 0.9, n = o.near ? 18 : 4, dx = (x2 - q.x) / L, dz = (z2 - q.z) / L , uv = o.sheet.add({ kind: 'poster', style: 'banner', title: q.text ?? '', colour: q.colour ?? '#c8281e', seed: 1 }, L * 0.84, H, 0.8); const P = (t: number, v: number): V3 => { const sag = 0.35 * 4 * t * (1 - t), wave = Math.sin(t * 17 + v * 2) * 0.05 + Math.sin(t * 41) * 0.015; return [q.x + (x2 - q.x) * t - dz * wave, base + h + v * H - sag, q.z + (z2 - q.z) * t + dx * wave]; };
  for (let i = 0; i < n; i++) { const a = i / n, c = (i + 1) / n, A = 0.08 + a * 0.84, C = 0.08 + c * 0.84, ua = uv[0] + (uv[2] - uv[0]) * a, uc = uv[0] + (uv[2] - uv[0]) * c; b.quad(SIGN, P(A, 0), P(C, 0), P(C, 1), P(A, 1), { uv: [ua, uv[1], uc, uv[3]], grime: 0.1 }); const va = uv[2] - (uv[2] - uv[0]) * c, vc = uv[2] - (uv[2] - uv[0]) * a; const back = (p: V3): V3 => [p[0] + dz * 0.006, p[1], p[2] - dx * 0.006]; b.quad(SIGN, back(P(C, 0)), back(P(A, 0)), back(P(A, 1)), back(P(C, 1)), { uv: [va, uv[1], vc, uv[3]], grime: 0.15 }); }
  for (const [t0, t1] of [[0, 0.08], [0.92, 1]]) for (const v of [0, 1]) b.tube('plaster', [P(t0, v), P(t1, v)], 0.006, 4, { tint: rgb(0xe8e6df) }); for (const t of [0.08, 0.92]) b.tube('wood', [P(t, -0.03), P(t, 1.03)], 0.015, 6, { tint: rgb(0xd2b58a) });
}
