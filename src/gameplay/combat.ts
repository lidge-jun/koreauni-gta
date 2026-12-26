import { calmAction, heroAction } from '../actors/hero_moves.ts';
import type { HeroMove } from '../actors/hero_moves.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { GameEvents } from '../contracts/events.ts';
import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { isFiniteVec } from '../physics/vec.ts';
import { athleteOf } from '../physics/character.ts';
import type { Athlete } from '../physics/character.ts';
import { fxOf } from './combat_fx.ts';
import type { CombatFx, Thud } from './combat_fx.ts';
import { clamp, pick } from './kit.ts';
import type { Kit } from './kit.ts';

const TICK = 1 / 60, COOLDOWN_S = 0.55;
/** Landing faster than this hurts, m/s. */
export const SAFE_LANDING = 13;
const TARGETS = [EntityKind.Ped, EntityKind.Pursuer, EntityKind.Prop, EntityKind.Pickup] as const;
/** A run fast enough to put the shoulder into somebody, m/s. */
const TACKLE_FROM = 5.6;

export interface Strike {
  readonly move: HeroMove;
  /** seconds until it lands, until the next one may start, and until it is over */ readonly hitS: number; readonly nextS: number; readonly endS: number;
  /** metres; cosine of half the angle in front; most people it meets */ readonly reach: number; readonly cone: number; readonly most: number;
  /** speed the target leaves with, m/s along the ground and upwards; turns of its body, rad/s; seconds on the ground, 0 = it only staggers */ readonly speed: number; readonly up: number; readonly spin: number; readonly downS: number;
  /** Ticks for which both bodies stand still: 3 or 4, 50 or 67 ms. */ readonly stop: number; /** 0..1 how it looks and sounds */ readonly power: number; readonly sound: Thud;
}
const deg = (d: number): number => Math.cos((d * Math.PI) / 180);
/** One after the other: a quick hook, a straight that hurts the pride, and a spinning kick that ends the conversation. */
export const CHAIN: readonly Strike[] = [
  { move: 'jab', hitS: 0.085, nextS: 0.17, endS: 0.3, reach: 1.9, cone: deg(60), most: 1, speed: 3.6, up: 0, spin: 0, downS: 0, stop: 3, power: 0.34, sound: 'jab' },
  { move: 'cross', hitS: 0.12, nextS: 0.24, endS: 0.4, reach: 2, cone: deg(60), most: 1, speed: 5.6, up: 0, spin: 0, downS: 0, stop: 4, power: 0.6, sound: 'cross' },
  { move: 'kick', hitS: 0.2, nextS: 0.6, endS: 0.6, reach: 2.25, cone: deg(75), most: 3, speed: 8.2, up: 4.1, spin: 9.5, downS: 2, stop: 4, power: 1, sound: 'finish' },
];
export const TACKLE: Strike = { move: 'tackle', hitS: 0.07, nextS: 0.6, endS: 0.52, reach: 0, cone: 0, most: 4, speed: 9, up: 3.2, spin: 6, downS: 1.9, stop: 4, power: 0.92, sound: 'tackle' };
/** The legs go away under the body: little speed, a high fall. */
export const SWEEP: Strike = { move: 'sweep', hitS: 0, nextS: 0, endS: 0, reach: 0, cone: 0, most: 4, speed: 5, up: 3, spin: -7, downS: 1.7, stop: 3, power: 0.7, sound: 'sweep' };
/** The old push, still used on skates. Standing it makes people stagger, at speed it knocks them over. */
const PUSH: Strike = { ...CHAIN[0]!, move: 'none', hitS: 0, speed: 4.5, stop: 0, power: 0.3 }, CHECK: Strike = { ...PUSH, speed: 7.5, up: 1.8, spin: 3, downS: 2.4, power: 0.6, sound: 'tackle' };
/** Seconds a key press waits for its turn, seconds after a blow in which the next one still belongs to it, and seconds a tackle sweeps. */
/** A fist that is still on its way to somebody lands up to this much later, seconds. */
const LATE_S = 0.1;
const BUFFER_S = 0.3, WINDOW_S = 0.5, CHARGE_S = 0.36, CHARGE = 8.4;
/** The body turns to somebody within this distance and steps up to them. */
const SEEK = 3.5, ARM = 1.15;

/** Somebody was struck. src/gameplay/sandbox/reactions.ts lets them fly, fall, get up and have an opinion. */
export interface Blow { readonly id: EntityId; readonly by: EntityId; readonly dir: Readonly<{ x: number; z: number }>; readonly speed: number; readonly up: number; readonly spin: number; readonly downS: number; /** ticks the body stands still first */ readonly hold: number; readonly power: number; /** an accident: the body flies, but nobody takes it personally */ readonly accident: boolean }
export class Blows {
  private readonly ears = new Set<(b: Blow) => void>();
  on(f: (b: Blow) => void): () => void { this.ears.add(f); return () => { this.ears.delete(f); }; }
  emit(b: Blow): void { for (const f of this.ears) f(b); }
}
const known = new WeakMap<Kit, Blows>();
/** The line from the rules of a blow to what the street makes of it, one for every game. */
export const blowsOf = (kit: Kit): Blows => { let b = known.get(kit); if (!b) known.set(kit, (b = new Blows())); return b; };

const WALL = ['벽이 먼저 사과할 줄 알았습니다', '여기 원래 벽 있었습니까?', '시설과에 벽 이전을 건의해야겠어요', '방금 건 준비 운동입니다'] as const;
/** Health, blows, falls and traffic accidents. People are knocked over and get up again; nobody bleeds or dies. */
export class Combat {
  /** What is going on right now, for tests and the test interface. */ strike: Strike | null = null; /** place of the next blow in the chain */ chain = 0; /** People and things met by the current blow. */ landed = 0;
  readonly fx: CombatFx;
  private readonly kit: Kit;
  private wait = 0;
  private calmS = 0;
  private airborne = false;
  /** Seconds a press is still wanted. */ private asked = 0;
  private t = 0; private done = false; private aimed = false; private freeze = 0; private windowS = 0; private bumpS = 0; private slammed = -1; private handed = false; private run = 1;
  private readonly met = new Set<EntityId>();
  /** Fastest speed of the last few ticks, m/s: the crash itself has already slowed the vehicle. */ private pace = 0;
  private readonly found: EntityId[] = [];
  /** A second contact while rolling under the same car is part of the first impact. */
  private lastCar: EntityId | null = null;
  private struckAt = -Infinity;
  private readonly struck: Readonly<GameEvents['vehicle.collided']>[] = [];
  constructor(kit: Kit) { this.kit = kit; this.fx = fxOf(kit); }
  reset(): void { this.lastCar = null; this.struckAt = -Infinity; this.pace = 0; this.wait = this.calmS = this.asked = this.t = this.freeze = this.windowS = this.bumpS = 0; this.airborne = this.done = this.handed = false; this.strike = null; this.chain = this.landed = 0; this.slammed = -1; this.met.clear(); this.struck.length = 0; calmAction(); this.fx.reset(); }

  /** Phase 'script': remembers the key, because hand-overs from the simulation belong to 'resolve'. */
  tick(dt: number): void {
    const { kit } = this, me = kit.body.me();
    this.wait = Math.max(0, this.wait - dt); this.asked = Math.max(0, this.asked - dt); this.calmS += dt;
    if (kit.s.input.pressed('shove') && me.vehicle === null && me.downedS === 0) this.asked = BUFFER_S;
    if (me.downedS === 0 && me.health > 0 && me.health < me.maxHealth && this.calmS > (kit.has('cap.pajeon') ? 3 : 8)) kit.s.entities.mutate(me.id, 'script', (e) => { e.health = Math.min(e.maxHealth, e.health + 5 * dt); });
  }
  resolve(): void {
    const { kit } = this, me = kit.body.me();
    for (const e of this.struck.splice(0)) this.accident(e);
    this.pace = Math.max(kit.body.speed(), this.pace - 0.4);
    const c = kit.body.character();
    if (c && me.vehicle === null && me.authority === 'physics') {
      if (this.airborne && c.grounded && !kit.body.mount && c.landingSpeed > SAFE_LANDING) { kit.hurt((c.landingSpeed - SAFE_LANDING) * 7, 'fall', null); kit.body.stumble(0.5); }
      this.airborne = !c.grounded;
    } else this.airborne = false;
    const a = me.vehicle === null && me.authority === 'physics' ? athleteOf(c) : null; heroAction.driven = a !== null;
    if (a && c) { this.obstacles(a, me); this.fight(a, me, c.grounded, c.feel.state === 'slide' && c.feel.tip > 0.5); } else { this.stop(); if (this.asked > 0 && this.wait === 0 && me.vehicle === null) this.push(me); }
    this.fx.tick(TICK, a && c?.grounded ? clamp((kit.body.speed() - 5.2) / 2, 0, 1) : 0);
  }

  // ---- blows

  private stop(): void { this.strike = null; this.windowS = 0; this.chain = 0; this.freeze = 0; heroAction.rate = 1; this.met.clear(); if (heroAction.move !== 'none' || heroAction.guard > 0) { heroAction.move = 'none'; heroAction.guard = 0; } }
  /** The chain of blows on foot. Slides and charges sweep a box in front of the body, everything else asks once who stands there. */
  private fight(a: Athlete, me: Readonly<EntityState>, grounded: boolean, sliding: boolean): void {
    const { kit } = this, h = heroAction;
    if (me.downedS > 0 || kit.body.stumbleS > 0 || a.dazedS > 0) {
      this.asked = 0; if (this.strike || h.move === 'sweep' || this.freeze > 0 || h.guard > 0) this.stop();
      return;
    }
    if (this.freeze > 0) { this.freeze--; h.rate = 0; return; }
    h.rate = 1; const busy = a.vault !== null;
    if (sliding) { if (this.strike) this.stop(); if (h.move !== 'sweep') { h.move = 'sweep'; h.t = 0; this.landed = 0; this.met.clear(); } h.t += TICK; this.plough(a, me, SWEEP); return; }
    if (h.move === 'sweep') { h.move = 'none'; this.met.clear(); }
    const s = this.strike;
    if (s) {
      this.t += TICK; h.t = this.done || s === TACKLE ? this.t : Math.min(this.t, s.hitS); if (s === TACKLE) { if (this.t >= s.hitS && this.t < s.hitS + CHARGE_S) this.plough(a, me, s); } else if (!this.done && this.t >= s.hitS) this.done = this.meet(a, me, s, this.aimed && this.t < s.hitS + LATE_S);
      if (this.t >= s.endS || busy) { if (s === TACKLE && this.landed === 0 && !busy) { this.fx.miss(true); kit.body.stumble(0.18); } this.strike = null; if (h.move === s.move) h.move = 'none'; this.windowS = this.chain > 0 ? WINDOW_S : 0; if (this.chain === 0) this.wait = Math.max(this.wait, 0.12); }
    } else { this.windowS = Math.max(0, this.windowS - TICK); if (this.windowS === 0) this.chain = 0; }
    h.guard = clamp(h.guard + (this.strike || this.windowS > 0 ? 0.16 : -0.045), 0, 1);
    if (this.asked > 0 && !busy && this.wait === 0 && (!this.strike || (this.done && this.t >= this.strike.nextS))) this.start(a, me, grounded);
  }
  private start(a: Athlete, me: Readonly<EntityState>, grounded: boolean): void {
    const { kit } = this, speed = kit.body.speed(), fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), charge = grounded && speed > TACKLE_FROM && this.chain === 0; this.asked = 0; this.t = 0; this.done = false; this.landed = 0; this.met.clear();
    const s = this.strike = charge ? TACKLE : CHAIN[this.chain]!; Object.assign(heroAction, { move: s.move, t: 0, hit: s.hitS, length: s.endS, rate: 1 }); this.fx.sound('whoosh', s.power, me.position);
    if (charge) { const v = me.velocity, d = this.seek(me, v.x / speed, v.z / speed, 4.5, deg(35)); a.lunge(d?.x ?? v.x, d?.z ?? v.z, Math.max(CHARGE, speed * 1.08), s.hitS + CHARGE_S, s.endS, true); return; }
    this.chain = (this.chain + 1) % CHAIN.length;
    // Up to whoever is meant, close enough for the arm; without anybody a short step, so that the legs belong to it.
    const e = kit.s.camera.matrixWorld.elements, flat = Math.hypot(e[8]!, e[10]!) || 1, seen = (): ReturnType<Combat['seek']> => this.seek(me, -e[8]! / flat, -e[10]! / flat, SEEK, deg(40)), ahead = (): ReturnType<Combat['seek']> => this.seek(me, fx, fz, SEEK, deg(70));
    // Somebody who stands means whoever they look at, somebody who walks means whoever is in the way.
    const to = speed < 1.5 && s === CHAIN[0] ? seen() ?? ahead() : ahead() ?? seen(); this.aimed = to !== null; const step = to ? clamp((to.gap - ARM) / s.hitS, 0, 7.5) : Math.min(2.4, Math.max(speed * 0.5, s.move === 'kick' ? 1.3 : 0)); a.lunge(to?.x ?? fx, to?.z ?? fz, step, (s.move === 'kick' ? s.hitS * 1.4 : s.hitS) + (to && to.gap > s.reach ? LATE_S : 0), s.endS);
  }
  /** Who is meant: the nearest one, but better straight ahead than to the side. */
  private seek(me: Readonly<EntityState>, fx: number, fz: number, reach: number, cone: number): { x: number; z: number; gap: number } | null {
    const { entities } = this.kit.s; let best: { x: number; z: number; gap: number } | null = null, least = Infinity; entities.query(me.position.x, me.position.z, reach, [EntityKind.Ped, EntityKind.Pursuer], this.found);
    for (const id of this.found) { const o = entities.get(id)!, x = o.position.x - me.position.x, z = o.position.z - me.position.z, d = Math.hypot(x, z), c = d < 0.05 ? 1 : (x * fx + z * fz) / d; if (o.downedS > 0 || c < cone || Math.abs(o.position.y - me.position.y) > 1.5) continue; const cost = d + (1 - c) * 2.5; if (cost < least) { least = cost; best = { x: x || fx * 0.01, z: z || fz * 0.01, gap: d }; } }
    return best;
  }
  /** Everybody and everything in front, the nearest first. wait: nobody there yet is no miss. True when the blow is over. */
  private meet(a: Athlete, me: Readonly<EntityState>, s: Strike, wait: boolean): boolean {
    const { entities } = this.kit.s, fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), near: { id: EntityId; d: number }[] = []; entities.query(me.position.x, me.position.z, s.reach, TARGETS, this.found);
    for (const id of this.found) {
      const o = entities.get(id)!, dx = o.position.x - me.position.x, dz = o.position.z - me.position.z, d = Math.hypot(dx, dz);
      if ((o.kind === EntityKind.Pickup && o.authority !== 'physics') || o.downedS > 0 || Math.abs(o.position.y - me.position.y) > 1.5 || (d > 0.4 && (dx * fx + dz * fz) / d < s.cone)) continue; near.push({ id, d });
    }
    if (near.length === 0 && wait) return false; near.sort((p, q) => p.d - q.d || p.id - q.id); let n = 0; for (const { id } of near) { if (n >= s.most) break; const o = entities.get(id)!, dx = o.position.x - me.position.x, dz = o.position.z - me.position.z, l = Math.hypot(dx, dz) || 1; /* a kick carries people along its own way, a fist straight away from the shoulder */ if (this.hit(id, { x: dx / l + fx * 0.6, z: dz / l + fz * 0.6 }, s, me)) n++; }
    this.landed = n; if (n > 0) this.stand(a, s, fx, fz); else this.fx.miss(s.power > 0.5); return true;
  }
  /** Whoever gets into the way of legs or a shoulder is met once. */
  private plough(a: Athlete, me: Readonly<EntityState>, s: Strike): void {
    const box = a.sweep; if (!box) return; const { entities } = this.kit.s; entities.query(box.x, box.z, box.ahead + 0.6, TARGETS, this.found); let n = 0;
    for (const id of [...this.found]) {
      const o = entities.get(id)!; if (this.met.has(id) || this.met.size >= s.most || o.downedS > 0 || (o.kind === EntityKind.Pickup && o.authority !== 'physics') || Math.abs(o.position.y - me.position.y) > 1.2) continue;
      const x = o.position.x - box.x, z = o.position.z - box.z, along = x * box.dirX + z * box.dirZ, across = x * box.dirZ - z * box.dirX; if (along < -box.behind || along > box.ahead || Math.abs(across) > box.half) continue;
      this.met.add(id); if (this.hit(id, { x: box.dirX + box.dirZ * across * 0.7, z: box.dirZ - box.dirX * across * 0.7 }, s, me)) n++;
    }
    if (n > 0) { this.landed += n; this.stand(a, s, box.dirX, box.dirZ); }
  }
  /** The blink in which a blow lands: nobody moves, then everything goes on. The picture is jolted against the way of the blow. */
  private stand(a: Athlete, s: Strike, x: number, z: number): void { this.freeze = s.stop; heroAction.rate = 0; a.hold(s.stop * TICK); a.jolt(-x * 40 * s.power, -z * 40 * s.power); }
  /** True when a person was met. Things only fly. */
  private hit(id: EntityId, dir: { x: number; z: number }, s: Strike, me: Readonly<EntityState>): boolean {
    const { kit } = this, o = kit.s.entities.get(id)!, l = Math.hypot(dir.x, dir.z) || 1, x = dir.x / l, z = dir.z / l;
    if (o.kind === EntityKind.Prop || o.kind === EntityKind.Pickup) { if (o.authority !== 'physics') return false; const j = 45 + 60 * s.power; kit.s.physics.impulse(id, { x: x * j, y: 12 + 18 * s.power, z: z * j }); this.fx.impact({ at: { x: o.position.x - x * 0.2, y: o.position.y + 0.2, z: o.position.z - z * 0.2 }, dir: { x, z }, power: s.power * 0.6, step: 0, sound: 'hand' }, false); return false; }
    // After a meal even the first push knocks people over.
    const strong = kit.body.strongS > 0, speed = s.speed * (strong ? 1.35 : 1), downS = strong ? Math.max(1.6, s.downS * 1.3) : s.downS, up = strong ? Math.max(2.4, s.up * 1.2) : s.up, down = downS > 0;
    if (!kit.cast.hit(id, { x, z }, speed, downS, me.id)) return false;
    const high = s === SWEEP ? 0.35 : s === TACKLE ? 1.15 : s.move === 'kick' ? 1.2 : 1.42, step = Math.max(0, CHAIN.indexOf(s)); this.fx.impact({ at: { x: o.position.x - x * 0.28, y: o.position.y + high, z: o.position.z - z * 0.28 }, dir: { x, z }, power: s.power, step, sound: s.sound }, true);
    kit.s.events.emit('entity.damaged', { target: id, source: me.id, amount: 0, cause: 'melee' });
    // Body checks belong to the game on the ice.
    if ([...o.tags].some((t) => t.startsWith('team:'))) return true;
    if (s.stop > 0 || down) blowsOf(kit).emit({ id, by: me.id, dir: { x, z }, speed, up, spin: s.spin * (this.run = -this.run), downS, hold: s.stop, power: s.power, accident: false });
    kit.crime('assault', o.kind === EntityKind.Pursuer && down ? 15 : 3);
    kit.voice.quip('행인', pick(kit.content.map.lines[down ? 'shove.down' : 'shove'], kit.rng), 6); return true;
  }
  /** On skates and in the air of a mission everything stays as it was: one push at once. */
  private push(me: Readonly<EntityState>): void {
    this.asked = 0; this.wait = COOLDOWN_S; const { kit } = this, { entities } = kit.s, fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), s = kit.body.speed() > TACKLE_FROM ? CHECK : PUSH; let best: EntityId | null = null, near = Infinity; entities.query(me.position.x, me.position.z, s.reach, TARGETS, this.found);
    for (const id of this.found) { const o = entities.get(id)!, dx = o.position.x - me.position.x, dz = o.position.z - me.position.z, d = Math.hypot(dx, dz); if ((o.kind === EntityKind.Pickup && o.authority !== 'physics') || o.downedS > 0 || Math.abs(o.position.y - me.position.y) > 1.5 || d >= near || (d > 0.4 && (dx * fx + dz * fz) / d < s.cone)) continue; near = d; best = id; }
    if (best !== null) {
      const o = entities.get(best)!, x = o.position.x - me.position.x, z = o.position.z - me.position.z;
      this.hit(best, Math.hypot(x, z) > 0.01 ? { x, z } : { x: fx, z: fz }, s, me);
    }
  }

  // ---- walls to run into and walls to go over

  private obstacles(a: Athlete, me: Readonly<EntityState>): void {
    const h = heroAction, v = a.vault, { kit } = this;
    if (v) {
      if (h.move !== 'vault') { this.stop(); h.move = 'vault'; this.handed = false; } h.u = v.t; h.handY = v.top - me.position.y; h.handZ = (v.x - me.position.x) * v.dirX + (v.z - me.position.z) * v.dirZ;
      if (!this.handed && v.t > 0.3) { this.handed = true; this.fx.hand({ x: v.x, y: v.top, z: v.z }); }
    } else if (h.move === 'vault') h.move = 'none';
    const s = a.slam;
    if (s && s.tick !== this.slammed) { this.slammed = s.tick; this.stop(); this.asked = 0; kit.body.boostS = 0; this.bumpS = 0.62; Object.assign(h, { move: 'bump', t: 0, hit: 0.05, length: 0.62, rate: 1 }); const k = clamp((s.speed - 4) / 4.5, 0.3, 1); this.fx.slam(me.position, s, k); a.jolt(s.x * 35 * k, s.z * 35 * k); if (kit.rng() < 0.6) kit.voice.quip('나', pick(WALL, kit.rng), 25); }
    if (h.move === 'bump') { this.bumpS -= TICK; h.t += TICK; if (this.bumpS <= 0 || me.downedS > 0) h.move = 'none'; }
  }

  collided(e: Readonly<GameEvents['vehicle.collided']>): void {
    if (Number.isFinite(e.impulse) && e.impulse > 0 && isFiniteVec(e.at)) this.struck.push(e);
  }
  private accident(e: Readonly<GameEvents['vehicle.collided']>): void {
    const { kit } = this, me = kit.body.me(), v = kit.s.entities.get(e.vehicle);
    if (!v) return;
    // Bumping is part of the game on the ice: skaters fall and laugh, nobody is hurt or reported.
    const rink = v.archetype === 'resurfacer' && kit.s.world.ground(v.position.x, v.position.z, v.position.y + 0.5)?.surface === 'ice';
    const mine = me.vehicle === e.vehicle, other = e.other === null ? null : kit.s.entities.get(e.other);
    if (other && (other.kind === EntityKind.Ped || other.kind === EntityKind.Pursuer)) {
      // Rapier measures relative closing speed at contact, before braking or rebound. The proxy mass matches the archetype.
      const mass = ARCHETYPES[other.archetype as ArchetypeKey]?.massKg;
      if (!mass || !isFiniteVec(v.velocity) || !isFiniteVec(v.position) || !Number.isFinite(v.yaw) || !isFiniteVec(other.position)) return;
      const closing = Math.min(26, e.impulse / mass);
      if (closing < 0.5) return;
      const speed = Math.hypot(v.velocity.x, v.velocity.z), dx = e.at.x - v.position.x, dz = e.at.z - v.position.z;
      const radial = Math.hypot(dx, dz);
      // Carry a centred hit straight ahead. Deflect a glancing hit towards the outside of the bumper.
      const ax = speed > 0.1 ? v.velocity.x / speed : -Math.sin(v.yaw), az = speed > 0.1 ? v.velocity.z / speed : -Math.cos(v.yaw);
      const side = clamp((dz * ax - dx * az) * 0.45, -0.65, 0.65);
      const away = radial > 0.1 && (speed < 0.1 || dx * ax + dz * az < 0)
        ? { x: dx / radial, z: dz / radial } : { x: ax - az * side, z: az + ax * side };
      const thrown = clamp(closing * 0.76, 0.6, 11), downS = closing > 3 ? clamp(1.05 + closing * 0.12, 1.5, 3.2) : 0;
      if (!kit.cast.hit(other.id, away, thrown, downS, mine ? me.id : null)) return;
      if (!rink) {
        const power = clamp(closing / 16, 0.15, 1);
        this.fx.collision(e.at, away, power, mine);
        blowsOf(kit).emit({ id: other.id, by: v.id, dir: away, speed: thrown, up: downS ? clamp(closing * 0.3, 1.4, 5) : 0,
          spin: Math.min(10, closing * 0.6) * (side < 0 ? -1 : 1), downS, hold: downS ? 2 : 0, power, accident: true });
      }
      if (!mine || rink) return;
      kit.crime('assault', other.kind === EntityKind.Pursuer ? 15 : 8);
      kit.voice.quip('행인', pick(kit.content.map.lines['hit.car'], kit.rng), 5);
    } else if (e.other === me.id) {
      // Impulse divided by the body mass is the speed the player was thrown to.
      const thrown = e.impulse / ARCHETYPES.player.massKg;
      if (thrown <= 2 || me.vehicle !== null || me.downedS > 0 || (this.lastCar === v.id && kit.timeS - this.struckAt < 0.75)) return;
      this.lastCar = v.id; this.struckAt = kit.timeS;
      this.fx.collision(e.at, me.velocity, clamp(thrown / 16, 0.25, 1), true);
      kit.hurt(clamp((thrown - 2) * 5, 4, 55), 'vehicle', e.vehicle); kit.body.stumble(0.6);
    } else if (mine && !rink) {
      // Nobody is thrown harder than the two bodies were closing in.
      const closing = this.pace + (other ? Math.hypot(other.velocity.x, other.velocity.z) : 0) + 1, jolt = Math.min(joltOf(e.impulse, v.archetype), closing);
      if (jolt > 7) kit.hurt(clamp((jolt - 7) * 4, 2, 35), 'vehicle', e.vehicle);
      if (jolt > 4) kit.crime('property', 4);
    }
  }
  /** Any damage to the player arrives here through 'entity.damaged'. */
  damaged(e: Readonly<GameEvents['entity.damaged']>): void {
    const { kit } = this, me = kit.body.me();
    if (e.target !== me.id || e.amount <= 0 || me.downedS > 0) return;
    this.calmS = 0;
    if (e.cause === 'fall' && kit.body.guard) { kit.body.guard = false; kit.s.entities.mutate(me.id, 'script', (s) => { s.downedS = 0; }); kit.voice.toast('든든함', '밥심으로 넘어짐을 막았습니다', 'good', 3); return; }
    const left = Math.max(0, me.health - e.amount);
    kit.s.entities.mutate(me.id, 'script', (s) => { s.health = left; });
    if (left > 0) return;
    kit.s.entities.mutate(me.id, 'script', (s) => { s.downedS = 3; });
    kit.s.events.emit('entity.downed', { id: me.id, by: e.source });
  }
}
/** Change of speed that a crash caused, m/s. */
export const joltOf = (impulse: number, archetype: string): number => impulse / (ARCHETYPES[archetype as ArchetypeKey].massKg + 70);
