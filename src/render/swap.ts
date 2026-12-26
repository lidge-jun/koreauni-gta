import type { Object3D, Quaternion, Scene, Vector3 } from 'three/webgpu';
import type { Rehearsal } from './compile.ts';

/** Corners on their way to the graphics card, see send.ts. step() is true when all of them are there. */
export interface Send { step(everything?: boolean): boolean; drop(): void }

/** One model of a building: the near one, the far one or its rooms. All of them stand at the same place. */
interface Model {
  root: Object3D; /** where it stood when it was found */ at: Vector3; turn: Quaternion; /** with the root itself first */ parts: Object3D[]; /** what could be seen of it in the frame before */ was: boolean[];
  state: 'new' | 'sending' | 'rehearsing' | 'ready'; send: Send | null; play: Rehearsal | null; /** frame in which it began to be got ready */ since: number; /** meshes that three.js may leave out when they are off the screen */ culled: Object3D[];
}
/** Frames after which a model is shown in any case. A building with a gap is better than one that never gets its details. */
export const LONGEST_REHEARSAL = 900;
const place = (o: Object3D): string => [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w].join();
/**
 * A building shows its near model as soon as the file has arrived, and hides the far one in the same moment. The shaders of the near one are not
 * ready then, and the building would be gone for a while. Here a new model is got ready behind the one that stands there, which stays in view
 * until then. Only what is drawn changes: after() gives the owner of the models everything back as it was.
 */
export class Swaps {
  private readonly places = new Map<string, Model[]>(); private readonly known = new WeakMap<Object3D, string | null>(); private readonly undo: [Object3D, boolean][] = []; private frame = 0; private readonly rehearse: (meshes: readonly Object3D[]) => Rehearsal; private readonly send: ((meshes: readonly Object3D[]) => Send) | null;
  constructor(rehearse: (meshes: readonly Object3D[]) => Rehearsal, send: ((meshes: readonly Object3D[]) => Send) | null = null) { this.rehearse = rehearse; this.send = send; }
  /** models being got ready */ get busy(): number { let n = 0; for (const l of this.places.values()) for (const m of l) if (m.state === 'rehearsing' || m.state === 'sending') n++; return n; }
  /** Call before the scene is drawn. open: whether anyone can see the picture. Behind the curtain nothing has to be hidden. */
  before(scene: Pick<Scene, 'children'>, open: boolean): void {
    this.frame++;
    for (const o of scene.children) {
      if ((o as { isLight?: boolean }).isLight || o.children.length === 0 || this.known.has(o)) continue;
      // Everything that moves or stands in the middle of the world is no building.
      const at = o.position.lengthSq() > 0 ? place(o) : null; this.known.set(o, at); if (at === null) continue;
      const parts: Object3D[] = []; o.traverse((c) => { parts.push(c); }); const m: Model = { root: o, at: o.position.clone(), turn: o.quaternion.clone(), parts, was: parts.map(() => false), state: 'new', send: null, play: null, since: 0, culled: [] }, l = this.places.get(at); if (l) l.push(m); else this.places.set(at, [m]);
    }
    for (const [at, models] of this.places) {
      for (let i = models.length - 1; i >= 0; i--) { const m = models[i]!, gone = m.root.parent === null; if (!gone && m.at.equals(m.root.position) && m.turn.equals(m.root.quaternion)) continue; this.stop(m); models.splice(i, 1); /* three.js keeps what it made for a mesh as long as its material lives */ if (gone) for (const o of m.parts) (o as { dispose?(): void }).dispose?.(); if (gone) this.known.delete(m.root); else this.known.set(m.root, null); }
      if (models.length === 0) this.places.delete(at); else this.arrange(models, open);
    }
  }
  private arrange(models: readonly Model[], open: boolean): void {
    const seen = models.some((m) => m.was[0]), late = (m: Model): boolean => !open || this.frame - m.since > LONGEST_REHEARSAL, done = (m: Model): boolean => late(m) || m.state === 'rehearsing' && m.play!.ready(), busy = (m: Model): boolean => m.state === 'rehearsing' || m.state === 'sending';
    // The corners go first, a few megabytes per frame. Until they are there nothing of the model is drawn.
    for (const m of models) if (m.state === 'sending' && !late(m) && m.send!.step()) this.start(m);
    for (const m of models) if (m.state === 'new') { if (open && seen) this.begin(m); else if (m.root.visible) /* nothing stands there yet, or nobody is looking */ m.state = 'ready'; }
    // Rooms and the windows in front of them belong together, so everything the owner wants to show appears in the same frame.
    const wait = models.some((m) => busy(m) && m.root.visible && !done(m));
    for (const m of models) if (busy(m) && (!m.root.visible || !wait) && done(m)) this.stop(m);
    for (const m of models) {
      if (m.state === 'rehearsing') { this.show(m.root); continue; } if (m.state === 'sending') { this.hide(m.root); continue; }
      if (wait && m.was[0]) m.parts.forEach((o, i) => { if (m.was[i]) this.show(o); });
      m.was[0] = m.root.visible; if (m.root.visible) for (let i = 1; i < m.parts.length; i++) m.was[i] = m.parts[i]!.visible;
    }
  }
  private begin(m: Model): void { m.since = this.frame; if (!this.send) { this.start(m); return; } m.send = this.send(m.parts.filter((o) => (o as { isMesh?: boolean }).isMesh)); if (m.send.step()) this.start(m); else m.state = 'sending'; }
  private start(m: Model): void { const meshes = m.parts.filter((o) => (o as { isMesh?: boolean }).isMesh); m.culled = meshes.filter((o) => o.frustumCulled); for (const o of m.culled) o.frustumCulled = false; m.play = this.rehearse(meshes); m.state = 'rehearsing'; }
  private stop(m: Model): void { if (m.state === 'sending') { if (m.root.parent === null) m.send!.drop(); m.state = 'ready'; return; } if (m.state !== 'rehearsing') return; m.play!.end(); m.play = null; for (const o of m.culled) o.frustumCulled = true; m.culled = []; m.state = 'ready'; }
  private show(o: Object3D): void { if (o.visible) return; this.undo.push([o, false]); o.visible = true; }
  private hide(o: Object3D): void { if (!o.visible) return; this.undo.push([o, true]); o.visible = false; }
  /** Call after the scene is drawn. */
  after(): void { for (const [o, v] of this.undo) o.visible = v; this.undo.length = 0; }
}
