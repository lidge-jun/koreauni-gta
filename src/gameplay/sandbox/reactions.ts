import { Behaviour } from '../../actors/agents.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind, indexOf, SIM_INDEX_LIMIT } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import { FIXED_DT } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { AGENT_WORDS, AgentWord } from '../../contracts/sim.ts';
import { stand } from '../cast.ts';
import type { Actor, Brain } from '../cast.ts';
import { blowsOf } from '../combat.ts';
import type { Blow } from '../combat.ts';
import { fxOf } from '../combat_fx.ts';
import type { CombatFx } from '../combat_fx.ts';
import { clamp, pick } from '../kit.ts';
import { athleteOf } from '../../physics/character.ts';
import type { Kit } from '../kit.ts';

/** Vehicles with this tag blink on both sides. The drawing in src/actors reads it. */
export const HAZARD = 'hazard';
/** Change of speed that throws a car of the traffic off its lane, and that sends its driver running, m/s. */
const RAMMED = 1.2, WRECKED = 9;
/** Cars that physics holds after a crash; the oldest goes back first. */
const MOST = 6;
/** Seconds that a rammed car stands with its lights blinking before it drives on, and metres at which nobody sees it go. */
const SHOCKED_S = 6, UNSEEN = 95;
const OWNER = 'street', FLEE = 5, HORN_REACH = 24;
interface Wreck { t: number; restS: number; dv: number; parked: boolean; steer: number; honks: number; empty: boolean }
interface Runner { actor: Actor; t: number }

// ---- people who were struck

/** Pull on a thrown body, m/s^2: a little less than on the player, so that a flight can be seen. */
const FALL_G = 15;
/** Metres within which people notice a fight, and seconds in which falls add up in their heads. */
const NOTICE = 13, HEAT_S = 25;
/** Points for a call to the campus guards. Together with the blow itself that is the first level of the pursuit. */
const REPORT_POINTS = 9, /** The same offence counts again after this long, see src/gameplay/warning.ts. */ AGAIN_S = 10.1, CALL_S = 2.8;
/** Seconds after a blow in which the simulation wants its agent back. Whoever flees or phones goes on by itself then. */
const OWN_S = 3.4;
const LINES = {
  flee: ['으악, 저 그냥 지나가던 사람이에요!', '살려 주세요, 내일 시험이에요!', '전과할게요! 전과한다고요!', '사람 살려! 학점도 살려!'],
  protest: ['저기요, 지금 뭐 하시는 거예요?', '학번 어떻게 되세요? 진짜로요.', '이거 새로 산 패딩인데요!', '저 이거 에브리타임에 올릴 거예요.', '사과 안 하세요? 저 시간 많아요.'],
  brave: ['저도 태권도 품띠입니다.', '이번엔 제 차례죠?', '교양 체육 A+의 힘을 보여 드리죠.'], even: ['이걸로 비긴 겁니다!', '정당방위 과제 제출했습니다.'],
  report: ['여보세요, 경비실이죠? 여기 사람이 날아다녀요.', '학생지원팀이죠? 과잠 입은 사람이요, 네, 지금도 있어요.'],
  gawk: ['헐, 방금 봤어?', '와, 저거 찍었어?', '영화 촬영인가 봐.', '괜찮으세요? 와, 멀리도 가셨네.'], wall: ['벽이… 여기 있었네요…', '벽보가 됐습니다…'],
} as const;
type Mood = 'flee' | 'protest' | 'brave' | 'report';
interface Tumble {
  readonly actor: Actor; readonly source: EntityId; /** ticks before it leaves the ground */ hold: number; vx: number; vz: number; up: number; /** metres above the ground */ h: number; spin: number; yaw: number;
  phase: 'air' | 'slide' | 'reel' | 'dodge'; bounced: boolean; splatted: boolean; carried: boolean; t: number; readonly power: number; readonly accident: boolean; /** when it was struck, seconds of the game */ readonly since: number; /** what is given back at the end */ readonly lift: number; readonly face: number | null; readonly gaze: boolean; x: number; z: number; dizzy: boolean;
}
interface Call { readonly by: EntityId; readonly at: { x: number; y: number; z: number }; inS: number; /** still on the phone: can be interrupted */ talking: number }
type Way = { x: number; z: number };

/** Bodies that fly, turn over, slide, hit walls and get up, and what they and the bystanders make of it. */
export class Knocked {
  readonly tumbles = new Map<EntityId, Tumble>(); readonly moods = new Map<EntityId, Mood>(); readonly calls: Call[] = [];
  private readonly kit: Kit; private readonly fx: CombatFx; private readonly found: EntityId[] = []; private readonly falls: number[] = []; private countedS = -99; private lookedS = -99;
  constructor(kit: Kit) { this.kit = kit; this.fx = fxOf(kit); }
  reset(): void { for (const [, t] of this.tumbles) this.settle(t); this.tumbles.clear(); this.moods.clear(); this.calls.length = this.falls.length = 0; this.countedS = this.lookedS = -99; }
  /** The rules count an offence once in ten seconds; a call that comes sooner would be lost. */
  counted(): void { if (this.kit.timeS - this.countedS >= AGAIN_S - 0.1) this.countedS = this.kit.timeS; }

  /** Phase 'resolve', right after the rules have moved the person into the hands of the cast. */
  struck(b: Blow): void { this.begin(b, false); }
  private begin(b: Blow, dodge: boolean): void {
    if (!Number.isFinite(b.speed + b.up + b.spin + b.downS + b.hold + b.power + b.dir.x + b.dir.z)) return;
    const { kit } = this, actor = kit.cast.get(b.id), s = kit.s.entities.get(b.id); if (!actor || !s) return; const l = Math.hypot(b.dir.x, b.dir.z) || 1, x = b.dir.x / l, z = b.dir.z / l, old = this.tumbles.get(b.id), flies = b.up > 0 && b.downS > 0;
    this.moods.delete(b.id); const cut = this.calls.findIndex((c) => c.by === b.id && c.talking > 0); if (cut >= 0) this.calls.splice(cut, 1);
    // Struck from behind or from the side, the body first turns the way it is thrown: it falls on its back.
    const t: Tumble = { actor, source: b.by, hold: b.hold, vx: x * b.speed, vz: z * b.speed, up: b.up, h: old?.h ?? 0, spin: b.spin, yaw: s.yaw, phase: dodge ? 'dodge' : flies ? 'air' : 'reel', bounced: false, splatted: false, carried: false, t: 0, power: b.power, accident: b.accident, since: kit.timeS, lift: old?.lift ?? actor.lift, face: old ? old.face : actor.face, gaze: old ? old.gaze : actor.gaze, x: s.position.x, z: s.position.z, dizzy: false };
    // Cast counts down while the picture is held. Preserve the full recovery interval after release.
    if (flies && b.hold > 0) kit.s.entities.mutate(b.id, 'script', (e) => { e.downedS += b.hold * FIXED_DT; });
    this.tumbles.set(b.id, t); actor.staggerS = flies ? 0.15 : 0.55 + b.hold * FIXED_DT; if (actor.borrowed) { actor.brain = stand; actor.leadS = 1; } if (b.accident || !flies) return;
    const now = kit.timeS; this.falls.push(now); while (this.falls.length && now - this.falls[0]! > HEAT_S) this.falls.shift(); this.crowd(s.position, actor);
  }
  /** Feel has already measured the closest pass and debounced the pair. Borrow only the pedestrian it named. */
  private dodge(): void {
    const { body, s, feel, cast } = this.kit;
    if (!feel.misses.length || !body.driving) return;
    const car = s.entities.get(body.me().vehicle!);
    if (!car) return;
    const speed = Math.hypot(car.velocity.x, car.velocity.z);
    if (!(speed > 5)) return;
    const rightX = -car.velocity.z / speed, rightZ = car.velocity.x / speed;
    for (const m of feel.misses) {
      if (m.kind !== EntityKind.Ped || m.gap > 1.2) continue;
      const e = s.entities.get(m.id);
      if (!e || e.authority !== 'sim' || e.downedS > 0 || e.vehicle !== null || cast.get(e.id) || e.tags.has('mission')) continue;
      const p = e.position, dx = p.x - car.position.x, dz = p.z - car.position.z;
      if (Math.abs(p.y - car.position.y) > 1.1 || Math.hypot(dx, dz) > 7) continue;
      const side = Math.sign(dx * rightX + dz * rightZ);
      if (!side) continue;
      const dir = { x: side * rightX, z: side * rightZ };
      const alarm = clamp((1.35 - m.gap) * speed / 14, 0.2, 1);
      // Cast damps pushes by exp(-5t), so v/5 bounds travel. Look before diving, including the middle of a kerb.
      const kick = 2 + 4 * alarm, reach = kick / 5 + 0.1;
      let clear = s.physics.sphereCast({ ...p, y: p.y + 0.85 }, { ...dir, y: 0 }, 0.28, reach, e.id) >= reach;
      for (let i = 1; clear && i <= 4; i++) {
        const d = reach * i / 4, g = s.world.ground(p.x + dir.x * d, p.z + dir.z * d, p.y + 0.3);
        clear = !!g && Math.abs(g.y - p.y) < 0.35 && g.normal.y >= 0.7;
      }
      // A blocked escape becomes a flinch in place. A near miss never damages, reports or downs anybody.
      const push = clear ? kick : 0;
      if (!cast.hit(e.id, dir, push, 0, null)) continue;
      this.begin({ id: e.id, by: car.id, dir, speed: push, up: 0, spin: 0, downS: 0, hold: 0, power: alarm, accident: true }, true);
      this.fx.sound('whoosh', alarm, p);
    }
  }

  /** Phase 'script', before the cast moves its people. */
  tick(dt: number): void {
    const { kit } = this, { entities } = kit.s;
    for (const [id, t] of [...this.tumbles]) { const s = entities.get(id); if (!s || s.authority !== 'script' || kit.cast.get(id) !== t.actor) { this.tumbles.delete(id); continue; } if (this.fly(t, s, dt)) { this.settle(t); this.tumbles.delete(id); this.opinion(t, s); } }
    for (const [id, mood] of [...this.moods]) {
      const a = kit.cast.get(id); if (a && a.leadS > 0) continue; this.moods.delete(id); const s = entities.get(id), p = kit.body.me().position, d = s ? Math.hypot(s.position.x - p.x, s.position.z - p.z) : Infinity;
      // The simulation knows the pavements: it is told what the fright was and does the rest of the running.
      if (mood === 'flee' && d < 25) kit.s.sim.startle({ ...p }, d + 1.5, 0.8);
    }
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const c = this.calls[i]!; if (c.talking > 0) { const s = entities.get(c.by); if (!s || s.downedS > 0) { this.calls.splice(i, 1); continue; } c.talking -= dt; }
      if ((c.inS -= dt) > 0) continue; this.calls.splice(i, 1); kit.s.events.emit('crime.reported', { kind: 'assault', at: { ...c.at }, points: REPORT_POINTS }); kit.voice.toast('신고 접수', '학생지원팀이 목격자 전화를 받았습니다', 'bad', 4);
    }
  }
  /** One tick of a body that does not move by itself. True when it is back on its feet. */
  private fly(t: Tumble, s: Readonly<EntityState>, dt: number): boolean {
    const { actor } = t, { entities } = this.kit.s, previousLift = actor.lift, fade = Math.exp(-5 * dt), moved = Math.hypot(s.position.x - t.x, s.position.z - t.z); t.x = s.position.x; t.z = s.position.z;
    if (t.hold > 0) { t.hold--; actor.push.x = actor.push.z = 0; return false; }
    if (t.t === 0) { actor.push.x = t.vx; actor.push.z = t.vz; } t.t += dt;
    if (t.phase === 'dodge') {
      const me = this.kit.body.me().position;
      actor.face = yawOf(me.x - s.position.x, me.z - s.position.z); actor.gaze = true;
      const u = Math.min(1, t.t / 0.32);
      t.h = t.power > 0.55 && (t.vx || t.vz) ? 0.18 * t.power * 4 * u * (1 - u) : 0;
      actor.lift = t.lift + t.h;
    } else if (t.phase === 'reel') {
      const me = this.kit.body.me().position, to = yawOf(me.x - s.position.x, me.z - s.position.z);
      actor.face = to + Math.sin(t.t * 19) * Math.exp(-t.t * 6) * 0.9 * Math.sign(t.vx + t.vz || 1);
      actor.gaze = true;
    } else {
      if (t.phase === 'air') {
        const want = Math.hypot(t.vx, t.vz) * dt;
        if (!t.splatted && t.t > dt * 2.5 && want > 0.03 && moved < want * 0.3) this.splat(t, s);
        t.h += t.up * dt - 0.5 * FALL_G * dt * dt; t.up -= FALL_G * dt;
        if (t.h <= 0 && t.up < 0) {
          const hard = -t.up; t.h = 0;
          this.fx.land({ ...s.position, y: s.position.y - actor.lift + t.lift }, clamp(0.25 + hard * 0.12, 0.3, 1));
          if (!t.bounced && hard > 2.4) {
            t.bounced = true; t.up = Math.min(2, hard * 0.38); t.vx *= 0.55; t.vz *= 0.55; t.spin *= 0.45;
          } else t.phase = 'slide';
        }
        // Cancel Cast's ground drag only for the part of flight before contact.
        const scale = t.phase === 'air' ? 1 / fade : 0.8;
        actor.push.x = t.vx * scale; actor.push.z = t.vz * scale;
        actor.lift = t.lift + t.h;
      } else {
        t.spin *= Math.exp(-dt / 0.12);
        if (!t.dizzy && Math.hypot(actor.push.x, actor.push.z) < 0.6 && s.downedS > 0.5) {
          t.dizzy = true; this.fx.dizzy({ ...s.position, y: s.position.y + 0.55 }, s.downedS);
        }
      }
      t.yaw += t.spin * dt; actor.face = t.yaw; actor.gaze = true;
      entities.mutate(s.id, 'script', (e) => { e.yaw = t.yaw; });
    }
    // Cast cannot lower a lifted actor when its next ground query fails. Stop at the last supported position.
    if (Math.hypot(actor.push.x, actor.push.z) > 0.02) {
      const p = s.position, y = p.y - actor.lift;
      const ground = this.kit.s.world.ground(p.x + actor.push.x * fade * dt, p.z + actor.push.z * fade * dt, y + 0.4);
      if (!ground || !Number.isFinite(ground.y) || Math.abs(ground.y - y) > 0.65) {
        actor.push.x = actor.push.z = t.vx = t.vz = 0;
      } else if (t.accident && t.phase === 'air') {
        // Cast's chest sweep starts inside the striking car. Carry the body through that overlap only,
        // still sweeping against every wall and other vehicle. Consume the displacement exactly once.
        const { physics } = this.kit.s, chest = { ...p, y: p.y + 0.9 }, dir = { x: t.vx, y: 0, z: t.vz };
        if (physics.sphereCast(chest, dir, 0.25, 0.35, s.id) < 0.34 &&
            physics.sphereCast(chest, dir, 0.25, 0.35, t.source) >= 0.34) {
          entities.mutate(s.id, 'script', (e) => { e.position.x += t.vx * dt; e.position.z += t.vz * dt; });
          actor.push.x = actor.push.z = 0;
          t.carried = true;
        }
      }
    }
    // A place can unload during a bounce. Follow the arc back down to the last known floor in that case.
    const p = s.position;
    if (previousLift !== actor.lift && !this.kit.s.world.ground(p.x, p.z, p.y - actor.lift + 0.4)) {
      entities.mutate(s.id, 'script', (e) => { e.position.y += actor.lift - previousLift; });
    }
    return s.downedS <= 0 && (t.phase === 'air' || t.phase === 'slide' || actor.staggerS <= 0);
  }
  /** Cast has now consumed the push. Publish the motion already taken while the bumper overlapped. */
  resolve(): void {
    const { entities } = this.kit.s;
    for (const t of this.tumbles.values()) {
      if (!t.carried) continue;
      t.carried = false;
      if (entities.get(t.actor.id)?.authority === 'script') entities.mutate(t.actor.id, 'script', (e) => {
        e.velocity.x = (e.position.x - t.x) / FIXED_DT; e.velocity.z = (e.position.z - t.z) / FIXED_DT;
      });
    }
    this.dodge();
  }
  /** Flat against a wall, and down it. */
  private splat(t: Tumble, s: Readonly<EntityState>): void {
    t.splatted = true;
    const l = Math.hypot(t.vx, t.vz) || 1, at = { x: s.position.x + (t.vx / l) * 0.3, y: s.position.y + 1, z: s.position.z + (t.vz / l) * 0.3 }; this.fx.impact({ at, dir: { x: -t.vx, z: -t.vz }, power: 0.6, step: 0, sound: 'slam' }, false); t.vx = -t.vx * 0.12; t.vz = -t.vz * 0.12; t.up = Math.min(t.up, 0.4); t.spin *= 0.2; t.actor.push.x = t.vx; t.actor.push.z = t.vz;
    this.kit.s.entities.mutate(s.id, 'script', (e) => { e.downedS += 0.5; }); if (!t.accident) this.kit.voice.quip('행인', pick(LINES.wall, this.kit.rng), 8);
  }
  private settle(t: Tumble): void {
    const a = t.actor;
    a.lift = t.lift; a.face = t.face; a.gaze = t.gaze; a.push.x = a.push.z = 0;
  }

  /** Up again. People of a mission go on with it; everybody else has something to say. */
  private opinion(t: Tumble, s: Readonly<EntityState>): void {
    const { kit } = this, a = t.actor; if (!a.borrowed || t.accident || s.kind !== EntityKind.Ped) { if (a.borrowed) a.leadS = 0; return; }
    const r = kit.rng();
    // Whoever only staggered makes less of it: a word on the spot, or a quick way off that the simulation finds by itself.
    if (t.phase === 'reel') { if (r < 0.6) { this.feel(a, 2.2, r < 0.38 ? 'protest' : 'brave'); return; } a.leadS = 0; const p = kit.body.me().position; kit.voice.quip('행인', pick(LINES.flee, kit.rng), 10); kit.s.sim.startle({ ...p }, Math.hypot(p.x - s.position.x, p.z - s.position.z) + 1, 0.7); return; }
    const p = kit.body.me().position, gap = Math.hypot(p.x - s.position.x, p.z - s.position.z); this.feel(a, Math.max(0.8, OWN_S - (kit.timeS - t.since) - Math.max(0, a.staggerS)), r < 0.45 ? 'flee' : r < 0.6 ? 'protest' : r < 0.78 ? (gap < 3.2 ? 'brave' : 'protest') : 'report');
  }
  private feel(a: Actor, ownS: number, mood: Mood): void {
    const { kit } = this, me = (): Readonly<EntityState> => kit.body.me(); this.moods.set(a.id, mood); a.leadS = ownS; a.gaze = false; a.face = null; let t = 0, said = false, struck = false;
    const say = (list: readonly string[]): void => { kit.voice.quip('행인', pick(list, kit.rng), 10); }, look = (s: Readonly<EntityState>): number => { const p = me().position, dx = p.x - s.position.x, dz = p.z - s.position.z; a.face = yawOf(dx, dz); a.gaze = true; return Math.hypot(dx, dz); };
    if (mood === 'flee') { say(LINES.flee); a.brain = this.escape(a, 4.6 + kit.rng() * 0.9); return; }
    if (mood === 'report') { this.phone(a, { ...kit.s.entities.get(a.id)!.position }, ownS); return; }
    if (mood === 'protest') { a.brain = (_a, s, dt) => { t += dt; if (!said && t > 0.15) { said = true; say(LINES.protest); } const d = look(s); return d > 2.4 && d < 9 ? this.towards(s, 1.5) : { x: 0, z: 0 }; }; return; }
    // Some give it back while they are close, once: a shove, no more, and then a quick exit.
    const away = this.escape(a, 5); let wind = 0; say(LINES.brave);
    a.brain = (_a, s, dt) => {
      t += dt; const p = me(), d = look(s); if (struck || (t > ownS - 0.6 && wind === 0) || p.downedS > 0 || p.vehicle !== null || d > 11) { a.gaze = false; a.face = null; return away(a, s, dt); }
      if (d > 1.3 && wind === 0) return this.towards(s, 5); wind += dt; if (wind < 0.34) return { x: 0, z: 0 }; struck = true; if (d > 1.75 || Math.abs(p.position.y - s.position.y) > 1.2 || p.authority !== 'physics') return { x: 0, z: 0 };
      const x = (p.position.x - s.position.x) / (d || 1), z = (p.position.z - s.position.z) / (d || 1); athleteOf(kit.body.character())?.stagger(x, z, 3.6); kit.hurt(4, 'melee', s.id); this.fx.impact({ at: { x: p.position.x - x * 0.25, y: p.position.y + 1.3, z: p.position.z - z * 0.25 }, dir: { x, z }, power: 0.5, step: 0, sound: 'cross' }, false); this.fx.kick({ x, z }, 0.5); say(LINES.even); a.leadS = Math.min(a.leadS, 1); return { x: 0, z: 0 };
    };
  }
  /** Backs off, takes out a phone, calls the guards and walks on with it at the ear. Whoever knocks the caller over in time was never reported. */
  private phone(a: Actor, at: { x: number; y: number; z: number }, ownS: number): void {
    const { kit } = this; if (this.calls.some((c) => c.talking > 0)) { this.feel(a, ownS, 'flee'); return; } this.moods.set(a.id, 'report'); a.leadS = ownS; let t = 0, said = false; const away = this.escape(a, 3.6);
    this.calls.push({ by: a.id, at, talking: 1.2 + CALL_S, inS: Math.max(1.2 + CALL_S, AGAIN_S - (kit.timeS - this.countedS)) });
    a.brain = (_a, s, dt) => { t += dt; const p = kit.body.me().position, dx = p.x - s.position.x, dz = p.z - s.position.z; if (t < 1.2 && Math.hypot(dx, dz) < 7) { a.gaze = false; a.face = null; return away(a, s, dt); } if (!said) { said = true; kit.voice.quip('행인', pick(LINES.report, kit.rng), 8); } a.face = yawOf(dx, dz); a.gaze = true; return { x: 0, z: 0 }; };
  }
  private towards(s: Readonly<EntityState>, speed: number): Way { const p = this.kit.body.me().position, dx = p.x - s.position.x, dz = p.z - s.position.z, d = Math.hypot(dx, dz) || 1; if (this.kit.s.physics.sphereCast({ x: s.position.x, y: s.position.y + 0.9, z: s.position.z }, { x: dx, y: 0, z: dz }, 0.25, 0.6, s.id) < 0.55) return { x: 0, z: 0 }; return { x: (dx / d) * speed, z: (dz / d) * speed }; }
  /** Away from the player, round whatever stands there. */
  private escape(a: Actor, speed: number): Brain {
    let think = 0, way: Way = { x: 0, z: 0 };
    return (_a, s, dt) => {
      if ((think -= dt) > 0) return way; think = 0.28; const { world, physics } = this.kit.s, p = this.kit.body.me().position, away = Math.atan2(s.position.x - p.x, s.position.z - p.z); let best = 0.8; way = { x: 0, z: 0 };
      for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) { const x = Math.sin(away + turn), z = Math.cos(away + turn), free = physics.sphereCast({ x: s.position.x, y: s.position.y + 0.9, z: s.position.z }, { x, y: 0, z }, 0.28, 3, a.id), g = world.ground(s.position.x + x * 1.6, s.position.z + z * 1.6, s.position.y + 0.5), good = !g || Math.abs(g.y - s.position.y) > 0.9 ? 0 : free * (1 - Math.abs(turn) * 0.22); if (good > best) { best = good; way = { x: x * speed, z: z * speed }; } }
      return way;
    };
  }

  /** Two people nearby stop and look; the more has happened, the likelier one of them calls. The others are frightened. */
  private crowd(at: Readonly<Vec3>, hit: Actor): void {
    const { kit } = this, { s, cast } = kit; if (!hit.borrowed) return; const calls = kit.rng() < (this.falls.length > 1 ? 0.9 : 0.28);
    if (kit.timeS - this.lookedS > 4) {
      this.lookedS = kit.timeS; const place = { ...at };
      s.entities.query(at.x, at.z, NOTICE, [EntityKind.Ped], this.found); const free = this.found.filter((id) => { const e = s.entities.get(id); return e?.authority === 'sim' && e.downedS <= 0; }).length;
      if (free > 0) cast.gather(at.x, at.z, NOTICE, 2, 4.5, (slot) => { let t = 0, said = false; return (a, e, dt) => {
        t += dt; if (slot === 0 && calls && !said) { said = true; this.phone(a, place, 5); return { x: 0, z: 0 }; }
        const dx = place.x - e.position.x, dz = place.z - e.position.z, d = Math.hypot(dx, dz) || 1; a.face = yawOf(dx, dz); a.gaze = true; if (!said && t > 0.7) { said = true; kit.voice.quip('구경꾼', pick(LINES.gawk, kit.rng), 14); } return d < 3.2 && t < 1.5 ? { x: (-dx / d) * 1.4, z: (-dz / d) * 1.4 } : { x: 0, z: 0 };
      }; });
    }
    s.sim.startle({ ...at }, 8, 0.5);
    // The cry of a crowd also frightens the people of a mission, so it is only heard where there are none.
    s.entities.query(at.x, at.z, 9, [EntityKind.Ped], this.found); if (!this.found.some((id) => { const a = cast.get(id); return a !== null && !a.borrowed; })) s.events.emit('crowd.startled', { at: { ...at }, radius: 8 });
  }
}

/** What the street does back: rammed cars slide and blink, drivers lose their cars and run, and a horn gets an answer. */
export class Reactions {
  readonly wrecks = new Map<EntityId, Wreck>(); /** People who were struck, by hand or by a car. */ readonly knocked: Knocked;
  private readonly kit: Kit; private readonly off: (() => void)[];
  private readonly hits: Readonly<GameEvents['vehicle.collided']>[] = []; private readonly taken: EntityId[] = [];
  private readonly horns: { vehicle: EntityId; inS: number }[] = []; private readonly blinks = new Map<EntityId, number>();
  private readonly runners: Runner[] = []; private readonly robbed = new Set<EntityId>(); private readonly near: EntityId[] = [];
  /** Seconds the player will lie after being run over; set once the damage has been counted. */ private knockS = 0;

  constructor(kit: Kit) {
    this.kit = kit; this.knocked = new Knocked(kit); const { events, entities } = kit.s;
    this.off = [
      blowsOf(kit).on((b) => { this.knocked.struck(b); }), events.on('crime.reported', (e) => { if (e.kind === 'assault') this.knocked.counted(); }),
      events.on('vehicle.entered', (e) => { if (e.actor === entities.playerId) this.taken.push(e.vehicle); }),
      events.on('vehicle.honked', (e) => { if (e.vehicle === entities.get(entities.playerId)?.vehicle) this.honked(e.vehicle); }),
      events.on('entity.damaged', (e) => { if (e.target === entities.playerId && e.cause === 'vehicle' && e.amount >= 20 && entities.get(e.target)?.vehicle === null) this.knockS = Math.min(1.9, 0.7 + e.amount * 0.02); }),
    ];
  }
  dispose(): void { for (const f of this.off) f(); fxOf(this.kit).dispose(); }
  reset(): void {
    this.knocked.reset();
    for (const id of [...this.wrecks.keys()]) this.giveBack(id);
    for (const id of this.blinks.keys()) this.light(id, false);
    this.kit.cast.clear(OWNER); this.blinks.clear(); this.robbed.clear(); this.hits.length = this.taken.length = this.horns.length = this.runners.length = 0; this.knockS = 0;
  }
  collided(e: Readonly<GameEvents['vehicle.collided']>): void { if (e.other !== null && Number.isFinite(e.impulse) && e.impulse > 0) this.hits.push(e); }

  private light(id: EntityId, on: boolean): void { if (this.kit.s.entities.get(id)) this.kit.s.entities.mutate(id, 'script', (e) => { if (on) e.tags.add(HAZARD); else e.tags.delete(HAZARD); }); }
  /** Tells src/actors whether somebody sits in a car that physics holds: 'driven' keeps a driver at a standstill, 'empty' leaves none while it rolls. */
  private seat(id: EntityId, taken: boolean | null): void { if (this.kit.s.entities.get(id)) this.kit.s.entities.mutate(id, 'script', (e) => { e.tags.delete('driven'); e.tags.delete('empty'); if (taken !== null) e.tags.add(taken ? 'driven' : 'empty'); }); }
  /** What the simulation last said about its own agent. */
  private doing(id: EntityId): number { const { sim } = this.kit.s, o = indexOf(id) * AGENT_WORDS; return sim.currU32[o + AgentWord.id] === id ? sim.currU32[o + AgentWord.state]! & 255 : Behaviour.None; }
  private driven(id: EntityId): boolean { const b = this.doing(id); return !this.robbed.has(id) && b !== Behaviour.None && b !== Behaviour.Parked; }

  /** Phase 'script'. */
  tick(dt: number): void {
    this.knocked.tick(dt); const { s, cast, body } = this.kit, me = body.me();
    if (this.knockS > 0) { const down = this.knockS; this.knockS = 0; if (me.vehicle === null) s.entities.mutate(me.id, 'script', (e) => { e.downedS = Math.max(e.downedS, down); }); }
    for (const [id, left] of this.blinks) { if (left > dt) { this.blinks.set(id, left - dt); continue; } this.blinks.delete(id); if (!this.wrecks.has(id)) this.light(id, false); }
    for (let i = this.horns.length - 1; i >= 0; i--) { const h = this.horns[i]!; if ((h.inS -= dt) > 0) continue; this.horns.splice(i, 1); const v = s.entities.get(h.vehicle); if (v && me.vehicle !== v.id) s.events.emit('vehicle.honked', { vehicle: v.id, at: { ...v.position } }); }
    for (let i = this.runners.length - 1; i >= 0; i--) {
      const r = this.runners[i]!, e = s.entities.get(r.actor.id); r.t += dt; if (!e) { this.runners.splice(i, 1); continue; }
      if (Math.hypot(e.position.x - me.position.x, e.position.z - me.position.z) > 55 || r.t > 60) { cast.drop(r.actor); this.runners.splice(i, 1); }
    }
    for (const [id, w] of this.wrecks) this.slide(id, w, dt);
  }
  /** Phase 'resolve', where the simulation allows hand-overs. */
  resolve(): void {
    this.knocked.resolve();
    const { s } = this.kit, mine = this.kit.body.me().vehicle;
    for (const id of this.taken.splice(0)) {
      if (this.wrecks.has(id)) { const w = this.wrecks.get(id)!; this.wrecks.delete(id); this.light(id, false); this.seat(id, null); if (w.empty) this.robbed.add(id); }
      if (indexOf(id) < SIM_INDEX_LIMIT && this.driven(id)) this.evict(id, true); this.robbed.add(id);
    }
    for (const e of this.hits.splice(0)) {
      if (e.vehicle !== mine && !this.wrecks.has(e.vehicle)) continue;
      const v = s.entities.get(e.other!); if (!v || v.kind !== EntityKind.Vehicle || !Object.hasOwn(ARCHETYPES, v.archetype)) continue;
      const dv = e.impulse / ARCHETYPES[v.archetype as ArchetypeKey].massKg, old = this.wrecks.get(v.id);
      if (old) { if (dv > RAMMED) { old.restS = 0; old.dv = Math.max(old.dv, dv); } continue; }
      if (v.authority !== 'sim' || dv < RAMMED) continue;
      if (this.wrecks.size >= MOST) { const first = this.wrecks.keys().next().value!; this.giveBack(first); }
      const parked = !this.driven(v.id); s.sim.takeover(v.id); s.entities.setAuthority(v.id, 'physics'); s.physics.createVehicle(v.id, v.archetype, { ...v.position }, v.yaw);
      this.wrecks.set(v.id, { t: 0, restS: 0, dv, parked, steer: this.kit.rng() * 0.8 - 0.4, honks: parked ? 3 : 1, empty: parked }); this.light(v.id, true); this.seat(v.id, !parked);
    }
    for (const [id, w] of [...this.wrecks]) {
      const v = s.entities.get(id); if (!v) { this.wrecks.delete(id); continue; }
      const me = this.kit.body.me().position, far = Math.hypot(v.position.x - me.x, v.position.z - me.z) > UNSEEN, upright = Math.abs(v.roll) < 0.3 && Math.abs(v.pitch) < 0.3;
      if (!w.empty && w.dv > WRECKED && w.restS > 0.9) { w.empty = true; this.evict(id, false); this.seat(id, false); }
      if (far || (!w.empty && upright && w.restS > SHOCKED_S)) this.giveBack(id);
    }
  }
  /** Everything locked until it stands. Then the driver leans on the horn, or the alarm goes. */
  private slide(id: EntityId, w: Wreck, dt: number): void {
    const v = this.kit.s.entities.get(id), c = this.kit.s.physics.vehicle(id); if (!v || !c) return;
    const speed = Math.hypot(v.velocity.x, v.velocity.z), still = speed < 0.5; w.t += dt; w.restS = still ? w.restS + dt : 0;
    c.setInput({ throttle: 0, brake: speed > 2.5 ? 0.7 : 0, steer: still ? 0 : w.steer, handbrake: true });
    if (w.honks > 0 && w.restS > 0.5) { for (let i = 0; i < w.honks; i++) this.horns.push({ vehicle: id, inS: 0.15 + i * 0.7 }); w.honks = 0; }
  }
  private giveBack(id: EntityId): void {
    const { s } = this.kit; this.wrecks.delete(id); this.light(id, false); const v = s.entities.get(id);
    if (!v || v.authority !== 'physics' || this.kit.body.me().vehicle === id) return;
    this.seat(id, null); s.physics.remove(id); s.sim.release(id);
  }
  /** The driver lands beside the car and runs. */
  private evict(id: EntityId, pulled: boolean): void {
    const { s, cast, rng } = this.kit, v = s.entities.get(id); if (!v) return; this.robbed.add(id);
    const w = ARCHETYPES[v.archetype as ArchetypeKey].size[1], place = this.door(v, w / 2 + 0.55); if (!place) return;
    const kinds = ['resident', 'studentA', 'studentB', 'studentC', 'shopkeeper'] as const, a = cast.add(OWNER, kinds[Math.floor(rng() * kinds.length) % kinds.length]!, place.x, place.z, { yaw: v.yaw, courage: FLEE, tags: ['driver'], y: v.position.y + 0.8 });
    a.push = { x: place.dx * 2.4 + v.velocity.x * 0.6, z: place.dz * 2.4 + v.velocity.z * 0.6 }; a.staggerS = 0.5; a.fleeS = 7 + rng() * 3; a.from = { x: v.position.x, z: v.position.z }; a.face = null;
    // Out of a moving car, or by rough hands, some end on the ground first.
    if (Math.hypot(v.velocity.x, v.velocity.z) > 3 || (pulled && rng() < 0.45)) s.entities.mutate(a.id, 'script', (e) => { e.downedS = 1.3; });
    this.runners.push({ actor: a, t: 0 });
  }
  private door(v: Readonly<EntityState>, out: number): { x: number; z: number; dx: number; dz: number } | null {
    const { s } = this.kit;
    for (const side of [1, -1]) {
      const dx = -Math.cos(v.yaw) * side, dz = Math.sin(v.yaw) * side, x = v.position.x + dx * out - Math.sin(v.yaw) * 0.3, z = v.position.z + dz * out - Math.cos(v.yaw) * 0.3, g = s.world.ground(x, z, v.position.y + 1);
      if (!g || Math.abs(g.y - v.position.y) > 1.2 || s.world.buildingAt(x, z) !== null || s.physics.sphereCast({ x: v.position.x, y: v.position.y + 0.9, z: v.position.z }, { x: dx, y: 0, z: dz }, 0.25, out + 0.2, v.id) < out + 0.18) continue;
      return { x, z, dx, dz };
    }
    return null;
  }
  /** Cars in front stop with their lights blinking, and somebody near honks back. People are startled by the game itself. */
  private honked(by: EntityId): void {
    const { s, rng } = this.kit, me = s.entities.get(by); if (!me) return; const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    s.entities.query(me.position.x, me.position.z, HORN_REACH, [EntityKind.Vehicle], this.near);
    const heard = this.near.filter((id) => id !== by && s.entities.get(id)?.authority === 'sim' && this.driven(id)).map((id) => { const v = s.entities.get(id)!, dx = v.position.x - me.position.x, dz = v.position.z - me.position.z; return { id, d: Math.hypot(dx, dz), ahead: dx * fx + dz * fz }; }).sort((a, b) => a.d - b.d);
    for (const q of heard.filter((x) => x.ahead > 1).slice(0, 2)) { const v = s.entities.get(q.id)!; s.sim.startle({ ...v.position }, 2, 1); this.blinks.set(q.id, 2.2); this.light(q.id, true); }
    heard.slice(0, 2).forEach((q, i) => { if (i === 0 || rng() < 0.5) this.horns.push({ vehicle: q.id, inS: 0.45 + i * 0.4 + rng() * 0.35 }); });
  }
}
