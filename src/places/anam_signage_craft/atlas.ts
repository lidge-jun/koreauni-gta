/**
 * One picture with every sign: two rows of 16 tall light box faces and below them 12 posters. 2048 x 1024.
 * Without a canvas, as in Node, it is a tiny plain texture. The pictures are simple drawings of our own, no logo of a real shop is copied.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { familyOf } from './fonts.ts';
import type { SignFont } from './fonts.ts';
import { BLADES, LOOKS, THEMES } from './sites.ts';
import type { BladeSite, Icon, Poster, Theme } from './sites.ts';

export const ATLAS_WIDTH = 2048, ATLAS_HEIGHT = 1024;
/** Left, lower edge, width, height, all 0..1 of the picture. */
export type Cell = readonly [number, number, number, number];
export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

const COLUMNS = 16, BLADE_W = 128, BLADE_H = 384, POSTER_W = 170, POSTER_H = 256;
/** Cut off all around, so that the neighbours do not shine in from the smaller copies of the picture. */
const INSET = 2;
const cell = (b: Box): Cell => [(b.x + INSET) / ATLAS_WIDTH, 1 - (b.y + b.h - INSET) / ATLAS_HEIGHT, (b.w - INSET * 2) / ATLAS_WIDTH, (b.h - INSET * 2) / ATLAS_HEIGHT];
const bladeBox = (i: number): Box => ({ x: (i % COLUMNS) * BLADE_W, y: Math.floor(i / COLUMNS) * BLADE_H, w: BLADE_W, h: BLADE_H });
const THEME_NAMES = Object.keys(THEMES) as Theme[];
const posterBox = (t: Theme): Box => ({ x: THEME_NAMES.indexOf(t) * POSTER_W, y: BLADE_H * 2, w: POSTER_W, h: POSTER_H });
/** i: place in BLADES. */
export const bladeCell = (i: number): Cell => cell(bladeBox(i));
export const posterCell = (t: Theme): Cell => cell(posterBox(t));

const TAU = Math.PI * 2;
/** Same marks in every run. */
const dice = (seed: number) => (): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function setFont(p: Pen, font: SignFont, px: number): void { p.font = px.toFixed(1) + 'px ' + familyOf(font); }
/** One line around x, y, made smaller until it fits. Returns the size that was used. */
function line(p: Pen, text: string, x: number, y: number, px: number, room: number, font: SignFont, align: CanvasTextAlign = 'center'): number {
  setFont(p, font, px);
  const wide = p.measureText(text).width;
  if (wide > room) { px *= room / wide; setFont(p, font, px); }
  p.textAlign = align; p.textBaseline = 'middle'; p.fillText(text, x, y);
  return px;
}

/** Small pictogram, s high, around x, y, in one colour with cut-outs in the colour of the ground. */
function icon(p: Pen, kind: Icon, x: number, y: number, s: number, ink: string, ground: string): void {
  p.save(); p.translate(x, y); p.scale(s, s); p.fillStyle = p.strokeStyle = ink; p.lineWidth = 0.07; p.lineCap = p.lineJoin = 'round';
  const fill = (f: () => void): void => { p.beginPath(); f(); p.fill(); }, draw = (f: () => void): void => { p.beginPath(); f(); p.stroke(); };
  const cut = (f: () => void): void => { p.fillStyle = p.strokeStyle = ground; f(); p.fillStyle = p.strokeStyle = ink; };
  const steam = (from: number): void => { for (const k of [-0.15, 0.02, 0.19]) draw(() => { p.moveTo(k, from); p.bezierCurveTo(k + 0.09, from - 0.09, k - 0.09, from - 0.17, k, from - 0.27); }); };
  switch (kind) {
    case 'cup': fill(() => { p.moveTo(-0.33, -0.08); p.lineTo(0.21, -0.08); p.bezierCurveTo(0.21, 0.24, 0.1, 0.34, -0.06, 0.34); p.bezierCurveTo(-0.22, 0.34, -0.33, 0.24, -0.33, -0.08); }); draw(() => p.arc(0.22, 0.07, 0.11, -1.4, 1.7)); draw(() => { p.moveTo(-0.38, 0.43); p.lineTo(0.28, 0.43); }); steam(-0.17); break;
    case 'bowl': fill(() => { p.moveTo(-0.44, 0); p.lineTo(0.44, 0); p.bezierCurveTo(0.42, 0.26, 0.25, 0.38, 0.15, 0.4); p.lineTo(-0.15, 0.4); p.bezierCurveTo(-0.25, 0.38, -0.42, 0.26, -0.44, 0); }); steam(-0.1); break;
    case 'noodle': fill(() => { p.moveTo(-0.44, 0.04); p.lineTo(0.44, 0.04); p.bezierCurveTo(0.42, 0.28, 0.25, 0.4, 0.15, 0.42); p.lineTo(-0.15, 0.42); p.bezierCurveTo(-0.25, 0.4, -0.42, 0.28, -0.44, 0.04); }); for (const k of [-0.22, -0.08, 0.06]) draw(() => { p.moveTo(k, 0); p.bezierCurveTo(k + 0.08, -0.1, k - 0.05, -0.18, k + 0.03, -0.3); }); p.lineWidth = 0.05; draw(() => { p.moveTo(-0.34, -0.44); p.lineTo(0.36, -0.16); }); draw(() => { p.moveTo(-0.36, -0.32); p.lineTo(0.38, -0.08); }); break;
    case 'chicken': fill(() => p.ellipse(-0.1, 0.1, 0.31, 0.24, -0.7, 0, TAU)); p.lineWidth = 0.1; draw(() => { p.moveTo(0.1, -0.1); p.lineTo(0.31, -0.3); }); fill(() => { p.arc(0.28, -0.38, 0.08, 0, TAU); p.arc(0.38, -0.28, 0.08, 0, TAU); }); cut(() => { p.lineWidth = 0.04; draw(() => p.arc(-0.13, 0.12, 0.16, 2.6, 4)); }); break;
    case 'beer': fill(() => p.rect(-0.28, -0.16, 0.42, 0.58)); fill(() => { p.arc(-0.21, -0.2, 0.12, 0, TAU); p.arc(-0.05, -0.27, 0.14, 0, TAU); p.arc(0.09, -0.2, 0.12, 0, TAU); }); draw(() => p.arc(0.16, 0.12, 0.15, -1.5, 1.5)); cut(() => { p.lineWidth = 0.05; for (const k of [-0.17, -0.07, 0.03]) draw(() => { p.moveTo(k, 0); p.lineTo(k, 0.3); }); }); break;
    case 'cross': fill(() => { p.rect(-0.14, -0.42, 0.28, 0.84); p.rect(-0.42, -0.14, 0.84, 0.28); }); break;
    case 'mic': fill(() => p.arc(0.16, -0.22, 0.2, 0, TAU)); p.lineWidth = 0.17; draw(() => { p.moveTo(0.02, -0.06); p.lineTo(-0.28, 0.34); }); cut(() => { p.lineWidth = 0.04; draw(() => { p.moveTo(0, -0.2); p.lineTo(0.18, -0.03); }); }); break;
    case 'fish': fill(() => { p.ellipse(-0.06, 0, 0.34, 0.2, 0, 0, TAU); }); fill(() => { p.moveTo(0.2, 0); p.lineTo(0.46, -0.2); p.lineTo(0.4, 0); p.lineTo(0.46, 0.2); }); cut(() => { fill(() => p.arc(-0.24, -0.05, 0.035, 0, TAU)); p.lineWidth = 0.035; draw(() => p.arc(-0.28, 0, 0.17, -0.9, 0.9)); }); break;
    case 'ice': fill(() => { p.moveTo(-0.4, 0.06); p.lineTo(0.4, 0.06); p.lineTo(0.18, 0.36); p.lineTo(-0.18, 0.36); }); fill(() => { p.moveTo(-0.33, 0.01); p.bezierCurveTo(-0.3, -0.38, 0.3, -0.38, 0.33, 0.01); }); fill(() => p.arc(0.02, -0.34, 0.08, 0, TAU)); fill(() => p.rect(-0.16, 0.38, 0.32, 0.06)); break;
    case 'burger': fill(() => { p.moveTo(-0.4, -0.08); p.bezierCurveTo(-0.38, -0.44, 0.38, -0.44, 0.4, -0.08); }); fill(() => p.rect(-0.43, -0.01, 0.86, 0.12)); fill(() => { p.moveTo(-0.4, 0.18); p.lineTo(0.4, 0.18); p.lineTo(0.32, 0.38); p.lineTo(-0.32, 0.38); }); cut(() => { for (const [a, b] of [[-0.16, -0.22], [0.02, -0.28], [0.2, -0.2]] as const) fill(() => p.ellipse(a, b, 0.035, 0.02, 0.4, 0, TAU)); }); break;
    case 'meat': fill(() => p.ellipse(0, 0, 0.42, 0.29, -0.3, 0, TAU)); cut(() => { fill(() => p.ellipse(-0.13, 0.03, 0.09, 0.065, 0, 0, TAU)); p.lineWidth = 0.05; draw(() => { p.moveTo(0.02, -0.12); p.quadraticCurveTo(0.2, -0.1, 0.26, 0.04); }); }); break;
    case 'pot': fill(() => p.rect(-0.38, -0.02, 0.76, 0.1)); fill(() => { p.moveTo(-0.34, 0.1); p.lineTo(0.34, 0.1); p.bezierCurveTo(0.34, 0.34, 0.22, 0.4, 0, 0.4); p.bezierCurveTo(-0.22, 0.4, -0.34, 0.34, -0.34, 0.1); }); for (const e of [-1, 1]) draw(() => { p.moveTo(e * 0.38, 0.03); p.lineTo(e * 0.47, 0.03); }); steam(-0.1); break;
    case 'curry': fill(() => { p.moveTo(-0.46, 0.06); p.lineTo(0.34, 0.06); p.bezierCurveTo(0.3, 0.32, 0.1, 0.36, -0.06, 0.36); p.bezierCurveTo(-0.24, 0.36, -0.42, 0.3, -0.46, 0.06); }); draw(() => { p.moveTo(0.3, 0.12); p.quadraticCurveTo(0.46, 0.08, 0.44, -0.12); }); steam(-0.04); break;
    case 'dumpling': fill(() => { p.moveTo(-0.44, 0.2); p.bezierCurveTo(-0.4, -0.38, 0.4, -0.38, 0.44, 0.2); p.quadraticCurveTo(0, 0.4, -0.44, 0.2); }); cut(() => { p.lineWidth = 0.045; for (const k of [-0.22, -0.08, 0.08, 0.22]) draw(() => { p.moveTo(k * 0.7, -0.17); p.lineTo(k, 0.02); }); }); break;
    case 'pancake': fill(() => p.ellipse(0, 0.08, 0.46, 0.26, 0, 0, TAU)); cut(() => { p.lineWidth = 0.055; for (const k of [-0.24, -0.08, 0.08, 0.24]) draw(() => { p.moveTo(k - 0.06, 0.2); p.lineTo(k + 0.06, -0.04); }); }); steam(-0.24); break;
    case 'print': fill(() => p.rect(-0.42, -0.1, 0.84, 0.34)); fill(() => p.rect(-0.26, -0.42, 0.52, 0.28)); cut(() => fill(() => p.rect(-0.22, 0.1, 0.44, 0.3))); p.lineWidth = 0.05; draw(() => p.rect(-0.22, 0.1, 0.44, 0.32)); draw(() => { p.moveTo(-0.12, 0.22); p.lineTo(0.12, 0.22); p.moveTo(-0.12, 0.32); p.lineTo(0.06, 0.32); }); break;
    case 'rice': fill(() => { p.moveTo(0, -0.42); p.bezierCurveTo(0.2, -0.42, 0.46, 0.14, 0.4, 0.3); p.bezierCurveTo(0.34, 0.42, -0.34, 0.42, -0.4, 0.3); p.bezierCurveTo(-0.46, 0.14, -0.2, -0.42, 0, -0.42); }); cut(() => fill(() => p.rect(-0.15, 0.1, 0.3, 0.31))); break;
  }
  p.restore();
}

/** Face of a light box: pictogram, name stacked from top to bottom in one or two columns, and what the shop sells. */
function drawBlade(p: Pen, q: BladeSite, b: Box, seed: number): void {
  const look = LOOKS[q.look], { x, y, w, h } = b, mid = x + w / 2, r = dice(seed);
  p.save(); p.beginPath(); p.rect(x, y, w, h); p.clip();
  p.fillStyle = look.ground; p.fillRect(x, y, w, h);
  // The tubes behind the sheet are brightest in the middle.
  const light = p.createRadialGradient(mid, y + h * 0.45, 0, mid, y + h * 0.45, h * 0.6);
  light.addColorStop(0, 'rgba(255,246,226,.13)'); light.addColorStop(1, 'rgba(0,0,0,.14)'); p.fillStyle = light; p.fillRect(x, y, w, h);
  p.strokeStyle = look.accent; p.lineWidth = 2; p.strokeRect(x + 9, y + 9, w - 18, h - 18);
  icon(p, q.icon, mid, y + 50, 58, look.accent, look.ground);

  const top = y + 90, bottom = y + h - 52, columns = q.lines.length, most = Math.max(...q.lines.map((t) => [...t].length));
  const step = Math.min(columns > 1 ? 58 : 92, (bottom - top) / most), px = Math.min(step * 0.96, columns > 1 ? 52 : 88);
  p.fillStyle = look.ink;
  q.lines.forEach((text, c) => {
    const cx = columns > 1 ? mid + (c - (columns - 1) / 2) * 52 : mid, from = (top + bottom) / 2 - (step * (most - 1)) / 2;
    [...text].forEach((letter, i) => { line(p, letter, cx, from + i * step + px * 0.03, px, w - 24, look.font); });
  });
  p.fillStyle = look.accent; p.fillRect(x + 9, y + h - 44, w - 18, 35);
  p.fillStyle = look.ground; line(p, q.tag, mid, y + h - 25.5, 20, w - 32, 'gothic');

  // Dust along the lower edge and a few runs below the screws.
  const dust = p.createLinearGradient(0, y + h - 40, 0, y + h); dust.addColorStop(0, 'rgba(60,48,34,0)'); dust.addColorStop(1, 'rgba(60,48,34,.2)'); p.fillStyle = dust; p.fillRect(x, y + h - 40, w, 40);
  for (let i = 0; i < 5; i++) { const long = 30 + r() * 110, run = p.createLinearGradient(0, y, 0, y + long); run.addColorStop(0, 'rgba(66,52,38,.16)'); run.addColorStop(1, 'rgba(66,52,38,0)'); p.fillStyle = run; p.fillRect(x + 6 + r() * (w - 12), y, 1 + r() * 2, long); }
  p.restore();
}

/** Poster of a folding board: chalk on a blackboard or a printed sheet. */
function drawPoster(p: Pen, q: Poster, b: Box, seed: number): void {
  const { x, y, w, h } = b, mid = x + w / 2, r = dice(seed), title: SignFont = q.chalk ? 'round' : 'black';
  p.save(); p.beginPath(); p.rect(x, y, w, h); p.clip();
  p.fillStyle = q.ground; p.fillRect(x, y, w, h);
  if (q.chalk) for (let i = 0; i < 46; i++) { p.fillStyle = `rgba(255,255,255,${(r() * 0.035).toFixed(3)})`; p.beginPath(); p.ellipse(x + r() * w, y + r() * h, 10 + r() * 34, 3 + r() * 9, r() * 3, 0, TAU); p.fill(); }
  else { p.fillStyle = q.accent; p.fillRect(x, y, w, 9); p.fillRect(x, y + h - 9, w, 9); }
  p.strokeStyle = q.accent; p.lineWidth = 1.5; if (q.chalk) p.strokeRect(x + 7, y + 7, w - 14, h - 14);
  p.fillStyle = q.ink;
  q.title.forEach((t, i) => { line(p, t, mid, y + 35 + i * 33, 34, w - 26, title); });
  const under = y + 24 + q.title.length * 33;
  icon(p, q.icon, mid, under + 34, 56, q.accent, q.ground);
  p.fillStyle = q.accent; p.fillRect(x + 18, under + 70, w - 36, 1.5);
  const first = under + 88, pitch = (y + h - 20 - first) / Math.max(1, q.menu.length - 1);
  q.menu.forEach(([name, price], i) => {
    const v = first + i * Math.min(pitch, 23);
    p.fillStyle = q.ink; line(p, name, x + 17, v, 17, price ? w - 92 : w - 34, 'gothic', 'left');
    if (price) { p.fillStyle = q.accent; line(p, price, x + w - 17, v, 17, 50, 'gothic', 'right'); }
  });
  p.restore();
}

export function drawAtlas(p: Pen): void {
  p.fillStyle = '#2b2724'; p.fillRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
  BLADES.forEach((q, i) => { drawBlade(p, q, bladeBox(i), 311 + i); });
  THEME_NAMES.forEach((t, i) => { drawPoster(p, THEMES[t], posterBox(t), 911 + i); });
}

export interface SignAtlas { readonly texture: Texture; dispose(): void }
export function createAtlas(): SignAtlas {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(ATLAS_WIDTH, ATLAS_HEIGHT) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: ATLAS_WIDTH, height: ATLAS_HEIGHT }) : null;
  const pen = canvas?.getContext('2d') as Pen | null | undefined;
  let t: Texture;
  if (canvas && pen) { drawAtlas(pen); t = new CanvasTexture(canvas as HTMLCanvasElement); t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; }
  else { t = new DataTexture(new Uint8Array([122, 74, 46, 255]), 1, 1, RGBAFormat); t.minFilter = LinearFilter; }
  t.name = 'anam_signage_craft.atlas'; t.magFilter = LinearFilter; t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true;
  return { texture: t, dispose() { t.dispose(); } };
}
