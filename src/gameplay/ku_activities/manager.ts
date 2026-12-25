import type { GameEvents } from '../../contracts/events.ts';
import { cue } from '../../audio/cues.ts';
import { payout } from '../economy.ts';
import { gapTo } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { KU_FAME_KEY, KU_REASON, kuBestKey, kuCountKey } from './catalog.ts';
import type { KuActivityCatalog, KuActivityDef } from './catalog.ts';
import { createKuRun } from './runner.ts';
import type { KuOutcome, KuRun } from './runner.ts';
import { KuSynth } from './synth.ts';

export interface KuHost {
  readonly kit: Kit;
  readonly paused: boolean;
  /** True when no mission, opening, perk, warning, or engaged dynamic event is active. */
  readonly free: boolean;
}

export interface KuActivityStats {
  readonly count: number;
  readonly best: number;
}

export interface KuRewardReceipt {
  readonly id: string;
  readonly score: number;
  readonly money: number;
  readonly credits: number;
  readonly fame: number;
  readonly firstClear: boolean;
  readonly count: number;
  readonly best: number;
}

const MARKER_SHOW_M = 180;
const FLOOR_TOLERANCE_M = 2.4;

/** Coordinates all 5 repeatable KU signature activities without colliding with missions or dynamic events. */
export class KuActivityManager {
  readonly catalog: KuActivityCatalog;
  readonly synth: KuSynth;
  private readonly host: KuHost;
  private run: KuRun | null = null;
  lastReceipt: KuRewardReceipt | null = null;

  constructor(host: KuHost, catalog: KuActivityCatalog, synth?: KuSynth) {
    this.host = host;
    this.catalog = catalog;
    this.synth = synth ?? new KuSynth();
  }

  private get kit(): Kit { return this.host.kit; }
  get active(): KuRun | null { return this.run; }

  byId(id: string): KuActivityDef | null {
    return this.catalog.activities.find((a) => a.id === id) ?? null;
  }

  statsOf(id: string): KuActivityStats {
    const p = this.kit.g.progress;
    return {
      count: p[kuCountKey(id)] ?? 0,
      best: p[kuBestKey(id)] ?? 0,
    };
  }

  canStart(id: string): string | null {
    if (!this.byId(id)) return 'unknown';
    if (this.host.paused) return 'paused';
    if (this.run !== null) return 'running';
    if (!this.host.free) return 'busy';
    if (this.kit.warning.level > 0) return 'warning';
    if (this.kit.body.me().downedS > 0) return 'downed';
    return null;
  }

  start(id: string): KuRun {
    const why = this.canStart(id);
    if (why !== null) throw new Error(`ku_activities: cannot start '${id}' (${why})`);
    const def = this.byId(id)!;
    const run = createKuRun(this.kit, def, this.synth);
    this.run = run;
    this.kit.voice.say(def.lines.start, true);
    this.kit.voice.toast(def.title, `${def.zone} · 시작!`, 'info', 4);
    cue('offer');
    return run;
  }

  abort(reason = 'quit'): void {
    const r = this.run;
    if (!r) return;
    this.finish(r, { ok: false, reason });
  }

  tick(dt: number): void {
    if (this.host.paused) return;
    const r = this.run;
    if (!r) return;
    // If a mission, opening, perk, or engaged dynamic event takes over, cleanly abort.
    if (!this.host.free) {
      this.abort('quit');
      return;
    }
    const result = r.tick(dt);
    if (result !== null) this.finish(r, result);
  }

  collided(e: Readonly<GameEvents['vehicle.collided']>): void {
    this.run?.collided?.(e);
  }

  downed(e: Readonly<GameEvents['entity.downed']>): void {
    if (this.run && e.id === this.kit.s.entities.playerId) {
      this.abort('downed');
    }
  }

  private finish(r: KuRun, outcome: KuOutcome): void {
    if (this.run !== r) return;
    this.run = null;
    r.outcome = outcome;
    r.dispose();

    const { kit } = this;
    const { def } = r;

    if (!outcome.ok) {
      const line = def.lines.fail[outcome.reason] ?? def.lines.fail.quit;
      if (line) {
        kit.voice.say([line], true);
        kit.voice.toast(def.title, line[1], 'bad', 5);
      }
      cue('miss');
      return;
    }

    const countKey = kuCountKey(def.id);
    const bestKey = kuBestKey(def.id);
    const prevCount = kit.g.progress[countKey] ?? 0;
    const prevBest = kit.g.progress[bestKey] ?? 0;
    const firstClear = prevCount === 0;
    const nextCount = prevCount + 1;
    const cleanScore = Math.max(0, Math.round(Number.isFinite(outcome.score) ? outcome.score : 0));
    const nextBest = Math.max(prevBest, cleanScore);

    kit.g.progress[countKey] = nextCount;
    kit.g.progress[bestKey] = nextBest;
    kit.g.progress[KU_FAME_KEY] = (kit.g.progress[KU_FAME_KEY] ?? 0) + def.reward.fame;

    const money = payout(def.reward.money, 0, Math.max(0, outcome.bonusMoney));
    const credits = firstClear ? def.reward.credits : 0;

    kit.pay(money, KU_REASON + def.id);
    if (credits > 0) kit.credit(credits, KU_REASON + def.id);

    this.lastReceipt = {
      id: def.id,
      score: cleanScore,
      money,
      credits,
      fame: def.reward.fame,
      firstClear,
      count: nextCount,
      best: nextBest,
    };

    const parts = [
      `+${money.toLocaleString('ko-KR')}원`,
      ...(credits > 0 ? [`학점 +${credits}`] : []),
      `명성 +${def.reward.fame}`,
      `점수 ${cleanScore} (최고 ${nextBest})`,
    ];
    kit.voice.say(def.lines.success, true);
    kit.voice.toast(`완료 · ${def.title}`, parts.join(' · '), 'good', 6);
    cue('receipt');
    kit.save();
  }

  /** Offers for E and map markers. While active, returns only the running minigame's actions/markers. */
  offers(): { markers: Marker[]; actions: Interactable[] } {
    if (this.run) {
      return {
        markers: [...this.run.stage.markers],
        actions: [...this.run.stage.actions],
      };
    }
    if (!this.host.free || this.host.paused || this.kit.warning.level > 0) {
      return { markers: [], actions: [] };
    }

    const me = this.kit.body.me();
    if (me.downedS > 0 || me.vehicle !== null) {
      return { markers: [], actions: [] };
    }

    const markers: Marker[] = [];
    const actions: Interactable[] = [];

    for (const def of this.catalog.activities) {
      const spots: { key: string; at: readonly [number, number]; y?: number; label: string }[] = [
        { key: def.id, at: def.at, y: def.y, label: def.title },
        ...(def.altSpots ?? []).map((a, i) => ({ key: `${def.id}:alt${i}`, at: a.at, y: a.y, label: `${def.title} (${a.label})` })),
      ];

      for (const sp of spots) {
        if (sp.y !== undefined && Math.abs(me.position.y - sp.y) > FLOOR_TOLERANCE_M) continue;
        const dist = gapTo(me.position, sp.at);
        if (dist <= MARKER_SHOW_M) {
          markers.push({ id: `ku_act:${sp.key}`, kind: 'activity', at: sp.at, label: sp.label });
        }
        actions.push({
          id: `ku_act:${sp.key}`,
          at: sp.at,
          radius: def.radius,
          text: () => (this.canStart(def.id) === null ? def.offer : null),
          act: () => {
            if (this.canStart(def.id) === null) this.start(def.id);
          },
        });
      }
    }

    return { markers, actions };
  }

  clear(): void {
    if (this.run) {
      this.run.dispose();
      this.run = null;
    }
    this.lastReceipt = null;
  }

  dispose(): void {
    this.clear();
    this.synth.dispose();
  }
}
