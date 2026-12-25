/** Meshes that hold a whole chunk but only draw the squares of it that can be seen. Leaving a square out costs no extra draw: the squares in view are copied one after the other into the index. */
import { Box3, BufferAttribute, Frustum, InstancedBufferAttribute, Matrix4 } from 'three/webgpu';
import type { InstancedBufferGeometry, Mesh, PerspectiveCamera } from 'three/webgpu';
import type { Block } from './merge.ts';

/** What the player's camera needs this frame. */
export interface Sight { frustum: Frustum; x: number; z: number; /** reach of each distance step, metres */ steps: readonly number[] }
export const sightOf = (camera: PerspectiveCamera, steps: readonly number[], into: Sight | null): Sight => {
  camera.updateMatrixWorld(); const s = into ?? { frustum: new Frustum(), x: 0, z: 0, steps }; s.frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth); s.x = camera.position.x; s.z = camera.position.z; s.steps = steps; return s;
};
const view = new Matrix4(), box = new Box3();
/** Squares are kept in the index a little before they come into view, so that a turning camera does not rewrite it every frame. */
const SPARE = 6, SPARE_BY_DISTANCE = 0.16, SPARE_REACH = 6;

abstract class Squares {
  readonly mesh: Mesh; protected readonly blocks: readonly Block[]; /** where each block lies in the buffer, -1 when it is not there */ private readonly slot: Int32Array; private readonly origin: readonly [number, number, number]; private readonly skip: ((id: string) => boolean) | null; /** numbers in use, gaps included */ private used = 0; private readonly room: number;
  /** The renderer looks at meshes marked static only now and then. After a change the mark is lifted for a few frames, so that the new numbers are sent before they are drawn. */ private thaw = 0; private fixed = false;
  protected constructor(mesh: Mesh, blocks: readonly Block[], origin: readonly [number, number, number], skip: ((id: string) => boolean) | null) { this.mesh = mesh; this.blocks = blocks; this.origin = origin; this.skip = skip; this.slot = new Int32Array(blocks.length).fill(-1); this.room = blocks.reduce((n, b) => n + b.count, 0); mesh.frustumCulled = false; mesh.visible = false; }
  /** Copies the numbers of one square to a place in the buffer. */ protected abstract copy(b: Block, to: number): void;
  /** Overwrites a stretch with something that leaves no pixel. */ protected abstract erase(from: number, count: number): void;
  /** Notes a changed stretch for the GPU. */ protected abstract send(from: number, count: number): void;
  /** Tells the renderer how much of the buffer is in use. */ protected abstract length(n: number): void;
  private hidden(b: Block): boolean { return this.skip !== null && b.id !== undefined && this.skip(b.id); }
  private sees(b: Block, s: Sight, spare: boolean): boolean {
    if (this.hidden(b)) return false; const [x0, y0, z0, x1, y1, z1] = b.box, [ox, oy, oz] = this.origin, d = Math.hypot(Math.max(x0 + ox - s.x, 0, s.x - x1 - ox), Math.max(z0 + oz - s.z, 0, s.z - z1 - oz));
    if (d > s.steps[b.tier] + (spare ? SPARE_REACH : 0)) return false; const m = spare ? SPARE + d * SPARE_BY_DISTANCE : 1;
    box.min.set(x0 + ox - m, y0 + oy - m, z0 + oz - m); box.max.set(x1 + ox + m, y1 + oy + m, z1 + oz + m); return s.frustum.intersectsBox(box);
  }
  private changed(): void { this.mesh.visible = this.used > 0; this.length(this.used); this.fixed ||= this.mesh.static; this.mesh.static = false; this.thaw = 3; }
  /** Puts the mesh into the scene with nothing to draw, so that its buffers and pictures reach the GPU before it is needed. */
  warm(): void { this.erase(0, 3); this.length(3); this.mesh.visible = true; }
  /** Ends warm(): nothing is drawn until a square comes into view. */
  ready(): void { this.mesh.visible = false; }
  /** Adds squares that have come into view behind those already there. With tidy set it also closes the gaps once they are worth it. */
  update(s: Sight, tidy: boolean): void {
    if (this.thaw && !--this.thaw) this.mesh.static ||= this.fixed; const { blocks, slot } = this; let missing = false, touched = false;
    for (let i = 0; i < blocks.length; i++) { const b = blocks[i]; if (slot[i] < 0) missing ||= this.sees(b, s, false); else if (this.hidden(b)) { this.erase(slot[i], b.count); this.send(slot[i], b.count); slot[i] = -1; touched = true; } }
    if (missing) {
      const from = this.used; for (let i = 0; i < blocks.length; i++) { const b = blocks[i]; if (slot[i] >= 0 || !this.sees(b, s, true)) continue; if (this.used + b.count > this.room) { this.refresh(s); return; } this.copy(b, slot[i] = this.used); this.used += b.count; }
      this.send(from, this.used - from); touched = true;
    }
    if (touched) { this.changed(); return; }
    if (!tidy || !this.used) return; let need = 0; for (let i = 0; i < blocks.length; i++) if (slot[i] >= 0 && this.sees(blocks[i], s, true)) need += blocks[i].count;
    if (!need || this.used - need > Math.max(6000, this.used * 0.3)) this.refresh(s);
  }
  /** Writes everything that is in view anew, without gaps. */
  private refresh(s: Sight): void { let n = 0; this.blocks.forEach((b, i) => { if (this.sees(b, s, true)) { this.copy(b, this.slot[i] = n); n += b.count; } else this.slot[i] = -1; }); this.used = n; this.send(0, n); this.changed(); }
}
// The buffers keep the usual kind of use: three.js sends those marked as dynamic to the GPU whole, in every frame, changed or not.
/** Triangles; a block counts corners. */
export class Packed extends Squares {
  private readonly source: Uint16Array | Uint32Array; private readonly index: BufferAttribute;
  constructor(mesh: Mesh, source: Uint16Array | Uint32Array, blocks: readonly Block[], origin: readonly [number, number, number], /** leaves out blocks by name */ skip: ((id: string) => boolean) | null = null) { super(mesh, blocks, origin, skip); this.source = source; this.index = new BufferAttribute(source.slice(), 1); mesh.geometry.setIndex(this.index); mesh.geometry.setDrawRange(0, 0); }
  protected override copy(b: Block, to: number): void { this.index.array.set(this.source.subarray(b.start, b.start + b.count), to); }
  protected override erase(from: number, count: number): void { this.index.array.fill(0, from, from + count); }
  /** Buffers are written in steps of four bytes, which are two short numbers. */
  protected override send(from: number, count: number): void { if (!count) return; const a = from & ~1, z = Math.min(this.index.array.length, (from + count + 1) & ~1); this.index.addUpdateRange(a, z - a); this.index.needsUpdate = true; }
  protected override length(n: number): void { this.mesh.geometry.setDrawRange(0, n); }
}
/** Instances with one place of four numbers each; a block counts instances. */
export class PackedPlaces extends Squares {
  private readonly source: Float32Array; private readonly place: InstancedBufferAttribute; private readonly geometry: InstancedBufferGeometry;
  constructor(mesh: Mesh, geometry: InstancedBufferGeometry, source: Float32Array, blocks: readonly Block[], origin: readonly [number, number, number]) { super(mesh, blocks, origin, null); this.source = source; this.geometry = geometry; this.place = new InstancedBufferAttribute(source.slice(), 4); geometry.setAttribute('aPlace', this.place); geometry.instanceCount = 0; }
  protected override copy(b: Block, to: number): void { this.place.array.set(this.source.subarray(b.start * 4, (b.start + b.count) * 4), to * 4); }
  protected override erase(from: number, count: number): void { this.place.array.fill(0, from * 4, (from + count) * 4); }
  protected override send(from: number, count: number): void { if (!count) return; this.place.addUpdateRange(from * 4, count * 4); this.place.needsUpdate = true; }
  protected override length(n: number): void { this.geometry.instanceCount = Math.min(n, this.source.length / 4); }
}
