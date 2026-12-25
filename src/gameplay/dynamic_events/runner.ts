import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { HudState } from '../../contracts/hud.ts';
import { yawOf } from '../../contracts/math.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { cue } from '../../audio/cues.ts';
import { follow, pace, stand, walkTo } from '../cast.ts';
import type { Actor, Brain } from '../cast.ts';
import type { Line } from '../content.ts';
import { clamp, pick } from '../kit.ts';
import type { Interactable, Kit } from '../kit.ts';
import { Track } from '../track.ts';
import { isCritter } from './catalog.ts';
import type { EventDef, PropKind, StepDef, StepKind, StepOf } from './catalog.ts';
import type { Prop, PropList } from './props.ts';

type XZ = { x: number; z: number };
export interface EventStage { goal: string | null; hint: string | null; timer: HudState['timer']; gauge: HudState['gauge']; target: { at: XZ; label: string; mode?: 'walk' | 'drive' } | null; actions: Interactable[] }
const emptyStage = (): EventStage => ({ goal: null, hint: null, timer: null, gauge: null, target: null, actions: [] });
export interface Bubble { who: string; text: string; leftS: number }
export type Outcome = { ok: true; /** 0..1 on top of the reward */ bonus: number; rough: boolean } | { ok: false; reason: string };
/** One task. tick returns true when it is done, or the reason why it failed. */
interface Play {
  tick(dt: number): true | string | null;
  /** The player shoved or ran over somebody. False: that person had nothing to do with it. */ struck?(who: string, down: boolean): boolean;
  loud?(at: XZ, radius: number): void; honk?(at: XZ): void; end?(): void;
}
/** An animal or a wheelchair. Pickups, because the simulation refuses to run next to bodies that ARCHETYPES does not know. */
class Critter {
  readonly id: EntityId; readonly prop: Prop; carried = false; private readonly kit: Kit;
  constructor(kit: Kit, props: PropList, owner: string, kind: 'cat' | 'wheelchair', coat: Prop['coat'], at: XZ, yaw: number) {
    this.kit = kit; const g = kit.s.world.ground(at.x, at.z); if (!g) throw new Error(`${owner}: no ground at ${at.x}, ${at.z}`);
    this.id = kit.s.entities.spawn(EntityKind.Pickup, { authority: 'script', archetype: `event.${kind}`, position: { x: at.x, y: g.y, z: at.z }, yaw, tags: new Set(['mission', 'event', kind]) }); this.prop = props.hold(owner, kind, this.id, coat);
  }
  get at(): Vec3 { return this.kit.s.entities.get(this.id)!.position; }
  go(v: XZ, dt: number, face: number | null = null): void {
    const e = this.kit.s.entities.get(this.id); if (!e) return; const x = e.position.x + v.x * dt, z = e.position.z + v.z * dt, g = this.kit.s.world.ground(x, z, e.position.y + 0.5), moving = Math.hypot(v.x, v.z) > 0.05, to = face ?? (moving ? yawOf(v.x, v.z) : e.yaw), turn = Math.atan2(Math.sin(to - e.yaw), Math.cos(to - e.yaw));
    this.kit.s.entities.mutate(this.id, 'script', (q) => { q.velocity = g ? { x: v.x, y: 0, z: v.z } : { x: 0, y: 0, z: 0 }; if (g) q.position = { x, y: g.y, z }; q.yaw += clamp(turn, -8 * dt, 8 * dt); });
  }
  put(p: Vec3, yaw: number): void { this.kit.s.entities.mutate(this.id, 'script', (q) => { q.velocity = { x: 0, y: 0, z: 0 }; q.position = { ...p }; q.yaw = yaw; }); }
  drop(): void { if (this.kit.s.entities.get(this.id)) this.kit.s.entities.despawn(this.id); }
}
const REACH = 2.3, SPRINT = 5.2, gap = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);
/** The walls and corners are where the player went round them: people who follow walk in the same footsteps. */
class Trail {
  private readonly points: XZ[] = [];
  mark(p: XZ): void { const l = this.points.at(-1); if (!l || gap(l, p) > 0.5) this.points.push({ x: p.x, z: p.z }); }
  follower(me: () => XZ, speed: () => number, keep: number): Brain {
    let i = 0; return (_a, e) => {
      const p = e.position, far = gap(p, me()); if (far <= keep) { i = Math.max(0, this.points.length - 1); return { x: 0, z: 0 }; }
      while (i < this.points.length - 1 && gap(this.points[i], p) < 0.6) i++; const to = i >= this.points.length - 1 ? me() : this.points[i], d = gap(to, p) || 1, v = Math.min(speed(), far * 2); return { x: ((to.x - p.x) / d) * v, z: ((to.z - p.z) / d) * v };
    };
  }
}

/** One event on the street, from the moment its people stand there until they have gone. */
export class EventRun {
  readonly def: EventDef; readonly owner: string; readonly kit: Kit; readonly props: PropList; stage: EventStage = emptyStage(); readonly bubbles: Bubble[] = [];
  phase: 'live' | 'engaged' | 'over' = 'live'; /** seconds since it began, since somebody stepped in, and since it ended */ t = 0; engagedS = 0; overS = 0; outcome: Outcome | null = null; /** The director has paid or taken note; an event may also end between two ticks, when somebody is hurt. */ settled = false;
  readonly actors = new Map<string, Actor>(); readonly critters = new Map<string, Critter>(); readonly vehicles: EntityId[] = []; index = -1; carrying: Prop | null = null; rough = false; /** Lost through bad manners in front of everybody, 0..0.5. */ shame = 0;
  private play: Play | null = null; private stepS = 0; private barkS = 1.5; private barkAt = 0; private bonus = 0; private bonuses = 0; private readonly ids = new Map<EntityId, string>();

  constructor(kit: Kit, def: EventDef, props: PropList) {
    this.kit = kit; this.def = def; this.owner = `event:${def.id}`; this.props = props;
    try { this.build(); this.next(); } catch (e) { this.clear(); throw e; }
  }
  // ---- places and people
  spot(n: string): XZ { return this.def.spots[n]; }
  /** Where somebody of the cast is now, or a spot. */
  where(n: string): XZ { const a = this.actors.get(n), e = a ? this.kit.s.entities.get(a.id) : null; return e?.position ?? (this.critters.has(n) ? this.critters.get(n)!.at : null) ?? this.def.spots[n] ?? this.def.spots[this.def.cast.find((c) => c.id === n)!.at]; }
  name(n: string): string { return this.def.cast.find((c) => c.id === n)?.name ?? this.def.title; }
  get start(): XZ { return this.spot(this.def.at); }
  get me() { return this.kit.body.me(); }
  whoIs(id: EntityId): string | null { return this.ids.get(id) ?? null; }
  /** Somebody of the cast vanished without the event: the game was set back. */
  get broken(): boolean { for (const [n, a] of this.actors) if (!this.kit.s.entities.get(a.id)) { void n; return true; } for (const c of this.critters.values()) if (!this.kit.s.entities.get(c.id)) return true; return false; }
  private yawTo(from: XZ, to: string | undefined, spare: number): number { const q = to === undefined ? null : this.def.spots[to] ?? this.def.spots[this.def.cast.find((c) => c.id === to)!.at]; return q && gap(q, from) > 0.05 ? yawOf(q.x - from.x, q.z - from.z) : spare; }
  private build(): void {
    const { kit, def, owner } = this, { cast } = kit;
    // Whoever only looks on lets people through: a pavement is two steps wide.
    const busy = new Set(def.steps.flatMap((q) => (q.do === 'talk' ? [q.with] : q.do === 'settle' || q.do === 'find' ? q.who : q.do === 'chase' ? [q.who] : [])));
    for (const c of def.cast) {
      const at = this.spot(c.at), yaw = this.yawTo(at, c.face, yawOf(this.start.x - at.x || 1, this.start.z - at.z));
      if (isCritter(c.as)) { const q = new Critter(kit, this.props, owner, c.as, c.coat ?? null, at, yaw); this.critters.set(c.id, q); this.ids.set(q.id, c.id); continue; }
      const vehicle = ARCHETYPES[c.as].kind === EntityKind.Vehicle, a = cast.add(owner, c.as, at.x, at.z, { yaw, solid: vehicle || busy.has(c.id), courage: 0, tags: ['event', ...(c.tags ?? [])] });
      if (c.pace !== undefined) { a.brain = pace(at, this.spot(c.pace), vehicle ? 2.5 : 1.15, kit.rng()); a.face = null; } this.actors.set(c.id, a); this.ids.set(a.id, c.id);
    }
    for (const p of def.props) {
      if (p.on !== undefined) { const id = this.actors.get(p.on)?.id ?? this.critters.get(p.on)!.id; this.props.hold(owner, p.kind, id); continue; }
      const at = this.spot(p.at!); this.props.stand(owner, p.kind, at.x, at.z, this.yawTo(at, p.face, 0), def.title, p.solid === true);
    }
  }
  /** A way on foot or by car through a list of spots. */
  track(from: XZ, spots: readonly string[], mode: 'walk' | 'drive'): Track {
    const pts: Vec3[] = []; let a = from;
    for (const n of spots) { const b = this.spot(n), r = gap(a, b) < 8 ? null : this.kit.s.world.route({ x: a.x, y: 0, z: a.z }, { x: b.x, y: 0, z: b.z }, mode); if (r && r.length > 1) pts.push(...r); else pts.push({ x: a.x, y: 0, z: a.z }); pts.push({ x: b.x, y: 0, z: b.z }); a = b; }
    // The network starts and ends beside the spots: leave out what would lead backwards first.
    if (pts.length > 2 && gap(from, pts[0]) > 0.5) pts.unshift({ x: from.x, y: 0, z: from.z }); return new Track(pts);
  }
  drop(n: string): void { const a = this.actors.get(n); if (a) { for (const p of [...this.props.of(this.owner)]) if (p.held === a.id) this.props.remove(p); this.kit.cast.drop(a); this.actors.delete(n); this.ids.delete(a.id); } }

  // ---- talk
  bubble(who: string, words: string, seconds = Math.max(2.6, 1.4 + words.length / 11)): void { const i = this.bubbles.findIndex((b) => b.who === who); if (i >= 0) this.bubbles.splice(i, 1); this.bubbles.push({ who, text: words, leftS: seconds }); }
  say(lines: readonly Line[], now = true): void { if (!lines.length) return; this.kit.voice.say(lines, now); for (const [speaker, words] of lines) { const c = this.def.cast.find((q) => q.name === speaker && (this.actors.has(q.id) || this.critters.has(q.id))); if (c) { this.bubble(c.id, words); break; } } }
  /** Somebody steps in: from now on the clock runs and the task is on screen. */
  engage(): void { if (this.phase !== 'live') return; this.phase = 'engaged'; this.engagedS = 0; this.stepS = 0; cue('offer'); }
  /** Quality of one step, 0..1; the average becomes extra pay. */
  score(v: number): void { this.bonus += clamp(v, 0, 1); this.bonuses++; }

  // ---- hands
  take(kind: PropKind): void { this.put(); this.carrying = this.props.hold(this.owner, kind, this.me.id); }
  put(): void { if (this.carrying) this.props.remove(this.carrying); this.carrying = null; }

  // ---- course
  get step(): StepDef | null { return this.def.steps[this.index] ?? null; }
  private next(): void {
    this.play?.end?.(); this.play = null; const before = this.step; if (before?.done) this.say(before.done); this.index++; this.stepS = 0; this.stage = emptyStage(); const q = this.step;
    if (!q) { this.finish({ ok: true, bonus: this.bonuses ? (this.bonus / this.bonuses) * (1 - this.shame) : 0, rough: this.rough }); return; }
    if (q.say) this.say(q.say, !before?.done); this.play = (PLAYS[q.do] as (r: EventRun, q: StepDef) => Play)(this, q);
  }
  finish(o: Outcome): void { if (this.phase === 'over') return; this.play?.end?.(); this.play = null; this.phase = 'over'; this.outcome = o; this.overS = 0; this.put(); this.kit.body.limit = Infinity; this.stage = emptyStage(); for (const c of this.critters.values()) c.carried = false; }
  tick(dt: number): void {
    this.t += dt; for (let i = this.bubbles.length - 1; i >= 0; i--) if ((this.bubbles[i].leftS -= dt) <= 0) this.bubbles.splice(i, 1);
    for (const p of this.props.of(this.owner)) p.happyS = Math.max(0, p.happyS - dt);
    if (this.phase === 'over') { this.overS += dt; return; }
    if (this.phase === 'live') { if ((this.barkS -= dt) <= 0) { const [who, words] = this.def.barks[this.barkAt++ % this.def.barks.length]; if (this.actors.has(who) || this.critters.has(who)) this.bubble(who, words, 3.4); this.barkS = 5.5; } } else { this.engagedS += dt; this.stepS += dt; }
    const q = this.step!, play = this.play!; this.stage.goal = q.goal; this.stage.hint = q.hint ?? null; this.stage.actions = []; this.stage.target = null; const r = play.tick(dt);
    if (r === true) { this.next(); return; } if (typeof r === 'string') { this.finish({ ok: false, reason: r }); return; }
    if (q.limitS !== undefined && this.phase === 'engaged') { const left = q.limitS - this.stepS; this.stage.timer = { label: this.def.title, remainingS: Math.max(0, left), warnBelowS: Math.min(10, q.limitS * 0.3) }; if (left <= 0) this.finish({ ok: false, reason: 'time' }); }
  }
  // ---- what the game reports
  struck(id: EntityId, down: boolean): void {
    const who = this.ids.get(id); if (who === undefined || this.phase === 'over') return; if (this.play?.struck?.(who, down)) return;
    this.say([this.def.fail.hurt]); this.finish({ ok: false, reason: 'hurt' });
  }
  loud(at: XZ, radius: number): void { if (this.phase !== 'over' && gap(at, this.me.position) < 12) this.play?.loud?.(at, radius); }
  honk(at: XZ): void { if (this.phase !== 'over') this.play?.honk?.(at); }
  /** A crime in plain sight of the people here. */
  witness(at: XZ): boolean { const a = this.actors.values().next(); if (this.phase === 'over' || this.shame >= 0.5 || a.done || gap(this.start, at) > 28 || this.step?.do === 'settle' || this.step?.do === 'chase') return false; this.shame += 0.25; const who = [...this.actors.keys()].find((n) => this.def.cast.find((c) => c.id === n)?.name && ARCHETYPES[this.kit.cast.state(this.actors.get(n)!).archetype as 'taxi'].kind === EntityKind.Ped); if (who) this.bubble(who, '어머, 방금 저거 봤어?'); return true; }
  clear(): void { this.play?.end?.(); this.play = null; this.put(); this.kit.cast.clear(this.owner); for (const c of this.critters.values()) c.drop(); this.props.clear(this.owner); this.actors.clear(); this.critters.clear(); this.ids.clear(); this.kit.body.limit = Infinity; }
}

// ---- the kinds of task
type Make<K extends StepKind> = (r: EventRun, q: StepOf<K>) => Play;
const act = (r: EventRun, id: string, at: XZ, radius: number, text: () => string | null, f: () => void): void => { r.stage.actions.push({ id: `${r.owner}:${id}`, at: [at.x, at.z], radius, text, act: () => { if (r.phase === 'over') return; r.engage(); f(); } }); };
const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;
/** Metres per second towards a point, slowing down on the last steps. */
const towards = (from: XZ, to: XZ, speed: number, stop: number): XZ => { const d = gap(from, to); if (d <= stop) return { x: 0, z: 0 }; const v = Math.min(speed, (d - stop) * 3 + 0.1); return { x: ((to.x - from.x) / d) * v, z: ((to.z - from.z) / d) * v }; };
const faceMe = (r: EventRun, who: string): void => { const a = r.actors.get(who); if (!a || ARCHETYPES[r.kit.cast.state(a).archetype as 'taxi'].kind !== EntityKind.Ped) return; const e = r.kit.cast.state(a).position, p = r.me.position; a.face = yawOf(p.x - e.x, p.z - e.z); };
/** Hands over at a door: E on foot, or a short stop beside it in a vehicle. */
function handOver(r: EventRun, id: string, at: XZ, ask: string, f: () => void): (dt: number) => void {
  let still = 0; return (dt) => {
    r.stage.target = { at, label: ask }; const me = r.me;
    if (me.vehicle === null) { still = 0; act(r, id, at, REACH, () => ask, f); return; }
    if (gap(me.position, at) < 9 && r.kit.body.speed() < 2.5) { r.stage.hint = '잠깐 멈춰 건네는 중'; if ((still += dt) > 0.7) { still = 0; r.engage(); f(); } } else still = 0;
  };
}

const talk: Make<'talk'> = (r, q) => {
  let n = 0; const times = q.times ?? 1; let waitS = 0;
  return { tick(dt) {
    waitS = Math.max(0, waitS - dt); if (n >= times) return true; const at = r.where(q.with); r.stage.target = { at, label: r.name(q.with) }; if (gap(at, r.me.position) < 5) faceMe(r, q.with);
    act(r, 'talk', at, REACH + (r.actors.get(q.with) ? 0.3 : 0), () => (waitS > 0 ? null : q.cost ? `${q.ask} ${won(q.cost)}` : q.ask), () => {
      if (waitS > 0) return; if (q.cost) { if (r.kit.g.money < q.cost) { r.say([[null, '지갑이 가볍습니다. 돈이 모자랍니다.']]); waitS = 1; return; } r.kit.pay(-q.cost, r.owner); }
      r.say([q.lines[n % q.lines.length]]); n++; waitS = 0.7; if (times > 1) r.score(1);
    });
    if (times > 1 && r.phase === 'engaged') r.stage.gauge = { label: '이야기', value: n / times, goodWhenHigh: true }; return null;
  } };
};
const collect = (r: EventRun, spots: readonly string[], prop: PropKind, ask: string, laying: boolean): Play => {
  const left = new Map(spots.map((n) => { const p = r.spot(n); return [n, laying ? null : r.props.stand(r.owner, prop, p.x, p.z, (p.x * 7.3 + p.z * 3.1) % 6.28)] as const; })), all = spots.length; if (laying) r.take(prop);
  return { tick() {
    if (left.size === 0) { r.put(); return true; } let near: string | null = null, d = Infinity;
    for (const n of left.keys()) { const at = r.spot(n), e = gap(at, r.me.position); if (e < d) { d = e; near = n; } act(r, n, at, 1.9, () => ask, () => { const p = left.get(n); if (!left.has(n)) return; if (p) r.props.remove(p); else { const y = r.me.yaw; r.props.stand(r.owner, prop, at.x, at.z, y); } left.delete(n); if (!laying && !r.carrying) r.take(prop); cue('select'); }); }
    r.stage.target = { at: r.spot(near!), label: ask }; r.stage.goal += ` ${all - left.size}/${all}`; return null;
  }, end() { for (const p of left.values()) if (p) r.props.remove(p); if (laying) r.put(); } };
};
const carry: Make<'carry'> = (r, q) => {
  let i = 0, whole = 1; const cat = [...r.critters.values()].find((c) => c.carried) ?? null; if (q.item) r.take(q.item);
  const give = q.to.map((n, k) => handOver(r, n, r.spot(n), q.ask, () => { if (i !== k) return; i++; cue('stamp'); if (i >= q.to.length) { r.put(); if (cat) { cat.carried = false; const p = r.spot(n), g = r.kit.s.world.ground(p.x, p.z); if (g) cat.put({ x: p.x, y: g.y, z: p.z }, 0); cat.prop.happyS = 6; } } }));
  return { tick(dt) {
    if (i >= q.to.length) { if (q.care) r.score(whole); return true; } if (cat) hug(r, cat);
    if (q.care && r.phase === 'engaged') {
      const v = r.kit.body.speed(); if (r.me.vehicle === null && v > SPRINT) whole -= q.care.run * dt; if (r.kit.feel.bumps.length > 0) { whole -= q.care.bump; r.kit.voice.quip('행인', '앗, 조심 좀 하세요!', 4); } if (r.me.vehicle !== null && Math.abs(r.kit.feel.side) > 6) whole -= q.care.run * dt;
      r.stage.gauge = { label: q.care.label, value: clamp(whole, 0, 1), goodWhenHigh: true }; if (whole <= 0) return 'broken';
    }
    give[i](dt); if (q.to.length > 1) r.stage.goal += ` ${i}/${q.to.length}`; return null;
  }, end() { r.put(); if (cat) cat.carried = false; } };
};
const hug = (r: EventRun, c: Critter): void => { c.put({ ...r.me.position }, r.me.yaw); if (c.prop.held !== r.me.id) c.prop.held = r.me.id; };
const haul: Make<'haul'> = (r, q) => {
  let done = 0, full = false; const stack: Prop[] = [], to = r.spot(q.to), from = r.spot(q.from);
  return { tick() {
    if (done >= q.count) return true; r.kit.body.limit = full ? q.pace : Infinity; r.stage.goal += ` ${done}/${q.count}`; r.stage.target = { at: full ? to : from, label: full ? q.ask : q.take };
    if (!full) act(r, 'take', from, REACH, () => q.take, () => { if (full) return; full = true; r.take(q.item); });
    else act(r, 'put', to, REACH, () => q.ask, () => { if (!full) return; full = false; r.put(); const k = stack.length; stack.push(r.props.stand(r.owner, q.item, to.x + ((k % 2) - 0.5) * 0.5, to.z + (Math.floor(k / 2) % 2) * 0.45, 0)); done++; cue('stamp'); });
    return null;
  }, end() { r.kit.body.limit = Infinity; r.put(); } };
};
const escort: Make<'escort'> = (r, q) => {
  const trail = new Trail(), to = r.spot(q.to), me = (): XZ => r.me.position; let lostS = 0, dry = 1, on = false, chair: Critter | null = null, sayS = 0;
  const begin = (): void => { on = true; if (q.push) return; q.who.forEach((n, i) => { const a = r.actors.get(n); if (!a) return; a.face = null; a.brain = trail.follower(me, () => q.pace, q.close ? 0.75 : 1.3 + i * 0.8); }); if (q.close) r.take('umbrella'); };
  if (q.push) chair = r.critters.get(q.who[0])!; else if (r.phase === 'engaged') begin();
  return { tick(dt) {
    if (!on) { const at = r.where(q.who[0]); r.stage.target = { at, label: r.name(q.who[0]) }; act(r, 'lead', at, REACH, () => (q.push ? '휠체어 밀기' : '같이 가기'), () => { if (!on) begin(); }); return null; }
    trail.mark(me()); r.stage.target = { at: to, label: r.def.title, mode: 'walk' }; const v = r.kit.body.speed(), here = gap(me(), to); sayS = Math.max(0, sayS - dt);
    if (chair && q.push) {
      const yaw = r.me.yaw, p = me(), ahead = { x: p.x - Math.sin(yaw) * 0.95, z: p.z - Math.cos(yaw) * 0.95 }, c = chair.at, d = { x: (ahead.x - c.x) / dt, z: (ahead.z - c.z) / dt }, l = Math.hypot(d.x, d.z), most = 9; if (r.me.vehicle !== null) return 'lost';
      chair.go(l > most ? { x: (d.x / l) * most, z: (d.z / l) * most } : d, dt, yaw); r.kit.body.limit = q.push.most + (r.kit.s.input.value('sprint') > 0.5 ? 2.4 : 0);
      if (v > q.push.most + 0.6) { dry -= dt * 0.13; if (sayS === 0) { sayS = 5; r.bubble(q.who[0], '아이고, 천천히. 바퀴보다 내 심장이 먼저 가네.'); } } if (r.kit.feel.bumps.length) dry -= 0.2; dry = Math.min(1, dry + dt * 0.012);
      r.stage.gauge = { label: q.push.label, value: clamp(dry, 0, 1), goodWhenHigh: true }; if (dry <= 0) return 'lost'; if (here < 3) { r.score(dry); return true; } return null;
    }
    const most = Math.max(...q.who.map((n) => gap(r.where(n), me())));
    if (q.close) { dry = clamp(dry + (most > q.close.withinM ? -dt / q.close.loseS : dt * 0.03), 0, 1); r.stage.gauge = { label: q.close.label, value: dry, goodWhenHigh: true }; if (dry <= 0) return 'lost'; }
    lostS = most > q.loseM ? lostS + dt : 0; if (lostS > 0) r.stage.hint = '너무 멀어졌습니다. 돌아가세요'; if (lostS > 5) return 'lost'; if (here < 3.5 && most < 7) { r.score(q.close ? dry : 1); return true; } return null;
  }, end() { r.kit.body.limit = Infinity; if (q.close) r.put(); for (const n of q.who) { const a = r.actors.get(n); if (a) a.brain = stand; } chair?.go({ x: 0, z: 0 }, 1 / 60); } };
};
const chase: Make<'chase'> = (r, q) => {
  let on = false, hits = 0, caught = false, away = 0, t = 0, looks = 0, downS = 0; let gone = false; const loot = r.props.of(r.owner).find((p) => p.held === r.actors.get(q.who)?.id) ?? null;
  return { tick(dt) {
    const a = r.actors.get(q.who); if (!a) return 'escaped'; const e = r.kit.cast.state(a), d = gap(e.position, r.me.position); r.stage.target = { at: e.position, label: r.name(q.who), mode: 'walk' };
    if (caught) { downS += dt; return downS > 0.6 ? true : null; }
    if (!on) { if (d > q.startM && r.phase === 'live') return null; on = true; r.engage(); a.face = null; const run = r.track(e.position, q.path, 'walk'); r.bubble(q.who, '걸음아 나 살려라!'); a.brain = follow(run, () => q.pace * (t > 14 ? 0.8 : t > 8 ? 0.9 : 1) * (e.downedS > 0 ? 0 : 1), 0, () => { gone = true; }); }
    t += dt; if ((looks += dt) > 6) { looks = 0; r.bubble(q.who, pick(['왜 따라와요!', '아 좀, 이거 가벼운 거예요!', '저 오늘 체력 좋거든요?'], r.kit.rng)); }
    r.stage.gauge = { label: '따라잡기', value: clamp(1 - d / q.loseM, 0, 1), goodWhenHigh: true }; away = d > q.loseM ? away + dt : 0; return gone || away > 3 ? 'escaped' : null;
  }, struck(who, down) {
    if (who !== q.who) return false; r.engage(); if (caught) return true; hits++; const a = r.actors.get(q.who)!;
    if (!down && hits < 2) { r.bubble(q.who, '으악, 잠깐만!'); return true; }
    caught = true; a.brain = stand; r.score(clamp(1.4 - t / 25, 0, 1)); if (!down) { const p = r.me.position, e = r.kit.cast.state(a).position; r.kit.cast.hit(a.id, { x: e.x - p.x, z: e.z - p.z }, 3, 2.5, null); } if (loot) r.props.remove(loot); return true;
  } };
};
const settle: Make<'settle'> = (r, q) => {
  let calm = 0, waitS = 0, idle = 0, last = ''; const hits = new Map<string, number>(), out = new Set<string>();
  return { tick(dt) {
    waitS = Math.max(0, waitS - dt); const up = q.who.filter((n) => !out.has(n) && r.actors.has(n)); if (calm >= q.talks) { r.score(1); for (const n of up) r.actors.get(n)!.brain = stand; return true; } if (up.length === 0) { r.rough = true; r.score(0.4); return true; }
    if (r.phase === 'engaged' && (idle += dt) > 9) { idle = 0; calm = Math.max(0, calm - 1); r.bubble(up[0], '아니 그러니까 네가 먼저!'); } let near = up[0], d = Infinity;
    // Whoever has just been heard lets the other one speak.
    for (const n of up) { const at = r.where(n), e = gap(at, r.me.position) + (n === last && up.length > 1 ? 4 : 0); if (e < d) { d = e; near = n; } if (n === last && up.length > 1) continue; act(r, n, at, 2.6, () => (waitS > 0 ? null : `${r.name(n)} ${q.ask}`), () => { if (waitS > 0) return; waitS = 0.9; idle = 0; last = n; r.say([q.lines[calm % q.lines.length]]); calm++; }); }
    r.stage.target = { at: r.where(near), label: r.name(near) }; r.stage.gauge = { label: '진정', value: calm / q.talks, goodWhenHigh: true }; return null;
  }, struck(who, down) {
    if (!q.who.includes(who)) return false; r.engage(); if (out.has(who)) return true; const n = (hits.get(who) ?? 0) + 1; hits.set(who, n); const a = r.actors.get(who)!;
    if (down || n >= 3) { out.add(who); a.brain = stand; if (!down) { const p = r.me.position, e = r.kit.cast.state(a).position; r.kit.cast.hit(a.id, { x: e.x - p.x, z: e.z - p.z }, 3, 6, null); } r.bubble(who, '아이고... 나 잔다.'); return true; }
    // A shove is answered with a shove.
    if (gap(r.where(who), r.me.position) < 2.6 && r.me.downedS === 0) { r.kit.hurt(6, 'melee', a.id); r.kit.body.stumble(0.35); } r.bubble(who, '어쭈? 지금 밀었어?'); return true;
  } };
};
const rhythm: Make<'rhythm'> = (r, q) => {
  let on = false, t = 0, i = 0, hit = 0, held = false; const at = r.spot(q.at), beat = (k: number): number => 1.6 + k * q.everyS;
  const strike = (wide: number): void => { if (!on || held || i >= q.beats) return; const off = Math.abs(t - beat(i)); if (off <= q.windowS * wide) { hit++; held = true; cue('snap'); r.bubble(r.def.barks[0][0], pick(['좋다!', '박자 좋고!', '한 번 더!'], r.kit.rng), 1.3); } else { cue('miss'); if (t < beat(i)) held = true; } };
  return { tick(dt) {
    r.stage.target = { at, label: r.def.title };
    if (!on) { act(r, 'begin', at, q.radius, () => q.ask, () => { on = true; t = 0; }); return null; }
    t += dt; if (i < q.beats && t > beat(i) + q.windowS) { i++; held = false; } const need = q.need - hit, left = q.beats - i; if (i >= q.beats) { r.score((hit - q.need) / Math.max(1, q.beats - q.need)); return need <= 0 ? true : 'offbeat'; } if (need > left) return 'offbeat';
    if (gap(r.me.position, at) > q.radius + 3) r.stage.hint = '너무 멀어 박자가 들리지 않습니다'; r.stage.goal += ` ${hit}/${q.need}`; const until = Math.abs(beat(i) - t); r.stage.gauge = { label: until <= q.windowS && !held ? '지금!' : '박자', value: clamp(1 - Math.max(0, until - q.windowS * 0.5) / q.everyS, 0, 1), goodWhenHigh: true };
    act(r, 'beat', at, q.radius + 1, () => (held ? null : until <= q.windowS ? '지금! 박수' : '박자에 맞춰 박수'), () => { strike(1); }); return null;
  }, loud() { if (!on) return; if (q.quiet) { hit = Math.max(0, hit - 2); r.say([[null, '병원입니다. 모두가 이쪽을 봅니다. 목소리를 낮추세요.']]); return; } if (q.shout) strike(1.6); } };
};
const signal: Make<'signal'> = (r, q) => {
  const at = r.spot(q.at); let on = false, t = 0, round = 0, bad = 0, crossing: string[] = [], crossS = 0, doneS = 0; const base = (k: number): number => q.groups.slice(0, k).reduce((n, g) => n + g.length, 0);
  const good = (): boolean => { const p = t % q.everyS; return p > q.everyS - q.windowS * 2; };
  return { tick(dt) {
    r.stage.target = { at, label: r.def.title }; if (!on) { act(r, 'begin', at, REACH + 0.6, () => q.ask, () => { on = true; t = 0; r.take('baton'); }); return null; }
    if (gap(r.me.position, at) > 7) r.stage.hint = '자리를 비우면 아무도 못 건넙니다';
    if (crossing.length) {
      crossS += dt; r.stage.gauge = { label: '건너는 중', value: clamp(crossS / 9, 0, 1), goodWhenHigh: true }; const k = base(round); const there = crossing.every((n, i) => !r.actors.has(n) || gap(r.where(n), r.spot(q.exits[k + i])) < 0.9); if (there || crossS > 22) { crossing = []; round++; t = 0; crossS = 0; cue('stamp'); } return null;
    }
    if (round >= q.groups.length) { if ((doneS += dt) < 0.8) return null; r.score(1 - bad / q.misses); return true; }
    t += dt; const p = (t % q.everyS) / q.everyS; r.stage.goal += ` ${round}/${q.groups.length}`; r.stage.gauge = { label: good() ? '차가 멈췄다!' : '차간 거리', value: good() ? 1 : p * 0.8, goodWhenHigh: true };
    act(r, 'wave', at, 5, () => (good() ? '지금! 건너세요 신호' : '정지 신호 (차가 멈추면)'), () => {
      if (crossing.length || round >= q.groups.length) return;
      if (!good()) { bad++; r.bubble(q.cars[bad % q.cars.length], '빵빵! 아직 가는 중이라고요!'); const c = r.actors.get(q.cars[bad % q.cars.length]); if (c) r.kit.s.events.emit('vehicle.honked', { vehicle: c.id, at: { ...r.kit.cast.state(c).position } }); t = 0; return; }
      const k = base(round); crossing = [...q.groups[round]]; crossS = 0; crossing.forEach((n, i) => { const a = r.actors.get(n), to = r.spot(q.exits[k + i]); if (a) { a.face = null; a.brain = walkTo(to.x, to.z, () => 1.9, 0.5); } }); r.bubble(crossing[0], '고맙습니다!');
    }); return bad >= q.misses ? 'jam' : null;
  }, end() { r.put(); } };
};
const flyers: Make<'flyers'> = (r, q) => {
  let mine = 0, theirs = 0, clock = 0; const left = new Set(q.who);
  return { tick(dt) {
    if (mine >= q.need) { r.score(1 - theirs / q.need); return true; } if (r.phase === 'engaged' && (clock += dt) >= q.rivalEveryS) { clock = 0; theirs++; if (theirs >= q.need) return 'rival'; }
    const me = r.me.position, v = r.kit.body.speed(); let near: string | null = null, d = Infinity;
    for (const n of left) {
      const a = r.actors.get(n); if (!a) continue; const at = r.where(n), e = gap(at, me); if (e < d) { d = e; near = n; }
      if (e < 4 && v > SPRINT && a.fleeS <= 0) { a.courage = 4; a.fleeS = 1.1; a.from = { x: me.x, z: me.z }; r.bubble(n, '왜, 왜 뛰어와요!'); continue; }
      if (a.fleeS <= 0) act(r, n, at, 2, () => q.ask, () => { if (!left.delete(n)) return; mine++; a.brain = stand; faceMe(r, n); r.props.hold(r.owner, 'flyers', a.id); r.bubble(n, pick(['오, 여기 가 볼게요.', '쿠폰도 있어요?', '마침 배고팠는데!'], r.kit.rng)); cue('stamp'); });
    }
    if (near) r.stage.target = { at: r.where(near), label: r.name(near) }; r.stage.goal += ` 나 ${mine} : 상대 ${theirs} (${q.need}장 먼저)`; r.stage.gauge = { label: '손님 마음', value: mine / q.need, goodWhenHigh: true }; return null;
  } };
};
const find: Make<'find'> = (r, q) => {
  const right = pick(q.who, r.kit.rng), asked = new Set<string>(); let going = false, arrived = false, t = 0;
  return { tick(dt) {
    if (going) { t += dt; const a = r.actors.get(right); r.stage.target = { at: r.where(q.car), label: r.name(q.car) }; r.stage.gauge = null; if (!a) return true; if (arrived || t > 25 || gap(r.where(right), r.where(q.car)) < 2.6) { r.drop(right); const c = r.actors.get(q.car); if (c) r.kit.s.entities.mutate(c.id, 'script', (e) => { e.tags.delete('parked'); e.tags.add('driven'); }); r.score(1 - (asked.size - 1) / q.who.length); return true; } return null; }
    let near: string | null = null, d = Infinity; for (const n of q.who) { if (asked.has(n) || !r.actors.has(n)) continue; const at = r.where(n), e = gap(at, r.me.position); if (e < d) { d = e; near = n; } if (e < 4) faceMe(r, n);
      act(r, n, at, REACH, () => q.ask, () => { if (asked.has(n) || going) return; asked.add(n); if (n !== right) { const [, words] = q.wrong[(asked.size - 1) % q.wrong.length]; r.say([[r.name(n), words]]); return; } r.say([[r.name(n), q.right[1]]]); going = true; const a = r.actors.get(n)!, c = r.where(q.car), from = r.where(n), way = r.kit.s.world.route({ x: from.x, y: 0, z: from.z }, { x: c.x, y: 0, z: c.z }, 'walk'); a.face = null; a.brain = follow(new Track([{ x: from.x, y: 0, z: from.z }, ...(way ?? []), { x: c.x, y: 0, z: c.z }]), () => 4.4, 0, () => { arrived = true; }); }); }
    if (near) r.stage.target = { at: r.where(near), label: r.name(near) }; r.stage.goal += ` (${asked.size}명에게 물어봄)`; return null;
  } };
};
const tame: Make<'tame'> = (r, q) => {
  let trust = 0, ready = false, sayS = 0; const c = r.critters.get(q.who)!;
  return { tick(dt) {
    if (c.carried) return true; sayS = Math.max(0, sayS - dt); const p = r.me.position, d = gap(p, c.at), v = r.kit.body.speed(); r.stage.target = { at: c.at, label: r.name(q.who) }; c.go({ x: 0, z: 0 }, dt, d < 7 ? yawOf(p.x - c.at.x, p.z - c.at.z) : null);
    if (d < 8 && v > 4) { trust = Math.max(0, trust - dt * 0.9); if (sayS === 0 && r.phase === 'engaged') { sayS = 4; r.bubble(q.who, '하악!'); } } else if (d < q.nearM && v < 1.6) { r.engage(); trust = Math.min(1, trust + dt / q.seconds); c.prop.happyS = Math.max(c.prop.happyS, 0.3); } if (trust >= 1) ready = true;
    r.stage.gauge = { label: '경계심 풀기', value: trust, goodWhenHigh: true }; if (ready) act(r, 'hug', c.at, q.nearM + 0.4, () => q.ask, () => { c.carried = true; cue('cat'); hug(r, c); }); else r.stage.hint = '달리지 말고 가까이 가서 가만히 기다리세요'; return null;
  } };
};
const animal: Make<'follow'> = (r, q) => {
  const c = r.critters.get(q.who)!, way = r.track(c.at, q.path, 'walk'); let s = 0, scares = 0, scareS = 0, lost = 0, calm = 0;
  return { tick(dt) {
    const p = r.me.position, d = gap(p, c.at), v = r.kit.body.speed(); r.stage.target = { at: c.at, label: r.name(q.who), mode: 'walk' }; if (r.phase === 'live') { if (d < 7) { r.engage(); r.bubble(q.who, '냐앙. (따라오든지)'); } else { c.go({ x: 0, z: 0 }, dt); return null; } }
    scareS = Math.max(0, scareS - dt); if (d < q.shyM && v > SPRINT && scareS === 0) { scares++; scareS = 3; r.bubble(q.who, '하악!'); if (scares >= 4) return 'lost'; }
    // It waits, but not next to somebody who is out of breath.
    const wait = d > 11 && scareS === 0, speed = wait ? 0 : scareS > 0 ? q.pace * 1.9 : q.pace; if (gap(c.at, way.at(s)) < 1.2) s = Math.min(way.length, s + speed * dt); c.go(wait ? { x: 0, z: 0 } : towards(c.at, way.at(Math.min(way.length, s + 0.7)), Math.max(speed, 0.1), 0.02), dt); calm += v < SPRINT ? dt : 0;
    lost = d > q.loseM ? lost + dt : 0; if (lost > 4) return 'lost'; r.stage.gauge = { label: '고양이의 믿음', value: 1 - scares / 4, goodWhenHigh: true }; if (s >= way.length - 0.8 && gap(p, c.at) < 6) { c.go({ x: 0, z: 0 }, dt); r.score(1 - scares / 4); return true; } return null;
  }, loud() { scares++; scareS = 3; } };
};
const shot: Make<'shot'> = (r, q) => {
  let got = 0, bad = 0, t = 0, waitS = 0; const mid = (): XZ => { const l = q.at.map((n) => r.where(n)); return { x: l.reduce((n, p) => n + p.x, 0) / l.length, z: l.reduce((n, p) => n + p.z, 0) / l.length }; };
  return { tick(dt) {
    if (got >= q.shots) { r.score(1 - bad / (q.misses + 1)); return true; } if (bad > q.misses) return 'blurred'; t += dt; waitS = Math.max(0, waitS - dt); const c = mid(), p = r.me.position, d = gap(c, p), e = r.kit.s.camera.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, facing = d > 0.1 ? (-(e[8] / l) * (c.x - p.x) - (e[10] / l) * (c.z - p.z)) / d : 0;
    if (r.phase === 'engaged' && !r.carrying) r.take('camera'); const place = d >= q.nearM && d <= q.farM, pose = 0.5 + 0.5 * Math.sin((t * Math.PI * 2) / 2.6), frame = place && facing > 0.86 ? 0.5 + 0.5 * pose : place ? 0.35 : 0.12; r.stage.target = { at: c, label: r.name(q.at[0]) };
    r.stage.gauge = { label: '구도', value: frame, goodWhenHigh: true }; r.stage.goal += ` ${got}/${q.shots}컷`; r.stage.hint = d < q.nearM ? '한 걸음 뒤로 물러나세요' : d > q.farM ? '조금 더 가까이' : facing <= 0.86 ? '화면 가운데에 사람을 담으세요' : '표정이 가장 좋을 때 누르세요';
    if (d < q.farM + 4) act(r, 'shutter', p, 1, () => (waitS > 0 ? null : q.ask), () => { if (waitS > 0) return; waitS = 0.8; cue('shutter'); if (frame >= 0.78) { got++; r.bubble(q.at[got % q.at.length], pick(['오, 잘 나왔다!', '한 장 더요!', '이거 프사 각이다.'], r.kit.rng)); } else { bad++; r.bubble(q.at[bad % q.at.length], pick(['눈 감았어요!', '흔들렸는데요?', '제 다리만 나왔어요.'], r.kit.rng)); } }); return null;
  }, end() { r.put(); } };
};
const drive: Make<'drive'> = (r, q) => {
  const at = r.spot(q.at), f = r.spot(q.face), ride = r.kit.body.spawnVehicle(q.vehicle, at.x, at.z, yawOf(f.x - at.x, f.z - at.z), ['own', 'event']); r.vehicles.push(ride); let i = 0, on = false, rivalDone = false, dropS = 0;
  return { tick(dt) {
    const { body, s, cast } = r.kit; if (rivalDone) return 'rival'; if (i >= q.to.length) return true;
    if (!body.driving) { const v = s.entities.get(ride), p = v?.position ?? at; r.stage.target = { at: p, label: ARCHETYPES[q.vehicle].label, mode: 'walk' }; r.stage.hint = `${ARCHETYPES[q.vehicle].label} 옆에서 E`; return null; }
    if (!on) { on = true; r.engage(); for (const n of q.passengers ?? []) r.drop(n); if (q.rival) { const a = r.actors.get(q.rival.who)!, way = r.track(cast.state(a).position, q.to, 'drive'); s.entities.mutate(a.id, 'script', (e) => { e.tags.delete('hazard'); e.tags.add('driven'); }); a.face = null; a.brain = follow(way, () => q.rival!.pace, 0, () => { rivalDone = true; }); } }
    const to = r.spot(q.to[i]), d = gap(r.me.position, to), last = i === q.to.length - 1; r.stage.target = { at: to, label: last ? '도착' : `경유 ${i + 1}`, mode: 'drive' }; r.stage.goal += ` ${i}/${q.to.length}`;
    if (d < q.radius) { if (last && body.speed() > 7) { r.stage.hint = '속도를 줄이세요'; dropS = 0; } else if (!last || (dropS += dt) > 0.3) { i++; dropS = 0; cue('stamp'); if (i >= q.to.length) r.score(0.7); else if (q.stops?.[i - 1]) r.say([q.stops[i - 1]]); } } return null;
  } };
};
const clearWay: Make<'clear'> = (r, q) => {
  const left = new Set(q.who), going = new Map<string, number>(); const move = (n: string): void => { if (!left.delete(n)) return; going.set(n, 0); const a = r.actors.get(n); if (!a) return; const to = r.spot(q.aside[q.who.indexOf(n)]); a.face = null; a.brain = walkTo(to.x, to.z, () => (ARCHETYPES[r.kit.cast.state(a).archetype as 'taxi'].kind === EntityKind.Vehicle ? 3.2 : 2), 0.6); r.kit.s.entities.mutate(a.id, 'script', (e) => { e.tags.delete('parked'); if (ARCHETYPES[e.archetype as 'taxi'].kind === EntityKind.Vehicle) e.tags.add('driven'); }); r.bubble(n, pick(['아, 비킬게요!', '구급차예요? 바로 뺍니다!', '죄송합니다, 몰랐어요!'], r.kit.rng)); cue('stamp'); };
  const all = (at: XZ, reach: number): void => { for (const n of [...left]) if (gap(r.where(n), at) < reach) { r.engage(); move(n); } };
  return { tick(dt) {
    for (const [n, t] of going) { if (t > 9 || gap(r.where(n), r.spot(q.aside[q.who.indexOf(n)])) < 0.9) going.delete(n); else going.set(n, t + dt); } if (left.size === 0 && going.size === 0) { r.score(1); return true; } let near: string | null = null, d = Infinity;
    for (const n of left) { const at = r.where(n), e = gap(at, r.me.position); if (e < d) { d = e; near = n; } act(r, n, at, 3.4, () => q.ask, () => { move(n); }); } if (near) r.stage.target = { at: r.where(near), label: r.name(near) }; r.stage.goal += ` ${q.who.length - left.size}/${q.who.length}`; return null;
  }, loud(at) { all(at, 12); }, honk(at) { if (gap(at, r.me.position) < 4) all(at, 16); } };
};
const move: Make<'move'> = (r, q) => {
  const a = r.actors.get(q.who); let done = false, t = 0; if (a) { const e = r.kit.cast.state(a), vehicle = ARCHETYPES[e.archetype as 'taxi'].kind === EntityKind.Vehicle; a.face = null; if (vehicle) r.kit.s.entities.mutate(a.id, 'script', (v) => { v.tags.delete('parked'); v.tags.delete('hazard'); v.tags.add('driven'); }); a.brain = follow(r.track(e.position, q.path, vehicle ? 'drive' : 'walk'), () => q.pace, 0, () => { done = true; }); }
  return { tick(dt) { r.stage.target = { at: r.where(q.who), label: r.name(q.who) }; return done || !a || (t += dt) > 30 ? true : null; }, end() { if (a) a.brain = stand; } };
};
const PLAYS: { [K in StepKind]: Make<K> } = { talk, gather: (r, q) => collect(r, q.items, q.prop, q.ask, false), place: (r, q) => collect(r, q.spots, q.prop, q.ask, true), carry, haul, escort, chase, settle, rhythm, signal, flyers, find, tame, follow: animal, shot, drive, clear: clearWay, move };
