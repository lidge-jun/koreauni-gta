import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import type { Node, Object3D } from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraWorldMatrix, mx_noise_float, normalLocal, positionGeometry, smoothstep, uniform, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import type { VehicleController } from '../contracts/physics.ts';
import { Lens, scatter, severity } from '../physics/vehicle_damage.ts';
import type { Impact, VehicleDamage, Wreckable } from '../physics/vehicle_damage.ts';
import type { Visual } from './agents.ts';
import type { VehicleModel } from './vehicle_model.ts';
import { setVertex } from './vertex.ts';

/** Most of each kind at a time. The oldest makes room, nothing is allocated while playing, and a kind that shows nothing costs no draw call. */
export const MOST = { sparks: 360, shards: 220, smoke: 380, fire: 110, marks: 1500 } as const;
/** Nothing starts farther from the camera, metres. */
const REACH = 95;
/** Slip at which rubber stays on the road and at which it smokes, metres between two pieces of a mark, seconds until it has faded. */
const RUBBER = 0.28, SMOKES = 0.36, STEP = 0.24, FADE_S = 45;
/** Two cars that hit each other throw one shower of sparks between them: metres and seconds within which a second one is left out. */
const SAME_M = 1.6, SAME_S = 0.12;
/** No radiator and no oil: these neither steam nor burn. */
const ELECTRIC: ReadonlySet<string> = new Set(['kickboard', 'patrolCart']);
type Rgb = readonly [number, number, number];
const RUBBER_SMOKE: Rgb = [0.92, 0.92, 0.94], STEAM: Rgb = [0.86, 0.88, 0.9], OIL: Rgb = [0.035, 0.032, 0.03], DUST: Rgb = [0.46, 0.44, 0.4], CLEAR: Rgb = [0.66, 0.76, 0.78], RED: Rgb = [0.55, 0.02, 0.015], BLACK: Rgb = [0.025, 0.025, 0.028], STEEL: Rgb = [0.42, 0.42, 0.44];

/** Moving points in flat arrays. */
export class Pool {
  readonly max: number; /** x, y, z, floor */ readonly p: Float32Array; /** x, y, z, seed */ readonly v: Float32Array; /** r, g, b, strength */ readonly c: Float32Array; /** age, life, size at birth, size at the end */ readonly t: Float32Array;
  private next = 0; /** An upper limit, exact after step. */ alive = 0;
  constructor(max: number) { this.max = max; this.p = new Float32Array(max * 4); this.v = new Float32Array(max * 4); this.c = new Float32Array(max * 4); this.t = new Float32Array(max * 4); }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, from: number, to: number, c: Rgb, power: number, floor: number, seed: number): void {
    const o = this.next * 4, { p, v, t } = this; this.next = (this.next + 1) % this.max; this.alive = Math.min(this.max, this.alive + 1);
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = floor; v[o] = vx; v[o + 1] = vy; v[o + 2] = vz; v[o + 3] = seed; this.c[o] = c[0]; this.c[o + 1] = c[1]; this.c[o + 2] = c[2]; this.c[o + 3] = power; t[o] = 0; t[o + 1] = life; t[o + 2] = from; t[o + 3] = to;
  }
  /** drag: share of the speed lost per second. pull: m/s^2 downwards. bounce: share of the speed kept on the ground, below 0 there is none. */
  step(dt: number, drag: number, pull: number, bounce: number): void {
    if (this.alive === 0) return; const keep = Math.exp(-drag * dt), { p, v, t } = this; let n = 0;
    for (let o = 0; o < this.max * 4; o += 4) {
      if (t[o]! >= t[o + 1]!) continue; t[o] = t[o]! + dt; if (t[o]! < t[o + 1]!) n++; v[o] = v[o]! * keep; v[o + 1] = v[o + 1]! * keep - pull * dt; v[o + 2] = v[o + 2]! * keep; p[o] = p[o]! + v[o]! * dt; p[o + 1] = p[o + 1]! + v[o + 1]! * dt; p[o + 2] = p[o + 2]! + v[o + 2]! * dt;
      if (bounce >= 0 && p[o + 1]! < p[o + 3]!) { p[o + 1] = p[o + 3]!; v[o + 1] = Math.abs(v[o + 1]!) * bounce; v[o] = v[o]! * (0.4 + bounce); v[o + 2] = v[o + 2]! * (0.4 + bounce); }
    }
    this.alive = n;
  }
  clear(): void { this.t.fill(0); this.alive = 0; }
}
/** What one vehicle has shown already. */
export interface Trace { seen: number; pops: number; scrape: number; owed: number; steam: number; wheels: { x: number; y: number; z: number; on: boolean; owed: number }[] }
export const createTrace = (): Trace => ({ seen: 0, pops: 0, scrape: -99, owed: 0, steam: 0, wheels: Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0, on: false, owed: 0 })) });
export const resetTrace = (t: Trace): void => { t.seen = t.pops = t.owed = t.steam = 0; t.scrape = -99; for (const w of t.wheels) { w.on = false; w.owed = 0; } };
/** How many sparks a blow of so many m/s throws, 20 to 60, and none for a touch. */
export const impactTier = (blow: number): 0 | 1 | 2 => blow < 1.4 ? 0 : blow < 6 ? 1 : 2;
export const sparksOf = (blow: number): number => { const tier = impactTier(blow); return tier === 0 ? 0 : Math.round((tier === 1 ? 20 : 36) + (tier === 1 ? 16 : 24) * Math.min(1, severity(blow) * 1.25)); };
type Place = (v: Visual, p: Readonly<{ x: number; y: number; z: number }>, out: Vector3) => Vector3;
interface Batch { readonly mesh: Mesh; readonly parts: readonly InstancedBufferAttribute[]; readonly data: readonly Float32Array[] }

/** Sparks, broken glass, tyre marks, smoke, steam and flames of vehicles. A picture of what physics did, never a cause of anything. */
export class VehicleDamageFx {
  readonly root = new Group(); readonly sparks = new Pool(MOST.sparks); readonly shards = new Pool(MOST.shards); readonly smoke = new Pool(MOST.smoke); readonly fire = new Pool(MOST.fire);
  /** Pieces of tyre marks laid so far. */ marks = 0;
  private readonly m0 = new Float32Array(MOST.marks * 4); private readonly m1 = new Float32Array(MOST.marks * 4); private sent = 0;
  private readonly now = uniform(0); private readonly day = uniform(1); private clock = 0; private state = 0x51f2ab7;
  private readonly smokeBatch: Batch; private readonly fireBatch: Batch; private readonly sparkBatch: Batch; private readonly shardBatch: Batch; private readonly markBatch: Batch;
  private readonly last = { x: 0, z: 0, t: -9 }; private readonly at = new Vector3(); private readonly dir = new Vector3(); private readonly here = new Vector3(); private readonly place: Place;
  /** The shaders are asked for in the first frames, so that the first crash does not have to wait for them. */ private warm = 12;
  constructor(parent: Object3D, place: Place) {
    this.place = place; this.root.name = 'vehicle damage'; parent.add(this.root); const f = (n: number): Float32Array => new Float32Array(n * 4), plane = new PlaneGeometry(2, 2), chip = shardGeometry();
    this.markBatch = this.batch('tyre marks', plane, markMaterial(this.now), [this.m0, this.m1], 1); this.shardBatch = this.batch('shards', chip, shardMaterial(), [f(MOST.shards), f(MOST.shards), f(MOST.shards)], 0);
    this.smokeBatch = this.batch('vehicle smoke', plane, smokeMaterial(this.day), [f(MOST.smoke), f(MOST.smoke)], 4); this.fireBatch = this.batch('vehicle fire', plane, fireMaterial(), [f(MOST.fire), f(MOST.fire)], 5); this.sparkBatch = this.batch('metal sparks', plane, sparkMaterial(), [f(MOST.sparks), f(MOST.sparks), f(MOST.sparks)], 5);
  }
  private batch(name: string, shape: BufferGeometry, material: MeshBasicNodeMaterial | MeshStandardNodeMaterial, data: Float32Array[], order: number): Batch {
    const g = new InstancedBufferGeometry(); for (const k of ['position', 'normal', 'uv']) if (shape.getAttribute(k)) g.setAttribute(k, shape.getAttribute(k)); g.setIndex(shape.index); const parts = data.map((d, i) => { const a = new InstancedBufferAttribute(d, 4); g.setAttribute('i' + i, a); return a; });
    g.instanceCount = 0; const mesh = new Mesh(g, material); mesh.name = name; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false; this.root.add(mesh); return { mesh, parts, data };
  }
  /** Numbers for the picture only: the game must not notice how many sparks flew. */
  private r(): number { let x = this.state; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.state = x | 0; return (x >>> 0) / 4294967296; }
  private spread(k: number): number { return (this.r() - 0.5) * 2 * k; }

  /** Everything one vehicle does in a frame. c: null while the simulation moves it, w and d: null when it has never been hit. */
  car(v: Visual, m: VehicleModel, t: Trace, c: VehicleController | null, w: Wreckable | null, d: VehicleDamage | null, paint: Rgb, wet: number, dt: number): void {
    if (d && t.seen > d.serial) t.seen = 0;
    if (v.distance > REACH) { if (d) t.seen = d.serial; if (w) t.pops = w.pops; for (const q of t.wheels) q.on = false; return; }
    if (d) {
      for (t.seen = Math.max(t.seen, d.serial - 3); t.seen < d.serial;) { const i = d.impact(++t.seen); if (i) this.burst(v, m, i, paint); }
      if (d.scrape.tick !== t.scrape) { t.scrape = d.scrape.tick; this.grind(v, d, dt); }
      this.engineBay(v, m, t, d, dt);
    }
    if (w && w.pops !== t.pops) { if (w.pops > t.pops) this.pop(v, m, d !== null && d.smoke > 0); t.pops = w.pops; }
    this.tyres(v, m, t, c, w, wet, dt);
  }
  private world(v: Visual, x: number, y: number, z: number): Vector3 { this.here.set(x, y, z); return this.place(v, this.here, this.at); }
  /** Turns a direction of the vehicle into one of the world. Pitch and roll do not matter to a shower of sparks. */
  private turned(v: Visual, x: number, y: number, z: number): Vector3 { const s = Math.sin(v.yaw), k = Math.cos(v.yaw); return this.dir.set(x * k + z * s, y, z * k - x * s); }

  private burst(v: Visual, m: VehicleModel, i: Readonly<Impact>, paint: Rgb): void {
    const p = this.world(v, i.x, Math.max(0.3, i.y), i.z), { x, y, z } = p, push = this.turned(v, i.px, i.py, i.pz), nx = push.x, nz = push.z, floor = v.y + 0.02, s = severity(i.blow), tier = impactTier(i.blow), vx = v.vx, vz = v.vz;
    if (Math.hypot(x - this.last.x, z - this.last.z) > SAME_M || this.clock - this.last.t > SAME_S) {
      this.last.x = x; this.last.z = z; this.last.t = this.clock;
      // Mostly along the metal and back from what was hit: white hot at first, then orange.
      for (let n = sparksOf(i.blow); n > 0; n--) { const fast = 2.5 + this.r() * (5 + 9 * s), side = this.spread(1), white = this.r() < 0.35; this.sparks.add(x + this.spread(0.25), y + this.spread(0.15), z + this.spread(0.25), vx * 0.45 + (nx * 0.45 - nz * side) * fast, 0.8 + this.r() * fast * 0.6, vz * 0.45 + (nz * 0.45 + nx * side) * fast, 0.35 + this.r() * 0.7, 0.007 + this.r() * 0.005, 0.004, white ? [1, 0.93, 0.8] : [1, 0.5 + this.r() * 0.2, 0.13], white ? 9 : 5, floor, this.r()); }
      if (tier > 0 && i.blow > 2.5) for (let n = Math.round(3 + 9 * s + (tier === 2 ? 5 * s : 0)); n > 0; n--) this.smoke.add(x + this.spread(0.4), y + this.spread(0.25), z + this.spread(0.4), vx * 0.25 + nx + this.spread(1.4), 0.5 + this.r(), vz * 0.25 + nz + this.spread(1.4), 0.7 + this.r() * 0.8, 0.22, 0.9 + 1.2 * s, DUST, 0.2 + 0.14 * s + (tier === 2 ? 0.08 : 0), floor, this.r());
    }
    const pieces = (n: number, c: Rgb, size: number, px: number, py: number, pz: number): void => { for (; n > 0; n--) { const fast = 1.2 + this.r() * (2 + 5 * s); this.shards.add(px + this.spread(0.18), py + this.spread(0.1), pz + this.spread(0.18), vx * 0.55 + nx * fast * 0.5 + this.spread(fast), 1.2 + this.r() * fast * 0.8, vz * 0.55 + nz * fast * 0.5 + this.spread(fast), 5 + this.r() * 5, size * (0.6 + this.r() * 0.9), 0, c, 1, floor, this.r()); } };
    if (i.blow > 2) { pieces(Math.round(3 + 9 * s), BLACK, 0.06, x, y, z); pieces(Math.round(2 + 7 * s), paint, 0.05, x, y, z); if (s > 0.35) pieces(Math.round(6 * s), STEEL, 0.05, x, y, z); }
    // Every lamp that went throws its own glass, clear at the front and red at the back.
    for (const bit of [Lens.HeadLeft, Lens.HeadRight, Lens.TailLeft, Lens.TailRight]) if (i.broke & bit) { const front = bit <= Lens.HeadRight, left = bit === Lens.HeadLeft || bit === Lens.TailLeft, spots = front ? m.headlamps : m.tailLamps, spot = spots.find((q) => q.x < 0 === left) ?? null, q = spot ? this.world(v, spot.x, spot.y, spot.z) : this.world(v, i.x, 0.65, i.z); pieces(14, front ? CLEAR : RED, 0.035, q.x, q.y, q.z); }
    if (i.glass > 0.05) { const cowl = m.shell.cowl, q = Math.abs(i.px) > Math.abs(i.pz) ? this.world(v, Math.sign(i.x) * m.shell.side, m.shell.height * 0.75, 0) : this.world(v, i.x * 0.5, m.shell.height * 0.75, i.z < 0 ? cowl?.z ?? m.shell.front : m.shell.rear * 0.6); pieces(Math.round(6 + 34 * i.glass), CLEAR, 0.026, q.x, q.y, q.z); }
  }
  /** Sparks along a wall or the flank of another car for as long as they touch. */
  private grind(v: Visual, d: VehicleDamage, dt: number): void {
    const s = d.scrape, p = this.world(v, s.x, Math.max(0.25, s.y), s.z), { x, y, z } = p; let n = dt * Math.min(140, 30 + s.speed * 8); n = Math.floor(n) + (this.r() < n % 1 ? 1 : 0);
    for (; n > 0; n--) this.sparks.add(x + this.spread(0.12), y + this.spread(0.12), z + this.spread(0.12), v.vx * 0.5 + this.spread(2.2), 0.4 + this.r() * 2.4, v.vz * 0.5 + this.spread(2.2), 0.2 + this.r() * 0.45, 0.01, 0.004, [1, 0.62, 0.2], 3, v.y + 0.02, this.r());
  }
  /** White steam from the radiator, black smoke once the oil burns, and flames that come and go. */
  private engineBay(v: Visual, m: VehicleModel, t: Trace, d: VehicleDamage, dt: number): void {
    if (d.steam === 0 || ELECTRIC.has(v.key)) return; const { shell } = m, z = shell.cowl ? (shell.front + shell.cowl.z) / 2 - 0.25 : shell.front + 0.15, y = shell.cowl ? shell.cowl.y - 0.05 : Math.min(1.1, shell.height * 0.45), wide = shell.side * 0.55, drag = Math.min(0.5, 2 / (1 + v.speed));
    t.steam += dt * (5 + 13 * d.steam) * (d.smoke > 0 ? 0.6 : 1); for (; t.steam > 1; t.steam--) { const p = this.world(v, this.spread(wide), y, z + this.spread(0.3)); this.smoke.add(p.x, p.y, p.z, v.vx * drag + this.spread(0.35), 1.1 + this.r() * 0.9, v.vz * drag + this.spread(0.35), 1.1 + this.r() * 1.1, 0.14, 1 + 0.5 * d.steam, STEAM, 0.2 + 0.16 * d.steam, v.y, this.r()); }
    if (d.smoke === 0) return; const beat = scatter(d.id, Math.floor(this.clock * 2.6)), burning = d.fire > 0 ? beat < 0.55 + 0.45 * d.fire : beat < 0.16;
    t.owed += dt * (10 + 16 * d.smoke); for (; t.owed > 1; t.owed--) {
      const p = this.world(v, this.spread(wide), y, z + this.spread(0.35)); this.smoke.add(p.x, p.y + 0.1, p.z, v.vx * drag + this.spread(0.4), 1.5 + this.r() * 1.1, v.vz * drag + this.spread(0.4), 1.7 + this.r() * 1.6, 0.2, 1.7 + this.r() * 0.9, OIL, 0.34 + 0.34 * d.smoke, v.y, this.r());
      if (burning) for (let k = 0; k < 2; k++) this.fire.add(p.x + this.spread(0.2), p.y - 0.05, p.z + this.spread(0.2), v.vx * 0.85 + this.spread(0.3), 1.2 + this.r() * 1.5, v.vz * 0.85 + this.spread(0.3), 0.28 + this.r() * 0.35, 0.26 + 0.2 * Math.max(0.3, d.fire), 0.06, [1, 0.26 + this.r() * 0.16, 0.03], 2.4, v.y, this.r());
      if (burning && this.r() < 0.35) this.sparks.add(p.x, p.y, p.z, v.vx * 0.6 + this.spread(1.6), 1.5 + this.r() * 2.5, v.vz * 0.6 + this.spread(1.6), 0.4 + this.r() * 0.6, 0.009, 0.003, [1, 0.55, 0.15], 3, v.y + 0.02, this.r());
    }
  }
  /** Fuel that burns in the silencer. */
  private pop(v: Visual, m: VehicleModel, sick: boolean): void {
    const p = this.world(v, m.shell.side * 0.55, 0.32, m.shell.rear + 0.06), back = this.turned(v, 0, 0, 1), { x, y, z } = p, bx = back.x, bz = back.z;
    for (let i = 0; i < 5; i++) this.fire.add(x, y, z, v.vx + bx * (1.5 + this.r() * 3), 0.1 + this.r() * 0.3, v.vz + bz * (1.5 + this.r() * 3), 0.07 + this.r() * 0.09, 0.09, 0.03, [1, 0.5, 0.16], 3, v.y, this.r());
    for (let i = sick ? 5 : 2; i > 0; i--) this.smoke.add(x, y, z, v.vx * 0.3 + bx + this.spread(0.3), 0.2 + this.r() * 0.3, v.vz * 0.3 + bz + this.spread(0.3), 0.6 + this.r() * 0.5, 0.08, 0.6, sick ? OIL : DUST, sick ? 0.4 : 0.16, v.y, this.r());
  }
  /** Rubber and smoke. Physics tells how much every wheel slips; a car of the simulation leaves marks when it brakes hard. */
  private tyres(v: Visual, m: VehicleModel, t: Trace, c: VehicleController | null, w: Wreckable | null, wet: number, dt: number): void {
    const two = m.twoWheeler, count = two ? 2 : 4, drift = w ? Math.abs(w.drift) : 0, panic = c === null && v.speed > 4 && v.accel < -6.5 ? 0.62 : 0, wide = two ? 0.045 : Math.min(0.15, 0.06 + m.wheelRadius * 0.12);
    for (let i = 0; i < count; i++) {
      const q = t.wheels[i]!, wheel = c?.wheels[i], front = two ? i === 0 : i < 2, soft = wheel !== undefined && (wheel.surface === 'grass' || wheel.surface === 'dirt' || wheel.surface === 'ice' || wheel.surface === 'water' || wheel.surface === 'indoor'), slip = wheel ? (wheel.contact ? wheel.slip : 0) : panic;
      if (slip < RUBBER || soft || v.speed < 1.5) { q.on = false; q.owed = 0; continue; }
      const hub = front ? m.hubFront : m.hubRear, p = this.world(v, two ? 0 : i % 2 ? Math.abs(hub.x) : -Math.abs(hub.x), 0.02, hub.z), { x, y, z } = p, k = Math.min(1, (slip - RUBBER) / 0.4), dry = 1 - 0.65 * Math.min(1, wet * 1.6);
      if (!q.on) { q.on = true; q.x = x; q.y = y; q.z = z; } else { const far = Math.hypot(x - q.x, z - q.z); if (far > STEP) { if (far < 4) this.mark(q, x, y, z, wide, (0.42 + 0.5 * k) * dry); q.x = x; q.y = y; q.z = z; } }
      if (slip < SMOKES) continue;
      // The tail of a drifting car disappears in its own smoke.
      q.owed += dt * (7 + 26 * k * (front ? 0.45 : 1) + (front ? 0 : 22 * Math.min(1, drift * 1.6))) * Math.min(1, v.speed / 6) * dry; for (; q.owed > 1; q.owed--) this.smoke.add(x + this.spread(0.12), y + 0.14, z + this.spread(0.12), v.vx * 0.22 + this.spread(0.9), 0.35 + this.r() * 0.7, v.vz * 0.22 + this.spread(0.9), 1 + this.r() * 1.3, 0.24, 1.5 + this.r() * 1.3, RUBBER_SMOKE, 0.2 + 0.26 * k, y, this.r());
    }
  }
  private mark(q: { x: number; y: number; z: number }, x: number, y: number, z: number, wide: number, strength: number): void {
    // Pieces meet end to end. Where they overlapped, the road would show a darker bar.
    const o = (this.marks % MOST.marks) * 4, a = this.m0, b = this.m1, k = 0.5 + 0.004 / Math.max(0.1, Math.hypot(x - q.x, z - q.z)); a[o] = (q.x + x) / 2; a[o + 1] = (q.y + y) / 2; a[o + 2] = (q.z + z) / 2; a[o + 3] = this.clock; b[o] = (x - q.x) * k; b[o + 1] = (z - q.z) * k; b[o + 2] = (y - q.y) * k; b[o + 3] = Math.round(wide * 100) + Math.min(0.97, strength); this.marks++;
  }

  /** Moves everything on by a frame and sends what is alive to the graphics card. */
  end(dt: number, dark: boolean): void {
    this.clock += dt; this.smoke.step(dt, 1.25, -0.35, -1); this.fire.step(dt, 1.5, -1.2, -1); this.sparks.step(dt, 0.55, 9.81, 0.38); this.shards.step(dt, 0.25, 9.81, 0.3);
    this.now.value = this.clock; this.day.value += ((dark ? 0.16 : 1) - this.day.value) * (1 - Math.exp(-dt / 0.6)); const warm = this.warm > 0; if (warm) this.warm--;
    this.pack(this.smokeBatch, this.smoke, warm, softly); this.pack(this.fireBatch, this.fire, warm, softly); this.pack(this.sparkBatch, this.sparks, warm, asStreak); this.pack(this.shardBatch, this.shards, warm, asShard); this.sendMarks(warm);
  }
  private pack(b: Batch, s: Pool, warm: boolean, write: Writer): void {
    let n = 0; if (s.alive > 0) for (let o = 0; o < s.max * 4; o += 4) if (s.t[o]! < s.t[o + 1]!) write(s, o, b.data, n++ * 4);
    (b.mesh.geometry as InstancedBufferGeometry).instanceCount = n; b.mesh.visible = n > 0 || warm; if (n > 0) for (const a of b.parts) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
  }
  /** Marks stay where they are, so only new ones travel. */
  private sendMarks(warm: boolean): void {
    const b = this.markBatch, n = Math.min(this.marks, MOST.marks); (b.mesh.geometry as InstancedBufferGeometry).instanceCount = n; b.mesh.visible = n > 0 || warm; if (this.marks === this.sent) return;
    const whole = this.marks - this.sent >= MOST.marks || Math.floor(this.marks / MOST.marks) !== Math.floor(this.sent / MOST.marks), first = this.sent % MOST.marks; for (const a of b.parts) { a.clearUpdateRanges(); if (!whole) a.addUpdateRange(first * 4, (this.marks - this.sent) * 4); a.needsUpdate = true; } this.sent = this.marks;
  }
  clear(): void { for (const p of [this.smoke, this.fire, this.sparks, this.shards]) p.clear(); this.marks = this.sent = 0; this.m1.fill(0); this.last.t = -9; for (const a of this.markBatch.parts) { a.clearUpdateRanges(); a.needsUpdate = true; } }
  dispose(): void { this.root.removeFromParent(); for (const b of [this.smokeBatch, this.fireBatch, this.sparkBatch, this.shardBatch, this.markBatch]) { b.mesh.geometry.dispose(); (b.mesh.material as MeshBasicNodeMaterial).dispose(); } }
}
type Writer = (s: Pool, o: number, out: readonly Float32Array[], n: number) => void;
/** Clouds: place and size, colour and seed plus strength. */
const softly: Writer = (s, o, out, n) => { const a = out[0]!, b = out[1]!, u = s.t[o]! / s.t[o + 1]!, grow = 1 - (1 - u) ** 2.2; a[n] = s.p[o]!; a[n + 1] = s.p[o + 1]!; a[n + 2] = s.p[o + 2]!; a[n + 3] = s.t[o + 2]! + (s.t[o + 3]! - s.t[o + 2]!) * grow; b[n] = s.c[o]!; b[n + 1] = s.c[o + 1]!; b[n + 2] = s.c[o + 2]!; b[n + 3] = Math.floor(s.v[o + 3]! * 60) + Math.max(0.004, Math.min(0.99, Math.min(1, s.c[o + 3]!) * Math.min(1, u * 9) * (1 - u) ** 1.3)); };
/** Streaks: place and width, half the way of one exposure, colour that cools. */
const asStreak: Writer = (s, o, out, n) => { const a = out[0]!, b = out[1]!, c = out[2]!, u = s.t[o]! / s.t[o + 1]!, hot = s.c[o + 3]! * (1 - u); a[n] = s.p[o]!; a[n + 1] = s.p[o + 1]!; a[n + 2] = s.p[o + 2]!; a[n + 3] = s.t[o + 2]!; for (let i = 0; i < 3; i++) b[n + i] = s.v[o + i]! * 0.019; b[n + 3] = 0; c[n] = s.c[o]! * hot; c[n + 1] = s.c[o + 1]! * hot * (1 - 0.45 * u); c[n + 2] = s.c[o + 2]! * hot * (1 - 0.8 * u); c[n + 3] = 0; };
/** Shards: place and size, two turns and their speed settled on the ground, colour. */
const asShard: Writer = (s, o, out, n) => { const a = out[0]!, b = out[1]!, c = out[2]!, seed = s.v[o + 3]!, left = s.t[o + 1]! - s.t[o]!, flying = s.p[o + 1]! > s.p[o + 3]! + 0.015, spin = s.t[o]! * (9 + 14 * seed); a[n] = s.p[o]!; a[n + 1] = s.p[o + 1]!; a[n + 2] = s.p[o + 2]!; a[n + 3] = s.t[o + 2]! * Math.min(1, left * 1.5); b[n] = flying ? spin : 0.12 * seed; b[n + 1] = seed * 6.28 + (flying ? spin * 0.6 : 0); b[n + 2] = 0.5 + seed; b[n + 3] = 0; c[n] = s.c[o]!; c[n + 1] = s.c[o + 1]!; c[n + 2] = s.c[o + 2]!; c[n + 3] = 0; };

type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
const inst = (n: string): V4 => attribute(n, 'vec4') as unknown as V4, set = (v: unknown, to: unknown): void => { (v as { assign(n: unknown): void }).assign(to); };
const axis = (x: number, y: number, z: number): V3 => (cameraWorldMatrix as unknown as { mul(v: unknown): V4 }).mul(vec4(x, y, z, 0)).xyz as unknown as V3;
const flat = (): MeshBasicNodeMaterial => { const m = new MeshBasicNodeMaterial(); m.transparent = true; m.depthWrite = false; m.side = DoubleSide; return m; };
/** A splinter: three corners, bent a little so that it catches the light on one side at a time. */
function shardGeometry(): BufferGeometry { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-0.6, 0, 0.4, 0.75, 0.05, 0.25, 0.1, 0.2, -0.8, -0.5, 0.12, -0.35]), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0.1, 0.2, 0.98, 0, -0.1, 0.98, -0.2, -0.25, 0.96, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; }
const cloud = (m: MeshBasicNodeMaterial, name: string): V4 => { const a = inst('i0'), col = varyingProperty('vec4', name) as unknown as V4; m.positionNode = Fn(() => { set(col, inst('i1')); return a.xyz.add(axis(1, 0, 0).mul(positionGeometry.x).add(axis(0, 1, 0).mul(positionGeometry.y)).mul(a.w)); })() as never; return col; };
function smokeMaterial(day: F): MeshBasicNodeMaterial {
  const m = flat(), col = cloud(m, 'vCarSmoke'), p = uv().sub(0.5).mul(2), seed = col.w.floor(), torn = mx_noise_float(p.mul(1.6).add(vec2(seed.mul(1.31), seed.mul(0.77)))).mul(0.5).add(mx_noise_float(p.mul(3.7).add(seed.mul(2.1))).mul(0.26)), d = p.length().add(torn.mul(0.8));
  // Lit from above, darker underneath.
  m.colorNode = col.rgb.mul(day).mul(p.y.mul(0.2).add(0.86).add(torn.mul(0.16))) as never; m.opacityNode = smoothstep(0.98, 0.1, d).mul(smoothstep(1, 0.78, p.length())).mul(col.w.fract()) as never; return m;
}
function fireMaterial(): MeshBasicNodeMaterial {
  const m = flat(), col = cloud(m, 'vCarFire'); m.blending = AdditiveBlending; m.fog = false; const p = uv().sub(0.5).mul(2), seed = col.w.floor(), torn = mx_noise_float(p.mul(vec2(2.4, 1.3)).add(vec2(seed.mul(1.7), seed.mul(0.9)))), core = smoothstep(0.95, 0.05, p.length().add(torn.mul(0.7))).toVar();
  m.colorNode = col.rgb.mul(core).add(vec3(0.8, 0.5, 0.12).mul(core.pow(4))).mul(col.w.fract()).mul(2.3) as never; return m;
}
function sparkMaterial(): MeshBasicNodeMaterial {
  const m = flat(), a = inst('i0'), b = inst('i1'), col = varyingProperty('vec3', 'vCarSpark') as unknown as V3; m.blending = AdditiveBlending; m.fog = false;
  m.positionNode = Fn(() => { set(col, inst('i2').rgb); const side = b.xyz.cross(cameraPosition.sub(a.xyz)).add(1e-5).normalize(); return a.xyz.add(b.xyz.mul(positionGeometry.y)).add(side.mul(positionGeometry.x).mul(a.w)); })() as never;
  const x = uv().x.sub(0.5).mul(2).abs(); m.colorNode = col.mul(x.oneMinus()).mul(uv().y.mul(1.7).add(0.2)) as never; return m;
}
function shardMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.16, metalness: 0.35, side: DoubleSide }), a = inst('i0'), b = inst('i1'), col = varyingProperty('vec3', 'vCarShard') as unknown as V3;
  setVertex(m, () => {
    set(col, inst('i2').rgb); const sx = b.x.sin(), kx = b.x.cos(), sy = b.y.sin(), ky = b.y.cos(), turn = (v: V3): V3 => { const y = v.y.mul(kx).sub(v.z.mul(sx)), z = v.y.mul(sx).add(v.z.mul(kx)); return vec3(v.x.mul(ky).add(z.mul(sy)) as never, y as never, z.mul(ky).sub(v.x.mul(sy)) as never) as unknown as V3; };
    set(normalLocal, turn(attribute('normal', 'vec3') as unknown as V3)); return turn(positionGeometry.mul(vec3(b.z as never, 0.4, 1)) as unknown as V3).mul(a.w).add(a.xyz);
  });
  m.colorNode = col as never; return m;
}
/** Black strips on the road, darkest at both edges, where the shoulder of the tyre presses. */
function markMaterial(now: F): MeshBasicNodeMaterial {
  const m = flat(), a = inst('i0'), b = inst('i1'), dark = varyingProperty('float', 'vCarMark') as unknown as F; m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -7;
  m.positionNode = Fn(() => { set(dark, b.w.fract().mul(smoothstep(FADE_S, FADE_S * 0.6, now.sub(a.w)))); const l = vec2(b.x as never, b.y as never).length().max(1e-4), half = b.w.floor().div(100), x = positionGeometry.x.mul(half), y = positionGeometry.y; return vec3(a.x.add(b.x.mul(y)).add(b.y.div(l).mul(x)) as never, a.y.add(b.z.mul(y)) as never, a.z.add(b.y.mul(y)).sub(b.x.div(l).mul(x)) as never); })() as never;
  const x = uv().x.sub(0.5).mul(2).abs(), shoulder = smoothstep(0.25, 0.8, x).mul(0.3).add(0.7), groove = x.mul(10).cos().mul(0.12).add(0.88); m.colorNode = vec3(0.009, 0.009, 0.01) as never; m.opacityNode = dark.mul(smoothstep(1, 0.82, x)).mul(shoulder).mul(groove) as never; return m;
}
