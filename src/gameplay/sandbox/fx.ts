import { AdditiveBlending, BoxGeometry, Color, DoubleSide, Euler, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraWorldMatrix, mx_noise_float, positionGeometry, smoothstep, uniform, uv, varyingProperty, vec2, vec4 } from 'three/tsl';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { FrameCtx } from '../../contracts/loop.ts';
import { vehicleSpec } from '../../physics/profiles.ts';
import type { VehicleSpec } from '../../physics/profiles.ts';
import type { Kit } from '../kit.ts';

const PUFFS = 320, SPARKS = 260, CHIPS = 72, MARKS = 1400;
/** Nothing is spawned farther from the camera, metres. */
const REACH = 90;
/** Slip at which rubber starts to stay on the road, metres between two pieces of a mark, seconds until it has faded. */
const RUBBER = 0.3, STEP = 0.22, FADE_S = 34;
type Rgb = readonly [number, number, number];
const TYRE: Rgb = [0.74, 0.74, 0.76], EARTH: Rgb = [0.5, 0.4, 0.29], GRIT: Rgb = [0.6, 0.57, 0.52], SPRAY: Rgb = [0.7, 0.74, 0.78], STEAM: Rgb = [0.62, 0.62, 0.63], SNOW: Rgb = [0.9, 0.94, 0.98];
const finite = (v: number, fallback: number): number => Number.isFinite(v) ? v : fallback;
const nonNegative = (v: number, fallback = 0): number => Math.max(0, finite(v, fallback));

/** A fixed number of moving things in flat arrays. The oldest makes room for the newest, and nothing is allocated while playing. */
export class Swarm {
  readonly p: Float32Array; readonly v: Float32Array; readonly rgb: Float32Array;
  /** seconds lived and to live, metres at birth and at the end, strength */ readonly age: Float32Array; readonly life: Float32Array; readonly from: Float32Array; readonly to: Float32Array; readonly power: Float32Array; readonly floor: Float32Array; readonly seed: Float32Array;
  readonly max: number; private next = 0;
  constructor(max: number) { this.max = max; const f = (n = 1): Float32Array => new Float32Array(max * n); this.p = f(3); this.v = f(3); this.rgb = f(3); this.age = f(); this.life = f(); this.from = f(); this.to = f(); this.power = f(); this.floor = f(); this.seed = f(); }
  get alive(): number { let n = 0; for (let i = 0; i < this.max; i++) if (this.age[i]! < this.life[i]!) n++; return n; }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, from: number, to: number, power: number, c: Rgb, floor: number, seed: number): void {
    const i = this.next, o = i * 3; this.next = (i + 1) % this.max; this.p[o] = finite(x, 0); this.p[o + 1] = finite(y, 0); this.p[o + 2] = finite(z, 0); this.v[o] = finite(vx, 0); this.v[o + 1] = finite(vy, 0); this.v[o + 2] = finite(vz, 0); this.rgb[o] = finite(c[0], 1); this.rgb[o + 1] = finite(c[1], 1); this.rgb[o + 2] = finite(c[2], 1);
    this.age[i] = 0; this.life[i] = nonNegative(life); this.from[i] = finite(from, 0); this.to[i] = finite(to, 0); this.power[i] = nonNegative(power); this.floor[i] = finite(floor, 0); this.seed[i] = finite(seed, 0);
  }
  /** drag: share of the speed lost per second; pull: m/s^2 downwards; bounce: share of the speed kept on the ground, negative = no ground. */
  step(dt: number, drag: number, pull: number, bounce: number): void {
    const step = Math.min(0.1, nonNegative(dt)), keep = Math.exp(-nonNegative(drag) * step), gravity = finite(pull, 0), { p, v } = this;
    for (let i = 0; i < this.max; i++) {
      if (this.age[i]! >= this.life[i]!) continue; const o = i * 3; this.age[i] = finite(this.age[i]!, 0) + step; v[o] = finite(v[o]!, 0) * keep; v[o + 2] = finite(v[o + 2]!, 0) * keep; v[o + 1] = finite(v[o + 1]!, 0) * keep - gravity * step;
      p[o] = finite(p[o]!, 0) + v[o]! * step; p[o + 1] = finite(p[o + 1]!, 0) + v[o + 1]! * step; p[o + 2] = finite(p[o + 2]!, 0) + v[o + 2]! * step;
      if (bounce >= 0 && p[o + 1]! < this.floor[i]!) { p[o + 1] = this.floor[i]!; v[o + 1] = Math.abs(v[o + 1]!) * bounce; v[o] = v[o]! * (0.35 + bounce); v[o + 2] = v[o + 2]! * (0.35 + bounce); }
    }
  }
  clear(): void { this.age.fill(0); this.life.fill(0); }
}
interface Batch { mesh: Mesh; parts: InstancedBufferAttribute[]; data: Float32Array[] }
interface Trail { x: number; y: number; z: number; on: boolean; owed: number }

/** Smoke, dust, sparks, broken pieces and rubber on the road. A picture of what physics did, never a cause of anything. */
export class Fx {
  readonly puffs = new Swarm(PUFFS); readonly sparks = new Swarm(SPARKS); readonly chips = new Swarm(CHIPS);
  /** Pieces of tyre marks laid so far. */ marks = 0;
  private readonly kit: Kit; private readonly wrecks: () => Iterable<EntityId>; private readonly root = new Group(); private readonly off: (() => void)[];
  private readonly trails = new Map<EntityId, Trail[]>(); private readonly specs = new Map<string, VehicleSpec>(); private readonly steam = new Map<EntityId, number>();
  private readonly m0 = new Float32Array(MARKS * 4); private readonly m1 = new Float32Array(MARKS * 4); private sent = 0;
  private puffBatch: Batch | null = null; private sparkBatch: Batch | null = null; private markBatch: Batch | null = null; private chipMesh: InstancedMesh | null = null;
  private clock = 0; private readonly now = uniform(0); private readonly day = uniform(1); private shock = 0; private owed = 0; private state = 0x2f6e2b1;
  private readonly at = new Vector3(); private readonly q = new Quaternion(); private readonly e = new Euler(0, 0, 0, 'YXZ'); private readonly m4 = new Matrix4(); private readonly size = new Vector3(); private readonly paint = new Color();
  constructor(kit: Kit, wrecks: () => Iterable<EntityId>) {
    this.kit = kit; this.wrecks = wrecks; this.root.name = 'effects'; kit.s.scene.add(this.root);
    this.off = [kit.s.events.on('vehicle.collided', (e) => { this.crash(e); }), kit.s.events.on('footstep', (e) => { this.foot(e); })];
  }
  /** Numbers for the picture only: the game itself must not notice how many sparks flew. */
  private r(): number { let x = this.state; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.state = x | 0; return (x >>> 0) / 4294967296; }
  private spread(k: number): number { return (this.r() - 0.5) * 2 * k; }
  private get share(): number { return this.kit.s.quality.current.tier === 'low' ? 0.5 : 1; }
  private near(p: Readonly<{ x: number; z: number }>): boolean { const c = this.kit.s.camera.position, me = this.kit.s.entities.get(this.kit.s.entities.playerId)?.position, x = finite(p.x, Infinity), z = finite(p.z, Infinity); return Math.hypot(x - finite(c.x, 0), z - finite(c.z, 0)) < REACH || (me !== undefined && Math.hypot(x - finite(me.x, 0), z - finite(me.z, 0)) < REACH); }
  private dirt(surface: string): { c: Rgb; k: number } {
    if (surface === 'dirt' || surface === 'grass') return { c: EARTH, k: 1 }; if (surface === 'ice') return { c: SNOW, k: 0.7 }; if (surface === 'water' || this.kit.s.environment.wetness > 0.45) return { c: SPRAY, k: 0.6 }; return { c: GRIT, k: 0.45 };
  }

  private crash(e: Readonly<GameEvents['vehicle.collided']>): void {
    const { entities } = this.kit.s, v = entities.get(e.vehicle), other = e.other === null ? null : entities.get(e.other); if (!v || !this.near(e.at)) return;
    const hard = other === null || other.kind === EntityKind.Vehicle, k = Math.min(1, nonNegative(e.impulse) / 14000), n = Math.min(1, nonNegative(this.share, 1)), g = finite(v.position.y, 0), x = finite(e.at.x, v.position.x), z = finite(e.at.z, v.position.z), y = Math.max(g + 0.25, finite(e.at.y, g));
    const vx = finite(v.velocity.x, 0), vz = finite(v.velocity.z, 0);
    if (!hard) { for (let i = 0; i < 3 * n; i++) this.puffs.add(x + this.spread(0.2), y, z + this.spread(0.2), vx * 0.2 + this.spread(0.8), 0.5 + this.r(), vz * 0.2 + this.spread(0.8), 0.5 + this.r() * 0.3, 0.15, 0.7, 0.22, GRIT, g, this.r()); return; }
    if (k < 0.12) return;
    // Sparks and pieces keep some of the speed and leave on the side of the blow.
    const cx = x - finite(v.position.x, x), cz = z - finite(v.position.z, z), l = Math.hypot(cx, cz) || 1, nx = cx / l, nz = cz / l;
    for (let i = 0; i < (12 + 46 * k) * n; i++) { const s = 2 + this.r() * 7 * (0.5 + k); this.sparks.add(x, y, z, vx * 0.5 + nx * s * 0.8 + this.spread(s * 0.42), 1 + this.r() * s * 0.8, vz * 0.5 + nz * s * 0.8 + this.spread(s * 0.42), 0.25 + this.r() * 0.55, 0.012, 0.004, 1.4 + this.r() * 2, [1, 0.62 + this.r() * 0.25, 0.22], g + 0.02, this.r()); }
    if (k > 0.25) for (let i = 0; i < (4 + 14 * k) * n; i++) { const s = 1.5 + this.r() * 4 * (0.5 + k), glass = this.r() < 0.4, c: Rgb = glass ? [0.55, 0.62, 0.62] : this.r() < 0.5 ? [0.04, 0.04, 0.045] : [0.33, 0.34, 0.36]; this.chips.add(x + this.spread(0.4), y, z + this.spread(0.4), vx * 0.55 + nx * s * 0.58 + this.spread(s * 0.42), 1.5 + this.r() * s, vz * 0.55 + nz * s * 0.58 + this.spread(s * 0.42), 3.5 + this.r() * 3, glass ? 0.03 : 0.05 + this.r() * 0.09, 0, 1, c, g + 0.02, this.r()); }
    for (let i = 0; i < (4 + 9 * k) * n; i++) this.puffs.add(x + this.spread(0.5), y + this.spread(0.2), z + this.spread(0.5), vx * 0.25 + nx * 0.45 + this.spread(1.6), 0.6 + this.r() * 1.2, vz * 0.25 + nz * 0.45 + this.spread(1.6), 0.8 + this.r() * 0.9, 0.3, 1.3 + 1.4 * k, 0.24 + 0.16 * k, i % 3 ? GRIT : STEAM, g, this.r());
  }
  private foot(e: Readonly<GameEvents['footstep']>): void {
    const who = this.kit.s.entities.get(e.id); if (!who || nonNegative(e.speed) < 5 || !this.near(who.position)) return; const { c, k } = this.dirt(e.surface), p = who.position, bx = -finite(who.velocity.x, 0) * 0.12, bz = -finite(who.velocity.z, 0) * 0.12;
    for (let i = 0; i < 2; i++) this.puffs.add(p.x + this.spread(0.12), p.y + 0.05, p.z + this.spread(0.12), bx + this.spread(0.4), 0.25 + this.r() * 0.4, bz + this.spread(0.4), 0.35 + this.r() * 0.3, 0.07, 0.42, 0.3 * k, c, p.y, this.r());
  }

  /** The player's body: dust under skidding feet and a ring of it after a landing. */
  private runner(me: Readonly<EntityState>, dt: number): void {
    const c = this.kit.s.physics.character(me.id); if (!c || !this.near(me.position)) { this.shock = 0; return; }
    const { c: tint, k } = this.dirt(c.surface), p = me.position, speed = Math.hypot(finite(me.velocity.x, 0), finite(me.velocity.z, 0)), f = c.feel, landing = nonNegative(f.shock);
    if (landing > this.shock + 1 && landing > 5) { const n = Math.round((6 + landing) * this.share); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + this.r(), s = 0.9 + landing * 0.12; this.puffs.add(p.x + Math.cos(a) * 0.18, p.y + 0.05, p.z + Math.sin(a) * 0.18, Math.cos(a) * s, 0.2 + this.r() * 0.3, Math.sin(a) * s, 0.45 + this.r() * 0.3, 0.1, 0.55, 0.36 * k, tint, p.y, this.r()); } }
    this.shock = landing;
    if (!c.grounded || speed < 2 || (f.state !== 'slide' && me.downedS <= 0)) return;
    this.owed = nonNegative(this.owed) + nonNegative(dt) * 34 * this.share; for (; this.owed > 1; this.owed--) this.puffs.add(p.x + this.spread(0.2), p.y + 0.06, p.z + this.spread(0.2), finite(me.velocity.x, 0) * 0.35 + this.spread(0.6), 0.3 + this.r() * 0.6, finite(me.velocity.z, 0) * 0.35 + this.spread(0.6), 0.4 + this.r() * 0.4, 0.1, 0.7, 0.42 * k, tint, p.y, this.r());
  }
  /** Rubber and smoke from every wheel that slips. */
  private wheels(id: EntityId, dt: number): void {
    const { s } = this.kit, v = s.entities.get(id), c = s.physics.vehicle(id); if (!v || !c || !Object.hasOwn(ARCHETYPES, v.archetype)) return;
    let spec = this.specs.get(v.archetype); if (!spec) this.specs.set(v.archetype, (spec = vehicleSpec(v.archetype as ArchetypeKey)));
    let trail = this.trails.get(id); if (!trail) this.trails.set(id, (trail = spec.wheels.map(() => ({ x: 0, y: 0, z: 0, on: false, owed: 0 }))));
    if (!this.near(v.position)) { for (const t of trail) t.on = false; return; }
    const speed = Math.hypot(finite(v.velocity.x, 0), finite(v.velocity.z, 0)), wide = spec.twoWheeler ? 0.05 : 0.1, heavy = Math.min(1.5, 0.8 + spec.massKg / 9000); this.q.setFromEuler(this.e.set(finite(v.pitch, 0), finite(v.yaw, 0), finite(v.roll, 0)));
    c.wheels.forEach((w, i) => {
      const t = trail![i]!; if (!w.contact || w.slip < RUBBER || speed < 1.5) { t.on = false; return; }
      const a = spec!.wheels[i]!.at, p = this.at.set(a.x, 0, a.z).applyQuaternion(this.q), x = v.position.x + p.x, y = v.position.y + p.y, z = v.position.z + p.z, soft = w.surface === 'dirt' || w.surface === 'grass', k = Math.min(1, (w.slip - RUBBER) / 0.45), wet = s.environment.wetness > 0.45;
      if (!t.on) { t.on = true; t.x = x; t.y = y; t.z = z; }
      else if (Math.hypot(x - t.x, z - t.z) > STEP) { if (Math.hypot(x - t.x, z - t.z) < 4 && w.surface !== 'ice' && w.surface !== 'water') this.mark(t, x, y, z, wide, (0.3 + 0.5 * k) * (wet ? 0.35 : 1) * (soft ? -1 : 1)); t.x = x; t.y = y; t.z = z; }
      t.owed += dt * (8 + 30 * k) * Math.min(1, speed / 7) * this.share * (wet && !soft ? 0.6 : 1); const tint = soft ? EARTH : w.surface === 'ice' ? SNOW : wet ? SPRAY : TYRE;
      for (; t.owed > 1; t.owed--) this.puffs.add(x + this.spread(0.14), y + 0.12, z + this.spread(0.14), v.velocity.x * 0.18 + this.spread(0.7), 0.5 + this.r() * 0.7, v.velocity.z * 0.18 + this.spread(0.7), 0.8 + this.r() * 0.8, 0.28 * heavy, (1.3 + this.r() * 1.1) * heavy, 0.16 + 0.22 * k, tint, y, this.r());
    });
  }
  private mark(t: Trail, x: number, y: number, z: number, wide: number, strength: number): void {
    const o = (this.marks % MARKS) * 4, a = this.m0, b = this.m1; a[o] = (t.x + x) / 2; a[o + 1] = (t.y + y) / 2 + 0.014; a[o + 2] = (t.z + z) / 2; a[o + 3] = this.clock;
    // Pieces overlap a little, so that a bend has no gaps. The sign of the width tells torn earth from rubber.
    const k = 0.5 + 0.03 / Math.max(0.1, Math.hypot(x - t.x, z - t.z)); b[o] = (x - t.x) * k; b[o + 1] = (z - t.z) * k; b[o + 2] = (y - t.y) * k; b[o + 3] = Math.sign(strength) * (Math.round(wide * 100) + Math.min(0.99, Math.abs(strength))); this.marks++;
  }

  /** Moves everything on by a frame. Works without a screen. */
  simulate(dt: number): void {
    const { s } = this.kit, me = s.entities.get(s.entities.playerId), step = Math.min(0.1, nonNegative(dt)); this.clock = nonNegative(this.clock) + step;
    if (me) { if (me.vehicle === null) this.runner(me, step); else this.wheels(me.vehicle, step); }
    for (const id of this.wrecks()) {
      this.wheels(id, step); const v = s.entities.get(id); if (!v || !this.near(v.position)) continue;
      // Steam from under a crushed bonnet.
      let owed = (this.steam.get(id) ?? 0) + dt * 7 * this.share; const l = ARCHETYPES[v.archetype as ArchetypeKey]?.size[0] ?? 4; for (; owed > 1; owed--) this.puffs.add(v.position.x - Math.sin(v.yaw) * l * 0.4 + this.spread(0.4), v.position.y + 0.95, v.position.z - Math.cos(v.yaw) * l * 0.4 + this.spread(0.4), this.spread(0.25), 0.9 + this.r() * 0.5, this.spread(0.25), 1.5 + this.r(), 0.18, 1.1, 0.2, STEAM, v.position.y, this.r()); this.steam.set(id, owed);
    }
    for (const id of this.trails.keys()) if (!s.entities.get(id)) { this.trails.delete(id); this.steam.delete(id); }
    this.puffs.step(step, 1.7, -0.25, -1); this.sparks.step(step, 0.7, 9.81, 0.35); this.chips.step(step, 0.25, 9.81, 0.32);
  }
  frame(c: FrameCtx): void {
    const dt = Math.min(0.1, nonNegative(c.frameDt)); this.simulate(dt); if (typeof document === 'undefined') return; if (!this.puffBatch) this.build();
    this.now.value = this.clock; const env = this.kit.s.environment; this.day.value = 1 - 0.86 * env.night;
    this.sendPuffs(); this.sendSparks(); this.sendChips(); this.sendMarks();
  }
  private sendPuffs(): void {
    const s = this.puffs, b = this.puffBatch!, [a0, a1] = b.data as [Float32Array, Float32Array]; let n = 0;
    for (let i = 0; i < s.max; i++) { const u = s.age[i]! / s.life[i]!; if (!(u < 1)) continue; const o = n++ * 4, j = i * 3, grow = 1 - (1 - u) ** 2.2; a0[o] = s.p[j]!; a0[o + 1] = s.p[j + 1]!; a0[o + 2] = s.p[j + 2]!; a0[o + 3] = s.from[i]! + (s.to[i]! - s.from[i]!) * grow; a1[o] = s.rgb[j]!; a1[o + 1] = s.rgb[j + 1]!; a1[o + 2] = s.rgb[j + 2]!; a1[o + 3] = Math.floor(s.seed[i]! * 60) + Math.max(0.004, Math.min(0.99, s.power[i]! * Math.min(1, u * 9) * (1 - u) ** 1.4)); }
    this.send(b, n);
  }
  private sendSparks(): void {
    const s = this.sparks, b = this.sparkBatch!, [a0, a1, a2] = b.data as [Float32Array, Float32Array, Float32Array]; let n = 0;
    for (let i = 0; i < s.max; i++) { const u = s.age[i]! / s.life[i]!; if (!(u < 1)) continue; const o = n++ * 4, j = i * 3, h = s.power[i]! * (1 - u); for (let d = 0; d < 3; d++) { a0[o + d] = s.p[j + d]!; a1[o + d] = s.v[j + d]! * 0.018; a2[o + d] = s.rgb[j + d]! * h; } a0[o + 3] = s.from[i]!; }
    this.send(b, n);
  }
  private sendChips(): void {
    const s = this.chips, m = this.chipMesh!; let n = 0;
    for (let i = 0; i < s.max; i++) { const left = s.life[i]! - s.age[i]!; if (left <= 0) continue; const j = i * 3, k = s.seed[i]!, moving = Math.abs(s.v[j]!) + Math.abs(s.v[j + 2]!) > 0.15, spin = moving ? s.age[i]! * (8 + 9 * k) : k * 6, w = s.from[i]! * Math.min(1, left * 2); m.setMatrixAt(n, this.m4.compose(this.at.set(s.p[j]!, s.p[j + 1]!, s.p[j + 2]!), this.q.setFromEuler(this.e.set(moving ? spin : 0, k * 6.3 + (moving ? spin * 0.4 : 0), 0)), this.size.set(w, w * 0.25, w * (0.5 + k)))); m.setColorAt(n++, this.paint.setRGB(s.rgb[j]!, s.rgb[j + 1]!, s.rgb[j + 2]!)); }
    m.count = n; m.visible = n > 0; if (n > 0) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  /** Marks stay where they are, so only new ones travel to the graphics card. */
  private sendMarks(): void {
    const b = this.markBatch!, g = b.mesh.geometry as InstancedBufferGeometry, total = Math.min(this.marks, MARKS); g.instanceCount = total; b.mesh.visible = total > 0; if (this.marks === this.sent) return;
    const whole = this.marks - this.sent >= MARKS || Math.floor(this.marks / MARKS) !== Math.floor(this.sent / MARKS), first = this.sent % MARKS; for (const a of b.parts) { a.clearUpdateRanges(); if (!whole) a.addUpdateRange(first * 4, (this.marks - this.sent) * 4); a.needsUpdate = true; } this.sent = this.marks;
  }
  private send(b: Batch, n: number): void { (b.mesh.geometry as InstancedBufferGeometry).instanceCount = n; b.mesh.visible = n > 0; if (n > 0) for (const a of b.parts) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; } }
  private batch(material: MeshBasicNodeMaterial, arrays: Float32Array[], order: number): Batch {
    const g = new InstancedBufferGeometry(), plane = new PlaneGeometry(2, 2); g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv')); g.setIndex(plane.index);
    const parts = arrays.map((d, i) => { const a = new InstancedBufferAttribute(d, 4); g.setAttribute('i' + i, a); return a; }); g.instanceCount = 0; const mesh = new Mesh(g, material); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false; this.root.add(mesh); return { mesh, parts, data: arrays };
  }
  private build(): void {
    const f = (n: number): Float32Array => new Float32Array(n * 4); this.markBatch = this.batch(markMaterial(this.now), [this.m0, this.m1], 1); this.puffBatch = this.batch(puffMaterial(this.day), [f(PUFFS), f(PUFFS)], 4); this.sparkBatch = this.batch(sparkMaterial(), [f(SPARKS), f(SPARKS), f(SPARKS)], 5);
    const m = this.chipMesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 0.45, metalness: 0.25 }), CHIPS); m.setColorAt(0, this.paint.setRGB(1, 1, 1)); m.castShadow = true; m.frustumCulled = false; m.count = 0; m.visible = false; this.root.add(m);
  }
  reset(): void { this.puffs.clear(); this.sparks.clear(); this.chips.clear(); this.trails.clear(); this.steam.clear(); this.m0.fill(0); this.m1.fill(0); this.marks = this.sent = 0; this.clock = this.shock = this.owed = 0; if (this.markBatch) for (const a of this.markBatch.parts) { a.clearUpdateRanges(); a.needsUpdate = true; } }
  dispose(): void { for (const f of this.off) f(); this.root.removeFromParent(); for (const b of [this.puffBatch, this.sparkBatch, this.markBatch]) if (b) { b.mesh.geometry.dispose(); (b.mesh.material as MeshBasicNodeMaterial).dispose(); } if (this.chipMesh) { this.chipMesh.geometry.dispose(); (this.chipMesh.material as MeshStandardMaterial).dispose(); this.chipMesh.dispose(); } }
}

type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
const inst = (n: string): V4 => attribute(n, 'vec4') as unknown as V4;
const set = (v: unknown, to: unknown): void => { (v as { assign(n: unknown): void }).assign(to); };
const axis = (x: number, y: number, z: number): V3 => (cameraWorldMatrix as unknown as { mul(v: unknown): V4 }).mul(vec4(x, y, z, 0)).xyz as unknown as V3;
const flat = (): MeshBasicNodeMaterial => { const m = new MeshBasicNodeMaterial(); m.transparent = true; m.depthWrite = false; m.side = DoubleSide; return m; };
/** Soft clouds that face the camera; every one is torn differently. */
function puffMaterial(day: Node<'float'>): MeshBasicNodeMaterial {
  const m = flat(), a = inst('i0'), b = inst('i1'), col = varyingProperty('vec4', 'vPuff') as unknown as V4;
  m.positionNode = Fn(() => { set(col, b); return a.xyz.add(axis(1, 0, 0).mul(positionGeometry.x).add(axis(0, 1, 0).mul(positionGeometry.y)).mul(a.w)); })() as never;
  const p = uv().sub(0.5).mul(2), seed = col.w.floor(), torn = mx_noise_float(p.mul(1.7).add(vec2(seed.mul(1.37), seed.mul(0.71)))).mul(0.5).add(mx_noise_float(p.mul(4.1).add(seed.mul(2.3))).mul(0.22)), d = p.length().add(torn.mul(0.75));
  m.colorNode = col.rgb.mul(day).mul(p.y.mul(0.13).add(0.9)) as never; m.opacityNode = smoothstep(0.98, 0.12, d).mul(smoothstep(1, 0.8, p.length())).mul(col.w.fract()) as never; return m;
}
/** Thin streaks along their own way. */
function sparkMaterial(): MeshBasicNodeMaterial {
  const m = flat(), a = inst('i0'), b = inst('i1'), col = varyingProperty('vec3', 'vSpark') as unknown as V3; m.blending = AdditiveBlending; m.fog = false;
  m.positionNode = Fn(() => { set(col, inst('i2').rgb); const side = b.xyz.cross(cameraPosition.sub(a.xyz)).add(1e-5).normalize(); return a.xyz.add(b.xyz.mul(positionGeometry.y)).add(side.mul(positionGeometry.x).mul(a.w)); })() as never;
  const x = uv().x.sub(0.5).mul(2).abs(); m.colorNode = col.mul(x.oneMinus()).mul(uv().y.mul(1.6).add(0.2)) as never; return m;
}
/** Strips that lie on the road. */
function markMaterial(now: Node<'float'>): MeshBasicNodeMaterial {
  const m = flat(), a = inst('i0'), b = inst('i1'), info = varyingProperty('vec2', 'vMark') as unknown as Node<'vec2'>; m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -6;
  m.positionNode = Fn(() => {
    const w = b.w.abs(), age = now.sub(a.w); set(info, vec2(w.fract().mul(smoothstep(FADE_S, FADE_S * 0.6, age)), b.w.sign())); const l = vec2(b.x, b.y).length().max(1e-4), half = w.floor().div(100), x = positionGeometry.x.mul(half), y = positionGeometry.y;
    return vec4(a.x.add(b.x.mul(y)).add(b.y.div(l).mul(x)), a.y.add(b.z.mul(y)), a.z.add(b.y.mul(y)).sub(b.x.div(l).mul(x)), 1).xyz;
  })() as never;
  const x = uv().x.sub(0.5).mul(2).abs(), tread = x.mul(9).cos().mul(0.14).add(0.86);
  m.colorNode = info.y.greaterThan(0).select(vec4(0.012, 0.012, 0.014, 1), vec4(0.034, 0.026, 0.017, 1)).rgb as never; m.opacityNode = info.x.mul(smoothstep(1, 0.72, x)).mul(tread) as never; return m;
}
