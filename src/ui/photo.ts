import { interactionsOf } from '../actors/hero_interactions/types.ts';
import type { Services } from '../contracts/loop.ts';
import { cue } from '../audio/cues.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../gameplay/photo_challenge/catalog.ts';
import { evaluateAllLandmarks, extractCameraPose } from '../gameplay/photo_challenge/framing.ts';
import { h } from './dom.ts';
import { clock } from './format.ts';

export interface Shot { url: string; place: string; at: string }
const KEEP = 12, WIDTH = 1280;
/** Milliseconds between two looks at which of the twelve views is in the frame. */
const AIM_MS = 200;
const IVORY = '#f6f1e7', CRIMSON = '#8b0029', INK = '#1a1715';

/** Film looks. The same CSS filter colours the live canvas and the saved picture. */
export const FILMS = [
  { name: '원본', filter: 'none' },
  { name: '안암 35mm', filter: 'sepia(.3) saturate(1.25) hue-rotate(-8deg) contrast(1.05) brightness(1.04)' },
  { name: '크림슨 엽서', filter: 'sepia(.12) saturate(1.5) hue-rotate(-10deg) contrast(1.18) brightness(.98)' },
  { name: '고대 흑백', filter: 'grayscale(1) contrast(1.22) brightness(1.04)' },
] as const;

const STYLE_ID = 'ku-photo-studio-style';
/** Two classes in each selector, because ui.css resets every button below .ui with the weight of one. */
const CSS = `
:where(.finder) .ku-grid{position:absolute;inset:0;pointer-events:none;visibility:hidden}
:where(.finder) .ku-grid.on{visibility:inherit}
:where(.finder) .ku-grid b{position:absolute;background:rgba(255,255,255,.55);box-shadow:0 0 .2em rgba(0,0,0,.55)}
:where(.finder) .ku-grid b:nth-child(-n+2){top:0;bottom:0;width:1px;left:33.333%}
:where(.finder) .ku-grid b:nth-child(2){left:66.667%}
:where(.finder) .ku-grid b:nth-child(n+3){left:0;right:0;height:1px;top:33.333%}
:where(.finder) .ku-grid b:nth-child(4){top:66.667%}
:where(.finder) .ku-aim.ku-aim{position:absolute;left:50%;top:1.6em;transform:translateX(-50%);padding:.5em 1.2em;background:${CRIMSON};color:#f3d79a;border:1px solid #d8b25a;font-weight:600;white-space:nowrap;pointer-events:none;visibility:hidden}
:where(.finder) .ku-aim.on{visibility:inherit}
:where(.finder) .ku-studio.ku-studio{position:absolute;left:50%;bottom:4.7em;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:.4em;width:max-content;max-width:calc(100vw - 2em);pointer-events:auto}
:where(.finder) .ku-studio .ku-chip{display:flex;align-items:center;gap:.55em;padding:.4em .85em;background:rgba(14,16,19,.86);color:#fff;border:1px solid rgba(246,241,231,.3);white-space:nowrap;cursor:pointer}
:where(.finder) .ku-studio .ku-chip kbd{color:#f3d79a}
:where(.finder) .ku-studio .ku-chip:hover{border-color:${IVORY}}
:where(.finder) .ku-studio .ku-chip[aria-pressed=true]{background:${IVORY};color:${INK};border-color:${IVORY}}
:where(.finder) .ku-studio .ku-chip[aria-pressed=true] kbd{color:${CRIMSON}}
:where(.finder) .ku-studio .ku-chip:disabled{color:#a9afb1;cursor:default;border-color:rgba(246,241,231,.15)}
:where(.finder) .ku-studio .ku-chip:disabled kbd{color:inherit}
:where(.finder) .ku-studio .ku-gap{margin-left:.8em}
`;
/** Cameras on the page. The last one takes the style sheet with it. */
let cameras = 0;

const typing = (t: EventTarget | null): boolean => { const e = t as HTMLElement | null; return e !== null && (/^(INPUT|TEXTAREA|SELECT)$/i.test(e.tagName ?? '') || e.isContentEditable === true); };

/** Camera of the phone: look around, zoom with the wheel, click to take a picture of the real view. */
export class Photo {
  readonly root: HTMLElement; readonly shots: Shot[] = []; active = false; #zoom = 1; #want = false; readonly #s: Services; readonly #view: HTMLCanvasElement; readonly #place: () => string; readonly #change: (on: boolean) => void; readonly #lens = h('span', null, '1.0배'); readonly #flash = h('div.flash', null); readonly #count = h('span', null, '0장');
  #film = 0; #grid = false; #card = false; #gone = false; /** Filter of the canvas before the camera opened. */ #plain = ''; #aimAt = 0; #aimed = ''; #stamped: ReadonlySet<string> = new Set();
  readonly #lines = h('div.ku-grid', null, h('b', null), h('b', null), h('b', null), h('b', null)); readonly #badge = h('div.ku-aim', null);
  readonly #films = FILMS.map((f, i) => this.#chip(String(i + 1), f.name, () => { this.#look(i); }, i === 0));
  readonly #gridChip = this.#chip('G', '그리드', () => { this.#toggleGrid(); }, false); readonly #cardChip = this.#chip('F', '엽서 프레임', () => { this.#toggleCard(); }, false); readonly #saveChip = this.#chip('D', '저장', () => { this.#save(); }, null);
  constructor(s: Services, view: HTMLCanvasElement, place: () => string, change: (on: boolean) => void) {
    this.#s = s; this.#view = view; this.#place = place; this.#change = change; this.#gridChip.classList.add('ku-gap'); this.#saveChip.setAttribute('disabled', '');
    // A press on the controls must not reach the window, where it would take a picture. It must not focus a button either, or Enter would press that button and the shutter.
    const studio = h('div.ku-studio', { onmousedown: (e: MouseEvent) => { e.stopPropagation(); e.preventDefault(); }, onclick: (e: MouseEvent) => { e.stopPropagation(); } }, ...this.#films, this.#gridChip, this.#cardChip, this.#saveChip);
    this.root = h('div.finder', { 'aria-hidden': 'true' }, h('i.c1', null), h('i.c2', null), h('i.c3', null), h('i.c4', null), this.#lines, this.#badge, studio, h('div.finder-bar', null, this.#lens, h('span', null, '클릭 또는 Enter로 촬영, 휠로 확대, Esc로 끝내기'), this.#count), this.#flash);
    cameras++; if (!document.getElementById(STYLE_ID)) document.head.append(h('style', { id: STYLE_ID }, CSS));
    addEventListener('mousedown', this.#press); addEventListener('wheel', this.#wheel, { passive: true }); addEventListener('keydown', this.#key, true);
  }
  readonly #press = (e: MouseEvent): void => { if (this.active && e.button === 0) this.take(); };
  readonly #wheel = (e: WheelEvent): void => { if (this.active) this.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12); };
  readonly #key = (e: KeyboardEvent): void => {
    if (!this.active || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const film = /^(?:Digit|Numpad)([1-4])$/.exec(e.code), act = film ? () => { this.#look(Number(film[1]) - 1); } : e.code === 'KeyG' ? () => { this.#toggleGrid(); } : e.code === 'KeyF' ? () => { this.#toggleCard(); } : e.code === 'KeyD' ? () => { this.#save(); } : null;
    if (!act) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) act();
  };
  /** A button of the studio. Pressed is null for a button that does not stay down. */
  #chip(cap: string, name: string, act: () => void, pressed: boolean | null): HTMLElement { return h('button.ku-chip', { type: 'button', tabindex: -1, 'aria-pressed': pressed === null ? null : String(pressed), onclick: act }, h('kbd', null, cap), name); }
  open(): void {
    if (!this.active) { this.#plain = this.#view.style.filter; const r = this.#s.save.read(); this.#stamped = new Set(r.status === 'ok' ? ANAM_12_LANDMARKS.filter((l) => (r.save.progress[photoStampKey(l.id)] ?? 0) > 0).map((l) => l.id) : []); }
    interactionsOf(this.#s)?.camera(true);
    this.active = true; this.#aimAt = 0; this.#develop(); this.#zoom = 1; this.zoom(1); this.root.classList.add('on'); this.#change(true);
  }
  close(): void { if (!this.active) return; this.#rest(); this.#change(false); }
  /** Gives the canvas back the way it was found. */
  #rest(): void { interactionsOf(this.#s)?.camera(false); this.active = false; this.#view.style.filter = this.#plain; this.#aim(''); this.root.classList.remove('on'); }
  zoom(f: number): void { this.#zoom = Math.min(6, Math.max(1, this.#zoom * f)); this.#lens.textContent = `${this.#zoom.toFixed(1)}배`; }
  /**
   * Asks for one picture at the end of this frame. The shutter sounds in the same task: photo_challenge wraps this method, records
   * the stamp and then ignores the next 'shutter' cue, but only for a few ticks. A cue that waits for frame() can come after them,
   * and the same picture would be judged twice.
   */
  take(): void { if (this.#want) return; this.#want = true; queueMicrotask(() => { cue('shutter'); }); }
  #develop(): void { const f = FILMS[this.#film].filter; this.#view.style.filter = f === 'none' ? this.#plain : f; }
  #look(i: number): void { if (!this.active || i === this.#film) return; this.#film = i; this.#films.forEach((c, k) => { c.setAttribute('aria-pressed', String(k === i)); }); this.#develop(); cue('toggle'); }
  #toggleGrid(): void { if (!this.active) return; this.#grid = !this.#grid; this.#lines.classList.toggle('on', this.#grid); this.#gridChip.setAttribute('aria-pressed', String(this.#grid)); cue('toggle'); }
  #toggleCard(): void { if (!this.active) return; this.#card = !this.#card; this.#cardChip.setAttribute('aria-pressed', String(this.#card)); cue('toggle'); }
  /** Downloads the newest picture. A colon is not allowed in the names of files on Windows, so 14:20 becomes 1420. */
  #save(): void { if (!this.active) return; const p = this.shots.at(-1); if (!p) { cue('error'); return; } h<HTMLAnchorElement>('a', { href: p.url, download: `koreauni-${p.at.replace(':', '')}.jpg` }).click(); cue('select'); }
  #aim(text: string): void { if (text === this.#aimed) return; this.#aimed = text; this.#badge.textContent = text; this.#badge.classList.toggle('on', text !== ''); }
  /** Asks the rules of the photo challenge, so the badge promises exactly what the shutter will stamp. */
  #seek(): void {
    const now = performance.now(); if (now < this.#aimAt) return; this.#aimAt = now + AIM_MS;
    // The running challenge knows stamps that are newer than the save. Without it the save read on opening has to do.
    const live = typeof window === 'undefined' ? undefined : window.__photoChallenge, has = live ? new Set(ANAM_12_LANDMARKS.filter((l) => live.hasStamp(l.id)).map((l) => l.id)) : this.#stamped;
    const hit = evaluateAllLandmarks(extractCameraPose(this.#s), has, (x, z) => this.#s.world.terrainHeight(x, z)).bestMatch?.landmark;
    this.#aim(hit ? `안암 12경 조준 · ${hit.name}${has.has(hit.id) ? ' ✓' : ''}` : '');
  }
  /** After the camera has been placed and before the picture is drawn. */
  lens(): void { if (!this.active || this.#zoom === 1) return; const c = this.#s.camera; c.fov = 2 * Math.atan(Math.tan(c.fov * Math.PI / 360) / this.#zoom) * 180 / Math.PI; c.updateProjectionMatrix(); }
  /** The picture can only be copied right after it was drawn, so the copy waits for the end of this frame. */
  frame(): void {
    if (this.active) this.#seek();
    if (!this.#want) return; this.#want = false; const film = FILMS[this.#film].filter, card = this.#card;
    queueMicrotask(() => {
      const v = this.#view, c = document.createElement('canvas'), g = c.getContext('2d')!, at = clock(this.#s.environment.clockMinutes), place = this.#place();
      // Setting the size of a canvas resets its context, so the size comes before everything else.
      c.width = Math.min(WIDTH, v.width); const edge = card ? Math.round(c.width * 0.025) : 0, w = c.width - 2 * edge, tall = Math.round(w * v.height / v.width); c.height = card ? tall + edge + Math.round(c.width * 0.1) : tall;
      if (card) { g.fillStyle = IVORY; g.fillRect(0, 0, c.width, c.height); }
      if (film !== 'none') g.filter = film; g.drawImage(v, edge, edge, w, tall); if (film !== 'none') g.filter = 'none';
      if (card) this.#postcard(g, edge, w, tall, place, at);
      else { g.font = '600 26px "Nanum Coding", monospace'; g.textAlign = 'right'; g.lineWidth = 5; g.lineJoin = 'round'; g.strokeStyle = 'rgba(15,17,20,.8)'; const t = `${place} ${at}`; g.strokeText(t, c.width - 26, c.height - 26); g.fillStyle = '#ffffff'; g.fillText(t, c.width - 26, c.height - 26); }
      c.toBlob((b) => { if (!b || this.#gone) return; this.shots.push({ url: URL.createObjectURL(b), place, at }); if (this.shots.length > KEEP) URL.revokeObjectURL(this.shots.shift()!.url); this.#count.textContent = `${this.shots.length}장`; this.#saveChip.removeAttribute('disabled'); }, 'image/jpeg', 0.9);
      this.#flash.classList.remove('on'); void this.#flash.offsetWidth; this.#flash.classList.add('on');
    });
  }
  /** Hairlines around the picture and the line of type below it. */
  #postcard(g: CanvasRenderingContext2D, edge: number, w: number, tall: number, place: string, at: string): void {
    const u = (w + 2 * edge) / WIDTH, right = edge + w, top = edge + tall, gap = 7 * u, room = w * 0.5;
    g.strokeStyle = CRIMSON; g.lineWidth = Math.max(1, 1.5 * u); g.strokeRect(edge - gap, edge - gap, w + 2 * gap, tall + 2 * gap);
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = CRIMSON; g.font = `800 ${34 * u}px "Nanum Notice", serif`; g.fillText('KOREA UNIV. · ANAM', edge, top + 76 * u, w * 0.45);
    g.textAlign = 'right'; g.fillStyle = INK; g.font = `600 ${25 * u}px "Plex KR", sans-serif`; g.fillText(place, right, top + 56 * u, room); g.font = `700 ${21 * u}px "Nanum Coding", monospace`; g.fillText(at, right, top + 88 * u, room);
  }
  dispose(): void {
    removeEventListener('mousedown', this.#press); removeEventListener('wheel', this.#wheel); removeEventListener('keydown', this.#key, true); if (this.active) this.#rest(); for (const p of this.shots) URL.revokeObjectURL(p.url); this.shots.length = 0;
    if (this.#gone) return; this.#gone = true; if (--cameras === 0) document.getElementById(STYLE_ID)?.remove();
  }
}
