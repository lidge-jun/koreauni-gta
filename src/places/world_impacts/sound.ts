/** Sounds of wood, metal, plastic and water, made from formulas like those in src/audio/synth.ts. The sound module has no port for other modules, so they play through a small output of their own that follows the same volume settings. */
import type { Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';

const TAU = Math.PI * 2;
const noise = (seed: number): (() => number) => { let a = seed >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 2147483648 - 1; }; };
const fall = (t: number, s: number): number => (t < 0 ? 0 : Math.exp(-t / s));
const slide = (from: number, to: number, k: number) => (t: number): number => Math.sin(TAU * (to * t + ((from - to) / k) * (1 - Math.exp(-k * t))));
const low = (hz: number, sr: number): ((x: number) => number) => { const a = 1 - Math.exp(-TAU * hz / sr); let y = 0; return (x) => (y += a * (x - y)); };
const band = (sr: number, q: number): ((x: number, hz: number) => number) => { let l = 0, b = 0; return (x, hz) => { const f = 2 * Math.sin(Math.PI * Math.min(0.2, hz / sr)); l += f * b; const h = x - l - q * b; b += f * h; return b; }; };
/** Struck bar: partials that are no multiples of each other. */
const bar = (hz: number, ring: number) => (t: number): number => [1, 2.76, 5.4, 8.93].reduce((y, k, i) => y + Math.sin(TAU * hz * k * t) * fall(t, ring / (1 + i * 0.8)) / (1 + i * 0.7), 0);
interface Recipe { seconds: number; peak: number; loop?: boolean; make(sr: number): (t: number) => number }
export const RECIPES = {
  /** A bumper against a trunk: dull, short, with the hollow note of the stem. */
  wood: { seconds: 0.7, peak: 0.95, make: (sr) => { const n = noise(41), f = low(620, sr), g = band(sr, 0.18), a = slide(150, 62, 26); return (t) => { const x = n(); return a(t) * fall(t, 0.13) * 1.2 + f(x) * fall(t, 0.035) * 2 + g(x, 215) * fall(t, 0.09) * 0.5; }; } },
  /** Hundreds of dry leaves: grains of noise that thin out. */
  leaves: { seconds: 2.4, peak: 0.55, make: (sr) => { const n = noise(42), m = noise(43), f = band(sr, 0.7), grain = low(38, sr); return (t) => { const e = Math.min(1, t / 0.05) * (fall(t, 0.4) + 0.4 * fall(t, 1.1)); return f(n(), 3400 + 900 * Math.sin(t * 9)) * e * Math.min(1, 0.25 + Math.abs(grain(m())) * 12); }; } },
  crack: { seconds: 0.45, peak: 0.8, make: (sr) => { const n = noise(44), f = band(sr, 0.4); return (t) => [0, 0.038, 0.061, 0.13].reduce((y, d, i) => y + fall(t - d, 0.007 + i * 0.003), 0) * f(n(), 1500) * 1.6; } },
  clang: { seconds: 1.5, peak: 0.85, make: (sr) => { const n = noise(45), f = low(3200, sr), a = bar(212, 0.55), b = bar(331, 0.3), c = slide(120, 55, 30); return (t) => a(t) * 0.5 + b(t) * 0.3 + f(n()) * fall(t, 0.012) * 1.4 + c(t) * fall(t, 0.08) * 0.8; } },
  /** A bulb bursts and the wires arc. */
  zap: { seconds: 0.95, peak: 0.8, make: (sr) => { const n = noise(46), m = noise(47), f = band(sr, 0.3), gate = low(60, sr); return (t) => { const x = n(), glass = [3100, 4270, 5630].reduce((y, hz, i) => y + Math.sin(TAU * hz * t) * fall(t - i * 0.02, 0.05), 0) * 0.3, arc = (gate(m()) > 0.02 ? 1 : 0.1) * fall(t, 0.28) * Math.sign(Math.sin(TAU * 120 * t)); return f(x, 4200) * fall(t, 0.02) * 2 + glass + f(x, 2600) * arc * 0.9; }; } },
  /** A brittle strike followed by smaller fragments hitting at different times. */
  shatter: { seconds: 1.15, peak: 0.88, make: (sr) => {
    const n = noise(61), hiss = band(sr, 0.46);
    const delays = [0, 0.013, 0.031, 0.082, 0.15, 0.21, 0.32, 0.39, 0.52, 0.69];
    return (t) => {
      let y = hiss(n(), 3900) * fall(t, 0.025);
      for (let i = 0; i < delays.length; i++) {
        const u = t - delays[i]!; if (u < 0) break;
        const a = TAU * (1260 + i * 913 % 2700) * u;
        y += (Math.sin(a) + 0.52 * Math.sin(1.73 * a)) * fall(u, 0.083 - 0.005 * i) / (1 + 0.25 * i);
      }
      return y;
    };
  } },
  plastic: { seconds: 0.35, peak: 0.75, make: (sr) => { const n = noise(48), f = band(sr, 0.22), a = slide(310, 170, 40); return (t) => a(t) * fall(t, 0.035) * 0.8 + f(n(), 780) * fall(t, 0.03) * 1.1 + f(n(), 1200) * fall(t - 0.09, 0.015) * 0.4; } },
  knock: { seconds: 0.4, peak: 0.8, make: (sr) => { const n = noise(49), f = band(sr, 0.12); return (t) => { const x = n(); return f(x, 520) * (fall(t, 0.02) + 0.6 * fall(t - 0.12, 0.018)) * 1.5; }; } },
  cans: { seconds: 1.1, peak: 0.65, make: () => { const at = [0.02, 0.09, 0.17, 0.21, 0.34, 0.45, 0.58, 0.79], bars = at.map((_, i) => bar(900 + (i * 367) % 700, 0.05)); return (t) => at.reduce((y, d, i) => y + (t < d ? 0 : bars[i]!(t - d) * (1 - i * 0.09)), 0); } },
  splash: { seconds: 1.1, peak: 0.8, make: (sr) => { const n = noise(50), f = low(2600, sr), g = low(300, sr); return (t) => { const x = n(), e = Math.min(1, t / 0.02) * fall(t, 0.28); return f(x) * e + g(x) * e * 1.4; }; } },
  /** A jet under pressure that drums on the road. The end runs into the beginning. */
  jet: { seconds: 2, peak: 0.6, loop: true, make: (sr) => { const n = noise(51), m = noise(52), f = low(5200, sr), g = low(420, sr), drops = low(24, sr); return (t) => { const x = n(); return f(x) * 0.55 + g(x) * 0.9 + f(x) * Math.abs(drops(m())) * 5 + Math.sin(TAU * 64 * t) * 0.02; }; } },
} as const satisfies Record<string, Recipe>;
export type SoundName = keyof typeof RECIPES;
/** The samples of one sound, levelled to its peak. Loops are blended over their seam. */
export function synthesize(name: SoundName, sr: number): Float32Array<ArrayBuffer> {
  const r: Recipe = RECIPES[name], blend = r.loop ? Math.round(sr * 0.25) : 0, n = Math.round(r.seconds * sr), raw = new Float32Array(n + blend), f = r.make(sr); let last = 0, y = 0; const keep = Math.exp(-TAU * 18 / sr);
  for (let i = 0; i < raw.length; i++) { const x = f(i / sr); y = keep * (y + x - last); last = x; raw[i] = y; }
  const out = raw.slice(0, n); if (blend) for (let i = 0; i < blend; i++) { const k = i / blend; out[i] = raw[i]! * Math.sqrt(k) + raw[n + i]! * Math.sqrt(1 - k); } else { const tail = Math.round(sr * 0.03); for (let i = 0; i < n; i++) out[i] = out[i]! * Math.min(1, i / (sr * 0.001)) * Math.min(1, (n - 1 - i) / tail); }
  let top = 0; for (const v of out) top = Math.max(top, Math.abs(v)); for (let i = 0; i < n; i++) out[i] = out[i]! * r.peak / top; return out;
}

const VOICES = 12, PAUSE_S = 0.05;
export interface WaterVoice { stop(): void; level(k: number): void }
export class Sounds {
  /** sounds asked for so far, by name: what tests and reviews look at */ readonly asked: Record<SoundName, number> = Object.fromEntries(Object.keys(RECIPES).map((k) => [k, 0])) as Record<SoundName, number>;
  private readonly s: Services; private ctx: AudioContext | null = null; private out: GainNode | null = null; private readonly made = new Map<SoundName, AudioBuffer>(); private live = 0; private readonly last = new Map<SoundName, number>(); private volume = -1; private readonly wake = (): void => { this.start(); }; private readonly hide = (): void => { if (this.ctx) void (document.hidden ? this.ctx.suspend() : this.ctx.resume()); };
  constructor(s: Services) { this.s = s; if (typeof document === 'undefined' || typeof AudioContext === 'undefined') return; for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, this.wake, true); document.addEventListener('visibilitychange', this.hide); }
  /** Browsers allow sound only after the first click or key. The sounds are made one after the other, so no frame waits for all of them. */
  private start(): void {
    if (this.ctx) return; const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' }), hold = ctx.createDynamicsCompressor(), out = this.out = ctx.createGain(); hold.threshold.value = -14; hold.ratio.value = 6; hold.attack.value = 0.002; hold.release.value = 0.12; out.gain.value = 0; out.connect(hold).connect(ctx.destination); void ctx.resume();
    const names = Object.keys(RECIPES) as SoundName[], next = (): void => { const n = names.shift(); if (!n || this.ctx !== ctx) return; const d = synthesize(n, ctx.sampleRate), b = ctx.createBuffer(1, d.length, ctx.sampleRate); b.copyToChannel(d, 0); this.made.set(n, b); setTimeout(next, 16); }; next();
  }
  private panner(ctx: AudioContext, x: number, y: number, z: number, near: number): PannerNode { const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = near; p.rolloffFactor = 1.1; p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; return p; }
  play(name: SoundName, x: number, y: number, z: number, gain: number, rate = 1): void {
    this.asked[name]++; const { ctx, out } = this, b = this.made.get(name); if (!ctx || !out || !b || this.live >= VOICES) return; const t = ctx.currentTime; if (t - (this.last.get(name) ?? -9) < PAUSE_S) return; this.last.set(name, t);
    const n = ctx.createBufferSource(), g = ctx.createGain(), p = this.panner(ctx, x, y, z, 7); n.buffer = b; n.playbackRate.value = rate * (0.95 + (this.asked[name] * 0.37 % 1) * 0.1); g.gain.value = gain; n.connect(g).connect(p).connect(out); this.live++; n.onended = () => { this.live--; p.disconnect(); }; n.start();
  }
  water(x: number, y: number, z: number, retry = false): WaterVoice | null {
    if (!retry) this.asked.jet++; const { ctx, out } = this, b = this.made.get('jet'); if (!ctx || !out || !b) return null; const n = ctx.createBufferSource(), g = ctx.createGain(), p = this.panner(ctx, x, y + 1.5, z, 5); n.buffer = b; n.loop = true; g.gain.value = 0; n.connect(g).connect(p).connect(out); n.start();
    return { level: (k) => { g.gain.setTargetAtTime(k * 0.8, ctx.currentTime, 0.12); }, stop: () => { n.stop(); p.disconnect(); } };
  }
  /** The ear is the camera. */
  frame(): void {
    const { ctx, out } = this; if (!ctx || !out) return; const e = this.s.camera.matrixWorld.elements, l = ctx.listener, v = settings.now, on = this.s.hud.screen === 'paused' || this.s.hud.screen === 'map' ? 0.12 : 1, want = (v.master * v.effects) ** 2 * on; if (want !== this.volume) { this.volume = want; out.gain.setTargetAtTime(want, ctx.currentTime, 0.05); }
    if (l.positionX) { l.positionX.value = e[12]!; l.positionY.value = e[13]!; l.positionZ.value = e[14]!; l.forwardX.value = -e[8]!; l.forwardY.value = -e[9]!; l.forwardZ.value = -e[10]!; l.upX.value = e[4]!; l.upY.value = e[5]!; l.upZ.value = e[6]!; } else { l.setPosition(e[12]!, e[13]!, e[14]!); l.setOrientation(-e[8]!, -e[9]!, -e[10]!, e[4]!, e[5]!, e[6]!); }
  }
  dispose(): void { if (typeof document !== 'undefined') { for (const e of ['pointerdown', 'keydown'] as const) removeEventListener(e, this.wake, true); document.removeEventListener('visibilitychange', this.hide); } if (this.ctx) void this.ctx.close(); this.ctx = this.out = null; this.made.clear(); }
}
