/**
 * One atlas of 2048 x 1024, drawn by the program: four murals in two rows of two. The ground of each runs on through the gutter round its
 * picture, so that small mipmaps do not mix neighbours. Without a canvas, as in Node, the atlas is a single plain colour.
 *
 * Walls differ in shape, so a mural may lose up to 14 % at its left and right side, see cropOf(). Whatever has to be seen stays inside SAFE_W.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MODULE_NAME } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;
export const COLUMNS = 2;
export const CELL = { w: ATLAS_W / COLUMNS, h: ATLAS_H / 2 } as const;
/** The picture inside its cell, pixels. The rest of the cell is gutter. */
export const ART = { x: 16, y: 16, w: 992, h: 480 } as const;
/** Width of the middle of a picture that every wall shows, pixels. */
export const SAFE_W = 700;

export const CRIMSON = '#8b0029';
export const IVORY = '#f6f1e7';
export const GOLD = '#d8b878';
const WINE = '#5c0019';
const NIGHT = '#2b0610';
const OCHRE = '#d9a257';
const COFFEE = '#38211a';
const STONE = '#e2d8c4';
const RED = '#b3123c';

export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface Design { readonly title: string; readonly ground: string; readonly words: readonly string[]; paint(g: Pen): void }

const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

/** Middle of a picture. All four are composed round it. */
const MX = ART.w / 2;

/**
 * Follows an outline of M, L, Q, C and Z with absolute coordinates, measured from the middle of the picture. side: -1 mirrors it.
 */
function trace(g: Pen, outline: string, side = 1): void {
  g.beginPath();
  for (const [, op, rest] of outline.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = (rest!.match(/-?\d+(?:\.\d+)?/g) ?? []).map((v, i) => (i % 2 ? Number(v) : MX + side * Number(v)));
    if (op === 'Z') g.closePath();
    else if (op === 'M') g.moveTo(n[0]!, n[1]!);
    else if (op === 'L') for (let i = 0; i < n.length; i += 2) g.lineTo(n[i]!, n[i + 1]!);
    else if (op === 'Q') for (let i = 0; i < n.length; i += 4) g.quadraticCurveTo(n[i]!, n[i + 1]!, n[i + 2]!, n[i + 3]!);
    else for (let i = 0; i < n.length; i += 6) g.bezierCurveTo(n[i]!, n[i + 1]!, n[i + 2]!, n[i + 3]!, n[i + 4]!, n[i + 5]!);
  }
}
const fill = (g: Pen, color: string, outline: string, side = 1): void => { trace(g, outline, side); g.fillStyle = color; g.fill(); };
/** The same shape on both sides of the middle. */
const pair = (g: Pen, color: string, outline: string): void => { fill(g, color, outline); fill(g, color, outline, -1); };
function line(g: Pen, color: string, width: number, outline: string, side = 1): void {
  trace(g, outline, side);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke();
}
const block = (g: Pen, color: string, x: number, y: number, w: number, h: number): void => { g.fillStyle = color; g.fillRect(x, y, w, h); };
/** Across the whole picture and its gutter. */
const band = (g: Pen, color: string, y: number, h: number): void => block(g, color, -ART.x, y, CELL.w, h);
function dot(g: Pen, color: string, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(MX + x, y, r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}
function ring(g: Pen, color: string, width: number, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(MX + x, y, r, 0, Math.PI * 2);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}
/** room: the words shrink to this width if a font is wider than expected. */
function write(g: Pen, words: string, x: number, y: number, px: number, color: string, room: number, font = SERIF, weight = 800): void {
  g.font = weight + ' ' + px + 'px ' + font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(words, MX + x, y, room);
}
/** Fixed numbers in place of chance, so that every start paints the same wall. */
const chance = (i: number): number => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

// ---- 1. the roaring tiger, cut like a woodblock

function tiger(g: Pen): void {
  const cy = 250;
  // Rays behind the head, and the short cuts that a gouge leaves between them.
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + 0.05;
    const half = i % 2 ? 0.02 : 0.044;
    const at = (t: number, r: number): string => (Math.cos(t) * r).toFixed(1) + ' ' + (cy + Math.sin(t) * r).toFixed(1);
    fill(g, i % 2 ? GOLD : WINE, 'M' + at(a, i % 2 ? 292 : 150) + 'L' + at(a - half, 760) + ' ' + at(a + half, 760) + 'Z');
  }
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const r = 246 + chance(i) * 26;
    const l = 14 + chance(i + 200) * 22;
    line(g, IVORY, 3.2, 'M' + (Math.cos(a) * r).toFixed(1) + ' ' + (cy + Math.sin(a) * r * 0.94).toFixed(1) + 'L' + (Math.cos(a) * (r + l)).toFixed(1) + ' ' + (cy + Math.sin(a) * (r + l) * 0.94).toFixed(1));
  }
  const head = 'M0 44L52 42 74 22Q118 -4 158 26Q182 52 166 96L196 132 184 150 218 190 196 200 230 250 200 254 220 306 188 302 194 352 160 342 156 390 126 376 108 430 74 420 58 462 0 470Z';
  g.save();
  g.lineJoin = 'miter';
  for (const s of [1, -1]) { trace(g, head, s); g.strokeStyle = NIGHT; g.lineWidth = 22; g.stroke(); }
  g.restore();
  pair(g, IVORY, head);
  // Ears.
  pair(g, NIGHT, 'M84 40Q118 12 146 38Q160 58 148 86L118 74Z');
  pair(g, GOLD, 'M100 46Q120 32 136 48Q142 60 138 72L120 64Z');
  // 王 on the forehead, as Korean painters write it.
  for (const [y, half, thick] of [[62, 34, 13], [88, 46, 14], [116, 34, 13]] as const) {
    pair(g, CRIMSON, 'M0 ' + (y - thick / 2) + 'Q' + half * 0.7 + ' ' + (y - thick / 2 - 2) + ' ' + half + ' ' + (y - 8) + 'Q' + half * 0.7 + ' ' + (y + thick / 2 + 2) + ' 0 ' + (y + thick / 2) + 'Z');
  }
  pair(g, CRIMSON, 'M0 50L6 54 5 140 0 150Z');
  // Stripes run in from the fur.
  for (const s of [
    'M170 100Q132 92 96 108Q134 108 178 118Z', 'M198 138Q158 128 142 146Q168 146 188 156Z', 'M216 192Q172 172 144 188Q174 192 200 204Z',
    'M228 248Q180 218 140 228Q176 238 204 256Z', 'M218 302Q178 264 132 268Q170 284 192 304Z', 'M192 350Q170 312 128 306Q150 328 166 344Z', 'M154 386Q144 356 116 342Q124 364 132 378Z',
    'M58 44Q66 70 60 98Q76 76 78 46Z', 'M92 92Q80 104 78 124Q94 112 112 98Z',
  ]) pair(g, CRIMSON, s);
  // Eyes under heavy brows.
  pair(g, NIGHT, 'M26 170Q44 134 92 126L142 116Q134 146 126 160Q112 196 76 202Q46 202 30 188Z');
  pair(g, GOLD, 'M46 180Q62 154 92 150L122 146Q112 180 82 188Q60 190 46 180Z');
  for (const s of [-1, 1]) { dot(g, NIGHT, s * 86, 167, 14); dot(g, IVORY, s * 80, 161, 4.5); }
  // Bridge of the nose, wrinkled by the roar.
  pair(g, CRIMSON, 'M22 196Q34 212 40 236L32 238Q26 216 14 204Z');
  for (const y of [186, 204, 222]) pair(g, NIGHT, 'M0 ' + y + 'L18 ' + (y - 10) + ' 20 ' + (y - 4) + ' 0 ' + (y + 6) + 'Z');
  pair(g, NIGHT, 'M0 236L40 232Q50 246 38 256L10 276 0 278Z');
  pair(g, RED, 'M0 243L32 240Q38 247 31 252L8 268 0 269Z');
  // The open mouth.
  pair(g, NIGHT, 'M0 276L22 284Q58 270 92 288Q112 304 104 338Q94 396 58 424Q30 436 0 436Z');
  pair(g, CRIMSON, 'M0 344Q34 332 46 362Q52 402 26 420Q12 426 0 426Z');
  pair(g, RED, 'M0 356Q26 346 32 368Q36 398 18 412Q8 416 0 416Z');
  line(g, WINE, 4, 'M0 362L0 408');
  pair(g, IVORY, 'M38 283Q62 278 80 290Q78 330 58 362Q42 326 38 283Z');
  pair(g, GOLD, 'M66 285Q74 286 80 290Q78 330 58 362Q72 326 66 285Z');
  for (const x of [4, 20]) pair(g, IVORY, 'M' + x + ' 281L' + (x + 13) + ' 284 ' + (x + 11) + ' 304 ' + (x + 2) + ' 303Z');
  pair(g, IVORY, 'M52 426Q70 416 80 396Q72 372 62 358Q50 390 46 426Z');
  // Whiskers.
  for (const [y, x, end] of [[300, 252, 282], [322, 262, 322], [346, 246, 366]] as const) pair(g, GOLD, 'M118 ' + y + 'Q180 ' + (y - 14) + ' ' + x + ' ' + end + 'Q180 ' + (y - 6) + ' 118 ' + (y + 5) + 'Z');
  for (const [words, x] of [['1905', -272], ['ANAM', 272]] as const) {
    write(g, words, x + 4, 429, 74, NIGHT, 150, SANS, 900);
    write(g, words, x, 425, 74, IVORY, 150, SANS, 900);
    block(g, GOLD, MX + x - 72, 466, 144, 5);
  }
}

// ---- 2. 자유 · 정의 · 진리 under three stone arches

function heritage(g: Pen): void {
  // Ashlar: courses of blocks with a hair of shade between them.
  for (let row = 0; row < 8; row++) for (let i = -1; i < 10; i++) {
    const x = i * 112 + (row % 2 ? 56 : 0);
    const v = chance(row * 31 + i);
    g.globalAlpha = 0.25 + v * 0.5;
    block(g, v > 0.55 ? STONE : '#ece4d4', x + 2, row * 62 + 2, 108, 58);
  }
  g.globalAlpha = 1;
  const words = [['자유', 'LIBERTAS'], ['정의', 'JUSTITIA'], ['진리', 'VERITAS']] as const;
  // A little narrower than drawn, so that the outer arches keep clear of the rim on the least wide walls.
  g.save();
  g.translate(MX, 0);
  g.scale(0.92, 1);
  g.translate(-MX, 0);
  words.forEach(([word, latin], i) => {
    const x = (i - 1) * 228;
    const arch = (half: number, top: number, foot: number): string => {
      const spring = 196;
      return 'M' + (x - half) + ' ' + foot + 'L' + (x - half) + ' ' + spring + 'Q' + (x - half) + ' ' + (top + 62) + ' ' + x + ' ' + top + 'Q' + (x + half) + ' ' + (top + 62) + ' ' + (x + half) + ' ' + spring + 'L' + (x + half) + ' ' + foot + 'Z';
    };
    fill(g, '#b9ab90', arch(108, 16, 414));
    fill(g, STONE, arch(103, 22, 414));
    // Joints between the stones of the arch.
    for (const s of [-1, 1]) {
      for (const y of [214, 262, 310, 358]) line(g, '#b9ab90', 3, 'M' + (x + s * 86) + ' ' + y + 'L' + (x + s * 104) + ' ' + y);
      for (const [a, b, c, d] of [[84, 178, 102, 166], [74, 138, 92, 120], [54, 104, 66, 82], [28, 82, 34, 56]] as const) line(g, '#b9ab90', 3, 'M' + (x + s * a) + ' ' + b + 'L' + (x + s * c) + ' ' + d);
    }
    fill(g, WINE, arch(88, 52, 414));
    fill(g, CRIMSON, arch(82, 61, 414));
    fill(g, GOLD, 'M' + (x - 14) + ' 18L' + (x + 14) + ' 18 ' + (x + 10) + ' 60 ' + x + ' 68 ' + (x - 10) + ' 60Z');
    // A light in the point of each arch: torch, scales, open book.
    if (i === 0) {
      fill(g, GOLD, 'M' + x + ' 98Q' + (x + 24) + ' 124 ' + (x + 12) + ' 144Q' + x + ' 154 ' + (x - 12) + ' 144Q' + (x - 22) + ' 126 ' + x + ' 98Z');
      fill(g, IVORY, 'M' + (x - 16) + ' 154L' + (x + 16) + ' 154 ' + (x + 5) + ' 184 ' + (x - 5) + ' 184Z');
    } else if (i === 1) {
      line(g, GOLD, 5, 'M' + x + ' 100L' + x + ' 180M' + (x - 38) + ' 118L' + (x + 38) + ' 118M' + (x - 16) + ' 182L' + (x + 16) + ' 182');
      for (const s of [-1, 1]) {
        line(g, GOLD, 2.5, 'M' + (x + s * 38) + ' 118L' + (x + s * 38 - 15) + ' 150M' + (x + s * 38) + ' 118L' + (x + s * 38 + 15) + ' 150');
        fill(g, IVORY, 'M' + (x + s * 38 - 18) + ' 150L' + (x + s * 38 + 18) + ' 150Q' + (x + s * 38) + ' 170 ' + (x + s * 38 - 18) + ' 150Z');
      }
    } else {
      for (const s of [-1, 1]) {
        fill(g, IVORY, 'M' + x + ' 126Q' + (x + s * 22) + ' 108 ' + (x + s * 46) + ' 118L' + (x + s * 46) + ' 168Q' + (x + s * 22) + ' 158 ' + x + ' 176Z');
        for (const y of [132, 144]) line(g, GOLD, 3, 'M' + (x + s * 9) + ' ' + (y + 3) + 'Q' + (x + s * 22) + ' ' + (y - 6) + ' ' + (x + s * 38) + ' ' + (y - 2));
      }
    }
    write(g, word, x, 272, 92, IVORY, 156);
    block(g, GOLD, MX + x - 34, 332, 68, 4);
    write(g, latin, x, 366, 25, GOLD, 146);
  });
  g.restore();
  // The step the arches stand on.
  band(g, '#b9ab90', 410, 4);
  band(g, STONE, 414, 82);
  band(g, CRIMSON, 424, 46);
  write(g, '고려대학교 안암캠퍼스 · 1905', 0, 448, 30, IVORY, 620);
  // Columns fill the sides of long walls.
  for (const s of [-1, 1]) for (const x of [366, 432]) {
    block(g, '#b9ab90', MX + s * x - 24, 96, 48, 314);
    block(g, STONE, MX + s * x - 20, 100, 40, 310);
    for (const k of [-10, 0, 10]) block(g, '#b9ab90', MX + s * x + k - 1.5, 128, 3, 256);
    block(g, GOLD, MX + s * x - 27, 84, 54, 14);
  }
}

// ---- 3. music and coffee in the alleys of 안암

function lantern(g: Pen, x: number, y: number, k: number): void {
  g.globalAlpha = 0.34;
  dot(g, IVORY, x, y, 52 * k);
  g.globalAlpha = 1;
  const w = 25 * k;
  const h = 30 * k;
  const at = (a: number, b: number): string => (x + a * w).toFixed(1) + ' ' + (y + b * h).toFixed(1);
  fill(g, RED, 'M' + at(-0.6, -1) + 'Q' + at(-1.5, 0) + ' ' + at(-0.6, 1) + 'L' + at(0.6, 1) + 'Q' + at(1.5, 0) + ' ' + at(0.6, -1) + 'Z');
  for (const c of [-0.5, 0, 0.5]) line(g, IVORY, 2.6, 'M' + at(c, -0.94) + 'Q' + at(c * 2.1, 0) + ' ' + at(c, 0.94));
  for (const e of [-1, 1]) line(g, COFFEE, 7 * k, 'M' + at(-0.6, e) + 'L' + at(0.6, e));
  line(g, COFFEE, 3, 'M' + at(0, 1) + 'L' + at(0, 1.6));
}
function note(g: Pen, color: string, x: number, y: number, k: number): void {
  g.save();
  g.translate(MX + x, y);
  g.rotate(-0.35);
  g.beginPath();
  g.ellipse(0, 0, 13 * k, 9 * k, 0, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.restore();
  line(g, color, 4.5 * k, 'M' + (x + 11 * k) + ' ' + (y - 3 * k) + 'L' + (x + 11 * k) + ' ' + (y - 50 * k) + 'Q' + (x + 16 * k) + ' ' + (y - 34 * k) + ' ' + (x + 32 * k) + ' ' + (y - 28 * k));
}
function music(g: Pen): void {
  // The hill of 안암 behind it all: roofs, windows and a low sun.
  dot(g, '#e9bd78', 0, 236, 214);
  dot(g, '#f0cd90', 0, 236, 164);
  const roofs = [[-500, 330, 96], [-404, 292, 84], [-320, 342, 78], [-242, 306, 90], [-152, 352, 80], [-72, 318, 92], [20, 350, 76], [96, 310, 90], [186, 344, 78], [264, 298, 88], [352, 336, 74], [426, 304, 90]] as const;
  roofs.forEach(([x, y, w], i) => {
    fill(g, i % 2 ? '#bd7a3c' : '#c8894a', 'M' + (x - 5) + ' ' + y + 'L' + (x + w / 2) + ' ' + (y - 34) + ' ' + (x + w + 5) + ' ' + y + 'L' + (x + w) + ' ' + y + ' ' + (x + w) + ' 480 ' + x + ' 480Z');
    for (const [a, b] of [[0.22, 24], [0.58, 24], [0.22, 62], [0.58, 62]] as const) if (chance(i * 9 + a * 10 + b) > 0.4) block(g, '#f0cd90', MX + x + w * a, y + b, 15, 19);
  });
  band(g, '#a65f33', 440, 56);
  band(g, GOLD, 434, 6);

  // Guitar, leaning. Its own frame: x across, y up the neck.
  g.save();
  g.translate(MX - 176, 318);
  g.rotate(0.42);
  g.translate(-MX, 0);
  const body = 'M0 -78Q44 -84 58 -48Q64 -22 48 -4Q50 6 70 22Q94 58 66 94Q38 120 0 120';
  for (const s of [1, -1]) { trace(g, body + 'Z', s); g.strokeStyle = COFFEE; g.lineWidth = 14; g.stroke(); }
  pair(g, CRIMSON, body + 'Z');
  for (const s of [1, -1]) line(g, GOLD, 3, 'M0 -68Q38 -74 48 -46Q54 -22 38 -4Q40 12 60 28Q80 58 56 86Q32 108 0 109', s);
  dot(g, COFFEE, 0, 6, 27);
  ring(g, IVORY, 4, 0, 6, 32);
  block(g, COFFEE, MX - 30, 66, 60, 12);
  block(g, COFFEE, MX - 12, -262, 24, 262);
  for (let y = -240; y < -76; y += 22) block(g, GOLD, MX - 12, y, 24, 2.5);
  fill(g, COFFEE, 'M-15 -258L-20 -320 20 -320 15 -258Z');
  for (const s of [-1, 1]) for (const y of [-306, -290, -274]) dot(g, IVORY, s * 24, y, 5.5);
  for (const x of [-7.5, -2.5, 2.5, 7.5]) line(g, IVORY, 1.7, 'M' + x + ' -300L' + x + ' 70');
  g.restore();

  // Cup and saucer. The steam turns into staves.
  const cx = 168;
  g.beginPath();
  g.ellipse(MX + cx, 424, 118, 13, 0, 0, Math.PI * 2);
  g.fillStyle = COFFEE;
  g.fill();
  g.beginPath();
  g.ellipse(MX + cx, 419, 112, 11, 0, 0, Math.PI * 2);
  g.fillStyle = IVORY;
  g.fill();
  line(g, COFFEE, 26, 'M' + (cx + 66) + ' 322Q' + (cx + 128) + ' 316 ' + (cx + 112) + ' 356Q' + (cx + 98) + ' 384 ' + (cx + 48) + ' 384');
  line(g, IVORY, 13, 'M' + (cx + 66) + ' 322Q' + (cx + 128) + ' 316 ' + (cx + 112) + ' 356Q' + (cx + 98) + ' 384 ' + (cx + 48) + ' 384');
  const cup = 'M' + (cx - 84) + ' 296L' + (cx + 84) + ' 296Q' + (cx + 84) + ' 384 ' + (cx + 40) + ' 414L' + (cx - 40) + ' 414Q' + (cx - 84) + ' 384 ' + (cx - 84) + ' 296Z';
  line(g, COFFEE, 12, cup);
  fill(g, IVORY, cup);
  fill(g, GOLD, 'M' + (cx + 48) + ' 296L' + (cx + 84) + ' 296Q' + (cx + 84) + ' 384 ' + (cx + 40) + ' 414L' + (cx + 18) + ' 414Q' + (cx + 52) + ' 372 ' + (cx + 48) + ' 296Z');
  g.beginPath();
  g.ellipse(MX + cx, 297, 84, 15, 0, 0, Math.PI * 2);
  g.fillStyle = COFFEE;
  g.fill();
  write(g, '안암', cx - 14, 352, 46, CRIMSON, 100);
  for (const [k, w] of [[0, 5], [1, 5], [2, 5]] as const) {
    const o = k * 17;
    line(g, IVORY, w, 'M' + (cx - 24 + o) + ' 278Q' + (cx - 74 + o) + ' 232 ' + (cx - 10 + o) + ' 200Q' + (cx + 52 + o) + ' 168 ' + (cx + 6 + o * 1.3) + ' 120');
  }
  note(g, COFFEE, cx - 62, 214, 0.9);
  note(g, CRIMSON, cx + 78, 226, 1.05);
  note(g, COFFEE, cx + 62, 146, 0.8);
  note(g, CRIMSON, -18, 262, 0.95);

  // Lanterns on a wire across the alley.
  line(g, COFFEE, 4, 'M-500 26Q-330 96 -170 40Q-10 98 150 40Q320 96 500 24');
  for (const [x, y, k] of [[-426, 90, 0.9], [-300, 104, 1], [30, 108, 1], [312, 104, 1], [430, 90, 0.9]] as const) lantern(g, x, y, k);
}

// ---- 4. 입실렌티, the crimson wave

function wave(g: Pen): void {
  // Bunting: triangles that grow towards the wave.
  for (let row = 0; row < 3; row++) for (let i = -1; i < 17; i++) {
    const x = i * 64 + (row % 2 ? 32 : 0) - MX;
    const y = row * 42;
    const pick = chance(row * 17 + i * 3 + 5);
    if (pick < 0.24) continue;
    fill(g, pick < 0.5 ? GOLD : pick < 0.78 ? '#e6d9c2' : RED, 'M' + x + ' ' + y + 'L' + (x + 60) + ' ' + y + ' ' + (x + 30) + ' ' + (y + 38) + 'Z');
  }
  // Four swells, each with a crest line. Their crests lean the way the crowd sways.
  const swell = (color: string, base: number, high: number, long: number, shift: number, crest: string): void => {
    let d = 'M-520 500L-520 ' + base;
    let top = '';
    for (let x = -500 - shift; x < 520; x += long) {
      const step = 'C' + (x + long * 0.34) + ' ' + base + ' ' + (x + long * 0.42) + ' ' + (base - high) + ' ' + (x + long * 0.7) + ' ' + (base - high) + 'C' + (x + long * 0.62) + ' ' + (base - high * 0.55) + ' ' + (x + long * 0.78) + ' ' + base + ' ' + (x + long) + ' ' + base;
      d += (x === -500 - shift ? 'L' + x + ' ' + base : '') + step;
      top += (top ? '' : 'M' + x + ' ' + base) + step;
    }
    fill(g, color, d + 'L520 500Z');
    line(g, crest, 5, top);
  };
  swell(GOLD, 268, 96, 330, 40, IVORY);
  swell(RED, 318, 118, 372, 210, IVORY);
  swell(CRIMSON, 372, 112, 340, 96, GOLD);
  swell(WINE, 446, 82, 300, 236, RED);

  // Flags of the cheering squads.
  const flag = (x: number, y: number, k: number, cloth: string, mark: string, lean: number): void => {
    g.save();
    g.translate(MX + x, y);
    g.rotate(lean);
    g.scale(k, k);
    g.translate(-MX, 0);
    line(g, NIGHT, 7, 'M0 0L0 -238');
    dot(g, GOLD, 0, -242, 7);
    fill(g, cloth, 'M3 -234Q50 -262 92 -236Q132 -214 170 -234L170 -140Q132 -120 92 -142Q50 -168 3 -140Z');
    fill(g, mark, 'M3 -204Q50 -232 92 -206Q132 -184 170 -204L170 -170Q132 -150 92 -172Q50 -198 3 -170Z');
    g.restore();
  };
  flag(-300, 372, 0.92, CRIMSON, IVORY, -0.2);
  flag(-420, 404, 0.8, RED, GOLD, -0.3);
  flag(196, 356, 0.86, GOLD, CRIMSON, 0.1);
  flag(356, 400, 0.92, CRIMSON, GOLD, 0.2);

  // The cheer itself, set on a slant.
  g.save();
  g.translate(MX, 238);
  g.transform(1, -0.07, -0.16, 1, 0, 0);
  g.translate(-MX, 0);
  g.font = '900 148px ' + SANS;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = NIGHT;
  g.lineWidth = 30;
  g.strokeText('입실렌티', MX + 5, 7, 600);
  g.strokeStyle = CRIMSON;
  g.lineWidth = 16;
  g.strokeText('입실렌티', MX, 0, 600);
  g.fillStyle = IVORY;
  g.fillText('입실렌티', MX, 0, 600);
  g.restore();
  write(g, 'CRIMSON WAVE', 0, 420, 44, IVORY, 420, SANS, 800);
  for (const s of [-1, 1]) block(g, GOLD, MX + s * 252 - 40, 418, 80, 5);
}

export const DESIGNS: readonly [Design, Design, Design, Design] = [
  { title: '크림슨 호랑이 포효', ground: CRIMSON, words: ['1905', 'ANAM'], paint: tiger },
  { title: '자유 · 정의 · 진리', ground: '#f1ebde', words: ['자유', '정의', '진리', 'LIBERTAS', 'JUSTITIA', 'VERITAS', '고려대학교 안암캠퍼스 · 1905'], paint: heritage },
  { title: '안암 골목 뮤직 · 카페', ground: OCHRE, words: ['안암'], paint: music },
  { title: '입실렌티 크림슨 웨이브', ground: IVORY, words: ['입실렌티', 'CRIMSON WAVE'], paint: wave },
];

/** Left upper corner of a design's cell, pixels. */
export const cellOf = (design: number): readonly [x: number, y: number] => [(design % COLUMNS) * CELL.w, Math.floor(design / COLUMNS) * CELL.h];

/** Share of the picture's width that a wall of this shape shows. The height is always whole. */
export const cropOf = (width: number, height: number): number => Math.min(1, width / height / (ART.w / ART.h));

export function paintAtlas(g: Pen): void {
  DESIGNS.forEach((d, i) => {
    const [x, y] = cellOf(i);
    g.save();
    g.beginPath();
    g.rect(x, y, CELL.w, CELL.h);
    g.clip();
    g.fillStyle = d.ground;
    g.fillRect(x, y, CELL.w, CELL.h);
    g.translate(x + ART.x, y + ART.y);
    d.paint(g);
    g.restore();
  });
}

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

export interface Atlas {
  readonly texture: Texture;
  /** Stops waiting for fonts and frees the picture. */
  dispose(): void;
}

/** The serif of the game. Its file may arrive after the start. */
const HEADLINE_FONT = 'Nanum Notice';
const hasFont = (fonts: Iterable<FontFace>): boolean => {
  for (const f of fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) return true;
  return false;
};

/** Drawn with fonts of the system first, and once more when those of the game are there. */
export function createAtlas(): Atlas {
  const p = pen();
  let texture: Texture;
  let stop = (): void => {};
  if (p) {
    paintAtlas(p.g);
    texture = new CanvasTexture(p.canvas as HTMLCanvasElement);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 8;
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (fonts && typeof fonts.addEventListener === 'function' && !hasFont(fonts)) {
      const arrived = (): void => {
        if (!hasFont(fonts)) return;
        stop();
        paintAtlas(p.g);
        texture.needsUpdate = true;
      };
      stop = () => { fonts.removeEventListener('loadingdone', arrived); };
      fonts.addEventListener('loadingdone', arrived);
    }
  } else texture = new DataTexture(new Uint8Array([139, 0, 41, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  texture.name = MODULE_NAME + '.atlas';
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return { texture, dispose() { stop(); texture.dispose(); } };
}
