import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { BuildingInfo, FloorSpec, Surface, WorldQuery } from '../../contracts/world.ts';
import type { Spot } from '../content.ts';
import { gapTo, pick } from '../kit.ts';
import type { Kit, Run } from '../kit.ts';
import { Track } from '../track.ts';

type ToastTone = HudState['toasts'][number]['tone'];

/** One of the lines written for a moment. A missing key is a content error and fails loudly. */
export function line(kit: Kit, key: string): string {
  const l = kit.content.map.lines[key];
  if (!l || l.length === 0) throw new Error(`content: map.lines has no '${key}'`);
  return pick(l, kit.rng);
}
export const quip = (run: Run, speaker: string | null, key: string, everyS = 8): void => { run.kit.voice.quip(speaker, line(run.kit, key), everyS); };
/** Speaks a direct Korean line with throttling (for dynamic mission feedback without adding map.lines keys). */
export const speak = (run: Run, speaker: string | null, text: string, everyS = 8): void => { run.kit.voice.quip(speaker, text, everyS); };
/** Shows a concise HUD toast notification for split, combo, or milestone feedback. */
export const notify = (run: Run, title: string, body: string, tone: ToastTone = 'info', seconds = 3.2): void => {
  run.kit.voice.toast?.(title, body, tone, seconds);
};

export interface SplitCheckpoint {
  readonly share: number;
  readonly label: string;
}
export interface SplitResult {
  readonly index: number;
  readonly label: string;
  readonly elapsedS: number;
  readonly targetS: number;
  readonly deltaS: number;
  readonly ahead: boolean;
  readonly summary: string;
}
/** Formats a split time delta against gold pace (negative = ahead of gold). */
export function formatSplitDelta(deltaS: number): string {
  const abs = Math.abs(deltaS);
  if (abs < 0.05) return '±0.0초 (골드 페이스)';
  const sign = deltaS < 0 ? '-' : '+';
  return `${sign}${abs.toFixed(1)}초 (${deltaS < 0 ? '골드 앞서감' : '골드 추격'})`;
}
/** Tracks ordered route split checkpoints and compares elapsed time against a target gold pace. */
export class SplitTracker {
  private nextIndex = 0;
  private readonly splits: readonly SplitCheckpoint[];
  private readonly goldS: number;
  readonly passed: SplitResult[] = [];
  constructor(splits: readonly SplitCheckpoint[], goldS: number) {
    this.splits = splits;
    this.goldS = goldS;
  }
  /** Checks whether the next split checkpoint has been crossed at the given [0..1] progress share. */
  check(share: number, elapsedS: number): SplitResult | null {
    const cp = this.splits[this.nextIndex];
    if (!cp || share < cp.share) return null;
    const targetS = this.goldS * cp.share;
    const deltaS = elapsedS - targetS;
    const result: SplitResult = {
      index: this.nextIndex,
      label: cp.label,
      elapsedS,
      targetS,
      deltaS,
      ahead: deltaS <= 0,
      summary: formatSplitDelta(deltaS),
    };
    this.nextIndex++;
    this.passed.push(result);
    return result;
  }
  get count(): number { return this.passed.length; }
}

export interface ComboHit {
  readonly count: number;
  readonly best: number;
  readonly isMilestone: boolean;
  readonly multiplier: number;
}
/** Tracks timed action/evasion combos and triggers milestone beats cleanly. */
export class ComboTracker {
  count = 0;
  best = 0;
  timerS = 0;
  private readonly windowS: number;
  private readonly milestones: ReadonlySet<number>;
  private readonly maxMultiplier: number;
  constructor(windowS = 6, milestones: readonly number[] = [2, 4, 6], maxMultiplier = 4) {
    this.windowS = windowS;
    this.milestones = new Set(milestones);
    this.maxMultiplier = maxMultiplier;
  }
  hit(windowOverrideS?: number): ComboHit {
    this.count++;
    if (this.count > this.best) this.best = this.count;
    this.timerS = windowOverrideS ?? this.windowS;
    return {
      count: this.count,
      best: this.best,
      isMilestone: this.milestones.has(this.count),
      multiplier: Math.min(this.maxMultiplier, Math.max(1, this.count)),
    };
  }
  tick(dt: number): boolean {
    if (this.timerS <= 0) return false;
    this.timerS = Math.max(0, this.timerS - dt);
    if (this.timerS === 0 && this.count > 0) {
      this.count = 0;
      return true;
    }
    return false;
  }
  reset(): void { this.count = 0; this.timerS = 0; }
}

/** Ensures each named milestone or dynamic beat fires at most once per activity run. */
export class MilestoneAnnouncer {
  private readonly fired = new Set<string>();
  has(key: string): boolean { return this.fired.has(key); }
  once(key: string, fn: () => void): boolean {
    if (this.fired.has(key)) return false;
    this.fired.add(key);
    fn();
    return true;
  }
  reset(key?: string): void {
    if (key === undefined) this.fired.clear();
    else this.fired.delete(key);
  }
}

export interface NearMissSummary {
  readonly total: number;
  readonly tight: number;
  readonly vehicles: number;
  readonly peds: number;
  readonly minGap: number;
}
/** Summarizes near misses from Feel for combo and tight-pass rewards. */
export function summarizeNearMisses(
  misses: readonly { id: EntityId; gap: number; kind: EntityKind }[],
  tightThreshold: number,
): NearMissSummary {
  let tight = 0, vehicles = 0, peds = 0, minGap = Infinity;
  for (const m of misses) {
    if (m.gap < tightThreshold) tight++;
    if (m.kind === EntityKind.Vehicle) vehicles++;
    else peds++;
    if (m.gap < minGap) minGap = m.gap;
  }
  return { total: misses.length, tight, vehicles, peds, minGap };
}

export interface CoverBonus {
  readonly active: boolean;
  readonly kind: 'indoor' | 'alley' | 'none';
  readonly label: string;
  readonly rateMultiplier: number;
}
/** Detects indoor shelter or tight campus/district alley cover (e.g. Chamsari / Beophu) for stealth escape bonuses. */
export function detectCoverBonus(
  world: Pick<WorldQuery, 'ground' | 'nearestRoad' | 'buildingsIn'>,
  pos: { x: number; y: number; z: number },
): CoverBonus {
  const g = world.ground(pos.x, pos.z, pos.y + 0.3);
  if (g && (g.surface === 'indoor' || g.placeId !== null)) {
    return { active: true, kind: 'indoor', label: '실내 은신', rateMultiplier: 1.45 };
  }
  const road = world.nearestRoad(pos.x, pos.z, { maxDistance: 6 });
  const nearBuildings: BuildingInfo[] = [];
  const density = world.buildingsIn(pos.x, pos.z, 13, nearBuildings);
  const narrowRoad = road !== null && road.width <= 6.5 && road.distance <= 5.5;
  if (narrowRoad || density >= 2) {
    return { active: true, kind: 'alley', label: '좁은 골목 은신', rateMultiplier: 1.25 };
  }
  return { active: false, kind: 'none', label: '', rateMultiplier: 1 };
}

export const trackOf = (run: Run, from: Spot, to: Spot, mode: 'walk' | 'drive'): Track => {
  const p = run.kit.s.world.route({ x: from[0], y: 0, z: from[1] }, { x: to[0], y: 0, z: to[1] }, mode);
  if (!p || p.length < 2) throw new Error(`${run.def.id}: no ${mode} route from ${from.join(', ')} to ${to.join(', ')}`);
  return new Track(p);
};
export const goal = (run: Run, at: Spot, label: string, mode?: 'walk' | 'drive'): void => { run.stage.goal = { id: `${run.def.id}:goal`, kind: 'objective', at, label, route: true, ...(mode ? { mode } : {}) }; };

/** Points at the target, or at the vehicle of the activity while the player stands beside the road without it. */
export function lead(run: Run, vehicle: EntityId, at: Spot, label: string): boolean {
  const { body, s } = run.kit, me = body.me(), v = me.vehicle === null ? s.entities.get(vehicle) : null, to: Spot | null = v ? [v.position.x, v.position.z] : null;
  if (!v || !to || gapTo(me.position, at) < 30 || gapTo(me.position, to) > 200) { goal(run, at, label); return false; }
  const name = ARCHETYPES[v.archetype as ArchetypeKey].label;
  goal(run, to, name, 'walk'); run.stage.goal!.id += ':ride'; run.stage.hint = `${name} 옆에서 E`;
  return true;
}
/** Gives the player the vehicle for the activity: the one already in use, or a new one beside the start. A retry starts seated. */
export function provide(run: Run, archetype: ArchetypeKey, at: Spot, yaw: number, seat: boolean, y?: number): EntityId {
  const { body, s } = run.kit, now = body.me().vehicle, used = now === null ? null : s.entities.get(now);
  if (used?.archetype === archetype && !run.retry) return used.id;
  const id = body.spawnVehicle(archetype, at[0], at[1], yaw, ['own'], y);
  run.vehicles.push(id);
  if (seat || run.retry) body.sit(id);
  return id;
}
/** Things to pick up by walking or driving through them. */
export class Pickups {
  readonly items: { id: EntityId; at: Spot; label: string }[] = [];
  private readonly run: Run;
  private readonly reach: number;
  constructor(run: Run, reach: number) { this.run = run; this.reach = reach; }
  add(tag: string, at: Spot, label: string, y?: number): void {
    const { s } = this.run.kit, g = s.world.ground(at[0], at[1], y);
    if (!g) throw new Error(`${this.run.def.id}: no ground for ${tag} at ${at.join(', ')}`);
    this.items.push({ id: s.entities.spawn(EntityKind.Pickup, { authority: 'script', archetype: `pickup.${tag}`, position: { x: at[0], y: g.y + 0.9, z: at[1] }, tags: new Set(['mission', tag]) }), at, label });
  }
  /** Returns the pickup that was just reached. */
  take(): { at: Spot; label: string } | null {
    const p = this.run.kit.body.me().position, i = this.items.findIndex((q) => gapTo(p, q.at) < this.reach);
    if (i < 0) return null;
    const [q] = this.items.splice(i, 1);
    this.run.kit.s.entities.despawn(q.id);
    return q;
  }
  /** Along the ground, so that things on a slope neither sink nor hover. y: height to look down from, as in add(). */
  move(i: number, at: Spot, y?: number): void { const q = this.items[i], { s } = this.run.kit, g = s.world.ground(at[0], at[1], y); q.at = at; s.entities.mutate(q.id, 'script', (e) => { e.position.x = at[0]; e.position.z = at[1]; if (g) e.position.y = g.y + 0.9; }); }
  markers(kind: 'shop' | 'objective' = 'shop'): Run['stage']['markers'] { return this.items.map((q, i) => ({ id: `${this.run.def.id}:item${i}`, kind, at: q.at, label: q.label })); }
  clear(): void { for (const q of this.items.splice(0)) this.run.kit.s.entities.despawn(q.id); }
}
/** The registered floor of a finished place, for activities that happen indoors. */
export function floorOf(kit: Kit, surface: Surface, placeId?: string): { placeId: string; floor: FloorSpec } | null {
  for (const p of kit.s.places.all()) if (placeId === undefined || p.id === placeId) for (const floor of p.floors) if (floor.surface === surface) return { placeId: p.id, floor };
  return null;
}
export const needIce = (kit: Kit): string | null => (floorOf(kit, 'ice') ? null : '링크장 문이 아직 잠겨 있습니다');
export const centreOf = (ring: readonly Spot[]): Spot => [ring.reduce((n, p) => n + p[0], 0) / ring.length, ring.reduce((n, p) => n + p[1], 0) / ring.length];
export const inRing = (x: number, z: number, ring: readonly Spot[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside; }
  return inside;
};
export const vehicleSize = (a: ArchetypeKey): readonly [number, number, number] => ARCHETYPES[a].size;
