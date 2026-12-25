/**
 * The Web Audio graph of 'campus_life_sfx'.
 *
 *   loops -> filter -> gain -> level -> tone -> pan \
 *   chime: oscillators -> envelopes ----------> pan -> mix -> muffle -> duck -> volume -> gate -> speakers
 *
 * A bed gets its nodes when it comes into reach and loses them once it has faded. Every value on its way to an AudioParam passes through
 * safe_audio.ts or Glide and is finite. While nothing changes, a frame writes nothing and makes no object.
 */

import {
  exponentialRampToValueAtTime,
  linearRampToValueAtTime,
  safeClamp,
  safeStartBuffer,
  safeStartOsc,
  safeStopOsc,
  safeTime,
  setParamValue,
  setValueAtTime,
  type CampusAudioBufferLike,
  type CampusAudioNodeLike,
  type CampusGainNodeLike,
  type CampusOscillatorNodeLike,
} from '../campus_ambience/safe_audio.ts';
import type { LoopSourceLike, WaterAudioContext } from '../campus_water_sfx/engine.ts';
import { Glide } from '../campus_water_sfx/glide.ts';
import { bakeLoop, BEDS, CHIME_ATTACK_S, CHIME_LEVEL, CHIME_WAVES, CHIMES, LOOP_RATE, numbers, RECIPES, type Baking, type BedName, type Layer, type LoopName } from './synth.ts';

export type LifeAudioContext = WaterAudioContext;

/** Seconds. The gate closes fast enough for a pause and slowly enough not to click. */
export const GATE_CLOSE_S = 0.08;
export const GATE_OPEN_S = 0.4;
const FOLLOW_S = 0.12;
const FADE_S = 0.4;

const quietly = (f: () => void): void => { try { f(); } catch { /* the node had already stopped */ } };

/** Nodes that belong together and leave together. */
class Voice {
  readonly #nodes: CampusAudioNodeLike[] = [];
  readonly #loops: LoopSourceLike[] = [];
  readonly #oscillators: CampusOscillatorNodeLike[] = [];

  add<T extends CampusAudioNodeLike>(node: T): T {
    this.#nodes.push(node);
    return node;
  }
  loop(node: LoopSourceLike): LoopSourceLike {
    this.#loops.push(node);
    return this.add(node);
  }
  oscillator(node: CampusOscillatorNodeLike): CampusOscillatorNodeLike {
    this.#oscillators.push(node);
    return this.add(node);
  }
  release(): void {
    for (const o of this.#oscillators) {
      o.onended = null;
      quietly(() => { o.stop(); });
    }
    for (const l of this.#loops) {
      quietly(() => { l.stop(); });
      quietly(() => { l.buffer = null; });
    }
    for (const n of this.#nodes) quietly(() => { n.disconnect(); });
    this.#nodes.length = this.#loops.length = this.#oscillators.length = 0;
  }
}

interface Bed {
  readonly voice: Voice;
  readonly level: Glide;
  readonly tone: Glide;
  readonly pan: Glide | null;
  readonly dense: Glide | null;
}

export class LifeSfxEngine {
  readonly #ctx: LifeAudioContext;
  readonly #seed: number;
  readonly #fixed: CampusAudioNodeLike[] = [];
  readonly #mix: CampusGainNodeLike;
  readonly #muffle: Glide;
  readonly #duck: Glide;
  readonly #volume: Glide;
  readonly #gate: Glide;
  readonly #loops = new Map<LoopName, CampusAudioBufferLike>();
  readonly #beds: Record<BedName, Bed | null> = { stall: null, wind: null, glass: null, canvas: null };
  #chime: Voice | null = null;
  /** The loop that is being computed. One piece of it is done per frame, so that no frame has to wait for a whole loop. */
  #baking: { readonly loop: LoopName; readonly work: Baking } | null = null;
  #mayBake = true;
  #disposed = false;

  /** ctx has to be running: the module makes no node before that. */
  constructor(ctx: LifeAudioContext, seed: number) {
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

  #now(): number { return safeTime(this.#ctx.currentTime, 0); }

  /** Beds that have nodes now. */
  get beds(): number {
    let n = 0;
    for (let i = 0; i < BEDS.length; i++) if (this.#beds[BEDS[i]!]) n++;
    return n;
  }
  get chiming(): boolean { return this.#chime !== null; }
  /** Loops that have been computed. */
  get loops(): number { return this.#loops.size; }

  // ---- everything together

  /** Sliders 0..1, squared like in src/audio/mixer.ts. */
  setVolumes(master: number, ambience: number): void {
    if (this.#disposed) return;
    const v = safeClamp(master, 0, 1, 0) * safeClamp(ambience, 0, 1, 0);
    this.#volume.to(v * v, this.#now(), 0.06);
  }
  /** A radio, a car or a conversation in front of the campus. */
  setPlace(gain: number, hz: number): void {
    if (this.#disposed) return;
    const now = this.#now();
    this.#duck.to(gain, now, 0.25);
    this.#muffle.to(hz, now, 0.25);
  }
  /** Closed means exactly 0 after GATE_CLOSE_S, whatever else is going on. */
  setOpen(open: boolean): void {
    if (!this.#disposed) this.#gate.to(open ? 1 : 0, this.#now(), open ? GATE_OPEN_S : GATE_CLOSE_S);
  }

  // ---- beds

  /** Call once per frame, before setBed(). */
  beginFrame(): void { this.#mayBake = true; }

  /** True once every loop of a bed is there. Otherwise does one piece of the missing work, at most once per frame. */
  #ready(layers: readonly Layer[]): boolean {
    for (const { loop } of layers) {
      if (this.#loops.has(loop)) continue;
      if (this.#mayBake) this.#bake(loop);
      return false;
    }
    return true;
  }
  #bake(next: LoopName): void {
    this.#mayBake = false;
    const { loop, work } = this.#baking ??= { loop: next, work: bakeLoop(next, this.#seed) };
    const step = work.next();
    if (!step.done) return;
    this.#baking = null;
    const buffer = this.#ctx.createBuffer(1, step.value.length, LOOP_RATE);
    if (buffer.copyToChannel) buffer.copyToChannel(step.value, 0);
    else buffer.getChannelData?.(0).set(step.value);
    this.#loops.set(loop, buffer);
  }

  /** level, closeness, dense: 0..1. pan: -1..1. A level of 0 lets the bed fade and then takes its nodes away. */
  setBed(name: BedName, rawLevel: number, pan: number, closeness: number, dense = 0): void {
    if (this.#disposed) return;
    const now = this.#now();
    const level = safeClamp(rawLevel, 0, 1, 0);
    const recipe = RECIPES[name];
    let bed = this.#beds[name];
    if (level <= 0) {
      if (!bed) return;
      if (bed.level.goal > 0) bed.level.to(0, now, FADE_S);
      else if (now >= bed.level.arrivesAt + 0.02) {
        bed.voice.release();
        this.#beds[name] = null;
      }
      return;
    }
    const hz = recipe.far * (recipe.near / recipe.far) ** safeClamp(closeness, 0, 1, 0);
    if (!bed) {
      if (!this.#ready(recipe.layers)) return;
      bed = this.#beds[name] = this.#start(name, pan, hz, now);
      bed.dense?.to(dense, now, 0.01);
      bed.level.to(level * recipe.level, now, FADE_S);
      return;
    }
    bed.level.to(level * recipe.level, now, FOLLOW_S);
    bed.tone.to(hz, now, FOLLOW_S);
    bed.pan?.to(pan, now, FOLLOW_S);
    bed.dense?.to(dense, now, 1);
  }

  #start(name: BedName, pan: number, hz: number, now: number): Bed {
    const ctx = this.#ctx;
    const voice = new Voice();
    const panner = ctx.createStereoPanner?.() ?? null;
    if (panner) voice.add(panner).connect(this.#mix);
    const tone = voice.add(ctx.createBiquadFilter());
    tone.type = 'lowpass';
    setParamValue(tone.Q, 0.5, 0.5, 0.1, 10);
    tone.connect(panner ?? this.#mix);
    const level = voice.add(ctx.createGain());
    const levelGlide = new Glide(level.gain, 0, 0, 1);
    level.connect(tone);
    const rng = numbers(this.#seed + BEDS.indexOf(name) * 104729);
    let dense: Glide | null = null;
    let denseIn: CampusGainNodeLike | null = null;
    for (const layer of RECIPES[name].layers) {
      let out = level;
      if (layer.dense) {
        if (!denseIn) {
          denseIn = voice.add(ctx.createGain());
          dense = new Glide(denseIn.gain, 0, 0, 1);
          denseIn.connect(level);
        }
        out = denseIn;
      }
      this.#layer(voice, layer, out, rng, now);
    }
    return { voice, level: levelGlide, tone: new Glide(tone.frequency, hz, 200, 18000, 1000), pan: panner && new Glide(panner.pan, pan, -1, 1, 0), dense };
  }

  #layer(voice: Voice, layer: Layer, out: CampusGainNodeLike, rng: () => number, now: number): void {
    const ctx = this.#ctx;
    const source = voice.loop(ctx.createBufferSource());
    const buffer = this.#loops.get(layer.loop)!;
    source.buffer = buffer;
    source.loop = true;
    setParamValue(source.playbackRate, layer.rate ?? 1, 1, 0.5, 2);
    const filter = voice.add(ctx.createBiquadFilter());
    filter.type = layer.filter.type;
    setParamValue(filter.frequency, layer.filter.hz, 1000, 20, 12000);
    setParamValue(filter.Q, layer.filter.q, 0.7, 0.1, 10);
    const gain = voice.add(ctx.createGain());
    setParamValue(gain.gain, layer.gain, 0, 0, 1);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    const lfo = (hz: number, depth: number, to: typeof gain.gain): void => {
      const o = voice.oscillator(ctx.createOscillator());
      setParamValue(o.frequency, hz, 0.1, 0.01, 5);
      const d = voice.add(ctx.createGain());
      setParamValue(d.gain, depth, 0, 0, 1000);
      o.connect(d);
      d.connect(to);
      safeStartOsc(o, now);
    };
    if (layer.sway) lfo(layer.sway[0], layer.gain * layer.sway[1], gain.gain);
    if (layer.sweep) for (const [hz, depth] of layer.sweep) lfo(hz, depth, filter.frequency);
    safeStartBuffer(source, now, rng() * (buffer.length / LOOP_RATE) * 0.95);
  }

  // ---- chime

  /** One announcement. variant: which of CHIMES. False when nothing was played. */
  chime(variant: number, rawLevel: number, pan: number): boolean {
    const level = safeClamp(rawLevel, 0, 1, 0) * CHIME_LEVEL;
    const notes = CHIMES[variant];
    if (this.#disposed || this.#chime || level <= 0 || !notes) return false;
    const ctx = this.#ctx;
    const voice = new Voice();
    const panner = ctx.createStereoPanner?.() ?? null;
    if (panner) {
      setParamValue(panner.pan, pan, 0, -1, 1);
      voice.add(panner).connect(this.#mix);
    }
    const begin = this.#now() + 0.03;
    let last: CampusOscillatorNodeLike | null = null;
    let endsAt = 0;
    for (const note of notes) {
      const at = begin + note.at;
      const end = at + note.ring;
      const peak = level * note.level;
      const envelope = voice.add(ctx.createGain());
      setParamValue(envelope.gain, 0, 0, 0, 1);
      setValueAtTime(envelope.gain, 0, at, 0, 0, 1);
      linearRampToValueAtTime(envelope.gain, peak, at + CHIME_ATTACK_S, 0, 0, 1);
      exponentialRampToValueAtTime(envelope.gain, peak * 0.004, end, 0.00001, 0.00001, 1);
      linearRampToValueAtTime(envelope.gain, 0, end + 0.03, 0, 0, 1);
      envelope.connect(panner ?? this.#mix);
      for (const [type, ratio, share] of CHIME_WAVES) {
        const o = voice.oscillator(ctx.createOscillator());
        o.type = type;
        setParamValue(o.frequency, note.hz * ratio, 600, 20, 12000);
        const part = voice.add(ctx.createGain());
        setParamValue(part.gain, share, 0, 0, 1);
        o.connect(part);
        part.connect(envelope);
        safeStartOsc(o, at);
        safeStopOsc(o, end + 0.04, at);
        if (end >= endsAt) {
          endsAt = end;
          last = o;
        }
      }
    }
    this.#chime = voice;
    if (last) last.onended = () => {
      voice.release();
      if (this.#chime === voice) this.#chime = null;
    };
    return true;
  }

  // ---- end

  /** Takes every source away at once. For a moment in which the gate is closed or nothing is left to hear. */
  silence(): void {
    for (const name of BEDS) {
      this.#beds[name]?.voice.release();
      this.#beds[name] = null;
    }
    this.#chime?.release();
    this.#chime = null;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.silence();
    for (const n of this.#fixed) quietly(() => { n.disconnect(); });
    this.#fixed.length = 0;
    this.#loops.clear();
    this.#baking = null;
  }
}
