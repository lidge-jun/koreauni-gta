import { render, string } from './synth.ts';

/**
 * Songs of the station that opens after the busking mission, played by a three-piece band when they are first needed: guitar, bass and a
 * wooden box, with a melodica on top. Rendering happens in an OfflineAudioContext, away from the game's own thread.
 */
interface Song { bpm: number; swing: number; /** One chord per bar: root of the bass as a MIDI note, then the guitar notes. */ bars: readonly (readonly number[])[]; /** Melody in eighths: MIDI note, 0 holds, -1 rests. */ tune: readonly number[]; claps: number }
const G = [43, 55, 59, 62, 67], EM = [40, 55, 59, 64, 67], C = [48, 55, 60, 64, 67], D = [50, 54, 57, 62, 66], BM = [47, 54, 59, 62, 66], AM = [45, 57, 60, 64, 69], /** The band plays this one wrong, every time. */ OOPS = [44, 56, 60, 63, 68];
const DM = [50, 57, 62, 65, 69], GM = [43, 58, 62, 67, 70], A7 = [45, 55, 61, 64, 67], BB = [46, 58, 62, 65, 70], F = [41, 57, 60, 65, 69];
const _ = 0, R = -1;
export const SONGS: Readonly<Record<string, Song>> = {
  radio_3a: { bpm: 98, swing: 0.04, claps: 12, bars: [G, EM, C, D, G, EM, OOPS, D, C, D, BM, EM, AM, D, G, D], tune: [
    R, R, R, R, R, R, 74, 76, 79, _, 76, _, 74, _, 71, _, 72, _, _, 74, 76, _, 72, _, 74, _, _, _, R, R, 74, 76, 79, _, 78, 79, 81, _, 79, _, 76, _, _, 74, 76, _, _, R, 75, _, 75, _, 74, _, _, R, 74, _, 72, 71, 69, _, 66, _,
    76, _, 76, 77, 79, _, 76, _, 78, _, 76, 74, 76, _, _, R, 74, _, 73, 74, 78, _, 74, _, 76, _, _, _, R, R, 71, 74, 72, _, 71, 72, 76, _, 72, _, 74, _, 72, _, 69, _, 66, _, 67, _, _, _, _, _, R, R, R, R, R, R, R, R, R, R] },
  radio_3b: { bpm: 122, swing: 0.16, claps: 8, bars: [DM, DM, GM, DM, BB, F, GM, A7, DM, DM, GM, DM, BB, A7, DM, A7, GM, DM, BB, A7], tune: [
    R, R, 74, _, 77, _, 76, 74, 69, _, _, _, R, R, 69, 72, 70, _, 74, _, 79, _, 77, 76, 77, _, 74, _, R, R, R, R, 77, _, 77, 79, 81, _, 77, _, 76, _, 77, _, 72, _, 69, _, 70, _, 74, _, 79, _, 82, _, 81, _, 79, 77, 76, _, 73, _,
    74, _, 74, _, 77, _, 76, 74, 81, _, _, _, R, R, 81, 84, 82, _, 81, _, 79, _, 77, 76, 77, _, 74, _, R, R, R, R, 77, _, 77, 79, 81, _, 77, _, 76, _, 79, _, 76, _, 73, _, 74, _, _, _, _, _, R, R, R, R, R, R, R, R, R, R,
    82, _, 82, 81, 79, _, 74, _, 81, _, 77, _, 74, _, _, _, 77, _, 74, _, 70, _, 74, _, 73, _, 76, _, 79, _, 81, _] },
  ident_3: { bpm: 112, swing: 0.1, claps: 2, bars: [G, D, G], tune: [67, 71, 74, _, 79, _, R, R, 78, _, 76, 74, 78, _, 81, _, 79, _, _, _, _, R, R, R] },
};
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
export const lengthOf = (s: Song): number => s.bars.length * 240 / s.bpm;

export async function play(id: string, sr: number): Promise<AudioBuffer> {
  const song = SONGS[id]; if (!song) throw new Error(`no song called ${id}`); const beat = 60 / song.bpm, tail = 1.4, c = new OfflineAudioContext(2, Math.ceil((lengthOf(song) + tail) * sr), sr), out = c.createGain(), room = c.createConvolver(), wet = c.createGain(); out.gain.value = 0.85; out.connect(c.destination); wet.gain.value = 0.16; wet.connect(room).connect(out);
  let a = 77; const rng = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const wall = c.createBuffer(2, Math.round(sr * 0.8), sr); for (let k = 0; k < 2; k++) { const d = wall.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] = (rng() * 2 - 1) * Math.exp(-i / sr / 0.16) * Math.min(1, i / 200); } room.buffer = wall;
  const mono = (d: Float32Array<ArrayBuffer>): AudioBuffer => { const b = c.createBuffer(1, d.length, sr); b.copyToChannel(d, 0); return b; }, side = (pan: number, gain: number): GainNode => { const g = c.createGain(), p = c.createStereoPanner(); g.gain.value = gain; p.pan.value = pan; g.connect(p); p.connect(out); p.connect(wet); return g; };
  const guitar = side(-0.32, 0.5), bass = side(0.06, 0.95), box = side(0.12, 0.8), lead = side(0.3, 0.32), hands = side(-0.05, 0.4);
  // A few strings are enough; the notes between them are the same strings played faster.
  const roots = [52, 57, 62, 67].map((m) => ({ m, b: mono(string(hz(m), 1.8, 0.22, sr, m)) })), deep = [40, 46].map((m) => ({ m, b: mono(string(hz(m), 1.3, 0.75, sr, m)) })), knock = mono(render('thump', sr)), slap = mono(render('ui_press', sr));
  const hit = (b: AudioBuffer, to: AudioNode, t: number, g: number, rate = 1, stop = 0): void => { const n = c.createBufferSource(), v = c.createGain(); n.buffer = b; n.playbackRate.value = rate; v.gain.setValueAtTime(g, Math.max(0, t)); if (stop) v.gain.setTargetAtTime(0, t + stop, 0.03); n.connect(v).connect(to); n.start(Math.max(0, t)); };
  const note = (set: { m: number; b: AudioBuffer }[], midi: number, to: AudioNode, t: number, g: number, stop = 0): void => { const s = set.reduce((p, q) => (Math.abs(q.m - midi) < Math.abs(p.m - midi) ? q : p)); hit(s.b, to, t, g, 2 ** ((midi - s.m) / 12), stop); };
  const at = (bar: number, eighth: number): number => (bar * 4 + eighth / 2 + (eighth % 2 ? song.swing / 2 : 0)) * beat, loose = (): number => (rng() - 0.5) * 0.012;
  const reed = c.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.42, 0.5, 0.18, 0.22, 0.08, 0.09]));
  song.bars.forEach(([root, ...chord], bar) => {
    const last = bar === song.bars.length - 1; for (const [e, g, up] of last && id === 'ident_3' ? [[0, 1, 0]] as const : [[0, 1, 0], [2, 0.62, 0], [3, 0.5, 1], [5, 0.55, 1], [6, 0.75, 0], [7, 0.45, 1]] as const) { const t = at(bar, e) + loose(), order = up ? [...chord].reverse() : chord; order.forEach((m, i) => { note(roots, m, guitar, t + i * 0.011, g * (0.42 + rng() * 0.1), e === 2 || e === 6 ? 0.16 : 0); }); }
    for (const [e, up, g] of [[0, 0, 1], [3, 0, 0.6], [4, 7, 0.85], [7, last ? 0 : 2, 0.5]] as const) note(deep, root - (root > 47 ? 12 : 0) + up, bass, at(bar, e) + loose(), g * 0.8, 0.3);
    if (bar > 0 || id === 'ident_3') { for (const [e, g] of [[0, 1], [3, 0.55], [4, 0.8]] as const) hit(knock, box, at(bar, e) + loose(), g * 0.75, 0.82); for (const e of [2, 6]) hit(slap, box, at(bar, e) + loose(), 0.6, 0.9 + rng() * 0.1); for (const e of [1, 3, 5, 7]) hit(slap, box, at(bar, e) + loose(), 0.12 + rng() * 0.07, 1.6); }
    if (bar >= song.claps) for (const e of [2, 6]) for (let i = 0; i < 4; i++) hit(slap, hands, at(bar, e) + rng() * 0.028, 0.28, 1.9 + rng() * 0.7);
  });
  for (let i = 0; i < song.tune.length; i++) {
    const m = song.tune[i]; if (m <= 0) continue; let n = 1; while (song.tune[i + n] === _) n++; const t = at(i >> 3, i % 8), end = at((i + n) >> 3, (i + n) % 8) - 0.02, o = c.createOscillator(), v = c.createGain(), f = c.createBiquadFilter(), wob = c.createOscillator(), deepness = c.createGain();
    o.setPeriodicWave(reed); o.frequency.value = hz(m); f.type = 'lowpass'; f.frequency.value = 2600; wob.frequency.value = 5.2; deepness.gain.setValueAtTime(0, t); deepness.gain.linearRampToValueAtTime(end - t > 0.5 ? 5 : 0, t + 0.5); wob.connect(deepness).connect(o.detune);
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(0.62, t + 0.03); v.gain.setTargetAtTime(0.45, t + 0.05, 0.15); v.gain.setTargetAtTime(0, end, 0.022); o.connect(f).connect(v).connect(lead); o.start(t); wob.start(t); o.stop(end + 0.2); wob.stop(end + 0.2);
  }
  return c.startRendering();
}
