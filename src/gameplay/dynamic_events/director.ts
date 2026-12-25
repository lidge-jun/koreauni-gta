import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import { cue } from '../../audio/cues.ts';
import { payout } from '../economy.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { inSeason, MOST_ACTIVE, TRIGGER_M, ZONES } from './catalog.ts';
import type { Catalog, EventDef } from './catalog.ts';
import type { PropList } from './props.ts';
import { EventRun } from './runner.ts';

/**
 * Keys that the events keep in SaveV1.progress:
 *   event.<id>    times the event was solved
 *   fame          what the neighbourhood thinks of the player
 */
export const FAME = 'fame', solvedKey = (id: string): string => `event.${id}`, REASON = 'event:';
export const RANKS: readonly { from: number; name: string; /** on top of the money */ bonus: number }[] = [
  { from: 0, name: '낯선 새내기', bonus: 0 }, { from: 25, name: '얼굴 익은 학생', bonus: 0.03 }, { from: 70, name: '참살이길 단골', bonus: 0.06 }, { from: 140, name: '안암동 해결사', bonus: 0.09 }, { from: 240, name: '안암의 명물', bonus: 0.12 },
];
export const rankOf = (fame: number): (typeof RANKS)[number] => RANKS.findLast((r) => fame >= r.from) ?? RANKS[0];
export interface Reward { money: number; credits: number; fame: number }
/** Money in steps of 100: the base, up to a quarter more for doing it well, and what the good name adds. Credits count once. Rough help earns half the fame. */
export function rewardFor(d: Pick<EventDef, 'reward'>, o: { bonus: number; rough: boolean }, fame: number, first: boolean): Reward {
  const { money, credits, fame: f } = d.reward; return { money: payout(money, 0, money * (0.25 * Math.max(0, Math.min(1, o.bonus)) + rankOf(fame).bonus)), credits: first ? credits : 0, fame: o.rough ? Math.floor(f / 2) : f };
}
/** Seconds until an event may come back: after a success its own time, then after a failure, and when nobody stepped in. */
export const AFTER_FAIL_S = 90, AFTER_IGNORED_S = 45, AFTER_BREAK_S = 25, /** A moment of peace once a mission is over and its slip is gone. */ AFTER_MISSION_S = 8;
/** Metres at which an event that nobody cares about packs up, and between the middles of two running ones. */
export const FORGET_M = 115, APART_M = 26;
const SCAN_S = 0.25, STAY_S = 14, CLEAR_M = 24, HAIL_S = 7, HURT_FAME = 2;

/** What the events ask of the game besides Kit. */
export interface Host { readonly kit: Kit; /** Rules stand still, for example behind a menu. */ readonly paused: boolean; /** Nothing else has the player's attention. */ readonly free: boolean }

/** Begins events near the player, at most two at a time, and pays for them. */
export class Director {
  readonly runs: EventRun[] = []; private readonly host: Host; private readonly catalog: Catalog; private readonly props: PropList;
  /** Second at which an event may begin again. */ private readonly ready = new Map<string, number>(); private scanS = 0; private readonly parked: EntityId[] = []; private receipts: { reason: string; run: EventRun; reward: Reward; from: number }[] = []; private readonly begun = new Map<string, number>();
  constructor(host: Host, catalog: Catalog, props: PropList) { this.host = host; this.catalog = catalog; this.props = props; }
  private get kit(): Kit { return this.host.kit; }
  get current(): EventRun | null { return this.runs.find((r) => r.phase === 'engaged') ?? null; }
  get fame(): number { return this.kit.g.progress[FAME] ?? 0; }
  /** Seconds until an event may come again, 0 when it may. */
  waits(id: string): number { return Math.max(0, (this.ready.get(id) ?? 0) - this.kit.timeS); }
  /** Why an event cannot begin now, or null. */
  closed(d: EventDef): string | null {
    const at = d.spots[d.at], p = this.kit.body.me().position; if (this.runs.some((r) => r.def.id === d.id)) return 'running'; if (this.runs.length >= MOST_ACTIVE) return 'full'; if (this.waits(d.id) > 0) return 'cooldown';
    if (!inSeason(d.when, this.kit.s.environment)) return 'season'; if (Math.hypot(at.x - p.x, at.z - p.z) > TRIGGER_M) return 'far'; return this.runs.some((r) => Math.hypot(r.start.x - at.x, r.start.z - at.z) < APART_M) ? 'crowded' : null;
  }
  tick(dt: number): void {
    if (this.host.paused) return; const { kit } = this;
    if (!this.host.free) { if (this.runs.length) this.breakUp(); this.sweep(); this.scanS = AFTER_MISSION_S; return; }
    for (const r of [...this.runs]) {
      if (r.broken) { this.end(r, AFTER_BREAK_S); continue; } const p = kit.body.me().position, away = Math.hypot(r.start.x - p.x, r.start.z - p.z);
      // Tasks lead away from the start: what counts then is how far the player is from both ends.
      const target = r.stage.target, off = target && r.phase === 'engaged' ? Math.min(away, Math.hypot(target.at.x - p.x, target.at.z - p.z)) : away;
      if (r.phase === 'live' && away > FORGET_M) { this.end(r, AFTER_IGNORED_S); continue; } if (r.phase === 'engaged' && off > r.def.leashM) { if (r.carrying) kit.crime('theft', 4); r.finish({ ok: false, reason: 'left' }); }
      r.tick(dt); if (r.phase === 'over' && !r.settled) this.settle(r); if (r.phase === 'over' && ((r.overS > STAY_S && away > 8) || (r.overS > 2 && away > CLEAR_M) || r.overS > STAY_S * 3)) this.end(r, 0);
    }
    this.sweep(); if ((this.scanS -= dt) > 0) return; this.scanS = SCAN_S; if (this.current || kit.warning.level > 0) return;
    // Whatever was seen least recently comes first, then the nearest.
    const p = kit.body.me().position, open = this.catalog.events.filter((d) => this.closed(d) === null).map((d) => ({ d, last: this.begun.get(d.id) ?? -1, m: Math.hypot(d.spots[d.at].x - p.x, d.spots[d.at].z - p.z) })).sort((a, b) => a.last - b.last || a.m - b.m); if (open.length) this.begin(open[0].d);
  }
  begin(d: EventDef): EventRun {
    if (this.runs.length >= MOST_ACTIVE || this.runs.some((r) => r.def.id === d.id)) throw new Error(`${d.id} cannot begin: it runs already or two others do`);
    const r = new EventRun(this.kit, d, this.props); this.runs.push(r); this.begun.set(d.id, this.kit.timeS); this.kit.voice.toast(`돌발 · ${d.title}`, `${ZONES[d.zone]} · ${d.notice}`, 'info', 6); cue('offer'); return r;
  }
  private end(r: EventRun, waitS: number): void {
    const i = this.runs.indexOf(r); if (i < 0) return; this.runs.splice(i, 1); r.clear(); this.parked.push(...r.vehicles.splice(0)); if (waitS > 0) this.ready.set(r.def.id, Math.max(this.ready.get(r.def.id) ?? 0, this.kit.timeS + waitS));
  }
  /** A mission, the opening or a fall: the street makes room and comes back later. */
  private breakUp(): void { for (const r of [...this.runs]) this.end(r, r.phase === 'over' ? 0 : AFTER_BREAK_S); }
  /** Vehicles of the events go once nobody sits in them. */
  private sweep(): void { const mine = this.kit.body.me().vehicle; for (let i = this.parked.length - 1; i >= 0; i--) { const id = this.parked[i]; if (id === mine) continue; this.kit.body.removeVehicle(id); this.parked.splice(i, 1); } }
  private settle(r: EventRun): void {
    const { kit } = this, { g } = kit, o = r.outcome!, { def } = r; r.settled = true;
    if (!o.ok) {
      this.ready.set(def.id, kit.timeS + AFTER_FAIL_S); if (o.reason !== 'hurt') r.say([def.fail[o.reason]]); else g.progress[FAME] = Math.max(0, this.fame - HURT_FAME); kit.voice.toast(def.title, def.fail[o.reason][1], 'bad', 5); cue('miss'); return;
    }
    const key = solvedKey(def.id), first = !kit.has(key), pay = rewardFor(def, o, this.fame, first), before = rankOf(this.fame); this.ready.set(def.id, kit.timeS + def.cooldownS); g.progress[key] = (g.progress[key] ?? 0) + 1; g.progress[FAME] = this.fame + pay.fame;
    this.receipts.push({ reason: REASON + def.id, run: r, reward: pay, from: before.from }); kit.pay(pay.money, REASON + def.id); if (pay.credits > 0) kit.credit(pay.credits, REASON + def.id); r.say(def.success); kit.save();
  }

  // ---- what the rest of the game reports
  /** The receipt shows what was really booked, luck included. */
  paid(e: Readonly<GameEvents['money.changed']>): void {
    const i = this.receipts.findIndex((q) => q.reason === e.reason); if (i < 0 || e.delta <= 0) return; const [{ run, reward, from }] = this.receipts.splice(i, 1), rank = rankOf(this.fame), { voice } = this.kit;
    voice.toast(`해결 · ${run.def.title}`, [`+${e.delta.toLocaleString('ko-KR')}원`, ...(reward.credits ? [`${reward.credits}학점`] : []), `명성 +${reward.fame}`].join(' · '), 'good', 6); if (rank.from > from) voice.toast(`명성 · ${rank.name}`, `동네 보상이 ${Math.round(rank.bonus * 100)}% 늘었습니다`, 'good', 6);
  }
  private mine(id: EntityId | null): boolean { const me = this.kit.body.me(); return id !== null && (id === me.id || id === me.vehicle); }
  damaged(e: Readonly<GameEvents['entity.damaged']>): void { if (e.cause === 'melee' && this.mine(e.source)) for (const r of [...this.runs]) r.struck(e.target, false); }
  downed(e: Readonly<GameEvents['entity.downed']>): void {
    if (e.id === this.kit.s.entities.playerId) { for (const r of this.runs) if (r.phase === 'engaged') r.finish({ ok: false, reason: 'downed' }); return; } if (this.mine(e.by)) for (const r of [...this.runs]) r.struck(e.id, true);
  }
  startled(e: Readonly<GameEvents['crowd.startled']>): void { for (const r of this.runs) r.loud(e.at, e.radius); }
  honked(e: Readonly<GameEvents['vehicle.honked']>): void { if (this.mine(e.vehicle)) for (const r of this.runs) r.honk(e.at); }
  crime(e: Readonly<GameEvents['crime.reported']>): void { if (e.kind === 'assault' || e.kind === 'property') for (const r of this.runs) r.witness(e.at); }

  // ---- what E does, and what the map shows
  offers(): { markers: Marker[]; actions: Interactable[] } {
    const markers: Marker[] = [], actions: Interactable[] = [], now = this.current; if (!this.host.free) return { markers, actions };
    for (const r of this.runs) {
      if (r.phase === 'over' || (now && r !== now)) continue; actions.push(...r.stage.actions); const t = r.stage.target, at = r.phase === 'engaged' && t ? t.at : t?.at ?? r.start;
      // A new event pulses on the map before it settles down to an ordinary marker; objectives stay on the rim of the radar.
      const loud = r.phase === 'engaged' || (r.t < HAIL_S && r.t % 1.4 < 0.9); markers.push({ id: r.owner, kind: loud ? 'objective' : 'activity', at: [at.x, at.z], label: r.phase === 'engaged' && t ? t.label : r.def.title });
    }
    return { markers, actions };
  }
  clear(): void { for (const r of [...this.runs]) { this.runs.splice(0, 1); r.clear(); this.parked.push(...r.vehicles.splice(0)); } const { entities, physics } = this.kit.s, me = entities.get(entities.playerId); for (const id of this.parked.splice(0)) if (entities.get(id) && entities.get(id)!.kind === EntityKind.Vehicle) { if (me?.vehicle === id) this.kit.body.vacate(id); physics.remove(id); entities.despawn(id); } this.ready.clear(); this.begun.clear(); this.receipts = []; this.scanS = 0; }
}
