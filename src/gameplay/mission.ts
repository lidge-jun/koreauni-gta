import type { HudState } from '../contracts/hud.ts';
import type { GameEvents } from '../contracts/events.ts';
import type { Mission } from './script/format.ts';
import { claimCredits, isUnlocked, payout, streakFactor } from './economy.ts';
import type { ActivityDef } from './content.ts';
import { emptyStage, gapTo, pick } from './kit.ts';
import type { Activity, ActivityKind, Interactable, Kit, Marker, Outcome, Run, Stage } from './kit.ts';

type Result = NonNullable<HudState['result']>;
export interface Ended { id: string; medal: Result['medal']; score: number | null; reason: string | null }
interface Active { run: Run & { t: number }; activity: Activity; onEnd: ((e: Ended) => void) | null }
/** A story part that starts by itself leaves the player alone for a while after a failure. */
const AUTO_AGAIN_S = 90;
const RESULT_S = 9, START_RADIUS = 3, SIDE_RANGE = 320;
const isAuto = (d: ActivityDef): boolean => (d.params.mission as Mission | undefined)?.auto === true;
const missionOf = (d: ActivityDef): Mission | undefined => d.params.mission as Mission | undefined;
const beats = (def: ActivityDef, a: number, b: number): boolean => (def.better === 'low' ? a < b : a > b);
export const isGold = (def: ActivityDef, score: number): boolean => (def.better === 'low' ? score <= def.gold : score >= def.gold);
export const showScore = (def: ActivityDef, score: number): string => `${def.unit === '초' ? score.toFixed(1) : Math.round(score)}${def.unit}`;
const DIRS = ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'] as const;
/** Human-readable compass direction and rounded distance to a map spot. */
export function guideTo(from: { x: number; z: number }, to: readonly [number, number]): string {
  const dx = to[0] - from.x, dz = to[1] - from.z, d = Math.hypot(dx, dz);
  if (d < 15) return '바로 앞';
  const angle = Math.atan2(dx, -dz), idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return `${DIRS[idx]} ${Math.max(10, Math.round(d / 10) * 10)}m`;
}
/** Bonus allowance awarded once when every story mission in a chapter is cleared. */
export const chapterClearBonus = (chapter: string): { key: string; bonus: number; label: string } => {
  const num = Number(/^(\d+)학기/.exec(chapter)?.[1] ?? 0);
  return { key: num > 0 ? `chapter.clear.${num}` : `chapter.clear.${chapter}`, bonus: num > 0 ? 5000 + num * 1000 : 6000, label: num > 0 ? `${num}학기 완주!` : '챕터 완주!' };
};

/** Offers, starts, repeats, ends and pays activities. One runs at a time. */
export class Missions {
  private readonly kit: Kit;
  private readonly kinds: Readonly<Record<string, ActivityKind>>;
  private active: Active | null = null;
  private again: { def: ActivityDef; onEnd: Active['onEnd']; story: boolean; memory: Run['memory'] } | null = null;
  private autoS = 0; private readonly rests = new Map<string, number>();
  private restart = false;
  private resultS = 0;
  result: Result | null = null;
  constructor(kit: Kit, kinds: Readonly<Record<string, ActivityKind>>) { this.kit = kit; this.kinds = kinds; }

  get stage(): Stage | null { return this.active?.run.stage ?? null; }
  get view(): Activity['view'] { return this.active?.activity.view ?? null; }
  get running(): string | null { return this.active?.run.def.id ?? null; }
  get canRetry(): boolean { return this.again !== null && this.active === null; }
  def(id: string): ActivityDef { const d = this.all.find((a) => a.id === id); if (!d) throw new Error(`unknown activity '${id}'`); return d; }
  private get all(): readonly ActivityDef[] { return this.cached ??= [...this.kit.content.activities, ...this.kit.content.missions]; }
  private cached: readonly ActivityDef[] | null = null;
  state(id: string) { return (this.kit.g.missions[id] ??= { state: 'locked', step: 0, best: null }); }

  /** Why an activity cannot start now, or null. */
  closed(d: ActivityDef): string | null {
    if (!this.unlocked(d)) return `${d.unlock}학점에 열립니다 (지금 ${this.kit.g.credits})`;
    const env = this.kit.s.environment;
    if (d.weather && env.weather !== d.weather) return d.weather === 'rain' ? '폭우가 오는 날에만 열립니다' : '맑은 날에만 열립니다';
    if (d.night && env.night < 0.4) return '밤에만 열립니다';
    return this.kinds[d.kind].blocked?.(this.kit, d) ?? null;
  }
  /** Credits open activities; a graduate may go anywhere. */
  private unlocked(d: ActivityDef): boolean { return isUnlocked(d.unlock, this.kit.g.credits) || this.kit.has('flag.graduated'); }
  refreshLocks(announce: boolean): void {
    const fresh: string[] = [];
    for (const d of this.all) {
      const m = this.state(d.id);
      if (m.state !== 'locked' || !this.unlocked(d)) continue;
      m.state = 'open';
      if (d.unlock > 0) fresh.push(d.title);
      this.kit.s.events.emit('mission.changed', { id: d.id, state: 'offered', step: 0 });
    }
    if (announce && fresh.length) this.kit.voice.toast(`새 활동 ${fresh.length}개`, fresh.length > 3 ? `${fresh.slice(0, 3).join(', ')} 외` : fresh.join(', '), 'good', 7);
  }
  offers(): { markers: Marker[]; actions: Interactable[] } {
    const markers: Marker[] = [], actions: Interactable[] = [], p = this.kit.body.me().position;
    for (const d of this.all) {
      // Shops and tigers have many start points; the town offers them one by one.
      if (d.kind === 'shop' || d.kind === 'tiger' || isAuto(d) || (d.id.startsWith('side.') && gapTo(p, d.at) > SIDE_RANGE) || this.closed(d) !== null) continue;
      markers.push({ id: d.id, kind: 'activity', at: d.at, label: d.title });
      actions.push({ id: d.id, at: d.at, radius: START_RADIUS, text: () => d.offer, act: () => { this.begin(d); } });
    }
    return { markers, actions };
  }

  begin(d: ActivityDef, o: { story?: boolean; retry?: boolean; memory?: Run['memory']; onEnd?: ((e: Ended) => void) | null } = {}): void {
    if (this.active) throw new Error(`${d.id} cannot start while ${this.active.run.def.id} runs`);
    this.sweep(); this.result = null; this.again = null; this.restart = false;
    const run: Active['run'] = { kit: this.kit, def: d, stage: emptyStage(), owner: `run:${d.id}`, t: 0, extraS: 0, retry: o.retry ?? false, story: o.story ?? false, vehicles: [], memory: o.memory ?? {}, kinds: this.kinds };
    this.kit.cast.clear(run.owner);
    this.kit.body.unfreeze(); this.kit.body.wind = { x: 0, z: 0 }; this.kit.body.limit = Infinity;
    // Scripted retries with a saved checkpoint restore their checkpoint pose inside Script; avoid a redundant jump to start.
    if (run.retry && !run.memory.script) this.kit.body.place(d.at[0], d.at[1], d.yaw);
    const m = this.state(d.id);
    m.state = 'active'; m.step = 0;
    const activity = this.kinds[d.kind].create(run);
    this.active = { run, activity, onEnd: o.onEnd ?? null };
    // The introduction is for the first time only; a retry goes straight back to the action.
    this.kit.voice.say(run.retry ? [pick(d.lines.start, this.kit.rng)] : d.lines.start, true);
    this.kit.s.events.emit('mission.changed', { id: d.id, state: 'active', step: 0 });
  }
  tick(dt: number): void {
    if (this.restart && this.again) {
      const { def, onEnd, story, memory } = this.again;
      this.kit.body.unfreeze(); this.kit.body.wind = { x: 0, z: 0 }; this.kit.body.limit = Infinity;
      for (const id of this.leftovers.splice(0)) this.kit.body.removeVehicle(id);
      this.begin(def, { retry: true, onEnd, story, memory });
    }
    if (this.result) { this.resultS -= dt; if (this.resultS <= 0) this.dismiss(); }
    const a = this.active;
    if (!a) { this.autoStart(dt); return; }
    a.run.t += dt;
    const { def, stage } = a.run;
    let out = a.activity.tick(dt);
    if (!out && def.limitS > 0) {
      const left = def.limitS + a.run.extraS - a.run.t;
      stage.timer = { label: def.title, remainingS: Math.max(0, left), warnBelowS: def.warnBelowS };
      if (left <= 0) out = a.activity.timeUp ? a.activity.timeUp() : { ok: false, reason: 'time' };
    }
    if (out) this.finish(out);
  }
  /** The next part of the story comes by itself: at once, after a pause, or when the player walks by. */
  private autoStart(dt: number): void {
    if (!this.free || this.result || this.kit.voice.busy) { this.autoS = 0; return; }
    const p = this.kit.body.me().position, d = this.all.find((x) => { const m = x.params.mission as Mission | undefined; return m?.auto === true && (this.rests.get(x.id) ?? 0) <= this.kit.timeS && (m.at === undefined || gapTo(p, x.at) < (m.radius ?? 12)) && this.closed(x) === null; });
    if (!d) { this.autoS = 0; return; }
    if ((this.autoS += dt) >= ((d.params.mission as Mission).delay ?? 2)) { this.autoS = 0; this.begin(d); }
  }
  /** False during the opening, a chase or a knock-out: the story waits. */ free = false;
  resolve(dt: number): void { this.active?.activity.resolve?.(dt); }
  collided(e: Readonly<GameEvents['vehicle.collided']>): void { this.active?.activity.collided?.(e); }
  /** Knocked out, caught or left behind. */
  abort(reason: string): void { if (this.active) this.finish({ ok: false, reason }); }
  /** Vehicles of finished activities go away, except the one the player is using. */
  private sweep(): void { for (const id of this.leftovers.splice(0)) if (this.kit.body.me().vehicle !== id) this.kit.body.removeVehicle(id); }
  dismiss(): void { this.result = null; this.again = null; this.sweep(); }
  /** The player closed the slip. */ closeResult(): void { if (this.result) this.dismiss(); }
  requestRetry(): void { if (this.canRetry) this.restart = true; }
  private readonly leftovers: Active['run']['vehicles'] = [];

  private finish(out: Outcome): void {
    const a = this.active!, { def } = a.run, { kit } = this, m = this.state(def.id);
    a.activity.dispose?.();
    Object.assign(a.run.stage, emptyStage());
    kit.cast.clear(a.run.owner);
    kit.body.unfreeze(); kit.body.wind = { x: 0, z: 0 }; kit.body.limit = Infinity;
    this.active = null;
    this.leftovers.push(...a.run.vehicles);
    let ended: Ended;
    if (out.ok) {
      const first = m.best === null, gold = isGold(def, out.score), goldKey = `gold.${def.id}`, firstGold = gold && !kit.has(goldKey), written = def.kind === 'script';
      const record = !first && beats(def, out.score, m.best!), old = m.best;
      const streakKey = `streak.${def.id}`, repeats = kit.g.progress[streakKey] ?? 0;
      for (const k of Object.keys(kit.g.progress)) if (k.startsWith('streak.')) delete kit.g.progress[k];
      kit.g.progress[streakKey] = repeats + 1;
      const money = payout(def.money, repeats, (out.bonus ?? 0) + (written && gold ? def.money / 2 : 0)), claim = claimCredits(first && def.credits > 0, firstGold && !written, def.credits);
      m.state = 'done'; if (first || record) m.best = out.score;
      if (firstGold) kit.g.progress[goldKey] = 1;
      const rewards = [...claim.reasons, `${repeats > 0 ? `상금 (연속 ${Math.round(streakFactor(repeats) * 100)}%)` : '상금'} ${money.toLocaleString('ko-KR')}원`, ...(out.notes ?? [])];
      if (def.grants && first) { kit.g.progress[def.grants] = 1; rewards.push(kit.content.map.lines[def.grants]?.[0] ?? def.grants); }
      if (record) rewards.push(`신기록 (이전 ${showScore(def, old!)})`);
      if (money !== 0) kit.pay(money, def.id);
      if (claim.credits) kit.credit(claim.credits, def.id);
      const chapCleared = this.checkChapterClear(def);
      if (chapCleared) rewards.push(`챕터 완주 보너스 +${chapCleared.bonus.toLocaleString('ko-KR')}원`);
      const line = pick(gold ? def.lines.gold : def.lines.success, kit.rng);
      this.result = { title: `${def.title} ${showScore(def, out.score)}`, line, rewards, medal: gold ? 'gold' : 'clear' };
      this.refreshLocks(true);
      if (chapCleared) kit.voice.toast(chapCleared.label, `${chapCleared.chapter} · 보너스 ${chapCleared.bonus.toLocaleString('ko-KR')}원`, 'good', 8);
      this.announceNextStory(def);
      ended = { id: def.id, medal: gold ? 'gold' : 'clear', score: out.score, reason: null };
      kit.s.events.emit('mission.changed', { id: def.id, state: 'completed', step: 0 });
    } else {
      m.state = m.best === null ? 'open' : 'done'; m.step = 0;
      if (isAuto(def)) this.rests.set(def.id, kit.timeS + AUTO_AGAIN_S);
      const tried = `tried.${def.id}`;
      kit.g.progress[tried] = (kit.g.progress[tried] ?? 0) + 1;
      const line = def.lines.fail[out.reason] ?? kit.content.map.lines[`fail.${out.reason}`]?.[0];
      if (!line) throw new Error(`${def.id}: no line for the failure '${out.reason}'`);
      this.result = { title: def.title, line, rewards: a.onEnd && a.run.story ? [] : ['E 바로 다시 하기'], medal: 'fail' };
      ended = { id: def.id, medal: 'fail', score: null, reason: out.reason };
      kit.s.events.emit('mission.changed', { id: def.id, state: 'failed', step: 0 });
    }
    // The slip shows the line itself; it only opens after a success in free play.
    if (!out.ok || a.run.story) kit.voice.say([[null, this.result.line]], true);
    this.resultS = RESULT_S;
    this.again = { def, onEnd: a.onEnd, story: a.run.story, memory: a.run.memory };
    if (a.onEnd) { const f = a.onEnd; f(ended); }
    kit.save();
  }
  /** Awards a one-time chapter clear bonus when every story mission in the finished mission's chapter is done. */
  private checkChapterClear(def: ActivityDef): { chapter: string; label: string; bonus: number } | null {
    if (!def.id.startsWith('story.')) return null;
    const chapter = missionOf(def)?.chapter;
    if (!chapter) return null;
    const members = this.kit.content.missions.filter((x) => x.id.startsWith('story.') && missionOf(x)?.chapter === chapter);
    if (!members.length || !members.every((x) => this.state(x.id).best !== null)) return null;
    const info = chapterClearBonus(chapter);
    if (this.kit.has(info.key)) return null;
    this.kit.g.progress[info.key] = 1;
    this.kit.pay(info.bonus, info.key);
    return { chapter, label: info.label, bonus: info.bonus };
  }
  /** Points the player to the next open story mission so the campaign flows smoothly. */
  private announceNextStory(done: ActivityDef): void {
    if (!done.id.startsWith('story.')) return;
    const chap = missionOf(done)?.chapter, stories = this.kit.content.missions.filter((x) => x.id.startsWith('story.') && x.id !== done.id && this.state(x.id).best === null);
    if (!stories.length) return;
    const sameChap = chap ? stories.filter((x) => missionOf(x)?.chapter === chap) : [];
    const next = sameChap.find((x) => this.closed(x) === null) ?? stories.find((x) => this.closed(x) === null);
    if (!next) return;
    const m = missionOf(next), where = m?.auto && m.at === undefined ? '잠시 후 시작' : guideTo(this.kit.body.me().position, next.at);
    this.kit.voice.toast('다음 스토리 안내', `${next.title} · ${where}`, 'info', 7);
  }
  /** Next open story mission, for tests and UI guidance. */
  nextStory(chapter?: string): ActivityDef | null {
    const stories = this.kit.content.missions.filter((x) => x.id.startsWith('story.') && this.state(x.id).best === null && this.closed(x) === null);
    return (chapter ? stories.find((x) => missionOf(x)?.chapter === chapter) : undefined) ?? stories[0] ?? null;
  }
  /** The story goes on without waiting for the result to fade. */
  forgetRetry(): void { this.again = null; }
  clear(): void { const a = this.active; if (a) { a.activity.dispose?.(); this.kit.cast.clear(a.run.owner); for (const id of a.run.vehicles) this.kit.body.removeVehicle(id); } this.active = null; this.again = null; this.restart = false; this.result = null; this.leftovers.length = 0; this.rests.clear(); }
  /** Closest start marker, for tests and the phone screen. */
  nearest(p: { x: number; z: number }): ActivityDef | null { let best: ActivityDef | null = null, d = Infinity; for (const a of this.kit.content.activities) { const g = gapTo(p, a.at); if (this.closed(a) === null && g < d) { d = g; best = a; } } return best; }
}
