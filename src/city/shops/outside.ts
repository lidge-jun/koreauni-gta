/** Things standing on the pavement in front of a shop. */
import { at, parseHex, rgb, seeded, shiftFrame, turnFrame } from '../core/geo.ts';
import type { Frame, Rand, Rgb, V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import { KERB_HEIGHT } from '../core/data.ts';
import { CLEAR, glow, loft, SIGN } from '../buildings/parts.ts';
import type { Out } from '../buildings/parts.ts';
import type { FrontItem } from './record.ts';
import type { PlacedShop } from './front.ts';
import { greenery, machine } from './interior.ts';

export function putOutside(ix: CityIndex, o: Out, f: Frame, s: PlacedShop, pavement: number, r: Rand): void {
  o.b.groundY = pavement;
  for (const q of s.outside) { const [x, , z] = at(f, s.u0 + q.u, 0, q.out), y = ix.height(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0); streetItem(o, turnFrame({ ...f, x, y, z }, q.yaw ?? 0), q, r); }
  if (s.floor === 0 && s.front) terrace(ix, o, f, s, r);
}
/** Width that always stays open for people walking past, metres. */
const PASSAGE = 1.7;
/** From the middle of a table to the back of its chairs, metres. */
const SPREAD = 0.9;
/** A surveyed tree or pole that would narrow the passage around a table. */
const posts = (ix: CityIndex, x: number, z: number): boolean => ix.data.shopFiles.some((q) => q.items.some((i) => (i.kind === 'tree' || i.kind === 'pole' || i.kind === 'lampPost' || i.kind === 'cctv') && Math.hypot(i.x - x, i.z - z) < SPREAD + PASSAGE + 0.3));
interface Stretch { u0: number; u1: number }
/** Bays along the front in metres from its left end. */
const baysOf = (s: PlacedShop): (Stretch & { kind: string })[] => { let u = 0; return s.front!.bays.map((b) => { const q = { u0: u, u1: u + b.width, kind: b.kind }; u += b.width; return q; }); };
/** Free pavement straight in front of a point of the wall: to the kerb or the next house. */
function pavementAt(ix: CityIndex, f: Frame, u: number, most: number): number { const [x, , z] = at(f, u, 0, 0); let d = Math.min(most, ix.clearance(x + f.nx * 0.12, z + f.nz * 0.12, f.nx, f.nz, most)); for (let w = 0.4; w < d; w += 0.2) if (ix.roadEdge(x + f.nx * w, z + f.nz * w) < 0.12) { d = w; break; } return d; }
/** Tables under a parasol before cafes and pubs, and what restaurants and small shops pile up beside the door. Doors, stairs and a passage stay free. */
function terrace(ix: CityIndex, o: Out, f: Frame, s: PlacedShop, r: Rand): void {
  const kind = s.interior?.kind; if (!kind || kind === 'dark') return; const bays = baysOf(s), shut = bays.filter((q) => q.kind !== 'window' && q.kind !== 'wall').map((q) => ({ u0: q.u0 - 0.35, u1: q.u1 + 0.35 })), q = seeded('terrace ' + s.id);
  const taken: Stretch[] = [...shut, ...s.outside.map((i) => ({ u0: i.u - 0.45, u1: i.u + 0.45 }))], open = (u0: number, u1: number): boolean => u0 > 0.05 && u1 < s.width - 0.05 && !taken.some((t) => t.u0 < u1 && t.u1 > u0);
  const stand = (u: number, w: number): Frame => { const [x, , z] = at(f, s.u0 + u, 0, w); return { ...f, x, y: ix.height(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0), z }; };
  if (['cafe', 'bar', 'fastfood', 'convenience'].includes(kind) && q.chance(kind === 'cafe' ? 0.85 : 0.5)) for (let u = 1; u < s.width - 0.9; u += 0.5) {
    if (!open(u - 0.9, u + 0.9)) continue; const deep = Math.min(...[-0.9, 0, 0.9].map((d) => pavementAt(ix, f, s.u0 + u + d, 6))), out = 1.05, [tx, , tz] = at(f, s.u0 + u, 0, out); if (deep < out + SPREAD + PASSAGE || ix.roadEdge(tx, tz) < SPREAD + PASSAGE || posts(ix, tx, tz)) continue;
    parasolTable(o, stand(u, out), kind === 'convenience' || q.chance(0.35), rgb(q.pick(kind === 'cafe' ? [0xe9e2d0, 0x2f4a3c, 0x7a2430] : [0x2a5f9e, 0xc23b2c, 0x2f7a4a])), q); taken.push({ u0: u - 1, u1: u + 1 }); u += 1.6;
  }
  const goods: (FrontItem['kind'] | 'boxes')[] = kind === 'restaurant' || kind === 'bar' || kind === 'convenience' ? ['crates', 'boxes'] : kind === 'fastfood' ? ['boxes'] : ['plant', 'plant'];
  for (const g of goods) { if (!q.chance(0.55)) continue; const half = g === 'plant' ? 0.25 : 0.5, u = [half + 0.1, s.width - half - 0.1, s.width / 2].find((c) => open(c - half, c + half)); if (u === undefined || pavementAt(ix, f, s.u0 + u, 4) < 0.7 + PASSAGE) continue; taken.push({ u0: u - half, u1: u + half }); if (g === 'boxes') deliveryBoxes(o, stand(u, 0.34), q); else streetItem(o, stand(u, 0.34), { kind: g, flag: 'assumed', u: 0, out: 0 }, q); }
}
/** Round table with four chairs below a parasol. plastic: the kind convenience stores put out. */
function parasolTable(o: Out, g: Frame, plastic: boolean, cloth: Rgb, r: Rand): void {
  const { b } = o, M = 'metalPainted', n = 8, P = (a: number, q: number, v: number): V3 => at(g, Math.cos(a) * q, v, Math.sin(a) * q), pole = { tint: rgb(0xdadcd8), grime: 0.25 }, R = 1.05, pale: Rgb = [Math.min(1, cloth[0] * 0.4 + 0.5), Math.min(1, cloth[1] * 0.4 + 0.48), Math.min(1, cloth[2] * 0.4 + 0.44)], phase = r() * 0.8;
  b.tube(M, [at(g, 0, 0, 0), at(g, 0, 2.42, 0)], 0.022, o.near ? 6 : 3, pole);
  for (let i = 0; i < n; i++) { const a0 = phase + i / n * 6.2832, a1 = phase + (i + 1) / n * 6.2832, t = { tint: i % 2 ? cloth : pale, grime: 0.15 }; b.quad('cloth', P(a1, R, 1.98), P(a0, R, 1.98), P(a0, 0.03, 2.4), P(a1, 0.03, 2.4), t); b.quad('cloth', P(a0, R, 1.98), P(a1, R, 1.98), P(a1, 0.03, 2.39), P(a0, 0.03, 2.39), { tint: [t.tint[0] * 0.55, t.tint[1] * 0.55, t.tint[2] * 0.55], grime: 0.1 }); b.quad('cloth', P(a1, R, 1.84), P(a0, R, 1.84), P(a0, R, 1.98), P(a1, R, 1.98), t); b.quad('cloth', P(a0, R, 1.84), P(a1, R, 1.84), P(a1, R, 1.98), P(a0, R, 1.98), t); }
  if (!o.near) return; const top = { tint: plastic ? rgb(0xf0efe9) : rgb(0x6a4a32), grime: 0.2 }; b.lathe('plaster', g.x, g.y, g.z, [[0.28, 0], [0.3, 0.05], [0.24, 0.09], [0.03, 0.1], [0.03, 0.7], [0.4, 0.71], [0.42, 0.725], [0.4, 0.745], [0, 0.745]], 16, top);
  b.fine(() => { for (let i = 0; i < 4; i++) { const a = phase + i * 1.5708 + 0.4, [x, , z] = P(a, 0.66, 0), h: Frame = { ...g, x, z, nx: Math.cos(a) * g.rx + Math.sin(a) * g.nx, nz: Math.cos(a) * g.rz + Math.sin(a) * g.nz, rx: 0, rz: 0 }; chair(o, { ...h, rx: h.nz, rz: -h.nx }, plastic ? rgb(r.pick([0xf0efe9, 0x2a5f9e, 0xc23b2c])) : rgb(0x2b2c2c)); } for (const q of [0.14, -0.12]) b.lathe('plaster', ...at(g, q, 0.745, q * 0.8), [[0.032, 0], [0.04, 0.1], [0, 0.1]], 9, { tint: rgb(r.pick([0xf4f1ea, 0x5a3a26, 0xd9c7a8])), grime: 0 }); });
}
function chair(o: Out, g: Frame, tint: Rgb): void { const { b } = o, t = { tint, grime: 0.3 }; b.box('plaster', g, -0.2, 0.2, 0.42, 0.45, -0.2, 0.2, t); b.box('plaster', g, -0.19, 0.19, 0.58, 0.84, 0.19, 0.215, t); for (const u of [-0.17, 0.17]) { b.tube('metalPainted', [at(g, u, 0, 0.21), at(g, u, 0.84, 0.21)], 0.012, 5, t); b.tube('metalPainted', [at(g, u, 0, -0.18), at(g, u, 0.43, -0.17)], 0.012, 5, t); } }
/** Insulated delivery boxes and drink cartons beside the door. */
function deliveryBoxes(o: Out, g: Frame, r: Rand): void {
  const { b } = o, colours = [0x1f8f86, 0xd9482c, 0xe0b020, 0x2a5f9e]; for (let i = 0, n = 2 + Math.floor(r() * 2); i < n; i++) { const k = turnFrame(shiftFrame(g, (i % 2) * 0.46 - 0.23, i > 1 ? 0.36 : 0, r.range(-0.03, 0.03)), r.range(-0.12, 0.12)), t = { tint: rgb(r.pick(colours)), grime: 0.35 }; b.box('plaster', k, -0.21, 0.21, 0.01, 0.31, -0.18, 0.18, t, 'b'); b.box('plaster', k, -0.22, 0.22, 0.31, 0.35, -0.19, 0.19, { tint: rgb(0x2a2c2e), grime: 0.3 }, 'b'); b.fine(() => { b.box('metalPainted', k, -0.06, 0.06, 0.2, 0.225, 0.18, 0.2, { tint: rgb(0x1b1c1d) }, 'k'); b.box('plaster', k, -0.16, 0.16, 0.06, 0.16, 0.18, 0.183, { tint: rgb(0xf1efe8), grime: 0.2 }, 'k'); }); }
}
/** Frame: origin on the ground, outward axis towards the street. */
export function streetItem(o: Out, g: Frame, q: FrontItem, r: Rand): void {
  if (q.kind !== 'scooter' && q.kind !== 'aBoard' && q.kind !== 'bannerStand' && q.kind !== 'crates' && q.kind !== 'vending' && q.kind !== 'claw' && !o.b.detail) { o.b.fine(() => streetItem(o, g, q, r)); return; }
  const { b } = o, M = 'metalPainted', col = rgb(q.colour ? parseHex(q.colour) : 0xc0392b), P = (u: number, v: number, w: number): V3 => at(g, u, v, w);
  switch (q.kind) {
    case 'aBoard': {
      const W = 0.56, H = 1.05, wood = { tint: rgb(r.pick([0x9b6c40, 0x2e2d2c, 0xc79a62])), grime: 0.3 };
      for (const k of [1, -1]) { const uv = o.sheet.add({ kind: 'poster', style: k > 0 ? 'menu' : 'price', title: q.text?.slice(0, 8) || '오늘의 메뉴', colour: q.colour ?? '#7d1b1b', seed: 7 }, W, H * 0.9, 1.4), z = (v: number): number => k * (0.24 - v * 0.2), e = k > 0 ? 1 : -1;
        b.quad(SIGN, P(-e * W / 2, 0.1, z(0.1) + k * 0.013), P(e * W / 2, 0.1, z(0.1) + k * 0.013), P(e * W / 2, H - 0.05, z(H) + k * 0.013), P(-e * W / 2, H - 0.05, z(H) + k * 0.013), { uv, glow: 0.02, grime: 0.2 });
        b.fine(() => { const uv = o.sheet.add({ kind: 'poster', style: k > 0 ? 'menu' : 'price', title: q.text?.slice(0, 8) || '오늘의 메뉴', colour: q.colour ?? '#7d1b1b', seed: 7 }, W, H * 0.9, 1.4), w = k * 0.017; b.quad(SIGN, P(-e * W / 2, 0.1, z(0.1) + w), P(e * W / 2, 0.1, z(0.1) + w), P(e * W / 2, H - 0.05, z(H) + w), P(-e * W / 2, H - 0.05, z(H) + w), { uv, glow: 0.02, grime: 0.2 }); });
        for (const u of [-W / 2 - 0.02, W / 2 + 0.02]) b.tube('wood', [P(u, 0, z(0)), P(u, H, z(H))], 0.018, 5, wood); for (const v of [0.08, H - 0.03]) b.tube('wood', [P(-W / 2, v, z(v)), P(W / 2, v, z(v))], 0.016, 4, wood); }
      break;
    }
    case 'bannerStand': {
      const W = 0.6, H = 1.75; b.lathe('plaster', g.x, g.y, g.z, [[0.24, 0], [0.26, 0.05], [0.22, 0.13], [0.06, 0.16]], 14, { tint: rgb(0x2b2d2f), grime: 0.5 }); b.tube(M, [P(0, 0.14, -0.02), P(0, H, -0.02)], 0.012, 6, { tint: rgb(0xb5b8b8) });
      const uv = o.sheet.add({ kind: 'poster', style: r.pick(['flyer', 'menu']), title: q.text?.slice(0, 8) || '행사 중', colour: q.colour ?? '#c2321f', seed: 5 }, W, H - 0.22, 1.2), n = 5;
      for (let i = 0; i < n; i++) { const v0 = 0.22 + (H - 0.22) * i / n, v1 = 0.22 + (H - 0.22) * (i + 1) / n, z = (v: number): number => Math.sin(v * 2.3) * 0.02 + 0.01, t0 = uv[1] + (uv[3] - uv[1]) * i / n, t1 = uv[1] + (uv[3] - uv[1]) * (i + 1) / n; b.quad(SIGN, P(-W / 2, v0, z(v0)), P(W / 2, v0, z(v0)), P(W / 2, v1, z(v1)), P(-W / 2, v1, z(v1)), { uv: [uv[0], t0, uv[2], t1], grime: 0.2 }); b.quad(SIGN, P(W / 2, v0, z(v0) - 0.003), P(-W / 2, v0, z(v0) - 0.003), P(-W / 2, v1, z(v1) - 0.003), P(W / 2, v1, z(v1) - 0.003), { uv: [uv[0], t0, uv[2], t1], grime: 0.2 }); }
      for (const v of [0.22, H]) b.tube(M, [P(-W / 2, v, 0), P(W / 2, v, 0)], 0.008, 5, { tint: rgb(0xb5b8b8) }); break;
    }
    case 'crates': { for (let k = 0; k < 2; k++) for (let i = 0, n = 1 + Math.floor(r() * 3); i < n; i++) crate(o, turnFrame(shiftFrame(g, k * 0.5 - 0.25, i * 0.3, 0), r.range(-0.08, 0.08)), rgb(r.pick([0x1f6b3c, 0x2a5f9e, 0xb8322a, 0xd8a62a])), r, i === n - 1); break; }
    case 'plant': greenery(o, P(0, 0, 0), r.range(0.8, 1.5), r); break;
    case 'scooter': scooter(o, g, col, r); break;
    case 'bin': { const t = { tint: rgb(r.pick([0x3d5a3f, 0x4a4d50, 0x2f4d7a])), grime: 0.7 }; b.lathe('plaster', g.x, g.y, g.z, [[0.2, 0.06], [0.24, 0.1], [0.28, 0.82], [0.3, 0.84], [0.3, 0.9], [0.24, 0.96], [0, 0.99]], 12, t); for (const u of [-0.17, 0.17]) b.tube('plaster', [P(u - 0.03, 0.07, -0.2), P(u + 0.03, 0.07, -0.2)], 0.07, 10, { tint: rgb(0x1f2021) }, true); break; }
    case 'bags': { for (let i = 0; i < 4; i++) bag(o, shiftFrame(g, r.range(-0.45, 0.45), 0, r.range(-0.2, 0.25)), rgb(r.pick([0xe9e6df, 0xf3f1ea, 0xd9e6ee, 0x2a2b2d])), r); break; }
    case 'stool': stool(o, g, rgb(r.pick([0xd8d9d6, 0x2f66b0, 0xc23b2c]))); break;
    case 'table': { const [x, y, z] = P(0, 0, 0); b.lathe('plaster', x, y, z, [[0.24, 0], [0.24, 0.02], [0.03, 0.05], [0.03, 0.7], [0.4, 0.7], [0.42, 0.72], [0.4, 0.745], [0, 0.745]], 20, { tint: rgb(0xf1efe8), grime: 0.2 }); for (const a of [0.4, 2.4, 4.6]) stool(o, shiftFrame(g, Math.cos(a) * 0.72, 0, Math.sin(a) * 0.5), rgb(0xd8d9d6)); break; }
    case 'gasBottles': { for (const u of [-0.2, 0.2]) { const [x, y, z] = P(u, 0, 0); b.lathe(M, x, y, z, [[0.15, 0], [0.17, 0.03], [0.17, 1.02], [0.14, 1.12], [0.05, 1.18], [0.05, 1.24], [0.09, 1.24], [0.09, 1.34], [0, 1.34]], 14, { tint: rgb(0x8f9a94), grime: 0.6 }); } b.tube('plaster', [P(-0.2, 1.3, 0), P(0, 1.5, 0), P(0.2, 1.3, 0)], 0.012, 5, { tint: rgb(0xd77b2a) }); break; }
    case 'cone': { const [x, y, z] = P(0, 0, 0); b.box('plaster', g, -0.18, 0.18, 0, 0.03, -0.18, 0.18, { tint: rgb(0xd2491f), grime: 0.6 }, 'b'); b.lathe('plaster', x, y, z, [[0.14, 0.03], [0.1, 0.28], [0.1, 0.28]], 14, { tint: rgb(0xd2491f) }); b.lathe('plaster', x, y, z, [[0.1, 0.28], [0.07, 0.45]], 14, { tint: rgb(0xf1efe8) }); b.lathe('plaster', x, y, z, [[0.07, 0.45], [0.025, 0.7], [0, 0.7]], 14, { tint: rgb(0xd2491f) }); break; }
    case 'claw': machine(o, shiftFrame(g, -0.34, 0, -0.33), 0, rgb(0xff4fc3), rgb(0x43d9ff), r); break;
    case 'vending': { const t = { tint: col, grime: 0.35 }; b.box(M, g, -0.5, 0.5, 0.05, 1.83, -0.4, 0.36, t, 'b'); b.face(SIGN, g, -0.42, 0.95, 0.3, 1.72, 0.365, glow(o, rgb(0xeef4ff), 0.6)); for (let i = 0; i < 3; i++) for (let k = 0; k < 7; k++) { const [x, y, z] = P(-0.37 + k * 0.1, 1 + i * 0.25, 0.385); b.lathe(M, x, y, z, [[0.032, 0], [0.032, 0.14], [0.022, 0.155]], 8, { tint: rgb(r.pick([0xd8402a, 0x2f7ec2, 0xf1c232, 0x3e9a57, 0xf4f1e8])) }); } b.face(CLEAR, g, -0.42, 0.95, 0.3, 1.72, 0.425, {}); b.box(M, g, -0.35, 0.25, 0.2, 0.42, 0.36, 0.375, { tint: rgb(0x26282a) }, 'k'); break; }
    case 'heater': { b.tube(M, [P(0, 0.4, 0), P(0, 1.95, 0)], 0.03, 8, { tint: rgb(0xc3c7c7) }); const [x, y, z] = P(0, 0, 0); b.lathe(M, x, y, z, [[0.22, 0], [0.22, 0.42], [0.05, 0.46]], 16, { tint: rgb(0xb9bcbc), grime: 0.4 }); b.lathe(M, x, y + 1.95, z, [[0.09, 0], [0.09, 0.2], [0.42, 0.24], [0.05, 0.36]], 18, { tint: rgb(0xc3c7c7) }); b.lathe(SIGN, x, y + 1.97, z, [[0.092, 0], [0.092, 0.15]], 12, glow(o, rgb(0xff7a30), 0.9)); break; }
    case 'box': { for (let i = 0; i < 3; i++) { const w = r.range(0.3, 0.45), h = r.range(0.22, 0.34), k = turnFrame(shiftFrame(g, r.range(-0.3, 0.3), i === 2 ? 0.28 : 0, r.range(-0.05, 0.1)), r.range(-0.3, 0.3)); b.box('plaster', k, -w / 2, w / 2, 0, h, -w * 0.35, w * 0.35, { tint: rgb(0xb48a58), grime: 0.4 }, 'b'); b.box('plaster', k, -0.03, 0.03, 0.001, h + 0.002, -w * 0.352, w * 0.352, { tint: rgb(0xd9c08e), grime: 0.2 }, 'b'); } break; }
  }
}
function stool(o: Out, g: Frame, tint: Rgb): void { const { b } = o, t = { tint, grime: 0.3 }; b.box('plaster', g, -0.15, 0.15, 0.42, 0.45, -0.15, 0.15, t); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.tube('plaster', [at(g, x * 0.18, 0, z * 0.18), at(g, x * 0.13, 0.43, z * 0.13)], 0.02, 5, t); b.box('plaster', g, -0.155, 0.155, 0.36, 0.42, 0.13, 0.15, t); b.box('plaster', g, -0.155, 0.155, 0.36, 0.42, -0.15, -0.13, t); }
function crate(o: Out, g: Frame, tint: Rgb, r: Rand, open: boolean): void {
  const { b } = o, t = { tint, grime: 0.45 }, W = 0.225, D = 0.165, H = 0.285, m = 'plaster';
  b.box(m, g, -W + 0.02, W - 0.02, 0.02, 0.22, -D + 0.02, D - 0.02, { tint: [tint[0] * 0.55, tint[1] * 0.55, tint[2] * 0.55], grime: 0.45 }, 'b');
  b.fine(() => { for (const [v0, v1] of [[0, 0.05], [0.1, 0.13], [0.24, H]]) { b.box(m, g, -W, W, v0, v1, D - 0.018, D, t); b.box(m, g, -W, W, v0, v1, -D, -D + 0.018, t); b.box(m, g, -W, -W + 0.018, v0, v1, -D, D, t, 'fk'); b.box(m, g, W - 0.018, W, v0, v1, -D, D, t, 'fk'); }
  for (const u of [-W, -0.08, 0.06, W - 0.02]) { b.box(m, g, u, u + 0.02, 0.05, 0.24, D - 0.016, D - 0.002, t, 'tb'); b.box(m, g, u, u + 0.02, 0.05, 0.24, -D + 0.002, -D + 0.016, t, 'tb'); } b.box(m, g, -W, W, 0.012, 0.022, -D, D, t);
  if (open || o.rich) b.micro(() => { for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) if (r.chance(0.85)) { const [x, y, z] = at(g, -W + 0.05 + i * 0.087, 0.02, -D + 0.055 + k * 0.11); b.lathe('glass', x, y, z, [[0.032, 0], [0.033, 0.15], [0.013, 0.21], [0.013, 0.262]], 7, { tint: rgb(r.pick([0x7fdc80, 0xd08050])) }); } }); });
}
function bag(o: Out, g: Frame, tint: Rgb, r: Rand): void { const s = r.range(0.8, 1.2), w = 0.2 * s, k = (): number => r.range(0.88, 1.12); loft(o.b, 'plaster', turnFrame(g, r() * 6), [[-w, 0.12 * s, w * 0.35, 0.09 * s, 2.4], [-w * 0.6, 0.15 * s, w * 0.85 * k(), 0.15 * s, 2.5], [0, 0.19 * s, w * k(), 0.19 * s, 2.3], [w * 0.6, 0.15 * s, w * 0.8 * k(), 0.15 * s, 2.6], [w, 0.12 * s, w * 0.3, 0.08 * s, 2.3]], 11, { tint, grime: 0.35 }); const p = at(g, 0, 0.36 * s, 0); o.b.lathe('plaster', p[0], p[1], p[2], [[0.05, 0], [0.018, 0.03], [0.06, 0.1]], 8, { tint, grime: 0.2 }); }

/** Parked delivery scooter, 1.9 m long, nose along the frame's outward axis. */
export function scooter(o: Out, g: Frame, body: Rgb, r: Rand): void {
  const { b } = o, M = 'metalPainted', P = (u: number, v: number, w: number): V3 => at(g, u, v, w), paint = { tint: body, grime: 0.25 }, black = { tint: rgb(0x1b1c1d), grime: 0.4 }, chrome = { tint: rgb(0xc7cbcb), grime: 0.2 };
  for (const w of [0.66, -0.6]) b.tube('plaster', Array.from({ length: 11 }, (_, i): V3 => { const a = i / 10 * Math.PI * 2; return P(0, 0.24 + Math.sin(a) * 0.185, w + Math.cos(a) * 0.185); }), 0.046, 4, black);
  b.fine(() => { for (const w of [0.66, -0.6]) { const ring = (R: number, u: number): V3[] => Array.from({ length: 21 }, (_, i) => { const a = i / 20 * Math.PI * 2; return P(u, 0.24 + Math.sin(a) * R, w + Math.cos(a) * R); }); b.tube('plaster', ring(0.185, 0), 0.055, 9, black); b.tube(M, ring(0.13, 0), 0.018, 6, chrome); b.tube(M, [P(-0.06, 0.24, w), P(0.06, 0.24, w)], 0.045, 10, chrome, true); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; b.tube(M, [P(0, 0.24, w), P(0, 0.24 + Math.sin(a) * 0.13, w + Math.cos(a) * 0.13)], 0.012, 5, chrome); } } });
  loft(b, M, g, [[0.42, 0.44, 0.05, 0.05, 2.4], [0.5, 0.5, 0.08, 0.07, 2.4], [0.66, 0.53, 0.085, 0.05, 2.4], [0.82, 0.47, 0.06, 0.04, 2.4]], 8, paint); for (const u of [-0.075, 0.075]) b.tube(M, [P(u, 0.24, 0.66), P(u, 0.62, 0.52)], 0.018, 6, black);
  // Leg shield, floor board, rear body, seat.
  const shield: [number, number, number][] = [[0.36, 0.24, 0.13], [0.4, 0.45, 0.2], [0.42, 0.68, 0.21], [0.4, 0.88, 0.14], [0.37, 0.98, 0.07]]; for (let i = 1; i < shield.length; i++) for (const [e, d] of [[1, 0.03], [-1, -0.02]]) { const [w0, v0, h0] = shield[i - 1], [w1, v1, h1] = shield[i], n = 6; for (let k = 0; k < n; k++) { const x0 = -1 + 2 * k / n, x1 = -1 + 2 * (k + 1) / n, q = (x: number, h: number, v: number, w: number): V3 => P(x * h, v, w + d - x * x * 0.09); if (e > 0) b.quad(M, q(x0, h0, v0, w0), q(x1, h0, v0, w0), q(x1, h1, v1, w1), q(x0, h1, v1, w1), paint); else b.quad('plaster', q(x1, h0, v0, w0), q(x0, h0, v0, w0), q(x0, h1, v1, w1), q(x1, h1, v1, w1), black); } }
  loft(b, 'plaster', g, [[0.36, 0.24, 0.13, 0.035, 5], [0.1, 0.24, 0.16, 0.035, 5], [-0.12, 0.26, 0.15, 0.05, 5]], 8, black); loft(b, M, g, [[-0.08, 0.36, 0.1, 0.13, 3], [-0.22, 0.47, 0.16, 0.2, 3], [-0.5, 0.56, 0.17, 0.16, 3], [-0.78, 0.63, 0.12, 0.09, 2.6], [-0.92, 0.66, 0.05, 0.05, 2.4]], 12, paint);
  loft(b, 'plaster', g, [[-0.05, 0.71, 0.06, 0.03, 3], [-0.14, 0.75, 0.13, 0.05, 3], [-0.4, 0.77, 0.15, 0.055, 3], [-0.66, 0.79, 0.12, 0.045, 3]], 10, black);
  b.fine(() => { b.tube(M, [P(-0.33, 1.02, 0.24), P(-0.14, 1, 0.34), P(0, 0.98, 0.36), P(0.14, 1, 0.34), P(0.33, 1.02, 0.24)], 0.014, 7, black); for (const u of [-1, 1]) { b.tube('plaster', [P(u * 0.24, 1.012, 0.285), P(u * 0.36, 1.022, 0.23)], 0.021, 8, black, true); b.tube(M, [P(u * 0.2, 1.01, 0.31), P(u * 0.26, 1.2, 0.33)], 0.006, 5, black); const m = P(u * 0.27, 1.24, 0.33); loft(b, M, { ...g, x: m[0], y: m[1], z: m[2] }, [[-0.02, 0, 0.055, 0.035, 2.6], [0.01, 0, 0.05, 0.03, 2.6]], 10, black); } });
  loft(b, 'glass', g, [[0.44, 0.9, 0.09, 0.07, 2.6], [0.49, 0.9, 0.075, 0.055, 2.4], [0.5, 0.9, 0.02, 0.02, 2]], 12, { tint: rgb(0xf2f5f5) }); b.box(SIGN, g, -0.07, 0.07, 0.6, 0.65, -0.945, -0.93, glow(o, rgb(0xc8231a), 0.25)); b.tube(M, [P(-0.17, 0.24, -0.25), P(-0.19, 0.3, -0.55), P(-0.19, 0.34, -0.86)], 0.042, 6, chrome, true); loft(b, M, g, [[-0.05, 0.28, 0.11, 0.09, 4], [-0.45, 0.27, 0.12, 0.1, 4]], 8, { tint: rgb(0x55585a), grime: 0.6 });
  b.tube(M, [P(-0.12, 0.2, 0), P(-0.26, 0.012, 0.03)], 0.012, 5, chrome);
  const box = rgb(r.pick([0xe0b020, 0xb3241c, 0x2a2c2e, 0x1f8f86])), y = 0.83; b.box(M, g, -0.2, 0.2, y - 0.02, y, -0.98, -0.5, black); loft(b, 'plaster', g, [[-1.02, y + 0.21, 0.2, 0.19, 9], [-1, y + 0.21, 0.22, 0.21, 9], [-0.52, y + 0.21, 0.22, 0.21, 9], [-0.5, y + 0.21, 0.2, 0.19, 9]], 16, { tint: box, grime: 0.3 }); b.box('plaster', g, -0.226, 0.226, y + 0.3, y + 0.32, -1.022, -0.498, black); for (const u of [-0.12, 0.12]) b.box('plaster', g, u - 0.015, u + 0.015, y, y + 0.427, -1.024, -0.496, black);
}
