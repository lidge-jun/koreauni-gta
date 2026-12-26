/** Leaves, twigs, sparks, water, litter and dust. A picture of what happened, never a cause of anything. All lists have a fixed size and nothing is made while playing. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry, PointLight, Quaternion, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, cameraPosition, cameraWorldMatrix, Fn, mx_noise_float, positionGeometry, smoothstep, uniform, uv, varyingProperty, vec2, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { leafColour } from '../../city/props/protos.ts';
import { TREES } from '../../city/props/trees.ts';
import type { TreeName } from '../../city/props/trees.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Grid, PropKind, TreeSpot } from './kinds.ts';
import { Pavement } from './pavement.ts';
import { Sounds } from './sound.ts';
import type { WaterVoice } from './sound.ts';

export const SHARDS = 288;
export const LEAVES = 480, TWIGS = 24, BITS = 36, DROPS = 1900, SPARKS = 120, PUFFS = 420;
/** Sparks of one bulb. */ export const BULB = 25;
/** Seconds a broken hydrant runs, its height in metres and drops per second. */ export const GUSH_S = 12, GUSH_M = 5, GUSH_RATE = 260;
/** Hydrants that can run at a time. */ export const GUSHES = 3;
const G = 9.81, TAU = Math.PI * 2;
/** Nothing is made farther from the camera, metres. */ const REACH = 95;
type Rgb = readonly [number, number, number];
const CANS: readonly Rgb[] = [[0.7, 0.05, 0.05], [0.1, 0.25, 0.6], [0.75, 0.76, 0.78], [0.08, 0.4, 0.15]];
const PAPER: Rgb = [0.88, 0.83, 0.7], CUP: Rgb = [0.82, 0.78, 0.7], BAG: Rgb = [0.05, 0.05, 0.06];
const HOT: Rgb = [1, 0.49, 0.1], WHITE_HOT: Rgb = [1, 0.9, 0.6], SMOKE: Rgb = [0.4, 0.4, 0.42];
const VEHICLES = [EntityKind.Vehicle];
const WATER: Rgb = [0.8, 0.88, 0.94], MIST: Rgb = [0.74, 0.79, 0.84], GRIT: Rgb = [0.55, 0.52, 0.47];

/** A fixed number of moving points in flat arrays. The oldest makes room for the newest. */
export class Motes {
  readonly max: number; readonly p: Float32Array; readonly v: Float32Array; readonly rgb: Float32Array; readonly age: Float32Array; readonly life: Float32Array; readonly size: Float32Array; readonly grow: Float32Array; readonly power: Float32Array; readonly floor: Float32Array; readonly seed: Float32Array; private next = 0;
  constructor(max: number) { this.max = max; const f = (n = 1): Float32Array => new Float32Array(max * n); this.p = f(3); this.v = f(3); this.rgb = f(3); this.age = f(); this.life = f(); this.size = f(); this.grow = f(); this.power = f(); this.floor = f(); this.seed = f(); }
  get alive(): number { let n = 0; for (let i = 0; i < this.max; i++) if (this.age[i]! < this.life[i]!) n++; return n; }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, power: number, c: Rgb, floor: number, seed: number): number {
    const i = this.next, o = i * 3; this.next = (i + 1) % this.max; this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z; this.v[o] = vx; this.v[o + 1] = vy; this.v[o + 2] = vz; this.rgb[o] = c[0]; this.rgb[o + 1] = c[1]; this.rgb[o + 2] = c[2];
    this.age[i] = 0; this.life[i] = life; this.size[i] = size; this.grow[i] = grow; this.power[i] = power; this.floor[i] = floor; this.seed[i] = seed; return i;
  }
  /** drag: share of the speed lost per second; pull: m/s^2 downwards; bounce: share of the speed kept on the ground, 0 ends there, negative = no ground. True while anything lives. */
  step(dt: number, drag: number, pull: number, bounce: number | Float32Array): boolean {
    const keep = Math.exp(-drag * dt), { p, v } = this; let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.age[i]! >= this.life[i]!) continue; any = true; const o = i * 3; this.age[i] = this.age[i]! + dt; v[o] = v[o]! * keep; v[o + 1] = v[o + 1]! * keep - pull * dt; v[o + 2] = v[o + 2]! * keep;
      p[o] = p[o]! + v[o]! * dt; p[o + 1] = p[o + 1]! + v[o + 1]! * dt; p[o + 2] = p[o + 2]! + v[o + 2]! * dt; if (p[o + 1]! >= this.floor[i]!) continue;
      const rebound = typeof bounce === 'number' ? bounce : bounce[i]!;
      if (rebound < 0) continue;
      p[o + 1] = this.floor[i]!; if (rebound === 0) { this.age[i] = this.life[i]!; continue; } v[o + 1] = Math.abs(v[o + 1]!) * rebound; v[o] = v[o]! * Math.min(0.96, 0.4 + rebound); v[o + 2] = v[o + 2]! * Math.min(0.96, 0.4 + rebound);
    }
    return any;
  }
  clear(): void { this.age.fill(0); this.life.fill(0); }
}

/** A flat leaf around its stem end. rim: angle and reach of every corner. */
function leafShape(rim: readonly (readonly [number, number])[], curl: number): BufferGeometry {
  const p: number[] = [0, 0, 0], n: number[] = [0, 1, 0], index: number[] = []; for (const [a, r] of rim) { p.push(Math.sin(a) * r, curl * r * r, -Math.cos(a) * r); n.push(-Math.sin(a) * curl, 1, Math.cos(a) * curl); } for (let i = 1; i < rim.length; i++) index.push(0, i, i + 1);
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3)); g.setIndex(index); return g;
}
const LEAF_SHAPES = ['fan', 'maple', 'oval'] as const;
const RIMS: Readonly<Record<(typeof LEAF_SHAPES)[number], readonly (readonly [number, number])[]>> = {
  fan: [[-1.05, 0.62], [-0.8, 0.95], [-0.42, 1.04], [-0.08, 0.98], [0, 0.72], [0.08, 0.98], [0.42, 1.04], [0.8, 0.95], [1.05, 0.62]],
  maple: [[-2.1, 0.45], [-1.75, 0.3], [-1.25, 0.85], [-0.8, 0.42], [-0.62, 0.95], [-0.3, 0.5], [0, 1.1], [0.3, 0.5], [0.62, 0.95], [0.8, 0.42], [1.25, 0.85], [1.75, 0.3], [2.1, 0.45]],
  oval: [[-0.75, 0.3], [-0.5, 0.62], [-0.24, 0.9], [0, 1.08], [0.24, 0.9], [0.5, 0.62], [0.75, 0.3]],
};
const shapeOf = (n: TreeName): number => (n === 'treeB' ? 0 : n === 'treeA' ? 1 : 2);
const matte = (roughness: number, metalness = 0): MeshStandardNodeMaterial => { const m = new MeshStandardNodeMaterial(); m.roughness = roughness; m.metalness = metalness; m.side = DoubleSide; return m; };
function instances(root: Group, name: string, g: BufferGeometry, m: MeshStandardNodeMaterial, max: number, shadow: boolean): InstancedMesh {
  const q = new InstancedMesh(g, m, max); q.name = 'world_impacts ' + name; q.instanceMatrix.setUsage(DynamicDrawUsage); q.setColorAt(0, new Color(1, 1, 1)); q.instanceColor!.setUsage(DynamicDrawUsage); (q.instanceMatrix.array as Float32Array).fill(0); q.castShadow = shadow; q.receiveShadow = true; q.frustumCulled = false; q.visible = false; root.add(q); return q;
}

/** Leaves in the air and on the ground. Every place in the list has its own row in the drawing, so nothing is sorted or copied. */
export class LeafFall {
  readonly motes = new Motes(LEAVES); readonly meshes: readonly InstancedMesh[]; /** 0 burst, 1 fluttering, 2 lying */ readonly state = new Uint8Array(LEAVES); private readonly shape = new Uint8Array(LEAVES); private readonly phase = new Float32Array(LEAVES); private readonly rate = new Float32Array(LEAVES); private readonly lift = new Float32Array(LEAVES); /** turning of the air around it, rad/s */ private readonly whirl = new Float32Array(LEAVES);
  private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly e = new Euler(0, 0, 0, 'YXZ'); private readonly at = new Vector3(); private readonly size = new Vector3(); private readonly paint = new Color(); private busy = false;
  constructor(root: Group, day: Node<'float'>) { const m = matte(0.75); /* a leaf lets light through, so the side away from the sun is never black */ m.emissiveNode = (varyingProperty('vec3', 'vInstanceColor') as unknown as Node<'vec3'>).mul(day).mul(0.3) as never; this.meshes = LEAF_SHAPES.map((k) => instances(root, 'leaves ' + k, leafShape(RIMS[k], k === 'fan' ? 0.12 : 0.22), m, LEAVES, false)); }
  /** lift: height of the pavement above the terrain here. */
  add(kind: TreeName, x: number, y: number, z: number, vx: number, vy: number, vz: number, c: Rgb, ground: number, lift: number, whirl: number, r: () => number): void {
    const n = shapeOf(kind), i = this.motes.add(x, y, z, vx, vy, vz, 22 + r() * 5, (n === 2 ? 0.1 : 0.085) + r() * 0.055, 0, 1, c, ground, r()); for (const m of this.meshes) this.blank(m, i); this.shape[i] = n; this.state[i] = 0; this.phase[i] = r() * TAU; this.rate[i] = TAU * (0.8 + r() * 0.8); this.lift[i] = lift; this.whirl[i] = whirl;
    this.meshes[n]!.setColorAt(i, this.paint.setRGB(c[0], c[1], c[2])); this.meshes[n]!.instanceColor!.needsUpdate = true; this.busy = true;
  }
  private blank(m: InstancedMesh, i: number): void { (m.instanceMatrix.array as Float32Array).fill(0, i * 16, i * 16 + 16); }
  step(dt: number, windX: number, windZ: number, height: (x: number, z: number) => number): void {
    if (!this.busy) return; const { p, v, age, life, floor, seed } = this.motes; let any = false;
    for (let i = 0; i < LEAVES; i++) {
      if (age[i]! >= life[i]!) continue; any = true; age[i] = age[i]! + dt; if (this.state[i] === 2) continue; const o = i * 3, a = this.phase[i] = this.phase[i]! + this.rate[i]! * dt, s = seed[i]!;
      // Air stops the first push within a third of a second. After that a leaf rocks from side to side, slides where it points, and sinks fastest between two swings.
      const k = 1 - Math.exp(-dt / 0.3), rock = Math.cos(a) * (1.8 + s * 1.4), turn = s * TAU + age[i]! * (s - 0.5) * 1.6; if (this.state[i] === 0 && age[i]! > 0.5) this.state[i] = 1;
      const w = this.whirl[i]!; if (w !== 0) { const c = Math.cos(w * dt), q = Math.sin(w * dt), x = v[o]!; v[o] = x * c - v[o + 2]! * q; v[o + 2] = x * q + v[o + 2]! * c; this.whirl[i] = Math.abs(w) < 0.3 ? 0 : w * Math.exp(-dt * 0.9); }
      const hold = w !== 0 ? 0.25 : 1; v[o] = v[o]! + (windX + Math.cos(turn) * rock - v[o]!) * k * hold; v[o + 2] = v[o + 2]! + (windZ + Math.sin(turn) * rock - v[o + 2]!) * k * hold; v[o + 1] = v[o + 1]! + (-(0.95 + s * 0.55) * (0.6 + 0.65 * Math.abs(Math.sin(a))) - v[o + 1]!) * k * hold;
      p[o] = p[o]! + v[o]! * dt; p[o + 1] = p[o + 1]! + v[o + 1]! * dt; p[o + 2] = p[o + 2]! + v[o + 2]! * dt; if (p[o + 1]! > floor[i]! + 0.8) continue;
      const g = floor[i] = height(p[o]!, p[o + 2]!) + this.lift[i]! + 0.012 + s * 0.01; if (p[o + 1]! <= g) { p[o + 1] = g; this.state[i] = 2; v[o] = v[o + 1] = v[o + 2] = 0; life[i] = age[i]! + 8 + s * 6; }
    }
    this.busy = any;
  }
  draw(): void {
    const { p, age, life, size, seed } = this.motes; for (const m of this.meshes) { m.visible = this.busy; if (this.busy) m.instanceMatrix.needsUpdate = true; } if (!this.busy) return;
    for (let i = 0; i < LEAVES; i++) {
      const m = this.meshes[this.shape[i]!]!; if (age[i]! >= life[i]!) { if ((m.instanceMatrix.array as Float32Array)[i * 16 + 15] !== 0) this.blank(m, i); continue; } const o = i * 3, s = seed[i]!, a = this.phase[i]!, left = Math.min(1, (life[i]! - age[i]!) / 1.5), w = size[i]! * left, lies = this.state[i] === 2;
      this.q.setFromEuler(this.e.set(lies ? (s - 0.5) * 0.3 : Math.sin(a) * 1.05, s * 40 + (lies ? 0 : age[i]! * (s - 0.5) * 7), lies ? 0.1 : Math.cos(a * 0.83 + s * 5) * 0.95)); m.setMatrixAt(i, this.m.compose(this.at.set(p[o]!, p[o + 1]!, p[o + 2]!), this.q, this.size.set(w, w, w)));
    }
  }
  clear(): void { this.motes.clear(); this.busy = false; for (const m of this.meshes) { (m.instanceMatrix.array as Float32Array).fill(0); m.instanceMatrix.needsUpdate = true; m.visible = false; } }
}

/** Small solid things that tumble, bounce and lie about: twigs, cans, cups and bags. */
export class Bits {
  readonly motes: Motes; readonly mesh: InstancedMesh; private readonly bounce: number; private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly e = new Euler(); private readonly at = new Vector3(); private readonly size = new Vector3(); private readonly paint = new Color(); private busy = false;
  constructor(root: Group, name: string, g: BufferGeometry, m: MeshStandardNodeMaterial, max: number, bounce: number) { this.motes = new Motes(max); this.mesh = instances(root, name, g, m, max, true); this.bounce = bounce; }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: Rgb, floor: number, seed: number): void { const i = this.motes.add(x, y, z, vx, vy, vz, life, size, 0, 1, c, floor, seed); this.mesh.setColorAt(i, this.paint.setRGB(c[0], c[1], c[2])); this.mesh.instanceColor!.needsUpdate = true; this.busy = true; }
  step(dt: number, height: (x: number, z: number) => number): void { if (!this.busy) return; const { p, floor, age, life } = this.motes; for (let i = 0; i < this.motes.max; i++) if (age[i]! < life[i]! && p[i * 3 + 1]! < floor[i]! + 0.6) floor[i] = Math.max(height(p[i * 3]!, p[i * 3 + 2]!) + 0.03, floor[i]! - 0.1); this.busy = this.motes.step(dt, 0.35, G, this.bounce); }
  draw(): void {
    this.mesh.visible = this.busy; if (!this.busy) return; const { p, v, age, life, size, seed, max } = this.motes, a = this.mesh.instanceMatrix.array as Float32Array; this.mesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < max; i++) {
      if (age[i]! >= life[i]!) { if (a[i * 16 + 15] !== 0) a.fill(0, i * 16, i * 16 + 16); continue; } const o = i * 3, s = seed[i]!, pace = Math.abs(v[o]!) + Math.abs(v[o + 2]!), moves = pace > 0.12, turn = moves ? age[i]! * (5 + 9 * s) : 0, w = size[i]! * Math.min(1, (life[i]! - age[i]!) / 0.8);
      this.q.setFromEuler(this.e.set(moves ? turn : Math.PI / 2, s * 20 + turn * 0.5, moves ? turn * 0.7 : s * 6)); this.mesh.setMatrixAt(i, this.m.compose(this.at.set(p[o]!, p[o + 1]!, p[o + 2]!), this.q, this.size.set(w, w, w)));
    }
  }
  clear(): void { this.motes.clear(); this.busy = false; (this.mesh.instanceMatrix.array as Float32Array).fill(0); this.mesh.visible = false; }
}

// A single draw for sharp glass, long splinters, springy plastic and the two colours of a broken pot.
type Chip = 'glass' | 'clay' | 'wood' | 'plastic' | 'metal';
interface Fracture { colours: readonly Rgb[]; width: number; rebound: number; count: number }
const FRACTURES: Record<Chip, Fracture> = {
  glass: { colours: [[0.58, 0.89, 1], [0.9, 1, 1], [0.32, 0.65, 0.82]], width: 0.53, rebound: 0.31, count: 16 },
  clay: { colours: [[0.62, 0.16, 0.05], [0.9, 0.4, 0.17], [0.97, 0.68, 0.43]], width: 0.82, rebound: 0.24, count: 26 },
  wood: { colours: [[0.68, 0.34, 0.12], [0.36, 0.14, 0.04], [0.9, 0.62, 0.31]], width: 0.15, rebound: 0.32, count: 15 },
  plastic: { colours: [[0.89, 0.88, 0.82], [0.51, 0.61, 0.66]], width: 0.6, rebound: 0.57, count: 9 },
  metal: { colours: [[0.23, 0.25, 0.29], [0.58, 0.61, 0.63]], width: 0.32, rebound: 0.4, count: 6 },
};
const ORANGE: Rgb = [1, 0.16, 0.016];
export class Fragments {
  readonly motes = new Motes(SHARDS);
  readonly mesh: InstancedMesh;
  private readonly rebound = new Float32Array(SHARDS);
  private readonly width = new Float32Array(SHARDS);
  private readonly at = new Vector3(); private readonly scale = new Vector3(); private readonly paint = new Color();
  private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly e = new Euler(0, 0, 0, 'YXZ');
  private busy = false;
  constructor(root: Group) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.55, 0, -0.33, 0.48, 0, -0.48, -0.12, 0, 0.61, 0.04, 0.14, -0.08]), 3));
    g.setIndex([0, 1, 2, 1, 0, 3, 2, 1, 3, 0, 2, 3]);
    const faces = g.toNonIndexed(); faces.computeVertexNormals(); g.dispose();
    this.mesh = instances(root, 'fragments', faces, matte(0.31, 0.12), SHARDS, false);
    this.mesh.count = 0;
  }
  add(f: Fracture, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, c: Rgb, floor: number, seed: number): void {
    const i = this.motes.add(x, y, z, vx, vy, vz, 3 + seed * 3, size, 0, 1, c, floor, seed);
    this.width[i] = f.width; this.rebound[i] = f.rebound; this.busy = true;
  }
  frame(dt: number, height: (x: number, z: number) => number): void {
    if (!this.busy) return;
    const { motes, mesh } = this, { age, life, p, v, rgb, seed, size, floor } = motes;
    this.busy = motes.step(dt, 0.62, G, this.rebound);
    let n = 0;
    for (let i = 0; i < SHARDS; i++) {
      if (age[i]! >= life[i]!) continue;
      const o = i * 3, t = age[i]!, s = seed[i]!, length = size[i]! * Math.min(1, (life[i]! - t) / 0.6);
      if (p[o + 1]! < floor[i]! + 0.5) {
        floor[i] = height(p[o]!, p[o + 2]!) + 0.009;
        p[o + 1] = Math.max(p[o + 1]!, floor[i]!);
      }
      const flight = Math.min(1, Math.max(0, (p[o + 1]! - floor[i]!) / length));
      const turn = t * (8 + 14 * s);
      this.q.setFromEuler(this.e.set(flight * turn, s * TAU + turn * Math.min(1, Math.abs(v[o]!) + Math.abs(v[o + 2]!)), flight * turn * 0.63));
      this.at.set(p[o]!, p[o + 1]!, p[o + 2]!);
      this.scale.set(length * this.width[i]!, length * 0.65, length);
      mesh.setMatrixAt(n, this.m.compose(this.at, this.q, this.scale));
      mesh.setColorAt(n++, this.paint.setRGB(rgb[o]!, rgb[o + 1]!, rgb[o + 2]!));
    }
    mesh.visible = n > 0; mesh.count = n;
    if (n) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; }
  }
  clear(): void { this.motes.clear(); this.busy = this.mesh.visible = false; this.mesh.count = 0; }
}

type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
const row = (n: string): V4 => attribute(n, 'vec4') as unknown as V4;
const set = (v: unknown, to: unknown): void => { (v as { assign(n: unknown): void }).assign(to); };
const axis = (x: number, y: number, z: number): V3 => (cameraWorldMatrix as unknown as { mul(v: unknown): V4 }).mul(vec4(x, y, z, 0)).xyz as unknown as V3;
/** Cards that face the camera: streaks along their way, or torn clouds. */
class Cards {
  readonly motes: Motes; readonly mesh: Mesh; private readonly geometry = new InstancedBufferGeometry(); private readonly a: InstancedBufferAttribute; private readonly b: InstancedBufferAttribute; private readonly c: InstancedBufferAttribute; private readonly streak: number;
  /** streak: seconds of its way that a card shows, 0 for clouds. */
  constructor(root: Group, name: string, max: number, streak: number, glows: boolean, day: Node<'float'>) {
    this.motes = new Motes(max); this.streak = streak; const plane = new PlaneGeometry(2, 2), g = this.geometry, make = (n: string): InstancedBufferAttribute => { const q = new InstancedBufferAttribute(new Float32Array(max * 4), 4); q.setUsage(DynamicDrawUsage); g.setAttribute(n, q); return q; }; g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv')); g.setIndex(plane.index); this.a = make('i0'); this.b = make('i1'); this.c = make('i2'); g.instanceCount = 0;
    const m = new MeshBasicNodeMaterial(); m.transparent = true; m.depthWrite = false; m.side = DoubleSide; const a = row('i0'), b = row('i1'), c = row('i2'), colour = varyingProperty('vec4', 'vImpact' + name) as unknown as V4;
    if (streak > 0) {
      if (glows) { m.blending = AdditiveBlending; m.fog = false; } m.positionNode = Fn(() => { set(colour, c); const side = b.xyz.cross(cameraPosition.sub(a.xyz)).add(1e-5).normalize(); return a.xyz.add(b.xyz.mul(positionGeometry.y)).add(side.mul(positionGeometry.x).mul(a.w)); })() as never;
      const x = uv().x.sub(0.5).mul(2).abs(), y = uv().y.sub(0.5).mul(2).abs(); m.colorNode = (glows ? colour.rgb.mul(colour.w).mul(x.oneMinus()) : colour.rgb.mul(day)) as never; m.opacityNode = (glows ? x.oneMinus() : colour.w.mul(smoothstep(1, 0.15, vec2(x, y).length()))) as never;
    } else {
      m.positionNode = Fn(() => { set(colour, c); return a.xyz.add(axis(1, 0, 0).mul(positionGeometry.x).add(axis(0, 1, 0).mul(positionGeometry.y)).mul(a.w)); })() as never;
      const p = uv().sub(0.5).mul(2), seed = colour.w.floor(), torn = mx_noise_float(p.mul(1.8).add(vec2(seed.mul(1.37), seed.mul(0.71)))).mul(0.6); m.colorNode = colour.rgb.mul(day) as never; m.opacityNode = smoothstep(0.95, 0.1, p.length().add(torn.mul(0.7))).mul(smoothstep(1, 0.8, p.length())).mul(colour.w.fract()) as never;
    }
    this.mesh = new Mesh(g, m); this.mesh.name = 'world_impacts ' + name; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = glows ? 5 : 4; this.mesh.matrixAutoUpdate = false; root.add(this.mesh);
  }
  draw(): void {
    const s = this.motes, a = this.a.array as Float32Array, b = this.b.array as Float32Array, c = this.c.array as Float32Array; let n = 0;
    for (let i = 0; i < s.max; i++) {
      const u = s.age[i]! / s.life[i]!; if (!(u < 1)) continue; const o = n++ * 4, j = i * 3, fade = Math.min(1, u * 12) * (1 - u) ** (this.streak > 0 ? 0.6 : 1.3); a[o] = s.p[j]!; a[o + 1] = s.p[j + 1]!; a[o + 2] = s.p[j + 2]!; a[o + 3] = s.size[i]! + s.grow[i]! * (1 - (1 - u) ** 2);
      const long = Math.hypot(s.v[j]!, s.v[j + 1]!, s.v[j + 2]!) * this.streak, k = long > 0 ? Math.max(1, a[o + 3]! * 1.6 / long) * this.streak : 0; b[o] = s.v[j]! * k; b[o + 1] = s.v[j + 1]! * k; b[o + 2] = s.v[j + 2]! * k; c[o] = s.rgb[j]!; c[o + 1] = s.rgb[j + 1]!; c[o + 2] = s.rgb[j + 2]!; c[o + 3] = this.streak > 0 ? s.power[i]! * fade : Math.floor(s.seed[i]! * 60) + Math.max(0.004, Math.min(0.99, s.power[i]! * fade));
    }
    this.geometry.instanceCount = n; this.mesh.visible = n > 0; if (n) { this.upload(this.a, n); this.upload(this.b, n); this.upload(this.c, n); }
  }
  private upload(q: InstancedBufferAttribute, n: number): void {
    // Three empties updateRanges on upload. The always-zero prefix can reuse the same descriptor.
    q.clearUpdateRanges(); this.range.count = n * 4; q.updateRanges.push(this.range); q.needsUpdate = true;
  }
  private readonly range = { start: 0, count: 0 };
  clear(): void {
    this.motes.clear(); this.geometry.instanceCount = 0; this.mesh.visible = false;
  }
}

interface Gush { on: boolean; x: number; y: number; z: number; t: number; owed: number; voice: WaterVoice | null }
interface Wake { id: EntityId; rain: number; leaf: number }
export class Fx {
  readonly root = new Group(); readonly fragments = new Fragments(this.root); readonly leaves: LeafFall; readonly branches: Bits; readonly litterBits: readonly Bits[]; readonly sounds: Sounds; readonly gushes: readonly Gush[] = Array.from({ length: GUSHES }, () => ({ on: false, x: 0, y: 0, z: 0, t: 0, owed: 0, voice: null }));
  readonly drops: Cards; readonly sparks: Cards; readonly puffs: Cards;
  private readonly s: Services; private readonly trees: Grid<TreeSpot>; private readonly day = uniform(1); private readonly flash = new PointLight(0xbfd8ff, 0, 16, 1.8); private flashS = 0; private state = 0x51ce77; private clock = 0; private look = 0; private readonly ids: EntityId[] = []; private readonly wakes: Wake[] = Array.from({ length: 7 }, () => ({ id: 0 as EntityId, rain: 0, leaf: 0 }));
  private readonly pavement: Pavement | null;
  readonly ground = (x: number, z: number): number => this.height(x, z) + (this.pavement?.lift(x, z) ?? 0);
  private readonly height = (x: number, z: number): number => this.s.world.terrainHeight(x, z);
  /** Numbers for the picture only: the game itself must not notice how many leaves fell. */
  private readonly r = (): number => { let x = this.state; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.state = x | 0; return (x >>> 0) / 4294967296; };
  constructor(s: Services, trees: Grid<TreeSpot>, sections?: Float32Array) {
    this.pavement = sections ? new Pavement(sections) : null;
    this.s = s; this.trees = trees; this.root.name = 'world_impacts effects'; s.scene.add(this.root); this.sounds = new Sounds(s); this.leaves = new LeafFall(this.root, this.day);
    const stick = new CylinderGeometry(0.02, 0.045, 1.1, 5).toNonIndexed(), fork = new CylinderGeometry(0.01, 0.022, 0.55, 4).rotateZ(0.8).translate(0.2, 0.2, 0).toNonIndexed(); this.branches = new Bits(this.root, 'twigs', mergeGeometries([stick, fork]), matte(0.9), TWIGS, 0.22); stick.dispose(); fork.dispose();
    this.litterBits = [new Bits(this.root, 'cans', new CylinderGeometry(0.033, 0.033, 0.12, 9), matte(0.35, 0.7), BITS, 0.42), new Bits(this.root, 'cups', new CylinderGeometry(0.045, 0.032, 0.12, 9, 1, true), matte(0.8), BITS, 0.3), new Bits(this.root, 'bags', new IcosahedronGeometry(0.13, 1).scale(1, 0.72, 0.9), matte(0.55), BITS, 0.12), new Bits(this.root, 'paper', new PlaneGeometry(0.12, 0.17), matte(0.9), BITS, 0.18)];
    this.drops = new Cards(this.root, 'Drops', DROPS, 0.03, false, this.day); this.sparks = new Cards(this.root, 'Sparks', SPARKS, 0.02, true, this.day); this.puffs = new Cards(this.root, 'Puffs', PUFFS, 0, false, this.day);
    // One lamp that is always there, dark most of the time: a new light would make every shader anew.
    this.flash.position.set(0, -999, 0); this.flash.name = 'world_impacts flash'; s.scene.add(this.flash);
  }
  private spread(k: number): number { return (this.r() - 0.5) * 2 * k; }
  private get share(): number { return this.s.quality.current.tier === 'low' ? 0.5 : 1; }
  private near(x: number, z: number): boolean { const c = this.s.camera.position; return Math.hypot(x - c.x, z - c.z) < REACH; }

  /** Leaves let go on the outside of the crown, most of them low, where people see them come down. */
  leafFall(t: TreeSpot, count: number, k: number, dx: number, dz: number): void {
    if (!this.near(t.x, t.z)) return; const q = TREES[t.name], c = leafColour(t.name, t.seed) ?? [0.4, 0.3, 0.1], lift = t.y - this.height(t.x, t.z);
    for (let i = 0; i < count; i++) {
      const a = this.r() * TAU, h = this.r() ** 1.6 * 0.8, reach = q.reach * t.scale * Math.max(0.45, q.shape(h)) * (0.7 + this.r() * 0.38), x = t.x + Math.cos(a) * reach, z = t.z + Math.sin(a) * reach, y = t.y + (q.base + (q.height - q.base) * h) * t.scale, push = (0.6 + 2.6 * k) * this.r(), v = 0.8 + this.r() * 0.5;
      this.leaves.add(t.name, x, y, z, dx * push + Math.cos(a) * push * 0.7, 0.2 + this.r() * 1.2 * k, dz * push + Math.sin(a) * push * 0.7, [Math.min(1, c[0] * v), Math.min(1, c[1] * v), Math.min(1, c[2] * v)], t.y, lift, 0, this.r);
    }
  }
  twigs(t: TreeSpot, count: number, dx: number, dz: number): void {
    if (!this.near(t.x, t.z)) return; const q = TREES[t.name];
    for (let i = 0; i < count; i++) { const a = this.r() * TAU, d = q.reach * t.scale * (0.3 + this.r() * 0.5); this.branches.add(t.x + Math.cos(a) * d, t.y + (q.base + 0.3 + this.r() * 1.6) * t.scale, t.z + Math.sin(a) * d, dx * 1.4 + this.spread(1.2), this.r() * 1.2, dz * 1.4 + this.spread(1.2), 9 + this.r() * 5, 0.55 + this.r() * 0.6, [0.13, 0.1, 0.075], t.y, this.r()); }
  }
  scatter(chip: Chip, kind: PropKind, x: number, y: number, z: number, dx: number, dz: number, pace: number): void {
    if (!this.near(x, z)) return;
    const f = FRACTURES[chip], n = Math.round(f.count * this.share), floor = this.ground(x, z) + 0.01;
    const power = Math.min(1, pace / 16), reach = chip === 'wood' ? 0.27 : chip === 'clay' ? 0.19 : 0.12;
    for (let i = 0; i < n; i++) {
      const a = (i + this.r()) * TAU / n, speed = (1.1 + this.r() * 2.8) * (0.7 + power), push = power * (1 + this.r() * 5);
      const c = kind === 'cone' && i % 3 ? ORANGE : f.colours[i % f.colours.length]!;
      this.fragments.add(f, x, y + this.spread(0.075), z, Math.cos(a) * speed + dx * push,
        1.2 + this.r() * (2.4 + power * 2), Math.sin(a) * speed + dz * push, reach * (0.4 + this.r() * 0.7), c, floor, this.r());
    }
    if (chip === 'metal') for (let i = 0; i < n * 2; i++) {
      const v = this.r() * 4 + 1;
      this.sparks.motes.add(x, y, z, dx * v + this.spread(3), 0.5 + this.r() * 3, dz * v + this.spread(3),
        0.25 + this.r() * 0.45, 0.015, -0.012, 3 + power * 4, i % 3 ? HOT : WHITE_HOT, floor, this.r());
    }
  }
  /** A street lamp bursts: BULB sparks, a flash and a little smoke. */
  bulb(x: number, y: number, z: number, dx: number, dz: number): void {
    if (!this.near(x, z)) return; const g = this.height(x, z) + 0.03; for (let i = 0; i < BULB; i++) { const a = this.r() * TAU, v = 2 + this.r() * 6; this.sparks.motes.add(x, y, z, Math.cos(a) * v + dx * 2, 0.5 + this.r() * 4.5, Math.sin(a) * v + dz * 2, 0.7 + this.r() * 0.9, 0.018, -0.01, 3 + this.r() * 4, i % 3 ? WHITE_HOT : HOT, g, this.r()); }
    for (let i = 0; i < 4; i++) this.puffs.motes.add(x + this.spread(0.15), y, z + this.spread(0.15), this.spread(0.4), 0.3 + this.r() * 0.5, this.spread(0.4), 1.2 + this.r(), 0.15, 0.7, 0.28, SMOKE, g, this.r()); this.flash.position.set(x, y - 0.2, z); this.flash.updateMatrixWorld(); this.flashS = 0.55;
  }
  /** What was in a bin. */
  litter(x: number, y: number, z: number, dx: number, dz: number, pace: number, count: number): void {
    if (!this.near(x, z)) return; const v = Math.min(12, pace);
    for (let i = 0; i < count; i++) {
      const n = i % 4, c = n === 0 ? CANS[Math.floor(this.r() * CANS.length)]! : n === 1 ? CUP : n === 2 ? BAG : PAPER; this.litterBits[n]!.add(x + this.spread(0.15), y + 0.4 + this.r() * 0.5, z + this.spread(0.15), dx * v * (0.3 + this.r() * 0.6) + this.spread(1.8), 1.5 + this.r() * 2.5 + v * 0.12, dz * v * (0.3 + this.r() * 0.6) + this.spread(1.8), 18 + this.r() * 8, 1 + this.r() * 0.35, c, y + 0.03, this.r()); }
  }
  /** Dust along a pole that has come down. */
  dust(x: number, y: number, z: number, dx: number, dz: number, length: number, k: number): void { if (!this.near(x, z)) return; const n = Math.round((6 + 12 * k) * this.share); for (let i = 0; i < n; i++) { const f = 0.3 + 0.7 * this.r(), side = this.spread(1.6); this.puffs.motes.add(x + dx * length * f, y + 0.12, z + dz * length * f, -dz * side, 0.4 + this.r() * 0.6, dx * side, 0.7 + this.r() * 0.7, 0.2, 0.8, 0.3 * k + 0.08, this.s.environment.wetness > 0.4 ? MIST : GRIT, y, this.r()); } }

  gush(x: number, y: number, z: number): void { let g = this.gushes.find((q) => !q.on); if (!g) { g = this.gushes.reduce((a, b) => (b.t > a.t ? b : a)); this.dry(g); } g.on = true; g.x = x; g.y = y; g.z = z; g.t = 0; g.owed = 0; g.voice = this.sounds.water(x, y, z); }
  private dry(g: Gush): void { g.on = false; g.voice?.stop(); g.voice = null; }
  stopWater(x: number, z: number): void { for (const g of this.gushes) if (g.on && g.x === x && g.z === z) this.dry(g); }
  /** Pressure 0..1 of a jet: it shoots up at once, and falls in the last second and a half. */
  static pressure(t: number): number { return Math.min(1, t / 0.25) * Math.min(1, Math.max(0, (GUSH_S - t) / 1.5)); }
  private water(dt: number): void {
    for (const g of this.gushes) {
      if (!g.on) continue; g.t += dt; if (g.t >= GUSH_S) { this.dry(g); continue; } const k = Fx.pressure(g.t), up = Math.sqrt(2 * G * GUSH_M * Math.max(0.03, k)); g.voice ??= this.sounds.water(g.x, g.y, g.z, true); g.voice?.level(k); if (!this.near(g.x, g.z)) { g.owed = 0; continue; }
      for (g.owed += dt * GUSH_RATE * this.share; g.owed >= 1; g.owed--) {
        const a = this.r() * TAU, q = this.r() * 0.75, v = up * (0.86 + this.r() * 0.14); this.drops.motes.add(g.x + this.spread(0.05), g.y + 0.12, g.z + this.spread(0.05), Math.cos(a) * q, v, Math.sin(a) * q, 2.3, 0.014 + this.r() * 0.022, 0.03, 0.75, WATER, this.height(g.x, g.z), this.r());
        if (this.r() < 0.1) this.puffs.motes.add(g.x + this.spread(0.3), g.y + 1 + this.r() * GUSH_M * 0.85 * k, g.z + this.spread(0.3), this.spread(0.5) + 0.3, this.r() * 0.6, this.spread(0.5), 0.9 + this.r() * 0.6, 0.3, 0.75, 0.2, MIST, g.y, this.r()); if (this.r() < 0.07) this.puffs.motes.add(g.x + this.spread(1.5), g.y + 0.1, g.z + this.spread(1.5), this.spread(0.8), 0.5, this.spread(0.8), 0.5, 0.12, 0.45, 0.3, WATER, g.y, this.r());
      }
    }
  }

  // ---- what tyres throw up

  /** 0..1, how thickly leaves lie here, and the tree most of them came from. */
  private under: TreeSpot | null = null; private cover = 0; private cx = 0; private cz = 0; private closest = 0;
  private readonly count = (t: TreeSpot): void => { if (t.name === 'pine') return; const d = Math.hypot(t.x - this.cx, t.z - this.cz); this.cover += Math.max(0, 1 - d / (5.2 * t.scale)) * 0.9; if (d < this.closest) { this.closest = d; this.under = t; } };
  litterAt(x: number, z: number): number { this.under = null; this.cover = 0; this.cx = x; this.cz = z; this.closest = 7; this.trees.around(x, z, 7, this.count); return Math.min(1, this.cover); }
  private wake(q: Wake, v: Readonly<EntityState>, dt: number): void {
    const speed = Math.hypot(v.velocity.x, v.velocity.z), { wetness, rain } = this.s.environment; if (speed < 6 || !Object.hasOwn(ARCHETYPES, v.archetype) || !this.near(v.position.x, v.position.z)) { q.rain = q.leaf = 0; return; }
    const [l, w] = ARCHETYPES[v.archetype as ArchetypeKey].size, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), k = Math.min(1, (speed - 6) / 14), y = v.position.y, ux = v.velocity.x, uz = v.velocity.z, wet = Math.max(rain, (wetness - 0.3) / 0.7), two = w < 1;
    if (wet > 0.1) for (q.rain += dt * (40 + 120 * k) * wet * this.share * (two ? 0.5 : 1); q.rain >= 1; q.rain--) {
      const e = two ? 0 : this.r() < 0.5 ? 1 : -1, x = v.position.x - fx * l * 0.36 - fz * e * w * 0.42, z = v.position.z - fz * l * 0.36 + fx * e * w * 0.42, out = e * (0.6 + this.r() * 1.6 * k);
      this.drops.motes.add(x + this.spread(0.12), y + 0.1, z + this.spread(0.12), ux * 0.35 - fz * out + this.spread(0.6), 1.2 + this.r() * (1.4 + 2.4 * k), uz * 0.35 + fx * out + this.spread(0.6), 0.75, 0.016, 0.02, 0.5, WATER, y, this.r());
      if (this.r() < 0.55) this.puffs.motes.add(x, y + 0.2, z, ux * 0.42 - fz * out * 0.6, 0.6 + this.r() * 0.9 * k, uz * 0.42 + fx * out * 0.6, 0.55 + this.r() * 0.5, 0.22, 0.7 + 0.9 * k, (0.12 + 0.2 * k) * wet, MIST, y, this.r());
    }
    const cover = this.litterAt(v.position.x, v.position.z), from = this.under as TreeSpot | null; if (cover < 0.08 || !from) { q.leaf = 0; return; } const c = leafColour(from.name, from.seed)!, ground = this.height(v.position.x, v.position.z), lift = Math.max(0, y - ground);
    // Two whirls turn behind a body that moves fast, one on each side. Wet leaves stick to the road.
    for (q.leaf += dt * 150 * k * cover * this.share * (wetness > 0.4 ? 0.25 : 1) + dt * 3 * cover; q.leaf >= 1; q.leaf--) {
      const e = this.r() < 0.5 ? 1 : -1, x = v.position.x - fx * l * 0.55 - fz * e * w * (0.2 + this.r() * 0.5), z = v.position.z - fz * l * 0.55 + fx * e * w * (0.2 + this.r() * 0.5), out = e * (1 + this.r() * 1.8), b = 0.75 + this.r() * 0.5;
      this.leaves.add(from.name, x, y + 0.08, z, ux * 0.45 - fz * out, 1.3 + this.r() * (1.2 + 2.2 * k), uz * 0.45 + fx * out, [Math.min(1, c[0] * b), Math.min(1, c[1] * b), Math.min(1, c[2] * b)], ground, lift, -e * (4 + this.r() * 4), this.r);
    }
  }
  private wakesOf(dt: number): void {
    const { entities } = this.s, me = entities.get(entities.playerId); if (!me) return; if ((this.look -= dt) <= 0) { this.look = 0.4; entities.query(me.position.x, me.position.z, 45, VEHICLES, this.ids); }
    let n = 0; const mine = me.vehicle === null ? null : entities.get(me.vehicle); if (mine) this.wake(this.slot(n++, mine.id), mine, dt); for (let i = 0; i < this.ids.length && n < this.wakes.length; i++) { const v = entities.get(this.ids[i]!); if (v && v.id !== me.vehicle) this.wake(this.slot(n++, v.id), v, dt); }
  }
  private slot(i: number, id: EntityId): Wake { const q = this.wakes[i]!; if (q.id !== id) { q.id = id; q.rain = q.leaf = 0; } return q; }

  frame(frameDt: number): void {
    const dt = Math.min(0.1, frameDt); this.clock += dt; this.day.value = 1 - 0.84 * this.s.environment.night; const t = this.clock, gust = 0.35 + 0.35 * Math.sin(t * 0.5) + 0.2 * Math.sin(t * 1.3);
    this.wakesOf(dt); this.water(dt); this.leaves.step(dt, 0.9 * gust, 0.45 * gust, this.height); this.branches.step(dt, this.height); for (const b of this.litterBits) b.step(dt, this.ground); this.drops.motes.step(dt, 0.12, G, 0); this.sparks.motes.step(dt, 0.6, G, 0.38); this.puffs.motes.step(dt, 1.8, -0.2, -1);
    this.flashS = Math.max(0, this.flashS - dt); this.flash.intensity = this.flashS > 0 ? 90 * (this.flashS / 0.55) * (Math.sin(t * 90) > -0.2 ? 1 : 0.15) : 0;
    this.fragments.frame(dt, this.ground); this.leaves.draw(); this.branches.draw(); for (const b of this.litterBits) b.draw(); this.drops.draw(); this.sparks.draw(); this.puffs.draw(); this.sounds.frame();
  }
  reset(): void { for (const g of this.gushes) this.dry(g); this.leaves.clear(); this.branches.clear(); for (const b of this.litterBits) b.clear(); this.fragments.clear(); this.drops.clear(); this.sparks.clear(); this.puffs.clear(); this.flash.intensity = this.flashS = 0; this.look = 0; this.ids.length = 0; }
  dispose(): void { this.reset(); this.sounds.dispose(); this.root.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; m.geometry.dispose(); (m.material as MeshStandardNodeMaterial).dispose(); if (m instanceof InstancedMesh) m.dispose(); }); this.root.removeFromParent(); this.flash.removeFromParent(); this.flash.dispose(); }
}
