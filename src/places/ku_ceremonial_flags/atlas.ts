/**
 * The three designs in one canvas atlas, one below the other: the national flag, the crimson flag of the university, and the ceremonial flag with
 * the stone tower of 본관 and a tiger. Shield, tiger and tower are drawings made for this game, not the registered marks of the university.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { DESIGN, MODULE_NAME } from './sites.ts';

export const ATLAS_W = 1024;
export const ATLAS_H = 2048;
/** Distance between two designs, pixels. */
export const ROW_PX = 682;
/** The first design, 3 to 2. The colour of its edge runs on around it, so that no other design bleeds in. */
export const ART = { x: 8, y: 5, w: 1008, h: 672 } as const;
export const HEADLINE = 'KOREA UNIVERSITY 1905';

/** Colours of the national flag as the decree gives them for screens. */
export const TAEGEUK_RED = '#cd2e3a';
export const TAEGEUK_BLUE = '#0047a0';
export const CRIMSON = '#8b0029';
export const IVORY = '#f6f1e7';
export const GOLD = '#d9b36a';
const DEEP = '#5c001b';
const SERIF = 'Georgia,"Times New Roman","Noto Serif","Liberation Serif",serif';

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Broken bars of the four trigrams, from the middle of the flag outwards. angle: towards the corner, seen from +x and turning clockwise. */
export const DIAGONAL = Math.atan2(2, 3);
export const TRIGRAMS = [
  { name: '건', angle: Math.PI + DIAGONAL, broken: [false, false, false] },
  { name: '감', angle: -DIAGONAL, broken: [true, false, true] },
  { name: '리', angle: Math.PI - DIAGONAL, broken: [false, true, false] },
  { name: '곤', angle: DIAGONAL, broken: [true, true, true] },
] as const;

/**
 * The national flag of height h, its middle at the origin. By the decree on the flag the circle has half the height as diameter D and turns with
 * the diagonal. The trigrams lie D/4 outside it, D/2 long and D/3 deep: three bars of D/12 with gaps of D/24, broken ones parted by D/24.
 */
export function paintTaegeukgi(g: Canvas2D, h: number): void {
  const D = h / 2;
  const r = D / 2;
  g.save();
  g.rotate(DIAGONAL);
  const half = (color: string, from: number, to: number): void => { g.fillStyle = color; g.beginPath(); g.arc(0, 0, r, from, to); g.closePath(); g.fill(); };
  half(TAEGEUK_BLUE, 0, Math.PI);
  half(TAEGEUK_RED, Math.PI, Math.PI * 2);
  // The head of the red half lies towards the hoist, the head of the blue one towards the fly.
  for (const [x, color] of [[-r / 2, TAEGEUK_RED], [r / 2, TAEGEUK_BLUE]] as const) { g.fillStyle = color; g.beginPath(); g.arc(x, 0, r / 2, 0, Math.PI * 2); g.fill(); }
  g.restore();
  g.fillStyle = '#000000';
  for (const { angle, broken } of TRIGRAMS) {
    g.save();
    g.rotate(angle);
    broken.forEach((parted, i) => {
      const x = r + D / 4 + i * (D / 12 + D / 24);
      if (parted) {
        g.fillRect(x, -D / 4, D / 12, D / 4 - D / 48);
        g.fillRect(x, D / 48, D / 12, D / 4 - D / 48);
      } else g.fillRect(x, -D / 4, D / 12, D / 2);
    });
    g.restore();
  }
}

/** A closed outline that is the same on both sides. points: right half from top to bottom, each with the control point before it. */
function mirrored(g: Canvas2D, top: number, points: readonly (readonly [cx: number, cy: number, x: number, y: number])[]): void {
  g.beginPath();
  g.moveTo(0, top);
  for (const [cx, cy, x, y] of points) g.quadraticCurveTo(cx, cy, x, y);
  for (let i = points.length - 1; i >= 0; i--) {
    const [cx, cy] = points[i]!;
    const [x, y] = i > 0 ? [points[i - 1]![2], points[i - 1]![3]] : [0, top];
    g.quadraticCurveTo(-cx, cy, -x, y);
  }
  g.closePath();
}
/** The same thing on the right and on the left. */
function twice(g: Canvas2D, draw: () => void): void {
  for (const side of [1, -1]) { g.save(); g.scale(side, 1); draw(); g.restore(); }
}
/** A stripe that is thick in the middle and pointed at both ends. */
function stripe(g: Canvas2D, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, thick: number): void {
  const l = Math.hypot(x1 - x0, y1 - y0);
  const [nx, ny] = [(-(y1 - y0) / l) * thick, ((x1 - x0) / l) * thick];
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo(cx + nx, cy + ny, x1, y1);
  g.quadraticCurveTo(cx - nx, cy - ny, x0, y0);
  g.fill();
}

/** Head of a tiger from the front, about 2 wide and 2 high, its middle at the origin. */
function tiger(g: Canvas2D, fur: string, ink: string, pale: string): void {
  // Ears
  twice(g, () => {
    g.fillStyle = ink;
    g.beginPath(); g.arc(0.66, -0.7, 0.29, 0, Math.PI * 2); g.fill();
    g.fillStyle = fur;
    g.beginPath(); g.arc(0.655, -0.69, 0.225, 0, Math.PI * 2); g.fill();
    g.fillStyle = ink;
    g.beginPath(); g.arc(0.63, -0.655, 0.125, 0, Math.PI * 2); g.fill();
  });
  const head = [[0.5, -0.93, 0.72, -0.62], [0.95, -0.3, 0.9, 0.02], [1.08, 0.24, 0.86, 0.36], [0.82, 0.62, 0.5, 0.8], [0.28, 0.98, 0, 0.98]] as const;
  mirrored(g, -0.86, head);
  g.fillStyle = fur;
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 0.055;
  g.stroke();
  // Pale brows, cheeks and muzzle
  g.fillStyle = pale;
  twice(g, () => {
    g.beginPath(); g.ellipse(0.4, -0.31, 0.2, 0.1, -0.35, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(0.66, 0.3, 0.17, 0.23, 0.35, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(0.2, 0.47, 0.25, 0.21, 0, 0, Math.PI * 2); g.fill();
  });
  g.beginPath(); g.ellipse(0, 0.72, 0.24, 0.19, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = ink;
  // The character 王 on the forehead
  for (const [y, w, t] of [[-0.73, 0.15, 0.05], [-0.59, 0.2, 0.055], [-0.44, 0.13, 0.05]] as const) { stripe(g, -w, y - 0.02, 0, y + 0.03, w, y - 0.02, t); }
  g.fillRect(-0.026, -0.75, 0.052, 0.36);
  twice(g, () => {
    stripe(g, 0.3, -0.78, 0.36, -0.62, 0.3, -0.5, 0.055);
    stripe(g, 0.82, -0.36, 0.66, -0.33, 0.56, -0.24, 0.06);
    stripe(g, 0.93, -0.12, 0.78, -0.12, 0.66, -0.05, 0.06);
    stripe(g, 0.93, 0.1, 0.8, 0.08, 0.7, 0.12, 0.055);
    stripe(g, 0.85, 0.42, 0.72, 0.4, 0.58, 0.45, 0.055);
    stripe(g, 0.66, 0.66, 0.56, 0.6, 0.47, 0.62, 0.05);
    // Brow, eye with a slanted lid, and the line beside the nose
    stripe(g, 0.14, -0.2, 0.4, -0.3, 0.6, -0.16, 0.045);
    g.beginPath(); g.moveTo(0.16, -0.03); g.quadraticCurveTo(0.34, -0.25, 0.56, -0.13); g.quadraticCurveTo(0.42, 0.06, 0.16, -0.03); g.fill();
    g.save();
    g.fillStyle = '#e8b63c';
    g.beginPath(); g.ellipse(0.365, -0.095, 0.085, 0.07, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = ink;
    g.beginPath(); g.arc(0.355, -0.095, 0.04, 0, Math.PI * 2); g.fill();
    g.restore();
    stripe(g, 0.13, 0.02, 0.17, 0.14, 0.14, 0.27, 0.03);
    // Mouth, fang and whiskers
    g.lineWidth = 0.042;
    g.beginPath(); g.moveTo(0, 0.5); g.quadraticCurveTo(0.06, 0.64, 0.24, 0.6); g.quadraticCurveTo(0.36, 0.57, 0.4, 0.46); g.stroke();
    for (const [x, y] of [[0.2, 0.42], [0.29, 0.48], [0.19, 0.52]] as const) { g.beginPath(); g.arc(x, y, 0.017, 0, Math.PI * 2); g.fill(); }
  });
  // Nose
  g.beginPath(); g.moveTo(-0.15, 0.27); g.quadraticCurveTo(0, 0.22, 0.15, 0.27); g.quadraticCurveTo(0.12, 0.4, 0, 0.43); g.quadraticCurveTo(-0.12, 0.4, -0.15, 0.27); g.fill();
  g.fillRect(-0.02, 0.4, 0.04, 0.12);
}

function shieldPath(g: Canvas2D, w: number, h: number): void {
  mirrored(g, -h / 2, [[w * 0.3, -h / 2, w / 2, -h / 2], [w / 2, -h * 0.1, w / 2, h * 0.08], [w * 0.47, h * 0.36, 0, h / 2]]);
}

/** Crimson flag with a shield above the name. */
function paintCrimson(g: Canvas2D): void {
  const { w, h } = ART;
  g.strokeStyle = GOLD;
  g.lineWidth = 7;
  g.strokeRect(-w / 2 + 25, -h / 2 + 25, w - 50, h - 50);
  g.lineWidth = 2;
  g.strokeRect(-w / 2 + 37, -h / 2 + 37, w - 74, h - 74);
  g.save();
  g.translate(0, -70);
  shieldPath(g, 352, 400);
  g.fillStyle = GOLD;
  g.fill();
  shieldPath(g, 334, 381);
  g.fillStyle = CRIMSON;
  g.fill();
  shieldPath(g, 316, 362);
  g.fillStyle = IVORY;
  g.fill();
  g.save();
  g.translate(0, -36);
  g.scale(108, 108);
  tiger(g, '#d58a32', '#2a0a10', '#fffaf0');
  g.restore();
  // An open book below the tiger
  g.fillStyle = CRIMSON;
  twice(g, () => { g.beginPath(); g.moveTo(0, 104); g.quadraticCurveTo(40, 84, 88, 94); g.lineTo(80, 126); g.quadraticCurveTo(38, 118, 0, 138); g.closePath(); g.fill(); });
  g.strokeStyle = IVORY;
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 104); g.lineTo(0, 138); g.stroke();
  twice(g, () => { for (const y of [106, 115]) { g.beginPath(); g.moveTo(12, y + 1); g.quadraticCurveTo(40, y - 9, 76, y - 3); g.stroke(); } });
  g.restore();
  g.font = '700 68px ' + SERIF;
  g.letterSpacing = '4px';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = IVORY;
  g.fillText(HEADLINE, 2, 214, w - 120);
  g.fillStyle = GOLD;
  for (const side of [-1, 1]) {
    g.fillRect(side < 0 ? -330 : 40, 268, 290, 4);
    g.save(); g.translate(side * 340, 270); g.rotate(Math.PI / 4); g.fillRect(-6, -6, 12, 12); g.restore();
  }
  g.save(); g.translate(0, 270); g.rotate(Math.PI / 4); g.fillRect(-11, -11, 22, 22); g.restore();
}

/** Front of 본관: a tower with battlements over a pointed gate, and two wings. Feet at y = 0, about 700 wide and 430 high. */
function tower(g: Canvas2D): void {
  const box = (x: number, y: number, w: number, h: number): void => g.fillRect(x, -y - h, w, h);
  const teeth = (x0: number, x1: number, y: number, n: number, up: number): void => { const step = (x1 - x0) / (2 * n - 1); for (let i = 0; i < n; i++) box(x0 + 2 * i * step, y - 1, step, up + 1); };
  const pointed = (x: number, y: number, w: number, h: number): void => {
    g.beginPath(); g.moveTo(x - w / 2, -y); g.lineTo(x - w / 2, -y - h * 0.55); g.quadraticCurveTo(x - w / 2, -y - h * 0.86, x, -y - h); g.quadraticCurveTo(x + w / 2, -y - h * 0.86, x + w / 2, -y - h * 0.55); g.lineTo(x + w / 2, -y); g.closePath(); g.fill();
  };
  g.fillStyle = CRIMSON;
  twice(g, () => {
    box(80, 0, 262, 172);
    // Pitched roof of the wing and the gable at its end
    g.beginPath(); g.moveTo(80, -170); g.lineTo(100, -214); g.lineTo(300, -214); g.lineTo(342, -170); g.fill();
    box(268, 0, 84, 196);
    g.beginPath(); g.moveTo(262, -194); g.lineTo(310, -252); g.lineTo(358, -194); g.fill();
  });
  box(-92, 0, 184, 352);
  box(-100, 338, 200, 22);
  teeth(-100, 100, 360, 7, 24);
  twice(g, () => { box(76, 0, 30, 384); teeth(74, 108, 384, 2, 18); });
  g.fillStyle = GOLD;
  box(-104, 332, 208, 6);
  box(-92, 196, 184, 5);
  twice(g, () => { box(106, 168, 246, 5); });
  g.fillStyle = IVORY;
  pointed(0, 0, 74, 128);
  twice(g, () => {
    pointed(30, 226, 32, 84);
    for (let i = 0; i < 4; i++) for (const y of [26, 98]) pointed(134 + i * 38, y, 20, 52);
    for (const y of [26, 98]) pointed(310, y, 34, 58);
  });
  g.fillStyle = CRIMSON;
  pointed(0, 0, 54, 106);
  g.fillStyle = GOLD;
  box(-2, 0, 4, 98);
  g.beginPath(); g.arc(0, -168, 17, 0, Math.PI * 2); g.fill();
}

/** Ivory flag with a crimson edge: the stone tower, and a tiger in a golden ring before it. */
function paintStoneTower(g: Canvas2D): void {
  const { w, h } = ART;
  g.fillStyle = IVORY;
  g.fillRect(-w / 2 + 58, -h / 2 + 58, w - 116, h - 116);
  g.strokeStyle = GOLD;
  g.lineWidth = 9;
  g.strokeRect(-w / 2 + 58, -h / 2 + 58, w - 116, h - 116);
  g.lineWidth = 3;
  g.strokeRect(-w / 2 + 76, -h / 2 + 76, w - 152, h - 152);
  // Rays rise behind the tower.
  g.save();
  g.beginPath(); g.rect(-w / 2 + 80, -h / 2 + 80, w - 160, 420); g.clip();
  g.fillStyle = '#eadfc4';
  for (let i = 0; i < 13; i++) { const a = Math.PI + ((i + 0.5) / 13) * Math.PI; g.beginPath(); g.moveTo(0, 170); g.lineTo(Math.cos(a - 0.055) * 900, 170 + Math.sin(a - 0.055) * 900); g.lineTo(Math.cos(a + 0.055) * 900, 170 + Math.sin(a + 0.055) * 900); g.closePath(); g.fill(); }
  g.restore();
  g.save();
  g.translate(0, 172);
  tower(g);
  g.restore();
  g.fillStyle = CRIMSON;
  g.fillRect(-w / 2 + 92, 172, w - 184, 10);
  g.fillStyle = GOLD;
  g.fillRect(-w / 2 + 92, 188, w - 184, 4);
  g.save();
  g.translate(0, 126);
  for (const [r, color] of [[128, IVORY], [120, GOLD], [109, DEEP], [103, CRIMSON]] as const) { g.fillStyle = color; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); }
  g.translate(0, 2);
  g.scale(80, 80);
  tiger(g, '#e09a3c', '#2a0a10', '#fffaf0');
  g.restore();
}

/** Colour around each design, by its number. */
const FIELDS: Readonly<Record<number, string>> = { [DESIGN.taegeukgi]: '#ffffff', [DESIGN.crimson]: CRIMSON, [DESIGN.stoneTower]: CRIMSON };

export function paintFlags(g: Canvas2D): void {
  for (const [design, paint] of [[DESIGN.taegeukgi, (c: Canvas2D) => paintTaegeukgi(c, ART.h)], [DESIGN.crimson, paintCrimson], [DESIGN.stoneTower, paintStoneTower]] as const) {
    g.fillStyle = FIELDS[design]!;
    g.fillRect(0, design * ROW_PX, ATLAS_W, design === DESIGN.stoneTower ? ATLAS_H - design * ROW_PX : ROW_PX);
    g.save();
    g.translate(ART.x + ART.w / 2, ART.y + ART.h / 2 + design * ROW_PX);
    paint(g);
    g.restore();
    // Seams around the edge and the stronger band at the hoist.
    g.fillStyle = 'rgba(60,40,30,0.13)';
    const [x, y] = [ART.x, ART.y + design * ROW_PX];
    g.fillRect(x + 20, y, 2, ART.h);
    g.fillRect(x + ART.w - 11, y, 2, ART.h);
    g.fillRect(x, y + 9, ART.w, 2);
    g.fillRect(x, y + ART.h - 11, ART.w, 2);
  }
}

export interface FlagAtlas {
  readonly texture: Texture;
  /** True when the designs are really drawn, false for the plain stand-in without a canvas. */
  readonly painted: boolean;
}

function surface(): { canvas: HTMLCanvasElement | OffscreenCanvas; g: Canvas2D } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(ATLAS_W, ATLAS_H);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const g = canvas.getContext('2d');
  return g ? { canvas, g } : null;
}

export function createFlagAtlas(): FlagAtlas {
  const s = surface();
  const texture = s ? new CanvasTexture(s.canvas as HTMLCanvasElement) : new DataTexture(new Uint8Array([139, 0, 41, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  texture.name = MODULE_NAME + '.flags';
  texture.colorSpace = SRGBColorSpace;
  if (s) {
    paintFlags(s.g);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 8;
  }
  texture.needsUpdate = true;
  return { texture, painted: s !== null };
}
