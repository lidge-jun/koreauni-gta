/**
 * Short sounds made from formulas when the sound starts: weight under recorded hits, and answers of the interface. Pure numbers, so
 * tests can check every one for clipping, clicks and silence.
 */
const TAU = Math.PI * 2;
const noise = (seed: number): (() => number) => { let a = seed >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 2147483648 - 1; }; };
/** A tone that slides from one pitch to another; k is how fast, 1/s. */
const slide = (from: number, to: number, k: number) => (t: number): number => Math.sin(TAU * (to * t + ((from - to) / k) * (1 - Math.exp(-k * t))));
const fall = (t: number, s: number): number => (t < 0 ? 0 : Math.exp(-t / s));
/** One-pole low-pass. */
const low = (hz: number, sr: number): ((x: number) => number) => { const a = 1 - Math.exp(-TAU * hz / sr); let y = 0; return (x) => (y += a * (x - y)); };
/** Band-pass whose middle can move. */
const band = (sr: number, q: number): ((x: number, hz: number) => number) => { let l = 0, b = 0; return (x, hz) => { const f = 2 * Math.sin(Math.PI * Math.min(0.2, hz / sr)); l += f * b; const h = x - l - q * b; b += f * h; return b; }; };
const pluck = (t: number, hz: number, s: number): number => (t < 0 ? 0 : (Math.sin(TAU * hz * t) + 0.35 * Math.sin(TAU * hz * 2 * t) * fall(t, s * 0.5) + 0.12 * Math.sin(TAU * hz * 3 * t) * fall(t, s * 0.3)) * fall(t, s) * Math.min(1, t / 0.003));

/** Sole on polished stone or on boards: a short knock with the ring of the floor behind it. */
const sole = (seed: number, hz: number, ring: number, bright: number) => (sr: number): ((t: number) => number) => { const n = noise(seed), f = low(bright, sr), g = low(260, sr); return (t) => { const x = n(), toe = fall(t - 0.055 - (seed % 3) * 0.006, 0.006); return f(x) * (fall(t, 0.005) + toe * 0.55) * 1.3 + g(x) * fall(t, 0.03) * 2.2 + (Math.sin(TAU * hz * t) + 0.4 * Math.sin(TAU * hz * 2.63 * t)) * fall(t, ring) * 0.3; }; };

interface Recipe { seconds: number; /** Peak after levelling. */ peak: number; make: (sr: number) => (t: number) => number }
export const SOUNDS = {
  /** E was taken: a rubber stamp on wood. */
  ui_press: { seconds: 0.16, peak: 0.8, make: (sr) => { const n = noise(1), f = low(2600, sr), a = slide(560, 330, 60), b = slide(190, 120, 40); return (t) => a(t) * fall(t, 0.016) * 0.7 + b(t) * fall(t, 0.035) + f(n()) * fall(t, 0.006) * 1.2; } },
  /** Air between two mirrors. */
  ui_miss: { seconds: 0.55, peak: 0.8, make: (sr) => { const n = noise(2), f = band(sr, 0.5), r = low(180, sr); return (t) => { const e = Math.exp(-(((t - 0.17) / (t < 0.17 ? 0.075 : 0.13)) ** 2)); const x = n(); return f(x, 500 + 2300 * e) * e + r(x) * e * 2.2; }; } },
  /** A trick counts. The pitch climbs with the combo through the playback rate. */
  ui_punch: { seconds: 0.7, peak: 0.85, make: () => { const a = slide(170, 58, 30); return (t) => a(t) * fall(t, 0.09) * 1.1 + pluck(t, 523.25, 0.22) * 0.42 + pluck(t - 0.055, 783.99, 0.26) * 0.36; } },
  /** Two brass stabs. Higher warnings play it higher. */
  ui_alarm: { seconds: 1.1, peak: 0.85, make: (sr) => { const notes = [98, 98.4, 196, 196.9, 233.08, 293.66], at = notes.map((_n, i) => i * 0.137 % 1); let y = 0, z = 0; return (t) => { const second = t >= 0.17, u = second ? t - 0.17 : t, e = Math.min(1, u / 0.012) * fall(u, second ? 0.3 : 0.075) * (second ? 1 : 0.7), k = 1 - Math.exp(-TAU * (420 + 3400 * fall(u, 0.12)) / sr); let x = 0; for (let i = 0; i < notes.length; i++) { at[i] = (at[i] + notes[i] / sr) % 1; x += at[i] * 2 - 1; } y += k * (x - y); z += k * (y - z); return z * e; }; } },
  ui_relief: { seconds: 1.1, peak: 0.7, make: () => (t) => [523.25, 659.26, 783.99, 1046.5].reduce((y, hz, i) => y + pluck(t - i * 0.075, hz, 0.3) * 0.5, 0) },
  /** Shutter with the whine of a charging flash. */
  ui_snap: { seconds: 0.5, peak: 0.75, make: (sr) => { const n = noise(5), f = band(sr, 0.7), w = slide(2600, 5200, 5); return (t) => f(n(), 2400) * (fall(t, 0.008) + 0.8 * fall(t - 0.075, 0.012)) * 2.2 + w(t) * Math.min(1, t / 0.05) * fall(t, 0.16) * 0.12; } },
  ui_post: { seconds: 0.26, peak: 0.6, make: () => (t) => pluck(t, 880, 0.05) + pluck(t - 0.07, 1318.5, 0.075) },
  ui_pay: { seconds: 0.3, peak: 0.6, make: () => (t) => pluck(t, 1396.9, 0.035) * 0.8 + pluck(t - 0.07, 1046.5, 0.05) + pluck(t - 0.14, 698.5, 0.06) * 0.7 },
  /** A short meow, then purring. */
  ui_cat: { seconds: 1.5, peak: 0.6, make: (sr) => { const n = noise(8), f = band(sr, 0.25), g = band(sr, 0.35), h = low(420, sr); let p = 0; return (t) => { const u = Math.min(1, t / 0.42), e = Math.sin(Math.PI * u) ** 0.7 * (t < 0.42 ? 1 : 0); p += (470 + 330 * Math.sin(Math.PI * u * 0.8)) / sr; const saw = (p % 1) * 2 - 1, purr = t < 0.45 ? 0 : Math.min(1, (t - 0.45) / 0.15) * Math.max(0, Math.sin(TAU * 26 * t)) ** 2 * Math.min(1, (1.5 - t) / 0.3); return f(saw * e, 900 + 1100 * Math.sin(Math.PI * u)) * 0.8 + g(saw * e, 2700) * 0.3 + h(n()) * purr * 1.6; }; } },
  /** Under a crash: the part that is felt. */
  slam: { seconds: 0.95, peak: 0.95, make: (sr) => { const n = noise(9), f = low(420, sr), g = band(sr, 0.12), a = slide(105, 31, 14); return (t) => { const x = n(); return a(t) * fall(t, 0.24) * 1.2 + f(x) * fall(t, 0.07) * 1.6 + g(x, 740) * fall(t, 0.11) * 0.1; }; } },
  /** Under a shove: cloth and weight. */
  thump: { seconds: 0.32, peak: 0.9, make: (sr) => { const n = noise(10), f = low(900, sr), a = slide(185, 62, 34); return (t) => a(t) * fall(t, 0.07) + f(n()) * fall(t, 0.022) * 1.5; } },
  /** Chest of the tiger. */
  rumble: { seconds: 1.9, peak: 0.9, make: (sr) => { const n = noise(11), f = low(130, sr), g = low(130, sr); return (t) => { const e2 = Math.min(1, t / 0.09) * fall(Math.max(0, t - 0.35), 0.42); return g(f(n())) * (0.65 + 0.35 * Math.sin(TAU * 24 * t)) * e2 * 6 + Math.sin(TAU * 49 * t) * e2 * 0.5; }; } },
  /** A stored slide is let go. */
  boost: { seconds: 0.95, peak: 0.75, make: (sr) => { const n = noise(12), f = band(sr, 0.45); let p = 0; return (t) => { const e = Math.min(1, t / 0.04) * fall(Math.max(0, t - 0.2), 0.22); p += (70 + 190 * (1 - fall(t, 0.3))) / sr; return f(n(), 380 + 2600 * (1 - fall(t, 0.25))) * e + (((p % 1) * 2 - 1) * 0.28 + Math.sin(TAU * p) * 0.5) * e; }; } },
  /** The barista: a knock on the grinder, a hiss of steam, ice into the cup. */
  ui_coffee: { seconds: 2.1, peak: 0.6, make: (sr) => { const n = noise(31), f = band(sr, 0.35), h = low(5200, sr), ice = [1.32, 1.41, 1.47, 1.6, 1.66, 1.79]; return (t) => { const x = n(), hiss = Math.min(1, Math.max(0, t - 0.18) / 0.12) * Math.min(1, Math.max(0, 1.2 - t) / 0.2); return f(x, 700) * (fall(t, 0.02) + fall(t - 0.1, 0.02)) * 1.6 + (h(x) - f(x, 700) * 0.2) * hiss * 0.3 + ice.reduce((y, s, i) => y + (t < s ? 0 : (Math.sin(TAU * (2300 + i * 370) * (t - s)) + 0.6 * Math.sin(TAU * (3900 + i * 210) * (t - s))) * fall(t - s, 0.03) * Math.min(1, (t - s) / 0.001) * 0.3), 0); }; } },
  /** One leaf of a thick book. */
  ui_page: { seconds: 0.62, peak: 0.5, make: (sr) => { const n = noise(33), f = band(sr, 0.6), m = noise(34), g = low(40, sr); return (t) => { const e = Math.sin(Math.PI * Math.min(1, t / 0.5)) ** 1.5 * (0.5 + Math.min(1, Math.abs(g(m())) * 9)); return f(n(), 1800 + 3400 * Math.min(1, t / 0.5)) * e + f(n(), 900) * fall(t - 0.5, 0.012) * 1.2; }; } },
  /** The lid over the keys goes up, and a foot finds the pedal. */
  ui_piano: { seconds: 0.6, peak: 0.45, make: (sr) => { const n = noise(35), f = low(900, sr), a = slide(140, 88, 40); return (t) => { const u = t - 0.24; return f(n()) * (fall(t, 0.03) + fall(u, 0.02)) * 1.3 + a(t) * fall(t, 0.05) * 0.5 + (u > 0 ? Math.sin(TAU * 66 * u) * fall(u, 0.12) * 0.5 : 0); }; } },
  /** Cup meets saucer. */
  cup: { seconds: 0.5, peak: 0.6, make: () => (t) => pluck(t, 2480, 0.045) + pluck(t, 3710, 0.03) * 0.6 + pluck(t - 0.075, 2710, 0.05) * 0.5 },
  /** Milk under steam, from the other side of the counter. */
  steam: { seconds: 2.4, peak: 0.55, make: (sr) => { const n = noise(37), f = band(sr, 0.25), g = low(6000, sr); return (t) => { const e = Math.min(1, t / 0.2) * Math.min(1, (2.4 - t) / 0.5), x = n(); return (g(x) * 0.5 + f(x, 900 + 900 * Math.min(1, t / 2)) * 0.6) * e; }; } },
  step_marble1: { seconds: 0.3, peak: 0.7, make: sole(61, 640, 0.028, 5200) }, step_marble2: { seconds: 0.3, peak: 0.7, make: sole(62, 700, 0.024, 4700) }, step_marble3: { seconds: 0.3, peak: 0.7, make: sole(63, 590, 0.03, 5600) },
  step_wood1: { seconds: 0.3, peak: 0.7, make: sole(71, 168, 0.045, 1900) }, step_wood2: { seconds: 0.3, peak: 0.7, make: sole(72, 192, 0.038, 1700) }, step_wood3: { seconds: 0.3, peak: 0.7, make: sole(73, 149, 0.05, 2100) },
} as const satisfies Record<string, Recipe>;
export type MadeName = keyof typeof SOUNDS;

/** Samples of one sound: no offset, silent ends, exact peak. */
export function render(name: MadeName, sr: number): Float32Array<ArrayBuffer> {
  const { seconds, peak, make } = SOUNDS[name] as Recipe, n = Math.round(seconds * sr), out = new Float32Array(n), f = make(sr); let last = 0, y = 0, top = 0; const keep = Math.exp(-TAU * 18 / sr), tail = Math.round(sr * 0.03);
  for (let i = 0; i < n; i++) { const x = f(i / sr); y = keep * (y + x - last); last = x; out[i] = y * Math.min(1, i / (sr * 0.0015)) * Math.min(1, (n - 1 - i) / tail); top = Math.max(top, Math.abs(out[i])); }
  for (let i = 0; i < n; i++) out[i] *= peak / top; return out;
}
/** Plucked string (Karplus and Strong). damp: 0..1, higher rings shorter. */
export function string(hz: number, seconds: number, damp: number, sr: number, seed = 7): Float32Array<ArrayBuffer> {
  const n = Math.round(seconds * sr), out = new Float32Array(n), size = Math.max(2, Math.round(sr / hz - 0.5)), line = new Float32Array(size), r = noise(seed), f = low(5200 - damp * 3600, sr); for (let i = 0; i < size; i++) line[i] = f(r());
  const loss = 0.9985 - damp * 0.012, tail = Math.round(sr * 0.05); let k = 0, top = 0; for (let i = 0; i < n; i++) { const j = (k + 1) % size, v = line[k]; out[i] = v * Math.min(1, (n - 1 - i) / tail); top = Math.max(top, Math.abs(v)); line[k] = (v + line[j]) * 0.5 * loss; k = j; }
  for (let i = 0; i < n; i++) out[i] /= top; return out;
}
/** Steps of the combo on a scale that never clashes. */
export const climb = (step: number): number => 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][Math.min(7, Math.max(0, Math.round(step)))] / 12);
