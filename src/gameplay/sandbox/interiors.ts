import type { Anchor, PlaceDefinition } from '../../contracts/place.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import type { FrameCtx } from '../../contracts/loop.ts';
import { cue } from '../../audio/cues.ts';
import { KEYS_REACH, lengthOf, PIECES } from '../../audio/piano.ts';
import type { Actor, Brain } from '../cast.ts';
import type { Spot } from '../content.ts';
import { gapTo, pick } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { COFFEE_S } from './eats.ts';
import type { Eats } from './eats.ts';
import { Sitters } from './sitters.ts';
import { BOARDS, PLACES } from './rooms_plan.ts';
import type { Person, RoomSpot } from './rooms_plan.ts';

/** People appear when the player comes this near to a building and leave when they are out of sight, metres. */
const COMES = 62, GOES = 90;
/** Dots on the radar only for things on the same floor. */
const SHOWN = 32, FLOOR = 1.3;
/** Seconds of sitting until it has done something, health per second, and how much a chair gives in a day. */
export const SIT_S = 4, HEAL = 6, HEAL_MOST = 30;
const TIP = 1500, OWNER = 'inside';

/** Turns the plan of a building into places of the game. The frame comes from an anchor that the place has registered, so a building that moves takes everything along. */
export interface Frame { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
export function frameOf(p: Pick<PlaceDefinition, 'anchors'>, ref: { anchor: string; at: readonly [number, number, number]; yaw: number }): Frame | null {
  const a: Anchor | undefined = p.anchors.find((q) => q.id === ref.anchor); if (!a) return null; const yaw = a.yaw - ref.yaw, c = Math.cos(yaw), s = Math.sin(yaw), [x, y, z] = ref.at; return { x: a.position.x - x * c - z * s, y: a.position.y - y, z: a.position.z + x * s - z * c, yaw };
}
export const inFrame = (f: Frame, x: number, z: number): Spot => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); return [f.x + x * c + z * s, f.z - x * s + z * c]; };

const WAYS = ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'] as const;
/** What a map on a board says from where it stands. */
export function wayTo(from: { x: number; z: number }, to: { x: number; z: number }): string { const dx = to.x - from.x, dz = to.z - from.z; return WAYS[(Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) + 8) % 8] + ' ' + Math.max(10, Math.round(Math.hypot(dx, dz) / 10) * 10) + 'm'; }

interface Live { readonly id: string; readonly frame: Frame; readonly spots: readonly { readonly spot: RoomSpot; readonly at: Spot; readonly y: number }[]; people: Actor[] | null }
interface Seat { readonly spot: RoomSpot; readonly at: Spot; readonly chair: Actor; s: number; done: boolean }

/** Things to do inside the buildings of the campus, the boards between them, and the people who make the rooms look used. */
export class Interiors {
  private readonly kit: Kit; private readonly eats: Eats; private readonly money: (n: number) => string; private readonly sitters: Sitters;
  private readonly live = new Map<string, Live>(); private seat: Seat | null = null; private restS = 0; private playS = 0; private playing = 1; private keys: Spot = [0, 0]; private next = 0;
  constructor(kit: Kit, eats: Eats, money: (n: number) => string) { this.kit = kit; this.eats = eats; this.money = money; this.sitters = new Sitters(kit.s); }
  reset(): void { if (this.seat) { this.kit.cast.drop(this.seat.chair); this.seat = null; } for (const p of this.live.values()) this.empty(p); this.live.clear(); this.restS = this.playS = 0; this.next = 0; }
  dispose(): void { this.sitters.dispose(); }
  /** Number of people the rooms have now. */ get people(): number { let n = 0; for (const p of this.live.values()) n += p.people?.length ?? 0; return n; }
  get sitting(): boolean { return this.seat !== null; }

  // ---- people

  private find(id: string): Live | null {
    const have = this.live.get(id); if (have) return have; const place = this.kit.s.places.get(id), plan = PLACES[id]; if (!place) return null;
    const frame = frameOf(place, plan.ref); if (!frame) throw new Error('interiors: ' + id + ' has no anchor ' + plan.ref.anchor);
    const p: Live = { id, frame, people: null, spots: plan.spots.map((spot) => ({ spot, at: inFrame(frame, spot.at[0], spot.at[2]), y: frame.y + spot.at[1] })) }; this.live.set(id, p); return p;
  }
  private brain(p: Live, q: Person): Brain {
    // Whoever was pushed or frightened goes back to where they stood.
    const a = inFrame(p.frame, q.at[0], q.at[2]), b = q.to ? inFrame(p.frame, q.to[0], q.to[1]) : null; let to = b ?? a, waitS = 0; const pause = 3 + ((q.at[0] * 7.3 + q.at[2] * 3.1) % 4 + 4) % 4;
    return (_a, e, dt) => {
      if (waitS > 0) { waitS -= dt; return { x: 0, z: 0 }; } const dx = to[0] - e.position.x, dz = to[1] - e.position.z, d = Math.hypot(dx, dz);
      if (d < 0.25) { if (b) { to = to === a ? b : a; waitS = pause; } return { x: 0, z: 0 }; } return { x: dx / d * 1.15, z: dz / d * 1.15 };
    };
  }
  private fill(p: Live): void {
    p.people = PLACES[p.id].people.map((q, i) => { const [x, z] = inFrame(p.frame, q.at[0], q.at[2]); return this.kit.cast.add(OWNER + ':' + p.id, q.who ?? this.kit.cast.student(i * 3 + p.id.length) satisfies ArchetypeKey, x, z, { y: p.frame.y + q.at[1] + 0.2, yaw: q.yaw + p.frame.yaw, brain: this.brain(p, q), solid: false, tags: ['inside'] }); });
  }
  private empty(p: Live): void { if (p.people) { this.kit.cast.clear(OWNER + ':' + p.id); p.people = null; } }

  // ---- every tick

  tick(tick: number, dt: number, free: boolean): void {
    this.restS = Math.max(0, this.restS - dt); this.sit(dt, free); const me = this.kit.body.me().position;
    // The sound fades when the player leaves the keys, see Piano in src/audio.
    this.playS = gapTo(me, this.keys) > KEYS_REACH ? 0 : Math.max(0, this.playS - dt); if (tick % 20 !== 0) return;
    for (const id of Object.keys(PLACES)) { const p = this.find(id); if (!p) continue; const d = gapTo(me, inFrame(p.frame, ...PLACES[id].middle)); if (!p.people && d < COMES) this.fill(p); else if (p.people && d > GOES) this.empty(p); }
  }
  frame(c: FrameCtx): void { this.sitters.frame(c, this.live.values()); }

  private sit(dt: number, free: boolean): void {
    const q = this.seat; if (!q) return; const { kit } = this, me = kit.body.me();
    if (me.vehicle !== q.chair.id || !free || kit.warning.level > 0) { this.stand(); return; }
    if (gapTo(me.position, q.at) > 2.4) { this.stand(); kit.voice.quip('직원', '의자는 두고 가셔야 합니다.', 4); return; }
    // E gets up by itself where there is room beside the chair; between tables the player just stands where the chair was.
    if (q.s > 0.4 && kit.s.input.pressed('interact')) { this.stand(); return; }
    q.s += dt; const given = this.given(q.spot), n = Math.min(HEAL * dt, me.maxHealth - me.health, HEAL_MOST - given); if (n > 1e-6) { kit.g.progress['insideRest.' + q.spot.id] = this.today() + (given + n) / (HEAL_MOST + 1); kit.s.entities.mutate(me.id, 'script', (e) => { e.health = Math.min(e.maxHealth, e.health + n); }); }
    if (!q.done && q.s >= SIT_S) { q.done = true; this.reward(q.spot, '학점 +1. 앉아 있기도 실력입니다. '); }
  }
  private stand(): void {
    const q = this.seat; if (!q) return; this.seat = null; this.restS = 0.6; this.kit.cast.drop(q.chair);
  }
  private today(): number { return (this.kit.g.progress.day ?? 0) + 1; }
  /** Health this chair has given today. Saved while it heals, as the day before the point and the share behind it, so that a loaded game does not start again. */
  private given(spot: RoomSpot): number { const v = this.kit.g.progress['insideRest.' + spot.id] ?? 0; return Math.floor(v) === this.today() ? (v % 1) * (HEAL_MOST + 1) : 0; }
  /** One line of the place, and a credit the first time for places that teach something. */
  private reward(spot: RoomSpot, first: string): void {
    const { kit } = this, key = 'inside.' + spot.id, fresh = spot.credit === true && !kit.has(key); if (fresh) { kit.g.progress[key] = 1; kit.credit(1, 'inside'); }
    kit.voice.toast(spot.title, (fresh ? first : '') + pick(spot.lines, kit.rng), fresh ? 'good' : 'info', 5); if (fresh) kit.save();
  }

  // ---- what E does

  offers(): { markers: Marker[]; actions: Interactable[] } {
    const { kit } = this, me = kit.body.me(), markers: Marker[] = [], actions: Interactable[] = [], quiet = (f: () => string | null) => (): string | null => (this.restS > 0 || this.seat || kit.warning.level > 0 ? null : f());
    for (const p of this.live.values()) for (const { spot, at, y } of p.spots) {
      const d = gapTo(me.position, at); if (d > SHOWN || Math.abs(me.position.y - y) > FLOOR) continue; const id = 'inside:' + spot.id; markers.push({ id, kind: spot.does === 'coffee' ? 'shop' : 'activity', at, label: spot.title });
      actions.push({ id, at, radius: spot.radius ?? 1.9, text: quiet(() => (spot.does === 'coffee' ? spot.verb + ' ' + this.money(spot.price!) : spot.does === 'piano' && this.playS > 0 ? '다음 곡 치기' : spot.verb)), act: () => { this.act(p, spot, at, y); } });
    }
    BOARDS.forEach(([x, z, yaw], i) => {
      const at: Spot = [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1]; if (gapTo(me.position, at) > SHOWN || Math.abs(me.position.y - kit.s.world.terrainHeight(...at)) > FLOOR) return;
      markers.push({ id: 'board:' + i, kind: 'activity', at, label: '캠퍼스 종합안내도' }); actions.push({ id: 'board:' + i, at, radius: 1.8, text: quiet(() => '안내도 보기'), act: () => { this.read(i); } });
    });
    return { markers, actions };
  }
  private act(p: Live, spot: RoomSpot, at: Spot, y: number): void {
    const { kit } = this; if (spot.does === 'coffee') { this.coffee(spot); return; } if (spot.does === 'piano') { this.piano(spot); return; }
    if (spot.does === 'look') { this.restS = 1; cue('page'); this.reward(spot, '학점 +1. 수업보다 오래 남을지도 모릅니다. '); return; }
    const chair = kit.cast.add(OWNER + ':chair', 'officeChair', at[0], at[1], { yaw: spot.yaw! + p.frame.yaw, y: y + 0.2, solid: false, tags: ['inside'] }); kit.body.ride(chair.id); this.seat = { spot, at, chair, s: 0, done: false }; if (spot.credit) cue('page');
  }
  private coffee(spot: RoomSpot): void {
    const { kit } = this, price = spot.price!; if (kit.g.money < price) { kit.voice.quip(null, pick(kit.content.map.lines.poor, kit.rng), 2); return; }
    this.restS = 2; kit.pay(-price, 'inside'); this.eats.coffeeS = COFFEE_S; cue('coffee'); kit.voice.toast('아이스 아메리카노', COFFEE_S + '초 동안 지치지 않고 25% 빨리 달립니다', 'good', 5); kit.voice.quip('바리스타', pick(spot.lines, kit.rng), 4);
  }
  private piano(spot: RoomSpot): void {
    const { kit } = this, list = Object.values(PIECES), n = this.next++ % list.length, first = kit.g.progress.piano !== this.today(); this.restS = 1.5; this.playS = this.playing = lengthOf(list[n]); this.keys = [kit.body.me().position.x, kit.body.me().position.z]; cue('piano', n);
    if (first) { kit.g.progress.piano = this.today(); kit.pay(TIP, 'piano'); } kit.voice.toast('피아노 · ' + list[n].title, first ? '라운지에서 박수가 나옵니다. 공연비 +' + this.money(TIP) : pick(spot.lines, kit.rng), first ? 'good' : 'info', 5); if (first) kit.save();
  }
  private read(i: number): void {
    const { kit } = this, me = kit.body.me().position, near = kit.s.places.all().filter((p) => p.id in PLACES).map((p) => ({ p, d: Math.hypot(p.center.x - me.x, p.center.z - me.z) })).sort((a, b) => a.d - b.d).slice(0, 3); this.restS = 1; cue('page');
    kit.g.progress['board.' + i] = 1; const read = BOARDS.filter((_b, k) => kit.has('board.' + k)).length, all = read === BOARDS.length && !kit.has('board.all'); if (all) { kit.g.progress['board.all'] = 1; kit.credit(1, 'board'); }
    kit.voice.toast('캠퍼스 종합안내도 ' + read + '/' + BOARDS.length, all ? '모든 안내도를 읽었습니다. 학점 +1. 이제 새내기에게 길을 알려 줄 차례입니다.' : near.map(({ p }) => p.label + ' ' + wayTo(me, p.center)).join(' · ') || '빨간 점이 현재 위치입니다.', all ? 'good' : 'info', 7); if (all) kit.save();
  }
  /** Shown while sitting or playing. */
  get gauge(): { label: string; value: number; goodWhenHigh: boolean } | null {
    if (this.seat && !this.seat.done) return { label: this.seat.spot.credit ? '집중하는 중' : '쉬는 중', value: Math.min(1, this.seat.s / SIT_S), goodWhenHigh: true };
    return this.playS > 0 ? { label: '연주 중', value: this.playS / this.playing, goodWhenHigh: true } : null;
  }
}

