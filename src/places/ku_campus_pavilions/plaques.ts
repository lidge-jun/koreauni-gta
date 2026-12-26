/**
 * The name boards: one atlas drawn with Canvas2D, a row for each pavilion with its Korean and its English name on crimson with a bronze frame.
 * Without a canvas, as in the tests, a plain crimson texture takes its place.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MODULE_NAME, PAVILION_COUNT, PAVILION_SITES } from './sites.ts';
import type { PavilionSite } from './sites.ts';

export const CELL_W = 1024;
export const CELL_H = 200;
export const ATLAS_W = CELL_W;
export const ATLAS_H = CELL_H * PAVILION_COUNT;
/** Pixels around a board that it does not show, so that no neighbour bleeds in. */
export const INSET_PX = 6;

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const CRIMSON = '#7a0a26';
const FIELD = '#8b0029';
const BRONZE = '#c99a55';
const IVORY = '#fbf4e4';
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';

/** Texture coordinates of a board, u to the right and v up. */
export function plaqueUv(index: number): { u0: number; u1: number; v0: number; v1: number } {
  const y = index * CELL_H;
  return { u0: INSET_PX / ATLAS_W, u1: (CELL_W - INSET_PX) / ATLAS_W, v0: 1 - (y + CELL_H - INSET_PX) / ATLAS_H, v1: 1 - (y + INSET_PX) / ATLAS_H };
}

function write(g: Canvas2D, words: string, y: number, px: number, weight: number, spacing: number, color: string): void {
  g.font = weight + ' ' + px + 'px ' + SERIF;
  g.letterSpacing = spacing + 'px';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  // The gap behind the last letter counts as width, so the middle moves by half of it.
  g.fillText(words, CELL_W / 2 + spacing / 2, y, CELL_W - 190);
}

function paintPlaque(g: Canvas2D, s: PavilionSite): void {
  const y = s.index * CELL_H;
  g.fillStyle = CRIMSON;
  g.fillRect(0, y, CELL_W, CELL_H);
  g.fillStyle = FIELD;
  g.fillRect(20, y + 20, CELL_W - 40, CELL_H - 40);
  g.strokeStyle = BRONZE;
  g.lineWidth = 5;
  g.strokeRect(20, y + 20, CELL_W - 40, CELL_H - 40);
  g.fillStyle = BRONZE;
  // A bronze lozenge on either side of the name.
  for (const x of [62, CELL_W - 62]) {
    g.beginPath();
    g.moveTo(x, y + CELL_H / 2 - 17);
    g.lineTo(x + 11, y + CELL_H / 2);
    g.lineTo(x, y + CELL_H / 2 + 17);
    g.lineTo(x - 11, y + CELL_H / 2);
    g.closePath();
    g.fill();
  }
  write(g, s.title, y + 80, 86, 800, 12, IVORY);
  write(g, s.english, y + 149, 40, 800, 3, BRONZE);
}

/** Draws the whole atlas. */
export function paintPlaques(g: Canvas2D): void {
  for (const s of PAVILION_SITES) paintPlaque(g, s);
}

export interface PlaqueAtlas {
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

export function createPlaqueAtlas(): PlaqueAtlas {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array([139, 0, 41, 255]), 1, 1, RGBAFormat, UnsignedByteType);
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
