/**
 * The carillon of 'campus_clocks': tuned bells made of sine partials, no sound file.
 *
 *   partial -> envelope -> bells -> tone -> pan -> place -> volume -> gate -> speakers
 *
 * audio/polish and audio/campus_ambience already ring a Westminster chime on the hour around 본관 and 중앙광장, in E major. Where those can
 * be heard, this carillon answers after them in the same key. Elsewhere, such as at 하나스퀘어, it rings on the hour.
 * Every value on its way to an AudioParam passes through safe_audio.ts or Glide and is finite.
 */
import {
  exponentialRampToValueAtTime,
  linearRampToValueAtTime,
  safeClamp,
  safeStartOsc,
  safeStopOsc,
  safeTime,
  setParamValue,
  setValueAtTime,
  type CampusAudioContextLike,
  type CampusAudioNodeLike,
  type CampusGainNodeLike,
  type CampusOscillatorNodeLike,
  type SafeAudioParamLike,
} from '../../audio/campus_ambience/safe_audio.ts';
import { computeClockTowerAudibility } from '../../audio/campus_ambience/zones.ts';
import { Glide } from '../../audio/campus_water_sfx/glide.ts';
import { radioState } from '../../audio/cues.ts';
import { kindOfEngine } from '../../audio/engines.ts';
import { Rooms } from '../../audio/rooms.ts';
import type { Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { CLOCK_SITES, wrapMinutes } from './sites.ts';

// ---- when

/** A larger step of the clock than this is a jump: somebody set the time. Game minutes. */
export const MAX_STEP_MIN = 2;
/** Shortest pause between two chimes, real seconds. */
export const MIN_GAP_S = 20;

/** Tells the hour when the running clock passes it. Jumps, steps back and standing still only move the last known time. */
export class HourTracker {
  /** NaN before the first look. */
  #last = Number.NaN;
  #restS = 0;

  /** dt: real seconds since the last call. */
  update(clockMinutes: number, dt: number): number | null {
    if (dt > 0 && Number.isFinite(dt)) this.#restS = Math.max(0, this.#restS - dt);
    const now = wrapMinutes(clockMinutes);
    const last = this.#last;
    this.#last = now;
    let step = now - last;
    if (step < -720) step += 1440;
    if (!(step > 0 && step <= MAX_STEP_MIN)) return null;
    const hour = Math.floor(now / 60) % 24;
    if (hour === Math.floor(last / 60) % 24 || this.#restS > 0) return null;
    this.#restS = MIN_GAP_S;
    return hour;
  }

  reset(): void {
    this.#last = Number.NaN;
    this.#restS = 0;
  }
}

// ---- where

/** Nothing is heard from here on, metres. */
export const CHIME_RADIUS_M = 260;
export interface ChimeSource { readonly id: string; readonly x: number; readonly z: number }
/** The tower of 본관 and the four clocks. The closest one is heard. */
export const CHIME_SOURCES: readonly ChimeSource[] = [{ id: 'main_hall', x: -153.17, z: -136.62 }, ...CLOCK_SITES];

/** 1 at the source, falling smoothly to exactly 0 at the radius. 0 for broken numbers. */
export function chimeFalloff(distance: number): number {
  if (!(distance >= 0) || distance >= CHIME_RADIUS_M) return 0;
  return (1 - distance / CHIME_RADIUS_M) ** 1.7;
}

/** Index of the closest source, or -1 for a broken position. */
export function nearestSource(x: number, z: number): number {
  let best = -1;
  let gap = Infinity;
  for (let i = 0; i < CHIME_SOURCES.length; i++) {
    const d = Math.hypot(CHIME_SOURCES[i]!.x - x, CHIME_SOURCES[i]!.z - z);
    if (d < gap) {
      gap = d;
      best = i;
    }
  }
  return best;
}

// ---- what

/** Partials of a tuned bell: hum, prime, minor third, fifth, octave and three above. The high ones fade first. */
export const BELL_PARTIALS: readonly (readonly [ratio: number, level: number, ring: number])[] = [
  [0.5, 0.17, 1], [1, 0.24, 0.66], [1.2, 0.17, 0.5], [1.5, 0.08, 0.38], [2, 0.2, 0.34], [2.67, 0.07, 0.2], [3, 0.05, 0.15], [4.2, 0.02, 0.09],
];
const NOTE = { E4: 329.63, Fs4: 369.99, Gs4: 415.3, B4: 493.88, Cs5: 554.37, E5: 659.26, Fs5: 739.99 } as const;
/** The full phrase rings at these hours, a short one at the others. */
export const FULL_HOURS: readonly number[] = [9, 12, 18];
const FULL = [NOTE.Gs4, NOTE.B4, NOTE.E5, NOTE.Fs5, NOTE.E5, NOTE.Cs5, NOTE.B4, NOTE.Gs4] as const;
const SHORT = [NOTE.E5, NOTE.Cs5, NOTE.B4, NOTE.Gs4] as const;

export interface Strike { /** Hz */ readonly hz: number; /** seconds after the start */ readonly at: number; readonly level: number }
/** Bells of one hour. From 22:00 to 06:00 they are struck softly. */
export function pealOf(hour: number): readonly Strike[] {
  const full = FULL_HOURS.includes(hour);
  const soft = hour >= 22 || hour < 6 ? 0.55 : 1;
  const phrase = full ? FULL : SHORT;
  const out = phrase.map((hz, i): Strike => ({ hz, at: i * 0.5 + (i >= 4 ? 0.25 : 0), level: 0.8 * soft }));
  const after = phrase.length * 0.5 + (full ? 0.65 : 0.4);
  for (let i = 0; i < (full ? 3 : 1); i++) out.push({ hz: NOTE.E4, at: after + i * 1.5, level: soft });
  return out;
}
/** Seconds until the hum of a bell has faded. Large bells ring longer. */
export const ringSeconds = (hz: number): number => safeClamp(3.6 * Math.sqrt(NOTE.E4 / hz), 1.5, 4.5, 2);
/** Peak of one bell beside the source, before the volume sliders. */
export const BELL_LEVEL = 0.2;
/** The chimes of audio/polish and audio/campus_ambience have faded by then, seconds. */
export const ANSWER_DELAY_S = 6.4;
const LEAD_S = 0.08;

export interface ChimePannerLike extends CampusAudioNodeLike { readonly pan: SafeAudioParamLike }
export interface ChimeAudioContext extends CampusAudioContextLike { createStereoPanner?(): ChimePannerLike }

const quietly = (f: () => void): void => { try { f(); } catch { /* the node had already stopped */ } };

export class BellEngine {
  readonly #ctx: ChimeAudioContext;
  readonly #fixed: CampusAudioNodeLike[] = [];
  readonly #bells: CampusGainNodeLike;
  readonly #tone: Glide;
  readonly #pan: Glide | null;
  readonly #place: Glide;
  readonly #volume: Glide;
  readonly #gate: Glide;
  readonly #oscillators: CampusOscillatorNodeLike[] = [];
  readonly #envelopes: CampusGainNodeLike[] = [];
  #endsAt = 0;
  #disposed = false;

  constructor(ctx: ChimeAudioContext) {
    this.#ctx = ctx;
    const gain = (value: number): CampusGainNodeLike => {
      const g = ctx.createGain();
      setParamValue(g.gain, value, 0, 0, 1);
      this.#fixed.push(g);
      return g;
    };
    this.#bells = gain(1);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    setParamValue(tone.Q, 0.5, 0.5, 0.1, 10);
    this.#fixed.push(tone);
    this.#tone = new Glide(tone.frequency, 6000, 200, 12000, 2000);
    const panner = ctx.createStereoPanner?.() ?? null;
    if (panner) this.#fixed.push(panner);
    this.#pan = panner && new Glide(panner.pan, 0, -1, 1, 0);
    const place = gain(0);
    const volume = gain(0);
    const gate = gain(0);
    this.#place = new Glide(place.gain, 0, 0, 1);
    this.#volume = new Glide(volume.gain, 0, 0, 1);
    this.#gate = new Glide(gate.gain, 0, 0, 1);
    this.#bells.connect(tone);
    if (panner) {
      tone.connect(panner);
      panner.connect(place);
    } else tone.connect(place);
    place.connect(volume);
    volume.connect(gate);
    gate.connect(ctx.destination);
  }

  #now(): number { return safeTime(this.#ctx.currentTime, 0); }
  /** Bells are ringing or about to. */
  get sounding(): boolean { return this.#oscillators.length > 0; }
  get voices(): number { return this.#oscillators.length; }

  /** Sliders 0..1, squared like in audio/mixer.ts. */
  setVolumes(master: number, ambience: number): void {
    if (this.#disposed) return;
    const v = safeClamp(master, 0, 1, 0) * safeClamp(ambience, 0, 1, 0);
    this.#volume.to(v * v, this.#now(), 0.06);
  }
  /** Closed means exactly 0 after a moment. */
  setOpen(open: boolean): void {
    if (!this.#disposed) this.#gate.to(open ? 1 : 0, this.#now(), open ? 0.25 : 0.08);
  }
  /** level 0..1, pan -1..1, treble in Hz. */
  setPlace(level: number, pan: number, hz: number): void {
    if (this.#disposed) return;
    const now = this.#now();
    this.#place.to(level, now, 0.2);
    this.#pan?.to(pan, now, 0.2);
    this.#tone.to(hz, now, 0.2);
  }

  /** Rings all bells of an hour. False while another chime has not ended. */
  ring(strikes: readonly Strike[], delayS = 0): boolean {
    if (this.#disposed || this.sounding || strikes.length === 0) return false;
    const begin = this.#now() + LEAD_S + safeClamp(delayS, 0, 30, 0);
    this.#endsAt = begin;
    for (const s of strikes) this.#strike(s, begin + safeClamp(s.at, 0, 60, 0));
    return true;
  }

  #strike(s: Strike, at: number): void {
    const hz = safeClamp(s.hz, 60, 4000, NOTE.E4);
    const long = ringSeconds(hz);
    const level = safeClamp(s.level, 0, 1, 0) * BELL_LEVEL;
    for (const [ratio, share, ring] of BELL_PARTIALS) {
      const osc = this.#ctx.createOscillator();
      const env = this.#ctx.createGain();
      const end = at + long * ring;
      osc.type = 'sine';
      setParamValue(osc.frequency, hz * ratio, NOTE.E4, 20, 12000);
      // The clapper: up within milliseconds, then an even fall in decibels, and exactly 0 at the end.
      setParamValue(env.gain, 0, 0, 0, 1);
      setValueAtTime(env.gain, 0, at, 0, 0, 1);
      linearRampToValueAtTime(env.gain, level * share, at + 0.004, 0, 0, 1);
      exponentialRampToValueAtTime(env.gain, level * share * 0.001, end, 0.0001, 0.00001, 1);
      linearRampToValueAtTime(env.gain, 0, end + 0.02, 0, 0, 1);
      osc.connect(env);
      env.connect(this.#bells);
      safeStartOsc(osc, at);
      safeStopOsc(osc, end + 0.03, at);
      this.#oscillators.push(osc);
      this.#envelopes.push(env);
      this.#endsAt = Math.max(this.#endsAt, end + 0.05);
    }
  }

  /** Takes the nodes away once the last bell has faded. */
  update(): void {
    if (this.sounding && this.#now() >= this.#endsAt) this.silence();
  }
  silence(): void {
    for (const o of this.#oscillators) {
      quietly(() => { o.stop(); });
      quietly(() => { o.disconnect(); });
    }
    for (const e of this.#envelopes) quietly(() => { e.disconnect(); });
    this.#oscillators.length = this.#envelopes.length = 0;
  }
  dispose(): void {
    if (this.#disposed) return;
    this.silence();
    this.#disposed = true;
    for (const n of this.#fixed) quietly(() => { n.disconnect(); });
    this.#fixed.length = 0;
  }
}

// ---- in the game

/** Kept in scene.userData.campusClocksChime. */
export interface ChimeStats {
  state: 'waiting' | 'headless' | 'disposed' | AudioContextState;
  /** The running game can be heard here: no menu, no title, no hidden tab. */
  open: boolean;
  /** Hours the clock has passed, and chimes that were rung for them. */
  hours: number;
  rings: number;
  lastHour: number;
  /** 0..1 at the ears during the last chime, before the volume sliders. */
  level: number;
}
export interface ChimeOptions {
  /** Makes the AudioContext; null plays without sound. */
  readonly createContext?: () => ChimeAudioContext | null;
  /** Does not wait for the first key or click. */
  readonly startImmediately?: boolean;
}

/** Radio, talk and the closed windows of a car, as in campus_ambience and campus_water_sfx. */
const RADIO_GAIN = 0.25;
const TALK_GAIN = 0.65;
const CAR_GAIN = 0.55;
const LOOK_S = 0.12;
/** The context rests after this long without a bell; a chime that the browser holds back is dropped after WAIT_S. Seconds. */
const IDLE_S = 1;
const WAIT_S = 2;

const defaultContext = (): ChimeAudioContext | null => {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as ChimeAudioContext : null;
};
const settle = (p: Promise<void> | void): void => { void Promise.resolve(p).catch(() => { /* the browser decides when sound may start */ }); };
const pageHidden = (): boolean => typeof document !== 'undefined' && document.hidden === true;

export class CampusChime {
  readonly stats: ChimeStats = { state: 'waiting', open: false, hours: 0, rings: 0, lastHour: -1, level: 0 };
  readonly #s: Services;
  readonly #options: ChimeOptions;
  readonly #hours = new HourTracker();
  readonly #rooms: Rooms | null;
  #off: (() => void)[] = [];
  #ctx: ChimeAudioContext | null = null;
  #engine: BellEngine | null = null;
  #awake: boolean;
  #noSound = false;
  #disposed = false;
  #lookS = 0;
  #shut = 0;
  #idleS = 0;
  #waitS = 0;

  constructor(s: Services, options: ChimeOptions = {}) {
    this.#s = s;
    this.#options = options;
    this.#awake = options.startImmediately ?? false;
    this.#rooms = s.world && s.places ? new Rooms(s) : null;
    if (s.scene?.userData) s.scene.userData.campusClocksChime = this.stats;
    this.#off.push(settings.on(() => { this.#volumes(); }));
    if (typeof globalThis.addEventListener === 'function') {
      const wake = (): void => { this.#awake = true; };
      for (const type of ['pointerdown', 'keydown'] as const) {
        globalThis.addEventListener(type, wake, true);
        this.#off.push(() => { globalThis.removeEventListener(type, wake, true); });
      }
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      // Frames stop in a hidden tab, so the bells have to stop here.
      const onVisibility = (): void => { if (document.hidden) this.#rest(); };
      document.addEventListener('visibilitychange', onVisibility);
      this.#off.push(() => { document.removeEventListener('visibilitychange', onVisibility); });
    }
  }

  #volumes(): void { this.#engine?.setVolumes(settings.now.master, settings.now.ambience); }

  #start(): void {
    if (this.#engine || this.#noSound) return;
    try { this.#ctx = (this.#options.createContext ?? defaultContext)(); } catch { /* no sound device or no free context */ }
    if (!this.#ctx) {
      this.#noSound = true;
      return;
    }
    this.#engine = new BellEngine(this.#ctx);
    this.#volumes();
  }

  /** Ends all bells and lets the context rest. */
  #rest(): void {
    this.#engine?.silence();
    this.#idleS = 0;
    if (this.#ctx?.state === 'running') settle(this.#ctx.suspend?.());
  }

  /** 0 under the sky, up to 1 behind closed walls. */
  #walls(x: number, y: number, z: number, dt: number): number {
    this.#lookS -= dt;
    if (this.#lookS > 0) return this.#shut;
    this.#lookS = LOOK_S;
    this.#rooms?.update({ x, y, z }, LOOK_S);
    this.#shut = safeClamp(this.#rooms?.shut ?? 0, 0, 1, 0);
    if (this.#shut === 0 && this.#s.world?.ground(x, z, y)?.surface === 'indoor') this.#shut = 1;
    return this.#shut;
  }

  /** Places the bells around the listener. Returns the level at the ears, 0 indoors and out of reach. */
  #listen(dt: number): number {
    const { entities, camera, hud, environment, scene } = this.#s;
    const me = entities?.get(entities.playerId) ?? null;
    const at = me?.position ?? camera?.position;
    const near = at ? nearestSource(at.x, at.z) : -1;
    if (!at || near < 0) return 0;
    const dx = CHIME_SOURCES[near]!.x - at.x;
    const dz = CHIME_SOURCES[near]!.z - at.z;
    const d = Math.hypot(dx, dz);
    let level = chimeFalloff(d);
    if (level <= 0) return 0;
    let hz = 1500 + 5500 * level;

    const ride = me && me.vehicle !== null ? entities.get(me.vehicle) : null;
    const engine = ride ? kindOfEngine(ride.archetype) : null;
    const car = engine === 'car' || engine === 'diesel';
    const radio = radioState.now;
    const dj = (scene?.userData?.anamFmDjStats as { heard?: boolean } | undefined)?.heard === true;
    if (dj || (radio.station !== 0 && (radio.onPhone || car))) level *= RADIO_GAIN;
    if (car) {
      level *= CAR_GAIN;
      hz = Math.min(hz, 2600);
    }
    if (hud?.subtitle) level *= TALK_GAIN;
    level *= 1 - 0.25 * safeClamp(environment?.rain ?? 0, 0, 1, 0);
    // Even beside an open door the walls count as more than half shut, so every room is silent.
    level *= Math.max(0, 1 - 2.5 * this.#walls(at.x, at.y, at.z, dt));

    const m = camera?.matrixWorld?.elements;
    const right = m ? Math.hypot(m[0]!, m[2]!) : 0;
    const side = m && right > 1e-6 ? (dx * m[0]! + dz * m[2]!) / (right * Math.max(12, d)) : 0;
    this.#engine?.setPlace(level, side * 0.7, hz);
    return safeClamp(level, 0, 1, 0);
  }

  /** Once per frame. Without a chime it only looks at the clock. */
  update(frameDt: number): void {
    if (this.#disposed) return;
    const dt = safeClamp(frameDt, 0, 0.1, 0);
    const screen = this.#s.hud?.screen;
    const open = (screen === 'playing' || screen === 'phone' || screen === 'result') && !pageHidden();
    this.stats.open = open;
    if (open && this.#awake) this.#start();
    this.#engine?.setOpen(open);
    const hour = this.#hours.update(this.#s.environment?.clockMinutes ?? Number.NaN, dt);
    if (hour !== null) {
      this.stats.hours++;
      this.stats.lastHour = hour;
      if (open) this.#ring(hour);
    }
    if (this.#engine) this.#run(open, dt);
    this.stats.state = this.#ctx?.state ?? (this.#noSound ? 'headless' : 'waiting');
  }

  #ring(hour: number): void {
    this.#lookS = 0;
    const level = this.#listen(0);
    this.stats.level = level;
    if (level <= 0.002 || settings.now.master <= 0 || settings.now.ambience <= 0) return;
    const at = this.#s.entities?.get(this.#s.entities.playerId)?.position ?? this.#s.camera.position;
    const others = computeClockTowerAudibility(at.x, at.z) > 0.01;
    if (!this.#engine?.ring(pealOf(hour), others ? ANSWER_DELAY_S : 0)) return;
    this.stats.rings++;
    this.#waitS = 0;
    if (this.#ctx!.state !== 'running') settle(this.#ctx!.resume?.());
  }

  #run(open: boolean, dt: number): void {
    const engine = this.#engine!;
    const running = this.#ctx!.state === 'running';
    engine.update();
    if (engine.sounding) {
      this.#idleS = 0;
      if (open) this.stats.level = this.#listen(dt);
      // Heard minutes later, a chime would tell the wrong hour.
      this.#waitS = running ? 0 : this.#waitS + dt;
      if (this.#waitS > WAIT_S) engine.silence();
      return;
    }
    this.#idleS = running ? this.#idleS + dt : 0;
    if (this.#idleS > IDLE_S) this.#rest();
  }

  reset(): void {
    this.#hours.reset();
    this.#rooms?.reset();
    this.#engine?.silence();
    this.#lookS = this.#shut = this.#idleS = this.#waitS = 0;
    this.stats.hours = this.stats.rings = this.stats.level = 0;
    this.stats.lastHour = -1;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const f of this.#off) f();
    this.#off = [];
    this.#engine?.dispose();
    this.#engine = null;
    if (this.#ctx) settle(this.#ctx.close?.());
    this.#ctx = null;
    this.stats.open = false;
    this.stats.state = 'disposed';
    const data = this.#s.scene?.userData;
    if (data?.campusClocksChime === this.stats) delete data.campusClocksChime;
  }
}
