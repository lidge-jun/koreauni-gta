/**
 * Pure Web Audio procedural synthesizer for `campus_ambience` (0 MB external assets):
 * 1. KU Main Hall / Central Plaza Westminster 8-note FM + harmonic bell tower chime
 * 2. Line 6 Anam / Korea Univ. Station 3-note marimba arrival chime + underground door reverb tail
 * 3. Democracy Plaza & Chamsari-gil warm acoustic guitar chord arpeggio (damped triangle + lowpass)
 * 4. Smooth click-free auto-ducking bus for radio, rain, pause, and indoor entry.
 *
 * Every single AudioParam & schedule call passes through `safe_audio.ts` finite guards.
 */

import {
  exponentialRampToValueAtTime,
  linearRampToValueAtTime,
  safeClamp,
  safeFinite,
  safeFreq,
  safeGain,
  safeQ,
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
  type CampusGainNodeLike,
} from './safe_audio.ts';
import type { BuskingSpotId, DuckingState, StationId } from './zones.ts';

/** Classic 8-note Westminster Quarters motif in E major (two 4-note phrases). */
export const WESTMINSTER_CHIME_HZ: readonly number[] = [
  415.3,  // G#4
  369.99, // F#4
  329.63, // E4
  246.94, // B3
  329.63, // E4
  369.99, // F#4
  415.3,  // G#4
  329.63, // E4
];

/** Gentle 3-note Korean subway arrival/transfer marimba motifs per Line 6 station. */
export const SUBWAY_CHIME_NOTES_HZ: Readonly<Record<StationId, readonly [number, number, number]>> = {
  anam: [523.25, 659.25, 783.99],       // C5 -> E5 -> G5
  korea_univ: [587.33, 739.99, 880.0],  // D5 -> F#5 -> A5
};

/** Warm acoustic guitar chord arpeggios per night busking spot. */
const BUSKING_PROGRESSIONS: Readonly<Record<BuskingSpotId, readonly (readonly [number, number, number, number])[]>> = {
  // 민주광장: G -> Em7 -> Cmaj7 -> Dadd9
  democracy_plaza: [
    [196.0, 246.94, 293.66, 392.0],
    [164.81, 246.94, 293.66, 329.63],
    [130.81, 196.0, 246.94, 329.63],
    [146.83, 220.0, 293.66, 369.99],
  ],
  // 참살이길: Cmaj7 -> Am7 -> Fmaj7 -> G6
  chamsari: [
    [130.81, 196.0, 246.94, 329.63],
    [110.0, 196.0, 261.63, 329.63],
    [174.61, 220.0, 261.63, 329.63],
    [196.0, 246.94, 293.66, 329.63],
  ],
};

/** 6-step fingerpicking pattern across the 4 chord tones (bass -> mid -> top -> mid). */
const ARPEGGIO_PATTERN: readonly number[] = [0, 1, 2, 3, 2, 1];
const ARPEGGIO_STEP_S = 0.38;
const MAX_ACTIVE_VOICES = 48;

export interface CampusAmbienceTelemetry {
  readonly disposed: boolean;
  readonly activeVoices: number;
  readonly clockChimeCount: number;
  readonly subwayChimeCount: number;
  readonly buskingNoteCount: number;
  readonly ambienceDuckGain: number;
  readonly buskingDuckGain: number;
  readonly lowpassHz: number;
}

function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 20260707;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeSoftAirBuffer(ctx: CampusAudioContextLike, rng: () => number): CampusAudioBufferLike {
  const sr = Math.max(8000, Math.min(48000, safeFinite(ctx.sampleRate, 24000)));
  const len = Math.max(1024, Math.floor(sr * 0.6));
  const samples = new Float32Array(new ArrayBuffer(len * 4));
  let smooth = 0;
  for (let i = 0; i < len; i++) {
    const w = rng() * 2 - 1;
    smooth = 0.85 * smooth + 0.15 * w;
    samples[i] = safeClamp(smooth * 1.6, -0.95, 0.95, 0);
  }
  const buf = ctx.createBuffer(1, len, sr);
  if (typeof buf.copyToChannel === 'function') {
    buf.copyToChannel(samples, 0);
  } else if (typeof buf.getChannelData === 'function') {
    buf.getChannelData(0).set(samples);
  }
  return buf;
}

interface TrackedVoice {
  stop(when?: number): void;
  disconnect(): void;
  onended: (() => void) | null;
}

export class CampusAmbienceEngine {
  readonly #ctx: CampusAudioContextLike;
  readonly #rng: () => number;
  readonly #airBuffer: CampusAudioBufferLike;

  readonly #masterGain: CampusGainNodeLike;
  readonly #ambienceVolume: CampusGainNodeLike;
  readonly #duckGain: CampusGainNodeLike;
  readonly #muffleFilter: CampusBiquadFilterNodeLike;
  readonly #clockBus: CampusGainNodeLike;
  readonly #subwayBus: CampusGainNodeLike;
  readonly #buskingDuckGain: CampusGainNodeLike;
  readonly #buskingBus: CampusGainNodeLike;

  readonly #permanentNodes: CampusAudioNodeLike[] = [];
  readonly #activeVoices = new Set<TrackedVoice>();
  readonly #activeNodes = new Set<CampusAudioNodeLike>();

  #disposed = false;
  #clockChimeCount = 0;
  #subwayChimeCount = 0;
  #buskingNoteCount = 0;
  #ambienceDuckVal = 1;
  #buskingDuckVal = 0;
  #lowpassHz = 18000;

  // Busking arpeggio sequencer state
  #arpTimerS = 0;
  #arpStepIdx = 0;
  #arpChordIdx = 0;
  #lastBuskingSpot: BuskingSpotId | null = null;

  constructor(ctx: CampusAudioContextLike, seed = 20260707) {
    this.#ctx = ctx;
    this.#rng = createRng(seed);
    this.#airBuffer = makeSoftAirBuffer(ctx, this.#rng);

    this.#masterGain = this.#keep(ctx.createGain());
    this.#ambienceVolume = this.#keep(ctx.createGain());
    this.#duckGain = this.#keep(ctx.createGain());
    this.#muffleFilter = this.#keep(ctx.createBiquadFilter());
    this.#clockBus = this.#keep(ctx.createGain());
    this.#subwayBus = this.#keep(ctx.createGain());
    this.#buskingDuckGain = this.#keep(ctx.createGain());
    this.#buskingBus = this.#keep(ctx.createGain());

    setParamValue(this.#masterGain.gain, 0.64, 0.64, 0, 1.5);
    setParamValue(this.#ambienceVolume.gain, 0.64, 0.64, 0, 1.5);
    setParamValue(this.#duckGain.gain, 1, 1, 0, 1.5);
    setParamValue(this.#clockBus.gain, 1, 1, 0, 1.5);
    setParamValue(this.#subwayBus.gain, 1, 1, 0, 1.5);
    setParamValue(this.#buskingDuckGain.gain, 0, 0, 0, 1.5);
    setParamValue(this.#buskingBus.gain, 1, 1, 0, 1.5);

    this.#muffleFilter.type = 'lowpass';
    setParamValue(this.#muffleFilter.frequency, 18000, 18000, 20, 22000);
    setParamValue(this.#muffleFilter.Q, 0.6, 0.6, 0.1, 10);

    // Graph:
    // clockBus / subwayBus / (buskingBus -> buskingDuckGain) -> muffleFilter -> duckGain -> ambienceVolume -> masterGain -> destination
    this.#clockBus.connect(this.#muffleFilter);
    this.#subwayBus.connect(this.#muffleFilter);
    this.#buskingBus.connect(this.#buskingDuckGain);
    this.#buskingDuckGain.connect(this.#muffleFilter);

    this.#muffleFilter.connect(this.#duckGain);
    this.#duckGain.connect(this.#ambienceVolume);
    this.#ambienceVolume.connect(this.#masterGain);
    this.#masterGain.connect(ctx.destination);
  }

  #keep<T extends CampusAudioNodeLike>(node: T): T {
    this.#permanentNodes.push(node);
    return node;
  }

  #trackVoice(voice: TrackedVoice, extraNodes: CampusAudioNodeLike[], onDone?: () => void): void {
    if (this.#activeVoices.size >= MAX_ACTIVE_VOICES) {
      const oldest = this.#activeVoices.values().next().value;
      if (oldest) {
        try { oldest.stop(); } catch { /* already stopped */ }
        try { oldest.disconnect(); } catch { /* already disconnected */ }
        this.#activeVoices.delete(oldest);
      }
    }
    this.#activeVoices.add(voice);
    for (const n of extraNodes) this.#activeNodes.add(n);
    voice.onended = () => {
      this.#activeVoices.delete(voice);
      try { voice.disconnect(); } catch { /* noop */ }
      for (const n of extraNodes) {
        this.#activeNodes.delete(n);
        try { n.disconnect(); } catch { /* noop */ }
      }
      onDone?.();
    };
  }

  get telemetry(): CampusAmbienceTelemetry {
    return {
      disposed: this.#disposed,
      activeVoices: this.#activeVoices.size,
      clockChimeCount: this.#clockChimeCount,
      subwayChimeCount: this.#subwayChimeCount,
      buskingNoteCount: this.#buskingNoteCount,
      ambienceDuckGain: this.#ambienceDuckVal,
      buskingDuckGain: this.#buskingDuckVal,
      lowpassHz: this.#lowpassHz,
    };
  }

  /** Applies user volume sliders (0..1) using perceptual squared scaling. */
  setVolumes(master: number, ambience: number): void {
    if (this.#disposed) return;
    const now = safeTime(this.#ctx.currentTime, 0);
    const m = safeGain(master, 0.8, 1);
    const a = safeGain(ambience, 0.8, 1);
    setTargetAtTime(this.#masterGain.gain, m * m, now, 0.04, 0.64, 0, 1);
    setTargetAtTime(this.#ambienceVolume.gain, a * a, now, 0.04, 0.64, 0, 1);
  }

  /** Smoothly applies auto-ducking and indoor/radio lowpass filtering. */
  applyDucking(duck: DuckingState): void {
    if (this.#disposed) return;
    const now = safeTime(this.#ctx.currentTime, 0);
    const nextAmb = safeGain(duck.ambienceGain, 1, 1);
    const nextHz = safeFreq(duck.lowpassHz, 18000, 420, 18000);

    const ambTc = nextAmb < this.#ambienceDuckVal ? 0.065 : 0.22;
    const hzTc = nextHz < this.#lowpassHz ? 0.08 : 0.22;

    this.#ambienceDuckVal = nextAmb;
    this.#lowpassHz = nextHz;

    setTargetAtTime(this.#duckGain.gain, nextAmb, now, ambTc, 1, 0, 1);
    setTargetAtTime(this.#muffleFilter.frequency, nextHz, now, hzTc, 18000, 420, 18000);

    if (!duck.allowBusking || duck.buskingGain <= 0.001) {
      this.#buskingDuckVal = 0;
      setTargetAtTime(this.#buskingDuckGain.gain, 0, now, 0.06, 0, 0, 1);
    }
  }

  /**
   * 1. KU Main Hall / Central Plaza Westminster 8-note FM + harmonic bell tower chime.
   * Returns true if scheduled.
   */
  playClockChime(hour: number, audibility: number): boolean {
    if (this.#disposed) return false;
    const aud = safeClamp(audibility, 0, 1, 0);
    if (aud <= 0.01) return false;

    const now = safeTime(this.#ctx.currentTime, 0);
    const baseGain = safeGain(aud * 0.16, 0, 0.25);
    if (baseGain <= 0.0005) return false;

    // Gentle shared bell lowpass filter for warmth
    const bellFilter = this.#ctx.createBiquadFilter();
    bellFilter.type = 'lowpass';
    setParamValue(bellFilter.frequency, safeFreq(4600 - (1 - aud) * 1800, 3800, 1200, 6000), 3800, 1200, 6000);
    setParamValue(bellFilter.Q, safeQ(0.7, 0.7, 0.2, 4), 0.7, 0.2, 4);
    bellFilter.connect(this.#clockBus);
    this.#activeNodes.add(bellFilter);

    let pending = 0;
    const releaseShared = (): void => {
      pending--;
      if (pending <= 0) {
        this.#activeNodes.delete(bellFilter);
        try { bellFilter.disconnect(); } catch { /* noop */ }
      }
    };

    // Subtle pitch brightness for daytime vs warm resonance at night
    const hr = ((Math.floor(safeFinite(hour, 12)) % 24) + 24) % 24;
    const nightSoften = hr >= 22 || hr < 6 ? 0.72 : 1.0;

    WESTMINSTER_CHIME_HZ.forEach((rawFreq, idx) => {
      // Two 4-note quarters with a delicate breath between phrase 1 (0..3) and phrase 2 (4..7)
      const phraseGap = idx >= 4 ? 0.42 : 0;
      const start = safeTime(now + idx * 0.56 + phraseGap, now);
      const isPhraseEnd = idx === 3 || idx === 7;
      const decayS = isPhraseEnd ? 2.1 : 1.45;
      const f0 = safeFreq(rawFreq, 440, 120, 4000);

      // FM carrier (fundamental)
      const carrier = this.#ctx.createOscillator();
      carrier.type = 'sine';
      setValueAtTime(carrier.frequency, f0, start, f0, 60, 8000);

      // FM modulator at classic inharmonic bell ratio 2.756
      const mod = this.#ctx.createOscillator();
      mod.type = 'sine';
      const modFreq = safeFreq(f0 * 2.756, 1200, 120, 12000);
      setValueAtTime(mod.frequency, modFreq, start, modFreq, 120, 12000);

      const modGain = this.#ctx.createGain();
      const modDepth = safeClamp(f0 * 0.42, 20, 1800, 180);
      setValueAtTime(modGain.gain, modDepth, start, modDepth, 0.0001, 2000);
      exponentialRampToValueAtTime(modGain.gain, 0.01, start + 0.32, 0.01, 0.0001, 2000);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const env = this.#ctx.createGain();
      const peak = safeGain(baseGain * nightSoften * (isPhraseEnd ? 1.0 : 0.88), 0.001, 0.3);
      setValueAtTime(env.gain, 0.0001, start, 0.0001, 0.0001, 1);
      linearRampToValueAtTime(env.gain, Math.max(0.0002, peak), start + 0.012, 0.01, 0.0001, 1);
      exponentialRampToValueAtTime(env.gain, 0.0001, start + decayS, 0.0001, 0.0001, 1);

      carrier.connect(env);
      env.connect(bellFilter);

      // Octave shimmer harmonic overtone (2 * f0)
      const harm = this.#ctx.createOscillator();
      harm.type = 'sine';
      setValueAtTime(harm.frequency, safeFreq(f0 * 2, 880, 120, 12000), start, 880, 120, 12000);
      const harmEnv = this.#ctx.createGain();
      const harmPeak = safeGain(peak * 0.28, 0.0005, 0.15);
      setValueAtTime(harmEnv.gain, 0.0001, start, 0.0001, 0.0001, 1);
      linearRampToValueAtTime(harmEnv.gain, Math.max(0.0002, harmPeak), start + 0.008, 0.005, 0.0001, 1);
      exponentialRampToValueAtTime(harmEnv.gain, 0.0001, start + decayS * 0.55, 0.0001, 0.0001, 1);

      harm.connect(harmEnv);
      harmEnv.connect(bellFilter);

      pending += 3;
      this.#trackVoice(carrier, [env], releaseShared);
      this.#trackVoice(mod, [modGain], releaseShared);
      this.#trackVoice(harm, [harmEnv], releaseShared);

      safeStartOsc(carrier, start);
      safeStopOsc(carrier, start + decayS + 0.04, start + 0.1);
      safeStartOsc(mod, start);
      safeStopOsc(mod, start + 0.42, start + 0.05);
      safeStartOsc(harm, start);
      safeStopOsc(harm, start + decayS * 0.58 + 0.03, start + 0.08);
    });

    this.#clockChimeCount++;
    return true;
  }

  /**
   * 2. Line 6 Anam / Korea Univ. Station 3-note marimba arrival chime + underground door echo tail.
   * Returns true if scheduled.
   */
  playSubwayChime(station: StationId, _exitNumber: number, proximity: number): boolean {
    if (this.#disposed) return false;
    const prox = safeClamp(proximity, 0, 1, 0);
    if (prox <= 0.01) return false;

    const now = safeTime(this.#ctx.currentTime, 0);
    const baseGain = safeGain(prox * 0.15, 0, 0.24);
    if (baseGain <= 0.0005) return false;

    const notes = SUBWAY_CHIME_NOTES_HZ[station] ?? SUBWAY_CHIME_NOTES_HZ.anam;

    // Warm stair-mouth concourse filter
    const dryFilter = this.#ctx.createBiquadFilter();
    dryFilter.type = 'lowpass';
    setParamValue(dryFilter.frequency, 2800, 2800, 600, 6000);
    setParamValue(dryFilter.Q, 0.75, 0.75, 0.2, 4);
    dryFilter.connect(this.#subwayBus);
    this.#activeNodes.add(dryFilter);

    // Darker underground reverberation bus for concourse echo taps
    const echoFilter = this.#ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    setParamValue(echoFilter.frequency, 1250, 1250, 400, 3000);
    setParamValue(echoFilter.Q, 0.65, 0.65, 0.2, 4);
    echoFilter.connect(this.#subwayBus);
    this.#activeNodes.add(echoFilter);

    let pending = 0;
    const releaseFilters = (): void => {
      pending--;
      if (pending <= 0) {
        this.#activeNodes.delete(dryFilter);
        this.#activeNodes.delete(echoFilter);
        try { dryFilter.disconnect(); } catch { /* noop */ }
        try { echoFilter.disconnect(); } catch { /* noop */ }
      }
    };

    const scheduleMarimba = (
      freqHz: number,
      start: number,
      gainScale: number,
      decayS: number,
      dest: CampusAudioNodeLike,
      withWoodOvertones: boolean,
    ): void => {
      const f0 = safeFreq(freqHz, 523.25, 120, 6000);
      const osc = this.#ctx.createOscillator();
      osc.type = 'sine';
      setValueAtTime(osc.frequency, f0, start, f0, 120, 6000);

      const env = this.#ctx.createGain();
      const peak = safeGain(baseGain * gainScale, 0.0005, 0.28);
      setValueAtTime(env.gain, 0.0001, start, 0.0001, 0.0001, 1);
      linearRampToValueAtTime(env.gain, Math.max(0.0002, peak), start + 0.006, 0.01, 0.0001, 1);
      exponentialRampToValueAtTime(env.gain, 0.0001, start + decayS, 0.0001, 0.0001, 1);

      osc.connect(env);
      env.connect(dest);
      pending++;
      this.#trackVoice(osc, [env], releaseFilters);
      safeStartOsc(osc, start);
      safeStopOsc(osc, start + decayS + 0.03, start + 0.06);

      // Classic tuned rosewood marimba 4th-harmonic mallet strike transient
      if (withWoodOvertones) {
        const mallet = this.#ctx.createOscillator();
        mallet.type = 'sine';
        const f4 = safeFreq(f0 * 4, 2093, 240, 14000);
        setValueAtTime(mallet.frequency, f4, start, f4, 240, 14000);
        const mEnv = this.#ctx.createGain();
        const mPeak = safeGain(peak * 0.22, 0.0003, 0.12);
        setValueAtTime(mEnv.gain, 0.0001, start, 0.0001, 0.0001, 1);
        linearRampToValueAtTime(mEnv.gain, Math.max(0.0002, mPeak), start + 0.003, 0.005, 0.0001, 1);
        exponentialRampToValueAtTime(mEnv.gain, 0.0001, start + 0.075, 0.0001, 0.0001, 1);
        mallet.connect(mEnv);
        mEnv.connect(dest);
        pending++;
        this.#trackVoice(mallet, [mEnv], releaseFilters);
        safeStartOsc(mallet, start);
        safeStopOsc(mallet, start + 0.09, start + 0.02);
      }
    };

    notes.forEach((hz, idx) => {
      const start = safeTime(now + idx * 0.24, now);
      const decay = idx === 2 ? 0.72 : 0.48;
      // Direct 3-note marimba melody
      scheduleMarimba(hz, start, idx === 2 ? 1.0 : 0.88, decay, dryFilter, true);
      // Underground stairwell / door reverb echo taps (+120ms, +250ms)
      scheduleMarimba(hz, safeTime(start + 0.12, start), 0.34, decay * 0.9, echoFilter, false);
      scheduleMarimba(hz, safeTime(start + 0.25, start), 0.16, decay * 0.85, echoFilter, false);
    });

    // Subtle pneumatic platform/train door closing air-hush tail
    const doorStart = safeTime(now + 0.78, now);
    const airSrc = this.#ctx.createBufferSource();
    airSrc.buffer = this.#airBuffer;
    airSrc.loop = false;

    const airBand = this.#ctx.createBiquadFilter();
    airBand.type = 'bandpass';
    setValueAtTime(airBand.frequency, 560, doorStart, 560, 200, 1800);
    setValueAtTime(airBand.Q, 1.4, doorStart, 1.4, 0.4, 6);

    const airEnv = this.#ctx.createGain();
    const airPeak = safeGain(baseGain * 0.28, 0.0005, 0.12);
    setValueAtTime(airEnv.gain, 0.0001, doorStart, 0.0001, 0.0001, 1);
    linearRampToValueAtTime(airEnv.gain, Math.max(0.0002, airPeak), doorStart + 0.06, 0.01, 0.0001, 1);
    exponentialRampToValueAtTime(airEnv.gain, 0.0001, doorStart + 0.36, 0.0001, 0.0001, 1);

    airSrc.connect(airBand);
    airBand.connect(airEnv);
    airEnv.connect(echoFilter);
    pending++;
    this.#trackVoice(airSrc, [airBand, airEnv], releaseFilters);
    safeStartBuffer(airSrc, doorStart, safeClamp(this.#rng() * 0.15, 0, 0.15, 0), 0.4);
    safeStopBuffer(airSrc, doorStart + 0.4, doorStart + 0.1);

    this.#subwayChimeCount++;
    return true;
  }

  /**
   * 3. Warm acoustic guitar arpeggio (damped triangle + lowpass filter sweep) for night busking.
   * Smoothly updates busking gain and steps notes while active.
   * Returns true if a guitar pluck was scheduled on this update.
   */
  updateBusking(
    active: boolean,
    proximity: number,
    dt: number,
    spotId: BuskingSpotId | null,
  ): boolean {
    if (this.#disposed) return false;
    const now = safeTime(this.#ctx.currentTime, 0);
    const safeDt = safeClamp(dt, 0, 0.5, 0);
    const prox = active && spotId ? safeClamp(proximity, 0, 1, 0) : 0;

    const targetGain = active && prox > 0.01 ? prox : 0;
    const tc = targetGain < this.#buskingDuckVal ? 0.08 : 0.25;
    this.#buskingDuckVal = targetGain;
    setTargetAtTime(this.#buskingDuckGain.gain, targetGain, now, tc, 0, 0, 1);

    if (!active || !spotId || prox <= 0.01) {
      // Keep timer ready so re-entering starts cleanly on the next beat without burst
      this.#arpTimerS = 0;
      return false;
    }

    if (this.#lastBuskingSpot !== spotId) {
      this.#lastBuskingSpot = spotId;
      this.#arpChordIdx = 0;
      this.#arpStepIdx = 0;
      this.#arpTimerS = 0;
    }

    this.#arpTimerS -= safeDt;
    if (this.#arpTimerS > 0) return false;

    this.#arpTimerS = ARPEGGIO_STEP_S;
    const prog = BUSKING_PROGRESSIONS[spotId] ?? BUSKING_PROGRESSIONS.democracy_plaza;
    const chord = prog[this.#arpChordIdx % prog.length];
    const stringIdx = ARPEGGIO_PATTERN[this.#arpStepIdx % ARPEGGIO_PATTERN.length];
    const freqHz = chord[stringIdx % chord.length];
    const isBassAccent = this.#arpStepIdx === 0;

    this.#pluckGuitarNote(freqHz, now, isBassAccent ? 1.0 : 0.78);

    this.#arpStepIdx++;
    if (this.#arpStepIdx >= ARPEGGIO_PATTERN.length) {
      this.#arpStepIdx = 0;
      this.#arpChordIdx = (this.#arpChordIdx + 1) % prog.length;
    }

    return true;
  }

  #pluckGuitarNote(rawFreqHz: number, startTime: number, velocity: number): void {
    const start = safeTime(startTime, 0);
    // Subtle natural acoustic detuning (+-0.25%) for organic fingerpicking feel
    const micro = 1 + (this.#rng() - 0.5) * 0.005;
    const f0 = safeFreq(rawFreqHz * micro, 220, 75, 2200);
    const vel = safeClamp(velocity, 0.2, 1, 0.8);
    const decayS = 1.15;

    // Warm plucked string oscillator (triangle wave rich in odd harmonics)
    const osc = this.#ctx.createOscillator();
    osc.type = 'triangle';
    setValueAtTime(osc.frequency, f0, start, f0, 75, 2200);

    // Subtle body resonance harmonic (sine at 2x f0, fast decay)
    const overtone = this.#ctx.createOscillator();
    overtone.type = 'sine';
    setValueAtTime(overtone.frequency, safeFreq(f0 * 2, 440, 150, 4400), start, 440, 150, 4400);

    const overtoneGain = this.#ctx.createGain();
    setValueAtTime(overtoneGain.gain, 0.22, start, 0.22, 0.0001, 1);
    exponentialRampToValueAtTime(overtoneGain.gain, 0.0001, start + 0.35, 0.0001, 0.0001, 1);

    // Acoustic guitar lowpass pluck damping filter: bright attack -> warm woody tail
    const lp = this.#ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const brightHz = safeFreq(Math.min(2800, f0 * 8.5), 2200, 600, 4000);
    const warmHz = safeFreq(Math.max(460, f0 * 2.2), 620, 300, 1400);
    setValueAtTime(lp.frequency, brightHz, start, brightHz, 300, 4000);
    exponentialRampToValueAtTime(lp.frequency, warmHz, start + 0.48, warmHz, 300, 4000);
    setValueAtTime(lp.Q, safeQ(1.1, 1.1, 0.3, 6), start, 1.1, 0.3, 6);

    const env = this.#ctx.createGain();
    const peak = safeGain(0.115 * vel, 0.005, 0.22);
    setValueAtTime(env.gain, 0.0001, start, 0.0001, 0.0001, 1);
    linearRampToValueAtTime(env.gain, Math.max(0.0005, peak), start + 0.008, 0.05, 0.0001, 1);
    exponentialRampToValueAtTime(env.gain, 0.0001, start + decayS, 0.0001, 0.0001, 1);

    osc.connect(lp);
    overtone.connect(overtoneGain);
    overtoneGain.connect(lp);
    lp.connect(env);
    env.connect(this.#buskingBus);

    let pending = 2;
    const releaseShared = (): void => {
      pending--;
      if (pending <= 0) {
        this.#activeNodes.delete(lp);
        this.#activeNodes.delete(env);
        try { lp.disconnect(); } catch { /* noop */ }
        try { env.disconnect(); } catch { /* noop */ }
      }
    };
    this.#activeNodes.add(lp);
    this.#activeNodes.add(env);

    this.#trackVoice(osc, [], releaseShared);
    this.#trackVoice(overtone, [overtoneGain], releaseShared);

    safeStartOsc(osc, start);
    safeStopOsc(osc, start + decayS + 0.04, start + 0.1);
    safeStartOsc(overtone, start);
    safeStopOsc(overtone, start + 0.4, start + 0.06);

    this.#buskingNoteCount++;
  }

  reset(): void {
    this.#arpTimerS = 0;
    this.#arpStepIdx = 0;
    this.#arpChordIdx = 0;
    this.#lastBuskingSpot = null;
    this.#buskingDuckVal = 0;
    if (!this.#disposed) {
      const now = safeTime(this.#ctx.currentTime, 0);
      setTargetAtTime(this.#buskingDuckGain.gain, 0, now, 0.05, 0, 0, 1);
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;

    for (const voice of Array.from(this.#activeVoices)) {
      voice.onended = null;
      try { voice.stop(); } catch { /* noop */ }
      try { voice.disconnect(); } catch { /* noop */ }
    }
    this.#activeVoices.clear();

    for (const node of Array.from(this.#activeNodes)) {
      try { node.disconnect(); } catch { /* noop */ }
    }
    this.#activeNodes.clear();

    for (const node of this.#permanentNodes) {
      try { node.disconnect(); } catch { /* noop */ }
    }
    this.#permanentNodes.length = 0;
  }
}
