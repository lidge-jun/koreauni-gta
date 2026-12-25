import { AnimationMixer, Group, Mesh } from 'three/webgpu';
import type { AnimationAction, AnimationClip, Material, MeshStandardMaterial, Object3D, Scene, Vector3 } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Visual } from './agents.ts';
import { furMaterial } from './fur.ts';
import type { Frustum } from './lod.ts';

interface LoadedLevel { readonly scene: Object3D; readonly animations: readonly AnimationClip[] }
interface InstanceLevel { readonly root: Object3D; readonly mixer: AnimationMixer; readonly actions: Map<string, AnimationAction>; current: string; /** where a rider sits, on the back and moving with it */ readonly seat: Object3D | null }
interface CreatureEntry { readonly key: string; readonly holder: Group; levels: InstanceLevel[] | null; shown: number; shadowOn: boolean }

/** Materials of the files that are a coat of hair. */
const FUR = /^(skin|fur)/;
const LOD0_M = 22, LOD1_M = 55, MAX_M = 350;

/** Renders skinned animated creatures (such as the Korea University tiger) with 3-stage LOD and AnimationMixer clips. */
export class Creatures {
  readonly root = new Group();
  private readonly templates = new Map<string, LoadedLevel[]>();
  private readonly entries = new Map<Visual, CreatureEntry>(); private readonly coats: Material[] = [];

  constructor(scene: Scene) { this.root.name = 'creatures'; scene.add(this.root); }

  has(key: string): boolean { return this.templates.has(key); }
  add(key: string, files: readonly GLTF[]): void {
    // One material for each of the file, shared by all levels and all animals.
    const coats = new Map<Material, Material>(), dress = (m: Material): Material => { if (!FUR.test(m.name)) return m; let c = coats.get(m); if (!c) coats.set(m, c = furMaterial(m as MeshStandardMaterial)); return c; };
    for (const f of files) f.scene.traverse((o) => { if (o instanceof Mesh) o.material = Array.isArray(o.material) ? o.material.map(dress) : dress(o.material as Material); });
    this.templates.set(key, files.map((f) => ({ scene: f.scene, animations: f.animations }))); this.coats.push(...coats.values());
  }

  enter(v: Visual): void {
    if (this.entries.has(v)) return;
    const holder = new Group(); holder.name = `creature ${v.key}`; holder.rotation.order = 'YXZ'; holder.visible = false;
    this.root.add(holder);
    this.entries.set(v, { key: v.key, holder, levels: null, shown: -1, shadowOn: true });
  }
  leave(v: Visual): void {
    const e = this.entries.get(v); if (!e) return;
    if (e.levels) for (const l of e.levels) l.mixer.stopAllAction();
    this.root.remove(e.holder);
    this.entries.delete(v);
  }

  private instantiate(e: CreatureEntry): InstanceLevel[] | null {
    const tpl = this.templates.get(e.key); if (!tpl || tpl.length === 0) return null;
    const levels: InstanceLevel[] = tpl.map((t) => {
      const root = clone(t.scene); root.visible = false;
      root.traverse((o) => { if (o instanceof Mesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
      const mixer = new AnimationMixer(root), actions = new Map<string, AnimationAction>();
      for (const clip of t.animations) actions.set(clip.name, mixer.clipAction(clip));
      const idle = actions.get('idle') ?? actions.values().next().value;
      if (idle) idle.play();
      e.holder.add(root);
      return { root, mixer, actions, current: idle ? idle.getClip().name : '', seat: root.getObjectByName('seat_driver') ?? null };
    });
    e.levels = levels;
    return levels;
  }

  place(v: Visual, dt: number, ridden: boolean, airborne: boolean, roar: boolean, frustum: Frustum): void {
    const e = this.entries.get(v); if (!e) return;
    const levels = e.levels ?? this.instantiate(e);
    if (!levels) return;
    const visible = v.distance < MAX_M && frustum.sees(v.x, v.y + 0.9, v.z, 2.2);
    e.holder.visible = visible;
    // A rider follows the back, so the animal under him never stands still, not even outside the picture.
    if (!visible && !ridden) return;

    e.holder.position.set(v.x, v.y, v.z);
    e.holder.rotation.set(-v.pitch, v.yaw, -v.roll);

    const idx = Math.min(levels.length - 1, ridden || v.distance < LOD0_M ? 0 : v.distance < LOD1_M ? 1 : 2);
    if (e.shown !== idx) {
      for (let i = 0; i < levels.length; i++) levels[i]!.root.visible = i === idx;
      if (e.shown >= 0) follow(levels[e.shown]!, levels[idx]!); e.shown = idx;
    }
    const wantShadow = v.distance < LOD1_M;
    if (e.shadowOn !== wantShadow) {
      e.shadowOn = wantShadow;
      for (const l of levels) l.root.traverse((o) => { if (o instanceof Mesh) o.castShadow = wantShadow; });
    }

    const active = levels[idx]!;
    const speed = v.speed;
    let want = 'idle';
    if (roar && active.actions.has('roar')) want = 'roar';
    else if (airborne && active.actions.has('leap')) want = 'leap';
    else if (speed > 10 && active.actions.has('gallop')) want = 'gallop';
    else if (speed > 4.2 && active.actions.has('trot')) want = 'trot';
    else if (speed > 0.35 && active.actions.has('walk')) want = 'walk';
    else if (ridden && active.actions.has('ridden')) want = 'ridden';

    if (want !== active.current) {
      const next = active.actions.get(want), prev = active.actions.get(active.current);
      if (next) {
        next.reset().setEffectiveWeight(1).play();
        if (prev && prev !== next) next.crossFadeFrom(prev, 0.16, false);
        active.current = want;
      }
    }
    const cur = active.actions.get(active.current);
    if (cur) {
      if (active.current === 'walk') cur.timeScale = Math.max(0.6, Math.min(2.2, speed / 2.2));
      else if (active.current === 'trot') cur.timeScale = Math.max(0.7, Math.min(2.0, speed / 7.5));
      else if (active.current === 'gallop') cur.timeScale = Math.max(0.8, Math.min(2.0, speed / 15));
      else cur.timeScale = 1;
    }
    active.mixer.update(dt);
  }

  /** The place on the back where a rider sits, in the world. False while there is no model. */
  saddle(v: Visual, out: Vector3): boolean {
    const e = this.entries.get(v), seat = e?.levels?.[Math.max(0, e.shown)]?.seat; if (!seat) return false; seat.updateWorldMatrix(true, false); out.setFromMatrixPosition(seat.matrixWorld); return true;
  }
  clear(): void { for (const v of [...this.entries.keys()]) this.leave(v); }
  dispose(): void { this.clear(); this.templates.clear(); for (const m of this.coats) m.dispose(); this.root.removeFromParent(); }
}
/** A coarser or finer body goes on where the other one was in its movement. */
function follow(from: InstanceLevel, to: InstanceLevel): void {
  const a = from.actions.get(from.current), b = to.actions.get(from.current); if (!a || !b) return; to.mixer.stopAllAction(); b.reset().setEffectiveWeight(1).play(); b.time = a.time; to.current = from.current;
}
