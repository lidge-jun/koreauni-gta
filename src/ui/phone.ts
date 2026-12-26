import type { Services } from '../contracts/loop.ts';
import { cue, radioState, type StationId } from '../audio/cues.ts';
import type { Board, Post } from './board.ts';
import { h, icon } from './dom.ts';
import { Press } from './focus.ts';
import { settingsForm, syncSettings } from './forms.ts';
import { clock, distance, MARKER_KINDS, won } from './format.ts';
import type { Inbox, Thread } from './inbox.ts';
import type { Photo, Shot } from './photo.ts';
import { settings } from './settings.ts';
import type { Nav } from './sheets.ts';
import type { Guide } from './waypoint.ts';

type App = 'home' | 'board' | 'post' | 'messages' | 'thread' | 'jobs' | 'photos' | 'radio' | 'settings';
const ICONS = {
  messages: 'M3 5h18v12H10l-5 4v-4H3zM7 9.5h10M7 13h6', jobs: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM8.5 8h7M8.5 12h7', map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  photos: 'M3 7h4l2-3h6l2 3h4v13H3zM12 10a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z', radio: 'M4 9h16v11H4zM7 9l9-6M8.5 12.5a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM14 13h3.5M14 16.5h3.5', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
};
const NAMES = { board: '안암 게시판', messages: '메시지', jobs: '활동', map: '지도', photos: '카메라', radio: '라디오', settings: '설정' } as const;

export class Phone {
  readonly root: HTMLElement; readonly #view = h('div.view', null); readonly #time = h('span', null); readonly #s: Services; readonly #nav: Nav; readonly #guide: Guide; readonly #inbox: Inbox; readonly #photo: Photo; readonly #board: Board; #app: App = 'home'; #post: Post | null = null; #fresh = 0; #thread: Thread | null = null; #version = -1; #from: string = 'board'; #news = -1; #tuned = ''; #prefs = settings.now; readonly #press: Press;
  constructor(s: Services, nav: Nav, guide: Guide, inbox: Inbox, photo: Photo, board: Board) {
    this.#board = board; this.#s = s; this.#nav = nav; this.#guide = guide; this.#inbox = inbox; this.#photo = photo;
    this.root = h('div.screen.phonescreen', { role: 'dialog', 'aria-label': '휴대폰', 'data-layer': 'phone' }, h('div.phone', null, h('div.glass', null, h('div.status', null, this.#time, h('span', null, '안암 5G')), this.#view))); this.#press = new Press(this.#view);
  }
  open(app: 'home' | 'photos' = 'home'): void { this.#show(app); }
  back(): boolean { if (this.#app === 'home') return false; cue('back'); this.#show(this.#app === 'thread' ? 'messages' : this.#app === 'post' ? 'board' : 'home'); return true; }
  frame(): void {
    const t = clock(this.#s.environment.clockMinutes); if (this.#time.textContent !== t) this.#time.textContent = t;
    if (this.#app === 'settings' && this.#prefs !== settings.now) { this.#prefs = settings.now; const form = this.#view.querySelector('.form'); if (form) syncSettings(form); }
    if (this.#press.held) return;
    if (this.#version !== this.#inbox.version && (this.#app === 'messages' || this.#app === 'thread' || this.#app === 'home')) this.#paint(false); else if (this.#news !== this.#board.version && (this.#app === 'board' || this.#app === 'post' || this.#app === 'home')) this.#paint(false); else if (this.#app === 'radio' && this.#tuned !== this.#tune()) this.#paint(false);
  }
  /** What the radio page shows. Stations also change from the drawer beside the phone, and songs by themselves. */
  #tune(): string { const { station, onPhone, song } = radioState.now; return [station, onPhone, song, radioState.open.length].join(); }
  #show(app: App): void { if (app !== 'home' && app !== 'thread' && app !== 'post') this.#from = app; if (app === 'board' && this.#app !== 'post') this.#fresh = this.#board.unread; const back = app === 'home'; this.#app = app; this.#paint(true, back); }
  #paint(focus: boolean, home = false): void {
    if (this.#app === 'board') this.#board.seen(); this.#news = this.#board.version; const scrolled = focus ? 0 : this.#view.querySelector('.scroll')?.scrollTop ?? 0;
    this.#version = this.#inbox.version; const now = document.activeElement as HTMLElement | null, inside = !focus && now !== null && this.#view.contains(now), kept = inside ? now.dataset.key : undefined; if (this.#app === 'radio') this.#tuned = this.#tune(); if (this.#app === 'settings') this.#prefs = settings.now;
    const page = { home: () => this.#home(), board: () => this.#posts(), post: () => this.#read(), messages: () => this.#messages(), thread: () => this.#talk(), jobs: () => this.#jobs(), photos: () => this.#photos(), radio: () => this.#radio(), settings: () => settingsForm(this.#s) }[this.#app]();
    const name = this.#app === 'thread' ? this.#thread!.from : this.#app === 'home' ? '' : this.#app === 'post' ? NAMES.board : NAMES[this.#app];
    this.#view.className = `view v-${this.#app}`; this.#view.replaceChildren(...(this.#app === 'home' ? [page] : [h('header.bar-top', null, h('button.plain', { type: 'button', 'data-key': 'back', onclick: () => { this.back(); } }, '뒤로'), h('h2', null, name)), h('div.scroll', null, page)]));
    if (focus) (this.#view.querySelector<HTMLElement>(home ? `[data-key="${this.#from}"]` : '.scroll button, .scroll input') ?? this.#view.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    // Keys contain names of speakers and markers, so they are compared and never become part of a selector. What had the focus may be gone.
    if (inside) ([...this.#view.querySelectorAll<HTMLElement>('[data-key]')].find((e) => e.dataset.key === kept) ?? this.#view.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    if (scrolled) this.#view.querySelector('.scroll')!.scrollTop = scrolled;
    if (this.#app === 'thread') { const sc = this.#view.querySelector('.scroll')!; sc.scrollTop = sc.scrollHeight; }
  }
  #home(): HTMLElement {
    const { hud } = this.#s, unread = this.#inbox.unread;
    const app = (k: keyof typeof ICONS): HTMLElement => h('button.app', { type: 'button', 'data-key': k, onclick: () => { cue('select'); if (k === 'map') this.#nav.go('map'); else this.#show(k); } }, h('i', null, icon(ICONS[k]), k === 'messages' && unread > 0 ? h('b.count', null, String(Math.min(99, unread))) : null), h('span', null, NAMES[k]));
    const bars = h('div.barcode', { 'aria-hidden': 'true' }); for (let i = 0; i < 38; i++) bars.append(h('i', { style: `flex:${1 + ((i * 7 + hud.credits) % 3)}` }));
    return h('div.home', null, h('section.idcard', null, h('header', null, h('span', null, '모바일 학생증'), h('span', null, '재학 중')), h('strong', null, '안암 캠퍼스'), h('dl', null, h('div', null, h('dt', null, '이수'), h('dd', null, `${hud.credits} / 130학점`)), h('div', null, h('dt', null, '잔액'), h('dd', null, won(hud.money)))), bars), this.#wall(), h('div.apps', null, ...(Object.keys(ICONS) as (keyof typeof ICONS)[]).map(app)));
  }
  /** The two newest posts, on the first page. */
  #wall(): HTMLElement {
    const { posts, unread } = this.#board, two = posts.slice(0, 2);
    return h('button.wall', { type: 'button', 'data-key': 'board', 'aria-label': NAMES.board, onclick: () => { cue('select'); this.#show('board'); } }, h('span.wall-head', null, h('b', null, NAMES.board), unread ? h('b.count', null, String(unread)) : h('small', null, '실시간')),
      ...(two.length ? two.map((p) => h('span.wall-line', null, h('span', null, p.title), h('small', null, `댓글 ${p.replies.length}`))) : [h('span.wall-line', null, h('span', null, '아직 조용합니다'))]));
  }
  #posts(): HTMLElement {
    const { posts } = this.#board; if (!posts.length) return h('p.empty', null, '아직 글이 없습니다. 거리에서 무슨 일이든 벌이면 누군가 보고 씁니다.');
    return h('div.posts', null, ...posts.map((p, i) => h('button.post', { type: 'button', 'data-key': `b:${p.id}`, onclick: () => { cue('select'); this.#post = p; this.#show('post'); } }, h('b', null, p.title), i < this.#fresh ? h('em', null, '새 글') : null, h('span', null, p.body), h('small', null, `익명 ${p.at}`), h('small.sum', null, `공감 ${p.likes}  댓글 ${p.replies.length}`))));
  }
  #read(): HTMLElement {
    const p = this.#post!;
    return h('article.letter', { role: 'log' }, h('small', null, `익명 ${p.at}`), h('h3', null, p.title), h('p', null, p.body), h('button.plain.agree', { type: 'button', 'data-key': 'like', 'aria-pressed': String(p.liked), onclick: () => { cue('toggle'); this.#board.like(p); this.#paint(false); } }, `공감 ${p.likes}`),
      ...p.replies.map((r) => h('div.reply', null, h('b', null, r.who), h('small', null, r.at), h('p', null, r.text))), p.replies.length ? null : h('p.empty', null, '댓글을 기다리는 중입니다.'));
  }
  #messages(): HTMLElement {
    if (!this.#inbox.threads.length) return h('p.empty', null, '받은 메시지가 없습니다. 활동을 시작하면 여기로 연락이 옵니다.');
    return h('div.threads', null, ...this.#inbox.threads.map((t) => { const last = t.messages[t.messages.length - 1]; return h('button.thread', { type: 'button', 'data-key': `t:${t.from}`, onclick: () => { cue('select'); this.#thread = t; this.#inbox.read(t); this.#show('thread'); } }, h('b', null, t.from), h('small', null, last.at), h('span', null, last.text), t.unread ? h('b.count', { 'aria-label': `안 읽음 ${t.unread}` }, String(t.unread)) : null); }));
  }
  #talk(): HTMLElement { const t = this.#thread!; if (t.unread) this.#inbox.read(t); this.#version = this.#inbox.version; return h('div.talk', { role: 'log' }, ...t.messages.map((m) => h('p', null, h('span', null, m.text), h('small', null, m.at)))); }
  #jobs(): HTMLElement {
    const p = this.#s.entities.get(this.#s.entities.playerId), list = this.#s.hud.markers.map((m) => ({ m, d: p ? Math.hypot(m.position.x - p.position.x, m.position.z - p.position.z) : 0 })).sort((a, b) => Number(b.m.kind === 'objective') - Number(a.m.kind === 'objective') || a.d - b.d);
    if (!list.length) return h('p.empty', null, '지금 열린 활동이 없습니다. 거리를 돌아다니면 새 활동이 표시됩니다.');
    return h('div.jobs', null, ...list.map(({ m, d }) => h('button.job', { type: 'button', 'data-key': `j:${m.id}`, onclick: () => { cue('select'); this.#guide.set({ x: m.position.x, z: m.position.z, label: m.label }); this.#paint(false); } }, h('b.glyph', { 'data-kind': m.kind }, MARKER_KINDS[m.kind].glyph), h('span', null, m.label), h('small', null, distance(d)), h('em', null, this.#guide.target?.label === m.label && Math.hypot(this.#guide.target.x - m.position.x, this.#guide.target.z - m.position.z) < 1 ? '안내 중' : '길 안내'))));
  }
  #photos(): HTMLElement {
    const print = (p: Shot, i: number): HTMLElement => h('figure', null, h<HTMLImageElement>('img', { src: p.url, alt: `${p.place}에서 찍은 사진` }), h('figcaption', null, h('span', null, p.place), h('small', null, p.at)), h('a.plain', { href: p.url, download: `anam-${i + 1}.jpg`, 'data-key': `p:${p.url}` }, '저장'));
    return h('div.photos', null, h('button.main', { type: 'button', 'data-key': 'shoot', onclick: () => { cue('select'); this.#photo.open(); } }, '카메라 켜기'), ...(this.#photo.shots.length ? [...this.#photo.shots].reverse().map(print) : [h('p.empty', null, '찍은 사진이 없습니다. 사진은 창을 닫을 때까지 보관됩니다.')]));
  }
  #radio(): HTMLElement {
    const now = radioState.now, pick = (id: 0 | StationId, name: string, about: string): HTMLElement => h('button.station', { type: 'button', role: 'radio', 'aria-checked': String(id === 0 ? !now.onPhone : now.onPhone && now.station === id), 'data-key': `r:${id}`, onclick: () => { cue('toggle'); radioState.set(id === 0 ? { onPhone: false } : { station: id, onPhone: true }); this.#paint(false); } }, h('i', null), h('b', null, name), h('small', null, about));
    return h('div.radio', { role: 'radiogroup', 'aria-label': '방송국' }, ...radioState.open.map((v) => pick(v.id, v.name, now.onPhone && now.station === v.id && now.song ? `지금 나오는 곡 "${now.song}"` : v.about)), pick(0, '끄기', '차 안에서는 R로 방송국 변경'));
  }
}
