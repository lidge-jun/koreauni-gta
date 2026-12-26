/**
 * The Web Audio graph of 'campus_life_sfx'.
 *
 *   loops -> filter -> gain -> level -> tone -> pan \
 *   chime: oscillators -> envelopes ----------> pan -> mix -> muffle -> duck -> volume -> gate -> speakers
 *   shot: sources -> envelopes -> tone -> level -> pan /
 *
 * A bed gets its nodes when it comes into reach and loses them once it has faded. A shot is one of the single sounds in synth.ts: it
 * follows the listener while it rings, and its nodes leave when it has ended. Every value on its way to an AudioParam passes through
 * safe_audio.ts or Glide and is finite. While nothing changes, a frame writes nothing and makes no object.
 */

import {
  EXP_MIN,
  exponentialRampToValueAtTime,
  linearRampToValueAtTime,
  safeClamp,
  safeStartBuffer,
  safeStartOsc,
  safeStopBuffer,
  safeStopOsc,
  safeTime,
  setParamValue,
  setValueAtTime,
  type CampusAudioBufferLike,
  type CampusAudioNodeLike,
  type CampusGainNodeLike,
  type CampusOscillatorNodeLike,
  type SafeAudioParamLike,
} from '../campus_ambience/safe_audio.ts';
import type { LoopSourceLike, WaterAudioContext } from '../campus_water_sfx/engine.ts';
import { Glide } from '../campus_water_sfx/glide.ts';
import {
  ALL_SHOT_NAMES, ALL_SHOTS, bakeLoop, CHIME_ATTACK_S, CHIME_LEVEL, CHIME_WAVES, CHIMES, ENGINE_BEDS, ENGINE_RECIPES, LOOP_RATE, numbers, ONCE,
  type Baking, type EngineBedName, type Layer, type LifeShotName, type LoopName, type Part,
} from './synth.ts';

export type LifeAudioContext = WaterAudioContext;

/** Seconds. The gate closes fast enough for a pause and slowly enough not to click. */
export const GATE_CLOSE_S = 0.08;
export const GATE_OPEN_S = 0.4;
const FOLLOW_S = 0.12;
const FADE_S = 0.4;
/** A struck sound fades to this share of its peak within its ring. */
const RING_END = 0.004;
/** Seconds in which a bent pitch has dropped to its own. */
const BEND_S = 0.07;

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
interface Ringing {
  readonly voice: Voice;
  readonly level: Glide;
  readonly pan: Glide | null;
  /** Context time at which the last source has stopped. */
  readonly endsAt: number;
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
  readonly #beds: Record<EngineBedName, Bed | null> = {
    stall: null, wind: null, glass: null, canvas: null, train: null, patio: null, fair: null, cat_shelter: null, food_truck: null, delivery_hub: null,
    sports_courts: null, night_lanterns: null, coffee_kiosks: null,
    ceremonial_flags: null, autumn_carpet: null, taxi_stands: null,
  };
  readonly #shots: Record<LifeShotName, Ringing | null> = { arrival: null, steam: null, clink: null, drum: null, strum: null, bell: null, dock: null, meow: null, purr: null, order: null };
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
    for (let i = 0; i < ENGINE_BEDS.length; i++) if (this.#beds[ENGINE_BEDS[i]!]) n++;
    return n;
  }
  get chiming(): boolean { return this.#chime !== null; }
  /** Single sounds that have nodes now. */
  get shots(): number {
    let n = 0;
    for (let i = 0; i < ALL_SHOT_NAMES.length; i++) if (this.#shots[ALL_SHOT_NAMES[i]!]) n++;
    return n;
  }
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

  /** True once every loop of a bed or shot is there. Otherwise does one piece of the missing work, at most once per frame. */
  #ready(layers: readonly (Layer | Part)[]): boolean {
    for (let i = 0; i < layers.length; i++) {
      const loop = layers[i]!.loop;
      if (loop === undefined || this.#loops.has(loop)) continue;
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
  setBed(name: EngineBedName, rawLevel: number, pan: number, closeness: number, dense = 0): void {
    if (this.#disposed) return;
    const now = this.#now();
    const level = safeClamp(rawLevel, 0, 1, 0);
    const recipe = ENGINE_RECIPES[name];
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

  #start(name: EngineBedName, pan: number, hz: number, now: number): Bed {
    const ctx = this.#ctx;
    const voice = new Voice();
    const panner = ENGINE_RECIPES[name].wide ? null : ctx.createStereoPanner?.() ?? null;
    if (panner) voice.add(panner).connect(this.#mix);
    const tone = voice.add(ctx.createBiquadFilter());
    tone.type = 'lowpass';
    setParamValue(tone.Q, 0.5, 0.5, 0.1, 10);
    tone.connect(panner ?? this.#mix);
    const level = voice.add(ctx.createGain());
    const levelGlide = new Glide(level.gain, 0, 0, 1);
    level.connect(tone);
    const rng = numbers(this.#seed + ENGINE_BEDS.indexOf(name) * 104729);
    let dense: Glide | null = null;
    let denseIn: CampusGainNodeLike | null = null;
    for (const layer of ENGINE_RECIPES[name].layers) {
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
    // A Glide leaves out steps that are small next to its range, so the narrow band of a train gets a narrow range.
    const { far, near } = ENGINE_RECIPES[name];
    const toneGlide = near < 200 ? new Glide(tone.frequency, hz, 20, 200, far) : new Glide(tone.frequency, hz, 200, 18000, 1000);
    return { voice, level: levelGlide, tone: toneGlide, pan: panner && new Glide(panner.pan, pan, -1, 1, 0), dense };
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

  // ---- shots

  /**
   * Call once per frame for every name, before shot(). Prepares the loops while a place is in reach, moves the sound that rings now, and
   * takes its nodes away when it has ended or faded. level: 0..1, 0 is out of reach.
   */
  follow(name: LifeShotName, rawLevel: number, pan: number): void {
    if (this.#disposed) return;
    const level = safeClamp(rawLevel, 0, 1, 0);
    const ringing = this.#shots[name];
    if (!ringing) {
      // All variants of a shot use the same loops.
      if (level > 0) this.#ready(ALL_SHOTS[name][0]!.parts);
      return;
    }
    const now = this.#now();
    if (now >= ringing.endsAt || (ringing.level.goal <= 0 && now >= ringing.level.arrivesAt + 0.02)) {
      ringing.voice.release();
      this.#shots[name] = null;
      return;
    }
    ringing.level.to(level, now, level > 0 ? FOLLOW_S : FADE_S);
    if (level > 0) ringing.pan?.to(pan, now, FOLLOW_S);
  }

  /** Plays a single sound. variant: which of ALL_SHOTS[name]. False when nothing was played. */
  shot(name: LifeShotName, variant: number, rawLevel: number, pan: number): boolean {
    const level = safeClamp(rawLevel, 0, 1, 0);
    const recipe = ALL_SHOTS[name][variant];
    if (this.#disposed || this.#shots[name] || level <= 0 || !recipe || !this.#ready(recipe.parts)) return false;
    const ctx = this.#ctx;
    const voice = new Voice();
    const panner = ctx.createStereoPanner?.() ?? null;
    if (panner) voice.add(panner).connect(this.#mix);
    const out = voice.add(ctx.createGain());
    const levelGlide = new Glide(out.gain, level, 0, 1);
    out.connect(panner ?? this.#mix);
    const tone = voice.add(ctx.createBiquadFilter());
    tone.type = 'lowpass';
    setParamValue(tone.Q, 0.5, 0.5, 0.1, 10);
    setParamValue(tone.frequency, recipe.tone, 2000, 200, 18000);
    tone.connect(out);
    const begin = this.#now() + 0.03;
    let endsAt = begin;
    for (const part of recipe.parts) endsAt = Math.max(endsAt, this.#part(voice, part, recipe.level, tone, begin));
    this.#shots[name] = { voice, level: levelGlide, pan: panner && new Glide(panner.pan, pan, -1, 1, 0), endsAt: endsAt + 0.02 };
    return true;
  }

  /** One source with the envelope of all its hits. Returns the time at which it stops. */
  #part(voice: Voice, part: Part, level: number, out: CampusAudioNodeLike, begin: number): number {
    const ctx = this.#ctx;
    const envelope = voice.add(ctx.createGain());
    envelope.connect(out);
    const first = begin + part.hits[0]!.at;
    const end = this.#strike(envelope.gain, part, level * part.level, begin);
    let into: CampusAudioNodeLike = envelope;
    if (part.filter) {
      const filter = voice.add(ctx.createBiquadFilter());
      filter.type = part.filter.type;
      setParamValue(filter.frequency, part.filter.hz, 1000, 20, 12000);
      setParamValue(filter.Q, part.filter.q, 0.7, 0.1, 10);
      filter.connect(envelope);
      into = filter;
    }
    if (part.loop !== undefined) {
      const source = voice.loop(ctx.createBufferSource());
      const buffer = this.#loops.get(part.loop)!;
      const once = ONCE.includes(part.loop);
      source.buffer = buffer;
      source.loop = !once;
      setParamValue(source.playbackRate, part.rate ?? 1, 1, 0.5, 2);
      source.connect(into);
      // Noise begins somewhere else each time the clock has moved on, so that two clicks are never quite the same.
      safeStartBuffer(source, first, once ? 0 : (first * 0.618) % ((buffer.length / LOOP_RATE) * 0.95));
      safeStopBuffer(source, end, first);
      return end;
    }
    const source = voice.oscillator(ctx.createOscillator());
    source.type = part.wave ?? 'sine';
    const hz = part.hz ?? 440;
    setParamValue(source.frequency, hz, 440, 20, 12000);
    if (part.bend) for (const hit of part.hits) {
      setValueAtTime(source.frequency, hz * part.bend, begin + hit.at, hz, 20, 12000);
      exponentialRampToValueAtTime(source.frequency, hz, begin + hit.at + BEND_S, 440, 20, 12000);
    }
    source.connect(into);
    safeStartOsc(source, first);
    safeStopOsc(source, end, first);
    return end;
  }

  /** Writes the envelope: a straight rise to every hit, its hold, and a bent fall after it, which the next hit may cut short. Ends at 0. */
  #strike(gain: SafeAudioParamLike, { hits, attack, hold = 0 }: Part, level: number, begin: number): number {
    setParamValue(gain, 0, 0, 0, 1);
    setValueAtTime(gain, 0, begin + hits[0]!.at, 0, 0, 1);
    let end = begin;
    for (let i = 0; i < hits.length; i++) {
      const { at, level: strength, ring } = hits[i]!;
      const peak = Math.max(EXP_MIN, level * strength);
      const top = begin + at + attack;
      const low = Math.max(EXP_MIN, peak * RING_END);
      linearRampToValueAtTime(gain, peak, top, 0, 0, 1);
      const fall = top + hold;
      if (hold > 0) linearRampToValueAtTime(gain, peak, fall, 0, 0, 1);
      end = fall + ring;
      const next = hits[i + 1];
      const cut = next ? begin + next.at : Infinity;
      if (cut < end + 0.02) {
        exponentialRampToValueAtTime(gain, peak * (low / peak) ** ((cut - fall) / ring), cut, EXP_MIN, EXP_MIN, 1);
        continue;
      }
      exponentialRampToValueAtTime(gain, low, end, EXP_MIN, EXP_MIN, 1);
      linearRampToValueAtTime(gain, 0, end + 0.02, 0, 0, 1);
      if (next) setValueAtTime(gain, 0, cut, 0, 0, 1);
    }
    return end + 0.03;
  }

  // ---- end

  /** Takes every source away at once. For a moment in which the gate is closed or nothing is left to hear. */
  silence(): void {
    for (const name of ENGINE_BEDS) {
      this.#beds[name]?.voice.release();
      this.#beds[name] = null;
    }
    this.#chime?.release();
    this.#chime = null;
    for (const name of ALL_SHOT_NAMES) {
      this.#shots[name]?.voice.release();
      this.#shots[name] = null;
    }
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
