/**
 * Procedural high-resolution Korean CanvasTexture generators for `interior_life` (0 MB external assets).
 *
 * 1) Static Interior Signage Atlas (2048 x 1024, 4 x 2 grid of crisp 512 x 512 cells):
 *    - Cell 0: cafe_menu      — "아메리카노 3,500 · 고대라떼 4,500 · 바스크치즈케이크"
 *    - Cell 1: diner_menu     — "제육덮밥 8,000 · 김치찌개 8,500 · 공기밥 추가 1,000"
 *    - Cell 2: diner_poster   — 정겨운 안암 밥집 벽면 포스터
 *    - Cell 3: cu_promo       — "1+1 에너지드링크" 편의점 행사 배너
 *    - Cell 4: karaoke_price  — "2곡 500원 · 5곡 1,000원" 코인노래방 네온 요금표
 *    - Cell 5: bakery_board   — "오늘의 소금빵 · 고대크림빵" 안암책빵 베이커리 보드
 *    - Cell 6: pharmacy_guide — 고대약국 처방전 접수 · 조제 안내판
 *    - Cell 7: library_seats  — 도서관/하나스퀘어 열람실 좌석 현황 보드
 *
 * 2) Live Hospital Atrium Queue Display Texture (512 x 256):
 *    - Dynamically updated from `environment.clockMinutes` so waiting numbers
 *      increment smoothly and deterministically across clinic & night hours.
 */
import {
  CanvasTexture,
  DataTexture,
  LinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import type { StaticBoardId } from './catalog.ts';

export const STATIC_ATLAS_COLS = 4;
export const STATIC_ATLAS_ROWS = 2;
export const STATIC_CELL_PX = 512;
export const STATIC_ATLAS_W = STATIC_ATLAS_COLS * STATIC_CELL_PX; // 2048
export const STATIC_ATLAS_H = STATIC_ATLAS_ROWS * STATIC_CELL_PX; // 1024

export const HOSPITAL_BOARD_W = 512;
export const HOSPITAL_BOARD_H = 256;

const FONT_STACK =
  '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

export interface StaticBoardSpec {
  readonly id: StaticBoardId;
  readonly cellIndex: number;
  readonly title: string;
  readonly headline: string;
  readonly lines: readonly string[];
}

/** Authoritative Korean signage copy & atlas slot mapping for all 8 static interior boards. */
export const STATIC_BOARD_SPECS: Readonly<Record<StaticBoardId, StaticBoardSpec>> = {
  cafe_menu: {
    id: 'cafe_menu',
    cellIndex: 0,
    title: 'ANAM ESPRESSO BAR',
    headline: '아메리카노 3,500 · 고대라떼 4,500 · 바스크치즈케이크',
    lines: [
      '아메리카노  3,500',
      '고대라떼    4,500',
      '바스크치즈케이크  5,800',
      '바닐라빈 라떼 · 핸드드립',
    ],
  },
  diner_menu: {
    id: 'diner_menu',
    cellIndex: 1,
    title: '안암 정성 밥집 차림표',
    headline: '제육덮밥 8,000 · 김치찌개 8,500 · 공기밥 추가 1,000',
    lines: [
      '제육덮밥        8,000',
      '김치찌개        8,500',
      '된장찌개 정식   8,000',
      '공기밥 추가     1,000',
    ],
  },
  diner_poster: {
    id: 'diner_poster',
    cellIndex: 2,
    title: '안암 30년 손맛',
    headline: '고대생 환영 · 오늘의 집밥 한 끼 · 반찬 리필',
    lines: [
      '매일 아침 끓이는',
      '국내산 생돼지 김치찌개',
      '고려대 학생증 제시 시',
      '음료 1캔 서비스!',
    ],
  },
  cu_promo: {
    id: 'cu_promo',
    cellIndex: 3,
    title: 'CU 고대점 24H COOL ZONE',
    headline: '1+1 에너지드링크 · 시험기간 응원 특가',
    lines: [
      '1+1 에너지드링크',
      '2+1 컵커피 · 삼각김밥',
      '시원한 음료 냉장 쇼케이스',
    ],
  },
  karaoke_price: {
    id: 'karaoke_price',
    cellIndex: 4,
    title: '닥터브이 코인노래방',
    headline: '2곡 500원 · 5곡 1,000원',
    lines: [
      '2곡   500원',
      '5곡  1,000원',
      '10곡 2,000원',
      'TJ 최신 신곡 매일 업데이트',
    ],
  },
  bakery_board: {
    id: 'bakery_board',
    cellIndex: 5,
    title: '안암책빵 BAKERY & BOOKS',
    headline: '오늘의 소금빵 · 고대크림빵',
    lines: [
      '오늘의 소금빵    3,200',
      '고대크림빵       3,800',
      '발효 버터 치아바타 4,200',
      '오전 11시 · 오후 3시 갓 구운 빵',
    ],
  },
  pharmacy_guide: {
    id: 'pharmacy_guide',
    cellIndex: 6,
    title: '고대약국 처방 · 조제 안내',
    headline: '처방전 접수 · 조제실 · 복약상담 안내',
    lines: [
      '1. 안암병원 처방전 접수',
      '2. 조제 대기 (평균 3~5분)',
      '3. 약사 복약지도 및 수령',
      '건강기능식품 · 상비약 상담',
    ],
  },
  library_seats: {
    id: 'library_seats',
    cellIndex: 7,
    title: '고려대학교 열람실 좌석 현황',
    headline: '제1열람실 84/120 · 제2열람실 96/140 · 노트북존 42/60',
    lines: [
      '제1열람실   84 / 120  여유',
      '제2열람실   96 / 140  보통',
      '노트북존    42 /  60  여유',
      '그룹스터디룸  8 /  12  이용가능',
    ],
  },
};

/**
 * Returns the [u0, v0, du, dv] UV rectangle for a static board cell.
 * Uses standard flipY = true canvas mapping (row 0 = top of texture -> high V).
 */
export function staticBoardUvRect(boardId: StaticBoardId): readonly [number, number, number, number] {
  const idx = STATIC_BOARD_SPECS[boardId].cellIndex;
  const col = idx % STATIC_ATLAS_COLS;
  const row = Math.floor(idx / STATIC_ATLAS_COLS);
  const padU = 0.004;
  const padV = 0.008;
  const u0 = (col + padU) / STATIC_ATLAS_COLS;
  const du = (1 - 2 * padU) / STATIC_ATLAS_COLS;
  const v0 = 1 - (row + 1 - padV) / STATIC_ATLAS_ROWS;
  const dv = (1 - 2 * padV) / STATIC_ATLAS_ROWS;
  return [u0, v0, du, dv];
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function createCanvasSurface(
  width: number,
  height: number,
): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Canvas2D } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

function createFallbackTexture(name: string, r: number, g: number, b: number): DataTexture {
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  const tex = new DataTexture(data, 4, 4, RGBAFormat, UnsignedByteType);
  tex.name = name;
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawRoundedBox(
  g: Canvas2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

function paintCafeMenu(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Warm dark roasted espresso woodboard
  const bg = g.createLinearGradient(0, 0, 0, S);
  bg.addColorStop(0, '#2a1d16');
  bg.addColorStop(1, '#1d130e');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // Brass inner border
  g.strokeStyle = '#d4a66a';
  g.lineWidth = 5;
  g.strokeRect(18, 18, S - 36, S - 36);

  // Header
  g.fillStyle = '#e7bd82';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `800 32px ${FONT_STACK}`;
  g.fillText('ESPRESSO & PASTRY', S * 0.5, 68, S - 64);

  g.fillStyle = '#c89252';
  g.fillRect(72, 98, S - 144, 3);

  // Menu rows
  const items: readonly [string, string, string][] = [
    ['아메리카노', 'AMERICANO', '3,500'],
    ['고대라떼', 'KU SIGNATURE LATTE', '4,500'],
    ['바스크치즈케이크', 'BASQUE CHEESECAKE', '5,800'],
    ['플랫화이트 · 콜드브루', 'HOUSE BLEND', '4,200'],
  ];
  items.forEach(([kr, en, price], idx) => {
    const y = 158 + idx * 82;
    g.textAlign = 'left';
    g.fillStyle = '#fbf3e6';
    g.font = `800 32px ${FONT_STACK}`;
    g.fillText(kr, 44, y, 300);
    g.fillStyle = '#bfa283';
    g.font = `600 16px ${FONT_STACK}`;
    g.fillText(en, 46, y + 28, 280);

    g.textAlign = 'right';
    g.fillStyle = '#f2c885';
    g.font = `800 32px ${FONT_STACK}`;
    g.fillText(price, S - 44, y + 4);

    if (idx < items.length - 1) {
      g.fillStyle = 'rgba(212, 166, 106, 0.24)';
      g.fillRect(44, y + 48, S - 88, 2);
    }
  });
}

function paintDinerMenu(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Warm cream Korean traditional wooden-slat menu board
  g.fillStyle = '#f6ebd4';
  g.fillRect(0, 0, S, S);

  // Pine wood trim
  g.strokeStyle = '#7c4c27';
  g.lineWidth = 14;
  g.strokeRect(10, 10, S - 20, S - 20);

  // Top crimson banner
  g.fillStyle = '#a22929';
  g.fillRect(28, 28, S - 56, 72);
  g.fillStyle = '#fff9ee';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 36px ${FONT_STACK}`;
  g.fillText('차  림  표', S * 0.5, 66);

  const items: readonly [string, string, boolean][] = [
    ['제육덮밥', '8,000', true],
    ['김치찌개', '8,500', true],
    ['된장찌개 정식', '8,000', false],
    ['공기밥 추가', '1,000', false],
  ];
  items.forEach(([name, price, hot], idx) => {
    const y = 158 + idx * 82;
    g.fillStyle = idx % 2 === 0 ? '#efe0c1' : '#f8efdc';
    g.fillRect(34, y - 34, S - 68, 68);

    g.textAlign = 'left';
    g.fillStyle = '#2b1c12';
    g.font = `800 34px ${FONT_STACK}`;
    g.fillText(name, 52, y, 270);

    if (hot) {
      drawRoundedBox(g, 250, y - 16, 62, 32, 8);
      g.fillStyle = '#c4312b';
      g.fill();
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = `800 18px ${FONT_STACK}`;
      g.fillText('인기', 281, y + 1);
    }

    g.textAlign = 'right';
    g.fillStyle = '#8b241d';
    g.font = `900 34px ${FONT_STACK}`;
    g.fillText(price, S - 52, y);
  });
}

function paintDinerPoster(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Warm retro Korean diner wall poster
  g.fillStyle = '#f8f0dc';
  g.fillRect(0, 0, S, S);

  g.fillStyle = '#8d2428';
  g.fillRect(24, 24, S - 48, 130);

  g.fillStyle = '#ffe59d';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 44px ${FONT_STACK}`;
  g.fillText('안암 30년 손맛', S * 0.5, 72, S - 72);
  g.fillStyle = '#ffffff';
  g.font = `700 24px ${FONT_STACK}`;
  g.fillText('고대생 든든한 한 끼', S * 0.5, 122, S - 72);

  // Decorative warm bowl emblem
  g.fillStyle = '#d4482f';
  g.beginPath();
  g.arc(S * 0.5, 258, 72, 0, Math.PI, false);
  g.fill();
  g.fillStyle = '#f5c063';
  g.fillRect(S * 0.5 - 64, 246, 128, 16);

  // Steam lines
  g.strokeStyle = '#c46c3b';
  g.lineWidth = 6;
  for (const ox of [-30, 0, 30]) {
    g.beginPath();
    g.moveTo(S * 0.5 + ox, 232);
    g.quadraticCurveTo(S * 0.5 + ox + 12, 206, S * 0.5 + ox, 184);
    g.stroke();
  }

  g.fillStyle = '#2f1e14';
  g.font = `800 30px ${FONT_STACK}`;
  g.fillText('직화 제육 · 묵은지 김치찌개', S * 0.5, 378, S - 64);
  g.fillStyle = '#8b241d';
  g.font = `800 28px ${FONT_STACK}`;
  g.fillText('반찬 리필 · 고대생 환영!', S * 0.5, 434, S - 64);
}

function paintCuPromo(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Vivid CU convenience store promo banner (purple + lime + ice cyan)
  const bg = g.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#5a2ca0');
  bg.addColorStop(1, '#261858');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // Top lime stripe
  g.fillStyle = '#9be22c';
  g.fillRect(0, 0, S, 44);
  g.fillStyle = '#23134a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 26px ${FONT_STACK}`;
  g.fillText('CU 고대점 · 24H COOL ZONE', S * 0.5, 23, S - 36);

  // Giant 1+1 badge
  drawRoundedBox(g, 38, 74, 186, 150, 22);
  g.fillStyle = '#ffe53b';
  g.fill();
  g.fillStyle = '#3a1578';
  g.font = `900 72px ${FONT_STACK}`;
  g.fillText('1+1', 131, 152);

  // Main promo text
  g.textAlign = 'left';
  g.fillStyle = '#ffffff';
  g.font = `900 48px ${FONT_STACK}`;
  g.fillText('에너지', 246, 124, 240);
  g.fillStyle = '#70f2ff';
  g.fillText('드링크', 246, 186, 240);

  // Sub-banner
  drawRoundedBox(g, 36, 260, S - 72, 108, 16);
  g.fillStyle = 'rgba(255, 255, 255, 0.14)';
  g.fill();
  g.textAlign = 'center';
  g.fillStyle = '#e8fbff';
  g.font = `800 32px ${FONT_STACK}`;
  g.fillText('1+1 에너지드링크', S * 0.5, 298, S - 96);
  g.fillStyle = '#b4f56c';
  g.font = `700 24px ${FONT_STACK}`;
  g.fillText('고대 시험기간 밤샘 응원 특가', S * 0.5, 340, S - 96);

  g.fillStyle = '#70f2ff';
  g.font = `700 24px ${FONT_STACK}`;
  g.fillText('2+1 컵커피 · 삼각김밥 · 냉장음료', S * 0.5, 434, S - 64);
}

function paintKaraokePrice(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Deep midnight karaoke neon sign panel
  g.fillStyle = '#11091f';
  g.fillRect(0, 0, S, S);

  // Neon cyan outer frame + magenta inner glow
  g.strokeStyle = '#2ee8ff';
  g.lineWidth = 8;
  g.strokeRect(18, 18, S - 36, S - 36);
  g.strokeStyle = '#ff3bd4';
  g.lineWidth = 4;
  g.strokeRect(32, 32, S - 64, S - 64);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#53f3ff';
  g.font = `900 34px ${FONT_STACK}`;
  g.fillText('DR.V 코인노래방', S * 0.5, 86, S - 84);

  g.fillStyle = '#ff6ae2';
  g.font = `700 20px ${FONT_STACK}`;
  g.fillText('COIN KARAOKE · PREMIUM SOUND', S * 0.5, 124, S - 84);

  // Neon price tiers
  const tiers: readonly [string, string, string][] = [
    ['2곡', '500원', '#ffe86e'],
    ['5곡', '1,000원', '#53f3ff'],
    ['10곡', '2,000원', '#ff74e6'],
  ];
  tiers.forEach(([songs, won, col], idx) => {
    const y = 204 + idx * 84;
    drawRoundedBox(g, 52, y - 32, S - 104, 64, 14);
    g.fillStyle = 'rgba(255, 255, 255, 0.06)';
    g.fill();
    g.strokeStyle = col;
    g.lineWidth = 3;
    g.stroke();

    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = `900 36px ${FONT_STACK}`;
    g.fillText(songs, 82, y + 2);

    g.textAlign = 'right';
    g.fillStyle = col;
    g.font = `900 36px ${FONT_STACK}`;
    g.fillText(won, S - 82, y + 2);
  });

  g.textAlign = 'center';
  g.fillStyle = '#d3c2f5';
  g.font = `700 20px ${FONT_STACK}`;
  g.fillText('2곡 500원 · 5곡 1,000원 · 신곡 매일 업데이트', S * 0.5, 444, S - 72);
}

function paintBakeryBoard(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Warm artisan chalkboard
  g.fillStyle = '#25211f';
  g.fillRect(0, 0, S, S);

  // Subtle chalk dust frame
  g.strokeStyle = '#e7c488';
  g.lineWidth = 5;
  g.strokeRect(20, 20, S - 40, S - 40);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#f5cf8d';
  g.font = `900 40px ${FONT_STACK}`;
  g.fillText('안암책빵', S * 0.5, 76, S - 72);

  g.fillStyle = '#d8c5a8';
  g.font = `700 20px ${FONT_STACK}`;
  g.fillText('TODAY FRESH FROM THE OVEN', S * 0.5, 114, S - 72);

  g.fillStyle = '#e7c488';
  g.fillRect(70, 138, S - 140, 3);

  // Featured items
  const breads: readonly [string, string, string][] = [
    ['오늘의 소금빵', '프랑스 발효버터', '3,200'],
    ['고대크림빵', '생크림 · 단팥 수제', '3,800'],
    ['바질 치아바타', '천연발효종', '4,200'],
  ];
  breads.forEach(([kr, sub, price], idx) => {
    const y = 196 + idx * 86;
    g.textAlign = 'left';
    g.fillStyle = '#fff6e6';
    g.font = `800 34px ${FONT_STACK}`;
    g.fillText(kr, 46, y, 290);
    g.fillStyle = '#ccb696';
    g.font = `600 18px ${FONT_STACK}`;
    g.fillText(sub, 48, y + 30, 280);

    g.textAlign = 'right';
    g.fillStyle = '#f7ca79';
    g.font = `800 32px ${FONT_STACK}`;
    g.fillText(price, S - 46, y + 4);
  });

  g.textAlign = 'center';
  g.fillStyle = '#f3d9a8';
  g.font = `700 21px ${FONT_STACK}`;
  g.fillText('오늘의 소금빵 · 고대크림빵 갓 구워 나옵니다', S * 0.5, 452, S - 72);
}

function paintPharmacyGuide(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Crisp clinical white & emerald pharmacy guide board
  g.fillStyle = '#f5fbf9';
  g.fillRect(0, 0, S, S);

  // Top medical emerald header
  g.fillStyle = '#0f7a5f';
  g.fillRect(0, 0, S, 114);

  // White cross badge
  g.fillStyle = '#ffffff';
  g.fillRect(42, 34, 46, 46);
  g.fillStyle = '#0f7a5f';
  g.fillRect(59, 41, 12, 32);
  g.fillRect(49, 51, 32, 12);

  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = `900 38px ${FONT_STACK}`;
  g.fillText('고대약국 조제 안내', 106, 52, S - 130);
  g.fillStyle = '#c8f7e9';
  g.font = `700 18px ${FONT_STACK}`;
  g.fillText('PRESCRIPTION & DISPENSING COUNTER', 106, 86, S - 130);

  const steps: readonly [string, string][] = [
    ['STEP 01', '처방전 접수 (안암병원 외래 · 응급)'],
    ['STEP 02', '전문 약사 조제 및 검수 (약 3~5분)'],
    ['STEP 03', '성함 호명 후 복약지도 · 의약품 수령'],
    ['상담안내', '상비약 · 영양제 · 복용법 친절 상담'],
  ];
  steps.forEach(([tag, desc], idx) => {
    const y = 166 + idx * 82;
    drawRoundedBox(g, 32, y - 28, 118, 52, 10);
    g.fillStyle = idx < 3 ? '#159172' : '#2a5d7c';
    g.fill();
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.font = `800 22px ${FONT_STACK}`;
    g.fillText(tag, 91, y - 1);

    g.textAlign = 'left';
    g.fillStyle = '#18332c';
    g.font = `700 24px ${FONT_STACK}`;
    g.fillText(desc, 168, y - 1, S - 196);
  });
}

function paintLibrarySeats(g: Canvas2D): void {
  const S = STATIC_CELL_PX;
  // Modern KU dark slate digital reading-room occupancy board
  g.fillStyle = '#171c24';
  g.fillRect(0, 0, S, S);

  // KU Crimson header strip
  g.fillStyle = '#862633';
  g.fillRect(0, 0, S, 96);

  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = `900 34px ${FONT_STACK}`;
  g.fillText('열람실 좌석 현황', 36, 44, S - 72);
  g.fillStyle = '#f3d29b';
  g.font = `700 18px ${FONT_STACK}`;
  g.fillText('KOREA UNIVERSITY LIBRARY · LIVE SEAT STATUS', 36, 76, S - 72);

  const rooms: readonly [string, number, number, string, string][] = [
    ['제1열람실', 84, 120, '여유', '#3dd68c'],
    ['제2열람실', 96, 140, '보통', '#f4c553'],
    ['노트북존', 42, 60, '여유', '#3dd68c'],
    ['스터디룸', 8, 12, '가능', '#5cc8ff'],
  ];

  rooms.forEach(([name, used, total, status, col], idx) => {
    const y = 148 + idx * 88;
    drawRoundedBox(g, 28, y - 34, S - 56, 72, 12);
    g.fillStyle = '#222a36';
    g.fill();

    g.textAlign = 'left';
    g.fillStyle = '#f2f5fa';
    g.font = `800 28px ${FONT_STACK}`;
    g.fillText(name, 46, y - 8, 170);

    // Occupancy bar
    const barX = 46;
    const barY = y + 14;
    const barW = 240;
    const ratio = used / total;
    g.fillStyle = '#333e4f';
    g.fillRect(barX, barY, barW, 10);
    g.fillStyle = col;
    g.fillRect(barX, barY, Math.round(barW * ratio), 10);

    g.textAlign = 'right';
    g.fillStyle = '#d4dce8';
    g.font = `800 26px ${FONT_STACK}`;
    g.fillText(`${used}/${total}`, S - 118, y);

    drawRoundedBox(g, S - 104, y - 18, 66, 36, 8);
    g.fillStyle = col;
    g.fill();
    g.fillStyle = '#11161d';
    g.textAlign = 'center';
    g.font = `900 20px ${FONT_STACK}`;
    g.fillText(status, S - 71, y + 1);
  });
}

/**
 * Creates the single shared 2048x1024 high-resolution Korean static signage atlas.
 * Gracefully falls back to a 4x4 DataTexture in headless Node environments.
 */
export function createStaticInteriorAtlas(): Texture {
  const surface = createCanvasSurface(STATIC_ATLAS_W, STATIC_ATLAS_H);
  if (!surface) {
    return createFallbackTexture('interior_life static_atlas_fallback', 238, 232, 220);
  }

  const { canvas, ctx: g } = surface;
  g.fillStyle = '#1b1b1b';
  g.fillRect(0, 0, STATIC_ATLAS_W, STATIC_ATLAS_H);

  const painters: readonly [StaticBoardId, (ctx: Canvas2D) => void][] = [
    ['cafe_menu', paintCafeMenu],
    ['diner_menu', paintDinerMenu],
    ['diner_poster', paintDinerPoster],
    ['cu_promo', paintCuPromo],
    ['karaoke_price', paintKaraokePrice],
    ['bakery_board', paintBakeryBoard],
    ['pharmacy_guide', paintPharmacyGuide],
    ['library_seats', paintLibrarySeats],
  ];

  for (const [id, fn] of painters) {
    const idx = STATIC_BOARD_SPECS[id].cellIndex;
    const col = idx % STATIC_ATLAS_COLS;
    const row = Math.floor(idx / STATIC_ATLAS_COLS);
    g.save();
    g.translate(col * STATIC_CELL_PX, row * STATIC_CELL_PX);
    g.beginPath();
    g.rect(0, 0, STATIC_CELL_PX, STATIC_CELL_PX);
    g.clip();
    fn(g);
    g.restore();
  }

  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.name = 'interior_life static_atlas';
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// -----------------------------------------------------------------------------
// Live Hospital Atrium Digital Waiting Queue Board (clockMinutes-synced)
// -----------------------------------------------------------------------------

export interface HospitalQueueState {
  readonly clockMinutes: number;
  readonly mode: 'outpatient' | 'evening_er';
  readonly timeLabel: string;
  readonly receptionNumber: number;
  readonly labNumber: number;
  readonly billingNumber: number;
  readonly receptionTicket: string;
  readonly labTicket: string;
  readonly billingTicket: string;
  readonly waitingCount: number;
  readonly callPhase: number;
  readonly stateKey: string;
}

/**
 * Pure deterministic function mapping `environment.clockMinutes` (0..1440)
 * to smoothly advancing Anam Hospital Atrium digital waiting-queue numbers.
 */
export function computeHospitalQueueState(rawClockMinutes: number): HospitalQueueState {
  const wrapped =
    Number.isFinite(rawClockMinutes) ? ((rawClockMinutes % 1440) + 1440) % 1440 : 14 * 60;
  const totalMinutes = Math.floor(wrapped);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  const timeLabel = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  // Outpatient clinic hours: 08:30 (510) to 17:30 (1050)
  const isOutpatient = wrapped >= 510 && wrapped < 1050;
  const mode: HospitalQueueState['mode'] = isOutpatient ? 'outpatient' : 'evening_er';

  let receptionNumber: number;
  let labNumber: number;
  let billingNumber: number;
  let waitingCount: number;
  let callPhase: number;

  if (isOutpatient) {
    const elapsed = wrapped - 510; // 0..540 clinic minutes
    // Advance smoothly every ~2.0, 2.5, 3.0 in-game minutes
    receptionNumber = 101 + Math.floor(elapsed / 2.0);
    labNumber = 201 + Math.floor(elapsed / 2.5);
    billingNumber = 1 + Math.floor(elapsed / 3.0);
    callPhase = (elapsed % 2.0) / 2.0;
    // Realistic outpatient wave peaking around 10:30 and 14:30
    const wave = Math.sin((elapsed / 540) * Math.PI * 2 - 0.5) * 6 + Math.sin(elapsed * 0.08) * 3;
    waitingCount = Math.max(4, Math.min(28, Math.round(14 + wave)));
  } else {
    const eveningElapsed = wrapped >= 1050 ? wrapped - 1050 : wrapped + (1440 - 1050); // 0..900
    receptionNumber = 1 + Math.floor(eveningElapsed / 6.0);
    labNumber = 1 + Math.floor(eveningElapsed / 8.0);
    billingNumber = 1 + Math.floor(eveningElapsed / 10.0);
    callPhase = (eveningElapsed % 6.0) / 6.0;
    waitingCount = Math.max(2, Math.min(12, Math.round(5 + Math.sin(eveningElapsed * 0.05) * 3)));
  }

  const receptionTicket = isOutpatient
    ? `A-${String(receptionNumber).padStart(3, '0')}`
    : `E-${String(receptionNumber).padStart(2, '0')}`;
  const labTicket = isOutpatient
    ? `B-${String(labNumber).padStart(3, '0')}`
    : `L-${String(labNumber).padStart(2, '0')}`;
  const billingTicket = isOutpatient
    ? `C-${String(billingNumber).padStart(3, '0')}`
    : `N-${String(billingNumber).padStart(2, '0')}`;

  const stateKey = `${mode}|${timeLabel}|${receptionTicket}|${labTicket}|${billingTicket}|${waitingCount}`;
  return {
    clockMinutes: wrapped,
    mode,
    timeLabel,
    receptionNumber,
    labNumber,
    billingNumber,
    receptionTicket,
    labTicket,
    billingTicket,
    waitingCount,
    callPhase,
    stateKey,
  };
}

/**
 * Live 512x256 hospital atrium digital queue CanvasTexture.
 * Redraws only when the deterministic clock-derived queue state changes.
 */
export class HospitalQueueBoardTexture {
  readonly texture: Texture;
  private readonly ctx: Canvas2D | null;
  private state: HospitalQueueState;
  private updates = 0;
  private disposed = false;

  constructor(initialClockMinutes = 14 * 60) {
    this.state = computeHospitalQueueState(initialClockMinutes);
    const surface = createCanvasSurface(HOSPITAL_BOARD_W, HOSPITAL_BOARD_H);
    if (surface) {
      this.ctx = surface.ctx;
      const tex = new CanvasTexture(surface.canvas as HTMLCanvasElement);
      tex.name = 'interior_life hospital_queue_live';
      tex.colorSpace = SRGBColorSpace;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.anisotropy = 4;
      this.texture = tex;
      this.paint(this.state);
      this.texture.needsUpdate = true;
      this.updates = 1;
    } else {
      this.ctx = null;
      this.texture = createFallbackTexture('interior_life hospital_queue_fallback', 18, 42, 68);
      this.updates = 1;
    }
  }

  get currentState(): HospitalQueueState {
    return this.state;
  }

  get redrawCount(): number {
    return this.updates;
  }

  /** Updates the queue display from `environment.clockMinutes`. Returns true when redrawn. */
  update(clockMinutes: number): boolean {
    if (this.disposed) return false;
    const next = computeHospitalQueueState(clockMinutes);
    if (next.stateKey === this.state.stateKey) {
      // Smoothly update clockMinutes/callPhase metadata without costly canvas repaints
      this.state = next;
      return false;
    }
    this.state = next;
    if (this.ctx) {
      this.paint(next);
    }
    this.texture.needsUpdate = true;
    this.updates++;
    return true;
  }

  private paint(st: HospitalQueueState): void {
    const g = this.ctx;
    if (!g) return;
    const W = HOSPITAL_BOARD_W;
    const H = HOSPITAL_BOARD_H;

    // Deep medical navy LED panel background
    g.fillStyle = '#0d1a2a';
    g.fillRect(0, 0, W, H);

    // Header bar (KU crimson accent + hospital blue)
    g.fillStyle = '#12375c';
    g.fillRect(0, 0, W, 52);
    g.fillStyle = '#862633';
    g.fillRect(0, 0, 12, 52);

    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.font = `800 22px ${FONT_STACK}`;
    g.fillText(
      st.mode === 'outpatient' ? '고려대 안암병원 외래 대기순번' : '고려대 안암병원 야간·응급 대기순번',
      24,
      26,
      360,
    );

    g.textAlign = 'right';
    g.fillStyle = '#7ce4ff';
    g.font = `800 22px ${FONT_STACK}`;
    g.fillText(st.timeLabel, W - 20, 26);

    // Three counter cards
    const cols: readonly [string, string, string][] = [
      [st.mode === 'outpatient' ? '외래접수' : '응급접수', st.receptionTicket, '#5de6ff'],
      [st.mode === 'outpatient' ? '채혈·검사' : '응급검사', st.labTicket, '#78f5a8'],
      [st.mode === 'outpatient' ? '수납·제증명' : '야간수납', st.billingTicket, '#ffd666'],
    ];

    const cardW = 152;
    const cardH = 126;
    cols.forEach(([title, ticket, accent], i) => {
      const x = 16 + i * (cardW + 12);
      const y = 68;
      drawRoundedBox(g, x, y, cardW, cardH, 10);
      g.fillStyle = '#152940';
      g.fill();
      g.strokeStyle = 'rgba(124, 228, 255, 0.28)';
      g.lineWidth = 2;
      g.stroke();

      g.textAlign = 'center';
      g.fillStyle = '#bfd6ea';
      g.font = `700 18px ${FONT_STACK}`;
      g.fillText(title, x + cardW * 0.5, y + 30);

      g.fillStyle = accent;
      g.font = `900 38px ${FONT_STACK}`;
      g.fillText(ticket, x + cardW * 0.5, y + 84, cardW - 16);
    });

    // Bottom status bar
    g.fillStyle = '#102236';
    g.fillRect(0, H - 44, W, 44);
    g.textAlign = 'left';
    g.fillStyle = '#d7e8f7';
    g.font = `700 18px ${FONT_STACK}`;
    g.fillText(`현재 대기 인원 ${st.waitingCount}명 · 호출 시 창구로 오세요`, 20, H - 22, W - 40);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.texture.dispose();
  }
}
