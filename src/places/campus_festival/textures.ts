/**
 * One drawn sheet for the whole module: four long cheering banners, the front of the podium, the skin of the drum, the
 * speaker grille and a white patch for everything that only has a colour. Without a canvas (Node) a plain sheet stands in.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { BANNER_TEXTS, MODULE_NAME } from './sites.ts';

export const SHEET_PX = 1024;
/** x, y, width and height on the sheet, pixels from the top left. */
export type Rect = readonly [x: number, y: number, w: number, h: number];
export const BANNER_PX = { w: 256, h: 632 } as const;
export const RECTS = {
  fascia: [0, 648, 768, 144],
  drum: [0, 800, 224, 224],
  grille: [232, 800, 224, 224],
  white: [960, 960, 64, 64],
} as const satisfies Record<string, Rect>;
export type RectName = keyof typeof RECTS;

/** u0, v0, u1, v1 with v upwards. The inset keeps coarse mip levels inside the picture. */
export function rectUv([x, y, w, h]: Rect, inset = 2): readonly [number, number, number, number] {
  return [(x + inset) / SHEET_PX, 1 - (y + h - inset) / SHEET_PX, (x + w - inset) / SHEET_PX, 1 - (y + inset) / SHEET_PX];
}
export const bannerRect = (i: number): Rect => [i * BANNER_PX.w, 0, BANNER_PX.w, BANNER_PX.h];

const CRIMSON = '#8b0029';
const DEEP = '#5e001c';
const IVORY = '#f6f1e7';
const GOLD = '#c5a059';
/** The interface brings this family with it. It arrives after the first drawing, which then is repeated. */
const LATE_FONT = 'Plex KR';
const FONTS = `"${LATE_FONT}", "Pretendard Variable", Pretendard, "Noto Sans KR", "Noto Sans CJK KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function surface(): { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: Canvas2D } | null {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SHEET_PX;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(SHEET_PX, SHEET_PX);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

/** Lines of one banner from top to bottom. Short slogans stand letter below letter, as on real street banners. */
export function bannerLines(text: string): readonly string[] {
  const words = text.split(' ');
  return words.length >= 3 ? words : words.flatMap((w, i) => (i === 0 ? [...w] : ['', ...w]));
}

function drawBanner(g: Canvas2D, i: number): void {
  const [x, y, w, h] = bannerRect(i);
  const dark = i % 2 === 0;
  const ground = dark ? CRIMSON : IVORY;
  const ink = dark ? IVORY : CRIMSON;
  g.fillStyle = ground;
  g.fillRect(x, y, w, h);

  // Tiger stripes creep in from both edges.
  g.fillStyle = dark ? DEEP : GOLD;
  g.globalAlpha = dark ? 0.75 : 0.4;
  for (let k = 0; k < 7; k++) {
    for (const side of [0, 1]) {
      const sy = y + 74 + k * 78 + side * 34;
      const edge = side === 0 ? x : x + w;
      const reach = (side === 0 ? 1 : -1) * (34 + ((k * 37 + i * 13) % 26));
      g.beginPath();
      g.moveTo(edge, sy);
      g.quadraticCurveTo(edge + reach * 0.7, sy + 3, edge + reach, sy + 20);
      g.quadraticCurveTo(edge + reach * 0.5, sy + 20, edge, sy + 26);
      g.closePath();
      g.fill();
    }
  }
  g.globalAlpha = 1;

  g.fillStyle = GOLD;
  g.fillRect(x, y, w, 16);
  g.fillRect(x, y + h - 58, w, 6);
  g.fillStyle = dark ? GOLD : CRIMSON;
  g.fillRect(x, y + h - 52, w, 52);
  g.fillStyle = dark ? DEEP : IVORY;
  g.font = `600 25px ${FONTS}`;
  g.fillText('KOREA UNIVERSITY', x + w / 2, y + h - 25, w - 20);

  const lines = bannerLines(BANNER_TEXTS[i]!);
  const words = lines.some((l) => l.length > 1);
  const blanks = lines.filter((l) => l === '').length;
  const room = h - 58 - 16 - 36;
  const step = room / (lines.length - blanks * 0.65);
  const size = Math.min(words ? 104 : 142, step * 0.96);
  g.fillStyle = ink;
  g.font = `600 ${Math.round(size)}px ${FONTS}`;
  let at = y + 16 + 18;
  for (const line of lines) {
    const height = line === '' ? step * 0.35 : step;
    if (line !== '') g.fillText(line, x + w / 2, at + height / 2, w - 36);
    at += height;
  }
}

function draw(g: Canvas2D): void {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, SHEET_PX, SHEET_PX);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < BANNER_TEXTS.length; i++) drawBanner(g, i);

  {
    const [x, y, w, h] = RECTS.fascia;
    g.fillStyle = CRIMSON;
    g.fillRect(x, y, w, h);
    g.strokeStyle = GOLD;
    g.lineWidth = 7;
    g.strokeRect(x + 9, y + 9, w - 18, h - 18);
    g.fillStyle = IVORY;
    g.font = `600 82px ${FONTS}`;
    g.fillText('입실렌티', x + 216, y + h / 2 + 4, 340);
    g.fillStyle = GOLD;
    g.font = `600 62px ${FONTS}`;
    g.fillText('IPSILENTI', x + 568, y + h / 2 + 4, 330);
  }
  {
    const [x, y, w, h] = RECTS.drum;
    const cx = x + w / 2;
    const cy = y + h / 2;
    g.fillStyle = '#efe3c8';
    g.fillRect(x, y, w, h);
    const ring = (r: number, width: number, color: string): void => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
    };
    ring(103, 12, DEEP);
    ring(88, 4, GOLD);
    g.fillStyle = CRIMSON;
    g.beginPath();
    g.arc(cx, cy, 68, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = IVORY;
    g.font = `600 62px ${FONTS}`;
    g.fillText('고대', cx, cy + 3);
  }
  {
    const [x, y, w, h] = RECTS.grille;
    g.fillStyle = '#17181b';
    g.fillRect(x, y, w, h);
    const cx = x + w / 2;
    const cy = y + h / 2;
    for (const [r, color] of [[96, '#2f3136'], [84, '#1d1e22'], [60, '#34363c'], [54, '#22242a'], [24, '#4a4d55']] as const) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
    }
  }
}

export interface FestivalSheet {
  readonly texture: Texture;
  /** Draws the letters again once the font of the interface has arrived. Returns true when nothing is left to do. */
  settle(): boolean;
  dispose(): void;
}

const lateFontReady = (): boolean => {
  if (typeof document === 'undefined' || !document.fonts || typeof document.fonts.forEach !== 'function') return false;
  let ready = false;
  document.fonts.forEach((f) => { ready ||= f.status === 'loaded' && f.family.replace(/["']/g, '') === LATE_FONT && f.weight === '600'; });
  return ready;
};

export function createFestivalSheet(): FestivalSheet {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array(4 * 4 * 4).fill(255), 4, 4, RGBAFormat, UnsignedByteType);
    texture.name = `${MODULE_NAME}.sheet`;
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, settle: () => true, dispose: () => { texture.dispose(); } };
  }
  let settled = lateFontReady();
  draw(s.ctx);
  const texture = new CanvasTexture(s.canvas);
  texture.name = `${MODULE_NAME}.sheet`;
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  return {
    texture,
    settle() {
      if (settled) return true;
      if (!lateFontReady()) return false;
      settled = true;
      draw(s.ctx);
      texture.needsUpdate = true;
      return true;
    },
    dispose() {
      settled = true;
      texture.dispose();
    },
  };
}
