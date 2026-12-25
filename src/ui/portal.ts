import { BufferGeometry, Color, CustomBlending, DoubleSide, FrontSide, Group, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBuffer, InterleavedBufferAttribute, Float32BufferAttribute, Mesh, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, Vector3 } from 'three/webgpu';
import type { Node, PerspectiveCamera } from 'three/webgpu';
import { atan, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, dot, float, fract, fwidth, mix, normalize, positionGeometry, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { HudState } from '../contracts/hud.ts';
import type { Services } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { PhysicsPort } from '../contracts/physics.ts';
import type { WorldQuery } from '../contracts/world.ts';
import { Cell, h } from './dom.ts';
import { distance } from './format.ts';
import type { Guide, Waypoint } from './waypoint.ts';

export type PortalKind = 'objective' | 'guide' | 'activity';
/** Gold is a task, crimson the player's own mark, blue something to start. */
export const TINTS: Readonly<Record<PortalKind, string>> = { objective: '#ffbe2e', guide: '#e11d48', activity: '#38bdf8' };
/** Metres. Activities further away than SEEN_M have no portal; they fade over the last NEAR_M. */
export const SEEN_M = 55, LIFT = 0.05, MOST = 16;
const NEAR_M = 9, RADIUS = { objective: 1.6, guide: 1.6, activity: 1 } as const, INDOOR_R = 0.62, RIM = 16, STRIDE = 28, SAME_M = 2.5, APPEAR_S = 0.3, LOOK_S = 0.25, FEW = 3;
/** Metres a marker may shift and still be a spot on the ground. What walks or drives gets the arrow over its head, without a portal under it. */
const WANDERS_M = 1.2;
/** Objectives that say where not to stand. A portal would invite the player in. */
const DANGER: readonly string[] = ['shadow'];

/** Height of the walkable surface a portal lies on. me: feet of the player, whose floor counts inside a building. */
export function floorUnder(world: Pick<WorldQuery, 'ground' | 'terrainHeight'>, x: number, z: number, me: Readonly<Vec3>, /** the player stands on the floor of a place */ within: boolean): { y: number; room: boolean } {
  const top = world.ground(x, z), here = world.ground(x, z, me.y);
  if (here && here.placeId !== null && (within || !top || here.y >= top.y)) return { y: here.y, room: !top || top.y !== here.y };
  const hit = top ?? here; return { y: hit ? hit.y : world.terrainHeight(x, z), room: false };
}
/** The surface as it is drawn and walked on, given what the world says. */
export type Top = (x: number, y: number, z: number) => number;
/** Raised pavements and stair treads are known to the physics alone: the world only knows the terrain under them. Looks down from below the height of a bench, so street furniture does not count. */
export function topOf(physics: Pick<PhysicsPort, 'raycast'>): Top {
  const from = { x: 0, y: 0, z: 0 }, down = { x: 0, y: -1, z: 0 }, high = 0.34;
  return (x, y, z) => {
    from.x = x; from.y = y + high; from.z = z; let hit = physics.raycast(from, down, high + 0.05); if (hit && hit.entity !== null) hit = physics.raycast(from, down, high + 0.05, hit.entity);
    return hit && hit.entity === null && hit.distance > 0.01 && hit.normal.y > 0.6 ? Math.max(y, hit.point.y) : y;
  };
}
const asKnown: Top = (_x, y) => y;
/** Heights of the ground around a portal against its middle, so that the ring follows a slope or a kerb. An edge deeper than a step is left level. */
export function drape(world: Pick<WorldQuery, 'ground'>, x: number, y: number, z: number, radius: number, out: Float32Array, top: Top = asKnown): void {
  for (let i = 0; i < RIM; i++) { const a = i / RIM * Math.PI * 2, px = x + Math.cos(a) * radius, pz = z + Math.sin(a) * radius, known = world.ground(px, pz, y), d = known ? top(px, known.y, pz) - y : 0; out[i] = Math.abs(d) <= 0.62 ? d : 0; }
}
/** Where the portal of a marked destination stands. Somebody who marks the middle of a closed building is led to its side of the street: where the way ends, or without a way to the nearest road. */
export function doorstep(world: Pick<WorldQuery, 'ground' | 'buildingAt' | 'nearestRoad' | 'terrainHeight'>, t: Readonly<Waypoint>, route: readonly Vec3[] | null): { x: number; z: number } {
  if (world.buildingAt(t.x, t.z)) {
    const end = route?.[route.length - 1] ?? world.nearestRoad(t.x, t.z, { maxDistance: 80 })?.point; if (end && !world.ground(t.x, t.z, Math.max(end.y, world.terrainHeight(t.x, t.z)) + 1)?.placeId) return { x: end.x, z: end.z };
  }
  return { x: t.x, z: t.z };
}
export const metres = (m: number): string => (m < 1000 ? `${Math.round(m)}m` : distance(m));

export class Slot {
  id = ''; kind: PortalKind = 'objective'; label = ''; used = false; x = 0; y = 0; z = 0; /** metres from the player */ away = 0; /** 0..1 */ shown = 0; beacon = 0; /** 1 a place, 0 something that moves */ place = 1; wanders = false; room = false; stale = true;
  homeX = 0; homeZ = 0; seenX = 0; seenZ = 0; readonly rim = new Float32Array(RIM);
}

/** Decides what has a portal and where it lies. Knows nothing of the screen. Nothing is created while the same things stay marked. */
export class PortalPlan {
  readonly slots: readonly Slot[] = Array.from({ length: MOST }, () => new Slot()); /** the one the player is heading for */ goal: Slot | null = null; /** stand of the marked destination */ door: { x: number; z: number } | null = null;
  readonly #world: WorldQuery; readonly #top: Top; #doorOf = -1; #wait = 0; #looks = 0; #turn = 0; #within = false; #floor = 0;
  constructor(world: WorldQuery, top: Top = asKnown) { this.#world = world; this.#top = top; }
  #take(kind: PortalKind, id: string, label: string, x: number, z: number, away: number): Slot | null {
    let free: Slot | null = null, last: Slot | null = null;
    for (const s of this.slots) {
      if (s.id === id && s.kind === kind && !s.used) { free = s; break; }
      if (s.used && s.kind === 'activity' && (!last || s.away > last.away)) last = s; if (!s.used && (!free || (free.id !== '' && s.id === ''))) free = s;
    }
    if (!free) { if (!last || (kind === 'activity' && last.away <= away)) return null; free = last; }
    const s = free;
    if (s.id !== id || s.kind !== kind || Math.hypot(x - s.x, z - s.z) > 6) { s.id = id; s.kind = kind; s.shown = s.beacon = 0; s.place = 1; s.wanders = false; s.homeX = x; s.homeZ = z; s.stale = true; }
    else if (!s.wanders && Math.hypot(x - s.homeX, z - s.homeZ) > WANDERS_M) s.wanders = true;
    s.used = true; s.label = label; s.x = x; s.z = z; s.away = away; return s;
  }
  #covered(x: number, z: number): boolean { for (const s of this.slots) if (s.used && s.kind !== 'activity' && Math.hypot(s.x - x, s.z - z) < SAME_M) return true; return false; }
  #lay(s: Slot, me: Readonly<Vec3>): void { const f = floorUnder(this.#world, s.x, s.z, me, this.#within); s.y = this.#top(s.x, f.y, s.z); s.room = f.room; s.seenX = s.x; s.seenZ = s.z; s.stale = false; drape(this.#world, s.x, s.y, s.z, radiusOf(s), s.rim, this.#top); }
  update(dt: number, markers: HudState['markers'], guide: Pick<Guide, 'target' | 'route' | 'version'>, me: Readonly<Vec3>): void {
    for (const s of this.slots) s.used = false;
    let tasks = 0; const before = this.goal; let goal: Slot | null = null;
    for (const m of markers) { if (m.kind !== 'objective' || DANGER.includes(m.id)) continue; const s = this.#take('objective', m.id, m.label, m.position.x, m.position.z, Math.hypot(m.position.x - me.x, m.position.z - me.z)); if (!s) continue; if (!s.wanders) tasks++; if (!goal || rank(s, before) < rank(goal, before)) goal = s; }
    const t = guide.target; if (!t) this.door = null; else {
      if (this.#doorOf !== guide.version || !this.door) { this.#doorOf = guide.version; this.door = doorstep(this.#world, t, guide.route); }
      const { x, z } = this.door; if (!this.#covered(x, z)) { const s = this.#take('guide', 'guide', t.label, x, z, Math.hypot(x - me.x, z - me.z)); goal ??= s; }
    }
    for (const m of markers) { if (m.kind !== 'activity') continue; const away = Math.hypot(m.position.x - me.x, m.position.z - me.z); if (away < SEEN_M && !this.#covered(m.position.x, m.position.z)) this.#take('activity', m.id, m.label, m.position.x, m.position.z, away); }
    this.goal = goal;
    // Floors come and go with their buildings, so what lies still is looked at again too, one portal at a time.
    this.#wait -= dt; if (this.#wait <= 0) {
      this.#wait = LOOK_S; const under = this.#world.ground(me.x, me.z, me.y), within = under !== null && under.placeId !== null, floor = Math.round((under?.y ?? me.y) / 1.5);
      if (within !== this.#within || (within && floor !== this.#floor)) for (const s of this.slots) s.stale = true; this.#within = within; this.#floor = floor; if (++this.#looks % 4 === 0) for (let i = 0; i < MOST; i++) { const s = this.slots[this.#turn = (this.#turn + 1) % MOST]; if (s.used) { s.stale = true; break; } }
    }
    for (const s of this.slots) {
      if (!s.used) { s.id = ''; s.shown = 0; continue; } if (s.stale || Math.hypot(s.x - s.seenX, s.z - s.seenZ) > 0.3) this.#lay(s, me);
      s.shown = Math.min(1, s.shown + dt / APPEAR_S); s.place = Math.max(0, Math.min(1, s.place + (s.wanders ? -dt : dt) / 0.4));
      // Many things to collect would be a forest of pillars: then only the nearest has one.
      const tall = s.kind !== 'activity' && s.place === 1 && (tasks <= FEW || s === goal || s.kind === 'guide'); s.beacon = Math.max(0, Math.min(1, s.beacon + (tall ? dt : -dt) / 0.5));
    }
  }
  clear(): void { for (const s of this.slots) { s.id = ''; s.used = false; s.shown = 0; } this.goal = this.door = null; this.#doorOf = -1; }
}
/** Nearest first, places before things that move. The one chosen before keeps a small lead, so the name does not flicker between two. */
const rank = (s: Slot, before: Slot | null): number => s.away + (s.wanders ? 1e4 : 0) - (s === before ? 3 : 0);
export const radiusOf = (s: Slot): number => (s.kind === 'activity' && s.room ? INDOOR_R : RADIUS[s.kind]);
const step = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Metres above the ground at which the arrow hangs, and its size. */
const arrowSize = (s: Slot): number => (s.kind === 'activity' ? 0 : Math.min(5, Math.max(1, s.away / 20)) * 0.34), beamHeight = (s: Slot): number => (s.kind === 'activity' ? (s.room ? 0.7 : 1.25) : s.room ? 2.2 : 4.6);
const RGB = Object.fromEntries(Object.entries(TINTS).map(([k, v]) => { const c = new Color(v); return [k, [c.r, c.g, c.b]]; })) as unknown as Record<PortalKind, readonly [number, number, number]>;
/** One portal as the shaders read it. */
export function write(s: Slot, out: Float32Array, o: number): void {
  const [r, g, b] = RGB[s.kind], small = s.kind === 'activity';
  out[o] = s.x; out[o + 1] = s.y + LIFT; out[o + 2] = s.z; out[o + 3] = radiusOf(s);
  out[o + 4] = r; out[o + 5] = g; out[o + 6] = b; out[o + 7] = s.shown * (small ? 1 - step(SEEN_M - NEAR_M, SEEN_M, s.away) : 1);
  out[o + 8] = beamHeight(s); out[o + 9] = s.beacon * step(16, 40, s.away); out[o + 10] = arrowSize(s); out[o + 11] = s.place;
  out.set(s.rim, o + 12);
}

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
const AROUND = RIM * 3;
/** Share of each of the sixteen measured heights at an angle, packed as four vectors. */
function shares(list: number[], turn: number): void { const w = new Array<number>(RIM).fill(0), a = turn * RIM, i = Math.floor(a), f = a - i; w[i % RIM] += 1 - f; w[(i + 1) % RIM] += f; list.push(...w); }
function shape(points: number[], index: number[], weights: number[] | null, data: InstancedInterleavedBuffer): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(points, 3)); g.setIndex(index);
  if (weights) { const b = new InterleavedBuffer(new Float32Array(weights), RIM); for (let i = 0; i < 4; i++) g.setAttribute('aShare' + i, new InterleavedBufferAttribute(b, 4, i * 4)); }
  for (const [i, name] of ['aAt', 'aTint', 'aSize', 'aRim0', 'aRim1', 'aRim2', 'aRim3'].entries()) if (weights || i < 3) g.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)); g.instanceCount = 0; return g;
}
/** Sheet of points around the middle. row: how far out and how high each circle of points is. */
function round(rows: readonly (readonly [number, number])[], data: InstancedInterleavedBuffer): InstancedBufferGeometry {
  const p: number[] = [], w: number[] = [], ix: number[] = [], n = AROUND + 1;
  rows.forEach(([r, y], k) => { for (let i = 0; i < n; i++) { const a = i / AROUND * Math.PI * 2; p.push(Math.cos(a) * r, y, Math.sin(a) * r); shares(w, i / AROUND); if (k && i) { const q = k * n + i; ix.push(q, q - 1, q - n - 1, q, q - n - 1, q - n); } } });
  return shape(p, ix, w, data);
}
/** Pyramid that points down, with a flat roof. Each face has its own corners, so it is shaded as cut from one piece. */
function arrowShape(data: InstancedInterleavedBuffer): InstancedBufferGeometry {
  const c = [0, 1, 2].map((i) => new Vector3(Math.cos(i / 3 * Math.PI * 2), 0.62, Math.sin(i / 3 * Math.PI * 2))), tip = new Vector3(0, -0.95, 0), top = new Vector3(0, 0.86, 0), p: number[] = [], n: number[] = [];
  const face = (a: Vector3, b: Vector3, d: Vector3): void => { const m = b.clone().sub(a).cross(d.clone().sub(a)).normalize(), flip = m.dot(a.clone().add(b).add(d)) < 0; if (flip) m.negate(); for (const v of flip ? [a, d, b] : [a, b, d]) { p.push(v.x, v.y, v.z); n.push(m.x, m.y, m.z); } };
  for (let i = 0; i < 3; i++) { face(c[i], c[(i + 1) % 3], tip); face(c[i], c[(i + 1) % 3], top); } const g = shape(p, p.map((_, i) => i).slice(0, p.length / 3), null, data); g.setAttribute('normal', new Float32BufferAttribute(n, 3)); return g;
}
/** Light over the picture: rgb is added, a hides what lies behind. By day the hiding is what makes a colour readable on sunlit paving. */
const light = (name: string): MeshBasicNodeMaterial => { const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide }); m.name = name; m.forceSinglePass = true; m.blending = CustomBlending; m.blendSrc = m.blendSrcAlpha = OneFactor; m.blendDst = m.blendDstAlpha = OneMinusSrcAlphaFactor; return m; };
const inst = (n: string): V4 => attribute(n, 'vec4') as unknown as V4;

/** The portals in the street. Four meshes draw all of them from one small buffer. */
export class PortalView {
  readonly group = new Group(); readonly now = uniform(0); /** brightness of the light, and how much of the street it hides */ readonly gain = uniform(1); readonly body = uniform(0.6);
  readonly #data = new Float32Array(MOST * STRIDE); readonly #buffer = new InstancedInterleavedBuffer(this.#data, STRIDE); readonly #meshes: Mesh[] = [];
  /** Frames in which nothing is drawn yet but the shaders are asked for, so the first portal does not wait for them. */ #warm = 12;
  constructor() {
    this.group.name = 'portals'; this.group.matrixAutoUpdate = false; const at = inst('aAt'), tint = inst('aTint'), size = inst('aSize'), t = this.now as unknown as F, p = positionGeometry as unknown as V3;
    const rise = (): F => { let sum = float(0) as unknown as F; for (let i = 0; i < 4; i++) sum = sum.add(dot(inst('aShare' + i), inst('aRim' + i))) as unknown as F; return sum; };
    /** pull: metres towards the eye. The spot on the screen stays, but paving that is a little higher than measured does not cover the ring. */
    const seen = (world: Node, pull: number): V4 => { const v = (cameraViewMatrix.mul(vec4(world as never, 1)) as unknown as V4).xyz; return cameraProjectionMatrix.mul(vec4(v.mul(float(1).sub(float(pull).div(v.length().max(pull * 2)))), 1)) as unknown as V4; };
    const pass = (n: Node, name: string): Node => varying(n as never, name) as unknown as Node, paint = (m: MeshBasicNodeMaterial, colour: Node, cover: F, body: Node): void => { m.colorNode = vec4((colour as V3).mul(cover).mul(this.gain), cover.mul(body as F).clamp(0, 1)) as never; };
    const colour = pass(tint.rgb, 'vPortalTint') as V3, power = pass(tint.w, 'vPortalPower') as F, still = pass(size.w, 'vPortalStill') as F;

    { // Ring on the ground: a steady rim, three arcs that turn inside it, and a slow wave towards the middle.
      const m = light('portal ring'), far = p.xz.length() as unknown as F; m.vertexNode = seen(at.xyz.add(vec3(p.x.mul(at.w), rise().mul(far), p.z.mul(at.w))), 0.14) as never;
      const q = pass(p.xz, 'vPortalSpot') as V2, r = q.length() as unknown as F, soft = fwidth(r).max(0.006) as unknown as F, band = (middle: number | F, half: number, blur: number): F => float(1).sub(smoothstep(half, soft.mul(1.5).add(half + blur), r.sub(middle as never).abs())) as unknown as F;
      const turn = fract((atan(q.y, q.x) as unknown as F).div(Math.PI * 2).add(t.mul(0.07)).mul(3)) as unknown as F, arcs = band(0.8, 0.028, 0.012).mul(smoothstep(0, 0.42, turn)).mul(float(1).sub(smoothstep(0.62, 0.66, turn))), wave = fract(t.mul(0.4)).oneMinus() as unknown as F;
      const within = float(1).sub(smoothstep(0.96, 1, r)), pool = r.mul(r).mul(0.2).add(0.05).mul(within), out = smoothstep(1, 1.3, r).oneMinus(), halo = out.mul(out).mul(r.greaterThan(1).select(0.26, 0)), pulse = band(wave, 0.01, 0.07).mul(wave).mul(wave.oneMinus()).mul(1.3);
      paint(m, mix(colour, vec3(1), band(1, 0.008, 0.01).mul(0.08)), band(1, 0.036, 0.014).add(arcs.mul(0.85)).add(pool).add(halo).add(pulse).min(1).mul(power).mul(still) as unknown as F, this.body); this.#add(round([[0, 0], [0.4, 0], [0.8, 0], [1.02, 0], [1.3, 0]], this.#buffer), m, 2);
    }
    { // Column of light that thins out upwards. Its sides are soft where the eye runs along the wall.
      const m = light('portal beam'), high = p.y.mul(size.x), spot = at.xyz.add(vec3(p.x.mul(at.w), rise().mul(p.y.oneMinus()).add(high), p.z.mul(at.w))); m.vertexNode = seen(spot, 0.05) as never;
      const v = pass(p.y, 'vPortalUp') as F, wall = pass(p.xz, 'vPortalWall') as V2, eye = pass(cameraPosition.xz.sub(at.xz), 'vPortalEye') as V2, look = pass(cameraPosition.xz.sub(spot.xz), 'vPortalLook') as V2, R = pass(at.w, 'vPortalR') as F, a = atan(wall.y, wall.x) as unknown as F;
      const side = smoothstep(0, 1, dot(normalize(wall), normalize(look)).abs()).pow(1.3), thin = v.oneMinus().pow(2.6).mul(smoothstep(0, 0.5, v.oneMinus())), veil = sin(a.mul(7).add(t.mul(0.5))).mul(sin(a.mul(3).sub(t.mul(0.35)))).mul(0.16).add(0.84), near = smoothstep(R.mul(1.1), R.mul(2.4), eye.length());
      const foot = v.mul(-9).exp().mul(0.22); paint(m, colour, thin.mul(0.44).add(foot.mul(thin)).mul(veil).mul(side).mul(near.mul(0.8).add(0.2)).mul(power).mul(still) as unknown as F, this.body.mul(0.8)); this.#add(round([0, 0.08, 0.2, 0.4, 0.7, 1].map((y) => [0.985, y] as const), this.#buffer), m, 3);
    }
    { // Thin pillar over the roofs, never thinner than a few pixels.
      const m = light('portal beacon'), away = cameraPosition.xz.sub(at.xz), d = away.length().max(0.01), wide = d.mul(0.0135).max(0.36), tall = d.mul(0.4).clamp(48, 130), across = vec2(away.y, away.x.negate()).div(d); m.vertexNode = seen(at.xyz.add(vec3(across.x.mul(p.x).mul(wide), p.y.mul(tall), across.y.mul(p.x).mul(wide))), 0) as never;
      const x = (pass(p.x, 'vPortalSide') as F).abs(), v = pass(p.y, 'vPortalTall') as F, strong = pass(size.y, 'vPortalFar') as F, core = x.mul(x).mul(-26).exp(), glow = x.mul(x).mul(-5).exp().mul(x.oneMinus()).mul(0.36), up = smoothstep(0, 0.75, v.oneMinus());
      paint(m, mix(colour, vec3(1), core.mul(0.05)), core.mul(0.9).add(glow).min(1).mul(up).mul(strong).mul(power) as unknown as F, this.body.mul(1.1)); this.#add(shape([-1, 0, 0, 1, 0, 0, -1, 0.5, 0, 1, 0.5, 0, -1, 1, 0, 1, 1, 0], [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4], null, this.#buffer), m, 3);
    }
    { // Arrow that hangs over the middle and points down. It grows with the distance and so stays readable.
      const m = light('portal arrow'), a = t.mul(1.1).add(at.x), c = cos(a), s = sin(a), turn = (v: V3): V3 => vec3(v.x.mul(c).sub(v.z.mul(s)), v.y, v.x.mul(s).add(v.z.mul(c))) as unknown as V3, k = size.z, y = size.x.mul(0.1).add(2.15).add(k.mul(1.15)).add(sin(t.mul(2.1).add(at.z)).mul(k).mul(0.3)); m.vertexNode = seen(at.xyz.add(vec3(0, y, 0)).add(turn(p).mul(k)), 0) as never; m.side = FrontSide;
      const n = (pass(turn(attribute('normal', 'vec3') as unknown as V3), 'vPortalFace') as V3).normalize(), lit = dot(n, normalize(vec3(0.45, 0.8, 0.35))).mul(0.5).add(0.5), shade = lit.mul(lit).mul(0.62).add(0.16); m.colorNode = vec4(mix(colour, vec3(1), lit.pow(6).mul(0.12)).mul(shade).mul(this.gain).mul(power), power) as never; this.#add(arrowShape(this.#buffer), m, 4);
    }
  }
  #add(g: BufferGeometry, m: MeshBasicNodeMaterial, order: number): void { const q = new Mesh(g, m); q.name = m.name; q.castShadow = q.receiveShadow = false; q.frustumCulled = false; q.matrixAutoUpdate = false; q.renderOrder = order; this.#meshes.push(q); this.group.add(q); }
  /** night: 0..1 */
  draw(dt: number, slots: readonly Slot[], night: number, on: boolean): void {
    let n = 0; if (on) for (const s of slots) if (s.used) write(s, this.#data, n++ * STRIDE);
    if (this.#warm > 0) this.#warm--; this.group.visible = n > 0 || this.#warm > 0; for (const m of this.#meshes) (m.geometry as InstancedBufferGeometry).instanceCount = n; if (n === 0) return;
    this.now.value = (this.now.value + dt) % 3600; this.gain.value = 1.35 - 0.5 * night; this.body.value = 0.9 - 0.35 * night; this.#buffer.clearUpdateRanges(); this.#buffer.addUpdateRange(0, n * STRIDE); this.#buffer.needsUpdate = true;
  }
  dispose(): void { this.group.removeFromParent(); for (const m of this.#meshes) { m.geometry.dispose(); (m.material as MeshBasicNodeMaterial).dispose(); } }
}

export interface Mark { x: number; y: number; /** -1 or 1 while the goal is beyond the left or right edge */ side: -1 | 0 | 1 }
/** Free room for the sign, in the pixels of the window: below the task and the notice, above the dial and the prompts. */
export function settle(out: Mark, /** -1..1 */ nx: number, ny: number, behind: boolean, w: number, h: number, em: number, half: number): Mark {
  const edge = half + 1.6 * em, x = (nx * 0.5 + 0.5) * w, beyond = behind || x < edge || x > w - edge;
  if (beyond) { out.side = behind ? (nx === 0 ? out.side || 1 : nx > 0 ? 1 : -1) : x < edge ? -1 : 1; out.x = out.side < 0 ? edge : w - edge; out.y = h * 0.4; return out; }
  out.side = 0; out.x = x; const low = Math.max(h * 0.4, h - 15 * em); out.y = Math.min(low, Math.max(Math.min(low, (x > w - 25 * em ? 16 : 10) * em), (0.5 - ny * 0.5) * h)); return out;
}

/** Sign above the portal the player heads for: name and metres. It waits at the edge of the picture when the way leads elsewhere. */
export class Sign {
  readonly root: HTMLElement; readonly #box: Cell; readonly #name = new Cell(h('span', null)); readonly #left = new Cell(h('b', null)); readonly #at: Mark = { x: 0, y: 0, side: 0 }; readonly #v = new Vector3(); #y = 0; #half = 0; #letters = -1; #em = 18; #tint = ''; #moved = '';
  constructor() { this.root = h('div.way', { 'aria-hidden': 'true' }, h('i', null), this.#name.el, this.#left.el); this.#box = new Cell(this.root); }
  update(dt: number, goal: Slot | null, camera: PerspectiveCamera, on: boolean): void {
    const show = on && goal !== null && goal.away > 7; const fresh = this.#box.show(show); if (!show || !goal) return;
    this.#name.text(goal.label); this.#left.text(metres(goal.away)); if (this.#tint !== goal.kind) { this.#tint = goal.kind; this.root.style.setProperty('--tint', TINTS[goal.kind]); }
    const letters = goal.label.length * 100 + this.#left.el.textContent!.length; if (fresh || letters !== this.#letters) { this.#letters = letters; this.#half = this.root.offsetWidth / 2; this.#em = parseFloat(getComputedStyle(this.root).fontSize); }
    const k = arrowSize(goal), v = this.#v.set(goal.x, goal.y + beamHeight(goal) * 0.1 + 2.15 + k * 2.5, goal.z).applyMatrix4(camera.matrixWorldInverse), behind = v.z > -0.5, across = v.x; v.applyMatrix4(camera.projectionMatrix);
    const m = settle(this.#at, behind ? across : v.x, v.y, behind, innerWidth, innerHeight, this.#em, this.#half); this.#y = fresh || (m.side === 0 && Math.abs(m.y - this.#y) < 60) ? m.y : this.#y + (m.y - this.#y) * (1 - Math.exp(-dt * 14));
    this.#box.flag('left', m.side < 0); this.#box.flag('right', m.side > 0); const to = `translate(${Math.round(m.x)}px,${Math.round(this.#y)}px) translate(-50%,-100%)`; if (to !== this.#moved) { this.#moved = to; this.root.style.transform = to; }
  }
}

/** Everything that shows the way in the street itself. */
export class Portals {
  readonly plan: PortalPlan; readonly view = new PortalView(); readonly sign = new Sign(); readonly #s: Services; readonly #guide: Guide;
  constructor(s: Services, guide: Guide) { this.#s = s; this.#guide = guide; this.plan = new PortalPlan(s.world, topOf(s.physics)); s.scene.add(this.view.group); }
  /** on: the street is seen by somebody who plays. Not behind the title and not in a photograph. */
  update(dt: number, on: boolean, me: Readonly<Vec3> | undefined): void {
    const live = on && me !== undefined; if (live) this.plan.update(dt, this.#s.hud.markers, this.#guide, me);
    this.view.draw(dt, this.plan.slots, this.#s.environment.night, live); this.sign.update(dt, this.plan.goal, this.#s.camera, live);
  }
  /** The player stands in the portal of the marked destination. Its door may lie further from the mark than the guide looks. */
  reached(x: number, z: number, driving: boolean): boolean { const d = this.#guide.target && this.plan.door; return !!d && Math.hypot(d.x - x, d.z - z) < (driving ? 14 : 6); }
  clear(): void { this.plan.clear(); }
  dispose(): void { this.view.dispose(); this.sign.root.remove(); }
}
