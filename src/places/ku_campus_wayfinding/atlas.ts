/**
 * The lettering of all arrows in one canvas of 2048 x 1024: a row for each post and a column for each of its arrows. A cell holds the Korean name,
 * the English one below it, the distance, and the chevron of the tip. Crimson, ivory and brass are the colours of the university.
 *
 * Only ivory shines after dark. The shader tells it from crimson and brass by the green channel, see system.ts.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { familyOf } from '../anam_signage_craft/fonts.ts';
import type { SignFont } from '../anam_signage_craft/fonts.ts';
import { MODULE_NAME, WAYFINDING_ARROWS } from './sites.ts';
import type { WayfindingArrow } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;
/** Size of a cell, pixels. */
export const CELL_W = 512;
export const CELL_H = 85;
/** From here to the right end of a cell the tip of the arrow is painted. Everything to the left of it is lettering. */
export const TIP_X = 460;

/** x, y, width and height from the upper left corner of the atlas, pixels. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const cellOf = (arrow: Pick<WayfindingArrow, 'site' | 'tier'>): Part => [arrow.tier * CELL_W, arrow.site.index * CELL_H, CELL_W, CELL_H];

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** The fonts that the arrows are lettered in. */
export const WAYFINDING_FONTS: readonly SignFont[] = ['gothic'];

export const CRIMSON = '#8B0029';
export const IVORY = '#F6F1E7';
export const BRASS = '#B98D45';

/** Left end of the names and right end of the distance. Either one stands next to the collar of the pole, on the front or on the back. */
const NAME_X = 24;
const DISTANCE_X = TIP_X - 26;
/** The widest that names may become beside the distance. Longer ones are set narrower. */
const NAME_W = 302;
const ENGLISH_W = 302;

function write(g: Canvas2D, words: string, x: number, y: number, px: number, align: CanvasTextAlign, width: number): void {
  g.font = px + 'px ' + familyOf('gothic');
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = IVORY;
  g.fillText(words, x, y, width);
}

/** Paints one cell with its upper left corner at the origin. */
function paintArrow(g: Canvas2D, arrow: WayfindingArrow): void {
  // Two brass lines run along the plate and end where the tip begins.
  g.fillStyle = BRASS;
  g.fillRect(0, 5, TIP_X, 3);
  g.fillRect(0, CELL_H - 8, TIP_X, 3);
  g.fillRect(DISTANCE_X - 99, 20, 2, CELL_H - 40);
  write(g, arrow.name, NAME_X, 35, 40, 'left', NAME_W);
  write(g, arrow.english, NAME_X, 65, 17, 'left', ENGLISH_W);
  write(g, arrow.label, DISTANCE_X, 44, 35, 'right', 92);
  // The chevron looks to the right. The back of the plate shows it mirrored, so that it points the same way in the world.
  g.strokeStyle = IVORY;
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(TIP_X + 6, CELL_H / 2 - 17);
  g.lineTo(TIP_X + 24, CELL_H / 2);
  g.lineTo(TIP_X + 6, CELL_H / 2 + 17);
  g.stroke();
}

/** Draws everything. */
export function paintArrows(g: Canvas2D): void {
  g.fillStyle = CRIMSON;
  g.fillRect(0, 0, ATLAS_W, ATLAS_H);
  for (const arrow of WAYFINDING_ARROWS) {
    const [x, y, w, h] = cellOf(arrow);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    paintArrow(g, arrow);
    g.restore();
  }
}

export interface WayfindingAtlas {
  readonly texture: Texture;
  /** True when the arrows are really lettered, false for the plain crimson stand-in without a canvas. */
  readonly painted: boolean;
  /** Draws again, once the font of the game has arrived. */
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

export function createWayfindingAtlas(): WayfindingAtlas {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array([139, 0, 41, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = MODULE_NAME + '.arrows_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintArrows(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = MODULE_NAME + '.arrows';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintArrows(s.g);
      texture.needsUpdate = true;
    },
  };
}
