/** The room behind a shop window: finishes, lamps, furniture and stock, chosen by the kind of shop. */
import { at, parseHex, rgb, shiftFrame, turnFrame } from '../core/geo.ts';
import type { Frame, Rand, Rgb, V3 } from '../core/geo.ts';
import { CLEAR, glow, handbill, lamp, loft, SIGN } from '../buildings/parts.ts';
import type { Out } from '../buildings/parts.ts';
import type { ShopRecord } from './record.ts';

const hex = (s: string): Rgb => rgb(parseHex(s));
const WOOD = [0xb98a5c, 0x8d6340, 0xd2ab7a, 0x6b4a32], STOCK = [0xd8402a, 0xf1c232, 0x2f7ec2, 0x3e9a57, 0xf4f1e8, 0x7b3f8c, 0xe9853a, 0x1f2b3a, 0xc7d63a, 0xe8a4b8, 0x8a5a34, 0x5bb8c4];
const kelvin = (k: number): number => (k < 3100 ? 0xffc98c : k < 3800 ? 0xffdcae : k < 4800 ? 0xfff0da : 0xf2f5ff);

/** Frame: v = 0 is the shop floor, w = 0 the inside of the glazing, rooms go towards negative w. */
export function furnish(o: Out, g: Frame, a: number, c: number, H: number, s: ShopRecord, r: Rand): void {
  const { b } = o, I = s.interior!, D = I.depth, W = c - a, P = (u: number, v: number, w: number): V3 => at(g, u, v, w), keep = { e: b.exposed, i: b.inside, y: b.groundY };
  b.exposed = 0; b.inside = true; b.groundY = g.y; const wall = { tint: hex(I.wall) }, light = kelvin(I.light), accent = hex(I.accent);
  // Lamps first: vertices store their light when the chunk is finished.
  const rows = Math.max(1, Math.round(D / 1.9)), cols = Math.max(1, Math.round(W / 1.9)), dim = I.kind === 'dark' ? 0.12 : I.kind === 'bar' || I.kind === 'karaoke' ? 0.6 : 1;
  for (let i = 0; i < rows; i++) for (let k = 0; k < cols; k++) b.lamps.push(lamp(P(a + W * (k + 0.5) / cols, H - 0.5, -D * (i + 0.5) / rows), light, 5.5 * dim / Math.sqrt(rows * cols) * 1.5, 7, 'interior'));
  const nu = 3, nw = 3, grid = (m: string, q: (i: number, k: number) => V3, n: number, k: number, t: object): void => { for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) b.quad(m, q(i / n, j / k), q((i + 1) / n, j / k), q((i + 1) / n, (j + 1) / k), q(i / n, (j + 1) / k), t); };
  const floorMat = I.kind === 'cafe' || I.kind === 'bar' ? 'wood' : 'stonePaving', wallMat = I.kind === 'bar' && r.chance(0.5) ? 'redBrick' : 'plaster';
  grid(floorMat, (x, y) => P(a + W * x, 0.004, -D * y), nu, nw, { tint: hex(I.floor), grime: 0.35 }); grid('plaster', (x, y) => P(a + W * x, H, -D * (1 - y)), nu, nw, { tint: rgb(I.kind === 'bar' || I.kind === 'karaoke' ? 0x3a3634 : 0xe9e6de) });
  grid(wallMat, (x, y) => P(a + W * x, H * y, -D), 4, 3, wall); grid(wallMat, (x, y) => P(a, H * y, -D * x), 3, 3, wall); grid(wallMat, (x, y) => P(c, H * y, -D * (1 - x)), 3, 3, wall);
  b.box('wood', g, a, c, 0, 0.09, -D, -D + 0.015, { tint: rgb(0x6b5846) }, 'kb');
  const wood = rgb(r.pick(WOOD)), steel = rgb(0xc3c7c7);
  // Furniture and stock belong to the detail layer; from across the street the lit room with its counters and shelves is enough.
  const table = (u: number, w: number, L: number, T: number, tint: Rgb, metal: boolean): void => b.fine(() => { b.box(metal ? 'metalPainted' : 'wood', g, u - L / 2, u + L / 2, 0.71, 0.745, w - T / 2, w + T / 2, { tint, grime: 0.1 }); b.tube('metalPainted', [P(u, 0.03, w), P(u, 0.71, w)], 0.03, 7, { tint: rgb(0x3a3c3d) }); b.box('metalPainted', g, u - 0.22, u + 0.22, 0.005, 0.03, w - 0.22, w + 0.22, { tint: rgb(0x2f3132) }, 'b'); });
  const chair = (u: number, w: number, yaw: number, tint: Rgb, back: boolean): void => b.fine(() => {
    const f = turnFrame(shiftFrame(g, u, 0, w), yaw), t = { tint, grime: 0.1 }; loft(b, 'wood', f, [[-0.19, 0.455, 0.17, 0.018, 4], [0, 0.45, 0.2, 0.022, 4], [0.19, 0.455, 0.17, 0.018, 4]], 10, t);
    for (const [x, z] of [[-0.16, -0.16], [0.16, -0.16], [0.16, 0.16], [-0.16, 0.16]]) b.tube('wood', [at(f, x * 1.12, 0, z * 1.12), at(f, x, 0.44, z)], 0.014, 5, t);
    if (back) { b.box('wood', f, -0.18, 0.18, 0.66, 0.86, -0.2, -0.18, t); for (const x of [-0.16, 0.16]) b.tube('wood', [at(f, x, 0.44, -0.17), at(f, x, 0.8, -0.2)], 0.013, 5, t); }
  });
  const setting = (u: number, w: number): void => b.micro(() => { for (const k of [-1, 1]) { const [x, y, z] = P(u + k * 0.2, 0.745, w + r.range(-0.06, 0.06)); b.lathe('plaster', x, y, z, [[0.03, 0], [0.075, 0.045], [0.07, 0.045], [0, 0.035]], 12, { tint: rgb(r.pick([0xf4f1ea, 0x2c2927, 0xc9ced0])), grime: 0 }); if (r.chance(0.6)) { const q = P(u + k * 0.32, 0.745, w - 0.1); b.lathe('metalPainted', q[0], q[1], q[2], [[0.028, 0], [0.033, 0.09], [0.029, 0.09]], 9, { tint: steel, grime: 0 }); } } });
  const pendant = (u: number, w: number, y: number): void => { const [x, , z] = P(u, 0, w), Y = g.y + y, t = { tint: rgb(r.pick([0x2b2b2a, 0xb98444, 0xe9e2d2])) }; b.fine(() => b.tube('metalPainted', [[x, Y + 0.14, z], [x, g.y + H, z]], 0.005, 4, { tint: rgb(0x222222) })); b.mid(() => b.lathe('metalPainted', x, Y, z, [[0.17, 0], [0.12, 0.08], [0.03, 0.14]], 9, t)); b.lathe(SIGN, x, Y - 0.03, z, [[0, -0.02], [0.045, 0], [0.05, 0.04]], 6, { ...glow(o, rgb(light), 1) }); };
  const strip = (u: number, w: number, L: number): void => { b.box(SIGN, g, u - L / 2, u + L / 2, H - 0.06, H - 0.02, w - 0.06, w + 0.06, glow(o, rgb(light), 0.95), 't'); };
  const counter = (u0: number, u1: number, w: number, front: Rgb): void => b.mid(() => { b.box('wood', g, u0, u1, 0, 1, w - 0.55, w, { tint: front, grime: 0.2 }, 'b'); b.box('granite', g, u0 - 0.04, u1 + 0.04, 1, 1.04, w - 0.58, w + 0.06, { tint: rgb(0xefeae0), grime: 0.05 }); const m = u0 + (u1 - u0) * 0.3; b.box('metalPainted', g, m, m + 0.32, 1.04, 1.32, w - 0.32, w - 0.29, { tint: rgb(0x26282a) }); b.face(SIGN, g, m + 0.01, 1.05, m + 0.31, 1.31, w - 0.288, glow(o, rgb(0x9ec7e8), 0.5)); });
  const goods = (f: Frame, u0: number, u1: number, v: number, d: number, tall: number): void => {
    b.mid(() => { for (let u = u0; u < u1 - 0.1; u += 0.3) { const e = Math.min(u + 0.27, u1); b.face('plaster', f, u, v, e, v + tall * r.range(0.6, 0.85), d - 0.13, { tint: rgb(r.pick(STOCK)), grime: 0 }); } });
    b.micro(() => { for (let u = u0; u < u1 - 0.05;) { const w = r.range(0.06, 0.16), h = tall * r.range(0.55, 0.95), n = r.chance(0.7) ? 2 : 1, tint = rgb(r.pick(STOCK)), t = { tint, grime: 0 }; for (let k = 0; k < n && u < u1 - w; k++) { if (r.chance(o.rich ? 0.35 : 0.15)) { const q = at(f, u + w / 2, v, d - 0.07); b.lathe('metalPainted', q[0], q[1], q[2], [[w * 0.42, 0], [w * 0.42, h * 0.72], [w * 0.18, h * 0.95]], 5, t); } else { b.box('plaster', f, u, u + w - 0.008, v, v + h, d - 0.14, d - r() * 0.02, t, o.rich ? 'kb' : 'kblr'); if (o.rich) b.face('plaster', f, u + 0.01, v + h * 0.3, u + w - 0.018, v + h * 0.62, d + 0.001, { tint: rgb(r.pick([0xffffff, 0xffe28a, 0x22262a])), grime: 0 }); } u += w; } u += 0.012; } });
  };
  const shelf = (f: Frame, L: number, rowsN: number, top: number): void => b.mid(() => { const t = { tint: rgb(0xe8e6df), grime: 0.1 }; b.face('metalPainted', f, 0, 0.1, L, top, 0.005, t); for (const u of [0, L - 0.03]) b.box('metalPainted', f, u, u + 0.03, 0, top, 0, 0.36, t, 'kb'); for (let i = 0; i < rowsN; i++) { const v = 0.12 + i * (top - 0.2) / rowsN; b.box('metalPainted', f, 0, L, v, v + 0.025, 0, 0.36 - i * 0.02, t, 'k'); b.box('plaster', f, 0, L, v - 0.012, v + 0.03, 0.36 - i * 0.02, 0.366 - i * 0.02, { tint: rgb(0xf6d34a), grime: 0 }, 'k'); goods(f, 0.05, L - 0.05, v + 0.027, 0.33 - i * 0.02, (top - 0.2) / rowsN - 0.05); } });
  const back = shiftFrame(g, 0, 0, -D + 0.01), left: Frame = { ...g, ...pos(P(a + 0.01, 0, 0)), rx: -g.nx, rz: -g.nz, nx: g.rx, nz: g.rz }, right: Frame = { ...g, ...pos(P(c - 0.01, 0, -D)), rx: g.nx, rz: g.nz, nx: -g.rx, nz: -g.rz };
  const fridge = (f: Frame, L: number): void => { const body = { tint: rgb(0x2a2d30), grime: 0.1 }; b.box('metalPainted', f, 0, L, 0, 0.16, 0, 0.6, body, 'kb'); b.box('metalPainted', f, 0, L, 1.92, 2.12, 0, 0.6, body, 'k'); b.box('metalPainted', f, 0, 0.04, 0.16, 1.92, 0, 0.6, body, 'k'); b.box('metalPainted', f, L - 0.04, L, 0.16, 1.92, 0, 0.6, body, 'k'); b.face(SIGN, f, 0.04, 0.16, L - 0.04, 1.92, 0.02, glow(o, rgb(0xe8f4ff), 0.65)); b.face(SIGN, f, 0.06, 1.96, L - 0.06, 2.08, 0.603, glow(o, accent, 0.8)); for (let i = 0; i < 5; i++) { b.box('metalPainted', f, 0.04, L - 0.04, 0.18 + i * 0.35, 0.19 + i * 0.35, 0.03, 0.5, { tint: steel }, 'k'); goods(f, 0.07, L - 0.07, 0.192 + i * 0.35, 0.48, 0.3); } b.face(CLEAR, f, 0.02, 0.17, L - 0.02, 1.91, 0.59, {}); for (let u = 0.02; u <= L; u += (L - 0.04) / Math.max(1, Math.round(L / 0.7))) b.box('metalPainted', f, Math.min(u, L - 0.03), Math.min(u, L - 0.03) + 0.025, 0.17, 1.91, 0.58, 0.61, body, 'k'); };
  const boards = (n: number, y: number, style: 'menu' | 'price'): void => b.fine(() => { const w = Math.min(0.8, (W - 0.4) / n - 0.08); for (let i = 0; i < n; i++) { const u = a + (W - n * (w + 0.08)) / 2 + i * (w + 0.08), uv = o.sheet.add({ kind: 'poster', style, title: s.name.slice(0, 8) || '차림표', colour: I.accent, seed: i % 3 }, w, 0.6, 0.8); b.box('metalPainted', back, u - 0.015, u + w + 0.015, y - 0.015, y + 0.615, 0, 0.03, { tint: rgb(0x2a2826) }, 'k'); b.face(SIGN, back, u, y, u + w, y + 0.6, 0.032, { uv, glow: 0.35, grime: 0 }); } });
  const frames = (f: Frame, L: number): void => b.fine(() => { for (let i = 0, n = Math.floor(L / 0.9); i < n; i++) if (r.chance(0.75)) { const w = r.range(0.28, 0.5), h = w * 1.41, u = 0.3 + i * 0.9, y = r.range(1.3, 1.5), uv = handbill(o, r); b.box('wood', f, u - 0.02, u + w + 0.02, y - 0.02, y + h + 0.02, 0, 0.025, { tint: wood }, 'k'); b.face(SIGN, f, u, y, u + w, y + h, 0.027, { uv, glow: 0.08, grime: 0 }); } });
  const plant = (u: number, w: number, tall: number): void => b.fine(() => greenery(o, P(u, 0, w), tall, r));

  switch (I.kind) {
    case 'restaurant': case 'bar': case 'fastfood': {
      const metal = r.chance(0.45), tops = metal ? steel : wood, seat = rgb(r.pick([0x2d2b2a, 0x8d6340, 0x9b2f25, 0xc9a26b])), nx = Math.max(1, Math.floor(W / 1.75)), nz = Math.max(1, Math.floor((D - 1.5) / 1.45));
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { const u = a + W * (i + 0.5) / nx, w = -0.75 - k * 1.45; table(u, w, 1.05, 0.65, tops, metal); setting(u, w); for (const e of [-1, 1]) for (const q of [-0.27, 0.27]) if (r.chance(0.92)) chair(u + q, w + e * 0.52, e > 0 ? Math.PI : 0, seat, I.kind !== 'bar'); if (I.kind !== 'fastfood' && r.chance(0.8)) pendant(u, w, 1.75); }
      counter(a + 0.1, a + W * 0.62, -D + 1.05, accent); boards(Math.max(2, Math.floor(W / 0.95)), 1.75, 'menu'); shelf(shiftFrame(back, a + W * 0.66, 0, 0), Math.max(0.6, W * 0.3), 4, 1.7); if (I.kind === 'bar') fridge(shiftFrame(right, 0.2, 0, 0), Math.min(1.4, D * 0.4)); frames(left, D - 1.4); break;
    }
    case 'cafe': {
      counter(a + W * 0.35, c - 0.1, -D + 1.1, wood); boards(Math.max(2, Math.floor(W / 1.2)), 1.85, 'price'); shelf(shiftFrame(back, a + 0.1, 0, 0), Math.max(0.7, W * 0.45), 4, 1.7);
      const m = P(a + W * 0.62, 1.04, -D + 0.85); b.box('metalPainted', shiftFrame(g, 0, 0, 0), a + W * 0.55, a + W * 0.55 + 0.7, 1.04, 1.45, -D + 0.62, -D + 1.02, { tint: rgb(0xb9bdbd) }); void m;
      const bar = W > 2.6; if (bar) { b.box('wood', g, a + 0.1, a + W * 0.55, 0.98, 1.03, -0.5, -0.1, { tint: wood }); for (let u = a + 0.4; u < a + W * 0.5; u += 0.62) { chair(u, -0.72, 0, wood, false); const q = P(u + 0.1, 1.03, -0.28); b.lathe('plaster', q[0], q[1], q[2], [[0.03, 0], [0.042, 0.08], [0.036, 0.08], [0, 0.07]], 10, { tint: rgb(0xf7f4ec), grime: 0 }); } }
      for (let i = 0; i < Math.max(1, Math.floor(W / 1.6)); i++) { const u = a + W * (i + 0.5) / Math.max(1, Math.floor(W / 1.6)), w = -1.75; table(u, w, 0.62, 0.62, wood, false); chair(u - 0.52, w, -Math.PI / 2, wood, true); chair(u + 0.52, w, Math.PI / 2, wood, true); pendant(u, w, 1.85); }
      for (let i = 0; i < 3; i++) pendant(a + W * (0.45 + i * 0.2), -D + 1, 1.95); plant(a + 0.3, -D * 0.55, 1.2); b.fine(() => { hanging(o, g, a + W * 0.2, H, -0.35, r); hanging(o, g, a + W * 0.8, H, -0.3, r); }); frames(right, D - 1.2); break;
    }
    case 'convenience': case 'retail': {
      const n = Math.max(1, Math.floor((W - 0.7) / 1.5)); for (let i = 0; i < n; i++) { const u = a + (W - 0.4) * (i + 0.5) / n; for (const k of [0, 1]) { const f = k ? { ...left, ...pos(P(u + 0.01, 0, -0.9)) } : { ...right, ...pos(P(u - 0.01, 0, -D + 1.2)) }; shelf(f, D - 2.1, 4, 1.45); } }
      shelf(shiftFrame(left, 0.6, 0, 0), D - 1.2, 5, 1.9); if (I.kind === 'convenience') fridge(shiftFrame(back, a + 0.1, 0, 0), W - 0.2); else shelf(shiftFrame(back, a + 0.1, 0, 0), W - 0.2, 5, 2); counter(c - Math.min(1.5, W * 0.45), c - 0.05, -0.75, accent);
      for (let i = 0; i < Math.max(1, Math.round(D / 1.5)); i++) for (let k = 0; k < Math.max(1, Math.round(W / 1.8)); k++) strip(a + W * (k + 0.5) / Math.max(1, Math.round(W / 1.8)), -D * (i + 0.5) / Math.max(1, Math.round(D / 1.5)), 1.15); break;
    }
    case 'karaoke': {
      // Rows of machines with lit screens; also used for arcades.
      const neon = [0xff4fc3, 0x43d9ff, 0x9a5bff, 0xffe04a, 0x52ff9c]; for (const [f, L] of [[left, D - 0.6], [right, D - 0.6], [shiftFrame(back, a + 0.2, 0, 0), W - 0.4]] as const) for (let u = 0.35; u < L - 0.5; u += 0.78) machine(o, f, u, rgb(r.pick(neon)), rgb(r.pick(neon)), r); for (const u of [a + 0.06, c - 0.06]) b.tube(SIGN, [P(u, H - 0.12, -0.1), P(u, H - 0.12, -D + 0.1)], 0.018, 6, glow(o, rgb(r.pick(neon)), 1));
      for (let i = 0; i < 3; i++) strip(a + W / 2, -D * (i + 0.5) / 3, 0.9); break;
    }
    case 'salon': { for (let u = a + 0.6; u < c - 0.4; u += 1.25) { b.box('wood', back, u - 0.4, u + 0.4, 0.75, 0.8, 0, 0.35, { tint: wood }); b.box('metalPainted', back, u - 0.35, u + 0.35, 0.95, 2.05, 0, 0.03, { tint: rgb(0xe8c98a) }, 'k'); b.face('glass', back, u - 0.32, 0.98, u + 0.32, 2.02, 0.032, { tint: rgb(0xffffff) }); chair(u, -D + 1.15, Math.PI, rgb(0x2a2a2c), true); strip(u, -D + 0.8, 0.7); } shelf(shiftFrame(left, 0.7, 0, 0), D - 1.7, 4, 1.7); counter(c - 1.3, c - 0.05, -0.95, accent); plant(a + 0.35, -0.5, 1.4); break; }
    case 'office': { for (let i = 0; i < 2; i++) { counter(a + 0.4 + i * W * 0.45, a + 0.4 + W * 0.38 + i * W * 0.45, -D * 0.5, rgb(0xe9e4da)); chair(a + 0.8 + i * W * 0.45, -D * 0.5 + 0.5, Math.PI, rgb(0x32455a), true); } boards(Math.max(1, Math.floor(W / 1.4)), 1.35, 'price'); for (let i = 0; i < 2; i++) strip(a + W * (0.3 + 0.4 * i), -D * 0.5, 1.2); plant(c - 0.4, -0.5, 1.5); break; }
    case 'dark': { for (let i = 0; i < 5; i++) b.box('plaster', shiftFrame(g, a + r.range(0.3, W - 0.8), 0, -r.range(Math.min(1, D * 0.6), Math.max(D * 0.6, D - 0.6))), 0, r.range(0.3, 0.6), 0, r.range(0.25, 0.8), 0, r.range(0.3, 0.5), { tint: rgb(0xa98757) }, 'b'); break; }
  }
  b.exposed = keep.e; b.inside = keep.i; b.groundY = keep.y;
}
const pos = (p: V3): { x: number; y: number; z: number } => ({ x: p[0], y: p[1], z: p[2] });

/** Game or prize machine with a lit front. u is its left side on the frame. */
export function machine(o: Out, f: Frame, u: number, neon: Rgb, second: Rgb, r: Rand): void {
  const { b } = o, W = 0.68, body = { tint: rgb(0x24212c), grime: 0.05 }; b.box('metalPainted', f, u, u + W, 0, 0.82, 0, 0.66, body, 'kb'); b.box('metalPainted', f, u, u + W, 1.62, 1.86, 0, 0.66, body, 'k'); b.box('metalPainted', f, u, u + 0.03, 0.82, 1.62, 0, 0.66, body, 'k'); b.box('metalPainted', f, u + W - 0.03, u + W, 0.82, 1.62, 0, 0.66, body, 'k');
  b.face(SIGN, f, u + 0.03, 0.82, u + W - 0.03, 1.62, 0.02, glow(o, [neon[0] * 0.5 + 0.4, neon[1] * 0.5 + 0.4, neon[2] * 0.5 + 0.4], 0.55)); b.face(SIGN, f, u + 0.04, 1.66, u + W - 0.04, 1.82, 0.663, glow(o, second, 0.9)); b.face(CLEAR, f, u + 0.03, 0.82, u + W - 0.03, 1.62, 0.65, {});
  for (const x of [u + 0.01, u + W - 0.03]) b.box(SIGN, f, x, x + 0.02, 0.1, 1.86, 0.66, 0.672, glow(o, neon, 1), 'k');
  b.fine(() => { for (let i = 0; i < 9; i++) { const q = at(f, u + 0.1 + r() * (W - 0.2), 0.83 + (i > 5 ? 0.09 : 0), 0.12 + r() * 0.42); loft(b, 'plaster', { ...f, x: q[0], y: q[1], z: q[2] }, [[-0.07, 0.05, 0.02, 0.02, 2], [-0.035, 0.06, 0.06, 0.055, 2], [0.03, 0.06, 0.06, 0.055, 2], [0.07, 0.05, 0.02, 0.02, 2]], 7, { tint: rgb(r.pick(STOCK)), grime: 0 }); }
  b.box('metalPainted', f, u + 0.12, u + W - 0.12, 0.7, 0.76, 0.66, 0.78, { tint: rgb(0x55505e) }); const j = at(f, u + 0.24, 0.76, 0.72); b.tube('metalPainted', [j, [j[0], j[1] + 0.08, j[2]]], 0.008, 5, { tint: rgb(0xd0d0d0) }); });
}
/** Leaves as small folded blades around thin stems. */
export function greenery(o: Out, p: V3, tall: number, r: Rand, pot = true): void {
  const { b } = o; let y = p[1]; if (pot) { const h = Math.min(0.42, tall * 0.35), R = h * 0.42; b.lathe('plaster', p[0], y, p[2], [[R * 0.75, 0], [R, h * 0.92], [R * 1.08, h * 0.92], [R * 1.08, h], [R * 0.9, h], [R * 0.88, h - 0.04]], 14, { tint: rgb(r.pick([0xf0ede6, 0x3a3b3b, 0xa85a3a, 0x8f8b84])), grime: 0.3 }); b.disc('dirt', [p[0], y + h - 0.035, p[2]], [0, 1, 0], R * 0.9, 12, {}); y += h - 0.04; }
  const stems = o.rich ? 7 : 4, blades = o.rich ? 11 : 7;
  for (let i = 0; i < stems; i++) {
    const a = r() * Math.PI * 2, lean = r.range(0.1, 0.42) * tall, top: V3 = [p[0] + Math.cos(a) * lean, p[1] + tall * r.range(0.7, 1), p[2] + Math.sin(a) * lean], mid: V3 = [p[0] + Math.cos(a) * lean * 0.35, (y + top[1]) / 2, p[2] + Math.sin(a) * lean * 0.35]; b.tube('wood', [[p[0], y, p[2]], mid, top], 0.007, 4, { tint: rgb(0x6d6a3e), grime: 0.1 });
    for (let k = 0; k < blades; k++) { const t = 0.3 + 0.7 * k / blades, q: V3 = t < 0.5 ? [p[0] + (mid[0] - p[0]) * t * 2, y + (mid[1] - y) * t * 2, p[2] + (mid[2] - p[2]) * t * 2] : [mid[0] + (top[0] - mid[0]) * (t * 2 - 1), mid[1] + (top[1] - mid[1]) * (t * 2 - 1), mid[2] + (top[2] - mid[2]) * (t * 2 - 1)]; leaf(o, q, r() * Math.PI * 2, r.range(-0.4, 0.7), r.range(0.09, 0.17), rgb(r.pick([0x4d7a35, 0x3c6430, 0x6b9444, 0x57863c]))); }
  }
}
export function leaf(o: Out, p: V3, yaw: number, pitch: number, L: number, tint: Rgb, m = 'leaf'): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), d: V3 = [c * Math.cos(pitch), Math.sin(pitch), s * Math.cos(pitch)], w: V3 = [-s * L * 0.24, -L * 0.05, c * L * 0.24], w2: V3 = [s * L * 0.24, -L * 0.05, -c * L * 0.24], M: V3 = [p[0] + d[0] * L * 0.45, p[1] + d[1] * L * 0.45, p[2] + d[2] * L * 0.45], T: V3 = [p[0] + d[0] * L, p[1] + d[1] * L - L * 0.12, p[2] + d[2] * L], A: V3 = [M[0] + w[0], M[1] + w[1], M[2] + w[2]], B: V3 = [M[0] + w2[0], M[1] + w2[1], M[2] + w2[2]], t = { tint, grime: 0.05, chart: -1 };
  // Both sides are modelled, so no two-sided material is needed.
  o.b.quad(m, p, B, T, A, t); o.b.quad(m, p, A, T, B, t);
}
function hanging(o: Out, g: Frame, u: number, H: number, w: number, r: Rand): void { const p = at(g, u, H - 0.5, w); o.b.lathe('plaster', p[0], p[1], p[2], [[0.05, 0], [0.11, 0.05], [0.12, 0.13]], 10, { tint: rgb(0xe8e2d4), grime: 0 }); for (const k of [-0.1, 0.1]) o.b.tube('metalPainted', [[p[0] + g.rx * k, p[1] + 0.13, p[2] + g.rz * k], [p[0], p[1] + 0.5, p[2]]], 0.003, 3, { tint: rgb(0x5c5a55) }); for (let i = 0; i < 26; i++) { const a = r() * 7, q = r.range(0.05, 0.2); leaf(o, [p[0] + Math.cos(a) * q, p[1] + 0.12 - r() * 0.42 * (q / 0.2), p[2] + Math.sin(a) * q], a, r.range(-1.2, 0.2), r.range(0.06, 0.11), rgb(r.pick([0x5b8a3a, 0x4a7332, 0x7fa650]))); } }
