import { add, addLoop, attack, bandpass, clamp, decay, drive, filter2, highpass, limit, loopNoise, lowpass, noise, pan, rand, reverb, seconds, shape, shelf, SR, stereo, TAU, type Mono, type Rand, type Room, type Stereo } from './dsp.ts';
import { bass, bell, bow, brass, buk, clap, crash, epiano, flute, gong, hat, hz, janggu, jing, kick, lead, marimba, midi, pad, pluck, reed, rim, shaker, snare, tick } from './instruments.ts';

/** All melodies, chord sequences and patterns below were written for this game. */
class Score {
  readonly n: number; readonly beat: number; readonly r: Rand; readonly loop: boolean; #swing: number;
  readonly buses = new Map<string, Stereo>();
  constructor(bpm: number, beats: number, o: { seed: number; loop?: boolean; tail?: number; swing?: number }) { this.beat = 60 / bpm; this.loop = o.loop ?? true; this.n = seconds(this.beat * beats + (this.loop ? 0 : o.tail ?? 2)); this.r = rand(o.seed); this.#swing = o.swing ?? 0; }
  /** Sample position of a beat. Swing delays every second sixteenth. */
  at(b: number): number { const s = b * 4, k = Math.round(s); return seconds((b + (Math.abs(s - k) < 0.01 && k % 2 === 1 ? this.#swing / 4 : 0)) * this.beat); }
  bus(name: string): Stereo { let b = this.buses.get(name); if (!b) this.buses.set(name, (b = stereo(this.n))); return b; }
  put(bus: string, x: Mono, beat: number, g: number, p = 0, late = 0): void { const b = this.bus(bus), s = pan(x, p), k = this.at(beat) + Math.round(late * SR), f = this.loop ? addLoop : add; f(b.l, s.l, Math.max(0, k), g); f(b.r, s.r, Math.max(0, k), g); }
  wide(bus: string, make: (seed: number) => Mono, beat: number, g: number): void { const b = this.bus(bus), k = this.at(beat), f = this.loop ? addLoop : add; f(b.l, make(Math.floor(this.r() * 1e9)), k, g); f(b.r, make(Math.floor(this.r() * 1e9)), k, g); }
  human(ms = 6): number { return Math.abs(this.r() - 0.5) * 2 * ms / 1000; }
  /** One character per step: X loud, x normal, o quiet, anything else is a rest. */
  drums(bus: string, from: number, bars: number, pattern: string, make: (vel: number, k: number) => Mono, g: number, p = 0, perBeat = 4, beatsPerBar = 4): void {
    const s = pattern.replace(/[ |]/g, '');
    for (let b = 0; b < bars; b++) for (let k = 0; k < beatsPerBar * perBeat; k++) { const v = { X: 1, x: 0.72, o: 0.42 }[s[(b * beatsPerBar * perBeat + k) % s.length]]; if (v) this.put(bus, make(v * (0.93 + this.r() * 0.14), k), from + b * beatsPerBar + k / perBeat, g, p, this.human(2)); }
  }
  /** 'D5:1 r:.5 F#5:1.5' in beats. The player gets the previous pitch for slides. */
  tune(bus: string, from: number, text: string, make: (f: number, durS: number, prev: number) => Mono, g: number, p = 0): void {
    let b = from, prev = 0;
    for (const token of text.trim().split(/\s+/)) { if (token === '|') continue; const [name, d] = token.split(':'), dur = Number(d); if (!(dur > 0)) throw new Error(`bad length in ${token}`); if (name !== 'r') { const f = hz(midi(name)); this.put(bus, make(f, dur * this.beat * 0.94, prev || f), b, g, p, this.human(4)); prev = f; } else prev = 0; b += dur; }
  }
  finish(levels: Record<string, { g: number; send?: number }>, room: Room, o: { glue?: number; /** dB above 3.2 kHz */ bright?: number; /** dB below 130 Hz */ low?: number; ceiling?: number } = {}): Stereo {
    const out = stereo(this.n), send = stereo(this.n);
    for (const [name, b] of this.buses) { const l = levels[name]; if (!l) throw new Error(`no level for ${name}`); add(out.l, b.l, 0, l.g); add(out.r, b.r, 0, l.g); if (l.send) { add(send.l, b.l, 0, l.g * l.send); add(send.r, b.r, 0, l.g * l.send); } }
    const wet = reverb(send, room, this.loop); add(out.l, wet.l); add(out.r, wet.r);
    filter2(out, highpass(32), this.loop); filter2(out, shelf('high', 3200, o.bright ?? 0), this.loop); filter2(out, shelf('low', 130, o.low ?? 0), this.loop);
    let top = 1e-6; for (const c of [out.l, out.r]) for (const v of c) top = Math.max(top, Math.abs(v));
    for (const c of [out.l, out.r]) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] / top * (o.glue ?? 1.4)) / Math.tanh(o.glue ?? 1.4) * 0.9;
    limit([out.l, out.r], o.ceiling ?? 0.84, this.loop); return out;
  }
}
const N = (s: string): number[] => s.split(' ').map((v) => hz(midi(v)));
/** Turns the level of a bus down on each kick drum. */
function pump(b: Stereo, s: Score, beats: readonly number[], depth: number, back = 0.22): void { const g = new Float32Array(s.n).fill(1), len = seconds(back); for (const v of beats) { const k = s.at(v); for (let i = 0; i < len; i++) { const j = (k + i) % s.n; g[j] = Math.min(g[j], 1 - depth * (1 - i / len) ** 1.5); } } for (let i = 0; i < s.n; i++) { b.l[i] *= g[i]; b.r[i] *= g[i]; } }
/** Slow left-right movement of a tine piano. */
const tremolo = (b: Stereo, rate: number, depth: number): void => { const n = b.l.length, k = Math.round(n / SR * rate) / n; for (let i = 0; i < n; i++) { const v = Math.sin(TAU * k * i) * depth; b.l[i] *= 1 + v; b.r[i] *= 1 - v; } };

/** Late afternoon on the central plaza. D major, 82 beats a minute, 24 bars. */
export function campus(): Stereo {
  const s = new Score(82, 96, { seed: 11, swing: 0.12 });
  const bars = [
    ['D2', 'D3 A3 C#4 E4 F#4'], ['B1', 'B2 F#3 A3 C#4 D4'], ['G2', 'G3 B3 D4 F#4 A4'], ['A2', 'A2 E3 G3 B3 D4'], ['D2', 'D3 A3 C#4 E4 F#4'], ['F#2', 'F#3 A3 C#4 E4 A4'], ['G2', 'G3 B3 D4 F#4 A4'], ['G2', 'G3 Bb3 D4 E4 A4'],
    ['E2', 'E3 B3 D4 F#4 G4'], ['A2', 'A2 G3 C#4 F#4 B4'], ['F#2', 'F#3 A3 C#4 E4 A4'], ['B1', 'B2 F#3 A3 D4 F#4'], ['E2', 'E3 B3 D4 F#4 G4'], ['A2', 'A2 G3 B3 D4 E4'], ['D2', 'D3 A3 C#4 E4 F#4'], ['D2', 'D3 A3 C#4 E4 A4'],
    ['G2', 'G3 B3 D4 F#4 A4'], ['A2', 'A2 E3 G3 C#4 E4'], ['F#2', 'F#3 A3 C#4 E4 A4'], ['B1', 'B2 F#3 A3 C#4 D4'], ['E2', 'E3 B3 D4 F#4 B4'], ['G2', 'G3 Bb3 D4 E4 Bb4'], ['D2', 'D3 A3 C#4 E4 F#4'], ['A2', 'A2 E3 G3 B3 D4'],
  ] as const;
  const order = [0, 2, 3, 4, 3, 2, 4, 3];
  bars.forEach(([root, notes], b) => {
    const f = N(notes), at = b * 4, r = hz(midi(root));
    order.forEach((k, i) => { if (b % 8 === 7 && i > 5) return; s.put('guitar', pluck(f[k], 2.4, { seed: b * 16 + i, ring: 2.6, bright: 0.34 + (i % 4 === 0 ? 0.14 : 0) + s.r() * 0.06, body: 'guitar', pick: 0.2 }), at + i / 2, i % 4 === 0 ? 0.55 : 0.38, -0.32, s.human(9)); });
    if (b % 2 === 0 || b > 7) f.slice(1).forEach((v, k) => { s.put('piano', epiano(v, 3.4 * s.beat, 0.34), at, 0.3, 0.3, k * 0.013); if (b % 4 === 3) s.put('piano', epiano(v, 0.9 * s.beat, 0.26), at + 2.5, 0.24, 0.3); });
    s.put('bass', bass(r, 1.7 * s.beat, 0.7), at, 0.6); s.put('bass', bass(r * (b % 3 === 0 ? 1.5 : 1), 0.9 * s.beat, 0.5), at + 2.5, 0.5);
    f.slice(1, 4).forEach((v) => { s.wide('pad', (q) => pad(v, 3.9 * s.beat, { seed: q, cutoff: 1000, rise: 0.9, fall: 1.3 }), at, 0.2); });
  });
  const sing = (f: number, d: number): Mono => flute(f, d, 0.62, Math.floor(s.r() * 1e9));
  s.tune('flute', 16, 'r:1 F#5:.5 A5:.5 E5:1.5 r:.5 | r:.5 C#5:.5 E5:.5 F#5:.5 A5:1 E5:1 | D5:2.5 r:.5 B4:.5 D5:.5 | E5:3 r:1', sing, 0.4, 0.08);
  s.tune('flute', 48, 'r:.5 G5:.5 F#5:.5 E5:.5 B4:2 | r:.5 D5:.5 E5:.5 G5:.5 F#5:1.5 E5:.5 | F#5:2.5 E5:.5 D5:.5 A4:.5 | D5:3 r:1', sing, 0.4, 0.08);
  s.tune('flute', 64, 'B5:1.5 A5:.5 F#5:1 D5:1 | E5:1 r:.5 C#5:.5 E5:1 A5:1 | F#5:2 r:.5 E5:.5 C#5:.5 E5:.5 | D5:2 r:2 | r:.5 G5:.5 F#5:.5 E5:.5 D5:1 B4:1 | Bb4:1.5 D5:.5 E5:2 | F#5:3.5 r:.5', sing, 0.38, 0.08);
  s.drums('drums', 32, 16, 'o.xo o.xo o.xo o.xo', (v) => shaker(v, s.r), 0.16, 0.25); s.drums('drums', 32, 16, '.... X... .... X..o', (v) => rim(v), 0.16, -0.12); s.drums('drums', 32, 16, 'X... ..o. ..x. ....', (v) => kick(v, 50, s.r), 0.34);
  tremolo(s.bus('piano'), 1.4, 0.16);
  return s.finish({ guitar: { g: 0.95, send: 0.25 }, piano: { g: 0.8, send: 0.3 }, bass: { g: 0.8 }, pad: { g: 0.62, send: 0.35 }, flute: { g: 0.82, send: 0.55 }, drums: { g: 0.9, send: 0.12 } }, { time: 1.9, damp: 0.45, pre: 0.024 }, { bright: 5 });
}

/** Two minutes to the start of class. E minor, 152 beats a minute, 32 bars. */
export function rush(): Stereo {
  const s = new Score(152, 128, { seed: 23 }), roots = ['E2', 'C2', 'G2', 'D2', 'E2', 'C2', 'A1', 'B1'], chords = ['E4 G4 B4 F#5', 'E4 G4 C5 D5', 'D4 G4 B4 D5', 'D4 F#4 A4 E5', 'E4 G4 B4 F#5', 'E4 G4 C5 G5', 'E4 A4 C5 E5', 'D#4 F#4 A4 B4'];
  const run = [0, 2, 1, 3, 2, 1, 0, 2, 3, 1, 2, 0, 1, 3, 2, 1], accents = 'X.oxo.X.oxo.X.ox';
  for (let b = 0; b < 32; b++) {
    const at = b * 4, f = N(chords[b % 8]), r = hz(midi(roots[b % 8])), full = b >= 8, late = b >= 24;
    for (let i = 0; i < 16; i++) { const v = { X: 0.95, x: 0.7, o: 0.45 }[accents[i]]; if (v) s.put('wood', marimba(f[run[i]] * (late && i % 4 === 0 ? 2 : 1), v, b * 16 + i), at + i / 4, 0.5, i % 2 ? 0.35 : -0.35); }
    for (let i = 0; i < 8; i++) s.put('bass', bass(r * (i === 3 || i === 6 ? 2 : 1), 0.4 * s.beat, i % 2 ? 0.6 : 0.85, 'pick'), at + i / 2, 0.6);
    if (b >= 4) for (let i = 0; i < 4; i++) s.put('clock', tick(i % 2 ? 0.5 : 0.75, i % 2 ? 1750 : 2350), at + i, 0.32, 0.5);
    if (full) f.forEach((v, k) => { for (const o of [0, 1.5, 3]) s.wide('strings', (q) => bow(v, 0.32 * s.beat, 0.7, q), at + o, k === 3 ? 0.13 : 0.18); });
    if (b % 8 === 7) for (let i = 0; i < 8; i++) s.put('drums', snare(0.35 + i * 0.07, s.r), at + 2 + i / 4, 0.4);
  }
  s.drums('drums', 0, 8, 'X... .... X... ....', (v) => kick(v, 50, s.r), 0.75); s.drums('drums', 32, 24, 'X... ..x. X... ....', (v) => kick(v, 50, s.r), 0.8);
  s.drums('drums', 32, 24, '.... X... .... X...', (v) => clap(v, s.r), 0.42); s.drums('drums', 32, 24, 'o.x. o.x. o.x. o.xo', (v) => hat(v, s.r), 0.3, 0.2);
  for (const b of [32, 64, 96]) s.put('drums', crash(0.7, s.r), b, 0.45, -0.2);
  const sing = (f: number, d: number, p: number): Mono => lead(f, d, 0.7, p);
  s.tune('lead', 64, 'B4:1 E5:1.5 F#5:.5 G5:1 | F#5:.5 E5:1 C5:.5 E5:2 | D5:1 G5:1.5 A5:.5 B5:1 | A5:.5 F#5:1 D5:.5 F#5:2 | B4:1 E5:1.5 F#5:.5 G5:1 | C6:1.5 B5:.5 G5:1 E5:1 | A5:1 G5:.5 E5:.5 C5:1 A4:1 | B4:2 D#5:2', sing, 0.3);
  s.tune('lead', 96, 'E5:.5 G5:.5 B5:1.5 A5:.5 G5:1 | C6:1 B5:.5 G5:.5 E5:2 | D5:.5 G5:.5 B5:1.5 C6:.5 D6:1 | A5:1 F#5:.5 A5:.5 D6:2 | B5:1.5 G5:.5 E5:1 F#5:1 | G5:1 E5:.5 G5:.5 C6:2 | C6:.5 B5:.5 A5:.5 G5:.5 E5:1 A5:1 | F#5:1 D#5:1 B4:2', sing, 0.32);
  return s.finish({ wood: { g: 0.95, send: 0.22 }, bass: { g: 0.85 }, clock: { g: 0.7, send: 0.2 }, strings: { g: 0.85, send: 0.35 }, drums: { g: 0.95, send: 0.1 }, lead: { g: 0.85, send: 0.3 } }, { time: 1.1, damp: 0.4 }, { glue: 1.8, bright: 6, low: -5 });
}

/** The academic office is behind you. Triplet time at 138, A minor pentatonic, three layers of equal length that play together. */
export function chase(): { low: Stereo; mid: Stereo; high: Stereo } {
  const bars = 32, make = (seed: number): Score => new Score(138, bars * 4, { seed }), a = make(31), b = make(32), c = make(33), T = 1 / 3;
  const roots = ['A1', 'A1', 'C2', 'D2', 'A1', 'A1', 'G1', 'E1'], root = (k: number): number => hz(midi(k >= 16 && k < 24 ? ['D2', 'D2', 'F2', 'G2', 'D2', 'C2', 'E2', 'E1'][k % 8] : roots[k % 8]));
  // Layer one: hourglass drum and a stalking bass.
  const left = ['X.. ..x X.. ...', 'X.. ..x X.x ...', 'X.. ..x X.. ..x', 'X.x ..x X.x X.x'], right = ['x.x x.. x.x xox', 'x.x xox x.x x..', 'x.x x.. x.x xox', 'xox xox xXx XxX'];
  for (let k = 0; k < bars; k++) {
    a.drums('janggu', k * 4, 1, left[k % 4], (v) => janggu('low', v, a.r), 0.85, -0.25, 3); a.drums('janggu', k * 4, 1, right[k % 4], (v) => janggu('high', v, a.r), 0.5, 0.3, 3);
    const f = root(k); ([[0, 1], [T * 2, 1], [1, 1.498], [2, 1], [2 + T * 2, 1.782], [3, 1.498], [3 + T * 2, 1]] as const).forEach(([at, m], i) => { a.put('bass', bass(f * m, 0.3 * a.beat, i === 0 ? 1 : 0.7, 'round'), k * 4 + at, 0.75); });
    if (k % 4 === 0) for (const v of [f * 4, f * 6]) a.wide('air', (q) => pad(v, 14 * a.beat, { seed: q, cutoff: 700, rise: 1.2, fall: 1.2 }), k * 4, 0.16);
    if (k % 2 === 1) a.put('zither', pluck(hz(midi(['E4', 'G4', 'D4', 'E4'][(k >> 1) % 4])), 1.8, { seed: k, ring: 1.8, bright: 0.6, body: 'zither', bend: (t) => 1 + 0.028 * Math.sin(TAU * 5.5 * t) * clamp(t * 4, 0, 1) }), k * 4 + 2 + T * 2, 0.5, 0.35);
  }
  // Layer two: barrel drum, hand gong, dirty bass and bowed strings.
  for (let k = 0; k < bars; k++) {
    const f = root(k), at = k * 4; b.drums('buk', at, 1, k % 4 === 3 ? 'X.. X.x X.x XxX' : 'X.. ..x X.. x..', (v) => buk(v, b.r), 0.9, 0, 3);
    b.drums('gong', at, 1, ['X.x xox X.x x..', 'X.x xox XoX x.x'][k % 2], (v, i) => gong(v, i % 3 !== 0, b.r), 0.26, 0.4, 3);
    for (const [o, m] of [[0, 1], [T, 1], [T * 2, 1], [1, 1.189], [1 + T * 2, 1], [2, 1], [2 + T * 2, 1.335], [3, 1.189], [3 + T, 1], [3 + T * 2, 0.891]] as const) b.put('bass', bass(f * 2 * m, 0.26 * b.beat, 0.85, 'dirty'), at + o, 0.42);
    const up = f * 8; [1, 1.5, 1.782, 1.5, 2, 1.5, 1.782, 1.5, 1, 1.189, 1.5, 1.335].forEach((m, i) => { b.wide('strings', (q) => bow(up * m, 0.26 * b.beat, i % 3 === 0 ? 0.95 : 0.62, q), at + i * T, 0.34); });
    b.drums('kit', at, 1, 'X.. ... X.. ...', (v) => kick(v, 46, b.r), 0.7, 0, 3); b.drums('kit', at, 1, '... X.. ... X.x', (v) => snare(v, b.r, 1.2), 0.4, 0, 3);
  }
  // Layer three: brass calls, large gong, cymbals and a high reed.
  const call = ['A3:1.667 C4:.333 D4:1 E4:1', 'G4:.667 E4:.333 D4:1 C4:.667 A3:1.333', 'C4:1.667 D4:.333 E4:1 G4:1', 'A4:2 G4:.667 E4:1.333', 'A4:.667 G4:.333 E4:1 G4:.667 E4:.333 D4:1', 'E4:1.667 D4:.333 C4:2', 'D4:.667 C4:.333 A3:1 G3:.667 A3:.333 C4:1', 'E4:3 r:1'];
  for (let k = 0; k < bars; k++) {
    const at = k * 4; if (k < 16 || k >= 24) for (const [oct, g, p] of [[1, 0.4, -0.3], [0.5, 0.3, 0.3], [1.498, 0.2, 0.1]] as const) c.tune('brass', at, call[k % 8], (f, d) => brass(f * oct, d, 0.95, Math.floor(c.r() * 1e9)), g, p);
    else { const f = root(k); [0, 1, 1 + T * 2, 2 + T, 3].forEach((o) => { for (const m of [4, 6, 8]) c.put('brass', brass(f * m, 0.3 * c.beat, 1, Math.floor(c.r() * 1e9)), at + o, 0.24, m === 6 ? 0.3 : -0.2); }); c.tune('reed', at, ['A5:.667 G5:.333 A5:3', 'C6:.667 A5:.333 G5:1 A5:2', 'D6:1.667 C6:.333 A5:2', 'G5:.667 A5:.333 E5:3'][k % 4], (f, d, p) => reed(f, d, 0.8, p), 0.26, 0.2); }
    if (k % 4 === 0) { c.put('gongs', jing(1, c.r), at, 0.7); c.put('kit', crash(0.9, c.r, 2.2), at, 0.4, -0.3); }
    c.drums('kit', at, 1, 'xox Xox xox Xox', (v) => hat(v, c.r), 0.32, 0.25, 3); c.drums('kit', at, 1, k % 2 ? '... X.x ..x X.x' : '... X.. ... X..', (v) => clap(v, c.r), 0.36, 0, 3);
    if (k % 8 === 7) for (let i = 0; i < 12; i++) c.put('kit', snare(0.3 + i * 0.055, c.r, 1.3), at + i * T, 0.42, 0.1);
  }
  const room = { time: 1.3, damp: 0.42 };
  return {
    low: a.finish({ janggu: { g: 0.95, send: 0.22 }, bass: { g: 0.9 }, air: { g: 0.6, send: 0.4 }, zither: { g: 0.7, send: 0.5 } }, room, { glue: 1.7, bright: 7, low: -9 }),
    mid: b.finish({ buk: { g: 1, send: 0.2 }, gong: { g: 0.8, send: 0.25 }, bass: { g: 0.8 }, strings: { g: 0.8, send: 0.3 }, kit: { g: 0.8, send: 0.1 } }, room, { glue: 2, bright: 6, low: -9 }),
    high: c.finish({ brass: { g: 0.9, send: 0.3 }, reed: { g: 0.8, send: 0.4 }, gongs: { g: 0.8, send: 0.3 }, kit: { g: 0.8, send: 0.14 } }, room, { glue: 1.8, bright: 3 }),
  };
}

/** Shop shutters are down. F minor, 74 beats a minute, 16 bars, late swing. */
export function night(): Stereo {
  const s = new Score(74, 64, { seed: 41, swing: 0.34 });
  const bars = [['F1', 'Ab3 C4 Eb4 G4'], ['Bb1', 'Ab3 C4 Db4 F4'], ['Eb2', 'G3 C4 Db4 F4'], ['Ab1', 'G3 Bb3 C4 Eb4'], ['Db2', 'F3 Ab3 C4 Eb4'], ['G1', 'F3 Bb3 Db4 F4'], ['C2', 'E3 Bb3 Db4 Ab4'], ['F1', 'Ab3 C4 Eb4 G4'], ['Db2', 'F3 Ab3 C4 Eb4'], ['Eb2', 'G3 Bb3 Db4 F4'], ['C2', 'G3 Bb3 Eb4 G4'], ['F1', 'Ab3 C4 Eb4 G4'], ['Bb1', 'Ab3 Db4 F4 C5'], ['Db2', 'F3 Ab3 C4 Eb4'], ['G1', 'F3 B3 Db4 G4'], ['C2', 'E3 Bb3 Db4 Ab4']] as const;
  bars.forEach(([root, notes], b) => {
    const at = b * 4, r = hz(midi(root)); N(notes).forEach((f, k) => { s.put('keys', epiano(f, 2.2 * s.beat, 0.42, 5 * Math.sin(b * 1.7 + k)), at, 0.36, 0, 0.012 + k * 0.016); s.put('keys', epiano(f, 0.8 * s.beat, 0.3, -4), at + 2.75, 0.3, 0, k * 0.01); });
    s.put('bass', bass(r * 2, 1.3 * s.beat, 0.75), at, 0.7); s.put('bass', bass(r * 2, 0.4 * s.beat, 0.5), at + 1.75, 0.5); s.put('bass', bass(r * 3, 0.7 * s.beat, 0.55), at + 2.5, 0.55); if (b % 2) s.put('bass', bass(r * 2 * 1.122, 0.4 * s.beat, 0.5), at + 3.5, 0.5);
  });
  const p = (f: number, d: number): Mono => pluck(f, Math.max(1.4, d), { seed: Math.floor(s.r() * 1e9), ring: 2, bright: 0.42, body: 'zither', bend: (t) => 1 - 0.02 * Math.exp(-t / 0.05) + 0.007 * Math.sin(TAU * 4.6 * t) * clamp(t * 2, 0, 1) });
  s.tune('pluck', 0, 'r:1.5 C5:.5 Eb5:1 G4:1 | r:.5 F4:.5 Ab4:.75 C5:2.25 | r:1 Bb4:.5 G4:.5 F4:.75 Eb4:1.25 | r:4 | r:1.5 Ab4:.5 C5:.75 Eb5:1.25 | Db5:1 Bb4:.5 F4:2.5 | r:1 Ab4:.5 G4:.5 E4:.75 C4:1.25 | r:4', p, 0.5, 0.22);
  s.tune('pluck', 32, 'r:.5 F4:.5 Ab4:.5 C5:.5 Eb5:2 | r:.5 Db5:.5 Bb4:.75 G4:2.25 | Eb5:1 D5:.25 Eb5:.75 G4:2 | r:4 | r:1.5 F5:.5 Eb5:.75 C5:1.25 | Ab4:1 C5:.5 Eb4:2.5 | r:.5 F4:.5 G4:.5 B4:.5 Db5:2 | C5:1.5 r:2.5', p, 0.5, 0.22);
  s.drums('drums', 0, 16, 'X... ..x. ..X. ...o|X... ..x. .oX. ....', (v) => kick(v, 48, s.r), 0.72); s.drums('drums', 0, 16, '.... X... .... X..o', (v) => snare(v * 0.8, s.r, 1.4), 0.36, 0.05); s.drums('drums', 0, 16, 'x.o. x.oo x.o. x.o.', (v) => hat(v, s.r), 0.2, 0.3);
  const drums = s.bus('drums'); filter2(drums, lowpass(5200), true); for (const c of [drums.l, drums.r]) drive(c, 1.4);
  // Worn tape: slow pitch drift is in the piano above, dust and clicks here.
  const dust = s.bus('dust'); for (const c of [dust.l, dust.r]) { const x = loopNoise(s.n, s.r); for (let i = 0; i < s.n; i++) c[i] = x[i] * 0.012; for (let k = 0; k < 420; k++) c[Math.floor(s.r() * s.n)] += (s.r() - 0.5) * 0.7 * s.r() ** 3; } filter2(dust, bandpass(2600, 0.5), true);
  tremolo(s.bus('keys'), 0.9, 0.22); filter2(s.bus('keys'), lowpass(4600), true);
  return s.finish({ keys: { g: 0.95, send: 0.3 }, bass: { g: 0.85 }, pluck: { g: 0.72, send: 0.6 }, drums: { g: 0.85, send: 0.12 }, dust: { g: 1 } }, { time: 2.2, damp: 0.6, pre: 0.03 }, { glue: 1.4, bright: 5, low: -5 });
}

// ---- radio
/** Station one, "참살이 에프엠": sunset over the shops. 114 beats a minute, 24 bars. */
export function sunset(): Stereo {
  const s = new Score(114, 96, { seed: 51, swing: 0.08 }), kicks: number[] = [];
  const prog = [['Ab2', 'C4 Eb4 G4 Bb4'], ['G2', 'B3 F4 Ab4 Eb5'], ['C2', 'Bb3 Eb4 G4 D5'], ['F2', 'A3 Eb4 G4 C5']] as const, turn = [['Db2', 'F4 Ab4 C5 Eb5'], ['Eb2', 'Db4 G4 Bb4 F5'], ['C2', 'Bb3 Eb4 G4 C5'], ['F2', 'Ab3 Eb4 G4 C5'], ['Bb1', 'Ab3 Db4 F4 C5'], ['Eb2', 'G3 Db4 F4 C5'], ['Ab1', 'G3 C4 Eb4 Bb4'], ['G1', 'F3 B3 Eb4 Ab4']] as const;
  for (let b = 0; b < 24; b++) {
    const at = b * 4, [root, notes] = b >= 8 && b < 16 ? turn[b - 8] : prog[b % 4], r = hz(midi(root)), f = N(notes);
    ([[0, 1, 0.9], [0.75, 2, 0.5], [1.5, 1, 0.75], [2, 1, 0.8], [2.75, 2, 0.6], [3.25, 1.498, 0.6], [3.5, 1.782, 0.65]] as const).forEach(([o, m, v]) => { s.put('bass', bass(r * m, (m === 1 ? 0.5 : 0.22) * s.beat, v, 'pick'), at + o, 0.72); });
    for (const [o, d, v] of [[0, 1.2, 0.55], [1.5, 0.35, 0.42], [2.5, 1.1, 0.5]] as const) f.forEach((v2, k) => { s.put('keys', epiano(v2, d * s.beat, v), at + o, 0.3, 0.18, k * 0.006); });
    for (const o of [0.5, 1.25, 2.25, 3.5]) f.slice(1).forEach((v2, k) => { s.put('guitar', pluck(v2 * 2, 0.16, { seed: b * 40 + k + o * 4, ring: 0.5, bright: 0.72, pick: 0.12, body: 'none' }), at + o, 0.34, -0.5, k * 0.005); });
    if (b % 4 === 3) for (const [o, d] of [[2.5, 0.2], [3, 0.2], [3.5, 0.4]] as const) f.forEach((v2) => { s.put('brass', brass(v2, d * s.beat, 0.8, Math.floor(s.r() * 1e9)), at + o, 0.17, 0.3); });
    f.slice(1, 4).forEach((v2) => { s.wide('pad', (q) => pad(v2, 3.8 * s.beat, { seed: q, cutoff: 1900, rise: 0.2, fall: 0.5 }), at, 0.12); });
    kicks.push(at, at + 1.75, at + 2);
  }
  const L = (f: number, d: number, p: number): Mono => lead(f, d, 0.72, p);
  s.tune('lead', 0, 'r:.5 G4:.5 Bb4:.5 C5:1 Eb5:1.5 | D5:.75 Eb5:.75 D5:.5 B4:1 r:1 | r:.5 C5:.5 Eb5:.5 G5:1 F5:.5 Eb5:1 | C5:2 r:2 | r:.5 G4:.5 Bb4:.5 C5:1 Eb5:1.5 | F5:.75 Eb5:.75 D5:.5 G5:1.5 r:.5 | Eb5:1.5 D5:.5 C5:1 Bb4:1 | A4:1 C5:2 r:1', L, 0.4, 0.05);
  s.tune('lead', 32, 'Ab5:1.5 G5:.5 F5:1 Eb5:1 | G5:1.5 F5:.5 Db5:2 | Eb5:1 r:.5 G5:.5 Bb5:1 G5:1 | Ab5:1 G5:.5 F5:.5 Eb5:2 | F5:1.5 Eb5:.5 Db5:1 C5:1 | Db5:1 F5:1 Bb5:2 | G5:2.5 Eb5:.5 C5:1 | B4:2 D5:1 F5:1', L, 0.4, 0.05);
  s.tune('lead', 64, 'r:.5 G4:.5 Bb4:.5 C5:1 Eb5:1.5 | D5:.75 Eb5:.75 D5:.5 B4:1 r:1 | Eb5:.5 G5:.5 Bb5:1.5 C6:.5 Bb5:1 | G5:1 F5:.5 Eb5:.5 C5:2 | C6:1.5 Bb5:.5 G5:1 Eb5:1 | F5:.75 G5:.75 Ab5:.5 G5:2 | Eb5:1 D5:.5 C5:.5 Bb4:1 C5:1 | A4:1 C5:1 Eb5:2', L, 0.4, 0.05);
  s.drums('drums', 0, 24, 'X... ...x X... ....', (v) => kick(v, 50, s.r), 0.85); s.drums('drums', 0, 24, '.... X... .... X..o|.... X... .... X.ox', (v) => snare(v, s.r), 0.45, 0.02); s.drums('drums', 0, 24, 'x.o. x.o. x.o. x.oo', (v) => hat(v, s.r), 0.28, 0.3); s.drums('drums', 0, 24, '.... .... .... ..X.', (v) => hat(v, s.r, true), 0.16, 0.3); s.drums('drums', 32, 8, '.... X... .... X...', (v) => clap(v, s.r), 0.3);
  for (const b of [0, 32, 64]) s.put('drums', crash(0.7, s.r), b, 0.36, -0.3);
  tremolo(s.bus('keys'), 2.1, 0.2); pump(s.bus('pad'), s, kicks, 0.5);
  return s.finish({ bass: { g: 0.88 }, keys: { g: 0.8, send: 0.2 }, guitar: { g: 0.7, send: 0.15 }, brass: { g: 0.75, send: 0.25 }, pad: { g: 0.75, send: 0.25 }, lead: { g: 0.76, send: 0.32 }, drums: { g: 0.92, send: 0.09 } }, { time: 1.5, damp: 0.4, pre: 0.02 }, { glue: 1.9, bright: 6, low: -4 });
}
/** Station one, second song: one umbrella for two. 98 beats a minute, 20 bars. */
export function umbrella(): Stereo {
  const s = new Score(98, 80, { seed: 52, swing: 0.2 });
  const prog = [['E2', 'G3 B3 D4 F#4'], ['A2', 'G3 C#4 E4 B4'], ['D2', 'F#3 A3 C#4 E4'], ['G2', 'F#3 B3 D4 A4'], ['C#2', 'G3 B3 E4 F#4'], ['F#2', 'E3 A#3 C#4 G4'], ['B1', 'F#3 A3 D4 C#5'], ['B1', 'F#3 A3 D#4 G4']] as const;
  for (let b = 0; b < 20; b++) {
    const at = b * 4, [root, notes] = prog[b % 8], r = hz(midi(root)), f = N(notes);
    s.put('bass', bass(r, 1.2 * s.beat, 0.85, 'pick'), at, 0.7); s.put('bass', bass(r, 0.3 * s.beat, 0.5, 'pick'), at + 1.75, 0.6); s.put('bass', bass(r * 1.498, 0.6 * s.beat, 0.7, 'pick'), at + 2.5, 0.65); s.put('bass', bass(r * 2, 0.3 * s.beat, 0.6, 'pick'), at + 3.5, 0.6);
    f.forEach((v, k) => { s.put('keys', epiano(v, 1.6 * s.beat, 0.55), at, 0.32, 0.1, k * 0.012); s.put('keys', epiano(v, 0.5 * s.beat, 0.4), at + 2.25, 0.28, 0.1); s.put('keys', epiano(v, 0.8 * s.beat, 0.45), at + 3, 0.28, 0.1); });
    [0, 1, 2, 3, 2, 1, 3, 2].forEach((k, i) => { s.put('guitar', pluck(f[k] * 2, 0.9, { seed: b * 9 + i, ring: 1.1, bright: 0.6, body: 'guitar' }), at + i / 2 + 0.25, 0.26, -0.45, s.human(7)); }); f.slice(1).forEach((v) => { s.wide('pad', (q) => pad(v * 2, 3.9 * s.beat, { seed: q, cutoff: 1500, rise: 0.6, fall: 0.9 }), at, 0.09); });
  }
  const L = (f: number, d: number): Mono => flute(f, d, 0.8, Math.floor(s.r() * 1e9));
  s.tune('lead', 16, 'r:1 B4:.5 D5:.5 F#5:1.5 E5:.5 | G5:1 F#5:.5 E5:.5 C#5:2 | r:.5 A4:.5 C#5:.5 E5:1 F#5:.5 A5:1 | F#5:3 r:1', L, 0.42, 0.12);
  s.tune('lead', 32, 'r:.5 F#5:.5 G5:.5 A5:.5 B5:2 | A5:1 G5:.5 E5:.5 C#5:2 | r:.5 E5:.5 F#5:.5 A5:.5 C#6:1.5 B5:.5 | A5:2.5 r:1.5 | G5:1 F#5:.5 E5:.5 B4:1 E5:1 | F#5:1.5 E5:.5 C#5:1 A#4:1 | D5:1 C#5:.5 B4:.5 F#5:2 | D#5:3 r:1', L, 0.42, 0.12);
  s.tune('lead', 64, 'B5:1.5 A5:.5 G5:1 F#5:1 | E5:1 G5:1 C#6:2 | C#6:.5 B5:.5 A5:1 F#5:1 E5:1 | D5:3 r:1', L, 0.42, 0.12);
  s.drums('drums', 0, 20, 'X..x ..x. ..X. ....', (v) => kick(v, 49, s.r), 0.82); s.drums('drums', 0, 20, '.... X..o .o.. X...', (v) => snare(v, s.r, 1.1), 0.42); s.drums('drums', 0, 20, 'x.ox x.o. x.ox x.oo', (v) => hat(v, s.r), 0.24, 0.3); s.drums('drums', 0, 20, '..o. ..o. ..o. ..o.', (v) => shaker(v, s.r), 0.2, -0.3);
  tremolo(s.bus('keys'), 1.7, 0.24);
  return s.finish({ bass: { g: 0.86 }, keys: { g: 0.86, send: 0.22 }, guitar: { g: 0.72, send: 0.25 }, pad: { g: 0.75, send: 0.3 }, lead: { g: 0.86, send: 0.4 }, drums: { g: 0.88, send: 0.1 } }, { time: 1.7, damp: 0.45, pre: 0.022 }, { glue: 1.7, bright: 6.5, low: -3 });
}
/** Station two, "막차 라디오": oom-pah disco. 140 beats a minute, 32 bars. */
export function lastBus(): Stereo {
  const s = new Score(140, 128, { seed: 61 }), kicks: number[] = [];
  const prog = ['A2 A3 C4 E4', 'A2 A3 C4 E4', 'D2 A3 D4 F4', 'A2 A3 C4 E4', 'F2 A3 C4 F4', 'G2 B3 D4 G4', 'E2 G#3 B3 E4', 'A2 A3 C4 E4', 'D2 A3 D4 F4', 'G2 B3 D4 F4', 'C2 G3 C4 E4', 'F2 A3 C4 F4', 'D2 A3 D4 F4', 'B1 A3 D4 F4', 'E2 G#3 B3 D4', 'E2 G#3 D4 E4'];
  for (let b = 0; b < 32; b++) {
    const at = b * 4, [r, ...f] = N(prog[b % 16]);
    for (let k = 0; k < 4; k++) { s.put('bass', bass(k % 2 ? r * 1.498 : r, 0.42 * s.beat, 0.9, 'pick'), at + k, 0.75); f.forEach((v) => { s.put('chop', reed(v, 0.16 * s.beat, 0.6), at + k + 0.5, 0.2, -0.3); s.put('chop', pluck(v * 2, 0.22, { seed: b * 8 + k, ring: 0.5, bright: 0.7, body: 'guitar' }), at + k + 0.5, 0.26, 0.4); }); kicks.push(at + k); }
    if (b >= 16) f.forEach((v) => { s.wide('strings', (q) => bow(v * 2, 3.6 * s.beat, 0.5, q), at, 0.13); });
    if (b % 4 === 3) [0, 0.25, 0.5, 0.75].forEach((o, k) => { s.put('bells', bell(f[k % 3] * 4, 0.5, 0.5), at + 3 + o, 0.22, 0.45); });
  }
  const L = (f: number, d: number, p: number): Mono => reed(f, d, 0.85, p);
  s.tune('lead', 0, 'E5:1.5 D5:.5 C5:1 A4:1 | C5:.5 D5:.5 E5:2 r:1 | F5:1.5 E5:.5 D5:1 A4:1 | C5:3 r:1 | A5:1.5 G5:.5 F5:1 C5:1 | D5:.5 E5:.5 G5:2 r:1 | B4:1 E5:1 G#4:1 B4:1 | A4:3 r:1', L, 0.4, 0.05);
  s.tune('lead', 32, 'F5:1 A5:1.5 F5:.5 D5:1 | G5:1.5 F5:.5 D5:1 B4:1 | E5:1 G5:1.5 E5:.5 C5:1 | F5:1.5 E5:.5 C5:1 A4:1 | D5:1 F5:.5 E5:.5 D5:1 C5:1 | B4:1 D5:1 F5:2 | E5:1.5 D5:.5 B4:1 G#4:1 | E5:3 r:1', L, 0.4, 0.05);
  s.tune('lead', 64, 'E5:1.5 D5:.5 C5:1 A4:1 | C5:.5 E5:.5 A5:2 r:1 | F5:1.5 E5:.5 D5:.5 F5:.5 A5:1 | E5:3 r:1 | C6:1.5 A5:.5 F5:1 A5:1 | B5:.5 A5:.5 G5:2 r:1 | G#5:1 E5:1 B4:1 D5:1 | C5:1 A4:2 r:1', L, 0.4, 0.05);
  s.tune('lead', 96, 'A5:1 F5:.5 A5:.5 D6:1.5 C6:.5 | B5:1.5 G5:.5 D5:1 G5:1 | G5:1 E5:.5 G5:.5 C6:2 | A5:1.5 F5:.5 C5:2 | F5:.5 E5:.5 D5:1 A4:1 D5:1 | F5:1 D5:1 B4:2 | E5:1 G#5:1 B5:1.5 A5:.5 | G#5:2 E5:1 r:1', L, 0.4, 0.05);
  s.drums('drums', 0, 32, 'X... X... X... X...', (v) => kick(v, 51, s.r), 0.85); s.drums('drums', 0, 32, '.... X... .... X...|.... X... .... X.xx', (v) => snare(v, s.r, 1.2), 0.38); s.drums('drums', 0, 32, '..X. ..X. ..X. ..X.', (v) => hat(v, s.r, true), 0.17, 0.2); s.drums('drums', 0, 32, 'xoxx xoxx xoxx xoxx', (v) => hat(v, s.r), 0.16, 0.35);
  for (const b of [0, 32, 64, 96]) { s.put('drums', crash(0.8, s.r), b, 0.38, -0.3); if (b) for (let i = 0; i < 6; i++) s.put('drums', janggu(i % 2 ? 'high' : 'low', 0.7, s.r), b - 1.5 + i / 4, 0.45, i % 2 ? 0.3 : -0.3); }
  pump(s.bus('strings'), s, kicks, 0.45, 0.2);
  return s.finish({ bass: { g: 0.85 }, chop: { g: 0.72, send: 0.15 }, strings: { g: 0.85, send: 0.3 }, bells: { g: 0.5, send: 0.4 }, lead: { g: 0.78, send: 0.38 }, drums: { g: 0.92, send: 0.08 } }, { time: 1.6, damp: 0.35, pre: 0.045 }, { glue: 2.1, bright: 6, low: -6 });
}
/** Station two, second song: the bill at the corner bar. 126 beats a minute, 24 bars. */
export function tab(): Stereo {
  const s = new Score(126, 96, { seed: 62, swing: 0.1 }), prog = ['E2 G3 B3 E4', 'E2 G3 B3 D4', 'A2 A3 C4 E4', 'B1 F#3 A3 D#4', 'C2 G3 C4 E4', 'D2 F#3 A3 D4', 'B1 F#3 B3 D#4', 'E2 G3 B3 E4'], kicks: number[] = [];
  for (let b = 0; b < 24; b++) {
    const at = b * 4, [r, ...f] = N(prog[b % 8]); [1, 2, 1, 2, 1.498, 2.996, 1, 2].forEach((m, i) => { s.put('bass', bass(r * m, 0.36 * s.beat, i % 2 ? 0.65 : 0.9, 'pick'), at + i / 2, 0.66); });
    for (const o of [0.5, 1.5, 2.25, 3.5]) f.forEach((v, k) => { s.put('guitar', pluck(v * 2, 0.2, { seed: b * 40 + k, ring: 0.5, bright: 0.75, pick: 0.1, body: 'none' }), at + o, 0.34, -0.45, k * 0.004); });
    f.forEach((v, k) => { s.wide('strings', (q) => bow(v * 2, (b % 2 ? 1.8 : 3.6) * s.beat, 0.55, q), at, 0.13); if (b % 4 === 3) s.put('brass', brass(v * 2, 0.4 * s.beat, 0.9, k), at + 3, 0.2, 0.3); }); for (let k = 0; k < 4; k++) kicks.push(at + k);
  }
  const Z = (f: number, d: number): Mono => pluck(f, Math.max(0.7, d * 1.3), { seed: Math.floor(s.r() * 1e9), ring: 1.7, bright: 0.72, body: 'zither', bend: (t) => 1 - 0.03 * Math.exp(-t / 0.04) + 0.013 * Math.sin(TAU * 5.8 * t) * clamp(t * 4, 0, 1) }), L = (f: number, d: number, p: number): Mono => reed(f, d, 0.8, p);
  const a = 'B4:1 E5:1 G5:1.5 F#5:.5 | E5:.5 D5:.5 B4:1.5 D5:.5 E5:1 | A5:1.5 G5:.5 E5:1 C5:1 | B4:2 D#5:1 F#5:1 | G5:1 E5:.5 G5:.5 C6:1.5 B5:.5 | A5:1 F#5:.5 A5:.5 D5:2 | F#5:1 A5:1 B5:1 D#5:1 | E5:3 r:1';
  s.tune('zither', 0, a, Z, 0.8, 0.1); s.tune('lead', 32, 'E5:.5 G5:.5 B5:1.5 A5:.5 G5:1 | B5:1 A5:.5 G5:.5 E5:2 | C6:1.5 A5:.5 E5:1 A5:1 | B5:1 F#5:1 D#5:2 | E5:.5 G5:.5 C6:1.5 D6:.5 C6:1 | A5:1.5 F#5:.5 D5:2 | D#5:1 F#5:.5 A5:.5 B5:1 F#5:1 | G5:1 E5:2 r:1', L, 0.38, 0.05); s.tune('lead', 64, a, L, 0.36, 0.05); s.tune('zither', 64, a, Z, 0.55, -0.15);
  s.drums('drums', 0, 24, 'X... X... X... X...', (v) => kick(v, 50, s.r), 0.85); s.drums('drums', 0, 24, '.... X... .... X...', (v) => clap(v, s.r), 0.4); s.drums('drums', 0, 24, 'o.X. o.X. o.X. o.Xo', (v, i) => hat(v, s.r, i % 4 === 2), 0.17, 0.25); s.drums('drums', 0, 24, 'x..x ..x. x..x .x.x', (v) => janggu('high', v, s.r), 0.24, 0.4);
  for (const b of [0, 32, 64]) s.put('drums', crash(0.75, s.r), b, 0.36, -0.3); pump(s.bus('strings'), s, kicks, 0.5, 0.22);
  return s.finish({ bass: { g: 0.86 }, guitar: { g: 0.7, send: 0.12 }, strings: { g: 0.85, send: 0.3 }, brass: { g: 0.8, send: 0.25 }, zither: { g: 0.82, send: 0.3 }, lead: { g: 0.78, send: 0.35 }, drums: { g: 0.92, send: 0.08 } }, { time: 1.4, damp: 0.38, pre: 0.03 }, { glue: 2, bright: 5, low: -5 });
}

// ---- short pieces
export function victory(gold: boolean): Stereo {
  const s = new Score(gold ? 126 : 118, gold ? 14 : 10, { seed: gold ? 71 : 72, loop: false, tail: 2.6 }), line = gold ? 'D4:.333 F#4:.333 A4:.333 D5:1 r:.333 A4:.333 D5:.333 F#5:1 E5:.5 F#5:.5 A5:3' : 'A4:.5 D5:.5 F#5:1 E5:.5 D5:.5 A5:3';
  for (const [m, g, p] of [[1, 0.5, 0], [0.5, 0.36, -0.3], [1.26, 0.2, 0.35]] as const) s.tune('brass', 0, line, (f, d) => brass(f * (m === 1.26 ? 0.749 : m), d, 0.95, Math.floor(s.r() * 1e9)), g, p);
  const end = gold ? 5 : 4; ['D3 A3 D4 F#4 A4 D5'].forEach((c) => { N(c).forEach((f, k) => { s.put('zither', pluck(f, 3, { seed: k, ring: 3, bright: 0.65, body: 'zither' }), end, 0.45, k / 3 - 0.8, k * 0.035); s.wide('pad', (q) => pad(f, 3 * s.beat, { seed: q, cutoff: 2600, rise: 0.05, fall: 1.4 }), end, 0.14); }); });
  s.put('drums', kick(1, 48, s.r), end, 0.9); s.put('drums', crash(1, s.r, 2.4), end, 0.6); s.put('drums', jing(0.8, s.r), end, 0.55); for (let i = 0; i < 9; i++) s.put('drums', janggu(i % 3 === 0 ? 'low' : 'high', 0.5 + i * 0.05, s.r), end - 1.5 + i / 6, 0.5, i % 2 ? 0.3 : -0.3);
  if (gold) [0, 1, 2, 3, 4, 5, 6, 7].forEach((k) => { s.put('bells', bell(N('D5 F#5 A5 D6')[k % 4] * (k > 3 ? 2 : 1), 1.2, 0.5), end + k / 4, 0.3, k % 2 ? 0.5 : -0.5); });
  return s.finish({ brass: { g: 0.95, send: 0.3 }, zither: { g: 0.8, send: 0.35 }, pad: { g: 0.7, send: 0.3 }, drums: { g: 0.85, send: 0.2 }, ...(gold ? { bells: { g: 0.6, send: 0.5 } } : {}) }, { time: 2, damp: 0.38 }, { glue: 1.5, bright: 1 });
}
export function failure(): Stereo {
  const s = new Score(88, 6, { seed: 73, loop: false, tail: 2.2 }); s.tune('reed', 0, 'E4:.75 D#4:.75 D4:.75 C#4:2.25', (f, d, p) => brass(f, d, 0.55, Math.floor(p)), 0.5); s.tune('low', 0, 'A2:.75 G#2:.75 G2:.75 F#2:2.25', (f, d) => bass(f, d, 0.8), 0.6);
  s.put('drums', janggu('low', 0.9, s.r), 2.25, 0.8); s.put('drums', jing(0.5, s.r), 2.25, 0.5); return s.finish({ reed: { g: 0.8, send: 0.35 }, low: { g: 0.8 }, drums: { g: 0.8, send: 0.3 } }, { time: 1.6, damp: 0.5 }, { glue: 1.2 });
}
/** Station call signs. */
export function ident(station: 1 | 2): Stereo {
  const s = new Score(120, 5, { seed: 80 + station, loop: false, tail: 1.4 });
  if (station === 1) { s.tune('a', 0, 'Bb4:.5 Eb5:.5 G5:.5 C6:2', (f, d) => epiano(f, d, 0.8), 0.6); s.tune('a', 0, 'Bb3:.5 G4:.5 Bb4:.5 Eb5:2', (f, d) => epiano(f, d, 0.6), 0.45); N('Ab3 C4 Eb4 G4').forEach((f) => { s.wide('a', (q) => pad(f, 1.2, { seed: q, cutoff: 1800, rise: 0.1 }), 1.5, 0.16); }); }
  else { s.tune('a', 0, 'E5:.25 E5:.25 A5:.5 E5:.25 C5:.25 A4:1.5', (f, d, p) => reed(f, d, 0.8, p), 0.5); for (let i = 0; i < 4; i++) s.put('a', janggu(i % 2 ? 'high' : 'low', 0.8, s.r), i / 2, 0.6); s.put('a', bell(880 * 2, 1.4, 0.5), 1.5, 0.4); }
  const hiss = shape(noise(seconds(0.35), s.r), (_, t) => attack(t, 0.02) * decay(t, 0.4)); s.put('a', hiss, 0, 0.12); return s.finish({ a: { g: 0.9, send: 0.3 } }, { time: 1.3, damp: 0.4 }, { glue: 1.3 });
}
