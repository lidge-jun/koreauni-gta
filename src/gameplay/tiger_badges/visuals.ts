import {
  Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicNodeMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3,
} from 'three/webgpu';
import type { CanvasTexture, Node } from 'three/webgpu';
import { length, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { BADGE_TOTAL, MODULE_NAME, TIGER_BADGES } from './catalog.ts';
import { buildShieldGeometry, createEmblemTexture, GOLD } from './emblem.ts';

/** Metres on the ground plane from the camera. */
export const CULL_DISTANCE_M = 95;
export const MAX_DRAW_CALLS = 2;
/** Badges grow over the last metres before the limit, so none pops into view. */
const GROW_OVER_M = 12;
/** Middle of the medallion above the ground, metres. */
const HOVER_M = 1.15;
const BOB_M = 0.09;
const SPIN_RAD_S = 1.2;
const RING_SIZE_M = 1.9;
const RING_LIFT_M = 0.06;
/** Place modules register raised floors while the game runs. */
const GROUND_EVERY_S = 1;
/** A found medallion spins up and away. */
const LEAVE_S = 0.7;

const UP = new Vector3(0, 1, 0);

export interface BadgeVisualStats {
  readonly drawCalls: number;
  readonly medallions: number;
  readonly rings: number;
}

/** One InstancedMesh of medallions and one of rings on the ground. No light, no shadow, no collider. */
export class BadgeVisuals {
  readonly root = new Group();
  readonly medallions: InstancedMesh;
  readonly rings: InstancedMesh;
  readonly #world: Services['world'];
  readonly #emblem: CanvasTexture | null;
  readonly #gold: MeshStandardMaterial;
  readonly #ringLight = uniform(0);
  readonly #clock = uniform(0);
  readonly #ground = TIGER_BADGES.map(() => ({ y: 0, turn: new Quaternion() }));
  /** Seconds since a badge was found, or -1. */
  readonly #leaving = new Float32Array(BADGE_TOTAL).fill(-1);
  #groundAge = Infinity;
  #time = 0;
  #disposed = false;

  readonly #m = new Matrix4();
  readonly #q = new Quaternion();
  readonly #p = new Vector3();
  readonly #k = new Vector3();

  constructor(s: Pick<Services, 'scene' | 'world'>) {
    this.#world = s.world;
    this.root.name = MODULE_NAME;
    this.#emblem = createEmblemTexture();
    this.#gold = new MeshStandardMaterial({
      name: MODULE_NAME + '.medallion', color: this.#emblem ? 0xffffff : new Color(GOLD), map: this.#emblem, roughness: 0.34, metalness: 0.4,
      emissive: this.#emblem ? 0xffffff : new Color(GOLD), emissiveMap: this.#emblem, emissiveIntensity: 0,
    });
    this.medallions = this.#mesh('medallions', new InstancedMesh(buildShieldGeometry(), this.#gold, BADGE_TOTAL));
    this.rings = this.#mesh('rings', new InstancedMesh(new PlaneGeometry(RING_SIZE_M, RING_SIZE_M).rotateX(-Math.PI / 2), this.#ringMaterial(), BADGE_TOTAL));
    s.scene.add(this.root);
  }

  #mesh(name: string, mesh: InstancedMesh): InstancedMesh {
    mesh.name = MODULE_NAME + '.' + name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // Instances lie far apart; their own distance decides what is drawn.
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  #ringMaterial(): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial();
    m.name = MODULE_NAME + '.ring';
    m.transparent = true;
    m.depthWrite = false;
    m.side = DoubleSide;
    const r = length(uv().sub(0.5)).mul(2) as unknown as Node<'float'>;
    const line = smoothstep(0.09, 0, r.sub(0.8).abs());
    const glow = smoothstep(0.8, 0.1, r).mul(0.16);
    const breath = sin(this.#clock.mul(1.7)).mul(0.14).add(0.86);
    m.colorNode = vec3(1, 0.72, 0.24) as never;
    m.opacityNode = line.mul(0.7).add(glow).mul(breath).mul(this.#ringLight) as never;
    return m;
  }

  /** Starts the farewell of a badge that has just been found. */
  leave(index: number): void {
    if (!this.#disposed) this.#leaving[index] = 0;
  }

  /** Forgets running farewells. */
  settle(): void {
    this.#leaving.fill(-1);
  }

  update(dt: number, camX: number, camZ: number, night: number, found: (index: number) => boolean): void {
    if (this.#disposed) return;
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    const dark = Number.isFinite(night) ? Math.min(1, Math.max(0, night)) : 0;
    this.#time = (this.#time + step) % 3600;
    this.#groundAge += step;
    if (this.#groundAge >= GROUND_EVERY_S) { this.#groundAge = 0; this.#standOnGround(); }

    let shields = 0;
    let rings = 0;
    for (let i = 0; i < BADGE_TOTAL; i++) {
      const [x, z] = TIGER_BADGES[i]!.at;
      const gone = found(i);
      let left = this.#leaving[i]!;
      if (left >= 0) { left += step; this.#leaving[i] = left < LEAVE_S ? left : -1; }
      if (gone && !(left >= 0 && left < LEAVE_S)) continue;
      const d = Math.hypot(x - camX, z - camZ);
      if (!(d <= CULL_DISTANCE_M)) continue;

      const { y, turn } = this.#ground[i]!;
      const out = gone ? left / LEAVE_S : 0;
      const size = Math.min(1, (CULL_DISTANCE_M - d) / GROW_OVER_M + 0.05) * (1 - out * out);
      const phase = i * 2.4;
      this.#q.setFromAxisAngle(UP, phase + this.#time * SPIN_RAD_S + out * 9);
      this.#p.set(x, y + HOVER_M + BOB_M * Math.sin(this.#time * 1.9 + phase) + out * 0.9, z);
      this.medallions.setMatrixAt(shields++, this.#m.compose(this.#p, this.#q, this.#k.setScalar(size)));
      if (!gone) this.rings.setMatrixAt(rings++, this.#m.compose(this.#p.set(x, y + RING_LIFT_M, z), turn, this.#k.setScalar(size)));
    }
    this.#show(this.medallions, shields);
    this.#show(this.rings, rings);
    this.#gold.emissiveIntensity = 0.08 + 0.34 * dark;
    // The ring is unlit, so the same opacity looks much stronger in the dark.
    this.#ringLight.value = 0.6 - 0.2 * dark;
    this.#clock.value = this.#time;
  }

  #show(mesh: InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count > 0) mesh.instanceMatrix.needsUpdate = true;
  }

  #standOnGround(): void {
    TIGER_BADGES.forEach(({ at: [x, z] }, i) => {
      const hit = this.#world.ground(x, z);
      if (!hit) return;
      const own = this.#ground[i]!;
      own.y = hit.y;
      own.turn.setFromUnitVectors(UP, this.#p.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize());
    });
  }

  stats(): BadgeVisualStats {
    const shown = [this.medallions, this.rings].filter((m) => m.visible && m.count > 0);
    return {
      drawCalls: this.#disposed ? 0 : shown.length,
      medallions: this.medallions.visible ? this.medallions.count : 0,
      rings: this.rings.visible ? this.rings.count : 0,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const mesh of [this.medallions, this.rings]) {
      this.#show(mesh, 0);
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial | MeshBasicNodeMaterial).dispose();
      mesh.dispose();
    }
    this.#emblem?.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}
