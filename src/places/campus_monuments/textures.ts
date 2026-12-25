/**
 * Procedural Korean CanvasTexture generators for `campus_monuments` (0 MB external assets):
 *   1. 4.18 기념탑 bronze relief plaque (diffuse + subtle warm night emissive mask)
 *   2. Shared 3x2 Korean directional wayfinding atlas for all 6 granite steles
 *      (정문 · 본관 · 중앙도서관 · 민주광장 · 안암역 · LG-POSCO경영관)
 *
 * Gracefully falls back to compact DataTextures in headless Node test environments.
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
import { WAYFINDING_STELE_SITES } from './sites.ts';
import type { WayfindingSteleSite } from './sites.ts';

export const KU_CRIMSON_HEX = '#862633';
export const BRONZE_GOLD_HEX = '#d4af57';

const FONT_STACK =
  '"Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

const ATLAS_COLS = 3;
const ATLAS_ROWS = 2;
const CELL_W = 340;
const CELL_H = 512;
const ATLAS_W = ATLAS_COLS * CELL_W; // 1020
const ATLAS_H = ATLAS_ROWS * CELL_H; // 1024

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

function makeFallbackTexture(name: string, r: number, g: number, b: number, a = 255): DataTexture {
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = a;
  }
  const tex = new DataTexture(data, 4, 4, RGBAFormat, UnsignedByteType);
  tex.name = name;
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface TexturePair {
  readonly map: Texture;
  readonly emissiveMap: Texture;
}

/**
 * UV rectangle [u0, v0, u1, v1] for cell index 0..5 in the 3x2 directional stele atlas
 * (using standard CanvasTexture flipY = true coordinates where v=1 is top).
 */
export function wayfindingCellUv(cellIndex: number): readonly [number, number, number, number] {
  const idx = Math.max(0, Math.min(ATLAS_COLS * ATLAS_ROWS - 1, Math.floor(cellIndex)));
  const col = idx % ATLAS_COLS;
  const row = Math.floor(idx / ATLAS_COLS);
  const padU = 0.008;
  const padV = 0.008;
  const u0 = col / ATLAS_COLS + padU;
  const u1 = (col + 1) / ATLAS_COLS - padU;
  const v1 = 1 - row / ATLAS_ROWS - padV;
  const v0 = 1 - (row + 1) / ATLAS_ROWS + padV;
  return [u0, v0, u1, v1];
}

/** Builds bronze relief diffuse + subtle engraved gold emissive textures for the 4.18 기념탑. */
export function createMonumentPlaqueTextures(): TexturePair {
  const size = 512;
  const diffuseSurf = createCanvasSurface(size, size);
  const emissiveSurf = createCanvasSurface(size, size);

  if (!diffuseSurf || !emissiveSurf) {
    return {
      map: makeFallbackTexture('campus_monuments.418_plaque_map_fallback', 74, 58, 42),
      emissiveMap: makeFallbackTexture('campus_monuments.418_plaque_emissive_fallback', 95, 74, 38),
    };
  }

  const g = diffuseSurf.ctx;
  // Patinated dark bronze plate background
  g.fillStyle = '#2d241c';
  g.fillRect(0, 0, size, size);

  // Subtle horizontal hammered bronze grain
  for (let y = 0; y < size; y += 8) {
    g.fillStyle = y % 16 === 0 ? 'rgba(255, 224, 165, 0.04)' : 'rgba(0, 0, 0, 0.08)';
    g.fillRect(0, y, size, 4);
  }

  // Double raised bronze border frame
  g.strokeStyle = '#a88446';
  g.lineWidth = 10;
  g.strokeRect(18, 18, size - 36, size - 36);
  g.strokeStyle = '#6f552b';
  g.lineWidth = 4;
  g.strokeRect(32, 32, size - 64, size - 64);

  // Stylized relief flame / torch emblem at top center
  g.fillStyle = '#c89e4e';
  g.beginPath();
  g.moveTo(256, 62);
  g.quadraticCurveTo(290, 108, 274, 152);
  g.quadraticCurveTo(256, 170, 238, 152);
  g.quadraticCurveTo(222, 108, 256, 62);
  g.closePath();
  g.fill();

  g.fillStyle = '#e7c678';
  g.beginPath();
  g.moveTo(256, 86);
  g.quadraticCurveTo(274, 118, 264, 144);
  g.quadraticCurveTo(256, 154, 248, 144);
  g.quadraticCurveTo(238, 118, 256, 86);
  g.closePath();
  g.fill();

  // Commemorative Korean inscription
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#e9cb82';
  g.font = `900 46px ${FONT_STACK}`;
  g.fillText('4 · 18 기념탑', 256, 226);

  g.fillStyle = '#c6a55f';
  g.font = `700 24px ${FONT_STACK}`;
  g.fillText('1960년 4월 18일 고대생 의거', 256, 282);

  // Horizontal bronze divider bar
  g.fillStyle = '#a88446';
  g.fillRect(88, 314, size - 176, 4);

  g.fillStyle = '#dfd0ab';
  g.font = `700 26px ${FONT_STACK}`;
  g.fillText('자유 · 정의 · 진리', 256, 360);

  g.fillStyle = '#b49a6a';
  g.font = `600 18px ${FONT_STACK}`;
  g.fillText('LIBERTAS · JUSTITIA · VERITAS', 256, 404);
  g.fillText('KOREA UNIVERSITY', 256, 442);

  // Emissive mask (only warm bronze inscription & torch relief pick up night uplighting)
  const eg = emissiveSurf.ctx;
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, size, size);
  eg.fillStyle = '#ffcb74';
  eg.beginPath();
  eg.arc(256, 118, 36, 0, Math.PI * 2);
  eg.fill();
  eg.textAlign = 'center';
  eg.textBaseline = 'middle';
  eg.fillStyle = '#ffd994';
  eg.font = `900 46px ${FONT_STACK}`;
  eg.fillText('4 · 18 기념탑', 256, 226);
  eg.fillStyle = '#c89b52';
  eg.font = `700 26px ${FONT_STACK}`;
  eg.fillText('자유 · 정의 · 진리', 256, 360);

  const map = new CanvasTexture(diffuseSurf.canvas as HTMLCanvasElement);
  map.name = 'campus_monuments.418_plaque_map';
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const emissiveMap = new CanvasTexture(emissiveSurf.canvas as HTMLCanvasElement);
  emissiveMap.name = 'campus_monuments.418_plaque_emissive';
  emissiveMap.colorSpace = SRGBColorSpace;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

function drawSteleCell(g: Canvas2D, site: WayfindingSteleSite, emissiveOnly: boolean): void {
  if (emissiveOnly) {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, CELL_W, CELL_H);
  } else {
    // Dark honed granite / bronze engraved inset plate
    g.fillStyle = '#1f2226';
    g.fillRect(0, 0, CELL_W, CELL_H);

    // Outer light granite bevel frame
    g.strokeStyle = '#c8c3ba';
    g.lineWidth = 10;
    g.strokeRect(5, 5, CELL_W - 10, CELL_H - 10);

    // KU Crimson header banner
    g.fillStyle = KU_CRIMSON_HEX;
    g.fillRect(10, 10, CELL_W - 20, 96);

    // Gold hairline accent
    g.fillStyle = BRONZE_GOLD_HEX;
    g.fillRect(10, 106, CELL_W - 20, 5);
  }

  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Header text
  g.fillStyle = emissiveOnly ? '#ffdcb0' : '#ffffff';
  g.font = `800 26px ${FONT_STACK}`;
  g.fillText(site.hubKr, CELL_W / 2, 46, CELL_W - 34);

  g.fillStyle = emissiveOnly ? '#c99b62' : '#f0d8a8';
  g.font = `700 14px ${FONT_STACK}`;
  g.fillText(site.hubEn, CELL_W / 2, 82, CELL_W - 34);

  // 4 directional destination rows
  const startY = 148;
  const rowH = 82;
  for (let i = 0; i < site.directions.length; i++) {
    const dir = site.directions[i]!;
    const cy = startY + i * rowH;

    if (!emissiveOnly) {
      g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.02)';
      g.fillRect(18, cy - 32, CELL_W - 36, 66);
    }

    // Arrow badge
    g.fillStyle = emissiveOnly ? '#ffbe66' : BRONZE_GOLD_HEX;
    g.font = `900 30px ${FONT_STACK}`;
    g.textAlign = 'center';
    g.fillText(dir.arrow, 44, cy);

    // Korean destination name
    g.fillStyle = emissiveOnly ? '#fff0d6' : '#f6f3ec';
    g.font = `700 21px ${FONT_STACK}`;
    g.textAlign = 'left';
    g.fillText(dir.target, 70, cy - 8, CELL_W - 100);

    // Distance sub-label
    g.fillStyle = emissiveOnly ? '#b89460' : '#b7bec7';
    g.font = `600 15px ${FONT_STACK}`;
    g.fillText(dir.distanceLabel, 70, cy + 17, CELL_W - 100);
  }

  if (!emissiveOnly) {
    // Footer KU campus bar
    g.fillStyle = KU_CRIMSON_HEX;
    g.fillRect(10, CELL_H - 34, CELL_W - 20, 24);
    g.fillStyle = '#f4ead8';
    g.font = `700 13px ${FONT_STACK}`;
    g.textAlign = 'center';
    g.fillText('고려대학교 · KOREA UNIVERSITY', CELL_W / 2, CELL_H - 22, CELL_W - 30);
  }
}

/**
 * Builds the shared 3x2 Korean directional signage atlas (diffuse + subtle night emissive mask)
 * for all 6 campus wayfinding steles in a single GPU texture pair.
 */
export function createWayfindingAtlasTextures(
  sites: readonly WayfindingSteleSite[] = WAYFINDING_STELE_SITES,
): TexturePair {
  const diffuseSurf = createCanvasSurface(ATLAS_W, ATLAS_H);
  const emissiveSurf = createCanvasSurface(ATLAS_W, ATLAS_H);

  if (!diffuseSurf || !emissiveSurf) {
    return {
      map: makeFallbackTexture('campus_monuments.wayfinding_atlas_map_fallback', 36, 40, 46),
      emissiveMap: makeFallbackTexture('campus_monuments.wayfinding_atlas_emissive_fallback', 235, 195, 130),
    };
  }

  const paintAll = (g: Canvas2D, emissiveOnly: boolean): void => {
    g.fillStyle = emissiveOnly ? '#000000' : '#1f2226';
    g.fillRect(0, 0, ATLAS_W, ATLAS_H);

    for (const site of sites) {
      const col = site.cellIndex % ATLAS_COLS;
      const row = Math.floor(site.cellIndex / ATLAS_COLS);
      g.save();
      g.translate(col * CELL_W, row * CELL_H);
      g.beginPath();
      g.rect(0, 0, CELL_W, CELL_H);
      g.clip();
      drawSteleCell(g, site, emissiveOnly);
      g.restore();
    }
  };

  paintAll(diffuseSurf.ctx, false);
  paintAll(emissiveSurf.ctx, true);

  const map = new CanvasTexture(diffuseSurf.canvas as HTMLCanvasElement);
  map.name = 'campus_monuments.wayfinding_atlas_map';
  map.colorSpace = SRGBColorSpace;
  map.minFilter = LinearFilter;
  map.magFilter = LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const emissiveMap = new CanvasTexture(emissiveSurf.canvas as HTMLCanvasElement);
  emissiveMap.name = 'campus_monuments.wayfinding_atlas_emissive';
  emissiveMap.colorSpace = SRGBColorSpace;
  emissiveMap.minFilter = LinearFilter;
  emissiveMap.magFilter = LinearFilter;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}
