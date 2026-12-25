/**
 * Tests of the independent GameModule 'campus_water_sfx': its places against the modules that draw the water, the birds and the lights;
 * day, night and rain; silence on every menu; the first gesture; walls, cars, radio and sliders; broken input; disposal; and the wiring patch.
 *
 * The AudioContext here is a stand-in that computes every AudioParam over time and refuses each value that a browser would refuse.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Services } from '../../src/contracts/loop.ts';
import { radioState } from '../../src/audio/cues.ts';
import {
  BIRD_ORBITS, BIRD_PAUSE_S, BIRD_RADIUS_M, birdAt, birdStrength, chorusAt, createCampusWaterSfx, createModule, CRICKET_RADIUS_M, CRICKET_SITES,
  cricketStrength, falloff, flockNear, GATE_CLOSE_S, Glide, LOOP_RATE, LOOP_SECONDS, LOOPS, makeLoop, MODULE_NAME, numbers, PAN_MAX, panOf, readConditions,
  RECIPES, rightOf, WATER_RADIUS_M, WATER_SOURCES, waterLevel, WaterSfxEngine, type CampusWaterSfxOptions, type CampusWaterSfxStats, type WaterAudioContext,
} from '../../src/audio/campus_water_sfx/index.ts';
import { MIST_SITES, mistStrength } from '../../src/places/campus_living_fx/sites.ts';
import { FLY_SITES, ORBITS } from '../../src/places/campus_skies/sites.ts';
import { SITES } from '../../src/places/water_craft/sites.ts';
import { settings } from '../../src/ui/settings.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIR = ROOT + 'src/audio/campus_water_sfx/';
const BROKEN = [NaN, Infinity, -Infinity];

// ---- a strict stand-in for Web Audio

interface Event { kind: 'set' | 'ramp'; value: number; time: number }
class Param {
  writes = 0;
  readonly name: string; readonly clock: () => number; readonly min: number; readonly max: number;
  events: Event[] = [];
  base: number;
  constructor(name: string, clock: () => number, base: number, min: number, max: number) { this.name = name; this.clock = clock; this.base = base; this.min = min; this.max = max; }
  check(v: number, t = 0): void {
    this.writes++;
    assert.ok(typeof v === 'number' && Number.isFinite(v), this.name + ' got ' + v);
    assert.ok(v >= this.min && v <= this.max, this.name + ' out of range: ' + v);
    assert.ok(typeof t === 'number' && Number.isFinite(t) && t >= 0, this.name + ' got the time ' + t);
  }
  get value(): number { return this.at(this.clock()); }
  set value(v: number) { this.check(v); this.base = v; this.events = []; }
  setValueAtTime(v: number, t: number): void { this.check(v, t); this.push({ kind: 'set', value: v, time: t }); }
  linearRampToValueAtTime(v: number, t: number): void { this.check(v, t); this.push({ kind: 'ramp', value: v, time: t }); }
  exponentialRampToValueAtTime(): void { assert.fail('not used'); }
  setTargetAtTime(): void { assert.fail('not used: it never reaches 0'); }
  cancelScheduledValues(t: number): void { this.check(this.min, t); this.events = this.events.filter((e) => e.time < t); }
  push(e: Event): void { const last = this.events.at(-1); assert.ok(!last || e.time >= last.time - 1e-9, this.name + ' was written out of order'); this.events.push(e); }
  at(t: number): number {
    let v = this.base, from = 0;
    for (const e of this.events) {
      if (e.time <= t) { v = e.value; from = e.time; continue; }
      return e.kind === 'ramp' ? v + (e.value - v) * ((t - from) / (e.time - from)) : v;
    }
    return v;
  }
}
type Kind = 'gain' | 'filter' | 'oscillator' | 'source' | 'panner' | 'speakers';
class Node {
  readonly kind: Kind; readonly outs = new Set<Node | Param>(); connected = false; dropped = false; started = -1; stopped = -1;
  type = ''; loop = false; buffer: object | null = null; onended: (() => void) | null = null;
  gain!: Param; frequency!: Param; Q!: Param; pan!: Param; playbackRate!: Param;
  constructor(kind: Kind) { this.kind = kind; }
  connect(to: Node | Param): Node | Param { this.outs.add(to); this.connected = true; return to; }
  disconnect(): void { this.outs.clear(); this.dropped = true; }
  start(t = 0, offset = 0): void { assert.ok(this.started < 0 && Number.isFinite(t) && t >= 0 && Number.isFinite(offset) && offset >= 0); this.started = t; }
  stop(t = 0): void { assert.ok(this.started >= 0 && Number.isFinite(t) && t >= 0); this.stopped = t; }
}
class FakeAudio {
  currentTime = 0; sampleRate = 48000; state: AudioContextState = 'suspended'; resumes = 0; suspends = 0; closes = 0; samples = 0; bad = 0;
  readonly nodes: Node[] = []; readonly params: Param[] = []; readonly destination = new Node('speakers');
  private readonly clock = (): number => this.currentTime;
  private make(kind: Kind, params: Record<string, [number, number, number]> = {}): Node {
    const n = new Node(kind);
    for (const [k, [base, min, max]] of Object.entries(params)) { const p = new Param(kind + '.' + k, this.clock, base, min, max); this.params.push(p); (n as unknown as Record<string, Param>)[k] = p; }
    this.nodes.push(n); return n;
  }
  createGain(): Node { return this.make('gain', { gain: [1, 0, 1000] }); }
  createBiquadFilter(): Node { return this.make('filter', { frequency: [350, 1, 24000], Q: [1, 0.0001, 30] }); }
  createOscillator(): Node { return this.make('oscillator', { frequency: [440, 0.001, 24000] }); }
  createBufferSource(): Node { return this.make('source', { playbackRate: [1, 0.5, 2] }); }
  createStereoPanner(): Node { return this.make('panner', { pan: [0, -1, 1] }); }
  createBuffer(channels: number, length: number, rate: number): object {
    assert.equal(channels, 1); assert.equal(rate, LOOP_RATE); this.samples += length;
    return { length, copyToChannel: (x: Float32Array) => { for (const v of x) if (!Number.isFinite(v) || Math.abs(v) > 1) this.bad++; } };
  }
  async resume(): Promise<void> { this.resumes++; if (this.state !== 'closed') this.state = 'running'; }
  async suspend(): Promise<void> { this.suspends++; this.state = 'suspended'; }
  async close(): Promise<void> { this.closes++; this.state = 'closed'; }
  /** Moves the clock, and ends what has been told to stop. */
  pass(dt: number): void {
    if (this.state !== 'running') return; this.currentTime += dt;
    for (const n of this.nodes) if (n.kind === 'oscillator' && n.stopped >= 0 && n.stopped <= this.currentTime && n.onended) { const f = n.onended; n.onended = null; f(); }
  }
  get alive(): Node[] { return this.nodes.filter((n) => !n.dropped); }
  /** Product of all gains from a node to the speakers, now. */
  path(from: Node): number { if (from === this.destination) return 1; let g = 0; for (const o of from.outs) if (o instanceof Node) g += this.path(o); return g * (from.kind === 'gain' ? from.gain.value : 1); }
  /** Loudest source at the speakers. */
  get output(): number { return Math.max(0, ...this.alive.filter((n) => n.kind === 'source' || (n.kind === 'oscillator' && n.started >= 0)).map((n) => this.path(n))); }
  get port(): WaterAudioContext { return this as unknown as WaterAudioContext; }
}

// ---- a small game

const AWAY = { x: 900, z: 900 };
const source = (id: string) => WATER_SOURCES.find((w) => w.id === id)!;
const BUSINESS = source('786081236'), BLACK = source('786081237'), BIOTOPE = source('802936071'), BROOK = source('786079697'), SK = source('803623179');
const PLAZA = WATER_SOURCES.find((w) => w.plaza)!;

function world(options: CampusWaterSfxOptions = {}) {
  const audio = new FakeAudio(); let made = 0;
  const me = { id: 1, archetype: 'student', position: { x: 0, y: 10, z: 0 }, vehicle: null as number | null }, car = { id: 9, archetype: 'sedan' };
  const env = { night: 0, rain: 0, weather: 'clear', clockMinutes: 720 }, hud = { screen: 'playing', subtitle: null as object | null }, ground = { y: 10, surface: 'stone', placeId: null as string | null };
  let looks = 0;
  const camera = { position: { x: 0, y: 12, z: 0 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 12, 0, 1] } };
  const physics = new Proxy({}, { get() { assert.fail('the physics must not be asked'); } });
  const scene = { userData: {} as Record<string, unknown>, children: [] as unknown[], add() { assert.fail('nothing may be drawn'); } };
  const s = { environment: env, hud, camera, scene, physics, world: { ground: () => { looks++; return ground; } }, places: { get: () => null }, entities: { playerId: 1, get: (id: number) => (id === 1 ? me : id === 9 ? car : null) } } as unknown as Services;
  const module = createCampusWaterSfx(s, { createContext: () => { made++; return audio.port; }, startImmediately: true, ...options });
  const run = (seconds: number, dt = 1 / 30): void => { for (let i = 0, n = Math.round(seconds / dt); i < n; i++) { audio.pass(dt); module.frame!.ui!({ frameDt: dt, alpha: 0, tick: i }); } };
  const to = (x: number, z: number): void => { me.position.x = camera.position.x = x; me.position.z = camera.position.z = z; };
  return { audio, s, me, car, env, hud, ground, camera, module, run, to, get made() { return made; }, get looks() { return looks; }, get stats() { return scene.userData.campusWaterSfxStats as CampusWaterSfxStats; } };
}
type World = ReturnType<typeof world>;
async function game(f: (w: World) => void | Promise<void>, options: CampusWaterSfxOptions = {}): Promise<void> {
  const radio = { ...radioState.now }, { master, ambience } = settings.now; radioState.set({ station: 0, onPhone: false });
  const w = world(options); await w.module.init(); w.to(AWAY.x, AWAY.z);
  try { await f(w); } finally { w.module.dispose(); radioState.set(radio); settings.set('master', master); settings.set('ambience', ambience); }
  assert.equal(w.audio.bad, 0);
}

// ---- 1. places

test('01. all seven outlines of water_craft and the plaza fountain are used, with their own coordinates', () => {
  assert.equal(SITES.length, 7); assert.equal(WATER_SOURCES.length, 8);
  for (const s of SITES) { const w = source(s.id); assert.equal(w.x, s.x); assert.equal(w.z, s.z); assert.equal(w.label, s.label); }
  const fountain = MIST_SITES.find((m) => m.kind === 'fountain')!; assert.deepEqual([PLAZA.x, PLAZA.z, PLAZA.label], [fountain.x, fountain.z, '중앙광장 분수']);
  const kinds = (k: string): string[] => WATER_SOURCES.filter((w) => w.kind === k).map((w) => w.label);
  assert.deepEqual(kinds('cascade'), ['경영대학 인공폭포', '검은벽 인공폭포']);
  assert.deepEqual(kinds('fountain'), ['인촌기념관 앞 분수 연못 (남)', '인촌기념관 앞 분수 연못 (북)', 'SK미래관 옆 분수', '중앙광장 분수']);
  assert.deepEqual(kinds('stream'), ['인촌기념관 옆 계류', '고려대학교 육생비오톱']);
});

test('02. waterfalls reach 45 m, fountains 28 m and streams 22 m, and get softer all the way', () => {
  assert.deepEqual(WATER_RADIUS_M, { cascade: 45, fountain: 28, stream: 22 });
  const sky = { night: 0, rain: 0 };
  for (const w of WATER_SOURCES) {
    let before = Infinity;
    for (let d = 0; d < w.radius; d += 0.5) { const v = waterLevel(w, d, sky); assert.ok(v > 0 && v < before && v <= 1, w.label + ' ' + d); before = v; }
    assert.ok(before < 0.01); assert.equal(waterLevel(w, w.radius, sky), 0); assert.equal(waterLevel(w, w.radius + 100, sky), 0);
  }
  for (const v of BROKEN) { assert.equal(falloff(v, 45), 0); assert.equal(falloff(5, v === Infinity ? NaN : v), 0); }
});

test('03. left and right follow the camera, and no source is ever in one ear only', () => {
  const north = rightOf([1, 0, 0]), south = rightOf([-1, 0, 0]);
  assert.ok(panOf(20, 0, north) > 0.8 && panOf(-20, 0, north) < -0.8 && panOf(20, 0, south) < -0.8); assert.equal(Math.abs(panOf(0, -20, north)), 0);
  assert.ok(Math.abs(panOf(1, 0, north)) < 0.2, 'close to the middle');
  for (let a = 0; a < 7; a += 0.1) assert.ok(Math.abs(panOf(Math.cos(a) * 30, Math.sin(a) * 30, north)) <= PAN_MAX);
  for (const v of BROKEN) { assert.deepEqual(rightOf([v, 0, 0]), { x: 0, z: 0 }); assert.equal(panOf(v, v, north), 0); }
  assert.deepEqual(rightOf(null), { x: 0, z: 0 }); assert.deepEqual(rightOf([0, 1, 0]), { x: 0, z: 0 });
});

test('04. the plaza fountain is silent from night 0.7 and from rain 0.3 on, exactly when campus_living_fx shows no jets', () => {
  for (let night = 0; night <= 1.0001; night += 0.05) for (let rain = 0; rain <= 1.0001; rain += 0.05) {
    const sky = { night, rain }, v = waterLevel(PLAZA, 5, sky); assert.equal(v > 0, mistStrength(sky) > 0, night + ' ' + rain); if (night >= 0.7 || rain >= 0.3) assert.equal(v, 0);
  }
  assert.equal(waterLevel(PLAZA, 5, { night: 0.7, rain: 0 }), 0); assert.equal(waterLevel(PLAZA, 5, { night: 0, rain: 0.3 }), 0); assert.ok(waterLevel(PLAZA, 5, { night: 0.6, rain: 0.2 }) > 0);
  for (const w of WATER_SOURCES) if (!w.plaza) assert.ok(waterLevel(w, 5, { night: 1, rain: 1 }) > 0, w.label + ' keeps running');
});

test('05. birds belong to the flocks over 본관 · 중앙광장, 민주광장 and 인촌기념관, by day and without rain', () => {
  assert.deepEqual(BIRD_ORBITS.map((o) => o.id), ['main_hall_plaza', 'minju_plaza', 'inchon_hall']); for (const o of BIRD_ORBITS) assert.ok(ORBITS.includes(o));
  assert.deepEqual([...new Set(BIRD_ORBITS.map((o) => o.species))].sort(), ['magpie', 'pigeon']);
  assert.equal(birdStrength({ night: 0, rain: 0 }), 1); assert.ok(birdStrength({ night: 0.64, rain: 0 }) > 0); assert.ok(birdStrength({ night: 0, rain: 0.49 }) > 0);
  assert.equal(birdStrength({ night: 0.65, rain: 0 }), 0); assert.equal(birdStrength({ night: 0, rain: 0.5 }), 0);
  assert.equal(flockNear(AWAY.x, AWAY.z), null); assert.equal(flockNear(NaN, 0), null); assert.equal(flockNear(-145, -130)?.id, 'main_hall_plaza'); assert.equal(flockNear(-30, -36)?.id, 'main_hall_plaza');
  const rng = numbers(3);
  for (const o of BIRD_ORBITS) for (let i = 0; i < 2000; i++) {
    const a = rng() * 7, r = rng() * (o.a + 44.9), x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r, b = birdAt(o, rng(), x, z);
    assert.ok(Math.hypot(b.x - x, b.z - z) < BIRD_RADIUS_M); assert.ok(Math.hypot(b.x - o.x, b.z - o.z) <= Math.hypot(o.a, o.b) + 1e-9);
  }
});

test('06. crickets sit at 육생비오톱, along 다람쥐길 and at the 16 lanterns, on dry nights, within 45 m', () => {
  assert.equal(CRICKET_RADIUS_M, 45); assert.ok(CRICKET_SITES.some((s) => s.id === BIOTOPE.id && s.x === BIOTOPE.x && s.z === BIOTOPE.z));
  const lights = FLY_SITES.filter((s) => s.kind === 'lantern' || s.id.startsWith('squirrel_')); assert.equal(lights.filter((s) => s.kind === 'lantern').length, 16); assert.ok(lights.length >= 18);
  assert.equal(CRICKET_SITES.length, lights.length + 1); for (const s of lights) assert.ok(CRICKET_SITES.some((c) => c.id === s.id && c.x === s.x && c.z === s.z));
  assert.equal(cricketStrength({ night: 0.449, rain: 0 }), 0); assert.ok(cricketStrength({ night: 0.45, rain: 0 }) > 0); assert.equal(cricketStrength({ night: 1, rain: 0 }), 1); assert.ok(cricketStrength({ night: 1, rain: 0.149 }) > 0); assert.equal(cricketStrength({ night: 1, rain: 0.15 }), 0);
  const right = { x: 1, z: 0 }; assert.equal(chorusAt(BIOTOPE.x, BIOTOPE.z, right).level, 1); assert.deepEqual(chorusAt(AWAY.x, AWAY.z, right), { level: 0, pan: 0 }); assert.deepEqual(chorusAt(NaN, 0, right), { level: 0, pan: 0 });
  for (let x = -300; x < 60; x += 9) for (let z = -200; z < 160; z += 9) { const c = chorusAt(x, z, right), d = Math.min(...CRICKET_SITES.map((s) => Math.hypot(s.x - x, s.z - z))); assert.equal(c.level > 0, d < 45); assert.ok(Math.abs(c.pan) <= PAN_MAX + 1e-9); }
});

// ---- 2. samples and ramps

test('07. the loops are the same every time, finite, within -1..1, without a constant part and without a seam', () => {
  for (const n of LOOPS) {
    const a = makeLoop(n, 5), b = makeLoop(n, 5), c = makeLoop(n, 6); assert.equal(a.length, Math.floor(LOOP_SECONDS[n] * LOOP_RATE)); assert.deepEqual(a, b); assert.notDeepEqual(a, c);
    let top = 0, sum = 0, step = 0; for (let i = 0; i < a.length; i++) { assert.ok(Number.isFinite(a[i])); top = Math.max(top, Math.abs(a[i]!)); sum += a[i]!; if (i) step = Math.max(step, Math.abs(a[i]! - a[i - 1]!)); }
    assert.ok(top > 0.5 && top <= 1, n); assert.ok(Math.abs(sum / a.length) < 0.05, n); assert.ok(Math.abs(a[0]! - a.at(-1)!) <= step, n + ' clicks at the seam');
  }
  assert.ok(LOOPS.reduce((n, k) => n + LOOP_SECONDS[k] * LOOP_RATE * 4, 0) < 3_000_000, 'memory');
});

test('08. a ramp starts where the last one was, arrives exactly, and survives broken numbers', () => {
  let now = 0; const p = new Param('p', () => now, 0, 0, 1), g = new Glide(p, 0, 0, 1);
  g.to(1, 0, 1); now = 0.5; assert.ok(Math.abs(p.value - 0.5) < 1e-9 && Math.abs(g.at(0.5) - 0.5) < 1e-9); g.to(0, 0.5, 0.1); assert.ok(Math.abs(p.at(0.5) - 0.5) < 1e-9); assert.equal(p.at(0.61), 0); assert.equal(g.at(0.61), 0);
  now = 1; g.to(0.8, 1, 0.1); now = 2; const writes = p.writes; g.to(0.8005, 2, 0.1); assert.equal(p.writes, writes, 'tiny steps are left out');
  for (const v of BROKEN) { g.to(0.8, now, 0.1); g.to(v, v, v); assert.equal(g.goal, 0); now += 1; }
});

// ---- 3. what is heard

test('09. every water source is heard next to it and gone out of reach, and its nodes go with it', () => game((w) => {
  for (const q of WATER_SOURCES) {
    w.to(AWAY.x, AWAY.z); w.run(2.5); assert.equal(w.audio.output, 0, q.label); assert.equal(w.stats.beds, 0);
    const fixed = w.audio.alive.length; w.to(q.x + 3, q.z); w.run(2.5); assert.ok(w.stats.water[q.id]! > 0.2, q.label); assert.ok(w.audio.output > 0.01, q.label); assert.ok(w.audio.alive.length > fixed || fixed === 0);
  }
  w.to(AWAY.x, AWAY.z); w.run(2.5); assert.equal(w.audio.alive.length, 5, 'mix, muffle, duck, volume and gate'); assert.ok(w.audio.nodes.filter((n) => n.kind === 'source').every((n) => n.stopped >= 0 && n.buffer === null));
}));

test('10. a waterfall is rumble, body and hiss from pink and white noise, louder and brighter up close', () => game((w) => {
  assert.deepEqual(RECIPES.cascade.layers.map((l) => [l.loop, l.filter!.type]), [['pink', 'lowpass'], ['pink', 'bandpass'], ['white', 'bandpass']]);
  const heard = (d: number): { out: number; hz: number } => { w.to(BUSINESS.x, BUSINESS.z - d); w.run(2); const bed = w.audio.alive.filter((n) => n.kind === 'filter' && [...n.outs].some((o) => o instanceof Node && o.kind === 'panner')); assert.equal(bed.length, 1); return { out: w.audio.output, hz: bed[0]!.frequency.value }; };
  const a = heard(3), b = heard(20), c = heard(40); assert.ok(a.out > b.out * 2 && b.out > c.out * 2 && c.out > 0); assert.ok(a.hz > b.hz && b.hz > c.hz && a.hz > 8000 && c.hz < 1500);
  w.to(BUSINESS.x, BUSINESS.z - 45.5); w.run(2); assert.equal(w.audio.output, 0);
}));

test('11. the panner turns with the camera', () => game((w) => {
  const pan = (): number => w.audio.alive.filter((n) => n.kind === 'panner').map((n) => n.pan.value)[0]!;
  w.to(BLACK.x - 20, BLACK.z); w.run(1); assert.ok(pan() > 0.7); w.camera.matrixWorld.elements[0] = -1; w.run(1); assert.ok(pan() < -0.7); w.camera.matrixWorld.elements[0] = 0; w.camera.matrixWorld.elements[2] = 1; w.run(1); assert.ok(Math.abs(pan()) < 0.05);
}));

test('12. the plaza fountain stops at night, in rain and in a storm', () => game((w) => {
  w.to(PLAZA.x + 4, PLAZA.z); const on = (): boolean => { w.run(2.5); return w.stats.water[PLAZA.id]! > 0; };
  assert.ok(on()); w.env.night = 0.7; assert.ok(!on()); w.env.night = 0; assert.ok(on()); w.env.rain = 0.3; assert.ok(!on()); w.env.rain = 0; assert.ok(on()); w.env.weather = 'storm'; assert.ok(!on()); assert.equal(w.audio.output, 0);
}));

test('13. birds call every 5 to 14 seconds by day, and never at night or in rain', () => game((w) => {
  w.to(-95, -82); const at: number[] = []; let calls = 0;
  for (let t = 0; t < 400; t += 0.05) { w.run(0.05, 0.05); if (w.stats.birdCalls > calls) { calls = w.stats.birdCalls; at.push(t); } }
  assert.ok(at.length >= 28 && at.length <= 80, String(at.length)); const gaps = at.slice(1).map((t, i) => t - at[i]!); assert.ok(gaps.every((g) => g > BIRD_PAUSE_S[0] - 0.11 && g < BIRD_PAUSE_S[1] + 0.11)); assert.ok(Math.max(...gaps) - Math.min(...gaps) > 4, 'uneven');
  w.run(4); w.env.night = 0.65; w.run(60); assert.equal(w.stats.birdCalls, calls); assert.equal(w.stats.flock, null); w.env.night = 0; w.env.rain = 0.5; w.run(60); assert.equal(w.stats.birdCalls, calls);
  assert.equal(w.audio.alive.filter((n) => n.kind === 'oscillator').length, 0, 'finished calls are cleaned up');
}));

test('14. magpie and pigeon are frequency modulated oscillators that stay soft and end at 0', () => {
  for (const species of ['magpie', 'pigeon'] as const) {
    const a = new FakeAudio(), e = new WaterSfxEngine(a.port, 1); a.state = 'running'; e.setVolumes(1, 1); e.setOpen(true); a.pass(1); assert.ok(e.call(species, 1, 0.3, numbers(4)));
    const [carrier, modulator] = a.nodes.filter((n) => n.kind === 'oscillator') as [Node, Node], depth = [...modulator.outs][0] as Node; assert.ok(depth.outs.has(carrier.frequency)); assert.ok(carrier.stopped - carrier.started < 1.6);
    let top = 0; for (let t = a.currentTime; t < carrier.stopped; t += 0.002) { a.currentTime = t; top = Math.max(top, a.path(carrier)); } assert.ok(top > 0.02 && top < 0.35, species + ' ' + top); a.currentTime = carrier.stopped - 0.001; assert.equal(a.path(carrier), 0);
    a.pass(0.1); assert.equal(e.telemetry.calls, 0); assert.ok(carrier.dropped && modulator.dropped); assert.equal(e.call(species, NaN, NaN, numbers(1)), false); assert.equal(e.call(species, 0, 0, numbers(1)), false); e.dispose();
  }
});

test('15. crickets sing on dry nights only', () => game((w) => {
  w.to(BIOTOPE.x + 30, BIOTOPE.z + 5); w.run(2); assert.equal(w.stats.crickets, 0); w.env.night = 0.45; w.run(2); const dusk = w.stats.crickets; assert.ok(dusk > 0); w.env.night = 1; w.run(2); assert.ok(w.stats.crickets > dusk); assert.equal(w.stats.beds, 2, 'two kinds'); assert.ok(w.audio.output > 0);
  w.env.rain = 0.15; w.run(2.5); assert.equal(w.stats.crickets, 0); assert.equal(w.audio.output, 0); w.env.rain = 0; w.to(-212, -122); w.run(1); assert.ok(w.stats.crickets > 0, '다람쥐길');
}));

// ---- 4. silence

test('16. title, pause, map and credits: the output is exactly 0, and the context goes to rest', () => game((w) => {
  w.to(BUSINESS.x, BUSINESS.z);
  for (const screen of ['title', 'paused', 'map', 'credits', 'something new']) {
    w.hud.screen = 'playing'; w.run(1.5); assert.ok(w.audio.output > 0.1, 'before ' + screen); assert.equal(w.audio.state, 'running');
    w.hud.screen = screen; w.run(GATE_CLOSE_S + 0.1, 0.02); assert.equal(w.audio.output, 0, screen); assert.equal(w.stats.open, false); w.run(1.5); assert.equal(w.audio.state, 'suspended', screen); assert.equal(w.audio.output, 0);
  }
  for (const screen of ['phone', 'result']) { w.hud.screen = screen; w.run(2.5); assert.ok(w.audio.output > 0.1, screen); }
}));

test('17. no AudioContext before the first gesture, and none on the title', async () => {
  const g = globalThis as Record<string, unknown>, had = { add: g.addEventListener, remove: g.removeEventListener }, on = new Map<string, Set<() => void>>();
  g.addEventListener = (t: string, f: () => void) => { (on.get(t) ?? on.set(t, new Set()).get(t)!).add(f); }; g.removeEventListener = (t: string, f: () => void) => { on.get(t)?.delete(f); };
  try {
    await game((w) => {
      w.to(BUSINESS.x, BUSINESS.z); w.run(3); assert.equal(w.made, 0); assert.equal(w.stats.state, 'waiting'); assert.ok(w.stats.open);
      w.hud.screen = 'title'; for (const f of on.get('pointerdown')!) f(); w.run(3); assert.equal(w.made, 0); assert.equal(w.audio.resumes, 0);
      w.hud.screen = 'playing'; w.run(1); assert.equal(w.made, 1); assert.equal(w.audio.state, 'running'); assert.ok(w.audio.output > 0);
    }, { startImmediately: false });
    assert.equal([...on.values()].reduce((n, q) => n + q.size, 0), 0, 'all listeners are gone');
  } finally { g.addEventListener = had.add; g.removeEventListener = had.remove; }
});

test('18. a hidden tab rests, and the next frame wakes it', async () => {
  const g = globalThis as Record<string, unknown>, had = g.document, on = new Set<() => void>(), page = { hidden: false, addEventListener: (_: string, f: () => void) => { on.add(f); }, removeEventListener: (_: string, f: () => void) => { on.delete(f); } };
  g.document = page;
  try {
    await game((w) => { w.to(BUSINESS.x, BUSINESS.z); w.run(1); page.hidden = true; for (const f of on) f(); assert.equal(w.audio.state, 'suspended'); w.run(2); assert.equal(w.audio.state, 'suspended'); page.hidden = false; for (const f of on) f(); w.run(0.1); assert.equal(w.audio.state, 'running'); });
    assert.equal(on.size, 0);
  } finally { if (had === undefined) delete g.document; else g.document = had; }
});

test('19. the context rests away from everything and wakes in reach; a browser without sound changes nothing', async () => {
  await game((w) => { w.run(3); assert.equal(w.audio.state, 'suspended'); w.to(BROOK.x, BROOK.z); w.run(1); assert.equal(w.audio.state, 'running'); assert.ok(w.audio.output > 0); });
  await game((w) => { w.to(BUSINESS.x, BUSINESS.z); w.run(1); assert.equal(w.stats.state, 'headless'); assert.ok(w.stats.water[BUSINESS.id]! > 0.9); }, { createContext: () => null });
  await game((w) => { w.to(BUSINESS.x, BUSINESS.z); w.run(1); assert.equal(w.stats.state, 'headless'); }, { createContext: () => { throw new Error('no device'); } });
  await game((w) => { w.audio.resume = () => Promise.reject(new Error('not allowed')); w.to(SK.x, SK.z); w.run(3); assert.equal(w.audio.state, 'suspended'); });
});

// ---- 5. the rules of the other sound modules

test('20. master and ambience sliders work squared, and 0 is silent', () => game((w) => {
  settings.set('master', 1); settings.set('ambience', 1); w.to(BUSINESS.x, BUSINESS.z); w.run(2); const full = w.audio.output;
  settings.set('master', 0.5); w.run(0.5); assert.ok(Math.abs(w.audio.output / full - 0.25) < 0.02); settings.set('ambience', 0.5); w.run(0.5); assert.ok(Math.abs(w.audio.output / full - 0.0625) < 0.01);
  for (const k of ['master', 'ambience'] as const) { settings.set('master', 1); settings.set('ambience', 1); w.run(1.5); assert.ok(w.audio.output > 0); settings.set(k, 0); w.run(0.2); assert.equal(w.audio.output, 0, k); w.run(1.5); assert.equal(w.audio.state, 'suspended', k); }
}));

test('21. walls, cars, both radios and conversations step in front of the campus', () => game((w) => {
  const muffle = (): number => w.audio.nodes.find((n) => n.kind === 'filter')!.frequency.value;
  w.to(BUSINESS.x, BUSINESS.z); w.run(2); const open = w.audio.output, back = (): void => { w.run(1.5); assert.ok(Math.abs(w.audio.output / open - 1) < 0.01); assert.equal(muffle(), 18000); };
  w.ground.surface = 'indoor'; w.run(1.5); assert.ok(w.audio.output < open * 0.15); assert.ok(muffle() < 600); w.ground.surface = 'stone'; back();
  w.me.vehicle = 9; w.run(1.5); assert.ok(Math.abs(w.audio.output / open - 0.55) < 0.01); assert.ok(muffle() <= 2600); radioState.set({ station: 1 }); w.run(1.5); assert.ok(w.audio.output < open * 0.15); radioState.set({ station: 0 }); w.me.vehicle = null; back();
  radioState.set({ station: 2, onPhone: true }); w.run(1.5); assert.ok(w.audio.output < open * 0.3); radioState.set({ station: 0, onPhone: false }); back();
  w.s.scene.userData.anamFmDjStats = { heard: true }; w.run(1.5); assert.ok(w.audio.output < open * 0.3, 'anam_fm_dj'); w.s.scene.userData.anamFmDjStats = { heard: false }; back();
  w.hud.subtitle = { text: '...' }; w.run(1.5); assert.ok(Math.abs(w.audio.output / open - 0.65) < 0.01); w.hud.subtitle = null; back();
}));

test('22. nothing is drawn, physics is never asked, and the walls are looked at eight times a second at most', () => game((w) => {
  w.to(BIOTOPE.x, BIOTOPE.z); w.run(10, 1 / 60); assert.ok(w.looks <= 2 * 10 / 0.12 + 4, String(w.looks)); assert.equal(w.s.scene.children.length, 0);
}));

// ---- 6. broken input and the end

test('23. NaN and Infinity in camera, player, time, night and rain: no exception, exact silence, and it recovers', () => game((w) => {
  const spots: [string, (v: number) => void, () => void][] = [
    ['camera.x', (v) => { w.camera.position.x = v; }, () => { w.camera.position.x = BUSINESS.x; }], ['camera.z', (v) => { w.camera.position.z = v; }, () => { w.camera.position.z = BUSINESS.z; }],
    ['night', (v) => { w.env.night = v; }, () => { w.env.night = 0; }], ['rain', (v) => { w.env.rain = v; }, () => { w.env.rain = 0; }],
  ];
  w.to(BUSINESS.x, BUSINESS.z);
  for (const [name, set, heal] of spots) for (const v of BROKEN) { w.run(1.5); assert.ok(w.audio.output > 0.1, name); set(v); w.run(0.3); assert.equal(w.audio.output, 0, name + ' ' + v); heal(); }
  for (const v of BROKEN) { w.run(1.5); assert.ok(w.audio.output > 0.1); for (let i = 0; i < 6; i++) { w.audio.pass(0.03); w.module.frame!.ui!({ frameDt: v, alpha: v, tick: i }); } assert.equal(w.audio.output, 0, 'dt ' + v); }
  w.me.position.x = NaN; w.camera.matrixWorld.elements.fill(NaN); w.run(1.5); assert.ok(w.audio.output > 0.1, 'a broken direction only loses left and right'); w.module.frame!.ui!({ frameDt: -5, alpha: 0, tick: 0 });
  assert.equal(readConditions(null), null); assert.equal(readConditions(undefined), null);
}));

test('24. 20 000 random frames with broken numbers never reach an AudioParam', () => game((w) => {
  const rng = numbers(99), pick = <T>(q: readonly T[]): T => q[Math.floor(rng() * q.length)]!, odd = (v: number): number => (rng() < 0.06 ? pick([NaN, Infinity, -Infinity, -1e300, 1e300]) : v);
  for (let i = 0; i < 20000; i++) {
    if (i % 40 === 0) { const q = pick(WATER_SOURCES); w.to(q.x + rng() * 60 - 30, q.z + rng() * 60 - 30); w.env.night = rng(); w.env.rain = rng() < 0.6 ? 0 : rng(); w.hud.screen = pick(['playing', 'playing', 'playing', 'phone', 'paused', 'title']); }
    const keep = { ...w.camera.position }, night = w.env.night; w.camera.position.x = odd(keep.x); w.camera.position.z = odd(keep.z); w.env.night = odd(night); w.camera.matrixWorld.elements[0] = odd(rng() * 2 - 1); w.camera.matrixWorld.elements[2] = odd(rng() * 2 - 1);
    const dt = odd(1 / 30); w.audio.pass(1 / 30); w.module.frame!.ui!({ frameDt: dt, alpha: 0, tick: i }); Object.assign(w.camera.position, keep); w.env.night = night;
  }
  assert.ok(w.audio.params.reduce((n, p) => n + p.writes, 0) > 5000); assert.ok(w.stats.birdCalls > 0); assert.ok(w.audio.alive.length < 160, 'nodes do not pile up: ' + w.audio.alive.length);
}));

test('25. dispose() can be repeated, disconnects every node, frees the loops and listeners, and init() starts again', async () => {
  const w = world(); await w.module.init(); w.to(-258, -140); w.env.night = 0.5; w.run(20); assert.ok(w.stats.beds >= 4); const stats = w.stats;
  w.module.dispose(); w.module.dispose(); assert.equal(stats.state, 'disposed'); assert.equal(w.audio.alive.length, 0); assert.equal(w.audio.closes, 1); assert.equal(w.stats, undefined);
  for (const n of w.audio.nodes) { assert.equal(n.outs.size, 0); assert.equal(n.onended, null); if (n.kind === 'source') assert.equal(n.buffer, null); if (n.kind === 'source' || n.kind === 'oscillator') assert.ok(n.stopped >= 0); }
  const count = w.audio.nodes.length; w.run(1); settings.set('master', 0.3); settings.set('master', 0.8); w.module.reset!(1); assert.equal(w.audio.nodes.length, count);
  w.audio.state = 'suspended'; await w.module.init(); w.run(1); assert.equal(w.made, 2); assert.ok(w.audio.output > 0); w.module.dispose(); assert.equal(w.audio.alive.length, 0);
  const e = new WaterSfxEngine(new FakeAudio().port, 1); e.dispose(); e.dispose(); e.setOpen(true); e.setWater(0, 1, 0, 1); e.setChorus(1, 0); assert.equal(e.prepare(), false); assert.deepEqual(e.telemetry, { disposed: true, beds: 0, calls: 0, loops: 0, gate: 0 });
});

test('26. reset() takes every source away, and the same game sounds the same again', () => game((w) => {
  const play = (): number[] => { const from = w.audio.nodes.length; w.to(-95, -82); w.run(60, 0.05); return w.audio.nodes.slice(from).filter((n) => n.kind === 'panner').map((n) => n.pan.base); };
  w.run(1); w.module.reset!(1); assert.equal(w.audio.alive.length, 5); const a = play(); w.module.reset!(1); assert.equal(w.stats.birdCalls, 0); const b = play(); assert.ok(a.length > 3); assert.deepEqual(a, b);
}));

test('27. everything also works without a stereo panner', () => game((w) => {
  (w.audio as unknown as Record<string, unknown>).createStereoPanner = undefined; w.to(-95, -82); w.run(30); w.to(BUSINESS.x, BUSINESS.z); w.run(2); assert.ok(w.audio.output > 0.1); assert.ok(w.stats.birdCalls > 0);
}));

// ---- 7. files

test('28. no sound files, no three.js, no timers, no Math.random and no Date.now', () => {
  const files = readdirSync(DIR); assert.ok(files.every((f) => f.endsWith('.ts')), files.join());
  for (const f of files) assert.doesNotMatch(readFileSync(DIR + f, 'utf8'), /from 'three|PointLight|addStatic|addDynamic|s\.physics|setTimeout|setInterval|Math\.random|Date\.now|performance\.now|fetch\(|decodeAudioData|\.(mp3|ogg|wav|m4a|opus)\b/, f);
  assert.equal(MODULE_NAME, 'campus_water_sfx'); assert.equal(createModule(world().s).name, 'campus_water_sfx');
});

test('29. the wiring patch adds one import and one entry at the end of the list, right after anamFmDj', () => {
  const now = readFileSync(ROOT + 'src/app/modules.ts', 'utf8'), file = ROOT + 'patches/w13_campus_water_sfx_wiring.patch', patch = readFileSync(file, 'utf8');
  const added = patch.split('\n').filter((l) => /^\+(?!\+\+)/.test(l)), removed = patch.split('\n').filter((l) => /^-(?!--)/.test(l));
  assert.equal(added.length, 2); assert.equal(removed.length, 1); assert.equal(added[0], "+import { createModule as campusWaterSfx } from '../audio/campus_water_sfx/module.ts';"); assert.ok(added[1]!.endsWith('campusAmbience, anamFmDj, campusWaterSfx];')); assert.equal(added[1]!.slice(1).replace(', campusWaterSfx]', ']'), removed[0]!.slice(1));
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  if (now.includes("from '../audio/campus_water_sfx/module.ts'")) assert.match(now, /anamFmDj, campusWaterSfx\b/); else execFileSync('git', ['apply', '--check', file], { cwd: ROOT, stdio: 'pipe' });
});
