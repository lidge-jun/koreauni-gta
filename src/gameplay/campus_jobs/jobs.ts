import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { campusAnimalsOf } from '../../actors/campus_animals/module.ts';
import { DOG_INTERACT_RADIUS_M } from '../../actors/campus_animals/types.ts';
import { cue } from '../../audio/cues.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { Services } from '../../contracts/loop.ts';
import { directorOf } from '../dynamic_events/module.ts';
import type { Game } from '../game.ts';
import { gapTo, pick } from '../kit.ts';
import type { Interactable, Marker } from '../kit.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import { recoverCharacterStamina } from '../world_interactions/seats.ts';
import {
  ANSWER_S,
  BARISTA_KEY,
  BARISTA_REASON,
  CUSTOMERS,
  DRINKS,
  FOCUS_S,
  FOCUS_STAMINA_PER_S,
  JOB_RADIUS,
  JOB_SPOTS,
  PRESS_FEE,
  PRESS_KEY,
  PRESS_RADIUS_M,
  PRESS_REASON,
  PRESS_SITE_KEY,
  PRESS_SITES,
  SHIFT_LEASH_M,
  SHIFT_ORDERS,
  SHIFT_PAY,
  SHIFT_S,
  START_TEXT,
  STUDY_BONUS,
  STUDY_COOLDOWN_S,
  STUDY_DAY_KEY,
  STUDY_EARLY_S,
  STUDY_KEY,
  STUDY_LEASH_M,
  STUDY_LINES,
  STUDY_REASON,
  STUDY_S,
  STUDY_SETTLE_S,
} from './catalog.ts';
import type { Drink, JobSpot, PressSite } from './catalog.ts';
import type { JobSynth } from './synth.ts';

export interface Order {
  readonly customer: string;
  readonly line: string;
  readonly drink: Drink;
  /** What the keys 1, 2 and 3 make. */
  readonly options: readonly [Drink, Drink, Drink];
}

export interface BaristaRun {
  readonly kind: 'barista';
  readonly spot: JobSpot;
  readonly orders: readonly Order[];
  index: number;
  right: number;
  leftS: number;
  /** Set while the answer to the current order is shown. */
  answer: { readonly picked: number; readonly right: boolean; leftS: number } | null;
}

export interface StudyRun {
  readonly kind: 'study';
  readonly spot: JobSpot;
  readonly line: string;
  readonly from: { readonly x: number; readonly z: number };
  t: number;
}

export type Routine = BaristaRun | StudyRun;
export type CancelReason = 'esc' | 'moved' | 'left' | 'busy';
export type PressMethod = 'interview' | 'photo';

/** The printed article, shown as a front page. */
export interface FrontPage {
  readonly issue: number;
  readonly headline: string;
  readonly site: string;
  readonly method: PressMethod;
  readonly paid: number;
}

export interface JobsSnapshot {
  readonly routine: 'barista' | 'study' | null;
  readonly focusS: number;
  readonly cooldownS: number;
  readonly assignment: string | null;
  /** A mission, a chase or another minigame holds everything back. */
  readonly suspended: boolean;
  readonly counts: { readonly barista: number; readonly study: number; readonly press: number };
}

const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');
const MARKER_SHOW_M = 180;
const STEPS = ['moveForward', 'moveBack', 'moveLeft', 'moveRight', 'jump'] as const;
/** Fills the place of E during a shift, so that nobody nearby starts a conversation. It never reaches the screen. */
const AT_WORK = '음료 제조 중';

const GONE: Readonly<Record<Routine['kind'], Readonly<Record<CancelReason, string>>>> = {
  barista: {
    esc: '이번 근무는 급여가 없습니다.',
    moved: '이번 근무는 급여가 없습니다.',
    left: '자리를 비워 근무가 끝났습니다. 급여는 없습니다.',
    busy: '다른 일이 생겨 근무가 끝났습니다. 급여는 없습니다.',
  },
  study: {
    esc: '책을 덮었습니다. 버프는 끝까지 앉아 있어야 생깁니다.',
    moved: '몸이 먼저 일어났습니다. 가만히 있어야 집중이 됩니다.',
    left: '자리에서 밀려났습니다.',
    busy: '다른 일이 생겨 책을 덮었습니다.',
  },
};

/** Different entries of a list in random order. */
function draw<T>(list: readonly T[], n: number, rng: () => number): T[] {
  const rest = [...list], out: T[] = [];
  while (out.length < n && rest.length > 0) out.push(...rest.splice(Math.min(rest.length - 1, Math.floor(rng() * rest.length)), 1));
  return out;
}

export function makeOrders(rng: () => number): Order[] {
  const customers = draw(CUSTOMERS, SHIFT_ORDERS, rng);
  return draw(DRINKS, SHIFT_ORDERS, rng).map((drink, i) => ({
    customer: customers[i]!,
    line: pick(drink.orders, rng),
    drink,
    options: draw([drink, ...draw(DRINKS.filter((d) => d !== drink), 2, rng)], 3, rng) as [Drink, Drink, Drink],
  }));
}

/**
 * Rules of the three routines. They belong to free play on foot: a mission, a chase, a vehicle or another minigame ends a running shift or
 * study session. Only a mission, a chase and other minigames also hold back the focus buff and the open assignment until they are over.
 */
export class CampusJobs {
  readonly #s: Services;
  readonly #synth: JobSynth;
  readonly #rng: () => number;
  #game: Game | null = null;
  #offGame: (() => void) | null = null;
  #routine: Routine | null = null;
  #focusS = 0;
  #cooldownS = 0;
  #front: FrontPage | null = null;
  #lastSite: PressSite | null = null;
  /** The offer to interview, while E would do it. The HUD holds this very object when the player sees it. */
  #interview: NonNullable<HudState['prompt']> | null = null;

  constructor(s: Services, synth: JobSynth) {
    this.#s = s;
    this.#synth = synth;
    this.#rng = s.random('campus_jobs');
  }

  // ---- state

  get game(): Game | null { return this.#game; }
  get routine(): Readonly<Routine> | null { return this.#routine; }
  get focusS(): number { return this.#focusS; }
  get front(): FrontPage | null { return this.#front; }

  /** The save is the only place that knows the open assignment, so it survives closing the game. */
  get assignment(): PressSite | null {
    return PRESS_SITES[(this.#game?.g.progress[PRESS_SITE_KEY] ?? 0) - 1] ?? null;
  }

  /** Metres to the open assignment. */
  get assignmentM(): number | null {
    const site = this.assignment, game = this.#game;
    return site && game ? gapTo(game.body.me().position, site.at) : null;
  }

  /** Seconds until the next study session. The first one of a game day never waits. */
  get studyWaitS(): number { return this.#studiedToday ? this.#cooldownS : 0; }

  get suspended(): boolean {
    const g = this.#game;
    return !g || g.missions.running !== null || g.opening.running || g.warning.level > 0 || (kuManagerOf(this.#s)?.active ?? null) !== null;
  }

  /** The player is on foot and nothing else has the attention. */
  get free(): boolean {
    const g = this.#game;
    if (!g || this.suspended || g.stopped || g.missions.result !== null || g.perks.busy) return false;
    const me = g.body.me(), npc = npcInteractionsOf(this.#s);
    return me.vehicle === null && me.downedS === 0
      && (directorOf(this.#s)?.current ?? null) === null
      && !(worldInteractionsOf(this.#s)?.seats.sitting ?? false)
      && (npc?.talk.activeSession ?? null) === null && !(npc?.indoor.isKaraokeActive ?? false);
  }

  snapshot(): JobsSnapshot {
    const p = this.#game?.g.progress ?? {};
    return {
      routine: this.#routine?.kind ?? null, focusS: this.#focusS, cooldownS: this.studyWaitS, assignment: this.assignment?.id ?? null, suspended: this.suspended,
      counts: { barista: p[BARISTA_KEY] ?? 0, study: p[STUDY_KEY] ?? 0, press: p[PRESS_KEY] ?? 0 },
    };
  }

  // ---- the running game

  attach(game: Game): void {
    if (this.#game === game) return;
    this.detach();
    this.#game = game;
    // A session just before closing the game still counts.
    if (this.#studiedToday) this.#cooldownS = STUDY_COOLDOWN_S;
    const { sandbox } = game, before = sandbox.offers;
    let on = true;
    const mine = (): { markers: Marker[]; actions: Interactable[] } => {
      if (!on) return before.call(sandbox);
      if (this.#routine) return { markers: [], actions: [this.#during(this.#routine)] };
      const base = before.call(sandbox), own = this.#offers();
      return { markers: [...base.markers, ...own.markers], actions: [...base.actions, ...own.actions] };
    };
    sandbox.offers = mine;
    this.#offGame = () => {
      on = false;
      // Another module may have wrapped the offers since, or put back older ones. Then this link stays and only passes on.
      if (sandbox.offers === mine) sandbox.offers = before;
    };
  }

  detach(): void {
    this.#offGame?.();
    this.#offGame = null;
    this.#game = null;
    this.#routine = null;
    this.#focusS = this.#cooldownS = 0;
    this.#front = this.#interview = null;
  }

  tick(dt: number): void {
    const g = this.#game;
    if (!g || g.stopped) return;
    const { free } = this;
    if (this.#routine && !free) this.cancel('busy');
    this.#cooldownS = Math.max(0, this.#cooldownS - dt);
    if (this.#focusS > 0 && !this.suspended) {
      this.#focusS = Math.max(0, this.#focusS - dt);
      if (g.body.me().vehicle === null) recoverCharacterStamina(g, FOCUS_STAMINA_PER_S * dt);
      if (this.#focusS === 0) g.voice.toast('집중 버프 종료', '이제 다시 평범한 재학생입니다.', 'info', 4);
    }
    const r = this.#routine;
    if (r?.kind === 'barista') this.#work(r, dt);
    else if (r) this.#read(r, dt);

    // Seen last tick and pressed now. Whatever else answers E has put its own prompt there.
    const seen = this.#interview !== null && this.#s.hud.prompt === this.#interview;
    const site = this.#fileable();
    if (site && seen && this.#s.input.pressed('interact')) { this.file('interview'); return; }
    const text = site && !this.#dogNear() ? site.name + ' 현장 인터뷰 (K 포토모드 취재)' : null;
    if (text !== (this.#interview?.text ?? null)) this.#interview = text ? { key: 'E', text } : null;
  }

  /** After every rule has written the HUD: the interview is offered only where nothing else is. */
  resolve(): void {
    const g = this.#game, { hud } = this.#s;
    if (!g || g.stopped) return;
    if (hud.prompt?.text === AT_WORK) hud.prompt = null;
    if (this.#interview && hud.prompt === null) hud.prompt = this.#interview;
  }

  cancel(reason: CancelReason): boolean {
    const r = this.#routine;
    if (!r) return false;
    this.#routine = null;
    this.#game?.voice.toast(r.kind === 'barista' ? '카페 알바 중단' : '집중 공부 중단', GONE[r.kind][reason], 'info', 4);
    cue('back');
    return true;
  }

  // ---- what E offers

  #offers(): { markers: Marker[]; actions: Interactable[] } {
    const markers: Marker[] = [], actions: Interactable[] = [], g = this.#game;
    if (!g || !this.free) return { markers, actions };
    const me = g.body.me().position;
    for (const spot of JOB_SPOTS) {
      const id = 'jobs:' + spot.id;
      if (gapTo(me, spot.at) <= MARKER_SHOW_M) markers.push({ id, kind: 'activity', at: spot.at, label: spot.label });
      actions.push({ id, at: spot.at, radius: JOB_RADIUS, text: () => this.#invite(spot), act: () => { this.start(spot); } });
    }
    const site = this.assignment;
    if (site) markers.push({ id: 'jobs:site', kind: 'activity', at: site.at, label: '취재지 ' + site.name });
    return { markers, actions };
  }

  #invite(spot: JobSpot): string {
    if (spot.kind === 'study' && this.studyWaitS > 0) return Math.ceil(this.studyWaitS) + '초 동안은 다시 집중할 수 없습니다';
    if (spot.kind === 'press' && this.assignment) return '취재 수첩 확인';
    return START_TEXT[spot.kind];
  }

  /** The only thing E does during a routine. */
  #during(r: Routine): Interactable {
    const { x, z } = this.#game!.body.me().position;
    return {
      id: 'jobs:now', at: [x, z], radius: JOB_RADIUS,
      text: () => (r.kind === 'barista' ? AT_WORK : r.t >= STUDY_EARLY_S ? '집중 공부 마치기' : null),
      act: () => { if (r.kind === 'study' && r === this.#routine) this.#finishStudy(r); },
    };
  }

  start(spot: JobSpot): boolean {
    const g = this.#game;
    if (!g || this.#routine || !this.free) return false;
    if (spot.kind === 'press') { this.#assign(); return true; }
    if (spot.kind === 'study') {
      if (this.studyWaitS > 0) return false;
      const { x, z } = g.body.me().position;
      this.#routine = { kind: 'study', spot, line: pick(STUDY_LINES, this.#rng), from: { x, z }, t: 0 };
      this.#synth.page();
    } else {
      this.#routine = { kind: 'barista', spot, orders: makeOrders(this.#rng), index: 0, right: 0, leftS: SHIFT_S, answer: null };
      this.#synth.machine();
    }
    this.#front = null;
    return true;
  }

  // ---- cafe

  /** Keys 1, 2 and 3. */
  choose(n: number): boolean {
    const r = this.#routine, option = r?.kind === 'barista' ? r.orders[r.index]?.options[n - 1] : undefined;
    if (r?.kind !== 'barista' || !option || r.answer || this.#game?.stopped !== false) return false;
    const right = option === r.orders[r.index]!.drink;
    if (right) r.right++;
    r.answer = { picked: n - 1, right, leftS: ANSWER_S };
    if (right) { this.#synth.machine(); this.#synth.dingDong(); } else this.#synth.wrong();
    return true;
  }

  #work(r: BaristaRun, dt: number): void {
    if (gapTo(this.#game!.body.me().position, r.spot.at) > SHIFT_LEASH_M) { this.cancel('left'); return; }
    r.leftS = Math.max(0, r.leftS - dt);
    if (r.answer && (r.answer.leftS -= dt) <= 0) { r.answer = null; r.index++; }
    if (r.index >= r.orders.length || r.leftS === 0) this.#closeShift(r);
  }

  #closeShift(r: BaristaRun): void {
    const g = this.#game!, pay = SHIFT_PAY[r.right] ?? 0;
    this.#routine = null;
    if (pay === 0) {
      g.voice.toast('카페 알바 종료', '세 잔 모두 다시 만들었습니다. 이번 급여는 없습니다.', 'bad', 5);
      cue('miss');
      return;
    }
    this.#count(BARISTA_KEY);
    const paid = this.#pay(pay, BARISTA_REASON);
    g.voice.toast('카페 알바 완료', '주문 ' + r.right + '/' + SHIFT_ORDERS + ' 정확. 급여 ' + won(paid), 'good', 5);
    cue('receipt');
    g.save();
  }

  // ---- study

  get #today(): number { return (this.#game?.g.progress.day ?? 0) + 1; }
  get #studiedToday(): boolean { return this.#game?.g.progress[STUDY_DAY_KEY] === this.#today; }

  #read(r: StudyRun, dt: number): void {
    r.t += dt;
    const { input } = this.#s, me = this.#game!.body.me().position;
    if (r.t > STUDY_SETTLE_S && STEPS.some((a) => input.value(a) > 0.5)) { this.cancel('moved'); return; }
    if (Math.hypot(me.x - r.from.x, me.z - r.from.z) > STUDY_LEASH_M) { this.cancel('left'); return; }
    if (r.t >= STUDY_S) this.#finishStudy(r);
  }

  #finishStudy(r: StudyRun): void {
    if (r !== this.#routine) return;
    const g = this.#game!;
    this.#routine = null;
    this.#focusS = FOCUS_S;
    this.#cooldownS = STUDY_COOLDOWN_S;
    g.g.progress[STUDY_DAY_KEY] = this.#today;
    this.#count(STUDY_KEY);
    const paid = this.#pay(STUDY_BONUS, STUDY_REASON);
    g.voice.toast('시험기간 집중 버프', FOCUS_S + '초 동안 체력이 더 빨리 돌아옵니다. 장학 보너스 ' + won(paid), 'good', 5);
    this.#synth.focus();
    g.save();
  }

  // ---- newspaper

  #assign(): void {
    const g = this.#game!;
    let site = this.assignment;
    if (!site) {
      // Never the same place twice in a row.
      const last = this.#lastSite;
      site = pick(PRESS_SITES.filter((q) => q !== last), this.#rng);
      g.g.progress[PRESS_SITE_KEY] = PRESS_SITES.indexOf(site) + 1;
      g.save();
    }
    g.voice.toast('오늘의 취재지, ' + site.name, '도착하면 E로 인터뷰하거나 K로 사진을 남기세요. 취재비는 ' + won(PRESS_FEE) + '입니다.', 'info', 7);
    this.#synth.page();
  }

  /** The place of the open assignment, when an article can be filed here and now. */
  #fileable(): PressSite | null {
    const site = this.assignment;
    return site && !this.#routine && this.free && this.assignmentM! <= PRESS_RADIUS_M ? site : null;
  }
  get canFile(): boolean { return this.#fileable() !== null; }

  /** Dogs answer E wherever they walk, whatever the prompt says. */
  #dogNear(): boolean {
    const me = this.#game!.body.me().position;
    return campusAnimalsOf(this.#s)?.dogs().some((d) => Math.hypot(d.position.x - me.x, d.position.z - me.z) <= DOG_INTERACT_RADIUS_M) ?? false;
  }

  /** site: where the photo was taken, when photo mode has stopped the game in the meantime. */
  file(method: PressMethod, site = this.#fileable()): boolean {
    const g = this.#game;
    if (!g || !site || site !== this.assignment) return false;
    if (method === 'interview') interactionsOf(this.#s)?.play('talk', site.at[0], site.at[1]);
    g.g.progress[PRESS_SITE_KEY] = 0;
    this.#lastSite = site;
    this.#interview = null;
    const issue = this.#count(PRESS_KEY), paid = this.#pay(PRESS_FEE, PRESS_REASON);
    this.#front = { issue, headline: pick(site.headlines, this.#rng), site: site.name, method, paid };
    this.#synth.typewriter();
    g.save();
    return true;
  }
  /** Asked right before photo mode opens; the answer files the article once it is open. */
  beforePhoto(): (() => void) | null {
    const site = this.#fileable();
    return site ? () => { this.file('photo', site); } : null;
  }

  // ---- bookkeeping

  #count(key: string): number {
    const { progress } = this.#game!.g;
    return (progress[key] = (progress[key] ?? 0) + 1);
  }

  /** What really arrived: a lucky day adds a tenth. */
  #pay(amount: number, reason: string): number {
    const g = this.#game!, before = g.g.money;
    g.pay(amount, reason);
    return g.g.money - before;
  }
}
