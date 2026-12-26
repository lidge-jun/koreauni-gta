import type { EntityId } from '../contracts/entity.ts';
import type { GameModule, ModuleFactory } from '../contracts/loop.ts';
import type { Surface } from '../contracts/world.ts';
import { onCue, radioState } from './cues.ts';
import { DriverEngine, kindOfEngine, Traffic } from './engines.ts';
import { Library } from './library.ts';
import { Mixer } from './mixer.ts';
import { Piano } from './piano.ts';
import { ACOUSTICS, Rooms } from './rooms.ts';
import { climb } from './synth.ts';
import { Score } from './score.ts';
import { Surroundings } from './surroundings.ts';
import { Loop, Shelter, Shots, type Stage } from './voices.ts';
import { rideOf } from '../ui/ride.ts';
import { settings } from '../ui/settings.ts';

export interface AudioStats { /** 'waiting' until the first click or key. */ state: 'waiting' | AudioContextState; peak: number; music: string; shots: number; traffic: number; megabytes: number; /** zone of the room, 'none' outdoors */ room: string; ms: number[] }
interface Heard { /** 0..1 */ peak: number; /** samples at or above 1 */ over: number; /** share of samples in the bend of the ceiling, 0..1 */ bent: number; /** dB, unweighted, both channels */ level: number }
declare global { interface Window { /** Present only with ?test=1. record() measures what leaves the mixer. */ __audio?: { stats: AudioStats; record(seconds: number): Promise<Heard>; /** Everything loud at the same moment. */ all(): void } } }
const STEP: Record<Surface, string> = { asphalt: 'asphalt', sidewalk: 'stone', stone: 'stone', grass: 'grass', dirt: 'dirt', stairs: 'stairs', water: 'water', indoor: 'indoor', ice: 'ice' };
/** Sound that only colours the scene uses its own numbers, so that game randomness stays the same with and without sound. */
const numbers = (): (() => number) => { let a = 20261223; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; };

export const createModule: ModuleFactory = (s): GameModule => {
  const stats: AudioStats = { state: 'waiting', peak: 0, music: 'none', shots: 0, traffic: 0, megabytes: 0, room: 'none', ms: [] }, off: (() => void)[] = []; let failure: unknown = null; const fail = (e: unknown): void => { failure = e; };
  interface Rig { ctx: AudioContext; stage: Stage; shots: Shots; engine: DriverEngine; traffic: Traffic; score: Score; around: Surroundings; piano: Piano; loops: Record<'skid' | 'smooth' | 'rough' | 'wet' | 'wind' | 'horn' | 'hornScooter' | 'hornBus' | 'cheer', Loop>; meter: Float32Array<ArrayBuffer> }
  /** Made behind the loading screen. The first context of a page starts the sound system of the browser and asks for the device while the page waits, which fell into the first click. */
  let early: AudioContext | null = null;
  let rig: Rig | null = null, starting = false, crash = 0, cheerS = 0, hospital: { x: number; z: number } | null = null; const pressed = { megaphone: -99, roar: -99 }; let tickNow = 0, surge = 0, stroke = 0, swungAt = -99, rewardAt = -1;

  const volumes = (m: Mixer, initial = false): void => { const v = settings.now; m.volume('master', v.master, initial); m.volume('music', v.music, initial); m.volume('radio', v.music, initial); m.volume('effects', v.effects, initial); m.volume('ui', v.effects, initial); m.volume('ambience', v.ambience, initial); };
  // Keep ownership from the first gesture through decoding, including tab changes.
  const visibility = (): void => {
    const ctx = rig?.ctx ?? (starting ? early : null);
    if (!ctx || ctx.state === 'closed') return;
    void (document.hidden ? ctx.suspend() : ctx.resume()).catch((e) => { if (ctx.state !== 'closed') fail(e); });
  };
  const start = (): void => {
    if (document.hidden) return;
    if (rig || starting) { if ((rig?.ctx ?? early)?.state !== 'running') visibility(); return; }
    starting = true;
    const ctx = early ?? new AudioContext({ latencyHint: 'interactive' }), mix = new Mixer(ctx), lib = new Library(s.assets, ctx), rng = numbers(), stage: Stage = { s, mix, lib, fail, rng, shelter: new Shelter(s), rooms: new Rooms(s) };
    early = ctx; visibility();
    lib.start(['shots', 'music_campus']).then(() => {
      if (early !== ctx) return;
      volumes(mix, true);
      const shots = new Shots(stage), loop = (id: string): Loop => new Loop(stage, id, 'effects', null);
      rig = { ctx, stage, shots, engine: new DriverEngine(stage), traffic: new Traffic(stage), score: new Score(stage), around: new Surroundings(stage, shots), piano: new Piano(stage), meter: new Float32Array(new ArrayBuffer(4096 * 4)), loops: { skid: loop('skid'), smooth: loop('roll_smooth'), rough: loop('roll_rough'), wet: loop('roll_wet'), wind: loop('wind'), horn: loop('horn_car'), hornScooter: loop('horn_scooter'), hornBus: loop('horn_bus'), cheer: new Loop(stage, 'cheer', 'ambience', null) } };
      early = null; starting = false;
      shots.prepare().then(() => { if (rig?.ctx === ctx) return stage.mix.prepare(); }).catch(fail); for (const id of ['horn_car', 'horn_scooter', 'skid', 'roll_smooth', 'wind', 'music_rush']) lib.get(id, fail);
    }).catch((e) => {
      if (early !== ctx) return;
      early = null; starting = false;
      void ctx.close().catch(fail);
      fail(e);
    });
  };
  const near = (x: number, z: number, d: number): boolean => { const p = s.entities.get(s.entities.playerId)?.position; return p !== undefined && Math.hypot(p.x - x, p.z - z) < d; };
  const place = (id: EntityId) => s.entities.get(id)?.position;

  const listen = (): void => {
    off.push(onCue((c, step) => { if (!rig) return;
        // Things in the room sound in the room, with its echo.
        if (c === 'coffee' || c === 'page' || c === 'piano') { rig.shots.play(`ui_${c}`, { gain: c === 'coffee' ? 0.5 : 0.45, outdoors: false }); const me = place(s.entities.playerId); if (c === 'piano' && me) rig.piano.play(step, me); return; }
        rig.shots.play(`ui_${c}`, { bus: 'ui', gain: { move: 0.35, tick: 0.5, receipt: 0.4, back: 0.5, post: 0.4, pay: 0.45, press: 0.7, miss: 0.75, alarm: 0.75, punch: 0.6 }[c as string] ?? 0.6, rate: c === 'punch' ? climb(step) : c === 'alarm' ? 1 + Math.min(4, step) * 0.07 : 1 });
        // A large sum is counted twice, a very large one three times.
        if (c === 'money') for (let i = 1; i <= step; i++) rig.shots.play('ui_money', { bus: 'ui', gain: 0.4, delay: i * 0.13, rate: 1 + i * 0.12 }); if (c === 'miss' && step > 0) rig.shots.play('ui_punch', { bus: 'ui', gain: 0.5, delay: 0.12, rate: climb(step) }); if (c === 'alarm') { rig.shots.play('slam', { bus: 'ui', gain: 0.5 }); rig.stage.mix.hit(0.6, 0.45); } if (c === 'punch' || c === 'snap') rig.stage.mix.hit(0.3); }), settings.on(() => { if (rig) volumes(rig.stage.mix); }),
      s.events.on('footstep', ({ id, surface, speed }) => { if (!rig) return; const at = place(id); if (!at) return; const mine = id === s.entities.playerId, paw = s.physics.character(id)?.profile === 'tiger', g = Math.min(1, 0.25 + speed * 0.09) * (mine ? 0.8 : 0.6), inside = surface !== 'ice' && surface !== 'water' ? rig.stage.rooms.at(at) : null, floor = inside && !paw ? ACOUSTICS[inside.zone].step : null, hard = !inside && surface !== 'grass' && surface !== 'water' && surface !== 'ice' && surface !== 'indoor';
        rig.shots.play(paw ? 'paw' : floor === 'marble' || floor === 'wood' ? `step_${floor}${1 + Math.floor(rig.stage.rng() * 3)}` : `step_${floor ?? STEP[surface as Surface] ?? 'stone'}`, { gain: paw ? 0.5 + g * 0.4 : g, at, near: 4, from: id, rate: paw ? 1 : 0.94 + Math.min(0.12, speed * 0.015) }); if (hard && s.environment.wetness > 0.35) rig.shots.play('splash', { gain: g * s.environment.wetness * 0.6, at, near: 4, from: id }); }),
      s.events.on('vehicle.entered', ({ vehicle, actor }) => { const v = s.entities.get(vehicle); if (!rig || !v || actor !== s.entities.playerId || v.archetype === 'officeChair') return; const k = kindOfEngine(v.archetype); if (v.archetype === 'tiger') { rig.shots.play('chuff', { gain: 0.8 }); return; } if (k !== 'scooter' && k !== 'electric') { rig.shots.play('door_open', { gain: 0.6 }); rig.shots.play('door_close', { gain: 0.75, delay: 0.42 }); } if (k && k !== 'electric') rig.shots.play(`start_${k}`, { gain: 0.55, delay: k === 'scooter' ? 0.1 : 0.7 }); }),
      s.events.on('vehicle.exited', ({ vehicle, actor }) => { const v = s.entities.get(vehicle); if (!rig || !v || actor !== s.entities.playerId) return; const k = kindOfEngine(v.archetype); if (k === 'car' || k === 'scooter') rig.shots.play(`stop_${k}`, { gain: 0.5, at: v.position }); if (k === 'car' || k === 'diesel') { rig.shots.play('door_open', { gain: 0.55, delay: 0.1 }); rig.shots.play('door_close', { gain: 0.8, delay: 0.75 }); } }),
      s.events.on('vehicle.collided', ({ vehicle, impulse, at }) => { if (!rig) return; const t = rig.ctx.currentTime, mine = s.entities.get(s.entities.playerId)?.vehicle === vehicle; if (impulse < 250 || t - crash < 0.11) return; crash = t; if (mine) rig.stage.mix.hit(impulse > 2600 ? 0.65 : 0.35, impulse > 9000 ? 0.3 : 0.12); if (impulse > 1200) rig.shots.play('slam', { gain: Math.min(1, 0.35 + impulse / 16000), near: mine ? 9 : 5, at, from: vehicle, rate: impulse > 9000 ? 0.85 : 1.15 }); const k = impulse > 9000 ? 'heavy' : impulse > 2600 ? 'mid' : 'light', g = Math.min(1, 0.35 + Math.log10(impulse / 250) * 0.35); rig.shots.play(`crash_${k}`, { gain: g, near: mine ? 9 : 6, at, from: vehicle }); if (k === 'heavy') rig.shots.play('glass', { gain: 0.6, near: 8, at, delay: 0.05, from: vehicle }); }),
      s.events.on('entity.damaged', ({ target, source, cause, amount }) => { const at = place(target); if (rig && at && cause === 'melee') { const own = source === s.entities.playerId || target === s.entities.playerId; rig.shots.play('thump', { gain: own ? 0.9 : 0.6, at, near: own ? 7 : 4, from: target }); if (own) rig.stage.mix.hit(0.35); } if (rig && at && cause !== 'vehicle') rig.shots.play('hit', { gain: Math.min(1, 0.45 + amount / 60), at, near: 5, from: target }); }), s.events.on('entity.downed', ({ id }) => { const at = place(id); if (rig && at) rig.shots.play('hit', { gain: 0.9, rate: 0.8, at, near: 6, from: id }); }),
      s.events.on('crowd.startled', ({ at, radius }) => { if (!rig) return; if (near(at.x, at.z, 3)) { if (tickNow - pressed.megaphone < 10) { rig.shots.play('megaphone', { gain: 0.8 }); rig.stage.mix.hit(0.45, 0.7); } if (tickNow - pressed.roar < 10) { rig.shots.play('roar', { gain: 0.95 }); rig.shots.play('rumble', { gain: 0.8 }); rig.stage.mix.hit(0.7, 1.1); } } const ids: EntityId[] = []; if (s.entities.query(at.x, at.z, radius, [2], ids) > 2) rig.shots.play('gasp', { gain: 0.7, at, near: 9, delay: 0.25 }); }),
      s.events.on('vehicle.honked', ({ vehicle, at }) => { const v = s.entities.get(vehicle); if (!rig || vehicle === s.entities.get(s.entities.playerId)?.vehicle) return; const k = v ? kindOfEngine(v.archetype) : 'car', r = rig.stage.rng(); rig.shots.play(k === 'scooter' ? 'horn_scooter' : k === 'diesel' ? 'horn_bus' : 'horn_car', { gain: 0.75, at, near: 8, from: vehicle, length: 0.22 + r * 0.45 }); if (r > 0.7) rig.shots.play(k === 'scooter' ? 'horn_scooter' : k === 'diesel' ? 'horn_bus' : 'horn_car', { gain: 0.75, at, near: 8, from: vehicle, length: 0.3, delay: 0.75 }); }),
      s.events.on('mission.changed', ({ state }) => { if (state === 'completed') rewardAt = tickNow + 5; const ids: EntityId[] = [], p = s.entities.get(s.entities.playerId)?.position; if (state === 'completed' && p && s.entities.query(p.x, p.z, 30, [2], ids) >= 5) cheerS = 4; }), s.events.on('player.caught', () => { rig?.shots.play('ui_error', { bus: 'ui', gain: 0.8 }); }));
    const wake = (): void => { start(); }; for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, wake, true); document.addEventListener('visibilitychange', visibility);
    off.push(() => { for (const e of ['pointerdown', 'keydown'] as const) removeEventListener(e, wake, true); document.removeEventListener('visibilitychange', visibility); });
  };

  const record = (seconds: number): Promise<Heard> => new Promise((done, no) => {
    if (!rig) { no(new Error('the sound has not started')); return; } const c = rig.ctx, tap = c.createScriptProcessor(4096, 2, 2); let peak = 0, over = 0, bent = 0, sum = 0, n = 0;
    tap.onaudioprocess = ({ inputBuffer: b }) => { for (let k = 0; k < 2; k++) for (const v of b.getChannelData(k)) { const a = Math.abs(v); peak = Math.max(peak, a); if (a >= 1) over++; if (a > 0.6) bent++; sum += v * v; } n += b.length; if (n >= seconds * c.sampleRate) { tap.onaudioprocess = null; tap.disconnect(); done({ peak, over, bent: bent / n / 2, level: 10 * Math.log10(sum / n + 1e-12) }); } }; rig.stage.mix.meter.connect(tap).connect(c.destination);
  });
  /** Rewards live in the saved game; the busking mission opens a third station. */
  const stations = (): void => { const saved = s.save.read(); radioState.earn(saved.status === 'ok' ? saved.save.progress : {}); };
  const all = (): void => { if (!rig) throw new Error('the sound has not started'); const { shots, stage } = rig, at = { ...s.camera.position }; for (const n of ['megaphone', 'roar', 'rumble', 'slam', 'crash_heavy', 'glass', 'thump', 'hit', 'thunder', 'gasp', 'boost', 'horn_car', 'horn_bus']) shots.play(n, { gain: 1, at: n === 'crash_heavy' ? at : undefined, near: 9 }); for (const n of ['ui_money', 'ui_credit', 'ui_alarm', 'ui_punch', 'ui_miss', 'ui_snap', 'ui_press', 'ui_receipt', 'ui_stamp']) shots.play(n, { bus: 'ui', gain: 0.8 }); stage.mix.hit(0.7, 0.6); };
  const frame = (r: Rig, dt: number): void => {
    const { ctx, stage: { mix }, loops } = r, me = s.entities.get(s.entities.playerId), playing = s.hud.screen === 'playing' || s.hud.screen === 'phone' || s.hud.screen === 'result';
    mix.listen(s.camera.matrixWorld.elements);
    const v = me && me.vehicle !== null ? s.entities.get(me.vehicle) : null, c = v ? s.physics.vehicle(v.id) : null, kind = v ? kindOfEngine(v.archetype) : null, speed = me ? Math.hypot(me.velocity.x, me.velocity.y, me.velocity.z) : 0, wet = s.environment.wetness;
    r.engine.update(playing ? kind : null, c?.rpm ?? 0, playing ? Math.max(s.input.value('throttle'), c && c.speed < 0.5 ? s.input.value('brake') * 0.7 : 0) : 0, Math.abs(c?.speed ?? 0), dt);
    let slip = 0, loose = 0, touching = 0; if (c) for (const w of c.wheels) { if (!w.contact) continue; touching++; const soft = w.surface === 'grass' || w.surface === 'dirt'; if (soft) loose++; else slip = Math.max(slip, w.slip); } const roll = touching ? Math.min(1, Math.abs(c!.speed) / 22) : 0, off = touching ? loose / touching : 0, on = playing ? 1 : 0;
    loops.skid.set(on * (slip > 0.18 && Math.abs(c?.speed ?? 0) > 1.5 ? Math.min(0.8, (slip - 0.18) * 1.5) * (1 - wet * 0.6) : 0), 0.86 + slip * 0.22, 20000, 0.04); loops.smooth.set(on * roll * 0.75 * (1 - off), 0.7 + roll * 0.6); const ride = me && !c ? rideOf(s, me) : null, castor = ride?.kind === 'chair' && ride.feel?.airS === 0 ? Math.min(1, ride.speed / 12) : 0;
    loops.rough.set(on * Math.max(Math.min(1, roll * 1.8) * off * 0.9, castor * 0.85), castor ? 0.9 + castor * 0.75 : 0.75 + roll * 0.5);
    // Blades bite once for every push, and a stored slide is let go with a rush.
    if (ride?.kind === 'skate' && ride.feel && on) { if (ride.feel.stride < stroke - 0.4 && ride.speed > 1) r.shots.play('step_ice', { gain: Math.min(0.9, 0.35 + ride.speed * 0.05) }); stroke = ride.feel.stride; } const push = c?.feel.surge ?? 0; if (push > surge + 0.25 && on) { r.shots.play('boost', { gain: 0.55 + push * 0.35, rate: 0.9 + push * 0.2 }); mix.hit(0.25, 0.2); } surge = push; loops.wet.set(on * roll * wet * (1 - off) * 0.7, 0.9 + roll * 0.3); loops.wind.set(on * Math.min(0.75, (speed / 28) ** 2 * (v ? 0.6 : 1.7)), 0.8 + Math.min(0.5, speed / 50));
    const horn = on && v && kind ? (s.input.value('horn') > 0.5 ? 0.6 : 0) : 0; loops.horn.set(kind === 'car' || kind === 'electric' ? horn : 0, 1, 20000, 0.012); loops.hornScooter.set(kind === 'scooter' ? horn : 0, 1, 20000, 0.012); loops.hornBus.set(kind === 'diesel' ? horn : 0, 1, 20000, 0.012);
    cheerS = Math.max(0, cheerS - dt); loops.cheer.set(cheerS > 0 ? 0.6 : 0, 1, 20000, 0.4);
    const { rooms } = r.stage; if (me) { rooms.update(me.position, dt); r.piano.update(me.position); } const room = rooms.now; mix.shelter(rooms.shut); mix.space(room ? ACOUSTICS[room.zone].space : null, room ? ACOUSTICS[room.zone].wet : 0); if (room?.placeId === 'hana_square' && room.zone === 'lounge') r.piano.prepare(); stats.room = room?.zone ?? 'none';
    r.traffic.update(me?.vehicle ?? null, wet, dt);
    r.around.update(v !== null && v.archetype !== 'tiger' && kind !== 'scooter' && kind !== 'electric', playing, tickNow, dt);
    const h = s.hud, talk = h.subtitle !== null && h.screen === 'playing', q = radioState.now, quiet = hospital !== null && near(hospital.x, hospital.z, 90);
    r.score.update({ screen: h.screen, warning: h.warning, timer: h.timer !== null, night: s.environment.night, driving: kind !== null && kind !== 'electric', station: q.station, onPhone: q.onPhone }, h.result, quiet, dt);
    const still = h.screen === 'paused' || h.screen === 'map'; mix.duck('music', window.__anamFmDj?.heard ? 0 : r.piano.playing ? 0.04 : still ? 0.35 : talk ? 0.42 : room?.zone === 'library' || room?.zone === 'study' ? 0.4 : 1, 0.35); mix.duck('radio', still ? 0.3 : talk ? 0.35 : 1, 0.35); mix.duck('ambience', still ? 0.3 : talk ? 0.65 : 1, 0.4); mix.duck('effects', still ? 0.12 : talk ? 0.75 : 1, 0.3);
    mix.meter.getFloatTimeDomainData(r.meter); let top = 0; for (let i = 0; i < r.meter.length; i += 2) { const a = Math.abs(r.meter[i]); if (a > top) top = a; } stats.peak = Math.max(stats.peak, top);
    stats.state = ctx.state; stats.music = r.score.playing; stats.shots = r.shots.count; stats.traffic = r.traffic.count; stats.megabytes = Math.round(r.stage.lib.bytes / 1e6);
  };
  return {
    name: 'audio',
    async init() { if (typeof AudioContext !== 'undefined') { early = new AudioContext({ latencyHint: 'interactive' }); void early.suspend().catch(fail); } const h = s.world.findByName('고려대학교 안암병원')[0]; if (h) { let x = 0, z = 0; for (const p of h.ring) { x += p[0] / h.ring.length; z += p[1] / h.ring.length; } hospital = { x, z }; } s.scene.userData.audioStats = stats; if (new URLSearchParams(location.search).get('test') === '1') window.__audio = { stats, record, all }; listen(); stations(); },
    tick: { input({ tick }) { tickNow = tick; if (s.input.pressed('megaphone')) pressed.megaphone = tick; if (s.input.pressed('roar')) pressed.roar = tick; if (tick === rewardAt) stations();
      const me = s.entities.get(s.entities.playerId); if (s.input.pressed('shove') && me && me.vehicle === null && me.downedS <= 0 && tick - swungAt > 32) { swungAt = tick; rig?.shots.play('swing', { gain: 0.55 }); } } },
    frame: { ui({ frameDt }) { if (failure) { const e = failure; failure = null; throw e instanceof Error ? e : new Error(String(e)); } if (!rig) return; const t = performance.now(); frame(rig, Math.min(0.1, frameDt)); stats.ms.push(performance.now() - t); if (stats.ms.length > 1200) stats.ms.splice(0, 600); } },
    reset() { rig?.piano.stop(0.1); rig?.stage.rooms.reset(); rewardAt = -1; surge = stroke = 0; swungAt = -99; stations(); },
    dispose() { starting = false; for (const f of off.splice(0)) f(); if (early) { void early.close().catch(fail); early = null; } if (rig) { rig.shots.dispose(); rig.engine.dispose(); rig.traffic.dispose(); rig.score.dispose(); rig.around.dispose(); rig.piano.dispose(); for (const l of Object.values(rig.loops)) l.dispose(); void rig.ctx.close().catch(fail); rig = null; } },
  };
};
