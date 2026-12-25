/**
 * Shared procedural CanvasTexture atlases for landmark_craft (0 MB external assets).
 * 1) Signage Atlas (1024x1024, 4x4 grid of 256x256 cells):
 *    - Cells 0..3:  안암역 1~4번 출구 (Seoul Metro Line 6 #CD7C2F)
 *    - Cells 4..9:  고려대역 1~6번 출구 (Seoul Metro Line 6 #CD7C2F)
 *    - Cells 10..13: Korea University campus stone wayfinding plaques (#862633 crimson)
 *    - Cell 14:     Korea University crimson banner graphic (#862633 + gold)
 *    - Cell 15:     Pure white swatch (for non-textured vertex-colored parts)
 * 2) Awning Stripe Texture (256x256):
 *    - Subtle fabric weave + clean vertical awning stripes, tinted per-instance.
 */
import { CanvasTexture, DataTexture, LinearFilter, RepeatWrapping, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import type { UvRect } from './geometry.ts';

/** Seoul Metro Line 6 official ochre identity colour. */
export const LINE6_OCHRE_HEX = '#CD7C2F';
export const LINE6_OCHRE_NUM = 0xcd7c2f;

/** Korea University official crimson colour. */
export const KU_CRIMSON_HEX = '#862633';
export const KU_CRIMSON_NUM = 0x862633;

const GRID = 4;
const CELL_PX = 256;
const ATLAS_PX = GRID * CELL_PX; // 1024

export const ATLAS_CELLS = {
  anam1: 0,
  anam2: 1,
  anam3: 2,
  anam4: 3,
  koreaUniv1: 4,
  koreaUniv2: 5,
  koreaUniv3: 6,
  koreaUniv4: 7,
  koreaUniv5: 8,
  koreaUniv6: 9,
  plazaGate: 10,
  plazaMainHall: 11,
  plazaInchonLib: 12,
  plazaPosco: 13,
  kuBanner: 14,
  white: 15,
} as const;

export type AtlasCellName = keyof typeof ATLAS_CELLS;

/** Base UV rectangle of cell 0 (top-left) when flipY = false. */
export const CELL0_UV: UvRect = [0.008, 0.008, 1 / GRID - 0.008, 1 / GRID - 0.008];

/** Per-instance UV offset [du, dv] from cell 0 to target cell index. */
export function atlasCellShift(cellIndex: number): readonly [number, number] {
  const col = cellIndex % GRID;
  const row = Math.floor(cellIndex / GRID);
  return [col / GRID, row / GRID];
}

/** Direct UV rectangle for static geometry mapped to a specific atlas cell. */
export function atlasCellUv(cellIndex: number): UvRect {
  const col = cellIndex % GRID;
  const row = Math.floor(cellIndex / GRID);
  const pad = 0.008;
  return [col / GRID + pad, row / GRID + pad, (col + 1) / GRID - pad, (row + 1) / GRID - pad];
}

export function subwayExitCell(station: 'anam' | 'korea_univ', exitNum: number): number {
  if (station === 'anam') {
    const idx = Math.max(1, Math.min(4, Math.round(exitNum))) - 1;
    return ATLAS_CELLS.anam1 + idx;
  }
  const idx = Math.max(1, Math.min(6, Math.round(exitNum))) - 1;
  return ATLAS_CELLS.koreaUniv1 + idx;
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function createSurface(width: number, height: number): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Canvas2D } | null {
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

const FONT_STACK = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

function drawSubwayCell(g: Canvas2D, stationKr: string, stationEn: string, exitNum: number): void {
  // Dark charcoal Seoul Metro pole sign body
  g.fillStyle = '#1d2229';
  g.fillRect(0, 0, CELL_PX, CELL_PX);

  // Top Line 6 ochre header strip
  g.fillStyle = LINE6_OCHRE_HEX;
  g.fillRect(0, 0, CELL_PX, 26);

  // Subtle frame border
  g.strokeStyle = '#3c4552';
  g.lineWidth = 4;
  g.strokeRect(6, 30, CELL_PX - 12, CELL_PX - 36);

  // Line 6 circular ochre badge
  g.fillStyle = LINE6_OCHRE_HEX;
  g.beginPath();
  g.arc(54, 72, 26, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 32px ${FONT_STACK}`;
  g.fillText('6', 54, 74);

  // Station Korean + English name
  g.textAlign = 'left';
  g.fillStyle = '#f6f8fa';
  g.font = `800 34px ${FONT_STACK}`;
  g.fillText(stationKr, 90, 64, 152);
  g.fillStyle = '#bcc5d0';
  g.font = `600 18px ${FONT_STACK}`;
  g.fillText(stationEn, 92, 92, 150);

  // Divider line
  g.fillStyle = LINE6_OCHRE_HEX;
  g.fillRect(18, 114, CELL_PX - 36, 4);

  // Large exit number badge
  g.fillStyle = '#f7d24b';
  g.textAlign = 'center';
  g.font = `900 84px ${FONT_STACK}`;
  g.fillText(String(exitNum), 84, 178);

  // Exit label
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  g.font = `800 34px ${FONT_STACK}`;
  g.fillText('번 출구', 124, 166, 118);
  g.fillStyle = '#c5cdd6';
  g.font = `700 20px ${FONT_STACK}`;
  g.fillText(`EXIT ${exitNum}`, 128, 200, 110);

  // Bottom Line 6 accent bar
  g.fillStyle = LINE6_OCHRE_HEX;
  g.fillRect(0, CELL_PX - 14, CELL_PX, 14);
}

function drawPlazaSteleCell(g: Canvas2D, titleKr: string, subKr: string, titleEn: string): void {
  // Warm carved granite plaque face
  g.fillStyle = '#dcd7ce';
  g.fillRect(0, 0, CELL_PX, CELL_PX);

  // Inner dark bronze/slate engraved plate
  g.fillStyle = '#252122';
  g.fillRect(14, 14, CELL_PX - 28, CELL_PX - 28);

  // KU Crimson top header band
  g.fillStyle = KU_CRIMSON_HEX;
  g.fillRect(14, 14, CELL_PX - 28, 44);

  // Gold hairline trim
  g.fillStyle = '#d4af37';
  g.fillRect(14, 58, CELL_PX - 28, 4);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = `800 22px ${FONT_STACK}`;
  g.fillText('KOREA UNIVERSITY', CELL_PX / 2, 37, 212);

  g.fillStyle = '#f8f4ec';
  g.font = `800 32px ${FONT_STACK}`;
  g.fillText(titleKr, CELL_PX / 2, 114, 212);

  g.fillStyle = '#d8d2c6';
  g.font = `600 24px ${FONT_STACK}`;
  g.fillText(subKr, CELL_PX / 2, 158, 212);

  g.fillStyle = '#c9a66b';
  g.font = `600 17px ${FONT_STACK}`;
  g.fillText(titleEn, CELL_PX / 2, 204, 212);
}

function drawKuBannerCell(g: Canvas2D): void {
  // Official KU Crimson fabric background
  g.fillStyle = KU_CRIMSON_HEX;
  g.fillRect(0, 0, CELL_PX, CELL_PX);

  // Subtle vertical woven crimson striping
  g.fillStyle = 'rgba(0, 0, 0, 0.10)';
  for (let x = 0; x < CELL_PX; x += 24) {
    g.fillRect(x, 0, 8, CELL_PX);
  }

  // Gold decorative border frame
  g.strokeStyle = '#d8b45c';
  g.lineWidth = 6;
  g.strokeRect(12, 12, CELL_PX - 24, CELL_PX - 24);

  // Crest shield silhouette
  g.fillStyle = '#f6eedc';
  g.beginPath();
  g.moveTo(CELL_PX / 2, 34);
  g.lineTo(CELL_PX / 2 + 44, 52);
  g.lineTo(CELL_PX / 2 + 38, 106);
  g.lineTo(CELL_PX / 2, 134);
  g.lineTo(CELL_PX / 2 - 38, 106);
  g.lineTo(CELL_PX / 2 - 44, 52);
  g.closePath();
  g.fill();

  g.fillStyle = KU_CRIMSON_HEX;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 36px ${FONT_STACK}`;
  g.fillText('KU', CELL_PX / 2, 84);

  g.fillStyle = '#ffffff';
  g.font = `800 30px ${FONT_STACK}`;
  g.fillText('고려대학교', CELL_PX / 2, 174, 210);

  g.fillStyle = '#f0d89a';
  g.font = `700 18px ${FONT_STACK}`;
  g.fillText('LIBERTAS · JUSTITIA · VERITAS', CELL_PX / 2, 214, 216);
}

/**
 * Builds the single shared 1024x1024 signage atlas Texture.
 * Falls back cleanly to a 1x1 white DataTexture in headless Node test environments.
 */
export function createSignageAtlasTexture(): Texture {
  const surface = createSurface(ATLAS_PX, ATLAS_PX);
  if (!surface) {
    const fallback = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    fallback.name = 'landmark_craft signage_atlas_fallback';
    fallback.needsUpdate = true;
    return fallback;
  }

  const { canvas, ctx: g } = surface;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, ATLAS_PX, ATLAS_PX);

  const paintCell = (idx: number, fn: () => void): void => {
    const col = idx % GRID;
    const row = Math.floor(idx / GRID);
    g.save();
    g.translate(col * CELL_PX, row * CELL_PX);
    g.beginPath();
    g.rect(0, 0, CELL_PX, CELL_PX);
    g.clip();
    fn();
    g.restore();
  };

  for (let n = 1; n <= 4; n++) {
    paintCell(ATLAS_CELLS.anam1 + (n - 1), () => drawSubwayCell(g, '안암역', 'Anam · KU Hosp.', n));
  }
  for (let n = 1; n <= 6; n++) {
    paintCell(ATLAS_CELLS.koreaUniv1 + (n - 1), () => drawSubwayCell(g, '고려대역', 'Korea Univ.', n));
  }

  paintCell(ATLAS_CELLS.plazaGate, () => drawPlazaSteleCell(g, '고려대학교 정문', '중앙광장 · 백주년관', 'MAIN GATE · CENTRAL PLAZA'));
  paintCell(ATLAS_CELLS.plazaMainHall, () => drawPlazaSteleCell(g, '본관 · 민주광장', 'SK미래관 · 4.18기념관', 'MAIN HALL · DEMOCRACY PLAZA'));
  paintCell(ATLAS_CELLS.plazaInchonLib, () => drawPlazaSteleCell(g, '인촌기념관', '중앙도서관 · 해송관', 'INCHON HALL · CENTRAL LIB'));
  paintCell(ATLAS_CELLS.plazaPosco, () => drawPlazaSteleCell(g, 'LG-POSCO경영관', '경영본관 · 현대차관', 'BUSINESS SCHOOL PLAZA'));
  paintCell(ATLAS_CELLS.kuBanner, () => drawKuBannerCell(g));

  // Cell 15 stays pure white for vertex-colored non-sign parts.
  paintCell(ATLAS_CELLS.white, () => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, CELL_PX, CELL_PX);
  });

  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.name = 'landmark_craft signage_atlas';
  tex.colorSpace = SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the shared 256x256 Korean shopfront awning stripe texture.
 * Multiplies cleanly with per-instance aTint color for striped & subtle-ribbed commercial awnings.
 */
export function createAwningStripeTexture(): Texture {
  const size = 256;
  const surface = createSurface(size, size);
  if (!surface) {
    const fallback = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    fallback.name = 'landmark_craft awning_stripe_fallback';
    fallback.needsUpdate = true;
    return fallback;
  }

  const { canvas, ctx: g } = surface;
  // Soft alternating bright/tinted awning fabric stripes
  const stripeW = 32;
  for (let x = 0; x < size; x += stripeW) {
    const even = (x / stripeW) % 2 === 0;
    g.fillStyle = even ? '#f8f6f2' : '#bcc0c4';
    g.fillRect(x, 0, stripeW, size);
  }
  // Subtle canvas weave & seam lines
  g.fillStyle = 'rgba(0, 0, 0, 0.08)';
  for (let x = 0; x < size; x += stripeW) {
    g.fillRect(x, 0, 2, size);
  }
  // Bottom valance hem shadow band
  g.fillStyle = 'rgba(0, 0, 0, 0.14)';
  g.fillRect(0, size - 24, size, 24);
  g.fillStyle = 'rgba(255, 255, 255, 0.22)';
  g.fillRect(0, size - 28, size, 4);

  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.name = 'landmark_craft awning_stripe';
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
