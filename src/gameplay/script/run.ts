import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { Action as Key } from '../../contracts/input.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { yawOf } from '../../contracts/math.ts';
import { LANDMARKS } from '../../world/landmarks.ts';
import type { LandmarkKey } from '../../world/landmarks.ts';
import type { Actor } from '../cast.ts';
import { follow, pace, stand } from '../cast.ts';
import type { ActivityDef, Line, Spot } from '../content.ts';
import { clamp, emptyStage, gapTo } from '../kit.ts';
import type { Activity, ActivityKind, Interactable, Kit, Marker, Outcome, Run } from '../kit.ts';
import { Track } from '../track.ts';
import { flightPath } from '../flight.ts';
import type { Point } from '../flight.ts';
import { joltOf } from '../combat.ts';
import { minutes } from './format.ts';
import type { Action, BonusGoal, Condition, EventName, Mission, Odds, Place, Step } from './format.ts';
import { choose, MAKE } from './rules.ts';
import { openingWeather } from '../seasons.ts';
import type { Live } from './rules.ts';

interface Gauge { value: number; max: number; label: string; good: boolean; show: boolean }
interface BonusEarned { label: string; money: number; gold: number; stepId: string }
interface Memory {
  step: string; vars: Record<string, number>; at: Spot; yaw: number; t: number; extraS?: number;
  gauges: [string, number][]; timers?: [number, number][]; items?: [string, string][]; photos?: [string, number][]; bonuses?: [string, BonusEarned][];
  /** Everybody who was there, and how closely they followed. */
  people: { id: string; x: number; y: number; z: number; yaw?: number; follows: Company | null }[];
}
interface Company { gap: number; speed: number }
type Args = Record<string, never>;
const between = (v: number, o: { atLeast?: number; atMost?: number }): boolean => v >= (o.atLeast ?? -Infinity) && v <= (o.atMost ?? Infinity);
const inRing = (x: number, z: number, ring: readonly (readonly [number, number])[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
const checkFlag = (kit: Kit, v: unknown): boolean => (typeof v === 'string' ? kit.has(`flag.${v}`) : kit.has(`flag.${(v as { name: string }).name}`) === ((v as { is?: boolean }).is ?? true));
const checkInside = (
  kit: Kit, v: unknown,
  posOf: (who?: string) => { x: number; y: number; z: number; tags?: ReadonlySet<string> } = () => { const me = kit.body.me(); return { ...me.position, tags: me.tags }; },
  placeOf: (p: Place) => Spot = (p) => (typeof p === 'string' && p.startsWith('#') ? [LANDMARKS[p.slice(1) as LandmarkKey].x, LANDMARKS[p.slice(1) as LandmarkKey].z] : p as Spot),
): boolean => {
  const { world } = kit.s;
  if (typeof v === 'string') {
    const p = posOf(), g = world.ground(p.x, p.z, p.y + 0.5), b = world.buildingAt(p.x, p.z);
    if (v === 'any' || v === 'indoor' || v === 'interior') return Boolean(g?.placeId) || b !== null || g?.surface === 'indoor';
    return g?.placeId === v || b?.id === v || b?.name === v;
  }
  const o = v as { place?: string; at?: Place; r?: number; tag?: string; who?: string };
  const p = posOf(o.who), g = world.ground(p.x, p.z, p.y + 0.5), b = world.buildingAt(p.x, p.z);
  if (o.place !== undefined && g?.placeId !== o.place && b?.id !== o.place && b?.name !== o.place) return false;
  if (o.at !== undefined) { const q = placeOf(o.at); if (Math.hypot(p.x - q[0], p.z - q[1]) > (o.r ?? 6)) return false; }
  if (o.tag !== undefined) {
    const t = o.tag;
    if (t === 'indoor' || t === 'interior') { if (!(Boolean(g?.placeId) || b !== null || g?.surface === 'indoor')) return false; }
    else if (t === 'outdoor') { if (!(!g?.placeId && b === null)) return false; }
    else {
      const hit = g?.placeId === t || (typeof g?.placeId === 'string' && g.placeId.includes(t)) || g?.surface === t || b?.kind === t || (typeof b?.name === 'string' && b.name.includes(t)) || (p.tags?.has(t) ?? false)
        || world.areas.some((ar) => (ar.id === t || ar.kind === t || (ar.name !== null && ar.name.includes(t))) && inRing(p.x, p.z, ar.ring));
      if (!hit) return false;
    }
  }
  return true;
};
/** Conditions that do not need a running mission, used to offer missions on the map. */
export function open(kit: Kit, c: Condition): boolean {
  const [k, v] = Object.entries(c)[0] as [keyof Condition, unknown], env = kit.s.environment, p = kit.body.me().position;
  switch (k) {
    case 'all': return (v as Condition[]).every((x) => open(kit, x));
    case 'any': return (v as Condition[]).some((x) => open(kit, x));
    case 'not': return !open(kit, v as Condition);
    case 'flag': return checkFlag(kit, v);
    case 'done': return kit.g.missions[v as string]?.best != null;
    case 'credits': return kit.g.credits >= (v as number);
    case 'money': return kit.g.money >= (v as number);
    case 'weather': return env.weather === v;
    case 'night': return env.night >= 0.4 === v;
    case 'clock': { const [a, b] = (v as [string, string]).map(minutes), t = env.clockMinutes; return a <= b ? t >= a && t < b : t >= a || t < b; }
    case 'warning': return between(kit.warning.level, v as object);
    case 'inside': return checkInside(kit, v);
    case 'surface': return kit.s.world.ground(p.x, p.z, p.y)?.surface === v;
    case 'seat': { const s = kit.body.me().vehicle; return v === 'foot' ? s === null : v === 'vehicle' ? s !== null : s !== null && kit.s.entities.get(s)?.archetype === v; }
    case 'riding': return kit.body.mount?.profile === v;
    case 'speed': return between(kit.body.speed(), v as object);
    case 'held': return kit.s.input.value(v as Key) > 0.5;
    case 'pressed': return kit.s.input.pressed(v as Key);
    default: throw new Error(`'${k}' only works inside a mission`);
  }
}

/** A gauge after a retry. A checkpoint reached with next to nothing left would be lost again at once, so a part of the start comes back. */
export const again = (saved: number, g: { value: number; max: number; good: boolean }): number => (g.good ? Math.max(saved, g.value * 0.6) : Math.min(saved, g.value + (g.max - g.value) * 0.4));

/** Runs one written mission: places the cast, follows the steps, and keeps rules, triggers and conversations going. */
export class Script implements Activity {
  readonly run: Run; readonly kit: Kit; readonly mission: Mission;
  readonly vars: Record<string, number>; readonly gauges = new Map<string, Gauge>(); readonly items = new Map<string, string>(); readonly photos = new Map<string, number>();
  readonly bonuses = new Map<string, BonusEarned>();
  readonly extraMarkers: Marker[] = [];
  /** Seconds added by actions, taken by the timer. */ extra = 0; left = Infinity; streak = 0; danger = Infinity; share: number | null = null;
  private readonly actors = new Map<string, Actor>(); private readonly cars = new Map<string, EntityId>(); /** People told to come along. */ private readonly company = new Map<string, Company>();
  private readonly always: Live[] = []; private live_: Live[] = [];
  private step: Step; private stepS = 0; private stillS = 0; private airS = 0; private flowS = 0;
  private events = new Map<EventName, number>(); private coming = new Map<EventName, number>();
  private readonly fired = new Map<object, number>(); private outcome: Outcome | null = null; private jump: string | null = null;
  private scene: { way: Point[]; look: Place; height: number; seconds: number; t: number } | null = null;
  view: { x: number; y: number; z: number; tx: number; ty: number; tz: number } | null = null;
  private inner: { activity: Activity; run: Run } | null = null; private askS = 0; private answered = false; private readonly off: (() => void)[] = [];

  constructor(run: Run, mission: Mission) {
    this.run = run; this.kit = run.kit; this.mission = mission; const saved = run.memory.script as Memory | undefined;
    this.vars = { ...mission.vars, ...saved?.vars };
    for (const [id, c] of Object.entries(mission.cast ?? {})) if (!c.later) this.enterCast(id);
    this.step = mission.steps.find((s) => s.id === saved?.step) ?? mission.steps[0];
    const on = <K extends keyof GameEvents>(k: K, f: (e: Readonly<GameEvents[K]>) => void): void => { this.off.push(this.kit.s.events.on(k, f)); }, me = this.kit.s.entities.playerId;
    on('entity.damaged', (e) => { if (e.source === me && e.cause === 'melee') this.note('shove'); if (e.target === me && e.amount > 0) this.note('hurt'); });
    on('vehicle.entered', (e) => { if (e.actor === me) this.note('enter'); }); on('vehicle.exited', (e) => { if (e.actor === me) this.note('exit'); });
    for (const r of mission.rules ?? []) this.always.push(MAKE[r.type](this, r));
    const sky = saved ? null : openingWeather(mission); if (sky && this.kit.s.environment.weather !== sky) this.kit.s.environment.setWeather(sky, 15);
    if (saved) {
      run.t = saved.t;
      run.extraS = saved.extraS ?? 0;
      for (const [id, v] of saved.gauges) { const g = this.gauges.get(id); if (g) g.value = again(v, g); }
      for (const [idx, left] of saved.timers ?? []) this.always[idx]?.restore?.(left);
      for (const [item, label] of saved.items ?? []) this.items.set(item, label);
      for (const [id, score] of saved.photos ?? []) this.photos.set(id, score);
      for (const [id, b] of saved.bonuses ?? []) this.bonuses.set(id, { ...b });
      this.kit.body.place(saved.at[0], saved.at[1], saved.yaw);
      this.gather(saved.people);
    }
    this.enter(this.step);
  }

  /** After a retry people stand where they stood at the checkpoint, and those who had left stay away. */
  private gather(people: Memory['people']): void {
    const { cast, s } = this.kit, there = new Set(people.map((p) => p.id)); for (const [id, a] of [...this.actors]) if (!there.has(id)) { cast.drop(a); this.actors.delete(id); }
    for (const p of people) {
      const a = this.actor(p.id);
      cast.jump(a, p.x, p.z, p.y + 0.5);
      a.staggerS = 0; a.fleeS = 0;
      if (p.yaw !== undefined) a.face = p.yaw;
      s.entities.mutate(a.id, 'script', (e) => { e.downedS = 0; if (p.yaw !== undefined) e.yaw = p.yaw; });
      if (p.follows) this.come([p.id], p.follows);
    }
  }
  trackCompany(id: string, c: Company): void { this.company.set(id, { ...c }); }
  untrackCompany(id: string): void { this.company.delete(id); }
  completeStep(): void {
    if (this.jump !== null) return;
    const i = this.mission.steps.indexOf(this.step);
    this.jump = this.step.next ?? this.mission.steps[i + 1]?.id ?? 'end';
  }
  private come(ids: readonly string[], c: Company): void {
    ids.forEach((id, i) => { this.company.set(id, { gap: c.gap + i * 0.8, speed: c.speed }); this.actor(id).brain = (_a, e) => { const p = this.me().position, dx = p.x - e.position.x, dz = p.z - e.position.z, d = Math.hypot(dx, dz); return d < c.gap + i * 0.8 ? { x: 0, z: 0 } : { x: (dx / d) * c.speed, z: (dz / d) * c.speed }; }; });
  }

  // ---- what rules and conditions read

  me(): Readonly<EntityState> { return this.kit.body.me(); }
  happened(e: EventName): number { return this.events.get(e) ?? 0; }
  note(e: EventName): void { this.coming.set(e, (this.coming.get(e) ?? 0) + 1); }
  actor(id: string): Actor { const a = this.live(id) ?? this.enterCast(id); if (!a) throw new Error(`${this.mission.id}: '${id}' is a vehicle, not a person`); return a; }
  live(id: string): Actor | null { const a = this.actors.get(id); return a && this.kit.cast.alive(a) ? a : null; }
  gaugeMax(id: string): number { return this.gauges.get(id)?.max ?? 100; }
  addGauge(id: string, d: number): void { const g = this.gauges.get(id); if (g) g.value = clamp(g.value + d, 0, g.max); }
  /** Nothing solid between two people. */
  clear(a: Readonly<Vec3>, b: Readonly<Vec3>): boolean { const d = Math.hypot(b.x - a.x, b.z - a.z); return d < 0.6 || this.kit.s.physics.sphereCast({ x: a.x, y: a.y + 1.4, z: a.z }, { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, 0.08, d, this.me().vehicle ?? undefined) > d - 0.4; }
  at(p: Place): Spot {
    if (typeof p !== 'string') return p;
    if (p === 'player') { const q = this.me().position; return [q.x, q.z]; }
    if (p.startsWith('@')) return this.mission.places![p.slice(1)];
    if (p.startsWith('#')) { const l = LANDMARKS[p.slice(1) as LandmarkKey]; return [l.x, l.z]; }
    const car = this.cars.get(p), e = car !== undefined ? this.kit.s.entities.get(car) : this.live(p) ? this.kit.cast.state(this.live(p)!) : null;
    return e ? [e.position.x, e.position.z] : this.at(this.mission.cast![p].at);
  }
  is(c: Condition): boolean {
    const [k, v] = Object.entries(c)[0] as [keyof Condition, unknown], a = v as { who?: string; to: Place; r: number; id: string; name: string; atLeast?: number; atMost?: number; is?: number };
    switch (k) {
      case 'all': return (v as Condition[]).every((x) => this.is(x));
      case 'any': return (v as Condition[]).some((x) => this.is(x));
      case 'not': return !this.is(v as Condition);
      case 'near': case 'far': { const p = this.at(a.who ?? 'player'), q = this.at(a.to), d = Math.hypot(p[0] - q[0], p[1] - q[1]); return k === 'near' ? d <= a.r : d > a.r; }
      case 'gauge': return between(this.gauges.get(a.id)?.value ?? 0, a);
      case 'var': { const x = this.vars[a.name] ?? 0; return a.is !== undefined ? x === a.is : between(x, a); }
      case 'after': return this.stepS >= (v as number);
      case 'left': return this.left <= (v as number);
      case 'still': return this.stillS >= (v as number);
      case 'airborne': return this.airS >= (v as number);
      case 'holding': return this.items.has(v as string);
      case 'event': return this.happened(v as EventName) > 0;
      case 'photo': return this.photos.has(v as string);
      case 'streak': return this.streak >= (v as number);
      case 'seat': { const car = this.cars.get(v as string); return car !== undefined ? this.me().vehicle === car : open(this.kit, c); }
      case 'inside': return checkInside(this.kit, v, (who) => {
        if (!who || who === 'player') { const me = this.me(); return { ...me.position, tags: me.tags }; }
        const actor = this.live(who); if (actor) { const e = this.kit.cast.state(actor); return { ...e.position, tags: e.tags }; }
        const q = this.at(who); return { x: q[0], y: this.kit.s.world.ground(q[0], q[1])?.y ?? 0, z: q[1] };
      }, (p) => this.at(p));
      default: return open(this.kit, c);
    }
  }

  // ---- what actions do

  fail(reason: string): void { this.outcome ??= { ok: false, reason }; }
  private awardBonus(b: BonusGoal, stepId: string): void {
    if (this.bonuses.has(b.id)) return;
    const money = b.money ?? 0, gold = b.gold ?? 0;
    this.bonuses.set(b.id, { label: b.label, money, gold, stepId });
    this.kit.voice.toast('보너스 달성!', `${b.label}${money > 0 ? ` (+${money.toLocaleString('ko-KR')}원)` : ''}`, 'good', 4);
    if (b.line) this.kit.voice.say([b.line]);
    if (b.do) this.do(b.do);
  }
  private checkBonuses(s: Step, phase: 'live' | 'leave'): void {
    for (const b of s.bonus ?? []) {
      if ((b.on ?? 'live') !== phase || this.bonuses.has(b.id)) continue;
      if (this.is(b.when)) this.awardBonus(b, s.id);
    }
  }
  private finish(): void {
    this.checkBonuses(this.step, 'live');
    this.checkBonuses(this.step, 'leave');
    const { medal, reward } = this.mission, by = medal.by, shots = [...this.photos.values()];
    const rawScore = by === 'time' ? this.run.t : by.startsWith('gauge:') ? this.gauges.get(by.slice(6))?.value ?? 0 : this.vars[by.slice(4)] ?? 0;
    for (const f of reward.flags ?? []) this.kit.g.progress[`flag.${f}`] = 1;
    let bonusMoney = 0, bonusGold = 0;
    const notes: string[] = [...(reward.note ? [reward.note] : [])];
    for (const b of this.bonuses.values()) {
      bonusMoney += b.money; bonusGold += b.gold;
      notes.push(`보너스: ${b.label}${b.money > 0 ? ` (+${b.money.toLocaleString('ko-KR')}원)` : ''}`);
    }
    for (const br of reward.branches ?? []) {
      if (!this.is(br.when)) continue;
      if (br.money) bonusMoney += br.money;
      for (const f of br.flags ?? []) this.kit.g.progress[`flag.${f}`] = 1;
      if (br.note) notes.push(br.note);
    }
    if (shots.length) notes.push(`사진 평균 ${Math.round(shots.reduce((a, b) => a + b, 0) / shots.length)}점`);
    const score = bonusGold === 0 ? rawScore : medal.better === 'low' ? Math.max(0, rawScore - bonusGold) : medal.unit === '%' ? Math.min(100, rawScore + bonusGold) : rawScore + bonusGold;
    this.outcome ??= { ok: true, score, ...(bonusMoney > 0 ? { bonus: bonusMoney } : {}), notes };
  }
  do(list: readonly Action[]): void { for (const a of list) { if (this.outcome) return; this.act(a); } }
  private act(a: Action): void {
    const [k, v] = Object.entries(a)[0] as [keyof Action, unknown], { kit } = this, { voice, body, s } = kit, o = v as Args & { who: string; to: string };
    const ids = (Array.isArray(v) ? v : (v as { who?: string[] }).who ?? []) as readonly string[];
    switch (k) {
      case 'say': voice.say(v as readonly Line[]); break;
      case 'toast': voice.toast(o.title, o.body, (o.tone as 'good' | undefined) ?? 'info'); break;
      case 'set': Object.assign(this.vars, v); break;
      case 'add': for (const [n, d] of Object.entries(v as Record<string, number>)) this.vars[n] = (this.vars[n] ?? 0) + d; break;
      case 'gauge': for (const [n, d] of Object.entries(v as Record<string, number>)) this.addGauge(n, d); break;
      case 'flag':
        if (typeof v === 'string') kit.g.progress[`flag.${v}`] = 1;
        else { const fv = v as { name: string; value?: boolean }; if (fv.value === false) delete kit.g.progress[`flag.${fv.name}`]; else kit.g.progress[`flag.${fv.name}`] = 1; }
        break;
      case 'spawn': for (const id of ids) if (!this.live(id) && !this.cars.has(id)) this.enterCast(id); break;
      case 'remove': for (const id of ids) { const c = this.live(id); if (c) kit.cast.drop(c); this.actors.delete(id); this.company.delete(id); const car = this.cars.get(id); if (car !== undefined) { body.removeVehicle(car); this.cars.delete(id); } } break;
      case 'walk': this.walk(o.who, o.to, () => (o.speed as number | undefined) ?? this.mission.cast![o.who].speed ?? 1.4, () => { if (o.then) this.do(o.then); }); break;
      case 'follow': this.come(ids, { gap: (o.gap as number | undefined) ?? 1.4, speed: (o.speed as number | undefined) ?? 4.4 }); break;
      case 'stop': for (const id of ids) { this.company.delete(id); this.actor(id).brain = stand; } break;
      case 'face': { const c = this.actor(o.who), p = this.at(o.who), q = this.at(o.to); c.face = yawOf(q[0] - p[0], q[1] - p[1]); break; }
      case 'tag': s.entities.mutate(this.actor(o.who).id, 'script', (e) => { if (o.add) e.tags.add(o.add); if (o.remove) e.tags.delete(o.remove); }); break;
      case 'down': s.entities.mutate(this.actor(o.who).id, 'script', (e) => { e.downedS = o.seconds; }); break;
      case 'give': this.items.set(o.item, o.label); break;
      case 'drop': this.items.clear(); break;
      case 'crime': kit.crime(o.kind, o.points); break;
      case 'weather': s.environment.setWeather(o.to as 'rain', (o.seconds as number | undefined) ?? 6); break;
      case 'clock': s.environment.setClock(minutes(v as string)); break;
      case 'money': kit.pay(v as number, this.mission.id); break;
      case 'shot': { const q = v as { path: [number, number, number][]; look: Place; height?: number; seconds: number }; this.scene = { way: flightPath(q.path, s, 0), look: q.look, height: q.height ?? 1.5, seconds: q.seconds, t: 0 }; body.freeze(); break; }
      case 'startle': { const q = o.at ? this.at(o.at) : this.at('player'), at = { x: q[0], y: this.me().position.y, z: q[1] }; s.sim.startle(at, o.r, 1); s.events.emit('crowd.startled', { at, radius: o.r }); break; }
      case 'boost': body.boost(o.seconds, o.speed); break;
      case 'stumble': body.stumble(v as number); break;
      case 'hurt': kit.hurt(v as number, 'fall', null); break;
      case 'seat': this.seat(v as string); break;
      case 'place': { const q = this.at(o.to); body.place(q[0], q[1], (o.yaw as number | undefined) ?? this.me().yaw); break; }
      case 'freeze': if (v) body.freeze(); else body.unfreeze(); break;
      case 'time': this.extra += v as number; break;
      case 'random': { const d = choose(this, v as readonly Odds[]); if (d) this.do(d); break; }
      case 'if': if (this.is(o.when)) this.do(o.then); else if (o.else) this.do(o.else); break;
      case 'goto': this.jump = v as string; break;
      case 'fail': this.fail(v as string); break;
      case 'finish': this.finish(); break;
    }
  }
  private seat(id: string): void {
    const { body, s } = this.kit; if (!this.cars.has(id)) this.enterCast(id); let car = this.cars.get(id); if (car === undefined) throw new Error(`${this.mission.id}: '${id}' cannot be driven`);
    const v = s.entities.get(car), p = this.me().position;
    // After a retry the vehicle comes to the checkpoint.
    if (!v || Math.hypot(v.position.x - p.x, v.position.z - p.z) > 12) { if (v) body.removeVehicle(car); car = this.makeCar(id, [p.x, p.z], this.me().yaw); }
    body.sit(car);
  }
  private makeCar(id: string, at: Spot, yaw: number): EntityId { const car = this.kit.body.spawnVehicle(this.mission.cast![id].type as ArchetypeKey, at[0], at[1], yaw, ['own', ...(this.mission.cast![id].tags ?? [])]); this.cars.set(id, car); this.run.vehicles.push(car); return car; }
  private enterCast(id: string): Actor | null {
    const c = this.mission.cast![id], at = this.at(c.at), kind = ARCHETYPES[c.type as ArchetypeKey].kind, road = c.yaw === undefined && kind === EntityKind.Vehicle ? this.kit.s.world.nearestRoad(at[0], at[1], { drivable: true, maxDistance: 25 }) : null, yaw = c.yaw ?? (road ? yawOf(road.tangent.x, road.tangent.z) : 0);
    if (kind === EntityKind.Vehicle && !c.drive) { this.makeCar(id, at, yaw); return null; }
    const a = this.kit.cast.add(this.run.owner, c.type as ArchetypeKey, at[0], at[1], { yaw, ...(c.solid !== undefined ? { solid: c.solid } : {}), ...(c.brave ? { courage: 0 } : {}), tags: [`cast:${id}`, ...(c.name ? [`name:${c.name}`] : []), ...(c.tags ?? [])] });
    this.actors.set(id, a);
    if (c.patrol) { const stops = [at, ...c.patrol.map((p) => this.at(p))]; if (stops.length === 2) a.brain = pace({ x: stops[0][0], z: stops[0][1] }, { x: stops[1][0], z: stops[1][1] }, c.speed ?? 1.3, 0); else { let i = 1; const step = (): void => { this.walk(id, stops[i], () => c.speed ?? 1.3, () => { i = (i + 1) % stops.length; step(); }); }; step(); } }
    return a;
  }
  /** Along the walking or driving network, or straight when the target is close or off the network. */
  walk(id: string, to: Place, speed: () => number, done: () => void): void {
    this.company.delete(id);
    const a = this.actor(id), p = this.at(id), q = this.at(to), mode = ARCHETYPES[this.mission.cast![id].type as ArchetypeKey].kind === EntityKind.Vehicle ? 'drive' : 'walk';
    const way = Math.hypot(q[0] - p[0], q[1] - p[1]) > 8 ? this.kit.s.world.route({ x: p[0], y: 0, z: p[1] }, { x: q[0], y: 0, z: q[1] }, mode) : null, pts = way && way.length > 1 ? way : [{ x: p[0], y: 0, z: p[1] }, { x: q[0], y: 0, z: q[1] }];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.3) { done(); return; }
    a.brain = follow(new Track(pts), speed, 0, done);
  }

  // ---- the course of a mission

  private enter(s: Step): void {
    for (const l of this.live_) l.stop?.(); this.live_ = []; this.step = s; this.stepS = 0; this.flowS = 0; this.jump = null; this.askS = 0; this.answered = false;
    if (s.checkpoint) {
      const p = this.me().position;
      const timers: [number, number][] = [];
      this.always.forEach((l, idx) => { const v = l.save?.(); if (v !== undefined) timers.push([idx, v]); });
      this.run.memory.script = {
        step: s.id, vars: { ...this.vars }, at: [p.x, p.z], yaw: this.me().yaw, t: this.run.t, extraS: this.run.extraS,
        gauges: [...this.gauges].map(([id, g]) => [id, g.value]), timers,
        items: [...this.items.entries()], photos: [...this.photos.entries()],
        bonuses: [...this.bonuses.entries()].filter(([, b]) => b.stepId !== s.id),
        people: [...this.actors].flatMap(([id, a]) => {
          if (!this.kit.cast.alive(a)) return [];
          const st = this.kit.cast.state(a), q = st.position;
          return [{ id, x: q.x, y: q.y, z: q.z, yaw: st.yaw, follows: this.company.get(id) ?? null }];
        }),
      } satisfies Memory;
    }
    this.kit.s.events.emit('mission.changed', { id: this.mission.id, state: 'active', step: this.mission.steps.indexOf(s) });
    if (s.enter) this.do(s.enter); for (const r of s.rules ?? []) this.live_.push(MAKE[r.type](this, r));
    if (s.ask) this.kit.body.freeze();
    if (s.play) {
      const base = this.kit.content.activities.find((d) => d.id === s.play!.activity)!, o = (s.play.override ?? {}) as Partial<ActivityDef>, def = { ...base, ...o, params: { ...base.params, ...o.params }, lines: { ...base.lines, ...o.lines, fail: { ...base.lines.fail, ...o.lines?.fail } } };
      const run: Run = { kit: this.kit, def, stage: this.run.stage, owner: this.run.owner, t: 0, extraS: 0, retry: false, story: true, vehicles: this.run.vehicles, memory: {} };
      this.kit.voice.say(def.lines.start); this.inner = { run, activity: this.run.kinds![def.kind].create(run) };
    }
  }
  private advance(to: string | undefined): void {
    this.checkBonuses(this.step, 'live');
    this.checkBonuses(this.step, 'leave');
    if (this.step.leave && !this.jump) this.do(this.step.leave); if (this.outcome) return;
    if (this.step.ask) this.kit.body.unfreeze();
    const i = this.mission.steps.indexOf(this.step), next = to ?? this.step.next ?? this.mission.steps[i + 1]?.id ?? 'end';
    if (next === 'end') this.finish(); else this.enter(this.mission.steps.find((s) => s.id === next)!);
  }
  tick(dt: number): Outcome | null {
    const { kit, run } = this, { stage } = run, me = this.me(), s = this.step;
    this.events = this.coming; this.coming = new Map(); this.extraMarkers.length = 0; this.stepS += dt; kit.body.limit = Infinity;
    this.stillS = kit.body.speed() < 0.4 ? this.stillS + dt : 0; const c = kit.body.character(); this.airS = c && !c.grounded ? this.airS + dt : 0;
    if (kit.s.input.pressed('megaphone') || kit.s.input.pressed('roar')) this.note('shout'); if (kit.s.input.pressed('horn')) this.note('horn');
    if (this.scene) { this.film(dt); return null; }
    if (this.inner) return this.playInner(dt);
    for (const l of this.always) l.tick(dt); for (const l of this.live_) l.tick(dt);
    for (const t of [...(this.mission.on ?? []), ...(s.on ?? [])]) { const last = this.fired.get(t); if (last !== undefined && (t.again === undefined || run.t - last < t.again)) continue; if (this.is(t.when)) { this.fired.set(t, run.t); this.do(t.do); } }
    this.checkBonuses(s, 'live');
    if (s.ask) this.ask(s, dt);
    if (this.outcome) return this.outcome;
    if (this.jump) { const to = this.jump; this.checkBonuses(s, 'live'); this.checkBonuses(s, 'leave'); if (s.ask) kit.body.unfreeze(); if (to === 'end') this.finish(); else this.enter(this.mission.steps.find((x) => x.id === to)!); return this.outcome; }
    if (s.goal && this.is(s.goal)) { this.advance(undefined); return this.outcome; }
    this.show(stage, s);
    return this.outcome;
  }
  /** Rules stand still while a scene is shown. Space or E ends it. */
  private film(dt: number): void {
    const f = this.scene!, { s, body } = this.kit; f.t += dt;
    const u = Math.min(1, f.t / f.seconds), e = u * u * (3 - 2 * u) * (f.way.length - 1), i = Math.min(f.way.length - 2, Math.floor(e)), a = f.way[i], b = f.way[i + 1], k = e - i, q = this.at(f.look);
    this.view = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, tx: q[0], ty: (s.world.ground(q[0], q[1])?.y ?? this.me().position.y) + f.height, tz: q[1] };
    this.run.stage.hint = null; this.run.stage.objective = null;
    if (u < 1 && !(f.t > 0.4 && (s.input.pressed('jump') || s.input.pressed('interact')))) return;
    this.scene = null; this.view = null; if (!this.step.ask) body.unfreeze();
  }
  private show(stage: Run['stage'], s: Step): void {
    const escortTo = s.rules?.find((r) => r.type === 'escort')?.to as Place | undefined;
    const hints = [...this.live_, ...this.always].map((l) => l.hint?.()).filter((h): h is string => !!h), goal = s.to ?? (s.goal && 'near' in s.goal ? (s.goal.near as { to: Place }).to : escortTo);
    stage.objective = s.objective ?? null; stage.hint = hints.length ? hints.slice(0, 2).join('   ') : s.hint ?? null; stage.markers = this.extraMarkers;
    stage.goal = goal !== undefined ? { id: `${this.mission.id}:${s.id}`, kind: 'objective', at: this.at(goal), label: s.label ?? s.objective ?? this.mission.title, route: true } : null;
    // The question stands beside its answers from the first moment, also while earlier lines are still being spoken.
    if (s.ask && !this.answered) { const by = s.ask.who ? this.mission.cast![s.ask.who].name : undefined; stage.hint = [by ? `${by}: ${s.ask.text}` : s.ask.text, ...(s.hint ? [`(${s.hint})`] : [])].join('   '); }
    const shown = [...this.gauges.values()].filter((g) => g.show);
    // The HUD has one bar; further gauges are written beside the first until it can draw more.
    stage.gauge = shown.length ? { label: shown.map((g, i) => (i ? `${g.label} ${Math.round((g.value / g.max) * 100)}%` : g.label)).join(' · '), value: clamp(shown[0].value / shown[0].max, 0, 1), goodWhenHigh: shown[0].good } : this.share !== null ? { label: '함께 걷기', value: clamp(this.share, 0, 1), goodWhenHigh: true } : null;
    stage.actions = (s.talk ?? []).flatMap((t, i): Interactable[] => {
      if (!t.again && this.fired.has(t)) return []; if (t.when && !this.is(t.when)) return []; if (t.who && !this.live(t.who) && !this.cars.has(t.who)) return [];
      return [{ id: `talk:${i}`, at: this.at(t.who ?? t.at!), radius: t.r ?? 2.4, text: () => t.text, act: () => { this.fired.set(t, this.run.t); this.do(t.do); } }];
    });
    for (const [i, t] of (s.talk ?? []).entries()) if (stage.actions.some((a) => a.id === `talk:${i}`)) stage.markers.push({ id: `talk:${i}`, kind: 'objective', at: this.at(t.who ?? t.at!), label: t.text });
  }
  /** Up to three answers on A, W and D. */
  private ask(s: Step, dt: number): void {
    if (this.answered) return;
    const q = s.ask!, keys = q.answers.length === 2 ? (['moveLeft', 'moveRight'] as const) : (['moveLeft', 'moveForward', 'moveRight'] as const), names = q.answers.length === 2 ? ['A', 'D'] : ['A', 'W', 'D']; this.askS += dt;
    if (this.askS - dt === 0) this.kit.voice.say([[q.who ? this.mission.cast![q.who].name ?? null : null, q.text]]);
    this.run.stage.choice = { key: names.join(' · '), text: q.answers.map((a, i) => `${names[i]} ${a.text}`).join('   ') };
    const i = this.askS > 0.4 ? keys.findIndex((k) => this.kit.s.input.pressed(k)) : -1, end = (list: readonly Action[]): void => { this.run.stage.choice = null; this.kit.body.unfreeze(); this.answered = true; this.do(list); if (!this.jump && !this.outcome && !s.goal) this.advance(undefined); };
    if (i >= 0) end(q.answers[i].do); else if (q.seconds && this.askS > q.seconds) end(q.silence ?? q.answers[0].do);
  }
  private playInner(dt: number): Outcome | null {
    const { run, activity } = this.inner!; run.t += dt; let out = activity.tick(dt); const left = run.def.limitS + run.extraS - run.t;
    if (!out && run.def.limitS > 0) { run.stage.timer = { label: run.def.title, remainingS: Math.max(0, left), warnBelowS: run.def.warnBelowS }; if (left <= 0) out = activity.timeUp ? activity.timeUp() : { ok: false, reason: 'time' }; }
    if (!out) return null;
    activity.dispose?.(); this.inner = null; Object.assign(this.run.stage, emptyStage());
    if (out.ok) { this.kit.voice.say([[null, run.def.lines.success[0]]]); this.advance(undefined); } else if (this.step.play!.lost) { this.kit.voice.say([[null, run.def.lines.fail[out.reason] ?? run.def.title]]); this.advance(this.step.play!.lost); } else return { ok: false, reason: 'play' };
    return this.outcome;
  }
  resolve(dt: number): void {
    if (this.inner) { this.inner.activity.resolve?.(dt); return; }
    const { feel, cast, body, s } = this.kit, me = body.me();
    for (const m of feel.misses) { void m; this.note('miss'); }
    for (const b of feel.bumps) { this.note('bump'); if (me.vehicle !== null) continue; const o = s.entities.get(b.id); if (o) { cast.hit(b.id, { x: o.position.x - me.position.x, z: o.position.z - me.position.z }, clamp(b.speed * 0.6, 2, 5), 0, me.id); body.stumble(0.35); } }
    const c = body.character(); if (c && c.grounded && this.flowS > 0.35) this.note('land'); this.flowS = c && !c.grounded ? this.flowS + dt : 0;
  }
  collided(e: Readonly<GameEvents['vehicle.collided']>): void { if (this.inner) { this.inner.activity.collided?.(e); return; } if (e.vehicle === this.me().vehicle && joltOf(e.impulse, this.kit.s.entities.get(e.vehicle)!.archetype) > 1) this.note('crash'); }
  dispose(): void { for (const f of this.off) f(); if (this.inner) this.inner.activity.dispose?.(); for (const l of [...this.live_, ...this.always]) l.stop?.(); this.kit.body.limit = Infinity; this.kit.body.unfreeze(); }
}

/** Written missions look like any other activity to the rest of the game. */
export const script: ActivityKind = {
  spec: { mission: 'mission' },
  blocked(kit, def) { const m = def.params.mission as Mission; if (!m.repeat && kit.g.missions[m.id]?.best != null) return '이미 끝낸 일입니다'; return !m.when || open(kit, m.when) ? null : '아직 때가 아닙니다'; },
  create: (run) => new Script(run, run.def.params.mission as Mission),
};
