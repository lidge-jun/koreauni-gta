import { NodeMaterialObserver } from 'three/webgpu';

/** Frame counter for materials that skip needless work. module.ts advances it once per frame. */
const frame = { now: 0, dirty: 4, soon: -1 };
export const nextFrame = (): void => { frame.now++; };
/** Call when a texture that materials read is replaced or resized: everything is then checked again for a few frames. */
export const refreshAll = (): void => { frame.dirty = frame.now + 4; };
/** Frames over which refreshSoon() spreads its work. */
export const SPREAD = 12;
/** Call when a texture is replaced whose old picture is still there and may be seen for a few more frames: each mesh is checked again in one of the next SPREAD frames. */
export const refreshSoon = (): void => { frame.soon = frame.now; };
/** Longest time a mesh goes without a full check, in frames. */
const PERIOD = 16;
/** Same numbers as RenderObjectRefreshType in three.js. */
const Refresh = { None: 0, Shared: 1, Full: 2 } as const; type Refresh = (typeof Refresh)[keyof typeof Refresh];
interface Drawn { id: number; object: { static: boolean }; _geometries?: { attributes: { disposeVersion: number; has(a: object): boolean } }; getVertexBuffers?(): object[]; getIndex?(): object | null }

/** Whether a mesh that never moves needs its own values written again. last: frame of its last full check, or undefined. Pure, for tests. */
export const due = (now: number, dirty: number, last: number | undefined, id: number, soon = -1): boolean => last === undefined || last === now || now <= dirty || last < dirty || last <= soon && now - soon > id % SPREAD || now - last >= PERIOD + (id % 8);

/** Whether a buffer of this mesh itself has been taken off the graphics card, as three.js asks in NodeMaterialObserver. */
export const lost = (o: Drawn): boolean => { const a = o._geometries?.attributes, index = o.getIndex?.() ?? null; return a !== undefined && ((o.getVertexBuffers?.() ?? []).some((b) => !a.has(b)) || index !== null && !a.has(index)); };

/**
 * three.js writes every value of every node material again for each draw. For meshes marked static only the shared values
 * (camera, lights, weather, motion of the camera) change, and those are written once per render for all of them together.
 */
export class StillObserver extends NodeMaterialObserver {
  private readonly seen = new WeakMap<object, { at: number; buffers: number }>(); private render = -1;
  needsRefresh(o: Drawn, f: { renderId: number }): Refresh {
    const base = NodeMaterialObserver.prototype as unknown as { needsRefresh(o: Drawn, f: { renderId: number }): Refresh }; if (!o.object.static) return base.needsRefresh.call(this, o, f);
    const buffers = o._geometries?.attributes.disposeVersion ?? 0, s = this.seen.get(o), first = this.render !== f.renderId; this.render = f.renderId;
    // Behind a moving car something is cleared away all the time. That alone made every mesh in the picture write all of its values again.
    if (s && s.buffers !== buffers && !lost(o)) s.buffers = buffers;
    if (!s || s.buffers !== buffers || due(frame.now, frame.dirty, s.at, o.id, frame.soon)) { if (s) { s.at = frame.now; s.buffers = buffers; } else this.seen.set(o, { at: frame.now, buffers }); return Refresh.Full; }
    return first ? Refresh.Shared : Refresh.None;
  }
}
