import type { HudState } from '../contracts/hud.ts';
import type { WorldQuery } from '../contracts/world.ts';
import { arrow, doorSeal, drawRoute, MAP, pin, seal, type Carto } from './carto.ts';
import { layOut, type Box, type HallMark } from './halls.ts';
import type { Guide } from './waypoint.ts';

const BAKE = 2;
export interface RadarView { x: number; z: number; /** radians, up on the dial */ heading: number; /** radians */ facing: number; speed: number; driving: boolean }

/** Round map in the corner. The city is painted once into a picture, so a frame only turns and copies it. */
export class Radar {
  readonly canvas = document.createElement('canvas'); readonly #g: CanvasRenderingContext2D; readonly #city: OffscreenCanvas; readonly #x0: number; readonly #z0: number; #range = 85; #size = 0; #ratio = 1; readonly #spots: number[] = []; readonly #halls: readonly HallMark[]; readonly #names = new Map<string, HTMLCanvasElement>();
  constructor(world: WorldQuery, carto: Carto, halls: readonly HallMark[]) {
    this.#halls = halls;
    this.#g = this.canvas.getContext('2d')!; this.canvas.className = 'radar'; this.canvas.setAttribute('role', 'img'); this.canvas.setAttribute('aria-label', '주변 지도');
    const b = world.bounds; this.#x0 = b.minX; this.#z0 = b.minZ; this.#city = new OffscreenCanvas(Math.ceil((b.maxX - b.minX) * BAKE), Math.ceil((b.maxZ - b.minZ) * BAKE));
    const g = this.#city.getContext('2d')!; g.fillStyle = MAP.paper; g.fillRect(0, 0, this.#city.width, this.#city.height); g.setTransform(BAKE, 0, 0, BAKE, -b.minX * BAKE, -b.minZ * BAKE); carto.draw(g, BAKE);
  }
  resize(): void { this.#ratio = Math.min(2, devicePixelRatio || 1); const s = Math.round(this.canvas.clientWidth * this.#ratio); if (s > 0 && s !== this.#size) { this.#size = s; this.canvas.width = this.canvas.height = s; } }
  /** A name with a pale edge, painted once per size. */
  #name(text: string, px: number): HTMLCanvasElement {
    const key = `${text}:${px}`; let c = this.#names.get(key); if (c) return c; c = document.createElement('canvas'); const g = c.getContext('2d')!, font = `600 ${px}px "Plex KR", sans-serif`, edge = Math.max(2, px * 0.28);
    g.font = font; c.width = Math.ceil(g.measureText(text).width + edge * 2); c.height = Math.ceil(px * 1.3 + edge); g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = edge; g.strokeStyle = '#f7f8f6'; g.strokeText(text, c.width / 2, c.height / 2); g.fillStyle = MAP.ink; g.fillText(text, c.width / 2, c.height / 2); this.#names.set(key, c); return c;
  }
  draw(v: RadarView, hud: Readonly<HudState>, guide: Guide, routeFrom: number, dt: number): void {
    const S = this.#size; if (S === 0) return;
    const g = this.#g, c = S / 2, edge = S * 0.055, R = c - edge, want = v.driving ? 110 + Math.min(1, v.speed / 22) * 110 : 78;
    this.#range += (want - this.#range) * (1 - Math.exp(-dt / 0.6)); const k = R / this.#range;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S);
    g.fillStyle = '#f4f5f3'; g.beginPath(); g.arc(c, c, c - 1, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(c, c, R - 2 * this.#ratio, 0, 7); g.clip(); g.fillStyle = MAP.paper; g.fillRect(0, 0, S, S);
    g.translate(c, c); g.rotate(v.heading); g.scale(k, k); g.translate(-v.x, -v.z);
    // Copy only the part under the dial.
    const r = this.#range * 1.03, sx = Math.max(0, (v.x - r - this.#x0) * BAKE), sz = Math.max(0, (v.z - r - this.#z0) * BAKE), ex = Math.min(this.#city.width, (v.x + r - this.#x0) * BAKE), ez = Math.min(this.#city.height, (v.z + r - this.#z0) * BAKE);
    if (ex > sx && ez > sz) g.drawImage(this.#city, sx, sz, ex - sx, ez - sz, sx / BAKE + this.#x0, sz / BAKE + this.#z0, (ex - sx) / BAKE, (ez - sz) / BAKE);
    if (hud.route) drawRoute(g, hud.route, routeFrom, 4.5 * this.#ratio / k, { x: v.x, z: v.z, r }); else if (guide.route) drawRoute(g, guide.route, Math.max(0, guide.next - 1), 4.5 * this.#ratio / k, { x: v.x, z: v.z, r });
    g.restore();
    const cos = Math.cos(v.heading), sin = Math.sin(v.heading), size = Math.round(S * 0.094), inner = R - size * 0.62;
    const put = (x: number, z: number, keep: boolean): [number, number] | null => { const dx = (x - v.x) * k, dz = (z - v.z) * k; let px = dx * cos - dz * sin, py = dx * sin + dz * cos; const d = Math.hypot(px, py); if (d > inner) { if (!keep) return null; px *= inner / d; py *= inner / d; } return [c + px, c + py]; };
    // A row of shops would be a heap of seals: one stands for those it would cover.
    let n = 0; const spots = this.#spots; for (const m of hud.markers) { if (m.kind === 'objective') continue; const p = put(m.position.x, m.position.z, false); if (!p) continue; let free = true; for (let i = 0; i < n && free; i += 2) free = Math.hypot(spots[i] - p[0], spots[i + 1] - p[1]) > size * 0.8; if (!free) continue; spots[n++] = p[0]; spots[n++] = p[1]; g.drawImage(seal(m.kind, size), Math.round(p[0] - size / 2), Math.round(p[1] - size / 2)); }
    for (const m of hud.markers) { if (m.kind !== 'objective') continue; const p = put(m.position.x, m.position.z, true)!, big = Math.round(size * 1.12); g.drawImage(seal(m.kind, big), Math.round(p[0] - big / 2), Math.round(p[1] - big / 2)); }
    this.#doors(put, n, hud, size, c, inner);
    if (guide.target) { const p = put(guide.target.x, guide.target.z, true)!; pin(g, p[0], p[1] + size * 0.3, size * 0.62); }
    arrow(g, c, c, S * 0.043, v.heading - v.facing);
    // Rim: health on the left half, breath on the right half.
    const mid = c - edge * 0.5, half = Math.PI * 0.44; g.lineCap = 'butt'; g.lineWidth = edge * 0.56;
    for (const [from, value, colour, dir] of [[Math.PI, hud.health / 100, hud.health < 35 ? MAP.crimson : MAP.ink, 1], [0, hud.stamina, '#5b6469', -1]] as const) {
      g.strokeStyle = '#d3d8d8'; g.beginPath(); g.arc(c, c, mid, from - half, from + half); g.stroke();
      const n = Math.min(1, Math.max(0, value)); if (n > 0.004) { g.strokeStyle = colour; g.beginPath(); if (dir === 1) g.arc(c, c, mid, from + -half, from - half + 2 * half * n); else g.arc(c, c, mid, from + half - 2 * half * n, from + half); g.stroke(); }
    }
    const nx = c + Math.sin(v.heading) * mid, ny = c - Math.cos(v.heading) * mid, pr = edge * 0.86; g.fillStyle = MAP.ink; g.beginPath(); g.arc(nx, ny, pr, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = `600 ${Math.round(pr * 1.25)}px "Plex KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('북', nx, ny + pr * 0.06);
  }
  /** Buildings to walk into, with their names. They give way to everything the game itself marks and to the player in the middle. */
  #doors(put: (x: number, z: number, keep: boolean) => [number, number] | null, marks: number, hud: Readonly<HudState>, size: number, c: number, inner: number): void {
    const near: { m: HallMark; x: number; y: number; w: number; name: HTMLCanvasElement }[] = [], px = Math.round(size * 0.68); for (const m of this.#halls) { const p = put(m.x, m.z, false); if (!p) continue; const name = this.#name(m.hall.name, px); near.push({ m, x: p[0], y: p[1], w: name.width, name }); }
    if (!near.length) return; const g = this.#g, half = size / 2, taken: Box[] = [[c - half, c - half, c + half, c + half]], own = Math.round(size * 0.9); near.sort((a, b) => Math.hypot(a.x - c, a.y - c) - Math.hypot(b.x - c, b.y - c));
    for (let i = 0; i < marks; i += 2) taken.push([this.#spots[i] - half, this.#spots[i + 1] - half, this.#spots[i] + half, this.#spots[i + 1] + half]); for (const m of hud.markers) if (m.kind === 'objective') { const p = put(m.position.x, m.position.z, true)!; taken.push([p[0] - half, p[1] - half, p[0] + half, p[1] + half]); }
    const reach = inner + half, laid = layOut(near, { size: own, line: near[0].name.height, fits: (b) => Math.max(Math.hypot(b[0] - c, b[1] - c), Math.hypot(b[2] - c, b[1] - c), Math.hypot(b[0] - c, b[3] - c), Math.hypot(b[2] - c, b[3] - c)) < reach }, taken);
    laid.forEach((q, i) => { if (!q) return; const { m, name } = near[i]; g.drawImage(doorSeal(own, m.hall.rooms), Math.round(q.seal[0] - own / 2), Math.round(q.seal[1] - own / 2)); if (q.tag) g.drawImage(name, Math.round(q.tag[0] - name.width / 2), Math.round(q.tag[1] - name.height / 2)); });
  }
}
