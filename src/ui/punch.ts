import { Cell, h } from './dom.ts';
import { comment, gradeOf, COMBO_S, type Family } from './feats.ts';

export interface Card { family: Family | 'clear'; title: string; body: string; /** Smaller line below. */ note: string; /** Round seal on the left. */ seal: string; combo: number; tone: 'feat' | 'warn' | 'good' }
export const featCard = (family: Family, title: string, body: string, combo: number, turn: number): Card => ({ note: comment(family, turn), family, title: title.replace(/\s*[×x]\d+\s*$/, ''), body, seal: family === 'camera' ? '찰칵' : gradeOf(combo), combo: family === 'camera' ? 0 : combo, tone: family === 'camera' ? 'warn' : 'feat' });
const HOLD = { feat: 2.1, warn: 3, good: 2.4 } as const;

/** Compact trick and alert card below the top-left objective, keeping center sightlines open. A warning is never pushed away by a trick; a newer trick replaces an older one. */
export class Punch {
  readonly root = h('div.punch', { role: 'status', 'aria-live': 'polite' }); readonly edge = h('div.edge', { 'aria-hidden': 'true' }); readonly snap = h('div.snap', { 'aria-hidden': 'true' });
  readonly #seal = new Cell(h('em', null)); readonly #title = new Cell(h('strong', null)); readonly #body = new Cell(h('p', null)); readonly #note = new Cell(h('small', null)); readonly #times = new Cell(h('b', null)); readonly #bar = h('i', null); readonly #line: HTMLElement;
  #left = 0; #tone: Card['tone'] = 'feat'; #next: Card | null = null; #beat = false; #share = -1; #blocked = false;
  constructor() { this.#line = h('div.bar', null, this.#bar); this.root.append(this.#seal.el, h('div.punch-copy', null, this.#title.el, this.#body.el, this.#note.el), this.#times.el, this.#line); }
  show(c: Card): void {
    if (this.#blocked || (this.#left > 0 && this.#tone === 'warn' && c.tone === 'feat')) { this.#next = c; return; }
    this.#tone = c.tone; this.#left = HOLD[c.tone]; this.#seal.text(c.seal); this.#title.text(c.title); this.#body.text(c.body); this.#note.text(c.note); this.#times.text(c.combo > 1 ? `×${c.combo}` : ''); this.#line.classList.toggle('on', c.tone === 'feat');
    // Two equal animations under different names: switching between them starts again without measuring the page.
    this.#beat = !this.#beat; this.root.dataset.tone = c.tone; this.root.dataset.family = c.family; this.root.className = `punch on ${c.tone} ${this.#beat ? 'a' : 'b'}`; if (c.family === 'warning') this.edge.className = `edge ${this.#beat ? 'a' : 'b'}`; if (c.family === 'camera') this.snap.className = `snap ${this.#beat ? 'a' : 'b'}`;
  }
  /** blocked: pauses punch cards while a mission verdict is active. */
  tick(dt: number, comboLeft: number, blocked: boolean): void {
    if (blocked !== this.#blocked) { this.#blocked = blocked; if (blocked) { this.#left = 0; this.root.classList.remove('on'); } }
    if (this.#left > 0) { this.#left -= dt; if (this.#left <= 0) this.root.classList.remove('on'); }
    if (this.#left <= 0 && !blocked && this.#next) { const n = this.#next; this.#next = null; this.show(n); }
    const share = Math.round(comboLeft / COMBO_S * 40) / 40; if (this.#left > 0 && this.#tone === 'feat' && share !== this.#share) { this.#share = share; this.#bar.style.transform = `scaleX(${share})`; }
  }
  clear(): void { this.#left = 0; this.#next = null; this.root.classList.remove('on'); delete this.root.dataset.tone; delete this.root.dataset.family; }
}
