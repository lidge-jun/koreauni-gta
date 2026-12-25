/**
 * One atlas of 2048 x 1024, drawn by the program: six panels, the header they share, six year plates and the plain field of the LED bar.
 * The same picture is the emissive map after dark. Without a canvas, as in Node, it is a single plain colour.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { HISTORY_SITES, SITE_COUNT } from './sites.ts';
import { HISTORY_STORIES } from './stories.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;

/** A part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const PANEL_PX = [680, 440] as const;
export const panelPart = (i: number): Part => [(i % 3) * 684, Math.floor(i / 3) * 440, PANEL_PX[0], PANEL_PX[1]];
export const HEADER_PART: Part = [0, 884, 1360, 96];
export const platePart = (i: number): Part => [1368 + (i % 3) * 200, 884 + Math.floor(i / 3) * 66, 192, 62];
const LED_FIELD: Part = [1984, 884, 64, 140];
/** Well inside the field of the bar, so that smaller copies of the picture stay plain here. */
export const LED_PART: Part = [2006, 920, 20, 60];

/** Corners of a part as texture coordinates, u to the right and v up. The inset keeps its neighbours out. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_W, u1: (x + w - inset) / ATLAS_W, v0: 1 - (y + h - inset) / ATLAS_H, v1: 1 - (y + inset) / ATLAS_H };
}

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; g: Canvas2D };
type P2 = readonly [number, number];

const CRIMSON = '#8b0029';
const INK = '#1a1715';
const PAPER = '#f6f1e7';
const GOLD = '#d8b878';
const ROSE = '#c98a96';
/** Fonts of the user interface first, then what common systems have. */
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

function surface(width: number, height: number): Surface | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}

interface TextLook { readonly font?: string; readonly weight?: number; readonly color?: string; readonly align?: CanvasTextAlign; readonly width?: number }
function write(g: Canvas2D, words: string, x: number, y: number, px: number, look: TextLook = {}): void {
  g.font = (look.weight ?? 500) + ' ' + px + 'px ' + (look.font ?? SANS);
  g.textAlign = look.align ?? 'left';
  g.textBaseline = 'middle';
  g.fillStyle = look.color ?? INK;
  g.fillText(words, x, y, look.width ?? 4000);
}
function fill(g: Canvas2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function disc(g: Canvas2D, color: string, x: number, y: number, rx: number, ry = rx, turn = 0): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
}
function shape(g: Canvas2D, color: string, points: readonly P2[]): void {
  g.fillStyle = color;
  g.beginPath();
  points.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath();
  g.fill();
}
function line(g: Canvas2D, color: string, width: number, points: readonly P2[]): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  points.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.stroke();
}
function arc(g: Canvas2D, color: string, width: number, x: number, y: number, r: number, from = 0, to = Math.PI * 2): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.arc(x, y, r, from, to);
  g.stroke();
}
/** Draws one part with its own origin and nothing outside it. */
function inPart(g: Canvas2D, [x, y, w, h]: Part, draw: (w: number, h: number) => void): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  draw(w, h);
  g.restore();
}

// ---- one drawing for each panel, 180 pixels wide and 200 high around the origin, light lines on crimson

type Drawing = (g: Canvas2D) => void;
/** Pointed window: a slot with a peak. */
const lancet = (g: Canvas2D, x: number, y: number, w: number, h: number): void => { shape(g, CRIMSON, [[x - w / 2, y], [x - w / 2, y - h + w], [x, y - h], [x + w / 2, y - h + w], [x + w / 2, y]]); };

/** An open book, and the brush that wrote in it. */
const book: Drawing = (g) => {
  shape(g, PAPER, [[0, 30], [-22, 16], [-84, 22], [-84, 74], [-22, 68], [0, 82]]);
  shape(g, '#e6dcc8', [[0, 30], [22, 16], [84, 22], [84, 74], [22, 68], [0, 82]]);
  line(g, CRIMSON, 3, [[0, 32], [0, 80]]);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) line(g, ROSE, 3, [[s * (28 + i * 14), 30], [s * (28 + i * 14), 60 - (i % 2) * 8]]);
  line(g, GOLD, 9, [[58, -84], [14, -8]]);
  shape(g, PAPER, [[20, -10], [8, -16], [-4, 16]]);
  write(g, '普成', -44, -46, 46, { font: SERIF, weight: 700, color: PAPER, align: 'center' });
};
/** 본관: a tower with its gateway between two wings. */
const hall: Drawing = (g) => {
  fill(g, PAPER, -90, 6, 180, 62);
  for (let i = 0; i < 10; i++) fill(g, PAPER, -90 + i * 18.6, 0, 11, 8);
  fill(g, PAPER, -30, -66, 60, 134);
  for (const x of [-33, 23]) fill(g, PAPER, x, -76, 10, 144);
  for (let i = 0; i < 4; i++) fill(g, PAPER, -21 + i * 11.4, -73, 7, 9);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { lancet(g, s * (43 + i * 18), 36, 8, 20); lancet(g, s * (43 + i * 18), 62, 8, 18); }
  for (const x of [-10, 10]) { lancet(g, x, -34, 10, 26); lancet(g, x, 4, 10, 24); }
  lancet(g, 0, 68, 28, 46);
  line(g, GOLD, 3, [[-90, 72], [90, 72]]);
};
/** Three colleges under one roof. */
const colleges: Drawing = (g) => {
  shape(g, PAPER, [[-90, -22], [0, -72], [90, -22]]);
  disc(g, CRIMSON, 0, -40, 11);
  fill(g, PAPER, -86, -16, 172, 8);
  ['정법', '경상', '문과'].forEach((words, i) => {
    const x = (i - 1) * 58;
    fill(g, PAPER, x - 23, -2, 46, 66);
    write(g, words, x, 31, 21, { font: SERIF, weight: 700, color: CRIMSON, align: 'center', width: 42 });
  });
  fill(g, GOLD, -90, 69, 180, 6);
};
/** A torch above people who walk together. */
const march: Drawing = (g) => {
  line(g, GOLD, 9, [[0, 34], [0, -18]]);
  shape(g, GOLD, [[-15, -20], [15, -20], [8, 0], [-8, 0]]);
  shape(g, PAPER, [[0, -88], [19, -52], [15, -30], [0, -22], [-15, -30], [-20, -50], [-7, -58]]);
  shape(g, CRIMSON, [[1, -58], [8, -42], [0, -30], [-8, -42]]);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 6 + row; i++) {
    const x = (i - (5 + row) / 2) * 27;
    const y = 36 + row * 24;
    const color = row ? PAPER : ROSE;
    disc(g, color, x, y, 8);
    shape(g, color, [[x - 12, y + 30], [x - 9, y + 11], [x + 9, y + 11], [x + 12, y + 30]]);
  }
};
/** Baseball, basketball, puck and stick, rugby ball, football. */
const sports: Drawing = (g) => {
  disc(g, PAPER, -52, -54, 26);
  for (const s of [-1, 1]) arc(g, CRIMSON, 3, -52 + s * 34, -54, 24, s < 0 ? -0.8 : Math.PI - 0.8, s < 0 ? 0.8 : Math.PI + 0.8);
  disc(g, GOLD, 48, -54, 28);
  line(g, CRIMSON, 3, [[20, -54], [76, -54]]);
  line(g, CRIMSON, 3, [[48, -82], [48, -26]]);
  for (const s of [-1, 1]) arc(g, CRIMSON, 3, 48 + s * 32, -54, 22, s < 0 ? -0.95 : Math.PI - 0.95, s < 0 ? 0.95 : Math.PI + 0.95);
  line(g, PAPER, 8, [[14, -20], [-14, 28], [-42, 28]]);
  disc(g, GOLD, -58, 27, 11, 6);
  disc(g, PAPER, 50, 16, 34, 20, -0.5);
  line(g, CRIMSON, 3, [[34, 25], [66, 7]]);
  for (let i = -1; i < 2; i++) line(g, CRIMSON, 3, [[47 + i * 9, 11 - i * 5], [53 + i * 9, 21 - i * 5]]);
  disc(g, PAPER, 0, 70, 27);
  shape(g, CRIMSON, Array.from({ length: 5 }, (_, i): P2 => [11 * Math.sin((i * Math.PI * 2) / 5), 70 - 11 * Math.cos((i * Math.PI * 2) / 5)]));
  for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5; line(g, CRIMSON, 3, [[11 * Math.sin(a), 70 - 11 * Math.cos(a)], [25 * Math.sin(a), 70 - 25 * Math.cos(a)]]); }
};
/** A square below the ground with its three floors, and the tower of the hospital. */
const campus: Drawing = (g) => {
  line(g, GOLD, 4, [[-90, 14], [90, 14]]);
  shape(g, PAPER, [[-82, 10], [-74, -14], [-26, -14], [-18, 10]]);
  for (let i = 0; i < 3; i++) fill(g, i % 2 ? '#e6dcc8' : PAPER, -86 + i * 5, 20 + i * 20, 78 - i * 10, 16);
  fill(g, PAPER, 14, -78, 60, 88);
  fill(g, '#e6dcc8', 14, 18, 60, 44);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (y > 1 || x !== 1) fill(g, ROSE, 21 + x * 17, -70 + y * 16, 11, 9);
  fill(g, CRIMSON, 40, -72, 8, 26);
  fill(g, CRIMSON, 31, -63, 26, 8);
  write(g, '2006', -48, -34, 22, { weight: 700, color: GOLD, align: 'center' });
  write(g, '2023', 44, -92, 22, { weight: 700, color: GOLD, align: 'center' });
};
const DRAWINGS: readonly Drawing[] = [book, hall, colleges, march, sports, campus];

const SIDE = 238;
function paintPanel(g: Canvas2D, i: number, w: number, h: number): void {
  const t = HISTORY_STORIES[i]!;
  const site = HISTORY_SITES[i]!;
  fill(g, PAPER, 0, 0, w, h);
  fill(g, CRIMSON, 0, 0, SIDE, h);
  write(g, site.year, SIDE / 2, 78, 92, { font: SERIF, weight: 800, color: PAPER, align: 'center', width: SIDE - 34 });
  fill(g, GOLD, SIDE / 2 - 26, 134, 52, 3);
  g.save();
  g.translate(SIDE / 2, 268);
  DRAWINGS[i]!(g);
  g.restore();
  write(g, i + 1 + ' / ' + SITE_COUNT, SIDE / 2, h - 34, 19, { color: GOLD, align: 'center' });

  const left = SIDE + 36;
  const room = w - left - 24;
  const two = t.head.length > 1;
  t.head.forEach((words, k) => { write(g, words, left, two ? 52 + k * 44 : 66, two ? 36 : 44, { font: SERIF, weight: 800, width: room }); });
  write(g, t.english, left, two ? 138 : 116, 19, { color: CRIMSON, width: room });
  fill(g, INK, left, two ? 162 : 144, room, 2);
  const from = two ? 194 : 182;
  t.panel.forEach((words, k) => { write(g, words, left, from + k * 38, 25, { width: room }); });
  write(g, '자료 ' + t.source, left, h - 34, 14, { color: '#5b524a', width: room });
}

function paintHeader(g: Canvas2D, w: number, h: number): void {
  fill(g, CRIMSON, 0, 0, w, h);
  // A shield with three bars stands for the emblem without copying it.
  shape(g, PAPER, [[30, 16], [82, 16], [82, 54], [56, 82], [30, 54]]);
  for (let i = 0; i < 3; i++) fill(g, CRIMSON, 38, 25 + i * 12, 36, 5);
  write(g, '고려대학교 120년 역사 산책', 112, h / 2 + 2, 52, { font: SERIF, weight: 800, color: PAPER, width: 760 });
  write(g, 'KOREA UNIVERSITY HISTORY WALK', w - 34, h / 2 + 2, 24, { weight: 600, color: GOLD, align: 'right', width: 440 });
}

/** Draws the whole atlas. */
export function paintHistoryAtlas(g: Canvas2D): void {
  fill(g, INK, 0, 0, ATLAS_W, ATLAS_H);
  for (let i = 0; i < SITE_COUNT; i++) {
    inPart(g, panelPart(i), (w, h) => { paintPanel(g, i, w, h); });
    inPart(g, platePart(i), (w, h) => {
      fill(g, '#6f5630', 0, 0, w, h);
      fill(g, '#8a6c3e', 5, 5, w - 10, h - 10);
      write(g, HISTORY_SITES[i]!.year, w / 2, h / 2 + 2, 42, { font: SERIF, weight: 800, color: '#f3e3bd', align: 'center', width: w - 24 });
    });
  }
  inPart(g, HEADER_PART, (w, h) => { paintHeader(g, w, h); });
  inPart(g, LED_FIELD, (w, h) => { fill(g, '#fff1d6', 0, 0, w, h); });
}

export interface HistoryAtlas {
  readonly texture: Texture;
  /** True when the panels are really drawn, false for the plain stand-in. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}

export function createHistoryAtlas(): HistoryAtlas {
  const s = surface(ATLAS_W, ATLAS_H);
  if (!s) {
    const texture = new DataTexture(new Uint8Array([246, 241, 231, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = 'campus_history_walk.atlas_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintHistoryAtlas(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = 'campus_history_walk.atlas';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintHistoryAtlas(s.g);
      texture.needsUpdate = true;
    },
  };
}
