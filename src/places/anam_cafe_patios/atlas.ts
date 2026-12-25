/**
 * Pictures of 'anam_cafe_patios', drawn at start-up so that the module ships no file:
 *   1. an atlas of 1024 x 1024 with table tops, seat wood, coffee, cake, lamp shade, clay and leaves
 *   2. the emissive map of the same layout, 512 x 512: the lit shade and the warm light that it throws on the table. Everything else is black.
 * Without a canvas, as in Node, the first is one white pixel and the second one black pixel.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { LAMP_V_M, TOP_R_M } from './sites.ts';

export const ATLAS_SIZE = 1024;
export const GLOW_SIZE = 512;
/** Pixels from the top left corner of the atlas. */
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export const CELLS = {
  wood: { x: 0, y: 0, w: 512, h: 512 },
  terrazzo: { x: 512, y: 0, w: 512, h: 512 },
  latte: { x: 0, y: 512, w: 192, h: 192 },
  iced: { x: 192, y: 512, w: 256, h: 192 },
  shade: { x: 448, y: 512, w: 256, h: 192 },
  cakeSide: { x: 704, y: 512, w: 256, h: 128 },
  cakeTop: { x: 704, y: 640, w: 192, h: 128 },
  slat: { x: 0, y: 704, w: 512, h: 96 },
  clay: { x: 0, y: 800, w: 512, h: 96 },
  leaf: { x: 512, y: 768, w: 96, h: 192 },
  soil: { x: 608, y: 768, w: 128, h: 128 },
  white: { x: 896, y: 896, w: 128, h: 128 },
} as const satisfies Record<string, Rect>;
/** Cells that shine after dark. */
export const LIT_CELLS = ['wood', 'terrazzo', 'shade'] as const;

export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Same row of numbers every time, so that two starts draw the same picture. */
function numbers(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function fill(g: Pen, x: number, y: number, w: number, h: number, colour: string): void {
  g.fillStyle = colour;
  g.fillRect(x, y, w, h);
}
function oval(g: Pen, x: number, y: number, rx: number, ry: number, colour: string, turn = 0): void {
  g.fillStyle = colour;
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
}
/** Draws one cell with its own origin and nothing outside it. */
function inCell(g: Pen, c: Rect, draw: (w: number, h: number) => void): void {
  g.save();
  g.beginPath();
  g.rect(c.x, c.y, c.w, c.h);
  g.clip();
  g.translate(c.x, c.y);
  draw(c.w, c.h);
  g.restore();
}

/** Boards of warm oak side by side, with grain along x. */
function planks(g: Pen, w: number, h: number, rows: number, seed: number): void {
  const r = numbers(seed);
  const tones = ['#b97a45', '#c4864f', '#ad6e3c', '#bf8049', '#b27440'];
  for (let i = 0; i < rows; i++) {
    const [y0, y1] = [(i * h) / rows, ((i + 1) * h) / rows];
    fill(g, 0, y0, w, y1 - y0 + 1, tones[Math.floor(r() * tones.length)]!);
    for (let k = 0; k < 26; k++) {
      const y = y0 + r() * (y1 - y0);
      g.strokeStyle = r() < 0.6 ? 'rgba(92,50,20,' + (0.08 + r() * 0.16).toFixed(3) + ')' : 'rgba(240,196,140,' + (0.06 + r() * 0.12).toFixed(3) + ')';
      g.lineWidth = 0.8 + r() * 1.8;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 9, w * 0.65, y + (r() - 0.5) * 9, w, y + (r() - 0.5) * 5);
      g.stroke();
    }
    if (rows > 1) fill(g, 0, y0 - 1.5, w, 3, 'rgba(58,30,12,0.75)');
  }
}

function terrazzo(g: Pen, w: number, h: number): void {
  const r = numbers(0x7e44);
  fill(g, 0, 0, w, h, '#ece4d6');
  const chips = ['#c9694a', '#d9a066', '#8c8a83', '#5d6660', '#e8c9a4', '#a9533c', '#b9b3a7', '#f8f4ea'];
  for (let i = 0; i < 620; i++) {
    const s = i < 90 ? 8 + r() * 9 : 2 + r() * 5;
    const [x, y, turn] = [r() * w, r() * h, r() * Math.PI];
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.fillStyle = chips[Math.floor(r() * chips.length)]!;
    g.beginPath();
    const n = 5;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const q = s * (0.6 + r() * 0.5);
      if (k) g.lineTo(Math.cos(a) * q, Math.sin(a) * q * 0.75); else g.moveTo(q, 0);
    }
    g.closePath();
    g.fill();
    g.restore();
  }
}

export function paintAtlas(g: Pen): void {
  fill(g, 0, 0, ATLAS_SIZE, ATLAS_SIZE, '#ffffff');
  inCell(g, CELLS.wood, (w, h) => { planks(g, w, h, 6, 0x0a51); });
  inCell(g, CELLS.terrazzo, (w, h) => { terrazzo(g, w, h); });
  inCell(g, CELLS.slat, (w, h) => { planks(g, w, h, 1, 0x51a7); });

  // Latte with a leaf of milk foam.
  inCell(g, CELLS.latte, (w, h) => {
    fill(g, 0, 0, w, h, '#8a5430');
    oval(g, w / 2, h / 2, w * 0.43, h * 0.43, '#a76c3f');
    for (let i = 0; i < 5; i++) {
      const y = h * (0.7 - i * 0.1);
      const s = w * (0.27 - i * 0.038);
      for (const e of [-1, 1]) oval(g, w / 2 + e * s * 0.42, y, s * 0.62, h * 0.032, '#f6e8d2', e * -0.55);
    }
    oval(g, w / 2, h * 0.25, w * 0.055, h * 0.07, '#f6e8d2');
    fill(g, w / 2 - 1.5, h * 0.2, 3, h * 0.6, '#a76c3f');
  });

  // Iced americano seen through its cup: pale rim, ice, dark coffee.
  inCell(g, CELLS.iced, (w, h) => {
    const coffee = g.createLinearGradient(0, 0, 0, h);
    coffee.addColorStop(0, '#d8cdbf');
    coffee.addColorStop(0.17, '#cdbda9');
    coffee.addColorStop(0.21, '#6b3a1b');
    coffee.addColorStop(0.6, '#3a1c0c');
    coffee.addColorStop(1, '#2a1409');
    g.fillStyle = coffee;
    g.fillRect(0, 0, w, h);
    const r = numbers(0x1ced);
    for (let i = 0; i < 15; i++) {
      g.save();
      g.translate((i + 0.3 + r() * 0.4) * (w / 15), h * (0.2 + r() * 0.34));
      g.rotate((r() - 0.5) * 1.2);
      const s = 20 + r() * 12;
      fill(g, -s / 2, -s / 2, s, s, 'rgba(222,190,156,0.42)');
      fill(g, -s / 2, -s / 2, s, 3, 'rgba(255,246,230,0.7)');
      fill(g, -s / 2, -s / 2, 3, s, 'rgba(255,246,230,0.45)');
      g.restore();
    }
  });

  inCell(g, CELLS.shade, (w, h) => {
    const cloth = g.createLinearGradient(0, 0, 0, h);
    cloth.addColorStop(0, '#f0e2c6');
    cloth.addColorStop(1, '#faf1de');
    g.fillStyle = cloth;
    g.fillRect(0, 0, w, h);
  });

  // Strawberry cake: sponge, cream, berries, cream, sponge, and cream with berries on top.
  inCell(g, CELLS.cakeSide, (w, h) => {
    const layers: readonly (readonly [number, string])[] = [[0, '#fffaf0'], [0.16, '#e9bd76'], [0.42, '#fffaf0'], [0.62, '#e9bd76'], [0.92, '#c98f4b']];
    for (const [from, colour] of layers) fill(g, 0, h * from, w, h * (1 - from), colour);
    for (let i = 0; i < 6; i++) oval(g, (i + 0.5) * (w / 6), h * 0.52, w * 0.055, h * 0.07, i % 2 ? '#d8344a' : '#e4566a');
    const r = numbers(0xcace);
    for (let i = 0; i < 90; i++) fill(g, r() * w, h * (r() < 0.5 ? 0.18 + r() * 0.2 : 0.64 + r() * 0.24), 2.5, 2, 'rgba(160,104,44,0.45)');
  });
  inCell(g, CELLS.cakeTop, (w, h) => {
    fill(g, 0, 0, w, h, '#fffaf0');
    const r = numbers(0x5b3a);
    for (let i = 0; i < 40; i++) oval(g, r() * w, r() * h, 2 + r() * 2, 1.6, r() < 0.4 ? 'rgba(214,60,80,0.75)' : 'rgba(236,222,196,0.9)');
  });

  inCell(g, CELLS.clay, (w, h) => {
    fill(g, 0, 0, w, h, '#c56a43');
    const r = numbers(0xc1a7);
    for (let i = 0; i < 70; i++) fill(g, r() * w, r() * h, 24 + r() * 120, 1 + r() * 2, r() < 0.5 ? 'rgba(236,172,134,0.28)' : 'rgba(122,54,30,0.22)');
    for (let i = 0; i < 26; i++) oval(g, r() * w, h * (0.55 + r() * 0.45), 5 + r() * 18, 3 + r() * 6, 'rgba(240,214,192,0.16)');
  });
  inCell(g, CELLS.leaf, (w, h) => {
    const green = g.createLinearGradient(0, 0, 0, h);
    green.addColorStop(0, '#a5b97c');
    green.addColorStop(1, '#5e7d45');
    g.fillStyle = green;
    g.fillRect(0, 0, w, h);
    fill(g, w / 2 - 2, 0, 4, h, 'rgba(214,226,172,0.8)');
  });
  inCell(g, CELLS.soil, (w, h) => {
    fill(g, 0, 0, w, h, '#3b2a1e');
    const r = numbers(0x5011);
    for (let i = 0; i < 160; i++) oval(g, r() * w, r() * h, 1.5 + r() * 3.5, 1.5 + r() * 2.5, r() < 0.5 ? '#574132' : '#241810');
  });
}

/** The scale of g is that of the atlas. The table tops keep their own picture, so grain and chips stay visible in the lamp light. */
export function paintGlow(g: Pen, atlas: CanvasImageSource): void {
  g.globalCompositeOperation = 'source-over';
  fill(g, 0, 0, ATLAS_SIZE, ATLAS_SIZE, '#000000');
  for (const name of ['wood', 'terrazzo'] as const) {
    inCell(g, CELLS[name], (w, h) => {
      const c = CELLS[name];
      g.drawImage(atlas, c.x, c.y, c.w, c.h, 0, 0, w, h);
      // The lamp stands off the middle of the table. Its foot is in shadow, then the light is strongest and fades towards the rim.
      const [x, y] = [w / 2, h * (0.5 + LAMP_V_M / (2 * TOP_R_M))];
      const pool = g.createRadialGradient(x, y, 0, x, y, w * 0.62);
      pool.addColorStop(0, 'rgb(150,96,44)');
      pool.addColorStop(0.12, 'rgb(205,136,66)');
      pool.addColorStop(0.45, 'rgb(130,80,34)');
      pool.addColorStop(1, 'rgb(34,18,6)');
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = pool;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
    });
  }
  inCell(g, CELLS.shade, (w, h) => {
    const bulb = g.createLinearGradient(0, 0, 0, h);
    bulb.addColorStop(0, '#e79a45');
    bulb.addColorStop(0.55, '#ffc674');
    bulb.addColorStop(1, '#ffd994');
    g.fillStyle = bulb;
    g.fillRect(0, 0, w, h);
  });
}

type Surface = { readonly canvas: OffscreenCanvas | HTMLCanvasElement; readonly g: Pen };
function surface(size: number): Surface | null {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return null;
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d') as Pen | null;
  return g ? { canvas, g } : null;
}
function finish(t: Texture, name: string): Texture {
  t.name = 'anam_cafe_patios.' + name;
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}
function pictureOf(s: Surface): Texture {
  const t = new CanvasTexture(s.canvas as HTMLCanvasElement);
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 8;
  return t;
}

export interface PatioAtlas { readonly map: Texture; readonly glow: Texture }
export function createAtlas(): PatioAtlas {
  const art = surface(ATLAS_SIZE);
  const light = art && surface(GLOW_SIZE);
  if (!art || !light) {
    return { map: finish(new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), 'atlas'), glow: finish(new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1), 'glow') };
  }
  paintAtlas(art.g);
  light.g.scale(GLOW_SIZE / ATLAS_SIZE, GLOW_SIZE / ATLAS_SIZE);
  paintGlow(light.g, art.canvas);
  return { map: finish(pictureOf(art), 'atlas'), glow: finish(pictureOf(light), 'glow') };
}
