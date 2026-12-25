import type { Vec3 } from '../contracts/math.ts';
import type { HudState } from '../contracts/hud.ts';
import type { WorldQuery } from '../contracts/world.ts';
import { HALL_KIND, MARKER_KINDS, streetName } from './format.ts';
import { buildingName, hallOfBuilding } from './halls.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const MAP = { paper: '#e9ecea', park: '#cbd8c9', field: '#d6ddd0', water: '#b4c7d1', building: '#c3c8ca', named: '#a5adb1', edge: '#8b9498', road: '#ffffff', casing: '#aab1b4', path: '#f7f8f6', ink: '#15171a', crimson: '#8b1029' } as const;
const GREEN = new Set(['wood', 'park', 'grass', 'forest', 'garden', 'scrub']), FIELD = new Set(['pitch', 'stadium', 'track', 'sand']), WATER = new Set(['water', 'fountain']);
const CLASS = { trunk: 0, primary: 0, secondary: 0, primary_link: 0, trunk_link: 0, secondary_link: 0, tertiary: 1, tertiary_link: 1, residential: 1, unclassified: 1, living_street: 1, service: 2, pedestrian: 2, footway: 3, path: 3, cycleway: 3, steps: 3, track: 3 } as Record<string, 0 | 1 | 2 | 3>;
export interface Label { text: string; x: number; z: number; /** larger is drawn first */ weight: number; kind: 'building' | 'road' | 'area'; /** a building with a mark of its own, which carries the name while the marks are shown */ hall?: boolean }

/** Shapes of the whole map as reusable paths, in metres. */
export class Carto {
  readonly #green = new Path2D(); readonly #field = new Path2D(); readonly #water = new Path2D(); readonly #plain = new Path2D(); readonly #named = new Path2D();
  readonly #roads: { path: Path2D; width: number; level: number }[] = [];
  readonly labels: Label[] = [];
  constructor(w: WorldQuery) {
    const trace = (p: Path2D, ring: readonly (readonly [number, number])[]): void => { ring.forEach(([x, z], i) => { if (i) p.lineTo(x, z); else p.moveTo(x, z); }); p.closePath(); };
    const middle = (ring: readonly (readonly [number, number])[]): [number, number] => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, z] of ring) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } return [(a + c) / 2, (b + d) / 2]; };
    for (const a of w.areas) {
      const p = GREEN.has(a.kind) ? this.#green : FIELD.has(a.kind) ? this.#field : WATER.has(a.kind) ? this.#water : null;
      if (p) { trace(p, a.ring); if (a.name && a.kind !== 'pitch') { const [x, z] = middle(a.ring); this.labels.push({ text: a.name, x, z, weight: 900, kind: 'area' }); } }
    }
    for (const b of w.buildings) {
      const p = b.name && !HOUSE.test(b.name) ? this.#named : this.#plain; trace(p, b.ring); for (const q of b.holes) trace(p, q);
      if (p === this.#named) { const [x, z] = middle(b.ring); this.labels.push({ text: buildingName(b)!, x, z, weight: b.area, kind: 'building', hall: hallOfBuilding(b.id) !== null }); }
    }
    const byWidth = new Map<string, { path: Path2D; width: number; level: number }>(), longest = new Map<string, { length: number; x: number; z: number }>();
    for (const r of w.roads) {
      const level = CLASS[r.kind]; if (level === undefined || r.tunnel) continue;
      const width = Math.max(level === 3 ? 1.6 : 3, Math.round(r.width)), key = `${level}:${width}`; let e = byWidth.get(key); if (!e) byWidth.set(key, (e = { path: new Path2D(), width, level }));
      let length = 0; r.points.forEach((p, i) => { if (i) { e.path.lineTo(p.x, p.z); length += Math.hypot(p.x - r.points[i - 1].x, p.z - r.points[i - 1].z); } else e.path.moveTo(p.x, p.z); });
      if (r.name && level < 3) { const old = longest.get(r.name), m = r.points[r.points.length >> 1]; if (!old || old.length < length) longest.set(r.name, { length, x: m.x, z: m.z }); }
    }
    this.#roads.push(...[...byWidth.values()].sort((a, b) => b.level - a.level));
    for (const [text, v] of longest) if (v.length > 40) this.labels.push({ text: streetName(text), x: v.x, z: v.z, weight: 300 + v.length * 2, kind: 'road' });
    this.labels.sort((a, b) => b.weight - a.weight);
  }
  /** The caller sets a transform that maps metres to pixels. scale: pixels per metre. */
  draw(g: Ctx, scale: number): void {
    g.fillStyle = MAP.park; g.fill(this.#green); g.fillStyle = MAP.field; g.fill(this.#field); g.fillStyle = MAP.water; g.fill(this.#water);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const casing of [true, false]) for (const r of this.#roads) {
      if (r.level === 3 && (casing || scale < 0.55)) continue;
      g.lineWidth = Math.max(r.width, (r.level === 0 ? 2.4 : 1) / scale) + (casing ? 1.6 / scale : 0); g.strokeStyle = casing ? MAP.casing : r.level === 3 ? MAP.path : MAP.road; g.stroke(r.path);
    }
    g.fillStyle = MAP.building; g.fill(this.#plain, 'evenodd'); g.fillStyle = MAP.named; g.fill(this.#named, 'evenodd');
    if (scale > 0.7) { g.lineWidth = 0.8 / scale; g.strokeStyle = MAP.edge; g.stroke(this.#plain); g.stroke(this.#named); }
  }
}
/** Apartment blocks and housing names would bury the campus. */
const HOUSE = /^\d+$|^\d+동$|빌라|맨션|하우스$|원룸|주택|빌딩$|아파트|오피스텔|에이동|힐스|스테이|창고|장례|에스더|수성빌|명정원/;

const glyphs = new Map<string, HTMLCanvasElement>();
/** Square seal with one syllable. The objective is the only filled crimson one. */
export function seal(kind: HudState['markers'][number]['kind'], px: number): HTMLCanvasElement {
  const key = `${kind}:${px}`; let c = glyphs.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d')!, r = px * 0.16, main = kind === 'objective', e = px * 0.06;
  g.fillStyle = '#f7f8f6'; g.beginPath(); g.roundRect(0, 0, px, px, r * 1.3); g.fill();
  g.fillStyle = main ? MAP.crimson : MAP.ink; g.beginPath(); g.roundRect(e, e, px - 2 * e, px - 2 * e, r); g.fill();
  g.fillStyle = '#ffffff'; g.font = `600 ${Math.round(px * 0.6)}px "Plex KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(MARKER_KINDS[kind].glyph, px / 2, px * 0.54);
  glyphs.set(key, c); return c;
}
/** Mark of a building with rooms to walk into: an open seal, so that it never looks like something to do. The gate, which has no rooms, is drawn in ink. */
export function doorSeal(px: number, rooms: boolean): HTMLCanvasElement {
  const key = `door:${rooms}:${px}`; let c = glyphs.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d')!, line = Math.max(1.5, px * 0.1), e = px * 0.05 + line / 2;
  g.fillStyle = '#f7f8f6'; g.beginPath(); g.roundRect(0, 0, px, px, px * 0.2); g.fill(); g.strokeStyle = g.fillStyle = rooms ? MAP.crimson : MAP.ink; g.lineWidth = line; g.beginPath(); g.roundRect(e, e, px - 2 * e, px - 2 * e, px * 0.12); g.stroke();
  g.font = `600 ${Math.round(px * 0.56)}px "Plex KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(HALL_KIND.glyph, px / 2, px * 0.54); glyphs.set(key, c); return c;
}
/** near: only the parts that can be seen from a point within r metres are drawn. */
export function drawRoute(g: Ctx, route: readonly Vec3[], from: number, width: number, near?: { x: number; z: number; r: number }): void {
  if (route.length - from < 1) return; g.beginPath(); let on = false;
  for (let i = Math.max(1, from + 1); i < route.length; i++) { const a = route[i - 1], b = route[i]; if (near && Math.hypot(a.x - near.x, a.z - near.z) > near.r + Math.hypot(b.x - a.x, b.z - a.z)) { on = false; continue; } if (!on) { g.moveTo(a.x, a.z); on = true; } g.lineTo(b.x, b.z); }
  g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = width * 1.7; g.strokeStyle = '#f7f8f6'; g.stroke(); g.lineWidth = width; g.strokeStyle = MAP.crimson; g.stroke();
}
export function pin(g: Ctx, x: number, y: number, size: number): void {
  g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - size * 0.2, y - size * 0.5, x - size * 0.5, y - size * 0.62, x - size * 0.5, y - size); g.arc(x, y - size, size * 0.5, Math.PI, 0); g.bezierCurveTo(x + size * 0.5, y - size * 0.62, x + size * 0.2, y - size * 0.5, x, y); g.closePath();
  g.fillStyle = MAP.crimson; g.fill(); g.lineWidth = Math.max(1.5, size * 0.09); g.strokeStyle = '#f7f8f6'; g.stroke(); g.beginPath(); g.arc(x, y - size, size * 0.18, 0, 7); g.fillStyle = '#f7f8f6'; g.fill();
}
export function arrow(g: Ctx, x: number, y: number, size: number, turn: number): void {
  g.save(); g.translate(x, y); g.rotate(turn); g.beginPath(); g.moveTo(0, -size); g.lineTo(size * 0.72, size * 0.78); g.lineTo(0, size * 0.4); g.lineTo(-size * 0.72, size * 0.78); g.closePath(); g.fillStyle = MAP.ink; g.fill(); g.lineWidth = size * 0.22; g.lineJoin = 'round'; g.strokeStyle = '#ffffff'; g.stroke(); g.fill(); g.restore();
}
