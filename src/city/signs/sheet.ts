/** Lays out every printed or lit face of a chunk on one shared picture. The picture is painted later, in draw.ts. */
import type { SignSpec } from '../shops/record.ts';

export type Drawing =
  | { kind: 'sign'; sign: SignSpec; seed: number; /** letters are modelled, so the picture leaves them out */ raised: boolean }
  | { kind: 'poster'; style: 'flyer' | 'menu' | 'notice' | 'price' | 'banner'; title: string; colour: string; seed: number }
  | { kind: 'plate'; text: string; colour: string; ink: string }
  /** Name of a university building on stone or metal. */ | { kind: 'plaque'; text: string; colour: string; ink: string; /** letters cut into the stone, not painted on */ carved: boolean }
  /** Road paint on a transparent ground; the letters fill the whole field. */ | { kind: 'paint'; text: string; colour: string };
export interface SheetItem { x: number; y: number; w: number; h: number; drawing: Drawing }
export type UvRect = readonly [number, number, number, number];
export class SheetFull extends Error { readonly sheet: SignSheet; constructor(sheet: SignSheet, m: string) { super(m); this.sheet = sheet; } }
/** What the generators see: a place for a picture, and plain white. */
export interface SheetPort { readonly white: UvRect; add(drawing: Drawing, width: number, height: number, scale?: number): UvRect }

const PAD = 4;
/** The corner holds plain white, so lamps and glowing surfaces can share the sign material. */
const WHITE = 16;
export class SignSheet {
  readonly items: SheetItem[] = []; readonly size: number; readonly density: number;
  private readonly rows: { y: number; h: number; x: number }[] = []; private bottom = WHITE + PAD; private readonly byKey = new Map<string, UvRect>();
  constructor(size: number, /** pixels per metre */ density: number) { this.size = size; this.density = density; }
  get white(): UvRect { const c = WHITE / 2 / this.size; return [c, c, c, c]; }
  /** Texture coordinates of the left-bottom and right-top corner. Equal drawings share their place. */
  add(drawing: Drawing, width: number, height: number, scale = 1): UvRect {
    const w = Math.max(8, Math.min(this.size - PAD * 2, Math.round(width * this.density * scale))), h = Math.max(8, Math.min(this.size - PAD * 2, Math.round(height * this.density * scale)));
    const key = JSON.stringify(drawing) + w + 'x' + h, old = this.byKey.get(key); if (old) return old;
    let row = this.rows.find((r) => r.h >= h && r.h <= h * 1.35 + 8 && r.x + w + PAD <= this.size);
    if (!row) { row = { y: this.bottom, h, x: PAD }; if (row.y + h + PAD > this.size) throw new SheetFull(this, `sign sheet of ${this.size} px is full at ${this.density} px per metre`); this.rows.push(row); this.bottom += h + PAD; }
    const x = row.x, y = row.y; row.x += w + PAD; this.items.push({ x, y, w, h, drawing });
    const s = this.size, uv: UvRect = [(x + 0.5) / s, (y + h - 0.5) / s, (x + w - 0.5) / s, (y + 0.5) / s]; this.byKey.set(key, uv); return uv;
  }
  get used(): number { return this.bottom; }
}

/** The base layer and the detail layer have a picture each; this picks the one that belongs to the layer being built. */
export class SheetPair implements SheetPort {
  private readonly b: { readonly detail: boolean }; private readonly base: SignSheet; private readonly fine: SignSheet;
  constructor(b: { readonly detail: boolean }, base: SignSheet, fine: SignSheet) { this.b = b; this.base = base; this.fine = fine; }
  private get now(): SignSheet { return this.b.detail ? this.fine : this.base; }
  get white(): UvRect { return this.now.white; }
  add(drawing: Drawing, width: number, height: number, scale = 1): UvRect { return this.now.add(drawing, width, height, scale); }
}
/** Pixels of a sheet that go to the GPU at once. */
export const STRIP = 1 << 18;
/** Rows in each strip of a sheet, from the top. */
export function stripRows(width: number, height: number): number[] { const most = Math.max(1, Math.floor(STRIP / width)), out: number[] = []; for (let y = 0; y < height; y += most) out.push(Math.min(most, height - y)); return out; }
