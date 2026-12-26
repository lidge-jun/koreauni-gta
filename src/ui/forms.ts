import { QUALITY_TIERS } from '../contracts/quality.ts';
import type { Services } from '../contracts/loop.ts';
import { cue } from '../audio/cues.ts';
import { h } from './dom.ts';
import { RANGES, settings } from './settings.ts';

const TIERS = { low: '낮음', medium: '보통', high: '높음', ultra: '최고' } as const;
const syncs = new WeakMap<Element, () => void>();
/** Brings the controls of a form in line with settings that were changed elsewhere, such as the volume in the radio tab. */
export const syncSettings = (form: Element): void => { syncs.get(form)?.(); };
const percent = (v: number): string => `${Math.round(v * 100)}%`;

/** The settings table, used on the title, in the pause form and on the phone. */
export function settingsForm(s: Services): HTMLElement {
  const follow: (() => void)[] = [];
  const slider = (key: keyof typeof RANGES, label: string, show: (v: number) => string, step = 0.05): HTMLElement => {
    const [min, max] = RANGES[key], out = h('output', null, show(settings.now[key])), input = h<HTMLInputElement>('input', { type: 'range', min, max, step, 'aria-label': label, oninput: () => { settings.set(key, Number(input.value)); fill(); } });
    const fill = (): void => { const text = show(settings.now[key]); input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`); input.setAttribute('aria-valuetext', text); out.textContent = text; };
    const read = (): void => { input.value = String(settings.now[key]); fill(); }; read(); follow.push(read);
    input.addEventListener('change', () => { cue('move'); });
    return h('label.field', null, h('span', null, label), input, out);
  };
  const toggle = (key: 'subtitles' | 'largeText' | 'keys', label: string): HTMLElement => { const input = h<HTMLInputElement>('input', { type: 'checkbox', checked: settings.now[key], onchange: () => { settings.set(key, input.checked); cue('toggle'); state.textContent = input.checked ? '켬' : '끔'; } }), state = h('output', null, settings.now[key] ? '켬' : '끔'); follow.push(() => { input.checked = settings.now[key]; state.textContent = input.checked ? '켬' : '끔'; }); return h('label.field.check', null, h('span', null, label), h('span.tick', null, input, h('i', null)), state); };
  const quality = h('div.choices', { role: 'radiogroup', 'aria-label': '화면 품질' });
  const paint = (): void => { quality.replaceChildren(...QUALITY_TIERS.map((t) => h('button.choice', { type: 'button', role: 'radio', 'aria-checked': String(s.quality.current.tier === t), onclick: () => { cue('select'); settings.set('quality', t); s.quality.set(t); paint(); quality.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(); } }, TIERS[t]))); };
  paint();
  const form = h('div.form', null,
    h('h3', null, '화면'), h('div.field', null, h('span', null, '품질'), quality), slider('shake', '화면 흔들림', percent),
    h('h3', null, '소리'), slider('master', '전체', percent), slider('music', '음악과 라디오', percent), slider('effects', '효과음', percent), slider('ambience', '거리 소리', percent),
    h('h3', null, '조작과 자막'), slider('sensitivity', '시점 감도', (v) => `${v.toFixed(2)}배`), toggle('keys', '조작 키 안내'), toggle('subtitles', '자막'), toggle('largeText', '큰 글자'));
  syncs.set(form, () => { for (const f of follow) f(); }); return form;
}

const KEYS: readonly (readonly [string, readonly (readonly [string, string, string])[]])[] = [
  ['걷기', [['W A S D', '왼쪽 스틱', '이동'], ['마우스', '오른쪽 스틱', '시점'], ['Shift', 'RB', '달리기'], ['Space', 'A', '점프'], ['E', 'Y', '상호작용, 타기'], ['F', 'X', '밀치기'], ['Q', 'LB', '확성기'], ['C', '-', '앉기']]],
  ['운전', [['W / S', 'RT / LT', '가속 / 제동, 후진'], ['A / D', '왼쪽 스틱', '조향'], ['Space', 'A', '핸드브레이크'], ['Shift', '-', '두 바퀴로 폴짝'], ['H, Q', 'L3', '경적'], ['R', '-', '라디오 바꾸기'], ['E', 'Y', '내리기']]],
  ['호랑이', [['W A S D', '왼쪽 스틱', '이동'], ['Shift', 'RB', '질주'], ['Space', 'A', '도약'], ['R, Q', 'LB', '포효'], ['E', 'Y', '내리기']]],
  ['화면', [['M', 'Back', '지도'], ['P, Tab', '-', '휴대폰'], ['Esc', 'Start', '일시정지'], ['방향키, Enter', '십자키, A', '메뉴 이동, 선택']]],
];
export const keysForm = (): HTMLElement => h('div.keys', null, ...KEYS.map(([name, rows]) => h('table', null, h('caption', null, name), h('thead', null, h('tr', null, h('th', { scope: 'col' }, '동작'), h('th', { scope: 'col' }, '키보드'), h('th', { scope: 'col' }, '게임패드'))), h('tbody', null, ...rows.map(([k, p, what]) => h('tr', null, h('td', null, what), h('td', null, h('kbd', null, k)), h('td', null, p === '-' ? '없음' : p)))))));

const LICENCES: Record<string, string> = { 'project-original': '이 게임을 위해 만든 자료', 'private-reference': '개인 참고 자료로 만든 것 (공개판 제외)' };
/** Map sources and every asset in the manifests, grouped by licence. */
export function creditsForm(s: Services): HTMLElement {
  const groups = new Map<string, Map<string, { ids: string[]; author: string; url: string | null; attribution: string | null }>>();
  for (const a of s.assets.all()) { const g = groups.get(a.licence) ?? new Map<string, { ids: string[]; author: string; url: string | null; attribution: string | null }>(), key = `${a.author}|${a.sourceUrl}|${a.attribution}`, e = g.get(key) ?? { ids: [], author: a.author, url: a.sourceUrl, attribution: a.attribution }; e.ids.push(a.id); g.set(key, e); groups.set(a.licence, g); }
  const count = s.assets.all().length;
  return h('div.credits', null,
    h('section', null, h('h3', null, '지도'), h('ul', null, ...s.world.attribution.map((t) => h('li', null, t)))),
    h('section', null, h('h3', null, '사용한 라이브러리'), h('ul', null, h('li', null, 'three.js (MIT), Rapier (Apache-2.0)'))),
    ...[...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([licence, list]) => h('section', null, h('h3', null, LICENCES[licence] ?? licence), h('ul', null, ...[...list.values()].map((e) => h('li', null, h('b', null, e.author), e.attribution ? h('span', null, e.attribution) : null, e.url ? h('span.url', null, e.url) : null, h('small', null, e.ids.join(', '))))))),
    h('p.total', null, `자료 ${count}개`));
}
