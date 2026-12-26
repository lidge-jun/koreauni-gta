import { AdditiveBlending, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraWorldMatrix, float, mix, positionGeometry, smoothstep, uniform, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { cue } from '../audio/cues.ts';
import type { GameEvents } from '../contracts/events.ts';
import type { Vec3 } from '../contracts/math.ts';
import { isFiniteVec } from '../physics/vec.ts';
import { settings } from '../ui/settings.ts';
import type { Kit } from './kit.ts';

type Rgb = readonly [number, number, number];
type Flat = Readonly<{ x: number; z: number }>;
const WHITE: Rgb = [1, 0.97, 0.88], GOLD: Rgb = [1, 0.72, 0.2], EARTH: Rgb = [0.42, 0.33, 0.23], TURF: Rgb = [0.3, 0.34, 0.16], GRIT: Rgb = [0.6, 0.57, 0.52], SPRAY: Rgb = [0.72, 0.78, 0.84], SNOW: Rgb = [0.92, 0.95, 1];
/** Ginkgo, zelkova and maple of a Korean campus in late autumn. */
const LEAVES: readonly Rgb[] = [[0.86, 0.62, 0.1], [0.6, 0.3, 0.08], [0.55, 0.14, 0.07], [0.44, 0.33, 0.14]];
/** Nothing is spawned farther from the player, metres. */
const REACH = 70;
/** A runner under a tree treads on its leaves, metres. */
const TREE = 6.5, CELL = 8;

/**
 * Pieces that fly along a formula. The graphics card works out where each one is from the moment it was born, so a piece costs one write
 * and nothing per frame. The oldest makes room for the newest.
 */
export class Bits {
  readonly max: number;
  /** x y z birth | velocity or axis, life | colour, strength | four numbers that each kind reads in its own way */ readonly data: readonly [Float32Array, Float32Array, Float32Array, Float32Array];
  /** When the last piece is gone. */ until = 0; dirty = false; private next = 0;
  constructor(max: number) { this.max = max; const f = (): Float32Array => new Float32Array(max * 4); this.data = [f(), f(), f(), f()]; }
  add(now: number, at: Vec3, v: Vec3, life: number, c: Rgb, strength: number, a: number, b: number, k: number, d: number): void {
    if (!isFiniteVec(at) || !isFiniteVec(v) || !Number.isFinite(now + life + strength + a + b + k + d) || life <= 0) return;
    const o = this.next * 4, [p, q, r, s] = this.data; this.next = (this.next + 1) % this.max;
    p[o] = at.x; p[o + 1] = at.y; p[o + 2] = at.z; p[o + 3] = now; q[o] = v.x; q[o + 1] = v.y; q[o + 2] = v.z; q[o + 3] = life; r[o] = c[0]; r[o + 1] = c[1]; r[o + 2] = c[2]; r[o + 3] = strength; s[o] = a; s[o + 1] = b; s[o + 2] = k; s[o + 3] = d;
    this.until = Math.max(this.until, now + life); this.dirty = true;
  }
  alive(now: number): number { let n = 0; for (let i = 0; i < this.max; i++) { const age = now - this.data[0][i * 4 + 3]!; if (age >= 0 && age < this.data[1][i * 4 + 3]!) n++; } return n; }
  clear(): void { this.data[1].fill(0); this.until = 0; this.dirty = true; }
}

/** How a blow is shown. power: 0..1 */
export interface Impact { at: Vec3; dir: Flat; power: number; /** place in a chain, 0 for the first */ step: number; sound: Thud }
export type Thud = 'jab' | 'cross' | 'finish' | 'tackle' | 'sweep' | 'slam' | 'land' | 'hand' | 'whoosh';
interface Voice { /** Hz at the start and the end of the body of the sound, seconds, level */ from: number; to: number; s: number; level: number; /** the slap on top of it */ hz: number; crackS: number; crack: number; /** deep push below the big ones */ sub: number }
/** Made of a falling tone, a slap of noise and, for the big ones, a push that is felt more than heard. */
export const VOICES: Readonly<Record<Thud, Voice>> = {
  jab: { from: 210, to: 85, s: 0.09, level: 0.42, hz: 2600, crackS: 0.035, crack: 0.5, sub: 0 }, cross: { from: 170, to: 58, s: 0.13, level: 0.6, hz: 1900, crackS: 0.05, crack: 0.6, sub: 0.15 }, finish: { from: 150, to: 40, s: 0.2, level: 0.8, hz: 1500, crackS: 0.075, crack: 0.75, sub: 0.6 },
  tackle: { from: 120, to: 42, s: 0.19, level: 0.8, hz: 800, crackS: 0.09, crack: 0.45, sub: 0.55 }, sweep: { from: 140, to: 60, s: 0.12, level: 0.55, hz: 1100, crackS: 0.11, crack: 0.5, sub: 0.2 }, slam: { from: 105, to: 38, s: 0.22, level: 0.8, hz: 620, crackS: 0.08, crack: 0.5, sub: 0.5 },
  land: { from: 95, to: 45, s: 0.12, level: 0.45, hz: 480, crackS: 0.12, crack: 0.3, sub: 0.2 }, hand: { from: 180, to: 110, s: 0.05, level: 0.22, hz: 1300, crackS: 0.04, crack: 0.28, sub: 0 }, whoosh: { from: 0, to: 0, s: 0, level: 0, hz: 900, crackS: 0.17, crack: 0.2, sub: 0 },
};
/** The layer of sound below the recorded thump of src/audio. It wakes up with the first blow, which always follows a key press. */
class Synth {
  private ctx: AudioContext | null = null; private out: GainNode | null = null; private noise: AudioBuffer | null = null; private last = -9;
  play(kind: Thud, power: number, gain: number): void {
    if (typeof AudioContext === 'undefined' || (typeof document !== 'undefined' && document.hidden)) return;
    if (!this.ctx) {
      const c = this.ctx = new AudioContext({ latencyHint: 'interactive' }), hold = c.createDynamicsCompressor(); hold.threshold.value = -10; hold.ratio.value = 8; hold.attack.value = 0.002; hold.release.value = 0.1; this.out = c.createGain(); this.out.connect(hold).connect(c.destination);
      this.noise = c.createBuffer(1, Math.ceil(c.sampleRate * 0.4), c.sampleRate); const d = this.noise.getChannelData(0); let a = 0x51ed27; for (let i = 0; i < d.length; i++) { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; d[i] = a / 2147483648 - 1; }
    }
    const c = this.ctx, out = this.out!, t = c.currentTime + 0.002, v = VOICES[kind], o = settings.now, loud = gain * (0.55 + 0.45 * power); if (c.state === 'suspended') void c.resume().catch(() => { /* Wait for another user gesture. */ });
    // Two sounds in one instant only add up to a clipped one.
    if (kind !== 'whoosh') { if (t - this.last < 0.02) return; this.last = t; } out.gain.setValueAtTime((o.master * o.effects) ** 2, t);
    const tone = (type: OscillatorType, from: number, to: number, s: number, level: number): void => { if (level <= 0) return; const n = c.createOscillator(), g = c.createGain(); n.type = type; n.frequency.setValueAtTime(from, t); n.frequency.exponentialRampToValueAtTime(to, t + s); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level * loud, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0008, t + s); n.connect(g).connect(out); n.start(t); n.stop(t + s + 0.02); n.onended = () => { g.disconnect(); }; };
    tone('sine', v.from, v.to, v.s, v.level); tone('triangle', 72, 31, 0.3, v.sub * power);
    const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); n.buffer = this.noise; f.type = 'bandpass'; f.Q.value = kind === 'whoosh' ? 1.6 : 0.8; g.gain.setValueAtTime(0, t);
    if (kind === 'whoosh') { f.frequency.setValueAtTime(420, t); f.frequency.exponentialRampToValueAtTime(v.hz * (1.2 + power), t + v.crackS * 0.55); f.frequency.exponentialRampToValueAtTime(380, t + v.crackS); g.gain.linearRampToValueAtTime(v.crack * loud, t + v.crackS * 0.5); } else { f.frequency.setValueAtTime(v.hz, t); g.gain.linearRampToValueAtTime(v.crack * loud, t + 0.002); }
    g.gain.exponentialRampToValueAtTime(0.0008, t + v.crackS); n.connect(f).connect(g).connect(out); n.start(t, 0, v.crackS + 0.02); n.onended = () => { g.disconnect(); };
  }
  dispose(): void { if (this.ctx) void this.ctx.close(); this.ctx = this.out = this.noise = null; this.last = -9; }
}

/** The lens takes the blows: it shifts to the side a blow goes to and tightens with it. The camera module sets place, turn and angle of view and leaves zoom and shift alone, so both add up. */
export class Lens {
  /** shift to the right as a share of the width of the picture; zoom above 1 is closer */ shift = 0; punch = 0; wide = 0;
  private shiftV = 0; private shake = 0; private phase = 0;
  /** side: share of the blow across the view, positive to the right; depth: share into it, positive away from the eye. */
  kick(side: number, depth: number, power: number): void { this.shiftV += side * power * 1.05; this.punch = Math.max(this.punch, power * (0.045 + 0.03 * Math.max(0, depth))); this.shake = Math.max(this.shake, power * 0.0042); }
  /** The weight of the body going from foot to foot. */ step(side: number, k: number): void { this.shiftV += side * k; }
  tick(dt: number, fast: number): void {
    this.phase += dt; this.shiftV += (-420 * this.shift - 30 * this.shiftV) * dt; this.shift += this.shiftV * dt; this.punch *= Math.exp(-dt / 0.085); this.shake *= Math.exp(-dt / 0.09); this.wide += (fast - this.wide) * (1 - Math.exp(-dt / (fast > this.wide ? 0.45 : 0.22)));
    if (Math.abs(this.shift) + Math.abs(this.shiftV) < 1e-5) this.shift = this.shiftV = 0; if (this.punch < 1e-4) this.punch = 0; if (this.shake < 1e-5) this.shake = 0; if (this.wide < 1e-3) this.wide = 0;
  }
  /** strength: the player's own setting for camera shake, 0..1 */
  get offset(): number { return this.shift + Math.sin(this.phase * 97) * this.shake; }
  reset(): void { this.shift = this.shiftV = this.punch = this.shake = this.wide = 0; }
}
/** Share of the picture that a full sprint opens on top of what the camera does itself. */
const WIDE = 0.03;

interface Batch { bits: Bits; mesh: Mesh; parts: InstancedBufferAttribute[] }
/** Rings, sparks, stars, leaves and spray, the kick of the lens and the synthetic part of the sound. A picture of what the rules did, never a cause of anything. */
export class CombatFx {
  readonly sparks = new Bits(220); readonly rings = new Bits(20); readonly stars = new Bits(48); readonly leaves = new Bits(110); readonly drops = new Bits(150); readonly puffs = new Bits(110);
  readonly lens = new Lens();
  /** Sounds asked for so far, by kind. Tests read it, and it works without a screen. */ readonly heard: Partial<Record<Thud, number>> = {};
  now = 0;
  private readonly kit: Kit; private readonly synth = new Synth(); private readonly off: () => void; private readonly root = new Group(); private batches: Batch[] = [];
  private readonly clock = uniform(0); private readonly day = uniform(1); private stamp = 0; private warm = 600; private state = 0x1b873593; private foot = 1; private trees: Map<string, Flat[]> | null = null; private zoom = 1; private film = 0;
  constructor(kit: Kit) {
    this.kit = kit; this.root.name = 'combat effects'; this.off = kit.s.events.on('footstep', (e) => { this.tread(e); });
    if (typeof document !== 'undefined') this.build();
  }
  /** Numbers for the picture only: the game itself must not notice how many sparks flew. */
  private r(): number { let x = this.state; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.state = x | 0; return (x >>> 0) / 4294967296; }
  private s(k: number): number { return (this.r() - 0.5) * 2 * k; }
  private get share(): number { return this.kit.s.quality.current.tier === 'low' ? 0.55 : 1; }
  private near(p: Flat): number { const me = this.kit.s.entities.get(this.kit.s.entities.playerId)?.position; return me ? Math.hypot(p.x - me.x, p.z - me.z) : Infinity; }
  sound(kind: Thud, power: number, at: Flat): void { const d = this.near(at); if (!(d <= 40) || !Number.isFinite(power)) return; power = Math.min(1, Math.max(0, power)); this.heard[kind] = (this.heard[kind] ?? 0) + 1; this.synth.play(kind, power, 5 / Math.max(5, d + 3)); }

  /** A blow lands: a ring across its direction, sparks in a cone along it, and stars for the bigger ones. */
  impact(i: Impact, mine: boolean): void {
    const { at } = i;
    if (!isFiniteVec(at) || !Number.isFinite(i.power + i.dir.x + i.dir.z) || this.near(at) > REACH) return;
    const power = Math.max(0, Math.min(1, i.power)); const l = Math.hypot(i.dir.x, i.dir.z) || 1, dx = i.dir.x / l, dz = i.dir.z / l, n = this.share, t = this.now;
    this.rings.add(t, at, { x: dx, y: 0.12, z: dz }, 0.2 + 0.14 * power, WHITE, 0.7 + power, 0.08, 0.4 + 0.7 * power, 0.26, 0); if (power > 0.55) this.rings.add(t + 0.035, { x: at.x + dx * 0.18, y: at.y, z: at.z + dz * 0.18 }, { x: dx, y: 0.25, z: dz }, 0.3, GOLD, 0.9 * power, 0.05, 1.35 * power, 0.14, 0);
    for (let k = 0; k < (9 + 30 * power) * n; k++) { const v = (2.5 + this.r() * 8) * (0.5 + power * 0.6), wide = 0.75; this.sparks.add(t, at, { x: dx * v + this.s(v * wide), y: this.s(v * 0.55) + 1.1, z: dz * v + this.s(v * wide) }, 0.14 + this.r() * 0.26, this.r() < 0.45 ? WHITE : GOLD, 2 + this.r() * 2.4, 0.011 + 0.008 * power, 9, 3.4, at.y - 1.3); }
    if (power > 0.3) for (let k = 0; k < Math.round((1 + 5 * power) * n); k++) { const a = this.r() * 6.28, v = 1.6 + this.r() * 2.6 * power; this.stars.add(t, at, { x: Math.cos(a) * v + dx * 1.2, y: 1 + this.r() * 2.2, z: Math.sin(a) * v + dz * 1.2 }, 0.4 + this.r() * 0.3, GOLD, 1.25, 0.05 + 0.05 * power, 5, this.r() * 6, 0); }
    this.sound(i.sound, power, at); if (mine) { this.kick(i.dir, power); cue('punch', i.step); }
  }
  /** A body against a bumper uses the low thud. Only the driver or the person struck feels it in the camera. */
  collision(at: Vec3, dir: Flat, power: number, local: boolean): void {
    this.impact({ at, dir, power, step: 0, sound: 'tackle' }, false);
    if (local) this.kick(dir, power * 0.65);
  }
  /** A fist through the air, and the click of the tongue for a big one that met nobody. */
  miss(big: boolean): void { if (big) cue('miss'); }
  /** Somebody comes down on the ground. */
  land(at: Vec3, power: number, own = false): void {
    if (this.near(at) > REACH) return; const t = this.now, p = { x: at.x, y: at.y + 0.04, z: at.z }; this.rings.add(t, p, { x: 0, y: 1, z: 0 }, 0.32, GRIT, 0.35 * power, 0.15, 0.6 + 0.8 * power, 0.35, 0); this.burst(p, 5 + 7 * power, 0.9 + 1.3 * power, GRIT, 0.3); if (!own) this.sound('land', power, at);
  }
  /** Stars that go round above a head for as long as it lies there. */
  dizzy(at: Vec3, seconds: number): void { if (this.near(at) > 35) return; for (let k = 0; k < 4; k++) this.stars.add(this.now, at, { x: (k / 4) * Math.PI * 2, y: 5.4, z: 0 }, seconds, GOLD, 1.1, 0.055, 0, k, 0.27); }
  /** The player runs into a wall. dir: away from it */
  slam(at: Vec3, away: Flat, power: number): void {
    const t = this.now, p = { x: at.x - away.x * 0.3, y: at.y + 1.1, z: at.z - away.z * 0.3 }; this.rings.add(t, p, { x: away.x, y: 0, z: away.z }, 0.3, WHITE, 0.55 * power + 0.3, 0.1, 1.1 * power, 0.3, 0); for (let k = 0; k < 9 * this.share; k++) this.puffs.add(t, { x: p.x + this.s(0.3), y: p.y + this.s(0.6), z: p.z + this.s(0.3) }, { x: away.x * 1.1 + this.s(0.7), y: 0.2 + this.r() * 0.4, z: away.z * 1.1 + this.s(0.7) }, 0.5 + this.r() * 0.35, GRIT, 0.28, 0.1, 0.6, 2.2, this.r());
    for (let k = 0; k < 4; k++) this.stars.add(t, { x: at.x, y: at.y + 1.92, z: at.z }, { x: (k / 4) * Math.PI * 2, y: 7, z: 0 }, 0.8, GOLD, 1.1, 0.045, 0, k, 0.24); this.sound('slam', power, at); this.kick({ x: -away.x, z: -away.z }, 0.55 + 0.45 * power);
  }
  /** A hand on the wall and off it. */
  hand(at: Vec3): void { this.burst(at, 3, 0.5, GRIT, 0.22); this.sound('hand', 0.6, at); }
  private burst(at: Vec3, count: number, speed: number, c: Rgb, strength: number): void { const n = Math.round(count * this.share); for (let k = 0; k < n; k++) { const a = (k / n) * 6.28 + this.r(), v = speed * (0.6 + this.r() * 0.6); this.puffs.add(this.now, at, { x: Math.cos(a) * v, y: 0.25 + this.r() * 0.45, z: Math.sin(a) * v }, 0.4 + this.r() * 0.4, c, strength, 0.08, 0.5 + this.r() * 0.25, 2.6, this.r()); } }
  /** Pushes the picture the way a blow went. */
  kick(dir: Flat, power: number): void { if (!Number.isFinite(dir.x + dir.z + power)) return; const e = this.kit.s.camera.matrixWorld.elements, l = Math.hypot(dir.x, dir.z) || 1; this.lens.kick((dir.x * e[0]! + dir.z * e[2]!) / l, -(dir.x * e[8]! + dir.z * e[10]!) / l, power * settings.now.shake); }

  private underTree(p: Flat): boolean {
    if (!this.trees) { this.trees = new Map(); for (const q of this.kit.s.world.points) if (q.kind === 'tree') { const k = Math.floor(q.position.x / CELL) + '_' + Math.floor(q.position.z / CELL), l = this.trees.get(k); if (l) l.push(q.position); else this.trees.set(k, [q.position]); } }
    const i = Math.floor(p.x / CELL), j = Math.floor(p.z / CELL); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const q of this.trees.get(i + a + '_' + (j + b)) ?? []) if (Math.hypot(q.x - p.x, q.z - p.z) < TREE) return true; return false;
  }
  /** What the shoe throws up depends on what it treads on. */
  private tread(e: Readonly<GameEvents['footstep']>): void {
    const { s } = this.kit, me = s.entities.get(e.id); if (e.id !== s.entities.playerId || !me || me.vehicle !== null || e.speed < 4.4 || s.physics.character(me.id)?.profile !== 'foot') return;
    this.foot = -this.foot; const k = Math.min(1, (e.speed - 3) / 5), sin = Math.sin(me.yaw), cos = Math.cos(me.yaw), t = this.now, at = { x: me.position.x + cos * 0.1 * this.foot, y: me.position.y + 0.03, z: me.position.z - sin * 0.1 * this.foot }, back = { x: -me.velocity.x * 0.14, z: -me.velocity.z * 0.14 }, n = this.share;
    if (e.speed < 9) this.lens.step(this.foot, 0.022 * k * settings.now.shake);
    const soft = e.surface === 'grass' || e.surface === 'dirt', wet = e.surface === 'water' || (e.surface !== 'indoor' && e.surface !== 'ice' && s.environment.wetness > 0.35), spray = (count: number, c: Rgb, up: number, size: number, strength: number): void => { for (let i = 0; i < count * n; i++) { const a = this.r() * 6.28, v = 0.6 + this.r() * 1.5 * k; this.drops.add(t, at, { x: Math.cos(a) * v + back.x, y: up * (0.5 + this.r() * 0.8), z: Math.sin(a) * v + back.z }, 0.28 + this.r() * 0.25, c, strength, size, 11, 1.2, me.position.y + 0.01); } };
    if (wet) { spray(9 + 6 * k, SPRAY, 1.9, 0.011, 0.55); this.rings.add(t, { ...at, y: me.position.y + 0.02 }, { x: 0, y: 1, z: 0 }, 0.45, SPRAY, 0.16, 0.05, 0.42, 0.3, 0); } else if (soft) { spray(5, e.surface === 'grass' ? TURF : EARTH, 1.8, 0.016, 0.9); this.puffs.add(t, at, { x: back.x, y: 0.3, z: back.z }, 0.45, EARTH, 0.2 * k, 0.07, 0.4, 2.4, this.r()); }
    else if (e.surface === 'ice') spray(7, SNOW, 1.4, 0.008, 0.9); else if (e.surface !== 'indoor') for (let i = 0; i < 2 * n; i++) this.puffs.add(t, at, { x: back.x + this.s(0.3), y: 0.18 + this.r() * 0.2, z: back.z + this.s(0.3) }, 0.32 + this.r() * 0.2, GRIT, 0.13 * k, 0.05, 0.32, 2.6, this.r());
    if (e.surface === 'indoor' || e.surface === 'ice' || e.surface === 'water' || !(e.surface === 'grass' ? this.r() < 0.6 : this.underTree(at))) return;
    for (let i = 0; i < (1 + 3 * k) * n; i++) { const a = this.r() * 6.28, v = 0.4 + this.r() * 1.1; this.leaves.add(t, { x: at.x + this.s(0.15), y: at.y, z: at.z + this.s(0.15) }, { x: Math.cos(a) * v - back.x * 1.5, y: (wet ? 0.6 : 1.3) + this.r() * 1.2, z: Math.sin(a) * v - back.z * 1.5 }, 1 + this.r() * 0.9, LEAVES[Math.floor(this.r() * LEAVES.length)]!, 0.95, 0.035 + this.r() * 0.03, 3.2, this.r() * 6.28, me.position.y + 0.02); }
  }

  /** Once per tick, after the rules. fast: 0..1 how far the player is into a sprint. */
  tick(dt: number, fast: number): void {
    this.now += dt; this.stamp = typeof performance === 'undefined' ? 0 : performance.now(); this.lens.tick(dt, fast); this.look();
    this.day.value = 1 - 0.86 * this.kit.s.environment.night; this.warm--; for (const b of this.batches) { b.mesh.visible = this.warm > 0 || this.now < b.bits.until; if (b.bits.dirty) { b.bits.dirty = false; for (const a of b.parts) a.needsUpdate = true; } }
  }
  private look(): void {
    const c = this.kit.s.camera, zoom = 1 + this.lens.punch - this.lens.wide * WIDE, film = this.lens.offset * 35 * Math.min(1, c.aspect); if (Math.abs(zoom - this.zoom) < 1e-5 && Math.abs(film - this.film) < 1e-4) return; this.zoom = c.zoom = zoom; this.film = c.filmOffset = film; c.updateProjectionMatrix();
  }
  reset(): void { for (const b of [this.sparks, this.rings, this.stars, this.leaves, this.drops, this.puffs]) b.clear(); this.lens.reset(); this.look(); }
  dispose(): void { this.off(); this.reset(); this.synth.dispose(); this.root.removeFromParent(); for (const b of this.batches) { b.mesh.geometry.dispose(); (b.mesh.material as MeshBasicNodeMaterial).dispose(); } this.batches = []; }

  /** Everything is drawn once with nothing in it when the game starts, so that no shader is written at the moment of the first blow. */
  build(): void {
    if (this.batches.length) return; const add = (bits: Bits, m: MeshBasicNodeMaterial, order: number): void => {
      const g = new InstancedBufferGeometry(), plane = new PlaneGeometry(2, 2); g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv')); g.setIndex(plane.index); const parts = bits.data.map((d, i) => { const a = new InstancedBufferAttribute(d, 4); g.setAttribute('b' + i, a); return a; });
      g.instanceCount = bits.max; const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false; this.root.add(mesh); this.batches.push({ bits, mesh, parts });
    };
    // Between two ticks the clock of the picture runs on by itself, so that fast screens see smooth flights; behind a menu it stands.
    (this.clock as unknown as { onFrameUpdate(f: () => number): void }).onFrameUpdate(() => this.now + Math.min(1 / 60, Math.max(0, (performance.now() - this.stamp) / 1000)));
    add(this.puffs, puff(this.clock, this.day), 4); add(this.leaves, leaf(this.clock, this.day), 4); add(this.drops, streak(this.clock, 0.016, this.day), 5); add(this.sparks, streak(this.clock, 0.022, null), 6); add(this.rings, ring(this.clock), 6); add(this.stars, star(this.clock), 7); this.kit.s.scene.add(this.root);
  }
}
const known = new WeakMap<Kit, CombatFx>();
/** One set of effects for every game: src/gameplay/combat.ts and the reactions of the street share it. */
export const fxOf = (kit: Kit): CombatFx => { let f = known.get(kit); if (!f) known.set(kit, (f = new CombatFx(kit))); return f; };

// ---- shaders

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
const part = (n: number): V4 => attribute('b' + n, 'vec4') as unknown as V4;
const put = (v: unknown, to: unknown): void => { (v as { assign(n: unknown): void }).assign(to); };
const axis = (x: number, y: number): V3 => (cameraWorldMatrix as unknown as { mul(v: unknown): V4 }).mul(vec4(x, y, 0, 0)).xyz as unknown as V3;
const plain = (glow: boolean): MeshBasicNodeMaterial => { const m = new MeshBasicNodeMaterial(); m.transparent = true; m.depthWrite = false; m.side = DoubleSide; if (glow) { m.blending = AdditiveBlending; m.fog = false; } return m; };
interface Life { /** seconds since birth */ age: F; /** 0..1 */ u: F; /** 1 while it lives, else 0 */ on: F }
const lifeOf = (now: F): Life => { const age = now.sub(part(0).w).max(0) as unknown as F, u = age.div(part(1).w.max(1e-4)).min(1) as unknown as F; return { age, u, on: now.greaterThanEqual(part(0).w).and(u.lessThan(1)).select(1, 0) as unknown as F }; };
/** Where something thrown is after some seconds with drag k and pull g. */
const flight = (age: F, k: F, g: F): V3 => { const p = part(0).xyz.add(part(1).xyz.mul(age.mul(k).negate().exp().oneMinus().div(k))); return vec3(p.x, p.y.sub(age.mul(age).mul(g).mul(0.5)), p.z) as unknown as V3; };
const square = (): V2 => uv().sub(0.5).mul(2) as unknown as V2;

/** Thin streaks along their own way. day: null for sparks, which shine by themselves. Reads width, pull, drag, floor. */
function streak(now: F, seconds: number, day: F | null): MeshBasicNodeMaterial {
  const m = plain(day === null), info = varyingProperty('vec4', 'vStreak') as unknown as V4;
  m.positionNode = Fn(() => {
    const { age, u, on } = lifeOf(now), s = part(3), c = part(2), p = flight(age, s.z as unknown as F, s.y as unknown as F), at = vec3(p.x, p.y.max(s.w), p.z), v = part(1).xyz.mul(age.mul(s.z).negate().exp()).sub(vec3(0, age.mul(s.y), 0)); put(info, vec4(c.rgb, c.w.mul(u.oneMinus())));
    const side = v.cross(cameraPosition.sub(at)).add(1e-5).normalize(); return at.add(v.mul(positionGeometry.y).mul(seconds).mul(on)).add(side.mul(positionGeometry.x).mul(s.x).mul(on));
  })() as never;
  const q = square(), body = q.x.abs().oneMinus().mul(q.y.abs().oneMinus().mul(2).min(1)); if (day === null) m.colorNode = info.rgb.mul(info.w).mul(body).mul(q.y.mul(0.4).add(0.8)) as never; else { m.colorNode = info.rgb.mul(day) as never; m.opacityNode = info.w.min(1).mul(body.mul(1.6).min(1)) as never; } return m;
}
/** A hoop that opens across its axis and gets thinner. Reads size at birth, size at the end, width of the band. */
function ring(now: F): MeshBasicNodeMaterial {
  const m = plain(true), info = varyingProperty('vec4', 'vRing') as unknown as V4;
  m.positionNode = Fn(() => {
    const { u, on } = lifeOf(now), s = part(3), c = part(2), n = part(1).xyz.normalize(), up = n.y.abs().greaterThan(0.9).select(vec3(1, 0, 0), vec3(0, 1, 0)), a = up.cross(n).normalize(), b = n.cross(a), size = mix(s.x, s.y, u.oneMinus().pow(3).oneMinus()).mul(on), fade = u.oneMinus(); put(info, vec4(c.rgb.mul(c.w).mul(fade.mul(fade)), s.z.mul(fade.mul(0.75).add(0.25))));
    return part(0).xyz.add(a.mul(positionGeometry.x).add(b.mul(positionGeometry.y)).mul(size));
  })() as never;
  const r = square().length(); m.colorNode = info.rgb.mul(smoothstep(info.w.oneMinus(), info.w.mul(0.35).oneMinus(), r)).mul(smoothstep(1, 0.955, r)) as never; return m;
}
/** Five-pointed stars that burst away or go round above a head. Reads size, pull, seed, radius of the round; a radius of 0 means it is thrown. */
function star(now: F): MeshBasicNodeMaterial {
  const m = plain(false), info = varyingProperty('vec4', 'vStar') as unknown as V4; m.fog = false;
  m.positionNode = Fn(() => {
    const { age, u, on } = lifeOf(now), s = part(3), c = part(2), v = part(1), turn = v.x.add(v.y.mul(age)), round = part(0).xyz.add(vec3(turn.cos().mul(s.w), turn.mul(2).sin().mul(0.04), turn.sin().mul(s.w))), at = s.w.greaterThan(0.001).select(round, flight(age, float(2.4) as unknown as F, s.y as unknown as F)), spin = age.mul(4).add(s.z), cs = spin.cos(), sn = spin.sin(), x = positionGeometry.x, y = positionGeometry.y, pop = smoothstep(0, 0.08, u).mul(smoothstep(1, 0.72, u)).mul(s.x).mul(on);
    put(info, vec4(c.rgb.mul(c.w), 1)); return at.add(axis(1, 0).mul(x.mul(cs).sub(y.mul(sn)).mul(pop))).add(axis(0, 1).mul(x.mul(sn).add(y.mul(cs)).mul(pop)));
  })() as never;
  const q = square(), step = Math.PI / 5, a = q.y.atan(q.x).add(Math.PI * 2 + Math.PI / 2 * 3).mod(step * 2).sub(step).abs(), inner = 0.46, edge = float(inner * Math.sin(step)).div(a.sin().mul(inner).add(float(step).sub(a).sin())), d = q.length().div(edge);
  m.colorNode = info.rgb.mul(smoothstep(1, 0.55, d).mul(0.75).add(0.55)) as never; m.opacityNode = smoothstep(1, 0.93, d) as never; return m;
}
/** Leaves that tumble while they sink. Reads size, pull, phase, floor. */
function leaf(now: F, day: F): MeshBasicNodeMaterial {
  const m = plain(false), info = varyingProperty('vec4', 'vLeaf') as unknown as V4;
  m.positionNode = Fn(() => {
    const { age, u, on } = lifeOf(now), s = part(3), c = part(2), p = flight(age, float(2.6) as unknown as F, s.y as unknown as F), low = p.y.lessThan(s.w), t = low.select(s.z, age.mul(7).add(s.z)), sway = t.sin().mul(0.05), at = vec3(p.x.add(sway), p.y.max(s.w), p.z.add(t.cos().mul(0.05))), a = vec3(t.cos(), low.select(0, t.mul(1.3).sin().mul(0.8)), t.sin()).normalize(), b = a.cross(vec3(t.sin().mul(low.select(0, 0.9)), 1, 0.2)).normalize(), size = s.x.mul(on);
    put(info, vec4(c.rgb.mul(a.y.abs().mul(0.35).add(0.75)), c.w.mul(smoothstep(1, 0.75, u)))); return at.add(a.mul(positionGeometry.x).add(b.mul(positionGeometry.y)).mul(size));
  })() as never;
  const q = square(), wide = q.y.mul(q.y).oneMinus().mul(0.62), vein = smoothstep(0.02, 0.07, q.x.abs()).mul(0.25).add(0.75); m.colorNode = info.rgb.mul(day).mul(vein) as never; m.opacityNode = info.w.mul(smoothstep(wide, wide.mul(0.85), q.x.abs())) as never; return m;
}
/** Soft dust that opens and thins out. Reads size at birth, size at the end, drag, seed. */
function puff(now: F, day: F): MeshBasicNodeMaterial {
  const m = plain(false), info = varyingProperty('vec4', 'vDust') as unknown as V4;
  m.positionNode = Fn(() => { const { age, u, on } = lifeOf(now), s = part(3), c = part(2), at = flight(age, s.z as unknown as F, float(-0.25) as unknown as F), size = mix(s.x, s.y, u.oneMinus().pow(2.2).oneMinus()).mul(on); put(info, vec4(c.rgb, c.w.mul(u.oneMinus().pow(1.4)))); return at.add(axis(1, 0).mul(positionGeometry.x).add(axis(0, 1).mul(positionGeometry.y)).mul(size)); })() as never;
  const q = square(), torn = q.x.mul(5.1).add(info.w.mul(9)).sin().mul(q.y.mul(4.3).cos()).mul(0.13); m.colorNode = info.rgb.mul(day).mul(vec2(q.y, 0).x.mul(0.12).add(0.9)) as never; m.opacityNode = smoothstep(1, 0.1, q.length().add(torn)).mul(smoothstep(1, 0.8, q.length())).mul(info.w) as never; return m;
}
