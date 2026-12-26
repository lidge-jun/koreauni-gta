import type { EntityId } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import { clamp } from './vec.ts';

/**
 * What crashes leave behind on a vehicle, and how two vehicles push each other apart. Plain numbers without the physics engine, so that the
 * drawing in src/actors and the sound in src/audio read the same state. Points are in the vehicle frame: x right, y up, z back, origin on the
 * ground below the middle. Everything follows from the crashes alone: the same crashes give the same car.
 */
export const Zone = { Front: 0, Rear: 1, Left: 2, Right: 3, Roof: 4 } as const;
export type Zone = (typeof Zone)[keyof typeof Zone];
/** Scratches; steam and one dark headlamp; black smoke, flames and an engine that stumbles. */
export const Stage = { Intact: 0, Light: 1, Medium: 2, Heavy: 3 } as const;
export type Stage = (typeof Stage)[keyof typeof Stage];
/** Bits of broken lamps. */
export const Lens = { HeadLeft: 1, HeadRight: 2, TailLeft: 4, TailRight: 8 } as const;
/** Indices into the cracks of the glass. */
export const Pane = { Windshield: 0, Rear: 1, Left: 2, Right: 3 } as const;

/** Changes of speed that scratch the paint and that wreck a side completely, m/s. */
export const SCRATCH = 1, WRECK = 14;
/** Dents a body keeps. A new one in an old place makes that one deeper, otherwise it replaces the shallowest. */
export const DENTS = 4;
const IMPACTS = 8;
/** The solver spreads one crash over ticks that follow each other closely: longest gap between two parts of it, and ticks after which it is over in any case. Without both, a car that trembles against a wall would never stop crashing. */
const GAP = 3, ONE_CRASH = 12;
/** Deepest dent of every zone, metres. */
const DEEPEST = [0.46, 0.42, 0.3, 0.3, 0.2] as const;
/** What a blow to a zone does to the engine, compared with one to the front. */
const TO_ENGINE = [1, 0.22, 0.38, 0.38, 0.5] as const;
/** Engine health at which the radiator leaks and at which the oil burns. */
export const LEAKS = 0.68, BURNS = 0.34;

export interface Size { readonly length: number; readonly width: number; readonly height: number }
/** A place where the metal gave way: middle, reach and how far it was pushed, metres. */
export interface Dent { x: number; y: number; z: number; reach: number; px: number; py: number; pz: number; depth: number }
/** One blow, for sparks, pieces and sound. serial counts up over the life of the vehicle. */
export interface Impact { serial: number; tick: number; x: number; y: number; z: number; px: number; py: number; pz: number; /** m/s */ blow: number; zone: Zone; /** lamps that broke now */ broke: number; /** glass that cracked now, 0..1 */ glass: number }

/** Which side a blow arrived at. push: direction in which the body was pushed. */
export function zoneOf(at: Readonly<Vec3>, push: Readonly<Vec3>, size: Size): Zone {
  if (push.y < -0.7 && at.y > size.height * 0.5) return Zone.Roof;
  if (Math.abs(push.z) >= Math.abs(push.x)) return push.z > 0 ? Zone.Front : Zone.Rear;
  return push.x > 0 ? Zone.Left : Zone.Right;
}
/** 0 for a scratch, 1 for a wreck. */
export const severity = (blow: number): number => clamp((blow - SCRATCH) / (WRECK - SCRATCH), 0, 1);

export class VehicleDamage {
  readonly id: EntityId;
  /** 0..1 by Zone. */ readonly zones = new Float32Array(5);
  /** 0 clear, 1 gone, by Pane. */ readonly glass = new Float32Array(4);
  /** Only the first count entries are valid. */ readonly dents: readonly Dent[] = Array.from({ length: DENTS }, () => ({ x: 0, y: 0, z: 0, reach: 0, px: 0, py: 0, pz: 0, depth: 0 }));
  dentCount = 0;
  /** Bits of Lens. */ broken = 0;
  /** How far the bonnet has sprung open, 0..1. */ hood = 0;
  /** How far each end of a bumper hangs, 0..1: front left, front right, rear left, rear right. */ readonly bumpers = new Float32Array(4);
  /** 1 new, 0 dead. */ engine = 1;
  /** Bent wheel carriers pull to one side, radians, positive to the left. */ pull = 0;
  /** Goes up whenever something above changes. */ version = 0;
  /** Number of blows so far; the last ones are in impacts. */ serial = 0;
  private readonly ring: readonly Impact[] = Array.from({ length: IMPACTS }, () => ({ serial: 0, tick: 0, x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, blow: 0, zone: Zone.Front as Zone, broke: 0, glass: 0 }));
  /** Metal that rubs along something right now: place and speed over it, m/s. */ readonly scrape = { tick: -99, x: 0, y: 0, z: 0, speed: 0 };
  private since = -99;
  private lastTick = -99;
  private run = 0;
  constructor(id: EntityId) { this.id = id; }

  /** A blow of so many m/s at a point. Blows that follow within a few ticks are the same crash and count together, however the solver cut it up. */
  take(tick: number, blow: number, at: Readonly<Vec3>, push: Readonly<Vec3>, size: Size): void {
    if (!(blow > 0) || !Number.isFinite(at.x + at.y + at.z + push.x + push.y + push.z)) return;
    if (tick - this.lastTick > GAP || tick - this.since > ONE_CRASH) { this.run = 0; this.since = tick; }
    const was = this.run, total = was + blow, s = severity(total), more = s - severity(was); this.run = total; this.lastTick = tick;
    const zone = zoneOf(at, push, size), u = clamp(at.x / (size.width / 2), -1, 1), hurt = Math.min(1, this.zones[zone]! + more);
    this.zones[zone] = Math.min(1, Math.max(hurt, this.zones[zone]! + 0.02));
    // A corner takes its neighbour along.
    const w = clamp(at.z / (size.length / 2), -1, 1), next = zone === Zone.Front || zone === Zone.Rear ? (Math.abs(u) > 0.55 ? (u < 0 ? Zone.Left : Zone.Right) : -1) : zone !== Zone.Roof && Math.abs(w) > 0.6 ? (w < 0 ? Zone.Front : Zone.Rear) : -1;
    if (next >= 0) this.zones[next] = Math.min(1, this.zones[next]! + more * 0.35);
    this.dent(zone, more, at, push, size);
    const cracks = this.crack(zone, more, s), broke = this.lamps(zone, u, next);
    if (zone === Zone.Front) { this.hood = Math.min(1, this.hood + Math.max(0, more * 1.25 - (this.hood > 0 ? 0 : 0.06))); this.pull = clamp(this.pull - u * more * 0.05, -0.035, 0.035); }
    // The end of the bumper that was hit comes off its mount, the other one follows only when the whole face has gone.
    if (zone === Zone.Front || zone === Zone.Rear) { const o = zone === Zone.Front ? 0 : 2; for (const side of [0, 1]) this.bumpers[o + side] = Math.min(1, this.bumpers[o + side]! + more * clamp(0.75 + (side ? u : -u) * 0.9, 0.1, 1.5)); }
    this.engine = Math.max(0.02, this.engine - TO_ENGINE[zone]! * (wear(total) - wear(was)));
    const i = this.ring[this.serial++ % IMPACTS]!; i.serial = this.serial; i.tick = tick; i.x = at.x; i.y = at.y; i.z = at.z; i.px = push.x; i.py = push.y; i.pz = push.z; i.blow = blow; i.zone = zone; i.broke = broke; i.glass = cracks;
    this.version++;
  }
  private dent(zone: Zone, more: number, at: Readonly<Vec3>, push: Readonly<Vec3>, size: Size): void {
    if (more < 0.015) return;
    const flat = zone === Zone.Roof ? 1 : 0, l = Math.hypot(push.x, push.y * flat, push.z) || 1, px = push.x / l, py = (push.y * flat) / l, pz = push.z / l, depth = 0.03 + 0.55 * more, reach = 0.5 + 0.75 * more;
    const x = clamp(at.x, -size.width / 2, size.width / 2), y = flat ? Math.min(at.y, size.height) : clamp(at.y, size.height * 0.3, size.height * 0.62), z = clamp(at.z, -size.length / 2, size.length / 2), most = DEEPEST[zone]!;
    let into: Dent | null = null; for (let i = 0; i < this.dentCount; i++) { const d = this.dents[i]!; if (Math.hypot(d.x - x, d.y - y, d.z - z) < 0.45 + d.reach * 0.3) { into = d; break; } }
    if (into) {
      const k = depth / (into.depth + depth), sum = Math.min(most, into.depth + depth); into.x += (x - into.x) * k; into.y += (y - into.y) * k; into.z += (z - into.z) * k; into.reach = Math.min(1.35, Math.max(into.reach, reach) + 0.12);
      const qx = into.px * (1 - k) + px * depth * k, qy = into.py * (1 - k) + py * depth * k, qz = into.pz * (1 - k) + pz * depth * k, q = Math.hypot(qx, qy, qz) || 1; into.px = (qx / q) * sum; into.py = (qy / q) * sum; into.pz = (qz / q) * sum; into.depth = sum; return;
    }
    let slot = this.dentCount; if (slot < DENTS) this.dentCount++; else { slot = 0; for (let i = 1; i < DENTS; i++) if (this.dents[i]!.depth < this.dents[slot]!.depth) slot = i; if (this.dents[slot]!.depth > depth) return; }
    const d = this.dents[slot]!, deep = Math.min(most, depth); d.x = x; d.y = y; d.z = z; d.reach = reach; d.depth = deep; d.px = px * deep; d.py = py * deep; d.pz = pz * deep;
  }
  private crack(zone: Zone, more: number, s: number): number {
    const pane = zone === Zone.Front || zone === Zone.Roof ? Pane.Windshield : zone === Zone.Rear ? Pane.Rear : zone === Zone.Left ? Pane.Left : Pane.Right, was = this.glass[pane]!;
    if (s > 0.22) this.glass[pane] = Math.min(1, was + more * (zone === Zone.Roof ? 1.6 : zone === Zone.Front || zone === Zone.Rear ? 1.05 : 1.5));
    return this.glass[pane]! - was;
  }
  /** Lamps go when the corner they sit in has taken enough: first the side that was hit, both only when the whole face is gone. */
  private lamps(zone: Zone, u: number, next: number): number {
    const was = this.broken, face = zone === Zone.Front || zone === Zone.Rear ? zone : next === Zone.Front || next === Zone.Rear ? next : -1; if (face < 0) return 0;
    const hurt = this.zones[face]!, left = face === Zone.Front ? Lens.HeadLeft : Lens.TailLeft, right = face === Zone.Front ? Lens.HeadRight : Lens.TailRight;
    if (hurt > 0.24) this.broken |= u < 0 ? left : right;
    if (hurt > 0.78) this.broken |= left | right;
    return this.broken & ~was;
  }
  rub(tick: number, at: Readonly<Vec3>, speed: number): void { const s = this.scrape; s.tick = tick; s.x = at.x; s.y = at.y; s.z = at.z; s.speed = speed; }

  /** The impact with this serial, or null when newer ones have taken its place. */
  impact(serial: number): Readonly<Impact> | null { const i = this.ring[(serial - 1) % IMPACTS]; return i && i.serial === serial ? i : null; }
  get worst(): number { let m = 0; for (const z of this.zones) m = Math.max(m, z); return m; }
  get stage(): Stage { const w = this.worst; return this.engine < BURNS ? Stage.Heavy : this.engine < LEAKS || w > 0.55 ? Stage.Medium : w > 0 ? Stage.Light : Stage.Intact; }
  /** White steam from the radiator, 0..1. It gives way to smoke once the oil burns. */
  get steam(): number { return this.engine >= LEAKS ? 0 : this.engine >= BURNS ? clamp((LEAKS - this.engine) / 0.2, 0.25, 1) : 0.35; }
  /** Black smoke, 0..1. */
  get smoke(): number { return this.engine >= BURNS ? 0 : clamp((BURNS - this.engine) / 0.2, 0.3, 1); }
  /** Flames under the bonnet, 0..1. */
  get fire(): number { return this.engine >= 0.2 ? 0 : clamp((0.2 - this.engine) / 0.12, 0.25, 1); }
  /** Share of its pull that the engine has left. It never drops so low that a mission could not be finished. */
  get power(): number { const e = this.engine; return e >= LEAKS ? 1 : e >= BURNS ? 0.84 + 0.16 * ((e - BURNS) / (LEAKS - BURNS)) : 0.5 + 0.34 * (e / BURNS); }
  /** A dying engine drops out for an eighth of a second now and then. */
  misfires(tick: number): boolean { return this.engine < BURNS && scatter(this.id, tick >> 3) < 0.12 + 0.3 * (1 - this.engine / BURNS); }
  /** 0..1: broken lamps are dark, shaken ones flicker for a while after the blow and now and then later. */
  lamp(lens: number, timeS: number): number {
    if (this.broken & lens) return 0;
    const face = lens === Lens.HeadLeft || lens === Lens.HeadRight ? Zone.Front : Zone.Rear, loose = this.zones[face]!; if (loose < 0.12) return 1;
    return scatter(this.id + lens, Math.floor(timeS * 1.3)) < 0.18 + loose * 0.3 && scatter(this.id, Math.floor(timeS * 17) + lens) < 0.5 ? 0.12 : 1;
  }
  repair(): void { this.zones.fill(0); this.glass.fill(0); this.bumpers.fill(0); this.dentCount = 0; this.broken = 0; this.hood = 0; this.engine = 1; this.pull = 0; this.run = 0; this.version++; }
}
/** Share of the engine's life that one crash of so many m/s costs. Parking bumps cost paint, not power. */
const wear = (blow: number): number => 0.055 * Math.max(0, blow - 3.2) ** 1.12;
/** 0..1 without a pattern, from two whole numbers. */
export const scatter = (a: number, b: number): number => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x1b873593, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) / 4294967296; };

// ---- two vehicles

/** Bumpers give back a third of a nudge and almost nothing of a wreck. */
export const bounce = (closing: number): number => 0.06 + 0.28 * Math.exp(-Math.max(0, closing - 1.5) / 3.2);
/** Bodies that crumple into each other hold on: share of the pressure that acts along the contact. */
const HOOK = 0.42;
/** Impulses to add to what the solver did: back pushes the two apart, hook drags them along each other, which is what turns them. kg m/s */
export function bumpImpulse(closing: number, slip: number, pressed: number, solver: number, massA: number, massB: number): { back: number; hook: number } {
  const shared = (massA * massB) / (massA + massB);
  return { back: Math.max(0, bounce(closing) - solver) * Math.max(0, closing) * shared, hook: Math.min(HOOK * Math.max(0, pressed), 0.3 * shared * Math.abs(slip)) * Math.sign(slip) };
}
/** A push against the side behind the middle takes the tail away: seconds without grip at the back, and the turn it starts with, rad/s, positive to the left. */
export function spinOut(at: Readonly<Vec3>, push: Readonly<Vec3>, blow: number, pace: number, size: Size): { looseS: number; turn: number } | null {
  const behind = at.z / (size.length / 2);
  if (Math.abs(push.x) < 0.55 || behind < 0.18 || pace < 7 || blow < 0.8) return null;
  const k = clamp(blow / 4, 0.3, 1) * clamp(pace / 14, 0.6, 1.2) * clamp(0.55 + behind, 0.7, 1);
  return { looseS: clamp(1 + k * 1.2, 0, 2.2), turn: Math.sign(push.x) * k * 2.7 };
}

/** Everything that has been damaged in one physics world. It outlives the bodies, because a car changes hands between the simulation and physics. */
export class DamageBook {
  private readonly cars = new Map<EntityId, VehicleDamage>();
  private readonly kicks = new Map<EntityId, { tick: number; looseS: number; turn: number }>();
  private readonly pairs = new Map<string, number>();
  private readonly proxyPairs = new Map<string, number>();
  private readonly touches = new Map<EntityId, number>();
  private last = 0;
  private proxyLast = 0;
  /** Goes up when a vehicle gets its first scratch. */ version = 0;
  static readonly most = 192;
  /** Tells the book the time. A clock that runs backwards means a new game. */
  at(tick: number): this { if (tick < this.last) this.clear(); this.last = tick; return this; }
  get(id: EntityId): VehicleDamage | null { return this.cars.get(id) ?? null; }
  of(id: EntityId): VehicleDamage {
    let d = this.cars.get(id); if (d) return d;
    if (this.cars.size >= DamageBook.most) this.cars.delete(this.cars.keys().next().value!);
    d = new VehicleDamage(id); this.cars.set(id, d); this.version++; return d;
  }
  /** Moves a vehicle that is in use to the end of the queue, so that it is not the one forgotten. */
  keep(d: VehicleDamage): void { this.cars.delete(d.id); this.cars.set(d.id, d); }
  /** A blow to a car that physics does not own yet. It spins out once physics has it. */
  kick(id: EntityId, looseS: number, turn: number): void { this.kicks.set(id, { tick: this.last, looseS, turn }); }
  takeKick(id: EntityId): { looseS: number; turn: number } | null { const k = this.kicks.get(id); if (!k) return null; this.kicks.delete(id); return this.last - k.tick < 40 ? k : null; }
  /** True for the first of the two that asks about a crash, so that both do not push. */
  claim(a: number, b: number): boolean {
    const key = a < b ? a + ':' + b : b + ':' + a, t = this.pairs.get(key); if (t !== undefined && this.last - t < 20) return false;
    if (this.pairs.size > 256) this.pairs.clear(); this.pairs.set(key, this.last); return true;
  }
  /** Proxy bodies do not receive the Physics tick, so they use a separate monotonic collision clock. */
  proxyTick(): number { return ++this.proxyLast; }
  claimProxy(a: number, b: number, tick: number): boolean {
    const key = a < b ? a + ':' + b : b + ':' + a, t = this.proxyPairs.get(key); if (t !== undefined && tick - t < 20) return false;
    if (this.proxyPairs.size > 256) this.proxyPairs.clear(); this.proxyPairs.set(key, tick); return true;
  }
  /** Whether a car of the simulation has been touched in the last four seconds, and remembers this touch. A crash goes on for a few ticks and counts as one. */
  touched(id: EntityId): boolean {
    const first = this.touches.get(id), age = first === undefined ? Infinity : this.last - first; if (this.touches.size > 256) this.touches.clear();
    if (age > 240) { this.touches.set(id, this.last); return false; } return age > ONE_CRASH;
  }
  clear(): void { this.cars.clear(); this.kicks.clear(); this.pairs.clear(); this.proxyPairs.clear(); this.touches.clear(); this.proxyLast = 0; this.version++; }
}
const books = new WeakMap<object, DamageBook>();
const bookKey = (owner: object): object => { const world = (owner as { world?: unknown }).world; return world !== null && typeof world === 'object' ? world : owner; };
export const bookOf = (owner: object): DamageBook => { const key = bookKey(owner); let b = books.get(key); if (!b) books.set(key, (b = new DamageBook())); return b; };

/** What a vehicle of src/physics shows beyond the contract, for drawing and sound. */
export interface Wreckable {
  readonly damage: VehicleDamage; readonly book: DamageBook;
  /** -1 reverse, 0 none, 1..6 */ readonly gearShown: number; /** seconds left of a gear change */ readonly shifting: number;
  /** Bangs from the exhaust so far. */ readonly pops: number;
  /** Angle between where it points and where it goes, radians, 0 when slow. */ readonly drift: number;
}
export const wreckable = (c: unknown): Wreckable | null => (c !== null && typeof c === 'object' && 'damage' in c && 'book' in c ? (c as Wreckable) : null);
