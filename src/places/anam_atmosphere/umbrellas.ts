import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EntityKind, kindOf } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../contracts/sim.ts';
import {
  CAMERA_RADIUS,
  MAX_UMBRELLAS,
  RAIN_EFFECT_THRESHOLD,
  hashUnit,
  isIndoorPosition,
  smoothstep01,
} from './config.ts';

type Rgb = readonly [number, number, number];
/** Vibrant Anam campus umbrella palette (crimson, sky, sunshine, mint, lavender, navy, coral, ivory, forest, mustard). */
const UMBRELLA_PALETTE: readonly Rgb[] = [
  [0.72, 0.11, 0.22], // Korea Univ crimson
  [0.23, 0.51, 0.77], // Sky blue
  [0.92, 0.70, 0.08], // Sunshine yellow
  [0.18, 0.72, 0.60], // Mint
  [0.55, 0.42, 0.79], // Lavender
  [0.12, 0.23, 0.37], // Deep navy
  [0.91, 0.36, 0.32], // Coral
  [0.88, 0.91, 0.95], // Translucent-style ivory
  [0.18, 0.48, 0.31], // Forest green
  [0.85, 0.54, 0.11], // Warm mustard
];

function createUmbrellaGeometry(): BufferGeometry {
  // Umbrella dome canopy (8-sided shallow dome) + shaft + ferrule tip, origin at hand grip height.
  const canopy = new ConeGeometry(0.56, 0.24, 8, 1, true);
  canopy.translate(0, 0.58, 0);

  const rim = new CylinderGeometry(0.56, 0.59, 0.05, 8, 1, true);
  rim.translate(0, 0.44, 0);

  const shaft = new CylinderGeometry(0.011, 0.011, 0.74, 5);
  shaft.translate(0, 0.33, 0);

  const tip = new ConeGeometry(0.018, 0.06, 5);
  tip.translate(0, 0.73, 0);

  const parts = [canopy, rim, shaft, tip].map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    if (ni !== g) g.dispose();
    ni.deleteAttribute('uv');
    return ni;
  });

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('anam_atmosphere: failed to merge umbrella geometry');
  merged.computeVertexNormals();
  return merged;
}

interface Candidate {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  dist2: number;
}

/**
 * Colorful InstancedMesh umbrellas automatically opening over nearby outdoor pedestrians when `rain > 0.15`.
 * Strictly excludes indoor pedestrians, vehicle occupants, downed pedestrians, and anyone beyond 50m from camera.
 */
export class PedestrianUmbrellas {
  readonly mesh: InstancedMesh;
  readonly material: MeshStandardNodeMaterial;

  private readonly candidates: Candidate[] = [];
  private readonly seenIds = new Set<number>();
  private readonly aliveIds = new Set<number>();
  private readonly openProgress = new Map<number, number>();
  private readonly activePedIds: number[] = [];

  private readonly mat = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly vecPos = new Vector3();
  private readonly vecScale = new Vector3();
  private readonly tmpColor = new Color();

  private timeS = 0;
  private drawnCount = 0;

  constructor(root: Group) {
    const mat = new MeshStandardNodeMaterial();
    mat.name = 'anam_atmosphere umbrellas';
    mat.roughness = 0.36;
    mat.metalness = 0.04;
    mat.side = DoubleSide;
    this.material = mat;

    const geo = createUmbrellaGeometry();
    const mesh = new InstancedMesh(geo, mat, MAX_UMBRELLAS);
    mesh.name = 'anam_atmosphere ped_umbrellas';
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color(1, 1, 1));
    mesh.instanceColor!.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    root.add(mesh);
    this.mesh = mesh;
  }

  get activeCount(): number {
    return this.drawnCount;
  }

  /** Entity IDs currently wearing an umbrella this frame (for tests & inspection). */
  get coveredIds(): readonly number[] {
    return this.activePedIds;
  }

  get visibleDrawCalls(): number {
    return this.mesh.visible && this.mesh.count > 0 ? 1 : 0;
  }

  /** True if the pedestrian is inside a vehicle or marked seated/riding. */
  static isVehicleOccupant(e: Readonly<EntityState> | null): boolean {
    if (!e) return false;
    if (e.vehicle !== null) return true;
    if (e.tags.has('in_vehicle') || e.tags.has('rider') || e.tags.has('seated') || e.tags.has('driving')) return true;
    return false;
  }

  update(s: Services, dt: number): void {
    this.timeS += dt;
    const rain = s.environment.rain;
    const openTarget = rain > RAIN_EFFECT_THRESHOLD ? smoothstep01(RAIN_EFFECT_THRESHOLD, 0.38, rain) : 0;

    if (openTarget <= 0 && this.openProgress.size === 0) {
      this.drawnCount = 0;
      this.activePedIds.length = 0;
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }

    const camX = s.camera.position.x;
    const camZ = s.camera.position.z;
    const maxR2 = CAMERA_RADIUS * CAMERA_RADIUS;

    this.candidates.length = 0;
    this.seenIds.clear();

    const tryAdd = (
      id: number,
      x: number,
      y: number,
      z: number,
      yaw: number,
      speed: number,
      downed: boolean,
      entity: Readonly<EntityState> | null,
    ): void => {
      if (this.seenIds.has(id)) return;
      this.seenIds.add(id);

      if (downed) return;
      if (PedestrianUmbrellas.isVehicleOccupant(entity)) return;

      const dx = x - camX;
      const dz = z - camZ;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > maxR2) return;

      if (isIndoorPosition(s.world, s.places, x, y, z, entity?.tags)) return;

      this.candidates.push({ id, x, y, z, yaw, speed, dist2 });
    };

    // 1. EntityStore pedestrians (and pursuers)
    for (const kind of [EntityKind.Ped, EntityKind.Pursuer] as const) {
      for (const e of s.entities.all(kind)) {
        const speed = Math.hypot(e.velocity.x, e.velocity.z);
        tryAdd(e.id, e.position.x, e.position.y, e.position.z, e.yaw, speed, e.downedS > 0, e);
      }
    }

    // 2. Sim pedestrians
    const { sim } = s;
    if (sim && sim.capacity > 0 && sim.currU32.length >= sim.capacity * AGENT_WORDS) {
      const { currF32, currU32 } = sim;
      for (let slot = 0; slot < sim.capacity; slot++) {
        const o = slot * AGENT_WORDS;
        const flags = currU32[o + AgentWord.flags]!;
        if ((flags & AgentFlag.Active) === 0) continue;
        const id = currU32[o + AgentWord.id]! as EntityId;
        const k = kindOf(id);
        if (k !== EntityKind.Ped && k !== EntityKind.Pursuer) continue;
        const ent = s.entities.get(id);
        const downed = (flags & AgentFlag.Downed) !== 0 || (ent?.downedS ?? 0) > 0;
        const speed = Math.hypot(currF32[o + AgentWord.vx]!, currF32[o + AgentWord.vz]!);
        tryAdd(
          id,
          currF32[o + AgentWord.x]!,
          currF32[o + AgentWord.y]!,
          currF32[o + AgentWord.z]!,
          currF32[o + AgentWord.yaw]!,
          speed,
          downed,
          ent,
        );
      }
    }

    // Prioritize nearest outdoor pedestrians when exceeding MAX_UMBRELLAS.
    if (this.candidates.length > MAX_UMBRELLAS) {
      this.candidates.sort((a, b) => a.dist2 - b.dist2);
      this.candidates.length = MAX_UMBRELLAS;
    }

    // Update smooth open/close progress per pedestrian and prune absent IDs.
    this.aliveIds.clear();
    this.activePedIds.length = 0;
    let out = 0;
    const rate = dt * 3.8;

    for (let i = 0; i < this.candidates.length; i++) {
      const c = this.candidates[i]!;
      this.aliveIds.add(c.id);
      const prev = this.openProgress.get(c.id) ?? 0;
      const next = prev + Math.sign(openTarget - prev) * Math.min(Math.abs(openTarget - prev), rate);
      if (next <= 0.01) {
        this.openProgress.delete(c.id);
        continue;
      }
      this.openProgress.set(c.id, next);

      const h = hashUnit(c.id);
      const paletteIdx = Math.floor(h * UMBRELLA_PALETTE.length) % UMBRELLA_PALETTE.length;
      const col = UMBRELLA_PALETTE[paletteIdx]!;

      // Subtle walking bob + lean into the rain wind.
      const bob = c.speed > 0.25 ? Math.sin(this.timeS * (4.5 + c.speed * 1.1) + h * 18) * 0.025 : 0;
      const sideOffset = (h < 0.5 ? 1 : -1) * 0.16;
      const sinY = Math.sin(c.yaw);
      const cosY = Math.cos(c.yaw);
      const ux = c.x + cosY * sideOffset - sinY * 0.12;
      const uy = c.y + 1.48 + bob;
      const uz = c.z - sinY * sideOffset - cosY * 0.12;

      // Canopy opens radially while shaft extends smoothly.
      const canopyScale = 0.2 + 0.8 * next;
      const heightScale = 0.55 + 0.45 * next;
      const windPitch = 0.12 + 0.04 * Math.sin(this.timeS * 1.4 + h * 12);
      const swayRoll = 0.06 * Math.sin(this.timeS * 2.1 + h * 9);

      this.euler.set(windPitch, c.yaw + (h - 0.5) * 0.3, swayRoll);
      this.quat.setFromEuler(this.euler);
      this.mat.compose(
        this.vecPos.set(ux, uy, uz),
        this.quat,
        this.vecScale.set(canopyScale, heightScale, canopyScale),
      );

      this.mesh.setMatrixAt(out, this.mat);
      this.mesh.setColorAt(out, this.tmpColor.setRGB(col[0], col[1], col[2]));
      this.activePedIds.push(c.id);
      out++;
    }

    for (const id of this.openProgress.keys()) {
      if (!this.aliveIds.has(id)) this.openProgress.delete(id);
    }

    this.drawnCount = out;
    this.mesh.count = out;
    this.mesh.visible = out > 0;
    if (out > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  reset(): void {
    this.candidates.length = 0;
    this.seenIds.clear();
    this.aliveIds.clear();
    this.openProgress.clear();
    this.activePedIds.length = 0;
    this.drawnCount = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.reset();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}
