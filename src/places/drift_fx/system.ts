/** Runtime of 'drift_fx': asks whether the tyres skid and drives smoke, marks and sound from the answer. */
import { Group, Quaternion } from 'three/webgpu';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { SkidAudio } from './audio.ts';
import type { SkidAudioOptions, SkidAudioState } from './audio.ts';
import { CardBatch } from './batch.ts';
import { CULL_DISTANCE_M, MARK_OPACITY, MAX_MARKS, MAX_SMOKE, MODULE_NAME, SMOKE_RATE, WET_MARK, clamp01, createNoise, finite, lerp } from './config.ts';
import { SkidMarks } from './marks.ts';
import { createMarkMaterial, createSmokeMaterial } from './materials.ts';
import { SkidSense } from './sense.ts';
import type { SkidKind } from './sense.ts';
import { TyreSmoke } from './smoke.ts';

export interface DriftFxStats {
  readonly visibleDrawCalls: number;
  readonly totalDrawCalls: number;
  readonly pointLights: number;
  readonly smoke: number;
  readonly marks: number;
  readonly kind: SkidKind;
  readonly power: number;
  readonly audio: SkidAudioState;
  readonly level: number;
  readonly disposed: boolean;
}
/** Where a rear tyre was in the last frame, so that smoke fills the way in between. */
interface Last { on: boolean; x: number; y: number; z: number; debt: number }

export class DriftFxSystem {
  readonly root = new Group();
  readonly sense: SkidSense;
  readonly smoke: CardBatch;
  readonly marks: CardBatch;
  readonly audio: SkidAudio;
  private readonly s: Services;
  private readonly materials: readonly MeshBasicNodeMaterial[];
  private readonly batches: readonly CardBatch[];
  private readonly noise = createNoise(0x2f6e2b1);
  private readonly cloud: TyreSmoke;
  private readonly rubber: SkidMarks;
  private readonly last: readonly Last[] = [0, 1].map(() => ({ on: false, x: 0, y: 0, z: 0, debt: 0 }));
  private readonly facing = new Quaternion();
  private vehicle: EntityId | null = null;
  private disposed = false;

  constructor(s: Services, options: SkidAudioOptions = {}) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.sense = new SkidSense(s);
    const smoke = createSmokeMaterial(), mark = createMarkMaterial();
    this.materials = [smoke, mark];
    this.marks = new CardBatch(this.root, 'skid_marks', mark, MAX_MARKS, 1);
    this.smoke = new CardBatch(this.root, 'smoke', smoke, MAX_SMOKE, 5);
    this.batches = [this.marks, this.smoke];
    this.cloud = new TyreSmoke(this.smoke, this.noise);
    this.rubber = new SkidMarks(this.marks, this.noise);
    this.audio = new SkidAudio(options, () => this.sense.driving);
    this.root.visible = false;
    s.scene.add(this.root);
  }

  private endTrails(): void {
    for (let i = 0; i < 2; i++) { this.rubber.lift(i); this.last[i].on = false; }
  }

  private skid(dt: number, wet: number, density: number): void {
    const { sense, noise } = this, axle = sense.axle!, { power, speed } = sense, rate = lerp(SMOKE_RATE[0], SMOKE_RATE[1], power) * density * lerp(1, 0.75, wet) * (axle.halfWidth > 0 ? 1 : 1.4);
    // Farther than this within one frame is a jump and not a drive.
    const reach = 1.5 + speed * dt * 2;
    for (let i = 0; i < 2; i++) {
      const p = sense.rear[i], l = this.last[i];
      if (!p.on) { this.rubber.lift(i); l.on = false; continue; }
      this.rubber.lay(i, p, MARK_OPACITY * (0.45 + 0.55 * power) * lerp(1, WET_MARK, wet), axle.tyreWidth * (1 + 0.45 * sense.slant), speed, reach, sense.asphalt);
      if (!l.on || Math.hypot(p.x - l.x, p.z - l.z) > reach) { l.x = p.x; l.y = p.y; l.z = p.z; }
      l.debt = Math.min(6, l.debt + rate * dt);
      for (; l.debt >= 1; l.debt--) {
        const t = noise();
        this.cloud.spawn(lerp(l.x, p.x, t), lerp(l.y, p.y, t) + 0.05, lerp(l.z, p.z, t), sense.vx, sense.vz, power, axle.scale, wet);
      }
      l.on = true; l.x = p.x; l.y = p.y; l.z = p.z;
    }
  }

  update(frameDt: number, alpha = 1): void {
    if (this.disposed) return;
    const { camera, environment, quality, hud } = this.s, { sense } = this, dt = Math.min(0.25, Math.max(0, finite(frameDt, 0))), { x, y, z } = camera.position, q = camera.quaternion;
    sense.update(alpha);
    const seen = Number.isFinite(x + y + z), wet = clamp01(Math.max(finite(environment?.rain, 0), finite(environment?.wetness, 0))), light = 1 - 0.84 * clamp01(finite(environment?.night, 0));
    if (Number.isFinite(q.x + q.y + q.z + q.w)) this.facing.copy(q);
    if (sense.vehicle !== this.vehicle) { this.endTrails(); this.vehicle = sense.vehicle; }

    const at = sense.rear[0].on ? sense.rear[0] : sense.rear[1];
    if (sense.skidding && dt > 0 && seen && Math.hypot(at.x - x, at.z - z) < CULL_DISTANCE_M) this.skid(dt, wet, 0.5 + 0.5 * clamp01(finite(quality?.current?.propDensity, 1)));
    else if (!sense.skidding || !seen) this.endTrails();

    const screen = hud?.screen ?? 'playing';
    if (!sense.driving || (screen !== 'playing' && screen !== 'result')) this.audio.mute();
    else if (sense.skidding) this.audio.play(sense.power, sense.speed, wet, clamp01(finite(settings.now.master, 0)) * clamp01(finite(settings.now.effects, 0)), dt);
    else this.audio.release();

    if (!seen) {
      // Without a camera there is no distance to judge.
      for (const b of this.batches) b.clear();
    } else {
      // On foot nothing is drawn at all. The marks are still there for whoever gets in again before they have faded.
      if (sense.driving) this.cloud.update(dt, light, x, y, z, this.facing); else this.cloud.reset();
      this.rubber.update(dt, sense.driving, x, z);
    }
    this.root.visible = this.batches.some((b) => b.mesh.visible);
  }

  // ---- inspection

  get isDisposed(): boolean { return this.disposed; }
  /** Puffs and pieces that still exist, drawn or not. */
  get alive(): { readonly smoke: number; readonly marks: number } { return { smoke: this.cloud.active, marks: this.rubber.active }; }
  get visibleDrawCalls(): number { return this.root.visible ? this.batches.filter((b) => b.mesh.visible && b.mesh.count > 0).length : 0; }
  get stats(): DriftFxStats {
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLights++; });
    return {
      visibleDrawCalls: this.visibleDrawCalls, totalDrawCalls: this.batches.length, pointLights, smoke: this.smoke.mesh.count, marks: this.marks.mesh.count,
      kind: this.sense.kind, power: this.sense.power, audio: this.audio.state, level: this.audio.level, disposed: this.disposed,
    };
  }

  reset(): void {
    if (this.disposed) return;
    this.audio.mute();
    this.cloud.reset();
    this.rubber.reset();
    for (const l of this.last) { l.on = false; l.debt = 0; }
    this.vehicle = null;
    this.root.visible = false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.reset();
    this.disposed = true;
    this.audio.dispose();
    for (const b of this.batches) b.dispose();
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}
