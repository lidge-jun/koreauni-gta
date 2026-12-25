/**
 * Four seconds of crimson, ivory and gold paper from the tops of both speaker stacks. Every scrap follows a closed formula
 * of its age, so nothing is stored between frames, and between two bursts the mesh has no instances at all.
 */
import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { Material } from 'three/webgpu';
import { SPEAKER_TOP_Y, SPEAKER_U, createConfettiGeometry } from './geometry.ts';
import { CHEER_STAGE, CRIMSON, GOLD, IVORY, MODULE_NAME, stageToWorld } from './sites.ts';

export const CONFETTI_COUNT = 280;
export const CONFETTI_S = 4;
/** The second salvo follows on the second half of the chant. */
export const SECOND_SALVO_S = 1.6;
const SALVO_S = 0.35;
const FADE_S = 0.6;
/** Paper is slowed by the air at this rate, 1/s, and sinks with this pull, m/s^2: about 1.4 m/s in the end. */
const DRAG = 2.2;
const PULL = 3.1;

interface Scrap {
  readonly from: Vector3;
  readonly speed: Vector3;
  readonly startS: number;
  readonly size: number;
  readonly axis: Vector3;
  readonly spin: number;
  readonly phase: number;
}

/** Deterministic numbers in 0..1. */
function numbers(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ConfettiBurst {
  readonly mesh: InstancedMesh;
  private readonly scraps: Scrap[] = [];
  private readonly floorY: number;
  /** Seconds since the start, or null while nothing flies. */
  private age: number | null = null;
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly turn = new Quaternion();
  private readonly matrix = new Matrix4();

  constructor(material: Material, stageY: number, floorY: number) {
    this.floorY = floorY;
    const next = numbers(0x1905);
    const sin = Math.sin(CHEER_STAGE.yaw);
    const cos = Math.cos(CHEER_STAGE.yaw);
    const colors = new Float32Array(CONFETTI_COUNT * 3);
    const color = new Color();
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const [x, z] = stageToWorld(side * SPEAKER_U, 0.3);
      // Towards the middle and out over the audience
      const u = -side * (0.4 + next() * 3.6) + (next() - 0.5) * 2.4;
      const v = 0.6 + next() * 5.2;
      this.scraps.push({
        from: new Vector3(x, stageY + SPEAKER_TOP_Y, z),
        speed: new Vector3(u * cos + v * sin, 8 + next() * 7, -u * sin + v * cos),
        startS: (i % 5 < 3 ? 0 : SECOND_SALVO_S) + next() * SALVO_S,
        size: 0.07 + next() * 0.06,
        axis: new Vector3(next() - 0.5, next() - 0.5, next() - 0.5).addScalar(0.01).normalize(),
        spin: 4 + next() * 9,
        phase: next() * Math.PI * 2,
      });
    }
    // Whatever flies already is always the first part of the list, so every scrap keeps its slot and its colour.
    this.scraps.sort((p, q) => p.startS - q.startS);
    for (let i = 0; i < CONFETTI_COUNT; i++) color.setHex([CRIMSON, GOLD, CRIMSON, IVORY, GOLD][Math.floor(next() * 5)]!).toArray(colors, i * 3);

    const mesh = new InstancedMesh(createConfettiGeometry(), material, CONFETTI_COUNT);
    mesh.name = `${MODULE_NAME}.confetti`;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.geometry.setAttribute('aColor', new InstancedBufferAttribute(colors, 3));
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.boundingSphere = new Sphere(new Vector3(CHEER_STAGE.x, stageY + 4, CHEER_STAGE.z), 14);
    this.mesh = mesh;
  }

  get active(): boolean {
    return this.age !== null;
  }
  get ageS(): number {
    return this.age ?? 0;
  }

  start(): void {
    this.age = 0;
    this.write();
  }

  stop(): void {
    this.age = null;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (this.age === null) return;
    if (Number.isFinite(dt) && dt > 0) this.age += Math.min(dt, 0.25);
    if (this.age >= CONFETTI_S) this.stop();
    else this.write();
  }

  private write(): void {
    const now = this.age!;
    const fade = Math.min(1, (CONFETTI_S - now) / FADE_S);
    let n = 0;
    for (const s of this.scraps) {
      const t = now - s.startS;
      if (t < 0) break;
      const slowed = (1 - Math.exp(-DRAG * t)) / DRAG;
      const sway = Math.min(1, t) * 0.16;
      this.at.set(
        s.from.x + s.speed.x * slowed + Math.sin(t * 3.1 + s.phase) * sway,
        Math.max(this.floorY + 0.03, s.from.y + (s.speed.y + PULL / DRAG) * slowed - (PULL / DRAG) * t),
        s.from.z + s.speed.z * slowed + Math.cos(t * 2.7 + s.phase) * sway,
      );
      const size = s.size * fade;
      this.turn.setFromAxisAngle(s.axis, s.phase + s.spin * t);
      this.mesh.setMatrixAt(n, this.matrix.compose(this.at, this.turn, this.size.set(size, size * 1.6, size)));
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.stop();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}
