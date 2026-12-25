/** The grand piano in the lounge of Hana Square. Three short pieces of our own; notes are played by an OfflineAudioContext, away from the game's own thread. */
import type { Vec3 } from '../contracts/math.ts';
import type { Stage } from './voices.ts';

export interface Piece { readonly title: string; readonly bpm: number; /** eighths in a bar */ readonly eighths: 6 | 8; readonly swing: number; /** Chord of each bar as MIDI notes, the bass first. */ readonly bars: readonly (readonly number[])[]; /** Which note of the chord the left hand plays on each eighth, -1 rests. */ readonly left: readonly number[]; /** Melody in eighths: MIDI note, 0 holds, -1 rests. */ readonly tune: readonly number[] }
const _ = 0, R = -1;
export const PIECES: Readonly<Record<string, Piece>> = {
  piano_ginkgo: { title: '은행잎 지는 길', bpm: 96, eighths: 8, swing: 0, left: [0, 1, 2, 3, 2, 1, 2, 1], bars: [[41, 53, 57, 64], [43, 55, 59, 65], [40, 52, 59, 62], [45, 52, 57, 60], [38, 50, 57, 60], [36, 48, 55, 64]], tune: [76, _, 74, 72, _, 69, 72, _, 74, _, _, 71, 74, _, 79, _, 76, _, 74, 71, _, _, 67, _, 72, _, 71, 72, 76, _, _, _, 77, _, 76, 74, _, 72, 69, 71, 72, _, _, _, _, _, _, _] },
  piano_waltz: { title: '종강 왈츠', bpm: 168, eighths: 6, swing: 0, left: [0, R, 2, 3, 2, 3], bars: [[43, 55, 59, 62], [42, 54, 57, 62], [40, 52, 55, 59], [47, 54, 59, 62], [48, 55, 60, 64], [43, 55, 59, 62], [38, 54, 57, 60], [43, 55, 59, 62]], tune: [74, _, _, _, 79, _, 78, _, _, 76, 74, _, 71, _, _, _, 76, _, 74, _, _, 71, 66, _, 67, _, 72, _, 76, _, 74, _, _, 71, 67, _, 69, _, 74, _, 72, 69, 67, _, _, _, _, _] },
  piano_deadline: { title: '마감 전날 블루스', bpm: 132, eighths: 8, swing: 0.32, left: [0, 1, 2, 1, 3, 1, 2, 1], bars: [[36, 48, 52, 58], [41, 53, 57, 63], [36, 48, 52, 58], [43, 55, 59, 65], [41, 53, 57, 63], [36, 48, 52, 58]], tune: [72, 75, 76, _, 79, _, 76, 72, 75, _, 72, 69, 72, _, R, 67, 70, _, 72, 75, 76, 72, 70, 67, 71, _, 74, _, 77, 76, 74, _, 75, 72, 69, _, 72, 75, 72, 69, 72, _, 67, _, 72, _, _, _] },
};
export const PIECE_IDS = Object.keys(PIECES);
/** Seconds without the last echo. */
export const lengthOf = (p: Piece): number => p.bars.length * p.eighths * 30 / p.bpm;
export interface Note { midi: number; /** seconds */ at: number; for: number; /** 0..1 */ hard: number }
/** Both hands as a list of notes. */
export function notesOf(p: Piece): Note[] {
  const out: Note[] = [], beat = 60 / p.bpm, at = (e: number): number => (e / 2 + (e % 2 ? p.swing / 2 : 0)) * beat, last = p.bars.length - 1;
  p.bars.forEach((chord, bar) => { const e0 = bar * p.eighths; if (bar === last) { chord.forEach((midi, i) => { out.push({ midi, at: at(e0) + i * 0.035, for: p.eighths / 2 * beat, hard: 0.5 }); }); return; } p.left.forEach((k, e) => { if (k >= 0) out.push({ midi: chord[k], at: at(e0 + e), for: (e === 0 ? p.eighths / 2 : 1.6) * beat, hard: e === 0 ? 0.55 : 0.34 }); }); });
  p.tune.forEach((midi, i) => { if (midi <= 0) return; let n = 1; while (p.tune[i + n] === _) n++; out.push({ midi, at: at(i), for: at(i + n) - at(i) + 0.12, hard: 0.72 + (i % p.eighths === 0 ? 0.14 : 0) }); }); return out.sort((a, b) => a.at - b.at);
}
const TAIL = 2.6;
export async function playPiece(id: string, sr: number): Promise<AudioBuffer> {
  const p = PIECES[id]; if (!p) throw new Error('no piece called ' + id); const c = new OfflineAudioContext(2, Math.ceil((lengthOf(p) + TAIL) * sr), sr), out = c.createGain(); out.gain.value = 0.5; out.connect(c.destination);
  // Strings are struck near one end: every eighth partial is missing, and the bass is rich while the treble is nearly pure.
  const wave = (rich: number): PeriodicWave => { const im = new Float32Array(24); for (let k = 1; k < 24; k++) im[k] = Math.abs(Math.sin(Math.PI * k / 8)) * Math.exp(-(k - 1) / rich) / k ** 0.35; return c.createPeriodicWave(new Float32Array(24), im); }, waves = [wave(4.6), wave(2.6), wave(1.3)];
  const knock = c.createBuffer(1, Math.round(sr * 0.05), sr), d = knock.getChannelData(0); let a = 91; for (let i = 0; i < d.length; i++) { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; d[i] = (a / 2147483648 - 1) * Math.exp(-i / sr / 0.008); }
  for (const n of notesOf(p)) {
    const hz = 440 * 2 ** ((n.midi - 69) / 12), t = n.at + 0.02, end = t + n.for, ring = Math.min(2.4, 1.5 * (262 / hz) ** 0.55), v = c.createGain(), f = c.createBiquadFilter(), side = c.createStereoPanner(), w = waves[n.midi < 52 ? 0 : n.midi < 70 ? 1 : 2]; side.pan.value = Math.max(-0.6, Math.min(0.6, (n.midi - 62) / 34));
    f.type = 'lowpass'; f.frequency.setValueAtTime(Math.min(11000, hz * (3.5 + 9 * n.hard)), t); f.frequency.setTargetAtTime(hz * 2.4, t + 0.02, 0.35); f.Q.value = 0.3; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(n.hard * 0.34, t + 0.004); v.gain.setTargetAtTime(n.hard * 0.13, t + 0.006, 0.14); v.gain.setTargetAtTime(0, t + 0.3, ring); v.gain.setTargetAtTime(0, end, 0.16);
    for (const cents of [-1.6, 1.3]) { const o = c.createOscillator(); o.setPeriodicWave(w); o.frequency.value = hz; o.detune.value = cents; o.connect(f); o.start(t); o.stop(end + 1.2); }
    const k = c.createBufferSource(), kg = c.createGain(), kf = c.createBiquadFilter(); k.buffer = knock; kf.type = 'bandpass'; kf.frequency.value = Math.min(2400, 500 + hz); kg.gain.value = n.hard * 0.05; k.connect(kf).connect(kg).connect(side); k.start(t); f.connect(v).connect(side).connect(out);
  }
  return c.startRendering();
}

/** Metres from the keys within which the player still plays. */
export const KEYS_REACH = 3;
/** One performance at a time. It fades when the player walks away. */
export class Piano {
  readonly #o: Stage; #node: AudioBufferSourceNode | null = null; #gain: GainNode | null = null; #at: Vec3 | null = null; #turn = 0;
  constructor(o: Stage) { this.#o = o; }
  get playing(): boolean { return this.#node !== null; }
  prepare(): void { for (const id of PIECE_IDS) this.#o.lib.get(id, this.#o.fail); }
  play(n: number, at: Vec3): void {
    this.stop(0.15); const id = PIECE_IDS[((n % PIECE_IDS.length) + PIECE_IDS.length) % PIECE_IDS.length], { mix, lib, fail } = this.#o, turn = ++this.#turn; this.#at = { ...at };
    lib.load(id).then((b) => { if (turn !== this.#turn) return; const c = mix.ctx, node = c.createBufferSource(), gain = c.createGain(); node.buffer = b; gain.gain.value = 0.9; node.connect(gain).connect(mix.out('effects', false)); node.onended = () => { gain.disconnect(); if (this.#node === node) { this.#node = null; this.#gain = null; } }; node.start(c.currentTime + 0.25); this.#node = node; this.#gain = gain; }, fail);
  }
  update(p: Vec3): void { const a = this.#at; if (a && Math.hypot(p.x - a.x, p.z - a.z) > KEYS_REACH) { this.#at = null; this.stop(0.5); } }
  stop(seconds: number): void { this.#turn++; if (!this.#node || !this.#gain) return; const t = this.#o.mix.ctx.currentTime; this.#gain.gain.cancelScheduledValues(t); this.#gain.gain.setTargetAtTime(0, t, seconds / 3); this.#node.stop(t + seconds * 1.5); this.#node = null; this.#gain = null; }
  dispose(): void { this.stop(0.05); }
}

