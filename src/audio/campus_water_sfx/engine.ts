/**
 * Water, crickets and bird calls from filtered noise, computed loops and oscillators. No sound file is loaded.
 *
 *   loops -> filter -> gain \
 *                            level -> tone -> pan \
 *   bird: oscillator (FM) -> filter -> envelope -> pan -> mix -> muffle -> duck -> volume -> gate -> speakers
 *
 * A source costs nothing while it is out of reach: its nodes are made when it comes into reach and taken away once it has faded.
 * Every value on its way to an AudioParam passes through safe_audio.ts or glide.ts and is finite.
 */

import {
  linearRampToValueAtTime,
  safeClamp,
  safeStartBuffer,
  safeStartOsc,
  safeStopOsc,
  safeTime,
  setParamValue,
  setValueAtTime,
  type CampusAudioBufferLike,
  type CampusAudioContextLike,
  type CampusAudioNodeLike,
  type CampusBufferSourceNodeLike,
  type CampusGainNodeLike,
  type CampusOscillatorNodeLike,
  type SafeAudioParamLike,
} from '../campus_ambience/safe_audio.ts';
import { LOOP_RATE, LOOP_SECONDS, LOOPS, makeLoop, numbers, type LoopName } from './buffers.ts';
import { Glide } from './glide.ts';
import { PAN_MAX, WATER_SOURCES, type Species, type WaterKind } from './sites.ts';

export interface PannerLike extends CampusAudioNodeLike { readonly pan: SafeAudioParamLike }
export interface LoopSourceLike extends CampusBufferSourceNodeLike { readonly playbackRate?: SafeAudioParamLike }
export interface WaterAudioContext extends CampusAudioContextLike {
  /** Missing in very old browsers. Everything then plays in the middle. */
  createStereoPanner?(): PannerLike;
}

/** Seconds. The gate closes fast enough for a pause and slowly enough not to click. */
export const GATE_CLOSE_S = 0.08;
export const GATE_OPEN_S = 0.3;
const FOLLOW_S = 0.12;
const FADE_S = 0.35;
/** Upper limit for bird calls that sound together. */
export const MAX_CALLS = 2;

interface Layer {
  readonly loop: LoopName;
  readonly gain: number;
  readonly filter?: { readonly type: BiquadFilterType; readonly hz: number; readonly q: number };
  /** Slow swell of this layer: Hz, and depth as a share of its gain. */
  readonly sway?: readonly [hz: number, depth: number];
}
interface Recipe {
  readonly level: number;
  /** Treble that is left at the edge of the radius and right at the source, Hz. */
  readonly far: number;
  readonly near: number;
  readonly layers: readonly Layer[];
}

export const RECIPES: Readonly<Record<WaterKind | 'field' | 'tree', Recipe>> = {
  // Weight of the falling water, its body, and the hiss of the spray.
  cascade: { level: 0.85, far: 900, near: 11000, layers: [
    { loop: 'pink', gain: 0.85, filter: { type: 'lowpass', hz: 360, q: 0.5 }, sway: [0.13, 0.16] },
    { loop: 'pink', gain: 0.8, filter: { type: 'bandpass', hz: 950, q: 0.45 }, sway: [0.21, 0.12] },
    { loop: 'white', gain: 0.17, filter: { type: 'bandpass', hz: 5200, q: 0.55 }, sway: [0.31, 0.2] },
  ] },
  // Jets, the water they fall into, and single drops.
  fountain: { level: 1, far: 1800, near: 11000, layers: [
    { loop: 'white', gain: 0.15, filter: { type: 'bandpass', hz: 3000, q: 0.6 }, sway: [0.37, 0.25] },
    { loop: 'pink', gain: 0.45, filter: { type: 'bandpass', hz: 1150, q: 0.7 }, sway: [0.17, 0.15] },
    { loop: 'splash', gain: 0.6 },
  ] },
  // A quiet flow with bubbles in it.
  stream: { level: 0.75, far: 1200, near: 8000, layers: [
    { loop: 'pink', gain: 0.4, filter: { type: 'bandpass', hz: 480, q: 0.6 }, sway: [0.11, 0.25] },
    { loop: 'pink', gain: 0.13, filter: { type: 'bandpass', hz: 1600, q: 0.8 }, sway: [0.23, 0.35] },
    { loop: 'gurgle', gain: 0.42 },
  ] },
  field: { level: 0.14, far: 5000, near: 11000, layers: [{ loop: 'field', gain: 1, sway: [0.07, 0.25] }] },
  tree: { level: 0.1, far: 4000, near: 9000, layers: [{ loop: 'tree', gain: 1, sway: [0.05, 0.4] }] },
};

const quietly = (f: () => void): void => { try { f(); } catch { /* the node had already stopped */ } };

/** Nodes that belong together and leave together. */
class Voice {
  readonly nodes: CampusAudioNodeLike[] = [];
  readonly loops: LoopSourceLike[] = [];
  readonly oscillators: CampusOscillatorNodeLike[] = [];

  add<T extends CampusAudioNodeLike>(node: T): T {
    this.nodes.push(node);
    return node;
  }
  release(): void {
    for (const o of this.oscillators) {
      o.onended = null;
      quietly(() => { o.stop(); });
    }
    for (const l of this.loops) {
      quietly(() => { l.stop(); });
      quietly(() => { l.buffer = null; });
    }
    for (const n of this.nodes) quietly(() => { n.disconnect(); });
    this.nodes.length = this.loops.length = this.oscillators.length = 0;
  }
}

/** A source that keeps sounding while the listener is in reach. */
interface Bed {
  readonly voice: Voice;
  readonly level: Glide;
  readonly tone: Glide;
  readonly pan: Glide | null;
}

export interface WaterSfxTelemetry {
  readonly disposed: boolean;
  /** water and crickets that have nodes now */ readonly beds: number;
  readonly calls: number;
  readonly loops: number;
  readonly gate: number;
}

export class WaterSfxEngine {
  readonly #ctx: WaterAudioContext;
  readonly #seed: number;
  readonly #fixed: CampusAudioNodeLike[] = [];
  readonly #mix: CampusGainNodeLike;
  readonly #muffle: Glide;
  readonly #duck: Glide;
  readonly #volume: Glide;
  readonly #gate: Glide;
  readonly #loops = new Map<LoopName, CampusAudioBufferLike>();
  readonly #beds = new Map<string, Bed>();
  readonly #calls = new Set<Voice>();
  #disposed = false;

  constructor(ctx: WaterAudioContext, seed: number) {
    this.#ctx = ctx;
    this.#seed = seed;
    const gain = (value: number): CampusGainNodeLike => {
      const g = ctx.createGain();
      setParamValue(g.gain, value, 0, 0, 1);
      this.#fixed.push(g);
      return g;
    };
    this.#mix = gain(1);
    const muffle = ctx.createBiquadFilter();
    this.#fixed.push(muffle);
    muffle.type = 'lowpass';
    setParamValue(muffle.Q, 0.5, 0.5, 0.1, 10);
    this.#muffle = new Glide(muffle.frequency, 18000, 200, 18000, 18000);
    const duck = gain(1);
    const volume = gain(0);
    const gate = gain(0);
    this.#duck = new Glide(duck.gain, 1, 0, 1);
    this.#volume = new Glide(volume.gain, 0, 0, 1);
    this.#gate = new Glide(gate.gain, 0, 0, 1);
    this.#mix.connect(muffle);
    muffle.connect(duck);
    duck.connect(volume);
    volume.connect(gate);
    gate.connect(ctx.destination);
  }

  get telemetry(): WaterSfxTelemetry {
    return { disposed: this.#disposed, beds: this.#beds.size, calls: this.#calls.size, loops: this.#loops.size, gate: this.#gate.at(this.#now()) };
  }

  #now(): number { return safeTime(this.#ctx.currentTime, 0); }

  // ---- everything together

  /** Sliders 0..1, squared like in src/audio/mixer.ts. */
  setVolumes(master: number, ambience: number): void {
    if (this.#disposed) return;
    const v = safeClamp(master, 0, 1, 0) * safeClamp(ambience, 0, 1, 0);
    this.#volume.to(v * v, this.#now(), 0.06);
  }
  /** Walls, a car or a conversation in front of the campus. */
  setPlace(gain: number, hz: number): void {
    if (this.#disposed) return;
    const now = this.#now();
    this.#duck.to(gain, now, 0.25);
    this.#muffle.to(hz, now, 0.25);
  }
  /** Closed means exactly 0 after GATE_CLOSE_S, whatever else is going on. */
  setOpen(open: boolean): void {
    if (this.#disposed) return;
    this.#gate.to(open ? 1 : 0, this.#now(), open ? GATE_OPEN_S : GATE_CLOSE_S);
  }

  // ---- loops

  #loop(name: LoopName): CampusAudioBufferLike {
    const known = this.#loops.get(name);
    if (known) return known;
    const data = makeLoop(name, this.#seed);
    const buffer = this.#ctx.createBuffer(1, data.length, LOOP_RATE);
    if (buffer.copyToChannel) buffer.copyToChannel(data, 0);
    else buffer.getChannelData?.(0).set(data);
    this.#loops.set(name, buffer);
    return buffer;
  }
  /** Computes one loop that is still missing. Called once per frame, so that no frame has to make all of them. False when all are there. */
  prepare(): boolean {
    if (this.#disposed) return false;
    const missing = LOOPS.find((n) => !this.#loops.has(n));
    if (missing) this.#loop(missing);
    return missing !== undefined;
  }

  // ---- water and crickets

  /** level, closeness: 0..1. index: place in WATER_SOURCES. */
  setWater(index: number, level: number, pan: number, closeness: number): void {
    const source = WATER_SOURCES[index];
    if (source) this.#follow(source.id, RECIPES[source.kind], index, level, pan, closeness);
  }
  /** The two kinds sit a little to the left and to the right of the middle of the ensemble. */
  setChorus(level: number, pan: number): void {
    const p = safeClamp(pan, -PAN_MAX, PAN_MAX, 0);
    this.#follow('field', RECIPES.field, 11, level, p + 0.25, level);
    this.#follow('tree', RECIPES.tree, 12, level, p - 0.25, level);
  }

  #follow(key: string, recipe: Recipe, variant: number, rawLevel: number, pan: number, closeness: number): void {
    if (this.#disposed) return;
    const now = this.#now();
    const level = safeClamp(rawLevel, 0, 1, 0);
    let bed = this.#beds.get(key);
    if (level <= 0) {
      if (!bed) return;
      if (bed.level.goal > 0) bed.level.to(0, now, FADE_S);
      else if (now >= bed.level.arrivesAt + 0.02) {
        bed.voice.release();
        this.#beds.delete(key);
      }
      return;
    }
    const hz = recipe.far * (recipe.near / recipe.far) ** safeClamp(closeness, 0, 1, 0);
    if (!bed) {
      bed = this.#start(recipe, variant, pan, hz, now);
      this.#beds.set(key, bed);
      bed.level.to(level * recipe.level, now, FADE_S);
      return;
    }
    bed.level.to(level * recipe.level, now, FOLLOW_S);
    bed.tone.to(hz, now, FOLLOW_S);
    bed.pan?.to(pan, now, FOLLOW_S);
  }

  #start(recipe: Recipe, variant: number, pan: number, hz: number, now: number): Bed {
    const { voice, input, pan: glide } = this.#place(pan);
    const tone = voice.add(this.#ctx.createBiquadFilter());
    tone.type = 'lowpass';
    setParamValue(tone.Q, 0.5, 0.5, 0.1, 10);
    const level = voice.add(this.#ctx.createGain());
    const bed: Bed = { voice, level: new Glide(level.gain, 0, 0, 1), tone: new Glide(tone.frequency, hz, 200, 18000, 1000), pan: glide };
    level.connect(tone);
    tone.connect(input);
    // Two fountains side by side play the same loops from other places and at another speed.
    const rng = numbers(this.#seed + variant * 104729);
    for (const layer of recipe.layers) {
      const source: LoopSourceLike = voice.add(this.#ctx.createBufferSource());
      voice.loops.push(source);
      source.buffer = this.#loop(layer.loop);
      source.loop = true;
      setParamValue(source.playbackRate, 0.95 + 0.1 * rng(), 1, 0.5, 2);
      const gain = voice.add(this.#ctx.createGain());
      setParamValue(gain.gain, layer.gain, 0, 0, 1);
      if (layer.filter) {
        const f = voice.add(this.#ctx.createBiquadFilter());
        f.type = layer.filter.type;
        setParamValue(f.frequency, layer.filter.hz, 1000, 20, 12000);
        setParamValue(f.Q, layer.filter.q, 0.7, 0.1, 10);
        source.connect(f);
        f.connect(gain);
      } else {
        source.connect(gain);
      }
      gain.connect(level);
      if (layer.sway) {
        const sway = voice.add(this.#ctx.createOscillator());
        voice.oscillators.push(sway);
        setParamValue(sway.frequency, layer.sway[0] * (0.8 + 0.4 * rng()), 0.1, 0.01, 5);
        const depth = voice.add(this.#ctx.createGain());
        setParamValue(depth.gain, layer.gain * layer.sway[1], 0, 0, 1);
        sway.connect(depth);
        depth.connect(gain.gain);
        safeStartOsc(sway, now);
      }
      safeStartBuffer(source, now, rng() * LOOP_SECONDS[layer.loop] * 0.95);
    }
    return bed;
  }

  /** A voice that already has its place between left and right. */
  #place(pan: number): { voice: Voice; input: CampusAudioNodeLike; pan: Glide | null } {
    const voice = new Voice();
    const panner = this.#ctx.createStereoPanner?.();
    if (!panner) return { voice, input: this.#mix, pan: null };
    voice.add(panner).connect(this.#mix);
    return { voice, input: panner, pan: new Glide(panner.pan, pan, -1, 1, 0) };
  }

  // ---- birds

  /** One call. level: 0..1. False when nothing was played. */
  call(species: Species, level: number, pan: number, rng: () => number): boolean {
    const loud = safeClamp(level, 0, 1, 0);
    if (this.#disposed || loud <= 0 || this.#calls.size >= MAX_CALLS) return false;
    const { voice, input } = this.#place(pan);
    const { voice: v, begin, carrier, modulator, envelope } = this.#bird(voice, input, species);
    const end = species === 'magpie'
      ? chatter(begin, loud * 0.28, rng, carrier, envelope)
      : coo(begin, loud * 0.13, rng, carrier, envelope);
    this.#calls.add(v);
    carrier.onended = () => {
      this.#calls.delete(v);
      v.release();
    };
    for (const o of [modulator, carrier]) {
      safeStartOsc(o, begin);
      safeStopOsc(o, end + 0.03, begin + 0.03);
    }
    return true;
  }

  #bird(voice: Voice, input: CampusAudioNodeLike, species: Species): { voice: Voice; begin: number; carrier: CampusOscillatorNodeLike; modulator: CampusOscillatorNodeLike; envelope: SafeAudioParamLike } {
    const magpie = species === 'magpie';
    const carrier = voice.add(this.#ctx.createOscillator());
    const modulator = voice.add(this.#ctx.createOscillator());
    voice.oscillators.push(modulator, carrier);
    const depth = voice.add(this.#ctx.createGain());
    const filter = voice.add(this.#ctx.createBiquadFilter());
    const envelope = voice.add(this.#ctx.createGain());
    // A magpie rattles: a fast, deep modulation breaks the tone up. A pigeon has a soft throat.
    carrier.type = magpie ? 'triangle' : 'sine';
    setParamValue(modulator.frequency, magpie ? 135 : 24, 24, 1, 1000);
    setParamValue(depth.gain, magpie ? 520 : 13, 0, 0, 1000);
    filter.type = magpie ? 'bandpass' : 'lowpass';
    setParamValue(filter.frequency, magpie ? 2500 : 1200, 1200, 100, 8000);
    setParamValue(filter.Q, magpie ? 0.9 : 0.6, 0.7, 0.1, 10);
    setParamValue(envelope.gain, 0, 0, 0, 1);
    modulator.connect(depth);
    depth.connect(carrier.frequency);
    carrier.connect(filter);
    filter.connect(envelope);
    envelope.connect(input);
    return { voice, begin: this.#now() + 0.02, carrier, modulator, envelope: envelope.gain };
  }

  // ---- end

  /** Takes every source away at once. For a moment in which the gate is closed or nothing is left to hear. */
  silence(): void {
    for (const b of this.#beds.values()) b.voice.release();
    this.#beds.clear();
    for (const v of this.#calls) v.release();
    this.#calls.clear();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.silence();
    for (const n of this.#fixed) quietly(() => { n.disconnect(); });
    this.#fixed.length = 0;
    this.#loops.clear();
  }
}

/** One syllable: up, held, and down to exactly 0. Returns its end. */
function syllable(envelope: SafeAudioParamLike, at: number, peak: number, attack: number, hold: number, release: number): number {
  setValueAtTime(envelope, 0, at, 0, 0, 1);
  linearRampToValueAtTime(envelope, peak, at + attack, 0, 0, 1);
  setValueAtTime(envelope, peak, at + attack + hold, 0, 0, 1);
  linearRampToValueAtTime(envelope, 0, at + attack + hold + release, 0, 0, 1);
  return at + attack + hold + release;
}

/** 까치: four to seven short, harsh syllables. */
function chatter(begin: number, peak: number, rng: () => number, carrier: CampusOscillatorNodeLike, envelope: SafeAudioParamLike): number {
  const count = 4 + Math.floor(rng() * 4);
  const hz = 2150 + rng() * 350;
  let at = begin;
  let end = begin;
  for (let i = 0; i < count; i++) {
    setValueAtTime(carrier.frequency, hz, at, 2300, 200, 6000);
    end = syllable(envelope, at, peak * (0.7 + 0.3 * rng()), 0.008, 0.028, 0.04);
    linearRampToValueAtTime(carrier.frequency, hz * 0.76, end, 1700, 200, 6000);
    at = end + 0.032 + rng() * 0.03;
  }
  return end;
}

/** 비둘기: 구, 구우, 구. */
function coo(begin: number, peak: number, rng: () => number, carrier: CampusOscillatorNodeLike, envelope: SafeAudioParamLike): number {
  const hz = 400 + rng() * 60;
  let at = begin;
  let end = begin;
  for (const [hold, loud, lift] of [[0.05, 0.6, 1.04], [0.26, 1, 1.12], [0.1, 0.75, 1.02]] as const) {
    setValueAtTime(carrier.frequency, hz, at, 420, 100, 2000);
    linearRampToValueAtTime(carrier.frequency, hz * lift, at + 0.05 + hold / 2, 440, 100, 2000);
    end = syllable(envelope, at, peak * loud, 0.05, hold, 0.09);
    linearRampToValueAtTime(carrier.frequency, hz * 0.95, end, 400, 100, 2000);
    at = end + 0.07 + rng() * 0.04;
  }
  return end;
}
