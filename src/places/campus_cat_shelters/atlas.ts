/**
 * One canvas atlas of 2048 x 512 pixels: a column for each shelter with its notice board above and its name plate below.
 * A mesh carries the texture coordinates of the first column and moves them by a column for every further shelter.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { CATS } from './cats.ts';
import { SHELTER_SITES } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 512;
export const COLUMN_PX = 408;
/** x, y, width, height in pixels of the first column. */
export const BOARD_PART = [4, 4, 380, 400] as const;
export const PLATE_PART = [4, 412, 380, 95] as const;
export const BOARD_LINES = ['고대 냥이 급식소', '사료 외 음식 금지'] as const;

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const CRIMSON = '#8b0029';
const IVORY = '#f6f1e7';
const INK = '#1a1715';
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

function write(g: Canvas2D, words: string, x: number, y: number, px: number, font: string, color: string, width: number): void {
  g.font = '800 ' + px + 'px ' + font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(words, x, y, width);
}
function fill(g: Canvas2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function paw(g: Canvas2D, color: string, x: number, y: number, r: number): void {
  g.fillStyle = color;
  for (const [dx, dy, rx, ry] of [[0, 0.35, 0.62, 0.5], [-0.78, -0.18, 0.24, 0.32], [-0.29, -0.62, 0.25, 0.34], [0.29, -0.62, 0.25, 0.34], [0.78, -0.18, 0.24, 0.32]] as const) {
    g.beginPath();
    g.ellipse(x + dx * r, y + dy * r, rx * r, ry * r, 0, 0, Math.PI * 2);
    g.fill();
  }
}

/** Draws the whole atlas. */
export function paintShelterAtlas(g: Canvas2D): void {
  fill(g, IVORY, 0, 0, ATLAS_W, ATLAS_H);
  for (const { index, name } of SHELTER_SITES) {
    const shift = index * COLUMN_PX;
    const [bx, by, w, h] = BOARD_PART;
    const x = bx + shift;
    const mid = x + w / 2;
    // The board: whose house this is, and what not to bring.
    fill(g, CRIMSON, x - 4, by - 4, w + 8, 96);
    write(g, BOARD_LINES[0], mid, by + 48, 45, SERIF, IVORY, w - 28);
    paw(g, CRIMSON, mid, by + 150, 38);
    // The first word is the place. The rest is the larger line.
    const cut = name.indexOf(' ');
    write(g, name.slice(0, cut), mid, by + 222, 34, SANS, INK, w - 40);
    write(g, name.slice(cut + 1), mid, by + 276, 56, SERIF, INK, w - 32);
    fill(g, INK, x + 26, by + 318, w - 52, 3);
    write(g, BOARD_LINES[1], mid, by + 360, 38, SANS, CRIMSON, w - 40);
    // The plate over the entrance.
    const [, py, pw, ph] = PLATE_PART;
    fill(g, CRIMSON, x - 4, py - 4, pw + 8, ph + 8);
    paw(g, IVORY, x + 48, py + ph / 2 + 2, 24);
    paw(g, IVORY, x + pw - 48, py + ph / 2 + 2, 24);
    write(g, CATS[index]!.name, mid, py + ph / 2 + 3, 64, SERIF, IVORY, pw - 170);
  }
}

export interface ShelterAtlas {
  readonly texture: Texture;
  /** True when the boards are really drawn, false for the plain stand-in without a canvas. */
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

export function createShelterAtlas(): ShelterAtlas {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array([246, 241, 231, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = 'campus_cat_shelters.atlas_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintShelterAtlas(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = 'campus_cat_shelters.atlas';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintShelterAtlas(s.g);
      texture.needsUpdate = true;
    },
  };
}
