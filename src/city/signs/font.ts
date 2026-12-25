/** Reads glyph outlines from TrueType files, for raised sign letters. Only the tables needed for that. */
import { ShapeUtils, Vector2 } from 'three/webgpu';

export type FontName = 'gothic' | 'black' | 'round' | 'square' | 'pen' | 'serif' | 'han';
export const FONT_FILES: Readonly<Record<FontName, string>> = {
  gothic: 'NanumGothic-ExtraBold.ttf', black: 'BlackHanSans-Regular.ttf', round: 'Jua-Regular.ttf', square: 'DoHyeon-Regular.ttf', pen: 'NanumPenScript-Regular.ttf', serif: 'NanumMyeongjo-ExtraBold.ttf',
  // Chinese characters. The Korean sign fonts have none, so every other font falls back to this one.
  han: 'NotoSansSC-Hanja-ExtraBold.ttf',
};
type P = [number, number];
/** Letter in em units: flat triangles plus the outlines that become its sides. */
export interface Glyph { advance: number; points: P[]; triangles: number[]; loops: P[][]; minY: number; maxY: number }

export class OutlineFont {
  private readonly v: DataView; private readonly t = new Map<string, number>(); private readonly unitsPerEm: number; private readonly longLoca: boolean; private readonly hMetrics: number;
  private readonly cache = new Map<number, Glyph>(); private readonly cmap: (c: number) => number;
  constructor(buffer: ArrayBuffer) {
    const v = this.v = new DataView(buffer), n = v.getUint16(4);
    for (let i = 0; i < n; i++) { const o = 12 + i * 16; this.t.set(String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)), v.getUint32(o + 8)); }
    const head = this.table('head'); this.unitsPerEm = v.getUint16(head + 18); this.longLoca = v.getInt16(head + 50) === 1; this.hMetrics = v.getUint16(this.table('hhea') + 34);
    this.table('glyf'); this.cmap = this.readCmap();
  }
  private table(name: string): number { const o = this.t.get(name); if (o === undefined) throw new Error(`font has no ${name} table`); return o; }
  private readCmap(): (c: number) => number {
    const v = this.v, o = this.table('cmap'), n = v.getUint16(o + 2); let four = 0, twelve = 0;
    for (let i = 0; i < n; i++) { const s = o + v.getUint32(o + 8 + i * 8), f = v.getUint16(s); if (f === 4) four = s; if (f === 12) twelve = s; }
    if (twelve) return (c) => { for (let i = 0, g = v.getUint32(twelve + 12); i < g; i++) { const q = twelve + 16 + i * 12, a = v.getUint32(q); if (c >= a && c <= v.getUint32(q + 4)) return v.getUint32(q + 8) + c - a; } return 0; };
    if (!four) throw new Error('font has no usable character map');
    const seg = v.getUint16(four + 6) / 2, end = four + 14, start = end + seg * 2 + 2, delta = start + seg * 2, range = delta + seg * 2;
    return (c) => {
      for (let i = 0; i < seg; i++) if (c <= v.getUint16(end + i * 2)) {
        const a = v.getUint16(start + i * 2); if (c < a) return 0; const r = v.getUint16(range + i * 2);
        if (!r) return (c + v.getInt16(delta + i * 2)) & 0xffff; const g = v.getUint16(range + i * 2 + r + (c - a) * 2); return g ? (g + v.getInt16(delta + i * 2)) & 0xffff : 0;
      }
      return 0;
    };
  }
  has(ch: string): boolean { return this.cmap(ch.codePointAt(0)!) !== 0; }
  private contours(g: number, depth = 0): P[][] {
    const v = this.v, loca = this.table('loca'), glyf = this.table('glyf'), at = (i: number): number => (this.longLoca ? v.getUint32(loca + i * 4) : v.getUint16(loca + i * 2) * 2);
    if (at(g) === at(g + 1) || depth > 4) return [];
    let p = glyf + at(g); const n = v.getInt16(p); p += 10;
    if (n < 0) {
      const out: P[][] = [];
      for (;;) {
        const flags = v.getUint16(p), child = v.getUint16(p + 2); p += 4; let dx: number, dy: number, a = 1, b = 0, c = 0, d = 1; const f = (): number => { const x = v.getInt16(p) / 16384; p += 2; return x; };
        if (flags & 1) { dx = v.getInt16(p); dy = v.getInt16(p + 2); p += 4; } else { dx = v.getInt8(p); dy = v.getInt8(p + 1); p += 2; }
        if (flags & 8) a = d = f(); else if (flags & 0x40) { a = f(); d = f(); } else if (flags & 0x80) { a = f(); b = f(); c = f(); d = f(); }
        for (const l of this.contours(child, depth + 1)) out.push(l.map(([x, y]) => [x * a + y * c + dx, x * b + y * d + dy]));
        if (!(flags & 0x20)) return out;
      }
    }
    const ends: number[] = []; for (let i = 0; i < n; i++, p += 2) ends.push(v.getUint16(p));
    p += 2 + v.getUint16(p); const count = (ends[n - 1] ?? -1) + 1, flags: number[] = [];
    while (flags.length < count) { const f = v.getUint8(p++); flags.push(f); if (f & 8) for (let r = v.getUint8(p++); r > 0; r--) flags.push(f); }
    const read = (short: number, same: number): number[] => { let x = 0; return flags.map((f) => { if (f & short) { const d = v.getUint8(p++); x += f & same ? d : -d; } else if (!(f & same)) { x += v.getInt16(p); p += 2; } return x; }); };
    const xs = read(2, 16), ys = read(4, 32), out: P[][] = [];
    for (let k = 0, first = 0; k < n; first = ends[k++] + 1) {
      const m = ends[k] - first + 1; if (m < 3) continue;
      const q = (i: number): { x: number; y: number; on: boolean } => { const j = first + ((i % m) + m) % m; return { x: xs[j], y: ys[j], on: (flags[j] & 1) === 1 }; };
      let s = 0; while (s < m && !q(s).on) s++;
      const loop: P[] = [], begin = s < m ? q(s) : { x: (q(0).x + q(m - 1).x) / 2, y: (q(0).y + q(m - 1).y) / 2, on: true }; let last: P = [begin.x, begin.y]; loop.push(last);
      for (let i = 1; i <= m; i++) {
        const c = q(s + i); if (c.on) { last = [c.x, c.y]; loop.push(last); continue; }
        const e = q(s + i + 1), to: P = e.on ? [e.x, e.y] : [(c.x + e.x) / 2, (c.y + e.y) / 2];
        for (let t = 1; t <= 2; t++) { const w = t / 2; loop.push([(1 - w) ** 2 * last[0] + 2 * w * (1 - w) * c.x + w * w * to[0], (1 - w) ** 2 * last[1] + 2 * w * (1 - w) * c.y + w * w * to[1]]); }
        last = to; if (e.on) i++;
      }
      const clean = loop.filter(([x, y], i) => { const o = loop[(i + 1) % loop.length]; return Math.hypot(o[0] - x, o[1] - y) > this.unitsPerEm * 0.006; });
      // Points that hardly bend the outline only cost triangles.
      for (let i = 0; i < clean.length && clean.length > 4;) { const a = clean[(i + clean.length - 1) % clean.length], b = clean[i], c = clean[(i + 1) % clean.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l > 0 && Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / l < this.unitsPerEm * 0.0045) clean.splice(i, 1); else i++; }
      if (clean.length > 2) out.push(clean);
    }
    return out;
  }
  glyph(ch: string): Glyph {
    const c = ch.codePointAt(0)!, old = this.cache.get(c); if (old) return old;
    const g = this.cmap(c); if (!g) throw new Error(`sign font has no letter for "${ch}"`);
    const e = this.unitsPerEm, hmtx = this.table('hmtx'), advance = this.v.getUint16(hmtx + Math.min(g, this.hMetrics - 1) * 4) / e;
    const loops = this.contours(g).map((l) => l.map(([x, y]) => new Vector2(x / e, y / e))), size = loops.map((l) => ShapeUtils.area(l));
    // A hole belongs to the smallest solid outline around it.
    const contains = (l: Vector2[], p: Vector2): boolean => { let r = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i].y > p.y !== l[j].y > p.y && p.x < (l[j].x - l[i].x) * (p.y - l[i].y) / (l[j].y - l[i].y) + l[i].x) r = !r; return r; };
    const nested = loops.map((l, i) => loops.reduce((n, q, k) => n + (k !== i && Math.abs(size[k]) > Math.abs(size[i]) && contains(q, l[0]) ? 1 : 0), 0) % 2 === 1);
    const outer = loops.map((_, i) => i).filter((i) => !nested[i]), points: P[] = [], triangles: number[] = []; let minY = 0, maxY = 0;
    const holes = new Map<number, number[]>(outer.map((i) => [i, []]));
    loops.forEach((l, i) => { if (!nested[i]) return; const o = outer.filter((k) => contains(loops[k], l[0])).sort((a, b) => Math.abs(size[a]) - Math.abs(size[b]))[0]; if (o !== undefined) holes.get(o)!.push(i); });
    for (const o of outer) {
      const rim = size[o] < 0 ? [...loops[o]].reverse() : loops[o], inner = holes.get(o)!.map((h) => (size[h] > 0 ? [...loops[h]].reverse() : loops[h])), base = points.length;
      for (const p of [rim, ...inner].flat()) points.push([p.x, p.y]);
      for (const f of ShapeUtils.triangulateShape(rim, inner)) triangles.push(...f.map((k) => k + base));
    }
    for (const l of loops) for (const p of l) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const out: Glyph = { advance, points, triangles, /* solids clockwise, holes counter-clockwise */ loops: loops.map((l, i) => (size[i] < 0 !== nested[i] ? l : [...l].reverse()).map((p) => [p.x, p.y])), minY, maxY }; this.cache.set(c, out); return out;
  }
  width(text: string): number { let w = 0; for (const ch of text) w += this.glyph(ch).advance; return w; }
}
export type Fonts = ReadonlyMap<FontName, OutlineFont>;
