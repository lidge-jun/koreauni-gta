/**
 * Tests of the independent GameModule 'campus_life_sfx': its places against the modules that draw stalls, shelters and viewpoints;
 * distance, left and right, night and rain; the timetable of the chimes; silence and ducking; a missing or sleeping AudioContext;
 * broken input; disposal; and the wiring patch.
 *
 * The AudioContext here is a stand-in that computes every AudioParam over time and refuses each value that a browser would refuse.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  aim, bakeLoop, BEDS, BELLS_AFTER_S, bellsNear, CANOPY_RADIUS_M, CANOPY_RAIN_START, canopyStrength, CHIME_GAP_S, CHIME_LEVEL, chimeGap, CHIMES, cookStrength,
  createCampusLifeSfx, createModule, downpour, GATE_CLOSE_S, LifeSfxEngine, LOOP_RATE, LOOPS, makeLoop, MODULE_NAME, nearest, numbers, RECIPES, SETTLE_S,
  SHELTER_RADIUS_M, SHELTER_SITES, STALL_RADIUS_M, STALL_SITES, VIEW_RADIUS_M, VIEW_SITES, WIND_BAND_HZ, windStrength,
  type BedName, type CampusLifeSfxOptions, type CampusLifeSfxStats, type LifeAudioContext, type Spot,
} from '../../src/audio/campus_life_sfx/index.ts';
import { radioState } from '../../src/audio/cues.ts';
import type { Services } from '../../src/contracts/loop.ts';
import * as shelters from '../../src/places/anam_bus_shelters/sites.ts';
import * as stalls from '../../src/places/anam_food_stalls/sites.ts';
import * as views from '../../src/places/campus_viewpoints/sites.ts';
import { settings } from '../../src/ui/settings.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIR = ROOT + 'src/audio/campus_life_sfx/';
const BROKEN = [NaN, Infinity, -Infinity];

// ---- a strict stand-in for Web Audio

interface Event { kind: 'set' | 'line' | 'curve'; value: number; time: number }
class Param {
  writes = 0;
  events: Event[] = [];
  base: number;
  readonly name: string;
  readonly clock: () => number;
  readonly min: number;
  readonly max: number;
  constructor(name: string, clock: () => number, base: number, min: number, max: number) {
    this.name = name;
    this.clock = clock;
    this.base = base;
    this.min = min;
    this.max = max;
  }
  check(v: number, t = 0): void {
    this.writes++;
    assert.ok(typeof v === 'number' && Number.isFinite(v), this.name + ' got ' + v);
    assert.ok(v >= this.min && v <= this.max, this.name + ' out of range: ' + v);
    assert.ok(typeof t === 'number' && Number.isFinite(t) && t >= 0, this.name + ' got the time ' + t);
  }
  get value(): number { return this.at(this.clock()); }
  set value(v: number) { this.check(v); this.base = v; this.events = []; }
  setValueAtTime(v: number, t: number): void { this.push('set', v, t); }
  linearRampToValueAtTime(v: number, t: number): void { this.push('line', v, t); }
  exponentialRampToValueAtTime(v: number, t: number): void { assert.ok(v > 0, this.name + ' cannot bend to ' + v); this.push('curve', v, t); }
  setTargetAtTime(): void { assert.fail('not used: it never reaches 0'); }
  cancelScheduledValues(t: number): void { this.check(this.min, t); this.events = this.events.filter((e) => e.time < t); }
  push(kind: Event['kind'], value: number, time: number): void {
    this.check(value, time);
    const last = this.events.at(-1);
    assert.ok(!last || time >= last.time - 1e-9, this.name + ' was written out of order');
    this.events.push({ kind, value, time });
  }
  at(t: number): number {
    let v = this.base;
    let from = 0;
    for (const e of this.events) {
      if (e.time <= t) {
        v = e.value;
        from = e.time;
        continue;
      }
      const part = (t - from) / (e.time - from);
      return e.kind === 'line' ? v + (e.value - v) * part : e.kind === 'curve' && v > 0 ? v * (e.value / v) ** part : v;
    }
    return v;
  }
}

type Kind = 'gain' | 'filter' | 'oscillator' | 'source' | 'panner' | 'speakers';
class Node {
  readonly kind: Kind;
  readonly outs = new Set<Node | Param>();
  dropped = false;
  started = -1;
  stopped = -1;
  type = '';
  loop = false;
  buffer: { name?: string } | null = null;
  onended: (() => void) | null = null;
  gain!: Param; frequency!: Param; Q!: Param; pan!: Param; playbackRate!: Param;
  constructor(kind: Kind) { this.kind = kind; }
  connect(to: Node | Param): Node | Param { this.outs.add(to); return to; }
  disconnect(): void { this.outs.clear(); this.dropped = true; }
  start(t = 0, offset = 0): void { assert.ok(this.started < 0 && Number.isFinite(t) && t >= 0 && Number.isFinite(offset) && offset >= 0); this.started = t; }
  stop(t = 0): void { assert.ok(this.started >= 0 && Number.isFinite(t) && t >= 0); this.stopped = t; }
}

class FakeAudio {
  currentTime = 0;
  sampleRate = 48000;
  state: AudioContextState = 'suspended';
  /** The browser refuses to start the sound while this is set. */
  held = false;
  resumes = 0;
  closes = 0;
  buffers = 0;
  bytes = 0;
  bad = 0;
  readonly nodes: Node[] = [];
  readonly params: Param[] = [];
  readonly destination = new Node('speakers');
  private readonly clock = (): number => this.currentTime;
  private make(kind: Kind, params: Record<string, [number, number, number]> = {}): Node {
    assert.equal(this.state, 'running', 'a node was made while the context slept');
    const n = new Node(kind);
    for (const [k, [base, min, max]] of Object.entries(params)) {
      const p = new Param(kind + '.' + k, this.clock, base, min, max);
      this.params.push(p);
      (n as unknown as Record<string, Param>)[k] = p;
    }
    this.nodes.push(n);
    return n;
  }
  createGain(): Node { return this.make('gain', { gain: [1, 0, 1000] }); }
  createBiquadFilter(): Node { return this.make('filter', { frequency: [350, 1, 24000], Q: [1, 0.0001, 30] }); }
  createOscillator(): Node { return this.make('oscillator', { frequency: [440, 0.001, 24000] }); }
  createBufferSource(): Node { return this.make('source', { playbackRate: [1, 0.5, 2] }); }
  createStereoPanner(): Node { return this.make('panner', { pan: [0, -1, 1] }); }
  createBuffer(channels: number, length: number, rate: number): object {
    assert.equal(channels, 1);
    assert.equal(rate, LOOP_RATE);
    this.buffers++;
    this.bytes += length * 4;
    return { length, copyToChannel: (x: Float32Array) => { for (const v of x) if (!Number.isFinite(v) || Math.abs(v) > 1) this.bad++; } };
  }
  async resume(): Promise<void> { this.resumes++; if (this.state !== 'closed' && !this.held) this.state = 'running'; }
  async suspend(): Promise<void> { this.state = 'suspended'; }
  async close(): Promise<void> { this.closes++; this.state = 'closed'; }
  /** Moves the clock, and ends what has been told to stop. */
  pass(dt: number): void {
    if (this.state !== 'running') return;
    this.currentTime += dt;
    for (const n of this.nodes) if (n.kind === 'oscillator' && n.stopped >= 0 && n.stopped <= this.currentTime && n.onended) {
      const f = n.onended;
      n.onended = null;
      f();
    }
  }
  get alive(): Node[] { return this.nodes.filter((n) => !n.dropped); }
  /** Product of all gains from a node to the speakers, now. */
  path(from: Node): number {
    if (from === this.destination) return 1;
    let g = 0;
    for (const o of from.outs) if (o instanceof Node) g += this.path(o);
    return g * (from.kind === 'gain' ? from.gain.value : 1);
  }
  /** Loudest source at the speakers. */
  get output(): number { return Math.max(0, ...this.alive.filter((n) => n.started >= 0).map((n) => this.path(n))); }
  /** The panner behind each source that is heard. */
  get pans(): number[] { return this.alive.filter((n) => n.kind === 'panner').map((n) => n.pan.value); }
  get notes(): Node[] { return this.nodes.filter((n) => n.kind === 'oscillator' && n.type === 'triangle'); }
  get writes(): number { return this.params.reduce((n, p) => n + p.writes, 0); }
  get port(): LifeAudioContext { return this as unknown as LifeAudioContext; }
}

// ---- a small game

const AWAY = { x: 900, z: 900 };
/** mix, muffle, duck, volume and gate */
const FIXED = 5;
const stall = (id: string) => STALL_SITES.find((q) => q.id === id)!;
const shelter = (id: string) => SHELTER_SITES.find((q) => q.id === id)!;
const TOAST = stall('toast_main_gate'), TENT = stall('tent_anam_station'), HOSPITAL = shelter('anam_hospital'), OGEORI = shelter('anam_ogeori'), RIDGE = VIEW_SITES[4]!;

function world(options: CampusLifeSfxOptions = {}) {
  const audio = new FakeAudio();
  let made = 0;
  const me = { id: 1, archetype: 'student', position: { x: 0, y: 10, z: 0 }, vehicle: null as number | null };
  const ride = { id: 9, archetype: 'sedan' };
  const env = { night: 0, rain: 0, weather: 'clear', clockMinutes: 730, timeScale: 1 };
  const hud = { screen: 'playing', subtitle: null as object | null };
  const ground = { y: 10, surface: 'stone', placeId: null as string | null };
  const camera = { position: { x: 0, y: 12, z: 0 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 12, 0, 1] } };
  const physics = new Proxy({}, { get() { assert.fail('the physics must not be asked'); } });
  const scene = { userData: {} as Record<string, unknown>, children: [] as unknown[], add() { assert.fail('nothing may be drawn'); } };
  const s = {
    environment: env, hud, camera, scene, physics, world: { ground: () => ground }, places: { get: () => null },
    entities: { playerId: 1, get: (id: number) => (id === 1 ? me : id === 9 ? ride : null) },
  } as unknown as Services;
  const module = createCampusLifeSfx(s, { createContext: () => { made++; return audio.port; }, startImmediately: true, ...options });
  let tick = 0;
  const step = (dt = 1 / 30): void => {
    audio.pass(dt);
    env.clockMinutes = (env.clockMinutes + dt * env.timeScale) % 1440;
    module.frame!.ui!({ frameDt: dt, alpha: 0, tick: tick++ });
  };
  const run = (seconds: number, dt = 1 / 30): void => { for (let i = 0, n = Math.round(seconds / dt); i < n; i++) step(dt); };
  const to = (x: number, z: number): void => {
    me.position.x = camera.position.x = x;
    me.position.z = camera.position.z = z;
  };
  return { audio, s, me, ride, env, hud, ground, camera, scene, module, step, run, to, get made() { return made; }, get stats() { return scene.userData.campusLifeSfxStats as CampusLifeSfxStats; } };
}
type World = ReturnType<typeof world>;

async function game(f: (w: World) => void | Promise<void>, options: CampusLifeSfxOptions = {}): Promise<void> {
  const radio = { ...radioState.now };
  const { master, ambience } = settings.now;
  radioState.set({ station: 0, onPhone: false });
  const w = world(options);
  await w.module.init();
  w.to(AWAY.x, AWAY.z);
  try { await f(w); } finally {
    w.module.dispose();
    radioState.set(radio);
    settings.set('master', master);
    settings.set('ambience', ambience);
  }
  assert.equal(w.audio.bad, 0);
}

/** A page with the few things that the module asks for. */
async function withPage(f: (page: { hidden: boolean; captions: object[]; show(): void }, on: Map<string, Set<() => void>>) => Promise<void>): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  const had = { document: g.document, add: g.addEventListener, remove: g.removeEventListener };
  const on = new Map<string, Set<() => void>>();
  const add = (type: string, h: () => void): void => { (on.get(type) ?? on.set(type, new Set()).get(type)!).add(h); };
  const remove = (type: string, h: () => void): void => { on.get(type)?.delete(h); };
  const page = {
    hidden: false, captions: [] as object[], addEventListener: add, removeEventListener: remove,
    getElementsByClassName: (name: string) => { assert.equal(name, 'cv-root'); return page.captions; },
    show(): void { for (const h of on.get('visibilitychange') ?? []) h(); },
  };
  Object.assign(g, { document: page, addEventListener: add, removeEventListener: remove });
  try { await f(page, on); } finally {
    for (const [k, v] of [['document', had.document], ['addEventListener', had.add], ['removeEventListener', had.remove]] as const) if (v === undefined) delete g[k]; else g[k] = v;
  }
  assert.equal([...on.values()].reduce((n, q) => n + q.size, 0), 0, 'all listeners are gone');
}

/** The four beds: where they sound, how far, and in which weather. */
const LAYERS: readonly { bed: BedName; sites: readonly Spot[]; radius: number; night: number; rain: number }[] = [
  { bed: 'stall', sites: STALL_SITES, radius: 22, night: 1, rain: 0 },
  { bed: 'wind', sites: VIEW_SITES, radius: 28, night: 0, rain: 0 },
  { bed: 'glass', sites: SHELTER_SITES, radius: 16, night: 0, rain: 1 },
  { bed: 'canvas', sites: STALL_SITES, radius: 16, night: 0, rain: 1 },
];

// ---- 1. places

test('01. stalls, shelters and viewpoints are the lists of the modules that draw them, and no coordinate is copied', () => {
  assert.equal(STALL_SITES, stalls.STALL_SITES);
  assert.equal(SHELTER_SITES, shelters.SHELTER_SITES);
  assert.equal(VIEW_SITES, views.VIEW_SITES);
  assert.deepEqual([STALL_SITES.length, SHELTER_SITES.length, VIEW_SITES.length], [5, 6, 5]);
  const code = readdirSync(DIR).map((f) => readFileSync(DIR + f, 'utf8')).join('\n');
  for (const q of [...STALL_SITES, ...SHELTER_SITES, ...VIEW_SITES]) {
    assert.ok(Number.isFinite(q.x) && Number.isFinite(q.z), q.id);
    assert.ok(!code.includes(q.id), q.id + ' is written down in the module');
    for (const v of [q.x, q.z]) if (Math.abs(v) > 100) assert.ok(!code.includes(String(Math.abs(v))), String(v));
  }
});

test('02. the radii are 22, 18, 28 and 16 m, and two places of one list are never in reach together', () => {
  assert.deepEqual([STALL_RADIUS_M, SHELTER_RADIUS_M, VIEW_RADIUS_M, CANOPY_RADIUS_M], [22, 18, 28, 16]);
  for (const [sites, r] of [[STALL_SITES, 22], [SHELTER_SITES, 18], [VIEW_SITES, 28]] as const) for (const a of sites) for (const b of sites) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2 * r, a.id + ' ' + b.id);
  for (const [i, q] of STALL_SITES.entries()) assert.equal(nearest(STALL_SITES, q.x + 21.9, q.z, 22), i);
  assert.equal(nearest(STALL_SITES, TOAST.x + 22, TOAST.z, 22), -1);
  for (const v of BROKEN) assert.equal(nearest(VIEW_SITES, v, 0, 28), -1);
});

test('03. every bed is loudest at its place, gets softer all the way and is 0 from its radius on', () => game((w) => {
  for (const { bed, sites, radius, night, rain } of LAYERS) for (const q of sites) {
    Object.assign(w.env, { night, rain });
    let before = Infinity;
    for (let d = 0; d < radius; d += 0.5) {
      w.to(q.x + d, q.z);
      w.stats.calm = 0;
      w.step(0);
      const v = w.stats[bed];
      assert.ok(v > 0 && v < before && v <= 1, bed + ' ' + q.id + ' ' + d);
      before = v;
    }
    assert.ok(before < 0.02, bed + ' fades out');
    for (const d of [radius, radius + 0.01, radius + 60]) { w.to(q.x + d, q.z); w.step(0); assert.equal(w.stats[bed], 0, bed + ' ' + d); }
  }
}));

test('04. the output follows: heard at each of the 16 places, exactly 0 out of reach, and the nodes leave', () => game((w) => {
  for (const { bed, sites, radius, night, rain } of LAYERS) for (const q of sites) {
    Object.assign(w.env, { night, rain });
    w.to(q.x + 2, q.z);
    w.run(2.5);
    const near = w.audio.output;
    assert.ok(w.stats[bed] > 0.3 && near > 0.02, bed + ' ' + q.id + ' ' + near);
    w.to(q.x + radius * 0.75, q.z);
    w.run(1);
    assert.ok(w.audio.output < near, bed + ' is softer far away');
    w.to(AWAY.x, AWAY.z);
    w.run(0.9);
    assert.equal(w.audio.output, 0);
    assert.equal(w.stats.beds, 0);
    assert.equal(w.audio.alive.length, FIXED);
  }
  assert.ok(w.audio.nodes.filter((n) => n.kind === 'source').every((n) => n.stopped >= 0 && n.buffer === null));
}));

test('05. left and right follow the camera in all four beds', () => game((w) => {
  for (const { bed, sites, night, rain } of LAYERS) {
    const q = sites.at(-1)!;
    Object.assign(w.env, { night, rain });
    const pan = (dx: number, dz: number, x: number, z: number): number => {
      w.to(AWAY.x, AWAY.z);
      w.run(1);
      w.camera.matrixWorld.elements[0] = x;
      w.camera.matrixWorld.elements[2] = z;
      w.to(q.x + dx, q.z + dz);
      w.run(1.5);
      const near = w.audio.pans;
      assert.ok(near.length >= 1, bed);
      return near[0]!;
    };
    assert.ok(pan(-10, 0, 1, 0) > 0.5, bed + ' on the right');
    assert.ok(pan(10, 0, 1, 0) < -0.5, bed + ' on the left');
    assert.ok(pan(-10, 0, -1, 0) < -0.5, bed + ' turns with the camera');
    assert.ok(Math.abs(pan(0, 10, 1, 0)) < 0.05, bed + ' ahead');
    assert.ok(Math.abs(pan(1, 0, 1, 0)) < 0.2, bed + ' close by is wide');
  }
  const out = { x: 5, z: 5 };
  for (const v of BROKEN) { aim(out, [v, 0, 0]); assert.deepEqual(out, { x: 0, z: 0 }); }
  aim(out, null);
  assert.deepEqual(out, { x: 0, z: 0 });
}));

// ---- 2. night and rain

test('06. stalls cook from night 0.25 on, and by day only for guests on foot', () => {
  assert.equal(cookStrength(0.249, 0, false), 0);
  assert.ok(cookStrength(0.25, 0, false) > 0.5);
  assert.equal(cookStrength(1, 0, false), 1);
  assert.ok(cookStrength(0, 0, true) > 0.3 && cookStrength(0, 0, true) < cookStrength(0.25, 0, true));
  for (let n = 0.25; n < 1; n += 0.05) assert.ok(cookStrength(n + 0.05, 0, true) >= cookStrength(n, 0, true));
  for (const v of BROKEN) { assert.equal(cookStrength(v, 0, true), 0); assert.equal(cookStrength(1, v, true), 0); assert.equal(windStrength(v), 0); assert.equal(canopyStrength(v), 0); assert.equal(downpour(v), 0); }
});

test('07. in the game: by day a driver passes a silent stall, a walker hears it, and at night both do', () => game((w) => {
  w.to(TOAST.x + 4, TOAST.z);
  w.me.vehicle = 9;
  w.run(2);
  assert.equal(w.stats.stall, 0);
  assert.equal(w.audio.output, 0);
  w.me.vehicle = null;
  w.run(2);
  const day = w.audio.output;
  assert.ok(day > 0);
  w.env.night = 1;
  w.run(2);
  const night = w.audio.output;
  assert.ok(night > day * 1.5);
  w.me.vehicle = 9;
  w.run(2);
  assert.ok(w.stats.stall > 0 && w.audio.output < night);
}));

test('08. a downpour of 0.7 and more takes more than half of the cooking away', () => game((w) => {
  assert.ok(cookStrength(1, 0.4, true) === 1 && cookStrength(1, 0.7, true) <= 0.41 && cookStrength(1, 1, true) > 0);
  w.env.night = 1;
  w.to(TOAST.x + 4, TOAST.z);
  w.run(1);
  const dry = w.stats.stall;
  w.env.rain = 0.7;
  w.run(1);
  assert.ok(w.stats.stall < dry * 0.45 && w.stats.stall > 0);
}));

test('09. a stall is a griddle, single splashes and broth: high band-passed noise above low bubbles', () => {
  const [hiss, crackle, broth] = RECIPES.stall.layers;
  assert.deepEqual([hiss!.loop, crackle!.loop, broth!.loop], ['hiss', 'crackle', 'broth']);
  assert.ok(hiss!.filter.type === 'bandpass' && hiss!.filter.hz > 4000 && crackle!.filter.type === 'highpass' && broth!.filter.type === 'lowpass');
  // Mean pitch, weighted by energy: bubbles lie below 900 Hz, splashes far above.
  const pitch = (name: 'broth' | 'crackle'): number => {
    const x = makeLoop(name, 3);
    let slope = 0, energy = 0;
    for (let i = 1; i < x.length; i++) { slope += (x[i]! - x[i - 1]!) ** 2; energy += x[i]! ** 2; }
    return (LOOP_RATE / (2 * Math.PI)) * Math.sqrt(slope / energy);
  };
  assert.ok(pitch('broth') < 900, String(pitch('broth')));
  assert.ok(pitch('crackle') > 2000, String(pitch('crackle')));
});

test('10. the wind sweeps through 250 to 900 Hz and never leaves it, slowly', () => game((w) => {
  assert.deepEqual(WIND_BAND_HZ, [250, 900]);
  w.to(RIDGE.x, RIDGE.z);
  w.run(1);
  const bands = w.audio.alive.filter((n) => n.kind === 'filter' && n.type === 'bandpass');
  assert.equal(bands.length, 2);
  for (const f of bands) {
    const depths = w.audio.alive.filter((n) => n.kind === 'gain' && n.outs.has(f.frequency));
    const sum = depths.reduce((n, d) => n + d.gain.value, 0);
    assert.ok(depths.length >= 2 && Math.abs(f.frequency.value - sum - 250) < 1e-6 && Math.abs(f.frequency.value + sum - 900) < 1e-6);
    for (const d of depths) for (const o of w.audio.alive) if (o.kind === 'oscillator' && o.outs.has(d)) assert.ok(o.frequency.value < 0.2, 'slow');
  }
  assert.deepEqual(RECIPES.wind.layers.map((l) => l.loop), ['pink', 'brown']);
}));

test('11. the wind is a little clearer for somebody who stands still', () => game((w) => {
  let x = RIDGE.x;
  for (let i = 0; i < 90; i++) { x += i % 60 < 30 ? 0.06 : -0.06; w.to(x, RIDGE.z); w.step(); }
  const walking = w.stats.wind;
  assert.equal(w.stats.calm, 0);
  w.run(2.5);
  assert.equal(w.stats.calm, 1);
  assert.ok(w.stats.wind > walking * 1.15 && w.stats.wind < walking * 1.45, walking + ' ' + w.stats.wind);
}));

test('12. it is just as clear while the caption of a view is on the page', () => withPage(async (page) => {
  await game((w) => {
    let x = RIDGE.x;
    const walk = (): void => { for (let i = 0; i < 60; i++) { x += i < 30 ? 0.06 : -0.06; w.to(x, RIDGE.z); w.step(); } };
    walk();
    assert.equal(w.stats.calm, 0);
    page.captions.push({});
    walk();
    assert.equal(w.stats.calm, 1);
    page.captions.length = 0;
    walk();
    assert.equal(w.stats.calm, 0);
  });
}));

test('13. drops fall on glass and cloth from rain 0.12 on, and get denser', () => game((w) => {
  assert.equal(CANOPY_RAIN_START, 0.12);
  for (const [bed, q] of [['glass', HOSPITAL], ['canvas', TOAST]] as const) {
    w.to(q.x + 3, q.z);
    w.env.rain = 0.119;
    w.run(1.5);
    assert.equal(w.stats[bed], 0);
    w.env.rain = 0.12;
    w.run(2);
    const drizzle = w.stats[bed];
    const dense = w.audio.alive.filter((n) => n.kind === 'source').map((n) => w.audio.path(n)).filter((g) => g === 0).length;
    assert.ok(drizzle > 0 && dense >= 1, 'the dense patter waits for a shower');
    w.env.rain = 1;
    w.run(2);
    assert.ok(w.stats[bed] > drizzle * 2);
    assert.ok(w.audio.alive.filter((n) => n.kind === 'source').every((n) => w.audio.path(n) > 0));
    w.env.rain = 0;
    w.run(1.5);
    assert.equal(w.stats[bed], 0);
  }
}));

test('14. between the tent and the shelter of 안암역 both roofs are heard, each from its side', () => game((w) => {
  const s = shelter('anam_station');
  w.env.rain = 1;
  w.to((TENT.x + s.x) / 2, (TENT.z + s.z) / 2);
  w.run(2.5);
  assert.ok(w.stats.glass > 0.3 && w.stats.canvas > 0.3 && w.stats.stall > 0);
  assert.equal(w.stats.beds, 3);
  assert.ok(Math.min(...w.audio.pans) < -0.3 && Math.max(...w.audio.pans) > 0.3);
}));

// ---- 3. chimes

/** Times at which chimes begin during a stay, seconds. */
function listen(w: World, seconds: number): number[] {
  const at: number[] = [];
  let n = w.stats.chimes;
  for (let t = 0; t < seconds; t += 0.05) {
    w.step(0.05);
    if (w.stats.chimes > n) { n = w.stats.chimes; at.push(t); }
  }
  return at;
}

test('15. a shelter chimes every 35 to 65 seconds, unevenly, and the same way in every game', () => game((w) => {
  const stay = (): number[] => { w.module.reset!(1); w.env.clockMinutes = 730; w.to(HOSPITAL.x + 2, HOSPITAL.z); return listen(w, 1200); };
  const a = stay();
  assert.ok(a.length >= 18 && a.length <= 35, String(a.length));
  const gaps = a.slice(1).map((t, i) => t - a[i]!);
  assert.ok(gaps.every((g) => g >= CHIME_GAP_S[0] - 0.11 && g <= CHIME_GAP_S[1] + 0.11), gaps.join());
  assert.ok(Math.max(...gaps) - Math.min(...gaps) > 8, 'uneven');
  assert.deepEqual(stay(), a);
}));

test('16. nobody is greeted by a chime: at least 5 seconds pass after every arrival, at every shelter', () => game((w) => {
  assert.equal(SETTLE_S, 5);
  const rng = numbers(8);
  let heard = 0;
  for (let i = 0; i < 90; i++) {
    const q = SHELTER_SITES[i % 6]!;
    w.to(AWAY.x, AWAY.z);
    listen(w, 3 + rng() * 30);
    w.to(q.x + rng() * 8, q.z);
    const at = listen(w, 25);
    if (at.length) { heard++; assert.ok(at[0]! >= SETTLE_S - 0.11, q.id + ' ' + at[0]); }
  }
  assert.ok(heard > 15, 'passers-by do hear a chime now and then: ' + heard);
}));

test('17. chimes leave the full hour to the bells of campus_ambience and campus_clocks', () => game((w) => {
  assert.ok(bellsNear(720, 1) && bellsNear(720 + BELLS_AFTER_S - 0.1, 1) && bellsNear(716.1, 1) && !bellsNear(740, 1) && !bellsNear(715, 1));
  for (const v of [...BROKEN, 0, -1]) assert.equal(bellsNear(720, v), false);
  assert.equal(bellsNear(NaN, 1), false);
  assert.equal(bellsNear(720, 60), false, 'an hour per second leaves no other choice');
  const rng = numbers(4);
  for (let i = 0; i < 3000; i++) {
    const clock = rng() * 1440, gap = chimeGap(rng, clock, 1);
    assert.ok(gap >= 35 && gap <= 65 && !bellsNear(clock + gap, 1), clock + ' ' + gap);
  }
  for (const v of BROKEN) { const gap = chimeGap(rng, v, v); assert.ok(gap >= 35 && gap <= 65); }
  w.to(OGEORI.x + 2, OGEORI.z);
  let n = 0;
  for (let i = 0; i < 24000; i++) {
    // Somebody sets the clock now and then.
    if (i % 1700 === 0) w.env.clockMinutes = 719;
    w.step(0.05);
    if (w.stats.chimes > n) { n = w.stats.chimes; assert.equal(bellsNear(w.env.clockMinutes, 1), false, String(w.env.clockMinutes)); }
  }
  assert.ok(n > 15);
}));

test('18. a chime is two or three notes of sine and triangle, very soft, and ends at 0', () => {
  assert.deepEqual(CHIMES.map((c) => c.length), [2, 3]);
  assert.ok(CHIME_LEVEL <= 0.1);
  for (const [i, notes] of CHIMES.entries()) {
    const a = new FakeAudio();
    a.state = 'running';
    const e = new LifeSfxEngine(a.port, 1);
    e.setVolumes(1, 1);
    e.setOpen(true);
    a.pass(1);
    assert.ok(e.chime(i, 1, -0.4));
    assert.equal(e.chime(i, 1, 0), false, 'one at a time');
    const voices = a.nodes.filter((n) => n.kind === 'oscillator');
    assert.deepEqual(voices.map((n) => n.type), notes.flatMap(() => ['sine', 'triangle']));
    assert.deepEqual(a.pans, [-0.4]);
    const end = Math.max(...voices.map((n) => n.stopped));
    assert.ok(end - a.currentTime < 3);
    let top = 0;
    for (let t = a.currentTime; t < end; t += 0.002) { a.currentTime = t; top = Math.max(top, voices.reduce((n, v) => n + (t >= v.started && t < v.stopped ? a.path(v) : 0), 0)); }
    assert.ok(top > 0.05 && top < 0.2, String(top));
    a.currentTime = end - 0.001;
    assert.equal(a.output, 0);
    a.pass(0.1);
    assert.equal(e.chiming, false);
    assert.ok(voices.every((n) => n.dropped));
    for (const v of BROKEN) assert.equal(e.chime(0, v, v), false);
    assert.equal(e.chime(9, 1, 0), false);
    e.dispose();
  }
});

test('19. the chime is heard within 18 m only, softer far away, and from its side', () => game((w) => {
  w.to(OGEORI.x + 18, OGEORI.z);
  assert.equal(listen(w, 200).length, 0);
  assert.equal(w.made, 0, 'and nothing was started for it');
  const loud = (d: number): number => {
    w.module.reset!(1);
    w.to(OGEORI.x + d, OGEORI.z);
    const from = w.audio.nodes.length;
    let top = 0;
    for (let i = 0; i < 3000 && !(top > 0 && w.audio.output === 0); i++) { w.step(); top = Math.max(top, w.audio.output); }
    assert.ok(w.audio.nodes.slice(from).filter((n) => n.kind === 'panner').every((n) => n.pan.base < 0), 'on the left');
    return top;
  };
  const near = loud(1), far = loud(12);
  assert.ok(near > far * 3 && far > 0, near + ' ' + far);
}));

// ---- 4. silence

/** A place where cooking, both roofs and the chime are heard. */
const loudPlace = (w: World): void => { w.env.night = 1; w.env.rain = 0.5; w.to(TENT.x + 4, TENT.z); w.run(3); assert.ok(w.audio.output > 0.02 && w.stats.beds === 3); };
const silentWithin = (w: World, why: string): void => { w.run(GATE_CLOSE_S + 0.15, 0.02); assert.equal(w.audio.output, 0, why); assert.equal(w.stats.open, false, why); w.run(5); assert.equal(w.audio.output, 0, why); };

test('20. title, pause, map and credits: the output is exactly 0, and the context goes to rest', () => game((w) => {
  for (const screen of ['title', 'paused', 'map', 'credits', 'something new']) {
    w.hud.screen = 'playing';
    loudPlace(w);
    w.hud.screen = screen;
    silentWithin(w, screen);
    assert.equal(w.audio.state, 'suspended', screen);
    assert.equal(w.audio.alive.length, FIXED);
  }
  for (const screen of ['phone', 'result']) { w.hud.screen = screen; w.run(3); assert.ok(w.audio.output > 0.02, screen); }
}));

test('21. indoors the output is exactly 0', () => game((w) => {
  loudPlace(w);
  w.ground.surface = 'indoor';
  silentWithin(w, 'indoor');
  w.ground.surface = 'stone';
  w.run(3);
  assert.ok(w.audio.output > 0.02, 'back in the street');
}));

test('22. with master or ambience at 0 the output is exactly 0 and the context rests; both count as squares', () => game((w) => {
  settings.set('master', 1);
  settings.set('ambience', 1);
  loudPlace(w);
  const full = w.audio.output;
  settings.set('ambience', 0.5);
  w.run(1);
  assert.ok(Math.abs(w.audio.output / full - 0.25) < 0.01);
  for (const slider of ['master', 'ambience'] as const) {
    settings.set(slider, 0);
    silentWithin(w, slider);
    assert.equal(w.audio.state, 'suspended');
    settings.set(slider, 1);
    w.run(3);
    assert.ok(w.audio.output > 0);
  }
}));

test('23. a hidden tab is silent at once, also without another frame, and wakes with the next one', () => withPage(async (page) => {
  await game((w) => {
    loudPlace(w);
    page.hidden = true;
    page.show();
    assert.equal(w.audio.output, 0);
    assert.equal(w.audio.state, 'suspended');
    w.run(4);
    assert.equal(w.stats.open, false);
    assert.equal(w.audio.output, 0);
    assert.equal(w.audio.state, 'suspended');
    page.hidden = false;
    page.show();
    w.run(3);
    assert.equal(w.audio.state, 'running');
    assert.ok(w.audio.output > 0.02);
  });
}));

// ---- 5. ducking

test('24. a radio programme, talk and vehicles step in front', () => game((w) => {
  w.env.night = 1;
  w.to(TOAST.x + 3, TOAST.z);
  const level = (): number => { w.run(1.5); return w.audio.output; };
  const tone = (): number => w.audio.nodes[1]!.frequency.value;
  const free = level();
  const ratio = (): number => level() / free;
  assert.equal(tone(), 18000);
  w.scene.userData.anamFmDjStats = { heard: true };
  assert.ok(Math.abs(ratio() - 0.25) < 0.01, 'DJ');
  assert.ok(tone() < 3000);
  w.scene.userData.anamFmDjStats = { heard: false };
  assert.ok(Math.abs(ratio() - 1) < 0.01);
  radioState.set({ station: 1, onPhone: true });
  assert.ok(Math.abs(ratio() - 0.25) < 0.01, 'the older radio on the phone');
  radioState.set({ station: 0, onPhone: false });
  w.hud.subtitle = { speaker: '학생', text: '안녕', untilTick: 9 };
  assert.ok(Math.abs(ratio() - 0.65) < 0.01, 'talk');
  w.hud.subtitle = null;
  w.me.vehicle = 9;
  assert.ok(Math.abs(ratio() - 0.55) < 0.01, 'car');
  assert.ok(tone() < 3000, 'closed windows');
  w.ride.archetype = 'scooter';
  assert.ok(Math.abs(ratio() - 0.8) < 0.01, 'open ride');
  radioState.set({ station: 1 });
  assert.ok(Math.abs(ratio() - 0.2) < 0.01, 'a ride with its radio on');
  w.ride.archetype = 'tiger';
  assert.ok(Math.abs(ratio() - 1) < 0.01, 'the tiger has neither');
}));

// ---- 6. the context

test('25. nothing is made at the start, on the title or away from every place', () => withPage(async (_, on) => {
  await game((w) => {
    w.to(TOAST.x, TOAST.z);
    w.env.night = 1;
    w.run(3);
    assert.equal(w.made, 0, 'before the first key or click');
    assert.equal(w.stats.state, 'waiting');
    w.hud.screen = 'title';
    for (const f of on.get('pointerdown')!) f();
    w.run(3);
    assert.equal(w.made, 0, 'on the title');
    w.hud.screen = 'playing';
    w.to(AWAY.x, AWAY.z);
    w.run(3);
    assert.equal(w.made, 0, 'out of reach');
    assert.equal(w.audio.nodes.length + w.audio.buffers + w.audio.resumes, 0);
    w.to(TOAST.x, TOAST.z);
    w.run(3);
    assert.equal(w.made, 1);
    assert.ok(w.audio.output > 0);
  }, { startImmediately: false });
}));

test('26. a context that the browser holds back gets no node and no buffer, and one resume() per second', async () => {
  await game(async (w) => {
    w.audio.held = true;
    w.env.night = 1;
    w.to(TENT.x + 6, TENT.z);
    w.run(100);
    await Promise.resolve();
    assert.equal(w.made, 1);
    assert.equal(w.audio.nodes.length + w.audio.buffers + w.audio.writes, 0);
    assert.ok(w.audio.resumes >= 95 && w.audio.resumes <= 102, String(w.audio.resumes));
    assert.equal(w.stats.state, 'suspended');
    assert.equal(w.stats.chimes, 0);
    w.audio.held = false;
    w.run(4);
    assert.ok(w.audio.output > 0, 'starts as soon as it may');
    assert.ok(w.stats.chimes <= 1, 'missed chimes do not pile up');
    // Interrupted from outside, for example by a phone call: the fake refuses nodes in this state.
    w.audio.held = true;
    w.audio.state = 'suspended';
    w.env.rain = 1;
    const writes = w.audio.writes;
    w.run(3);
    assert.equal(w.audio.writes, writes);
  });
});

test('27. without Web Audio everything else goes on', async () => {
  for (const createContext of [() => null, () => { throw new Error('no device'); }]) await game((w) => {
    w.env.rain = 1;
    w.to(TENT.x + 6, TENT.z);
    w.run(200, 0.1);
    assert.equal(w.stats.state, 'headless');
    assert.ok(w.stats.canvas > 0 && w.stats.glass > 0);
    assert.equal(w.stats.chimes + w.stats.beds, 0);
    w.module.reset!(1);
    w.run(1);
  }, { createContext });
  const bare = createModule({ hud: { screen: 'playing' } } as unknown as Services);
  await bare.init();
  bare.frame!.ui!({ frameDt: 0.016, alpha: 0, tick: 0 });
  bare.reset!(1);
  bare.dispose();
});

test('28. loops are worked out in small pieces, one piece per frame, and only those that are needed', () => game((w) => {
  w.to(HOSPITAL.x, HOSPITAL.z);
  w.run(3);
  assert.equal(w.audio.buffers, 0, 'a dry shelter needs none');
  w.env.rain = 0.5;
  let most = 0;
  for (let i = 0; i < 90; i++) { const n = w.audio.buffers; w.step(); most = Math.max(most, w.audio.buffers - n); }
  assert.equal(most, 1);
  assert.equal(w.audio.buffers, 1, 'glass');
  for (const { sites, night, rain } of LAYERS) { Object.assign(w.env, { night, rain }); w.to(sites[0]!.x, sites[0]!.z); w.run(3); }
  assert.equal(w.audio.buffers, LOOPS.length, 'each is made once');
  assert.ok(w.audio.bytes < 4_000_000, 'memory: ' + w.audio.bytes);
  for (const n of ['broth', 'glass', 'canvas'] as const) { let pieces = 0; for (const g = bakeLoop(n, 1); !g.next().done;) pieces++; assert.ok(pieces >= 3, n + ' ' + pieces); }
}));

// ---- 7. samples and levels

test('29. the loops are the same every time, finite, within -1..1, without a constant part and without a seam', () => {
  for (const n of LOOPS) {
    const a = makeLoop(n, 5);
    assert.deepEqual(a, makeLoop(n, 5));
    assert.notDeepEqual(a, makeLoop(n, 6));
    let top = 0, sum = 0, step = 0;
    for (let i = 0; i < a.length; i++) {
      assert.ok(Number.isFinite(a[i]));
      top = Math.max(top, Math.abs(a[i]!));
      sum += a[i]!;
      if (i) step = Math.max(step, Math.abs(a[i]! - a[i - 1]!));
    }
    assert.ok(top > 0.5 && top <= 0.95 + 1e-6, n + ' ' + top);
    // The pink noise is the one of campus_water_sfx, with the limit of its own test.
    assert.ok(Math.abs(sum / a.length) < (n === 'pink' ? 0.05 : 0.001), n);
    assert.ok(Math.abs(a[0]! - a.at(-1)!) <= step, n + ' clicks at the seam');
  }
});

test('30. no bed can pass 0.95, whatever its loops and swells do together', () => {
  for (const name of BEDS) {
    const r = RECIPES[name];
    const worst = r.level * r.layers.reduce((n, l) => n + 0.95 * l.gain * (1 + (l.sway?.[1] ?? 0)), 0);
    assert.ok(worst <= 0.95, name + ' ' + worst);
    assert.ok(r.layers.every((l) => l.filter.q <= 1), 'no filter rings');
  }
});

// ---- 8. broken input, repetition, disposal

test('31. broken numbers are silent, and a broken direction only loses left and right', () => game((w) => {
  for (const v of BROKEN) {
    for (const key of ['night', 'rain'] as const) { loudPlace(w); w.env[key] = v; silentWithin(w, key + ' ' + v); }
    loudPlace(w);
    for (let i = 0; i < 8; i++) { w.audio.pass(0.03); w.module.frame!.ui!({ frameDt: v, alpha: v, tick: i }); }
    assert.equal(w.audio.output, 0, 'dt ' + v);
    loudPlace(w);
    w.me.position.x = v;
    w.run(1);
    assert.ok(w.audio.output > 0.02, 'the camera stands in for the player');
    w.camera.position.z = v;
    silentWithin(w, 'nowhere ' + v);
    w.camera.position.y = 12;
    loudPlace(w);
    w.camera.matrixWorld.elements.fill(v);
    w.env.clockMinutes = w.env.timeScale = v;
    w.run(1.5);
    assert.ok(w.audio.output > 0.02);
    for (const p of w.audio.pans) assert.ok(Math.abs(p) < 1e-9);
    Object.assign(w.env, { clockMinutes: 730, timeScale: 1 });
    w.camera.matrixWorld.elements.splice(0, 3, 1, 0, 0);
  }
}));

test('32. 20 000 random frames with NaN, Infinity and extreme steps never reach an AudioParam', () => game((w) => {
  const rng = numbers(99);
  const pick = <T>(q: readonly T[]): T => q[Math.floor(rng() * q.length)]!;
  const odd = (v: number): number => (rng() < 0.05 ? pick([NaN, Infinity, -Infinity, -1e300, 1e300, -5, 1e9]) : v);
  const all = [...STALL_SITES, ...SHELTER_SITES, ...VIEW_SITES];
  const seen = { stall: 0, wind: 0, glass: 0, canvas: 0 };
  let place: Spot = all[0]!;
  for (let i = 0; i < 20000; i++) {
    if (i % 400 === 0) place = pick(all);
    if (i % 40 === 0) {
      w.to(place.x + rng() * 40 - 20, place.z + rng() * 40 - 20);
      w.env.night = rng();
      w.env.rain = rng() < 0.4 ? 0 : rng();
      w.hud.screen = pick(['playing', 'playing', 'playing', 'playing', 'phone', 'paused', 'title', 'map']);
      w.hud.subtitle = rng() < 0.2 ? {} : null;
      w.me.vehicle = rng() < 0.2 ? 9 : null;
      w.ride.archetype = pick(['sedan', 'bus', 'scooter', 'tiger', '???']);
    }
    const keep = { me: { ...w.me.position }, camera: { ...w.camera.position }, env: { ...w.env } };
    for (const p of [w.me.position, w.camera.position]) { p.x = odd(p.x); p.y = odd(p.y); p.z = odd(p.z); }
    for (const k of ['night', 'rain', 'clockMinutes', 'timeScale'] as const) w.env[k] = odd(w.env[k]);
    w.camera.matrixWorld.elements[0] = odd(rng() * 2 - 1);
    w.camera.matrixWorld.elements[2] = odd(rng() * 2 - 1);
    w.audio.pass(1 / 30);
    w.module.frame!.ui!({ frameDt: odd(1 / 30), alpha: odd(0), tick: i });
    for (const k of ['stall', 'wind', 'glass', 'canvas'] as const) { assert.ok(w.stats[k] >= 0 && w.stats[k] <= 1); if (w.stats[k] > 0) seen[k]++; }
    assert.ok(w.stats.duck > 0 && w.stats.duck <= 1 && w.stats.calm >= 0 && w.stats.calm <= 1);
    Object.assign(w.me.position, keep.me);
    Object.assign(w.camera.position, keep.camera);
    Object.assign(w.env, keep.env, { clockMinutes: (keep.env.clockMinutes + 1 / 30) % 1440 });
  }
  assert.ok(Object.values(seen).every((n) => n > 500), JSON.stringify(seen));
  assert.ok(w.audio.writes > 5000);
  for (const p of w.audio.params) assert.ok(Number.isFinite(p.value), p.name);
  assert.ok(w.audio.alive.length < 80, 'nodes do not pile up: ' + w.audio.alive.length);
}));

test('33. while nothing changes a frame makes no node and writes no value', () => game((w) => {
  w.env.night = 1;
  w.to(TOAST.x + 3, TOAST.z);
  w.run(4);
  const nodes = w.audio.nodes.length, writes = w.audio.writes;
  w.run(20);
  assert.equal(w.audio.nodes.length, nodes);
  assert.equal(w.audio.writes, writes);
}));

test('34. init(), reset() and dispose() can be repeated, and leave no node, buffer, listener or entry behind', () => withPage(async (_, on) => {
  const w = world();
  await w.module.init();
  await w.module.init();
  const listeners = [...on.values()].reduce((n, q) => n + q.size, 0);
  assert.equal(listeners, 3, 'pointer, key and tab');
  loudPlace(w);
  const stats = w.stats;
  w.module.reset!(1);
  w.module.reset!(1);
  assert.equal(w.audio.alive.length, FIXED);
  assert.equal(stats.stall + stats.glass + stats.canvas + stats.wind, 0);
  loudPlace(w);
  w.module.dispose();
  w.module.dispose();
  assert.equal(stats.state, 'disposed');
  assert.equal(w.stats, undefined);
  assert.ok(!('campusLifeSfxStats' in w.scene.userData));
  assert.equal(w.audio.closes, 1);
  assert.equal(w.audio.alive.length, 0);
  for (const n of w.audio.nodes) {
    assert.equal(n.outs.size, 0);
    assert.equal(n.onended, null);
    if (n.kind === 'source') assert.equal(n.buffer, null);
    if (n.kind === 'source' || n.kind === 'oscillator') assert.ok(n.stopped >= 0);
  }
  const count = w.audio.nodes.length;
  w.run(1);
  settings.set('master', settings.now.master);
  w.module.reset!(1);
  assert.equal(w.audio.nodes.length, count, 'a disposed module does nothing');
  w.audio.state = 'suspended';
  await w.module.init();
  loudPlace(w);
  assert.equal(w.made, 2);
  w.module.dispose();
  assert.equal(w.audio.alive.length, 0);
  const a = new FakeAudio();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 1);
  e.dispose();
  e.dispose();
  e.setOpen(true);
  e.setVolumes(1, 1);
  e.setPlace(1, 900);
  e.setBed('stall', 1, 0, 1);
  assert.equal(e.chime(0, 1, 0), false);
  assert.equal(e.beds + e.loops + a.alive.length, 0);
}));

test('35. another module that took over the entry in userData keeps it', async () => {
  const w = world();
  await w.module.init();
  const other = {};
  w.scene.userData.campusLifeSfxStats = other;
  w.module.dispose();
  assert.equal(w.scene.userData.campusLifeSfxStats, other);
});

test('36. everything also works without a stereo panner', () => game((w) => {
  (w.audio as unknown as Record<string, unknown>).createStereoPanner = undefined;
  loudPlace(w);
  w.run(90);
  assert.ok(w.stats.chimes > 0 && w.audio.output > 0.02);
}));

// ---- 9. files

test('37. no sound files, no three.js, no lights, no timers, no Math.random and no clock of the machine', () => {
  const files = readdirSync(DIR);
  assert.deepEqual(files.sort(), ['index.ts', 'mixer.ts', 'module.ts', 'sites.ts', 'synth.ts']);
  for (const f of files) assert.doesNotMatch(readFileSync(DIR + f, 'utf8'), /from 'three|PointLight|addStatic|addDynamic|s\.physics|setTimeout|setInterval|Math\.random|Date\.now|performance\.now|fetch\(|decodeAudioData|\.(mp3|ogg|wav|m4a|opus)\b/, f);
  assert.equal(MODULE_NAME, 'campus_life_sfx');
  assert.equal(createModule(world().s).name, 'campus_life_sfx');
});

test('38. the wiring patch adds one import and one entry at the end of the list, right after campusWaterSfx', () => {
  const now = readFileSync(ROOT + 'src/app/modules.ts', 'utf8');
  const file = ROOT + 'patches/w17_campus_life_sfx_wiring.patch';
  const patch = readFileSync(file, 'utf8');
  const added = patch.split('\n').filter((l) => /^\+(?!\+\+)/.test(l));
  const removed = patch.split('\n').filter((l) => /^-(?!--)/.test(l));
  assert.equal(added.length, 2);
  assert.equal(removed.length, 1);
  assert.equal(added[0], "+import { createModule as campusLifeSfx } from '../audio/campus_life_sfx/module.ts';");
  assert.ok(added[1]!.endsWith('anamFmDj, campusWaterSfx, campusLifeSfx];'));
  assert.equal(added[1]!.slice(1).replace(', campusLifeSfx]', ']'), removed[0]!.slice(1));
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  if (now.includes("from '../audio/campus_life_sfx/module.ts'")) assert.match(now, /campusWaterSfx, campusLifeSfx\b/);
  else execFileSync('git', ['apply', '--check', file], { cwd: ROOT, stdio: 'pipe' });
});
