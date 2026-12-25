import {
  AdditiveBlending,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  NormalBlending,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, float, fract, length, mix, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import {
  CHEVRON_LIFT_M,
  IVORY_GOLD_RGB,
  KU_CRIMSON_RGB,
  MAX_OBJECTIVE_BEACONS,
  MAX_ROUTE_CHEVRONS,
  MODULE_NAME,
  RING_LIFT_M,
  computeProximityFade,
  sampleRouteChevrons,
} from './config.ts';
import {
  buildChevronGeometry,
  buildRingGeometry,
  buildShaftGeometry,
} from './geometry.ts';

type FNode = Node<'float'>;
type V2Node = Node<'vec2'>;

const TAU = Math.PI * 2;
const UP = new Vector3(0, 1, 0);
const IDENTITY_QUAT = new Quaternion();

export interface MissionBeaconsStats {
  readonly totalDrawCalls: number;
  readonly activeDrawCalls: number;
  readonly objectiveCount: number;
  readonly chevronCount: number;
  readonly ringVisible: boolean;
  readonly shaftVisible: boolean;
  readonly chevronVisible: boolean;
}

/**
 * Restrained world-space KU Crimson (#8b0029) & Ivory Gold (#f2d29b) 3D mission beacons:
 *  1. Grounded dual pulse ring (0.08m lift, world.ground aligned, <8m proximity fade)
 *  2. Translucent 18m vertical light shaft (depthWrite: false, AdditiveBlending, <8m fade)
 *  3. Up to 6 ground-hugging route chevrons (>) in 8..45m ahead of player (auto-aligned, sequential pulse)
 *
 * Budget: strictly <= 3 draw calls (3 InstancedMeshes), 0 PointLights, castShadow = false,
 * 0 visible draw calls when idle, zero heap allocations per frame.
 */
export class MissionBeaconsSystem {
  readonly root = new Group();
  readonly ringMesh: InstancedMesh;
  readonly shaftMesh: InstancedMesh;
  readonly chevronMesh: InstancedMesh;

  readonly ringMaterial: MeshBasicNodeMaterial;
  readonly shaftMaterial: MeshBasicNodeMaterial;
  readonly chevronMaterial: MeshBasicNodeMaterial;

  readonly ringFadeAttr: InstancedBufferAttribute;
  readonly shaftFadeAttr: InstancedBufferAttribute;
  readonly chevronAttr: InstancedBufferAttribute;

  // Pre-allocated telemetry buffers (zero-alloc frame updates & deterministic inspection).
  readonly beaconX = new Float32Array(MAX_OBJECTIVE_BEACONS);
  readonly beaconY = new Float32Array(MAX_OBJECTIVE_BEACONS);
  readonly beaconZ = new Float32Array(MAX_OBJECTIVE_BEACONS);
  readonly beaconDist = new Float32Array(MAX_OBJECTIVE_BEACONS);
  readonly beaconFade = new Float32Array(MAX_OBJECTIVE_BEACONS);

  readonly chevronX = new Float32Array(MAX_ROUTE_CHEVRONS);
  readonly chevronY = new Float32Array(MAX_ROUTE_CHEVRONS);
  readonly chevronZ = new Float32Array(MAX_ROUTE_CHEVRONS);
  readonly chevronTx = new Float32Array(MAX_ROUTE_CHEVRONS);
  readonly chevronTz = new Float32Array(MAX_ROUTE_CHEVRONS);
  readonly chevronArc = new Float32Array(MAX_ROUTE_CHEVRONS);
  readonly chevronPhase = new Float32Array(MAX_ROUTE_CHEVRONS);
  readonly chevronAlpha = new Float32Array(MAX_ROUTE_CHEVRONS);

  private readonly s: Services;
  private readonly timeUniform = uniform(0);
  private readonly nightUniform = uniform(0);

  // Zero-alloc scratch transforms.
  private readonly mat = new Matrix4();
  private readonly basisMat = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly vecPos = new Vector3();
  private readonly vecScale = new Vector3(1, 1, 1);
  private readonly vecUp = new Vector3();
  private readonly vecFwd = new Vector3();
  private readonly vecRight = new Vector3();
  private readonly vecBack = new Vector3();

  private activeObjectiveCount = 0;
  private activeChevronCount = 0;
  private disposed = false;

  constructor(s: Services) {
    this.s = s;
    this.root.name = MODULE_NAME;
    s.scene.add(this.root);

    const crimson = vec3(KU_CRIMSON_RGB[0], KU_CRIMSON_RGB[1], KU_CRIMSON_RGB[2]);
    const gold = vec3(IVORY_GOLD_RGB[0], IVORY_GOLD_RGB[1], IVORY_GOLD_RGB[2]);
    const t = this.timeUniform as unknown as FNode;
    const night = this.nightUniform as unknown as FNode;

    // 1. Grounded Dual Pulse Ring (1 draw call, InstancedMesh)
    {
      const { geometry, fadeAttr } = buildRingGeometry(MAX_OBJECTIVE_BEACONS);
      this.ringFadeAttr = fadeAttr;

      const m = new MeshBasicNodeMaterial();
      m.name = 'mission_beacons ring';
      m.transparent = true;
      m.depthWrite = false;
      m.side = DoubleSide;
      m.blending = NormalBlending;
      m.fog = false;

      const aFade = attribute('aFade', 'float') as unknown as FNode;
      const dist = length(uv().sub(0.5)).mul(2) as unknown as FNode;

      // Steady refined base rim (KU crimson outer + ivory gold inner hairline).
      const outerRim = smoothstep(float(0.055), float(0), dist.sub(0.84).abs());
      const innerRim = smoothstep(float(0.032), float(0), dist.sub(0.46).abs());

      // Dual phase-offset expanding pulse rings (0.5 cycle apart).
      const phaseA = fract(t.mul(0.42)) as unknown as FNode;
      const phaseB = fract(t.mul(0.42).add(0.5)) as unknown as FNode;

      const radiusA = phaseA.mul(0.74).add(0.20);
      const radiusB = phaseB.mul(0.74).add(0.20);
      const envA = smoothstep(float(0), float(0.14), phaseA).mul(phaseA.oneMinus().pow(1.4));
      const envB = smoothstep(float(0), float(0.14), phaseB).mul(phaseB.oneMinus().pow(1.4));

      const pulseA = smoothstep(float(0.075), float(0), dist.sub(radiusA).abs()).mul(envA);
      const pulseB = smoothstep(float(0.065), float(0), dist.sub(radiusB).abs()).mul(envB);

      const softDisc = smoothstep(float(0.92), float(0.18), dist).mul(0.10);
      const edgeClip = smoothstep(float(1.0), float(0.92), dist);

      // Blend KU Crimson primary with Ivory Gold accents on inner rim & secondary pulse.
      const goldWeight = innerRim.mul(0.85).add(pulseB.mul(0.75)).clamp(0, 1);
      const ringAlpha = outerRim.mul(0.58)
        .add(innerRim.mul(0.68))
        .add(pulseA.mul(0.78))
        .add(pulseB.mul(0.66))
        .add(softDisc)
        .min(0.92)
        .mul(edgeClip)
        .mul(aFade);

      m.colorNode = mix(crimson, gold, goldWeight) as never;
      m.opacityNode = ringAlpha as never;
      this.ringMaterial = m;

      const mesh = new InstancedMesh(geometry, m, MAX_OBJECTIVE_BEACONS);
      mesh.name = 'mission_beacons ring';
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      this.root.add(mesh);
      this.ringMesh = mesh;
    }

    // 2. Translucent 18m Vertical Light Shaft (1 draw call, AdditiveBlending, depthWrite: false)
    {
      const { geometry, fadeAttr } = buildShaftGeometry(MAX_OBJECTIVE_BEACONS);
      this.shaftFadeAttr = fadeAttr;

      const m = new MeshBasicNodeMaterial();
      m.name = 'mission_beacons shaft';
      m.transparent = true;
      m.depthWrite = false;
      m.side = DoubleSide;
      m.blending = AdditiveBlending;
      m.fog = false;

      const aFade = attribute('aFade', 'float') as unknown as FNode;
      const vUv = uv() as unknown as V2Node;
      const up = vUv.y as unknown as FNode;

      // Restrained vertical attenuation: soft foot entry, long graceful fade up to 18m top.
      const footIn = smoothstep(float(0), float(0.06), up);
      const topOut = up.oneMinus().pow(2.1);
      const ribbon = sin(vUv.x.mul(TAU * 4).add(t.mul(0.55))).mul(0.14).add(0.86);
      const breathe = sin(t.mul(1.6)).mul(0.10).add(0.90);
      const nightSoften = float(1).sub(night.mul(0.22));

      // Warm ivory gold near ground fading upward into deep KU crimson.
      const goldFoot = smoothstep(float(0.32), float(0.0), up).mul(0.65);
      m.colorNode = mix(crimson, gold, goldFoot) as never;
      m.opacityNode = footIn.mul(topOut).mul(ribbon).mul(breathe).mul(nightSoften).mul(aFade).mul(0.38) as never;
      this.shaftMaterial = m;

      const mesh = new InstancedMesh(geometry, m, MAX_OBJECTIVE_BEACONS);
      mesh.name = 'mission_beacons shaft';
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      this.root.add(mesh);
      this.shaftMesh = mesh;
    }

    // 3. Route Chevron (>) Indicators (1 draw call, InstancedMesh, max 6)
    {
      const { geometry, chevronAttr } = buildChevronGeometry(MAX_ROUTE_CHEVRONS);
      this.chevronAttr = chevronAttr;

      const m = new MeshBasicNodeMaterial();
      m.name = 'mission_beacons chevrons';
      m.transparent = true;
      m.depthWrite = false;
      m.side = DoubleSide;
      m.blending = NormalBlending;
      m.fog = false;

      const aChevron = attribute('aChevron', 'vec2') as unknown as V2Node;
      const phase = aChevron.x as unknown as FNode;
      const instAlpha = aChevron.y as unknown as FNode;
      const vUv = uv() as unknown as V2Node;

      // Sequential phase pulse propagating forward from player toward destination.
      const wave = sin(t.mul(3.2).sub(phase.mul(TAU))).mul(0.5).add(0.5) as unknown as FNode;
      const pulse = wave.mul(wave);

      // Leading edge (v -> 1) gleams in ivory gold; body carries restrained KU crimson.
      const leadGold = smoothstep(float(0.45), float(0.95), vUv.y).mul(0.65).add(pulse.mul(0.35)).clamp(0, 1);
      const wingTaper = smoothstep(float(1.0), float(0.82), vUv.x).mul(0.25).add(0.75);
      const trailSoft = smoothstep(float(0.0), float(0.18), vUv.y);

      m.colorNode = mix(crimson, gold, leadGold) as never;
      m.opacityNode = float(0.34).add(pulse.mul(0.54)).mul(wingTaper).mul(trailSoft).mul(instAlpha) as never;
      this.chevronMaterial = m;

      const mesh = new InstancedMesh(geometry, m, MAX_ROUTE_CHEVRONS);
      mesh.name = 'mission_beacons chevrons';
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      this.root.add(mesh);
      this.chevronMesh = mesh;
    }
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get objectiveCount(): number {
    return this.activeObjectiveCount;
  }

  get chevronCount(): number {
    return this.activeChevronCount;
  }

  get elapsedTime(): number {
    return this.timeUniform.value;
  }

  /** Total Mesh / InstancedMesh objects registered under root (must stay <= 3). */
  totalDrawCalls(): number {
    let n = 0;
    this.root.traverse((o) => {
      if (o instanceof Mesh) n++;
    });
    return n;
  }

  /** Currently visible draw calls this frame (0 when no active objective/route, always <= 3). */
  activeDrawCalls(): number {
    let n = 0;
    if (this.ringMesh.visible && this.ringMesh.count > 0) n++;
    if (this.shaftMesh.visible && this.shaftMesh.count > 0) n++;
    if (this.chevronMesh.visible && this.chevronMesh.count > 0) n++;
    return n;
  }

  stats(): MissionBeaconsStats {
    return {
      totalDrawCalls: this.totalDrawCalls(),
      activeDrawCalls: this.activeDrawCalls(),
      objectiveCount: this.activeObjectiveCount,
      chevronCount: this.activeChevronCount,
      ringVisible: this.ringMesh.visible,
      shaftVisible: this.shaftMesh.visible,
      chevronVisible: this.chevronMesh.visible,
    };
  }

  update(frameDt: number): void {
    if (this.disposed) return;

    const dt = Math.min(0.1, Math.max(0, Number.isFinite(frameDt) ? frameDt : 0));
    this.timeUniform.value = (this.timeUniform.value + dt) % 3600;
    this.nightUniform.value = this.s.environment ? this.s.environment.night : 0;

    const me = this.s.entities.get(this.s.entities.playerId);
    const refX = me ? me.position.x : this.s.camera.position.x;
    const refZ = me ? me.position.z : this.s.camera.position.z;

    this.updateObjectiveBeacons(refX, refZ);
    this.updateRouteChevrons(refX, refZ);
  }

  private updateObjectiveBeacons(refX: number, refZ: number): void {
    const markers = this.s.hud.markers;
    const ringFadeArr = this.ringFadeAttr.array as Float32Array;
    const shaftFadeArr = this.shaftFadeAttr.array as Float32Array;

    let count = 0;
    for (let i = 0; i < markers.length && count < MAX_OBJECTIVE_BEACONS; i++) {
      const marker = markers[i]!;
      if (marker.kind !== 'objective') continue;

      const mx = marker.position.x;
      const mz = marker.position.z;
      if (!Number.isFinite(mx) || !Number.isFinite(mz)) continue;

      const hit = this.s.world.ground(mx, mz);
      let groundY: number;
      if (hit) {
        groundY = hit.y;
        this.vecUp.set(hit.normal.x, hit.normal.y, hit.normal.z);
        if (this.vecUp.lengthSq() > 1e-6) {
          this.vecUp.normalize();
        } else {
          this.vecUp.copy(UP);
        }
      } else {
        const th = this.s.world.terrainHeight(mx, mz);
        groundY = Number.isFinite(th) ? th : marker.position.y;
        this.vecUp.copy(UP);
      }

      const y = groundY + RING_LIFT_M;
      const dist = Math.hypot(mx - refX, mz - refZ);
      const fade = computeProximityFade(dist);

      this.beaconX[count] = mx;
      this.beaconY[count] = y;
      this.beaconZ[count] = mz;
      this.beaconDist[count] = dist;
      this.beaconFade[count] = fade;

      // Ground-hugging dual pulse ring aligned to terrain normal.
      this.quat.setFromUnitVectors(UP, this.vecUp);
      this.mat.compose(this.vecPos.set(mx, y, mz), this.quat, this.vecScale);
      this.ringMesh.setMatrixAt(count, this.mat);
      ringFadeArr[count] = fade;

      // Strictly vertical 18m translucent light shaft rising from the ring center.
      this.mat.compose(this.vecPos.set(mx, y, mz), IDENTITY_QUAT, this.vecScale);
      this.shaftMesh.setMatrixAt(count, this.mat);
      shaftFadeArr[count] = fade;

      count++;
    }

    this.activeObjectiveCount = count;
    this.ringMesh.count = count;
    this.shaftMesh.count = count;

    const visible = count > 0;
    this.ringMesh.visible = visible;
    this.shaftMesh.visible = visible;

    if (visible) {
      this.ringMesh.instanceMatrix.needsUpdate = true;
      this.ringFadeAttr.needsUpdate = true;
      this.shaftMesh.instanceMatrix.needsUpdate = true;
      this.shaftFadeAttr.needsUpdate = true;
    }
  }

  private updateRouteChevrons(refX: number, refZ: number): void {
    const count = sampleRouteChevrons(
      this.s.hud.route,
      refX,
      refZ,
      this.chevronX,
      this.chevronZ,
      this.chevronTx,
      this.chevronTz,
      this.chevronArc,
      this.chevronPhase,
      this.chevronAlpha,
      MAX_ROUTE_CHEVRONS,
    );

    const chevAttrArr = this.chevronAttr.array as Float32Array;

    for (let i = 0; i < count; i++) {
      const cx = this.chevronX[i]!;
      const cz = this.chevronZ[i]!;
      const tx = this.chevronTx[i]!;
      const tz = this.chevronTz[i]!;

      const hit = this.s.world.ground(cx, cz);
      let groundY: number;
      if (hit) {
        groundY = hit.y;
        this.vecUp.set(hit.normal.x, hit.normal.y, hit.normal.z);
        if (this.vecUp.lengthSq() > 1e-6) {
          this.vecUp.normalize();
        } else {
          this.vecUp.copy(UP);
        }
      } else {
        groundY = this.s.world.terrainHeight(cx, cz);
        this.vecUp.copy(UP);
      }

      const cy = groundY + CHEVRON_LIFT_M;
      this.chevronY[i] = cy;

      // Project horizontal route tangent onto the ground plane normal so chevron hugs slopes
      // while its local -Z apex points exactly forward along the route.
      const dotFU = tx * this.vecUp.x + tz * this.vecUp.z;
      this.vecFwd.set(
        tx - this.vecUp.x * dotFU,
        -this.vecUp.y * dotFU,
        tz - this.vecUp.z * dotFU,
      );
      if (this.vecFwd.lengthSq() > 1e-6) {
        this.vecFwd.normalize();
      } else {
        this.vecFwd.set(0, 0, -1);
      }

      this.vecRight.crossVectors(this.vecFwd, this.vecUp);
      if (this.vecRight.lengthSq() > 1e-6) {
        this.vecRight.normalize();
      } else {
        this.vecRight.set(1, 0, 0);
      }
      // Local +Z = -forward, so local tip (0, 0, -0.55) points along +vecFwd.
      this.vecBack.crossVectors(this.vecRight, this.vecUp).normalize();

      this.basisMat.makeBasis(this.vecRight, this.vecUp, this.vecBack);
      this.basisMat.setPosition(cx, cy, cz);
      this.chevronMesh.setMatrixAt(i, this.basisMat);

      chevAttrArr[i * 2] = this.chevronPhase[i]!;
      chevAttrArr[i * 2 + 1] = this.chevronAlpha[i]!;
    }

    this.activeChevronCount = count;
    this.chevronMesh.count = count;
    this.chevronMesh.visible = count > 0;

    if (count > 0) {
      this.chevronMesh.instanceMatrix.needsUpdate = true;
      this.chevronAttr.needsUpdate = true;
    }
  }

  reset(): void {
    if (this.disposed) return;
    this.timeUniform.value = 0;
    this.activeObjectiveCount = 0;
    this.activeChevronCount = 0;
    this.ringMesh.count = 0;
    this.ringMesh.visible = false;
    this.shaftMesh.count = 0;
    this.shaftMesh.visible = false;
    this.chevronMesh.count = 0;
    this.chevronMesh.visible = false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.activeObjectiveCount = 0;
    this.activeChevronCount = 0;

    this.ringMesh.count = 0;
    this.ringMesh.visible = false;
    this.ringMesh.geometry.dispose();
    this.ringMaterial.dispose();
    this.ringMesh.dispose();
    this.ringMesh.removeFromParent();

    this.shaftMesh.count = 0;
    this.shaftMesh.visible = false;
    this.shaftMesh.geometry.dispose();
    this.shaftMaterial.dispose();
    this.shaftMesh.dispose();
    this.shaftMesh.removeFromParent();

    this.chevronMesh.count = 0;
    this.chevronMesh.visible = false;
    this.chevronMesh.geometry.dispose();
    this.chevronMaterial.dispose();
    this.chevronMesh.dispose();
    this.chevronMesh.removeFromParent();

    this.root.clear();
    this.root.removeFromParent();
  }
}
