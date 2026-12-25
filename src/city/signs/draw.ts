/** Paints a sign sheet on a canvas. Pictures are our own simple drawings; nothing is copied from real logos. */
import type { Art, SignSpec, TextLine } from '../shops/record.ts';
import { seeded } from '../core/geo.ts';
import type { Rand } from '../core/geo.ts';
import type { SheetItem } from './sheet.ts';
import type { FontName } from './font.ts';

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export const cssFont = (f: FontName): string => `city-${f}`;
/** Font list for the canvas, with the Chinese characters last. */
const family = (f: FontName): string => `"${cssFont(f)}", "${cssFont('han')}"`;
const TAU = Math.PI * 2;

export function paintSheet(g: Ctx, items: readonly SheetItem[], size: number, photos: ReadonlyMap<string, ImageBitmap>): void {
  g.clearRect(0, 0, size, size); g.fillStyle = '#fff'; g.fillRect(0, 0, 18, 18);
  for (const { x, y, w, h, drawing: d } of items) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y);
    if (d.kind === 'sign') sign(g, d.sign, w, h, d.seed, d.raised, photos);
    else if (d.kind === 'poster') poster(g, d.style, d.title, d.colour, w, h, seeded(`poster ${d.seed}`));
    else if (d.kind === 'paint') { g.font = `100px ${family('gothic')}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = d.colour; const q = g.measureText(d.text).width; g.translate(w / 2, h / 2); g.scale(w * 0.96 / q, h / 96); g.fillText(d.text, 0, 4); }
    else if (d.kind === 'plaque') plaque(g, d, w, h);
    else { g.fillStyle = d.colour; g.fillRect(0, 0, w, h); line(g, { text: d.text, x: 0.5, y: 0.5, size: 0.62, colour: d.ink, font: 'gothic' }, w, h); }
    g.restore();
  }
}
/** Speckled stone or brushed metal with a thin inner line. Carved letters are dark with a light lower edge. */
function plaque(g: Ctx, d: { text: string; colour: string; ink: string; carved: boolean }, w: number, h: number): void {
  const r = seeded(`plaque ${d.text}`), m = h * 0.09, text = (dy: number, colour: string): void => { g.save(); g.translate(w * 0.07, 0); line(g, { text: d.text, x: 0.5, y: 0.52 + dy, size: 0.56, colour, font: 'serif' }, w * 0.86, h); g.restore(); }; g.fillStyle = d.colour; g.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h / 90; i++) { g.fillStyle = r.chance(0.5) ? `rgba(255,255,255,${r.range(0.03, 0.14)})` : `rgba(20,16,12,${r.range(0.03, 0.12)})`; g.fillRect(r() * w, r() * h, d.carved ? r.range(1, 3) : r.range(6, 30), d.carved ? r.range(1, 2) : 1); }
  g.strokeStyle = d.ink; g.globalAlpha = 0.45; g.lineWidth = Math.max(1, h * 0.018); g.strokeRect(m, m, w - m * 2, h - m * 2); g.globalAlpha = 1; if (d.carved) text(0.018, 'rgba(255,255,255,.75)'); text(0, d.ink);
}
function line(g: Ctx, t: TextLine, w: number, h: number): void {
  let px = t.size * h; const letters = [...t.text];
  g.textBaseline = 'middle'; g.fillStyle = t.colour; g.lineJoin = 'round';
  const set = (): void => { g.font = `${px}px ${family(t.font)}`; };
  set();
  if (t.stacked) {
    const step = px * 1.04, top = t.y * h - step * (letters.length - 1) / 2; g.textAlign = 'center';
    letters.forEach((c, i) => { if (t.outline) { g.strokeStyle = t.outline; g.lineWidth = px * 0.16; g.strokeText(c, t.x * w, top + i * step); } g.fillText(c, t.x * w, top + i * step); });
    return;
  }
  const room = (t.align === 'left' ? 1 - t.x : 2 * Math.min(t.x, 1 - t.x)) * w * 0.97, wide = g.measureText(t.text).width; if (wide > room) { px *= room / wide; set(); }
  g.textAlign = t.align ?? 'center';
  if (t.outline) { g.strokeStyle = t.outline; g.lineWidth = px * 0.16; g.strokeText(t.text, t.x * w, t.y * h); }
  g.fillText(t.text, t.x * w, t.y * h);
}
function sign(g: Ctx, s: SignSpec, w: number, h: number, seed: number, raised: boolean, photos: ReadonlyMap<string, ImageBitmap>): void {
  const photo = s.photo ? photos.get(s.photo) : undefined;
  if (s.photo && !photo) throw new Error(`photo ${s.photo} was not loaded`);
  if (photo) { g.imageSmoothingQuality = 'high'; g.drawImage(photo, 0, 0, w, h); return; }
  if (s.type !== 'window') { g.fillStyle = s.bg; g.fillRect(0, 0, w, h); }
  for (const b of s.bands ?? []) { g.fillStyle = b.colour; g.fillRect(0, b.from * h, w, (b.to - b.from) * h); }
  if (s.lit === 'face') { const q = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.6); q.addColorStop(0, 'rgba(255,255,255,.10)'); q.addColorStop(1, 'rgba(0,0,0,.10)'); g.fillStyle = q; g.fillRect(0, 0, w, h); }
  if (s.border) { g.strokeStyle = s.border; g.lineWidth = Math.max(2, h * 0.05); g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth); }
  for (const a of s.art ?? []) art(g, a.kind, a.x * w, a.y * h, a.size * h, a.colour);
  if (!raised) for (const t of s.text) line(g, t, w, h);
  if (s.type !== 'window') weather(g, w, h, seeded(`sign ${seed}`));
}
/** Dust, runs from screws and the darkened rim that every outdoor sign has. */
function weather(g: Ctx, w: number, h: number, r: Rand): void {
  const rim = Math.min(w, h) * 0.12, q = g.createLinearGradient(0, h - rim, 0, h); q.addColorStop(0, 'rgba(60,45,30,0)'); q.addColorStop(1, 'rgba(60,45,30,.22)'); g.fillStyle = q; g.fillRect(0, h - rim, w, rim);
  for (let i = 0; i < 3 + w / 60; i++) {
    const x = r() * w, l = h * r.range(0.15, 0.7), s = g.createLinearGradient(0, 0, 0, l); s.addColorStop(0, `rgba(70,52,36,${r.range(0.05, 0.2)})`); s.addColorStop(1, 'rgba(70,52,36,0)'); g.fillStyle = s; g.fillRect(x, 0, r.range(1, Math.max(2, h * 0.03)), l);
  }
}
const PRICES = ['4,500', '6,000', '7,500', '8,900', '9,500', '11,000', '13,000'];
const DISHES = ['김치찌개', '제육볶음', '돈까스', '비빔밥', '순두부', '칼국수', '덮밥', '우동', '냉면', '볶음밥', '떡볶이', '튀김'];
function poster(g: Ctx, style: string, title: string, colour: string, w: number, h: number, r: Rand): void {
  g.fillStyle = style === 'notice' ? '#f4f1e8' : style === 'price' ? '#fffdf5' : colour; g.fillRect(0, 0, w, h);
  const ink = style === 'flyer' || style === 'banner' ? '#ffffff' : '#2b2320', L = (text: string, x: number, y: number, size: number, c = ink, font: TextLine['font'] = 'gothic', align: 'left' | 'center' = 'center'): void => line(g, { text, x, y, size, colour: c, font, align }, w, h);
  if (style === 'banner') { g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(0, h * 0.08, w, h * 0.04); L(title, 0.5, 0.52, 0.5, ink, 'black'); return; }
  if (style === 'menu') {
    g.fillStyle = 'rgba(255,255,255,.93)'; g.fillRect(w * 0.05, h * 0.2, w * 0.9, h * 0.76); L(title, 0.5, 0.11, 0.1, '#ffffff', 'black');
    const rows = Math.max(3, Math.round(h / w * 3)), art0 = r.pick(['bowl', 'noodle', 'meat', 'fish'] as const);
    const pitch = h * 0.74 / rows, s = Math.min(w * 0.3, pitch * 0.46), f = Math.min(w * 0.09, pitch * 0.21); // picture, name and price share one row without touching
    for (let i = 0; i < rows; i++) for (let k = 0; k < 2; k++) { const cx = w * (0.28 + k * 0.44), y = h * 0.215 + pitch * i; dish(g, cx, y + s * 0.5, s, r); L(r.pick(DISHES), cx / w, (y + s + f * 0.62) / h, f / h); L(r.pick(PRICES), cx / w, (y + s + f * 1.68) / h, f * 0.92 / h, '#b3261e'); }
    void art0; return;
  }
  if (style === 'price') { L(title, 0.5, 0.1, 0.1, colour, 'black'); for (let i = 0; i < 7; i++) { L(r.pick(DISHES), 0.08, 0.24 + i * 0.105, 0.062, ink, 'gothic', 'left'); L(r.pick(PRICES), 0.78, 0.24 + i * 0.105, 0.062, '#8c1d18'); } return; }
  if (style === 'notice') { L(title, 0.5, 0.16, 0.12, colour, 'black'); g.fillStyle = 'rgba(40,35,30,.75)'; for (let i = 0; i < 9; i++) g.fillRect(w * 0.1, h * (0.3 + i * 0.07), w * r.range(0.45, 0.8), Math.max(1, h * 0.018)); return; }
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.moveTo(0, h * r.range(0.45, 0.7)); g.lineTo(w, h * r.range(0.3, 0.55)); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  L(title, 0.5, 0.2, 0.15, ink, r.pick(['black', 'square', 'round'] as const)); art(g, r.pick(['mic', 'dumbbell', 'cup', 'dice', 'star', 'burger'] as const), w * 0.5, h * 0.52, Math.min(w, h) * 0.42, '#ffffff'); L(r.pick(['신규 회원 모집', '전 메뉴 할인', '학생 환영', '오늘만 특가', '오픈 이벤트']), 0.5, 0.84, 0.085, '#ffe27a', 'black');
}
function dish(g: Ctx, x: number, y: number, s: number, r: Rand): void {
  const c = (rad: number, fill: string): void => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); };
  c(s * 0.5, r.pick(['#2a2624', '#e9e4d8', '#7b3b22'])); c(s * 0.44, '#f6f2ea'); c(s * 0.4, r.pick(['#a63a1e', '#c8702a', '#8a5a2b', '#d9b25a', '#6d7f35']));
  for (let i = 0; i < 26; i++) { const a = r() * TAU, q = Math.sqrt(r()) * s * 0.34; g.fillStyle = r.pick(['#e8d7a5', '#5f8a3a', '#d8502c', '#f3ecd8', '#7a2f1a', '#f0b93c']); g.beginPath(); g.ellipse(x + Math.cos(a) * q, y + Math.sin(a) * q, s * r.range(0.02, 0.07), s * r.range(0.015, 0.04), r() * TAU, 0, TAU); g.fill(); }
}
/** Small pictograms, drawn in one colour with cut-outs. s is the full height. */
function art(g: Ctx, kind: Art, x: number, y: number, s: number, colour: string): void {
  g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = g.strokeStyle = colour; g.lineWidth = 0.07; g.lineCap = 'round'; g.lineJoin = 'round';
  const fill = (f: () => void): void => { g.beginPath(); f(); g.fill(); }, line = (f: () => void): void => { g.beginPath(); f(); g.stroke(); };
  const steam = (): void => { for (const k of [-0.16, 0, 0.16]) line(() => { g.moveTo(k, -0.16); g.bezierCurveTo(k + 0.08, -0.26, k - 0.08, -0.34, k, -0.46); }); };
  const bowl = (): void => { fill(() => { g.moveTo(-0.42, 0); g.lineTo(0.42, 0); g.bezierCurveTo(0.4, 0.3, 0.22, 0.4, 0.14, 0.42); g.lineTo(-0.14, 0.42); g.bezierCurveTo(-0.22, 0.4, -0.4, 0.3, -0.42, 0); }); };
  switch (kind) {
    case 'bowl': bowl(); steam(); break;
    case 'noodle': bowl(); for (const k of [-0.2, -0.07, 0.06, 0.19]) line(() => { g.moveTo(k, -0.02); g.bezierCurveTo(k + 0.1, -0.12, k - 0.08, -0.2, k + 0.03, -0.3); }); line(() => { g.moveTo(-0.35, -0.42); g.lineTo(0.36, -0.12); }); break;
    case 'cup': fill(() => { g.moveTo(-0.3, -0.1); g.lineTo(0.22, -0.1); g.lineTo(0.16, 0.38); g.lineTo(-0.24, 0.38); }); line(() => g.arc(0.24, 0.1, 0.13, -1.4, 1.4)); steam(); break;
    case 'chicken': fill(() => { g.ellipse(-0.08, 0.08, 0.3, 0.24, -0.5, 0, TAU); }); line(() => { g.moveTo(0.16, -0.12); g.lineTo(0.36, -0.32); }); fill(() => { g.arc(0.34, -0.38, 0.07, 0, TAU); g.arc(0.42, -0.3, 0.07, 0, TAU); }); break;
    case 'fish': fill(() => { g.ellipse(-0.06, 0, 0.32, 0.18, 0, 0, TAU); g.moveTo(0.2, 0); g.lineTo(0.46, -0.2); g.lineTo(0.46, 0.2); }); break;
    case 'gimbap': for (const [a, b] of [[-0.24, 0.1], [0.05, 0], [0.3, 0.14]]) { fill(() => g.arc(a, b, 0.21, 0, TAU)); g.fillStyle = '#f7f3e8'; fill(() => g.arc(a, b, 0.16, 0, TAU)); g.fillStyle = '#d85a2a'; fill(() => g.arc(a - 0.03, b, 0.06, 0, TAU)); g.fillStyle = '#5c8a3a'; fill(() => g.arc(a + 0.05, b + 0.02, 0.05, 0, TAU)); g.fillStyle = colour; } break;
    case 'mic': fill(() => g.arc(0.14, -0.22, 0.2, 0, TAU)); g.lineWidth = 0.16; line(() => { g.moveTo(0.02, -0.08); g.lineTo(-0.28, 0.36); }); break;
    case 'scissors': for (const k of [-1, 1]) { line(() => { g.moveTo(k * 0.16, 0.18); g.lineTo(-k * 0.2, -0.44); }); line(() => g.arc(k * 0.2, 0.3, 0.12, 0, TAU)); } break;
    case 'pizza': fill(() => { g.moveTo(-0.38, -0.26); g.quadraticCurveTo(0, -0.46, 0.38, -0.26); g.lineTo(0, 0.44); }); g.fillStyle = 'rgba(255,255,255,.75)'; for (const [a, b] of [[-0.12, -0.14], [0.12, -0.1], [0, 0.12]]) fill(() => g.arc(a, b, 0.06, 0, TAU)); break;
    case 'burger': fill(() => { g.moveTo(-0.38, -0.06); g.bezierCurveTo(-0.36, -0.42, 0.36, -0.42, 0.38, -0.06); }); fill(() => g.rect(-0.4, 0.01, 0.8, 0.09)); fill(() => { g.moveTo(-0.38, 0.16); g.lineTo(0.38, 0.16); g.lineTo(0.3, 0.36); g.lineTo(-0.3, 0.36); }); break;
    case 'beer': fill(() => g.rect(-0.26, -0.18, 0.4, 0.58)); fill(() => { g.arc(-0.2, -0.22, 0.12, 0, TAU); g.arc(-0.04, -0.28, 0.14, 0, TAU); g.arc(0.1, -0.22, 0.12, 0, TAU); }); line(() => g.arc(0.16, 0.1, 0.15, -1.5, 1.5)); break;
    case 'bread': fill(() => { g.moveTo(-0.34, 0.32); g.lineTo(-0.34, -0.06); g.bezierCurveTo(-0.5, -0.4, 0.5, -0.4, 0.34, -0.06); g.lineTo(0.34, 0.32); }); break;
    case 'dice': line(() => g.rect(-0.32, -0.32, 0.64, 0.64)); for (const [a, b] of [[-0.15, -0.15], [0.15, 0.15], [0, 0], [0.15, -0.15], [-0.15, 0.15]]) fill(() => g.arc(a, b, 0.055, 0, TAU)); break;
    case 'moon': fill(() => { g.arc(0, 0, 0.42, 0.9, 5.4); g.bezierCurveTo(0, -0.12, 0, 0.16, 0.26, 0.33); }); break;
    case 'leaf': fill(() => { g.moveTo(-0.3, 0.36); g.bezierCurveTo(-0.44, -0.2, 0.1, -0.44, 0.4, -0.38); g.bezierCurveTo(0.42, 0.06, 0.1, 0.4, -0.3, 0.36); }); break;
    case 'dumbbell': g.lineWidth = 0.1; line(() => { g.moveTo(-0.3, 0); g.lineTo(0.3, 0); }); for (const k of [-1, 1]) { fill(() => g.rect(k * 0.3 - 0.06, -0.26, 0.12, 0.52)); fill(() => g.rect(k * 0.42 - 0.04, -0.16, 0.08, 0.32)); } break;
    case 'pin': fill(() => { g.arc(0, -0.28, 0.14, 0, TAU); }); fill(() => { g.moveTo(-0.07, -0.14); g.lineTo(0.07, -0.14); g.bezierCurveTo(0.28, 0.2, 0.16, 0.44, 0, 0.44); g.bezierCurveTo(-0.16, 0.44, -0.28, 0.2, -0.07, -0.14); }); break;
    case 'pill': g.lineWidth = 0.22; line(() => { g.moveTo(-0.16, 0.16); g.lineTo(0.16, -0.16); }); break;
    case 'meat': fill(() => { g.ellipse(0, 0, 0.4, 0.28, -0.3, 0, TAU); }); g.fillStyle = 'rgba(255,255,255,.8)'; fill(() => g.ellipse(-0.1, 0.02, 0.09, 0.06, 0, 0, TAU)); break;
    case 'icecream': fill(() => { g.moveTo(-0.2, 0); g.lineTo(0.2, 0); g.lineTo(0, 0.46); }); fill(() => g.arc(0, -0.16, 0.24, 0, TAU)); break;
    case 'star': fill(() => { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 0.19 : 0.46; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } }); break;
  }
  g.restore();
}
