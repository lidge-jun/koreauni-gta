/**
 * One atlas of 2048 x 1232, drawn by the program: four banners side by side, crimson and ivory in turn. The ground of each runs on past its
 * edges, so that small mipmaps do not mix neighbours. Without a canvas, as in Node, it is a single plain colour.
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MODULE_NAME } from './sites.ts';

export const ATLAS_W = 2048;
export const ATLAS_H = 1232;
export const DESIGN_COUNT = 4;
/** Width of a column and the picture inside it, pixels. The picture has the shape of the cloth, 2 : 5. */
export const COLUMN_W = ATLAS_W / DESIGN_COUNT;
export const ART = { x: 16, y: 16, w: 480, h: 1200 } as const;

export const CRIMSON = '#8b0029';
export const IVORY = '#f6f1e7';
export const GOLD = '#d8b878';

/** big: characters or words one below the other. */
export interface Design { readonly ground: 'crimson' | 'ivory'; readonly big: readonly string[]; readonly line: string; readonly latin: readonly string[] }
export const DESIGNS: readonly [Design, Design, Design, Design] = [
  { ground: 'crimson', big: ['고', '려', '대', '학', '교'], line: '1905', latin: ['KOREA UNIV.'] },
  { ground: 'ivory', big: ['자유', '정의', '진리'], line: '고려대학교', latin: ['LIBERTAS', 'JUSTITIA', 'VERITAS'] },
  { ground: 'crimson', big: ['민', '족', '고', '대'], line: '안암캠퍼스', latin: ['ANAM CAMPUS'] },
  { ground: 'ivory', big: ['고연전', '필승'], line: '입실렌티', latin: ['CRIMSON SPIRIT'] },
];

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const SERIF = '"Nanum Notice","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR",AppleMyungjo,Batang,serif';
const SANS = '"Plex KR","Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

function pen(): { canvas: OffscreenCanvas | HTMLCanvasElement; g: Pen } | null {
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
const fill = (g: Pen, color: string, x: number, y: number, w: number, h: number): void => {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
};
function write(g: Pen, words: string, y: number, px: number, color: string, width: number, font: string, weight: number): void {
  g.font = weight + ' ' + px + 'px ' + font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(words, ART.w / 2, y, width);
}
function diamond(g: Pen, x: number, y: number, r: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
  g.fill();
}

/** Lines of large type share this band of the picture. */
const BIG = { top: 150, bottom: 850 } as const;
function paintDesign(g: Pen, d: Design): void {
  const crimson = d.ground === 'crimson';
  const ink = crimson ? IVORY : CRIMSON;
  const accent = crimson ? GOLD : CRIMSON;
  const { w, h } = ART;
  // Plain hems at both ends wrap round the arms.
  for (const edge of [58, h - 66]) fill(g, accent, 0, edge, w, 8);
  diamond(g, w / 2, 106, 17, accent);
  for (const s of [-1, 1]) fill(g, accent, w / 2 + s * 104 - 70, 104, 140, 4);

  // Short words are written larger. The lines share the band, and what is left over stays free above and below.
  const px = d.big.map((t) => Math.min(400 / t.length, 190, (BIG.bottom - BIG.top) / d.big.length));
  const all = px.reduce((n, v) => n + v, 0);
  const lead = Math.min(1.2, (BIG.bottom - BIG.top) / all);
  let y = (BIG.top + BIG.bottom - all * lead) / 2;
  d.big.forEach((t, i) => {
    write(g, t, y + (px[i]! * lead) / 2, px[i]!, ink, w - 60, SERIF, 800);
    y += px[i]! * lead;
  });

  fill(g, accent, 60, 876, w - 120, 4);
  write(g, d.line, 936, d.line === '1905' ? 104 : 78, accent, w - 70, SERIF, 800);
  const gap = 38;
  d.latin.forEach((t, i) => { write(g, t, 1052 + (i - (d.latin.length - 1) / 2) * gap, d.latin.length > 1 ? 36 : 50, ink, w - 64, SANS, 700); });
}

export function paintAtlas(g: Pen): void {
  DESIGNS.forEach((d, i) => {
    fill(g, d.ground === 'crimson' ? CRIMSON : IVORY, i * COLUMN_W, 0, COLUMN_W, ATLAS_H);
    g.save();
    g.translate(i * COLUMN_W + ART.x, ART.y);
    paintDesign(g, d);
    g.restore();
  });
}

export interface Atlas {
  readonly texture: Texture;
  /** Stops waiting for fonts and frees the picture. */
  dispose(): void;
}

/** The serif of the game. Its file may arrive after the start. */
const HEADLINE_FONT = 'Nanum Notice';
const hasFont = (fonts: Iterable<FontFace>): boolean => {
  for (const f of fonts) if (f.status === 'loaded' && f.family.includes(HEADLINE_FONT)) return true;
  return false;
};

/** Drawn with fonts of the system first, and once more when those of the game are there. */
export function createAtlas(): Atlas {
  const p = pen();
  let texture: Texture;
  let stop = (): void => {};
  if (p) {
    paintAtlas(p.g);
    texture = new CanvasTexture(p.canvas as HTMLCanvasElement);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 8;
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (fonts && typeof fonts.addEventListener === 'function' && !hasFont(fonts)) {
      const arrived = (): void => {
        if (!hasFont(fonts)) return;
        stop();
        paintAtlas(p.g);
        texture.needsUpdate = true;
      };
      stop = () => { fonts.removeEventListener('loadingdone', arrived); };
      fonts.addEventListener('loadingdone', arrived);
    }
  } else texture = new DataTexture(new Uint8Array([139, 0, 41, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  texture.name = MODULE_NAME + '.atlas';
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return { texture, dispose() { stop(); texture.dispose(); } };
}
