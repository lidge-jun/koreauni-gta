import { Euler, Group, Mesh, SkinnedMesh, Vector3 } from 'three/webgpu';
import type { Bone, MeshStandardMaterial } from 'three/webgpu';
import { heroMaterial, studentMaterial } from './hero_look.ts';
import { directJoints } from './fitted.ts';
import type { Fitted, Joints } from './fitted.ts';
import { blinkAt } from './surface.ts';
import type { Pictures } from './crowd_material.ts';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { EntityId } from '../contracts/entity.ts';
import type { Services } from '../contracts/loop.ts';
import type { CharacterController, VehicleController } from '../contracts/physics.ts';
import { wrap } from './agents.ts';
import type { Visual } from './agents.ts';
import { HeroMoves, heroAction } from './hero_moves.ts';
import { HeroInteractions } from './hero_interactions/index.ts';
import type { Beat } from './hero_moves.ts';
import { SEATS, bonesOf } from './moves.ts';
import type { MoveSet } from './moves.ts';
import { HIP, createPose } from './pose.ts';
import type { PoseData } from './pose.ts';
import { seatOf, seatPoint } from './riders.ts';
import type { Traffic } from './traffic.ts';
import { Plant } from './plant.ts';

type State = 'foot' | 'air' | 'skate' | 'down' | 'rise' | 'car' | 'bike' | 'board' | 'mount' | 'chair';
/** Seconds that a change of state takes in the picture. The game itself never waits for it. */
/** Half the width of a rolled up body, metres. */
const TUCK_R = 0.40;
/** Hip joints of somebody astride above the back they sit on, metres. */
const ASTRIDE = 0.10;
const BLEND: Readonly<Record<State, number>> = { foot: 0.16, air: 0.09, skate: 0.2, down: 0.08, rise: 0.12, car: 0.55, bike: 0.42, board: 0.3, mount: 0.45, chair: 0.4 };
const RISE_S = 1.3;
const ease = (from: number, to: number, tau: number, dt: number): number => to + (from - to) * Math.exp(-dt / tau);

/** The player's body: worked out joint by joint every frame. */
export class Hero {
  readonly root = new Group();
  private readonly s: Services; private readonly traffic: Traffic; private readonly set: MoveSet; private readonly moves: HeroMoves; private readonly pose: PoseData; private readonly joints: Joints; private readonly plant: Plant;
  private readonly from: { r: Float32Array; hip: Float32Array }; private readonly fromAt = new Vector3(); private fromYaw = 0;
  private readonly beat: Beat = { speed: 0, phase: 0, time: 0, ahead: 0, side: 0, turn: 0, rise: 0, airS: 0, sink: 0, look: 0, lookUp: 0, tired: 0, feel: null, steer: 0, skid: 0, slide: 0, crouch: 0 };
  private state: State = 'foot'; private since = 9; private still = 1; private sinkV = 0; private fallS = 0; private tumble = 0; private tucked = 0; private shoveS = -1; private shoutS = 0; private staggerS = -1; private stopped = 1; private wasAir = false; private landed = 0; private stepPhase = 0; private doorS = 0; private ride: Visual | null = null; private readonly at = new Vector3(); private readonly p = new Vector3(); private readonly last = new Vector3(); private yaw = 0; private readonly off: (() => void)[];
  private calm = 0;
  private readonly interactions: HeroInteractions;
  /** How far the lids are closed, 0 to 1. */
  get shut(): number { return this.closed; }
  private closed = 0;

  /** One function for every mesh with lids. */ private readonly lids: ((shut: number) => void)[] = [];

  /** wear: colours and surface of a body from build/make_crowd.py, or the fitted skeleton of a model of its own; null keeps the materials of the file. */
  constructor(s: Services, file: GLTF, set: MoveSet, traffic: Traffic, wear: Pictures | Fitted | null) {
    const fit = wear && 'joints' in wear ? wear : null, pictures = wear && !('joints' in wear) ? wear : null;
    this.s = s; this.set = set; this.traffic = traffic; this.pose = createPose(set.rig); this.moves = new HeroMoves(set, bonesOf(set.rig), this.pose); this.plant = new Plant(set.rig, bonesOf(set.rig), (x, z, y) => s.world.ground(x, z, y)?.y ?? null); this.from = { r: new Float32Array(this.pose.r.length), hip: new Float32Array(3) };
    const model = clone(file.scene); this.root.name = 'player'; this.root.rotation.order = 'YXZ'; this.root.add(model); s.scene.add(this.root); model.updateMatrixWorld(true);
    model.traverse((o) => { if (o instanceof Mesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; const m = o.material as MeshStandardMaterial; if (fit) { const worn = studentMaterial(o, m); o.material = worn.material; this.lids.push(worn.lids); } else if (pictures) o.material = heroMaterial(o, m.name, pictures); else if (m.alphaTest > 0) m.alphaTest = 0.4; const at = o.morphTargetDictionary?.blink, on = o.morphTargetInfluences; if (at !== undefined && on) this.lids.push((shut) => { on[at] = shut; }); } });
    const found = new Map<string, Bone>(); model.traverse((o) => { if (o instanceof SkinnedMesh) for (const b of o.skeleton.bones) found.set(b.name, b); });
    const find = (n: string): Bone => { const b = found.get(n); if (!b) throw new Error('the player has no bone ' + n); return b; }; this.joints = fit ? fit.joints(find) : directJoints(set.rig, find); this.pose.r.set(set.rig.restR);
    this.interactions = new HeroInteractions(s, set, this.root);
    const mine = (id: EntityId): boolean => id === s.entities.playerId;
    this.off = [
      s.events.on('place.entered', e => this.interactions.passage(e.placeId)),
      s.events.on('place.left', e => this.interactions.passage(e.placeId)),
      s.events.on('entity.damaged', (e) => { if (mine(e.target) && e.amount > 0) this.staggerS = 0; }), s.events.on('vehicle.entered', (e) => { if (mine(e.actor)) this.doorS = 0.9; }), s.events.on('vehicle.exited', (e) => { if (mine(e.actor)) this.doorS = 0.7; })];
  }

  /** Footsteps are game events, so they are counted per tick and not per picture. */
  tick(dt: number): void {
    const s = this.s, me = s.entities.get(s.entities.playerId); if (!me) return; if (s.input.pressed('shove')) this.shoveS = 0; if (s.input.pressed('megaphone')) this.shoutS = 0.9;
    const c = me.vehicle === null ? s.physics.character(me.id) : null; if (!c) { this.wasAir = false; return; } const speed = Math.hypot(c.velocity.x, c.velocity.z);
    if (c.grounded && c.feel.state !== 'slide' && speed > 0.6 && c.profile === 'foot' && me.downedS <= 0) { const half = this.moves.stride(speed) / 2; this.stepPhase += (speed * dt) / half; if (this.stepPhase >= 1) { this.stepPhase -= 1; s.events.emit('footstep', { id: me.id, surface: c.surface, speed }); } }
    if (c.grounded && this.wasAir) s.events.emit('footstep', { id: me.id, surface: c.surface, speed: Math.max(speed, c.landingSpeed) }); this.wasAir = !c.grounded;
  }

  frame(v: Visual | null, _alpha: number, dt: number, _wet: number): void {
    const s = this.s, me = s.entities.get(s.entities.playerId); this.root.visible = v !== null && me !== null; if (!v || !me) return;
    const ride = me.vehicle !== null ? this.traffic : null, rv = ride && me.vehicle !== null ? this.findRide(me.vehicle) : null, body: CharacterController | null = s.physics.character(me.vehicle ?? me.id), car: VehicleController | null = me.vehicle !== null ? s.physics.vehicle(me.vehicle) : null, k = this.beat, f = (car ?? body)?.feel ?? null;
    k.time += dt; k.feel = f; k.speed = ease(k.speed, v.speed, 0.05, dt); k.ahead = ease(k.ahead, f ? f.accelAhead : v.accel, 0.07, dt); k.side = ease(k.side, f ? f.accelSide : 0, 0.07, dt); k.turn = ease(k.turn, v.turn, 0.06, dt); k.airS = f?.airS ?? 0; k.rise = me.velocity.y; k.tired = ease(k.tired, body && me.vehicle === null ? 1 - body.stamina : 0, 0.8, dt); k.steer = car ? ease(k.steer, car.wheels[0]?.steer ?? 0, 0.06, dt) : 0;
    const skids = me.vehicle === null && body?.profile === 'foot' && f?.state === 'slide', hip = skids && f!.tip > 0.5; k.skid = ease(k.skid, skids && !hip ? 1 : 0, skids ? 0.045 : 0.07, dt); k.slide = ease(k.slide, hip ? 1 : 0, hip ? 0.07 : 0.11, dt); k.crouch = ease(k.crouch, me.vehicle === null && !skids && body?.profile === 'foot' && body.grounded && s.input.value('crouch') > 0.5 ? 1 : 0, 0.09, dt);
    // Landings press the legs together; a damped spring brings the body up again.
    const shock = f?.shock ?? 0; if (shock > this.landed + 0.5) this.sinkV += Math.min(3.1, shock * 0.29); this.landed = shock; for (let left = dt; left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); this.sinkV += (-190 * k.sink - 21 * this.sinkV) * h; k.sink = Math.max(-0.03, Math.min(0.40, k.sink + this.sinkV * h)); }
    this.still = ease(this.still, v.speed < 0.35 ? 1 : 0, v.speed < 0.35 ? 0.10 : 0.06, dt); this.stopped = ease(this.stopped, v.speed < 0.7 ? 1 : 0, 0.12, dt); if (v.speed > 0.05) { const st = this.moves.stride(k.speed); k.phase += v.moved / st; k.phase -= Math.floor(k.phase); }
    const looking = this.s.camera.rotation, view = wrap(looking.y - v.yaw), wantLook = Math.abs(view) < 2.1 ? view : 0; k.look = ease(k.look, Math.max(-1.1, Math.min(1.1, wantLook * 0.75 + k.turn * 0.12)), 0.14, dt); k.lookUp = ease(k.lookUp, looking.x + 0.1, 0.2, dt);

    const down = me.downedS > 0; let next: State = 'foot'; const profile = body?.profile;
    if (down) next = 'down'; else if (this.state === 'down' || (this.state === 'rise' && this.fallS < RISE_S && v.speed < 1.2)) next = 'rise'; else if (rv) { const key = rv.key; next = car ? (key === 'scooter' ? 'bike' : key === 'kickboard' ? 'board' : 'car') : profile === 'chair' ? 'chair' : 'mount'; } else if (profile === 'skate') next = 'skate'; else if (body && !body.grounded && k.airS > 0.07) next = 'air';
    if (next !== 'foot') this.plant.release(); if (next !== this.state) this.change(next); this.since += dt; const m = this.moves;
    if (next === 'skate' && f) { this.calm = ease(this.calm, f.strideHz, 0.1, dt); k.phase = this.skatePhase(f.stride); }
    switch (next) {
      case 'foot': m.foot(k, skids ? 0 : this.still); if (skids || k.skid + k.slide > 0.1) this.plant.release(); else this.plant.apply(this.pose, v.x, v.y, v.z, v.yaw, this.still, dt); break; case 'air': m.air(k); break; case 'skate': m.skate(k); break; case 'car': m.sit(k, 'drive'); m.head(k, 0.8); break; case 'bike': m.bike(k, false, this.stopped); break; case 'board': m.bike(k, true, this.stopped); break; case 'mount': m.mount(k); break; case 'chair': m.chair(k); break;
      case 'down': this.fallS += dt; m.down(Math.min(1, this.fallS / (v.speed > 3 ? 0.75 : 1.5)), this.roll(v.speed, dt)); break; case 'rise': this.fallS += dt; m.getUp(Math.min(1, this.fallS / RISE_S)); break;
    }
    if (this.shoveS >= 0) { this.shoveS += dt / 0.42; if (next === 'foot') m.shove(this.shoveS); if (this.shoveS >= 1) this.shoveS = -1; } if (this.shoutS > 0) { this.shoutS -= dt; if (next !== 'down') m.shout(Math.min(1, Math.min((0.9 - this.shoutS) / 0.12, this.shoutS / 0.2))); } if (this.staggerS >= 0) { this.staggerS += dt / 0.55; if (next === 'foot') m.stagger(Math.min(1, this.staggerS), Math.sin(Math.min(1, this.staggerS) * Math.PI) * 0.8); if (this.staggerS >= 1) this.staggerS = -1; }
    // Lids stay shut while lying on the ground.
    const shut = this.lids.length === 0 ? 0 : next === 'down' && this.fallS > 0.6 ? 1 : blinkAt(k.time, 0.37); this.closed = shut; for (const l of this.lids) l(shut);
    this.show(v, rv, next, dt);
  }
  private half = 0; private lastStride = 0;
  /** The physics counts single pushes; two of them, left and right, make a full cycle. */
  private skatePhase(stride: number): number { if (stride < this.lastStride - 0.5) this.half ^= 1; this.lastStride = stride; return (this.half + stride) / 2; }
  private findRide(id: EntityId): Visual | null { const r = this.ride; if (r && r.id === id) return r; return (this.ride = this.lookup(id)); }
  /** Set by the module: finds the drawn thing of an entity. */ lookup: (id: EntityId) => Visual | null = () => null;
  /** Set by the module: where the back of an animal carries its rider. */ saddle: (v: Visual, out: Vector3) => boolean = () => false; private readonly tip = new Euler(0, 0, 0, 'YXZ');
  private change(next: State): void { this.from.r.set(this.pose.r); this.from.hip.set(this.pose.hip); this.fromAt.copy(this.last); this.fromYaw = this.yaw; this.state = next; this.since = 0; if (next === 'down' || next === 'rise') this.fallS = 0; if (next === 'down') this.tumble = this.tucked = 0; }

  private show(v: Visual, rv: Visual | null, state: State, dt: number): void {
    const { pose, from, root, at } = this, t = Math.min(1, this.since / BLEND[state]), w = t * t * (3 - 2 * t); let yaw = v.yaw, pitch = 0, roll = 0; at.set(v.x, v.y, v.z);
    if (rv) {
      const c = this.traffic.stateOf(rv); yaw = rv.yaw; pitch = rv.pitch; roll = rv.roll;
      if (c?.kit) { const how = state === 'mount' ? 'straddle' : state === 'chair' ? 'chair' : seatOf(rv.key).move; pitch += c.dive; roll += c.sway; if (state === 'mount' || state === 'chair') at.set(rv.x, rv.y, rv.z); else this.traffic.toWorld(rv, c, seatPoint(c, how, this.p), at); c.door = this.doorS > 0 ? Math.min(1, this.doorS / 0.35) * 1.05 : 0; } else at.set(rv.x, rv.y, rv.z);
      if (state === 'chair' || state === 'mount') { const f = this.beat.feel; if (f) roll += f.lean * (state === 'chair' ? 0.6 : 0.8); }
      // The hips meet the back wherever a stride carries it.
      if (state === 'mount') { const s = SEATS.straddle.hip; if (!this.saddle(rv, at)) at.set(rv.x, rv.y + 0.99, rv.z); this.p.set(0, s[0] - ASTRIDE, s[1]).applyEuler(this.tip.set(-pitch, yaw + Math.PI, -roll)); at.sub(this.p); }
    } else if (this.ride) { const c = this.traffic.stateOf(this.ride); if (c) c.door = this.doorS > 0 ? Math.min(1, this.doorS / 0.35) * 1.05 : 0; if (this.doorS <= 0) this.ride = null; }
    this.doorS = Math.max(0, this.doorS - dt);
    const n = pose.r.length; if (w < 1) for (let i = 0; i < n; i += 4) { let d = 0; for (let j = 0; j < 4; j++) d += from.r[i + j]! * pose.r[i + j]!; const s = d < 0 ? -1 : 1; let l = 0; for (let j = 0; j < 4; j++) { const q = from.r[i + j]! * (1 - w) + pose.r[i + j]! * s * w; this.q[j] = q; l += q * q; } l = 1 / Math.sqrt(l || 1); for (let j = 0; j < 4; j++) pose.r[i + j] = this.q[j]! * l; }
    if (w < 1) for (let j = 0; j < 3; j++) pose.hip[j] = from.hip[j]! + (pose.hip[j]! - from.hip[j]!) * w;
    // Getting in and out is a short path of the whole body, with a small hop onto two wheels.
    if (w < 1 && (rv || this.doorS > 0) && this.fromAt.distanceTo(at) < 4) { const hop = Math.sin(w * Math.PI) * (state === 'bike' || state === 'mount' ? 0.16 : 0.03); at.lerpVectors(this.fromAt, at, w); at.y += hop; yaw = this.fromYaw + wrap(yaw - this.fromYaw) * w; pitch *= w; roll *= w; }
    const blocked = this.staggerS >= 0 || this.shoveS >= 0 || this.shoutS > 0 || heroAction.move !== 'none' || heroAction.guard > 0.1 ||
      this.beat.skid + this.beat.slide + this.beat.crouch > 0.1 || this.beat.airS > 0 || Boolean(this.s.input?.pressed?.('jump'));
    yaw = this.interactions.apply(pose, at, yaw, dt, v.speed, state, t, blocked);
    root.position.copy(at); root.rotation.set(-pitch + this.tumbleAngle(state), yaw + Math.PI, -roll); if (state === 'down' && this.tucked > 0.01) this.pivot(at); this.last.copy(at); this.yaw = yaw;
    this.joints.write(pose);
  }
  private readonly q = [0, 0, 0, 0];
  /** Turns the falling body over while it still moves and always finishes the turn. Returns how far it is rolled up, 0..1. */
  private roll(speed: number, dt: number): number {
    const turn = Math.PI * 2, done = this.tumble % turn; let left = 0;
    if (speed > 2) { this.tumble += Math.min(9, speed * 1.1) * dt; left = turn; }
    else if (done > 0.6) { left = turn - done; this.tumble += Math.min(left, Math.max(3.5, Math.min(8, left * 4)) * dt); if (left < 0.06) this.tumble = 0; }
    else this.tumble = ease(done, 0, 0.1, dt);
    this.tucked = ease(this.tucked, left > 1.1 ? 1 : 0, left > 1.1 ? 0.06 : 0.12, dt); return this.tucked;
  }
  /** A rolled up body turns about its middle, which stays its own half width above the ground. */
  private pivot(at: Vector3): void {
    const { root, tucked: a } = this, y = this.pose.wt[HIP * 3 + 1]! - 0.03; this.p.set(0, y, 0.14 * a).applyQuaternion(root.quaternion); root.position.set(at.x - this.p.x, at.y + y + (TUCK_R + this.moves.up - y) * a - this.p.y, at.z - this.p.z);
  }
  private tumbleAngle(state: State): number { return state === 'down' ? this.tumble : 0; }
  reset(): void { this.interactions.reset(); this.state = 'foot'; this.since = 9; this.beat.skid = this.beat.slide = this.beat.crouch = 0; this.beat.sink = 0; this.sinkV = 0; this.shoveS = -1; this.staggerS = -1; this.shoutS = 0; this.ride = null; }
  dispose(): void { this.interactions.dispose(); for (const f of this.off) f(); this.root.removeFromParent(); }
}
