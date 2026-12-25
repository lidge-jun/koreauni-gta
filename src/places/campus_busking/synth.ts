/**
 * The music of 'campus_busking', made of numbers only: no sound file, no request, no Math.random.
 *
 *   plucked strings, electric piano, cajon, claps (buffers) and a pad (oscillators)
 *     -> envelope -> mix -> warm low-pass -> pan -> place -> yield -> volume -> gate -> speakers
 *
 * tunes.ts works out a few notes of each instrument, one per call, and the notes between them are played faster or slower. Every value on its way to an AudioParam passes through safe_audio.ts or Glide and is finite.
 */
import {
  exponentialRampToValueAtTime, linearRampToValueAtTime, safeClamp, safeStartBuffer, safeStartOsc, safeStopBuffer, safeStopOsc, safeTime,
  setParamValue, setValueAtTime,
} from '../../audio/campus_ambience/safe_audio.ts';
import type {
  CampusAudioBufferLike, CampusAudioContextLike, CampusAudioNodeLike, CampusBufferSourceNodeLike, CampusGainNodeLike, CampusOscillatorNodeLike,
  SafeAudioParamLike,
} from '../../audio/campus_ambience/safe_audio.ts';
import { Glide } from '../../audio/campus_water_sfx/glide.ts';
import { ENCORE_S } from './sites.ts';
import type { BuskingSiteId } from './sites.ts';
import { eighthOf, ENCORE_STRUM, hz, KEY_NOTES, RATE, render, seeded, STRING_NOTES, TUNES } from './tunes.ts';
import type { Chord, Tune, Voice } from './tunes.ts';

// ---- the band

export interface BuskingPannerLike extends CampusAudioNodeLike { readonly pan: SafeAudioParamLike }
export interface BuskingSourceLike extends CampusBufferSourceNodeLike { readonly playbackRate?: SafeAudioParamLike }
export interface BuskingAudioContext extends CampusAudioContextLike { createStereoPanner?(): BuskingPannerLike }

/** Notes are handed to the browser this long before they sound, seconds. */
const AHEAD_S = 0.3;
const LEAD_S = 0.06;
export const MAX_VOICES = 64;
const LEVEL = { string: 0.32, bass: 0.36, strum: 0.18, keys: 0.14, thump: 0.5, snap: 0.13, clap: 0.13, pad: 1.7 } as const;
const quietly = (f: () => void): void => { try { f(); } catch { /* the node had already stopped */ } };

interface Sounding { readonly source: CampusBufferSourceNodeLike | CampusOscillatorNodeLike; readonly env: CampusGainNodeLike; readonly endsAt: number }

export class BuskingBand {
  readonly #ctx: BuskingAudioContext;
  readonly #fixed: CampusAudioNodeLike[] = [];
  readonly #mix: CampusGainNodeLike;
  readonly #tone: Glide;
  readonly #pan: Glide | null;
  readonly #place: Glide;
  readonly #yield: Glide;
  readonly #volume: Glide;
  readonly #gate: Glide;
  readonly #samples = new Map<string, CampusAudioBufferLike>();
  readonly #wanted: (readonly [Voice, number])[] = [
    ...STRING_NOTES.map((m) => ['string', m] as const), ['thump', 60], ['snap', 60], ...KEY_NOTES.map((m) => ['keys', m] as const), ['clap', 60],
  ];
  readonly #sounding: Sounding[] = [];
  #rng = seeded(1);
  #site: BuskingSiteId | null = null;
  /** Number of the next eighth, and when it is due. */
  #step = 0;
  #due = 0;
  #encoreUntil = -1;
  #notes = 0;
  #disposed = false;

  constructor(ctx: BuskingAudioContext) {
    this.#ctx = ctx;
    const gain = (value: number): CampusGainNodeLike => {
      const g = ctx.createGain();
      setParamValue(g.gain, value, 0, 0, 1);
      this.#fixed.push(g);
      return g;
    };
    this.#mix = gain(0.85);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    setParamValue(tone.Q, 0.5, 0.5, 0.1, 10);
    this.#tone = new Glide(tone.frequency, 5200, 200, 12000, 2000);
    const panner = ctx.createStereoPanner?.() ?? null;
    this.#pan = panner && new Glide(panner.pan, 0, -1, 1, 0);
    const [place, giving, volume, gate] = [gain(0), gain(1), gain(0), gain(0)];
    this.#place = new Glide(place.gain, 0, 0, 1);
    this.#yield = new Glide(giving.gain, 1, 0, 1);
    this.#volume = new Glide(volume.gain, 0, 0, 1);
    this.#gate = new Glide(gate.gain, 0, 0, 1);
    this.#fixed.push(tone, ...(panner ? [panner] : []));
    const chain: CampusAudioNodeLike[] = [this.#mix, tone, ...(panner ? [panner] : []), place, giving, volume, gate, ctx.destination];
    for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i]);
  }

  #now(): number { return safeTime(this.#ctx.currentTime, 0); }
  get voices(): number { return this.#sounding.length; }
  get notes(): number { return this.#notes; }
  get site(): BuskingSiteId | null { return this.#site; }
  get encore(): boolean { return this.#now() < this.#encoreUntil; }
  /** Instruments that are still to be worked out. */
  get tuning(): number { return this.#wanted.length; }

  /** Sliders 0..1, squared like in audio/mixer.ts. */
  setVolumes(master: number, ambience: number): void {
    if (this.#disposed) return;
    const v = safeClamp(master, 0, 1, 0) * safeClamp(ambience, 0, 1, 0);
    this.#volume.to(v * v, this.#now(), 0.06);
  }
  /** Closed means exactly 0 after a moment. */
  setOpen(open: boolean): void {
    if (!this.#disposed) this.#gate.to(open ? 1 : 0, this.#now(), open ? 0.6 : 0.12);
  }
  /** level 0..1 by distance, pan -1..1, treble in Hz, giving: 1 in peace, less while something more important sounds. */
  setPlace(level: number, pan: number, treble: number, giving: number): void {
    if (this.#disposed) return;
    const now = this.#now();
    this.#place.to(level, now, 0.2);
    this.#pan?.to(pan, now, 0.2);
    this.#tone.to(treble, now, 0.2);
    this.#yield.to(giving, now, 0.45);
  }

  /** Works out one instrument at a time, so that no frame has to wait for all of them. */
  #tune(): void {
    const next = this.#wanted.shift();
    if (!next) return;
    const [voice, midi] = next;
    const data = render(voice, midi);
    const buffer = this.#ctx.createBuffer(1, data.length, RATE);
    if (buffer.copyToChannel) buffer.copyToChannel(data, 0);
    else buffer.getChannelData?.(0).set(data);
    this.#samples.set(voice + midi, buffer);
  }

  #hit(voice: Voice, midi: number, at: number, level: number, holdS = 3): void {
    const notes = voice === 'string' ? STRING_NOTES : voice === 'keys' ? KEY_NOTES : null;
    let from = 60;
    if (notes) {
      from = notes[0];
      for (const n of notes) if (Math.abs(n - midi) < Math.abs(from - midi)) from = n;
    }
    const buffer = this.#samples.get(voice + from);
    if (!buffer || this.#sounding.length >= MAX_VOICES) return;
    const source: BuskingSourceLike = this.#ctx.createBufferSource();
    const rate = notes ? 2 ** ((midi - from) / 12) : 1;
    source.buffer = buffer;
    if (source.playbackRate) setParamValue(source.playbackRate, rate, 1, 0.25, 4);
    const start = safeTime(at, this.#now());
    const end = start + Math.min(holdS, buffer.length / RATE / rate);
    const env = this.#ctx.createGain();
    const v = safeClamp(level, 0, 1, 0);
    setParamValue(env.gain, 0, 0, 0, 1);
    setValueAtTime(env.gain, v, start, 0, 0, 1);
    setValueAtTime(env.gain, v, Math.max(start, end - 0.12), 0, 0, 1);
    linearRampToValueAtTime(env.gain, 0, end, 0, 0, 1);
    source.connect(env);
    env.connect(this.#mix);
    safeStartBuffer(source, start);
    safeStopBuffer(source, end + 0.02, start);
    this.#sounding.push({ source, env, endsAt: end + 0.05 });
    this.#notes++;
  }

  /** Low strings first, a few milliseconds apart, as a thumb does it. */
  #strum(c: Chord, at: number, level: number, up: boolean): void {
    const all = [c.bass, ...c.tones];
    for (let i = 0; i < all.length; i++) this.#hit('string', all[up ? all.length - 1 - i : i], at + i * 0.014, level * (0.85 + 0.3 * this.#rng()), 1.4);
  }

  /** Warm chord below everything else, one bar long. */
  #pad(c: Chord, at: number, seconds: number, level: number): void {
    for (const midi of [c.bass + 12, c.tones[1], c.tones[2]]) {
      if (this.#sounding.length >= MAX_VOICES) return;
      const osc = this.#ctx.createOscillator();
      const env = this.#ctx.createGain();
      osc.type = 'triangle';
      setParamValue(osc.frequency, hz(midi), 220, 20, 4000);
      setParamValue(env.gain, 0, 0, 0, 1);
      setValueAtTime(env.gain, 0, at, 0, 0, 1);
      linearRampToValueAtTime(env.gain, level, at + seconds * 0.35, 0, 0, 1);
      exponentialRampToValueAtTime(env.gain, level * 0.4, at + seconds, 0.0001, 0.00001, 1);
      linearRampToValueAtTime(env.gain, 0, at + seconds + 0.4, 0, 0, 1);
      osc.connect(env);
      env.connect(this.#mix);
      const start = safeStartOsc(osc, at, this.#now());
      safeStopOsc(osc, at + seconds + 0.45, start);
      this.#sounding.push({ source: osc, env, endsAt: at + seconds + 0.5 });
    }
  }

  #eighth(t: Tune, step: number, at: number, length: number, encore: boolean): void {
    const k = step % 8;
    const c = t.chords[Math.floor(step / 8) % 4];
    const when = at + (k % 2 ? t.swing * length : 0) + this.#rng() * 0.008;
    const touch = 0.8 + 0.4 * this.#rng();
    if (k === 0) this.#pad(c, at, length * 8, t.pad * LEVEL.pad);
    if (k === 0 || k === 4) this.#hit('string', c.bass, when, LEVEL.bass * (k === 0 ? 1 : 0.75), 1.8);
    if (encore && ENCORE_STRUM[k] > 0) this.#strum(c, when, LEVEL.strum * ENCORE_STRUM[k] * touch, k % 2 === 1);
    else if (t.pluck[k] >= 0) this.#hit('string', c.tones[t.pluck[k]], when, LEVEL.string * touch);
    if (t.keys[k] > 0) for (const midi of c.tones) this.#hit('keys', midi, when, LEVEL.keys * t.keys[k]);
    const low = Math.max(t.thump[k], encore && k % 4 === 0 ? 1 : 0);
    const edge = Math.max(t.snap[k], encore ? (k % 4 === 2 ? 1 : 0.35) : 0);
    if (low > 0) this.#hit('thump', 60, when, LEVEL.thump * low);
    if (edge > 0) this.#hit('snap', 60, when, LEVEL.snap * edge * touch);
  }

  /** Plays the tune of a stage from its first bar on, or stops with null. What sounds already fades by itself. */
  play(site: BuskingSiteId | null): void {
    if (this.#disposed || site === this.#site) return;
    this.#site = site;
    this.#step = 0;
    this.#due = this.#now() + LEAD_S;
    this.#encoreUntil = -1;
    if (site) this.#rng = seeded(TUNES[site].bpm * 977);
  }

  /** A strum at once, and ten livelier seconds. */
  startEncore(): void {
    if (this.#disposed || !this.#site) return;
    const now = this.#now();
    this.#encoreUntil = now + ENCORE_S;
    this.#strum(TUNES[this.#site].chords[Math.floor(this.#step / 8) % 4], now + LEAD_S, LEVEL.strum * 1.3, false);
  }

  /** Somebody claps, for about two seconds. */
  applaud(): void {
    if (this.#disposed) return;
    const now = this.#now() + LEAD_S;
    for (let i = 0; i < 12; i++) this.#hit('clap', 60, now + i * 0.17 + this.#rng() * 0.05, LEVEL.clap * (1 - i / 16) * (0.7 + 0.3 * this.#rng()));
  }

  /** Once per frame: hands over the notes of the next moment and takes away the nodes of those that have ended. */
  update(): void {
    if (this.#disposed) return;
    this.#tune();
    const now = this.#now();
    let kept = 0;
    for (let i = 0; i < this.#sounding.length; i++) {
      const v = this.#sounding[i];
      if (v.endsAt > now) this.#sounding[kept++] = v;
      else this.#drop(v);
    }
    this.#sounding.length = kept;
    // The band begins when it has tuned.
    if (!this.#site || this.#wanted.length > 0) return;
    const t = TUNES[this.#site];
    // After a pause the music goes on from here instead of catching up.
    if (!(this.#due > now - 0.05)) this.#due = now + LEAD_S;
    for (let guard = 0; this.#due < now + AHEAD_S && guard < 8; guard++) {
      const encore = this.#due < this.#encoreUntil;
      const length = eighthOf(t, encore);
      this.#eighth(t, this.#step, Math.max(now, this.#due), length, encore);
      this.#due += length;
      this.#step = (this.#step + 1) % 32;
    }
  }

  #drop(v: Sounding): void {
    quietly(() => { v.source.stop(); });
    quietly(() => { v.source.disconnect(); });
    quietly(() => { v.env.disconnect(); });
  }
  silence(): void {
    for (const v of this.#sounding) this.#drop(v);
    this.#sounding.length = 0;
    this.#encoreUntil = -1;
  }
  dispose(): void {
    if (this.#disposed) return;
    this.silence();
    this.#disposed = true;
    for (const n of this.#fixed) quietly(() => { n.disconnect(); });
    this.#fixed.length = this.#wanted.length = 0;
    this.#samples.clear();
  }
}
