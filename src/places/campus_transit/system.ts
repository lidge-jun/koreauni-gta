/**
 * Drives and draws the three buses.
 *
 * The buses are pictures that give way: they own no entity and no collider, so nothing they do can stop a player or a car.
 * In return they watch the road ahead and brake for the player, the player's vehicle, other traffic and each other.
 *
 * Six draw calls at most: one body per bus, all wheels, all lit lamps, all contact shades. No lights and no cast shadows.
 */
import { Box3, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, MeshStandardNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import { float, texture, uniform, vec3 } from 'three/tsl';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { buildBusBody, buildLamp, buildShade, buildWheel, lampSpots, SHAPES, wheelSpots } from './geometry.ts';
import type { BusShape, LampKind, LampSpot } from './geometry.ts';
import { aheadOn, buildTransitRoutes, groundY, sampleRoute, SERVICE_BRAKE } from './routes.ts';
import type { ResolvedStop, RouteSample, TransitLineId, TransitRoute } from './routes.ts';
import { createTransitTextures } from './textures.ts';
import type { TransitTextures } from './textures.ts';

export const MODULE_NAME = 'campus_transit';
export const MAX_DRAW_CALLS = 6;
/** metres */ export const CULL_DISTANCE = 180;
/** seconds */ export const DWELL_S = 5;
/** metres ahead of the front bumper */ export const YIELD_DISTANCE = 14;
/** radians, whole opening of the view */ export const YIELD_ANGLE = (40 * Math.PI) / 180;
/** Metres left between the bumper and whoever is waited for. */ export const YIELD_GAP = 3;
/** Seconds the bus waits for a car or another bus. It waits for the player without a limit. */ export const TRAFFIC_PATIENCE_S = 10;
export const GLB_SLOTS: Readonly<Partial<Record<TransitLineId, string>>> = { ku_shuttle: 'props.ku_shuttle_bus', seoul_273: 'props.seoul_bus_273' };

const ACCEL = 1.1, HARD_BRAKE = 6.5, YIELD_BRAKE = 2.6;
/** Metres before a stop at which the indicator starts, and seconds it runs after leaving. */
const SIGNAL_BEFORE = 28, SIGNAL_AFTER_S = 2.5;
const BLINK_S = 0.8;
/** Difference in height that puts somebody on another storey, such as the station below the street. */
const STOREY = 3;

export type BusPhase = 'driving' | 'yielding' | 'stopped';
export type GlbStatus = 'absent' | 'loading' | 'loaded' | 'failed' | 'over_budget';
export type Signal = 'off' | 'left' | 'right' | 'hazard';
type TransitServices = Pick<Services, 'scene' | 'world' | 'entities'> & Partial<Pick<Services, 'assets' | 'environment' | 'camera'>>;

/** Pose of the body: position on the road in the middle of the bus. */
export interface BusPose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }

export interface Bus {
  readonly route: TransitRoute; readonly shape: BusShape;
  /** Metres of the front axle along the line, growing without wrapping. */ s: number;
  before: number;
  /** m/s */ speed: number;
  braking: boolean;
  phase: BusPhase;
  /** Index of the next stop, or of the one it stands at. */ next: number;
  /** Seconds left at the stop. */ dwell: number;
  /** Seconds since it left the last stop. */ since: number;
  /** Seconds spent waiting for traffic, and seconds it goes on regardless. */ waited: number; pushing: number;
  served: number;
  readonly pose: BusPose;
  visible: boolean;
}

export interface TransitStats {
  readonly drawCalls: number; readonly pointLights: number; readonly colliders: number;
  readonly visibleBuses: number; readonly night: number;
  readonly ledGlow: number; readonly cabinGlow: number; readonly headlights: boolean;
  readonly glb: Readonly<Record<TransitLineId, GlbStatus>>; readonly disposed: boolean;
}

interface Hull { readonly x: number; readonly z: number; readonly fx: number; readonly fz: number; readonly half: number; readonly side: number }
interface Model { readonly root: Group; readonly meshes: readonly Mesh[]; readonly glowing: readonly { readonly material: MeshStandardMaterial; readonly base: number }[]; readonly calls: number }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const isMesh = (o: Object3D): o is Mesh => (o as { isMesh?: boolean }).isMesh === true;
const materialsOf = (m: Mesh): Material[] => (Array.isArray(m.material) ? m.material : [m.material]);

export class CampusTransitSystem {
  readonly root = new Group();
  readonly buses: readonly Bus[];
  readonly #s: TransitServices;
  readonly #textures: TransitTextures;
  readonly #led = uniform(1); readonly #cabin = uniform(0); readonly #glass = uniform(0);
  readonly #paint: MeshStandardNodeMaterial;
  readonly #bodies: readonly Mesh[];
  readonly #wheels: InstancedMesh; readonly #lamps: InstancedMesh; readonly #shades: InstancedMesh;
  readonly #lampSpots: readonly (readonly LampSpot[])[];
  readonly #models: (Model | null)[]; readonly #status: GlbStatus[]; readonly #loads: Promise<void>[] = [];
  readonly #colours: Readonly<Record<'head' | 'brake' | 'turn', Color>> = { head: new Color(5, 4.7, 4), brake: new Color(1.9, 0.02, 0.015), turn: new Color(2.3, 0.62, 0.01) };
  #night = 0; #time = 0; #disposed = false;

  // Scratch values, so a frame allocates nothing.
  readonly #a: RouteSample = { x: 0, z: 0, limit: 0 }; readonly #b: RouteSample = { x: 0, z: 0, limit: 0 };
  readonly #body = new Matrix4(); readonly #part = new Matrix4(); readonly #at = new Vector3(); readonly #size = new Vector3();
  readonly #turn = new Quaternion(); readonly #spin = new Quaternion(); readonly #near: EntityId[] = [];

  constructor(s: TransitServices) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.buses = buildTransitRoutes(s.world).map((route) => {
      const bus: Bus = { route, shape: SHAPES[route.spec.id], s: 0, before: 0, speed: 0, braking: false, phase: 'driving', next: 0, dwell: 0, since: 99, waited: 0, pushing: 0, served: 0, pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, visible: true };
      return bus;
    });
    this.#models = this.buses.map(() => null); this.#status = this.buses.map(() => 'absent');

    this.#textures = createTransitTextures();
    this.#paint = new MeshStandardNodeMaterial({ name: 'campus_transit.paint', map: this.#textures.map, roughness: 0.36, metalness: 0.08 });
    const mask = texture(this.#textures.glow), paint = texture(this.#textures.map).rgb;
    this.#paint.emissiveNode = paint.mul(mask.r.mul(this.#led)).add(vec3(1, 0.66, 0.34).mul(mask.g.mul(this.#cabin)).mul(paint.g.mul(6).add(float(0.35)))).add(paint.mul(mask.b.mul(this.#glass)));
    this.#bodies = this.buses.map((b) => {
      const mesh = new Mesh(buildBusBody(b.route.spec.id), this.#paint);
      mesh.name = 'campus_transit.' + b.route.spec.id; mesh.receiveShadow = true; mesh.castShadow = false;
      return mesh;
    });

    const pool = (name: string, g: BufferGeometry, m: Material, count: number): InstancedMesh => {
      const mesh = new InstancedMesh(g, m, count);
      // The instances travel across the whole map, so a sphere measured once would hide them.
      mesh.name = 'campus_transit.' + name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.count = 0; mesh.visible = false;
      return mesh;
    };
    this.#lampSpots = this.buses.map((b) => lampSpots(b.shape));
    this.#wheels = pool('wheels', buildWheel(), new MeshStandardMaterial({ name: 'campus_transit.wheels', vertexColors: true, roughness: 0.62, metalness: 0.25 }), this.buses.length * 4);
    this.#lamps = pool('lamps', buildLamp(), new MeshBasicMaterial({ name: 'campus_transit.lamps' }), this.#lampSpots.reduce((n, l) => n + l.length, 0));
    for (let i = 0; i < this.#lamps.instanceMatrix.count; i++) this.#lamps.setColorAt(i, this.#colours.head);
    this.#shades = pool('shades', buildShade(), new MeshBasicMaterial({ name: 'campus_transit.shades', map: this.#textures.shade, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), this.buses.length);
    this.root.add(...this.#bodies, this.#wheels, this.#lamps, this.#shades);
    s.scene.add(this.root);

    this.reset();
    this.buses.forEach((b, i) => { const id = GLB_SLOTS[b.route.spec.id]; if (id) this.#load(i, id); });
    this.frame(1);
  }

  /** Puts every bus back to where its line starts. */
  reset(): void {
    if (this.#disposed) return;
    this.#time = 0;
    for (const b of this.buses) {
      const [stop, before] = b.route.spec.start;
      this.place(b, b.route.stops[stop]!.s - before);
    }
  }

  /** Puts a bus on its line, standing still. */
  place(b: Bus, s: number): void {
    b.s = b.before = aheadOn(b.route, 0, s); b.speed = 0; b.braking = false; b.phase = 'driving'; b.dwell = 0; b.since = 99; b.waited = b.pushing = 0;
    let best = Infinity;
    b.route.stops.forEach((q, i) => { const d = aheadOn(b.route, b.s, q.s); if (d < best) { best = d; b.next = i; } });
    this.#place(b, b.s, b.pose);
  }

  nextStop(b: Bus): ResolvedStop { return b.route.stops[b.next]!; }

  // Driving

  tick(dt: number): void {
    if (this.#disposed) return;
    this.#time += dt;
    for (const b of this.buses) this.#place(b, b.s, b.pose);
    for (const b of this.buses) this.#drive(b, dt);
  }

  #drive(b: Bus, dt: number): void {
    const { route } = b, was = b.speed;
    b.before = b.s; b.since += dt; b.pushing = Math.max(0, b.pushing - dt);
    const clear = this.#clearAhead(b), room = Math.max(0, clear.distance - YIELD_GAP);
    if (b.dwell > 0) {
      b.dwell = Math.max(0, b.dwell - dt); b.speed = 0; b.braking = true;
      if (b.dwell > 0) return;
      b.served++; b.since = 0; b.next = this.#following(b); b.phase = 'driving';
    }
    const toStop = this.#toStop(b);
    let want = Math.min(sampleRoute(route, b.s, this.#a).limit, Math.sqrt(2 * SERVICE_BRAKE * toStop));
    const blocked = clear.distance < Infinity;
    if (blocked) want = Math.min(want, room < 0.05 ? 0 : Math.sqrt(2 * YIELD_BRAKE * room));
    b.speed = want > was ? Math.min(want, was + ACCEL * dt) : Math.max(want, was - HARD_BRAKE * dt);
    // Below walking pace a stop is a stop: no creeping towards whoever is in the way.
    if (blocked && want < 0.4 && b.speed < 0.4) b.speed = 0;
    b.braking = b.speed < was - 0.2 * dt || (b.speed === 0 && blocked);
    b.phase = blocked ? 'yielding' : 'driving';
    if (blocked && !clear.player && b.speed < 0.1) { b.waited += dt; if (b.waited >= TRAFFIC_PATIENCE_S) { b.waited = 0; b.pushing = 6; } } else if (!blocked) b.waited = 0;

    const step = Math.min(b.speed * dt, toStop);
    b.s += step;
    if (toStop - step < 0.001 && !blocked) { b.s += toStop - step; b.speed = 0; b.dwell = DWELL_S; b.phase = 'stopped'; b.braking = true; }
  }

  /** Stop after the current one in driving order. */
  #following(b: Bus): number {
    let best = b.next, d = Infinity;
    b.route.stops.forEach((q, i) => { const e = aheadOn(b.route, b.s + 0.5, q.s); if (i !== b.next && e < d) { d = e; best = i; } });
    return best;
  }
  /** Metres to the next stop. Just behind it counts as there, so rounding never costs a whole extra lap. */
  #toStop(b: Bus): number {
    const d = aheadOn(b.route, b.s, this.nextStop(b).s);
    return d > b.route.length - 0.5 ? 0 : d;
  }

  /** Free metres before the front bumper, Infinity when nobody is within the watched area. */
  #clearAhead(b: Bus): { distance: number; player: boolean } {
    const { entities } = this.#s, { shape, pose } = b, fx = -Math.sin(pose.yaw), fz = -Math.cos(pose.yaw), nose = shape.length / 2, nx = pose.x + fx * nose, nz = pose.z + fz * nose;
    const player = entities.get(entities.playerId), ride = player?.vehicle ?? null;
    let distance = Infinity, mine = false;
    const see = (x: number, y: number, z: number, wide: boolean, slack: number): void => {
      if (Math.abs(y - pose.y) > STOREY) return;
      const dx = x - nx, dz = z - nz, ahead = dx * fx + dz * fz, d = Math.hypot(dx, dz);
      if (d > YIELD_DISTANCE || ahead < -1.2) return;
      const inView = wide && ahead > 0 && Math.acos(clamp(ahead / (d || 1), -1, 1)) <= YIELD_ANGLE / 2;
      if (!inView && !this.#onPath(b, x, z, shape.width / 2 + slack)) return;
      const free = Math.max(0, ahead);
      if (free < distance) { distance = free; mine = wide; } else if (free === distance) mine ||= wide;
    };
    /** Middle and both ends of something long. */
    const hull = (h: Hull, y: number, wide: boolean): void => { for (const k of [-1, 0, 1]) see(h.x + h.fx * h.half * k, y, h.z + h.fz * h.half * k, wide, Math.min(0.9, h.side)); };
    const car = (e: Readonly<EntityState>, wide: boolean): void => {
      const size = (ARCHETYPES as Record<string, { size: readonly [number, number, number] } | undefined>)[e.archetype]?.size ?? [4.5, 1.8, 1.5];
      hull({ x: e.position.x, z: e.position.z, fx: -Math.sin(e.yaw), fz: -Math.cos(e.yaw), half: size[0] / 2, side: size[1] / 2 }, e.position.y, wide);
    };
    if (player && ride === null) see(player.position.x, player.position.y, player.position.z, true, 0.7);
    const mount = ride === null ? null : entities.get(ride);
    if (mount) car(mount, true);
    else if (player && ride !== null) see(player.position.x, player.position.y, player.position.z, true, 0.9);
    if (b.pushing > 0) return { distance, player: mine };
    entities.query(nx, nz, YIELD_DISTANCE + 4, [EntityKind.Vehicle], this.#near);
    for (const id of this.#near) { const e = id === ride ? null : entities.get(id); if (e) car(e, false); }
    for (const o of this.buses) if (o !== b) hull({ x: o.pose.x, z: o.pose.z, fx: -Math.sin(o.pose.yaw), fz: -Math.cos(o.pose.yaw), half: o.shape.length / 2, side: o.shape.width / 2 }, o.pose.y, false);
    return { distance, player: mine };
  }

  /** Whether a point lies in the lane the bus is about to sweep, which matters where the street bends. */
  #onPath(b: Bus, x: number, z: number, half: number): boolean {
    const nose = b.shape.length / 2 - b.shape.frontAxle;
    for (let d = nose - 1; d <= nose + YIELD_DISTANCE; d += 0.75) {
      const p = sampleRoute(b.route, b.s + d, this.#b);
      if (Math.hypot(p.x - x, p.z - z) <= half) return true;
    }
    return false;
  }

  /** Both axles stand on the line and on the ground, and the body follows them. */
  #place(b: Bus, s: number, out: BusPose): BusPose {
    const { shape, route } = b, base = shape.frontAxle - shape.rearAxle, f = sampleRoute(route, s, this.#a), r = sampleRoute(route, s - base, this.#b);
    const dx = f.x - r.x, dz = f.z - r.z, d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d, { world } = this.#s;
    const fy = groundY(world, f.x, f.z), ry = groundY(world, r.x, r.z), share = shape.frontAxle / base;
    out.x = f.x - fx * shape.frontAxle; out.z = f.z - fz * shape.frontAxle; out.y = fy + (ry - fy) * share;
    out.yaw = Math.atan2(-fx, -fz); out.pitch = Math.atan2(fy - ry, d);
    const half = shape.width / 2 - 0.2, right = groundY(world, out.x - fz * half, out.z + fx * half), left = groundY(world, out.x + fz * half, out.z - fx * half);
    out.roll = Math.atan2(left - right, half * 2);
    return out;
  }

  // Lamps

  signal(b: Bus): Signal {
    if (b.dwell > 0) return 'hazard';
    if (b.since < SIGNAL_AFTER_S) return 'left';
    return this.#toStop(b) < SIGNAL_BEFORE ? 'right' : 'off';
  }
  /** Whether a lamp is lit at this moment. */
  lit(b: Bus, kind: LampKind): boolean {
    if (kind === 'head') return this.headlights;
    if (kind === 'brake') return b.braking;
    const s = this.signal(b);
    return (s === 'hazard' || s === kind) && this.#time % BLINK_S < BLINK_S / 2;
  }
  get headlights(): boolean { return this.#night > 0.3 || (this.#s.environment?.rain ?? 0) > 0.35; }

  // Drawing

  /** alpha: 0..1 between the previous and the current tick. */
  frame(alpha: number): void {
    if (this.#disposed) return;
    this.#night = clamp(this.#s.environment?.night ?? 0, 0, 1);
    // The boards run all day; at night the eye is wide open, so little more is needed.
    this.#led.value = 1.5 + 1.1 * this.#night; this.#cabin.value = 1.4 * this.#night; this.#glass.value = 0.8 * this.#night;
    const cam = this.#s.camera?.position, pose: BusPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    let wheels = 0, lamps = 0, shades = 0;
    this.buses.forEach((b, i) => {
      const s = b.before + (b.s - b.before) * alpha;
      this.#place(b, s, pose);
      b.visible = !cam || Math.hypot(pose.x - cam.x, pose.z - cam.z) <= CULL_DISTANCE;
      const model = this.#models[i]!, mesh = this.#bodies[i]!;
      mesh.visible = b.visible && !model;
      if (model) model.root.visible = b.visible;
      if (!b.visible) return;
      const target = model ? model.root : mesh;
      target.position.set(pose.x, pose.y, pose.z); target.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ'); target.updateMatrix();
      this.#body.copy(target.matrix);
      if (model) for (const g of model.glowing) g.material.emissiveIntensity = g.base * (0.1 + 1.9 * this.#night);

      if (!model) {
        const ahead = sampleRoute(b.route, s + 2, this.#a), steer = clamp(Math.sin(Math.atan2(-(ahead.x - this.#frontX(pose, b)), -(ahead.z - this.#frontZ(pose, b))) - pose.yaw), -0.6, 0.6);
        for (const w of wheelSpots(b.shape)) {
          this.#turn.setFromAxisAngle(UP, w.front ? steer : 0).multiply(this.#spin.setFromAxisAngle(RIGHT, -(s / b.shape.wheelRadius) % (Math.PI * 2)));
          this.#part.compose(this.#at.set(w.x, b.shape.wheelRadius, -w.ahead), this.#turn, this.#size.setScalar(b.shape.wheelRadius)).premultiply(this.#body);
          this.#wheels.setMatrixAt(wheels++, this.#part);
        }
      }
      for (const l of this.#lampSpots[i]!) {
        if (!this.lit(b, l.kind)) continue;
        this.#part.compose(this.#at.set(l.x, l.y, l.z), this.#turn.identity(), this.#size.set(l.w, l.h, 1)).premultiply(this.#body);
        this.#lamps.setMatrixAt(lamps, this.#part);
        this.#lamps.setColorAt(lamps++, l.kind === 'head' ? this.#colours.head : l.kind === 'brake' ? this.#colours.brake : this.#colours.turn);
      }
      this.#part.compose(this.#at.set(0, 0.045, 0), this.#turn.identity(), this.#size.set(b.shape.width + 1.1, 1, b.shape.length + 1.1)).premultiply(this.#body);
      this.#shades.setMatrixAt(shades++, this.#part);
    });
    for (const [mesh, n] of [[this.#wheels, wheels], [this.#lamps, lamps], [this.#shades, shades]] as const) {
      mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.#lamps.instanceColor) this.#lamps.instanceColor.needsUpdate = true;
    this.root.visible = shades > 0;
  }
  #frontX(p: BusPose, b: Bus): number { return p.x - Math.sin(p.yaw) * b.shape.frontAxle; }
  #frontZ(p: BusPose, b: Bus): number { return p.z - Math.cos(p.yaw) * b.shape.frontAxle; }

  // Finished models

  #load(i: number, id: string): void {
    const { assets } = this.#s;
    if (!assets?.has(id)) return;
    this.#status[i] = 'loading';
    this.#loads.push(assets.load<GLTF>(id).then((gltf) => {
      if (this.#disposed) { assets.release(id); return; }
      const model = fitModel(gltf.scene, this.buses[i]!.shape);
      // Every bus keeps one call for its body. A model may only use what the others leave.
      const others = this.#models.reduce((n, m, k) => n + (k === i ? 0 : (m?.calls ?? 1)), 0);
      if (!model || others + model.calls + 3 > MAX_DRAW_CALLS) { this.#status[i] = model ? 'over_budget' : 'failed'; assets.release(id); return; }
      this.#models[i] = model; this.#status[i] = 'loaded';
      this.root.add(model.root);
      this.frame(1);
    }).catch(() => { if (!this.#disposed) this.#status[i] = 'failed'; }));
  }
  /** Resolves when every model has arrived or failed. */
  async settled(): Promise<void> { await Promise.all(this.#loads); }

  // Facts

  /** Draw calls of what is shown now. */
  get drawCalls(): number {
    if (this.#disposed || !this.root.visible) return 0;
    const own = [...this.#bodies, this.#wheels, this.#lamps, this.#shades].filter((m) => m.visible).length;
    return own + this.#models.reduce((n, m) => n + (m?.root.visible ? m.calls : 0), 0);
  }
  stats(): TransitStats {
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLights++; });
    return {
      drawCalls: this.drawCalls, pointLights, colliders: 0, visibleBuses: this.#disposed ? 0 : this.buses.filter((b) => b.visible).length, night: this.#night,
      ledGlow: this.#led.value, cabinGlow: this.#cabin.value, headlights: this.headlights,
      glb: Object.fromEntries(this.buses.map((b, i) => [b.route.spec.id, this.#status[i]!])) as Record<TransitLineId, GlbStatus>, disposed: this.#disposed,
    };
  }
  get disposed(): boolean { return this.#disposed; }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.root.removeFromParent();
    for (const m of this.#bodies) m.geometry.dispose();
    for (const m of [this.#wheels, this.#lamps, this.#shades]) { m.geometry.dispose(); (m.material as Material).dispose(); m.dispose(); }
    this.#paint.dispose(); this.#textures.dispose();
    this.#models.forEach((m, i) => {
      if (!m) return;
      for (const mesh of m.meshes) { mesh.geometry.dispose(); for (const mat of materialsOf(mesh)) { for (const v of Object.values(mat)) if ((v as Texture | null)?.isTexture) (v as Texture).dispose(); mat.dispose(); } }
      this.#s.assets?.release(GLB_SLOTS[this.buses[i]!.route.spec.id]!);
      this.#models[i] = null;
    });
    this.root.clear();
  }
}
const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0);

/** Turns a model so that it looks to -z, scales it to the length of the bus and stands it on the road. glTF models look to +z, or to +x when they are longer that way. */
export function fitModel(source: Object3D, shape: BusShape): Model | null {
  const holder = new Group(), turn = new Group(), copy = source.clone(true), box = new Box3(), size = new Vector3(), mid = new Vector3();
  turn.add(copy); holder.add(turn);
  box.setFromObject(copy).getSize(size);
  const long = Math.max(size.x, size.z);
  if (box.isEmpty() || !(long > 1e-4)) return null;
  turn.rotation.y = size.x > size.z ? Math.PI / 2 : Math.PI;
  turn.scale.setScalar(shape.length / long);
  holder.updateMatrixWorld(true);
  box.setFromObject(holder).getCenter(mid);
  turn.position.set(-mid.x, -box.min.y, -mid.z);
  const meshes: Mesh[] = [], glowing: { material: MeshStandardMaterial; base: number }[] = [], seen = new Set<Material>();
  let calls = 0;
  holder.traverse((o) => {
    if (!isMesh(o)) return;
    o.castShadow = false; o.receiveShadow = true; meshes.push(o); calls += Array.isArray(o.material) ? o.material.length : 1;
    for (const m of materialsOf(o)) {
      const lit = m as MeshStandardMaterial;
      if (!seen.has(m) && lit.emissive && (lit.emissiveMap || lit.emissive.getHex() !== 0)) glowing.push({ material: lit, base: lit.emissiveIntensity || 1 });
      seen.add(m);
    }
  });
  holder.name = 'campus_transit.glb';
  return meshes.length ? { root: holder, meshes, glowing, calls } : null;
}
