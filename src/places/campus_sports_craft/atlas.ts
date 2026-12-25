/**
 * One atlas of 1536 x 1024, drawn by the program: the two boards, two banners and two corner flags. Boards and cloth share it.
 * Without a canvas, as in Node, it is a single plain colour.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { SPORT_SPOTS } from '../../gameplay/campus_sports/catalog.ts';

export const ATLAS_W = 1536;
export const ATLAS_H = 1024;
/** A part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const GUIDE_PART: Part = [0, 0, 800, 504];
export const WARMUP_PART: Part = [0, 512, 800, 504];
export const BANNER_PARTS: readonly [Part, Part] = [[808, 0, 320, 1000], [1136, 0, 320, 1000]];
export const FLAG_PARTS: readonly [Part, Part] = [[1464, 0, 72, 56], [1464, 64, 72, 56]];

/** Corners of a part as texture coordinates, u to the right and v up. The inset keeps its neighbours out. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_W, u1: (x + w - inset) / ATLAS_W, v0: 1 - (y + h - inset) / ATLAS_H, v1: 1 - (y + inset) / ATLAS_H };
}

export const GUIDE_TITLE = '녹지운동장 · 화정체육관';
export const WARMUP_TITLE = '준비운동 필수';
export const WARMUP_STEPS = ['목 돌리기', '어깨 풀기', '옆구리 늘이기', '다리 당기기'] as const;
export const BANNER_TEXT = '고려대학교';

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type P2 = readonly [number, number];
const CRIMSON = '#8b0029';
const INK = '#1a1715';
const PAPER = '#f6f1e7';
const GOLD = '#d8b878';
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

function pen(): { canvas: OffscreenCanvas | HTMLCanvasElement; g: Pen } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(ATLAS_W, ATLAS_H);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_W;
    canvas.height = ATLAS_H;
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}
const fill = (g: Pen, color: string, x: number, y: number, w: number, h: number): void => {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
};
function write(g: Pen, words: string, x: number, y: number, px: number, color: string, width: number, align: CanvasTextAlign = 'left', font = SANS, weight = 600): void {
  g.font = weight + ' ' + px + 'px ' + font;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(words, x, y, width);
}
function line(g: Pen, color: string, width: number, points: readonly P2[]): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  points.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.stroke();
}
function inPart(g: Pen, [x, y, w, h]: Part, draw: (w: number, h: number) => void): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  draw(w, h);
  g.restore();
}

function header(g: Pen, w: number, words: string, sub: string): void {
  fill(g, CRIMSON, 0, 0, w, 138);
  fill(g, GOLD, 0, 138, w, 5);
  write(g, words, w / 2, 58, 62, PAPER, w - 60, 'center', SERIF, 800);
  write(g, sub, w / 2, 112, 24, GOLD, w - 60, 'center');
}
/** The three courses come from the game, so the board cannot promise anything else. */
function paintGuide(g: Pen, w: number, h: number): void {
  fill(g, PAPER, 0, 0, w, h);
  header(g, w, GUIDE_TITLE, '교내 운동 코스 안내');
  SPORT_SPOTS.forEach((spot, i) => {
    const y = 196 + i * 92;
    fill(g, CRIMSON, 40, y - 29, 58, 58);
    write(g, String(i + 1), 69, y + 2, 36, PAPER, 50, 'center', SANS, 800);
    write(g, spot.title, 124, y + 1, 40, INK, 330, 'left', SANS, 700);
    write(g, spot.place, w - 40, y + 1, 30, CRIMSON, 290, 'right');
    if (i < SPORT_SPOTS.length - 1) fill(g, 'rgba(26,23,21,.22)', 40, y + 45, w - 80, 2);
  });
  fill(g, INK, 0, h - 44, w, 44);
  write(g, '보행자와 부딪히지 않도록 주위를 살펴 주세요', w / 2, h - 21, 23, PAPER, w - 60, 'center');
}

/** Head, trunk, arms and legs of a person who stretches, about 150 pixels high around the origin. */
const POSES: readonly (readonly [head: P2, ...limbs: (readonly P2[])[]])[] = [
  [[9, -62], [[0, -36], [0, 14]], [[0, -34], [-26, -14], [-14, 10]], [[0, -34], [26, -14], [14, 10]], [[-18, 72], [0, 14], [18, 72]]],
  [[0, -62], [[0, -40], [0, 14]], [[0, -34], [-34, -34], [-10, -20]], [[0, -34], [34, -30], [-26, -26]], [[-18, 72], [0, 14], [18, 72]]],
  [[24, -56], [[16, -36], [0, 14]], [[14, -32], [16, -74], [46, -80]], [[14, -32], [-14, -8], [0, 14]], [[-22, 72], [0, 14], [22, 72]]],
  [[-2, -62], [[-2, -40], [0, 12]], [[-2, -34], [16, -8], [28, 18]], [[-2, -34], [-32, -20], [-44, -34]], [[-2, 72], [0, 12], [22, 40], [30, 16]]],
];
function paintWarmup(g: Pen, w: number, h: number): void {
  fill(g, PAPER, 0, 0, w, h);
  header(g, w, WARMUP_TITLE, '운동 전 5분, 몸을 먼저 풀어 주세요');
  WARMUP_STEPS.forEach((words, i) => {
    const x = w * ((i + 0.5) / WARMUP_STEPS.length);
    const [head, ...limbs] = POSES[i]!;
    g.save();
    g.translate(x, 284);
    for (const limb of limbs) line(g, CRIMSON, 15, limb);
    g.fillStyle = CRIMSON;
    g.beginPath();
    g.arc(head[0], head[1] - 6, 18, 0, Math.PI * 2);
    g.fill();
    g.restore();
    write(g, i + 1 + '. ' + words, x, 408, 27, INK, w / 4 - 12, 'center', SANS, 700);
  });
  fill(g, INK, 0, h - 44, w, 44);
  write(g, '동작마다 10초씩, 좌우 번갈아 두 번', w / 2, h - 21, 23, PAPER, w - 60, 'center');
}
function paintBanner(g: Pen, w: number, h: number, ivory: boolean): void {
  const [ground, ink] = ivory ? [PAPER, CRIMSON] : [CRIMSON, PAPER];
  fill(g, ground, 0, 0, w, h);
  fill(g, ink, 0, 26, w, 8);
  fill(g, ink, 0, h - 34, w, 8);
  [...BANNER_TEXT].forEach((c, i) => { write(g, c, w / 2, 136 + i * 158, 140, ink, w - 70, 'center', SERIF, 800); });
  write(g, 'KOREA', w / 2, h - 78, 58, ivory ? INK : GOLD, w - 60, 'center', SANS, 800);
}
function paintFlag(g: Pen, w: number, h: number, ivory: boolean): void {
  fill(g, ivory ? PAPER : CRIMSON, 0, 0, w, h);
  fill(g, ivory ? CRIMSON : PAPER, 0, h * 0.42, w, h * 0.16);
}

export function paintAtlas(g: Pen): void {
  fill(g, INK, 0, 0, ATLAS_W, ATLAS_H);
  inPart(g, GUIDE_PART, (w, h) => { paintGuide(g, w, h); });
  inPart(g, WARMUP_PART, (w, h) => { paintWarmup(g, w, h); });
  BANNER_PARTS.forEach((p, i) => { inPart(g, p, (w, h) => { paintBanner(g, w, h, i === 1); }); });
  FLAG_PARTS.forEach((p, i) => { inPart(g, p, (w, h) => { paintFlag(g, w, h, i === 1); }); });
}

export function createAtlas(): Texture {
  const p = pen();
  let t: Texture;
  if (p) {
    paintAtlas(p.g);
    t = new CanvasTexture(p.canvas as HTMLCanvasElement);
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 8;
  } else t = new DataTexture(new Uint8Array([246, 241, 231, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  t.name = 'campus_sports_craft.atlas';
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
