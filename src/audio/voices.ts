import type { Services } from '../contracts/loop.ts';
import type { EntityId } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { Library } from './library.ts';
import type { BusName, Mixer } from './mixer.ts';
import type { Rooms } from './rooms.ts';
import { render, SOUNDS, type MadeName } from './synth.ts';

export interface Stage { readonly s: Services; readonly mix: Mixer; readonly lib: Library; readonly fail: (e: unknown) => void; readonly rng: () => number; readonly shelter: Shelter; readonly rooms: Rooms }
const SPEED_OF_SOUND = 343;
export const doppler = (closing: number): number => Math.min(1.35, Math.max(0.75, SPEED_OF_SOUND / (SPEED_OF_SOUND - Math.min(60, Math.max(-60, closing)))));

/** Tells how much a wall between the ear and a sound takes away. One ray per call; results are kept by key. */
export class Shelter {
  readonly #s: Services; readonly #known = new Map<string, number>(); constructor(s: Services) { this.#s = s; }
  /** 1 in the open, 0 behind a building. */
  probe(p: Vec3, from: EntityId | null): number {
    const c = this.#s.camera.position, dx = p.x - c.x, dy = p.y + 0.8 - c.y, dz = p.z - c.z, d = Math.hypot(dx, dy, dz); if (d < 3 || d > 160) return 1;
    const hit = this.#s.physics.raycast({ x: c.x, y: c.y, z: c.z }, { x: dx / d, y: dy / d, z: dz / d }, d - 1.2, from ?? undefined); return hit !== null && hit.entity === null ? 0 : 1;
  }
  track(key: string, p: Vec3, from: EntityId | null): void { this.#known.set(key, this.probe(p, from)); if (this.#known.size > 200) this.#known.clear(); }
  open(key: string): number { return this.#known.get(key) ?? 1; }
}

/** A sound that goes on. Set its level every frame; it starts and stops by itself. */
export class Loop {
  readonly id: string; readonly #o: Stage; readonly #gain: GainNode; readonly #tone: BiquadFilterNode; readonly #pan: PannerNode | null; #node: AudioBufferSourceNode | null = null; #level = 0; #rate = 1; #cut = 20000; #quiet = 0;
  /** outdoors: walls around the player keep it out. */
  constructor(o: Stage, id: string, bus: BusName, place: { near: number; rolloff?: number } | null, outdoors = false) {
    this.#o = o; this.id = id; const c = o.mix.ctx; this.#gain = c.createGain(); this.#gain.gain.value = 0; this.#tone = c.createBiquadFilter(); this.#tone.type = 'lowpass'; this.#tone.frequency.value = 20000; this.#tone.Q.value = 0.5; this.#tone.connect(this.#gain);
    if (place) { this.#pan = panner(c, place.near, place.rolloff ?? 1.2); this.#gain.connect(this.#pan).connect(o.mix.out(bus, outdoors)); } else { this.#pan = null; this.#gain.connect(o.mix.out(bus, outdoors)); }
  }
  get playing(): boolean { return this.#node !== null; }
  at(p: Vec3): void { if (this.#pan && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) { this.#pan.positionX.value = p.x; this.#pan.positionY.value = p.y; this.#pan.positionZ.value = p.z; } }
  set(level: number, rate = 1, cut = 20000, smooth = 0.05): void {
    const lv = Number.isFinite(level) ? Math.max(0, level) : 0, rt = Number.isFinite(rate) && rate > 0.05 ? rate : 1, ct = Number.isFinite(cut) ? Math.max(40, Math.min(24000, cut)) : 20000, sm = Number.isFinite(smooth) && smooth > 0 ? smooth : 0.05;
    const c = this.#o.mix.ctx, t = c.currentTime;
    if (lv > 0.001 && !this.#node) {
      const b = this.#o.lib.get(this.id, this.#o.fail); if (!b) return; const n = c.createBufferSource(), loop = this.#o.lib.table.files[this.id]?.loop; if (!loop) throw new Error(`${this.id} is not a loop`);
      n.buffer = b; n.loop = true; [n.loopStart, n.loopEnd] = loop; n.playbackRate.value = rt; n.connect(this.#tone); n.start(t, loop[0] + this.#o.rng() * (loop[1] - loop[0])); this.#node = n; this.#rate = rt; this.#o.lib.hold(this.id, 1);
    }
    if (!this.#node) return;
    if (Math.abs(lv - this.#level) > 0.004 || (lv === 0 && this.#level !== 0)) { this.#level = lv; this.#gain.gain.setTargetAtTime(lv, t, sm); }
    if (Math.abs(rt - this.#rate) > this.#rate * 0.002) { this.#rate = rt; this.#node.playbackRate.setTargetAtTime(rt, t, 0.03); } if (Math.abs(ct - this.#cut) > this.#cut * 0.05) { this.#cut = ct; this.#tone.frequency.setTargetAtTime(ct, t, 0.08); }
    if (lv > 0.001) this.#quiet = t; else if (t - this.#quiet > 1.5 + sm * 5) this.stop();
  }
  stop(): void { if (!this.#node) return; this.#node.stop(); this.#node.disconnect(); this.#node = null; this.#level = 0; this.#gain.gain.cancelScheduledValues(0); this.#gain.gain.value = 0; this.#o.lib.hold(this.id, -1); }
  dispose(): void { this.stop(); this.#gain.disconnect(); this.#pan?.disconnect(); }
}
function panner(c: BaseAudioContext, near: number, rolloff: number): PannerNode { const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = near; p.rolloffFactor = rolloff; p.maxDistance = 300; return p; }

export interface ShotOptions { gain?: number; rate?: number; bus?: BusName; /** World position; without it the sound has no direction. */ at?: Vec3; near?: number; from?: EntityId | null; delay?: number; cut?: number; /** Plays only the first part, seconds. */ length?: number; /** Comes from outside the walls around the player. Known by itself for sounds with a place. */ outdoors?: boolean }
const LIMIT = 30, /** Copies of one sound at a time, and the shortest pause between two. */ SAME = 4, GAP_S = 0.03;
/** Short sounds, cut from one file. A new sound replaces the quietest one when too many play. */
export class Shots {
  readonly #o: Stage; readonly #last = new Map<string, number>(); readonly #made = new Map<string, AudioBuffer>(); readonly #at = new Map<string, number>(); #live: { name: string; node: AudioBufferSourceNode; loud: number }[] = [];
  constructor(o: Stage) { this.#o = o; }
  /** Makes the synthetic sounds one by one with a pause after each, so that no frame has to wait for all of them. */
  async prepare(): Promise<void> { const c = this.#o.mix.ctx; for (const n of Object.keys(SOUNDS) as MadeName[]) { const d = render(n, c.sampleRate), b = c.createBuffer(1, d.length, c.sampleRate); b.copyToChannel(d, 0); this.#made.set(n, b); await new Promise((r) => { setTimeout(r, 12); }); } }
  get count(): number { return this.#live.length; }
  play(name: string, o: ShotOptions = {}): void {
    if (name in SOUNDS && !this.#made.has(name)) return; const { mix, lib, s, rng } = this.#o, made = this.#made.get(name), horn = name.startsWith('horn_') ? lib.table.files[name]?.loop : null, b = made ?? lib.get(horn ? name : 'shots', this.#o.fail); if (!b) return; const list: readonly (readonly [number, number])[] | undefined = made ? [[0, made.duration]] : horn ? [[horn[0], horn[1] - horn[0]]] : lib.table.shots[name]; if (!list) throw new Error(`no sound called ${name}`);
    const c = mix.ctx; let loud = o.gain ?? 1; if (o.at) { const q = s.camera.position, d = Math.hypot(o.at.x - q.x, o.at.y - q.y, o.at.z - q.z), near = o.near ?? 4; loud *= near / Math.max(near, d); } if (loud < 0.006) return;
    const start0 = c.currentTime + (o.delay ?? 0); if (Math.abs(start0 - (this.#at.get(name) ?? -9)) < GAP_S) return; this.#at.set(name, start0); const same = this.#live.filter((v) => v.name === name); if (same.length >= SAME) { const old = same[0]; old.node.stop(); this.#live.splice(this.#live.indexOf(old), 1); }
    if (this.#live.length >= LIMIT) { let k = 0; this.#live.forEach((v, i) => { if (v.loud < this.#live[k].loud) k = i; }); if (this.#live[k].loud > loud) return; this.#live[k].node.stop(); this.#live.splice(k, 1); }
    let k = Math.floor(rng() * list.length); if (list.length > 1 && k === this.#last.get(name)) k = (k + 1) % list.length; this.#last.set(name, k);
    const [start, whole] = list[k], dur = Math.min(whole, o.length ?? Infinity), node = c.createBufferSource(), g = c.createGain(), when = c.currentTime + (o.delay ?? 0); node.buffer = b; node.playbackRate.value = (o.rate ?? 1) * (0.96 + rng() * 0.08); g.gain.value = o.gain ?? 1;
    const { rooms } = this.#o, outdoors = o.outdoors ?? (o.at !== undefined && rooms.elsewhere(o.at)), open = o.at && !(outdoors && rooms.now) ? this.#o.shelter.probe(o.at, o.from ?? null) : 1, cut = Math.min(o.cut ?? 20000, open < 0.5 ? 900 : 20000); if (open < 0.5) g.gain.value *= 0.55;
    let tail: AudioNode = node; if (cut < 19000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; tail = tail.connect(f); } tail = tail.connect(g); let p: PannerNode | null = null; if (o.at) { p = panner(c, o.near ?? 4, 1); p.positionX.value = o.at.x; p.positionY.value = o.at.y; p.positionZ.value = o.at.z; tail = tail.connect(p); } tail.connect(mix.out(o.bus ?? 'effects', outdoors));
    if (o.length) { g.gain.setValueAtTime(g.gain.value, when + dur - 0.04); g.gain.linearRampToValueAtTime(0, when + dur); } const entry = { name, node, loud }; this.#live.push(entry); node.onended = () => { const i = this.#live.indexOf(entry); if (i >= 0) this.#live.splice(i, 1); (p ?? g).disconnect(); }; node.start(when, start, dur);
  }
}
