/** The bronze plaques of all sculptures in one canvas atlas of two columns and three rows. */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MODULE_NAME, SCULPTURE_SITES } from './sites.ts';
import type { SculptureSite } from './sites.ts';

export const ATLAS_W = 1536;
export const ATLAS_H = 1152;
export const CELL_W = 768;
export const CELL_H = 384;
/** Pixels around a plaque that it does not show, so that no neighbour bleeds in. */
export const INSET_PX = 6;
/** The university and the sculpture, on every plaque. */
export const YEARS = '고려대학교 1905 · 제작 2026';

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const BRONZE = '#453020';
const FIELD = '#4a3220';
const BRASS = '#d9b36a';
const IVORY = '#f6f1e7';
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';

/** Corner of a plaque in the atlas, pixels from the top left. */
export const cellOf = (index: number): readonly [x: number, y: number] => [(index % 2) * CELL_W, Math.floor(index / 2) * CELL_H];

/** Texture coordinates of a plaque, u to the right and v up. */
export function plaqueUv(index: number): { u0: number; u1: number; v0: number; v1: number } {
  const [x, y] = cellOf(index);
  return { u0: (x + INSET_PX) / ATLAS_W, u1: (x + CELL_W - INSET_PX) / ATLAS_W, v0: 1 - (y + CELL_H - INSET_PX) / ATLAS_H, v1: 1 - (y + INSET_PX) / ATLAS_H };
}

function write(g: Canvas2D, words: string, x: number, y: number, px: number, weight: number, spacing: number, color: string): void {
  g.font = weight + ' ' + px + 'px ' + SERIF;
  g.letterSpacing = spacing + 'px';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  // The gap behind the last letter counts as width, so the middle moves by half of it.
  g.fillText(words, x + spacing / 2, y, CELL_W - 110);
}

function paintPlaque(g: Canvas2D, s: SculptureSite): void {
  const [x, y] = cellOf(s.index);
  const mid = x + CELL_W / 2;
  g.fillStyle = BRONZE;
  g.fillRect(x, y, CELL_W, CELL_H);
  g.fillStyle = FIELD;
  g.fillRect(x + 26, y + 26, CELL_W - 52, CELL_H - 52);
  g.strokeStyle = BRASS;
  g.lineWidth = 4;
  g.strokeRect(x + 26, y + 26, CELL_W - 52, CELL_H - 52);
  g.fillStyle = BRASS;
  for (const dx of [46, CELL_W - 46]) for (const dy of [46, CELL_H - 46]) {
    g.beginPath();
    g.arc(x + dx, y + dy, 7, 0, Math.PI * 2);
    g.fill();
  }
  write(g, s.title, mid, y + 118, 96, 800, 8, IVORY);
  write(g, s.english, mid, y + 206, 46, 700, 2, BRASS);
  g.fillStyle = BRASS;
  g.fillRect(mid - 200, y + 244, 400, 3);
  write(g, YEARS, mid, y + 281, 34, 700, 2, IVORY);
  write(g, s.material, mid, y + 324, 27, 700, 2, BRASS);
}

/** Draws the whole atlas. */
export function paintPlaques(g: Canvas2D): void {
  for (const s of SCULPTURE_SITES) paintPlaque(g, s);
}

export interface PlaqueAtlas {
  readonly texture: Texture;
  /** True when the plaques are really drawn, false for the plain stand-in without a canvas. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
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

export function createPlaqueAtlas(): PlaqueAtlas {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array([92, 64, 40, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = MODULE_NAME + '.plaques_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintPlaques(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = MODULE_NAME + '.plaques';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintPlaques(s.g);
      texture.needsUpdate = true;
    },
  };
}
