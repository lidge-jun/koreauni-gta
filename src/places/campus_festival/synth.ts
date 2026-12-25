/**
 * The cheer in sound: big drum, brass and a roar of the crowd, about four seconds, made with Web Audio alone. The melody
 * was written for this module. Every number passes the limits below, so no AudioParam ever gets NaN.
 */
import type { SynthAudioContext } from '../../gameplay/ku_activities/synth.ts';

export type { SynthAudioContext };

/** Exponential ramps never reach zero. */
const MIN_EXP_VALUE = 1e-4;
const safeFinite = (v: number, fallback: number, min: number, max: number): number => Math.max(min, Math.min(max, Number.isFinite(v) ? v : fallback));
const safePositive = (v: number, fallback: number, min: number, max: number): number => safeFinite(v, fallback, Math.max(MIN_EXP_VALUE, min), max);
/** A point in time that is never negative, and an offset that never goes back. */
const safeTime = (t: number, offsetS = 0): number => (Number.isFinite(t) && t > 0 ? t : 0) + (Number.isFinite(offsetS) && offsetS > 0 ? offsetS : 0);

export const BPM = 132;
const BEAT_S = 60 / BPM;
/** Beat and strength. */
const DRUM: readonly (readonly [beat: number, strength: number])[] = [
  [0, 1], [1, 1], [1.5, 0.6], [2, 1], [3, 0.7], [3.5, 0.7],
  [4, 1], [5, 1], [5.5, 0.6], [6, 1], [6.5, 0.7], [7, 1], [7.5, 1],
];
/** Beat, length in beats and MIDI notes from low to high. */
const BRASS: readonly (readonly [beat: number, beats: number, notes: readonly number[]])[] = [
  [0, 0.8, [46, 58, 62, 65]], [1, 0.4, [46, 58, 62, 65]], [1.5, 0.4, [46, 60, 63, 67]], [2, 1.6, [51, 58, 63, 67]],
  [4, 0.8, [53, 57, 60, 65]], [5, 0.4, [53, 57, 60, 65]], [5.5, 0.4, [53, 60, 63, 69]], [6, 2.4, [46, 62, 65, 70]],
];
export const CHEER_SOUND_S = 4;

const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

export class CheerSynth {
  private ctx: SynthAudioContext | null;
  private readonly own: boolean;
  private noise: AudioBuffer | null = null;
  private done = false;

  /** Without an argument it opens a context of its own at the first cheer, which follows a key press. Null stays silent. */
  constructor(injected?: SynthAudioContext | null) {
    this.ctx = injected ?? null;
    this.own = injected === undefined;
  }

  private open(): SynthAudioContext | null {
    if (this.done) return null;
    if (!this.ctx && this.own && typeof AudioContext !== 'undefined') {
      try { this.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return null; }
    }
    if (this.ctx?.state === 'suspended') void Promise.resolve(this.ctx.resume()).catch(() => {});
    return this.ctx;
  }

  private hiss(ctx: SynthAudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const rate = Math.round(safePositive(ctx.sampleRate, 44100, 8000, 192000));
    const buffer = ctx.createBuffer(1, rate, rate);
    const data = buffer.getChannelData(0);
    let seed = 0x1905;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
    return (this.noise = buffer);
  }

  /** Rises to peak within attack seconds and has died away at the end. */
  private envelope(ctx: SynthAudioContext, out: AudioNode, t: number, attack: number, end: number, peak: number): GainNode {
    const g = ctx.createGain();
    const loud = safePositive(peak, 0.05, MIN_EXP_VALUE, 1);
    g.gain.setValueAtTime(MIN_EXP_VALUE, safeTime(t));
    g.gain.exponentialRampToValueAtTime(loud, safeTime(t, attack));
    g.gain.exponentialRampToValueAtTime(MIN_EXP_VALUE, safeTime(Math.max(end, t + attack + 0.01)));
    g.connect(out);
    return g;
  }

  private drum(ctx: SynthAudioContext, out: AudioNode, t: number, strength: number): void {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(safePositive(120 + strength * 30, 140, 40, 400), safeTime(t));
    osc.frequency.exponentialRampToValueAtTime(safePositive(46, 46, 30, 400), safeTime(t, 0.2));
    osc.connect(this.envelope(ctx, out, t, 0.004, t + 0.42, 0.62 * strength));
    osc.start(safeTime(t));
    osc.stop(safeTime(t, 0.45));

    const stick = ctx.createBufferSource();
    stick.buffer = this.hiss(ctx);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(safePositive(900, 900, 100, 8000), safeTime(t));
    stick.connect(tone);
    tone.connect(this.envelope(ctx, out, t, 0.002, t + 0.06, 0.3 * strength));
    stick.start(safeTime(t));
    stick.stop(safeTime(t, 0.08));
  }

  private brass(ctx: SynthAudioContext, out: AudioNode, t: number, lengthS: number, notes: readonly number[]): void {
    const end = t + lengthS;
    // The lips open: bright at the start, then softer.
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(safePositive(500, 500, 100, 8000), safeTime(t));
    tone.frequency.exponentialRampToValueAtTime(safePositive(2600, 2600, 100, 8000), safeTime(t, 0.06));
    tone.frequency.exponentialRampToValueAtTime(safePositive(1100, 1100, 100, 8000), safeTime(end));
    tone.connect(this.envelope(ctx, out, t, 0.03, end + 0.06, 0.34));
    for (const note of notes) {
      for (const detune of [-5, 6]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(safePositive(hz(note) * 2 ** (detune / 1200), 220, 30, 6000), safeTime(t));
        const level = ctx.createGain();
        level.gain.setValueAtTime(safeFinite(0.13, 0.1, 0, 1), safeTime(t));
        osc.connect(level);
        level.connect(tone);
        osc.start(safeTime(t));
        osc.stop(safeTime(end, 0.08));
      }
    }
  }

  private roar(ctx: SynthAudioContext, out: AudioNode, t: number, end: number): void {
    const crowd = ctx.createBufferSource();
    crowd.buffer = this.hiss(ctx);
    crowd.loop = true;
    const tone = ctx.createBiquadFilter();
    tone.type = 'bandpass';
    tone.frequency.setValueAtTime(safePositive(700, 700, 100, 8000), safeTime(t));
    tone.frequency.exponentialRampToValueAtTime(safePositive(1250, 1250, 100, 8000), safeTime(t, 0.5));
    tone.Q.setValueAtTime(safeFinite(1.1, 1, 0.1, 10), safeTime(t));
    crowd.connect(tone);
    tone.connect(this.envelope(ctx, out, t, 0.45, end, 0.2));
    crowd.start(safeTime(t));
    crowd.stop(safeTime(end, 0.02));
  }

  /** Plays the whole cheer. volume: 0..1. Returns false when there is no sound to play it with. */
  cheer(volume = 1): boolean {
    const ctx = this.open();
    if (!ctx) return false;
    const t = safeTime(ctx.currentTime, 0.02);
    const master = ctx.createGain();
    master.gain.setValueAtTime(safeFinite(volume, 0.7, 0, 1) * 0.8, safeTime(t));
    master.connect(ctx.destination);
    for (const [beat, strength] of DRUM) this.drum(ctx, master, t + beat * BEAT_S, strength);
    for (const [beat, beats, notes] of BRASS) this.brass(ctx, master, t + beat * BEAT_S, Math.min(beats * BEAT_S, CHEER_SOUND_S - 0.1 - beat * BEAT_S), notes);
    this.roar(ctx, master, t + 5.5 * BEAT_S, t + CHEER_SOUND_S);
    return true;
  }

  dispose(): void {
    if (this.done) return;
    this.done = true;
    if (this.own && this.ctx) void Promise.resolve(this.ctx.close()).catch(() => {});
    this.ctx = null;
    this.noise = null;
  }
}
