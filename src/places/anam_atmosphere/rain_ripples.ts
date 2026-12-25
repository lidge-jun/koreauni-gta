import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  NormalBlending,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, float, length, mix, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import {
  CAMERA_RADIUS,
  MAX_RIPPLES,
  RAIN_EFFECT_THRESHOLD,
  RIPPLE_RADIUS,
  isIndoorPosition,
} from './config.ts';

const TAU = Math.PI * 2;
const UP = new Vector3(0, 1, 0);

/**
 * Ground raindrop ripple rings pooled within 35m of the player (clamped to 50m from camera).
 * Renders all ripples in a single InstancedMesh draw call when `s.environment.rain > 0.15`.
 */
export class RainRipples {
  readonly mesh: InstancedMesh;
  readonly material: MeshBasicNodeMaterial;

  readonly px = new Float32Array(MAX_RIPPLES);
  readonly py = new Float32Array(MAX_RIPPLES);
  readonly pz = new Float32Array(MAX_RIPPLES);
  readonly nx = new Float32Array(MAX_RIPPLES);
  readonly ny = new Float32Array(MAX_RIPPLES);
  readonly nz = new Float32Array(MAX_RIPPLES);
  readonly age = new Float32Array(MAX_RIPPLES);
  readonly life = new Float32Array(MAX_RIPPLES);
  readonly maxRadius = new Float32Array(MAX_RIPPLES);
  readonly active = new Uint8Array(MAX_RIPPLES);

  private readonly progressAttr: InstancedBufferAttribute;
  private readonly rainAlpha = uniform(0);
  private readonly nightUniform = uniform(0);

  private readonly mat = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly vecPos = new Vector3();
  private readonly vecNrm = new Vector3();
  private readonly vecScale = new Vector3();

  private cursor = 0;
  private spawnDebt = 0;
  private drawnCount = 0;

  constructor(root: Group) {
    const geo = new PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const progressArray = new Float32Array(MAX_RIPPLES);
    this.progressAttr = new InstancedBufferAttribute(progressArray, 1);
    this.progressAttr.setUsage(DynamicDrawUsage);
    geo.setAttribute('aRipple', this.progressAttr);

    const m = new MeshBasicNodeMaterial();
    m.name = 'anam_atmosphere rain_ripples';
    m.transparent = true;
    m.depthWrite = false;
    m.side = DoubleSide;
    m.blending = NormalBlending;

    const p = attribute('aRipple', 'float') as unknown as Node<'float'>;
    const dist = length(uv().sub(0.5)).mul(2) as unknown as Node<'float'>;
    const ringWidth = float(0.11);
    const outerRadius = p.mul(0.88).add(0.08);
    const innerRadius = p.mul(0.52).add(0.04);
    const outerRing = smoothstep(ringWidth, float(0), dist.sub(outerRadius).abs());
    const innerRing = smoothstep(ringWidth.mul(0.85), float(0), dist.sub(innerRadius).abs()).mul(0.45);
    const edgeClip = smoothstep(float(1), float(0.88), dist);
    const fade = p.oneMinus().mul(p.oneMinus()).mul(smoothstep(float(0), float(0.12), p));
    const dayCol = vec3(0.76, 0.84, 0.92);
    const nightCol = vec3(0.46, 0.54, 0.64);

    m.colorNode = mix(dayCol, nightCol, this.nightUniform) as never;
    m.opacityNode = outerRing.add(innerRing).mul(edgeClip).mul(fade).mul(this.rainAlpha).mul(0.68) as never;
    this.material = m;

    const mesh = new InstancedMesh(geo, m, MAX_RIPPLES);
    mesh.name = 'anam_atmosphere rain_ripples';
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color(1, 1, 1));
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 3;
    root.add(mesh);
    this.mesh = mesh;
  }

  get activeCount(): number {
    return this.drawnCount;
  }

  get visibleDrawCalls(): number {
    return this.mesh.visible && this.mesh.count > 0 ? 1 : 0;
  }

  update(s: Services, dt: number, rng: () => number): void {
    const rain = s.environment.rain;
    const raining = rain > RAIN_EFFECT_THRESHOLD;
    this.nightUniform.value = s.environment.night;
    this.rainAlpha.value = raining ? Math.min(1, (rain - RAIN_EFFECT_THRESHOLD) / 0.35) : 0.5;

    const camX = s.camera.position.x;
    const camZ = s.camera.position.z;
    const me = s.entities.get(s.entities.playerId);
    const centerX = me ? me.position.x : camX;
    const centerZ = me ? me.position.z : camZ;

    if (raining) {
      const rate = 28 + 95 * Math.min(1, (rain - RAIN_EFFECT_THRESHOLD) / 0.85);
      this.spawnDebt += dt * rate;
      let spawned = 0;
      const maxPerFrame = 12;
      while (this.spawnDebt >= 1 && spawned < maxPerFrame) {
        this.spawnDebt -= 1;
        spawned++;
        const a = rng() * TAU;
        const r = Math.sqrt(rng()) * RIPPLE_RADIUS;
        const x = centerX + Math.cos(a) * r;
        const z = centerZ + Math.sin(a) * r;
        if (Math.hypot(x - camX, z - camZ) > CAMERA_RADIUS) continue;

        const hit = s.world.ground(x, z);
        if (!hit || hit.surface === 'indoor' || hit.surface === 'ice') continue;
        if (isIndoorPosition(s.world, s.places, x, hit.y + 0.25, z)) continue;

        const slot = this.cursor;
        this.cursor = (this.cursor + 1) % MAX_RIPPLES;
        this.px[slot] = x;
        this.py[slot] = hit.y + 0.025;
        this.pz[slot] = z;
        this.nx[slot] = hit.normal.x;
        this.ny[slot] = hit.normal.y;
        this.nz[slot] = hit.normal.z;
        this.age[slot] = 0;
        this.life[slot] = 0.42 + rng() * 0.32;
        this.maxRadius[slot] = 0.26 + rng() * 0.22;
        this.active[slot] = 1;
      }
    } else {
      this.spawnDebt = 0;
    }

    const camR2 = CAMERA_RADIUS * CAMERA_RADIUS;
    const prog = this.progressAttr.array as Float32Array;
    let out = 0;

    for (let i = 0; i < MAX_RIPPLES; i++) {
      if (this.active[i] === 0) continue;
      // Speed up fade-out once rain stops.
      const step = raining ? dt : dt * 2.2;
      const age = (this.age[i] = this.age[i]! + step);
      const life = this.life[i]!;
      if (age >= life) {
        this.active[i] = 0;
        continue;
      }

      const x = this.px[i]!;
      const z = this.pz[i]!;
      const cdx = x - camX;
      const cdz = z - camZ;
      if (cdx * cdx + cdz * cdz > camR2) {
        this.active[i] = 0;
        continue;
      }

      const t = age / life;
      const diameter = this.maxRadius[i]! * 2;
      this.vecNrm.set(this.nx[i]!, this.ny[i]!, this.nz[i]!).normalize();
      this.quat.setFromUnitVectors(UP, this.vecNrm);
      this.mat.compose(
        this.vecPos.set(x, this.py[i]!, z),
        this.quat,
        this.vecScale.set(diameter, 1, diameter),
      );
      this.mesh.setMatrixAt(out, this.mat);
      prog[out] = t;
      out++;
    }

    this.drawnCount = out;
    this.mesh.count = out;
    this.mesh.visible = out > 0;
    if (out > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.progressAttr.needsUpdate = true;
    }
  }

  reset(): void {
    this.active.fill(0);
    this.cursor = 0;
    this.spawnDebt = 0;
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
