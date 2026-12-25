/**
 * The four parts of a board, each drawn with one instanced mesh:
 *   frame    crimson steel posts and rails, oak trim, concrete feet, lamp housings and pins (vertex colours)
 *   cork     the pin board
 *   posters  posters, small notes, name signs and lamp lenses on both sides (atlas)
 *   glass    two panes of the roof
 *
 * Metres, feet at y = 0, front towards +z. Posts and feet reach FOOT_DEPTH_M into the ground, for places with a slope.
 */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, SphereGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL_PX, LAMP_PART, LIGHT_BOARD_V, POSTER_PART, SIGN_PART, notePart } from './textures.ts';
import type { CellPart } from './textures.ts';

export const BOARD_HEIGHT_M = 2.66;
export const FOOT_DEPTH_M = 0.45;
/** Half the distance between the posts. */
export const POST_X_M = 1.42;

const PANEL = { half: 1.36, low: 0.76, high: 2.08, deep: 0.022 } as const;
const RIDGE_Y = 2.62;
const EAVE_Y = 2.5;
const EAVE_Z = 0.46;

const STEEL = 0x8b0029;
const STEEL_DARK = 0x5e001c;
const OAK = 0x9c6b38;
const CONCRETE = 0x9a968d;
const HOUSING = 0x2b2628;
const PINS = [0xc2182f, 0xf0b429, 0x2f6db5] as const;

function painted(geometry: BufferGeometry, hex: number): BufferGeometry {
  const g = geometry.toNonIndexed();
  geometry.dispose();
  g.deleteAttribute('uv');
  const n = g.attributes.position!.count;
  const c = new Color(hex);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}
const box = (hex: number, w: number, h: number, d: number, x: number, y: number, z: number, tiltX = 0): BufferGeometry =>
  painted(new BoxGeometry(w, h, d).rotateX(tiltX).translate(x, y, z), hex);
const post = (hex: number, r: number, low: number, high: number, x: number, z: number): BufferGeometry =>
  painted(new CylinderGeometry(r, r, high - low, 10).translate(x, (low + high) / 2, z), hex);
const bar = (hex: number, r: number, length: number, y: number, z: number): BufferGeometry =>
  painted(new CylinderGeometry(r, r, length, 8).rotateZ(Math.PI / 2).translate(0, y, z), hex);

function merged(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('campus_boards: the parts of ' + name + ' do not fit together');
  g.name = 'campus_boards.' + name;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// ---- what hangs where

interface Sheet {
  /** Added to the index of the board, so 0 is its own poster. */
  readonly cell: number;
  /** Number of a small note, or null for a poster. */
  readonly note: number | null;
  /** Middle and height on the board, metres. */
  readonly x: number;
  readonly y: number;
  readonly h: number;
  /** Radians. */
  readonly turn: number;
  /** Sheets with a higher number lie on top. */
  readonly layer: number;
}
const poster = (cell: number, x: number, y: number, h: number, turn: number, layer = 0): Sheet => ({ cell, note: null, x, y, h, turn, layer });
const note = (cell: number, n: number, x: number, y: number, turn: number): Sheet => ({ cell, note: n, x, y, h: 0.2, turn, layer: 2 });

const FRONT: readonly Sheet[] = [
  poster(0, -0.87, 1.42, 1.18, 0.012),
  poster(3, -0.16, 1.75, 0.6, -0.03), poster(1, 0.34, 1.73, 0.61, 0.02, 1), poster(6, 0.85, 1.755, 0.59, -0.014),
  poster(5, -0.15, 1.1, 0.6, 0.026), poster(7, 0.35, 1.085, 0.6, -0.022), poster(2, 0.85, 1.1, 0.61, 0.018, 1),
  note(0, 0, 1.22, 1.9, 0.09), note(0, 1, 1.23, 1.63, -0.07), note(1, 2, 1.215, 1.34, 0.05), note(2, 3, 1.225, 1.0, -0.1),
  note(3, 0, 0.09, 1.5, 0.12), note(0, 3, 0.595, 1.49, -0.08),
];
const BACK: readonly Sheet[] = [
  poster(0, 0.87, 1.42, 1.18, -0.014),
  poster(4, 0.16, 1.74, 0.6, 0.024), poster(6, -0.34, 1.755, 0.59, -0.02), poster(2, -0.85, 1.74, 0.61, 0.014, 1),
  poster(1, 0.15, 1.1, 0.6, -0.018, 1), poster(3, -0.35, 1.09, 0.6, 0.026), poster(5, -0.85, 1.1, 0.6, -0.022),
  note(0, 2, -1.22, 1.86, -0.08), note(4, 1, -1.225, 1.55, 0.06), note(5, 0, -1.215, 1.2, -0.05),
  note(6, 3, -0.095, 1.5, 0.1), note(2, 1, -0.6, 1.49, -0.12),
];
const partOf = (s: Sheet): CellPart => (s.note === null ? POSTER_PART : notePart(s.note));
const widthOf = (s: Sheet): number => (s.h * partOf(s)[2]) / partOf(s)[3];
const surfaceZ = (layer: number): number => PANEL.deep + 0.004 + layer * 0.005;

export function buildFrame(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * POST_X_M;
    parts.push(
      post(STEEL, 0.045, -FOOT_DEPTH_M, RIDGE_Y - 0.02, x, 0),
      painted(new SphereGeometry(0.05, 10, 6).translate(x, RIDGE_Y - 0.01, 0), STEEL_DARK),
      box(CONCRETE, 0.3, FOOT_DEPTH_M + 0.1, 0.42, x, (0.1 - FOOT_DEPTH_M) / 2, 0),
      box(STEEL_DARK, 0.17, 0.025, 0.2, x, 0.112, 0),
    );
  }
  // Rails around the board, and the plate of the name sign above it.
  const span = POST_X_M * 2;
  parts.push(
    box(STEEL, span, 0.07, 0.07, 0, PANEL.low - 0.035, 0),
    box(STEEL, span, 0.07, 0.07, 0, PANEL.high + 0.035, 0),
    box(STEEL, 2.12, 0.27, 0.045, 0, 2.285, 0),
    bar(STEEL_DARK, 0.018, span, 0.42, 0),
  );
  // Oak trim on both faces.
  for (const face of [-1, 1]) {
    const z = face * 0.034;
    for (const y of [PANEL.low + 0.018, PANEL.high - 0.018]) parts.push(box(OAK, PANEL.half * 2, 0.036, 0.03, 0, y, z));
    for (const x of [-1, 1]) parts.push(box(OAK, 0.036, PANEL.high - PANEL.low, 0.03, x * (PANEL.half - 0.018), (PANEL.low + PANEL.high) / 2, z));
  }
  // Roof: ridge, eaves and rafters.
  parts.push(bar(STEEL, 0.026, 3.1, RIDGE_Y, 0));
  const slope = Math.atan2(RIDGE_Y - EAVE_Y, EAVE_Z);
  const rafter = Math.hypot(RIDGE_Y - EAVE_Y, EAVE_Z);
  for (const face of [-1, 1]) {
    parts.push(bar(STEEL, 0.016, 3.16, EAVE_Y - 0.012, face * EAVE_Z));
    for (const x of [-POST_X_M, 0, POST_X_M]) parts.push(box(STEEL, 0.03, 0.03, rafter, x, (RIDGE_Y + EAVE_Y) / 2 - 0.02, (face * EAVE_Z) / 2, face * slope));
    parts.push(box(HOUSING, 2.5, 0.035, 0.08, 0, LAMP.y + 0.022, face * LAMP.z));
  }
  // A pin at the head of every sheet.
  for (const [sheets, face] of [[FRONT, 1], [BACK, -1]] as const) {
    sheets.forEach((s, i) => {
      const up = s.h / 2 - 0.02;
      const x = face * (s.x - Math.sin(s.turn) * up);
      const pin = new CylinderGeometry(0.0085, 0.006, 0.016, 6).rotateX(face * Math.PI / 2);
      parts.push(painted(pin.translate(x, s.y + Math.cos(s.turn) * up, face * (surfaceZ(s.layer) + 0.008)), PINS[i % PINS.length]!));
    });
  }
  return merged(parts, 'frame');
}

/** The lamp hangs below the rafters on both sides and shines down at the board. */
const LAMP = { y: 2.482, z: 0.26, half: 1.2 } as const;

interface Corner { readonly x: number; readonly y: number; readonly z: number; readonly u: number; readonly v: number }
type Four = readonly [Corner, Corner, Corner, Corner];

/** Collects flat pieces with two sets of coordinates and, for pieces of the atlas, their cell and glow. */
class Sheets {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly light: number[] = [];
  readonly cell: number[] = [];
  readonly glow: number[] = [];

  /** Corners run against the clock, seen from the front, from the lower left. */
  add(corners: Four, normal: readonly [number, number, number], cell: number, glow: number, lamp = false): void {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const c = corners[i]!;
      this.position.push(c.x, c.y, c.z);
      this.normal.push(...normal);
      this.uv.push(c.u, c.v);
      const across = (c.x + PANEL.half) / (PANEL.half * 2);
      const up = Math.max(0, Math.min(1, (c.y - PANEL.low) / (PANEL.high - PANEL.low)));
      this.light.push(Math.max(0, Math.min(1, across)), lamp ? 1 : up * LIGHT_BOARD_V);
      this.cell.push(cell);
      this.glow.push(glow);
    }
  }

  build(name: string, atlas: boolean): BufferGeometry {
    const g = new BufferGeometry();
    g.name = 'campus_boards.' + name;
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('uv1', new Float32BufferAttribute(this.light, 2));
    if (atlas) {
      g.setAttribute('aCell', new Float32BufferAttribute(this.cell, 1));
      g.setAttribute('aGlow', new Float32BufferAttribute(this.glow, 1));
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Keeps half a pixel away from the edge of a part, where its neighbour would show. */
const INSET = 0.75;
/** Corners of a part of the atlas in its cell: u to the right and v up, 0..1. */
function partUv([x, y, w, h]: CellPart): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + INSET) / CELL_PX, u1: (x + w - INSET) / CELL_PX, v0: 1 - (y + h - INSET) / CELL_PX, v1: 1 - (y + INSET) / CELL_PX };
}

export function buildPosters(): BufferGeometry {
  const out = new Sheets();
  for (const [sheets, face] of [[FRONT, 1], [BACK, -1]] as const) {
    const normal = [0, 0, face] as const;
    for (const s of sheets) {
      const { u0, u1, v0, v1 } = partUv(partOf(s));
      const a = widthOf(s) / 2;
      const b = s.h / 2;
      const sin = Math.sin(s.turn);
      const cos = Math.cos(s.turn);
      const at = (p: number, q: number, u: number, v: number): Corner => ({ x: face * (s.x + p * cos - q * sin), y: s.y + p * sin + q * cos, z: face * surfaceZ(s.layer), u, v });
      out.add([at(-a, -b, u0, v0), at(a, -b, u1, v0), at(a, b, u1, v1), at(-a, b, u0, v1)], normal, s.cell, 1);
    }
    // The lettering of the sign is stored upright: its left end is at the bottom of the cell.
    const { u0, u1, v0, v1 } = partUv(SIGN_PART);
    const z = face * 0.026;
    const y0 = 2.16;
    const y1 = 2.41;
    out.add([
      { x: face * -1, y: y0, z, u: u1, v: v0 }, { x: face, y: y0, z, u: u1, v: v1 },
      { x: face, y: y1, z, u: u0, v: v1 }, { x: face * -1, y: y1, z, u: u0, v: v0 },
    ], normal, 0, 1.2);

    // Lens of the lamp, tilted towards the board.
    const lens = partUv(LAMP_PART);
    const near = { y: LAMP.y + 0.012, z: face * (LAMP.z - 0.034) };
    const far = { y: LAMP.y - 0.006, z: face * (LAMP.z + 0.034) };
    const length = Math.hypot(far.y - near.y, far.z - near.z);
    out.add([
      { x: face * -LAMP.half, ...near, u: lens.u0, v: lens.v0 }, { x: face * LAMP.half, ...near, u: lens.u1, v: lens.v0 },
      { x: face * LAMP.half, ...far, u: lens.u1, v: lens.v1 }, { x: face * -LAMP.half, ...far, u: lens.u0, v: lens.v1 },
    ], [0, -Math.abs(far.z - near.z) / length, (face * (far.y - near.y)) / length], 0, 3, true);
  }
  return out.build('posters', true);
}

/** Metres of board per tile of cork. */
const CORK_TILE_M = 0.55;
export function buildCork(): BufferGeometry {
  const out = new Sheets();
  for (const face of [1, -1]) {
    // In rows, so that the light falls off smoothly.
    const rows = 6;
    for (let i = 0; i < rows; i++) {
      const y0 = PANEL.low + ((PANEL.high - PANEL.low) * i) / rows;
      const y1 = PANEL.low + ((PANEL.high - PANEL.low) * (i + 1)) / rows;
      const at = (x: number, y: number): Corner => ({ x: face * x, y, z: face * PANEL.deep, u: x / CORK_TILE_M, v: y / CORK_TILE_M });
      out.add([at(-PANEL.half, y0), at(PANEL.half, y0), at(PANEL.half, y1), at(-PANEL.half, y1)], [0, 0, face], 0, 1);
    }
  }
  return out.build('cork', false);
}

export function buildGlass(): BufferGeometry {
  const slope = Math.atan2(RIDGE_Y - EAVE_Y, EAVE_Z);
  const length = Math.hypot(RIDGE_Y - EAVE_Y, EAVE_Z) + 0.02;
  const panes = [-1, 1].map((face) => new BoxGeometry(3.12, 0.012, length).rotateX(face * slope).translate(0, (RIDGE_Y + EAVE_Y) / 2 + 0.024, (face * EAVE_Z) / 2));
  return merged(panes, 'glass');
}
