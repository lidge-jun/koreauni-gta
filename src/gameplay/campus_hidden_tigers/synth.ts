import {
  exponentialRampToValueAtTime, linearRampToValueAtTime, safeClamp, safeStartOsc, safeStopOsc, safeTime, setParamValue, setValueAtTime,
} from '../../audio/campus_ambience/safe_audio.ts';
import type { CampusAudioContextLike, CampusAudioNodeLike, CampusOscillatorNodeLike } from '../../audio/campus_ambience/safe_audio.ts';
import { settings } from '../../ui/settings.ts';

/** Partials of a small golden bell: ratio to the strike note, share of the loudness, seconds until silence. */
type Overtone = readonly [ratio: number, level: number, seconds: number];
const BELL: readonly Overtone[] = [[0.5, 0.22, 1.7], [1, 1, 1.5], [2, 0.42, 1], [2.76, 0.2, 0.6], [5.4, 0.07, 0.28]];
/** A bowl that hums rather than rings. Two close tones beat slowly against each other. */
const CHIME: readonly Overtone[] = [[1, 1, 1.9], [1.004, 0.7, 1.9], [2.01, 0.3, 1.2], [3.02, 0.12, 0.7]];
/** A major pentatonic run, D5 to D6. */
const FIND_NOTES: readonly number[] = [587.33, 739.99, 880, 1174.66];
/** Goes on to the octave above and ends in a chord. */
const FANFARE_NOTES: readonly (readonly [hz: number, at: number])[] = [
  [587.33, 0], [739.99, 0.11], [880, 0.22], [1174.66, 0.33], [880, 0.52], [1174.66, 0.63], [1479.98, 0.74], [1760, 0.85],
  [587.33, 1.15], [880, 1.15], [1174.66, 1.15], [1479.98, 1.15], [2349.32, 1.27],
];
const HINT_HZ = 880;
const SILENCE = 0.0001;
const ATTACK_S = 0.006;

export interface TigerSynthOptions {
  /** Makes the AudioContext; null plays without sound. */
  readonly createContext?: () => CampusAudioContextLike | null;
}
const defaultContext = (): CampusAudioContextLike | null => {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as CampusAudioContextLike : null;
};
const quietly = (f: () => void): void => { try { f(); } catch { /* the node had already stopped */ } };
const settle = (p: Promise<void> | void): void => { void Promise.resolve(p).catch(() => { /* the browser decides when sound may start */ }); };

interface Sound { readonly bus: CampusAudioNodeLike; readonly tones: Set<CampusOscillatorNodeLike> }

/**
 * Sounds of the golden tigers, all of them made from oscillators. Every value and time on its way to an AudioParam passes through safe_audio.ts.
 * The context is made with the first sound, which comes after the first steps of the player.
 */
export class TigerSynth {
  readonly #create: () => CampusAudioContextLike | null;
  readonly #sounds = new Set<Sound>();
  #ctx: CampusAudioContextLike | null = null;
  #mute = false;
  #disposed = false;

  constructor(options: TigerSynthOptions = {}) {
    this.#create = options.createContext ?? defaultContext;
  }

  get sounding(): boolean { return this.#sounds.size > 0; }

  #context(): CampusAudioContextLike | null {
    if (this.#disposed || this.#mute) return null;
    if (!this.#ctx) {
      try { this.#ctx = this.#create(); } catch { /* no sound device or no free context */ }
      if (!this.#ctx) this.#mute = true;
    }
    if (!this.#ctx || this.#ctx.state === 'closed') return null;
    if (this.#ctx.state === 'suspended') settle(this.#ctx.resume?.());
    return this.#ctx;
  }

  /** cutoff: Hz above which the sound is dulled. */
  #open(level: number, cutoff: number): { ctx: CampusAudioContextLike; sound: Sound; at: number } | null {
    if (typeof document !== 'undefined' && document.hidden) return null;
    // Sliders 0..1, squared like in audio/mixer.ts.
    const volume = (safeClamp(settings.now.master, 0, 1, 0) * safeClamp(settings.now.effects, 0, 1, 0)) ** 2;
    const ctx = volume > 0 ? this.#context() : null;
    if (!ctx) return null;
    const at = safeTime(ctx.currentTime, 0) + 0.02;
    const bus = ctx.createGain();
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    setParamValue(bus.gain, level * volume, 0, 0, 1);
    setParamValue(low.frequency, cutoff, 0, 200, 16000);
    low.connect(bus);
    bus.connect(ctx.destination);
    const sound: Sound = { bus, tones: new Set() };
    this.#sounds.add(sound);
    return { ctx, sound: { bus: low, tones: sound.tones }, at };
  }

  #strike(ctx: CampusAudioContextLike, into: Sound, hz: number, at: number, level: number, partials: readonly Overtone[]): void {
    for (const [ratio, share, seconds] of partials) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      setValueAtTime(osc.frequency, hz * ratio, at, 440, 30, 14000);
      setValueAtTime(env.gain, SILENCE, at, SILENCE, SILENCE, 1);
      linearRampToValueAtTime(env.gain, level * share, at + ATTACK_S, SILENCE, SILENCE, 1);
      exponentialRampToValueAtTime(env.gain, SILENCE, at + seconds, SILENCE, SILENCE, 1);
      osc.connect(env);
      env.connect(into.bus);
      into.tones.add(osc);
      osc.onended = () => {
        osc.disconnect();
        env.disconnect();
        into.tones.delete(osc);
        if (into.tones.size === 0) this.#sweep();
      };
      safeStopOsc(osc, at + seconds + 0.02, safeStartOsc(osc, at));
    }
  }
  /** Takes the sounds off the graph whose last tone has ended. */
  #sweep(): void {
    for (const q of this.#sounds) if (q.tones.size === 0) { q.bus.disconnect(); this.#sounds.delete(q); }
  }

  /** near: 0 at the edge of hearing, 1 beside the statue, where the chime is a little louder and clearer. */
  hint(near: number): void {
    const n = safeClamp(near, 0, 1, 0);
    const open = this.#open(0.1 + 0.16 * n, 1400 + 4200 * n);
    if (!open) return;
    this.#strike(open.ctx, open.sound, HINT_HZ, open.at, 0.5, CHIME);
    this.#strike(open.ctx, open.sound, HINT_HZ * 1.5, open.at + 0.16, 0.32, CHIME);
  }

  /** all: the last of the ten. */
  found(all: boolean): void {
    this.stop();
    const open = this.#open(0.62, 12000);
    if (!open) return;
    if (all) for (const [hz, after] of FANFARE_NOTES) this.#strike(open.ctx, open.sound, hz, open.at + after, 0.17, BELL);
    else FIND_NOTES.forEach((hz, i) => { this.#strike(open.ctx, open.sound, hz, open.at + i * 0.1, 0.24, BELL); });
  }

  /** Silence at once. */
  stop(): void {
    for (const { bus, tones } of this.#sounds) {
      quietly(() => { bus.disconnect(); });
      for (const t of tones) {
        t.onended = null;
        quietly(() => { t.stop(); });
        quietly(() => { t.disconnect(); });
      }
      tones.clear();
    }
    this.#sounds.clear();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.stop();
    this.#disposed = true;
    if (this.#ctx) settle(this.#ctx.close?.());
    this.#ctx = null;
  }
}
