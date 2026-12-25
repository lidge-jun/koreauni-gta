/** Two pictures: road paint with worn edges, and a board atlas with street signs, the two men and the seconds. Without a canvas, as in Node, both are tiny plain textures. */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { PLATES } from './config.ts';
import type { PlateName } from './config.ts';
import type { PaintKind } from './layout.ts';

/** Left, lower edge, width, height, all 0..1 of the picture. */
export type Cell = readonly [number, number, number, number];
interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export const SIZE = 1024;
const cell = (b: Box, inset: number): Cell => [(b.x + inset) / SIZE, 1 - (b.y + b.h - inset) / SIZE, (b.w - inset * 2) / SIZE, (b.h - inset * 2) / SIZE];

const PAINT_BOX: Readonly<Record<PaintKind, Box>> = {
  bus: { x: 0, y: 0, w: 384, h: 608 }, slow: { x: 384, y: 0, w: 384, h: 608 }, diamond: { x: 768, y: 0, w: 256, h: 608 },
  bar: { x: 0, y: 608, w: 128, h: 416 }, stop: { x: 128, y: 608, w: 896, h: 128 },
};
/** Bars and lines fill their cell, so the inset hides the neighbours in the smaller copies of the picture. */
export const PAINT_CELLS = Object.fromEntries(Object.entries(PAINT_BOX).map(([k, b]) => [k, cell(b, 6)])) as Readonly<Record<PaintKind, Cell>>;

const PLATE_W = 512, PLATE_H = 128;
const plateBox = (i: number): Box => ({ x: (i % 2) * PLATE_W, y: Math.floor(i / 2) * PLATE_H, w: PLATE_W, h: PLATE_H });
export const plateCell = (name: PlateName): Cell => cell(plateBox(PLATES.findIndex((p) => p.name === name)), 2);
const MEN_Y = 384, SECONDS_Y = 640;
export type LampFace = 'stop' | 'walk' | number;
const faceBox = (f: LampFace): Box => (f === 'stop' ? { x: 0, y: MEN_Y, w: 256, h: 256 } : f === 'walk' ? { x: 256, y: MEN_Y, w: 256, h: 256 } : { x: (f % 8) * 128, y: SECONDS_Y + Math.floor(f / 8) * 128, w: 128, h: 128 });
/** A number stands for the seconds that are left, 0 to 15. */
export const faceCell = (f: LampFace): Cell => cell(faceBox(f), 3);

export const COLOURS = { paint: '#efeee8', navy: '#123a7a', white: '#ffffff', red: '#ff2a18', green: '#1fe08a' } as const;
const FONT = '"Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
function sheet(): { canvas: HTMLCanvasElement | OffscreenCanvas; pen: Pen } | null {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(SIZE, SIZE) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }) : null;
  const pen = canvas?.getContext('2d') as Pen | null | undefined;
  return canvas && pen ? { canvas, pen } : null;
}
/** Same wear in every run. */
const dice = (seed: number) => (): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Letters as tall and narrow as on a real road, to be read at a flat angle. */
function tallText(p: Pen, text: string, b: Box, weight: number): void {
  p.save(); p.font = weight + ' 200px ' + FONT; p.textAlign = 'center'; p.textBaseline = 'alphabetic';
  const m = p.measureText(text), up = m.actualBoundingBoxAscent, down = m.actualBoundingBoxDescent, w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  p.translate(b.x + b.w / 2, b.y + b.h / 2); p.scale((b.w - 40) / w, (b.h - 40) / (up + down)); p.fillText(text, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (up - down) / 2); p.restore();
}
function drawPaint(p: Pen): void {
  p.clearRect(0, 0, SIZE, SIZE); p.fillStyle = p.strokeStyle = COLOURS.paint;
  const { bar, stop, bus, slow, diamond: d } = PAINT_BOX;
  p.fillRect(bar.x, bar.y, bar.w, bar.h); p.fillRect(stop.x, stop.y, stop.w, stop.h);
  tallText(p, 'BUS', bus, 800); tallText(p, '서행', slow, 800);
  const cx = d.x + d.w / 2, cy = d.y + d.h / 2; p.lineWidth = 34; p.lineJoin = 'miter'; p.beginPath(); p.moveTo(cx, d.y + 66); p.lineTo(d.x + d.w - 34, cy); p.lineTo(cx, d.y + d.h - 66); p.lineTo(d.x + 34, cy); p.closePath(); p.stroke();
  // Tyres take the paint off in flakes, and leave it a little grey.
  const r = dice(273); p.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 5200; i++) { p.globalAlpha = 0.25 + r() * 0.6; p.beginPath(); p.ellipse(r() * SIZE, r() * SIZE, 0.6 + r() * r() * 4.5, 0.6 + r() * r() * 7, r() * 3.14, 0, Math.PI * 2); p.fill(); }
  p.globalCompositeOperation = 'source-atop'; p.fillStyle = '#6d6a64';
  for (let i = 0; i < 260; i++) { p.globalAlpha = 0.03 + r() * 0.07; p.fillRect(r() * SIZE, r() * SIZE, 8 + r() * 40, 40 + r() * 160); }
  p.globalAlpha = 1; p.globalCompositeOperation = 'source-over';
}
function drawBoards(p: Pen): void {
  p.fillStyle = '#000000'; p.fillRect(0, 0, SIZE, SIZE); p.textAlign = 'center'; p.textBaseline = 'middle';
  PLATES.forEach(({ name, roman }, i) => {
    const b = plateBox(i); p.fillStyle = COLOURS.navy; p.fillRect(b.x, b.y, b.w, b.h);
    p.strokeStyle = COLOURS.white; p.lineWidth = 4; p.beginPath(); p.roundRect(b.x + 9, b.y + 9, b.w - 18, b.h - 18, 12); p.stroke();
    p.fillStyle = COLOURS.white; p.font = '700 66px ' + FONT; p.fillText(name, b.x + b.w / 2, b.y + 49, b.w - 60); p.font = '600 27px ' + FONT; p.fillText(roman, b.x + b.w / 2, b.y + 100, b.w - 60);
  });
  const man = (b: Box, colour: string, limbs: readonly (readonly number[])[]): void => {
    p.fillStyle = p.strokeStyle = colour; p.lineCap = 'round'; p.lineJoin = 'round';
    p.beginPath(); p.arc(b.x + 128, b.y + 52, 22, 0, Math.PI * 2); p.fill();
    for (const [width, ...q] of limbs) { p.lineWidth = width!; p.beginPath(); for (let i = 0; i < q.length; i += 2) if (i) p.lineTo(b.x + q[i]!, b.y + q[i + 1]!); else p.moveTo(b.x + q[i]!, b.y + q[i + 1]!); p.stroke(); }
  };
  man(faceBox('stop'), COLOURS.red, [[46, 128, 104, 128, 140], [18, 92, 96, 92, 150], [18, 164, 96, 164, 150], [21, 115, 150, 115, 226], [21, 141, 150, 141, 226]]);
  man(faceBox('walk'), COLOURS.green, [[40, 130, 102, 124, 142], [17, 118, 98, 84, 124, 78, 156], [17, 142, 98, 168, 128, 186, 134], [22, 122, 150, 104, 188, 74, 224], [22, 130, 150, 152, 184, 164, 226]]);
  p.fillStyle = COLOURS.green; p.font = '700 88px ' + FONT;
  for (let n = 1; n <= 15; n++) { const b = faceBox(n); p.fillText(String(n), b.x + b.w / 2, b.y + b.h / 2 + 5, b.w - 16); }
}

export interface RoadTextures { readonly paint: Texture; readonly boards: Texture; dispose(): void }
export function createTextures(): RoadTextures {
  const make = (name: string, draw: (p: Pen) => void, plain: readonly [number, number, number, number]): Texture => {
    const s = sheet(); let t: Texture;
    if (s) { draw(s.pen); t = new CanvasTexture(s.canvas as HTMLCanvasElement); t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; } else { t = new DataTexture(new Uint8Array(plain), 1, 1, RGBAFormat); t.minFilter = LinearFilter; }
    t.name = 'road_craft.' + name; t.magFilter = LinearFilter; t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t;
  };
  const paint = make('paint', drawPaint, [239, 238, 232, 255]), boards = make('boards', drawBoards, [18, 58, 122, 255]);
  return { paint, boards, dispose() { paint.dispose(); boards.dispose(); } };
}
