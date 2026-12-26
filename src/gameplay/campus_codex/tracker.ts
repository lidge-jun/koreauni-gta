import { campusAnimalsOf } from '../../actors/campus_animals/module.ts';
import { BEOJJI_SAVE_KEY } from '../../actors/street_life/types.ts';
import { HourlyChimeTracker } from '../../audio/campus_ambience/zones.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { Services } from '../../contracts/loop.ts';
import type { SaveV1 } from '../../contracts/save.ts';
import { balanceAfter } from '../economy.ts';
import type { Game } from '../game.ts';
import { START_MONEY } from '../save.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import {
  BELL_RADIUS_M,
  CODEX_CATEGORIES,
  CODEX_EARNED_KEY,
  CODEX_MILESTONES,
  CODEX_MISSIONS_KEY,
  CODEX_PREFIX,
  CODEX_RANK_KEY,
  CODEX_RANKS,
  codexKey,
  RAIN_LEVEL,
  rankIndexFor,
  ZONES,
} from './catalog.ts';
import type { CodexCategoryId, CodexMilestone, CodexSignal, CodexSource, CodexZone } from './catalog.ts';

/** Reasons of 'money.changed' for payments of this module. They do not count as earned allowance. */
export const CODEX_REWARD_REASON = 'campus_codex';
export const CODEX_RANK_REASON = 'campus_codex_rank';

/** The stored save is parsed again only every this many scans. */
const SAVE_READ_EVERY = 8;

export interface CodexUpdate {
  readonly unlocked: readonly CodexMilestone[];
  readonly count: number;
  /** Money that really arrived for the milestones. */
  readonly rewardWon: number;
  /** Title reached by this update, or null. */
  readonly promotedTo: string | null;
  readonly bonusWon: number;
}

export interface CodexItem {
  readonly milestone: CodexMilestone;
  readonly unlocked: boolean;
  readonly value: number;
  readonly target: number;
}

export interface CodexSnapshot {
  readonly count: number;
  readonly total: number;
  readonly rankIndex: number;
  readonly title: string;
  readonly nextTitle: string | null;
  /** Milestones missing for the next title. */
  readonly toNext: number;
  readonly items: readonly CodexItem[];
  readonly categories: Readonly<Record<CodexCategoryId, { readonly count: number; readonly total: number }>>;
}

const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
const inside = (p: { x: number; z: number }, zones: readonly CodexZone[]): boolean =>
  zones.some((q) => Math.hypot(p.x - q.x, p.z - q.z) <= q.r);

/**
 * Watches the game from outside and unlocks milestones. SaveV1.progress is the only place that knows what is unlocked:
 * that of the running Game, or without a Game (tests, tools) the one behind the SavePort.
 */
export class CampusCodexTracker {
  readonly #s: Services;
  readonly #chime = new HourlyChimeTracker();
  readonly #listeners = new Set<(u: CodexUpdate) => void>();
  #game: Game | null = null;
  /** Progress without a Game. */
  #own: Record<string, number> = {};
  /** street_life keeps Beojji's affinity only in the stored save, so the progress of the Game may be behind. */
  #storedAffinity = 0;
  #sinceSaveRead = 0;
  #bells = 0;
  #saveDue = false;
  /** Paid without a Game and not in the stored save yet, won. */
  #owed = 0;

  constructor(s: Services) {
    this.#s = s;
  }

  get progress(): Record<string, number> {
    return this.#game ? this.#game.g.progress : this.#own;
  }

  get count(): number {
    const p = this.progress;
    return CODEX_MILESTONES.reduce((n, m) => n + (finite(p[codexKey(m.id)]) > 0 ? 1 : 0), 0);
  }

  isUnlocked(id: string): boolean {
    return CODEX_MILESTONES.some((m) => m.id === id) && finite(this.progress[codexKey(id)]) > 0;
  }

  attachGame(game: Game): void {
    if (this.#game === game) return;
    this.#game = game;
    this.#readSave();
  }

  /** Forgets the running game and starts again from the stored save. */
  reset(): void {
    this.#game = null;
    this.#chime.reset();
    this.#bells = 0;
    this.#saveDue = false;
    this.#owed = 0;
    const saved = this.#s.save.read();
    this.#own = saved.status === 'ok' ? { ...saved.save.progress } : {};
    this.#storedAffinity = finite(this.#own[BEOJJI_SAVE_KEY]);
    this.#sinceSaveRead = 0;
  }

  dispose(): void {
    this.#listeners.clear();
    this.#game = null;
    this.#own = {};
    this.#chime.reset();
  }

  onUpdate(f: (u: CodexUpdate) => void): () => void {
    this.#listeners.add(f);
    return () => { this.#listeners.delete(f); };
  }

  onMoney(e: Readonly<GameEvents['money.changed']>): void {
    if (!(e.delta > 0) || !Number.isFinite(e.delta) || e.reason === CODEX_REWARD_REASON || e.reason === CODEX_RANK_REASON) return;
    this.progress[CODEX_EARNED_KEY] = finite(this.progress[CODEX_EARNED_KEY]) + Math.round(e.delta);
  }

  onMission(e: Readonly<GameEvents['mission.changed']>): void {
    if (e.state !== 'completed' || e.id === 'opening') return;
    this.progress[CODEX_MISSIONS_KEY] = finite(this.progress[CODEX_MISSIONS_KEY]) + 1;
  }

  /** Looks at everything once. Returns what is new, or null. */
  scan(): CodexUpdate | null {
    if (++this.#sinceSaveRead >= SAVE_READ_EVERY) this.#readSave();
    this.#listen();

    const progress = this.progress;
    const unlocked = CODEX_MILESTONES.filter((m) => !(finite(progress[codexKey(m.id)]) > 0) && this.#reached(m));
    for (const m of unlocked) progress[codexKey(m.id)] = 1;

    // Titles are counted from the marks, so a save that is missing its title gets it here.
    const count = this.count;
    const rank = rankIndexFor(count);
    const before = Math.floor(finite(progress[CODEX_RANK_KEY]));
    const promoted = rank > before;
    if (unlocked.length === 0 && !promoted) {
      this.#flushSave();
      return null;
    }

    const rewardWon = this.#pay(unlocked.reduce((sum, m) => sum + m.rewardWon, 0), CODEX_REWARD_REASON);
    let bonusWon = 0;
    if (promoted) {
      progress[CODEX_RANK_KEY] = rank;
      bonusWon = this.#pay(CODEX_RANKS.slice(before + 1, rank + 1).reduce((sum, r) => sum + r.bonusWon, 0), CODEX_RANK_REASON);
    }
    this.#saveDue = true;
    this.#flushSave();

    const update: CodexUpdate = { unlocked, count, rewardWon, promotedTo: promoted ? CODEX_RANKS[rank]!.title : null, bonusWon };
    for (const f of [...this.#listeners]) f(update);
    return update;
  }

  snapshot(): CodexSnapshot {
    const items = CODEX_MILESTONES.map((milestone): CodexItem => {
      const unlocked = this.isUnlocked(milestone.id);
      const target = milestone.rule.kind === 'count' ? milestone.rule.target : 1;
      const value = unlocked ? target : milestone.rule.kind === 'count' ? Math.min(target, this.#value(milestone.rule.sources)) : 0;
      return { milestone, unlocked, value, target };
    });
    const count = items.filter((i) => i.unlocked).length;
    const rankIndex = rankIndexFor(count);
    const next = CODEX_RANKS[rankIndex + 1] ?? null;
    const categories = Object.fromEntries(
      CODEX_CATEGORIES.map((c) => {
        const own = items.filter((i) => i.milestone.category === c.id);
        return [c.id, { count: own.filter((i) => i.unlocked).length, total: own.length }];
      }),
    ) as unknown as CodexSnapshot['categories'];
    return {
      count, total: items.length, rankIndex, title: CODEX_RANKS[rankIndex]!.title,
      nextTitle: next?.title ?? null, toNext: next ? next.at - count : 0, items, categories,
    };
  }

  // ---- reading the game

  #reached(m: CodexMilestone): boolean {
    const { rule } = m;
    if (rule.kind === 'count') return this.#value(rule.sources) >= rule.target;
    const me = this.#s.entities.get(this.#s.entities.playerId);
    if (!me || !inside(me.position, rule.zones)) return false;
    if (rule.onFoot && me.vehicle !== null) return false;
    const env = this.#s.environment;
    if (rule.night !== undefined && !(env.night >= rule.night)) return false;
    if (rule.rain) {
      if (!(env.rain >= RAIN_LEVEL)) return false;
      if (this.#s.world.ground(me.position.x, me.position.z, me.position.y)?.surface === 'indoor') return false;
    }
    return true;
  }

  #value(sources: readonly CodexSource[]): number {
    const p = this.progress;
    let best = 0;
    for (const q of sources) {
      if (q.from === 'key') best = Math.max(best, finite(p[q.key]), q.key === BEOJJI_SAVE_KEY ? this.#storedAffinity : 0);
      else if (q.from === 'flags') best = Math.max(best, q.keys.filter((k) => finite(p[k]) > 0).length);
      else if (q.from === 'saved') best = Math.max(best, finite(q.count(p)));
      else if (q.from === 'signal') best = Math.max(best, this.#signal(q.signal));
      else for (const k of Object.keys(p)) if (k.startsWith(q.prefix)) best = Math.max(best, finite(p[k]) * (q.worth ?? 1));
    }
    return best;
  }

  #signal(signal: CodexSignal): number {
    const { progress } = this;
    switch (signal) {
      case 'dogsPetted':
        return campusAnimalsOf(this.#s)?.dogs().filter((d) => d.petCount > 0).length ?? 0;
      case 'benchRests':
        return worldInteractionsOf(this.#s)?.seats.snapshot().totalSits ?? 0;
      case 'missionsCleared': {
        const done = Object.entries(this.#game?.g.missions ?? {}).filter(([id, m]) => id !== 'opening' && m.state === 'done').length;
        return Math.max(done, finite(progress[CODEX_MISSIONS_KEY]));
      }
      case 'moneyEarned':
        // Money in the pocket counts too: saves from before the codex have no record of what was earned.
        return Math.max(finite(progress[CODEX_EARNED_KEY]), finite(this.#game ? this.#game.g.money : this.#s.hud.money));
      case 'bellsHeard':
        return this.#bells;
    }
  }

  /** The bell rings on the hour. It has to be followed everywhere, or the first look near the hall would count an old hour. */
  #listen(): void {
    if (this.#chime.update(this.#s.environment.clockMinutes) === null) return;
    const me = this.#s.entities.get(this.#s.entities.playerId);
    const hall = ZONES.mainHall[0];
    if (me && Math.hypot(me.position.x - hall.x, me.position.z - hall.z) <= BELL_RADIUS_M) this.#bells++;
  }

  // ---- writing

  #readSave(): void {
    this.#sinceSaveRead = 0;
    if (this.#game && this.isUnlocked('friend_beojji')) return;
    const saved = this.#s.save.read();
    const stored = saved.status === 'ok' ? saved.save.progress : {};
    this.#storedAffinity = finite(stored[BEOJJI_SAVE_KEY]);
    // Without a Game, other modules write their marks straight into the save.
    if (!this.#game) for (const [k, v] of Object.entries(stored)) if (!k.startsWith(CODEX_PREFIX)) this.#own[k] = v;
  }

  /** Returns the sum that arrived; a lucky day of the Game adds to it. */
  #pay(amount: number, reason: string): number {
    if (amount <= 0) return 0;
    const { hud, events } = this.#s;
    if (this.#game) {
      const before = this.#game.g.money;
      this.#game.pay(amount, reason);
      return this.#game.g.money - before;
    }
    hud.money = balanceAfter(hud.money, amount);
    this.#owed += amount;
    events.emit('money.changed', { delta: amount, balance: hud.money, reason });
    return amount;
  }

  /** As the autosave of the Game, this never saves in the middle of a mission. Marks and money wait together in the Game. */
  #flushSave(): void {
    if (!this.#saveDue) return;
    const g = this.#game;
    if (g) {
      if (g.missions.running !== null || g.opening.running || g.body.me().downedS > 0) return;
      g.save();
    } else this.#writeOwn();
    this.#saveDue = false;
  }

  #writeOwn(): void {
    const { save, entities, environment } = this.#s;
    const stored = save.read();
    const me = entities.get(entities.playerId);
    const savedAt = new Date().toISOString();
    const base: SaveV1 = stored.status === 'ok' ? stored.save : {
      version: 1, seed: 0, savedAt, clockMinutes: environment.clockMinutes,
      player: { position: me ? { ...me.position } : { x: 0, y: 0, z: 0 }, yaw: me?.yaw ?? 0, health: 100, money: START_MONEY, credits: 0, warningPoints: 0 },
      missions: {}, collectibles: [], unlockedRespawns: [], progress: {},
    };
    const codex = Object.fromEntries(Object.entries(this.#own).filter(([k]) => k.startsWith(CODEX_PREFIX)));
    // The HUD shows the balance only after the Game has read it, so the stored one is what the reward is added to.
    save.write({ ...base, savedAt, player: { ...base.player, money: balanceAfter(base.player.money, this.#owed) }, progress: { ...base.progress, ...codex } });
    this.#owed = 0;
  }
}
