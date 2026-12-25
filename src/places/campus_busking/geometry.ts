/**
 * Shapes of 'campus_busking' in the frame of a stage, metres. +z points at the audience.
 *   buildProps   amplifier, boom microphone, music stand with clip lamp, stool, cajon, guitar on its stand, tip case, coins, cable
 *   buildPrints  everything that shows a part of the atlas: board, banner, sheet, rug, cloth of the amplifier, notes, card
 *   buildVeil    the pool of light on the ground and the covers that lie over the things in the rain
 * Whatever touches the ground ends SKIRT_M below it, so that no gap shows where the ground is not quite even.
 */
import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three/webgpu';
import { BANNER_PART, boardPart, CARD_PART, GRILLE_PART, NOTE_PART, partUv, RUG_PART, scorePart } from './atlas.ts';
import type { Part } from './atlas.ts';
import { coat, drape, Mould } from './mould.ts';
import type { Coat, Outline, V } from './mould.ts';

export const SKIRT_M = 0.06;
export const STAGE_HEIGHT_M = 1.62;

const BLACK = coat('#1d1e20', 0.45, 0.6);
const RUBBER = coat('#141414', 0.9, 0);
const STEEL = coat('#b9bdc0', 0.3, 0.9);
const BRASS = coat('#c69a4b', 0.32, 0.85);
const TWEED = coat('#8e6b3f', 0.85, 0);
const PANEL = coat('#2a2422', 0.4, 0.3);
const OAK = coat('#b5814c', 0.6, 0);
const BIRCH = coat('#d1a468', 0.62, 0);
const SPRUCE = coat('#d99a4e', 0.28, 0);
const ROSEWOOD = coat('#5a2f1c', 0.35, 0);
const EBONY = coat('#221712', 0.4, 0);
const LEATHER = coat('#3a2a22', 0.55, 0);
const VELVET = coat('#8b0f2a', 0.95, 0);
const GOLD = coat('#e2b34c', 0.25, 0.9);
const SILVER = coat('#d5d8da', 0.25, 0.9);
const BULB = coat('#ffd9a0', 0.4, 0, 1);
const DIODE = coat('#ff4a30', 0.4, 0, 0, 1);

const GUITAR: Outline = [[0, 0], [0.012, 0.08], [0.05, 0.145], [0.11, 0.18], [0.17, 0.185], [0.23, 0.168], [0.28, 0.138], [0.32, 0.125], [0.36, 0.128], [0.41, 0.142], [0.45, 0.14], [0.48, 0.115], [0.498, 0.06], [0.5, 0]];
const CASE: Outline = [[0, 0], [0.004, 0.09], [0.04, 0.155], [0.12, 0.2], [0.2, 0.205], [0.28, 0.185], [0.36, 0.155], [0.44, 0.158], [0.52, 0.16], [0.57, 0.13], [0.61, 0.085], [0.68, 0.075], [1.02, 0.08], [1.03, 0.06], [1.03, 0]];

function finished(g: BufferGeometry, name: string): BufferGeometry {
  g.name = 'campus_busking.' + name;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
const attributes = (g: BufferGeometry, list: Readonly<Record<string, readonly [values: number[], size: number]>>): BufferGeometry => {
  for (const [name, [values, size]] of Object.entries(list)) g.setAttribute(name, new Float32BufferAttribute(values, size));
  return g;
};

/** Where things stand: x, z and turn about y. */
export const AMP = { x: -0.9, z: -0.46, turn: 0.22, w: 0.52, d: 0.27, h: 0.46 } as const;
export const CASE_AT = { x: 1.06, z: 0.56 } as const;
const STAND = { x: -0.34, z: 0.1 } as const;
/** The desk of the music stand leans back towards the busker, who sits at z = -0.42. */
const DESK = { y: 1.02, lean: 0.42 } as const;
export const BOARD = { x: -0.93, z: 0.5, turn: 0.16, w: 0.46, h: 0.622, lean: 0.17 } as const;
const GUITAR_AT = { x: 0.66, z: -0.48, turn: -0.3, lean: 0.2 } as const;

/** Where the bulb of the clip lamp hangs. */
const BULB_AT: V = [-0.265, 1.5, 0.12];
/**
 * What the clip lamp lights up without being a light: every corner that looks towards the bulb gets a small share of its glow, less with the
 * distance. The bulb itself keeps the whole.
 */
function shine(position: readonly number[], normal: readonly number[], finish: number[]): void {
  for (let i = 0; i < position.length / 3; i++) {
    const [x, y, z] = [BULB_AT[0] - position[i * 3], BULB_AT[1] - position[i * 3 + 1], BULB_AT[2] - position[i * 3 + 2]];
    const d = Math.hypot(x, y, z);
    const facing = Math.max(0, (x * normal[i * 3] + y * normal[i * 3 + 1] + z * normal[i * 3 + 2]) / Math.max(d, 1e-6));
    finish[i * 4 + 2] = Math.max(finish[i * 4 + 2], (0.03 + 0.2 * facing) / (1 + (d / 0.9) ** 2));
  }
}

function tripod(m: Mould, x: number, z: number, reach: number, hub: number, turn: number, k: Coat): void {
  for (let i = 0; i < 3; i++) {
    const a = turn + (i * Math.PI * 2) / 3;
    const foot: V = [x + Math.sin(a) * reach, 0.012, z + Math.cos(a) * reach];
    m.rod([x, hub, z], foot, 0.009, k);
    m.rod([foot[0], 0.022, foot[2]], [foot[0], -SKIRT_M, foot[2]], 0.014, RUBBER);
  }
}

export function buildProps(): BufferGeometry {
  const m = new Mould();
  // Amplifier: tweed box, dark panel with knobs, brass corners, leather handle and the lamp that shows it is on.
  m.at(AMP.x, 0, AMP.z, AMP.turn);
  const { w, d, h } = AMP;
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.box((x * (w - 0.08)) / 2, (z * (d - 0.07)) / 2, 0.05, 0.05, -SKIRT_M, 0.035, RUBBER);
  m.box(0, 0, w, d, 0.03, h, TWEED);
  m.box(0, d / 2, w - 0.05, 0.012, h - 0.085, h - 0.02, PANEL);
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0.03, h - 0.045]) m.box((x * (w - 0.036)) / 2, (z * (d - 0.036)) / 2, 0.042, 0.042, y - 0.003, y + 0.048, BRASS);
  for (let i = 0; i < 5; i++) m.rod([-0.17 + i * 0.065, h - 0.052, d / 2 + 0.004], [-0.17 + i * 0.065, h - 0.052, d / 2 + 0.026], 0.014, i === 0 ? BRASS : STEEL, 10, 0.011);
  m.rod([0.19, h - 0.052, d / 2 + 0.004], [0.19, h - 0.052, d / 2 + 0.02], 0.011, DIODE, 10, 0.007);
  m.path([[-0.11, h, 0], [-0.09, h + 0.035, 0], [0.09, h + 0.035, 0], [0.11, h, 0]], 0.012, LEATHER);

  // Boom microphone. The arm reaches from its stand to where the busker sings.
  m.at();
  tripod(m, 0.4, 0.02, 0.2, 0.16, 0.5, BLACK);
  m.rod([0.4, 0.1, 0.02], [0.4, 1.08, 0.02], 0.011, BLACK);
  m.rod([0.4, 1.06, 0.02], [0.4, 1.12, 0.02], 0.022, STEEL);
  m.rod([0.6, 0.98, 0.1], [0.12, 1.21, -0.1], 0.008, BLACK);
  m.rod([0.6, 0.98, 0.1], [0.54, 1.009, 0.075], 0.022, BLACK);
  m.rod([0.12, 1.21, -0.1], [0.075, 1.19, -0.19], 0.016, BLACK, 10, 0.02);
  m.rod([0.075, 1.19, -0.19], [0.055, 1.182, -0.232], 0.027, STEEL, 12, 0.022);
  m.path([[0.42, 1.0, 0.03], [0.425, 0.3, 0.035], [0.3, 0.012, 0.12], [-0.1, 0.012, -0.1], [-0.5, 0.012, -0.2], [-0.62, 0.012, -0.34], [-0.7, 0.05, -0.46]], 0.005, RUBBER);

  // Music stand. Its desk carries the sheet for the busker and, on the other side, the banner for the audience.
  tripod(m, STAND.x, STAND.z, 0.19, 0.2, 0.2, BLACK);
  m.rod([STAND.x, 0.12, STAND.z], [STAND.x, DESK.y, STAND.z], 0.01, BLACK);
  m.at(STAND.x, DESK.y, STAND.z, Math.PI, -DESK.lean);
  m.box(0, 0, 0.5, 0.012, -0.03, 0.33, BLACK);
  m.box(0, 0.03, 0.5, 0.05, -0.034, -0.022, BLACK);
  // Clip lamp on the upper edge: clamp, gooseneck and a shade that looks down on the sheet.
  m.box(-0.16, 0, 0.05, 0.04, 0.31, 0.36, BLACK);
  m.path([[-0.16, 0.35, 0], [-0.17, 0.44, 0.01], [-0.15, 0.5, 0.05], [-0.1, 0.52, 0.11]], 0.006, STEEL);
  m.rod([-0.1, 0.525, 0.11], [-0.075, 0.46, 0.17], 0.02, BRASS, 14, 0.052);
  m.rod([-0.0765, 0.464, 0.1664], [-0.071, 0.45, 0.179], 0.043, BULB, 14, 0.03);

  // Folding stool, cajon.
  m.at(0.05, 0, -0.42, 0.3);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    m.rod([Math.cos(a) * 0.17, -SKIRT_M, Math.sin(a) * 0.17], [Math.cos(a) * -0.09, 0.5, Math.sin(a) * 0.1], 0.011, STEEL);
  }
  m.rod([0, 0.49, 0], [0, 0.52, 0], 0.165, BLACK, 20);
  m.rod([0, 0.52, 0], [0, 0.55, 0], 0.17, LEATHER, 20, 0.15);
  m.at(-0.4, 0, -0.6, 0.1);
  m.box(0, 0, 0.29, 0.28, 0.018, 0.47, BIRCH);
  m.box(0, 0.142, 0.275, 0.008, 0.026, 0.462, OAK);
  m.rod([0, 0.24, -0.139], [0, 0.24, -0.143], 0.06, EBONY, 18);
  for (const x of [-0.11, 0.11]) for (const z of [-0.1, 0.1]) m.rod([x, 0.02, z], [x, -SKIRT_M, z], 0.018, RUBBER);

  // Guitar on its stand.
  m.at(GUITAR_AT.x, 0, GUITAR_AT.z, GUITAR_AT.turn);
  for (const x of [-0.13, 0.13]) {
    m.path([[x, -SKIRT_M, 0.13], [x * 0.7, 0.1, 0.0], [x * 0.35, 0.56, -0.19]], 0.009, BLACK);
    m.path([[x * 0.7, 0.1, 0.0], [x * 0.7, 0.085, 0.13], [x * 0.7, 0.12, 0.14]], 0.009, RUBBER);
  }
  m.path([[0, 0.56, -0.19], [0, -SKIRT_M, -0.21]], 0.009, BLACK);
  m.at(GUITAR_AT.x, 0.1, GUITAR_AT.z + 0.07, GUITAR_AT.turn, -GUITAR_AT.lean);
  m.slab(GUITAR, -0.05, 0.045, SPRUCE, ROSEWOOD);
  m.rod([0, 0.315, 0.0452], [0, 0.315, 0.0466], 0.056, BRASS, 24);
  m.rod([0, 0.315, 0.0466], [0, 0.315, 0.0475], 0.048, EBONY, 24);
  m.box(0, 0.053, 0.15, 0.014, 0.135, 0.165, EBONY);
  m.box(0, 0.035, 0.05, 0.026, 0.48, 0.86, ROSEWOOD);
  m.box(0, 0.052, 0.054, 0.01, 0.375, 0.86, EBONY);
  m.box(0, 0.028, 0.07, 0.018, 0.86, 1.02, ROSEWOOD);
  for (let i = 0; i < 6; i++) {
    m.box(-0.02 + i * 0.008, 0.0605, 0.0012, 0.0012, 0.15, 0.875, STEEL);
    const side = i < 3 ? -1 : 1;
    m.rod([side * 0.03, 0.89 + (i % 3) * 0.045, 0.028], [side * 0.052, 0.89 + (i % 3) * 0.045, 0.028], 0.007, GOLD);
  }

  // The open case with its velvet, on its back with the neck to the left, and what people have thrown in.
  m.at(CASE_AT.x, 0.012, CASE_AT.z, 0, -Math.PI / 2, Math.PI / 2);
  m.tray(CASE, 0.1, 0.014, LEATHER, VELVET, BRASS);
  // The lid leans back behind the tray, its lower edge on the hinges.
  m.at(CASE_AT.x, 0.3, CASE_AT.z - 0.235, 0, -0.2, Math.PI / 2);
  m.tray(CASE.map(([a, k]) => [a, k * 0.98] as const), 0.05, 0.012, LEATHER, VELVET, BRASS);
  m.at();
  for (const x of [0.1, 0.5, 0.95]) m.box(x, CASE_AT.z, 0.05, 0.05, -SKIRT_M, 0.014, RUBBER);
  // Coins lie where a simple series throws them.
  for (let i = 0; i < 26; i++) {
    const x = 0.6 + 0.36 * ((i * 0.618) % 1);
    const z = CASE_AT.z - 0.11 + 0.22 * ((i * 0.381 + 0.17) % 1);
    const y = 0.027 + (i % 4) * 0.0028;
    m.rod([x, y, z], [x + 0.001, y + 0.003, z], i % 3 === 0 ? 0.0135 : 0.0115, i % 3 === 0 ? SILVER : GOLD, 12);
  }

  // Frame of the chalk board: two oak legs that lean against each other.
  m.at(BOARD.x, 0, BOARD.z, BOARD.turn);
  for (const x of [-1, 1]) {
    m.rod([x * (BOARD.w / 2 - 0.012), -SKIRT_M, 0.1], [x * (BOARD.w / 2 - 0.012), 0.72, -0.024], 0.013, OAK, 6);
    m.rod([x * (BOARD.w / 2 - 0.03), -SKIRT_M, -0.17], [x * (BOARD.w / 2 - 0.03), 0.7, -0.034], 0.011, OAK, 6);
  }
  m.rod([-BOARD.w / 2, 0.715, -0.027], [BOARD.w / 2, 0.715, -0.027], 0.011, BRASS, 6);
  m.at(BOARD.x, 0.4, BOARD.z, BOARD.turn, -BOARD.lean);
  m.box(0, 0.043, BOARD.w, 0.014, -BOARD.h / 2, BOARD.h / 2, PANEL);
  shine(m.position, m.normal, m.finish);
  return finished(attributes(new BufferGeometry(), { position: [m.position, 3], normal: [m.normal, 3], color: [m.colour, 3], aFinish: [m.finish, 4] }), 'props');
}

/** aStep is what the texture moves from one stage to the next. aLit is the share of the lamp's light that falls on the print. */
export function buildPrints(): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const extra: number[] = [];
  const m = new Matrix4();
  const n = new Vector3();
  const v = new Vector3();
  /** A flat picture, w wide and h high around the middle of the matrix, that looks towards its +z. */
  const lay = (part: Part, w: number, h: number, step: number, lit: number): void => {
    const { u0, u1, v0, v1 } = partUv(part);
    n.set(0, 0, 1).transformDirection(m);
    for (const [x, y, a, b] of [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, -1, u0, v0], [1, 1, u1, v1], [-1, 1, u0, v1]] as const) {
      position.push(...v.set((x * w) / 2, (y * h) / 2, 0).applyMatrix4(m).toArray());
      normal.push(n.x, n.y, n.z);
      uv.push(a, b);
      extra.push(step, lit);
    }
  };
  const turn = (y: number, x = 0, z = 0): Matrix4 => m.makeRotationY(y).multiply(new Matrix4().makeRotationX(x)).multiply(new Matrix4().makeRotationZ(z));
  const local = (x: number, y: number, z: number): void => { m.multiply(new Matrix4().makeTranslation(x, y, z)); };

  turn(0, -Math.PI / 2).setPosition(-0.02, 0.022, -0.22);
  lay(RUG_PART, 1.86, 1.12, 0, 0.5);
  turn(AMP.turn).setPosition(AMP.x, 0, AMP.z);
  local(0, 0.2, AMP.d / 2 + 0.003);
  lay(GRILLE_PART, AMP.w - 0.06, 0.3, 0, 0.15);
  // On the desk: two pages for the busker, the banner for the audience.
  turn(Math.PI, -DESK.lean).setPosition(STAND.x, DESK.y, STAND.z);
  local(0, 0.15, 0.0075);
  lay(scorePart(0), 0.44, 0.31, 2, 1);
  turn(0, DESK.lean).setPosition(STAND.x, DESK.y, STAND.z);
  local(0, 0.15, 0.0075);
  lay(BANNER_PART, 0.47, 0.33, 0, 0.55);
  turn(BOARD.turn, -BOARD.lean).setPosition(BOARD.x, 0.4, BOARD.z);
  local(0, 0, 0.052);
  lay(boardPart(0), BOARD.w, BOARD.h, 1, 0.6);
  // Paper money and the card in the case.
  for (const [x, z, y, a, lean] of [[0.7, 0.5, 0.042, 0.4, 0.06], [0.85, 0.62, 0.046, -0.7, -0.05], [0.78, 0.58, 0.05, 1.9, 0.04], [0.9, 0.49, 0.054, 2.7, -0.07], [0.62, 0.6, 0.048, 0.1, 0.05]] as const) {
    turn(a, -Math.PI / 2 + lean).setPosition(x, y, z);
    lay(NOTE_PART, 0.13, 0.065, 0, 0.35);
  }
  turn(-0.12, -0.2).setPosition(0.86, 0.2, 0.375);
  lay(CARD_PART, 0.15, 0.15, 0, 0.4);
  return finished(attributes(new BufferGeometry(), { position: [position, 3], normal: [normal, 3], uv: [uv, 2], aPrint: [extra, 2] }), 'prints');
}

/** aVeil.x is the strength of the pool of light, aVeil.y is 1 on the rain covers. */
export function buildVeil(): BufferGeometry {
  const m = new Mould();
  const warm = coat('#ffc27a', 1, 0);
  const sides = 40;
  const [cx, cz, rx, rz] = [-0.18, -0.1, 1.1, 0.78];
  const strength: number[] = [];
  const rim = (r: number, i: number): V => [cx + Math.cos((i / sides) * Math.PI * 2) * rx * r, 0.026, cz - Math.sin((i / sides) * Math.PI * 2) * rz * r];
  for (const [from, to, a, b] of [[0, 0.35, 1, 0.8], [0.35, 0.7, 0.8, 0.28], [0.7, 1, 0.28, 0]] as const) for (let i = 0; i < sides; i++) {
    if (from > 0) {
      m.tri(rim(from, i), rim(to, i), rim(to, i + 1), warm);
      m.tri(rim(from, i), rim(to, i + 1), rim(from, i + 1), warm);
      strength.push(a, b, b, a, b, a);
    } else {
      m.tri([cx, 0.026, cz], rim(to, i), rim(to, i + 1), warm);
      strength.push(a, b, b);
    }
  }
  const pool = strength.length;
  const tarp = coat('#274b66', 0.35, 0);
  drape(m, -0.73, -0.51, 1.02, 0.5, 0.51, tarp);
  drape(m, 0.55, 0.51, 1.12, 0.62, 0.53, tarp);
  drape(m, 0.66, -0.5, 0.4, 0.42, 1.12, tarp);
  const veil: number[] = [];
  for (let i = 0; i < m.position.length / 3; i++) veil.push(i < pool ? strength[i] : 0, i < pool ? 0 : 1);
  return finished(attributes(new BufferGeometry(), { position: [m.position, 3], normal: [m.normal, 3], color: [m.colour, 3], aVeil: [veil, 2] }), 'veil');
}
