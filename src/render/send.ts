/**
 * Brings the corners of new models to the graphics card a few megabytes per frame. three.js sends all of them at the moment something is first
 * drawn, and a street or a landmark has up to 17 MB. What has been sent here is found by three.js when it draws and is not sent again.
 */
import type { BufferGeometry } from 'three/webgpu';

interface Stored { version?: number }
/** The parts inside the renderer of three.js that this file uses. */
export interface Buffers { _attributes: { get(a: object): Stored; has(a: object): boolean; update(a: object, type: number): void; delete(a: object): unknown }; _geometries: { has(g: BufferGeometry): boolean } }
/** AttributeType of three.js. */
const VERTEX = 1, INDEX = 2;
/** Bytes of one frame, together for streets and landmarks. One buffer is always sent, however large it is. */
export const SEND_BYTES = 4 << 20;
/** The same while nobody sees the picture. */
export const SEND_HIDDEN = 24 << 20;
let left = SEND_BYTES;
/** covered: a loading screen lies over the picture, set by src/app/main.ts. hidden: nobody can see it, so a frame may take longer. */
export const pace = { covered: false, hidden: false };
/** Call once per drawn frame. hidden: the picture is behind a curtain. */
export const renewSending = (hidden = false): void => { pace.hidden = hidden; left = hidden ? SEND_HIDDEN : SEND_BYTES; };
/** Notes something else that went to the graphics card in this frame, such as a picture. */
export const countSending = (bytes: number): void => { left -= bytes; };

export class Sending {
  private readonly list: { geometry: BufferGeometry; buffer: object; type: number; bytes: number }[] = []; private next = 0; private readonly lead: number;
  /** first: what goes before everything else, such as the ground and the walls of a street. */
  constructor(geometries: Iterable<BufferGeometry>, first: Iterable<BufferGeometry> = []) {
    const seen = new Set<object>(); this.add(first, seen); this.lead = this.list.length; this.add(geometries, seen);
  }
  private add(geometries: Iterable<BufferGeometry>, seen: Set<object>): void {
    for (const geometry of geometries) for (const [a, type] of [...Object.values(geometry.attributes).map((q) => [q, VERTEX] as const), [geometry.index, INDEX] as const]) {
      if (!a) continue; const buffer = (a as { isInterleavedBufferAttribute?: boolean; data?: object }).isInterleavedBufferAttribute ? (a as unknown as { data: object }).data : a; if (seen.has(buffer)) continue; seen.add(buffer); this.list.push({ geometry, buffer, type, bytes: (buffer as { array: ArrayBufferView }).array.byteLength });
    }
  }
  get done(): boolean { return this.next === this.list.length; }
  /** The part that goes first is on the graphics card. */
  get led(): boolean { return this.next >= this.lead; }
  /** Sends as much as this frame still allows, or everything. True when all of it is there. */
  step(renderer: Buffers, everything = false): boolean {
    while (!this.done && (everything || left > 0)) { const q = this.list[this.next++]!; if (renderer._attributes.has(q.buffer) && renderer._attributes.get(q.buffer).version !== undefined) continue; renderer._attributes.update(q.buffer, q.type); left -= q.bytes; } return this.done;
  }
  /** For models that go before they were drawn: three.js only clears away what it has drawn. */
  drop(renderer: Buffers): void { for (const q of this.list.slice(0, this.next)) if (!renderer._geometries.has(q.geometry) && renderer._attributes.has(q.buffer)) renderer._attributes.delete(q.buffer); this.next = this.list.length; }
}

/** What a street needs before anything else of it may be seen: ground, walls and roofs, by material. Signs, panes, leaves and the like hang in the air without them. */
export const isCore = (material: string): boolean => !HANGING.has(material);
const HANGING = new Set(['sign', 'pane', 'glass', 'glassClear', 'cover', 'foliage']);
/** Tells when the shaders of something are there, see Rehearsal in compile.ts. */
export interface Gate { ready(): boolean; end(): void }
export interface Piece { /** puts it into the scene with nothing to draw, so that its shaders are asked for */ warm(): void; /** hides it until there is something to draw */ ready(): void }
export interface Arriving<P extends Piece> { /** ground and walls */ core: readonly P[]; /** windows, signs and other details, which hang in the air without the walls */ fine: readonly P[]; corners: Sending; /** the picture with the signs */ sheet: { readonly done: boolean; step(): void }; /** colliders and the like, one after the other */ work: (() => void)[] }
/** Frames after which a street is shown without windows and signs whose shaders are still missing. Without ground and walls it is never shown. */
export const PATIENT = 900;
/**
 * A new street on its way into the picture. Shaders for a sign are ready long before those for a wall, so nothing of a street is seen until its
 * ground and walls can be drawn, and all of it appears in the same frame. Whatever stood there before stays until then.
 */
export class Arrival<P extends Piece> {
  /** walls: ground and walls are to be seen, the rest is still missing. */ state: 'sending' | 'rehearsing' | 'walls' | 'whole' = 'sending';
  private readonly parts: Arriving<P>; private readonly rehearse: (pieces: readonly P[], first: boolean) => Gate; private core: Gate | null = null; private fine: Gate | null = null; private frames = 0; private seen: readonly P[] = [];
  constructor(parts: Arriving<P>, rehearse: (pieces: readonly P[], first: boolean) => Gate) { this.parts = parts; this.rehearse = rehearse; }
  /** Does one piece of work. False when there is nothing more to do in this frame. */
  step(renderer: Buffers): boolean {
    if (this.state !== 'sending') return false; const { core, fine, corners, sheet, work } = this.parts;
    if (!corners.led) { corners.step(renderer); return corners.led; }
    // Handing a strip over takes no time, so the clock alone let 49 MB of signs go in one frame after a jump.
    if (!sheet.done) { sheet.step(); return left > 0; }
    if (!corners.done) return corners.step(renderer);
    if (work.length) { work.shift()!(); return true; }
    for (const p of [...core, ...fine]) p.warm(); this.core = this.rehearse(core, true); this.fine = this.rehearse(fine, false); this.state = 'rehearsing'; return false;
  }
  /** Call once per frame after step() has finished. may: false while something else has to be there first. True when more of it can be seen than before. */
  look(may = true): boolean {
    if (!may || this.state === 'sending' || this.state === 'whole') return false; this.frames++; const { core, fine } = this.parts, all = this.fine!.ready();
    if (this.state === 'rehearsing') { if (!this.core!.ready() || !all && this.frames <= PATIENT) return false; this.core!.end(); for (const p of [...core, ...fine]) p.ready(); if (!all) { this.state = 'walls'; this.seen = core; return true; } }
    else if (!all) return false;
    this.fine!.end(); this.state = 'whole'; this.seen = [...core, ...fine]; return true;
  }
  /** What may be drawn. Every street is asked in every frame, so the list is made only when it changes. */
  get shown(): readonly P[] { return this.seen; }
  /** For a street that goes before it was complete. */
  drop(renderer: Buffers | null): void { if (this.state === 'whole') return; this.core?.end(); this.fine?.end(); if (renderer) this.parts.corners.drop(renderer); }
}
