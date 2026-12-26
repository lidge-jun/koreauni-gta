import type { ArchetypeKey } from '../contracts/archetypes.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { GameEvents } from '../contracts/events.ts';
import type { Vec3 } from '../contracts/math.ts';
import { ARCHETYPES } from '../contracts/archetypes.ts';
import { bookOf, severity, wreckable, type Wreckable } from '../physics/vehicle_damage.ts';
import type { Impact } from '../physics/vehicle_damage.ts';
import { doppler, Loop, type Stage } from './voices.ts';

type Kind = 'car' | 'scooter' | 'diesel' | 'electric';
/** Speeds at which the loops were rendered, turns per minute. */
export const RPM = { car: [850, 1500, 2400, 3500, 4800, 6200], scooter: [1700, 3200, 5200, 7600], diesel: [620, 1100, 1700, 2400] } as const;
export const kindOfEngine = (a: string): Kind | null => ({ sedan: 'car', hatchback: 'car', taxi: 'car', suv: 'car', van: 'diesel', bus: 'diesel', shuttle: 'diesel', ambulance: 'diesel', resurfacer: 'diesel', scooter: 'scooter', kickboard: 'electric', patrolCart: 'electric' } as Partial<Record<ArchetypeKey, Kind>>)[a as ArchetypeKey] ?? null;
/** The two loops around a speed, their levels (equal power) and the playback rate of each. */
export function blendAt(points: readonly number[], rpm: number): { a: number; b: number; ga: number; gb: number } {
  const r = Math.min(points[points.length - 1], Math.max(points[0], rpm)); let a = 0; while (a < points.length - 2 && r > points[a + 1]) a++;
  const t = (Math.log(r) - Math.log(points[a])) / (Math.log(points[a + 1]) - Math.log(points[a])); return { a, b: a + 1, ga: Math.cos(t * Math.PI / 2), gb: Math.sin(t * Math.PI / 2) };
}

// ---- sounds made from formulas

const TAU = Math.PI * 2;
const hiss = (seed: number): (() => number) => { let a = seed >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 2147483648 - 1; }; };
/** A resonance: rings at hz for about s seconds after every push. */
const ring = (hz: number, s: number, sr: number): ((x: number) => number) => { const r = Math.exp(-1 / (s * sr)), a = 2 * r * Math.cos(TAU * hz / sr), b = -r * r, g = (1 - r) * 2; let y = 0, z = 0; return (x) => { const n = x * g + a * y + b * z; z = y; y = n; return n; }; };
const smooth = (hz: number, sr: number): ((x: number) => number) => { const k = 1 - Math.exp(-TAU * hz / sr); let y = 0; return (x) => (y += k * (x - y)); };
interface Made { readonly seconds: number; readonly peak: number; /** no silence at the ends, the last sample leads into the first */ readonly loop?: true; readonly make: (sr: number) => (t: number) => number }
/** What a crash and a hard driven car add to the recorded sounds. Numbers without a browser, so that tests can look for clicks, silence and seams. */
export const MADE = {
  /** Sheet metal that folds: a dull blow, then creases that snap one after the other, slower and slower. */
  crunch: { seconds: 1.25, peak: 0.9, make: (sr) => {
    const n = hiss(41), m = hiss(42), body = [173, 291, 418, 642, 977, 1490, 2280, 3410].map((hz, i) => ring(hz, 0.05 - i * 0.004, sr)), loud = [2.4, 3.2, 4.6, 7, 11, 17, 24, 30], dull = smooth(210, sr), thud = smooth(1400, sr); let next = 0.012, snap = 0, sign = 1;
    return (t) => { const x = n(); if (t >= next) { snap = 0.9 * Math.exp(-t * 2.4) * (0.45 + 0.55 * Math.abs(m())); sign = m() < 0 ? -1 : 1; next = t + 0.006 + t * 0.055 + Math.abs(m()) * 0.03; } snap *= 1 - 90 / sr; const push = snap * (sign * 0.5 + x) + x * Math.exp(-t / 0.035) * 0.9; let y = dull(x) * Math.exp(-t / 0.08) * 1.5 + Math.sin(TAU * (62 * t + 1.6 * (1 - Math.exp(-t * 26)))) * Math.exp(-t / 0.11) * 0.42 + (x - thud(x)) * snap * 1.2; for (let i = 0; i < body.length; i++) y += body[i]!(push) * loud[i]!; return y; };
  } },
  /** A pane bursts, and its pieces rain down on the road. */
  shatter: { seconds: 1.5, peak: 0.75, make: (sr) => {
    const n = hiss(51), m = hiss(52), high = smooth(2600, sr), bells = Array.from({ length: 26 }, (_, i) => ({ at: i < 8 ? i * 0.006 : 0.09 + (Math.abs(m()) ** 1.6) * 0.95, hz: 2300 + Math.abs(m()) * 5200, s: 0.018 + Math.abs(m()) * 0.05, g: (i < 8 ? 0.55 : 0.32) * (0.5 + 0.5 * Math.abs(m())) }));
    return (t) => { const x = n(); let y = (x - high(x)) * (Math.exp(-t / 0.045) * 1.1 + Math.exp(-(((t - 0.35) / 0.28) ** 2)) * 0.1); for (const b of bells) { const u = t - b.at; if (u > 0 && u < b.s * 8) y += Math.sin(TAU * b.hz * u) * Math.exp(-u / b.s) * b.g * Math.min(1, u * 4000); } return y; };
  } },
  /** Fuel that burns in the silencer: a crack with a hollow thump behind it. */
  backfire: { seconds: 0.34, peak: 0.85, make: (sr) => { const n = hiss(61), pipe = [96, 188, 331].map((hz) => ring(hz, 0.045, sr)), soft = smooth(3200, sr); return (t) => { const x = soft(n()), push = x * (Math.exp(-t / 0.006) * 1.6 + Math.exp(-Math.abs(t - 0.031) / 0.006) * 0.7); return push * 2.6 + pipe.reduce((y, f, i) => y + f(push) * (6 - i), 0); }; } },
  /** Gears that change under load: a short breath and a knock in the shaft. */
  clunk: { seconds: 0.22, peak: 0.6, make: (sr) => { const n = hiss(71), a = ring(142, 0.03, sr), b = ring(388, 0.014, sr), air = smooth(1500, sr); return (t) => { const x = n(), push = x * Math.exp(-t / 0.004) * 1.4; return a(push) * 7 + b(push) * 9 + (x - air(x)) * Math.exp(-(((t - 0.05) / 0.035) ** 2)) * 0.16; }; } },
  /** Rubber that is dragged sideways: two howling tones that tremble, with grit below. Everything turns a whole number of times, so the end leads into the start. */
  howl: { seconds: 2, peak: 0.7, loop: true, make: (sr) => {
    const n = hiss(81), grit = Array.from({ length: Math.round(sr * 2) }, () => n()), soft = smooth(1700, sr); let warm = false; const at = (t: number): number => grit[Math.floor(t * sr) % grit.length]!;
    return (t) => { if (!warm) { warm = true; for (let i = grit.length - 4000; i < grit.length; i++) soft(grit[i]!); } const wobble = 1.3 * Math.sin(TAU * 6.5 * t) + 0.7 * Math.sin(TAU * 15 * t + 1), a = Math.sin(TAU * 884 * t + 2.4 * wobble), b = Math.sin(TAU * 1236 * t + 3.1 * wobble + 0.7), flutter = 0.72 + 0.28 * Math.sin(TAU * 23 * t) * Math.sin(TAU * 3.5 * t); return (a * 0.62 + Math.sign(a) * a * a * 0.2 + b * 0.36) * flutter + soft(at(t)) * 0.75; };
  } },
  /** An engine that runs on three cylinders: rattle and knock over a rough idle. */
  rattle: { seconds: 1, peak: 0.7, loop: true, make: (sr) => { const a = ring(640, 0.012, sr), b = ring(1730, 0.007, sr), n = hiss(91), beats = [0, 0.09, 0.25, 0.33, 0.5, 0.61, 0.75, 0.83]; let last = -1, push = 0, warm = false; const one = (t: number): number => { let k = -1; for (let i = 0; i < beats.length; i++) if (t >= beats[i]!) k = i; if (k !== last) { last = k; push = 1 - (k % 3) * 0.22; } push *= 1 - 260 / sr; const x = push * (0.6 + 0.4 * n()); return a(x) * 9 + b(x) * 26; }; return (t) => { if (!warm) { warm = true; for (let i = Math.floor(sr * 0.8); i < sr; i++) one(i / sr); } return one(t); }; } },
} as const satisfies Record<string, Made>;
export type MadeSound = keyof typeof MADE;
/** Samples between two breaths while a sound is worked out: about two milliseconds. */
const SLICE = 4096;
/** Samples of one sound: exact peak, no offset, silent ends unless it goes round. Pauses now and then, so that the game can draw in between. */
export function* bake(name: MadeSound, sr: number): Generator<undefined, Float32Array<ArrayBuffer>> {
  const q = MADE[name] as Made, n = Math.round(q.seconds * sr), out = new Float32Array(n), f = q.make(sr); let sum = 0; for (let i = 0; i < n; i++) { out[i] = f(i / sr); sum += out[i]!; if (i % SLICE === SLICE - 1) yield; } const mean = sum / n; let top = 0;
  for (let i = 0; i < n; i++) { let y = out[i]! - mean; if (!q.loop) y *= Math.min(1, i / (sr * 0.0012)) * Math.min(1, (n - 1 - i) / (sr * 0.04)); out[i] = y; top = Math.max(top, Math.abs(y)); }
  // What the noise leaves between the last sample and the first is spread over the last few milliseconds.
  if (q.loop) { const m = Math.round(sr * 0.006), gap = out[0]! - out[n - 1]!; for (let i = 0; i < m; i++) out[n - m + i] = out[n - m + i]! + gap * ((i + 1) / m) ** 2; top = 0; for (const v of out) top = Math.max(top, Math.abs(v)); }
  for (let i = 0; i < n; i++) out[i] = out[i]! * (q.peak / top); return out;
}
export function renderMade(name: MadeSound, sr: number): Float32Array<ArrayBuffer> { const g = bake(name, sr); for (;;) { const s = g.next(); if (s.done) return s.value; } }

interface Going { readonly gain: GainNode; readonly node: AudioBufferSourceNode; readonly pan: PannerNode | null; quiet: number }
/** Plays the made sounds. They are worked out one at a time after the start, so no frame waits for all of them. */
export class Foundry {
  readonly #o: Stage; readonly #ready = new Map<MadeSound, AudioBuffer>(); readonly #loops = new Map<string, Going>(); #live = 0; #gone = false;
  /** One for the whole stage: the player's car and the traffic share what has been worked out. */ static readonly #all = new WeakMap<Stage, Foundry>(); #users = 0;
  static of(o: Stage): Foundry { let f = Foundry.#all.get(o); if (!f) Foundry.#all.set(o, (f = new Foundry(o))); f.#users++; return f; }
  private constructor(o: Stage) { this.#o = o; void this.#prepare().catch(o.fail); }
  async #prepare(): Promise<void> { const c = this.#o.mix.ctx; for (const n of Object.keys(MADE) as MadeSound[]) { const g = bake(n, c.sampleRate); let q = g.next(); while (!q.done) { await new Promise((r) => { setTimeout(r, 4); }); if (this.#gone) return; q = g.next(); } const d = q.value, b = c.createBuffer(1, d.length, c.sampleRate); b.copyToChannel(d, 0); this.#ready.set(n, b); } }
  get ready(): number { return this.#ready.size; }
  #panner(at: Vec3, near: number): PannerNode { const p = this.#o.mix.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = near; p.rolloffFactor = 1.1; p.maxDistance = 300; p.positionX.value = Number.isFinite(at.x) ? at.x : 0; p.positionY.value = Number.isFinite(at.y) ? at.y : 0; p.positionZ.value = Number.isFinite(at.z) ? at.z : 0; return p; }
  /** at: null for the car the player sits in. */
  shot(name: MadeSound, gain: number, rate: number, at: Vec3 | null, near = 7, delay = 0): void {
    const gVal = Number.isFinite(gain) ? Math.max(0, gain) : 0, rVal = Number.isFinite(rate) && rate > 0.05 ? rate : 1, dVal = Number.isFinite(delay) && delay >= 0 ? delay : 0;
    const b = this.#ready.get(name); if (!b || gVal < 0.01 || this.#live >= 14) return; const { mix, s, rng } = this.#o, c = mix.ctx; if (at) { if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !Number.isFinite(at.z)) return; const q = s.camera.position; if (gVal * near / Math.max(near, Math.hypot(at.x - q.x, at.y - q.y, at.z - q.z)) < 0.01) return; }
    const node = c.createBufferSource(), g = c.createGain(), pan = at ? this.#panner(at, near) : null; node.buffer = b; node.playbackRate.value = rVal * (0.95 + rng() * 0.1); g.gain.value = gVal; node.connect(g); (pan ? g.connect(pan) : g).connect(mix.out('effects', at !== null)); this.#live++; node.onended = () => { this.#live--; (pan ?? g).disconnect(); }; node.start(c.currentTime + dVal);
  }
  /** A sound that goes on under a key. Call it every frame with its level; it starts and stops by itself. */
  loop(key: string, name: MadeSound, gain: number, rate: number, at: Vec3 | null, near = 5): void {
    const gVal = Number.isFinite(gain) ? Math.max(0, gain) : 0, rVal = Number.isFinite(rate) && rate > 0.05 ? rate : 1;
    const c = this.#o.mix.ctx, t = c.currentTime; let v = this.#loops.get(key);
    if (!v) { const b = this.#ready.get(name); if (!b || gVal < 0.01) return; const node = c.createBufferSource(), g = c.createGain(), pan = at ? this.#panner(at, near) : null; node.buffer = b; node.loop = true; node.playbackRate.value = rVal; g.gain.value = 0; node.connect(g); (pan ? g.connect(pan) : g).connect(this.#o.mix.out('effects', at !== null)); node.start(t, this.#o.rng() * b.duration); v = { gain: g, node, pan, quiet: t }; this.#loops.set(key, v); }
    v.gain.gain.setTargetAtTime(gVal, t, 0.045); v.node.playbackRate.setTargetAtTime(rVal, t, 0.05); if (v.pan && at && Number.isFinite(at.x) && Number.isFinite(at.y) && Number.isFinite(at.z)) { v.pan.positionX.value = at.x; v.pan.positionY.value = at.y; v.pan.positionZ.value = at.z; } if (gVal >= 0.01) v.quiet = t; else if (t - v.quiet > 0.6) this.stop(key);
  }
  stop(key: string): void { const v = this.#loops.get(key); if (!v) return; this.#loops.delete(key); v.node.stop(); v.node.disconnect(); (v.pan ?? v.gain).disconnect(); }
  /** The last one out turns off the light. */
  dispose(): void { if (--this.#users > 0) return; this.#gone = true; Foundry.#all.delete(this.#o); for (const k of [...this.#loops.keys()]) this.stop(k); }
}
/** How loud the parts of a crash are after a change of speed of so many m/s: folding metal from a bump on, glass only when panes go. */
export const crashTier = (blow: number): 0 | 1 | 2 => blow < 1.2 ? 0 : blow < 6 ? 1 : 2;
export const crashMix = (blow: number): { crunch: number; shatter: number; rate: number } => { const s = severity(blow), tier = crashTier(blow); return { crunch: tier === 0 ? 0 : 0.24 + 0.5 * s ** 0.7, shatter: tier < 2 || s < 0.22 ? 0 : 0.25 + 0.55 * s, rate: 1.22 - 0.42 * s }; };
/** Level of howling tyres from slip 0..1, drift angle in radians and speed in m/s. */
export const howlOf = (slip: number, drift: number, speed: number, wet: number): number => {
  if (!Number.isFinite(slip) || !Number.isFinite(drift) || !Number.isFinite(speed) || !Number.isFinite(wet) || speed < 2.5) return 0;
  return Math.min(0.75, (Math.max(0, slip - 0.3) * 0.7 + Math.max(0, Math.abs(drift) - 0.15) * 0.75) * Math.min(1, speed / 9)) * (1 - 0.75 * Math.min(1, wet * 1.5));
};

/** The engine the player hears all the time: two speeds and two loads blended, pitched to the real engine speed. */
export class DriverEngine {
  readonly #o: Stage; #kind: Kind | null = null; #on: Loop[] = []; #off: Loop[] = []; #load = 0; #whine: Loop | null = null; readonly #made: Foundry; #car: Wreckable | null = null; #pops = 0; #gear = 0; #cough = 0;
  constructor(o: Stage) { this.#o = o; this.#made = Foundry.of(o); }
  /** What the car itself has to say: changes of gear, bangs from the exhaust, howling tyres and a sick engine. Returns how much of the engine is heard. */
  #character(kind: Kind | null, throttle: number, turn: number, speed: number, dt: number): number {
    const { s } = this.#o, me = s.entities.get(s.entities.playerId), body = kind !== null && me && me.vehicle !== null ? s.physics.vehicle(me.vehicle) : null, w = wreckable(body);
    if (!w || !body) { this.#car = null; this.#made.loop('howl', 'howl', 0, 1, null); this.#made.loop('rattle', 'rattle', 0, 1, null); return 1; }
    if (this.#car !== w) { this.#car = w; this.#pops = w.pops; this.#gear = w.gearShown; }
    const motor = kind === 'car' || kind === 'diesel'; if (w.pops !== this.#pops) { if (motor && w.pops > this.#pops) { this.#made.shot('backfire', 0.42 + 0.3 * turn, kind === 'diesel' ? 0.72 : 1.05, null); if (w.damage.smoke > 0) this.#made.shot('backfire', 0.35, 0.85, null, 7, 0.07); } this.#pops = w.pops; }
    if (w.gearShown !== this.#gear) { if (motor && w.gearShown > 0 && this.#gear > 0) this.#made.shot('clunk', w.gearShown > this.#gear ? 0.2 + 0.22 * throttle : 0.18, kind === 'diesel' ? 0.75 : 1, null); this.#gear = w.gearShown; }
    let slip = 0; for (const q of body.wheels) if (q.contact && q.surface !== 'grass' && q.surface !== 'dirt' && q.surface !== 'ice' && q.surface !== 'water') slip = Math.max(slip, q.slip); this.#made.loop('howl', 'howl', howlOf(slip, w.drift, speed, s.environment.wetness), 0.82 + Math.min(0.4, speed * 0.012) + slip * 0.1, null);
    const sick = motor ? Math.max(0, 1 - w.damage.engine / 0.68) : 0; this.#made.loop('rattle', 'rattle', sick * (0.12 + 0.2 * turn), 0.7 + turn * 1.5, null);
    // The clutch takes the load away while a gear changes, and a dying engine gasps.
    this.#cough = Math.max(0, this.#cough - dt); if (w.damage.smoke > 0 && this.#cough === 0 && this.#o.rng() < dt * 2.2) this.#cough = 0.06 + this.#o.rng() * 0.09; return (motor && w.shifting > 0 ? 0.55 : 1) * (this.#cough > 0 ? 0.35 : 1);
  }
  update(kind: Kind | null, turn: number, throttle: number, speed: number, dt: number): void {
    const heard = this.#character(kind, throttle, turn, speed, dt); throttle *= heard;
    if (kind !== this.#kind) { for (const l of [...this.#on, ...this.#off, this.#whine]) l?.dispose(); this.#on = []; this.#off = []; this.#whine = null; this.#kind = kind; if (kind === 'electric') this.#whine = new Loop(this.#o, 'engine_electric', 'effects', null); else if (kind) { this.#on = RPM[kind].map((r) => new Loop(this.#o, `engine_${kind}_${r}_on`, 'effects', null)); this.#off = RPM[kind].map((r) => new Loop(this.#o, `engine_${kind}_${r}_off`, 'effects', null)); } }
    if (!kind) return; this.#load += (throttle - this.#load) * (1 - Math.exp(-dt / (throttle > this.#load ? 0.06 : 0.16)));
    if (kind === 'electric') { this.#whine?.set(Math.min(0.5, 0.05 + speed * 0.045) * (0.6 + 0.4 * this.#load), 0.5 + speed * 0.11); return; }
    const pts = RPM[kind], rpm = pts[0] + (pts[pts.length - 1] - pts[0]) * Math.min(1, Math.max(0, turn)), m = blendAt(pts, rpm), up = (0.55 + 0.45 * Math.min(1, turn)) * (0.4 + 0.6 * heard), hot = Math.sin(this.#load * Math.PI / 2), cool = Math.cos(this.#load * Math.PI / 2);
    pts.forEach((r, i) => { const g = i === m.a ? m.ga : i === m.b ? m.gb : 0; this.#on[i].set(g * hot * up * 0.62, rpm / r); this.#off[i].set(g * cool * up * 0.5, rpm / r); });
  }
  dispose(): void { this.update(null, 0, 0, 0, 0); this.#made.dispose(); }
}

interface Other { engine: Loop | null; tyres: Loop; drone: boolean; kind: Kind | null; base: number }
const NEAR = 6, HEAR = 70;
/** Seconds until a driver who was hit finds the horn, and most that lean on it at a time. */
const REACT_S = 0.16, HORNS = 3;
interface Angry { id: EntityId; inS: number; leftS: number; clock: number; hard: boolean; horn: Loop | null }
/** Engines and tyres of the closest vehicles, the noise of their crashes and the horns of their drivers, and drones. */
export class Traffic {
  readonly #o: Stage; readonly #cars = new Map<EntityId, Other>(); readonly #ids: EntityId[] = []; readonly #seenDamage = new Map<EntityId, number>(); #turn = 0; #wait = 0; readonly #made: Foundry; readonly #off: () => void; readonly #angry: Angry[] = []; #crashAt = -9; #loud = 0;
  constructor(o: Stage) { this.#o = o; this.#made = Foundry.of(o); this.#off = o.s.events.on('vehicle.collided', (e) => { this.#crash(e); }); }
  /** Folding metal and falling glass under the recorded crash, and whoever sits in the other car leans on the horn. */
  #crash(e: Readonly<GameEvents['vehicle.collided']>): void {
    const hurt = wreckable(this.#o.s.physics.vehicle(e.vehicle))?.damage ?? bookOf(this.#o.s.physics).get(e.vehicle); if (hurt) this.#seenDamage.set(e.vehicle, hurt.serial);
    this.#hearCrash(e.vehicle, e.other, e.impulse, e.at);
  }
  #worldImpact(e: Readonly<EntityState>, i: Readonly<Impact>): Vec3 {
    const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
    return { x: e.position.x + i.x * c + i.z * s, y: e.position.y + i.y, z: e.position.z + i.z * c - i.x * s };
  }
  #hearCrash(vehicle: EntityId, otherId: EntityId | null, impulse: number, at: Vec3): void {
    const { s, mix, rng } = this.#o, v = s.entities.get(vehicle), other = otherId === null ? null : s.entities.get(otherId); if (!v || (other && other.kind !== EntityKind.Vehicle)) return; const spec = ARCHETYPES[v.archetype as ArchetypeKey] as (typeof ARCHETYPES)[ArchetypeKey] | undefined; if (!spec) return;
    /* physics knows best how hard it was: a car that snaps back into its lane reports far too much */ const hurt = wreckable(s.physics.vehicle(vehicle))?.damage ?? bookOf(s.physics).get(vehicle), last = hurt ? hurt.impact(hurt.serial) : null, blow = Math.min(impulse / spec.massKg, last ? Math.max(1.3, last.blow) : Infinity), me = s.entities.get(s.entities.playerId)?.vehicle ?? null, mine = me !== null && (me === vehicle || me === otherId), m = crashMix(blow), t = mix.ctx.currentTime;
    // Both cars report the same crash. Only a clearly louder one is heard within a tenth of a second.
    if (m.crunch > 0 && (t - this.#crashAt > 0.1 || m.crunch > this.#loud * 1.4)) { this.#crashAt = t; this.#loud = m.crunch; const heavy = Math.max(0.78, 1.06 - spec.massKg / 40000); this.#made.shot('crunch', m.crunch * (mine ? 1 : 0.85), m.rate * heavy, at, mine ? 10 : 7); if (m.shatter > 0) this.#made.shot('shatter', m.shatter, 0.92 + rng() * 0.2, at, mine ? 9 : 6, 0.03); }
    for (const car of [other, v]) if (car && car.id !== me && blow > 1.2 && !car.tags.has('empty') && !car.tags.has('parked') && !this.#angry.some((a) => a.id === car.id) && this.#angry.length < HORNS && kindOfEngine(car.archetype)) this.#angry.push({ id: car.id, inS: REACT_S + rng() * 0.2, leftS: Math.min(2.6, 0.7 + blow * 0.18 + rng() * 0.5), clock: 0, hard: blow > 6, horn: null });
  }
  /** Damage recorded by proxy pairs has no event bus report. Surface its newest impact once so sound never waits for hand-over. */
  #scanDamage(): void {
    const { s } = this.#o, book = bookOf(s.physics);
    for (const id of this.#ids) {
      const d = book.get(id), seen = this.#seenDamage.get(id) ?? 0; if (!d || d.serial <= seen) continue;
      const e = s.entities.get(id), i = d.impact(d.serial); if (e && i) this.#hearCrash(id, null, i.blow * (ARCHETYPES[e.archetype as ArchetypeKey]?.massKg ?? 1500), this.#worldImpact(e, i));
      this.#seenDamage.set(id, d.serial);
    }
  }
  /** One long blast after a hard blow, short angry ones after a nudge. */
  #horns(dt: number): void {
    const { s } = this.#o; for (let i = this.#angry.length - 1; i >= 0; i--) {
      const a = this.#angry[i]!, v = s.entities.get(a.id); if (a.inS > 0) { a.inS -= dt; if (v && !v.tags.has('empty')) continue; }
      if (!v || a.leftS <= 0 || v.tags.has('empty')) { a.horn?.dispose(); this.#angry.splice(i, 1); continue; }
      const kind = kindOfEngine(v.archetype); a.horn ??= new Loop(this.#o, kind === 'scooter' ? 'horn_scooter' : kind === 'diesel' ? 'horn_bus' : 'horn_car', 'effects', { near: 7, rolloff: 1.2 }, true); a.leftS -= dt; a.clock += dt; a.horn.at(v.position); a.horn.set(a.leftS > 0 && (a.hard || a.clock % 0.42 < 0.26) ? 0.55 : 0, 1, 20000, 0.012);
    }
  }
  update(mine: EntityId | null, wet: number, dt: number): void {
    const { s, shelter, rooms } = this.#o, c = s.camera.position; this.#wait -= dt; this.#horns(dt);
    if (this.#wait <= 0) {
      this.#wait = 0.25; this.#ids.length = 0; s.entities.query(c.x, c.z, HEAR, [EntityKind.Vehicle, EntityKind.Pursuer, EntityKind.Boss], this.#ids);
      const far = (e: Readonly<EntityState>): number => Math.hypot(e.position.x - c.x, e.position.z - c.z), list = this.#ids.filter((id) => id !== mine).map((id) => s.entities.get(id)!).filter((e) => e && (kindOfEngine(e.archetype) || e.archetype === 'drone' || e.archetype === 'eagle') && (e.archetype === 'drone' || e.archetype === 'eagle' || Math.hypot(e.velocity.x, e.velocity.z) > 0.3 || this.#cars.has(e.id))).sort((a, b) => far(a) - far(b)).slice(0, NEAR), keep = new Set(list.map((e) => e.id));
      for (const [id, v] of this.#cars) if (!keep.has(id)) { v.engine?.dispose(); v.tyres.dispose(); this.#made.stop('howl' + id); this.#cars.delete(id); }
      for (const e of list) if (!this.#cars.has(e.id)) { const kind = kindOfEngine(e.archetype), drone = kind === null, id = drone ? 'engine_drone' : kind === 'electric' ? 'engine_electric' : `engine_${kind}_${RPM[kind][2]}_on`; this.#cars.set(e.id, { kind, drone, base: kind && kind !== 'electric' ? RPM[kind][2] : 1, ...((street: boolean) => ({ engine: new Loop(this.#o, id, 'effects', { near: drone ? 7 : 5, rolloff: 1.3 }, street), tyres: new Loop(this.#o, wet > 0.4 ? 'roll_wet' : 'roll_smooth', 'effects', { near: 4, rolloff: 1.3 }, street) }))(rooms.at(e.position) === null) }); }
    }
    this.#scanDamage();
    let k = 0; this.#turn++;
    for (const [id, v] of this.#cars) {
      const e = s.entities.get(id); if (!e) { v.engine?.dispose(); v.tyres.dispose(); this.#made.stop('howl' + id); this.#cars.delete(id); continue; } const p = e.position, key = String(id); if (k++ === this.#turn % NEAR && !rooms.now) shelter.track(key, p, id);
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz) || 1, speed = Math.hypot(e.velocity.x, e.velocity.z), shift = doppler((e.velocity.x * dx + e.velocity.z * dz) / d), /* walls around the player are the business of the mixer */ open = rooms.now ? 1 : shelter.open(key), cut = open > 0.5 ? 9000 : 700, g = open > 0.5 ? 1 : 0.5; v.engine?.at(p); v.tyres.at(p);
      if (v.drone) { v.engine?.set(0.75 * g, (e.archetype === 'eagle' ? 0.5 : 0.95 + speed * 0.012) * shift, cut); continue; }
      if (v.kind === 'electric') v.engine?.set(0.4 * g * Math.min(1, speed / 4), (0.5 + speed * 0.11) * shift, cut);
      else if (v.kind) { const pts = RPM[v.kind], gear = speed < 0.5 ? 0 : (speed % 6.5) / 6.5, own = s.physics.vehicle(id), rpm = pts[0] + (pts[pts.length - 2] - pts[0]) * (own ? Math.min(1, own.rpm) : speed < 0.5 ? 0 : 0.18 + 0.4 * gear); v.engine?.set((speed < 0.5 ? 0.28 : 0.55) * g, Math.max(0.35, rpm / v.base) * shift, cut); }
      // Only cars that physics moves can slide; the others follow their lane.
      const body = s.physics.vehicle(id), w = wreckable(body); if (body && w) { let slip = 0; for (const q of body.wheels) if (q.contact) slip = Math.max(slip, q.slip); this.#made.loop('howl' + id, 'howl', howlOf(slip, w.drift, speed, wet) * 0.8 * g, 0.8 + Math.min(0.4, speed * 0.012), p, 6); } else this.#made.stop('howl' + id);
      v.tyres.set(Math.min(0.8, speed / 15) * g, (0.75 + speed / 40) * shift, cut);
    }
  }
  get count(): number { return this.#cars.size; }
  dispose(): void { this.#off(); for (const a of this.#angry.splice(0)) a.horn?.dispose(); for (const v of this.#cars.values()) { v.engine?.dispose(); v.tyres.dispose(); } this.#cars.clear(); this.#made.dispose(); }
}
