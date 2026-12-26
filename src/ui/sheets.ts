import type { HudState } from '../contracts/hud.ts';
import type { Services } from '../contracts/loop.ts';
import { cue } from '../audio/cues.ts';
import { h } from './dom.ts';
import { creditsForm, keysForm, settingsForm } from './forms.ts';
import { clock, won } from './format.ts';

export interface Nav { go(screen: HudState['screen']): void; begin(): void; /** Road or place the player is at. */ place(): string }
type Page = 'main' | 'settings' | 'keys' | 'credits';
const NAMES = { settings: '설정', keys: '조작 방법', credits: '만든 자료' } as const, NOTES = { settings: '화면, 소리, 감도, 자막', keys: '키보드와 게임패드', credits: '지도와 자료 출처' } as const;

/** A printed form with a first page and three shared inner pages. */
abstract class Sheet {
  abstract readonly root: HTMLElement; protected readonly body = h('div.page', null); protected page: Page = 'main'; protected readonly s: Services; protected readonly nav: Nav;
  constructor(s: Services, nav: Nav) { this.s = s; this.nav = nav; }
  protected abstract main(): (HTMLElement | null)[];
  /** Without a page the sheet is opened anew, on its first line, also when it was closed from an inner page. */
  show(to?: Page): void {
    const page = to ?? 'main', from = to ? this.page : 'main'; this.page = page; this.body.className = `page p-${page}`;
    if (page === 'main') this.body.replaceChildren(...this.main().filter((e) => e !== null));
    else this.body.replaceChildren(h('header.inner', null, h('h2', null, NAMES[page]), h('button.plain', { type: 'button', onclick: () => { this.back(); } }, '돌아가기')), h('div.scroll', { tabindex: page === 'settings' ? null : '0' }, page === 'settings' ? settingsForm(this.s) : page === 'keys' ? keysForm() : creditsForm(this.s)));
    const find = (q: string): HTMLElement | null => this.body.querySelector<HTMLElement>(q);
    (page === 'main' ? find(`[data-page="${from}"]`) ?? find('.first') : page === 'settings' ? find('.choice[aria-checked="true"]') : find('.scroll'))?.focus({ preventScroll: true });
  }
  /** True when an inner page was closed. */ back(): boolean { if (this.page === 'main') return false; cue('back'); this.show('main'); return true; }
  protected line(label: string, note: string, act: () => void, o: { first?: boolean; page?: string } = {}): HTMLElement { return h(`button.line${o.first ? '.first' : ''}`, { type: 'button', 'data-page': o.page, onclick: () => { cue('select'); act(); } }, h('i', null), h('span', null, label), h('small', null, note)); }
  protected pages(): HTMLElement[] { return (['settings', 'keys', 'credits'] as const).map((p) => this.line(NAMES[p], NOTES[p], () => { this.show(p); }, { page: p })); }
}

/** Milliseconds that have to lie between two presses before the second one deletes the saved game. */
const SURE_MS = 700;
/** A graduation certificate that has been refused. The city stays alive beside it. */
export class Title extends Sheet {
  readonly root = h('div.screen.title', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '안암: 졸업불가' }, h('div.certificate', null, this.body)); #sure = false; #pressed = 0;
  protected main(): (HTMLElement | null)[] {
    const read = this.s.save.read(), old = read.status === 'ok' ? read.save : null, credits = old?.player.credits ?? 0;
    const restart = old ? this.line(this.#sure ? '정말 처음부터 다시' : '새 학기 시작', this.#sure ? '한 번 더 누르면 기록 삭제' : '저장 기록 삭제 후 시작', () => {
      // A double click, or Enter held down, is one press. Every one of its repeats starts the wait again.
      const now = performance.now(), again = this.#sure && now - this.#pressed < SURE_MS; this.#pressed = now; if (again) return;
      if (this.#sure) { this.s.save.clear(); location.reload(); return; } this.#sure = true; this.show(); this.body.querySelector<HTMLElement>('[data-page="restart"]')?.focus();
    }, { page: 'restart' }) : null;
    return [
      h('p.number', null, h('span', null, `제 ${String(credits).padStart(3, '0')} 호`), h('span', null, '졸업 증서')),
      h('h1', { 'aria-label': '안암: 졸업불가' }, h('span', null, '안암'), h('em.stamp', null, '졸업불가')),
      h('p.decree', null, `위 사람은 졸업에 필요한 130학점 가운데 ${credits}학점만 이수하였으므로 이 증서를 수여하지 아니함`),
      h('div.lines', null, this.line(old ? '이어서 등교' : '등교하기', old ? `${clock(old.clockMinutes)}, ${won(old.player.money)}` : '첫 수업 9시', () => { this.nav.begin(); }, { first: true }), restart, ...this.pages()),
    ];
  }
  override show(page?: Page): void { if (page && page !== 'main') this.#sure = false; super.show(page); }
}

/** Pausing is a request for a very short leave of absence. */
export class Pause extends Sheet {
  readonly root = h('div.screen.over', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '일시정지' }, h('div.paper.leave', null, this.body));
  protected main(): HTMLElement[] {
    const { hud, environment: e } = this.s, row = (a: string, b: string): HTMLElement => h('div', null, h('dt', null, a), h('dd', null, b));
    return [
      h('header.formhead', null, h('h2', null, '일시 휴학계'), h('span', null, '일시정지')),
      // One column where two would cut off the balance.
      h('dl', { style: 'grid-template-columns:repeat(auto-fit,minmax(min(100%,15em),1fr))' }, row('시각', clock(e.clockMinutes)), row('위치', this.nav.place()), row('이수 학점', `${hud.credits} / 130`), row('잔액', won(hud.money)), row('하던 일', hud.objective ?? '없음')),
      h('div.lines', null, this.line('계속하기', '복학', () => { this.nav.go('playing'); }, { first: true }), this.line('지도', '목적지 표시', () => { this.nav.go('map'); }), this.line('휴대폰', '메시지, 활동, 라디오', () => { this.nav.go('phone'); }), ...this.pages(), this.line('처음 화면', '자동 저장한 곳에서 다시', () => { this.nav.go('title'); })),
    ];
  }
}
export class Credits extends Sheet {
  readonly root = h('div.screen.over', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '만든 자료' }, h('div.paper.leave', null, this.body));
  protected main(): HTMLElement[] { return []; }
  override back(): boolean { this.nav.go('title'); return true; }
}

export const VERDICT_MEDALS = {
  gold: { seal: 'A+', heading: '미션 완료 · 최고 성적', tag: '성적', note: '최고 성적' },
  clear: { seal: '통과', heading: '미션 완료 · 이수 인정', tag: '성적', note: '이수 인정' },
  fail: { seal: '재수강', heading: '미션 실패 · 재수강', tag: '통지', note: '다시 도전 가능' },
} as const;

export interface ParsedReward { key: string | null; label: string; value: string | null }
/** Splits a mission reward line into optional keycap, label and numeric/secondary value. */
export function parseReward(text: string): ParsedReward {
  const trimmed = text.trim();
  const keyMatch = /^([A-Z])\s+(.+)$/.exec(trimmed);
  if (keyMatch) return { key: keyMatch[1], label: keyMatch[2], value: null };
  const parenMatch = /^(.+?)\s*\(([^()]+)\)$/.exec(trimmed);
  if (parenMatch) return { key: null, label: parenMatch[1], value: parenMatch[2] };
  const numMatch = /^(.+?)\s+([+-]?[\d,.]+\s*\S*)$/.exec(trimmed);
  if (numMatch) return { key: null, label: numMatch[1], value: numMatch[2] };
  const soloNum = /^([+-]?[\d,.]+\s*\S*)$/.exec(trimmed);
  if (soloNum) return { key: null, label: '', value: soloNum[1] };
  return { key: null, label: trimmed, value: null };
}

/** Grade slip after an activity. Anchored below the top-right ledger so center sightlines stay open. */
export class Result {
  readonly root = h('div.verdict', { role: 'status', 'aria-live': 'polite' });
  #shown: HudState['result'] = null;
  #seq = 0;
  update(r: HudState['result']): void {
    if (r === this.#shown) return;
    this.#shown = r;
    if (!r) {
      this.root.classList.remove('on');
      delete this.root.dataset.medal;
      return;
    }
    const m = VERDICT_MEDALS[r.medal];
    const slipNo = `${m.tag} 제${String(++this.#seq).padStart(2, '0')}호`;
    cue('stamp');
    const rewardNodes = r.rewards.map((raw) => {
      const parsed = parseReward(raw);
      return h(
        `div.item${parsed.key ? '.item-key' : ''}`,
        null,
        parsed.key ? h('kbd', null, parsed.key) : null,
        parsed.label ? h('span', null, parsed.label) : null,
        parsed.value ? h('b', null, parsed.value) : null,
      );
    });
    this.root.dataset.medal = r.medal;
    this.root.replaceChildren(
      h(
        `article.paper.grade.${r.medal}`,
        null,
        h('header.formhead.verdict-head', null, h('h2', null, m.heading), h('span.verdict-code', null, slipNo)),
        h('div.grade-row', null, h('div.grade-copy', null, h('h3', null, r.title), h('p', null, r.line)), h('em.stamp', null, m.seal)),
        rewardNodes.length ? h('div.items', null, ...rewardNodes) : null,
        h('div.verdict-timer', { 'aria-hidden': 'true' }, h('i', null)),
      ),
    );
    this.root.classList.add('on');
  }
}
