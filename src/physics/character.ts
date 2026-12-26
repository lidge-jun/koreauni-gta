import RAPIER from '@dimforge/rapier3d-compat';
import type { EntityId } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import { forward, yawOf } from '../contracts/math.ts';
import type { CharacterController, CharacterInput, MoveProfile } from '../contracts/physics.ts';
import { CHARACTER_GRAVITY } from '../contracts/physics.ts';
import type { Surface, SurfaceParams } from '../contracts/world.ts';
import { calmFeel, feelAccel, feelFade, feelShock } from './feel.ts';
import type { FeelState, Thrown } from './feel.ts';
import { CHARACTER_PROFILES, COYOTE_S, JUMP_BUFFER_S, RUNNER } from './profiles.ts';
import type { CharacterProfile } from './profiles.ts';
import { createRide } from './ride.ts';
import type { Ride, RideBody } from './ride.ts';
import { castSure, Group, groups, queryGroups, SOLID } from './static.ts';
import { add, addScaled, clamp, isFiniteVec, v3, wrapAngle } from './vec.ts';

/** Gap the controller keeps to every surface, metres. */
const SKIN = 0.02;
const EPS = 1e-6;
const FIND = queryGroups(SOLID | Group.Vehicle | Group.VehicleProxy | Group.PedProxy | Group.Prop);
/** Rides that barge run people over, so people do not stop them. */
const FIND_BARGING = queryGroups(SOLID | Group.Vehicle | Group.VehicleProxy | Group.Prop);
const FIND_PEOPLE = queryGroups(Group.PedProxy);
const FIND_MOVING = queryGroups(Group.Vehicle | Group.VehicleProxy | Group.PedProxy);
const FIND_MOVING_SOLID = queryGroups(Group.Vehicle | Group.VehicleProxy);
const FIND_GROUND = queryGroups(SOLID | Group.Vehicle | Group.VehicleProxy | Group.Prop);
/** Loose things are kicked aside and people are not climbed over. */
const FIND_VAULT = queryGroups(SOLID | Group.Vehicle | Group.VehicleProxy);

/** What the character needs from the physics module. */
export interface CharacterHost {
  readonly world: RAPIER.World;
  surfaceOf(c: RAPIER.Collider, p: Vec3): Surface;
  surfaceParams(s: Surface): SurfaceParams;
  isPedestrian(c: RAPIER.Collider): boolean;
  /** True for loose objects, false for vehicles. */ isProp(b: RAPIER.RigidBody): boolean;
  /** Called when a moving vehicle runs into the character. */
  struck(by: RAPIER.Collider, character: EntityId, impulse: number, at: Vec3): void;
  /** Called when a tiger, chair or skater runs into a person. */
  barged(rider: EntityId, into: RAPIER.Collider, impulse: number, at: Vec3): void;
  /** Called when a ride comes down hard. */
  stomped(at: Vec3, speed: number): void;
  readonly tickCount: number;
  /** Every collider a query can find needs an owner. A character makes a new one each time its height changes. */
  know(c: RAPIER.Collider, id: EntityId): void;
  forget(c: RAPIER.Collider): void;
}

/** Going over a low wall, a bench or a railing with a hand on it. Metres, m/s. */
export const VAULT = {
  /** slowest run that carries the body over */ from: 4.2, /** heights that are neither a step nor a wall */ low: 0.45, high: 1.25,
  /** how far ahead the runner sees the edge: at any speed, and more for every m/s */ near: 0.5, ahead: 0.15,
  /** deepest thing that is cleared in one go; anything deeper is climbed onto */ deep: 1.1, /** gap under the body */ clear: 0.05,
  /** slowest pace over the top */ pace: 4.8, /** share of the speed left afterwards */ keep: 0.94, /** deepest fall behind it */ drop: 3.2, /** seconds it takes at least */ leastS: 0.24,
} as const;
/** Running into something that does not give way. into: speed against the wall, share: how straight it has to be. */
export const SLAM = { into: 5.4, share: 0.78, dazedS: 0.55, keep: 0.28, rebound: 1.6, restS: 1.1 } as const;
/** The last metres per second of a sprint take longer: share of the push at walking speed, and how much of it is gone at full speed. */
const PUSH_FROM = 0.78, PUSH_LOSS = 0.4;
/** Turning at a sprint: m/s above walking speed from which it counts, and share of the grip that is left for a sharp turn. */
const CARVE_FROM = 0.6, CARVE_GRIP = 0.82;
/** Seconds of the smoothing of steps, and of the measured climb that keeps the feet on the stairs meanwhile. */
const STEP_S = 0.06, CLIMB_S = 0.07;

/** What the picture and the sound need to know about a vault. t runs 0..1, top is a height in the world, x and z are where the hand goes. */
export interface Vaulting { t: number; readonly top: number; readonly height: number; readonly x: number; readonly z: number; readonly dirX: number; readonly dirZ: number; /** ends on top of it */ readonly onto: boolean }
interface VaultPath extends Vaulting { readonly from: Vec3; readonly over: Vec3; readonly to: Vec3; readonly rise: number; readonly length: number; readonly seconds: number; readonly exit: number }
/** The last blow against a wall: speed into it and the direction away from it. */
export interface Slam { readonly tick: number; readonly speed: number; readonly x: number; readonly z: number }
/** Ground in front of a sliding or charging body where legs and shoulders are met. */
export interface Sweep { readonly x: number; readonly z: number; readonly dirX: number; readonly dirZ: number; /** metres ahead of the body, behind it and to each side */ readonly ahead: number; readonly behind: number; readonly half: number }
/** What a body on foot can do beyond walking. src/gameplay asks for it and src/actors shows it. */
export interface Athlete {
  readonly vault: Readonly<Vaulting> | null; readonly slam: Readonly<Slam> | null; /** seconds left of reeling from a blow */ readonly dazedS: number;
  /** Set while the body sweeps people off their feet. */ readonly sweep: Sweep | null;
  /** Steps or charges in a direction. through: people do not stop it. slowS: seconds of slow feet, counted from now. */ lunge(dirX: number, dirZ: number, speed: number, seconds: number, slowS: number, through?: boolean): void;
  /** Thrown back at a speed and reeling for a moment. */ stagger(dirX: number, dirZ: number, speed: number): void;
  /** Stands still for a blink and goes on as before. */ hold(seconds: number): void;
  /** A jolt that only the picture and the camera feel, m/s^2 in the world. */ jolt(x: number, z: number): void;
}
/** The athletic side of a body, or null for anything that is not on foot. */
export const athleteOf = (c: CharacterController | null): (CharacterController & Athlete) | null => (c !== null && c.profile === 'foot' && 'lunge' in c ? (c as CharacterController & Athlete) : null);

const IDLE: CharacterInput = { moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false };

export class Character implements CharacterController, Athlete {
  readonly id: EntityId;
  readonly body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  profile: MoveProfile = 'foot';
  grounded = false;
  surface: Surface = 'asphalt';
  velocity: Vec3 = v3(0, 0, 0);
  stamina = 1;
  landingSpeed = 0;
  yaw: number;
  /** False while the character sits in a vehicle or is moved by another writer. */
  active = true;

  private readonly host: CharacterHost;
  private readonly kcc: RAPIER.KinematicCharacterController;
  private input: CharacterInput = { moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false };
  private height: number;
  private jumpHeld = false;
  private jumpBuffer = 0;
  private coyote = 0;
  private exhausted = false;
  private placementTicks = 2;
  private footing: Vec3 | null = null;
  private platform: Vec3 = v3(0, 0, 0);
  /** Smooths the drawn height over kerbs and stairs, metres. */
  private stepOffset = 0;
  readonly feel: FeelState = calmFeel();
  thrown: Thrown | null = null;
  /** Knocked out: slides to a stop and ignores its input. */
  downed = false;
  private ride: Ride | null = null;
  /** On foot: feet planted against the run, seconds of pushing out of it, seconds of a crouch slide and of the pause after it, seconds of a heavy landing. */
  private planted = false; private pushS = 0; private slideS = 0; private slideRestS = 0; private crouchHeld = false; private heavyS = 0;
  private slopeX = 0;
  private slopeZ = 0;
  private wallX = 0;
  private wallZ = 0;
  private wallAge = 9;
  /** Low-passed speed of climbing steps, m/s: smoothing alone would leave the feet below the stairs. */ private climb = 0; private climbRaw = 0; private flightS = 0; private flight = 0;
  private path: VaultPath | null = null;
  slam: Slam | null = null; dazedS = 0; private slamRestS = 0;
  private holdS = 0; private lungeS = 0; private slowS = 0; private through = false; private lungeX = 0; private lungeZ = 0; private lungeV = 0;
  /** Share of the speed left after the people hit in this tick. */
  private toll = 1;

  constructor(host: CharacterHost, id: EntityId, p: Vec3, yaw: number) {
    this.host = host; this.id = id; this.yaw = yaw;
    this.height = CHARACTER_PROFILES.foot.height;
    this.body = host.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
    this.collider = this.makeCollider();
    this.kcc = host.world.createCharacterController(SKIN);
    this.setSlope();
  }

  private get p(): CharacterProfile { return CHARACTER_PROFILES[this.profile]; }
  private get walkable(): number { return Math.cos(this.p.slope + 0.02); }
  /** A slide or a charge goes through people: src/gameplay knocks them over. */ private get ploughs(): boolean { return this.slideS > 0 || (this.lungeS > 0 && this.through); }
  private get find(): number { return this.p.barges || this.ploughs ? FIND_BARGING : FIND; }
  private setSlope(): void { this.kcc.setMaxSlopeClimbAngle(this.p.slope + 0.01); this.kcc.setMinSlopeSlideAngle(this.p.slope + 0.01); }

  /** The body origin is at the feet; the capsule hangs above it with the skin gap below. */
  private makeCollider(): RAPIER.Collider {
    const { radius } = this.p, half = Math.max(0.01, this.height / 2 - radius - SKIN / 2);
    const c = this.host.world.createCollider(
      RAPIER.ColliderDesc.capsule(half, radius).setTranslation(0, SKIN + half + radius, 0).setFriction(0.2)
        .setCollisionGroups(groups(Group.Character, 0)), this.body);
    this.host.know(c, this.id);
    return c;
  }
  private resize(height: number): void {
    this.host.forget(this.collider); this.host.world.removeCollider(this.collider, false);
    this.height = height;
    this.collider = this.makeCollider();
  }

  setInput(i: Readonly<CharacterInput>): void {
    if (!Number.isFinite(i.moveX) || !Number.isFinite(i.moveZ)) throw new Error('character input is not a number');
    const l = Math.hypot(i.moveX, i.moveZ), s = l > 1 ? 1 / l : 1;
    this.input = { moveX: i.moveX * s, moveZ: i.moveZ * s, sprint: i.sprint, jump: i.jump, crouch: i.crouch };
  }
  setProfile(p: MoveProfile): void {
    if (p === this.profile) return;
    this.calmDown(); this.profile = p; this.ride = createRide(p); Object.assign(this.feel, calmFeel());
    this.setSlope();
    this.resize(this.p.height);
  }
  teleport(p: Vec3, yaw: number): void {
    if (!isFiniteVec(p) || !Number.isFinite(yaw)) throw new Error('teleport target is not a number');
    this.body.setTranslation(p, true);
    this.host.world.propagateModifiedBodyPositionsToColliders();
    this.velocity = v3(0, 0, 0);
    this.calmDown(); this.yaw = yaw; this.grounded = false; this.stepOffset = 0; this.thrown = null;
    this.ride?.reset(); Object.assign(this.feel, calmFeel());
  }
  impulse(j: Vec3): void { if (!isFiniteVec(j)) throw new Error('character impulse is not a number'); this.velocity = addScaled(this.velocity, j, 1 / this.p.massKg); if (j.y > 0) this.grounded = false; }
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on; this.collider.setEnabled(on);
    this.velocity = v3(0, 0, 0); this.stepOffset = 0; this.grounded = false; this.calmDown();
  }
  private calmDown(): void {
    this.placementTicks = 2; this.footing = null; this.platform = v3(0, 0, 0); this.wallAge = 9;
    this.jumpBuffer = this.coyote = this.landingSpeed = this.slideRestS = this.slideS = this.pushS = this.heavyS = 0;
    this.planted = this.crouchHeld = this.jumpHeld = false;
    this.path = null; this.climb = this.climbRaw = this.flightS = this.flight = 0; this.slam = null;
    this.dazedS = this.slamRestS = this.holdS = this.lungeS = this.slowS = 0; this.through = false;
  }
  /** Two filters in a row, and only once more than a kerb has been climbed. */
  private climbing(speed: number, dt: number): void { this.flightS = Math.max(0, this.flightS - dt); if (this.flightS === 0) this.flight = 0; if (speed !== 0) { this.flightS = 0.3; this.flight += Math.abs(speed) * dt; if (this.flight < 0.22) speed = 0; } const k = 1 - Math.exp(-dt / CLIMB_S); this.climbRaw += (speed - this.climbRaw) * k; this.climb += (this.climbRaw - this.climb) * k; }
  /** Feet position. */
  position(): Vec3 { return this.body.translation(); }
  drawnPosition(): Vec3 { const p = this.body.translation(); return v3(p.x, p.y + clamp(this.stepOffset + this.climb * STEP_S, -this.p.step, this.p.step), p.z); }
  dispose(): void { this.host.forget(this.collider); this.host.world.removeCharacterController(this.kcc); this.host.world.removeRigidBody(this.body); }

  /** True when a capsule of this size fits with its feet at p. */
  fits(p: Vec3, height = this.p.height): boolean {
    const r = this.p.radius, half = Math.max(0.01, height / 2 - r - SKIN);
    const c = v3(p.x, p.y + SKIN * 2 + half + r, p.z);
    return this.host.world.intersectionWithShape(c, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Capsule(half, r), undefined, this.find, undefined, this.body) === null;
  }

  // ---- Athlete

  get vault(): Vaulting | null { return this.path; }
  lunge(dirX: number, dirZ: number, speed: number, seconds: number, slowS: number, through = false): void {
    const l = Math.hypot(dirX, dirZ); if (!(l > 1e-6) || !Number.isFinite(l + speed + seconds + slowS)) throw new Error('a lunge needs a direction');
    this.lungeX = dirX / l; this.lungeZ = dirZ / l; this.lungeV = speed; this.lungeS = seconds; this.slowS = slowS; this.through = through; this.planted = false; this.pushS = 0;
  }
  stagger(dirX: number, dirZ: number, speed: number): void {
    if (!Number.isFinite(Math.hypot(dirX, dirZ, speed))) throw new Error('invalid stagger');
    this.cancelVault(); this.jumpBuffer = this.holdS = 0;
    const l = Math.hypot(dirX, dirZ) || 1; this.velocity = v3((dirX / l) * speed, this.velocity.y, (dirZ / l) * speed); this.dazedS = SLAM.dazedS; this.lungeS = 0; this.endSlide(); this.planted = false;
  }
  hold(seconds: number): void {
    if (!Number.isFinite(seconds)) throw new Error('invalid hit stop');
    this.holdS = Math.max(this.holdS, seconds);
  }
  jolt(x: number, z: number): void { const f = this.feel; f.accelAhead = clamp(f.accelAhead + this.along(x, z), -45, 45); f.accelSide = clamp(f.accelSide + this.across(x, z), -45, 45); }
  get sweep(): Sweep | null {
    if (this.ride || !this.active || this.downed || !this.grounded || !this.ploughs) return null;
    const { x, z } = this.velocity, v = Math.hypot(x, z); if (v < 2.6) return null;
    const p = this.position(), slide = this.slideS > 0;
    // Legs reach far ahead and low; a shoulder is wide and close.
    return { x: p.x, z: p.z, dirX: x / v, dirZ: z / v, ahead: (slide ? 1.05 : 0.95) + v / 60, behind: 0.25, half: slide ? 0.62 : 0.7 };
  }

  /**
   * Looks for something to go over: a face across the way, a top between the height of a step and that of the chest, room above it, and a
   * floor behind it. Null when an ordinary jump is the better answer.
   */
  private plan(vx: number, vz: number): VaultPath | null {
    const speed = Math.hypot(vx, vz), feet = this.position(), { world } = this.host, r = this.p.radius; if (speed < VAULT.from) return null;
    const dx = vx / speed, dz = vz / speed, far = r + VAULT.near + speed * VAULT.ahead, ray = (x: number, y: number, z: number, d: Vec3, max: number) => world.castRayAndGetNormal(new RAPIER.Ray(v3(x, y, z), d), max, true, undefined, FIND_VAULT, undefined, this.body);
    let edge = Infinity, slant = 1;
    for (let h = 0.32; h < VAULT.high; h += 0.13) {
      const hit = ray(feet.x, feet.y + h, feet.z, v3(dx, 0, dz), far); if (!hit || hit.timeOfImpact < 1e-3 || hit.timeOfImpact >= edge || Math.abs(hit.normal.y) > 0.5) continue;
      const facing = -(hit.normal.x * dx + hit.normal.z * dz), body = hit.collider.parent(); if (facing < 0.55) continue;
      if (body && !body.isFixed()) { const v = body.linvel(); if (Math.hypot(v.x, v.y, v.z) > 0.6) return null; }
      edge = hit.timeOfImpact; slant = facing;
    }
    if (edge === Infinity) return null;
    // Down from above the highest thing that can be cleared: first the top, then how deep it is and what follows.
    const above = feet.y + VAULT.high + 0.3, down = v3(0, -1, 0);
    const topAt = (d: number): number | null => {
      const hit = castSure(world, v3(feet.x + dx * d, above, feet.z + dz * d), down, VAULT.high + 0.3 + VAULT.drop, true, FIND_VAULT, this.body);
      if (!hit) return null;
      return hit.timeOfImpact < 1e-3 || hit.normal.y < this.walkable ? Infinity : above - hit.timeOfImpact;
    };
    let top = -Infinity; for (const d of [0.015, 0.05, 0.1, 0.18]) top = Math.max(top, topAt(edge + d) ?? -Infinity);
    if (top - feet.y < VAULT.low - 0.01 || top - feet.y > VAULT.high + 0.01) return null;
    let deep = Infinity;
    for (let d = 0.05; d <= VAULT.deep; d += 0.09) { const y = topAt(edge + d); if (y !== null && y - feet.y > VAULT.high + 0.01) return null; if (y !== null && y > top - 0.3) { top = Math.max(top, y); continue; } deep = d; break; }
    const onto = deep === Infinity;
    const half = r / slant, y = top + VAULT.clear, before = Math.max(0, edge - half - 0.04), after = onto ? edge + half + 0.15 : edge + deep + half + 0.06, at = (d: number, h: number): Vec3 => v3(feet.x + dx * d, h, feet.z + dz * d);
    const landing = topAt(after);
    if (landing === null || landing > top + VAULT.clear || top - landing > VAULT.drop || (onto && top - landing > 0.3)) return null;
    const from = v3(feet.x, feet.y, feet.z), over = at(before, y), to = at(after, y); if (!this.free(from, over) || !this.free(over, to)) return null;
    // The depth samples only bound the far edge. Verify the actual palm contact, especially on thin rails.
    let hand: Vec3 | null = null;
    for (const inset of [0.14, 0.08, 0.035, 0.015]) {
      const p = at(edge + inset, above), hit = ray(p.x, p.y, p.z, down, above - top + 0.04);
      if (hit && hit.normal.y >= this.walkable && Math.abs(above - hit.timeOfImpact - top) < 0.04) {
        hand = at(edge + inset, above - hit.timeOfImpact); break;
      }
    }
    if (!hand) return null;
    const rise = Math.hypot(before, y - feet.y), length = rise + (after - before), seconds = Math.max(VAULT.leastS, length / Math.max(VAULT.pace, speed));
    return { t: 0, top: hand.y, height: hand.y - feet.y, x: hand.x, z: hand.z, dirX: dx, dirZ: dz, onto, from, over, to, rise, length, seconds, exit: speed * VAULT.keep };
  }
  /** True when the crouched body can be moved in a straight line between two places of its feet. */
  private free(a: Vec3, b: Vec3): boolean {
    const r = this.p.radius, half = Math.max(0.01, this.p.crouchHeight / 2 - r - SKIN / 2), d = v3(b.x - a.x, b.y - a.y, b.z - a.z), l = Math.hypot(d.x, d.y, d.z); if (l < 1e-5) return true;
    return this.host.world.castShape(v3(a.x, a.y + SKIN + half + r, a.z), { x: 0, y: 0, z: 0, w: 1 }, v3(d.x / l, d.y / l, d.z / l), new RAPIER.Capsule(half, r), 0, l, true, undefined, FIND_VAULT, undefined, this.body) === null;
  }
  /** Moves along the planned way. Every step is tried first, so whatever has come into the way ends the vault and not the wall. */
  private over(v: VaultPath, dt: number): void {
    v.t = Math.min(1, v.t + dt / v.seconds); const gone = v.t * v.length, f = this.feel, now = this.position(); let to: Vec3;
    if (gone < v.rise) { const u = gone / v.rise; to = v3(v.from.x + (v.over.x - v.from.x) * u, v.from.y + (v.over.y - v.from.y) * Math.sin((u * Math.PI) / 2), v.from.z + (v.over.z - v.from.z) * u); }
    else { const u = Math.min(1, (gone - v.rise) / Math.max(EPS, v.length - v.rise)); to = v3(v.over.x + (v.to.x - v.over.x) * u, v.over.y + 0.05 * Math.sin(u * Math.PI), v.over.z + (v.to.z - v.over.z) * u); }
    const clear = this.free(now, to), end = !clear || v.t >= 1; if (!clear) to = v3(now.x, now.y, now.z);
    this.velocity = end ? v3(clear ? v.dirX * v.exit : 0, v.onto ? 0 : -0.8, clear ? v.dirZ * v.exit : 0) : v3((to.x - now.x) / dt, (to.y - now.y) / dt, (to.z - now.z) / dt);
    this.yaw = wrapAngle(this.yaw + clamp(wrapAngle(yawOf(v.dirX, v.dirZ) - this.yaw), -12 * dt, 12 * dt));
    this.grounded = false; this.platform = v3(0, 0, 0); this.coyote = 0; this.jumpBuffer = 0; f.state = 'air'; f.airS += dt; f.strideHz = 0; f.slide = 0; f.tip = 0; if (end) this.path = null;
    this.body.setNextKinematicTranslation(to);
  }

  /** The arc's instantaneous rise is animation velocity, not a launch impulse. */
  private cancelVault(): void {
    if (this.path) { this.path = null; this.velocity.y = Math.min(this.velocity.y, 0); }
  }

  /** The place mesh may stand a few centimetres above the terrain used for spawning. */
  private seatFeet(): void {
    // Newly streamed statics may first appear in the query pipeline after world.step().
    this.placementTicks--;
    const p = this.position(), h = 0.16, world = this.host.world;
    const floor = castSure(world, v3(p.x, p.y + h, p.z), v3(0, -1, 0), h, true, queryGroups(SOLID), this.body);
    if (!floor || floor.timeOfImpact <= EPS || floor.normal.y < this.walkable) return;
    const lift = h - floor.timeOfImpact + (this.p.radius + SKIN) * (1 / floor.normal.y - 1);
    const above = v3(p.x, p.y + lift, p.z);
    if (lift > EPS && lift <= h && this.fits(above, this.height)) {
      this.body.setTranslation(above, true);
      world.propagateModifiedBodyPositionsToColliders();
    }
  }

  tick(dt: number): void {
    if (this.placementTicks > 0 && !this.grounded && this.velocity.y <= 0) this.seatFeet();
    else this.placementTicks = 0;
    const prof = this.p, i = this.downed ? IDLE : this.input;
    if (this.downed) { this.cancelVault(); this.jumpBuffer = this.holdS = this.lungeS = this.slowS = 0; }
    if (this.holdS > 0) {
      this.holdS = this.holdS - dt < dt / 2 ? 0 : this.holdS - dt;
      // Keys pressed during the blink count when it is over.
      if (i.jump && !this.jumpHeld) this.jumpBuffer = JUMP_BUFFER_S + dt; this.jumpHeld = i.jump;
      this.body.setNextKinematicTranslation(this.position()); return;
    }
    this.lungeS = Math.max(0, this.lungeS - dt); this.slowS = Math.max(0, this.slowS - dt); this.dazedS = Math.max(0, this.dazedS - dt); this.slamRestS = Math.max(0, this.slamRestS - dt);
    if (this.path) { feelFade(this.feel, dt); this.jumpHeld = i.jump; this.stepOffset *= Math.exp(-dt / STEP_S); this.climbing(0, dt); this.over(this.path, dt); return; }
    feelFade(this.feel, dt);
    this.wallAge += dt;
    const jumpPressed = i.jump && !this.jumpHeld && this.dazedS === 0;
    this.jumpHeld = i.jump;
    this.jumpBuffer = jumpPressed ? JUMP_BUFFER_S : Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? COYOTE_S : Math.max(0, this.coyote - dt);

    if (prof.crouchHeight < prof.height) {
      const wanted = i.crouch || this.slideS > 0 ? prof.crouchHeight : prof.height;
      if (wanted < this.height || (wanted > this.height && this.fits(this.position()))) this.resize(wanted);
    }
    const crouched = this.height < prof.height, moving = Math.hypot(i.moveX, i.moveZ);

    const sprinting = i.sprint && !crouched && !this.exhausted && moving > 0.1 && this.dazedS === 0;
    // Holding sprint into a wall, or barely nudging an analogue stick, is not a sprint.
    const pinned = !this.ride && this.grounded && this.wallAge < 0.1 && Math.hypot(this.velocity.x, this.velocity.z) < 0.5
      && i.moveX * this.wallX + i.moveZ * this.wallZ < -0.9;
    const effort = this.ride ? 1 : clamp((moving * prof.sprint - prof.walk) / (prof.sprint - prof.walk), 0, 1);
    if (sprinting && !pinned && effort > 0) { this.stamina = Math.max(0, this.stamina - effort * dt / prof.sprintS); if (this.stamina < EPS) { this.stamina = 0; this.exhausted = true; } }
    else { this.stamina = Math.min(1, this.stamina + dt / prof.recoverS); if (this.stamina >= 0.25) this.exhausted = false; }

    // Horizontal velocity relative to whatever carries the character.
    const top = crouched ? prof.crouch : sprinting ? prof.sprint : prof.walk;
    let vx = this.velocity.x - this.platform.x, vz = this.velocity.z - this.platform.z;
    let vy = this.velocity.y;
    const wasGrounded = this.grounded, ahead0 = this.along(vx, vz), side0 = this.across(vx, vz);
    if (this.ride) {
      const b: RideBody = {
        vx, vz, vy, yaw: this.yaw, grounded: this.grounded, surface: this.surface, gradX: this.slopeX, gradZ: this.slopeZ, wallX: this.wallX, wallZ: this.wallZ, wallAge: this.wallAge,
        jumpAsked: this.jumpBuffer > 0, canJump: this.coyote > 0, leap: false, sprint: sprinting, thrown: 0, feel: this.feel,
      };
      this.ride.move(b, i, dt);
      ({ vx, vz, vy } = b); this.yaw = b.yaw;
      if (!b.jumpAsked) this.jumpBuffer = 0;
      if (b.leap) { vy += Math.max(0, this.platform.y); this.coyote = 0; this.grounded = false; this.wallAge = 9; }
      if (b.thrown > 0) this.throwRider(b.thrown);
    } else {
      const speed = Math.hypot(vx, vz);
      this.footwork(i, speed, vx, vz, moving, dt);
      if (this.slideS > 0 && this.slideS === RUNNER.slideS) { const k = Math.max(1, Math.min(RUNNER.slideMost, speed + RUNNER.slideKick) / speed); vx *= k; vz *= k; }
      const lunging = this.lungeS > 0, sliding = this.slideS > 0 && !lunging, reach = top * (this.heavyS > 0 ? RUNNER.heavyKeep : 1) * (this.dazedS > 0 ? SLAM.keep : 1) * (this.slowS > 0 ? 0.45 : 1), go = this.planted ? 0 : reach;
      const tx = lunging ? this.lungeX * this.lungeV : i.moveX * go, tz = lunging ? this.lungeZ * this.lungeV : i.moveZ * go;
      // A runner cannot whip round like someone who stands, and planted feet hold the body back until the speed is gone.
      const spin = (prof.turnSlow + (prof.turnFast - prof.turnSlow) * clamp((speed - 3) / (prof.sprint - 3), 0, 1)) * (this.planted ? 0.22 : sliding ? 0.12 : 1);
      if (lunging) this.yaw = wrapAngle(this.yaw + clamp(wrapAngle(yawOf(this.lungeX, this.lungeZ) - this.yaw), -26 * dt, 26 * dt));
      else if (moving > 0.05) this.yaw = wrapAngle(this.yaw + clamp(wrapAngle(yawOf(i.moveX, i.moveZ) - this.yaw), -spin * dt, spin * dt));
      const sp = this.host.surfaceParams(this.surface), asphalt = this.host.surfaceParams('asphalt');
      const push = this.pushS > 0 ? RUNNER.plantPush : speed > prof.walk ? PUSH_FROM - PUSH_LOSS * clamp((speed - prof.walk) / (prof.sprint - prof.walk), 0, 1) : 1, hold = this.planted ? RUNNER.plantBrake : prof.brake;
      const up = (prof.accel * push * sp.footAccel) / asphalt.footAccel, down = this.downed ? 8 : this.dazedS > SLAM.dazedS - 0.25 ? 6 : (hold * sp.footBrake) / asphalt.footBrake;
      const dx = tx - vx, dz = tz - vz, change = Math.hypot(dx, dz);
      if (sliding && this.grounded) { const k = Math.max(0, 1 - (RUNNER.slideBrake * (sp.footBrake / asphalt.footBrake) * dt) / Math.max(speed, EPS)); vx *= k; vz *= k; }
      else if (change > EPS) {
        const target = Math.hypot(tx, tz), along = speed > 0.2 && target > 0.05 ? (vx * tx + vz * tz) / (speed * target) : target > 0.05 ? 1 : 0;
        // At a sprint the way bends before the legs win: the sharper the turn, the more of the grip it takes, without a jump in between.
        const bend = clamp((0.97 - along) / 0.6, 0, 1);
        const carve = this.grounded && !this.planted && target >= prof.walk
          ? clamp((speed - prof.walk) / CARVE_FROM, 0, 1) * clamp((target - speed + 0.6) / 0.3, 0, 1) : 0;
        const straight = along > 0.7 && target >= speed ? up : down;
        const turn = up + (down * CARVE_GRIP - up) * bend * bend * (3 - 2 * bend);
        const rate = lunging ? (this.grounded ? 75 : 20) : !this.grounded ? (moving > 0.05 ? prof.airAccel : 0) : straight + (turn - straight) * carve;
        const s = Math.min(1, (rate * dt) / change);
        vx += dx * s; vz += dz * s;
      }
      if (this.jumpBuffer > 0 && this.coyote > 0 && this.dazedS === 0 && !this.downed) {
        const over = lunging || sliding || crouched || this.planted || !this.grounded || moving < 0.1 || vx * i.moveX + vz * i.moveZ <= 0 || this.platform.x !== 0 || this.platform.z !== 0 ? null : this.plan(vx, vz);
        if (over) { this.path = over; this.planted = false; this.wallAge = 9; if (this.height > prof.crouchHeight) this.resize(prof.crouchHeight); this.feel.airS = 0.08; this.over(over, dt); return; }
        vy = Math.sqrt(2 * CHARACTER_GRAVITY * prof.jumpHeight) + Math.max(0, this.platform.y);
        this.jumpBuffer = 0; this.coyote = 0; this.grounded = false; this.endSlide(); this.planted = false;
      }
      const now = Math.hypot(vx, vz), f = this.feel;
      f.strideHz = this.grounded && now > 0.4 && !sliding && !this.planted ? now / (0.9 + 0.19 * now) : 0; f.stride = (f.stride + f.strideHz * dt) % 1;
      // Feet that skid are a slide, and tip tells a slide on the hip (1) from planted feet (0).
      f.state = this.downed ? 'down' : !this.grounded ? 'air' : this.planted || this.slideS > 0 ? 'slide' : 'ground'; f.tip = this.slideS > 0 ? 1 : 0;
      f.slide = f.state === 'slide' ? clamp(now / 7, 0.2, 1) : this.grounded && this.surface === 'ice' && now > 1 && moving < 0.05 ? 0.4 : 0;
    }
    feelAccel(this.feel, (this.along(vx, vz) - ahead0) / dt, (this.across(vx, vz) - side0) / dt, dt);
    const rideX = vx, rideZ = vz;
    const pushed = this.separate();
    vx += this.platform.x + pushed.velocity.x; vz += this.platform.z + pushed.velocity.z;
    if (pushed.velocity.y > 0) { vy = Math.max(vy, pushed.velocity.y); this.grounded = false; }

    const onGround = this.grounded;
    const want = v3(vx * dt + pushed.shift.x, onGround ? Math.min(0, this.platform.y * dt) - 0.01 : vy * dt - 0.5 * CHARACTER_GRAVITY * dt * dt, vz * dt + pushed.shift.z);
    if (onGround) this.kcc.enableSnapToGround(Math.max(0.35, prof.step)); else this.kcc.disableSnapToGround();
    this.kcc.computeColliderMovement(this.collider, want, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, this.find, (c) => !pushed.overlapping.has(c.handle));
    const from = this.position();
    let moved: Vec3 = this.kcc.computedMovement();
    if (!isFiniteVec(moved)) throw new Error('character movement is not a number');
    this.pushProps(vx, vz, dt);
    const stepped = onGround ? this.stepUp(from, moved, want) : null;
    if (stepped) moved = stepped;
    // Rapier adds a tiny normal displacement on every contact. Do not integrate it as downhill travel at rest.
    if (!this.ride && onGround && Math.hypot(want.x, want.z) < EPS && Math.hypot(moved.x, moved.z) < 0.001) {
      moved = v3(0, moved.y, 0);
    }
    const to = add(from, moved);

    let lost = 0, blow = 0, blowX = 0, blowZ = 0;
    // Give up the speed that went into walls, so that it does not come back when the wall ends.
    for (let k = 0; k < this.kcc.numComputedCollisions(); k++) {
      const hit = this.kcc.computedCollision(k);
      if (!hit) continue;
      const n = hit.normal1;
      if (Math.abs(n.y) > 0.6) { if (n.y < -0.6 && vy > 0) vy = 0; continue; }
      const l = Math.hypot(n.x, n.z);
      if (stepped || l < EPS) continue;
      const nx = n.x / l, nz = n.z / l, into = vx * nx + vz * nz;
      // Only the blocked component matters. A late contact can consume little distance even at full speed.
      const blocked = (moved.x - want.x) * nx + (moved.z - want.z) * nz;
      if (into >= 0 || blocked < EPS) continue;
      const body = hit.collider?.parent();
      if (!this.ride && onGround && hit.collider && Math.abs(n.y) < 0.35 && !this.host.isPedestrian(hit.collider)
          && !(body && this.host.isProp(body)) && -into > blow) {
        blow = -into; blowX = nx; blowZ = nz;
      }
      if (body?.isDynamic()) continue;
      if (Math.abs(n.y) < 0.35 || Math.hypot(moved.x, moved.z) < Math.hypot(want.x, want.z) * 0.9) {
        vx -= into * nx; vz -= into * nz;
        if (Math.abs(n.y) < 0.3 && !body) { this.wallX = nx; this.wallZ = nz; this.wallAge = 0; }
        lost = Math.max(lost, -into);
      }
    }

    // Head-on into something solid: the body bounces off and needs a moment. A glancing touch only turns the way.
    if (blow > SLAM.into && blow > Math.hypot(rideX, rideZ) * SLAM.share && this.slamRestS === 0 && !this.downed) {
      this.slam = { tick: this.host.tickCount, speed: blow, x: blowX, z: blowZ }; this.dazedS = SLAM.dazedS; this.slamRestS = SLAM.restS; this.lungeS = 0; this.endSlide(); this.planted = false;
      vx = blowX * SLAM.rebound; vz = blowZ * SLAM.rebound; feelShock(this.feel, Math.min(8.5, blow * 1.15));
    }
    if (lost > 0 && this.ride) {
      const b = { feel: this.feel, thrown: 0 } as RideBody;
      this.ride.blow(b, lost);
      if (b.thrown > 0) this.throwRider(b.thrown, rideX, rideZ);
    }
    if (prof.barges) { this.barge(vx, vz); vx *= this.toll; vz *= this.toll; this.toll = 1; }
    const floor = vy <= 0 || onGround ? this.probe(to) : null;
    if (floor && (this.kcc.computedGrounded() || floor.gap < 0.03)) {
      if (!wasGrounded) {
        this.landingSpeed = Math.max(0, -vy);
        if (this.feel.airS > 0.15) feelShock(this.feel, this.landingSpeed);
        if (!this.ride && this.landingSpeed > RUNNER.heavyFrom) this.heavyS = RUNNER.heavyS;
        if (this.profile === 'tiger' && this.landingSpeed > 9) this.host.stomped(to, this.landingSpeed);
      }
      this.slopeX = -floor.slopeX; this.slopeZ = -floor.slopeZ; this.feel.airS = 0;
      this.grounded = true; vy = 0;
      if (!floor.collider.parent() && Math.abs(floor.gap) < SKIN && Math.abs(moved.y) < SKIN) this.footing = floor.point;
      this.surface = this.host.surfaceOf(floor.collider, floor.point);
      const parent = floor.collider.parent();
      this.platform = parent && !parent.isFixed() ? parent.velocityAtPoint(floor.point) : v3(0, 0, 0);
      const climbed = moved.y - (-floor.slopeX * moved.x - floor.slopeZ * moved.z);
      const jumped = wasGrounded && Math.abs(climbed) > 0.03; if (jumped) this.stepOffset = clamp(this.stepOffset - climbed, -prof.step, prof.step);
      this.climbing(jumped ? climbed / dt : 0, dt);
    } else {
      // A streaming gap has no floor at any depth. Allow jumps across it and real falls to lower floors.
      const last = this.footing;
      if (last && vy < 0 && to.y < last.y - prof.step && !floor) {
        const below = (p: Vec3, depth: number) => castSure(this.host.world, v3(p.x, p.y + SKIN, p.z), v3(0, -1, 0), depth, true, queryGroups(SOLID), this.body);
        if (!below(to, 512) && below(last, prof.step) && this.fits(last, this.height)) {
          this.teleport(last, this.yaw); this.body.setNextKinematicTranslation(last); return;
        }
      }
      this.grounded = false; this.platform = v3(0, 0, 0); this.feel.airS += dt; this.climbing(0, dt);
      vy = onGround ? 0 : vy - CHARACTER_GRAVITY * dt;
      // Held up by a slope that is too steep to stand on: keep only the speed that was really reached.
      if (!onGround && vy < 0 && moved.y > want.y * 0.5) vy = Math.max(vy, moved.y / dt - 2);
    }
    this.stepOffset *= Math.exp(-dt / STEP_S);
    if (Math.abs(this.stepOffset) < 1e-4) this.stepOffset = 0;
    this.velocity = v3(vx, vy, vz);
    this.body.setNextKinematicTranslation(to);
  }

  /** Decides on foot between running, planting the feet to turn back, and sliding. */
  private footwork(i: Readonly<CharacterInput>, speed: number, vx: number, vz: number, moving: number, dt: number): void {
    const pressed = i.crouch && !this.crouchHeld, along = speed > 0.2 && moving > 0.05 ? (vx * i.moveX + vz * i.moveZ) / (speed * moving) : 1;
    this.crouchHeld = i.crouch; this.pushS = Math.max(0, this.pushS - dt); this.slideRestS = Math.max(0, this.slideRestS - dt); this.heavyS = Math.max(0, this.heavyS - dt);
    if (this.slideS > 0) {
      const spent = RUNNER.slideS - this.slideS; this.slideS = Math.max(0, this.slideS - dt);
      if (!this.grounded || this.downed || speed < RUNNER.slideEnd || (!i.crouch && spent > RUNNER.slideMinS) || this.slideS === 0) this.endSlide();
    } else if (pressed && this.grounded && !this.downed && !this.dazedS && !this.lungeS && speed > RUNNER.slideFrom && along > 0.3 && this.slideRestS === 0) { this.slideS = RUNNER.slideS; this.planted = false; }
    if (this.planted) { if (!this.grounded || moving < 0.05 || along > 0 || speed < 1.2) { if (speed < 1.2 && moving > 0.05) this.pushS = RUNNER.plantPushS; this.planted = false; } }
    else if (this.grounded && !this.downed && this.slideS === 0 && speed > RUNNER.plantFrom && along < -0.5) this.planted = true;
  }
  private endSlide(): void { if (this.slideS > 0 || this.feel.tip > 0) { this.slideS = 0; this.slideRestS = RUNNER.slideRestS; } }

  /** Lifts the capsule over a kerb or stair that stopped it. */
  private stepUp(from: Vec3, moved: Vec3, want: Vec3): Vec3 | null {
    const lost = v3(want.x - moved.x, 0, want.z - moved.z), left = Math.hypot(lost.x, lost.z);
    if (left < Math.hypot(want.x, want.z) * 0.1 || left < 1e-4) return null;
    const { world } = this.host, r = this.p.radius, shape = this.collider.shape, rot = { x: 0, y: 0, z: 0, w: 1 };
    const start = add(this.collider.translation(), moved);
    let best = 0;
    for (let k = 0; k < this.kcc.numComputedCollisions(); k++) {
      const hit = this.kcc.computedCollision(k);
      if (!hit || hit.collider?.parent()?.isDynamic()) continue;
      const flat = Math.hypot(hit.normal1.x, hit.normal1.z);
      if (flat < 0.3) continue;
      if (hit.normal1.x * lost.x + hit.normal1.z * lost.z >= -EPS) continue;
      const ax = -hit.normal1.x / flat, az = -hit.normal1.z / flat;
      // The top of the step has to be low enough and flat enough to stand on.
      const above = this.p.step + 0.06, o = v3(from.x + moved.x + ax * (r + 0.08), from.y + above, from.z + moved.z + az * (r + 0.08));
      const top = world.castRayAndGetNormal(new RAPIER.Ray(o, v3(0, -1, 0)), above, true, undefined, FIND_GROUND, undefined, this.body);
      if (!top || top.timeOfImpact < 1e-4 || top.normal.y < this.walkable) continue;
      const height = above - top.timeOfImpact;
      const rampRise = (Math.hypot(top.normal.x, top.normal.z) / top.normal.y) * (r + 0.08);
      if (Math.abs(top.normal.y - hit.normal1.y) < 0.02 && top.normal.y < 0.99 && Math.abs(height - rampRise) < 0.04) continue; // continuous slope
      if (height > 0.01 && height <= this.p.step + 0.01) best = Math.max(best, height);
    }
    if (!best) return null;
    // The KCC may already have climbed part of this riser.
    const rise = best + SKIN - moved.y;
    if (rise <= EPS) return null;
    if (world.castShape(start, rot, v3(0, 1, 0), shape, 0, rise, false, undefined, this.find, undefined, this.body)) return null;
    const raised = v3(start.x, start.y + rise, start.z);
    const block = world.castShape(raised, rot, v3(lost.x / left, 0, lost.z / left), shape, 0, left + SKIN, false, undefined, this.find, undefined, this.body);
    const go = block ? Math.max(0, block.time_of_impact - SKIN) : left;
    if (go < left * 0.3) return null;
    const ahead = v3(raised.x + (lost.x / left) * go, raised.y, raised.z + (lost.z / left) * go);
    const down = world.castShape(ahead, rot, v3(0, -1, 0), shape, 0, rise, false, undefined, this.find, undefined, this.body);
    const drop = down ? Math.max(0, down.time_of_impact - SKIN * 0.5) : rise;
    return v3(moved.x + (lost.x / left) * go, moved.y + rise - drop, moved.z + (lost.z / left) * go);
  }

  private along(vx: number, vz: number): number { const f = forward(this.yaw); return vx * f.x + vz * f.z; }
  private across(vx: number, vz: number): number { const f = forward(this.yaw); return -vx * f.z + vz * f.x; }
  private throwRider(impact: number, vx = this.velocity.x, vz = this.velocity.z): void {
    this.thrown = { tick: this.host.tickCount, impact, velocity: { x: vx * 0.8, y: 3.2, z: vz * 0.8 } };
  }

  /** Runs into people: they are reported and passed, at the price of a little speed. */
  private barge(vx: number, vz: number): void {
    const speed = Math.hypot(vx, vz);
    if (speed < 3) return;
    const at = this.collider.translation(), ahead = v3(at.x + (vx / speed) * 0.25, at.y, at.z + (vz / speed) * 0.25), found: RAPIER.Collider[] = [];
    this.host.world.intersectionsWithShape(ahead, this.collider.rotation(), this.collider.shape, (c) => { found.push(c); return true; }, undefined, FIND_PEOPLE);
    found.sort((a, b) => a.handle - b.handle);
    for (const c of found) {
      const p = c.translation(), dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz), v = c.parent()?.linvel() ?? v3(0, 0, 0);
      const closing = d < 0.05 ? speed : ((vx - v.x) * dx + (vz - v.z) * dz) / d;
      if (closing > 3) this.host.barged(this.id, c, closing * Math.min(this.p.massKg, 120), v3(p.x, at.y, p.z));
    }
  }
  /** After running into someone. */
  slowBy(share: number): void { this.toll *= 1 - share; }

  /** Leans on loose objects with a limited force, so that light ones move and heavy ones do not. */
  private pushProps(vx: number, vz: number, dt: number): void {
    const done = new Set<number>();
    for (let k = 0; k < this.kcc.numComputedCollisions(); k++) {
      const hit = this.kcc.computedCollision(k), body = hit?.collider?.parent();
      if (!hit || !body || !body.isDynamic() || done.has(body.handle) || !this.host.isProp(body)) continue;
      const flat = Math.hypot(hit.normal1.x, hit.normal1.z);
      if (flat < 0.3) continue;
      done.add(body.handle);
      let nx = hit.normal1.x / flat, nz = hit.normal1.z / flat;
      if (nx * vx + nz * vz < 0) { nx = -nx; nz = -nz; }
      const mass = body.mass(), v = body.linvel(), gain = nx * vx + nz * vz - (nx * v.x + nz * v.z);
      if (gain <= 0) continue;
      const j = Math.min(mass * gain, this.p.push * dt), c = body.worldCom();
      body.applyImpulseAtPoint(v3(nx * j, 0, nz * j), v3(hit.witness1.x, Math.min(hit.witness1.y, c.y), hit.witness1.z), true);
    }
  }

  /** Finds a walkable surface under the feet. Five rays, so that the edge of a step still counts. */
  private probe(feet: Vec3): { collider: RAPIER.Collider; point: Vec3; gap: number; slopeX: number; slopeZ: number } | null {
    const r = this.p.radius * 0.8;
    let best: { collider: RAPIER.Collider; point: Vec3; gap: number; slopeX: number; slopeZ: number } | null = null;
    for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]] as const) {
      const o = v3(feet.x + ox, feet.y + 0.4, feet.z + oz);
      const hit = this.host.world.castRayAndGetNormal(new RAPIER.Ray(o, v3(0, -1, 0)), 0.75, false, undefined, FIND_GROUND, undefined, this.body);
      if (!hit || hit.normal.y < this.walkable) continue;
      const gap = hit.timeOfImpact - 0.4;
      if (!best || gap < best.gap - 0.02) best = { collider: hit.collider, point: v3(o.x, o.y - hit.timeOfImpact, o.z), gap, slopeX: hit.normal.x / hit.normal.y, slopeZ: hit.normal.z / hit.normal.y };
    }
    return best && best.gap < 0.32 ? best : null;
  }

  /** Vehicles and pedestrians are moved by others and may end up inside the capsule. */
  private separate(): { shift: Vec3; velocity: Vec3; overlapping: Set<number> } {
    const out = { shift: v3(0, 0, 0), velocity: v3(0, 0, 0), overlapping: new Set<number>() };
    const { world } = this.host, at = this.collider.translation(), rot = this.collider.rotation(), found: RAPIER.Collider[] = [];
    const shape = new RAPIER.Capsule(this.collider.halfHeight(), this.collider.radius() + SKIN / 2);
    world.intersectionsWithShape(at, rot, shape, (c) => { found.push(c); return true; }, undefined, this.p.barges || this.ploughs ? FIND_MOVING_SOLID : FIND_MOVING, undefined, this.body);
    found.sort((a, b) => a.handle - b.handle);
    for (const c of found) {
      const contact = c.contactShape(shape, at, rot, 0.05);
      if (!contact) continue;
      if (!isFiniteVec(contact.normal1) || !Number.isFinite(contact.distance)) continue;
      const n = contact.normal1, flat = Math.hypot(n.x, n.z);
      if (n.y > 0.7 || flat < 0.2) continue; // standing on it
      out.overlapping.add(c.handle);
      const nx = n.x / flat, nz = n.z / flat, depth = Math.max(0, -contact.distance);
      if (this.host.isPedestrian(c)) { const s = Math.min(depth, 0.03); out.shift.x += nx * s; out.shift.z += nz * s; continue; }
      const s = Math.min(depth, 0.25);
      out.shift.x += nx * s; out.shift.z += nz * s;
      const v = c.parent()?.velocityAtPoint(contact.point1) ?? v3(0, 0, 0);
      const closing = (v.x - this.velocity.x) * nx + (v.z - this.velocity.z) * nz;
      if (closing > 0.5) {
        // A compound vehicle can overlap the capsule with more than one collider.
        const applied = out.velocity.x * nx + out.velocity.z * nz;
        const kick = Math.max(0, closing * (closing > 4 ? 1.1 : 1) - Math.max(0, applied));
        out.velocity.x += nx * kick; out.velocity.z += nz * kick;
        if (closing > 4) out.velocity.y = Math.max(out.velocity.y, Math.min(6, closing * 0.3));
        this.host.struck(c, this.id, closing * this.p.massKg, contact.point1);
      }
    }
    return out;
  }
}
