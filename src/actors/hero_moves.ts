import type { RideFeel } from '../contracts/physics.ts';
import { supportLine } from './gait.ts';
import { SEATS, ankles, level, setHip } from './moves.ts';
import type { Bones, MoveSet, Seat } from './moves.ts';
import { forwardKinematics, qmul, reach, sample, setWorld, turnBone } from './pose.ts';
import type { PoseData, Rig } from './pose.ts';

/** What the player's body is asked to do beyond moving about. */
export type HeroMove = 'none' | 'jab' | 'cross' | 'kick' | 'tackle' | 'sweep' | 'bump' | 'vault';
export interface HeroAction {
  /** False as long as nobody decides about blows: then the F key only shows the old push with both hands. */ driven: boolean;
  move: HeroMove; /** seconds into the move, when it meets its target and when it is over */ t: number; hit: number; length: number; /** 0 while the blow stands still for a blink */ rate: number;
  /** 0..1 fists up between two blows */ guard: number;
  /** Vault: 0..1 of the way over, and where the hand goes, metres above and ahead of the feet. */ u: number; handY: number; handZ: number;
}
const REST: Readonly<HeroAction> = { driven: false, move: 'none', t: 0, hit: 0.1, length: 0.3, rate: 1, guard: 0, u: 0, handY: 0, handZ: 0 };
/** Written by src/gameplay/combat.ts once per tick and read by the picture. There is one player, so there is one of these. */
export const heroAction: HeroAction = { ...REST };
export const calmAction = (): void => { Object.assign(heroAction, REST); };

/** What the pose functions need to know about this frame. Everything is smoothed by the caller. */
export interface Beat {
  /** m/s */ speed: number; /** 0..1 in the current pair of steps */ phase: number; /** seconds of game time */ time: number;
  /** m/s^2 ahead and to the right */ ahead: number; side: number; /** rad/s, positive to the left */ turn: number;
  /** m/s, positive upwards */ rise: number; /** seconds off the ground */ airS: number; /** compression of the legs after a landing or crash, metres */ sink: number;
  /** direction of the view compared with the body, radians, positive to the left; and up */ look: number; lookUp: number;
  /** 0 rested, 1 out of breath */ tired: number; feel: Readonly<RideFeel> | null; /** steering of the ride, radians */ steer: number;
  /** 0..1 feet planted against the run */ skid: number; /** 0..1 sliding on the hip */ slide: number; /** 0..1 walking or standing with bent knees */ crouch: number;
}
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** How far the hips go down in a crouch, metres. The knees take it and the back leans over them. */
const CROUCH = 0.36;
export class HeroMoves {
  private readonly rig: Rig; private readonly set: MoveSet; private readonly b: Bones; private readonly p: PoseData; /** see ankles in moves.ts */ readonly up: number;
  private readonly walkZ: Float32Array; private readonly jogZ: Float32Array; private readonly sprintZ: Float32Array;
  private readonly fingers = new Int16Array(30);
  private readonly soles = [new Float32Array(4), new Float32Array(4)];
  constructor(set: MoveSet, bones: Bones, pose: PoseData) {
    this.rig = set.rig; this.set = set; this.b = bones; this.p = pose; this.up = ankles(set.rig);
    this.walkZ = supportLine(set.rig, set.clips.walk);
    this.jogZ = supportLine(set.rig, set.clips.jog);
    this.sprintZ = supportLine(set.rig, set.clips.sprint);
    let j = 0;
    for (const side of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      for (let i = 1; i <= 3; i++) this.fingers[j++] = set.rig.index.get(f + '_0' + i + '_' + side) ?? -1;
    }
  }

  /** Metres per pair of steps. The two crossfades occupy disjoint speed ranges. */
  private run(speed: number): number { return smooth(1.9, 3.6, speed); }
  private fast(speed: number): number { return smooth(4.9, 6.8, speed); }
  stride(speed: number): number {
    const s = this.set.stride;
    return s.walk + (s.jog - s.walk) * this.run(speed) + (s.sprint - s.jog) * this.fast(speed);
  }

  foot(k: Beat, still: number): void {
    const { rig, p } = this, { clips } = this.set, run = this.run(k.speed), fast = this.fast(k.speed);
    this.airTime = -1;
    // Mix the two distance-matched takes first. There must be only one blend with idle.
    if (still < 1) {
      sample(p, run === 1 ? clips.jog : clips.walk, k.phase);
      if (run > 0 && run < 1) sample(p, clips.jog, k.phase, run);
      if (fast > 0) sample(p, clips.sprint, k.phase, fast);
    }
    if (still > 0) sample(p, clips.idle, (k.time / clips.idle.length) % 1, still);
    forwardKinematics(rig, p);
    const active = heroAction.move === 'none' && heroAction.guard <= 0.02 && k.slide <= 0.02;
    if (active) this.targets(k, still, run, fast);
    this.swing(k, still, active);
    this.weight(k, still, active);
    if (k.skid > 0.0001) this.brace(smooth(0, 1, k.skid));
    if (k.slide > 0.02) this.slide(k, k.slide);
    this.head(k, 1 - k.slide * 0.5);
    this.breathe(k, still, active);
    this.act(k);
  }

  /** Capture the sole BEFORE adding hip yaw/drive. The pinned point is the ball,
   * not the ankle, so the heel can roll through toe-off without dragging the shoe. */
  private targets(k: Beat, still: number, run: number, fast: number): void {
    const { p, rig, b, keep } = this, stride = this.stride(k.speed);
    const go = (1 - still) * (1 - k.skid) * (1 - k.crouch);
    for (let i = 0; i < 2; i++) {
      const leg = i ? b.r : b.l, foot = leg.foot * 3, ball = leg.ball * 3, j = i * 3;
      const phase = (k.phase + i * 0.5) % 1;
      const height = p.wt[ball + 1]! - rig.bindT[ball + 1]!;
      const bearing = (1 - smooth(0.012, 0.065, height)) * go;
      const centre = this.walkZ[i]! * (1 - run) + this.jogZ[i]! * (run - fast) + this.sprintZ[i]! * fast;
      // Wrap the distance halfway through swing, never at a near-ground heel strike.
      const offset = phase > 0.75 ? phase - 1.25 : phase - 0.25;
      const error = centre - offset * stride - p.wt[ball + 2]!;
      // The heel folds first, the knee passes the support leg later. Neither
      // envelope overlaps the planted portion of the stride.
      const kick = smooth(0.40, 0.61, phase) * (1 - smooth(0.61, 0.81, phase));
      const drive = smooth(0.66, 0.85, phase) * (1 - smooth(0.85, 1, phase));
      const lift = go * (0.25 * run + 0.75 * fast) * (1 - 0.24 * k.tired);
      keep[j] = p.wt[foot]!;
      keep[j + 1] = p.wt[foot + 1]! - Math.min(0, height) * bearing + (0.11 * kick + 0.065 * drive) * lift;
      keep[j + 2] = p.wt[foot + 2]! + clamp(error, -0.065, 0.065) * bearing + 0.045 * drive * lift;
      for (let n = 0; n < 4; n++) this.soles[i]![n] = p.wr[leg.foot * 4 + n]!;
    }
  }

  // ---- blows, tackles, bumps and vaults

  private shown = 0; private before = 0; private last: HeroMove = 'none';
  /** The rules count in ticks. The picture runs on between two of them and never leaves them by more than one. */
  private clock(k: Beat): number {
    const a = heroAction, dt = clamp(k.time - this.before, 0, 0.05); this.before = k.time; if (a.move !== this.last || a.t < this.shown - 0.05) { this.last = a.move; this.shown = a.t; } else this.shown = clamp(this.shown + dt * a.rate, a.t - 0.02, a.t + 1 / 60); return this.shown;
  }
  /** Lays the current move over the legs of the walk. */
  private act(k: Beat): void {
    const a = heroAction, t = this.clock(k); if (a.guard > 0.02 && a.move !== 'kick' && a.move !== 'tackle') this.guard(a.guard * (1 - 0.8 * smooth(4, 6.5, k.speed)) * (1 - k.slide)); if (a.move === 'none' || a.move === 'vault') return;
    const w = clamp(t / a.hit, 0, 1), f = clamp((t - a.hit) / Math.max(0.01, a.length - a.hit), 0, 1);
    if (a.move === 'jab') this.hook(w, f); else if (a.move === 'cross') this.straight(w, f); else if (a.move === 'kick') this.kick(w, f); else if (a.move === 'tackle') this.charge(w, f, k.time); else if (a.move === 'sweep') this.sweep(smooth(0, 0.12, t)); else this.bump(clamp(t / a.length, 0, 1));
  }
  /** Height of the shoulders. */ private get high(): number { return this.p.wt[this.b.l.upperarm * 3 + 1]!; }
  /** Closes the fingers of a hand. */
  private fist(side: 'l' | 'r', a: number): void {
    const { rig, p } = this, q = this.curl, from = side === 'l' ? 0 : 15;
    for (let i = 0; i < 15; i++) {
      const bone = this.fingers[from + i]!;
      if (bone < 0) continue;
      const much = i % 3 === 0 ? 1.2 : i % 3 === 1 ? 1.5 : 1;
      const g = (i >= 12 ? 0.45 : 1) * much * a;
      q[0] = Math.sin(g / 2); q[3] = Math.cos(g / 2);
      qmul(p.r, bone * 4, p.r, bone * 4, q, 0);
    }
    const h = this.b[side].hand; forwardKinematics(rig, p, h, rig.end[h]!);
  }
  private readonly curl = new Float32Array(4);
  /** Sinks and turns the hips while the feet stay where the walk has put them. */
  private crouch(down: number, ahead: number, turn = 0, tilt = 0, roll = 0): void {
    const { rig, p, b } = this, at = this.keep; [b.l, b.r].forEach((s, i) => { for (let j = 0; j < 3; j++) at[i * 3 + j] = p.wt[s.foot * 3 + j]!; }); const h = b.hip * 3; setHip(rig, p, p.wt[h]!, p.wt[h + 1]! - down, p.wt[h + 2]! + ahead); turnBone(rig, p, b.hip, 0, 1, 0, turn); turnBone(rig, p, b.hip, 1, 0, 0, tilt); turnBone(rig, p, b.hip, 0, 0, 1, roll); [b.l, b.r].forEach((s, i) => { reach(rig, p, s.thigh, s.calf, s.foot, at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!, i ? -0.18 : 0.18, 0.1, 1); });
  }
  /** Both fists in front of the chin, ready for the next one. */
  private guard(a: number): void {
    if (a < 0.02) return; const { rig, p, b } = this; this.crouch(0.045 * a, 0); turnBone(rig, p, b.spine[1], 0, 1, 0, -0.22 * a); turnBone(rig, p, b.neck, 0, 1, 0, 0.2 * a); const y = this.high;
    reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, 0.13, y + 0.05, 0.37, 0.8, -0.9, 0, a); reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, -0.12, y + 0.02, 0.27, -0.8, -0.9, 0, a); this.fist('l', a); this.fist('r', a);
  }
  /** Left hook: the fist comes round in an arc and the whole trunk goes with it. */
  private hook(w: number, f: number): void {
    const { rig, p, b } = this, on = smooth(0, 0.35, w) * (1 - smooth(0.4, 1, f)), load = smooth(0, 0.5, w) * (1 - smooth(0.5, 1, w)), go = smooth(0.5, 1, w), over = smooth(0, 0.4, f); this.crouch(0.05 * on, 0.05 * go * on, (0.18 * load - 0.22 * go) * on);
    turnBone(rig, p, b.spine[1], 0, 1, 0, (0.45 * load - 0.62 * go - 0.12 * over) * on); turnBone(rig, p, b.spine[0], 1, 0, 0, 0.14 * go * on); turnBone(rig, p, b.neck, 0, 1, 0, (0.55 * go - 0.35 * load) * on);
    const y = this.high, turn = 1.35 - 1.42 * go - 0.35 * over, far = 0.38 + 0.22 * go; reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, Math.sin(turn) * far, y + 0.02 + 0.05 * go, Math.cos(turn) * far + 0.04, 1, 0.12, -0.25, on); reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, -0.11, y + 0.04, 0.25, -0.8, -0.9, 0, on); this.fist('l', on); this.fist('r', on);
  }
  /** Right straight: out of the back hip through the shoulder. */
  private straight(w: number, f: number): void {
    const { rig, p, b } = this, on = smooth(0, 0.3, w) * (1 - smooth(0.45, 1, f)), load = smooth(0, 0.45, w) * (1 - smooth(0.45, 1, w)), go = smooth(0.45, 1, w) * (1 - 0.7 * smooth(0.25, 0.9, f)); this.crouch(0.06 * on, 0.1 * go * on, (-0.2 * load + 0.34 * go) * on);
    turnBone(rig, p, b.spine[1], 0, 1, 0, (-0.4 * load + 0.6 * go) * on); turnBone(rig, p, b.spine[0], 1, 0, 0, 0.24 * go * on); turnBone(rig, p, b.neck, 0, 1, 0, (0.35 * load - 0.7 * go) * on);
    const y = this.high; reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, -0.17 + 0.18 * go, y - 0.02 + 0.06 * go, 0.1 + 0.68 * go, -0.7, -0.5, -0.3, on); reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, 0.12, y + 0.05, 0.27, 0.8, -0.9, 0, on); this.fist('l', on); this.fist('r', on);
  }
  /** Spinning back kick: one full turn on the left foot, the right heel meets the target half way round. */
  private kick(w: number, f: number): void {
    const { rig, p, b } = this, on = smooth(0, 0.3, w) * (1 - smooth(0.6, 1, f)), half = w < 1 ? 0.5 * w * w * (2 - w) : 0.5 + 0.5 * f * (2 - f), turn = -Math.PI * 2 * half, out = smooth(0.55, 1, w) * (1 - smooth(0.12, 0.6, f)), y = this.rig.bindT[b.hip * 3 + 1]!, h = b.hip * 3;
    setHip(rig, p, p.wt[h]! * (1 - on), p.wt[h + 1]! + (y - 0.05 + 0.04 * out - p.wt[h + 1]!) * on, p.wt[h + 2]! * (1 - on) + 0.02 * on); turnBone(rig, p, b.hip, 0, 1, 0, turn); turnBone(rig, p, b.spine[0], 1, 0, 0, -0.5 * out); turnBone(rig, p, b.neck, 1, 0, 0, 0.3 * out);
    const s = Math.sin(turn), c = Math.cos(turn), swing = -(half - 0.5) * 2.4, far = 0.22 + 0.76 * out;
    // In the turn the free knee is drawn up; at the target the leg is straight and as high as the ribs.
    reach(rig, p, b.r.thigh, b.r.calf, b.r.foot, Math.sin(swing) * far * (0.4 + 0.6 * out), y * 0.42 + (y * 0.80) * out, Math.cos(swing) * far * out + c * 0.12 * (1 - out), s * 0.9, 0.35, c * 0.9, on); if (on > 0.3) level(rig, p, b.r.foot, (1 - out) * on * 0.5, 0.5);
    reach(rig, p, b.l.thigh, b.l.calf, b.l.foot, 0.03, this.up + 0.09 + 0.03 * Math.sin(half * Math.PI * 2) ** 2, 0.02, s, 0.1, c, on);
    const top = this.high; for (const [q, x] of [[b.l, 1], [b.r, -1]] as const) { const ax = x * (0.19 + 0.16 * out), az = 0.27 - 0.1 * out; reach(rig, p, q.upperarm, q.lowerarm, q.hand, c * ax + s * az, top - 0.08 - 0.1 * out, -s * ax + c * az, c * x * 0.9, -0.7, -s * x * 0.9, on * 0.92); } this.fist('l', on); this.fist('r', on);
  }
  /** Shoulder first, the head behind it, while the legs run on. */
  private charge(w: number, f: number, time: number): void {
    const { rig, p, b } = this, on = smooth(0, 0.8, w) * (1 - smooth(0.55, 1, f)), rough = 0.02 * Math.sin(time * 41) * on; this.crouch(0.1 * on, 0.06 * on); turnBone(rig, p, b.spine[0], 1, 0, 0, 0.42 * on); turnBone(rig, p, b.spine[1], 0, 1, 0, (0.75 + rough) * on); turnBone(rig, p, b.spine[2], 1, 0, 0, 0.16 * on); turnBone(rig, p, b.neck, 0, 1, 0, -0.55 * on); turnBone(rig, p, b.neck, 1, 0, 0, -0.2 * on);
    const y = this.high, z = p.wt[b.spine[2] * 3 + 2]!; reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, 0.1, y - 0.2, z + 0.2, -0.5, -0.6, 0.9, on); reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, 0.42, y - 0.36, z - 0.26, 0.8, 0.1, -0.8, on * 0.9); this.fist('r', on); this.fist('l', on);
  }
  /** At the end of a slide tackle the front leg goes up into the shins. */
  private sweep(a: number): void { const { rig, p, b } = this; reach(rig, p, b.l.thigh, b.l.calf, b.l.foot, 0.02, 0.24 + this.up, 0.86, 0.1, 1, 0.3, a * 0.9); level(rig, p, b.l.foot, a, -1.1); turnBone(rig, p, b.spine[1], 0, 1, 0, -0.25 * a); }
  /** Thrown back by a wall: the hands come up too late, the head goes back, then small steps until the feet are under the body again. */
  private bump(u: number): void {
    const { rig, p, b } = this, on = smooth(0, 0.08, u) * (1 - smooth(0.55, 1, u)), jerk = smooth(0, 0.1, u) * (1 - smooth(0.12, 0.45, u)), reel = Math.sin(u * Math.PI * 3.2) * on; this.crouch(0.05 * on + 0.05 * jerk, -0.13 * jerk, 0, -0.16 * jerk, 0.09 * reel); reach(rig, p, b.r.thigh, b.r.calf, b.r.foot, -0.16, 0.09 + this.up, -0.42, -0.3, 0.1, 1, jerk); level(rig, p, b.r.foot, jerk, 0.35); turnBone(rig, p, b.spine[0], 1, 0, 0, -0.32 * jerk + 0.16 * on); turnBone(rig, p, b.neck, 1, 0, 0, -0.45 * jerk + 0.2 * on); turnBone(rig, p, b.neck, 0, 0, 1, 0.18 * reel);
    const y = this.high; for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) reach(rig, p, s.upperarm, s.lowerarm, s.hand, x * (0.24 + 0.2 * (1 - jerk)), y + 0.02 + 0.16 * jerk - 0.18 * (1 - jerk), 0.34 - 0.08 * jerk, x, -0.7, -0.4, on * 0.9);
  }
  /** One hand on the wall, hips over it, both legs past it on the free side. */
  private vault(): void {
    const { rig, p, b } = this, { u, handY, handZ } = heroAction, on = smooth(0, 0.22, u) * (1 - smooth(0.8, 1, u)), over = smooth(0.15, 0.5, u) * (1 - smooth(0.75, 1, u)), h = b.hip * 3, y = this.rig.bindT[h + 1]!; setHip(rig, p, p.wt[h]! + 0.1 * over, p.wt[h + 1]! + (y * (0.72 - 0.2 * over) - p.wt[h + 1]!) * on, p.wt[h + 2]! - 0.04 * on); turnBone(rig, p, b.hip, 0, 0, 1, 0.78 * over); turnBone(rig, p, b.hip, 1, 0, 0, 0.26 * on); turnBone(rig, p, b.spine[1], 1, 0, 0, 0.24 * on); turnBone(rig, p, b.neck, 0, 0, 1, -0.55 * over); turnBone(rig, p, b.neck, 1, 0, 0, -0.3 * on);
    for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) { reach(rig, p, s.thigh, s.calf, s.foot, 0.36 * over + x * 0.09, this.up + 0.2 + (x > 0 ? 0.14 : 0.04) * over, (x > 0 ? 0.34 : 0.12) + 0.18 * smooth(0.4, 0.8, u), x * 0.2 + 0.3 * over, 0.7, 1, on); level(rig, p, s.foot, on, 0.35); }
    // The hand stays on the spot where it was put down until the body has gone past it.
    const hold = on * smooth(0.7, 0.45, handZ) * smooth(-0.62, -0.38, handZ), top = this.high; reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, -0.24, handY + 0.03, handZ, -0.9, 0.1, -0.5, hold); reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, 0.46, top + 0.08, 0.12, 1, -0.4, -0.5, on * 0.85);
  }
  /** Swing a segment toward a model-space direction, retaining its captured twist.
   * Blending the arc also blends the elbow plane at the start of a skid. */
  private aim(bone: number, end: number, x: number, y: number, z: number, weight: number): void {
    const { rig, p } = this, a = bone * 3, e = end * 3, w = p.wt;
    const ax = w[e]! - w[a]!, ay = w[e + 1]! - w[a + 1]!, az = w[e + 2]! - w[a + 2]!;
    const nx = ay * z - az * y, ny = az * x - ax * z, nz = ax * y - ay * x;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz), angle = Math.atan2(len, ax * x + ay * y + az * z);
    if (len > 1e-6) turnBone(rig, p, bone, nx / len, ny / len, nz / len, angle * weight);
  }

  /** Arms and shoulders work against the legs, harder the faster it goes. Phase 0 has the left foot in front. */
  private swing(k: Beat, still: number, active: boolean): void {
    const { rig, p, b } = this, go = (1 - still) * (1 - k.skid) * (1 - k.slide);
    const fast = smooth(4.2, 7, k.speed) * go, run = this.run(k.speed) * go;
    if (active ? go < 0.001 : fast < 0.01) return;
    const c = Math.cos(k.phase * Math.PI * 2);
    const yaw = active ? 0.036 * go + 0.041 * run + 0.055 * fast : 0.09 * fast;
    const counter = active ? yaw + 0.045 * run + 0.085 * fast : 0.20 * fast;
    turnBone(rig, p, b.hip, 0, 1, 0, -c * yaw);
    turnBone(rig, p, b.spine[1], 0, 1, 0, c * counter);
    turnBone(rig, p, b.neck, 0, 1, 0, -c * (counter - yaw));
    for (let i = 0; i < 2; i++) {
      const arm = i ? b.r : b.l, x = i ? -1 : 1;
      if (!active) { turnBone(rig, p, arm.upperarm, 1, 0, 0, x * c * 0.34 * fast); continue; }
      if (run === 0) continue;
      // At the back of the stroke the elbow opens. On the return, the
      // forearm folds in and the fist passes just inside the shoulder.
      const stroke = -x * Math.cos((k.phase - 0.045) * Math.PI * 2);
      const arc = -0.34 + 0.85 * stroke, forearm = arc + Math.PI / 2 + 0.13 * stroke;
      const pump = 0.32 * run + 0.68 * fast;
      this.aim(arm.upperarm, arm.lowerarm, x * 0.28, -Math.cos(arc), Math.sin(arc), pump);
      this.aim(arm.lowerarm, arm.hand, -x * (0.10 + 0.21 * stroke), -Math.cos(forearm), Math.sin(forearm), pump);
      this.fist(i ? 'r' : 'l', (0.12 * run + 0.34 * fast) * (1 - 0.10 * x * c));
    }
  }

  /** The heel catches ahead of the hips. Keep the lead leg within reach as the chest rocks back. */
  private brace(a: number): void {
    const { rig, p, b } = this, h = b.hip * 3, y = rig.bindT[h + 1]!;
    setHip(rig, p, p.wt[h]! * (1 - a), p.wt[h + 1]! * (1 - a) + (y - 0.20) * a, p.wt[h + 2]! * (1 - a) - 0.14 * a);
    turnBone(rig, p, b.hip, 0, 1, 0, -0.32 * a);
    turnBone(rig, p, b.hip, 1, 0, 0, -0.30 * a);
    turnBone(rig, p, b.spine[1], 1, 0, 0, -0.08 * a);
    turnBone(rig, p, b.neck, 1, 0, 0, 0.22 * a);
    turnBone(rig, p, b.neck, 0, 1, 0, 0.28 * a);
    for (let i = 0; i < 2; i++) {
      const s = i ? b.r : b.l, x = i ? -1 : 1;
      reach(rig, p, s.thigh, s.calf, s.foot, x * 0.16, rig.bindT[s.foot * 3 + 1]! + (i ? 0 : 0.01), i ? 0.04 : 0.40, x * 0.3, 0.2, 1, a);
      level(rig, p, s.foot, a, i ? 0 : -0.14);
      this.aim(s.upperarm, s.lowerarm, x * 0.68, -0.70, i ? 0.50 : 0.12, a);
      this.aim(s.lowerarm, s.hand, x * 0.32, i ? 0.17 : -0.12, 1, a);
    }
  }
  /** Down on one hip, the left leg out in front, the right one folded, a hand on the ground behind. */
  private slide(k: Beat, a: number): void {
    const { rig, p, b } = this, h = b.hip * 3, y = rig.bindT[h + 1]!, rough = 0.008 * Math.sin(k.time * 47);
    setHip(rig, p, p.wt[h]! * (1 - a), p.wt[h + 1]! * (1 - a) + (0.27 + rough) * a, p.wt[h + 2]! * (1 - a) - 0.12 * a); turnBone(rig, p, b.hip, 1, 0, 0, -0.62 * a); turnBone(rig, p, b.hip, 0, 0, 1, 0.20 * a); turnBone(rig, p, b.spine[1], 1, 0, 0, 0.22 * a); turnBone(rig, p, b.neck, 1, 0, 0, 0.32 * a);
    reach(rig, p, b.l.thigh, b.l.calf, b.l.foot, 0.10, 0.13 + this.up, 0.74, 0.1, 1, 0.3, a); level(rig, p, b.l.foot, a, -0.75); reach(rig, p, b.r.thigh, b.r.calf, b.r.foot, -0.16, 0.10 + this.up, 0.30, -0.5, 1, 0.5, a); level(rig, p, b.r.foot, a, -0.2);
    reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, -0.36, 0.08, -0.46, -0.6, 0.4, -1, a * 0.95); reach(rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, 0.38, y * 0.72, 0.30, 1, -0.3, -0.4, a * 0.85);
  }
  /** Leaning into bends, leaning back to stop, and knees that take the load. */
  private weight(k: Beat, still: number, active: boolean): void {
    const { rig, p, b, keep } = this, h = b.hip * 3, y = p.wt[h + 1]!;
    const brake = clamp(-k.ahead / 30, 0, 1) * smooth(0.4, 3, k.speed);
    const drive = smooth(5, 7, k.speed) * (1 - k.skid);
    const fwd = clamp(k.ahead * 0.013, -0.24, 0.24) + drive * (active ? 0.085 : 0.05);
    // Both inputs are filtered in Hero.frame. Positive lateral acceleration points right.
    const lateral = k.turn * k.speed - (active ? clamp(k.side, -12, 12) * 0.18 : 0);
    const roll = clamp(Math.atan(lateral / 9.81) * 0.72, -0.46, 0.46);
    const sink = clamp(k.sink + brake * 0.055 + Math.abs(roll) * 0.05 + k.crouch * CROUCH, active ? -0.018 : 0, 0.42);
    // Authored attacks own their feet after the shoulder wind-up.
    if (!active) for (let i = 0; i < 2; i++) {
      const foot = (i ? b.r : b.l).foot * 3;
      for (let j = 0; j < 3; j++) keep[i * 3 + j] = p.wt[foot + j]!;
    }
    const shift = active ? 0.55 : 1;
    setHip(rig, p, p.wt[h]! + Math.sin(roll) * y, y * Math.cos(roll) - sink, p.wt[h + 2]! + Math.sin(fwd) * y * shift - brake * 0.06);
    turnBone(rig, p, b.hip, 0, 0, 1, -roll * 0.8);
    turnBone(rig, p, b.hip, 1, 0, 0, fwd * 0.7 + sink * 0.5 - (active ? brake * (1 - k.skid) * 0.21 : 0));
    turnBone(rig, p, b.spine[1], 1, 0, 0, fwd * 0.4 + sink * 0.9);
    turnBone(rig, p, b.spine[2], 0, 1, 0, clamp(k.turn * 0.05, -0.22, 0.22));
    turnBone(rig, p, b.neck, 0, 0, 1, roll * 0.55);
    turnBone(rig, p, b.neck, 1, 0, 0, -sink * 1.1 - fwd * 0.6);
    if (active) turnBone(rig, p, b.neck, 0, 1, 0, clamp(k.turn * 0.075, -0.24, 0.24));
    for (let i = 0; i < 2; i++) {
      const s = i ? b.r : b.l, x = i ? -1 : 1, j = i * 3;
      if (active || still > 0.02 || sink > 0.01 || Math.abs(roll) > 0.02) {
        reach(rig, p, s.thigh, s.calf, s.foot, keep[j]!, keep[j + 1]!, keep[j + 2]!, x * 0.12, 0.1, 1);
        if (active) setWorld(rig, p, s.foot, this.soles[i]!);
      }
      const balance = active ? brake * 0.35 + clamp(k.sink, 0, 0.25) * 1.9 : brake > 0.05 ? brake * 0.35 : 0;
      turnBone(rig, p, s.upperarm, 0, 0, 1, x * balance);
    }
  }
  private readonly keep = new Float64Array(6);
  head(k: Beat, weight: number): void { const { rig, p, b } = this, y = clamp(k.look, -1.15, 1.15) * weight, u = clamp(k.lookUp, -0.5, 0.45) * weight; turnBone(rig, p, b.spine[2], 0, 1, 0, y * 0.16); turnBone(rig, p, b.neck, 0, 1, 0, y * 0.34); turnBone(rig, p, b.head, 0, 1, 0, y * 0.38); turnBone(rig, p, b.head, 1, 0, 0, -u * 0.7); }
  private breathAt = -1; private breathPhase = 0;
  breathe(k: Beat, still: number, onFoot = false): void {
    const { rig, p, b } = this, a = (0.010 + k.tired * 0.034) * (0.4 + still * 0.6);
    const rate = (1.5 + k.tired * 3.2) * Math.PI * 0.55;
    // Integrate frequency. Multiplying elapsed game time by changing fatigue
    // makes breathing flicker after a few minutes of play.
    if (onFoot) {
      const dt = k.time - this.breathAt;
      this.breathPhase = (this.breathPhase + clamp(dt, 0, 0.1) * rate) % (Math.PI * 2);
      this.breathAt = k.time;
    }
    const s = Math.sin(onFoot ? this.breathPhase : k.time * rate);
    turnBone(rig, p, b.spine[2], 1, 0, 0, -a * s);
    turnBone(rig, p, b.neck, 1, 0, 0, a * s * 0.9);
    turnBone(rig, p, b.l.clavicle, 0, 0, 1, a * s * 1.1);
    turnBone(rig, p, b.r.clavicle, 0, 0, 1, -a * s * 1.1);
    const slouch = onFoot ? smooth(0.1, 0.9, still) : still > 0.5 ? 1 : 0;
    if (k.tired > 0.3) turnBone(rig, p, b.spine[1], 1, 0, 0, (k.tired - 0.3) * 0.35 * still * slouch);
  }

  private airTime = -1; private lead = 1;
  /** Distance phase keeps advancing in flight. Pick a lead leg once per jump. */
  air(k: Beat): void {
    const { rig, p, b } = this, free = heroAction.move === 'none';
    const side = k.phase < 0.5 ? 1 : -1;
    if (this.airTime < 0 || k.airS < this.airTime) this.lead = side;
    this.airTime = k.airS;
    const lead = free ? this.lead : side;
    sample(p, this.set.clips.jog, lead === 1 ? 0.12 : 0.62);
    forwardKinematics(rig, p);
    const up = clamp(k.rise / 6, -1, 1), fall = Math.max(0, -up), y = rig.bindT[b.hip * 3 + 1]!;
    const lift = free ? Math.max(0, up) : 0;
    const tuck = free ? (0.28 + 0.05 * lift) * (1 - smooth(0, 1, fall)) + 0.012 : 0.30 * (1 - fall) + 0.05;
    setHip(rig, p, 0, y + lift * 0.045, 0.02);
    turnBone(rig, p, b.spine[0], 1, 0, 0, 0.14 + 0.1 * fall - lift * 0.1);
    for (let i = 0; i < 2; i++) {
      const s = i ? b.r : b.l, x = i ? -1 : 1, front = x === lead ? 1 : -1;
      reach(rig, p, s.thigh, s.calf, s.foot, x * 0.10, 0.10 + this.up + tuck * (front > 0 ? 1.15 : 0.7), front * 0.26 * (1 - fall * 0.6), x * 0.15, 0.25, 1);
      level(rig, p, s.foot, 1, (front > 0 ? -0.1 : 0.55) * (free ? 1 - fall : 1));
      const flap = 0.10 * Math.sin(k.time * 9 + x) * fall;
      const spread = free ? 0.54 - 0.16 * lift + 0.065 * fall : 0.42 + 0.12 * fall;
      reach(rig, p, s.upperarm, s.lowerarm, s.hand, x * spread, y + 0.28 + 0.22 * Math.abs(up) + flap + lift * 0.10, -front * 0.22, x, -0.5, -0.6, 0.85);
    }
    if (heroAction.move === 'vault') this.vault(); else if (heroAction.move !== 'none' && heroAction.move !== 'sweep') this.act(k);
    this.head(k, 0.7);
  }
  /** Skating: one long push after the other, body low; both blades across the way to stop. */
  skate(k: Beat): void {
    const { rig, p, b } = this, { clips } = this.set, f = k.feel!, h = b.hip * 3, y = this.rig.bindT[h + 1]!, side = k.phase < 0.5 ? 1 : -1, u = (k.phase * 2) % 1, stroke = f.strideHz > 0 ? Math.sin(Math.min(1, u * 1.15) * Math.PI) : 0, low = 0.13 + 0.05 * smooth(3, 10, k.speed) + k.sink, stop = f.state === 'slide' ? 1 : 0;
    sample(p, clips.idle, (k.time / clips.idle.length) % 1); forwardKinematics(rig, p); setHip(rig, p, -side * 0.09 * stroke + Math.sin(f.lean) * y * 0.9, (y - low) * Math.cos(f.lean), -0.10); turnBone(rig, p, b.hip, 0, 0, 1, -f.lean * 0.9); turnBone(rig, p, b.hip, 0, 1, 0, side * 0.16 * stroke); for (const s of b.spine) turnBone(rig, p, s, 1, 0, 0, (0.18 + 0.10 * smooth(3, 10, k.speed)) * (1 - stop * 0.8)); turnBone(rig, p, b.neck, 1, 0, 0, -0.42 * (1 - stop * 0.7)); turnBone(rig, p, b.neck, 0, 0, 1, f.lean * 0.7);
    for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) { const push = x === side ? stroke : 0, a = 0.095 + this.up, out = x * (0.11 + 0.50 * push + stop * 0.08) + Math.sin(f.lean) * 0.04; reach(rig, p, s.thigh, s.calf, s.foot, out, a + 0.05 * push * push, -0.30 * push + (stop ? x * 0.18 : 0.05), x * 0.3, 0.1, 1); level(rig, p, s.foot); turnBone(rig, p, s.foot, 0, 1, 0, x * 0.75 * push); turnBone(rig, p, s.foot, 0, 0, 1, -f.lean * 0.8 - x * 0.35 * push);
      const swing = f.strideHz > 0 ? Math.sin((k.phase * 2 + (x > 0 ? 0.5 : 0)) * Math.PI) : 0; reach(rig, p, s.upperarm, s.lowerarm, s.hand, x * (0.34 + 0.22 * Math.max(0, -swing) + stop * 0.25), y + 0.10 + 0.10 * Math.abs(swing) + stop * 0.12, 0.10 + 0.34 * swing, x, -0.6, -0.5, 0.9); }
    this.head(k, 0.8); this.breathe(k, 0.4);
  }
  /** Office chair: seated, the heels pull the ground past, feet up when it flies. */
  chair(k: Beat): void {
    const { rig, p, b } = this, f = k.feel, u = f?.stride ?? 0, push = f && f.strideHz > 0 ? (u < 0.45 ? Math.sin((u / 0.45) * Math.PI) : 0) : 0, reachOut = f && f.strideHz > 0 ? Math.cos(u * Math.PI * 2) : 0, fast = smooth(6, 12, k.speed), air = f?.state === 'air' ? 1 : 0; this.sit(k, 'chair'); turnBone(rig, p, b.spine[0], 1, 0, 0, 0.10 * push + fast * 0.42 - (f?.tip ?? 0) * 0.3); turnBone(rig, p, b.neck, 1, 0, 0, -fast * 0.4);
    for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) { const lift = Math.max(fast * 0.15, air * 0.22); reach(rig, p, s.thigh, s.calf, s.foot, x * (0.14 + fast * 0.10), 0.088 + this.up + lift + 0.03 * Math.max(0, -reachOut) * (1 - push), 0.40 + 0.20 * reachOut * (1 - fast) + fast * 0.24, x * 0.3, 0.4, 1); level(rig, p, s.foot, 1, -0.25 - fast * 0.4); }
    this.head(k, 0.8);
  }
  /** Any seat. The body stays upright while the ride leans, sways against pushes and drops on its legs after a landing. */
  sit(k: Beat, name: keyof typeof SEATS): void {
    const { rig, p, b } = this, { clips } = this.set, s: Seat = SEATS[name], base = name === 'stand' ? clips.stand : clips[name === 'straddle' ? 'straddle' : name === 'ride' ? 'ride' : name === 'chair' ? 'chair' : 'drive']; sample(p, base, (k.time / base.length) % 1); forwardKinematics(rig, p); const f = k.feel, rock = clamp(k.side * 0.012, -0.14, 0.14), nod = clamp(-k.ahead * 0.011, -0.12, 0.16), lean = f?.lean ?? 0, counter = name === 'drive' ? 0 : -lean * 0.42;
    if (name !== 'drive' && name !== 'chair') { const up = f?.state === 'air' ? 0.07 : 0, h = b.hip * 3; const feet = this.keep; [b.l, b.r].forEach((q, i) => { for (let j = 0; j < 3; j++) feet[i * 3 + j] = p.wt[q.foot * 3 + j]!; }); setHip(rig, p, p.wt[h]! + counter * 0.12, p.wt[h + 1]! + up - Math.min(0.12, k.sink * 0.6), p.wt[h + 2]! - (f?.wheelie ?? 0) * 0.15); [b.l, b.r].forEach((q, i) => { reach(rig, p, q.thigh, q.calf, q.foot, feet[i * 3]!, feet[i * 3 + 1]!, feet[i * 3 + 2]!, i ? -s.knees : s.knees, 0.2, 1); }); }
    const hands = this.hands; [b.l, b.r].forEach((q, i) => { for (let j = 0; j < 3; j++) hands[i * 3 + j] = p.wt[q.hand * 3 + j]!; });
    turnBone(rig, p, b.spine[0], 0, 0, 1, rock * 0.6 - counter * 0.8); turnBone(rig, p, b.spine[1], 1, 0, 0, nod + (f?.wheelie ?? 0) * 0.3 + k.sink * 0.8); turnBone(rig, p, b.neck, 0, 0, 1, (rock * 0.6 - counter) * -0.4 + lean * 0.5); turnBone(rig, p, b.neck, 1, 0, 0, -nod * 0.8 - k.sink * 0.7);
    // Hands stay on the bar or wheel and follow it around.
    if (name !== 'chair') { const c = Math.cos(k.steer), sn = Math.sin(k.steer); [b.l, b.r].forEach((q, i) => { let x = hands[i * 3]!, y = hands[i * 3 + 1]!, z = hands[i * 3 + 2]!; if (name === 'drive') { const a = clamp(k.steer * 3.2, -1.7, 1.7), cx = 0, cy = s.hands[1] - 0.02, dx = x - cx, dy = y - cy; x = cx + dx * Math.cos(a) + dy * Math.sin(a) * 0.9; y = cy + dy * Math.cos(a) - dx * Math.sin(a) * 0.9; } else if (name !== 'straddle') { const pz = z - 0.10, dx = x, dz = z - pz; x = dx * c + dz * sn; z = pz + dz * c - dx * sn; } reach(rig, p, q.upperarm, q.lowerarm, q.hand, x, y, z, i ? -0.7 : 0.7, -0.7, -0.35); }); }
    this.breathe(k, 0.6);
  }
  private readonly hands = new Float64Array(6);
  /** Scooter and kick scooter: a foot comes down when it stands still. The body is placed 5.5 cm above the road on a kick scooter and 1.5 cm on a scooter; the sole lies 8.8 cm under the ankle. */
  bike(k: Beat, standing: boolean, stopped: number): void {
    const { rig, p, b } = this; this.sit(k, standing ? 'stand' : 'ride'); const f = k.feel; if (stopped > 0.01 && f?.state !== 'air') { reach(rig, p, b.l.thigh, b.l.calf, b.l.foot, standing ? 0.24 : 0.36, (standing ? 0.033 : 0.073) + this.up, standing ? 0 : 0.10, 0.5, 0.2, 0.8, stopped); level(rig, p, b.l.foot, stopped); }
    if (standing && f && f.strideHz > 0) { const u = Math.sin(f.stride * Math.PI * 2); reach(rig, p, b.r.thigh, b.r.calf, b.r.foot, -0.17, 0.10 + this.up + 0.12 * Math.max(0, -u), 0.30 * -u, -0.2, 0, 1); } this.head(k, 0.9);
  }
  /** On an animal: the hips follow its back, the chest stays calm, the body goes flat at speed. */
  mount(k: Beat): void {
    const { rig, p, b } = this, f = k.feel, wave = f && f.strideHz > 0 ? Math.sin(f.stride * Math.PI * 2) : 0, fast = smooth(6, 16, k.speed); this.sit(k, 'straddle'); turnBone(rig, p, b.spine[0], 1, 0, 0, fast * 0.42 - wave * 0.10 * (0.4 + fast)); turnBone(rig, p, b.spine[2], 1, 0, 0, wave * 0.07); turnBone(rig, p, b.neck, 1, 0, 0, -fast * 0.40 + wave * 0.05); this.head(k, 0.8);
  }
  /** Lying, or tumbling while still moving. */
  down(u: number, tucked = 0): void { sample(this.p, this.set.clips.fall, u); if (tucked > 0.01) sample(this.p, this.set.clips.idle, 0, tucked); forwardKinematics(this.rig, this.p); if (tucked > 0.01) this.tuck(tucked); this.lay(1 - tucked); }
  /** Arms of another length than those of the recorded body lie on the ground and not in it. */
  private lay(a: number): void {
    if (this.up === 0 || a < 0.01) return; const { b } = this;
    for (const s of [b.l, b.r]) { this.raise(s.upperarm, s.lowerarm, 0.055, a); this.raise(s.lowerarm, s.hand, 0.045, a); this.raise(s.hand, s.hand + 2, 0.02, a); }
  }
  /** Turns a bone upwards until its end is at a height. */
  private raise(bone: number, end: number, least: number, a: number): void {
    const { rig, p } = this, w = p.wt, x = w[end * 3]! - w[bone * 3]!, y = w[end * 3 + 1]! - w[bone * 3 + 1]!, z = w[end * 3 + 2]! - w[bone * 3 + 2]!, l = Math.hypot(x, y, z), flat = Math.hypot(x, z), lift = least - w[end * 3 + 1]!; if (lift <= 0 || flat < 1e-4) return;
    turnBone(rig, p, bone, -z / flat, 0, x / flat, (Math.asin(clamp((y + lift) / l, -1, 1)) - Math.asin(clamp(y / l, -1, 1))) * a);
  }
  /** Rolled up over the shoulder: chin down, knees at the chest, arms around them. */
  private tuck(a: number): void {
    const { rig, p, b } = this, y = this.rig.bindT[b.hip * 3 + 1]!; turnBone(rig, p, b.hip, 1, 0, 0, 0.30 * a); for (const s of b.spine) turnBone(rig, p, s, 1, 0, 0, 0.42 * a); turnBone(rig, p, b.neck, 1, 0, 0, 0.45 * a); turnBone(rig, p, b.head, 1, 0, 0, 0.30 * a);
    for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) { reach(rig, p, s.thigh, s.calf, s.foot, x * 0.11, y - 0.26, 0.20, x * 0.25, 0.5, 1, a); level(rig, p, s.foot, a, 0.5); reach(rig, p, s.upperarm, s.lowerarm, s.hand, x * 0.14, y - 0.02, 0.50, x, -0.5, 0.1, a); }
  }
  getUp(u: number): void { sample(this.p, this.set.clips.rise, u); forwardKinematics(this.rig, this.p); this.lay(1); }
  /** A short wind-up, then both hands and the whole back go forward. u runs 0..1. */
  shove(u: number): void { if (heroAction.driven) return; const { rig, p, b } = this, a = Math.sin(Math.min(1, u * 1.6) * Math.PI) ** 0.7 * (u < 0.63 ? 1 : 0), y = p.wt[b.spine[2] * 3 + 1]!, z = p.wt[b.spine[2] * 3 + 2]!; if (a <= 0) return; const back = u < 0.16 ? Math.sin((u / 0.16) * Math.PI) : 0; turnBone(rig, p, b.spine[0], 1, 0, 0, 0.36 * a - 0.24 * back); for (const [s, x] of [[b.l, 1], [b.r, -1]] as const) reach(rig, p, s.upperarm, s.lowerarm, s.hand, x * 0.17, y + 0.05, z + 0.30 + 0.32 * a, x * 0.8, -0.6, -0.2, a); }
  /** One hand holds something at the mouth. */
  shout(a: number): void { const { rig, p, b } = this, h = b.head * 3; turnBone(rig, p, b.spine[2], 1, 0, 0, -0.12 * a); reach(rig, p, b.r.upperarm, b.r.lowerarm, b.r.hand, p.wt[h]! - 0.05, p.wt[h + 1]! - 0.02, p.wt[h + 2]! + 0.24, -0.8, -0.5, 0, a); }
  stagger(u: number, weight: number): void { sample(this.p, this.set.clips.stagger, u, weight); forwardKinematics(this.rig, this.p); }
}
