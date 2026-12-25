import { h } from '../../ui/dom.ts';
import { settings } from '../../ui/settings.ts';
import { CATEGORY_LABELS, QUESTION_COUNT } from './catalog.ts';
import { isRight } from './controller.ts';
import type { QuizController, QuizRound } from './controller.ts';

/**
 * Every rule starts at :where(.cq-root), so nothing leaks out. On a wide window the card stands in the middle above the prompt and the
 * subtitles. On a narrow one it takes the full width at the lower edge, above everything else that is there.
 */
export const CAMPUS_QUIZ_CSS = `
:where(.cq-root) { position: absolute; inset: 0; z-index: 65; pointer-events: none; font: 400 clamp(15px, calc(9px + .47vw), 26px)/1.5 "Plex KR", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; color: #1a1715; letter-spacing: -.01em; word-break: keep-all; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
:where(.cq-root)[data-large="true"] { font-size: clamp(17px, calc(11px + .52vw), 30px); }
:where(.cq-root) * { box-sizing: border-box; margin: 0; }
:where(.cq-root) .cq-card { position: absolute; left: 50%; bottom: max(184px, 14em); width: min(35em, calc(100% - 24px)); max-height: calc(100% - max(184px, 14em) - 12px); display: flex; flex-direction: column; transform: translateX(-50%); background: #f6f1e7; border: 1px solid #1a1715; pointer-events: auto; animation: cq-in 180ms cubic-bezier(.2, .8, .3, 1); }
:where(.cq-root) .cq-head { flex: none; display: flex; align-items: center; gap: .8em; padding: .5em .6em .5em 1em; background: #8b0029; color: #f6f1e7; }
:where(.cq-root) .cq-head h2 { font: 800 1.08em/1.3 "Nanum Notice", "Plex KR", "Noto Serif KR", serif; }
:where(.cq-root) .cq-step { margin-left: auto; font-size: .9em; white-space: nowrap; }
:where(.cq-root) .cq-button { min-height: 44px; border: 1px solid #1a1715; border-radius: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; text-align: left; cursor: pointer; }
:where(.cq-root) .cq-button:focus-visible { outline: 3px solid #8b0029; outline-offset: 2px; }
:where(.cq-root) .cq-close { flex: none; padding: 0 .7em; border-color: rgba(246, 241, 231, .55); font-size: .88em; white-space: nowrap; }
:where(.cq-root) .cq-close:hover { background: rgba(246, 241, 231, .16); }
:where(.cq-root) .cq-close:focus-visible { outline-color: #f6f1e7; outline-offset: -5px; }
:where(.cq-root) .cq-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; padding: .9em 1em 1em; }
:where(.cq-root) .cq-kind { font-size: .86em; font-weight: 600; color: #8b0029; }
:where(.cq-root) .cq-ask { margin: .1em 0 .75em; font-size: 1.16em; font-weight: 600; line-height: 1.42; text-wrap: pretty; }
:where(.cq-root) .cq-list { display: grid; grid-template-columns: 1fr 1fr; gap: .5em; padding: 0; list-style: none; }
:where(.cq-root) .cq-pick { width: 100%; height: 100%; display: flex; align-items: center; gap: .65em; padding: .4em .7em .4em .4em; line-height: 1.35; }
:where(.cq-root) .cq-pick:not(:disabled):hover { background: #ebe2d2; }
:where(.cq-root) .cq-pick:disabled { cursor: default; border-color: rgba(26, 23, 21, .3); }
:where(.cq-root) .cq-pick kbd { flex: none; width: 2em; padding: .5em 0; background: #1a1715; color: #f6f1e7; font: 700 .95em/1 "Nanum Coding", monospace; text-align: center; }
:where(.cq-root) .cq-pick span { flex: 1; min-width: 0; }
:where(.cq-root) .cq-pick b { flex: none; font-size: .86em; font-weight: 600; }
:where(.cq-root) .cq-pick[data-mark="right"] { border-color: #8b0029; background: #8b0029; color: #f6f1e7; }
:where(.cq-root) .cq-pick[data-mark="right"] kbd { background: #f6f1e7; color: #8b0029; }
:where(.cq-root) .cq-pick[data-mark="wrong"] { border-color: #1a1715; }
:where(.cq-root) .cq-pick[data-mark="wrong"] span { text-decoration: line-through; }
:where(.cq-root) .cq-note { margin-top: .8em; }
:where(.cq-root) .cq-note strong { font-weight: 600; color: #8b0029; }
:where(.cq-root) .cq-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 1em; min-height: 3.6em; padding: .45em .65em .45em 1.087em; border-top: 1px solid rgba(26, 23, 21, .22); font-size: .92em; }
:where(.cq-root) .cq-next { padding: 0 1em; background: #1a1715; color: #f6f1e7; font-weight: 600; white-space: nowrap; }
:where(.cq-root) .cq-next:hover { background: #8b0029; }
:where(.cq-root) .cq-score { font: 800 1.7em/1.3 "Nanum Notice", "Plex KR", "Noto Serif KR", serif; }
:where(.cq-root) .cq-sums { margin: .5em 0 0; padding: 0; list-style: none; }
:where(.cq-root) .cq-sums li { display: flex; justify-content: space-between; gap: 1em; padding: .35em 0; border-top: 1px solid rgba(26, 23, 21, .22); }
:where(.cq-root) .cq-sums b { font-weight: 600; white-space: nowrap; }
@keyframes cq-in { from { opacity: 0; } }
@media (max-width: 720px) { :where(.cq-root) .cq-card { bottom: 12px; max-height: calc(100% - 24px); } }
@media (max-width: 480px) { :where(.cq-root) .cq-list { grid-template-columns: 1fr; } }
@media (max-height: 680px) { :where(.cq-root) .cq-card { bottom: 12px; max-height: calc(100% - 24px); } }
@media (prefers-reduced-motion: reduce) { :where(.cq-root) .cq-card { animation: none; } }
`;

const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

/** The card on the page. Without a round the page holds nothing of it but the style. */
export class QuizCard {
  readonly #quiz: QuizController;
  readonly #close: () => void;
  readonly #next: () => void;
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #drawn = -1;

  /** close and next come from the module, which also looks after the mouse. */
  constructor(quiz: QuizController, act: { close(): void; next(): void }, headless = false) {
    this.#quiz = quiz;
    this.#close = act.close;
    this.#next = act.next;
    this.#headless = headless || typeof document === 'undefined';
  }

  get element(): HTMLElement | null { return this.#root; }

  /** Brings the page in line with the round. Does nothing while nothing has changed. */
  draw(): void {
    if (this.#headless || this.#drawn === this.#quiz.revision) return;
    this.#drawn = this.#quiz.revision;
    const r = this.#quiz.round;
    if (!r) { this.#clear(); return; }
    if (!this.#style) {
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'campus_quiz' }, CAMPUS_QUIZ_CSS);
      document.head.append(this.#style);
    }
    if (!this.#root) {
      this.#root = h('div.cq-root', null, h('section.cq-card', { role: 'dialog', 'aria-modal': 'false', 'aria-label': '고대 상식 퀴즈' }));
      (document.getElementById('ui') ?? document.body).append(this.#root);
    }
    this.#root.dataset.large = String(settings.now.largeText);
    (this.#root.firstElementChild as HTMLElement).replaceChildren(this.#head(r), r.phase === 'summary' ? this.#summary(r) : this.#question(r), this.#foot(r));
  }

  #clear(): void {
    this.#root?.remove();
    this.#root = null;
  }

  dispose(): void {
    this.#clear();
    this.#style?.remove();
    this.#style = null;
    this.#drawn = -1;
  }

  #head(r: QuizRound): HTMLElement {
    return h('header.cq-head', null,
      h('h2', null, '고대 상식 퀴즈'),
      h('span.cq-step', null, r.phase === 'summary' ? '결과' : r.index + 1 + '/' + r.items.length + ' 문항'),
      h('button.cq-button.cq-close', { type: 'button', onclick: () => { this.#close(); } }, 'Esc 닫기'));
  }

  #question(r: QuizRound): HTMLElement {
    const { question, order } = r.items[r.index]!, answered = r.picked !== null;
    const list = order.map((c, i) => {
      const mark = !answered ? null : c === question.answer ? 'right' : i === r.picked ? 'wrong' : null;
      return h('li', null, h('button.cq-button.cq-pick', { type: 'button', disabled: answered, 'data-mark': mark, onclick: () => { this.#quiz.choose(i + 1); this.draw(); } },
        h('kbd', null, String(i + 1)), h('span', null, question.choices[c]!), mark && h('b', null, mark === 'right' ? '정답' : '내 선택')));
    });
    return h('div.cq-body', null,
      h('p.cq-kind', null, CATEGORY_LABELS[question.category]),
      h('p.cq-ask', null, question.text),
      h('ol.cq-list', null, ...list),
      answered && h('p.cq-note', { role: 'status' }, h('strong', null, isRight(r) ? '정답입니다. ' : '아쉽지만 오답입니다. '), question.note));
  }

  #summary(r: QuizRound): HTMLElement {
    const row = (name: string, value: string): HTMLElement => h('li', null, h('span', null, name), h('b', null, value));
    const extra = r.milestones.map((m) => row(m.title + ' 달성', '보너스 지급'));
    return h('div.cq-body', { role: 'status' },
      h('p.cq-kind', null, r.spot.label),
      h('p.cq-score', null, r.items.length + '문항 중 ' + r.right + '문항 정답'),
      h('ul.cq-sums', null,
        r.perfectWon > 0 && row('만점 보너스', won(r.perfectWon)),
        r.credits > 0 && row('만점 학점', '+' + r.credits),
        ...extra,
        row('이번 라운드 상금', won(r.won))));
  }

  #foot(r: QuizRound): HTMLElement {
    const earned = r.phase === 'answer' && r.answerWon > 0 ? '상금 ' + won(r.answerWon) + ' · ' : '';
    return h('footer.cq-foot', null,
      h('span', null, earned + '맞힌 문항 ' + this.#quiz.solvedCount + '/' + QUESTION_COUNT),
      r.phase === 'ask' ? h('span', null, '1~4 키나 클릭으로 선택') : h('button.cq-button.cq-next', { type: 'button', onclick: () => { this.#next(); } }, 'E ' + this.#quiz.nextLabel));
  }
}
