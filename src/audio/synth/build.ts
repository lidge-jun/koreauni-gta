/**
 * Renders every sound to 24-bit WAV, measures it and draws it, because nobody listened while it was made.
 *   node src/audio/synth/build.ts out/audio [name-filter]
 *   blender -b --python src/audio/synth/encode.py -- out/audio public/assets/audio
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import * as fx from './effects.ts';
import * as music from './music.ts';
import { add, clamp, db, filter, gain, highpass, limit, lufs, mono, rand, seconds, shelf, spectrum, SR, toDb, truePeak, wav, type Mono, type Stereo } from './dsp.ts';

const PAD = 4800;
interface Loop { id: string; group: 'engine' | 'motion' | 'weather' | 'place' | 'people' | 'music'; /** LUFS */ target: number; loop: boolean; make: () => Mono | Stereo }
const one = (id: string, group: Loop['group'], target: number, make: Loop['make'], loop = true): Loop => ({ id, group, target, loop, make });
const RPM = { car: [850, 1500, 2400, 3500, 4800, 6200], scooter: [1700, 3200, 5200, 7600], diesel: [620, 1100, 1700, 2400] } as const;
const chase = ((): (() => ReturnType<typeof music.chase>) => { let c: ReturnType<typeof music.chase> | null = null; return () => (c ??= music.chase()); })();
const FILES: Loop[] = [
  ...(Object.keys(RPM) as (keyof typeof RPM)[]).flatMap((k) => RPM[k].flatMap((rpm, i) => ([['on', 1], ['off', 0.12]] as const).map(([l, load]) => one(`engine_${k}_${rpm}_${l}`, 'engine', l === 'on' ? -19 : -22, () => fx.engineLoop(k, rpm, load, 300 + i * 7 + (l === 'on' ? 0 : 1)))))),
  one('engine_electric', 'engine', -24, () => fx.electric(5)), one('engine_drone', 'engine', -21, () => fx.drone(6)),
  one('skid', 'motion', -19, () => fx.skid(7)), one('roll_smooth', 'motion', -22, () => fx.roll('smooth', 8)), one('roll_rough', 'motion', -21, () => fx.roll('rough', 9)), one('roll_wet', 'motion', -23, () => fx.roll('wet', 10)), one('wind', 'motion', -22, () => fx.wind(11)),
  one('rain_open', 'weather', -22, () => fx.rain('open', 12)), one('rain_roof', 'weather', -22, () => fx.rain('roof', 14)),
  one('horn_car', 'motion', -17, () => fx.horn('car')), one('horn_scooter', 'motion', -18, () => fx.horn('scooter')), one('horn_bus', 'motion', -16, () => fx.horn('bus')),
  one('murmur', 'people', -24, () => fx.murmur(20)), one('cheer', 'people', -18, () => fx.cheer(21)),
  ...(['campus', 'street', 'night', 'stream', 'rink', 'indoor'] as const).map((k, i) => one(`bed_${k}`, 'place', { campus: -29, street: -26, night: -31, stream: -27, rink: -29, indoor: -34 }[k], () => fx.bed(k, 30 + i))),
  one('music_campus', 'music', -19, music.campus), one('music_rush', 'music', -17, music.rush), one('music_night', 'music', -20, music.night),
  one('music_chase_low', 'music', -18.5, () => chase().low), one('music_chase_mid', 'music', -18, () => chase().mid), one('music_chase_high', 'music', -19, () => chase().high),
  one('radio_1a', 'music', -17, music.sunset), one('radio_1b', 'music', -17, music.umbrella), one('radio_2a', 'music', -17, music.lastBus), one('radio_2b', 'music', -17, music.tab),
  one('sting_gold', 'music', -16, () => music.victory(true), false), one('sting_clear', 'music', -17, () => music.victory(false), false), one('sting_fail', 'music', -18, music.failure, false), one('ident_1', 'music', -18, () => music.ident(1), false), one('ident_2', 'music', -18, () => music.ident(2), false),
];
/** Small speakers lose the low end, so these keep more of their knock and rattle. */
const BOOMY = /^(paw|crash_|hit|door_close|ui_stamp|ui_error|step_|ui_shutter|ui_select)/;
interface Shot { name: string; /** dBTP */ peak: number; count: number; make: (k: number) => Mono }
const shot = (name: string, peak: number, count: number, make: Shot['make']): Shot => ({ name, peak, count, make });
const SHOTS: Shot[] = [
  ...(['asphalt', 'stone', 'grass', 'dirt', 'stairs', 'water', 'indoor', 'ice'] as const).map((s, i) => shot(`step_${s}`, -6, 5, (k) => fx.step(s, 1000 + i * 50 + k))),
  shot('splash', -8, 4, (k) => fx.splash(1500 + k)), shot('paw', -4, 4, (k) => fx.paw(1550 + k)),
  shot('crash_light', -5, 3, (k) => fx.crash('light', 1600 + k)), shot('crash_mid', -3, 3, (k) => fx.crash('mid', 1620 + k)), shot('crash_heavy', -1.5, 3, (k) => fx.crash('heavy', 1640 + k)), shot('glass', -5, 2, (k) => fx.glass(1660 + k)),
  shot('hit', -4, 3, (k) => fx.bodyHit(1700 + k)), shot('swing', -9, 2, (k) => fx.swing(1720 + k)), shot('door_open', -6, 2, (k) => fx.door('open', 1740 + k)), shot('door_close', -4, 2, (k) => fx.door('close', 1760 + k)),
  shot('start_car', -5, 1, () => fx.engineStart('car', 1800)), shot('start_scooter', -5, 1, () => fx.engineStart('scooter', 1801)), shot('start_diesel', -4, 1, () => fx.engineStart('diesel', 1802)), shot('stop_car', -9, 1, () => fx.engineStop('car', 1810)), shot('stop_scooter', -9, 1, () => fx.engineStop('scooter', 1811)),
  shot('cuckoo', -8, 1, () => fx.cuckoo()), shot('chirp', -8, 1, () => fx.chirp()), shot('thunder', -4, 2, (k) => fx.thunder(1850 + k)),
  shot('growl', -4, 2, (k) => fx.growl(1900 + k)), shot('roar', -1.5, 2, (k) => fx.roar(1910 + k)), shot('chuff', -7, 1, () => fx.chuff(1920)), shot('screech', -3, 1, () => fx.screech(1930)),
  shot('gasp', -6, 2, (k) => fx.gasp(1940 + k)), shot('megaphone', -3, 1, () => fx.megaphone(1950)),
  ...Object.entries(fx.UI).map(([k, make], i) => shot(`ui_${k}`, { move: -16, toggle: -12, tick: -10, back: -12, select: -9 }[k] ?? -7, 1, () => make(rand(2000 + i)))),
];

// ---- pictures: waveform above, spectrogram below (30 Hz to 20 kHz, logarithmic)
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function png(w: number, h: number, rgb: Uint8Array): Uint8Array {
  const raw = new Uint8Array(h * (w * 3 + 1)); for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const chunk = (type: string, data: Uint8Array): Uint8Array => { const o = new Uint8Array(data.length + 12), v = new DataView(o.buffer); v.setUint32(0, data.length); for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i); o.set(data, 8); let c = 0xffffffff; for (let i = 4; i < 8 + data.length; i++) c = crcTable[(c ^ o[i]) & 255] ^ (c >>> 8); v.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0); return o; };
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}
const TILE_W = 460, WAVE_H = 54, SPEC_H = 130;
function tile(x: Mono): Uint8Array {
  const h = WAVE_H + SPEC_H, img = new Uint8Array(TILE_W * h * 3).fill(14), set = (px: number, py: number, r: number, g: number, b: number): void => { const o = (py * TILE_W + px) * 3; img[o] = r; img[o + 1] = g; img[o + 2] = b; };
  for (let px = 0; px < TILE_W; px++) { const a = Math.floor(px / TILE_W * x.length), b = Math.max(a + 1, Math.floor((px + 1) / TILE_W * x.length)); let lo = 0, hi = 0; for (let i = a; i < b; i++) { lo = Math.min(lo, x[i]); hi = Math.max(hi, x[i]); } for (let y = Math.round((1 - hi) * (WAVE_H - 1) / 2); y <= Math.round((1 - lo) * (WAVE_H - 1) / 2); y++) set(px, clamp(y, 0, WAVE_H - 1), 235, 235, 230); }
  const size = x.length < SR ? 1024 : 4096;
  for (let px = 0; px < TILE_W; px++) { const s = spectrum(x, Math.floor(px / TILE_W * x.length - size / 2), size); for (let y = 0; y < SPEC_H; y++) { const f = 30 * (20000 / 30) ** (1 - y / SPEC_H), g = 30 * (20000 / 30) ** (1 - (y + 1) / SPEC_H); let m = 0; for (let k = Math.floor(g / SR * size); k <= Math.ceil(f / SR * size); k++) m = Math.max(m, s[k] ?? 0); const v = clamp((toDb(m) + 84) / 74, 0, 1); set(px, WAVE_H + y, 255 * Math.min(1, v * 1.8), 255 * v ** 2, 255 * clamp(0.35 * Math.sin(v * Math.PI) + v ** 5, 0, 1)); } }
  return img;
}
function sheet(name: string, items: readonly { x: Mono }[]): void {
  const cols = 4, rows = Math.ceil(items.length / cols), h = WAVE_H + SPEC_H + 8, W = cols * (TILE_W + 8), img = new Uint8Array(W * rows * h * 3).fill(90);
  items.forEach(({ x }, k) => { const t = tile(x), ox = (k % cols) * (TILE_W + 8), oy = Math.floor(k / cols) * h; for (let y = 0; y < WAVE_H + SPEC_H; y++) img.set(t.subarray(y * TILE_W * 3, (y + 1) * TILE_W * 3), ((oy + y) * W + ox) * 3); });
  writeFileSync(`${dir}/${name}.png`, png(W, rows * h, img));
}
const bands = (x: Mono): number[] => { const edges = [20, 120, 500, 2000, 6000, 20000], e = edges.slice(1).map(() => 0), size = 4096; for (let at = 0; at < x.length; at += size) { const s = spectrum(x, at, size); for (let k = 1; k < s.length; k++) { const f = k * SR / size, b = edges.findIndex((v, i) => i > 0 && f < v) - 1; if (b >= 0 && f >= 20) e[b] += s[k] ** 2; } } const sum = e.reduce((a, b) => a + b, 1e-12); return e.map((v) => Math.round(100 * v / sum)); };
function measure(ch: readonly Mono[]): Record<string, unknown> {
  const all = ch[0], n = all.length; let e = 0, dc = 0, bad = 0; for (const v of all) { if (!Number.isFinite(v)) bad++; e += v * v; dc += v; }
  return { seconds: +(n / SR).toFixed(3), lufs: +lufs(ch.length === 2 ? { l: ch[0], r: ch[1] } : all).toFixed(1), peakDb: +toDb(Math.max(...ch.map(truePeak))).toFixed(2), rmsDb: +toDb(Math.sqrt(e / n)).toFixed(1), dc: +(dc / n).toFixed(5), bandsPercent: bands(all), ...(bad ? { bad } : {}) };
}
/** Size of the step from the last sample to the first, compared with ordinary steps in the same sound. */
const seam = (x: Mono): number => { let big = 0; const d: number[] = []; for (let i = 1; i < x.length; i += 7) d.push(Math.abs(x[i] - x[i - 1])); d.sort((a, b) => a - b); big = d[Math.floor(d.length * 0.995)] + 1e-6; return +(Math.abs(x[0] - x[x.length - 1]) / big).toFixed(2); };

const dir = process.argv[2] ?? 'out/audio', only = process.argv[3] ?? '';
mkdirSync(dir, { recursive: true });
const report: Record<string, unknown> = {}, table: { files: Record<string, { loop: [number, number] | null }>; shots: Record<string, [number, number][]> } = { files: {}, shots: {} };
const groups = new Map<string, { x: Mono }[]>(), names = new Map<string, string[]>();
const show = (group: string, id: string, x: Mono): void => { if (!groups.has(group)) { groups.set(group, []); names.set(group, []); } groups.get(group)!.push({ x }); names.get(group)!.push(id); };
for (const f of FILES.filter((v) => v.id.includes(only))) {
  const made = f.make(), ch = (made instanceof Float32Array ? [made] : [made.l, made.r]).map((c) => c.slice()); for (const c of ch) filter(c, highpass(24), f.loop);
  const now = lufs(ch.length === 2 ? { l: ch[0], r: ch[1] } : ch[0]); for (const c of ch) gain(c, db(f.target - now));
  limit(ch, db(-1.6), f.loop);
  report[f.id] = { ...measure(ch), ...(f.loop ? { seam: seam(ch[0]) } : {}) }; show(f.group, f.id, ch[0]);
  const n = ch[0].length, out = f.loop ? ch.map((c) => { const y = new Float32Array(n + PAD * 2); for (let i = 0; i < y.length; i++) y[i] = c[((i - PAD) % n + n) % n]; return y; }) : ch;
  table.files[f.id] = { loop: f.loop ? [PAD / SR, (PAD + n) / SR] : null }; writeFileSync(`${dir}/${f.id}.wav`, wav(out)); console.log(f.id, JSON.stringify(report[f.id]));
}
if (!only || only === 'shots') {
  const parts: { at: number; x: Mono }[] = []; let at = 0.05;
  for (const s of SHOTS) for (let k = 0; k < s.count; k++) {
    const x = filter(s.make(k), highpass(24)); if (BOOMY.test(s.name)) filter(x, shelf('low', 150, -9)); gain(x, db(s.peak) / truePeak(x));
    if (k === 0) { report[s.name] = measure([x]); show(s.name.startsWith('ui_') ? 'ui' : s.name.startsWith('step_') || s.name === 'paw' || s.name === 'splash' ? 'steps' : 'shots', s.name, x); console.log(s.name, JSON.stringify(report[s.name])); }
    (table.shots[s.name] ??= []).push([+at.toFixed(5), +(x.length / SR).toFixed(5)]); parts.push({ at: seconds(at), x }); at += x.length / SR + 0.06;
  }
  const all = mono(at); for (const p of parts) add(all, p.x, p.at); writeFileSync(`${dir}/shots.wav`, wav([all])); table.files.shots = { loop: null };
}
for (const [g, items] of groups) sheet(`sheet_${g}`, items);
writeFileSync(`${dir}/report.json`, JSON.stringify({ report, sheets: Object.fromEntries(names) }, null, 1));
writeFileSync(`${dir}/sounds.json`, JSON.stringify(table));
