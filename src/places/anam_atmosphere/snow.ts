import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  NormalBlending,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { float, length, mix, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import {
  CAMERA_RADIUS,
  MAX_SNOWFLAKES,
  isIndoorPosition,
} from './config.ts';

const TAU = Math.PI * 2;
const SNOW_SPAWN_RADIUS = 38;

/**
 * Light winter / cold-night snowflake particle system (max 260 instances, 1 draw call).
 * Completely independent from `src/render/weather.ts` (Rain shader) and restricted to 50m camera radius.
 */
export class WinterSnow {
  readonly mesh: InstancedMesh;
  readonly material: MeshBasicNodeMaterial;

  readonly px = new Float32Array(MAX_SNOWFLAKES);
  readonly py = new Float32Array(MAX_SNOWFLAKES);
  readonly pz = new Float32Array(MAX_SNOWFLAKES);
  readonly fallSpeed = new Float32Array(MAX_SNOWFLAKES);
  readonly driftPhase = new Float32Array(MAX_SNOWFLAKES);
  readonly driftAmp = new Float32Array(MAX_SNOWFLAKES);
  readonly size = new Float32Array(MAX_SNOWFLAKES);
  readonly floorY = new Float32Array(MAX_SNOWFLAKES);
  readonly active = new Uint8Array(MAX_SNOWFLAKES);

  private readonly opacityUniform = uniform(0);
  private readonly nightUniform = uniform(0);

  private readonly mat = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly vecPos = new Vector3();
  private readonly vecScale = new Vector3();

  private timeS = 0;
  private drawnCount = 0;
  private currentIntensity = 0;

  constructor(root: Group) {
    const geo = new PlaneGeometry(1, 1);
    const m = new MeshBasicNodeMaterial();
    m.name = 'anam_atmosphere winter_snow';
    m.transparent = true;
    m.depthWrite = false;
    m.side = DoubleSide;
    m.blending = NormalBlending;
    m.fog = false;

    const d = length(uv().sub(0.5)).mul(2) as unknown as Node<'float'>;
    const flake = smoothstep(float(1.0), float(0.15), d);
    const core = smoothstep(float(0.55), float(0.0), d).mul(0.35);
    const dayCol = vec3(0.95, 0.97, 1.0);
    const nightCol = vec3(0.76, 0.83, 0.94);

    m.colorNode = mix(dayCol, nightCol, this.nightUniform) as never;
    m.opacityNode = flake.add(core).clamp(0, 1).mul(this.opacityUniform).mul(0.82) as never;
    this.material = m;

    const mesh = new InstancedMesh(geo, m, MAX_SNOWFLAKES);
    mesh.name = 'anam_atmosphere winter_snow';
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color(1, 1, 1));
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 4;
    root.add(mesh);
    this.mesh = mesh;
  }

  get activeCount(): number {
    return this.drawnCount;
  }

  get intensity(): number {
    return this.currentIntensity;
  }

  get visibleDrawCalls(): number {
    return this.mesh.visible && this.mesh.count > 0 ? 1 : 0;
  }

  private spawnFlake(
    slot: number,
    s: Services,
    camX: number,
    camY: number,
    camZ: number,
    rng: () => number,
    spreadHeight: boolean,
  ): boolean {
    const a = rng() * TAU;
    const r = 1.6 + Math.sqrt(rng()) * (SNOW_SPAWN_RADIUS - 1.6);
    const x = camX + Math.cos(a) * r;
    const z = camZ + Math.sin(a) * r;
    const g = s.world.terrainHeight(x, z);
    const topY = Math.max(g + 12, camY + 11);
    const y = spreadHeight ? g + 0.6 + rng() * Math.max(4, topY - g) : topY - rng() * 2.5;

    if (isIndoorPosition(s.world, s.places, x, y, z)) return false;

    this.px[slot] = x;
    this.py[slot] = y;
    this.pz[slot] = z;
    this.fallSpeed[slot] = 0.68 + rng() * 0.62;
    this.driftPhase[slot] = rng() * TAU;
    this.driftAmp[slot] = 0.35 + rng() * 0.55;
    this.size[slot] = 0.045 + rng() * 0.055;
    this.floorY[slot] = g + 0.05;
    this.active[slot] = 1;
    return true;
  }

  update(s: Services, dt: number, targetIntensity: number, rng: () => number): void {
    this.timeS += dt;
    // Smooth transitions between snowing and clear/rain weather.
    const ramp = dt * 1.4;
    this.currentIntensity += Math.sign(targetIntensity - this.currentIntensity)
      * Math.min(Math.abs(targetIntensity - this.currentIntensity), ramp);

    this.nightUniform.value = s.environment.night;
    this.opacityUniform.value = this.currentIntensity;

    if (this.currentIntensity <= 0.005) {
      this.active.fill(0);
      this.drawnCount = 0;
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }

    const camX = s.camera.position.x;
    const camY = s.camera.position.y;
    const camZ = s.camera.position.z;
    const maxR2 = CAMERA_RADIUS * CAMERA_RADIUS;
    const targetCount = Math.min(MAX_SNOWFLAKES, Math.max(1, Math.round(MAX_SNOWFLAKES * this.currentIntensity)));

    // Billboard snowflakes towards camera orientation.
    this.quat.copy(s.camera.quaternion);
    const windX = 0.32 + 0.25 * Math.sin(this.timeS * 0.35);
    const windZ = 0.18 + 0.2 * Math.cos(this.timeS * 0.27);

    let out = 0;
    let newlySpawned = 0;
    const maxSpawnsPerFrame = 36;

    for (let i = 0; i < MAX_SNOWFLAKES; i++) {
      if (i >= targetCount) {
        this.active[i] = 0;
        continue;
      }

      if (this.active[i] === 0) {
        if (newlySpawned >= maxSpawnsPerFrame) continue;
        newlySpawned++;
        if (!this.spawnFlake(i, s, camX, camY, camZ, rng, true)) continue;
      }

      const ph = this.driftPhase[i]! + this.timeS * 1.35;
      const amp = this.driftAmp[i]!;
      let nx = this.px[i]! + (windX + Math.sin(ph) * amp) * dt;
      let ny = this.py[i]! - this.fallSpeed[i]! * dt;
      let nz = this.pz[i]! + (windZ + Math.cos(ph * 0.83) * amp) * dt;

      const dx = nx - camX;
      const dz = nz - camZ;
      const outOfRange = dx * dx + dz * dz > maxR2;
      const landed = ny <= this.floorY[i]!;

      if (outOfRange || landed) {
        if (!this.spawnFlake(i, s, camX, camY, camZ, rng, outOfRange)) {
          this.active[i] = 0;
          continue;
        }
        nx = this.px[i]!;
        ny = this.py[i]!;
        nz = this.pz[i]!;
      } else {
        this.px[i] = nx;
        this.py[i] = ny;
        this.pz[i] = nz;
      }

      const sz = this.size[i]!;
      this.mat.compose(
        this.vecPos.set(nx, ny, nz),
        this.quat,
        this.vecScale.set(sz, sz, sz),
      );
      this.mesh.setMatrixAt(out, this.mat);
      out++;
    }

    this.drawnCount = out;
    this.mesh.count = out;
    this.mesh.visible = out > 0;
    if (out > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  reset(): void {
    this.active.fill(0);
    this.currentIntensity = 0;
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
