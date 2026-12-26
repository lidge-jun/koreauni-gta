import { cue } from '../../audio/cues.ts';
import type { Weather } from '../../contracts/environment.ts';
import type { Services } from '../../contracts/loop.ts';
import { BEST_STREAK_KEY, countOf, DONE_KEY } from '../../gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, recordKey as driftKey, recordOf as driftRecord, starsOf as driftStars, TOTAL_STARS as DRIFT_STAR_TOTAL } from '../../gameplay/anam_drift_zones/catalog.ts';
import { MAX_KMH, MAX_STARS, recordKey, SPEED_TRAPS, starsFor, TOTAL_STARS } from '../../gameplay/anam_speed_traps/catalog.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, countOf as countRides, DONE_KEY as TAXI_KEY, TITLE as TAXI_TITLE, TITLE_RIDES } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT } from '../../gameplay/campus_codex/catalog.ts';
import { COMPLETE_TITLE as TIGER_TITLE, countOf as countTigers, FOUND_KEY as TIGERS_KEY, maskOf as tigerMask, TIGER_TOTAL } from '../../gameplay/campus_hidden_tigers/catalog.ts';
import { BARISTA_KEY, PRESS_KEY, STUDY_KEY } from '../../gameplay/campus_jobs/catalog.ts';
import { countOf as countItems, FOUND_KEY as ITEMS_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, maskOf as itemMask } from '../../gameplay/campus_lost_and_found/catalog.ts';
import { countSolved, QUESTION_COUNT, readMask as solvedMask, SOLVED_KEY } from '../../gameplay/campus_quiz/catalog.ts';
import { COURSES, recordKey as runKey, recordOf, STAR_WON, starsOf } from '../../gameplay/campus_running_club/catalog.ts';
import { RIDES_KEY, ridesOf } from '../../gameplay/campus_shuttle_travel/catalog.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../gameplay/photo_challenge/catalog.ts';
import { photoChallengeOf } from '../../gameplay/photo_challenge/module.ts';
import { BADGE_TOTAL } from '../../gameplay/tiger_badges/catalog.ts';
import { countTasted, STALL_COUNT, TASTED_KEY, tastedMask } from '../../places/anam_food_stalls/sites.ts';
import { BOARD_COUNT, countRead, READ_KEY, readMask } from '../../places/campus_boards/sites.ts';
import { countTipped, SITE_COUNT as STAGE_COUNT, TIPPED_KEY, tippedMask } from '../../places/campus_busking/sites.ts';
import { countFed, FED_KEY, fedMask, SHELTER_COUNT } from '../../places/campus_cat_shelters/sites.ts';
import { BOOTH_COUNT, countVisited, VISITED_KEY, visitedMask } from '../../places/campus_club_fair/sites.ts';
import { CHEER_KEY } from '../../places/campus_festival/cheer.ts';
import { countRead as countPanels, READ_KEY as HISTORY_KEY, readMask as historyMask, SITE_COUNT as PANEL_COUNT } from '../../places/campus_history_walk/sites.ts';
import { countSeen, SEEN_KEY, seenMask, VIEW_COUNT } from '../../places/campus_viewpoints/sites.ts';
import { Cell, h } from '../dom.ts';
import { clock } from '../format.ts';

export const CAMPUS_TIMES: readonly { readonly label: string; readonly minutes: number }[] = [
  { label: '아침', minutes: 8 * 60 + 30 },
  { label: '정오', minutes: 12 * 60 + 30 },
  { label: '노을', minutes: 17 * 60 + 45 },
  { label: '야경', minutes: 21 * 60 + 30 },
];

export const CAMPUS_WEATHERS: readonly { readonly id: Weather; readonly label: string }[] = [
  { id: 'clear', label: '맑음' },
  { id: 'cloudy', label: '흐림' },
  { id: 'rain', label: '비' },
];

export const CAMPUS_LOCK_NOTICE = '진행 중인 미션·추격이 끝나면 바꿀 수 있습니다.';
export const WEATHER_TRANSITION_S = 1.5;
/** How often an open tab counts the progress again. */
export const PROGRESS_INTERVAL_S = 0.5;
/** A time button stays marked for this many game minutes around its time. */
const TIME_MARK_MIN = 15;

/** SaveV1.progress key of the night food stalls in 안암. Bit n is set once the food of stall n has been tasted. */
export const STALLS_KEY = TASTED_KEY;
export { STALL_COUNT };
/** Every speed camera keeps its best speed (tenths of a km/h) under SaveV1.progress['speedtrap.<id>']. */
export const SPEEDTRAP_KEY_RE = /^speedtrap\./;
export const SPEEDTRAP_STARS = MAX_STARS;
export const SPEEDTRAP_STAR_TOTAL = TOTAL_STARS;
/** The running club pays for zero to three stars on every course. */
export const RUNCLUB_STAR_TOTAL = COURSES.length * (STAR_WON.length - 1);

type Saved = Readonly<Record<string, number>>;

export interface CampusProgress {
  readonly codex: { readonly connected: boolean; readonly count: number; readonly total: number; readonly title: string | null };
  readonly photos: { readonly count: number; readonly total: number };
  /** nearestZone names the area only. The position stays inside tiger_badges, so there is still something to search for. */
  readonly badges: { readonly count: number; readonly total: number; readonly nearestZone: string | null };
  readonly records: { readonly barista: number; readonly study: number; readonly press: number; readonly cheer: number };
}

export interface CampusActivities {
  readonly boards: { readonly count: number; readonly total: number };
  readonly stalls: { readonly count: number; readonly total: number };
  readonly speed: { readonly stars: number; readonly total: number };
}

export interface CampusOutings {
  readonly shuttle: { readonly rides: number };
  readonly views: { readonly count: number; readonly total: number };
  readonly quiz: { readonly count: number; readonly total: number };
}

export interface CampusFair {
  readonly booths: { readonly count: number; readonly total: number };
}

export interface CampusRunClub {
  readonly runs: { readonly stars: number; readonly total: number };
}

export interface CampusCulture {
  readonly history: { readonly count: number; readonly total: number };
  readonly busking: { readonly count: number; readonly total: number };
  readonly cats: { readonly count: number; readonly total: number };
  /** Finished deliveries, and most of them in a row without a failed one. */
  readonly delivery: { readonly done: number; readonly bestStreak: number };
}

export interface CampusTrophies {
  /** Golden statues found. How many are left says nothing about where they stand. */
  readonly tigers: { readonly count: number; readonly total: number; readonly title: string | null };
  readonly drift: { readonly stars: number; readonly total: number; readonly title: string | null };
}

export interface CampusServices {
  /** Lost things brought back. What is still missing and where it lies is left to the posts on 에브리타임. */
  readonly lostFound: { readonly count: number; readonly total: number; readonly title: string | null };
  /** Passengers who arrived, and most of them in a row without a failed ride. */
  readonly taxi: { readonly done: number; readonly bestStreak: number; readonly title: string | null };
}

const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Boards, food stalls and speed cameras. All of it is in the saved game, so it does not matter whether their modules are there. */
export function campusActivities(saved: Saved): CampusActivities {
  let stars = 0;
  for (const trap of SPEED_TRAPS) {
    const v = saved[recordKey(trap.id)];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      stars += starsFor(trap, Math.min(MAX_KMH * 10, Math.round(v)));
    }
  }
  return {
    boards: { count: countRead(readMask(saved[READ_KEY])), total: BOARD_COUNT },
    stalls: { count: countTasted(tastedMask(saved[STALLS_KEY])), total: STALL_COUNT },
    speed: { stars: Math.min(stars, SPEEDTRAP_STAR_TOTAL), total: SPEEDTRAP_STAR_TOTAL },
  };
}

/** Shuttle rides, viewpoints and quiz questions, read from the saved game in the same way. */
export function campusOutings(saved: Saved): CampusOutings {
  return {
    shuttle: { rides: ridesOf(saved[RIDES_KEY]) },
    views: { count: countSeen(seenMask(saved[SEEN_KEY])), total: VIEW_COUNT },
    quiz: { count: countSolved(solvedMask(saved[SOLVED_KEY])), total: QUESTION_COUNT },
  };
}

/** Tents of the club fair that have been visited, read from the saved game in the same way. */
export function campusFair(saved: Saved): CampusFair {
  return { booths: { count: countVisited(visitedMask(saved[VISITED_KEY])), total: BOOTH_COUNT } };
}

/** Stars of the running club for the best time on every course, read from the saved game in the same way. */
export function campusRunClub(saved: Saved): CampusRunClub {
  let stars = 0;
  for (const c of COURSES) stars += starsOf(c, recordOf(saved[runKey(c.id)]));
  return { runs: { stars, total: RUNCLUB_STAR_TOTAL } };
}

/** A counter of the deliveries. A number too large to have been counted one by one is damaged and counts as nothing. */
const tally = (v: unknown): number => {
  const n = countOf(v);
  return Number.isSafeInteger(n) ? n : 0;
};

/** History panels read, buskers cheered, cat shelters cared for and food delivered, read from the saved game in the same way. */
export function campusCulture(saved: Saved): CampusCulture {
  return {
    history: { count: countPanels(historyMask(saved[HISTORY_KEY])), total: PANEL_COUNT },
    busking: { count: countTipped(tippedMask(saved[TIPPED_KEY])), total: STAGE_COUNT },
    cats: { count: countFed(fedMask(saved[FED_KEY])), total: SHELTER_COUNT },
    delivery: { done: tally(saved[DONE_KEY]), bestStreak: tally(saved[BEST_STREAK_KEY]) },
  };
}

/** Golden tiger statues and the stars of the drift zones, read from the saved game in the same way. Each gives its title once nothing is left to win. */
export function campusTrophies(saved: Saved): CampusTrophies {
  const count = countTigers(tigerMask(saved[TIGERS_KEY]));
  let stars = 0;
  for (const zone of DRIFT_ZONES) stars += driftStars(zone, driftRecord(saved[driftKey(zone.id)]));
  return {
    tigers: { count, total: TIGER_TOTAL, title: count === TIGER_TOTAL ? TIGER_TITLE : null },
    drift: { stars, total: DRIFT_STAR_TOTAL, title: stars === DRIFT_STAR_TOTAL ? DRIFT_TITLE : null },
  };
}

/** A counter of the call taxi. The game writes whole numbers up to a limit, so a value that its own count would change is damaged and counts as nothing. */
const rides = (v: unknown): number => {
  const n = countRides(v);
  return n === v ? n : 0;
};

/** Lost things brought back and rides of the call taxi, read from the saved game in the same way. Each gives its title once it is earned. */
export function campusServices(saved: Saved): CampusServices {
  const count = countItems(itemMask(saved[ITEMS_KEY]));
  const done = rides(saved[TAXI_KEY]);
  return {
    lostFound: { count, total: ITEM_TOTAL, title: count === ITEM_TOTAL ? LOST_FOUND_TITLE : null },
    taxi: { done, bestStreak: rides(saved[TAXI_STREAK_KEY]), title: done >= TITLE_RIDES ? TAXI_TITLE : null },
  };
}

/** The dashboard only looks at other modules. One that is missing or cannot answer counts as nothing, and the tab stays usable. */
const look = <T>(read: () => T, otherwise: T): T => {
  try { return read(); } catch { return otherwise; }
};

/** Time, weather and progress behind the '캠퍼스' tab. It works without a page. */
export class CampusHub {
  readonly #s: Services;
  /** Speed of time before the player stopped it. Null while time is not held. */
  #heldScale: number | null = null;

  constructor(s: Services) {
    this.#s = s;
  }

  get clockMinutes(): number { return this.#s.environment.clockMinutes; }
  get weather(): Weather { return this.#s.environment.weather; }
  get frozen(): boolean { return this.#heldScale !== null; }

  /** Missions, timed activities and pursuits set the clock and the sky themselves. */
  get locked(): boolean {
    const { hud } = this.#s;
    return hud.timer !== null || hud.warning > 0 || hud.objective !== null;
  }

  setTime(minutes: number): boolean {
    if (this.locked) return false;
    this.#s.environment.setClock(minutes);
    return true;
  }

  setWeather(w: Weather): boolean {
    if (this.locked) return false;
    this.#s.environment.setWeather(w, WEATHER_TRANSITION_S);
    return true;
  }

  /** Returns whether time is held afterwards. */
  setFrozen(on: boolean): boolean {
    if (this.locked || on === this.frozen) return this.frozen;
    const { environment } = this.#s;
    if (!on) this.#release();
    // Somebody else has already stopped the clock, so there is no speed to come back to.
    else if (environment.timeScale !== 0) {
      this.#heldScale = environment.timeScale;
      environment.timeScale = 0;
    }
    return this.frozen;
  }

  /** An activity that sets the speed of time takes it over and leaves its own value behind. */
  tick(): void {
    if (this.#heldScale !== null && this.#s.environment.timeScale !== 0) this.#heldScale = null;
  }

  /** Counters of the saved game, empty when there is none. Reading it parses all of it, so the tab hands one answer around. */
  saved(): Saved {
    return look<Saved>(() => {
      const r = this.#s.save.read();
      return r.status === 'ok' ? r.save.progress : {};
    }, {});
  }

  progress(saved = this.saved()): CampusProgress {
    const page = typeof window === 'undefined' ? undefined : window;
    const codex = look(() => page?.__campusCodex?.snapshot() ?? null, null);
    const photos = look(() => photoChallengeOf(this.#s)?.snapshot() ?? null, null);
    const badges = look(() => {
      const api = page?.__tigerBadges;
      return api ? { count: whole(api.count), total: whole(api.total), nearestZone: api.nearest()?.zone ?? null } : null;
    }, null);
    return {
      codex: { connected: codex !== null, count: whole(codex?.count), total: whole(codex?.total) || CODEX_COUNT, title: codex?.title ?? null },
      photos: photos
        ? { count: whole(photos.collectedCount), total: whole(photos.totalCount) || ANAM_12_LANDMARKS.length }
        : { count: ANAM_12_LANDMARKS.filter((l) => whole(saved[photoStampKey(l.id)]) > 0).length, total: ANAM_12_LANDMARKS.length },
      badges: badges ?? { count: 0, total: BADGE_TOTAL, nearestZone: null },
      records: { barista: whole(saved[BARISTA_KEY]), study: whole(saved[STUDY_KEY]), press: whole(saved[PRESS_KEY]), cheer: whole(saved[CHEER_KEY]) },
    };
  }

  reset(): void { this.#release(); }
  dispose(): void { this.#release(); }

  #release(): void {
    const scale = this.#heldScale;
    this.#heldScale = null;
    if (scale !== null && this.#s.environment.timeScale === 0) this.#s.environment.timeScale = scale;
  }
}

/** Name, count and bar of one collection. */
class Meter {
  readonly root: HTMLElement;
  readonly #count = new Cell(h('span.pa-campus-count', null));
  readonly #fill = h('i', null);
  readonly #track: HTMLElement;
  #drawn = '';

  constructor(name: string, ...below: HTMLElement[]) {
    this.#track = h('div.pa-campus-track', { role: 'progressbar', 'aria-label': name, 'aria-valuemin': 0 }, this.#fill);
    this.root = h('div.pa-campus-row', null, h('div.pa-campus-line', null, h('h4', null, name), this.#count.el), this.#track, ...below);
  }

  set(count: number, total: number): void {
    const text = count + ' / ' + total;
    if (text === this.#drawn) return;
    this.#drawn = text;
    this.#count.text(text);
    this.#track.setAttribute('aria-valuemax', String(total));
    this.#track.setAttribute('aria-valuenow', String(count));
    this.#fill.style.transform = 'scaleX(' + (total > 0 ? Math.min(1, count / total) : 0) + ')';
  }
}

/** Page of the '캠퍼스' tab. Built once and then only updated, so the keyboard focus stays on the button that was pressed. */
export class CampusPanel {
  readonly root: HTMLElement;
  readonly #hub: CampusHub;
  readonly #clock = new Cell(h('strong.pa-campus-clock', null));
  readonly #sky = new Cell(h('span.pa-campus-sky', null));
  readonly #notice = h('p.pa-campus-notice', { role: 'status' });
  readonly #times: readonly { minutes: number; button: HTMLButtonElement }[];
  readonly #weathers: readonly { id: Weather; button: HTMLButtonElement }[];
  readonly #freeze: HTMLButtonElement;
  readonly #rank = new Cell(h('span', null));
  readonly #openCodex: HTMLButtonElement;
  readonly #hint = new Cell(h('p.pa-campus-note', null));
  readonly #codex: Meter;
  readonly #photos = new Meter('안암 12경');
  readonly #badges: Meter;
  readonly #lostFound = new Cell(h('span.pa-campus-count', null));
  readonly #lostFoundTitle = new Cell(h('p.pa-campus-note', null));
  readonly #taxi = new Cell(h('span.pa-campus-count', null));
  readonly #taxiTitle = new Cell(h('p.pa-campus-note', null));
  readonly #tigers = new Cell(h('span.pa-campus-count', null));
  readonly #tigerTitle = new Cell(h('p.pa-campus-note', null));
  readonly #drift = new Cell(h('span.pa-campus-count', null));
  readonly #driftTitle = new Cell(h('p.pa-campus-note', null));
  readonly #history = new Cell(h('span.pa-campus-count', null));
  readonly #busking = new Cell(h('span.pa-campus-count', null));
  readonly #cats = new Cell(h('span.pa-campus-count', null));
  readonly #delivery = new Cell(h('span.pa-campus-count', null));
  readonly #runs = new Cell(h('span.pa-campus-count', null));
  readonly #booths = new Cell(h('span.pa-campus-count', null));
  readonly #boards = new Cell(h('span.pa-campus-count', null));
  readonly #stalls = new Cell(h('span.pa-campus-count', null));
  readonly #speed = new Cell(h('span.pa-campus-count', null));
  readonly #shuttle = new Cell(h('span.pa-campus-count', null));
  readonly #views = new Cell(h('span.pa-campus-count', null));
  readonly #quiz = new Cell(h('span.pa-campus-count', null));
  readonly #records = new Cell(h('p.pa-campus-note', null));
  #controls = '';
  #countLeftS = 0;

  constructor(hub: CampusHub, openCodex: () => void) {
    this.#hub = hub;
    const button = (cls: string, onclick: () => void, ...children: (Node | string)[]): HTMLButtonElement =>
      h<HTMLButtonElement>(cls, { type: 'button', onclick }, ...children);
    /** Answers at once, without waiting for the next frame. */
    const change = (f: () => void) => (): void => { cue('toggle'); f(); this.#drawControls(); };

    this.#times = CAMPUS_TIMES.map(({ label, minutes }) => ({
      minutes, button: button('button.pa-campus-pick', change(() => { hub.setTime(minutes); }), h('span', null, label), h('small', null, clock(minutes))),
    }));
    this.#weathers = CAMPUS_WEATHERS.map(({ id, label }) => ({ id, button: button('button.pa-campus-pick', change(() => { hub.setWeather(id); }), h('span', null, label)) }));
    this.#freeze = button('button.pa-campus-switch', change(() => { hub.setFrozen(!hub.frozen); }), h('i', { 'aria-hidden': 'true' }), '시간 고정');
    this.#freeze.setAttribute('role', 'switch');
    this.#openCodex = button('button.pa-campus-open', openCodex, '도감 열기');
    this.#codex = new Meter('고대 생활 도감', h('div.pa-campus-line', null, this.#rank.el, this.#openCodex));
    this.#badges = new Meter('숨은 호랑이 배지', this.#hint.el);
    /** Name and count on one line, without a bar. */
    const line = (name: string, count: Cell): HTMLElement => h('div.pa-campus-line', null, h('h4', null, name), count.el);

    this.root = h('div.pa-campus', null,
      h('section', { 'aria-label': '시간과 날씨' },
        h('div.pa-campus-now', null, this.#clock.el, this.#sky.el, this.#freeze),
        this.#notice,
        h('div.pa-campus-picks', { role: 'group', 'aria-label': '시간대' }, ...this.#times.map((t) => t.button)),
        h('div.pa-campus-picks', { role: 'group', 'aria-label': '날씨' }, ...this.#weathers.map((t) => t.button))),
      h('section', { 'aria-label': '고대 생활 현황' },
        h('h3', null, '고대 생활 현황'),
        this.#codex.root, this.#photos.root, this.#badges.root,
        h('div.pa-campus-row', null, line('분실물 찾기', this.#lostFound), this.#lostFoundTitle.el, line('안암 콜택시', this.#taxi), this.#taxiTitle.el),
        h('div.pa-campus-row', null, line('황금 호랑이 상', this.#tigers), this.#tigerTitle.el, line('안암 드리프트 존', this.#drift), this.#driftTitle.el),
        h('div.pa-campus-row', null, line('고대 120년 역사 산책', this.#history), line('어쿠스틱 버스킹 응원', this.#busking), line('고양이 급식소 돌봄', this.#cats), line('안암 배달 알바', this.#delivery)),
        h('div.pa-campus-row', null, line('러닝 크루 타임어택', this.#runs), line('동아리 박람회', this.#booths), line('고대 게시판 열람', this.#boards), line('안암 야식 포차', this.#stalls), line('스피드 단속', this.#speed),
          line('고대 순환 셔틀', this.#shuttle), line('캠퍼스 전망대', this.#views), line('고대 상식 퀴즈', this.#quiz)),
        h('div.pa-campus-row', null, h('h4', null, '캠퍼스 활동 기록'), this.#records.el)));
  }

  /** Everything, for the moment the tab is shown. */
  refresh(): void {
    this.#drawControls();
    this.#drawProgress();
  }

  frame(dt: number): void {
    this.#drawControls();
    this.#countLeftS -= dt;
    if (this.#countLeftS <= 0) this.#drawProgress();
  }

  #drawControls(): void {
    const { clockMinutes, weather, locked, frozen } = this.#hub;
    const at = Math.floor(clockMinutes);
    const key = [at, weather, locked, frozen].join();
    if (key === this.#controls) return;
    this.#controls = key;
    this.#clock.text(clock(at));
    this.#sky.text(CAMPUS_WEATHERS.find((w) => w.id === weather)?.label ?? '');
    this.#notice.textContent = locked ? CAMPUS_LOCK_NOTICE : '';
    for (const { minutes, button } of this.#times) {
      button.disabled = locked;
      button.setAttribute('aria-pressed', String(Math.abs(at - minutes) < TIME_MARK_MIN));
    }
    for (const { id, button } of this.#weathers) {
      button.disabled = locked;
      button.setAttribute('aria-pressed', String(id === weather));
    }
    this.#freeze.disabled = locked;
    this.#freeze.setAttribute('aria-checked', String(frozen));
  }

  #drawProgress(): void {
    this.#countLeftS = PROGRESS_INTERVAL_S;
    const saved = this.#hub.saved();
    const { codex, photos, badges, records } = this.#hub.progress(saved);
    const { boards, stalls, speed } = campusActivities(saved);
    const { shuttle, views, quiz } = campusOutings(saved);
    const { booths } = campusFair(saved);
    const { runs } = campusRunClub(saved);
    const { history, busking, cats, delivery } = campusCulture(saved);
    const { tigers, drift } = campusTrophies(saved);
    const { lostFound, taxi } = campusServices(saved);
    this.#codex.set(codex.count, codex.total);
    this.#rank.text(codex.title ? '칭호 ' + codex.title : '칭호 없음');
    this.#openCodex.disabled = !codex.connected;
    this.#photos.set(photos.count, photos.total);
    this.#badges.set(badges.count, badges.total);
    this.#hint.text(badges.nearestZone ? '가까운 배지: ' + badges.nearestZone + ' 방면' : badges.count >= badges.total ? '배지를 모두 찾았습니다' : '');
    this.#lostFound.text(lostFound.count + ' / ' + lostFound.total);
    this.#lostFoundTitle.text(lostFound.title ? '칭호 ' + lostFound.title : '');
    this.#taxi.text(taxi.done + '건 · 최고 ' + taxi.bestStreak + '연속');
    this.#taxiTitle.text(taxi.title ? '칭호 ' + taxi.title : '');
    this.#tigers.text(tigers.count + ' / ' + tigers.total);
    this.#tigerTitle.text(tigers.title ? '칭호 ' + tigers.title : '');
    this.#drift.text(drift.stars + ' / ' + drift.total + '★');
    this.#driftTitle.text(drift.title ? '칭호 ' + drift.title : '');
    this.#history.text(history.count + ' / ' + history.total);
    this.#busking.text(busking.count + ' / ' + busking.total);
    this.#cats.text(cats.count + ' / ' + cats.total);
    this.#delivery.text(delivery.done + '건 · 최고 ' + delivery.bestStreak + '연속');
    this.#runs.text(runs.stars + ' / ' + runs.total + '★');
    this.#booths.text(booths.count + ' / ' + booths.total);
    this.#boards.text(boards.count + ' / ' + boards.total);
    this.#stalls.text(stalls.count + ' / ' + stalls.total);
    this.#speed.text(speed.stars + ' / ' + speed.total + '★');
    this.#shuttle.text(shuttle.rides + '회');
    this.#views.text(views.count + ' / ' + views.total);
    this.#quiz.text(quiz.count + ' / ' + quiz.total);
    this.#records.text('바리스타 ' + records.barista + '회 · 공부 ' + records.study + '회 · 학보사 ' + records.press + '회 · 응원 ' + records.cheer + '회');
  }
}
