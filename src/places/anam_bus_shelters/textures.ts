/**
 * Pictures of 'anam_bus_shelters', drawn by the program:
 *   1. an atlas of 2048 x 1024 with headers, route panels and LED boards of the six shelters, and the line map, poster and band they share;
 *   2. what shines after dark, half that size with the same layout, used as emissive map.
 * Names and stops come from the lines of campus_transit, so the signs say what the buses do. Without a canvas, as in Node, both are one plain colour.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { LINES } from '../campus_transit/routes.ts';
import type { LineSpec } from '../campus_transit/routes.ts';
import { LINE_SIGNS, SHELTER_COUNT, SHELTER_SITES, linesAt, nextStops, sheltersOf, shortName } from './sites.ts';
import type { ShelterSite } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;
export const GLOW_W = 1024;
export const GLOW_H = 512;

/** A part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const HEAD_COLUMNS = 2;
export const LED_COLUMNS = 3;
export const headPart = (i: number): Part => [(i % HEAD_COLUMNS) * 1024, Math.floor(i / HEAD_COLUMNS) * 88, 1024, 88];
export const panelPart = (i: number): Part => [i * 250, 264, 250, 556];
export const ledPart = (i: number): Part => [(i % LED_COLUMNS) * 500, 898 + Math.floor(i / LED_COLUMNS) * 62, 500, 62];
export const BAND: Part = [0, 820, 1500, 78];
export const MAP: Part = [1500, 264, 548, 380];
export const POSTER: Part = [1500, 644, 548, 380];

/** Corners of a part as texture coordinates, u to the right and v up. The inset keeps its neighbours out. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_W, u1: (x + w - inset) / ATLAS_W, v0: 1 - (y + h - inset) / ATLAS_H, v1: 1 - (y + inset) / ATLAS_H };
}

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; g: Canvas2D };

const CRIMSON = '#8B0029';
const INK = '#17191b';
const PAPER = '#f7f6f2';
const DARK = '#1d2125';
const AMBER = '#ffb52e';
/** Fonts of the user interface first, then what common systems have. */
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

function surface(width: number, height: number): Surface | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height), g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined') {
    const canvas = Object.assign(document.createElement('canvas'), { width, height }), g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}
function fill(g: Canvas2D, colour: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = colour;
  g.fillRect(x, y, w, h);
}
function pill(g: Canvas2D, colour: string, x: number, y: number, w: number, h: number, r = h / 2): void {
  g.fillStyle = colour;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}
function dot(g: Canvas2D, colour: string, x: number, y: number, r: number): void {
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}
/** Text on its middle line, narrowed to width where it would be longer. */
function write(g: Canvas2D, text: string, x: number, y: number, px: number, colour: string, width: number, align: CanvasTextAlign = 'left', weight = 700): void {
  g.font = weight + ' ' + px + 'px ' + SANS;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = colour;
  g.fillText(text, x, y, width);
}
/** Draws one part with its own origin and nothing outside it. */
function inPart(g: Canvas2D, [x, y, w, h]: Part, draw: (w: number, h: number) => void): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  draw(w, h);
  g.restore();
}
/** Front of a bus, about 40 pixels wide. */
function busIcon(g: Canvas2D, x: number, y: number, scale: number, colour: string, hole: string): void {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  pill(g, colour, -20, -22, 40, 40, 7);
  pill(g, hole, -15, -16, 30, 17, 3);
  dot(g, hole, -11, 9, 3.4);
  dot(g, hole, 11, 9, 3.4);
  fill(g, colour, -16, 16, 8, 8);
  fill(g, colour, 8, 16, 8, 8);
  g.restore();
}

function paintHead(g: Canvas2D, site: ShelterSite, w: number, h: number): void {
  fill(g, DARK, 0, 0, w, h);
  fill(g, CRIMSON, 0, 0, 104, h);
  busIcon(g, 52, h / 2, 1.35, '#ffffff', CRIMSON);
  const lines = linesAt(site);
  let right = w - 22;
  for (const line of [...lines].reverse()) {
    const { number, colour } = LINE_SIGNS[line.id], wide = number.length > 3 ? 168 : 112;
    pill(g, colour, right - wide, 17, wide, h - 34, 12);
    write(g, number, right - wide / 2, h / 2 + 2, 40, '#ffffff', wide - 18, 'center', 800);
    right -= wide + 12;
  }
  write(g, site.name, 132, h / 2 + 3, 62, '#ffffff', right - 150, 'left', 800);
}

/** One line that halts here, with the stops that follow. */
function paintLine(g: Canvas2D, line: LineSpec, site: ShelterSite, y: number, w: number): void {
  const { number, kind, colour } = LINE_SIGNS[line.id];
  pill(g, colour, 12, y, w - 24, 46, 9);
  write(g, number, 24, y + 25, 34, '#ffffff', 138, 'left', 800);
  write(g, kind, w - 24, y + 25, 21, '#ffffff', 60, 'right');
  const stops = nextStops(line, site);
  fill(g, colour, 25, y + 58, 5, stops.length * 29 - 18);
  stops.forEach((name, i) => {
    const at = y + 66 + i * 29;
    dot(g, colour, 27.5, at, 7.5);
    dot(g, PAPER, 27.5, at, 3.6);
    write(g, name, 44, at + 1, 21, INK, w - 56, 'left', i === 0 ? 800 : 600);
  });
}
function paintPanel(g: Canvas2D, site: ShelterSite, w: number, h: number): void {
  fill(g, PAPER, 0, 0, w, h);
  fill(g, DARK, 0, 0, w, 76);
  fill(g, CRIMSON, 0, 76, w, 6);
  write(g, '이번 정류장', 14, 20, 16, '#c9ced2', w - 28, 'left', 600);
  write(g, site.name, 14, 50, 33, '#ffffff', w - 28, 'left', 800);
  const here = linesAt(site);
  let y = 94;
  for (const line of here) { paintLine(g, line, site, y, w); y += 166; }
  // Where the lines that do not halt here can be boarded.
  const others = LINES.filter((l) => !here.includes(l));
  y = h - 44 - others.length * 44 - 24;
  fill(g, '#d5d3cc', 12, y - 8, w - 24, 2);
  write(g, '다른 노선 타는 곳', 14, y + 10, 16, '#5b5f63', w - 28);
  others.forEach((line, i) => {
    const { number, colour } = LINE_SIGNS[line.id], at = y + 26 + i * 44;
    pill(g, colour, 12, at, 72, 30, 7);
    write(g, number, 48, at + 16, 20, '#ffffff', 62, 'center', 800);
    write(g, sheltersOf(line).map((s) => s.name).join(', '), 92, at + 16, 17, INK, w - 106, 'left', 600);
  });
  fill(g, CRIMSON, 0, h - 32, w, 32);
  write(g, '안암 스마트 승차대', w / 2, h - 15, 17, '#ffffff', w - 24, 'center');
}
function paintLed(g: Canvas2D, site: ShelterSite, w: number, h: number): void {
  fill(g, '#090705', 0, 0, w, h);
  const text = linesAt(site).map((l) => LINE_SIGNS[l.id].number + ' ' + LINE_SIGNS[l.id].kind).join(' · ') + ' 정차';
  write(g, text, w / 2, h / 2 + 2, 42, AMBER, w - 28, 'center', 800);
  // Gaps between the diodes.
  g.globalAlpha = 0.3;
  for (let x = 0; x < w; x += 4) fill(g, '#000000', x, 0, 1, h);
  for (let y = 0; y < h; y += 4) fill(g, '#000000', 0, y, w, 1);
  g.globalAlpha = 1;
}
function paintMap(g: Canvas2D, w: number, h: number): void {
  fill(g, PAPER, 0, 0, w, h);
  fill(g, DARK, 0, 0, w, 58);
  write(g, '안암 버스 노선 안내', 20, 31, 32, '#ffffff', w - 40, 'left', 800);
  LINES.forEach((line, i) => {
    const { number, kind, colour } = LINE_SIGNS[line.id], y = 76 + i * 100, n = line.stops.length;
    pill(g, colour, 18, y, 108, 34, 8);
    write(g, number, 72, y + 18, 25, '#ffffff', 98, 'center', 800);
    write(g, kind, 136, y + 18, 19, colour, 60, 'left', 800);
    write(g, line.led, w - 18, y + 18, 17, '#5b5f63', 300, 'right', 600);
    const from = 66, step = (w - from * 2) / (n - 1);
    fill(g, colour, from, y + 48, step * (n - 1), 6);
    line.stops.forEach((stop, k) => {
      dot(g, colour, from + step * k, y + 51, 9);
      dot(g, '#ffffff', from + step * k, y + 51, 4.5);
      write(g, shortName(stop.name), from + step * k, y + 76, 18, INK, step - 10, 'center', 700);
    });
  });
}
function paintPoster(g: Canvas2D, w: number, h: number): void {
  fill(g, CRIMSON, 0, 0, w, h);
  g.globalAlpha = 0.14;
  for (let i = -4; i < 12; i++) { g.save(); g.translate(i * 70, 0); g.rotate(0.5); fill(g, '#ffffff', 0, -260, 26, 900); g.restore(); }
  g.globalAlpha = 1;
  busIcon(g, w / 2, 92, 2.3, '#ffffff', CRIMSON);
  write(g, '캠퍼스는 버스로', w / 2, 196, 62, '#ffffff', w - 50, 'center', 800);
  write(g, '273 · 144 · 고대셔틀', w / 2, 262, 38, '#ffd98a', w - 50, 'center', 800);
  write(g, '자유 · 정의 · 진리', w / 2, 330, 27, '#f4d9df', w - 50, 'center', 600);
}
function paintBand(g: Canvas2D, w: number, h: number): void {
  fill(g, CRIMSON, 0, 0, w, h);
  fill(g, '#c9a86a', 0, h - 7, w, 3);
  write(g, '고려대학교', 34, h / 2 - 1, 44, '#ffffff', 300, 'left', 800);
  write(g, 'KOREA UNIVERSITY', w / 2, h / 2 - 1, 38, '#f4d9df', 520, 'center', 700);
  write(g, '안암 스마트 승차대', w - 34, h / 2 - 1, 36, '#ffffff', 420, 'right', 700);
}

/** Draws the whole atlas. */
export function paintAtlas(g: Canvas2D): void {
  fill(g, DARK, 0, 0, ATLAS_W, ATLAS_H);
  for (const site of SHELTER_SITES) {
    inPart(g, headPart(site.index), (w, h) => { paintHead(g, site, w, h); });
    inPart(g, panelPart(site.index), (w, h) => { paintPanel(g, site, w, h); });
    inPart(g, ledPart(site.index), (w, h) => { paintLed(g, site, w, h); });
  }
  inPart(g, BAND, (w, h) => { paintBand(g, w, h); });
  inPart(g, MAP, (w, h) => { paintMap(g, w, h); });
  inPart(g, POSTER, (w, h) => { paintPoster(g, w, h); });
}
/** What shines after dark: the atlas in its own colours, dimmed part by part. The scale of g is that of the atlas. */
export function paintGlow(g: Canvas2D, atlas: CanvasImageSource): void {
  const dim = (grey: string, [x, y, w, h]: Part): void => { fill(g, grey, x, y, w, h); };
  g.globalCompositeOperation = 'source-over';
  g.drawImage(atlas, 0, 0, ATLAS_W, ATLAS_H);
  g.globalCompositeOperation = 'multiply';
  for (let i = 0; i < SHELTER_COUNT; i++) dim('#d0d0d0', panelPart(i));
  dim('#c8c8c8', MAP);
  dim('#a8a8a8', POSTER);
  dim('#b4b4b4', BAND);
  g.globalCompositeOperation = 'source-over';
}

export interface ShelterAtlas {
  readonly map: Texture;
  readonly glow: Texture;
  /** True when the pictures are really drawn, false for the plain stand-ins. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}
function plain(name: string, r: number, g: number, b: number): Texture {
  const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  t.name = 'anam_bus_shelters.' + name + '_plain';
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
function pictureOf(s: Surface, name: string): Texture {
  const t = new CanvasTexture(s.canvas as HTMLCanvasElement);
  t.name = 'anam_bus_shelters.' + name;
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
export function createShelterAtlas(): ShelterAtlas {
  const art = surface(ATLAS_W, ATLAS_H), light = art && surface(GLOW_W, GLOW_H);
  if (!art || !light) return { map: plain('atlas', 139, 0, 41), glow: plain('glow', 139, 0, 41), painted: false, repaint() {} };
  light.g.scale(GLOW_W / ATLAS_W, GLOW_H / ATLAS_H);
  const paint = (): void => { paintAtlas(art.g); paintGlow(light.g, art.canvas); };
  paint();
  const map = pictureOf(art, 'atlas'), glow = pictureOf(light, 'glow');
  return { map, glow, painted: true, repaint() { paint(); map.needsUpdate = true; glow.needsUpdate = true; } };
}
