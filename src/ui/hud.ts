import type { HudState } from '../contracts/hud.ts';
import { cue, radioState, STATIONS } from '../audio/cues.ts';
import { Cell, h } from './dom.ts';
import { clock, countdown, LEVELS, won } from './format.ts';
import { familyOf } from './feats.ts';
import type { InputPort } from '../contracts/input.ts';
import { KeyStrip } from './keys.ts';
import { Punch } from './punch.ts';
import { damageOfRide, gearOfRide, isDriftingRide, rpmOfRide, type DamageLevel, type Ride, type RideGear } from './ride.ts';
import type { Settings } from './settings.ts';

const STATUS = { good: '확인', bad: '반려', info: '안내' } as const;

export const REDLINE_RPM = 0.82;

export const DAMAGE_LABELS: Readonly<Record<DamageLevel, string>> = {
  none: '',
  light: '차체 점검',
  medium: '차체 손상',
  heavy: '손상 위험',
};

const STATION_FREQUENCIES: Readonly<Record<number, string>> = {
  1: 'FM 91.9',
  2: 'FM 104.3',
  3: 'FM 88.7',
};

export interface RadioDisplay {
  readonly frequency: string;
  readonly channel: string;
  readonly song: string | null;
  readonly active: boolean;
}

const DEFAULT_RADIO: RadioDisplay = {
  frequency: 'FM 91.9',
  channel: '안암 FM',
  song: null,
  active: false,
};

interface PhoneAppsRadioLike {
  snapshot?: () => {
    stationId?: number;
    stationName?: string;
    frequency?: string;
    song?: string | null;
  };
}

/** Safely queries phone_apps radio widget or audio radioState; always returns a stable default display when unconnected. */
export function readRadioDisplay(): RadioDisplay {
  const fm = (globalThis as { window?: Window }).window?.__anamFmDj;
  if (fm?.onAir) return { frequency: `FM ${fm.frequency}`, channel: fm.station, song: null, active: true };
  try {
    const win = (globalThis as { window?: { __phoneApps?: { radio?: PhoneAppsRadioLike } } }).window;
    const snap = win?.__phoneApps?.radio?.snapshot?.();
    if (snap && typeof snap.stationName === 'string' && snap.stationName.length > 0) {
      const active = (snap.stationId ?? 0) !== 0;
      return {
        frequency: typeof snap.frequency === 'string' && snap.frequency.length > 0 ? snap.frequency : (active ? 'ANAM FM' : 'OFF'),
        channel: snap.stationName,
        song: active && typeof snap.song === 'string' && snap.song.length > 0 ? snap.song : null,
        active,
      };
    }
  } catch {
    // Fall through to core audio radioState.
  }

  try {
    const now = radioState.now;
    if (now.station === 0) {
      return { frequency: 'OFF', channel: '안암 FM 꺼짐', song: null, active: false };
    }
    const station = STATIONS.find((s) => s.id === now.station) ?? null;
    if (station) {
      return {
        frequency: STATION_FREQUENCIES[station.id] ?? 'ANAM FM',
        channel: station.name,
        song: now.song ?? station.songs[0]?.title ?? null,
        active: true,
      };
    }
  } catch {
    // Keep default display when audio state is unavailable.
  }

  return DEFAULT_RADIO;
}

const damageLevelOf = (ratio: number): DamageLevel => (
  ratio >= 0.65 ? 'heavy' : ratio >= 0.35 ? 'medium' : ratio >= 0.14 ? 'light' : 'none'
);

/** Lowest free place for a slip. A slip keeps its place until it goes, so nothing a player is reading ever moves. */
export function freeSlot(taken: readonly { from: number; to: number }[], height: number): number {
  let at = 0;
  for (const s of [...taken].sort((a, b) => a.from - b.from)) {
    if (s.from - at >= height) break;
    at = Math.max(at, s.to);
  }
  return at;
}

/** Answers of a question, written by gameplay as "A 하나   W 둘". Null for an ordinary prompt. */
export function choices(p: { key: string; text: string } | null): { cap: string; text: string }[] | null {
  if (!p?.key.includes('·')) return null;
  const out = p.text.split(/\s{2,}/).map((v) => /^(\S+)\s+(.+)$/.exec(v));
  return out.every((m) => m !== null) ? out.map((m) => ({ cap: m![1], text: m![2] })) : null;
}

/** Prompts that only explain why E does nothing here. */
export const refuses = (text: string, money = Infinity): boolean =>
  /(없습니다|필요합니다|부쳤습니다)$|점검 중|쓸 수 없/.test(text) || Number(/([\d,]+)원$/.exec(text)?.[1].replaceAll(',', '') ?? 0) > money;

/** What the ride is doing, in a word. */
const doing = (r: Ride, drifting: boolean): string | null => {
  const f = r.feel;
  if (!f) return null;
  if (f.surge > 0.05) return '부스트';
  if (f.state === 'wheelie') return '윌리';
  if (f.airS > 0.15) return '체공 중';
  if (drifting) return '드리프트';
  return f.charge > 0.05 ? '부스트 충전' : null;
};

/** Everything that stays on screen while playing. Each part is a small piece of campus paper with its own solid ground, so it reads on any street. */
export class Hud {
  readonly root: HTMLElement;
  readonly dial = h('div.dial', null);
  readonly #todo = new Cell(h('div.todo', null));
  readonly #task = new Cell(h('strong', null));
  readonly #hint = new Cell(h('p.hint', null));
  readonly #time = new Cell(h('div.time', { role: 'timer' }));
  readonly #timeName = new Cell(h('span', null));
  readonly #left = new Cell(h('b', null));
  readonly #gauge = new Cell(h('div.gauge', null));
  readonly #gaugeName = new Cell(h('span', null));
  readonly #gaugeText = new Cell(h('b', null));
  readonly #gaugeBar = h('i', null);
  readonly #ledgerClock = new Cell(h('span', null));
  readonly #money = new Cell(h('b', null));
  readonly #credit = new Cell(h('span', null));
  readonly #notice = new Cell(h('section.notice', { 'aria-label': '학사경고 통지서' }));
  readonly #cells: Cell[];
  readonly #state = new Cell(h('span', null));
  readonly #escape = h('i', null);
  readonly #level = new Cell(h('b', null));
  readonly #percent = new Cell(h('b', null));
  readonly #sub = new Cell(h('p.sub', { 'aria-live': 'polite' }));
  readonly #who = new Cell(h('b', null));
  readonly #said = new Cell(h('span', null));
  readonly #prompt = new Cell(h('div.prompt', null));
  readonly #key = new Cell(h('kbd', null));
  readonly #act = new Cell(h('span', null));
  readonly #ask = new Cell(h('div.ask', null));
  #asked: string | null = null;
  #plain = true;
  readonly #echo = new Cell(h('div.echo', { role: 'status' }));
  readonly #echoText = new Cell(h('span', null));
  readonly #echoSeal = new Cell(h('em', null));
  readonly #tape = h('div.tape', { role: 'log', 'aria-label': '알림' });
  readonly #slips = new Map<number, { el: HTMLElement; from: number; to: number }>();
  readonly #timers = new Set<ReturnType<typeof setTimeout>>();
  readonly #street = new Cell(h('div.street', null));
  readonly #radio = new Cell(h('div.onair', null));

  // Bottom-right compact driving instrument cluster
  readonly #cluster = new Cell(h('section.speed.cluster', { role: 'region', 'aria-label': '주행 계기판' }));
  readonly #gear = new Cell(h('span.gear', { 'aria-label': '기어' }, 'N'));
  readonly #kmh = new Cell(h('b.kmh', null, '0'));
  readonly #drift = new Cell(h('span.badge-drift', null, 'DRIFT'));
  readonly #dmg = new Cell(h('span.badge-dmg', { role: 'status' }));
  readonly #rpmTrack = new Cell(h('div.rpm-track', { role: 'progressbar', 'aria-label': '엔진 회전수', 'aria-valuemin': 0, 'aria-valuemax': 100 }));
  readonly #rpmFill = h('i.rpm-fill', null);
  readonly #boostTrack = new Cell(h('div.bar.boost', null));
  readonly #boost = h('i', null);
  readonly #mode = new Cell(h('span.mode', null));
  readonly #fm = new Cell(h('div.fm-mini', null));
  readonly #fmFreq = new Cell(h('em.fm-freq', null));
  readonly #fmChan = new Cell(h('span.fm-chan', null));

  #warning = 0;
  #lastTick = -1;
  #gaugeValue = -1;
  #escapeValue = -1;
  #credits = -1;
  #balance = -1;
  #rpmShare = -1;
  #boostShare = -1;
  #hot = false;
  #echoS = 0;
  #beat = false;
  #lit = false;
  #riding: boolean | null = null;
  #rideKind: string | null = null;
  #gearNow: RideGear | null = null;
  #dmgNow: DamageLevel = 'none';
  #radioActive: boolean | null = null;
  #keysOn: boolean | null = null;
  readonly punch = new Punch();
  readonly #strip = new KeyStrip();
  #notes: { id: number; title: string; body: string; left: number }[] = [];
  #noteId = -1;
  /** Latest notice that was drawn as a card, so that it is not looked at every frame. */
  #card = 0;

  constructor() {
    this.#todo.el.append(h('span', null, '할 일'), this.#task.el);
    this.#time.el.append(this.#timeName.el, this.#left.el);
    this.#gauge.el.append(this.#gaugeName.el, h('div.bar', null, this.#gaugeBar), this.#gaugeText.el);
    this.#cells = LEVELS.map((l) => new Cell(h('div.box', null, h('span', null, l.by), h('em', null, l.seal))));
    this.#notice.el.append(
      h('header', null, h('strong', null, '학사경고 통지서'), this.#level.el),
      h('div.boxes', null, ...this.#cells.map((c) => c.el)),
      h('footer', null, this.#state.el, this.#percent.el, h('div.bar', null, this.#escape)),
    );
    this.#sub.el.append(this.#who.el, this.#said.el);
    this.#prompt.el.append(this.#key.el, this.#act.el);
    this.#echo.el.append(this.#echoSeal.el, this.#echoText.el);

    this.#rpmTrack.el.append(this.#rpmFill, h('s.rpm-mark', { 'aria-hidden': 'true' }));
    this.#boostTrack.el.append(this.#boost);
    this.#fm.el.append(this.#fmFreq.el, this.#fmChan.el);
    this.#cluster.el.append(
      h('div.cluster-top', null,
        this.#gear.el,
        h('div.speed-readout', null, this.#kmh.el, h('span.unit', null, 'km/h')),
        h('div.cluster-badges', null, this.#drift.el, this.#dmg.el),
      ),
      h('div.cluster-gauges', null, this.#rpmTrack.el, this.#boostTrack.el),
      h('div.cluster-foot', null, this.#mode.el, this.#fm.el),
    );

    this.root = h(
      'div.hud',
      { 'aria-hidden': 'false' },
      this.punch.edge,
      this.punch.snap,
      h('div.tl', null, this.#todo.el, this.#hint.el),
      h('div.tc', null, this.#time.el, this.#gauge.el),
      h('div.tr', null, h('div.ledger', null, this.#ledgerClock.el, this.#money.el, this.#credit.el), this.#notice.el),
      h('div.bl', null, h('div.beside', null, this.#radio.el, this.#street.el), this.dial),
      h('div.bc', null, this.#echo.el, this.#ask.el, this.#prompt.el, this.#sub.el),
      this.#tape,
      h('div.br', null, this.#cluster.el, this.#strip.root),
      h('div.mid', null, this.punch.root),
    );
  }

  /** E was pressed. The answer appears at once, whatever the action itself takes. */
  answer(text: string, ok: boolean): void {
    this.#echoSeal.text(ok ? '접수' : '반려');
    this.#echoText.text(text);
    this.#echoS = ok ? 0.9 : 1.6;
    this.#beat = !this.#beat;
    this.#echo.el.className = `echo ${ok ? 'yes' : 'no'} ${this.#beat ? 'a' : 'b'}`;
    this.#echo.show(false);
    this.#echo.show(true);
    this.#prompt.el.classList.toggle('a', this.#beat);
    this.#prompt.el.classList.toggle('b', !this.#beat);
  }

  /** A short notice of the interface itself, printed like the others. It waits for a free place. */
  note(title: string, body: string, seconds = 5): void {
    this.#notes = [...this.#notes.slice(-1), { id: this.#noteId--, title, body, left: seconds }];
  }

  /** Speed, gear, RPM, drift, damage, FM radio and the active key strip. */
  ride(r: Ride, input: InputPort, unread: number, o: Readonly<Settings>, dt: number): void {
    const riding = r.kind !== 'foot';
    if (riding !== this.#riding) {
      this.#riding = riding;
      this.root.classList.toggle('riding', riding);
    }
    this.#cluster.show(riding);
    if (riding) {
      if (r.kind !== this.#rideKind) {
        this.#rideKind = r.kind;
        this.#cluster.el.dataset.ride = r.kind;
      }
      const kmh = Math.round(Math.max(0, Number.isFinite(r.speed) ? r.speed : 0) * 3.6);
      this.#kmh.text(String(kmh));

      const gear = r.gear ?? gearOfRide(r.speed, r.top, r.feel, r.forwardSpeed);
      if (gear !== this.#gearNow) {
        this.#gearNow = gear;
        this.#gear.text(gear);
        this.#gear.el.dataset.gear = gear;
        this.#gear.flag('reverse', gear === 'R');
        this.#gear.flag('neutral', gear === 'N');
      }

      const rawRpm = r.rpm ?? rpmOfRide(r.speed, r.top, r.feel, gear);
      const rpm = Math.round(Math.min(1, Math.max(0, rawRpm)) * 100) / 100;
      const redline = rpm >= REDLINE_RPM;
      if (rpm !== this.#rpmShare) {
        this.#rpmShare = rpm;
        this.#rpmFill.style.transform = `scaleX(${rpm})`;
        this.#rpmTrack.el.setAttribute('aria-valuenow', String(Math.round(rpm * 100)));
      }
      this.#rpmTrack.flag('redline', redline);
      this.#gear.flag('redline', redline && gear !== 'N');

      const boost = Math.round(Math.max(r.feel?.charge ?? 0, r.feel?.surge ?? 0) * 25) / 25;
      if (boost !== this.#boostShare) {
        this.#boostShare = boost;
        this.#boost.style.transform = `scaleX(${boost})`;
      }
      this.#boostTrack.show(boost > 0);

      const drifting = r.drifting ?? isDriftingRide(r);
      this.#drift.show(drifting);
      this.#cluster.flag('drifting', drifting);

      const dmgLevel: DamageLevel = r.damageLevel
        ?? (r.damage !== undefined ? damageLevelOf(r.damage) : damageOfRide(null, null, null, r.feel).level);
      if (dmgLevel !== this.#dmgNow) {
        this.#dmgNow = dmgLevel;
        this.#dmg.text(DAMAGE_LABELS[dmgLevel]);
        if (dmgLevel === 'none') delete this.#dmg.el.dataset.level;
        else this.#dmg.el.dataset.level = dmgLevel;
      }
      this.#dmg.show(dmgLevel !== 'none');
      this.#cluster.flag('damaged', dmgLevel !== 'none');

      const now = doing(r, drifting);
      const lit = now !== null || redline;
      this.#mode.text(now ?? r.label);
      if (lit !== this.#lit) {
        this.#lit = lit;
        this.#cluster.el.classList.toggle('lit', lit);
      }

      this.#fm.show(r.engine);
      if (r.engine) {
        const fm = readRadioDisplay();
        this.#fmFreq.text(fm.frequency);
        this.#fmChan.text(fm.channel);
        this.#fm.flag('active', fm.active);
        if (fm.active !== this.#radioActive) {
          this.#radioActive = fm.active;
          this.#fm.el.dataset.radioActive = String(fm.active);
        }
      }
    } else {
      this.#drift.show(false);
      this.#dmg.show(false);
      this.#fm.show(false);
      this.#boostTrack.show(false);
      this.#cluster.flag('drifting', false);
      this.#cluster.flag('damaged', false);
    }

    if (o.keys !== this.#keysOn) {
      this.#keysOn = o.keys;
      this.root.classList.toggle('nokeys', !o.keys);
    }
    if (o.keys) this.#strip.update(r.kind, input, unread);
    if (this.#echoS > 0) {
      this.#echoS -= dt;
      if (this.#echoS <= 0) this.#echo.show(false);
    }
    for (const n of this.#notes) n.left -= dt;
  }

  /** indoors: the badge says so beside the name of the building and the room. */
  street(name: string | null, song: string | null, indoors = false): void {
    if (name) this.#street.text(name);
    this.#street.show(name !== null);
    this.#street.flag('indoors', indoors);
    if (song) this.#radio.text(song);
    this.#radio.show(song !== null);
  }

  update(hud: Readonly<HudState>, minutes: number, o: Readonly<Settings>): void {
    if (hud.objective !== null) this.#task.text(hud.objective);
    this.#todo.show(hud.objective !== null);
    if (hud.hint !== null) this.#hint.text(hud.hint);
    this.#hint.show(hud.hint !== null);
    this.#ledgerClock.text(clock(minutes));
    if (hud.money !== this.#balance) {
      this.#balance = hud.money;
      this.#money.text(won(hud.money));
    }
    if (hud.credits !== this.#credits) {
      this.#credits = hud.credits;
      this.#credit.text(`${hud.credits}/130학점`);
    }

    const t = hud.timer;
    this.#time.show(t !== null);
    if (t) {
      this.#timeName.text(t.label);
      const s = countdown(t.remainingS);
      const late = t.remainingS <= t.warnBelowS;
      this.#left.text(s);
      this.#time.flag('late', late);
      const whole = Math.ceil(t.remainingS);
      if (whole !== this.#lastTick) {
        if (late && whole > 0 && this.#lastTick !== -1) cue('tick');
        this.#lastTick = whole;
      }
    } else {
      this.#lastTick = -1;
    }

    const q = hud.gauge;
    this.#gauge.show(q !== null);
    if (q) {
      this.#gaugeName.text(q.label);
      const v = Math.round(Math.min(1, Math.max(0, q.value)) * 200) / 200;
      if (v !== this.#gaugeValue) {
        this.#gaugeValue = v;
        this.#gaugeBar.style.transform = `scaleX(${v})`;
        this.#gaugeText.text(`${Math.round(v * 100)}%`);
      }
      this.#gauge.flag('low', q.goodWhenHigh ? v < 0.3 : v > 0.7);
    }

    const w = Math.min(5, Math.max(0, Math.round(hud.warning)));
    if (w !== this.#warning) {
      this.#warning = w;
      this.#cells.forEach((c, i) => c.show(i < w));
      if (w) this.#level.text(`${w}단계`);
    }
    this.#notice.show(w > 0);
    const hot = w > 0 && hud.escape <= 0;
    if (hot !== this.#hot) {
      this.#hot = hot;
      this.#notice.el.classList.toggle('hot', hot);
    }
    if (w > 0) {
      const e = Math.round(Math.min(1, Math.max(0, hud.escape)) * 100);
      this.#state.text(e > 0 ? '시야에서 벗어나는 중' : LEVELS[w - 1]!.line);
      this.#percent.text(e > 0 ? `${e}%` : '');
      if (e !== this.#escapeValue) {
        this.#escapeValue = e;
        this.#escape.style.transform = `scaleX(${e / 100})`;
      }
    }

    const s = o.subtitles ? hud.subtitle : null;
    if (s) {
      this.#who.text(s.speaker ?? '');
      this.#who.show(s.speaker !== null);
      this.#said.text(s.text);
    }
    this.#sub.show(s !== null);

    const p = hud.prompt;
    const promptKey = p ? `${p.key}\u0000${p.text}` : null;
    if (promptKey !== this.#asked) {
      const list = choices(p);
      this.#asked = promptKey;
      if (list) this.#ask.el.replaceChildren(...list.map((c) => h('span', null, h('kbd', null, c.cap), c.text)));
      this.#ask.show(list !== null);
      this.#plain = list === null;
    }
    if (p && this.#plain) {
      this.#key.text(p.key);
      this.#act.text(p.text);
    }
    this.#prompt.show(p !== null && this.#plain);
    this.#receipts(hud.toasts);
  }

  #receipts(list: HudState['toasts']): void {
    if (this.#notes.length && this.#notes[0]!.left <= 0) this.#notes = this.#notes.filter((n) => n.left > 0);
    if (list.length === 0 && this.#slips.size === 0 && this.#notes.length === 0) return;
    const limit = this.#receiptLimit();
    if (this.#slips.size > limit) {
      const keep = new Set([...this.#slips.keys()].slice(-limit));
      for (const [id, { el }] of this.#slips) {
        if (keep.has(id)) continue;
        this.#slips.delete(id);
        el.remove?.();
      }
    }
    for (const [id, { el }] of this.#slips) {
      if (!list.some((t) => t.id === id) && !this.#notes.some((n) => n.id === id)) {
        this.#slips.delete(id);
        el.classList.add('gone');
        const timer = setTimeout(() => {
          this.#timers.delete(timer);
          el.remove?.();
        }, 260);
        this.#timers.add(timer);
      }
    }
    for (const t of list) {
      if (!this.#slips.has(t.id) && t.id !== this.#card && this.#slips.size < limit) {
        if (familyOf(t) !== null) {
          this.#card = t.id;
          continue;
        }
        this.#print(t.id, t.tone, t.title, STATUS[t.tone], t.body);
        cue('receipt');
      }
    }
    for (const n of this.#notes) {
      if (!this.#slips.has(n.id) && this.#slips.size < limit) {
        this.#print(n.id, 'note', n.title, '새 글', n.body);
        cue('post');
      }
    }
  }

  #print(id: number, tone: string, title: string, mark: string, body: string): void {
    const el = h(`div.slip.${tone}`, null, h('header', null, h('strong', null, title), h('span', null, mark)), h('p', null, body));
    this.#tape.append(el);
    const height = (el.offsetHeight || 48) + 8;
    const from = freeSlot([...this.#slips.values()], height);
    el.style.bottom = `${from + 14}px`;
    this.#slips.set(id, { el, from, to: from + height });
  }

  #receiptLimit(): number {
    if (typeof window === 'undefined') return 3;
    if (window.innerWidth <= 720) return 1;
    return window.innerHeight <= 740 ? 2 : 3;
  }

  /** Releases pending receipt timers, clears transient notices and detaches the HUD root. */
  dispose(): void {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
    for (const { el } of this.#slips.values()) el.remove?.();
    this.#slips.clear();
    this.#notes = [];
    this.#echoS = 0;
    this.#riding = null;
    this.#rideKind = null;
    this.#gearNow = null;
    this.#dmgNow = 'none';
    this.punch.clear();
    this.root.remove?.();
  }
}
