/**
 * Shapes of `science_beophu_craft`. The front looks towards +z and things on walls have the wall at z = 0.
 * Corners carry position, normal and two packed attributes:
 *   aMap    u and v in the atlas, metalness, 1 where the instance chooses the atlas cell
 *   aPaint  colour and roughness
 */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { ATLAS_H, ATLAS_W, BEOPHU_CELLS, bladeCell, fasciaCell, SCIENCE_CELLS, totemCell } from './atlas.ts';
import type { Rect } from './atlas.ts';
import { PANEL } from './sites.ts';

type V3 = readonly [number, number, number];
interface Paint { readonly colour: number; readonly rough: number; readonly metal: number }
/** How far the footing of a totem goes on below the ground, metres. */
export const SKIRT_M = 0.4;

const STEEL: Paint = { colour: 0xc6cbce, rough: 0.34, metal: 0.75 };
const DARK: Paint = { colour: 0x34393d, rough: 0.55, metal: 0.4 };
const CRIMSON: Paint = { colour: 0x862633, rough: 0.42, metal: 0.15 };
const STONE: Paint = { colour: 0xb7b2a8, rough: 0.88, metal: 0 };
const FACE: Paint = { colour: 0xffffff, rough: 0.5, metal: 0 };
const CASING: Paint = { colour: 0xdedfda, rough: 0.62, metal: 0.05 };
const GALVANISED: Paint = { colour: 0x9ba1a3, rough: 0.55, metal: 0.55 };
/** Coloured by the tint of the instance. */
const TINTED: Paint = { colour: 0xffffff, rough: 0.45, metal: 0.35 };
const FABRIC: Paint = { colour: 0xffffff, rough: 0.85, metal: 0 };

class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly map: number[] = [];
  private readonly paint: number[] = [];
  private readonly index: number[] = [];
  private readonly white: Rect;
  private readonly colour = new Color();

  constructor(white: Rect) {
    this.white = white;
  }

  /** Corners run counter-clockwise from the lower left, seen from the front. The picture stands upright on them. */
  quad(a: V3, b: V3, c: V3, d: V3, p: Paint, cell: Rect | null = null, chosen = false): this {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]] as const;
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]] as const;
    const l = Math.hypot(...n);
    const r = cell ?? this.white;
    // Two pixels of every cell stay unused, so that its neighbour does not shine through.
    const pad = cell ? 2 : 24;
    const [u0, u1] = [(r.x + pad) / ATLAS_W, (r.x + r.w - pad) / ATLAS_W];
    const [v0, v1] = [(r.y + pad) / ATLAS_H, (r.y + r.h - pad) / ATLAS_H];
    this.colour.setHex(p.colour);
    const first = this.position.length / 3;
    for (const [q, u, v] of [[a, u0, v1], [b, u1, v1], [c, u1, v0], [d, u0, v0]] as const) {
      this.position.push(...q);
      this.normal.push(n[0] / l, n[1] / l, n[2] / l);
      this.map.push(u, v, p.metal, chosen ? 1 : 0);
      this.paint.push(this.colour.r, this.colour.g, this.colour.b, p.rough);
    }
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    return this;
  }

  /** Upright box. `leave` names sides nobody sees: l, r, d (down), t (top), b (back), f (front). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, p: Paint, leave = ''): this {
    if (!leave.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], p);
    if (!leave.includes('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], p);
    if (!leave.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], p);
    if (!leave.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], p);
    if (!leave.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], p);
    if (!leave.includes('d')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], p);
    return this;
  }

  finish(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = `science_beophu_craft.${name}`;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('aMap', new BufferAttribute(new Float32Array(this.map), 4));
    g.setAttribute('aPaint', new BufferAttribute(new Float32Array(this.paint), 4));
    g.setIndex(this.index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}
const scienceShape = (): Shape => new Shape(SCIENCE_CELLS.white);
const beophuShape = (): Shape => new Shape(BEOPHU_CELLS.white);

/** Guide pillar: granite footing, steel body with a crimson edge and the lettered face on both sides. */
export function buildTotem(): BufferGeometry {
  const s = scienceShape();
  const D = 0.08;
  s.box(-0.46, 0.46, -SKIRT_M, 0.12, -0.21, 0.21, STONE, 'd');
  s.box(-0.36, -0.29, 0.12, 2.62, -D - 0.01, D + 0.01, CRIMSON, 'd');
  s.box(-0.29, 0.36, 0.12, 2.62, -D, D, STEEL, 'dl');
  s.box(-0.37, 0.37, 2.62, 2.66, -D - 0.02, D + 0.02, STEEL);
  const cell = totemCell(0);
  s.quad([-0.28, 0.6, D + 0.004], [0.35, 0.6, D + 0.004], [0.35, 2.49, D + 0.004], [-0.28, 2.49, D + 0.004], FACE, cell, true);
  s.quad([0.35, 0.6, -D - 0.004], [-0.28, 0.6, -D - 0.004], [-0.28, 2.49, -D - 0.004], [0.35, 2.49, -D - 0.004], FACE, cell, true);
  return s.finish('totem');
}

/** Table of four photovoltaic modules, tilted by 22 degrees, on a frame of galvanised steel. */
export function buildSolarTable(): BufferGeometry {
  const s = scienceShape();
  const tilt = (22 * Math.PI) / 180;
  const [low, half] = [0.28, 0.93];
  const y = (z: number): number => low + (half * Math.cos(tilt) - z) * Math.tan(tilt);
  const reach = half * Math.cos(tilt);
  const glass: Paint = { colour: 0xffffff, rough: 0.16, metal: 0.25 };
  for (let i = 0; i < 4; i++) {
    const x0 = -2.06 + i * 1.035;
    const x1 = x0 + 1.015;
    // The long side of the module picture runs up the slope.
    s.quad([x1, y(reach), reach], [x1, y(-reach), -reach], [x0, y(-reach), -reach], [x0, y(reach), reach], glass, SCIENCE_CELLS.module);
  }
  const T = 0.04;
  s.quad([2.06, y(reach) - T, reach], [-2.06, y(reach) - T, reach], [-2.06, y(-reach) - T, -reach], [2.06, y(-reach) - T, -reach], DARK);
  s.quad([-2.06, y(reach) - T, reach], [2.06, y(reach) - T, reach], [2.06, y(reach), reach], [-2.06, y(reach), reach], STEEL);
  s.quad([2.06, y(-reach) - T, -reach], [-2.06, y(-reach) - T, -reach], [-2.06, y(-reach), -reach], [2.06, y(-reach), -reach], STEEL);
  for (const z of [0.62, -0.62]) {
    s.box(-2, 2, y(z) - T - 0.06, y(z) - T, z - 0.025, z + 0.025, GALVANISED, 'lr');
    for (const x of [-1.5, 0, 1.5]) s.box(x - 0.03, x + 0.03, 0, y(z) - T - 0.05, z - 0.03, z + 0.03, GALVANISED, 'dt');
  }
  return s.finish('solar_table');
}

/** Vertical fin, one metre high. The instance stretches it over the storeys. */
export function buildLouverFin(): BufferGeometry {
  return scienceShape().box(-0.035, 0.035, 0, 1, 0.012, 0.365, TINTED, 'b').finish('louver_fin');
}

/** Sunshade, one metre wide: three slanted blades between two brackets. */
export function buildSunshade(): BufferGeometry {
  const s = scienceShape();
  for (const x of [-0.5, 0.48]) s.box(x, x + 0.02, 0.06, 0.13, 0.012, 0.52, TINTED, 'b');
  for (const z of [0.13, 0.28, 0.43]) {
    const [y0, y1, z0, z1] = [0.05, 0.13, z - 0.05, z + 0.07];
    s.quad([-0.48, y0, z1], [0.48, y0, z1], [0.48, y1, z0], [-0.48, y1, z0], TINTED);
    s.quad([0.48, y0 - 0.012, z1], [-0.48, y0 - 0.012, z1], [-0.48, y1 - 0.012, z0], [0.48, y1 - 0.012, z0], TINTED);
  }
  return s.finish('sunshade');
}

/** Pane of a balustrade panel. */
export function buildBalustradeGlass(): BufferGeometry {
  const x = PANEL.length / 2 - 0.02;
  return scienceShape().box(-x, x, 0.05, PANEL.height - 0.02, -0.007, 0.007, { colour: 0xffffff, rough: 0.08, metal: 0 }, 'dlrt').finish('balustrade_glass');
}
/** Steel around the pane: shoe with a strip of light, two slim posts and a cap. */
export function buildBalustradeFrame(): BufferGeometry {
  const s = scienceShape();
  const L = PANEL.length / 2;
  const H = PANEL.height;
  s.box(-L, L, -0.01, 0.06, -0.025, 0.025, STEEL, 'd');
  s.box(-L, L, H - 0.02, H + 0.01, -0.016, 0.016, STEEL);
  for (const x of [-L, L - 0.025]) s.box(x, x + 0.025, 0.06, H - 0.02, -0.014, 0.014, STEEL, 'dt');
  const lamp = SCIENCE_CELLS.lamp;
  s.quad([-L + 0.04, 0.03, 0.027], [L - 0.04, 0.03, 0.027], [L - 0.04, 0.045, 0.027], [-L + 0.04, 0.045, 0.027], FACE, lamp);
  return s.finish('balustrade_frame');
}

/** Shop board 3 m wide, a shallow light box on two rails. */
export function buildFasciaSign(): BufferGeometry {
  const s = beophuShape();
  s.box(-1.5, 1.5, 0, 0.625, 0.03, 0.165, DARK, 'bf');
  for (const y of [0.14, 0.44]) s.box(-1.3, 1.3, y, y + 0.05, 0.004, 0.03, GALVANISED, 'bflr');
  s.quad([-1.5, 0, 0.165], [1.5, 0, 0.165], [1.5, 0.625, 0.165], [-1.5, 0.625, 0.165], FACE, fasciaCell(0), true);
  return s.finish('fascia_sign');
}

/** Projecting sign, lettered on both sides, on two arms. */
export function buildBladeSign(): BufferGeometry {
  const s = beophuShape();
  const [X, z0, z1, H] = [0.06, 0.09, 0.61, 1.04];
  s.box(-X, X, 0, H, z0, z1, DARK, 'lr');
  for (const y of [0.16, 0.84]) s.box(-0.02, 0.02, y, y + 0.04, 0.004, z0, GALVANISED, 'bf');
  s.quad([X, 0, z1], [X, 0, z0], [X, H, z0], [X, H, z1], FACE, bladeCell(0), true);
  s.quad([-X, 0, z0], [-X, 0, z1], [-X, H, z1], [-X, H, z0], FACE, bladeCell(0), true);
  return s.finish('blade_sign');
}

/** Outdoor unit of an air conditioner on two wall brackets, with its pipe. */
export function buildAcUnit(): BufferGeometry {
  const s = beophuShape();
  const [y0, y1, z0, z1] = [0.14, 0.72, 0.1, 0.42];
  s.box(-0.41, 0.41, y0, y1, z0, z1, CASING, 'f');
  s.quad([-0.41, y0, z1], [0.41, y0, z1], [0.41, y1, z1], [-0.41, y1, z1], { ...CASING, colour: 0xffffff }, BEOPHU_CELLS.grille);
  for (const x of [-0.3, 0.27]) {
    s.box(x, x + 0.03, 0.1, 0.14, 0.004, 0.43, GALVANISED, 'b');
    s.box(x, x + 0.03, 0, 0.1, 0.004, 0.034, GALVANISED, 'b');
  }
  s.box(0.41, 0.455, 0.26, 0.31, 0.02, 0.2, CASING, 'l');
  s.box(0.41, 0.455, 0.31, 0.7, 0.004, 0.05, CASING, 'bl');
  return s.finish('ac_unit');
}

/** Small entrance awning: striped fabric on a steel frame with a lamp strip below. */
export function buildAwning(): BufferGeometry {
  const s = beophuShape();
  const [X, back, front, high, drop] = [0.85, 0.012, 0.63, 0.4, 0.1];
  const cloth = BEOPHU_CELLS.fabric;
  const valance: Rect = { ...cloth, y: cloth.y + 200, h: 40 };
  s.quad([-X, drop, front], [X, drop, front], [X, high, back], [-X, high, back], FABRIC, cloth);
  s.quad([X, drop - 0.012, front - 0.01], [-X, drop - 0.012, front - 0.01], [-X, high - 0.012, back], [X, high - 0.012, back], FABRIC, cloth);
  s.quad([-X, 0, front], [X, 0, front], [X, drop, front], [-X, drop, front], FABRIC, valance);
  s.quad([X, 0, front - 0.006], [-X, 0, front - 0.006], [-X, drop, front - 0.006], [X, drop, front - 0.006], FABRIC, valance);
  for (const x of [-0.8, 0.77]) s.box(x, x + 0.03, 0.08, 0.11, back, front - 0.02, GALVANISED, 'bf');
  s.box(-X, X, high - 0.03, high + 0.015, 0.004, 0.05, GALVANISED, 'b');
  // The lamp looks down at whoever stands in the door.
  s.box(-0.36, 0.36, 0.2, 0.23, 0.01, 0.07, GALVANISED, 'bd');
  s.quad([-0.36, 0.2, 0.01], [0.36, 0.2, 0.01], [0.36, 0.2, 0.07], [-0.36, 0.2, 0.07], FACE, BEOPHU_CELLS.lamp);
  return s.finish('awning');
}
