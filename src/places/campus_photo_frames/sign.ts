/** The headers of all arches in one canvas atlas: a row for each site with 'KOREA UNIVERSITY 1905' above the name of the place. */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MODULE_NAME, PHOTO_FRAME_SITES } from './sites.ts';

export const ATLAS_W = 1536;
export const ATLAS_H = 864;
/** Distance between two rows, pixels. */
export const ROW_PX = 216;
/** x, y, width and height of the first header, pixels. The colour runs on around it, so that no other row bleeds in. */
export const HEADER_PART = [28, 4, 1480, 208] as const;
export const HEADLINE = 'KOREA UNIVERSITY 1905';

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const CRIMSON = '#8b0029';
const IVORY = '#f6f1e7';
const BRASS = '#d9b36a';
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';

function write(g: Canvas2D, words: string, x: number, y: number, px: number, spacing: number, width: number): void {
  g.font = '800 ' + px + 'px ' + SERIF;
  g.letterSpacing = spacing + 'px';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = IVORY;
  // The gap behind the last letter counts as width, so the middle moves by half of it.
  g.fillText(words, x + spacing / 2, y, width);
}

function diamond(g: Canvas2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.moveTo(x - r, y);
  g.lineTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.closePath();
  g.fill();
}

/** Draws every row. */
export function paintSigns(g: Canvas2D): void {
  g.fillStyle = CRIMSON;
  g.fillRect(0, 0, ATLAS_W, ATLAS_H);
  const [x, y0, w, h] = HEADER_PART;
  const mid = x + w / 2;
  for (const { index, title } of PHOTO_FRAME_SITES) {
    const y = y0 + index * ROW_PX;
    g.strokeStyle = BRASS;
    g.lineWidth = 3;
    g.strokeRect(x + 13.5, y + 13.5, w - 27, h - 27);
    write(g, HEADLINE, mid, y + 80, 92, 9, w - 90);
    write(g, title, mid, y + 157, 56, 14, w - 500);
    g.fillStyle = BRASS;
    // Rules on both sides of the name end in a small diamond.
    for (const side of [-1, 1]) {
      g.fillRect(side < 0 ? mid - 520 : mid + 250, y + 155, 270, 3);
      diamond(g, mid + side * 232, y + 156.5, 9);
    }
  }
}

export interface SignAtlas {
  readonly texture: Texture;
  /** True when the headers are really drawn, false for the plain stand-in without a canvas. */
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

export function createSignAtlas(): SignAtlas {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array([139, 0, 41, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = MODULE_NAME + '.signs_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintSigns(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = MODULE_NAME + '.signs';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintSigns(s.g);
      texture.needsUpdate = true;
    },
  };
}
