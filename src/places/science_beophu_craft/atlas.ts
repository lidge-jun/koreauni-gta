/**
 * Two canvas atlases of 2048 x 1024 pixels, one per district, each with a picture of what shines at night at half that size.
 * Without a canvas (node tests) both fall back to a single pixel.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { SHOP_SIGNS, TOTEM_NAMES } from './sites.ts';
import type { ShopSign } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;
/** Size of the night pictures against the colour pictures. */
export const GLOW_SCALE = 0.5;
export const CRIMSON = '#862633';

/** Pixels from the top left corner. */
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export const totemCell = (i: number): Rect => ({ x: i * 256, y: 0, w: 256, h: 768 });
export const fasciaCell = (i: number): Rect => ({ x: (i % 2) * 768, y: Math.floor(i / 2) * 160, w: 768, h: 160 });
export const bladeCell = (i: number): Rect => ({ x: i * 192, y: 640, w: 192, h: 384 });

export const SCIENCE_CELLS = {
  module: { x: 16, y: 784, w: 440, h: 232 },
  white: { x: 512, y: 800, w: 64, h: 64 },
  lamp: { x: 640, y: 800, w: 64, h: 64 },
} as const satisfies Record<string, Rect>;
export const BEOPHU_CELLS = {
  grille: { x: 1552, y: 16, w: 240, h: 170 },
  fabric: { x: 1552, y: 256, w: 480, h: 240 },
  white: { x: 1552, y: 560, w: 64, h: 64 },
  lamp: { x: 1680, y: 560, w: 64, h: 64 },
} as const satisfies Record<string, Rect>;

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** 'colour' is the surface by day, 'glow' only what is lit from inside at night. */
export type Layer = 'colour' | 'glow';
const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

function write(g: Pen, text: string, x: number, y: number, size: number, colour: string, room: number, weight = 900): void {
  g.font = `${weight} ${size}px ${FONT}`;
  g.fillStyle = colour;
  g.fillText(text, x, y, room);
}
function fill(g: Pen, r: Rect, colour: string): void {
  g.fillStyle = colour;
  g.fillRect(r.x, r.y, r.w, r.h);
}

function paintTotem(g: Pen, i: number, layer: Layer): void {
  const c = totemCell(i);
  const { ko, en } = TOTEM_NAMES[i]!;
  const mid = c.x + c.w / 2;
  const lit = layer === 'glow';
  fill(g, c, lit ? '#000000' : '#262a2e');
  if (!lit) {
    fill(g, { ...c, h: 124 }, CRIMSON);
    fill(g, { x: c.x, y: 124, w: c.w, h: 5 }, '#c9ced1');
    fill(g, { x: c.x, y: 690, w: c.w, h: 78 }, '#1b1e21');
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  write(g, '고려대학교', mid, 50, 38, '#ffffff', c.w - 32, 800);
  write(g, 'KOREA UNIVERSITY', mid, 90, 18, '#f1dcdf', c.w - 32, 700);
  // The name runs down the pillar, one syllable below the other, with a short gap where the words part.
  const letters = [...ko];
  const steps = letters.reduce((n, l) => n + (l === ' ' ? 0.35 : 1), 0);
  const step = Math.min(108, 500 / steps);
  let y = 408 - (steps * step) / 2;
  for (const l of letters) {
    if (l === ' ') {
      y += step * 0.35;
      continue;
    }
    write(g, l, mid, y + step / 2, Math.round(step * 0.86), '#ffffff', c.w - 40);
    y += step;
  }
  write(g, en, mid, 716, 21, '#ffffff', c.w - 28, 700);
  write(g, 'SCIENCE CAMPUS', mid, 745, 15, '#d8a3ab', c.w - 28, 700);
}

/** One photovoltaic module lying on its long side: six by ten cells behind glass in an aluminium frame. */
function paintModule(g: Pen): void {
  const c = SCIENCE_CELLS.module;
  fill(g, { x: c.x - 8, y: c.y - 8, w: c.w + 16, h: c.h + 16 }, '#b9c0c5');
  fill(g, { x: c.x + 7, y: c.y + 7, w: c.w - 14, h: c.h - 14 }, '#8f9dab');
  const nx = 10;
  const ny = 6;
  const w = (c.w - 18) / nx;
  const h = (c.h - 18) / ny;
  for (let k = 0; k < ny; k++) {
    for (let i = 0; i < nx; i++) {
      const x = c.x + 9 + i * w;
      const y = c.y + 9 + k * h;
      fill(g, { x: x + 1.5, y: y + 1.5, w: w - 3, h: h - 3 }, (i + k) % 3 ? '#14274a' : '#182f58');
      for (const q of [0.33, 0.66]) fill(g, { x: x + 1.5, y: y + h * q, w: w - 3, h: 1 }, '#7f93ad');
    }
  }
}

/** The lit panel is dimmed at night, so that white and yellow boards do not glare. */
const DIM = 'rgba(0, 0, 0, 0.4)';

function paintFascia(g: Pen, i: number, s: ShopSign, layer: Layer): void {
  const c = fasciaCell(i);
  const mid = c.y + c.h / 2;
  fill(g, c, s.back);
  if (layer === 'glow') fill(g, c, DIM);
  fill(g, { x: c.x, y: c.y + c.h - 14, w: c.w, h: 14 }, s.accent);
  fill(g, { x: c.x + 22, y: c.y + 26, w: 12, h: c.h - 66 }, s.accent);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  write(g, s.text, c.x + c.w / 2 + 14, mid - 4, s.text.length > 9 ? 76 : 96, s.ink, c.w - 96);
}

function paintBlade(g: Pen, i: number, s: ShopSign, layer: Layer): void {
  const c = bladeCell(i);
  const mid = c.x + c.w / 2;
  fill(g, c, s.back);
  if (layer === 'glow') fill(g, c, DIM);
  fill(g, { ...c, h: 16 }, s.accent);
  fill(g, { ...c, y: c.y + c.h - 16, h: 16 }, s.accent);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const step = (c.h - 56) / s.tall.length;
  s.tall.forEach((t, k) => {
    const size = Math.min(step * 0.9, t.length === 1 ? 112 : t.length === 2 ? 84 : t.length === 3 ? 58 : 44);
    write(g, t, mid, c.y + 28 + step * (k + 0.5), Math.round(size), k === s.tall.length - 1 && s.tall.length > 2 ? s.accent : s.ink, c.w - 18);
  });
}

/** Front of an outdoor unit: louvred casing with the dark round of the fan. */
function paintGrille(g: Pen): void {
  const c = BEOPHU_CELLS.grille;
  fill(g, { x: c.x - 8, y: c.y - 8, w: c.w + 16, h: c.h + 16 }, '#dedfda');
  const x = c.x + 86;
  const y = c.y + c.h / 2;
  g.fillStyle = '#34383a';
  g.beginPath();
  g.arc(x, y, 70, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#c9ccc8';
  g.lineWidth = 2.5;
  for (let r = 12; r <= 68; r += 11) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * 70, y + Math.sin(a) * 70);
    g.stroke();
  }
  for (let q = c.y + 24; q < c.y + c.h - 20; q += 12) fill(g, { x: c.x + 172, y: q, w: 54, h: 4 }, '#9ea29f');
}

/** Woven stripes in light greys, coloured by the tint of each awning. */
function paintFabric(g: Pen): void {
  const c = BEOPHU_CELLS.fabric;
  for (let i = 0; i < 12; i++) fill(g, { x: c.x + i * 40, y: c.y, w: 40, h: c.h }, i % 2 ? '#ffffff' : '#c4c4c2');
}

export function paintScience(g: Pen, layer: Layer): void {
  fill(g, { x: 0, y: 0, w: ATLAS_W, h: ATLAS_H }, layer === 'glow' ? '#000000' : '#ffffff');
  TOTEM_NAMES.forEach((_, i) => paintTotem(g, i, layer));
  if (layer === 'colour') paintModule(g);
  fill(g, SCIENCE_CELLS.lamp, layer === 'glow' ? '#ffe2b4' : '#fff6e4');
}
export function paintBeophu(g: Pen, layer: Layer): void {
  fill(g, { x: 0, y: 0, w: ATLAS_W, h: ATLAS_H }, layer === 'glow' ? '#000000' : '#ffffff');
  SHOP_SIGNS.forEach((s, i) => {
    paintFascia(g, i, s, layer);
    paintBlade(g, i, s, layer);
  });
  if (layer === 'colour') {
    paintGrille(g);
    paintFabric(g);
  }
  fill(g, BEOPHU_CELLS.lamp, layer === 'glow' ? '#ffd9a0' : '#fff2dc');
}

function draw(name: string, layer: Layer, paint: (g: Pen, layer: Layer) => void): Texture {
  const k = layer === 'glow' ? GLOW_SCALE : 1;
  const w = ATLAS_W * k;
  const h = ATLAS_H * k;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas?.getContext('2d') as Pen | null | undefined;
  let t: Texture;
  if (canvas && g) {
    g.scale(k, k);
    paint(g, layer);
    t = new CanvasTexture(canvas as HTMLCanvasElement);
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 8;
  } else {
    const v = layer === 'glow' ? 0 : 255;
    t = new DataTexture(new Uint8Array([v, v, v, 255]), 1, 1);
  }
  t.name = `science_beophu_craft.${name}.${layer}`;
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

export interface Atlas { readonly colour: Texture; readonly glow: Texture }
export const createScienceAtlas = (): Atlas => ({ colour: draw('science', 'colour', paintScience), glow: draw('science', 'glow', paintScience) });
export const createBeophuAtlas = (): Atlas => ({ colour: draw('beophu', 'colour', paintBeophu), glow: draw('beophu', 'glow', paintBeophu) });
