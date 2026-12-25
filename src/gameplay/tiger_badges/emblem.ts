import { CanvasTexture, ExtrudeGeometry, Shape, SRGBColorSpace } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';

/** The medallion: a shield with a tiger face and the letters KU. Own drawing, no file and no official mark. */
export const CRIMSON = '#8b0029';
export const CRIMSON_DARK = '#5a0019';
export const GOLD = '#f2c14e';
export const GOLD_LIGHT = '#ffe6a3';

/** Metres. */
export const SHIELD_WIDTH = 0.56;
export const SHIELD_HEIGHT = 0.68;
export const SHIELD_DEPTH = 0.07;
export const EMBLEM_PX = 512;

/** What shapes and canvases have in common. */
interface Pen {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): unknown;
  bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): unknown;
}
/** Outline in -0.5..0.5, y up. The model and the picture on it use the same lines. */
function shield(pen: Pen, w: number, h: number): void {
  pen.moveTo(-0.5 * w, 0.4 * h);
  pen.quadraticCurveTo(-0.22 * w, 0.42 * h, 0, 0.5 * h);
  pen.quadraticCurveTo(0.22 * w, 0.42 * h, 0.5 * w, 0.4 * h);
  pen.lineTo(0.5 * w, 0.02 * h);
  pen.bezierCurveTo(0.5 * w, -0.26 * h, 0.22 * w, -0.4 * h, 0, -0.5 * h);
  pen.bezierCurveTo(-0.22 * w, -0.4 * h, -0.5 * w, -0.26 * h, -0.5 * w, 0.02 * h);
  pen.lineTo(-0.5 * w, 0.4 * h);
}

/** The picture fills the square texture. Its corners lie outside the shield and stay gold for the rim. */
export function buildShieldGeometry(): BufferGeometry {
  const shape = new Shape();
  shield(shape, SHIELD_WIDTH, SHIELD_HEIGHT);
  const bevel = 0.016;
  const g = new ExtrudeGeometry(shape, {
    depth: SHIELD_DEPTH - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.02, bevelSegments: 2, curveSegments: 8,
  });
  g.translate(0, 0, -(SHIELD_DEPTH - 2 * bevel) / 2);
  // One material and one draw call, so the groups for front and side go.
  g.clearGroups();
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const facing = n.getZ(i);
    // The back is mirrored, so its letters read the right way round as well.
    if (Math.abs(facing) > 0.99) uv.setXY(i, 0.5 + (Math.sign(facing) * p.getX(i)) / SHIELD_WIDTH, 0.5 + p.getY(i) / SHIELD_HEIGHT);
    else uv.setXY(i, 0.03, 0.03);
  }
  return g;
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function paintEmblem(g: Canvas2D, px = EMBLEM_PX): void {
  g.save();
  g.fillStyle = GOLD;
  g.fillRect(0, 0, px, px);
  // From here on the middle is the origin, y points up and the width is 1.
  g.translate(px / 2, px / 2);
  g.scale(px, -px);

  const fillShield = (size: number, fill: string | CanvasGradient): void => {
    g.beginPath();
    shield(g, size, size);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  fillShield(0.9, CRIMSON_DARK);
  const field = g.createLinearGradient(0, 0.45, 0, -0.45);
  field.addColorStop(0, '#a80a36');
  field.addColorStop(1, CRIMSON);
  fillShield(0.86, field);

  const disc = (x: number, y: number, rx: number, ry: number, fill: string): void => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  const stroke = (width: number, colour: string, lines: readonly (readonly [number, number, number, number, number, number])[]): void => {
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.lineCap = 'round';
    g.beginPath();
    for (const [ax, ay, cx, cy, bx, by] of lines) { g.moveTo(ax, ay); g.quadraticCurveTo(cx, cy, bx, by); }
    g.stroke();
  };
  const both = (l: readonly [number, number, number, number, number, number]): (readonly [number, number, number, number, number, number])[] =>
    [l, [-l[0], l[1], -l[2], l[3], -l[4], l[5]]];

  for (const e of [-1, 1]) { disc(e * 0.165, 0.265, 0.066, 0.066, GOLD); disc(e * 0.165, 0.262, 0.034, 0.034, CRIMSON); }
  disc(0, 0.115, 0.225, 0.2, GOLD);
  for (const e of [-1, 1]) disc(e * 0.055, 0.025, 0.078, 0.062, GOLD_LIGHT);
  // The forehead carries 王, as on tigers in old Korean paintings.
  stroke(0.02, CRIMSON_DARK, [
    [-0.06, 0.275, 0, 0.268, 0.06, 0.275], [-0.05, 0.238, 0, 0.232, 0.05, 0.238], [-0.066, 0.2, 0, 0.192, 0.066, 0.2], [0, 0.272, 0, 0.23, 0, 0.196],
  ]);
  stroke(0.02, CRIMSON_DARK, [
    ...both([0.218, 0.15, 0.17, 0.145, 0.148, 0.12]), ...both([0.22, 0.1, 0.18, 0.1, 0.156, 0.082]), ...both([0.2, 0.05, 0.17, 0.056, 0.15, 0.046]),
  ]);
  for (const e of [-1, 1]) { disc(e * 0.088, 0.132, 0.036, 0.026, '#fffaf0'); disc(e * 0.082, 0.132, 0.015, 0.022, '#1c0a10'); }
  disc(0, 0.068, 0.034, 0.022, CRIMSON_DARK);
  stroke(0.012, CRIMSON_DARK, [[0, 0.05, 0, 0.03, 0, 0.018], ...both([0, 0.018, 0.03, -0.012, 0.062, 0.012])]);

  g.scale(1, -1);
  g.fillStyle = GOLD_LIGHT;
  g.font = '900 0.2px Georgia, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('KU', 0, 0.225);
  g.restore();
}

/** Null where there is no canvas, as in the Node tests. The medallion is plain gold then. */
export function createEmblemTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = EMBLEM_PX;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('tiger_badges: no 2D canvas for the emblem');
  paintEmblem(g);
  const t = new CanvasTexture(canvas);
  t.name = 'tiger_badges.emblem';
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
