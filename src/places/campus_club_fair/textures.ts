/**
 * One atlas of 2048 x 1024, drawn by the program: banners, posters and counter cloths of the six tents, the prints of the photo club, the
 * screen and the track of the robots, badges, thank-you notes, drum skins and the plain field of the bulbs. The same picture is the
 * emissive map after dark. Without a canvas, as in Node, it is a single plain colour.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { BOOTH_TEXTS } from './booths.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;

/** A part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const bannerPart = (i: number): Part => [(i % 2) * 1024, Math.floor(i / 2) * 170, 1024, 170];
export const posterPart = (i: number): Part => [i * 256, 512, 256, 384];
export const clothPart = (i: number): Part => [1536 + (i % 2) * 256, 512 + Math.floor(i / 2) * 128, 256, 128];
export const PHOTO_COUNT = 6;
export const photoPart = (i: number): Part => [i * 128, 896, 128, 128];
export const SCREEN_PART: Part = [768, 896, 256, 128];
export const TRACK_PART: Part = [1024, 896, 256, 128];
export const BADGE_PART: Part = [1280, 896, 256, 128];
export const NOTES_PART: Part = [1536, 896, 192, 128];
export const DRUM_PART: Part = [1728, 896, 128, 128];
export const KICK_PART: Part = [1856, 896, 128, 128];
/** Well inside the field of the bulbs, so that smaller copies of the picture stay plain here. */
export const BULB_PART: Part = [2008, 936, 16, 48];
const BULB_FIELD: Part = [1984, 896, 64, 128];

/** Corners of a part as texture coordinates, u to the right and v up. The inset keeps its neighbours out. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_W, u1: (x + w - inset) / ATLAS_W, v0: 1 - (y + h - inset) / ATLAS_H, v1: 1 - (y + inset) / ATLAS_H };
}

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; g: Canvas2D };
type P2 = readonly [number, number];

const CRIMSON = '#8b0029';
const INK = '#1a1715';
const PAPER = '#f6f1e7';
const GOLD = '#f0c04a';
/** Fonts of the user interface first, then what common systems have. */
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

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

interface TextLook { readonly font?: string; readonly weight?: number; readonly color?: string; readonly align?: CanvasTextAlign; readonly width?: number }
function write(g: Canvas2D, words: string, x: number, y: number, px: number, look: TextLook = {}): void {
  g.font = (look.weight ?? 700) + ' ' + px + 'px ' + (look.font ?? SANS);
  g.textAlign = look.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = look.color ?? INK;
  g.fillText(words, x, y, look.width ?? 4000);
}
function fill(g: Canvas2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function disc(g: Canvas2D, color: string, x: number, y: number, rx: number, ry = rx, turn = 0): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
}
function shape(g: Canvas2D, color: string, points: readonly P2[]): void {
  g.fillStyle = color;
  g.beginPath();
  points.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath();
  g.fill();
}
function line(g: Canvas2D, color: string, width: number, points: readonly P2[], closed = false): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  points.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  if (closed) g.closePath();
  g.stroke();
}
function ring(g: Canvas2D, color: string, width: number, x: number, y: number, r: number, from = 0, to = Math.PI * 2): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.arc(x, y, r, from, to);
  g.stroke();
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

// ---- one picture for each club, about 100 pixels wide around the origin

type Icon = (g: Canvas2D) => void;
const megaphone: Icon = (g) => {
  shape(g, PAPER, [[-30, -12], [24, -40], [24, 40], [-30, 12]]);
  fill(g, GOLD, -46, -13, 18, 26);
  shape(g, GOLD, [[-22, 12], [-4, 18], [-8, 44], [-24, 40]]);
  for (const a of [-0.5, 0, 0.5]) line(g, GOLD, 6, [[36 * Math.cos(a) + 4, 40 * Math.sin(a)], [54 * Math.cos(a) + 4, 62 * Math.sin(a)]]);
};
const guitar: Icon = (g) => {
  g.save();
  g.rotate(0.7);
  shape(g, '#e2425a', [[-26, 44], [-32, 14], [-16, -4], [-26, -26], [-8, -16], [10, -18], [24, -30], [18, -2], [32, 16], [24, 44], [0, 52]]);
  fill(g, PAPER, -5, -84, 10, 80);
  shape(g, '#e2425a', [[-7, -82], [-12, -104], [10, -108], [7, -82]]);
  fill(g, INK, -13, 6, 26, 7);
  fill(g, INK, -13, 22, 26, 7);
  g.restore();
};
const camera: Icon = (g) => {
  fill(g, INK, -50, -24, 100, 60);
  shape(g, INK, [[-20, -24], [-12, -42], [14, -42], [22, -24]]);
  fill(g, '#b9bec2', -50, -24, 100, 14);
  disc(g, '#b9bec2', 0, 8, 25);
  disc(g, '#20303a', 0, 8, 19);
  disc(g, '#7fc4d0', -5, 3, 7);
  disc(g, '#d8304a', 37, -17, 4.5);
};
const robot: Icon = (g) => {
  line(g, '#c9d4de', 6, [[0, -48], [0, -30]]);
  disc(g, GOLD, 0, -50, 7);
  fill(g, '#e8edf2', -38, -30, 76, 52);
  fill(g, '#132a4d', -29, -20, 58, 28);
  disc(g, '#57d8ff', -13, -6, 8);
  disc(g, '#57d8ff', 13, -6, 8);
  fill(g, '#c9d4de', -48, -16, 10, 24);
  fill(g, '#c9d4de', 38, -16, 10, 24);
  fill(g, '#e8edf2', -24, 26, 48, 22);
};
const hands: Icon = (g) => {
  shape(g, '#e8604a', [[0, 40], [-46, -4], [-40, -32], [-18, -38], [0, -18], [18, -38], [40, -32], [46, -4]]);
  disc(g, '#e8604a', -23, -18, 23);
  disc(g, '#e8604a', 23, -18, 23);
  line(g, PAPER, 7, [[-22, -2], [-4, 14], [24, -14]]);
};
const muffler: Icon = (g) => {
  ring(g, CRIMSON, 24, 0, -14, 28);
  shape(g, CRIMSON, [[2, 4], [28, -4], [44, 48], [18, 54]]);
  shape(g, PAPER, [[12, 24], [36, 17], [39, 27], [15, 34]]);
  for (let i = 0; i < 4; i++) line(g, CRIMSON, 4, [[21 + i * 7, 52 - i * 2], [23 + i * 7, 62 - i * 2]]);
};
const ICONS: readonly Icon[] = [megaphone, guitar, camera, robot, hands, muffler];
function icon(g: Canvas2D, i: number, x: number, y: number, scale: number): void {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  ICONS[i]!(g);
  g.restore();
}

// ---- banners, posters, cloths

interface Look { readonly ground: string; readonly ink: string; readonly accent: string }
const LOOKS: readonly Look[] = [
  { ground: CRIMSON, ink: '#ffffff', accent: GOLD },
  { ground: '#1d1a20', ink: '#ffffff', accent: '#ff5a6e' },
  { ground: '#efe6d2', ink: '#173f45', accent: '#b5452c' },
  { ground: '#16356e', ink: '#ffffff', accent: '#6fe0ff' },
  { ground: '#f8edc4', ink: '#1f5a36', accent: '#d9573f' },
  { ground: '#f3c64f', ink: CRIMSON, accent: CRIMSON },
];

function paintBanner(g: Canvas2D, i: number, w: number, h: number): void {
  const { ground, ink, accent } = LOOKS[i]!;
  const { name, call } = BOOTH_TEXTS[i]!;
  fill(g, ground, 0, 0, w, h);
  fill(g, accent, 0, 0, w, 9);
  fill(g, accent, 0, h - 9, w, 9);
  icon(g, i, 84, h / 2 + 2, 1.05);
  // The name is the larger half, and the whole banner reads as one line. Long names give way to their call.
  const px = name.length > 8 ? 62 : 82;
  g.font = '800 ' + px + 'px ' + SERIF;
  const nameW = Math.min(500, g.measureText(name).width || 400);
  write(g, name, 162, h / 2 + 3, px, { font: SERIF, weight: 800, color: ink, align: 'left', width: 500 });
  const from = 162 + nameW + 46;
  disc(g, accent, from - 23, h / 2 + 2, 8);
  write(g, call, from, h / 2 + 4, 54, { color: ink, align: 'left', width: w - 34 - from });
  // Eyelets.
  for (const x of [18, w - 18]) for (const y of [24, h - 24]) { disc(g, '#8c8c8c', x, y, 6); disc(g, INK, x, y, 3); }
}

function paintPoster(g: Canvas2D, i: number, w: number, h: number): void {
  const { ground, ink, accent } = LOOKS[i]!;
  const { poster, name } = BOOTH_TEXTS[i]!;
  fill(g, ground, 0, 0, w, h);
  fill(g, accent, 0, 0, w, 14);
  icon(g, i, w / 2, 92, 1.12);
  poster.head.forEach((words, k) => { write(g, words, w / 2, 176 + k * 48, 44, { font: SERIF, weight: 800, color: ink, width: w - 24 }); });
  poster.rows.forEach((words, k) => {
    const y = 272 + k * 30;
    disc(g, accent, 30, y, 5);
    write(g, words, 44, y + 1, 22, { weight: 600, color: ink, align: 'left', width: w - 56 });
  });
  fill(g, accent, 0, h - 34, w, 34);
  write(g, name, w / 2, h - 16, 20, { color: ground, width: w - 16 });
}

function paintCloth(g: Canvas2D, i: number, w: number, h: number): void {
  const { ground, ink, accent } = LOOKS[i]!;
  fill(g, ground, 0, 0, w, h);
  for (let k = 0; k < 9; k++) fill(g, k % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.06)', k * 29 + 5, 0, 13, h);
  fill(g, accent, 0, h - 14, w, 6);
  write(g, BOOTH_TEXTS[i]!.cloth, w / 2, h / 2 - 3, 40, { font: SERIF, weight: 800, color: ink, width: w - 28 });
}

// ---- props

/** The same stone steps and the same hall, in six lights: black and white prints with one in colour. */
function paintPhoto(g: Canvas2D, i: number, w: number, h: number): void {
  fill(g, '#fbf9f2', 0, 0, w, h);
  const tone = ([['#d9d9d4', '#7d7d79', '#3d3d3b'], ['#f0c79a', '#a8553c', '#3f2230'], ['#a9aba9', '#5a5c5a', '#222422'], ['#c6c8c6', '#8a8c8a', '#4b4d4b'], ['#33363c', '#6d7178', '#0f1013'], ['#e8e8e4', '#92928c', '#55554f']] as const)[i]!;
  g.save();
  g.beginPath();
  g.rect(9, 9, w - 18, h - 30);
  g.clip();
  fill(g, tone[0], 0, 0, w, h);
  if (i === 0 || i === 1) {
    // Hall with its tower.
    disc(g, i === 1 ? '#ffe6b0' : '#f3f3ef', 98, 30, 10);
    fill(g, tone[1], 14, 52, 100, 40);
    fill(g, tone[1], 50, 24, 28, 60);
    shape(g, tone[2], [[46, 26], [64, 12], [82, 26]]);
    for (let k = 0; k < 7; k++) fill(g, tone[2], 20 + k * 13.5, 62, 6, 14);
    fill(g, tone[2], 58, 68, 12, 24);
    fill(g, tone[2], 0, 92, w, 30);
  } else if (i === 2) {
    for (let k = 0; k < 7; k++) { fill(g, k % 2 ? tone[1] : '#c9cbc9', 26 - k * 3, 34 + k * 11, 76 + k * 6, 11); }
    disc(g, tone[2], 78, 40, 5);
    fill(g, tone[2], 74, 45, 9, 22);
  } else if (i === 3) {
    // A squirrel with raised tail.
    disc(g, tone[2], 56, 76, 17, 21);
    disc(g, tone[2], 45, 52, 12);
    line(g, tone[1], 15, [[72, 88], [88, 70], [82, 46], [92, 34]]);
    fill(g, tone[2], 0, 94, w, 20);
  } else if (i === 4) {
    // Lights of the festival over the heads of the crowd.
    for (const [x, a, b] of [[20, 40, 66], [64, 48, 84], [108, 62, 92]] as const) shape(g, 'rgba(255,255,255,.35)', [[x, 8], [a, 84], [b, 84]]);
    for (let k = 0; k < 9; k++) disc(g, tone[2], 12 + k * 13, 92 + (k % 3) * 4, 9);
  } else {
    // Ginkgo row, with two people and one umbrella.
    for (const [x, r] of [[24, 24], [104, 26], [64, 15]] as const) { fill(g, tone[2], x - 2, 46, 4, 50); disc(g, tone[1], x, 40, r); }
    disc(g, tone[2], 64, 72, 13, 6);
    fill(g, tone[2], 58, 76, 5, 20);
    fill(g, tone[2], 66, 76, 5, 20);
  }
  g.restore();
}

/** What the car sees: distances all around it, its way ahead, and a squirrel. */
function paintScreen(g: Canvas2D, w: number, h: number): void {
  fill(g, '#071426', 0, 0, w, h);
  for (let r = 18; r < 110; r += 18) ring(g, 'rgba(90,210,255,.32)', 1.5, 92, 72, r);
  for (let k = 0; k < 90; k++) {
    const a = k * 0.0698;
    const d = 40 + 14 * Math.sin(a * 3 + 1) + 8 * Math.sin(a * 7);
    disc(g, k % 9 === 0 ? '#ffd66b' : '#57e0ff', 92 + Math.cos(a) * d * 1.35, 72 + Math.sin(a) * d * 0.92, 2);
  }
  line(g, '#6dff9e', 4, [[92, 72], [100, 52], [120, 36], [150, 30]]);
  shape(g, '#ffffff', [[92, 60], [84, 80], [100, 80]]);
  write(g, '자율주행 켜짐', 14, 14, 16, { color: '#6dff9e', align: 'left' });
  fill(g, 'rgba(90,210,255,.16)', 178, 8, 70, 112);
  ['속도 0.8', '장애물 1', '다람쥐 1'].forEach((words, k) => { write(g, words, 213, 28 + k * 26, 15, { color: '#dff7ff', width: 64 }); });
  write(g, 'KU-BOT', 213, 106, 17, { weight: 800, color: '#ffd66b', width: 64 });
}

function paintTrack(g: Canvas2D, w: number, h: number): void {
  fill(g, '#2a2e35', 0, 0, w, h);
  const loop = (inset: number, color: string, width: number, dash: readonly number[]): void => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.setLineDash([...dash]);
    g.beginPath();
    g.ellipse(w / 2, h / 2, w / 2 - inset, h / 2 - inset, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  };
  loop(9, '#f4f4ee', 4, []);
  loop(24, '#f6c343', 3, [12, 9]);
  loop(39, '#f4f4ee', 4, []);
  for (let k = 0; k < 8; k++) fill(g, k % 2 ? '#ffffff' : '#111318', w / 2 - 6 + (k % 2) * 6, 8 + Math.floor(k / 2) * 8, 6, 8);
  write(g, '시험 주행 중', w / 2, h / 2 + 1, 19, { color: '#f4f4ee', width: 96 });
}

function paintBadges(g: Canvas2D, w: number, h: number): void {
  fill(g, '#d8b98a', 0, 0, w, h);
  for (let k = 0; k < 10; k++) {
    const x = 28 + (k % 5) * 50;
    const y = 34 + Math.floor(k / 5) * 60;
    disc(g, 'rgba(60,30,10,.35)', x + 2, y + 3, 20);
    disc(g, k % 3 === 1 ? CRIMSON : k % 3 === 2 ? INK : '#ffffff', x, y, 20);
    if (k % 2 === 0) {
      // A tiger, a little different every time.
      const face = k % 3 === 0 ? '#f2a03a' : '#ffb95a';
      disc(g, face, x - 10, y - 10, 5);
      disc(g, face, x + 10, y - 10, 5);
      disc(g, face, x, y, 13);
      disc(g, '#fff6e2', x, y + 5, 7, 5);
      disc(g, INK, x - 5, y - 2, 2, k % 4 === 0 ? 2 : 0.8);
      disc(g, INK, x + 5, y - 2, 2, k % 4 === 0 ? 2 : 0.8);
      disc(g, INK, x, y + 3, 2.4, 1.6);
      for (const e of [-1, 0, 1]) fill(g, INK, x + e * 4 - 1, y - 13, 2, 5);
    } else {
      write(g, ['고대', '필승', '크림슨', '입실', '안암'][(k - 1) / 2]!, x, y + 1, 15, { weight: 800, color: k % 3 === 0 ? CRIMSON : '#ffffff', width: 34 });
    }
  }
}

function paintNotes(g: Canvas2D, w: number, h: number): void {
  const papers = ['#ffe27a', '#cfe8c2', '#f7c3c8', '#bfe3f2', '#ffffff', '#ffd3a1'];
  ['고마워요', '또 오세요', '힘내요', '덕분에요', '최고!', '잘 먹을게요'].forEach((words, k) => {
    const x = (k % 3) * 64;
    const y = Math.floor(k / 3) * 64;
    fill(g, papers[k]!, x, y, 64, 64);
    fill(g, 'rgba(0,0,0,.08)', x, y + 60, 64, 4);
    write(g, words, x + 32, y + 26, 15, { width: 56 });
    disc(g, '#e8604a', x + 32, y + 46, 5);
  });
  fill(g, 'rgba(0,0,0,0)', 0, 0, w, h);
}

function paintSkin(g: Canvas2D, words: string, ground: string, ink: string, w: number, h: number): void {
  fill(g, ground, 0, 0, w, h);
  ring(g, ink, 5, w / 2, h / 2, w / 2 - 12);
  write(g, words, w / 2, h / 2 + 3, words.length > 2 ? 30 : 48, { font: SERIF, weight: 800, color: ink, width: w - 34 });
}

/** Draws the whole atlas. */
export function paintFairAtlas(g: Canvas2D): void {
  fill(g, PAPER, 0, 0, ATLAS_W, ATLAS_H);
  for (let i = 0; i < BOOTH_TEXTS.length; i++) {
    inPart(g, bannerPart(i), (w, h) => { paintBanner(g, i, w, h); });
    inPart(g, posterPart(i), (w, h) => { paintPoster(g, i, w, h); });
    inPart(g, clothPart(i), (w, h) => { paintCloth(g, i, w, h); });
  }
  for (let i = 0; i < PHOTO_COUNT; i++) inPart(g, photoPart(i), (w, h) => { paintPhoto(g, i, w, h); });
  inPart(g, SCREEN_PART, (w, h) => { paintScreen(g, w, h); });
  inPart(g, TRACK_PART, (w, h) => { paintTrack(g, w, h); });
  inPart(g, BADGE_PART, (w, h) => { paintBadges(g, w, h); });
  inPart(g, NOTES_PART, (w, h) => { paintNotes(g, w, h); });
  inPart(g, DRUM_PART, (w, h) => { paintSkin(g, '응원', '#f4e8cc', CRIMSON, w, h); });
  inPart(g, KICK_PART, (w, h) => { paintSkin(g, 'CRIMSON', '#f2efe8', INK, w, h); });
  inPart(g, BULB_FIELD, (w, h) => { fill(g, '#fff4dc', 0, 0, w, h); });
}

export interface FairAtlas {
  readonly texture: Texture;
  /** True when the banners are really drawn, false for the plain stand-in. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}

export function createFairAtlas(): FairAtlas {
  const s = surface(ATLAS_W, ATLAS_H);
  if (!s) {
    const texture = new DataTexture(new Uint8Array([246, 241, 231, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = 'campus_club_fair.atlas_plain';
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false, repaint() {} };
  }
  paintFairAtlas(s.g);
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = 'campus_club_fair.atlas';
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    painted: true,
    repaint() {
      paintFairAtlas(s.g);
      texture.needsUpdate = true;
    },
  };
}
