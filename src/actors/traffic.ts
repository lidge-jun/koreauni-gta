import { Group, Mesh, StorageBufferAttribute, Vector3 } from 'three/webgpu';
import type { InstancedBufferAttribute, MeshStandardNodeMaterial, Scene } from 'three/webgpu';
import { EntityKind } from '../contracts/entity.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { WORLD_GRAVITY } from '../contracts/physics.ts';
import type { VehicleController } from '../contracts/physics.ts';
import { AgentFlag } from '../contracts/sim.ts';
import { Behaviour } from './agents.ts';
import type { Visual } from './agents.ts';
import { turn } from './crowd.ts';
import { FADE_S, selectLevel } from './lod.ts';
import type { Frustum, Levels } from './lod.ts';
import { LIVERY } from './registry.ts';
import type { ModelChoice } from './registry.ts';
import { CAR_REC, vehicleMaterial } from './vehicle_material.ts';
import { Lens, wreckable } from '../physics/vehicle_damage.ts';
import type { DamageBook, VehicleDamage, Wreckable } from '../physics/vehicle_damage.ts';
import { VehicleDamageFx, createTrace, resetTrace } from './vehicle_damage_fx.ts';
import type { Trace } from './vehicle_damage_fx.ts';
import { HOOD_OPEN, WEAR_REC, dentable, writeWear } from './vehicle_model.ts';
import type { VehicleModel } from './vehicle_model.ts';
import { ShadowMesh, shadowLevel } from './shadow_mesh.ts';

/** Moving parts and lamps of one vehicle. */
export interface CarState {
  kit: VehicleKit | null; slot: number;
  /** radians */ front: number; rear: number; steer: number; stand: number; door: number; springs: Float32Array; /** what the physics says about them, without the sway of the body */ rest: Float32Array;
  /** Normalized hinge travel. door is the command from Hero, in radians. */ hinge: number;
  /** Vertical displacement in metres and speed in m/s. */ heave: number; heaveV: number; airborne: boolean; hazard: boolean;
  owner: VehicleController | null; /** Sum of raw spring strokes, metres. */ stroke: number;
  /** spin the physics reported last, to add only what changed */ lastFront: number; lastRear: number; hadPhysics: boolean;
  /** 0..1 */ head: number; tail: number; brake: number; reverse: number;
  /** -1 left, 1 right, 0 off; seconds left */ signal: number; signalS: number; clock: number;
  /** light of both blinkers, 0..1 */ blinkL: number; blinkR: number; /** seconds it has stood with the way blocked */ stuck: number; /** what the beacon shows, see beaconAt */ beacon: number; /** 1 while somebody drives it: the daytime lights are on */ run: number;
  /** sway of the body on its springs, radians */ dive: number; sway: number; /** rad/s of both, for the body on its springs */ diveV: number; swayV: number; paint: number; dirt: number;
  /** what crashes left, also while the simulation has the vehicle */ damage: VehicleDamage | null; /** its version as last drawn, 0..1 how far the metal has given way, and seconds since the last blow */ worn: number; set: number; hitS: number; /** blows the springs have felt */ felt: number;
  /** bonnet, radians and rad/s */ hood: number; hoodV: number; /** headlamps as they are switched, before broken ones are taken off */ lit: number; readonly trace: Trace; readonly tint: [number, number, number];
}
export interface VehicleKit { readonly choice: ModelChoice; readonly model: VehicleModel; readonly meshes: { mesh: Mesh; list: Uint32Array; level: number; range: { start: number; count: number } }[]; readonly shadows: { shadow: ShadowMesh; level: number }[]; readonly counts: number[]; readonly reach: Levels }
/** What the drawing needs to know about whoever sits at the wheel. */
export interface Drive { controller: VehicleController | null; occupied: boolean; /** 0..1 */ braking: number; dark: boolean; wet: number; /** both blinkers, after a crash */ hazard?: boolean; /** the player drives with the beacon on */ beacon?: boolean }

const VEHICLES = 160;
export const VEHICLE_LEVELS: Levels = { far: [8, 32], end: 420 };
/** For what is wider than a street and flies above it: there is one of it, and it is looked at from far away. */
const GIANT_M = 12, GIANT = [13, 48] as const;
/** The same share of the picture for everything longer than a car: a bus keeps its details twice as far. end: distance the asset list asks for. */
export const levelsFor = (span: number, end = 0): Levels => { const k = Math.max(1, Math.min(3.5, span / 4.8)); return { far: (span > GIANT_M ? GIANT : VEHICLE_LEVELS.far).map((d) => d * k), end: Math.max(VEHICLE_LEVELS.end * k, end) }; };
/** How far the drawn body tips on its springs beyond the rigid one, radians, and how much of that every m/s^2 asks for. */
const LIFT = 0.062, DIVE = 0.08, SWAY = 0.085, PER_AHEAD = 0.0108, PER_SIDE = 0.0112;
/** A blow rocks the body, rad/s for every m/s, and at most. */
const ROCK = 0.15, ROCK_MOST = 2.4;
/** Cars closer than this show every tremor of their damage, metres. */
const CLOSE = 130;
/** Where a lamp that no longer burns is put, metres below its car. */
const GONE = 500;
/** Seconds of one half of a blinker cycle. */
const BLINK_S = 0.36;
/** A car that has stood this long with the way blocked warns the others, seconds. */
const STUCK_S = 4;
/** One round of the beacon, seconds. Two flashes on each side in that time stay under three flashes a second, both colours counted. */
export const BEACON_S = 1.5;
const flash = (x: number, tau: number): number => x < 0 ? 0 : Math.min(1, x / 0.02) * Math.exp(-Math.max(0, x - 0.05) / tau);
/** What the beacon shows: above 0 the red half on the left, below 0 the blue one on the right. A pair of flashes each, sharp at first and then fading. */
export function beaconAt(t: number): number {
  const u = ((finite(t) / BEACON_S) % 1 + 1) % 1, half = u < 0.5 ? 1 : -1, x = (u % 0.5) * BEACON_S; return half * Math.max(flash(x, 0.055), flash(x - 0.26, 0.13));
}
/** How far the brake lamps of the player's vehicle are on. The pedals change places when it rolls backwards, as in src/physics/vehicle.ts. */
export function brakeLamp(ahead: number, throttle: number, brake: number): number {
  if (!Number.isFinite(ahead)) return 0;
  if (ahead < -0.5) return limit(throttle, 0, 1);
  if (Math.abs(ahead) < 0.5) return finite(throttle) > 0 || finite(brake) > 0 && ahead < 0.05 ? 0 : 1;
  return limit(brake, 0, 1);
}
const linear = (c: number, s: number): number => { const v = ((c >> s) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const ease = (from: number, to: number, tau: number, dt: number): number => to + (from - to) * Math.exp(-dt / tau);

const DOOR_OPEN = 1.05;
const finite = (v: number): number => Number.isFinite(v) ? v : 0;
const limit = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, finite(v)));
const glow = (from: number, on: boolean, dt: number): number => ease(from, on ? 1 : 0, on ? 0.012 : 0.03, dt);
/** A frame can straddle the switch. Integrate each part of it at its own brightness. */
function blink(from: number, clock: number, dt: number): number {
  const on = clock < BLINK_S, remaining = (on ? BLINK_S : 2 * BLINK_S) - clock;
  if (dt <= remaining) return glow(from, on, dt);
  return glow(glow(from, on, remaining), !on, dt - remaining);
}

/** Exact damped oscillator for a constant load over dt. Decay is half the viscous damping coefficient. */
function spring(out: Float64Array, value: number, speed: number, target: number, stiffness: number, decay: number, dt: number): void {
  const x = value - target;
  if (Math.abs(x) + Math.abs(speed) < 1e-7) { out[0] = target; out[1] = 0; return; }
  const w = Math.sqrt(stiffness - decay * decay), fade = Math.exp(-decay * dt);
  const a = Math.cos(w * dt) * fade, b = Math.sin(w * dt) * fade / w;
  out[0] = target + x * a + (speed + decay * x) * b;
  out[1] = speed * a - (stiffness * x + decay * speed) * b;
}

/** Match the world height of each hub before the extra body motion. The YXZ rotation's middle row
 * is independent of yaw. Near a rollover the suspension axis is horizontal, so keep physical travel. */
function supportWheels(c: CarState, v: Visual, m: VehicleModel): void {
  if (c.dive === 0 && c.sway === 0 && c.heave === 0) { c.springs.set(c.rest); return; }
  const pitch = v.pitch + c.dive, roll = v.roll + c.sway;
  const cp = Math.cos(pitch), up = cp * Math.cos(roll), base = Math.cos(v.pitch);
  if (up < 0.4) { c.springs.set(c.rest); return; }
  const dx = base * Math.sin(v.roll) - cp * Math.sin(roll), dy = base * Math.cos(v.roll) - up;
  const dz = Math.sin(pitch) - Math.sin(v.pitch);
  for (let i = 0; i < 4; i++) {
    const hub = i < 2 ? m.hubFront : m.hubRear, x = i % 2 ? -hub.x : hub.x;
    const shift = (x * dx + (hub.y + c.rest[i]) * dy + hub.z * dz - c.heave) / up;
    c.springs[i] = c.rest[i] + limit(shift, -0.4, 0.4);
  }
}

/** What is made of sheet metal. Drones, the eagle and the office chair are not. */
const bends = (key: string): boolean => key !== 'drone' && key !== 'eagle' && key !== 'officeChair';
/** True for a lamp of the model whose glass is gone. src/actors/beams.ts asks for the place of every lamp it lights, and gets one below the street for these. */
export function smashed(m: Pick<VehicleModel, 'headlamps' | 'tailLamps' | 'spots'>, broken: number, p: Readonly<{ x: number; y: number; z: number }>): boolean {
  const q = p as Vector3; if (broken & (p.x < 0 ? Lens.HeadLeft : Lens.HeadRight) && p.z < 0 && (m.headlamps.includes(q) || m.spots.left.includes(q) || m.spots.right.includes(q))) return true;
  return (broken & (p.x < 0 ? Lens.TailLeft : Lens.TailRight)) !== 0 && p.z > 0 && (m.tailLamps.includes(q) || m.spots.reverse.includes(q) || m.spots.left.includes(q) || m.spots.right.includes(q));
}

export class Traffic {
  readonly root = new Group();
  readonly stats = { vehicles: 0, levels: [0, 0, 0], triangles: 0 };
  readonly record = new StorageBufferAttribute(new Float32Array(VEHICLES * CAR_REC * 4), 4);
  private readonly kits = new Map<string, VehicleKit>();
  private readonly batches: VehicleKit[] = [];
  private readonly wearRanges = Array.from({ length: VEHICLES }, (_, i) => ({ start: i * WEAR_REC * 4, count: WEAR_REC * 4 }));
  private readonly free: number[] = [];
  private readonly states = new Map<Visual, CarState>();
  private readonly pool: CarState[] = [];
  private readonly levelOf = new Int8Array(VEHICLES).fill(-1); private readonly oldLevel = new Int8Array(VEHICLES).fill(-1); private readonly fade = new Float32Array(VEHICLES).fill(1); private readonly fresh = new Uint8Array(VEHICLES);
  private readonly local = new Vector3();
  private readonly response = new Float64Array(2);
  private readonly q = new Float32Array(4);
  /** Damage of every slot, see writeWear in ./vehicle_model.ts. */ readonly wear = new StorageBufferAttribute(new Float32Array(VEHICLES * WEAR_REC * 4), 4);
  readonly fx: VehicleDamageFx; /** what physics remembers about every car it has seen hit */ private book: DamageBook | null = null;
  /** the vehicle that is being placed, for points the effects ask about */ private placing: CarState | null = null; private dt = 0; private clock = 0; private dark = false; private torn = 0;
  constructor(scene: Scene) { this.root.name = 'traffic'; scene.add(this.root); this.fx = new VehicleDamageFx(this.root, (v, p, out) => this.toWorld(v, this.placing!, p, out)); for (let i = VEHICLES - 1; i >= 0; i--) this.free.push(i); }

  has(key: string): boolean { return this.kits.has(key); }
  kit(key: string): VehicleKit | null { return this.kits.get(key) ?? null; }
  /** Makes a model drawable for an archetype. Several archetypes may share one model file, but not one kit: their paints differ. */
  add(key: ArchetypeKey, choice: ModelChoice, model: VehicleModel, end = 0): void {
    const shadows: { shadow: ShadowMesh; level: number }[] = [], kit: VehicleKit = { reach: levelsFor(model.span, end), choice, model, shadows, counts: model.levels.map(() => 0), meshes: model.levels.flatMap((buckets, level) => buckets.map((b) => {
      const far = level === model.levels.length - 1, canDent = !model.twoWheeler && bends(key), material = vehicleMaterial(this.record, model, b, level, far, canDent); if (canDent) dentable(material, this.wear, this.record, CAR_REC, model, b, far); const mesh = new Mesh(b.geometry, material); mesh.name = 'traffic ' + key + level + (b.glass ? ' glass' : ''); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.visible = false; mesh.matrixAutoUpdate = false; if (b.glass) mesh.renderOrder = 2; this.root.add(mesh); if (!b.glass && (level > 0 || model.levels.length === 1 || model.entryDoor)) shadows.push({ shadow: new ShadowMesh(b.geometry, mesh.material as MeshStandardNodeMaterial, mesh.name, this.root), level });
      return { mesh, list: (b.geometry.getAttribute('aSlot') as InstancedBufferAttribute).array as Uint32Array, level, range: { start: 0, count: 0 } };
    })) };
    this.kits.set(key, kit); this.batches.push(kit);
  }
  enter(v: Visual): void {
    const c = this.pool.pop() ?? { kit: null, slot: -1, front: 0, rear: 0, steer: 0, stand: 0, door: 0, hinge: 0, heave: 0, heaveV: 0, airborne: false, hazard: false, owner: null, stroke: 0, springs: new Float32Array(4), rest: new Float32Array(4), lastFront: 0, lastRear: 0, hadPhysics: false, head: 0, tail: 0, brake: 0, reverse: 0, signal: 0, signalS: 0, clock: 0, blinkL: 0, blinkR: 0, stuck: 0, beacon: 0, run: 0, dive: 0, sway: 0, diveV: 0, swayV: 0, paint: 0, dirt: 0, damage: null, worn: -1, set: 1, hitS: 99, felt: 0, hood: 0, hoodV: 0, lit: 0, trace: createTrace(), tint: [0, 0, 0] };
    c.kit = null; c.slot = -1; c.front = finite(v.seed) * 6; c.rear = finite(v.seed2) * 6; c.steer = c.stand = c.door = c.hinge = c.heave = c.heaveV = c.head = c.tail = c.brake = c.reverse = c.signal = c.signalS = c.blinkL = c.blinkR = c.stuck = c.beacon = c.run = c.dive = c.sway = c.diveV = c.swayV = c.hood = c.hoodV = c.lit = c.felt = 0; c.damage = null; c.worn = -1; c.set = 1; c.hitS = 99; resetTrace(c.trace); c.springs.fill(0); c.rest.fill(0); c.owner = null; c.stroke = 0; c.airborne = c.hazard = c.hadPhysics = false; c.clock = finite(v.seed) * BLINK_S * 2; c.dirt = finite(v.seed2) ** 2 * 0.8; this.states.set(v, c);
  }
  leave(v: Visual): void { const c = this.states.get(v); if (!c) return; if (c.slot >= 0) this.free.push(c.slot); this.states.delete(v); c.owner = null; this.pool.push(c); }
  stateOf(v: Visual): CarState | null { return this.states.get(v) ?? null; }
  begin(): void { this.torn = 0; this.dark = false; this.wear.clearUpdateRanges(); if (this.states.size === 0 && this.fx.marks > 0) this.fx.clear(); for (const k of this.batches) { k.counts.fill(0); for (const x of k.shadows) x.shadow.begin(); } this.stats.vehicles = this.stats.triangles = 0; this.stats.levels.fill(0); }

  place(v: Visual, drive: Drive, dt: number, frustum: Frustum, scale: number): CarState | null {
    if (!Number.isFinite(v.x + v.y + v.z + v.yaw + v.pitch + v.roll + v.distance)) return null;
    dt = limit(dt, 0, 0.1);
    const wet = limit(drive.wet, 0, 1);
    const c = this.states.get(v); if (!c) return null;
    c.kit ??= this.kits.get(v.key) ?? null; if (!c.kit) return null;
    const { model } = c.kit, rec = this.record.array as Float32Array;
    if (c.slot < 0) { const s = this.free.pop(); if (s === undefined) return null; c.slot = s; this.levelOf[s] = this.oldLevel[s] = -1; this.fresh[s] = 1; this.colour(c, v, rec); }
    const w = wreckable(drive.controller); if (w) { this.book = w.book; c.damage = w.damage; } else if (c.damage === null && this.book) c.damage = this.book.get(v.id);
    this.dt = dt; if (drive.dark) this.dark = true; this.feel(c, v, w, dt); this.move(c, v, drive, model, dt); this.placing = c; if (bends(v.key)) this.fx.car(v, model, c.trace, drive.controller, w, c.damage, c.tint, wet, dt);
    // Coarse meshes weld the doors shut. Use the articulated outline for nearby boarding and its shadow.
    const opening = c.hinge > 0 && v.distance < 18;
    const slot = c.slot, level0 = this.levelOf[slot]!, level = opening ? 0 : selectLevel(v.distance, level0, c.kit.reach, scale);
    if (level < 0) { this.levelOf[slot] = this.oldLevel[slot] = -1; this.fresh[slot] = 1; return c; }
    const inside = frustum.sees(v.x, v.y + 1, v.z, Math.max(4, model.span / 2 + 1.5)); if (!inside && v.distance > 26) { this.levelOf[slot] = level; this.oldLevel[slot] = -1; this.fresh[slot] = 1; return c; }
    if (level !== level0) { this.oldLevel[slot] = level0; this.fade[slot] = level0 < 0 ? 1 : 0; this.levelOf[slot] = level; }
    const f = this.fade[slot] = Math.min(1, this.fade[slot]! + dt / FADE_S), o = slot * CAR_REC * 4; for (let i = 0; i < 16; i++) rec[o + 16 + i] = rec[o + i]!;
    turn(this.q, v.yaw, v.pitch + c.dive, v.roll + c.sway); rec[o] = v.x; rec[o + 1] = v.y + c.heave; rec[o + 2] = v.z; rec[o + 3] = DOOR_OPEN * c.hinge * c.hinge * (3 - 2 * c.hinge); rec.set(this.q, o + 4); rec[o + 8] = c.front; rec[o + 9] = c.rear; rec[o + 10] = c.steer; rec[o + 11] = c.stand; rec.set(c.springs, o + 12);
    this.show(c, v, slot);
    // The wheel angles stay small numbers; both frames are moved together so that motion vectors do not jump.
    if (this.fresh[slot]) { for (let i = 0; i < 16; i++) rec[o + 16 + i] = rec[o + i]!; this.fresh[slot] = 0; }
    rec[o + 32] = c.lit; rec[o + 33] = c.tail; rec[o + 34] = c.brake; rec[o + 35] = c.reverse; rec[o + 36] = c.blinkL; rec[o + 37] = c.blinkR; rec[o + 38] = c.beacon; rec[o + 39] = wet; rec[o + 47] = c.run;
    const cast = opening ? 0 : shadowLevel(level, model.levels.length); for (const x of c.kit.shadows) if (x.level === cast) x.shadow.push(slot); if (!inside) return c;
    this.push(c.kit, level, slot, f, 0); if (f < 1 && this.oldLevel[slot]! >= 0) this.push(c.kit, this.oldLevel[slot]!, slot, f, 1); this.stats.vehicles++; this.stats.levels[level]!++; return c;
  }
  /** Takes up new blows: the body rocks on its springs, and the bonnet flaps on its hinge. */
  private feel(c: CarState, v: Visual, w: Wreckable | null, dt: number): void {
    const { damage } = c; c.hitS += dt; if (!damage || damage.version === 0) return;
    if (c.felt > damage.serial) c.felt = 0;
    if (c.felt < damage.serial) {
      // A car that comes into view with old damage shows it at once and does not rock.
      if (v.age > 0.2 || w) for (let n = Math.max(c.felt, damage.serial - 3); n < damage.serial;) { const i = damage.impact(++n); if (!i) continue; const k = Math.min(ROCK_MOST, i.blow * ROCK); c.diveV = Math.max(-ROCK_MOST, Math.min(ROCK_MOST, c.diveV - i.pz * k)); c.swayV = Math.max(-ROCK_MOST, Math.min(ROCK_MOST, c.swayV + i.px * k)); c.hoodV += i.blow * 0.5; c.hitS = 0; c.set = 0.7; }
      c.felt = damage.serial;
    }
    c.set += (1 - c.set) * (1 - Math.exp(-dt / 0.035));
    if (damage.hood > 0) {
      // The latch is gone: air lifts it, and the road shakes it. It never closes again.
      const wind = limit(v.speed / 16, 0, 1), t = this.clock, want = damage.hood * HOOD_OPEN * (0.8 + 0.35 * wind + wind * (0.13 * Math.sin(t * 21 + c.paint) + 0.09 * Math.sin(t * 34.7))) + limit(-v.accel * 0.006, -0.08, 0.08) * damage.hood;
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); c.hoodV += ((want - c.hood) * 260 - c.hoodV * 9) * h; c.hood += c.hoodV * h; if (c.hood < 0) { c.hood = 0; c.hoodV = Math.abs(c.hoodV) * 0.35; } if (c.hood > HOOD_OPEN * 1.4) { c.hood = HOOD_OPEN * 1.4; c.hoodV = 0; } }
    } else c.hood = c.hoodV = 0;
  }
  /** Sends the damage of a slot to the graphics card when it has changed or is close enough to be seen shaking. */
  private show(c: CarState, v: Visual, slot: number): void {
    const { damage } = c, version = damage?.version ?? 0; if (c.worn === version && (version === 0 || (v.distance > CLOSE && c.set > 0.995))) return;
    writeWear(this.wear.array as Float32Array, slot, damage, c.set, c.hood, this.clock); c.worn = version; this.torn++; this.wear.updateRanges.push(this.wearRanges[slot]);
  }
  private push(k: VehicleKit, level: number, slot: number, fade: number, inverse: 0 | 1): void {
    const n = k.counts[level]!, word = (slot | (Math.round(fade * 255) << 16) | (inverse << 24)) >>> 0; for (const m of k.meshes) if (m.level === level) m.list[n] = word; k.counts[level] = n + 1; this.stats.triangles += k.model.triangles[level]!;
  }
  private colour(c: CarState, v: Visual, rec: Float32Array): void {
    const list = LIVERY[v.key as ArchetypeKey] ?? c.kit!.model.paints, p = list[Math.floor(limit(v.seed, 0, 1) * list.length) % list.length]!, o = c.slot * CAR_REC * 4, k = 0.92 + finite(v.seed2) * 0.16; c.paint = p; c.worn = -1;
    for (let i = 0; i < 3; i++) {
      const channel = linear(p, 16 - i * 8);
      rec[o + 40 + i] = c.tint[i] = Math.min(1, channel * k); rec[o + 44 + i] = channel * 0.55;
    }
    rec[o + 43] = c.dirt;
  }
  /** Preserve wheel phase across a change of owner. Physics already accounts for skidding and locked wheels. */
  private wheels(c: CarState, v: Visual, d: Drive, m: VehicleModel, dt: number): void {
    const w = d.controller?.wheels, two = m.twoWheeler;
    if (w && w.length >= (two ? 2 : 4)) {
      const front = two ? w[0].spin : (w[0].spin + w[1].spin) / 2;
      const rear = two ? w[1].spin : (w[2].spin + w[3].spin) / 2;
      const valid = Number.isFinite(front) && Number.isFinite(rear);
      const same = c.hadPhysics && c.owner === d.controller;
      if (valid && same) {
        c.front += front - c.lastFront; c.rear += rear - c.lastRear;
      }
      if (valid) { c.lastFront = front; c.lastRear = rear; }
      const steer = two ? w[0].steer : (w[0].steer + w[1].steer) / 2;
      c.steer = limit(steer, -0.85, 0.85);
      let compression = 0;
      for (let i = 0; i < 4; i++) {
        const wheel = w[two ? i >> 1 : i], travel = limit(wheel.suspension, -0.35, 0.35);
        compression += travel;
        c.rest[i] = same ? ease(c.rest[i], travel, 0.025, dt) : travel;
      }
      // A sudden shortening of the springs over a kerb pushes the sprung mass upwards.
      const rise = compression - c.stroke;
      c.stroke = compression;
      if (same && !c.airborne && rise > 0.12 && dt > 0) c.heaveV += Math.min(0.35, rise * 0.75);
      c.hadPhysics = valid; c.owner = d.controller;
    } else {
      c.hadPhysics = false; c.owner = null;
      const roll = m.wheelRadius > 0.001 ? finite(v.moved) / m.wheelRadius : 0;
      c.front += roll; c.rear += roll;
      const ahead = finite(v.ahead), speed = Math.max(1.2, Math.abs(ahead)) * (ahead < 0 ? -1 : 1);
      const want = v.speed > 0.4 ? Math.atan(m.wheelBase * finite(v.turn) / speed) : 0;
      c.steer = ease(c.steer, limit(want, -0.62, 0.62), 0.12, dt);
      for (let i = 0; i < 4; i++) c.rest[i] = ease(c.rest[i], 0, 0.035, dt);
    }
    if (Math.abs(c.front) > 1000) c.front %= Math.PI * 2;
    if (Math.abs(c.rear) > 1000) c.rear %= Math.PI * 2;
    c.stand = ease(c.stand, two && !d.occupied ? 1.2 : 0, 0.15, dt);
  }

  private suspension(c: CarState, v: Visual, d: Drive, m: VehicleModel, dt: number): void {
    const g = d.controller?.feel, air = !!g && g.airS > 0.05, two = m.twoWheeler;
    const side = finite(v.turn) * finite(v.ahead), soft = Math.min(1.25, 0.75 + m.span / 14);
    const dive = g ? limit(g.accelAhead * PER_AHEAD * soft, -DIVE, LIFT) : limit(v.accel * 0.0055, -0.045, 0.034);
    const sway = g ? limit(g.accelSide * PER_SIDE * soft, -SWAY, SWAY) : limit(-side * 0.0052, -0.04, 0.04);
    const out = this.response;
    spring(out, c.dive, c.diveV, air || two ? 0 : dive, 95, 4.5, dt);
    c.dive = out[0]; c.diveV = out[1];
    if (two) {
      // Rapier owns the entire bank. The traffic simulation may already have supplied some or all of it.
      const max = v.key === 'kickboard' ? 0.43 : 0.55;
      const bank = !g && d.occupied && v.speed > 0.6 ? limit(Math.atan(side / WORLD_GRAVITY), -max, max) : 0;
      const extra = bank > 0 ? limit(bank - v.roll, 0, bank) : limit(bank - v.roll, bank, 0);
      c.sway = g ? 0 : ease(c.sway, extra, 0.12, dt);
      c.swayV = 0;
    } else {
      spring(out, c.sway, c.swayV, air ? 0 : sway, 85, 4.25, dt);
      c.sway = out[0]; c.swayV = out[1];
    }

    // Shock fades over several ticks. Apply it only on the transition back to the road.
    if (g && c.airborne && !air && dt > 0) c.heaveV -= limit(g.shock * 0.16, 0, 1.3);
    c.airborne = air;
    if (!g && bends(v.key) && dt > 0) {
      const dy = finite(v.y - v.py);
      // Reject teleports and continuous grades. A step raises the axles before the body follows.
      if (Math.abs(dy) < 0.4 && Math.abs(dy) > Math.max(0.025, Math.abs(v.moved) * 0.27)) c.heaveV -= dy * 7;
    }
    spring(out, c.heave, limit(c.heaveV, -1.4, 1.4), 0, 180, 5.5, dt);
    c.heave = limit(out[0], -0.085, 0.065); c.heaveV = out[1];
    supportWheels(c, v, m);
  }

  /** Hero writes the desired opening after traffic is placed. Consume it once so a lost rider cannot leave a door open. */
  private move(c: CarState, v: Visual, d: Drive, m: VehicleModel, dt: number): void {
    this.wheels(c, v, d, m, dt);
    this.suspension(c, v, d, m, dt);
    const request = m.entryDoor && v.speed < 4 ? limit(c.door / DOOR_OPEN, 0, 1) : 0;
    c.door = 0;
    c.hinge += limit(request - c.hinge, -dt / 0.28, dt / 0.24);
    this.lamps(c, v, d, dt);
  }

  private lamps(c: CarState, v: Visual, d: Drive, dt: number): void {
    const running = d.occupied && v.behaviour !== Behaviour.Parked, lit = running && d.dark ? 1 : 0;
    c.lit = ease(c.lit, lit, 0.05, dt); c.head = c.lit * this.burning(c); c.tail = ease(c.tail, lit, 0.05, dt);
    const shock = d.hazard === true && d.controller !== null && c.hitS < 6;
    const slowing = !d.controller && v.ahead > 0.5 && v.accel < -2.5;
    const brake = shock || slowing || (v.flags & AgentFlag.Braking) !== 0 ? 1 : limit(d.braking, 0, 1);
    c.brake = ease(c.brake, running ? brake : 0, 0.035, dt);
    c.reverse = ease(c.reverse, running && v.ahead < -0.3 ? 1 : 0, 0.05, dt);
    c.run = ease(c.run, running ? 1 : 0, 0.05, dt);
    c.beacon = (v.flags & AgentFlag.Beacon) !== 0 || d.beacon === true ? beaconAt(v.age + v.seed * BEACON_S) : 0;

    c.stuck = running && v.speed < 0.2 && v.behaviour === Behaviour.Blocked ? c.stuck + dt : 0;
    const hazard = d.hazard === true || c.stuck > STUCK_S;
    if (hazard !== c.hazard) { c.clock = 0; c.hazard = hazard; }
    if (!running || hazard) { c.signal = c.signalS = 0; }
    else if (v.speed > 0.6 && v.speed < 11 && Math.abs(finite(v.turn)) > 0.16) {
      const side = v.turn > 0 ? -1 : 1;
      if (side !== c.signal) c.clock = 0;
      c.signal = side; c.signalS = 1.1;
    } else if (c.signalS > 0 && (c.signalS -= dt) <= 0) c.signal = 0;
    if (hazard) c.blinkL = c.blinkR = blink(Math.max(c.blinkL, c.blinkR), c.clock, dt);
    else {
      c.blinkL = c.signal < 0 ? blink(c.blinkL, c.clock, dt) : glow(c.blinkL, false, dt);
      c.blinkR = c.signal > 0 ? blink(c.blinkR, c.clock, dt) : glow(c.blinkR, false, dt);
    }
    c.clock = (c.clock + dt) % (BLINK_S * 2);
  }
  /** Share of the headlamps that still burn. */
  private burning(c: CarState): number { const d = c.damage; return !d || d.version === 0 ? 1 : (d.lamp(Lens.HeadLeft, this.clock) + d.lamp(Lens.HeadRight, this.clock)) / 2; }
  end(): void {
    let any = false; this.clock = (this.clock + this.dt) % 3600; this.fx.end(this.dt, this.dark); if (this.torn > 0) this.wear.needsUpdate = true;
    for (const k of this.batches) for (const x of k.shadows) if (x.shadow.end()) any = true;
    for (const k of this.batches) for (const m of k.meshes) {
      const n = k.counts[m.level], g = m.mesh.geometry as import('three/webgpu').InstancedBufferGeometry;
      g.instanceCount = n; m.mesh.visible = n > 0;
      if (n === 0) continue;
      any = true;
      const at = g.getAttribute('aSlot') as InstancedBufferAttribute;
      m.range.count = n; at.updateRanges[0] = m.range; at.needsUpdate = true;
    }
    if (any) this.record.needsUpdate = true;
  }
  /** Rotate a point about the model's inclined steering axis just like the fork joint in the vertex shader. */
  steerPoint(c: CarState, p: Vector3): Vector3 {
    const fork = c.kit!.model.fork;
    return p.sub(fork.pivot).applyAxisAngle(fork.axis, c.steer).add(fork.pivot);
  }
  /** A point of the model in the world, for lamps and riders. */
  toWorld(v: Visual, c: CarState, p: Readonly<{ x: number; y: number; z: number }>, out: Vector3): Vector3 {
    const m = c.kit?.model;
    if (c.damage?.broken && m && smashed(m, c.damage.broken, p)) return out.set(v.x, v.y - GONE, v.z);
    if (m?.twoWheeler && ((m.forkLamp && m.headlamps.includes(p as Vector3)) || m.grips?.includes(p as Vector3))) {
      p = this.steerPoint(c, this.local.copy(p));
    }
    turn(this.q, v.yaw, v.pitch + c.dive, v.roll + c.sway);
    const q = this.q, x = q[0], y = q[1], z = q[2], w = q[3];
    const tx = 2 * (y * p.z - z * p.y), ty = 2 * (z * p.x - x * p.z), tz = 2 * (x * p.y - y * p.x);
    return out.set(p.x + w * tx + y * tz - z * ty + v.x, p.y + w * ty + z * tx - x * tz + v.y + finite(c.heave), p.z + w * tz + x * ty - y * tx + v.z);
  }
  clear(): void { for (const v of [...this.states.keys()]) this.leave(v); this.fx.clear(); this.book = null; }
  dispose(): void { this.fx.dispose(); this.root.removeFromParent(); for (const k of this.batches) for (const x of k.shadows) x.shadow.dispose(); for (const k of this.batches) for (const m of k.meshes) { m.mesh.geometry.dispose(); (m.mesh.material as MeshStandardNodeMaterial).dispose(); } this.kits.clear(); this.batches.length = 0; }
}
export const isVehicle = (v: Visual): boolean => v.kind === EntityKind.Vehicle || v.kind === EntityKind.Animal || v.kind === EntityKind.Boss || v.kind === EntityKind.Prop || v.key === 'drone';
