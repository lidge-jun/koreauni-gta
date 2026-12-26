import { AgentFlag } from '../contracts/sim.ts';
import { Behaviour, wrap } from './agents.ts';
import type { Visual } from './agents.ts';
import type { Look } from './looks.ts';
import { level } from './moves.ts';
import type { Bones, Move, MoveSet } from './moves.ts';
import { forwardKinematics, reach, sample } from './pose.ts';
import type { PoseData } from './pose.ts';

/** What one body is doing. Two moves play at once: the current one and the one it is blending with. */
export interface PersonState {
  /** steady choice while nothing disturbs it, 0..1 */ mood: number;
  move: Move; from: Move; /** seconds since the change, and how long the blend takes */ since: number; blendS: number;
  /** phase of each move; walking moves share one phase */ phase: number; clock: number; fromClock: number;
  /** 0 walk .. 1 run, eased */ gait: number; walking: boolean; upS: number; wasDown: boolean;
  /** metres the body stands ahead of where the agent is, so that it stops over its feet */ shift: number; shiftFrom: number; shiftTo: number; /** foot that takes a step while the body comes to rest: 1 left, 2 right, 0 none */ lifts: number;
  look: Look | null; slot: number; live: number; /** 0..1 weight of the hand-made details of people close by */ near: number;
  /** head turn, radians */ headYaw: number; headPitch: number; /** interest in the player, seconds left */ stare: number;
  /** display heading, smoothed so a simulation yaw correction cannot snap the whole body */ yaw: number; yawReady: boolean;
  /** set while sitting in or on something */ seat: Move | null;
  /** height of the pavement above the terrain: shown, wanted, seconds to the next look, known at all */ ground: number; groundTo: number; groundIn: number; grounded: boolean;
}
export const createPerson = (): PersonState => ({ mood: 0, move: 'idle', from: 'idle', since: 9, blendS: 0.2, phase: 0, clock: 0, fromClock: 0, gait: 0, walking: false, upS: 0, wasDown: false, shift: 0, shiftFrom: 0, shiftTo: 0, lifts: 0, look: null, slot: -1, live: -1, near: 0, headYaw: 0, headPitch: 0, stare: 0, yaw: 0, yawReady: false, seat: null, ground: 0, groundTo: 0, groundIn: 0, grounded: false });
export function resetPerson(p: PersonState, seed: number, seed2: number): void {
  p.mood = Number.isFinite(seed) ? Math.min(1, Math.max(0, seed)) : 0.5; p.move = p.from = 'idle'; p.since = 9; p.phase = Number.isFinite(seed2) ? seed2 - Math.floor(seed2) : 0; p.clock = p.mood * 0.97; p.fromClock = 0; p.gait = 0; p.walking = false; p.upS = 0; p.wasDown = false; p.shift = p.shiftFrom = p.shiftTo = 0; p.lifts = 0; p.look = null; p.slot = -1; p.live = -1; p.near = 0; p.headYaw = p.headPitch = 0; p.stare = 0; p.yaw = 0; p.yawReady = false; p.seat = null; p.ground = p.groundTo = p.groundIn = 0; p.grounded = false;
}

const LEGS: ReadonlySet<Move> = new Set<Move>(['walk', 'walkB', 'walkCall', 'walkText', 'umbrella', 'jog', 'sprint', 'panic', 'dodge', 'carry']);
const ONCE: ReadonlySet<Move> = new Set<Move>(['fall', 'rise', 'stagger']);
export const walks = (m: Move): boolean => LEGS.has(m);
/** Speeds in m/s: standing below the first, running above the second and sprinting above the third. The second numbers are for slowing down again. */
const STAND = [0.28, 0.16], RUN = [2.6, 2.1], SPRINT = [5.4, 4.9];
const RISE_S = 1.5;
const finite = (v: number, fallback = 0): number => Number.isFinite(v) ? v : fallback;

/** Smooths a body heading while retaining the shortest turn and without allocating. */
export function smoothHeading(p: PersonState, target: number, dt: number): number {
  if (!Number.isFinite(target)) return p.yaw;
  if (!p.yawReady) { p.yaw = target; p.yawReady = true; return target; }
  const step = Math.min(0.1, Math.max(0, finite(dt))), rate = 1 - Math.exp(-step / 0.09); p.yaw += wrap(target - p.yaw) * rate; return p.yaw;
}

/** Every fourth walker looks something up on the way: for some seconds, then not for a while, and never with somebody in front of them. */
const GLANCE_S = 26;
const glances = (p: PersonState, v: Visual): boolean => p.mood > 0.42 && p.mood < 0.68 && p.stare <= 0 && (v.flags & (AgentFlag.Grouped | AgentFlag.Fleeing)) === 0 && v.behaviour !== Behaviour.Cross && (finite(v.age) / GLANCE_S + p.mood * 11) % 1 < 0.34;
/** The move that fits what the agent is doing now. */
export function choose(p: PersonState, v: Visual, rain: number): Move {
  if (p.seat) return p.seat;
  const down = (v.flags & AgentFlag.Downed) !== 0 || v.downedS > 0;
  if (down) { p.wasDown = true; p.upS = 0; return p.move === 'fall' && p.since > 2.2 ? 'lie' : p.move === 'lie' ? 'lie' : 'fall'; }
  if (p.wasDown) { p.wasDown = false; p.upS = RISE_S; }
  if (p.upS > 0) return 'rise';
  const s = Math.max(0, finite(v.speed)), now = p.move, moving = s > (walks(now) ? STAND[1]! : STAND[0]!), wet = (v.flags & AgentFlag.Umbrella) !== 0 || (finite(rain) > 0.3 && !v.fromSim && p.mood < 0.8), phone = (v.flags & AgentFlag.Phone) !== 0;
  if (v.behaviour === Behaviour.Cower && !moving) return 'cower';
  if (!moving) {
    if (wet) return 'umbrellaIdle';
    if (phone) return p.mood < 0.3 ? 'call' : 'text';
    if ((v.flags & AgentFlag.Grouped) !== 0) return (finite(v.age) * 0.13 + p.mood * 7) % 1 < 0.45 ? (p.mood < 0.5 ? 'talk' : 'talkB') : p.mood < 0.6 ? 'idle' : 'wait';
    if (v.behaviour === Behaviour.WaitCross) return p.mood < 0.25 ? 'text' : p.mood < 0.6 ? 'wait' : p.mood < 0.85 ? 'idleB' : 'idle';
    return p.mood < 0.35 ? 'idle' : p.mood < 0.62 ? 'idleB' : p.mood < 0.8 ? 'wait' : 'text';
  }
  if (v.behaviour === Behaviour.Dodge) return 'dodge';
  if (s > (now === 'sprint' ? SPRINT[1]! : SPRINT[0]!)) return 'sprint';
  if (s > (now === 'jog' || now === 'panic' || now === 'dodge' || now === 'sprint' ? RUN[1]! : RUN[0]!)) return (v.flags & AgentFlag.Fleeing) !== 0 && p.mood < 0.45 ? 'panic' : 'jog';
  if (wet && (v.flags & AgentFlag.Fleeing) === 0) return 'umbrella';
  if (phone) return p.mood < 0.3 ? 'walkCall' : 'walkText';
  return glances(p, v) ? 'walkText' : p.mood > 0.7 ? 'walkB' : 'walk';
}
/** Taking out a phone or putting up an umbrella is no quick movement. */
const CARRIES: ReadonlySet<Move> = new Set<Move>(['text', 'walkText', 'call', 'walkCall', 'umbrella', 'umbrellaIdle']);
/** Seconds of the blend into a move. Falling must not wait, getting up may take its time. */
const blendFor = (from: Move, to: Move): number => (to === 'fall' ? 0.09 : to === 'dodge' ? 0.11 : from === 'fall' ? 0.05 : to === 'rise' ? 0.15 : from === 'rise' ? 0.3 : CARRIES.has(from) !== CARRIES.has(to) ? 0.42 : walks(from) && walks(to) ? 0.32 : 0.24);
/** What the hands hold while the picture shows this blend: things come out and go away half way through it, when the hand is near the body. */
export const holding = (p: PersonState): Move => (blend(p) < 0.5 ? p.from : p.move);

/** Advances the clocks. metres: how far the picture of the body moved along its own direction. */
export function advance(p: PersonState, v: Visual, set: MoveSet, rain: number, dt: number): void {
  const step = Math.min(0.1, Math.max(0, finite(dt))), speed = Math.max(0, finite(v.speed)), moved = finite(v.moved, speed * step);
  p.stare = Math.max(0, p.stare - step); if (p.upS > 0) p.upS = Math.max(0, p.upS - step * (speed > 0.6 ? 1.8 : 1));
  const size = p.look ? Math.max(0.5, finite(p.look.scale * p.look.width, 1)) : 1; p.since += step; const want = choose(p, v, rain), blending = p.since < p.blendS;
  // A new change waits until the running blend is nearly through, except for a fall.
  // Somebody who appears in motion is in the middle of it.
  if (want !== p.move && finite(v.age) <= step * 1.5) { p.move = p.from = want; p.since = 9; }
  if (want !== p.move && (!blending || want === 'fall' || want === 'dodge' || p.since > p.blendS * 0.75)) {
    // A blend that has hardly begun leaves the picture where it was: its goal was never seen and must not flash up now.
    if (p.since >= p.blendS * 0.5) { p.from = p.move; p.fromClock = p.clock; } p.move = want; p.since = 0; p.blendS = blendFor(p.from, want);
    if (ONCE.has(want)) p.clock = 0; else if (!walks(want)) p.clock = (p.mood * 3.7 + finite(v.age) * 0.13) % 1;
    if (walks(want) && !walks(p.from)) setOff(p, set, want); else if (!walks(want) && walks(p.from)) comeToRest(p, set, want, size); else p.lifts = 0;
  }
  const c = set.clips[p.move], before = p.from, shiftOld = p.shift;
  if (walks(p.move)) p.shift *= Math.exp(-Math.abs(moved) / 1.6); else if (p.shiftTo !== p.shiftFrom || p.since < p.blendS) p.shift = p.shiftFrom + (p.shiftTo - p.shiftFrom) * blend(p);
  if (walks(p.move) || walks(before)) {
    // The planted foot stays put because the phase grows with the distance covered and nothing else.
    const w = blend(p), a = set.stride[p.move], b = set.stride[before], stride = walks(p.move) ? (walks(before) && w < 1 ? b + (a - b) * w : a) : b;
    if (stride > 1e-5) { p.phase += (moved + (walks(p.move) ? p.shift - shiftOld : 0)) / (stride * size); p.phase -= Math.floor(p.phase); }
  }
  if (!walks(p.move)) { const rate = (ONCE.has(p.move) ? 1 : 0.9 + p.mood * 0.2) / Math.max(0.01, c.length); p.clock += step * rate * (p.move === 'rise' ? c.length / RISE_S : 1); if (!ONCE.has(p.move)) p.clock -= Math.floor(p.clock); else p.clock = Math.min(1, p.clock); }
  if (!walks(before) && !ONCE.has(before)) { p.fromClock += step / Math.max(0.01, set.clips[before].length); p.fromClock -= Math.floor(p.fromClock); }
  const targetGait = speed <= 2.1 ? 0 : Math.min(1, (speed - 2.1) / 3.8); p.gait += (targetGait - p.gait) * Math.min(1, step * 8); p.walking = walks(p.move);
}
/** Starts to walk on the leg that already carries the body: the other foot is in the air and nothing slides. */
function setOff(p: PersonState, set: MoveSet, want: Move): void {
  const f = set.footing[want]!, rest = set.rest[p.from] ?? [0, 0], side = p.mood < 0.5 ? 0 : 1, n = f.side.length; let best = 0, least = Infinity;
  for (let i = 0; i < n; i++) if (f.side[i] === side) { const d = Math.abs(f.z[i]! - rest[side]!); if (d < least) { least = d; best = i; } } p.phase = best / n; p.lifts = side === 0 ? 2 : 1;
}
/** Stops over the planted foot: the body rolls on to where that foot wants to be, the free foot takes the last step. */
function comeToRest(p: PersonState, set: MoveSet, want: Move, size: number): void {
  const f = set.footing[p.from]!, i = Math.min(f.side.length - 1, Math.floor(p.phase * f.side.length)), side = f.side[i]!, rest = set.rest[want] ?? [0, 0]; p.shiftFrom = p.shift; p.shiftTo = Math.max(-0.45, Math.min(0.45, p.shift + (f.z[i]! - rest[side]!) * size)); p.lifts = side === 0 ? 2 : 1;
}
/** Joints of a person as the picture shows them, without the details of people close by. */
export function evaluate(p: PersonState, set: MoveSet, b: Bones, pose: PoseData): void {
  const w = blend(p); if (w >= 1) { sample(pose, set.clips[p.move], phaseOf(p, p.move, true)); forwardKinematics(set.rig, pose); return; }
  sample(pose, set.clips[p.from], phaseOf(p, p.from, false)); sample(pose, set.clips[p.move], phaseOf(p, p.move, true), w); forwardKinematics(set.rig, pose); if (p.lifts === 0) return;
  const s = p.lifts === 1 ? b.l : b.r, t = pose.wt, f = s.foot * 3, u = Math.min(1, Math.max(0, p.since / Math.max(1e-5, p.blendS))), up = Math.sqrt(Math.sin(u * Math.PI)) * 0.06, flat = walks(p.move) ? 1 - w : Math.min(1, w * 5); level(set.rig, pose, s.foot, flat); reach(set.rig, pose, s.thigh, s.calf, s.foot, t[f]!, t[f + 1]! + up, t[f + 2]!, p.lifts === 1 ? 0.1 : -0.1, 0.1, 1); level(set.rig, pose, s.foot, flat);
}
/** 0..1 share of the current move, eased. */
export const blend = (p: PersonState): number => { if (!(p.blendS > 1e-6) || !Number.isFinite(p.blendS)) return 1; const t = Math.min(1, Math.max(0, p.since / p.blendS)); return t * t * (3 - 2 * t); };
export const phaseOf = (p: PersonState, m: Move, current: boolean): number => (walks(m) ? p.phase : current ? p.clock : p.fromClock);
