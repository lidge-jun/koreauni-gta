/**
 * Lettering and patterns of 'campus_busking' in one picture of 1024 x 1024: a board and a sheet of music for every stage, the banner on
 * the music stand, the rug, the cloth of the amplifier, a paper note and the card in the tip case.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { BUSKING_SITES } from './sites.ts';
import type { BuskingSite } from './sites.ts';

export const ATLAS_PX = 1024;
/** Part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];

const BOARD_W = 340;
const SCORE_W = 256;
export const boardPart = (i: number): Part => [i * BOARD_W, 0, BOARD_W, 460];
export const scorePart = (i: number): Part => [i * SCORE_W, 460, SCORE_W, 180];
export const BANNER_PART: Part = [768, 460, 256, 180];
export const RUG_PART: Part = [0, 640, 640, 384];
export const GRILLE_PART: Part = [640, 640, 192, 192];
export const CARD_PART: Part = [832, 640, 192, 192];
export const NOTE_PART: Part = [640, 832, 192, 96];
/** From the board or sheet of one stage to that of the next, in texture coordinates. */
export const BOARD_STEP = BOARD_W / ATLAS_PX;
export const SCORE_STEP = SCORE_W / ATLAS_PX;

/** Edges of a part as texture coordinates, u to the right and v up. The inset keeps the neighbours out of the smaller mipmaps. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_PX, u1: (x + w - inset) / ATLAS_PX, v0: 1 - (y + h - inset) / ATLAS_PX, v1: 1 - (y + inset) / ATLAS_PX };
}

export const TITLE = 'LIVE BUSKING';
export const SONG_LABEL = '오늘의 곡';
export const TIP_LABEL = '팁 케이스';
export const HOURS_LABEL = '매일 15:00 – 23:30 · 비 오는 날은 쉽니다';

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Fonts of the user interface first, then what common systems have. */
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
const CHALK = '#f7f1e3';
const AMBER = '#ffc56b';
const CRIMSON = '#8b0029';
const PAPER = '#f8f3e6';
const INK = '#2a2320';
/** Accent of every board. */
const TONES = ['#ff9d5c', '#8fb8ff', '#ffcf5a'] as const;

function surface(): { canvas: OffscreenCanvas | HTMLCanvasElement; g: Canvas2D } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(ATLAS_PX, ATLAS_PX);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = ATLAS_PX;
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}

/** Few helpers around one context, so that the painters below read like a description. */
class Brush {
  readonly g: Canvas2D;
  constructor(g: Canvas2D) { this.g = g; }
  fill(color: string, x: number, y: number, w: number, h: number): void {
    this.g.fillStyle = color;
    this.g.fillRect(x, y, w, h);
  }
  frame(color: string, x: number, y: number, w: number, h: number, width: number): void {
    this.g.strokeStyle = color;
    this.g.lineWidth = width;
    this.g.strokeRect(x, y, w, h);
  }
  line(color: string, width: number, ...points: readonly (readonly [number, number])[]): void {
    this.g.strokeStyle = color;
    this.g.lineWidth = width;
    this.g.beginPath();
    points.forEach(([x, y], i) => { if (i === 0) this.g.moveTo(x, y); else this.g.lineTo(x, y); });
    this.g.stroke();
  }
  dot(color: string, x: number, y: number, r: number): void {
    this.g.fillStyle = color;
    this.g.beginPath();
    this.g.arc(x, y, r, 0, Math.PI * 2);
    this.g.fill();
  }
  text(words: string, x: number, y: number, size: number, color: string, width: number, weight = 700, align: CanvasTextAlign = 'center'): void {
    this.g.font = weight + ' ' + size + 'px ' + SANS;
    this.g.textAlign = align;
    this.g.textBaseline = 'middle';
    this.g.fillStyle = color;
    this.g.fillText(words, x, y, width);
  }
}

/** Breaks a title between two words so that the longer line is as short as possible. */
export function twoLines(title: string): readonly [string, string] {
  const words = title.split(' ');
  let best: readonly [string, string] = [title, ''];
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')] as const;
    if (Math.max(lines[0].length, lines[1].length) <= Math.max(best[0].length, best[1].length)) best = lines;
  }
  return best;
}

/** Chalk board that stands before the stage. */
function paintBoard(b: Brush, s: BuskingSite): void {
  const [x, y, w, h] = boardPart(s.index);
  const mid = x + w / 2;
  const tone = TONES[s.index % TONES.length];
  b.fill('#8a5a33', x, y, w, h);
  b.fill('#22282a', x + 14, y + 14, w - 28, h - 28);
  b.frame(tone, x + 24, y + 24, w - 48, h - 48, 3);
  b.text(TITLE, mid, y + 68, 38, CHALK, w - 70, 800);
  b.line(tone, 4, [mid - 96, y + 98], [mid + 96, y + 98]);
  b.text(SONG_LABEL, mid, y + 132, 24, tone, w - 80);
  const [first, second] = twoLines(s.song);
  b.text(first, mid, y + 178, 36, CHALK, w - 64, 800);
  b.text(second, mid, y + 222, 36, CHALK, w - 64, 800);
  b.text(s.style, mid, y + 266, 19, '#cfd4cd', w - 70, 500);
  b.fill(tone, x + 44, y + 300, w - 88, 62);
  b.text(TIP_LABEL + '  →', mid, y + 333, 32, '#22282a', w - 110, 800);
  b.text('₩1,000이면 앵콜 한 곡', mid, y + 390, 21, CHALK, w - 70, 600);
  b.text(HOURS_LABEL, mid, y + 420, 14, '#aeb5ae', w - 64, 500);
}

/** Two systems of music with chord names. Notes follow from the number of the stage, so the sheet never changes. */
function paintScore(b: Brush, s: BuskingSite): void {
  const [x, y, w, h] = scorePart(s.index);
  b.fill('#d9d2c1', x, y, w, h);
  b.fill(PAPER, x + 4, y + 4, w / 2 - 6, h - 8);
  b.fill(PAPER, x + w / 2 + 2, y + 4, w / 2 - 6, h - 8);
  b.text(s.song, x + w / 4, y + 20, 13, INK, w / 2 - 18, 800);
  b.text(s.style, x + (w * 3) / 4, y + 20, 10, '#75695e', w / 2 - 18, 500);
  for (const side of [0, 1]) for (let row = 0; row < 4; row++) {
    const left = x + 12 + side * (w / 2);
    const top = y + 38 + row * 34;
    for (let k = 0; k < 5; k++) b.line('#8d8578', 1, [left, top + k * 4], [left + w / 2 - 24, top + k * 4]);
    for (let n = 0; n < 8; n++) {
      const at = left + 9 + n * 12;
      const step = (n * (3 + s.index) + row * 5 + side * 2) % 9;
      b.dot(INK, at, top + 16 - step * 2, 2.4);
      b.line(INK, 1, [at + 2, top + 16 - step * 2], [at + 2, top + 4 - step * 2]);
    }
  }
}

function paintBanner(b: Brush): void {
  const [x, y, w, h] = BANNER_PART;
  b.fill(CRIMSON, x, y, w, h);
  b.frame(AMBER, x + 9, y + 9, w - 18, h - 18, 3);
  b.text('LIVE', x + w / 2, y + 56, 54, CHALK, w - 40, 800);
  b.text('BUSKING', x + w / 2, y + 108, 44, CHALK, w - 40, 800);
  b.text('고려대 · 안암 거리 음악', x + w / 2, y + 149, 18, AMBER, w - 40, 600);
}

function paintRug(b: Brush): void {
  const [x, y, w, h] = RUG_PART;
  b.fill('#5e1a22', x, y, w, h);
  b.fill('#d8b98a', x + 14, y + 14, w - 28, h - 28);
  b.fill('#21344a', x + 22, y + 22, w - 44, h - 44);
  b.fill('#8c2a2c', x + 58, y + 58, w - 116, h - 116);
  b.frame('#d8b98a', x + 66, y + 66, w - 132, h - 132, 4);
  const diamond = (color: string, cx: number, cy: number, rx: number, ry: number): void => {
    b.g.fillStyle = color;
    b.g.beginPath();
    b.g.moveTo(cx - rx, cy);
    b.g.lineTo(cx, cy - ry);
    b.g.lineTo(cx + rx, cy);
    b.g.lineTo(cx, cy + ry);
    b.g.fill();
  };
  for (let i = 0; i < 17; i++) for (const edge of [y + 40, y + h - 40]) diamond(i % 2 ? '#d8b98a' : '#b7553a', x + 48 + i * 34, edge, 12, 11);
  for (let i = 0; i < 8; i++) for (const edge of [x + 40, x + w - 40]) diamond(i % 2 ? '#d8b98a' : '#b7553a', edge, y + 76 + i * 33, 11, 11);
  for (const [k, color] of ['#21344a', '#d8b98a', '#b7553a', '#f0dcb4'].entries()) diamond(color, x + w / 2, y + h / 2, 168 - k * 38, 104 - k * 24);
  for (const u of [-1, 1]) for (const v of [-1, 1]) diamond('#d8b98a', x + w / 2 + u * 190, y + h / 2 + v * 78, 26, 20);
}

function paintSmall(b: Brush): void {
  const [gx, gy, gw, gh] = GRILLE_PART;
  b.fill('#b79a69', gx, gy, gw, gh);
  for (let i = 0; i < gw; i += 6) {
    b.fill('#8d7347', gx + i, gy, 2, gh);
    b.fill('#7c6440', gx, gy + i, gw, 2);
  }
  const [cx, cy, cw, ch] = CARD_PART;
  b.fill(PAPER, cx, cy, cw, ch);
  b.frame(CRIMSON, cx + 8, cy + 8, cw - 16, ch - 16, 4);
  b.text('TIP', cx + cw / 2, cy + 62, 60, CRIMSON, cw - 40, 800);
  b.text('감사합니다', cx + cw / 2, cy + 120, 30, INK, cw - 36, 700);
  b.text('앵콜 환영', cx + cw / 2, cy + 156, 20, '#75695e', cw - 36, 600);
  // A plain slip of paper money, not the picture of a real one.
  const [nx, ny, nw, nh] = NOTE_PART;
  b.fill('#9fc3d6', nx, ny, nw, nh);
  b.frame('#4f7f99', nx + 6, ny + 6, nw - 12, nh - 12, 3);
  b.dot('#cfe2ea', nx + 52, ny + nh / 2, 26);
  b.text('1000', nx + 128, ny + 38, 34, '#2f5a72', 96, 800);
  b.text('천원', nx + 128, ny + 68, 20, '#2f5a72', 96, 700);
}

export interface BuskingAtlas {
  readonly map: Texture;
  /** False for the plain colour that stands in where there is no canvas. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}

export function createBuskingAtlas(): BuskingAtlas {
  const s = surface();
  const map: Texture = s
    ? new CanvasTexture(s.canvas as HTMLCanvasElement)
    : new DataTexture(new Uint8Array([196, 178, 150, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  map.name = 'campus_busking.atlas';
  map.colorSpace = SRGBColorSpace;
  if (s) {
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 8;
  }
  const repaint = (): void => {
    if (s) {
      const b = new Brush(s.g);
      b.fill(PAPER, 0, 0, ATLAS_PX, ATLAS_PX);
      for (const site of BUSKING_SITES) {
        paintBoard(b, site);
        paintScore(b, site);
      }
      paintBanner(b);
      paintRug(b);
      paintSmall(b);
    }
    map.needsUpdate = true;
  };
  repaint();
  return { map, painted: s !== null, repaint };
}
