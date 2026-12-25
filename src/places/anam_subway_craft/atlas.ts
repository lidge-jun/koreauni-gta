/**
 * The pictures of this module, 2048 x 1024 each: twenty sign faces in five rows of four, and below them the two paving tiles, the notice and plain white.
 * The colour picture is what the signs look like by day. The glow picture has the same layout and holds the light that shines through the face at night.
 * Below the signs, where nothing glows, it holds the slopes of the paving tiles instead.
 * Without a canvas, as in Node, both are tiny plain textures.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { LINE6_CSS } from './config.ts';
import { FONT_STACK } from './fonts.ts';
import { arrowOf } from './layout.ts';
import { EXIT_SITES } from './sites.ts';
import type { ExitSite, Station } from './sites.ts';

export const ATLAS_WIDTH = 2048, ATLAS_HEIGHT = 1024;
/** Pixels of one sign face, and how many stand side by side. */
export const FACE_W = 512, FACE_H = 180, COLUMNS = 4;
const STRIP_Y = FACE_H * 5, TILE_PX = 120;
type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** Left, lower edge, right, upper edge, all 0..1 of the picture. */
export type Rect = readonly [u0: number, v0: number, u1: number, v1: number];

/** Cut off all around, so that the neighbours do not shine in from the smaller copies of the picture. */
const INSET = 1.5;
const rect = (b: Box, inset = INSET): Rect => [(b.x + inset) / ATLAS_WIDTH, 1 - (b.y + b.h - inset) / ATLAS_HEIGHT, (b.x + b.w - inset) / ATLAS_WIDTH, 1 - (b.y + inset) / ATLAS_HEIGHT];
const DOTS: Box = { x: 4, y: STRIP_Y + 2, w: TILE_PX, h: TILE_PX }, BARS: Box = { ...DOTS, x: 136 }, NOTE: Box = { ...DOTS, x: 268, w: TILE_PX * 2 }, WHITE: Box = { ...DOTS, x: 520, w: 40 };
export const DOTS_RECT = rect(DOTS), BARS_RECT = rect(BARS), NOTICE_RECT = rect(NOTE), WHITE_RECT = rect(WHITE, 12);

/** Place of a face in the picture. The back of a sign lies one column to the right of its front. index: place of the exit in EXIT_SITES. */
export const faceBox = (index: number, side: 1 | -1): Box => {
  const n = index * 2 + (side === 1 ? 0 : 1);
  return { x: (n % COLUMNS) * FACE_W, y: Math.floor(n / COLUMNS) * FACE_H, w: FACE_W, h: FACE_H };
};
/** Front of the first exit. The faces of the shape carry it, and faceShift() moves it to the exit. */
export const FACE_RECT: Rect = rect(faceBox(0, 1)), BACK_SHIFT = FACE_W / ATLAS_WIDTH;
export const faceShift = (index: number): readonly [number, number] => { const b = faceBox(index, 1); return [b.x / ATLAS_WIDTH, -b.y / ATLAS_HEIGHT]; };

export const STATION_NAMES: Readonly<Record<Station, { readonly name: string; readonly roman: string }>> = {
  anam: { name: '안암(고대병원앞)', roman: 'Anam (Korea Univ. Hospital)' },
  korea_univ: { name: '고려대(종암)', roman: 'Korea Univ. (Jongam)' },
};
/** Everything a face says, as one line. */
export const signText = (s: ExitSite): string => '6 ' + STATION_NAMES[s.station].name + ' ' + s.exit + '번 출구';

function setFont(p: Pen, px: number): void { p.font = '800 ' + px.toFixed(1) + 'px ' + FONT_STACK; }
/** One line of text from x on, made smaller until it fits. */
function line(p: Pen, text: string, x: number, y: number, px: number, room: number, align: CanvasTextAlign = 'left'): void {
  setFont(p, px);
  const wide = p.measureText(text).width;
  if (wide > room) setFont(p, (px * room) / wide);
  p.textAlign = align; p.textBaseline = 'middle'; p.fillText(text, x, y);
}
/** turn: steps of 45 degrees clockwise from straight up. */
function arrow(p: Pen, x: number, y: number, size: number, turn: number): void {
  p.save(); p.translate(x, y); p.rotate((turn * Math.PI) / 4); p.scale(size, size);
  p.lineWidth = 0.17; p.lineCap = 'butt'; p.lineJoin = 'miter';
  p.beginPath(); p.moveTo(0, 0.48); p.lineTo(0, -0.36); p.moveTo(-0.36, -0.04); p.lineTo(0, -0.4); p.lineTo(0.36, -0.04); p.stroke();
  p.restore();
}

/** One face. lit: the picture of the light. The ground stays dark in it and everything that has to be read is bright. */
export function drawFace(p: Pen, b: Box, s: ExitSite, side: 1 | -1, lit: boolean): void {
  const { name, roman } = STATION_NAMES[s.station], ink = lit ? '#ffffff' : '#f7f8f8', cy = b.y + 84;
  p.save(); p.beginPath(); p.rect(b.x, b.y, b.w, b.h); p.clip();
  p.fillStyle = lit ? '#0c0e11' : '#171b20'; p.fillRect(b.x, b.y, b.w, b.h);
  // Band in the colour of the line along the lower edge.
  p.fillStyle = lit ? '#e08a35' : LINE6_CSS; p.fillRect(b.x, b.y + b.h - 18, b.w, 18);
  // Ring of the line with its number.
  p.strokeStyle = lit ? '#ee9238' : LINE6_CSS; p.lineWidth = 15; p.beginPath(); p.arc(b.x + 64, cy, 43, 0, Math.PI * 2); p.stroke();
  p.fillStyle = ink; line(p, '6', b.x + 64, cy + 3, 62, 60, 'center');
  line(p, name, b.x + 126, cy - 14, 44, 222);
  p.fillStyle = lit ? '#c4ccd4' : '#c3cad1'; line(p, roman, b.x + 128, cy + 28, 19, 218);
  // Number of the exit on yellow, as at every station of Seoul.
  p.fillStyle = lit ? '#ffd21f' : '#fdd000'; p.beginPath(); p.roundRect(b.x + 362, cy - 58, 66, 72, 9); p.fill();
  p.fillStyle = '#15181b'; line(p, String(s.exit), b.x + 395, cy - 19, 62, 58, 'center');
  p.fillStyle = ink; line(p, '번 출구', b.x + 395, cy + 41, 30, 84, 'center');
  p.strokeStyle = ink; arrow(p, b.x + 470, cy - 10, 62, arrowOf(s, side));
  p.restore();
}

/** Ridges of a paving tile, as height 0..1 above its plate. x, y: 0..1 on the tile. */
export function ridge(dots: boolean, x: number, y: number): number {
  const smooth = (d: number, r: number, soft: number): number => { const t = Math.min(1, Math.max(0, (r - d) / soft)); return t * t * (3 - 2 * t); };
  if (dots) { const n = 6, gx = (x * n) % 1 - 0.5, gy = (y * n) % 1 - 0.5; return smooth(Math.hypot(gx, gy), 0.38, 0.17); }
  const n = 4, gx = (x * n) % 1 - 0.5, over = Math.max(0, Math.abs(y - 0.5) - 0.41) * n;
  return smooth(Math.hypot(gx, over), 0.27, 0.12);
}
const toSrgb = (v: number): number => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
/** slopes: writes the direction in which the surface looks, so that light catches the ridges. The shader reads the picture as sRGB, which is taken into account here. */
function drawTile(p: Pen, b: Box, dots: boolean, slopes: boolean): void {
  const img = p.createImageData(b.w, b.h), at = (i: number, k: number): number => ridge(dots, Math.min(0.9999, Math.max(0, (i + 0.5) / b.w)), Math.min(0.9999, Math.max(0, (k + 0.5) / b.h)));
  for (let k = 0; k < b.h; k++) for (let i = 0; i < b.w; i++) {
    const o = (k * b.w + i) * 4, h = at(i, k), dx = (at(i + 1, k) - at(i - 1, k)) * 2.6, dy = (at(i, k + 1) - at(i, k - 1)) * 2.6, l = Math.hypot(dx, dy, 1);
    if (slopes) { img.data[o] = toSrgb(0.5 - dx / l / 2); img.data[o + 1] = toSrgb(0.5 + dy / l / 2); img.data[o + 2] = toSrgb(0.5 + 1 / l / 2); }
    else {
      const rim = Math.min(i, k, b.w - 1 - i, b.h - 1 - k), grain = (((Math.imul(i + 7, 374761393) ^ Math.imul(k + 3, 668265263)) >>> 13) % 17) / 17 - 0.5, shade = (0.88 + 0.14 * h - Math.min(0.16, Math.hypot(dx, dy) * 0.14)) * (rim < 2 ? 0.72 : 1) + grain * 0.03;
      img.data[o] = 250 * shade; img.data[o + 1] = 196 * shade; img.data[o + 2] = 28 * shade;
    }
    img.data[o + 3] = 255;
  }
  p.putImageData(img, b.x, b.y);
}
function drawNotice(p: Pen, b: Box): void {
  p.fillStyle = '#fdd000'; p.fillRect(b.x, b.y, b.w, b.h);
  p.strokeStyle = '#15181b'; p.lineWidth = 5; p.strokeRect(b.x + 7, b.y + 7, b.w - 14, b.h - 14);
  // Steps that lead down.
  p.lineWidth = 7; p.lineJoin = 'miter'; p.beginPath(); p.moveTo(b.x + 24, b.y + 36);
  for (let i = 0; i < 3; i++) { p.lineTo(b.x + 42 + i * 17, b.y + 36 + i * 17); p.lineTo(b.x + 42 + i * 17, b.y + 53 + i * 17); }
  p.lineTo(b.x + 94, b.y + 87); p.stroke();
  p.fillStyle = '#15181b'; line(p, '계단 주의', b.x + 106, b.y + 46, 33, 118);
  line(p, '손잡이를 꼭 잡으세요', b.x + 106, b.y + 81, 17, 118);
}

/** Draws one of the two pictures on an empty canvas. */
export function drawAtlas(p: Pen, lit: boolean): void {
  p.fillStyle = '#000000'; p.fillRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
  EXIT_SITES.forEach((s, i) => { for (const side of [1, -1] as const) drawFace(p, faceBox(i, side), s, side, lit); });
  drawTile(p, DOTS, true, lit); drawTile(p, BARS, false, lit);
  if (lit) return;
  drawNotice(p, NOTE);
  p.fillStyle = '#ffffff'; p.fillRect(WHITE.x, WHITE.y, WHITE.w, WHITE.h);
}

export interface SubwayAtlas { readonly colour: Texture; readonly glow: Texture; dispose(): void }
function picture(lit: boolean): Texture {
  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (typeof document !== 'undefined') { canvas = document.createElement('canvas'); canvas.width = ATLAS_WIDTH; canvas.height = ATLAS_HEIGHT; }
  else if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(ATLAS_WIDTH, ATLAS_HEIGHT);
  const pen = canvas?.getContext('2d') as Pen | null | undefined;
  let t: Texture;
  if (canvas && pen) {
    drawAtlas(pen, lit);
    t = new CanvasTexture(canvas); t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 8;
  } else t = new DataTexture(new Uint8Array(lit ? [0, 0, 0, 255] : [255, 255, 255, 255]), 1, 1);
  t.colorSpace = SRGBColorSpace; t.name = 'anam_subway_craft.' + (lit ? 'glow' : 'colour'); t.needsUpdate = true;
  return t;
}
export function createSubwayAtlas(): SubwayAtlas {
  const colour = picture(false), glow = picture(true);
  let gone = false;
  return { colour, glow, dispose() { if (gone) return; gone = true; colour.dispose(); glow.dispose(); } };
}
