import type { Services } from '../contracts/loop.ts';
import { clock, LEVELS, won } from './format.ts';

export interface Message { from: string; text: string; at: string }
export interface Thread { from: string; messages: Message[]; unread: number }
const KEEP = 40;
/** The player thinking aloud is not a message. */
const SELF = '나';

/** Messages on the phone. They come from what happens in the game: people who spoke, notices and money. */
export class Inbox {
  readonly threads: Thread[] = []; version = 0; readonly #s: Services; #subtitle: unknown = null; #seen = 0; #off: (() => void)[] = [];
  onNew: () => void = () => {};
  constructor(s: Services) { this.#s = s; }
  start(): void {
    this.#off = [
      this.#s.events.on('warning.changed', ({ from, to }) => { if (to > from && to > 0) this.add('학사지원팀', `[학사경고 ${to}단계] ${LEVELS[to - 1].line}`); else if (to === 0 && from > 0) this.add('학사지원팀', '[해제] 학사경고가 모두 해제되었습니다.'); }),
      this.#s.events.on('money.changed', ({ delta, balance }) => { if (Math.abs(delta) >= 1000) this.add('은행 알림', `${delta > 0 ? '입금' : '출금'} ${won(Math.abs(delta))}, 잔액 ${won(balance)}`); }),
      this.#s.events.on('credits.changed', ({ delta, total }) => { if (delta > 0) this.add('학사지원팀', `[학점] ${delta}학점 인정, 합계 ${total}학점`); }),
      this.#s.events.on('player.respawned', ({ fee }) => { this.add('안암병원 원무과', fee > 0 ? `치료비 ${won(fee)} 청구. 영수증을 보고 놀라지 마세요.` : '무료 진료로 처리되었습니다.'); }),
    ];
  }
  add(from: string, text: string): void {
    let t = this.threads.find((v) => v.from === from); if (t) this.threads.splice(this.threads.indexOf(t), 1); else t = { from, messages: [], unread: 0 };
    this.threads.unshift(t); t.messages.push({ from, text, at: clock(this.#s.environment.clockMinutes) }); if (t.messages.length > KEEP) t.messages.shift(); t.unread++; this.version++; this.onNew();
  }
  /** Lines spoken to the player and notices are kept so that a missed one can be read again. */
  follow(): void {
    const { subtitle, toasts } = this.#s.hud;
    if (subtitle && subtitle !== this.#subtitle && subtitle.speaker && subtitle.speaker !== SELF) this.add(subtitle.speaker, subtitle.text); this.#subtitle = subtitle;
    for (const t of toasts) if (t.id > this.#seen) { this.#seen = t.id; this.add('알림', `${t.title}. ${t.body}`); }
  }
  get unread(): number { return this.threads.reduce((n, t) => n + t.unread, 0); }
  read(t: Thread): void { if (t.unread) { t.unread = 0; this.version++; } }
  clear(): void { this.threads.length = 0; this.#subtitle = null; this.#seen = 0; this.version++; }
  dispose(): void { for (const f of this.#off) f(); this.#off = []; }
}
