import { Group, Mesh, StorageBufferAttribute, Vector3 } from 'three/webgpu';
import type { InstancedBufferAttribute, MeshStandardNodeMaterial, Scene } from 'three/webgpu';
import { EntityKind } from '../contracts/entity.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import type { VehicleController } from '../contracts/physics.ts';
import { AgentFlag } from '../contracts/sim.ts';
import { Behaviour, wrap } from './agents.ts';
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
  /** spin the physics reported last, to add only what changed */ lastFront: number; lastRear: number; hadPhysics: boolean;
  /** 0..1 */ head: number; tail: number; brake: number; reverse: number;
  /** -1 left, 1 right, 0 off; seconds left */ signal: number; signalS: number; clock: number;
  /** light of both blinkers, 0..1 */ blinkL: number; blinkR: number; /** seconds it has stood with the way blocked */ stuck: number; /** what the beacon shows, see beaconAt */ beacon: number; /** 1 while somebody drives it: the daytime lights are on */ run: number;
  /** sway of the body on its springs, radians */ dive: number; sway: number; /** rad/s of both, for the body on its springs */ diveV: number; swayV: number; paint: number; dirt: number;
  /** what crashes left, also while the simulation has the vehicle */ damage: VehicleDamage | null; /** its version as last drawn, 0..1 how far the metal has given way, and seconds since the last blow */ worn: number; set: number; hitS: number; /** blows the springs have felt */ felt: number;
  /** bonnet, radians and rad/s */ hood: number; hoodV: number; /** headlamps as they are switched, before broken ones are taken off */ lit: number; readonly trace: Trace; readonly tint: [number, number, number];
}
export interface VehicleKit { readonly choice: ModelChoice; readonly model: VehicleModel; readonly meshes: { mesh: Mesh; list: Uint32Array; level: number }[]; readonly shadows: { shadow: ShadowMesh; level: number }[]; readonly counts: number[]; readonly reach: Levels }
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
/** What the beacon shows: above 0 the red half on the left, below 0 the blue one on the right. A pair of flashes each, sharp at first and then fading. */
export function beaconAt(t: number): number {
  const u = ((t / BEACON_S) % 1 + 1) % 1, half = u < 0.5 ? 1 : -1, x = (u % 0.5) * BEACON_S, flash = (at: number, tau: number): number => (x < at ? 0 : Math.min(1, (x - at) / 0.02) * Math.exp(-Math.max(0, x - at - 0.05) / tau)); return half * Math.max(flash(0, 0.055), flash(0.26, 0.13));
}
/** How far the brake lamps of the player's vehicle are on. The pedals change places when it rolls backwards, as in src/physics/vehicle.ts. */
export function brakeLamp(ahead: number, throttle: number, brake: number): number { if (ahead < -0.5) return throttle > 0 ? throttle : 0; if (Math.abs(ahead) < 0.5) return throttle > 0 || brake > 0 && ahead < 0.05 ? 0 : 1; return brake; }
const linear = (c: number, s: number): number => { const v = ((c >> s) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const ease = (from: number, to: number, tau: number, dt: number): number => to + (from - to) * Math.exp(-dt / tau);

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
  private readonly free: number[] = [];
  private readonly states = new Map<Visual, CarState>();
  private readonly pool: CarState[] = [];
  private readonly levelOf = new Int8Array(VEHICLES).fill(-1); private readonly oldLevel = new Int8Array(VEHICLES).fill(-1); private readonly fade = new Float32Array(VEHICLES).fill(1); private readonly fresh = new Uint8Array(VEHICLES);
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
      const far = level === model.levels.length - 1, canDent = !model.twoWheeler && bends(key), material = vehicleMaterial(this.record, model, b, level, far, canDent); if (canDent) dentable(material, this.wear, this.record, CAR_REC, model, b, far); const mesh = new Mesh(b.geometry, material); mesh.name = 'traffic ' + key + level + (b.glass ? ' glass' : ''); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.visible = false; mesh.matrixAutoUpdate = false; if (b.glass) mesh.renderOrder = 2; this.root.add(mesh); if (!b.glass && (level > 0 || model.levels.length === 1)) shadows.push({ shadow: new ShadowMesh(b.geometry, mesh.material as MeshStandardNodeMaterial, mesh.name, this.root), level });
      return { mesh, list: (b.geometry.getAttribute('aSlot') as InstancedBufferAttribute).array as Uint32Array, level };
    })) };
    this.kits.set(key, kit);
  }
  enter(v: Visual): void {
    const c = this.pool.pop() ?? { kit: null, slot: -1, front: 0, rear: 0, steer: 0, stand: 0, door: 0, springs: new Float32Array(4), rest: new Float32Array(4), lastFront: 0, lastRear: 0, hadPhysics: false, head: 0, tail: 0, brake: 0, reverse: 0, signal: 0, signalS: 0, clock: 0, blinkL: 0, blinkR: 0, stuck: 0, beacon: 0, run: 0, dive: 0, sway: 0, diveV: 0, swayV: 0, paint: 0, dirt: 0, damage: null, worn: -1, set: 1, hitS: 99, felt: 0, hood: 0, hoodV: 0, lit: 0, trace: createTrace(), tint: [0, 0, 0] };
    c.kit = null; c.slot = -1; c.front = v.seed * 6; c.rear = v.seed2 * 6; c.steer = c.stand = c.door = c.head = c.tail = c.brake = c.reverse = c.signal = c.signalS = c.blinkL = c.blinkR = c.stuck = c.beacon = c.run = c.dive = c.sway = c.diveV = c.swayV = c.hood = c.hoodV = c.lit = c.felt = 0; c.damage = null; c.worn = -1; c.set = 1; c.hitS = 99; resetTrace(c.trace); c.springs.fill(0); c.hadPhysics = false; c.clock = v.seed * BLINK_S * 2; c.dirt = v.seed2 ** 2 * 0.8; this.states.set(v, c);
  }
  leave(v: Visual): void { const c = this.states.get(v); if (!c) return; if (c.slot >= 0) this.free.push(c.slot); this.states.delete(v); this.pool.push(c); }
  stateOf(v: Visual): CarState | null { return this.states.get(v) ?? null; }
  begin(): void { this.torn = 0; this.dark = false; this.wear.clearUpdateRanges(); if (this.states.size === 0 && this.fx.marks > 0) this.fx.clear(); for (const k of this.kits.values()) { k.counts.fill(0); for (const x of k.shadows) x.shadow.begin(); } this.stats.vehicles = this.stats.triangles = 0; this.stats.levels.fill(0); }

  place(v: Visual, drive: Drive, dt: number, frustum: Frustum, scale: number): CarState | null {
    const c = this.states.get(v); if (!c) return null;
    c.kit ??= this.kits.get(v.key) ?? null; if (!c.kit) return null;
    const { model } = c.kit, rec = this.record.array as Float32Array;
    if (c.slot < 0) { const s = this.free.pop(); if (s === undefined) return null; c.slot = s; this.levelOf[s] = this.oldLevel[s] = -1; this.fresh[s] = 1; this.colour(c, v, rec); }
    const w = wreckable(drive.controller); if (w) { this.book = w.book; c.damage = w.damage; } else if (c.damage === null && this.book) c.damage = this.book.get(v.id);
    this.dt = dt; if (drive.dark) this.dark = true; this.feel(c, v, drive, w, dt); this.move(c, v, drive, model, dt); this.placing = c; if (bends(v.key)) this.fx.car(v, model, c.trace, drive.controller, w, c.damage, c.tint, drive.wet, dt);
    const slot = c.slot, level0 = this.levelOf[slot]!, level = selectLevel(v.distance, level0, c.kit.reach, scale); if (level < 0) { this.levelOf[slot] = this.oldLevel[slot] = -1; this.fresh[slot] = 1; return c; }
    const inside = frustum.sees(v.x, v.y + 1, v.z, Math.max(4, model.span / 2 + 1.5)); if (!inside && v.distance > 26) { this.levelOf[slot] = level; this.oldLevel[slot] = -1; this.fresh[slot] = 1; return c; }
    if (level !== level0) { this.oldLevel[slot] = level0; this.fade[slot] = level0 < 0 ? 1 : 0; this.levelOf[slot] = level; }
    const f = this.fade[slot] = Math.min(1, this.fade[slot]! + dt / FADE_S), o = slot * CAR_REC * 4; for (let i = 0; i < 16; i++) rec[o + 16 + i] = rec[o + i]!;
    turn(this.q, v.yaw, v.pitch + c.dive, v.roll + c.sway); rec[o] = v.x; rec[o + 1] = v.y; rec[o + 2] = v.z; rec[o + 3] = c.door; rec.set(this.q, o + 4); rec[o + 8] = c.front; rec[o + 9] = c.rear; rec[o + 10] = c.steer; rec[o + 11] = c.stand; rec.set(c.springs, o + 12);
    this.show(c, v, slot);
    // The wheel angles stay small numbers; both frames are moved together so that motion vectors do not jump.
    if (this.fresh[slot]) { for (let i = 0; i < 16; i++) rec[o + 16 + i] = rec[o + i]!; this.fresh[slot] = 0; }
    rec[o + 32] = c.lit; rec[o + 33] = c.tail; rec[o + 34] = c.brake; rec[o + 35] = c.reverse; rec[o + 36] = c.blinkL; rec[o + 37] = c.blinkR; rec[o + 38] = c.beacon; rec[o + 39] = drive.wet; rec[o + 47] = c.run;
    const cast = shadowLevel(level, model.levels.length); for (const x of c.kit.shadows) if (x.level === cast) x.shadow.push(slot); if (!inside) return c;
    this.push(c.kit, level, slot, f, 0); if (f < 1 && this.oldLevel[slot]! >= 0) this.push(c.kit, this.oldLevel[slot]!, slot, f, 1); this.stats.vehicles++; this.stats.levels[level]!++; return c;
  }
  /** Takes up new blows: the body rocks on its springs, and the bonnet flaps on its hinge. */
  private feel(c: CarState, v: Visual, d: Drive, w: Wreckable | null, dt: number): void {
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
      const wind = Math.min(1, v.speed / 16), t = this.clock, want = damage.hood * HOOD_OPEN * (0.8 + 0.35 * wind + wind * (0.13 * Math.sin(t * 21 + c.paint) + 0.09 * Math.sin(t * 34.7))) + Math.max(-0.08, Math.min(0.08, -v.accel * 0.006)) * damage.hood;
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); c.hoodV += ((want - c.hood) * 260 - c.hoodV * 9) * h; c.hood += c.hoodV * h; if (c.hood < 0) { c.hood = 0; c.hoodV = Math.abs(c.hoodV) * 0.35; } if (c.hood > HOOD_OPEN * 1.4) { c.hood = HOOD_OPEN * 1.4; c.hoodV = 0; } }
    } else c.hood = c.hoodV = 0;
  }
  /** Sends the damage of a slot to the graphics card when it has changed or is close enough to be seen shaking. */
  private show(c: CarState, v: Visual, slot: number): void {
    const { damage } = c, version = damage?.version ?? 0; if (c.worn === version && (version === 0 || (v.distance > CLOSE && c.set > 0.995))) return;
    writeWear(this.wear.array as Float32Array, slot, damage, c.set, c.hood, this.clock); c.worn = version; this.torn++; this.wear.addUpdateRange(slot * WEAR_REC * 4, WEAR_REC * 4);
  }
  private push(k: VehicleKit, level: number, slot: number, fade: number, inverse: 0 | 1): void {
    const n = k.counts[level]!, word = (slot | (Math.round(fade * 255) << 16) | (inverse << 24)) >>> 0; for (const m of k.meshes) if (m.level === level) m.list[n] = word; k.counts[level] = n + 1; this.stats.triangles += k.model.triangles[level]!;
  }
  private colour(c: CarState, v: Visual, rec: Float32Array): void {
    const list = LIVERY[v.key as ArchetypeKey] ?? c.kit!.model.paints, p = list[Math.floor(v.seed * list.length) % list.length]!, o = c.slot * CAR_REC * 4, k = 0.92 + v.seed2 * 0.16; c.paint = p; c.worn = -1;
    [16, 8, 0].forEach((s, i) => { rec[o + 40 + i] = c.tint[i] = Math.min(1, linear(p, s) * k); rec[o + 44 + i] = Math.min(1, linear(p, s) * 0.55); }); rec[o + 43] = c.dirt;
  }
  /** Wheels, steering, springs and lamps from physics when it owns the vehicle, otherwise from how the agent moves. */
  private move(c: CarState, v: Visual, d: Drive, model: VehicleModel, dt: number): void {
    const w = d.controller?.wheels, two = model.twoWheeler;
    if (w && w.length >= 2) {
      const f = w[0]!, r = w[two ? 1 : 2]!, spinF = two ? f.spin : (f.spin + w[1]!.spin) / 2, spinR = two ? r.spin : (r.spin + w[3]!.spin) / 2;
      if (!c.hadPhysics) { c.lastFront = spinF; c.lastRear = spinR; c.hadPhysics = true; for (let i = 0; i < 4; i++) c.rest[i] = two ? w[i < 2 ? 0 : 1]!.suspension : w[i]!.suspension; }
      // Only differences count, so the wheels keep their position when a vehicle changes hands.
      c.front += spinF - c.lastFront; c.rear += spinR - c.lastRear; c.lastFront = spinF; c.lastRear = spinR; c.steer = ease(c.steer, two ? f.steer : (f.steer + w[1]!.steer) / 2, 0.03, dt);
      for (let i = 0; i < 4; i++) c.rest[i] = ease(c.rest[i]!, two ? w[i < 2 ? 0 : 1]!.suspension : w[i]!.suspension, 0.025, dt);
      // The body heaves on its springs: the nose lifts under power, dives under the brakes and rolls out of bends, a little too far each time.
      const g = d.controller!.feel, soft = two ? 0 : Math.min(1.25, 0.75 + model.span / 14), air = g.airS > 0.05 ? 0 : 1, dive = air * Math.max(-DIVE, Math.min(LIFT, g.accelAhead * PER_AHEAD * soft)), sway = air * Math.max(-SWAY, Math.min(SWAY, g.accelSide * PER_SIDE * soft));
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); c.diveV += ((dive - c.dive) * 95 - c.diveV * 9) * h; c.dive += c.diveV * h; c.swayV += ((sway - c.sway) * 85 - c.swayV * 8.5) * h; c.sway += c.swayV * h; }
      // The wheels stay on the road under it.
      const b = model.wheelBase / 2, t = 0.79; for (let i = 0; i < 4; i++) c.springs[i] = c.rest[i]! + (two ? 0 : (i < 2 ? -b : b) * c.dive + (i % 2 ? -t : t) * c.sway);
    } else {
      c.hadPhysics = false; const roll = v.moved / model.wheelRadius; c.front += roll; c.rear += roll;
      const want = v.speed > 0.4 ? Math.atan((model.wheelBase * v.turn) / Math.max(1.2, v.ahead || 1)) : c.steer; c.steer = ease(c.steer, Math.max(-0.62, Math.min(0.62, want)), 0.12, dt);
      // Weight moves forward when braking and outwards in bends; the wheels stay on the road.
      const dive = two ? 0 : Math.max(-0.045, Math.min(0.034, v.accel * 0.0055)), sway = two ? 0 : Math.max(-0.04, Math.min(0.04, v.turn * v.speed * 0.0052)); c.dive = ease(c.dive, dive, 0.22, dt); c.sway = ease(c.sway, -sway, 0.25, dt);
      const h = model.wheelBase / 2, s = 0.79; if (!two) { c.springs[0] = -h * c.dive + s * c.sway; c.springs[1] = -h * c.dive - s * c.sway; c.springs[2] = h * c.dive + s * c.sway; c.springs[3] = h * c.dive - s * c.sway; } else c.springs.fill(0);
    }
    const full = Math.PI * 2; if (Math.abs(c.front) > 1000) c.front -= Math.trunc(c.front / full) * full; if (Math.abs(c.rear) > 1000) c.rear -= Math.trunc(c.rear / full) * full;
    c.stand = ease(c.stand, two && !d.occupied ? 1.2 : 0, 0.15, dt); const running = d.occupied && v.behaviour !== Behaviour.Parked, lit = running && d.dark ? 1 : 0; c.lit = ease(c.lit, lit, 0.05, dt); c.head = c.lit * this.burning(c); c.tail = ease(c.tail, lit, 0.05, dt);
    /* whoever has just been hit stands on the brake */ const shock = d.hazard === true && d.controller !== null && c.hitS < 6 ? 1 : 0; c.brake = ease(c.brake, running ? Math.max(d.braking, shock, (v.flags & AgentFlag.Braking) !== 0 ? 1 : 0) : 0, 0.035, dt); c.reverse = ease(c.reverse, running && v.ahead < -0.3 ? 1 : 0, 0.05, dt);
    // Drivers who turn off have the blinker on; it goes out a moment after the bend.
    c.clock += dt; const rate = wrap(v.turn); if (running && v.speed > 0.6 && v.speed < 11 && Math.abs(rate) > 0.16) { const side = rate > 0 ? -1 : 1; if (side !== c.signal) c.clock = 0; c.signal = side; c.signalS = 1.1; } else if (c.signalS > 0) { c.signalS -= dt; if (c.signalS <= 0) c.signal = 0; }
    c.stuck = running && v.speed < 0.2 && v.behaviour === Behaviour.Blocked ? c.stuck + dt : 0; const hazard = d.hazard === true || c.stuck > STUCK_S, on = (c.clock / BLINK_S) % 2 < 1, glow = (to: boolean, now: number): number => ease(now, to ? 1 : 0, to ? 0.012 : 0.035, dt);
    c.blinkL = glow(on && (hazard || c.signal < 0), c.blinkL); c.blinkR = glow(on && (hazard || c.signal > 0), c.blinkR); c.run = ease(c.run, running ? 1 : 0, 0.05, dt);
    c.beacon = (v.flags & AgentFlag.Beacon) !== 0 || d.beacon === true ? beaconAt(v.age + v.seed * BEACON_S) : 0;
  }
  /** Share of the headlamps that still burn. */
  private burning(c: CarState): number { const d = c.damage; return !d || d.version === 0 ? 1 : (d.lamp(Lens.HeadLeft, this.clock) + d.lamp(Lens.HeadRight, this.clock)) / 2; }
  end(): void {
    let any = false; this.clock = (this.clock + this.dt) % 3600; this.fx.end(this.dt, this.dark); if (this.torn > 0) this.wear.needsUpdate = true;
    for (const k of this.kits.values()) for (const x of k.shadows) if (x.shadow.end()) any = true;
    for (const k of this.kits.values()) for (const m of k.meshes) { const n = k.counts[m.level]!, g = m.mesh.geometry as import('three/webgpu').InstancedBufferGeometry; g.instanceCount = n; m.mesh.visible = n > 0; if (n > 0) { any = true; const at = g.getAttribute('aSlot') as InstancedBufferAttribute; at.clearUpdateRanges(); at.addUpdateRange(0, n); at.needsUpdate = true; } }
    if (any) this.record.needsUpdate = true;
  }
  /** A point of the model in the world, for lamps and riders. */
  toWorld(v: Visual, c: CarState, p: Readonly<{ x: number; y: number; z: number }>, out: Vector3): Vector3 { if (c.damage?.broken && c.kit && smashed(c.kit.model, c.damage.broken, p)) return out.set(v.x, v.y - GONE, v.z); turn(this.q, v.yaw, v.pitch + c.dive, v.roll + c.sway); const q = this.q, x = q[0]!, y = q[1]!, z = q[2]!, w = q[3]!, tx = 2 * (y * p.z - z * p.y), ty = 2 * (z * p.x - x * p.z), tz = 2 * (x * p.y - y * p.x); return out.set(p.x + w * tx + y * tz - z * ty + v.x, p.y + w * ty + z * tx - x * tz + v.y, p.z + w * tz + x * ty - y * tx + v.z); }
  clear(): void { for (const v of [...this.states.keys()]) this.leave(v); this.fx.clear(); this.book = null; }
  dispose(): void { this.fx.dispose(); this.root.removeFromParent(); for (const k of this.kits.values()) for (const x of k.shadows) x.shadow.dispose(); for (const k of this.kits.values()) for (const m of k.meshes) { m.mesh.geometry.dispose(); (m.mesh.material as MeshStandardNodeMaterial).dispose(); } this.kits.clear(); }
}
export const isVehicle = (v: Visual): boolean => v.kind === EntityKind.Vehicle || v.kind === EntityKind.Animal || v.kind === EntityKind.Boss || v.kind === EntityKind.Prop || v.key === 'drone';
