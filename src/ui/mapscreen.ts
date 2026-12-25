import type { HudState } from '../contracts/hud.ts';
import type { Services } from '../contracts/loop.ts';
import { cue } from '../audio/cues.ts';
import { arrow, doorSeal, drawRoute, MAP, pin, seal, type Carto } from './carto.ts';
import { h } from './dom.ts';
import { distance, HALL_KIND, MARKER_KINDS, streetName } from './format.ts';
import { buildingName, hallOfBuilding, layOut, nearestDoor, overlaps, type Box, type HallMark, type Laid } from './halls.ts';
import type { Guide } from './waypoint.ts';

type Kind = HudState['markers'][number]['kind'];
const KINDS = Object.keys(MARKER_KINDS) as Kind[];
const MAX = 5;
/** Size of a mark and height of a name on the sheet, pixels. */
const SEAL = 22, LINE = 18;

/** The printed campus map: drag, zoom, tick what to show, and mark one destination. */
export class MapScreen {
  readonly root: HTMLElement; readonly #canvas = h<HTMLCanvasElement>('canvas', { tabindex: '0', role: 'application', 'aria-label': '캠퍼스 지도. 방향키로 움직이고 엔터로 목적지를 찍습니다.' });
  readonly #s: Services; readonly #carto: Carto; readonly #guide: Guide; readonly #shown = new Set<Kind>(KINDS); readonly #list = h('ul.places', null); readonly #target = h('p.target', null); readonly #scaleText = h('span', null); readonly #counts = new Map<Kind, HTMLElement>(); readonly #clear: HTMLButtonElement;
  #x = 0; #z = 0; #k = 1.1; #w = 0; #h = 0; #ratio = 1; #dirty = true; #cross = false; #drag: { x: number; y: number; moved: number } | null = null; #seen = ''; readonly #halls: readonly HallMark[]; #open = true; /** Marks of the buildings as they were painted last, for the pointer. */ #laid: { m: HallMark; at: Laid['seal'] }[] = [];

  constructor(s: Services, carto: Carto, guide: Guide, halls: readonly HallMark[], close: () => void) {
    this.#halls = halls; this.#s = s; this.#carto = carto; this.#guide = guide;
    const box = (k: Kind): HTMLElement => { const n = h('small', null, '0'); this.#counts.set(k, n); const input = h<HTMLInputElement>('input', { type: 'checkbox', checked: true, onchange: () => { if (input.checked) this.#shown.add(k); else this.#shown.delete(k); cue('toggle'); this.#dirty = true; this.#places(true); } }); return h('label.tick', null, input, h('i', null), h('b.glyph', { 'data-kind': k }, MARKER_KINDS[k].glyph), h('span', null, MARKER_KINDS[k].label), n); };
    const doors = h<HTMLInputElement>('input', { type: 'checkbox', checked: true, onchange: () => { this.#open = doors.checked; cue('toggle'); this.#dirty = true; this.#places(true); } }), buildings = h('label.tick', null, doors, h('i', null), h('b.glyph', { 'data-kind': 'hall' }, HALL_KIND.glyph), h('span', null, HALL_KIND.label), h('small', null, String(halls.filter((q) => q.hall.rooms).length)));
    this.#clear = h<HTMLButtonElement>('button.plain', { type: 'button', onclick: () => { this.#mark(null); } }, '목적지 지우기');
    const zoom = (f: number, name: string, sign: string): HTMLElement => h('button.zoom', { type: 'button', 'aria-label': name, onclick: () => { this.zoom(f); } }, sign);
    this.root = h('div.screen.mapscreen', { role: 'dialog', 'aria-label': '지도' },
      h('aside', null, h('header', null, h('h2', null, '캠퍼스 안내도'), this.#target), h('fieldset', null, h('legend', null, '표시'), buildings, ...KINDS.map(box)), h('h3', null, '가까운 곳'), this.#list, h('div.row', null, this.#clear, h('button.main', { type: 'button', onclick: close }, '지도 접기'))),
      h('div.sheet', null, this.#canvas, h('div.zooms', null, zoom(1.35, '확대', '+'), zoom(1 / 1.35, '축소', '-'), h('button.zoom.here', { type: 'button', onclick: () => { this.#home(); this.#hold(); } }, '내 위치')), h('div.titleblock', null, h('div', null, h('span', null, '축척'), this.#scaleText), h('div', null, h('span', null, '출처'), h('span', null, '© OpenStreetMap contributors, Overture Maps')))));
    const c = this.#canvas;
    c.addEventListener('pointerdown', (e) => { this.#drag = { x: e.clientX, y: e.clientY, moved: 0 }; c.setPointerCapture(e.pointerId); this.#cross = false; });
    c.addEventListener('pointermove', (e) => { const d = this.#drag; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.moved += Math.abs(dx) + Math.abs(dy); d.x = e.clientX; d.y = e.clientY; if (d.moved > 4) { this.#x -= dx / this.#k; this.#z -= dy / this.#k; this.#hold(); } });
    c.addEventListener('pointerup', (e) => { const d = this.#drag; this.#drag = null; if (d && d.moved <= 4) { const r = c.getBoundingClientRect(); this.#pick(e.clientX - r.x, e.clientY - r.y); } });
    c.addEventListener('wheel', (e) => { e.preventDefault(); const r = c.getBoundingClientRect(); this.zoom(Math.exp(-e.deltaY * 0.0014), e.clientX - r.x, e.clientY - r.y); }, { passive: false });
    c.addEventListener('focus', () => { this.#cross = c.matches(':focus-visible'); this.#dirty = true; }); c.addEventListener('blur', () => { this.#cross = false; this.#dirty = true; });
  }
  #home(): void { const p = this.#s.entities.get(this.#s.entities.playerId); if (p) { this.#x = p.position.x; this.#z = p.position.z; } }
  open(): void { this.#home(); this.#k = 1.25; this.#w = 0; this.#seen = ''; this.#dirty = true; this.#places(true); this.#retarget(); }
  get focused(): boolean { return document.activeElement === this.#canvas; }
  /** Moves the sheet by a share of its size. */
  pan(dx: number, dy: number): void { this.#cross = true; this.#x += dx * 70 / this.#k; this.#z += dy * 70 / this.#k; this.#hold(); }
  zoom(f: number, px = this.#w / 2, py = this.#h / 2): void { const wx = this.#x + (px - this.#w / 2) / this.#k, wz = this.#z + (py - this.#h / 2) / this.#k; this.#k = Math.min(MAX, Math.max(this.#least(), this.#k * f)); this.#x = wx - (px - this.#w / 2) / this.#k; this.#z = wz - (py - this.#h / 2) / this.#k; this.#hold(); }
  confirm(): void { this.#pick(this.#w / 2, this.#h / 2); }
  /** Smallest scale at which the map still covers the whole sheet. */
  #least(): number { const b = this.#s.world.bounds; return Math.max(this.#w / (b.maxX - b.minX), this.#h / (b.maxZ - b.minZ)); }
  #hold(): void { this.#k = Math.max(this.#k, this.#least()); const b = this.#s.world.bounds, fit = (v: number, a: number, c: number, view: number): number => (c - a <= view ? (a + c) / 2 : Math.min(c - view / 2, Math.max(a + view / 2, v))); this.#x = fit(this.#x, b.minX, b.maxX, this.#w / this.#k); this.#z = fit(this.#z, b.minZ, b.maxZ, this.#h / this.#k); this.#dirty = true; }
  #pick(px: number, py: number): void {
    const x = this.#x + (px - this.#w / 2) / this.#k, z = this.#z + (py - this.#h / 2) / this.#k, reach = 20 / this.#k;
    const m = this.#s.hud.markers.filter((q) => this.#shown.has(q.kind)).map((q) => ({ q, d: Math.hypot(q.position.x - x, q.position.z - z) })).filter((v) => v.d < reach).sort((a, b) => a.d - b.d)[0]?.q;
    if (m) { this.#mark({ x: m.position.x, z: m.position.z, label: m.label }); return; }
    const t = this.#guide.target; if (t && Math.hypot(t.x - x, t.z - z) < reach) { this.#mark(null); return; }
    const seen = this.#open ? this.#laid.find((q) => Math.max(Math.abs(q.at[0] - px), Math.abs(q.at[1] - py)) <= SEAL / 2 + 4)?.m : undefined; if (seen) { this.#lead(seen); return; }
    // A click anywhere on such a building means its door.
    const b = this.#s.world.buildingAt(x, z), into = b && hallOfBuilding(b.id), door = into && this.#halls.find((q) => q.hall === into); if (door) { this.#lead(door); return; } const road = this.#s.world.nearestRoad(x, z, { maxDistance: 25 });
    this.#mark({ x, z, label: (b && buildingName(b)) ?? (road?.name ? streetName(road.name) : '찍은 곳') });
  }
  /** Marks the door of a building that is closest to the player. */
  #lead(m: HallMark): void { const p = this.#s.entities.get(this.#s.entities.playerId)?.position ?? m; this.#mark({ ...nearestDoor(m, p.x, p.z), label: m.hall.name }); }
  #mark(w: { x: number; z: number; label: string } | null): void { cue(w ? 'select' : 'back'); this.#guide.set(w); this.#retarget(); this.#dirty = true; }
  #retarget(): void {
    const t = this.#guide.target, r = this.#guide.route; this.#clear.disabled = t === null; let m = 0; if (r) for (let i = 1; i < r.length; i++) m += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
    this.#target.replaceChildren(t ? `목적지 ${t.label}` : '지도를 눌러 목적지 표시', h('b', null, t ? (r ? distance(m) : '이어지는 길 없음') : ''));
  }
  #places(force = false): void {
    const p = this.#s.entities.get(this.#s.entities.playerId), all = this.#s.hud.markers, key = all.map((m) => m.id).join(); if (!force && key === this.#seen) return; this.#seen = key;
    for (const k of KINDS) this.#counts.get(k)!.textContent = String(all.filter((m) => m.kind === k).length);
    const away = (x: number, z: number): number => (p ? Math.hypot(x - p.position.x, z - p.position.z) : 0), show = (x: number, z: number): void => { this.#x = x; this.#z = z; this.#hold(); };
    const near = [
      ...all.filter((m) => this.#shown.has(m.kind)).map((m) => ({ kind: m.kind as string, glyph: MARKER_KINDS[m.kind].glyph as string, label: m.label, d: away(m.position.x, m.position.z), go: () => { show(m.position.x, m.position.z); this.#mark({ x: m.position.x, z: m.position.z, label: m.label }); } })).sort((a, b) => a.d - b.d).slice(0, 30),
      ...(this.#open ? this.#halls : []).map((m) => ({ kind: m.hall.rooms ? 'hall' : 'gate', glyph: HALL_KIND.glyph as string, label: m.hall.name, d: Math.min(...m.doors.map((q) => away(q.x, q.z))), go: () => { show(m.x, m.z); this.#lead(m); } })),
    ].sort((a, b) => a.d - b.d);
    this.#list.replaceChildren(...(near.length ? near.map((q) => h('li', null, h('button.place', { type: 'button', onclick: q.go }, h('b.glyph', { 'data-kind': q.kind }, q.glyph), h('span', null, q.label), h('small', null, distance(q.d))))) : [h('li.empty', null, '표시할 곳이 없습니다. 위에서 종류를 켜거나 지도를 직접 눌러 주세요.')]));
  }
  frame(): void {
    const c = this.#canvas, ratio = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, height = c.clientHeight; if (w === 0) return;
    if (w !== this.#w || height !== this.#h || ratio !== this.#ratio) { this.#w = w; this.#h = height; this.#ratio = ratio; c.width = Math.round(w * ratio); c.height = Math.round(height * ratio); this.#hold(); }
    this.#places(); if (this.#dirty) { this.#dirty = false; this.#paint(); }
  }
  #paint(): void {
    const g = this.#canvas.getContext('2d')!, q = this.#ratio, k = this.#k, W = this.#w, H = this.#h, sx = (x: number): number => (x - this.#x) * k + W / 2, sz = (z: number): number => (z - this.#z) * k + H / 2;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#dde1df'; g.fillRect(0, 0, W * q, H * q);
    const b = this.#s.world.bounds; g.setTransform(q, 0, 0, q, 0, 0); g.fillStyle = MAP.paper; g.fillRect(sx(b.minX), sz(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
    g.save(); g.beginPath(); g.rect(sx(b.minX), sz(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k); g.clip();
    g.setTransform(q * k, 0, 0, q * k, q * (W / 2 - this.#x * k), q * (H / 2 - this.#z * k)); this.#carto.draw(g, k);
    const route = this.#s.hud.route ?? this.#guide.route; if (route) drawRoute(g, route, 0, 4.5 / k); g.restore();
    g.setTransform(q, 0, 0, q, 0, 0); g.strokeStyle = '#6a7276'; g.lineWidth = 1; g.strokeRect(sx(b.minX) + 0.5, sz(b.minZ) + 0.5, (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
    // Names: large things first, never one over another.
    const used: Box[] = [], marks = this.#s.hud.markers.filter((m) => this.#shown.has(m.kind)), size = SEAL;
    for (const m of marks) { const x = sx(m.position.x), y = sz(m.position.z); used.push([x - size / 2, y - size / 2, x + size / 2, y + size / 2]); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    // Buildings to walk into come before all other names and are named at every scale.
    const HALL_FONT = '600 14px "Plex KR", sans-serif'; g.font = HALL_FONT; const inView = this.#open ? this.#halls.map((m) => ({ m, x: sx(m.x), y: sz(m.z), w: g.measureText(m.hall.name).width + 8 })).filter((v) => v.x > 0 && v.y > 0 && v.x < W && v.y < H) : [];
    const laid = layOut(inView, { size, line: LINE, fits: () => true }, used); this.#laid = laid.flatMap((v, i) => (v ? [{ m: inView[i].m, at: v.seal }] : []));
    laid.forEach((v, i) => { if (!v) return; const { m } = inView[i]; g.drawImage(doorSeal(size * 2, m.hall.rooms), v.seal[0] - size / 2, v.seal[1] - size / 2, size, size); if (!v.tag) return; g.lineWidth = 4; g.strokeStyle = '#f7f8f6'; g.strokeText(m.hall.name, v.tag[0], v.tag[1]); g.fillStyle = MAP.ink; g.fillText(m.hall.name, v.tag[0], v.tag[1]); });
    for (const l of this.#carto.labels) {
      if (l.hall && this.#open) continue; const x = sx(l.x), y = sz(l.z); if (x < 0 || y < 0 || x > W || y > H || l.weight * k * k < (l.kind === 'building' ? 900 : 420)) continue;
      g.font = l.kind === 'building' ? '600 13px "Plex KR", sans-serif' : '400 12.5px "Plex KR", sans-serif'; const w = g.measureText(l.text).width / 2 + 4, r: Box = [x - w, y - 9, x + w, y + 9];
      if (used.some((u) => overlaps(u, r))) continue; used.push(r);
      g.lineWidth = 3.5; g.strokeStyle = l.kind === 'building' ? '#f7f8f6' : MAP.paper; g.strokeText(l.text, x, y); g.fillStyle = l.kind === 'building' ? MAP.ink : l.kind === 'area' ? '#33513a' : '#3f474b'; g.fillText(l.text, x, y);
    }
    for (const m of marks) g.drawImage(seal(m.kind, size * 2), sx(m.position.x) - size / 2, sz(m.position.z) - size / 2, size, size);
    const t = this.#guide.target; if (t) pin(g, sx(t.x), sz(t.z), 22);
    const p = this.#s.entities.get(this.#s.entities.playerId); if (p) arrow(g, sx(p.position.x), sz(p.position.z), 11, -p.yaw);
    if (this.#cross) { g.strokeStyle = MAP.crimson; g.lineWidth = 2; g.beginPath(); for (const [ax, ay, bx, by] of [[-16, 0, -5, 0], [5, 0, 16, 0], [0, -16, 0, -5], [0, 5, 0, 16]]) { g.moveTo(W / 2 + ax, H / 2 + ay); g.lineTo(W / 2 + bx, H / 2 + by); } g.stroke(); }
    const metres = [20, 50, 100, 200, 500].find((m) => m * k > 70) ?? 500, bar = metres * k; g.strokeStyle = MAP.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(24, H - 34); g.lineTo(24, H - 26); g.lineTo(24 + bar, H - 26); g.lineTo(24 + bar, H - 34); g.stroke(); this.#scaleText.textContent = `막대 ${metres}m`;
  }
}
