/**
 * The posters of all pillars in one canvas atlas of 2048 x 1024: twelve posters in two rows of six, and below them the strip with the lettering
 * of the crown and the pattern of the lower band. Titles, dates and places are made up for the game. There are no brands and no phone numbers.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { familyOf } from '../anam_signage_craft/fonts.ts';
import type { SignFont } from '../anam_signage_craft/fonts.ts';
import { MODULE_NAME } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;
export const POSTER_COLS = 6;
export const POSTER_ROWS = 2;
/** Distance between two columns, and the size of a poster, pixels. */
export const PITCH_X = 341;
export const POSTER_W = 340;
export const POSTER_H = 480;

/** x, y, width and height from the upper left corner of the atlas, pixels. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const partOf = (n: number): Part => [(n % POSTER_COLS) * PITCH_X + 1, Math.floor(n / POSTER_COLS) * POSTER_H, POSTER_W, POSTER_H];
/** Both run once around the pillar, so their left and right ends fit together. */
export const CROWN_PART: Part = [0, 960, 1160, 64];
export const FRIEZE_PART: Part = [1168, 960, 880, 64];
export const CROWN_WORDS = ['KOREA UNIVERSITY', '고려대학교 문화·공연'] as const;

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** The fonts that the posters are set in. */
export const POSTER_FONTS: readonly SignFont[] = ['black', 'square', 'round', 'serif', 'pen', 'gothic'];

const CRIMSON = '#8b0029';
const IVORY = '#f6f1e7';
const BRASS = '#d9b36a';
const TAU = Math.PI * 2;

// ---- brushes

interface Look { readonly font?: SignFont; readonly color?: string; readonly align?: CanvasTextAlign; readonly spacing?: number; readonly width?: number }
function write(g: Canvas2D, words: string, x: number, y: number, px: number, look: Look = {}): void {
  g.font = px + 'px ' + familyOf(look.font ?? 'gothic');
  g.letterSpacing = (look.spacing ?? 0) + 'px';
  g.textAlign = look.align ?? 'left';
  g.textBaseline = 'middle';
  g.fillStyle = look.color ?? IVORY;
  g.fillText(words, x, y, look.width ?? POSTER_W - 36);
}
function box(g: Canvas2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function disc(g: Canvas2D, color: string, x: number, y: number, r: number, squash = 1): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, r, r * squash, 0, 0, TAU);
  g.fill();
}
function shape(g: Canvas2D, color: string, points: readonly (readonly [number, number])[]): void {
  g.fillStyle = color;
  g.beginPath();
  points.forEach(([x, y], i) => { if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); });
  g.closePath();
  g.fill();
}
function arc(g: Canvas2D, color: string, thick: number, x: number, y: number, r: number, from = 0, to = TAU): void {
  g.strokeStyle = color;
  g.lineWidth = thick;
  g.beginPath();
  g.arc(x, y, r, from, to);
  g.stroke();
}
function line(g: Canvas2D, color: string, thick: number, x0: number, y0: number, x1: number, y1: number): void {
  g.strokeStyle = color;
  g.lineWidth = thick;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}
/** Fills with colours that run from the first point to the second. */
function blend(g: Canvas2D, x0: number, y0: number, x1: number, y1: number, stops: readonly (readonly [number, string])[]): CanvasGradient {
  const c = g.createLinearGradient(x0, y0, x1, y1);
  for (const [at, color] of stops) c.addColorStop(at, color);
  return c;
}
/** Steady numbers from 0 to 1 that look random. */
const scatter = (i: number): number => { const n = Math.sin(i * 91.7 + 3.1) * 43758.5453; return n - Math.floor(n); };

// ---- the posters, each on a sheet of 340 x 480

export interface Poster {
  readonly title: string;
  /** What is written on it, in the order of painting. The tests look for the title here. */
  readonly paint: (g: Canvas2D) => void;
}
const [W, H] = [POSTER_W, POSTER_H];

function theatre(g: Canvas2D): void {
  box(g, '#1a090f', 0, 0, W, H);
  // Spotlight on the boards of the stage.
  g.fillStyle = blend(g, 0, 40, 0, 330, [[0, 'rgba(255,226,170,.72)'], [1, 'rgba(255,214,140,.10)']]);
  g.beginPath(); g.moveTo(158, 0); g.lineTo(182, 0); g.lineTo(292, 322); g.lineTo(48, 322); g.closePath(); g.fill();
  disc(g, 'rgba(255,221,158,.5)', 170, 322, 118, 0.17);
  // Curtains, fold by fold.
  for (const side of [0, 1]) for (let i = 0; i < 6; i++) {
    const w = 19 - i * 1.4, x = side ? W - (i + 1) * 17 : i * 17;
    g.fillStyle = blend(g, x, 0, x + w, 0, [[0, '#5d0419'], [0.45, '#c01640'], [1, '#6d061f']]);
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + w, 0); g.quadraticCurveTo(x + w + (side ? 16 : -10) * (i / 6), 190, x + w + (side ? 1 : -1) * i * 5, 338); g.lineTo(x + (side ? 1 : -1) * i * 5, 338); g.quadraticCurveTo(x + (side ? 16 : -10) * (i / 6), 190, x, 0); g.fill();
  }
  for (let i = 0; i < 7; i++) disc(g, i % 2 ? '#a00f35' : '#7c0826', 24 + i * 49, 0, 32, 0.8);
  // A laughing and a weeping mask.
  for (const [x, y, turn, color, glad] of [[134, 196, -0.16, IVORY, true], [212, 226, 0.18, '#e0b45c', false]] as const) {
    g.save(); g.translate(x, y); g.rotate(turn);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(-45, -48); g.quadraticCurveTo(0, -66, 45, -48); g.quadraticCurveTo(50, 32, 0, 62); g.quadraticCurveTo(-50, 32, -45, -48); g.fill();
    for (const e of [-1, 1]) arc(g, '#1a090f', 8, e * 19, glad ? -8 : -20, 10, glad ? Math.PI : 0.2, glad ? TAU : Math.PI - 0.2);
    g.fillStyle = '#1a090f';
    g.beginPath(); if (glad) { g.moveTo(-25, 14); g.quadraticCurveTo(0, 26, 25, 14); g.quadraticCurveTo(0, 56, -25, 14); } else { g.moveTo(-22, 36); g.quadraticCurveTo(0, 4, 22, 36); g.quadraticCurveTo(0, 22, -22, 36); } g.fill();
    g.restore();
  }
  write(g, '막이 오르면', W / 2, 368, 54, { font: 'serif', align: 'center' });
  write(g, '고대 극예술연구회 정기공연', W / 2, 412, 23, { align: 'center', color: BRASS });
  write(g, '11. 14 – 11. 16  19:30   학생회관 소극장', W / 2, 446, 16, { align: 'center' });
}

function orchestra(g: Canvas2D): void {
  g.fillStyle = blend(g, 0, 0, 0, H, [[0, '#0b1a36'], [1, '#16305c']]);
  g.fillRect(0, 0, W, H);
  // Rows of an orchestra around the desk of the conductor, a dot for every player.
  for (let row = 0; row < 7; row++) {
    const r = 56 + row * 29;
    arc(g, row % 2 ? '#c99a45' : '#e7c988', 2.5, W / 2, 448, r, Math.PI, TAU);
    const n = 5 + row * 2;
    for (let i = 0; i < n; i++) { const a = Math.PI * (1 + (i + 0.5) / n); disc(g, (i + row) % 5 === 0 ? '#c2183f' : '#f0d9a4', W / 2 + r * Math.cos(a), 448 + r * Math.sin(a), 6.5 - row * 0.35); }
  }
  shape(g, IVORY, [[164, 452], [166, 452], [238, 356], [235, 354]]);
  disc(g, '#c2183f', W / 2, 452, 12);
  box(g, '#0b1a36', 0, 456, W, 24);
  write(g, '관현악단', 24, 50, 48, { font: 'serif' });
  write(g, '가을 정기연주회', 24, 101, 38, { font: 'serif', color: '#f0d9a4' });
  line(g, '#c99a45', 2, 25, 130, 120, 130);
  write(g, '교향곡 제4번 마단조 · 대학축전 서곡', 24, 152, 16);
  write(g, '11. 21  19:00   인촌기념관 대강당', 24, 176, 16);
  write(g, 'AUTUMN CONCERT', W / 2, 468, 13, { align: 'center', spacing: 5, color: '#f0d9a4' });
}

function cinema(g: Canvas2D): void {
  box(g, '#0d4348', 0, 0, W, H);
  // Beam from the projector to the screen.
  g.fillStyle = blend(g, 236, 330, 60, 120, [[0, '#ffd27a'], [1, 'rgba(244,122,54,.75)']]);
  g.beginPath(); g.moveTo(232, 318); g.lineTo(62, 62); g.lineTo(62, 268); g.lineTo(232, 334); g.closePath(); g.fill();
  box(g, '#f7ecd2', 62, 62, 18, 206);
  for (let i = 0; i < 4; i++) { const y = 82 + i * 46; disc(g, '#e4572e', 71, y, 5); }
  // Projector with its two reels.
  for (const [x, y, r] of [[238, 238, 42], [298, 262, 32]] as const) {
    disc(g, '#12282b', x, y, r); disc(g, '#f3b23c', x, y, r - 6);
    for (let i = 0; i < 5; i++) disc(g, '#12282b', x + Math.cos(i * TAU / 5) * r * 0.5, y + Math.sin(i * TAU / 5) * r * 0.5, r * 0.19);
    disc(g, '#12282b', x, y, r * 0.12);
  }
  box(g, '#12282b', 240, 292, 78, 66); box(g, '#e4572e', 250, 302, 58, 12); box(g, '#12282b', 226, 314, 18, 24);
  shape(g, '#12282b', [[262, 358], [250, 392], [258, 392], [279, 358], [300, 392], [308, 392], [296, 358]]);
  // Film along the left edge.
  box(g, '#081c1f', 0, 0, 40, H);
  for (let i = 0; i < 20; i++) for (const x of [5, 29]) box(g, '#f7ecd2', x, 6 + i * 24, 6, 11);
  for (let i = 0; i < 5; i++) box(g, ['#e4572e', '#f3b23c', '#2f8f83', '#f7ecd2', '#c2183f'][i]!, 14, 8 + i * 96, 12, 82);
  write(g, '가을밤 고전영화 세 편', 60, 30, 23, { color: '#ffd98f' });
  write(g, '안암', 58, 322, 40, { font: 'square' });
  write(g, '시네마 클럽', 58, 366, 40, { font: 'square', width: 190 });
  write(g, '상영회', 58, 410, 40, { font: 'square', color: '#f3b23c' });
  write(g, '매주 목요일 19:00   미디어관 시사실', 58, 450, 16, { width: 262 });
}

function festival(g: Canvas2D): void {
  box(g, '#a80f36', 0, 0, W, H);
  // Rays behind the tower of the main hall.
  for (let i = 0; i < 24; i++) if (i % 2 === 0) { const a = (i / 24) * TAU + 0.13, b = ((i + 1) / 24) * TAU + 0.13; shape(g, '#c7213f', [[170, 236], [170 + 500 * Math.cos(a), 236 + 500 * Math.sin(a)], [170 + 500 * Math.cos(b), 236 + 500 * Math.sin(b)]]); }
  disc(g, '#f6c453', 170, 236, 92);
  disc(g, '#fbe3a2', 170, 236, 74);
  const stone = '#4a0719';
  box(g, stone, 132, 196, 76, 176);
  for (let i = 0; i < 4; i++) box(g, stone, 128 + i * 23, 180, 14, 20);
  for (const x of [124, 204]) { box(g, stone, x, 176, 12, 196); shape(g, stone, [[x, 176], [x + 6, 156], [x + 12, 176]]); }
  for (const [x, w] of [[36, 90], [214, 90]] as const) { box(g, stone, x, 286, w, 86); for (let i = 0; i < 6; i++) box(g, stone, x + i * 15.4, 278, 9, 10); }
  // Lit windows and the pointed gate.
  g.fillStyle = '#ffd97a';
  for (const [x, y, w, h] of [[156, 214, 28, 48], [150, 318, 40, 54], [50, 304, 13, 28], [78, 304, 13, 28], [104, 304, 13, 28], [226, 304, 13, 28], [252, 304, 13, 28], [280, 304, 13, 28]] as const) { g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + h * 0.4); g.quadraticCurveTo(x, y + h * 0.12, x + w / 2, y); g.quadraticCurveTo(x + w, y + h * 0.12, x + w, y + h * 0.4); g.lineTo(x + w, y + h); g.fill(); }
  line(g, stone, 3, 170, 214, 170, 262);
  // Confetti.
  for (let i = 0; i < 46; i++) { g.save(); g.translate(scatter(i) * W, 128 + scatter(i + 60) * 170); g.rotate(scatter(i + 120) * 6); box(g, ['#fbe3a2', '#f6f1e7', '#f08a3c', '#5fb0a8'][i % 4]!, -4, -2, 9, 4); g.restore(); }
  box(g, stone, 0, 370, W, 110);
  write(g, '석탑대동제', W / 2, 52, 66, { font: 'black', align: 'center' });
  write(g, '입실렌티', W / 2, 110, 48, { font: 'black', align: 'center', color: '#fbd66e' });
  write(g, '돌탑 아래, 다시 함께', W / 2, 402, 26, { font: 'round', align: 'center' });
  write(g, '5. 20 – 5. 23   민주광장 · 녹지운동장', W / 2, 442, 17, { align: 'center', color: '#fbd66e' });
}

function rally(g: Canvas2D): void {
  box(g, '#130b0d', 0, 0, W, H);
  // Stripes of a tiger from both edges.
  for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
    const x = side < 0 ? 0 : W, y = 12 + i * 47, long = 74 + scatter(i + (side + 1) * 20) * 62;
    g.fillStyle = i % 2 ? '#c4122f' : '#e2502a';
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x - side * long * 0.6, y + 4, x - side * long, y + 34); g.quadraticCurveTo(x - side * long * 0.5, y + 28, x, y + 31); g.fill();
  }
  g.save(); g.translate(170, 196); g.rotate(-0.12);
  box(g, CRIMSON, -230, -86, 460, 172);
  box(g, IVORY, -230, -94, 460, 5); box(g, IVORY, -230, 89, 460, 5);
  write(g, '필승', 0, 4, 158, { font: 'black', align: 'center' });
  g.restore();
  write(g, '고연전', 24, 46, 56, { font: 'black' });
  write(g, '응원제', W - 24, 350, 56, { font: 'black', align: 'right', color: '#ffcf5a' });
  // Crowd with raised fists.
  for (let i = 0; i < 17; i++) { const x = i * 21.5, y = 434 + scatter(i + 7) * 14; disc(g, '#7a0823', x, y, 13); if (i % 2) { line(g, '#7a0823', 9, x + 9, y + 12, x + 13, y - 24); disc(g, '#7a0823', x + 13, y - 26, 7.5); } }
  box(g, '#7a0823', 0, 440, W, 40);
  write(g, '9월 넷째 주 금요일 18:00   녹지운동장', W / 2, 461, 17, { align: 'center' });
}

function photo(g: Canvas2D): void {
  box(g, '#f0a03a', 0, 0, W, H);
  // Blades of a shutter, and the eye of a tiger behind them.
  const [x, y] = [170, 208];
  disc(g, '#1c1612', x, y, 142);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, b = a + TAU / 8, c = a + 1.25;
    shape(g, i % 2 ? '#3a2c22' : '#4b392b', [[x + 134 * Math.cos(a), y + 134 * Math.sin(a)], [x + 134 * Math.cos(b), y + 134 * Math.sin(b)], [x + 66 * Math.cos(c + 0.5), y + 66 * Math.sin(c + 0.5)], [x + 66 * Math.cos(c - 0.28), y + 66 * Math.sin(c - 0.28)]]);
  }
  arc(g, '#1c1612', 9, x, y, 137);
  disc(g, '#f7d25c', x, y, 63);
  for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; line(g, i % 2 ? '#c9781f' : '#e5a433', 3, x + 26 * Math.cos(a), y + 26 * Math.sin(a), x + 60 * Math.cos(a), y + 60 * Math.sin(a)); }
  disc(g, '#140d08', x, y, 29); disc(g, '#ffffff', x - 11, y - 12, 8);
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) shape(g, '#1c1612', [[side < 0 ? 0 : W, 20 + i * 26], [170 + side * (112 - i * 6), 34 + i * 25], [side < 0 ? 0 : W, 34 + i * 26]]);
  write(g, '호랑이 사진동아리', W / 2, 388, 36, { font: 'square', align: 'center', color: '#1c1612' });
  write(g, '정기전  ‘찰나의 줄무늬’', W / 2, 425, 23, { align: 'center', color: '#8b0029' });
  write(g, '10. 27 – 11. 02   중앙광장 지하 전시홀', W / 2, 456, 16, { align: 'center', color: '#1c1612' });
}

function jazz(g: Canvas2D): void {
  g.fillStyle = blend(g, 0, 0, 0, H, [[0, '#1b1440'], [0.7, '#4a2166'], [1, '#7c2f62']]);
  g.fillRect(0, 0, W, H);
  disc(g, '#f7dfa3', 250, 112, 52); disc(g, '#33205a', 230, 100, 47);
  for (let i = 0; i < 40; i++) disc(g, 'rgba(255,240,210,.8)', scatter(i + 300) * W, scatter(i + 340) * 200, 0.8 + scatter(i + 380) * 1.4);
  // Sound of the strings.
  for (let k = 0; k < 9; k++) { g.strokeStyle = ['#e5638c', '#f0a04a', '#5cc0bd'][k % 3]!; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= W; x += 6) { const y = 262 + k * 8 + Math.sin(x / 26 + k * 0.42) * (26 - k * 1.6); if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
  // Guitar, leaning.
  g.save(); g.translate(118, 262); g.rotate(-0.42);
  g.fillStyle = '#e08a35';
  g.beginPath(); g.ellipse(0, 52, 62, 56, 0, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(0, -20, 47, 42, 0, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(0, 18, 40, 40, 0, 0, TAU); g.fill();
  arc(g, '#8f4a1a', 4, 0, 52, 57, 0.4, Math.PI - 0.4);
  disc(g, '#2a1330', 0, 8, 19); arc(g, '#f6d9a2', 3, 0, 8, 23);
  box(g, '#3b1c2c', -8, -190, 16, 188); box(g, '#5d2f33', -12, -222, 24, 36); box(g, '#3b1c2c', -23, 62, 46, 9);
  for (let i = 0; i < 4; i++) line(g, '#fbeccb', 1.2, -5 + i * 3.4, -210, -5 + i * 3.4, 66);
  for (let i = 0; i < 9; i++) line(g, '#c9a26a', 1.6, -8, -176 + i * 18, 8, -176 + i * 18);
  g.restore();
  write(g, '안암 어쿠스틱', 22, 394, 38, { font: 'round' });
  write(g, 'JAZZ', W - 22, 206, 62, { font: 'black', align: 'right', color: '#ffd58a' });
  write(g, '재즈 나이트', 22, 432, 34, { font: 'round', color: '#ffd58a' });
  write(g, '10. 31 (밤 8시)   SK미래관 옥상정원', 22, 462, 15);
}

function architecture(g: Canvas2D): void {
  box(g, '#f3f1ec', 0, 0, W, H);
  for (let i = 1; i < 10; i++) { line(g, '#d9d5cb', 1, i * 34, 0, i * 34, H); if (i * 48 < H) line(g, '#d9d5cb', 1, 0, i * 48, W, i * 48); }
  // Blocks in isometry, from the back to the front.
  const s = 27, top = (i: number, k: number, h: number): readonly [number, number] => [186 + (i - k) * s * 0.87, 250 + (i + k) * s * 0.5 - h * s];
  const high = [[4, 1, 3, 1], [2, 5, 0, 2], [1, 0, 4, 1], [3, 1, 1, 0]], looks = [['#e8412c', '#b32a1c', '#8a1d13'], ['#ffffff', '#cfcac0', '#a8a297'], ['#1f3f8f', '#152c68', '#0e1e49'], ['#f2b632', '#c78d17', '#9a6b0e']];
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
    const h = high[i]![k]!, [a, b, c] = looks[(i * 3 + k * 2) % 4] as [string, string, string];
    if (h === 0) continue;
    const p = top(i, k, h), q = top(i + 1, k, h), r = top(i + 1, k + 1, h), t = top(i, k + 1, h), low = h * s;
    shape(g, b, [t, r, [r[0], r[1] + low], [t[0], t[1] + low]]); shape(g, c, [r, q, [q[0], q[1] + low], [r[0], r[1] + low]]); shape(g, a, [p, q, r, t]);
  }
  box(g, '#e8412c', 22, 24, 10, 90);
  write(g, '건축·디자인학과', 44, 42, 34, { font: 'square', color: '#15181d' });
  write(g, '졸업전시', 44, 90, 52, { font: 'black', color: '#15181d' });
  write(g, 'FORM / VOID', 22, 386, 34, { font: 'black', color: '#1f3f8f', spacing: 1 });
  line(g, '#15181d', 3, 22, 412, W - 22, 412);
  write(g, '12. 04 – 12. 10', 22, 434, 17, { color: '#15181d' });
  write(g, '하나스퀘어 전시홀', W - 22, 434, 17, { color: '#15181d', align: 'right' });
  write(g, 'GRADUATION SHOW', 22, 458, 12, { color: '#e8412c', spacing: 3 });
}

function poetry(g: Canvas2D): void {
  box(g, '#efe6d0', 0, 0, W, H);
  // Fibres of the paper.
  for (let i = 0; i < 130; i++) { const x = scatter(i + 500) * W, y = scatter(i + 640) * H; line(g, i % 2 ? 'rgba(150,126,84,.22)' : 'rgba(255,255,255,.55)', 1, x, y, x + (scatter(i + 780) - 0.5) * 40, y + (scatter(i + 900) - 0.5) * 16); }
  // Moon of thinned ink.
  for (let i = 0; i < 9; i++) arc(g, 'rgba(38,42,48,' + (0.05 + i * 0.012) + ')', 26 - i * 2, 132, 176, 78 + (scatter(i) - 0.5) * 7, i * 0.7, i * 0.7 + 5.2);
  // Branch with persimmons.
  g.strokeStyle = '#2b2622'; g.lineCap = 'round';
  for (const [w, x0, y0, cx, cy, x1, y1] of [[8, 0, 318, 70, 262, 150, 272], [5, 92, 276, 140, 226, 196, 232], [3.5, 140, 270, 188, 288, 226, 270], [3, 172, 231, 196, 200, 190, 170]] as const) { g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke(); }
  g.lineCap = 'butt';
  for (const [x, y, r] of [[150, 296, 17], [198, 252, 15], [226, 290, 13]] as const) { disc(g, '#d8541f', x, y, r, 0.9); disc(g, 'rgba(255,190,120,.6)', x - r * 0.3, y - r * 0.3, r * 0.3); shape(g, '#47502c', [[x - 7, y - r + 2], [x, y - r - 3], [x + 7, y - r + 2], [x, y - r + 6]]); }
  // A verse written from top to bottom, columns from right to left.
  ['가을이 먼저', '돌계단을 내려와', '내 이름을 불렀다'].forEach((verse, k) => { [...verse].forEach((c, i) => { write(g, c, 304 - k * 36, 34 + i * 27, 32, { font: 'pen', align: 'center', color: '#26221e' }); }); });
  box(g, '#a5182d', 286, 268, 30, 30); write(g, '詩', 301, 284, 22, { font: 'serif', align: 'center' });
  write(g, '고대 문학회 시화전', 24, 380, 37, { font: 'serif', color: '#26221e' });
  line(g, '#26221e', 1.5, 24, 408, W - 24, 408);
  write(g, '11. 03 – 11. 09   문과대학 서관 회랑', 24, 430, 16, { color: '#26221e' });
  write(g, '낭독의 밤  11. 06  18:30', 24, 454, 15, { color: '#a5182d' });
}

function economics(g: Canvas2D): void {
  box(g, '#0f3b32', 0, 0, W, H);
  box(g, '#f2ead6', 0, 0, W, 178);
  write(g, '경제학부', 22, 40, 40, { font: 'black', color: '#0f3b32' });
  write(g, '추계 심포지엄', 22, 88, 42, { font: 'black', color: '#0f3b32' });
  write(g, '불확실성의 시대, 다음 균형을 묻다', 22, 130, 18, { color: '#b0471f' });
  write(g, 'ECONOMICS SYMPOSIUM', 22, 156, 12, { color: '#0f3b32', spacing: 3 });
  // Bars, and the curves of supply and demand across them.
  for (let i = 0; i < 9; i++) { const h = 38 + [10, 34, 22, 58, 46, 84, 70, 112, 132][i]!; box(g, i === 8 ? '#e9a23b' : i % 2 ? '#2b6b5b' : '#1e5548', 26 + i * 33, 400 - h, 24, h); }
  g.lineWidth = 5; g.strokeStyle = '#f2ead6'; g.beginPath(); g.moveTo(22, 226); g.bezierCurveTo(90, 330, 190, 360, 318, 372); g.stroke();
  g.strokeStyle = '#ec6b3c'; g.beginPath(); g.moveTo(22, 384); g.bezierCurveTo(130, 372, 230, 316, 318, 212); g.stroke();
  disc(g, '#0f3b32', 175, 343, 12); arc(g, '#f2ead6', 4, 175, 343, 12);
  line(g, '#f2ead6', 2, 22, 401, W - 22, 401);
  write(g, '11. 07  13:00 – 18:00', 22, 426, 17);
  write(g, '정경관 국제회의실   누구나 참석', 22, 452, 16, { color: '#f0c684' });
}

function stars(g: Canvas2D): void {
  g.fillStyle = blend(g, 0, 0, 0, H, [[0, '#04101f'], [0.75, '#0f4159'], [1, '#2d7f86']]);
  g.fillRect(0, 0, W, H);
  // Trails around the pole star.
  for (let i = 0; i < 74; i++) { const r = 12 + i * 4.6, a = scatter(i + 41) * TAU; arc(g, ['rgba(255,255,255,.85)', 'rgba(255,214,150,.8)', 'rgba(150,210,255,.8)'][i % 3]!, 0.8 + scatter(i + 77) * 1.4, 202, 172, r, a, a + 0.5 + scatter(i + 99) * 0.9); }
  disc(g, '#ffffff', 202, 172, 4);
  // Hill, trees and somebody at a telescope.
  g.fillStyle = '#04121a'; g.beginPath(); g.moveTo(0, 372); g.quadraticCurveTo(120, 312, 236, 346); g.quadraticCurveTo(300, 362, W, 338); g.lineTo(W, H); g.lineTo(0, H); g.fill();
  for (const [x, h] of [[16, 60], [38, 84], [62, 52], [318, 70], [296, 48]] as const) shape(g, '#04121a', [[x - 13, 362], [x, 352 - h], [x + 13, 362]]);
  line(g, '#04121a', 11, 146, 306, 196, 272); for (const x of [150, 170, 188]) line(g, '#04121a', 3.5, 169, 292, x, 346);
  disc(g, '#04121a', 128, 292, 9); shape(g, '#04121a', [[117, 344], [120, 302], [138, 300], [142, 344]]); line(g, '#04121a', 6, 132, 308, 150, 306);
  write(g, '별 보는 밤', 22, 44, 48, { font: 'round' });
  write(g, '안암 천문동아리', 22, 402, 32, { font: 'square', color: '#ffd79a' });
  write(g, '공개 관측회', 22, 436, 32, { font: 'square' });
  write(g, '맑은 날 20:00   애기능동산 언덕', 22, 463, 14, { color: '#a9d8dc' });
}

function sanjo(g: Canvas2D): void {
  box(g, '#f4ecdc', 0, 0, W, H);
  // The five colours, as bands of cloth.
  ['#1d4f8c', '#c8262e', '#f0b429', '#ffffff', '#1b1b1d'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.moveTo(i * 38, 0); g.lineTo(i * 38 + 38, 0); g.quadraticCurveTo(i * 38 + 80, 170, i * 30 + 30, 348); g.lineTo(i * 30, 348); g.quadraticCurveTo(i * 38 + 42, 170, i * 38, 0); g.fill(); });
  // Zither with twelve strings on their bridges.
  g.save(); g.translate(196, 214); g.rotate(-0.5);
  box(g, '#6b3a1e', -220, -52, 440, 104); box(g, '#8a4f2a', -220, -44, 440, 88);
  for (let i = 0; i < 12; i++) {
    const y = -38 + i * 6.9, x = -110 + i * 17;
    line(g, '#f7efdc', 1.7, -220, y, 220, y);
    shape(g, '#f2dcae', [[x - 6, y + 5], [x, y - 6], [x + 6, y + 5]]);
  }
  g.restore();
  box(g, '#f4ecdc', 0, 348, W, 132);
  box(g, '#c8262e', 0, 348, W, 5);
  write(g, '산조의 밤', 22, 386, 48, { font: 'serif', color: '#1b1b1d' });
  write(g, '국악연구회 정기연주', 22, 424, 22, { color: '#c8262e' });
  write(g, '10. 17  19:30   백주년기념삼성관 강당', 22, 454, 16, { color: '#1b1b1d' });
  write(g, '가야금 대금 장구', W - 20, 425, 13, { color: '#1d4f8c', align: 'right', width: 104 });
}

export const POSTERS: readonly Poster[] = [
  { title: '고대 극예술연구회 정기공연', paint: theatre },
  { title: '관현악단 가을 정기연주회', paint: orchestra },
  { title: '안암 시네마 클럽 상영회', paint: cinema },
  { title: '석탑대동제 입실렌티', paint: festival },
  { title: '고연전 필승 응원제', paint: rally },
  { title: '호랑이 사진동아리 정기전', paint: photo },
  { title: '안암 어쿠스틱 재즈 나이트', paint: jazz },
  { title: '건축·디자인학과 졸업전시', paint: architecture },
  { title: '고대 문학회 시화전', paint: poetry },
  { title: '경제학부 추계 심포지엄', paint: economics },
  { title: '안암 천문동아리 공개 관측회', paint: stars },
  { title: '국악연구회 산조의 밤', paint: sanjo },
];

// ---- the strip

function crown(g: Canvas2D): void {
  const [x, y, w, h] = CROWN_PART;
  box(g, CRIMSON, x, y, w + 4, h);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  CROWN_WORDS.forEach((words, i) => {
    const mid = x + (w * (i * 2 + 1)) / 4;
    write(g, words, mid, y + h / 2 + 2, 42, { font: 'serif', align: 'center', spacing: i ? 2 : 4, width: w / 2 - 70 });
    const cx = x + (w * i) / 2;
    // Diamonds between the two halves. The first one is painted again at the other end.
    for (const at of i === 0 ? [cx, cx + w] : [cx]) shape(g, BRASS, [[at - 11, y + h / 2], [at, y + h / 2 - 11], [at + 11, y + h / 2], [at, y + h / 2 + 11]]);
  });
  g.restore();
}
function frieze(g: Canvas2D): void {
  const [x, y, w, h] = FRIEZE_PART, step = w / 22;
  box(g, CRIMSON, x - 4, y, w + 4, h);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  for (let i = 0; i <= 22; i++) {
    const cx = x + i * step;
    shape(g, i % 2 ? BRASS : IVORY, [[cx - 15, y + h / 2], [cx, y + 11], [cx + 15, y + h / 2], [cx, y + h - 11]]);
    shape(g, CRIMSON, [[cx - 8, y + h / 2], [cx, y + 21], [cx + 8, y + h / 2], [cx, y + h - 21]]);
    disc(g, BRASS, cx + step / 2, y + h / 2, 3.5);
  }
  g.restore();
}

/** Draws everything. */
export function paintPosters(g: Canvas2D): void {
  g.fillStyle = '#2a2523';
  g.fillRect(0, 0, ATLAS_W, ATLAS_H);
  POSTERS.forEach(({ paint }, n) => {
    const [x, y, w, h] = partOf(n);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    paint(g);
    // Soft creases, where the sheet was folded before it was pasted on.
    g.fillStyle = blend(g, 0, h / 2 - 5, 0, h / 2 + 5, [[0, 'rgba(0,0,0,0)'], [0.45, 'rgba(0,0,0,.10)'], [0.55, 'rgba(255,255,255,.13)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(0, h / 2 - 5, w, 10);
    g.restore();
  });
  crown(g);
  frieze(g);
}

export interface PosterAtlas {
  readonly texture: Texture;
  /** True when the posters are really drawn, false for the plain stand-in without a canvas. */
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

export function createPosterAtlas(): PosterAtlas {
  const s = surface();
  if (!s) {
    const texture = new DataTexture(new Uint8Array([139, 0, 41, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = MODULE_NAME + '.posters_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintPosters(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = MODULE_NAME + '.posters';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintPosters(s.g);
      texture.needsUpdate = true;
    },
  };
}
