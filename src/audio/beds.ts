/** Quiet backgrounds of rooms and paths, made from formulas when they are first needed. Loops without a seam. */
const TAU = Math.PI * 2;
const noise = (seed: number): (() => number) => { let a = seed >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 2147483648 - 1; }; };
const low = (hz: number, sr: number): ((x: number) => number) => { const a = 1 - Math.exp(-TAU * hz / sr); let y = 0; return (x) => (y += a * (x - y)); };
const high = (hz: number, sr: number): ((x: number) => number) => { const f = low(hz, sr); return (x) => x - f(x); };
/** Places of small events in a loop, the same every time. */
const times = (n: number, seconds: number, seed: number): readonly number[] => { const r = noise(seed); return Array.from({ length: n }, (_, i) => (i + 0.5 + r() * 0.42) * seconds / n); };
const near = (t: number, list: readonly number[]): number => { let u = -1; for (const a of list) if (t >= a) u = t - a; return u; };

interface Bed { /** seconds */ readonly seconds: number; /** mean level */ readonly rms: number; readonly make: (sr: number) => (t: number) => number }
export const BEDS: Readonly<Record<string, Bed>> = {
  /** Air from the ceiling, a page here and a pencil there. */
  bed_library: { seconds: 13, rms: 0.011, make: (sr) => { const n = noise(41), a = low(210, sr), b = low(210, sr), c = low(2600, sr), p = high(1800, sr), q = low(5200, sr), pages = times(3, 13, 5), pens = times(4, 13, 9); return (t) => { const x = n(), u = near(t, pages), w = near(t, pens), rustle = u >= 0 && u < 0.5 ? Math.sin(Math.PI * u / 0.5) ** 2 * (0.6 + 0.4 * Math.sin(TAU * 17 * u)) : 0, pen = w >= 0 && w < 1.3 ? Math.max(0, Math.sin(TAU * 4.6 * w)) ** 3 * Math.sin(Math.PI * w / 1.3) : 0; return b(a(x)) * 5 + c(x) * 0.05 + q(p(x)) * (rustle * 0.16 + pen * 0.05); }; } },
  /** Fridge and grinder far behind, spoons and saucers. */
  bed_cafe: { seconds: 11, rms: 0.014, make: (sr) => { const n = noise(43), a = low(320, sr), b = high(90, sr), at = times(9, 11, 21), tone = at.map((_, i) => 2100 + ((i * 613) % 1700)); return (t) => { let y = b(a(n())) * 1.6 + 0.05 * Math.sin(TAU * 118 * t) + 0.025 * Math.sin(TAU * 236 * t); at.forEach((s, i) => { const u = t - s; if (u >= 0 && u < 0.4) y += (Math.sin(TAU * tone[i] * u) + 0.5 * Math.sin(TAU * tone[i] * 2.71 * u)) * Math.exp(-u / 0.05) * Math.min(1, u / 0.001) * 0.075; }); return y; }; } },
  /** Wind in dry leaves: gusts that come and go, and the rattle inside them. */
  bed_leaves: { seconds: 16, rms: 0.022, make: (sr) => { const n = noise(47), m = noise(53), a = low(6200, sr), b = high(1500, sr), g = low(9, sr), w = low(420, sr); return (t) => { const gust = 0.35 + 0.4 * Math.sin(TAU * t / 16) ** 2 + 0.25 * Math.sin(TAU * t * 3 / 16 + 1) ** 2, x = n(), rattle = 0.55 + Math.min(1.4, Math.abs(g(m())) * 22); return a(b(x)) * gust * gust * rattle + w(x) * gust * 0.5; }; } },
  /** A train far below: more floor than sound. */
  bed_subway: { seconds: 6, rms: 0.05, make: (sr) => {
    const n = noise(59), a = low(64, sr), b = low(64, sr), c = low(170, sr);
    // Ease each wheel in separately. The carrier can be at its peak at a joint.
    const wheel = (age: number): number => age < 0 ? 0 : Math.min(1, age / 0.004) * Math.exp(-age / 0.05);
    return (t) => {
      const x = n(), j = t % 0.75, thud = (wheel(j) + wheel(j - 0.16)) * Math.sin(TAU * 43 * t);
      return b(a(x)) * 9 + c(x) * 0.25 + thud * 0.35 + 0.16 * Math.sin(TAU * 41 * t) + 0.09 * Math.sin(TAU * 58 * t);
    };
  } },
};
/** Seconds of the end that are blended into the beginning. */
const SEAM = 0.6;
/** Samples of a loop. rest() is awaited now and then, so that no frame waits for a whole bed. */
export async function renderBed(id: string, sr: number, rest: () => Promise<void> = () => Promise.resolve()): Promise<Float32Array<ArrayBuffer>> {
  const q = BEDS[id]; if (!q) throw new Error('no background called ' + id); const n = Math.round(q.seconds * sr), extra = Math.round(SEAM * sr), out = new Float32Array(n), f = q.make(sr); let sum = 0;
  for (let i = 0; i < n + extra; i++) {
    const v = f(i / sr % q.seconds); if (i < n) out[i] = v; else { const k = (i - n) / extra; out[i - n] = out[i - n] * Math.sqrt(k) + v * Math.sqrt(1 - k); }
    if (i % 24000 === 23999) await rest();
  }
  let mean = 0; for (const v of out) mean += v / n; for (let i = 0; i < n; i++) { out[i] -= mean; sum += out[i] ** 2; } const g = q.rms / Math.sqrt(sum / n); for (let i = 0; i < n; i++) out[i] *= g; return out;
}

