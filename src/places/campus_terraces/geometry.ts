/**
 * Shapes of 'campus_terraces': study table with parasol, bicycle rack, bicycle, recycling station and pergola.
 * All stand on y = 0. Pads and base plates go on for SKIRT_M below it, so that uneven ground never shows a gap.
 */
import type { BufferGeometry } from 'three/webgpu';
import { BIN_LABELS, CELLS } from './atlas.ts';
import { INK, Shape } from './shape.ts';
import type { Paint, V3 } from './shape.ts';

/** How far pads and posts go on below the ground, metres. */
export const SKIRT_M = 0.16;
/** Thickness of a paved pad above the ground, metres. */
export const PAD_M = 0.04;
/** Lower edge of the parasol cloth and of the pergola beams above the ground, metres. */
export const PARASOL_EDGE_M = 2.06;
export const PERGOLA_HEAD_M = 2.42;
/** Hoops of a rack, metres from its middle. A bicycle leans beside each one that is taken. */
export const RACK_SLOTS: readonly number[] = [-1.04, -0.52, 0, 0.52, 1.04];

const STEEL: Paint = { colour: 0xb9bfc3, rough: 0.36, metal: 0.75 };
const DARK: Paint = { colour: 0x34393e, rough: 0.55, metal: 0.25 };
const RUBBER: Paint = { colour: 0x1c1d1f, rough: 0.92, metal: 0 };
const WOOD: Paint = { colour: 0xb07a4a, rough: 0.72, metal: 0, cell: CELLS.wood };
const PAVING: Paint = { colour: 0xc9c2b6, rough: 0.9, metal: 0, cell: CELLS.paving };
const CONCRETE: Paint = { colour: 0xa9a7a1, rough: 0.92, metal: 0 };
const PAPER: Paint = { colour: 0xf5f2ea, rough: 0.8, metal: 0 };
const CRIMSON: Paint = { colour: 0x862633, rough: 0.5, metal: 0.05 };
const CLOTH_A: Paint = { colour: 0xffffff, rough: 0.86, metal: 0, ink: INK.a };
const CLOTH_B: Paint = { colour: 0xffffff, rough: 0.86, metal: 0, ink: INK.b };
const LACQUER_A: Paint = { colour: 0xffffff, rough: 0.34, metal: 0.2, ink: INK.a };
const LAMP: Paint = { colour: 0xffe0ae, rough: 0.5, metal: 0, ink: INK.glow };

const shade = (p: Paint, k: number): Paint => {
  const part = (s: number): number => Math.round(((p.colour >> s) & 255) * k) << s;
  return { ...p, colour: part(16) | part(8) | part(0) };
};

/** Garden chair with its back at -z, so that whoever sits on it looks towards +z. */
function chair(s: Shape): void {
  const [w, d] = [0.21, 0.2];
  for (const x of [-w, w]) {
    s.rod([[x, 0, d], [x, 0.43, d - 0.02]], 0.012, DARK, 5);
    s.rod([[x, 0, -d - 0.04], [x, 0.43, -d], [x, 0.84, -d - 0.07]], 0.012, DARK, 5);
    s.rod([[x, 0.42, d - 0.01], [x, 0.42, -d]], 0.011, DARK, 5);
  }
  for (let i = 0; i < 4; i++) {
    const z = d - 0.045 - i * 0.107;
    s.box(-w - 0.01, w + 0.01, 0.43, 0.45, z - 0.046, z + 0.046, WOOD);
  }
  for (const y of [0.58, 0.7]) s.box(-w - 0.01, w + 0.01, y, y + 0.09, -d - 0.045, -d - 0.022, { ...WOOD, ink: INK.b });
}

/** Paper cup with a sleeve and a lid. */
function cup(s: Shape, x: number, y: number, z: number, sleeve: Paint): void {
  s.lathe(x, y, z, [[0.029, 0], [0.032, 0.035]], PAPER, 10);
  s.lathe(x, y, z, [[0.0335, 0.035], [0.037, 0.082]], sleeve, 10);
  s.lathe(x, y, z, [[0.0365, 0.082], [0.038, 0.105]], PAPER, 10);
  s.lathe(x, y, z, [[0.041, 0.103], [0.041, 0.112], [0.034, 0.122], [0, 0.123]], DARK, 10);
}

/** Open laptop, its keys towards +z. */
function laptop(s: Shape, x: number, y: number, z: number, yaw: number): void {
  s.at(x, y, z, yaw, () => {
    s.box(-0.16, 0.16, 0, 0.014, -0.11, 0.11, STEEL, 'dt');
    s.quad([-0.16, 0.014, 0.11], [0.16, 0.014, 0.11], [0.16, 0.014, -0.11], [-0.16, 0.014, -0.11], { colour: 0xffffff, rough: 0.5, metal: 0.2, cell: CELLS.keyboard });
    const top: readonly [number, number] = [0.215, -0.185];
    s.quad([-0.16, 0.016, -0.108], [0.16, 0.016, -0.108], [0.16, top[0], top[1]], [-0.16, top[0], top[1]], { colour: 0xffffff, rough: 0.28, metal: 0, ink: INK.glow, cell: CELLS.screen });
    s.quad([0.16, 0.012, -0.114], [-0.16, 0.012, -0.114], [-0.16, top[0], top[1] - 0.006], [0.16, top[0], top[1] - 0.006], STEEL);
    s.quad([-0.16, top[0], top[1]], [0.16, top[0], top[1]], [0.16, top[0], top[1] - 0.006], [-0.16, top[0], top[1] - 0.006], STEEL);
  });
}

/** Terrace for four: paved pad, slatted table, chairs, parasol, two coffees, a laptop and an open book. */
export function buildStudyTable(): BufferGeometry {
  const s = new Shape();
  const P = PAD_M;
  s.box(-1.55, 1.55, -SKIRT_M, P, -1.55, 1.55, PAVING, 'd');
  // Table: five slats on a steel frame.
  const T = P + 0.74;
  for (let i = 0; i < 5; i++) {
    const z = -0.36 + i * 0.18;
    s.box(-0.45, 0.45, T - 0.028, T, z - 0.086, z + 0.086, WOOD);
  }
  for (const x of [-0.36, 0.36]) {
    s.box(x - 0.02, x + 0.02, T - 0.068, T - 0.028, -0.4, 0.4, DARK, 't');
    for (const z of [-0.36, 0.36]) s.box(x - 0.02, x + 0.02, P, T - 0.068, z - 0.02, z + 0.02, DARK, 'dt');
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    // Pushed in by a different amount each, as people leave them.
    const r = [0.79, 0.9, 0.83, 0.96][i]!;
    s.at(-Math.sin(a) * r, P, -Math.cos(a) * r, a + [0.05, -0.16, 0.1, 0.2][i]!, chair);
  }
  // Parasol: weighted foot, mast, eight gores in two colours with a hanging edge.
  s.lathe(0, P, 0, [[0.27, 0], [0.27, 0.05], [0.24, 0.075], [0.05, 0.085], [0.04, 0.26], [0, 0.26]], CONCRETE, 16);
  s.rod([[0, P + 0.2, 0], [0, 2.66, 0]], 0.021, STEEL, 8);
  s.lathe(0, 2.63, 0, [[0.045, 0], [0.03, 0.05], [0, 0.09]], CRIMSON, 8);
  const [R, H, top] = [1.5, PARASOL_EDGE_M + 0.13, 2.64];
  const mid: readonly [number, number] = [0.76, 2.46];
  const ring = (r: number, y: number, k: number): V3 => {
    const a = ((k - 0.5) * Math.PI) / 4;
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  };
  for (let k = 0; k < 8; k++) {
    const cloth = k % 2 ? CLOTH_B : CLOTH_A;
    const under = shade(cloth, 0.62);
    const [a0, a1] = [ring(R, H, k), ring(R, H, k + 1)];
    const [b0, b1] = [ring(mid[0], mid[1], k), ring(mid[0], mid[1], k + 1)];
    const [c0, c1] = [ring(0.04, top, k), ring(0.04, top, k + 1)];
    const down = (p: V3): V3 => [p[0], p[1] - 0.012, p[2]];
    s.quad(a0, a1, b1, b0, cloth);
    s.quad(b0, b1, c1, c0, cloth);
    s.quad(down(a1), down(a0), down(b0), down(b1), under);
    s.quad(down(b1), down(b0), down(c0), down(c1), under);
    const [e0, e1] = [ring(R, PARASOL_EDGE_M, k), ring(R, PARASOL_EDGE_M, k + 1)];
    const other = k % 2 ? CLOTH_A : CLOTH_B;
    s.quad(e0, e1, a1, a0, other);
    const inner = (p: V3): V3 => [p[0] * 0.994, p[1], p[2] * 0.994];
    s.quad(inner(e1), inner(e0), inner(a0), inner(a1), shade(other, 0.62));
    s.rod([down(ring(0.05, top - 0.02, k)), down(ring(mid[0], mid[1] - 0.012, k)), down(ring(R - 0.03, H - 0.01, k))], 0.007, STEEL, 4);
    const strut = ring(mid[0], mid[1] - 0.03, k);
    s.rod([[strut[0] * 0.035, 2.12, strut[2] * 0.035], strut], 0.007, STEEL, 4);
  }
  s.lathe(0, 2.08, 0, [[0.021, 0], [0.04, 0.01], [0.04, 0.07], [0.021, 0.08]], DARK, 8);
  // What two students left on the table.
  laptop(s, -0.17, T, 0.19, 0.12);
  cup(s, 0.12, T, 0.24, CRIMSON);
  cup(s, -0.02, T, -0.27, shade(WOOD, 0.8));
  s.at(0.24, T, -0.14, Math.PI + 0.3, () => {
    for (const e of [-1, 1]) {
      const page: readonly [V3, V3, V3, V3] = e < 0
        ? [[-0.13, 0.006, 0.09], [0, 0.018, 0.09], [0, 0.018, -0.09], [-0.13, 0.006, -0.09]]
        : [[0, 0.018, 0.09], [0.13, 0.006, 0.09], [0.13, 0.006, -0.09], [0, 0.018, -0.09]];
      s.quad(...page, PAPER);
    }
    s.box(-0.136, 0.136, 0, 0.006, -0.095, 0.095, CRIMSON, 'd');
  });
  s.box(0.27, 0.34, T, T + 0.008, 0.08, 0.225, DARK, 'd');
  return s.finish('study_table');
}

/** Five steel hoops on two rails, with a sign at the left end. */
export function buildRack(): BufferGeometry {
  const s = new Shape();
  for (const z of [-0.34, 0.34]) s.box(-1.36, 1.36, -SKIRT_M, 0.03, z - 0.035, z + 0.035, DARK, 'd');
  for (const x of RACK_SLOTS) {
    const arch: V3[] = [[x, 0.02, -0.34], [x, 0.6, -0.34]];
    for (let i = 1; i < 6; i++) {
      const a = (i / 6) * Math.PI;
      arch.push([x, 0.6 + Math.sin(a) * 0.2, -0.34 * Math.cos(a)]);
    }
    arch.push([x, 0.6, 0.34], [x, 0.02, 0.34]);
    s.rod(arch, 0.024, STEEL, 8);
  }
  s.box(-1.4, -1.35, -SKIRT_M, 1.62, -0.025, 0.025, DARK, 'd');
  const sign: Paint = { colour: 0xffffff, rough: 0.5, metal: 0.05, cell: CELLS.bicycle };
  s.box(-1.425, -1.325, 1.14, 1.68, -0.25, 0.25, CRIMSON, 'lr');
  s.quad([-1.325, 1.14, 0.25], [-1.325, 1.14, -0.25], [-1.325, 1.68, -0.25], [-1.325, 1.68, 0.25], sign);
  s.quad([-1.425, 1.14, -0.25], [-1.425, 1.14, 0.25], [-1.425, 1.68, 0.25], [-1.425, 1.68, -0.25], sign);
  return s.finish('bicycle_rack');
}

/** Half length of a bicycle, metres. Its front wheel is towards +z. */
export const BICYCLE_HALF_M = 0.89;
/** Commuter bicycle with basket, mudguards, carrier and lights. */
export function buildBicycle(): BufferGeometry {
  const s = new Shape();
  const R = 0.32;
  const [front, back]: readonly [number, number] = [0.53, -0.53];
  const cy = R + 0.02;
  for (const z of [front, back]) {
    s.hoop(cy, z, R, 0.02, RUBBER, 22, 5);
    s.hoop(cy, z, R - 0.028, 0.011, STEEL, 22, 4);
    s.rod([[-0.05, cy, z], [0.05, cy, z]], 0.022, STEEL, 6, true);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      s.rod([[i % 2 ? 0.02 : -0.02, cy, z], [0, cy + Math.cos(a) * (R - 0.03), z + Math.sin(a) * (R - 0.03)]], 0.0022, STEEL, 3);
    }
    // Mudguard over the upper half of the wheel.
    const G = R + 0.036;
    for (let i = 0; i < 7; i++) {
      const at = (k: number): readonly [number, number] => {
        const a = -1.25 + (k / 7) * 2.5 + (z < 0 ? -0.35 : 0.1);
        return [cy + Math.cos(a) * G, z + Math.sin(a) * G];
      };
      const [[y0, z0], [y1, z1]] = [at(i), at(i + 1)];
      s.quad([-0.03, y0, z0], [-0.03, y1, z1], [0.03, y1, z1], [0.03, y0, z0], LACQUER_A);
      s.quad([0.03, y0 - 0.004, z0], [0.03, y1 - 0.004, z1], [-0.03, y1 - 0.004, z1], [-0.03, y0 - 0.004, z0], DARK);
    }
  }
  const crank: V3 = [0, 0.3, -0.09];
  const seat: V3 = [0, 0.77, -0.25];
  const head: V3 = [0, 0.8, 0.33];
  const neck: V3 = [0, 0.64, 0.38];
  s.rod([crank, seat], 0.017, LACQUER_A, 7);
  s.rod([crank, [0, 0.44, 0.2], neck], 0.02, LACQUER_A, 7);
  s.rod([[0, 0.62, -0.2], [0, 0.63, 0.14], [0, 0.73, 0.35]], 0.015, LACQUER_A, 7);
  s.rod([neck, head], 0.022, LACQUER_A, 7);
  for (const e of [-1, 1]) {
    s.rod([[0.012 * e, 0.3, -0.09], [0.045 * e, cy, back]], 0.009, LACQUER_A, 5);
    s.rod([[0.012 * e, 0.73, -0.24], [0.045 * e, cy, back]], 0.008, LACQUER_A, 5);
    s.rod([[0.03 * e, 0.6, 0.392], [0.045 * e, 0.5, 0.43], [0.045 * e, cy, front]], 0.011, LACQUER_A, 5);
    // Cranks and pedals.
    s.rod([[0.045 * e, 0.3, -0.09], [0.06 * e, 0.3 - 0.15 * e, -0.09 + 0.05 * e]], 0.009, STEEL, 5);
    const [py, pz] = [0.3 - 0.15 * e, -0.09 + 0.05 * e];
    s.box(e < 0 ? -0.15 : 0.06, e < 0 ? -0.06 : 0.15, py - 0.012, py + 0.012, pz - 0.035, pz + 0.035, RUBBER);
    // Carrier.
    s.rod([[0.055 * e, 0.72, -0.28], [0.055 * e, 0.72, -0.72]], 0.006, DARK, 4);
    s.rod([[0.055 * e, 0.72, -0.66], [0.05 * e, cy, back]], 0.005, DARK, 4);
  }
  for (const z of [-0.36, -0.5, -0.64, -0.72]) s.rod([[-0.055, 0.72, z], [0.055, 0.72, z]], 0.005, DARK, 4);
  s.disc(0.05, 0.3, -0.09, 0.085, 1, STEEL);
  s.disc(0.044, 0.3, -0.09, 0.085, -1, STEEL);
  s.box(0.034, 0.052, 0.33, 0.39, back + 0.02, -0.06, DARK);
  // Saddle.
  s.rod([seat, [0, 0.88, -0.288]], 0.013, STEEL, 6);
  s.box(-0.07, 0.07, 0.88, 0.93, -0.42, -0.26, RUBBER, '', 0.7);
  s.box(-0.028, 0.028, 0.885, 0.925, -0.26, -0.13, RUBBER, 'b', 0.7);
  // Handlebar with grips and brake levers.
  s.rod([head, [0, 0.95, 0.29]], 0.013, STEEL, 6);
  s.rod([[-0.235, 1, 0.17], [-0.17, 1, 0.24], [0, 0.95, 0.29], [0.17, 1, 0.24], [0.235, 1, 0.17]], 0.011, STEEL, 6);
  for (const e of [-1, 1]) s.rod([[0.195 * e, 1, 0.213], [0.24 * e, 1, 0.164]], 0.017, RUBBER, 6, true);
  // Basket: open box of dark wire.
  const [bx, by, bz]: readonly [number, number, number] = [0.14, 0.72, 0.42];
  for (const y of [0, 0.1, 0.2]) {
    const k = 0.86 + y * 0.7;
    s.rod([[-bx * k, by + y, bz], [bx * k, by + y, bz], [bx * k, by + y, bz + 0.22 * k], [-bx * k, by + y, bz + 0.22 * k], [-bx * k, by + y, bz]], 0.005, DARK, 4);
  }
  for (const x of [-1, -0.33, 0.33, 1]) {
    s.rod([[x * bx * 0.86, by, bz + 0.189], [x * bx, by + 0.2, bz + 0.22]], 0.004, DARK, 3);
    s.rod([[x * bx * 0.86, by, bz], [x * bx, by + 0.2, bz]], 0.004, DARK, 3);
    s.rod([[x * bx * 0.86, by, bz], [x * bx * 0.86, by, bz + 0.189]], 0.004, DARK, 3);
  }
  s.lathe(0, 0.6, 0.47, [[0, 0], [0.03, 0.015], [0.03, 0.055], [0, 0.07]], STEEL, 8);
  s.box(-0.025, 0.025, 0.62, 0.66, -0.765, -0.745, { colour: 0xb3141d, rough: 0.3, metal: 0 });
  // Kickstand.
  s.rod([[-0.03, 0.3, -0.16], [-0.12, 0.02, -0.2]], 0.008, STEEL, 5);
  return s.finish('bicycle');
}

const LIDS: readonly number[] = [0x4a5056, 0x1f74c0, 0x2f9152];
/** Three lettered bins below a small roof with a lit edge. */
export function buildRecycling(): BufferGeometry {
  const s = new Shape();
  const P = PAD_M;
  s.box(-1.08, 1.08, -SKIRT_M, P, -0.5, 0.5, CONCRETE, 'd');
  for (const x of [-1.0, 1.0]) {
    s.box(x - 0.03, x + 0.03, P, 2.1, -0.4, -0.34, DARK, 'dt');
    s.box(x - 0.03, x + 0.03, P, 1.96, 0.27, 0.33, DARK, 'dt');
  }
  // Slatted back wall.
  for (let i = 0; i < 9; i++) s.box(-0.97, 0.97, 0.24 + i * 0.185, 0.39 + i * 0.185, -0.385, -0.355, WOOD, 'lr');
  // Roof falls towards the front.
  const [y0, y1]: readonly [number, number] = [1.96, 2.1];
  const roof: Paint = { ...LACQUER_A, rough: 0.5 };
  s.quad([-1.08, y0 + 0.05, 0.53], [1.08, y0 + 0.05, 0.53], [1.08, y1 + 0.05, -0.5], [-1.08, y1 + 0.05, -0.5], roof);
  s.quad([-1.08, y1, -0.5], [1.08, y1, -0.5], [1.08, y0, 0.53], [-1.08, y0, 0.53], { ...WOOD, colour: 0x8c6340 });
  s.quad([1.08, y1, -0.5], [-1.08, y1, -0.5], [-1.08, y1 + 0.05, -0.5], [1.08, y1 + 0.05, -0.5], roof);
  s.quad([1.08, y0, 0.53], [1.08, y1, -0.5], [1.08, y1 + 0.05, -0.5], [1.08, y0 + 0.05, 0.53], roof);
  s.quad([-1.08, y1, -0.5], [-1.08, y0, 0.53], [-1.08, y0 + 0.05, 0.53], [-1.08, y1 + 0.05, -0.5], roof);
  // Lettered board along the front edge.
  s.box(-1.08, 1.08, y0 - 0.12, y0 + 0.06, 0.5, 0.53, CRIMSON, 'f');
  s.quad([-1.08, y0 - 0.12, 0.53], [1.08, y0 - 0.12, 0.53], [1.08, y0 + 0.06, 0.53], [-1.08, y0 + 0.06, 0.53], CRIMSON);
  s.quad([-0.72, y0 - 0.12, 0.534], [0.72, y0 - 0.12, 0.534], [0.72, y0 + 0.06, 0.534], [-0.72, y0 + 0.06, 0.534], { colour: 0xffffff, rough: 0.5, metal: 0, cell: CELLS.header });
  s.box(-0.9, 0.9, y0 - 0.03, y0 - 0.01, 0.44, 0.48, LAMP, 't');
  BIN_LABELS.forEach((label, i) => {
    const x = (i - 1) * 0.63;
    const [w, d, h]: readonly [number, number, number] = [0.28, 0.26, 0.92];
    const lid: Paint = { colour: LIDS[i]!, rough: 0.42, metal: 0.05 };
    s.box(x - w + 0.02, x + w - 0.02, P, P + 0.05, -d + 0.02, d - 0.02, DARK, 'dt');
    s.box(x - w, x + w, P + 0.05, h, -d, d, { ...STEEL, colour: 0xd4d7d8, rough: 0.45, metal: 0.4 }, 'dt', 0.7);
    s.quad([x - 0.19, 0.27, d + 0.003], [x + 0.19, 0.27, d + 0.003], [x + 0.19, 0.75, d + 0.003], [x - 0.19, 0.75, d + 0.003], { colour: 0xffffff, rough: 0.5, metal: 0, cell: CELLS[label.cell] });
    // Coloured lid with a sloping front and its opening.
    const [a, b]: readonly [number, number] = [h + 0.05, h + 0.27];
    s.box(x - w - 0.01, x + w + 0.01, h, a, -d - 0.01, d + 0.01, lid, 't');
    const [zf, zb]: readonly [number, number] = [d + 0.01, d - 0.13];
    const X = w + 0.01;
    s.quad([x - X, a, zf], [x + X, a, zf], [x + X, b, zb], [x - X, b, zb], lid);
    s.quad([x - X, b, zb], [x + X, b, zb], [x + X, b, -d - 0.01], [x - X, b, -d - 0.01], lid);
    s.quad([x + X, a, -d - 0.01], [x - X, a, -d - 0.01], [x - X, b, -d - 0.01], [x + X, b, -d - 0.01], lid);
    s.quad([x - X, a, -d - 0.01], [x - X, a, zf], [x - X, b, zb], [x - X, b, -d - 0.01], lid);
    s.quad([x + X, a, zf], [x + X, a, -d - 0.01], [x + X, b, -d - 0.01], [x + X, b, zb], lid);
    // Point on the sloping face: across, up the slope, and out of it.
    const on = (u: number, v: number, o: number): V3 => [x + u, a + (b - a) * v + o * 0.54, zf + (zb - zf) * v + o * 0.84];
    const mouth: Paint = { colour: 0x0c0d0e, rough: 0.9, metal: 0 };
    const hole = (hw: number, v0: number, v1: number): void => {
      const [fw, fv]: readonly [number, number] = [hw + 0.018, 0.08];
      s.quad(on(-fw, v0 - fv, 0.003), on(fw, v0 - fv, 0.003), on(fw, v1 + fv, 0.003), on(-fw, v1 + fv, 0.003), PAPER);
      s.quad(on(-hw, v0, 0.006), on(hw, v0, 0.006), on(hw, v1, 0.006), on(-hw, v1, 0.006), mouth);
    };
    if (i === 0) hole(0.17, 0.26, 0.76);
    else if (i === 1) hole(0.085, 0.2, 0.8);
    else {
      s.quad(on(-0.2, 0.36, 0.003), on(0.02, 0.36, 0.003), on(0.02, 0.62, 0.003), on(-0.2, 0.62, 0.003), PAPER);
      s.quad(on(-0.185, 0.43, 0.006), on(0.005, 0.43, 0.006), on(0.005, 0.55, 0.006), on(-0.185, 0.55, 0.006), mouth);
      s.quad(on(0.06, 0.24, 0.003), on(0.2, 0.24, 0.003), on(0.2, 0.76, 0.003), on(0.06, 0.76, 0.003), PAPER);
      s.quad(on(0.075, 0.31, 0.006), on(0.185, 0.31, 0.006), on(0.185, 0.69, 0.006), on(0.075, 0.69, 0.006), mouth);
    }
  });
  return s.finish('recycling_station');
}

/** Steel posts, timber beams and rafters over a paved floor, with a bench along the back and both ends. The front is open. */
export function buildPergola(): BufferGeometry {
  const s = new Shape();
  const P = PAD_M;
  const [X, Z]: readonly [number, number] = [1.92, 1.42];
  const H = PERGOLA_HEAD_M;
  const timber: Paint = { ...WOOD, colour: 0xffffff, ink: INK.a };
  s.box(-2.24, 2.24, -SKIRT_M, P, -1.74, 1.74, PAVING, 'd');
  for (const x of [-X, X]) {
    for (const z of [-Z, Z]) {
      s.box(x - 0.055, x + 0.055, P, H, z - 0.055, z + 0.055, DARK, 'dt');
      s.box(x - 0.11, x + 0.11, P, P + 0.015, z - 0.11, z + 0.11, STEEL, 'd');
      // Knee braces along the beam.
      const e = x < 0 ? 1 : -1;
      s.rod([[x + e * 0.05, H - 0.45, z], [x + e * 0.45, H - 0.02, z]], 0.018, DARK, 6);
    }
  }
  for (const z of [-Z, Z]) for (const o of [-0.075, 0.075]) s.box(-2.26, 2.26, H, H + 0.19, z + o - 0.022, z + o + 0.022, timber);
  for (let i = 0; i < 12; i++) {
    const x = -2.09 + i * 0.38;
    s.box(x - 0.022, x + 0.022, H + 0.15, H + 0.31, -1.76, 1.76, timber);
  }
  for (let i = 0; i < 13; i++) {
    const z = -1.62 + i * 0.27;
    s.box(-2.24, 2.24, H + 0.31, H + 0.345, z - 0.022, z + 0.022, timber);
  }
  // Light strips on the inner side of the beams.
  for (const e of [-1, 1]) s.box(-1.7, 1.7, H + 0.03, H + 0.055, e < 0 ? -Z + 0.098 : Z - 0.118, e < 0 ? -Z + 0.118 : Z - 0.098, LAMP);
  const bench = (length: number): void => {
    const L = length / 2;
    for (const x of [-L + 0.2, L - 0.2]) {
      s.box(x - 0.025, x + 0.025, 0, 0.4, -0.18, -0.13, DARK, 'dt');
      s.box(x - 0.025, x + 0.025, 0, 0.4, 0.13, 0.18, DARK, 'dt');
      s.box(x - 0.025, x + 0.025, 0.37, 0.41, -0.2, 0.2, DARK, 't');
    }
    for (let i = 0; i < 4; i++) s.box(-L, L, 0.41, 0.445, -0.215 + i * 0.112, -0.121 + i * 0.112, timber);
  };
  s.at(0, P, -1.2, 0, () => { bench(3.2); });
  for (const x of [-1.68, 1.68]) s.at(x, P, 0.22, Math.PI / 2, () => { bench(1.9); });
  // Low table in the middle.
  for (let i = 0; i < 4; i++) s.box(-0.5, 0.5, P + 0.4, P + 0.43, -0.23 + i * 0.12, -0.12 + i * 0.12, timber);
  for (const x of [-0.42, 0.42]) s.box(x - 0.025, x + 0.025, P, P + 0.4, -0.2, 0.22, DARK, 'dt');
  cup(s, 0.2, P + 0.43, 0.05, CRIMSON);
  return s.finish('pergola');
}
