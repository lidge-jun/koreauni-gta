import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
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
import { attribute, float, length, mix, mx_noise_float, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import {
  ANAM_FOG_ZONES,
  CAMERA_RADIUS,
  DAWN_END_MIN,
  DAWN_START_MIN,
  MAX_FOG_CARDS,
  dawnFogFactor,
  hashUnit,
} from './config.ts';

const TAU = Math.PI * 2;
const GRASS_KINDS: ReadonlySet<string> = new Set(['grass', 'park', 'meadow', 'lawn', 'recreation_ground', 'pitch']);

interface FogCard {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly density: number;
}

/**
 * Dawn (05:00-07:30) low-altitude ground fog cards over campus lawns and Anam Hospital hill.
 * Alpha-blended (NormalBlending), strictly 1 draw call, updated only within 50m of camera.
 */
export class DawnGroundFog {
  readonly mesh: InstancedMesh;
  readonly material: MeshBasicNodeMaterial;

  private readonly seedAttr: InstancedBufferAttribute;
  private readonly timeUniform = uniform(0);
  private readonly opacityUniform = uniform(0);
  private readonly warmthUniform = uniform(0);

  private readonly cards: FogCard[] = [];
  private readonly dynamicCards: FogCard[] = [];
  private lastDynamicX = Infinity;
  private lastDynamicZ = Infinity;

  private readonly mat = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly vecPos = new Vector3();
  private readonly vecScale = new Vector3();

  private drawnCount = 0;
  private lastFactor = 0;

  constructor(root: Group) {
    const geo = new PlaneGeometry(1, 1);
    const seedArr = new Float32Array(MAX_FOG_CARDS * 2);
    this.seedAttr = new InstancedBufferAttribute(seedArr, 2);
    this.seedAttr.setUsage(DynamicDrawUsage);
    geo.setAttribute('aFog', this.seedAttr);

    const m = new MeshBasicNodeMaterial();
    m.name = 'anam_atmosphere dawn_fog';
    m.transparent = true;
    m.depthWrite = false;
    m.side = DoubleSide;
    m.blending = NormalBlending;
    m.fog = false;

    const aFog = attribute('aFog', 'vec2') as unknown as Node<'vec2'>;
    const p = uv().sub(0.5).mul(2) as unknown as Node<'vec2'>;
    const radial = length(p) as unknown as Node<'float'>;
    const nCoord = p.mul(1.65).add(vec2(aFog.x.mul(13.7).add(this.timeUniform.mul(0.06)), aFog.x.mul(7.3))) as unknown as Node<'vec2'>;
    const wisp = (mx_noise_float(nCoord) as unknown as Node<'float'>).mul(0.32).add(0.68);
    // Soft bottom-grounded gradient so low fog hugs grass & hillside without hard quad edges.
    const verticalSoft = smoothstep(float(0), float(0.28), uv().y).mul(smoothstep(float(1), float(0.25), uv().y));
    const edgeSoft = smoothstep(float(1.0), float(0.18), radial);

    const coolDawn = vec3(0.76, 0.84, 0.92);
    const warmDawn = vec3(0.92, 0.88, 0.82);
    m.colorNode = mix(coolDawn, warmDawn, this.warmthUniform) as never;
    m.opacityNode = edgeSoft.mul(verticalSoft).mul(wisp).mul(aFog.y).mul(this.opacityUniform).mul(0.38) as never;
    this.material = m;

    const mesh = new InstancedMesh(geo, m, MAX_FOG_CARDS);
    mesh.name = 'anam_atmosphere dawn_fog';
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

  initFromWorld(s: Services): void {
    this.cards.length = 0;
    this.dynamicCards.length = 0;
    this.lastDynamicX = Infinity;
    this.lastDynamicZ = Infinity;

    let idx = 1;
    // 1. Curated campus lawn & Anam Hospital hill fog pockets
    for (const z of ANAM_FOG_ZONES) {
      const perZone = 10;
      for (let i = 0; i < perZone; i++) {
        const h1 = hashUnit(idx * 97 + i * 31);
        const h2 = hashUnit(idx * 131 + i * 53);
        const h3 = hashUnit(idx * 193 + i * 17);
        const a = h1 * TAU;
        const r = Math.sqrt(h2) * z.radius;
        const x = z.x + Math.cos(a) * r;
        const gz = z.z + Math.sin(a) * r;
        const ground = s.world.terrainHeight(x, gz);
        this.cards.push({
          x,
          y: ground + 0.75 + h3 * 0.9,
          z: gz,
          width: 11 + h3 * 10,
          height: 2.2 + h2 * 1.6,
          seed: h1,
          density: z.density * (0.7 + h3 * 0.3),
        });
      }
      idx++;
    }

    // 2. Grass / park areas present in world.areas
    for (const area of s.world.areas) {
      if (!GRASS_KINDS.has(area.kind) || area.ring.length < 3) continue;
      let cx = 0, cz = 0;
      for (const [rx, rz] of area.ring) { cx += rx; cz += rz; }
      cx /= area.ring.length;
      cz /= area.ring.length;
      const h1 = hashUnit(idx * 71);
      const h2 = hashUnit(idx * 89);
      const ground = s.world.terrainHeight(cx, cz);
      this.cards.push({
        x: cx,
        y: ground + 0.85 + h1 * 0.7,
        z: cz,
        width: 12 + h2 * 8,
        height: 2.4 + h1 * 1.2,
        seed: h1,
        density: 0.85,
      });
      idx++;
    }
  }

  get activeCount(): number {
    return this.drawnCount;
  }

  get currentFactor(): number {
    return this.lastFactor;
  }

  get visibleDrawCalls(): number {
    return this.mesh.visible && this.mesh.count > 0 ? 1 : 0;
  }

  private refreshDynamicGrassCards(s: Services, camX: number, camZ: number): void {
    if (Math.hypot(camX - this.lastDynamicX, camZ - this.lastDynamicZ) < 12) return;
    this.lastDynamicX = camX;
    this.lastDynamicZ = camZ;
    this.dynamicCards.length = 0;

    // Sample radial points around camera to catch grass patches outside curated landmarks.
    const samples = 16;
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * TAU + 0.3;
      const r = 8 + (i % 3) * 11;
      const x = camX + Math.cos(a) * r;
      const z = camZ + Math.sin(a) * r;
      const hit = s.world.ground(x, z);
      if (!hit || hit.surface !== 'grass') continue;
      const h = hashUnit(Math.round(x * 3) * 73 + Math.round(z * 3) * 37);
      this.dynamicCards.push({
        x,
        y: hit.y + 0.8 + h * 0.65,
        z,
        width: 10 + h * 8,
        height: 2.2 + h * 1.3,
        seed: h,
        density: 0.85,
      });
    }
  }

  update(s: Services, dt: number): void {
    const minutes = s.environment.clockMinutes;
    const factor = dawnFogFactor(minutes);
    this.lastFactor = factor;

    if (factor <= 0.005) {
      this.drawnCount = 0;
      this.mesh.count = 0;
      this.mesh.visible = false;
      this.opacityUniform.value = 0;
      return;
    }

    this.timeUniform.value = (this.timeUniform.value + dt) % 3600;
    const m = ((minutes % 1440) + 1440) % 1440;
    this.warmthUniform.value = Math.min(1, Math.max(0, (m - DAWN_START_MIN) / (DAWN_END_MIN - DAWN_START_MIN)));
    // Slight dampening in heavy rain (rain already drives heavy global fog).
    this.opacityUniform.value = factor * (1 - s.environment.rain * 0.35);

    const camX = s.camera.position.x;
    const camZ = s.camera.position.z;
    const maxR2 = CAMERA_RADIUS * CAMERA_RADIUS;
    const t = this.timeUniform.value;
    const seedArr = this.seedAttr.array as Float32Array;
    let out = 0;

    const emitCard = (c: FogCard): void => {
      if (out >= MAX_FOG_CARDS) return;
      const dx = c.x - camX;
      const dz = c.z - camZ;
      const d2 = dx * dx + dz * dz;
      if (d2 > maxR2) return;

      const dist = Math.sqrt(d2);
      // Softly fade cards very close to camera (< 3.5m) and near 50m boundary.
      const nearFade = Math.min(1, Math.max(0.15, (dist - 1.5) / 4.5));
      const farFade = Math.min(1, Math.max(0, (CAMERA_RADIUS - dist) / 10));
      const density = c.density * nearFade * farFade;
      if (density <= 0.02) return;

      const driftX = Math.sin(t * 0.14 + c.seed * TAU) * 1.4;
      const driftZ = Math.cos(t * 0.11 + c.seed * 11.3) * 1.2;
      const yawToCam = Math.atan2(camX - (c.x + driftX), camZ - (c.z + driftZ));

      this.euler.set(-0.18, yawToCam, 0);
      this.quat.setFromEuler(this.euler);
      this.mat.compose(
        this.vecPos.set(c.x + driftX, c.y, c.z + driftZ),
        this.quat,
        this.vecScale.set(c.width, c.height, 1),
      );
      this.mesh.setMatrixAt(out, this.mat);
      seedArr[out * 2] = c.seed;
      seedArr[out * 2 + 1] = density;
      out++;
    };

    for (let i = 0; i < this.cards.length && out < MAX_FOG_CARDS; i++) {
      emitCard(this.cards[i]!);
    }

    if (out < 8) {
      this.refreshDynamicGrassCards(s, camX, camZ);
      for (let i = 0; i < this.dynamicCards.length && out < MAX_FOG_CARDS; i++) {
        emitCard(this.dynamicCards[i]!);
      }
    }

    this.drawnCount = out;
    this.mesh.count = out;
    this.mesh.visible = out > 0;
    if (out > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.seedAttr.needsUpdate = true;
    }
  }

  reset(): void {
    this.drawnCount = 0;
    this.lastFactor = 0;
    this.lastDynamicX = Infinity;
    this.lastDynamicZ = Infinity;
    this.dynamicCards.length = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.reset();
    this.cards.length = 0;
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}
