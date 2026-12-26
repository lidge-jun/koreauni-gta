import { interactionsOf } from '../actors/hero_interactions/types.ts';
import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind, SIM_INDEX_LIMIT, indexOf } from '../contracts/entity.ts';
import type { EntityId } from '../contracts/entity.ts';
import type { GameEvents } from '../contracts/events.ts';
import type { FrameCtx, Services, TickCtx } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';
import { KINDS } from './activities/index.ts';
import { Body } from './body.ts';
import { Cast } from './cast.ts';
import { Combat } from './combat.ts';
import type { Content } from './content.ts';
import { balanceAfter, captureFee, hospitalFee } from './economy.ts';
import { Feel } from './feel.ts';
import { clamp, gapTo, openWay, pick, vec } from './kit.ts';
import type { Interactable, Kit, Marker } from './kit.ts';
import { Missions } from './mission.ts';
import { Opening } from './opening.ts';
import { Perks } from './perks.ts';
import { load, newState, toSave } from './save.ts';
import type { GameState } from './save.ts';
import { Sandbox } from './sandbox/index.ts';
import { seasonNow } from './seasons.ts';
import { Town } from './town.ts';
import { Traces } from './traces.ts';
import { Voice } from './voice.ts';
import { LEVELS, levelOf, Warning } from './warning.ts';

const AUTOSAVE_S = 60, /** Seconds of holding E to take somebody's car during a mission. */ TAKE_S = 0.4, ROUTE_TICKS = 40, WEATHER_S = 240, VEHICLE_REACH = 3.2, /** The player module takes everything nearer than this by itself. */ SEAT_REACH = 1.8, OWN_CAMERA = 9, SHOUT_FREE = 25, QUIT_S = 1.5;
const START = { x: 0, z: 0, yaw: 0.83 };

/** Holds the whole state of play and writes the HUD. Every other part of src/gameplay sees it through Kit. */
export class Game implements Kit {
  readonly s: Services; readonly content: Content;
  g: GameState = newState();
  readonly voice = new Voice(); readonly warning = new Warning();
  readonly cast: Cast; readonly body: Body; readonly feel: Feel;
  readonly missions: Missions; readonly opening: Opening; readonly town: Town; readonly combat: Combat; readonly perks: Perks; readonly traces: Traces; readonly sandbox: Sandbox;
  tick = 0; timeS = 0;
  private seed: number;
  private begun = false;
  private random: () => number;
  private lastLevel = 0;
  private lastSeen: Vec3 = { x: 0, y: 0, z: 0 };
  private saveS = 0; private weatherS = WEATHER_S; private clock = 0;
  private seenCamera: Vec3 = { x: 0, y: 0, z: 0 };
  private windS = 0; private shoutS = 0; private hornS = 0;
  private screen: Services['hud']['screen'] = 'title';
  private shownResult: Services['hud']['result'] = null;
  /** The balance that write() put on the HUD last, or null after a start. */ private shownMoney: number | null = null;
  private route: { key: string; tick: number; path: readonly Vec3[] | null } = { key: '', tick: -1e9, path: null };
  private readonly off: (() => void)[] = [];
  private readonly near: EntityId[] = [];

  constructor(s: Services, content: Content) {
    this.s = s; this.content = content; this.seed = 0; this.random = s.random('gameplay');
    this.cast = new Cast(s); this.body = new Body(s); this.feel = new Feel(s);
    this.cast.vacate = (id) => { this.body.vacate(id); };
    this.missions = new Missions(this, KINDS); this.opening = new Opening(this, this.missions); this.town = new Town(this, this.missions); this.combat = new Combat(this);
    this.traces = new Traces(this); this.sandbox = new Sandbox(this);
    this.perks = new Perks(this, () => this.missions.running === null && !this.opening.running && this.missions.result === null);
    this.perks.sleep = () => { this.town.sleep(); }; this.town.rooftop = () => { this.perks.home('rooftop', '옥탑방'); }; this.town.overnight = () => this.perks.overnight();
    this.off.push(s.quality.onChange(() => { if (this.begun) this.crowd(); }));
    const on = <K extends keyof GameEvents>(k: K, f: (e: Readonly<GameEvents[K]>) => void): void => { this.off.push(s.events.on(k, (e) => { if (this.begun) f(e); })); };
    on('vehicle.collided', (e) => { this.combat.collided(e); this.missions.collided(e); this.sandbox.collided(e); });
    on('entity.damaged', (e) => { this.combat.damaged(e); });
    on('entity.downed', (e) => { if (e.id === s.entities.playerId) { this.missions.abort('downed'); this.voice.say([[null, this.words('downed')]], true); } });
    on('crime.reported', (e) => { if (this.warning.add(e.kind, e.points, this.timeS) > 0) this.lastSeen = { ...e.at }; });
    on('crowd.startled', (e) => { this.cast.scare(e.at.x, e.at.z, e.radius); });
    on('player.caught', () => { this.caught(); });
    on('vehicle.entered', (e) => {
      if (e.actor !== s.entities.playerId) return;
      const v = s.entities.get(e.vehicle);
      if (v && this.foreign(e.vehicle)) { s.entities.mutate(e.vehicle, 'script', (x) => { x.tags.add('own'); }); this.crime('theft', 12); this.voice.quip('차 주인', this.words('theft'), 5); }
    });
  }
  private words(key: string): string { const l = this.content.map.lines[key]; if (!l) throw new Error(`content: map.lines has no '${key}'`); return pick(l, this.rng); }

  // ---- Kit

  readonly rng = (): number => this.random();
  has(key: string): boolean { return (this.g.progress[key] ?? 0) > 0; }
  pay(amount: number, reason: string): void {
    const lucky = amount > 0 && (this.g.progress.luckUntilDay ?? -1) >= (this.g.progress.day ?? 0) && this.has('statue.met'), money = balanceAfter(this.g.money, amount * (lucky ? 1.1 : 1)), delta = money - this.g.money;
    if (delta === 0) return;
    this.g.money = money;
    this.s.events.emit('money.changed', { delta, balance: this.g.money, reason });
  }
  credit(amount: number, reason: string): void {
    this.g.credits += amount;
    this.s.events.emit('credits.changed', { delta: amount, total: this.g.credits, reason });
    this.missions.refreshLocks(true);
  }
  crime(kind: GameEvents['crime.reported']['kind'], points: number): void { this.s.events.emit('crime.reported', { kind, at: { ...this.body.me().position }, points }); }
  hurt(amount: number, cause: GameEvents['entity.damaged']['cause'], by: EntityId | null): void { this.s.events.emit('entity.damaged', { target: this.s.entities.playerId, source: by, amount, cause }); }
  retry(): void { this.missions.requestRetry(); }
  quiet(): boolean { const h = this.content.map.hospital; return gapTo(this.body.me().position, h.quietAt) < h.quietRadius; }
  sighted(): void { this.lastSeen = { ...this.body.me().position }; this.warning.seenAgain(); this.s.sim.setWarning(this.warning.level, this.lastSeen); }
  awayFromSighting(): number { const p = this.body.me().position; return Math.hypot(p.x - this.lastSeen.x, p.z - this.lastSeen.z); }
  save(): void {
    const me = this.body.me();
    this.g.warningPoints = this.warning.points; this.g.health = me.downedS > 0 ? 100 : clamp(Math.round(me.health), 1, 100);
    this.s.save.write(toSave(this.g, { position: me.position, yaw: me.yaw, clockMinutes: this.s.environment.clockMinutes, seed: this.seed }, new Date().toISOString()));
    this.saveS = 0;
  }

  // ---- start and end

  private begin(): void {
    const { s } = this, l = load(s.save);
    this.clear(); this.begun = true; this.crowd();
    if (l.status === 'loaded') {
      this.g = l.state; this.seed = l.where.seed;
      const p = l.where.position, g = s.world.ground(p.x, p.z, p.y + 1), fine = g !== null && Math.abs(g.y - p.y) < 6 && s.world.buildingAt(p.x, p.z) === null;
      if (fine) this.body.place(p.x, p.z, l.where.yaw, p.y + 1); else this.body.place(START.x, START.z, START.yaw);
      s.environment.setClock(l.where.clockMinutes);
      s.entities.mutate(s.entities.playerId, 'script', (e) => { e.health = this.g.health; });
      this.warning.reset(this.g.warningPoints); this.lastSeen = { ...this.body.me().position };
    } else {
      this.g = newState();
      if (l.status === 'damaged') this.voice.toast('저장 자료가 손상됐습니다', '읽을 수 없어서 새 학기로 시작합니다.', 'bad', 10);
    }
    this.clock = s.environment.clockMinutes; this.weatherS = WEATHER_S;
    this.missions.refreshLocks(false); this.town.park(); this.opening.start();
  }
  /** The simulation starts, and starts again, with empty streets until someone asks for traffic and people. */
  private crowd(): void { const q = this.s.quality.current; this.s.sim.setDensity(q.maxVehicles, q.maxPeds); }
  private clear(): void {
    if (this.s.entities.get(this.s.entities.playerId)) this.body.dismount();
    this.missions.clear(); this.opening.reset(); this.town.reset(); this.combat.reset(); this.perks.reset(); this.traces.clear(); this.sandbox.reset(); this.cast.clearAll(); this.voice.clear(); this.warning.reset(0); this.feel.reset();
    this.lastLevel = 0; this.saveS = 0; this.asked = null; this.quitS = null; this.screen = 'playing'; this.shownResult = null; this.shownMoney = null; this.route = { key: '', tick: -1e9, path: null };
  }
  /** The next tick with the game on screen starts from the saved state again. */
  reset(seed: number): void { if (this.begun && this.s.entities.get(this.s.entities.playerId)) this.clear(); this.begun = false; this.seed = seed; }
  dispose(): void { for (const f of this.off) f(); if (this.begun) this.clear(); this.begun = false; this.traces.dispose(); this.sandbox.dispose(); }

  // ---- phases

  /** src/ui opens and closes menus through hud.screen. Rules stand still behind a menu; the result slip is no menu. */
  get stopped(): boolean { return this.s.hud.screen !== 'playing' && this.s.hud.screen !== 'result'; }
  private followScreen(): void {
    const now = this.s.hud.screen, before = this.screen;
    if (now === before) return;
    this.screen = now;
    if (before === 'result' && now === 'playing') this.missions.closeResult();
    if (now === 'paused' && this.missions.running === null && !this.opening.running && this.body.me().downedS === 0) this.save();
  }

  script({ tick, dt }: TickCtx): void {
    this.tick = tick;
    if (!this.begun) { if (this.s.hud.screen === 'title') return; this.begin(); }
    this.followScreen();
    if (this.stopped) return;
    this.timeS += dt; this.saveS += dt;
    const me = this.body.me();
    // Whatever carried the player away is gone: nobody may stay seated on nothing.
    if (me.vehicle !== null && this.s.entities.get(me.vehicle) === null) this.body.vacate(me.vehicle);
    if (me.downedS > 0) { const left = me.downedS - dt; this.s.entities.mutate(me.id, 'script', (e) => { e.downedS = Math.max(0, left); }); if (left <= 0 && me.health <= 0) this.respawn(); }
    this.missions.free = !this.opening.running && me.downedS === 0 && this.warning.level === 0 && !this.perks.busy; this.missions.tick(dt); this.opening.tick(dt); this.town.tick(dt); this.perks.tick(dt); this.traces.tick(tick); this.sandbox.tick(tick, dt, this.free); this.cast.tick(dt); this.combat.tick(dt);
    this.noise(dt); this.pursue(dt); this.interact(dt); this.world(dt);
    if (this.saveS > AUTOSAVE_S && this.missions.running === null && !this.opening.running && me.downedS === 0) this.save();
  }
  control({ dt }: TickCtx): void {
    if (!this.begun || this.stopped) return;
    this.body.control(dt); this.abilities(dt);
  }
  resolve({ tick, dt }: TickCtx): void {
    if (!this.begun || !this.s.entities.get(this.s.entities.playerId)) return;
    if (!this.stopped) { this.feel.tick(this.body.me(), tick, dt); this.missions.resolve(dt); this.combat.resolve(); this.sandbox.resolve(dt, this.free || (this.missions.running !== null && this.missions.view === null && this.body.me().downedS === 0), this.free); this.reactions(); }
    this.voice.tick(tick, this.s.hud); this.write();
  }
  /** Frame phase 'stream', after the camera module has placed the camera: only the first flight uses its own view. */
  camera(c: FrameCtx): void {
    if (this.begun) { this.traces.frame(); this.sandbox.frame(c); }
    const v = this.opening.view ?? this.missions.view, cam = this.s.camera, me = this.body.me().position;
    // The camera module keeps close to the player. When it stays anywhere else it is holding a fixed view, which wins over the flight;
    // right after a new game it is only on its way from the gate.
    const { x, y, z } = cam.position, still = x === this.seenCamera.x && y === this.seenCamera.y && z === this.seenCamera.z;
    this.seenCamera = { x, y, z };
    if (!v || (Math.hypot(x - me.x, z - me.z) > OWN_CAMERA && (still || (this.timeS > 1.5 && this.opening.view !== null)))) return;
    cam.position.set(v.x, v.y, v.z); cam.lookAt(v.tx, v.ty, v.tz); cam.updateMatrixWorld();
  }

  /** Nothing else has the player's attention. */
  private get free(): boolean { return this.missions.running === null && !this.opening.running && this.body.me().downedS === 0; }

  // ---- rules that always run

  private noise(dt: number): void {
    const { s, body } = this, me = body.me(), at = { ...me.position };
    this.shoutS = Math.max(0, this.shoutS - dt); this.hornS = Math.max(0, this.hornS - dt);
    const startle = (radius: number, strength: number): void => { s.sim.startle(at, radius, strength); s.events.emit('crowd.startled', { at, radius }); if (this.quiet()) { this.crime('noise', 5); this.voice.quip('간호사 선생님', this.words('quiet.noise'), 6); } };
    if (me.downedS > 0) return;
    if (body.driving) { if (s.input.pressed('horn') && this.hornS === 0) { this.hornS = 0.8; const v = me.vehicle!, f = { x: -Math.sin(me.yaw) * 8, z: -Math.cos(me.yaw) * 8 }; s.events.emit('vehicle.honked', { vehicle: v, at }); at.x += f.x; at.z += f.z; startle(11, 0.5); } return; }
    if (this.shoutS > 0) return;
    if (body.mount?.profile === 'tiger' ? s.input.pressed('roar') : s.input.pressed('megaphone')) {
      const strong = body.mount ? this.has('cap.roar') : this.has('cap.megaphone');
      this.shoutS = strong ? 5 : 8;
      if (body.mount || !this.free) { startle(strong ? 18 : 8, 1); this.voice.quip('나', this.words(body.mount ? 'roar' : strong ? 'megaphone' : 'shout'), 4); return; }
      // In free play every cry gets its own answer from the street.
      const cry = this.cry = (['cancel', 'roll', 'cheer'] as const)[Math.floor(this.rng() * 3)]; startle(SHOUT_FREE * (strong ? 1.6 : 1), cry === 'cancel' ? 1 : 0.35); this.voice.quip('나', this.words(`shout.${cry}`), 2);
    }
  }
  private pursue(dt: number): void {
    const { warning, s } = this, p = s.sim.pursuit;
    if (p.state === 'chasing') this.lastSeen = { ...this.body.me().position };
    if (warning.tick(dt, { pursuit: p.state, simEscape: p.escape, distance: this.awayFromSighting(), frozen: this.quiet() })) this.voice.say([[null, this.words('escaped')]], true);
    const level = warning.level;
    if (level === this.lastLevel) return;
    s.events.emit('warning.changed', { from: this.lastLevel, to: level });
    s.sim.setWarning(level, this.lastSeen);
    if (level > this.lastLevel) { const r = LEVELS[level - 1]; this.voice.toast(`학사경고 ${level}단계 · ${r.name}`, r.line, 'bad', 5); }
    this.lastLevel = level;
  }
  private caught(): void {
    if (this.warning.level === 0 || this.body.me().downedS > 0) return;
    if (this.body.mount && this.warning.level < 3 && this.has('cap.stripes')) return;
    const { office } = this.content.map, fee = captureFee(this.g.money);
    this.missions.abort('caught');
    this.warning.clear(); this.pay(-fee, 'interview');
    this.body.place(office.at[0], office.at[1], office.yaw);
    this.voice.say([['지도교수', this.words('caught')]], true); this.voice.toast('학사 상담', fee ? `상담료 ${fee.toLocaleString('ko-KR')}원` : '낼 돈이 없어 훈화로 대신했습니다', 'bad', 6);
    if (!this.opening.running) this.save();
  }
  private respawn(): void {
    const { s, g } = this, { hospital } = this.content.map, visits = g.progress.treatments ?? 0, coupon = this.has('coupon') || this.has('cap.coupon'), fee = hospitalFee(g.money, visits, coupon);
    const own = this.perks.wakeAt(), er = own ? null : s.places.get('medice-hospital')?.anchors.find((a) => a.kind === 'respawn') ?? null;
    const anchor = own ? null : er ? { placeId: 'medice-hospital', anchor: er } : s.places.nearestAnchor('respawn', this.body.me().position);
    const home = own ? { x: own.at[0], z: own.at[1], yaw: this.body.me().yaw } : anchor ? { x: anchor.anchor.position.x, z: anchor.anchor.position.z, yaw: anchor.anchor.yaw } : { x: hospital.at[0], z: hospital.at[1], yaw: hospital.yaw };
    g.progress.treatments = visits + 1;
    this.warning.clear(); this.pay(-fee, 'hospital');
    this.body.place(home.x, home.z, home.yaw, anchor?.anchor.position.y);
    s.entities.mutate(s.entities.playerId, 'script', (e) => { e.health = e.maxHealth; e.downedS = 0; });
    s.events.emit('player.respawned', { anchor: own ? 'home' : anchor?.anchor.id ?? 'hospital', fee });
    this.voice.say([[null, this.words(fee ? 'bill' : 'bill.free')]], true);
    this.voice.toast(own ? own.label : '안암병원', fee ? `치료비 ${fee.toLocaleString('ko-KR')}원` : `무료 치료 ${Math.min(3, visits + 1)}/3`, fee ? 'bad' : 'info', 6);
    if (!this.opening.running) this.save();
  }
  private world(dt: number): void {
    const { s } = this, now = s.environment.clockMinutes;
    if (now < this.clock - 720 && Math.abs(now - this.clock) > 1380) this.town.newDay();
    this.clock = now;
    if (this.opening.running || this.missions.running !== null) return;
    this.weatherS -= dt;
    if (this.weatherS <= 0) { this.weatherS = WEATHER_S * (0.7 + 0.6 * this.rng()); const r = this.rng(), q = seasonNow(this), w = r < q.clear ? 'clear' : r < q.clear + q.cloudy ? 'cloudy' : 'rain'; if (w !== s.environment.weather) { s.environment.setWeather(w, 25); if (w === 'rain') this.voice.quip('재난문자', this.words('rain'), 60); } }
  }
  /** Rewards that change how things move. */
  private abilities(dt: number): void {
    const { s } = this, me = this.body.me();
    if (this.body.driving) {
      if (!this.has('tuning.scooter') || s.input.value('throttle') < 0.9) return;
      const v = s.entities.get(me.vehicle!), speed = this.body.speed();
      if (v?.archetype === 'scooter' && speed > 2 && speed < 21) s.physics.impulse(me.vehicle!, { x: -Math.sin(v.yaw) * 190 * 2.2 * dt, y: 0, z: -Math.cos(v.yaw) * 190 * 2.2 * dt });
      return;
    }
    const c = this.body.character();
    // Second wind: a short burst each time the legs give out.
    this.windS = Math.max(0, this.windS - dt);
    if (c && me.vehicle === null && this.has('cap.lungs') && this.windS === 0 && c.stamina < 0.06 && s.input.value('sprint') > 0.5) { this.windS = 14; this.body.boost(1.8, 8.4); }
    if (c && me.vehicle === null && !c.grounded && this.has('cap.cape') && s.input.value('jump') > 0.5 && c.velocity.y < -2.5) s.physics.impulse(me.id, { x: 0, y: Math.min(2, -2.5 - c.velocity.y) * ARCHETYPES.player.massKg, z: 0 });
  }

  // ---- what E does

  private options(): { markers: Marker[]; actions: Interactable[] } {
    const { stage } = this.missions, esc = this.town.escapes();
    if (stage) return { markers: [...stage.markers, ...esc.markers], actions: [...stage.actions, ...esc.actions] };
    if (this.opening.running) return { markers: [...(this.opening.stage?.markers ?? []), ...esc.markers], actions: [...(this.opening.stage?.actions ?? []), ...esc.actions] };
    const m = this.missions.offers(), t = this.town.offers(), k = this.perks.offers(), x = this.sandbox.offers();
    return { markers: [...esc.markers, ...m.markers, ...t.markers, ...k.markers, ...x.markers], actions: [...esc.actions, ...m.actions, ...t.actions, ...k.actions, ...x.actions] };
  }
  private vehicleNear(): { id: EntityId; label: string; gap: number } | null {
    let best: { id: EntityId; label: string; gap: number } | null = null;
    const me = this.body.me();
    if (me.vehicle !== null || this.body.frozen) return null;
    this.s.entities.query(me.position.x, me.position.z, VEHICLE_REACH + 7, [EntityKind.Vehicle, EntityKind.Animal, EntityKind.Prop], this.near);
    for (const id of this.near) {
      const v = this.s.entities.get(id)!, a = ARCHETYPES[v.archetype as ArchetypeKey];
      if (!a || v.authority === 'script' || (v.kind !== EntityKind.Vehicle && !this.s.physics.character(id)) || Math.abs(v.position.y - me.position.y) > 2.5) continue;
      const dx = me.position.x - v.position.x, dz = me.position.z - v.position.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
      const gap = Math.hypot(Math.max(0, Math.abs(dx * sin + dz * cos) - a.size[0] / 2), Math.max(0, Math.abs(dx * cos - dz * sin) - a.size[1] / 2));
      if (gap < (best?.gap ?? VEHICLE_REACH)) best = { id, label: a.label, gap };
    }
    return best;
  }
  /** Somebody else's: out of the traffic, or parked by its owner. */
  private foreign(id: EntityId): boolean { const v = this.s.entities.get(id)!; return !v.tags.has('own') && (indexOf(id) < SIM_INDEX_LIMIT || v.tags.has('parked')); }
  private prompt: Services['hud']['prompt'] = null;
  private shown: { markers: Marker[]; actions: Interactable[] } = { markers: [], actions: [] };
  /** What E asked for. It happens one tick later: the player module reads the same key press and would leave a seat that was just taken. */
  private asked: Interactable | null = null;
  /** Seconds E has been held to give up, or null while it is not held for that. */
  private quitS: number | null = null;
  /** The same for taking somebody's car during a mission. */ private takeS: number | null = null;
  private boarding: EntityId | null = null; private cry: 'cancel' | 'roll' | 'cheer' | null = null;
  /** What has to wait for 'resolve', because agents of the simulation change hands. */
  private reactions(): void {
    if (this.boarding !== null) { const id = this.boarding; this.boarding = null; this.body.board(id); }
    const { cry } = this; this.cry = null; if (cry === null || cry === 'cancel') return;
    // A roll call makes people hurry over; the battle cry makes them march behind the caller.
    const me = this.body.me().position, line = cry === 'cheer'; this.cast.gather(me.x, me.z, SHOUT_FREE, line ? 8 : 6, line ? 9 : 4, (slot) => (_a, e) => {
      const p = this.body.me().position, dx = p.x - e.position.x, dz = p.z - e.position.z, d = Math.hypot(dx, dz) || 1, keep = 1.3 + slot * (line ? 0.9 : 0.35), v = Math.min(line ? 5 : 3.4, (d - keep) * 2);
      return v <= 0.1 ? { x: 0, z: 0 } : { x: (dx / d) * v, z: (dz / d) * v };
    });
  }
  private interact(dt: number): void {
    if (this.s.input.value('interact') < 0.5) this.quitS = this.takeS = null;
    if (this.asked) {
      const a = this.asked; this.asked = null;
      if (this.body.me().downedS === 0) { interactionsOf(this.s)?.action(a.id, a.at); a.act(); }
    }
    const me = this.body.me(), press = this.s.input.pressed('interact'), choice = this.missions.stage?.choice ?? this.perks.choice;
    this.prompt = null; this.shown = this.options();
    if (me.downedS > 0) return;
    if (this.missions.result?.medal === 'fail' && this.missions.canRetry) { this.prompt = { key: 'E', text: '바로 다시 하기' }; if (press) this.retry(); return; }
    if (choice) { this.prompt = choice; return; }
    if (me.vehicle !== null) return;
    // The player module gets into a vehicle within reach when the prompt says so. During a mission E is for the mission first:
    // whoever talks to somebody at a kerb must not end up in the car that happens to pass.
    const car = this.vehicleNear(), busy = this.missions.running !== null || this.opening.running, theirs = car !== null && busy && this.foreign(car.id);
    if (car && !theirs && car.gap <= SEAT_REACH) { this.prompt = { key: 'E', text: `${car.label} 타기` }; return; }
    let best: Interactable | null = null, d = Infinity;
    for (const a of this.shown.actions) { const e = gapTo(me.position, a.at); if (e < a.radius && e < d && a.text() !== null) { d = e; best = a; } }
    if (best) { this.prompt = { key: 'E', text: best.text()! }; if (press) this.asked = best; return; }
    // A vehicle a few steps away is taken as well, when nothing else is offered here.
    if (car && theirs) {
      const v = this.s.entities.get(car.id)!.velocity; if (car.gap > SEAT_REACH || Math.hypot(v.x, v.z) > 4) return;
      this.prompt = { key: 'E 길게', text: `${car.label} 타기` }; if (press) this.takeS = 0; if (this.takeS === null) return;
      this.takeS += dt; if (this.takeS >= TAKE_S) { this.takeS = null; this.boarding = car.id; } return;
    }
    if (car) { this.prompt = { key: 'E', text: `${car.label} 타기` }; if (press) this.boarding = car.id; return; }
    // With nothing else to do here, holding E leaves the activity.
    if (this.missions.running === null || this.opening.running) return;
    if (press) this.quitS = 0;
    if (this.quitS === null) return;
    this.quitS += dt; this.prompt = { key: 'E', text: '계속 누르면 그만두기' };
    if (this.quitS >= QUIT_S) { this.quitS = null; this.prompt = null; this.missions.abort('quit'); }
  }

  // ---- HUD

  /** The drawn way stays the same while the player follows it; one-way streets would otherwise turn it round at every junction. */
  private path(to: readonly [number, number], label: string, forced?: 'walk' | 'drive'): readonly Vec3[] | null {
    const me = this.body.me(), mode = forced ?? (this.body.driving ? 'drive' : 'walk'), key = `${mode}:${label}:${Math.round(to[0])}:${Math.round(to[1])}`;
    const { route } = this;
    if (key === route.key && this.tick - route.tick <= ROUTE_TICKS) return route.path;
    if (mode === 'walk' && openWay(this.s.world, me.position, vec(to))) { this.route = { key, tick: this.tick, path: [{ ...me.position }, { ...vec(to), y: me.position.y }] }; return this.route.path; }
    if (key === route.key && route.path && route.path.length > 1) {
      let near = 0, d = Infinity;
      for (let i = 0; i < route.path.length; i++) { const e = Math.hypot(route.path[i].x - me.position.x, route.path[i].z - me.position.z); if (e < d) { d = e; near = i; } }
      if (d < (mode === 'drive' ? 16 : 11)) { this.route = { key, tick: this.tick, path: route.path.slice(near) }; return this.route.path; }
    }
    this.route = { key, tick: this.tick, path: this.s.world.route(me.position, vec(to), mode) };
    return this.route.path;
  }
  private write(): void {
    const { hud, world } = this.s, me = this.body.me(), stage = this.missions.stage ?? (this.opening.running ? this.opening.stage : null), c = this.body.character(), filing = this.town.filingShare;
    // The phone takes the price of a car from the balance on the HUD, because it does not know the Game. Whoever pays in goes through pay().
    if (this.shownMoney !== null && hud.money < this.shownMoney && hud.money !== this.g.money) this.g.money = balanceAfter(this.g.money, hud.money - this.shownMoney);
    hud.money = this.shownMoney = this.g.money; hud.credits = this.g.credits; hud.warning = levelOf(this.warning.points); hud.escape = this.warning.escape;
    hud.health = Math.round(me.health); hud.stamina = c && this.body.cruise === 0 ? c.stamina : 1;
    hud.objective = stage?.objective ?? null; hud.hint = stage?.hint ?? null; hud.timer = stage?.timer ?? null;
    hud.gauge = filing !== null ? { label: '소명서 접수', value: filing, goodWhenHigh: true } : stage?.gauge ?? (this.free ? this.sandbox.gauge : null);
    hud.prompt = this.prompt;
    const markers = stage?.goal ? [stage.goal, ...this.shown.markers] : this.shown.markers;
    hud.markers = markers.map((m) => ({ id: m.id, kind: m.kind, label: m.label, position: { x: m.at[0], y: world.ground(m.at[0], m.at[1])?.y ?? me.position.y, z: m.at[1] } }));
    hud.route = stage?.goal?.route ? this.path(stage.goal.at, stage.goal.id, stage.goal.mode) : null;
    const { result } = this.missions;
    if (result === this.shownResult) return;
    this.shownResult = result; hud.result = result;
    // The slip opens after a success in free play. A failure or a story scene must not take the keys away.
    if (result && result.medal !== 'fail' && !this.opening.running && hud.screen === 'playing') hud.screen = 'result'; else if (!result && hud.screen === 'result') hud.screen = 'playing';
  }
}
