/** The polished plates of all name stones in one canvas atlas: a row for each site with the Korean name, the English name and 'KOREA UNIVERSITY 1905'. */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MODULE_NAME, MONOLITH_COUNT, MONOLITH_SITES } from './sites.ts';
import type { MonolithSite } from './sites.ts';

export const ATLAS_W = 640;
/** Distance between two rows, pixels. */
export const ROW_PX = 340;
export const ATLAS_H = ROW_PX * MONOLITH_COUNT;
/** x, y, width and height of the first plate, pixels. The stone runs on around it, so that no other row bleeds in. */
export const PLATE_PART = [20, 8, 600, 324] as const;
export const HEADLINE = 'KOREA UNIVERSITY 1905';

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const STONE = '#1c1a1d';
const IVORY = '#f6f1e7';
const BRASS = '#d6ae66';
const CRIMSON = '#a30a35';
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
/** Width of the plate that letters may take, pixels. */
const LINE_PX = 524;

/** Steady numbers from 0 to 1 that look random. */
const scatter = (i: number): number => { const n = Math.sin(i * 91.7 + 4.3) * 43758.5453; return n - Math.floor(n); };

/** Long English names take two lines, cut at the space nearest to the middle. */
export function englishLines(name: string): readonly string[] {
  if (name.length <= 32) return [name];
  let cut = -1;
  for (let i = name.indexOf(' '); i >= 0; i = name.indexOf(' ', i + 1)) if (cut < 0 || Math.abs(i - name.length / 2) < Math.abs(cut - name.length / 2)) cut = i;
  return cut < 0 ? [name] : [name.slice(0, cut), name.slice(cut + 1)];
}

function write(g: Canvas2D, words: string, x: number, y: number, px: number, spacing: number, color: string): void {
  g.font = '800 ' + px + 'px ' + SERIF;
  g.letterSpacing = spacing + 'px';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  // The gap behind the last letter counts as width, so the middle moves by half of it.
  g.fillText(words, x + spacing / 2, y, LINE_PX);
}

function paintRow(g: Canvas2D, { index, name, english }: MonolithSite): void {
  const [x, y0, w, h] = PLATE_PART;
  const y = y0 + index * ROW_PX;
  const mid = x + w / 2;
  // Fine grains in the polished stone.
  for (let i = 0; i < 520; i++) {
    const n = index * 1000 + i;
    g.fillStyle = scatter(n + 0.3) > 0.5 ? 'rgba(255,248,238,0.07)' : 'rgba(0,0,0,0.28)';
    g.fillRect(scatter(n) * ATLAS_W, (index + scatter(n + 0.6)) * ROW_PX, 1.6, 1.6);
  }
  g.strokeStyle = BRASS;
  g.lineWidth = 2.5;
  g.strokeRect(x + 14, y + 14, w - 28, h - 28);

  write(g, HEADLINE, mid, y + 56, 25, 4.5, BRASS);
  g.fillStyle = BRASS;
  for (const side of [-1, 1]) g.fillRect(side < 0 ? mid - 262 : mid + 206, y + 55, 56, 2);
  write(g, name, mid, y + 146, Math.min(96, Math.floor(LINE_PX / (name.length * 1.06))), 4, IVORY);
  g.fillStyle = CRIMSON;
  g.fillRect(mid - 60, y + 208, 120, 5);
  const lines = englishLines(english);
  lines.forEach((line, i) => { write(g, line, mid, y + (lines.length === 1 ? 256 : 242 + i * 34), 29, 0.5, IVORY); });
}

/** Draws every row. */
export function paintPlaques(g: Canvas2D): void {
  g.fillStyle = STONE;
  g.fillRect(0, 0, ATLAS_W, ATLAS_H);
  for (const site of MONOLITH_SITES) paintRow(g, site);
}

export interface PlaqueAtlas {
  readonly texture: Texture;
  /** True when the plates are really drawn, false for the plain stand-in without a canvas. */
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
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const g = canvas.getContext('2d');
  return g ? { canvas, g } : null;
}

export function createPlaqueAtlas(): PlaqueAtlas {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array([28, 26, 29, 255]), 1, 1, RGBAFormat, UnsignedByteType);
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
