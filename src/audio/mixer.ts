import { safeClamp, safeTimeConstant } from './polish/safe_param.ts';
import { echo, muffle, SPACES } from './rooms.ts';
import type { Space } from './rooms.ts';

export const BUSES = ['music', 'radio', 'effects', 'ambience', 'ui'] as const;
export type BusName = (typeof BUSES)[number];
/** Loudest value that can ever reach the speakers. */
export const CEILING = 0.89;
/** Input range of the limiter curve. Web Audio curves accept -1..1, so the signal is scaled down first. */
const RANGE = 6;
/** Straight up to 0.6, then bending towards the ceiling without reaching it. */
export const soft = (x: number): number => { const a = Math.abs(x), knee = 0.6; return Math.sign(x) * (a <= knee ? a : knee + (CEILING - knee) * Math.tanh((a - knee) / (CEILING - knee))); };
export const curve = (points = 8193): Float32Array<ArrayBuffer> => { const c = new Float32Array(points); for (let i = 0; i < points; i++) c[i] = soft(((i / (points - 1)) * 2 - 1) * RANGE); return c; };

export interface Bus { input: GainNode; duck: GainNode; /** Short dips under hits, on top of the slow ducking. */ dip: GainNode; level: GainNode }
/** A compressor that leaves everything below its threshold as it is. The gain that Web Audio always adds by itself is taken off again. */
function hold(ctx: BaseAudioContext, threshold: number, ratio: number, attack: number, release: number): { from: DynamicsCompressorNode; to: GainNode } {
  const from = ctx.createDynamicsCompressor(), to = ctx.createGain(); from.threshold.value = threshold; from.ratio.value = ratio; from.knee.value = 0; from.attack.value = attack; from.release.value = release;
  to.gain.value = 10 ** (0.6 * threshold * (1 - 1 / ratio) / 20); from.connect(to); return { from, to };
}
/** Buses -> volume -> master -> gentle compressor -> limiter -> soft ceiling. The limiter keeps sums below the bend of the ceiling, so that only the first instant of a hit ever touches it. */
export class Mixer {
  readonly ctx: BaseAudioContext; readonly bus: Record<BusName, Bus>; readonly master: GainNode; readonly meter: AnalyserNode; readonly #ducks = new Map<BusName, number>();
  /** Everything from outside goes through one filter for each bus. It is wide open under the sky and closes in a room, also for sounds that already play. */ readonly #outside: Record<'effects' | 'ambience', { tone: BiquadFilterNode; gain: GainNode }>; #shut = 0;
  /** Sounds in the room of the player, and the echo they get. Rooms that are not in use cost nothing: their input is silent. */ readonly #room: GainNode; readonly #spaces = new Map<Space, GainNode>(); readonly #echoes = new Map<Space, AudioBuffer>(); #space: Space | null = null; #wet = 0;
  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx; this.master = ctx.createGain(); this.meter = ctx.createAnalyser(); this.meter.fftSize = 4096;
    const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -16; glue.ratio.value = 3; glue.knee.value = 12; glue.attack.value = 0.008; glue.release.value = 0.2;
    // The browser adds make-up gain to its compressor. That and the level of the recordings are set here, so that walking sits near -24 dB and a chase near -18 dB.
    const scale = ctx.createGain(); scale.gain.value = 1.35 / RANGE; const top = ctx.createWaveShaper(); top.curve = curve(); top.oversample = 'none';
    const guard = hold(ctx, -8, 20, 0.001, 0.09); this.master.connect(glue).connect(guard.from); guard.to.connect(scale).connect(top); top.connect(ctx.destination); top.connect(this.meter);
    this.bus = Object.fromEntries(BUSES.map((n) => { const input = ctx.createGain(), duck = ctx.createGain(), dip = ctx.createGain(), level = ctx.createGain(); let head: AudioNode = input;
      // Many hits at once are held together here, so that they push neither the music nor the ceiling. Quiet sounds pass unchanged.
      if (n === 'effects' || n === 'ui') { const own = hold(ctx, -12, 5, 0.003, 0.12); input.connect(own.from); head = own.to; }
      head.connect(duck).connect(dip).connect(level).connect(this.master); return [n, { input, duck, dip, level }]; })) as Record<BusName, Bus>;
    const outside = (n: 'effects' | 'ambience'): { tone: BiquadFilterNode; gain: GainNode } => { const tone = ctx.createBiquadFilter(), gain = ctx.createGain(); tone.type = 'lowpass'; tone.Q.value = 0.4; tone.frequency.value = 20000; tone.connect(gain).connect(this.bus[n].input); return { tone, gain }; };
    this.#outside = { effects: outside('effects'), ambience: outside('ambience') }; this.#room = ctx.createGain(); this.#room.connect(this.bus.effects.input);
  }
  /** Three cameras face down their negative Z axis. Reject the whole frame
   * before writing any listener parameters if a transform is incomplete. */
  listen(cam: readonly number[]): void {
    for (let i = 4; i < 15; i++) if (!Number.isFinite(Math.fround(cam[i]))) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = cam[12]; l.positionY.value = cam[13]; l.positionZ.value = cam[14];
      l.forwardX.value = -cam[8]; l.forwardY.value = -cam[9]; l.forwardZ.value = -cam[10];
      l.upX.value = cam[4]; l.upY.value = cam[5]; l.upZ.value = cam[6];
    } else {
      l.setPosition(cam[12], cam[13], cam[14]);
      l.setOrientation(-cam[8], -cam[9], -cam[10], cam[4], cam[5], cam[6]);
    }
  }
  /** Where a sound goes in. outdoors: it comes from the street, or from another building. */
  out(bus: BusName, outdoors: boolean): AudioNode { return outdoors && (bus === 'effects' || bus === 'ambience') ? this.#outside[bus].tone : bus === 'effects' ? this.#room : this.bus[bus].input; }
  /** Closes the walls around the player, 0..1, within about half a second. */
  shelter(shut: number): void {
    shut = safeClamp(shut, 0, 1, this.#shut);
    if (shut === this.#shut || (shut > 0 && shut < 1 && Math.abs(shut - this.#shut) < 0.01)) return;
    this.#shut = shut;
    const { hz, gain } = muffle(shut), t = this.ctx.currentTime;
    for (const o of Object.values(this.#outside)) {
      o.tone.frequency.setTargetAtTime(hz, t, 0.16);
      o.gain.gain.setTargetAtTime(gain, t, 0.2);
    }
  }
  #echo(space: Space, l: Float32Array<ArrayBuffer>, r: Float32Array<ArrayBuffer>): AudioBuffer { const b = this.ctx.createBuffer(2, l.length, this.ctx.sampleRate); b.copyToChannel(l, 0); b.copyToChannel(r, 1); this.#echoes.set(space, b); return b; }
  /** Makes the echoes before a room needs them, with a pause after each channel, so that no frame has to wait at a door. */
  async prepare(rest: () => Promise<void> = () => new Promise((r) => { setTimeout(r, 12); })): Promise<void> { for (const k of Object.keys(SPACES) as Space[]) { if (this.#echoes.has(k)) continue; const l = echo(k, this.ctx.sampleRate, false); await rest(); const r = echo(k, this.ctx.sampleRate, true); await rest(); if (!this.#echoes.has(k)) this.#echo(k, l, r); } }
  /** Echo of the room, or null outdoors. wet: 0..1 */
  space(space: Space | null, wet: number): void {
    wet = space ? safeClamp(wet, 0, 1) : 0;
    if (space === this.#space && wet === this.#wet) return; const t = this.ctx.currentTime; if (this.#space !== null && this.#space !== space) this.#spaces.get(this.#space)!.gain.setTargetAtTime(0, t, 0.25); this.#space = space; this.#wet = wet; if (space === null) return;
    let send = this.#spaces.get(space); if (!send) { const conv = this.ctx.createConvolver(); conv.buffer = this.#echoes.get(space) ?? this.#echo(space, echo(space, this.ctx.sampleRate, false), echo(space, this.ctx.sampleRate, true)); send = this.ctx.createGain(); send.gain.value = 0; this.#room.connect(send).connect(conv).connect(this.bus.effects.input); this.#spaces.set(space, send); }
    send.gain.setTargetAtTime(wet, t, 0.2);
  }
  volume(name: BusName | 'master', v: number, initial = false): void {
    const g = (name === 'master' ? this.master : this.bus[name].level).gain;
    const level = safeClamp(v, 0, 1) ** 2, t = this.ctx.currentTime;
    // Nothing to fade from before the first source starts, even after a long decode.
    if (initial || t === 0) g.value = level;
    else g.setTargetAtTime(level, t, 0.03);
  }
  /** Music and street step back for a moment, so that a hit is heard without being louder. depth: 0..1 */
  hit(depth: number, holdS = 0.09): void {
    const t = this.ctx.currentTime, target = 1 - safeClamp(depth, 0, 1);
    const release = t + safeClamp(holdS, 0.001, 60, 0.09);
    for (const n of ['music', 'radio', 'ambience'] as const) {
      const g = this.bus[n].dip.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(target, t, 0.012);
      g.setTargetAtTime(1, release, 0.16);
    }
  }
  /** Lowers a bus while something more important is heard. */
  duck(name: BusName, to: number, seconds: number): void {
    to = safeClamp(to, 0, 1, 1);
    if (this.#ducks.get(name) === to) return;
    this.#ducks.set(name, to);
    this.bus[name].duck.gain.setTargetAtTime(to, this.ctx.currentTime, safeTimeConstant(seconds / 3));
  }
}
