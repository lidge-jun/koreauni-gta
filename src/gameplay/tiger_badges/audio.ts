import {
  exponentialRampToValueAtTime, linearRampToValueAtTime, safeClamp, safeGain, safeTime, setParamValue, setValueAtTime,
} from '../../audio/polish/safe_param.ts';
import { settings } from '../../ui/settings.ts';

/**
 * Sounds of the badges, made with oscillators: the golden bell of a find and the quiet glitter of a badge nearby.
 * Every AudioParam is written through src/audio/polish/safe_param.ts, which lets no NaN or infinity pass.
 */

/** Partials of a small cast bell: ratio to the strike note, share of the loudness, seconds until silence. */
const BELL: readonly (readonly [ratio: number, level: number, seconds: number])[] = [
  [0.5, 0.35, 1.9],
  [1, 1, 1.5],
  [1.19, 0.4, 1.1],
  [2, 0.45, 0.9],
  [2.74, 0.22, 0.55],
  [4.07, 0.12, 0.32],
];
/** D5 F#5 A5, and for a milestone D6 F#6 on top. */
const FIND_NOTES = [587.33, 739.99, 880];
const MILESTONE_NOTES = [...FIND_NOTES, 1174.66, 1479.98];
const GLITTER_NOTES = [2637, 3520, 3136, 4186];
const SILENCE = 0.0001;

export class TigerChime {
  #ctx: AudioContext | null;
  readonly #own: boolean;
  readonly #playing = new Set<{ nodes: OscillatorNode[]; out: GainNode }>();
  #disposed = false;

  /** Without a context it opens one of its own with the first sound. */
  constructor(ctx: AudioContext | null = null) {
    this.#ctx = ctx;
    this.#own = ctx === null;
  }

  /** milestone adds two notes on top. */
  find(milestone = false): void {
    const voice = this.#open(1, 0);
    if (!voice) return;
    const { ctx, t, out, nodes } = voice;
    // A short growl below the bell.
    const growl = this.#tone(ctx, out, nodes, 'sawtooth', 74, t, 0.42, 0.16, 320);
    exponentialRampToValueAtTime(growl.frequency, 49, t + 0.42, 49, 20, 200);
    (milestone ? MILESTONE_NOTES : FIND_NOTES).forEach((note, i) => {
      for (const [ratio, level, seconds] of BELL) this.#tone(ctx, out, nodes, 'sine', note * ratio, t + 0.05 + i * 0.11, seconds, level * 0.13);
    });
    this.#close(voice);
  }

  /** near: 0 at the edge of hearing, 1 beside the badge. pan: -1 left, 1 right. */
  glitter(near: number, pan: number): void {
    const voice = this.#open(0.2 + 0.3 * safeClamp(near, 0, 1), pan);
    if (!voice) return;
    const { ctx, t, out, nodes } = voice;
    GLITTER_NOTES.forEach((note, i) => { this.#tone(ctx, out, nodes, 'sine', note, t + i * 0.075, 0.34, 0.2); });
    this.#close(voice);
  }

  #context(): AudioContext | null {
    if (this.#disposed) return null;
    if (!this.#ctx && this.#own && typeof AudioContext !== 'undefined') this.#ctx = new AudioContext({ latencyHint: 'interactive' });
    // The browser may refuse until the first key or click. The next sound asks again.
    if (this.#ctx?.state === 'suspended') void this.#ctx.resume().catch(() => {});
    return this.#ctx;
  }

  #open(level: number, pan: number): { ctx: AudioContext; t: number; out: GainNode; nodes: OscillatorNode[] } | null {
    const volume = safeGain(settings.now.master * settings.now.effects, 0, 1);
    if (volume <= 0) return null;
    const ctx = this.#context();
    if (!ctx) return null;
    const out = ctx.createGain();
    setParamValue(out.gain, level * volume, 0, 0, 1);
    const side = ctx.createStereoPanner();
    setParamValue(side.pan, pan, 0, -1, 1);
    out.connect(side).connect(ctx.destination);
    return { ctx, t: safeTime(ctx.currentTime) + 0.01, out, nodes: [] };
  }

  #tone(
    ctx: AudioContext, out: GainNode, nodes: OscillatorNode[], type: OscillatorType, hz: number, at: number, seconds: number, level: number, cutoff = 0,
  ): OscillatorNode {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    setValueAtTime(osc.frequency, hz, at, 440, 20, 12000);
    setValueAtTime(env.gain, SILENCE, at, SILENCE, SILENCE, 1);
    linearRampToValueAtTime(env.gain, level, at + 0.006, SILENCE, SILENCE, 1);
    exponentialRampToValueAtTime(env.gain, SILENCE, at + seconds, SILENCE, SILENCE, 1);
    let tail: AudioNode = osc;
    if (cutoff > 0) {
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      setValueAtTime(low.frequency, cutoff, at, 400, 40, 12000);
      tail = tail.connect(low);
    }
    tail.connect(env).connect(out);
    osc.start(at);
    osc.stop(at + seconds + 0.02);
    nodes.push(osc);
    return osc;
  }

  /** Takes the sound off the graph once its last note has ended. */
  #close({ out, nodes }: { out: GainNode; nodes: OscillatorNode[] }): void {
    const entry = { nodes, out };
    let left = nodes.length;
    this.#playing.add(entry);
    for (const n of nodes) {
      n.onended = () => {
        if (--left > 0) return;
        out.disconnect();
        this.#playing.delete(entry);
      };
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const { nodes, out } of this.#playing) {
      for (const n of nodes) { n.onended = null; n.stop(); }
      out.disconnect();
    }
    this.#playing.clear();
    if (this.#own && this.#ctx) void this.#ctx.close().catch(() => {});
    this.#ctx = null;
  }
}
