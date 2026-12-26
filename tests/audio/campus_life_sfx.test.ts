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

// ---- 12. third version: cat shelters, crimson food trucks and pickup places for deliveries

import {
  ALL_BEDS, ALL_RECIPES, ALL_SHOT_NAMES, ALL_SHOTS, BEDS_V3, CAT_CALLS, CAT_GAP_S, CAT_RADIUS_M, CAT_RAIN, CAT_SITES, CAT_SPOTS, catStrength, HUB_CLOSES_MIN,
  HUB_OPENS_MIN, HUB_RADIUS_M, HUB_SPOTS, hubStrength, IDLE_HZ, LIFE_PLACES, LOOPS_V3, nearAnyPlace, ORDER_GAP_S, PICKUP_HUBS, RECIPES_V3, SHOT_NAMES_V3,
  SHOTS_V3, TRUCK_CLOSES_MIN, TRUCK_OPENS_MIN, TRUCK_RADIUS_M, TRUCK_RAIN, TRUCK_SITES, TRUCK_SPOTS, truckStrength, type BedNameV3, type ShotNameV3,
} from '../../src/audio/campus_life_sfx/index.ts';
import * as delivery from '../../src/gameplay/anam_delivery_express/catalog.ts';
import * as cats from '../../src/places/campus_cat_shelters/sites.ts';
import * as props from '../../src/places/ku_signature_props/sites.ts';

const CORNERS: readonly { key: BedNameV3; sites: readonly Spot[]; radius: number }[] = [
  { key: 'cat_shelter', sites: CAT_SPOTS, radius: 16 },
  { key: 'food_truck', sites: TRUCK_SPOTS, radius: 22 },
  { key: 'delivery_hub', sites: HUB_SPOTS, radius: 24 },
];
const CAT = CAT_SPOTS[2]!, TRUCK = TRUCK_SPOTS[1]!, HUB = HUB_SPOTS[1]!;
/**
 * Goes to a distance from CAT, TRUCK or HUB, on the side where no sound of the first two versions is in reach. A viewpoint and a bike station
 * lie next to the truck, so there this holds from 6 m on.
 */
const beside = (w: World, q: Spot, d: number): void => {
  const x = q === TRUCK ? q.x - d * Math.SQRT1_2 : q.x + d, z = q === TRUCK ? q.z + d * Math.SQRT1_2 : q.z;
  for (const p of LIFE_PLACES.slice(0, 7)) assert.equal(nearest(p.spots, x, z, p.radius), -1, q.id + ' ' + d + ' is beside a ' + p.kind);
  w.to(x, z);
};
const NEAR_TRUCK_M = 6.2;
const callsOf = (w: World): number => SHOT_NAMES_V3.reduce((n, k) => n + w.stats.shots[k], 0);
/** Times at which one of the named sounds begins, seconds. */
function callsAt(w: World, names: readonly ShotNameV3[], seconds: number, dt = 0.05): number[] {
  const list: number[] = [];
  const count = (): number => names.reduce((n, k) => n + w.stats.shots[k], 0);
  let n = count();
  for (let t = 0; t < seconds; t += dt) {
    w.step(dt);
    if (count() > n) { n = count(); list.push(t); }
  }
  return list;
}
const rms = (x: ArrayLike<number>): number => { let e = 0; for (let i = 0; i < x.length; i++) e += x[i]! ** 2; return Math.sqrt(e / Math.max(1, x.length)); };
/** Strength of one pitch in some samples. */
const strengthAt = (x: ArrayLike<number>, hz: number): number => {
  let a = 0, b = 0;
  for (let i = 0; i < x.length; i++) { const p = (2 * Math.PI * hz * i) / LOOP_RATE; a += x[i]! * Math.cos(p); b += x[i]! * Math.sin(p); }
  return Math.hypot(a, b) / x.length;
};

test('60. V3: five cat shelters, two trucks and three pickup places come from the modules that own them, and no coordinate is copied', () => {
  assert.equal(CAT_SITES, cats.SHELTER_SITES);
  assert.equal(TRUCK_SITES, props.TRUCK_SITES);
  assert.equal(PICKUP_HUBS, delivery.PICKUP_HUBS);
  assert.deepEqual(CAT_SPOTS, cats.SHELTER_SITES.map(({ id, x, z }) => ({ id, x, z })));
  assert.deepEqual(TRUCK_SPOTS, props.TRUCK_SITES.map(({ id, x, z }) => ({ id, x, z })));
  assert.deepEqual(HUB_SPOTS, delivery.PICKUP_HUBS.map(({ id, at: [x, z] }) => ({ id, x, z })));
  assert.deepEqual([CAT_SPOTS.length, TRUCK_SPOTS.length, HUB_SPOTS.length], [5, 2, 3]);
  assert.deepEqual([CAT_RADIUS_M, TRUCK_RADIUS_M, HUB_RADIUS_M], [16, 22, 24]);
  const code = readdirSync(DIR).map((f) => readFileSync(DIR + f, 'utf8')).join('\n');
  for (const { sites } of CORNERS) for (const q of sites) {
    assert.ok(!code.includes(q.id), q.id + ' is written down in the module');
    assert.doesNotMatch(code, new RegExp('x: *' + q.x + '\\b|z: *' + q.z + '\\b|' + q.x + ', *' + q.z + '\\b'), q.id);
  }
});

test('61. V3: ten kinds of places, while the lists of the first two versions stay as they were', () => {
  assert.deepEqual(LIFE_PLACES.map((p) => p.kind), ['food_stall', 'bus_shelter', 'viewpoint', 'subway_exit', 'cafe_patio', 'club_booth', 'bike_station', 'cat_shelter', 'food_truck', 'delivery_hub']);
  assert.deepEqual(LIFE_PLACES.map((p) => [p.spots.length, p.radius]), [[5, 22], [6, 18], [5, 28], [10, 24], [10, 18], [6, 24], [6, 16], [5, 16], [2, 22], [3, 24]]);
  assert.deepEqual([BEDS.length, SHOT_NAMES.length, LOOPS.length], [7, 7, 8]);
  assert.deepEqual(ALL_BEDS, [...BEDS, 'cat_shelter', 'food_truck', 'delivery_hub']);
  assert.deepEqual(ALL_SHOT_NAMES, [...SHOT_NAMES, 'meow', 'purr', 'order']);
  for (const b of BEDS) assert.equal(ALL_RECIPES[b], RECIPES[b]);
  for (const n of SHOT_NAMES) assert.equal(ALL_SHOTS[n], SHOTS[n]);
  for (const { spots, radius } of LIFE_PLACES) for (const q of spots) assert.ok(nearAnyPlace(q.x, q.z) && nearAnyPlace(q.x + radius * 0.99, q.z), q.id);
  assert.equal(nearAnyPlace(AWAY.x, AWAY.z), false);
  for (const v of BROKEN) assert.equal(nearAnyPlace(v, 0), false);
});

test('62. V3: all ten new places are loudest at the place, get softer all the way and are 0 from their radius on', () => game((w) => {
  sky(w, NOON);
  for (const { key, sites, radius } of CORNERS) for (const q of sites) for (const [ux, uz] of [[1, 0], [0, -1], [-0.6, 0.8]] as const) {
    let before = Infinity;
    for (let d = 0; d < radius; d += 0.5) {
      w.to(q.x + ux * d, q.z + uz * d);
      w.step(0);
      const v = w.stats[key];
      assert.ok(v > 0 && v < before && v <= 1, key + ' ' + q.id + ' ' + d + ' ' + v);
      before = v;
    }
    assert.ok(before < 0.02, key + ' fades out');
    for (const d of [radius + 0.001, radius + 7]) { w.to(q.x + ux * d, q.z + uz * d); w.step(0); assert.equal(w.stats[key], 0, q.id + ' ' + d); }
  }
}));

test('63. V3: each new place is heard at the speakers, and out of reach the output is exactly 0, no voice is left and the context rests', () => game((w) => {
  for (const { key, sites } of CORNERS) for (const q of sites) {
    sky(w, NOON);
    w.to(q.x + 1, q.z);
    w.run(4);
    assert.ok(w.stats[key] > 0.9 && w.audio.output > 0.02 && w.stats.beds >= 1, key + ' ' + q.id);
    w.to(AWAY.x, AWAY.z);
    w.run(1);
    assert.equal(w.audio.output, 0, q.id);
    assert.equal(w.stats.beds, 0);
    assert.equal(w.audio.alive.length, FIXED, q.id);
    w.run(2);
    assert.equal(w.audio.state, 'suspended');
    const writes = w.audio.writes, nodes = w.audio.nodes.length;
    w.run(30);
    assert.deepEqual([w.audio.writes, w.audio.nodes.length, w.audio.output], [writes, nodes, 0]);
  }
  assert.equal(w.made, 1, 'one context for all of them');
}));

test('64. V3: rain leaves 0.35 of the cats and 0.4 of the trucks, and people order in any weather', () => game((w) => {
  assert.deepEqual([CAT_RAIN, TRUCK_RAIN], [0.35, 0.4]);
  assert.equal(catStrength(0), 1);
  assert.equal(truckStrength(NOON, 0), 1);
  for (let r = 0; r < 1; r += 0.05) assert.ok(catStrength(r + 0.05) <= catStrength(r) && truckStrength(NOON, r + 0.05) <= truckStrength(NOON, r));
  for (const v of BROKEN) assert.equal(catStrength(v) + truckStrength(NOON, v) + truckStrength(v, 0) + hubStrength(v), 0);
  for (const [key, q, left] of [['cat_shelter', CAT, 0.35], ['food_truck', TRUCK, 0.4], ['delivery_hub', HUB, 1]] as const) {
    w.to(q.x + 2, q.z);
    const level = (rain: number): number => { sky(w, NOON, rain); w.run(1); return w.stats[key]; };
    const dry = level(0);
    for (const rain of [0.5, 0.8, 1]) assert.ok(Math.abs(level(rain) / dry - left) < 1e-9, key + ' ' + rain);
    assert.ok(Math.abs(level(0) - dry) < 1e-12, 'and it comes back');
  }
}));

test('65. V3: trucks are heard from 09:00 to 21:00 only', () => game((w) => {
  assert.deepEqual([TRUCK_OPENS_MIN, TRUCK_CLOSES_MIN], [9 * 60, 21 * 60]);
  for (let m = 0; m < 1440; m++) {
    const v = truckStrength(m, 0);
    assert.ok(m > 540 && m < 1260 ? v > 0 && v <= 1 : v === 0, m + ' ' + v);
    assert.ok(Math.abs(truckStrength(m + 1, 0) - v) <= 0.1 + 1e-9, 'no jump at ' + m);
    if (m >= 550 && m <= 1250) assert.equal(v, 1, String(m));
  }
  beside(w, TRUCK, NEAR_TRUCK_M);
  for (const [clock, open] of [[180, false], [539, false], [560, true], [NOON, true], [1240, true], [1261, false], [1439, false]] as const) {
    sky(w, clock);
    w.run(2);
    assert.equal(w.stats.food_truck > 0.6, open, String(clock));
    if (!open) assert.equal(w.stats.food_truck + w.audio.output, 0);
    assert.equal(w.audio.alive.some((n) => n.kind === 'source'), open, 'voices at ' + clock);
  }
}));

test('66. V3: pickup places are busy from 07:00 to 02:00, the hours that all three share in the order catalogue', () => game((w) => {
  for (let h = 0; h < 24; h++) {
    const all = delivery.PICKUP_HUBS.every((q) => delivery.DELIVERY_ORDERS.some((o) => o.hubId === q.id && delivery.wantedAt(o, h * 60 + 30)));
    assert.equal(hubStrength(h * 60 + 30) > 0, all, h + ':30');
  }
  assert.deepEqual([HUB_OPENS_MIN, HUB_CLOSES_MIN], [7 * 60, 2 * 60]);
  for (let m = 0; m < 1440; m++) {
    const v = hubStrength(m);
    assert.ok(m > 420 || m < 120 ? v > 0 && v <= 1 : v === 0, m + ' ' + v);
    assert.ok(Math.abs(hubStrength(m + 1) - v) <= 0.1 + 1e-9, 'no jump at ' + m);
    if (m >= 430 || m <= 110) assert.equal(v, 1, 'also over midnight: ' + m);
  }
  beside(w, HUB, 1);
  for (const [clock, open] of [[1439, true], [0, true], [100, true], [121, false], [300, false], [419, false], [435, true]] as const) {
    sky(w, clock);
    w.run(2);
    assert.equal(w.stats.delivery_hub > 0.9, open, String(clock));
    if (!open) assert.equal(w.stats.delivery_hub + w.audio.output, 0);
  }
  // Through midnight with a running clock.
  Object.assign(w.env, { clockMinutes: 1438, timeScale: 1 });
  for (let i = 0; i < 300; i++) { w.step(); assert.ok(w.stats.delivery_hub > 0.9); }
  assert.ok(w.env.clockMinutes < 10);
}));

test('67. V3: a cat calls or purrs every 12 to 18 seconds, unevenly, the same way in every game, also in the rain and at night', () => game((w) => {
  assert.deepEqual(CAT_GAP_S, [12, 18]);
  const stay = (q: Spot, clock: number, rain: number): number[] => { w.module.reset!(1); sky(w, clock, rain); w.to(q.x + 1, q.z); return callsAt(w, ['meow', 'purr'], 900); };
  const a = stay(CAT, NOON, 0);
  const gaps = gapsOf(a);
  assert.ok(a.length >= 50 && a.length <= 76, String(a.length));
  assert.ok(a[0]! <= 18.1);
  assert.ok(gaps.every((g) => g >= 11.9 && g <= 18.1), gaps.join());
  assert.ok(Math.max(...gaps) - Math.min(...gaps) > 4, 'uneven');
  assert.ok(w.stats.shots.meow > a.length / 3 && w.stats.shots.purr > a.length / 6, w.stats.shots.meow + ' ' + w.stats.shots.purr);
  assert.equal(w.stats.shots.order, 0);
  assert.deepEqual(stay(CAT, NOON, 0), a);
  assert.deepEqual(stay(CAT, DEEP_NIGHT, 0), a);
  assert.deepEqual(stay(CAT_SPOTS[0]!, NOON, 0), a, 'another shelter');
  assert.deepEqual(stay(CAT, NOON, 1), a, 'softer in the rain, but not less often');
}));

test('68. V3: the order bell rings every 9 to 22 seconds while the kitchens are open, and never after hours or at another place', () => game((w) => {
  assert.deepEqual(ORDER_GAP_S, [9, 22]);
  sky(w, NOON);
  for (const q of HUB_SPOTS) {
    w.module.reset!(1);
    w.to(q.x + 1, q.z);
    const gaps = gapsOf(callsAt(w, ['order'], 400));
    assert.ok(gaps.length >= 16 && gaps.every((g) => g >= 8.9 && g <= 22.1), q.id + ' ' + gaps.join());
    assert.equal(w.stats.shots.meow + w.stats.shots.purr, 0);
  }
  sky(w, 300);
  assert.equal(callsAt(w, ['order'], 200).length, 0);
  sky(w, NOON);
  w.to(TRUCK.x, TRUCK.z);
  assert.equal(callsAt(w, SHOT_NAMES_V3, 200).length, 0, 'a truck has neither cats nor a bell');
}));

test('69. V3: a call that is due waits for a context that the browser holds back, and missed calls do not pile up', async () => {
  await game(async (w) => {
    sky(w, NOON);
    w.audio.held = true;
    w.to(CAT.x + 1, CAT.z);
    w.run(100);
    await Promise.resolve();
    assert.equal(w.audio.nodes.length + w.audio.buffers + w.audio.writes, 0);
    assert.equal(callsOf(w), 0);
    w.audio.held = false;
    const at = callsAt(w, ['meow', 'purr'], 30);
    assert.ok(at.length >= 2 && at.length <= 3 && at[0]! < 2.5, at.join());
    assert.ok(gapsOf(at).every((g) => g >= 11.9 && g <= 18.1), at.join());
  });
  await game((w) => {
    sky(w, NOON);
    for (const { key, sites } of CORNERS) { w.to(sites[0]!.x + 1, sites[0]!.z); w.run(60, 0.1); assert.ok(w.stats[key] > 0.9); }
    assert.equal(w.stats.state, 'headless');
    assert.equal(callsOf(w) + w.stats.beds, 0);
  }, { createContext: () => null });
});

test('70. V3: the new samples are the same every time, finite, without a constant part, and worked out in small pieces', () => {
  for (const n of LOOPS_V3) {
    const a = makeLoop(n, 5);
    assert.deepEqual(a, makeLoop(n, 5));
    assert.notDeepEqual(a, makeLoop(n, 6));
    let top = 0, sum = 0, step = 0, pieces = 0;
    for (let i = 0; i < a.length; i++) { assert.ok(Number.isFinite(a[i])); top = Math.max(top, Math.abs(a[i]!)); sum += a[i]!; if (i) step = Math.max(step, Math.abs(a[i]! - a[i - 1]!)); }
    assert.ok(top > 0.5 && top <= 0.95, n + ' ' + top);
    assert.ok(Math.abs(sum / a.length) < 0.001, n);
    if (n === 'idle') assert.ok(Math.abs(a[0]! - a.at(-1)!) <= step, 'the engine clicks at the seam');
    else assert.ok(Math.abs(a[0]!) < 0.005 && Math.abs(a.at(-1)!) < 0.005, n + ' begins and ends in silence');
    for (const g = bakeLoop(n, 1); !g.next().done;) pieces++;
    assert.ok(pieces >= 4, n + ' ' + pieces);
  }
});

test('71. V3: the call of a cat is a voice whose pitch rises and falls while its mouth opens and closes', () => {
  const x = makeLoop('meow', 5);
  const slice = (from: number, to: number): Float32Array => x.slice(Math.floor(from * x.length), Math.floor(to * x.length));
  /** Loudest pitch between 380 and 740 Hz: the voice itself. */
  const voice = (from: number, to: number): number => {
    const part = slice(from, to);
    let best = 0, hz = 0;
    for (let f = 380; f <= 740; f += 5) { const v = strengthAt(part, f); if (v > best) { best = v; hz = f; } }
    return hz;
  };
  const [start, middle, end] = [voice(0.06, 0.14), voice(0.4, 0.5), voice(0.88, 0.96)];
  assert.ok(middle > start + 60 && middle > end + 80, [start, middle, end].join());
  // The second harmonic stands for the open mouth: 야. It is weak again at the end: 옹.
  const open = (from: number, to: number): number => { const f = voice(from, to); return strengthAt(slice(from, to), 2 * f) / strengthAt(slice(from, to), f); };
  assert.ok(open(0.4, 0.5) > open(0.88, 0.96) * 2, open(0.4, 0.5) + ' ' + open(0.88, 0.96));
  // No sharp edge: hardly anything of it lies above 5 kHz.
  let high = 0, all = 0;
  for (let f = 100; f < 12000; f += 100) { const e = strengthAt(x, f) ** 2; all += e; if (f > 5000) high += e; }
  assert.ok(high < all * 0.01, String(high / all));
});

/** How strongly the loudness of some samples swells at a rate, next to its mean. */
const pulseAt = (x: Float32Array, hz: number): number => {
  const envelope = new Float32Array(x.length);
  let y = 0, mean = 0;
  for (let i = 0; i < x.length; i++) { y += (Math.abs(x[i]!) - y) * 0.02; envelope[i] = y; mean += y / x.length; }
  for (let i = 0; i < x.length; i++) envelope[i]! -= mean;
  return strengthAt(envelope, hz) / mean;
};

test('72. V3: a purr pulses about 25 times per second, and the engine of a scooter 13 times, both low', () => {
  const purr = makeLoop('purr', 5), idle = makeLoop('idle', 5);
  const best = (x: Float32Array, from: number, to: number): number => { let top = 0, hz = 0; for (let f = from; f <= to; f += 0.25) { const v = pulseAt(x, f); if (v > top) { top = v; hz = f; } } return hz; };
  const third = purr.slice(0, Math.floor(purr.length / 3));
  assert.ok(Math.abs(best(third, 15, 40) - 25.5) < 1.5, String(best(third, 15, 40)));
  assert.ok(Math.abs(best(idle, 8, 20) - IDLE_HZ) < 0.5, String(best(idle, 8, 20)));
  assert.ok(pitchOf([...purr]) < 400 && pitchOf([...idle]) < 200);
});

test('73. V3: each recipe is made as asked: grass and breeze, a soft griddle with low voices, kitchens with a scooter', () => {
  for (const name of BEDS_V3) {
    const r = RECIPES_V3[name];
    const worst = r.level * r.layers.reduce((n, l) => n + 0.95 * l.gain * (1 + (l.sway?.[1] ?? 0)), 0);
    assert.ok(worst <= 0.95, name + ' ' + worst);
    assert.ok(r.layers.every((l) => l.filter.q <= 1 && (l.sway?.[1] ?? 0) < 1), 'no filter rings: ' + name);
    for (const l of r.layers) assert.ok((l.sweep ?? []).reduce((n, [, depth]) => n + depth, 0) < l.filter.hz * 0.6, 'no sweep reaches 0 Hz');
  }
  const { cat_shelter: grass, food_truck: truck, delivery_hub: hub } = RECIPES_V3;
  assert.ok(grass.layers.every((l) => l.loop === 'pink') && grass.level < RECIPES.wind.level);
  const griddle = truck.layers.find((l) => l.loop === 'hiss')!, queue = truck.layers.find((l) => l.loop === 'murmur')!;
  assert.ok(griddle.filter.type === 'bandpass' && griddle.filter.hz > 2500 && griddle.filter.hz < 5000);
  assert.ok(queue.filter.type === 'bandpass' && queue.filter.hz < 600 && queue.sweep!.length >= 1, 'low voices whose resonance moves');
  assert.ok(hub.layers.some((l) => l.loop === 'idle' && l.filter.hz <= 300) && hub.layers.every((l) => l.filter.hz < 700));
  for (const shot of SHOTS_V3.order) for (const p of shot.parts) assert.ok((p.wave === 'sine' || p.wave === 'triangle') && p.hz! >= 1300);
  for (const { name, variant } of CAT_CALLS) assert.ok(SHOTS_V3[name][variant], name + ' ' + variant);
});

test('74. V3: a call is played once from its beginning, and is never repeated', () => game((w) => {
  sky(w, NOON);
  w.to(CAT.x + 1, CAT.z);
  const once = new Set<Node>();
  for (let i = 0; i < 3600; i++) {
    w.step();
    for (const n of w.audio.alive) {
      if (n.kind !== 'source' || n.loop || once.has(n)) continue;
      once.add(n);
      assert.ok(n.stopped - n.started > 0.7 && n.stopped - n.started < 3.5, String(n.stopped - n.started));
      assert.ok(n.started - w.audio.currentTime < 0.1);
    }
  }
  assert.ok(once.size >= 6);
  assert.equal(once.size, w.stats.shots.meow + w.stats.shots.purr);
}));

test('75. V3: every single sound in every variant is heard, stays soft, has its own pitch and ends in silence', () => {
  const pitch: Record<ShotNameV3, readonly [number, number]> = { meow: [500, 1300], purr: [80, 500], order: [1300, 2600] };
  for (const name of SHOT_NAMES_V3) for (const [i, recipe] of SHOTS_V3[name].entries()) {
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
    assert.ok(a.peak > 0.015 && a.peak < 0.12, label);
    assert.ok(a.peak <= recipe.level * recipe.parts.reduce((n, p) => n + p.level * 1.5, 0), label);
    assert.ok(pitchOf(a.left) > pitch[name][0] && pitchOf(a.left) < pitch[name][1], label);
    assert.ok(Math.abs(a.left[0]!) < 1e-4 && Math.abs(a.left.at(-1)!) < 1e-4, label);
    // A click is a step that is large next to the sound around it.
    let step = 0;
    for (let k = 1; k < a.left.length; k++) step = Math.max(step, Math.abs(a.left[k]! - a.left[k - 1]!));
    assert.ok(step < a.peak * (name === 'order' ? 0.95 : 0.6), label + ' step ' + step);
    a.forget();
    a.pass(0.5);
    assert.ok(a.peak < 1e-6, name + ' leaves silence');
    e.dispose();
  }
});

test('76. V3, offline: half a minute at each kind of place is heard, soft, finite and the same every time', async () => {
  for (const [q, key] of [[CAT, 'cat_shelter'], [TRUCK, 'food_truck'], [HUB, 'delivery_hub']] as const) {
    const energies: number[] = [];
    for (let i = 0; i < 2; i++) await listenTo((w, a, run) => {
      sky(w, NOON);
      beside(w, q, q === TRUCK ? NEAR_TRUCK_M : 1.5);
      run(i ? 8 : 30);
      if (i === 0) {
        assert.ok(a.peak > 0.02 && a.peak < 0.4, key + ' ' + a.peak);
        assert.ok(a.loudness > 0.002 && a.loudness < 0.04, key + ' ' + a.loudness);
        if (key !== 'food_truck') assert.ok(callsOf(w) >= 1, key);
      }
      energies.push(a.energy);
    });
    await listenTo((w, a, run) => { sky(w, NOON); beside(w, q, q === TRUCK ? NEAR_TRUCK_M : 1.5); run(8); assert.equal(a.energy, energies[1], key); });
  }
});

test('77. V3, offline: the samples get softer with the distance, are exactly 0 beyond the radius, and lose their treble on the way', async () => {
  for (const [q, radius] of [[CAT, 16], [TRUCK, 22], [HUB, 24]] as const) {
    const loud: number[] = [], pitch: number[] = [];
    for (const part of [q === TRUCK ? 0.28 : 0.05, 0.5, 0.75, 1.01]) await listenTo((w, a, run) => {
      sky(w, NOON);
      beside(w, q, radius * part);
      run(2);
      a.forget();
      a.keep = true;
      run(5);
      loud.push(rms(a.left));
      pitch.push(pitchOf(a.left));
      if (part > 1) assert.equal(a.peak, 0, q.id);
    });
    assert.ok(loud[0]! > loud[1]! * 1.3 && loud[1]! > loud[2]! * 1.8 && loud[2]! > 0 && loud[3] === 0, q.id + ' ' + loud.join());
    assert.ok(pitch[0]! > pitch[2]! * 1.1, q.id + ' ' + pitch.join());
  }
});

test('78. V3, offline: closed trucks and pickup places are silent to the last sample, and rain is heard as asked', async () => {
  const loudness = async (q: Spot, clock: number, rain: number): Promise<number> => {
    let v = 0;
    await listenTo((w, a, run) => { sky(w, clock, rain); beside(w, q, q === TRUCK ? NEAR_TRUCK_M : 1.5); run(1.5); a.forget(); run(6); v = a.loudness; });
    return v;
  };
  assert.equal(await loudness(TRUCK, 480, 0) + await loudness(TRUCK, 1300, 0) + await loudness(HUB, 300, 0), 0);
  assert.ok(await loudness(HUB, 60, 0) > 0.002, 'an hour after midnight');
  const truck = await loudness(TRUCK, NOON, 1) / await loudness(TRUCK, NOON, 0);
  const cat = await loudness(CAT, NOON, 1) / await loudness(CAT, NOON, 0);
  assert.ok(Math.abs(truck - 0.4) < 0.04, String(truck));
  assert.ok(Math.abs(cat - 0.35) < 0.04, String(cat));
});

test('79. V3, offline: all ten beds, the bus and all ten single sounds at once at full level stay below 0.95', () => {
  const a = new Speakers();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 7);
  e.setVolumes(1, 1);
  e.setOpen(true);
  let shots = 0;
  for (let k = 0; k < 600; k++) {
    e.beginFrame();
    for (const b of ALL_BEDS) e.setBed(b, 1, 0, 1, 1);
    for (const n of ALL_SHOT_NAMES) { e.follow(n, 1, 0); if (e.shot(n, k % ALL_SHOTS[n].length, 1, 0)) shots++; }
    e.chime(k % 2, 1, 0);
    a.pass(1 / 30);
  }
  assert.ok(e.beds === 10 && shots > 40);
  assert.ok(a.peak > 0.2 && a.peak <= 0.95, String(a.peak));
  e.dispose();
});

test('80. V3: cats and kitchens are heard from their side, and the truck and its queue surround the guest', () => game((w) => {
  sky(w, NOON);
  for (const [q, names] of [[CAT, ['meow', 'purr']], [HUB, ['order']]] as const) {
    w.camera.matrixWorld.elements[0] = 1;
    w.to(q.x - 6, q.z);
    w.run(3);
    const n = callsOf(w);
    for (let i = 0; i < 900 && callsOf(w) === n; i++) w.step();
    assert.ok(callsOf(w) > n, names.join());
    assert.ok(w.audio.pans.length === 2 && w.audio.pans.every((p) => p > 0.5), 'on the right: ' + w.audio.pans.join());
    w.to(q.x + 6, q.z);
    w.run(0.3);
    assert.ok(w.audio.pans.every((p) => p < -0.5), 'on the left: ' + w.audio.pans.join());
    w.camera.matrixWorld.elements[0] = -1;
    w.run(0.3);
    assert.ok(w.audio.pans[0]! > 0.5, 'turns with the camera');
  }
  w.camera.matrixWorld.elements[0] = 1;
  w.to(AWAY.x, AWAY.z);
  w.run(1);
  beside(w, TRUCK, NEAR_TRUCK_M);
  w.run(3);
  assert.ok(w.stats.food_truck > 0.5 && w.audio.output > 0.02);
  assert.equal(w.stats.beds, 1);
  assert.equal(w.audio.pans.length, 0);
}));

test('81. V3: pause, room, sliders, car and radio work on the new places as on the old ones', () => game((w) => {
  settings.set('master', 1);
  settings.set('ambience', 1);
  sky(w, NOON);
  for (const { sites } of CORNERS) {
    const q = sites.at(-1)!;
    w.to(q.x + 2, q.z);
    w.run(3);
    const loops = (): number => { w.run(1.5); return Math.max(...w.audio.alive.filter((n) => n.kind === 'source' && n.loop).map((n) => w.audio.path(n))); };
    const free = loops();
    assert.ok(free > 0.02);
    settings.set('ambience', 0.5);
    assert.ok(Math.abs(loops() / free - 0.25) < 0.08, 'squared slider');
    settings.set('ambience', 1);
    w.me.vehicle = 9;
    assert.ok(loops() < free * 0.75);
    w.me.vehicle = null;
    radioState.set({ station: 1, onPhone: true });
    assert.ok(loops() < free * 0.4);
    radioState.set({ station: 0, onPhone: false });
    w.hud.screen = 'paused';
    silentWithin(w, 'paused');
    w.hud.screen = 'playing';
    w.run(3);
    w.ground.surface = 'indoor';
    silentWithin(w, 'indoor');
    assert.equal(w.audio.state, 'suspended');
    assert.equal(w.audio.alive.length, FIXED);
    w.ground.surface = 'stone';
    w.run(3);
    settings.set('master', 0);
    silentWithin(w, 'master');
    settings.set('master', 1);
  }
}));

test('82. V3: 20 000 random frames at the new places with NaN, Infinity and negative numbers keep every AudioParam finite and in range', () => game((w) => {
  const rng = numbers(4321);
  const pick = <T>(q: readonly T[]): T => q[Math.floor(rng() * q.length)]!;
  const odd = (v: number): number => (rng() < 0.03 ? pick([NaN, Infinity, -Infinity, -1e300, 1e300, -5, 1e9]) : v);
  const env = w.env as unknown as Record<string, number>;
  const seen: Record<BedNameV3, number> = { cat_shelter: 0, food_truck: 0, delivery_hub: 0 };
  let q: Spot = CAT, most = 0;
  for (let i = 0; i < 20000; i++) {
    if (i % 500 === 0) { q = pick(CORNERS[(i / 500) % 3]!.sites); sky(w, rng() < 0.7 ? NOON : rng() * 1440, rng() < 0.6 ? 0 : rng(), rng()); }
    if (i % 50 === 0) { w.to(q.x + rng() * 24 - 12, q.z + rng() * 24 - 12); w.hud.screen = rng() < 0.95 ? 'playing' : 'paused'; }
    const keep = { me: { ...w.me.position }, env: { ...w.env } };
    w.me.position.x = odd(w.me.position.x);
    w.me.position.z = odd(w.me.position.z);
    for (const k of ['night', 'rain', 'wetness', 'clockMinutes', 'timeScale']) env[k] = odd(env[k]!);
    w.camera.matrixWorld.elements[0] = odd(1);
    w.audio.pass(1 / 30);
    w.module.frame!.ui!({ frameDt: odd(1 / 30), alpha: 0, tick: i });
    for (const k of BEDS_V3) { assert.ok(w.stats[k] >= 0 && w.stats[k] <= 1, k); if (w.stats[k] > 0) seen[k]++; }
    most = Math.max(most, w.audio.alive.length);
    Object.assign(w.me.position, keep.me);
    Object.assign(w.env, keep.env);
  }
  assert.ok(Object.values(seen).every((n) => n > 1500), JSON.stringify(seen));
  for (const k of SHOT_NAMES_V3) assert.ok(w.stats.shots[k] > 0, k + ' was played');
  // Param.check() refuses broken, negative and too large values as they are written.
  assert.ok(w.audio.writes > 5000);
  for (const p of w.audio.params) assert.ok(Number.isFinite(p.value), p.name);
  assert.ok(most < 130, 'nodes do not pile up: ' + most);
  const e = new LifeSfxEngine(w.audio.port, 1);
  for (const v of BROKEN) for (const k of SHOT_NAMES_V3) { e.beginFrame(); e.follow(k, v, v); assert.equal(e.shot(k, 0, v, v), false); assert.equal(e.shot(k, v, 1, v), false); assert.equal(e.shot(k, 9, 1, 0), false); }
  for (const v of BROKEN) for (const k of BEDS_V3) e.setBed(k, v, v, v, v);
  assert.equal(e.shots + e.beds, 0);
  e.dispose();
}));

test('83. V3: between two calls a frame makes no node and writes no value, and a new place costs no more memory than an old one', () => game((w) => {
  sky(w, NOON);
  for (const q of [CAT, TRUCK, HUB]) {
    w.to(q.x + 1, q.z);
    w.run(5);
    let quiet = 0;
    for (let i = 0; i < 1200; i++) {
      const nodes = w.audio.nodes.length, writes = w.audio.writes, calls = callsOf(w);
      w.step();
      if (callsOf(w) !== calls) continue;
      quiet++;
      assert.deepEqual([w.audio.nodes.length, w.audio.writes], [nodes, writes], q.id);
    }
    assert.ok(quiet > 1100);
  }
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const e = { frameDt: 1e-6, alpha: 0, tick: 0 };
  const ui = w.module.frame!.ui!;
  /** Bytes per frame. V8 boxes some numbers by itself. One array or object for each place would be far more. */
  const bytes = (q: { x: number; z: number }): number => {
    w.to(q.x + 1, q.z);
    w.run(3);
    for (let i = 0; i < 20000; i++) ui(e);
    let least = Infinity;
    for (let k = 0; k < 5; k++) {
      gc();
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 1000; i++) ui(e);
      least = Math.min(least, (process.memoryUsage().heapUsed - before) / 1000);
    }
    return least;
  };
  const old = bytes(PHOTO);
  for (const q of [CAT, TRUCK, HUB, AWAY]) { const n = bytes(q); assert.ok(n < 2000 && n < old + 200, n + ' bytes per frame, before ' + old); }
}));

test('84. V3: loops are worked out one at a time, and only where they are needed', () => game((w) => {
  sky(w, NOON);
  const visit = (q: Spot): number => {
    const before = w.audio.buffers;
    beside(w, q, q === TRUCK ? NEAR_TRUCK_M : 1);
    for (let i = 0; i < 150; i++) { const n = w.audio.buffers; w.step(); assert.ok(w.audio.buffers - n <= 1); }
    return w.audio.buffers - before;
  };
  assert.equal(visit(CAT), 3, 'pink, meow and purr');
  assert.equal(visit(TRUCK), 3, 'hiss, crackle and murmur');
  assert.equal(visit(HUB), 2, 'brown and idle');
  assert.equal(visit(CAT) + visit(TRUCK) + visit(HUB), 0, 'each is made once');
  assert.ok(w.audio.bytes < 4_000_000, 'memory: ' + w.audio.bytes);
}));

test('85. V3: dispose() in the middle of every new sound leaves no node, buffer, listener or entry behind, and can be repeated', () => withPage(async (_, on) => {
  for (const [q, name] of [[CAT, 'meow'], [CAT, 'purr'], [HUB, 'order'], [TRUCK, null]] as const) {
    const w = world();
    await w.module.init();
    sky(w, NOON);
    w.to(q.x + 1, q.z);
    w.run(3);
    if (name) {
      // Until exactly this sound has just begun.
      for (let n = w.stats.shots[name], i = 0; i < 9000 && w.stats.shots[name] === n; i++) w.step();
      assert.ok(w.stats.shots[name] >= 1, name);
      w.run(0.2);
    }
    const stats = w.stats;
    assert.ok(w.audio.alive.length > FIXED);
    w.module.dispose();
    w.module.dispose();
    assert.equal(w.audio.alive.length, 0, String(name));
    assert.equal(w.audio.closes, 1);
    assert.equal(stats.cat_shelter + stats.food_truck + stats.delivery_hub + stats.beds, 0);
    assert.equal(stats.state, 'disposed');
    assert.ok(!('campusLifeSfxStats' in w.scene.userData));
    assert.equal([...on.values()].reduce((n, h) => n + h.size, 0), 0);
    for (const n of w.audio.nodes) {
      assert.ok(n.outs.size === 0 && n.onended === null);
      if (n.kind === 'source') assert.equal(n.buffer, null);
      if (n.kind === 'source' || n.kind === 'oscillator') assert.ok(n.stopped >= 0);
    }
    const made = w.audio.nodes.length;
    w.run(2);
    assert.equal(w.audio.nodes.length, made);
    w.audio.state = 'suspended';
    await w.module.init();
    w.run(3);
    assert.ok(w.audio.output > 0, 'and it can start again');
    w.module.dispose();
    assert.equal(w.audio.alive.length, 0);
  }
}));

test('86. V3: the module still makes its only AudioContext in one place, and needs no sound file', () => {
  const code = readdirSync(DIR).map((f) => readFileSync(DIR + f, 'utf8')).join('\n');
  assert.equal(code.match(/\bnew Ctor\(/g)?.length, 1);
  assert.doesNotMatch(code, /new (window\.|globalThis\.)?(webkit)?AudioContext|new Audio\(|Math\.random|\.(mp3|ogg|wav|m4a)\b/);
  // Values reach an AudioParam through safe_audio.ts and Glide only.
  assert.doesNotMatch(code, /\.(gain|frequency|Q|pan|playbackRate)\.(value|setValueAtTime|linearRampToValueAtTime|exponentialRampToValueAtTime|setTargetAtTime)\b/);
});

// ---- 13. fourth version: sports grounds, strings of lanterns and coffee kiosks

import {
  BEDS_V4, EVERY_BED, EVERY_RECIPE, KIOSK_CLOSES_MIN, KIOSK_OPENS_MIN, KIOSK_RADIUS_M, KIOSK_SITES, KIOSK_SPOTS, kioskStrength, LANTERN_RADIUS_M,
  LANTERN_SPANS, LANTERN_SPOTS, lanternStrength, LIFE_PLACES_V4, LOOPS_V4, RECIPES_V4, SPORT_CLOSES_MIN, SPORT_OPENS_MIN, SPORT_PROPS, SPORT_RADIUS_M,
  SPORT_SPOTS, sportStrength, type BedNameV4,
} from '../../src/audio/campus_life_sfx/index.ts';
import * as lanterns from '../../src/places/anam_night_lanterns/sites.ts';
import * as kiosks from '../../src/places/anam_v4_props_b2/sites.ts';
import * as sports from '../../src/places/campus_sports_craft/sites.ts';

const EVENING = 1320;
/** The three new kinds of places, with an hour and a night at which they are heard, and a place of each where nothing else is in reach. */
const PASTIMES: readonly { key: BedNameV4; sites: readonly Spot[]; radius: number; clock: number; night: number; alone: Spot }[] = [
  { key: 'sports_courts', sites: SPORT_SPOTS, radius: 42, clock: NOON, night: 0, alone: SPORT_SPOTS[0]! },
  { key: 'night_lanterns', sites: LANTERN_SPOTS, radius: 16, clock: EVENING, night: 1, alone: LANTERN_SPOTS[2]! },
  { key: 'coffee_kiosks', sites: KIOSK_SPOTS, radius: 16, clock: NOON, night: 0, alone: KIOSK_SPOTS[1]! },
];
const [SPORT, LANTERN, KIOSK] = PASTIMES as unknown as readonly [typeof PASTIMES[0], typeof PASTIMES[0], typeof PASTIMES[0]];
const mood = (w: World, clock: number, night: number, rain = 0): void => { sky(w, clock, rain); w.env.night = night; };
const v4Of = (w: World): number => BEDS_V4.reduce((n, k) => n + w.stats[k], 0);
/** What reaches the speakers in some seconds at a distance from the place of a kind that stands alone, after the fade has settled. */
async function heardAt(p: typeof PASTIMES[0], clock: number, night: number, rain: number, d = 1.5, seconds = 8): Promise<{ peak: number; rms: number; left: number[] }> {
  let result = { peak: NaN, rms: NaN, left: [] as number[] };
  await listenTo((w, a, run) => {
    mood(w, clock, night, rain);
    w.to(p.alone.x + d, p.alone.z);
    run(2);
    a.forget();
    a.keep = true;
    run(seconds);
    result = { peak: a.peak, rms: a.loudness, left: [...a.left] };
  });
  return result;
}
/** Share of the energy of some samples between two pitches. */
const shareOf = (x: ArrayLike<number>, from: number, to: number): number => {
  let part = 0, all = 0;
  for (let f = 40; f < 11500; f *= 1.03) { const e = strengthAt(x, f) ** 2 * f; all += e; if (f >= from && f < to) part += e; }
  return part / all;
};
/** Loudest sample of every 10 ms. */
const outline = (x: ArrayLike<number>): number[] => {
  const step = LOOP_RATE / 100;
  return Array.from({ length: Math.floor(x.length / step) }, (_, i) => { let top = 0; for (let k = 0; k < step; k++) top = Math.max(top, Math.abs(x[i * step + k]!)); return top; });
};

test('87. V4: three sports grounds, twelve strings of lanterns and three kiosks come from the modules that own them, and no coordinate is copied', () => {
  assert.equal(SPORT_PROPS, sports.PROP_SITES);
  assert.equal(LANTERN_SPANS, lanterns.LANTERN_SPANS);
  assert.equal(KIOSK_SITES, kiosks.KIOSK_SITES);
  assert.deepEqual(SPORT_SPOTS.map((q) => q.id), ['nokji_field', 'hwajeong_gym', 'aegineung']);
  assert.deepEqual(LANTERN_SPOTS, lanterns.LANTERN_SPANS.map(({ id, a, b }) => ({ id, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2 })));
  assert.deepEqual(KIOSK_SPOTS, kiosks.KIOSK_SITES.map(({ id, x, z }) => ({ id, x, z })));
  assert.deepEqual([LANTERN_SPOTS.length, KIOSK_SPOTS.length, new Set(LANTERN_SPANS.map((q) => q.district)).size], [12, 3, 3]);
  // The middle of the pitch lies half-way between opposite corner flags.
  const flag = (id: string): Spot => sports.PROP_SITES.find((q) => q.id === id)!;
  for (const [a, b] of [['corner_sw', 'corner_ne'], ['corner_se', 'corner_nw']] as const) {
    assert.ok(Math.hypot((flag(a).x + flag(b).x) / 2 - SPORT_SPOTS[0]!.x, (flag(a).z + flag(b).z) / 2 - SPORT_SPOTS[0]!.z) < 0.1, a);
  }
  const code = readdirSync(DIR).map((f) => readFileSync(DIR + f, 'utf8')).join('\n');
  for (const q of [...sports.PROP_SITES, ...SPORT_SPOTS, ...KIOSK_SPOTS, ...LANTERN_SPOTS]) {
    assert.ok(!code.includes(q.id), q.id + ' is written down in the module');
    assert.doesNotMatch(code, new RegExp('x: *' + q.x + '\\b|z: *' + q.z + '\\b|' + q.x + ', *' + q.z + '\\b'), q.id);
  }
});

test('88. V4: the pitch is heard up to its long sides, the other grounds at all their props, and two places of one kind are never in reach together', () => {
  assert.deepEqual([SPORT_RADIUS_M, LANTERN_RADIUS_M, KIOSK_RADIUS_M], [42, 16, 16]);
  assert.deepEqual(LIFE_PLACES_V4.map((p) => [p.kind, p.spots.length, p.radius]), [['sports_courts', 3, 42], ['night_lanterns', 12, 16], ['coffee_kiosks', 3, 16]]);
  for (const { spots, radius } of LIFE_PLACES_V4) for (const a of spots) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z), a.id);
    assert.ok(nearAnyPlace(a.x, a.z) && nearAnyPlace(a.x + radius * 0.99, a.z), a.id);
    for (const b of spots) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2 * radius, a.id + ' ' + b.id);
  }
  const [pitch, ...others] = SPORT_SPOTS;
  for (const ground of others) for (const q of sports.PROP_SITES) if (q.zone === ground.id) assert.ok(Math.hypot(q.x - ground.x, q.z - ground.z) < SPORT_RADIUS_M, q.id);
  const flag = (id: string): Spot => sports.PROP_SITES.find((q) => q.id === id)!;
  for (const [a, b] of [['corner_sw', 'corner_nw'], ['corner_se', 'corner_ne']] as const) {
    assert.ok(Math.hypot((flag(a).x + flag(b).x) / 2 - pitch!.x, (flag(a).z + flag(b).z) / 2 - pitch!.z) < SPORT_RADIUS_M, a + ' ' + b);
  }
  assert.equal(nearAnyPlace(AWAY.x, AWAY.z), false);
});

test('89. V4: the lists of the first three versions stay as they were, and the new beds follow after them', () => {
  assert.deepEqual([...BEDS_V4], ['sports_courts', 'night_lanterns', 'coffee_kiosks']);
  assert.deepEqual(EVERY_BED, [...ALL_BEDS, ...BEDS_V4]);
  for (const b of ALL_BEDS) assert.equal(EVERY_RECIPE[b], ALL_RECIPES[b]);
  for (const b of BEDS_V4) assert.equal(EVERY_RECIPE[b], RECIPES_V4[b]);
  assert.equal(LIFE_PLACES.length + LIFE_PLACES_V4.length, 13);
  assert.equal(new Set([...LOOPS, ...LOOPS_V3, ...LOOPS_V4]).size, 17);
});

test('90. V4: all 18 new places are loudest at the place, get softer all the way and are 0 from their radius on', () => game((w) => {
  for (const { key, sites, radius, clock, night } of PASTIMES) for (const q of sites) for (const [ux, uz] of [[1, 0], [0, -1], [-0.6, 0.8]] as const) {
    mood(w, clock, night);
    let before = Infinity;
    for (let d = 0; d < radius; d += 0.5) {
      w.to(q.x + ux * d, q.z + uz * d);
      w.step(0);
      const v = w.stats[key];
      assert.ok(v > 0 && v < before && v <= 1, key + ' ' + q.id + ' ' + d + ' ' + v);
      if (d === 0) assert.equal(v, 1, q.id);
      before = v;
    }
    assert.ok(before < 0.02, key + ' fades out');
    // The pitch begins less than a metre behind the reach of the gym.
    for (const d of [radius + 0.001, radius + 0.5]) { w.to(q.x + ux * d, q.z + uz * d); w.step(0); assert.equal(w.stats[key], 0, q.id + ' ' + d); }
  }
}));

test('91. V4: each new place is heard at the speakers, and out of reach the output is exactly 0, no voice is left and the context rests', () => game((w) => {
  for (const { key, sites, clock, night } of PASTIMES) for (const q of sites) {
    mood(w, clock, night);
    w.to(q.x + 1, q.z);
    w.run(4);
    assert.ok(w.stats[key] > 0.9 && w.stats.beds >= 1 && w.audio.output > 0.02, key + ' ' + q.id);
    w.to(AWAY.x, AWAY.z);
    w.run(1);
    assert.deepEqual([w.audio.output, w.stats.beds, v4Of(w), w.audio.alive.length], [0, 0, 0, FIXED], q.id);
    w.run(2);
    assert.equal(w.audio.state, 'suspended');
  }
  assert.equal(w.made, 1, 'one context for all of them');
}));

test('92. V4: people play from 08:00 to 20:00 only, and never in the rain', () => {
  assert.deepEqual([SPORT_OPENS_MIN, SPORT_CLOSES_MIN], [8 * 60, 20 * 60]);
  for (let m = 0; m < 1440; m++) {
    const v = sportStrength(m, 0);
    assert.ok(m > 480 && m < 1200 ? v > 0 && v <= 1 : v === 0, m + ' ' + v);
    assert.ok(Math.abs(sportStrength(m + 1, 0) - v) <= 0.1 + 1e-9, 'no jump at ' + m);
    if (m >= 490 && m <= 1190) assert.equal(v, 1, String(m));
    for (const rain of [0.12, 0.3, 1]) assert.equal(sportStrength(m, rain), 0, m + ' in the rain');
  }
  for (let r = 0; r < 0.2; r += 0.01) assert.ok(sportStrength(NOON, r + 0.01) <= sportStrength(NOON, r), 'less with every drop');
  for (const v of BROKEN) assert.equal(sportStrength(v, 0) + sportStrength(NOON, v), 0);
});

test('93. V4: lanterns are heard as far as they shine, on dry nights only', () => {
  for (let n = 0; n <= 1; n += 0.01) {
    assert.equal(lanternStrength(n, 0), lanterns.glowOf(n), String(n));
    for (const rain of [0.12, 0.5, 1]) assert.equal(lanternStrength(n, rain), 0);
  }
  assert.deepEqual([lanternStrength(0, 0), lanternStrength(lanterns.GLOW_FROM, 0), lanternStrength(lanterns.GLOW_FULL, 0), lanternStrength(1, 0)], [0, 0, 1, 1]);
  assert.ok(lanternStrength((lanterns.GLOW_FROM + lanterns.GLOW_FULL) / 2, 0) > 0.4);
  for (const v of BROKEN) assert.equal(lanternStrength(v, 0) + lanternStrength(1, v), 0);
});

test('94. V4: the kiosks sell from 08:00 to 21:00, in any weather', () => game((w) => {
  assert.deepEqual([KIOSK_OPENS_MIN, KIOSK_CLOSES_MIN], [8 * 60, 21 * 60]);
  for (let m = 0; m < 1440; m++) {
    const v = kioskStrength(m);
    assert.ok(m > 480 && m < 1260 ? v > 0 && v <= 1 : v === 0, m + ' ' + v);
    assert.ok(Math.abs(kioskStrength(m + 1) - v) <= 0.1 + 1e-9, 'no jump at ' + m);
    if (m >= 490 && m <= 1250) assert.equal(v, 1, String(m));
  }
  for (const v of BROKEN) assert.equal(kioskStrength(v), 0);
  w.to(KIOSK.alone.x + 1, KIOSK.alone.z);
  for (const rain of [0, 0.4, 1]) { mood(w, NOON, 0, rain); w.run(1); assert.ok(w.stats.coffee_kiosks > 0.9, 'rain ' + rain); }
}));

test('95. V4: in the game each kind keeps its own hours, night and weather, and a closed one has no voice', () => game((w) => {
  const scenes: readonly [typeof PASTIMES[0], number, number, number, boolean][] = [
    [SPORT, 479, 0, 0, false], [SPORT, 495, 0, 0, true], [SPORT, 1185, 0.5, 0, true], [SPORT, 1201, 1, 0, false], [SPORT, DEEP_NIGHT, 1, 0, false], [SPORT, NOON, 0, 0.5, false], [SPORT, NOON, 0, 1, false],
    [LANTERN, NOON, 0, 0, false], [LANTERN, 1100, 0.3, 0, false], [LANTERN, 1200, 0.7, 0, true], [LANTERN, DEEP_NIGHT, 1, 0, true], [LANTERN, EVENING, 1, 0.5, false], [LANTERN, EVENING, 1, 1, false],
    [KIOSK, 479, 0, 0, false], [KIOSK, 495, 0, 0, true], [KIOSK, 1245, 1, 0, true], [KIOSK, 1261, 1, 0, false], [KIOSK, DEEP_NIGHT, 1, 0, false], [KIOSK, NOON, 0, 1, true],
  ];
  for (const [p, clock, night, rain, open] of scenes) {
    const label = p.key + ' ' + [clock, night, rain].join();
    mood(w, clock, night, rain);
    w.to(p.alone.x + 1, p.alone.z);
    w.run(3);
    assert.equal(w.stats[p.key] > 0.9, open, label);
    assert.equal(w.audio.alive.some((n) => n.kind === 'source'), open, label);
    if (!open) assert.equal(w.stats[p.key] + w.audio.output, 0, label);
    assert.equal(v4Of(w), w.stats[p.key], 'no other new sound: ' + label);
    assert.equal(w.stats.beds, open ? 1 : 0, label);
  }
}));

test('96. V4: closing time, nightfall and the first rain fade a sound that is heard, and it comes back afterwards', () => game((w) => {
  const change = (p: typeof PASTIMES[0], end: () => void): void => {
    mood(w, p.clock, p.night);
    w.to(p.alone.x + 1, p.alone.z);
    w.run(3);
    assert.ok(w.audio.output > 0.02, p.key);
    end();
    w.step();
    assert.ok(w.audio.output > 0, 'no cut: ' + p.key);
    w.run(1);
    assert.deepEqual([w.audio.output, w.stats.beds, w.stats[p.key]], [0, 0, 0], p.key);
    mood(w, p.clock, p.night);
    w.run(4);
    assert.ok(w.audio.output > 0.02, 'again: ' + p.key);
  };
  change(SPORT, () => { w.env.rain = 0.2; });
  change(SPORT, () => { w.env.clockMinutes = 1200; });
  change(LANTERN, () => { w.env.rain = 0.2; });
  change(LANTERN, () => { w.env.night = 0; });
  change(KIOSK, () => { w.env.clockMinutes = 1260; });
  // Up to closing time with a running clock: softer all the way, without a jump.
  mood(w, 1188, 0);
  w.env.timeScale = 1;
  w.to(SPORT.alone.x + 1, SPORT.alone.z);
  let before = 1;
  for (let i = 0; i < 260; i++) { w.step(0.05); const v = w.stats.sports_courts; assert.ok(v <= before && before - v < 0.02, w.env.clockMinutes + ' ' + v); before = v; }
  assert.equal(before, 0);
}));

test('97. V4: the new loops are the same every time, finite, within -1..1, without a constant part and a seam, and worked out in small pieces', () => {
  for (const n of LOOPS_V4) {
    const a = makeLoop(n, 5);
    assert.deepEqual(a, makeLoop(n, 5));
    assert.notDeepEqual(a, makeLoop(n, 6));
    let top = 0, sum = 0, step = 0, pieces = 0;
    for (let i = 0; i < a.length; i++) { assert.ok(Number.isFinite(a[i])); top = Math.max(top, Math.abs(a[i]!)); sum += a[i]!; if (i) step = Math.max(step, Math.abs(a[i]! - a[i - 1]!)); }
    assert.ok(top > 0.5 && top <= 0.95, n + ' ' + top);
    assert.ok(Math.abs(sum / a.length) < 0.001, n);
    assert.ok(Math.abs(a[0]! - a.at(-1)!) <= step, n + ' clicks at the seam');
    for (const g = bakeLoop(n, 1); !g.next().done;) pieces++;
    assert.ok(pieces >= 4, n + ' ' + pieces);
  }
});

test('98. V4: a ball is a low thud that dies away quickly, again and again, with pauses', () => {
  const x = makeLoop('bounce', 5);
  assert.ok(shareOf(x, 40, 350) > 0.8, 'low: ' + shareOf(x, 40, 350));
  const loud = outline(x);
  const thuds = loud.flatMap((v, i) => (v > 0.15 && v >= Math.max(...loud.slice(Math.max(0, i - 8), i + 9)) ? [i] : []));
  assert.ok(thuds.length >= 8 && thuds.length <= 40, 'thuds: ' + thuds.length);
  for (const i of thuds) if (i + 20 < loud.length && !thuds.some((k) => k > i && k < i + 25)) assert.ok(loud[i + 20]! < loud[i]! * 0.12, 'dies away at ' + i);
  assert.ok(loud.filter((v) => v < 0.02).length > loud.length * 0.4, 'pauses');
});

test('99. V4: beside the court a whistle near 2 kHz and cheers come now and then, far away and softer than the ball', () => {
  const x = makeLoop('sideline', 5);
  const second = (from: number, to: number): Float32Array => x.slice(from * LOOP_RATE, to * LOOP_RATE);
  assert.ok(shareOf(second(1.15, 1.8), 1800, 2300) > 0.9, 'whistle');
  assert.ok(shareOf(second(9.1, 9.7), 1800, 2300) > 0.9, 'whistle');
  assert.ok(shareOf(second(4.4, 6), 100, 1500) > 0.9, 'cheers');
  const loud = outline(x);
  assert.ok(loud.filter((v) => v < 0.02).length > loud.length * 0.4, 'now and then');
  // Neither ends at once: the stand answers.
  assert.ok(rms(second(1.8, 2)) > 0.01 && rms(second(3, 4)) < 0.002);
  const [ball, , side] = RECIPES_V4.sports_courts.layers;
  assert.ok(ball!.loop === 'bounce' && side!.loop === 'sideline' && side!.gain < ball!.gain * 0.4 && side!.filter.type === 'lowpass' && side!.filter.hz <= 3000);
});

test('100. V4: lanterns rustle in groups over the low air of the lane, bells ring in the key of the campus, and nothing hisses', async () => {
  const paper = makeLoop('paper', 5), bells = makeLoop('windbell', 5);
  const loud = outline(paper), top = Math.max(...loud);
  assert.ok(loud.filter((v) => v > top * 0.25).length > loud.length * 0.1 && loud.filter((v) => v < top * 0.05).length > loud.length * 0.15, 'groups with pauses');
  const strongest = Array.from({ length: 160 }, (_, i) => 900 + i * 10).reduce((a, b) => (strengthAt(bells, b) > strengthAt(bells, a) ? b : a));
  assert.ok(PENTATONIC_HZ.some((hz) => Math.abs(2 * hz - strongest) <= 10), String(strongest));
  assert.ok(RECIPES_V4.night_lanterns.layers.every((l) => l.filter.hz <= 3000 && l.filter.type !== 'highpass'));
  const { left } = await heardAt(LANTERN, EVENING, 1, 0);
  assert.ok(shareOf(left, 40, 1000) > 0.5, 'low and middle: ' + shareOf(left, 40, 1000));
  assert.ok(shareOf(left, 3500, 11500) < 0.02, 'no hiss: ' + shareOf(left, 3500, 11500));
});

test('101. V4: steam swells and sinks with pauses in between, and cups are short, clear touches', () => {
  const steam = outline(makeLoop('espresso', 5)), top = Math.max(...steam);
  const hissing = steam.map((v) => v > top * 0.1);
  assert.ok(hissing.filter(Boolean).length > steam.length * 0.15 && hissing.filter(Boolean).length < steam.length * 0.4, 'now and then');
  const begin = hissing.indexOf(true), full = steam.findIndex((v) => v > top * 0.6);
  assert.ok(full - begin >= 8, 'it swells: ' + (full - begin) * 10 + ' ms');
  const cups = makeLoop('cups', 5), clinks = outline(cups);
  assert.ok(clinks.filter((v) => v > 0.1).length < clinks.length * 0.15, 'short');
  assert.ok(clinks.filter((v, i) => v > 0.2 && !(clinks[i - 1]! > 0.2)).length >= 4, 'several');
  assert.ok(shareOf(cups, 1600, 6500) > 0.95, 'clay: ' + shareOf(cups, 1600, 6500));
  const [wand, china] = RECIPES_V4.coffee_kiosks.layers;
  assert.ok(wand!.loop === 'espresso' && wand!.filter.type === 'bandpass' && china!.loop === 'cups' && china!.gain < wand!.gain);
});

test('102. V4: no new bed can pass 0.95, no filter rings and no sweep reaches 0 Hz', () => {
  for (const name of BEDS_V4) {
    const r = RECIPES_V4[name];
    const worst = r.level * r.layers.reduce((n, l) => n + 0.95 * l.gain * (1 + (l.sway?.[1] ?? 0)), 0);
    assert.ok(worst > 0 && worst <= 0.95, name + ' ' + worst);
    for (const l of r.layers) {
      assert.ok(l.filter.q <= 1 && (l.sway?.[1] ?? 0) < 1 && (l.rate ?? 1) >= 0.5 && (l.rate ?? 1) <= 2, name);
      assert.ok((l.sweep ?? []).reduce((n, [, depth]) => n + depth, 0) < l.filter.hz * 0.6, name);
    }
    assert.ok(r.far < r.near);
  }
});

test('103. V4, offline: each kind of place is heard, soft, finite, without clipping and the same every time', async () => {
  for (const p of PASTIMES) {
    const a = await heardAt(p, p.clock, p.night, 0, 1.5, 15);
    assert.ok(a.peak > 0.03 && a.peak < 0.4, p.key + ' peak ' + a.peak);
    assert.ok(a.rms > 0.004 && a.rms < 0.04, p.key + ' rms ' + a.rms);
    assert.ok(a.left.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), p.key);
    const b = await heardAt(p, p.clock, p.night, 0, 1.5, 4);
    assert.deepEqual(b.left, a.left.slice(0, b.left.length), p.key);
  }
});

test('104. V4, offline: the samples get softer with the distance, lose their treble on the way and are exactly 0 beyond the radius', async () => {
  for (const p of PASTIMES) {
    const [near, middle, far, out] = [await heardAt(p, p.clock, p.night, 0, p.radius * 0.05), await heardAt(p, p.clock, p.night, 0, p.radius * 0.5), await heardAt(p, p.clock, p.night, 0, p.radius * 0.75), await heardAt(p, p.clock, p.night, 0, p.radius * 1.01)];
    assert.ok(near!.rms > middle!.rms * 1.5 && middle!.rms > far!.rms * 1.8 && far!.rms > 0, p.key + ' ' + [near, middle, far].map((q) => q!.rms).join());
    assert.equal(out!.peak, 0, p.key);
    assert.ok(pitchOf(near!.left) > pitchOf(far!.left) * 1.1, p.key + ' treble');
  }
});

test('105. V4, offline: out of hours, by day and in the rain every sample is exactly 0', async () => {
  const silent: readonly [typeof PASTIMES[0], number, number, number][] = [
    [SPORT, 420, 0, 0], [SPORT, 1230, 1, 0], [SPORT, DEEP_NIGHT, 1, 0], [SPORT, NOON, 0, 0.3], [SPORT, NOON, 0, 1],
    [LANTERN, NOON, 0, 0], [LANTERN, 1080, 0.29, 0], [LANTERN, EVENING, 1, 0.3], [LANTERN, EVENING, 1, 1],
    [KIOSK, 420, 0, 0], [KIOSK, 1290, 1, 0], [KIOSK, DEEP_NIGHT, 1, 0],
  ];
  for (const [p, clock, night, rain] of silent) assert.equal((await heardAt(p, clock, night, rain, 1.5, 4)).peak, 0, p.key + ' ' + [clock, night, rain].join());
  const [dry, wet] = [await heardAt(KIOSK, NOON, 0, 0), await heardAt(KIOSK, NOON, 0, 1)];
  assert.ok(Math.abs(wet.rms / dry.rms - 1) < 0.02, 'rain does not close a kiosk');
});

test('106. V4, offline: dusk brings the lanterns up slowly', async () => {
  const dusk = (lanterns.GLOW_FROM + lanterns.GLOW_FULL) / 2;
  const [half, full] = [await heardAt(LANTERN, 1130, dusk, 0), await heardAt(LANTERN, EVENING, 1, 0)];
  assert.ok(Math.abs(half.rms / full.rms - lanterns.glowOf(dusk)) < 0.05, String(half.rms / full.rms));
});

test('107. V4, offline: all thirteen beds, the bus and all ten single sounds at once at full level stay below 0.95', () => {
  const a = new Speakers();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 7);
  e.setVolumes(1, 1);
  e.setOpen(true);
  for (let k = 0; k < 450; k++) {
    e.beginFrame();
    for (const b of EVERY_BED) e.setBed(b, 1, 0, 1, 1);
    for (const n of ALL_SHOT_NAMES) { e.follow(n, 1, 0); e.shot(n, k % ALL_SHOTS[n].length, 1, 0); }
    e.chime(k % 2, 1, 0);
    a.pass(1 / 30);
  }
  assert.equal(e.beds, 13);
  assert.ok(a.peak > 0.2 && a.peak <= 0.95, String(a.peak));
  e.dispose();
});

test('108. V4: the new places are heard from their side, and turn with the camera', () => game((w) => {
  for (const { alone: q, clock, night } of PASTIMES) {
    mood(w, clock, night);
    w.camera.matrixWorld.elements[0] = 1;
    w.to(q.x - 6, q.z);
    w.run(3);
    assert.ok(w.audio.pans.length === 1 && w.audio.pans[0]! > 0.5, q.id);
    w.to(q.x + 6, q.z);
    w.run(0.3);
    assert.ok(w.audio.pans[0]! < -0.5, q.id);
    w.camera.matrixWorld.elements[0] = -1;
    w.run(0.3);
    assert.ok(w.audio.pans[0]! > 0.5, q.id);
    w.to(AWAY.x, AWAY.z);
    w.run(1);
  }
}));

test('109. V4: pause, menu, room, sliders at 0, car and radio work on the new places as on the old ones', () => game((w) => {
  settings.set('master', 1);
  settings.set('ambience', 1);
  for (const { alone: q, clock, night } of PASTIMES) {
    mood(w, clock, night);
    w.to(q.x + 1, q.z);
    w.run(3);
    const loops = (): number => { w.run(1.5); return Math.max(...w.audio.alive.filter((n) => n.kind === 'source' && n.loop).map((n) => w.audio.path(n))); };
    const free = loops();
    assert.ok(free > 0.02, q.id);
    for (const key of ['master', 'ambience'] as const) {
      settings.set(key, 0.5);
      assert.ok(Math.abs(loops() / free - 0.25) < 0.1, 'squared slider: ' + loops() / free);
      settings.set(key, 1);
    }
    w.me.vehicle = 9;
    assert.ok(loops() < free * 0.8);
    w.me.vehicle = null;
    radioState.set({ station: 1, onPhone: true });
    assert.ok(loops() < free * 0.5);
    radioState.set({ station: 0, onPhone: false });
    for (const screen of ['paused', 'title', 'map']) { w.hud.screen = screen; silentWithin(w, screen); assert.equal(v4Of(w), 0); w.hud.screen = 'playing'; w.run(3); assert.ok(w.audio.output > 0); }
    w.ground.surface = 'indoor';
    silentWithin(w, 'indoor');
    w.ground.surface = 'stone';
    w.run(3);
    for (const key of ['master', 'ambience'] as const) { settings.set(key, 0); silentWithin(w, key); settings.set(key, 1); w.run(3); }
    assert.ok(w.audio.output > 0);
  }
}));

test('110. V4: without Web Audio, with a device that fails and in bare Node the new places never throw', async () => {
  for (const options of [{ createContext: () => null }, { createContext: () => { throw new Error('no device'); } }, { createContext: undefined }]) await game((w) => {
    for (const { key, sites, clock, night } of PASTIMES) for (const q of sites) {
      mood(w, clock, night);
      w.to(q.x + 1, q.z);
      w.run(3, 0.1);
      assert.ok(w.stats[key] > 0.9, q.id);
    }
    assert.deepEqual([w.stats.state, w.stats.beds, w.audio.nodes.length], ['headless', 0, 0]);
    w.module.reset!(1);
    w.run(1);
  }, options);
});

test('111. V4: a context that the browser holds back gets no node, no buffer and no value from the new places', () => game(async (w) => {
  w.audio.held = true;
  for (const { alone: q, clock, night } of PASTIMES) { mood(w, clock, night); w.to(q.x + 1, q.z); w.run(5); }
  await Promise.resolve();
  assert.equal(w.audio.nodes.length + w.audio.buffers + w.audio.writes, 0);
  w.audio.held = false;
  w.run(4);
  assert.ok(w.audio.output > 0.02, 'starts as soon as it may');
}));

test('112. V4: 20 000 random frames at the new places with NaN, Infinity and negative numbers keep every AudioParam finite and in range', () => game((w) => {
  const rng = numbers(8642);
  const pick = <T>(q: readonly T[]): T => q[Math.floor(rng() * q.length)]!;
  const odd = (v: number): number => (rng() < 0.03 ? pick([NaN, Infinity, -Infinity, -1e300, 1e300, -5, 1e9]) : v);
  const env = w.env as unknown as Record<string, number>;
  const seen: Record<BedNameV4, number> = { sports_courts: 0, night_lanterns: 0, coffee_kiosks: 0 };
  let p = SPORT, q: Spot = p.alone, most = 0;
  for (let i = 0; i < 20000; i++) {
    if (i % 500 === 0) { p = PASTIMES[(i / 500) % 3]!; q = pick(p.sites); mood(w, rng() < 0.7 ? p.clock : rng() * 1440, rng() < 0.7 ? p.night : rng(), rng() < 0.7 ? 0 : rng()); }
    if (i % 50 === 0) { w.to(q.x + rng() * 24 - 12, q.z + rng() * 24 - 12); w.hud.screen = rng() < 0.95 ? 'playing' : 'paused'; }
    const keep = { me: { ...w.me.position }, env: { ...w.env } };
    w.me.position.x = odd(w.me.position.x);
    w.me.position.z = odd(w.me.position.z);
    for (const k of ['night', 'rain', 'wetness', 'clockMinutes', 'timeScale']) env[k] = odd(env[k]!);
    w.camera.matrixWorld.elements[0] = odd(1);
    w.audio.pass(1 / 30);
    w.module.frame!.ui!({ frameDt: odd(1 / 30), alpha: 0, tick: i });
    for (const k of BEDS_V4) { assert.ok(w.stats[k] >= 0 && w.stats[k] <= 1, k); if (w.stats[k] > 0) seen[k]++; }
    most = Math.max(most, w.audio.alive.length);
    Object.assign(w.me.position, keep.me);
    Object.assign(w.env, keep.env);
  }
  assert.ok(Object.values(seen).every((n) => n > 1000), JSON.stringify(seen));
  for (const v of w.audio.params) assert.ok(Number.isFinite(v.value), v.name);
  assert.ok(most < 130, 'nodes do not pile up: ' + most);
  const a = new FakeAudio();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 1);
  for (const v of BROKEN) for (const k of BEDS_V4) { e.beginFrame(); e.setBed(k, v, v, v, v); }
  assert.equal(e.beds, 0);
  assert.equal(a.alive.length, FIXED);
  e.dispose();
}));

test('113. V4: once a new place is heard, no frame makes a node or a buffer or writes a value, and it costs no more memory than an old one', () => game((w) => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const e = { frameDt: 1e-6, alpha: 0, tick: 0 };
  const ui = w.module.frame!.ui!;
  const bytes = (q: Spot, clock: number, night: number): number => {
    mood(w, clock, night);
    w.to(q.x + 1, q.z);
    w.run(4);
    for (let i = 0; i < 20000; i++) ui(e);
    let least = Infinity;
    for (let k = 0; k < 5; k++) {
      gc();
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 1000; i++) ui(e);
      least = Math.min(least, (process.memoryUsage().heapUsed - before) / 1000);
    }
    return least;
  };
  const old = bytes(PHOTO, NOON, 0);
  for (const { key, alone: q, clock, night } of PASTIMES) {
    mood(w, clock, night);
    w.to(q.x + 1, q.z);
    w.run(4);
    // Thuds, whistles, bells and steam are part of the loops, so this holds for all of the 90 seconds.
    const before = [w.audio.nodes.length, w.audio.buffers, w.audio.writes, w.audio.alive.length];
    w.run(90);
    assert.deepEqual([w.audio.nodes.length, w.audio.buffers, w.audio.writes, w.audio.alive.length], before, key);
    const n = bytes(q, clock, night);
    assert.ok(n < 2000 && n < old + 200, key + ' ' + n + ' bytes per frame, before ' + old);
  }
}));

test('114. V4: loops are worked out one at a time, only where they are needed, and only once', () => game((w) => {
  const visit = (p: typeof PASTIMES[0]): number => {
    const before = w.audio.buffers;
    mood(w, p.clock, p.night);
    w.to(p.alone.x + 1, p.alone.z);
    for (let i = 0; i < 150; i++) { const n = w.audio.buffers; w.step(); assert.ok(w.audio.buffers - n <= 1); }
    return w.audio.buffers - before;
  };
  assert.equal(visit(SPORT), 2, 'bounce and sideline');
  assert.equal(visit(LANTERN), 4, 'brown, pink, paper and windbell');
  assert.equal(visit(KIOSK), 2, 'espresso and cups');
  assert.equal(visit(SPORT) + visit(LANTERN) + visit(KIOSK), 0, 'each is made once');
  assert.ok(w.audio.bytes < 7_000_000, 'memory: ' + w.audio.bytes);
}));

test('115. V4: dispose() and reset() in the middle of every new sound leave nothing behind, and can be repeated', () => withPage(async (_, on) => {
  for (const { key, alone: q, clock, night } of PASTIMES) {
    const w = world();
    await w.module.init();
    mood(w, clock, night);
    w.to(q.x + 1, q.z);
    w.run(3);
    const stats = w.stats;
    assert.ok(stats[key] > 0.9 && w.audio.alive.length > FIXED, key);
    w.module.reset!(1);
    w.module.reset!(1);
    assert.deepEqual([w.audio.alive.length, stats[key]], [FIXED, 0], 'reset() ends it');
    w.run(3);
    assert.ok(w.audio.output > 0, 'and it comes back');
    for (let i = 0; i < 3; i++) w.module.dispose();
    assert.deepEqual([w.audio.alive.length, w.audio.closes, stats[key], stats.beds, stats.state], [0, 1, 0, 0, 'disposed'], key);
    assert.ok(!('campusLifeSfxStats' in w.scene.userData));
    assert.equal([...on.values()].reduce((n, h) => n + h.size, 0), 0);
    for (const n of w.audio.nodes) {
      assert.ok(n.outs.size === 0 && n.onended === null);
      if (n.kind === 'source') assert.equal(n.buffer, null);
      if (n.kind === 'source' || n.kind === 'oscillator') assert.ok(n.stopped >= 0);
    }
    const made = w.audio.nodes.length;
    w.run(2);
    assert.equal(w.audio.nodes.length, made, 'a disposed module does nothing');
    w.audio.state = 'suspended';
    await w.module.init();
    w.run(3);
    assert.ok(w.audio.output > 0, 'and it can start again');
    w.module.dispose();
    assert.equal(w.audio.alive.length, 0);
  }
}));

// ---- 14. fifth version: ceremonial flags, autumn leaves and taxi stands

import {
  BEDS_V5, CARPET_RADIUS_M, CARPET_SITES, CARPET_SPOTS, carpetStrength, ENGINE_BEDS, ENGINE_RECIPES, FLAG_RADIUS_M, FLAG_SITES, FLAG_SPOTS, FLAG_WET_CALM, flagClarity, flagStrength,
  LEAVES_SOAKED, LIFE_PLACES_V5, LOOPS_V5, olderCloseness, RECIPES_V5, STANDS, TAXI_DAWN, TAXI_IDLE_HZ, TAXI_RADIUS_M, TAXI_SPOTS, TAXI_USUAL, taxiStrength, YIELD_BELOW, yieldTo,
  type BedNameV5,
} from '../../src/audio/campus_life_sfx/index.ts';
import { falloff } from '../../src/audio/campus_water_sfx/sites.ts';
import * as taxis from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import * as carpets from '../../src/places/campus_autumn_carpet/sites.ts';
import * as cloth from '../../src/places/ku_ceremonial_flags/craft.ts';
import * as flags from '../../src/places/ku_ceremonial_flags/sites.ts';

/** The three new kinds of places, and a place of each with no older place in reach. */
interface Square { readonly key: BedNameV5; readonly sites: readonly Spot[]; readonly radius: number; readonly alone: Spot }
const FLAGS: Square = { key: 'ceremonial_flags', sites: FLAG_SPOTS, radius: 28, alone: at(FLAG_SPOTS, 'business') };
const CARPET: Square = { key: 'autumn_carpet', sites: CARPET_SPOTS, radius: 18, alone: at(CARPET_SPOTS, 'squirrel_trail') };
const TAXI: Square = { key: 'taxi_stands', sites: TAXI_SPOTS, radius: 22, alone: at(TAXI_SPOTS, 'anam_hospital') };
const SQUARES: readonly Square[] = [FLAGS, CARPET, TAXI];
/** An hour of the evening rush, when a taxi stand is at its loudest. */
const RUSH = 1110;
const v5Of = (w: World): number => BEDS_V5.reduce((n, k) => n + w.stats[k], 0);
async function heardV5(p: Square, { clock = RUSH, rain = 0, wetness = 0, d = 1.5, seconds = 8 } = {}): Promise<{ peak: number; rms: number; left: number[] }> {
  let result = { peak: NaN, rms: NaN, left: [] as number[] };
  await listenTo((w, a, run) => {
    sky(w, clock, rain, wetness);
    w.to(p.alone.x + d, p.alone.z);
    run(2);
    a.forget();
    a.keep = true;
    run(seconds);
    result = { peak: a.peak, rms: a.loudness, left: [...a.left] };
  });
  return result;
}
/** Starts of the groups of sound in a loop that pauses in between, seconds. */
const groupsOf = (x: ArrayLike<number>, pause = 0.4): number[] => {
  const starts: number[] = [];
  let last = -Infinity;
  for (const [i, v] of outline(x).entries()) if (v > 0.12) { if (i / 100 - last > pause) starts.push(i / 100); last = i / 100; }
  return starts;
};

test('116. V5: five rows of flags, sixteen carpets of leaves and four taxi stands come from the modules that own them, and no coordinate is copied', () => {
  assert.equal(FLAG_SITES, flags.FLAG_SITES);
  assert.equal(CARPET_SITES, carpets.CARPET_SITES);
  assert.equal(STANDS, taxis.STANDS);
  assert.deepEqual([FLAG_SPOTS.length, CARPET_SPOTS.length, TAXI_SPOTS.length], [5, 16, 4]);
  assert.deepEqual(FLAG_SPOTS, flags.FLAG_SITES.map(({ id, x, z }) => ({ id, x, z })));
  assert.deepEqual(TAXI_SPOTS, taxis.STANDS.map(({ id, at: [x, z] }) => ({ id, x, z })));
  assert.deepEqual(CARPET_SPOTS.map((q) => q.id), carpets.CARPET_SITES.map((q) => q.id));
  const files = readdirSync(DIR).map((f) => readFileSync(DIR + f, 'utf8'));
  const code = files.join('\n');
  for (const [name, path] of [['FLAG_SITES', 'places/ku_ceremonial_flags/sites'], ['CARPET_SITES', 'places/campus_autumn_carpet/sites'], ['STANDS', 'gameplay/anam_taxi_dispatch/catalog']] as const) {
    assert.ok(code.includes("import { " + name + " } from '../../" + path + ".ts';"), name);
  }
  for (const q of [...FLAG_SPOTS, ...TAXI_SPOTS, ...CARPET_SPOTS, ...carpets.CARPET_SITES.map((c) => ({ id: c.id, x: c.tree.x, z: c.tree.z }))]) {
    assert.ok(!code.includes("'" + q.id + "'"), q.id + ' is written down in the module');
    assert.doesNotMatch(code, new RegExp('x: *' + q.x + '\\b|z: *' + q.z + '\\b|' + q.x + ', *' + q.z + '\\b'), q.id);
  }
});

test('117. V5: a carpet sounds in the middle of its leaves, below its tree', () => {
  for (const [i, c] of carpets.CARPET_SITES.entries()) {
    const q = CARPET_SPOTS[i]!;
    assert.ok(Math.abs(c.patches.reduce((n, p) => n + p[0] - q.x, 0)) < 1e-6 && Math.abs(c.patches.reduce((n, p) => n + p[1] - q.z, 0)) < 1e-6, q.id);
    assert.ok(Math.hypot(q.x - c.tree.x, q.z - c.tree.z) < carpets.TREE_REACH_M, q.id);
    for (const [x, z] of c.patches) assert.ok(falloff(Math.hypot(x - q.x, z - q.z), 18) > 0.8, 'all of its leaves are close: ' + q.id);
  }
});

test('118. V5: the radii are 28, 18 and 22 m, and every place is known to nearAnyPlace()', () => {
  assert.deepEqual([FLAG_RADIUS_M, CARPET_RADIUS_M, TAXI_RADIUS_M], [28, 18, 22]);
  assert.deepEqual(LIFE_PLACES_V5.map((p) => [p.kind, p.spots, p.radius]), [['ceremonial_flags', FLAG_SPOTS, 28], ['autumn_carpet', CARPET_SPOTS, 18], ['taxi_stands', TAXI_SPOTS, 22]]);
  for (const { sites, radius, alone } of SQUARES) {
    for (const q of sites) assert.ok(nearAnyPlace(q.x, q.z), q.id);
    // To the west: a bus shelter begins east of the hospital.
    assert.ok(nearAnyPlace(alone.x - radius + 0.01, alone.z) && !nearAnyPlace(alone.x - radius - 0.01, alone.z), alone.id);
  }
  assert.equal(nearAnyPlace(AWAY.x, AWAY.z), false);
});

test('119. V5: the lists of the first four versions stay as they were, and the new beds and loops follow after them', () => {
  assert.deepEqual([...BEDS_V5], ['ceremonial_flags', 'autumn_carpet', 'taxi_stands']);
  assert.equal(EVERY_BED.length, 13);
  assert.deepEqual(ENGINE_BEDS, [...EVERY_BED, ...BEDS_V5]);
  for (const b of EVERY_BED) assert.equal(ENGINE_RECIPES[b], EVERY_RECIPE[b]);
  for (const b of BEDS_V5) assert.equal(ENGINE_RECIPES[b], RECIPES_V5[b]);
  assert.equal(LIFE_PLACES.length + LIFE_PLACES_V4.length + LIFE_PLACES_V5.length, 16);
  assert.equal(new Set([...LOOPS, ...LOOPS_V3, ...LOOPS_V4, ...LOOPS_V5]).size, 23);
  assert.equal(ALL_SHOT_NAMES.length, 10);
});

test('120. V5: all 25 new places are at full strength in their middle, and get softer all the way to exactly 0 at their radius', () => game((w) => {
  for (const { key, sites, radius } of SQUARES) for (const q of sites) {
    sky(w, RUSH);
    w.to(q.x, q.z);
    w.step(0);
    assert.equal(w.stats[key], 1, key + ' ' + q.id);
    for (const [ux, uz] of [[1, 0], [0, 1], [-0.6, 0.8], [0, -1], [-1, 0]] as const) {
      let before = 1;
      for (let d = 0.5; d < radius; d += 0.5) {
        const x = q.x + ux * d, z = q.z + uz * d;
        // From here on another place is the closer one, or an older place is in reach.
        if (sites[nearest(sites, x, z, radius)] !== q || olderCloseness(x, z) > 0) break;
        w.to(x, z);
        w.step(0);
        const v: number = w.stats[key];
        assert.ok(v > 0 && v < before, key + ' ' + q.id + ' ' + d + ' ' + v);
        assert.ok(Math.abs(v - falloff(d, radius)) < 1e-9, q.id + ' ' + d);
        before = v;
      }
    }
  }
  for (const { key, radius, alone: q } of SQUARES) for (const [d, heard] of [[radius - 0.1, true], [radius, false], [radius + 0.01, false], [radius + 40, false]] as const) {
    w.to(q.x - d, q.z);
    w.step(0);
    assert.equal(w.stats[key] > 0, heard, key + ' ' + d);
  }
}));

test('121. V5: each of the 25 places is heard at the speakers, and out of reach the output is exactly 0, no voice is left and the context rests', () => game((w) => {
  for (const { key, sites } of SQUARES) for (const q of sites) {
    sky(w, RUSH);
    w.to(q.x, q.z);
    w.run(4);
    assert.ok(w.stats[key] === 1 && w.stats.beds >= 1 && w.audio.output > 0.02, key + ' ' + q.id + ' ' + w.audio.output);
    w.to(AWAY.x, AWAY.z);
    w.run(1);
    assert.deepEqual([w.audio.output, w.stats.beds, v5Of(w), w.audio.alive.length], [0, 0, 0, FIXED], q.id);
    w.run(2);
    assert.equal(w.audio.state, 'suspended');
  }
  assert.equal(w.made, 1, 'one context for all of them');
}));

test('122. V5: a soaked flag keeps 0.45 of its strength, by the same rule that draws it', () => {
  assert.equal(FLAG_WET_CALM, cloth.WET_CALM);
  assert.equal(flagStrength(0, 0), 1);
  for (const [rain, wetness] of [[1, 0], [0, 1], [1, 1], [5, 0], [0, 9]] as const) assert.ok(Math.abs(flagStrength(rain, wetness) - 0.45) < 1e-12, rain + ' ' + wetness);
  for (let v = 0; v < 1; v += 0.05) {
    assert.ok(flagStrength(v + 0.05, 0) < flagStrength(v, 0) && flagStrength(0, v + 0.05) < flagStrength(0, v), 'less with every drop');
    assert.ok(flagClarity(v + 0.05, 0) < flagClarity(v, 0) && flagClarity(0, v + 0.05) < flagClarity(0, v), 'and duller');
    assert.equal(flagStrength(v, v / 2), flagStrength(v / 2, v), 'the larger one counts');
  }
  // The swing of the fly shrinks by the same share.
  const swing = (wet: number): number => { let top = 0; for (let t = 0; t < 60; t += 0.05) top = Math.max(top, Math.abs(cloth.flutter(cloth.NUMBERS, 1, 0.5, { phase: 0, seconds: t, wet })[2])); return top; };
  assert.ok(Math.abs(swing(1) / swing(0) - flagStrength(1, 1)) < 1e-9);
});

test('123. V5: in the game rain and a wet cloth make the flags softer and duller, and they are never silent', () => game((w) => {
  const tone = (): number => Math.max(...w.audio.alive.filter((n) => n.kind === 'filter' && n.type === 'lowpass').map((n) => n.frequency.value).filter((hz) => hz < 18000));
  w.to(FLAGS.alone.x + 1, FLAGS.alone.z);
  sky(w, NOON);
  w.run(3);
  const dry = { level: w.stats.ceremonial_flags, out: w.audio.output, tone: tone() };
  for (const [rain, wetness] of [[1, 0], [0, 1], [1, 1]] as const) {
    sky(w, NOON, rain, wetness);
    w.run(2);
    assert.ok(Math.abs(w.stats.ceremonial_flags / dry.level - 0.45) < 1e-9, rain + ' ' + wetness);
    assert.ok(Math.abs(w.audio.output / dry.out - 0.45) < 0.02, 'at the speakers: ' + w.audio.output / dry.out);
    assert.ok(tone() < dry.tone * 0.4, 'duller: ' + tone() + ' after ' + dry.tone);
  }
  sky(w, NOON);
  w.run(2);
  assert.ok(Math.abs(w.audio.output / dry.out - 1) < 0.02 && Math.abs(tone() / dry.tone - 1) < 0.05, 'and it dries again');
}));

test('124. V5: leaves rustle while they are dry, and are exactly silent from rain 0.12 or wetness 0.4 on', () => {
  assert.equal(LEAVES_SOAKED, 0.4);
  assert.equal(carpetStrength(0, 0), 1);
  for (const rain of [0.12, 0.13, 0.5, 1, 40]) for (const wetness of [0, 0.2, 1]) assert.equal(carpetStrength(rain, wetness), 0, 'rain ' + rain);
  for (const wetness of [0.4, 0.41, 0.7, 1, 40]) for (const rain of [0, 0.05, 1]) assert.equal(carpetStrength(rain, wetness), 0, 'wetness ' + wetness);
  assert.ok(carpetStrength(0.1, 0) > 0 && carpetStrength(0, 0.38) > 0);
  assert.ok(carpetStrength(0, 0.1) === 1 && carpetStrength(0.02, 0) === 1, 'a few drops do nothing');
  for (let v = 0; v < 0.5; v += 0.01) assert.ok(carpetStrength(v + 0.01, 0) <= carpetStrength(v, 0) && carpetStrength(0, v + 0.01) <= carpetStrength(0, v) && carpetStrength(0, v) - carpetStrength(0, v + 0.01) < 0.06);
});

test('125. V5: in the game the first rain, or a wet ground after it, ends the rustling without a cut, and it comes back when all is dry', () => game((w) => {
  w.to(CARPET.alone.x + 1, CARPET.alone.z);
  for (const [rain, wetness] of [[0.12, 0], [0, 0.4], [1, 1]] as const) {
    sky(w, NOON);
    w.run(4);
    assert.ok(w.audio.output > 0.02, 'dry');
    sky(w, NOON, rain, wetness);
    w.step();
    assert.ok(w.audio.output > 0, 'no cut');
    w.run(1);
    assert.deepEqual([w.stats.autumn_carpet, w.audio.output, w.stats.beds, w.audio.alive.length], [0, 0, 0, FIXED], rain + ' ' + wetness);
  }
}));

test('126. V5: taxis wait at any hour, a little louder in both rush hours and late at night, and a little softer before dawn', () => {
  for (let m = 0; m < 1440; m++) {
    const v = taxiStrength(m);
    assert.ok(v >= TAXI_DAWN - 1e-12 && v <= 1 + 1e-12, m + ' ' + v);
    assert.ok(Math.abs(taxiStrength(m + 1) - v) < 0.01, 'no jump at ' + m);
    assert.ok(Math.abs(taxiStrength(m + 1440) - v) < 1e-12);
  }
  for (const m of [480, 540, 1080, 1140, 1320, 0, 60]) assert.equal(taxiStrength(m), 1, 'busy at ' + m);
  for (const m of [NOON, 900, 1230]) assert.equal(taxiStrength(m), TAXI_USUAL, 'usual at ' + m);
  for (const m of [180, 240, 300]) assert.ok(Math.abs(taxiStrength(m) - TAXI_DAWN) < 1e-12, 'dawn at ' + m);
  assert.ok(TAXI_USUAL >= 0.75 && TAXI_USUAL < 1 && TAXI_DAWN >= 0.5 && TAXI_DAWN < TAXI_USUAL, 'a little');
});

test('127. V5: all three kinds are heard at every hour of a dry day, and taxis do not care about the weather', () => game((w) => {
  for (const { key, alone: q } of SQUARES) {
    w.to(q.x + 1, q.z);
    for (let hour = 0; hour < 24; hour++) {
      mood(w, hour * 60, hour < 6 || hour > 18 ? 1 : 0);
      w.run(hour ? 0.5 : 3);
      assert.ok(w.stats[key] > 0.6 && w.audio.output > 0.02 && w.stats.beds === 1, key + ' at ' + hour);
    }
  }
  sky(w, RUSH);
  w.run(1);
  const dry = w.audio.output;
  for (const [rain, wetness] of [[0.12, 0.4], [0.5, 1], [1, 1]] as const) {
    sky(w, RUSH, rain, wetness);
    w.run(1);
    assert.equal(w.audio.output, dry, 'rain ' + rain);
  }
}));

test('128. V5: the new loops are the same every time, finite, within -1..1, without a constant part and a seam, and worked out in small pieces', () => {
  for (const n of LOOPS_V5) {
    const a = makeLoop(n, 5);
    assert.deepEqual(a, makeLoop(n, 5));
    assert.notDeepEqual(a, makeLoop(n, 6));
    let top = 0, sum = 0, step = 0, pieces = 0;
    for (let i = 0; i < a.length; i++) { assert.ok(Number.isFinite(a[i])); top = Math.max(top, Math.abs(a[i]!)); sum += a[i]!; if (i) step = Math.max(step, Math.abs(a[i]! - a[i - 1]!)); }
    assert.ok(top > 0.5 && top <= 0.95, n + ' ' + top);
    assert.ok(Math.abs(sum / a.length) < 0.001, n);
    assert.ok(Math.abs(a[0]! - a.at(-1)!) <= step, n + ' clicks at the seam');
    for (const g = bakeLoop(n, 1); !g.next().done;) pieces++;
    assert.ok(pieces >= 4, n + ' ' + pieces);
  }
});

test('129. V5: cloth beats low and in gusts', () => {
  for (const seed of [1, 5, 9]) {
    const x = makeLoop('flap', seed);
    assert.ok(shareOf(x, 40, 700) > 0.7, 'low: ' + shareOf(x, 40, 700));
    const loud = outline(x), top = Math.max(...loud);
    assert.ok(loud.filter((v) => v > top * 0.25).length > loud.length * 0.2 && loud.filter((v) => v < top * 0.08).length > loud.length * 0.1, 'gusts with pauses');
  }
  const [air, beat] = RECIPES_V5.ceremonial_flags.layers;
  assert.ok(air!.filter.type === 'bandpass' && air!.filter.hz < 400 && beat!.loop === 'flap' && beat!.filter.type === 'bandpass' && beat!.filter.hz < 400);
  assert.ok(air!.sway![1] >= 0.3, 'the wind swells');
});

test('130. V5: rings touch a flagpole now and then: high, short, metallic and far softer than the cloth', () => {
  for (const seed of [1, 5, 9]) {
    const x = makeLoop('halyard', seed);
    const starts = groupsOf(x, 0.7);
    assert.ok(starts.length >= 3 && starts.length <= 7, 'now and then: ' + starts.length);
    for (const from of starts) {
      const ping = x.slice(Math.floor((from + 0.01) * LOOP_RATE), Math.floor((from + 0.025) * LOOP_RATE));
      assert.ok(shareOf(ping, 2100, 3000) > 0.5 && shareOf(ping, 40, 1800) < 0.05, 'high');
      // A free bar has no harmonics: the second partial lies at 2.756 times the first.
      const hz = Array.from({ length: 90 }, (_, i) => 2100 + i * 10).reduce((a, b) => (strengthAt(ping, b) > strengthAt(ping, a) ? b : a));
      const [first, octave, second] = [strengthAt(ping, hz), strengthAt(ping, 2 * hz), strengthAt(ping, 2.756 * hz)];
      assert.ok(second > first * 0.12 && second > octave * 4, 'metal: ' + [hz, first, octave, second].join());
    }
    assert.ok(outline(x).filter((v) => v < 0.03).length > 1100 * 0.5, 'long pauses');
  }
  const [, beat, ring] = RECIPES_V5.ceremonial_flags.layers;
  assert.ok(ring!.loop === 'halyard' && ring!.gain > 0 && ring!.gain < beat!.gain * 0.25);
});

test('131. V5: dry leaves brush over the paving and crack: bright, in bursts, with pauses', () => {
  const brush = makeLoop('leaves', 5), crack = makeLoop('crunch', 5);
  assert.ok(shareOf(brush, 1500, 11500) > 0.8 && shareOf(crack, 1500, 11500) > 0.9, 'bright');
  const loud = outline(brush), top = Math.max(...loud);
  assert.ok(loud.filter((v) => v > top * 0.25).length > loud.length * 0.15 && loud.filter((v) => v < top * 0.05).length > loud.length * 0.15, 'groups with pauses');
  const bursts = groupsOf(crack, 0.35);
  assert.ok(bursts.length >= 4 && bursts.length <= 12, 'bursts: ' + bursts.length);
  assert.ok(outline(crack).filter((v) => v < 0.02).length > 900 * 0.55, 'short');
  const { layers } = RECIPES_V5.autumn_carpet;
  assert.deepEqual(layers.map((l) => l.loop), ['pink', 'leaves', 'crunch']);
  assert.ok(layers[0]!.filter.type === 'bandpass' && layers.every((l) => l.filter.hz >= 2000 && l.filter.type !== 'lowpass'));
});

test('132. V5: a taxi hums low and evenly, in multiples of half its 24 ignitions per second', () => {
  const x = makeLoop('engine', 5);
  assert.equal(TAXI_IDLE_HZ, 24);
  assert.ok(shareOf(x, 40, 220) > 0.95, 'low: ' + shareOf(x, 40, 220));
  for (const k of [2, 3, 4]) assert.ok(strengthAt(x, k * 24) > 10 * strengthAt(x, k * 24 + 6), k + ' times');
  const loud = outline(x);
  assert.ok(Math.min(...loud) > 0.1, 'it never stops');
});

test('133. V5: the radio of the taxi beeps and crackles three times in its loop, and is silent in between', () => {
  for (const seed of [1, 5, 9]) {
    const x = makeLoop('dispatch', seed);
    const calls = groupsOf(x, 1.5);
    assert.equal(calls.length, 3, calls.join());
    for (let i = 1; i < calls.length; i++) assert.ok(calls[i]! - calls[i - 1]! > 3, 'intermittent');
    const loud = outline(x);
    assert.ok(loud.filter((v) => v < 0.005).length > loud.length * 0.75, 'mostly silent');
    for (const from of calls) {
      const part = (a: number, b: number): Float32Array => x.slice(Math.floor((from + a) * LOOP_RATE), Math.floor((from + b) * LOOP_RATE));
      const beeps = part(0.05, 0.27);
      assert.ok(shareOf(beeps, 1350, 1600) + shareOf(beeps, 1080, 1270) > 0.6, 'two beeps');
      const noise = part(0.3, 0.55);
      assert.ok(rms(noise) > 0.03 && Math.max(shareOf(noise, 1350, 1600), shareOf(noise, 1080, 1270)) < 0.3, 'then it crackles');
    }
  }
  const [hum, radio] = RECIPES_V5.taxi_stands.layers;
  assert.ok(hum!.loop === 'engine' && hum!.filter.type === 'lowpass' && hum!.filter.hz <= 300 && radio!.loop === 'dispatch' && radio!.gain < hum!.gain && radio!.gain > 0.05);
});

test('134. V5: no new bed can pass 0.95, no filter rings and no sweep reaches 0 Hz', () => {
  for (const name of BEDS_V5) {
    const r = RECIPES_V5[name];
    const worst = r.level * r.layers.reduce((n, l) => n + 0.95 * l.gain * (1 + (l.sway?.[1] ?? 0)), 0);
    assert.ok(worst > 0 && worst <= 0.95, name + ' ' + worst);
    for (const l of r.layers) {
      assert.ok(l.filter.q <= 1 && (l.sway?.[1] ?? 0) < 1 && (l.rate ?? 1) >= 0.5 && (l.rate ?? 1) <= 2, name);
      assert.ok((l.sweep ?? []).reduce((n, [, depth]) => n + depth, 0) < l.filter.hz * 0.6, name);
    }
    assert.ok(r.far < r.near && !r.wide);
  }
});

test('135. V5, offline: each kind of place is heard, soft, finite, without clipping and the same every time', async () => {
  for (const p of SQUARES) {
    const a = await heardV5(p, { seconds: 18 });
    assert.ok(a.peak > 0.03 && a.peak < 0.4, p.key + ' peak ' + a.peak);
    assert.ok(a.rms > 0.004 && a.rms < 0.05, p.key + ' rms ' + a.rms);
    assert.ok(a.left.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), p.key);
    const b = await heardV5(p, { seconds: 4 });
    assert.deepEqual(b.left, a.left.slice(0, b.left.length), p.key);
  }
});

test('136. V5, offline: the samples get softer with the distance, lose their treble on the way and are exactly 0 beyond the radius', async () => {
  for (const p of SQUARES) {
    const [near, middle, far, out] = [await heardV5(p, { d: p.radius * 0.05 }), await heardV5(p, { d: p.radius * 0.5 }), await heardV5(p, { d: p.radius * 0.75 }), await heardV5(p, { d: p.radius * 1.01, seconds: 3 })];
    assert.ok(near!.rms > middle!.rms * 1.5 && middle!.rms > far!.rms * 1.8 && far!.rms > 0, p.key + ' ' + [near, middle, far].map((q) => q!.rms).join());
    assert.equal(out!.peak, 0, p.key);
    assert.ok(shareOf(near!.left, 1200, 11500) > shareOf(far!.left, 1200, 11500) * 1.1, p.key + ' treble');
  }
});

test('137. V5, offline: wet leaves are silent to the last sample, wet cloth is less than half as loud, and a taxi stays the same', async () => {
  for (const [rain, wetness] of [[0.12, 0], [0, 0.4], [1, 1]] as const) assert.equal((await heardV5(CARPET, { rain, wetness, seconds: 4 })).peak, 0, rain + ' ' + wetness);
  const [dry, wet] = [await heardV5(FLAGS), await heardV5(FLAGS, { rain: 1, wetness: 1 })];
  assert.ok(Math.abs(wet!.rms / dry!.rms - 0.45) < 0.02, String(wet!.rms / dry!.rms));
  const treble = (q: { left: number[] }): number => shareOf(q.left, 1500, 11500);
  assert.ok(treble(wet!) < treble(dry!) * 0.6, 'dull: ' + treble(wet!) + ' after ' + treble(dry!));
  const [day, storm, dawn] = [await heardV5(TAXI), await heardV5(TAXI, { rain: 1, wetness: 1 }), await heardV5(TAXI, { clock: 240 })];
  assert.equal(storm!.rms, day!.rms);
  assert.ok(Math.abs(dawn!.rms / day!.rms - TAXI_DAWN) < 0.03, String(dawn!.rms / day!.rms));
});

test('138. V5, offline: all sixteen beds, the bus and all ten single sounds at once at full level stay below 0.95', () => {
  const a = new Speakers();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 7);
  e.setVolumes(1, 1);
  e.setOpen(true);
  for (let k = 0; k < 450; k++) {
    e.beginFrame();
    for (const b of ENGINE_BEDS) e.setBed(b, 1, 0, 1, 1);
    for (const n of ALL_SHOT_NAMES) { e.follow(n, 1, 0); e.shot(n, k % ALL_SHOTS[n].length, 1, 0); }
    e.chime(k % 2, 1, 0);
    a.pass(1 / 30);
  }
  assert.equal(e.beds, 16);
  assert.ok(a.peak > 0.2 && a.peak <= 0.95, String(a.peak));
  e.dispose();
  assert.equal(a.alive.length, 0);
});

test('139. V5: the new places are heard from their side, and turn with the camera', () => game((w) => {
  for (const { alone: q } of SQUARES) {
    sky(w, RUSH);
    w.camera.matrixWorld.elements[0] = 1;
    w.to(q.x - 6, q.z);
    w.run(3);
    assert.ok(w.audio.pans.length === 1 && w.audio.pans[0]! > 0.5, q.id);
    w.to(q.x + 6, q.z);
    w.run(0.3);
    assert.ok(w.audio.pans[0]! < -0.5, q.id);
    w.camera.matrixWorld.elements[0] = -1;
    w.run(0.3);
    assert.ok(w.audio.pans[0]! > 0.5, q.id);
    w.to(AWAY.x, AWAY.z);
    w.run(1);
  }
}));

test('140. V5: pause, menu, room, sliders at 0, hidden sound, car and radio work on the new places as on the old ones', () => game((w) => {
  settings.set('master', 1);
  settings.set('ambience', 1);
  for (const { alone: q } of SQUARES) {
    sky(w, RUSH);
    w.to(q.x + 1, q.z);
    w.run(3);
    const now = (): number => { w.run(1.5); return w.audio.output; };
    const free = now();
    assert.ok(free > 0.02, q.id);
    for (const key of ['master', 'ambience'] as const) {
      settings.set(key, 0.5);
      assert.ok(Math.abs(now() / free - 0.25) < 0.1, 'squared slider');
      settings.set(key, 1);
    }
    w.me.vehicle = 9;
    assert.ok(now() < free * 0.8);
    w.me.vehicle = null;
    radioState.set({ station: 1, onPhone: true });
    assert.ok(now() < free * 0.5);
    radioState.set({ station: 0, onPhone: false });
    for (const screen of ['paused', 'title', 'map', 'credits']) { w.hud.screen = screen; silentWithin(w, screen); assert.equal(v5Of(w), 0); w.hud.screen = 'playing'; w.run(3); assert.ok(w.audio.output > 0); }
    w.ground.surface = 'indoor';
    silentWithin(w, 'indoor');
    w.ground.surface = 'stone';
    w.run(3);
    for (const key of ['master', 'ambience'] as const) { settings.set(key, 0); silentWithin(w, key); settings.set(key, 1); w.run(3); }
    assert.ok(w.audio.output > 0);
  }
}));

test('141. V5: whoever stands at a stall, a tent or a truck hears it exactly as before, though flags, leaves or taxis are in reach', () => game((w) => {
  assert.equal(YIELD_BELOW, 0.6);
  let beside = 0;
  for (const { spots, radius } of [...LIFE_PLACES, ...LIFE_PLACES_V4]) for (const q of spots) for (const p of SQUARES) {
    const k = nearest(p.sites, q.x, q.z, p.radius);
    if (k < 0) continue;
    const share = falloff(Math.hypot(p.sites[k]!.x - q.x, p.sites[k]!.z - q.z), p.radius);
    if (share > 0.6) continue;
    beside++;
    sky(w, RUSH);
    w.to(q.x, q.z);
    w.run(1);
    assert.equal(w.stats[p.key], 0, p.key + ' at ' + q.id + ' ' + radius);
  }
  assert.ok(beside >= 5, String(beside));
  // Also after hours: the tent of the cheering squad is silent at night, and the flags of 민주광장 are heard at their poles.
  const row = at(FLAG_SPOTS, 'minju_square');
  sky(w, DEEP_NIGHT);
  w.to(CHEER.x, CHEER.z);
  w.run(3);
  assert.deepEqual([w.stats.beds, w.audio.output], [0, 0]);
  w.to(row.x, row.z);
  w.run(3);
  assert.ok(w.stats.ceremonial_flags === 1 && w.audio.output > 0.02);
  // On the way from one to the other there is no jump, and the flags only get softer.
  let before = 1;
  const steps = Math.ceil(Math.hypot(CHEER.x - row.x, CHEER.z - row.z) / 0.1);
  for (let i = 0; i <= steps; i++) {
    w.to(row.x + ((CHEER.x - row.x) * i) / steps, row.z + ((CHEER.z - row.z) * i) / steps);
    w.step(0);
    const v: number = w.stats.ceremonial_flags;
    assert.ok(v <= before + 1e-12 && before - v < 0.05, i + ' ' + v);
    before = v;
  }
  assert.equal(before, 0);
}));

test('142. V5: the closeness of older places is that of the closest one, and giving way is a smooth share', () => {
  assert.equal(olderCloseness(AWAY.x, AWAY.z), 0);
  for (const { spots, radius } of [...LIFE_PLACES, ...LIFE_PLACES_V4]) for (const q of spots) {
    assert.equal(olderCloseness(q.x, q.z), 1, q.id);
    assert.ok(olderCloseness(q.x + 3, q.z) >= falloff(3, radius) - 1e-9, q.id);
  }
  const q = FLAGS.alone, near = falloff(10, 28);
  const share = (older: number): number => yieldTo(older, FLAG_SPOTS, 28, q.x + 10, q.z);
  assert.deepEqual([share(0), share(near * 0.5), share(near)], [1, 1, 1]);
  assert.ok(share(near / 0.8) > 0.45 && share(near / 0.8) < 0.55);
  assert.equal(share(near / 0.59), 0);
  assert.equal(yieldTo(0, FLAG_SPOTS, 28, AWAY.x, AWAY.z), 0);
  for (const v of BROKEN) { assert.equal(olderCloseness(v, 0), 0); assert.equal(yieldTo(0.5, FLAG_SPOTS, 28, v, 0), 0); }
});

test('143. V5: broken numbers for rain, wetness, clock, place and time never throw, and are silent or count as dry', () => game((w) => {
  for (const v of BROKEN) {
    assert.deepEqual([flagStrength(v, 0), carpetStrength(v, 0), taxiStrength(v)], [0, 0, 0]);
    assert.deepEqual([flagStrength(0, v), carpetStrength(0, v)], [1, 1], 'an unknown wetness counts as dry');
    assert.ok(flagClarity(v, v) === 1);
  }
  assert.deepEqual([flagStrength(-5, -5), carpetStrength(-5, -5)], [1, 1]);
  assert.ok(taxiStrength(-300) > 0 && taxiStrength(-300) <= 1);
  assert.deepEqual([flagStrength(0, undefined as unknown as number), carpetStrength(0, undefined as unknown as number)], [1, 1]);
  for (const { key, alone: q } of SQUARES) {
    const fresh = (): void => { sky(w, RUSH); w.to(q.x + 1, q.z); w.run(3); assert.ok(w.stats[key] > 0.9 && w.audio.output > 0.02, key); };
    fresh();
    for (const v of BROKEN) {
      w.env.rain = v;
      w.run(1);
      assert.deepEqual([w.stats[key], w.audio.output], [0, 0], key + ' rain ' + v);
      fresh();
      w.to(v, q.z);
      w.camera.position.x = v;
      w.run(1);
      assert.deepEqual([w.stats[key], w.audio.output], [0, 0], key + ' place ' + v);
      fresh();
    }
    for (const dt of [-1, -1e9, 0, 1e9, NaN, Infinity]) assert.doesNotThrow(() => { for (let i = 0; i < 5; i++) w.module.frame!.ui!({ frameDt: dt, alpha: 0, tick: i }); });
    fresh();
  }
  w.env.clockMinutes = NaN;
  w.run(1);
  assert.deepEqual([w.stats.taxi_stands, w.audio.output], [0, 0]);
}));

test('144. V5: without Web Audio, with a device that fails and in bare Node the new places never throw', async () => {
  for (const options of [{ createContext: () => null }, { createContext: () => { throw new Error('no device'); } }, { createContext: undefined }]) await game((w) => {
    for (const { key, sites } of SQUARES) for (const q of sites) {
      sky(w, RUSH);
      w.to(q.x, q.z);
      w.run(1, 0.1);
      assert.equal(w.stats[key], 1, q.id);
    }
    assert.deepEqual([w.stats.state, w.stats.beds, w.audio.nodes.length], ['headless', 0, 0]);
    w.module.reset!(1);
    w.run(1);
  }, options);
});

test('145. V5: a context that the browser holds back gets no node, no buffer and no value from the new places', () => game(async (w) => {
  w.audio.held = true;
  for (const { alone: q } of SQUARES) { sky(w, RUSH); w.to(q.x + 1, q.z); w.run(5); }
  await Promise.resolve();
  assert.equal(w.audio.nodes.length + w.audio.buffers + w.audio.writes, 0);
  w.audio.held = false;
  w.run(4);
  assert.ok(w.audio.output > 0.02, 'starts as soon as it may');
}));

test('146. V5: 20 000 random frames at the new places with NaN, Infinity and negative numbers keep every AudioParam finite and in range', () => game((w) => {
  const rng = numbers(97531);
  const pick = <T>(q: readonly T[]): T => q[Math.floor(rng() * q.length)]!;
  const odd = (v: number): number => (rng() < 0.03 ? pick([NaN, Infinity, -Infinity, -1e300, 1e300, -5, 1e9]) : v);
  const env = w.env as unknown as Record<string, number>;
  const seen: Record<BedNameV5, number> = { ceremonial_flags: 0, autumn_carpet: 0, taxi_stands: 0 };
  let q: Spot = FLAGS.alone, most = 0;
  for (let i = 0; i < 20000; i++) {
    if (i % 500 === 0) { q = pick(SQUARES[(i / 500) % 3]!.sites); sky(w, rng() * 1440, rng() < 0.7 ? 0 : rng(), rng() < 0.7 ? 0 : rng()); }
    if (i % 50 === 0) { w.to(q.x + rng() * 24 - 12, q.z + rng() * 24 - 12); w.hud.screen = rng() < 0.95 ? 'playing' : 'paused'; }
    const keep = { me: { ...w.me.position }, env: { ...w.env } };
    w.me.position.x = odd(w.me.position.x);
    w.me.position.z = odd(w.me.position.z);
    for (const k of ['night', 'rain', 'wetness', 'clockMinutes', 'timeScale']) env[k] = odd(env[k]!);
    w.camera.matrixWorld.elements[0] = odd(1);
    w.audio.pass(1 / 30);
    w.module.frame!.ui!({ frameDt: odd(1 / 30), alpha: 0, tick: i });
    for (const k of BEDS_V5) { assert.ok(w.stats[k] >= 0 && w.stats[k] <= 1, k + ' ' + w.stats[k]); if (w.stats[k] > 0) seen[k]++; }
    most = Math.max(most, w.audio.alive.length);
    Object.assign(w.me.position, keep.me);
    Object.assign(w.env, keep.env);
  }
  assert.ok(Object.values(seen).every((n) => n > 1000), JSON.stringify(seen));
  for (const v of w.audio.params) assert.ok(Number.isFinite(v.value), v.name);
  assert.ok(most < 160, 'nodes do not pile up: ' + most);
  const a = new FakeAudio();
  a.state = 'running';
  const e = new LifeSfxEngine(a.port, 1);
  for (const v of BROKEN) for (const k of BEDS_V5) { e.beginFrame(); e.setBed(k, v, v, v, v); }
  assert.equal(e.beds, 0);
  assert.equal(a.alive.length, FIXED);
  e.dispose();
}));

test('147. V5: once a new place is heard, no frame makes a node or a buffer or writes a value, and it costs no more memory than an old one', () => game((w) => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const e = { frameDt: 1e-6, alpha: 0, tick: 0 };
  const ui = w.module.frame!.ui!;
  const bytes = (q: Spot): number => {
    sky(w, NOON);
    w.to(q.x + 1, q.z);
    w.run(4);
    for (let i = 0; i < 20000; i++) ui(e);
    let least = Infinity;
    for (let k = 0; k < 5; k++) {
      gc();
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 1000; i++) ui(e);
      least = Math.min(least, (process.memoryUsage().heapUsed - before) / 1000);
    }
    return least;
  };
  const old = bytes(PHOTO);
  for (const { key, alone: q } of SQUARES) {
    sky(w, NOON);
    w.to(q.x + 1, q.z);
    w.run(4);
    // Pings, cracks and the radio are part of the loops, so this holds for all of the 90 seconds.
    const before = [w.audio.nodes.length, w.audio.buffers, w.audio.writes, w.audio.alive.length];
    w.run(90);
    assert.deepEqual([w.audio.nodes.length, w.audio.buffers, w.audio.writes, w.audio.alive.length], before, key);
    const n = bytes(q);
    assert.ok(n < 2000 && n < old + 200, key + ' ' + n + ' bytes per frame, before ' + old);
  }
}));

test('148. V5: loops are worked out one at a time, only where they are needed, and only once', () => game((w) => {
  const visit = (p: Square, wetness = 0): number => {
    const before = w.audio.buffers;
    sky(w, RUSH, 0, wetness);
    w.to(p.alone.x + 1, p.alone.z);
    for (let i = 0; i < 150; i++) { const n = w.audio.buffers; w.step(); assert.ok(w.audio.buffers - n <= 1); }
    return w.audio.buffers - before;
  };
  assert.equal(visit(CARPET, 1), 0, 'wet leaves need none');
  assert.equal(visit(FLAGS), 3, 'brown, flap and halyard');
  assert.equal(visit(CARPET), 3, 'pink, leaves and crunch');
  assert.equal(visit(TAXI), 2, 'engine and dispatch');
  assert.equal(visit(FLAGS) + visit(CARPET) + visit(TAXI), 0, 'each is made once');
  assert.ok(w.audio.bytes < 7_000_000, 'memory: ' + w.audio.bytes);
}));

test('149. V5: dispose() and reset() in the middle of every new sound leave nothing behind, and can be repeated', () => withPage(async (_, on) => {
  for (const { key, alone: q } of SQUARES) {
    const w = world();
    await w.module.init();
    sky(w, RUSH);
    w.to(q.x + 1, q.z);
    w.run(3);
    const stats = w.stats;
    assert.ok(stats[key] > 0.9 && w.audio.alive.length > FIXED, key);
    w.module.reset!(1);
    w.module.reset!(1);
    assert.deepEqual([w.audio.alive.length, stats[key]], [FIXED, 0], 'reset() ends it');
    w.run(3);
    assert.ok(w.audio.output > 0, 'and it comes back');
    for (let i = 0; i < 3; i++) w.module.dispose();
    assert.deepEqual([w.audio.alive.length, w.audio.closes, stats[key], stats.beds, stats.state], [0, 1, 0, 0, 'disposed'], key);
    assert.ok(!('campusLifeSfxStats' in w.scene.userData));
    assert.equal([...on.values()].reduce((n, h) => n + h.size, 0), 0);
    for (const n of w.audio.nodes) {
      assert.ok(n.outs.size === 0 && n.onended === null);
      if (n.kind === 'source') assert.equal(n.buffer, null);
      if (n.kind === 'source' || n.kind === 'oscillator') assert.ok(n.stopped >= 0);
    }
    const made = w.audio.nodes.length;
    w.run(2);
    assert.equal(w.audio.nodes.length, made, 'a disposed module does nothing');
    w.audio.state = 'suspended';
    await w.module.init();
    w.run(3);
    assert.ok(w.audio.output > 0, 'and it can start again');
    w.module.dispose();
    assert.equal(w.audio.alive.length, 0);
  }
}));

test('150. V5: the thirteen older sounds keep their levels, also where a new one is heard with them', () => game((w) => {
  const row = at(FLAG_SPOTS, 'hana_square'), view = VIEW_SITES[nearest(VIEW_SITES, row.x, row.z, VIEW_RADIUS_M)]!;
  sky(w, NOON);
  w.to(row.x, row.z);
  w.run(4);
  assert.equal(w.stats.calm, 1);
  assert.ok(Math.abs(w.stats.wind - falloff(Math.hypot(view.x - row.x, view.z - row.z), VIEW_RADIUS_M)) < 1e-9, 'wind');
  assert.ok(w.stats.ceremonial_flags === 1 && w.stats.beds >= 2, 'both are heard');
  const tree = at(CARPET_SPOTS, 'aegi_maple'), pan = STALL_SITES[nearest(STALL_SITES, tree.x, tree.z, STALL_RADIUS_M)]!;
  mood(w, EVENING, 1);
  w.to(tree.x, tree.z);
  w.run(4);
  assert.ok(Math.abs(w.stats.stall - falloff(Math.hypot(pan.x - tree.x, pan.z - tree.z), STALL_RADIUS_M)) < 1e-9, 'stall');
  assert.equal(w.stats.autumn_carpet, 1);
}));
