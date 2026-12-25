import type { EntityId } from '../contracts/entity.ts';
import type { Action } from '../contracts/input.ts';
import type { Actor } from './cast.ts';
import type { Travel } from './content.ts';
import { freeSpot, gapTo, pick } from './kit.ts';
import type { Interactable, Kit, Marker } from './kit.ts';

const OWNER = 'perk', HOLD_CALL_S = 0.7, HOLD_SKATES_S = 1, VISIT = 8, RUMOR_RANGE = 320;
const FAVOUR_AFTER_S = 12, RUMOR_EVERY_S = 150, TEXT_EVERY_S = 320, NAP = { at: [-94, -58], from: 720, to: 900 } as const;
const KEYS: readonly [Action, string][] = [['moveLeft', 'A'], ['moveForward', 'W'], ['moveRight', 'D']];
/** Two answers lie on A and D, as in the questions of the missions. */
const keysFor = (n: number): readonly [Action, string][] => (n === 2 ? [KEYS[0], KEYS[2]] : KEYS);
/** Where the player wakes up after a knock-out; kept in progress.wake. */
const Wake = { hospital: 0, room: 1, rooftop: 2 } as const;
type Home = Exclude<keyof typeof Wake, 'hospital'>;

/**
 * What the rewards of written missions do from then on. A mission sets flag.<name>; the promise on its result slip is kept here, or in
 * the activity that it changes (delivery, library, quiet errand, watchers).
 */
export class Perks {
  /** Up to three choices on A, W and D, and S to leave it. */
  private open: { options: readonly { label: string; act: () => void }[] } | null = null;
  private readonly kit: Kit; private readonly idle: () => boolean;
  private cat: Actor | null = null; private machine: EntityId | null = null; private napper: Actor | null = null;
  private callS = 0; private crouchS = 0; private favourS = 0; private rumorS = 40; private textS = TEXT_EVERY_S / 2; private skating = false; private level = 0;
  constructor(kit: Kit, /** Free play: no activity, no opening. */ idle: () => boolean) { this.kit = kit; this.idle = idle; }

  has(name: string): boolean { return this.kit.has(`flag.${name}`); }
  private say(speaker: string | null, key: string, everyS = 6): void { this.kit.voice.quip(speaker, this.words(key), everyS); }
  private words(key: string): string { const l = this.kit.content.map.lines[key]; if (!l) throw new Error(`content: map.lines has no '${key}'`); return pick(l, this.kit.rng); }
  private usedToday(key: string): boolean { return this.kit.g.progress[key] === (this.kit.g.progress.day ?? 0) + 1; }
  /** Once per game day. Returns false when it was used up today. */
  private daily(key: string): boolean { if (this.usedToday(key)) return false; this.kit.g.progress[key] = (this.kit.g.progress.day ?? 0) + 1; return true; }

  reset(): void { this.open = null; this.cat = null; this.machine = null; this.napper = null; this.callS = this.crouchS = this.favourS = 0; this.rumorS = 40; this.textS = TEXT_EVERY_S / 2; this.skating = false; this.level = 0; }

  // ---- choices

  get busy(): boolean { return this.open !== null; }
  get choice(): { key: string; text: string } | null {
    if (!this.open) return null; const o = this.open.options, k = keysFor(o.length);
    return { key: [...o.map((_x, i) => k[i][1]), 'S'].join(' · '), text: [...o.map((x, i) => `${k[i][1]} ${x.label}`), 'S 그만두기'].join('   ') };
  }
  private ask(text: string, options: { label: string; act: () => void }[]): void { this.open = { options: options.slice(0, 3) }; this.kit.body.freeze(); this.kit.voice.say([[null, text]], true); }
  private close(): void { if (!this.open) return; this.open = null; this.kit.body.unfreeze(); }

  // ---- places

  offers(): { markers: Marker[]; actions: Interactable[] } {
    const { kit } = this, { map } = kit.content, p = kit.body.me().position, markers: Marker[] = [], actions: Interactable[] = [];
    for (const t of map.travel) if (this.has(t.flag)) for (const stop of t.stops) {
      const id = `travel:${t.id}:${stop.id}`;
      if (gapTo(p, stop.at) < RUMOR_RANGE) markers.push({ id, kind: 'activity', at: stop.at, label: stop.label });
      actions.push({ id, at: stop.at, radius: 2.2, text: () => (kit.warning.level > 0 ? '쫓기는 중에는 쓸 수 없습니다' : t.verb), act: () => { this.depart(t, stop.id); } });
    }
    for (const h of map.homes) if (this.has(h.flag)) {
      markers.push({ id: `home:${h.id}`, kind: 'shop', at: h.at, label: h.label });
      actions.push({ id: `home:${h.id}`, at: h.at, radius: 2, text: () => `${h.label} 들어가기`, act: () => { this.home('room', h.label); } });
    }
    if (this.has('cap-jeon')) {
      markers.push({ id: 'jeon', kind: 'shop', at: map.jeon.at, label: map.jeon.label });
      actions.push({ id: 'jeon', at: map.jeon.at, radius: 2, text: () => (this.usedToday('jeonDay') ? '오늘 전은 다 부쳤습니다' : '할머니의 전 먹기'), act: () => {
        if (!this.daily('jeonDay')) return;
        kit.s.entities.mutate(kit.s.entities.playerId, 'script', (e) => { e.health = e.maxHealth; }); this.say('할머니', 'jeon'); kit.save();
      } });
    }
    if (this.has('cap-resurfacer') && kit.warning.level === 0) for (const k of map.kiosks) {
      if (gapTo(p, k.at) < 60) markers.push({ id: `call:${k.id}`, kind: 'kiosk', at: k.at, label: '무인 접수기' });
      actions.push({ id: `call:${k.id}`, at: k.at, radius: 2, text: () => '정빙기 호출', act: () => { this.callMachine(k.at); } });
    }
    if (this.has('cap-chess')) for (const r of map.rumors) if (this.secret(r.id) && gapTo(p, r.at) < RUMOR_RANGE) markers.push({ id: `rumor:${r.id}`, kind: 'activity', at: r.at, label: '소문난 곳' });
    const { cat } = this;
    if (cat && this.waiting(cat)) {
      const q = kit.cast.state(cat).position; markers.push({ id: 'whistle', kind: 'tiger', at: [q.x, q.z], label: '과제' });
      actions.push({ id: 'whistle', at: [q.x, q.z], radius: 3, text: () => '과제 타기', act: () => { if (this.waiting(cat)) kit.body.ride(cat.id); } });
    }
    return { markers, actions };
  }
  private secret(id: string): boolean { return this.kit.g.missions[id]?.best == null; }
  /** Called and not ridden yet. After the first ride physics owns it and the player gets on as on any other animal. */
  private waiting(a: Actor): boolean { return this.kit.cast.alive(a) && this.kit.cast.state(a).authority === 'script'; }
  private gapToCat(a: Actor): number { const q = this.kit.cast.state(a).position; return gapTo(this.kit.body.me().position, [q.x, q.z]); }

  private depart(t: Travel, from: string): void {
    const { kit } = this, to = t.stops.filter((q) => q.id !== from && (!t.visited || kit.has(`visit.${t.id}.${q.id}`)));
    if (kit.warning.level > 0) { this.say(null, 'travel.chased'); return; }
    if (!to.length) { this.say(null, 'travel.none'); return; }
    this.ask(t.question, to.map((q) => ({ label: q.label, act: () => {
      kit.s.environment.setClock((kit.s.environment.clockMinutes + t.minutes) % 1440);
      kit.body.place(q.at[0], q.at[1], kit.body.me().yaw); kit.voice.toast(q.label, t.arrived, 'info'); kit.save();
    } })));
  }
  /** At the door of a room: sleep, or choose to wake up here from now on. */
  home(id: Home, label: string): void {
    const { kit } = this, here = (kit.g.progress.wake ?? Wake.hospital) === Wake[id];
    this.ask(`${label}. 무엇을 할까요?`, [
      { label: '자고 아침 맞기', act: () => { this.sleep(); } },
      { label: here ? '깨어날 곳을 병원으로' : '깨어날 곳을 여기로', act: () => { kit.g.progress.wake = here ? Wake.hospital : Wake[id]; this.say(null, here ? 'wake.hospital' : 'wake.home', 1); kit.save(); } },
    ]);
  }
  /** Set by the game: ends the day. */ sleep: () => void = () => {};
  /** The chosen place to wake up, or null for the hospital. */
  wakeAt(): { at: readonly [number, number]; label: string } | null {
    const { map } = this.kit.content, w = this.kit.g.progress.wake ?? Wake.hospital;
    if (w === Wake.room) return map.homes.find((h) => this.has(h.flag)) ?? null;
    return w === Wake.rooftop ? map.goods.find((g) => g.key === 'home.rooftop' && this.kit.has(g.key)) ?? null : null;
  }

  // ---- calls

  private whistle(): void {
    const { kit } = this, { body, cast } = kit, me = body.me(), old = this.cat;
    if (old && cast.alive(old)) { if (this.gapToCat(old) < 18) { this.say('과제', 'whistle.here'); return; } cast.drop(old); }
    // It comes from behind, out of sight.
    const q = freeSpot(kit, me.position.x, me.position.z, Math.sin(me.yaw) * 16, Math.cos(me.yaw) * 16);
    this.cat = cast.add(OWNER, 'tiger', q[0], q[1], { yaw: me.yaw, courage: 0, solid: false, tags: ['tamed', 'name:과제'], brain: (a, e) => {
      const p = body.me().position, dx = p.x - e.position.x, dz = p.z - e.position.z, d = Math.hypot(dx, dz); a.face = Math.atan2(-dx, -dz);
      return d < 2.4 ? { x: 0, z: 0 } : { x: (dx / d) * Math.min(12, d * 2.5), z: (dz / d) * Math.min(12, d * 2.5) };
    } });
    this.say(null, 'whistle', 1);
  }
  private callMachine(at: readonly [number, number]): void {
    const { kit } = this, road = kit.s.world.nearestRoad(at[0], at[1], { drivable: true, maxDistance: 45 });
    if (!road) { this.say(null, 'machine.far'); return; }
    if (this.machine !== null) kit.body.removeVehicle(this.machine);
    this.machine = kit.body.spawnVehicle('resurfacer', road.point.x, road.point.z, Math.atan2(-road.tangent.x, -road.tangent.z)); this.say('링크장 소장', 'machine', 1);
  }
  private skates(on: boolean): void { const c = this.kit.body.onFoot ? this.kit.body.character() : null; this.skating = on; if (c && c.profile !== (on ? 'skate' : 'foot')) c.setProfile(on ? 'skate' : 'foot'); }

  // ---- every tick

  tick(dt: number): void {
    const { kit } = this, { body, cast, warning } = kit, me = body.me(), free = this.idle() && me.downedS === 0;
    if (this.open) this.answer(free);
    for (const t of kit.content.map.travel) if (t.visited) for (const q of t.stops) if (gapTo(me.position, q.at) < VISIT) kit.g.progress[`visit.${t.id}.${q.id}`] = 1;
    // An activity brings its own shoes and its own tiger.
    if (this.skating && (!free || !body.onFoot)) this.skates(false);
    if (this.cat && cast.alive(this.cat) && body.mount?.id !== this.cat.id && (!free || this.gapToCat(this.cat) > 120)) { cast.drop(this.cat); this.cat = null; }
    this.nap(free);
    const fresh = this.level === 0 && warning.level > 0; this.level = warning.level;
    if (!free) { this.callS = this.crouchS = this.favourS = 0; return; }
    this.explain();
    if (warning.level > 0) this.favours(dt, fresh);
    if (body.onFoot && !this.open) this.holds(dt);
    if (!kit.voice.busy) this.chat(dt);
  }
  private answer(free: boolean): void {
    const { input } = this.kit.s, options = this.open!.options;
    if (!free || this.kit.warning.level > 0 || input.pressed('moveBack')) { this.close(); return; }
    const i = keysFor(options.length).findIndex(([a], k) => k < options.length && input.pressed(a));
    if (i >= 0) { this.close(); options[i].act(); }
  }
  /** Q held calls the tiger, C held while standing changes the shoes. */
  private holds(dt: number): void {
    const { input } = this.kit.s, call = this.callS, low = this.crouchS;
    this.callS = input.value('megaphone') > 0.5 ? call + dt : 0;
    if (this.has('cap-whistle') && call < HOLD_CALL_S && this.callS >= HOLD_CALL_S) this.whistle();
    this.crouchS = input.value('crouch') > 0.5 && this.kit.body.speed() < 0.6 ? low + dt : 0;
    if (this.has('cap-skates') && low < HOLD_SKATES_S && this.crouchS >= HOLD_SKATES_S) { this.skates(!this.skating); this.say(null, this.skating ? 'skates.on' : 'skates.off', 1); }
  }
  private chat(dt: number): void {
    const { kit } = this, p = kit.body.me().position;
    if (this.has('cap-chess') && (this.rumorS -= dt) <= 0) {
      this.rumorS = RUMOR_EVERY_S; const r = kit.content.map.rumors.filter((x) => this.secret(x.id)).sort((a, b) => gapTo(p, a.at) - gapTo(p, b.at))[0];
      if (r) kit.voice.quip('공원 어르신', r.text, 60);
    } else if (this.has('sujin-day') && (this.textS -= dt) <= 0) { this.textS = TEXT_EVERY_S; this.say('모수진', 'sujin.text', 60); }
  }
  /** Friends who help once a day. */
  private favours(dt: number, fresh: boolean): void {
    const { kit } = this, { warning } = kit, help = (who: string, key: string): void => { warning.drop(); this.level = warning.level; this.favourS = 0; kit.voice.say([[who, this.words(key)]], true); };
    if (fresh && this.has('gu-friend') && this.daily('guDay')) { help('구 조교', 'gu.favour'); return; }
    this.favourS = warning.level <= 3 && kit.s.sim.pursuit.state !== 'chasing' ? this.favourS + dt : 0;
    if (this.favourS >= FAVOUR_AFTER_S && this.has('rival-2') && this.daily('rivalDay')) help('모수진', 'rival.paper');
  }
  /** Tells once how a new ability is used, after the result slip has gone. */
  private explain(): void {
    for (const [name, text] of Object.entries(this.kit.content.map.how)) if (this.has(name) && !this.kit.has(`how.${name}`)) { this.kit.g.progress[`how.${name}`] = 1; this.kit.voice.toast('새로 할 수 있는 일', text, 'good', 9); return; }
  }
  /** The assistant's day off: asleep on the lawn after lunch. */
  private nap(free: boolean): void {
    const { kit } = this, env = kit.s.environment, d = gapTo(kit.body.me().position, NAP.at), there = free && this.has('gu-rest') && env.weather !== 'rain' && env.clockMinutes >= NAP.from && env.clockMinutes < NAP.to && d < 140;
    if (this.napper && !there) { if (kit.cast.alive(this.napper)) kit.cast.drop(this.napper); this.napper = null; }
    if (!there) return;
    if (!this.napper) { this.napper = kit.cast.add(OWNER, 'assistant', NAP.at[0], NAP.at[1], { yaw: 1.2, solid: false, courage: 0, tags: ['name:구 조교'] }); kit.s.entities.mutate(this.napper.id, 'script', (e) => { e.downedS = 1e5; }); }
    if (d < 4) this.say('구 조교', 'gu.nap', 40);
  }
  /** What friends earn for the player overnight, won. */ overnight(): number { return this.has('handover') ? 4000 : 0; }
}
