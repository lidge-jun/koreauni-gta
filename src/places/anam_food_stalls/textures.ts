/**
 * Pictures of 'anam_food_stalls', drawn by the program:
 *   1. an atlas of 2048 x 1024 with the name signs, menu boards, cloths, drapes and bulbs of all five stalls;
 *   2. the light of the same parts after dark, half that size with the same layout, used as emissive map.
 * Without a canvas, as in Node, both are a single plain colour.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';

export const ATLAS_W = 2048;
export const ATLAS_H = 1024;
export const GLOW_W = 1024;
export const GLOW_H = 512;

/** A part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];
export const signPart = (i: number): Part => [0, i * 144, 1024, 144];
export const menuPart = (i: number): Part => [i * 204, 720, 204, 304];
export const clothPart = (i: number): Part => [1024 + (i % 2) * 512, Math.floor(i / 2) * 256, 512, 256];
export const TENT_DRAPE: Part = [1024, 768, 512, 256];
/** Only the row of dishes, for the low skirt of the counter. */
export const TENT_SKIRT: Part = [1024, 794, 512, 148];
export const BUNSIK_DRAPE: Part = [1536, 768, 512, 256];
export const NOTE_PART: Part = [1664, 512, 384, 128];
export const OPEN_PART: Part = [1664, 640, 384, 128];
const BULB_FIELD: Part = [1536, 512, 128, 256];
/** Well inside the field of the bulbs, so that smaller copies of the picture stay plain here. */
export const BULB_PART: Part = [1568, 576, 64, 128];

/** Corners of a part as texture coordinates, u to the right and v up. The inset keeps its neighbours out. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_W, u1: (x + w - inset) / ATLAS_W, v0: 1 - (y + h - inset) / ATLAS_H, v1: 1 - (y + inset) / ATLAS_H };
}

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; g: Canvas2D };

const CRIMSON = '#8b0029';
const INK = '#1a1715';
const PAPER = '#f6f1e7';
const ORANGE = '#e8641b';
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

interface TextLook { readonly font?: string; readonly weight?: number; readonly color?: string; readonly align?: CanvasTextAlign; readonly width?: number; readonly edge?: string }
function write(g: Canvas2D, text: string, x: number, y: number, px: number, look: TextLook = {}): void {
  g.font = (look.weight ?? 700) + ' ' + px + 'px ' + (look.font ?? SANS);
  g.textAlign = look.align ?? 'left';
  g.textBaseline = 'middle';
  if (look.edge) {
    g.strokeStyle = look.edge;
    g.lineWidth = px * 0.16;
    g.lineJoin = 'round';
    g.strokeText(text, x, y, look.width ?? 4000);
  }
  g.fillStyle = look.color ?? INK;
  g.fillText(text, x, y, look.width ?? 4000);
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
function shape(g: Canvas2D, color: string, points: readonly (readonly [number, number])[]): void {
  g.fillStyle = color;
  g.beginPath();
  points.forEach(([x, y], i) => { if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath();
  g.fill();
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

// ---- small pictures for signs and menus, about 100 pixels wide

type Icon = (g: Canvas2D) => void;
const toastIcon: Icon = (g) => {
  shape(g, '#b86a2a', [[-46, -30], [40, -38], [48, 30], [-40, 40]]);
  shape(g, '#f2c57a', [[-38, -23], [33, -30], [40, 23], [-33, 32]]);
  disc(g, '#ffd23c', -6, 2, 21, 17, 0.3);
  shape(g, '#7fae45', [[-34, 26], [36, 18], [40, 26], [-32, 35]]);
};
const fishIcon: Icon = (g) => {
  disc(g, '#b36a22', -6, 0, 42, 25);
  shape(g, '#b36a22', [[28, 0], [56, -25], [50, 0], [56, 25]]);
  disc(g, '#e6a94b', -8, -2, 35, 19);
  disc(g, INK, -30, -5, 4.5);
  g.strokeStyle = '#a45a18';
  g.lineWidth = 4;
  for (const x of [-12, 4, 20]) {
    g.beginPath();
    g.arc(x - 9, 0, 14, -0.9, 0.9);
    g.stroke();
  }
};
const noodleIcon: Icon = (g) => {
  disc(g, '#f3f0e6', 0, -8, 48, 14);
  disc(g, '#d9912e', 0, -7, 42, 10);
  g.strokeStyle = '#ffe9a8';
  g.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(-32 + i * 8, -8);
    g.bezierCurveTo(-14 + i * 6, -18, 2 + i * 4, 4, 22 + i * 4, -9);
    g.stroke();
  }
  shape(g, '#b3202a', [[-48, -6], [48, -6], [30, 34], [-30, 34]]);
  shape(g, '#c98b4a', [[14, -14], [44, -46], [49, -42], [21, -11]]);
};
const riceCakeIcon: Icon = (g) => {
  disc(g, '#f3f0e6', 0, 12, 50, 26);
  disc(g, '#c8261b', 0, 8, 43, 20);
  g.lineCap = 'round';
  g.lineWidth = 13;
  g.strokeStyle = '#f07a4a';
  for (const [x, y, t] of [[-20, 6, 0.4], [4, 0, -0.3], [22, 12, 0.7], [-4, 17, 0.1]] as const) {
    g.beginPath();
    g.moveTo(x - 12 * Math.cos(t), y - 12 * Math.sin(t));
    g.lineTo(x + 12 * Math.cos(t), y + 12 * Math.sin(t));
    g.stroke();
  }
};
const cupIcon: Icon = (g) => {
  shape(g, '#f6f1e7', [[-32, -10], [32, -10], [23, 42], [-23, 42]]);
  shape(g, CRIMSON, [[-29, 8], [29, 8], [26, 24], [-26, 24]]);
  disc(g, '#ffffff', 0, -11, 33, 13);
  for (const x of [-18, -2, 14]) shape(g, '#e08a80', [[x - 7, -22], [x + 8, -24], [x + 9, -10], [x - 6, -8]]);
  disc(g, '#ffc22e', 4, -10, 9, 6);
};
const ICONS: readonly Icon[] = [toastIcon, fishIcon, noodleIcon, riceCakeIcon, cupIcon];
function icon(g: Canvas2D, i: number, x: number, y: number, scale: number): void {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  ICONS[i]!(g);
  g.restore();
}

// ---- signs and menus

interface SignLook { readonly text: string; readonly side: string; readonly small: string; readonly ground: string; readonly ink: string; readonly accent: string }
const SIGNS: readonly SignLook[] = [
  { text: '고대토스트', side: '즉석', small: '정문 앞 원조', ground: CRIMSON, ink: '#ffffff', accent: '#ffd98a' },
  { text: '붕어빵·호떡', side: '팥·슈크림', small: '참살이길', ground: '#f6c343', ink: '#5a2408', accent: '#b3202a' },
  { text: '안암 포장마차', side: '어묵·우동', small: '밤샘 영업', ground: '#fff3df', ink: '#c23a0c', accent: '#1a1715' },
  { text: '고시촌 분식', side: '떡볶이·어묵', small: '법후 명물', ground: '#c8261b', ink: '#fff6dc', accent: '#ffe27a' },
  { text: '애기능 컵밥', side: '스팸마요', small: '새벽 2시까지', ground: '#15213f', ink: '#ffe9b0', accent: '#8fd0ff' },
];
function paintSign(g: Canvas2D, i: number, w: number, h: number): void {
  const q = SIGNS[i]!;
  fill(g, q.ground, 0, 0, w, h);
  fill(g, q.accent, 0, 0, w, 7);
  fill(g, q.accent, 0, h - 7, w, 7);
  icon(g, i, 92, h / 2, 1.08);
  write(g, q.text, 450, h / 2 + 3, 104, { font: SERIF, weight: 800, color: q.ink, align: 'center', width: 520 });
  fill(g, q.accent, 734, 26, 4, h - 52);
  write(g, q.side, 876, 52, 50, { weight: 800, color: q.accent, align: 'center', width: 250 });
  write(g, q.small, 876, 103, 32, { color: q.ink, align: 'center', width: 250 });
}

interface MenuLook { readonly head: string; readonly rows: readonly (readonly [string, string])[]; readonly foot: string; readonly ground: string; readonly ink: string; readonly band: string }
/** The first row of every board is what E buys. */
const MENUS: readonly MenuLook[] = [
  { head: '토스트', rows: [['고대토스트', '3,500'], ['햄치즈', '4,000'], ['우유', '1,500']], foot: '설탕 빼 드려요', ground: PAPER, ink: INK, band: CRIMSON },
  { head: '붕어빵', rows: [['붕어빵 3개', '2,000'], ['씨앗호떡', '1,500'], ['슈붕 3개', '2,500']], foot: '식기 전에 드세요', ground: '#fff4cf', ink: '#4a2408', band: '#b3202a' },
  { head: '안주·국수', rows: [['어묵·가락우동', '4,500'], ['어묵 한 꼬치', '1,000'], ['계란말이', '7,000']], foot: '국물은 무한 리필', ground: '#fff3df', ink: INK, band: ORANGE },
  { head: '분식', rows: [['떡볶이·어묵', '3,000'], ['모둠튀김', '4,000'], ['순대', '4,000']], foot: '합격 떡 있습니다', ground: '#ffffff', ink: INK, band: '#c8261b' },
  { head: '컵밥', rows: [['스팸마요 컵밥', '4,000'], ['불닭 컵밥', '4,500'], ['김치참치', '4,000']], foot: '밤샘조 곱빼기 무료', ground: '#1d2a4d', ink: '#fff4d6', band: '#d9912e' },
];
function paintMenu(g: Canvas2D, i: number, w: number, h: number): void {
  const q = MENUS[i]!;
  fill(g, q.ground, 0, 0, w, h);
  fill(g, q.band, 0, 0, w, 58);
  write(g, q.head, w / 2, 31, 37, { font: SERIF, weight: 800, color: '#ffffff', align: 'center', width: w - 24 });
  icon(g, i, w / 2, 98, 0.66);
  q.rows.forEach(([name, price], k) => {
    const y = 152 + k * 41;
    if (k === 0) {
      g.globalAlpha = 0.22;
      fill(g, q.band, 5, y - 20, w - 10, 40);
      g.globalAlpha = 1;
    }
    write(g, name, 10, y, 23, { color: q.ink, width: 112 });
    write(g, price, w - 10, y, 24, { weight: 800, color: q.ink, align: 'right', width: 60 });
  });
  write(g, q.foot, w / 2, h - 23, 20, { weight: 500, color: q.ink, align: 'center', width: w - 20 });
}

// ---- cloth

/** Same folds in every run. */
function folds(g: Canvas2D, w: number, h: number, n: number, strength: number): void {
  for (let i = 0; i < n; i++) {
    const a = Math.sin(i * 12.9898) * 43758.5453;
    const r = a - Math.floor(a);
    const x = ((i + 0.2 + r * 0.6) / n) * w;
    g.strokeStyle = i % 2 ? 'rgba(255,255,255,' + strength + ')' : 'rgba(40,10,0,' + strength + ')';
    g.lineWidth = 2 + r * 5;
    g.beginPath();
    g.moveTo(x, 0);
    g.quadraticCurveTo(x + (r - 0.5) * 46, h / 2, x + (r - 0.5) * 12, h);
    g.stroke();
  }
}
function stripes(g: Canvas2D, colors: readonly string[], n: number, w: number, h: number): void {
  for (let i = 0; i < n; i++) fill(g, colors[i % colors.length]!, Math.floor((i * w) / n), 0, Math.ceil(w / n) + 1, h);
}
const CLOTHS: readonly ((g: Canvas2D, w: number, h: number) => void)[] = [
  (g, w, h) => { stripes(g, [CRIMSON, '#f4e9d4'], 14, w, h); folds(g, w, h, 9, 0.07); },
  (g, w, h) => {
    fill(g, '#f2a52b', 0, 0, w, h);
    fill(g, '#d9531e', 0, h - 40, w, 40);
    fill(g, '#fff0c4', 0, h - 47, w, 7);
    folds(g, w, h, 14, 0.09);
  },
  (g, w, h) => {
    fill(g, ORANGE, 0, 0, w, h);
    folds(g, w, h, 24, 0.12);
    // Welded seams of the vinyl.
    for (const x of [w / 3, (2 * w) / 3]) fill(g, 'rgba(120,36,0,.4)', x - 1.5, 0, 3, h);
  },
  // The tarpaulin of every building site and market: blue, white, red.
  (g, w, h) => { stripes(g, ['#1f4fa3', '#f5f3ec', '#cc2a2a', '#f5f3ec'], 16, w, h); folds(g, w, h, 11, 0.08); },
  (g, w, h) => {
    fill(g, '#1b2a52', 0, 0, w, h);
    folds(g, w, h, 10, 0.07);
    for (let i = 0; i < 26; i++) {
      const a = Math.sin(i * 78.233) * 9631.7;
      disc(g, '#f6e3a8', ((i * 0.618) % 1) * w, (a - Math.floor(a)) * h, i % 5 ? 2.6 : 4.4);
    }
    disc(g, '#ffd98a', w * 0.82, h * 0.34, 26);
    disc(g, '#1b2a52', w * 0.82 - 11, h * 0.34 - 6, 23);
  },
];

function paintTentDrape(g: Canvas2D, w: number, h: number): void {
  CLOTHS[2]!(g, w, h);
  ['우동', '어묵', '국수', '안주'].forEach((word, i) => {
    write(g, word, 64 + i * 128, 100, 56, { font: SERIF, weight: 800, color: '#fff6e0', align: 'center', edge: '#7a2404', width: 112 });
  });
  write(g, '추우면 들어오세요', w / 2, 196, 40, { weight: 800, color: '#fff6e0', align: 'center', edge: '#7a2404', width: 420 });
}
function paintBunsikDrape(g: Canvas2D, w: number, h: number): void {
  fill(g, '#f8f4e8', 0, 0, w, h);
  fill(g, '#c8261b', 0, 0, w, 26);
  fill(g, '#c8261b', 0, h - 26, w, 26);
  icon(g, 3, 84, 128, 1.15);
  write(g, '떡볶이 어묵 순대', 318, 96, 60, { font: SERIF, weight: 800, color: '#b3202a', align: 'center', width: 350 });
  write(g, '법전 들고 오면 어묵 하나 더', 318, 168, 30, { color: INK, align: 'center', width: 350 });
}

/** Draws the whole atlas. */
export function paintAtlas(g: Canvas2D): void {
  fill(g, PAPER, 0, 0, ATLAS_W, ATLAS_H);
  for (let i = 0; i < SIGNS.length; i++) {
    inPart(g, signPart(i), (w, h) => { paintSign(g, i, w, h); });
    inPart(g, menuPart(i), (w, h) => { paintMenu(g, i, w, h); });
    inPart(g, clothPart(i), (w, h) => { CLOTHS[i]!(g, w, h); });
  }
  inPart(g, TENT_DRAPE, (w, h) => { paintTentDrape(g, w, h); });
  inPart(g, BUNSIK_DRAPE, (w, h) => { paintBunsikDrape(g, w, h); });
  inPart(g, BULB_FIELD, (w, h) => { fill(g, '#fff4da', 0, 0, w, h); });
  inPart(g, NOTE_PART, (w, h) => {
    fill(g, '#fffdf4', 0, 0, w, h);
    write(g, '학생증 보여 주면', w / 2, 40, 36, { align: 'center', width: w - 30 });
    write(g, '마음만 할인', w / 2, 88, 44, { weight: 800, color: CRIMSON, align: 'center', width: w - 30 });
  });
  inPart(g, OPEN_PART, (w, h) => {
    fill(g, '#c8261b', 0, 0, w, h);
    write(g, '영업중', w / 2, h / 2 + 3, 84, { font: SERIF, weight: 800, color: '#fff6dc', align: 'center', width: w - 30 });
  });
}

/** Lamps hang below the ridge, so cloth glows most in its middle and hardly at the hem. */
function clothLight(g: Canvas2D, [x, y, w, h]: Part, middle: number, rim: number): void {
  const grey = (v: number): string => { const c = Math.round(255 * v); return 'rgb(' + c + ',' + c + ',' + c + ')'; };
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const light = g.createRadialGradient(x + w / 2, y + h * 0.46, 10, x + w / 2, y + h * 0.46, w * 0.6);
  light.addColorStop(0, grey(middle));
  light.addColorStop(0.55, grey((middle + rim) / 2));
  light.addColorStop(1, grey(rim));
  g.fillStyle = light;
  g.fillRect(x, y, w, h);
  g.restore();
}

/** What shines after dark: the atlas in its own colours, darker where less light arrives. The scale of g is that of the atlas. */
export function paintGlow(g: Canvas2D, atlas: CanvasImageSource): void {
  g.globalCompositeOperation = 'source-over';
  g.drawImage(atlas, 0, 0, ATLAS_W, ATLAS_H);
  g.globalCompositeOperation = 'multiply';
  for (let i = 0; i < SIGNS.length; i++) {
    clothLight(g, clothPart(i), i === 2 ? 0.95 : 0.66, i === 2 ? 0.42 : 0.2);
    const [x, y, w, h] = menuPart(i);
    fill(g, '#d2d2d2', x, y, w, h);
  }
  clothLight(g, TENT_DRAPE, 0.95, 0.5);
  clothLight(g, BUNSIK_DRAPE, 0.5, 0.2);
  fill(g, '#8c8c8c', ...NOTE_PART);
  g.globalCompositeOperation = 'source-over';
}

export interface StallAtlas {
  readonly map: Texture;
  readonly glow: Texture;
  /** True when the pictures are really drawn, false for the plain stand-ins. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}

function plain(name: string, r: number, g: number, b: number): Texture {
  const texture = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  texture.name = 'anam_food_stalls.' + name + '_plain';
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
function pictureOf(s: Surface, name: string): Texture {
  const texture = new CanvasTexture(s.canvas as HTMLCanvasElement);
  texture.name = 'anam_food_stalls.' + name;
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function createStallAtlas(): StallAtlas {
  const art = surface(ATLAS_W, ATLAS_H);
  const light = art && surface(GLOW_W, GLOW_H);
  if (!art || !light) return { map: plain('atlas', 232, 140, 70), glow: plain('glow', 200, 110, 50), painted: false, repaint() {} };
  light.g.scale(GLOW_W / ATLAS_W, GLOW_H / ATLAS_H);
  const paint = (): void => {
    paintAtlas(art.g);
    paintGlow(light.g, art.canvas);
  };
  paint();
  const map = pictureOf(art, 'atlas');
  const glow = pictureOf(light, 'glow');
  return {
    map,
    glow,
    painted: true,
    repaint() {
      paint();
      map.needsUpdate = true;
      glow.needsUpdate = true;
    },
  };
}
