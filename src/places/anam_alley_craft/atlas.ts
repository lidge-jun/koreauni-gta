/**
 * One canvas of 1024 x 1024 pixels for the whole module: twelve posters for the A-frames, the warning plates of the power cabinets,
 * the plate of the hydrants and a granite grain. It is drawn at start-up, so the module ships no picture.
 * Without a canvas (node) it falls back to one white pixel.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';

export const ATLAS_SIZE = 1024;
/** Pixels from the top left corner. */
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export type IconName = 'cup' | 'bowl' | 'cutlet' | 'book' | 'printer' | 'beer' | 'burger' | 'gimbap' | 'bread' | 'mic' | 'pennant' | 'house';
export interface Poster {
  readonly id: string;
  /** Largest lettering, one or two lines. */ readonly title: readonly string[];
  /** Line above the title. */ readonly top: string;
  /** Up to three rows below the picture: what it is and what it costs. */ readonly rows: readonly (readonly [string, string])[];
  readonly foot: string;
  readonly back: string; readonly ink: string; readonly accent: string; readonly icon: IconName;
}
/** Invented offers in the manner of a university quarter. No shop is named. */
export const POSTERS: readonly Poster[] = [
  { id: 'americano', top: 'TAKE OUT', title: ['아메리카노', '2,000원'], rows: [['카페라떼', '3,000'], ['바닐라라떼', '3,500']], foot: '학생증 제시 500원 할인', back: '#2f241d', ink: '#fff4df', accent: '#e2a85a', icon: 'cup' },
  { id: 'jeyuk', top: '오늘의 백반', title: ['제육덮밥', '김치찌개'], rows: [['제육덮밥', '7,500'], ['김치찌개', '8,000']], foot: '공깃밥 무한리필', back: '#a8261f', ink: '#fff7e6', accent: '#ffd257', icon: 'bowl' },
  { id: 'donkatsu', top: '바삭하게 튀긴', title: ['돈까스', '우동'], rows: [['등심돈까스', '9,000'], ['돈까스+우동', '10,500']], foot: '곱빼기 +1,000원', back: '#f5e7c8', ink: '#4a2a18', accent: '#c5461f', icon: 'cutlet' },
  { id: 'study', top: '연중무휴', title: ['24시', '스터디카페'], rows: [['2시간', '3,000'], ['종일권', '9,000']], foot: '시험기간 음료 무료', back: '#173f63', ink: '#f3f9ff', accent: '#ffd23c', icon: 'book' },
  { id: 'print', top: '복사 · 제본 · 스캔', title: ['흑백복사', '30원'], rows: [['컬러출력', '200'], ['스프링제본', '2,500']], foot: '과제 · 논문 당일 완성', back: '#ffd92e', ink: '#1b1c1e', accent: '#c81e28', icon: 'printer' },
  { id: 'beer', top: '오늘도 수고했어', title: ['생맥주', '치킨'], rows: [['생맥주 500', '4,000'], ['후라이드', '18,000']], foot: '단체 · 과모임 환영', back: '#1d2a25', ink: '#fdf6e2', accent: '#f4b52e', icon: 'beer' },
  { id: 'burger', top: '매일 굽는 패티', title: ['수제버거', '세트'], rows: [['클래식', '7,900'], ['더블치즈', '9,900']], foot: '감자튀김 · 음료 포함', back: '#e9701e', ink: '#fffaf0', accent: '#ffe27a', icon: 'burger' },
  { id: 'bunsik', top: '든든한 한 끼', title: ['김밥', '떡볶이'], rows: [['야채김밥', '3,500'], ['떡볶이', '4,500']], foot: '포장 됩니다', back: '#f7f3ea', ink: '#212326', accent: '#d9291c', icon: 'gimbap' },
  { id: 'bakery', top: '갓 구운 빵', title: ['안암', '베이커리'], rows: [['소금빵', '2,800'], ['단팥빵', '2,000']], foot: '오전 8시 · 오후 3시', back: '#d9b98c', ink: '#40291a', accent: '#8a3b1c', icon: 'bread' },
  { id: 'karaoke', top: '지하 1층', title: ['코인', '노래방'], rows: [['1곡', '500'], ['7곡', '3,000']], foot: '최신곡 매일 업데이트', back: '#3a1a5e', ink: '#ffffff', accent: '#ff6fc4', icon: 'mic' },
  { id: 'souvenir', top: '입학 · 졸업 선물', title: ['고대', '기념품'], rows: [['응원 머플러', '15,000'], ['호랑이 인형', '19,000']], foot: '과잠 단체주문 상담', back: '#8b1028', ink: '#fff6e8', accent: '#e8c987', icon: 'pennant' },
  { id: 'room', top: '학생 환영', title: ['원룸', '하숙 안내'], rows: [['풀옵션 원룸', '상담'], ['하숙 1인실', '상담']], foot: '친절 상담 · 방문 환영', back: '#e8f0ea', ink: '#1d4b37', accent: '#c4502b', icon: 'house' },
];

/** Posters stand in four columns and three rows. */
export const POSTER_W = 212;
export const POSTER_H = 320;
const COLUMNS = 4;
export const posterCell = (i: number): Rect => ({ x: (i % COLUMNS) * POSTER_W, y: Math.floor(i / COLUMNS) * POSTER_H, w: POSTER_W, h: POSTER_H });
/** What has to be added to the texture coordinates of the first poster to get to another one. */
export const posterShift = (i: number): readonly [u: number, v: number] => {
  const c = posterCell(i);
  return [c.x / ATLAS_SIZE, c.y / ATLAS_SIZE];
};

export const CELLS = {
  warning: { x: 852, y: 0, w: 168, h: 224 },
  plate: { x: 852, y: 228, w: 168, h: 84 },
  hydrant: { x: 852, y: 316, w: 168, h: 168 },
  granite: { x: 852, y: 488, w: 168, h: 168 },
  louvre: { x: 852, y: 660, w: 168, h: 128 },
  white: { x: 852, y: 796, w: 64, h: 64 },
} as const satisfies Record<string, Rect>;

export const WARNING_TEXT = ['위험', '고압전기', '접근금지'] as const;
export const PLATE_TEXT = ['지상배전함', '고장신고 국번없이 123'] as const;
export const HYDRANT_TEXT = ['소화전', '119', '5m 이내 주정차 금지'] as const;

export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", "Malgun Gothic", sans-serif';
const fill = (g: Pen, x: number, y: number, w: number, h: number, colour: string): void => {
  g.fillStyle = colour;
  g.fillRect(x, y, w, h);
};
/** The last argument squeezes lettering that would be wider than the room it has. */
const write = (g: Pen, text: string, x: number, y: number, size: number, colour: string, room: number, weight = 800, align: CanvasTextAlign = 'center'): void => {
  g.font = weight + ' ' + size + 'px ' + FONT;
  g.textAlign = align;
  g.fillStyle = colour;
  g.fillText(text, x, y, room);
};
/** Same row of numbers every time, so that two starts draw the same picture. */
function numbers(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Outline from pairs of numbers, closed and filled. */
function shape(g: Pen, colour: string, points: readonly number[]): void {
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
  g.closePath();
  g.fill();
}
function oval(g: Pen, colour: string, x: number, y: number, rx: number, ry: number, from = 0, to = Math.PI * 2): void {
  g.fillStyle = colour;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, from, to);
  g.fill();
}
function stroke(g: Pen, colour: string, width: number, points: readonly number[]): void {
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
  g.stroke();
}

/** Small picture about 90 wide and 70 high around its middle. */
const ICONS: Readonly<Record<IconName, (g: Pen, x: number, y: number, p: Poster) => void>> = {
  cup(g, x, y, p) {
    shape(g, '#f7f3ea', [x - 22, y - 22, x + 22, y - 22, x + 16, y + 34, x - 16, y + 34]);
    shape(g, p.accent, [x - 20.5, y - 8, x + 20.5, y - 8, x + 17.5, y + 18, x - 17.5, y + 18]);
    fill(g, x - 25, y - 30, 50, 9, '#3b3b3b');
    stroke(g, '#c9352b', 4, [x + 5, y - 30, x + 11, y - 42]);
  },
  bowl(g, x, y) {
    oval(g, '#24201e', x, y - 2, 44, 13);
    oval(g, '#d8431f', x, y - 4, 38, 9);
    for (const [a, b] of [[-20, -6], [2, -8], [20, -4], [-6, -1]] as const) oval(g, a > 0 ? '#f6ead2' : '#4f8a3a', x + a, y + b, 7, 3.4);
    oval(g, '#24201e', x, y, 44, 34, 0, Math.PI);
    for (const a of [-14, 0, 14]) stroke(g, '#fff3da', 3, [x + a, y - 20, x + a + 4, y - 27, x + a, y - 34]);
  },
  cutlet(g, x, y) {
    oval(g, '#ffffff', x, y + 4, 50, 26);
    oval(g, '#b8651f', x - 8, y, 31, 17);
    oval(g, '#d98a35', x - 8, y - 3, 28, 14);
    for (const a of [-24, -12, 0, 12]) stroke(g, '#8f4a14', 2.5, [x + a - 6, y - 13, x + a - 2, y + 9]);
    oval(g, '#6fae48', x + 32, y + 2, 11, 9);
  },
  book(g, x, y, p) {
    shape(g, '#ffffff', [x - 44, y - 16, x - 2, y - 8, x - 2, y + 30, x - 44, y + 22]);
    shape(g, '#e6eef5', [x + 44, y - 16, x + 2, y - 8, x + 2, y + 30, x + 44, y + 22]);
    for (let i = 0; i < 3; i++) {
      stroke(g, '#8aa3b8', 2, [x - 37, y - 6 + i * 9, x - 9, y - 1 + i * 9]);
      stroke(g, '#8aa3b8', 2, [x + 37, y - 6 + i * 9, x + 9, y - 1 + i * 9]);
    }
    oval(g, p.accent, x, y - 26, 13, 13);
    stroke(g, '#173f63', 3, [x, y - 34, x, y - 26, x + 6, y - 23]);
  },
  printer(g, x, y, p) {
    fill(g, x - 24, y - 36, 48, 22, '#ffffff');
    fill(g, x - 42, y - 16, 84, 32, '#2c2f33');
    fill(g, x - 28, y + 6, 56, 28, '#ffffff');
    for (let i = 0; i < 3; i++) fill(g, x - 21, y + 12 + i * 7, i === 2 ? 24 : 42, 3, '#7c8288');
    oval(g, p.accent, x + 32, y - 7, 4, 4);
  },
  beer(g, x, y, p) {
    fill(g, x - 34, y - 14, 36, 46, p.accent);
    stroke(g, '#f7e9c4', 6, [x + 4, y - 4, x + 16, y - 4, x + 16, y + 20, x + 4, y + 20]);
    for (const [a, b, r] of [[-30, -17, 9], [-17, -21, 11], [-3, -17, 9]] as const) oval(g, '#ffffff', x + a, y + b, r, r * 0.85);
    oval(g, '#b5651d', x + 40, y + 2, 14, 18);
    stroke(g, '#f3e6cf', 6, [x + 36, y + 18, x + 30, y + 32]);
  },
  burger(g, x, y) {
    oval(g, '#c9803a', x, y - 8, 42, 26, Math.PI, Math.PI * 2);
    for (const [a, b] of [[-20, -20], [-4, -27], [13, -22], [25, -15]] as const) oval(g, '#fff0cf', x + a, y + b, 3, 2);
    fill(g, x - 44, y - 8, 88, 7, '#69a53a');
    fill(g, x - 41, y - 1, 82, 12, '#5a2e18');
    shape(g, '#ffd23c', [x - 40, y - 1, x + 40, y - 1, x + 22, y + 9, x + 6, y - 1]);
    fill(g, x - 40, y + 11, 80, 14, '#c9803a');
  },
  gimbap(g, x, y) {
    for (const a of [-32, 0, 32]) {
      oval(g, '#1f2a22', x + a, y + 2, 17, 17);
      oval(g, '#ffffff', x + a, y + 2, 14, 14);
      fill(g, x + a - 7, y - 4, 6, 6, '#f3c62d');
      fill(g, x + a + 1, y - 4, 6, 6, '#e8742a');
      fill(g, x + a - 7, y + 4, 6, 6, '#4f8a3a');
      fill(g, x + a + 1, y + 4, 6, 6, '#d2574e');
    }
  },
  bread(g, x, y) {
    oval(g, '#a65a22', x, y + 4, 46, 22);
    oval(g, '#d18a42', x, y - 1, 43, 18);
    for (const a of [-22, 0, 22]) stroke(g, '#f6dcae', 5, [x + a - 7, y - 12, x + a + 6, y + 6]);
  },
  mic(g, x, y, p) {
    stroke(g, '#1a1a1d', 13, [x - 28, y + 28, x + 4, y - 4]);
    oval(g, '#c9ccd2', x + 14, y - 13, 17, 17);
    for (const a of [-7, 0, 7]) stroke(g, '#83878f', 1.8, [x + 3 + a, y - 21 - a * 0.3, x + 20 + a * 0.6, y - 4 - a]);
    stroke(g, p.accent, 5, [x + 40, y + 18, x + 40, y - 14, x + 52, y - 18]);
    oval(g, p.accent, x + 35, y + 19, 7, 5);
  },
  pennant(g, x, y, p) {
    stroke(g, '#5a3a22', 5, [x - 42, y - 34, x - 42, y + 36]);
    shape(g, p.accent, [x - 40, y - 30, x + 48, y - 2, x - 40, y + 24]);
    shape(g, p.back, [x - 36, y - 23, x + 34, y - 2, x - 36, y + 17]);
    write(g, 'KU', x - 14, y - 2, 26, p.accent, 40, 900);
  },
  house(g, x, y, p) {
    fill(g, x - 30, y - 8, 60, 42, '#ffffff');
    shape(g, p.accent, [x - 42, y - 6, x, y - 38, x + 42, y - 6]);
    fill(g, x - 7, y + 10, 16, 24, p.ink);
    for (const a of [-23, 14]) fill(g, x + a, y + 2, 11, 11, '#8fc3de');
  },
};

function paintPoster(g: Pen, i: number): void {
  const p = POSTERS[i]!;
  const c = posterCell(i);
  const mid = c.x + c.w / 2;
  fill(g, c.x, c.y, c.w, c.h, p.back);
  g.strokeStyle = p.accent;
  g.lineWidth = 4;
  g.strokeRect(c.x + 9, c.y + 9, c.w - 18, c.h - 18);
  write(g, p.top, mid, c.y + 27, 16, p.accent, c.w - 36, 700);
  write(g, p.title[0]!, mid, c.y + 65, 39, p.ink, c.w - 34, 900);
  write(g, p.title[1]!, mid, c.y + 108, 39, p.accent, c.w - 34, 900);
  ICONS[p.icon](g, mid, c.y + 174, p);
  fill(g, c.x + 20, c.y + 218, c.w - 40, 2, p.accent);
  p.rows.forEach(([what, price], k) => {
    const y = c.y + 236 + k * 26;
    write(g, what, c.x + 22, y, 19, p.ink, 100, 700, 'left');
    write(g, price, c.x + c.w - 22, y, 20, p.ink, 62, 800, 'right');
  });
  fill(g, c.x + 9, c.y + c.h - 37, c.w - 18, 28, p.accent);
  write(g, p.foot, mid, c.y + c.h - 22, 16, p.back, c.w - 34, 800);
}

function paintPlates(g: Pen): void {
  const w = CELLS.warning;
  const mid = w.x + w.w / 2;
  fill(g, w.x, w.y, w.w, w.h, '#ffd21f');
  g.strokeStyle = '#17181a';
  g.lineWidth = 5;
  g.strokeRect(w.x + 7, w.y + 7, w.w - 14, w.h - 14);
  shape(g, '#17181a', [mid, w.y + 18, mid + 50, w.y + 104, mid - 50, w.y + 104]);
  shape(g, '#ffd21f', [mid, w.y + 34, mid + 37, w.y + 96, mid - 37, w.y + 96]);
  shape(g, '#17181a', [mid + 7, w.y + 42, mid - 12, w.y + 72, mid, w.y + 72, mid - 6, w.y + 93, mid + 14, w.y + 64, mid + 2, w.y + 64]);
  write(g, WARNING_TEXT[0], mid, w.y + 128, 38, '#c4161c', w.w - 28, 900);
  write(g, WARNING_TEXT[1], mid, w.y + 163, 28, '#17181a', w.w - 28, 900);
  write(g, WARNING_TEXT[2], mid, w.y + 195, 26, '#17181a', w.w - 28, 900);

  const p = CELLS.plate;
  fill(g, p.x, p.y, p.w, p.h, '#f4f5f2');
  fill(g, p.x, p.y, p.w, 10, '#1c5c9c');
  write(g, PLATE_TEXT[0], p.x + p.w / 2, p.y + 35, 28, '#1a2430', p.w - 18, 900);
  write(g, PLATE_TEXT[1], p.x + p.w / 2, p.y + 65, 15, '#1c5c9c', p.w - 18, 800);

  const h = CELLS.hydrant;
  fill(g, h.x, h.y, h.w, h.h, '#f7f5ef');
  g.strokeStyle = '#b3131f';
  g.lineWidth = 7;
  g.strokeRect(h.x + 7, h.y + 7, h.w - 14, h.h - 14);
  write(g, HYDRANT_TEXT[0], h.x + h.w / 2, h.y + 42, 42, '#b3131f', h.w - 30, 900);
  write(g, HYDRANT_TEXT[1], h.x + h.w / 2, h.y + 94, 56, '#b3131f', h.w - 30, 900);
  write(g, HYDRANT_TEXT[2], h.x + h.w / 2, h.y + 141, 17, '#22252a', h.w - 26, 800);
}

function paintGrain(g: Pen): void {
  const c = CELLS.granite;
  const r = numbers(0x61a7);
  fill(g, c.x, c.y, c.w, c.h, '#e2e0db');
  for (let i = 0; i < 5200; i++) {
    const v = Math.round(176 + r() * 72);
    const s = 0.8 + r() * 0.7;
    fill(g, c.x + r() * (c.w - s), c.y + r() * (c.h - s), s, s, 'rgb(' + v + ',' + (v - 2) + ',' + (v - 7) + ')');
  }
  const l = CELLS.louvre;
  fill(g, l.x, l.y, l.w, l.h, '#d6d6d6');
  for (let y = 8; y < l.h - 6; y += 13) {
    fill(g, l.x + 8, l.y + y, l.w - 16, 7, '#4b4b4b');
    fill(g, l.x + 8, l.y + y + 7, l.w - 16, 2, '#ffffff');
  }
}

export function paintAtlas(g: Pen): void {
  fill(g, 0, 0, ATLAS_SIZE, ATLAS_SIZE, '#ffffff');
  g.textBaseline = 'middle';
  POSTERS.forEach((_, i) => { paintPoster(g, i); });
  paintPlates(g);
  paintGrain(g);
}

export function createAtlas(): Texture {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(ATLAS_SIZE, ATLAS_SIZE) : typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
  }
  const g = canvas?.getContext('2d') as Pen | null | undefined;
  let t: Texture;
  if (canvas && g) {
    paintAtlas(g);
    t = new CanvasTexture(canvas as HTMLCanvasElement);
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 8;
  } else t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.name = 'anam_alley_craft.atlas';
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}
