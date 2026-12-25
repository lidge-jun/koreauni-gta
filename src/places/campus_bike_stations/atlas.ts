/**
 * Lettering of 'campus_bike_stations': one picture of 1024 x 512 with the title of the service, six station names and the instructions,
 * and a second one of the same layout that says how strongly the LEDs behind the sheet shine through.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { BIKE_STATIONS, GREEN } from './sites.ts';
import type { BikeStation } from './sites.ts';

export const ATLAS_W = 1024;
export const ATLAS_H = 512;
/** Part of the atlas in pixels from its top left corner. */
export type Part = readonly [x: number, y: number, w: number, h: number];

export const GUIDE_PART: Part = [0, 0, 340, 512];
export const TITLE_PART: Part = [340, 384, 512, 128];
const NAME_W = 342;
const NAME_H = 128;
export const namePart = (i: number): Part => [340 + (i % 2) * NAME_W, Math.floor(i / 2) * NAME_H, NAME_W, NAME_H];
/** From the first name to name i, in texture coordinates. */
export const nameShift = (i: number): readonly [u: number, v: number] => [((i % 2) * NAME_W) / ATLAS_W, (-Math.floor(i / 2) * NAME_H) / ATLAS_H];

/** Edges of a part as texture coordinates, u to the right and v up. The inset keeps the neighbours out of the smaller mipmaps. */
export function partUv([x, y, w, h]: Part, inset = 2): { u0: number; u1: number; v0: number; v1: number } {
  return { u0: (x + inset) / ATLAS_W, u1: (x + w - inset) / ATLAS_W, v0: 1 - (y + h - inset) / ATLAS_H, v1: 1 - (y + inset) / ATLAS_H };
}

export const SERVICE_NAME = '서울자전거 따릉이';
export const GUIDE_LINES = [
  ['앱에서 이용권 구매', '일일권 1시간 1,000원'],
  ['QR 스캔 후 잠금 해제', '안장과 브레이크 확인'],
  ['가까운 대여소에 반납', '잠금 레버를 끝까지'],
] as const;
const GUIDE_TITLE = '이용 안내';
const GUIDE_FOOT = '만 13세 이상 · 문의 1599-0120';

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
interface Surface { readonly canvas: OffscreenCanvas | HTMLCanvasElement; readonly g: Canvas2D }

/** Fonts of the user interface first, then what common systems have. */
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
const PAPER = '#fbfdfa';
const INK = '#1f2723';
const PALE = '#5d6a62';

function surface(): Surface | null {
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

/** A step-through bicycle in one stroke colour. x, y is the middle of the ground line, s the length in pixels. */
function bicycle(g: Canvas2D, x: number, y: number, s: number, color: string): void {
  const r = s * 0.2;
  const [back, front, hub] = [x - s * 0.29, x + s * 0.29, y - r];
  g.strokeStyle = color;
  g.lineWidth = s * 0.055;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const c of [back, front]) {
    g.beginPath();
    g.arc(c, hub, r, 0, Math.PI * 2);
    g.stroke();
  }
  const line = (points: readonly (readonly [number, number])[]): void => {
    g.beginPath();
    points.forEach(([u, v], i) => { if (i === 0) g.moveTo(x + u * s, y - v * s); else g.lineTo(x + u * s, y - v * s); });
    g.stroke();
  };
  line([[-0.29, 0.2], [0, 0.17], [0.2, 0.47], [0.29, 0.2]]);
  line([[-0.29, 0.2], [-0.13, 0.42], [0, 0.17]]);
  line([[-0.2, 0.5], [-0.06, 0.5]]);
  line([[-0.13, 0.5], [-0.13, 0.42]]);
  line([[0.2, 0.47], [0.17, 0.6], [0.08, 0.6]]);
}

function paint(g: Canvas2D, stations: readonly BikeStation[]): void {
  const fill = (color: string, x: number, y: number, w: number, h: number): void => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  const write = (words: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign, width: number, weight = 700): void => {
    g.font = weight + ' ' + size + 'px ' + SANS;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(words, x, y, width);
  };
  fill(PAPER, 0, 0, ATLAS_W, ATLAS_H);

  const [gx, gy, gw, gh] = GUIDE_PART;
  fill(GREEN, gx, gy, gw, 74);
  write(GUIDE_TITLE, gx + 24, gy + 39, 36, '#ffffff', 'left', gw - 130);
  bicycle(g, gx + gw - 58, gy + 60, 72, '#ffffff');
  GUIDE_LINES.forEach(([what, note], i) => {
    const y = gy + 134 + i * 108;
    g.fillStyle = GREEN;
    g.beginPath();
    g.arc(gx + 44, y, 23, 0, Math.PI * 2);
    g.fill();
    write(String(i + 1), gx + 44, y + 2, 28, '#ffffff', 'center', 40);
    write(what, gx + 80, y - 13, 26, INK, 'left', gw - 96);
    write(note, gx + 80, y + 20, 20, PALE, 'left', gw - 96, 500);
    if (i > 0) fill('#dbe5de', gx + 24, y - 56, gw - 48, 2);
  });
  fill('#2b322f', gx, gy + gh - 58, gw, 58);
  write(GUIDE_FOOT, gx + gw / 2, gy + gh - 28, 20, '#ffffff', 'center', gw - 30, 600);

  stations.forEach((s, i) => {
    const [x, y, w, h] = namePart(i);
    fill(PAPER, x, y, w, h);
    fill(GREEN, x, y, 12, h);
    write(s.number, x + 30, y + 37, 36, GREEN, 'left', w - 44);
    write(s.name, x + 30, y + 87, 42, INK, 'left', w - 44);
  });

  const [tx, ty, tw, th] = TITLE_PART;
  fill(GREEN, tx, ty, tw, th);
  bicycle(g, tx + 66, ty + 94, 96, '#ffffff');
  write(SERVICE_NAME, tx + 128, ty + th / 2 + 3, 46, '#ffffff', 'left', tw - 148);
}

/** The sheet itself, darker towards its edges, where the LEDs behind it are further away. */
function backlight(g: Canvas2D, sheet: Surface['canvas'], stations: readonly BikeStation[]): void {
  g.globalCompositeOperation = 'source-over';
  g.drawImage(sheet, 0, 0);
  g.globalCompositeOperation = 'multiply';
  for (const [x, y, w, h] of [GUIDE_PART, TITLE_PART, ...stations.map((_, i) => namePart(i))]) {
    for (const [x1, y1] of [[x + w, y], [x, y + h]] as const) {
      const fade = g.createLinearGradient(x, y, x1, y1);
      for (const [at, tone] of [[0, '#8c8c8c'], [0.18, '#f2f2f2'], [0.5, '#ffffff'], [0.82, '#f2f2f2'], [1, '#8c8c8c']] as const) fade.addColorStop(at, tone);
      g.fillStyle = fade;
      g.fillRect(x, y, w, h);
    }
  }
  g.globalCompositeOperation = 'source-over';
}

export interface StationAtlas {
  readonly map: Texture;
  readonly emissiveMap: Texture;
  /** True when the pictures are really drawn, false for the plain stand-ins of a place without a canvas. */
  readonly painted: boolean;
  /** Draws again, once the fonts of the game have arrived. */
  repaint(): void;
}

export function createStationAtlas(stations: readonly BikeStation[] = BIKE_STATIONS): StationAtlas {
  const sheet = surface();
  const light = sheet && surface();
  const picture = (s: Surface | null, name: string): Texture => {
    const t = s
      ? new CanvasTexture(s.canvas as HTMLCanvasElement)
      : new DataTexture(new Uint8Array([228, 240, 230, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    t.name = 'campus_bike_stations.' + name;
    t.colorSpace = SRGBColorSpace;
    if (s) {
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 8;
    }
    return t;
  };
  const map = picture(light && sheet, 'atlas');
  const emissiveMap = picture(light, 'backlight');
  const repaint = (): void => {
    if (sheet && light) {
      paint(sheet.g, stations);
      backlight(light.g, sheet.canvas, stations);
    }
    map.needsUpdate = true;
    emissiveMap.needsUpdate = true;
  };
  repaint();
  return { map, emissiveMap, painted: light !== null, repaint };
}
