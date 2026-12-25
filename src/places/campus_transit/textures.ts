/**
 * Paint of the three buses in one atlas, and a mask that says what shines: red the destination boards, green the lit cabin,
 * blue the lamp glass. Without a canvas, as in Node, both are small plain textures.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { ATLAS_SIZE, LIVERY_HEIGHT, LIVERY_ROW, PANELS, SHAPES, SKIRT_Y, SWATCHES, swatchRect } from './geometry.ts';
import type { BusShape, Rect, Swatch } from './geometry.ts';
import { LINES } from './routes.ts';
import type { TransitLineId } from './routes.ts';

export interface Livery { readonly body: string; readonly lower: string; readonly accent: string; readonly number: string; readonly service: string }
export const LIVERIES: Readonly<Record<TransitLineId, Livery>> = {
  ku_shuttle: { body: '#f4ecd8', lower: '#8b0029', accent: '#8b0029', number: '', service: '고려대학교' },
  seoul_273: { body: '#3f9b35', lower: '#2f7d29', accent: '#ffffff', number: '273', service: '지선' },
  seoul_144: { body: '#1f5fb4', lower: '#174b91', accent: '#ffffff', number: '144', service: '간선' },
};
const FONT = '"Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const GLASS = '#141b20', FRAME = '#0b0d0f', AMBER = '#ffb52e';
const LED = '#ff0000', CABIN = '#009400', CEILING = '#00e000', WINDSCREEN = '#004800', LAMP = '#0000ff';
/** The mask is drawn at half the size of the paint. */
const MASK_SCALE = 0.5;

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
interface Sheet { readonly canvas: HTMLCanvasElement | OffscreenCanvas; readonly pen: Pen }
function sheet(size: number): Sheet | null {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : null;
  const pen = canvas?.getContext('2d') as Pen | null | undefined;
  return canvas && pen ? { canvas, pen } : null;
}

/** Draws on paint and mask together. Positions are metres on one side of a bus. */
class Wall {
  readonly paint: Pen; readonly mask: Pen;
  readonly rect: Rect; readonly long: number; readonly tall: number; readonly flip: boolean;
  constructor(paint: Pen, mask: Pen, rect: Rect, long: number, tall: number, flip = false) {
    this.paint = paint; this.mask = mask; this.rect = rect; this.long = long; this.tall = tall; this.flip = flip;
  }
  px(x: number): number { const u = x / this.long; return this.rect.x + this.rect.w * (this.flip ? 1 - u : u); }
  py(y: number): number { return this.rect.y + this.rect.h * (1 - (y - SKIRT_Y) / (this.tall - SKIRT_Y)); }
  get scale(): number { return this.rect.h / (this.tall - SKIRT_Y); }
  /** x0, x1 along the wall, y0, y1 above the road */
  fill(x0: number, x1: number, y0: number, y1: number, colour: string, glow = '', round = 0): void {
    const a = Math.min(this.px(x0), this.px(x1)), w = Math.abs(this.px(x1) - this.px(x0)), t = this.py(y1), h = this.py(y0) - t;
    for (const [pen, c] of [[this.paint, colour], [this.mask, glow || '#000000']] as const) { pen.fillStyle = c; pen.beginPath(); pen.roundRect(a, t, w, h, round * this.scale); pen.fill(); }
  }
  disc(x: number, y: number, r: number, colour: string, glow = ''): void {
    for (const [pen, c] of [[this.paint, colour], [this.mask, glow || '#000000']] as const) { pen.fillStyle = c; pen.beginPath(); pen.ellipse(this.px(x), this.py(y), (r * this.rect.w) / this.long, r * this.scale, 0, 0, Math.PI * 2); pen.fill(); }
  }
  write(text: string, x: number, y: number, size: number, colour: string, weight = 800, most = 99): void {
    const p = this.paint; p.fillStyle = colour; p.font = weight + ' ' + (size * this.scale).toFixed(1) + 'px ' + FONT; p.textAlign = 'center'; p.textBaseline = 'middle';
    p.fillText(text, this.px(x), this.py(y), most * this.scale);
  }
  clipped(draw: () => void): void {
    for (const p of [this.paint, this.mask]) { p.save(); p.beginPath(); p.rect(this.rect.x, this.rect.y, this.rect.w, this.rect.h); p.clip(); }
    draw();
    for (const p of [this.paint, this.mask]) p.restore();
  }
}

/** A window with seats and heads behind the glass. Only the glass above the seats is lit. */
function pane(w: Wall, x0: number, x1: number, y0: number, y1: number, seed: number): void {
  w.fill(x0, x1, y0, y1, FRAME, '', 0.07);
  w.fill(x0 + 0.04, x1 - 0.04, y0 + 0.04, y1 - 0.04, GLASS, CABIN, 0.05);
  w.fill(x0 + 0.04, x1 - 0.04, y1 - 0.3, y1 - 0.04, '#25313a', CEILING, 0.05);
  for (let x = x0 + 0.38, i = 0; x < x1 - 0.25; x += 0.72, i++) {
    w.fill(x - 0.21, x + 0.21, y0 + 0.05, y0 + 0.36, '#20262b', '', 0.05);
    if ((seed * 7 + i * 5) % 3 !== 0) { w.disc(x, y0 + 0.5, 0.12, '#1c1815'); w.fill(x - 0.19, x + 0.19, y0 + 0.05, y0 + 0.38, ['#2c3440', '#40302e', '#37392c'][(seed + i) % 3]!, '', 0.08); }
  }
}

function side(w: Wall, s: BusShape, l: Livery, right: boolean, shuttle: boolean): void {
  const L = s.length, H = s.height, low = 1.18, high = H - 0.62;
  w.fill(0, L, SKIRT_Y, H, l.body);
  if (shuttle) {
    w.fill(0, L, SKIRT_Y, 0.98, l.lower);
    w.fill(0, L, 1.02, 1.06, l.accent);
    w.fill(0, L, H - 0.3, H - 0.22, l.accent);
  } else {
    w.fill(0, L, SKIRT_Y, 0.52, l.lower);
    w.fill(0, L, H - 0.24, H - 0.2, l.lower);
  }
  for (let x = 1.4; x < L; x += 1.4) w.fill(x, x + 0.012, 0.34, low - 0.1, 'rgba(0,0,0,0.22)');
  w.fill(0.02, L - 0.4, low - 0.05, high + 0.05, FRAME, '', 0.1);
  const doors = right ? s.doors : [], stops = [0.1, ...doors.flat(), L - 0.5];
  for (let i = 0; i < stops.length; i += 2) {
    const a = stops[i]!, b = stops[i + 1]!, n = Math.max(1, Math.round((b - a) / 1.45));
    for (let k = 0; k < n && b - a > 0.3; k++) pane(w, a + ((b - a) * k) / n + 0.03, a + ((b - a) * (k + 1)) / n - 0.03, low, high, i * 3 + k);
  }
  for (const [a, b] of doors) {
    const mid = (a + b) / 2;
    w.fill(a, b, 0.36, high + 0.06, FRAME, '', 0.05);
    for (const [p, q] of [[a + 0.04, mid - 0.015], [mid + 0.015, b - 0.04]] as const) {
      w.fill(p, q, 0.42, high, shuttle ? l.lower : '#d7dadb', '', 0.04);
      w.fill(p + 0.06, q - 0.06, 0.62, high - 0.06, GLASS, CABIN, 0.04);
      w.fill(p + 0.06, q - 0.06, high - 0.4, high - 0.06, '#25313a', CEILING, 0.04);
    }
    w.fill(mid - 0.09, mid - 0.055, 0.95, 1.75, '#e8b92c'); w.fill(mid + 0.055, mid + 0.09, 0.95, 1.75, '#e8b92c');
  }
  for (const ahead of [s.frontAxle, s.rearAxle]) {
    const x = L / 2 - ahead, r = s.wheelRadius + 0.11;
    w.disc(x, s.wheelRadius, r + 0.05, 'rgba(0,0,0,0.45)'); w.disc(x, s.wheelRadius, r, '#070809');
  }
  for (const x of [0.25, L / 2 - s.frontAxle + 0.85, L - 0.2]) w.fill(x - 0.06, x + 0.06, 0.6, 0.65, '#e07a18');
  // Between the axles, and on the door side of a city bus between the front wheel and the middle door.
  const behind = L / 2 - s.frontAxle, at = ((right && !shuttle ? s.doors[1]![0] : L / 2 - s.rearAxle) + behind) / 2 + (right && !shuttle ? 0.3 : 0);
  if (shuttle) {
    w.write('고려대학교 순환 셔틀', at, 0.74, 0.3, '#f4ecd8', 800, 3);
    w.write('KOREA UNIVERSITY', L - 1.05, H - 0.41, 0.15, l.accent, 800, 1.7);
  } else {
    w.write(l.number, at, 0.84, 0.46, l.accent, 900, 1.2);
    w.write('서울 ' + l.service + '버스', L - 1.35, 0.95, 0.2, l.accent, 700, 1.6);
  }
}

function front(w: Wall, s: BusShape, l: Livery, shuttle: boolean): void {
  const W = s.width, H = s.height, mid = W / 2;
  w.fill(0, W, SKIRT_Y, H, l.body);
  w.fill(0, W, SKIRT_Y, shuttle ? 1.02 : 0.58, l.lower);
  w.fill(0.04, W - 0.04, 1.12, H - 0.18, FRAME, '', 0.16);
  w.fill(0.1, W - 0.1, 1.18, H - 0.6, GLASS, WINDSCREEN, 0.12);
  w.fill(0.1, W - 0.1, H - 1.05, H - 0.6, '#25313a', WINDSCREEN, 0.1);
  w.disc(W * 0.7, 1.62, 0.13, '#1c1815'); w.fill(W * 0.7 - 0.24, W * 0.7 + 0.24, 1.18, 1.5, '#27313e', '', 0.1);
  w.fill(0.2, 0.86, 1.24, 1.5, '#f6f6f2'); w.write(shuttle ? '셔틀' : l.number, 0.53, 1.37, 0.22, l.lower, 900, 0.6);
  w.fill(mid - 0.42, mid + 0.42, 0.62, 0.8, '#101214', '', 0.03);
  for (let y = 0.64; y < 0.79; y += 0.045) w.fill(mid - 0.4, mid + 0.4, y, y + 0.012, '#3b4043');
  if (shuttle) w.write('KU', mid, 0.93, 0.2, '#f4ecd8', 900); else w.write(l.number, mid, 0.95, 0.24, l.accent, 900);
  w.fill(mid - 0.28, mid + 0.28, 0.4, 0.54, shuttle ? '#f3f3ee' : '#f2c21a', '', 0.02); w.write(shuttle ? '고려 1905' : '서울 74사 ' + l.number, mid, 0.47, 0.1, '#17191b', 800, 0.52);
  for (const x of [0.5, W - 0.5]) {
    w.fill(x - 0.23, x + 0.23, 0.63, 0.98, '#0f1113', '', 0.05);
    w.fill(x - 0.17, x + 0.17, 0.775, 0.945, '#cfd6da', LAMP, 0.04); w.fill(x - 0.17, x + 0.17, 0.665, 0.735, '#8a5a20', '', 0.02);
  }
}

function rear(w: Wall, s: BusShape, l: Livery, shuttle: boolean): void {
  const W = s.width, H = s.height, mid = W / 2;
  w.fill(0, W, SKIRT_Y, H, l.body);
  if (shuttle) w.fill(0, W, SKIRT_Y, 1.02, l.lower);
  w.fill(0.3, W - 0.3, 1.62, H - 0.68, FRAME, '', 0.12); w.fill(0.36, W - 0.36, 1.68, H - 0.74, GLASS, CABIN, 0.1);
  w.fill(mid - 0.62, mid + 0.62, 0.62, 1.18, 'rgba(0,0,0,0.35)', '', 0.03);
  for (let y = 0.67; y < 1.15; y += 0.07) w.fill(mid - 0.58, mid + 0.58, y, y + 0.025, 'rgba(0,0,0,0.6)');
  w.write(shuttle ? '고려대학교 셔틀' : l.number, mid, 1.4, shuttle ? 0.2 : 0.32, l.accent, 900, 1.5);
  w.fill(mid - 0.28, mid + 0.28, 0.4, 0.54, shuttle ? '#f3f3ee' : '#f2c21a', '', 0.02); w.write(shuttle ? '고려 1905' : '서울 74사 ' + l.number, mid, 0.47, 0.1, '#17191b', 800, 0.52);
  for (const x of [0.5, W - 0.5]) {
    w.fill(x - 0.14, x + 0.14, 0.72, 1.24, '#0f1113', '', 0.04);
    w.fill(x - 0.1, x + 0.1, 0.94, 1.18, '#6d1116', LAMP, 0.02); w.fill(x - 0.1, x + 0.1, 0.775, 0.905, '#8a5a20', '', 0.02);
  }
}

function led(paint: Pen, mask: Pen, r: Rect, text: string): void {
  for (const [pen, back, ink] of [[paint, '#0a0705', AMBER], [mask, '#000000', LED]] as const) {
    pen.fillStyle = back; pen.fillRect(r.x, r.y, r.w, r.h);
    pen.fillStyle = ink; pen.textAlign = 'center'; pen.textBaseline = 'middle';
    let size = 92;
    do pen.font = '800 ' + size + 'px ' + FONT; while (pen.measureText(text).width > r.w - 28 && (size -= 2) > 30);
    pen.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + 3, r.w - 20);
    // Gaps between the diodes.
    pen.fillStyle = 'rgba(0,0,0,0.34)';
    for (let x = r.x; x < r.x + r.w; x += 5) pen.fillRect(x, r.y, 1.2, r.h);
    for (let y = r.y; y < r.y + r.h; y += 5) pen.fillRect(r.x, y, r.w, 1.2);
  }
}

export interface TransitTextures { readonly map: Texture; readonly glow: Texture; readonly shade: Texture; dispose(): void }

const plain = (rgba: readonly number[], colour: boolean): DataTexture => {
  const t = new DataTexture(new Uint8Array(Array.from({ length: 16 }, () => rgba).flat()), 4, 4, RGBAFormat);
  t.colorSpace = colour ? SRGBColorSpace : NoColorSpace; t.needsUpdate = true;
  return t;
};
/** Dark in the middle, clear at the rim. */
function shadeTexture(): DataTexture {
  const n = 32, data = new Uint8Array(n * n * 4), soft = (v: number): number => { const t = Math.max(0, Math.min(1, (1 - Math.abs(v)) / 0.42)); return t * t * (3 - 2 * t); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[(j * n + i) * 4 + 3] = Math.round(165 * soft(((i + 0.5) / n) * 2 - 1) * soft(((j + 0.5) / n) * 2 - 1));
  const t = new DataTexture(data, n, n, RGBAFormat);
  t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

export function createTransitTextures(): TransitTextures {
  const a = sheet(ATLAS_SIZE), b = sheet(ATLAS_SIZE * MASK_SCALE), shade = shadeTexture();
  let map: Texture, glow: Texture;
  if (a && b) {
    a.pen.fillStyle = '#101214'; a.pen.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    b.pen.fillStyle = '#000000'; b.pen.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE); b.pen.scale(MASK_SCALE, MASK_SCALE);
    for (const line of LINES) {
      const s = SHAPES[line.id], l = LIVERIES[line.id], shuttle = line.id === 'ku_shuttle', top = LIVERY_ROW[line.id] * LIVERY_HEIGHT, at = (r: Rect): Rect => ({ ...r, y: r.y + top });
      const wall = (r: Rect, long: number, flip = false): Wall => new Wall(a.pen, b.pen, at(r), long, s.height, flip);
      const right = wall(PANELS.right, s.length, true), left = wall(PANELS.left, s.length), ahead = wall(PANELS.front, s.width), behind = wall(PANELS.rear, s.width);
      right.clipped(() => side(right, s, l, true, shuttle)); left.clipped(() => side(left, s, l, false, shuttle));
      ahead.clipped(() => front(ahead, s, l, shuttle)); behind.clipped(() => rear(behind, s, l, shuttle));
      const roof = at(PANELS.roof); a.pen.fillStyle = shuttle ? '#efe7d4' : l.body; a.pen.fillRect(roof.x, roof.y, roof.w, roof.h);
      a.pen.fillStyle = 'rgba(0,0,0,0.14)'; for (let y = 30; y < roof.h; y += 40) a.pen.fillRect(roof.x + 14, roof.y + y, roof.w - 28, 3);
      led(a.pen, b.pen, at(PANELS.led), line.led);
      const tones: Record<Swatch, string> = { black: '#08090a', trim: '#1d2023', paint: l.body, mirror: '#9fb0ba', cooler: '#d5d6d2', under: '#0c0d0e' };
      for (const name of SWATCHES) { const r = at(swatchRect(name)); a.pen.fillStyle = tones[name]; a.pen.fillRect(r.x, r.y, r.w, r.h); }
    }
    map = new CanvasTexture(a.canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
    glow = new CanvasTexture(b.canvas); glow.colorSpace = NoColorSpace; glow.anisotropy = 4;
    for (const t of [map, glow]) { t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; }
  } else { map = plain([139, 0, 41, 255], true); glow = plain([0, 0, 0, 255], false); }
  map.name = 'campus_transit.paint'; glow.name = 'campus_transit.glow'; shade.name = 'campus_transit.shade';
  return { map, glow, shade, dispose() { map.dispose(); glow.dispose(); shade.dispose(); } };
}
