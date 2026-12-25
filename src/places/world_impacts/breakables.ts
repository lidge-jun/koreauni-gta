/**
 * Lamps, signs, posts, bins and shop clutter that give way. A post stands as a fixed collider until something with enough momentum is about to
 * touch it. Then the collider goes, the vehicle pays for it with speed, and a piece takes its place: tall lamps snap at the foot and topple,
 * everything else becomes a loose body of the physics engine. At most POOL pieces exist at a time.
 */
import { Frustum, Matrix4, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState, Pose } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { Services } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import { Grid, isOwn, KINDS } from './kinds.ts';
import type { Kind, PropSpot } from './kinds.ts';
import type { CityView } from './city_view.ts';
import type { Fx } from './fx.ts';
import type { Solids } from './solids.ts';

/** Pieces that move or lie about at a time. */ export const POOL = 24;
/** Seconds until a thing may stand again, and the distance at which it does so at once, metres. */ export const BACK_S = 60, AWAY = 140;
/** Nothing comes back this close to the player, metres. */ const CLOSE = 14;
const G = 9.81, SEEN = 120, CREAK = 0.35;

/** up: stands. broken: a piece shows where it went. gone: its place is empty until it may come back. */
export interface Thing extends PropSpot { id: number; state: 'up' | 'broken' | 'gone'; /** seconds since it broke */ since: number; /** has a collider */ held: boolean }
/** One broken thing. The same objects serve again and again. */
export interface Piece {
  thing: Thing | null; way: 'topple' | 'fly'; id: EntityId | null; age: number; /** seconds without movement */ restS: number;
  /** direction of the fall */ dx: number; dz: number; /** radians from upright, and per second */ angle: number; spin: number; /** where the fall ends */ stop: number;
  /** only bent or leaning, so its foot holds */ holds: boolean; landed: boolean; /** foot after it tore off, metres from its place, and its speed */ sx: number; sz: number; vx: number; vz: number;
  /** turn about its own length, and where the lamp arm comes to lie */ roll: number; rollTo: number; /** vertical speed one tick ago, m/s */ fell: number; /** seconds until it may sound again */ quiet: number;
}
const blank = (): Piece => ({ thing: null, way: 'fly', id: null, age: 0, restS: 0, dx: 0, dz: 1, angle: 0, spin: 0, stop: 0, holds: false, landed: false, sx: 0, sz: 0, vx: 0, vz: 0, roll: 0, rollTo: 0, fell: 0, quiet: 0 });
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export const lengthOf = (t: PropSpot): number => KINDS[t.kind].half[1] * 2 * t.scale;

export class Breakables {
  readonly pieces: readonly Piece[] = Array.from({ length: POOL }, blank);
  /** Everything that does not stand, pieces included. */ readonly away: Thing[] = [];
  /** Grows with every change of what stands, for the drawing. */ version = 0;
  private readonly s: Services; private readonly grid: Grid<Thing>; private readonly solids: Solids; private readonly fx: Fx; private readonly view: CityView;
  private readonly own = new Set<object>(); private readonly ids: EntityId[] = []; private lookAgain = 0; private nudged = -99;
  private readonly frustum = new Frustum(); private readonly m = new Matrix4(); private readonly ball = new Sphere();
  constructor(s: Services, grid: Grid<Thing>, solids: Solids, fx: Fx, view: CityView) { this.s = s; this.grid = grid; this.solids = solids; this.fx = fx; this.view = view; }

  get active(): number { let n = 0; for (const p of this.pieces) if (p.thing) n++; return n; }
  /** Things inside the chunk meshes can only be taken out of the picture with the hook of patches/e3_city_hook.patch. Without it they stay firm. */
  breaks(t: Thing): boolean { const k = KINDS[t.kind]; return k.breakAt < Infinity && (isOwn(t.kind) || t.kind === 'lampPost' || this.view.canClear); }

  // ---- finding out what is about to be hit

  /** Phase 'control', before the physics step. */
  tick(tick: number, dt: number): void {
    const { entities } = this.s, me = entities.get(entities.playerId); if (!me) return;
    if (this.lookAgain-- <= 0) { this.lookAgain = 10; entities.query(me.position.x, me.position.z, 60, [EntityKind.Vehicle], this.ids); }
    if (me.vehicle !== null && !this.ids.includes(me.vehicle)) this.ids.push(me.vehicle);
    for (let i = 0; i < this.ids.length; i++) { const v = entities.get(this.ids[i]!); if (v && v.authority === 'physics') { if (this.s.physics.vehicle(v.id)) this.sweep(v, dt); else if (this.s.physics.character(v.id)) this.run(v, 0.75, dt, tick); } }
    if (me.vehicle === null && me.authority === 'physics') { this.run(me, 0.28, dt, tick); if (this.s.input.pressed('shove')) this.shoved(me); }
    for (const p of this.pieces) if (p.thing) this.step(p, dt);
    for (const t of this.away) t.since += dt; if (tick % 15 === 0) this.upkeep(me);
  }
  /** Everything a vehicle will reach within two ticks. */
  private sweep(v: Readonly<EntityState>, dt: number): void {
    const vx = v.velocity.x, vz = v.velocity.z, speed = Math.hypot(vx, vz); if (speed < 0.6 || !Object.hasOwn(ARCHETYPES, v.archetype)) return;
    const a = ARCHETYPES[v.archetype as ArchetypeKey], [l, w] = a.size, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), ahead = vx * fx + vz * fz, aside = vx * -fz + vz * fx, reach = l / 2 + 1 + speed * dt * 2.5;
    this.grid.around(v.position.x, v.position.z, reach, (t) => {
      const dx = t.x - v.position.x, dz = t.z - v.position.z; if (t.state !== 'up' || dx * dx + dz * dz > reach * reach || Math.abs(t.y - v.position.y) > 1.6 || dx * vx + dz * vz <= 0) return;
      const k = KINDS[t.kind], u = dx * fx + dz * fz, q = dx * -fz + dz * fx, r = k.radius + 0.04, over = Math.abs(u) - l / 2 - r, wide = Math.abs(q) - w / 2 - r;
      if (over > Math.max(0, ahead * Math.sign(u)) * dt * 2.5 || wide > Math.max(0, aside * Math.sign(q)) * dt * 2.5) return;
      // Hit by the bumper, by the flank or by a corner: only the speed into the face counts.
      const closing = over > wide ? Math.abs(ahead) : Math.abs(aside); if (closing < 0.5 || !this.breaks(t) || a.massKg * closing < k.breakAt) return;
      this.break(t, vx / speed, vz / speed, closing, a.massKg, v);
    });
  }
  /** Someone on foot, or an animal: runs over light things and kicks them away. */
  private run(e: Readonly<EntityState>, radius: number, dt: number, tick: number): void {
    const vx = e.velocity.x, vz = e.velocity.z, speed = Math.hypot(vx, vz); if (speed < 0.8) return; const mass = Object.hasOwn(ARCHETYPES, e.archetype) ? ARCHETYPES[e.archetype as ArchetypeKey].massKg : 70;
    this.grid.around(e.position.x, e.position.z, 2.5, (t) => {
      const dx = t.x - e.position.x, dz = t.z - e.position.z, k = KINDS[t.kind]; if (t.state !== 'up' || Math.hypot(dx, dz) > radius + k.radius + 0.06 + speed * dt * 2 || dx * vx + dz * vz <= 0 || Math.abs(t.y - e.position.y) > 1 || !this.breaks(t) || mass * speed < k.breakAt) return;
      if (tick - this.nudged < 6 && speed < 2) return; this.nudged = tick; this.break(t, vx / speed, vz / speed, speed * 0.8, mass, null);
    });
  }
  /** The shove of src/gameplay/combat.ts moves loose bodies only, so the thing in front of the player comes loose just before it. */
  private shoved(me: Readonly<EntityState>): void {
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), t = this.grid.nearest(me.position.x, me.position.z, 1.8, (q) => q.state === 'up' && !KINDS[q.kind].solid && Math.abs(q.y - me.position.y) < 1 && (q.x - me.position.x) * fx + (q.z - me.position.z) * fz > 0.5 * Math.hypot(q.x - me.position.x, q.z - me.position.z));
    if (t) this.break(t, fx, fz, 1, 70, null);
  }
  /** A crash the physics engine reports. True when it belonged to one of our things. */
  collided(e: Readonly<GameEvents['vehicle.collided']>): boolean {
    if (this.own.delete(e)) return true;
    if (e.other !== null) { const p = this.pieces.find((q) => q.id === e.other && q.id !== null); if (p?.thing) this.sound(p, Math.min(1, e.impulse / 400)); return p !== undefined; }
    const v = this.s.entities.get(e.vehicle), t = this.grid.nearest(e.at.x, e.at.z, 0.75, (q) => q.held); if (!t || !v || Math.abs(t.y - e.at.y) > 2.5) return false;
    // The sweep judged by the speed before the blow. What it left standing may still have taken a harder one, in a spin for example.
    const dx = t.x - v.position.x, dz = t.z - v.position.z, d = Math.hypot(dx, dz) || 1, mass = Object.hasOwn(ARCHETYPES, v.archetype) ? ARCHETYPES[v.archetype as ArchetypeKey].massKg : 1000;
    if (this.breaks(t) && e.impulse >= KINDS[t.kind].breakAt) { this.break(t, dx / d, dz / d, Math.min(20, e.impulse / mass), mass, null); return true; }
    this.fx.sounds.play('clang', t.x, t.y + 1, t.z, Math.min(1, 0.3 + e.impulse / 12000), 1.15); if (KINDS[t.kind].lamp) this.view.flicker(t.x, t.z); return true;
  }

  // ---- breaking

  private take(): Piece {
    let old: Piece | null = null, worst = -Infinity; const me = this.s.entities.get(this.s.entities.playerId)!.position;
    for (const p of this.pieces) { if (!p.thing) return p; const score = Math.hypot(p.thing.x - me.x, p.thing.z - me.z) + p.age * 0.5 + (p.restS > 1 ? 30 : 0); if (score > worst) { worst = score; old = p; } }
    // Its place stays empty; the thing comes back by the same rules as every other.
    this.release(old!, 'gone'); return old!;
  }
  /** dx, dz: direction of the blow; closing: m/s into the thing; by: the vehicle that pays with speed. */
  break(t: Thing, dx: number, dz: number, closing: number, mass: number, by: Readonly<EntityState> | null): Piece | null {
    if (t.state !== 'up' || !this.breaks(t)) return null; const k = KINDS[t.kind], p = this.take(), force = mass * closing, bent = k.bends > 0 && force < k.breakAt * k.bends;
    this.solids.drop(t); t.state = 'broken'; t.since = 0; this.away.push(t); this.version++; this.view.clear(t);
    Object.assign(p, { thing: t, way: bent ? 'topple' : k.way, id: null, age: 0, restS: 0, dx, dz, angle: 0.03, spin: 0, stop: Math.PI / 2, holds: false, landed: false, sx: 0, sz: 0, vx: 0, vz: 0, roll: 0, rollTo: 0, fell: 0, quiet: 0 } satisfies Partial<Piece>);
    if (p.way === 'topple') this.topple(p, k, t, dx, dz, closing, bent, by, force / Math.max(1, k.breakAt)); else this.launch(p, k, t, dx, dz, closing);
    if (by && this.s.physics.vehicle(by.id)) {
      // What the post took, and the speed the piece now has.
      const loss = Math.min(force * 0.55, k.breakAt * 0.6 + k.massKg * closing * 0.5), at = { x: t.x, y: by.position.y + 0.5, z: t.z };
      if (loss > 1) this.s.physics.impulse(by.id, { x: -dx * loss, y: 0, z: -dz * loss }, at);
      // Loose bodies up to 60 kg are reported by the physics engine itself.
      if (p.way === 'topple' || k.massKg > 60) { const e = { vehicle: by.id, other: null, impulse: Math.max(loss, 1), at }; this.own.add(e); this.s.events.emit('vehicle.collided', e); }
    }
    this.effects(p, k, t, dx, dz, closing); return p;
  }
  private topple(p: Piece, k: Kind, t: Thing, dx: number, dz: number, closing: number, bent: boolean, by: Readonly<EntityState> | null, over: number): void {
    const L = lengthOf(t); if (bent) { p.holds = true; p.stop = 0.45 + 0.75 * Math.min(1, Math.max(0, (over - 1) / Math.max(0.1, k.bends - 1))); p.spin = 2 + closing * 0.5; return; }
    // Falls ahead of the vehicle and a little to the side it was hit on, but never through a house.
    const side = by ? Math.sign((t.x - by.position.x) * -dz + (t.z - by.position.z) * dx) || 1 : 1; let best = -1, ax = dx, az = dz;
    for (const turn of [0.7, -0.7, 0.25, 1.2, -1.2]) { const c = Math.cos(turn * side), q = Math.sin(turn * side), x = dx * c - dz * q, z = dx * q + dz * c, hit = this.s.physics.raycast({ x: t.x + x * 0.3, y: t.y + 1.6, z: t.z + z * 0.3 }, { x, y: 0, z }, L, by?.id), room = hit && hit.entity === null ? hit.distance + 0.3 : L; if (room > best + 0.05) { best = room; ax = x; az = z; } if (room >= L) break; }
    p.dx = ax; p.dz = az; if (best < L) { p.stop = Math.max(0.12, Math.asin(Math.min(1, best / L))); p.holds = true; }
    p.spin = 0.35 + Math.min(1.5, closing * 0.07); p.vx = dx * closing * 0.3; p.vz = dz * closing * 0.3;
    // A lamp arm ends flat on the road: the pole rolls over until the arm points sideways.
    const arm = wrap(t.yaw - yawOf(ax, az)); p.rollTo = (arm >= 0 ? 1 : -1) * Math.PI / 2 - arm;
  }
  private launch(p: Piece, k: Kind, t: Thing, dx: number, dz: number, closing: number): void {
    const { entities, physics } = this.s, [x, y, z] = k.half, position = { x: t.x, y: t.y + y + 0.03, z: t.z };
    // A pickup, because the simulation refuses to run next to a prop that ARCHETYPES does not know.
    p.id = entities.spawn(EntityKind.Pickup, { authority: 'physics', archetype: 'impact.' + t.kind, position, yaw: t.yaw, tags: new Set(['impact']) });
    physics.addDynamic(p.id, { shape: 'box', half: { x, y, z } }, position, k.massKg, k.matter === 'metal' ? 'stone' : 'dirt');
    // The bumper hits below the middle, so the thing turns over while it flies. Heavy things leave to the side they were hit on, or they would lie on the bonnet. Water lifts a hydrant.
    const wet = t.kind === 'hydrant', heavy = k.massKg > 60, side = (t.id % 2 ? 1 : -1) * k.massKg * (heavy ? 2 + closing * 0.3 : 0), go = k.massKg * closing * (heavy ? 1.15 : 0.9), up = k.massKg * (wet ? 4.5 : 0.8 + closing * 0.22);
    physics.impulse(p.id, { x: dx * go - dz * side, y: up, z: dz * go + dx * side }, { x: position.x - dx * x * 0.3, y: position.y - y * (closing > 2.5 ? 0.35 : -0.5), z: position.z - dz * z * 0.3 });
  }
  private effects(p: Piece, k: Kind, t: Thing, dx: number, dz: number, closing: number): void {
    const { fx } = this, loud = Math.min(1, 0.35 + closing / 16);
    if (k.lamp) {
      const [up, out] = k.lamp, x = t.x - Math.sin(t.yaw) * out * t.scale, z = t.z - Math.cos(t.yaw) * out * t.scale; fx.bulb(x, t.y + up * t.scale, z, dx, dz); this.view.darken(t.x, t.z);
      fx.sounds.play('zap', x, t.y + up, z, 0.9); fx.sounds.play('clang', t.x, t.y + 0.5, t.z, loud, 0.8); this.scare(t.x, t.y, t.z, 12);
    } else if (t.kind === 'hydrant') { fx.gush(t.x, t.y, t.z); fx.sounds.play('clang', t.x, t.y + 0.5, t.z, loud, 0.95); fx.sounds.play('splash', t.x, t.y + 1, t.z, 0.9); this.scare(t.x, t.y, t.z, 12); }
    else fx.sounds.play(k.matter === 'metal' ? 'clang' : k.matter === 'wood' ? 'knock' : 'plastic', t.x, t.y + 0.5, t.z, loud, k.massKg < 20 && k.matter === 'metal' ? 1.4 : 1);
    if (t.kind === 'trashBin' || t.kind === 'litterBin') { fx.litter(t.x, t.y, t.z, dx, dz, closing, 12); fx.sounds.play('cans', t.x, t.y + 0.4, t.z, loud); }
    p.quiet = CREAK;
  }
  private scare(x: number, y: number, z: number, radius: number): void { const at = { x, y, z }; this.s.sim.startle(at, radius, 1); this.s.events.emit('crowd.startled', { at, radius }); }
  private sound(p: Piece, loud: number): void { if (p.quiet > 0 || !p.thing || loud < 0.08) return; p.quiet = 0.14; const e = p.id === null ? null : this.s.entities.get(p.id), at = e ? e.position : p.thing, k = KINDS[p.thing.kind]; this.fx.sounds.play(k.matter === 'metal' ? 'clang' : k.matter === 'wood' ? 'knock' : 'plastic', at.x, at.y, at.z, loud * 0.7, k.massKg < 30 ? 1.35 : 1); }

  // ---- falling

  private floor(p: Piece, x: number, z: number): number { const t = p.thing!; return this.s.world.terrainHeight(x, z) + (t.y - this.s.world.terrainHeight(t.x, t.z)) * (p.sx === 0 && p.sz === 0 ? 1 : 0.4); }
  /** The angle at which a fallen pole touches the ground, on a slope as well. */
  private lies(p: Piece): number { const t = p.thing!, L = lengthOf(t), x = t.x + p.sx, z = t.z + p.sz, y = this.footY(p); let a = Math.PI; for (const f of [0.4, 0.7, 1]) { const w = this.s.world.terrainHeight(x + p.dx * L * f, z + p.dz * L * f) + 0.09 - y; a = Math.min(a, Math.PI / 2 - Math.atan2(w, L * f)); } return a; }
  footY(p: Piece): number { const t = p.thing!; return p.sx === 0 && p.sz === 0 ? t.y : this.floor(p, t.x + p.sx, t.z + p.sz) + 0.09; }
  private step(p: Piece, dt: number): void {
    p.age += dt; p.quiet = Math.max(0, p.quiet - dt);
    if (p.way === 'fly') {
      const e = p.id === null ? null : this.s.entities.get(p.id); if (!e) { this.release(p, 'gone'); return; } const v = e.velocity, speed = Math.hypot(v.x, v.y, v.z);
      if (p.fell < -1.2 && v.y > p.fell * 0.4) this.sound(p, Math.min(1, -p.fell / 7)); p.fell = v.y; p.restS = speed < 0.12 ? p.restS + dt : 0; return;
    }
    if (p.landed && p.vx === 0 && p.vz === 0) { p.restS += dt; return; } const t = p.thing!, L = lengthOf(t);
    if (!p.landed) {
      if (p.holds && KINDS[t.kind].bends > 0) p.spin *= Math.exp(-dt * 2); else p.spin += 1.5 * G / L * Math.sin(p.angle) * dt; p.angle += Math.max(p.spin, p.holds ? 0.4 : -9) * dt;
      const end = p.holds ? Math.min(p.stop, this.lies(p)) : this.lies(p); p.stop = end; p.roll = p.rollTo * smooth(0.55, 1, p.angle / Math.max(0.2, end));
      if (p.angle >= end) {
        const hard = p.spin * L * 0.5; p.angle = end;
        if (hard > 1) { const x = t.x + p.sx, z = t.z + p.sz; this.fx.dust(x, this.footY(p), z, p.dx, p.dz, L * Math.sin(end), Math.min(1, hard / 9)); this.fx.sounds.play('clang', x + p.dx * L * 0.5, t.y + 0.2, z + p.dz * L * 0.5, Math.min(1, 0.25 + hard / 9), L > 6 ? 0.62 : 0.8); if (L > 4 && hard > 4) this.scare(x + p.dx * L * 0.5, t.y, z + p.dz * L * 0.5, 15); }
        if (p.holds || hard < 1.2) { p.landed = true; p.spin = 0; if (p.holds) p.vx = p.vz = 0; } else p.spin *= -0.2;
      }
    }
    // Once it has touched down the foot tears off the bolts and the pole slides until friction stops it.
    if (!p.holds && (p.landed || p.spin < 0 || p.sx !== 0 || p.sz !== 0)) { const v = Math.hypot(p.vx, p.vz), left = Math.max(0, v - 4.5 * dt); if (left < 0.05) p.vx = p.vz = 0; else { p.vx *= left / v; p.vz *= left / v; const nx = p.sx + p.vx * dt, nz = p.sz + p.vz * dt; if (this.s.world.buildingAt(t.x + nx, t.z + nz)) p.vx = p.vz = 0; else { p.sx = nx; p.sz = nz; } } if (p.landed) p.angle = this.lies(p); }
  }

  // ---- drawing and putting back

  private readonly q = new Quaternion(); private readonly turn = new Quaternion(); private readonly axis = new Vector3(); private readonly at = new Vector3(); private readonly size = new Vector3(); private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  /** Place of a piece for shapes that stand on their origin. */
  matrixOf(p: Piece, alpha: number, out: Matrix4): Matrix4 {
    const t = p.thing!; this.size.setScalar(t.scale);
    if (p.way === 'topple') { this.q.setFromAxisAngle(this.axis.set(p.dz, 0, -p.dx), p.angle).multiply(this.turn.setFromAxisAngle(this.axis.set(0, 1, 0), t.yaw + p.roll)); return out.compose(this.at.set(t.x + p.sx, this.footY(p), t.z + p.sz), this.q, this.size); }
    if (p.id === null || !this.s.entities.renderPose(p.id, alpha, this.pose)) return out.makeScale(0, 0, 0); const { position: o, yaw, pitch, roll } = this.pose;
    this.q.setFromAxisAngle(this.axis.set(0, 1, 0), yaw).multiply(this.turn.setFromAxisAngle(this.axis.set(1, 0, 0), pitch)).multiply(this.turn.setFromAxisAngle(this.axis.set(0, 0, 1), roll)); this.at.set(0, -KINDS[t.kind].half[1], 0).applyQuaternion(this.q); this.at.x += o.x; this.at.y += o.y; this.at.z += o.z; return out.compose(this.at, this.q, this.size);
  }
  private seen(x: number, y: number, z: number): boolean { const c = this.s.camera.position; if (Math.hypot(x - c.x, z - c.z) > SEEN) return false; this.ball.center.set(x, y + 2, z); this.ball.radius = 4; return this.frustum.intersectsSphere(this.ball); }
  private release(p: Piece, next: 'up' | 'gone'): void { if (p.id !== null) { this.s.physics.remove(p.id); if (this.s.entities.get(p.id)) this.s.entities.despawn(p.id); } if (p.thing) p.thing.state = next; p.thing = null; p.id = null; }
  private upkeep(me: Readonly<EntityState>): void {
    const { camera } = this.s; this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    for (let i = this.away.length - 1; i >= 0; i--) {
      const t = this.away[i]!, p = this.pieces.find((q) => q.thing === t), e = p?.id != null ? this.s.entities.get(p.id) : null, far = Math.hypot(t.x - me.position.x, t.z - me.position.z), here = e ? Math.hypot(e.position.x - me.position.x, e.position.z - me.position.z) : far;
      const over = Math.min(far, here) > AWAY, hidden = t.since >= BACK_S && Math.min(far, here) > CLOSE && !this.seen(t.x, t.y, t.z) && !(e && this.seen(e.position.x, e.position.y, e.position.z)); if (!over && !hidden || this.blocked(t)) continue;
      this.restore(t, p, i);
    }
  }
  /** Somebody has parked where it used to stand. */
  private blocked(t: Thing): boolean { for (const id of this.ids) { const v = this.s.entities.get(id); if (v && Math.hypot(v.position.x - t.x, v.position.z - t.z) < 4) return true; } return false; }
  private restore(t: Thing, p: Piece | undefined, i: number): void { if (p) this.release(p, 'up'); t.state = 'up'; t.since = 0; this.away[i] = this.away[this.away.length - 1]!; this.away.pop(); this.view.unclear(t); this.fx.stopWater(t.x, t.z); this.solids.raise(t); this.version++; }
  /** Everything stands again. */
  reset(): void { for (let i = this.away.length - 1; i >= 0; i--) { const t = this.away[i]!; this.restore(t, this.pieces.find((q) => q.thing === t), i); } this.own.clear(); this.ids.length = 0; this.lookAgain = 0; this.nudged = -99; }
}
