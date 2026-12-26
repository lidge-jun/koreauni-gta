import type { DataArrayTexture } from 'three/webgpu';
import { DataTexture, FloatType, Group, Mesh, NearestFilter, RGBAFormat } from 'three/webgpu';
import type { InstancedBufferAttribute, InstancedBufferGeometry, MeshStandardNodeMaterial, Scene, Texture } from 'three/webgpu';
import type { Visual } from './agents.ts';
import { Behaviour, wrap } from './agents.ts';
import { REC, createBuffers, crowdMaterial } from './crowd_material.ts';
import { LOOK } from './look_size.ts';
import type { CrowdBuffers } from './crowd_material.ts';
import { FADE_S, selectLevel } from './lod.ts';
import type { Frustum, Levels } from './lod.ts';
import { drawUnlike, writeLook } from './looks.ts';
import type { Look } from './looks.ts';
import type { Stage } from './npc_cast.ts';
import { MOVES, bonesOf } from './moves.ts';
import type { Bones, Move, MoveSet } from './moves.ts';
import { advance, blend, createPerson, evaluate, holding, phaseOf, resetPerson, smoothHeading } from './person.ts';
import type { PersonState } from './person.ts';
import type { PersonModel } from './person_model.ts';
import { createPose, forwardKinematics, framesAt, sample, turnBone, writePalette } from './pose.ts';
import type { PoseData } from './pose.ts';
import { ShadowMesh } from './shadow_mesh.ts';

export interface BodyKit { readonly name: 'm' | 'f'; readonly model: PersonModel; readonly moves: MoveSet; readonly colour: Texture; readonly normal: Texture; readonly fabrics: DataArrayTexture }
/** One draw call for everybody of a level. The vertex program folds away what a person does not wear: drawing part by part took 2 to 3 ms longer. */
interface Batch { mesh: Mesh; geometry: InstancedBufferGeometry; list: Uint32Array; count: number; /** null where a level throws none */ shadow: ShadowMesh | null }
interface Body extends BodyKit { buffers: CrowdBuffers; first: Record<Move, number>; poses: DataTexture; /** by level */ batches: Batch[]; materials: MeshStandardNodeMaterial[]; pose: PoseData; bones: Bones; phonePart: number; umbrellaPart: number }
/** People at most, joints computed one by one at most. */
const PEOPLE = 420, LIVE = 24;
/** Within this distance head, breath and balance are worked out per person, metres. */
const NEAR = 7;
export const PERSON_LEVELS: Levels = { far: [3.5, 9, 26], end: 260 };
/** How many people the two finest levels hold. In a crush the farther ones change to the next level earlier. */
export const FULL = [3, 8] as const;
/** Keeps the smallest numbers of a list that is n long and sorted; the list has room for one more than it keeps. Returns the new length. */
export function keepNearest(list: Float64Array, n: number, d: number): number { if (n === list.length && d >= list[n - 1]!) return n; let i = Math.min(n, list.length - 1); while (i > 0 && list[i - 1]! > d) { list[i] = list[i - 1]!; i--; } list[i] = d; return Math.min(list.length, n + 1); }
/** People close by throw the shadow of the third level, everybody else that of the coarsest: every cascade of the sun draws them again. */
export const personShadow = (level: number, levels: number): number => (level === 0 ? levels - 2 : levels - 1);
const HAND: ReadonlySet<Move> = new Set<Move>(['text', 'walkText', 'call', 'walkCall']), CANOPY: ReadonlySet<Move> = new Set<Move>(['umbrella', 'umbrellaIdle']);

/** A person somewhere in the world: an agent on foot, or somebody inside or on a vehicle. */
export interface Placed { state: PersonState; key: string; seed: number; x: number; y: number; z: number; /** direction the face points, game yaw */ yaw: number; pitch: number; roll: number; distance: number; /** 0 hides */ show: boolean }

export class Crowd {
  readonly root = new Group();
  /** People with a model of their own, see npc_cast.ts. */ stage: Stage | null = null;
  /** drawn this frame, for tests and measurements */ readonly stats = { people: 0, live: 0, levels: [0, 0, 0, 0], triangles: 0 };
  private readonly bodies: Body[];
  private readonly free: number[] = [];
  private readonly liveFree: number[] = [];
  private readonly liveNow = new Set<Body>();
  private readonly states = new Map<Visual, PersonState>();
  private readonly pool: PersonState[] = [];
  private readonly drawn: (Look | null)[] = Array.from({ length: PEOPLE }, () => null);
  private readonly bodyOf = new Uint8Array(PEOPLE); private readonly levelOf = new Int8Array(PEOPLE).fill(-1); private readonly oldLevel = new Int8Array(PEOPLE).fill(-1); private readonly fade = new Float32Array(PEOPLE).fill(1); private readonly fresh = new Uint8Array(PEOPLE); private readonly mask = new Uint32Array(PEOPLE * 2);
  /** distances of the nearest people in the picture, for the limits of the next frame */ private readonly closest = FULL.map((_n, i) => new Float64Array(FULL.slice(0, i + 1).reduce((s, x) => s + x, 0) + 1)); private readonly found = FULL.map(() => 0);
  private readonly reach = { far: [...PERSON_LEVELS.far], end: PERSON_LEVELS.end };
  private readonly around: Look[] = [];
  private readonly at = { a: 0, b: 0, t: 0 };
  private readonly q = new Float32Array(4);

  constructor(kits: readonly BodyKit[], scene: Scene) {
    this.root.name = 'crowd'; scene.add(this.root);
    for (let i = PEOPLE - 1; i >= 0; i--) this.free.push(i);
    for (let i = LIVE - 1; i >= 0; i--) this.liveFree.push(i);
    this.bodies = kits.map((k) => {
      const n = k.model.rig.names.length, buffers = createBuffers(PEOPLE, LIVE, n), poses = bakePoses(k), pictures = { colour: k.colour, surface: k.normal, fabrics: k.fabrics }, materials: MeshStandardNodeMaterial[] = ([[4, true], [4, true], [2, false], [1, false]] as const).map(([joints, fine], i) => crowdMaterial(buffers, poses.texture, pictures, joints, fine, k.model.faces[i] ?? null));
      const near = personShadow(0, k.model.levels.length), rest = personShadow(1, k.model.levels.length), batches = k.model.levels.map((geometry, i): Batch => {
        const name = 'crowd ' + k.name + i, m = new Mesh(geometry, materials[i]!); m.name = name; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.visible = false; m.matrixAutoUpdate = false; this.root.add(m);
        return { mesh: m, geometry, list: (geometry.getAttribute('aSlot') as InstancedBufferAttribute).array as Uint32Array, count: 0, shadow: i === near || i === rest ? new ShadowMesh(geometry, materials[i]!, name, this.root) : null };
      });
      return { ...k, buffers, first: poses.first, poses: poses.texture, batches, materials, pose: createPose(k.model.rig), bones: bonesOf(k.model.rig), phonePart: k.model.parts.indexOf('phone'), umbrellaPart: k.model.parts.indexOf('umbrella') };
    });
  }

  enter(v: Visual): PersonState { const p = this.create(v.seed, v.seed2); this.states.set(v, p); return p; }
  leave(v: Visual): void { const p = this.states.get(v); if (p) { this.release(p); this.states.delete(v); } }
  stateOf(v: Visual): PersonState | null { return this.states.get(v) ?? null; }
  create(seed: number, seed2: number): PersonState { const p = this.pool.pop() ?? createPerson(); resetPerson(p, seed, seed2); return p; }
  release(p: PersonState): void {
    this.stage?.drop(p);
    if (p.live >= 0) { this.liveFree.push(p.live); p.live = -1; }
    if (p.slot >= 0) { this.levelOf[p.slot] = this.oldLevel[p.slot] = -1; this.drawn[p.slot] = null; this.free.push(p.slot); p.slot = -1; }
    this.pool.push(p);
  }

  begin(): void { this.stage?.begin(); for (const b of this.bodies) { for (const x of b.batches) { x.count = 0; x.shadow?.begin(); } } this.limit(); this.liveNow.clear(); const s = this.stats; s.people = s.live = s.triangles = 0; s.levels.fill(0); }

  /** Moves the borders of the finest levels to where their share of people ends, as counted in the last frame. */
  private limit(): void { FULL.forEach((_n, i) => { const c = this.closest[i]!; this.reach.far[i] = Math.min(PERSON_LEVELS.far[i]!, this.found[i] === c.length ? Math.max(0.5, c[c.length - 1]! - 0.01) : Infinity); this.found[i] = 0; }); }

  /** Dresses somebody who comes into range for the first time, unlike everyone around. */
  private dress(p: PersonState, a: Placed): boolean {
    const slot = this.free.pop(); if (slot === undefined) return false;
    let near = 0; for (const [v, o] of this.states) if (o.look && o !== p && near < 24) { const dx = v.x - a.x, dz = v.z - a.z; if (dx * dx + dz * dz < 144) this.around[near++] = o.look; }
    const look = drawUnlike(a.key, a.seed, this.around, near), i = this.bodies.findIndex((b) => b.name === look.body); if (i < 0) throw new Error('no crowd body ' + look.body);
    p.look = look; p.slot = slot; this.bodyOf[slot] = i; this.drawn[slot] = look; this.levelOf[slot] = this.oldLevel[slot] = -1; this.fade[slot] = 1; this.fresh[slot] = 1; const b = this.bodies[i]!; const words = b.buffers.look.array as Uint32Array; writeLook(look, b.model.parts, words, slot); this.mask[slot * 2] = words[slot * LOOK]!; this.mask[slot * 2 + 1] = words[slot * LOOK + 1]!; b.buffers.look.needsUpdate = true; return true;
  }

  /** Works out one person for this frame. v: the agent the person belongs to, for speed and mood. eye: what people look at. */
  place(a: Placed, v: Visual, rain: number, dt: number, frustum: Frustum, scale: number, eye: { x: number; y: number; z: number; speed: number }): void {
    const own = this.stage?.take(a, v, rain, dt, frustum, eye) === true, p = a.state, level0 = p.slot >= 0 ? this.levelOf[p.slot]! : -1, level = a.show && !own ? selectLevel(a.distance, level0, this.reach, scale) : -1;
    if (level < 0) { if (p.slot >= 0) { if (p.live >= 0) { this.liveFree.push(p.live); p.live = -1; } this.levelOf[p.slot] = this.oldLevel[p.slot] = -1; this.fresh[p.slot] = 1; } return; }
    if (p.slot < 0 && !this.dress(p, a)) return;
    const slot = p.slot, look = p.look!, body = this.bodies[this.bodyOf[slot]!]!, set = body.moves; advance(p, v, set, rain, dt);
    // A person outside the picture still throws a shadow into it when close.
    const inside = frustum.sees(a.x, a.y + 0.9, a.z, 1.3); if (!inside && a.distance >= 22) { this.fresh[slot] = 1; if (p.live >= 0) { this.liveFree.push(p.live); p.live = -1; } this.levelOf[slot] = level; this.oldLevel[slot] = -1; return; }
    if (level !== level0) { this.oldLevel[slot] = level0; this.fade[slot] = level0 < 0 ? 1 : 0; this.levelOf[slot] = level; }
    const f = this.fade[slot] = Math.min(1, this.fade[slot]! + dt / FADE_S), rec = body.buffers.record.array as Float32Array, o = slot * REC * 4, heading = smoothHeading(p, a.yaw, dt);
    for (let i = 0; i < 16; i++) rec[o + 16 + i] = rec[o + i]!;
    // Models look along +z, the game along -z.
    const lean = p.seat ? 0 : Math.max(-0.10, Math.min(0.14, v.accel * 0.014)), tilt = p.seat ? 0 : Math.max(-0.16, Math.min(0.16, v.turn * v.speed * 0.022)); turn(this.q, heading + Math.PI, -a.pitch + lean, -a.roll - tilt);
    rec[o] = a.x - Math.sin(heading) * p.shift; rec[o + 1] = a.y; rec[o + 2] = a.z - Math.cos(heading) * p.shift; rec[o + 3] = p.seat ? 1 : look.scale; rec.set(this.q, o + 4);
    const w = blend(p), one = set.clips[p.move], ph = phaseOf(p, p.move, true); framesAt(one, ph, this.at); const first = body.first[p.move]; rec[o + 8] = first + this.at.a; rec[o + 9] = first + this.at.b; rec[o + 10] = this.at.t;
    if (w < 1) { framesAt(set.clips[p.from], phaseOf(p, p.from, false), this.at); const g = body.first[p.from]; rec[o + 11] = 1 - w; rec[o + 12] = g + this.at.a; rec[o + 13] = g + this.at.b; rec[o + 14] = this.at.t; } else rec[o + 11] = 0;
    this.detail(p, a, v, body, slot, dt, eye); rec[o + 15] = p.live;
    if (this.fresh[slot]) { for (let i = 0; i < 16; i++) rec[o + 16 + i] = rec[o + i]!; if (p.live >= 0) this.copyLive(body, p.live); this.fresh[slot] = 0; } rec[o + 19] = p.seat ? 1 : look.width; if (rec[o + 31]! >= 0 && p.live < 0) rec[o + 31] = -1;
    // Phone and umbrella are parts of every body and appear when the hands hold them.
    const looks = body.buffers.look.array as Uint32Array, held = holding(p), phone = HAND.has(held) ? body.phonePart : -1, canopy = CANOPY.has(held) ? body.umbrellaPart : -1;
    for (let k = 0; k < 2; k++) { const m = (this.mask[slot * 2 + k]! | (phone >> 5 === k ? 1 << (phone & 31) : 0) | (canopy >> 5 === k ? 1 << (canopy & 31) : 0)) >>> 0; if (looks[slot * LOOK + k] !== m) { looks[slot * LOOK + k] = m; body.buffers.look.needsUpdate = true; } }
    // People beyond 55 m cast tiny sub-pixel shadows across 3 sun cascades; skip their shadow pass to save ~1M tris.
    if (a.distance < 55) body.batches[personShadow(level, body.batches.length)]!.shadow!.push(slot); if (!inside) return;
    for (let i = 0; i < FULL.length; i++) this.found[i] = keepNearest(this.closest[i]!, this.found[i]!, a.distance / scale);
    const given = this.stage?.handover ?? 0; if (given > 0) this.push(body, level, slot, given, 1); else { this.push(body, level, slot, f, 0); if (f < 1 && this.oldLevel[slot]! >= 0) this.push(body, this.oldLevel[slot]!, slot, f, 1); }
    const s = this.stats; s.people++; s.levels[level]!++;
  }
  private push(b: Body, level: number, slot: number, fade: number, inverse: 0 | 1): void { const x = b.batches[level]!; x.list[x.count++] = (slot | (Math.round(fade * 255) << 16) | (inverse << 24)) >>> 0; this.stats.triangles += b.model.triangles[level]!; }

  /** Close by, the joints are worked out one person at a time: looking, breathing, balancing. */
  private detail(p: PersonState, a: Placed, v: Visual, body: Body, slot: number, dt: number, eye: { x: number; y: number; z: number; speed: number }): void {
    const goal = Math.min(1, Math.max(0, (NEAR - a.distance) / 1.5)); p.near += Math.max(-dt * 3, Math.min(dt * 3, goal - p.near));
    if (p.near <= 0) { if (p.live >= 0) { this.liveFree.push(p.live); p.live = -1; } return; }
    if (p.live < 0) { const l = this.liveFree.pop(); if (l === undefined) return; p.live = l; p.headYaw = p.headPitch = 0; }
    const { pose, bones: b, moves } = body, rig = body.model.rig; evaluate(p, moves, b, pose);
    const k = p.near, down = p.move === 'fall' || p.move === 'lie' || p.move === 'rise' || p.move === 'cower';
    // People notice somebody running at them or standing close, look for a while and lose interest.
    const bodyHeading = p.yawReady ? p.yaw : a.yaw, dx = eye.x - a.x, dz = eye.z - a.z, d = Math.hypot(dx, dz), side = wrap(Math.atan2(-dx, -dz) - bodyHeading), alert = eye.speed > 3.5 || d < 1.7 + p.mood * 1.2; if (alert && Math.abs(side) < 2) p.stare = 1.2 + p.mood * 2.2;
    const looking = p.stare > 0 && !down && Math.abs(side) < 2 && (p.seat === null || p.mood < 0.5), ty = looking ? Math.max(-0.92, Math.min(0.92, side)) : v.behaviour === Behaviour.WaitCross && !HAND.has(p.move) ? Math.max(-0.85, Math.min(0.85, 1.7 * Math.sin(v.age * 0.9 + p.mood * 9))) * 0.75 : 0, eyeH = 1.55 * p.look!.scale, tp = looking ? Math.max(-0.30, Math.min(0.30, Math.atan2(eye.y - a.y - eyeH, Math.max(0.6, d)))) : 0, rate = 1 - Math.exp(-Math.min(0.1, Math.max(0, dt)) / 0.22); p.headYaw += (ty - p.headYaw) * rate; p.headPitch += (tp - p.headPitch) * rate;
    if (Math.abs(p.headYaw) + Math.abs(p.headPitch) > 0.002) { turnBone(rig, pose, b.spine[1], 0, 1, 0, p.headYaw * 0.08 * k); turnBone(rig, pose, b.spine[2], 0, 1, 0, p.headYaw * 0.14 * k); turnBone(rig, pose, b.neck, 0, 1, 0, p.headYaw * 0.30 * k); turnBone(rig, pose, b.head, 0, 1, 0, p.headYaw * 0.48 * k); turnBone(rig, pose, b.head, 1, 0, 0, -p.headPitch * 0.80 * k); }
    const chest = Math.sin((v.age * (0.24 + v.speed * 0.05) + p.mood) * Math.PI * 2) * (0.012 + Math.min(0.02, v.speed * 0.004 + p.gait * 0.004)) * k; turnBone(rig, pose, b.spine[2], 1, 0, 0, -chest); turnBone(rig, pose, b.neck, 1, 0, 0, chest);
    const live = body.buffers.live.array as Float32Array, size = body.buffers.liveStride * 4, half = LIVE * size, o = p.live * size; live.copyWithin(half + o, o, o + size); writePalette(rig, pose, live, o); if (body.buffers.record.array[slot * REC * 4 + 31]! < 0) this.copyLive(body, p.live); this.liveNow.add(body); this.stats.live++;
  }
  private copyLive(b: Body, l: number): void { const live = b.buffers.live.array as Float32Array, size = b.buffers.liveStride * 4; live.copyWithin(LIVE * size + l * size, l * size, (l + 1) * size); }

  end(): void {
    this.stage?.end();
    for (const b of this.bodies) {
      let any = false; for (const x of b.batches) {
        const n = x.count, g = x.geometry; g.instanceCount = n; x.mesh.visible = n > 0; if (x.shadow?.end()) any = true; if (n === 0) continue; any = true; const at = g.getAttribute('aSlot') as InstancedBufferAttribute; at.clearUpdateRanges(); at.addUpdateRange(0, n); at.needsUpdate = true;
      }
      if (any) b.buffers.record.needsUpdate = true;
    }
    for (const b of this.liveNow) b.buffers.live.needsUpdate = true;
  }
  clear(): void { for (const p of this.states.values()) this.release(p); this.states.clear(); }
  dispose(): void { this.stage?.dispose(); this.root.removeFromParent(); for (const b of this.bodies) { for (const x of b.batches) { x.geometry.dispose(); x.shadow?.dispose(); } for (const m of b.materials) m.dispose(); b.poses.dispose(); } }
}

/** Quaternion of a yaw about y, then a pitch about x, then a roll about z, for a body that looks along +z. */
export function turn(o: Float32Array, yaw: number, pitch: number, roll: number): void {
  const y = Number.isFinite(yaw) ? yaw : 0, p = Number.isFinite(pitch) ? pitch : 0, r = Number.isFinite(roll) ? roll : 0, cy = Math.cos(y / 2), sy = Math.sin(y / 2), cx = Math.cos(p / 2), sx = Math.sin(p / 2), cz = Math.cos(r / 2), sz = Math.sin(r / 2);
  o[0] = cy * sx * cz + sy * cx * sz; o[1] = sy * cx * cz - cy * sx * sz; o[2] = cy * cx * sz - sy * sx * cz; o[3] = cy * cx * cz + sy * sx * sz;
}
/** All moves of a body as skinning matrices: one row per frame. */
export function bakePoses(k: Pick<BodyKit, 'model' | 'moves'>): { texture: DataTexture; first: Record<Move, number>; data: Float32Array } {
  const { rig } = k.model, n = rig.names.length, total = MOVES.reduce((s, m) => s + k.moves.clips[m].frames, 0), data = new Float32Array(total * n * 12), first = {} as Record<Move, number>, p = createPose(rig); let row = 0;
  for (const m of MOVES) { const c = k.moves.clips[m]; first[m] = row; for (let f = 0; f < c.frames; f++) { p.r.set(c.r.subarray(f * n * 4, (f + 1) * n * 4)); p.hip.set(c.hip.subarray(f * 3, f * 3 + 3)); forwardKinematics(rig, p); writePalette(rig, p, data, row * n * 12); row++; } }
  const texture = new DataTexture(data, n * 3, total, RGBAFormat, FloatType); texture.minFilter = texture.magFilter = NearestFilter; texture.generateMipmaps = false; texture.needsUpdate = true; return { texture, first, data };
}
