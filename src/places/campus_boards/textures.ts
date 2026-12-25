/**
 * Pictures of 'campus_boards', drawn by the program:
 *   1. a 2048 x 1024 atlas of 4 x 2 cells. A cell of 512 px holds one poster (384 x 512), the name sign of its board
 *      (512 x 64, turned upright), four small notes (64 x 96 each) and a white patch for the lamp;
 *   2. a tile of cork;
 *   3. the light that the lamp below the roof throws on the board, used as emissive map.
 * Without a canvas, as in Node, the atlas is a single plain colour.
 */
import {
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { NOTICES } from './notices.ts';
import { BOARD_SITES } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 2;
export const CELL_PX = 512;
export const POSTER_W = 384;
export const POSTER_H = 512;

/** Parts of a cell in pixels from its top left corner. */
export type CellPart = readonly [x: number, y: number, w: number, h: number];
export const POSTER_PART: CellPart = [0, 0, POSTER_W, POSTER_H];
/** Lettering runs upwards, so its left end is at the bottom. */
export const SIGN_PART: CellPart = [384, 0, 64, 512];
export const NOTE_COUNT = 4;
export const notePart = (n: number): CellPart => [448, (n % NOTE_COUNT) * 96, 64, 96];
/** Well inside the white patch, so that smaller copies of the picture stay white here. */
export const LAMP_PART: CellPart = [464, 416, 32, 64];

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; g: Canvas2D };

const CRIMSON = '#8b0029';
const INK = '#1a1715';
const PAPER = '#f6f1e7';
/** Fonts of the user interface first, then what common systems have. */
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

function surface(width: number, height: number): Surface | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}

interface TextLook {
  readonly font?: string;
  readonly weight?: number;
  readonly color?: string;
  readonly align?: CanvasTextAlign;
  readonly width?: number;
}
function write(g: Canvas2D, text: string, x: number, y: number, px: number, look: TextLook = {}): void {
  g.font = (look.weight ?? 600) + ' ' + px + 'px ' + (look.font ?? SANS);
  g.fillStyle = look.color ?? INK;
  g.textAlign = look.align ?? 'left';
  g.textBaseline = 'middle';
  if (look.width === undefined) g.fillText(text, x, y);
  else g.fillText(text, x, y, look.width);
}
function fill(g: Canvas2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function shape(g: Canvas2D, color: string, points: readonly (readonly [number, number])[]): void {
  g.fillStyle = color;
  g.beginPath();
  points.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath();
  g.fill();
}
function disc(g: Canvas2D, color: string, x: number, y: number, rx: number, ry = rx, turn = 0): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
}
const mid = POSTER_W / 2;

// ---- the eight posters, each 384 x 512

/** 4.18 구국대장정: a mountain ridge and the way from the campus to the cemetery at its foot. */
function march(g: Canvas2D): void {
  fill(g, '#efe7d6', 0, 0, POSTER_W, POSTER_H);
  shape(g, '#c9bfae', [[0, 330], [70, 262], [120, 292], [196, 206], [262, 282], [312, 244], [384, 316], [384, 420], [0, 420]]);
  shape(g, CRIMSON, [[0, 392], [92, 330], [168, 372], [262, 304], [384, 384], [384, 512], [0, 512]]);
  write(g, '4.18', mid, 92, 132, { font: SERIF, weight: 800, color: CRIMSON, align: 'center', width: 340 });
  write(g, '구국대장정', mid, 182, 58, { font: SERIF, weight: 800, align: 'center', width: 330 });
  g.strokeStyle = PAPER;
  g.lineWidth = 5;
  g.setLineDash([3, 13]);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(52, 452);
  g.bezierCurveTo(110, 408, 220, 394, 322, 372);
  g.stroke();
  g.setLineDash([]);
  disc(g, PAPER, 52, 452, 9);
  disc(g, '#e7b84b', 330, 370, 11);
  write(g, '안암', 52, 480, 21, { color: PAPER, align: 'center' });
  write(g, '국립4·19민주묘지', 368, 416, 21, { color: PAPER, align: 'right' });
  write(g, '마지막 조가 올 때까지 기다립니다', 368, 486, 17, { weight: 400, color: PAPER, align: 'right', width: 280 });
}

/** 시험기간 열람실 매너: a sober notice with five rules. */
function manners(g: Canvas2D): void {
  fill(g, '#fbfaf5', 0, 0, POSTER_W, POSTER_H);
  fill(g, INK, 0, 0, POSTER_W, 128);
  write(g, '시험기간', 24, 40, 34, { color: '#fbfaf5' });
  write(g, '열람실 매너', 24, 90, 56, { font: SERIF, weight: 800, color: '#fbfaf5', width: 336 });
  ['가방은 자리를 맡지 못합니다', '형광펜 뚜껑은 한 번에', '한숨은 휴게실에서', '알람은 본인만 깨우기', '우는 분께는 휴지를'].forEach((line, i) => {
    const y = 172 + i * 58;
    disc(g, CRIMSON, 42, y, 19);
    write(g, String(i + 1), 42, y + 1, 24, { color: '#ffffff', align: 'center' });
    write(g, line, 76, y, 26, { width: 286 });
    fill(g, 'rgba(26,23,21,.18)', 24, y + 28, 336, 1.5);
  });
  write(g, '중앙광장 열람실 지킴이', 360, 482, 20, { weight: 400, align: 'right' });
}

/** 다람쥐 먹이 금지: a squirrel that would like some all the same. */
function squirrel(g: Canvas2D): void {
  fill(g, '#dfe8cf', 0, 0, POSTER_W, POSTER_H);
  fill(g, '#3f6b3a', 0, 0, POSTER_W, 106);
  write(g, '다람쥐 먹이 금지', mid, 54, 47, { font: SERIF, weight: 800, color: '#fdfbf2', align: 'center', width: 350 });
  disc(g, '#b9cda0', mid, 262, 134);
  // tail, body, head, ear, paw, acorn
  g.strokeStyle = '#9a5528';
  g.lineWidth = 48;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(246, 338);
  g.bezierCurveTo(330, 316, 300, 200, 246, 214);
  g.stroke();
  g.strokeStyle = '#d99a5b';
  g.lineWidth = 12;
  g.stroke();
  disc(g, '#b8682f', 200, 304, 50, 64, 0.16);
  disc(g, '#f0d9b5', 184, 312, 27, 45, 0.12);
  disc(g, '#b8682f', 168, 218, 42, 36);
  disc(g, '#9a5528', 188, 183, 12, 18, 0.3);
  disc(g, '#f0d9b5', 148, 230, 19, 14);
  disc(g, INK, 160, 212, 6.5);
  disc(g, '#ffffff', 158, 210, 2);
  disc(g, INK, 131, 224, 5);
  disc(g, '#9a5528', 152, 282, 24, 10, -0.5);
  disc(g, '#c98b3a', 126, 276, 15, 19);
  disc(g, '#6d4320', 126, 262, 17, 9);
  g.strokeStyle = '#c2182f';
  g.lineWidth = 15;
  g.beginPath();
  g.arc(mid, 262, 134, 0, Math.PI * 2);
  g.moveTo(mid - 95, 262 - 95);
  g.lineTo(mid + 95, 262 + 95);
  g.stroke();
  write(g, '방금 먹었습니다', mid, 434, 33, { align: 'center' });
  write(g, '도토리는 그분들의 장학금', mid, 474, 22, { weight: 400, align: 'center' });
}

/** 입실렌티: beams of a stage over the heads of the crowd. */
function festival(g: Canvas2D): void {
  const sky = g.createLinearGradient(0, 0, 0, POSTER_H);
  sky.addColorStop(0, '#2b0211');
  sky.addColorStop(0.62, '#a00230');
  sky.addColorStop(1, '#e0492f');
  g.fillStyle = sky;
  g.fillRect(0, 0, POSTER_W, POSTER_H);
  for (const [x, a, b] of [[40, 40, 150], [150, 120, 190], [234, 210, 290], [344, 250, 360]] as const) {
    shape(g, 'rgba(255,214,138,.17)', [[x, 402], [a - 40, 0], [b, 0]]);
  }
  write(g, '입실렌티', mid, 146, 92, { font: SERIF, weight: 800, color: '#ffe3a3', align: 'center', width: 352 });
  write(g, '지·야의 함성', mid, 218, 28, { color: '#ffffff', align: 'center', width: 340 });
  fill(g, '#ffe3a3', 132, 250, 120, 3);
  write(g, '5월, 녹지운동장', mid, 284, 30, { color: '#ffffff', align: 'center' });
  // Heads and raised arms, from the back.
  for (let row = 0; row < 3; row++) {
    const color = ['#5b0720', '#390414', '#17020a'][row]!;
    for (let i = -1; i < 11; i++) {
      const x = i * 40 + (row % 2) * 20 + 8;
      const y = 408 + row * 34 + ((i * 7 + row * 5) % 4) * 4;
      disc(g, color, x, y, 15, 17);
      fill(g, color, x - 21, y + 13, 42, 120);
      if ((i + row) % 3 === 0) shape(g, color, [[x + 10, y + 26], [x + 25, y - 36], [x + 34, y - 33], [x + 24, y + 30]]);
    }
  }
}

/** 관현악단·밴드부 신입 모집: strings on the left, amplifiers on the right. */
function music(g: Canvas2D): void {
  fill(g, '#f2dfae', 0, 0, mid, POSTER_H);
  fill(g, '#15334f', mid, 0, mid, POSTER_H);
  // violin
  g.save();
  g.translate(98, 330);
  g.rotate(-0.16);
  disc(g, '#8a3d17', 0, 44, 54, 48);
  disc(g, '#8a3d17', 0, -32, 43, 40);
  fill(g, '#8a3d17', -31, -36, 62, 76);
  disc(g, '#f2dfae', -47, 4, 17, 21);
  disc(g, '#f2dfae', 47, 4, 17, 21);
  fill(g, '#2a1a12', -7, -142, 14, 148);
  fill(g, '#2a1a12', -17, 36, 34, 7);
  for (const x of [-4.5, -1.5, 1.5, 4.5]) fill(g, '#f7ecd0', x - 0.6, -138, 1.3, 200);
  g.restore();
  // electric guitar
  g.save();
  g.translate(290, 336);
  g.rotate(0.2);
  shape(g, '#d8304a', [[-46, 70], [-54, 20], [-30, -10], [-44, -46], [-14, -30], [14, -30], [40, -52], [32, -6], [52, 24], [42, 72], [0, 84]]);
  fill(g, '#f3eee2', -8, -164, 16, 158);
  shape(g, '#d8304a', [[-10, -160], [-18, -200], [14, -206], [10, -160]]);
  fill(g, '#101820', -20, 10, 40, 9);
  fill(g, '#101820', -20, 34, 40, 9);
  for (const x of [-4, 0, 4]) fill(g, '#8fa3b5', x - 0.6, -160, 1.2, 208);
  g.restore();
  fill(g, CRIMSON, 0, 22, POSTER_W, 128);
  write(g, '관현악단·밴드부', mid, 62, 43, { font: SERIF, weight: 800, color: '#ffffff', align: 'center', width: 354 });
  write(g, '신입 모집', mid, 114, 49, { font: SERIF, weight: 800, color: '#ffe3a3', align: 'center', width: 330 });
  write(g, '처음이어도', 98, 468, 26, { align: 'center' });
  write(g, '시끄러워도', 288, 468, 26, { color: '#ffffff', align: 'center' });
}

/** 안암 자취방 구함: written with a marker, with strips to tear off. */
function room(g: Canvas2D): void {
  fill(g, '#fffdf4', 0, 0, POSTER_W, POSTER_H);
  for (let y = 40; y < 392; y += 32) fill(g, 'rgba(70,110,170,.22)', 0, y, POSTER_W, 1.5);
  fill(g, 'rgba(200,40,60,.4)', 34, 0, 2, 392);
  write(g, '안암 자취방', mid + 14, 74, 60, { font: SERIF, weight: 800, color: '#1f3f8f', align: 'center', width: 320 });
  write(g, '구함', mid + 14, 146, 74, { font: SERIF, weight: 800, color: '#c2182f', align: 'center' });
  g.strokeStyle = '#c2182f';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(120, 190);
  g.quadraticCurveTo(210, 180, 292, 192);
  g.stroke();
  ['병원까지 뛰어서 4분', '햇빛 없어도 됨', '보증금 적음, 성실함 많음'].forEach((line, i) => {
    write(g, '· ' + line, 50, 234 + i * 48, 28, { color: '#26303f', width: 318 });
  });
  // Eight strips, of which two are left.
  fill(g, '#8d7f69', 0, 394, POSTER_W, 118);
  for (let i = 0; i < 8; i++) {
    const left = i === 2 || i === 6;
    fill(g, '#fffdf4', i * 48 + 1, 394, 46, left ? 118 : 7 + (i * 5) % 9);
    if (!left) continue;
    g.save();
    g.translate(i * 48 + 24, 453);
    g.rotate(-Math.PI / 2);
    write(g, '자취방 구함', 0, -9, 17, { align: 'center' });
    write(g, '새벽에 답장', 0, 11, 14, { weight: 400, align: 'center' });
    g.restore();
  }
}

/** 법후 고시식당 식단표: five days in a table. */
function menu(g: Canvas2D): void {
  fill(g, '#fdf3dc', 0, 0, POSTER_W, POSTER_H);
  fill(g, '#c4531c', 0, 0, POSTER_W, 116);
  write(g, '법후 고시식당', mid, 36, 32, { color: '#fff3d6', align: 'center' });
  write(g, '식단표', mid, 82, 52, { font: SERIF, weight: 800, color: '#ffffff', align: 'center' });
  const days: readonly (readonly [string, string, string])[] = [
    ['월', '제육볶음', '콩나물국'], ['화', '순두부찌개', '계란말이'], ['수', '왕돈가스', '줄 있음'], ['목', '카레', '질문 금지'], ['금', '잔치국수', '고명 두 배'],
  ];
  days.forEach(([day, dish, side], i) => {
    const y = 128 + i * 64;
    fill(g, i % 2 ? '#f8e4bd' : '#fff9ea', 18, y, 348, 60);
    fill(g, '#7d3512', 18, y, 56, 60);
    write(g, day, 46, y + 31, 30, { color: '#ffffff', align: 'center' });
    write(g, dish, 88, y + 31, 31, { width: 164 });
    write(g, side, 356, y + 32, 21, { weight: 400, align: 'right', color: '#6b4a34' });
  });
  write(g, '밥과 국은 더 드립니다', mid, 478, 26, { align: 'center', color: '#7d3512' });
}

/** 참살이 야식 동아리: a bowl of noodles under the moon. */
function nightSnack(g: Canvas2D): void {
  fill(g, '#161a2e', 0, 0, POSTER_W, POSTER_H);
  disc(g, '#ffd766', 304, 92, 46);
  disc(g, '#161a2e', 284, 82, 40);
  for (const [x, y] of [[40, 40], [98, 78], [180, 34], [232, 62], [350, 190], [28, 206]] as const) disc(g, '#ffffff', x, y, 2.6);
  write(g, '참살이', 30, 136, 44, { font: SERIF, weight: 800, color: '#ffffff' });
  write(g, '야식 동아리', 30, 194, 60, { font: SERIF, weight: 800, color: '#ffd766', width: 324 });
  // steam, noodles, bowl, egg, sticks
  g.strokeStyle = 'rgba(255,255,255,.42)';
  g.lineWidth = 7;
  g.lineCap = 'round';
  for (const x of [140, 192, 244]) {
    g.beginPath();
    g.moveTo(x, 306);
    g.bezierCurveTo(x - 22, 286, x + 22, 266, x, 240);
    g.stroke();
  }
  disc(g, '#f3f0e6', mid, 336, 132, 30);
  disc(g, '#d9772a', mid, 337, 118, 23);
  g.strokeStyle = '#ffe08a';
  g.lineWidth = 6;
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(100 + i * 12, 334 + (i % 2) * 7);
    g.bezierCurveTo(140 + i * 10, 318, 190 + i * 6, 356, 250 + i * 8, 334);
    g.stroke();
  }
  disc(g, '#ffffff', 236, 332, 25, 11);
  disc(g, '#ffb52e', 236, 331, 11, 6);
  shape(g, '#c2182f', [[60, 340], [324, 340], [282, 416], [102, 416]]);
  fill(g, '#ffd766', 92, 372, 200, 5);
  shape(g, '#c98b4a', [[286, 318], [352, 236], [358, 241], [294, 324]]);
  shape(g, '#c98b4a', [[300, 322], [370, 250], [376, 255], [308, 328]]);
  write(g, '"한입만"은 정말 한입만', mid, 446, 27, { color: '#ffffff', align: 'center', width: 340 });
  write(g, '밤 11시, 의지가 다할 때까지', mid, 482, 20, { weight: 400, color: '#c9cfe6', align: 'center' });
}

const POSTERS: readonly ((g: Canvas2D) => void)[] = [march, manners, squirrel, festival, music, room, menu, nightSnack];

/** Small notes pinned between the posters, four per cell. */
const NOTES: readonly (readonly [paper: string, ...lines: string[]])[] = [
  ['#ffe27a', '우산', '찾아가', '세요'], ['#bfe3f2', '조별', '과제', '구함'], ['#ffffff', '과잠', 'L 교환'], ['#f7c3c8', '밥약', '환영'],
  ['#ffffff', '전공책', '팝니다', '(새것)'], ['#ffe27a', '스터디', '1명', '급구'], ['#cfe8c2', '버찌', '봤어요'], ['#bfe3f2', '필기', '빌려', '주세요'],
  ['#f7c3c8', '합주', '7시'], ['#ffffff', '도토리', '주인', '찾음'], ['#ffe27a', '계란', '한 판', '나눔'], ['#bfe3f2', '자전거', '팔아요'],
  ['#ffffff', '노래', '연습중', '죄송'], ['#cfe8c2', '산책', '모임'], ['#f7c3c8', '충전기', '습득'], ['#ffe27a', '1교시', '깨워', '주세요'],
  ['#bfe3f2', '실험', '참가자'], ['#ffe27a', '기타', '줄 있음'], ['#ffffff', '공강', '탁구'], ['#f7c3c8', '빨래', '널러', '오세요'],
  ['#cfe8c2', '헌혈', '했어요'], ['#ffffff', '의자', '무료'], ['#ffe27a', '이사', '도와줌'], ['#bfe3f2', '간식', '함께'],
  ['#ffffff', '법전', '나눔', '무거움'], ['#f7c3c8', '밥친구', '구함'], ['#ffe27a', '단어장', '분실'], ['#cfe8c2', '산책', '5분만'],
  ['#ffe27a', '막차', '같이', '타요'], ['#ffffff', '라면', '토론회'], ['#bfe3f2', '코노', '파티원'], ['#f7c3c8', '숙취', '상담'],
];

function paintCell(g: Canvas2D, index: number): void {
  g.save();
  g.beginPath();
  g.rect(0, 0, POSTER_W, POSTER_H);
  g.clip();
  POSTERS[index]!(g);
  g.restore();

  // Name sign, turned a quarter to the left.
  const [sx, , sw, sh] = SIGN_PART;
  fill(g, CRIMSON, sx, 0, sw, sh);
  g.save();
  g.translate(sx + sw / 2, sh / 2);
  g.rotate(-Math.PI / 2);
  write(g, BOARD_SITES[index]!.label + ' 게시판', 0, 2, 42, { font: SERIF, weight: 800, color: PAPER, align: 'center', width: 452 });
  g.restore();

  for (let n = 0; n < NOTE_COUNT; n++) {
    const [paper, ...lines] = NOTES[index * NOTE_COUNT + n]!;
    const [x, y, w, h] = notePart(n);
    fill(g, paper, x, y, w, h);
    lines.forEach((line, i) => {
      write(g, line, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * 25, 19, { align: 'center', width: 58 });
    });
  }
  fill(g, '#ffffff', 448, 384, 64, 128);
}

/** Draws the whole atlas. */
export function paintPosterAtlas(g: Canvas2D): void {
  fill(g, PAPER, 0, 0, ATLAS_W, ATLAS_H);
  for (let i = 0; i < NOTICES.length; i++) {
    g.save();
    g.translate((i % ATLAS_COLS) * CELL_PX, Math.floor(i / ATLAS_COLS) * CELL_PX);
    paintCell(g, i);
    g.restore();
  }
}

export interface PosterAtlas {
  readonly texture: Texture;
  /** True when the posters are really drawn, false for the plain stand-in. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}

export function createPosterAtlas(): PosterAtlas {
  const s = surface(ATLAS_W, ATLAS_H);
  if (!s) {
    const texture = new DataTexture(new Uint8Array([246, 241, 231, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = 'campus_boards.posters_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintPosterAtlas(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = 'campus_boards.posters';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintPosterAtlas(s.g);
      texture.needsUpdate = true;
    },
  };
}

/** Same numbers in every run. */
function noise(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pressed cork: grains of several browns that wrap around at the edges. */
export function createCorkTexture(): DataTexture {
  const n = 128;
  const rgb = new Float32Array(n * n * 3);
  for (let i = 0; i < n * n; i++) rgb.set([186, 138, 88], i * 3);
  const rnd = noise(0xc0a7);
  const tones = [[158, 108, 62], [206, 160, 108], [132, 86, 48], [220, 178, 126], [172, 122, 74]] as const;
  for (let k = 0; k < 2600; k++) {
    const cx = rnd() * n;
    const cy = rnd() * n;
    const r = 0.8 + rnd() * rnd() * 3.4;
    const tone = tones[Math.floor(rnd() * tones.length)]!;
    const cover = 0.35 + rnd() * 0.5;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (Math.hypot(x - cx, y - cy) > r) continue;
        const at = (((y % n) + n) % n * n + ((x % n) + n) % n) * 3;
        for (let c = 0; c < 3; c++) rgb[at + c] += (tone[c]! - rgb[at + c]!) * cover;
      }
    }
  }
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) data.set([rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!, 255], i * 4);
  const texture = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  texture.name = 'campus_boards.cork';
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Part of the light map, from below, that lies on the board. The rows above it are the lamp itself. */
export const LIGHT_BOARD_V = 0.9;

/** Light on the board: strong below the lamp, weaker towards the lower edge and both sides. */
export function lampLight(u: number, v: number): number {
  if (v > (1 + LIGHT_BOARD_V) / 2) return 1;
  const up = Math.max(0, Math.min(1, v / LIGHT_BOARD_V));
  const aside = Math.abs(u * 2 - 1);
  return (0.2 + 0.72 * up ** 1.7) * (1 - 0.38 * aside ** 3);
}

export function createLightTexture(): DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const l = Math.round(255 * lampLight((x + 0.5) / n, (y + 0.5) / n));
      data.set([l, l, l, 255], (y * n + x) * 4);
    }
  }
  const texture = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  texture.name = 'campus_boards.lamp_light';
  // The second set of coordinates tells where on the board a point lies.
  texture.channel = 1;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
