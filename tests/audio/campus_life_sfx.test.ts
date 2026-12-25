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
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import {
  aim, bakeLoop, BEDS, BELLS_AFTER_S, bellsNear, CANOPY_RADIUS_M, CANOPY_RAIN_START, canopyStrength, CHIME_GAP_S, CHIME_LEVEL, chimeGap, CHIMES, cookStrength,
  createCampusLifeSfx, createModule, downpour, GATE_CLOSE_S, LifeSfxEngine, LOOP_RATE, LOOPS, makeLoop, MODULE_NAME, nearest, numbers, RECIPES, SETTLE_S,
  SHELTER_RADIUS_M, SHELTER_SITES, STALL_RADIUS_M, STALL_SITES, VIEW_RADIUS_M, VIEW_SITES, WIND_BAND_HZ, windStrength,
  type BedName, type CampusLifeSfxOptions, type CampusLifeSfxStats, type LifeAudioContext, type Spot,
} from '../../src/audio/campus_life_sfx/index.ts';
import {
  BAND_BOOTH, between, BIKE_RADIUS_M, BIKE_STATIONS, bikeStrength, BOOTH_RADIUS_M, BOOTH_SITES, CHEER_BOOTH, EXIT_RADIUS_M, EXIT_SITES, EXIT_SPOTS, fairStrength,
  BIKE_SPOTS, BOOTH_SPOTS, EXIT_STATION, NIGHT_TRAINS, PATIO_SPOTS, PATIO_RADIUS_M, PATIO_SITES, patioStrength, PENTATONIC_HZ, SHOT_GAP_S, SHOT_NAMES, SHOTS, STATIONS, TRAIN_ARRIVES_S, TRAIN_BAND_HZ, TRAIN_GAP_S,
  TRAIN_PASS_S, trainService, trainSwell, type ShotName,
} from '../../src/audio/campus_life_sfx/index.ts';
import { radioState } from '../../src/audio/cues.ts';
import type { Services } from '../../src/contracts/loop.ts';
import * as shelters from '../../src/places/anam_bus_shelters/sites.ts';
import * as patios from '../../src/places/anam_cafe_patios/sites.ts';
import * as stalls from '../../src/places/anam_food_stalls/sites.ts';
import * as exits from '../../src/places/anam_subway_craft/sites.ts';
import * as bikes from '../../src/places/campus_bike_stations/sites.ts';
import * as fair from '../../src/places/campus_club_fair/sites.ts';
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

// ---- 10. trains below the subway exits, café terraces, the club fair and bike stations

const NOON = 750, DEEP_NIGHT = 180;
const at = <T extends Spot>(list: readonly T[], id: string): T => list.find((q) => q.id === id)!;
const CHEER = at(BOOTH_SITES, 'cheer'), BAND = at(BOOTH_SITES, 'band'), PHOTO = at(BOOTH_SITES, 'photo'), PATIO = PATIO_SITES[5]!, EXIT = EXIT_SPOTS[4]!, BIKES = at(BIKE_STATIONS, 'hana_square');
/** Clock that stands still, dry unless told otherwise. */
const sky = (w: World, clockMinutes: number, rain = 0, wetness = 0): void => { Object.assign(w.env, { clockMinutes, rain, wetness, timeScale: 0 }); };
const shotsOf = (w: World): number => SHOT_NAMES.reduce((n, k) => n + w.stats.shots[k], 0);
/** The three new beds and the bike stations, by their entry in the stats. */
const NEW: readonly { key: 'train' | 'patio' | 'fair' | 'bikes'; sites: readonly Spot[]; radius: number }[] = [
  { key: 'train', sites: EXIT_SPOTS, radius: 24 },
  { key: 'patio', sites: PATIO_SITES, radius: 18 },
  { key: 'fair', sites: BOOTH_SITES, radius: 24 },
  { key: 'bikes', sites: BIKE_STATIONS, radius: 16 },
];
/** At the foot of the stairs: lets time pass until the next train has just been loudest. */
const waitForTrain = (w: World): void => {
  let before = 0;
  for (let i = 0; i < 12000; i++) {
    w.step();
    if (before > 0.95 && w.stats.train < before) return;
    before = w.stats.train;
  }
  assert.fail('no train came');
};

/** Computes the samples that the graph of the fake would send to the speakers: 24 kHz, stereo, 2 ms at a time, filters as in the standard. */
class Speakers extends FakeAudio {
  static readonly N = 48;
  peak = 0;
  energy = 0;
  count = 0;
  readonly left: number[] = [];
  keep = false;
  private readonly data = new WeakMap<object, Float32Array>();
  private readonly offsets = new WeakMap<Node, number>();
  private readonly memory = new WeakMap<Node, Float64Array>();
  private into = new Map<Node | Param, Node[]>();
  private done = new Map<Node, readonly [Float64Array, Float64Array]>();
  private shape = '';
  override createBuffer(channels: number, length: number, rate: number): object {
    const b = super.createBuffer(channels, length, rate) as { copyToChannel(x: Float32Array): void };
    const mine = { length, copyToChannel: (x: Float32Array): void => { b.copyToChannel(x); this.data.set(mine, x.slice()); } };
    return mine;
  }
  override createBufferSource(): Node {
    const n = super.createBufferSource();
    const start = n.start.bind(n);
    n.start = (t = 0, offset = 0): void => { start(t, offset); this.offsets.set(n, offset); };
    return n;
  }
  private mod(p: Param): number {
    let sum = 0;
    for (const n of this.into.get(p) ?? []) sum += this.pull(n)[0][0]!;
    return sum;
  }
  private pull(n: Node): readonly [Float64Array, Float64Array] {
    const ready = this.done.get(n);
    if (ready) return ready;
    const N = Speakers.N, rate = LOOP_RATE, t0 = this.currentTime;
    const l = new Float64Array(N), r = new Float64Array(N);
    const result = [l, r] as const;
    this.done.set(n, result);
    for (const from of this.into.get(n) ?? []) {
      const [a, b] = this.pull(from);
      for (let i = 0; i < N; i++) { l[i]! += a[i]!; r[i]! += b[i]!; }
    }
    let m = this.memory.get(n);
    if (!m) this.memory.set(n, m = new Float64Array(8));
    if (n.kind === 'gain') {
      const from = n.gain.at(t0), to = n.gain.at(t0 + N / rate), extra = this.mod(n.gain);
      for (let i = 0; i < N; i++) { const g = from + ((to - from) * i) / N + extra; l[i]! *= g; r[i]! *= g; }
    } else if (n.kind === 'panner') {
      const pan = n.pan.at(t0), a = Math.cos(((pan + 1) * Math.PI) / 4), b = Math.sin(((pan + 1) * Math.PI) / 4);
      for (let i = 0; i < N; i++) { r[i] = l[i]! * b; l[i]! *= a; }
    } else if (n.kind === 'filter') {
      const hz = Math.min(rate / 2 - 1, Math.max(1, n.frequency.at(t0) + this.mod(n.frequency))), w = (2 * Math.PI * hz) / rate, c = Math.cos(w), q = n.Q.at(t0);
      const alpha = Math.sin(w) / (2 * (n.type === 'bandpass' ? q : 10 ** (q / 20))), a0 = 1 + alpha;
      const b0 = (n.type === 'bandpass' ? alpha : n.type === 'lowpass' ? (1 - c) / 2 : (1 + c) / 2) / a0, b1 = (n.type === 'bandpass' ? 0 : n.type === 'lowpass' ? 1 - c : -(1 + c)) / a0, b2 = n.type === 'bandpass' ? -b0 : b0;
      for (const [k, x] of [l, r].entries()) for (let i = 0; i < N; i++) {
        const s = x[i]!, o = k * 4, y = b0 * s + b1 * m[o]! + b2 * m[o + 1]! + ((2 * c) / a0) * m[o + 2]! - ((1 - alpha) / a0) * m[o + 3]!;
        m[o + 1] = m[o]!; m[o] = s; m[o + 3] = m[o + 2]!; m[o + 2] = y; x[i] = y;
      }
    } else if (n.kind === 'oscillator' || n.kind === 'source') {
      const osc = n.kind === 'oscillator', x = osc ? null : this.data.get(n.buffer!)!, step = osc ? n.frequency.at(t0) / rate : n.playbackRate.at(t0);
      for (let i = 0; i < N; i++) {
        const t = t0 + i / rate;
        if (n.started < 0 || t < n.started || (n.stopped >= 0 && t >= n.stopped)) continue;
        if (x) {
          const p = m[0]! + this.offsets.get(n)! * rate, k = Math.floor(p);
          const read = (j: number): number => (n.loop ? x[j % x.length]! : x[j] ?? 0);
          l[i] = read(k) + (read(k + 1) - read(k)) * (p - k);
        } else l[i] = n.type === 'triangle' ? (2 / Math.PI) * Math.asin(Math.sin(2 * Math.PI * m[0]!)) : Math.sin(2 * Math.PI * m[0]!);
        r[i] = l[i]!;
        m[0]! += step;
      }
    }
    return result;
  }
  override pass(dt: number): void {
    if (this.state !== 'running') return;
    for (let left = Math.round((dt * LOOP_RATE) / Speakers.N); left > 0; left--) {
      const alive = this.alive;
      const shape = this.nodes.length + ' ' + alive.length;
      if (shape !== this.shape) {
        this.shape = shape;
        this.into = new Map();
        for (const n of alive) for (const o of n.outs) (this.into.get(o) ?? this.into.set(o, []).get(o)!).push(n);
      }
      this.done = new Map();
      const [l, r] = this.pull(this.destination);
      for (let i = 0; i < l.length; i++) {
        assert.ok(Number.isFinite(l[i]) && Number.isFinite(r[i]));
        this.peak = Math.max(this.peak, Math.abs(l[i]!), Math.abs(r[i]!));
        this.energy += (l[i]! ** 2 + r[i]! ** 2) / 2;
        if (this.keep) this.left.push(l[i]!);
      }
      this.count += l.length;
      super.pass(Speakers.N / LOOP_RATE);
    }
  }
  get loudness(): number { return Math.sqrt(this.energy / Math.max(1, this.count)); }
  forget(): void { this.peak = this.energy = this.count = 0; this.left.length = 0; }
}
/** A game that is heard through Speakers, with both sliders at 1. */
const listenTo = (f: (w: World, a: Speakers, run: (seconds: number) => void) => void): Promise<void> => {
  const a = new Speakers();
  return game((w) => { settings.set('master', 1); settings.set('ambience', 1); f(w, a, (seconds) => { for (let i = 0; i < seconds * 30; i++) { a.pass(1 / 30); w.step(); } }); }, { createContext: () => a.port });
};
/** Mean pitch, weighted by energy, Hz. */
const pitchOf = (x: readonly number[]): number => {
  let slope = 0, energy = 0;
  for (let i = 1; i < x.length; i++) { slope += (x[i]! - x[i - 1]!) ** 2; energy += x[i]! ** 2; }
  return (LOOP_RATE / (2 * Math.PI)) * Math.sqrt(slope / energy);
};

test('39. exits, terraces, tents and bike stations are the lists of the modules that draw them, and no coordinate is copied', () => {
  assert.equal(EXIT_SITES, exits.EXIT_SITES);
  assert.equal(PATIO_SITES, patios.PATIO_SITES);
  assert.equal(BOOTH_SITES, fair.BOOTH_SITES);
  assert.equal(BIKE_STATIONS, bikes.BIKE_STATIONS);
  assert.deepEqual([EXIT_SPOTS.length, PATIO_SITES.length, BOOTH_SITES.length, BIKE_STATIONS.length], [10, 10, 6, 6]);
  assert.deepEqual([EXIT_RADIUS_M, PATIO_RADIUS_M, BOOTH_RADIUS_M, BIKE_RADIUS_M], [24, 18, 24, 16]);
  for (const [i, q] of EXIT_SPOTS.entries()) {
    const site = exits.EXIT_SITES[i]!;
    assert.deepEqual([q.id, q.x, q.z, STATIONS[EXIT_STATION[i]!]], [site.id, site.stairs.x, site.stairs.z, site.station]);
  }
  for (const [spots, sites] of [[PATIO_SPOTS, patios.PATIO_SITES], [BOOTH_SPOTS, fair.BOOTH_SITES], [BIKE_SPOTS, bikes.BIKE_STATIONS]] as const) {
    assert.deepEqual(spots, (sites as readonly Spot[]).map(({ id, x, z }) => ({ id, x, z })));
  }
  assert.deepEqual([CHEER_BOOTH!.x, CHEER_BOOTH!.z, BAND_BOOTH!.x, BAND_BOOTH!.z], [CHEER.x, CHEER.z, BAND.x, BAND.z]);
  const code = readdirSync(DIR).map((f) => readFileSync(DIR + f, 'utf8')).join('\n');
  for (const { sites } of NEW) for (const q of sites) for (const v of [q.x, q.z]) {
    assert.ok(Number.isFinite(v), q.id);
    if (!Number.isInteger(v) && Math.abs(v) > 10) assert.ok(!code.includes(String(Math.abs(v))), q.id + ' ' + v);
  }
  for (const q of [...EXIT_SPOTS, ...PATIO_SITES]) assert.ok(!code.includes(q.id), q.id);
});

test('40. all 32 new places are loudest at the place, get softer all the way and are 0 from their radius on', () => game((w) => {
  sky(w, NOON);
  for (const { key, sites, radius } of NEW) for (const q of sites) {
    // Away from the other places of the same list, where one takes over from the other.
    const other = sites.filter((o) => o !== q).sort((a, b) => Math.hypot(a.x - q.x, a.z - q.z) - Math.hypot(b.x - q.x, b.z - q.z))[0]!;
    const n = Math.hypot(q.x - other.x, q.z - other.z), ux = (q.x - other.x) / n, uz = (q.z - other.z) / n;
    w.to(q.x, q.z);
    if (key === 'train') waitForTrain(w);
    let before = Infinity;
    for (let d = 0; d < radius; d += 0.5) {
      w.to(q.x + ux * d, q.z + uz * d);
      w.step(0);
      const v = w.stats[key];
      assert.ok(v > 0 && v < before && v <= 1, key + ' ' + q.id + ' ' + d);
      before = v;
    }
    assert.ok(before < 0.02, key + ' fades out');
    for (const d of [radius + 0.001, radius + 5]) { w.to(q.x + ux * d, q.z + uz * d); w.step(0); assert.equal(w.stats[key], 0, key + ' ' + q.id + ' ' + d); }
  }
}));

test('41. each new place is heard at the speakers, and out of reach the output is exactly 0 and all nodes leave', () => game((w) => {
  for (const { key, sites, radius } of NEW) for (const q of sites) {
    // A bell is made of five soft partials, and this looks at one source at a time.
    const heard = key === 'bikes' ? 0.005 : 0.02;
    sky(w, NOON);
    w.to(q.x + 1, q.z);
    let top = 0;
    const seen = shotsOf(w);
    for (let i = 0; i < 2400 && !(top > heard && (key !== 'bikes' || shotsOf(w) > seen)); i++) { w.step(); top = Math.max(top, w.audio.output); }
    assert.ok(top > heard, key + ' ' + q.id + ' ' + top);
    w.to(q.x + radius * 20, q.z + 2000);
    w.run(1);
    assert.equal(w.audio.output, 0, q.id);
    assert.equal(w.stats.beds, 0);
    assert.equal(w.audio.alive.length, FIXED, q.id);
  }
}));

test('42. the hours: last train, terraces 08:00 to 22:30, fair 09:00 to 21:00, and quiet bikes at night', () => {
  for (let m = 60; m <= 300; m += 5) assert.ok(Math.abs(trainService(m) - NIGHT_TRAINS) < 1e-9);
  for (let m = 320; m < 1440 + 45; m += 5) assert.equal(trainService(m % 1440), 1, String(m));
  assert.ok(NIGHT_TRAINS <= 0.2);
  for (let m = 480; m <= 1350; m += 10) assert.equal(patioStrength(m, 0, 0), 1);
  for (const m of [0, 180, 420, 1380, 1439]) assert.ok(patioStrength(m, 0, 0) > 0 && patioStrength(m, 0, 0) <= 0.1, String(m));
  for (let m = 540; m <= 1260; m += 10) assert.equal(fairStrength(m, 0, 0), 1);
  for (const m of [0, 180, 510, 1285, 1439]) assert.equal(fairStrength(m, 0, 0), 0, String(m));
  for (const m of [1380, 1439, 0, 180, 330]) assert.ok(bikeStrength(m, 0, 0) > 0 && bikeStrength(m, 0, 0) <= 0.15, String(m));
  for (let m = 360; m <= 1350; m += 10) assert.equal(bikeStrength(m, 0, 0), 1);
  // Nothing jumps within one minute, also over midnight, and the clock may count on.
  for (const f of [trainService, (m: number) => patioStrength(m, 0, 0), (m: number) => fairStrength(m, 0, 0), (m: number) => bikeStrength(m, 0, 0)]) for (let m = 0; m < 1440; m++) {
    assert.ok(Math.abs(f(m + 1) - f(m)) <= 0.1, String(m));
    assert.ok(Math.abs(f(m + 1440) - f(m)) < 1e-9 && Math.abs(f(m - 1440) - f(m)) < 1e-9);
  }
  assert.deepEqual([between(1400, 1380, 60, 10), between(30, 1380, 60, 10), between(65, 1380, 60, 10), between(700, 1380, 60, 10)], [1, 1, 0.5, 0]);
});

test('43. rain empties terraces, fair and bike stations, a wet ground keeps some people away, and trains do not care', () => game((w) => {
  for (const f of [patioStrength, fairStrength, bikeStrength]) {
    assert.ok(f(NOON, 1, 0) > 0 && f(NOON, 1, 0) <= 0.08 && f(NOON, 1, 1) < f(NOON, 1, 0));
    assert.ok(f(NOON, 0, 1) >= 0.5 && f(NOON, 0, 1) < 0.8);
    for (let r = 0; r < 1; r += 0.05) assert.ok(f(NOON, r + 0.05, 0) <= f(NOON, r, 0));
    assert.equal(f(NOON, 0, NaN), 1, 'an unknown wetness is dry');
    for (const v of BROKEN) assert.equal(f(v, 0, 0) + f(NOON, v, 0), 0);
  }
  for (const v of BROKEN) assert.equal(trainService(v) + between(v, 0, 60, 10), 0);
  for (const { key, sites } of NEW.slice(1)) {
    const q = sites[0]!;
    w.to(q.x + 2, q.z);
    sky(w, NOON);
    w.run(1);
    const dry = w.stats[key];
    sky(w, NOON, 1, 1);
    w.run(1);
    assert.ok(w.stats[key] > 0 && w.stats[key] < dry * 0.08, key);
    sky(w, DEEP_NIGHT);
    w.run(1);
    assert.ok(w.stats[key] <= dry * 0.13, key + ' at night');
  }
  sky(w, NOON, 1, 1);
  w.to(EXIT.x, EXIT.z);
  waitForTrain(w);
  assert.ok(w.stats.train > 0.95);
}));

/** Times at which a train begins to be heard, seconds. */
function trainsAt(w: World, seconds: number): number[] {
  const list: number[] = [];
  let before = w.stats.train;
  for (let t = 0; t < seconds; t += 0.05) {
    w.step(0.05);
    if (w.stats.train > 0 && before === 0) list.push(t);
    before = w.stats.train;
  }
  return list;
}
const gapsOf = (list: readonly number[]): number[] => list.slice(1).map((t, i) => t - list[i]!);

test('44. a train comes every 24 to 42 seconds, unevenly, the same way in every game, and for all exits of a station at once', () => game((w) => {
  assert.deepEqual(TRAIN_GAP_S, [24, 42]);
  const stay = (q: Spot): number[] => { w.module.reset!(1); sky(w, NOON); w.to(q.x, q.z); w.stats.train = 0; return trainsAt(w, 1200); };
  const a = stay(EXIT);
  const gaps = gapsOf(a);
  assert.ok(a.length >= 28 && a.length <= 50, String(a.length));
  assert.ok(gaps.every((g) => g >= 23.9 && g <= 42.1), gaps.join());
  assert.ok(Math.max(...gaps) - Math.min(...gaps) > 8, 'uneven');
  assert.deepEqual(stay(EXIT), a);
  assert.deepEqual(stay(EXIT_SPOTS[9]!), a, 'another exit of the same station');
  const other = stay(EXIT_SPOTS[0]!);
  assert.notDeepEqual(other, a, 'the other station');
  assert.ok(gapsOf(other).every((g) => g >= 23.9 && g <= 42.1));
  // The timetable does not depend on whether somebody listens.
  w.module.reset!(1);
  sky(w, NOON);
  w.to(AWAY.x, AWAY.z);
  for (let t = 0; t < 600; t += 0.05) w.step(0.05);
  w.to(EXIT.x, EXIT.z);
  const late = trainsAt(w, 600).slice(1).map((t) => t + 600);
  assert.ok(late.length > 10 && late.every((t) => a.some((o) => Math.abs(o - t) < 0.2)), late.join());
}));

test('45. after the last train they come four times less often and far softer', () => game((w) => {
  w.to(EXIT.x, EXIT.z);
  const listenAt = (clock: number): { n: number; top: number } => {
    w.module.reset!(1);
    sky(w, clock);
    let top = 0, n = 0, before = 0;
    for (let t = 0; t < 2400; t += 0.1) { w.step(0.1); top = Math.max(top, w.stats.train); if (w.stats.train > 0 && before === 0) n++; before = w.stats.train; }
    return { n, top };
  };
  const day = listenAt(NOON), night = listenAt(DEEP_NIGHT);
  assert.ok(day.top > 0.95 && night.top > 0 && night.top <= 0.2, day.top + ' ' + night.top);
  assert.ok(night.n >= 1 && night.n * 4 <= day.n, day.n + ' ' + night.n);
}));

test('46. a train swells, brakes, stands, leaves and is gone, without a jump', () => {
  assert.equal(trainSwell(0) + trainSwell(TRAIN_PASS_S) + trainSwell(-1) + trainSwell(1e9), 0);
  for (const v of BROKEN) assert.equal(trainSwell(v), 0);
  let top = 0;
  for (let t = 0; t < TRAIN_PASS_S; t += 0.01) { const v = trainSwell(t); assert.ok(v >= 0 && v <= 1 && Math.abs(trainSwell(t + 0.01) - v) < 0.01); top = Math.max(top, v); }
  assert.ok(top > 0.99 && trainSwell(6.5) < 0.4 && trainSwell(9) > 0.8);
});

test('47. the rumble stays between 45 and 140 Hz, and more of it comes up while the train is close', () => game((w) => {
  assert.deepEqual(TRAIN_BAND_HZ, [45, 140]);
  assert.deepEqual([RECIPES.train.far, RECIPES.train.near], [45, 140]);
  sky(w, NOON);
  w.to(EXIT.x, EXIT.z);
  waitForTrain(w);
  w.run(0.3);
  const tones = w.audio.alive.filter((n) => n.kind === 'filter').slice(1).map((n) => n.frequency.value);
  assert.ok(tones.length === 3 && tones.every((hz) => hz >= 45 && hz <= 140), tones.join());
  const tone = w.audio.alive.filter((n) => n.kind === 'filter')[1]!.frequency;
  const close = tone.value;
  w.run(2.2);
  assert.ok(close > 125 && tone.value < close * 0.8, close + ' ' + tone.value);
}));

test('48. the chime plays when the train arrives: five notes of one pentatonic scale, and none beside the bells of the full hour', () => game((w) => {
  assert.equal(PENTATONIC_HZ.length, 5);
  for (const [i, semitones] of [0, 2, 4, 7, 9].entries()) assert.ok(Math.abs(12 * Math.log2(PENTATONIC_HZ[i]! / PENTATONIC_HZ[0]) - semitones) < 0.01);
  for (const shot of SHOTS.arrival) {
    const notes = shot.parts.filter((p) => p.wave === 'sine').map((p) => p.hz!);
    assert.ok(notes.length === 5 && notes.every((hz) => (PENTATONIC_HZ as readonly number[]).includes(hz)));
  }
  sky(w, NOON);
  w.to(EXIT.x + 2, EXIT.z);
  const starts: number[] = [], chimes: number[] = [];
  let before = 0, n = 0;
  for (let t = 0; t < 400; t += 0.05) {
    w.step(0.05);
    if (w.stats.train > 0 && before === 0) starts.push(t);
    if (w.stats.shots.arrival > n) { n = w.stats.shots.arrival; chimes.push(t); }
    before = w.stats.train;
  }
  assert.ok(chimes.length >= 8 && Math.abs(chimes.length - starts.length) <= 1);
  for (const c of chimes) assert.ok(starts.some((s) => Math.abs(c - s - TRAIN_ARRIVES_S) < 0.2), String(c));
  Object.assign(w.env, { clockMinutes: 725, timeScale: 1e-6 });
  w.run(200, 0.05);
  assert.ok(w.stats.shots.arrival > n, 'five minutes later, with a slow clock, it plays');
  n = w.stats.shots.arrival;
  let arrivals = 0;
  before = 1;
  for (let t = 0; t < 200; t += 0.05) {
    // The full hour, again and again.
    Object.assign(w.env, { clockMinutes: 720, timeScale: 1 });
    w.step(0.05);
    if (w.stats.train > 0 && before === 0) arrivals++;
    before = w.stats.train;
  }
  assert.ok(arrivals >= 4);
  assert.equal(w.stats.shots.arrival, n, 'trains come, but the bells ring now');
}));

test('49. drums belong to the cheering squad and chords to the band', () => game((w) => {
  sky(w, NOON);
  const stay = (q: Spot): [number, number] => { w.module.reset!(1); w.to(q.x + 1, q.z); w.run(120); return [w.stats.shots.drum, w.stats.shots.strum]; };
  const cheer = stay(CHEER), band = stay(BAND), photo = stay(PHOTO);
  assert.ok(cheer[0] >= 7 && cheer[0] <= 16 && cheer[1] === 0, cheer.join());
  assert.ok(band[1] >= 18 && band[1] <= 36 && band[0] === 0, band.join());
  assert.deepEqual(photo, [0, 0]);
  assert.ok(w.stats.fair > 0.9, 'but there is a crowd at every tent');
  w.to((CHEER.x + BAND.x) / 2, (CHEER.z + BAND.z) / 2);
  const [drum, chord] = [w.stats.shots.drum, w.stats.shots.strum];
  w.run(60);
  assert.ok(w.stats.shots.drum > drum && w.stats.shots.strum > chord, 'between the two tents both are heard');
}));

test('50. cups and steam on a terrace, bells and docks at a bike station: often by day, rare at night and in the rain', () => {
  const counts = (q: Spot, clock: number, rain: number): Promise<Record<ShotName, number>> => new Promise((resolve, reject) => {
    game((w) => { sky(w, clock, rain, rain); w.to(q.x + 0.5, q.z); w.run(600, 0.05); resolve({ ...w.stats.shots }); }).catch(reject);
  });
  return (async () => {
    for (const [q, names] of [[PATIO, ['steam', 'clink']], [BIKES, ['bell', 'dock']]] as const) {
      const day = await counts(q, NOON, 0), night = await counts(q, DEEP_NIGHT, 0), rain = await counts(q, NOON, 1);
      for (const k of names) {
        const [from, to] = SHOT_GAP_S[k];
        assert.ok(day[k] >= 600 / to - 1 && day[k] <= 600 / from + 1, k + ' ' + day[k]);
        assert.ok(night[k] <= day[k] * 0.2 && rain[k] <= day[k] * 0.2, k + ' ' + day[k] + ' ' + night[k] + ' ' + rain[k]);
      }
      for (const k of SHOT_NAMES) if (!(names as readonly string[]).includes(k)) assert.equal(day[k], 0, k + ' is not heard here');
    }
  })();
});

test('51. left and right follow the camera, and a sound that rings moves and fades with the listener', () => game((w) => {
  sky(w, NOON);
  for (const [q, name] of [[PATIO, 'clink'], [CHEER, 'drum'], [BAND, 'strum'], [BIKES, 'bell'], [EXIT, 'arrival']] as const) {
    w.to(q.x - 6, q.z);
    const n = w.stats.shots[name];
    for (let i = 0; i < 6000 && w.stats.shots[name] === n; i++) w.step();
    assert.ok(w.stats.shots[name] > n, name);
    assert.ok(w.audio.pans.every((p) => p > 0.5), name + ' on the right: ' + w.audio.pans.join());
    if (name === 'clink') continue;
    w.to(q.x + 6, q.z);
    w.run(0.3);
    assert.ok(w.audio.pans.length > 0 && w.audio.pans.every((p) => p < -0.5), name + ' on the left: ' + w.audio.pans.join());
    w.to(AWAY.x, AWAY.z);
    w.run(1);
    assert.equal(w.audio.alive.length, FIXED, name + ' leaves with the listener');
  }
}));

test('52. broken numbers for clock, rain, wetness and place never throw and never sound', () => game((w) => {
  for (const v of [...BROKEN, -1e300, 1e300]) for (const { key, sites } of NEW) {
    const q = sites[1]!;
    sky(w, NOON);
    w.to(q.x + 2, q.z);
    w.run(1);
    if (!Number.isFinite(v)) {
      w.env.clockMinutes = v;
      w.run(1);
      assert.equal(w.stats[key], 0, key + ' clock ' + v);
      sky(w, NOON, v);
      w.run(1);
      assert.equal(w.stats[key], 0, key + ' rain ' + v);
      sky(w, NOON, 0, v);
      w.run(1);
      if (key !== 'train') assert.ok(w.stats[key] > 0, key + ' wetness ' + v);
    }
    for (const t of [NaN, Infinity, -5, 0]) { w.env.timeScale = t; w.run(0.2); }
    sky(w, NOON);
    w.me.position.x = w.camera.position.x = v;
    w.run(1);
    assert.equal(w.stats[key] + w.audio.output, 0, key + ' place ' + v);
  }
  const a = new FakeAudio();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 1);
  for (const v of BROKEN) for (const k of SHOT_NAMES) { e.beginFrame(); e.follow(k, v, v); assert.equal(e.shot(k, 0, v, v), false); assert.equal(e.shot(k, v, 1, v), false); assert.equal(e.shot(k, -1, 1, 0), false); }
  assert.equal(e.shots, 0);
  e.dispose();
}));

test('53. 20 000 random frames at the new places with NaN, Infinity and negative numbers keep every AudioParam finite and every bend at 0.0001 or more', () => game((w) => {
  const rng = numbers(1234);
  const pick = <T>(q: readonly T[]): T => q[Math.floor(rng() * q.length)]!;
  const odd = (v: number): number => (rng() < 0.03 ? pick([NaN, Infinity, -Infinity, -1e300, 1e300, -5, 1e9]) : v);
  const env = w.env as unknown as Record<string, number>;
  let q: Spot = EXIT, most = 0;
  for (let i = 0; i < 20000; i++) {
    if (i % 500 === 0) { q = pick(pick(NEW).sites); sky(w, rng() * 1440, rng() < 0.6 ? 0 : rng(), rng()); }
    if (i % 50 === 0) { w.to(q.x + rng() * 24 - 12, q.z + rng() * 24 - 12); w.hud.screen = rng() < 0.93 ? 'playing' : 'paused'; }
    const keep = { me: { ...w.me.position }, env: { ...w.env } };
    w.me.position.x = odd(w.me.position.x);
    w.me.position.z = odd(w.me.position.z);
    for (const k of ['night', 'rain', 'wetness', 'clockMinutes', 'timeScale']) env[k] = odd(env[k]!);
    w.camera.matrixWorld.elements[0] = odd(1);
    w.audio.pass(1 / 30);
    w.module.frame!.ui!({ frameDt: odd(1 / 30), alpha: 0, tick: i });
    for (const { key } of NEW) assert.ok(w.stats[key] >= 0 && w.stats[key] <= 1, key);
    most = Math.max(most, w.audio.alive.length);
    Object.assign(w.me.position, keep.me);
    Object.assign(w.env, keep.env);
  }
  for (const k of SHOT_NAMES) assert.ok(w.stats.shots[k] > 0, k + ' was played');
  // Param.check() refuses broken values and times as they are written. This looks at the bends once more.
  let bends = 0;
  for (const p of w.audio.params) for (const e of p.events) if (e.kind === 'curve') { bends++; assert.ok(e.value >= 1e-4, p.name + ' ' + e.value); }
  assert.ok(bends > 200, 'bends: ' + bends);
  assert.ok(most < 130, 'nodes do not pile up: ' + most);
}));

test('54. between two sounds a frame makes no node, writes no value and makes no object', () => game((w) => {
  sky(w, NOON);
  for (const q of [PATIO, PHOTO, BIKES, CHEER]) {
    w.to(q.x + 1, q.z);
    w.run(4);
    let quiet = 0;
    for (let i = 0; i < 1200; i++) {
      const nodes = w.audio.nodes.length, writes = w.audio.writes, shots = shotsOf(w);
      w.step();
      if (shotsOf(w) !== shots) continue;
      quiet++;
      assert.deepEqual([w.audio.nodes.length, w.audio.writes], [nodes, writes], q.id);
    }
    assert.ok(quiet > 1000);
  }
  // V8 itself stores some numbers anew, less than 1 kB per frame here. One array for each of the 48 places would be far more. The smallest
  // of five runs leaves out what the compiler does meanwhile.
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const e = { frameDt: 1e-6, alpha: 0, tick: 0 };
  const ui = w.module.frame!.ui!;
  w.to(PHOTO.x + 1, PHOTO.z);
  w.run(3);
  for (let i = 0; i < 30000; i++) ui(e);
  let least = Infinity;
  for (let k = 0; k < 5; k++) {
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 1000; i++) ui(e);
    least = Math.min(least, (process.memoryUsage().heapUsed - before) / 1000);
  }
  assert.ok(least < 2000, least + ' bytes per frame');
}));

test('55. dispose() in the middle of every sound leaves nothing behind, and can be repeated', async () => {
  for (const [q, name] of [[EXIT, 'arrival'], [PATIO, 'steam'], [PATIO, 'clink'], [CHEER, 'drum'], [BAND, 'strum'], [BIKES, 'bell'], [BIKES, 'dock']] as const) {
    const w = world();
    await w.module.init();
    sky(w, NOON);
    w.to(q.x + 1, q.z);
    for (let i = 0; i < 6000 && w.stats.shots[name] === 0; i++) w.step();
    const stats = w.stats;
    assert.ok(stats.shots[name] === 1 && w.audio.alive.length > FIXED, name);
    if (name === 'bell') { w.module.reset!(1); assert.equal(w.audio.alive.length, FIXED, 'reset() ends it too'); assert.equal(stats.shots.bell, 0); w.run(30); }
    for (let i = 0; i < 3; i++) w.module.dispose();
    assert.equal(w.audio.alive.length, 0, name);
    assert.equal(w.audio.closes, 1);
    assert.equal(stats.train + stats.patio + stats.fair + stats.bikes + stats.beds, 0);
    assert.equal(stats.exit, null);
    for (const n of w.audio.nodes) {
      assert.ok(n.outs.size === 0 && n.onended === null);
      if (n.kind === 'source') assert.equal(n.buffer, null);
      if (n.kind === 'source' || n.kind === 'oscillator') assert.ok(n.stopped >= 0);
    }
    const made = w.audio.nodes.length;
    w.run(2);
    assert.equal(w.audio.nodes.length, made);
  }
});

test('56. pause, room, hidden sound and a car: the new places obey the same gate, sliders and ducking', () => game((w) => {
  sky(w, NOON);
  settings.set('master', 1);
  settings.set('ambience', 1);
  for (const q of [PATIO, PHOTO]) {
    w.hud.screen = 'playing';
    w.to(q.x + 2, q.z);
    w.run(3);
    const free = Math.max(...w.audio.alive.filter((n) => n.kind === 'source' && n.loop).map((n) => w.audio.path(n)));
    const now = (): number => { w.run(1.5); return Math.max(...w.audio.alive.filter((n) => n.kind === 'source' && n.loop).map((n) => w.audio.path(n))); };
    assert.ok(free > 0.02);
    settings.set('ambience', 0.5);
    assert.ok(now() < free * 0.4);
    settings.set('ambience', 1);
    w.me.vehicle = 9;
    assert.ok(now() < free * 0.8);
    w.me.vehicle = null;
    w.hud.screen = 'paused';
    silentWithin(w, 'paused');
    w.hud.screen = 'playing';
    w.run(3);
    w.ground.surface = 'indoor';
    silentWithin(w, 'indoor');
    assert.equal(w.audio.state, 'suspended');
    w.ground.surface = 'stone';
  }
}));

// ---- 11. what comes out of the speakers

test('57. every single sound in every variant is heard, stays far below the limit, ends in silence and has its own pitch', () => {
  const pitch: Record<ShotName, readonly [number, number]> = {
    arrival: [600, 1300], steam: [2500, 6500], clink: [2500, 6000], drum: [50, 500], strum: [120, 1200], bell: [2000, 4500], dock: [400, 4500],
  };
  for (const name of SHOT_NAMES) for (const [i, recipe] of SHOTS[name].entries()) {
    const a = new Speakers();
    a.state = 'running';
    const e = new LifeSfxEngine(a.port, 7);
    e.setVolumes(1, 1);
    e.setOpen(true);
    for (let k = 0; k < 40; k++) { e.beginFrame(); e.follow(name, 1, 0); a.pass(0.02); }
    assert.equal(a.peak, 0);
    assert.ok(e.shot(name, i, 1, 0), name);
    assert.equal(e.shot(name, i, 1, 0), false, 'one at a time');
    a.keep = true;
    for (let k = 0; k < 400 && e.shots > 0; k++) { a.pass(0.02); e.beginFrame(); e.follow(name, 1, 0); }
    assert.equal(e.shots, 0, name + ' ends');
    const label = name + ' ' + i + ' ' + a.peak.toFixed(4) + ' ' + pitchOf(a.left).toFixed(0);
    assert.ok(a.peak > 0.008 && a.peak < 0.25, label);
    assert.ok(a.peak <= recipe.level * recipe.parts.reduce((n, p) => n + p.level * 1.5, 0), label);
    assert.ok(pitchOf(a.left) > pitch[name][0] && pitchOf(a.left) < pitch[name][1], label);
    assert.ok(Math.abs(a.left.at(-1)!) < 1e-4, label);
    a.forget();
    a.pass(0.5);
    assert.ok(a.peak < 1e-6, name + ' leaves silence');
    e.dispose();
  }
});

test('58. offline, half a minute at each kind of place: heard, never above 0.95, and the same samples every time', async () => {
  const scenes: readonly [string, Spot, number, number][] = [['train', EXIT, NOON, 0], ['patio', PATIO, NOON, 0], ['cheer', CHEER, NOON, 0], ['band', BAND, NOON, 0], ['bikes', BIKES, NOON, 0]];
  const loud: Record<string, number> = {};
  for (const [name, q, clock, rain] of scenes) await listenTo((w, a, run) => {
    sky(w, clock, rain);
    w.to(q.x + 1.5, q.z);
    run(30);
    loud[name] = a.loudness;
    assert.ok(a.peak > 0.01 && a.peak <= 0.95, name + ' ' + a.peak);
    // Room for music, traffic and buskers on top of it.
    assert.ok(a.peak < 0.5, name + ' leaves room: ' + a.peak);
    assert.ok(a.loudness > 0.0005 && a.loudness < 0.1, name + ' ' + a.loudness);
  });
  await listenTo((w, a, run) => { sky(w, DEEP_NIGHT); w.to(CHEER.x + 1.5, CHEER.z); run(20); assert.equal(a.peak, 0, 'the fair sleeps'); });
  await listenTo((w, a, run) => { sky(w, NOON, 1, 1); w.to(PATIO.x + 1.5, PATIO.z); run(20); assert.ok(a.loudness < loud.patio! * 0.15, 'rain on the terrace'); });
  const twice: number[] = [];
  for (let i = 0; i < 2; i++) await listenTo((w, a, run) => { sky(w, NOON); w.to(BAND.x + 1.5, BAND.z); run(8); twice.push(a.energy); });
  assert.equal(twice[0], twice[1]);
});

test('59. offline, everything at once at full level stays below 0.95', () => {
  const a = new Speakers();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 7);
  e.setVolumes(1, 1);
  e.setOpen(true);
  // No place in the game is like this: all seven beds, the bus and all seven sounds in one spot, straight ahead.
  let shots = 0;
  for (let k = 0; k < 600; k++) {
    e.beginFrame();
    for (const b of BEDS) e.setBed(b, 1, 0, 1, 1);
    for (const n of SHOT_NAMES) { e.follow(n, 1, 0); if (e.shot(n, k % SHOTS[n].length, 1, 0)) shots++; }
    e.chime(k % 2, 1, 0);
    a.pass(1 / 30);
  }
  assert.ok(e.beds === BEDS.length && shots > 30);
  assert.ok(a.peak > 0.2 && a.peak <= 0.95, String(a.peak));
  e.dispose();
});
