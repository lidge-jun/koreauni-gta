/**
 * One picture of 2048 x 1600 with the sixteen sheets: four rows of three lying signs and below them the four upright ones. Every sheet keeps
 * the shape it has on the roof, and its ground runs on past the edge, so that small mipmaps do not mix neighbours.
 *
 * The names are invented and the pictograms are simple drawings of our own. Without a canvas, as in Node, it is a single plain colour.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { familyOf } from '../anam_signage_craft/fonts.ts';
import type { SignFont } from '../anam_signage_craft/fonts.ts';
import { RIM_M } from './sign.ts';
import { MODULE_NAME, ROOF_SIGNS } from './sites.ts';
import type { Icon, Look, RoofSign } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1600;
/** Pixels around every sheet that carry on its ground. */
export const BLEED = 6;
const COLUMNS = 3;
const LYING = { w: Math.floor(ATLAS_W / COLUMNS), h: 244 } as const;
const UPRIGHT = { w: 256, top: 984, h: ATLAS_H - 984 } as const;

/** Ground, writing, and accent for pictogram, edge line and small line. */
export const LOOKS: Readonly<Record<Look, { readonly ground: string; readonly ink: string; readonly accent: string }>> = {
  crimson: { ground: '#841a2e', ink: '#fff3df', accent: '#f0b563' },
  amber: { ground: '#e3a545', ink: '#33190f', accent: '#7f2320' },
  teal: { ground: '#12494d', ink: '#fbf2df', accent: '#efb765' },
  coral: { ground: '#cc5a48', ink: '#fff4e6', accent: '#ffd796' },
  ivory: { ground: '#f1e6d0', ink: '#2c2a2b', accent: '#9c2137' },
};

export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** Place of the sheet of each sign in the picture, pixels from the upper left corner. */
export function layoutAtlas(signs: readonly RoofSign[] = ROOF_SIGNS): Rect[] {
  let lying = 0;
  let upright = 0;
  return signs.map((s) => {
    const aspect = (s.width - 2 * RIM_M) / (s.height - 2 * RIM_M);
    if (s.upright) {
      const h = Math.min(UPRIGHT.h - 2 * BLEED, (UPRIGHT.w - 2 * BLEED) / aspect);
      return { x: UPRIGHT.w * upright++ + BLEED, y: UPRIGHT.top + BLEED, w: h * aspect, h };
    }
    const w = Math.min(LYING.w - 2 * BLEED, (LYING.h - 2 * BLEED) * aspect);
    const at = lying++;
    return { x: (at % COLUMNS) * LYING.w + BLEED, y: Math.floor(at / COLUMNS) * LYING.h + BLEED, w, h: w / aspect };
  });
}
/** Left, lower edge, width and height, all 0..1 of the picture. */
export const cellOf = (r: Rect): readonly [number, number, number, number] => [r.x / ATLAS_W, 1 - (r.y + r.h) / ATLAS_H, r.w / ATLAS_W, r.h / ATLAS_H];

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** One line around x, y, made smaller until it fits into room. */
function line(p: Pen, words: string, x: number, y: number, px: number, room: number, font: SignFont, align: CanvasTextAlign): void {
  const set = (size: number): void => { p.font = size.toFixed(1) + 'px ' + familyOf(font); };
  set(px);
  const wide = p.measureText(words).width;
  if (wide > room) set((px * room) / wide);
  p.textAlign = align;
  p.textBaseline = 'middle';
  p.fillText(words, x, y);
}

/** Pictogram of height s around x, y in one colour. Cut-outs show the ground. */
function icon(p: Pen, kind: Icon, x: number, y: number, s: number, ink: string, ground: string): void {
  p.save();
  p.translate(x, y);
  p.scale(s, s);
  p.lineCap = p.lineJoin = 'round';
  const use = (c: string): void => { p.fillStyle = p.strokeStyle = c; };
  const fill = (f: () => void): void => { p.beginPath(); f(); p.fill(); };
  const draw = (width: number, f: () => void): void => { p.lineWidth = width; p.beginPath(); f(); p.stroke(); };
  const path = (...q: readonly (readonly [number, number])[]) => (): void => { q.forEach(([a, b], i) => { if (i) p.lineTo(a, b); else p.moveTo(a, b); }); };
  const dot = (a: number, b: number, r: number): void => { fill(() => { p.arc(a, b, r, 0, TAU); }); };
  use(ink);
  switch (kind) {
    case 'copy':
      fill(() => { p.roundRect(-0.36, -0.44, 0.5, 0.64, 0.05); });
      use(ground); fill(() => { p.roundRect(-0.2, -0.27, 0.62, 0.76, 0.07); });
      use(ink); fill(() => { p.roundRect(-0.14, -0.21, 0.5, 0.64, 0.05); });
      use(ground); for (const v of [-0.04, 0.1, 0.24]) draw(0.05, path([-0.02, v], [v > 0.2 ? 0.12 : 0.24, v]));
      break;
    case 'key':
      draw(0.12, () => { p.arc(-0.2, -0.12, 0.2, 0, TAU); });
      draw(0.12, path([-0.04, 0.02], [0.36, 0.36])); draw(0.1, path([0.18, 0.22], [0.3, 0.1])); draw(0.1, path([0.33, 0.33], [0.43, 0.23]));
      break;
    case 'book':
      for (const e of [-1, 1]) fill(() => { p.moveTo(0.025 * e, -0.26); p.quadraticCurveTo(0.22 * e, -0.42, 0.47 * e, -0.32); p.lineTo(0.47 * e, 0.28); p.quadraticCurveTo(0.22 * e, 0.18, 0.025 * e, 0.36); p.closePath(); });
      use(ground); for (const e of [-1, 1]) for (const v of [-0.14, 0.02]) draw(0.04, path([0.13 * e, v], [0.36 * e, v - 0.05]));
      break;
    case 'clock':
      draw(0.1, () => { p.arc(0, 0, 0.4, 0, TAU); }); draw(0.09, path([0, -0.22], [0, 0.02], [0.17, 0.13]));
      break;
    case 'bowl':
      fill(() => { p.moveTo(-0.46, 0.02); p.lineTo(0.46, 0.02); p.bezierCurveTo(0.42, 0.34, 0.24, 0.42, 0.15, 0.43); p.lineTo(-0.15, 0.43); p.bezierCurveTo(-0.24, 0.42, -0.42, 0.34, -0.46, 0.02); });
      for (const [a, b] of [[-0.24, -0.1], [0, -0.16], [0.24, -0.1]] as const) draw(0.13, path([a - 0.05, b + 0.02], [a + 0.05, b - 0.05]));
      draw(0.05, path([0.1, -0.2], [0.4, -0.46]));
      break;
    case 'mic':
      dot(0.15, -0.21, 0.22); draw(0.17, path([0, -0.04], [-0.29, 0.35])); use(ground); draw(0.045, path([-0.02, -0.2], [0.17, -0.02]));
      break;
    case 'bubble':
      fill(() => { p.ellipse(0, -0.08, 0.46, 0.33, 0, 0, TAU); }); fill(path([-0.24, 0.12], [-0.3, 0.45], [0.06, 0.2]));
      use(ground); for (const a of [-0.2, 0, 0.2]) dot(a, -0.08, 0.055);
      break;
    case 'drumstick':
      fill(() => { p.ellipse(-0.1, -0.09, 0.32, 0.25, 0.75, 0, TAU); }); draw(0.12, path([0.1, 0.12], [0.28, 0.3])); dot(0.27, 0.4, 0.085); dot(0.38, 0.29, 0.085);
      use(ground); draw(0.05, () => { p.arc(-0.12, -0.11, 0.17, 3, 4.4); });
      break;
    case 'pad':
      fill(() => { p.moveTo(-0.26, -0.2); p.lineTo(0.26, -0.2); p.bezierCurveTo(0.46, -0.2, 0.54, 0.3, 0.42, 0.34); p.bezierCurveTo(0.3, 0.38, 0.26, 0.16, 0.16, 0.16); p.lineTo(-0.16, 0.16); p.bezierCurveTo(-0.26, 0.16, -0.3, 0.38, -0.42, 0.34); p.bezierCurveTo(-0.54, 0.3, -0.46, -0.2, -0.26, -0.2); });
      use(ground); draw(0.06, path([-0.33, -0.03], [-0.13, -0.03])); draw(0.06, path([-0.23, -0.13], [-0.23, 0.07])); dot(0.17, 0.02, 0.05); dot(0.3, -0.08, 0.05);
      break;
    case 'balls':
      dot(0, -0.2, 0.2); dot(-0.22, 0.18, 0.2); dot(0.22, 0.18, 0.2); use(ground); for (const [a, b] of [[0, -0.2], [-0.22, 0.18], [0.22, 0.18]] as const) dot(a, b, 0.085);
      break;
    case 'dumbbell':
      draw(0.11, path([-0.2, 0], [0.2, 0])); for (const e of [-1, 1]) { fill(() => { p.roundRect(0.23 * e - 0.07, -0.3, 0.14, 0.6, 0.04); }); fill(() => { p.roundRect(0.4 * e - 0.055, -0.19, 0.11, 0.38, 0.04); }); }
      break;
    case 'peak':
      fill(path([-0.48, 0.36], [-0.12, -0.38], [0.1, 0.02], [0.2, -0.12], [0.48, 0.36])); use(ground); draw(0.05, path([-0.24, -0.08], [-0.14, 0], [-0.07, -0.1], [0.02, 0]));
      break;
    case 'brush':
      draw(0.11, path([0.4, -0.42], [0.02, 0])); fill(() => { p.moveTo(-0.02, -0.08); p.lineTo(0.12, 0.07); p.bezierCurveTo(0.06, 0.32, -0.18, 0.44, -0.42, 0.38); p.bezierCurveTo(-0.26, 0.3, -0.26, 0, -0.02, -0.08); });
      break;
    case 'camera':
      fill(() => { p.roundRect(-0.46, -0.22, 0.92, 0.58, 0.08); }); fill(path([-0.2, -0.2], [-0.13, -0.36], [0.13, -0.36], [0.2, -0.2])); use(ground); dot(0, 0.07, 0.2); use(ink); dot(0, 0.07, 0.11);
      break;
    case 'letters':
      draw(0.09, path([-0.44, 0.14], [-0.25, -0.34], [-0.06, 0.14])); draw(0.08, path([-0.37, 0], [-0.13, 0])); draw(0.09, path([0.06, -0.22], [0.26, -0.22], [0.1, 0.14])); draw(0.09, path([0.38, -0.34], [0.38, 0.2])); draw(0.08, path([0.38, -0.08], [0.48, -0.08])); draw(0.07, path([-0.44, 0.38], [0.46, 0.38]));
      break;
    case 'dice':
      p.rotate(-0.2); fill(() => { p.roundRect(-0.37, -0.37, 0.74, 0.74, 0.13); }); use(ground); for (const [a, b] of [[-0.17, -0.17], [0.17, -0.17], [0, 0], [-0.17, 0.17], [0.17, 0.17]] as const) dot(a, b, 0.065);
      break;
  }
  p.restore();
}

/** Marks of the acrylic sheet: brighter over the tubes, a little dust below and faint runs under the rim. The same in every run. */
function wear(p: Pen, r: Rect, seed: number): void {
  const shine = p.createLinearGradient(0, r.y, 0, r.y + r.h);
  shine.addColorStop(0, 'rgba(0,0,0,.13)'); shine.addColorStop(0.3, 'rgba(255,246,226,.07)'); shine.addColorStop(0.7, 'rgba(255,246,226,.05)'); shine.addColorStop(1, 'rgba(34,22,14,.2)');
  p.fillStyle = shine;
  p.fillRect(r.x, r.y, r.w, r.h);
  for (let i = 0; i < 6; i++) {
    const at = ((seed * 37 + i * 61) % 97) / 97;
    const long = r.h * (0.12 + ((seed * 13 + i * 29) % 23) / 70);
    const run = p.createLinearGradient(0, r.y, 0, r.y + long);
    run.addColorStop(0, 'rgba(48,36,26,.13)'); run.addColorStop(1, 'rgba(48,36,26,0)');
    p.fillStyle = run;
    p.fillRect(r.x + at * (r.w - 4), r.y, 2, long);
  }
}

function drawLying(p: Pen, s: RoofSign, r: Rect): void {
  const { ink, accent, ground } = LOOKS[s.look];
  const { x, y, w, h } = r;
  // Pictogram on the left, name beside it, and the small line below on a hairline.
  const badge = h * 0.62;
  const from = x + h * 0.16 + badge + h * 0.16;
  const room = x + w - h * 0.2 - from;
  icon(p, s.icon, x + h * 0.16 + badge / 2, y + h / 2, badge, accent, ground);
  p.fillStyle = ink;
  line(p, s.big, from + room / 2, y + h * 0.42, h * 0.6, room, 'black', 'center');
  p.fillStyle = accent;
  p.fillRect(from + room * 0.04, y + h * 0.715, room * 0.92, Math.max(2, h * 0.012));
  line(p, s.sub, from + room / 2, y + h * 0.825, h * 0.145, room * 0.94, 'gothic', 'center');
}

function drawUpright(p: Pen, s: RoofSign, r: Rect): void {
  const { ink, accent, ground } = LOOKS[s.look];
  const { x, y, w, h } = r;
  const mid = x + w / 2;
  icon(p, s.icon, mid, y + w * 0.36, w * 0.42, accent, ground);
  p.fillStyle = accent;
  line(p, s.top ?? '', mid, y + w * 0.735, w * 0.24, w * 0.8, 'square', 'center');
  const foot = w * 0.3;
  p.fillRect(x + w * 0.07, y + h - w * 0.07 - foot, w * 0.86, foot);
  p.fillStyle = ground;
  line(p, s.sub, mid, y + h - w * 0.07 - foot * 0.47, foot * 0.58, w * 0.78, 'gothic', 'center');
  // The letters share what is left between the small line and the foot.
  const letters = [...s.big];
  const top = y + w * 0.87;
  const step = (y + h - w * 0.14 - foot - top) / letters.length;
  p.fillStyle = ink;
  letters.forEach((c, i) => { line(p, c, mid, top + step * (i + 0.53), Math.min(step * 1.12, w * 0.82), w * 0.84, 'black', 'center'); });
}

export function paintAtlas(p: Pen, signs: readonly RoofSign[] = ROOF_SIGNS): void {
  p.fillStyle = '#26211e';
  p.fillRect(0, 0, ATLAS_W, ATLAS_H);
  layoutAtlas(signs).forEach((r, i) => {
    const s = signs[i]!;
    const { ground, accent } = LOOKS[s.look];
    p.fillStyle = ground;
    p.fillRect(r.x - BLEED, r.y - BLEED, r.w + 2 * BLEED, r.h + 2 * BLEED);
    p.save();
    p.beginPath();
    p.rect(r.x, r.y, r.w, r.h);
    p.clip();
    if (s.upright) drawUpright(p, s, r); else drawLying(p, s, r);
    // A line of light runs round the sheet like a neon tube.
    const gap = Math.min(r.w, r.h) * 0.045;
    p.strokeStyle = accent;
    p.lineWidth = Math.max(3, Math.min(r.w, r.h) * 0.018);
    p.beginPath();
    p.roundRect(r.x + gap, r.y + gap, r.w - 2 * gap, r.h - 2 * gap, gap);
    p.stroke();
    wear(p, r, i + 1);
    p.restore();
  });
}

export interface Atlas {
  readonly texture: Texture;
  /** Stops waiting for fonts and frees the picture. */
  dispose(): void;
}

function pen(): { canvas: OffscreenCanvas | HTMLCanvasElement; g: Pen } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(ATLAS_W, ATLAS_H);
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_W;
    canvas.height = ATLAS_H;
    const g = canvas.getContext('2d');
    if (g) return { canvas, g };
  }
  return null;
}

/** The three fonts of the sheets, by the names under which anam_signage_craft registers them. */
const NEEDED = (['black', 'square', 'gothic'] as const).map((f) => familyOf(f).split('"')[1]!);
const hasFonts = (fonts: Iterable<FontFace>): boolean => {
  const there = new Set<string>();
  for (const f of fonts) if (f.status === 'loaded') there.add(f.family.replace(/["']/g, ''));
  return NEEDED.every((n) => there.has(n));
};

/** Drawn with the fonts that are there, and once more if those of the signs arrive later. */
export function createAtlas(signs: readonly RoofSign[] = ROOF_SIGNS): Atlas {
  const p = pen();
  let texture: Texture;
  let stop = (): void => {};
  if (p) {
    paintAtlas(p.g, signs);
    texture = new CanvasTexture(p.canvas as HTMLCanvasElement);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 8;
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (fonts && typeof fonts.addEventListener === 'function' && !hasFonts(fonts)) {
      const arrived = (): void => {
        if (!hasFonts(fonts)) return;
        stop();
        paintAtlas(p.g, signs);
        texture.needsUpdate = true;
      };
      stop = () => { fonts.removeEventListener('loadingdone', arrived); };
      fonts.addEventListener('loadingdone', arrived);
    }
  } else texture = new DataTexture(new Uint8Array([132, 26, 46, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  texture.name = MODULE_NAME + '.atlas';
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return { texture, dispose() { stop(); texture.dispose(); } };
}
