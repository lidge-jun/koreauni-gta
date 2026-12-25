/**
 * When the traffic lights change. Cars and people of the simulation obey the signals of nav.bin, see crates/sim/src/junction.rs. This reads
 * the same numbers with the same clock, so that the lamps show what everybody on the street is doing. No three.js: the sound uses it as well.
 */
import { NAV_EDGE_WORDS as EW, NAV_NODE_WORDS as NW, NAV_NONE, NAV_SIGNAL_WORDS as SW, NavEdgeFlag as Edge } from '../../contracts/nav.ts';
import type { Nav } from '../../world/nav.ts';

/** Seconds, as in junction.rs. */
export const AMBER_S = 3, ALL_RED_S = 1.5;
/** The green man blinks for this long before the red one comes, seconds. */
export const BLINK_S = 10;
/** One change of a blinking lamp, ticks. */
const HALF_BLINK = 30;

export interface Control { /** number in nav.bin */ readonly signal: number; /** seconds */ readonly cycle: number; readonly offset: number; /** half of the cycle in which people walk; cars have the other one */ readonly walk: 0 | 1 }
/** 'flash': amber blinks and drivers look out for themselves. */
export type CarLight = 'red' | 'amber' | 'green' | 'flash';
export type WalkLight = 'red' | 'green' | 'blink' | 'off';
export interface Lights { car: CarLight; walk: WalkLight; /** seconds until people have to be across, 0 while the red man shows */ walkS: number }

/** Lights at a tick. Without a control the simulation has no signal here: cars give way to people, as they do in Seoul under a blinking amber light. */
export function lightsAt(c: Control | null, tick: number): Lights {
  if (!c) return { car: 'flash', walk: 'off', walkS: 0 };
  const half = c.cycle / 2, t = ((Math.floor(tick / 60) + c.offset) % c.cycle) + (tick % 60) / 60, phase = t < half ? 0 : 1, left = half - ALL_RED_S - (t - phase * half);
  if (phase === c.walk) return left > 0 ? { car: 'red', walk: left > BLINK_S ? 'green' : 'blink', walkS: left } : { car: 'red', walk: 'red', walkS: 0 };
  return { car: left > AMBER_S ? 'green' : left > 0 ? 'amber' : 'red', walk: 'red', walkS: 0 };
}
/** True in the bright half of a blink. */
export const blinkOn = (tick: number): boolean => Math.floor(tick / HALF_BLINK) % 2 === 0;

/** A crossing with lights for people, from kerb to kerb or a part of it. */
export interface Zebra { readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number; /** direction of walking */ readonly dx: number; readonly dz: number; readonly control: Control }
/** One direction of a road between two nodes. bits: phases in which its cars may enter the junction at its end; 0 where they are never held. */
interface Lane { readonly from: number; readonly to: number; readonly ax: number; readonly az: number; readonly dx: number; readonly dz: number; readonly length: number; readonly bits: number }
/** Farthest signal that still controls a crossing without one of its own, metres. The same number as in roads.rs. */
const REACH = 25;
/** A crossing this far before a junction, or this far behind it, still belongs to it for cars, metres. */
const REACH_CARS = 15;
/** Junctions closer together than this are one, up to this size, metres. As in find_clusters of roads.rs. */
const MERGE_LINK = 8, MAX_CLUSTER = 35;
/** Cosine between two directions that count as one road. */
const ALONG = 0.8;

/** Which lamps hang on which signal of the simulation. */
export class SignalPlan {
  readonly zebras: readonly Zebra[]; private readonly lanes: readonly Lane[]; private readonly out = new Map<number, Lane[]>(); private readonly into = new Map<number, Lane[]>(); /** junction of each node, by the number of one of its nodes */ private readonly junctions: ReadonlyMap<number, number>; private readonly nav: Nav;
  constructor(nav: Nav) {
    this.nav = nav; const zebras: Zebra[] = [], lanes: Lane[] = [], next = new Map<number, Map<number, number>>(), { nodesF, nodesU, edgesU } = nav;
    for (let i = 0; i < nav.edgeCount; i++) {
      const a = edgesU[i * EW], b = edgesU[i * EW + 1], flags = edgesU[i * EW + 5], bits = flags & (Edge.PhaseA | Edge.PhaseB), ax = nodesF[a * NW], az = nodesF[a * NW + 2], bx = nodesF[b * NW], bz = nodesF[b * NW + 2], l = Math.hypot(bx - ax, bz - az); if (l < 0.05) continue;
      const dx = (bx - ax) / l, dz = (bz - az) / l;
      if (flags & Edge.Drive) { const q = { from: a, to: b, ax, az, dx, dz, length: l, bits: nodesU[b * NW + 4] === NAV_NONE ? 0 : bits }; lanes.push(q); push(this.out, a, q); push(this.into, b, q); for (const [n, m] of [[a, b], [b, a]]) { const near = next.get(n); if (!near) next.set(n, new Map([[m, l]])); else if (!near.has(m)) near.set(m, l); } }
      if (!(flags & Edge.Crossing) || (bits !== Edge.PhaseA && bits !== Edge.PhaseB) || a > b) continue;
      const own = Math.min(nodesU[a * NW + 4], nodesU[b * NW + 4]), signal = own !== NAV_NONE ? own : this.nearest((ax + bx) / 2, (az + bz) / 2); if (signal !== null) zebras.push({ ax, az, bx, bz, dx, dz, control: this.control(signal, bits === Edge.PhaseA ? 0 : 1) });
    }
    this.junctions = junctionsOf(nav, next); this.zebras = zebras; this.lanes = lanes;
  }
  private control(signal: number, walk: 0 | 1): Control { const { signalsU: u } = this.nav; return { signal, cycle: u[signal * SW + 2], offset: u[signal * SW + 3], walk }; }
  private nearest(x: number, z: number): number | null {
    const { signalsF: f, signalCount } = this.nav; let best: number | null = null, d = REACH; for (let i = 0; i < signalCount; i++) { const q = Math.hypot(f[i * SW] - x, f[i * SW + 1] - z); if (q < d) { d = q; best = i; } } return best;
  }
  /** The signal for people on a crossing over a road that runs along dx, dz, or null where the simulation has none. Where only cars have a signal, people get the time in which those stand. */
  at(x: number, z: number, dx: number, dz: number): Control | null { return this.walkers(x, z, dx, dz) ?? this.cars(x, z, dx, dz) ?? this.cars(x, z, -dx, -dz); }
  private walkers(x: number, z: number, dx: number, dz: number): Control | null {
    let best: Control | null = null, d = 3; for (const q of this.zebras) { if (Math.abs(q.dx * dx + q.dz * dz) > 0.6) continue; const e = segment(x, z, q); if (e < d) { d = e; best = q.control; } } return best;
  }
  /**
   * The signal for cars that drive along dx, dz over a crossing. The simulation holds them only where a road enters a junction, a node with
   * three roads or more, and where that entrance has a phase. Null where it lets them pass at any time, as at a signal in the middle of a
   * road, or while people walk: a red light there would be ignored by everybody.
   */
  cars(x: number, z: number, dx: number, dz: number): Control | null {
    let lane: Lane | null = null, side = 9, s0 = 0; for (const q of this.lanes) { if (q.dx * dx + q.dz * dz < ALONG) continue; const s = (x - q.ax) * q.dx + (z - q.az) * q.dz, e = Math.abs((x - q.ax) * q.dz - (z - q.az) * q.dx); if (s > -0.5 && s < q.length + 0.5 && e < side) { side = e; lane = q; s0 = s; } }
    if (!lane) return null; const gate = this.ahead(lane, lane.length - s0) ?? this.behind(lane, s0); if (!gate || (gate.bits !== Edge.PhaseA && gate.bits !== Edge.PhaseB)) return null;
    const walk = gate.bits === Edge.PhaseA ? 1 : 0, people = this.walkers(x, z, dx, dz); return people && people.walk !== walk ? null : this.control(this.nav.nodesU[gate.to * NW + 4], walk);
  }
  private enters(q: Lane): boolean { const j = this.junctions.get(q.to); return j !== undefined && j !== this.junctions.get(q.from); }
  /** The lane straight on, or straight back. */
  private straight(q: Lane, back: boolean): Lane | null { let best: Lane | null = null, c = ALONG; for (const o of (back ? this.into.get(q.from) : this.out.get(q.to)) ?? []) { const e = o.dx * q.dx + o.dz * q.dz; if (e > c) { c = e; best = o; } } return best; }
  /** The next entrance of a junction on this road. */
  private ahead(lane: Lane, left: number): Lane | null { let q: Lane | null = lane; for (let d = left; q && d <= REACH_CARS; d += q?.length ?? 0) { if (this.enters(q)) return q; if (this.junctions.has(q.to)) return null; q = this.straight(q, false); } return null; }
  /** The entrance on the other side of the junction that this road comes from: its lamps hang behind the junction. */
  private behind(lane: Lane, left: number): Lane | null {
    let q: Lane | null = lane; for (let d = left; q && !this.junctions.has(q.from); d += q?.length ?? 0) { if (d > REACH_CARS) return null; q = this.straight(q, true); }
    if (!q || left > REACH_CARS) return null; for (let n = 0; q && n < 16; n++) { q = this.straight(q, true); if (q && this.enters(q)) return q; } return null;
  }
}
/** Nodes that belong to a junction, as find_clusters in roads.rs puts them together. */
function junctionsOf(nav: Nav, next: ReadonlyMap<number, ReadonlyMap<number, number>>): ReadonlyMap<number, number> {
  const { nodesF } = nav, parent = new Map<number, number>(), bounds = new Map<number, readonly [number, number, number, number]>(), fork = (n: number): boolean => next.get(n)!.size >= 3, find = (n: number): number => { let p = n; while ((parent.get(p) ?? p) !== p) p = parent.get(p)!; return p; };
  const box = (n: number): readonly [number, number, number, number] => bounds.get(n) ?? [nodesF[n * NW], nodesF[n * NW + 2], nodesF[n * NW], nodesF[n * NW + 2]], order = [...next.keys()].sort((a, b) => a - b);
  for (const a of order) if (fork(a)) for (const [first, l0] of next.get(a)!) {
    let from = a, at = first, l = l0; const between: number[] = []; while (l < MERGE_LINK && next.get(at)!.size === 2) { between.push(at); const on = [...next.get(at)!].find(([n]) => n !== from)!; from = at; at = on[0]; l += on[1]; } if (l >= MERGE_LINK || !fork(at)) continue;
    const p = find(a), q = find(at); if (p === q) continue; const u = box(p), v = box(q), b = [Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[2], v[2]), Math.max(u[3], v[3])] as const; if (Math.hypot(b[2] - b[0], b[3] - b[1]) > MAX_CLUSTER) continue; parent.set(q, p); bounds.set(p, b); for (const c of between) parent.set(c, p);
  }
  const out = new Map<number, number>(); for (const n of order) { const p = find(n); if (fork(n) || (p !== n && fork(p))) out.set(n, p); } return out;
}
const push = (m: Map<number, Lane[]>, k: number, q: Lane): void => { const l = m.get(k); if (l) l.push(q); else m.set(k, [q]); };
const segment = (x: number, z: number, q: Zebra): number => { const ex = q.bx - q.ax, ez = q.bz - q.az, t = Math.max(0, Math.min(1, ((x - q.ax) * ex + (z - q.az) * ez) / (ex * ex + ez * ez))); return Math.hypot(q.ax + ex * t - x, q.az + ez * t - z); };
