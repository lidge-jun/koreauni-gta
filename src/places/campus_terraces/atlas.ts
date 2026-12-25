/**
 * One canvas atlas of 1024 x 512 pixels: wood grain, paving, the lettering of the bins and the bicycle sign, and a laptop.
 * It is drawn at start-up, so the module ships no picture. Without a canvas (node tests) it falls back to one white pixel.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';

export const ATLAS_W = 1024;
export const ATLAS_H = 512;

/** Pixels from the top left corner. */
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export const CELLS = {
  wood: { x: 0, y: 0, w: 256, h: 128 },
  paving: { x: 0, y: 128, w: 256, h: 256 },
  header: { x: 256, y: 0, w: 640, h: 80 },
  general: { x: 256, y: 88, w: 176, h: 224 },
  plastic: { x: 440, y: 88, w: 176, h: 224 },
  cans: { x: 624, y: 88, w: 176, h: 224 },
  bicycle: { x: 808, y: 88, w: 208, h: 224 },
  keyboard: { x: 256, y: 320, w: 256, h: 176 },
  screen: { x: 520, y: 320, w: 256, h: 176 },
  white: { x: 800, y: 330, w: 64, h: 64 },
} as const satisfies Record<string, Rect>;

/** Lettering in the order of the bins from left to right. */
export const BIN_LABELS = [
  { cell: 'general', ko: '일반쓰레기', en: 'GENERAL', back: '#3d4247' },
  { cell: 'plastic', ko: '플라스틱', en: 'PLASTIC', back: '#1c67ac' },
  { cell: 'cans', ko: '캔·종이', en: 'CANS · PAPER', back: '#2c7f4a' },
] as const;
export const HEADER_TEXT = '분리수거 스테이션';
export const BICYCLE_TEXT = '자전거 보관대';

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
const fill = (g: Pen, r: Rect, colour: string): void => {
  g.fillStyle = colour;
  g.fillRect(r.x, r.y, r.w, r.h);
};
const write = (g: Pen, text: string, x: number, y: number, size: number, colour: string, room: number, weight = 800): void => {
  g.font = weight + ' ' + size + 'px ' + FONT;
  g.fillStyle = colour;
  g.fillText(text, x, y, room);
};
/** Same row of numbers every time, so that two starts draw the same picture. */
function numbers(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function paintWood(g: Pen): void {
  const c = CELLS.wood;
  const r = numbers(0x3a1f);
  fill(g, c, '#ececec');
  for (let i = 0; i < 90; i++) {
    const v = Math.round(168 + r() * 80);
    g.globalAlpha = 0.28;
    fill(g, { x: c.x, y: c.y + r() * (c.h - 3), w: c.w, h: 0.8 + r() * 2 }, 'rgb(' + v + ',' + (v - 6) + ',' + (v - 14) + ')');
  }
  g.globalAlpha = 1;
}
function paintPaving(g: Pen): void {
  const c = CELLS.paving;
  const r = numbers(0x51ab);
  fill(g, c, '#a9a9a6');
  const n = 5;
  const size = c.w / n;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      const v = Math.round(214 + r() * 32);
      fill(g, { x: c.x + i * size + 1.2, y: c.y + k * size + 1.2, w: size - 2.4, h: size - 2.4 }, 'rgb(' + v + ',' + v + ',' + (v - 5) + ')');
    }
  }
}

function paintBin(g: Pen, i: number): void {
  const { cell, ko, en, back } = BIN_LABELS[i]!;
  const c: Rect = CELLS[cell];
  const mid = c.x + c.w / 2;
  fill(g, c, back);
  const y = c.y + 78;
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  g.lineWidth = 7;
  g.lineJoin = 'round';
  g.beginPath();
  if (cell === 'general') {
    g.rect(mid - 25, y - 22, 50, 58);
    g.moveTo(mid - 36, y - 34);
    g.lineTo(mid + 36, y - 34);
    for (const x of [-9, 9]) {
      g.moveTo(mid + x, y - 8);
      g.lineTo(mid + x, y + 22);
    }
  } else if (cell === 'plastic') {
    g.moveTo(mid - 10, y - 46);
    g.lineTo(mid + 10, y - 46);
    g.lineTo(mid + 10, y - 28);
    g.lineTo(mid + 23, y - 10);
    g.lineTo(mid + 23, y + 38);
    g.lineTo(mid - 23, y + 38);
    g.lineTo(mid - 23, y - 10);
    g.lineTo(mid - 10, y - 28);
    g.closePath();
    g.moveTo(mid - 23, y + 12);
    g.lineTo(mid + 23, y + 12);
  } else {
    g.rect(mid - 48, y - 30, 38, 64);
    g.rect(mid + 8, y - 34, 42, 70);
    for (const k of [-16, 0, 16]) {
      g.moveTo(mid + 18, y + k);
      g.lineTo(mid + 40, y + k);
    }
  }
  g.stroke();
  write(g, ko, mid, c.y + 158, 34, '#ffffff', c.w - 18);
  write(g, en, mid, c.y + 194, 17, '#e6ebee', c.w - 18, 700);
}

function paintBicycle(g: Pen): void {
  const c = CELLS.bicycle;
  const mid = c.x + c.w / 2;
  fill(g, c, '#862633');
  g.strokeStyle = '#ffffff';
  g.lineWidth = 6;
  g.lineJoin = 'round';
  const y = c.y + 104;
  for (const x of [-42, 42]) {
    g.beginPath();
    g.arc(mid + x, y, 27, 0, Math.PI * 2);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(mid - 42, y);
  g.lineTo(mid - 20, y - 38);
  g.lineTo(mid + 26, y - 38);
  g.lineTo(mid - 4, y);
  g.lineTo(mid - 42, y);
  g.moveTo(mid - 4, y);
  g.lineTo(mid - 26, y - 50);
  g.moveTo(mid - 38, y - 50);
  g.lineTo(mid - 14, y - 50);
  g.moveTo(mid + 42, y);
  g.lineTo(mid + 22, y - 56);
  g.lineTo(mid + 38, y - 60);
  g.stroke();
  write(g, BICYCLE_TEXT, mid, c.y + 164, 31, '#ffffff', c.w - 18);
  write(g, 'BICYCLE PARKING', mid, c.y + 198, 16, '#f1dcdf', c.w - 18, 700);
}

function paintLaptop(g: Pen): void {
  const k = CELLS.keyboard;
  fill(g, k, '#b9bdc1');
  for (let row = 0; row < 5; row++) for (let i = 0; i < 13; i++) fill(g, { x: k.x + 16 + i * 17.4, y: k.y + 14 + row * 17, w: 14.6, h: 14 }, '#26292d');
  fill(g, { x: k.x + 84, y: k.y + 108, w: 88, h: 54 }, '#a6abb0');
  const s = CELLS.screen;
  fill(g, s, '#f4f6f8');
  fill(g, { x: s.x, y: s.y, w: s.w, h: 22 }, '#862633');
  fill(g, { x: s.x + 14, y: s.y + 36, w: 120, h: 11 }, '#3a4148');
  for (let i = 0; i < 7; i++) fill(g, { x: s.x + 14, y: s.y + 58 + i * 15, w: 96 + ((i * 37) % 44), h: 6 }, '#9aa3ab');
  fill(g, { x: s.x + 164, y: s.y + 38, w: 78, h: 58 }, '#d9b36a');
  fill(g, { x: s.x + 164, y: s.y + 106, w: 78, h: 48 }, '#8fb0cc');
}

export function paintAtlas(g: Pen): void {
  fill(g, { x: 0, y: 0, w: ATLAS_W, h: ATLAS_H }, '#ffffff');
  paintWood(g);
  paintPaving(g);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const h = CELLS.header;
  fill(g, h, '#862633');
  write(g, HEADER_TEXT, h.x + h.w / 2 - 96, h.y + h.h / 2 + 2, 46, '#ffffff', 380);
  write(g, 'RECYCLING', h.x + h.w / 2 + 206, h.y + h.h / 2 + 3, 28, '#f1dcdf', 180, 700);
  BIN_LABELS.forEach((_, i) => { paintBin(g, i); });
  paintBicycle(g);
  paintLaptop(g);
}

export function createAtlas(): Texture {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(ATLAS_W, ATLAS_H) : typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = ATLAS_W;
    canvas.height = ATLAS_H;
  }
  const g = canvas?.getContext('2d') as Pen | null | undefined;
  let t: Texture;
  if (canvas && g) {
    paintAtlas(g);
    t = new CanvasTexture(canvas as HTMLCanvasElement);
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 8;
  } else t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.name = 'campus_terraces.atlas';
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}
