/**
 * Plays the three stations with oscillators and one second of noise; no sound file is loaded.
 *
 * station bus -> tone -> duck -> volume -> speakers
 *
 * Notes are written a fraction of a second ahead from the frame loop, so there is no timer to clean up. Every value on its way to an
 * AudioParam and every start or stop time passes through safe_audio.ts and is finite.
 */

import {
  cancelScheduledValues,
  exponentialRampToValueAtTime,
  linearRampToValueAtTime,
  safeClamp,
  safeFinite,
  safeFreq,
  safeGain,
  safeStartBuffer,
  safeStartOsc,
  safeStopBuffer,
  safeStopOsc,
  safeTime,
  setParamValue,
  setTargetAtTime,
  setValueAtTime,
  type CampusAudioBufferLike,
  type CampusAudioContextLike,
  type CampusAudioNodeLike,
  type CampusBiquadFilterNodeLike,
  type CampusBufferSourceNodeLike,
  type CampusGainNodeLike,
  type CampusOscillatorNodeLike,
} from '../campus_ambience/safe_audio.ts';
import type { ChannelId } from './channels.ts';
import {
  CHEER_CLAP_BARS,
  CHEER_CLAPS,
  CHEER_TUNE,
  hz,
  KUBS_JINGLE,
  KUBS_JINGLE_CHORD,
  LOFI_SCALE,
  SONGS,
  STEPS_PER_BAR,
  stepSeconds,
} from './songs.ts';

/** Seconds of music written ahead. Long enough for a slow frame. */
export const LOOKAHEAD_S = 0.32;
/** Voices that may sound together. More are left out, never cut. */
export const MAX_VOICES = 60;
const FADE_OUT_S = 0.06;
/** After this the bus of a station that was left is silent and can go. */
const RETIRE_S = 0.4;
/** Makes the three stations equally loud, near -18 LUFS before the sliders, like the songs of the older radio. */
const LEVEL: Readonly<Record<ChannelId, number>> = { 1: 1.05, 2: 0.54, 3: 0.87 };

export interface RadioSynthTelemetry {
  readonly disposed: boolean;
  readonly channel: ChannelId | null;
  readonly voices: number;
  readonly buses: number;
  readonly notes: number;
  readonly jingles: number;
  readonly chimes: number;
  readonly duck: number;
}

interface Voice {
  readonly sources: (CampusOscillatorNodeLike | CampusBufferSourceNodeLike)[];
  readonly nodes: CampusAudioNodeLike[];
  readonly bus: CampusGainNodeLike;
  readonly endsAt: number;
}

interface ToneOsc {
  readonly type: OscillatorType;
  readonly hz: number;
  readonly gain?: number;
}

interface ToneSpec {
  readonly at: number;
  readonly partials: readonly ToneOsc[];
  readonly peak: number;
  readonly attack: number;
  /** Seconds the note is held after the attack. */
  readonly hold?: number;
  readonly release: number;
  readonly cutoff?: number;
  /** Cutoff at the end of the note, for brass that closes and bells that darken. */
  readonly cutoffEnd?: number;
  /** Frequency modulation: ratio to the first partial, depth in Hz, seconds until it has faded. */
  readonly fm?: { readonly ratio: number; readonly depth: number; readonly fade: number };
  /** Frequency the first partial falls to, for drums. */
  readonly dropTo?: number;
}

interface NoiseSpec {
  readonly at: number;
  readonly peak: number;
  readonly release: number;
  readonly type: BiquadFilterType;
  readonly cutoff: number;
  readonly q?: number;
}

const quietly = (f: () => void): void => { try { f(); } catch { /* the node had already stopped */ } };

function noiseBuffer(ctx: CampusAudioContextLike, rng: () => number): CampusAudioBufferLike {
  const rate = safeClamp(ctx.sampleRate, 8000, 96000, 44100);
  const samples = new Float32Array(new ArrayBuffer(Math.floor(rate) * 4));
  for (let i = 0; i < samples.length; i++) samples[i] = rng() * 2 - 1;
  const buffer = ctx.createBuffer(1, samples.length, rate);
  if (buffer.copyToChannel) buffer.copyToChannel(samples, 0);
  else buffer.getChannelData?.(0).set(samples);
  return buffer;
}

export class RadioSynth {
  readonly #ctx: CampusAudioContextLike;
  readonly #rng: () => number;
  readonly #noise: CampusAudioBufferLike;
  readonly #tone: CampusBiquadFilterNodeLike;
  readonly #duck: CampusGainNodeLike;
  readonly #volume: CampusGainNodeLike;
  readonly #voices = new Set<Voice>();
  #retired: { bus: CampusGainNodeLike; at: number }[] = [];
  #bus: CampusGainNodeLike | null = null;
  #channel: ChannelId | null = null;
  #step = 0;
  #nextAt = 0;
  #duckTo = 1;
  #place: 'car' | 'earphone' | null = null;
  #notes = 0;
  #jingles = 0;
  #chimes = 0;
  #disposed = false;

  constructor(ctx: CampusAudioContextLike, rng: () => number) {
    this.#ctx = ctx;
    this.#rng = () => safeClamp(rng(), 0, 1, 0.5);
    this.#noise = noiseBuffer(ctx, this.#rng);
    this.#tone = ctx.createBiquadFilter();
    this.#duck = ctx.createGain();
    this.#volume = ctx.createGain();
    this.#tone.type = 'lowpass';
    setParamValue(this.#tone.frequency, 9000, 9000, 200, 20000);
    setParamValue(this.#tone.Q, 0.5, 0.5, 0.1, 5);
    setParamValue(this.#duck.gain, 1, 1, 0, 1);
    setParamValue(this.#volume.gain, 0.3, 0.3, 0, 1);
    this.#tone.connect(this.#duck);
    this.#duck.connect(this.#volume);
    this.#volume.connect(ctx.destination);
  }

  get channel(): ChannelId | null { return this.#channel; }
  /** True until the last station has faded away. */
  get sounding(): boolean { return this.#bus !== null || this.#retired.length > 0; }
  get telemetry(): RadioSynthTelemetry {
    return {
      disposed: this.#disposed,
      channel: this.#channel,
      voices: this.#voices.size,
      buses: this.#retired.length + (this.#bus ? 1 : 0),
      notes: this.#notes,
      jingles: this.#jingles,
      chimes: this.#chimes,
      duck: this.#duckTo,
    };
  }

  /** Volume sliders, 0..1. Squared like the mixer of src/audio, where the radio follows the music slider. */
  setVolumes(master: number, music: number): void {
    if (this.#disposed) return;
    const level = safeGain(master, 0.8, 1) ** 2 * safeGain(music, 0.7, 1) ** 2;
    setTargetAtTime(this.#volume.gain, level, this.#now(), 0.03, 0.3, 0, 1);
  }

  /** The speakers of a car sound narrower than earphones. */
  setPlace(place: 'car' | 'earphone'): void {
    if (this.#disposed || place === this.#place) return;
    this.#place = place;
    setTargetAtTime(this.#tone.frequency, place === 'car' ? 6800 : 14000, this.#now(), 0.05, 9000, 200, 20000);
  }

  /** Steps back behind speech and menus. to: 0..1 */
  setDuck(to: number): void {
    const next = safeClamp(to, 0, 1, 1);
    if (this.#disposed || next === this.#duckTo) return;
    this.#duckTo = next;
    setTargetAtTime(this.#duck.gain, next, this.#now(), 0.12, 1, 0, 1);
  }

  /** Changes the station, or fades out with null. ident: a turn of the dial is heard, followed by the call sign of the station. */
  tune(channel: ChannelId | null, ident = true): void {
    if (this.#disposed || channel === this.#channel) return;
    const now = this.#now();
    if (this.#bus) this.#retire(this.#bus, now);
    this.#bus = null;
    this.#channel = channel;
    if (channel === null) return;

    const bus = this.#ctx.createGain();
    setParamValue(bus.gain, LEVEL[channel], 1, 0, 2);
    bus.connect(this.#tone);
    this.#bus = bus;
    this.#step = 0;
    this.#nextAt = now + 0.05;
    if (!ident) return;
    this.#hiss({ at: now, peak: 0.12, release: 0.16, type: 'bandpass', cutoff: 2600, q: 0.8 });
    this.#nextAt = now + 0.22;
    if (channel === 1) {
      this.#jingle(this.#nextAt);
      // The music enters on the last note of the call sign.
      this.#nextAt += KUBS_JINGLE[KUBS_JINGLE.length - 1]![0] * stepSeconds(SONGS[1]);
    }
  }

  /** Time signal: three short tones and a long one, then the call sign. */
  chimeHour(): boolean {
    if (this.#disposed || this.#channel !== 1) return false;
    const now = this.#now() + 0.05;
    for (let i = 0; i < 4; i++) {
      const last = i === 3;
      this.#play({ at: now + i * 0.5, partials: [{ type: 'sine', hz: last ? 880 : 440 }], peak: 0.14, attack: 0.006, hold: last ? 0.5 : 0.1, release: last ? 0.3 : 0.05 });
    }
    this.#jingle(now + 2.4);
    this.#chimes++;
    return true;
  }

  /** Small two-tone signal under the card of the host. */
  cueTalk(flash: boolean): void {
    if (this.#disposed || !this.#bus) return;
    const now = this.#now() + 0.02;
    const notes = flash ? [83, 83, 88] : [79, 84];
    notes.forEach((midi, i) => {
      this.#play({ at: now + i * 0.11, partials: [{ type: 'sine', hz: hz(midi) }], peak: 0.09, attack: 0.005, release: 0.22 });
    });
  }

  /** Writes the notes of the next moment. Call it every frame. */
  update(): void {
    if (this.#disposed) return;
    const now = this.#now();
    this.#sweep(now);
    const channel = this.#channel;
    if (channel === null) return;
    const song = SONGS[channel];
    const length = stepSeconds(song);
    // After a pause of the page the piece goes on from here instead of catching up.
    if (this.#nextAt < now - length) {
      const missed = Math.ceil((now - this.#nextAt) / length);
      this.#step += missed;
      this.#nextAt += missed * length;
    }
    // A clock that jumped back must not leave the station silent.
    if (this.#nextAt > now + 8) this.#nextAt = now + 0.05;
    for (let guard = 0; guard < 64 && this.#nextAt < now + LOOKAHEAD_S; guard++) {
      this.#write(channel, this.#step, this.#nextAt, length);
      this.#step++;
      this.#nextAt += length;
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const voice of [...this.#voices]) this.#end(voice, true);
    for (const { bus } of this.#retired) quietly(() => { bus.disconnect(); });
    this.#retired = [];
    if (this.#bus) this.#bus.disconnect();
    this.#bus = null;
    this.#channel = null;
    for (const node of [this.#tone, this.#duck, this.#volume]) quietly(() => { node.disconnect(); });
  }

  // ---- the three pieces

  #write(channel: ChannelId, step: number, at: number, length: number): void {
    const song = SONGS[channel];
    const inBar = step % STEPS_PER_BAR;
    const bar = Math.floor(step / STEPS_PER_BAR);
    const chord = song.chords[bar % song.chords.length]!;
    const time = at + (inBar % 4 === 2 ? song.swing * length * 0.5 : 0);
    if (channel === 1) this.#campus(bar, inBar, chord, time, length);
    else if (channel === 2) this.#lofi(inBar, chord, time, length);
    else this.#cheer(bar % song.bars, inBar, chord, time, length);
  }

  /** Soft pad, a plucked figure and a bass that leaves room for the host. */
  #campus(bar: number, step: number, chord: readonly number[], at: number, length: number): void {
    const [bass, ...upper] = chord;
    if (bar > 0 && bar % 16 === 0 && step === 0) this.#jingle(at);
    if (step === 0) {
      for (const midi of upper) {
        this.#play({ at, partials: [{ type: 'triangle', hz: hz(midi) }, { type: 'triangle', hz: hz(midi) * 1.004 }], peak: 0.05, attack: 0.35, hold: length * 11, release: 0.8, cutoff: 1500 });
      }
    }
    if (step === 0 || step === 8 || step === 11) {
      this.#play({ at, partials: [{ type: 'triangle', hz: hz(bass!) }, { type: 'sine', hz: hz(bass!) * 2, gain: 0.35 }], peak: step === 0 ? 0.26 : 0.19, attack: 0.012, hold: length * 1.6, release: 0.22, cutoff: 900 });
    }
    if (step % 2 === 0) {
      const order = [0, 1, 2, 1, 2, 0, 1, 2];
      const midi = upper[order[step / 2]!]! + 12;
      this.#play({ at, partials: [{ type: 'triangle', hz: hz(midi) }], peak: (step % 8 === 0 ? 0.12 : 0.085) * (0.85 + this.#rng() * 0.3), attack: 0.004, release: 0.6, cutoff: 3200, cutoffEnd: 700 });
    }
    if (step % 4 === 2) this.#hiss({ at, peak: 0.022, release: 0.06, type: 'highpass', cutoff: 6500 });
  }

  /** Electric piano over brushes, a little late on every second eighth. */
  #lofi(step: number, chord: readonly number[], at: number, length: number): void {
    const [bass, ...upper] = chord;
    if (step === 0 || (step === 10 && this.#rng() < 0.55)) {
      upper.forEach((midi, i) => { this.#keys(midi, at + i * 0.014, step === 0 ? 0.095 : 0.06, step === 0 ? length * 9 : length * 3); });
    }
    if (step === 0 || step === 7 || step === 8) {
      const midi = step === 7 ? bass! + 7 : bass!;
      this.#play({ at, partials: [{ type: 'sine', hz: hz(midi) }, { type: 'triangle', hz: hz(midi), gain: 0.4 }], peak: step === 7 ? 0.16 : 0.27, attack: 0.015, hold: length * (step === 7 ? 0.5 : 3), release: 0.2, cutoff: 520 });
    }
    if (step % 2 === 0 && step > 1 && this.#rng() < 0.3) {
      this.#keys(LOFI_SCALE[Math.floor(safeClamp(this.#rng(), 0, 0.999, 0) * LOFI_SCALE.length)]!, at, 0.07, length * 1.5);
    }
    if (step === 0 || step === 9) this.#play({ at, partials: [{ type: 'sine', hz: 105 }], peak: 0.32, attack: 0.004, release: 0.2, dropTo: 44 });
    if (step === 4 || step === 12) this.#hiss({ at, peak: 0.1, release: 0.17, type: 'bandpass', cutoff: 2300, q: 0.6 });
    if (step % 2 === 0) this.#hiss({ at, peak: step % 4 === 0 ? 0.024 : 0.034, release: 0.05, type: 'highpass', cutoff: 7200 });
    // Dust on the record.
    if (this.#rng() < 0.16) this.#hiss({ at: at + this.#rng() * length, peak: 0.03, release: 0.008, type: 'bandpass', cutoff: 3600, q: 1.4 });
  }

  /** Bass drum on the beat, rolling snare, brass in two parts and clapping hands. */
  #cheer(bar: number, step: number, chord: readonly number[], at: number, length: number): void {
    const [bass, ...upper] = chord;
    if (step % 8 === 0) {
      this.#play({ at, partials: [{ type: 'sine', hz: 118 }], peak: 0.48, attack: 0.004, release: 0.3, dropTo: 46 });
      this.#hiss({ at, peak: 0.05, release: 0.05, type: 'lowpass', cutoff: 900 });
    }
    const roll = bar % 4 === 3 && step >= 12;
    if (step === 4 || step === 12 || step === 6 || step === 14 || roll) {
      this.#hiss({ at, peak: step === 4 || step === 12 ? 0.17 : roll ? 0.1 : 0.06, release: 0.11, type: 'bandpass', cutoff: 1900, q: 0.5 });
    }
    if (step === 0 && bar % 4 === 0) this.#hiss({ at, peak: 0.12, release: 1.1, type: 'highpass', cutoff: 4800 });
    if (step % 4 === 0) this.#brass(step % 8 === 0 ? bass! : bass! + 7, at, length * 2.4, 0.13, 700);
    if (step % 8 === 4) for (const midi of upper) this.#brass(midi, at, length * 1.2, 0.045, 1500);
    for (const [when, midi, held] of CHEER_TUNE[bar]!) {
      if (when !== step) continue;
      this.#brass(midi, at, length * held * 0.88, 0.12, 2600);
      // The second trumpet takes the note of the chord below.
      const below = [...upper, ...upper.map((m) => m + 12)].filter((m) => m <= midi - 3).pop();
      if (below !== undefined) this.#brass(below, at, length * held * 0.88, 0.07, 2000);
    }
    if (CHEER_CLAP_BARS.includes(bar) && CHEER_CLAPS.includes(step)) {
      for (const late of [0, 0.011, 0.023]) this.#hiss({ at: at + late, peak: 0.13, release: 0.07, type: 'bandpass', cutoff: 1350, q: 1.1 });
    }
  }

  #jingle(at: number): void {
    const length = stepSeconds(SONGS[1]);
    for (const [step, midi, held] of KUBS_JINGLE) {
      this.#play({ at: at + step * length, partials: [{ type: 'sine', hz: hz(midi) }, { type: 'sine', hz: hz(midi) * 2, gain: 0.18 }], peak: 0.16, attack: 0.004, release: 0.5 + held * 0.09, fm: { ratio: 3.5, depth: hz(midi) * 0.9, fade: 0.16 } });
    }
    const end = at + KUBS_JINGLE[KUBS_JINGLE.length - 1]![0] * length;
    for (const midi of KUBS_JINGLE_CHORD) {
      this.#play({ at: end, partials: [{ type: 'triangle', hz: hz(midi) }], peak: 0.055, attack: 0.05, hold: 0.5, release: 1.4, cutoff: 2200 });
    }
    this.#jingles++;
  }

  #keys(midi: number, at: number, peak: number, hold: number): void {
    const f = hz(midi);
    this.#play({ at, partials: [{ type: 'sine', hz: f }, { type: 'sine', hz: f * 1.003, gain: 0.6 }], peak: peak * (0.9 + this.#rng() * 0.2), attack: 0.006, hold: 0.02, release: 0.5 + hold, fm: { ratio: 1, depth: f * 1.1, fade: 0.35 } });
  }

  #brass(midi: number, at: number, hold: number, peak: number, bright: number): void {
    const f = hz(midi);
    this.#play({ at, partials: [{ type: 'sawtooth', hz: f }, { type: 'sawtooth', hz: f * 1.005, gain: 0.7 }], peak, attack: 0.025, hold, release: 0.09, cutoff: bright, cutoffEnd: bright * 0.55 });
  }

  // ---- voices

  #now(): number { return safeTime(this.#ctx.currentTime, 0); }

  #play(o: ToneSpec): void {
    const bus = this.#bus;
    if (!bus || this.#voices.size >= MAX_VOICES) return;
    const ctx = this.#ctx;
    const at = Math.max(this.#now(), safeTime(o.at, 0));
    const attack = safeClamp(o.attack, 0.002, 2, 0.01);
    const hold = safeClamp(o.hold ?? 0, 0, 8, 0);
    const release = safeClamp(o.release, 0.005, 6, 0.1);
    const held = at + attack + hold;
    const end = held + release;
    const peak = safeGain(o.peak, 0, 1);

    const env = ctx.createGain();
    const nodes: CampusAudioNodeLike[] = [env];
    const sources: CampusOscillatorNodeLike[] = [];
    setValueAtTime(env.gain, 0.0001, at, 0.0001, 0, 1);
    linearRampToValueAtTime(env.gain, peak, at + attack, 0, 0, 1);
    if (hold > 0) setValueAtTime(env.gain, peak, held, 0, 0, 1);
    exponentialRampToValueAtTime(env.gain, 0.0001, end, 0.0001, 0.0001, 1);

    if (o.cutoff !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      setParamValue(filter.Q, 0.7, 0.7, 0.1, 10);
      setValueAtTime(filter.frequency, safeFreq(o.cutoff, 2000), at, 2000, 40, 20000);
      if (o.cutoffEnd !== undefined) exponentialRampToValueAtTime(filter.frequency, safeFreq(o.cutoffEnd, 1000), end, 1000, 40, 20000);
      env.connect(filter);
      filter.connect(bus);
      nodes.push(filter);
    } else {
      env.connect(bus);
    }

    o.partials.forEach((p, i) => {
      const osc = ctx.createOscillator();
      const f = safeFreq(p.hz, 440);
      osc.type = p.type;
      setValueAtTime(osc.frequency, f, at, 440, 20, 20000);
      if (i === 0 && o.dropTo !== undefined) exponentialRampToValueAtTime(osc.frequency, safeFreq(o.dropTo, 50), at + 0.09, 50, 20, 20000);
      if (p.gain === undefined) {
        osc.connect(env);
      } else {
        const share = ctx.createGain();
        setParamValue(share.gain, safeGain(p.gain, 1, 1), 1, 0, 1);
        osc.connect(share);
        share.connect(env);
        nodes.push(share);
      }
      if (i === 0 && o.fm) {
        const mod = ctx.createOscillator();
        const depth = ctx.createGain();
        mod.type = 'sine';
        setValueAtTime(mod.frequency, safeFreq(f * safeFinite(o.fm.ratio, 1), 440), at, 440, 20, 20000);
        setValueAtTime(depth.gain, safeClamp(o.fm.depth, 0, 4000, 0), at, 0, 0, 4000);
        exponentialRampToValueAtTime(depth.gain, 0.5, at + safeClamp(o.fm.fade, 0.02, 4, 0.2), 0.5, 0.0001, 4000);
        mod.connect(depth);
        depth.connect(osc.frequency);
        nodes.push(depth);
        sources.push(mod);
      }
      sources.push(osc);
    });
    for (const osc of sources) {
      safeStartOsc(osc, at);
      safeStopOsc(osc, end + 0.02, at);
    }
    this.#track({ sources, nodes, bus, endsAt: end + 0.02 });
  }

  #hiss(o: NoiseSpec): void {
    const bus = this.#bus;
    if (!bus || this.#voices.size >= MAX_VOICES) return;
    const ctx = this.#ctx;
    const at = Math.max(this.#now(), safeTime(o.at, 0));
    const end = at + safeClamp(o.release, 0.004, 4, 0.1);
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    src.buffer = this.#noise;
    src.loop = true;
    filter.type = o.type;
    setParamValue(filter.frequency, safeFreq(o.cutoff, 2000), 2000, 40, 20000);
    setParamValue(filter.Q, o.q ?? 0.7, 0.7, 0.1, 10);
    setValueAtTime(env.gain, Math.max(0.0001, safeGain(o.peak, 0, 1)), at, 0.0001, 0.0001, 1);
    exponentialRampToValueAtTime(env.gain, 0.0001, end, 0.0001, 0.0001, 1);
    src.connect(filter);
    filter.connect(env);
    env.connect(bus);
    safeStartBuffer(src, at, safeClamp(this.#rng(), 0, 0.99, 0) * 0.5);
    safeStopBuffer(src, end + 0.01, at);
    this.#track({ sources: [src], nodes: [filter, env], bus, endsAt: end + 0.01 });
  }

  #track(voice: Voice): void {
    this.#voices.add(voice);
    this.#notes++;
    voice.sources[voice.sources.length - 1]!.onended = () => { this.#end(voice, false); };
  }

  #end(voice: Voice, stop: boolean): void {
    if (!this.#voices.delete(voice)) return;
    for (const src of voice.sources) {
      src.onended = null;
      if (stop) quietly(() => { src.stop(); });
      quietly(() => { src.disconnect(); });
    }
    for (const node of voice.nodes) quietly(() => { node.disconnect(); });
  }

  #retire(bus: CampusGainNodeLike, now: number): void {
    cancelScheduledValues(bus.gain, now);
    setTargetAtTime(bus.gain, 0, now, FADE_OUT_S, 0, 0, 2);
    this.#retired.push({ bus, at: now + RETIRE_S });
  }

  /** Removes stations that have faded and voices whose end was never reported. */
  #sweep(now: number): void {
    for (const voice of this.#voices) if (now > voice.endsAt + 1) this.#end(voice, true);
    this.#retired = this.#retired.filter(({ bus, at }) => {
      if (now < at) return true;
      for (const voice of this.#voices) if (voice.bus === bus) this.#end(voice, true);
      quietly(() => { bus.disconnect(); });
      return false;
    });
  }
}
