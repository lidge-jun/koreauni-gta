import {
  BufferAttribute,
  BufferGeometry,
  Color,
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
import type { Node } from 'three/webgpu';
import { uniform, varyingProperty } from 'three/tsl';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../contracts/sim.ts';
import { kindOf } from '../../contracts/entity.ts';
import {
  ANAM_LEAF_ZONES,
  CAMERA_RADIUS,
  MAX_GINKGO_LEAVES,
  MAX_LEAVES,
  MAX_MAPLE_LEAVES,
  isIndoorPosition,
} from './config.ts';

const TAU = Math.PI * 2;
const LEAF_KIND_GINKGO = 0;
const LEAF_KIND_MAPLE = 1;

const STATE_DEAD = 0;
const STATE_FALLING = 1;
const STATE_RESTING = 2;
const STATE_VORTEX = 3;

type Rgb = readonly [number, number, number];
const GINKGO_PALETTE: readonly Rgb[] = [
  [0.95, 0.79, 0.22],
  [0.91, 0.72, 0.14],
  [0.97, 0.85, 0.36],
  [0.85, 0.62, 0.11],
  [0.77, 0.69, 0.18],
];
const MAPLE_PALETTE: readonly Rgb[] = [
  [0.79, 0.20, 0.14],
  [0.86, 0.30, 0.12],
  [0.69, 0.13, 0.13],
  [0.90, 0.45, 0.13],
  [0.61, 0.11, 0.14],
];

const GINKGO_RIM: readonly (readonly [number, number])[] = [
  [-1.08, 0.58], [-0.82, 0.94], [-0.42, 1.05], [-0.08, 0.96],
  [0, 0.72],
  [0.08, 0.96], [0.42, 1.05], [0.82, 0.94], [1.08, 0.58],
];
const MAPLE_RIM: readonly (readonly [number, number])[] = [
  [-2.05, 0.44], [-1.72, 0.30], [-1.24, 0.86], [-0.80, 0.42],
  [-0.60, 0.96], [-0.30, 0.50], [0, 1.12], [0.30, 0.50],
  [0.60, 0.96], [0.80, 0.42], [1.24, 0.86], [1.72, 0.30], [2.05, 0.44],
];

function createLeafGeometry(rim: readonly (readonly [number, number])[], curl: number): BufferGeometry {
  const pos: number[] = [0, 0, 0];
  const nrm: number[] = [0, 1, 0];
  const idx: number[] = [];
  for (const [angle, radius] of rim) {
    pos.push(Math.sin(angle) * radius, curl * radius * radius, -Math.cos(angle) * radius);
    nrm.push(-Math.sin(angle) * curl, 1, Math.cos(angle) * curl);
  }
  for (let i = 1; i < rim.length; i++) idx.push(0, i, i + 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  g.setIndex(idx);
  return g;
}

interface TreeOrigin {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ginkgoShare: number;
}

export interface KineticSource {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  radius: number;
  liftStrength: number;
  swirlStrength: number;
  wakeBack: number;
}

const MAX_KINETIC = 24;

/**
 * Autumn ginkgo & maple leaf particle system (max 320 instances, 2 InstancedMeshes sharing 1 material).
 * Reacts to running players and passing vehicles with upward helical vortex lift.
 */
export class AutumnLeaves {
  readonly ginkgoMesh: InstancedMesh;
  readonly mapleMesh: InstancedMesh;
  readonly material: MeshStandardNodeMaterial;

  // Flat Structure-of-Arrays pool (MAX_LEAVES = 320)
  readonly px = new Float32Array(MAX_LEAVES);
  readonly py = new Float32Array(MAX_LEAVES);
  readonly pz = new Float32Array(MAX_LEAVES);
  readonly vx = new Float32Array(MAX_LEAVES);
  readonly vy = new Float32Array(MAX_LEAVES);
  readonly vz = new Float32Array(MAX_LEAVES);
  readonly groundY = new Float32Array(MAX_LEAVES);
  readonly phase = new Float32Array(MAX_LEAVES);
  readonly spin = new Float32Array(MAX_LEAVES);
  readonly scale = new Float32Array(MAX_LEAVES);
  readonly age = new Float32Array(MAX_LEAVES);
  readonly life = new Float32Array(MAX_LEAVES);
  readonly colorR = new Float32Array(MAX_LEAVES);
  readonly colorG = new Float32Array(MAX_LEAVES);
  readonly colorB = new Float32Array(MAX_LEAVES);
  readonly seed = new Float32Array(MAX_LEAVES);
  readonly state = new Uint8Array(MAX_LEAVES);
  readonly kind = new Uint8Array(MAX_LEAVES);
  readonly swirlDir = new Float32Array(MAX_LEAVES);

  private readonly dayUniform = uniform(1);
  private readonly trees: TreeOrigin[] = [];
  private readonly kinetics: KineticSource[] = Array.from({ length: MAX_KINETIC }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0, radius: 0, liftStrength: 0, swirlStrength: 0, wakeBack: 0,
  }));
  private readonly seenIds = new Set<number>();
  private readonly nearbyTreeIdx: number[] = [];

  private readonly mat = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly vecPos = new Vector3();
  private readonly vecScale = new Vector3();
  private readonly tmpColor = new Color();

  private spawnDebt = 0;
  private cursor = 0;
  private timeS = 0;
  private ginkgoCount = 0;
  private mapleCount = 0;
  private vortexHits = 0;
  private seeded = false;

  constructor(root: Group) {
    const mat = new MeshStandardNodeMaterial();
    mat.name = 'anam_atmosphere leaves';
    mat.roughness = 0.72;
    mat.metalness = 0;
    mat.side = DoubleSide;
    mat.emissiveNode = (varyingProperty('vec3', 'vInstanceColor') as unknown as Node<'vec3'>).mul(this.dayUniform).mul(0.28) as never;
    this.material = mat;

    const makeMesh = (name: string, geo: BufferGeometry, capacity: number): InstancedMesh => {
      const m = new InstancedMesh(geo, mat, capacity);
      m.name = 'anam_atmosphere ' + name;
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.setColorAt(0, new Color(1, 1, 1));
      m.instanceColor!.setUsage(DynamicDrawUsage);
      m.count = 0;
      m.castShadow = false;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.visible = false;
      root.add(m);
      return m;
    };

    this.ginkgoMesh = makeMesh('ginkgo_leaves', createLeafGeometry(GINKGO_RIM, 0.12), MAX_GINKGO_LEAVES);
    this.mapleMesh = makeMesh('maple_leaves', createLeafGeometry(MAPLE_RIM, 0.22), MAX_MAPLE_LEAVES);
  }

  /** Collect street tree points from WorldQuery on module init. */
  initFromWorld(s: Services): void {
    this.trees.length = 0;
    for (const pt of s.world.points) {
      if (pt.kind !== 'tree') continue;
      const ginkgoShare = pt.name?.includes('단풍') ? 0.2 : pt.name?.includes('은행') ? 0.9 : 0.65;
      this.trees.push({ x: pt.position.x, y: pt.position.y, z: pt.position.z, ginkgoShare });
    }
  }

  get activeCount(): number {
    return this.ginkgoCount + this.mapleCount;
  }

  get activeGinkgo(): number {
    return this.ginkgoCount;
  }

  get activeMaple(): number {
    return this.mapleCount;
  }

  /** Cumulative count of leaf-vortex lift interactions (for telemetry & tests). */
  get vortexEvents(): number {
    return this.vortexHits;
  }

  get visibleDrawCalls(): number {
    return (this.ginkgoMesh.visible && this.ginkgoMesh.count > 0 ? 1 : 0)
      + (this.mapleMesh.visible && this.mapleMesh.count > 0 ? 1 : 0);
  }

  /** Seed an initial leaf population around a point (useful on startup & in tests). */
  seedAround(s: Services, cx: number, cz: number, count: number, rng: () => number, restingShare = 0.45): void {
    const n = Math.min(count, MAX_LEAVES);
    for (let i = 0; i < n; i++) {
      const angle = rng() * TAU;
      const dist = Math.sqrt(rng()) * Math.min(38, CAMERA_RADIUS - 4);
      const x = cx + Math.cos(angle) * dist;
      const z = cz + Math.sin(angle) * dist;
      const hit = s.world.ground(x, z);
      if (!hit || hit.surface === 'indoor' || hit.surface === 'water') continue;
      const rest = rng() < restingShare;
      const y = rest ? hit.y + 0.02 : hit.y + 1.2 + rng() * 6.5;
      this.spawnLeaf(x, y, z, hit.y, rng() < 0.6 ? LEAF_KIND_GINKGO : LEAF_KIND_MAPLE, rest, rng);
    }
  }

  private spawnLeaf(
    x: number,
    y: number,
    z: number,
    groundY: number,
    leafKind: number,
    resting: boolean,
    rng: () => number,
  ): number {
    // Pick a dead slot first, otherwise overwrite in ring order respecting per-mesh caps.
    let slot = -1;
    let gCount = 0;
    let mCount = 0;
    for (let i = 0; i < MAX_LEAVES; i++) {
      if (this.state[i] === STATE_DEAD) {
        if (slot < 0) slot = i;
      } else if (this.kind[i] === LEAF_KIND_GINKGO) gCount++;
      else mCount++;
    }
    if (slot < 0) {
      slot = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_LEAVES;
      if (this.state[slot] !== STATE_DEAD) {
        if (this.kind[slot] === LEAF_KIND_GINKGO) gCount--;
        else mCount--;
      }
    }
    let chosenKind = leafKind;
    if (chosenKind === LEAF_KIND_GINKGO && gCount >= MAX_GINKGO_LEAVES) chosenKind = LEAF_KIND_MAPLE;
    else if (chosenKind === LEAF_KIND_MAPLE && mCount >= MAX_MAPLE_LEAVES) chosenKind = LEAF_KIND_GINKGO;

    const palette = chosenKind === LEAF_KIND_GINKGO ? GINKGO_PALETTE : MAPLE_PALETTE;
    const base = palette[Math.floor(rng() * palette.length)]!;
    const shade = 0.85 + rng() * 0.25;

    this.px[slot] = x;
    this.py[slot] = y;
    this.pz[slot] = z;
    this.vx[slot] = resting ? 0 : (rng() - 0.5) * 0.8;
    this.vy[slot] = resting ? 0 : -(0.35 + rng() * 0.45);
    this.vz[slot] = resting ? 0 : (rng() - 0.5) * 0.8;
    this.groundY[slot] = groundY;
    this.phase[slot] = rng() * TAU;
    this.spin[slot] = (rng() - 0.5) * 4.5;
    this.scale[slot] = (chosenKind === LEAF_KIND_GINKGO ? 0.09 : 0.105) * (0.75 + rng() * 0.55);
    this.age[slot] = 0;
    this.life[slot] = 16 + rng() * 14;
    this.colorR[slot] = Math.min(1, base[0] * shade);
    this.colorG[slot] = Math.min(1, base[1] * shade);
    this.colorB[slot] = Math.min(1, base[2] * shade);
    this.seed[slot] = rng();
    this.kind[slot] = chosenKind;
    this.state[slot] = resting ? STATE_RESTING : STATE_FALLING;
    this.swirlDir[slot] = 0;
    return slot;
  }

  private collectKineticSources(s: Services, camX: number, camZ: number): number {
    let count = 0;
    this.seenIds.clear();
    const r2Limit = CAMERA_RADIUS * CAMERA_RADIUS;

    const pushSource = (
      id: number,
      x: number,
      y: number,
      z: number,
      vx: number,
      vz: number,
      isVehicle: boolean,
    ): void => {
      if (count >= MAX_KINETIC || this.seenIds.has(id)) return;
      const dx = x - camX, dz = z - camZ;
      if (dx * dx + dz * dz > r2Limit) return;
      const speed = Math.hypot(vx, vz);
      const minSpeed = isVehicle ? 3.5 : 3.0;
      if (speed < minSpeed) return;

      this.seenIds.add(id);
      const k = this.kinetics[count++]!;
      k.x = x;
      k.y = y;
      k.z = z;
      k.vx = vx;
      k.vz = vz;
      k.speed = speed;
      if (isVehicle) {
        const factor = Math.min(1.6, (speed - 3.0) / 10);
        k.radius = 6.5 + Math.min(3.5, speed * 0.14);
        k.liftStrength = 4.2 + factor * 5.8;
        k.swirlStrength = 4.5 + factor * 6.5;
        k.wakeBack = 2.0;
      } else {
        // Running player
        const factor = Math.min(1.2, (speed - 2.6) / 4.5);
        k.radius = 3.4 + factor * 1.4;
        k.liftStrength = 2.8 + factor * 3.2;
        k.swirlStrength = 3.2 + factor * 3.6;
        k.wakeBack = 0.7;
      }
    };

    // 1. Running player (on foot)
    const me = s.entities.get(s.entities.playerId);
    if (me && me.vehicle === null) {
      pushSource(me.id, me.position.x, me.position.y, me.position.z, me.velocity.x, me.velocity.z, false);
    }

    // 2. EntityStore vehicles (physics/player/mission vehicles)
    for (const v of s.entities.all(EntityKind.Vehicle) as Iterable<Readonly<EntityState>>) {
      pushSource(v.id, v.position.x, v.position.y, v.position.z, v.velocity.x, v.velocity.z, true);
    }

    // 3. Sim traffic vehicles
    const { sim } = s;
    if (sim && sim.capacity > 0 && sim.currU32.length >= sim.capacity * AGENT_WORDS) {
      const { currF32, currU32 } = sim;
      for (let slot = 0; slot < sim.capacity && count < MAX_KINETIC; slot++) {
        const o = slot * AGENT_WORDS;
        const flags = currU32[o + AgentWord.flags]!;
        if ((flags & AgentFlag.Active) === 0) continue;
        const id = currU32[o + AgentWord.id]! as EntityId;
        if (kindOf(id) !== EntityKind.Vehicle) continue;
        pushSource(
          id,
          currF32[o + AgentWord.x]!,
          currF32[o + AgentWord.y]!,
          currF32[o + AgentWord.z]!,
          currF32[o + AgentWord.vx]!,
          currF32[o + AgentWord.vz]!,
          true,
        );
      }
    }

    return count;
  }

  private pickSpawnOrigin(
    s: Services,
    camX: number,
    camZ: number,
    rng: () => number,
  ): { x: number; z: number; ginkgoShare: number } | null {
    const r2 = CAMERA_RADIUS * CAMERA_RADIUS;
    this.nearbyTreeIdx.length = 0;
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i]!;
      const dx = t.x - camX, dz = t.z - camZ;
      if (dx * dx + dz * dz <= r2) this.nearbyTreeIdx.push(i);
    }

    if (this.nearbyTreeIdx.length > 0 && rng() < 0.72) {
      const t = this.trees[this.nearbyTreeIdx[Math.floor(rng() * this.nearbyTreeIdx.length)]!]!;
      const a = rng() * TAU;
      const d = 1.2 + rng() * 5.2;
      return { x: t.x + Math.cos(a) * d, z: t.z + Math.sin(a) * d, ginkgoShare: t.ginkgoShare };
    }

    // Check curated Anam foliage zones overlapping the 50m camera sphere.
    let bestZone = null as (typeof ANAM_LEAF_ZONES)[number] | null;
    let bestWeight = 0;
    for (const z of ANAM_LEAF_ZONES) {
      const d = Math.hypot(z.x - camX, z.z - camZ);
      if (d > CAMERA_RADIUS + z.radius) continue;
      const w = Math.max(0.05, 1 - d / (CAMERA_RADIUS + z.radius));
      if (w > bestWeight) {
        bestWeight = w;
        bestZone = z;
      }
    }

    if (bestZone) {
      const a = rng() * TAU;
      const d = Math.sqrt(rng()) * Math.min(bestZone.radius, CAMERA_RADIUS - 4);
      // Bias spawn around camera while staying within the zone.
      const blend = 0.55;
      const ox = bestZone.x + (camX - bestZone.x) * blend + Math.cos(a) * d * 0.65;
      const oz = bestZone.z + (camZ - bestZone.z) * blend + Math.sin(a) * d * 0.65;
      if (Math.hypot(ox - camX, oz - camZ) <= CAMERA_RADIUS - 2) {
        return { x: ox, z: oz, ginkgoShare: bestZone.ginkgoShare };
      }
    }

    // No street trees or curated foliage zone within 50m.
    return null;
  }

  update(s: Services, dt: number, snowIntensity: number, rng: () => number): void {
    this.timeS += dt;
    this.dayUniform.value = 1 - 0.82 * s.environment.night;

    const camX = s.camera.position.x;
    const camZ = s.camera.position.z;
    const maxR2 = CAMERA_RADIUS * CAMERA_RADIUS;
    const wetness = s.environment.wetness;
    const rain = s.environment.rain;
    const seasonScale = Math.max(0.15, 1 - snowIntensity * 0.8);
    const wetStick = wetness > 0.45 ? 0.35 : 1.0;

    // Seed an initial layer once when entering a foliage area so the campus feels immediately alive.
    if (!this.seeded) {
      const origin = this.pickSpawnOrigin(s, camX, camZ, rng);
      if (origin) {
        this.seeded = true;
        this.seedAround(s, camX, camZ, Math.round(90 * seasonScale), rng, 0.5);
      }
    }

    // Ambient gentle autumn breeze with slow gusts.
    const gust = 0.6 + 0.45 * Math.sin(this.timeS * 0.47) + 0.25 * Math.sin(this.timeS * 1.13);
    const windX = 1.15 * gust;
    const windZ = 0.55 * gust;

    // Spawn new falling leaves within 50m camera radius.
    const spawnRate = 24 * seasonScale * (rain > 0.35 ? 0.45 : 1.0);
    this.spawnDebt += dt * spawnRate;
    const maxSpawnsThisFrame = 8;
    let spawned = 0;
    while (this.spawnDebt >= 1 && spawned < maxSpawnsThisFrame) {
      this.spawnDebt -= 1;
      spawned++;
      const origin = this.pickSpawnOrigin(s, camX, camZ, rng);
      if (!origin) {
        this.spawnDebt = 0;
        break;
      }
      const hit = s.world.ground(origin.x, origin.z);
      if (!hit || hit.surface === 'indoor' || hit.surface === 'water') continue;
      if (isIndoorPosition(s.world, s.places, origin.x, hit.y + 0.2, origin.z)) continue;
      const leafKind = rng() < origin.ginkgoShare ? LEAF_KIND_GINKGO : LEAF_KIND_MAPLE;
      this.spawnLeaf(origin.x, hit.y + 3.5 + rng() * 5.2, origin.z, hit.y, leafKind, false, rng);
    }

    const kineticCount = this.collectKineticSources(s, camX, camZ);

    let gOut = 0;
    let mOut = 0;

    for (let i = 0; i < MAX_LEAVES; i++) {
      let st = this.state[i]!;
      if (st === STATE_DEAD) continue;

      const x0 = this.px[i]!;
      const z0 = this.pz[i]!;
      // Strict 50m camera culling: do not simulate or draw leaves outside 50m.
      const cdx = x0 - camX;
      const cdz = z0 - camZ;
      if (cdx * cdx + cdz * cdz > maxR2) {
        this.state[i] = STATE_DEAD;
        continue;
      }

      const age = (this.age[i] = this.age[i]! + dt);
      if (age >= this.life[i]!) {
        this.state[i] = STATE_DEAD;
        continue;
      }

      // Apply vortex forces from running player and passing vehicles.
      for (let k = 0; k < kineticCount; k++) {
        const src = this.kinetics[k]!;
        const invSpd = 1 / Math.max(0.001, src.speed);
        const dirX = src.vx * invSpd;
        const dirZ = src.vz * invSpd;
        // Wake center sits slightly behind the moving car / runner.
        const wx = src.x - dirX * src.wakeBack;
        const wz = src.z - dirZ * src.wakeBack;
        const dx = this.px[i]! - wx;
        const dz = this.pz[i]! - wz;
        const d2 = dx * dx + dz * dz;
        const r = src.radius;
        if (d2 >= r * r) continue;
        const dy = this.py[i]! - src.y;
        if (dy < -1.0 || dy > 5.0) continue;

        const dist = Math.sqrt(d2);
        const falloff = (1 - dist / r) * wetStick;
        if (falloff <= 0.02) continue;

        // Handedness determined by which side of the wake the leaf sits on (cross product).
        const side = dx * dirZ - dz * dirX >= 0 ? 1 : -1;
        const invD = 1 / Math.max(0.35, dist);
        // Tangential swirl vector around wake center.
        const tx = -dz * invD * side;
        const tz = dx * invD * side;
        // Slight inward suction near base, slight outward expansion higher up.
        const radialBias = dy < 1.4 ? -0.25 : 0.18;
        const rx = dx * invD * radialBias;
        const rz = dz * invD * radialBias;

        if (st === STATE_RESTING) {
          st = STATE_VORTEX;
          this.state[i] = STATE_VORTEX;
          this.py[i] = this.groundY[i]! + 0.06;
          this.life[i] = Math.max(this.life[i]!, age + 5.5);
          this.vortexHits++;
        } else if (st === STATE_FALLING) {
          st = STATE_VORTEX;
          this.state[i] = STATE_VORTEX;
          this.vortexHits++;
        }

        const swirlImp = src.swirlStrength * falloff * dt;
        const liftImp = src.liftStrength * falloff * dt;
        this.vx[i] = this.vx[i]! + (tx * swirlImp + rx * swirlImp + src.vx * 0.22 * falloff * dt);
        this.vz[i] = this.vz[i]! + (tz * swirlImp + rz * swirlImp + src.vz * 0.22 * falloff * dt);
        this.vy[i] = Math.min(4.6, this.vy[i]! + liftImp);
        this.swirlDir[i] = side * (4.0 + src.speed * 0.35);
        this.spin[i] = side * (6.5 + this.seed[i]! * 5.0);
      }

      if (st !== STATE_RESTING) {
        const sVal = this.seed[i]!;
        const ph = (this.phase[i] = this.phase[i]! + (2.6 + sVal * 2.2) * dt);
        const drag = 1 - Math.exp(-dt * (st === STATE_VORTEX ? 1.4 : 2.8));

        // Helical turning while caught in vortex.
        const w = this.swirlDir[i]!;
        if (Math.abs(w) > 0.15) {
          const c = Math.cos(w * dt), sn = Math.sin(w * dt);
          const ox = this.vx[i]!, oz = this.vz[i]!;
          this.vx[i] = ox * c - oz * sn;
          this.vz[i] = ox * sn + oz * c;
          this.swirlDir[i] = w * Math.exp(-dt * 1.15);
        } else if (st === STATE_VORTEX && this.vy[i]! < 0) {
          st = STATE_FALLING;
          this.state[i] = STATE_FALLING;
        }

        const flutter = Math.cos(ph) * (0.95 + sVal * 0.7);
        const heading = sVal * TAU + age * (sVal - 0.5) * 1.5;
        const targetVx = windX + Math.cos(heading) * flutter;
        const targetVz = windZ + Math.sin(heading) * flutter;
        const targetVy = -(0.62 + sVal * 0.38) * (0.65 + 0.5 * Math.abs(Math.sin(ph))) * (1 + rain * 0.65);

        const blend = st === STATE_VORTEX ? drag * 0.38 : drag;
        this.vx[i] = this.vx[i]! + (targetVx - this.vx[i]!) * blend;
        this.vz[i] = this.vz[i]! + (targetVz - this.vz[i]!) * blend;
        this.vy[i] = this.vy[i]! + (targetVy - this.vy[i]!) * blend;

        const nx = this.px[i]! + this.vx[i]! * dt;
        const ny = this.py[i]! + this.vy[i]! * dt;
        const nz = this.pz[i]! + this.vz[i]! * dt;
        this.px[i] = nx;
        this.py[i] = ny;
        this.pz[i] = nz;

        if (ny <= this.groundY[i]! + 0.6) {
          const hit = s.world.ground(nx, nz);
          const baseY = hit ? hit.y : s.world.terrainHeight(nx, nz);
          const g = baseY + 0.015 + sVal * 0.01;
          this.groundY[i] = g;
          if (ny <= g) {
            this.py[i] = g;
            this.vx[i] = 0;
            this.vy[i] = 0;
            this.vz[i] = 0;
            this.swirlDir[i] = 0;
            this.state[i] = STATE_RESTING;
            st = STATE_RESTING;
          }
        }
      }

      // Pack into corresponding InstancedMesh
      const fadeOut = Math.min(1, (this.life[i]! - age) / 1.4);
      const fadeIn = Math.min(1, age / 0.25);
      const wScale = this.scale[i]! * fadeIn * fadeOut;
      const resting = st === STATE_RESTING;
      const ph = this.phase[i]!;
      const sVal = this.seed[i]!;

      this.euler.set(
        resting ? (sVal - 0.5) * 0.22 : Math.sin(ph) * 0.95,
        sVal * 37 + (resting ? 0 : age * this.spin[i]!),
        resting ? 0.08 : Math.cos(ph * 0.8 + sVal * 5) * 0.85,
      );
      this.quat.setFromEuler(this.euler);
      this.mat.compose(
        this.vecPos.set(this.px[i]!, this.py[i]!, this.pz[i]!),
        this.quat,
        this.vecScale.set(wScale, wScale, wScale),
      );
      this.tmpColor.setRGB(this.colorR[i]!, this.colorG[i]!, this.colorB[i]!);

      if (this.kind[i] === LEAF_KIND_GINKGO && gOut < MAX_GINKGO_LEAVES) {
        this.ginkgoMesh.setMatrixAt(gOut, this.mat);
        this.ginkgoMesh.setColorAt(gOut, this.tmpColor);
        gOut++;
      } else if (this.kind[i] === LEAF_KIND_MAPLE && mOut < MAX_MAPLE_LEAVES) {
        this.mapleMesh.setMatrixAt(mOut, this.mat);
        this.mapleMesh.setColorAt(mOut, this.tmpColor);
        mOut++;
      }
    }

    this.ginkgoCount = gOut;
    this.mapleCount = mOut;
    this.ginkgoMesh.count = gOut;
    this.ginkgoMesh.visible = gOut > 0;
    if (gOut > 0) {
      this.ginkgoMesh.instanceMatrix.needsUpdate = true;
      this.ginkgoMesh.instanceColor!.needsUpdate = true;
    }

    this.mapleMesh.count = mOut;
    this.mapleMesh.visible = mOut > 0;
    if (mOut > 0) {
      this.mapleMesh.instanceMatrix.needsUpdate = true;
      this.mapleMesh.instanceColor!.needsUpdate = true;
    }
  }

  reset(): void {
    this.state.fill(STATE_DEAD);
    this.spawnDebt = 0;
    this.cursor = 0;
    this.ginkgoCount = 0;
    this.mapleCount = 0;
    this.vortexHits = 0;
    this.seeded = false;
    this.ginkgoMesh.count = 0;
    this.ginkgoMesh.visible = false;
    this.mapleMesh.count = 0;
    this.mapleMesh.visible = false;
  }

  dispose(): void {
    this.reset();
    this.trees.length = 0;
    this.nearbyTreeIdx.length = 0;
    this.seenIds.clear();
    this.ginkgoMesh.geometry.dispose();
    this.mapleMesh.geometry.dispose();
    this.material.dispose();
    this.ginkgoMesh.dispose();
    this.mapleMesh.dispose();
    this.ginkgoMesh.removeFromParent();
    this.mapleMesh.removeFromParent();
  }
}
