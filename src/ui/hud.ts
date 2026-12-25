import type { HudState } from '../contracts/hud.ts';
import { cue } from '../audio/cues.ts';
import { Cell, h } from './dom.ts';
import { clock, countdown, LEVELS, won } from './format.ts';
import { familyOf } from './feats.ts';
import type { InputPort } from '../contracts/input.ts';
import { KeyStrip } from './keys.ts';
import { Punch } from './punch.ts';
import type { Ride } from './ride.ts';
import type { Settings } from './settings.ts';

const STATUS = { good: '확인', bad: '반려', info: '안내' } as const;

/** Lowest free place for a slip. A slip keeps its place until it goes, so nothing a player is reading ever moves. */
export function freeSlot(taken: readonly { from: number; to: number }[], height: number): number { let at = 0; for (const s of [...taken].sort((a, b) => a.from - b.from)) { if (s.from - at >= height) break; at = Math.max(at, s.to); } return at; }

/** Answers of a question, written by gameplay as "A 하나   W 둘". Null for an ordinary prompt. */
export function choices(p: { key: string; text: string } | null): { cap: string; text: string }[] | null {
  if (!p?.key.includes('·')) return null; const out = p.text.split(/\s{2,}/).map((v) => /^(\S+)\s+(.+)$/.exec(v)); return out.every((m) => m !== null) ? out.map((m) => ({ cap: m![1], text: m![2] })) : null;
}
/** Prompts that only explain why E does nothing here. */
export const refuses = (text: string, money = Infinity): boolean => /(없습니다|필요합니다|부쳤습니다)$|점검 중|쓸 수 없/.test(text) || Number(/([\d,]+)원$/.exec(text)?.[1].replaceAll(',', '') ?? 0) > money;
/** What the ride is doing, in a word. */
const doing = (r: Ride): string | null => { const f = r.feel; if (!f) return null; if (f.surge > 0.05) return '부스트'; if (f.state === 'wheelie') return '윌리'; if (f.airS > 0.15) return '체공 중'; if (r.engine && f.slide > 0.4 && r.speed > 5) return '드리프트'; return f.charge > 0.05 ? '부스트 충전' : null; };

/** Everything that stays on screen while playing. Each part is a small piece of campus paper with its own solid ground, so it reads on any street. */
export class Hud {
  readonly root: HTMLElement; readonly dial = h('div.dial', null);
  readonly #todo = new Cell(h('div.todo', null)); readonly #task = new Cell(h('strong', null)); readonly #hint = new Cell(h('p.hint', null));
  readonly #time = new Cell(h('div.time', { role: 'timer' })); readonly #timeName = new Cell(h('span', null)); readonly #left = new Cell(h('b', null));
  readonly #gauge = new Cell(h('div.gauge', null)); readonly #gaugeName = new Cell(h('span', null)); readonly #gaugeText = new Cell(h('b', null)); readonly #gaugeBar = h('i', null);
  readonly #ledgerClock = new Cell(h('span', null)); readonly #money = new Cell(h('b', null)); readonly #credit = new Cell(h('span', null));
  readonly #notice = new Cell(h('section.notice', { 'aria-label': '학사경고 통지서' })); readonly #cells: Cell[]; readonly #state = new Cell(h('span', null)); readonly #escape = h('i', null); readonly #level = new Cell(h('b', null)); readonly #percent = new Cell(h('b', null));
  readonly #sub = new Cell(h('p.sub', { 'aria-live': 'polite' })); readonly #who = new Cell(h('b', null)); readonly #said = new Cell(h('span', null));
  readonly #prompt = new Cell(h('div.prompt', null)); readonly #key = new Cell(h('kbd', null)); readonly #act = new Cell(h('span', null)); readonly #ask = new Cell(h('div.ask', null)); #asked: string | null = null; #plain = true; readonly #echo = new Cell(h('div.echo', { role: 'status' })); readonly #echoText = new Cell(h('span', null)); readonly #echoSeal = new Cell(h('em', null));
  readonly #tape = h('div.tape', { role: 'log', 'aria-label': '알림' }); readonly #slips = new Map<number, { el: HTMLElement; from: number; to: number }>();
  readonly #street = new Cell(h('div.street', null)); readonly #speed = new Cell(h('div.speed', null)); readonly #kmh = new Cell(h('b', null)); readonly #needle = h('i', null); readonly #boost = h('i', null); readonly #mode = new Cell(h('span.mode', null)); readonly #radio = new Cell(h('div.onair', null));
  #warning = 0; #lastTick = -1; #gaugeValue = -1; #escapeValue = -1; #credits = -1; #balance = -1; #speedShare = -1; #boostShare = -1; #hot = false; #echoS = 0; #beat = false; #lit = false; #keysOn: boolean | null = null;
  readonly punch = new Punch(); readonly #strip = new KeyStrip(); #notes: { id: number; title: string; body: string; left: number }[] = []; #noteId = -1; /** Latest notice that was drawn as a card, so that it is not looked at every frame. */ #card = 0;

  constructor() {
    this.#todo.el.append(h('span', null, '할 일'), this.#task.el);
    this.#time.el.append(this.#timeName.el, this.#left.el); this.#gauge.el.append(this.#gaugeName.el, h('div.bar', null, this.#gaugeBar), this.#gaugeText.el);
    this.#cells = LEVELS.map((l) => new Cell(h('div.box', null, h('span', null, l.by), h('em', null, l.seal))));
    this.#notice.el.append(h('header', null, h('strong', null, '학사경고 통지서'), this.#level.el), h('div.boxes', null, ...this.#cells.map((c) => c.el)), h('footer', null, this.#state.el, this.#percent.el, h('div.bar', null, this.#escape)));
    this.#sub.el.append(this.#who.el, this.#said.el); this.#prompt.el.append(this.#key.el, this.#act.el); this.#echo.el.append(this.#echoSeal.el, this.#echoText.el);
    this.#speed.el.append(this.#kmh.el, h('span', null, 'km/h'), h('div.bar', null, this.#needle), h('div.bar.boost', null, this.#boost), this.#mode.el);
    this.root = h('div.hud', { 'aria-hidden': 'false' }, this.punch.edge, this.punch.snap,
      h('div.tl', null, this.#todo.el, this.#hint.el), h('div.tc', null, this.#time.el, this.#gauge.el),
      h('div.tr', null, h('div.ledger', null, this.#ledgerClock.el, this.#money.el, this.#credit.el), this.#notice.el),
      h('div.bl', null, h('div.beside', null, this.#radio.el, this.#street.el), this.dial, this.#speed.el), h('div.bc', null, this.#echo.el, this.#ask.el, this.#prompt.el, this.#sub.el), this.#tape, h('div.br', null, this.#strip.root), h('div.mid', null, this.punch.root));
  }
  /** E was pressed. The answer appears at once, whatever the action itself takes. */
  answer(text: string, ok: boolean): void { this.#echoSeal.text(ok ? '접수' : '반려'); this.#echoText.text(text); this.#echoS = ok ? 0.9 : 1.6; this.#beat = !this.#beat; this.#echo.el.className = `echo ${ok ? 'yes' : 'no'} ${this.#beat ? 'a' : 'b'}`; this.#echo.show(false); this.#echo.show(true); this.#prompt.el.classList.toggle('a', this.#beat); this.#prompt.el.classList.toggle('b', !this.#beat); }
  /** A short notice of the interface itself, printed like the others. It waits for a free place. */
  note(title: string, body: string, seconds = 5): void { this.#notes = [...this.#notes.slice(-1), { id: this.#noteId--, title, body, left: seconds }]; }
  /** Speed, what the ride does and the keys for it. */
  ride(r: Ride, input: InputPort, unread: number, o: Readonly<Settings>, dt: number): void {
    const riding = r.id !== null || r.kind === 'skate'; this.#speed.show(riding);
    if (riding) {
      this.#kmh.text(String(Math.round(r.speed * 3.6))); const share = Math.round(Math.min(1, r.speed / r.top) * 50) / 50, boost = Math.round(Math.max(r.feel?.charge ?? 0, r.feel?.surge ?? 0) * 25) / 25, now = doing(r), lit = now !== null;
      if (share !== this.#speedShare) { this.#speedShare = share; this.#needle.style.transform = `scaleX(${share})`; } if (boost !== this.#boostShare) { this.#boostShare = boost; this.#boost.style.transform = `scaleX(${boost})`; } this.#mode.text(now ?? r.label); if (lit !== this.#lit) { this.#lit = lit; this.#speed.el.classList.toggle('lit', lit); }
    }
    if (o.keys !== this.#keysOn) { this.#keysOn = o.keys; this.root.classList.toggle('nokeys', !o.keys); } if (o.keys) this.#strip.update(r.kind, input, unread);
    if (this.#echoS > 0) { this.#echoS -= dt; if (this.#echoS <= 0) this.#echo.show(false); } for (const n of this.#notes) n.left -= dt;
  }
  /** indoors: the badge says so beside the name of the building and the room. */
  street(name: string | null, song: string | null, indoors = false): void {
    if (name) this.#street.text(name); this.#street.show(name !== null); this.#street.flag('indoors', indoors); if (song) this.#radio.text(song); this.#radio.show(song !== null);
  }
  update(hud: Readonly<HudState>, minutes: number, o: Readonly<Settings>): void {
    if (hud.objective !== null) this.#task.text(hud.objective); this.#todo.show(hud.objective !== null);
    if (hud.hint !== null) this.#hint.text(hud.hint); this.#hint.show(hud.hint !== null);
    this.#ledgerClock.text(clock(minutes)); if (hud.money !== this.#balance) { this.#balance = hud.money; this.#money.text(won(hud.money)); } if (hud.credits !== this.#credits) { this.#credits = hud.credits; this.#credit.text(`${hud.credits}/130학점`); }

    const t = hud.timer; this.#time.show(t !== null);
    if (t) { this.#timeName.text(t.label); const s = countdown(t.remainingS), late = t.remainingS <= t.warnBelowS; this.#left.text(s); this.#time.flag('late', late); const whole = Math.ceil(t.remainingS); if (whole !== this.#lastTick) { if (late && whole > 0 && this.#lastTick !== -1) cue('tick'); this.#lastTick = whole; } } else this.#lastTick = -1;
    const q = hud.gauge; this.#gauge.show(q !== null);
    if (q) { this.#gaugeName.text(q.label); const v = Math.round(Math.min(1, Math.max(0, q.value)) * 200) / 200; if (v !== this.#gaugeValue) { this.#gaugeValue = v; this.#gaugeBar.style.transform = `scaleX(${v})`; this.#gaugeText.text(`${Math.round(v * 100)}%`); } this.#gauge.flag('low', q.goodWhenHigh ? v < 0.3 : v > 0.7); }

    const w = Math.min(5, Math.max(0, Math.round(hud.warning)));
    if (w !== this.#warning) { this.#warning = w; this.#cells.forEach((c, i) => c.show(i < w)); if (w) this.#level.text(`${w}단계`); }
    this.#notice.show(w > 0); const hot = w > 0 && hud.escape <= 0; if (hot !== this.#hot) { this.#hot = hot; this.#notice.el.classList.toggle('hot', hot); }
    if (w > 0) { const e = Math.round(Math.min(1, Math.max(0, hud.escape)) * 100); this.#state.text(e > 0 ? '시야에서 벗어나는 중' : LEVELS[w - 1].line); this.#percent.text(e > 0 ? `${e}%` : ''); if (e !== this.#escapeValue) { this.#escapeValue = e; this.#escape.style.transform = `scaleX(${e / 100})`; } }

    const s = o.subtitles ? hud.subtitle : null; if (s) { this.#who.text(s.speaker ?? ''); this.#who.show(s.speaker !== null); this.#said.text(s.text); } this.#sub.show(s !== null);
    const p = hud.prompt; if (p === null || p.text !== this.#asked) { const list = choices(p); this.#asked = p?.text ?? null; if (list) this.#ask.el.replaceChildren(...list.map((c) => h('span', null, h('kbd', null, c.cap), c.text))); this.#ask.show(list !== null); this.#plain = list === null; }
    if (p && this.#plain) { this.#key.text(p.key); this.#act.text(p.text); } this.#prompt.show(p !== null && this.#plain);
    this.#receipts(hud.toasts);
  }
  #receipts(list: HudState['toasts']): void {
    if (this.#notes.length && this.#notes[0].left <= 0) this.#notes = this.#notes.filter((n) => n.left > 0);
    if (list.length === 0 && this.#slips.size === 0 && this.#notes.length === 0) return;
    for (const [id, { el }] of this.#slips) if (!list.some((t) => t.id === id) && !this.#notes.some((n) => n.id === id)) { this.#slips.delete(id); el.classList.add('gone'); setTimeout(() => { el.remove(); }, 260); }
    for (const t of list) if (!this.#slips.has(t.id) && t.id !== this.#card) { if (familyOf(t) !== null) { this.#card = t.id; continue; } this.#print(t.id, t.tone, t.title, STATUS[t.tone], t.body); cue('receipt'); }
    for (const n of this.#notes) if (!this.#slips.has(n.id) && this.#slips.size < 3) { this.#print(n.id, 'note', n.title, '새 글', n.body); cue('post'); }
  }
  #print(id: number, tone: string, title: string, mark: string, body: string): void {
    const el = h(`div.slip.${tone}`, null, h('header', null, h('strong', null, title), h('span', null, mark)), h('p', null, body)); this.#tape.append(el); const height = el.offsetHeight + 8, from = freeSlot([...this.#slips.values()], height); el.style.bottom = `${from + 14}px`; this.#slips.set(id, { el, from, to: from + height });
  }
}
