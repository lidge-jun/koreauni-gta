import type { HudState } from '../contracts/hud.ts';
import type { Services } from '../contracts/loop.ts';
import { cue } from '../audio/cues.ts';
import { arrow, doorSeal, drawRoute, MAP, pin, seal, type Carto } from './carto.ts';
import { h, icon } from './dom.ts';
import { distance, HALL_KIND, MARKER_KINDS, streetName } from './format.ts';
import { buildingName, hallOfBuilding, layOut, nearestDoor, overlaps, type Box, type HallMark, type Laid } from './halls.ts';
import { mapPois, plain, POI_GROUPS, search, stampedIn, type MapPoi, type PoiGroup } from './map_pois.ts';
import { doorstep } from './portal.ts';
import type { Guide } from './waypoint.ts';

type Kind = HudState['markers'][number]['kind'];
const KINDS = Object.keys(MARKER_KINDS) as Kind[];
const MAX = 5;
/** Size of a mark and height of a name on the sheet, pixels. */
const SEAL = 22, LINE = 18;
/** Pixels per metre from which photo landmarks, stops and exits carry their names. */
const NAMED = { photo: 1.1, stop: 1.9, exit: 1.9 } as const;
/** Milliseconds between two looks at the stamps in the saved game, and most results of a search. */
const STAMPS_MS = 1000, RESULTS = 40;
const CREAM = '#f6f1e7', INK = '#1a1715', CRIMSON = '#8b0029', GOLD = '#b98a2b';
/** Drawings on a square of 24, for the seals on the sheet and the glyphs beside it. Holes follow the even-odd rule. */
const CAMERA = 'M4 7h3.4l1.5-2.4h6.2L16.6 7H20a1.6 1.6 0 0 1 1.6 1.6v9A1.6 1.6 0 0 1 20 19.2H4a1.6 1.6 0 0 1-1.6-1.6v-9A1.6 1.6 0 0 1 4 7Zm8 1.7a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8Zm0 2.1a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Z';
const BUS = 'M6.6 3.6h10.8a2.4 2.4 0 0 1 2.4 2.4v11.4h-1.6v1.4a1.4 1.4 0 0 1-2.8 0v-1.4H8.6v1.4a1.4 1.4 0 0 1-2.8 0v-1.4H4.2V6a2.4 2.4 0 0 1 2.4-2.4Zm-.3 3v5h11.4v-5ZM7.5 13.4a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm9 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z';
const LENS = 'M10.5 3.5a7 7 0 1 0 4.2 12.6l4.6 4.6 1.8-1.8-4.6-4.6A7 7 0 0 0 10.5 3.5Zm0 2.4a4.6 4.6 0 1 1 0 9.2 4.6 4.6 0 0 1 0-9.2Z';

const STYLE_ID = 'ku-map-explorer';
const CSS = `
:where(.mapscreen) .mx-find{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:.6em;min-height:2.5em;padding:0 .75em;background:var(--card,#f6f1e7);border:1px solid #1a1715;border-bottom:.18em solid #8b0029;color:#1a1715;cursor:text}
:where(.mapscreen) .mx-find:focus-within{outline:.16em solid #8b0029;outline-offset:.1em}
:where(.mapscreen) .mx-find input{appearance:none;width:100%;min-width:0;height:2.3em;padding:0;border:0;border-radius:0;background:none}
:where(.mapscreen) .mx-find input.mx-text{outline:none}
:where(.mapscreen) .mx-find input::placeholder{color:#1a1715;opacity:.66}
:where(.mapscreen) .mx-find input::-webkit-search-cancel-button{appearance:none;width:.85em;height:.85em;background:#1a1715;clip-path:polygon(14% 0,50% 36%,86% 0,100% 14%,64% 50%,100% 86%,86% 100%,50% 64%,14% 100%,0 86%,36% 50%,0 14%);cursor:pointer}
:where(.mapscreen) .mx-find svg{width:1.15em;height:1.15em}
:where(.mapscreen) .mx svg path,:where(.mapscreen) .mx-find svg path{fill:currentColor;fill-rule:evenodd}
:where(.mapscreen) .mx.glyph svg{width:1.3em;height:1.3em}
:where(.mapscreen) .mx.glyph[data-kind=photo]{background:#8b0029;color:#f6f1e7}
:where(.mapscreen) .mx.glyph[data-kind=photo][data-done]{background:#f6f1e7;color:#8b0029;box-shadow:inset 0 0 0 .15em #b98a2b}
:where(.mapscreen) .mx.glyph[data-kind=exit],:where(.mapscreen) .mx.glyph[data-kind=stop]{background:#1a1715;color:#f6f1e7;border-radius:50%}
:where(.mapscreen) .mx-label small{display:block;line-height:1.3}
:where(.mapscreen) .mx-label i{font-style:normal;font-weight:600;color:#8b0029}
@media (max-height:900px){:where(.mapscreen) .mx-show .tick.tick{min-height:1.72em}}
@media (max-height:760px){:where(.mapscreen) .mx-show .tick.tick{min-height:1.5em}}
`;
/** The rules of this screen, once per page however often it is made. */
function dress(): void { if (document.getElementById(STYLE_ID)) return; const s = h('style', { id: STYLE_ID }); s.textContent = CSS; document.head.append(s); }

const seals = new Map<string, HTMLCanvasElement>();
/** Seal of a landmark, a subway exit or a stop. A photographed landmark has a golden edge, one still to photograph is crimson. */
function poiSeal(p: MapPoi, done: boolean, px: number): HTMLCanvasElement {
  const key = p.kind === 'photo' ? `photo:${done}:${px}` : `${p.kind}:${p.number}:${px}`; let c = seals.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d')!, e = px * 0.06;
  const shape = (inset: number, colour: string): void => { g.fillStyle = colour; g.beginPath(); if (p.kind === 'photo') g.roundRect(inset, inset, px - 2 * inset, px - 2 * inset, Math.max(0, px * 0.2 - inset)); else g.arc(px / 2, px / 2, px / 2 - inset, 0, Math.PI * 2); g.fill(); };
  shape(0, CREAM); if (p.kind === 'photo' && done) { shape(e * 0.5, GOLD); shape(e * 2.6, CREAM); } else shape(e, p.kind === 'photo' ? CRIMSON : INK);
  g.fillStyle = done ? CRIMSON : CREAM;
  if (p.number) { g.font = `600 ${Math.round(px * 0.62)}px "Plex KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.number, px / 2, px * 0.54); }
  else { const k = (px * (done ? 0.6 : 0.68)) / 24; g.translate(px / 2 - 12 * k, px / 2 - 12 * k); g.scale(k, k); g.fill(new Path2D(p.kind === 'photo' ? CAMERA : BUS), 'evenodd'); }
  seals.set(key, c); return c;
}
const poiGlyph = (p: Pick<MapPoi, 'kind' | 'number'>, done: boolean): HTMLElement => h('b.glyph.mx', { 'data-kind': p.kind, 'data-done': done }, p.number ?? icon(p.kind === 'photo' ? CAMERA : BUS));

/** One line of the list beside the sheet. */
interface Row { label: string; note?: string; mark?: string; /** further words the search finds it by */ words?: readonly string[]; /** metres from the player */ d: number; glyph: () => HTMLElement; go: () => void }

/** The printed campus map: drag, zoom, tick what to show, and mark one destination. */
export class MapScreen {
  readonly root: HTMLElement; readonly #canvas = h<HTMLCanvasElement>('canvas', { tabindex: '0', role: 'application', 'aria-label': '캠퍼스 지도. 방향키로 움직이고 엔터로 목적지를 찍습니다.' });
  readonly #s: Services; readonly #carto: Carto; readonly #guide: Guide; readonly #shown = new Set<Kind>(KINDS); readonly #list = h('ul.places', null); readonly #target = h('p.target', null); readonly #scaleText = h('span', null); readonly #counts = new Map<Kind, HTMLElement>(); readonly #clear: HTMLButtonElement;
  #x = 0; #z = 0; #k = 1.1; #w = 0; #h = 0; #ratio = 1; #dirty = true; #cross = false; #drag: { x: number; y: number; moved: number } | null = null; #seen = ''; readonly #halls: readonly HallMark[]; #open = true; /** Marks of the buildings as they were painted last, for the pointer. */ #laid: { m: HallMark; at: Laid['seal'] }[] = [];
  readonly #pois: readonly MapPoi[]; readonly #groups = new Set<PoiGroup>(['photo12', 'transit']); #stamps: ReadonlySet<string> = new Set(); #looked = 0; readonly #stampCount = h('small', null); #poiLaid: { p: MapPoi; at: Laid['seal'] }[] = [];
  readonly #find: HTMLInputElement; readonly #listName = h('h3', { 'aria-live': 'polite' }, '가까운 곳'); #first: Row | null = null; #attached = false;

  constructor(s: Services, carto: Carto, guide: Guide, halls: readonly HallMark[], close: () => void) {
    this.#halls = halls; this.#s = s; this.#carto = carto; this.#guide = guide; this.#pois = mapPois(s.world); dress();
    const group = (k: PoiGroup, kind: MapPoi['kind'], count: HTMLElement): HTMLElement => { const input = h<HTMLInputElement>('input', { type: 'checkbox', checked: true, onchange: () => { if (input.checked) this.#groups.add(k); else this.#groups.delete(k); cue('toggle'); this.#dirty = true; this.#places(true); } }); return h('label.tick', { 'data-group': k }, input, h('i', null), poiGlyph({ kind, number: null }, false), h('span', null, POI_GROUPS[k]), count); };
    this.#find = h<HTMLInputElement>('input.mx-text', { type: 'search', placeholder: '장소·건물·명소 검색...', 'aria-label': '장소, 건물, 명소 검색', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', maxlength: 40, oninput: () => { this.#places(true); this.#list.scrollTop = 0; } });
    const box = (k: Kind): HTMLElement => { const n = h('small', null, '0'); this.#counts.set(k, n); const input = h<HTMLInputElement>('input', { type: 'checkbox', checked: true, onchange: () => { if (input.checked) this.#shown.add(k); else this.#shown.delete(k); cue('toggle'); this.#dirty = true; this.#places(true); } }); return h('label.tick', null, input, h('i', null), h('b.glyph', { 'data-kind': k }, MARKER_KINDS[k].glyph), h('span', null, MARKER_KINDS[k].label), n); };
    const doors = h<HTMLInputElement>('input', { type: 'checkbox', checked: true, onchange: () => { this.#open = doors.checked; cue('toggle'); this.#dirty = true; this.#places(true); } }), buildings = h('label.tick', null, doors, h('i', null), h('b.glyph', { 'data-kind': 'hall' }, HALL_KIND.glyph), h('span', null, HALL_KIND.label), h('small', null, String(halls.filter((q) => q.hall.rooms).length)));
    this.#clear = h<HTMLButtonElement>('button.plain', { type: 'button', onclick: () => { this.#mark(null); } }, '목적지 지우기');
    const zoom = (f: number, name: string, sign: string): HTMLElement => h('button.zoom', { type: 'button', 'aria-label': name, onclick: () => { this.zoom(f); } }, sign);
    this.root = h('div.screen.mapscreen', { role: 'dialog', 'aria-label': '지도' },
      h('aside', null, h('header', null, h('h2', null, '캠퍼스 안내도'), this.#target), h('fieldset.mx-show', null, h('legend', null, '표시'), buildings, ...KINDS.map(box), group('photo12', 'photo', this.#stampCount), group('transit', 'stop', h('small', null, String(this.#pois.filter((p) => p.group === 'transit').length)))), h('label.mx-find', null, icon(LENS), this.#find), this.#listName, this.#list, h('div.row', null, this.#clear, h('button.main', { type: 'button', onclick: close }, '지도 접기'))),
      h('div.sheet', null, this.#canvas, h('div.zooms', null, zoom(1.35, '확대', '+'), zoom(1 / 1.35, '축소', '-'), h('button.zoom.here', { type: 'button', onclick: () => { this.#home(); this.#hold(); } }, '내 위치')), h('div.titleblock', null, h('div', null, h('span', null, '축척'), this.#scaleText), h('div', null, h('span', null, '출처'), h('span', null, '© OpenStreetMap contributors, Overture Maps')))));
    const c = this.#canvas;
    c.addEventListener('pointerdown', (e) => { this.#drag = { x: e.clientX, y: e.clientY, moved: 0 }; c.setPointerCapture(e.pointerId); this.#cross = false; });
    c.addEventListener('pointermove', (e) => { const d = this.#drag; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.moved += Math.abs(dx) + Math.abs(dy); d.x = e.clientX; d.y = e.clientY; if (d.moved > 4) { this.#x -= dx / this.#k; this.#z -= dy / this.#k; this.#hold(); } });
    c.addEventListener('pointerup', (e) => { const d = this.#drag; this.#drag = null; if (d && d.moved <= 4) { const r = c.getBoundingClientRect(); this.#pick(e.clientX - r.x, e.clientY - r.y); } });
    c.addEventListener('wheel', (e) => { e.preventDefault(); const r = c.getBoundingClientRect(); this.zoom(Math.exp(-e.deltaY * 0.0014), e.clientX - r.x, e.clientY - r.y); }, { passive: false });
    c.addEventListener('focus', () => { this.#cross = c.matches(':focus-visible'); this.#dirty = true; }); c.addEventListener('blur', () => { this.#cross = false; this.#dirty = true; });
    // Made before src/ui/module.ts listens, so that it hears a key first: there M closes the map, and on a Korean keyboard M is ㅡ.
    addEventListener('keydown', this.#typing, true);
  }
  /** Keeps what is typed into the search away from the shortcuts of the game. Tab, up and down still move between the fields. */
  readonly #typing = (e: KeyboardEvent): void => {
    if (this.root.isConnected) this.#attached = true; else if (this.#attached) { removeEventListener('keydown', this.#typing, true); return; }
    if (e.target !== this.#find) return; const composing = e.isComposing || e.keyCode === 229;
    if (!composing && (e.code === 'Tab' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || (e.code === 'Escape' && !this.#find.value))) return;
    e.stopImmediatePropagation(); if (composing) return;
    if (e.code === 'Escape') { e.preventDefault(); this.#find.value = ''; this.#places(true); cue('back'); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); if (!e.repeat) { if (this.#first) this.#first.go(); else if (this.#find.value) cue('error'); } }
  };
  #home(): void { const p = this.#s.entities.get(this.#s.entities.playerId); if (p) { this.#x = p.position.x; this.#z = p.position.z; } }
  open(): void { this.#home(); this.#k = 1.25; this.#w = 0; this.#seen = ''; this.#dirty = true; this.#find.value = ''; this.#stamped(); this.#places(true); this.#retarget(); }
  /** Reads the stamps from the saved game. Returns whether they changed. */
  #stamped(): boolean {
    this.#looked = performance.now(); const now = stampedIn(this.#s.save), same = now.size === this.#stamps.size && [...now].every((id) => this.#stamps.has(id));
    this.#stamps = now; this.#stampCount.textContent = `${now.size}/${this.#pois.filter((p) => p.group === 'photo12').length}`; if (!same) this.#dirty = true; return !same;
  }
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
    // Of two seals side by side the one closer to the pointer counts.
    const off = (at: Laid['seal']): number => Math.max(Math.abs(at[0] - px), Math.abs(at[1] - py)), least = (d: number[]): number => Math.min(Infinity, ...d.filter((v) => v <= SEAL / 2 + 4)), poi = this.#poiLaid.map((q) => ({ p: q.p, d: off(q.at) })).filter((q) => q.d <= SEAL / 2 + 4).sort((a, b) => a.d - b.d)[0];
    if (poi && poi.d <= least([...(m ? [Math.hypot(m.position.x - x, m.position.z - z) * this.#k] : []), ...(this.#open ? this.#laid.map((q) => off(q.at)) : [])])) { this.#head(poi.p.name, poi.p); return; }
    if (m) { this.#mark({ x: m.position.x, z: m.position.z, label: m.label }); return; }
    const t = this.#guide.target; if (t && Math.hypot(t.x - x, t.z - z) < reach) { this.#mark(null); return; }
    const seen = this.#open ? this.#laid.find((q) => Math.max(Math.abs(q.at[0] - px), Math.abs(q.at[1] - py)) <= SEAL / 2 + 4)?.m : undefined; if (seen) { this.#lead(seen); return; }
    // A click anywhere on such a building means its door.
    const b = this.#s.world.buildingAt(x, z), into = b && hallOfBuilding(b.id), door = into && this.#halls.find((q) => q.hall === into); if (door) { this.#lead(door); return; } const road = this.#s.world.nearestRoad(x, z, { maxDistance: 25 });
    this.#mark({ x, z, label: (b && buildingName(b)) ?? (road?.name ? streetName(road.name) : '찍은 곳') });
  }
  /** Marks the door of a building that is closest to the player. */
  #lead(m: HallMark): void { const p = this.#s.entities.get(this.#s.entities.playerId)?.position ?? m; this.#mark({ ...nearestDoor(m, p.x, p.z), label: m.hall.name }); }
  /** Marks a place. No way leads into a closed building, so what lies inside the outline of one is marked at the street beside it, where its portal would stand. */
  #head(label: string, at: { x: number; z: number }): void { this.#mark({ ...doorstep(this.#s.world, { x: at.x, z: at.z, label }, null), label }); }
  #mark(w: { x: number; z: number; label: string } | null): void { cue(w ? 'select' : 'back'); this.#guide.set(w); this.#retarget(); this.#dirty = true; }
  #retarget(): void {
    const t = this.#guide.target, r = this.#guide.route; this.#clear.disabled = t === null; let m = 0; if (r) for (let i = 1; i < r.length; i++) m += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
    this.#target.replaceChildren(t ? `목적지 ${t.label}` : '지도를 눌러 목적지 표시', h('b', null, t ? (r ? distance(m) : '이어지는 길 없음') : ''));
  }
  #places(force = false): void {
    const p = this.#s.entities.get(this.#s.entities.playerId), all = this.#s.hud.markers, key = all.map((m) => m.id).join(); if (!force && key === this.#seen) return; this.#seen = key;
    for (const k of KINDS) this.#counts.get(k)!.textContent = String(all.filter((m) => m.kind === k).length);
    const away = (x: number, z: number): number => (p ? Math.hypot(x - p.position.x, z - p.position.z) : 0), show = (x: number, z: number): void => { this.#x = x; this.#z = z; this.#hold(); };
    const markers = all.map((m) => ({ kind: m.kind, row: { label: m.label, words: [MARKER_KINDS[m.kind].label], d: away(m.position.x, m.position.z), glyph: () => h('b.glyph', { 'data-kind': m.kind }, MARKER_KINDS[m.kind].glyph), go: () => { show(m.position.x, m.position.z); this.#mark({ x: m.position.x, z: m.position.z, label: m.label }); } } as Row })).sort((a, b) => a.row.d - b.row.d);
    const halls = (): Row[] => this.#halls.map((m) => ({ label: m.hall.name, words: [HALL_KIND.label], d: Math.min(...m.doors.map((q) => away(q.x, q.z))), glyph: () => h('b.glyph', { 'data-kind': m.hall.rooms ? 'hall' : 'gate' }, HALL_KIND.glyph), go: () => { show(m.x, m.z); this.#lead(m); } }));
    const pois = (group?: ReadonlySet<PoiGroup>): Row[] => this.#pois.filter((p) => !group || group.has(p.group)).map((p) => { const done = this.#stamps.has(p.id), photo = p.kind === 'photo'; return { label: p.name, note: photo ? `${p.note} · ${done ? '촬영 완료' : '미촬영'}` : p.note, mark: done ? '✓' : undefined, words: p.words, d: away(p.x, p.z), glyph: () => poiGlyph(p, done), go: () => { show(p.x, p.z); this.#head(p.name, p); } }; });
    const query = this.#find.value, asked = plain(query) !== '';
    // A search looks everywhere, also at what is not ticked.
    const rows = asked ? search([...markers.map((m) => m.row), ...halls(), ...pois(), ...this.#named(away, show)], query).slice(0, RESULTS)
      : [...markers.filter((m) => this.#shown.has(m.kind)).slice(0, 30).map((m) => m.row), ...(this.#open ? halls() : []), ...pois(this.#groups)].sort((a, b) => a.d - b.d);
    this.#first = asked ? rows[0] ?? null : null; this.#listName.textContent = asked ? `검색 결과 ${rows.length}곳` : '가까운 곳';
    this.#list.replaceChildren(...(rows.length ? rows.map((q) => h('li', null, h('button.place', { type: 'button', onclick: q.go }, q.glyph(), h('span.mx-label', null, q.label, q.mark ? h('i', { 'aria-hidden': 'true' }, ` ${q.mark}`) : null, q.note ? h('small', null, q.note) : null), h('small', null, distance(q.d))))) : [h('li.empty', null, asked ? `'${query.trim()}'에 맞는 곳이 없습니다. 건물 이름이나 역, 정류장 이름으로 찾아 보세요.` : '표시할 곳이 없습니다. 위에서 종류를 켜거나 지도를 직접 눌러 주세요.')]));
  }
  /** Buildings, streets and parks that have a name on the sheet and no mark of their own. */
  #named(away: (x: number, z: number) => number, show: (x: number, z: number) => void): Row[] {
    const kept: Carto['labels'] = [];
    for (const l of this.#carto.labels) if (!l.hall && !kept.some((q) => q.text === l.text && Math.hypot(q.x - l.x, q.z - l.z) < 80)) kept.push(l);
    return kept.map((l) => ({ label: l.text, note: l.kind === 'building' ? '건물' : l.kind === 'road' ? '거리' : '녹지·시설', d: away(l.x, l.z), glyph: () => h('b.glyph', { 'data-kind': 'gate' }, l.kind === 'building' ? '건' : l.kind === 'road' ? '길' : '곳'), go: () => { show(l.x, l.z); this.#head(l.text, l); } }));
  }
  frame(): void {
    const c = this.#canvas, ratio = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, height = c.clientHeight; if (w === 0) return;
    if (w !== this.#w || height !== this.#h || ratio !== this.#ratio) { this.#w = w; this.#h = height; this.#ratio = ratio; c.width = Math.round(w * ratio); c.height = Math.round(height * ratio); this.#hold(); }
    this.#places(performance.now() - this.#looked > STAMPS_MS && this.#stamped()); if (this.#dirty) { this.#dirty = false; this.#paint(); }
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
    const seen = (p: { x: number; z: number }): boolean => { const x = sx(p.x), y = sz(p.z); return x > 0 && y > 0 && x < W && y < H; }, poiLaid: { p: MapPoi; at: Laid['seal'] }[] = [];
    const name = (text: string, at: readonly [number, number]): void => { g.lineWidth = 4; g.strokeStyle = '#f7f8f6'; g.strokeText(text, at[0], at[1]); g.fillStyle = MAP.ink; g.fillText(text, at[0], at[1]); };
    const pois = (group: PoiGroup): void => {
      if (!this.#groups.has(group)) return; const list = this.#pois.filter((p) => p.group === group && seen(p)); g.font = '600 13px "Plex KR", sans-serif';
      // A building that already carries the same name is not labelled twice.
      const named = list.map((p) => k >= NAMED[p.kind] && !(this.#open && this.#halls.some((m) => m.hall.name === p.name)));
      layOut(list.map((p, i) => ({ x: sx(p.x), y: sz(p.z), w: named[i] ? g.measureText(p.name).width + 8 : 0 })), { size, line: LINE, fits: (b) => b[2] > b[0] }, used).forEach((v, i) => {
        if (!v) return; const p = list[i]; poiLaid.push({ p, at: v.seal }); g.drawImage(poiSeal(p, this.#stamps.has(p.id), size * 2), v.seal[0] - size / 2, v.seal[1] - size / 2, size, size); if (v.tag && named[i]) name(p.name, v.tag);
      });
    };
    pois('photo12');
    // Buildings to walk into come before all other names and are named at every scale.
    const HALL_FONT = '600 14px "Plex KR", sans-serif'; g.font = HALL_FONT; const inView = this.#open ? this.#halls.map((m) => ({ m, x: sx(m.x), y: sz(m.z), w: g.measureText(m.hall.name).width + 8 })).filter((v) => v.x > 0 && v.y > 0 && v.x < W && v.y < H) : [];
    const laid = layOut(inView, { size, line: LINE, fits: () => true }, used); this.#laid = laid.flatMap((v, i) => (v ? [{ m: inView[i].m, at: v.seal }] : []));
    laid.forEach((v, i) => { if (!v) return; const { m } = inView[i]; g.drawImage(doorSeal(size * 2, m.hall.rooms), v.seal[0] - size / 2, v.seal[1] - size / 2, size, size); if (v.tag) name(m.hall.name, v.tag); });
    pois('transit'); this.#poiLaid = poiLaid;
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
