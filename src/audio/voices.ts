import type { Services } from '../contracts/loop.ts';
import type { EntityId } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { Library } from './library.ts';
import type { BusName, Mixer } from './mixer.ts';
import type { Rooms } from './rooms.ts';
import { isFiniteVec } from '../physics/vec.ts';
import { safeClamp, safeFreq, safeGain, safeTimeConstant } from './polish/safe_param.ts';
import { render, SOUNDS, type MadeName } from './synth.ts';

export interface Stage { readonly s: Services; readonly mix: Mixer; readonly lib: Library; readonly fail: (e: unknown) => void; readonly rng: () => number; readonly shelter: Shelter; readonly rooms: Rooms }
const SPEED_OF_SOUND = 343;
export const doppler = (closing: number): number => Math.min(1.35, Math.max(0.75, SPEED_OF_SOUND / (SPEED_OF_SOUND - safeClamp(closing, -60, 60, 0))));

/** Tells how much a wall between the ear and a sound takes away. One ray per call; results are kept by key. */
export class Shelter {
  readonly #s: Services; readonly #known = new Map<string, number>(); constructor(s: Services) { this.#s = s; }
  /** 1 in the open, 0 behind a building. */
  probe(p: Vec3, from: EntityId | null): number {
    const c = this.#s.camera.position, dx = p.x - c.x, dy = p.y + 0.8 - c.y, dz = p.z - c.z, d = Math.hypot(dx, dy, dz); if (!Number.isFinite(d) || d < 3 || d > 160) return 1;
    const hit = this.#s.physics.raycast({ x: c.x, y: c.y, z: c.z }, { x: dx / d, y: dy / d, z: dz / d }, d - 1.2, from ?? undefined); return hit !== null && hit.entity === null ? 0 : 1;
  }
  track(key: string, p: Vec3, from: EntityId | null): void { this.#known.set(key, this.probe(p, from)); if (this.#known.size > 200) this.#known.clear(); }
  open(key: string): number { return this.#known.get(key) ?? 1; }
}

/** A sound that goes on. Set its level every frame; it starts and stops by itself. */
export class Loop {
  readonly id: string; readonly #o: Stage; readonly #gain: GainNode; readonly #tone: BiquadFilterNode; readonly #pan: PannerNode | null; #node: AudioBufferSourceNode | null = null; #level = 0; #rate = 1; #cut = 20000; #quiet = 0;
  #disposed = false;
  /** outdoors: walls around the player keep it out. */
  constructor(o: Stage, id: string, bus: BusName, place: { near: number; rolloff?: number } | null, outdoors = false) {
    this.#o = o; this.id = id; const c = o.mix.ctx; this.#gain = c.createGain(); this.#gain.gain.value = 0; this.#tone = c.createBiquadFilter(); this.#tone.type = 'lowpass'; this.#tone.frequency.value = 20000; this.#tone.Q.value = 0.5; this.#tone.connect(this.#gain);
    if (place) { this.#pan = panner(c, place.near, place.rolloff ?? 1.2); this.#gain.connect(this.#pan).connect(o.mix.out(bus, outdoors)); } else { this.#pan = null; this.#gain.connect(o.mix.out(bus, outdoors)); }
  }
  get playing(): boolean { return this.#node !== null; }
  at(p: Vec3): void { if (this.#pan && positionOK(p)) { this.#pan.positionX.value = p.x; this.#pan.positionY.value = p.y; this.#pan.positionZ.value = p.z; } }
  set(level: number, rate = 1, cut = 20000, smooth = 0.05): void {
    if (this.#disposed) return;
    const c = this.#o.mix.ctx, t = c.currentTime;
    const lv = level > 0.001 ? safeGain(level) : 0, rt = safeClamp(rate, 0.05, 16, 1);
    const ct = safeFreq(cut, 20000, 40, c.sampleRate / 2), sm = safeTimeConstant(smooth);
    if (lv > 0.001 && !this.#node) {
      const b = this.#o.lib.get(this.id, this.#o.fail); if (!b) return; const n = c.createBufferSource(), loop = this.#o.lib.table.files[this.id]?.loop; if (!loop) throw new Error(`${this.id} is not a loop`);
      n.buffer = b; n.loop = true; [n.loopStart, n.loopEnd] = loop; n.playbackRate.value = rt; n.connect(this.#tone); n.start(t, loop[0] + this.#o.rng() * (loop[1] - loop[0])); this.#node = n; this.#rate = rt; this.#o.lib.hold(this.id, 1);
    }
    if (!this.#node) return;
    if (Math.abs(lv - this.#level) > 0.004 || (lv === 0) !== (this.#level === 0)) { this.#level = lv; this.#gain.gain.setTargetAtTime(lv, t, sm); }
    if (Math.abs(rt - this.#rate) > this.#rate * 0.002) { this.#rate = rt; this.#node.playbackRate.setTargetAtTime(rt, t, 0.03); } if (Math.abs(ct - this.#cut) > this.#cut * 0.05) { this.#cut = ct; this.#tone.frequency.setTargetAtTime(ct, t, 0.08); }
    if (lv > 0.001) this.#quiet = t; else if (t - this.#quiet > 1.5 + sm * 5) this.stop();
  }
  stop(): void { if (!this.#node) return; this.#node.stop(); this.#node.disconnect(); this.#node = null; this.#level = 0; this.#gain.gain.cancelScheduledValues(0); this.#gain.gain.value = 0; this.#o.lib.hold(this.id, -1); }
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const disconnect = (): void => { this.#tone.disconnect(); this.#gain.disconnect(); this.#pan?.disconnect(); };
    const node = this.#node;
    if (!node) { disconnect(); return; }
    this.#node = null;
    this.#o.lib.hold(this.id, -1);
    const t = this.#o.mix.ctx.currentTime;
    fadeOut(this.#gain.gain, t, t + RELEASE);
    node.onended = () => { node.onended = null; node.disconnect(); disconnect(); };
    node.stop(t + RELEASE);
  }
}
function panner(c: BaseAudioContext, near: number, rolloff: number): PannerNode { const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = safeClamp(near, 0.01, 300, 4); p.rolloffFactor = safeClamp(rolloff, 0, 16, 1); p.maxDistance = 300; return p; }

export interface ShotOptions { gain?: number; rate?: number; bus?: BusName; /** World position; without it the sound has no direction. */ at?: Vec3; near?: number; from?: EntityId | null; delay?: number; cut?: number; /** Plays only the first part, seconds. */ length?: number; /** Comes from outside the walls around the player. Known by itself for sounds with a place. */ outdoors?: boolean }
const LIMIT = 30, /** Copies of one sound at a time, and the shortest pause between two. */ SAME = 4, GAP_S = 0.03;
const RELEASE = 0.008;
const positionOK = (p: Vec3): boolean => isFiniteVec(p) && Number.isFinite(Math.fround(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))));
function fadeOut(param: AudioParam, now: number, end: number): void {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
  else {
    const level = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(level, now);
  }
  // Anchor the release at now even when the previous gain was a constant.
  param.setTargetAtTime(0, now, (end - now) / 7);
}

interface Voice {
  name: string; loud: number; ready: number; when: number; end: number;
  node: AudioBufferSourceNode; gain: GainNode; disconnect(): void;
}

/** Short sounds, cut from one file. A new sound replaces the quietest one when too many play. */
export class Shots {
  readonly #o: Stage;
  readonly #last = new Map<string, number>();
  readonly #made = new Map<string, AudioBuffer>();
  readonly #live: Voice[] = [];
  #disposed = false;
  constructor(o: Stage) { this.#o = o; }

  /** Makes the synthetic sounds one by one with a pause after each, so that no frame has to wait for all of them. */
  async prepare(): Promise<void> {
    const c = this.#o.mix.ctx;
    for (const n of Object.keys(SOUNDS) as MadeName[]) {
      if (this.#disposed) return;
      const d = render(n, c.sampleRate), b = c.createBuffer(1, d.length, c.sampleRate);
      b.copyToChannel(d, 0); this.#made.set(n, b);
      await new Promise((r) => { setTimeout(r, 12); });
    }
  }
  get count(): number { return this.#live.length; }

  /** Keep the slot reserved through the release so a burst cannot stack audible tails. */
  #steal(old: Voice, now: number): number {
    this.#live.splice(this.#live.indexOf(old), 1);
    if (old.when >= now) {
      old.node.stop(now); old.disconnect();
      return Math.max(now, old.ready);
    }
    const until = Math.min(now + RELEASE, old.end);
    if (until > now) fadeOut(old.gain.gain, now, until);
    old.node.stop(Math.max(now, until));
    return until;
  }

  play(name: string, o: ShotOptions = {}): void {
    if (this.#disposed) return;
    const { mix, lib, s, rng, rooms, shelter } = this.#o, c = mix.ctx;
    const gain = safeGain(o.gain ?? 1), delay = o.delay ?? 0, rate = o.rate ?? 1;
    if (gain < 0.006 || !Number.isFinite(delay) || delay < 0 || !Number.isFinite(rate) || rate <= 0 ||
        (o.length !== undefined && (!Number.isFinite(o.length) || o.length <= 0))) return;
    const near = safeClamp(o.near ?? 4, 0.01, 300, 4);
    let loud = gain;
    if (o.at) {
      const q = s.camera.position;
      if (!positionOK(o.at) || !positionOK(q)) return;
      loud *= near / Math.max(near, Math.hypot(o.at.x - q.x, o.at.y - q.y, o.at.z - q.z));
      if (loud < 0.006) return;
    }
    const now = c.currentTime;
    let ready = now;
    const requested = now + delay;
    const same = this.#live.filter((v) => v.name === name);
    if (same.some((v) => Math.abs(requested - v.when) < GAP_S)) return;
    const made = this.#made.get(name);
    if (name in SOUNDS && !made) return;
    const horn = name.startsWith('horn_') ? lib.table.files[name]?.loop : null;
    const buffer = made ?? lib.get(horn ? name : 'shots', this.#o.fail);
    if (!buffer) return;
    const list = made ? [[0, made.duration]] : horn ? [[horn[0], horn[1] - horn[0]]] : lib.table.shots[name];
    if (!list?.length) throw new Error(`no sound called ${name}`);
    const outdoors = o.outdoors ?? (o.at !== undefined && rooms.elsewhere(o.at));
    const blocked = o.at && !(outdoors && rooms.now) && shelter.probe(o.at, o.from ?? null) < 0.5;
    if (blocked) loud *= 0.55;
    const pool = same.length >= SAME ? same : this.#live.length >= LIMIT ? this.#live : null;
    if (pool) {
      const old = pool.reduce((a, b) => b.loud < a.loud ? b : a);
      if (old.loud > loud) return;
      ready = this.#steal(old, now);
    }

    const when = Math.max(requested, ready);
    let k = Math.floor(rng() * list.length);
    if (list.length > 1 && k === this.#last.get(name)) k = (k + 1) % list.length;
    const [offset, whole] = list[k], dur = Math.min(whole, o.length ?? Infinity);
    const node = c.createBufferSource(), g = c.createGain();
    node.buffer = buffer;
    node.playbackRate.value = safeClamp(rate, 0.05, 16) * (0.96 + rng() * 0.08);
    // Sprite duration is in buffer seconds, automation in context seconds.
    const length = dur / node.playbackRate.value, end = when + length;
    const level = blocked ? gain * 0.55 : gain;
    g.gain.value = level;
    if (horn) {
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(level, when + Math.min(0.004, length / 4));
    }
    if (o.length !== undefined || horn) {
      g.gain.setValueAtTime(level, end - Math.min(0.04, length / 2));
      g.gain.linearRampToValueAtTime(0, end);
    }
    const cut = safeFreq(o.cut ?? 20000, 20000, 40, blocked ? 900 : 20000);
    const filter = cut < 19000 ? c.createBiquadFilter() : null;
    if (filter) { filter.type = 'lowpass'; filter.frequency.value = cut; node.connect(filter); }
    (filter ?? node).connect(g);
    const pan = o.at ? panner(c, near, 1) : null;
    if (pan && o.at) {
      pan.positionX.value = o.at.x; pan.positionY.value = o.at.y; pan.positionZ.value = o.at.z;
      g.connect(pan);
    }
    (pan ?? g).connect(mix.out(o.bus ?? 'effects', outdoors));
    const entry: Voice = { name, node, gain: g, loud, ready, when, end, disconnect: () => {
      node.onended = null; node.disconnect(); filter?.disconnect(); g.disconnect(); pan?.disconnect();
    } };
    node.onended = () => {
      const i = this.#live.indexOf(entry);
      if (i >= 0) this.#live.splice(i, 1);
      entry.disconnect();
    };
    try { node.start(when, offset, dur); }
    catch (error) { entry.disconnect(); throw error; }
    this.#last.set(name, k);
    this.#live.push(entry);
  }

  dispose(): void {
    this.#disposed = true;
    for (const v of this.#live) { v.node.stop(); v.disconnect(); }
    this.#live.length = 0;
    this.#made.clear();
  }
}
